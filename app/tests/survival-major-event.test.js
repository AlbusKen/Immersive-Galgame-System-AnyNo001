import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as delay } from 'node:timers/promises';
import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createCampEventDirector, selectDirectorType } from '../src/survival/camp-event-director.js';
import { applyEventSpawnOp, listActiveSpecialEvents } from '../src/survival/camp-events.js';
import { majorEventFingerprint } from '../src/survival/camp-event-runner.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { CAMP_GUIDE_STORAGE_KEY } from '../src/visual/survival/camp-onboarding-guide.js';
import { directorReply, emptyDirectorContext } from './survival-director-fixture.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'major',
    protagonist: { name: '林野', occupation: '退役工兵' } };
const id = 'ev_bridge';
const spawn = { v: 1, op: 'event-spawn', eventId: id, day: 1, ...directorReply(), important: true };
const body = '[igs-scene:旧砖窑内院|清晨|微风]\n[igs-char:老陶|平和|桥上还有人！营长，怎么办？]';
const pin = `.igs-iso-event-bubble[data-event-id="${id}"]`;
function firstTurn(...ops) {
    const res = formatTurnBlock({ batchId: 'b_major', ops: [start, ...ops], brief: '旧砖窑避难所' });
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    return { turnId: 't1', ordinal: 1, parentTurnId: null, input: `开局\n${res.block}`, body: '清晨。', createdAt: 1 };
}

async function until(check) {
    for (let i = 0; i < 150; i++) {
        if (check()) return;
        await delay(20);
    }
    assert.fail(`未等到 ${check}`);
}

test('旧档从零开始，只在气泡落地后计数；达到阈值后同一导演出重要题，回放一致', async () => {
    const history = [];
    const state = replayJournal([firstTurn()], config);
    const requests = [];
    const director = createCampEventDirector({ ...emptyDirectorContext, secondaryLlm: { request(req) {
        requests.push(req);
        return JSON.stringify(directorReply({ title: `断桥来客${requests.length}`, badgeLabel: `桥头${requests.length}` }));
    } } });
    assert.equal(state.events.ordinaryCount, undefined);
    for (let i = 0; i < 6; i++) {
        const due = i === state.events.majorThreshold;
        const { op, ok } = await director.requestEvent({ state, config });
        assert.ok(ok);
        assert.equal(op.important, due);
        assert.equal(requests.at(-1).messages[0].content.includes('重要事件'), due);
        op.eventId = `e${i}`;
        history.push(op);
        assert.equal(applyEventSpawnOp(state, op).ok, true);
        assert.equal(applyEventSpawnOp(state, op).alreadySpawned, true);
        assert.equal(state.events.ordinaryCount, due ? 0 : i + 1);
        assert.ok([3, 4, 5].includes(state.events.majorThreshold));
        if (due) break;
        assert.ok(!selectDirectorType(state, true).important);
    }
    assert.ok(history.at(-1).important);
    const replay = replayJournal([firstTurn(...history)], config);
    assert.equal(replay.events.majorThreshold, state.events.majorThreshold);
    assert.equal(replay.events.ordinaryCount, 0);
    assert.equal(listActiveSpecialEvents(replay).length, history.length - 1);
    assert.deepEqual(replay.events.byId[history.at(-1).eventId].choices, history.at(-1).choices);
});

test('达到重要阈值的早期招募仍作为普通题计数', () => {
    const state = replayJournal([firstTurn()], config);
    state.clock.day = 2;
    Object.assign(state.events, { ordinaryCount: 3, majorThreshold: 3 });
    assert.deepEqual(selectDirectorType(state), { profile: 'recruit', important: false });
});

test('指纹仅随名单、阵亡、重伤和营长离营变化', () => {
    const state = replayJournal([firstTurn()], config);
    const before = majorEventFingerprint(state);
    state.clock.day++;
    assert.equal(majorEventFingerprint(state), before);
    for (const member of [{ status: 'member' }, { status: 'dead' }, { status: 'wild', injury: 65 }]) {
        state.survivors.byId.new = { id: 'new', ...member };
        assert.notEqual(majorEventFingerprint(state), before);
    }
    delete state.survivors.byId.new;
    state.expeditions.byId.trip = { status: 'active', mode: 'led' };
    assert.notEqual(majorEventFingerprint(state), before);
});

