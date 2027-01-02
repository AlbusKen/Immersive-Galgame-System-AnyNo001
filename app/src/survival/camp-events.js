// 营地事件只从导演操作落地；回放不抽题。
// - 同伴日常闲聊气泡（npc_visit）忽略/跳过零惩罚，杜绝逼玩家反复等副模型；
// - 严禁导入 visual / host / core。

import { applyResourceChange, getResourceDefsMap } from './camp-engine.js';
import { assignPersonalQuest, evaluateRecruitPersuasionCheck, resolveCampResourceId } from './survivor-engine.js';
import { spawnWastelandVisitor } from './expedition-planner.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { activeSquadIds, isDetained, isProtagonistAway, registerCampRecruits } from './camp-intrigue-engine.js';
import { applyAutonomousEventResolution, evaluateAutonomousEventHandling } from './camp-npc-autonomy.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { createSeededRng } from './seeded-rng.js';
import { SETTLEMENT_IDS, WASTELAND_SETTLEMENTS } from './faction-diplomacy-engine.js';
import { eventCheckId, eventVisitorId } from './turn-journal/ops-schema.js';
import { resolveStoryBlueprintOffer } from './story-blueprints.js';
import { validateEventSettlements } from './event-settlement-rules.js';
import { applyRadioSpawnOp } from './radio-engine.js';

export const DEFAULT_EVENT_COOLDOWN_DAYS = 6;

export function createInitialEventsState() {
    return {
        byId: {},
        spawnedDays: [],
        triggeredHistory: {},
        onceTriggeredIds: [],
        ops: [],
    };
}

export function ensureEventsHistoryState(state) {
    if (!state.events) state.events = createInitialEventsState();
    if (!state.events.triggeredHistory || typeof state.events.triggeredHistory !== 'object') {
        state.events.triggeredHistory = {};
    }
    if (!Array.isArray(state.events.onceTriggeredIds)) {
        state.events.onceTriggeredIds = Array.isArray(state.events.uniqueTriggeredIds)
            ? state.events.uniqueTriggeredIds.slice()
            : [];
    }
    return state.events;
}

export function buildEventDedupeKeys(spec = {}) {
    const keys = [];
    const code = String(spec.code || spec.templateId || '').trim();
    const kind = String(spec.kind || '').trim();
    const npcKey = String(spec.npcId || spec.npcName || '').trim();
    const titleKey = String(spec.title || spec.badgeLabel || '').trim();

    if (code && code !== 'ai_director') {
        keys.push(`tpl:${code}`);
        if (npcKey) keys.push(`tpl:${code}:${npcKey}`);
    }
    if (kind === 'npc_visit' && npcKey) {
        keys.push(`npc_visit:${npcKey}`);
    }
    if ((!code || code === 'ai_director') && titleKey) {
        keys.push(`title:${titleKey}`);
    }
    return Array.from(new Set(keys));
}

export function checkEventCooldown(state, spec = {}, targetDay = 1) {
    const events = ensureEventsHistoryState(state);
    const day = Math.max(1, Number(targetDay) || 1);
    const onceId = String(spec.onceId || spec.uniqueId || spec.code || spec.templateId || spec.eventId || spec.title || '').trim();
    if (spec.onceOnly === true && onceId && events.onceTriggeredIds.includes(onceId)) {
        return { blocked: true, reason: 'event-once-only', onceId };
    }
    const rawCd = Number(spec.cooldownDays);
    const cooldownDays = Number.isFinite(rawCd) && rawCd >= 0 ? rawCd : DEFAULT_EVENT_COOLDOWN_DAYS;
    if (cooldownDays > 0) {
        for (const key of buildEventDedupeKeys(spec)) {
            const lastDay = Number(events.triggeredHistory[key]);
            if (Number.isFinite(lastDay) && (day - lastDay) < cooldownDays) {
                return { blocked: true, reason: 'event-cooldown', key, lastDay, cooldownDays };
            }
        }
    }
    return { blocked: false, reason: null };
}

export function recordEventTriggeredHistory(state, record = {}, targetDay = 1) {
    const events = ensureEventsHistoryState(state);
    const day = Math.max(1, Number(targetDay) || Number(record.day) || 1);
    for (const key of buildEventDedupeKeys(record)) {
        events.triggeredHistory[key] = day;
    }
    if (record.onceOnly === true) {
        const onceId = String(record.onceId || record.uniqueId || record.code || record.templateId || record.id || record.title || '').trim();
        if (onceId && !events.onceTriggeredIds.includes(onceId)) {
            events.onceTriggeredIds.push(onceId);
        }
    }
}

export function shouldEventAutoPopup(kind) {
    return kind === 'urgent' || kind === 'crisis';
}

export function getEventChoices(ev) {
    return Array.isArray(ev?.choices) ? ev.choices : [];
}

export function listActiveSpecialEvents(state) {
    return Object.values(state?.events?.byId || {}).filter((ev) => ev && ev.status === 'active' && !ev.important);
}

function majorThreshold(state, round = 'first') {
    return createSeededRng(`${state.startConfig?.seed || 'default'}|camp-major|${round}`).int(3, 5);
}

export function majorEventDue(state) {
    return (state.events?.ordinaryCount ?? 0) >= (state.events?.majorThreshold ?? majorThreshold(state));
}

export function applyEventDemoteOp(state, op) {
    const event = state.events?.byId?.[op.eventId];
    if (!event) return { ok: false, reason: 'event-not-found' };
    if (event.important && event.status === 'active') {
        delete event.important;
        state.events.ordinaryCount = (state.events.ordinaryCount ?? 0) + 1;
    }
    return { ok: true, event };
}

// 仅处理成功结案的新楼层。旧日志没有结案回执，绝不根据已有纪要补造往事。
const MEMORY_DAYS = 20;
const MEMORY_LIMIT = 64;

function dispositionOf(text) {
    if (/放走|放过|放行|释放|饶命|饶过|网开一面|不杀|^放$/.test(text)) return '放';
    if (/处决|击杀|斩杀|杀死|杀掉|枪毙|灭口|^杀$/.test(text)) return '杀';
    if (/羞辱|示众|侮辱|游街|掌掴/.test(text)) return '羞辱';
    if (/收编|招降|收留|投诚|招募|正式入营/.test(text)) return '收编';
    if (/驱离|赶走|逐出|缴械|击退/.test(text)) return '驱离';
    if (/救助|救治|施救|救下|援助|赠粮/.test(text)) return '救助';
    return '';
}

