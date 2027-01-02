import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as bootstrap from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { applySpireOp, planDepartureSpire, resolveDestinationById } from '../src/survival/expedition-planner.js';
import { planSurvivalEnemies } from '../src/survival/survival-combat-session.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const scope = { sessionId: 'spire', branchId: 'main' };
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '林野' } };
const depart = { v: 1, op: 'expedition-depart', leader: 'lead', squad: ['lead'], destId: config.destinations[0].id, expId: 'run3', spire: true };
const replay = (...ops) => replayWithPendingDrafts([], [start, ...ops], config, scope).preview;
const story = { title: '断绳', scene: '有人困在桥下。', action: '结绳', stat: 'dex', stamina: 9,
    success: '那人攀上了桥面。', failure: '绳结松开了。', safe: '记录水位', clue: '水位下降了。', points: 18 };
const group = floor => `expedition-enemies-${floor <= 4 ? 'a' : floor <= 7 ? 'b' : 'c'}`;
const threats = exp => exp.spireMap.floors.flat().filter(n => n.threat);
function answer({ user }, { leaseKey }) {
    if (leaseKey === 'spire-events') return JSON.stringify([story]);
    const { nodes, portraits } = JSON.parse(user);
    return JSON.stringify(Object.fromEntries(nodes.map(({ nodeId, slots, templates }) => [nodeId,
        slots.map(({ tier }, i) => ({ name: `灰影${nodeId}-${i}`, templateCode: templates[tier][0][0],
            portraitId: portraits[i].portraitId, hp: 999 }))])));
}
async function prepare(request = answer, op = depart, state = replay()) {
    const dest = resolveDestinationById(state, config, op.destId);
    const seed = `${scope.sessionId}|${op.expId}`;
    const spireMap = op.spire ? planDepartureSpire(state, dest, seed).spireMap : null;
    return { ...op, ...await bootstrap.planExpeditionContents({ op, state, config, dest, seed, spireMap,
        llm: { request }, current: () => true }) };
}
function combat(t) {
    const { window } = new JSDOM('<body></body>', { url: 'http://localhost/' });
    const host = createSurvivalCombatHost({ global: window });
    t.after(() => { host.destroy(); window.close(); });
    // 只给开战路径提供这个 mock，统计 requestSurvivalEnemies 实际发出的单场。
    const request = t.mock.fn(({ user }) => ({ enemies: JSON.parse(user).slots.map((_, i) => ({ name: `临阵${i}` })) }));
    return { request, async open(state, tacticalPackage) {
        const exp = state.expeditions.byId.run3;
        const { combatId, enemyName, threat } = exp.pendingEncounter;
        const result = await host.open({ survivalState: state, survivorsById: state.survivors.byId, combatId, enemyName,
            enemyThreat: threat || 18, biome: exp.spireMap?.biome || 'urban_ruin', ring: exp.ring, tacticalPackage, llm: { request } });
        assert.ok(result.ok, result.reason);
        return result.session.getMeta().setup.units.filter(u => u.side === 'enemy');
    } };
}
function enter(state, node) {
    const exp = state.expeditions.byId.run3;
    // 从该层前一行进入，战斗 ID 与槽位交由真实移动分支计算。
    exp.currentFloor = node.floor - 1;
    exp.currentNodeId = node.prevIds[0] || null;
    exp.nodes.length = exp.currentFloor;
    const result = applySpireOp(state, config, { v: 1, op: 'spire-move', expId: exp.expId, nodeId: node.id }, () => {});
    assert.ok(result.ok, result.reason);
    return exp.pendingEncounter;
}

test('PG1-1 尖塔全区和普通敌节点入账，开战零单场请求', async t => {
    const fight = combat(t);
    for (const spire of [true, false]) {
        const op = await prepare(answer, { ...depart, spire });
        assert.ok(validateOp(op).ok);
        const state = replay(op);
        const exp = state.expeditions.byId.run3;
        const nodes = spire ? threats(exp) : exp.nodes.filter(n => n.kind === 'enemy');
        assert.deepEqual(Object.keys(op.pregenEnemies), nodes.map(n => n.id ?? `n${n.index}`));
        for (const node of nodes) {
            assert.deepEqual(node.enemies, op.pregenEnemies[node.id ?? `n${node.index}`]);
            assert.ok(node.enemies.every(e => !('hp' in e) && e.templateCode && e.portraitId));
        }
        if (spire) enter(state, nodes[0]);
        assert.deepEqual((await fight.open(state)).map(e => e.name), nodes[0].enemies.map(e => e.name));
    }
    assert.equal(fight.request.mock.callCount(), 0);
});

