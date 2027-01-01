import { applyResourceChange, clamp, getResourceDefsMap, resolveCampResourceId } from './camp-resources.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { validateEventSettlements } from './event-settlement-rules.js';
import { RECIPES } from './industry-engine.js';
import { readMorale } from './morale.js';
import { applySurvivorWounds } from './survivor-engine.js';
import { applyThreatClueOp, getThreatHudView } from './threat-intel-engine.js';
import { campDefenders, isProtagonistAway } from './camp-presence.js';

// 告急只投影现有威胁和袭营预警，不创建可选项事件、额外倒计时或第二套结算。
export function listAwayAlerts(state) {
    const threat = state?.threat?.active;
    const warning = state?.awayRaidWarning;
    const approaching = threat?.status === 'approaching' && threat.awayAlertSlot != null;
    if ((!approaching && !warning) || !isProtagonistAway(state)) return [];
    const present = id => state.expeditions.byId[id]?.status === 'active';
    const members = campDefenders(state).map(({ id, name }) => ({ id, name }));
    const alerts = [];
    const add = (id, expId, source, enemy, slots) => alerts.push({
        id, expId, members, call: source.awayCall,
        facts: { enemy, slots, defenders: members.length, defense: Math.max(0, Number(state.camp.defense) || 0) },
    });
    if (approaching && present(threat.awayAlertExpId)) {
        const hud = getThreatHudView(state);
        const enemy = hud?.intelStage >= 2 && hud.responseMode !== 'unknown' ? hud.displayTitle : '不明来敌';
        add(threat.id, threat.awayAlertExpId, threat, enemy, threat.countdownSlots);
    }
    if (warning && present(warning.expId)) add(warning.raidId, warning.expId, warning, warning.enemyName, warning.etaSlots);
    return alerts;
}

export function listPendingRadioCalls(state, context = null) {
    const calls = state?.radioCalls;
    return (calls?.order || []).map(id => calls.byId[id])
        .filter(c => c?.status === 'pending' && (!context || c.context === context));
}

function resourceKey(camp, key) {
    return key === 'medicine' ? resolveCampResourceId(camp, null, ['medicine', 'meds']) : key;
}

// 净变动供面板展示；支付能力另看 cost，不能用尚未到手的收益垫付。
function netResources(camp, code) {
    const net = {};
    for (const [key, n] of Object.entries(code.effects.resources || {})) net[resourceKey(camp, key)] = n;
    for (const [key, n] of Object.entries(code.cost)) {
        const id = resourceKey(camp, key);
        net[id] = (net[id] || 0) - n;
    }
    return net;
}

export function radioChoiceCosts(camp, option) {
    const costs = {};
    for (const [key, n] of Object.entries(option.cost)) costs[resourceKey(camp, key)] = n;
    for (const [key, delta] of Object.entries(option.resources)) {
        if (delta < 0) costs[key] = Math.max(costs[key] || 0, -delta);
    }
    return costs;
}

// 与 event-spawn 一致：导演已经校验过选项，重放仅恢复来电与面板字段。
export function applyRadioSpawnOp(state, op) {
    const { eventId: id, context, expId, speakerId } = op;
    if (context === 'alert') {
        const alert = listAwayAlerts(state).find(a => a.id === id && a.expId === expId);
        const speaker = alert?.members.find(m => m.id === speakerId);
        if (!speaker) return { ok: false, reason: 'radio-stale' };
        const source = state.awayRaidWarning?.raidId === id ? state.awayRaidWarning : state.threat.active;
        source.awayCall ??= { speakerId, speakerName: speaker.name, message: op.message };
        return { ok: true, call: source.awayCall };
    }
    const calls = state.radioCalls;
    if (Object.hasOwn(calls.byId, id)) return { ok: true, call: calls.byId[id] };
    const exp = state.expeditions.byId[expId];
    const speaker = state.survivors.byId[speakerId];
    const spire = context === 'spire';
    if (exp?.status !== 'active' || (spire ? !exp.spire : exp.mode !== 'delegated') || !speaker
        || listPendingRadioCalls(state, context).length) return { ok: false, reason: 'radio-stale' };
    const participants = spire ? [...new Set([op.npcId, speakerId].filter(Boolean))] : [...exp.squad];
    const choices = op.choices.map(c => {
        const choice = { cost: {}, effects: {}, ...structuredClone(c) };
        return { ...choice, text: c.label, resources: netResources(state.camp, choice), morale: choice.effects.morale || 0 };
    });
    const call = {
        ...op, id, choices, participants, status: 'pending', floor: spire ? exp.currentFloor : 0, speakerName: speaker.name,
        source: spire ? state.camp.name || '营地' : exp.destName || '荒野',
        ...(spire ? { channel: 'CH-04', freq: '142.85 MHz', signal: 3, remainingSteps: 3 }
            : { channel: 'CH-07', freq: '146.20 MHz', signal: 1, remainingSlots: 2 }),
        autoIndex: choices.findIndex(c => !Object.keys(c.cost).length && !Object.values(c.resources).some(n => n < 0)),
    };
    if (call.autoIndex < 0) {
        const free = choices.findIndex(c => !Object.keys(c.cost).length);
        call.autoIndex = free < 0 ? choices.length - 1 : free;
    }
    calls.seq++;
    calls.byId[id] = call;
    calls.order.push(id);
    return { ok: true, call };
}

