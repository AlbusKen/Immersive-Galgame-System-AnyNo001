import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { renderImmersiveEventStatusBarHtml } from '../src/visual/survival/camp-panel-map.js';
import { createSurvivalIgsHud, getSurvivalHudCss, IGS_EVENT_DOCK_SLOT_ID } from '../src/visual/survival/survival-igs-hud.js';
import { shelterCrestImg } from '../src/visual/survival/camp-panel-icons.js';
import { WELCOME_CSS } from '../src/visual/survival/welcome-panel.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';

function makeBaseView({ events = {}, campOverrides = {}, survivors = null } = {}) {
    const cfgRes = validateSurvivalConfig(buildSampleSurvivalConfig());
    const cfg = cfgRes.value;
    const preview = {
        started: true,
        clock: { day: 2, slot: 1, slotIndex: 1, slotName: '上午' },
        camp: {
            established: true,
            name: '白苇砖窑避难所',
            morale: 68,
            defense: 14,
            beds: 4,
            memberCount: 3,
            resources: { food: 24, water: 24, wood: 20, scrap: 18, medicine: 6, fuel: 4, alloy: 0, component: 0, chemical: 0 },
            lots: {
                'lot-core': { id: 'lot-core', zoneId: 'kiln_yard', ring: 0, unlocked: true, label: '核心火塘', building: { buildingId: 'hearth', level: 1 }, durability: 100 },
            },
            assignments: {},
            workQueue: [],
            forgedGear: [],
            tacticalBag: {},
            ...campOverrides,
        },
        survivors: {
            byId: survivors || {
                lead: { id: 'lead', name: '林野', status: 'member', roleTitle: '营长', stamina: 100, energy: 100 },
                m1: { id: 'm1', name: '苏瑾', status: 'member', roleTitle: '拾荒手', traits: ['热心', '机敏'], dims: { 好感: 20 } },
                m2: { id: 'm2', name: '陈默', status: 'member', roleTitle: '机修工', traits: ['谨慎'], dims: { 好感: 15 } },
            },
        },
        events: { byId: events, ops: [], spawnedDays: [2] },
        expeditions: { byId: {} },
        raids: { byId: {} },
        threat: { active: null, history: [] },
        chronicles: [],
        flags: { onboardingGiftClaimed: true },
    };
    return {
        ok: true,
        config: cfg,
        scope: { sessionId: 'sess-ux', branchId: 'main', headTurnId: 't-1' },
        authoritative: preview,
        preview,
        snapshot: { status: 'published', headTurnId: 't-1', turns: [{ ordinal: 1, turnId: 't-1', input: '开局', body: '[igs-scene:河岸浅滩|清晨]微风拂过浅滩。' }] },
        pendingItems: [],
        pendingRejected: [],
    };
}

