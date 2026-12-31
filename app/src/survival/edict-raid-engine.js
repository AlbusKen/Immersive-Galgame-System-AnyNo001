// 生存版法令与袭击引擎（计划第 19 节 P5，纯函数）：
// - 法令（二选一，以士气换效率）：战时加班令（工效 +25%、建造力 +0.35/人、每日士气 -3） vs 休整配给令（每日士气 +3、工效 -10%）；
// - 袭击结算：时间线到期 raid 节点挂起，支持「亲自迎战」（生成确定性 combatId 与营地助战队列，经 combat-report 回写）或「依托防线自动迎击」。
// 严禁导入 visual、host、core。

import { createSeededRng, hashSeed32 } from './day-settle.js';
import { buildSurvivorSkillCharacter } from './survivor-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { isUnderTreatment } from './injury-care.js';
import { factionPressure } from './threat-intel-engine.js';

export const CAMP_EDICTS = Object.freeze({
    none: Object.freeze({
        id: 'none',
        name: '常规作息',
        shortLabel: '常规',
        description: '维持常规排班（在岗体精 -10/-8，低体精 ≤15 自动撤岗休养 1 天），无士气与工效修正。',
        workEffDelta: 0,
        buildPowerBonus: 0,
        dailyMoraleDelta: 0,
    }),
    overtime: Object.freeze({
        id: 'overtime',
        name: '战时加班令',
        shortLabel: '加班令',
        description: '以士气换效率：生产效率 +25%，施工建造力 +0.35/人，每日士气 -3，在岗体精消耗加重（-22/-18）且关闭自动调休保护。',
        workEffDelta: 0.25,
        buildPowerBonus: 0.35,
        dailyMoraleDelta: -3,
    }),
    rest_ration: Object.freeze({
        id: 'rest_ration',
        name: '休整配给令',
        shortLabel: '休整令',
        description: '以效率换士气：每日士气 +3，生产效率 -10%。',
        workEffDelta: -0.1,
        buildPowerBonus: 0,
        dailyMoraleDelta: 3,
    }),
});

export const SUPPORTED_EDICT_IDS = Object.freeze(Object.keys(CAMP_EDICTS));

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

export function getEdictDef(edictId) {
    const key = String(edictId || 'none').trim();
    return Object.prototype.hasOwnProperty.call(CAMP_EDICTS, key) ? CAMP_EDICTS[key] : CAMP_EDICTS.none;
}

export function createInitialRaidsState() {
    return {
        byId: {},
        history: [],
        ops: [],
    };
}

export function makeRaidCombatId(sessionId, day, raidId) {
    const hash = hashSeed32(`${String(sessionId || 'session')}|raid|${Number(day) || 1}|${String(raidId || 'raid')}`).toString(36);
    return `raid_${hash}`;
}

export function applyEdictOp(camp, op) {
    if (!camp || typeof camp !== 'object') {
        return { ok: false, reason: 'camp-missing', message: '营地状态未初始化' };
    }
    const edictId = String(op?.edictId || '').trim();
    if (!Object.prototype.hasOwnProperty.call(CAMP_EDICTS, edictId)) {
        return { ok: false, reason: 'unknown-edict', message: `未知法令：${edictId || '(空)'}` };
    }
    const prev = camp.activeEdict || 'none';
    camp.activeEdict = edictId;
    return {
        ok: true,
        previousEdict: prev,
        edictId,
        edict: CAMP_EDICTS[edictId],
    };
}

function applyResourceLoss(camp, config, deltas) {
    const applied = {};
    const defs = new Map((config?.resources || []).map((r) => [r.id, r]));
    for (const [resId, delta] of Object.entries(deltas || {})) {
        if (!Object.prototype.hasOwnProperty.call(camp.resources || {}, resId)) continue;
        const def = defs.get(resId);
        const min = def ? (def.allowNegative ? def.min : Math.max(0, def.min ?? 0)) : 0;
        const max = def && Number.isFinite(def.max) ? def.max : Infinity;
        const before = Number(camp.resources[resId]) || 0;
        const after = round2(clamp(before + Number(delta || 0), min, max));
        camp.resources[resId] = after;
        const actual = round2(after - before);
        if (actual !== 0) applied[resId] = actual;
    }
    return applied;
}

function releaseDeadMemberAssignments(camp, survivorId) {
    if (camp?.assignments && Object.prototype.hasOwnProperty.call(camp.assignments, survivorId)) {
        delete camp.assignments[survivorId];
    }
}

