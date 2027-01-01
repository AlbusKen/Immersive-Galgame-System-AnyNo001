import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
    ARMORY_FORGE_RECIPES, applyArmoryForgeOp, applyCampCraft,
    buildCombatBridgePayload, canForgeArmoryGear,
    consumeCampCombatPrep, listUnlockedArmoryRecipes,
    mergeUnifiedTacticalBag, normalizeTacticalItemId,
} from '../src/survival/camp-arsenal.js';
import { applyBuildStart, applyProductionBillSet } from '../src/survival/camp-engine.js';
import {
    RECIPES, V2_BUILDING_CATALOG, isBuildingUnlocked, isRecipeUnlocked, getRecipe,
    checkRecipe, collectUnlockedBlueprintIds, createRecipeContext,
} from '../src/survival/industry-engine.js';
import {
    BACKBONE_TECH_MAP, applyTechStartOp, applyZeitgeistPickOp, createInitialTechState,
    listVisibleBackboneTechs, settleTechDailyProgress,
} from '../src/survival/tech-zeitgeist-engine.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { expeditionSupplies } from '../src/visual/survival/expedition-panel.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const scope = { sessionId: 'arsenal', branchId: 'main', headTurnId: 't1' };
const turns = [{
    turnId: 't1', parentTurnId: null, ordinal: 1, body: '营火点燃',
    input: formatTurnBlock({ batchId: 'init', ops: [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'arsenal' },
    ] }).block,
}];
const start = () => replayJournal(turns, config, scope);
const ids = (list) => list.map((entry) => entry.id);
const basicGear = ['wooden_club', 'spiked_mace', 'makeshift_vest'];
const craft = RECIPES.filter(r => r.destination !== 'resources');
const basicCraft = ['hot_meal', 'cloth_bandage', 'trail_ration', 'caltrops', 'smoke_bomb'];

async function mount(t, preview) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => ({
            ok: true, config, scope, preview, authoritative: preview, pendingItems: [], pendingOps: [],
            snapshot: { status: 'published', turns },
        }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    assert.ok((await panel.open({ lotId: 'lot-1a' })).ok);
    return { panel, root: dom.window.document.getElementById(CAMP_PANEL_ROOT_ID) };
}

test('starter kits can be made from opening resources; forged stats and cards reach combat', () => {
    const state = start();
    assert.deepEqual(ids(listUnlockedArmoryRecipes(state)), basicGear);
    assert.deepEqual(ids(craft.filter(recipe => checkRecipe(recipe, createRecipeContext(state, config), 'camp-craft').ok)), basicCraft);
    for (const gearId of basicGear) assert.equal(applyArmoryForgeOp(state, config, { gearId }).ok, true);
    for (const recipeId of basicCraft) assert.equal(applyCampCraft(state, config, { recipeId }).ok, true);
    assert.equal(state.camp.resources.meds, 5);
    const bridge = buildCombatBridgePayload(state.camp);
    assert.deepEqual(bridge.forgedCards.map((card) => card.name), ['木棒敲击', '钉棒重击', '简易护身']);
    assert.equal(bridge.statBonuses.atk, 3);
    assert.equal(bridge.statBonuses.def, 2);
    assert.equal(bridge.statBonuses.shield, 2);
    assert.equal(bridge.battleBuff.id, 'hot_meal');
});

