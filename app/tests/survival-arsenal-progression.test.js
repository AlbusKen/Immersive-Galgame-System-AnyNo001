import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
    ARMORY_FORGE_RECIPES, CAMP_CRAFT_RECIPES, applyArmoryForgeOp, applyCampCraft,
    buildCombatBridgePayload, canCraftRecipe, canForgeArmoryGear, collectUnlockedBlueprintIds,
    consumeCampCombatPrep, isRecipeUnlocked, listUnlockedArmoryRecipes, listUnlockedCraftRecipes,
    mergeUnifiedTacticalBag, normalizeTacticalItemId,
} from '../src/survival/camp-arsenal.js';
import { applyBuildStart, applyProductionBillSet } from '../src/survival/camp-engine.js';
import {
    PRODUCTION_RECIPES, V2_BUILDING_CATALOG, isBuildingUnlocked, isProductionRecipeUnlocked,
} from '../src/survival/industry-engine.js';
import {
    BACKBONE_TECH_MAP, applyTechStartOp, applyZeitgeistPickOp, createInitialTechState,
    listVisibleBackboneTechs, settleTechDailyProgress,
} from '../src/survival/tech-zeitgeist-engine.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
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
    assert.deepEqual(ids(listUnlockedCraftRecipes(state)), basicCraft);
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
    assert.ok(canCraftRecipe(camp, config, 'ammo_pack').ok);
    assert.ok(canForgeArmoryGear(camp, config, 'scrap_firearm').ok);
    for (const recipe of [...CAMP_CRAFT_RECIPES, ...ARMORY_FORGE_RECIPES]) {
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
    for (const recipeId of [...ids(CAMP_CRAFT_RECIPES), 'ammo_pack']) {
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

test('industry gates and backbone frontier agree with tech progress and keep legacy probes usable', () => {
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
    assert.equal(applyProductionBillSet(camp, config, bill).ok, true);
    for (const [defs, check] of [[V2_BUILDING_CATALOG, isBuildingUnlocked], [PRODUCTION_RECIPES, isProductionRecipeUnlocked]]) {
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

test('opening DOM excludes locked rows, hidden panes, future tech, pending derivatives and era-one routes', async (t) => {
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
    for (const recipe of [...ARMORY_FORGE_RECIPES, ...CAMP_CRAFT_RECIPES].filter((r) => r.requiredTechId)) {
        assert.ok(!root.innerHTML.includes(recipe.id), recipe.id);
        assert.ok(!root.textContent.includes(recipe.name), recipe.name);
    }
    assert(root.querySelector('[data-building-id="tent"]'));
    assert.ok(root.querySelector('[data-bill-recipe-select] option[value="charcoal_fuel"]'));
    assert.ok(root.querySelector('[data-tech-id="eng_manual_salvage"]'));
    assert.equal(root.querySelector('[data-camp-tech-drawer] [data-state="locked"], [data-camp-zeitgeist-section], [data-camp-relic-section], [data-camp-blueprint-section]'), null);
    assert.doesNotMatch(root.innerHTML, /未开放蓝图|前置未达成|待挂载科技|思潮|hidden_bill|assemble_core_cell|eng_dc_microgrid|eng_precision_machining|machine_shop|auto_turret|精密机床|自动哨戒塔/);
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
    assert.equal(root.querySelector('[data-recipe-id="frag_grenade"], option[value="craft_component"]'), null);
    assert.equal(root.querySelectorAll('[data-zeitgeist-id]').length, 3);
    assert.equal(applyZeitgeistPickOp(state, { routeId: 'iron_curtain' }).ok, true);
    camp.lots['lot-1b'].building = { buildingId: 'machine_shop', level: 1 };
    await panel.refresh();
    assert.ok(root.querySelector('option[value="craft_component"]'));
    assert.equal(root.querySelector('option[value="assemble_core_cell"]'), null);
    assert.equal(root.querySelectorAll('[data-zeitgeist-id]').length, 1);
    assert.ok(root.querySelector('[data-zeitgeist-id="iron_curtain"]'));
});
