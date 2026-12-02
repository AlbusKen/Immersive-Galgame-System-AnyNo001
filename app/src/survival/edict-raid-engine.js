// 生存版法令与袭击引擎（计划第 19 节 P5，纯函数）：
// - 法令（二选一，以士气换效率）：战时加班令（工效 +25%、建造力 +0.35/人、每日士气 -3） vs 休整配给令（每日士气 +3、工效 -10%）；
// - 袭击结算：时间线到期 raid 节点挂起，支持「亲自迎战」（生成确定性 combatId 与营地助战队列，经 combat-report 回写）或「依托防线自动迎击」。
// 严禁导入 visual、host、core。

import { createSeededRng, hashSeed32 } from './day-settle.js';
import { buildSurvivorSkillCharacter } from './survivor-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';

export const CAMP_EDICTS = Object.freeze({
    none: Object.freeze({
        id: 'none',
        name: '常规作息',
        shortLabel: '常规',
        description: '维持常规排班，无士气与工效修正。',
        workEffDelta: 0,
        buildPowerBonus: 0,
        dailyMoraleDelta: 0,
    }),
    overtime: Object.freeze({
        id: 'overtime',
        name: '战时加班令',
        shortLabel: '加班令',
        description: '以士气换效率：生产效率 +25%，施工建造力 +0.35/人，每日士气 -3。',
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

export function applyWoundToMember(state, survivorId, amount, reason = 'raid') {
    const surv = state?.survivors?.byId?.[survivorId];
    if (!surv || surv.status !== 'member') return null;
    const add = Math.max(0, Math.round(Number(amount) || 0));
    if (add <= 0) return null;
    surv.injury = Math.min(100, (Number(surv.injury) || 0) + add);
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
        added: add,
        total: surv.injury,
        died,
        reason,
    };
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

export function buildRaidCombatEncounter(state, raid, config) {
    const members = Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'member' && s.id !== 'lead');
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
    const effectiveStrength = Number(raid?.effectiveStrength) || 20;
    const enemyTier = effectiveStrength >= 36 ? 'raider_siege' : (effectiveStrength >= 24 ? 'raider_squad' : 'raider_probe');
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
        brief: `亲自迎战「${raid.title}」（威胁 ${effectiveStrength}，营地防线 ${campDefense}，可参战助战成员 ${allies.length} 名）。`,
    };
}

export function resolveRaidAutoDefense(state, config, raidId, { sessionId = 'default-session' } = {}) {
    const raid = state?.raids?.byId?.[raidId];
    if (!raid) return { ok: false, reason: 'raid-not-found', message: `未找到袭击事件：${raidId}` };
    if (raid.status === 'resolved') return { ok: true, alreadyResolved: true, raid };

    const defense = Math.max(0, Number(state.camp?.defense) || 0);
    const strength = Math.max(1, Number(raid.effectiveStrength) || 18);
    const rng = createSeededRng(`${sessionId}|raid-settle|${raid.day}|${raid.id}`);
    const members = Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'member');

    let outcome;
    let moraleDelta = 0;
    let deltaPlan = {};
    const wounds = [];
    const deaths = [];

    if (defense >= strength) {
        outcome = 'repelled';
        moraleDelta = 5;
        deltaPlan = { scrap: 4, food: 2 };
    } else if (defense >= Math.round(strength * 0.65)) {
        outcome = 'contested';
        moraleDelta = -4;
        deltaPlan = { wood: -4, scrap: -3 };
        if (members.length > 0) {
            const victim = members[rng.int(0, members.length - 1)];
            const w = applyWoundToMember(state, victim.id, 14, `raid:${raid.id}`);
            if (w) {
                wounds.push(w);
                if (w.died) deaths.push(w.survivorId);
            }
        }
    } else {
        outcome = 'breached';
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
                const w = applyWoundToMember(state, victim.id, dmg, `raid:${raid.id}`);
                if (w) {
                    wounds.push(w);
                    if (w.died) deaths.push(w.survivorId);
                }
            }
        } else if (defense === 0 && gap >= 26 && rng.next() < 0.35) {
            state.camp.deaths = (Number(state.camp.deaths) || 0) + 1;
            state.camp.memberCount = Math.max(1, (Number(state.camp.memberCount) || 2) - 1);
            deaths.push(`anonymous_day_${raid.day}`);
        }
    }

    const resourceDeltas = applyResourceLoss(state.camp, config, deltaPlan);
    state.camp.morale = clamp(Math.round((Number(state.camp.morale) || 60) + moraleDelta), 0, 100);

    raid.status = 'resolved';
    raid.mode = raid.mode || 'defend-auto';
    raid.outcome = outcome;
    raid.defenseAtResolve = defense;
    raid.resourceDeltas = resourceDeltas;
    raid.moraleDelta = moraleDelta;
    raid.wounds = wounds;
    raid.deaths = deaths;

    const outcomeLabel = outcome === 'repelled' ? '击退来袭' : (outcome === 'contested' ? '险守防线' : '防线被破');
    const summaryLine = `第 ${raid.day} 天袭击「${raid.title}」防线结算：${outcomeLabel}（防御 ${defense} vs 威胁 ${strength}${deaths.length ? `，阵亡 ${deaths.length} 人` : ''}）。`;
    const deltaBits = Object.entries(resourceDeltas || {})
        .filter(([, v]) => Number(v) !== 0)
        .map(([k, v]) => `${k}${v > 0 ? `+${v}` : v}`);
    if (moraleDelta) deltaBits.push(`士气${moraleDelta > 0 ? `+${moraleDelta}` : moraleDelta}`);
    appendChronicleEntry(state, {
        id: `chr_raid_${raid.id}`,
        kind: 'event',
        day: raid.day,
        title: `第${raid.day}天·${raid.title}（${outcomeLabel}）`,
        overview: `营地依托防线迎击「${raid.title}」，最终${outcomeLabel}。`,
        details: `防线强度 ${defense} 对抗来袭威胁 ${strength}，${wounds.length ? `守卫中 ${wounds.length} 人挂彩` : '全员守住阵地'}${deaths.length ? `，${deaths.length} 人阵亡` : ''}。`,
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

    const raid = Object.values(state.raids.byId).find((r) => r && r.combatId === combatId && r.status !== 'resolved');
    if (!raid) return { ok: true, matchedRaid: false };

    const outcomeRaw = op.outcome;
    let outcome;
    let moraleDelta = 0;
    let deltaPlan = {};
    if (outcomeRaw === 'victory') {
        outcome = 'repelled';
        moraleDelta = 8;
        deltaPlan = { scrap: 6, food: 3 };
    } else if (outcomeRaw === 'draw' || outcomeRaw === 'flee' || outcomeRaw === 'cancelled') {
        outcome = 'contested';
        moraleDelta = -4;
        deltaPlan = { wood: -3, scrap: -2 };
    } else {
        outcome = 'breached';
        moraleDelta = -10;
        deltaPlan = { food: -6, water: -4, scrap: -5 };
    }

    const wounds = [];
    const deaths = [];
    const rawWounds = Array.isArray(op.wounds)
        ? op.wounds
        : (op.wounds && typeof op.wounds === 'object'
            ? Object.entries(op.wounds).map(([survivorId, amount]) => ({ survivorId, amount }))
            : []);
    for (const item of rawWounds) {
        const sId = String(item?.survivorId || item?.id || '').trim();
        const amt = Number(item?.amount ?? item?.damage ?? item?.injury ?? 0);
        if (!sId || amt <= 0) continue;
        const w = applyWoundToMember(state, sId, amt, `raid-combat:${raid.id}`);
        if (w) {
            wounds.push(w);
            if (w.died) deaths.push(w.survivorId);
        }
    }

    const resourceDeltas = applyResourceLoss(state.camp, config, deltaPlan);
    state.camp.morale = clamp(Math.round((Number(state.camp.morale) || 60) + moraleDelta), 0, 100);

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
    const summaryLine = `袭击「${raid.title}」亲自迎战战报：${outcomeLabel}（士气 ${moraleDelta >= 0 ? '+' : ''}${moraleDelta}${deaths.length ? `，阵亡 ${deaths.length} 人` : ''}）。`;
    const resNameMap = { food: '口粮', water: '净水', wood: '木材', scrap: '废铁', meds: '药品', power: '电力' };
    const deltaBits = Object.entries(resourceDeltas || {})
        .filter(([, v]) => Number(v) !== 0)
        .map(([k, v]) => `${resNameMap[k] || k}${v > 0 ? `+${v}` : v}`);
    if (moraleDelta) deltaBits.push(`士气${moraleDelta > 0 ? `+${moraleDelta}` : moraleDelta}`);
    const fighters = Object.values(state.survivors?.byId || {})
        .filter((s) => s && s.status === 'member')
        .map((s) => s.name || s.id);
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
    if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
    state.pendingBriefLines.push(summaryLine);

    return { ok: true, matchedRaid: true, raid, summaryLine };
}

export function listPendingRaids(state) {
    return Object.values(state?.raids?.byId || {}).filter((r) => r && r.status !== 'resolved');
}
