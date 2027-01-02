import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { applyCampAssign } from '../src/survival/camp-engine.js';
import { getBuildingDefV2 } from '../src/survival/industry-engine.js';
import { formatSlotsAndRealTime } from '../src/survival/realtime-clock-engine.js';
import {
    aggregateShortages,
    createCampPanel,
    describeDailyNetAttributions,
    describeDeathCause,
    formatBattleLedgerLine,
    formatThreatIntelCapTitle,
} from '../src/visual/survival/camp-panel.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { createCombatPanelController } from '../src/visual/igs-ui/combat-panel.js';
import { COMBAT_PANEL_STYLE_TEXT } from '../src/visual/igs-ui/combat-panel-style.js';
import { createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

const minuteMode = { v: 1, op: 'clock-mode', mode: 'minute' };
const tickOp = minutes => ({ v: 1, op: 'clock-tick', minutes });

function makePanelHarness(cfg, { initialOps = [], mutatePreview = null, body = '营地已建立。', worldClockSync = null, segmentRunner, onOpenImmersiveEvent, draftsStore = createDraftsStore({ indexedDB: null }) } = {}) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    Object.defineProperty(dom.window.document, 'hidden', { configurable: true, value: false });
    const scope = { sessionId: 'sess-camp-opt3', branchId: 'main', headTurnId: 't-1' };
    const turns = [{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-init',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'camp-opt3' },
                ...initialOps,
            ],
        }).block}`,
        body,
    }];

    const replayCampWithDrafts = async () => {
        const loaded = await draftsStore.load(scope);
        const pendingItems = loaded.draft?.items || [];
        const pendingOps = pendingItems.map((it) => it.op);
        const simTurns = pendingOps.length
            ? [...turns, { turnId: 't-draft', parentTurnId: 't-1', ordinal: 2, input: formatTurnBlock({ batchId: 'b-draft', ops: pendingOps }).block, body: '' }]
            : turns;
        const preview = replayJournal(simTurns, cfg, { sessionId: scope.sessionId });
        if (typeof mutatePreview === 'function') mutatePreview(preview);
        return {
            ok: true,
            config: cfg,
            scope,
            preview,
            authoritative: preview,
            pendingItems,
            pendingOps,
            snapshot: { status: 'published', turns },
        };
    };

    const panel = createCampPanel({
        global: dom.window,
        worldClockSync,
        segmentRunner,
        onOpenImmersiveEvent,
        draftsStore,
        replayCampWithDrafts,
    });
    return { dom, draftsStore, scope, panel };
}

test('据点检视：互动窗与人物聚焦共用成员实测血量、伤势、体精和岗位', async t => {
    const cfg = getConfig();
    cfg.starterMembers = [{ id: 'guard', name: '许棠' }];
    cfg.lots[1].initialBuilding = { buildingId: 'clinic', level: 1 };
    const { dom, panel } = makePanelHarness(cfg, {
        mutatePreview(preview) {
            Object.assign(preview.survivors.byId.guard, { hp: 37, maxHp: 72, injury: 18, stamina: 81, energy: 53 });
            preview.camp.assignments.guard = cfg.lots[1].id;
        },
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const query = selector => dom.window.document.querySelector(selector);
    const click = async selector => {
        query(selector).click();
        await new Promise(resolve => setImmediate(resolve));
    };
    await click('[data-camp-action="interact-survivor"][data-survivor-id="guard"]');
    const head = query('[data-camp-interact-modal] .igs-member-head').textContent;
    for (const text of ['血量 37/72', '轻伤 18%', '体力 81', '精力 53', '值守 急救帐篷']) {
        assert.ok(head.includes(text), text);
    }
    await click('[data-camp-action="interact-close"]');
    await click('[data-camp-roamer-id="lead"]');
    assert.equal(panel.getState().activeTab, 'survivors');
    assert.ok(query('[data-surv-card="lead"][data-selected="1"]'));
    assert.equal(query('[data-camp-interact-modal]'), null);
    assert.doesNotMatch(query('.igs-camp-op-stats').textContent, /血量/);
    await click('[data-camp-action="select-survivor"][data-survivor-id="guard"]');
    assert.match(query('.igs-camp-op-stats').textContent, /血量 37\/72/);
    assert.equal(query('[data-camp-action="sync-and-open-reader"]'), null);
});

test('成员卡按作业时长提示疗伤，取消等待期间防重入，保留伤势并恢复派工', async t => {
    const cfg = getConfig();
    cfg.starterMembers = [{ id: 'guard', name: '柯林' }];
    cfg.lots[1].initialBuilding = { buildingId: 'clinic', level: 1 };
    const { dom, panel } = makePanelHarness(cfg, {
        initialOps: [{ v: 1, op: 'onboarding-gift', resources: { food: 2, water: 2 } }],
        body: '[surv:injury|柯林|重伤|碎石]',
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const query = selector => dom.window.document.querySelector(selector);
    const view = () => panel.getState().lastView;
    const assign = () => applyCampAssign(view().preview.camp, cfg, {
        survivorId: 'guard', post: cfg.lots[1].id,
    }, view().preview);
    query('[data-camp-action="interact-survivor"][data-survivor-id="guard"]').click();
    await new Promise(resolve => setImmediate(resolve));
    query('.igs-member-actions summary').click();
    query('.igs-member-actions [data-action-kind="treat"]').click();
    await new Promise(resolve => setImmediate(resolve));
    const [job] = view().preview.camp.workQueue;
    assert.equal(job.targetSurvivorId, 'guard');
    const { gameText } = formatSlotsAndRealTime(job.durationSlots);
    assert.equal(query('[data-camp-toast]').textContent, `已安排 柯林 疗伤，预计 ${gameText}后完成`);
    assert.equal(assign().reason, 'under-treatment');
    assert.match(query('.igs-member-head').textContent, /疗伤中/);
    const cancel = query('[data-camp-action="cancel-treatment"]');
    assert.equal(cancel.textContent, '取消疗伤');
    cancel.click();
    assert.equal(cancel.disabled, true);
    assert.equal(cancel.getAttribute('aria-busy'), 'true');
    cancel.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(view().pendingOps.slice(2), [{ v: 1, op: 'camp-work-cancel', jobId: job.id }]);
    assert.equal(query('[data-camp-action="cancel-treatment"]'), null);
    assert.equal(view().preview.survivors.byId.guard.injury, 68);
    assert.equal(assign().ok, true);
});

test('剧情创意关闭不打开抽屉，同一片段刷新后不再提示', async t => {
    const { dom, panel } = makePanelHarness(getConfig(), { body: '把这间铁皮屋改造成温室。' });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    const dismiss = root.querySelector('[data-camp-action="bp-dismiss-story-hint"]');
    assert.equal(dismiss.textContent, '×');
    assert.ok(dismiss.parentElement.querySelector('[data-camp-action="bp-open-story-hint"]'));
    dismiss.click();
    assert.equal(root.querySelector('[data-story-bp-hint], [data-drawer-pane="blueprints"][data-active="1"]'), null);
    await panel.refresh();
    assert.equal(root.querySelector('[data-story-bp-hint]'), null);
});

function minutePanel(t, extra = []) {
    let now = 0;
    let heartbeat;
    const nativeInterval = globalThis.setInterval;
    t.mock.method(globalThis, 'setInterval', (fn, ms, ...args) => {
        if (ms !== 1000) return nativeInterval(fn, ms, ...args);
        heartbeat = fn;
        return null;
    });
    const initialOps = [
        { v: 1, op: 'onboarding-gift', resources: { food: 2, water: 2 } },
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        ...extra,
    ];
    const worldClockSync = { getDayMs: () => 480000, nowUtcMs: () => now };
    function mount(draftsStore) {
        const { panel, dom, draftsStore: store } = makePanelHarness(getConfig(), { initialOps, worldClockSync, draftsStore });
        const { document } = dom.window;
        const view = () => panel.getState().lastView;
        const query = sel => document.querySelector(sel);
        const time = () => query('[data-live-clock-hhmm]').textContent;
        const click = async sel => {
            query(sel).click();
            await new Promise(resolve => setImmediate(resolve));
        };
        const advance = ms => { now += ms; };
        const tick = ms => { advance(ms); return heartbeat(); };
        const visible = value => {
            Object.defineProperty(document, 'hidden', { configurable: true, value: !value });
            document.dispatchEvent(new dom.window.Event('visibilitychange'));
        };
        t.after(() => { panel.destroy(); dom.window.close(); });
        return { panel, view, query, time, tick, advance, click, visible, window: dom.window, store, reload: () => mount(store) };
    }
    return mount();
}

test('关闭前合并走表分钟，再开不补算离开的一分钟也不重复切换模式', async t => {
    const { panel, view, time, query, tick, advance, store, window } = minutePanel(t);
    await panel.open();
    assert.deepEqual(view().pendingOps, [minuteMode]);
    const load = t.mock.method(store, 'load');
    const enqueue = t.mock.method(store, 'enqueueOp');
    const getItem = t.mock.method(window.Storage.prototype, 'getItem');
    const setItem = t.mock.method(window.Storage.prototype, 'setItem');
    tick(1000);
    tick(9000);
    assert.equal(time(), '06:30');
    assert.equal(view().preview.clock.minute, 0);
    assert.equal(query('[data-live-clock-dial]').style.getPropertyValue('--igs-dial-deg'), '8deg');
    assert.equal(query('[data-live-job-bar="build:lot-1a"]').style.width, '2%');
    for (const spy of [load, enqueue, getItem, setItem]) assert.equal(spy.mock.callCount(), 0);
    advance(1000);
    const saved = panel.close();
    advance(60000);
    await panel.open();
    assert.equal((await saved).ok, true);
    assert.deepEqual(view().pendingOps, [minuteMode, tickOp(33)]);
    assert.equal(time(), '06:33');
    assert.equal(query('[data-camp-offline-banner]'), null);
    assert.doesNotMatch(query('.igs-camp-shell').textContent, /离开 \d+:\d+：推进/);
    tick(1000);
    assert.equal(time(), '06:36');
});

test('隐藏、pagehide 各入账一次，恢复可见重置锚点，重建面板仅重放最后入账分钟', async t => {
    const h = minutePanel(t);
    await h.panel.open();
    h.tick(10000);
    h.visible(false);
    h.window.dispatchEvent(new h.window.Event('pagehide'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.view().pendingOps, [minuteMode, tickOp(30)]);
    h.tick(60000);
    h.visible(true);
    h.tick(2000);
    assert.equal(h.time(), '06:36');
    h.window.dispatchEvent(new h.window.Event('pagehide'));
    await new Promise(resolve => setImmediate(resolve));
    h.panel.destroy();
    h.advance(60000);
    const next = h.reload();
    await next.panel.open();
    assert.equal(next.time(), '06:36');
    assert.deepEqual(next.view().pendingOps, [minuteMode, tickOp(30), tickOp(6)]);
    assert.equal(next.view().preview.camp.lots['lot-1a'].project.progress, 36 / 1440);
});

test('切速前按旧倍率入账，0x 不累计，2x 同时长走双倍分钟', async t => {
    const h = minutePanel(t);
    await h.panel.open();
    h.tick(10000);
    await h.click('[data-speed="0"]');
    h.tick(10000);
    assert.equal(h.time(), '06:30');
    await h.click('[data-speed="2"]');
    h.tick(10000);
    assert.equal(h.time(), '07:30');
    await h.click('[data-speed="1"]');
    h.tick(10000);
    assert.equal(h.time(), '08:00');
    const speed = speed => ({ v: 1, op: 'clock-speed', speed });
    assert.deepEqual(h.view().pendingOps, [minuteMode, tickOp(30), speed(0), speed(2), tickOp(60), speed(1)]);
});

test('休整和结束今日按账本与未入账分钟更新，点击先记账再跳至黄昏', async t => {
    const h = minutePanel(t, [minuteMode, tickOp(480)]);
    await h.panel.open();
    h.tick(10000);
    assert.equal(h.time(), '14:30');
    assert.equal(h.query('.igs-advance').textContent, '休整至黄昏 (+3.5h)');
    assert.equal(h.query('[data-reason="结束今日"]').textContent, '结束今日 (+15.5h)');
    await h.panel.refresh();
    assert.equal(h.time(), '14:30');
    await h.click('.igs-advance');
    assert.deepEqual(h.view().pendingOps, [tickOp(30), { v: 1, op: 'clock', advance: 1, reason: '营地休整' }]);
    assert.equal(h.time(), '18:00');
    assert.equal(h.query('.igs-advance').textContent, '休整至夜晚 (+6.0h)');
});

test('自然完工由 tick 回放，仍在施工时下一时段继续走表', async t => {
    const h = minutePanel(t, [{ v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-core:simmer_soup', jobId: 'job_soup_1' }]);
    await h.panel.open();
    await h.tick(30000);
    assert.equal(h.view().preview.camp.workQueue.length, 0);
    assert.deepEqual(h.view().pendingOps, [minuteMode, tickOp(90)]);
    await h.tick(90000);
    assert.deepEqual(h.view().pendingOps, [minuteMode, tickOp(90), tickOp(270)]);
    assert.equal(h.time(), '12:00');
    h.tick(1000);
    assert.equal(h.time(), '12:03');
});

test('地图心跳同步刷新施工/扩建文字和进度，派驻拦截走动但保留地块管理', async t => {
    let now = 100000;
    let tick;
    const nativeInterval = globalThis.setInterval;
    t.mock.method(globalThis, 'setInterval', (fn, ms, ...args) => {
        if (ms !== 1000) return nativeInterval(fn, ms, ...args);
        tick = fn;
        return null;
    });
    const { dom, panel } = makePanelHarness(getConfig(), {
        worldClockSync: { nowUtcMs: () => now, getDayMs: () => 240000 },
        mutatePreview: ({ camp }) => {
            camp.assignments.lead = 'build:lot-1a';
            const project = { status: 'building', kind: 'build', buildingId: 'well', workers: ['lead'], progress: 0, buildDays: 1, buildPower: 1 };
            camp.lots['lot-1a'].project = project;
            camp.lots['lot-1b'].building = { buildingId: 'well', level: 1 };
            camp.lots['lot-1b'].project = { ...project, workers: ['s1'], kind: 'upgrade', targetLevel: 2 };
        },
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    const preview = panel.getState().lastView.preview;
    assert.deepEqual(panel.getState().lastView.pendingOps, [minuteMode]);
    const text = root.querySelector('.igs-lot-meta[data-live-job-rem="build:lot-1a"]');
    const upgrade = root.querySelector('.igs-lot-meta[data-live-job-rem="build:lot-1b"]');
    for (let i = 1; i <= 2; i++) {
        now += 1000;
        tick();
        assert.match(text.textContent, new RegExp(`^施工 \\d+% · 剩余：\\d+:${60 - i}$`));
        assert.equal(upgrade.textContent, text.textContent.replace('施工', '扩建'));
        assert.ok(text.textContent.includes(root.querySelector('[data-live-job-bar="build:lot-1a"]').style.width));
    }
    const lock = panel.getProtagonistBusyLock(preview);
    assert.match(lock.message, /施工（集水井）/);
    root.querySelector('[data-camp-walk-surface="1"]').click();
    assert.equal(root.querySelector('[data-camp-toast]').textContent, lock.message);
    root.querySelector('[data-camp-select-lot="lot-1a"]').click();
    assert.ok(root.querySelector('[data-camp-action="unassign-worker"][data-survivor-id="lead"]'));
    preview.camp.assignments.lead = 'lot-1b';
    assert.match(panel.getProtagonistBusyLock(preview).message, /值守（集水井）/);
});

test('瞭望塔升级探针读取预览科技，缺科技禁用，研究后点击提交二级扩建', async t => {
    const cfg = getConfig();
    const lotId = 'lot-2a';
    cfg.lots.find(lot => lot.id === 'lot-1a').initialBuilding = { buildingId: 'wall', level: 2 };
    cfg.lots.find(lot => lot.id === lotId).initialBuilding = { buildingId: 'watchtower', level: 1 };
    cfg.resources.push({ id: 'alloy', initial: 6 }, { id: 'component', initial: 2 });

    // 原生哨塔二级只要求围墙；用注册表副本追加科技，不改共享目录。
    const tower = structuredClone(getBuildingDefV2('watchtower', cfg));
    tower.levels[1].requires.techId = 'eng_dc_microgrid';
    let researched = false;
    const { dom, panel } = makePanelHarness(cfg, {
        mutatePreview(preview) {
            preview.customRegistry.buildings.watchtower = tower;
            if (researched) preview.tech.unlockedIds.push('eng_dc_microgrid');
        },
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open({ lotId });
    const view = () => panel.getState().lastView;
    const upgrade = () => dom.window.document.querySelector(`[data-camp-action="build-upgrade"][data-lot-id="${lotId}"]`);
    assert.equal(view().preview.camp.wallLevel, 2);
    assert.equal(upgrade().disabled, true);
    upgrade().click();
    assert.deepEqual(view().pendingOps, [minuteMode]);

    researched = true;
    await panel.refresh();
    assert.equal(upgrade().disabled, false);
    upgrade().click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(view().pendingOps, [minuteMode, { v: 1, op: 'build-upgrade', lotId, buildingId: 'watchtower', level: 2 }]);
    assert.equal(view().preview.camp.lots[lotId].project.targetLevel, 2);
});

test('二级瞭望塔可点击专精升级并回放为三级 B 分支项目', async t => {
    const cfg = getConfig();
    const lotId = 'lot-2a';
    cfg.lots.find(lot => lot.id === 'lot-1a').initialBuilding = { buildingId: 'wall', level: 2 };
    cfg.lots.find(lot => lot.id === lotId).initialBuilding = { buildingId: 'watchtower', level: 2 };
    cfg.resources.push({ id: 'alloy', initial: 5 }, { id: 'component', initial: 5 });
    const { dom, panel } = makePanelHarness(cfg);
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open({ lotId });
    const button = dom.window.document.querySelector(`[data-camp-action="upgrade-branch"][data-lot-id="${lotId}"][data-branch="B"]`);
    assert.equal(button.disabled, false);
    button.click();
    await new Promise(resolve => setImmediate(resolve));
    const { pendingOps, preview } = panel.getState().lastView;
    assert.deepEqual(pendingOps, [minuteMode, { v: 1, op: 'upgrade-branch', lotId, buildingId: 'watchtower', branch: 'B' }]);
    const { targetLevel, targetBranch } = preview.camp.lots[lotId].project;
    assert.equal(targetLevel, 3);
    assert.equal(targetBranch, 'B');
});

test('油画建筑抽屉只允许攀谈同伴，撤守实时更新且不关闭抽屉', async t => {
    const cfg = getConfig();
    cfg.lots.find(lot => lot.id === 'lot-1a').initialBuilding = { buildingId: 'well', level: 1 };
    const { dom, panel } = makePanelHarness(cfg, {
        initialOps: ['lead', 's1'].map(survivorId => ({ v: 1, op: 'assign', survivorId, post: 'lot-1a' })),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open({ lotId: 'lot-1a' });
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    const drawer = () => root.querySelector('.igs-camp-side-pane[data-open="1"][data-drawer-tab="lot"]');
    const card = id => drawer().querySelector(`.igs-oil-crew-card[data-survivor-id="${id}"]`);
    const withdraw = id => card(id).querySelector(`[data-camp-action="unassign-worker"][data-survivor-id="${id}"]`);
    assert.doesNotMatch(card('lead').textContent, /攀谈/);
    assert.equal(card('lead').querySelector('[data-camp-action="interact-survivor"]'), null);
    assert.match(card('s1').querySelector('[data-camp-action="interact-survivor"]').textContent, /攀谈/);
    assert.equal(withdraw('lead').textContent, '撤守');
    assert.equal(withdraw('s1').textContent, '撤守');
    assert.equal(drawer().querySelector('.igs-facility-management [data-camp-action="unassign-worker"]').textContent, '撤回');

    const preview = panel.getState().lastView.preview;
    preview.camp.workQueue = [{ id: 'use', kind: 'building-use', status: 'running', label: '取水' }];
    withdraw('lead').click();
    assert.match(root.querySelector('[data-camp-toast]').textContent, /正在「取水」/);
    preview.camp.workQueue = [];
    withdraw('lead').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(panel.getState().lastView.pendingOps, [minuteMode, { v: 1, op: 'unassign', survivorId: 'lead' }]);
    assert.equal(card('lead'), null);
    assert.ok(card('s1'));
    withdraw('s1').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(panel.getState().lastView.pendingOps, [
        minuteMode,
        { v: 1, op: 'unassign', survivorId: 'lead' },
        { v: 1, op: 'unassign', survivorId: 's1' },
    ]);
    assert.equal(drawer().querySelector('.igs-oil-crew-empty').textContent, '此刻无人值守');
});

test('前往事件立刻禁用入口，段落通知与快照刷新期间只收起一次抽屉', async t => {
    const ev = { id: 'gate', title: '门外有访客', kind: 'npc_visit', status: 'active' };
    const seg = { id: ev.id, phase: 'segment-ready', segments: [{ body: '有人敲门。' }] };
    const flight = Promise.withResolvers();
    const enter = t.mock.fn(() => flight.promise);
    let notify;
    const { dom, panel } = makePanelHarness(getConfig(), {
        mutatePreview: preview => { preview.events = { byId: { gate: ev } }; },
        segmentRunner: {
            getState: () => seg,
            getProtagonistLockInfo: () => seg.engaged ? seg : null,
            subscribe: fn => { notify = fn; },
        },
        onOpenImmersiveEvent: enter,
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open({ lotId: 'lot-core' });
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    root.querySelector('[data-camp-action="open-special-event"][data-event-id="gate"]').click();
    const go = root.querySelector('[data-camp-action="trigger-special-event"]');
    assert.equal(go.textContent, '前往');
    const states = [root.querySelector('.igs-camp-side-pane').dataset.open];
    const observer = new dom.window.MutationObserver(records => {
        for (const record of records) {
            for (const node of record.addedNodes) {
                const pane = node.querySelector?.('.igs-camp-side-pane');
                if (pane && pane.dataset.open !== states.at(-1)) states.push(pane.dataset.open);
            }
        }
    });
    observer.observe(root, { childList: true });
    t.after(() => observer.disconnect());
    go.click();
    assert.ok(go.disabled);
    assert.equal(root.querySelector('[data-event-transition]').textContent, '前往中…');
    assert.equal(root.querySelector('.igs-camp-side-pane').dataset.open, '0');
    go.click();
    await panel.refresh();
    Object.assign(seg, { phase: 'viewing', engaged: true });
    notify();
    root.querySelector('[data-camp-action="open-immersive-event"]').click();
    await panel.refresh();
    assert.equal(root.querySelector('[data-event-transition]').textContent, '前往中…');
    assert.equal(enter.mock.callCount(), 1);
    assert.deepEqual(enter.mock.calls[0].arguments, ['opening', 'gate']);
    flight.resolve({ ok: false, message: '读档中断' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(root.querySelector('[data-event-transition]'), null);
    assert.equal(root.querySelector('[data-camp-toast]').textContent, '读档中断');
    assert.deepEqual(states, ['1', '0']);
});

for (const [isConclusionSegment, status] of [[false, '进行中'], [true, '已完结']]) {
    test(`事件状态条显示名称和${status}，前往时立即载入且只进入一次`, async t => {
        const seg = {
            id: 'road', title: '废路上的三束手电', badgeLabel: '三束手电', engaged: true,
            phase: 'segment-ready', isConclusionSegment, segments: [{ body: '路边亮起手电。' }],
        };
        const flight = Promise.withResolvers();
        const enter = t.mock.fn(() => flight.promise);
        const { dom, panel } = makePanelHarness(getConfig(), {
            segmentRunner: {
                getState: () => seg,
                listActive: () => [seg],
                getProtagonistLockInfo: () => seg,
            },
            onOpenImmersiveEvent: enter,
        });
        t.after(() => { panel.destroy(); dom.window.close(); });
        await panel.open({ lotId: 'lot-core' });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const bar = root.querySelector('[data-camp-event-status-bar="segment-ready"]');
        assert.equal(bar.querySelector('strong').textContent, seg.title);
        assert.equal(bar.querySelector('em').textContent, status);
        const pin = root.querySelector('.igs-im-event-pin');
        assert.equal(pin.title, `${seg.title} · ${status}`);
        assert.equal(pin.querySelector('.igs-iso-event-label').textContent, `${seg.badgeLabel} · ${status}`);
        const go = bar.querySelector('[data-camp-action="open-immersive-event"][data-mode="continue"]');
        assert.equal(go.textContent, '前往');
        go.click();
        assert.ok(go.disabled);
        assert.equal(root.querySelector('[data-event-transition]').textContent, '前往中…');
        await panel.refresh();
        const refreshed = root.querySelector('[data-camp-event-status-bar] [data-camp-action="open-immersive-event"]');
        assert.ok(refreshed.isConnected);
        refreshed.click();
        assert.equal(enter.mock.callCount(), 1);
        assert.deepEqual(enter.mock.calls[0].arguments, ['continue', seg.id]);
        flight.resolve({ ok: true });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(root.querySelector('[data-event-transition]'), null);
        assert.equal(root.querySelector('.igs-camp-side-pane').dataset.open, '0');
    });
}

test('T19: formatBattleLedgerLine outputs all non-zero resources (including wood/water) in fixed order and handles all-zero', () => {
    const line1 = formatBattleLedgerLine({ scrap: -4, wood: -6, water: -5, food: -7, medicine: 1 }, -14);
    assert.equal(line1, '本场结算：口粮 -7、净水 -5、木材 -6、废铁 -4、药品 +1、士气 -14');

    const lineZero = formatBattleLedgerLine({ food: 0, water: 0, wood: 0 }, 0);
    assert.equal(lineZero, '本场结算：物资无增减、士气 0');

    const lineWaterOnly = formatBattleLedgerLine({ water: 8 }, 6);
    assert.equal(lineWaterOnly, '本场结算：净水 +8、士气 +6');
});

test('T25 & T26 helpers: describeDeathCause, aggregateShortages, formatThreatIntelCapTitle, describeDailyNetAttributions', () => {
    assert.equal(describeDeathCause('shortage', 'water').farewellDesc, '持续断水，脱水衰竭离世');
    assert.equal(describeDeathCause('shortage', 'water').gameOverTitle, '断水绝源 · 避难所陷落');
    assert.equal(describeDeathCause('shortage', 'food').farewellDesc, '持续断粮，饥饿衰竭离世');
    assert.equal(describeDeathCause('shortage', 'food').gameOverTitle, '断粮绝炊 · 避难所陷落');
    assert.equal(describeDeathCause('shortage', 'both').gameOverTitle, '断粮绝水 · 避难所陷落');
    assert.equal(describeDeathCause('shortage', null).gameOverTitle, '断粮绝水 · 避难所陷落', 'legacy save without shortageKind falls back to dual wording');

    const rawShortages = [{ resource: 'water', deficit: 2.5 }, { resource: 'food', deficit: 1 }, { resource: 'water', deficit: 1 }];
    const agg = aggregateShortages(rawShortages);
    assert.deepEqual(agg, [{ resource: 'water', deficit: 3.5 }, { resource: 'food', deficit: 1 }]);
    assert.equal(rawShortages.length, 3, 'original dayReports shortages must not be mutated');

    const tip = formatThreatIntelCapTitle(1, 5);
    assert.ok(tip.includes('1/5') && tip.includes('常规 3') && tip.includes('较强 5') && tip.includes('大型 7'));

    const cfg = getConfig();
    const attrs = describeDailyNetAttributions({
        workPenalty: 0.25,
        activeEdict: 'rest_ration',
        lots: {
            'lot-1a': { building: { buildingId: 'well', level: 1 }, durability: 0, workers: [] },
        },
    }, cfg, 'water');
    assert.ok(attrs.some((a) => a.includes('低士气减产 -25%')));
    assert.ok(attrs.some((a) => a.includes('损毁停工(0%)')));
});

test('T20 / T06 / T22 / T05: threat drawer forecast (intel 0 vs intel >= 1), readiness pill, arrived-threat clock confirm, and launcher pointer isolation', async () => {
    const cfg = getConfig();
    let threatIntel = 0;
    const { dom, panel } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.camp.defense = 14;
            preview.camp.deployedPreps = [];
            preview.threat = {
                active: {
                    id: 'thr_ui_1',
                    archetype: 'acid_rain',
                    title: '黄绿强酸腐蚀暴雨',
                    omen: '天际堆积着发绿的铁灰云团……',
                    targetLabel: '菜圃与集水井',
                    severity: 24,
                    intelLevel: threatIntel,
                    maxIntel: 5,
                    countdownSlots: 0,
                    totalSlots: 8,
                    status: 'arrived',
                    counterIds: ['acid_tarps', 'charcoal_filter', 'gasmask_serum'],
                    weaknessText: '防酸油布可护住菜圃',
                    isCombatThreat: false,
                    cluesFound: threatIntel > 0 ? [{ sourceName: '斥候', text: '北边酸云压境' }] : [],
                },
                history: [],
            };
        },
    });

    try {
        panel.mountLauncher(dom.window.document.body);
        const launcher = dom.window.document.getElementById(CAMP_LAUNCHER_ID);
        assert.ok(launcher);
        assert.ok(CAMP_PANEL_CSS.includes(`body:has(#${CAMP_PANEL_ROOT_ID}[data-open="1"]) #${CAMP_LAUNCHER_ID}`));
        assert.ok(CAMP_PANEL_CSS.includes('pointer-events: none;'));

        await panel.open();
        assert.equal(launcher.getAttribute('data-panel-open'), '1', 'T05: launcher marks panel-open=1 when panel opens');

        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        // 压境时先弹迎战决策；「暂缓整备」才进入布防图纸的威胁抽屉。
        const arrival = root.querySelector('[data-camp-threat-arrival-modal="1"]');
        assert.ok(arrival);
        assert.doesNotMatch(arrival.textContent, /黄绿强酸|强度 24/);
        arrival.querySelector('[data-camp-action="defer-threat-arrival-modal"]').click();
        assert.equal(panel.getState().mapViewMode, 'desk');
        assert.ok(root.querySelector('[data-drawer-pane="threat"][data-active="1"]'));

        // T20 情报 0 级：不剧透，展示当前防御、布防数 0/3 与明确预警
        const forecast0 = root.querySelector('[data-threat-auto-forecast="1"]');
        assert.ok(forecast0, 'T20: arrived threat drawer renders forecast block');
        assert.equal(forecast0.getAttribute('data-forecast-tier'), 'unknown');
        assert.ok(forecast0.textContent.includes('当前防御 14'));
        assert.ok(forecast0.textContent.includes('0/3'));
        assert.ok(forecast0.textContent.includes('未侦明 · 硬扛将按现有防线直接结算，风险偏高'));
        assert.ok(!forecast0.textContent.includes('黄绿强酸'), 'intel 0 forecast must not spoil threat title');

        // T06 态势标签为非按钮状态徽标
        const pill = root.querySelector('.igs-threat-readiness-pill');
        assert.ok(pill, 'T06: readiness status pill renders distinctly from action buttons');
        assert.ok(pill.textContent.includes('态势'));

        // T22 线索上限悬浮 title
        const clueTag = root.querySelector('.igs-threat-card .igs-camp-tag[title*="威胁线索"]');
        assert.ok(clueTag, 'T22: threat clue tag carries dynamic cap explanation title');
        assert.ok(clueTag.getAttribute('title').includes('0/5'));

        // 切至情报 >= 1 级：展示同源量化预测
        threatIntel = 2;
        await panel.refresh();
        const forecast1 = root.querySelector('[data-threat-auto-forecast="1"]');
        assert.ok(forecast1);
        assert.notEqual(forecast1.getAttribute('data-forecast-tier'), 'unknown');
        assert.ok(forecast1.textContent.includes('防御 14 vs 强度 24'));
        assert.ok(/稳住守住|苦战险守|防线重创/.test(forecast1.textContent));

        // T22 收起覆盖顶栏的抽屉，再验证压境时推进需二次确认。
        root.querySelector('[data-camp-action="close-drawer"]').click();
        const advance = () => root.querySelector('.igs-camp-header-actions [data-camp-action="clock-advance"][data-steps="1"]');
        assert.equal(advance().getAttribute('data-threat-arrived-warn'), '1');
        const before = panel.getState().slotIndex;
        advance().click();
        assert.equal(advance().textContent.trim(), '确认推进');
        assert.equal(panel.getState().slotIndex, before);

        panel.close();
        assert.equal(launcher.getAttribute('data-panel-open'), '0', 'T05: launcher restores data-panel-open=0 after close');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('T24 / T23 / T21 / T14 / T07 / T18: remedy fallback targeting, 0% durability stall, craft missing tag, pending event dot, expedition clock advance, reassign hint', async () => {
    const cfg = getConfig();
    const { dom, draftsStore, scope, panel } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            // 令水资源告急以触发补救建议；同时将 lot-1a 建成 0% 耐久水井、lot-1b 建成 0% 耐久菜圃并驻守 s1
            preview.camp.resources.water = 0;
            preview.camp.resources.wood = 1;
            preview.camp.resources.scrap = 0;
            preview.camp.workPenalty = 0.2;
            preview.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
            preview.camp.lots['lot-1a'].durability = 0;
            preview.camp.lots['lot-1b'].building = { buildingId: 'farm', level: 1 };
            preview.camp.lots['lot-1b'].durability = 0;
            preview.camp.lots['lot-1b'].workers = ['lead'];
            preview.camp.assignments = { lead: 'lot-1b' };
            // 挂起一个未过期营地事件（T21）
            preview.events = {
                byId: {
                    ev_t21: {
                        id: 'ev_t21',
                        title: '水井渗漏危机',
                        summary: '井壁出现裂缝',
                        status: 'active',
                        expiresDay: preview.clock.day,
                        kind: 'urgent',
                    },
                },
            };
        },
    });

    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // T21：未过期营地事件红点与截止时限提醒
        assert.ok(root.querySelector('.igs-tab-event-dot'), 'T21: tab shows red dot for pending special event');
        assert.ok(root.querySelector('[data-camp-pending-event-alert="1"]'), 'T21: top urgent alert shows pending event reminder');

        // T18：资源筹码悬浮 title 含低士气/设施损毁归因
        const waterChip = root.querySelector('[data-camp-res="water"]');
        assert.ok(waterChip.getAttribute('title').includes('低士气减产 -20%'));
        assert.ok(waterChip.getAttribute('title').includes('损毁停工(0%)'));

        // T24：展开净水补救建议，检查按钮带 data-building-id；即便人为传入被火塘占用的 lot-core 也能自动匹配空地且高亮目标建筑
        const supplyAlert = root.querySelector('[data-camp-supply-alert="water"]');
        assert.ok(supplyAlert);
        supplyAlert.click();
        const remedyBtn = root.querySelector('.igs-camp-remedy-item[data-camp-action="open-desk-lot"][data-remedy-kind="gap"], .igs-camp-remedy-item[data-camp-action="open-desk-lot"][data-remedy-kind="build"]');
        assert.ok(remedyBtn, 'T24: build/gap remedy button renders');
        assert.ok(remedyBtn.getAttribute('data-building-id'), 'T24: remedy button carries data-building-id');
        // 模拟目标地块被占（改为指向火塘 lot-core），验证点击后自动落位到真正空置且兼容的地块，绝不进火塘升级页
        const targetBid = remedyBtn.getAttribute('data-building-id');
        remedyBtn.setAttribute('data-lot-id', 'lot-core');
        remedyBtn.click();
        assert.notEqual(panel.getState().selectedLotId, 'lot-core', 'T24: must not route to occupied hearth lot-core');
        const highlightedCard = root.querySelector(`.igs-camp-build-card[data-camp-build-option="${targetBid}"][data-highlighted="1"]`);
        assert.ok(highlightedCard, 'T24: target building card is pre-highlighted on empty lot');

        // T23：0% 耐久水井与菜圃均显示「损毁停工」
        root.querySelector('[data-camp-select-lot="lot-1a"]').click();
        assert.ok(root.textContent.includes('损毁停工'), 'T23: 0% durability well displays 损毁停工');
        root.querySelector('[data-camp-select-lot="lot-1b"]').click();
        assert.ok(root.textContent.includes('损毁停工'), 'T23: 0% durability garden displays 损毁停工');

        // T23：战备制作禁用配方显示缺料标签
        root.querySelector('[data-camp-action="toggle-drawer"][data-drawer="arsenal"]').click();
        const missingTag = root.querySelector('[data-craft-missing="1"]');
        assert.ok(missingTag, 'T23: disabled craft recipe renders missing material tag');
        assert.ok(missingTag.textContent.startsWith('缺 '), `expected 缺 ..., got ${missingTag.textContent}`);
    } finally {
        panel.destroy();
        dom.window.close();
    }

    // T14 + T07 专项验证：主角带队探险时顶栏提供推进按钮并能实际推进时钟；跨设施调岗提示「将从原岗位撤下」
    const { dom: dom2, draftsStore: ds2, scope: sc2, panel: panel2 } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.expeditions = {
                byId: {
                    exp_1: { expId: 'exp_1', destName: '旧超市', status: 'active', mode: 'led', squad: ['lead'], elapsedSlots: 1 },
                },
            };
            preview.survivors.byId.s1 = { id: 's1', name: '苏禾', status: 'member', stamina: 90, energy: 90, injury: 0 };
            preview.camp.lots['lot-1a'].building = { buildingId: 'farm', level: 1 };
            preview.camp.lots['lot-1a'].workers = ['s1'];
            preview.camp.lots['lot-1b'].building = { buildingId: 'clinic', level: 1 };
            preview.camp.lots['lot-1b'].workers = [];
            preview.camp.assignments = { s1: 'lot-1a' };
        },
    });
    try {
        await panel2.open({ lotId: 'lot-1b' });
        const root2 = dom2.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        root2.querySelector('[data-camp-tab-mode="desk"]').click();
        root2.querySelector('[data-camp-select-lot="lot-1b"]').click();

        // T07：s1 已在 lot-1a 值守，在 lot-1b 下拉选中 s1 时展示「将从原岗位…撤下」
        const reassignHint = root2.querySelector('[data-camp-reassign-hint="lot-1b"]');
        assert.ok(reassignHint, 'T07: reassign hint renders for stationed candidate');
        assert.ok(reassignHint.textContent.includes('将从原岗位') && reassignHint.textContent.includes('撤下'));

        // T14：探险进行中顶栏保留清晰推进入口并可点击推进时钟，且顶栏跳转按钮使用独立 header-command-expedition 不遮挡 HUD
        const expAdvBtn = root2.querySelector('[data-camp-action="clock-advance"][data-expedition-advance="1"]');
        assert.ok(expAdvBtn, 'T14: expedition header renders clock-advance button');
        assert.ok(expAdvBtn.textContent.includes('探险中'));
        const headerJumpBtn = root2.querySelector('[data-camp-action="header-command-expedition"][data-exp-id="exp_1"]');
        assert.ok(headerJumpBtn, 'T14: header expedition jump button uses isolated header-command-expedition action');
        expAdvBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        const loaded = await ds2.load(sc2);
        assert.deepEqual(loaded.draft.items.map(item => item.op.op), ['clock-mode', 'clock'], 'T14: clicking expedition advance enqueues clock op');
    } finally {
        panel2.destroy();
        dom2.window.close();
    }
});

