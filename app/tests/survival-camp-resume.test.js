import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { WELCOME_ROOT_ID } from '../src/visual/survival/welcome-panel.js';

async function until(check) {
    for (let i = 0; i < 100 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), '等待界面状态超时');
}

function fixture(t, { failure, draftsStore, autoEnterSurvivalUi = true } = {}) {
    const dom = new JSDOM('<body><div id="chat"></div></body>', { url: 'http://localhost/' });
    const win = dom.window;
    const eventSource = new EventEmitter();
    const context = { chatId: 'camp', chat: [{ is_user: false, mes: '营地' }], eventSource, event_types: { CHAT_CHANGED: 'chat-changed' } };
    win.SillyTavern = { getContext: () => context };
    const start = formatTurnBlock({ batchId: 'camp_start', ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard',
        seed: 'camp_resume', protagonist: { name: '林野', occupation: '退役工兵' } }] });
    assert.equal(start.ok, true);
    const snapshot = { ok: true, sessionId: 'camp', branchId: 'main', revision: 1, headTurnId: 't1', status: 'published',
        turns: [{ turnId: 't1', ordinal: 1, input: start.block, body: '火塘仍然亮着。' }] };
    const source = { current: failure || snapshot };
    const logicalSource = { getCached: () => source.current, read: async () => source.current,
        subscribe(fn) {
            eventSource.on('snapshot', fn);
            return () => eventSource.off('snapshot', fn);
        } };
    const igs = bootstrapIGS({ global: win, logicalSource, draftsStore, autoEnterSurvivalUi,
        survivalConfig: validateSurvivalConfig(buildSampleSurvivalConfig()).value,
        indexedDB: null, startupDelayMs: 60000 });
    t.after(async () => { await igs.shutdown(); win.close(); });
    return { igs, doc: win.document, snapshot, source, eventSource,
        campOpen: () => docOpen(win.document, CAMP_PANEL_ROOT_ID) };
}

const docOpen = (doc, id) => doc.getElementById(id)?.dataset.open === '1';

test('已建营且酒馆没有内嵌楼层：退出据点后仍可回营', async (t) => {
    const { igs, doc, campOpen } = fixture(t, { autoEnterSurvivalUi: false });
    const view = await igs.openCampMain();
    assert.equal(view.campUnlocked, true);
    assert.equal(doc.getElementById(CAMP_PANEL_ROOT_ID).dataset.open, '1');
    igs.campPanel.close();
    assert.equal(doc.getElementById(CAMP_PANEL_ROOT_ID).dataset.open, '0');
    assert.equal(doc.querySelector('#igs-overlay.open, #igs-overlay.igs-mode-embedded'), null);
    const launcher = doc.getElementById(CAMP_LAUNCHER_ID);
    assert.ok(launcher, '退出后酒馆应保留回营入口');
    assert.notEqual(launcher.style.display, 'none');
    launcher.click();
    await until(campOpen);
    assert.equal(igs.campPanel.getState().primaryMode, true);
});

test('刷新和切回同一聊天均自动回营，切到空聊天不沿用旧入口', async (t) => {
    const { igs, doc, source, snapshot, eventSource, campOpen } = fixture(t);
    const saved = structuredClone(snapshot);
    await until(campOpen);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    igs.campPanel.close();
    source.current = { ...snapshot, sessionId: 'empty', headTurnId: null, turns: [] };
    eventSource.emit('chat-changed');
    assert.equal(doc.getElementById(CAMP_LAUNCHER_ID).style.display, 'none');
    await until(() => doc.querySelector('[data-welcome-start]'));
    assert.equal(campOpen(), false);
    source.current = snapshot;
    eventSource.emit('chat-changed');
    await until(campOpen);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    assert.equal(doc.querySelectorAll(`#${CAMP_LAUNCHER_ID}`).length, 1);
    assert.deepEqual(snapshot, saved);
});

test('欢迎页已建营只提供继续，未读到回放前不能开新档', async (t) => {
    const { igs, doc, campOpen } = fixture(t, { autoEnterSurvivalUi: false });
    assert.deepEqual(igs.openWelcome(), { ok: true });
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    await until(() => doc.querySelector('[data-welcome-continue]'));
    const button = doc.querySelector('[data-welcome-continue]');
    assert.equal(button.textContent, '继续');
    button.click();
    await until(campOpen);
    assert.equal(docOpen(doc, 'igs-survival-welcome'), false);
});

