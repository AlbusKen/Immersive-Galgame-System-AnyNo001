// 生存版营地纯函数引擎（设计第 9 节 / 计划第 11 节）。
// 严禁导入 visual、host、core；全部状态转换均为纯函数，结果完全由回合日志重放得出。

import { formatDaySettleBrief, settleDay } from './day-settle.js';
import { readMorale } from './morale.js';
import { activeSquadIds, checkAwayDisobedience, clearMemberIntrigue, createCampIntrigue, isDetained, isProtagonistAway, readCampOrder } from './camp-intrigue-engine.js';
import {
    getEdictDef,
    listPendingRaids,
    registerEndlessAct2Raids,
    registerTimelineRaids,
    settleOverdueRaidsAuto,
} from './edict-raid-engine.js';
import { hasCornerstone } from './camp-orders.js';
import { getZoneBiomeRule, isBuildingAllowedInBiome } from './zone-biome-rules.js';
import { adjustSurvivorVitals, getSurvivorVitalTier } from './survivor-vitals.js';
import { getBuildingSpecialtyBonus } from './specialty-bonuses.js';
import { compileInitialCampTerrain } from './region-compiler.js';
import {
    computeLotModBonuses,
    ensureV2ResourcesOnCamp,
    getBuildingDefV2,
    getDurabilityStatus,
    getEffectiveBuildingLevelDef,
    getFacilityModDef,
    getProductionRecipe,
    INDUSTRY_RESOURCES_BY_ID,
    isBuildingUnlocked,
    isProductionRecipeUnlocked,
    V2_BUILDING_CATALOG,
} from './industry-engine.js';
import { evaluateCampNoise, evaluatePowerGrid } from './grid-thermal-engine.js';

export const DEFAULT_ABILITY_SCORE = 10;

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

// IGS 六维岗位效率倍率：10 分为基准 1.00，每 ±1 分 ±5%，钳制在 0.60..1.80。
export function abilityEfficiencyMultiplier(score) {
    const num = Number(score);
    if (!Number.isFinite(num)) return 1;
    return round2(clamp(1 + (num - DEFAULT_ABILITY_SCORE) * 0.05, 0.6, 1.8));
}

const cachedResDefsByConfig = new WeakMap();
const cachedBldgDefsByConfig = new WeakMap();

export function getResourceDefsMap(config) {
    if (config && typeof config === 'object' && cachedResDefsByConfig.has(config)) {
        return cachedResDefsByConfig.get(config);
    }
    const map = new Map();
    for (const def of Object.values(INDUSTRY_RESOURCES_BY_ID)) {
        map.set(def.id, def);
    }
    for (const def of config?.resources || []) {
        map.set(def.id, def);
    }
    if (config && typeof config === 'object') cachedResDefsByConfig.set(config, map);
    return map;
}

export function getBuildingDefsMap(config, customRegistry = null) {
    const hasCustom = Boolean(customRegistry?.buildings && Object.keys(customRegistry.buildings).length > 0);
    if (!hasCustom && config && typeof config === 'object' && cachedBldgDefsByConfig.has(config)) {
        return cachedBldgDefsByConfig.get(config);
    }
    const map = new Map();
    for (const def of V2_BUILDING_CATALOG) {
        map.set(def.id, def);
    }
    for (const def of config?.buildings || []) {
        const merged = getBuildingDefV2(def.id, config, customRegistry);
        map.set(def.id, merged || def);
    }
    if (hasCustom) {
        for (const [id, def] of Object.entries(customRegistry.buildings)) {
            if (def) map.set(id, def);
        }
    } else if (config && typeof config === 'object') {
        cachedBldgDefsByConfig.set(config, map);
    }
    return map;
}

function resolveResourceDef(config, nameOrId) {
    const key = String(nameOrId || '').trim();
    if (!key) return null;
    for (const def of config?.resources || []) {
        if (def.id === key || def.name === key) return def;
    }
    return null;
}

export function applyResourceChange(camp, config, resId, delta) {
    const resDefs = getResourceDefsMap(config);
    const def = resDefs.get(resId);
    const before = Number(camp.resources[resId]) || 0;
    const rawAfter = before + delta;
    const min = def ? (def.allowNegative ? def.min : Math.max(0, def.min ?? 0)) : 0;
    const max = def && Number.isFinite(def.max) ? def.max : Infinity;
    const after = round2(clamp(rawAfter, min, max));
    const deficit = rawAfter < min ? round2(min - rawAfter) : 0;
    camp.resources[resId] = after;
    return { resId, before, after, delta: round2(after - before), requested: delta, deficit };
}

export function hasEnoughResources(resources, cost) {
    const missing = [];
    for (const [resId, need] of Object.entries(cost || {})) {
        const amt = Number(need) || 0;
        if (amt <= 0) continue;
        const have = Number(resources?.[resId]) || 0;
        if (have + 1e-9 < amt) {
            missing.push({ resource: resId, need: amt, have });
        }
    }
    return { ok: missing.length === 0, missing };
}

export function deductResources(camp, cost) {
    for (const [resId, need] of Object.entries(cost || {})) {
        const amt = Number(need) || 0;
        if (amt <= 0) continue;
        camp.resources[resId] = round2((Number(camp.resources[resId]) || 0) - amt);
    }
}

export function createInitialCampState(config, { scenarioId = null, difficultyId = null } = {}) {
    const diffKey = difficultyId || Object.keys(config?.difficulty || {})[0] || null;
    const diff = diffKey ? config?.difficulty?.[diffKey] : null;
    const scenarios = config?.scenarios || {};
    const scenKey = scenarioId && Object.hasOwn(scenarios, scenarioId) ? scenarioId : Object.keys(scenarios)[0] || null;
    const scenario = scenKey ? scenarios[scenKey] : null;

    const resources = {};
    for (const def of config?.resources || []) {
        resources[def.id] = Number.isFinite(def.initial) ? def.initial : 0;
    }
    for (const [resId, amt] of Object.entries(diff?.startingResources || {})) {
        if (Object.prototype.hasOwnProperty.call(resources, resId)) resources[resId] = amt;
    }
    for (const [resId, amt] of Object.entries(scenario?.startingResources || {})) {
        if (Object.prototype.hasOwnProperty.call(resources, resId)) resources[resId] = amt;
    }

    const lots = {};
    for (const lotDef of config?.lots || []) {
        lots[lotDef.id] = {
            id: lotDef.id,
            ring: lotDef.ring,
            label: lotDef.label || lotDef.id,
            angle: lotDef.angle ?? null,
            unlocked: lotDef.ring <= (scenario?.unlockedRing ?? 1),
            needsClear: false,
            cleared: true,
            building: lotDef.initialBuilding ? { buildingId: lotDef.initialBuilding.buildingId, level: lotDef.initialBuilding.level } : null,
            project: null,
            mods: [],
            powerEnabled: true,
            workers: [],
            efficiencyMult: 1,
            durability: 100,
        };
    }

    const camp = {
        established: true,
        baseFound: true,
        pendingBonusResources: null,
        name: String(scenario?.name || '灰烬避难所'),
        terrainNote: String(scenario?.description || ''),
        terrainId: null,
        initialTerrain: null,
        terrainBonuses: {},
        initialSummary: '',
        establishedDay: 1,
        baseUnlockedRing: Number.isInteger(scenario?.unlockedRing) ? scenario.unlockedRing : 1,
        unlockedRing: Number.isInteger(scenario?.unlockedRing) ? scenario.unlockedRing : 1,
        resources,
        lots,
        assignments: {}, // survivorId -> post ('lot-1a' 或 'build:lot-1a')
        morale: scenario?.startingMorale ?? diff?.startingMorale ?? 60,
        order: readCampOrder(),
        intrigue: createCampIntrigue(),
        collapseGraceDay: null,
        workPenalty: 0,
        activeEdict: 'none',
        edictMoraleDelta: 0,
        deaths: 0,
        consecutiveStarvationDays: 0,
        memberCount: Number.isInteger(scenario?.startingMembers) ? scenario.startingMembers : 2,
        beds: 0,
        defense: 0,
        healPower: 0,
        moraleBonus: 0,
        wallLevel: 0,
        storageCap: 200,
        substationBonusKw: 0,
        productionBills: [],
        modInventory: {},
        grid: null,
        thermal: null,
        noise: null,
        zoneSpecialization: null,
        adjacency: null,
        battleBuff: null,
        tacticalBag: {},
        cornerstones: [],
        nextRaidWeaken: 0,
        incidents: [],
        ops: [],
    };
    recomputeCampDerived(camp, config);
    return camp;
}

function getWorkerAbilityScore(survivorId, abilityKey, context = {}) {
    const key = abilityKey || 'str';
    if (typeof context.getAbilityScore === 'function') {
        const val = context.getAbilityScore(survivorId, key);
        if (Number.isFinite(val)) return val;
    }
    const surv = context.survivors?.byId?.[survivorId];
    if (surv?.abilities && Number.isFinite(surv.abilities[key])) {
        return surv.abilities[key];
    }
    return DEFAULT_ABILITY_SCORE;
}

function computeTerrainLotOutputMult(buildingId, lvDef, terrainBonuses = {}) {
    if (!terrainBonuses || typeof terrainBonuses !== 'object') return 1;
    let mult = 1;
    const bId = String(buildingId || '').trim().toLowerCase();
    const produce = lvDef?.effects?.produce || {};

    const wellMult = Number(terrainBonuses.wellOutputMult);
    if (Number.isFinite(wellMult) && wellMult > 0 && wellMult !== 1) {
        const isWaterFacility = ['well', 'water_tower', 'water_purifier', 'rain_collector'].includes(bId)
            || (Number(produce.water) || 0) > 0;
        if (isWaterFacility) mult *= wellMult;
    }

    const gardenMult = Number(terrainBonuses.gardenOutputMult);
    if (Number.isFinite(gardenMult) && gardenMult > 0 && gardenMult !== 1) {
        const isFoodFacility = ['farm', 'garden', 'greenhouse', 'hydroponics', 'field'].includes(bId)
            || (Number(produce.food) || 0) > 0
            || (Number(produce.food_raw) || 0) > 0;
        if (isFoodFacility) mult *= gardenMult;
    }

    const salvageMult = Number(terrainBonuses.salvageOutputMult);
    if (Number.isFinite(salvageMult) && salvageMult > 0 && salvageMult !== 1) {
        const isSalvageFacility = ['salvage', 'salvage_shed', 'scrap_yard', 'workshop', 'lumber_mill', 'sawmill', 'smelter', 'recycling'].includes(bId)
            || (Number(produce.scrap) || 0) > 0
            || (Number(produce.wood) || 0) > 0
            || (Number(produce.alloy) || 0) > 0;
        if (isSalvageFacility) mult *= salvageMult;
    }

    return mult;
}

