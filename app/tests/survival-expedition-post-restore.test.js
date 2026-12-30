// R24 回归：探险出发记下原岗位，回营时复岗；原岗被占只提醒不覆盖；阵亡成员不复岗；重放确定。
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { applyCampAssign } from '../src/survival/camp-engine.js';
import { applyExpeditionDepart, applyExpeditionReturnOp } from '../src/survival/expedition-planner.js';
import { applySurvivorWounds } from '../src/survival/survivor-engine.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(ordinal, turnId, parentTurnId, ops, body = '风沙漫卷荒原。') {
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: `行动\n${formatTurnBlock({ ops, batchId: `b_${turnId}` }).block}`,
        body,
    };
}

// 开局建好帐篷（招募需要床位）+ 结识并招募林晚（好感经三回合累积达到招募门槛）
const baseTurns = [
    makeTurn(1, 't-1', null, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r24-restore' },
        { v: 1, op: 'camp-establish', campName: '回岗测试营' },
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { v: 1, op: 'clock', advance: 4, reason: '建成帐篷' },
        { v: 1, op: 'survivor-meet', survivorId: 's_lin', name: '林晚', recipe: { kitId: 'wasteland-v1', picks: { base: 'medic' } } },
    ], '[surv:favor|林晚|+8|初见信任]'),
    makeTurn(2, 't-1b', 't-1', [{ v: 1, op: 'clock', advance: 4, reason: '增进好感' }], '[surv:favor|林晚|+8|协助处理伤员]'),
    makeTurn(3, 't-1c', 't-1b', [{ v: 1, op: 'clock', advance: 4, reason: '再次增进' }], '[surv:favor|林晚|+8|守望相助]'),
    makeTurn(4, 't-1d', 't-1c', [{ v: 1, op: 'recruit', survivorId: 's_lin' }], '林晚入队。'),
];