function eventFaction(state, ev, visitors) {
    if (ev.visitorName) return '';
    const source = ev.factionId || ev.settlementId || visitors.find(s => s.hostileSource)?.hostileSource;
    if (SETTLEMENT_IDS.includes(source)) return source;
    if (ev.code === 'raider_scout_extort' || source === 'raider_scout_extort' || source === 'raider_ambush'
        || (ev.threatId && state.threat?.active?.id === ev.threatId && state.threat.active.archetype === 'raider_ambush')) return 'raider_ambush';
    const text = `${ev.title} ${ev.summary}`;
    if (text.includes('铁锈帮')) return 'raider_ambush';
    return SETTLEMENT_IDS.find(id => text.includes(WASTELAND_SETTLEMENTS[id].name)) || '';
}

function conflictDirection(state, factionId, disposition, failed, prior, rng) {
    const settlement = state.diplomacy?.settlements?.[factionId];
    const hostile = factionId === 'raider_ambush' || settlement?.hostile || settlement?.tier === 'hostile';
    if (!factionId || (!hostile && !['杀', '羞辱', '驱离'].includes(disposition))) return '';
    // 聚落可出借的兵力作为战力基准；流寇参考同源危机规模。只回看有界的近期冲突。
    const power = WASTELAND_SETTLEMENTS[factionId]?.troopAidDefense
        ?? (state.threat?.active?.archetype === factionId ? state.threat.active.severity : 20);
    const conflicts = prior.filter(h => h.factionId === factionId && h.direction).length
        + (state.threat?.history || []).slice(-8).filter(h => h.archetype === factionId).length
        + (state.diplomacy?.hostileEvents || []).slice(-8).filter(h => h.settlementId === factionId).length;
    const pressure = Math.min(0.2, conflicts * 0.05) + ((Number(power) || 20) - 18) / 100;
    const defense = Math.min(0.22, (Number(state.camp.defense) || 0) / 180)
        + Math.min(0.14, (Number(state.camp.memberCount) || 1) * 0.015);
    const bias = { 杀: 0.28, 羞辱: 0.32, 放: -0.27, 收编: -0.22, 救助: -0.28, 驱离: 0.06 }[disposition] || 0;
    const anger = 0.49 + bias + pressure - defense + (failed ? 0.1 : 0);
    return rng.next() < Math.min(0.94, Math.max(0.06, anger)) ? '激怒' : '震慑';
}

function rememberEnding(state, ev, { choice, visitor, failed, chronicleId, proposal, combatReport } = {}) {
    const day = Number(state.clock?.day || ev.day) || 1;
    const prior = (state.eventCallbacks || []).filter(h => day - h.day <= MEMORY_DAYS);
    const visitors = visitor ? [visitor] : [];
    // 通常六段内结束，按段号直取检定及对应的两位访客，不扫描幸存者或纪要。
    let check;
    if (state.eventChecks) {
        for (let i = 1; i <= 6; i++) {
            const key = eventCheckId(ev.id, i);
            if (state.eventChecks[key]?.eventId !== ev.id) continue;
            check = state.eventChecks[key];
            for (const slot of [1, 2]) {
                const person = state.survivors?.byId?.[eventVisitorId(key, slot)];
                if (person?.eventCheck === key) visitors.push(person);
            }
        }
    }
    const factionId = eventFaction(state, ev, visitors);
    const participants = [...new Set([ev.npcName || state.survivors?.byId?.[ev.npcId]?.name, ...visitors.map(v => v.name)].filter(Boolean))];
    const summary = String(ev.outcomeText || ev.resolution || ev.summary || ev.title).slice(0, 80);
    const missed = failed || (!ev.checkOutcome && check?.passed === false);
    resolveStoryBlueprintOffer(state, ev, { proposal, failed: missed, combatReport });
    const disposition = visitors.some(v => v.status === 'member') ? '收编'
        : missed ? '失手' : dispositionOf(choice?.label || '') || dispositionOf(summary);
    const rng = createSeededRng(`${state.startConfig?.seed || 'default'}|${day}|${ev.id}|ending`);
    const direction = conflictDirection(state, factionId, disposition, missed, prior, rng);
    const type = direction === '激怒' ? '报复' : direction === '震慑' ? '震慑'
        : ['救助', '放'].includes(disposition) ? '报恩' : participants.length && !missed ? '再遇' : '后果';
    const factionName = WASTELAND_SETTLEMENTS[factionId]?.name || (factionId ? '铁锈帮' : '');
    const serial = (prior.at(-1)?.serial || 0) + 1;
    const record = {
        id: `echo:${day}:${serial}`,
        serial, day, eventId: ev.id, title: ev.title,
        participants, summary, type, factionId, factionName, disposition, direction,
        expiresDay: direction ? day + rng.int(7, 14) : null, count: 0,
        chronicleId: chronicleId?.slice(0, 96),
        visitorIds: visitors.filter(v => v.eventCheck).map(v => v.id),
    };
    state.eventCallbacks = [...prior, record].slice(-MEMORY_LIMIT);
    if (direction === '震慑') {
        (state.pendingBriefLines ??= []).push(`哨兵捎来口信：${factionName}的探子收起了旗子，绕开咱们的围墙走了。`);
    }
}

// 仅供客户端选题，重放只兑现已落盘的关联。
export function planEventCallback(state, day = state?.clock?.day || 1) {
    const all = state?.eventCallbacks;
    if (!all?.length) return null;
    if (state.lastCallbackDay === day) return null;
    const rng = createSeededRng(`${state.startConfig?.seed || 'default'}|${day}|callback`);
    if (rng.next() >= 0.30) return null;
    const eligible = all.filter(h => h.type !== '震慑' && h.count < 2 && day - h.day >= 3 && day - h.day <= MEMORY_DAYS);
    const picked = rng.pickWeighted(eligible, h =>
        (h.type === '报复' ? 8 : h.type === '报恩' ? 3 : 1) / (1 + h.count));
    // 入营可能晚于结案。仅借仍在营且未被识破的访客写出一点异状，不替玩家调查。
    if (rng.next() < 0.09) {
        let away;
        for (const h of eligible) {
            if (!h.visitorIds?.length) continue;
            const id = h.visitorIds.find(key => state.survivors?.byId?.[key]?.isMole
                && state.survivors.byId[key].status === 'member' && state.camp?.intrigue?.hiddenRoles?.[key] === 'spy'
                && !isDetained(state.camp, key) && !(away ??= activeSquadIds(state)).has(key));
            if (id) return { ...h, direction: '', type: '后果', visitorName: state.survivors.byId[id].name, dayDue: day };
        }
    }
    return picked ? { ...picked, dayDue: day } : null;
}

