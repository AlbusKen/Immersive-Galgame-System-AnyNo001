import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { createExpeditionPanel, EXPEDITION_PANEL_ROOT_ID } from '../src/visual/survival/expedition-panel.js';
import { createSpirePanel } from '../src/visual/survival/spire-panel.js';
import { createSurvivalIgsHud } from '../src/visual/survival/survival-igs-hud.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const scope = { sessionId: 'transition', branchId: 'main', headTurnId: 't1' };
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test' };
const depart = { v: 1, op: 'expedition-depart', expId: 'run', squad: ['lead'], leader: 'lead', destId: config.destinations[0].id, spire: true };
function snapshot(spire = false) {
    const { preview } = replayWithPendingDrafts([], spire ? [start, depart] : [start], config, scope);
    preview.flags = { ...preview.flags, onboardingGiftClaimed: true };
    return { ok: true, config, scope, spirePlanning: true, preview, authoritative: preview, snapshot: { turns: [], status: 'recovery-required' } };
}
function mount(t, factory, options, body = '') {
    const { window } = new JSDOM(`<!doctype html><body>${body}</body>`, { url: 'http://localhost/' });
    const panel = factory({ global: window, ...options });
    t.after(() => { panel.destroy(); window.close(); });
    return { panel, window, doc: window.document };
}
async function camp(t, options) {
    const { panel, doc } = mount(t, createCampPanel, { replayCampWithDrafts: () => snapshot(), ...options });
    await panel.open();
    const root = doc.getElementById(CAMP_PANEL_ROOT_ID);
    return { panel, root, button: action => root.querySelector(`[data-camp-action="${action}"]`) };
}
function clickTwice(button) {
    assert.equal(button.disabled, false);
    button.click();
    assert.equal(button.disabled, true);
    button.dispatchEvent(new button.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
}
const transition = root => root.querySelector('[data-event-transition]');

test('重试：快照更新仍互斥，失败恢复，回调刷新后不再重建营地', async t => {
    const event = { id: 'road', title: '访客', phase: 'failed', engaged: true, segments: [] };
    let flight = Promise.withResolvers(), published;
    const retry = t.mock.fn(async id => {
        assert.equal(id, 'road');
        const result = await flight.promise;
        await panel.refresh();
        published = root.firstElementChild;
        return result;
    });
    const { panel, root, button } = await camp(t, {
        segmentRunner: { getState: () => event, listActive: () => [event], getProtagonistLockInfo: () => event },
        onRetryImmersiveEvent: retry,
    });
    const action = 'retry-immersive-event';
    clickTwice(button(action));
    assert.match(transition(root).textContent, /重试/);
    await panel.refresh();
    button(action).click();
    assert.equal(retry.mock.callCount(), 1);
    assert.ok(transition(root));
    flight.resolve({ ok: false, message: '剧情中断' });
    await tick();
    assert.equal(root.firstElementChild, published);
    assert.equal(root.querySelector('[data-camp-toast]').textContent, '剧情中断');
    assert.equal(transition(root), null);
    flight = Promise.withResolvers();
    clickTwice(button(action));
    flight.resolve({ ok: true });
    await tick();
    assert.equal(root.firstElementChild, published);
    assert.equal(transition(root), null);
    assert.equal(retry.mock.callCount(), 2);
});

for (const [action, other, text] of [['open-hero-bag', 'open-hero-deck', '背包'], ['open-hero-deck', 'open-hero-bag', '卡组']]) {
    test(`${text}：等待读取期间两个入口互斥，异常后允许手动重开`, async t => {
        let flight = Promise.withResolvers();
        const open = t.mock.fn(() => flight.promise);
        const { panel, root, button } = await camp(t, { onOpenHeroBag: open, onOpenHeroDeck: open });
        clickTwice(button(action));
        assert.ok(transition(root).textContent.includes(text));
        await panel.refresh();
        button(other).click();
        assert.equal(open.mock.callCount(), 1);
        flight.reject(new Error('载入中断'));
        await tick();
        assert.equal(transition(root), null);
        assert.equal(root.dataset.open, '1');
        assert.equal(root.querySelector('[data-camp-toast]').textContent, '载入中断');
        flight = Promise.withResolvers();
        clickTwice(button(action));
        flight.resolve({ ok: true });
        await tick();
        assert.equal(open.mock.callCount(), 2);
        assert.equal(transition(root), null);
        assert.equal(button(action).disabled, false);
    });
}

test('时钟：写入前禁用，真实订阅与拒收移除只回放一次，不保留已移除项', async t => {
    const store = createDraftsStore({ indexedDB: null });
    let flight = Promise.withResolvers(), reject = true;
    const enqueueOp = t.mock.fn(async (...args) => { await flight.promise; return store.enqueueOp(...args); });
    const replay = t.mock.fn(async () => {
        const pendingItems = (await store.load(scope)).draft.items;
        const pendingOps = pendingItems.map(item => item.op);
        const pendingRejected = reject ? pendingOps.map((op, index) => ({ index, op, message: '无法调速' })) : [];
        const view = snapshot();
        view.preview.clock.mode = 'minute'; // 写入互斥测试从已启用分钟模式的存档开始。
        return { ...view, pendingItems, pendingOps, pendingRejected };
    });
    const { panel, root, button } = await camp(t, { draftsStore: { ...store, enqueueOp }, replayCampWithDrafts: replay });
    const speed = () => button('clock-speed');
    const before = replay.mock.callCount();
    clickTwice(speed());
    assert.equal(speed().getAttribute('aria-busy'), 'true');
    assert.equal(enqueueOp.mock.callCount(), 1);
    flight.resolve();
    await tick();
    assert.equal(replay.mock.callCount(), before + 1);
    assert.equal(root.querySelector('[data-camp-toast]').textContent, '无法调速');
    assert.equal((await store.load(scope)).draft.items.length, 0);
    assert.equal(panel.getState().pendingCount, 0);
    assert.deepEqual(panel.getState().lastView.pendingRejected, []);
    assert.deepEqual(panel.getState().lastView.pendingOps, []);
    reject = false;
    flight = Promise.withResolvers();
    clickTwice(speed());
    await panel.refresh();
    assert.equal(speed().disabled, true);
    speed().click();
    flight.resolve();
    await tick();
    assert.equal(enqueueOp.mock.callCount(), 2);
    assert.equal(speed().disabled, false);
    assert.equal(panel.getState().pendingCount, 1);
    flight = Promise.withResolvers();
    clickTwice(speed());
    flight.reject(new Error('写入中断'));
    await tick();
    assert.equal(speed().disabled, false);
    assert.equal(root.querySelector('[data-camp-toast]').textContent, '写入中断');
});

for (const source of ['营地', '探索']) {
    test(`${source}继续推进：打开尖塔前不关闭，失败保留并可重试，成功只关闭一次`, async t => {
        let flight = Promise.withResolvers();
        const fromCamp = source === '营地';
        const enter = t.mock.fn(async () => {
            const result = await flight.promise;
            if (result.ok) panel.close(); // 模拟 bootstrap 的成功交接
            return result;
        });
        const { doc, panel } = mount(t, fromCamp ? createCampPanel : createExpeditionPanel, {
            replayCampWithDrafts: () => snapshot(true), onOpenReader: enter, onEnterSpire: enter,
        });
        await panel.open({ tab: 'expedition' });
        const root = doc.getElementById(fromCamp ? CAMP_PANEL_ROOT_ID : EXPEDITION_PANEL_ROOT_ID);
        const setAttribute = t.mock.method(root, 'setAttribute');
        const resume = () => root.querySelector('[data-exp-action="resume-spire"]');
        assert.ok(resume(), root.textContent.trim().slice(0, 350));
        clickTwice(resume());
        assert.ok(transition(root));
        assert.equal(root.dataset.open, '1');
        assert.equal(enter.mock.callCount(), 1);
        flight.resolve({ ok: false, message: '地图不可用' });
        await tick();
        assert.match(root.textContent, /地图不可用/);
        assert.equal(root.dataset.open, '1');
        assert.equal(transition(root), null);
        flight = Promise.withResolvers();
        clickTwice(resume());
        flight.resolve({ ok: true });
        await tick();
        assert.equal(root.dataset.open, '0');
        assert.equal(enter.mock.callCount(), 2);
        assert.equal(setAttribute.mock.calls.filter(({ arguments: args }) => args[0] === 'data-open' && args[1] === '0').length, 1);
    });
}

for (const action of ['go-camp', 'recover']) {
    test(`HUD ${action}：重绘不能重入，失败保留阅读器，成功解除载入`, async t => {
        let flight = Promise.withResolvers();
        const request = t.mock.fn(() => flight.promise);
        const close = t.mock.fn();
        const { panel, doc, window } = mount(t, createSurvivalIgsHud, {
            replayCampWithDrafts: () => snapshot(), onOpenCampMain: request,
            onRecoverZeroLayer: request, onCloseReader: close,
        }, '<div id="igs-overlay" class="igs-mode-web"><div id="igs-ctrl-bar"></div></div>');
        window.toastr = { error: t.mock.fn() };
        await panel.refresh();
        const button = () => doc.querySelector(`[data-sh-action="${action}"]`);
        clickTwice(button());
        assert.ok(transition(doc));
        await panel.refresh();
        assert.ok(transition(doc));
        assert.ok(button().disabled);
        button().click();
        assert.equal(request.mock.callCount(), 1);
        flight.resolve({ ok: false, message: '暂不可用' });
        await tick();
        assert.equal(close.mock.callCount(), 0);
        assert.equal(window.toastr.error.mock.callCount(), 1);
        assert.equal(transition(doc), null);
        flight = Promise.withResolvers();
        clickTwice(button());
        flight.resolve({ ok: true });
        await tick();
        assert.equal(transition(doc), null);
        assert.equal(button().disabled, false);
        assert.equal(request.mock.callCount(), 2);
        assert.equal(close.mock.callCount(), action === 'go-camp' ? 1 : 0);
    });
}

test('尖塔：首次回放异常不遮挡来源；推进期间禁用，失败和成功均恢复可用按钮', async t => {
    let flight = Promise.withResolvers();
    const move = t.mock.fn(() => flight.promise);
    const { panel, doc } = mount(t, createSpirePanel, { replayState: () => { throw new Error('失联'); }, onMoveNode: move });
    const opening = panel.open();
    const root = doc.getElementById('igs-survival-spire-panel');
    assert.equal(root.style.visibility, 'hidden');
    assert.equal((await opening).ok, false);
    assert.equal(panel.isOpen(), false);
    await panel.open(snapshot(true));
    assert.equal(root.style.visibility, '');
    const advance = () => root.querySelector('[data-spire-action="advance"]');
    clickTwice(advance());
    assert.equal(root.getAttribute('aria-busy'), 'true');
    flight.reject(new Error('失联'));
    await tick();
    assert.equal(move.mock.callCount(), 1);
    assert.match(root.querySelector('.notice').textContent, /行动受阻/);
    flight = Promise.withResolvers();
    clickTwice(advance());
    flight.resolve(snapshot(true));
    await tick();
    assert.equal(move.mock.callCount(), 2);
    assert.equal(advance().disabled, false);
    assert.equal(root.hasAttribute('aria-busy'), false);
    assert.equal(root.querySelector('[data-node-id="f2_0"]').disabled, true);
});