// 纯函数重算营地派生字段：环形解锁、围墙等级、床位/防御/医疗、每个地块的六维岗位效率与在建项目建造力。
export function recomputeCampDerived(camp, config, context = {}) {
    const customRegistry = context.customRegistry || null;
    const bDefs = getBuildingDefsMap(config, customRegistry);
    const wallId = config?.rules?.wallBuildingId || 'wall';
    const baseBuildPower = Number(config?.rules?.baseBuildPower) || 1;
    const adjacencyByLot = context.adjacency?.byLot || camp.adjacency?.byLot || {};
    const zoneSpecByZone = context.zoneSpecialization?.byZone || camp.zoneSpecialization?.byZone || {};
    const terrainBonuses = camp?.initialTerrain?.bonuses && typeof camp.initialTerrain.bonuses === 'object'
        ? camp.initialTerrain.bonuses
        : {};

    let unlockedRing = Number.isInteger(camp.baseUnlockedRing) ? camp.baseUnlockedRing : 1;
    let beds = 0;
    let defense = 0;
    let healPower = 0;
    let moraleBonus = 0;
    let wallLevel = 0;
    let storageCap = 200;

    if (Array.isArray(context.orders?.cornerstones)) {
        camp.cornerstones = context.orders.cornerstones.slice();
    }
    const crewSynergyMult = (hasCornerstone(camp, 'cs_crew_synergy') && (Number(camp.memberCount) || 1) >= 3) ? 1.2 : 1;
    const fastRiggingBonus = hasCornerstone(camp, 'cs_fast_rigging') ? 0.4 : 0;

    const edict = getEdictDef(camp.activeEdict);
    camp.activeEdict = edict.id;
    camp.edictMoraleDelta = edict.dailyMoraleDelta;
    const edictWorkMult = Math.max(0.25, 1 + (Number(edict.workEffDelta) || 0));
    const edictBuildBonus = (Number(edict.buildPowerBonus) || 0) + fastRiggingBonus;

    // 汇总每个 post 的在岗工人列表
    const workersByPost = new Map();
    for (const [survId, post] of Object.entries(camp.assignments || {})) {
        if (!post || isDetained(camp, survId)) continue;
        if (!workersByPost.has(post)) workersByPost.set(post, []);
        workersByPost.get(post).push(survId);
    }

    for (const lot of Object.values(camp.lots || {})) {
        const prodWorkers = workersByPost.get(lot.id) || [];
        const buildWorkers = workersByPost.get(`build:${lot.id}`) || [];
        lot.workers = prodWorkers.slice();

        if (lot.building) {
            const bDef = bDefs.get(lot.building.buildingId);
            const lvDef = getEffectiveBuildingLevelDef(
                lot.building.buildingId,
                lot.building.level || 1,
                lot.building.branch || null,
                config,
                customRegistry,
            );
            if (bDef && lvDef) {
                if (bDef.id === wallId) wallLevel = Math.max(wallLevel, lot.building.level);
                const eff = lvDef.effects || {};
                if (Number.isInteger(eff.unlock?.ring)) {
                    unlockedRing = Math.max(unlockedRing, eff.unlock.ring);
                }
                const biomeRule = getZoneBiomeRule(lot.biome || 'yard');
                const modBonus = computeLotModBonuses(lot, customRegistry);
                const adjInfo = adjacencyByLot[lot.id] || null;
                const zoneSpec = zoneSpecByZone[lot.zoneId || 'kiln_yard'] || null;
                const durRaw = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
                const durMult = durRaw < 40 ? (durRaw <= 0 ? 0 : 0.5) : (durRaw < 80 ? Math.max(0.65, (durRaw + 20) / 100) : 1);
                const hasPowerBoost = (Number(camp.resources?.power) || 0) >= 1
                    && ['workshop', 'watchtower', 'medical', 'clinic'].includes(bDef.id);
                const powerMult = hasPowerBoost ? 1.15 : 1;
                const wallSpecMult = zoneSpec?.bonuses?.defenseMult || 1;
                const lotPowerOn = lot.powerEnabled !== false;

                beds += Number(eff.capacity?.beds) || 0;
                storageCap += (Number(lvDef.storageCapBonus ?? bDef.storageCapBonus) || 0) + modBonus.storageCapBonus;
                moraleBonus += (Number(eff.morale) || 0) + modBonus.morale + (adjInfo?.moraleDelta || 0) + (lot.ring > 0 ? (Number(biomeRule.moraleBonusPerBuilding) || 0) : 0);

                // 岗位效率 = 基础 × 六维倍率 × 体力精力倍率 × 耐久系数 × 电力加成 × 排班修正 × 基石班组修正 × 插件/邻接修正 × 初始地形加成
                const modAdjMult = Math.max(0.5, 1 + modBonus.effMult + (adjInfo?.effDelta || 0) + ((zoneSpec?.bonuses?.prodMult || 1) - 1));
                const terrainOutMult = computeTerrainLotOutputMult(bDef.id, lvDef, terrainBonuses);
                const slots = Number(lvDef.workerSlots) || 0;
                let stationBonus = 0;
                if (slots <= 0) {
                    lot.efficiencyMult = round2(1 * durMult * powerMult * edictWorkMult * crewSynergyMult * modAdjMult * terrainOutMult);
                } else if (prodWorkers.length === 0) {
                    lot.efficiencyMult = 0;
                } else {
                    const activeWorkers = prodWorkers.slice(0, slots);
                    const curDay = Number(context.currentDay ?? context.day) || 1;
                    const facility = { id: bDef.id, category: bDef.category, effects: eff };
                    let sumMult = 0;
                    for (const wId of activeWorkers) {
                        const score = getWorkerAbilityScore(wId, bDef.ability || 'str', context);
                        const wSurv = context.survivors?.byId?.[wId];
                        const vitalMult = wSurv ? getSurvivorVitalTier(wSurv).workMult : 1;
                        const motivatedBonus = (Number(wSurv?.motivatedUntilDay) || 0) >= curDay ? 1.25 : 1;
                        const { mult } = getBuildingSpecialtyBonus(wSurv, facility);
                        // 六维上限 1.8 × 单项专精最高 1.25；只加成该成员贡献的岗位份额。
                        sumMult += abilityEfficiencyMultiplier(score) * mult * vitalMult * motivatedBonus;
                        stationBonus += (mult - 1) / slots;
                    }
                    lot.efficiencyMult = round2((sumMult / slots) * durMult * powerMult * edictWorkMult * crewSynergyMult * modAdjMult * terrainOutMult);
                }
                // 常驻防线和面板治疗力原本不随空岗下降，保留基础值，只加对口增量。
                defense += Math.round(((Number(eff.defense) || 0) + modBonus.defense) * (Number(biomeRule.defenseMult) || 1) * wallSpecMult * durMult * powerMult * (lotPowerOn ? 1 : 0.4) * (1 + stationBonus));
                healPower += Math.round(((Number(eff.heal) || 0) + modBonus.heal) * (Number(biomeRule.healMult) || 1) * durMult * powerMult * (1 + stationBonus));
            } else {
                lot.efficiencyMult = 1;
            }
        } else {
            lot.efficiencyMult = 0;
        }

        if (lot.project && lot.project.status === 'building') {
            // 施工工人优先取 build:<lotId>，也兼容直接派到该空地的工人
            const activeBuildWorkers = buildWorkers.length > 0 ? buildWorkers : (lot.building ? [] : prodWorkers);
            lot.project.workers = activeBuildWorkers.slice();
            let totalPower = 0;
            for (const wId of activeBuildWorkers) {
                const strScore = getWorkerAbilityScore(wId, 'str', context);
                const wSurv = context.survivors?.byId?.[wId];
                const vitalMult = wSurv ? getSurvivorVitalTier(wSurv).workMult : 1;
                const { mult } = getBuildingSpecialtyBonus(wSurv, bDefs.get(lot.project.buildingId), { isConstruction: true });
                totalPower += baseBuildPower * abilityEfficiencyMultiplier(strScore) * mult * vitalMult + edictBuildBonus;
            }
            lot.project.buildPower = round2(totalPower);
        }
    }

    // 初始营地 7 大地形派生加成：fortress_wall 基础防御 +10、highway_gate 防线 ×1.15、brick_kiln 士气 +2
    if (Number.isFinite(Number(terrainBonuses.baseDefenseDelta)) && Number(terrainBonuses.baseDefenseDelta) !== 0) {
        defense += Number(terrainBonuses.baseDefenseDelta);
    }
    if (Number.isFinite(Number(terrainBonuses.defenseMult)) && Number(terrainBonuses.defenseMult) > 0 && Number(terrainBonuses.defenseMult) !== 1) {
        defense = Math.round(defense * Number(terrainBonuses.defenseMult));
    }
    if (Number.isFinite(Number(terrainBonuses.nightMoraleDelta)) && Number(terrainBonuses.nightMoraleDelta) !== 0) {
        moraleBonus += Number(terrainBonuses.nightMoraleDelta);
    }

    camp.unlockedRing = unlockedRing;
    camp.wallLevel = wallLevel;
    camp.beds = beds;
    camp.defense = defense;
    camp.healPower = healPower;
    camp.moraleBonus = moraleBonus;
    camp.terrainBonuses = { ...terrainBonuses };
    const gateSpec = Object.values(zoneSpecByZone).find((z) => z && z.biome === 'gate' && z.tier > 0);
    camp.storageCap = Math.round(storageCap * (gateSpec?.bonuses?.storageCapMult || 1));
    if (context.zoneSpecialization) camp.zoneSpecialization = context.zoneSpecialization;
    if (context.adjacency) camp.adjacency = context.adjacency;
    if (Number.isInteger(camp.collapseGraceDay) && readMorale(camp.morale) >= 10) {
        camp.collapseGraceDay = null;
    }

    const shouldComputeGridNoise = Boolean(
        camp.v2Enabled
        || context.includeGridNoise === true
        || Number(camp.substationBonusKw) > 0
        || (customRegistry?.buildings && Object.keys(customRegistry.buildings).length > 0),
    );
    if (shouldComputeGridNoise) {
        const subSpec = Object.values(zoneSpecByZone).find((z) => z && z.biome === 'substation' && z.tier > 0);
        const scrapSpec = Object.values(zoneSpecByZone).find((z) => z && z.biome === 'scrapyard' && z.tier > 0);
        const gridPreview = evaluatePowerGrid(camp, config, customRegistry, {
            day: Number(context.currentDay ?? context.day) || 1,
            substationSpecTier: subSpec?.tier || 0,
            adjacencyByLot,
        });
        camp.grid = {
            capacityKw: gridPreview.capacityKw,
            loadKw: gridPreview.loadKw,
            netKw: gridPreview.netKw,
            batteryCap: gridPreview.batteryCap,
            batteryStored: camp.grid && Number.isFinite(Number(camp.grid.batteryStored))
                ? Math.min(gridPreview.batteryCap, Math.max(0, Number(camp.grid.batteryStored)))
                : gridPreview.batteryStored,
            ratio: gridPreview.ratio,
            overloaded: gridPreview.overloaded,
            fuelRequired: gridPreview.fuelRequired,
        };
        const noisePreview = evaluateCampNoise(camp, config, customRegistry, { scrapyardSpecTier: scrapSpec?.tier || 0 });
        camp.noise = {
            noiseLevel: noisePreview.noiseLevel,
            tier: noisePreview.tier,
            label: noisePreview.label,
            raidPressureBonus: noisePreview.raidPressureBonus,
            threatCountdownAccel: noisePreview.threatCountdownAccel,
        };
    }

    for (const lot of Object.values(camp.lots || {})) {
        if (lot.needsClear) {
            lot.unlocked = false;
        } else if (lot.zoneId && lot.zoneId !== 'kiln_yard') {
            lot.unlocked = true;
        } else {
            lot.unlocked = lot.ring <= unlockedRing;
        }
    }

    return camp;
}

