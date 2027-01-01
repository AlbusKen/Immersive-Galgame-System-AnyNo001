import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts, replayJournal } from '../src/survival/turn-journal/replay.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { computeThreatCheckParams, resolveThreatArrivalOp } from '../src/survival/tactical-check-engine.js';
import { buildUnsummarizedLedgerBlock } from '../src/survival/camp-chronicles.js';
import { createCampEventDirector } from '../src/survival/camp-event-director.js';
import { listAwayAlerts } from '../src/survival/radio-engine.js';
import { applySpireOp } from '../src/survival/expedition-planner.js';
import { createRadioPanel } from '../src/visual/survival/radio-panel.js';
import { emptyRecentStory, emptyWorldInfo } from './survival-director-fixture.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const scope = { sessionId: 'camp-alert', branchId: 'main' };
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '林野' } };
const plan = { v: 1, op: 'threat-plan', threatId: 'fog', title: '拾骨者', archetype: 'raider_ambush', severity: 60, countdownSlots: 2 };
const depart = { v: 1, op: 'expedition-depart', expId: 'run', leader: 'lead', squad: ['lead'], destId: 'ruined-gas' };
const spire = { ...depart, spire: true };
const clock = { v: 1, op: 'clock', advance: 1 };
const retreat = { v: 1, op: 'expedition-return', expId: 'run', outcome: 'retreated' };
function replay(...ops) {
    const view = replayWithPendingDrafts([], [start, ...ops], config, scope);
    assert.deepEqual(view.pendingRejected, []);
    return view.preview;
}

test('亲征首次进入最后两个时段告急，重放及再次出发不重置', () => {
    const ops = [{ ...plan, countdownSlots: 3 }, depart];
    assert.equal(replay(...ops).threat.active.awayAlertSlot, undefined);
    ops.push(clock);
    const state = replay(...ops);
    assert.equal(state.threat.active.awayAlertSlot, state.clock.totalSlots);
    ops.push(clock);
    assert.equal(replay(...ops).threat.active.awayAlertSlot, state.clock.totalSlots);
    const block = formatTurnBlock({ batchId: 'alert', ops: [start, ...ops] });
    assert.ok(block.ok);
    const turn = { turnId: 't1', ordinal: 1, parentTurnId: null, input: block.block, body: '' };
    assert.equal(replayJournal([turn], config, scope).threat.active.awayAlertSlot, state.clock.totalSlots);
    const again = replay(plan, depart, retreat, { ...depart, expId: 'again' });
    assert.equal(again.threat.active.awayAlertExpId, 'run');
    assert.deepEqual(listAwayAlerts(again), []);
});

test('批量推进跨越告急点仍保留首次时刻；正文耗时同样当场结算', () => {
    const slow = { ...plan, countdownSlots: 3 };
    const result = replay(slow, depart, { ...clock, advance: 3 });
    assert.equal(result.threat.lastResolution.awayAlertSlot, 1);
    const block = formatTurnBlock({ batchId: 'time', ops: [start, plan, depart] });
    const turn = { turnId: 't1', ordinal: 1, parentTurnId: null, input: block.block, body: '[surv:time|+2段|外出]' };
    const timed = replayJournal([turn], config, scope);
    assert.equal(timed.threat.lastResolution.id, plan.threatId);
    assert.equal(timed.threat.lastResolution.mode, 'check');
    assert.equal(timed.threat.lastResolution.awayAlertSlot, 0);
});

test('普通和尖塔亲征出发即告急；外派不触发，不计入守军', () => {
    for (const op of [depart, spire]) {
        const state = replay(plan, op);
        assert.equal(state.threat.active.awayAlertSlot, state.clock.totalSlots);
        assert.ok(!computeThreatCheckParams(state, state.threat.active).members.some(s => s.id === 'lead'));
    }
    const state = replay(plan, { ...depart, leader: 'm1', squad: ['m1'] });
    assert.equal(state.threat.active.awayAlertSlot, undefined);
    const { members } = computeThreatCheckParams(state, state.threat.active);
    assert.ok(members.some(s => s.id === 'lead'));
    assert.ok(!members.some(s => s.id === 'm1'));
});

test('在外抵达立即检定，仅一次，结果可重放，写简报、纪要、程序记录', () => {
    const ops = [plan, depart, clock, clock];
    const state = replay(...ops);
    const record = state.threat.lastResolution;
    assert.equal(record?.mode, 'check');
    assert.equal(record.checkResult.tier, 'catastrophic_collapse');
    assert.match(record.checkResult.tierLabel, /据点沦陷/);
    assert.equal(record.wounds.length, 1);
    assert.deepEqual(replay(...ops, clock).threat.history, [record]);
    assert.deepEqual(replay(...ops).threat.history, [record]);
    assert.match(record.awayBrief, /拾骨者/);
    assert.ok(state.pendingBriefLines.includes(record.awayBrief));
    assert.match(buildUnsummarizedLedgerBlock(state), /拾骨者/);
    assert.equal(state.chronicles.filter(e => e.id.startsWith('chr_threat_fog')).length, 1);
});

