import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createCampPanel,
    triggerReportStampClose,
} from '../src/visual/survival/camp-panel.js';
import {
    renderRingMapHtml,
    resolveInitialTerrainMapUrl,
} from '../src/visual/survival/camp-panel-map.js';
import {
    createExpeditionPanel,
    EXPEDITION_PANEL_ROOT_ID,
} from '../src/visual/survival/expedition-panel.js';
import { CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import {
    CAMP_TERRAIN_CATALOG,
    compileInitialCampTerrain,
    VALID_CAMP_TERRAIN_IDS,
} from '../src/survival/region-compiler.js';
import { createRegionDirector } from '../src/survival/region-director.js';
import {
    applyRegionDiscoverOp,
    createInitialRegionsState,
} from '../src/survival/expedition-planner.js';
import { PROTAGONIST_OCCUPATION_PROFILES } from '../src/survival/protagonist-profile.js';

function createFakeClassList(initial = '') {
    const set = new Set(String(initial || '').split(/\s+/).filter(Boolean));
    return {
        add(...tokens) {
            for (const t of tokens) if (t) set.add(String(t));
        },
        remove(...tokens) {
            for (const t of tokens) set.delete(String(t));
        },
        contains(token) {
            return set.has(String(token));
        },
        toString() {
            return Array.from(set).join(' ');
        },
    };
}

function createMiniElement(tag = 'div', doc = null) {
    const attrs = new Map();
    const listeners = new Map();
    let _innerHTML = '';
    const classList = createFakeClassList();
    const toastNode = tag === 'div' ? {
        textContent: '',
        attrs: new Map(),
        setAttribute(k, v) { this.attrs.set(String(k), String(v)); },
        getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; },
    } : null;

    const el = {
        tagName: String(tag).toUpperCase(),
        id: '',
        style: {},
        dataset: {},
        classList,
        children: [],
        parentNode: null,
        ownerDocument: doc,
        get className() { return classList.toString(); },
        set className(v) {
            const next = String(v || '').split(/\s+/).filter(Boolean);
            for (const old of classList.toString().split(/\s+/).filter(Boolean)) classList.remove(old);
            classList.add(...next);
        },
        get innerHTML() { return _innerHTML; },
        set innerHTML(v) {
            _innerHTML = String(v || '');
            if (toastNode) {
                toastNode.textContent = '';
                toastNode.setAttribute('data-show', '0');
            }
        },
        get textContent() { return _innerHTML.replace(/<[^>]+>/g, ''); },
        set textContent(v) { _innerHTML = String(v || ''); },
        setAttribute(k, v) {
            const key = String(k);
            const val = String(v);
            attrs.set(key, val);
            if (key === 'id') this.id = val;
            if (key === 'class') this.className = val;
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        removeAttribute(k) { attrs.delete(String(k)); },
        appendChild(child) {
            child.parentNode = this;
            if (!this.children.includes(child)) this.children.push(child);
            return child;
        },
        removeChild(child) {
            this.children = this.children.filter((c) => c !== child);
            if (child && child.parentNode === this) child.parentNode = null;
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
            const list = Array.from(listeners.get(type) || []);
            return Promise.all(list.map((fn) => fn(ev)));
        },
        dispatchClick(target) {
            const ev = {
                target,
                preventDefault() {},
                stopPropagation() {},
            };
            const list = Array.from(listeners.get('click') || []);
            return Promise.all(list.map((fn) => fn(ev)));
        },
        querySelector(sel) {
            if (sel === '[data-camp-toast]' && toastNode) return toastNode;
            if (sel === '[data-guide-root="1"]' || sel === '[data-guide-root]') {
                return this.children.find((c) => c.getAttribute('data-guide-root') === '1') || null;
            }
            return null;
        },
        querySelectorAll() { return []; },
        closest(selector) {
            const s = String(selector || '');
            if (s.includes('[data-camp-action]') && attrs.has('data-camp-action')) return this;
            if (s.includes('[data-exp-action]') && attrs.has('data-exp-action')) return this;
            if (s.includes('[data-guide-action]') && attrs.has('data-guide-action')) return this;
            if (s.includes('.igs-report-frosted') && this.parentNode) return this.parentNode;
            return null;
        },
        getBoundingClientRect() {
            return { left: 0, top: 0, width: 1280, height: 720 };
        },
    };
    return el;
}

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
    };
}

function createMiniGlobal() {
    const winListeners = new Map();
    const doc = {
        head: null,
        body: null,
        documentElement: null,
        defaultView: null,
        createElement(tag) { return createMiniElement(tag, doc); },
        getElementById(id) {
            const walk = (node) => {
                if (!node) return null;
                if (node.id === id) return node;
                for (const c of node.children || []) {
                    const hit = walk(c);
                    if (hit) return hit;
                }
                return null;
            };
            return walk(doc.head) || walk(doc.body) || walk(doc.documentElement);
        },
        querySelector() { return null; },
    };
    doc.head = createMiniElement('head', doc);
    doc.body = createMiniElement('body', doc);
    doc.documentElement = createMiniElement('html', doc);

    const storage = createMemoryStorage();
    const globalObj = {
        document: doc,
        localStorage: storage,
        innerWidth: 1280,
        innerHeight: 720,
        matchMedia: () => ({ matches: false }),
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, new Set());
            winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            winListeners.get(type)?.delete(fn);
        },
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
    };
    doc.defaultView = globalObj;
    return globalObj;
}

function makeActionBtn(doc, action, extraAttrs = {}, parentNode = null) {
    const btn = createMiniElement('button', doc);
    btn.setAttribute('data-camp-action', action);
    for (const [k, v] of Object.entries(extraAttrs)) {
        btn.setAttribute(k, v);
    }
    btn.parentNode = parentNode;
    return btn;
}

