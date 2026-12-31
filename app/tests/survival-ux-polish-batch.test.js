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
import { createProtagonistCreatorPanel, PROTAGONIST_CREATOR_ROOT_ID, PROTAGONIST_CREATOR_STYLE_ID } from '../src/visual/survival/protagonist-creator.js';
import { buildWastelandV2Kit } from '../src/survival/sprite/kits.js';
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
    assert.match(statusHtml, /<strong>苏瑾拉你去看刚翻出的旧物件<\/strong>\s*<em>进行中<\/em>/);
    assert.match(statusHtml, /data-camp-action="open-immersive-event"[^>]*>前往<\/button>/);

    // Arsenal Chinese labels check (Item 7)
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const view = makeBaseView();
    view.preview.tech = { ...view.preview.tech, unlockedIds: [
        'mil_melee_forging', 'mil_blackpowder_incendiary', 'mil_armor_welding',
        'eng_precision_machining', 'eco_bio_fermentation',
    ] };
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
        const slots = {
            serrated_machete: '武器',
            reinforced_plate: '护甲',
            incendiary_shells: '弹药',
            emp_grenade: '器具',
            tactical_scope: '瞄具',
            field_med_kit: '支援',
        };
        for (const [gearId, label] of Object.entries(slots)) {
            const tag = armoryEl.querySelector(`[data-armory-gear-id="${gearId}"] .igs-camp-craft-head .igs-camp-tag`);
            assert.equal(tag?.textContent, label, gearId);
        }
        const txt = armoryEl.textContent || '';
        assert.match(txt, /攻击\+/);
        assert.match(txt, /防御\+/);
        assert.match(txt, /护盾\+/);
        assert.doesNotMatch(txt, /\b(weapon|armor|ammo|gadget|optic|support|atk|def|shield|crit|maxHp)\b/i, 'arsenal must not leak raw English slot or stat names');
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
        hud.setReaderLastPage(false, { messageId: 1 });
        assert.ok(dom.window.document.querySelector('.igs-sh-prologue-hunger .igs-sh-ph-meter'));
        hud.setReaderLastPage(true, { messageId: 1 });
        const dock = dom.window.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        assert.ok(dock?.querySelector('[data-sh-establish-stage="1"].igs-sh-cinema'));
        assert.equal(dom.window.document.querySelector('.igs-sh-prologue-hunger').hidden, true);
        assert.equal(dock.querySelector('[data-sh-galgame="1"]'), null);
        assert.equal(dock.getAttribute('data-layout'), 'galgame');
        assert.equal(dock.querySelector('.igs-sh-cinema .igs-sh-event-title').textContent, '建立据点');
        assert.ok(dock.querySelector('.igs-sh-cinema > img').getAttribute('src'));
        assert.equal(dock.querySelectorAll('.igs-sh-decisions .igs-sh-galgame-bar').length, 2);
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

