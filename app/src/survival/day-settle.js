// 跨日结算模块（设计第 8 节 / 计划第 10 节，纯函数）：
// 严格按固定顺序结算：
//   1. build（工期）
//   2. produce（产出）
//   3. consume（消耗）
//   4. injury（伤病）
//   5. morale（士气）
//   6. timeline（时间线节点）
//   7. random-events（随机事件）
// 确定性种子：sessionId|day（派生各阶段子种子），结果完全由重放得出，不落库。

import { hasCornerstone } from './camp-orders.js';
import { getBuildingSpecialtyBonus } from './specialty-bonuses.js';
import { getBiomeResourceMultiplier, getZoneBiomeRule } from './zone-biome-rules.js';
import { ensureSurvivorVitals, adjustSurvivorVitals } from './survivor-vitals.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { activeSquadIds, computeOrderEfficiencyMult, isDetained, isProtagonistAway, releaseCampDuty, settleCampOrderAndIntrigue } from './camp-intrigue-engine.js';
import {
    computeLotModBonuses,
    ensureV2ResourcesOnCamp,
    getBuildingDefV2,
    getDurabilityStatus,
    getEffectiveBuildingLevelDef,
    hasV2IndustryActive,
    INDUSTRY_RESOURCES_BY_ID,
    processProductionBills,
    settleFacilityWearAndMaintenance,
} from './industry-engine.js';
import {
    evaluateCampNoise,
    evaluatePowerGrid,
    evaluateThermalNetwork,
    getWeatherForDay,
} from './grid-thermal-engine.js';
import { evaluateCustomBuildingDailyEffects } from './blueprint-compiler.js';
import { settleTechDailyProgress } from './tech-zeitgeist-engine.js';
import { settleOutpostsDaily } from './outpost-vehicle-engine.js';
import { settleDiplomacyDaily } from './faction-diplomacy-engine.js';
import {
    awardCraftXp,
    evaluateCampNeedsLadder,
    rollCouncilIssue,
} from './social-mastery-engine.js';
import {
    evaluateEraProgression,
    settleMegaprojectDaily,
} from './megaproject-engine.js';

export const DAY_SETTLE_ORDER = Object.freeze([
    'build',
    'produce',
    'consume',
    'injury',
    'morale',
    'timeline',
    'random-events',
]);

