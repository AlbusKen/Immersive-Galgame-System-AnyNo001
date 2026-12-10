import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
    listDamagedCampLots,
    preloadDestinationBgUrls,
    createCampPanel,
} from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';

function createMiniElement(tag = 'div', doc = null) {
    const attrs = new Map();
    const listeners = new Map();
    let _innerHTML = '';
    const toastNode = tag === 'div' ? {
        textContent: '',
        attrs: new Map(),
        setAttribute(k, v) { this.attrs.set(String(k), String(v)); },
        getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; },
    } : null;
    const el = {
        tagName: String(tag).toUpperCase(),
        id: '',
        className: '',
        style: {},
        dataset: {},
        children: [],
        parentNode: null,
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
            attrs.set(String(k), String(v));
            if (k === 'id') this.id = String(v);
            if (k === 'class') this.className = String(v);
        },
        getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
        removeAttribute(k) { attrs.delete(String(k)); },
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
            return null;
        },
        querySelectorAll() { return []; },
        closest(selector) {
            if (String(selector || '').includes('[data-camp-action]') && attrs.has('data-camp-action')) return this;
            return null;
        },
        ownerDocument: doc,
    };
    return el;
}

function createMiniGlobal() {
    const doc = {
        head: null,
        body: null,
        documentElement: null,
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
    };
    doc.head = createMiniElement('head', doc);
    doc.body = createMiniElement('body', doc);
    doc.documentElement = createMiniElement('html', doc);

    const createdImages = [];
    class FakeImage {
        constructor() {
            this.decoding = '';
            this._src = '';
            createdImages.push(this);
        }
        get src() { return this._src; }
        set src(v) { this._src = String(v || ''); }
    }

    const storage = new Map();
    const globalObj = {
        document: doc,
        Image: FakeImage,
        localStorage: {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: (k) => storage.delete(k),
        },
        addEventListener() {},
        removeEventListener() {},
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        requestAnimationFrame: (cb) => setTimeout(cb, 0),
        cancelAnimationFrame: (id) => clearTimeout(id),
        __createdImages: createdImages,
    };
    return globalObj;
}

test('R2-2a: listDamagedCampLots filters built non-constructing lots below threshold and sorts ascending by durability', () => {
    const camp = {
        lots: {
            lot_empty: { id: 'lot_empty', label: '空地', building: null, durability: 20 },
            lot_building: {
                id: 'lot_building',
                label: '在建工坊',
                building: { buildingId: 'workshop', level: 1 },
                project: { buildingId: 'workshop', status: 'building' },
                durability: 35,
            },
            lot_intact: { id: 'lot_intact', label: '火塘', building: { buildingId: 'hearth', level: 1 }, durability: 100 },
            lot_borderline: { id: 'lot_borderline', label: '仓库', building: { buildingId: 'depot', level: 1 }, durability: 70 },
            lot_mid: { id: 'lot_mid', label: '净水棚', building: { buildingId: 'water_collector', level: 1 }, durability: 55 },
            lot_worst: { id: 'lot_worst', label: '围墙', building: { buildingId: 'wall', level: 1 }, durability: 0 },
            lot_bad: { id: 'lot_bad', label: '帐篷', building: { buildingId: 'tent', level: 1 }, durability: 28 },
            lot_default_dur: { id: 'lot_default_dur', label: '菜圃', building: { buildingId: 'garden', level: 1 } },
            lot_simple: { id: 'lot_simple', label: '简易哨塔', buildingId: 'watchtower', built: true, durability: 64 },
        },
    };

    const damaged70 = listDamagedCampLots(camp, 70);
    assert.deepEqual(
        damaged70.map((l) => [l.id, l.durability]),
        [
            ['lot_worst', 0],
            ['lot_bad', 28],
            ['lot_mid', 55],
            ['lot_simple', 64],
        ],
        'threshold=70 must exclude empty, under-construction, intact, and >=70 lots and sort ascending',
    );

    const damaged85 = listDamagedCampLots(camp, 85);
    assert.deepEqual(
        damaged85.map((l) => l.id),
        ['lot_worst', 'lot_bad', 'lot_mid', 'lot_simple', 'lot_borderline'],
        'threshold=85 includes lot at 70% durability in ascending order',
    );

    assert.deepEqual(listDamagedCampLots(null), []);
    assert.deepEqual(listDamagedCampLots({}), []);
});

test('R2-4a: preloadDestinationBgUrls warms unique destination URLs via Image and deduplicates repeated calls', () => {
    const dests = [
        { id: 'gas_station', name: '旧国道加油站' },
        { id: 'clinic', name: '废墟社区诊所' },
        { id: 'factory', name: '红砖五金厂' },
        { id: 'depot', name: '高架下货运站' },
        { id: 'radio_tower', name: '北坡信号铁塔' },
        { id: 'factory_dup', name: '五金机电厂' }, // shares bgRustedOutpost
    ];
    const loads = [];
    class MockImage {
        constructor() {
            this.decoding = '';
            this._src = '';
            loads.push(this);
        }
        get src() { return this._src; }
        set src(v) { this._src = v; }
    }
    const cache = new Set();
    const first = preloadDestinationBgUrls(dests, { ImageCtor: MockImage, cache });
    assert.equal(first.length, 5, '5 distinct destination background URLs should be warmed on first call');
    assert.equal(loads.length, 5, 'should instantiate Image exactly once per unique URL');
    assert.ok(loads.every((img) => img.decoding === 'async' && typeof img.src === 'string' && img.src.length > 0));

    const second = preloadDestinationBgUrls(dests, { ImageCtor: MockImage, cache });
    assert.equal(second.length, 0, 'second call with same URLs must not re-request');
    assert.equal(loads.length, 5);
});