export function canAffordRadioChoice(camp, option) {
    return Object.entries(radioChoiceCosts(camp, option)).every(([key, n]) => camp.resources[key] >= n);
}

function applyMemberEffects(state, effects, reason, impact) {
    const { byId } = state.survivors;
    const target = byId[effects.favorTarget];
    if (target?.dims && effects.favorDelta) {
        const delta = Math.round(Number(effects.favorDelta));
        const before = Number(target.dims.好感) || 0;
        target.dims.好感 = clamp(before + delta, -100, 100);
        target.dims.信任 = clamp((Number(target.dims.信任) || 0) + Math.max(1, Math.round(delta * 0.5)), -100, 100);
        impact(`${target.name}好感`, target.dims.好感 - before);
    }
    if (effects.allMemberFavorDelta) {
        const delta = Math.round(Number(effects.allMemberFavorDelta));
        for (const s of Object.values(byId)) {
            if (s.id !== 'lead' && s.status === 'member' && s.dims) {
                s.dims.好感 = clamp((Number(s.dims.好感) || 0) + delta, -100, 100);
            }
        }
        impact('全员好感', delta);
    }
    const injury = effects.injury;
    const member = injury && byId[injury.target];
    if (member?.status === 'member') {
        const heavy = injury.level === '重伤';
        member.injury = Math.max(Number(member.injury) || 0, heavy ? 68 : 22);
        applySurvivorWounds(state, member.id, [{ label: injury.level, severity: heavy ? 'heavy' : 'light', reason }]);
        impact(`${member.name} · ${injury.level}`);
    }
}

function resolve(state, config, call, option, automatic) {
    const { camp } = state;
    const exp = state.expeditions.byId[call.expId];
    const changes = [];
    const impact = (name, n) => {
        if (n !== 0) changes.push(n === undefined ? name : `${name}${n > 0 ? '+' : ''}${n}`);
    };
    const { check } = option;
    if (check) {
        const { stat, dc } = check;
        const bonus = stat === 'cha' && state.survivors.byId[call.npcId]?.dims?.好感 >= 35 ? 2 : 0;
        const result = runCampSkillCheck({ state, stat, dc, bonus, score: resolveProtagonistStatScore(state, stat),
            seed: `${state.startConfig?.seed || 'default'}|evchk|${state.clock.day}|${call.id}|${option.id}` });
        call.checkOutcome = { passed: result.passed, outcomeBadge: result.outcomeBadge };
        impact(result.outcomeBadge);
        if (result.passed && check.grantsThreatClue) {
            const clue = applyThreatClueOp(state, { channel: 'event-check', clueKey: `ev_chk:${call.id}:${option.id}`,
                sourceName: call.title, text: check.clueText });
            if (clue.ok && !clue.maxed && !clue.duplicate) impact('威胁线索', 1);
        }
    }
    const failed = call.checkOutcome?.passed === false;
    const effects = failed ? check.failEffects : option.effects;
    const resources = failed ? netResources(camp, { cost: option.cost, effects }) : option.resources;
    const defs = getResourceDefsMap(config);
    for (const [key, delta] of Object.entries(resources)) {
        const change = applyResourceChange(camp, config, key, delta);
        impact(defs.get(key)?.name || key, change.delta);
        // 与委派归队一致：入库一次，collectedLoot 只作归队清单，不再派发。
        if (call.context === 'camp' && exp && change.delta > 0) {
            exp.collectedLoot ??= {};
            exp.collectedLoot[key] = (exp.collectedLoot[key] || 0) + change.delta;
        }
    }
    if (effects.morale) {
        const before = readMorale(camp.morale);
        camp.morale = clamp(before + effects.morale, 0, 100);
        impact('士气', camp.morale - before);
    }
    if (effects.raidWeaken) {
        const before = camp.nextRaidWeaken || 0;
        camp.nextRaidWeaken = Math.min(15, before + effects.raidWeaken);
        impact('下次袭击威胁', before - camp.nextRaidWeaken);
    }
    for (const id of [effects.craftItem, effects.item]) {
        if (!id) continue;
        const recipe = RECIPES.find(r => r.id === id);
        const bag = (camp.tacticalBag ??= {});
        const before = bag[id] || 0;
        if (before >= recipe.maxStack) continue;
        bag[id] = before + 1;
        impact(recipe.name, bag[id] - before);
    }
    applyMemberEffects(state, effects, call.title, impact);
    call.status = automatic ? 'auto-resolved' : 'resolved';
    call.resolutionText = failed ? check.failOutcomeText || call.checkOutcome.outcomeBadge : option.outcomeText;
    call.impactText = changes.join(' · ');
    (state.pendingBriefLines ??= []).push(`${call.speakerName}：${automatic ? '没听到回音，我自己定了。' : ''}${call.resolutionText}`);
    return { ok: true, call };
}