// 确定性 FNV-1a 32-bit 哈希 + Mulberry32 PRNG
export function hashSeed32(text) {
    const str = String(text ?? '');
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

export function createSeededRng(seed) {
    let state = hashSeed32(seed);
    return {
        seed: String(seed),
        next() {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        },
        int(min, max) {
            const lo = Math.ceil(min);
            const hi = Math.floor(max);
            if (hi <= lo) return lo;
            return lo + Math.floor(this.next() * (hi - lo + 1));
        },
        pickWeighted(items, weightFn = (it) => it.weight || 1) {
            const list = Array.isArray(items) ? items : [];
            let total = 0;
            for (const item of list) total += Math.max(0, Number(weightFn(item)) || 0);
            if (total <= 0) return null;
            let roll = this.next() * total;
            for (const item of list) {
                const w = Math.max(0, Number(weightFn(item)) || 0);
                roll -= w;
                if (roll < 0) return item;
            }
            return list[list.length - 1] || null;
        },
    };
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

const cachedDayResDefs = new WeakMap();

function resourceDefsMap(config) {
    if (config && typeof config === 'object' && cachedDayResDefs.has(config)) {
        return cachedDayResDefs.get(config);
    }
    const map = new Map();
    for (const def of Object.values(INDUSTRY_RESOURCES_BY_ID)) map.set(def.id, def);
    for (const def of config?.resources || []) map.set(def.id, def);
    if (config && typeof config === 'object') cachedDayResDefs.set(config, map);
    return map;
}

function buildingDefsMap(config, customRegistry = null) {
    const map = new Map();
    for (const def of config?.buildings || []) map.set(def.id, def);
    // 确保 22 种原生建筑与自定义蓝图在日结中同样可解析
    const proxy = {
        get(id) {
            return map.get(id) ? getBuildingDefV2(id, config, customRegistry) : getBuildingDefV2(id, config, customRegistry);
        },
        has(id) {
            return Boolean(getBuildingDefV2(id, config, customRegistry));
        },
    };
    return proxy;
}

function applyResourceDelta(resources, resDefs, resId, delta) {
    const def = resDefs.get(resId);
    const before = Number(resources[resId]) || 0;
    const rawAfter = before + delta;
    const min = def ? (def.allowNegative ? def.min : Math.max(0, def.min ?? 0)) : 0;
    const max = def && Number.isFinite(def.max) ? def.max : Infinity;
    const after = clamp(Math.round(rawAfter * 100) / 100, min, max);
    const deficit = rawAfter < min ? Math.round((min - rawAfter) * 100) / 100 : 0;
    resources[resId] = after;
    return { resId, before, after, delta: after - before, requested: delta, deficit };
}

function defaultSettleBuild(state, config, orderMult) {
    const completed = [];
    const delayed = [];
    const basePower = Number(config?.rules?.baseBuildPower) || 1;
    const lots = state.camp?.lots || {};

    for (const [lotId, lot] of Object.entries(lots)) {
        const proj = lot?.project;
        if (!proj || proj.status !== 'building') continue;
        const workers = Array.isArray(proj.workers) ? proj.workers.length : Number(proj.workerCount || 0);
        const minWorkers = Number(proj.requiredWorkers ?? 1);
        if (minWorkers > 0 && workers < minWorkers) {
            // 工人不足：工期顺延，已累积进度绝不清零
            proj.delayedDays = (Number(proj.delayedDays) || 0) + 1;
            delayed.push({ lotId, buildingId: proj.buildingId, targetLevel: proj.targetLevel, progress: proj.progress, buildDays: proj.buildDays });
            continue;
        }
        // 正常日结已由 recomputeCampDerived 计入六维和专精；仅缺少派生值时补算。
        let power = proj.buildPower;
        if (!Number.isFinite(power)) {
            power = Math.max(basePower, workers * basePower);
            for (const id of Array.isArray(proj.workers) ? proj.workers : []) {
                power += basePower * (getBuildingSpecialtyBonus(state.survivors?.byId?.[id], null, { isConstruction: true }).mult - 1);
            }
        }
        proj.progress = Math.round(((Number(proj.progress) || 0) + power * orderMult) * 100) / 100;
        if (proj.progress >= (Number(proj.buildDays) || 1)) {
            const projectWorkers = Array.isArray(proj.workers) ? proj.workers.slice() : [];
            lot.building = {
                buildingId: proj.buildingId,
                level: proj.targetLevel,
                ...(proj.targetBranch ? { branch: proj.targetBranch } : {}),
            };
            lot.project = null;
            completed.push({
                lotId,
                buildingId: proj.buildingId,
                level: proj.targetLevel,
                ...(proj.targetBranch ? { branch: proj.targetBranch } : {}),
                projectWorkers,
            });
        }
    }
    return { completed, delayed };
}

export function classifyShortageKind(shortages) {
    const list = Array.isArray(shortages) ? shortages : [];
    const hasFood = list.some((s) => s && s.resource === 'food');
    const hasWater = list.some((s) => s && s.resource === 'water');
    if (hasFood && hasWater) return 'both';
    if (hasWater) return 'water';
    if (hasFood) return 'food';
    return null;
}

function dailyEfficiency(state, lot, bDef, lvDef, fallback) {
    if (Number.isFinite(lot.efficiencyMult)) return lot.efficiencyMult;
    const slots = Number(lvDef?.workerSlots) || 0;
    if (!slots || !Array.isArray(lot.workers)) return fallback;
    const facility = { id: lot.building.buildingId, category: bDef?.category, effects: lvDef.effects };
    let bonus = 0;
    for (const id of lot.workers.slice(0, slots)) {
        bonus += (getBuildingSpecialtyBonus(state.survivors?.byId?.[id], facility).mult - 1) / slots;
    }
    return bonus ? 1 + bonus : fallback;
}


function defaultSettleProduce(state, config, resDefs, bDefs, diff, { gridReport = null, customRegistry = null, isV2Mode = false, orderMult } = {}) {
    const produced = {};
    const resourceMult = Number(diff?.resourceMult) || 1;
    const moralePenalty = Number(state.camp?.workPenalty) || 0;
    const lots = state.camp?.lots || {};

    for (const lot of Object.values(lots)) {
        if (!lot?.building) continue;
        // Phase 2A/2B：原子化自创建筑统一交由 evaluateCustomBuildingDailyEffects 结算，避免与传统产线重复计算
        const customBp = customRegistry?.byId?.[lot.building.buildingId];
        if (customBp && Array.isArray(customBp.atoms)) continue;
        // T23 & Phase 1A：设施完好度跌至 0%（或 v2 模式下 < 15% 故障停机）不再产出
        const durNum = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
        if (durNum <= 0 || (isV2Mode && getDurabilityStatus(durNum).status === 'halted')) continue;
        const lvDef = getEffectiveBuildingLevelDef(lot.building.buildingId, lot.building.level || 1, lot.building.branch || null, config, customRegistry);
        const prod = lvDef?.effects?.produce;
        if (!prod) continue;
        const effMult = dailyEfficiency(state, lot, bDefs.get(lot.building.buildingId), lvDef, 1);
        const modBonus = computeLotModBonuses(lot, customRegistry);
        const gridEntry = gridReport?.lotPowerMap?.[lot.id];
        const powerMult = (isV2Mode && gridEntry) ? gridEntry.powerMult : 1;
        if (powerMult <= 0) continue;

        let mult = Math.max(0, effMult * resourceMult * (1 - moralePenalty) * (1 + modBonus.prodMult) * powerMult);
        if (effMult > 0) {
            const prodKeys = Object.keys(prod);
            const isBasicSurvivalLine = prodKeys.some((k) => k === 'food' || k === 'water' || k === 'wood');
            const floorMult = (isBasicSurvivalLine ? 0.6 : 0.5) * resourceMult * powerMult;
            if (mult < floorMult) mult = floorMult;
        }
        const lotBiome = lot.biome || 'yard';
        for (const [resId, baseAmt] of Object.entries(prod)) {
            const biomeMult = getBiomeResourceMultiplier(lotBiome, resId);
            const gain = Math.round(baseAmt * mult * biomeMult * orderMult * 100) / 100;
            if (gain <= 0) continue;
            const res = applyResourceDelta(state.camp.resources, resDefs, resId, gain);
            produced[resId] = Math.round(((produced[resId] || 0) + res.delta) * 100) / 100;
        }
    }
    // 废土基石「野战配药」：每日有净水产出时顺手提纯 1 份药品
    if (hasCornerstone(state, 'cs_field_distill') && (Number(produced.water) || 0) > 0) {
        const medKey = resDefs.has('medicine') ? 'medicine' : (resDefs.has('meds') ? 'meds' : '');
        if (medKey) {
            const medRes = applyResourceDelta(state.camp.resources, resDefs, medKey, 1);
            if (medRes.delta > 0) {
                produced[medKey] = Math.round(((produced[medKey] || 0) + medRes.delta) * 100) / 100;
            }
        }
    }
    return { produced };
}

function defaultSettleConsume(state, config, resDefs, bDefs, diff, { gridReport = null } = {}) {
    const consumed = {};
    const shortages = [];
    const consumeMult = Number(diff?.consumeMult) || 1;
    const rationMult = hasCornerstone(state, 'cs_ration_discipline') ? 0.85 : 1;
    const memberCount = Number.isInteger(state.camp?.memberCount)
        ? state.camp.memberCount
        : Math.max(1, Object.values(state.survivors?.byId || {}).filter((s) => s?.status === 'member').length || 1);

    // 1. 成员每日消耗
    for (const def of config?.resources || []) {
        const perMember = Number(def.dailyConsumePerMember) || 0;
        if (perMember <= 0) continue;
        const csMult = (def.id === 'food' || def.id === 'water') ? rationMult : 1;
        const need = Math.round(perMember * memberCount * consumeMult * csMult * 100) / 100;
        const res = applyResourceDelta(state.camp.resources, resDefs, def.id, -need);
        consumed[def.id] = Math.round(((consumed[def.id] || 0) + Math.abs(res.delta)) * 100) / 100;
        let remainDeficit = res.deficit;
        // Phase 1A：生粮不足时自动优先食用已烹制的 T2 加工军粮（ration）顶替口粮，避免守着军粮挨饿
        if (def.id === 'food' && remainDeficit > 0 && (Number(state.camp.resources?.ration) || 0) > 0) {
            const rationRes = applyResourceDelta(state.camp.resources, resDefs, 'ration', -remainDeficit);
            const covered = Math.abs(rationRes.delta);
            if (covered > 0) {
                consumed.ration = Math.round(((consumed.ration || 0) + covered) * 100) / 100;
                remainDeficit = Math.max(0, Math.round((remainDeficit - covered) * 100) / 100);
            }
        }
        if (remainDeficit > 0) shortages.push({ resource: def.id, deficit: remainDeficit });
    }

    // 2. 建筑每日维护消耗（空岗停转的需人设施不白扣维护费；高阶用电设施有电时消耗 1 点电力换取 +15% 增效）
    let poweredFacilityCount = 0;
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const slots = Number(lvDef?.workerSlots) || 0;
        const isIdleUnstaffed = slots > 0 && (Number(lot.efficiencyMult) || 0) <= 0;
        if (['workshop', 'watchtower', 'medical', 'clinic'].includes(lot.building.buildingId) && !isIdleUnstaffed) {
            poweredFacilityCount += 1;
        }
        const upkeep = lvDef?.upkeep;
        if (!upkeep || isIdleUnstaffed) continue;
        for (const [resId, amt] of Object.entries(upkeep)) {
            const res = applyResourceDelta(state.camp.resources, resDefs, resId, -amt);
            consumed[resId] = Math.round(((consumed[resId] || 0) + Math.abs(res.delta)) * 100) / 100;
            if (res.deficit > 0) shortages.push({ resource: resId, deficit: res.deficit });
        }
    }
    const gridSelfSufficient = Boolean(gridReport && Number(gridReport.capacityKw) > 0 && Number(gridReport.netKw) >= 0 && !gridReport.overloaded);
    if (!gridSelfSufficient && poweredFacilityCount > 0 && resDefs.has('power') && (Number(state.camp.resources?.power) || 0) >= 1) {
        const pRes = applyResourceDelta(state.camp.resources, resDefs, 'power', -1);
        consumed.power = Math.round(((consumed.power || 0) + Math.abs(pRes.delta)) * 100) / 100;
    }
    return { consumed, shortages, memberCount };
}

// 营地作息排班（activeEdict）对跨日体精结算的单一数据源修正表（供 day-settle 与 UI 即时预览共享，杜绝硬编码分叉）
export const EDICT_VITALS_MODIFIERS = Object.freeze({
    none: Object.freeze({ workingStamina: 0, workingEnergy: 0, idleStamina: 0, idleEnergy: 0 }),
    overtime: Object.freeze({ workingStamina: -12, workingEnergy: -10, idleStamina: 0, idleEnergy: 0 }),
    rest_ration: Object.freeze({ workingStamina: 10, workingEnergy: 10, idleStamina: 14, idleEnergy: 12 }),
});

function defaultSettleVitalsAndBurnout(state, shortages, nextDay, {
    settledDay = nextDay - 1,
    config = null,
    bDefs = null,
    customRegistry = null,
} = {}) {
    const camp = state?.camp;
    const members = Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'member');
    const hasSevereShortage = shortages.some((s) => s.resource === 'food' || s.resource === 'water');
    const hasBed = (Number(camp?.memberCount) || members.length || 1) <= (Number(camp?.beds) || 0);
    const edict = camp?.activeEdict || 'none';
    const edictVitals = EDICT_VITALS_MODIFIERS[edict] || EDICT_VITALS_MODIFIERS.none;
    const activeExpMembers = activeSquadIds(state);
    const exhaustedNames = [];
    const overworkWarnings = [];
    const burnoutWorsened = [];
    const burnoutDeaths = [];
    const autoRested = [];
    const autoReturned = [];

    for (const member of members) {
        ensureSurvivorVitals(member);
        const assignedPost = camp?.assignments?.[member.id] || '';
        const isWorking = Boolean(assignedPost);
        // 玩家已在休养当天手动指派新岗位时，清空自动调休返岗标记，绝不覆盖玩家排班
        if (isWorking && (member.autoRestUntilDay != null || member.autoRestReturnPost)) {
            delete member.autoRestUntilDay;
            delete member.autoRestReturnPost;
        }
        let staminaDelta = 0;
        let energyDelta = 0;

        if (isWorking) {
            staminaDelta -= 10;
            energyDelta -= 8;
            staminaDelta += edictVitals.workingStamina;
            energyDelta += edictVitals.workingEnergy;
            if (!hasBed) {
                staminaDelta -= 8;
                energyDelta -= 10;
            }
            if (hasSevereShortage) {
                staminaDelta -= 14;
                energyDelta -= 12;
            }
        } else {
            if (hasSevereShortage) {
                staminaDelta -= 6;
                energyDelta -= 6;
            } else {
                staminaDelta += hasBed ? 32 : 14;
                energyDelta += hasBed ? 30 : 12;
                staminaDelta += edictVitals.idleStamina;
                energyDelta += edictVitals.idleEnergy;
            }
        }

        adjustSurvivorVitals(member, { staminaDelta, energyDelta });

        // 休养满 1 个完整白天/跨日后（settledDay >= autoRestUntilDay）体精恢复健康且不在活跃远征中：自动返回原岗位（含施工竣工转值守）
        if (
            !isWorking
            && member.status === 'member'
            && member.autoRestUntilDay != null
            && settledDay >= Number(member.autoRestUntilDay)
            && member.stamina >= 28
            && member.energy >= 28
            && (Number(member.injury) || 0) < 70
            && !activeExpMembers.has(member.id)
            && !isDetained(camp, member.id)
        ) {
            const rawReturnPost = String(member.autoRestReturnPost || '').trim();
            let resolvedPost = '';
            let resolvedLot = null;
            let buildingName = '';

            if (rawReturnPost && camp?.lots) {
                if (!camp.assignments || typeof camp.assignments !== 'object') {
                    camp.assignments = {};
                }
                const isBuildPost = rawReturnPost.startsWith('build:');
                const lotId = isBuildPost ? rawReturnPost.slice(6) : rawReturnPost;
                const lot = camp.lots[lotId];

                if (isBuildPost && lot?.project?.status === 'building') {
                    const currentBuilders = Object.entries(camp.assignments)
                        .filter(([id, p]) => p === rawReturnPost && id !== member.id)
                        .length;
                    if (currentBuilders < 4) {
                        resolvedPost = rawReturnPost;
                        resolvedLot = lot;
                        buildingName = bDefs?.get?.(lot.project.buildingId)?.name || lot.label || lotId;
                    }
                } else if (lot?.building) {
                    const bDef = bDefs?.get?.(lot.building.buildingId) || null;
                    const lvDef = getEffectiveBuildingLevelDef(
                        lot.building.buildingId,
                        lot.building.level || 1,
                        lot.building.branch || null,
                        config,
                        customRegistry,
                    ) || bDef?.levels?.[(lot.building.level || 1) - 1] || null;
                    const slots = Math.max(0, Number(lvDef?.workerSlots) || 0);
                    const currentOnLot = Object.entries(camp.assignments)
                        .filter(([id, p]) => p === lotId && id !== member.id)
                        .length;
                    if (slots > 0 && currentOnLot < slots) {
                        resolvedPost = lotId;
                        resolvedLot = lot;
                        buildingName = bDef?.name || lot.label || lotId;
                    }
                }

                if (resolvedPost && resolvedLot) {
                    camp.assignments[member.id] = resolvedPost;
                    if (resolvedPost.startsWith('build:')) {
                        if (resolvedLot.project) {
                            if (!Array.isArray(resolvedLot.project.workers)) resolvedLot.project.workers = [];
                            if (!resolvedLot.project.workers.includes(member.id)) {
                                resolvedLot.project.workers.push(member.id);
                            }
                            if (!(Number(resolvedLot.project.buildPower) > 0)) {
                                resolvedLot.project.buildPower = Number(config?.rules?.baseBuildPower) || 1;
                            }
                        }
                    } else {
                        if (!Array.isArray(resolvedLot.workers)) resolvedLot.workers = [];
                        if (!resolvedLot.workers.includes(member.id)) {
                            resolvedLot.workers.push(member.id);
                        }
                        if (Number(resolvedLot.efficiencyMult) <= 0) {
                            resolvedLot.efficiencyMult = 1;
                        }
                    }
                    const memberName = member.name || member.id;
                    autoReturned.push({
                        id: member.id,
                        name: memberName,
                        post: resolvedPost,
                        buildingName,
                        brief: `【自动返岗】${memberName} 休养完毕，已自动返回「${buildingName}」继续值守`,
                    });
                }
            }

            delete member.autoRestUntilDay;
            delete member.autoRestReturnPost;
        }

        // 自动防过劳休养保护（仅非战时加班排班且无粮水断供时生效）：在岗扣减后体精任一项 ≤15 且仍存活，自动撤岗休养 1 天并当即回补体精 +25/+22
        if (isWorking && edict !== 'overtime' && !hasSevereShortage && member.status === 'member' && (member.stamina <= 15 || member.energy <= 15)) {
            if (camp?.assignments && Object.prototype.hasOwnProperty.call(camp.assignments, member.id)) {
                delete camp.assignments[member.id];
            }
            member.autoRestUntilDay = nextDay;
            member.autoRestReturnPost = assignedPost;
            adjustSurvivorVitals(member, { staminaDelta: 25, energyDelta: 22 });
            member.overworkWarned = false;
            member.exhaustionDays = 0;
            const memberName = member.name || member.id;
            autoRested.push({
                survivorId: member.id,
                name: memberName,
                formerPost: assignedPost,
                stamina: member.stamina,
                energy: member.energy,
                brief: `【自动调休】${memberName} 体精偏低已暂离岗位休养恢复`,
            });
            continue;
        }

        if (member.stamina <= 0 || member.energy <= 0) {
            const priorExhaustionDays = Number(member.exhaustionDays) || 0;
            member.exhaustionDays = priorExhaustionDays + 1;
            let diedFromBurnout = false;
            if (isWorking || member.exhaustionDays >= 2 || hasSevereShortage) {
                const isFirstOverworkWithoutShortage = !hasSevereShortage && !member.overworkWarned && priorExhaustionDays === 0;
                if (isFirstOverworkWithoutShortage) {
                    member.overworkWarned = true;
                    overworkWarnings.push({
                        survivorId: member.id,
                        name: member.name || member.id,
                        stamina: member.stamina,
                        energy: member.energy,
                    });
                } else {
                    member.overworkWarned = true;
                    const added = (member.stamina === 0 && member.energy === 0) ? 12 : 8;
                    member.injury = Math.min(100, (Number(member.injury) || 0) + added);
                    burnoutWorsened.push({ survivorId: member.id, name: member.name || member.id, added, total: member.injury, reason: 'burnout' });
                    if (member.injury >= 100) {
                        diedFromBurnout = true;
                        member.status = 'dead';
                        if (camp?.assignments) delete camp.assignments[member.id];
                        camp.deaths = (Number(camp.deaths) || 0) + 1;
                        camp.memberCount = Math.max(0, (Number(camp.memberCount) || 1) - 1);
                        burnoutDeaths.push({ survivorId: member.id, name: member.name || member.id, reason: 'burnout' });
                        if (member.id === 'lead') {
                            camp.gameOver = {
                                day: nextDay,
                                reason: 'burnout',
                                title: '油尽灯枯 · 避难所陷落',
                                summary: `第 ${nextDay} 天，${member.name || '营长'}因长期过劳透支倒在岗上，避难所群龙无首。`,
                            };
                        }
                        appendChronicleEntry(state, {
                            kind: 'event',
                            day: nextDay,
                            slotName: '清晨',
                            slotIndex: 0,
                            title: `第${nextDay}天·${member.name || member.id}过劳身亡`,
                            overview: `${member.name || member.id}长期体力精力透支未获休整，终至油尽灯枯。`,
                            details: `连续透支导致过劳重伤并发，营地痛失一员。`,
                            impact: `${member.name || member.id}身亡 · 士气大跌`,
                            summary: `【第${nextDay}天｜减员】${member.name || member.id}因体力精力透支过劳身亡。`,
                            participants: [member.name || member.id],
                            tags: ['减员', '过劳'],
                            source: 'survival',
                        });
                    }
                }
            }
            if (!diedFromBurnout) {
                exhaustedNames.push(member.name || member.id);
            }
        } else {
            member.overworkWarned = false;
            member.exhaustionDays = 0;
        }
    }
    return { exhaustedNames, overworkWarnings, burnoutWorsened, burnoutDeaths, autoRested, autoReturned };
}