test('PG1-1 撤离伏击复用楼层索引但不复用已打完的守卫', async t => {
    const state = replay(await prepare());
    const exp = state.expeditions.byId.run3;
    enter(state, threats(exp)[0]);
    exp.pendingEncounter = { nodeIndex: 0, combatId: 'spire_ambush_1', enemyName: '拦路者', extraction: true };
    const fight = combat(t);
    assert.equal((await fight.open(state))[0].name, '临阵0');
    assert.equal(fight.request.mock.callCount(), 1);
});

test('PG1-2 四个租约同时在途，按层分组且奇遇一并入账', async () => {
    const held = Promise.withResolvers();
    const calls = [];
    const pending = prepare(async (prompt, opts) => {
        const call = { start: performance.now(), key: opts.leaseKey, input: JSON.parse(prompt.user) };
        calls.push(call);
        await held.promise;
        call.end = performance.now();
        return answer(prompt, opts);
    });
    await new Promise(resolve => setImmediate(resolve));
    held.resolve();
    const op = await pending;
    assert.deepEqual(calls.map(c => c.key).sort(), ['expedition-enemies-a', 'expedition-enemies-b', 'expedition-enemies-c', 'spire-events']);
    assert.ok(Math.max(...calls.map(c => c.start)) < Math.min(...calls.map(c => c.end)));
    assert.deepEqual(op.spireStories, [story]);
    const nodes = threats(replay(op).expeditions.byId.run3);
    for (const c of calls.filter(c => c.input.nodes)) assert.deepEqual(c.input.nodes.map(n => n.nodeId), nodes.filter(n => group(n.floor) === c.key).map(n => n.id));
});

for (const timeout of [false, true]) test(`PG1-3 B组${timeout ? '超时' : '失败'}只补请求该组`, async t => {
    if (timeout) t.mock.timers.enable({ apis: ['setTimeout'] });
    let signal;
    const pending = prepare((prompt, opts) => {
        if (opts.leaseKey !== group(6)) return answer(prompt, opts);
        if (!timeout) throw Error('服务不可用');
        signal = opts.signal;
        return new Promise(() => {});
    });
    if (timeout) {
        await new Promise(resolve => setImmediate(resolve));
        t.mock.timers.tick(19999);
        assert.equal(signal.aborted, false);
        t.mock.timers.tick(1);
        assert.ok(signal.aborted);
        t.mock.timers.reset();
    }
    const op = await pending;
    const state = replay(op);
    const nodes = threats(state.expeditions.byId.run3);
    assert.deepEqual(Object.keys(op.pregenEnemies), nodes.filter(n => group(n.floor) !== group(6)).map(n => n.id));
    enter(state, nodes.find(n => n.floor === 6));
    const fight = combat(t);
    assert.equal((await fight.open(state))[0].name, '临阵0');
    assert.equal(fight.request.mock.callCount(), 1);
    assert.equal(fight.request.mock.calls[0].arguments[1].leaseKey, 'survival-enemies');
});

test('PG1-4 可选字段仅改命中节点与操作记录，去除后逐字段还原旧账本', () => {
    for (const spire of [true, false]) {
        const op = { ...depart, spire };
        const key = spire ? 'f1_0' : 'n0';
        const enemies = [{ name: '巡路人' }];
        const next = { ...op, pregenEnemies: { [key]: enemies } };
        assert.ok(validateOp(next).ok);
        const state = replay(next);
        const exp = state.expeditions.byId.run3;
        const node = spire ? exp.spireMap.floors[0][0] : exp.nodes[0];
        assert.deepEqual(node.enemies, enemies);
        delete node.enemies;
        delete state.expeditions.ops[0].pregenEnemies;
        assert.deepEqual(state, replay(op));
        for (const invalid of [{ nope: enemies }, { [key]: [] }, { [key]: Array(4).fill(enemies[0]) },
            { [key]: [{ name: ' ' }] }, { [key]: [{ name: '界'.repeat(25) }] }, { [key]: [{ name: '甲', hp: 123 }] }]) {
            assert.equal(validateOp({ ...op, pregenEnemies: invalid }).field, 'pregenEnemies');
        }
    }
});