function autoResolve(state, config, call) {
    const preferred = call.choices[call.autoIndex];
    const affordable = option => canAffordRadioChoice(state.camp, option);
    if (affordable(preferred)) return resolve(state, config, call, preferred, true);
    const alternative = call.choices.find(c => !Object.keys(c.cost).length && affordable(c))
        || call.choices.find(affordable);
    // 全部付不起时只记原选项文案，不执行检定、代价或效果。
    return resolve(state, config, call, alternative || {
        outcomeText: preferred.outcomeText, resources: {}, effects: {},
    }, true);
}

// 返营（包括提前撤离或实时归队）会终止本次通信，不能把未接来电带进下一趟。
export function finishExpeditionRadio(state, config, exp) {
    if (!exp || exp.status === 'active') return;
    for (const call of listPendingRadioCalls(state)) {
        if (call.expId === exp.expId) autoResolve(state, config, call);
    }
}

export function tickSpireRadioCalls(state, config) {
    for (const call of listPendingRadioCalls(state, 'spire')) {
        if (--call.remainingSteps <= 0) autoResolve(state, config, call);
    }
}

export function tickCampRadioCalls(state, config, slots) {
    if (!(slots > 0) || Object.values(state.expeditions.byId).some(exp => exp.spire && exp.status === 'active')) return;
    for (const call of listPendingRadioCalls(state, 'camp')) {
        call.remainingSlots = Math.max(0, call.remainingSlots - slots);
        if (!call.remainingSlots) autoResolve(state, config, call);
    }
}

export function applyRadioRespondOp(state, config, op) {
    const call = state.radioCalls?.byId[op.callId];
    if (call?.status !== 'pending') return { ok: false, reason: 'radio-not-pending' };
    let option;
    if (op.choiceId) {
        option = call.choices.find(c => c.id === op.choiceId);
        if (!option || op.customReply) return { ok: false, reason: 'radio-invalid-choice' };
    } else if (op.customReply?.trim()) {
        if (op.settlement !== undefined) {
            const [code] = validateEventSettlements([op.settlement], { source: 'encoder', participants: call.participants,
                profile: call.continuation ? 'callback' : 'camp', resources: Object.keys(state.camp.resources) }) || [];
            if (!code) return { ok: false, reason: 'radio-invalid-settlement' };
            option = { id: 'custom', ...code, outcomeText: op.outcomeText, resources: netResources(state.camp, code) };
        } else {
            // 老草稿、日志已记录净变化，不能按新编码范围重新裁剪。
            const resources = op.resources || {};
            if (Object.entries(resources).some(([key, delta]) => !Object.hasOwn(state.camp.resources, key) || !Number.isFinite(delta))) {
                return { ok: false, reason: 'radio-invalid-resource' };
            }
            option = { cost: {}, resources, effects: { morale: op.morale },
                outcomeText: op.outcomeText?.trim() || (call.context === 'spire' ? '听见了。我先把人稳住，等你回来。' : '明白。我们先撤到背风处，再找路过去。') };
        }
    } else return { ok: false, reason: 'radio-empty-reply' };
    if (!canAffordRadioChoice(state.camp, option)) return { ok: false, reason: 'radio-insufficient-resources' };
    if (op.choiceId) call.choiceId = op.choiceId;
    else call.customReply = op.customReply.trim();
    return resolve(state, config, call, option, false);
}