function defaultSettleInjury(state, config, bDefs, shortages, rng, nextDay = 1) {
    const healed = [];
    const worsened = [];
    const deaths = [];
    let healPower = 0;
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const baseHeal = Number(lvDef?.effects?.heal) || 0;
        if (baseHeal <= 0) continue;
        const biomeRule = getZoneBiomeRule(lot.biome || 'yard');
        const slots = Number(lvDef?.workerSlots) || 0;
        const efficiency = dailyEfficiency(state, lot, bDef, lvDef, Number(lot.efficiencyMult) || 0);
        const eff = slots > 0 ? Math.max(0.3, efficiency) : Math.max(0.5, efficiency || 1);
        healPower += Math.round(baseHeal * eff * (Number(biomeRule.healMult) || 1));
    }

    const members = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'member');
    const shortageKind = classifyShortageKind(shortages);
    const hasSevereShortage = Boolean(shortageKind);
    if (hasSevereShortage) {
        state.camp.consecutiveStarvationDays = (Number(state.camp.consecutiveStarvationDays) || 0) + 1;
    } else {
        state.camp.consecutiveStarvationDays = 0;
    }
    const shortageCopy = shortageKind === 'water'
        ? {
            gameOverTitle: '断水绝源 · 避难所陷落',
            leadCause: '在持续断水中脱水衰竭倒下',
            memberCause: '持续断水，脱水衰竭身亡',
            detailText: '连日断水未能及时补齐净水，造成不可挽回的减员。',
        }
        : (shortageKind === 'food'
            ? {
                gameOverTitle: '断粮绝炊 · 避难所陷落',
                leadCause: '在持续断粮中饥饿衰竭倒下',
                memberCause: '持续断粮，饥饿衰竭身亡',
                detailText: '连日断粮未能及时补齐口粮，造成不可挽回的减员。',
            }
            : {
                gameOverTitle: '断粮绝水 · 避难所陷落',
                leadCause: '在持续断粮缺水中倒下',
                memberCause: '持续断粮缺水，衰竭身亡',
                detailText: '连日断供未能及时补齐口粮净水，造成不可挽回的减员。',
            });

    for (const member of members) {
        const wound = Number(member.injury || 0);
        const woundList = Array.isArray(member.wounds) ? member.wounds : [];
        if ((wound > 0 || woundList.length > 0) && healPower > 0 && !hasSevereShortage) {
            let recover = 0;
            if (wound > 0) {
                recover = Math.min(wound, Math.max(1, Math.round(healPower / 10)));
                member.injury = Math.max(0, wound - recover);
            }
            let curedWound = null;
            if (woundList.length > 0 && healPower >= 10) {
                curedWound = woundList.shift();
            }
            healed.push({
                survivorId: member.id,
                name: member.name || member.id,
                recovered: recover,
                remaining: member.injury || 0,
                ...(curedWound ? { curedWound: typeof curedWound === 'string' ? curedWound : (curedWound.label || '战伤') } : {}),
            });
        } else if (hasSevereShortage && (rng.next() < 0.45 || (Number(state.camp.consecutiveStarvationDays) || 0) >= 2)) {
            const added = (Number(state.camp.consecutiveStarvationDays) || 0) >= 3 ? 20 : 12;
            member.injury = Math.min(100, wound + added);
            worsened.push({
                survivorId: member.id,
                name: member.name || member.id,
                added,
                total: member.injury,
                reason: 'shortage',
                ...(shortageKind ? { shortageKind } : {}),
            });
            if (member.injury >= 100) {
                member.status = 'dead';
                if (state.camp?.assignments) delete state.camp.assignments[member.id];
                state.camp.deaths = (Number(state.camp.deaths) || 0) + 1;
                state.camp.memberCount = Math.max(0, (Number(state.camp.memberCount) || 1) - 1);
                deaths.push({
                    survivorId: member.id,
                    name: member.name || member.id,
                    reason: 'shortage',
                    ...(shortageKind ? { shortageKind } : {}),
                });
                if (member.id === 'lead') {
                    state.camp.gameOver = {
                        day: nextDay,
                        reason: 'shortage',
                        ...(shortageKind ? { shortageKind } : {}),
                        title: shortageCopy.gameOverTitle,
                        summary: `第 ${nextDay} 天，${member.name || '营长'}${shortageCopy.leadCause}，避难所彻底解体。`,
                    };
                }
                appendChronicleEntry(state, {
                    kind: 'event',
                    day: nextDay,
                    slotName: '清晨',
                    slotIndex: 0,
                    title: `第${nextDay}天·${member.name || member.id}断供身亡`,
                    overview: `${member.name || member.id}${shortageCopy.memberCause}。`,
                    details: shortageCopy.detailText,
                    impact: `${member.name || member.id}身亡 · 士气重创`,
                    summary: `【第${nextDay}天｜减员】${member.name || member.id}因${shortageCopy.memberCause}。`,
                    participants: [member.name || member.id],
                    tags: ['减员', '断供'],
                    source: 'survival',
                });
            }
        }
    }

    if (members.length === 0 && (Number(state.camp.consecutiveStarvationDays) || 0) >= 4 && (Number(state.camp.memberCount) || 0) > 0) {
        if (rng.next() < 0.3) {
            state.camp.deaths = (Number(state.camp.deaths) || 0) + 1;
            state.camp.memberCount = Math.max(0, (Number(state.camp.memberCount) || 1) - 1);
            deaths.push({ survivorId: 'camp_member', name: '营地成员', reason: 'starvation' });
        }
    }

    return { healPower, healed, worsened, deaths };
}

