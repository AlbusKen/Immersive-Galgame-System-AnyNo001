import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { applyProductionBillSet, createInitialCampState } from '../src/survival/camp-engine.js';
import { applyArmoryForgeOp, applyCampCraft, consumeCampCombatPrep } from '../src/survival/camp-arsenal.js';
import {
    RECIPES, checkRecipe, createRecipeContext, ensureV2ResourcesOnCamp, getRecipe,
    processProductionBills, settleFacilityWearAndMaintenance,
} from '../src/survival/industry-engine.js';
import { BACKBONE_TECH_MAP } from '../src/survival/tech-zeitgeist-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { expeditionSupplies } from '../src/visual/survival/expedition-panel.js';

const config = buildSampleSurvivalConfig();
const allTech = Object.keys(BACKBONE_TECH_MAP);
const workshop = 'workshop';
const fire = 'hearth';
const military = 'mil_blackpowder_incendiary';
const biotech = 'eco_bio_fermentation';
const welding = 'mil_armor_welding';
const examples = [
    // ID、独立指定的测试设施、最低等级、配方科技、目标库存、预期单批产物。
    ['cook_ration', fire, 1, null, 'resources', { ration: 3 }],
    ['smelt_alloy', 'smelter', 1, 'eng_dc_microgrid', 'resources', { alloy: 2 }],
    ['charcoal_fuel', fire, 1, null, 'resources', { fuel: 2 }],
    ['biogas_fuel', 'biogas_digester', 1, 'eco_livestock_biogas', 'resources', { fuel: 3 }],
    ['craft_component', 'machine_shop', 1, 'eng_precision_machining', 'resources', { component: 2 }],
    ['brew_chemical', 'medical', 1, biotech, 'resources', { chemical: 2 }],
    ['synth_medicine', 'chem_lab', 1, biotech, 'resources', { medicine: 2 }],
    ['salvage_to_parts', 'salvage_shed', 1, 'eng_manual_salvage', 'resources', { alloy: 1, component: 1 }],
    ['distill_water', 'well', 1, null, 'resources', { water: 4 }],
    ['fortify_ammo_scrip', workshop, 1, military, 'resources', { scrip: 4 }],
    ['trade_goods_scrip', 'trade_post', 1, 'soc_trade_cipher', 'resources', { scrip: 3 }],
    ['assemble_core_cell', 'design_studio', 2, 'eng_automated_lines', 'resources', { core_cell: 1 }],
    ['recycle_wood_scrap', 'salvage_shed', 1, 'eng_manual_salvage', 'resources', { alloy: 1, fuel: 1 }],
    ['field_fertilizer', 'garden', 1, 'eco_acid_greenhouse', 'resources', { food: 4 }],
    ['master_handcrafted_component', workshop, 2, welding, 'resources', { component: 1 }],
    ['master_zero_chem_medkit', workshop, 2, biotech, 'resources', { medicine: 1 }],
    ['master_low_cost_fortify', workshop, 2, 'soc_camp_charter', 'resources', { repairPoints: 45 }],
    ['master_high_yield_ration', workshop, 2, 'eco_hydroponic_tower', 'resources', { ration: 3 }],
    ['master_intel_brokerage', workshop, 2, 'soc_relay_network', 'resources', { scrip: 2 }],
    ['master_precision_munitions', workshop, 2, welding, 'resources', { ammo: 1, alloy: 1 }],
    ['hot_meal', fire, 1, null, 'battleBuff', { hot_meal: 1 }],
    ['cloth_bandage', fire, 1, null, 'tacticalBag', { cloth_bandage: 1 }],
    ['trail_ration', fire, 1, null, 'tacticalBag', { trail_ration: 1 }],
    ['frag_grenade', workshop, 1, military, 'tacticalBag', { frag_grenade: 1 }],
    ['caltrops', fire, 1, null, 'tacticalBag', { caltrops: 1 }],
    ['stim_shot', 'medical', 1, biotech, 'tacticalBag', { stim_shot: 1 }],
    ['smoke_bomb', fire, 1, null, 'tacticalBag', { smoke_bomb: 1 }],
    ['ammo_pack', fire, 1, military, 'tacticalBag', { ammo_pack: 1 }],
    ['flashbang', workshop, 1, military, 'tacticalBag', { flashbang: 1 }],
];

function fixture(buildingId, level = 1) {
    const camp = createInitialCampState(config);
    ensureV2ResourcesOnCamp(camp);
    const lot = { id: 'station', building: { buildingId, level }, durability: 100, efficiencyMult: 1, workers: ['lead'] };
    camp.lots = { station: lot };
    for (const key of Object.keys(camp.resources)) camp.resources[key] = 30;
    return { camp, lot, state: { camp, tech: { unlockedIds: [...allTech] }, clock: { day: 1 } } };
}

const bill = recipeId => ({ v: 1, op: 'bill-set', recipeId, mode: 'make_count', targetAmount: 1 });
const craft = recipeId => ({ v: 1, op: 'camp-craft', recipeId });

