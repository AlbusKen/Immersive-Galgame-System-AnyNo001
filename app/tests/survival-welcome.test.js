import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { WELCOME_ROOT_ID, WELCOME_STYLE_ID } from '../src/visual/survival/welcome-panel.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function fixture(t, { started = false, pendingStart = false } = {}) {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="chat"></div></body></html>', {
        url: 'http://localhost/',
    });
    const eventSource = new EventEmitter();
    const context = { chatId: 'welcome-chat', chat: [{ is_user: false, mes: '<start>欢迎</start>' }],
        eventSource, event_types: { CHAT_CHANGED: 'chat-changed' } };
    dom.window.SillyTavern = { getContext: () => context };
    const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
    const turns = started ? [{
        turnId: 't1', ordinal: 1, parentTurnId: null, body: '踏上荒原。',
        input: formatTurnBlock({ batchId: 'start-welcome', ops: [{ v: 1, op: 'start',
            scenario: 'open_wasteland', difficulty: 'standard', seed: 'welcome', prologue: true,
            protagonist: { name: '林野', occupation: '荒原斥候' } }] }).block,
    }] : [];
    const snapshot = { ok: true, status: 'published', sessionId: 'welcome-session', branchId: 'main',
        headTurnId: started ? 't1' : null, turns };
    let subscriber;
    const logicalSource = {
        getCached: () => snapshot,
        read: async () => snapshot,
        subscribe: (fn) => { subscriber = fn; return () => { subscriber = null; }; },
        destroy() {},
    };
    const calls = [];
    const backgrounds = [];
    const draftsStore = createDraftsStore({ indexedDB: null });
    if (pendingStart) {
        await draftsStore.enqueueOp({ sessionId: snapshot.sessionId, branchId: snapshot.branchId, headTurnId: null }, {
            v: 1, op: 'start', scenario: 'open_wasteland', difficulty: 'standard', seed: 'pending-welcome',
            prologue: true, protagonist: { name: '林野', occupation: '荒原斥候' },
        });
    }
    const igs = bootstrapSurvivalIGS({
        global: dom.window, logicalSource, draftsStore, survivalConfig: config, indexedDB: null,
        autoAttachMagicWand: false, autoAttachCampLauncher: false, autoAttachExplorationPill: false,
        autoPrefetchSurvivalBg: false, startupDelayMs: 60000,
        protagonistCreator: { open: (opts) => { calls.push(opts); return { ok: true }; }, destroy() {} },
        survivalBgCache: { applyBackground: (el, url) => { backgrounds.push({ el, url }); return Promise.resolve({ ok: true }); }, destroy() {} },
        igsUi: { closeReader() {}, getState: () => ({}), destroy() {} },
    });
    t.after(async () => { await igs.shutdown(); dom.window.close(); });
    await flush();
    return { igs, dom, calls, backgrounds, eventSource,
        publish() { subscriber?.({ snapshot }); } };
}

test('新存档首次 replay 后自动挂到父文档，全屏且默认标准难度', async (t) => {
    const { dom, backgrounds, publish } = await fixture(t);
    const doc = dom.window.document;
    const root = doc.getElementById(WELCOME_ROOT_ID);
    assert.ok(root);
    assert.equal(root.parentElement, doc.documentElement);
    assert.equal(root.dataset.open, '1');
    assert.equal(root.querySelector('[data-difficulty="standard"]').getAttribute('aria-pressed'), 'true');
    const css = doc.getElementById(WELCOME_STYLE_ID).textContent;
    assert.match(css, /position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh/);
    assert.match(css, /background-size: cover/);
    assert.match(backgrounds[0].url, /bg-cold-night-shelter\.webp$/);
    assert.equal(backgrounds[0].el, root.querySelector('.igs-welcome-bg'));
    root.querySelector('[data-welcome-start]').click();
    publish();
    await flush();
    assert.equal(root.dataset.open, '0', '后续快照通知不得反复弹出欢迎层');
});

test('已开局存档不自动挂载，但 openWelcome 可主动打开', async (t) => {
    const { dom, igs } = await fixture(t, { started: true });
    assert.equal(dom.window.document.getElementById(WELCOME_ROOT_ID), null);
    assert.deepEqual(igs.openWelcome(), { ok: true });
    assert.equal(dom.window.document.getElementById(WELCOME_ROOT_ID).dataset.open, '1');
});

test('待提交 start 草稿已进入 preview.started，即使尚无已发布回合也不弹出', async (t) => {
    const { dom, igs } = await fixture(t, { pendingStart: true });
    assert.equal((await igs.replayCampWithDrafts()).preview.started, true);
    assert.equal(dom.window.document.getElementById(WELCOME_ROOT_ID), null);
});

test('开始求生关闭欢迎层并将玩家选择的难度交给现有 creator', async (t) => {
    const { dom, calls, igs } = await fixture(t);
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    for (const difficulty of ['relaxed', 'standard', 'hard']) {
        igs.openWelcome();
        root.querySelector(`[data-difficulty="${difficulty}"]`).click();
        root.querySelector('[data-welcome-start]').click();
        assert.deepEqual(calls.at(-1), { scenario: 'open_wasteland', difficulty });
        assert.equal(root.dataset.open, '0');
        assert.equal(root.hasAttribute('inert'), true);
    }
});

test('destroy 清理 DOM、样式及旧节点监听，不可重新挂载', async (t) => {
    const { dom, igs, calls } = await fixture(t);
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    assert.equal(dom.window.document.documentElement.classList.contains('igs-survival-active'), true);
    igs.destroy();
    assert.equal(dom.window.document.documentElement.classList.contains('igs-survival-active'), false);
    assert.equal(dom.window.document.getElementById(WELCOME_ROOT_ID), null);
    assert.equal(dom.window.document.getElementById(WELCOME_STYLE_ID), null);
    root.querySelector('[data-welcome-start]').click();
    assert.equal(calls.length, 0);
    assert.deepEqual(igs.openWelcome(), { ok: false, reason: 'destroyed' });
});

test('聊天切换同步移除旧欢迎层与监听，新聊天 replay 后独立挂载', async (t) => {
    const { dom, igs, eventSource, calls } = await fixture(t);
    const oldRoot = dom.window.document.getElementById(WELCOME_ROOT_ID);
    eventSource.emit('chat-changed');
    assert.equal(dom.window.document.getElementById(WELCOME_ROOT_ID), null);
    oldRoot.querySelector('[data-welcome-start]').click();
    assert.equal(calls.length, 0);
    await flush();
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    assert.ok(root);
    assert.notEqual(root, oldRoot);
    await igs.shutdown();
    assert.equal(eventSource.listenerCount('chat-changed'), 0);
});