test('T25 & T26 DOM: dawn briefing aggregates duplicate shortages, explains non-zero morale net without breakdown, omits dead from exhausted, and obituary/GAME OVER match shortageKind', async () => {
    const cfg = getConfig();
    const { dom, panel } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.survivors.byId.lead = { ...(preview.survivors.byId.lead || { id: 'lead', name: '林野' }), status: 'dead', injury: 100 };
            preview.survivors.byId.s1 = { id: 's1', name: '苏禾', status: 'dead', injury: 100 };
            preview.camp.gameOver = {
                day: 4,
                reason: 'shortage',
                shortageKind: 'water',
                title: '断水绝源 · 避难所陷落',
                summary: '第 4 天，林野在持续断水中脱水衰竭倒下，避难所彻底解体。',
            };
            preview.dayReports = [{
                settledDay: 3,
                nextDay: 4,
                resourcesAfter: { food: 10, water: 0 },
                resourceDeltas: { water: -3.5 },
                moraleBeforeAll: 40,
                moraleFinal: 37,
                morale: { before: 40, after: 37, delta: -3, breakdown: [], workPenalty: 0.15 },
                consume: {
                    shortages: [
                        { resource: 'water', deficit: 2.5 },
                        { resource: 'water', deficit: 1 },
                    ],
                },
                injury: {
                    deaths: [{ survivorId: 's1', name: '苏禾', reason: 'shortage', shortageKind: 'water' }],
                    exhaustedNames: ['苏禾', '林野'],
                    byMember: [{ survivorId: 's1', name: '苏禾', parts: [{ reason: 'shortage', added: 20 }], final: 100, dead: true }],
                    healed: [],
                },
            }];
        },
    });

    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        // 触发一次跨日使 activeDailyReportState + activeDeathFarewell 激活：直接点休整跨日到 day 4
        // 先核对 GAME OVER 渲染（在未触发跨日弹层时直接展示）
        const goModal = root.querySelector('[data-camp-gameover-modal="1"]');
        assert.ok(goModal, 'GAME OVER modal renders');
        assert.ok(goModal.textContent.includes('断水绝源 · 避难所陷落'));
        assert.ok(goModal.textContent.includes('持续断水，脱水衰竭倒下'));
        assert.ok(!goModal.textContent.includes('断粮绝水'));
    } finally {
        panel.destroy();
        dom.window.close();
    }

    // 通过正常跨日触发讣告 → 黎明简报串行验证 T25 + T26
    const { dom: domR, panel: panelR } = makePanelHarness(cfg, {
        initialOps: [
            { v: 1, op: 'clock', advance: 3, reason: '至夜晚' },
        ],
        mutatePreview: (preview) => {
            if (preview.clock.day === 2 && Array.isArray(preview.dayReports) && preview.dayReports.length > 0) {
                const rep = preview.dayReports[preview.dayReports.length - 1];
                rep.consume.shortages = [
                    { resource: 'water', deficit: 2.5 },
                    { resource: 'water', deficit: 1 },
                ];
                rep.moraleBeforeAll = 50;
                rep.moraleFinal = 47;
                rep.morale = { before: 50, after: 47, delta: -3, breakdown: [], workPenalty: 0 };
                rep.injury.deaths = [{ survivorId: 's1', name: '苏禾', reason: 'shortage', shortageKind: 'water' }];
                rep.injury.exhaustedNames = ['苏禾'];
            }
        },
    });

    try {
        await panelR.open();
        const rootR = domR.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        rootR.querySelector('[data-camp-action="clock-advance"][data-steps="1"]').click();
        await new Promise((r) => setTimeout(r, 25));

        // 第 1 层：阵亡讣告应明确展示「持续断水，脱水衰竭离世」
        const deathModal = rootR.querySelector('[data-camp-death-modal="1"]');
        assert.ok(deathModal, 'T25: obituary modal renders first');
        assert.ok(deathModal.textContent.includes('持续断水，脱水衰竭离世'));

        // 关闭讣告（等待 R3 落印关闭动效 finishDelayMs=400ms 回调完成）-> 进入第 2 层：黎明简报
        deathModal.querySelector('[data-camp-action="close-death-modal"]').click();
        await new Promise((r) => setTimeout(r, 480));
        const dailyModal = rootR.querySelector('[data-camp-daily-report-modal="1"]');
        assert.ok(dailyModal, 'T26: daily report modal renders after obituary');
        // 短缺按资源聚合去重（2.5 + 1 = 3.5，净水只出现一次）
        const shortageText = dailyModal.querySelector('[data-daily-shortages="1"]')?.textContent || '';
        assert.ok(shortageText.includes('净水（缺口 3.5）'), `expected aggregated 3.5 water shortage, got: ${shortageText}`);
        assert.equal((shortageText.match(/净水/g) || []).length, 1, 'water shortage must be deduplicated');
        // 士气 breakdown 为空但净变动 -3 时展示实际扣减项而非「士气无额外加减项」
        assert.ok(!dailyModal.textContent.includes('士气无额外加减项'));
        assert.ok(dailyModal.querySelector('[data-daily-morale-chips="1"]')?.textContent?.includes('-3'));
        // 已身亡的苏禾不出现在体精透支提示中
        assert.equal(dailyModal.querySelector('[data-daily-exhausted="1"]'), null, 'dead member must not appear in exhausted list');
    } finally {
        panelR.destroy();
        domR.window.close();
    }
});

