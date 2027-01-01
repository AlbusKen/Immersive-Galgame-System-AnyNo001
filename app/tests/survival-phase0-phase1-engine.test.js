import { spawnFixture } from './survival-director-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createReplayCheckpointCache, replayJournal } from '../src/survival/turn-journal/replay.js';
import {
    applyBuildStart,
    applyBuildUpgrade,
    applyBuildUpgradeBranch,
    applyFacilityModInstall,
    applyFacilityModRemove,
    applyLotPowerToggle,
    applyProductionBillSet,
    createInitialCampState,
    applyCampAssign,
    deductResources,
    hasEnoughResources,
    isManufacturingBuilding,
    resolveBuildingWorkerSlots,
    recomputeCampDerived,
} from '../src/survival/camp-engine.js';
import { settleDay } from '../src/survival/day-settle.js';

import {
    applyEventSpawnOp,
    createInitialEventsState,
} from '../src/survival/camp-events.js';
import {
    attachFixedSpriteDescription,
    getSurvivorDisplayAppearance,
    getSurvivorSpriteAppearance,
} from '../src/survival/survivor-engine.js';
import {
    advanceToNextMilestone,
    createInitialClock,
    setClockSpeed,
} from '../src/survival/clock.js';
import {
    FACILITY_MODS_CATALOG,
    getEffectiveBuildingLevelDef,
    getFacilityModDef,
    getDurabilityStatus,
    INDUSTRY_RESOURCES_V2,
    RECIPES,
    processProductionBills,
    settleFacilityWearAndMaintenance,
    V2_BUILDING_CATALOG,
} from '../src/survival/industry-engine.js';
import {
    evaluateCampNoise,
    evaluatePowerGrid,
    evaluateThermalNetwork,
    getWeatherForDay,
    WEATHER_SEASONS,
} from '../src/survival/grid-thermal-engine.js';
import {
    applyLotClear,
    applyZoneExpandOp,
    BUILTIN_ZONE_CATALOG,
    evaluateLotAdjacency,
    evaluateZoneSpecialization,
    syncZonesWithCampState,
} from '../src/survival/zone-map-engine.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(turnId, parentTurnId, ordinal, ops, body = '') {
    const block = ops.length ? formatTurnBlock({ batchId: `b_${turnId}`, ops }).block : '';
    return { turnId, parentTurnId, ordinal, input: block, body };
}

// ---------------------------------------------------------------------------
// Phase 0: P0-3 / P0-4 / P0-5
// ---------------------------------------------------------------------------
test('旧配置工位扩容、首人满效、贡献排序递减、无人低效与制造停工', () => {
    const cfg = buildSampleSurvivalConfig();
    const well = cfg.buildings.find(b => b.id === 'well');
    well.levels[0].workerSlots = 1;
    well.levels[0].upkeep = { scrap: 2 };
    well.levels[1].workerSlots = 1;
    assert.equal(resolveBuildingWorkerSlots(well, well.levels[0]), 2);
    assert.equal(resolveBuildingWorkerSlots(well, well.levels[1]), 3);
    assert.equal(resolveBuildingWorkerSlots(well, { workerSlots: 0 }), 0);
    for (const id of ['workshop', 'smelter', 'machine_shop', 'chem_lab']) assert.ok(isManufacturingBuilding(id));
    for (const def of [{ requiresOperator: true }, { category: 'manufacturing' }, { customKind: 'custom_recipe' }]) {
        assert.ok(isManufacturingBuilding('custom', def));
    }
    const camp = createInitialCampState(cfg, { difficultyId: 'standard' });
    camp.resources.scrap = 10;
    const lot = camp.lots['lot-1a'];
    lot.building = { buildingId: 'well', level: 1 };
    recomputeCampDerived(camp, cfg);
    assert.equal(lot.efficiencyMult, 0.35);
    const { report } = settleDay({ camp, survivors: { byId: {} } }, cfg, { difficultyId: 'standard' });
    assert.equal(report.produce.produced.water, 2.1);
    assert.equal(report.consume.consumed.scrap, 0.7);
    const ctx = { getAbilityScore: id => id === 'best' ? 20 : 10 };
    const assign = survivorId => applyCampAssign(camp, cfg, { post: lot.id, survivorId }, ctx);
    assert.ok(assign('first').ok);
    assert.equal(lot.efficiencyMult, 1);
    assert.ok(assign('best').ok);
    assert.equal(lot.efficiencyMult, 2);
    assert.equal(assign('third').reason, 'post-capacity-full');
    lot.building.level = 2;
    assert.ok(assign('third').ok);
    assert.equal(lot.efficiencyMult, 2.4);
    const expanded = structuredClone(cfg);
    expanded.buildings.find(b => b.id === 'well').levels[1].workerSlots = 4;
    assert.ok(applyCampAssign(camp, expanded, { post: lot.id, survivorId: 'fourth' }, ctx).ok);
    assert.equal(lot.efficiencyMult, 2.7);
});