function checkBuildingRequirements(camp, config, lvDef, currentDay = 1) {
    const req = lvDef?.requires || {};
    if (Number.isInteger(req.wallLevel) && camp.wallLevel < req.wallLevel) {
        return { ok: false, reason: 'requires-wall-level', message: `需要围墙 Lv.${req.wallLevel}（当前 Lv.${camp.wallLevel}）` };
    }
    if (Number.isInteger(req.day) && currentDay < req.day) {
        return { ok: false, reason: 'requires-day', message: `需要推进至第 ${req.day} 天` };
    }
    if (req.buildings && typeof req.buildings === 'object') {
        for (const [bId, needLv] of Object.entries(req.buildings)) {
            let maxLv = 0;
            for (const lot of Object.values(camp.lots || {})) {
                if (lot.building?.buildingId === bId) maxLv = Math.max(maxLv, lot.building.level);
            }
            if (maxLv < needLv) {
                return { ok: false, reason: 'requires-building', message: `需要前置建筑 ${bId} Lv.${needLv}` };
            }
        }
    }
    return { ok: true };
}

function countBuildingInstances(camp, buildingId) {
    let count = 0;
    for (const lot of Object.values(camp.lots || {})) {
        if (lot.building?.buildingId === buildingId || lot.project?.buildingId === buildingId) {
            count += 1;
        }
    }
    return count;
}

export function releaseProjectWorkers(camp, lotId) {
    const buildPost = `build:${lotId}`;
    const releasedIds = [];
    for (const [survId, post] of Object.entries(camp?.assignments || {})) {
        if (post === buildPost) {
            delete camp.assignments[survId];
            releasedIds.push(survId);
        }
    }
    return releasedIds;
}

// 建筑竣工时自动将原施工队列中的在营成员按序转入值守岗位（超槽位者释放为空闲）
export function transitionProjectWorkersOnComplete(camp, lotId, config, context = {}) {
    const assignedIds = [];
    const releasedIds = [];
    if (!camp || !camp.assignments) return { assignedIds, releasedIds };

    const buildPost = `build:${lotId}`;
    const assignedBuilders = Object.entries(camp.assignments)
        .filter(([, post]) => post === buildPost)
        .map(([survId]) => survId);
    if (!assignedBuilders.length) return { assignedIds, releasedIds };

    const assignedSet = new Set(assignedBuilders);
    const orderedQueue = [];
    const seen = new Set();
    const preferredOrder = Array.isArray(context.projectWorkers)
        ? context.projectWorkers
        : (Array.isArray(camp.lots?.[lotId]?.project?.workers) ? camp.lots[lotId].project.workers : []);
    for (const id of preferredOrder) {
        if (assignedSet.has(id) && !seen.has(id)) {
            seen.add(id);
            orderedQueue.push(id);
        }
    }
    for (const id of assignedBuilders) {
        if (!seen.has(id)) {
            seen.add(id);
            orderedQueue.push(id);
        }
    }

    const lot = camp.lots?.[lotId];
    const bDefs = getBuildingDefsMap(config, context.customRegistry);
    const bDef = lot?.building ? bDefs.get(lot.building.buildingId) : null;
    const lvDef = bDef?.levels?.[(lot?.building?.level || 1) - 1] || null;
    const slots = Math.max(0, Number(lvDef?.workerSlots) || 0);

    const existingOnLot = new Set(
        Object.entries(camp.assignments)
            .filter(([, post]) => post === lotId)
            .map(([survId]) => survId),
    );
    let availableSlots = Math.max(0, slots - existingOnLot.size);

    const activeExpMembers = activeSquadIds(context.state || context);

    for (const survId of orderedQueue) {
        delete camp.assignments[survId];
        const surv = context.survivors?.byId?.[survId];
        const isInCampMember = (!surv || surv.status === 'member') && !activeExpMembers.has(survId) && !isDetained(camp, survId);
        if (availableSlots > 0 && isInCampMember && !existingOnLot.has(survId)) {
            camp.assignments[survId] = lotId;
            existingOnLot.add(survId);
            assignedIds.push(survId);
            availableSlots -= 1;
        } else {
            releasedIds.push(survId);
        }
    }

    return { assignedIds, releasedIds };
}

export function applyBuildStart(camp, config, op, context = {}) {
    recomputeCampDerived(camp, config, context);
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (lot.needsClear) return { ok: false, reason: 'lot-needs-clear', message: `地块 ${lot.label || op.lotId} 尚有废墟阻障，请先执行清障` };
    if (!lot.unlocked) return { ok: false, reason: 'lot-locked', message: `地块 ${op.lotId}（第 ${lot.ring} 环）尚未解锁` };
    if (lot.building) return { ok: false, reason: 'lot-occupied', message: `地块 ${op.lotId} 已有建筑` };
    if (lot.project) return { ok: false, reason: 'lot-already-building', message: `地块 ${op.lotId} 已有在建项目` };

    const bDef = getBuildingDefsMap(config, context.customRegistry).get(op.buildingId);
    if (!bDef) return { ok: false, reason: 'building-not-found', message: `未知建筑：${op.buildingId}` };
    if (context.state && !isBuildingUnlocked(bDef, context.state)) return { ok: false, reason: 'building-locked' };
    if (bDef.ring !== null && bDef.ring !== undefined && bDef.ring !== lot.ring) {
        return { ok: false, reason: 'building-ring-mismatch', message: `${bDef.name} 只能建造在第 ${bDef.ring} 环` };
    }
    if (lot.biome) {
        const biomeCheck = isBuildingAllowedInBiome(lot.biome, bDef);
        if (!biomeCheck.ok) {
            return { ok: false, reason: biomeCheck.reason, message: biomeCheck.message };
        }
    }
    if (Number.isInteger(bDef.maxCount) && countBuildingInstances(camp, bDef.id) >= bDef.maxCount) {
        return { ok: false, reason: 'building-max-count', message: `${bDef.name} 已达建造上限（${bDef.maxCount}）` };
    }
    const targetLevel = op.level ?? 1;
    if (targetLevel !== 1) return { ok: false, reason: 'build-start-must-be-level-1', message: '新建建筑必须从 Lv.1 开始' };
    const lvDef = bDef.levels[0];
    if (!lvDef) return { ok: false, reason: 'building-level-missing', message: '建筑缺少 Lv.1 定义' };

    const reqCheck = checkBuildingRequirements(camp, config, lvDef, context.day || 1);
    if (!reqCheck.ok) return reqCheck;

    const afford = hasEnoughResources(camp.resources, lvDef.cost);
    if (!afford.ok) {
        return {
            ok: false,
            reason: 'insufficient-resources',
            missing: afford.missing,
            message: `资源不足，无法开工建造 ${bDef.name}`,
        };
    }

    deductResources(camp, lvDef.cost);
    let autoAssignedWorkerId = null;
    let autoAssignedWorkerName = '';
    const effectiveCtx = context?.survivors ? context : (context?.state?.survivors ? { ...context, survivors: context.state.survivors } : context);
    if (lvDef.buildDays === 0) {
        lot.building = { buildingId: bDef.id, level: 1 };
        lot.project = null;
    } else {
        lot.project = {
            status: 'building',
            kind: 'build',
            buildingId: bDef.id,
            targetLevel: 1,
            buildDays: lvDef.buildDays,
            progress: 0,
            paidCost: { ...lvDef.cost },
            requiredWorkers: Math.max(1, lvDef.workerSlots > 0 ? 1 : 1),
            workers: [],
            buildPower: 0,
            delayedDays: 0,
        };
        const shouldAutoAssign = op?.autoAssign !== false && context?.autoAssign !== false;
        const survivorsById = effectiveCtx?.survivors?.byId || null;
        if (shouldAutoAssign && survivorsById && typeof survivorsById === 'object') {
            const activeExpIds = activeSquadIds(context.state || context);
            const candidates = Object.values(survivorsById).filter((s) => {
                if (!s || s.status !== 'member') return false;
                if (camp.assignments?.[s.id] || isDetained(camp, s.id)) return false;
                if (activeExpIds.has(s.id)) return false;
                if ((Number(s.injury) || 0) >= 70) return false;
                const vt = getSurvivorVitalTier(s);
                return vt.stamina >= 30 && vt.energy >= 30;
            });
            candidates.sort((a, b) => (
                getWorkerAbilityScore(b.id, 'str', effectiveCtx) - getWorkerAbilityScore(a.id, 'str', effectiveCtx)
            ));
            const picked = candidates[0] || null;
            if (picked) {
                if (!camp.assignments || typeof camp.assignments !== 'object') camp.assignments = {};
                camp.assignments[picked.id] = `build:${lot.id}`;
                lot.project.workers = [picked.id];
                autoAssignedWorkerId = picked.id;
                autoAssignedWorkerName = picked.name || picked.id;
            }
        }
    }
    recomputeCampDerived(camp, config, effectiveCtx);
    return {
        ok: true,
        lotId: lot.id,
        buildingId: bDef.id,
        level: 1,
        instant: lvDef.buildDays === 0,
        autoAssignedWorkerId,
        autoAssignedWorkerName,
    };
}

export function applyBuildCancel(camp, config, op, context = {}) {
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (!lot.project) return { ok: false, reason: 'no-active-project', message: `地块 ${op.lotId} 当前没有在建项目` };
    if (op.buildingId && lot.project.buildingId !== op.buildingId) {
        return { ok: false, reason: 'project-building-mismatch', message: '取消目标建筑与在建项目不符' };
    }
    const proj = lot.project;
    // 尚未推进工期时全额退还；已动工则退还 50%
    const refundRate = (Number(proj.progress) || 0) <= 0 ? 1 : 0.5;
    const refunded = {};
    for (const [resId, amt] of Object.entries(proj.paidCost || {})) {
        const back = Math.floor((Number(amt) || 0) * refundRate);
        if (back > 0) {
            applyResourceChange(camp, config, resId, back);
            refunded[resId] = back;
        }
    }
    lot.project = null;
    releaseProjectWorkers(camp, lot.id);
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, refunded, refundRate };
}