function redeemCallback(state, source, event) {
    source.count++;
    state.lastCallbackDay = source.lastDay = event.day;
    event.memoryHook = source.id;
    event.continuationType ||= source.type;
    if (source.factionId && !event.visitorName) event.factionId = source.factionId;
}

function resolveEventResKey(camp, config, rawKey) {
    if (rawKey === 'medicine' || rawKey === 'meds') {
        return resolveCampResourceId(camp, config, ['medicine', 'meds'], '药品');
    }
    return rawKey;
}

const CRAFT_ITEM_LABEL_MAP = Object.freeze({
    frag_grenade: '废土破片雷',
    caltrops: '铁蒺藜阵',
    stim_shot: '肾上腺素针',
    smoke_bomb: '烟雾遮蔽弹',
});

function sanitizeInlinePresetChoice(rawChoice, fallbackId = 'preset_1', npcId) {
    if (!rawChoice || typeof rawChoice !== 'object') return null;
    const label = String(rawChoice.label || '').trim().slice(0, 64);
    if (!label) return null;
    const [code] = validateEventSettlements([rawChoice], { source: 'director', participants: npcId ? [npcId] : [] }) || [];
    if (!code) return null;
    return {
        id: String(rawChoice.id || fallbackId).trim().slice(0, 64) || fallbackId,
        label,
        desc: String(rawChoice.desc || '').trim().slice(0, 200),
        outcomeText: String(rawChoice.outcomeText || '').trim().slice(0, 320),
        ...code,
    };
}

// 终态按重放顺序先到先得；triggered 是主角处理中，仅允许继续结案。
// 忽略仍只接受 active，避免已介入的事件重新触发忽略后果。
// 判定必须先于任何消耗、奖励或忽略后果。
function canApplyEventTerminalTransition(event, targetStatus) {
    return event.status === 'active' || (targetStatus === 'resolved' && event.status === 'triggered');
}