test('统一目录全部 ID 唯一，且每项有独立预期', () => {
    assert.equal(RECIPES.length, 29);
    assert.equal(new Set(RECIPES.map(r => r.id)).size, 29);
    assert.deepEqual(RECIPES.map(r => r.id).sort(), examples.map(([id]) => id).sort());
});

for (const [id, building, level, tech, destination, outputs] of examples) {
    test(`${id}：缺建筑、等级、科技或材料不扣料；达标后只写目标库存`, () => {
        const recipe = getRecipe(id);
        const { state, camp, lot } = fixture(building, level);
        const production = destination === 'resources';
        const apply = () => production ? applyProductionBillSet(camp, config, bill(id), { state })
            : applyCampCraft(state, config, craft(id));
        const check = () => checkRecipe(recipe, createRecipeContext(state, config), production ? 'bill-set' : 'camp-craft');
        assert.equal(recipe.destination, destination);
        assert.equal(recipe.requiredTechId ?? null, tech);
        assert.equal(recipe.minLevel, level);
        assert.equal(recipe.era, tech ? BACKBONE_TECH_MAP[tech].era : 1);
        assert.deepEqual(recipe.outputs, outputs);
        const initial = structuredClone(camp);
        lot.building = level > 1 ? { buildingId: building, level: level - 1 } : null;
        assert.equal(apply().reason, 'requires-building');
        lot.building = { buildingId: building, level };
        if (tech) {
            state.tech.unlockedIds = allTech.filter(key => key !== tech);
            assert.equal(apply().reason, 'recipe-locked');
            state.tech.unlockedIds.push(tech);
        }
        if (id.startsWith('master_')) {
            assert.equal(recipe.era, 3);
            assert.deepEqual(recipe.buildings, ['workshop']);
            for (const branch of ['A', 'B']) {
                lot.building = { buildingId: building, level: 3, branch };
                assert.equal(check().ok, true);
            }
            lot.building = { buildingId: building, level };
        }
        const key = Object.keys(recipe.inputs)[0];
        camp.resources[key] = 0;
        assert.equal(check().ok, false);
        assert.equal(check().missing[0].id, key);
        if (!production) assert.equal(apply().reason, 'insufficient-resources');
        camp.resources[key] = initial.resources[key];
        assert.deepEqual(camp, initial);
        assert.equal(check().ok, true);
        assert.equal(apply().ok, true);
        if (production) {
            assert.deepEqual(camp.resources, initial.resources);
            const report = processProductionBills(camp, null, { state, config });
            assert.deepEqual(report.totalInputs, recipe.inputs);
            assert.deepEqual(report.totalOutputs, outputs);
            assert.equal(report.executed[0].batches, 1);
        }
        const expected = { ...initial.resources };
        for (const [resource, amount] of Object.entries(recipe.inputs)) expected[resource] -= amount;
        if (production) for (const [resource, amount] of Object.entries(outputs)) expected[resource] = (expected[resource] || 0) + amount;
        assert.deepEqual(camp.resources, expected);
        assert.deepEqual(camp.tacticalBag, destination === 'tacticalBag' ? outputs : {});
        assert.equal(camp.battleBuff?.id ?? null, destination === 'battleBuff' ? 'hot_meal' : null);
    });
}

test('工单绑定地块、等待驻岗、供电和原料；科技或等级失效时日结复查', () => {
    const { state, camp, lot } = fixture(workshop, 2);
    const op = { ...bill('assemble_core_cell'), lotId: lot.id };
    const run = () => processProductionBills(camp, null, { state, config });
    assert.equal(applyProductionBillSet(camp, config, { ...op, lotId: 'other' }, { state }).reason, 'requires-building');
    lot.workers = [];
    camp.resources.chemical = 0;
    assert.equal(applyProductionBillSet(camp, config, op, { state }).ok, true);
    const before = structuredClone(camp.resources);
    assert.equal(run().skipped[0].reason, 'no-operator');
    lot.workers.push('lead');
    lot.powerEnabled = false;
    assert.equal(run().skipped[0].reason, 'no-power');
    lot.powerEnabled = true;
    assert.equal(run().skipped[0].reason, 'insufficient-inputs');
    lot.building.level = 1;
    assert.equal(run().skipped[0].reason, 'requires-building');
    lot.building.level = 2;
    state.tech.unlockedIds = [];
    assert.equal(run().skipped[0].reason, 'recipe-locked');
    assert.deepEqual(camp.resources, before);
    state.tech.unlockedIds.push('eng_automated_lines');
    camp.resources.chemical = 3;
    assert.deepEqual(run().totalOutputs, { core_cell: 1 });
});