test('advanced recipes require either the matching tech or the actual blueprint before spending', () => {
    const state = start();
    const { camp, tech } = state;
    Object.assign(camp.resources, { alloy: 20, chemical: 10, component: 5 });
    const before = structuredClone(camp);
    const locked = { ok: false, reason: 'recipe-locked' };
    assert.deepEqual(applyCampCraft(state, config, { recipeId: 'ammo_pack' }), locked);
    assert.deepEqual(applyArmoryForgeOp(state, config, { gearId: 'scrap_firearm', allowDuplicate: true }), locked);
    assert.deepEqual(camp, before);
    assert.equal(checkRecipe(getRecipe('ammo_pack'), createRecipeContext(null, config), 'camp-craft').reason, 'recipe-locked');
    assert.equal(canForgeArmoryGear(camp, config, 'scrap_firearm').reason, 'recipe-locked');
    for (const recipe of [...craft, ...ARMORY_FORGE_RECIPES]) {
        if ([...basicGear, ...basicCraft].includes(recipe.id)) continue;
        assert.ok(BACKBONE_TECH_MAP[recipe.requiredTechId]);
        assert.equal(recipe.requiredBlueprintId, `bp_${recipe.id}`);
        assert.equal(isRecipeUnlocked(recipe, state), false);
        assert.equal(isRecipeUnlocked(recipe, { tech: { unlockedIds: [recipe.requiredTechId] } }), true);
        assert.equal(isRecipeUnlocked(recipe, { tech: { unlockedBlueprints: [recipe.requiredBlueprintId] } }), true);
    }
    tech.relicInventory = ['metal', { blueprintId: 'bp_ammo_pack' }];
    tech.unlockedBlueprints.push('bp_scrap_firearm');
    assert.deepEqual(collectUnlockedBlueprintIds(state), new Set(['bp_scrap_firearm', 'bp_ammo_pack']));
    const bagItems = [
        { id: 'loot_1', itemId: 'bp_flashbang' }, { blueprintId: 'bp_stim_shot' },
        { id: 'bp_serrated_machete' }, { id: 'bp_frag_grenade', lockedByResearch: true },
    ];
    assert.deepEqual(collectUnlockedBlueprintIds({ protagonist: { bagItems } }),
        new Set(['bp_flashbang', 'bp_stim_shot', 'bp_serrated_machete']));
    assert.equal(applyCampCraft(state, config, { recipeId: 'ammo_pack' }).ok, true);
    assert.equal(applyArmoryForgeOp(state, config, { gearId: 'scrap_firearm' }).ok, true);
    assert.deepEqual(applyCampCraft(state, config, { recipeId: 'frag_grenade' }), locked);
    assert.equal(applyTechStartOp(state, { techId: 'mil_melee_forging' }).ok, true);
    settleTechDailyProgress(state, { researchPower: 100 });
    assert.equal(applyArmoryForgeOp(state, config, { gearId: 'serrated_machete' }).ok, true);
    assert.deepEqual(tech.unlockedBlueprints, ['bp_scrap_firearm']);
});

test('expedition merges capped resources with crafted supplies; reports spend packs or loose rounds once', () => {
    const state = start();
    const { camp, tech } = state;
    Object.assign(camp.resources, { scrap: 50, chemical: 5, ammo: 10, bandage: 5, grenade: 4 });
    tech.unlockedIds.push('mil_blackpowder_incendiary', 'eco_bio_fermentation');
    camp.lots['lot-1a'].building = { buildingId: 'workshop', level: 1 };
    camp.lots['lot-1b'].building = { buildingId: 'clinic', level: 1 };
    for (const recipeId of [...ids(craft), 'ammo_pack']) {
        assert.equal(applyCampCraft(state, config, { recipeId }).ok, true, recipeId);
    }
    const supplies = expeditionSupplies(camp, ['lead', 'ally']);
    assert.deepEqual(supplies, {
        food: 2, water: 2, meds: 2, ammo: 12, bandage: 3, grenade: 3,
        caltrops: 1, smoke_bomb: 1, flashbang: 1, ration: 1, stim: 1,
    });
    const items = mergeUnifiedTacticalBag(camp.tacticalBag);
    assert.equal(items.length, 8);
    const effects = (id) => items.find((item) => item.itemId === normalizeTacticalItemId(id)).effects;
    assert.equal(effects('cloth_bandage')[0].amount, 12);
    assert.deepEqual(effects('trail_ration').map((e) => e.amount), [6, 4]);
    assert.equal(effects('flashbang')[0].amount, 6);
    assert.equal(effects('flashbang')[1].status, 'weak');
    consumeCampCombatPrep(camp, [
        { resource: 'craft_cloth_bandage', amount: 1 }, { resource: 'craft:trail_ration', amount: 1 },
        { itemId: 'ammo', amount: 2 }, { resource: 'craft_flashbang', amount: 1 },
        { itemId: 'grenade', amount: 1 }, { itemId: 'stim', amount: 1 },
    ]);
    assert.equal(camp.battleBuff, null);
    assert.deepEqual(camp.tacticalBag, { ammo_pack: 1, caltrops: 1, smoke_bomb: 1 });
    assert.equal(camp.resources.ammo, 11);
    consumeCampCombatPrep(camp, [{ resource: 'craft_ammo_pack', amount: 1 }]);
    assert.deepEqual(camp.tacticalBag, { caltrops: 1, smoke_bomb: 1 });
    consumeCampCombatPrep(camp, [{ itemId: 'ammo', amount: 1 }]);
    assert.equal(camp.resources.ammo, 10);
});

