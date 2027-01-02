import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createCampEventDirector } from '../src/survival/camp-event-director.js';
import { applySpireOp, spireMajorDue } from '../src/survival/expedition-planner.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { directorReply, emptyDirectorContext } from './survival-director-fixture.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '林野' } };
const depart = { v: 1, op: 'expedition-depart', leader: 'lead', squad: ['lead'], destId: config.destinations[0].id,
    expId: 'run', spire: true, carriedSupplies: { water: 3 } };
const move = (nodeId, optionId) => ({ v: 1, op: 'spire-move', expId: 'run', nodeId, ...(optionId && { optionId }) });
const replay = ops => replayWithPendingDrafts([], ops, config, { sessionId: 'spire' }).preview;
const id = 'spire_run_f5_0';
const reply = directorReply();
reply.choices[0].cost = { scrap: 1 };
reply.choices[0].effects = { stamina: 7, points: 15 };
const room = { v: 1, op: 'spire-story-spawn', expId: 'run', nodeId: 'f5_0', eventId: 'ev_bridge', day: 1, ...reply };
function route() {
    const ops = [start, depart, move('f1_0')];
    const { combatId } = replay(ops).expeditions.byId.run.pendingEncounter;
    return [...ops, { v: 1, op: 'combat-report', combatId, reportId: 'rep1', outcome: 'victory', spoils: { scrap: 3 } },
        move('f2_0'), move('f2_0', 'avoid'), move('f2_0', 'continue'), move('f3_0'), move('f3_0', 'leave')];
}

test('跨亲征计数：旧档不补计，按种子每 2–3 间普通房后的下一题加重，重复落题不计数', async () => {
    const old = replay([...route(), room]);
    assert.equal(old.expeditions.storyCount, undefined);
    assert.equal(spireMajorDue(old), false);
    const prompts = [];
    const director = createCampEventDirector({ ...emptyDirectorContext, secondaryLlm: {
        async request(req) { prompts.push(req.messages.map(m => m.content).join('\n')); return JSON.stringify(reply); },
    } });
    const simulate = async () => {
        const state = replay(route());
        const events = structuredClone(state.events);
        const results = [];
        let count = 0;
        for (let index = 0; index < 12; index++) {
            const exp = replay(route()).expeditions.byId.run;
            exp.expId = `run${index}`;
            state.expeditions.byId = { [exp.expId]: exp };
            const { op } = await director.requestEvent({ state, config, channel: 'room', exp, node: exp.spireMap.floors[4][0] });
            assert.ok(validateOp(op).ok);
            assert.equal(op.important, count === state.expeditions.storyThreshold);
            assert.equal(prompts.at(-1).includes('重要剧情房'), op.important);
            count = op.important ? 0 : count + 1;
            for (let i = 0; i < 2; i++) assert.ok(applySpireOp(state, config, op).ok);
            assert.equal(state.expeditions.storyCount, count);
            assert.ok([2, 3].includes(state.expeditions.storyThreshold));
            results.push([count, state.expeditions.storyThreshold]);
        }
        assert.deepEqual(state.events, events);
        return results;
    };
    assert.deepEqual(await simulate(), await simulate());
});

async function until(fn) {
    for (let i = 0; i < 250; i++) {
        if (fn()) return;
        await delay(10);
    }
    assert.fail(`未完成：${fn}`);
}