test('Gal uses native controls and centered frosted choices; only cinema gets the full-screen backdrop and feathered decisions', () => {
    const css = getSurvivalHudCss();
    assert.doesNotMatch(WELCOME_CSS + css, /border-(?:left|inline-start)\s*:/);
    assert.doesNotMatch(WELCOME_CSS, /igs-wlc-(?:reel|start-arrow|diff-mult|status-dot|nav-btn--quiet)/);
    assert.match(WELCOME_CSS, /\.igs-wlc-start-btn::before\s*\{[^}]*width: 5px; height: 5px;/);
    assert.doesNotMatch(css, /\.igs-sh-caption|\.igs-option-bubble/);
    const mobileReader = 'html.igs-survival-active #igs-overlay:is(.igs-mode-fullscreen, .igs-mode-web)';
    for (const line of css.split('\n').filter(line => /#igs-(dialog|ctrl)-bar/.test(line))) {
        assert.ok(line.trim().startsWith(mobileReader), line);
    }
    assert.ok(css.includes(`${mobileReader} #igs-dialog-layer { box-sizing:border-box; padding:0; }`));
    assert.match(css, /\.igs-sh-galgame-choices\s*\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    assert.match(css, /#igs-status-hud \.igs-hud-metrics\s*\{[^}]*display:grid/);
    assert.match(css, /#igs-survival-event-dock-slot\[data-layout="galgame"\]\s*\{[^}]*left: 50%;[^}]*translateX\(-50%\)[^}]*width: min\(548px,/);
    assert.match(css, /\[data-sh-galgame="1"\]\) \.igs-sh-galgame-bar\s*\{[^}]*backdrop-filter: blur\(11px\) saturate\(112%\)/);
    assert.match(css, /#igs-survival-event-dock-slot:has\(\.igs-sh-cinema\),[^{}]*\{[^}]*inset: 0;[^}]*max-width: none;[^}]*background: radial-gradient/);
    assert.match(css, /\.igs-sh-cinema \.igs-sh-decisions\s*\{[^}]*display: flex;[^}]*margin-top: auto;/);
    assert.match(css, /center top \/ 96% 1px no-repeat, var\(--hair\) center bottom \/ 96% 1px no-repeat/);
    assert.match(css, /mask-image: radial-gradient\(ellipse 52% 48%/);
    assert.doesNotMatch(CAMP_PANEL_CSS, /linear-gradient\(to top,[^;]*transparent 2px|inset 0 2px 0 rgba/);
});

test('主角档案：修改姓名、体型与职业刷新雷达，保留手写简述和开局提交契约', async (t) => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const doc = dom.window.document;
    const calls = [];
    // 体格参数仅在非像素锁定套件中提供，显式覆盖旧版建档契约。
    const legacy = buildWastelandV2Kit();
    const creator = createProtagonistCreatorPanel({
        global: dom.window, onConfirmStart: (data) => calls.push(data),
        spriteProvider: { getDefaultKitId: () => legacy.kitId, getKit: () => legacy, resolveAsync: async () => null },
    });
    t.after(() => { creator.destroy(); dom.window.close(); });
    await creator.open({ difficulty: 'hard' });
    const root = doc.getElementById(PROTAGONIST_CREATOR_ROOT_ID);
    const css = doc.getElementById(PROTAGONIST_CREATOR_STYLE_ID).textContent;
    assert.doesNotMatch(css, /border-left:|background:\s*#fff\b/);
    assert.match(css, /::-webkit-scrollbar\s*\{ width: 4px; height: 4px;/);
    assert.match(css, /::-webkit-scrollbar-thumb\s*\{ background: rgba\(180,200,220,\.18\)/);
    assert.match(css, /scrollbar-color: rgba\(180,200,220,\.2\) transparent;/);
    assert.equal(root.querySelectorAll('.igs-pc-radar [data-ability]').length, 6);
    const polygon = () => root.querySelector('.igs-pc-radar-profile').getAttribute('points');
    const initial = polygon();
    for (const [field, value] of [['name', '青禾'], ['bio', '熟悉北方旧路']]) {
        const input = root.querySelector(`[data-pc-input="${field}"]`);
        input.value = value;
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    }
    root.querySelector('#igs-pc-body summary').click();
    root.querySelector('[data-pc-action="pick-build"][data-build="stocky"]').click();
    assert.ok(root.querySelector('#igs-pc-body').open);
    root.querySelector('[data-pc-action="pick-occ"][data-occ="战地医护"]').click();
    assert.notEqual(polygon(), initial);
    assert.equal(root.querySelector('[data-pc-preview-name]').textContent, '青禾');
    assert.ok(root.querySelector('[data-specialty-id]'));
    const confirm = root.querySelector('[data-pc-action="confirm"]');
    assert.equal(confirm.textContent, '确认建档 · 进入灰烬纪元');
    confirm.click();
    await Promise.resolve();
    assert.equal(calls.length, 1);
    const { difficulty, protagonist } = calls[0];
    assert.equal(difficulty, 'hard');
    assert.equal(protagonist.name, '青禾');
    assert.equal(protagonist.bio, '熟悉北方旧路');
    assert.equal(protagonist.occupation, '战地医护');
    assert.equal(protagonist.build, 'stocky');
    assert.equal(root.dataset.open, '0');
});

test('阅读舞台：不接管原生栏，末页磨砂选项保留消费门禁与决断回调，全屏战报可回看或关闭', async (t) => {
    const dom = new JSDOM(`<div id="igs-overlay"><div id="igs-ctrl-bar"></div>
        <div id="igs-dialog" data-igs-dialog-skin="wasteland-rust"><div id="igs-text"></div></div></div>`);
    const doc = dom.window.document;
    const hud = createSurvivalIgsHud({ global: dom.window, replayCampWithDrafts: async () => makeBaseView() });
    t.after(() => { hud.destroy(); dom.window.close(); });
    await hud.refresh();
    const textStyle = () => dom.window.getComputedStyle(doc.querySelector('#igs-text'));
    const originalLineHeight = textStyle().lineHeight;
    doc.documentElement.classList.add('igs-survival-active');
    assert.equal(textStyle().lineHeight, originalLineHeight);
    assert.equal(doc.querySelector('.igs-sh-caption'), null);
    assert.ok(doc.querySelector('#igs-ctrl-bar #igs-survival-toolbar-slot [data-sh-action="go-camp"]'));
    hud.setTurnPending({ status: 'generating', title: '寒潮预警' });
    assert.ok(doc.querySelector('.igs-sh-banner .igs-sh-activity-dot'));
    hud.setTurnPending(null);
    const actions = [];
    hud.setEventStageOverlay({
        mode: 'segment', targetOrdinal: 1, title: '寒潮预警',
        choices: [
            { id: 'repair', label: '封住门缝', cost: { wood: 99 } },
            { id: 'visit', label: '前往巡查', type: 'advance', intelAdvantage: true },
        ],
        onSubmitAction: (action) => actions.push(action),
    });
    hud.setReaderLastPage(false, { messageId: 1 });
    assert.equal(doc.querySelector('[data-choice-idx]'), null);
    hud.setReaderLastPage(true, { messageId: 1 });
    const dock = doc.getElementById(IGS_EVENT_DOCK_SLOT_ID);
    assert.equal(dock.querySelector('.igs-sh-cinema'), null);
    assert.equal(dock.dataset.layout, 'galgame');
    const choices = dock.querySelectorAll('[data-sh-galgame="1"] .igs-sh-galgame-bar[data-sh-action="pick-event-choice"]');
    assert.equal(choices.length, 2);
    assert.equal(choices[0].disabled, true);
    assert.equal(choices[1].dataset.adv, '1');
    choices[0].click();
    choices[1].click();
    assert.deepEqual(actions.map((a) => a.choiceId), ['visit']);
    const outcome = { title: '寒潮预警', storyOutcomeOrdinal: 1, onOpenStory: () => actions.push('story'), onClose: () => actions.push('close') };
    hud.showOutcomeModal(outcome);
    const modal = doc.querySelector('[data-sh-outcome-modal] .igs-sh-cinema');
    assert.equal(modal.querySelector('.igs-sh-event-title').textContent, '寒潮预警');
    assert.ok(modal.querySelector('img').getAttribute('src'));
    assert.doesNotMatch(modal.textContent, /[★◆⚠⚔→×]/);
    modal.querySelector('[data-sh-action="open-outcome-story"]').click();
    hud.showOutcomeModal(outcome);
    doc.querySelector('.igs-sh-decisions [data-sh-action="close-outcome-modal"]').click();
    assert.deepEqual(actions.slice(1), ['story', 'close']);
    assert.equal(doc.querySelector('[data-sh-outcome-modal]'), null);
});

test('遭遇敌情和事件结案保留全屏插画与决断，切回普通开场后撤掉暗幕', async (t) => {
    const dom = new JSDOM('<div id="igs-overlay"><div id="igs-ctrl-bar"></div></div>');
    const view = makeBaseView();
    view.snapshot.currentBody = '[igs-combat-start|渡口突袭|暴徒|normal]';
    const hud = createSurvivalIgsHud({ global: dom.window, replayCampWithDrafts: async () => view, onStartCombat() {} });
    t.after(() => { hud.destroy(); dom.window.close(); });
    await hud.refresh();
    hud.setReaderLastPage(true, { messageId: 1 });
    const dock = dom.window.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
    assert.equal(dock.querySelectorAll('.igs-sh-cinema[data-sh-combat-prompt] .igs-sh-decisions button').length, 2);
    for (const mode of ['conclusion', 'outcome', 'force-resolve-pending', 'failed']) {
        hud.setEventStageOverlay({ mode, title: '渡口突袭' });
        const cinema = dock.querySelector(`.igs-sh-cinema[data-sh-event-dock="${mode}"]`);
        assert.ok(cinema.querySelector('img').getAttribute('src'));
        assert.ok(cinema.querySelector('.igs-sh-decisions button'));
    }
    hud.setEventStageOverlay({ mode: 'opening', choices: [{ id: 'go', label: '巡查' }] });
    assert.ok(dock.querySelector('[data-sh-galgame="1"] .igs-sh-galgame-bar'));
    assert.equal(dock.querySelector('.igs-sh-cinema'), null);
});
