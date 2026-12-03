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
import { getBiomeResourceMultiplier } from './zone-biome-rules.js';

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
            lot.building = { buildingId: proj.buildingId, level: proj.targetLevel };
            lot.project = null;
            completed.push({ lotId, buildingId: proj.buildingId, level: proj.targetLevel });
        }
    }
    return { completed, delayed };
}

function defaultSettleProduce(state, config, resDefs, bDefs, diff) {
    const produced = {};
    const resourceMult = Number(diff?.resourceMult) || 1;
    const moralePenalty = Number(state.camp?.workPenalty) || 0;
    const lots = state.camp?.lots || {};

    for (const lot of Object.values(lots)) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const prod = lvDef?.effects?.produce;
        if (!prod) continue;
        const effMult = Number.isFinite(lot.efficiencyMult) ? lot.efficiencyMult : 1;
        const mult = Math.max(0, effMult * resourceMult * (1 - moralePenalty));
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

    // 2. 建筑每日维护消耗
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        const upkeep = lvDef?.upkeep;
        if (!upkeep) continue;
        for (const [resId, amt] of Object.entries(upkeep)) {
            const res = applyResourceDelta(state.camp.resources, resDefs, resId, -amt);
            consumed[resId] = Math.round(((consumed[resId] || 0) + Math.abs(res.delta)) * 100) / 100;
            if (res.deficit > 0) shortages.push({ resource: resId, deficit: res.deficit });
        }
    }
    return { consumed, shortages, memberCount };
}

function defaultSettleInjury(state, config, bDefs, shortages, rng) {
    const healed = [];
    const worsened = [];
    const deaths = [];
    let healPower = 0;
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        healPower += Number(lvDef?.effects?.heal) || 0;
    }

    const members = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'member');
    const hasSevereShortage = shortages.some((s) => s.resource === 'food' || s.resource === 'water');
    if (hasSevereShortage) {
        state.camp.consecutiveStarvationDays = (Number(state.camp.consecutiveStarvationDays) || 0) + 1;
    } else {
        state.camp.consecutiveStarvationDays = 0;
    }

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
                recovered: recover,
                remaining: member.injury || 0,
                ...(curedWound ? { curedWound: typeof curedWound === 'string' ? curedWound : (curedWound.label || '战伤') } : {}),
            });
        } else if (hasSevereShortage && rng.next() < 0.35) {
            const added = (Number(state.camp.consecutiveStarvationDays) || 0) >= 3 ? 18 : 10;
            member.injury = Math.min(100, wound + added);
            worsened.push({ survivorId: member.id, added, total: member.injury, reason: 'shortage' });
            if (member.injury >= 100) {
                member.status = 'dead';
                if (state.camp?.assignments) delete state.camp.assignments[member.id];
                state.camp.deaths = (Number(state.camp.deaths) || 0) + 1;
                state.camp.memberCount = Math.max(0, (Number(state.camp.memberCount) || 1) - 1);
                deaths.push({ survivorId: member.id, name: member.name || member.id, reason: 'shortage' });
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
    const hasIronWill = hasCornerstone(state, 'cs_iron_will');
    const rawEdictDelta = Number(state.camp?.edictMoraleDelta) || 0;
    const effectiveEdictDelta = (hasIronWill && rawEdictDelta < 0) ? Math.ceil(rawEdictDelta / 2) : rawEdictDelta;
    let delta = (Number(diff?.moraleShift) || 0) + effectiveEdictDelta;
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        delta += Number(lvDef?.effects?.morale) || 0;
    }
    if (shortages.length > 0) delta -= shortages.length * 6;
    if ((injuryReport?.worsened?.length || 0) > 0) delta -= injuryReport.worsened.length * 4;
    if ((injuryReport?.deaths?.length || 0) > 0) delta -= injuryReport.deaths.length * 10;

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
    return { before, after, delta: after - before, workPenalty: maxWorkPenalty, triggeredEvents };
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
                state.camp.morale = clamp((Number(state.camp.morale) || 60) + node.effects.morale, 0, 100);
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
        state.camp.morale = clamp((Number(state.camp.morale) || 60) + picked.effects.morale, 0, 100);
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

    // 4. 伤病
    stagesExecuted.push('injury');
    const injuryRng = createSeededRng(`${daySeed}|injury`);
    const injury = typeof callbacks.injury === 'function'
        ? callbacks.injury(state, config, { rng: injuryRng, shortages: consume?.shortages || [], settledDay, nextDay })
        : defaultSettleInjury(state, config, bDefs, consume?.shortages || [], injuryRng);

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

    const report = {
        settledDay,
        nextDay,
        seed: daySeed,
        stagesExecuted,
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