// Phase 5：零等待多选事件决策结算（event-resolve op；同时支持 IGS 沉浸事件预选项的预制结果内联结算）
export function applyEventResolveOp(state, config, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (!canApplyEventTerminalTransition(ev, 'resolved')) return { ok: true, event: ev, alreadyHandled: true };

    const choices = getEventChoices(ev);
    let choice = choices.find((c) => c.id === op.choiceId) || null;
    if (!choice && op.presetChoice && typeof op.presetChoice === 'object') {
        choice = sanitizeInlinePresetChoice(op.presetChoice, op.choiceId, ev.npcId);
    }
    if (!choice) {
        return { ok: false, reason: 'event-choice-not-found', message: `未找到事件选项：${op.choiceId}` };
    }

    const camp = state.camp;
    const resDefs = getResourceDefsMap(config);

    // 1. 校验并扣除消耗
    const resolvedCosts = {};
    for (const [rawKey, rawNeed] of Object.entries(choice.cost || {})) {
        const need = Number(rawNeed) || 0;
        if (need <= 0) continue;
        const resKey = resolveEventResKey(camp, config, rawKey);
        const have = Number(camp?.resources?.[resKey]) || 0;
        if (have + 1e-9 < need) {
            return {
                ok: false,
                reason: 'insufficient-resources',
                missing: resKey,
                message: `${resDefs.get(resKey)?.name || resKey}不足（需要 ${need}，当前 ${Math.floor(have)}）`,
            };
        }
        resolvedCosts[resKey] = need;
    }

    const impactBits = [];
    for (const [resKey, need] of Object.entries(resolvedCosts)) {
        applyResourceChange(camp, config, resKey, -need);
        impactBits.push(`${resDefs.get(resKey)?.name || resKey}-${need}`);
    }

    // 2. 属性过判定（若该选项需要过属性判定：通过拿完整收益+潜在线索，失手走受挫后果）
    let checkOutcome = null;
    let clueUnlocked = false;
    let clueTextUnlocked = '';
    if (choice.check && typeof choice.check === 'object') {
        const day = Number(state.clock?.day) || ev.day || 1;
        const score = resolveProtagonistStatScore(state, choice.check.stat, ctx?.getAbilityScore || null);
        const npcBonus = (ev.npcId && choice.check.stat === 'cha')
            ? ((Number(state.survivors?.byId?.[ev.npcId]?.dims?.好感) || 0) >= 35 ? 2 : 0)
            : 0;
        const resCheck = runCampSkillCheck({
            state,
            tags: choice.check.tags,
            stat: choice.check.stat,
            dc: Number(choice.check.dc) || 12,
            score,
            bonus: npcBonus,
            seed: `${ctx?.sessionId || state.startConfig?.seed || 'default'}|evchk|${day}|${ev.id}|${choice.id}`,
        });
        checkOutcome = {
            passed: resCheck.passed,
            tier: resCheck.tier,
            stat: resCheck.stat,
            statLabel: resCheck.statLabel,
            outcomeBadge: resCheck.outcomeBadge,
            clueUnlocked: false,
            clueText: '',
        };
    }

    // 3. 结算收益与后果（过判定失手则采用 failEffects）
    const checkFailed = Boolean(checkOutcome && !checkOutcome.passed);
    const eff = checkFailed
        ? (choice.check?.failEffects && typeof choice.check.failEffects === 'object' ? choice.check.failEffects : { morale: -1 })
        : (choice.effects || {});
    for (const [rawKey, rawDelta] of Object.entries(eff.resources || {})) {
        const delta = Number(rawDelta) || 0;
        if (delta === 0) continue;
        const resKey = resolveEventResKey(camp, config, rawKey);
        if (Object.prototype.hasOwnProperty.call(camp?.resources || {}, resKey)) {
            applyResourceChange(camp, config, resKey, delta);
            impactBits.push(`${resDefs.get(resKey)?.name || resKey}${delta > 0 ? `+${delta}` : delta}`);
        }
    }
    if (Number.isFinite(Number(eff.morale)) && Number(eff.morale) !== 0 && camp) {
        const mDelta = Math.round(Number(eff.morale));
        camp.morale = Math.max(0, Math.min(100, Math.round(readMorale(camp.morale) + mDelta)));
        impactBits.push(`士气${mDelta > 0 ? `+${mDelta}` : mDelta}`);
    }
    if (ev.npcId && Number.isFinite(Number(eff.favorDelta)) && Number(eff.favorDelta) !== 0) {
        const surv = state.survivors?.byId?.[ev.npcId];
        if (surv && surv.dims) {
            const fDelta = Math.round(Number(eff.favorDelta));
            surv.dims.好感 = Math.max(-100, Math.min(100, (Number(surv.dims.好感) || 0) + fDelta));
            surv.dims.信任 = Math.max(-100, Math.min(100, (Number(surv.dims.信任) || 0) + Math.max(1, Math.round(fDelta * 0.5))));
            impactBits.push(`${surv.name}好感${fDelta > 0 ? `+${fDelta}` : fDelta}`);
        }
    }
    if (Number.isFinite(Number(eff.allMemberFavorDelta)) && Number(eff.allMemberFavorDelta) !== 0) {
        const fDelta = Math.round(Number(eff.allMemberFavorDelta));
        let affected = 0;
        for (const s of Object.values(state.survivors?.byId || {})) {
            if (s && s.id !== 'lead' && s.status === 'member' && s.dims) {
                s.dims.好感 = Math.max(-100, Math.min(100, (Number(s.dims.好感) || 0) + fDelta));
                affected += 1;
            }
        }
        if (affected > 0) impactBits.push(`全员好感${fDelta > 0 ? `+${fDelta}` : fDelta}`);
    }
    if (Number.isFinite(Number(eff.raidWeaken)) && Number(eff.raidWeaken) > 0 && camp) {
        const w = Math.round(Number(eff.raidWeaken));
        camp.nextRaidWeaken = Math.min(15, (Number(camp.nextRaidWeaken) || 0) + w);
        impactBits.push(`下次袭击威胁-${w}`);
    }
    if (eff.craftItem && camp) {
        if (!camp.tacticalBag || typeof camp.tacticalBag !== 'object') camp.tacticalBag = {};
        camp.tacticalBag[eff.craftItem] = Math.min(3, (Number(camp.tacticalBag[eff.craftItem]) || 0) + 1);
        impactBits.push(`战术包+${CRAFT_ITEM_LABEL_MAP[eff.craftItem] || eff.craftItem}`);
    }
    let spawnedVisitor = null;
    let recruitedMember = null;
    let persuasionCheck = null;
    let recruitNote = '';
    const recruitCfg = eff.persuasionRecruit || eff.directRecruit || null;
    if (recruitCfg) {
        const spawned = spawnWastelandVisitor(state, config, {
            seed: `ev-rec|${ev.id}|${choice.id}`,
            visitor: recruitCfg.visitor && { ...recruitCfg.visitor, id: eventVisitorId(ev.id, 1) },
            initialFavor: Number(recruitCfg.initialFavor) || 20,
            sourceNote: recruitCfg.sourceNote || ev.title,
        });
        if (spawned) {
            const eventDay = state.clock?.day || ev.day || 1;
            const resolvedOfferBonus = Number.isFinite(Number(recruitCfg.offerBonus))
                ? Number(recruitCfg.offerBonus)
                : (Object.keys(resolvedCosts).length > 0 ? 2 : 0);
            persuasionCheck = evaluateRecruitPersuasionCheck(state, spawned, {
                offerBonus: resolvedOfferBonus,
                extraOffer: recruitCfg.extraOffer,
                dc: recruitCfg.dc,
                seed: op?.persuasionSeed || `${ctx?.sessionId || state.startConfig?.seed || 'default'}|ev-recruit|${ev.id}|${choice.id}|${spawned.id}`,
                rollOverride: op?.rollOverride,
                day: eventDay,
                attempt: spawned.recruitAttempts || 0,
                getAbilityScore: ctx?.getAbilityScore || null,
            });
            spawned.lastPersuasionCheck = persuasionCheck;
            spawned.recruitAttempts = (Number(spawned.recruitAttempts) || 0) + 1;

            if (persuasionCheck.ok) {
                spawned.status = 'member';
                spawned.recruitedDay = eventDay;
                assignPersonalQuest(spawned, state.startConfig?.seed || 'default');
                if (camp) {
                    const memberCountNow = Object.values(state.survivors?.byId || {}).filter(
                        (s) => s && s.status === 'member',
                    ).length;
                    camp.memberCount = Math.max(Number(camp.memberCount) || 1, memberCountNow);
                }
                recruitedMember = spawned;
                registerCampRecruits(state, [spawned]);
                spawnedVisitor = spawned;
                recruitNote = `魅力/口才交涉通过（${persuasionCheck.breakdown}），${spawned.name}正式加入营地！`;
                impactBits.push(`魅力/口才交涉通过（${persuasionCheck.breakdown}），新成员「${spawned.name}」正式入营`);
            } else {
                // 检定未通过：不白嫖入队也不赶走，转为暂留营地外围的在野访客
                spawned.status = 'wild';
                if (!spawned.dims || typeof spawned.dims !== 'object') spawned.dims = { 好感: 0, 信任: 0, 愧疚: 0 };
                spawned.dims.好感 = Math.min(100, (Number(spawned.dims.好感) || 0) + 2);
                recruitedMember = null;
                spawnedVisitor = spawned;
                recruitNote = `魅力/口才交涉未过（${persuasionCheck.breakdown}），${spawned.name}暂时心存戒备，留在外围观察（转为在野访客，好感+2），可在成员页通过互动提升好感或补给筹码再次游说招募。`;
                impactBits.push(`魅力/口才交涉未过（${persuasionCheck.breakdown}），「${spawned.name}」转为在野访客暂留外围`);
            }

            if (!checkOutcome) {
                checkOutcome = {
                    passed: persuasionCheck.ok,
                    tier: persuasionCheck.critSuccess ? 'crit_pass' : (persuasionCheck.critFail ? 'crit_fail' : (persuasionCheck.ok ? 'pass' : 'fail')),
                    stat: 'cha',
                    statLabel: '魅力/口才',
                    outcomeBadge: persuasionCheck.ok
                        ? (persuasionCheck.critSuccess ? '口才大成' : '魅力/口才交涉通过')
                        : '魅力/口才交涉未过',
                    breakdown: persuasionCheck.breakdown,
                    failAdvice: persuasionCheck.failAdvice,
                    persuasionCheck,
                    clueUnlocked: false,
                    clueText: '',
                };
            }
            if (camp) {
                camp.lastSkillCheckOutcome = {
                    kind: 'event-recruit-persuasion',
                    day: eventDay,
                    survivorId: spawned.id,
                    survivorName: spawned.name,
                    passed: persuasionCheck.ok,
                    stat: 'cha',
                    statLabel: '魅力/口才',
                    outcomeBadge: checkOutcome.outcomeBadge,
                    breakdown: persuasionCheck.breakdown,
                    failAdvice: persuasionCheck.failAdvice,
                    persuasionCheck,
                    message: recruitNote,
                };
            }
        } else if (camp) {
            applyResourceChange(camp, config, 'food', 3);
            applyResourceChange(camp, config, 'scrap', 3);
            impactBits.push('旅人赠礼：口粮+3、废铁+3');
        }
    } else if (eff.spawnVisitor) {
        spawnedVisitor = spawnWastelandVisitor(state, config, {
            seed: `ev-vis|${ev.id}|${choice.id}`,
            initialFavor: Number(eff.spawnVisitor.initialFavor) || 15,
            sourceNote: eff.spawnVisitor.sourceNote || ev.title,
            roleHint: eff.spawnVisitor.roleHint || '',
        });
        if (spawnedVisitor) {
            impactBits.push(`新访客「${spawnedVisitor.name}」抵达营地外围`);
        } else if (camp) {
            // 营地人手已满时的慷慨回礼
            applyResourceChange(camp, config, 'scrap', 4);
            applyResourceChange(camp, config, 'food', 3);
            impactBits.push('旅人赠礼：废铁+4、口粮+3');
        }
    }

    // 4. 过判定成功且该选项可挖出压境线索时，自动入账 1 条真实威胁线索
    if (!checkFailed && choice.check?.grantsThreatClue) {
        const activeThreat = state.threat?.active;
        if (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < activeThreat.maxIntel) {
            const nextBank = activeThreat.clueBank?.[activeThreat.intelLevel];
            const clueText = String(nextBank?.text || choice.check.clueText || '在事件现场顺藤摸瓜挖出一条压境威胁线索。').trim();
            const cRes = applyThreatClueOp(state, {
                v: 1,
                op: 'threat-clue',
                threatId: activeThreat.id,
                channel: 'event-check',
                clueKey: `ev_chk:${activeThreat.id}:${ev.id}:${choice.id}`,
                sourceName: ev.badgeLabel || ev.title || '事件探查',
                text: clueText,
            });
            if (cRes.ok && !cRes.duplicate) {
                clueUnlocked = true;
                clueTextUnlocked = clueText;
                if (checkOutcome) {
                    checkOutcome.clueUnlocked = true;
                    checkOutcome.clueText = clueText;
                }
                impactBits.push(`查获威胁线索 (${activeThreat.intelLevel}/${activeThreat.maxIntel})`);
            }
        }
    }

    ev.status = 'resolved';
    ev.resolution = choice.label;
    ev.chosenId = choice.id;
    ev.checkOutcome = checkOutcome;
    ev.persuasionCheck = persuasionCheck;
    const overrideOutcome = String(op.outcomeTextOverride || '').trim().slice(0, 320);
    let baseOutcomeText = checkFailed
        ? String(choice.check?.failOutcomeText || `尝试「${choice.label}」时未能如愿，只得草草收场。`).trim()
        : String(overrideOutcome || choice.outcomeText || (clueUnlocked ? clueTextUnlocked : '')).trim();
    if (persuasionCheck && recruitNote) {
        baseOutcomeText = persuasionCheck.ok
            ? `${recruitNote}${baseOutcomeText ? ` ${baseOutcomeText}` : ''}`
            : recruitNote;
        ev.notes = recruitNote;
    }
    ev.outcomeText = baseOutcomeText;
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });

    const impactText = impactBits.join('、') || (checkFailed ? '无功而返' : '稳妥处置');
    const day = state.clock?.day || ev.day || 1;
    const checkSummaryTag = checkOutcome ? `[${checkOutcome.outcomeBadge}] ` : '';
    const summaryLine = `[事件决策] ${checkSummaryTag}${ev.title} → 「${choice.label}」（${impactText}）`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    state.pendingBriefLines.push(summaryLine);

    const detailBody = baseOutcomeText
        ? `${baseOutcomeText} 决策变动：${impactText}。`
        : `${ev.summary || ev.title} 决策结果：${impactText}。`;

    const isCheckFailOutcome = checkFailed || Boolean(persuasionCheck && !persuasionCheck.ok);
    appendChronicleEntry(state, {
        id: `chr_ev_res_${ev.id}_${choice.id}`,
        kind: 'event',
        day,
        slotName: state.clock?.slotName || '',
        title: `第${day}天·处置「${ev.badgeLabel || ev.title}」`,
        overview: `面对「${ev.title}」，营长当机立断选择「${choice.label}」${checkOutcome ? `（${checkOutcome.outcomeBadge}）` : ''}。`,
        details: detailBody,
        impact: impactText,
        participants: [ev.npcName, spawnedVisitor?.name].filter(Boolean),
        location: camp?.name || '据点',
        outcome: isCheckFailOutcome ? 'check_failed' : 'resolved',
        tags: ['即时决策', ...(checkOutcome ? [checkOutcome.outcomeBadge] : []), ev.kind === 'urgent' ? '突发险情' : (ev.kind === 'npc_visit' ? '同伴往来' : '营地事件')],
        source: ev.aiGenerated ? 'ai-director-event' : 'special-event',
    });
    if (op.remember === true) rememberEnding(state, ev, {
        proposal: op.presetEffectsSpec,
        choice, visitor: spawnedVisitor, failed: isCheckFailOutcome, chronicleId: `chr_ev_res_${ev.id}_${choice.id}`,
    });

    return {
        ok: true,
        event: ev,
        choice,
        impactText,
        outcomeText: ev.outcomeText,
        notes: ev.notes || '',
        summary: summaryLine,
        spawnedVisitor,
        recruitedMember,
        checkOutcome,
        persuasionCheck,
    };
}