function resolveInstalledModsForCustomBuilding(lot, customRegistry) {
    const modIds = Array.isArray(lot?.mods) ? lot.mods : [];
    const out = [];
    for (const modId of modIds) {
        const bpMod = customRegistry?.byId?.[modId];
        if (bpMod && Array.isArray(bpMod.atoms)) {
            out.push(bpMod);
            continue;
        }
        const rawMod = customRegistry?.mods?.[modId];
        if (rawMod && Array.isArray(rawMod.atoms)) {
            out.push(rawMod);
            continue;
        }
        // 原生设施插件若装在自定义建筑上，将其噪声/士气效果折算为兼容原子参与日结评估
        const modBonus = computeLotModBonuses({ mods: [modId] }, customRegistry);
        const syntheticAtoms = [];
        if (modBonus.noiseFlat) syntheticAtoms.push({ id: 'noise_delta', amount: modBonus.noiseFlat });
        if (modBonus.morale) syntheticAtoms.push({ id: 'morale_daily', amount: modBonus.morale });
        if (modBonus.powerDrawKw) syntheticAtoms.push({ id: 'power_draw', amount: modBonus.powerDrawKw });
        if (modBonus.powerGenKw) syntheticAtoms.push({ id: 'power_gen', amount: modBonus.powerGenKw });
        if (syntheticAtoms.length) {
            out.push({ id: modId, atoms: syntheticAtoms });
        }
    }
    return out;
}

function settleCustomBuildingsDaily(state, config, resDefs, { gridReport = null, customRegistry = null, isV2Mode = false, produceTarget = null, orderMult } = {}) {
    const items = [];
    let totalMorale = 0;
    let totalNoise = 0;
    let totalStamina = 0;
    let totalEnergy = 0;
    const lots = state.camp?.lots || {};
    if (!customRegistry?.byId) {
        return { items, morale: 0, noise: 0, stamina: 0, energy: 0 };
    }

    for (const lot of Object.values(lots)) {
        if (!lot?.building) continue;
        const bp = customRegistry.byId[lot.building.buildingId];
        if (!bp || !Array.isArray(bp.atoms)) continue;
        const durNum = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
        if (durNum <= 0 || (isV2Mode && getDurabilityStatus(durNum).status === 'halted')) continue;

        const gridEntry = gridReport?.lotPowerMap?.[lot.id] || null;
        const needsPower = (Number(bp.powerDrawKw) || 0) > 0;
        const powered = lot.powerEnabled !== false && (!needsPower || !gridEntry || gridEntry.powered !== false);
        const workersEff = Number(bp.workSlots) > 0
            ? (Number.isFinite(lot.efficiencyMult) ? lot.efficiencyMult : 1)
            : 1;
        const installedMods = resolveInstalledModsForCustomBuilding(lot, customRegistry);
        const fx = evaluateCustomBuildingDailyEffects(bp, { powered, workersEff: workersEff * orderMult, installedMods });

        for (const [resId, amt] of Object.entries(fx.resources || {})) {
            if (!Number.isFinite(Number(amt)) || Number(amt) === 0) continue;
            const res = applyResourceDelta(state.camp.resources, resDefs, resId, Number(amt));
            if (produceTarget && res.delta > 0) {
                produceTarget[resId] = Math.round(((produceTarget[resId] || 0) + res.delta) * 100) / 100;
            }
        }
        for (const [resId, amt] of Object.entries(fx.upkeep || {})) {
            if (!Number.isFinite(Number(amt)) || Number(amt) <= 0) continue;
            applyResourceDelta(state.camp.resources, resDefs, resId, -Number(amt));
        }

        const moraleGain = Math.round(Number(fx.morale) || 0);
        const staminaGain = Math.round(Number(fx.stamina) || 0);
        const energyGain = Math.round(Number(fx.energy) || 0);
        const noiseOut = Math.max(0, Math.round(Number(fx.noise) || 0));

        totalMorale += moraleGain;
        totalStamina += staminaGain;
        totalEnergy += energyGain;
        totalNoise += noiseOut;

        items.push({
            lotId: lot.id,
            blueprintId: bp.id,
            name: bp.name || bp.id,
            powered: fx.powered,
            powerScale: fx.powerScale,
            workersEff: fx.workersEff,
            installedModIds: Array.isArray(lot.mods) ? lot.mods.slice() : [],
            resources: fx.resources,
            upkeep: fx.upkeep,
            morale: moraleGain,
            stamina: staminaGain,
            energy: energyGain,
            noise: noiseOut,
        });
    }

    if (totalStamina > 0 || totalEnergy > 0) {
        for (const surv of Object.values(state.survivors?.byId || {})) {
            if (!surv || surv.status !== 'member') continue;
            adjustSurvivorVitals(surv, { staminaDelta: totalStamina, energyDelta: totalEnergy });
        }
    }

    return {
        items,
        morale: totalMorale,
        noise: totalNoise,
        stamina: totalStamina,
        energy: totalEnergy,
    };
}

