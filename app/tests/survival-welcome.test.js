import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createSurvivalWelcomePanel, WELCOME_ROOT_ID, WELCOME_STYLE_ID } from '../src/visual/survival/welcome-panel.js';
import {
    ACU_SETTINGS_KEY,
    ACU_SETTINGS_NAMESPACE,
    BOUND_DB_PLUGIN_REPO_URL,
    compareSemver,
    ensureLatestDatabasePlugin,
    inspectDatabaseApiPresetStatus,
    inspectDatabasePlugin,
} from '../src/survival/db-plugin-guard.js';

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

test('db-plugin-guard: 版本不足时自动拉取仓库最新版、停用旧版并提示刷新', async () => {
    assert.equal(compareSemver('2.2.2', '2.2.2'), 0);
    assert.equal(compareSemver('2.2.1', '2.2.2'), -1);
    assert.equal(compareSemver('2.3.0', '2.2.2'), 1);

    const disabledExtensions = [];
    let savedCount = 0;
    const requests = [];
    const mockGlobal = {
        __ACU_MANIFEST_VERSION__: '2.1.0',
        AutoCardUpdaterAPI: { submitZeroLayerInput() {} },
        SillyTavern: {
            getContext: () => ({
                extensionSettings: { disabledExtensions },
                getRequestHeaders: () => ({ 'X-CSRF-Token': 'test-token' }),
                saveSettingsDebounced: () => { savedCount += 1; },
            }),
        },
        fetch: async (url, init = {}) => {
            requests.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
            if (url === '/api/extensions/discover') {
                return {
                    ok: true,
                    json: async () => [
                        { name: 'third-party/acu-star-database-legacy', type: 'local' },
                    ],
                };
            }
            if (url === '/scripts/extensions/third-party/acu-star-database-legacy/manifest.json') {
                return {
                    ok: true,
                    json: async () => ({ display_name: '龙血玄黄·数据库 2.1.0', version: '2.1.0' }),
                };
            }
            if (url === '/api/extensions/install') {
                return {
                    ok: true,
                    json: async () => ({ display_name: '龙血玄黄·数据库 2.2.2', version: '2.2.2' }),
                };
            }
            return { ok: false, status: 404, text: async () => 'not found' };
        },
    };

    const inspected = await inspectDatabasePlugin(mockGlobal);
    assert.equal(inspected.ok, false);
    assert.equal(inspected.status, 'outdated');

    const phases = [];
    const res = await ensureLatestDatabasePlugin(mockGlobal, {
        onProgress: ({ phase }) => phases.push(phase),
    });
    assert.equal(res.ok, true);
    assert.equal(res.needsReload, true);
    assert.deepEqual(disabledExtensions, ['third-party/acu-star-database-legacy']);
    assert.equal(savedCount, 1);
    const installReq = requests.find((r) => r.url === '/api/extensions/install');
    assert.equal(installReq?.body?.url, BOUND_DB_PLUGIN_REPO_URL);
    assert.ok(phases.includes('disabling-old'));
    assert.ok(phases.includes('installing'));
    assert.ok(phases.includes('needs-reload'));
});