test('零层读取失败提示原因；重试前后都不走新档', async (t) => {
    const { doc, snapshot, source, campOpen } = fixture(t, { failure: { ok: false, reason: 'storage-read-failed' } });
    await until(() => doc.querySelector('[data-welcome-retry]'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /storage-read-failed/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    source.current = snapshot;
    doc.querySelector('[data-welcome-retry]').click();
    await until(campOpen);
    assert.equal(docOpen(doc, 'igs-survival-welcome'), false);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
});

test('零层为空仍从草稿恢复；草稿读取失败不能被当成空档', async (t) => {
    const store = createDraftsStore({ indexedDB: null });
    const scope = { sessionId: 'camp', branchId: 'main', headTurnId: null };
    await store.enqueueOp(scope, { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard',
        seed: 'draft_camp', protagonist: { name: '林野', occupation: '退役工兵' } });
    const saved = await store.load(scope);
    let failed = true;
    const draftsStore = { ...store, load: async key => failed ? { ok: false, reason: 'draft-read-failed' } : store.load(key) };
    const { igs, doc, campOpen } = fixture(t, { draftsStore, failure: { ...scope, status: 'published', ok: true, turns: [] } });
    await until(() => doc.querySelector('[data-welcome-retry]'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /draft-read-failed/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    const view = await igs.replayCampWithDrafts();
    assert.equal(view.ok, true);
    assert.equal(view.campUnlocked, false);
    assert.deepEqual(view.pendingReadError, { reason: 'draft-read-failed', count: 1 });
    igs.openWelcome();
    assert.ok(doc.querySelector('[data-welcome-retry]'), '主动进入欢迎页也应复用读取错误');
    failed = false;
    doc.querySelector('[data-welcome-retry]').click();
    await until(campOpen);
    const { draft } = await store.load(scope);
    assert.deepEqual(draft.items.slice(0, 1), saved.draft.items);
    assert.deepEqual(draft.items.slice(1).map(item => item.op), [{ v: 1, op: 'clock-mode', mode: 'minute' }]);
});

test('已建营时单条草稿损坏不锁档，其他草稿仍参与回放，继续可回营', async t => {
    const store = createDraftsStore({ indexedDB: null });
    const scope = { sessionId: 'camp', branchId: 'main', headTurnId: 't1' };
    const op = { v: 1, op: 'clock', advance: 1 };
    assert.equal((await store.enqueueOp(scope, op)).ok, true);
    const draftsStore = {
        ...store,
        listScopes: async () => ['camp|main|root', ...await store.listScopes()],
        load: async key => key.headTurnId ? store.load(key) : { ok: false, reason: 'draft-read-failed' },
    };
    const { igs, doc, campOpen } = fixture(t, { draftsStore });
    await until(campOpen);
    const view = await igs.replayCampWithDrafts();
    assert.equal(view.ok, true);
    assert.equal(view.campUnlocked, true);
    assert.deepEqual(view.pendingReadError, { reason: 'draft-read-failed', count: 1 });
    assert.deepEqual(view.pendingOps, [op]);
    assert.equal(view.pendingAccepted.length, 1);
    igs.campPanel.close();
    igs.openWelcome();
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    doc.querySelector('[data-welcome-continue]').click();
    await until(campOpen);
});

test('草稿枚举异常保留普通调用方的空数组，入口必须重试成功才允许判定为空档', async t => {
    let failed = true;
    const draftsStore = createDraftsStore({ backend: {
        async keys() {
            if (failed) throw new Error('indexeddb-tx-aborted');
            return [];
        },
    } });
    assert.deepEqual(await draftsStore.listScopes(), []);
    const empty = { sessionId: 'camp', branchId: 'main', headTurnId: null, ok: true, status: 'published', turns: [] };
    const { igs, doc } = fixture(t, { draftsStore, failure: empty });
    await until(() => doc.querySelector('[data-welcome-retry]'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /draft-list-failed/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    const view = await igs.replayCampWithDrafts();
    assert.equal(view.ok, true);
    assert.deepEqual(view.pendingReadError, { reason: 'draft-list-failed', count: 1 });
    doc.querySelector('[data-welcome-retry]').click();
    await until(() => doc.querySelector('[data-welcome-retry]:enabled'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /draft-list-failed/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    failed = false;
    doc.querySelector('[data-welcome-retry]').click();
    await until(() => doc.querySelector('[data-welcome-start]'));
    assert.equal(doc.querySelector('[data-welcome-error]').hidden, true);
    assert.equal((await igs.replayCampWithDrafts()).pendingReadError, undefined);
});

test('关闭全屏阅读器回到欢迎页，点继续回营，不在 0 楼续播', async (t) => {
    const { doc, igs, campOpen } = fixture(t);
    await until(campOpen);
    igs.campPanel.close();
    assert.equal(docOpen(doc, WELCOME_ROOT_ID), false, '内部关闭不弹欢迎页');
    doc.querySelector('#chat').innerHTML = '<div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">开场</div></div></div>';
    const opened = await igs.openViewerFromMessage(1, 'web', { skipTitle: true });
    assert.equal(opened.ok, true);
    assert.ok(igs.getState().igsUi.activeReader);
    const close = doc.querySelector('#igs-overlay [data-act="close"]');
    assert.ok(close, '阅读器应有真实退出按钮');
    close.click();
    await until(() => docOpen(doc, WELCOME_ROOT_ID));
    assert.equal(igs.getState().igsUi.activeReader, null);
    assert.equal(doc.querySelector('#chat [data-igs-embedded-host]'), null);
    const button = doc.querySelector('[data-welcome-continue]');
    assert.equal(button.textContent.trim(), '继续');
    button.click();
    await until(campOpen);
    await until(() => !docOpen(doc, WELCOME_ROOT_ID));
});

test('据点返回酒馆及遮罩关闭都显示欢迎页，内部关闭不触发', async t => {
    const { doc, igs, campOpen } = fixture(t);
    await until(campOpen);
    const root = doc.getElementById(CAMP_PANEL_ROOT_ID);
    const exit = [...root.querySelectorAll('[data-camp-action="close"]')].find(b => b.textContent.trim() === '返回酒馆');
    assert.ok(exit);
    exit.click();
    assert.equal(campOpen(), false);
    assert.equal(docOpen(doc, WELCOME_ROOT_ID), true);
    doc.querySelector('[data-welcome-continue]').click();
    await until(() => campOpen() && !docOpen(doc, WELCOME_ROOT_ID));
    root.click();
    assert.equal(docOpen(doc, WELCOME_ROOT_ID), true);
    doc.querySelector('[data-welcome-close]').click();
    assert.equal(docOpen(doc, WELCOME_ROOT_ID), false);
    assert.equal(igs.getState().igsUi.activeReader, null);
});

const newChat = { ok: true, sessionId: 'new', branchId: 'main', headTurnId: null, status: 'published', turns: [] };

function assertNewGame(doc) {
    assert.equal(doc.querySelector('.igs-wlc-start-btn').textContent, '开始求生');
    assert.equal(doc.querySelector('.igs-wlc-difficulties').hidden, false);
    assert.equal(doc.querySelector('[data-welcome-error]').hidden, true);
}

test('欢迎入口：首次读取确认零回合且没有草稿，显示开始求生和难度', async t => {
    const { igs, doc } = fixture(t, { failure: newChat });
    const view = await igs.replayCampWithDrafts();
    assert.equal(view.ok, true);
    assert.equal(view.pendingReadError, undefined);
    igs.openWelcome();
    assertNewGame(doc);
});

test('欢迎入口：零层先切到新会话、CHAT_CHANGED 尚未到达，不复用前一会话读取失败', async t => {
    const { igs, doc, source } = fixture(t, { failure: { ok: false, reason: 'storage-read-failed' } });
    assert.equal((await igs.replayCampWithDrafts()).reason, 'storage-read-failed');
    source.current = newChat;
    igs.openWelcome();
    assert.equal(doc.querySelector('[data-welcome-retry]'), null);
    await until(() => doc.querySelector('[data-welcome-start]'));
    assertNewGame(doc);
});

test('欢迎入口：新聊天零层尚在自动初始化，快照就绪前不允许开局，就绪后自动更新', async t => {
    const { igs, doc, source, eventSource } = fixture(t, { failure: { ok: false, reason: 'mode-disabled', modeDisabled: true } });
    assert.equal((await igs.replayCampWithDrafts()).reason, 'mode-disabled');
    igs.openWelcome();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(doc.querySelector('[data-welcome-loading]:disabled'));
    source.current = newChat;
    eventSource.emit('snapshot', { kind: 'changed', ...newChat });
    await new Promise(resolve => setImmediate(resolve));
    assertNewGame(doc);
});

test('欢迎入口：初始探测结束仍未就绪，保留重试和原因', async t => {
    const { igs, doc } = fixture(t, { failure: { ok: false, reason: 'loading', state: 'waiting' }, autoEnterSurvivalUi: false });
    const win = doc.defaultView;
    const schedule = win.setTimeout.bind(win);
    t.mock.method(win, 'setTimeout', (fn, ms, ...args) => schedule(fn, ms === 400 || ms === 900 ? 0 : ms, ...args));
    igs.openWelcome();
    await until(() => doc.querySelector('[data-welcome-retry]'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /loading/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
});

test('欢迎入口：收到零回合快照仍须核对草稿，读失败时提示原因', async t => {
    const { igs, doc, source, eventSource } = fixture(t, {
        failure: { ok: false, reason: 'not-ready', state: 'waiting' },
        draftsStore: { ...createDraftsStore({ indexedDB: null }), async listScopes() { throw Error('offline'); } },
    });
    igs.openWelcome();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(doc.querySelector('[data-welcome-loading]:disabled'));
    source.current = newChat;
    eventSource.emit('snapshot', { kind: 'changed', ...newChat });
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(doc.querySelector('[data-welcome-retry]'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /draft-list-failed/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
});

test('欢迎入口：零层就绪后仍读取失败，不允许使用上次成功的空快照开局', async t => {
    const { igs, doc } = fixture(t, { failure: newChat });
    await until(() => doc.querySelector('[data-welcome-start]'));
    igs.logicalSource.read = async () => ({ ok: false, reason: 'storage-read-failed' });
    assert.equal((await igs.replayCampWithDrafts({ force: true })).reason, 'storage-read-failed');
    igs.openWelcome();
    await until(() => doc.querySelector('[data-welcome-retry]'));
    assert.match(doc.querySelector('[data-welcome-error]').textContent, /storage-read-failed/);
    assert.equal(doc.querySelector('[data-welcome-start]'), null);
    assert.equal(doc.querySelector('.igs-wlc-difficulties').hidden, true);
});
