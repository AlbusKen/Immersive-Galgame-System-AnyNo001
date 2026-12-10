import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { compileCustomBlueprint } from '../src/survival/blueprint-compiler.js';
import { buildCombatBridgePayload } from '../src/survival/camp-arsenal.js';
import { getVehicleExpeditionBonuses } from '../src/survival/outpost-vehicle-engine.js';
import { rollCouncilIssue } from '../src/survival/social-mastery-engine.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';

const CONFIG_PATH = path.resolve('E:/xiangmu/奶龙王一键制卡/output/末日求生卡/survival_config.json');

function loadConfig() {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function makeTurn(turnId, parentTurnId, ordinal, ops, body = '营地运转正常。', playerText = '') {
    const formatted = formatTurnBlock({ batchId: `b_${turnId}`, ops });
    const block = typeof formatted === 'string' ? formatted : (formatted?.block || '');
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: `${playerText}\n${block}`.trim(),
        playerText,
        body,
    };
}

function createMemoryDraftsStore() {
    const byScope = new Map();
    let seq = 1;
    return {
        async enqueueOp(scope, op) {
            const key = String(scope?.key || 'default');
            if (!byScope.has(key)) byScope.set(key, []);
            const item = { id: `draft_${seq++}`, op };
            byScope.get(key).push(item);
            return { ok: true, id: item.id, item };
        },
        async removeOp(scope, id) {
            const key = String(scope?.key || 'default');
            const list = byScope.get(key) || [];
            byScope.set(key, list.filter((x) => x.id !== id));
        },
        getOps(scope) {
            return (byScope.get(String(scope?.key || 'default')) || []).map((x) => x.op);
        },
        getItems(scope) {
            return (byScope.get(String(scope?.key || 'default')) || []).slice();
        },
    };
}

test('Phase 3-4: ops-schema strictly validates all 17 new strategic/social/megaproject/armory ops and rejects unknown fields', () => {
    const validOps = [
        { v: 1, op: 'tech-start', techId: 'eng_manual_salvage' },
        { v: 1, op: 'zeitgeist-pick', routeId: 'iron_curtain' },
        { v: 1, op: 'relic-reverse', mode: 'research_boost' },
        { v: 1, op: 'vehicle-repair' },
        { v: 1, op: 'vehicle-mod-install', modId: 'cargo_bed' },
        { v: 1, op: 'outpost-establish', nodeId: 'node_scrap_rail', kind: 'mining' },
        { v: 1, op: 'outpost-convoy', outpostId: 'outpost_1', enabled: true, escortLevel: 2 },
        { v: 1, op: 'settlement-trade', settlementId: 'rust_caravan', action: 'buy', resource: 'wood', quantity: 2 },
        { v: 1, op: 'settlement-contract-accept', settlementId: 'rust_caravan', resource: 'wood', quantity: 5 },
        { v: 1, op: 'settlement-contract-fulfill', contractId: 'c1' },
        { v: 1, op: 'settlement-diplomacy', settlementId: 'rust_caravan', action: 'intel_exchange' },
        { v: 1, op: 'council-vote', choiceId: 'strict_ration' },
        { v: 1, op: 'megaproject-select', megaprojectId: 'trans_province_radio' },
        { v: 1, op: 'megaproject-contribute', resources: { alloy: 5 } },
        { v: 1, op: 'megaproject-crisis-resolve', outcome: 'victory' },
        { v: 1, op: 'endless-toggle', enabled: true },
        { v: 1, op: 'armory-forge', gearId: 'tactical_scope' },
    ];
    for (const op of validOps) {
        const res = validateOp(op);
        assert.equal(res.ok, true, `expected ${op.op} valid, got ${res.reason}`);
    }
    assert.equal(validateOp({ v: 1, op: 'tech-start', techId: 'eng_manual_salvage', extra: 1 }).reason, 'unknown-field');
    assert.equal(validateOp({ v: 1, op: 'zeitgeist-pick', routeId: 'bad_route' }).ok, false);
    assert.equal(validateOp({ v: 1, op: 'settlement-trade', settlementId: 'rust_caravan', action: 'bad', resource: 'wood', quantity: 1 }).ok, false);
});