const AUTO_RAID_PROTAGONIST_CRITICAL_THRESHOLD = 85;
const AUTO_RAID_MEMBER_HEALTHY_THRESHOLD = 70;
const AUTO_RAID_NON_LETHAL_CAP = 82;
const AUTO_RAID_PROBE_STRENGTH_MAX = 35;

function computeAutoRaidInjuryCap(surv, { strength = 0, isHardcore = false } = {}) {
    if (!surv) return null;
    const before = Math.max(0, Number(surv.injury) || 0);
    const isProtagonist = surv.id === 'lead' || Boolean(surv.isProtagonist);
    if (isProtagonist) {
        // 非濒危主角防秒杀保护：伤势 < 85 时钳位至危急警告态（<= 82），仅原本已濒危（>= 85）才允许阵亡
        return before < AUTO_RAID_PROTAGONIST_CRITICAL_THRESHOLD ? AUTO_RAID_NON_LETHAL_CAP : null;
    }
    // 次级试探袭击（strength <= 35 或非硬核模式）下，原本未重伤（< 70）的守卫也不被单次自动结算直接秒杀
    if ((Number(strength) <= AUTO_RAID_PROBE_STRENGTH_MAX || !isHardcore) && before < AUTO_RAID_MEMBER_HEALTHY_THRESHOLD) {
        return AUTO_RAID_NON_LETHAL_CAP;
    }
    return null;
}

export function applyWoundToMember(state, survivorId, amount, reason = 'raid', options = {}) {
    const surv = state?.survivors?.byId?.[survivorId];
    if (!surv || surv.status !== 'member') return null;
    const add = Math.max(0, Math.round(Number(amount) || 0));
    if (add <= 0) return null;
    const before = Math.max(0, Number(surv.injury) || 0);
    const rawNext = Math.min(100, before + add);
    const rawCap = Number(options?.maxInjuryCap);
    const hasCap = Number.isFinite(rawCap) && rawCap >= 0 && rawCap < 100;
    const clampedByProtection = hasCap && rawNext > rawCap;
    // 防秒杀上限只能减免本次损伤，不能把已有的危重伤降到上限。
    const cap = state.camp?.injuryCare ? Math.max(before, rawCap) : rawCap;
    surv.injury = clampedByProtection ? Math.min(cap, rawNext) : rawNext;
    const actualAdded = clampedByProtection ? Math.max(0, surv.injury - before) : add;
    const died = surv.injury >= 100;
    if (died) {
        surv.status = 'dead';
        releaseDeadMemberAssignments(state.camp, survivorId);
        state.camp.deaths = (Number(state.camp.deaths) || 0) + 1;
        state.camp.memberCount = Math.max(0, (Number(state.camp.memberCount) || 1) - 1);
    }
    return {
        survivorId,
        name: surv.name || survivorId,
        isProtagonist: surv.id === 'lead' || Boolean(surv.isProtagonist),
        before,
        added: actualAdded,
        rawAdded: add,
        total: surv.injury,
        clampedByProtection,
        died,
        reason,
    };
}

function availableDefenders(state) {
    return Object.values(state?.survivors?.byId || {}).filter(s => s?.status === 'member' && !isUnderTreatment(state.camp, s.id));
}

function campDefenders(state) {
    const away = new Set(Object.values(state.expeditions?.byId || {})
        .filter(exp => exp.status === 'active').flatMap(exp => exp.squad));
    return availableDefenders(state).filter(s => !away.has(s.id));
}

// 只给出预警快照；倒计时与真实损失由时钟及原有 raid-respond 流程负责。
export function evaluateAwayCampRaidWarning(state, config, { seedKey, awaySlots }) {
    if (!state.camp?.established || state.awayRaidWarning || awaySlots < 1) return null;
    const activeLedExp = Object.values(state.expeditions?.byId || {}).find(e => e.mode === 'led' && e.status === 'active');
    if (!activeLedExp) return null;
    const defenders = campDefenders(state).length;
    const defense = Number(state.camp.defense) || 0;
    const pressure = Number(state.camp.noise?.raidPressureBonus) || 0;
    const key = `${seedKey}|away|${activeLedExp.expId}|${awaySlots}`;
    const rng = createSeededRng(key);
    // 先留住原来的风险骰，再看本次是哪一支游骑；别的队伍不承受铁锈帮的修正。
    const roll = rng.next() * 100;
    const enemyName = ['铁锈帮游骑', '荒原劫掠队', '拾骨帮斥候'][rng.int(0, 2)];
    const modifier = enemyName === '铁锈帮游骑' ? factionPressure(state, 'raider_ambush') : null;
    const baseRisk = clamp(16 + awaySlots * 3 + pressure * 2 - defenders * 6 - defense, 0, 85);
    const risk = modifier ? Math.min(100, baseRisk * modifier.likelihood) : baseRisk;
    if (roll >= risk) return null;
    const base = rng.int(12, 18) + awaySlots + pressure;
    const baseStrength = modifier ? Math.round(base * modifier.strength) : base;
    const mult = config?.difficulty?.[state.startConfig?.difficulty]?.dangerMult ?? 1;
    const strength = Math.max(1, Math.round(baseStrength * mult));
    return { raidId: `away_${hashSeed32(key).toString(36)}`, expId: activeLedExp.expId, etaSlots: 2,
        enemyName, baseStrength, strength, defenders, defense, risk };
}

