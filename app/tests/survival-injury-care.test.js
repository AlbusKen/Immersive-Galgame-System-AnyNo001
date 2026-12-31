import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { collectPendingDraftsForSnapshot, composeTurnInput } from '../src/survival/turn-composer.js';
import { parseTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { applyBuildingUseWorkStart, getBuildingUseView, completeTimedBuildingUseJob } from '../src/survival/building-use-engine.js';
import { advanceWorkQueueBySlots } from '../src/survival/threat-intel-engine.js';
import { applySpireOp, applySpireCombatReport } from '../src/survival/expedition-planner.js';
import { buildCombatBridgePayload } from '../src/survival/camp-arsenal.js';
import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { applyRaidRespondOp, applyWoundToMember } from '../src/survival/edict-raid-engine.js';
import { isUnderTreatment } from '../src/survival/injury-care.js';

// 在 f8bf781a 的原始代码上用同一配置重放生成，包含实战伤口、医务岗、跨日和轮休。
const legacy = JSON.parse(readFileSync(new URL('./survival-injury-care.f8bf781a.json', import.meta.url)));
const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
config.starterMembers = [{ id: 'guard', name: '柯林' }];
config.lots[1].initialBuilding = { buildingId: 'clinic', level: 1 };
const lotId = config.lots[1].id;
const [start, report, assign] = parseTurnBlock(legacy.turns[0].input).ops;
const depart = { v: 1, op: 'expedition-depart', leader: 'guard', squad: [], destId: 'ruined-gas', expId: 'out' };
const care = { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: `${lotId}:treat_wounded`, targetSurvivorId: 'lead', jobId: 'care' };
const clock = advance => ({ v: 1, op: 'clock', advance });
function turn(ops, body = '', n = 1) {
    const composed = composeTurnInput({ ops, batchId: `care${n}` });
    assert.ok(composed.ok, composed.message);
    return { input: composed.input, turnId: `t${n}`, parentTurnId: n === 1 ? null : `t${n - 1}`, ordinal: n, body };
}
const turns = [turn([start, report, assign], legacy.turns[0].body), legacy.turns[1]];
const pending = (ops, handlers) => replayWithPendingDrafts(turns, ops, config, handlers);

test('旧存档重放与 f8bf781a 深度相等；升级仅在本次提交起生效，投影不写旧草稿', async () => {
    const { survivors, camp, chronicles } = replayJournal(legacy.turns, config);
    assert.deepEqual({ survivors, camp, chronicles }, legacy.expected);
    assert.equal(survivors.byId.lead.injury, 60);
    const store = createDraftsStore({ indexedDB: null });
    const collect = async history => (await collectPendingDraftsForSnapshot(store, {
        ok: true, turns: history,
    })).items.map(item => item.op);
    const marker = await collect(legacy.turns);
    assert.deepEqual(marker, [{ v: 1, op: 'injury-care' }]);
    const upgrade = [...marker, clock(4)];
    const next = [...legacy.turns, turn(upgrade, '[surv:injury|主角|恢复|休整]', 3)];
    assert.equal(replayJournal(next, config).survivors.byId.lead.injury, 60);
    assert.equal(replayWithPendingDrafts(legacy.turns, upgrade, config).preview.survivors.byId.lead.injury, 60);
    assert.deepEqual(await collect(next), []);
    assert.equal(parseTurnBlock(turns[0].input).ops[0].injuryCare, true);
    assert.equal(start.injuryCare, undefined);
    assert.deepEqual(await collect(turns), []);
    assert.equal(validateOp({ ...start, injuryCare: 'yes' }).ok, false);
    assert.equal(validateOp({ ...marker[0], extra: 1 }).ok, false);
});

test('有医务岗也不每日疗伤；轻伤每三次日结仅减一档，重伤和轮休不自愈', () => {
    const heavy = replayJournal(turns, config);
    assert.equal(heavy.survivors.byId.lead.injury, 68);
    assert.equal(heavy.survivors.byId.lead.wounds[0].severity, 'heavy');
    const first = turn([start, report, assign], '[surv:injury|主角|轻伤|擦伤]');
    for (const [i, value] of [22, 22, 22, 21, 21].entries()) {
        const { preview, pendingRejected } = replayWithPendingDrafts([first], Array(i).fill(clock(4)), config);
        assert.deepEqual(pendingRejected, []);
        assert.equal(preview.survivors.byId.lead.injury, value);
        assert.equal(preview.survivors.byId.lead.wounds.length, 1);
        assert.deepEqual(preview.survivors.byId.guard.wounds, [{ label: '重伤', severity: 'heavy' }]);
    }
    const minor = { ...report, wounds: [{ survivorId: 'guard', severity: 'minor', label: '擦伤' }] };
    const state = replayJournal([turn([start, minor, clock(4), clock(4), clock(4)])], config);
    assert.deepEqual(state.survivors.byId.guard.wounds, []);
});

test('医疗设施只列在营伤员，设施按钮指定目标；撤岗、锁定派工/出探/战斗，完工释放', () => {
    const state = replayJournal(turns, config);
    state.survivors.byId.healthy = { id: 'healthy', status: 'member', wounds: [] };
    const choices = s => getBuildingUseView(s, config, lotId).actions.filter(a => a.requiresWounded);
    assert.deepEqual(choices(state).map(a => a.targetSurvivorId), ['lead', 'guard']);
    const selected = choices(state)[1];
    const op = { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: `${lotId}:${selected.id}` };
    assert.ok(validateOp(op).ok);
    const { preview, pendingRejected } = pending([op, assign, depart]);
    assert.deepEqual(pendingRejected.map(r => r.reason), ['under-treatment', 'under-treatment']);
    assert.equal(preview.camp.resources.meds, 5);
    assert.equal(preview.camp.assignments.guard, undefined);
    assert.equal(preview.camp.workQueue[0].targetSurvivorId, 'guard');
    assert.match(choices(preview)[1].label, /柯林.*疗伤中/);
    const setup = buildSurvivalCombatSetup({ combatBridge: buildCombatBridgePayload(preview.camp),
        protagonist: preview.survivors.byId.lead, allies: [preview.survivors.byId.guard] });
    assert.deepEqual(Object.values(setup.survivorIdByUnitId), ['lead']);
    const done = pending([op, clock(1), assign]);
    assert.deepEqual(done.pendingRejected, []);
    assert.equal(done.preview.camp.assignments.guard, lotId);
    assert.equal(done.preview.camp.resources.meds, 5);
    assert.equal(done.preview.survivors.byId.lead.injury, 68);
    assert.equal(done.preview.survivors.byId.guard.wounds[0].severity, 'light');
    assert.deepEqual(pending([op, clock(1), depart]).pendingRejected, []);
});

test('主角也须留营，不能手动迎战；取消即释放，不提前结算', () => {
    const { preview, pendingRejected } = pending([care, { ...assign, survivorId: 'lead' }, { ...depart, leader: 'lead' }]);
    assert.deepEqual(pendingRejected.map(r => r.reason), ['under-treatment', 'under-treatment']);
    assert.ok(isUnderTreatment(preview.camp, 'lead'));
    preview.raids.byId.attack = { id: 'attack', status: 'pending' };
    assert.equal(applyRaidRespondOp(preview, config, { mode: 'fight-in-person', raidId: 'attack' }).reason, 'under-treatment');
    const session = createSurvivalCombatSession({ kind: 'incident', protagonist: preview.survivors.byId.lead,
        combatBridge: buildCombatBridgePayload(preview.camp) });
    assert.equal(session.start().reason, 'under-treatment');
    assert.equal(session.state().battle, null);
    session.dispose();
    const cancel = { v: 1, op: 'camp-work-cancel', jobId: 'care' };
    assert.ok(validateOp(cancel).ok);
    const after = pending([care, cancel, { ...depart, leader: 'lead' }]);
    assert.deepEqual(after.pendingRejected, []);
    assert.equal(isUnderTreatment(after.preview.camp, 'lead'), false);
    assert.equal(after.preview.survivors.byId.lead.injury, 68);
});

test('清创用药不足、未指定或不合法目标、无设施和即时治疗均不扣药；药名只在缺键时兼容', () => {
    const state = replayJournal(turns, config);
    const resources = state.camp.resources;
    resources.meds = 0;
    resources.medicine = 2;
    assert.equal(applyBuildingUseWorkStart(state, config, care).reason, 'insufficient-resources');
    assert.equal(resources.medicine, 2);
    delete resources.meds;
    for (const targetSurvivorId of [undefined, 'absent']) {
        assert.equal(applyBuildingUseWorkStart(state, config, { ...care, targetSurvivorId }).reason, 'invalid-patient');
    }
    assert.equal(state.camp.workQueue.length, 0);
    assert.equal(resources.medicine, 2);
    assert.ok(applyBuildingUseWorkStart(state, config, care).ok);
    assert.equal(resources.medicine, 1);
    const instant = { v: 1, op: 'building-use', actionId: 'treat_wounded', lotId, targetSurvivorId: 'lead' };
    assert.equal(pending([instant]).pendingRejected[0].reason, 'medical-work-required');
    const shortcut = { v: 1, op: 'survivor-action', action: 'treat', survivorId: 'lead' };
    assert.ok(isUnderTreatment(pending([shortcut]).preview.camp, 'lead'));
    const bare = structuredClone(config);
    delete bare.lots[1].initialBuilding;
    const blocked = replayWithPendingDrafts(turns, [shortcut], bare);
    assert.equal(blocked.pendingRejected[0].reason, 'medical-work-required');
    assert.equal(blocked.preview.camp.resources.meds, 6);
});

test('满 0.25 时段才生效，成功和失败均不重复扣药；旧伤不能被袭营保护上限冲销', () => {
    const state = pending([care]).preview;
    const lead = state.survivors.byId.lead;
    Object.assign(lead, { injury: 84, hp: 16, maxHp: 100 });
    applyWoundToMember(state, 'lead', 14, 'raid', { maxInjuryCap: 82 });
    assert.equal(lead.injury, 84);
    const hooks = { onBuildingUseComplete: (s, job) => completeTimedBuildingUseJob(s, config, job, { sessionId: 'default-session' }) };
    assert.deepEqual(advanceWorkQueueBySlots(state, 0.24, hooks), []);
    assert.equal(lead.injury, 84);
    assert.equal(advanceWorkQueueBySlots(state, 0.01, hooks)[0].useRes.check.passed, true);
    assert.equal(lead.injury, 49);
    assert.equal(lead.hp, 51);
    assert.equal(lead.wounds.length, 0);
    assert.equal(state.camp.resources.meds, 5);
    assert.equal(isUnderTreatment(state.camp, 'lead'), false);
    const failed = pending([care, clock(1)], { sessionId: 'care' }).preview;
    assert.equal(failed.camp.lastBuildingUseOutcome.check.passed, false);
    assert.equal(failed.survivors.byId.lead.injury, 56);
    assert.equal(failed.survivors.byId.lead.wounds.length, 1);
    assert.equal(failed.camp.resources.meds, 5);
});

test('尖塔休整和高生命战报均不能冲销既有伤势', () => {
    const state = pending([{ ...depart, leader: 'lead', spire: true }]).preview;
    const exp = state.expeditions.byId.out;
    exp.spireMap.floors = [[{ id: 'r', floor: 1, kind: 'rest', prevIds: [] }]];
    const lead = state.survivors.byId.lead;
    Object.assign(lead, { hp: 32, maxHp: 100 });
    for (const optionId of [undefined, 'rest']) {
        assert.ok(applySpireOp(state, config, { op: 'spire-move', expId: 'out', nodeId: 'r', optionId }, () => {}).ok);
    }
    assert.equal(lead.hp, 62);
    assert.equal(lead.injury, 68);
    exp.pendingStory = { id: 'story' };
    applySpireCombatReport(state, config, exp, { outcome: 'victory', reportId: 'won', combatId: 'story_won',
        partyVitals: [{ survivorId: 'lead', hp: 100, maxHp: 100 }] });
    assert.equal(lead.injury, 68);
    assert.equal(lead.wounds.length, 1);
});