test('R2-2b & R2-4b: camp-panel renders quick-repair alerts, top-pinned drawer repair button, dawn report quick-repair, and non-lazy gradient exploration cards', async () => {
    const globalObj = createMiniGlobal();
    const enqueuedOps = [];
    const workQueue = [];
    let woodLeft = 4;
    let scrapLeft = 2;

    const makeView = () => ({
        ok: true,
        scope: { chatId: 'test_chat', headTurnId: 't1' },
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
                { id: 'wall', name: '木石围墙', category: 'defense', levels: [{ workerSlots: 0 }] },
                { id: 'tent', name: '避难帐篷', category: 'shelter', levels: [{ workerSlots: 0 }] },
            ],
            destinations: [
                { id: 'gas_station', name: '旧国道加油站', danger: 'low', travelSlots: 1 },
                { id: 'clinic', name: '废墟社区诊所', danger: 'medium', travelSlots: 1 },
                { id: 'factory', name: '红砖五金厂', danger: 'medium', travelSlots: 2 },
                { id: 'depot', name: '高架下货运站', danger: 'high', travelSlots: 2 },
                { id: 'radio_tower', name: '北坡信号铁塔', danger: 'high', travelSlots: 2 },
            ],
        },
        snapshot: { status: 'ready', turns: [] },
        pendingItems: [],
        pendingRejected: [],
        preview: {
            clock: { day: 3, slot: 0, slotName: '清晨' },
            camp: {
                name: '旧砖窖避难所',
                morale: 72,
                defense: 18,
                resources: { food: 20, water: 20, wood: woodLeft, scrap: scrapLeft, medicine: 4 },
                assignments: {},
                workQueue: [...workQueue],
                lots: {
                    lot_hearth: {
                        id: 'lot_hearth',
                        zoneId: 'kiln_yard',
                        ring: 0,
                        unlocked: true,
                        label: '中心火塘',
                        building: { buildingId: 'hearth', level: 1 },
                        durability: 60,
                    },
                    lot_wall: {
                        id: 'lot_wall',
                        zoneId: 'kiln_yard',
                        ring: 1,
                        unlocked: true,
                        label: '外围木墙',
                        building: { buildingId: 'wall', level: 1 },
                        durability: 25,
                    },
                    lot_tent: {
                        id: 'lot_tent',
                        zoneId: 'kiln_yard',
                        ring: 1,
                        unlocked: true,
                        label: '营地帐篷',
                        building: { buildingId: 'tent', level: 1 },
                        durability: 92,
                    },
                },
            },
            survivors: {
                byId: {
                    lead: { id: 'lead', name: '林野', status: 'member', stamina: 90, energy: 90, injury: 0 },
                },
            },
            expeditions: { byId: {} },
            chronicles: [],
            dayReports: [
                {
                    settledDay: 2,
                    nextDay: 3,
                    resourceDeltas: { food: -2, wood: 1 },
                    resourcesAfter: { food: 20, wood: woodLeft },
                    morale: { before: 70, after: 72, breakdown: [] },
                    consume: { shortages: [] },
                    injury: { byMember: [], healed: [] },
                },
            ],
        },
    });

    let rejectNext = false;
    const draftsStore = {
        async enqueueOp(_scope, op) {
            if (op.op === 'camp-work-start' && op.kind === 'repair') {
                if (woodLeft >= 2 && scrapLeft >= 1) {
                    woodLeft -= 2;
                    scrapLeft -= 1;
                    enqueuedOps.push(op);
                    workQueue.push({
                        id: op.jobId,
                        kind: 'repair',
                        targetId: op.targetId,
                        status: 'running',
                        label: `抢修·${op.targetId}`,
                    });
                    return { ok: true, id: `draft_${enqueuedOps.length}` };
                }
                rejectNext = true;
                return { ok: false, reason: 'insufficient-resources', message: '物资不足（需木材 2 废铁 1 或木材 4 应急木修）' };
            }
            enqueuedOps.push(op);
            return { ok: true, id: `draft_${enqueuedOps.length}` };
        },
        async removeOp() { return { ok: true }; },
    };

    const panel = createCampPanel({
        global: globalObj,
        replayCampWithDrafts: async () => {
            const v = makeView();
            if (rejectNext) {
                rejectNext = false;
            }
            return v;
        },
        draftsStore,
    });

    await panel.open({ allowLocked: true });
    const root = globalObj.document.getElementById(CAMP_PANEL_ROOT_ID);
    assert.ok(root, 'camp panel root should be mounted');

    // 1. Top-right urgent alert has one-click quick repair button for 2 damaged lots (< 70%)
    assert.ok(
        root.innerHTML.includes('data-camp-quick-repair-all="1"'),
        'urgent alert area should render data-camp-quick-repair-all="1"',
    );
    assert.ok(
        root.innerHTML.includes('🔧 设施受损 (2座) · 一键抢修'),
        'urgent alert area should show damaged count (2座) and quick-repair label',
    );

    // 1b. Opening damaged lot drawer (lot_wall at 25% < 85%) shows top-pinned repair button
    const openLotBtn = createMiniElement('button', globalObj.document);
    openLotBtn.setAttribute('data-camp-action', 'open-drawer');
    openLotBtn.setAttribute('data-drawer', 'lot');
    openLotBtn.setAttribute('data-lot-id', 'lot_wall');
    await root.dispatchClick(openLotBtn);
    assert.ok(
        root.innerHTML.includes('data-lot-top-repair="1"'),
        'damaged lot drawer (<85%) should render top-pinned repair button',
    );

    // 2. Clicking quick-repair-damaged queues most-damaged lot (lot_wall 25%) first, then lot_hearth (60%)
    const quickBtn = createMiniElement('button', globalObj.document);
    quickBtn.setAttribute('data-camp-action', 'quick-repair-damaged');
    await root.dispatchClick(quickBtn);

    assert.deepEqual(
        enqueuedOps.map((op) => [op.op, op.kind, op.targetId]),
        [
            ['camp-work-start', 'repair', 'lot_wall'],
            ['camp-work-start', 'repair', 'lot_hearth'],
        ],
        'quick-repair-damaged must queue repair ops ordered by lowest durability first',
    );
    const toastEl = root.querySelector('[data-camp-toast]');
    assert.ok(
        toastEl?.textContent?.includes('已排入 2 座受损设施抢修') && toastEl.getAttribute('data-show') === '1',
        `toast should confirm 2 damaged facilities were queued for repair, got: ${toastEl?.textContent}`,
    );

    // 2b. When a damaged facility cannot be repaired due to missing materials, shows explicit guidance toast
    workQueue.length = 0;
    woodLeft = 0;
    scrapLeft = 0;
    await panel.refresh();
    await root.dispatchClick(quickBtn);
    assert.ok(
        toastEl?.textContent?.includes('物资不足（需木材 2 废铁 1 或木材 4 应急木修）') && toastEl.getAttribute('data-show') === '1',
        `toast should clearly explain repair material requirements when resources are insufficient, got: ${toastEl?.textContent}`,
    );

    // 3. Switch to expedition tab -> warms up 5 destination URLs, no loading="lazy", has wasteland gradient backdrop
    const tabBtn = createMiniElement('button', globalObj.document);
    tabBtn.setAttribute('data-camp-action', 'switch-tab');
    tabBtn.setAttribute('data-tab', 'expedition');
    await root.dispatchClick(tabBtn);

    assert.ok(
        root.innerHTML.includes('class="igs-camp-dest-img"'),
        'expedition tab should render destination card images',
    );
    const destImgTags = root.innerHTML.match(/<img[^>]*igs-camp-dest-img[^>]*>/g) || [];
    assert.equal(destImgTags.length, 5, 'should render all 5 destination cards');
    for (const tag of destImgTags) {
        assert.ok(!tag.includes('loading="lazy"'), `destination image must not use loading="lazy": ${tag}`);
        assert.ok(tag.includes('decoding="async"'), `destination image must keep decoding="async": ${tag}`);
    }
    assert.ok(
        root.innerHTML.includes('background-color: #1a1d22; background-image: linear-gradient(135deg, #25201c 0%, #15181e 100%)'),
        'destination media container must have wasteland warm-twilight gradient backdrop',
    );

    panel.destroy();
});

test('R2-2c & R2-4c: camp-panel source audit confirms dawn report quick-repair, drawer top repair (<85%), and zero lazy on dest-img', () => {
    const src = fs.readFileSync(new URL('../src/visual/survival/camp-panel.js', import.meta.url), 'utf8');
    assert.ok(src.includes('export function listDamagedCampLots(camp, threshold = 70)'), 'exports listDamagedCampLots');
    assert.ok(src.includes('data-daily-quick-repair-row="1"'), 'dawn report renders quick-repair row');
    assert.ok(src.includes('一键抢修受损设施 (${damagedForQuickRepair.length})'), 'dawn report button shows count');
    assert.ok(src.includes('data-lot-top-repair="1"'), 'damaged lot drawer renders top-pinned repair button');
    assert.ok(src.includes('lotTopDur < 85') && src.includes('durVal < 85'), 'drawer top repair triggers below 85% durability in both desk and oil views');
    assert.ok(
        !(/<img[^>]*igs-camp-dest-img[^>]*loading="lazy"/.test(src)),
        'camp-panel.js must not put loading="lazy" on igs-camp-dest-img',
    );
});
