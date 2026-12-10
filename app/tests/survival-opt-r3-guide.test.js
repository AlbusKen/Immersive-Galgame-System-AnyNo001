import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CAMP_GUIDE_STORAGE_KEY,
    CAMP_GUIDE_REWARD_GIFT,
    CAMP_ONBOARDING_STEPS,
    createCampOnboardingGuide,
} from '../src/visual/survival/camp-onboarding-guide.js';
import { CAMP_PANEL_CSS } from '../src/visual/survival/camp-panel-style.js';

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        },
        dump() {
            return Object.fromEntries(map.entries());
        },
    };
}

function createFakeClassList() {
    const set = new Set();
    return {
        add(...tokens) {
            for (const t of tokens) set.add(String(t));
        },
        remove(...tokens) {
            for (const t of tokens) set.delete(String(t));
        },
        contains(token) {
            return set.has(String(token));
        },
        values() {
            return Array.from(set);
        },
    };
}

function createFakeNode(tag = 'div', doc = null, rect = null) {
    const attrs = new Map();
    const listeners = new Map();
    let _innerHTML = '';
    const subNodes = {
        spotlight: null,
        dialog: null,
    };

    const makeSub = (name, defaultRect) => {
        const subAttrs = new Map();
        return {
            tagName: 'DIV',
            name,
            style: {},
            classList: createFakeClassList(),
            setAttribute(k, v) { subAttrs.set(String(k), String(v)); },
            getAttribute(k) { return subAttrs.has(String(k)) ? subAttrs.get(String(k)) : null; },
            getBoundingClientRect() { return defaultRect; },
        };
    };

    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        style: {},
        dataset: {},
        classList: createFakeClassList(),
        children: [],
        parentNode: null,
        ownerDocument: doc,
        get innerHTML() {
            return _innerHTML;
        },
        set innerHTML(html) {
            _innerHTML = String(html || '');
            subNodes.spotlight = _innerHTML.includes('data-guide-spotlight')
                ? makeSub('spotlight', { left: 0, top: 0, width: 0, height: 0 })
                : null;
            subNodes.dialog = _innerHTML.includes('data-guide-dialog')
                ? makeSub('dialog', { left: 0, top: 0, width: 520, height: 220 })
                : null;
        },
        setAttribute(k, v) {
            attrs.set(String(k), String(v));
        },
        getAttribute(k) {
            return attrs.has(String(k)) ? attrs.get(String(k)) : null;
        },
        appendChild(child) {
            child.parentNode = this;
            this.children.push(child);
            return child;
        },
        remove() {
            if (this.parentNode && Array.isArray(this.parentNode.children)) {
                this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
            }
            this.parentNode = null;
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            listeners.get(type)?.delete(fn);
        },
        dispatchEvent(type, ev = {}) {
            for (const fn of Array.from(listeners.get(type) || [])) {
                fn(ev);
            }
        },
        getBoundingClientRect() {
            return rect || { left: 0, top: 0, width: 1280, height: 720 };
        },
        querySelector(selector) {
            if (selector === '[data-guide-spotlight]') return subNodes.spotlight;
            if (selector === '[data-guide-dialog]') return subNodes.dialog;
            return null;
        },
    };
    return node;
}

function createGuideHarness({ anchors = {}, withRaf = false } = {}) {
    const winListeners = new Map();
    const win = {
        innerWidth: 1280,
        innerHeight: 720,
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, new Set());
            winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            winListeners.get(type)?.delete(fn);
        },
        dispatchEvent(type, ev = {}) {
            for (const fn of Array.from(winListeners.get(type) || [])) {
                fn(ev);
            }
        },
        listenerCount(type) {
            return winListeners.get(type)?.size || 0;
        },
    };
    if (withRaf) {
        win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
    }

    const doc = {
        defaultView: win,
        createElement(tag) {
            return createFakeNode(tag, doc);
        },
        querySelector(selector) {
            return anchors[selector] || null;
        },
    };

    const rootEl = createFakeNode('div', doc, { left: 0, top: 0, width: 1280, height: 720 });
    rootEl.querySelector = (selector) => {
        if (anchors[selector]) return anchors[selector];
        if (selector === '[data-guide-root]') {
            return rootEl.children.find((c) => c.getAttribute('data-guide-root') === '1') || null;
        }
        return null;
    };

    const storage = createMemoryStorage();
    return { rootEl, doc, win, storage };
}