// 仅爬塔时钟调用。warning 不是 pending，跨日清算不得提前吃掉回援窗口。
export function advanceAwayCampRaid(state, config, exp, slots, sessionId) {
    for (let i = 0; i < slots; i++) {
        exp.elapsedSlots++;
        const warning = state.awayRaidWarning;
        if (warning) {
            if (--warning.etaSlots === 0) resolveRaidAutoDefense(state, config, warning.raidId, { sessionId });
            continue;
        }
        const next = evaluateAwayCampRaidWarning(state, config, { seedKey: exp.seed, awaySlots: exp.elapsedSlots });
        if (!next) continue;
        const [raid] = registerTimelineRaids(state, config, [{ kind: 'raid', id: next.raidId,
            title: next.enemyName, raidStrength: next.baseStrength, day: state.clock.day }], { sessionId });
        raid.status = 'warning';
        raid.awayExpId = exp.expId;
        state.awayRaidWarning = next;
        state.pendingBriefLines.push(`${next.enemyName}将在两时段后抵达，威胁 ${raid.effectiveStrength}，留守 ${next.defenders} 人，防线 ${next.defense}。`);
    }
}

// 回援后仍须选择迎战或自动防守，不能用撤离抹掉来袭敌人。
export function rallyAwayCampRaid(state) {
    const warning = state.awayRaidWarning;
    if (!warning) return;
    const raid = state.raids.byId[warning.raidId];
    raid.day = state.clock.day;
    raid.status = 'pending';
    state.awayRaidWarning = null;
}

export function registerTimelineRaids(state, config, dueNodes = [], { sessionId = 'default-session', difficultyId = null } = {}) {
    if (!state.raids || typeof state.raids !== 'object') {
        state.raids = createInitialRaidsState();
    }
    const diffKey = difficultyId || state.startConfig?.difficulty || Object.keys(config?.difficulty || {})[0];
    const diff = config?.difficulty?.[diffKey] || {};
    const dangerMult = Number.isFinite(Number(diff.dangerMult)) ? Number(diff.dangerMult) : 1;
    const registered = [];

    for (const node of Array.isArray(dueNodes) ? dueNodes : []) {
        if (!node || node.kind !== 'raid') continue;
        if (state.raids.byId[node.id]) continue;
        const baseStrength = Math.max(1, Number(node.raidStrength) || 18);
        const effectiveStrength = Math.max(1, Math.round(baseStrength * dangerMult));
        const record = {
            id: node.id,
            day: Number(node.day) || Number(state.clock?.day) || 1,
            title: node.title || '武装袭击',
            brief: node.brief || '',
            baseStrength,
            effectiveStrength,
            combatId: makeRaidCombatId(sessionId, node.day, node.id),
            status: 'pending', // 'pending' | 'in-combat' | 'resolved'
            mode: null,
            outcome: null,
            defenseAtResolve: null,
            resourceDeltas: {},
            moraleDelta: 0,
            wounds: [],
            deaths: [],
            encounter: null,
        };
        state.raids.byId[node.id] = record;
        registered.push(record);
    }
    return registered;
}

export function registerEndlessAct2Raids(state, config, nextDay, { sessionId = 'default-session', difficultyId = null } = {}) {
    if (!state?.milestones?.fullMoonCleared) return [];
    const day = Number(nextDay) || 1;
    if (day < 42 || (day - 28) % 14 !== 0) return [];
    const wave = Math.floor((day - 28) / 14);
    const raidId = `act2_wave_${wave}`;
    if (state.raids?.byId?.[raidId]) return [];
    const baseStrength = 42 + wave * 6;
    const node = {
        id: raidId,
        day,
        kind: 'raid',
        title: `第二幕·废土大潮（第 ${wave} 波）`,
        brief: `第 ${day} 天，来自外荒原的流寇联军（第 ${wave} 波）向据点发起新一轮强攻。`,
        raidStrength: baseStrength,
    };
    if (!Array.isArray(state.milestones.endlessWavesSpawned)) state.milestones.endlessWavesSpawned = [];
    if (!state.milestones.endlessWavesSpawned.includes(raidId)) state.milestones.endlessWavesSpawned.push(raidId);
    return registerTimelineRaids(state, config, [node], { sessionId, difficultyId });
}