export function applyBuildUpgrade(camp, config, op, context = {}) {
    recomputeCampDerived(camp, config, context);
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (!lot.building) return { ok: false, reason: 'lot-empty', message: `地块 ${op.lotId} 没有可升级的建筑` };
    if (lot.project) return { ok: false, reason: 'lot-already-building', message: `地块 ${op.lotId} 已有在建项目` };
    if (lot.building.buildingId !== op.buildingId) {
        return { ok: false, reason: 'building-mismatch', message: `地块 ${op.lotId} 建筑不匹配` };
    }

    const bDef = getBuildingDefsMap(config).get(op.buildingId);
    if (!bDef) return { ok: false, reason: 'building-not-found', message: `未知建筑：${op.buildingId}` };
    const nextLevel = lot.building.level + 1;
    if (op.level !== nextLevel || nextLevel > bDef.levels.length) {
        return { ok: false, reason: 'invalid-upgrade-level', message: `${bDef.name} 无法升级至 Lv.${op.level}` };
    }
    const lvDef = bDef.levels[nextLevel - 1];
    const reqCheck = checkBuildingRequirements(camp, config, lvDef, context.day || 1);
    if (!reqCheck.ok) return reqCheck;

    const afford = hasEnoughResources(camp.resources, lvDef.cost);
    if (!afford.ok) {
        return {
            ok: false,
            reason: 'insufficient-resources',
            missing: afford.missing,
            message: `资源不足，无法升级 ${bDef.name} 至 Lv.${nextLevel}`,
        };
    }

    deductResources(camp, lvDef.cost);
    if (lvDef.buildDays === 0) {
        lot.building = { buildingId: bDef.id, level: nextLevel };
        lot.project = null;
    } else {
        lot.project = {
            status: 'building',
            kind: 'upgrade',
            buildingId: bDef.id,
            targetLevel: nextLevel,
            buildDays: lvDef.buildDays,
            progress: 0,
            paidCost: { ...lvDef.cost },
            requiredWorkers: 1,
            workers: [],
            buildPower: 0,
            delayedDays: 0,
        };
    }
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, buildingId: bDef.id, level: nextLevel, instant: lvDef.buildDays === 0 };
}

// Phase 1A：建筑 Lv.2 → Lv.3A / Lv.3B 战略分支专精升级
export function applyBuildUpgradeBranch(camp, config, op, context = {}) {
    recomputeCampDerived(camp, config, context);
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (!lot.building) return { ok: false, reason: 'lot-empty', message: `地块 ${op.lotId} 没有已建成建筑` };
    if (lot.project) return { ok: false, reason: 'lot-already-building', message: `地块 ${op.lotId} 已有在建项目` };
    if (op.buildingId && lot.building.buildingId !== op.buildingId) {
        return { ok: false, reason: 'building-mismatch', message: `地块 ${op.lotId} 建筑不匹配` };
    }
    const branch = String(op.branch || '').trim().toUpperCase();
    if (branch !== 'A' && branch !== 'B') {
        return { ok: false, reason: 'invalid-branch', message: `升级分支必须为 A 或 B，收到：${String(op.branch)}` };
    }
    if ((Number(lot.building.level) || 1) < 2) {
        return { ok: false, reason: 'requires-level-2', message: '必须先将建筑升级至 Lv.2 才能选择 Lv.3A/3B 分支专精' };
    }
    if ((Number(lot.building.level) || 1) >= 3) {
        return { ok: false, reason: 'already-branched', message: '该建筑已完成 Lv.3 分支专精，无法重复分叉' };
    }

    const bDef = getBuildingDefsMap(config, context.customRegistry).get(lot.building.buildingId);
    if (!bDef) return { ok: false, reason: 'building-not-found', message: `未知建筑：${lot.building.buildingId}` };
    const branchDef = bDef.branches?.[branch];
    if (!branchDef) {
        return { ok: false, reason: 'branch-not-supported', message: `${bDef.name} 暂不支持 Lv.3${branch} 分支` };
    }

    ensureV2ResourcesOnCamp(camp);
    const afford = hasEnoughResources(camp.resources, branchDef.cost);
    if (!afford.ok) {
        return {
            ok: false,
            reason: 'insufficient-resources',
            missing: afford.missing,
            message: `资源不足，无法将 ${bDef.name} 专精升级为「${branchDef.name}」`,
        };
    }

    deductResources(camp, branchDef.cost);
    const buildDays = Number(branchDef.buildDays) || 0;
    if (buildDays <= 0 || op.instant === true) {
        lot.building = { buildingId: bDef.id, level: 3, branch };
        lot.project = null;
    } else {
        lot.project = {
            status: 'building',
            kind: 'upgrade-branch',
            buildingId: bDef.id,
            targetLevel: 3,
            targetBranch: branch,
            buildDays,
            progress: 0,
            paidCost: { ...(branchDef.cost || {}) },
            requiredWorkers: 1,
            workers: [],
            buildPower: 0,
            delayedDays: 0,
        };
    }
    camp.v2Enabled = true;
    recomputeCampDerived(camp, config, context);
    return {
        ok: true,
        lotId: lot.id,
        buildingId: bDef.id,
        level: 3,
        branch,
        branchName: branchDef.name,
        instant: buildDays <= 0 || op.instant === true,
    };
}

// Phase 1A：安装设施改装插件（支持库存免耗复用或即时消耗原料安装）
export function applyFacilityModInstall(camp, config, op, context = {}) {
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (!lot.building) return { ok: false, reason: 'lot-empty', message: `地块 ${op.lotId} 没有已建成建筑` };

    const modId = String(op.modId || '').trim();
    const modDef = getFacilityModDef(modId, context.customRegistry);
    if (!modDef) return { ok: false, reason: 'mod-not-found', message: `未知设施插件：${modId}` };

    const bDef = getBuildingDefsMap(config, context.customRegistry).get(lot.building.buildingId);
    const maxSlots = Math.max(1, Number(bDef?.maxModSlots) || 2);
    if (!Array.isArray(lot.mods)) lot.mods = [];
    if (lot.mods.includes(modId)) {
        return { ok: false, reason: 'mod-already-installed', message: `该设施已安装插件「${modDef.name}」` };
    }
    if (lot.mods.length >= maxSlots) {
        return { ok: false, reason: 'mod-slots-full', message: `${bDef?.name || lot.id} 插件槽已满（${lot.mods.length}/${maxSlots}）` };
    }
    const allowed = Array.isArray(modDef.allowedCategories) ? modDef.allowedCategories : ['all'];
    if (!allowed.includes('all') && bDef?.category && !allowed.includes(bDef.category)) {
        return { ok: false, reason: 'mod-category-incompatible', message: `插件「${modDef.name}」不兼容 ${bDef.name}` };
    }

    ensureV2ResourcesOnCamp(camp);
    if (!camp.modInventory || typeof camp.modInventory !== 'object') camp.modInventory = {};
    const fromInventory = (Number(camp.modInventory[modId]) || 0) > 0;
    if (fromInventory) {
        camp.modInventory[modId] = Math.max(0, Number(camp.modInventory[modId]) - 1);
    } else if (!op.free) {
        const afford = hasEnoughResources(camp.resources, modDef.cost);
        if (!afford.ok) {
            return {
                ok: false,
                reason: 'insufficient-resources',
                missing: afford.missing,
                message: `资源不足，无法安装插件「${modDef.name}」`,
            };
        }
        deductResources(camp, modDef.cost);
    }

    lot.mods.push(modId);
    camp.v2Enabled = true;
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, modId, modName: modDef.name, fromInventory, mods: lot.mods.slice() };
}

// Phase 1A：拆卸设施改装插件并存入 camp.modInventory 以便无损转移至其他设施
export function applyFacilityModRemove(camp, config, op, context = {}) {
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    const modId = String(op.modId || '').trim();
    if (!Array.isArray(lot.mods) || !lot.mods.includes(modId)) {
        return { ok: false, reason: 'mod-not-installed', message: `地块 ${op.lotId} 未安装插件 ${modId}` };
    }
    lot.mods = lot.mods.filter((id) => id !== modId);
    if (!camp.modInventory || typeof camp.modInventory !== 'object') camp.modInventory = {};
    camp.modInventory[modId] = (Number(camp.modInventory[modId]) || 0) + 1;
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, modId, inventoryCount: camp.modInventory[modId], mods: lot.mods.slice() };
}

// Phase 1A：配置/更新/删除自动化生产工单（keep_stock / make_count / continuous）
export function applyProductionBillSet(camp, config, op, context = {}) {
    if (!camp) return { ok: false, reason: 'camp-missing', message: '营地尚未初始化' };
    if (!Array.isArray(camp.productionBills)) camp.productionBills = [];
    const billId = String(op.billId || op.id || `bill_${op.recipeId || 'x'}_${camp.productionBills.length + 1}`).trim();

    if (op.remove === true) {
        const before = camp.productionBills.length;
        camp.productionBills = camp.productionBills.filter((b) => b && b.id !== billId);
        return { ok: true, removed: camp.productionBills.length < before, billId, billsCount: camp.productionBills.length };
    }

    const recipe = getProductionRecipe(op.recipeId, context.customRegistry);
    if (!recipe) {
        return { ok: false, reason: 'unknown-recipe', message: `未知加工配方：${op.recipeId}` };
    }
    if (context.state && !isProductionRecipeUnlocked(recipe, context.state)) return { ok: false, reason: 'recipe-locked' };
    const mode = ['keep_stock', 'make_count', 'continuous'].includes(op.mode) ? op.mode : 'keep_stock';
    const targetAmount = Math.max(0, Math.floor(Number(op.targetAmount ?? 10) || 0));
    const entry = {
        id: billId,
        recipeId: recipe.id,
        mode,
        targetAmount,
        ...(mode === 'make_count' ? { remainingCount: Math.max(0, Math.floor(Number(op.remainingCount ?? targetAmount) || 0)) } : {}),
        enabled: op.enabled !== false,
        lotId: op.lotId ? String(op.lotId).trim() : null,
        priority: Number.isFinite(Number(op.priority)) ? Number(op.priority) : 0,
    };

    const idx = camp.productionBills.findIndex((b) => b && b.id === billId);
    if (idx >= 0) camp.productionBills[idx] = entry;
    else camp.productionBills.push(entry);
    ensureV2ResourcesOnCamp(camp);
    camp.v2Enabled = true;
    return { ok: true, bill: entry, billsCount: camp.productionBills.length };
}

// Phase 1A：单地块拉闸断电/通电开关（错峰降载与控噪）
export function applyLotPowerToggle(camp, config, op, context = {}) {
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (!lot.building) return { ok: false, reason: 'lot-empty', message: `地块 ${op.lotId} 没有可通断电的建筑` };
    const nextEnabled = typeof op.enabled === 'boolean' ? op.enabled : (lot.powerEnabled === false);
    lot.powerEnabled = nextEnabled;
    camp.v2Enabled = true;
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, powerEnabled: nextEnabled, grid: camp.grid, noise: camp.noise };
}