function makeActionTarget(action) {
    const target = {
        dataset: { guideAction: action },
        classList: createFakeClassList(),
        getAttribute(k) {
            return k === 'data-guide-action' ? action : null;
        },
        closest(sel) {
            return sel === '[data-guide-action]' ? target : null;
        },
    };
    return target;
}

test('R3-A1: 6 步新手引导顺畅走完发放启程行囊、持久化并支持 force 重温', () => {
    assert.equal(CAMP_ONBOARDING_STEPS.length, 6);
    assert.deepEqual(
        CAMP_ONBOARDING_STEPS.map((s) => s.id),
        ['hearth', 'build', 'explore', 'defense', 'systems', 'advance'],
    );
    assert.equal(CAMP_ONBOARDING_STEPS[1].id, 'build');
    assert.ok(CAMP_ONBOARDING_STEPS[1].selector.includes('button[data-camp-tab-mode="desk"]'), 'step 2 should target top-bar build blueprint button');
    assert.equal(CAMP_ONBOARDING_STEPS[5].isFinal, true);
    assert.equal(CAMP_ONBOARDING_STEPS[5].ctaLabel, '签收 · 领取启程行囊');
    assert.equal(CAMP_ONBOARDING_STEPS[5].stampTone, 'gold');

    const anchorRect = { left: 420, top: 260, width: 160, height: 64 };
    const { rootEl, win, storage } = createGuideHarness({
        anchors: {
            '[data-lot-id="lot-core"]': { getBoundingClientRect: () => anchorRect },
            '[data-lot-id="lot-1a"]': { getBoundingClientRect: () => ({ left: 680, top: 200, width: 120, height: 56 }) },
            'button.igs-camp-tab[data-tab="expedition"]': { getBoundingClientRect: () => ({ left: 260, top: 18, width: 96, height: 34 }) },
            '.igs-threat-strip': { getBoundingClientRect: () => ({ left: 24, top: 64, width: 320, height: 42 }) },
            'button[data-drawer="tech"]': { getBoundingClientRect: () => ({ left: 860, top: 650, width: 88, height: 34 }) },
            'button[data-camp-action="clock-advance"][data-reason="结束今日"]': { getBoundingClientRect: () => ({ left: 1120, top: 18, width: 120, height: 36 }) },
        },
    });

    const switchedTabs = [];
    const completedPayloads = [];
    const dismissedPayloads = [];

    const guide = createCampOnboardingGuide({
        rootEl,
        storage,
        getGuideContext: () => ({
            companions: [
                { id: 'protagonist', isProtagonist: true, name: '主角' },
                { id: 'c1', name: '林晚', title: '营地斥候', portraitUrl: 'https://example.test/linwan.png' },
            ],
        }),
        onSwitchTab: (tab, step) => switchedTabs.push({ tab, stepId: step.id }),
        onComplete: (payload) => completedPayloads.push(payload),
        onDismiss: (payload) => dismissedPayloads.push(payload),
    });

    assert.equal(guide.shouldAutoStart(), true);
    assert.equal(guide.start({ scopeKey: 'camp-slot-1' }), true);
    assert.equal(guide.isActive(), true);
    assert.equal(rootEl.children.length, 1);
    assert.equal(win.listenerCount('resize'), 1);
    assert.equal(win.listenerCount('keydown'), 1);

    const overlay = rootEl.children[0];
    assert.equal(overlay.className, 'igs-guide-root');
    assert.equal(overlay.getAttribute('data-fallback'), '0');
    assert.equal(overlay.getAttribute('data-step-id'), 'hearth');
    assert.match(overlay.innerHTML, /林晚/);
    assert.match(overlay.innerHTML, /营地斥候/);
    assert.match(overlay.innerHTML, /linwan\.png/);
    assert.ok(!overlay.innerHTML.includes('igs-guide-tip'), 'guide dialog must omit duplicate .igs-guide-tip summary box');
    assert.equal(guide.getState().fallbackMode, false);

    const spotlight = overlay.querySelector('[data-guide-spotlight]');
    const dialog = overlay.querySelector('[data-guide-dialog]');
    assert.equal(spotlight.getAttribute('data-fallback'), '0');
    assert.equal(dialog.getAttribute('data-centered'), '0');
    assert.equal(spotlight.style.left, '412px');
    assert.equal(spotlight.style.top, '252px');
    assert.equal(spotlight.style.width, '176px');
    assert.equal(spotlight.style.height, '80px');
    assert.ok(dialog.style.left.endsWith('px'));
    assert.ok(dialog.style.top.endsWith('px'));

    // 第 1 步不能后退
    assert.equal(guide.prev(), false);

    // 推进到第 2 步再回退再推进
    assert.equal(guide.next(), true);
    assert.equal(guide.getCurrentStep().id, 'build');
    assert.equal(guide.prev(), true);
    assert.equal(guide.getCurrentStep().id, 'hearth');

    // 顺畅走完第 2~6 步
    assert.equal(guide.next(), true);
    assert.equal(guide.getCurrentStep().id, 'build');
    assert.equal(guide.next(), true);
    assert.equal(guide.getCurrentStep().id, 'explore');
    assert.equal(guide.next(), true);
    assert.equal(guide.getCurrentStep().id, 'defense');
    assert.equal(guide.next(), true);
    assert.equal(guide.getCurrentStep().id, 'systems');
    assert.equal(guide.next(), true);
    assert.equal(guide.getCurrentStep().id, 'advance');

    assert.match(overlay.innerHTML, /igs-report-stamp-btn/);
    assert.match(overlay.innerHTML, /data-stamp-tone="gold"/);
    assert.match(overlay.innerHTML, /签收 · 领取启程行囊/);

    // 第 6 步再次 next() 触发完成
    assert.equal(guide.next(), true);
    assert.equal(guide.isActive(), false);
    assert.equal(rootEl.children.length, 0);
    assert.equal(win.listenerCount('resize'), 0);
    assert.equal(win.listenerCount('keydown'), 0);
    assert.equal(dismissedPayloads.length, 0);

    assert.equal(completedPayloads.length, 1);
    assert.deepEqual(completedPayloads[0].rewardGift, {
        food: CAMP_GUIDE_REWARD_GIFT.food,
        water: CAMP_GUIDE_REWARD_GIFT.water,
    });
    assert.deepEqual(completedPayloads[0].rewardGift, { food: 2, water: 2 });
    assert.equal(completedPayloads[0].stepId, 'advance');
    assert.equal(completedPayloads[0].scopeKey, 'camp-slot-1');

    // 验证持久化状态与防重复自启
    const rawSaved = storage.getItem(CAMP_GUIDE_STORAGE_KEY);
    assert.ok(rawSaved);
    const saved = JSON.parse(rawSaved);
    assert.equal(saved.status, 'completed');
    assert.equal(saved.rewardGranted, true);
    assert.equal(guide.shouldAutoStart(), false);
    assert.equal(guide.start(), false);
    assert.equal(rootEl.children.length, 0);

    // 验证 force: true 可重新温习
    assert.equal(guide.start({ force: true }), true);
    assert.equal(guide.isActive(), true);
    assert.equal(guide.getCurrentStep().id, 'hearth');
    assert.equal(rootEl.children.length, 1);
    assert.ok(switchedTabs.length >= 6);

    guide.destroy();
    assert.equal(guide.isActive(), false);
    assert.equal(rootEl.children.length, 0);
});