// 地图事件与据点来电共享一次性招募和旧事兑现，但来电不再生成地图气泡。
export function applyEventSpawnOp(state, op, ctx = {}) {
    if (!state || !state.camp) return { ok: false, reason: 'camp-unavailable', message: '营地尚未建立' };
    ensureEventsHistoryState(state);
    const targetDay = Math.max(1, Number(op.day) || state.clock?.day || 1);
    const radio = op.op === 'radio-spawn';
    const existing = radio ? state.radioCalls?.byId[op.eventId] : state.events.byId[op.eventId];
    if (existing) return { ok: true, event: existing, alreadySpawned: true };
    const source = op.continuation && state.eventCallbacks?.find(h => h.id === op.memoryHook);
    if (op.continuation && (!source || state.lastCallbackDay === targetDay || targetDay !== state.clock?.day
        || (op.continuationType && op.continuationType !== (op.visitorName ? '后果' : source.type)))) {
        return { ok: false, reason: 'event-stale', message: '局势已有变化。' };
    }
    if (radio) {
        const result = applyRadioSpawnOp(state, op);
        if (result.ok && source) redeemCallback(state, source, result.call);
        return result;
    }
    if (op.bypassCooldown !== true) {
        const cdCheck = checkEventCooldown(state, {
            eventId: op.eventId,
            code: op.code || op.templateId || 'ai_director',
            kind: op.kind || 'anomaly',
            npcId: op.npcId ?? null,
            npcName: op.npcName || '',
            title: op.title,
            badgeLabel: op.badgeLabel,
            onceOnly: Boolean(op.onceOnly),
            onceId: op.onceId || op.uniqueId || '',
            cooldownDays: op.cooldownDays,
        }, targetDay);
        if (cdCheck.blocked) {
            return {
                ok: false,
                reason: cdCheck.reason,
                message: cdCheck.reason === 'event-once-only'
                    ? `一次性事件「${op.title || op.eventId}」已触发过，已跳过重复投放。`
                    : `事件「${op.title || op.eventId}」仍处于跨日冷却中（上次触发：第 ${cdCheck.lastDay} 天，冷却 ${cdCheck.cooldownDays} 天）。`,
            };
        }
    }

    if (!state.events.spawnedDays.includes(targetDay)) {
        state.events.spawnedDays.push(targetDay);
    }

    const explicitExpiresDay = Number.isInteger(op.expiresDay) && op.expiresDay >= targetDay
        ? op.expiresDay
        : null;
    const eventKind = op.kind || 'anomaly';
    const record = {
        id: op.eventId,
        day: targetDay,
        ...(op.important && { important: true }),
        expiresDay: explicitExpiresDay ?? (targetDay + 1),
        kind: eventKind,
        autoPopup: typeof op.autoPopup === 'boolean' ? op.autoPopup : shouldEventAutoPopup(eventKind),
        code: op.earlyRecruit ? 'early_direct_recruit' : op.code || op.templateId || 'ai_director',
        ...(op.continuationType && { continuationType: op.continuationType }),
        ...(op.visitorName && { visitorName: op.visitorName }),
        onceOnly: Boolean(op.onceOnly),
        ...(op.onceId || op.uniqueId ? { onceId: String(op.onceId || op.uniqueId) } : {}),
        aiGenerated: op.aiGenerated !== false,
        badgeLabel: op.badgeLabel || op.title,
        title: op.title,
        summary: op.summary,
        storyLead: op.storyLead || op.summary,
        memoryHook: op.memoryHook || '',
        anchorType: op.anchorType || 'map',
        anchorId: op.anchorId ?? null,
        npcId: op.npcId ?? null,
        npcName: op.npcName || '',
        xPct: Number.isFinite(Number(op.xPct)) ? Number(op.xPct) : 50,
        yPct: Number.isFinite(Number(op.yPct)) ? Number(op.yPct) : 44,
        status: 'active',
        choices: Array.isArray(op.choices) ? op.choices.map((c) => structuredClone(c)) : [],
        onIgnore: op.onIgnore
            ? structuredClone(op.onIgnore)
            : { favorDelta: 0, morale: op.kind === 'urgent' ? -3 : (op.kind === 'anomaly' ? -1 : 0), resources: null, note: `暂未处置「${op.title}」。` },
    };

    state.events.byId[op.eventId] = record;
    // 旧日志未记录出题档位，不能把历史气泡补算进新一轮。重复、来电与回调不推进计数。
    if (!op.continuation && op.important !== undefined) {
        const events = state.events;
        if (op.important) {
            events.ordinaryCount = 0;
            events.majorThreshold = majorThreshold(state, `${targetDay}|${state.clock?.totalSlots ?? 0}`);
        } else {
            events.ordinaryCount = (events.ordinaryCount ?? 0) + 1;
            events.majorThreshold ??= majorThreshold(state);
        }
    }
    if (op.earlyRecruit) state.events.earlyRecruitTriggered = true;
    if (source) redeemCallback(state, source, record);
    recordEventTriggeredHistory(state, record, targetDay);
    state.events.ops.push({ v: 1, op: 'event-spawn', eventId: op.eventId, day: targetDay, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: record };
}

function applyIgnoreConsequence(state, config, ev, reasonNote = '') {
    const pen = ev?.onIgnore || {};
    const effects = [];
    const resDefs = getResourceDefsMap(config);
    if (pen.resources && state.camp) {
        for (const [resId, delta] of Object.entries(pen.resources)) {
            if (!Number.isFinite(Number(delta)) || Number(delta) === 0) continue;
            if (Object.prototype.hasOwnProperty.call(state.camp.resources || {}, resId)) {
                applyResourceChange(state.camp, config, resId, Number(delta));
                effects.push(`${resDefs.get(resId)?.name || resId}${delta > 0 ? '+' : ''}${delta}`);
            }
        }
    }
    if (Number.isFinite(Number(pen.morale)) && Number(pen.morale) !== 0 && state.camp) {
        state.camp.morale = Math.max(0, Math.min(100, Math.round((Number(state.camp.morale) || 0) + Number(pen.morale))));
        effects.push(`士气${pen.morale > 0 ? '+' : ''}${pen.morale}`);
    }
    if (ev.npcId && Number.isFinite(Number(pen.favorDelta)) && Number(pen.favorDelta) !== 0) {
        const surv = state.survivors?.byId?.[ev.npcId];
        if (surv && surv.dims) {
            surv.dims.好感 = Math.max(-100, Math.min(100, (Number(surv.dims.好感) || 0) + Number(pen.favorDelta)));
            effects.push(`${surv.name}好感${pen.favorDelta > 0 ? '+' : ''}${pen.favorDelta}`);
        }
    }

    const note = pen.note || `未处理「${ev.title}」，引发了连锁变动。`;
    const isZeroPenalty = effects.length === 0 && ev.kind !== 'urgent';
    const impactText = effects.length ? effects.join('、') : (isZeroPenalty ? '无损耗（改日再叙）' : '营地士气受挫');
    const effectStr = effects.length ? `（${impactText}）` : '';
    const line = `[未处理事件] ${ev.title}：${note}${effectStr}`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    if (!isZeroPenalty) state.pendingBriefLines.push(line);

    const overview = isZeroPenalty
        ? `「${ev.title}」暂且搁置，未产生负面损耗。`
        : `「${ev.title}」未能及时处置，最终引发据点变动。`;
    const details = `${ev.summary || ev.title}${reasonNote ? ` ${reasonNote}` : ''} ${note}`.trim();

    appendChronicleEntry(state, {
        id: `chr_ev_ign_${ev.id}`,
        kind: 'event',
        day: state.clock?.day || ev.day || 1,
        slotName: state.clock?.slotName || '',
        title: `第${ev.day}天·${isZeroPenalty ? '略过' : '未处理'}「${ev.badgeLabel || ev.title}」`,
        overview,
        details,
        impact: impactText,
        summary: `【第${ev.day}天｜营地变动纪要】${overview}${note}${effectStr}`,
        participants: ev.npcName ? [ev.npcName] : [],
        location: state.camp?.name || '据点',
        outcome: 'ignored',
        tags: [isZeroPenalty ? '暂缓' : '未处理', ev.kind === 'urgent' ? '突发险情' : '营地事件'],
        source: 'special-event',
    });
    return { line, effects };
}

// 主角不在据点（外出探险）期间：留守且符合特质的 NPC 会按自主行为算法主动上前处理突发事件，结果完整落账并记入纪要
export function settleLeadAwayAutonomousEvents(state, config, { sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId || !isProtagonistAway(state)) return [];
    const resolved = [];
    for (const ev of listActiveSpecialEvents(state)) {
        const decision = evaluateAutonomousEventHandling(state, ev, {
            sessionId,
            triggerReason: 'lead-away',
            getAbilityScore,
        });
        if (!decision.intervened) continue;
        const applied = applyAutonomousEventResolution(state, config, ev, decision);
        if (applied) {
            resolved.push({
                eventId: ev.id,
                title: ev.title,
                autoHandled: true,
                actorId: decision.actor.id,
                actorName: decision.actor.name,
                helperId: decision.helper?.id || null,
                tier: decision.tier,
                outcomeLabel: decision.outcomeLabel,
                effects: applied.effects,
                chronicle: applied.chronicle,
            });
        }
    }
    return resolved;
}

// 跨日结算：未理会的过期特殊事件先经 NPC 自主行为算法判定（特质匹配的留守同伴可能主动出手），若无人出手再结算过期变动后果
export function settleExpiredSpecialEvents(state, config, { currentDay = 1, sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId) return [];
    if (state.eventCallbacks?.length && currentDay - state.eventCallbacks[0].day > MEMORY_DAYS) {
        state.eventCallbacks = state.eventCallbacks.filter(h => currentDay - h.day <= MEMORY_DAYS);
    }
    const settled = [];
    const leadAway = isProtagonistAway(state);
    for (const ev of listActiveSpecialEvents(state)) {
        if (currentDay <= (ev.expiresDay || ev.day || 1)) continue;
        const decision = evaluateAutonomousEventHandling(state, ev, {
            sessionId,
            triggerReason: leadAway ? 'lead-away' : 'unhandled',
            getAbilityScore,
        });
        if (decision.intervened) {
            const applied = applyAutonomousEventResolution(state, config, ev, decision);
            if (applied) {
                settled.push({
                    eventId: ev.id,
                    title: ev.title,
                    autoHandled: true,
                    actorName: decision.actor.name,
                    tier: decision.tier,
                    outcomeLabel: decision.outcomeLabel,
                    effects: applied.effects,
                });
                continue;
            }
        }
        ev.status = 'expired';
        const res = applyIgnoreConsequence(state, config, ev, decision.reasonText || '');
        settled.push({ eventId: ev.id, title: ev.title, autoHandled: false, ...res });
    }
    return settled;
}

export function applyEventTriggerOp(state, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (ev.status !== 'active') return { ok: true, event: ev, alreadyHandled: true };
    ev.status = 'triggered';
    ev.resolution = op.resolution || 'handled';
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: ev };
}