function recordFullMoonMilestoneIfCleared(state, raid, outcome) {
    if (!state || !raid || outcome !== 'repelled' || Number(raid.day) < 28) return;
    if (!state.milestones || typeof state.milestones !== 'object') {
        state.milestones = { fullMoonCleared: false, fullMoonDay: null, fullMoonSummary: null, endlessWavesSpawned: [] };
    }
    if (state.milestones.fullMoonCleared) return;
    const members = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'member');
    const repelledCount = (state.raids?.history || []).filter((r) => r && r.outcome === 'repelled').length;
    const cornerstones = Array.isArray(state.orders?.cornerstones) ? state.orders.cornerstones.slice() : [];
    const day = Number(state.clock?.day) || Number(raid.day) || 28;
    state.milestones.fullMoonCleared = true;
    state.milestones.fullMoonDay = day;
    state.milestones.fullMoonSummary = {
        day,
        raidTitle: raid.title,
        memberCount: members.length,
        memberNames: members.map((m) => m.name || m.id),
        defense: Number(state.camp?.defense) || 0,
        morale: readMorale(state.camp?.morale),
        raidsRepelled: repelledCount,
        cornerstonesCount: cornerstones.length,
    };
    appendChronicleEntry(state, {
        id: `chr_milestone_fullmoon_${raid.id}`,
        kind: 'event',
        day,
        title: `第${day}天·满月破围！第一幕胜利达成`,
        overview: `据点「${state.camp?.name || '避难所'}」成功击退第 ${raid.day} 天「${raid.title}」，迎来满月破围里程碑！`,
        details: `全员 ${members.length} 人（${members.map((m) => m.name).join('、')}）守住了防线（防御 ${state.camp?.defense || 0}、士气 ${readMorale(state.camp?.morale)}、基石 ${cornerstones.length} 枚）。接下来可选择开启庆功终章，或继续进入第二幕迎战每 14 天一轮的外荒原大潮。`,
        impact: '达成「满月破围」里程碑 · 解锁第二幕无尽求生',
        participants: members.map((m) => m.name || m.id),
        location: state.camp?.name || '据点',
        outcome: 'milestone',
        tags: ['满月破围', '第一幕胜利', '里程碑'],
    });
}

export function buildRaidCombatEncounter(state, raid, config) {
    const members = availableDefenders(state).filter(s => s.id !== 'lead');
    const allies = [];
    for (const m of members) {
        const built = buildSurvivorSkillCharacter(m);
        if (built && built.ok && built.profile) {
            allies.push({
                survivorId: m.id,
                name: m.name,
                profile: built.profile,
            });
        }
    }
    const campDefense = Number(state?.camp?.defense) || 0;
    const weaken = Math.max(0, Math.floor(Number(state?.camp?.nextRaidWeaken) || 0));
    const effectiveStrength = Math.max(10, (Number(raid?.effectiveStrength) || 20) - weaken);
    const enemyTier = effectiveStrength >= 36 ? 'raider_siege' : (effectiveStrength >= 20 ? 'raider_squad' : 'raider_probe');
    // Phase 6：若营地存在结仇敌对宿敌（status === 'hostile'），带头加入来袭精英阵列！
    const nemesis = Object.values(state?.survivors?.byId || {}).find((s) => s && s.status === 'hostile' && s.id !== 'lead') || null;
    const enemies = nemesis
        ? [
            {
                name: `${nemesis.name}（宿敌复仇）`,
                threat: Math.max(24, effectiveStrength - 2),
                tier: 'elite',
                nemesisId: nemesis.id,
            },
            {
                name: raid.title || '铁锈帮突击手',
                threat: Math.max(16, Math.round(effectiveStrength * 0.85)),
                tier: effectiveStrength >= 36 ? 'boss' : 'normal',
            },
        ]
        : (enemyTier === 'raider_siege'
            ? [
                { name: '铁锈帮围城头目', threat: Math.max(26, effectiveStrength), tier: 'boss' },
                { name: '铁锈帮重装突击手', threat: Math.max(18, Math.round(effectiveStrength * 0.72)), tier: 'elite' },
                { name: '改装焊枪手', threat: Math.max(15, Math.round(effectiveStrength * 0.62)), tier: 'normal' },
            ]
            : (enemyTier === 'raider_squad'
                ? [
                    { name: '铁锈帮突击手', threat: Math.max(20, effectiveStrength), tier: 'elite' },
                    { name: '废土摩托骑手', threat: Math.max(14, Math.round(effectiveStrength * 0.75)), tier: 'normal' },
                ]
                : null));
    return {
        combatId: raid.combatId,
        raidId: raid.id,
        day: raid.day,
        title: raid.title,
        enemyTier,
        effectiveStrength,
        campDefense,
        defenseBonusRatio: round2(Math.min(0.45, campDefense / Math.max(1, effectiveStrength * 2))),
        allies,
        ...(enemies ? { enemies } : {}),
        ...(nemesis ? { nemesisId: nemesis.id, nemesisName: nemesis.name } : {}),
        brief: `亲自迎战「${raid.title}」（威胁 ${effectiveStrength}${weaken > 0 ? `，已因情报削弱 -${weaken}` : ''}${nemesis ? `，宿敌「${nemesis.name}」领衔复仇` : ''}，营地防线 ${campDefense}，可参战助战成员 ${allies.length} 名）。`,
    };
}

