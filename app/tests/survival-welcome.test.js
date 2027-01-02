import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
    BOUND_DB_SCRIPT_ID,
    compareSemver,
    ensureLatestDatabasePlugin,
    inspectDatabaseApiPresetStatus,
    inspectDatabasePlugin,
    parseSemver,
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
    const snapshot = { ok: true, revision: 1, status: 'published', sessionId: 'welcome-session', branchId: 'main',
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
    assert.equal(root.querySelector('h1').textContent, '灰烬纪元');
    assert.match(root.querySelector('.igs-wlc-brand').textContent, /ASHEN ERA \/\/ YEAR 03/);
    assert.equal(root.querySelector('.igs-wlc-reel, [data-wlc-slide-idx], .igs-wlc-diff-mult, .igs-wlc-status-dot'), null);
    assert.equal(root.querySelectorAll('[data-wlc-bg-slot]').length, 2);
    const menu = root.querySelector('.igs-wlc-menu');
    assert.deepEqual([...menu.querySelectorAll('button:not([hidden])')].map((btn) => btn.textContent.trim()),
        ['开始求生', '难度 · 标准求生', 'API配置 · 未配置', '返回酒馆']);
    assert.equal(menu.querySelector('[data-wlc-diff-desc]').textContent, '产出 1.0× · 消耗 1.0× · 威胁 1.0×');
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

test('序章未建营的缓存存档显示继续，点击进入最新剧情而非捏脸', async t => {
    const { dom, igs, calls } = await fixture(t, { started: true });
    const open = t.mock.method(igs, 'openLatestAvailable', async () => ({ ok: true }));
    await igs.openWelcome();
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    const button = root.querySelector('.igs-wlc-start-btn');
    assert.equal(button.textContent.trim(), '继续');
    button.click();
    await flush();
    assert.deepEqual(open.mock.calls.map(c => c.arguments), [['web', { skipTitle: true }]]);
    assert.equal(root.dataset.open, '0');
    assert.equal(calls.length, 0);
});

test('待提交 start 草稿已进入 preview.started，即使尚无已发布回合也不弹出', async (t) => {
    const { dom, igs } = await fixture(t, { pendingStart: true });
    assert.equal((await igs.replayCampWithDrafts()).preview.started, true);
    assert.equal(dom.window.document.getElementById(WELCOME_ROOT_ID), null);
});

test('开始求生关闭欢迎层并将玩家选择的难度交给现有 creator', async (t) => {
    const { dom, calls, igs } = await fixture(t);
    const root = dom.window.document.getElementById(WELCOME_ROOT_ID);
    assert.equal(dom.window.document.activeElement.matches('[data-difficulty]'), false);
    for (const [difficulty, label, tip] of [
        ['hard', '焦土硬核', '产出 0.9× · 消耗 1.15× · 威胁 1.2×'],
        ['relaxed', '休整模式', '产出 1.2× · 消耗 0.85× · 威胁 0.8×'],
        ['standard', '标准求生', '产出 1.0× · 消耗 1.0× · 威胁 1.0×'],
    ]) {
        igs.openWelcome();
        const detail = difficulty === 'relaxed' ? 0 : 1;
        root.querySelector('[data-difficulty]:not([hidden])').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, detail }));
        const visible = root.querySelectorAll('[data-difficulty]:not([hidden])');
        assert.equal(visible.length, 1);
        assert.equal(dom.window.document.activeElement === visible[0], detail === 0, '只有键盘触发切换时才把焦点交给新按钮');
        assert.equal(visible[0].dataset.difficulty, difficulty);
        assert.equal(visible[0].textContent, `难度 · ${label}`);
        assert.equal(root.querySelector('[data-wlc-diff-desc]').textContent, tip);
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

function databaseHost(manifests, { disabled = [], bound = true, globalScript = false, capable = true } = {}) {
    const trees = {
        character: bound ? [{ type: 'script', id: BOUND_DB_SCRIPT_ID, enabled: false }] : [],
        global: globalScript ? [{ type: 'script', id: 'user-db', name: '龙血玄黄·数据库 3.0', enabled: true }] : [],
        preset: [],
    };
    const writes = [];
    const host = {
        AutoCardUpdaterAPI: capable ? {
            submitZeroLayerInput() {}, submitZeroLayerConcurrent() {}, registerZeroLayerPromptInputTransform() {},
            recallZeroLayerChronicles() {}, appendZeroLayerChronicle() {},
        } : { submitZeroLayerInput() {} },
        extension_settings: { disabledExtensions: disabled },
        saveSettings() { writes.push('settings'); },
        TavernHelper: {
            getScriptTrees: ({ type }) => trees[type],
            updateScriptTreesWith(fn, { type }) { writes.push(type); trees[type] = fn(trees[type]); },
        },
        fetch: async (url, init) => {
            if (init?.method === 'POST') writes.push(url);
            if (url === '/api/extensions/discover') return Response.json(Object.keys(manifests).map(name => ({ name })));
            const name = url.slice('/scripts/extensions/'.length, -'/manifest.json'.length);
            return Response.json(manifests[name] || {});
        },
    };
    return { host, trees, writes, disabled };
}

test('db-plugin-guard: 两段版本补零，保留三段版本', () => {
    for (const text of ['3.0', 'v3.0', '龙血玄黄·数据库 3.0']) assert.deepEqual(parseSemver(text), [3, 0, 0]);
    assert.deepEqual(parseSemver('3.1.0'), [3, 1, 0]);
    assert.ok(compareSemver('3.0', '2.2.2') > 0);
});

test('db-plugin-guard: 禁用目录不干扰可用的非绑定扩展或无版本号全局脚本', async () => {
    for (const version of ['4.0', '3.1.2', '', null]) {
        const manifests = { 'third-party/shujuku': { version: '1.9.0' } };
        if (version !== null) manifests['third-party/custom'] = { display_name: `龙血玄黄·数据库 ${version || '4.0'}`, version };
        const { host, writes, disabled, trees } = databaseHost(manifests, {
            disabled: ['third-party/shujuku'], globalScript: version === null,
        });
        const info = await inspectDatabasePlugin(host);
        assert.equal(info.status, 'ok');
        assert.equal(info.ok, true);
        assert.equal(info.detectedVersion, version === null ? '' : version || '4.0.0');
        const res = await ensureLatestDatabasePlugin(host);
        assert.equal(res.ok, true);
        assert.equal(res.needsReload, false);
        assert.deepEqual(res.actions, []);
        assert.deepEqual(writes, []);
        assert.deepEqual(disabled, ['third-party/shujuku']);
        assert.equal(trees.character[0].enabled, false);
        if (version === null) assert.equal(trees.global[0].enabled, true);
    }
});

test('db-plugin-guard: 有无绑定脚本均只清理重复扩展，版本相同才优先绑定目录', async () => {
    for (const bound of [true, false]) {
        for (const version of ['1.9.0', '4.0.0']) {
            const { host, writes, disabled } = databaseHost({
                'third-party/custom': { display_name: '龙血玄黄·数据库 4.0' },
                'third-party/shujuku': { version },
            }, { bound });
            const res = await ensureLatestDatabasePlugin(host);
            assert.equal(res.info.status, 'conflict');
            assert.equal(res.needsReload, true);
            assert.deepEqual(disabled, [version === '1.9.0' ? 'third-party/shujuku' : 'third-party/custom']);
            assert.deepEqual(writes, ['settings']);
            assert.equal(res.actions.length, 1);
        }
    }
});

test('db-plugin-guard: 缺少零层支持的高版本与真正旧版分别提示', async () => {
    for (const version of ['1.9.0', '4.0']) {
        const display_name = `龙血玄黄·数据库 ${version}`;
        const { host, disabled, trees } = databaseHost({ 'third-party/custom': { display_name, version } }, { capable: false });
        const res = await ensureLatestDatabasePlugin(host);
        assert.equal(res.ok, true);
        assert.equal(res.needsReload, true);
        assert.deepEqual(disabled, ['third-party/custom']);
        assert.equal(trees.character[0].enabled, true);
        assert.deepEqual(res.disabledOldNames, version === '1.9.0' ? [display_name] : []);
        assert.deepEqual(res.disabledIncompatibleNames, version === '4.0' ? [display_name] : []);
    }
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
    assert.equal(rootA.querySelector('[data-welcome-open-guide]').textContent, 'API配置 · 已就绪');
    assert.equal(rootA.querySelector('[data-wlc-api-tag]').title, '深空填表');
    assert.equal(rootA.querySelector('[data-wlc-api-dot]').dataset.ready, '1');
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
    assert.equal(rootB.querySelector('[data-welcome-open-guide]').textContent, 'API配置 · 未配置');
    assert.equal(rootB.querySelector('[data-wlc-api-tag]').dataset.ready, '0');
    assert.equal(rootB.querySelector('[data-wlc-api-mask]').dataset.visible, '1', '未配置当前预设时自动弹出配置引导窗口');

    // 场景 C：真实 shujuku v2.2.2 隔离槽存储键（shujuku_v120_globalMeta_v1 + shujuku_v120_profile_v1____default____settings）
    const domProfileStore = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    domProfileStore.window.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-3',
            extensionSettings: {
                __userscripts: {
                    [ACU_SETTINGS_NAMESPACE]: {
                        shujuku_v120_globalMeta_v1: JSON.stringify({ version: 1, activeIsolationCode: '' }),
                        shujuku_v120_profile_v1____default____settings: JSON.stringify({
                            apiMode: 'custom',
                            defaultApiPresetName: '小锅饭',
                            apiConfig: { useMainApi: false, url: 'https://api.example.com/v1', model: 'gemini-flash' },
                            apiPresets: [
                                {
                                    name: '小锅饭',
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
    const statusC = inspectDatabaseApiPresetStatus(domProfileStore.window);
    assert.equal(statusC.known, true);
    assert.equal(statusC.configured, true);
    assert.equal(statusC.presetName, '小锅饭');
    domProfileStore.window.close();
});

test('db-plugin-guard: 存在角色卡绑定数据库脚本时，版本不足自动启用绑定脚本并关闭旧扩展与旧全局脚本', async () => {
    const disabledExtensions = [];
    let savedCount = 0;
    const treesByType = {
        character: [
            { type: 'script', id: 'igs-survival-loader-v1', name: 'IGS 生存版运行时（末日求生）', enabled: true },
            { type: 'script', id: BOUND_DB_SCRIPT_ID, name: '龙血玄黄·数据库（绑定最新仓库版）', enabled: false },
        ],
        global: [
            { type: 'script', id: 'old-acu-global', name: '龙血玄黄·数据库', enabled: true },
            { type: 'script', id: 'unrelated-script', name: '其他辅助脚本', enabled: true },
        ],
        preset: [],
    };
    const mockGlobal = {
        __ACU_MANIFEST_VERSION__: '2.1.0',
        AutoCardUpdaterAPI: { submitZeroLayerInput() {} },
        TavernHelper: {
            getScriptTrees: ({ type }) => structuredClone(treesByType[type] || []),
            updateScriptTreesWith: (updater, { type }) => {
                const next = updater(structuredClone(treesByType[type] || []));
                treesByType[type] = next;
                return structuredClone(next);
            },
        },
        SillyTavern: {
            getContext: () => ({
                extensionSettings: { disabledExtensions },
                saveSettingsDebounced: () => { savedCount += 1; },
            }),
        },
        fetch: async (url) => {
            if (url === '/api/extensions/discover') {
                return {
                    ok: true,
                    json: async () => [{ name: 'third-party/shujuku', type: 'local' }],
                };
            }
            if (url === '/scripts/extensions/third-party/shujuku/manifest.json') {
                return {
                    ok: true,
                    json: async () => ({ display_name: '龙血玄黄·数据库 2.1.0', version: '2.1.0' }),
                };
            }
            return { ok: false, status: 404 };
        },
    };

    const res = await ensureLatestDatabasePlugin(mockGlobal);
    assert.equal(res.ok, true);
    assert.equal(res.needsReload, true);
    assert.equal(res.mode, 'bound-script');
    assert.equal(treesByType.character.find((s) => s.id === BOUND_DB_SCRIPT_ID).enabled, true, '必须自动启用卡内绑定数据库脚本');
    assert.equal(treesByType.global.find((s) => s.id === 'old-acu-global').enabled, false, '必须停用旧版全局数据库脚本');
    assert.equal(treesByType.global.find((s) => s.id === 'unrelated-script').enabled, true, '不得误关无关脚本');
    assert.deepEqual(disabledExtensions, ['third-party/shujuku'], '必须停用版本不足的旧版酒馆扩展');
    assert.equal(savedCount, 1);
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
    assert.equal(root.querySelector('[data-wlc-preload-stat]').textContent, '50%');
    assert.equal(root.querySelector('[data-wlc-preload-stat]').title, '15/30 · 正在预载角色立绘部件');
    assert.equal(startBtn.textContent, '开始求生');
    const track = root.querySelector('.igs-wlc-preload-track');
    assert.equal(dom.window.getComputedStyle(track).height, '1px');
    assert.equal(dom.window.getComputedStyle(track).opacity, '1');
    assert.equal(root.querySelector('[data-wlc-preload-fill]').style.width, '50%');

    finishPreload({ ok: true, state: 'ready', total: 30, loaded: 30, failed: 0 });
    await flush();

    assert.equal(box.dataset.state, 'ready');
    assert.equal(dom.window.getComputedStyle(track).opacity, '0', '素材就绪后进度光丝应淡出');
    assert.equal(box.querySelector('[data-wlc-preload-label]').textContent, 'ARCHIVE // READY');
    assert.equal(root.querySelector('.igs-wlc-reel'), null, '欢迎页右下角不得显示场景轮播条');
    assert.equal(startBtn.disabled, false, '核心素材就绪后应自动解锁开始求生');
    assert.equal(root.querySelector('[data-wlc-preload-fill]').style.width, '100%');
    startBtn.click();
    assert.equal(startedCalls.length, 1);
});

test('opening-regex.html: 统一使用单层宿主风格化加载条，无后台继续按钮与未连接报错，挂载后自动移除解锁', async (t) => {
    const htmlPath = 'E:/xiangmu/奶龙王一键制卡/output/末日求生卡/frontend/opening-regex.html';
    const html = fs.readFileSync(htmlPath, 'utf8');
    const igsLoader = fs.readFileSync(new URL('../../loader/igs-survival-loader.js', import.meta.url), 'utf8');
    const dbLoader = fs.readFileSync(new URL('../../loader/shujuku-latest-loader.js', import.meta.url), 'utf8');
    assert.equal(html.includes('id="bootLoadingOverlay"'), false, '不再在 #0 内重复渲染第二层加载遮罩');
    const overlayBody = source => source.match(/function ensureHostBootOverlay\(win\) \{[\s\S]*?return api;\s*\}/)?.[0].replace(/\r\n/g, '\n');
    const shared = overlayBody(igsLoader);
    assert.match(shared, /version: 5,/);
    assert.doesNotMatch(shared, /01 运行环境|02 叙事数据库|03 核心素材/);
    for (const [name, src] of [['opening-regex.html', html], ['igs-survival-loader.js', igsLoader], ['shujuku-latest-loader.js', dbLoader]]) {
        assert.equal(overlayBody(src), shared, `${name} 应保持遮罩函数逐字一致`);
        assert.equal(src.includes('后台继续'), false, `${name} 不得显示「后台继续」按钮`);
        assert.match(src, /data-boot-close aria-label="退出遮罩，返回酒馆"/, name);
    }
    assert.ok(igsLoader.includes('enterFullscreenIgsDirect'), 'igs-survival-loader 应在进度条完成后直接进入网页全屏 IGS');

    const dom = new JSDOM(html, {
        url: 'http://localhost/',
        runScripts: 'dangerously',
        beforeParse(win) {
            win.HTMLCanvasElement.prototype.getContext = () => null;
            win.__ACU_BOUND_SHUJUKU_LOADER__ = {
                loading: true,
                progress: 64,
                stage: '正在同步数据库核心（6.1 MB）…',
            };
        },
    });
    t.after(() => dom.window.close());

    const doc = dom.window.document;
    const overlay = doc.getElementById('igs-survival-boot-overlay');
    const fill = overlay?.querySelector('[data-boot-fill]');
    const pct = overlay?.querySelector('[data-boot-pct]');
    const stage = overlay?.querySelector('[data-boot-stage]');
    const guide = doc.getElementById('zlGuide');
    const startBtn = doc.getElementById('startBtn');
    const statusMsg = doc.getElementById('statusMsg');

    assert.ok(overlay, '应统一挂载唯一一层宿主加载遮罩 #igs-survival-boot-overlay');
    assert.equal(doc.querySelectorAll('#igs-survival-boot-overlay').length, 1, '全页面只允许存在一层加载条');
    assert.equal(overlay.querySelector('[data-boot-dismiss]'), null, '加载条内不得出现「后台继续」按钮');
    assert.equal(guide.classList.contains('show'), false, '未就绪时不得显示 #0 红框报错条');
    assert.equal(startBtn.disabled, true, '数据库加载前必须锁定开始求生按钮防止过早点击报错');
    assert.equal(fill.style.width, '64%');
    assert.equal(pct.textContent, '64%');
    assert.equal(stage.textContent, '正在同步数据库核心（6.1 MB）…');

    startBtn.click();
    await flush();
    assert.equal(statusMsg.textContent, '', '加载期间误触不得产生任何启动报错');

    // 模拟数据库加载完毕并挂载 AutoCardUpdaterAPI
    dom.window.__ACU_BOUND_SHUJUKU_LOADER__ = { loading: false, progress: 100, loaded: true };
    dom.window.AutoCardUpdaterAPI = {
        zeroLayer: { getSnapshot: async () => ({ ok: true, value: { status: 'published', turns: [] } }) },
    };

    // 等待快速 250ms 轮询 + 180ms 停顿 + 360ms 淡出卸载完成
    await new Promise((r) => setTimeout(r, 950));
    assert.equal(startBtn.disabled, false, '数据库就绪后必须自动解锁开始求生按钮');
    assert.equal(doc.getElementById('igs-survival-boot-overlay'), null, '数据库就绪后唯一加载遮罩应淡出并卸载');
});

for (const action of ['click', 'Escape']) {
    test(`启动遮罩 v5：${action} 立即解锁 #0，清理键盘监听且多方通知不回弹`, async t => {
        const keys = new Set();
        const html = fs.readFileSync('E:/xiangmu/奶龙王一键制卡/output/末日求生卡/frontend/opening-regex.html', 'utf8');
        const dom = new JSDOM(html, {
            url: 'http://localhost/', runScripts: 'dangerously',
            beforeParse(win) {
                win.HTMLCanvasElement.prototype.getContext = () => null;
                for (const [method, op] of [['addEventListener', 'add'], ['removeEventListener', 'delete']]) {
                    const original = win[method];
                    win[method] = function (name, fn, options) {
                        if (name === 'keydown' && options === true) keys[op](fn);
                        return original.call(this, name, fn, options);
                    };
                }
            },
        });
        const win = dom.window;
        t.after(() => win.close());
        const doc = win.document;
        const api = win.__IGS_SURVIVAL_BOOT_UI__;
        const start = doc.querySelector('#startBtn');
        const overlay = '#igs-survival-boot-overlay, #igs-survival-boot-overlay-style';
        assert.ok(start.disabled);
        assert.equal(keys.size, 1);
        assert.equal(api.isDismissed(), false);
        if (action === 'click') doc.querySelector('[data-boot-close]').click();
        else doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: action, bubbles: true }));
        assert.equal(keys.size, 0);
        assert.equal(start.disabled, false);
        assert.equal(doc.querySelector(overlay), null);
        assert.equal(api.isDismissed(), true);
        api.acquire('db', 'db', 22);
        api.update('igs', { progress: 85 });
        api.fail('db', 'late');
        api.finish('igs');
        await new Promise(resolve => setTimeout(resolve, 320));
        assert.equal(win.__IGS_SURVIVAL_BOOT_UI__, api);
        assert.equal(doc.querySelector(overlay), null);
        assert.equal(start.disabled, false);
        assert.equal(keys.size, 0);
        api.destroy();
        assert.equal(win.__IGS_SURVIVAL_BOOT_UI__, undefined);
    });
}

// 在脚本 iframe 中执行真实 loader，仅代替宿主的模块导入和 CSS 网络请求。
async function runBootLoader(t, prepareBootReadiness) {
    const dom = new JSDOM('<iframe></iframe>', { url: 'http://localhost/', runScripts: 'outside-only' });
    const win = dom.window;
    const doc = win.document;
    t.after(() => win.close());
    win.HTMLCanvasElement.prototype.getContext = () => null;
    win.AutoCardUpdaterAPI = {};
    const calls = [];
    win.Function = () => async () => ({
        bootstrapSurvivalIGS() {
            win.IGS = {
                prepareBootReadiness,
                replayCampWithDrafts: async () => { calls.push('replay'); return { ok: true }; },
                openWelcome() {
                    calls.push('welcome');
                    doc.body.insertAdjacentHTML('beforeend', '<div id="igs-survival-welcome" data-open="1"></div>');
                },
            };
        },
    });
    const loader = fs.readFileSync(new URL('../../loader/igs-survival-loader.js', import.meta.url), 'utf8');
    win.frames[0].eval(loader);
    doc.querySelector('#igs-survival-loader-css').onload();
    await flush();
    return { win, doc, calls, state: win.__IGS_SURVIVAL_LOADER__ };
}

test('loader：在途取消只重试一次，退出后后台完成不强行进入全屏', async t => {
    const ready = Promise.withResolvers();
    let attempts = 0;
    const { win, doc, calls, state } = await runBootLoader(t, ({ maxDurationMs }) => {
        assert.equal(maxDurationMs, 15000);
        return ++attempts === 1 ? { ok: false, cancelled: true } : ready.promise;
    });
    assert.equal(attempts, 2);
    assert.equal(state.loading, true);
    doc.querySelector('[data-boot-close]').click();
    ready.resolve({ ok: true });
    await flush();
    assert.equal(state.loading, false);
    assert.equal(state.error, undefined);
    assert.deepEqual(calls, []);
    assert.equal(doc.querySelector('#igs-survival-boot-overlay'), null);
    assert.equal(win.__IGS_SURVIVAL_BOOT_UI__.isDismissed(), true);
});

test('loader：正常准备完成仍自动进全屏', async t => {
    const { state, calls } = await runBootLoader(t, () => ({ ok: true }));
    assert.deepEqual(calls, ['replay', 'welcome']);
    assert.equal(state.loading, false);
});

for (const [result, pct, label] of [
    [{ ok: false }, 73, '启动准备未完成，请刷新页面重试'],
    [{ ok: false, message: '校验失败' }, 73, '校验失败'],
    [{ ok: true, needsReload: true, message: '刷新生效' }, 100, '刷新生效'],
]) {
    test(`loader：${label} 显示 ${pct}% + 刷新`, async t => {
        const { doc, state, calls } = await runBootLoader(t, ({ onProgress }) => {
            onProgress({ pct: 40, stage: '准备中' });
            return result;
        });
        assert.equal(state.progress, pct);
        assert.equal(doc.querySelector('[data-boot-pct]').textContent, `${pct}%`);
        assert.equal(doc.querySelector('[data-boot-stage]').textContent, label);
        assert.ok(doc.querySelector('[data-boot-actions][data-show="1"] [data-boot-reload]'));
        assert.deepEqual(calls, []);
    });
}
