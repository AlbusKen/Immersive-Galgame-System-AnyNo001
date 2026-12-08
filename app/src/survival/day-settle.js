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
import { getBiomeResourceMultiplier, getZoneBiomeRule } from './zone-biome-rules.js';
import { ensureSurvivorVitals, adjustSurvivorVitals } from './survivor-vitals.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';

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

function resourceDefsMap(config) {
    const map = new Map();
    for (const def of config?.resources || []) map.set(def.id, def);
    return map;
}

function buildingDefsMap(config) {
    const map = new Map();
    for (const def of config?.buildings || []) map.set(def.id, def);
    return map;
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

function defaultSettleBuild(state, config) {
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
        const power = Number.isFinite(proj.buildPower) ? proj.buildPower : Math.max(basePower, workers * basePower);
        proj.progress = Math.round(((Number(proj.progress) || 0) + power) * 100) / 100;
        if (proj.progress >= (Number(proj.buildDays) || 1)) {
            const projectWorkers = Array.isArray(proj.workers) ? proj.workers.slice() : [];
            lot.building = { buildingId: proj.buildingId, level: proj.targetLevel };
            lot.project = null;
            completed.push({ lotId, buildingId: proj.buildingId, level: proj.targetLevel, projectWorkers });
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

function defaultSettleProduce(state, config, resDefs, bDefs, diff) {
    const produced = {};
    const resourceMult = Number(diff?.resourceMult) || 1;
    const moralePenalty = Number(state.camp?.workPenalty) || 0;
    const lots = state.camp?.lots || {};

    for (const lot of Object.values(lots)) {
        if (!lot?.building) continue;
        // T23：设施完好度跌至 0% 时损毁停工，不再继续产出（集水井与菜圃口径一致）
        if (Number.isFinite(Number(lot.durability)) && Number(lot.durability) <= 0) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const prod = lvDef?.effects?.produce;
        if (!prod) continue;
        const effMult = Number.isFinite(lot.efficiencyMult) ? lot.efficiencyMult : 1;
        let mult = Math.max(0, effMult * resourceMult * (1 - moralePenalty));
        if (effMult > 0) {
            const prodKeys = Object.keys(prod);
            const isBasicSurvivalLine = prodKeys.some((k) => k === 'food' || k === 'water' || k === 'wood');
            const floorMult = (isBasicSurvivalLine ? 0.6 : 0.5) * resourceMult;
            if (mult < floorMult) mult = floorMult;
        }
        const lotBiome = lot.biome || 'yard';
        for (const [resId, baseAmt] of Object.entries(prod)) {
            const biomeMult = getBiomeResourceMultiplier(lotBiome, resId);
            const gain = Math.round(baseAmt * mult * biomeMult * 100) / 100;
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

function defaultSettleConsume(state, config, resDefs, bDefs, diff) {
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
        if (res.deficit > 0) shortages.push({ resource: def.id, deficit: res.deficit });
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
    if (poweredFacilityCount > 0 && resDefs.has('power') && (Number(state.camp.resources?.power) || 0) >= 1) {
        const pRes = applyResourceDelta(state.camp.resources, resDefs, 'power', -1);
        consumed.power = Math.round(((consumed.power || 0) + Math.abs(pRes.delta)) * 100) / 100;
    }
    return { consumed, shortages, memberCount };
}

// 营地作息排班（activeEdict）对跨日体精结算的单一数据源修正表（供 day-settle 与 UI 即时预览共享，杜绝硬编码分叉）
export const EDICT_VITALS_MODIFIERS = Object.freeze({
    none: Object.freeze({ workingStamina: 0, workingEnergy: 0, idleStamina: 0, idleEnergy: 0 }),
    overtime: Object.freeze({ workingStamina: -14, workingEnergy: -12, idleStamina: 0, idleEnergy: 0 }),
    rest_ration: Object.freeze({ workingStamina: 10, workingEnergy: 10, idleStamina: 14, idleEnergy: 12 }),
});

function defaultSettleVitalsAndBurnout(state, shortages, nextDay) {
    const camp = state?.camp;
    const members = Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'member');
    const hasSevereShortage = shortages.some((s) => s.resource === 'food' || s.resource === 'water');
    const hasBed = (Number(camp?.memberCount) || members.length || 1) <= (Number(camp?.beds) || 0);
    const edict = camp?.activeEdict || 'none';
    const edictVitals = EDICT_VITALS_MODIFIERS[edict] || EDICT_VITALS_MODIFIERS.none;
    const exhaustedNames = [];
    const overworkWarnings = [];
    const burnoutWorsened = [];
    const burnoutDeaths = [];

    for (const member of members) {
        ensureSurvivorVitals(member);
        const assignedPost = camp?.assignments?.[member.id] || '';
        const isWorking = Boolean(assignedPost);
        let staminaDelta = 0;
        let energyDelta = 0;

        if (isWorking) {
            staminaDelta -= 20;
            energyDelta -= 16;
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
                    const added = (member.stamina === 0 && member.energy === 0) ? 18 : 12;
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
    return { exhaustedNames, overworkWarnings, burnoutWorsened, burnoutDeaths };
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
        const eff = slots > 0 ? Math.max(0.3, Number(lot.efficiencyMult) || 0) : Math.max(0.5, Number(lot.efficiencyMult) || 1);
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

function defaultSettleMorale(state, config, bDefs, diff, shortages, injuryReport, rng) {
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
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const biomeRule = getZoneBiomeRule(lot.biome || 'yard');
        buildingMorale += (Number(lvDef?.effects?.morale) || 0) + (lot.ring > 0 ? (Number(biomeRule.moraleBonusPerBuilding) || 0) : 0);
    }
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
    if (effectiveEdictDelta) breakdown.push({ key: 'edict', label: '法令影响', delta: effectiveEdictDelta });
    if (buildingMorale) breakdown.push({ key: 'buildings', label: '设施与环境', delta: buildingMorale });
    if (shortagePen) breakdown.push({ key: 'shortages', label: `物资断供（缺 ${shortages.length} 项）`, delta: shortagePen });
    if (exhaustPen) breakdown.push({ key: 'exhaustion', label: `体精透支（${exhaustCount} 人）`, delta: exhaustPen });
    if (worsenedPen) breakdown.push({ key: 'worsened', label: `伤势恶化（${worsenedMemberCount} 人 / ${worsenedCount} 次）`, delta: worsenedPen });
    if (deathsPen) breakdown.push({ key: 'deaths', label: `成员阵亡（${deathsCount} 人）`, delta: deathsPen });

    const delta = diffShift + effectiveEdictDelta + buildingMorale + shortagePen + exhaustPen + worsenedPen + deathsPen;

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
} = {}) {
    const state = structuredClone(inputState || {});
    if (!state.camp) state.camp = { lots: {}, resources: {}, morale: 60 };
    if (!state.camp.resources) state.camp.resources = {};
    if (!state.camp.lots) state.camp.lots = {};
    const resourcesBefore = { ...state.camp.resources };

    const resDefs = resourceDefsMap(config);
    const bDefs = buildingDefsMap(config);
    const diffKey = difficultyId || state.startConfig?.difficulty || Object.keys(config?.difficulty || {})[0];
    const diff = config?.difficulty?.[diffKey] || {};

    const daySeed = `${sessionId}|${settledDay}`;
    const stagesExecuted = [];
    const briefLines = [];

    // 1. 工期
    stagesExecuted.push('build');
    const build = typeof callbacks.build === 'function'
        ? callbacks.build(state, config, { seed: `${daySeed}|build`, settledDay, nextDay })
        : defaultSettleBuild(state, config);
    for (const c of build?.completed || []) {
        const bName = bDefs.get(c.buildingId)?.name || c.buildingId;
        briefLines.push(`第 ${nextDay} 天：${bName}（Lv.${c.level}）已竣工。`);
    }

    // 2. 产出
    stagesExecuted.push('produce');
    const produce = typeof callbacks.produce === 'function'
        ? callbacks.produce(state, config, { seed: `${daySeed}|produce`, settledDay, nextDay, diff })
        : defaultSettleProduce(state, config, resDefs, bDefs, diff);

    // 3. 消耗
    stagesExecuted.push('consume');
    const consume = typeof callbacks.consume === 'function'
        ? callbacks.consume(state, config, { seed: `${daySeed}|consume`, settledDay, nextDay, diff })
        : defaultSettleConsume(state, config, resDefs, bDefs, diff);
    if ((consume?.shortages?.length || 0) > 0) {
        const names = consume.shortages.map((s) => resDefs.get(s.resource)?.name || s.resource).join('、');
        briefLines.push(`第 ${nextDay} 天：营地出现${names}短缺。`);
    }

    // 4. 体力精力透支 & 伤病
    stagesExecuted.push('injury');
    const vitals = defaultSettleVitalsAndBurnout(state, consume?.shortages || [], nextDay);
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
        : defaultSettleMorale(state, config, bDefs, diff, consume?.shortages || [], injury, moraleRng);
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

    const report = {
        settledDay,
        nextDay,
        seed: daySeed,
        stagesExecuted,
        resourcesBefore,
        resourcesAfter,
        resourceDeltas,
        moraleFinal: readMorale(state.camp?.morale),
        gameOver: state.camp?.gameOver ? { ...state.camp.gameOver } : null,
        build,
        produce,
        consume,
        injury,
        morale,
        timeline,
        randomEvents,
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