test('P0-3: day-settle morale breakdown replaces legacy 法令影响 with 作息排班影响', () => {
    const cfg = getConfig();
    const camp = createInitialCampState(cfg, { difficultyId: 'standard' });
    camp.activeEdict = 'overtime';
    camp.edictMoraleDelta = -3;
    const state = {
        clock: createInitialClock(2, 3),
        camp,
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member', injury: 0, stamina: 90, energy: 90 } } },
        chronicles: [],
        pendingBriefLines: [],
    };
    const res = settleDay(state, cfg, { sessionId: 'p0-3', settledDay: 2, nextDay: 3 });
    const edictRow = (res.report.morale.breakdown || []).find((b) => b.key === 'edict');
    assert.ok(edictRow, 'edict morale breakdown row should exist');
    assert.equal(edictRow.label, '作息排班影响');
    assert.ok(!JSON.stringify(res.report).includes('法令影响'), 'no 法令影响 copy should remain in day report');
});

test('P0-4: camp-events deduplicates consecutive-day NPC visits and enforces onceOnly + 6-day cooldown on director spawn', () => {
    const cfg = getConfig();
    const state = {
        clock: createInitialClock(1, 0),
        camp: createInitialCampState(cfg, { difficultyId: 'standard' }),
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member' },
                m1: { id: 'm1', name: '老陶', status: 'member' },
            },
        },
        events: createInitialEventsState(),
        chronicles: [],
        pendingBriefLines: [],
    };

    // Day 1: AI 投放老陶来访事件
    const d1 = applyEventSpawnOp(state, {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_visit_d1',
        day: 1,
        kind: 'npc_visit',
        npcId: 'm1',
        npcName: '老陶',
        badgeLabel: '老陶找你聊聊',
        title: '老陶端着热茶找你歇脚',
        summary: '老陶想聊几句营地规划。',
        choices: [{ id: 'c1', label: '坐下聊聊', desc: '零消耗' }],
    });
    assert.equal(d1.ok, true);
    assert.equal(state.events.triggeredHistory['npc_visit:m1'], 1);

    // Day 2: 同一 NPC 来访被冷却拦截（< 6 天），彻底根除 Day 1 / Day 2 连续重复触发
    const d2Dup = applyEventSpawnOp(state, {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_visit_d2',
        day: 2,
        kind: 'npc_visit',
        npcId: 'm1',
        npcName: '老陶',
        badgeLabel: '老陶又找你聊聊',
        title: '老陶端着热茶找你歇脚',
        summary: '再次来访。',
        choices: [{ id: 'c1', label: '坐下聊聊', desc: '零消耗' }],
    });
    assert.equal(d2Dup.ok, false);
    assert.equal(d2Dup.reason, 'event-cooldown');

    // 同日另一位成员仍可由导演安排来访。
    state.events.byId.ev_visit_d1.status = 'resolved';
    state.clock.day = 2;
    state.survivors.byId.m2 = { id: 'm2', name: '夏雨', status: 'member' };
    const other = spawnFixture(state, { kind: 'npc_visit', npcName: '夏雨' });
    assert.ok(other);
    assert.notEqual(other.npcId, 'm1');
    assert.equal(other.npcId, 'm2');

    // Day 7 (1 + 6): 冷却期满，允许再次触发
    const d7Ok = applyEventSpawnOp(state, {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_visit_d7',
        day: 7,
        kind: 'npc_visit',
        npcId: 'm1',
        npcName: '老陶',
        badgeLabel: '老陶来访',
        title: '老陶来聊聊近况',
        summary: '一周后再次寒暄。',
        choices: [{ id: 'c1', label: '聊两句', desc: '零消耗' }],
    });
    assert.equal(d7Ok.ok, true);

    // onceOnly 初见事件全局仅能触发 1 次（即使过了 20 天也不再重复）
    const firstMeet = applyEventSpawnOp(state, {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_first_meet_1',
        day: 3,
        kind: 'anomaly',
        onceOnly: true,
        onceId: 'first_radio_contact',
        badgeLabel: '初遇电台',
        title: '首次截获神秘电波',
        summary: '全局仅限一次的初见事件。',
        choices: [{ id: 'c1', label: '记录频段', desc: '零消耗' }],
    });
    assert.equal(firstMeet.ok, true);
    assert.ok(state.events.onceTriggeredIds.includes('first_radio_contact'));

    const secondMeet = applyEventSpawnOp(state, {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_first_meet_2',
        day: 25,
        kind: 'anomaly',
        onceOnly: true,
        onceId: 'first_radio_contact',
        badgeLabel: '初遇电台',
        title: '首次截获神秘电波',
        summary: '重复初见事件应被拦截。',
        choices: [{ id: 'c1', label: '记录频段', desc: '零消耗' }],
    });
    assert.equal(secondMeet.ok, false);
    assert.equal(secondMeet.reason, 'event-once-only');
});

