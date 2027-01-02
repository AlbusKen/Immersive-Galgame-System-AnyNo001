import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { applyThreatPlanOp } from '../src/survival/threat-intel-engine.js';
import { createCampPanel, shouldTriggerThreatArrivalModal } from '../src/visual/survival/camp-panel.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { getRegionSurveyMapUrl } from '../src/visual/survival/camp-panel-icons.js';
import { createExpeditionPanel, EXPEDITION_PANEL_ROOT_ID, EXPEDITION_PLAN_CSS } from '../src/visual/survival/expedition-panel.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeFakeZeroLayerEnv(initialStatus = 'published') {
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-init',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'panel-seed' }],
        }).block}`,
        body: '营火刚刚点燃。',
    };
    const turns = [t1];
    let revision = 1;
    let status = initialStatus;
    const listeners = new Set();

    const api = {
        zeroLayer: {
            async getSnapshot(query) {
                if (!query || query.version !== 1) return { ok: false, error: { code: 'unsupported-version' } };
                const head = turns[turns.length - 1];
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-panel',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision,
                        headTurnId: head.turnId,
                        currentBody: head.body,
                        status,
                        snapshotToken: `tok-${revision}-${status}`,
                    },
                };
            },
            async readHistory() {
                return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
            },
            subscribe(fn) {
                listeners.add(fn);
                return () => listeners.delete(fn);
            },
        },
        setStatus(next) {
            status = next;
            revision += 1;
            for (const fn of listeners) fn({ kind: 'changed' });
        },
    };
    return { api, turns };
}

test('expedition map filters stable pins and removes the discovery action when a ring is full', async () => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const config = getSampleConfig();
    const { turns } = makeFakeZeroLayerEnv();
    const preview = replayJournal(turns, config);
    preview.era = 2;
    preview.flags.onboardingGiftClaimed = true; // 首次营地引导会强制跳转至建设页。
    preview.regions.pendingClues = 2;
    preview.regions.discovered = [1, 1, 1, 1, 2].map((ring, i) => ({ id: `site${i}`, name: `旧址${i}`, ring }));
    const panel = createCampPanel({ global: dom.window, replayCampWithDrafts: async () => ({
        ok: true, preview, config, pendingItems: [], pendingOps: [], snapshot: { turns },
    }) });
    try {
        await panel.open({ tab: 'expedition' });
        assert.equal(panel.getState().activeTab, 'expedition');
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const get = selector => root.querySelector(selector);
        const signal = '[data-camp-action="discover-new-region"]';
        const pin = '.igs-exp-map [data-dest-card="site4"]';
        const coords = get(pin).getAttribute('style');
        assert.match(get(signal).textContent, /破译新信号（余 2 条线索）/);
        get('.igs-exp-ring-tab[data-ring="1"]').click();
        assert.equal(root.querySelectorAll('.igs-exp-map .igs-exp-site').length, 6);
        assert.equal(get(pin), null);
        assert.equal(get(signal), null);
        assert.match(get('.igs-exp-fog-card').textContent, /本环已探明（6\/6）/);
        get('.igs-exp-ring-tab[data-ring="2"]').click();
        assert.equal(get(pin).getAttribute('style'), coords);
        assert.equal(get(pin).getAttribute('aria-pressed'), 'true');
        assert.equal(get('[data-camp-action="exp-depart-squad"]').dataset.destId, 'site4');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('探索规划：七种开局地形切换测绘图，旧档和未知地形保留旧砖窑底图', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const config = getSampleConfig();
    const preview = replayJournal(makeFakeZeroLayerEnv().turns, config, { sessionId: 'survey' });
    const panel = createExpeditionPanel({
        global: dom.window, replayCampWithDrafts: async () => ({ ok: true, config, preview }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    const sitesBg = () => dom.window.document.querySelector(`#${EXPEDITION_PANEL_ROOT_ID} .igs-exp-sites`)
        .style.getPropertyValue('--igs-region-survey-bg');
    const fallback = getRegionSurveyMapUrl();
    assert.match(fallback, /\/survival-camp\/region-survey-map\.webp$/);
    assert.ok(EXPEDITION_PLAN_CSS.includes(`background: var(--igs-region-survey-bg, url("${fallback}")) center / cover`));
    delete preview.camp.initialTerrain;
    delete preview.camp.terrainId;
    await panel.open();
    assert.equal(sitesBg(), `url("${fallback}")`);
    for (const id of [null, '', 'unknown']) assert.equal(getRegionSurveyMapUrl(id), fallback);
    const aliases = { brick_kiln: 'yard', riverbank: 'river', farmland: 'farm', scrapyard: 'scrap',
        highway_gate: 'gate', fortress_wall: 'wall', substation: 'power' };
    for (const [terrainId, alias] of Object.entries(aliases)) {
        const url = getRegionSurveyMapUrl(terrainId);
        assert.ok(url.endsWith(`/survival-camp/region-survey-${terrainId === 'brick_kiln' ? 'map' : terrainId}.webp`));
        assert.equal(getRegionSurveyMapUrl(alias), url);
        preview.camp.initialTerrain = { terrainId };
        await panel.refresh();
        assert.equal(sitesBg(), `url("${url}")`);
    }
    delete preview.camp.initialTerrain;
    preview.camp.terrainId = 'riverbank';
    await panel.refresh();
    assert.equal(sitesBg(), `url("${getRegionSurveyMapUrl('riverbank')}")`);
});