const AUTO_DEFENSE_OUTCOME_LABELS = Object.freeze({ repelled: '击退来袭', contested: '险守防线', breached: '防线被破' });

// 依托防线迎击的纯判定（不改动 state）：界面预测与 resolveRaidAutoDefense 结算共用同一来源。
// strength 已扣除情报削弱 nextRaidWeaken；defense ≥ strength 击退，≥ round(strength*0.65) 险守，否则被破。
export function previewRaidAutoDefense(state, config, raidId) {
    const raid = state?.raids?.byId?.[raidId];
    if (!raid) return { ok: false, reason: 'raid-not-found', message: `未找到袭击事件：${raidId}` };
    const defense = Math.max(0, Number(state.camp?.defense) || 0);
    const weaken = Math.max(0, Math.floor(Number(state.camp?.nextRaidWeaken) || 0));
    const strength = Math.max(1, (Number(raid.effectiveStrength) || 18) - weaken);
    const outcome = defense >= strength
        ? 'repelled'
        : (defense >= Math.round(strength * 0.65) ? 'contested' : 'breached');
    return { ok: true, outcome, outcomeLabel: AUTO_DEFENSE_OUTCOME_LABELS[outcome], defense, strength, weaken };
}

export function resolveRaidAutoDefense(state, config, raidId, { sessionId = 'default-session' } = {}) {
    const raid = state?.raids?.byId?.[raidId];
    if (!raid) return { ok: false, reason: 'raid-not-found', message: `未找到袭击事件：${raidId}` };
    if (raid.status === 'resolved') return { ok: true, alreadyResolved: true, raid };

    const { outcome, outcomeLabel, defense, strength, weaken } = previewRaidAutoDefense(state, config, raidId);
    if (state.camp && weaken > 0) state.camp.nextRaidWeaken = 0;
    const rng = createSeededRng(`${sessionId}|raid-settle|${raid.day}|${raid.id}`);
    const members = raid.awayExpId ? campDefenders(state) : availableDefenders(state);
    if (state.awayRaidWarning?.raidId === raidId) state.awayRaidWarning = null;
    const difficulty = String(state?.startConfig?.difficulty || state?.camp?.difficulty || 'standard').trim().toLowerCase();
    const isHardcore = difficulty === 'hardcore';

    let moraleDelta = 0;
    let deltaPlan = {};
    const wounds = [];
    const deaths = [];

    if (outcome === 'repelled') {
        moraleDelta = 5;
        deltaPlan = { scrap: 4, food: 2 };
    } else if (outcome === 'contested') {
        moraleDelta = -4;
        deltaPlan = { wood: -4, scrap: -3 };
        if (members.length > 0) {
            const victim = members[rng.int(0, members.length - 1)];
            const maxInjuryCap = computeAutoRaidInjuryCap(victim, { strength, isHardcore });
            const w = applyWoundToMember(state, victim.id, 14, `raid:${raid.id}`, maxInjuryCap !== null ? { maxInjuryCap } : {});
            if (w) {
                wounds.push(w);
                if (w.died) deaths.push(w.survivorId);
            }
        }
    } else {
        moraleDelta = -10;
        const gap = Math.max(1, strength - defense);
        deltaPlan = {
            food: -Math.min(10, Math.ceil(gap * 0.35)),
            water: -Math.min(8, Math.ceil(gap * 0.25)),
            wood: -Math.min(8, Math.ceil(gap * 0.25)),
            scrap: -Math.min(8, Math.ceil(gap * 0.25)),
        };
        if (members.length > 0) {
            const hitCount = Math.min(members.length, gap >= 20 ? 2 : 1);
            const shuffled = members.slice();
            for (let i = 0; i < hitCount && shuffled.length > 0; i += 1) {
                const idx = rng.int(0, shuffled.length - 1);
                const victim = shuffled.splice(idx, 1)[0];
                const dmg = rng.int(22, 34);
                const maxInjuryCap = computeAutoRaidInjuryCap(victim, { strength, isHardcore });
                const w = applyWoundToMember(state, victim.id, dmg, `raid:${raid.id}`, maxInjuryCap !== null ? { maxInjuryCap } : {});
                if (w) {
                    wounds.push(w);
                    if (w.died) deaths.push(w.survivorId);
                }
            }
        } else if (!raid.awayExpId && defense === 0 && gap >= 26 && rng.next() < 0.35) {
            state.camp.deaths = (Number(state.camp.deaths) || 0) + 1;
            state.camp.memberCount = Math.max(1, (Number(state.camp.memberCount) || 2) - 1);
            deaths.push(`anonymous_day_${raid.day}`);
        }
    }

    const resourceDeltas = applyResourceLoss(state.camp, config, deltaPlan);
    state.camp.morale = clamp(Math.round(readMorale(state.camp.morale) + moraleDelta), 0, 100);

    raid.status = 'resolved';
    raid.mode = raid.mode || 'defend-auto';
    raid.outcome = outcome;
    raid.defenseAtResolve = defense;
    raid.resourceDeltas = resourceDeltas;
    raid.moraleDelta = moraleDelta;
    raid.wounds = wounds;
    raid.deaths = deaths;

    const resLabelMap = {
        food: '食物',
        water: '净水',
        scrap: '废料',
        wood: '木材',
        fuel: '燃料',
        medicine: '药品',
        meds: '药品',
        ammo: '弹药',
        power: '电力',
    };
    const deltaBits = Object.entries(resourceDeltas || {})
        .filter(([, v]) => Number(v) !== 0)
        .map(([k, v]) => `${resLabelMap[k] || k}${v > 0 ? `+${v}` : v}`);
    if (moraleDelta) deltaBits.push(`士气${moraleDelta > 0 ? `+${moraleDelta}` : moraleDelta}`);

    const lossBits = Object.entries(resourceDeltas || {})
        .filter(([, v]) => Number(v) < 0)
        .map(([k, v]) => `${resLabelMap[k] || k}${v}`);
    const livingWounds = wounds.filter((w) => w && !w.died);
    const woundNotes = livingWounds.map((w) => {
        const subject = w.isProtagonist ? `主角${w.name}` : `守卫${w.name}`;
        const severe = w.clampedByProtection || w.total >= 70;
        return severe ? `${subject}重伤告急（伤势 ${w.total}%）` : `${subject}负伤（伤势 ${w.total}%）`;
    });
    const consequenceParts = [];
    if (outcome === 'breached' && lossBits.length > 0) {
        consequenceParts.push(`物资失窃（${lossBits.join('、')}）`);
    } else if (outcome === 'contested' && lossBits.length > 0) {
        consequenceParts.push(`防线损耗（${lossBits.join('、')}）`);
    }
    if (woundNotes.length > 0) {
        consequenceParts.push(woundNotes.join('、'));
    }
    const needsUrgentAdvice = outcome === 'breached' || livingWounds.some((w) => w.clampedByProtection || w.total >= 70);
    if (needsUrgentAdvice) {
        consequenceParts.push('请尽快救治伤员并修筑防线');
    }
    const consequenceSuffix = consequenceParts.length > 0 ? `；${consequenceParts.join('，')}` : '';

    const summaryLine = `第 ${raid.day} 天袭击「${raid.title}」防线结算：${outcomeLabel}（防御 ${defense} vs 威胁 ${strength}${deaths.length ? `，阵亡 ${deaths.length} 人` : ''}）${consequenceSuffix}。`;
    appendChronicleEntry(state, {
        id: `chr_raid_${raid.id}`,
        kind: 'event',
        day: raid.day,
        title: `第${raid.day}天·${raid.title}（${outcomeLabel}）`,
        overview: `营地依托防线迎击「${raid.title}」，最终${outcomeLabel}。`,
        details: `防线强度 ${defense} 对抗来袭威胁 ${strength}，${wounds.length ? `守卫中 ${wounds.length} 人挂彩` : '全员守住阵地'}${woundNotes.length ? `（${woundNotes.join('、')}）` : ''}${deaths.length ? `，${deaths.length} 人阵亡` : ''}${outcome === 'breached' ? '；部分物资失窃，亟需救治伤员并修筑防线' : ''}。`,
        impact: deltaBits.join('、') || '局势已定',
        location: state.camp?.name || '据点防线',
        outcome,
        tags: ['袭击', outcomeLabel],
    });
    state.raids.history.push({
        raidId: raid.id,
        day: raid.day,
        title: raid.title,
        mode: raid.mode,
        outcome,
        defense,
        strength,
        deaths: deaths.slice(),
        summary: summaryLine,
    });
    recordFullMoonMilestoneIfCleared(state, raid, outcome);
    if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
    state.pendingBriefLines.push(summaryLine);

    return { ok: true, raid, summaryLine };
}