function createBaseR3View({
    initialTerrain = compileInitialCampTerrain({ terrainId: 'riverbank' }),
    regions = createInitialRegionsState(),
    withFullMoon = false,
    dayReports = [],
    protagonistProfile = PROTAGONIST_OCCUPATION_PROFILES.荒原斥候,
    wildVisitor = null,
    onboardingGiftClaimed = false,
} = {}) {
    const suhe = wildVisitor || {
        id: 'w_suhe',
        name: '苏禾',
        roleTitle: '流浪草药师',
        status: 'wild',
        dims: { 好感: 24, 信任: 12, 愧疚: 0 },
        stamina: 88,
        energy: 86,
        injury: 0,
        abilities: { str: 9, dex: 11, con: 10, int: 13, wis: 13, cha: 12 },
        lastPersuasionCheck: {
            ok: false,
            roll: 7,
            chaMod: 1,
            speechBonus: 2,
            affinityBonus: 1,
            offerBonus: 0,
            moraleBonus: 0,
            total: 11,
            dc: 13,
            breakdown: '1d20(7) + 魅力(+1) + 口才(+2) + 好感(+1) = 11 vs DC 13',
            failAdvice: '对方仍心存戒备（还差 2 点说服力），可先互动提升好感或备齐口粮/净水/药品筹码（+2~+3）后再来游说。',
        },
    };

    return {
        ok: true,
        scope: { chatId: 'r3_test_chat', headTurnId: 't_r3_1', sessionId: 'r3_sess' },
        config: {
            resources: [
                { id: 'food', name: '口粮' },
                { id: 'water', name: '净水' },
                { id: 'wood', name: '木材' },
                { id: 'scrap', name: '废铁' },
                { id: 'medicine', name: '药品' },
            ],
            buildings: [
                { id: 'hearth', name: '中心火塘', category: 'core', levels: [{ workerSlots: 1 }] },
                { id: 'well', name: '集水井', category: 'production', levels: [{ workerSlots: 1 }] },
                { id: 'wall', name: '木石围墙', category: 'defense', levels: [{ workerSlots: 0 }] },
            ],
            destinations: [
                { id: 'gas_station', name: '旧国道加油站', danger: 'low', travelSlots: 1, description: '加油站废墟' },
                { id: 'clinic', name: '废墟社区诊所', danger: 'medium', travelSlots: 1, description: '社区诊所遗迹' },
                { id: 'factory', name: '红砖五金厂', danger: 'medium', travelSlots: 2, description: '旧五金厂房' },
                { id: 'depot', name: '高架下货运站', danger: 'high', travelSlots: 2, description: '高架桥货运场' },
                { id: 'radio_tower', name: '北坡信号铁塔', danger: 'high', travelSlots: 2, description: '无线电发射塔' },
            ],
        },
        snapshot: { status: 'ready', turns: [] },
        pendingItems: [],
        pendingRejected: [],
        preview: {
            era: 1,
            flags: { onboardingGiftClaimed },
            clock: { day: 4, slot: 0, slotName: '清晨', totalSlots: 12 },
            regions,
            startConfig: {
                seed: 'r3_seed',
                protagonist: {
                    name: '林野',
                    occupation: protagonistProfile.occupation,
                    abilities: { ...protagonistProfile.abilities },
                    specialties: protagonistProfile.specialties.map((s) => ({ ...s })),
                    profileSummary: protagonistProfile.profileSummary,
                },
            },
            camp: {
                established: true,
                name: '灰脊哨所',
                morale: 68,
                defense: 24,
                beds: 4,
                memberCount: 2,
                initialTerrain,
                resources: { food: 16, water: 16, wood: 14, scrap: 10, medicine: 3 },
                assignments: {},
                workQueue: [],
                lots: {
                    'lot-core': {
                        id: 'lot-core',
                        zoneId: 'kiln_yard',
                        ring: 0,
                        unlocked: true,
                        label: '中心火塘',
                        building: { buildingId: 'hearth', level: 1 },
                        durability: 60,
                    },
                    'lot-1a': {
                        id: 'lot-1a',
                        zoneId: 'kiln_yard',
                        ring: 1,
                        unlocked: true,
                        label: '东侧空地',
                        building: null,
                        durability: 100,
                    },
                },
            },
            survivors: {
                byId: {
                    lead: {
                        id: 'lead',
                        name: '林野',
                        roleTitle: protagonistProfile.occupation,
                        status: 'member',
                        stamina: 92,
                        energy: 90,
                        injury: 0,
                        abilities: { ...protagonistProfile.abilities },
                        specialties: protagonistProfile.specialties.map((s) => ({ ...s })),
                        profileSummary: protagonistProfile.profileSummary,
                    },
                    m1: {
                        id: 'm1',
                        name: '林岚',
                        roleTitle: '营地斥候',
                        status: 'member',
                        dims: { 好感: 42, 信任: 38, 愧疚: 0 },
                        stamina: 84,
                        energy: 82,
                        injury: 0,
                    },
                    [suhe.id]: suhe,
                },
            },
            expeditions: { byId: {} },
            quests: {
                order: ['q_test_1'],
                byId: {
                    q_test_1: {
                        id: 'q_test_1',
                        title: '失踪无线电员',
                        status: 'active',
                        currentStepIndex: 0,
                        steps: [
                            {
                                id: 's1',
                                markerId: 'clue_m1',
                                zoneId: 'kiln_yard',
                                markerLabel: '破损电台残骸',
                                discovered: false,
                                discoveryText: '在残骸里翻出了标注频段的油纸地图。',
                                hint: '沿频段追踪北坡废墟。',
                            },
                        ],
                    },
                },
            },
            milestones: withFullMoon
                ? {
                    fullMoonCleared: true,
                    fullMoonDay: 28,
                    fullMoonSummary: { memberCount: 4, defense: 45, morale: 78, raidsRepelled: 3, cornerstonesCount: 2 },
                }
                : {},
            chronicles: [],
            dayReports,
        },
    };
}