test('camp panorama keeps five supplies, folds the depot, and limits the roster to the current zone', async () => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const config = getSampleConfig();
    const { turns } = makeFakeZeroLayerEnv();
    const scope = { sessionId: 'sess-panel', branchId: 'main', headTurnId: 't-1' };
    const preview = replayJournal(turns, config, scope);
    const { camp, survivors, zones, expeditions } = preview;
    zones.byId.farm_slope.unlocked = true;
    for (const [id, name] of Object.entries({ lead: '林野', local: '老陶', farm: '阿七', away: '苏野' })) {
        survivors.byId[id] = { id, name, status: 'member', roleTitle: '幸存者', stamina: 80, energy: 90 };
    }
    camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    camp.lots['lot-1a'].workers = ['local'];
    camp.lots['lot-1b'].zoneId = 'farm_slope';
    camp.lots['lot-1b'].project = { buildingId: 'tent', status: 'building', workers: ['farm'], progress: 0, buildDays: 1 };
    camp.assignments = { local: 'lot-1a', farm: 'build:lot-1b', away: 'lot-1a' };
    expeditions.byId.scout = { expId: 'scout', mode: 'delegated', status: 'active', destName: '旧城医院', squad: ['away'], nodes: [], currentNodeIndex: 0 };
    camp.resources.scrip = 7;
    const replayCampWithDrafts = async () => ({
        ok: true, config, scope, preview, authoritative: preview, pendingItems: [], pendingOps: [], snapshot: { status: 'published', turns },
    });
    const panel = createCampPanel({
        global: dom.window, replayCampWithDrafts, draftsStore: createDraftsStore({ indexedDB: null }),
        spriteProvider: { resolveAsync: async () => ({ url: 'portrait.webp' }) },
    });
    const expedition = createExpeditionPanel({ global: dom.window, replayCampWithDrafts });
    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const get = (selector) => root.querySelector(selector);
        const style = (selector) => dom.window.getComputedStyle(get(selector));
        const ledger = () => [...root.querySelectorAll('.igs-ledger [data-camp-res]')].map((item) => item.dataset.campRes);
        const expected = ['food', 'water', 'wood', 'scrap', 'meds'];
        assert.deepEqual(ledger(), expected);
        for (const id of ['wood', 'scrap', 'meds']) {
            const chip = get(`.igs-ledger [data-camp-res="${id}"]`);
            assert.ok(chip.querySelector('.igs-chip-val'));
            assert.equal(chip.querySelector('.igs-chip-delta'), null, `${id} should omit the zero daily delta`);
        }
        const foodDelta = get('.igs-ledger [data-camp-res="food"] .igs-chip-delta');
        assert.equal(foodDelta.dataset.sign, 'neg');
        assert.match(foodDelta.textContent, /^-\d/);
        assert.equal(style('.igs-command-time').whiteSpace, 'nowrap');
        assert.equal(get('.igs-camp-side-pane').dataset.open, '0');
        const depot = '[data-camp-action="toggle-t2-resources"]';
        assert.equal(get(depot).textContent, '仓库');
        assert.equal(get('.igs-depot').hidden, true);
        get(depot).click();
        assert.deepEqual(ledger(), expected);
        assert.equal(get('.igs-depot').hidden, false);
        get('[data-depot-tab="stock"]').click();
        assert.equal(get('#igs-depot-stock').hidden, false);
        assert.equal(get('#igs-depot-stock [data-camp-res="scrip"] .igs-depot-caption > span').textContent, '7');
        assert.equal(get('#igs-depot-stock [data-camp-res="power"]'), null, 'zero stock should not occupy a depot slot');
        get(depot).click();
        assert.equal(get('.igs-depot').hidden, true);

        const roster = () => get('[data-camp-zone-roster]');
        const ids = () => [...roster().querySelectorAll('[data-survivor-id]')].map((row) => row.dataset.survivorId);
        assert.deepEqual(ids(), ['lead', 'local']);
        assert.match(roster().textContent, /当前区域 · 旧砖窑内院\s*2人/);
        assert.doesNotMatch(roster().textContent, /苏野|阿七|区外|其他区域/);
        assert.equal(roster().querySelectorAll('button[data-camp-action="interact-survivor"] img').length, 2);
        get('[data-camp-action="switch-zone"][data-zone-id="farm_slope"]').click();
        assert.deepEqual(ids(), ['lead', 'farm']);
        assert.equal(roster().dataset.campZoneRoster, 'farm_slope');
        assert.match(roster().textContent, /施工 · 帆布帐篷/);
        assert.doesNotMatch(roster().textContent, /老陶|苏野|区外|其他区域/);

        assert.doesNotMatch(get('.igs-camp-objectives').textContent, /剩余 3 日|酸雨前兆/);
        assert.match(get('.igs-camp-objectives').textContent, /建造帆布帐篷/);
        for (const goal of root.querySelectorAll('.igs-camp-objectives, .igs-camp-objectives > *')) {
            assert.equal(parseFloat(dom.window.getComputedStyle(goal).borderLeftWidth) || 0, 0);
        }
        assert.doesNotMatch(CAMP_PANEL_CSS, /\.(?:igs-phase-goal|igs-camp-objectives)::before\s*\{/);
        assert.equal(get('.igs-advance').textContent, '休整至白天 (+6.0h)');
        assert.match(CAMP_PANEL_CSS, /button\.igs-advance\s*\{[^}]*18\.5px/);
        assert.equal(get('.igs-advance img, .igs-camp-orders img'), null);
        get('[data-camp-action="switch-zone"][data-zone-id="kiln_yard"]').click();
        assert.equal(panel.getState().mapViewMode, 'oil');
        assert.ok(get('[data-camp-walk-surface="1"] [data-camp-roaming-layer]'));
        assert.equal(style('.igs-camp-plot').display, 'none');
        get('.igs-camp-orders [data-camp-action="build-on-map"]').click();
        assert.equal(panel.getState().mapViewMode, 'desk');
        assert.equal(get('.igs-camp-side-pane').dataset.open, '0');
        assert.ok(get('[data-camp-walk-surface="0"] .igs-desk-empty-mark'));
        assert.equal(get('[data-camp-roaming-layer]'), null);
        get('.igs-camp-lot-node[data-camp-select-lot="lot-1c"]').click();
        assert.equal(get('.igs-camp-body').dataset.building, '1');
        assert.equal(style('.igs-camp-map-pane').right, '0px');
        assert.equal(style('.igs-camp-side-pane').bottom, '0px');
        assert.equal(style('.igs-command-desk').display, 'none');
        assert.ok(get('[data-camp-action="build-start"][data-lot-id="lot-1c"]'));
        get('[data-camp-action="close-drawer"]').click();
        assert.equal(panel.getState().mapViewMode, 'desk');
        assert.ok(get('.igs-camp-orders [data-camp-tab-mode="desk"][data-active="1"]'));
        get('.igs-camp-orders [data-camp-tab-mode="oil"]').click();
        assert.equal(panel.getState().mapViewMode, 'oil');
        assert.equal(style('.igs-zone-portal-sign').fontSize, '11.5px');
        assert.ok(get('[data-camp-walk-surface="1"] [data-camp-roaming-layer]'));
        assert.equal(get('.igs-camp-side-pane').dataset.open, '0');
        assert.equal(get('.igs-camp-body').dataset.building, '0');
        assert.equal(style('.igs-command-desk').display, 'flex');

        get('.igs-camp-orders [data-tab="expedition"]').click();
        assert.ok(get('.igs-exp-plan .igs-exp-landscape img:not([hidden])'));
        assert.equal(get('[data-camp-action="discover-new-region"]').disabled, true);
        assert.match(get('.igs-exp-fog-card').textContent, /待获取探索线索/);
        assert.equal(root.querySelectorAll('.igs-exp-map [data-camp-action="exp-select-site"]').length, 2);
        assert.equal(root.querySelectorAll('.igs-exp-people .igs-exp-member').length, 4);
        for (const filter of ['.igs-exp-ring-tabs', '.igs-exp-ring-tab[data-active="1"]', '.igs-exp-fog-badge']) {
            assert.equal(style(filter).backgroundImage, 'none');
            assert.equal(style(filter).backgroundColor, 'rgba(0, 0, 0, 0)');
        }
        assert.equal(style('.igs-exp-ring-tab[data-active="1"]').fontWeight, '600');
        assert.equal(style('.igs-exp-member').minWidth, '0px');
        assert.equal(style('.igs-exp-member').maxWidth, '204px');
        assert.equal(style('.igs-exp-member').overflow, 'hidden');
        assert.equal(style('.igs-exp-skill').flexWrap, 'wrap');
        for (const field of ['.igs-exp-name', '.igs-exp-role']) {
            assert.equal(style(field).textOverflow, 'ellipsis');
        }
        assert.equal(get('[data-camp-action="exp-depart-squad"]').textContent, '率队出发');
        get('.igs-exp-site[aria-pressed="false"]').click();
        assert.equal(get('[data-camp-action="exp-depart-squad"]').dataset.destId, get('.igs-exp-site[aria-pressed="true"]').dataset.destCard);
        get('.igs-exp-launch [data-tab="build"]').click();
        assert.ok(get('.igs-camp-map-pane'));

        await expedition.open();
        const planner = dom.window.document.getElementById(EXPEDITION_PANEL_ROOT_ID);
        assert.ok(planner.querySelector('.igs-exp-plan .igs-exp-headline'));
        const pin = planner.querySelector('.igs-exp-map [data-exp-action="select-site"][aria-pressed="false"]');
        pin.click();
        assert.equal(planner.querySelector('.igs-exp-map [aria-pressed="true"]').dataset.destCard, pin.dataset.destCard);
        assert.equal(planner.querySelector('[data-exp-action="depart-led"]').textContent, '率队出发');
        planner.querySelector('[data-exp-action="toggle-member"][data-member-id="local"]').click();
        assert.equal(planner.querySelector('[data-member-id="local"]').dataset.selected, '1');
        planner.querySelector('[data-exp-action="close"]').click();
        assert.equal(planner.dataset.open, '0');
    } finally {
        expedition.destroy();
        panel.destroy();
        dom.window.close();
    }
});