export function applyEventIgnoreOp(state, config, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (!canApplyEventTerminalTransition(ev, 'ignored')) return { ok: true, event: ev, alreadyHandled: true };
    // 日常闲聊跳过直接温和收尾（零惩罚，无需自治介入）
    if (ev.kind === 'npc_visit') {
        ev.status = 'ignored';
        const res = applyIgnoreConsequence(state, config, ev, '');
        state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
        return { ok: true, event: ev, autoHandled: false, consequence: res };
    }
    // 玩家选择不管突发事件时，评估场上符合特质的留守同伴是否会主动接手处理
    const decision = evaluateAutonomousEventHandling(state, ev, {
        sessionId: ctx?.sessionId || state.startConfig?.seed || 'default',
        triggerReason: isProtagonistAway(state) ? 'lead-away' : 'unhandled',
        getAbilityScore: ctx?.getAbilityScore || null,
    });
    if (decision.intervened) {
        const applied = applyAutonomousEventResolution(state, config, ev, decision);
        state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal, autoHandledBy: decision.actor.id });
        return { ok: true, event: ev, autoHandled: true, resolution: applied?.resolution || null };
    }
    ev.status = 'ignored';
    const res = applyIgnoreConsequence(state, config, ev, decision.reasonText || '');
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: ev, autoHandled: false, consequence: res };
}