test('PG1-5 逐节点对照开战槽位、档位、模板池；优势截尾，劣势固定腐尸', async t => {
    const inputs = new Map();
    const op = await prepare((prompt, opts) => {
        for (const node of JSON.parse(prompt.user).nodes || []) inputs.set(node.nodeId, node);
        return answer(prompt, opts);
    });
    const nodes = threats(replay(op).expeditions.byId.run3);
    for (const node of nodes) {
        const state = replay(op);
        const { combatId, enemyName, threat } = enter(state, node);
        const { ring, biome } = state.expeditions.byId.run3.spireMap;
        const plan = planSurvivalEnemies({ combatId, enemyName, enemyThreat: threat, ring, biome, generate: true });
        const input = inputs.get(node.id);
        assert.deepEqual(input.slots, plan.slots.map(({ tier, name }) => ({ tier, name })));
        for (const [tier, pool] of Object.entries(plan.pools)) assert.deepEqual(input.templates[tier], pool.map(({ code, text }) => [code, text]));
    }
    const node = nodes.find(n => n.enemies.length === 2);
    const fight = combat(t);
    for (const [mode, enemyCountDelta] of [['advantage', -1], ['disadvantage', 1]]) {
        const state = replay(op);
        enter(state, node);
        const enemies = await fight.open(state, { mode, enemyCountDelta });
        const slots = inputs.get(node.id).slots;
        assert.deepEqual(enemies.map(u => u.tier), enemyCountDelta < 0 ? [slots[0].tier] : [...slots.map(s => s.tier), 'normal']);
        assert.deepEqual(enemies.map(u => u.name), enemyCountDelta < 0 ? [node.enemies[0].name] : [...node.enemies.map(e => e.name), '闻声扑来的游荡腐尸']);
    }
    assert.equal(fight.request.mock.callCount(), 0);
});

test('PG1-6 动画后遮罩跨入账与首屏，失败重试不重复出发', async t => {
    const { window } = new JSDOM('<body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
    const draft = Promise.withResolvers(), first = Promise.withResolvers();
    const enqueueOp = t.mock.fn(() => draft.promise);
    const submit = t.mock.fn(() => first.promise);
    const preview = replay({ v: 1, op: 'clock-mode', mode: 'minute' });
    preview.camp.established = true;
    preview.flags = { ...preview.flags, onboardingGiftClaimed: true };
    const panel = createCampPanel({ global: window, departureAnimMs: { rallyMs: 10, departMs: 10 }, draftsStore: { enqueueOp },
        replayCampWithDrafts: async () => ({ ok: true, scope, preview, config, snapshot: { status: 'published' }, pendingOps: [] }),
        onSubmitBackgroundExpeditionTurn: submit });
    t.after(() => { panel.destroy(); window.close(); });
    await panel.open({ tab: 'expedition' });
    const veil = () => window.document.querySelector('[data-event-transition]');
    const wait = () => new Promise(resolve => setTimeout(resolve, 100));
    window.document.querySelector('[data-camp-action="exp-depart-squad"]').click();
    assert.equal(veil(), null);
    await wait();
    assert.match(veil().textContent, /正在前往「.+」…/);
    draft.resolve({ ok: true });
    await wait();
    assert.equal(submit.mock.callCount(), 1);
    assert.ok(veil());
    first.reject(Error('前线失联'));
    await wait();
    assert.match(veil().textContent, /前线失联.*重试/s);
    const retry = Promise.withResolvers();
    submit.mock.mockImplementation(() => retry.promise);
    veil().querySelector('button').click();
    assert.match(veil().textContent, /正在前往/);
    retry.resolve({ ok: true });
    await wait();
    assert.equal(veil(), null);
    assert.equal(submit.mock.callCount(), 2);
    assert.equal(enqueueOp.mock.callCount(), 1);
});