test('亲征爬塔：制作与图纸解锁经日志回放，绷带、干粮和三发弹药只装填并结算一次', async t => {
    const cfg = structuredClone(config);
    cfg.resources.push({ id: 'chemical', name: '化学品', initial: 1 });
    const ops = [];
    const replay = (...next) => {
        for (const op of next) assert.ok(validateOp(op).ok, op.op);
        ops.push(...next);
        const draft = replayWithPendingDrafts(turns, ops, cfg, scope);
        assert.deepEqual(draft.pendingRejected, []);
        return draft.preview;
    };
    const craft = recipeId => ({ v: 1, op: 'camp-craft', recipeId });
    assert.ok(validateOp(craft('flashbang')).ok);
    const { camp } = replay(craft('cloth_bandage'), craft('trail_ration'), {
        v: 1, op: 'custom-blueprint-register',
        blueprint: { id: 'bp_ammo_pack', kind: 'custom_recipe', name: '复装弹药', atoms: [] },
    }, craft('ammo_pack'));
    assert.deepEqual(camp.tacticalBag, { cloth_bandage: 1, trail_ration: 1, ammo_pack: 1 });
    const carriedSupplies = expeditionSupplies(camp, ['lead']);
    const run = replay({
        v: 1, op: 'expedition-depart', expId: 'run', leader: 'lead', squad: [],
        destId: cfg.destinations[0].id, spire: true, carriedSupplies,
    }, { v: 1, op: 'spire-move', expId: 'run', nodeId: 'f1_0' }).expeditions.byId.run;
    const session = createSurvivalCombatSession({
        combatId: run.pendingEncounter.combatId, enemyThreat: 24, combatBridge: buildCombatBridgePayload(camp),
        tacticalBag: {}, supplies: run.broughtSupplies, medsAvailable: run.broughtSupplies.meds,
    });
    t.after(() => session.dispose());
    assert.ok(session.start().ok);
    const items = session.state().battle.items.list;
    assert.equal(items.length, 4);
    assert.deepEqual(Object.fromEntries(items.map(i => [i.itemId, i.count])), { bandage: 1, ammo: 3, ration: 1, camp_medkit: 2 });
    assert.ok(session.act({ type: 'item', itemId: 'bandage', targetId: 'hero' }).ok);
    assert.ok(session.act({ type: 'item', itemId: 'ration' }).ok);
    for (let i = 0; i < 3; i++) assert.ok(session.act({ type: 'item', itemId: 'ammo', targetId: 'foe_1' }).ok);
    assert.ok(session.act({ type: 'escape' }).ok);
    const { reportOp } = await session.finish();
    // 与 survival-combat-host 一致，v1 日志只写入 used，不重复写引擎统计字段。
    const { consumedSupplies, ...report } = reportOp;
    assert.deepEqual(consumedSupplies, { bandage: 1, ration: 1, ammo: 3 });
    assert.deepEqual(report.used, [
        { itemId: 'bandage', amount: 1 }, { itemId: 'ration', amount: 1 }, { itemId: 'ammo', amount: 3 },
    ]);
    const preview = replay(report);
    const turn = { turnId: 't2', parentTurnId: 't1', ordinal: 2, body: '', input: formatTurnBlock({ batchId: 'run', ops }).block };
    const settled = replayJournal([...turns, turn], cfg, { ...scope, headTurnId: 't2' });
    assert.deepEqual(settled.rejectedOps, []);
    for (const state of [preview, settled]) {
        assert.deepEqual(state.expeditions.byId.run.broughtSupplies, { ...carriedSupplies, bandage: 0, ration: 0, ammo: 0 });
        assert.deepEqual(state.camp.tacticalBag, {});
        assert.deepEqual(state.camp.resources, camp.resources);
    }
});