test('R3-UI-1: 5 类汇报弹窗全部移除右上关闭按钮，套用磨砂档案风与五色公章按钮，并验证落印动效/防重入/素灰不震动', async () => {
    const globalObj = createMiniGlobal();
    // 1. 直接单测 triggerReportStampClose（朱红震动 + 防重入 vs 素灰不震动）
    const crimsonModal = createMiniElement('div', globalObj.document);
    const crimsonBtn = makeActionBtn(globalObj.document, 'close-event-outcome', { 'data-stamp-tone': 'crimson' }, crimsonModal);
    let crimsonDone = 0;
    const firstAccepted = triggerReportStampClose(crimsonBtn, crimsonModal, () => { crimsonDone += 1; }, {
        closeDelayMs: 15,
        finishDelayMs: 30,
        globalObj,
    });
    const dupAccepted = triggerReportStampClose(crimsonBtn, crimsonModal, () => { crimsonDone += 1; }, {
        closeDelayMs: 15,
        finishDelayMs: 30,
        globalObj,
    });
    assert.equal(firstAccepted, true);
    assert.equal(dupAccepted, false, 'duplicate click during stamping must be blocked');
    assert.equal(crimsonBtn.classList.contains('is-stamping'), true);
    assert.equal(crimsonModal.classList.contains('is-stamp-shaking'), true);
    assert.equal(crimsonDone, 0, 'callback waits for stamp animation');
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(crimsonModal.classList.contains('igs-report-closing'), true);
    assert.equal(crimsonDone, 1, 'callback runs once after stamp animation');

    const ashModal = createMiniElement('div', globalObj.document);
    const ashBtn = makeActionBtn(globalObj.document, 'close-death-modal', { 'data-stamp-tone': 'ash' }, ashModal);
    let ashDone = 0;
    triggerReportStampClose(ashBtn, ashModal, () => { ashDone += 1; }, {
        closeDelayMs: 10,
        finishDelayMs: 25,
        globalObj,
    });
    assert.equal(ashBtn.classList.contains('is-stamping'), true);
    assert.equal(ashModal.classList.contains('is-stamp-shaking'), false, 'ash death modal must never shake');
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(ashDone, 1);

    // 2. 在完整 createCampPanel 内验证全部 5 类汇报弹窗 DOM 结构与交互
    let dayAdvanced = false;
    const view = createBaseR3View({
        withFullMoon: true,
        onboardingGiftClaimed: true,
        dayReports: [],
    });
    const draftsStore = {
        async enqueueOp(_scope, op) {
            if (op.op === 'clock') {
                dayAdvanced = true;
                view.preview.clock.day = 5;
                view.preview.dayReports = [
                    {
                        settledDay: 4,
                        nextDay: 5,
                        resourceDeltas: { food: -2, water: 3 },
                        resourcesAfter: { food: 14, water: 19 },
                        morale: { before: 68, after: 64, breakdown: [{ label: '寒夜消耗', delta: -4 }] },
                        consume: { shortages: [] },
                        injury: {
                            byMember: [],
                            healed: [],
                            deaths: [{ survivorId: 'm_old', name: '老周', reason: 'burnout' }],
                        },
                    },
                ];
            }
            return { ok: true, id: 'd_1' };
        },
        async removeOp() { return { ok: true }; },
    };

    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore,
        reportStampTiming: { closeDelayMs: 10, finishDelayMs: 25 },
    });

    await panel.open({ allowLocked: true });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);

    // ① 事件/威胁结案报告 (crimson)
    panel.showEventOutcomeModal({
        kind: 'event',
        title: '夜雾防线排查',
        badgeLabel: '处置落定',
        outcomeText: '成功修补了东墙缺口。',
    });
    assert.match(root.innerHTML, /data-camp-event-outcome-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-outcome-modal igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>FILE \/\/ DAY-04 · 灰脊哨所/);
    assert.match(root.innerHTML, /igs-report-stamp-btn[^>]*data-camp-action="close-event-outcome"[^>]*data-stamp-tone="crimson"/);
    assert.match(root.innerHTML, /已阅 · 归档/);
    assert.ok(!root.innerHTML.includes('点击批阅'), 'stamp button must not render redundant sub-label 点击批阅');
    assert.ok(!root.innerHTML.includes('data-camp-action="close-event-outcome">× 关闭<'), 'event outcome modal must not render top-right close button');

    // 点击朱红公章触发 .is-stamping 并自动收起弹窗
    const stampCloseBtn = makeActionBtn(globalObj.document, 'close-event-outcome', { 'data-stamp-tone': 'crimson' });
    await root.dispatchClick(stampCloseBtn);
    assert.equal(stampCloseBtn.classList.contains('is-stamping'), true);
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(!root.innerHTML.includes('data-camp-event-outcome-modal="1"'), 'event outcome modal should close after stamp finishes');

    // ② & ③ 推进跨日依次串行触发同伴阵亡讣告 (ash) -> 黎明结算简报 (amber)
    const advanceBtn = makeActionBtn(globalObj.document, 'clock-advance', { 'data-steps': '4', 'data-reason': '结束今日' });
    await root.dispatchClick(advanceBtn);
    assert.equal(dayAdvanced, true);
    // 先呈现同伴阵亡减员讣告 (ash)
    assert.match(root.innerHTML, /data-camp-death-modal="1"/);
    assert.match(root.innerHTML, /igs-death-modal igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>OBIT \/\/ DAY-05 · 灰脊哨所/);
    assert.match(root.innerHTML, /igs-report-stamp-btn[^>]*data-camp-action="close-death-modal"[^>]*data-stamp-tone="ash"/);
    assert.match(root.innerHTML, /追悼 · 录档/);

    // 盖章封存讣告后串行进入黎明结算简报 (amber)
    await root.dispatchClick(makeActionBtn(globalObj.document, 'close-death-modal', { 'data-stamp-tone': 'ash' }));
    await new Promise((r) => setTimeout(r, 40));

    assert.match(root.innerHTML, /data-camp-daily-report-modal="1"/);
    assert.match(root.innerHTML, /igs-daily-report-modal igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>DAWN \/\/ DAY-05 · 灰脊哨所/);
    assert.match(root.innerHTML, /igs-report-stamp-btn[^>]*data-camp-action="close-daily-report"[^>]*data-stamp-tone="amber"/);
    assert.match(root.innerHTML, /签收 · 启程/);
    assert.match(root.innerHTML, /一键抢修受损设施 \(1\)/);
    assert.ok(!root.innerHTML.includes('data-camp-action="close-daily-report">× 收起<'), 'daily report modal must not render top-right close button');

    await root.dispatchClick(makeActionBtn(globalObj.document, 'close-daily-report', { 'data-stamp-tone': 'amber' }));
    await new Promise((r) => setTimeout(r, 40));

    // ④ 满月破围战报 (gold)
    await root.dispatchClick(makeActionBtn(globalObj.document, 'open-full-moon-modal'));
    assert.match(root.innerHTML, /data-camp-fullmoon-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-fullmoon-modal igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>ACT-I \/\/ DAY-28 · 灰脊哨所/);
    assert.match(root.innerHTML, /igs-report-stamp-btn[^>]*data-camp-action="dismiss-full-moon"[^>]*data-stamp-tone="gold"/);
    assert.match(root.innerHTML, /嘉奖 · 记功/);
    assert.ok(!root.innerHTML.includes('data-camp-action="dismiss-full-moon">× 关闭<'), 'fullmoon modal must not render top-right close button');
    await root.dispatchClick(makeActionBtn(globalObj.document, 'dismiss-full-moon', { 'data-stamp-tone': 'gold' }));
    await new Promise((r) => setTimeout(r, 40));

    // ⑤ 线索发现简报 (indigo)（切至布防图纸态即时触发线索勘查，避免等待 240ms 漫步动画）
    await root.dispatchClick(makeActionBtn(globalObj.document, 'switch-map-mode', { 'data-mode': 'desk' }));
    await root.dispatchClick(makeActionBtn(globalObj.document, 'inspect-clue', {
        'data-quest-id': 'q_test_1',
        'data-step-id': 's1',
        'data-clue-x': '50',
        'data-clue-y': '50',
    }));
    assert.match(root.innerHTML, /data-camp-clue-modal="1"/);
    assert.match(root.innerHTML, /igs-clue-modal-card igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>INTEL \/\/ DAY-05 · 灰脊哨所/);
    assert.match(root.innerHTML, /igs-report-stamp-btn[^>]*data-camp-action="dismiss-clue-notice"[^>]*data-stamp-tone="indigo"/);
    assert.match(root.innerHTML, /情报 · 入卷/);

    panel.destroy();
});

