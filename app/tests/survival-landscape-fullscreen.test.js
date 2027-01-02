import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { createLandscapeFullscreen } from '../src/visual/survival/landscape-fullscreen.js';
import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';

function fixture(t, { landscape = false, bootstrap = false } = {}) {
    const { window: win } = new JSDOM('<body><div id="chat"></div><button id="map"></button><button id="reader"></button></body>', { url: 'http://localhost/' });
    t.after(() => win.close());
    const doc = win.document;
    const state = { open: true, coarse: true, landscape, requests: 0, exits: 0, clicks: 0 };
    win.matchMedia = query => ({
        get matches() {
            if (query === '(pointer: coarse)') return state.coarse;
            return query === '(orientation: landscape)' && state.landscape;
        },
    });
    const change = element => {
        doc.fullscreenElement = element;
        doc.dispatchEvent(new win.Event('fullscreenchange'));
    };
    doc.documentElement.requestFullscreen = async function () {
        state.requests++;
        change(this);
    };
    doc.exitFullscreen = async () => {
        state.exits++;
        change(null);
    };
    for (const target of doc.querySelectorAll('button')) {
        target.onclick = event => {
            state.clicks++;
            state.requestsAtTarget = state.requests;
            state.prevented = event.defaultPrevented;
            event.stopPropagation();
        };
    }
    const click = (id = 'map') => doc.getElementById(id).click();
    const controller = bootstrap ? null : createLandscapeFullscreen({ global: win, isSurvivalUiOpen: () => state.open });
    return { win, doc, state, click, change, controller };
}

for (const landscape of [true, false]) {
    for (const id of ['map', 'reader']) {
        test(`${landscape ? '横屏' : '竖屏'}点击 ${id}：捕获时请求页面全屏，不吞原动作，转屏不退出`, async t => {
            const { doc, win, state, click, controller } = fixture(t, { landscape });
            click(id);
            assert.equal(state.requestsAtTarget, 1);
            assert.equal(state.clicks, 1);
            assert.equal(state.prevented, false);
            state.landscape = !landscape;
            win.dispatchEvent(new win.Event('orientationchange'));
            win.dispatchEvent(new win.Event('resize'));
            click(id);
            assert.equal(state.requests, 1);
            assert.equal(state.exits, 0);
            assert.equal(doc.fullscreenElement, doc.documentElement);
            await controller.destroy();
            assert.equal(state.exits, 1);
        });
    }
}

test('界面未开、非触屏或已全屏不请求；用户退出后直到返回酒馆才恢复', async t => {
    const { doc, state, click, change, controller } = fixture(t);
    state.open = false;
    click();
    state.open = true;
    state.coarse = false;
    click();
    state.coarse = true;
    change(doc.documentElement);
    click();
    assert.equal(state.requests, 0);
    change(null);
    click();
    assert.equal(state.requests, 0);
    await controller.exitFullscreen();
    click();
    assert.equal(state.requests, 1);
    await controller.exitFullscreen();
    assert.equal(state.exits, 1);
    click();
    assert.equal(state.requests, 2);
});

test('首次点击即返回酒馆时，等未完成的全屏请求落地后退出', async t => {
    const { doc, state, click, change, controller } = fixture(t);
    const gate = Promise.withResolvers();
    doc.documentElement.requestFullscreen = () => gate.promise.then(() => change(doc.documentElement));
    click();
    const exit = controller.exitFullscreen();
    gate.resolve();
    await exit;
    assert.equal(doc.fullscreenElement, null);
    assert.equal(state.exits, 1);
});

test('不支持、同步抛错、异步拒绝均静默且本次不重试', async t => {
    const { doc, state, click, controller } = fixture(t);
    delete doc.documentElement.requestFullscreen;
    click();
    for (const fail of [() => { throw Error('unsupported'); }, () => Promise.reject(Error('denied'))]) {
        await controller.exitFullscreen();
        const count = state.requests;
        doc.documentElement.requestFullscreen = () => { state.requests++; return fail(); };
        click();
        await new Promise(resolve => setImmediate(resolve));
        click();
        assert.equal(state.requests, count + 1);
    }
    assert.equal(state.clicks, 5);
});