const ignoreSettlementByStore = new WeakMap();

function getIgnoreSettlementFlightMap(store) {
    if (!store || typeof store !== 'object') return null;
    let map = ignoreSettlementByStore.get(store);
    if (!map) {
        map = new Map();
        ignoreSettlementByStore.set(store, map);
    }
    return map;
}

export function buildEventIgnoreOp(eventId) {
    const id = String(eventId || '').trim();
    if (!id) return null;
    return { v: 1, op: 'event-ignore', eventId: id };
}

// 「不管了」与「放弃」共用的事件忽略持久化结算入口：
// 1. 同一 draftsStore + scope + eventId 并发单飞去重（防连点双入队）；
// 2. 预检 preview 状态与草稿队列，已结案/已忽略/已在草稿中的事件直接幂等返回；
// 3. 入队标准 { v: 1, op: 'event-ignore', eventId } 并触发重放（复用 applyEventIgnoreOp），拒收时回滚草稿。
export async function settleCampEventIgnore({
    eventId,
    draftsStore = null,
    scope = null,
    getScope = null,
    replay = null,
    preview = null,
    pendingRejected = null,
    source = 'event-ignore',
} = {}) {
    const id = String(eventId || '').trim();
    if (!id) {
        return { ok: false, reason: 'missing-event-id', message: '缺少事件 ID' };
    }
    if (!draftsStore || typeof draftsStore.enqueueOp !== 'function') {
        return { ok: false, eventId: id, reason: 'drafts-store-unavailable', message: '草稿存储不可用' };
    }

    let resolvedScope = scope || null;
    let currentView = null;
    let currentPreview = preview || null;
    let prevRejectedCount = Array.isArray(pendingRejected) ? pendingRejected.length : null;

    if ((!resolvedScope || !currentPreview) && typeof replay === 'function') {
        currentView = await Promise.resolve(replay({ force: true })).catch(() => null);
        if (currentView && currentView.ok !== false) {
            if (!resolvedScope && currentView.scope) resolvedScope = currentView.scope;
            if (!currentPreview && currentView.preview) currentPreview = currentView.preview;
            if (prevRejectedCount === null && Array.isArray(currentView.pendingRejected)) {
                prevRejectedCount = currentView.pendingRejected.length;
            }
        }
    }
    if (!resolvedScope && typeof getScope === 'function') {
        resolvedScope = await Promise.resolve(getScope()).catch(() => null);
    }
    if (!resolvedScope) {
        return { ok: false, eventId: id, reason: 'camp-view-not-ready', message: '营地快照尚未就绪' };
    }

    const scopeKey = `${String(resolvedScope.sessionId || '').trim()}|${String(resolvedScope.branchId || '').trim()}|${String(resolvedScope.headTurnId || 'root').trim()}`;
    const flightKey = `${scopeKey}::${id}`;
    const flightMap = getIgnoreSettlementFlightMap(draftsStore);
    if (flightMap?.has(flightKey)) {
        const shared = await flightMap.get(flightKey);
        return { ...shared, duplicate: true };
    }

    const run = (async () => {
        const evBefore = currentPreview?.events?.byId?.[id] || null;
        if (evBefore && evBefore.status !== 'active') {
            return {
                ok: true,
                eventId: id,
                enqueued: false,
                alreadySettled: true,
                status: evBefore.status,
                event: evBefore,
                eventBefore: evBefore,
                view: currentView,
            };
        }

        if (typeof draftsStore.load === 'function') {
            const loaded = await draftsStore.load(resolvedScope).catch(() => null);
            const items = loaded?.ok && Array.isArray(loaded.draft?.items) ? loaded.draft.items : [];
            const alreadyInDraft = items.some((item) => (
                item?.op
                && item.op.eventId === id
                && (item.op.op === 'event-ignore' || item.op.op === 'event-resolve')
            ));
            if (alreadyInDraft) {
                const afterView = typeof replay === 'function'
                    ? await Promise.resolve(replay({ force: true })).catch(() => null)
                    : currentView;
                const updatedEv = afterView?.preview?.events?.byId?.[id] || evBefore || null;
                return {
                    ok: true,
                    eventId: id,
                    enqueued: false,
                    alreadySettled: true,
                    status: updatedEv?.status || 'ignored',
                    event: updatedEv,
                    eventBefore: evBefore,
                    view: afterView,
                };
            }
        }

        if (currentPreview && currentPreview.events?.byId && !evBefore) {
            return {
                ok: true,
                eventId: id,
                skipped: true,
                enqueued: false,
                alreadySettled: false,
                reason: 'event-not-found',
                status: null,
                event: null,
                eventBefore: null,
                view: currentView,
            };
        }

        const op = buildEventIgnoreOp(id);
        const enq = await draftsStore.enqueueOp(resolvedScope, op, { source });
        if (!enq || enq.ok === false) {
            return {
                ok: false,
                eventId: id,
                reason: enq?.reason || 'enqueue-failed',
                message: enq?.message || enq?.reason || '操作入队失败',
            };
        }

        const afterView = typeof replay === 'function'
            ? await Promise.resolve(replay({ force: true })).catch(() => null)
            : null;

        const baseRejCount = prevRejectedCount ?? 0;
        const nextRejList = Array.isArray(afterView?.pendingRejected) ? afterView.pendingRejected : [];
        if (nextRejList.length > baseRejCount) {
            const addedRejs = nextRejList.slice(baseRejCount);
            const matchedRej = [...addedRejs].reverse().find((r) => r && r.op?.op === 'event-ignore' && r.op?.eventId === id)
                || [...addedRejs].reverse().find((r) => r && r.op?.op === 'event-ignore')
                || null;
            if (matchedRej) {
                if (enq.id && typeof draftsStore.removeOp === 'function') {
                    await draftsStore.removeOp(resolvedScope, enq.id).catch(() => {});
                }
                if (typeof replay === 'function') {
                    await Promise.resolve(replay({ force: true })).catch(() => null);
                }
                return {
                    ok: false,
                    eventId: id,
                    reason: matchedRej.reason || 'event-ignore-rejected',
                    message: matchedRej.message || matchedRej.reason || '操作被规则拒收',
                };
            }
        }

        const updatedEv = afterView?.preview?.events?.byId?.[id] || null;
        return {
            ok: true,
            eventId: id,
            id: enq.id,
            enqueued: true,
            alreadySettled: false,
            status: updatedEv?.status || null,
            event: updatedEv,
            eventBefore: evBefore,
            view: afterView,
        };
    })();

    flightMap?.set(flightKey, run);
    try {
        return await run;
    } finally {
        if (flightMap?.get(flightKey) === run) {
            flightMap.delete(flightKey);
        }
    }
}