test('回援赶上则保留 arrived；旧档已抵近后出发，仅下次推进时自动处置', () => {
    const home = replay(plan, depart, clock, retreat, clock);
    assert.equal(home.threat.active.status, 'arrived');
    assert.equal(home.threat.history.length, 0);
    const old = [plan, clock, clock];
    assert.equal(replay(...old, clock).threat.active.status, 'arrived');
    const away = replay(...old, depart);
    assert.equal(away.threat.active.status, 'arrived');
    assert.equal(away.threat.active.awayAlertSlot, undefined);
    assert.equal(replay(...old, depart, clock).threat.lastResolution?.id, 'fog');
});

function siege() {
    const state = replay(plan, depart);
    const { camp, survivors } = state;
    survivors.byId = { lead: survivors.byId.lead,
        guard: { id: 'guard', name: '林', status: 'member', injury: 60 },
        patient: { id: 'patient', name: '苏', status: 'member', injury: 10 } };
    camp.workQueue = [{ status: 'running', kind: 'building-use', actionId: 'treat_wounded', targetSurvivorId: 'patient' }];
    camp.resources = { food: 90, water: 17, wood: 10, scrap: 9, meds: 1 };
    camp.morale = 80;
    camp.lots = Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, { id, label: id, building: { buildingId: 'well' }, ring: 1, durability: 87 }]));
    Object.assign(state.threat.active, { status: 'arrived', targetLots: ['a', 'b', 'c'], earlyHarvest: true });
    return state;
}

test('大失败且仅一守军：精确损失七成、所有目标到底线，留守含疗伤各掷一次重伤并沿用致死', () => {
    const state = siege();
    const copy = structuredClone(state);
    const resolve = s => resolveThreatArrivalOp(s, config, { mode: 'combat-defeat' }, scope).record;
    const record = resolve(state);
    assert.deepEqual(resolve(copy), record);
    assert.deepEqual(state.camp.resources, { food: 27, water: 6, wood: 3, scrap: 3, meds: 1 });
    assert.deepEqual(Object.values(state.camp.lots).map(l => l.durability), [15, 15, 15, 87]);
    assert.equal(record.wounds.length, 2);
    assert.ok(record.wounds.every(w => w.added >= 40 && w.added <= 70));
    assert.equal(state.survivors.byId.guard.status, 'dead');
    assert.equal(state.survivors.byId.guard.injury, 100);
    assert.equal(state.survivors.byId.patient.injury, 10 + record.wounds.find(w => w.survivorId === 'patient').added);
    assert.ok(state.camp.morale <= 55);
    assert.match(state.chronicles.at(-1).title, /据点沦陷/);
    assert.match(buildUnsummarizedLedgerBlock(state), /据点沦陷.*阵亡/s);
});

test('两名守军时大失败仍然走原档', () => {
    const state = siege();
    state.camp.workQueue = [];
    delete state.threat.active.earlyHarvest;
    const { record } = resolveThreatArrivalOp(state, config, { mode: 'combat-defeat' }, scope);
    assert.deepEqual(record.resourceDeltas, { food: -7, water: -6, wood: -6, scrap: -5 });
    assert.deepEqual(record.wounds.map(w => w.added), [34, 34]);
    assert.doesNotMatch(state.chronicles.at(-1).title, /据点沦陷/);
});

function director(request, publish) {
    return createCampEventDirector({ secondaryLlm: { request }, publish, resolveWorldInfo: emptyWorldInfo,
        readRecentStory: emptyRecentStory, random: () => 1 });
}

test('副模型失败，隐藏来敌时只显示事实；继续探索仅关闭，刷新不重弹', async () => {
    const preview = replay(plan, spire);
    const view = { preview, scope, config };
    let calls = 0;
    const d = director(async () => { calls++; throw new Error('offline'); }, assert.fail);
    await d.advance(view);
    assert.ok(calls > 0);
    const { window } = new JSDOM();
    const panel = createRadioPanel({ global: window, onRally: assert.fail });
    panel.sync(view, 'spire');
    const dialog = window.document.querySelector('[role=dialog]');
    assert.match(dialog.textContent, /不明来敌.*2 时段.*留守.*防线/s);
    assert.doesNotMatch(dialog.textContent, /拾骨者|滋/);
    assert.deepEqual([...dialog.querySelectorAll('button')].map(b => b.textContent), ['立即回援', '继续探索']);
    dialog.querySelectorAll('button')[1].click();
    panel.sync(view, 'spire');
    assert.equal(panel.isOpen(), false);
    panel.destroy();
    window.close();
});