// 拆除已建成的非核心建筑（退还累计造价 50%，释放驻守工人；已开辟的外环保持解锁，防止 R1 建满后永久锁死 R2）
export function applyBuildDemolish(camp, config, op, context = {}) {
    recomputeCampDerived(camp, config, context);
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (lot.ring === 0) return { ok: false, reason: 'core-protected', message: '核心设施不可拆除' };
    if (!lot.building) return { ok: false, reason: 'lot-empty', message: `地块 ${lot.label || lot.id} 当前没有已建成建筑` };
    if (lot.project && lot.project.status === 'building') {
        return { ok: false, reason: 'lot-building-in-progress', message: '请先取消当前施工/升级项目再拆除' };
    }
    if (op.buildingId && lot.building.buildingId !== op.buildingId) {
        return { ok: false, reason: 'building-mismatch', message: `地块 ${lot.label || lot.id} 建筑不匹配` };
    }

    const bDefs = getBuildingDefsMap(config, context.customRegistry);
    const bDef = bDefs.get(lot.building.buildingId);
    const curLv = Math.max(1, Number(lot.building.level) || 1);
    const totalCost = {};
    for (let i = 0; i < curLv; i += 1) {
        const lvCost = bDef?.levels?.[i]?.cost || {};
        for (const [resId, amt] of Object.entries(lvCost)) {
            totalCost[resId] = (totalCost[resId] || 0) + (Number(amt) || 0);
        }
    }
    const refunded = {};
    for (const [resId, amt] of Object.entries(totalCost)) {
        const back = Math.floor(amt * 0.5);
        if (back > 0) {
            applyResourceChange(camp, config, resId, back);
            refunded[resId] = back;
        }
    }

    // 若该建筑曾解锁外环，外环已清理完毕不再回锁（但拆除围墙本身会正常扣除防御值）
    if (Number.isInteger(camp.unlockedRing) && camp.unlockedRing > (camp.baseUnlockedRing || 1)) {
        camp.baseUnlockedRing = camp.unlockedRing;
    }

    const demolishedId = lot.building.buildingId;
    lot.building = null;
    lot.project = null;
    for (const [survId, post] of Object.entries(camp.assignments || {})) {
        if (post === lot.id || post === `build:${lot.id}`) {
            delete camp.assignments[survId];
        }
    }
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, buildingId: demolishedId, refunded, refundRate: 0.5 };
}

export function applyCampAssign(camp, config, op, context = {}) {
    const { survivorId, post } = op;
    if (isDetained(camp, survivorId)) return { ok: false, reason: 'member-detained' };
    if (activeSquadIds(context.state || context).has(survivorId)) return { ok: false, reason: 'member-away' };
    // 若已存在幸存者状态机表，校验成员状态
    const surv = context.survivors?.byId?.[survivorId];
    if (surv && surv.status !== 'member') {
        return { ok: false, reason: 'survivor-not-member', message: `${survivorId} 当前不是营地成员，不能派工` };
    }
    const isBuildPost = post.startsWith('build:');
    const lotId = isBuildPost ? post.slice(6) : post;
    const lot = camp.lots?.[lotId];
    if (!lot) return { ok: false, reason: 'post-lot-not-found', message: `岗位对应地块不存在：${post}` };

    if (isBuildPost) {
        if (!lot.project || lot.project.status !== 'building') {
            return { ok: false, reason: 'no-active-project', message: `地块 ${lotId} 当前无需施工人员` };
        }
        const currentAssigned = Object.entries(camp.assignments || {})
            .filter(([id, p]) => p === post && id !== survivorId);
        if (currentAssigned.length >= 4) {
            return { ok: false, reason: 'post-capacity-full', message: `施工岗位 ${post} 已满` };
        }
    } else if (lot.building) {
        const bDef = getBuildingDefsMap(config, context.customRegistry).get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const slots = Number(lvDef?.workerSlots) || 0;
        if (slots <= 0) {
            return { ok: false, reason: 'post-no-worker-slots', message: `${bDef?.name || lotId} 无需派驻工人` };
        }
        const currentAssigned = Object.entries(camp.assignments || {})
            .filter(([id, p]) => p === post && id !== survivorId);
        if (currentAssigned.length >= slots) {
            return { ok: false, reason: 'post-capacity-full', message: `${bDef?.name || lotId} 岗位已满（${slots}/${slots}）` };
        }
    } else if (!lot.project) {
        return { ok: false, reason: 'post-inactive', message: `地块 ${lotId} 既无建筑也无在建项目` };
    }

    // 先通过岗位校验再判定抗命，非法指令不写抗命记录。
    if (context.state) {
        const refusal = checkAwayDisobedience(context.state, survivorId, 'assign', context.commandSeed);
        if (refusal.disobeyed) return { ok: false, reason: 'away-disobedience', message: refusal.reason };
    }
    camp.assignments[survivorId] = post;
    recomputeCampDerived(camp, config, context);
    return { ok: true, survivorId, post };
}

export function applyCampUnassign(camp, config, op, context = {}) {
    const { survivorId, post } = op;
    if (!camp.assignments?.[survivorId]) {
        return { ok: false, reason: 'survivor-not-assigned', message: `${survivorId} 当前未分配岗位` };
    }
    if (post && camp.assignments[survivorId] !== post) {
        return { ok: false, reason: 'post-mismatch', message: `${survivorId} 不在岗位 ${post}` };
    }
    delete camp.assignments[survivorId];
    recomputeCampDerived(camp, config, context);
    return { ok: true, survivorId };
}

export function applyCampTrade(camp, config, op, context = {}) {
    const afford = hasEnoughResources(camp.resources, op.give);
    if (!afford.ok) {
        return { ok: false, reason: 'insufficient-resources', missing: afford.missing, message: '交易资源不足' };
    }
    const resDefs = getResourceDefsMap(config);
    for (const resId of [...Object.keys(op.give || {}), ...Object.keys(op.take || {})]) {
        if (!resDefs.has(resId)) {
            return { ok: false, reason: 'unknown-resource', message: `未知资源：${resId}` };
        }
    }
    deductResources(camp, op.give);
    for (const [resId, amt] of Object.entries(op.take || {})) {
        applyResourceChange(camp, config, resId, Number(amt) || 0);
    }
    recomputeCampDerived(camp, config, context);
    return { ok: true, partner: op.partner };
}

// 解析并应用单回合内的全部 [surv:res|资源|±N|原因] 标签，执行每回合每种资源上限截断与负值白名单检查。
export function applyBodyResourceTags(camp, config, tags = []) {
    const defaultCap = Number(config?.rules?.defaultPerTurnResCap) || 20;
    const usedAbsByRes = new Map();
    const applied = [];
    const diagnostics = [];

    for (const tag of Array.isArray(tags) ? tags : []) {
        if (tag && typeof tag === 'object' && tag.kind && tag.kind !== 'res') continue;
        const parts = Array.isArray(tag?.parts)
            ? tag.parts
            : String(tag || '').replace(/^\[surv:res\|/i, '').replace(/\]$/, '').split('|').map((s) => s.trim());
        const resDef = resolveResourceDef(config, parts[0]);
        if (!resDef) {
            diagnostics.push({ code: 'res-tag-unknown-resource', tag: tag?.raw || String(tag), message: `未知资源：${parts[0]}` });
            continue;
        }
        const rawDelta = Number(parts[1]);
        if (!Number.isFinite(rawDelta) || rawDelta === 0) {
            diagnostics.push({ code: 'res-tag-invalid-amount', tag: tag?.raw || String(tag), message: `非法资源变动值：${parts[1]}` });
            continue;
        }
        const cap = Number.isFinite(resDef.maxPerTurnDelta) ? resDef.maxPerTurnDelta : defaultCap;
        const used = usedAbsByRes.get(resDef.id) || 0;
        const remain = Math.max(0, round2(cap - used));
        const sign = rawDelta > 0 ? 1 : -1;
        const reqAbs = Math.abs(rawDelta);

        if (remain <= 0) {
            diagnostics.push({
                code: 'res-tag-turn-cap-reached',
                resource: resDef.id,
                requested: rawDelta,
                applied: 0,
                cap,
                tag: tag?.raw || '',
                message: `资源 ${resDef.name} 本回合标签变动已达上限 ${cap}`,
            });
            continue;
        }

        const grantAbs = Math.min(remain, reqAbs);
        const granted = sign * grantAbs;
        if (grantAbs < reqAbs) {
            diagnostics.push({
                code: 'res-tag-clamped',
                resource: resDef.id,
                requested: rawDelta,
                applied: granted,
                cap,
                tag: tag?.raw || '',
                message: `[surv:res] ${resDef.name} 变动 ${rawDelta} 超过单回合上限 ${cap}，截断为 ${granted}`,
            });
        }
        usedAbsByRes.set(resDef.id, round2(used + grantAbs));
        const result = applyResourceChange(camp, config, resDef.id, granted);
        applied.push({ ...result, note: String(parts[2] || '') });
    }

    return { ok: true, applied, diagnostics };
}

const MORALE_WORD_DELTAS = Object.freeze({
    大涨: 12,
    鼓舞: 8,
    上升: 5,
    微涨: 3,
    微降: -3,
    下降: -6,
    动摇: -8,
    暴跌: -15,
});

// 解析并应用 [surv:morale|±N|原因] 标签（单回合钳制在 [-25, +20]，士气保持 0..100）
export function applyBodyMoraleTags(camp, config, tags = []) {
    const applied = [];
    const diagnostics = [];
    if (!camp) return { ok: true, applied, diagnostics };
    let netUsed = 0;

    for (const tag of Array.isArray(tags) ? tags : []) {
        if (tag && typeof tag === 'object' && tag.kind && tag.kind !== 'morale') continue;
        const parts = Array.isArray(tag?.parts)
            ? tag.parts
            : String(tag || '').replace(/^\[surv:morale\|/i, '').replace(/\]$/, '').split('|').map((s) => s.trim());
        const rawSpec = String(parts[0] || '').trim();
        let rawDelta = Number(rawSpec);
        if (!Number.isFinite(rawDelta)) {
            rawDelta = MORALE_WORD_DELTAS[rawSpec] ?? NaN;
        }
        if (!Number.isFinite(rawDelta) || rawDelta === 0) {
            diagnostics.push({ code: 'morale-tag-invalid', tag: tag?.raw || String(tag), message: `非法士气变动值：${rawSpec}` });
            continue;
        }
        const remainingPos = Math.max(0, 20 - Math.max(0, netUsed));
        const remainingNeg = Math.max(0, 25 - Math.max(0, -netUsed));
        let granted = rawDelta > 0 ? Math.min(rawDelta, remainingPos) : -Math.min(Math.abs(rawDelta), remainingNeg);
        granted = Math.round(granted);
        if (granted === 0) {
            diagnostics.push({ code: 'morale-tag-turn-cap', tag: tag?.raw || '', message: '本回合士气标签变动已达上限' });
            continue;
        }
        const before = Number.isFinite(Number(camp.morale)) ? Number(camp.morale) : 60;
        const after = clamp(Math.round(before + granted), 0, 100);
        camp.morale = after;
        netUsed += granted;
        applied.push({ before, after, delta: after - before, note: String(parts[1] || '') });
    }
    return { ok: true, applied, diagnostics };
}

const INCIDENT_KINDS = Object.freeze({
    rebellion: { kind: 'rebellion', title: '营地叛乱', moraleDelta: -14, threat: 26, hostile: true },
    mutiny: { kind: 'rebellion', title: '营地叛乱', moraleDelta: -14, threat: 26, hostile: true },
    叛乱: { kind: 'rebellion', title: '营地叛乱', moraleDelta: -14, threat: 26, hostile: true },
    哗变: { kind: 'rebellion', title: '营地叛乱', moraleDelta: -14, threat: 26, hostile: true },
    assassination: { kind: 'assassination', title: '暗杀突袭', moraleDelta: -10, threat: 24, hostile: true },
    暗杀: { kind: 'assassination', title: '暗杀突袭', moraleDelta: -10, threat: 24, hostile: true },
    偷袭: { kind: 'assassination', title: '暗杀突袭', moraleDelta: -10, threat: 24, hostile: true },
    sabotage: { kind: 'sabotage', title: '营地破坏', moraleDelta: -8, threat: 18, hostile: false },
    破坏: { kind: 'sabotage', title: '营地破坏', moraleDelta: -8, threat: 18, hostile: false },
    盗窃: { kind: 'sabotage', title: '物资盗窃', moraleDelta: -8, threat: 18, hostile: false },
});