test('UX-Batch 1: arsenal translates all English slot/stat keys, status bar omits 1/6段, and CSS enforces user-select:none + crisp non-Oswald resource font', async () => {
    // CSS checks (Items 7, 8, 10)
    assert.match(CAMP_PANEL_CSS, /user-select:\s*none;/, 'camp panel disables accidental drag text selection');
    assert.match(CAMP_PANEL_CSS, /:is\(input, textarea, \[contenteditable="true"\], \[contenteditable=""\]\)\s*\{\s*user-select:\s*text;/, 'inputs remain selectable');
    assert.equal(CAMP_PANEL_CSS.includes('IGS Oswald'), false, 'resource bar no longer uses blurry condensed IGS Oswald');
    assert.match(CAMP_PANEL_CSS, /\.igs-camp-craft-head strong\s*\{[^}]*white-space:\s*nowrap;/, 'arsenal titles never wrap into single-character vertical columns');

    // Status bar check (Item 5)
    const statusHtml = renderImmersiveEventStatusBarHtml({
        id: 'ev_1',
        title: '苏瑾拉你去看刚翻出的旧物件',
        badgeLabel: '苏瑾有新发现',
        phase: 'segment-ready',
        segmentIndex: 1,
        maxSegments: 6,
        engaged: true,
    });
    assert.doesNotMatch(statusHtml, /第\s*1\/6\s*段/, 'status bar must not show 第 1/6 段');
    assert.match(statusHtml, /继续观看/);

    // Arsenal Chinese labels check (Item 7)
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const view = makeBaseView();
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => view,
    });
    try {
        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        root.querySelector('[data-camp-action="toggle-drawer"][data-drawer="arsenal"]')?.click();
        await new Promise((r) => setTimeout(r, 15));
        const armoryEl = root.querySelector('[data-camp-armory-forge="1"]');
        assert.ok(armoryEl, 'armory forge section renders');
        const txt = armoryEl.textContent || '';
        assert.match(txt, /武器/);
        assert.match(txt, /护甲/);
        assert.match(txt, /弹药/);
        assert.match(txt, /器具/);
        assert.match(txt, /瞄具/);
        assert.match(txt, /支援/);
        assert.match(txt, /攻击\+/);
        assert.match(txt, /防御\+/);
        assert.match(txt, /护盾\+/);
        assert.doesNotMatch(txt, /\b(weapon|armor|ammo|gadget|optic|support|atk\+|def\+|shield\+)\b/i, 'arsenal must not leak raw English slot or stat names');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('UX-Batch 2: two-person/multi-person map events freeze ALL participants and busy-explore toast says 主角正在忙，无法进行探索', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const ev = {
        id: 'ev_pair',
        day: 2,
        expiresDay: 3,
        kind: 'npc_visit',
        status: 'active',
        title: '苏瑾拉你去看刚翻出的旧物件',
        badgeLabel: '苏瑾有新发现',
        summary: '苏瑾和陈默在河滩边翻出一个铁盒。',
        npcId: 'm1',
        npcName: '苏瑾',
        xPct: 54,
        yPct: 50,
        choices: [],
        onIgnore: { morale: -2, note: '旧物件被雨水浸坏。' },
    };
    const view = makeBaseView({ events: { ev_pair: ev } });
    const fakeSegmentRunner = {
        getState: (id) => (id === 'ev_pair' ? { id: 'ev_pair', phase: 'segment-ready', engaged: true, title: ev.title, badgeLabel: ev.badgeLabel, segments: [{ body: 'ok' }] } : null),
        listActive: () => [{ id: 'ev_pair', phase: 'segment-ready', engaged: true, title: ev.title, badgeLabel: ev.badgeLabel }],
        getProtagonistLockInfo: () => ({ id: 'ev_pair', phase: 'segment-ready', title: ev.title, badgeLabel: ev.badgeLabel }),
        subscribe: () => () => {},
    };
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => view,
        segmentRunner: fakeSegmentRunner,
    });
    try {
        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 1. Busy-lock message when attempting to explore via portal or expedition
        const busy = panel.getProtagonistBusyLock(view.preview);
        assert.equal(busy?.message, '主角正在忙，无法进行探索');

        // 2. Both protagonist ('lead') AND involved NPCs ('m1' 苏瑾, 'm2' 陈默) are frozen in phase 'event-handle'
        const roamers = [...root.querySelectorAll('[data-camp-roamer-id]')];
        const byId = new Map(roamers.map((el) => [el.getAttribute('data-camp-roamer-id'), el.getAttribute('data-phase')]));
        assert.equal(byId.get('lead'), 'event-handle', 'protagonist is frozen during event');
        assert.equal(byId.get('m1'), 'event-handle', 'primary NPC participant 苏瑾 is frozen during event');
        assert.equal(byId.get('m2'), 'event-handle', 'secondary NPC participant 陈默 mentioned in event is also frozen');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('UX-Batch 3: ignoring or expiring a map event ALWAYS pops up an outcome modal (never silently vanishes)', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const ev = {
        id: 'ev_expire_test',
        day: 2,
        expiresDay: 2,
        kind: 'urgent',
        status: 'active',
        title: '蓄水池底部泛起灰渣异味',
        badgeLabel: '水源浑浊',
        summary: '酸雨尘灰顺着铁皮檐渗进蓄水桶。',
        xPct: 48,
        yPct: 62,
        choices: [],
        onIgnore: { resources: { water: -4 }, morale: -4, note: '未及时过滤导致一桶存水报废。' },
    };
    const view = makeBaseView({ events: { ev_expire_test: ev } });
    const draftsStore = createDraftsStore({ indexedDB: null });
    const panel = createCampPanel({
        global: dom.window,
        draftsStore,
        replayCampWithDrafts: async () => view,
    });
    try {
        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // Simulate cross-day expiry (event transitions from active -> expired)
        view.preview.events.byId.ev_expire_test.status = 'expired';
        await panel.refresh();
        const modal = root.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(modal, 'expired unhandled event MUST pop up an outcome modal');
        assert.match(modal.textContent || '', /蓄水池底部泛起灰渣异味/);
        assert.match(modal.textContent || '', /未及时过滤导致一桶存水报废/);
        assert.match(modal.textContent || '', /净水 -4/);
        assert.match(modal.textContent || '', /士气 -4/);
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('UX-Batch 4: establish stage auto-appears centered on last page without terrain selector and transitions to camp before closing reader', async () => {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="igs-overlay" class="open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`);
    const callOrder = [];
    const view = makeBaseView({
        campOverrides: { established: false, terrainNote: '旧国道关口检查站' },
    });
    view.preview.flags.baseLocated = true;
    view.preview.camp.established = false;
    view.preview.camp.baseLocated = true;
    const hud = createSurvivalIgsHud({
        global: dom.window,
        replayCampWithDrafts: async () => view,
        onEstablishCamp: async (payload) => {
            callOrder.push(`establish:${payload.terrainId}`);
            return { ok: true };
        },
        onOpenCampMain: async () => {
            callOrder.push('openCamp');
            return { ok: true };
        },
        onCloseReader: async () => {
            callOrder.push('closeReader');
            return { ok: true };
        },
    });
    try {
        await hud.refresh();
        hud.setReaderLastPage(true, { messageId: 1 });
        const dock = dom.window.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        assert.ok(dock?.querySelector('[data-sh-establish-stage="1"]'), 'establish prompt appears centered on last page');
        assert.equal(dock.getAttribute('data-layout'), 'galgame');
        assert.equal(dock.querySelector('[data-sh-est="terrain"]'), null, 'no manual terrain selector');
        // 输入据点名称时仅刷新地形预览行，绝不销毁输入框本身
        const campNameInput = dock.querySelector('[data-sh-est="name"]');
        assert.ok(campNameInput, 'camp name input renders');
        campNameInput.value = '青禾渡口';
        campNameInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        assert.equal(dock.querySelector('[data-sh-est="name"]'), campNameInput, 'typing in camp name input must keep input mounted instead of wiping it');
        assert.equal(dock.querySelector('[data-sh-est-preview="1"]')?.getAttribute('data-terrain-id'), 'highway_gate');
        dock.querySelector('[data-sh-action="confirm-establish"]').click();
        await new Promise((r) => setTimeout(r, 30));
        assert.deepEqual(callOrder, ['establish:highway_gate', 'openCamp', 'closeReader'], 'opens camp BEFORE closing reader so Tavern floor never flashes');
    } finally {
        hud.destroy();
        dom.window.close();
    }
});

test('UX-Batch 5: unready events do NOT render map bubbles, top pills, or tab dots until pregeneration completes', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const ev = {
        id: 'ev_pregen_hide',
        day: 2,
        expiresDay: 3,
        kind: 'npc_visit',
        status: 'active',
        title: '苏瑾拉你去看刚翻出的旧物件',
        badgeLabel: '苏瑾有新发现',
        summary: '苏瑾在砖缝里发现了一个铁盒。',
        npcId: 'm1',
        npcName: '苏瑾',
        xPct: 54,
        yPct: 50,
        choices: [],
    };
    const view = makeBaseView({ events: { ev_pregen_hide: ev } });
    let phase = 'generating';
    let listener = null;
    const fakeSegmentRunner = {
        getState: (id) => (id === 'ev_pregen_hide'
            ? { id: 'ev_pregen_hide', phase, engaged: false, segments: phase === 'segment-ready' ? [{ body: '开篇正文' }] : [] }
            : null),
        listActive: () => [],
        getProtagonistLockInfo: () => null,
        subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
    };
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => view,
        segmentRunner: fakeSegmentRunner,
        onPregenerateImmersiveEvent: async () => ({ ok: true }),
        eventPregenDelayMs: 60000,
    });
    try {
        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.equal(root.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_pregen_hide"]'), null, 'no bubble on map while preparing');
        assert.equal(root.querySelector('[data-camp-pending-event-alert="1"]'), null, 'no top pending pill while preparing');
        assert.equal(root.querySelector('.igs-tab-event-dot'), null, 'no tab red dot while preparing');

        phase = 'segment-ready';
        if (listener) listener();
        const bubble = root.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_pregen_hide"]');
        assert.ok(bubble, 'bubble appears immediately once opening story is ready');
        assert.ok(root.querySelector('[data-camp-pending-event-alert="1"]'), 'top pill appears once ready');
        assert.ok(root.querySelector('.igs-tab-event-dot'), 'tab red dot appears once ready');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('Shelter crests retain caller dimensions and independent paint servers across panels', () => {
    const fragment = JSDOM.fragment(shelterCrestImg(20, 'small') + shelterCrestImg(48, 'large'));
    const ids = new Set();
    for (const [cls, size] of [['small', '20'], ['large', '48']]) {
        const crest = fragment.querySelector(`svg.igs-camp-art-img.${cls}`);
        assert.equal(crest.getAttribute('viewBox'), '0 0 36 36');
        assert.equal(crest.getAttribute('width'), size);
        assert.equal(crest.getAttribute('height'), size);
        assert.equal(crest.getAttribute('aria-hidden'), 'true');
        const id = crest.querySelector('linearGradient').id;
        assert.equal(crest.querySelector('path[fill]').getAttribute('fill'), `url(#${id})`);
        ids.add(id);
    }
    assert.equal(ids.size, 2);
});

test('Welcome, event choices and camp tabs use full frames instead of one-sided accents', () => {
    assert.doesNotMatch(WELCOME_CSS, /\.igs-wlc-(?:start|nav|diff)-btn[^{}]*::(?:before|after)/);
    assert.match(WELCOME_CSS, /\.igs-wlc-diff-btn\[aria-pressed="true"\]\s*\{[^}]*border-color:/);
    assert.doesNotMatch(getSurvivalHudCss(), /\.igs-sh-(?:galgame-bar|choice-btn)[^{]*\{[^}]*border-left/);
    assert.doesNotMatch(CAMP_PANEL_CSS, /linear-gradient\(to top,[^;]*transparent 2px|inset 0 2px 0 rgba/);
});