async function harness(t, { failed = false, guide = false, withDraft = false, rejectDemotion = false } = {}) {
    const dom = new JSDOM('<div id="chat"></div><div id="igs-overlay" class="open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>', { url: 'http://localhost/' });
    const win = dom.window;
    if (!guide) win.localStorage.setItem(CAMP_GUIDE_STORAGE_KEY, '1');
    win.SillyTavern = { getContext: () => ({ chatId: 'major', name1: 'User', characterId: 0,
        characters: [{ name: '末日求生卡', data: { extensions: {} } }], chat: [{ is_user: false, mes: '开场' }] }) };
    const turns = [withDraft ? firstTurn() : firstTurn(spawn)];
    const previews = [], commits = [], readers = [];
    const api = win.AutoCardUpdaterAPI = {
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: { protocolVersion: 1, sessionId: 'major', branchId: 'main',
                carrierRef: { carrierId: 'c0', swipeId: 0 }, headTurnId: turns.at(-1).turnId, revision: turns.length,
                status: 'published', currentBody: turns.at(-1).body, currentPublicState: { availability: 'unavailable', value: null }, snapshotToken: `tok-${turns.length}` } }; },
            async readHistory() { return { ok: true, value: { items: turns, hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
        submitZeroLayerConcurrent(input, opts) {
            const d = Promise.withResolvers();
            previews.push({ input, opts, finish: () => d.resolve({ ok: true, body, sessionId: 'major', branchId: 'main' }) });
            return failed ? { ok: false, code: 'empty' } : d.promise;
        },
        commitZeroLayerPreparedTurn(request) {
            const d = Promise.withResolvers();
            commits.push({ request, fail: code => d.resolve({ ok: false, code }), finish() {
                turns.push({ ...request, turnId: 't2', parentTurnId: 't1', ordinal: 2, createdAt: 2 });
                d.resolve({ ok: true, turnId: 't2', ordinal: 2 });
            } });
            return d.promise;
        },
    };
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    let render;
    const igs = bootstrapIGS({ global: win, indexedDB: null, logicalSource, survivalConfig: config,
        igsUi: { openReader(payload) { readers.push(payload); return { ok: true }; }, closeReader() {},
            getState: () => ({ activeReader: readers.length ? { mode: 'web' } : null }), refreshCurrentScene() {}, destroy() {} },
        campEventDirector: { subscribe(fn) { render = fn; } }, campChatterDirector: {}, autoAttachExplorationPill: false,
        autoAttachCampLauncher: false, autoEnterSurvivalUi: false, startupDelayMs: 60000 });
    t.after(async () => { await igs.shutdown(); win.close(); });
    const panel = igs.campPanel;
    if (rejectDemotion) t.mock.method(igs.draftsStore, 'enqueueOp', async () => ({ ok: false }), { times: 1 });
    if (withDraft) {
        const view = await panel.refresh();
        assert.ok((await igs.draftsStore.enqueueOp(view.scope, spawn)).ok);
    } else await panel.refresh();
    await until(() => previews.length);
    return { igs, panel, win, doc: win.document, previews, commits, readers, turns, render,
        runner: igs.segmentRunner, rec: () => igs.segmentRunner.getState(id) };
}

test('草稿订阅即无行动预写，不落正文、不锁人、不出气泡；地图空闲开演，提交期间挡住输入，成功进入 IGS', async t => {
    const h = await harness(t, { withDraft: true });
    const { input, opts, finish } = h.previews[0];
    assert.ok(opts.previewOnly);
    assert.match(input, /营地重要事件·开篇.*ev_bridge/);
    assert.ok(input.includes(spawn.summary));
    assert.doesNotMatch(input, /我|营长决定|自定义行动/);
    assert.ok(opts.turnPrompts.some(p => p.role === 'system' && p.content.includes('不替营长做决定')));
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    finish();
    await until(() => h.rec()?.phase === 'segment-ready');
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    assert.equal(h.commits.length, 0);
    assert.ok(!JSON.stringify(h.win.localStorage).includes('桥上还有人'));
    await h.igs.openCampMain();
    await until(() => h.commits.length);
    assert.equal(h.doc.querySelector(pin), null);
    assert.equal(h.runner.getProtagonistLockInfo().id, id);
    assert.equal((await h.igs.submitReaderInput('去巡逻')).reason, 'protagonist-locked-by-event');
    assert.equal(h.previews.length, 1);
    assert.equal(h.commits[0].request.expectedSessionId, 'major');
    assert.equal(h.commits[0].request.expectedBranchId, 'main');
    h.commits[0].finish();
    await until(() => h.readers.length);
    assert.equal(h.readers[0].messageId, 2);
    assert.equal(h.rec().phase, 'viewing');
    assert.deepEqual(h.rec().choices.map(c => c.linkedChoiceId), spawn.choices.map(c => c.id));
    assert.equal(h.commits.length, 1);
    assert.equal(h.runner.getProtagonistLockInfo().id, id);
    h.igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
    const choices = h.doc.querySelectorAll('[data-sh-event-dock="segment"] [data-choice-type="settle"]');
    assert.equal(choices.length, 3);
    choices[1].click();
    await until(() => h.doc.querySelector('[data-camp-event-outcome-modal]'));
    const resolved = (await h.igs.replayCampWithDrafts()).preview.events.byId[id];
    assert.equal(resolved.status, 'resolved');
    assert.equal(resolved.outcomeText, spawn.choices[1].outcomeText);
    assert.equal(h.previews.length, 1);
});

test('非地图、弹窗及主角忙碌时不开演', async t => {
    const h = await harness(t, { guide: true });
    await h.igs.openCampMain();
    assert.ok(h.doc.querySelector('[data-guide-action="skip"]'));
    h.previews[0].finish();
    await until(() => h.rec().phase === 'segment-ready');
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    await h.igs.openCampMain({ tab: 'survivors' });
    h.doc.querySelector('[data-guide-action="skip"]').click();
    await h.panel.refresh();
    assert.equal(h.panel.getState().activeTab, 'survivors');
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    void h.runner.start('camp-event', 'other', { playerText: '值班', turnPrompts: [] });
    await h.igs.openCampMain({ tab: 'build' });
    assert.equal(h.runner.getProtagonistLockInfo().id, 'other');
    assert.equal(h.commits.length, 0);
});

test('抽屉内不演出；丢失内存记录用原梗概重新预写，不补楼层', async t => {
    const h = await harness(t);
    await h.igs.openCampMain({ lotId: 'lot-core' });
    h.previews[0].finish();
    await until(() => h.rec()?.phase === 'segment-ready');
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    assert.equal(h.doc.querySelector(pin), null);
    h.runner.load();
    assert.equal(h.rec(), null);
    await h.panel.refresh();
    await until(() => h.previews.length === 2);
    assert.equal(h.previews[1].input, h.previews[0].input);
    assert.equal(h.turns.length, 1);
    assert.equal(h.commits.length, 0);
});

test('指纹过期丢弃，在同一梗概上重写，不提交旧正文', async t => {
    const h = await harness(t);
    await h.igs.openCampMain();
    const clear = t.mock.method(h.runner, 'clearRecord');
    h.panel.getState().lastView.preview.survivors.byId.lead.injury = 80;
    h.previews[0].finish();
    await until(() => h.previews.length === 2);
    assert.equal(clear.mock.callCount(), 1);
    assert.equal(h.commits.length, 0);
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    assert.equal(h.previews[0].input, h.previews[1].input);
});

test('scope-changed 不去掉期望值重投，释放锁并重写', async t => {
    const h = await harness(t);
    const clear = t.mock.method(h.runner, 'clearRecord');
    await h.igs.openCampMain();
    h.previews[0].finish();
    await until(() => h.commits.length === 1);
    h.commits[0].fail('scope-changed');
    await until(() => h.previews.length === 2);
    assert.equal(clear.mock.callCount(), 1);
    assert.equal(h.runner.getProtagonistLockInfo(), null);
    assert.equal(h.turns.length, 1);
    assert.equal(h.commits.length, 1);
});

test('开演提交失败释放占用，连续重绘不重试，刷新后才重试一次', async t => {
    const h = await harness(t);
    await h.igs.openCampMain();
    h.previews[0].finish();
    await until(() => h.commits.length === 1);
    h.commits[0].fail('write-failed');
    await until(() => !h.runner.getProtagonistLockInfo());
    assert.equal(h.rec().segments[0].committed, false);
    assert.equal(h.previews.length, 1);
    assert.equal(h.turns.length, 1);
    for (let i = 0; i < 3; i++) h.render();
    await delay(0);
    assert.equal(h.commits.length, 1);
    await h.panel.refresh();
    await until(() => h.commits.length === 2);
    assert.equal(h.previews.length, 1);
});

test('降级草稿保存失败清掉失败段，刷新后能重新预写', async t => {
    const h = await harness(t, { failed: true, rejectDemotion: true });
    await until(() => h.previews.length === 3 && !h.rec());
    assert.equal(h.panel.getState().lastView.preview.events.byId[id].important, true);
    await h.panel.refresh();
    await until(() => h.previews.length === 6 && !h.rec());
    assert.equal(h.commits.length, 0);
});

test('预写连续失败三次，去掉标记，按原梗概和选项显示气泡', async t => {
    const h = await harness(t, { failed: true });
    await until(() => h.previews.length === 3 && !h.rec());
    await h.igs.openCampMain();
    const ev = h.panel.getState().lastView.preview.events.byId[id];
    assert.equal(ev.important, undefined);
    assert.equal(ev.summary, spawn.summary);
    assert.deepEqual(ev.choices, spawn.choices);
    assert.ok(h.doc.querySelector(pin));
    assert.equal(h.previews.length, 3);
    assert.equal(h.commits.length, 0);
});