test('欢迎界面独立游戏化：去注释文案、加载必要数据遮罩与 API 预设引导完整流转', async (t) => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    let openSettingsCalled = 0;
    let reloadCalled = 0;
    dom.window.AutoCardUpdaterAPI = {
        openSettings: async () => { openSettingsCalled += 1; return true; },
        callAI: async () => 'OK',
    };
    let resolveGuard;
    const panel = createSurvivalWelcomePanel({
        global: Object.assign(dom.window, {
            fetch: async () => ({ ok: false }),
        }),
        protagonistCreator: { open() {} },
        survivalBgCache: { applyBackground: () => Promise.resolve({ ok: true }) },
        checkDatabasePlugin: () => new Promise((resolve) => { resolveGuard = resolve; }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });

    panel.open();
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    assert.ok(root);
    // 1. 确认已去除冗余注释性 UI 文案，保留动态粒子画布
    assert.equal(root.querySelector('.igs-welcome-subtitle'), null);
    assert.equal(root.querySelector('.igs-welcome-desc'), null);
    assert.equal(root.querySelector('.igs-welcome-diff-hint'), null);
    assert.ok(root.querySelector('canvas[data-wlc-particles]'));

    // 2. 启动校验期间显示遮罩与「正在加载必要数据」
    const dbMask = root.querySelector('[data-wlc-db-mask]');
    assert.equal(dbMask.dataset.visible, '1');
    assert.ok(dbMask.textContent.includes('正在加载必要数据'));

    // 3. 拉取并停用旧版完成后提示刷新页面
    resolveGuard({
        ok: true,
        needsReload: true,
        installedVersion: '2.2.2',
        disabledOldNames: ['龙血玄黄·数据库 2.1.0'],
    });
    await flush();
    assert.equal(dbMask.dataset.visible, '1');
    assert.ok(dbMask.textContent.includes('请刷新页面生效'));
    assert.ok(dbMask.querySelector('[data-welcome-reload]'));

    // 4. 恢复正常态后打开 API 预设引导并测试连通与跳转设置
    panel.setUiStateForPreview({ dbMaskMode: 'idle' });
    root.querySelector('[data-welcome-open-guide]').click();
    const apiMask = root.querySelector('[data-wlc-api-mask]');
    assert.equal(apiMask.dataset.visible, '1');
    assert.ok(apiMask.textContent.includes('数据库 API 预设'));
    apiMask.querySelector('[data-welcome-open-acu-api]').click();
    await flush();
    assert.equal(openSettingsCalled, 1);
    assert.equal(root.dataset.acuConfiguring, '1');
    apiMask.querySelector('[data-welcome-probe-api]').click();
    await flush();
    assert.equal(panel.getState().apiConfirmed, true);
    assert.ok(apiMask.textContent.includes('连通正常'));
    assert.equal(reloadCalled, 0);
});

test('数据库已有当前可用 API 预设时不弹配置窗口；未配置时自动弹出引导', async (t) => {
    // 场景 A：数据库已有配置的当前预设（custom url+model 或 defaultApiPresetName）-> 不弹窗，直接开始
    const domConfigured = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    domConfigured.window.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-1',
            extensionSettings: {
                __userscripts: {
                    [ACU_SETTINGS_NAMESPACE]: {
                        [ACU_SETTINGS_KEY]: JSON.stringify({
                            defaultApiPresetName: '深空填表',
                            apiPresets: [
                                {
                                    name: '深空填表',
                                    apiMode: 'custom',
                                    apiConfig: { useMainApi: false, url: 'https://api.example.com/v1', model: 'gemini-flash' },
                                },
                            ],
                        }),
                    },
                },
            },
        }),
    };
    const statusA = inspectDatabaseApiPresetStatus(domConfigured.window);
    assert.equal(statusA.known, true);
    assert.equal(statusA.configured, true);
    assert.equal(statusA.presetName, '深空填表');

    const startCallsA = [];
    const panelA = createSurvivalWelcomePanel({
        global: domConfigured.window,
        protagonistCreator: { open: (opts) => startCallsA.push(opts) },
        survivalBgCache: { applyBackground: () => Promise.resolve({ ok: true }) },
        skipAutoDbCheck: true,
    });
    t.after(() => { panelA.destroy(); domConfigured.window.close(); });
    panelA.open();
    const rootA = domConfigured.window.document.getElementById(WELCOME_ROOT_ID);
    assert.equal(rootA.querySelector('[data-wlc-api-mask]').dataset.visible, '0', '已有预设时不自动弹出配置窗口');
    assert.equal(rootA.querySelector('[data-wlc-api-tag]').textContent, '深空填表');
    rootA.querySelector('[data-welcome-start]').click();
    assert.equal(rootA.querySelector('[data-wlc-api-mask]').dataset.visible, '0', '点击开始求生也不弹窗');
    assert.equal(startCallsA.length, 1);

    // 场景 B：数据库存在设置但当前未配置任何可用 API 预设 -> 自动弹出配置引导
    const domUnconfigured = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    domUnconfigured.window.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-2',
            extensionSettings: {
                __userscripts: {
                    [ACU_SETTINGS_NAMESPACE]: {
                        [ACU_SETTINGS_KEY]: JSON.stringify({
                            apiMode: 'custom',
                            apiConfig: { useMainApi: false, url: '', model: '' },
                            apiPresets: [],
                        }),
                    },
                },
            },
        }),
    };
    const statusB = inspectDatabaseApiPresetStatus(domUnconfigured.window);
    assert.equal(statusB.known, true);
    assert.equal(statusB.configured, false);

    const panelB = createSurvivalWelcomePanel({
        global: domUnconfigured.window,
        protagonistCreator: { open: () => {} },
        survivalBgCache: { applyBackground: () => Promise.resolve({ ok: true }) },
        skipAutoDbCheck: true,
    });
    t.after(() => { panelB.destroy(); domUnconfigured.window.close(); });
    panelB.open();
    const rootB = domUnconfigured.window.document.getElementById(WELCOME_ROOT_ID);
    assert.equal(rootB.querySelector('[data-wlc-api-mask]').dataset.visible, '1', '未配置当前预设时自动弹出配置引导窗口');
});