test('R3-A1: skip() 立即清理 DOM、写入跳过状态且不触发 onComplete', () => {
    const { rootEl, win, storage } = createGuideHarness();
    const completed = [];
    const dismissed = [];

    const guide = createCampOnboardingGuide({
        rootEl,
        storage,
        onComplete: (p) => completed.push(p),
        onDismiss: (p) => dismissed.push(p),
    });

    assert.equal(guide.start({ scopeKey: 'skip-test' }), true);
    assert.equal(guide.next(), true);
    assert.equal(rootEl.children.length, 1);

    assert.equal(guide.skip(), true);
    assert.equal(guide.isActive(), false);
    assert.equal(rootEl.children.length, 0);
    assert.equal(win.listenerCount('resize'), 0);
    assert.equal(win.listenerCount('keydown'), 0);

    assert.equal(completed.length, 0);
    assert.equal(dismissed.length, 1);
    assert.equal(dismissed[0].reason, 'skip');
    assert.equal(dismissed[0].stepId, 'build');
    assert.equal(dismissed[0].stepIndex, 1);

    const saved = JSON.parse(storage.getItem(CAMP_GUIDE_STORAGE_KEY));
    assert.equal(saved.status, 'skipped');
    assert.equal(saved.rewardGranted, false);
    assert.equal(saved.skippedAtStep, 'build');

    assert.equal(guide.shouldAutoStart(), false);
    assert.equal(guide.start(), false);
});