test('P0-5: attachFixedSpriteDescription separates spriteAppearance and narrativeAppearance without concatenation', () => {
    const surv = {
        id: 'm_luo',
        name: '罗川',
        appearance: '满手油污、穿着耐脏旧工装的修车老手',
        recipe: {
            kitId: 'wasteland-v2',
            kitVersion: '2.0.0',
            seed: 'luo-p05',
            picks: { base: 'masc_young', outfit: 'engineer', hair: 'short', gear: 'goggles' },
            palette: { hair: '#231f20' },
            body: { height: 'average', build: 'average' },
        },
    };
    attachFixedSpriteDescription(surv, 'wasteland-v2');
    assert.ok(surv.spriteAppearance && surv.spriteAppearance.length > 6, 'spriteAppearance must be generated');
    assert.equal(surv.spriteDesc, surv.spriteAppearance, 'legacy spriteDesc alias preserved');
    assert.equal(surv.narrativeAppearance, '满手油污、穿着耐脏旧工装的修车老手');
    assert.equal(surv.rawAppearance, surv.narrativeAppearance);
    assert.equal(surv.appearance, surv.narrativeAppearance, 'appearance must NOT concatenate spriteDesc + narrativeAppearance');
    assert.ok(!surv.narrativeAppearance.includes(surv.spriteAppearance), 'narrativeAppearance must stay pure');
    assert.equal(getSurvivorDisplayAppearance(surv), '满手油污、穿着耐脏旧工装的修车老手');
    assert.equal(getSurvivorSpriteAppearance(surv), surv.spriteAppearance);

    // 幂等性校验
    attachFixedSpriteDescription(surv, 'wasteland-v2');
    assert.equal(surv.narrativeAppearance, '满手油污、穿着耐脏旧工装的修车老手');
    assert.equal(surv.appearance, '满手油污、穿着耐脏旧工装的修车老手');
});

// ---------------------------------------------------------------------------
// Phase 1A: 12 Resources, 22 Buildings, Lv.3A/3B, 24 Mods, Production Bills, Wear
// ---------------------------------------------------------------------------
test('Phase 1A catalogs: 3-tier 12 resources, 22 native buildings with Lv.3A/3B branches, 24 facility mods, 14 recipes', () => {
    assert.equal(INDUSTRY_RESOURCES_V2.length, 12);
    assert.equal(INDUSTRY_RESOURCES_V2.filter((r) => r.tier === 1).length, 5);
    assert.equal(INDUSTRY_RESOURCES_V2.filter((r) => r.tier === 2).length, 5);
    assert.equal(INDUSTRY_RESOURCES_V2.filter((r) => r.tier === 3).length, 2);
    for (const v1Id of ['food', 'water', 'wood', 'scrap', 'medicine']) {
        assert.ok(INDUSTRY_RESOURCES_V2.some((r) => r.id === v1Id), `v1 resource ${v1Id} must stay compatible`);
    }

    assert.equal(V2_BUILDING_CATALOG.length, 22);
    for (const b of V2_BUILDING_CATALOG) {
        assert.ok(b.branches?.A && b.branches?.B, `building ${b.id} must define Lv.3A and Lv.3B branches`);
    }

    assert.equal(FACILITY_MODS_CATALOG.length, 24);
    assert.equal(RECIPES.filter(r => r.destination === 'resources' && !r.id.startsWith('master_')).length, 14);
});

test('Phase 1A: Lv.3A/3B branch upgrade, facility mod install/remove transfer, automated production bills, and wear/maintenance', () => {
    const cfg = getConfig();
    const camp = createInitialCampState(cfg, { difficultyId: 'standard' });
    camp.unlockedRing = 2;
    camp.baseUnlockedRing = 2;
    camp.resources = {
        food: 30, water: 30, wood: 60, scrap: 60, fuel: 20,
        ration: 0, alloy: 30, component: 20, chemical: 15, medicine: 8, core_cell: 2, scrip: 10, power: 0,
    };
    camp.lots['lot-1a'].building = { buildingId: 'smelter', level: 2 };
    camp.lots['lot-1b'].building = { buildingId: 'diesel_gen', level: 1 };
    camp.lots['lot-1c'].building = { buildingId: 'machine_shop', level: 1 };

    // 1. Lv.2 → Lv.3B 分支专精升级（低噪循环熔炉）
    const state = { camp, tech: { unlockedIds: ['eng_dc_microgrid', 'eng_precision_machining'] } };
    const ctx = { state, config: cfg };
    const brRes = applyBuildUpgradeBranch(camp, cfg, { lotId: 'lot-1a', branch: 'B', instant: true }, ctx);
    assert.equal(brRes.ok, true);
    assert.equal(camp.lots['lot-1a'].building.level, 3);
    assert.equal(camp.lots['lot-1a'].building.branch, 'B');

    // 2. 插件安装、槽位上限与无损拆装转移
    const m1 = applyFacilityModInstall(camp, cfg, { lotId: 'lot-1a', modId: 'muffler' });
    assert.equal(m1.ok, true);
    const m2 = applyFacilityModInstall(camp, cfg, { lotId: 'lot-1a', modId: 'auto_arm' });
    assert.equal(m2.ok, true);
    const mFull = applyFacilityModInstall(camp, cfg, { lotId: 'lot-1a', modId: 'acid_canopy' });
    assert.equal(mFull.ok, false);
    assert.equal(mFull.reason, 'mod-slots-full');

    const rem = applyFacilityModRemove(camp, cfg, { lotId: 'lot-1a', modId: 'muffler' });
    assert.equal(rem.ok, true);
    assert.equal(camp.modInventory.muffler, 1);

    const scrapBeforeTransfer = camp.resources.scrap;
    const transfer = applyFacilityModInstall(camp, cfg, { lotId: 'lot-1b', modId: 'muffler' });
    assert.equal(transfer.ok, true);
    assert.equal(transfer.fromInventory, true, 're-installing removed mod must pull from inventory for free');
    assert.equal(camp.resources.scrap, scrapBeforeTransfer);

    // 3. 自动化生产工单：keep_stock / make_count / continuous
    assert.equal(applyProductionBillSet(camp, cfg, { billId: 'b_alloy', recipeId: 'smelt_alloy', mode: 'keep_stock', targetAmount: 34 }, ctx).ok, true);
    assert.equal(applyProductionBillSet(camp, cfg, { billId: 'b_ration', recipeId: 'cook_ration', mode: 'make_count', targetAmount: 2 }, ctx).ok, true);
    assert.equal(applyProductionBillSet(camp, cfg, { billId: 'b_comp', recipeId: 'craft_component', mode: 'continuous', targetAmount: 0 }, ctx).ok, true);

    recomputeCampDerived(camp, cfg);
    assert.equal(camp.lots['lot-1a'].efficiencyMult, 0);
    assert.equal(camp.lots['lot-1c'].efficiencyMult, 0);
    const beforeIdle = { ...camp.resources };
    const idle = processProductionBills(camp, camp.productionBills.filter(b => b.id !== 'b_ration'), ctx);
    assert.equal(idle.executed.length, 0);
    assert.equal(idle.skipped.length, 2);
    assert.deepEqual(camp.resources, beforeIdle);
    camp.assignments = { lead: 'lot-1a', s1: 'lot-1c' };
    recomputeCampDerived(camp, cfg);
    const billRes = processProductionBills(camp, camp.productionBills, { ...ctx, powerScale: 1, workerEfficiency: 1, maxBatchesPerBill: 3 });
    assert.equal(billRes.executed.length, 3);
    assert.ok((billRes.totalOutputs.alloy || 0) >= 4);
    assert.ok((billRes.totalOutputs.ration || 0) >= 6);
    assert.ok((billRes.totalOutputs.component || 0) >= 4);
    const rationBill = camp.productionBills.find((b) => b.id === 'b_ration');
    assert.equal(rationBill.remainingCount, 0);
    assert.equal(rationBill.enabled, false, 'make_count bill must auto-disable once quota finishes');

    // 4. 设施耐久阈值与自动维护保养
    assert.equal(getDurabilityStatus(10).status, 'halted');
    assert.equal(getDurabilityStatus(10).mult, 0);
    assert.equal(getDurabilityStatus(35).status, 'degraded');
    assert.equal(getDurabilityStatus(35).mult, 0.5);

    camp.lots['lot-1a'].durability = 60;
    const scrapBeforeMaint = camp.resources.scrap;
    const wearRes = settleFacilityWearAndMaintenance(camp, cfg, { weather: getWeatherForDay(16), autoMaintain: true, applyChanges: true });
    assert.ok(wearRes.repairedLots.some((r) => r.lotId === 'lot-1a'), 'lot below 75% durability must auto-maintain using scrap/component');
    assert.ok(camp.resources.scrap < scrapBeforeMaint);
    assert.ok(camp.lots['lot-1a'].durability > 60);
});