export function settleOverdueRaidsAuto(state, config, { sessionId = 'default-session', currentDay = 1 } = {}) {
    const settled = [];
    for (const raid of Object.values(state?.raids?.byId || {})) {
        if (raid && raid.status === 'pending' && Number(raid.day) < Number(currentDay)) {
            const res = resolveRaidAutoDefense(state, config, raid.id, { sessionId });
            if (res.ok) settled.push(res.raid);
        }
    }
    return settled;
}

export function applyRaidRespondOp(state, config, op, { sessionId = 'default-session' } = {}) {
    if (!state.raids || typeof state.raids !== 'object') {
        state.raids = createInitialRaidsState();
    }
    const raid = state.raids.byId?.[op.raidId];
    if (!raid) {
        return { ok: false, reason: 'raid-not-found', message: `袭击不存在：${op.raidId}` };
    }
    if (raid.status === 'resolved') {
        return { ok: false, reason: 'raid-already-resolved', message: `袭击 ${raid.title} 已结算` };
    }
    if (op.mode === 'defend-auto') {
        return resolveRaidAutoDefense(state, config, raid.id, { sessionId });
    }
    if (op.mode === 'fight-in-person') {
        if (raid.status === 'warning') return { ok: false, reason: 'raid-leader-away' };
        if (isUnderTreatment(state.camp, 'lead')) return { ok: false, reason: 'under-treatment', message: '疗伤中，暂时无法迎战。' };
        raid.status = 'in-combat';
        raid.mode = 'fight-in-person';
        if (op.combatId) raid.combatId = String(op.combatId);
        raid.encounter = buildRaidCombatEncounter(state, raid, config);
        return { ok: true, raid, encounter: raid.encounter };
    }
    return { ok: false, reason: 'invalid-raid-mode', message: `不支持的迎战模式：${op.mode}` };
}