// 解析并应用 [surv:incident|rebellion/assassination/sabotage|主谋名|简述] 危机标签
export function applyBodyIncidentTags(state, config, tags = [], ctx = {}) {
    const applied = [];
    const diagnostics = [];
    if (!state?.camp) return { ok: true, applied, diagnostics };
    if (!Array.isArray(state.camp.incidents)) state.camp.incidents = [];

    for (let i = 0; i < (Array.isArray(tags) ? tags.length : 0); i += 1) {
        const tag = tags[i];
        if (tag && typeof tag === 'object' && tag.kind && tag.kind !== 'incident') continue;
        const parts = Array.isArray(tag?.parts)
            ? tag.parts
            : String(tag || '').replace(/^\[surv:incident\|/i, '').replace(/\]$/, '').split('|').map((s) => s.trim());
        const rawKind = String(parts[0] || '').trim().toLowerCase();
        const spec = INCIDENT_KINDS[rawKind] || INCIDENT_KINDS[String(parts[0] || '').trim()];
        if (!spec) {
            diagnostics.push({ code: 'incident-unknown-kind', tag: tag?.raw || String(tag), message: `未知危机类型：${parts[0]}` });
            continue;
        }
        const actorRaw = String(parts[1] || '不明叛乱者').trim().slice(0, 48);
        const summary = String(parts[2] || `${actorRaw} 引发了${spec.title}`).trim().slice(0, 180);
        const incidentId = `inc_${ctx.ordinal || 1}_${i + 1}_${spec.kind}`;

        // 匹配主谋幸存者并同步怨恨 / 敌对 / 撤岗
        const byId = state.survivors?.byId || {};
        const actorSurv = byId[actorRaw] || Object.values(byId).find((s) => s && (s.name === actorRaw || s.id === actorRaw)) || null;
        // 模型知道幕后设定，但不能借正文标签绕过禁闭或替引擎提前揭底。
        if (actorSurv && (isDetained(state.camp, actorSurv.id) || state.camp.intrigue?.hiddenRoles[actorSurv.id])) {
            diagnostics.push({ code: 'incident-actor-unavailable', message: '该成员当前不能触发剧情危机。' });
            continue;
        }
        if (actorSurv && actorSurv.id !== 'lead' && actorSurv.status !== 'dead') {
            actorSurv.grudge = true;
            actorSurv.grudgeReason = summary;
            if (actorSurv.dims) {
                actorSurv.dims.好感 = clamp((Number(actorSurv.dims.好感) || 0) - (spec.hostile ? 35 : 15), -100, 100);
            }
            if (spec.hostile) {
                const wasMember = actorSurv.status === 'member';
                actorSurv.status = 'hostile';
                if (state.camp.assignments && Object.prototype.hasOwnProperty.call(state.camp.assignments, actorSurv.id)) {
                    delete state.camp.assignments[actorSurv.id];
                }
                if (wasMember) {
                    state.camp.memberCount = Math.max(1, (Number(state.camp.memberCount) || 1) - 1);
                }
            }
        }

        // 士气冲击
        const beforeMorale = Number.isFinite(Number(state.camp.morale)) ? Number(state.camp.morale) : 60;
        state.camp.morale = clamp(beforeMorale + spec.moraleDelta, 0, 100);

        // 暗杀导致主角轻伤记录；破坏损失少量废铁/食物
        if (spec.kind === 'assassination' && byId.lead) {
            if (!Array.isArray(byId.lead.wounds)) byId.lead.wounds = [];
            if (!byId.lead.wounds.some((w) => w.id === incidentId)) {
                byId.lead.wounds.push({ id: incidentId, label: `${actorRaw}暗杀擦伤`, severity: 'light', day: state.clock?.day || 1 });
            }
        } else if (spec.kind === 'sabotage') {
            if (Object.prototype.hasOwnProperty.call(state.camp.resources || {}, 'scrap')) {
                applyResourceChange(state.camp, config, 'scrap', -3);
            }
        }

        const record = {
            id: incidentId,
            kind: spec.kind,
            title: spec.title,
            actorId: actorSurv?.id || null,
            actorName: actorSurv?.name || actorRaw,
            summary,
            threat: spec.threat,
            day: state.clock?.day || 1,
            turnId: ctx.turnId || null,
            status: 'active',
        };
        state.camp.incidents.push(record);
        applied.push(record);
    }

    return { ok: true, applied, diagnostics };
}

export function applyIncidentResolveOp(state, config, op = {}) {
    const list = Array.isArray(state?.camp?.incidents) ? state.camp.incidents : [];
    const target = list.find((inc) => inc.id === op.incidentId);
    if (!target) return { ok: false, reason: 'incident-not-found', message: `未找到危机事件：${op.incidentId}` };
    if (target.status === 'resolved') return { ok: false, reason: 'incident-already-resolved', message: '该危机事件已平息' };
    target.status = 'resolved';
    target.resolution = op.resolution || 'suppressed';
    const actor = state.survivors?.byId?.[target.actorId];
    if (actor && state.camp.intrigue?.hiddenRoles[actor.id] && ['rebellion', 'assassination'].includes(target.kind)) {
        clearMemberIntrigue(state, actor);
        if (actor.status === 'member') {
            actor.status = 'hostile';
            state.camp.memberCount = Math.max(1, (state.camp.memberCount || 1) - 1);
        }
    }
    const moraleBoost = target.resolution === 'combat-victory' ? 8 : 5;
    state.camp.morale = clamp(readMorale(state.camp.morale) + moraleBoost, 0, 100);
    return { ok: true, incident: target, moraleBoost };
}

// 执行一次跨日营地结算（封装 day-settle.js 并自动同步派工释放、袭击节点挂起/逾期自动结算与派生指标重算）
export function settleCampDay(state, config, { sessionId = 'default-session', settledDay = 1, nextDay = settledDay + 1, difficultyId = null, getAbilityScore = null } = {}) {
    if (state?.camp && Array.isArray(state?.orders?.cornerstones)) {
        state.camp.cornerstones = state.orders.cornerstones.slice();
    }
    recomputeCampDerived(state.camp, config, { survivors: state.survivors, orders: state.orders, getAbilityScore, currentDay: settledDay, customRegistry: state.customRegistry });
    const preRaidResources = { ...(state?.camp?.resources || {}) };
    const preRaidMorale = readMorale(state?.camp?.morale);
    const preSettleDurability = {};
    for (const [lId, lObj] of Object.entries(state?.camp?.lots || {})) {
        if (lObj && Number.isFinite(Number(lObj.durability))) {
            preSettleDurability[lId] = Number(lObj.durability);
        }
    }
    // 若上一日存在未亲自迎战也未手动回应的挂起袭击，跨日时自动以当前营地防御值结算
    const overdueRaids = settleOverdueRaidsAuto(state, config, { sessionId, currentDay: nextDay });
    const result = settleDay(state, config, {
        sessionId,
        settledDay,
        nextDay,
        difficultyId,
    });

    // R3 初始营地 7 地形跨日特质兑现（brick_kiln 夜间士气 +2 / fortress_wall 设施磨损 -15% / substation 科技研发 +15%）
    const campTerrainBonuses = result.state?.camp?.initialTerrain?.bonuses || {};
    if (!result.state?.camp?.gameOver) {
        const nightMoraleDelta = Number(campTerrainBonuses.nightMoraleDelta) || 0;
        if (nightMoraleDelta !== 0) {
            const beforeM = readMorale(result.state.camp.morale);
            const afterM = clamp(Math.round(beforeM + nightMoraleDelta), 0, 100);
            result.state.camp.morale = afterM;
            if (result.report?.morale && typeof result.report.morale === 'object') {
                result.report.morale.after = afterM;
                result.report.morale.delta = (Number(result.report.morale.delta) || 0) + (afterM - beforeM);
                if (Array.isArray(result.report.morale.breakdown)) {
                    result.report.morale.breakdown.push({
                        key: 'initial_terrain',
                        label: `地形加成（${result.state.camp.initialTerrain?.name || '据点地形'}）`,
                        delta: afterM - beforeM,
                    });
                }
            }
        }
        const wearRateMult = Number(campTerrainBonuses.wearRateMult);
        if (Number.isFinite(wearRateMult) && wearRateMult > 0 && wearRateMult < 1) {
            const saveRatio = 1 - wearRateMult;
            for (const [lId, lObj] of Object.entries(result.state.camp?.lots || {})) {
                if (!lObj?.building || !Object.prototype.hasOwnProperty.call(preSettleDurability, lId)) continue;
                const beforeD = preSettleDurability[lId];
                const afterD = Number(lObj.durability);
                const worn = beforeD - afterD;
                if (worn >= 2 && afterD > 0) {
                    const saved = Math.max(1, Math.round(worn * saveRatio));
                    lObj.durability = Math.min(beforeD, afterD + saved);
                }
            }
        }
        const techResearchMult = Number(campTerrainBonuses.techResearchMult);
        if (Number.isFinite(techResearchMult) && techResearchMult > 1 && result.state.tech && result.report?.tech) {
            const basePts = Number(result.report.tech.pointsAdded ?? result.report.tech.gainedPoints ?? result.report.tech.researchPower) || 0;
            const bonusPts = basePts > 0 ? Math.max(1, Math.round(basePts * (techResearchMult - 1))) : 2;
            result.state.tech.researchPoints = (Number(result.state.tech.researchPoints) || 0) + bonusPts;
            result.report.tech.terrainBonusPoints = bonusPts;
        }
    }
    // 竣工项目自动将原施工成员转入值守岗位（超槽位者释放为空闲），并同步竣工转岗文案与派生字段
    const bDefsForComplete = getBuildingDefsMap(config, result.state.customRegistry);
    for (const done of result.report.build?.completed || []) {
        const transition = transitionProjectWorkersOnComplete(result.state.camp, done.lotId, config, {
            survivors: result.state.survivors,
            expeditions: result.state.expeditions,
            projectWorkers: done.projectWorkers,
            customRegistry: result.state.customRegistry,
        });
        done.assignedIds = transition.assignedIds;
        done.releasedIds = transition.releasedIds;
        const resolveName = (id) => result.state.survivors?.byId?.[id]?.name || (id === 'lead' ? '营长' : id);
        done.assignedNames = transition.assignedIds.map(resolveName);
        done.releasedNames = transition.releasedIds.map(resolveName);
        if (done.assignedNames.length > 0) {
            const bName = bDefsForComplete.get(done.buildingId)?.name || done.buildingId;
            const releasePart = done.releasedNames.length > 0 ? `，${done.releasedNames.join('、')}已释放为空闲` : '';
            const transitionNote = `【${bName} Lv.${done.level}】已竣工，${done.assignedNames.join('、')}已自动转入值守${releasePart}。`;
            done.transitionNote = transitionNote;
            const legacyLine = `第 ${nextDay} 天：${bName}（Lv.${done.level}）已竣工。`;
            const repIdx = result.report.briefLines.indexOf(legacyLine);
            if (repIdx >= 0) result.report.briefLines[repIdx] = `第 ${nextDay} 天：${transitionNote}`;
            else result.report.briefLines.push(`第 ${nextDay} 天：${transitionNote}`);
            const pendIdx = result.state.pendingBriefLines.indexOf(legacyLine);
            if (pendIdx >= 0) result.state.pendingBriefLines[pendIdx] = `第 ${nextDay} 天：${transitionNote}`;
            else result.state.pendingBriefLines.push(`第 ${nextDay} 天：${transitionNote}`);
            if (Array.isArray(result.state.chronicles)) {
                for (let i = result.state.chronicles.length - 1; i >= 0; i -= 1) {
                    const chr = result.state.chronicles[i];
                    if (chr && chr.day === nextDay && chr.title === `设施竣工：${bName} Lv.${done.level}`) {
                        chr.details = `${bName}正式投入运转，${done.assignedNames.join('、')}已自动转入值守${releasePart}。`;
                        chr.summary = `【第${nextDay}天｜建设】${transitionNote}`;
                        break;
                    }
                }
            }
        } else {
            done.transitionNote = '';
        }
    }
    recomputeCampDerived(result.state.camp, config, { survivors: result.state.survivors, orders: result.state.orders, getAbilityScore, currentDay: nextDay, customRegistry: result.state.customRegistry });
    // 挂起当日到期的时间线袭击节点 + 第二幕无尽袭击波次，供玩家选择「亲自迎战」或「依托防线迎击」
    const newRaids = [
        ...registerTimelineRaids(result.state, config, result.report.timeline?.dueNodes || [], {
            sessionId,
            difficultyId: difficultyId || result.state.startConfig?.difficulty || null,
        }),
        ...registerEndlessAct2Raids(result.state, config, nextDay, {
            sessionId,
            difficultyId: difficultyId || result.state.startConfig?.difficulty || null,
        }),
    ];
    if (overdueRaids.length) {
        result.report.raidsAutoSettled = overdueRaids.map((r) => ({
            id: r.id,
            day: r.day,
            title: r.title,
            outcome: r.outcome,
            outcomeLabel: r.outcomeLabel || (r.outcome === 'repelled' ? '击退来袭' : (r.outcome === 'contested' ? '险守防线' : '防线被破')),
            moraleDelta: Number(r.moraleDelta) || 0,
            resourceDeltas: r.resourceDeltas ? { ...r.resourceDeltas } : {},
            deaths: (Array.isArray(r.deaths) ? r.deaths : []).map((d) => (
                typeof d === 'string'
                    ? { survivorId: d, name: result.state.survivors?.byId?.[d]?.name || d, reason: 'raid' }
                    : d
            )),
            wounds: Array.isArray(r.wounds) ? r.wounds.slice() : [],
            summaryLine: r.summaryLine || '',
        }));
    }
    if (newRaids.length) {
        result.report.raidsTriggered = newRaids.map((r) => ({
            id: r.id,
            day: r.day,
            title: r.title,
            effectiveStrength: r.effectiveStrength,
            combatId: r.combatId,
        }));
    }
    // 把袭击前至跨日结算后的净资源/士气变化统一透传到 report，避免界面层重算
    const finalResources = { ...(result.state.camp?.resources || {}) };
    const netResourceDeltas = {};
    const allResKeys = new Set([...Object.keys(preRaidResources), ...Object.keys(finalResources)]);
    for (const k of allResKeys) {
        const d = Math.round(((Number(finalResources[k]) || 0) - (Number(preRaidResources[k]) || 0)) * 100) / 100;
        if (d !== 0) netResourceDeltas[k] = d;
    }
    result.report.resourcesBefore = preRaidResources;
    result.report.resourcesAfter = finalResources;
    result.report.resourceDeltas = netResourceDeltas;
    result.report.moraleBeforeAll = preRaidMorale;
    result.report.moraleFinal = readMorale(result.state.camp?.morale);
    return result;
}