// ---------------------------------------------------------------------------
// Phase 1A: Power Grid, 4-Season Thermal Network, Noise Signature
// ---------------------------------------------------------------------------
test('Phase 1A: real-time power grid overload/battery/breaker toggle, 4-season thermal network, and noise signature', () => {
    const cfg = getConfig();
    const camp = createInitialCampState(cfg, { difficultyId: 'standard' });
    camp.resources.fuel = 10;
    camp.lots['lot-1a'].building = { buildingId: 'diesel_gen', level: 1 };   // +18kW, noise 12
    camp.lots['lot-1b'].building = { buildingId: 'battery_bank', level: 1 }; // cap 30
    camp.lots['lot-1c'].building = { buildingId: 'smelter', level: 1 };      // draw 4kW, noise 10
    camp.lots['lot-1d'].building = { buildingId: 'machine_shop', level: 1 }; // draw 5kW, noise 8

    // 正常供电并向蓄电池充电
    const g1 = evaluatePowerGrid(camp, cfg, null, { day: 1, enforceFuel: true });
    assert.equal(g1.capacityKw, 18);
    assert.equal(g1.loadKw, 9);
    assert.equal(g1.overloaded, false);
    assert.equal(g1.ratio, 1);
    assert.equal(g1.batteryStored, 9, 'excess 9kW charges battery bank');

    // 拉闸断电降低负载与噪音
    const noiseOn = evaluateCampNoise(camp, cfg);
    assert.ok(noiseOn.noiseLevel >= 30);
    assert.ok(noiseOn.raidPressureBonus > 0);

    const toggleOff = applyLotPowerToggle(camp, cfg, { lotId: 'lot-1c', enabled: false });
    assert.equal(toggleOff.ok, true);
    assert.equal(camp.lots['lot-1c'].powerEnabled, false);
    const g2 = evaluatePowerGrid(camp, cfg, null, { day: 1, enforceFuel: true });
    assert.equal(g2.loadKw, 5, 'powering off smelter drops load by 4kW');
    const noiseOff = evaluateCampNoise(camp, cfg);
    assert.ok(noiseOff.noiseLevel < noiseOn.noiseLevel, 'powering off noisy smelter drops camp noise');

    // 蓄电池放电后仍不足 -> 过载跳闸（ratio < 1, overloaded: true）
    camp.lots['lot-1a'].powerEnabled = false; // 关闭发电机
    camp.lots['lot-1c'].powerEnabled = true;
    camp.grid = { batteryStored: 2 };
    const gOver = evaluatePowerGrid(camp, cfg, null, { day: 1, enforceFuel: true });
    assert.equal(gOver.overloaded, true);
    assert.ok(gOver.ratio < 1);
    assert.equal(gOver.batteryStored, 0);

    // 4 季 14 天轮转气候 + 极寒期热网冻伤评估
    assert.equal(WEATHER_SEASONS.length, 4);
    assert.equal(getWeatherForDay(1).id, 'ash_mist');
    assert.equal(getWeatherForDay(15).id, 'acid_rain');
    assert.equal(getWeatherForDay(29).id, 'dust_storm');
    assert.equal(getWeatherForDay(43).id, 'deep_freeze');
    assert.equal(getWeatherForDay(57).id, 'ash_mist');

    const freezeCamp = createInitialCampState(cfg, { difficultyId: 'standard' });
    freezeCamp.lots['lot-core'].building = null; // 无火塘无热力枢纽
    freezeCamp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    const coldReport = evaluateThermalNetwork(freezeCamp, 45, cfg);
    assert.equal(coldReport.weather.id, 'deep_freeze');
    assert.ok(coldReport.frostbiteRisk > 0.5, 'unheated camp in deep_freeze must have high frostbite risk');

    freezeCamp.lots['lot-1b'].building = { buildingId: 'thermal_hub', level: 1 };
    const warmReport = evaluateThermalNetwork(freezeCamp, 45, cfg);
    assert.equal(warmReport.overallCoverage, 1);
    assert.equal(warmReport.frostbiteRisk, 0, 'thermal_hub eliminates deep_freeze frostbite risk');
});