test('阅读器换场到据点：关闭前仅推送一次进度，保持全屏且不误记手动退出', async t => {
    const { win, doc, state, change, click } = fixture(t, { bootstrap: true });
    const order = [];
    const ctx = { chatMetadata: {}, saveMetadata() { order.push('save'); } };
    win.SillyTavern = { getContext: () => ctx };
    const igsUi = createIgsReaderHost({ global: win, getCurrentChatId: () => 'camp' });
    const push = igsUi.pushProgressToMetadata;
    igsUi.pushProgressToMetadata = () => {
        order.push('push');
        push();
    };
    const overlay = doc.createElement('div');
    overlay.id = 'igs-overlay';
    overlay.className = 'igs-mode-web open';
    overlay.innerHTML = '<div id="igs-ctrl-bar"></div>';
    doc.body.appendChild(overlay);
    let savedBeforeClose;
    igsUi.closeReader = opts => {
        order.push('close');
        savedBeforeClose = ctx.chatMetadata.igs_reading;
        overlay.remove();
        if (!opts.keepFullscreen) return doc.exitFullscreen();
    };
    const igs = bootstrapIGS({ global: win, igsUi, autoEnterSurvivalUi: false, indexedDB: null, startupDelayMs: 60000 });
    try {
        const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
        const scope = { sessionId: 'camp', branchId: 'main' };
        const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'transition' };
        const { preview } = replayWithPendingDrafts([], [start], config, scope);
        igs.replayCampWithDrafts = async () => ({ ok: true, config, scope, preview, authoritative: preview });
        let camp = false;
        t.mock.method(igs.campPanel, 'open', async () => { camp = true; return { ok: true }; });
        t.mock.method(igs.campPanel, 'getState', () => ({ open: camp }));
        await igs.survivalIgsHud.refresh();
        change(doc.documentElement);
        doc.querySelector('[data-sh-action="go-camp"]').click();
        await new Promise(resolve => setImmediate(resolve));
        assert.ok(camp);
        assert.equal(overlay.isConnected, false);
        assert.equal(doc.fullscreenElement, doc.documentElement);
        assert.deepEqual(order, ['push', 'save', 'close']);
        assert.ok(savedBeforeClose && savedBeforeClose === ctx.chatMetadata.igs_reading);
        // 不派发用户退出事件，单独验证本次换场未抑制首次自动请求。
        doc.fullscreenElement = null;
        click();
        assert.equal(state.requests, 1);
    } finally {
        await igs.shutdown();
    }
});

test('bootstrap 只装配一次；据点打开时触发，销毁退出并移除全屏监听', async t => {
    const { win, doc, click, state } = fixture(t, { bootstrap: true });
    const add = t.mock.method(doc, 'addEventListener');
    const remove = t.mock.method(doc, 'removeEventListener');
    const igs = bootstrapIGS({ global: win, autoEnterSurvivalUi: false, indexedDB: null, startupDelayMs: 60000 });
    const listeners = add.mock.calls.filter(call => call.stack.stack.includes('createLandscapeFullscreen'))
        .map(call => call.arguments);
    assert.deepEqual(listeners.map(([type]) => type).sort(), ['click', 'fullscreenchange']);
    click();
    assert.equal(state.requests, 0);
    t.mock.method(igs.campPanel, 'getState', () => ({ open: true }));
    click();
    assert.equal(state.requests, 1);
    await igs.shutdown();
    assert.equal(state.exits, 1);
    for (const [type, fn, capture] of listeners) {
        assert.ok(remove.mock.calls.some(({ arguments: [name, handler, flag] }) => name === type && handler === fn && flag === capture));
    }
    click();
    assert.equal(state.requests, 1);
});
