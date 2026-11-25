// 生存版营地纯函数引擎（设计第 9 节 / 计划第 11 节）。
// 严禁导入 visual、host、core；全部状态转换均为纯函数，结果完全由回合日志重放得出。

import { formatDaySettleBrief, settleDay } from './day-settle.js';
import {
    getEdictDef,
    listPendingRaids,
    registerTimelineRaids,
    settleOverdueRaidsAuto,
} from './edict-raid-engine.js';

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

export function getResourceDefsMap(config) {
    const map = new Map();
    for (const def of config?.resources || []) {
        map.set(def.id, def);
    }
    return map;
}

export function getBuildingDefsMap(config) {
    const map = new Map();
    for (const def of config?.buildings || []) {
        map.set(def.id, def);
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
    const scenKey = scenarioId || Object.keys(config?.scenarios || {})[0] || null;
    const scenario = scenKey ? config?.scenarios?.[scenKey] : null;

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
            building: lotDef.initialBuilding ? { buildingId: lotDef.initialBuilding.buildingId, level: lotDef.initialBuilding.level } : null,
            project: null,
            workers: [],
            efficiencyMult: 1,
        };
    }

    const camp = {
        baseUnlockedRing: Number.isInteger(scenario?.unlockedRing) ? scenario.unlockedRing : 1,
        unlockedRing: Number.isInteger(scenario?.unlockedRing) ? scenario.unlockedRing : 1,
        resources,
        lots,
        assignments: {}, // survivorId -> post ('lot-1a' 或 'build:lot-1a')
        morale: scenario?.startingMorale ?? diff?.startingMorale ?? 60,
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

// 纯函数重算营地派生字段：环形解锁、围墙等级、床位/防御/医疗、每个地块的六维岗位效率与在建项目建造力。
export function recomputeCampDerived(camp, config, context = {}) {
    const bDefs = getBuildingDefsMap(config);
    const wallId = config?.rules?.wallBuildingId || 'wall';
    const baseBuildPower = Number(config?.rules?.baseBuildPower) || 1;

    let unlockedRing = Number.isInteger(camp.baseUnlockedRing) ? camp.baseUnlockedRing : 1;
    let beds = 0;
    let defense = 0;
    let healPower = 0;
    let moraleBonus = 0;
    let wallLevel = 0;

    const edict = getEdictDef(camp.activeEdict);
    camp.activeEdict = edict.id;
    camp.edictMoraleDelta = edict.dailyMoraleDelta;
    const edictWorkMult = Math.max(0.25, 1 + (Number(edict.workEffDelta) || 0));
    const edictBuildBonus = Number(edict.buildPowerBonus) || 0;

    // 汇总每个 post 的在岗工人列表
    const workersByPost = new Map();
    for (const [survId, post] of Object.entries(camp.assignments || {})) {
        if (!post) continue;
        if (!workersByPost.has(post)) workersByPost.set(post, []);
        workersByPost.get(post).push(survId);
    }

    for (const lot of Object.values(camp.lots || {})) {
        const prodWorkers = workersByPost.get(lot.id) || [];
        const buildWorkers = workersByPost.get(`build:${lot.id}`) || [];
        lot.workers = prodWorkers.slice();

        if (lot.building) {
            const bDef = bDefs.get(lot.building.buildingId);
            const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
            if (bDef && lvDef) {
                if (bDef.id === wallId) wallLevel = Math.max(wallLevel, lot.building.level);
                const eff = lvDef.effects || {};
                if (Number.isInteger(eff.unlock?.ring)) {
                    unlockedRing = Math.max(unlockedRing, eff.unlock.ring);
                }
                beds += Number(eff.capacity?.beds) || 0;
                defense += Number(eff.defense) || 0;
                healPower += Number(eff.heal) || 0;
                moraleBonus += Number(eff.morale) || 0;

                // 岗位效率 = 基础 × 六维倍率 × 法令修正（按槽位占比汇总）
                const slots = Number(lvDef.workerSlots) || 0;
                if (slots <= 0) {
                    lot.efficiencyMult = round2(1 * edictWorkMult);
                } else if (prodWorkers.length === 0) {
                    lot.efficiencyMult = 0;
                } else {
                    const activeWorkers = prodWorkers.slice(0, slots);
                    let sumMult = 0;
                    for (const wId of activeWorkers) {
                        const score = getWorkerAbilityScore(wId, bDef.ability || 'str', context);
                        sumMult += abilityEfficiencyMultiplier(score);
                    }
                    lot.efficiencyMult = round2((sumMult / slots) * edictWorkMult);
                }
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
                totalPower += baseBuildPower * abilityEfficiencyMultiplier(strScore) + edictBuildBonus;
            }
            lot.project.buildPower = round2(totalPower);
        }
    }

    camp.unlockedRing = unlockedRing;
    camp.wallLevel = wallLevel;
    camp.beds = beds;
    camp.defense = defense;
    camp.healPower = healPower;
    camp.moraleBonus = moraleBonus;

    for (const lot of Object.values(camp.lots || {})) {
        lot.unlocked = lot.ring <= unlockedRing;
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

function releaseProjectWorkers(camp, lotId) {
    const buildPost = `build:${lotId}`;
    for (const [survId, post] of Object.entries(camp.assignments || {})) {
        if (post === buildPost) delete camp.assignments[survId];
    }
}

export function applyBuildStart(camp, config, op, context = {}) {
    recomputeCampDerived(camp, config, context);
    const lot = camp.lots?.[op.lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${op.lotId}` };
    if (!lot.unlocked) return { ok: false, reason: 'lot-locked', message: `地块 ${op.lotId}（第 ${lot.ring} 环）尚未解锁` };
    if (lot.building) return { ok: false, reason: 'lot-occupied', message: `地块 ${op.lotId} 已有建筑` };
    if (lot.project) return { ok: false, reason: 'lot-already-building', message: `地块 ${op.lotId} 已有在建项目` };

    const bDef = getBuildingDefsMap(config).get(op.buildingId);
    if (!bDef) return { ok: false, reason: 'building-not-found', message: `未知建筑：${op.buildingId}` };
    if (bDef.ring !== null && bDef.ring !== undefined && bDef.ring !== lot.ring) {
        return { ok: false, reason: 'building-ring-mismatch', message: `${bDef.name} 只能建造在第 ${bDef.ring} 环` };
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
    }
    recomputeCampDerived(camp, config, context);
    return { ok: true, lotId: lot.id, buildingId: bDef.id, level: 1, instant: lvDef.buildDays === 0 };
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

export function applyCampAssign(camp, config, op, context = {}) {
    const { survivorId, post } = op;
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
        const bDef = getBuildingDefsMap(config).get(lot.building.buildingId);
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

// 执行一次跨日营地结算（封装 day-settle.js 并自动同步派工释放、袭击节点挂起/逾期自动结算与派生指标重算）
export function settleCampDay(state, config, { sessionId = 'default-session', settledDay = 1, nextDay = settledDay + 1, difficultyId = null, getAbilityScore = null } = {}) {
    recomputeCampDerived(state.camp, config, { survivors: state.survivors, getAbilityScore });
    // 若上一日存在未亲自迎战也未手动回应的挂起袭击，跨日时自动以当前营地防御值结算
    settleOverdueRaidsAuto(state, config, { sessionId, currentDay: nextDay });
    const result = settleDay(state, config, {
        sessionId,
        settledDay,
        nextDay,
        difficultyId,
    });
    // 竣工项目释放施工岗工人并重算派生字段（解锁新环、床位、防御等）
    for (const done of result.report.build?.completed || []) {
        releaseProjectWorkers(result.state.camp, done.lotId);
    }
    recomputeCampDerived(result.state.camp, config, { survivors: result.state.survivors, getAbilityScore });
    // 挂起当日到期的时间线袭击节点，供玩家选择「亲自迎战」或「依托防线迎击」
    const newRaids = registerTimelineRaids(result.state, config, result.report.timeline?.dueNodes || [], {
        sessionId,
        difficultyId: difficultyId || result.state.startConfig?.difficulty || null,
    });
    if (newRaids.length) {
        result.report.raidsTriggered = newRaids.map((r) => ({
            id: r.id,
            day: r.day,
            title: r.title,
            effectiveStrength: r.effectiveStrength,
            combatId: r.combatId,
        }));
    }
    return result;
}

export function formatCampBrief(state, config, maxLen = 600) {
    const parts = [];
    const day = state?.clock?.day || 1;
    const slotName = state?.clock?.slotName || '清晨';
    parts.push(`当前时间：第 ${day} 天${slotName}`);

    if (state?.camp) {
        const resSummary = (config?.resources || [])
            .map((r) => `${r.name}${state.camp.resources?.[r.id] ?? 0}`)
            .join('、');
        if (resSummary) parts.push(`营地物资：${resSummary}`);
        const edict = getEdictDef(state.camp.activeEdict);
        const edictText = edict.id !== 'none' ? `，法令：${edict.name}` : '';
        parts.push(`士气 ${state.camp.morale ?? 60}，防御 ${state.camp.defense ?? 0}，床位 ${state.camp.beds ?? 0}${edictText}`);
        const buildingNames = [];
        const bDefs = getBuildingDefsMap(config);
        for (const lot of Object.values(state.camp.lots || {})) {
            if (lot.project) {
                const bn = bDefs.get(lot.project.buildingId)?.name || lot.project.buildingId;
                buildingNames.push(`${bn}(${lot.project.progress}/${lot.project.buildDays})`);
            }
        }
        if (buildingNames.length) parts.push(`在建：${buildingNames.join('、')}`);
    }

    const activeRaids = listPendingRaids(state);
    if (activeRaids.length) {
        parts.push(`待应对袭击：${activeRaids.map((r) => `${r.title}(威胁${r.effectiveStrength})`).join('、')}`);
    }

    const dayBrief = formatDaySettleBrief(state?.dayReports?.slice(-2) || [], 260);
    if (dayBrief) parts.push(dayBrief);

    const text = parts.join('；');
    return text.length > maxLen ? text.slice(0, maxLen) : text;
}