test('未察觉时实景和图纸都不留预告；对口闲谈无标记也只入账一次', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const config = getSampleConfig();
    const { turns } = makeFakeZeroLayerEnv();
    const scope = { sessionId: 's3', branchId: 'main', headTurnId: 't-1' };
    const preview = replayJournal(turns, config, scope);
    preview.startConfig.seed = 's3';
    preview.camp.established = true;
    preview.survivors.byId.guard = { id: 'guard', name: '柯林', status: 'member', roleTitle: '医护', stamina: 90, energy: 90, dims: { 信任: 60, 好感: 25 } };
    applyThreatPlanOp(preview, { threatId: 'fog', archetype: 'acid_rain', maxIntel: 6 });
    const ops = [];
    const chat = createCampNpcInteraction({ secondaryLlm: { request: async () => '井边的水洼发酸了。' } });
    const panel = createCampPanel({ global: dom.window, survivorNpcChat: chat,
        draftsStore: { enqueueOp: async (_, op) => { ops.push(op); return { ok: true }; } },
        replayCampWithDrafts: async () => ({ ok: true, scope, config, preview, authoritative: preview,
            pendingOps: ops, pendingItems: [], snapshot: { status: 'published', turns } }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    assert.ok((await panel.open()).ok);
    const q = selector => dom.window.document.querySelector(selector);
    const click = async selector => { assert.ok(q(selector), selector); q(selector).click(); await new Promise(resolve => setImmediate(resolve)); };
    const hidden = '.igs-threat-strip,.igs-threat-trace-pin,.igs-desk-threat-stamp,.igs-next-crisis,[data-camp-action="open-desk-threat"]';
    assert.equal(q(hidden), null);
    await click('.igs-camp-orders [data-camp-tab-mode="desk"]');
    assert.equal(q(hidden), null);
    await click('.igs-camp-orders [data-tab="survivors"]');
    await click('.igs-camp-surv-select-hit[data-survivor-id="guard"]');
    for (const text of ['水还好吗？', '你确定？']) {
        const input = q('[data-camp-interact-topic]');
        input.value = text;
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        await click('[data-camp-action="send-npc-chat"]');
    }
    const clues = ops.filter(op => op.op === 'threat-clue');
    assert.equal(clues.length, 1);
    assert.equal(clues[0].channel, 'npc-chat');
    assert.equal(clues[0].clueKey, 'chat:guard|1|0');
});

test('无情报不弹预警，木桌三轨指挥经真实草稿回放方针、派驻与排队，退出恢复实景', async t => {
    const active = { id: 'r14', title: '总攻', status: 'approaching', intelLevel: 0, countdownSlots: 1 };
    const preview = { clock: { day: 14 }, threat: { active } };
    assert.equal(shouldTriggerThreatArrivalModal(preview, null), null);
    active.status = 'arrived';
    assert.ok(shouldTriggerThreatArrivalModal(preview, { arrived: true }));
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const { api, turns } = makeFakeZeroLayerEnv();
    dom.window.AutoCardUpdaterAPI = api;
    const cfg = getSampleConfig();
    cfg.starterMembers = [{ id: 'guard', name: '柯林' }];
    turns[0].input = formatTurnBlock({ batchId: 'b-defense', ops: [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'panel-seed' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑' },
        { v: 1, op: 'threat-plan', threatId: 'acid', title: '强酸暴雨', archetype: 'acid_rain', maxIntel: 3 },
        { v: 1, op: 'threat-clue', channel: 'igs-event' },
    ] }).block;
    const app = bootstrapSurvivalIGS({ global: dom.window, indexedDB: null, startupDelayMs: 0,
        autoAttachMagicWand: false, autoAttachExplorationPill: false, survivalConfig: cfg });
    t.after(async () => { await app.shutdown(); dom.window.close(); });
    await app.logicalSource.read({ force: true });
    assert.ok((await app.openCampPanel()).ok);
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    const q = selector => root.querySelector(selector);
    const click = async selector => {
        assert.ok(q(selector), selector);
        q(selector).click();
        await new Promise(resolve => setTimeout(resolve, 25));
    };
    assert.equal(q('.igs-threat-action-btn').textContent, '防灾');
    assert.match(q('.igs-camp-objectives').textContent, /剩余 3 日/);
    await click('.igs-threat-action-btn');
    assert.equal(root.querySelectorAll('.igs-command-pin').length, 3);
    assert.equal(q('.igs-camp-lot-node,[data-camp-roamer-id]'), null);
    await click('[data-stance="protect_yield"]');
    await click('.igs-command-pin[data-zone-key="water_farm"]');
    assert.equal(root.querySelectorAll('[data-command-card] [data-work-kind="prep"]').length, 3);
    assert.equal(q('[data-command-card] [data-target-id="flame_barrels"]'), null);
    await click('[data-camp-action="command-guard"][data-survivor-id="guard"]');
    await click('[data-command-card] [data-target-id="acid_tarps"]');
    const { preview: after, pendingRejected } = await app.replayCampWithDrafts();
    assert.deepEqual(pendingRejected, []);
    assert.equal(after.camp.defensePlan.stance, 'protect_yield');
    assert.equal(after.camp.defensePlan.zones.water_farm.survivorId, 'guard');
    assert.equal(after.camp.workQueue.find(j => j.targetId === 'acid_tarps').zoneKey, 'water_farm');
    assert.match(q('.igs-command-pin[data-zone-key="water_farm"]').textContent, /施工/);
    await click('[data-camp-action="exit-command"]');
    assert.ok(q('.igs-camp-shell[data-view-mode="oil"]'));
});

test('camp-panel: ring lots, build/assign/clock drafts apply instantly and match replayJournal roundtrip', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const { api: fakeAcu, turns } = makeFakeZeroLayerEnv('published');
    dom.window.AutoCardUpdaterAPI = fakeAcu;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
    });

    try {
        await appApi.logicalSource.read({ force: true });

        assert.equal(dom.window.document.getElementById(CAMP_LAUNCHER_ID), null);

        // 打开面板
        const opened = await appApi.openCampPanel({ lotId: 'lot-1a' });
        assert.equal(opened.ok, true);
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(panel);
        assert.equal(panel.getAttribute('data-open'), '1');

        // 打开面板后默认油画实景（仅展示已建成建筑，隐藏空地与锁定废墟位）；切至「布防图纸」进行全环地块建设
        assert.equal(panel.querySelectorAll('.igs-camp-lot-node[data-locked="1"]').length, 0, 'oil mode hides locked build pads');
        assert.equal(panel.querySelectorAll('.igs-camp-lot-node[data-empty="1"]').length, 0, 'oil mode hides empty build pads');
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));

        // 校验环形地块：core、lot-1a..1d 解锁，lot-2a/2b 未解锁；且全部采用正规 WebP 美术素材，零 SVG 简笔画
        const lockedNodes = panel.querySelectorAll('.igs-camp-lot-node[data-locked="1"]');
        assert.equal(lockedNodes.length, 2, 'ring 2 lots should be locked initially');
        assert.equal(panel.querySelectorAll('.igs-camp-lot-node').length, cfg.lots.length);
        assert.equal(panel.querySelector('[data-camp-ring-stage]').querySelectorAll('svg').length, 0, 'camp map and buildings must not contain inline SVG sketches');
        assert.equal(panel.querySelectorAll('img.igs-camp-terrain-bg').length, 1, 'terrain map bitmap should render');
        assert.ok(panel.querySelectorAll('img.igs-camp-art-img').length >= 10, 'game art thumbnails and resource icons should render');

        // 在 lot-1a 点击建造「帆布帐篷」
        const buildTentBtn = panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1a"][data-building-id="tent"]');
        assert.ok(buildTentBtn, 'tent build button should exist on lot-1a');
        assert.equal(buildTentBtn.disabled, false);
        buildTentBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        // 面板立即切换到在建态，写入 1 条待提交草稿，且不渲染右下角撤回抽屉（按产品决策移除）
        assert.equal(panel.querySelector('.igs-camp-pending-drawer'), null, 'bottom-right pending undo drawer must not render');
        assert.equal(panel.querySelector('[data-camp-action="remove-draft"]'), null, 'remove-draft button must not render');
        let midView = await appApi.replayCampWithDrafts();
        assert.equal(midView.pendingItems.length, 1);
        assert.ok(panel.textContent.includes('新建施工中：帆布帐篷'));

        // 指派施工工人下拉菜单展示中文化岗位/闲置状态且不含裸 ID
        const assignSelect = panel.querySelector('select[data-camp-assign-select="build:lot-1a"]');
        assert.ok(assignSelect, 'assign worker dropdown should render');
        assert.ok(!assignSelect.textContent.includes('lot-1a'), 'dropdown must not expose raw lot IDs');
        assert.ok(
            assignSelect.options[0]?.textContent?.includes('·闲') || assignSelect.options[0]?.textContent?.includes('闲置'),
            'idle workers should sort first',
        );

        // 指派施工工人到 build:lot-1a
        const assignBtn = panel.querySelector('[data-camp-action="assign-worker"][data-post="build:lot-1a"]');
        assert.ok(assignBtn, 'assign build worker button should render for active project');
        assignBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        midView = await appApi.replayCampWithDrafts();
        assert.equal(midView.pendingItems.length, 2);

        // 点击「结束今日 (+4)」跨日结算，帆布帐篷（1天工期）应即时竣工
        const endDayBtn = panel.querySelector('[data-camp-action="clock-advance"][data-steps="4"]');
        assert.ok(endDayBtn, 'end-day button should render');
        endDayBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        const afterView = await appApi.replayCampWithDrafts();
        assert.equal(afterView.ok, true);
        assert.equal(afterView.pendingOps.length, 3);
        assert.equal(afterView.preview.clock.day, 2);
        assert.equal(afterView.preview.camp.lots['lot-1a'].building?.buildingId, 'tent');
        assert.equal(afterView.preview.camp.beds, 4, 'tent completion should raise beds to 4');

        // 已竣工的非核心建筑支持「拆除（退还 50%）」按钮，可腾出地块避免内环卡死
        const demolishBtn = panel.querySelector('[data-camp-action="build-demolish"][data-lot-id="lot-1a"]');
        assert.ok(demolishBtn, 'completed non-core building should offer demolish button');

        // 切换到「成员」页：严禁出现任何「调整立绘 / 立绘定制」按钮
        const membersTab = panel.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]');
        assert.ok(membersTab, 'members tab button should exist');
        membersTab.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(panel.querySelector('[data-camp-action="open-sprite-editor"]'), null, 'mid-game sprite editor buttons must be removed');

        // 关键验收：把面板生成的草稿 ops 放入正式第 2 回合，经第 11 步引擎独立重放，与面板预览态 100% 一致
        const t2Simulated = {
            turnId: 't-2',
            parentTurnId: 't-1',
            ordinal: 2,
            input: `提交建设\n${formatTurnBlock({ batchId: 'b-panel', ops: afterView.pendingOps }).block}`,
            body: '营地顺利完成当日部署。',
        };
        const engineRoundtrip = replayJournal([...turns, t2Simulated], cfg, { sessionId: 'sess-panel' });
        assert.deepEqual(engineRoundtrip.camp.resources, afterView.preview.camp.resources);
        assert.deepEqual(engineRoundtrip.camp.lots['lot-1a'].building, afterView.preview.camp.lots['lot-1a'].building);
        assert.equal(engineRoundtrip.camp.beds, afterView.preview.camp.beds);
        assert.equal(engineRoundtrip.clock.day, afterView.preview.clock.day);
        assert.equal(engineRoundtrip.camp.morale, afterView.preview.camp.morale);
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('camp-panel: remains fully interactive during zero-layer busy exploration and supports build-cancel without pending undo drawer', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const { api: fakeAcu } = makeFakeZeroLayerEnv('busy');
    dom.window.AutoCardUpdaterAPI = fakeAcu;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
    });

    try {
        await appApi.logicalSource.read({ force: true });
        await appApi.openCampPanel({ lotId: 'lot-1b' });
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 零层 busy 期展示非阻塞提示，切至布防图纸后依然允许开工与取消施工，且不渲染右下角撤回抽屉
        const exploreBadge = panel.querySelector('.igs-camp-explore-tag');
        assert.equal(exploreBadge?.getAttribute('data-busy'), '1');
        assert.equal(panel.querySelector('.igs-camp-pending-drawer'), null);
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));

        const buildWellBtn = panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1b"][data-building-id="well"]');
        assert.ok(buildWellBtn);
        assert.equal(buildWellBtn.disabled, false);
        buildWellBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        let view = await appApi.replayCampWithDrafts();
        assert.equal(view.preview.camp.lots['lot-1b'].project?.buildingId, 'well');
        assert.equal(view.pendingItems.length, 1);

        // 点击地块详情里的「取消施工」按钮 -> 立刻终止施工并退料
        const cancelBtn = panel.querySelector('[data-camp-action="build-cancel"][data-lot-id="lot-1b"]');
        assert.ok(cancelBtn, 'in-progress lot should offer build-cancel');
        cancelBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        view = await appApi.replayCampWithDrafts();
        assert.equal(view.pendingItems.length, 2);
        assert.equal(view.preview.camp.lots['lot-1b'].project, null);

        // 选中未解锁外环地块 lot-2a -> 展示锁定提示，无建造按钮
        const lot2Btn = panel.querySelector('[data-camp-select-lot="lot-2a"]');
        assert.ok(lot2Btn);
        lot2Btn.click();
        assert.ok(panel.textContent.includes('需升级围墙解锁至第 2 环'));
        assert.equal(panel.querySelector('[data-camp-action="build-start"]'), null);
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});