test('industry gates and backbone frontier agree with tech progress and reject missing state', () => {
    const state = start();
    const { camp, tech } = state;
    assert.deepEqual(tech, createInitialTechState());
    assert.deepEqual(ids(listVisibleBackboneTechs(state)), [
        'eng_manual_salvage', 'eco_rain_filter', 'mil_melee_forging', 'soc_emergency_radio',
    ]);
    const build = { lotId: 'lot-1a', buildingId: 'machine_shop' };
    const bill = { recipeId: 'craft_component' };
    assert.equal(applyBuildStart(camp, config, build, { state }).reason, 'building-locked');
    assert.equal(applyProductionBillSet(camp, config, bill, { state }).reason, 'recipe-locked');
    assert.equal(applyProductionBillSet(camp, config, bill).reason, 'recipe-locked');
    for (const [defs, check] of [[V2_BUILDING_CATALOG, isBuildingUnlocked], [RECIPES.filter(r => r.destination === 'resources'), isRecipeUnlocked]]) {
        for (const def of defs) {
            assert.equal(check(def, state), !def.requiredTechId, def.id);
            if (!def.requiredTechId) continue;
            assert.ok(BACKBONE_TECH_MAP[def.requiredTechId]);
            assert.ok(check(def, { tech: { unlockedIds: [def.requiredTechId] } }));
        }
    }
    tech.unlockedIds.push('eng_manual_salvage');
    tech.activeTechId = 'eng_dc_microgrid';
    assert.deepEqual(ids(listVisibleBackboneTechs(tech).filter((n) => n.track === 'engineering')),
        ['eng_manual_salvage', 'eng_dc_microgrid']);
});

test('opening DOM explains current recipes but hides locked gear, future tech, pending derivatives and era-one routes', async (t) => {
    const state = start();
    state.tech.derivedNodes.pending = { id: 'pending', name: '待挂载科技', pendingParent: true };
    state.customRegistry = {
        byId: { bp_stim_shot: { id: 'bp_stim_shot', name: '未开放蓝图', lockedByResearch: true } },
        techs: { waiting: { id: 'waiting', name: '前置未达成' } },
    };
    state.camp.productionBills = [{ id: 'hidden_bill', recipeId: 'assemble_core_cell' }];
    const { root } = await mount(t, state);
    for (const id of basicGear) assert.ok(root.querySelector(`[data-gear-id="${id}"]`));
    for (const id of basicCraft) assert.ok(root.querySelector(`[data-recipe-id="${id}"]`));
    for (const recipe of craft.filter(r => r.requiredTechId && r.era === 1)) {
        const row = root.querySelector(`.igs-camp-craft-row[data-recipe-id="${recipe.id}"]`);
        assert.equal(row.querySelector('button').disabled, true);
        assert.match(row.textContent, /Lv\.1 起/);
        assert.match(row.textContent, /缺科技：黑火药与燃烧剂/);
    }
    for (const recipe of [...ARMORY_FORGE_RECIPES.filter(r => r.requiredTechId), ...craft.filter(r => r.era > 1)]) {
        assert.ok(!root.innerHTML.includes(recipe.id), recipe.id);
        assert.ok(!root.textContent.includes(recipe.name), recipe.name);
    }
    assert(root.querySelector('[data-building-id="tent"]'));
    assert.ok(root.querySelector('[data-bill-recipe-select] option[value="charcoal_fuel"]'));
    assert.ok(root.querySelector('[data-tech-id="eng_manual_salvage"]'));
    assert.doesNotMatch(root.querySelector('[data-camp-tech-drawer]').textContent, /衍生科技|混合科技树|当前无在研项目/);
    assert.equal(root.querySelector('[data-camp-tech-drawer] [data-state="locked"], [data-camp-zeitgeist-section], [data-camp-relic-section], [data-camp-blueprint-section]'), null);
    assert.doesNotMatch(root.innerHTML, /未开放蓝图|前置未达成|待挂载科技|思潮|hidden_bill|assemble_core_cell|eng_dc_microgrid|eng_precision_machining|machine_shop|auto_turret|精密机床|自动哨戒塔/);
});