function defaultSettleMorale(state, config, bDefs, diff, shortages, injuryReport, rng, { customDaily = null, customRegistry = null } = {}) {
    if (state.camp?.gameOver) {
        const before = Number.isFinite(state.camp?.morale) ? state.camp.morale : 0;
        state.camp.morale = 0;
        state.camp.workPenalty = 0.5;
        return { before, after: 0, delta: -before, workPenalty: 0.5, triggeredEvents: [] };
    }
    const hasIronWill = hasCornerstone(state, 'cs_iron_will');
    const rawEdictDelta = Number(state.camp?.edictMoraleDelta) || 0;
    const effectiveEdictDelta = (hasIronWill && rawEdictDelta < 0) ? Math.ceil(rawEdictDelta / 2) : rawEdictDelta;
    const diffShift = Number(diff?.moraleShift) || 0;
    let buildingMorale = 0;
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot?.building) continue;
        const biomeRule = getZoneBiomeRule(lot.biome || 'yard');
        const customBp = customRegistry?.byId?.[lot.building.buildingId];
        if (customBp && Array.isArray(customBp.atoms)) {
            buildingMorale += (lot.ring > 0 ? (Number(biomeRule.moraleBonusPerBuilding) || 0) : 0);
            continue;
        }
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        buildingMorale += (Number(lvDef?.effects?.morale) || 0) + (lot.ring > 0 ? (Number(biomeRule.moraleBonusPerBuilding) || 0) : 0);
    }
    const customMorale = Math.round(Number(customDaily?.morale) || 0);
    const shortagePen = shortages.length > 0 ? -(shortages.length * 8) : 0;
    const exhaustCount = injuryReport?.exhaustedNames?.length || 0;
    const exhaustPen = exhaustCount > 0 ? -Math.min(12, exhaustCount * 3) : 0;
    const worsenedCount = injuryReport?.worsened?.length || 0;
    const worsenedMemberCount = new Set((injuryReport?.worsened || []).map((w) => w.survivorId)).size;
    const worsenedPen = worsenedCount > 0 ? -(worsenedCount * 4) : 0;
    const deathsCount = injuryReport?.deaths?.length || 0;
    const deathsPen = deathsCount > 0 ? -(deathsCount * 14) : 0;

    const breakdown = [];
    if (diffShift) breakdown.push({ key: 'difficulty', label: '难度修正', delta: diffShift });
    if (effectiveEdictDelta) breakdown.push({ key: 'edict', label: '作息排班影响', delta: effectiveEdictDelta });
    if (buildingMorale) breakdown.push({ key: 'buildings', label: '设施与环境', delta: buildingMorale });
    if (customMorale) breakdown.push({ key: 'custom_buildings', label: '自创设施效果', delta: customMorale });
    if (shortagePen) breakdown.push({ key: 'shortages', label: `物资断供（缺 ${shortages.length} 项）`, delta: shortagePen });
    if (exhaustPen) breakdown.push({ key: 'exhaustion', label: `体精透支（${exhaustCount} 人）`, delta: exhaustPen });
    if (worsenedPen) breakdown.push({ key: 'worsened', label: `伤势恶化（${worsenedMemberCount} 人 / ${worsenedCount} 次）`, delta: worsenedPen });
    if (deathsPen) breakdown.push({ key: 'deaths', label: `成员阵亡（${deathsCount} 人）`, delta: deathsPen });

    const delta = diffShift + effectiveEdictDelta + buildingMorale + customMorale + shortagePen + exhaustPen + worsenedPen + deathsPen;

    const minMorale = hasIronWill ? 45 : 0;
    const before = Number.isFinite(state.camp?.morale) ? state.camp.morale : 60;
    let after = clamp(Math.round(before + delta), minMorale, 100);
    state.camp.morale = after;

    const triggeredEvents = [];
    let maxWorkPenalty = 0;
    const rawThresholds = Array.isArray(config?.rules?.moraleThresholds) ? config.rules.moraleThresholds : [];
    const thresholds = rawThresholds.slice().sort((a, b) => Number(a.below) - Number(b.below));
    for (const th of thresholds) {
        if (after < th.below) {
            // 低于阈值时由程序确定性触发（升序扫描命中最低/最严重一档）
            const roll = rng.next();
            if (th.moralePenalty > 0) {
                after = clamp(after - th.moralePenalty, minMorale, 100);
                state.camp.morale = after;
                breakdown.push({ key: 'threshold', label: `${th.title || '低士气惩罚'}`, delta: -th.moralePenalty });
            }
            maxWorkPenalty = Math.max(maxWorkPenalty, Number(th.workPenalty) || 0);
            triggeredEvents.push({
                id: th.id,
                below: th.below,
                title: th.title,
                kind: th.kind,
                brief: th.brief,
                roll,
            });
            break;
        }
    }
    state.camp.workPenalty = maxWorkPenalty;
    return { before, after, delta: after - before, workPenalty: maxWorkPenalty, triggeredEvents, breakdown };
}

function settleTimelineNodes(state, config, nextDay, resDefs) {
    if (!state.timelineTriggered) state.timelineTriggered = [];
    const already = new Set(state.timelineTriggered);
    const dueNodes = [];

    for (const node of config?.timeline || []) {
        if (node.day <= nextDay && !already.has(node.id)) {
            already.add(node.id);
            state.timelineTriggered.push(node.id);
            if (node.effects?.resources) {
                for (const [resId, amt] of Object.entries(node.effects.resources)) {
                    applyResourceDelta(state.camp.resources, resDefs, resId, amt);
                }
            }
            if (Number.isInteger(node.effects?.morale) && node.effects.morale !== 0) {
                state.camp.morale = clamp(readMorale(state.camp.morale) + node.effects.morale, 0, 100);
            }
            const isCaravanNode = node.id === 'tl_caravan'
                || (node.kind === 'opportunity' && /(?:行商|商队)/.test(String(node.title || '')));
            if (isCaravanNode) {
                if (state.camp?.resources && Object.prototype.hasOwnProperty.call(state.camp.resources, 'scrip')) {
                    applyResourceDelta(state.camp.resources, resDefs, 'scrip', 8);
                }
                if (!state.diplomacy || typeof state.diplomacy !== 'object') {
                    state.diplomacy = { activeCaravans: [] };
                }
                if (!Array.isArray(state.diplomacy.activeCaravans)) {
                    state.diplomacy.activeCaravans = [];
                }
                if (!state.diplomacy.activeCaravans.some((c) => c && c.id === `caravan_tl_d${nextDay}`)) {
                    state.diplomacy.activeCaravans.push({
                        id: `caravan_tl_d${nextDay}`,
                        settlementId: 'rust_caravan',
                        settlementName: '铁锈驿站（荒原行商）',
                        arrivedDay: nextDay,
                        leavesDay: nextDay + 2,
                    });
                }
            }
            if (node.kind !== 'raid') {
                appendChronicleEntry(state, {
                    id: `chr_tl_${node.id}_d${nextDay}`,
                    kind: 'event',
                    day: nextDay,
                    slotName: '清晨',
                    slotIndex: 0,
                    title: `第${nextDay}天·${node.title}`,
                    overview: node.brief || `第 ${nextDay} 天节点「${node.title}」已触发。`,
                    details: isCaravanNode
                        ? `${node.brief || ''} 武装行商车队已停靠营地外围（驻留 2 天），可在「战略 → 聚落外交」即时交易补给，并获赠 8 张废土信用券。`.trim()
                        : (node.brief || ''),
                    impact: isCaravanNode ? '行商车队驻留 2 天 · 信用券 +8' : (node.kind === 'weather' ? '极端气候冲击' : '里程碑节点'),
                    summary: `【第${nextDay}天｜节点】${node.title}：${node.brief || ''}`,
                    location: state.camp?.name || '据点',
                    outcome: 'milestone',
                    tags: ['时间线节点', isCaravanNode ? '荒原行商' : (node.kind === 'weather' ? '极端气候' : '事件')],
                    source: 'timeline',
                });
            }
            dueNodes.push({
                id: node.id,
                day: node.day,
                title: node.title,
                kind: node.kind,
                brief: node.brief,
                raidStrength: node.raidStrength ?? null,
            });
        }
    }
    return { dueNodes };
}