const assignTurn = makeTurn(5, 't-2', 't-1d', [
    { v: 1, op: 'build-start', lotId: 'lot-1c', buildingId: 'well' },
    { v: 1, op: 'assign', survivorId: 's_lin', post: 'build:lot-1c' },
    { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1c' },
]);
const departTurn = makeTurn(6, 't-3', 't-2', [
    { v: 1, op: 'expedition-depart', expId: 'exp_r24', leader: 'lead', squad: ['lead', 's_lin'], destId: 'ruined-gas' },
]);
const returnTurn = makeTurn(7, 't-4', 't-3', [
    { v: 1, op: 'expedition-return', expId: 'exp_r24', outcome: 'returned' },
]);

// 基于真实重放得到「林晚已入队」的营地，再在地块 lot-1b 放一座已建成的急救帐篷（工位 2）
function buildCampWithClinic(cfg) {
    const state = replayJournal(baseTurns, cfg, { sessionId: 'sess-r24' });
    assert.equal(state.survivors.byId.s_lin.status, 'member');
    state.camp.lots['lot-1b'].building = { buildingId: 'clinic', level: 1 };
    state.camp.lots['lot-1b'].project = null;
    const ctx = { survivors: state.survivors, orders: state.orders, day: state.clock.day };
    assert.equal(applyCampAssign(state.camp, cfg, { survivorId: 's_lin', post: 'lot-1b' }, ctx).ok, true);
    return { state, ctx };
}

test('R24: expedition records prior posts on depart and restores them on return', () => {
    const cfg = getConfig();
    const departed = replayJournal([...baseTurns, assignTurn, departTurn], cfg, { sessionId: 'sess-r24' });
    assert.deepEqual(departed.rejectedOps, []);
    const exp = departed.expeditions.byId.exp_r24;
    assert.deepEqual(exp.priorPosts, { lead: 'build:lot-1c', s_lin: 'build:lot-1c' });
    assert.equal(departed.camp.assignments.lead, undefined);
    assert.equal(departed.camp.assignments.s_lin, undefined);

    const returned = replayJournal([...baseTurns, assignTurn, departTurn, returnTurn], cfg, { sessionId: 'sess-r24' });
    assert.deepEqual(returned.rejectedOps, []);
    assert.equal(returned.expeditions.byId.exp_r24.status, 'returned');
    assert.equal(returned.camp.assignments.lead, 'build:lot-1c');
    assert.equal(returned.camp.assignments.s_lin, 'build:lot-1c');
    assert.ok(!returned.pendingBriefLines.some((l) => l.includes('需重新派工')));
});

test('R24: occupied prior post is not overwritten, returning member gets a re-assign reminder', () => {
    const cfg = getConfig();
    const { state, ctx } = buildCampWithClinic(cfg);
    const dep = applyExpeditionDepart(state, cfg, { v: 1, op: 'expedition-depart', expId: 'exp_occ', leader: 's_lin', squad: ['s_lin'], destId: 'ruined-gas' }, { turnId: 't-occ' });
    assert.equal(dep.ok, true);
    assert.deepEqual(dep.expedition.priorPosts, { s_lin: 'lot-1b' });
    // 林晚外出期间，主角和另一名成员占满两个工位
    assert.equal(applyCampAssign(state.camp, cfg, { survivorId: 'lead', post: 'lot-1b' }, ctx).ok, true);
    state.survivors.byId.s2 = { id: 's2', name: '阿木', status: 'member' };
    assert.equal(applyCampAssign(state.camp, cfg, { survivorId: 's2', post: 'lot-1b' }, ctx).ok, true);

    const ret = applyExpeditionReturnOp(state, cfg, { v: 1, op: 'expedition-return', expId: 'exp_occ' });
    assert.equal(ret.ok, true);
    assert.equal(state.survivors.byId.s_lin.status, 'member');
    assert.equal(state.camp.assignments.lead, 'lot-1b', 'occupant keeps the post');
    assert.equal(state.camp.assignments.s_lin, undefined, 'returning member is not forced onto a full post');
    assert.ok(
        state.pendingBriefLines.some((l) => l.includes('林晚回营') && l.includes('已有人') && l.includes('需重新派工')),
        `expected reassign reminder, got: ${JSON.stringify(state.pendingBriefLines)}`,
    );
});

test('R24: member killed during the expedition is not restored to the prior post', () => {
    const cfg = getConfig();
    const { state } = buildCampWithClinic(cfg);
    const dep = applyExpeditionDepart(state, cfg, { v: 1, op: 'expedition-depart', expId: 'exp_dead', leader: 'lead', squad: ['lead', 's_lin'], destId: 'ruined-gas' }, { turnId: 't-dead' });
    assert.equal(dep.ok, true);
    assert.deepEqual(dep.expedition.priorPosts, { s_lin: 'lot-1b' });
    applySurvivorWounds(state, 's_lin', ['重创身亡'], { dead: true });

    const ret = applyExpeditionReturnOp(state, cfg, { v: 1, op: 'expedition-return', expId: 'exp_dead', outcome: 'returned' });
    assert.equal(ret.ok, true);
    assert.equal(state.survivors.byId.s_lin.status, 'dead');
    assert.equal(state.camp.assignments.s_lin, undefined);
    assert.ok(!state.pendingBriefLines.some((l) => l.includes('林晚回营')));
});

test('R24: replaying the same journal twice yields identical post restoration', () => {
    const cfg = getConfig();
    const turns = [...baseTurns, assignTurn, departTurn, returnTurn];
    const a = replayJournal(turns, cfg, { sessionId: 'sess-r24' });
    const b = replayJournal(turns, cfg, { sessionId: 'sess-r24' });
    assert.deepEqual(a.camp.assignments, b.camp.assignments);
    assert.deepEqual(a.expeditions, b.expeditions);
    assert.deepEqual(a.pendingBriefLines, b.pendingBriefLines);
});