test('Phase 1-4 Full Turn Journal E2E: tech research, custom_tech auto-mount, vehicle+outpost, diplomacy, armory forge -> combat bridge, megaproject & day-settle', () => {
    const cfg = loadConfig();

    const customTechRes = compileCustomBlueprint({
        kind: 'custom_tech',
        name: '废土热电回收协议',
        proposerName: '老陶',
        description: '利用窑炉余热反哺直流微网，降低每日燃料消耗。',
        atoms: [
            { id: 'research_speed_pct', amount: 15 },
            { id: 'power_draw', amount: 2 },
        ],
    }, { era: 1 });
    assert.equal(customTechRes.ok, true);
    const customTechBp = customTechRes.blueprint;

    const supplyBody = [
        '[surv:res|wood|+15|补给1][surv:res|wood|+15|补给2][surv:res|wood|+15|补给3]',
        '[surv:res|scrap|+15|补给1][surv:res|scrap|+15|补给2][surv:res|scrap|+15|补给3][surv:res|scrap|+15|补给4]',
        '[surv:res|alloy|+15|补给1][surv:res|alloy|+15|补给2]',
        '[surv:res|component|+15|补给1][surv:res|component|+15|补给2]',
        '[surv:res|fuel|+15|补给1][surv:res|fuel|+15|补给2]',
        '[surv:res|food|+15|补给1][surv:res|food|+15|补给2]',
        '[surv:res|water|+15|补给1][surv:res|water|+15|补给2]',
        '[surv:res|scrip|+15|补给1][surv:res|scrip|+15|补给2][surv:res|scrip|+15|补给3]',
        '[surv:res|medicine|+10|补给]',
        '[surv:res|chemical|+10|补给]',
    ].join('');

    const turns = [
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p34-e2e-seed', protagonist: { name: '林野', occupation: '工兵' } },
        ], `建营物资第一批到位。${supplyBody}`),
        makeTurn('t1b', 't1', 2, [], `建营物资第二批到位。${supplyBody}`),
        makeTurn('t2', 't1b', 3, [
            { v: 1, op: 'tech-start', techId: 'eng_manual_salvage' },
            { v: 1, op: 'custom-blueprint-register', blueprint: customTechBp },
            { v: 1, op: 'vehicle-repair' },
            { v: 1, op: 'vehicle-mod-install', modId: 'cargo_bed' },
            { v: 1, op: 'outpost-establish', nodeId: 'node_abandoned_farm', kind: 'farm' },
            { v: 1, op: 'settlement-trade', settlementId: 'rust_caravan', action: 'buy', resource: 'scrap', quantity: 2 },
            { v: 1, op: 'settlement-diplomacy', settlementId: 'rust_caravan', action: 'intel_exchange' },
            { v: 1, op: 'armory-forge', gearId: 'tactical_scope' },
            { v: 1, op: 'megaproject-select', megaprojectId: 'trans_province_radio' },
            { v: 1, op: 'megaproject-contribute', resources: { alloy: 14, component: 6, scrap: 20 } },
        ], '全线战略立项完成。'),
        makeTurn('t3', 't2', 4, [
            { v: 1, op: 'clock', advance: 4, reason: '工业运转第1日' },
            { v: 1, op: 'clock', advance: 4, reason: '工业运转第2日' },
            { v: 1, op: 'clock', advance: 4, reason: '工业运转第3日' },
        ], '营地平稳运转三天。'),
    ];

    const st = replayJournal(turns, cfg, { sessionId: 'p34-e2e' });
    const reports = st.dayReports || [];

    // 1. Tech + custom_tech auto-mount + research completion
    assert.ok(st.tech.unlockedIds.includes('eng_manual_salvage'), 'eng_manual_salvage should complete after 3 days of settlement');
    assert.ok(st.tech.derivedNodes[customTechBp.id], 'custom_tech blueprint must auto-mount into state.tech.derivedNodes after parent unlocks');

    // 2. Vehicle + mod + outpost + daily outpost settlement
    assert.equal(st.strategic.vehicle.repaired, true, 'vehicle must be repaired');
    assert.ok(st.strategic.vehicle.mods.includes('cargo_bed'), 'cargo_bed mod must be installed');
    const outposts = Object.values(st.strategic.outpostsById || {});
    assert.equal(outposts.length, 1, '1 farm outpost must be established');

    // 3. Diplomacy reputation + trade
    assert.ok(st.diplomacy.settlements.rust_caravan.reputation >= 10, 'rust_caravan reputation should stay healthy/increase');

    // 4. Armory forge + Combat Bridge integration (forged card + vehicle support card)
    assert.ok(Array.isArray(st.camp.forgedGear) && st.camp.forgedGear.some((g) => (g.gearId || g.id) === 'tactical_scope'), 'tactical_scope must be forged');
    const vehBonus = getVehicleExpeditionBonuses(st);
    const bridge = buildCombatBridgePayload(st.camp, {
        customRegistry: st.customRegistry,
        vehicleBonuses: { ...vehBonus, cards: vehBonus.supportCards || [] },
    });
    assert.ok(bridge.forgedCards.some((c) => c.cardId === 'armory_precision_mark'), 'forged tactical_scope card must inject into combat bridge');
    assert.ok(bridge.vehicleSupportCards.length >= 1, 'vehicle cargo_bed support card must inject into combat bridge');

    // 5. Megaproject selected + stage 1 contributed + day-settle grid gate evaluated
    assert.equal(st.megaproject.selectedId, 'trans_province_radio');
    assert.equal(st.megaproject.stages[0].costSatisfied, true, 'stage 1 cost must be satisfied');

    // 6. Day reports contain Phase 3-4 sub-reports (including megaproject power-grid gating)
    assert.ok(reports.length >= 2, 'at least 2 cross-day reports expected');
    const latestReport = reports[reports.length - 1];
    assert.ok(latestReport.tech, 'day report must include tech settlement');
    assert.ok(latestReport.outposts, 'day report must include outposts settlement');
    assert.ok(latestReport.diplomacy, 'day report must include diplomacy settlement');
    assert.ok(latestReport.needsLadder, 'day report must include 5-dim needs ladder');
    assert.ok(latestReport.megaproject, 'day report must include megaproject daily evaluation');
    assert.ok(latestReport.era, 'day report must include era evaluation');
});