test('R3-UI-2: 营地首入自动拉起 6 步聚光灯引导并派发 onboarding-gift，顶栏不常驻「? 引导」按钮', async () => {
    const globalObj = createMiniGlobal();
    const guideStorage = createMemoryStorage();
    const enqueuedOps = [];
    const view = createBaseR3View({ onboardingGiftClaimed: false });
    const draftsStore = {
        async enqueueOp(_scope, op) {
            enqueuedOps.push(op);
            if (op.op === 'onboarding-gift') {
                view.preview.flags.onboardingGiftClaimed = true;
                view.preview.camp.resources.food += Number(op.resources?.food) || 0;
                view.preview.camp.resources.water += Number(op.resources?.water) || 0;
            }
            return { ok: true, id: `op_${enqueuedOps.length}` };
        },
        async removeOp() { return { ok: true }; },
    };

    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore,
        guideStorage,
        guideStampDelayMs: 0,
    });

    await panel.open({ allowLocked: true });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);
    assert.ok(!root.innerHTML.includes('data-camp-action="replay-onboarding-guide"'), 'top bar must not render permanent replay-onboarding-guide button');
    assert.ok(!root.innerHTML.includes('? 引导'), 'top bar must not render ? 引导 button UI');

    // 首次进入自动挂载引导层并展示非主角同伴「林岚」
    const guideOverlay = root.children.find((c) => c.getAttribute('data-guide-root') === '1');
    assert.ok(guideOverlay, 'first open should auto-start onboarding guide overlay');
    assert.equal(guideOverlay.getAttribute('data-step-id'), 'hearth');
    assert.match(guideOverlay.innerHTML, /林岚/);

    // 连续点击 5 次下一步到达第 6 步
    const makeGuideClickTarget = (act) => {
        const t = createMiniElement('button', globalObj.document);
        t.setAttribute('data-guide-action', act);
        t.dataset.guideAction = act;
        return t;
    };
    for (let i = 0; i < 5; i += 1) {
        await guideOverlay.dispatchEvent('click', {
            target: makeGuideClickTarget('next'),
            preventDefault() {},
            stopPropagation() {},
        });
    }
    assert.equal(guideOverlay.getAttribute('data-step-id'), 'advance');
    assert.match(guideOverlay.innerHTML, /签收 · 领取启程行囊/);

    // 完成第 6 步落印，触发 onboarding-gift(口粮+2 净水+2)
    await guideOverlay.dispatchEvent('click', {
        target: makeGuideClickTarget('complete'),
        preventDefault() {},
        stopPropagation() {},
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.ok(
        enqueuedOps.some((op) => op.op === 'onboarding-gift' && op.resources?.food === 2 && op.resources?.water === 2),
        `completing guide must enqueue onboarding-gift { food: 2, water: 2 }, got: ${JSON.stringify(enqueuedOps)}`,
    );
    assert.equal(root.children.find((c) => c.getAttribute('data-guide-root') === '1'), undefined, 'guide overlay removed after completion');

    panel.destroy();
    assert.equal(root.children.find((c) => c.getAttribute('data-guide-root') === '1'), undefined, 'destroy must clean up onboarding guide');
});