test('留守对白走 radio-spawn，不能越权选外出成员，不触发随机事件', async () => {
    const preview = replay(plan, depart);
    const ops = [];
    const d = director(async ({ messages }) => {
        assert.doesNotMatch(JSON.stringify(messages), /拾骨者/);
        return { text: JSON.stringify({ speakerId: 'm1', message: '门口有动静！' }) };
    }, async op => { ops.push(op); return { ok: true }; });
    await d.advance({ preview, scope, config });
    await d.advance({ preview, scope, config });
    assert.equal(ops.length, 1);
    assert.equal(ops[0].op, 'radio-spawn');
    assert.equal(replay(plan, depart, ops[0]).threat.active.awayCall.message, '门口有动静！');
    const bad = replayWithPendingDrafts([], [start, plan, depart, { ...ops[0], speakerId: 'lead' }], config, scope);
    assert.equal(bad.pendingRejected.length, 1);
});

test('尖塔新入房告急允许发起原撤离，遭遇战和普通房间不放行', () => {
    const command = { v: 1, op: 'spire-extract', expId: 'run', mode: 'attempt' };
    const state = replay(plan, spire);
    const exp = state.expeditions.byId.run;
    exp.pendingRoom = { kind: 'rest' };
    const normal = structuredClone(state);
    delete normal.threat.active.awayAlertSlot;
    assert.equal(applySpireOp(normal, config, command).reason, 'spire-pending');
    exp.pendingEncounter = { combatId: 'danger' };
    assert.equal(applySpireOp(state, config, command).reason, 'spire-pending');
    exp.pendingEncounter = null;
    assert.ok(applySpireOp(state, config, command).ok);
    assert.equal(exp.pendingRoom, null);
    assert.ok(exp.pendingAmbush || exp.status === 'retreated');
});

test('尖塔剧情房回援在撤离掷骰前清除剧情，遭遇拦截也不再卡房', () => {
    const state = replay(plan, spire);
    const exp = state.expeditions.byId.run;
    exp.pendingStory = { nodeId: 'story' };
    assert.ok(applySpireOp(state, config, { v: 1, op: 'spire-extract', expId: 'run', mode: 'attempt' }).ok);
    assert.ok(exp.pendingAmbush);
    assert.equal(exp.pendingStory, null);
    assert.equal(exp.pendingRoom, null);
});

test('旧档设施缺失耐久，普通溃防从 100 扣损，沦陷降至底线', () => {
    for (const fallen of [false, true]) {
        const state = siege();
        if (!fallen) state.camp.workQueue = [];
        delete state.camp.lots.a.durability;
        const { record } = resolveThreatArrivalOp(state, config, { mode: 'combat-defeat' }, scope);
        assert.equal(state.camp.lots.a.durability, fallen ? 15 : 66);
        assert.equal(record.damagedLots.find(d => d.lotId === 'a').loss, fallen ? 85 : 34);
    }
});

test('简报仅弹本作用域首次成功同步后的新结算，重载、换档及读取失败不重复弹旧简报', () => {
    const { window } = new JSDOM();
    const panel = createRadioPanel({ global: window });
    const past = replay(plan, depart, clock, clock);
    const fresh = replay({ ...plan, threatId: 'second' }, depart, clock, clock);
    panel.sync({ pendingReadError: { reason: 'offline' } }, 'hud', 'a');
    panel.sync({ preview: past }, 'hud', 'a');
    panel.sync(past, 'camp', 'a');
    assert.equal(panel.isOpen(), false);
    panel.sync(fresh, 'hud', 'a');
    assert.match(window.document.querySelector('[role=dialog]').textContent, /留守简报/);
    panel.sync(fresh, 'hud', 'b');
    assert.equal(panel.isOpen(), false);
    panel.sync(null, null);
    panel.sync(past, 'spire', 'b');
    assert.equal(panel.isOpen(), false);
    assert.ok(past.pendingBriefLines.includes(past.threat.lastResolution.awayBrief));
    panel.destroy();
    window.close();
});

test('袭营预警复用同一入口；并发告急不互相覆盖，抵达后显示留守结果', () => {
    const { window } = new JSDOM();
    const panel = createRadioPanel({ global: window });
    const state = replay(plan, spire, clock);
    assert.equal(state.awayRaidWarning.enemyName, '荒原劫掠队');
    const dialog = () => window.document.querySelector('[role=dialog]');
    panel.sync(state, 'spire');
    assert.match(dialog().textContent, /不明来敌/);
    panel.close();
    assert.match(dialog().textContent, /荒原劫掠队/);
    panel.close();
    assert.equal(dialog(), null);
    panel.sync(replay(plan, spire, clock, clock), 'spire');
    assert.match(dialog().textContent, /留守简报.*据点沦陷.*士气/s);
    assert.equal(dialog().textContent.match(/据点沦陷/g).length, 1);
    panel.close();
    assert.equal(dialog(), null);
    panel.destroy();
    window.close();
});