test('Phase 3-4 Camp 2.0 UI: Era pill, Tech drawer, Strategy (Outposts/Diplomacy/Megaproject), Survivors (Needs/Mastery/Council), Armory Forge & zero SVG', async () => {
    const cfg = loadConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
    const win = dom.window;
    const draftsStore = createMemoryDraftsStore();
    const scope = { key: 's2-p34-ui', sessionId: 's2-p34-ui' };

    const customTechRes = compileCustomBlueprint({
        kind: 'custom_tech',
        name: '废土热电回收协议',
        proposerName: '老陶',
        description: '回收废热供电。',
        atoms: [{ id: 'research_speed_pct', amount: 15 }],
    }, { era: 1 });

    const supplyBody = '[surv:res|food|+80|补给][surv:res|water|+80|补给][surv:res|wood|+60|补给][surv:res|scrap|+60|补给][surv:res|alloy|+40|补给][surv:res|component|+30|补给][surv:res|fuel|+30|补给][surv:res|scrip|+100|补给][surv:res|medicine|+10|补给][surv:res|chemical|+10|补给]';
    const turns = [
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p34-ui-seed', protagonist: { name: '林野', occupation: '工兵' } },
            { v: 1, op: 'custom-blueprint-register', blueprint: customTechRes.blueprint },
            { v: 1, op: 'survivor-meet', survivorId: 'm2', name: '陈工', recipe: { kitId: 'survival_v1', picks: { hair: 'short' } } },
            { v: 1, op: 'recruit', survivorId: 'm2' },
            { v: 1, op: 'survivor-meet', survivorId: 'm3', name: '苏医', recipe: { kitId: 'survival_v1', picks: { hair: 'bun' } } },
            { v: 1, op: 'recruit', survivorId: 'm3' },
            { v: 1, op: 'survivor-meet', survivorId: 'm4', name: '雷盾', recipe: { kitId: 'survival_v1', picks: { hair: 'buzz' } } },
            { v: 1, op: 'recruit', survivorId: 'm4' },
            { v: 1, op: 'clock', advance: 4, reason: '第1日' },
            { v: 1, op: 'clock', advance: 4, reason: '第2日' },
            { v: 1, op: 'clock', advance: 4, reason: '第3日' },
            { v: 1, op: 'clock', advance: 4, reason: '第4日触发营火议事' },
        ], `营地起步并满编四人。${supplyBody}`),
    ];

    const panel = createCampPanel({
        global: win,
        draftsStore,
        replayCampWithDrafts: async () => {
            const pendingItems = draftsStore.getItems(scope);
            const pendingOps = draftsStore.getOps(scope);
            const replayed = replayWithPendingDrafts(turns, pendingOps, cfg, { sessionId: scope.sessionId });
            const survById = replayed.preview.survivors.byId;
            if (survById.lead) survById.lead.mastery = { construction: { xp: 300, level: 4 }, mechanics: { xp: 500, level: 5 } };
            return {
                ok: true,
                scope,
                config: cfg,
                snapshot: { status: 'idle', headTurnId: 't1', turns },
                pendingItems,
                ...replayed,
            };
        },
    });

    await panel.open();
    const root = win.document.getElementById('igs-survival-camp-panel');
    assert.ok(root, 'camp panel root must mount');
    assert.ok(root.querySelector('[data-camp-era]'), 'header Era pill must render');

    // 1. Tech drawer: track switch + AI derived tech + tech-start
    root.querySelector('[data-camp-action="toggle-drawer"][data-drawer="tech"]').click();
    const techDrawer = root.querySelector('[data-camp-tech-drawer="1"]');
    assert.ok(techDrawer, 'tech drawer must render');
    assert.ok(techDrawer.querySelector(`[data-derived-tech-id="${customTechRes.blueprint.id}"]`), 'AI derived tech must appear in tech drawer');
    techDrawer.querySelector('[data-camp-action="tech-start"][data-tech-id="eng_manual_salvage"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'tech-start' && o.techId === 'eng_manual_salvage'), 'tech-start op must enqueue');

    // 2. Strategy drawer: outposts -> vehicle-repair + outpost-establish; diplomacy -> trade; megaproject -> select
    root.querySelector('[data-camp-action="open-drawer"][data-drawer="strategy"]').click();
    assert.ok(root.querySelector('[data-camp-strategy-drawer="1"]'), 'strategy drawer must render');
    root.querySelector('[data-camp-action="vehicle-repair"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'vehicle-repair'), 'vehicle-repair op must enqueue');

    root.querySelector('[data-camp-action="strategy-subtab"][data-subtab="diplomacy"]').click();
    assert.ok(root.querySelector('[data-strat-diplomacy="1"]'), 'diplomacy subtab must render');
    root.querySelector('[data-camp-action="settlement-trade"][data-trade-action="buy"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'settlement-trade'), 'settlement-trade op must enqueue');

    root.querySelector('[data-camp-action="strategy-subtab"][data-subtab="megaproject"]').click();
    assert.ok(root.querySelector('[data-strat-megaproject="1"]'), 'megaproject subtab must render');
    root.querySelector('[data-camp-action="megaproject-select"][data-mp-id="trans_province_radio"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'megaproject-select' && o.megaprojectId === 'trans_province_radio'), 'megaproject-select op must enqueue');

    // 3. Arsenal drawer: Armory Forge + Combat Bridge preview
    root.querySelector('[data-camp-action="open-drawer"][data-drawer="arsenal"]').click();
    assert.ok(root.querySelector('[data-camp-armory-forge="1"]'), 'armory forge section must render');
    assert.ok(root.querySelector('[data-camp-combat-bridge="1"]'), 'combat bridge preview section must render');
    root.querySelector('[data-camp-action="armory-forge"][data-gear-id="tactical_scope"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'armory-forge' && o.gearId === 'tactical_scope'), 'armory-forge op must enqueue');

    // 4. Survivors tab: 5-dim Needs Ladder + Lv.5 master recipe + Craft Mastery badges + Campfire Council voting
    root.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(root.querySelector('[data-camp-needs-ladder="1"]'), '5-dim needs ladder must render on survivors tab');
    assert.ok(root.querySelector('[data-master-recipes="1"]'), 'Lv.5 master recipes strip must render');
    assert.ok(root.querySelector('[data-surv-mastery="1"]'), 'survivor craft mastery badges must render');
    const councilCard = root.querySelector('[data-camp-council-card="1"]');
    assert.ok(councilCard, 'campfire council card must render for >=4 members');
    const voteBtn = councilCard.querySelector('[data-camp-action="council-vote"]');
    assert.ok(voteBtn, 'council vote choice button must render');
    voteBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'council-vote'), 'council-vote op must enqueue');

    // 5. Strict zero inline SVG invariant
    assert.equal(root.querySelectorAll('svg').length, 0, 'camp panel 2.0 must contain zero inline SVG');

    panel.destroy();
    dom.window.close();
});