test('R3-UI-3: 探索页默认显示 2 近郊起点、三环胶囊、特质/探索度/首探富矿与磨砂迷雾卡，破译新区域弹出靛蓝盖章简报', async () => {
    const globalObj = createMiniGlobal();
    const regions = createInitialRegionsState();
    regions.pendingClues = 1;
    const view = createBaseR3View({ regions, onboardingGiftClaimed: true });
    const enqueuedOps = [];

    const draftsStore = {
        async enqueueOp(_scope, op) {
            enqueuedOps.push(op);
            if (op.op === 'region-discover') {
                applyRegionDiscoverOp(view.preview, op);
            }
            return { ok: true, id: `op_${enqueuedOps.length}` };
        },
        async removeOp() { return { ok: true }; },
    };

    const regionDirector = createRegionDirector();
    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore,
        regionDirector,
        reportStampTiming: { closeDelayMs: 10, finishDelayMs: 20 },
    });

    await panel.open({ allowLocked: true, tab: 'expedition' });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);

    // 1. 默认仅显示 2 近郊起点（gas_station + clinic），不铺满 5 项
    const initialCards = root.innerHTML.match(/data-dest-card="[^"]+"/g) || [];
    assert.equal(initialCards.length, 2, `should only render 2 starter Ring 1 destinations initially, got: ${initialCards.join(', ')}`);
    assert.ok(root.innerHTML.includes('data-dest-card="gas_station"'));
    assert.ok(root.innerHTML.includes('data-dest-card="clinic"'));
    assert.ok(!root.innerHTML.includes('data-dest-card="radio_tower"'));

    // 2. 三环筛选胶囊（Ring 1 已解锁，Ring 2/3 带锁禁用）、首探富矿角标、探索度条与磨砂迷雾卡
    assert.match(root.innerHTML, /class="igs-exp-ring-tabs"/);
    assert.match(root.innerHTML, /data-ring="1"[^>]*data-locked="0"/);
    assert.match(root.innerHTML, /data-ring="2"[^>]*data-locked="1"[^>]*disabled/);
    assert.match(root.innerHTML, /data-ring="3"[^>]*data-locked="1"[^>]*disabled/);
    assert.match(root.innerHTML, /✨ 首探富矿 ×1\.4/);
    assert.match(root.innerHTML, /class="igs-exp-progress-bar"/);
    assert.match(root.innerHTML, /class="igs-exp-fog-card"/);
    assert.match(root.innerHTML, /线索 1/);
    assert.match(root.innerHTML, /破译新区域/);
    assert.ok(!root.innerHTML.includes('已截获 1 条废土坐标线索'), 'fog card must omit verbose instruction paragraph');

    // 3. 点击「破译勘探新区域」生成合法 region-discover op 并弹出磨砂靛蓝盖章简报
    await root.dispatchClick(makeActionBtn(globalObj.document, 'discover-new-region', { 'data-ring': '1' }));
    const discoverOp = enqueuedOps.find((o) => o.op === 'region-discover');
    assert.ok(discoverOp && discoverOp.region && discoverOp.region.id, 'must enqueue valid region-discover op');

    assert.match(root.innerHTML, /data-camp-region-discovery-modal="1"/);
    assert.match(root.innerHTML, /新区域勘探简报/);
    assert.match(root.innerHTML, /igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>RECON-R1/);
    assert.match(root.innerHTML, /igs-report-stamp-btn[^>]*data-camp-action="dismiss-region-discovery"[^>]*data-stamp-tone="indigo"/);
    assert.match(root.innerHTML, /情报 · 入卷/);

    // 新区域已出现在探索列表并渲染特质徽章
    const cardsAfterDiscover = root.innerHTML.match(/data-dest-card="[^"]+"/g) || [];
    assert.equal(cardsAfterDiscover.length, 3, 'discovered region should appear as 3rd destination card');
    assert.match(root.innerHTML, /class="igs-exp-trait-chip"/);

    // 同步验证独立 expedition-panel.js 也走 getAvailableDestinations
    const expPanel = createExpeditionPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore,
    });
    await expPanel.open();
    const expRoot = globalObj.document.getElementById(EXPEDITION_PANEL_ROOT_ID);
    const expPanelCards = expRoot.innerHTML.match(/data-dest-card="[^"]+"/g) || [];
    assert.equal(expPanelCards.length, 3, 'expedition-panel must unify destinations through getAvailableDestinations (2 starter + 1 discovered)');

    expPanel.destroy();
    panel.destroy();
});