export function createInitialPrologueState({ prologue = false } = {}) {
    return {
        active: prologue === true,
        rations: 4,
        maxRations: 4,
        hunger: 0,
        turnsWithoutCamp: 0,
        urgentWarning: '',
    };
}

export function getPrologueHungerStatus(state) {
    const established = state?.camp?.established === true;
    const raw = (state?.prologue && typeof state.prologue === 'object')
        ? state.prologue
        : createInitialPrologueState({ prologue: !established && state?.startConfig?.prologue === true });
    const maxRations = Math.max(1, Number(raw.maxRations) || 4);
    const rations = clamp(Math.round(Number(raw.rations ?? maxRations) || 0), 0, maxRations);
    const turnsWithoutCamp = Math.max(0, Math.round(Number(raw.turnsWithoutCamp) || 0));

    if (established) {
        return {
            active: false,
            tier: 'camped',
            label: '已建据点',
            rations,
            maxRations,
            hunger: 0,
            turnsWithoutCamp,
            urgentWarning: '',
            starving: false,
        };
    }

    const hunger = clamp(Math.round(Number(raw.hunger) || 0), 0, 100);
    const starving = rations <= 0 || hunger >= 60;
    const tier = rations <= 0
        ? (hunger >= 75 ? 'critical' : 'starving')
        : (hunger >= 35 ? 'hungry' : 'carrying');
    const label = rations <= 0
        ? (hunger >= 75 ? '极度饥饿' : '断粮挨饿')
        : (hunger >= 35 ? '腹中饥饿' : '行军口粮');
    const urgentWarning = String(raw.urgentWarning || '').trim();

    return {
        active: true,
        tier,
        label,
        rations,
        maxRations,
        hunger,
        turnsWithoutCamp,
        urgentWarning,
        starving,
    };
}

export function advancePrologueHungerTurn(state) {
    if (!state || typeof state !== 'object') return { advanced: false };
    if (!state.prologue || typeof state.prologue !== 'object') {
        state.prologue = createInitialPrologueState({ prologue: state.camp?.established !== true });
    }
    if (state.camp?.established === true) {
        state.prologue.active = false;
        state.prologue.hunger = 0;
        state.prologue.urgentWarning = '';
        return { advanced: false, ...getPrologueHungerStatus(state) };
    }

    state.prologue.active = true;
    state.prologue.maxRations = Math.max(1, Number(state.prologue.maxRations) || 4);
    state.prologue.turnsWithoutCamp = Math.max(0, Number(state.prologue.turnsWithoutCamp) || 0) + 1;

    const currentRations = Math.max(0, Math.round(Number(state.prologue.rations ?? state.prologue.maxRations) || 0));
    const currentHunger = clamp(Math.round(Number(state.prologue.hunger) || 0), 0, 100);
    const hadRations = currentRations > 0;

    if (hadRations) {
        const nextRations = Math.max(0, currentRations - 1);
        const nextHunger = Math.min(100, currentHunger + 12);
        state.prologue.rations = nextRations;
        state.prologue.hunger = nextHunger;
        if (nextRations === 0) {
            state.prologue.urgentWarning = '随身口粮已见底！下个回合起将陷入断粮饥饿，必须尽快找到同伴并选定根据地扎营！';
        } else if (nextRations === 1) {
            state.prologue.urgentWarning = '随身口粮仅剩最后 1 份，务必尽快寻找同伴并确立根据地！';
        } else {
            state.prologue.urgentWarning = '';
        }
    } else {
        const nextHunger = Math.min(100, currentHunger + 28);
        state.prologue.rations = 0;
        state.prologue.hunger = nextHunger;
        const lead = state.survivors?.byId?.lead || null;
        if (lead && lead.status === 'member') {
            adjustSurvivorVitals(lead, { staminaDelta: -10 });
        }
        if (state.camp) {
            state.camp.morale = Math.max(0, readMorale(state.camp.morale) - 6);
        }
        state.prologue.urgentWarning = '随身口粮已耗尽！饥饿感正飞速吞噬体力，必须尽快找到同伴并确立根据地扎营！';
    }

    return { advanced: true, hadRations, ...getPrologueHungerStatus(state) };
}

export function getCampUnlockStatus(state) {
    const started = Boolean(state?.started);
    const isPrologueFlow = state?.startConfig?.prologue === true;
    const allSurvivors = Object.values(state?.survivors?.byId || {});
    const companions = allSurvivors.filter((s) => s && s.id !== 'lead' && s.status === 'member');
    const companionCount = companions.length;
    const hasCompanion = companionCount >= 1;
    const established = state?.camp?.established === true;
    const hasBase = Boolean(state?.camp?.baseFound === true || established);
    // 一旦正式建营（established === true），即使后续同伴战死/离队/过劳身亡或 started 标志丢失，已建成的据点也绝不倒锁回 camp-locked
    const unlocked = Boolean(established);
    return {
        started,
        isPrologueFlow,
        companionCount,
        companions,
        hasCompanion,
        hasBase,
        established,
        unlocked,
    };
}