// ---------------------------------------------------------------------------
// Phase 1A: 7 Zones, Specialization, Lot Clear (+15kW Substation), Adjacency
// ---------------------------------------------------------------------------
test('Phase 1A: 7 zones specialization (T1=3/T2=5), lot clearing rewards & substation +15kW, and lot adjacency auras/pollution', () => {
    const cfg = getConfig();
    assert.equal(BUILTIN_ZONE_CATALOG.length, 7);
    const biomes = new Set(BUILTIN_ZONE_CATALOG.map((z) => z.biome));
    for (const b of ['yard', 'farm', 'scrapyard', 'substation', 'river', 'gate', 'wall']) {
        assert.ok(biomes.has(b), `zone catalog must enable biome ${b}`);
    }

    const state = {
        camp: createInitialCampState(cfg, { difficultyId: 'standard' }),
        zones: null,
    };
    state.camp.resources = { ...state.camp.resources, wood: 100, scrap: 100, component: 20, fuel: 20 };
    syncZonesWithCampState(state);

    // 解锁外墙带与废弃变电站并清障受损主变压器 -> +15kW 免费基准电力
    assert.equal(applyZoneExpandOp(state, { zoneId: 'outer_wall', free: true }).ok, true);
    assert.equal(applyZoneExpandOp(state, { zoneId: 'substation_ruin', free: true }).ok, true);
    const subLot = state.camp.lots['z-sub-4'];
    assert.ok(subLot && subLot.needsClear === true);
    const blockedBuild = applyBuildStart(state.camp, cfg, { lotId: 'z-sub-4', buildingId: 'diesel_gen' });
    assert.equal(blockedBuild.ok, false);
    assert.equal(blockedBuild.reason, 'lot-needs-clear');

    const cleared = applyLotClear(state.camp, cfg, { lotId: 'z-sub-4' });
    assert.equal(cleared.ok, true);
    assert.equal(cleared.bonusKw, 15);
    assert.equal(state.camp.substationBonusKw, 15);
    assert.equal(state.camp.lots['z-sub-4'].needsClear, false);
    assert.equal(evaluatePowerGrid(state.camp, cfg).capacityKw, 15);

    // 分区特化光环：主院 3 座居住/医疗建筑触发 T1，5 座触发 T2
    state.camp.lots['lot-1a'].building = { buildingId: 'tent', level: 1 };
    state.camp.lots['lot-1b'].building = { buildingId: 'medical', level: 1 };
    const specT1 = evaluateZoneSpecialization(state.camp, state.zones, cfg);
    assert.equal(specT1.byZone.kiln_yard.tier, 1); // hearth + tent + medical = 3
    state.camp.lots['lot-1c'].building = { buildingId: 'tent', level: 1 };
    state.camp.lots['lot-1d'].building = { buildingId: 'design_studio', level: 1 };
    const specT2 = evaluateZoneSpecialization(state.camp, state.zones, cfg);
    assert.equal(specT2.byZone.kiln_yard.tier, 2); // 5 matching buildings -> T2

    // 相邻地块连线效应：仓储枢纽加成 + 炼钢炉紧邻帐篷触发污染惩罚
    state.camp.lots['lot-1a'].building = { buildingId: 'storage_hub', level: 1 };
    state.camp.lots['lot-1b'].building = { buildingId: 'smelter', level: 1 };
    state.camp.lots['lot-1c'].building = { buildingId: 'tent', level: 1 };
    // 将三者坐标设为邻近
    state.camp.lots['lot-1a'].xOil = 40; state.camp.lots['lot-1a'].yOil = 50;
    state.camp.lots['lot-1b'].xOil = 55; state.camp.lots['lot-1b'].yOil = 50;
    state.camp.lots['lot-1c'].xOil = 65; state.camp.lots['lot-1c'].yOil = 50;
    const adj = evaluateLotAdjacency(state.camp, cfg);
    assert.ok(adj.links.some((l) => l.kind === 'logistics_aura' && l.to === 'lot-1b'), 'storage_hub must boost adjacent smelter');
    assert.ok(adj.links.some((l) => l.kind === 'pollution_penalty' && l.to === 'lot-1c'), 'smelter adjacent to tent must trigger pollution penalty');
    assert.ok(adj.totalMoraleDelta < 0);
});