test('R3-UI-4: 7 套双态地形底图精确映射，成员页展示主角擅长项与在野访客魅力/口才游说骰点明细', async () => {
    // 1. 验证全部 7 套初始地形 Oil + Desk 双态映射互不撞图
    const oilUrls = new Set();
    const deskUrls = new Set();
    for (const tid of VALID_CAMP_TERRAIN_IDS) {
        const terrain = CAMP_TERRAIN_CATALOG[tid];
        const oilUrl = resolveInitialTerrainMapUrl(terrain, 'oil', 'dusk');
        const deskUrl = resolveInitialTerrainMapUrl(terrain, 'desk', 'dusk');
        assert.ok(oilUrl && oilUrl.endsWith('.webp'), `${tid} oil url must resolve to webp: ${oilUrl}`);
        assert.ok(deskUrl && deskUrl.endsWith('.webp'), `${tid} desk url must resolve to webp: ${deskUrl}`);
        assert.notEqual(oilUrl, deskUrl, `${tid} oil and desk URLs must differ`);
        oilUrls.add(oilUrl);
        deskUrls.add(deskUrl);
    }
    assert.equal(oilUrls.size, 7, 'all 7 initial terrains must map to 7 distinct Oil WebP maps');
    assert.equal(deskUrls.size, 7, 'all 7 initial terrains must map to 7 distinct Desk WebP maps');

    const riverTerrain = compileInitialCampTerrain({ terrainId: 'riverbank' });
    assert.match(resolveInitialTerrainMapUrl(riverTerrain, 'oil'), /zone-river-oil\.webp/);
    assert.match(resolveInitialTerrainMapUrl(riverTerrain, 'desk'), /zone-river-desk\.webp/);

    // 2. 验证 2.5D 地图渲染按 camp.initialTerrain 切换底图 + 实景态清爽无双切控件/无重复地形条/无工程图例
    const view = createBaseR3View({
        initialTerrain: riverTerrain,
        onboardingGiftClaimed: true,
    });
    const oilMapHtml = renderRingMapHtml({
        camp: view.preview.camp,
        config: view.config,
        survivors: view.preview.survivors,
        clock: view.preview.clock,
        viewMode: 'oil',
    });
    assert.match(oilMapHtml, /zone-river-oil\.webp/);
    assert.match(oilMapHtml, /data-initial-terrain="riverbank"/);
    assert.match(oilMapHtml, /data-lot-id="lot-core"/);
    assert.ok(!oilMapHtml.includes('igs-camp-mode-switch'), 'map must remove top-left mode switch');
    assert.ok(!oilMapHtml.includes('igs-zone-biome-strip'), 'map must remove duplicate biome strip');
    assert.ok(!oilMapHtml.includes('igs-camp-map-legend'), 'oil real-scene view must hide blueprint legend');
    assert.ok(!oilMapHtml.includes('igs-camp-heatmap-switch'), 'oil real-scene view must hide heatmap controls');

    const deskMapHtml = renderRingMapHtml({
        camp: view.preview.camp,
        config: view.config,
        survivors: view.preview.survivors,
        clock: view.preview.clock,
        viewMode: 'desk',
    });
    assert.match(deskMapHtml, /zone-river-desk\.webp/);
    assert.ok(!deskMapHtml.includes('igs-camp-mode-switch'), 'desk view must also not render duplicate top-left mode switch');
    assert.ok(!deskMapHtml.includes('igs-zone-biome-strip'), 'desk view must not render duplicate biome strip');
    assert.match(deskMapHtml, /igs-camp-map-legend/, 'desk blueprint view renders engineering legend');
    assert.match(deskMapHtml, /igs-camp-heatmap-switch/, 'desk blueprint view renders heatmap switcher');

    // 3. 验证默认实景(oil) + 顶栏「建设」按钮一键切入布防图纸(desk)与再点/点「据点」回到实景，以及成员页精简注释
    const globalObj = createMiniGlobal();
    // 即使旧缓存残留 desk，打开营地也默认进入据点实景 (oil)
    globalObj.localStorage.setItem('igs_surv_camp_view_mode_v1', 'desk');
    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore: {
            async enqueueOp() { return { ok: true, id: 'd_1' }; },
            async removeOp() { return { ok: true }; },
        },
    });

    await panel.open({ allowLocked: true });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);
    assert.equal(panel.getState().mapViewMode, 'oil', 'camp panel must default to oil real-scene view');
    assert.match(root.innerHTML, /data-view-mode="oil"/);
    assert.match(root.innerHTML, /data-camp-tab-mode="oil"[^>]*data-active="1"[\s\S]*?<span>据点<\/span>/);
    assert.match(root.innerHTML, /data-camp-tab-mode="desk"[^>]*data-active="0"[\s\S]*?<span>建设<\/span>/);
    assert.ok(!root.innerHTML.includes('igs-camp-mode-switch'), 'rendered camp view must not include legacy mode switch');
    assert.ok(!root.innerHTML.includes('igs-zone-biome-strip'), 'rendered camp view must not include duplicate biome strip');

    // 点击顶栏「建设」切入布防图纸 (desk)
    await root.dispatchClick(makeActionBtn(globalObj.document, 'switch-tab', { 'data-tab': 'build', 'data-camp-tab-mode': 'desk' }));
    assert.equal(panel.getState().mapViewMode, 'desk', 'clicking top-bar 建设 must switch to desk blueprint mode');
    assert.match(root.innerHTML, /data-view-mode="desk"/);
    assert.match(root.innerHTML, /data-camp-tab-mode="desk"[^>]*data-active="1"/);

    // 再次点击「建设」丝滑切回实景 (oil)
    await root.dispatchClick(makeActionBtn(globalObj.document, 'switch-tab', { 'data-tab': 'build', 'data-camp-tab-mode': 'desk' }));
    assert.equal(panel.getState().mapViewMode, 'oil', 'clicking 建设 again must toggle back to oil view');

    // 再切到建设后点「据点」回到实景 (oil)
    await root.dispatchClick(makeActionBtn(globalObj.document, 'switch-tab', { 'data-tab': 'build', 'data-camp-tab-mode': 'desk' }));
    assert.equal(panel.getState().mapViewMode, 'desk');
    await root.dispatchClick(makeActionBtn(globalObj.document, 'switch-tab', { 'data-tab': 'build', 'data-camp-tab-mode': 'oil' }));
    assert.equal(panel.getState().mapViewMode, 'oil', 'clicking 据点 must return to oil view');

    // 切到成员页校验精简 UI
    await root.dispatchClick(makeActionBtn(globalObj.document, 'switch-tab', { 'data-tab': 'survivors' }));

    // 顶栏展示初始地形徽章（特质详情收进 title 悬浮提示）
    assert.match(root.innerHTML, /data-camp-terrain-pill="riverbank"[^>]*title="[^"]*集水井产出 \+25%[^"]*"[^>]*>🏞️ 河岸净水滩<\/span>/);
    // 主角擅长项与档案摘要
    assert.match(root.innerHTML, /data-surv-specialties="lead"/);
    assert.match(root.innerHTML, /荒原侦察 · 探索遇人\/线索发现 \+20%/);
    assert.match(root.innerHTML, /data-surv-profile-summary="lead"/);
    // 在野访客精简单行 DC 标签（移除冗余双行 recruit-cost）、筹码游说按钮与上次骰点明细
    assert.ok(!root.innerHTML.includes('data-camp-recruit-cost="1"'), 'redundant recruit cost line must be moved into button title');
    assert.match(root.innerHTML, /data-camp-recruit-persuasion="w_suhe">DC 13 · 魅力 \+1/);
    assert.match(root.innerHTML, /data-camp-action="recruit-survivor-offer"[^>]*data-survivor-id="w_suhe"/);
    assert.match(root.innerHTML, /data-camp-persuasion-result="w_suhe"/);
    assert.match(root.innerHTML, /1d20\(7\) \+ 魅力\(\+1\) \+ 口才\(\+2\) \+ 好感\(\+1\) = 11 vs DC 13/);
    assert.match(root.innerHTML, /还差 2 点说服力/);

    panel.destroy();
});