test('空抽屉保留可用操作，隐藏教学与空列表', async (t) => {
    const { root } = await mount(t, start());
    const orders = root.querySelector('[data-camp-orders-section="1"][data-camp-orders-empty="1"]');
    assert.equal(orders.textContent.replace(/\s+/g, ''), '阶段指令暂无指令');
    const industry = root.querySelector('[data-camp-industry-drawer]');
    assert.deepEqual([...industry.querySelectorAll('.igs-camp-section-title')].map(el => el.textContent),
        ['生产工单', '电网', '气候与热网', '噪音']);
    assert.equal(industry.querySelector('[data-camp-action="bill-add"]').textContent, '添加');
    assert.doesNotMatch(industry.textContent, /尚未配置|跨日自动执行|拉闸错峰|当前营地静默/);
    const blueprints = root.querySelector('[data-camp-blueprints-drawer]');
    assert.equal(blueprints.querySelectorAll('.igs-camp-section').length, 1);
    assert.equal(blueprints.querySelector('.igs-camp-section-title').textContent, '蓝图拟定');
    assert.equal(blueprints.querySelector('[data-camp-action="bp-request-draft"]').textContent, '起草');
    assert.ok(blueprints.querySelector('[data-camp-action="bp-apply-preset"]'));
    assert.doesNotMatch(blueprints.textContent, /快捷示例|已批蓝图|个人图鉴/);
    assert.doesNotMatch(root.querySelector('[data-strat-outposts]').textContent, /尚未设立外围前哨站/);
});

test('制作抽屉仅显示实际库存与加成，开局建造目录优先保留同名配置建筑', async (t) => {
    const state = start();
    const { root, panel } = await mount(t, state);
    const arsenal = () => root.querySelector('[data-drawer-pane="arsenal"]');
    const stock = () => arsenal().querySelector('[data-camp-arsenal-section] .igs-camp-section-head .igs-camp-tag');
    assert.doesNotMatch(root.innerHTML, /兵工厂/);
    assert.doesNotMatch(root.textContent, /永久军械锻造|下场战斗注入预览|暂无军械属性加成|将自动注入战斗牌库|下场生效|战术包 0/);
    assert.equal(stock(), null);
    assert.equal(arsenal().querySelector('[data-camp-combat-bridge], #igs-armory-slots'), null);
    assert.equal(arsenal().querySelector('[data-camp-action="open-depot-gear"]').textContent, '仓库装备 0');
    const club = arsenal().querySelector('[data-armory-gear-id="wooden_club"]');
    assert.match(club.textContent, /削尖木棒/);
    assert.equal(club.textContent.match(/攻击\+1/g)?.length, 1);
    assert.equal(club.querySelector('.igs-camp-craft-tag').textContent, '木棒敲击 · 攻击+1');
    for (const recipe of ARMORY_FORGE_RECIPES) assert.equal(recipe.shortTag, recipe.card.name, recipe.id);
    const lot = root.querySelector('[data-drawer-pane="lot"]');
    assert.equal(lot.textContent.match(/废土菜圃/g)?.length, 1);
    assert.ok(lot.querySelector('[data-camp-build-option="farm"] [data-camp-action="build-start"]'));
    root.querySelector('[data-camp-action="toggle-drawer"][data-drawer="arsenal"]').click();
    assert.equal(arsenal().dataset.active, '1');
    assert.equal(root.querySelector('[data-camp-action="open-drawer"][data-drawer="arsenal"]').textContent, '制作');
    assert.doesNotMatch(arsenal().innerHTML, /兵工厂|军械|锻造/);
    assert.equal(arsenal().querySelector('[data-camp-arsenal-section] .igs-camp-section-title').textContent.trim(), '消耗品');
    assert.equal(arsenal().querySelector('#igs-armory-title').textContent, '装备');
    assert.equal(arsenal().querySelector('[data-gear-id="wooden_club"]').textContent, '打造');

    assert.ok(applyCampCraft(state, config, { recipeId: 'hot_meal' }).ok);
    assert.ok(applyCampCraft(state, config, { recipeId: 'cloth_bandage' }).ok);
    assert.ok(applyArmoryForgeOp(state, config, { gearId: 'wooden_club' }).ok);
    await panel.refresh();
    assert.equal(stock().textContent, '热餐 · 1');
    assert.match(arsenal().querySelector('[data-recipe-id="hot_meal"]').textContent, /已备好/);
    assert.equal(arsenal().querySelector('[data-armory-gear-id="wooden_club"] .igs-forge-count').textContent, '×1');
    assert.equal(arsenal().querySelector('[data-gear-id="wooden_club"]').textContent, '打造');
    const bonus = arsenal().querySelector('[data-camp-combat-bridge="1"]');
    assert.match(bonus.textContent, /作战加成[\s\S]*攻击\s*\+1[\s\S]*木棒敲击/);
    assert.doesNotMatch(arsenal().textContent, /永久|注入/);
});