test('T09 / T10 / T11 / T12: combat-panel escape 2-step confirmation, layout isolation, flee result copy, selected card badge, and <8px tap threshold', async () => {
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('gap:24px'), 'T10: turn-btns isolates escape and end-turn by >=24px');
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('.igs-combat-card-sel-badge'), 'T12: selected card top badge style exists');
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('translateY(-28px)') && COMBAT_PANEL_STYLE_TEXT.includes('translateY(-16px)'), 'T12: hover and selected lifts are split');

    const dom = new JSDOM('<!doctype html><html><body><div id="igs-overlay"></div></body></html>', { url: 'http://127.0.0.1:8000/' });
    const overlay = dom.window.document.getElementById('igs-overlay');
    const session = createSurvivalCombatSession({
        encounterTitle: '铁锈帮伏击',
        enemyName: '铁锈帮匪徒',
        threat: 22,
        onCommitReport: async () => ({ ok: true }),
    });
    const combatPanel = createCombatPanelController(dom.window.document, {
        getSession: () => session,
        reducedMotion: () => true,
        schedule: (fn) => setTimeout(fn, 0),
        clear: (t) => clearTimeout(t),
    });

    try {
        await combatPanel.open(overlay);
        // 开战
        const startBtn = overlay.querySelector('[data-combat-act="start"]');
        assert.ok(startBtn);
        startBtn.click();
        assert.equal(session.state().status, 'battle');

        // T12：模拟 pointerdown -> pointerup 位移 4px (< 8px) 轻点手牌，必须稳定选中并叠加冷银角标
        const firstCard = overlay.querySelector('.igs-combat-hand [data-combat-act="card"]');
        assert.ok(firstCard, 'hand card renders');
        const cardInst = firstCard.getAttribute('data-combat-id');
        const rootEl = overlay.querySelector('#igs-combat-panel');
        const mkPtr = (type, x, y) => {
            const ev = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
            Object.defineProperty(ev, 'pointerId', { value: 1 });
            Object.defineProperty(ev, 'isPrimary', { value: true });
            return ev;
        };
        firstCard.dispatchEvent(mkPtr('pointerdown', 100, 300));
        rootEl.dispatchEvent(mkPtr('pointermove', 103, 302)); // 3.6px < 8px
        rootEl.dispatchEvent(mkPtr('pointerup', 104, 302));   // 4.47px < 8px
        const selectedCard = overlay.querySelector(`.igs-combat-card.is-selected[data-combat-id="${cardInst}"]`);
        assert.ok(selectedCard, 'T12: <8px pointer tap selects the card without drift loss');
        const selBadge = selectedCard.querySelector('.igs-combat-card-sel-badge');
        assert.ok(selBadge && selBadge.textContent.includes('已选中'), 'T12: selected card shows top badge');

        // 撤销选中以显示撤退按钮
        combatPanel.invoke('cancel');

        // T09 / T10：撤退按钮带文字、第一次点击仅进入二次确认态而不直接撤退
        const escBtn1 = overlay.querySelector('[data-combat-act="escape"]');
        assert.ok(escBtn1, 'escape button renders');
        assert.ok(escBtn1.textContent.includes('撤退'), 'T10: escape button displays readable text');
        const r1 = combatPanel.invoke('escape');
        assert.equal(r1.reason, 'combat-escape-confirm', 'T09: first escape click arms confirmation');
        assert.equal(session.state().status, 'battle', 'T09: first click must not flee immediately');
        assert.ok(overlay.textContent.includes('确认撤退？本次威胁不会被解除'));
        assert.ok(overlay.querySelector('[data-combat-act="escape"][data-escape-armed="1"]'));
        assert.ok(overlay.querySelector('[data-combat-act="escape-cancel"]'));

        // 点击取消撤退恢复原状
        combatPanel.invoke('escape-cancel');
        assert.equal(overlay.querySelector('[data-combat-act="escape"]')?.getAttribute('data-escape-armed'), '0');

        // 连续两次撤退确认 -> 进入撤退结算屏（T11）
        combatPanel.invoke('escape');
        combatPanel.invoke('escape');
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(session.state().status, 'ended');
        const finishBtn = overlay.querySelector('[data-combat-act="finish"]');
        assert.ok(finishBtn, 'T11: flee result screen renders finish button');
        assert.equal(finishBtn.textContent, '确认撤退返回');
        assert.ok(overlay.textContent.includes('本次战斗已撤退，营地威胁尚未解除'), 'T11: flee result screen warns threat remains unresolved');
    } finally {
        combatPanel.close();
        dom.window.close();
    }
});