export function applyBodyEventResolveTags(state, tags, { afterwords, chronicleId, combatReport } = {}) {
    if (!state?.events?.byId) return { resolved: [], diagnostics: [] };
    const resolved = [];
    const diagnostics = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'event-resolve') continue;
        const [eventId, note = ''] = tag.parts || [];
        const ev = state.events.byId[eventId]
            || Object.values(state.events.byId).find((x) => x.status === 'active' && (x.title === eventId || x.badgeLabel === eventId));
        if (!ev || !canApplyEventTerminalTransition(ev, 'resolved')) {
            diagnostics.push({
                code: ev ? 'event-not-active' : 'event-not-found',
                eventId: ev?.id || eventId,
                turnId: tag.turnId,
                ordinal: tag.ordinal,
                tag: tag.raw,
                message: ev
                    ? `正文结案标签未生效：事件 ${ev.id} 已是 ${ev.status}，保留先到达的终态。`
                    : `正文结案标签未生效：特殊事件不存在：${eventId}`,
            });
            continue;
        }
        ev.status = 'resolved';
        ev.resolution = note || '正文已处理';
        if (afterwords?.has(eventId)) rememberEnding(state, ev, {
            chronicleId, combatReport, proposal: tag.parts.slice(2).join('|'),
        });
        resolved.push(ev.id);
    }
    return { resolved, diagnostics };
}