// ---------------------------------------------------------------------------
// Phase 1A: Clock Speed + Milestone Jump + 10-Day Turn Journal Snapshots + Custom Blueprint Hook
// ---------------------------------------------------------------------------
test('Phase 1A: adjustable clock speed, advanceToNextMilestone, v2 ops via replayJournal, and 10-day checkpoint cache equivalence', () => {
    const cfg = getConfig();

    // 1. 时钟流速与推进至下一节点
    const c0 = createInitialClock(1, 1);
    assert.equal(c0.speed, 1);
    assert.equal(setClockSpeed(c0, 2).clock.speed, 2);
    assert.equal(setClockSpeed(c0, 0).clock.speed, 0);
    assert.equal(setClockSpeed(c0, 5).ok, false);

    const ms = advanceToNextMilestone({
        clock: createInitialClock(1, 1),
        camp: {
            workQueue: [{ id: 'j1', status: 'running', label: '检修变压器', durationSlots: 2, progressSlots: 0 }],
            lots: {},
        },
        expeditions: { byId: {} },
        events: { byId: {} },
    });
    assert.equal(ms.ok, true);
    assert.equal(ms.milestoneKind, 'work-job');
    assert.equal(ms.advanceSlots, 2);

    // 2. 通过 <surv-turn> 血统下发全部 Phase 1A / 2A 新 op + 每 10 天快照缓存与冷重放 100% 等价
    const turns = [];
    turns.push(makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'snap-seed', protagonist: { name: '林野', occupation: '退役工兵' } },
        { v: 1, op: 'clock-speed', speed: 2 },
        { v: 1, op: 'bill-set', billId: 'b_fuel', recipeId: 'charcoal_fuel', mode: 'keep_stock', targetAmount: 8 },
        { v: 1, op: 'custom-blueprint-register', kind: 'custom_building', blueprint: { id: 'custom_ktv', name: '废土KTV', category: 'facility', noise: 7, powerDrawKw: 2, levels: [{ level: 1, cost: { wood: 4 }, buildDays: 1, workerSlots: 0, effects: { morale: 5 } }] } },
        { v: 1, op: 'clock', advance: 4, reason: 'd1' },
    ]));

    let prev = 't1';
    for (let d = 2; d <= 25; d += 1) {
        const ops = [{ v: 1, op: 'clock', advance: 4, reason: `d${d}` }];
        if (d === 12) {
            ops.unshift({ v: 1, op: 'mod-install', lotId: 'lot-core', modId: 'thermal_lining' });
        }
        const tid = `t${d}`;
        turns.push(makeTurn(tid, prev, d, ops, '[surv:res|food|+4|补给][surv:res|water|+4|补给][surv:res|wood|+4|砍伐]'));
        prev = tid;
    }

    const cache = createReplayCheckpointCache(16);
    // 先重放到第 22 天，写入 Day 10 & Day 20 快照
    const midState = replayJournal(turns.slice(0, 22), cfg, { sessionId: 'snap-test', checkpointCache: cache });
    assert.equal(midState.schemaVersion, 2);
    assert.equal(midState.clock.speed, 2);
    assert.ok(midState.customRegistry.buildings.custom_ktv, 'custom-blueprint-register must populate customRegistry');
    assert.ok(midState.camp.lots['lot-core'].mods.includes('thermal_lining'), 'mod-install via <surv-turn> must work cleanly');
    assert.ok(cache.stats().saves >= 2, `expected >= 2 10-day checkpoints saved, got ${cache.stats().saves}`);

    // 再重放全部 25 天：应命中 Day 20 快照续跑，且结果与无缓存冷重放完全一致！
    const cachedFull = replayJournal(turns, cfg, { sessionId: 'snap-test', checkpointCache: cache });
    const coldFull = replayJournal(turns, cfg, { sessionId: 'snap-test' });
    assert.equal(cachedFull._replayedFromCheckpointDay, 20, 'full replay must resume from Day 20 checkpoint');
    assert.ok(cache.stats().hits >= 1);

    const { _replayedFromCheckpointDay, ...cachedNormalized } = cachedFull;
    assert.deepEqual(cachedNormalized, coldFull, 'cached 10-day checkpoint replay must be 100% identical to cold replay');
});