test('tech, blueprints and relics appear on acquisition; production also waits for the facility', async (t) => {
    const state = start();
    const { tech, camp } = state;
    tech.unlockedIds.push('eng_manual_salvage', 'eng_precision_machining', 'mil_melee_forging');
    tech.unlockedBlueprints.push('bp_flashbang');
    tech.relicInventory.push({ id: 'relic_17', name: '发光残骸' });
    tech.activeTechId = 'eng_dc_microgrid';
    const { root, panel } = await mount(t, state);
    assert.ok(root.querySelector('[data-gear-id="serrated_machete"]'));
    assert.ok(root.querySelector('[data-recipe-id="flashbang"]'));
    assert.ok(root.querySelector('[data-blueprint-id="bp_flashbang"]'));
    assert.ok(root.querySelector('[data-relic-id="relic_17"]'));
    assert.ok(root.querySelector('[data-tech-id="eng_dc_microgrid"][data-state="active"]'));
    assert.ok(root.querySelector('[data-building-id="machine_shop"]'));
    assert.equal(root.querySelector('button[data-recipe-id="frag_grenade"]').disabled, true);
    assert.equal(root.querySelector('option[value="craft_component"]'), null);
    assert.match(root.querySelector('[data-production-recipe="craft_component"]').textContent, /缺达标设施/);
    assert.equal(root.querySelectorAll('[data-zeitgeist-id]').length, 3);
    assert.equal(applyZeitgeistPickOp(state, { routeId: 'iron_curtain' }).ok, true);
    camp.lots['lot-1b'].building = { buildingId: 'machine_shop', level: 1 };
    await panel.refresh();
    assert.ok(root.querySelector('option[value="craft_component"]'));
    assert.equal(root.querySelector('option[value="assemble_core_cell"]'), null);
    assert.equal(root.querySelectorAll('[data-zeitgeist-id]').length, 1);
    assert.ok(root.querySelector('[data-zeitgeist-id="iron_curtain"]'));
});

test('科技抽屉按合并目录展示解锁内容、真实配方和数值收益，建造价反映折扣', async t => {
    const state = start();
    state.tech.unlockedIds.push('eng_manual_salvage', 'eng_dc_microgrid', 'eng_biogas_wind', 'soc_camp_charter');
    const { root, panel } = await mount(t, state);
    const text = id => root.querySelector(`[data-tech-benefits="${id}"]`).textContent;
    assert.match(text('eng_manual_salvage'), /仓储枢纽/);
    assert.match(text('eng_manual_salvage'), /精拆废料制件/);
    assert.match(text('eng_manual_salvage'), /日产量 \+15%/);
    assert.match(text('eng_biogas_wind'), /柴油发电机 Lv\.2、蓄电池组 Lv\.2/);
    assert.match(text('eng_precision_machining'), /高倍瞄具/);
    const storage = root.querySelector('[data-camp-action="build-start"][data-building-id="storage_hub"]');
    const costs = storage.closest('.igs-camp-build-card').querySelectorAll('.igs-camp-kv-pill');
    assert.match(costs[0].textContent, /13$/);
    assert.match(costs[1].textContent, /9$/);

    state.customRegistry.buildings.storage_hub = {
        id: 'storage_hub', name: '改造货栈', requiredTechId: 'eng_dc_microgrid',
        levels: [{ level: 1, effects: {}, cost: { wood: 1 }, buildDays: 1 }],
    };
    await panel.refresh();
    assert.doesNotMatch(text('eng_manual_salvage'), /仓储枢纽|改造货栈/);
    assert.match(text('eng_dc_microgrid'), /改造货栈/);
});