test('db-plugin-guard: 首选大陆镜像失败时自动切换备用镜像重试成功', async () => {
    const triedUrls = [];
    const mockGlobal = {
        SillyTavern: {
            getContext: () => ({
                extensionSettings: { disabledExtensions: [] },
                getRequestHeaders: () => ({}),
            }),
        },
        saveSettings: async () => {},
        fetch: async (url, init) => {
            if (url === '/api/extensions/discover') {
                return { ok: true, status: 200, json: async () => [] };
            }
            if (url === '/api/extensions/install') {
                const body = JSON.parse(init?.body || '{}');
                triedUrls.push(body.url);
                if (triedUrls.length === 1) {
                    return { ok: false, status: 502, text: async () => 'mirror 1 down' };
                }
                return { ok: true, status: 200, json: async () => ({ version: '2.2.2' }) };
            }
            return { ok: false, status: 404, text: async () => 'not found' };
        },
    };
    const res = await ensureLatestDatabasePlugin(mockGlobal);
    assert.equal(res.ok, true);
    assert.equal(res.needsReload, true);
    assert.equal(triedUrls.length, 2, '首选镜像 502 后应自动切换第二个镜像重试');
    assert.notEqual(triedUrls[0], triedUrls[1]);
    assert.ok(triedUrls[0].startsWith('https://ghproxy.vip/'));
    assert.ok(triedUrls[1].startsWith('https://gh.dpik.top/'));
});

test('开局核心素材预载期间锁定「开始求生」并推进进度条，就绪后自动解锁', async (t) => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    const startedCalls = [];
    let progressCb = null;
    let finishPreload = null;
    const panel = createSurvivalWelcomePanel({
        global: dom.window,
        protagonistCreator: { open: (opts) => startedCalls.push(opts) },
        survivalBgCache: { applyBackground: () => Promise.resolve({ ok: true }) },
        skipAutoDbCheck: true,
        preloadAssets: ({ onProgress }) => new Promise((resolve) => {
            progressCb = onProgress;
            finishPreload = resolve;
        }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });

    panel.open();
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    const startBtn = root.querySelector('[data-welcome-start]');
    const box = root.querySelector('[data-wlc-preload-box]');

    assert.equal(box.dataset.state, 'loading');
    assert.equal(startBtn.disabled, true, '素材未就绪前应禁用开始求生');
    assert.equal(startBtn.dataset.preloadLocked, '1');
    startBtn.click();
    assert.equal(startedCalls.length, 0, '预载期间点击开始求生不得进入捏人');

    progressCb({ state: 'loading', label: '正在预载角色立绘部件', done: 15, total: 30, pct: 50 });
    assert.equal(root.querySelector('[data-wlc-preload-stat]').textContent, '15/30 · 50%');
    assert.equal(root.querySelector('[data-wlc-preload-fill]').style.width, '50%');

    finishPreload({ ok: true, state: 'ready', total: 30, loaded: 30, failed: 0 });
    await flush();

    assert.equal(box.dataset.state, 'ready');
    assert.equal(startBtn.disabled, false, '核心素材就绪后应自动解锁开始求生');
    assert.equal(root.querySelector('[data-wlc-preload-fill]').style.width, '100%');
    startBtn.click();
    assert.equal(startedCalls.length, 1);
});