test('R3-A1: 锚点元素缺失、零尺寸或无 rootEl 时优雅居中降级不抛错', () => {
    // 场景 1：完全缺失锚点元素
    const h1 = createGuideHarness({ anchors: {} });
    const guideMissing = createCampOnboardingGuide({
        rootEl: h1.rootEl,
        storage: h1.storage,
    });

    assert.doesNotThrow(() => {
        assert.equal(guideMissing.start(), true);
        const overlay = h1.rootEl.children[0];
        assert.equal(overlay.getAttribute('data-fallback'), '1');
        assert.equal(guideMissing.getState().fallbackMode, true);
        const spotlight = overlay.querySelector('[data-guide-spotlight]');
        const dialog = overlay.querySelector('[data-guide-dialog]');
        assert.equal(spotlight.getAttribute('data-fallback'), '1');
        assert.equal(dialog.getAttribute('data-centered'), '1');
        assert.equal(dialog.style.left, '');
        assert.equal(dialog.style.top, '');

        // 遍历全部步骤均应优雅降级无异常
        for (let i = 0; i < 5; i += 1) {
            assert.equal(guideMissing.next(), true);
            assert.equal(guideMissing.getState().fallbackMode, true);
        }
        assert.equal(guideMissing.complete(), true);
    });

    // 场景 2：锚点存在但尺寸为 0x0
    const h2 = createGuideHarness({
        anchors: {
            '[data-lot-id="lot-core"]': {
                getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
            },
        },
    });
    const guideZero = createCampOnboardingGuide({
        rootEl: h2.rootEl,
        storage: h2.storage,
    });
    assert.doesNotThrow(() => {
        assert.equal(guideZero.start(), true);
        assert.equal(guideZero.getState().fallbackMode, true);
        guideZero.destroy();
    });

    // 场景 3：rootEl 缺失（无头环境）
    const headlessStorage = createMemoryStorage();
    let headlessReward = null;
    const guideHeadless = createCampOnboardingGuide({
        rootEl: null,
        storage: headlessStorage,
        onComplete: (p) => { headlessReward = p.rewardGift; },
    });
    assert.doesNotThrow(() => {
        assert.equal(guideHeadless.start(), true);
        assert.equal(guideHeadless.complete(), true);
    });
    assert.deepEqual(headlessReward, { food: 2, water: 2 });
});

test('R3-A1: 末步点击公章触发落印动效类并仅发放一次启程行囊', async () => {
    const { rootEl, storage } = createGuideHarness({ withRaf: true });
    const completed = [];

    const guide = createCampOnboardingGuide({
        rootEl,
        storage,
        stampDelayMs: 25,
        onComplete: (p) => completed.push(p),
    });

    guide.start({ stepIndex: 5 });
    const overlay = rootEl.children[0];
    const dialog = overlay.querySelector('[data-guide-dialog]');
    const stampTarget = makeActionTarget('complete');

    // 连续点击两次，第二次在落印锁定期间应被忽略
    overlay.dispatchEvent('click', {
        target: stampTarget,
        preventDefault() {},
        stopPropagation() {},
    });
    overlay.dispatchEvent('click', {
        target: stampTarget,
        preventDefault() {},
        stopPropagation() {},
    });

    assert.equal(stampTarget.classList.contains('is-stamping'), true);
    assert.equal(dialog.classList.contains('is-stamp-shaking'), true);
    assert.equal(completed.length, 0);

    await new Promise((resolve) => setTimeout(resolve, 60));

    assert.equal(dialog.classList.contains('igs-report-closing'), true);
    assert.equal(completed.length, 1);
    assert.deepEqual(completed[0].rewardGift, { food: 2, water: 2 });
    assert.equal(guide.isActive(), false);
    assert.equal(rootEl.children.length, 0);
});

