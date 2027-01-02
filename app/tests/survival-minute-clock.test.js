import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { replayJournal, replayWithPendingDrafts, validatePhase1V2Op } from '../src/survival/turn-journal/replay.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { advanceClockMinutes, advanceToNextMilestone, createInitialClock } from '../src/survival/clock.js';
import { computeGameClock24h, computeRealtimeMinutes } from '../src/survival/realtime-clock-engine.js';
import { getThreatHudView } from '../src/survival/threat-intel-engine.js';
import { compactPendingDraftOps } from '../src/survival/turn-composer.js';

const config = buildSampleSurvivalConfig();
const handlers = { sessionId: 'mc1' };
const start = [
    { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'mc1' },
    { v: 1, op: 'camp-establish', campName: '旧砖窑避难所' },
    { v: 1, op: 'threat-plan', threatId: 'thr_rt_1', archetype: 'mutant_beasts', title: '灰皮腐狼群夜袭', omen: '东侧林地飘来腥锈味……', severity: 22, maxIntel: 5, countdownSlots: 10, isCombatThreat: true },
];
const build = [
    { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
    { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
];
const soup = { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-core:simmer_soup', jobId: 'job_soup_1' };
const jump = advance => ({ v: 1, op: 'clock', advance });
const tick = minutes => ({ v: 1, op: 'clock-tick', minutes });
const mode = { v: 1, op: 'clock-mode', mode: 'minute' };
const next = { v: 1, op: 'clock-speed', advanceToMilestone: true };
const lot = state => state.camp.lots['lot-1a'];
function turns(ops, body = '') {
    const block = formatTurnBlock({ batchId: 'b_mc1', ops: [...start, ...ops], brief: '' });
    assert.equal(block.ok, true);
    return [{ turnId: 't1', parentTurnId: null, ordinal: 1, input: block.block, body }];
}
function replay(ops, body) {
    const state = replayJournal(turns(ops, body), config, handlers);
    assert.deepEqual(state.rejectedOps, []);
    return state;
}

test('旧档无时间标签的正文回合在归队当日评估个人心愿（e03210f2）', () => {
    const cfg = buildSampleSurvivalConfig();
    cfg.starterMembers = [{ id: 'hunter', name: '阿青', roleTitle: '猎人' }];
    const home = formatTurnBlock({ batchId: 'b_mc_1', ops: [
        start[0], start[1],
        { v: 1, op: 'expedition-depart', expId: 'run', leader: 'lead', squad: ['lead', 'hunter'], destId: cfg.destinations[0].id },
        { v: 1, op: 'expedition-return', expId: 'run', outcome: 'returned' },
    ] });
    // 第二回合才跨日，避免整个账本结束时的末次评估掩盖上一回合漏算。
    const tomorrow = formatTurnBlock({ batchId: 'b_mc_2', ops: [jump(4)] });
    const state = replayJournal([
        { turnId: 't1', parentTurnId: null, ordinal: 1, input: home.block, body: '猎人回来了。' },
        { turnId: 't2', parentTurnId: 't1', ordinal: 2, input: tomorrow.block, body: '天亮了。' },
    ], cfg, handlers);
    assert.deepEqual(state.rejectedOps, []);
    assert.equal(state.clock.mode, 'slot');
    assert.equal(state.clock.day, 2);
    const hunter = state.survivors.byId.hunter;
    assert.equal(hunter.personalQuest.id, 'pq_hunter_expedition_together');
    assert.equal(hunter.personalQuest.completed, true);
    assert.equal(hunter.personalQuest.completedDay, 1);
    assert.equal(hunter.abilities.dex, 11);
    assert.deepEqual(hunter.dims, { 好感: 22, 信任: 20, 愧疚: 0 });
    assert.deepEqual(state.ledgerFloors.map(floor => floor.through), [3, 3]);
});

test('旧档多日施工、作业、威胁及日结保持 e03210f2 数值', () => {
    const ops = [...build, soup, jump(3)];
    const night = replay(ops);
    assert.equal(lot(night).project.progress, 0);
    assert.equal(night.camp.workQueue.length, 0);
    assert.equal(night.camp.battleBuff.id, 'hot_meal');
    assert.equal(night.threat.active.countdownSlots, 7);
    const end = replay([...ops, jump(1), jump(4)]);
    assert.deepEqual(end.clock, { day: 3, slot: 0, minute: 0, mode: 'slot', totalSlots: 8, speed: 1, slotName: '清晨' });
    assert.deepEqual(lot(end).building, { buildingId: 'tent', level: 1 });
    assert.deepEqual(end.dayReports.map(r => r.build.completed.length), [1, 0]);
    assert.deepEqual(end.dayReports[0].build.completed[0].releasedIds, ['lead']);
    assert.deepEqual([end.camp.resources.food, end.camp.resources.water, end.camp.morale, end.threat.active.countdownSlots], [18, 13, 81, 2]);
});

test('14:00 开工，18:00 完成 4/24，跨日后下一节点精确竣工并释放工人', () => {
    const ops = [mode, tick(480), ...build, jump(1)];
    const dusk = replay(ops);
    assert.equal(computeGameClock24h(dusk.clock).hhmm, '18:00');
    assert.equal(lot(dusk).project.buildPower, 1);
    assert.equal(lot(dusk).project.progress, 4 / 24);
    const dawn = replay([...ops, next]);
    assert.equal(lot(dawn).project.progress, 16 / 24);
    assert.equal(advanceToNextMilestone(dawn, { orderMult: 1 }).minutes, 480);
    const almost = replay([...ops, next, tick(479)]);
    assert.equal(computeRealtimeMinutes({ state: almost, elapsedMs: 1000 }).minutes, 1);
    assert.equal(lot(almost).project.progress, 1439 / 1440);
    const end = replay([...ops, next, next]);
    assert.equal(computeGameClock24h(end.clock).hhmm, '14:00');
    assert.equal(lot(end).project, null);
    assert.equal(lot(end).building.buildingId, 'tent');
    assert.equal(end.camp.assignments.lead, undefined);
    assert.equal(end.dayReports[0].build.completed.length, 0);
});

test('14:30 手动休整与正文跳段只计 210 分钟，结束今日只扣一次粮水', () => {
    const ops = [mode, tick(510), ...build];
    const rest = { ...jump(1), reason: '休整' };
    const dusk = replay([...ops, rest]);
    assert.equal(computeGameClock24h(dusk.clock).hhmm, '18:00');
    assert.equal(lot(dusk).project.progress, 210 / 1440);
    const body = replay([...ops, { v: 1, op: 'clock-speed', speed: 2 }], '[surv:time|+1段|休整]');
    assert.deepEqual(body.clock, { ...dusk.clock, speed: 2 });
    assert.equal(lot(body).project.progress, 210 / 1440);
    const dawn = replay([...ops, rest, jump(2)]);
    assert.equal(dawn.dayReports.length, 1);
    assert.equal(dawn.camp.resources.food, dusk.camp.resources.food - 4);
    assert.equal(dawn.camp.resources.water, dusk.camp.resources.water - 6);
    assert.equal(lot(dawn).project.progress, 930 / 1440);
});

test('合并 tick 与逐分回放全态相同（作业、跨段、跨日、竣工）', () => {
    const ops = [mode, ...build, soup];
    for (const minutes of [37, 89, 90, 451, 1440]) {
        const single = replay([...ops, tick(minutes)]);
        const many = replay([...ops, ...Array.from({ length: minutes }, () => tick(1))]);
        assert.deepEqual(many, single);
    }
    const ledger = turns(ops);
    const preview = list => replayWithPendingDrafts(ledger, list, config, handlers).preview;
    assert.deepEqual(preview([tick(1440)]), preview(Array.from({ length: 1440 }, () => tick(1))));
});

test('越界顺序与威胁倒计时仅在时段开头变化，HUD 读取段内分钟', () => {
    const step = advanceClockMinutes(createInitialClock(1, 2, 2, 359, 'minute'), 1440);
    assert.deepEqual(step.crossedBoundaries.map(c => c.slot), [3, 0, 1, 2]);
    assert.deepEqual(step.crossedDays, [1]);
    assert.deepEqual(step.clock, createInitialClock(2, 2, 2, 359, 'minute'));
    const before = replay([mode, tick(359)]);
    assert.equal(before.threat.active.countdownSlots, 10);
    before.threat.active.intelLevel = 1;
    assert.equal(getThreatHudView(before).timing.slots, 10 - 359 / 360);
    assert.equal(replay([mode, tick(360)]).threat.active.countdownSlots, 9);
});

test('分钟标记单向且幂等，旧档拒收 tick，草稿与回放同校验', () => {
    const rejected = replayJournal(turns([tick(1)]), config, handlers);
    assert.equal(rejected.rejectedOps[0].reason, 'clock-minute-mode-required');
    assert.equal(rejected.clock.minute, 0);
    for (const op of [tick(0), tick(0.5), tick('1'), tick(1441), { ...mode, mode: 'slot' }]) {
        assert.equal(validateOp(op).ok, false);
        assert.equal(validatePhase1V2Op(op).ok, false);
        assert.equal(replayWithPendingDrafts(turns([mode]), [op], config, handlers).pendingRejected.length, 1);
    }
    const end = replay([mode, tick(17), mode, { v: 1, op: 'clock-speed', speed: 0 }, tick(1)]);
    assert.deepEqual(end.clock, createInitialClock(1, 0, 0, 18, 'minute'));
});

test('走表按倍率累积，到最早作业分钟入账，刷新重放保留进度', () => {
    const state = replay([mode, ...build, soup]);
    for (const speed of [0, 1, 2]) {
        assert.equal(computeRealtimeMinutes({ state, elapsedMs: 10000, dayMs: 480000, speed }).minutes, 30 * speed);
    }
    assert.deepEqual(computeRealtimeMinutes({ state, pendingMinutes: 80, elapsedMs: 5000 }),
        { minutes: 10, shouldFlush: true, stoppedBy: 'completion' });
    const end = replay([mode, ...build, soup, next]);
    assert.equal(end.clock.minute, 90);
    assert.equal(end.camp.workQueue.length, 0);
    assert.equal(lot(end).project.progress, 90 / 1440);
});

test('缺工停工，只在跨日记录顺延；草稿压缩不跨 tick 撤销施工', () => {
    const state = replay([mode, ...build, tick(120), { v: 1, op: 'unassign', survivorId: 'lead' }, tick(1320)]);
    assert.equal(lot(state).project.progress, 120 / 1440);
    assert.equal(lot(state).project.delayedDays, 1);
    assert.equal(computeRealtimeMinutes({ state, elapsedMs: 30000 }).stoppedBy, 'idle');
    const cancel = { v: 1, op: 'build-cancel', lotId: 'lot-1a' };
    assert.deepEqual(compactPendingDraftOps([build[0], tick(700), tick(740), tick(1), cancel]), [build[0], tick(1440), tick(1), cancel]);
});

test('棚内小憩跳到时段开头且触发跨日，定时小憩不重复跳段', () => {
    const ops = [...build, jump(4), mode, tick(1439)];
    const nap = replay([...ops, { v: 1, op: 'building-use', lotId: 'lot-1a', actionId: 'short_nap' }]);
    assert.deepEqual(nap.clock, createInitialClock(3, 0, 1, 0, 'minute'));
    assert.equal(nap.dayReports.length, 2);
    const timed = replay([...build, jump(4), mode, { ...soup, targetId: 'lot-1a:short_nap' }, next]);
    assert.deepEqual(timed.clock, createInitialClock(2, 0, 1, 180, 'minute'));
});

test('带队剧情默认只跳至下一段，带队计时与离营预警按越界次数更新', () => {
    const depart = { v: 1, op: 'expedition-depart', expId: 'run', leader: 'lead', squad: ['lead'], destId: config.destinations[0].id };
    const ops = [mode, tick(359), depart];
    const journal = turns(ops);
    journal[0].input = '[主角带队探险] ' + journal[0].input;
    const away = replayJournal(journal, config, handlers);
    assert.deepEqual(away.rejectedOps, []);
    assert.deepEqual(away.clock, createInitialClock(1, 1, 1, 0, 'minute'));
    assert.equal(away.expeditions.byId.run.elapsedSlots, 1);
    const late = replay([...ops, tick(1440), tick(1440)]);
    assert.equal(late.expeditions.byId.run.elapsedSlots, 8);
    assert.equal(late.threat.active.awayAlertSlot, 8);
});

test('秩序低时走表和下一节点以同一工效向上取整，缺员不计工期', () => {
    const state = replay([mode, ...build]);
    state.camp.order = 0;
    const project = lot(state).project;
    project.progress = 0.9;
    const minutes = Math.ceil(0.1 * 1440 / 0.65);
    assert.equal(advanceToNextMilestone(state, { orderMult: 0.65 }).minutes, minutes);
    assert.equal(computeRealtimeMinutes({ state, elapsedMs: 120000 }).minutes, minutes);
    project.requiredWorkers = 2;
    assert.equal(computeRealtimeMinutes({ state, elapsedMs: 120000 }).stoppedBy, 'idle');
    assert.equal(advanceToNextMilestone(state, { orderMult: 0.65 }).milestoneKind, 'dawn');
});