test('注册表研究锁、建筑科技、蓝图替代和满袋均不能跨入口绕过', () => {
    const { state, camp, lot } = fixture('machine_shop');
    state.tech = { unlockedIds: ['eng_automated_lines'], unlockedBlueprints: ['bp_frag_grenade'] };
    lot.building.level = 2;
    assert.equal(applyProductionBillSet(camp, config, bill('assemble_core_cell'), { state }).reason, 'requires-building');
    const make = () => applyCampCraft(state, config, craft('frag_grenade'));
    assert.equal(make().reason, 'requires-building');
    lot.building.buildingId = workshop;
    state.customRegistry = { byId: { frag_grenade: { lockedByResearch: true } } };
    assert.equal(make().reason, 'recipe-locked');
    state.customRegistry.byId.frag_grenade.lockedByResearch = false;
    assert.equal(make().ok, true);
    camp.tacticalBag.frag_grenade = 3;
    const before = structuredClone(camp);
    assert.equal(make().reason, 'craft-bag-full');
    assert.equal(applyCampCraft(state, config, craft('cook_ration')).reason, 'recipe-destination');
    assert.equal(applyProductionBillSet(camp, config, bill('hot_meal'), { state }).reason, 'recipe-destination');
    assert.equal(applyArmoryForgeOp(state, config, { gearId: 'hot_meal' }).ok, false);
    assert.equal(applyCampCraft(state, config, craft('wooden_club')).ok, false);
    assert.equal(processProductionBills(camp, [bill('frag_grenade')], { state, config }).skipped[0].reason, 'recipe-destination');
    assert.deepEqual(camp, before);
});

test('维修点按设施实际增量扣减，精工弹药可远征并按散装数量消耗', () => {
    const { state, camp, lot } = fixture(workshop, 2);
    for (const id of ['master_low_cost_fortify', 'master_precision_munitions']) {
        assert.ok(applyProductionBillSet(camp, config, bill(id), { state }).ok);
    }
    const report = processProductionBills(camp, null, { state, config });
    assert.deepEqual(report.totalOutputs, { repairPoints: 45, ammo: 1, alloy: 1 });
    const supplies = expeditionSupplies(camp, ['lead']);
    assert.equal(supplies.ammo, 1);
    consumeCampCombatPrep(camp, [{ itemId: 'ammo', amount: 1 }]);
    assert.equal(camp.resources.ammo, 0);
    const { scrap, component } = camp.resources;
    lot.durability = 70;
    const result = settleFacilityWearAndMaintenance(camp, config);
    const gained = 100 - result.wornLots[0].durability;
    assert.equal(lot.durability, 100);
    assert.deepEqual(result.consumed, { repairPoints: gained });
    assert.equal(camp.resources.repairPoints, 45 - gained);
    lot.durability = 40;
    const next = settleFacilityWearAndMaintenance(camp, config);
    assert.equal(next.repairedLots[0].gained, 45 - gained);
    assert.equal(camp.resources.repairPoints, 0);
    assert.deepEqual([camp.resources.scrap, camp.resources.component], [scrap, component]);
});

const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'recipe' };
function turn(ordinal, ops) {
    const input = formatTurnBlock({ batchId: `recipes-${ordinal}`, ops });
    assert.equal(input.ok, true);
    return { turnId: `t${ordinal}`, parentTurnId: ordinal === 1 ? null : 't1', ordinal, input: input.block, body: '' };
}

test('bill-set 日志回放：只挂单不扣料，跨日后产出并结束定量工单', () => {
    const turns = [turn(1, [start, bill('charcoal_fuel')])];
    const initial = replayJournal(turns, config);
    assert.deepEqual(initial.rejectedOps, []);
    assert.equal(initial.camp.productionBills[0].remainingCount, 1);
    const ops = [{ v: 1, op: 'clock', advance: 4 }];
    const pending = replayWithPendingDrafts(turns, ops, config);
    assert.deepEqual(pending.pendingRejected, []);
    const settled = replayJournal([...turns, turn(2, ops)], config);
    assert.deepEqual(settled.rejectedOps, []);
    for (const { camp } of [pending.preview, settled]) {
        assert.equal(camp.productionBills[0].remainingCount, 0);
        assert.equal(camp.resources.fuel, initial.camp.resources.fuel + 2);
        assert.equal(camp.resources.wood, initial.camp.resources.wood - 4);
    }
});

test('camp-craft 日志回放：热餐和战备袋即时分派；重复热餐与错误入口拒收', () => {
    const turns = [turn(1, [start])];
    const ops = [craft('hot_meal'), craft('trail_ration'), craft('hot_meal'), bill('trail_ration')];
    const pending = replayWithPendingDrafts(turns, ops, config);
    const settled = replayJournal([...turns, turn(2, ops)], config);
    for (const rejected of [pending.pendingRejected, settled.rejectedOps]) {
        assert.deepEqual(rejected.map(r => r.reason), ['craft-buff-already-active', 'recipe-destination']);
    }
    for (const { camp } of [pending.preview, settled]) {
        assert.equal(camp.battleBuff.id, 'hot_meal');
        assert.deepEqual(camp.tacticalBag, { trail_ration: 1 });
        assert.deepEqual(camp.productionBills, []);
        assert.equal(camp.resources.food, pending.authoritative.camp.resources.food - 5);
    }
});