test('R3-UI-5: 特殊事件弹窗改「提交行动」且去右上关闭，威胁抵近弹窗升级磨砂大图风并清除冗余注释与括号说明', async () => {
    const globalObj = createMiniGlobal();
    const view = createBaseR3View({ onboardingGiftClaimed: true });
    view.preview.events = {
        byId: {
            ev_test_clean: {
                id: 'ev_test_clean',
                title: '铁丝网外的敲击声',
                kind: 'urgent',
                status: 'active',
                day: 4,
                summary: '夜色下有人敲击东侧铁丝网请求进营。',
                storyLead: '冷风穿过铁丝网，几道模糊的身影停在火光边缘。',
                choices: [{ id: 'c1', label: '开栅盘问', hint: '稳妥查验' }],
            },
        },
    };
    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore: {
            async enqueueOp() { return { ok: true, id: 'd_1' }; },
            async removeOp() { return { ok: true }; },
        },
        onSubmitCustomEventAction: async () => ({ ok: true }),
    });

    await panel.open({ allowLocked: true });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);

    // 1. 打开特殊事件弹窗：输入框按钮为「提交行动」、保留「亲赴现场」、无右上「× 关闭」
    await root.dispatchClick(makeActionBtn(globalObj.document, 'open-special-event', { 'data-event-id': 'ev_test_clean' }));
    assert.match(root.innerHTML, /data-camp-event-modal="1"/);
    assert.match(root.innerHTML, /data-camp-action="resolve-special-event-custom"[^>]*>提交行动</);
    assert.ok(!root.innerHTML.includes('>亲自处置<'), 'custom event button must be renamed from 亲自处置 to 提交行动');
    assert.match(root.innerHTML, /data-camp-action="trigger-special-event"[^>]*>[^<]*亲赴现场/);
    assert.ok(!root.innerHTML.includes('data-camp-action="close-special-event">× 关闭<'), 'event modal must not render duplicate top-right × 关闭 button');
    assert.match(root.innerHTML, /data-camp-action="close-special-event">稍后</);
    await root.dispatchClick(makeActionBtn(globalObj.document, 'close-special-event'));

    // 2. 触发未知威胁抵近大弹窗：磨砂暗岩玻璃 + 顶部战事氛围 WebP 大图 + 无红盒预警/无 5 药丸/无右上关闭/无括号说明
    view.preview.threat = {
        active: {
            id: 'thr_unknown_clean',
            title: '未知异常动静',
            omen: '荒原深处传来沉闷引擎轰鸣与铁链拖曳声，迫近北侧哨线。',
            severity: 20,
            intelLevel: 0,
            maxIntel: 3,
            countdownSlots: 0,
            status: 'arrived',
            isCombatThreat: true,
            cluesFound: [],
        },
        history: [],
    };
    await panel.refresh();
    await root.dispatchClick(makeActionBtn(globalObj.document, 'open-threat-arrival-modal'));
    assert.match(root.innerHTML, /data-camp-threat-arrival-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-outcome-modal igs-report-frosted igs-threat-arrival-modal/);
    assert.match(root.innerHTML, /igs-camp-outcome-hero-img/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>ALERT \/\/ DAY-04 · 灰脊哨所/);
    assert.match(root.innerHTML, /⚡ 威胁抵近/);
    assert.match(root.innerHTML, /防线 24 · 情报 0\/3/);
    assert.ok(!root.innerHTML.includes('data-threat-modal-forecast="1"'), 'threat arrival modal must remove red forecast box');
    assert.ok(!root.innerHTML.includes('igs-threat-arrival-meta'), 'threat arrival modal must remove 5 cluttered status pills');
    assert.ok(!root.innerHTML.includes('data-camp-action="dismiss-threat-arrival-modal"'), 'threat arrival modal must remove top-right close button');
    assert.match(root.innerHTML, /data-camp-action="defer-threat-arrival-modal"[^>]*>暂缓整备</);
    assert.match(root.innerHTML, /data-camp-action="resolve-threat-check"[^>]*>策略周旋</);
    assert.match(root.innerHTML, /data-camp-action="encounter-threat"[^>]*>⚔️ 直面迎战</);
    assert.ok(!root.innerHTML.includes('（进入备战抽屉）') && !root.innerHTML.includes('（卡牌战/遭遇）'), 'threat arrival buttons must omit parenthetical notes');

    panel.destroy();
});