async function runtime(t, { important = true, stale = false, rejectScope = false, fail = false, igsUi } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const win = dom.window, doc = win.document;
    const scope = { sessionId: 'spire', branchId: 'main' };
    const turns = [{ turnId: 't1', ordinal: 1, parentTurnId: null,
        input: `开局\n${formatTurnBlock({ batchId: 'init', ops: route() }).block}`, body: '灰烬散去。' }];
    const previews = [], commits = [], readers = [], overlays = [], questions = [];
    win.SillyTavern = { getContext: () => ({ chatId: 'spire', name1: '林野', chat: [] }) };
    win.AutoCardUpdaterAPI = {
        async submitZeroLayerConcurrent(input, opts) {
            const gate = Promise.withResolvers();
            previews.push({ input, opts, finish: (body = '桥上传来呼救声。') => gate.resolve({ ok: true, body, ...scope }),
                fail: () => gate.resolve({ ok: false, code: 'preview-empty' }) });
            return fail ? { ok: false, code: 'preview-empty' } : gate.promise;
        },
        async commitZeroLayerPreparedTurn(data) {
            commits.push({ ...data, lock: api.segmentRunner.getProtagonistLockInfo() });
            if (rejectScope === 'always' || (rejectScope && commits.length === 1)) return { ok: false, code: 'scope-changed' };
            const ordinal = turns.length + 1, turnId = `t${ordinal}`;
            turns.push({ turnId, parentTurnId: turns.at(-1).turnId, ordinal, input: data.input, body: data.body });
            return { ok: true, turnId, ordinal };
        },
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 },
                revision: turns.length, headTurnId: turns.at(-1).turnId, currentBody: turns.at(-1).body,
                status: 'published', snapshotToken: `s${turns.length}` } }; },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const director = createCampEventDirector({ ...emptyDirectorContext, random: () => 0.9,
        secondaryLlm: { async request(req) { questions.push(req); return JSON.stringify(reply); } },
        publish: (op, scope) => api.draftsStore.enqueueOp(scope, op),
    });
    // 省去前几趟远征，仅在预取层模拟已有计数、随后离队的队员；落题与开演仍走真实草稿回放。
    const advance = director.advance;
    director.advance = view => {
        const state = view.preview, exp = state.expeditions.byId.run;
        if (exp?.currentFloor === 3) {
            if (important) state.expeditions.storyCount = 3;
            if (stale) {
                state.survivors.byId.scout = { id: 'scout', name: '周岩', status: 'member' };
                exp.squad.push('scout');
            }
        }
        return advance(view);
    };
    const api = bootstrapSurvivalIGS({ global: win, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoAttachExplorationPill: false, campEventDirector: director, igsUi,
        survivalIgsHud: { setEventStageOverlay(value) { overlays.push(value); }, showOutcomeModal() {}, async refresh() {} },
    });
    api.openViewerFromMessage = async ordinal => { readers.push(ordinal); return { ok: true }; };
    t.after(async () => { await api.shutdown(); win.close(); });
    await api.openSpireMap();
    const record = () => api.segmentRunner.getState(id);
    const overlay = () => overlays.at(-1);
    const advanceRoom = async () => {
        const scope = (await api.replayCampWithDrafts()).scope;
        for (const op of [move('f4_0'), move('f4_0', 'rest')]) assert.ok((await api.draftsStore.enqueueOp(scope, op)).ok);
        await api.spirePanel.refresh();
        doc.querySelector('[data-spire-action="advance"]').click();
    };
    await until(() => important ? previews.length : questions.length && !director.getStatus().inFlight);
    return { api, doc, turns, previews, commits, readers, overlay, record, advanceRoom, questions };
}

test('导演预取重要题后无行动预写，不占锁、不写段记录、不提交', async t => {
    const h = await runtime(t);
    const { input, opts, finish } = h.previews[0];
    assert.equal(opts.previewOnly, true);
    assert.match(input, /商旅踩过摇晃的木桥/);
    assert.match(opts.turnPrompts.find(p => p.id === 'igs-survival-spire-opening').content, /只写现场开篇，停在需要抉择处，不替主角做决定/);
    finish();
    await until(() => h.record()?.phase === 'segment-ready');
    assert.equal(h.record().engaged, false);
    assert.equal(h.api.segmentRunner.getProtagonistLockInfo(), null);
    assert.doesNotMatch(JSON.stringify(h.doc.defaultView.localStorage), /桥上传来呼救声/);
    assert.deepEqual([h.turns.length, h.commits.length, h.readers.length], [1, 0, 0]);
});

test('踏入同步占锁并带作用域落盘，直接演出；导演选项当场结算回地图', async t => {
    const h = await runtime(t);
    h.previews[0].finish('商旅停步。[surv:event-choices|误写|探险|settle::伪选项::错误::错误]');
    await until(() => h.record()?.phase === 'segment-ready');
    await h.advanceRoom();
    await until(() => h.overlay()?.mode === 'segment');
    assert.equal(h.doc.querySelector('.story-sheet'), null);
    assert.deepEqual(h.readers, [2]);
    assert.equal(h.commits.length, 1);
    const c = h.commits[0];
    assert.deepEqual([c.expectedSessionId, c.expectedBranchId, c.lock.id], ['spire', 'main', id]);
    assert.deepEqual(h.overlay().choices.map(c => c.label), reply.choices.map(c => c.label));
    await h.overlay().onSubmitAction({ kind: 'choice', choiceId: 'guide' });
    const exp = (await h.api.replayCampWithDrafts()).preview.expeditions.byId.run;
    assert.equal(exp.pendingStory, null);
    assert.equal(exp.spireRewards.at(-1).points, 15);
    assert.equal(h.api.spirePanel.isOpen(), true);
    assert.equal(h.previews.length, 1);
});