export function applyCampEstablish(state, config, payload = {}) {
    if (!state?.camp) return { ok: false, reason: 'camp-missing', message: '营地状态尚未初始化' };
    const campName = String(payload.campName || state.camp.name || '灰烬避难所').trim().slice(0, 64) || '灰烬避难所';
    const terrainNote = String(payload.terrainNote || '').trim().slice(0, 180);
    const initialSummary = String(payload.initialSummary || '').trim().slice(0, 240);

    const alreadyEstablished = state.camp.established === true;
    const initialTerrain = (payload.terrain && typeof payload.terrain === 'object' && payload.terrain.terrainId)
        ? structuredClone(payload.terrain)
        : compileInitialCampTerrain(
            {
                terrainId: payload.terrainId || state.camp.terrainId || '',
                campName,
                terrainDesc: terrainNote || state.camp.terrainNote || '',
                summary: initialSummary || state.camp.initialSummary || '',
            },
            { seed: state.startConfig?.seed || campName },
        );

    state.camp.baseFound = true;
    state.camp.name = campName;
    state.camp.initialTerrain = initialTerrain;
    state.camp.terrainId = initialTerrain.terrainId;
    if (terrainNote) state.camp.terrainNote = terrainNote;
    if (initialSummary) state.camp.initialSummary = initialSummary;
    if (Number.isInteger(payload.unlockedRing) && payload.unlockedRing > state.camp.baseUnlockedRing) {
        state.camp.baseUnlockedRing = payload.unlockedRing;
    }

    const unlock = getCampUnlockStatus(state);
    if (!alreadyEstablished && unlock.isPrologueFlow && !unlock.hasCompanion && payload.forceUnlock !== true) {
        if (payload.bonusResources && typeof payload.bonusResources === 'object') {
            state.camp.pendingBonusResources = { ...payload.bonusResources };
        }
        state.camp.established = false;
        return {
            ok: true,
            campName,
            terrainNote,
            initialSummary,
            terrainId: initialTerrain.terrainId,
            initialTerrain,
            granted: {},
            newlyEstablished: false,
            pendingCompanion: true,
            message: '已锁定候选根据地，找到至少 1 名同伴后即正式解锁据点建设',
        };
    }

    if (!state.started) state.started = true;
    state.camp.established = true;
    if (!state.camp.establishedDay) state.camp.establishedDay = state.clock?.day || 1;

    // 建营后清零序章饥饿紧迫态
    if (state.prologue && typeof state.prologue === 'object') {
        state.prologue.active = false;
        state.prologue.hunger = 0;
        state.prologue.urgentWarning = '';
    }

    // 首次建营一次性落地初始地形开局加成（substation +2 kW 供电 / brick_kiln 士气 +2）
    if (!alreadyEstablished) {
        const initPowerKw = Number(initialTerrain.bonuses?.initialPowerKw) || 0;
        if (initPowerKw > 0 && !state.camp._initialTerrainPowerApplied) {
            state.camp.substationBonusKw = (Number(state.camp.substationBonusKw) || 0) + initPowerKw;
            state.camp._initialTerrainPowerApplied = true;
        }
        const initMoraleDelta = Number(initialTerrain.bonuses?.nightMoraleDelta) || 0;
        if (initMoraleDelta !== 0 && !state.camp._initialTerrainMoraleApplied) {
            state.camp.morale = clamp(readMorale(state.camp.morale) + initMoraleDelta, 0, 100);
            state.camp._initialTerrainMoraleApplied = true;
        }
    }

    // 根据剧情初期发现补给按上限落账（仅在首次正式建营时发放，避免重放重复刷资源）
    const granted = {};
    const effectiveBonus = (payload.bonusResources && typeof payload.bonusResources === 'object')
        ? payload.bonusResources
        : (state.camp.pendingBonusResources && typeof state.camp.pendingBonusResources === 'object' ? state.camp.pendingBonusResources : null);
    if (!alreadyEstablished && effectiveBonus) {
        const resDefs = getResourceDefsMap(config);
        for (const [k, v] of Object.entries(effectiveBonus)) {
            const def = resDefs.get(k) || resolveResourceDef(config, k);
            const amt = Number(v);
            if (!def || !Number.isFinite(amt) || amt <= 0) continue;
            const capped = Math.min(12, Math.round(amt));
            applyResourceChange(state.camp, config, def.id, capped);
            granted[def.id] = capped;
        }
    }
    state.camp.pendingBonusResources = null;

    // 确保核心地块火塘处于点燃状态
    const coreLot = Object.values(state.camp.lots || {}).find((l) => l.ring === 0);
    if (coreLot && !coreLot.building) {
        const coreDef = (config?.buildings || []).find((b) => b.ring === 0) || null;
        if (coreDef) coreLot.building = { buildingId: coreDef.id, level: 1 };
    }
    recomputeCampDerived(state.camp, config, { survivors: state.survivors });
    return {
        ok: true,
        campName,
        terrainNote,
        initialSummary,
        terrainId: initialTerrain.terrainId,
        initialTerrain,
        granted,
        newlyEstablished: !alreadyEstablished,
        pendingCompanion: false,
    };
}

export function tryCompletePendingCampEstablishment(state, config) {
    if (!state?.camp || state.camp.established === true || state.camp.baseFound !== true) {
        return { completed: false };
    }
    const unlock = getCampUnlockStatus(state);
    if (!unlock.hasCompanion) return { completed: false };
    const res = applyCampEstablish(state, config, {
        campName: state.camp.name,
        terrainNote: state.camp.terrainNote,
        initialSummary: state.camp.initialSummary,
        terrainId: state.camp.terrainId || undefined,
        terrain: state.camp.initialTerrain || undefined,
        bonusResources: state.camp.pendingBonusResources,
    });
    return { completed: Boolean(res?.ok && res.newlyEstablished), result: res };
}

export function formatCampBrief(state, config, maxLen = 600) {
    const parts = [];
    const day = state?.clock?.day || 1;
    const slotName = state?.clock?.slotName || '清晨';
    const lead = state?.survivors?.byId?.lead || null;
    const leadVitals = lead ? getSurvivorVitalTier(lead) : null;
    const leadTag = lead
        ? `主角「${lead.name}」（${lead.roleTitle || '幸存者'}，体${leadVitals.stamina}/精${leadVitals.energy}${lead.injury ? `/伤${lead.injury}` : ''}）`
        : '';

    const unlock = getCampUnlockStatus(state);
    if (state?.camp && !unlock.unlocked) {
        const hungerStatus = getPrologueHungerStatus(state);
        parts.push(`【序章·独自求生与建营前置】当前时间：第 ${day} 天${slotName}`);
        if (leadTag) parts.push(leadTag);
        parts.push(
            `随身口粮：${hungerStatus.rations}/${hungerStatus.maxRations}份，饥饿度：${hungerStatus.hunger}%（${hungerStatus.label}）${hungerStatus.urgentWarning ? `；紧迫警示：${hungerStatus.urgentWarning}` : ''}`,
        );
        if (!unlock.hasCompanion) {
            parts.push('当前队伍：仅主角 1 人独行（尚无同伴、未建立据点），严禁凭空假设已有同伴或已有现成营地');
        } else {
            const compNames = unlock.companions.map((c) => c.name).join('、');
            parts.push(`当前队伍：主角 + 同伴「${compNames}」（共 ${unlock.companionCount + 1} 人，同伴条件已达成）`);
        }
        if (!unlock.hasBase) {
            parts.push('根据地任务：尚未选定可立足建立避难所的根据地，须尽快寻找同伴并扎营');
        } else {
            parts.push(`根据地任务：已选定候选根据地「${state.camp.name}」（找到同伴后即可正式启用建营）`);
        }
        parts.push('随身系统规则：只有同时找到至少 1 名同伴并完成寻找根据地，才会解锁据点建设。当新同伴正式结伴入队时在正文末尾输出 [surv:companion|姓名|职业身份|外貌简述]（仅初次偶遇未入队用 [surv:meet|姓名|职业身份|外貌简述]）；当选定根据地决定扎营时输出 [surv:camp-establish|据点名|地貌特征|初期补给]');
        const text = parts.join('；');
        return text.length > maxLen ? text.slice(0, maxLen) : text;
    }

    parts.push(`第 ${day} 天${slotName}`);
    if (state?.camp) {
        const intrigue = state.camp.intrigue;
        const deputy = state.survivors?.byId?.[intrigue?.deputyId];
        const proxy = deputy?.status === 'member' ? deputy.name : '未任命';
        parts.push(`秩序 ${readCampOrder(state.camp)}，主角${isProtagonistAway(state) ? '离营' : '在营'}，代理：${proxy}，异常线索 ${intrigue?.clues?.length || 0} 条`);
    }
    if (state?.camp?.name) parts.push(`据点「${state.camp.name}」`);
    if (leadTag) parts.push(leadTag);

    if (state?.camp) {
        const resSummary = (config?.resources || [])
            .map((r) => `${r.name}${state.camp.resources?.[r.id] ?? 0}`)
            .join('、');
        if (resSummary) parts.push(`物资:${resSummary}`);
        const edict = getEdictDef(state.camp.activeEdict);
        const edictText = edict.id !== 'none' ? `,排班:${edict.name}` : '';
        parts.push(`士气${state.camp.morale ?? 60},防御${state.camp.defense ?? 0},床位${state.camp.memberCount ?? 1}/${state.camp.beds ?? 0}${edictText}`);
    }

    // 高优先级局势置前，绝不被外貌文本挤出 600 字截断线！
    const activeThreat = state?.threat?.active;
    if (activeThreat && activeThreat.status !== 'resolved') {
        const tName = activeThreat.intelLevel >= 2 ? activeThreat.title : '未知威胁';
        const cd = Math.max(0, Number(activeThreat.countdownSlots) || 0);
        parts.push(`威胁:${tName}(线索${activeThreat.intelLevel}/${activeThreat.maxIntel},${cd === 0 ? '已抵近' : `余${cd}段`})`);
    }
    const activeRaids = listPendingRaids(state);
    if (activeRaids.length) {
        parts.push(`待应对袭击：${activeRaids.map((r) => `${r.title}(强${r.effectiveStrength})`).join('、')}`);
    }
    const activeIncidents = (state?.camp?.incidents || []).filter((inc) => inc.status === 'active');
    if (activeIncidents.length) {
        parts.push(`营地危机：${activeIncidents.map((inc) => `${inc.title}(${inc.actorName})`).join('、')}`);
    }
    const activeQuests = Object.values(state?.quests?.byId || {}).filter((q) => q && q.status === 'active');
    if (activeQuests.length) {
        parts.push(`调查:${activeQuests.map((q) => q.title).join('、')}`);
    }

    if (state?.camp) {
        const buildingNames = [];
        const bDefs = getBuildingDefsMap(config);
        for (const lot of Object.values(state.camp.lots || {})) {
            if (lot.project) {
                const bn = bDefs.get(lot.project.buildingId)?.name || lot.project.buildingId;
                const workerCnt = (lot.project.workers?.length || 0) + (!lot.building ? (lot.workers?.length || 0) : 0);
                const noWorker = workerCnt === 0 ? ',未派工' : '';
                buildingNames.push(`${bn}(${lot.project.progress}/${lot.project.buildDays}${noWorker})`);
            }
        }
        if (buildingNames.length) parts.push(`在建：${buildingNames.join('、')}`);
    }

    const allSurvs = Object.values(state?.survivors?.byId || {});
    const members = allSurvs
        .filter((s) => s.status === 'member' && s.id !== 'lead')
        .map((s) => {
            const v = getSurvivorVitalTier(s);
            const flags = [];
            if (s.roleTitle) flags.push(s.roleTitle);
            if (v.atRisk) flags.push(`体${v.stamina}/精${v.energy}`);
            if ((Number(s.injury) || 0) > 0 || (s.wounds?.length || 0) > 0) flags.push('负伤');
            return flags.length ? `${s.name}(${flags.join('·')})` : s.name;
        });
    const wilds = allSurvs.filter((s) => s.status === 'wild').map((s) => `${s.name}(好感${s.dims?.好感 ?? 0})`);
    if (members.length) parts.push(`同伴:${members.join('、')}`);
    if (wilds.length) parts.push(`在野:${wilds.join('、')}`);

    // 真实消费 pendingBriefLines（取最新 2 条不重复的高价值事件摘要），再拼日结
    const recentPending = Array.isArray(state?.pendingBriefLines)
        ? state.pendingBriefLines.slice(-2).map((l) => String(l || '').trim()).filter(Boolean)
        : [];
    const dayBrief = formatDaySettleBrief(state?.dayReports?.slice(-1) || [], 140);
    if (recentPending.length) {
        parts.push(`近况:${recentPending.join('；')}`);
    } else if (dayBrief) {
        parts.push(dayBrief);
    }

    // 固定外貌放在紧急状态与近况之后，既保外貌一致性又绝不截断威胁/袭击/危机！
    const lookNotes = [];
    if (lead?.spriteDesc) lookNotes.push(`${lead.name}:${String(lead.spriteDesc).slice(0, 28)}`);
    for (const s of allSurvs.filter((x) => x && x.id !== 'lead' && x.status === 'member' && x.spriteDesc).slice(0, 3)) {
        lookNotes.push(`${s.name}:${String(s.spriteDesc).slice(0, 28)}`);
    }
    if (lookNotes.length) {
        parts.push(`外貌:${lookNotes.join('；')}`);
    }

    const text = parts.join('；');
    return text.length > maxLen ? text.slice(0, maxLen) : text;
}