test('R3-A1: camp-panel-style.js 包含磨砂玻璃基底、五色公章落印、探索三环/迷雾卡与聚光灯引导样式', () => {
    assert.equal(typeof CAMP_PANEL_CSS, 'string');
    assert.ok(CAMP_PANEL_CSS.length > 10000);

    // 1. 磨砂玻璃基底与 9 类高层弹窗
    assert.match(CAMP_PANEL_CSS, /\.igs-camp-interact-backdrop[\s\S]*?backdrop-filter:\s*blur\(8px\)/);
    assert.match(CAMP_PANEL_CSS, /\.igs-report-frosted[\s\S]*?backdrop-filter:\s*blur\(18px\)\s*saturate\(118%\)/);
    for (const modalCls of [
        '.igs-camp-outcome-modal',
        '.igs-daily-report-modal',
        '.igs-death-modal',
        '.igs-gameover-modal',
        '.igs-camp-event-modal',
        '.igs-camp-fullmoon-modal',
        '.igs-clue-modal-card',
        '.igs-camp-cs-modal',
        '.igs-story-archive-modal',
    ]) {
        assert.ok(CAMP_PANEL_CSS.includes(modalCls), `missing frosted modal selector: ${modalCls}`);
    }
    assert.ok(CAMP_PANEL_CSS.includes('.igs-report-file-code'));
    assert.match(CAMP_PANEL_CSS, /\.igs-report-file-code\s*\{[\s\S]*?position:\s*relative;/, 'report file code must sit in normal flow to avoid overlapping top-right badges');
    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-outcome-hero::after'));

    // 2. 五色公章盖章落印动效、微震与减少动效兼容
    assert.ok(CAMP_PANEL_CSS.includes('.igs-report-stamp-btn'));
    assert.ok(CAMP_PANEL_CSS.includes('@keyframes igsStampSlam'));
    assert.ok(CAMP_PANEL_CSS.includes('@keyframes igsStampInkRing'));
    assert.ok(CAMP_PANEL_CSS.includes('.igs-report-stamp-btn.is-stamping'));
    assert.ok(CAMP_PANEL_CSS.includes('.is-stamp-shaking'));
    assert.ok(CAMP_PANEL_CSS.includes('.igs-report-closing'));
    for (const tone of ['crimson', 'amber', 'ash', 'gold', 'indigo']) {
        assert.ok(
            CAMP_PANEL_CSS.includes(`.igs-report-stamp-btn[data-stamp-tone="${tone}"]`),
            `missing stamp tone CSS: ${tone}`,
        );
    }
    assert.match(CAMP_PANEL_CSS, /\.is-stamp-shaking\[data-stamp-tone="ash"\][\s\S]*?animation:\s*none/);
    assert.match(CAMP_PANEL_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

    // 3. 探索三环分栏 / 特质徽章 / 探索度条 / 迷雾卡
    for (const expCls of [
        '.igs-exp-ring-tabs',
        '.igs-exp-trait-chip',
        '.igs-exp-progress-bar',
        '.igs-exp-fog-card',
    ]) {
        assert.ok(CAMP_PANEL_CSS.includes(expCls), `missing exploration CSS: ${expCls}`);
    }

    // 4. 二次元聚光灯新手引导样式
    for (const guideCls of [
        '.igs-guide-root',
        '.igs-guide-spotlight',
        '.igs-guide-dialog',
        '.igs-guide-portrait',
    ]) {
        assert.ok(CAMP_PANEL_CSS.includes(guideCls), `missing guide CSS: ${guideCls}`);
    }
    assert.match(CAMP_PANEL_CSS, /\.igs-guide-spotlight\s*\{[\s\S]*?z-index:\s*1;/, 'spotlight overlay must stay at z-index: 1');
    assert.match(CAMP_PANEL_CSS, /\.igs-guide-dialog\s*\{[\s\S]*?z-index:\s*20;/, 'guide dialog must sit strictly above spotlight/scrim');
});