export function applyRaidCombatReport(state, config, op) {
    const combatId = String(op?.combatId || '').trim();
    if (!combatId || !state?.raids?.byId) return { ok: true, matchedRaid: false };

    const raid = Object.values(state.raids.byId).find((r) => r && r.combatId === combatId && r.status !== 'resolved' && r.status !== 'warning');
    if (!raid) return { ok: true, matchedRaid: false };

    const outcomeRaw = op.outcome;
    let outcome;
    let moraleDelta = 0;
    let deltaPlan = {};
    let nemesisCleared = null;
    if (outcomeRaw === 'victory') {
        outcome = 'repelled';
        moraleDelta = 8;
        deltaPlan = { scrap: 6, food: 3 };
        const nemId = raid.encounter?.nemesisId;
        const nem = nemId ? state.survivors?.byId?.[nemId] : null;
        if (nem && nem.status === 'hostile') {
            deltaPlan.scrap = (deltaPlan.scrap || 0) + 6;
            nem.grudge = false;
            nem.nemesisDefeatedDay = state.clock?.day || raid.day;
            nem.status = 'wild';
            nemesisCleared = nem.name;
        }
    } else if (outcomeRaw === 'draw' || outcomeRaw === 'flee' || outcomeRaw === 'cancelled') {
        outcome = 'contested';
        moraleDelta = -4;
        deltaPlan = { wood: -3, scrap: -2 };
    } else {
        outcome = 'breached';
        moraleDelta = -10;
        deltaPlan = { food: -6, water: -4, scrap: -5 };
    }
    if (state.camp && Number(state.camp.nextRaidWeaken) > 0) state.camp.nextRaidWeaken = 0;

    const wounds = [];
    const deaths = [];
    const rawWounds = Array.isArray(op.wounds)
        ? op.wounds
        : (op.wounds && typeof op.wounds === 'object'
            ? Object.entries(op.wounds).map(([survivorId, amount]) => ({ survivorId, amount }))
            : []);
    for (const item of rawWounds) {
        const sId = String(item?.survivorId || item?.id || '').trim();
        const rawAmt = Number(item?.amount ?? item?.damage ?? item?.injury);
        const sevFallback = item?.dead ? 100 : (item?.severity === 'heavy' ? 35 : (item?.severity === 'medium' ? 22 : (item?.label ? 14 : 0)));
        const amt = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : sevFallback;
        if (!sId || amt <= 0) continue;
        const w = applyWoundToMember(state, sId, amt, `raid-combat:${raid.id}`);
        if (w) {
            const targetSurv = state.survivors?.byId?.[sId];
            if (targetSurv && !w.died) {
                if (!Array.isArray(targetSurv.wounds)) targetSurv.wounds = [];
                targetSurv.wounds.push({ label: String(item?.label || '袭营战伤'), severity: item?.severity || (amt >= 30 ? 'heavy' : 'minor') });
            }
            wounds.push(w);
            if (w.died) deaths.push(w.survivorId);
        }
    }

    const resourceDeltas = applyResourceLoss(state.camp, config, deltaPlan);
    state.camp.morale = clamp(Math.round(readMorale(state.camp.morale) + moraleDelta), 0, 100);

    raid.status = 'resolved';
    raid.mode = 'fight-in-person';
    raid.outcome = outcome;
    raid.defenseAtResolve = Number(state.camp?.defense) || 0;
    raid.resourceDeltas = resourceDeltas;
    raid.moraleDelta = moraleDelta;
    raid.wounds = wounds;
    raid.deaths = deaths;
    raid.encounter = null;

    const outcomeLabel = outcome === 'repelled' ? '亲战击退' : (outcome === 'contested' ? '苦战稳住' : '亲战失利防线受损');
    const nemNote = nemesisCleared ? `，挫败宿敌「${nemesisCleared}」并额外缴获废铁 +6` : '';
    const summaryLine = `袭击「${raid.title}」亲自迎战战报：${outcomeLabel}${nemNote}（士气 ${moraleDelta >= 0 ? '+' : ''}${moraleDelta}${deaths.length ? `，阵亡 ${deaths.length} 人` : ''}）。`;
    const resNameMap = { food: '口粮', water: '净水', wood: '木材', scrap: '废铁', meds: '药品', medicine: '药品', power: '电力' };
    const deltaBits = Object.entries(resourceDeltas || {})
        .filter(([, v]) => Number(v) !== 0)
        .map(([k, v]) => `${resNameMap[k] || k}${v > 0 ? `+${v}` : v}`);
    if (moraleDelta) deltaBits.push(`士气${moraleDelta > 0 ? `+${moraleDelta}` : moraleDelta}`);
    const fighters = availableDefenders(state).map(s => s.name || s.id);
    appendChronicleEntry(state, {
        id: `chr_raid_${raid.id}`,
        kind: 'event',
        day: raid.day,
        title: `第${raid.day}天·${raid.title}（${outcomeLabel}）`,
        overview: `营长率队亲自迎战「${raid.title}」，最终${outcomeLabel}。`,
        details: `营地防线（防御 ${raid.defenseAtResolve}）配合现场迎战，${wounds.length ? `战斗中 ${wounds.length} 人负伤` : '成功守住避难所'}${deaths.length ? `，${deaths.length} 人阵亡` : ''}。`,
        impact: deltaBits.join('、') || '防线稳固',
        participants: fighters,
        location: state.camp?.name || '据点外围防线',
        outcome,
        tags: ['袭击', '亲自迎战', outcomeLabel],
    });
    state.raids.history.push({
        raidId: raid.id,
        day: raid.day,
        title: raid.title,
        mode: 'fight-in-person',
        outcome,
        combatId,
        deaths: deaths.slice(),
        summary: summaryLine,
    });
    recordFullMoonMilestoneIfCleared(state, raid, outcome);
    if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
    state.pendingBriefLines.push(summaryLine);

    return { ok: true, matchedRaid: true, raid, summaryLine };
}

export function listPendingRaids(state) {
    return Object.values(state?.raids?.byId || {}).filter((r) => r && r.status !== 'resolved');
}