// ---------------------------------------------------------------------------
// Phase 1A: 40-Day Deterministic Economy Sandbox Simulation
// ---------------------------------------------------------------------------
test('Phase 1A 40-day deterministic economy sandbox: no deadlock, healthy scrap/wood industrial sinks, multi-season stability', () => {
    const cfg = getConfig();

    const run40DaySandbox = (checkpointCache = null) => {
        const turns = [];
        let prev = null;
        let state = replayJournal([], cfg, { sessionId: 'sandbox-40d', checkpointCache });
        let maxAlloy = 0;
        let maxComponent = 0;
        let maxRation = 0;
        let maxScrip = 0;
        let totalScrapConsumedByIndustry = 0;
        let totalWoodConsumedByIndustry = 0;
        const seasonsSeen = new Set();

        for (let day = 1; day <= 40; day += 1) {
            const ops = [];
            if (day === 1) {
                ops.push({
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed: 'sandbox-40d-seed',
                    protagonist: { name: '林野', occupation: '退役工兵' },
                });
                ops.push({ v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' });
                ops.push({ v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' });
                ops.push({ v: 1, op: 'bill-set', billId: 'b_fuel', recipeId: 'charcoal_fuel', mode: 'keep_stock', targetAmount: 10, priority: 1 });
                ops.push({ v: 1, op: 'bill-set', billId: 'b_ration', recipeId: 'cook_ration', mode: 'keep_stock', targetAmount: 10, priority: 2 });
                ops.push({ v: 1, op: 'bill-set', billId: 'b_water_distill', recipeId: 'distill_water', mode: 'keep_stock', targetAmount: 14, priority: 0 });
            } else {
                // 按实际科研进度解锁零件工单与炼钢炉，不向尚未开放的产线派单。
                const techs = state.tech.unlockedIds;
                if (!state.tech.activeTechId) {
                    const next = ['eng_manual_salvage', 'eng_dc_microgrid', 'eco_rain_filter', 'eco_acid_greenhouse', 'eco_livestock_biogas', 'eco_hydroponic_tower', 'eco_bio_fermentation'].find(id => !techs.includes(id));
                    if (next) ops.push({ v: 1, op: 'tech-start', techId: next });
                }
                const camp = state.camp;
                for (const ev of Object.values(state.events?.byId || {})) {
                    if (ev && ev.status === 'active') ops.push({ v: 1, op: 'event-trigger', eventId: ev.id, resolution: 'handled' });
                }
                for (const raid of Object.values(state.raids?.byId || {})) {
                    if (raid && raid.status === 'pending') ops.push({ v: 1, op: 'raid-respond', raidId: raid.id, mode: 'defend-auto' });
                }
                const hasProj = Object.values(camp.lots).some((l) => l.project?.status === 'building');
                if (!hasProj) {
                    if (!camp.lots['lot-1b'].building && (camp.resources.wood || 0) >= 12 && (camp.resources.water || 0) >= 4) {
                        ops.push({ v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'garden' });
                    } else if (camp.lots['lot-1b'].building && !camp.lots['lot-1c'].building && (camp.resources.scrap || 0) >= 4) {
                        ops.push({ v: 1, op: 'build-start', lotId: 'lot-1c', buildingId: 'salvage_shed' });
                    } else if (camp.lots['lot-1c'].building && !camp.lots['lot-1d'].building && (camp.resources.wood || 0) >= 12 && (camp.resources.scrap || 0) >= 10) {
                        ops.push({ v: 1, op: 'build-start', lotId: 'lot-1d', buildingId: 'wall' });
                    } else if (techs.includes('eng_dc_microgrid') && camp.unlockedRing >= 2 && !camp.lots['lot-2a'].building && (camp.resources.scrap || 0) >= 16 && (camp.resources.wood || 0) >= 10) {
                        ops.push({ v: 1, op: 'build-start', lotId: 'lot-2a', buildingId: 'smelter' });
                    } else if (techs.includes('eco_livestock_biogas') && camp.unlockedRing >= 2 && camp.lots['lot-2a'].building && !camp.lots['lot-2b'].building && (camp.resources.wood || 0) >= 12 && (camp.resources.scrap || 0) >= 8 && (camp.resources.water || 0) >= 4) {
                        ops.push({ v: 1, op: 'build-start', lotId: 'lot-2b', buildingId: 'biogas_digester' });
                    }
                }
                if (techs.includes('eng_manual_salvage') && camp.lots['lot-1c']?.building?.buildingId === 'salvage_shed' && !(camp.productionBills || []).some((b) => b.id === 'b_parts')) {
                    ops.push({ v: 1, op: 'bill-set', billId: 'b_parts', recipeId: 'salvage_to_parts', mode: 'keep_stock', targetAmount: 8, priority: 3 });
                }
                if (camp.lots['lot-2a']?.building?.buildingId === 'smelter' && !(camp.productionBills || []).some((b) => b.id === 'b_alloy')) {
                    ops.push({ v: 1, op: 'bill-set', billId: 'b_alloy', recipeId: 'smelt_alloy', mode: 'keep_stock', targetAmount: 16, priority: 4 });
                }
                if (techs.includes('eco_bio_fermentation') && !camp.productionBills.some(b => b.id === 'b_chem')) {
                    ops.push({ v: 1, op: 'bill-set', billId: 'b_chem', recipeId: 'brew_chemical', mode: 'keep_stock', targetAmount: 10, priority: 5 });
                }
                // 同一回合先扣建设费，再检查剩余物资是否够装棚顶。
                const build = ops.find(op => op.op === 'build-start');
                const budget = { resources: { ...camp.resources } };
                if (build) deductResources(budget, getEffectiveBuildingLevelDef(build.buildingId, 1, null, cfg).cost);
                if (camp.lots['lot-1a']?.building && !camp.lots['lot-1a'].mods.includes('acid_canopy')
                    && hasEnoughResources(budget.resources, getFacilityModDef('acid_canopy').cost).ok) {
                    ops.push({ v: 1, op: 'mod-install', lotId: 'lot-1a', modId: 'acid_canopy' });
                }

                // 智能轮休与派工（保持水粮优先）
                const members = Object.values(state.survivors.byId).filter((s) => s && s.status === 'member');
                const activeProj = Object.values(camp.lots).find((l) => l.project?.status === 'building');
                const planned = { ...(camp.assignments || {}) };
                const priorityLots = ['lot-1a', 'lot-1b', 'lot-2a', 'lot-2b'].filter((id) => camp.lots[id]?.building);
                for (const m of members) {
                    if ((m.stamina <= 30 || m.energy <= 30) && planned[m.id]) {
                        ops.push({ v: 1, op: 'unassign', survivorId: m.id });
                        delete planned[m.id];
                    } else if (m.stamina > 30 && m.energy > 30 && !planned[m.id]) {
                        if (activeProj && !Object.values(planned).includes(`build:${activeProj.id}`)) {
                            ops.push({ v: 1, op: 'assign', survivorId: m.id, post: `build:${activeProj.id}` });
                            planned[m.id] = `build:${activeProj.id}`;
                        } else {
                            const freeProd = priorityLots.find((id) => !Object.values(planned).includes(id));
                            if (freeProd) {
                                ops.push({ v: 1, op: 'assign', survivorId: m.id, post: freeProd });
                                planned[m.id] = freeProd;
                            }
                        }
                    }
                }
                if (camp.morale < 45 && camp.activeEdict !== 'rest_ration') {
                    ops.push({ v: 1, op: 'edict', edictId: 'rest_ration' });
                } else if (camp.morale >= 65 && camp.activeEdict === 'rest_ration') {
                    ops.push({ v: 1, op: 'edict', edictId: 'none' });
                }
            }

            ops.push({ v: 1, op: 'clock', advance: 4, reason: `sim40-d${day}` });
            const body = day === 1
                ? '[surv:companion|老陶|泥瓦木工|五十二岁敦实中年男]'
                : (day % 2 === 0 ? '[surv:res|scrap|+6|拾荒回收][surv:res|wood|+6|拆解木料][surv:res|food|+4|外勤补给]' : '');
            const tid = `sim40_t${day}`;
            turns.push(makeTurn(tid, prev, day, ops, body));
            prev = tid;
            state = replayJournal(turns, cfg, { sessionId: 'sandbox-40d', checkpointCache });

            const rep = state.dayReports[state.dayReports.length - 1];
            if (rep) {
                if (rep.weather?.id) seasonsSeen.add(rep.weather.id);
                totalScrapConsumedByIndustry += (rep.industry?.bills?.totalInputs?.scrap || 0) + (rep.industry?.maintenance?.consumed?.scrap || 0);
                totalWoodConsumedByIndustry += (rep.industry?.bills?.totalInputs?.wood || 0);
            }
            maxAlloy = Math.max(maxAlloy, Number(state.camp.resources.alloy) || 0);
            maxComponent = Math.max(maxComponent, Number(state.camp.resources.component) || 0);
            maxRation = Math.max(maxRation, Number(state.camp.resources.ration) || 0);
            maxScrip = Math.max(maxScrip, Number(state.camp.resources.scrip) || 0);
        }

        return {
            state,
            turns,
            maxAlloy,
            maxComponent,
            maxRation,
            maxScrip,
            totalScrapConsumedByIndustry,
            totalWoodConsumedByIndustry,
            seasonsSeen: Array.from(seasonsSeen),
        };
    };

    const cache = createReplayCheckpointCache(16);
    const run1 = run40DaySandbox(cache);
    const coldReplay = replayJournal(run1.turns, cfg, { sessionId: 'sandbox-40d' });

    assert.equal(run1.state.clock.day, 41);
    assert.equal(run1.state.camp.gameOver || null, null, `40-day sandbox must not game over: ${JSON.stringify(run1.state.camp.gameOver)}`);
    assert.equal(run1.state.camp.deaths, 0, '40-day sandbox must have 0 deaths');
    assert.equal(run1.state.rejectedOps.length, 0, `40-day sandbox must have 0 rejected ops: ${JSON.stringify(run1.state.rejectedOps)}`);
    assert.ok(run1.state.camp.lots['lot-1a'].mods.includes('acid_canopy'), '延期后必须实际装上防酸棚顶');
    assert.ok(run1.seasonsSeen.includes('ash_mist') && run1.seasonsSeen.includes('acid_rain') && run1.seasonsSeen.includes('dust_storm'), `must cross multiple seasons, saw: ${run1.seasonsSeen.join(',')}`);
    assert.ok(run1.maxRation >= 6, `ration bill should produce rations (max=${run1.maxRation})`);
    assert.ok(run1.maxAlloy >= 4, `smelter/bills should produce alloy (max=${run1.maxAlloy})`);
    assert.ok(run1.maxComponent >= 2, `salvage_to_parts should produce components (max=${run1.maxComponent})`);
    assert.ok(run1.totalScrapConsumedByIndustry >= 10, `scrap must have healthy industrial sink (consumed=${run1.totalScrapConsumedByIndustry})`);
    assert.ok(run1.totalWoodConsumedByIndustry >= 12, `wood must have healthy industrial sink (consumed=${run1.totalWoodConsumedByIndustry})`);
    assert.ok(cache.stats().saves >= 3, '40-day run must create >= 3 10-day snapshots');

    // 确定性验证：40 天带快照缓存结果与冷重放完全逐字节一致
    const { _replayedFromCheckpointDay, ...cachedNoMeta } = run1.state;
    assert.deepEqual(cachedNoMeta, coldReplay, '40-day cached simulation must match cold replay bit-for-bit');
});