function settleRandomEvents(state, config, resDefs, rng) {
    const pool = Array.isArray(config?.rules?.randomEvents) ? config.rules.randomEvents : [];
    const chance = Number.isFinite(config?.rules?.randomEventChance) ? config.rules.randomEventChance : 0.35;
    if (!pool.length || chance <= 0) return { triggered: null, roll: 1 };
    const roll = rng.next();
    if (roll >= chance) return { triggered: null, roll };

    const picked = rng.pickWeighted(pool, (ev) => ev.weight);
    if (!picked) return { triggered: null, roll };

    const appliedResources = {};
    if (picked.effects?.resources) {
        for (const [resId, amt] of Object.entries(picked.effects.resources)) {
            const r = applyResourceDelta(state.camp.resources, resDefs, resId, amt);
            appliedResources[resId] = r.delta;
        }
    }
    if (Number.isInteger(picked.effects?.morale) && picked.effects.morale !== 0) {
        state.camp.morale = clamp(readMorale(state.camp.morale) + picked.effects.morale, 0, 100);
    }
    return {
        roll,
        triggered: {
            id: picked.id,
            title: picked.title,
            kind: picked.kind,
            brief: picked.brief,
            appliedResources,
            morale: picked.effects?.morale || 0,
        },
    };
}

export function settleDay(inputState, config, {
    sessionId = 'default-session',
    settledDay = 1,
    nextDay = settledDay + 1,
    difficultyId = null,
    callbacks = {},
    enableV2Systems = null,
} = {}) {
    const state = structuredClone(inputState || {});
    if (!state.camp) state.camp = { lots: {}, resources: {}, morale: 60 };
    if (!state.camp.resources) state.camp.resources = {};
    if (!state.camp.lots) state.camp.lots = {};
    // settleDay 也可独立处理快照；对旧岗位缓存执行同一撤岗规则，成员身份和日耗不变。
    for (const id of state.camp.intrigue?.detainedIds || []) {
        const detained = state.survivors?.byId?.[id];
        if (detained) releaseCampDuty(state, detained);
    }
    const isV2Mode = enableV2Systems === true || (enableV2Systems !== false && hasV2IndustryActive(state, config));
    if (isV2Mode) ensureV2ResourcesOnCamp(state.camp);
    const customRegistry = state.customRegistry || null;
    const resourcesBefore = { ...state.camp.resources };

    const resDefs = resourceDefsMap(config);
    const bDefs = buildingDefsMap(config, customRegistry);
    const diffKey = difficultyId || state.startConfig?.difficulty || Object.keys(config?.difficulty || {})[0];
    const diff = config?.difficulty?.[diffKey] || {};

    const daySeed = `${sessionId}|${settledDay}`;
    const orderMult = computeOrderEfficiencyMult(state.camp, isProtagonistAway(state));
    const stagesExecuted = [];
    const briefLines = [];
    const weather = getWeatherForDay(settledDay, config);

    // Phase 1A-1：实时电网评估（计算可用千瓦、负载、电池充放与发电燃料消耗）
    const gridReport = evaluatePowerGrid(state.camp, config, customRegistry, {
        day: settledDay,
        weather,
        enforceFuel: isV2Mode,
        adjacencyByLot: state.camp?.adjacency?.byLot || {},
    });
    if (isV2Mode && gridReport.fuelRequired > 0) {
        applyResourceDelta(state.camp.resources, resDefs, 'fuel', -gridReport.fuelRequired);
    }
    state.camp.grid = {
        capacityKw: gridReport.capacityKw,
        loadKw: gridReport.loadKw,
        netKw: gridReport.netKw,
        batteryCap: gridReport.batteryCap,
        batteryStored: gridReport.batteryStored,
        ratio: gridReport.ratio,
        overloaded: gridReport.overloaded,
        fuelRequired: gridReport.fuelRequired,
    };
    if (isV2Mode && gridReport.overloaded) {
        briefLines.push(`第 ${nextDay} 天：【电网过载】负载 ${gridReport.loadKw}kW 超出供电 ${gridReport.capacityKw}kW，部分用电设施降效运行。`);
    }

    // 1. 工期
    stagesExecuted.push('build');
    const build = typeof callbacks.build === 'function'
        ? callbacks.build(state, config, { seed: `${daySeed}|build`, settledDay, nextDay })
        : defaultSettleBuild(state, config, orderMult);
    for (const c of build?.completed || []) {
        const bName = bDefs.get(c.buildingId)?.name || c.buildingId;
        briefLines.push(`第 ${nextDay} 天：${bName}（Lv.${c.level}）已竣工。`);
    }

    // 2. 产出 + Phase 1A-2 自动化生产工单加工
    stagesExecuted.push('produce');
    const produce = typeof callbacks.produce === 'function'
        ? callbacks.produce(state, config, { seed: `${daySeed}|produce`, settledDay, nextDay, diff, gridReport })
        : defaultSettleProduce(state, config, resDefs, bDefs, diff, { gridReport, customRegistry, isV2Mode, orderMult });
    const customDaily = settleCustomBuildingsDaily(state, config, resDefs, {
        orderMult,
        gridReport,
        customRegistry,
        isV2Mode,
        produceTarget: produce?.produced || null,
    });
    const billsReport = processProductionBills(state.camp, state.camp.productionBills, {
        state,
        powerScale: gridReport.ratio,
        workerEfficiency: Math.max(0.5, 1 - (Number(state.camp?.workPenalty) || 0)),
        customRegistry,
    });

    // Phase 1A-3：设施耐久损耗与自动保养维护（仅在 v2 工业模式激活时产生磨损与自动维护扣料，保持 v1 老测试 0 回归）
    const currentEra = Number(state.tech?.era ?? state.era ?? 1) || 1;
    const wearReport = settleFacilityWearAndMaintenance(state.camp, config, {
        weather,
        gridReport,
        customRegistry,
        autoMaintain: isV2Mode,
        applyChanges: isV2Mode,
        era: currentEra,
    });

    // Phase 1A-4：4 季热网气候与营地噪音结算
    const thermalReport = evaluateThermalNetwork(state.camp, settledDay, config, customRegistry, {
        weather,
        gridRatio: gridReport.ratio,
        adjacencyByLot: state.camp?.adjacency?.byLot || {},
    });
    if (isV2Mode && thermalReport.heatingFuelNeeded > 0) {
        const fuelHave = Number(state.camp.resources?.fuel) || 0;
        if (fuelHave >= thermalReport.heatingFuelNeeded) {
            applyResourceDelta(state.camp.resources, resDefs, 'fuel', -thermalReport.heatingFuelNeeded);
        } else {
            const rem = Math.max(0, thermalReport.heatingFuelNeeded - fuelHave);
            if (fuelHave > 0) applyResourceDelta(state.camp.resources, resDefs, 'fuel', -fuelHave);
            // 燃料不足时以木材 1.5:1 应急助燃，单日封顶 6 木避免寒潮一夜烧光建墙木材
            const woodNeed = Math.min(6, Math.ceil(rem * 1.5));
            if ((Number(state.camp.resources?.wood) || 0) >= woodNeed) {
                applyResourceDelta(state.camp.resources, resDefs, 'wood', -woodNeed);
            }
        }
    }
    state.camp.thermal = {
        weatherId: weather.id,
        weatherName: weather.name,
        ambientTemp: weather.ambientTemp,
        overallCoverage: thermalReport.overallCoverage,
        frostbiteRisk: thermalReport.frostbiteRisk,
        heatingFuelNeeded: thermalReport.heatingFuelNeeded,
    };

    const noiseReport = evaluateCampNoise(state.camp, config, customRegistry);
    state.camp.noise = {
        noiseLevel: noiseReport.noiseLevel,
        tier: noiseReport.tier,
        label: noiseReport.label,
        raidPressureBonus: noiseReport.raidPressureBonus,
        threatCountdownAccel: noiseReport.threatCountdownAccel,
    };
    state.camp.noiseRaidPressure = noiseReport.raidPressureBonus;
    if (isV2Mode && thermalReport.frostbiteRisk >= 0.35) {
        briefLines.push(`第 ${nextDay} 天：【极寒预警】营地供暖覆盖率仅 ${Math.round(thermalReport.overallCoverage * 100)}%，存在严寒冻伤风险。`);
    }

    // 3. 消耗
    stagesExecuted.push('consume');
    const consume = typeof callbacks.consume === 'function'
        ? callbacks.consume(state, config, { seed: `${daySeed}|consume`, settledDay, nextDay, diff, gridReport })
        : defaultSettleConsume(state, config, resDefs, bDefs, diff, { gridReport });
    if ((consume?.shortages?.length || 0) > 0) {
        const names = consume.shortages.map((s) => resDefs.get(s.resource)?.name || s.resource).join('、');
        briefLines.push(`第 ${nextDay} 天：营地出现${names}短缺。`);
    }

    // 4. 体力精力透支 & 伤病
    stagesExecuted.push('injury');
    const vitals = defaultSettleVitalsAndBurnout(state, consume?.shortages || [], nextDay, {
        settledDay,
        config,
        bDefs,
        customRegistry,
    });
    const injuryRng = createSeededRng(`${daySeed}|injury`);
    const injury = typeof callbacks.injury === 'function'
        ? callbacks.injury(state, config, { rng: injuryRng, shortages: consume?.shortages || [], settledDay, nextDay })
        : defaultSettleInjury(state, config, bDefs, consume?.shortages || [], injuryRng, nextDay);
    if (vitals.burnoutWorsened.length) {
        injury.worsened = [...(injury.worsened || []), ...vitals.burnoutWorsened];
    }
    if (vitals.burnoutDeaths.length) {
        injury.deaths = [...(injury.deaths || []), ...vitals.burnoutDeaths];
    }
    // T26：当日已身亡成员（无论是过劳还是断供）从体精透支名单剔除，不再提示「亟需休整」
    const deadTodayNames = new Set(
        (injury.deaths || []).flatMap((d) => [d?.name, d?.survivorId].filter(Boolean)),
    );
    for (const surv of Object.values(state.survivors?.byId || {})) {
        if (surv && surv.status === 'dead') {
            if (surv.name) deadTodayNames.add(surv.name);
            if (surv.id) deadTodayNames.add(surv.id);
        }
    }
    injury.exhaustedNames = (vitals.exhaustedNames || []).filter((n) => !deadTodayNames.has(n));
    injury.overworkWarnings = (vitals.overworkWarnings || []).filter((w) => !deadTodayNames.has(w.name) && !deadTodayNames.has(w.survivorId));
    injury.autoRested = (vitals.autoRested || []).filter((r) => !deadTodayNames.has(r.name) && !deadTodayNames.has(r.survivorId));
    injury.autoReturned = (vitals.autoReturned || []).filter((r) => !deadTodayNames.has(r.name) && !deadTodayNames.has(r.id));
    for (const rested of injury.autoRested) {
        briefLines.push(`第 ${nextDay} 天：${rested.brief}`);
    }
    for (const returned of injury.autoReturned) {
        briefLines.push(`第 ${nextDay} 天：${returned.brief}`);
    }
    if (injury.overworkWarnings.length > 0) {
        const warnNames = injury.overworkWarnings.map((w) => w.name).join('、');
        briefLines.push(`第 ${nextDay} 天：【过劳预警】${warnNames}首次体精透支归零，今日暂不叠伤；请及时撤岗或休整，次日持续透支将产生过劳伤。`);
    }
    if (injury.exhaustedNames.length > 0) {
        briefLines.push(`第 ${nextDay} 天：${injury.exhaustedNames.join('、')}体力精力透支，亟需撤岗休整。`);
    }

    // 竣工建筑自动载入营地纪要，确保中后期 AI 记忆不丢基础设施
    for (const comp of build?.completed || []) {
        const bn = bDefs.get(comp.buildingId)?.name || comp.buildingId;
        appendChronicleEntry(state, {
            kind: 'event',
            day: nextDay,
            slotName: '清晨',
            slotIndex: 0,
            title: `设施竣工：${bn} Lv.${comp.level}`,
            overview: `营地在「${state.camp?.name || '避难所'}」建成 ${bn}（Lv.${comp.level}）。`,
            details: `${bn}正式投入运转，提升了据点生存与防务能力。`,
            impact: `${bn} Lv.${comp.level} 完工`,
            summary: `【第${nextDay}天｜建设】${bn}（Lv.${comp.level}）竣工投入运转。`,
            tags: ['建设', '设施竣工'],
            source: 'survival',
        });
    }

    // 5. 士气
    stagesExecuted.push('morale');
    const moraleRng = createSeededRng(`${daySeed}|morale`);
    const morale = typeof callbacks.morale === 'function'
        ? callbacks.morale(state, config, { rng: moraleRng, diff, shortages: consume?.shortages || [], injury, settledDay, nextDay })
        : defaultSettleMorale(state, config, bDefs, diff, consume?.shortages || [], injury, moraleRng, { customDaily, customRegistry });
    const beforeIntrigue = readMorale(state.camp.morale);
    settleCampOrderAndIntrigue(state, config, { sessionId, settledDay });
    const intrigueDelta = readMorale(state.camp.morale) - beforeIntrigue;
    if (intrigueDelta && morale) {
        morale.after = state.camp.morale;
        morale.delta = (morale.delta || 0) + intrigueDelta;
        morale.breakdown?.push({ key: 'intrigue', label: '禁闭争议', delta: intrigueDelta });
    }
    for (const ev of morale?.triggeredEvents || []) {
        briefLines.push(ev.brief);
    }

    // 6. 时间线节点
    stagesExecuted.push('timeline');
    const timeline = typeof callbacks.timeline === 'function'
        ? callbacks.timeline(state, config, { settledDay, nextDay, resDefs })
        : settleTimelineNodes(state, config, nextDay, resDefs);
    for (const node of timeline?.dueNodes || []) {
        briefLines.push(node.brief);
    }

    // 7. 随机事件
    stagesExecuted.push('random-events');
    const randomRng = createSeededRng(`${daySeed}|random-events`);
    const randomEvents = typeof callbacks.randomEvents === 'function'
        ? callbacks.randomEvents(state, config, { rng: randomRng, settledDay, nextDay })
        : settleRandomEvents(state, config, resDefs, randomRng);
    if (randomEvents?.triggered) {
        briefLines.push(randomEvents.triggered.brief);
    }

    const leadMember = state.survivors?.byId?.lead;
    if (leadMember && leadMember.status === 'dead' && state.camp && !state.camp.gameOver) {
        const fallbackShortageKind = classifyShortageKind(consume?.shortages || []);
        state.camp.gameOver = {
            day: nextDay,
            reason: (consume?.shortages?.length > 0) ? 'starvation-and-exhaustion' : 'burnout-or-wounds',
            ...(fallbackShortageKind ? { shortageKind: fallbackShortageKind } : {}),
            title: '油尽灯枯 · 避难所陷落',
            summary: `第 ${nextDay} 天，${leadMember.name || '营长'}因重伤与过劳透支倒下，避难所失去支柱。`,
        };
    }

    // 2.4 士气归零 24h“濒临瓦解”缓冲窗：
    // 首次归零写入 camp.collapseGraceDay = nextDay；次日结算（settledDay >= collapseGraceDay）仍 < 10 才正式触发士气瓦解 Game Over；
    // 若期间士气拉回至 >= 10 则清除缓冲窗。
    if (state.camp && !state.camp.gameOver) {
        const finalMoraleNow = readMorale(state.camp.morale);
        const graceDay = Number.isInteger(state.camp.collapseGraceDay) ? state.camp.collapseGraceDay : null;
        if (graceDay !== null) {
            if (finalMoraleNow >= 10) {
                state.camp.collapseGraceDay = null;
                if (morale && typeof morale === 'object') {
                    morale.collapseGraceDay = null;
                    morale.collapseGraceCleared = true;
                }
                briefLines.push(`第 ${nextDay} 天：营地士气回升至 ${finalMoraleNow}，已稳住局势，解除濒临瓦解危机。`);
            } else if (settledDay >= graceDay) {
                state.camp.gameOver = {
                    day: nextDay,
                    reason: 'morale-collapse',
                    title: '人心涣散 · 避难所瓦解',
                    summary: `第 ${nextDay} 天，营地士气在濒临瓦解缓冲期结束前仍未拉回至 10 以上（当前 ${finalMoraleNow}），众人绝望四散，避难所彻底瓦解。`,
                };
                if (morale && typeof morale === 'object') {
                    morale.collapseGraceDay = graceDay;
                    morale.collapseTriggered = true;
                }
                briefLines.push(`第 ${nextDay} 天：士气在缓冲期结束前仍低于 10，避难所彻底瓦解。`);
            } else if (morale && typeof morale === 'object') {
                morale.collapseGraceDay = graceDay;
            }
        } else if (finalMoraleNow <= 0) {
            state.camp.collapseGraceDay = nextDay;
            const collapseWarning = '士气归零 · 濒临瓦解，明日结算前拉回至 ≥10 可稳住局势';
            if (morale && typeof morale === 'object') {
                morale.collapseGraceDay = nextDay;
                morale.collapseWarning = collapseWarning;
            }
            briefLines.push(`第 ${nextDay} 天：${collapseWarning}。`);
        }
    }

    // 按成员汇总当日伤势：worsened 每条一次恶化（断供 / 过劳各自 push，total 为当时快照），
    // byMember 把同一成员的多次恶化与同日疗伤合并成一条，final 取全部结算阶段后的 member.injury。
    // 字段：byMember: [{ survivorId, name, parts, final, dead }]，仅列当日至少恶化一次的成员；
    //   parts: [{ reason, added }]，reason ∈ 'shortage'（断供）| 'burnout'（过劳）| 'heal'（疗伤，added 为负）；
    //   final: 本日全部结算阶段完成后该成员的 member.injury（0~100）；
    //   dead: 结算后该成员 status === 'dead'。worsened / total 语义与士气惩罚（按 worsened 条数）保持不变。
    const byMemberMap = new Map();
    for (const w of injury.worsened || []) {
        if (!byMemberMap.has(w.survivorId)) {
            byMemberMap.set(w.survivorId, { survivorId: w.survivorId, name: w.name, parts: [] });
        }
        byMemberMap.get(w.survivorId).parts.push({ reason: w.reason, added: w.added });
    }
    for (const h of injury.healed || []) {
        const entry = byMemberMap.get(h.survivorId);
        if (entry && h.recovered > 0) entry.parts.push({ reason: 'heal', added: -h.recovered });
    }
    injury.byMember = [...byMemberMap.values()].map((entry) => {
        const surv = state.survivors?.byId?.[entry.survivorId];
        return {
            ...entry,
            final: Number(surv?.injury) || 0,
            dead: surv?.status === 'dead',
        };
    });

    const resourcesAfter = { ...(state.camp.resources || {}) };
    const resourceDeltas = {};
    const resKeys = new Set([...Object.keys(resourcesBefore), ...Object.keys(resourcesAfter)]);
    for (const k of resKeys) {
        const d = Math.round(((Number(resourcesAfter[k]) || 0) - (Number(resourcesBefore[k]) || 0)) * 100) / 100;
        if (d !== 0) resourceDeltas[k] = d;
    }

    // Phase 3 & 4：安全挂接跨日战略子系统（若对应子状态存在即结算，向后兼容 v1 老测试）
    let techReport = null;
    if (state.tech && typeof state.tech === 'object') {
        const hasLab = Object.values(state.camp.lots || {}).some(
            (l) => l?.building && ['chem_lab', 'design_studio', 'machine_shop', 'workshop'].includes(l.building.buildingId),
        );
        const memberCountNow = Math.max(1, Object.values(state.survivors?.byId || {}).filter((s) => s?.status === 'member').length || 1);
        const researchPower = Math.max(8, 8 + memberCountNow * 2);
        techReport = settleTechDailyProgress(state, {
            researchPower,
            hasLab,
            powerScale: gridReport?.ratio ?? 1,
        });
        for (const cid of techReport?.completedIds || []) {
            briefLines.push(`第 ${nextDay} 天：【科研突破】科技「${cid}」研发完成。`);
        }
    }

    let outpostsReport = null;
    if (state.strategic && Array.isArray(state.strategic.outpostOrder) && state.strategic.outpostOrder.length > 0) {
        outpostsReport = settleOutpostsDaily(state, { day: settledDay, weather: weather.id });
        for (const amb of outpostsReport?.ambushEvents || []) {
            briefLines.push(`第 ${nextDay} 天：【补给遇袭】${amb.message}`);
        }
    }

    let diplomacyReport = null;
    if (state.diplomacy && typeof state.diplomacy === 'object') {
        diplomacyReport = settleDiplomacyDaily(state, { day: nextDay, weather: weather.id });
    }

    const masteryGains = [];
    if (state.survivors?.byId && state.camp?.assignments) {
        const inferLotCraftDomain = (post) => {
            if (String(post).startsWith('build:')) return 'construction';
            const lot = state.camp.lots?.[post];
            const bId = lot?.building?.buildingId || '';
            const bDef = bDefs.get(bId);
            const cat = String(bDef?.category || '');
            if (cat === 'medical' || bId === 'medical' || bId === 'clinic') return 'medicine';
            if (cat === 'defense' || cat === 'wall' || bId === 'watchtower' || bId === 'auto_turret') return 'combat';
            if (bId === 'garden' || bId === 'farm' || bId === 'well' || bId === 'water_tower') return 'agronomy';
            return 'mechanics';
        };
        for (const [survId, post] of Object.entries(state.camp.assignments)) {
            const surv = state.survivors.byId[survId];
            if (!surv || surv.status !== 'member' || !post) continue;
            const domain = inferLotCraftDomain(post);
            const gainRes = awardCraftXp(surv, domain, 12);
            if (gainRes?.ok) {
                masteryGains.push({ survivorId: survId, name: surv.name || survId, domain, xpAdded: gainRes.xpAdded, levelAfter: gainRes.levelAfter, leveledUp: gainRes.leveledUp });
            }
        }
    }

    const needsLadder = evaluateCampNeedsLadder(state.camp, state.survivors?.byId || {}, customRegistry);
    let councilRolled = null;
    if (state.council && typeof state.council === 'object' && !state.council.activeIssue) {
        const daysSinceIssue = nextDay - (Number(state.council.lastIssueDay) || 0);
        if (daysSinceIssue >= 4) {
            const rolled = rollCouncilIssue(state);
            if (rolled?.ok && rolled.issue) {
                councilRolled = rolled.issue;
                briefLines.push(`第 ${nextDay} 天：【营火议事】新议题「${rolled.issue.title}」待营长表决。`);
            }
        }
    }

    let megaprojectReport = null;
    let eraReport = null;
    if (state.megaproject && typeof state.megaproject === 'object') {
        const unlockedZonesCount = Object.values(state.zones?.byId || {}).filter((z) => z?.unlocked).length || undefined;
        megaprojectReport = settleMegaprojectDaily(state, config, {
            day: nextDay,
            gridReport,
            thermalReport: { coverageRatio: thermalReport.overallCoverage },
            unlockedZones: unlockedZonesCount,
        });
        eraReport = megaprojectReport?.eraReport || evaluateEraProgression(state, { config, day: nextDay, gridReport, unlockedZones: unlockedZonesCount });
        if (megaprojectReport?.stageCompleted) {
            briefLines.push(`第 ${nextDay} 天：【奇迹工程】阶段竣工「${megaprojectReport.stageCompleted.name}」。`);
        }
        if (megaprojectReport?.triggeredCrisis) {
            briefLines.push(`第 ${nextDay} 天：【奇迹危机】${megaprojectReport.triggeredCrisis.title} 已触发！`);
        }
        if (megaprojectReport?.victoryTriggered && megaprojectReport?.victoryEnding) {
            briefLines.push(`第 ${nextDay} 天：【终局胜利】${megaprojectReport.victoryEnding.title}！`);
        }
    }

    const report = {
        settledDay,
        nextDay,
        seed: daySeed,
        stagesExecuted,
        resourcesBefore,
        resourcesAfter,
        resourceDeltas,
        moraleFinal: readMorale(state.camp?.morale),
        orderFinal: state.camp.order,
        gameOver: state.camp?.gameOver ? { ...state.camp.gameOver } : null,
        build,
        produce,
        consume,
        injury,
        morale,
        timeline,
        randomEvents,
        weather,
        grid: gridReport,
        thermal: thermalReport,
        noise: noiseReport,
        industry: {
            v2Active: isV2Mode,
            bills: billsReport,
            maintenance: wearReport,
        },
        customBuildings: customDaily,
        tech: techReport,
        outposts: outpostsReport,
        diplomacy: diplomacyReport,
        masteryGains,
        needsLadder,
        councilRolled,
        megaproject: megaprojectReport,
        era: eraReport,
        briefLines,
    };

    if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
    state.pendingBriefLines.push(...briefLines);

    return {
        ok: true,
        state,
        report,
    };
}

export function formatDaySettleBrief(reports, maxLen = 600) {
    const lines = [];
    for (const r of Array.isArray(reports) ? reports : [reports]) {
        if (!r || !Array.isArray(r.briefLines)) continue;
        for (const line of r.briefLines) {
            const clean = String(line || '').trim();
            if (clean && !lines.includes(clean)) lines.push(clean);
        }
    }
    const text = lines.join('；');
    return text.length > maxLen ? text.slice(0, maxLen) : text;
}