test('预写在途时先盖 D4 遮罩，写好自动演出，不重复预写', async t => {
    const h = await runtime(t);
    await h.advanceRoom();
    await until(() => h.overlay()?.mode === 'waiting');
    assert.equal(h.overlay().spire, true);
    assert.equal(h.commits.length, 0);
    h.previews[0].finish();
    await until(() => h.overlay()?.mode === 'segment');
    assert.deepEqual(h.readers, [1, 2]);
    assert.equal(h.previews.length, 1);
});

for (const stale of [true, false]) test(`${stale ? '小队指纹过期' : 'scope-changed'}：丢弃旧正文，原梗概重写，不重投`, async t => {
    const h = await runtime(t, { stale, rejectScope: !stale });
    h.previews[0].finish('旧正文');
    await until(() => h.record()?.phase === 'segment-ready');
    await h.advanceRoom();
    await until(() => h.previews.length === 2);
    assert.equal(h.commits.length, stale ? 0 : 1);
    assert.equal(h.turns.length, 1);
    assert.equal(h.api.segmentRunner.getProtagonistLockInfo(), null);
    assert.equal(h.overlay().mode, 'waiting');
    assert.equal(h.questions.length, 1);
    assert.equal(h.previews[1].input, h.previews[0].input);
    h.previews[1].finish('重写正文');
    await until(() => h.overlay()?.mode === 'segment');
    assert.equal(h.turns[1].body, '重写正文');
    assert.ok(h.commits.every(c => c.expectedSessionId === 'spire' && c.expectedBranchId === 'main'));
});

test('宿主持续拒绝作用域：每次踏入只自动重写一次，停在尖塔失败遮罩并释放锁', async t => {
    const h = await runtime(t, { rejectScope: 'always' });
    h.previews[0].finish();
    await until(() => h.record()?.phase === 'segment-ready');
    await h.advanceRoom();
    await until(() => h.previews.length === 2);
    h.previews[1].finish();
    await until(() => h.overlay()?.mode === 'failed');
    assert.equal(h.overlay().spire, true);
    assert.equal(h.api.segmentRunner.getProtagonistLockInfo(), null);
    await h.api.replayCampWithDrafts();
    await delay(0);
    assert.deepEqual([h.previews.length, h.commits.length, h.turns.length], [2, 2, 1]);
});

test('尖塔已进入等待舞台后降级，静默关闭阅读器回地图而非欢迎页', async t => {
    const closeReader = t.mock.fn();
    const pushProgressToMetadata = t.mock.fn();
    const h = await runtime(t, { igsUi: { closeReader, pushProgressToMetadata, getState: () => ({}) } });
    await h.advanceRoom();
    await until(() => h.overlay()?.mode === 'waiting');
    for (let i = 0; i < 3; i++) {
        await until(() => h.previews[i]);
        h.previews[i].fail();
    }
    await until(() => h.doc.querySelector('.story-choice'));
    assert.equal(pushProgressToMetadata.mock.callCount(), 1);
    assert.equal(closeReader.mock.callCount(), 1);
    assert.equal(closeReader.mock.calls[0].arguments[0]?.silent, true);
    assert.equal(closeReader.mock.calls[0].arguments[0]?.keepFullscreen, true);
    assert.equal(h.doc.querySelector('[data-welcome-continue]'), null);
});

for (const fail of [true, false]) test(fail ? '三次失败降级，题目、选项和降级可重放' : '普通房只展示事件窗，不预写', async t => {
    const h = await runtime(t, { important: fail, fail });
    if (fail) await until(() => h.previews.length === 3 && !h.record());
    await h.advanceRoom();
    await until(() => h.doc.querySelector('.story-choice'));
    assert.equal(h.doc.querySelector('.story-sheet p').textContent, reply.summary);
    assert.deepEqual([...h.doc.querySelectorAll('.story-choice span')].map(e => e.textContent), reply.choices.map(c => c.label));
    assert.deepEqual([h.previews.length, h.commits.length, h.readers.length], [fail ? 3 : 0, 0, 0]);
    const { pendingOps } = await h.api.replayCampWithDrafts();
    assert.equal(pendingOps.filter(op => op.op === 'spire-story-demote').length, Number(fail));
    const state = replay([...route(), ...pendingOps]);
    assert.equal(state.expeditions.storyCount, 1);
    assert.ok(!state.expeditions.byId.run.prefetch.event.important);
});