test('R3-UI-6: 英文资源名彻底中文化(无 fuel1 裸露)，特殊事件与废土基石/幸存者互动/过往剧情/Game Over 全量弹窗统一磨砂玻璃与羽化头图质感', async () => {
    const globalObj = createMiniGlobal();
    const view = createBaseR3View({ onboardingGiftClaimed: true });
    view.preview.camp.resources = { food: 16, water: 16, wood: 14, scrap: 1, medicine: 0, fuel: 0, alloy: 0 };
    view.preview.camp.lots['lot-1a'] = {
        id: 'lot-1a',
        zoneId: 'kiln_yard',
        ring: 1,
        unlocked: true,
        label: '东侧空地',
        building: { buildingId: 'well', level: 1 },
        durability: 100,
    };
    view.preview.events = {
        byId: {
            ev_linlan_burn: {
                id: 'ev_linlan_burn',
                title: '林岚袖口的灼痕',
                kind: 'npc_visit',
                npcId: 'm1',
                status: 'active',
                day: 4,
                aiGenerated: true,
                summary: '林岚在检修燃油炉时被火星烫伤袖口，神色有些凝重。',
                storyLead: '火塘余烬微亮，林岚垂手按住焦黑的袖口，空气里飘着淡淡焦糊与机油味。',
                choices: [
                    {
                        id: 'c_repair',
                        label: '拆换炉膛密封圈',
                        desc: '用废铁与燃料彻底检修炉体，杜绝隐患。',
                        cost: { scrap: 2, fuel: 1, alloy: 1, component: 1, chemical: 1, core_cell: 1, parts: 2, ammo: 1 },
                    },
                    {
                        id: 'c_talk',
                        label: '先帮她清理烫伤',
                        desc: '不消耗额外工料，安抚情绪。',
                        cost: {},
                    },
                ],
            },
        },
    };
    view.snapshot.turns = [
        { ordinal: 1, input: '开局', body: '[igs-scene:灰脊哨所|清晨]雾气散开，火塘重新燃起。' },
    ];

    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => view,
        draftsStore: {
            async enqueueOp() { return { ok: true, id: 'd_1' }; },
            async removeOp() { return { ok: true }; },
        },
        spriteProvider: {
            async resolveAsync(name) {
                if (name === '林岚') return { url: 'https://cdn.example.test/linlan.webp' };
                return null;
            },
        },
        onSubmitCustomEventAction: async () => ({ ok: true }),
        onOpenReader: () => {},
    });

    await panel.open({ allowLocked: true });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);

    // 1. 特殊事件抉择弹窗：磨砂玻璃 + 羽化氛围头图 + 人物侧影 + 彻底中文化资源消耗 + 无（物资不足）括号 + 提交行动/亲赴现场 + 无右上关闭
    await root.dispatchClick(makeActionBtn(globalObj.document, 'open-special-event', { 'data-event-id': 'ev_linlan_burn' }));
    assert.match(root.innerHTML, /data-camp-event-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-outcome-modal igs-report-frosted igs-camp-event-modal/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>EVENT \/\/ DAY-04 · 灰脊哨所/);
    assert.match(root.innerHTML, /igs-camp-outcome-hero" data-has-portrait="1"/);
    assert.match(root.innerHTML, /igs-camp-outcome-hero-img/);
    assert.match(root.innerHTML, /igs-camp-event-hero-portrait[\s\S]*?linlan\.webp/);
    assert.match(root.innerHTML, /耗 废铁2 · 燃料1 · 精炼钢材1 · 精密零件1 · 化工原料1 · 能源核1 · 零件2 · 弹药1/);
    for (const leaked of ['fuel1', 'alloy1', 'component1', 'chemical1', 'core_cell1', 'parts2', 'ammo1']) {
        assert.ok(!root.innerHTML.includes(leaked), `must not leak raw English resource key: ${leaked}`);
    }
    assert.ok(!root.innerHTML.includes('（物资不足）'), 'unaffordable event choice must omit redundant （物资不足） parenthetical');
    assert.match(root.innerHTML, /placeholder="写下你的自定义处置…"/);
    assert.match(root.innerHTML, /data-camp-action="resolve-special-event-custom"[^>]*>提交行动</);
    assert.match(root.innerHTML, /data-camp-action="trigger-special-event"[^>]*>[^<]*亲赴现场/);
    const eventModalHtml = root.innerHTML.slice(root.innerHTML.indexOf('data-camp-event-modal="1"'));
    assert.ok(!eventModalHtml.includes('× 关闭'), 'event modal must not render top-right × 关闭');
    assert.ok(!/\.igs-camp-event-choice-btn[\s\S]{0,420}?OIL_CARD|igs-camp-event-choice-btn[^{]*\{[^}]*url\(/.test(CAMP_PANEL_CSS), 'event choice buttons must use clean frosted glass without oil texture');
    await root.dispatchClick(makeActionBtn(globalObj.document, 'close-special-event'));

    // 2. 废土基石三选一弹窗：升级磨砂玻璃 + 顶部档案编号 + 羽化头图 + 去右上 × 稍后
    await root.dispatchClick(makeActionBtn(globalObj.document, 'open-cornerstone-modal', { 'data-order-id': 'ord_water_reserve' }));
    assert.match(root.innerHTML, /data-camp-cornerstone-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-outcome-modal igs-report-frosted igs-camp-cs-modal/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>MILESTONE \/\/ 废土基石/);
    assert.match(root.innerHTML, /igs-camp-outcome-hero-img/);
    const csModalHtml = root.innerHTML.slice(root.innerHTML.indexOf('data-camp-cornerstone-modal="1"'));
    assert.ok(!csModalHtml.includes('× 稍后'), 'cornerstone modal must remove top-right × 稍后');
    assert.match(root.innerHTML, /data-camp-action="close-cornerstone-modal"[^>]*>稍后抉择</);
    await root.dispatchClick(makeActionBtn(globalObj.document, 'close-cornerstone-modal'));

    // 3. 幸存者快速互动弹窗：套用 igs-report-frosted + 档案编号 + 无右上 × 关闭
    await root.dispatchClick(makeActionBtn(globalObj.document, 'interact-survivor', { 'data-survivor-id': 'm1', 'data-location-label': '旧砖窑内院' }));
    assert.match(root.innerHTML, /data-camp-interact-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-interact-modal igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>MEET \/\/ DAY-04 · 旧砖窑内院/);
    const interactModalHtml = root.innerHTML.slice(root.innerHTML.indexOf('data-camp-interact-modal="1"'));
    assert.ok(!interactModalHtml.includes('× 关闭'), 'interact modal must remove top-right × 关闭');
    assert.match(root.innerHTML, /data-camp-action="interact-close"[^>]*>稍后</);
    await root.dispatchClick(makeActionBtn(globalObj.document, 'interact-close'));

    // 4. 过往剧情目录弹窗：套用 igs-report-frosted + 档案编号 + 无右上 × 关闭
    await root.dispatchClick(makeActionBtn(globalObj.document, 'open-story-archive'));
    assert.match(root.innerHTML, /data-camp-story-archive-modal="1"/);
    assert.match(root.innerHTML, /igs-story-archive-modal igs-report-frosted/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>ARCHIVE \/\/ DAY-04 · 灰脊哨所/);
    const archiveModalHtml = root.innerHTML.slice(root.innerHTML.indexOf('data-camp-story-archive-modal="1"'));
    assert.ok(!archiveModalHtml.includes('× 关闭'), 'story archive modal must remove top-right × 关闭');
    assert.match(root.innerHTML, /data-camp-action="close-story-archive"[^>]*>返回营地</);
    await root.dispatchClick(makeActionBtn(globalObj.document, 'close-story-archive'));

    // 5. Game Over 终局弹窗：套用 igs-camp-outcome-modal igs-report-frosted igs-gameover-modal + ARCHIVE // FALLEN + 羽化头图
    view.preview.camp.gameOver = {
        day: 9,
        reason: 'shortage',
        shortageKind: 'food',
        title: '断粮绝援 · 避难所陷落',
    };
    await panel.refresh();
    assert.match(root.innerHTML, /data-camp-gameover-modal="1"/);
    assert.match(root.innerHTML, /igs-camp-outcome-modal igs-report-frosted igs-gameover-modal/);
    assert.match(root.innerHTML, /igs-report-file-code[^>]*>ARCHIVE \/\/ FALLEN/);
    assert.match(root.innerHTML, /igs-camp-outcome-hero igs-gameover-hero/);
    assert.match(root.innerHTML, /igs-camp-outcome-hero-img/);

    panel.destroy();
});
