// 外出规划、本地遭遇战桥接与小队代行结算引擎（设计第 11 节 / 计划第 15 节）。
// 严禁导入 visual、host、core；全部节点规划与代行结算均为纯函数，重放严格确定。

import { npcPromptName } from './survivor-gender.js';
import { SURVIVAL_FAVOR_LEVELS } from './format-input-prompt.js';
import { createSeededRng } from './seeded-rng.js';
import { applyCampAssign, applyResourceChange, getBuildingDefsMap, getResourceDefsMap } from './camp-engine.js';
import { applyCampDeputyOp, isDetained, isProtagonistAway } from './camp-intrigue-engine.js';
import { isUnderTreatment } from './injury-care.js';
import { applySurvivorMeet, applySurvivorWounds, attachFixedSpriteDescription, buildSurvivorSkillCharacter, deriveDefaultAbilities, ensureSurvivorRecord, getSpriteKitById } from './survivor-engine.js';
import {
    computeExtractionAmbushChance, computeSpireTeamFingerprint, evaluateSpireGameOver, generateSpireMap,
    isSpireDowned, isSpirePrefetchStale, resolveSpireExtractionRoll, shouldTriggerSpirePrefetch,
    computeExpeditionCarryState, checkSpireLoad, SPIRE_LOAD_LIMIT, spireWeight,
} from './spire-map-engine.js';
import { drawSpireEvents, resolveSpireEvent } from './spire-events.js';
import { namedTemplateSlot, spireBagItem, spireReward } from './survival-combat-rewards.js';
import { getRecipe } from './industry-engine.js';
import { resolveSurvivalStarterSpec } from './survival-starter-deck.js';
import { rallyAwayCampRaid } from './edict-raid-engine.js';
import { listAwayAlerts } from './radio-engine.js';
import { adjustSurvivorVitals, getSurvivorVitalTier } from './survivor-vitals.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { hasCornerstone } from './camp-orders.js';
import { readMorale } from './morale.js';
import { appendChronicleEntry, formatDelegatedExpeditionChronicle, formatLedExpeditionChronicle } from './camp-chronicles.js';
import { TIME_SLOTS } from './clock.js';
import { rollRecipe } from './sprite/recipe.js';
import { listUnlockedQuestDestinations, tryResolveQuestByExpedition } from './quest-chain-engine.js';
import { computeRegionMapCoord, getRegionTraitDefs, RING_BUDGET_CONFIG } from './region-compiler.js';
import {
    getExpeditionPartySpecialtyBonuses,
    specialtyInjuryAmount,
    specialtyScavengeAmount,
    specialtySurvivorChance,
    triageExpeditionWound,
} from './specialty-bonuses.js';

function expeditionParty(state, squad) {
    return (Array.isArray(squad) ? squad : [])
        .map((id) => typeof id === 'object' ? id : state?.survivors?.byId?.[id])
        .filter((member) => member && member.status !== 'dead' && member.status !== 'left');
}

function specialtyBrief(bonuses) {
    return bonuses.labels.length ? ` 小队专精：${bonuses.labels.join('、')}。` : '';
}

function hashFnv1a(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function createPrng(seedText) {
    let a = hashFnv1a(seedText) || 0x9e3779b9;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const DANGER_LEVEL_MAP = Object.freeze({ low: 1, medium: 2, high: 3, extreme: 4 });

function normalizeDangerLevel(danger) {
    if (typeof danger === 'string' && Object.prototype.hasOwnProperty.call(DANGER_LEVEL_MAP, danger)) {
        return DANGER_LEVEL_MAP[danger];
    }
    const n = Number(danger);
    return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
}

function dangerToTier(danger) {
    const d = normalizeDangerLevel(danger);
    if (d <= 1) return 'weak';
    if (d === 2) return 'normal';
    if (d === 3) return 'elite';
    return 'boss';
}

// 计划第 15 节约定：combatId = hash(turnId|expId|index)
export function computeExpeditionCombatId(turnId, expId, index) {
    const hex = hashFnv1a(`${String(turnId || 't0')}|${String(expId || 'exp')}|${Number(index) || 0}`)
        .toString(16)
        .padStart(8, '0');
    return `surv_cbt_${hex}`;
}

function weightedPick(list, rand) {
    const total = list.reduce((s, x) => s + Math.max(1, Number(x.weight) || 1), 0);
    let r = rand() * total;
    for (const item of list) {
        r -= Math.max(1, Number(item.weight) || 1);
        if (r <= 0) return item;
    }
    return list[list.length - 1] || null;
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function resolveLootResourceKey(camp, config, resId) {
    const key = String(resId || '').trim();
    if (!key) return key;
    const campRes = camp?.resources || {};
    if (Object.prototype.hasOwnProperty.call(campRes, key)) return key;
    if (key === 'medicine' && Object.prototype.hasOwnProperty.call(campRes, 'meds')) return 'meds';
    if (key === 'meds' && Object.prototype.hasOwnProperty.call(campRes, 'medicine')) return 'medicine';
    return key;
}

export function createInitialRegionsState() {
    return {
        discovered: [],
        progressById: {},
        unlockedRings: [1],
        pendingClues: 0,
        totalExpeditions: 0,
        clueLogs: [],
    };
}

export function ensureRegionsState(state) {
    if (!state || typeof state !== 'object') return createInitialRegionsState();
    if (!state.regions || typeof state.regions !== 'object') {
        state.regions = createInitialRegionsState();
    }
    if (!Array.isArray(state.regions.discovered)) state.regions.discovered = [];
    if (!state.regions.progressById || typeof state.regions.progressById !== 'object') {
        state.regions.progressById = {};
    }
    if (!Array.isArray(state.regions.unlockedRings) || state.regions.unlockedRings.length === 0) {
        state.regions.unlockedRings = [1];
    }
    if (!Number.isFinite(Number(state.regions.pendingClues))) state.regions.pendingClues = 0;
    if (!Number.isFinite(Number(state.regions.totalExpeditions))) state.regions.totalExpeditions = 0;
    if (!Array.isArray(state.regions.clueLogs)) state.regions.clueLogs = [];
    return state.regions;
}

export function getUnlockedRegionRings(state) {
    const rings = [1];
    const totalExpeditions = Math.max(
        Number(state?.regions?.totalExpeditions) || 0,
        Object.values(state?.expeditions?.byId || {}).filter((e) => e && e.status === 'returned').length,
    );
    const era = Number(state?.era) || 1;
    const vehicle = state?.strategic?.vehicle || null;
    const vehicleRepaired = Boolean(vehicle && vehicle.repaired === true);
    const hasVehicleMod = Boolean(vehicle && Array.isArray(vehicle.mods) && vehicle.mods.length > 0);

    const ring3Unlocked = era >= 3 || hasVehicleMod;
    const ring2Unlocked = ring3Unlocked || totalExpeditions >= 3 || era >= 2 || vehicleRepaired;
    if (ring2Unlocked) rings.push(2);
    if (ring3Unlocked) rings.push(3);
    return rings;
}

export function computeRegionTraitModifiers(destOrTraitIds) {
    const rawIds = Array.isArray(destOrTraitIds)
        ? destOrTraitIds
        : (Array.isArray(destOrTraitIds?.traitIds) ? destOrTraitIds.traitIds : []);
    const traitDefs = getRegionTraitDefs(rawIds);
    let survivorChanceDelta = 0;
    let encounterRateDelta = 0;
    let victoryLootMult = 1;
    let extraStaminaCost = 0;
    let firstExploreTechPoints = 0;
    let soloSafeBonus = false;
    const lootMultByResource = {};

    for (const def of traitDefs) {
        const mod = def?.modifiers || {};
        if (Number.isFinite(Number(mod.survivorChanceDelta))) {
            survivorChanceDelta += Number(mod.survivorChanceDelta);
        }
        if (Number.isFinite(Number(mod.encounterRateDelta))) {
            encounterRateDelta += Number(mod.encounterRateDelta);
        }
        if (Number.isFinite(Number(mod.victoryLootMult)) && Number(mod.victoryLootMult) > 0) {
            victoryLootMult *= Number(mod.victoryLootMult);
        }
        if (Number.isFinite(Number(mod.extraStaminaCost)) && Number(mod.extraStaminaCost) > 0) {
            extraStaminaCost += Number(mod.extraStaminaCost);
        }
        if (Number.isFinite(Number(mod.firstExploreTechPoints)) && Number(mod.firstExploreTechPoints) > 0) {
            firstExploreTechPoints += Number(mod.firstExploreTechPoints);
        }
        if (mod.soloSafeBonus === true) soloSafeBonus = true;
        if (mod.lootMultByResource && typeof mod.lootMultByResource === 'object') {
            for (const [resKey, mult] of Object.entries(mod.lootMultByResource)) {
                const m = Number(mult);
                if (!Number.isFinite(m) || m <= 0) continue;
                lootMultByResource[resKey] = (lootMultByResource[resKey] || 1) * m;
                if (resKey === 'medicine') {
                    lootMultByResource.meds = (lootMultByResource.meds || 1) * m;
                }
            }
        }
    }

    return {
        traitIds: traitDefs.map((t) => t.id),
        traitDefs,
        survivorChanceDelta,
        encounterRateDelta,
        victoryLootMult,
        extraStaminaCost,
        firstExploreTechPoints,
        soloSafeBonus,
        lootMultByResource,
    };
}

function normalizeLootTableEntries(rawLootTable) {
    if (Array.isArray(rawLootTable)) {
        return rawLootTable
            .filter((entry) => entry && entry.resource)
            .map((entry) => ({
                resource: String(entry.resource).trim(),
                min: Math.max(0, Number(entry.min) || 0),
                max: Math.max(1, Number(entry.max) || Number(entry.min) || 1),
                weight: Math.max(1, Number(entry.weight) || 10),
            }));
    }
    if (rawLootTable && typeof rawLootTable === 'object') {
        const out = [];
        for (const [resource, range] of Object.entries(rawLootTable)) {
            if (!Array.isArray(range) || range.length < 2) continue;
            const lo = Math.max(0, Number(range[0]) || 0);
            const hi = Math.max(lo, Number(range[1]) || 1);
            out.push({ resource: String(resource).trim(), min: lo, max: Math.max(1, hi), weight: 25 });
        }
        return out;
    }
    return [];
}

function pickStarterStaticDestinations(staticList) {
    if (!Array.isArray(staticList) || staticList.length === 0) return [];
    if (staticList.length <= 2) return staticList.slice();

    const gasRe = /gas|fuel|加油站|油站/i;
    const clinicPrimaryRe = /clinic|诊所|卫生所|医务/i;
    const clinicFallbackRe = /hospital|医院/i;

    const gas = staticList.find((d) => gasRe.test(`${d?.id || ''} ${d?.name || ''}`)) || null;
    const clinic = staticList.find((d) => d !== gas && clinicPrimaryRe.test(`${d?.id || ''} ${d?.name || ''}`))
        || staticList.find((d) => d !== gas && clinicFallbackRe.test(`${d?.id || ''} ${d?.name || ''}`))
        || null;

    const chosen = [];
    if (gas) chosen.push(gas);
    if (clinic && !chosen.includes(clinic)) chosen.push(clinic);
    for (const d of staticList) {
        if (chosen.length >= 2) break;
        if (!chosen.includes(d)) chosen.push(d);
    }
    return chosen.slice(0, 2);
}

function attachRegionProgressMetadata(dest, state, extra = {}) {
    const progressEntry = state?.regions?.progressById?.[dest.id] || null;
    const progress = clamp(Math.round(Number(progressEntry?.progress) || 0), 0, 100);
    const exploreCount = Math.max(0, Math.round(Number(progressEntry?.exploreCount) || 0));
    const traitIds = Array.isArray(dest.traitIds) ? dest.traitIds.slice() : [];
    const traitDefs = getRegionTraitDefs(traitIds);
    return {
        ...dest,
        ...extra,
        ring: Number(dest.ring) || Number(extra.ring) || 1,
        progress,
        exploreCount,
        firstExploreBonusAvailable: exploreCount === 0,
        traitIds,
        traitDefs,
        milestonesTriggered: Array.isArray(progressEntry?.milestonesTriggered)
            ? progressEntry.milestonesTriggered.slice()
            : [],
    };
}

export function getAvailableDestinations(state, config, options = {}) {
    const staticList = Array.isArray(config?.destinations) ? config.destinations : [];
    const starterList = options.includeAllStatic === true
        ? staticList.slice()
        : pickStarterStaticDestinations(staticList);
    const starterIds = new Set(starterList.map((d) => d?.id).filter(Boolean));

    // 兼容旧存档：若已有探索记录或进度引用了原有静态地点，不丢失
    const referencedStaticIds = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp?.destId) referencedStaticIds.add(exp.destId);
    }
    for (const destId of Object.keys(state?.regions?.progressById || {})) {
        referencedStaticIds.add(destId);
    }

    const out = [];
    const seen = new Set();
    const pushDest = (raw, extra = {}) => {
        if (!raw || !raw.id || seen.has(raw.id)) return;
        seen.add(raw.id);
        // 按预设、旧记录、发现顺序补坐标；筛选在分配之后进行，不写回存档或配置。
        out.push(attachRegionProgressMetadata(raw, state, { ...extra, ...computeRegionMapCoord(raw, out) }));
    };

    for (const d of starterList) {
        pushDest(d, { ring: Number(d.ring) || 1, starter: true });
    }
    if (options.includeAllStatic !== true) {
        for (const d of staticList) {
            if (!d?.id || starterIds.has(d.id)) continue;
            if (referencedStaticIds.has(d.id)) {
                pushDest(d, { ring: Number(d.ring) || 1, legacyReferenced: true });
            }
        }
    }
    for (const dyn of Array.isArray(state?.regions?.discovered) ? state.regions.discovered : []) {
        pushDest(dyn, { isDynamic: true });
    }
    for (const qd of listUnlockedQuestDestinations(state)) {
        pushDest(qd, { isQuest: true });
    }
    return out;
}

export function resolveDestinationById(state, config, destId) {
    const id = String(destId || '').trim();
    if (!id) return null;
    const avail = getAvailableDestinations(state, config);
    const found = avail.find((d) => d.id === id);
    if (found) return found;
    const fallbackStatic = (config?.destinations || []).find((d) => d && d.id === id) || null;
    if (fallbackStatic) {
        return attachRegionProgressMetadata(fallbackStatic, state, { ring: Number(fallbackStatic.ring) || 1 });
    }
    return null;
}

// 限时任务点独立于常驻区域，不占用信号槽。调用方可复用本次已解析的预设与存档列表。
export function getRegionDiscoveryQuota(state, config, ring, {
    free = false, destinations = getAvailableDestinations(state, config), existingRegions = [],
} = {}) {
    const target = Number(ring);
    const unlocked = getUnlockedRegionRings(state).includes(target);
    const maxRegions = RING_BUDGET_CONFIG[target]?.maxRegions ?? 0;
    const clues = Number(state?.regions?.pendingClues);
    const pendingClues = Number.isFinite(clues) ? Math.max(0, Math.floor(clues)) : 0;
    const ids = new Set([...destinations, ...existingRegions]
        .filter(d => d?.id && !d.isQuest && (Number(d.ring) || 1) === target).map(d => d.id));
    const discoveredCount = ids.size;
    const remainingSlots = Math.max(0, maxRegions - discoveredCount);
    const reason = !unlocked ? 'region-ring-locked' : !remainingSlots ? 'region-ring-cap-reached'
        : !pendingClues && !free ? 'region-clue-required' : null;
    return { pendingClues, discoveredCount, maxRegions, remainingSlots, unlocked, canDiscover: !reason, reason };
}

export function applyRegionDiscoverOp(state, op, ctx = {}) {
    const rawRegion = op?.region;
    if (!rawRegion || typeof rawRegion !== 'object' || !rawRegion.id) {
        return { ok: false, reason: 'invalid-region', message: '区域数据缺失或缺少 id' };
    }
    const destinations = getAvailableDestinations(state, ctx.config);
    const existing = destinations.find(r => r.id === rawRegion.id || (rawRegion.name && r.name === rawRegion.name));
    if (existing) {
        const regions = ensureRegionsState(state);
        return {
            ok: true,
            duplicate: true,
            region: regions.discovered.find(r => r?.id === existing.id) || existing,
            discoveredCount: regions.discovered.length,
            pendingClues: regions.pendingClues,
        };
    }

    const free = op.source === 'quest' || op.free === true;
    const quota = getRegionDiscoveryQuota(state, ctx.config, rawRegion.ring ?? 1, { free, destinations });
    if (!quota.canDiscover) return { ok: false, reason: quota.reason };
    const regions = ensureRegionsState(state);
    const cloned = structuredClone(rawRegion);
    Object.assign(cloned, computeRegionMapCoord(cloned, destinations));
    regions.discovered.push(cloned);
    if (!free) regions.pendingClues = quota.pendingClues - 1;
    regions.unlockedRings = getUnlockedRegionRings(state);
    if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
    state.pendingBriefLines.push(`勘探线索落地：发现新区域「${cloned.name}」（第 ${cloned.ring || 1} 环）。`);

    return {
        ok: true,
        duplicate: false,
        region: cloned,
        discoveredCount: regions.discovered.length,
        pendingClues: regions.pendingClues,
        unlockedRings: regions.unlockedRings.slice(),
    };
}

export function applyRegionProgressUpdate(state, {
    destId,
    dest = null,
    delta = 35,
    exploreCountDelta = 1,
    clueText = '',
} = {}) {
    const id = String(destId || dest?.id || '').trim();
    if (!id) return { ok: false, reason: 'missing-dest-id', message: '缺少区域 destId' };

    const regions = ensureRegionsState(state);
    if (!regions.progressById[id] || typeof regions.progressById[id] !== 'object') {
        regions.progressById[id] = {
            destId: id,
            progress: 0,
            exploreCount: 0,
            milestonesTriggered: [],
            clues: [],
        };
    }
    const entry = regions.progressById[id];
    if (!Array.isArray(entry.milestonesTriggered)) entry.milestonesTriggered = [];
    if (!Array.isArray(entry.clues)) entry.clues = [];

    const prevProgress = clamp(Math.round(Number(entry.progress) || 0), 0, 100);
    const prevCount = Math.max(0, Math.round(Number(entry.exploreCount) || 0));
    const wasFirstExplore = prevCount === 0;
    const addProgress = Math.max(0, Math.round(Number(delta) || 0));
    const addCount = Math.max(0, Math.round(Number(exploreCountDelta) || 0));

    const nextProgress = clamp(prevProgress + addProgress, 0, 100);
    entry.progress = nextProgress;
    entry.exploreCount = prevCount + addCount;

    const cluesTriggered = [];
    const destLabel = dest?.name || id;
    for (const threshold of [50, 100]) {
        if (prevProgress < threshold && nextProgress >= threshold && !entry.milestonesTriggered.includes(threshold)) {
            entry.milestonesTriggered.push(threshold);
            regions.pendingClues = Math.max(0, Number(regions.pendingClues) || 0) + 1;
            cluesTriggered.push(threshold);
            const autoClue = clueText
                || (threshold === 50
                    ? `「${destLabel}」探索度达到 50%，发现指向周边未知区域的线索！`
                    : `「${destLabel}」已彻底摸清（100%），拼凑出一条全新探索区域的坐标线索！`);
            entry.clues.push(autoClue);
            regions.clueLogs.push({
                destId: id,
                destName: destLabel,
                threshold,
                day: Number(state?.clock?.day) || 1,
                text: autoClue,
            });
            if (regions.clueLogs.length > 20) regions.clueLogs.splice(0, regions.clueLogs.length - 20);
            if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
            state.pendingBriefLines.push(autoClue);
        }
    }

    if (clueText && cluesTriggered.length === 0 && !entry.clues.includes(clueText)) {
        entry.clues.push(String(clueText).trim().slice(0, 240));
    }

    regions.unlockedRings = getUnlockedRegionRings(state);
    return {
        ok: true,
        destId: id,
        prevProgress,
        progress: entry.progress,
        exploreCount: entry.exploreCount,
        wasFirstExplore,
        cluesTriggered,
        pendingClues: regions.pendingClues,
        unlockedRings: regions.unlockedRings.slice(),
    };
}

function finalizeExpeditionRegionRewards(state, config, exp, dest, bonuses, { isLed = false, succeeded = true } = {}) {
    if (!exp || exp._regionRewardsSettled) return null;
    exp._regionRewardsSettled = true;

    const regions = ensureRegionsState(state);
    const destId = dest?.id || exp.destId;
    const traitMods = computeRegionTraitModifiers(dest);

    // 酸雾滞留带：额外体精消耗 -10（若快速探索单步尚未结算则在此统一扣除）
    if (traitMods.extraStaminaCost > 0 && !exp._acidHazeApplied) {
        exp._acidHazeApplied = true;
        exp.acidHazeExtraCost = traitMods.extraStaminaCost;
        for (const sId of Array.isArray(exp.squad) ? exp.squad : []) {
            const sObj = state?.survivors?.byId?.[sId];
            if (sObj && sObj.status === 'member') {
                adjustSurvivorVitals(sObj, {
                    staminaDelta: -traitMods.extraStaminaCost,
                    energyDelta: -traitMods.extraStaminaCost,
                });
            }
        }
    }

    if (!succeeded) {
        regions.unlockedRings = getUnlockedRegionRings(state);
        return {
            firstExploreBonus: false,
            firstExploreBonusLoot: {},
            techPointsGained: 0,
            regionProgress: null,
            acidHazeExtraCost: exp.acidHazeExtraCost || 0,
        };
    }

    regions.totalExpeditions = Math.max(0, Number(regions.totalExpeditions) || 0) + 1;

    const prevExploreCount = Math.max(0, Number(regions.progressById?.[destId]?.exploreCount) || 0);
    const wasFirstExplore = prevExploreCount === 0;
    const firstExploreBonusLoot = {};
    let techPointsGained = 0;

    // 首探 ×1.4 富矿红利（在现有收获基础上叠加 +40%）
    if (wasFirstExplore) {
        exp.firstExploreBonus = true;
        for (const [resId, rawAmt] of Object.entries(exp.collectedLoot || {})) {
            const baseAmt = Number(rawAmt) || 0;
            if (baseAmt <= 0) continue;
            const bonusAmt = Math.max(1, Math.round(baseAmt * 0.4));
            const mappedKey = resolveLootResourceKey(state.camp, config, resId);
            if (state.camp) {
                applyResourceChange(state.camp, config, mappedKey, bonusAmt);
            }
            exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + bonusAmt;
            firstExploreBonusLoot[mappedKey] = (firstExploreBonusLoot[mappedKey] || 0) + bonusAmt;
        }
        exp.firstExploreBonusLoot = firstExploreBonusLoot;

        // 旧世蓝图残片（tech_relics）：首次探索必得 tech.researchPoints += 15
        if (traitMods.firstExploreTechPoints > 0) {
            if (!state.tech || typeof state.tech !== 'object') {
                state.tech = { researchPoints: 0 };
            }
            state.tech.researchPoints = (Number(state.tech.researchPoints) || 0) + traitMods.firstExploreTechPoints;
            techPointsGained = traitMods.firstExploreTechPoints;
            exp.techPointsGained = techPointsGained;
            if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`「${exp.destName}」旧世蓝图残片首次探索奖励：科技点数 +${techPointsGained}！`);
        }
    } else {
        exp.firstExploreBonus = false;
    }

    // 探索度累积（带队/快速探索 +50%，外派代行 +35%）并检测 50%/100% 线索触发
    const progressDelta = (isLed ? 50 : 35) * bonuses.clueProgressMult;
    const regionProgress = applyRegionProgressUpdate(state, {
        destId,
        dest,
        delta: progressDelta,
        exploreCountDelta: 1,
    });
    exp.regionProgressResult = regionProgress;
    regions.unlockedRings = getUnlockedRegionRings(state);

    return {
        firstExploreBonus: wasFirstExplore,
        firstExploreBonusLoot,
        techPointsGained,
        regionProgress,
        acidHazeExtraCost: exp.acidHazeExtraCost || 0,
    };
}

function rollLootBundle(dest, rand, mult = 1) {
    const out = {};
    const table = normalizeLootTableEntries(dest?.lootTable);
    if (!table.length) return out;
    const traitMods = computeRegionTraitModifiers(dest);
    const rolls = 1 + (rand() < 0.55 ? 1 : 0);
    for (let i = 0; i < rolls; i += 1) {
        const entry = weightedPick(table, rand);
        if (!entry) continue;
        const span = Math.max(0, entry.max - entry.min);
        const rawBase = Math.max(1, entry.min + Math.floor(rand() * (span + 1)));
        const resTraitMult = traitMods.lootMultByResource[entry.resource] || 1;
        const amt = Math.max(1, Math.round(rawBase * mult * resTraitMult));
        out[entry.resource] = (out[entry.resource] || 0) + amt;
    }
    return out;
}

const SURVIVOR_NAME_POOL = Object.freeze([
    { name: '林晚', gender: 'fem' },
    { name: '周野', gender: 'masc' },
    { name: '沈青', gender: 'fem' },
    { name: '老陈', gender: 'masc' },
    { name: '阿九', gender: 'masc' },
    { name: '江宁', gender: 'fem' },
    { name: '韩澈', gender: 'masc' },
    { name: '白露', gender: 'fem' },
    { name: '唐骁', gender: 'masc' },
    { name: '许禾', gender: 'fem' },
]);

// Phase 4：确定性废土可招募访客档案库（外派小队带回 / 营地叩门事件均可稳定触发，保证 15 天内稳定扩编至 3~5 人）
export const WASTELAND_VISITOR_POOL = Object.freeze([
    {
        id: 'w_ajiu',
        name: '阿九',
        roleTitle: '拾荒技师',
        gender: 'male',
        appearance: '二十六岁精干青年，深褐短发，身穿机油斑驳的工装连体服，腰间挂满扳手与万用表',
        bio: '擅长拆解旧时代发电机与焊接围墙铁板，在废车场独自硬撑了半年。',
        abilities: { str: 12, dex: 13, con: 11, int: 14, wis: 11, cha: 10 },
        picks: { base: 'masc_young', outfit: 'engineer', hair: 'short', gear: 'goggles' },
        palette: { hair: '#3d3028' },
        body: { height: 'average', build: 'average' },
    },
    {
        id: 'w_xuhe',
        name: '许禾',
        roleTitle: '流浪医护',
        gender: 'female',
        appearance: '二十七岁清瘦女子，深棕低马尾，披着磨旧野战急救白大褂与灰色围巾，神情沉稳',
        bio: '原诊所护士，背着半箱急救敷料沿旧国道巡游换粮，熟悉战伤清创。',
        abilities: { str: 9, dex: 11, con: 10, int: 13, wis: 15, cha: 12 },
        picks: { base: 'fem_young', outfit: 'medic', hair: 'ponytail', gear: 'scarf' },
        palette: { hair: '#4a3224' },
        body: { height: 'average', build: 'slim', bust: 'medium' },
    },
    {
        id: 'w_chenmo',
        name: '周诚',
        roleTitle: '旧网电工',
        gender: 'male',
        appearance: '三十九岁沉默中年男子，黑灰寸头，深色绝缘夹克与耐磨手套，眉心常锁',
        bio: '前变电站检修班长，对蓄电池、电台和电网维护手到擒来。',
        abilities: { str: 11, dex: 11, con: 13, int: 15, wis: 12, cha: 8 },
        picks: { base: 'masc_older', outfit: 'engineer', hair: 'short' },
        v3Picks: { base: 'masc_older', outfit: 'mo_engineer', hair: 'mo_buzz' },
        palette: { hair: '#2f3237' },
        body: { height: 'tall', build: 'average' },
    },
    {
        id: 'w_zhoulan',
        name: '周岚',
        roleTitle: '荒原猎手',
        gender: 'female',
        appearance: '二十四岁利落女猎手，乌黑齐耳短发，深绿战术防风披肩配便携短弩，眼神锐利',
        bio: '常年追踪辐射狼群与荒原商路的斥候，擅长远征开路与伏击预警。',
        abilities: { str: 11, dex: 15, con: 12, int: 10, wis: 13, cha: 10 },
        picks: { base: 'fem_young', outfit: 'scout', hair: 'short', gear: 'scarf' },
        v3Picks: { base: 'fem_young', outfit: 'scout', hair: 'pixie_short' },
        palette: { hair: '#1f2226' },
        body: { height: 'tall', build: 'slim', bust: 'medium' },
    },
    {
        id: 'w_lintie',
        name: '林铁',
        roleTitle: '退役哨兵',
        gender: 'male',
        appearance: '四十五岁魁梧汉子，灰黑短茬发，旧军用防刺背心配帆布肩带，左颊一道浅疤',
        bio: '曾在旧防线驻守的铁血老兵，守夜从不打盹，正面接敌极其可靠。',
        abilities: { str: 14, dex: 11, con: 15, int: 9, wis: 12, cha: 9 },
        picks: { base: 'masc_older', outfit: 'guard_uniform', hair: 'short' },
        v3Picks: { base: 'masc_broad', outfit: 'mb_guard_uniform', hair: 'mb_buzz' },
        palette: { hair: '#55585e' },
        body: { height: 'tall', build: 'stocky' },
    },
    {
        id: 'w_xiaan',
        name: '夏安',
        roleTitle: '废土农艺师',
        gender: 'female',
        appearance: '二十三岁温和女孩，栗色麻花辫，卡其帆布围裙与草帽挂在背上，指尖沾着泥土',
        bio: '带着一袋耐旱菜种与土壤改良笔记的农学院毕业生，能让温室和菜圃翻倍增产。',
        abilities: { str: 9, dex: 11, con: 11, int: 13, wis: 14, cha: 13 },
        picks: { base: 'fem_young', outfit: 'work_overalls', hair: 'twin_braid' },
        palette: { hair: '#6b4730' },
        body: { height: 'average', build: 'average', bust: 'medium' },
    },
]);

export function spawnWastelandVisitor(state, config, { seed = 'visitor', initialFavor = 12, sourceNote = '外围探索', roleHint = '', visitor } = {}) {
    if (!state?.survivors?.byId) return null;
    const allLiving = Object.values(state.survivors.byId).filter(
        (s) => s && s.status !== 'dead' && s.status !== 'hostile',
    );
    if (allLiving.length >= 6) return null;
    const existingIds = new Set(Object.keys(state.survivors.byId));
    const existingNames = new Set(Object.values(state.survivors.byId).map((s) => s?.name).filter(Boolean));
    const roster = visitor ? [{ ...visitor, roleTitle: '幸存者', appearance: visitor.description, bio: visitor.description }] : WASTELAND_VISITOR_POOL;
    const candidates = roster.filter((v) => !existingIds.has(v.id) && !existingNames.has(v.name));
    if (!candidates.length) return null;

    let pool = candidates;
    const hintTerms = String(roleHint || '').split(/[|,/、\s]+/).map((s) => s.trim()).filter(Boolean);
    if (hintTerms.length > 0) {
        const matched = candidates.filter((v) => {
            const hay = `${v.roleTitle || ''} ${v.bio || ''}`;
            return hintTerms.some((term) => hay.includes(term));
        });
        if (matched.length > 0) pool = matched;
    }

    const picked = pool[hashFnv1a(`pick-visitor|${seed}`) % pool.length];
    const kit = getSpriteKitById(config?.spriteKit?.id) || getSpriteKitById();
    const kitId = kit.kitId;
    const picks = kitId === 'wasteland-v3' && picked.v3Picks || picked.picks;
    const rolled = rollRecipe(kit, {
        seed: `${seed}|${picked.id}`,
        gender: picked.gender,
        appearanceText: picked.appearance || '',
        overrides: picks || {},
        paletteOverrides: picked.palette || {},
        bodyOverrides: picked.body || null,
    });
    const recipe = rolled?.recipe || {
        kitId,
        kitVersion: kit.kitVersion,
        seed: `${seed}|${picked.id}`,
        picks,
        palette: picked.palette,
        body: picked.body,
    };

    const res = applySurvivorMeet(state, config, {
        v: 1,
        op: 'survivor-meet',
        survivorId: picked.id,
        name: picked.name,
        gender: picked.gender,
        recipe,
    }, { turnId: 'visitor-spawn', ordinal: 0 });
    if (!res.ok || !res.survivor) return null;
    const surv = res.survivor;
    surv.gender = picked.gender;
    surv.roleTitle = picked.roleTitle;
    surv.bio = picked.bio;
    surv.appearance = picked.appearance;
    if (picked.abilities) surv.abilities = { ...picked.abilities };
    surv.dims.好感 = Math.max(Number(surv.dims.好感) || 0, initialFavor + (hasCornerstone(state, 'cs_wasteland_repute') ? 12 : 0));
    surv.dims.信任 = Math.max(Number(surv.dims.信任) || 0, 8);
    attachFixedSpriteDescription(surv, kitId);

    const day = state.clock?.day || 1;
    appendChronicleEntry(state, {
        id: `chr_vis_${picked.id}_d${day}`,
        kind: 'interaction',
        day,
        title: `第${day}天·新访客「${picked.name}」抵达外围`,
        overview: `${sourceNote}途中带回了流浪幸存者「${picked.name}」（${picked.roleTitle}）。`,
        details: `${picked.bio} 目前暂居营地外围（初始好感 ${surv.dims.好感}），可在成员页送礼或交谈后正式招募入营。`,
        impact: `新增可招募访客：${picked.name}（${picked.roleTitle}）`,
        participants: [picked.name],
        location: state.camp?.name || '营地外围',
        outcome: 'visitor-arrived',
        tags: ['新访客', '招募机会'],
    });
    return surv;
}

// 确定性外出规划：seed = turnId|expId
export function planExpedition(dest, squad = [], clock = { day: 1, slotIndex: 0 }, seed = 't0|exp0', kitId = 'wasteland-v3', options = {}) {
    if (!dest || typeof dest !== 'object') {
        return { ok: false, reason: 'destination-missing', nodes: [] };
    }
    const seedStr = String(seed || 't0|exp0');
    const [turnIdPart, expIdPart] = seedStr.includes('|') ? seedStr.split('|') : ['t0', seedStr];
    const rand = createPrng(`plan|${seedStr}|${dest.id}`);
    const nodeCount = Math.min(4, Math.max(2, (Number(dest.travelSlots) || 1) + 1));
    const danger = normalizeDangerLevel(dest.danger);
    const traitMods = computeRegionTraitModifiers(dest);
    const enemyChance = clamp(0.25 + danger * 0.14 + traitMods.encounterRateDelta, 0.05, 0.92);
    const baseSurvChance = Number.isFinite(dest.survivorChance) ? dest.survivorChance : 0.25;
    let survChance = clamp(baseSurvChance + traitMods.survivorChanceDelta, 0.05, 0.95);

    const opt = (options && typeof options === 'object') ? options : {};
    const state = opt.state || null;
    const hasEarlyContext = Boolean(
        state
        || opt.memberCount !== undefined
        || opt.wildCount !== undefined
        || opt.earlySurvivorPity !== undefined
        || opt.totalExpeditions !== undefined
        || opt.forceGuaranteeSurvivor === true,
    );
    let earlyPityActive = false;
    let mustGuaranteeSurvivor = false;
    if (hasEarlyContext) {
        const day = Number(clock?.day ?? state?.clock?.day) || 1;
        const memberCount = opt.memberCount !== undefined
            ? Number(opt.memberCount)
            : Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'member').length;
        const wildCount = opt.wildCount !== undefined
            ? Number(opt.wildCount)
            : Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'wild').length;
        earlyPityActive = opt.earlySurvivorPity !== undefined
            ? Boolean(opt.earlySurvivorPity)
            : (memberCount <= 3 && wildCount < 2 && day <= 8);
        if (earlyPityActive) {
            survChance = Math.max(survChance, 0.65);
        }
        const totalExp = opt.totalExpeditions !== undefined
            ? Number(opt.totalExpeditions)
            : Math.max(
                Number(state?.regions?.totalExpeditions) || 0,
                Object.keys(state?.expeditions?.byId || {}).length,
            );
        mustGuaranteeSurvivor = opt.forceGuaranteeSurvivor === true || totalExp < 2;
    }

    survChance = specialtySurvivorChance(survChance, getExpeditionPartySpecialtyBonuses(expeditionParty(state, squad)));

    const buildSurvivorNode = (index, tagSuffix = '') => {
        const sHash = hashFnv1a(`${seedStr}|surv|${index}${tagSuffix}`).toString(36).slice(0, 6);
        const survivorId = `s_${sHash}`;
        const picked = SURVIVOR_NAME_POOL[Math.floor(rand() * SURVIVOR_NAME_POOL.length) % SURVIVOR_NAME_POOL.length];
        const name = typeof picked === 'string' ? picked : picked.name;
        const gender = typeof picked === 'object' && picked?.gender ? picked.gender : 'masc';
        const kit = getSpriteKitById(kitId) || getSpriteKitById();
        const recipe = rollRecipe(kit, {
            seed: `${seedStr}|${survivorId}`,
            gender,
            appearanceText: gender === 'masc' ? '废土男性幸存者' : '废土女性幸存者',
        }).recipe;
        return {
            index,
            kind: 'survivor',
            title: `偶遇幸存者：${name}`,
            survivorId,
            survivorName: name,
            gender: gender === 'masc' ? 'male' : 'female',
            recipe,
            resolved: false,
            brief: `在${dest.name}节点#${index + 1}发现幸存者「${name}」（${survivorId}），可选择接触或绕行。`,
        };
    };

    const nodes = [];
    let hasEnemy = false;
    let hasLoot = false;
    let hasSurvivor = false;

    for (let index = 0; index < nodeCount; index += 1) {
        const roll = rand();
        let kind;
        if (index === nodeCount - 1 && !hasLoot) {
            kind = 'loot';
        } else if (index === 0 && danger >= 2 && roll < enemyChance) {
            kind = 'enemy';
        } else if (roll < enemyChance && !hasEnemy && Array.isArray(dest.enemyPool) && dest.enemyPool.length > 0) {
            kind = 'enemy';
        } else if (roll < enemyChance + survChance) {
            kind = 'survivor';
        } else {
            kind = 'loot';
        }

        if (kind === 'enemy') {
            hasEnemy = true;
            const pool = Array.isArray(dest.enemyPool) && dest.enemyPool.length ? dest.enemyPool : ['荒原掠夺者'];
            const enemyName = pool[Math.floor(rand() * pool.length) % pool.length];
            const tier = dangerToTier(danger);
            const combatId = computeExpeditionCombatId(turnIdPart, expIdPart, index);
            const rewardLoot = rollLootBundle(dest, rand, 1.15 * traitMods.victoryLootMult);
            nodes.push({
                index,
                kind: 'enemy',
                title: `遭遇敌情：${enemyName}`,
                enemyName,
                enemyTier: tier,
                danger,
                combatId,
                rewardLoot,
                resolved: false,
                outcome: null,
                brief: `在${dest.name}节点#${index + 1}遭遇${enemyName}（危险档 ${tier}，战斗ID ${combatId}）。`,
            });
        } else if (kind === 'survivor') {
            hasSurvivor = true;
            nodes.push(buildSurvivorNode(index));
        } else {
            hasLoot = true;
            const loot = rollLootBundle(dest, rand, 1);
            const lootText = Object.entries(loot).map(([k, v]) => `${k}+${v}`).join('、') || '零散补给';
            nodes.push({
                index,
                kind: 'loot',
                title: `搜刮点：${dest.name}补给`,
                loot,
                resolved: false,
                brief: `在${dest.name}节点#${index + 1}发现可搜刮物资（${lootText}）。`,
            });
        }
    }

    // 前 2 次探索必遇人 + 早期 65% 遇人独立保底掷骰（避免高遇敌率挤占遇人区间）
    let guaranteedSurvivorApplied = false;
    if (!hasSurvivor && nodes.length > 0) {
        const pityRoll = earlyPityActive ? rand() : 1;
        if (mustGuaranteeSurvivor || (earlyPityActive && pityRoll < survChance)) {
            let replaceIdx = nodes.findIndex((n, i) => n.kind === 'loot' && i < nodes.length - 1);
            if (replaceIdx < 0) replaceIdx = nodes.length >= 2 ? 0 : 0;
            const survNode = buildSurvivorNode(replaceIdx, '|pity');
            survNode.guaranteedEarly = mustGuaranteeSurvivor;
            nodes[replaceIdx] = survNode;
            hasSurvivor = true;
            guaranteedSurvivorApplied = mustGuaranteeSurvivor;
        }
    }

    return {
        ok: true,
        seed: seedStr,
        destId: dest.id,
        destName: dest.name,
        danger,
        travelSlots: Number(dest.travelSlots) || 1,
        squad: Array.isArray(squad) ? [...squad] : [],
        departedAt: { day: clock.day || 1, slotIndex: clock.slotIndex || 0 },
        effectiveEnemyChance: Math.round(enemyChance * 1000) / 1000,
        effectiveSurvivorChance: Math.round(survChance * 1000) / 1000,
        earlyPityActive,
        guaranteedSurvivorApplied,
        traitIds: traitMods.traitIds,
        nodes,
    };
}

function getSlotTotal(clock) {
    if (Number.isInteger(clock?.totalSlots)) return clock.totalSlots;
    const slot = Number.isInteger(clock?.slot) ? clock.slot : (Number(clock?.slotIndex) || 0);
    return ((Number(clock?.day) || 1) - 1) * TIME_SLOTS.length + slot;
}

function computeSquadPower(state, squadIds, getAbilityScore) {
    let total = 0;
    for (const id of squadIds) {
        const surv = state?.survivors?.byId?.[id];
        const ab = surv?.abilities || deriveDefaultAbilities(id, state?.startConfig?.seed || 'default');
        const str = (typeof getAbilityScore === 'function' ? getAbilityScore(id, 'str') : null) ?? ab.str ?? 10;
        const dex = (typeof getAbilityScore === 'function' ? getAbilityScore(id, 'dex') : null) ?? ab.dex ?? 10;
        const con = (typeof getAbilityScore === 'function' ? getAbilityScore(id, 'con') : null) ?? ab.con ?? 10;
        const woundPenalty = (surv?.wounds?.length || 0) * 6;
        total += Math.max(8, str * 1.4 + dex * 1.1 + con * 1.0 - woundPenalty);
    }
    return Math.round(total);
}

function spireArchetype(state) {
    return resolveSurvivalStarterSpec(state.protagonist || state.survivors?.byId?.lead).archetype;
}

// 出发前的后台规划和正式重放必须使用完全相同的地图与职业。
export function planDepartureSpire(state, dest, seed) {
    const archetype = spireArchetype(state);
    const spireMap = generateSpireMap({
        seed, destId: dest.id, destName: dest.name, biome: dest.biome, ring: Number(dest.ring) || 1, archetype,
    });
    return { archetype, spireMap };
}

// pendingRoom 的商品是进入房间时的独立快照，购买后只在这份快照标 sold。
export function applySpireLlmCardNames(exp, namedMap) {
    if (!namedMap || !exp?.spireMap) return false;
    const bought = new Set(exp.spireRewards?.map(tx => tx.slot?.card?.id));
    let changed = false;
    for (const node of exp.spireMap.floors.flat()) {
        if (node.kind !== 'merchant') continue;
        const room = exp.pendingRoom?.nodeId === node.id ? exp.pendingRoom.stock : null;
        node.stock.goods.forEach((good, i, goods) => {
            const live = room?.goods[i];
            const slot = good.slot;
            if (!slot.templateRandom || good.sold || live?.sold || bought.has(slot.card.id)) return;
            const updated = namedTemplateSlot(slot, namedMap[slot.card.id]);
            if (updated === slot || goods.some(other => other !== good && other.slot.name === updated.name)) return;
            good.slot = updated;
            if (live?.slot.templateRandom && live.slot.card.id === slot.card.id) live.slot = structuredClone(updated);
            changed = true;
        });
    }
    return changed;
}

// 1. expedition-depart: 主角亲征（立即进入节点流）或小队代行（登记 ETA 到期程序结算）
export function applyExpeditionDepart(state, config, op, ctx = {}) {
    if (!state.expeditions) state.expeditions = { byId: {}, ops: [] };
    ensureRegionsState(state);
    const dest = resolveDestinationById(state, config, op.destId);
    if (!dest) {
        return { ok: false, reason: 'destination-not-found', message: `未知目的地：${op.destId}` };
    }
    if (state.expeditions.byId[op.expId]) {
        return { ok: false, reason: 'expedition-already-exists', message: `外出任务 ${op.expId} 已存在` };
    }

    const squad = Array.from(new Set([op.leader, ...(Array.isArray(op.squad) ? op.squad : [])].filter(Boolean)));
    if (squad.some(id => isUnderTreatment(state.camp, id))) {
        return { ok: false, reason: 'under-treatment', message: '队中有人正在疗伤，暂时无法出发。' };
    }
    if (squad.some(id => isDetained(state.camp, id))) {
        return { ok: false, reason: 'member-detained', message: '被看管的成员不能出征。' };
    }
    const spire = op.leader === 'lead' && op.spire === true;
    if (squad.includes('lead') && Object.values(state.expeditions.byId).some(e =>
        e.status === 'active' && e.squad.includes('lead') && (spire || e.spire))) {
        return { ok: false, reason: 'member-already-on-expedition' };
    }
    // 校验出征成员状态（非 lead 的已登记角色必须是存活 member 且未在另一支在途小队）
    for (const mId of squad) {
        if (mId === 'lead') continue;
        const surv = state.survivors?.byId?.[mId];
        if (spire && (!surv || isSpireDowned(surv))) return { ok: false, reason: 'spire-member-unavailable' };
        if (surv && surv.status !== 'member') {
            return { ok: false, reason: 'expedition-non-member', message: `${surv.name} 不是营地成员，无法派遣` };
        }
        for (const existing of Object.values(state.expeditions.byId)) {
            if (existing.status === 'active' && existing.squad.includes(mId)) {
                return { ok: false, reason: 'member-already-on-expedition', message: `${mId} 已在另一支外出小队中` };
            }
        }
    }

    if (spire && op.carriedSupplies) {
        const team = state.survivors.byId.lead ? state : { survivors: { byId: { ...state.survivors.byId, lead: state.protagonist } } };
        const check = checkSpireLoad(computeExpeditionCarryState(team, { squad }), op.carriedSupplies);
        if (!check.ok) return check;
    }
    // 所有出征校验完成后才委任；旧日志未传 deputyId 时兼容原先独立委任指令。
    if (op.deputyId != null && (op.leader !== 'lead' || squad.includes(op.deputyId))) {
        return { ok: false, reason: 'invalid-deputy', message: '亲征时只能委任留守成员。' };
    }
    if (op.leader === 'lead' && op.deputyId !== undefined && (op.deputyId !== null || state.camp?.intrigue?.deputyId)) {
        const result = applyCampDeputyOp(state, config, { survivorId: op.deputyId });
        if (!result.ok) return result;
    }
    if (state.camp?.intrigue?.deputyId && squad.includes(state.camp.intrigue.deputyId)) state.camp.intrigue.deputyId = null;

    // 临时解除出征人员营地岗位（同步清理地块与施工列表，确保场地建筑派驻小人立刻消失）；
    // 先记下原岗位（生产岗 lotId 或施工岗 build:<lotId>），回营时由 restoreExpeditionPosts 复岗
    const priorPosts = {};
    for (const mId of squad) {
        const priorPost = state.camp?.assignments?.[mId];
        if (priorPost) priorPosts[mId] = priorPost;
        if (state.camp?.assignments && Object.prototype.hasOwnProperty.call(state.camp.assignments, mId)) {
            delete state.camp.assignments[mId];
        }
        for (const lot of Object.values(state.camp?.lots || {})) {
            if (!lot) continue;
            if (Array.isArray(lot.workers)) lot.workers = lot.workers.filter((id) => id !== mId);
            if (Array.isArray(lot.buildWorkers)) lot.buildWorkers = lot.buildWorkers.filter((id) => id !== mId);
            if (lot.project && Array.isArray(lot.project.workers)) {
                lot.project.workers = lot.project.workers.filter((id) => id !== mId);
            }
        }
    }

    // 稳定种子：优先使用 op.seed 或 sessionId|expId，严禁依赖在草稿预览（pending-draft）与落盘（UUID）之间会变化的 ctx.turnId，
    // 彻底消除长线批量提交后远征节点/combatId/掉落/访客重摇引发的状态回档！
    const seedPrefix = op.seed
        ? String(op.seed)
        : (ctx.sessionId ? `${ctx.sessionId}|${op.expId}` : `${ctx.turnId || 't0'}|${op.expId}`);
    const seed = seedPrefix;
    const plan = spire ? null : planExpedition(dest, squad, state.clock, seed, config?.spriteKit?.id, { state });
    const isDelegated = op.leader !== 'lead';
    const nowSlot = getSlotTotal(state.clock);
    const rawTravelSlots = Math.max(1, Number(dest.travelSlots) || 1);
    const travelMult = Number(state.camp?.initialTerrain?.bonuses?.expeditionTravelMult) || 1;
    const effectiveTravelSlots = travelMult < 1
        ? Math.max(1, Math.round(rawTravelSlots * travelMult))
        : rawTravelSlots;
    const etaSlot = nowSlot + effectiveTravelSlots;

    const record = {
        expId: op.expId,
        destId: dest.id,
        destName: dest.name,
        destDescription: String(dest.description || '').trim(),
        questId: dest.questId || null,
        questTitle: String(dest.questTitle || '').trim(),
        questKind: String(dest.questKind || '').trim(),
        questShortLabel: String(dest.questShortLabel || '').trim(),
        victimName: String(dest.victimName || '').trim(),
        questSummary: String(dest.questSummary || '').trim(),
        questClues: Array.isArray(dest.cluesLog) ? dest.cluesLog.slice(0, 6) : [],
        isQuestRescue: Boolean(dest.isQuestRescue || dest.questId),
        leader: op.leader,
        squad,
        priorPosts,
        mode: isDelegated ? 'delegated' : 'led',
        status: 'active', // 'active' | 'returned' | 'failed'
        seed,
        departedTurnId: ctx.turnId || 't0',
        departedOrdinal: Number.isInteger(ctx.ordinal) ? ctx.ordinal : 0,
        lastStoryTurnId: null,
        storyTurns: 0,
        elapsedSlots: 0,
        departedSlot: nowSlot,
        etaSlot,
        travelSlots: effectiveTravelSlots,
        ring: Number(dest.ring) || 1,
        traitIds: Array.isArray(dest.traitIds) ? dest.traitIds.slice() : [],
        currentNodeIndex: 0,
        nodes: plan?.nodes || [],
        ...(op.carriedSupplies ? { broughtSupplies: { ...op.carriedSupplies } } : {}),
        collectedLoot: {},
        pendingEncounter: null,
        summary: '',
    };

    if (spire) {
        // 旧剧本可能只有主角档案而没有成员记录，参战前补入同一伤亡名册。
        if (!state.survivors.byId.lead) ensureSurvivorRecord(state, 'lead', { ...state.protagonist, status: 'member' });
        Object.assign(record, {
            spire: true, spireMap: planDepartureSpire(state, dest, seed).spireMap,
            currentFloor: 0, currentNodeId: null, currentNodeIndex: -1, bagLoot: {}, bagItems: [],
            pendingStory: null, pendingAmbush: null, pendingRoom: null, spireRewards: [],
        });
        const naming = config?.spireCardNames;
        if (naming?.seed === seed && naming.destId === dest.id) applySpireLlmCardNames(record, naming.cards);
        if (op.spireStories) {
            const rooms = record.spireMap.floors.flat().filter(n => n.kind === 'event');
            op.spireStories.slice(0, rooms.length).forEach((story, i) => { rooms[i].story = story; });
        }
    }

    if (op.pregenEnemies) {
        for (const node of expeditionEnemyNodes(record)) {
            const enemies = op.pregenEnemies[enemyNodeId(node)];
            if (enemies) node.enemies = enemies;
        }
    }

    // 若为主角亲征且首节点是 enemy，立即准备本地遭遇战上下文（附带助战成员 skill-character）
    if (!isDelegated && record.nodes[0]?.kind === 'enemy') {
        record.pendingEncounter = buildEncounterContext(state, record, record.nodes[0]);
    }

    state.expeditions.byId[op.expId] = record;
    state.expeditions.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    if (!isDelegated && record.nodes[0]) {
        state.pendingBriefLines.push(record.nodes[0].brief);
    } else if (isDelegated) {
        state.pendingBriefLines.push(`外派小队（${squad.join('、')}）已出发前往${dest.name}，预计 ${dest.travelSlots} 段后归队。`);
    }

    return { ok: true, expedition: record };
}

export function buildEncounterContext(state, expedition, node) {
    const allies = [];
    for (const mId of expedition.squad || []) {
        if (mId === 'lead') continue;
        const surv = state?.survivors?.byId?.[mId];
        if (!surv || surv.status !== 'member' || (expedition.spire && isSpireDowned(surv))) continue;
        const built = buildSurvivorSkillCharacter(surv);
        if (built.ok) allies.push(built.profile);
    }
    return {
        expId: expedition.expId,
        destId: expedition.destId,
        destName: expedition.destName,
        nodeIndex: node.index,
        combatId: node.combatId,
        enemyName: node.enemyName,
        enemyTier: node.enemyTier,
        danger: node.danger,
        allies,
        resolved: false,
    };
}

export function activeSpire(state) {
    return Object.values(state.expeditions.byId).find(e => e.spire && e.status === 'active');
}

// 先校验整批，再一次变更行囊；任何失败都不推进物品序号。
export function packStoryItems(state, exp, items = [], resources = {}) {
    if (exp && (items.length || Object.keys(resources).length)) {
        const check = checkSpireLoad(computeExpeditionCarryState(state, exp), resources, items);
        if (!check.ok) return check;
        for (const [key, amount] of Object.entries(resources)) exp.bagLoot[key] = (exp.bagLoot[key] || 0) + amount;
    }
    const owner = exp || state.protagonist;
    const bag = owner.bagItems ??= [];
    for (const raw of items) {
        const item = typeof raw === 'string' ? { name: raw } : raw;
        owner.itemSeq = (owner.itemSeq || 0) + 1;
        const id = item.id || `${exp?.expId || 'lead'}_item_${owner.itemSeq}`;
        bag.push({ ...item, id });
    }
    return { ok: true };
}

function finishSpire(state, config, exp, outcome, note) {
    if (outcome !== 'failed') {
        packStoryItems(state, null, exp.bagItems.filter(item => !item.reward));
        for (const item of exp.bagItems) {
            if (item.reward) exp.spireRewards.push({ id: `return_${exp.spireRewards.length}`, slot: item.reward });
        }
    }
    exp.pendingRoom = null;
    const bonusLoot = outcome === 'failed' ? {} : exp.bagLoot;
    exp.bagLoot = {};
    exp.bagItems = [];
    exp.pendingStory = null;
    exp.pendingAmbush = null;
    rallyAwayCampRaid(state);
    return settleLedExpeditionReturn(state, config, exp, { outcome, returnNote: note, bonusLoot });
}

function checkSpireLoss(state, exp) {
    const loss = evaluateSpireGameOver(state, exp);
    if (!loss.gameOver) return false;
    state.gameOver = loss;
    state.camp.gameOver = { ...loss, title: '荒野绝响' };
    exp.status = 'failed';
    clearReturnedDeputy(state, exp);
    exp.summary = loss.summary;
    exp.pendingEncounter = null;
    state.pendingBriefLines.push(loss.summary);
    return true;
}

function resolveSpireRoom(state, exp, node) {
    node.resolved = true;
    const target = shouldTriggerSpirePrefetch(exp);
    if (target) exp.prefetch = { ...target, fingerprint: computeSpireTeamFingerprint(state, exp) };
}

function spireEnemy(exp, node, combat) {
    const elite = node.kind === 'elite';
    const enemyName = combat?.enemyName || (elite ? '重装掠夺者' : '荒原游荡者');
    const enemyTier = combat?.enemyTier || (elite ? 'elite' : 'normal');
    const danger = { normal: 2, elite: 3, boss: 4 }[enemyTier] || 1;
    const combatId = `spire_${computeExpeditionCombatId(`${exp.seed}|${node.id}`, exp.expId, node.index)}`;
    return { index: node.index, combatId, enemyName, enemyTier, danger };
}

function spireEncounter(state, exp, node, combat = null) {
    const enemy = spireEnemy(exp, node, combat);
    return { ...buildEncounterContext(state, exp, enemy),
        nodeId: node.id, threat: node.threat || enemy.danger * 10 };
}

function expeditionEnemyNodes({ spireMap, nodes }) {
    return spireMap ? spireMap.floors.flat().filter(n => n.threat) : nodes.filter(n => n.kind === 'enemy');
}

const enemyNodeId = node => node.id ?? `n${node.index}`;

// 只规划确定的遭遇；剧情战和撤离伏击尚未发生。尖塔走到第 N 层时路线索引为 N-1。
export function departureEnemyGroups({ op, state, config, dest, seed, spireMap }) {
    const plan = spireMap ? { spireMap } : planExpedition(dest, [...new Set([op.leader, ...op.squad])],
        state.clock, seed, config?.spriteKit?.id, { state });
    const nodes = expeditionEnemyNodes(plan);
    const groups = [[], [], []];
    const ring = Number(dest.ring);
    const biome = spireMap?.biome || dest.biome || state.camp.biome || 'urban_ruin';
    nodes.forEach((node, i) => {
        const group = spireMap ? (node.floor <= 4 ? 0 : node.floor <= 7 ? 1 : 2)
            : Math.floor(i * Math.min(3, nodes.length) / nodes.length);
        const enemy = spireMap ? spireEnemy({ seed, expId: op.expId }, { ...node, index: node.floor - 1 }) : node;
        groups[group].push({ nodeId: enemyNodeId(node), encounterTitle: node.title, combatId: enemy.combatId,
            enemyName: enemy.enemyName, enemyThreat: node.threat || 18, ring: [1, 2, 3].includes(ring) ? ring : 1, biome });
    });
    return groups;
}

// 战术生命可以恢复，但休整和战报不能冲销已记入档案的伤势。
function updateSpireHealth(member, deltaRatio, vitals) {
    const maxHp = vitals?.maxHp ?? (member.maxHp > 0 ? member.maxHp : 100);
    const before = member.hp ?? maxHp * (1 - (Number(member.injury) || 0) / 100);
    member.maxHp = maxHp;
    member.hp = clamp(vitals?.hp ?? Math.round(before + maxHp * deltaRatio), 0, maxHp);
    const injury = clamp(Math.round((1 - member.hp / maxHp) * 100), 0, 100);
    member.injury = Math.max(member.injury || 0, injury);
}

function moveSpire(state, config, exp, op, advanceSlot) {
    const load = computeExpeditionCarryState(state, exp);
    if (load.overloaded) return { ok: false, reason: 'overweight', message: SPIRE_LOAD_LIMIT };
    // 从下一行取候选，而非按外部传入的层数跳转。nodes 仅保存实际走过的路线。
    const candidate = exp.spireMap.floors[exp.currentFloor]?.find(n => n.id === op.nodeId);
    if (!candidate || (exp.currentNodeId && !candidate.prevIds.includes(exp.currentNodeId))) {
        return { ok: false, reason: 'spire-invalid-edge' };
    }
    const node = { ...candidate, index: exp.currentFloor, resolved: false, optionId: op.optionId || null };
    exp.nodes.push(node);
    exp.currentNodeId = node.id;
    exp.currentNodeIndex = node.index;
    exp.currentFloor = node.floor;
    if (node.floor % 2 === 0) advanceSlot();
    if (checkSpireLoss(state, exp)) return { ok: true };
    if (node.kind !== 'rest') {
        const factor = { heavy: 1.25, strained: 1.6 }[load.status] || 1;
        for (const member of expeditionParty(state, exp.squad)) {
            if (isSpireDowned(member)) continue;
            adjustSurvivorVitals(member, {
                staminaDelta: -Math.round((node.threat ? 10 : 7) * factor), energyDelta: node.threat ? -6 : -4,
            });
        }
    }
    if (node.threat) {
        exp.pendingEncounter = spireEncounter(state, exp, node);
    } else if (node.kind === 'story' || node.kind === 'story-finale') {
        const fingerprint = computeSpireTeamFingerprint(state, exp);
        exp.pendingStory = { nodeId: node.id, floor: node.floor, fingerprint,
            stale: isSpirePrefetchStale(exp.prefetch?.fingerprint, fingerprint) };
    } else {
        const room = exp.pendingRoom = { nodeId: node.id, kind: node.kind };
        if (node.kind === 'scavenge') {
            const dest = resolveDestinationById(state, config, exp.destId);
            const rng = createPrng(`spire-loot|${exp.seed}|${node.id}`);
            const loot = rollLootBundle(dest, rng, node.floor > 5 ? 1.3 : 1);
            if (!Object.keys(loot).length) loot.scrap = 2;
            room.finds = Object.entries(loot).map(([key, count]) => ({ key, count }));
            if (rng() < 0.45) {
                const kind = rng() < 0.5 ? 'keepsake' : 'weapon';
                room.finds.push({ item: spireBagItem(spireReward(kind, `${exp.seed}|${node.id}`, 0, 'common')) });
            }
            room.points = 20 + Math.floor(rng() * 11);
            exp.spireRewards.push({ id: node.id, points: room.points });
        } else if (node.kind === 'merchant') {
            room.stock = structuredClone(node.stock);
        } else if (node.kind === 'event') {
            room.eventId = node.eventId;
            if (node.story) room.story = node.story;
        }
    }
    return { ok: true, node };
}

function applySpireRoomEffect(state, exp, node, effect, items = []) {
    const lead = state.survivors.byId.lead;
    if ((lead.stamina ?? 100) < effect.stamina || 100 - (lead.injury || 0) <= effect.hp) {
        return { ok: false, reason: 'spire-exhausted', message: '体力或生命不足' };
    }
    const slot = effect.reward && spireReward(effect.reward, `${exp.seed}|${node.id}`, 0, effect.rarity || 'rare', spireArchetype(state));
    const item = spireBagItem(slot);
    const gains = [...items, ...(effect.bagItems || []).map(id => ({ name: getRecipe(id)?.name || id, kind: 'item', recipeId: id }))];
    if (item) gains.push(item);
    if (gains.length || effect.resources) {
        const packed = packStoryItems(state, exp, gains, effect.resources);
        if (!packed.ok) return packed;
    }
    if (effect.hp) updateSpireHealth(lead, -effect.hp / 100);
    if (effect.stamina) adjustSurvivorVitals(lead, { staminaDelta: -effect.stamina });
    if (effect.points || slot?.kind === 'card') (exp.spireRewards ??= []).push({
        id: node.id, floor: node.floor, points: effect.points, slot: item ? null : slot,
    });
    return { ok: true, text: [effect.text, slot?.name, effect.points && `生存积分 +${effect.points}`].filter(Boolean).join(' · ') };
}

function settleSpireStory(state, config, exp, op, advanceSlot) {
    if (exp.pendingStory?.nodeId !== op.nodeId) return { ok: false, reason: 'spire-story-mismatch' };
    const node = exp.nodes[exp.currentNodeIndex];
    const { effects = {}, cost = {} } = op.settlement || {};
    const resources = { ...op.resources };
    const payment = { ...cost };
    for (const [key, delta] of Object.entries(effects.resources || {})) {
        const target = delta > 0 ? resources : payment;
        target[key] = (target[key] || 0) + Math.abs(delta);
    }
    // 和正文消耗一样只动本趟行囊。先在副本支付，超重或体力不足不扣账。
    let bag = exp;
    if (Object.keys(payment).length) {
        bag = { ...exp, bagLoot: { ...exp.bagLoot } };
        const paid = discardSpire(bag, { resources: payment });
        if (!paid.ok) return { ...paid, message: '行囊物资不足' };
    }
    const check = applySpireRoomEffect(state, bag, node, { ...effects, text: op.outcomeText, resources }, op.items);
    if (!check.ok) return check;
    if (bag !== exp) Object.assign(exp, bag);
    exp.pendingStory = null;
    advanceSlot();
    if (checkSpireLoss(state, exp)) return { ok: true };
    node.outcomeText = check.text;
    if (node.outcomeText) (exp.storyLogs ??= []).push(node.outcomeText);
    if (op.combat) {
        exp.pendingEncounter = spireEncounter(state, exp, node, op.combat);
    } else {
        resolveSpireRoom(state, exp, node);
        if (node.floor === 10) return finishSpire(state, config, exp, 'returned', node.outcomeText);
    }
    return { ok: true, node };
}

function extractSpire(state, config, exp, mode) {
    const attempt = mode === 'attempt';
    if (attempt === Boolean(exp.pendingAmbush)) return { ok: false, reason: 'spire-ambush-mismatch' };
    exp.pendingStory = null;
    const risk = exp.pendingAmbush || computeExtractionAmbushChance(state, exp);
    if (attempt) {
        const cover = risk.factors.find(f => f.itemId)?.itemId;
        if (cover) {
            const bag = exp.broughtSupplies?.[cover] ? exp.broughtSupplies : exp.tacticalBag;
            bag[cover]--;
        }
    }
    const result = resolveSpireExtractionRoll(exp.seed, exp, risk.chance, { useDecoyDrop: mode === 'decoy-drop' });
    if (attempt && result.ambushed) {
        exp.pendingAmbush = { ...risk, roll: result.roll, enemyName: result.pendingEncounter.enemyName };
        return { ok: true };
    }
    exp.pendingAmbush = null;
    if (result.pendingEncounter) {
        const encounter = result.pendingEncounter;
        exp.pendingEncounter = { ...encounter, ...buildEncounterContext(state, exp, { ...encounter, index: encounter.nodeIndex }) };
        return { ok: true };
    }
    exp.bagLoot = result.bagLoot;
    exp.droppedLoot = result.dropped;
    return finishSpire(state, config, exp, 'retreated');
}

function discardSpire(exp, { resources = {}, itemIds = [], index, id }) {
    const entries = Object.entries(resources);
    const indexes = new Set(index === undefined ? [] : [index]);
    const supplies = [];
    for (const key of id ? [...itemIds, id] : itemIds) {
        const [source, resource] = key.split(':');
        if (['broughtSupplies', 'tacticalBag'].includes(source) && resource) supplies.push([source, resource]);
        else indexes.add(exp.bagItems.findIndex(item => item.id === key));
    }
    if (entries.some(([key, n]) => !(n > 0 && n <= exp.bagLoot[key]))
        || [...indexes].some(i => !Number.isInteger(i) || !exp.bagItems[i])
        || supplies.some(([source, key]) => !(exp[source]?.[key] > 0))) {
        return { ok: false, reason: 'spire-insufficient-loot' };
    }
    for (const [source, key] of supplies) if (!--exp[source][key]) delete exp[source][key];
    for (const [key, count] of entries) {
        exp.bagLoot[key] -= count;
        if (!exp.bagLoot[key]) delete exp.bagLoot[key];
    }
    exp.bagItems = exp.bagItems.filter((_, i) => !indexes.has(i));
    return { ok: true };
}

function takeFind(state, exp, find) {
    if (!find || find.taken) return { ok: false, reason: 'spire-find-missing' };
    const result = find.item ? packStoryItems(state, exp, [find.item])
        : packStoryItems(state, exp, [], { [find.key]: find.count });
    if (result.ok) find.taken = true;
    return result;
}

// optionId 是当前节点的交互；只有首次沿边进入节点才推进时钟、扣除行进消耗。
function chooseSpireRoom(state, config, exp, { nodeId, optionId }, advanceSlot) {
    const invalid = { ok: false, reason: 'spire-invalid-choice' };
    if (!optionId || exp.currentNodeId !== nodeId) return invalid;
    const node = exp.nodes[exp.currentNodeIndex];
    if (exp.pendingStory && optionId === 'emergency') {
        const used = new Set(exp.spireMap.floors.flat().map(n => n.eventId));
        const eventId = drawSpireEvents(exp.seed).find(i => !used.has(i));
        exp.spireMap.floors[node.index][0].eventId = eventId;
        exp.pendingRoom = { kind: 'event', nodeId, eventId };
        exp.pendingStory = null;
        return { ok: true };
    }
    const room = exp.pendingRoom;
    if (!room || room.nodeId !== nodeId) return invalid;
    const party = expeditionParty(state, exp.squad).filter(m => !isSpireDowned(m));
    const [action, value] = optionId.split(':');
    const index = Number(value);
    const validIndex = Number.isInteger(index) && index >= 0;
    const reward = tx => (exp.spireRewards ??= []).push({
        id: action === 'buy' ? `${node.id}_${index}` : node.id, floor: node.floor, ...tx,
    });
    if (room.result) {
        if (action !== 'continue') return invalid;
        node.outcomeText = room.result;
        (exp.storyLogs ??= []).push(room.result);
    } else if (room.kind === 'rest') {
        if (action === 'rest') {
            for (const member of party) {
                updateSpireHealth(member, 0.3);
                adjustSurvivorVitals(member, { staminaDelta: 20, energyDelta: 15 });
            }
        } else if (action === 'upgrade' && validIndex) reward({ action, index });
        else return invalid;
    } else if (room.kind === 'merchant' && action !== 'leave') {
        const { stock } = room;
        if (action === 'purge' && validIndex) {
            if (stock.purgeUsed) return { ok: false, reason: 'spire-purge-used' };
            stock.purgeUsed = true;
            reward({ action, index, cost: stock.purgePrice });
        } else {
            const good = stock.goods[index];
            if (action !== 'buy' || !good || good.sold) return invalid;
            const item = spireBagItem(good.slot);
            if (item) {
                const packed = packStoryItems(state, exp, [item]);
                if (!packed.ok) return packed;
            }
            reward({ cost: good.price, slot: good.slot });
            good.sold = true;
        }
        return { ok: true };
    } else if (room.kind === 'scavenge' && action !== 'leave') {
        if (action === 'take') return takeFind(state, exp, room.finds[index]);
        if (action !== 'take-all') return invalid;
        for (const find of room.finds) if (!find.taken) takeFind(state, exp, find);
        return { ok: true };
    } else if (room.kind === 'scout' || room.kind === 'event') {
        if (action === 'mark' && room.kind === 'scout') {
            exp.scouted = exp.scoutAdvantage = true;
            room.result = '巡逻空隙已标记 · 退路 −6% · 下战先手';
            return { ok: true };
        }
        const seed = `${exp.seed}|${node.id}`;
        const effect = room.kind === 'scout'
            ? action === 'cache' && { resources: { food: 1 }, points: 18, text: '暗格里还剩一份口粮。' }
            : action === 'avoid' ? { text: '你沿原路绕过了这里。' }
                : action === 'event' && resolveSpireEvent(state, party, room.eventId, index, seed, room.story);
        if (!effect) return invalid;
        const result = applySpireRoomEffect(state, exp, node, effect);
        if (!result.ok) return result;
        room.result = result.text;
        if (effect.rescue) {
            const wild = Object.values(state.survivors.byId).filter(s => s.status === 'wild').length;
            const visitor = wild < 2 && spawnWastelandVisitor(state, config, {
                seed: `spire-rescue|${seed}`, sourceNote: `「${exp.destName}」第${node.floor}层营救`, initialFavor: 16,
            });
            if (visitor) exp._visitorMet = true;
            room.result += visitor ? ` · ${visitor.name}（${visitor.roleTitle}）抵达营地外围` : ' · 对方已脱险，另寻落脚点';
        }
        room.gains = effect.resources;
        return { ok: true };
    } else if (action !== 'leave') return invalid;
    exp.pendingRoom = null;
    if (node.kind.startsWith('story')) {
        advanceSlot();
        if (checkSpireLoss(state, exp)) return { ok: true };
    }
    resolveSpireRoom(state, exp, node);
    if (node.floor === 10) return finishSpire(state, config, exp, 'returned', node.outcomeText);
    return { ok: true, node };
}

// 每趟亲征只有两间剧情房，轮次随存档跨远征延续，与营地事件无关。
function spireMajorThreshold(state, round = 'first') {
    return createSeededRng(`${state.startConfig?.seed || 'default'}|spire-major|${round}`).int(2, 3);
}

export function spireMajorDue(state) {
    const { storyCount = 0, storyThreshold = spireMajorThreshold(state) } = state.expeditions;
    return storyCount >= storyThreshold;
}

export function applySpireOp(state, config, op, advanceSlot) {
    const exp = state.expeditions.byId[op.expId];
    if (!exp?.spire || exp.status !== 'active') return { ok: false, reason: 'spire-not-active' };
    if (op.op === 'spire-story-spawn' || op.op === 'spire-story-demote') {
        const target = exp.prefetch;
        if (target?.targetNodeId !== op.nodeId || exp.currentFloor > target.targetFloor
            || (exp.currentFloor === target.targetFloor && exp.pendingStory?.nodeId !== op.nodeId)) {
            return { ok: false, reason: 'spire-story-mismatch' };
        }
        const trips = state.expeditions;
        if (op.op === 'spire-story-demote') {
            if (!target.event) return { ok: false, reason: 'spire-story-mismatch' };
            if (target.event.important) {
                delete target.event.important;
                trips.storyCount++;
            }
            return { ok: true };
        }
        // 剧情题目与预取目标同寿命；晚于入房的回包也只写该房间，不触发移动或结算。
        if (target.event) return { ok: true };
        target.event = structuredClone(op);
        // 旧题没有档位，重放时不补计；同一房间只在首次落题推进。
        if (op.important) {
            trips.storyCount = 0;
            trips.storyThreshold = spireMajorThreshold(state, `${exp.expId}|${op.nodeId}`);
        } else if (op.important === false) {
            trips.storyCount = (trips.storyCount ?? 0) + 1;
            trips.storyThreshold ??= spireMajorThreshold(state);
        }
        return { ok: true };
    }
    if (op.op === 'spire-discard' && !exp.pendingAmbush && !exp.pendingEncounter) return discardSpire(exp, op);
    if (op.op === 'spire-move' && op.optionId) return chooseSpireRoom(state, config, exp, op, advanceSlot);
    // 入层推进时段可同时进入房间并收到告急。回援放弃未完成的房间，不跳过遭遇战或撤离风险。
    if (op.op === 'spire-extract' && op.mode === 'attempt' && !exp.pendingEncounter && !exp.pendingAmbush
        && (exp.pendingRoom || exp.pendingStory) && listAwayAlerts(state).some(a => a.expId === exp.expId)) {
        exp.pendingRoom = null;
        return extractSpire(state, config, exp, op.mode);
    }
    if (exp.pendingRoom || exp.pendingEncounter || (exp.pendingStory && op.op !== 'spire-story-settle')
        || (exp.pendingAmbush && op.op !== 'spire-extract')) return { ok: false, reason: 'spire-pending' };
    switch (op.op) {
        case 'spire-move': return moveSpire(state, config, exp, op, advanceSlot);
        case 'spire-story-settle': return settleSpireStory(state, config, exp, op, advanceSlot);
        case 'spire-extract': return extractSpire(state, config, exp, op.mode);
        default: return { ok: false, reason: 'unknown-op' };
    }
}

function advanceExpeditionNode(state, expedition, config = null) {
    expedition.pendingEncounter = null;
    const nextIdx = expedition.currentNodeIndex + 1;
    if (nextIdx >= expedition.nodes.length) {
        expedition.status = 'returned';
        const dest = resolveDestinationById(state, config, expedition.destId);
        const bonuses = getExpeditionPartySpecialtyBonuses(expeditionParty(state, expedition.squad));
        finalizeExpeditionRegionRewards(state, config, expedition, dest, bonuses, { isLed: true, succeeded: true });
        expedition.summary = `完成${expedition.destName}探索并安全归队。${specialtyBrief(bonuses)}`;
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(expedition.summary);
        restoreExpeditionPosts(state, config, expedition);
        tryResolveQuestByExpedition(state, config, expedition, { victory: true });
        return;
    }
    expedition.currentNodeIndex = nextIdx;
    const nextNode = expedition.nodes[nextIdx];
    if (nextNode?.kind === 'enemy') {
        expedition.pendingEncounter = buildEncounterContext(state, expedition, nextNode);
    }
    if (nextNode?.brief) {
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(nextNode.brief);
    }
}

// 2. expedition-choice: 推进主角亲征中的节点选择（loot / survivor / enemy 绕行或迎战）
export function applyExpeditionChoice(state, config, op, ctx = {}) {
    const exp = state.expeditions?.byId?.[op.expId];
    if (!exp) return { ok: false, reason: 'expedition-not-found', message: `外出任务不存在：${op.expId}` };
    if (exp.status !== 'active') return { ok: false, reason: 'expedition-not-active', message: '该探索任务已结束' };
    if (exp.mode !== 'led') return { ok: false, reason: 'expedition-is-delegated', message: '小队代行任务到点自动结算，不支持手动节点选择' };
    if (exp.spire) return { ok: false, reason: 'spire-move-required' };
    if (op.index !== exp.currentNodeIndex) {
        return { ok: false, reason: 'expedition-node-mismatch', message: `当前节点为 #${exp.currentNodeIndex}，请求为 #${op.index}` };
    }

    const node = exp.nodes[op.index];
    if (!node || node.resolved) return { ok: false, reason: 'node-already-resolved' };

    const choice = String(op.choice || '').trim();
    if (node.kind === 'loot') {
        if (choice !== 'skip') {
            const bonuses = getExpeditionPartySpecialtyBonuses(expeditionParty(state, exp.squad));
            for (const [resId, raw] of Object.entries(node.loot || {})) {
                const amt = specialtyScavengeAmount(raw, resId, bonuses);
                const mappedKey = resolveLootResourceKey(state.camp, config, resId);
                applyResourceChange(state.camp, config, mappedKey, amt);
                exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + amt;
            }
        }
        node.resolved = true;
        node.choice = choice;
        advanceExpeditionNode(state, exp, config);
    } else if (node.kind === 'survivor') {
        if (choice !== 'ignore' && choice !== 'skip') {
            applySurvivorMeet(state, config, {
                v: 1,
                op: 'survivor-meet',
                survivorId: node.survivorId,
                name: node.survivorName,
                gender: node.gender,
                recipe: node.recipe,
            }, ctx);
        }
        node.resolved = true;
        node.choice = choice;
        advanceExpeditionNode(state, exp, config);
    } else if (node.kind === 'enemy') {
        if (choice === 'flee' || choice === 'bypass') {
            node.resolved = true;
            node.choice = choice;
            node.outcome = 'flee';
            advanceExpeditionNode(state, exp, config);
        } else {
            // 迎战：保持 pendingEncounter 等待本地战斗战报 combat-report 回执
            exp.pendingEncounter = buildEncounterContext(state, exp, node);
            node.choice = choice;
        }
    }

    state.expeditions.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, expedition: exp, node };
}

function pickBestSquadActorForStat(state, exp, stat, getAbilityScore = null) {
    const squadIds = Array.isArray(exp.squad) && exp.squad.length ? exp.squad : [exp.leader || 'lead'];
    let best = null;
    for (const id of squadIds) {
        const surv = state?.survivors?.byId?.[id] || null;
        if (surv && surv.status === 'dead') continue;
        let score = null;
        if (typeof getAbilityScore === 'function') {
            const v = Number(getAbilityScore(id, stat));
            if (Number.isFinite(v) && v >= 1 && v <= 30) score = Math.round(v);
        }
        if (score === null) {
            if (id === 'lead') {
                score = resolveProtagonistStatScore(state, stat, getAbilityScore);
            } else if (surv?.abilities && Number.isFinite(Number(surv.abilities[stat]))) {
                score = Math.round(Number(surv.abilities[stat]));
            } else {
                const derived = deriveDefaultAbilities(id, exp.seed || state?.startConfig?.seed || 'default');
                score = Number(derived?.[stat]) || 10;
            }
        }
        const vitalMod = surv ? (Number(getSurvivorVitalTier(surv).checkMod) || 0) : 0;
        const effective = score + vitalMod * 2;
        if (!best || effective > best.effective) {
            best = {
                id,
                name: surv?.name || (id === 'lead' ? '主角' : id),
                score,
                vitalMod,
                effective,
                survivor: surv,
            };
        }
    }
    return best || { id: 'lead', name: state?.survivors?.byId?.lead?.name || '主角', score: 11, vitalMod: 0, effective: 11, survivor: state?.survivors?.byId?.lead || null };
}

// 2b. expedition-quick-step: 纯程序确定性单步探索推进（零大模型等待）
// - 按小队成员对应属性调用 camp-skill-check 掷骰，确定性推进 1 个探索节点；
// - 即时结算拾荒物资、风险、体精消耗与遭遇摘要，写入 exp.lastQuickStepResult / exp.stepHistory / state.chronicles；
// - 若当前节点为未解决敌情且非强行突围（action !== 'breakout'），标注 encounterKind: 'combat' 并挂出 encounter 供前端一键进卡牌战或强行突围；
// - 若推进至终点节点，自动完成探索、结算带回物资、归队复岗并写回探索纪要。
export function applyExpeditionQuickStep(state, config, op, ctx = {}) {
    const targetId = String(op?.expeditionId || op?.expId || '').trim();
    const exp = state?.expeditions?.byId?.[targetId];
    if (!exp) return { ok: false, reason: 'expedition-not-found', message: `外出任务不存在：${targetId}` };
    if (exp.status !== 'active') return { ok: false, reason: 'expedition-not-active', message: '该探索任务已结束' };
    if (exp.spire) return { ok: false, reason: 'spire-move-required' };
    if (!Array.isArray(exp.nodes) || exp.nodes.length === 0) {
        return { ok: false, reason: 'expedition-no-nodes', message: '该探索任务缺少可推进节点' };
    }

    const resDefs = getResourceDefsMap(config);
    const dest = resolveDestinationById(state, config, exp.destId);
    const traitMods = computeRegionTraitModifiers(dest);
    const danger = normalizeDangerLevel(dest?.danger ?? exp.danger ?? 1);
    const action = String(op?.action || 'step').trim();

    if (!Array.isArray(exp.stepHistory)) exp.stepHistory = [];
    if (!exp.collectedLoot || typeof exp.collectedLoot !== 'object') exp.collectedLoot = {};

    const nodeIndex = Math.max(0, Math.min(exp.nodes.length - 1, Number(exp.currentNodeIndex) || 0));
    const node = exp.nodes[nodeIndex];
    const stepSeq = exp.stepHistory.length + 1;
    const day = Number(state.clock?.day) || 1;
    const slotName = state.clock?.slotName || '白天';
    const seedBase = `${ctx.sessionId || state.startConfig?.seed || 'default'}|qstep|${exp.seed || exp.expId}|n${nodeIndex}|s${stepSeq}|${action}`;
    const rand = createPrng(seedBase);

    let stat = 'wis';
    let dc = 9 + danger * 2;
    if (node.kind === 'survivor') {
        stat = 'cha';
    } else if (node.kind === 'enemy') {
        stat = action === 'breakout' ? 'dex' : 'wis';
        dc = (action === 'breakout' ? 10 : 9) + danger * 2;
    }

    const actor = pickBestSquadActorForStat(state, exp, stat, ctx.getAbilityScore || null);
    const party = expeditionParty(state, exp.squad);
    const bonuses = getExpeditionPartySpecialtyBonuses(party);
    const checkRes = runCampSkillCheck({
        party,
        stat,
        dc,
        score: actor.score,
        bonus: actor.vitalMod,
        seed: seedBase,
    });

    const lootGained = {};
    const riskNotes = [];
    let vitalsCost = { stamina: -5, energy: -4 };
    let encounterKind = node.kind === 'enemy' ? 'combat' : (node.kind === 'survivor' ? 'survivor' : 'loot');
    let combatEncounter = null;
    let shouldAdvance = false;
    let summary = '';

    const grantLoot = (bundle) => {
        for (const [resId, rawAmt] of Object.entries(bundle || {})) {
            const amt = specialtyScavengeAmount(Math.round(Number(rawAmt) || 0), resId, bonuses);
            if (amt <= 0) continue;
            const mappedKey = resolveLootResourceKey(state.camp, config, resId);
            applyResourceChange(state.camp, config, mappedKey, amt);
            exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + amt;
            lootGained[mappedKey] = (lootGained[mappedKey] || 0) + amt;
        }
    };

    const formatLootStr = (map) => Object.entries(map || {})
        .map(([id, amt]) => `${resDefs.get(id)?.name || id}+${amt}`)
        .join('、');

    if (node.kind === 'enemy' && !node.resolved && action !== 'breakout') {
        encounterKind = 'combat';
        combatEncounter = buildEncounterContext(state, exp, node);
        exp.pendingEncounter = combatEncounter;
        vitalsCost = { stamina: -4, energy: -4 };
        if (checkRes.passed) {
            riskNotes.push(`${actor.name}提前察觉敌踪（${checkRes.outcomeBadge}），抢占先手有利位置`);
            summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 遇敌警报】${actor.name}在「${exp.destName}」侦察到${node.enemyName}（${checkRes.outcomeBadge}），已抢占先手，可选择一键进卡牌战或强行突围。`;
        } else {
            riskNotes.push(`遭遇${node.enemyName}正面拦路，需立即决断迎战或强行突围`);
            summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 遭遇战斗】小队在「${exp.destName}」正面撞上${node.enemyName}（${checkRes.outcomeBadge}），可选择一键进卡牌战或强行突围。`;
        }
    } else if (node.kind === 'enemy' && !node.resolved && action === 'breakout') {
        encounterKind = 'combat-breakout';
        exp.pendingEncounter = null;
        node.resolved = true;
        node.choice = 'breakout';
        if (checkRes.passed) {
            vitalsCost = { stamina: -7, energy: -6 };
            const partialLoot = {};
            for (const [resId, amt] of Object.entries(node.rewardLoot || {})) {
                const half = Math.max(1, Math.floor((Number(amt) || 0) * 0.5));
                if (half > 0) partialLoot[resId] = half;
            }
            grantLoot(partialLoot);
            node.outcome = 'breakout';
            const lootStr = formatLootStr(lootGained);
            summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 突围成功】${actor.name}率队灵巧绕过${node.enemyName}封锁（${checkRes.outcomeBadge}）${lootStr ? `，顺手带走 ${lootStr}` : ''}。`;
        } else {
            vitalsCost = { stamina: -10, energy: -8 };
            node.outcome = 'breakout-bruised';
            if (actor.survivor && actor.survivor.status === 'member') {
                const injuryDelta = specialtyInjuryAmount(10, bonuses);
                actor.survivor.injury = Math.min(99, (Number(actor.survivor.injury) || 0) + injuryDelta);
                riskNotes.push(`${actor.name}突围擦伤（伤势 +${injuryDelta}）`);
            }
            summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 惊险突围】强行冲破${node.enemyName}阻截时遇挫（${checkRes.outcomeBadge}），${actor.name}负轻伤但全队成功脱身继续前行。`;
        }
        shouldAdvance = true;
    } else if (node.kind === 'survivor') {
        encounterKind = 'survivor';
        node.resolved = true;
        node.choice = 'quick-step';
        const meetRes = applySurvivorMeet(state, config, {
            v: 1,
            op: 'survivor-meet',
            survivorId: node.survivorId,
            name: node.survivorName,
            gender: node.gender,
            recipe: node.recipe,
        }, ctx);
        exp._visitorMet = true;
        if (checkRes.passed) {
            if (meetRes?.survivor?.dims) {
                const targetFavor = checkRes.tier === 'crit_pass' ? 20 : 16;
                meetRes.survivor.dims.好感 = Math.min(100, Math.max(targetFavor, (Number(meetRes.survivor.dims.好感) || 0) + (checkRes.tier === 'crit_pass' ? 8 : 4)));
            }
            if (dest) {
                grantLoot(rollLootBundle(dest, rand, 0.5));
            }
            node.outcome = 'met';
            const lootStr = formatLootStr(lootGained);
            summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 结识幸存者】${actor.name}顺利与「${node.survivorName}」建立联系（${checkRes.outcomeBadge}）${lootStr ? `，交换得 ${lootStr}` : ''}。`;
        } else {
            // 检定失败不再白跑擦肩而过：降级为交换暗号并指明营地方向，写入在野访客（初始好感 8）
            if (meetRes?.survivor?.dims) {
                meetRes.survivor.dims.好感 = Math.max(8, Number(meetRes.survivor.dims.好感) || 0);
            }
            node.outcome = 'contacted-cautious';
            riskNotes.push(`「${node.survivorName}」尚存戒心，仅交换暗号并记下营地方向（在野访客，初始好感 ${meetRes?.survivor?.dims?.好感 ?? 8}）`);
            summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 交换暗号】${actor.name}未能立刻说服「${node.survivorName}」（${checkRes.outcomeBadge}），但仍交换暗号并指明了营地方向，对方已作为在野访客记入名册，回营后可进行魅力/口才招募。`;
        }
        shouldAdvance = true;
    } else {
        encounterKind = 'loot';
        node.resolved = true;
        node.choice = 'quick-step';
        const salvageBonus = hasCornerstone(state, 'cs_salvage_masters') ? 1.2 : 1;
        const lootMult = (checkRes.tier === 'crit_pass' ? 1.35 : (checkRes.passed ? 1.0 : 0.6)) * salvageBonus;
        const baseBundle = (node.loot && Object.keys(node.loot).length > 0)
            ? node.loot
            : (dest ? rollLootBundle(dest, rand, 1) : {});
        const scaled = {};
        for (const [resId, rawAmt] of Object.entries(baseBundle)) {
            if (!(Number(rawAmt) > 0)) continue;
            const amt = Math.max(1, Math.round((Number(rawAmt) || 0) * lootMult));
            if (amt > 0) scaled[resId] = amt;
        }
        grantLoot(scaled);
        if (!checkRes.passed) {
            vitalsCost = { stamina: -7, energy: -5 };
            if (danger >= 2 && rand() < 0.45 && actor.survivor && actor.survivor.status === 'member') {
                const injuryDelta = specialtyInjuryAmount(6, bonuses);
                actor.survivor.injury = Math.min(99, (Number(actor.survivor.injury) || 0) + injuryDelta);
                riskNotes.push(`${actor.name}翻拣废墟时被锈铁划伤（伤势 +${injuryDelta}）`);
            } else {
                riskNotes.push('翻检遇塌方碎石，多耗费了些体力');
            }
        }
        node.outcome = checkRes.passed ? 'looted' : 'partial';
        const lootStr = formatLootStr(lootGained) || '零散补给';
        summary = `【节点 ${nodeIndex + 1}/${exp.nodes.length} · 拾荒搜寻】${actor.name}带队搜检「${exp.destName}」（${checkRes.outcomeBadge}），收获 ${lootStr}。`;
        shouldAdvance = true;
    }

    if (checkRes.specialtyName) summary += ` 专精加持：${checkRes.specialtyName}。`;

    // 酸雾滞留带特质：首次进入时额外叠加体精消耗 +10
    if (traitMods.extraStaminaCost > 0 && !exp._acidHazeApplied) {
        exp._acidHazeApplied = true;
        exp.acidHazeExtraCost = traitMods.extraStaminaCost;
        vitalsCost = {
            stamina: vitalsCost.stamina - traitMods.extraStaminaCost,
            energy: vitalsCost.energy - traitMods.extraStaminaCost,
        };
        riskNotes.push(`酸雾滞留带侵蚀，小队额外消耗体精 -${traitMods.extraStaminaCost}`);
    }

    // 结算本步小队体精消耗
    for (const sId of Array.isArray(exp.squad) ? exp.squad : []) {
        const sObj = state.survivors?.byId?.[sId];
        if (sObj && sObj.status === 'member') {
            adjustSurvivorVitals(sObj, { staminaDelta: vitalsCost.stamina, energyDelta: vitalsCost.energy });
        }
    }
    exp.elapsedSlots = (Number(exp.elapsedSlots) || 0) + 1;

    // 推进节点或到达终点自动完成并归队
    let completed = false;
    let regionRewardSummary = null;
    if (shouldAdvance) {
        const nextIdx = nodeIndex + 1;
        if (nextIdx >= exp.nodes.length) {
            completed = true;
            if (Object.keys(exp.collectedLoot || {}).length === 0 && dest) {
                grantLoot(rollLootBundle(dest, rand, 0.8));
            }
            regionRewardSummary = finalizeExpeditionRegionRewards(state, config, exp, dest, bonuses, { isLed: true, succeeded: true });
            exp.status = 'returned';
            exp.outcome = 'returned';
            exp.pendingEncounter = null;
            exp.currentNodeIndex = exp.nodes.length;
            const squadNames = resolveSquadDisplayNames(state, exp.squad);
            const totalLootText = formatLootStr(exp.collectedLoot) || '零散补给';
            const firstTag = regionRewardSummary?.firstExploreBonus ? '（含首探×1.4富矿红利）' : '';
            exp.summary = `${squadNames.join('、')}完成「${exp.destName}」全部节点探索并安全归队（总计带回：${totalLootText}${firstTag}）。${specialtyBrief(bonuses)}`;
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(exp.summary);
            restoreExpeditionPosts(state, config, exp);
            tryResolveQuestByExpedition(state, config, exp, { victory: true });
            const endChronicle = formatLedExpeditionChronicle({
                expedition: exp,
                outcome: 'returned',
                squadNames,
                destName: exp.destName,
                returnNote: '完成全节点快速探索并安全归队',
                storyLogs: exp.stepHistory.map((h) => h.summary).concat(summary),
                lootText: totalLootText,
                day,
                slotName,
            });
            appendChronicleEntry(state, endChronicle);
            exp.chronicleId = endChronicle.id;
        } else {
            exp.currentNodeIndex = nextIdx;
            const nextNode = exp.nodes[nextIdx];
            exp.pendingEncounter = nextNode?.kind === 'enemy'
                ? buildEncounterContext(state, exp, nextNode)
                : null;
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(summary);
        }
    } else {
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(summary);
    }

    const stepResult = {
        stepIndex: stepSeq,
        nodeIndex,
        totalNodes: exp.nodes.length,
        nodeKind: node.kind,
        nodeTitle: node.title || `节点#${nodeIndex + 1}`,
        encounterKind,
        actorId: actor.id,
        actorName: actor.name,
        check: {
            stat: checkRes.stat,
            statLabel: checkRes.statLabel,
            score: checkRes.score,
            dc: checkRes.dc,
            roll: checkRes.roll,
            total: checkRes.total,
            ...(checkRes.specialtyBonus ? { specialtyBonus: checkRes.specialtyBonus, specialtyName: checkRes.specialtyName } : {}),
            passed: checkRes.passed,
            tier: checkRes.tier,
            outcomeBadge: checkRes.outcomeBadge,
        },
        lootGained,
        vitalsCost,
        riskNotes,
        summary,
        completed,
        expeditionStatus: exp.status,
        nextNodeIndex: exp.currentNodeIndex,
        combatId: combatEncounter?.combatId || null,
        enemyName: combatEncounter?.enemyName || null,
        enemyTier: combatEncounter?.enemyTier || null,
        encounter: combatEncounter || null,
        totalCollectedLoot: { ...(exp.collectedLoot || {}) },
        firstExploreBonus: Boolean(regionRewardSummary?.firstExploreBonus),
        techPointsGained: Number(regionRewardSummary?.techPointsGained) || 0,
        regionProgress: regionRewardSummary?.regionProgress || null,
    };

    exp.stepHistory.push(stepResult);
    exp.lastQuickStepResult = stepResult;

    if (!completed) {
        const lootStr = formatLootStr(lootGained);
        appendChronicleEntry(state, {
            id: `chr_qstep_${exp.expId}_${stepSeq}`,
            kind: 'expedition',
            day,
            slotName,
            title: `第${day}天·${exp.destName}快检推进（#${nodeIndex + 1}）`,
            overview: summary,
            details: `${actor.name}执行${checkRes.statLabel}判定（${checkRes.outcomeBadge}）。${riskNotes.length ? riskNotes.join('；') + '。' : ''}`,
            impact: lootStr ? `物资：${lootStr}` : (encounterKind === 'combat' ? `遭遇敌情：${node.enemyName}` : '继续推进'),
            participants: resolveSquadDisplayNames(state, exp.squad),
            location: exp.destName,
            outcome: encounterKind,
            tags: ['快速探索', encounterKind === 'combat' ? '战斗遭遇' : '节点推进'],
            source: 'expedition-quick-step',
        });
    }

    state.expeditions.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, expedition: exp, stepResult };
}

// 3. combat-report: 回写参战幸存者伤势，并闭环对应 enemy 节点与战利品
function applyReportWounds(state, wounds, expedition) {
    const party = expeditionParty(state, expedition?.squad);
    let triageLeft = party.length ? getExpeditionPartySpecialtyBonuses(party).medicalTriageLevel : 0;
    const record = (id, labels, dead, severity, downed) => {
        if (expedition?.spire) {
            if (!expedition.squad.includes(id)) return;
            // 实战引擎用「重伤倒地」+ dead:false 表达失去战斗能力，先于急救判定。
            dead ||= downed || isSpireDowned({ wounds: labels });
        }
        if (severity) {
            labels = labels.map(w => typeof w === 'string' ? { label: w, severity } : w);
        }
        if (!dead && triageLeft && labels.length && expedition.squad.includes(id)) {
            const first = typeof labels[0] === 'string' ? { label: labels[0], severity } : labels[0];
            const treated = triageExpeditionWound(first);
            labels = treated ? [treated, ...labels.slice(1)] : labels.slice(1);
            triageLeft -= 1;
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`战地急救：${state.survivors.byId[id]?.name || id}的战伤已${treated ? '减轻' : '清创'}。`);
        }
        applySurvivorWounds(state, id, labels, { dead });
    };

    if (Array.isArray(wounds)) {
        for (const item of wounds) {
            if (item && typeof item === 'object' && item.survivorId) {
                record(item.survivorId, [item.label || item.kind || '战伤'], Boolean(item.dead), item.severity, item.downed);
            }
        }
    } else if (wounds && typeof wounds === 'object') {
        for (const [survId, info] of Object.entries(wounds)) {
            if (Array.isArray(info)) {
                record(survId, info, false);
            } else if (info && typeof info === 'object') {
                record(survId, info.labels || [info.label || '战伤'], Boolean(info.dead), info.severity, info.downed);
            }
        }
    }
}

export function applySpireCombatReport(state, config, exp, op) {
    if (op.outcome === 'cancelled' || op.outcome === 'draw') return { ok: true };
    const encounter = exp.pendingEncounter;
    exp.pendingEncounter = null;
    exp.lastReportId = op.reportId;
    const party = expeditionParty(state, exp.squad).filter(member => !isSpireDowned(member));
    const previousWounds = new Map(party.map(member => [member, member.wounds?.length || 0]));
    applyReportWounds(state, op.wounds, exp);
    for (const member of party) {
        const vitals = Array.isArray(op.partyVitals) && op.partyVitals.find(v => v?.survivorId === member.id
            && Number.isFinite(v.hp) && Number.isFinite(v.maxHp) && v.maxHp > 0);
        if (vitals) {
            updateSpireHealth(member, 0, vitals);
        } else {
            // 只计算本战经急救处理后实际新增的伤口，不重复扣旧伤或战报已计入的伤害。
            const wounds = member.wounds?.slice(previousWounds.get(member)) || [];
            const heavy = wounds.some(w => w.severity === 'heavy' || /重伤|重创|重度/.test(w.label));
            if (wounds.length || isSpireDowned(member)) updateSpireHealth(member, isSpireDowned(member) ? -1 : heavy ? -0.45 : -0.22);
        }
        if (!isSpireDowned(member)) adjustSurvivorVitals(member, { staminaDelta: -6, energyDelta: -4 });
    }
    if (checkSpireLoss(state, exp)) return { ok: true, gameOver: state.gameOver };
    if (op.outcome !== 'victory') {
        return finishSpire(state, config, exp, op.outcome === 'flee' ? 'retreated' : 'failed', '战斗失利');
    }
    exp.scoutAdvantage = false;
    const chosen = op.growth?.find?.(row => row?.spireLoot)?.spireLoot;
    const item = spireBagItem(chosen?.slot);
    if (item) {
        const packed = packStoryItems(state, exp, [item]);
        if (!packed.ok) exp.loadNotice = packed.message;
    }
    for (const [key, count] of Object.entries(op.spoils || {})) {
        const { usedKg, capacityKg } = computeExpeditionCarryState(state, exp);
        const fit = Math.min(count, Math.floor((capacityKg - usedKg + 1e-9) / spireWeight({ [key]: 1 })));
        if (fit > 0) packStoryItems(state, exp, [], { [key]: fit });
    }
    if (encounter?.extraction) return finishSpire(state, config, exp, 'retreated');
    if (exp.pendingStory) {
        // Gal 自由 RP 中间战斗，仍等待会话结案。
        exp.lastStoryCombatId = op.combatId;
        return { ok: true };
    }
    const node = exp.nodes[exp.currentNodeIndex];
    node.reportId = op.reportId;
    node.outcome = op.outcome;
    resolveSpireRoom(state, exp, node);
    if (node.floor === 10) return finishSpire(state, config, exp, 'returned', node.outcomeText);
    return { ok: true, node };
}

export function applyCombatReportOp(state, config, op, ctx = {}) {
    // 先匹配探索再回写伤势，避免非远征战斗或其他小队共享急救。
    let matchedExp = null;
    for (const exp of Object.values(state.expeditions?.byId || {})) {
        if (exp.status !== 'active' || exp.spire) continue;
        const node = exp.nodes[exp.currentNodeIndex];
        const isPlannedMatch = Boolean(node && node.kind === 'enemy' && node.combatId === op.combatId);
        const isStoryCombatMatch = Boolean(
            !isPlannedMatch
            && exp.mode === 'led'
            && String(op.combatId || '').startsWith('story_'),
        );
        if (!isPlannedMatch && !isStoryCombatMatch) continue;
        matchedExp = exp;
        applyReportWounds(state, op.wounds, exp);
        if (isStoryCombatMatch) {
            exp.lastStoryCombatId = op.combatId;
            if (exp.pendingEncounter && exp.pendingEncounter.combatId === op.combatId) {
                exp.pendingEncounter = null;
            }
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(
                op.outcome === 'victory'
                    ? `在${exp.destName}的遭遇战中击溃敌军（战报 ${op.reportId}），小队继续推进任务。`
                    : (op.outcome === 'flee'
                        ? `在${exp.destName}与敌交锋后及时脱身撤出险境（战报 ${op.reportId}）。`
                        : `在${exp.destName}的遭遇战中受挫（战报 ${op.reportId}），亟需整顿或撤离。`),
            );
            break;
        }
        node.resolved = true;
        node.outcome = op.outcome;
        node.reportId = op.reportId;

        if (op.outcome === 'victory') {
            for (const [resId, amt] of Object.entries(node.rewardLoot || {})) {
                const mappedKey = resolveLootResourceKey(state.camp, config, resId);
                applyResourceChange(state.camp, config, mappedKey, amt);
                exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + amt;
            }
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`在${exp.destName}击败${node.enemyName}（战报 ${op.reportId}），继续推进。`);
            advanceExpeditionNode(state, exp, config);
        } else if (op.outcome === 'flee') {
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(`在${exp.destName}与${node.enemyName}交锋后脱身撤离（战报 ${op.reportId}）。`);
            advanceExpeditionNode(state, exp, config);
        } else {
            exp.status = 'failed';
            exp.pendingEncounter = null;
            exp.summary = `在${exp.destName}不敌${node.enemyName}，小队被迫中止探索撤回营地。`;
            if (!state.pendingBriefLines) state.pendingBriefLines = [];
            state.pendingBriefLines.push(exp.summary);
            restoreExpeditionPosts(state, config, exp);
            const squadNames = resolveSquadDisplayNames(state, exp.squad);
            appendChronicleEntry(state, {
                kind: 'expedition',
                day: state.clock?.day || 1,
                title: `第${state.clock?.day || 1}天·${exp.destName}探索受挫`,
                overview: exp.summary,
                details: `${squadNames.join('、')}在${exp.destName}遭遇${node.enemyName}失利撤回。`,
                impact: '探索中止 · 撤回营地',
                participants: squadNames,
                location: exp.destName,
                outcome: 'failed',
                tags: ['带队探险', '受挫撤回'],
                source: 'expedition',
            });
            tryResolveQuestByExpedition(state, config, exp, { victory: false });
        }
        break;
    }

    if (!matchedExp) applyReportWounds(state, op.wounds, null);
    return { ok: true, matchedExpedition: matchedExp };
}

function resolveSquadDisplayNames(state, squadIds) {
    const byId = state?.survivors?.byId || {};
    return (Array.isArray(squadIds) ? squadIds : []).map((id) => byId[id]?.name || (id === 'lead' ? '主角' : id));
}

// 探险结束（归队 / 受挫撤回 / 中止）时把出发前记录的原岗位还给仍存活的成员：
// 复用 applyCampAssign 的岗位校验，不覆盖已占满的岗位；无法复岗时写一句简报提醒重新派工。
// 阵亡或已离营的成员不复岗；外出期间已被重新派工的成员保持现岗。
function restoreExpeditionPosts(state, config, exp) {
    clearReturnedDeputy(state, exp);
    // 生存状态只由回合日志重放派生，经 applyExpeditionDepart 建档的记录必有 priorPosts；绕过出发流程直接构造的记录无原岗可还
    if (!exp.priorPosts) return;
    const bDefs = getBuildingDefsMap(config);
    for (const [mId, post] of Object.entries(exp.priorPosts)) {
        const surv = state.survivors?.byId?.[mId];
        if (surv && surv.status !== 'member') continue;
        if (state.camp.assignments?.[mId]) continue;
        const res = applyCampAssign(state.camp, config, { survivorId: mId, post }, {
            survivors: state.survivors,
            orders: state.orders,
            day: state.clock?.day,
        });
        if (res.ok) continue;
        const isBuildPost = post.startsWith('build:');
        const lot = state.camp.lots?.[isBuildPost ? post.slice(6) : post];
        const lotLabel = lot?.label || lot?.id || post;
        const postLabel = isBuildPost
            ? `${lotLabel}施工`
            : `${lotLabel}${lot?.building ? `·${bDefs.get(lot.building.buildingId)?.name || lot.building.buildingId}` : ''}`;
        const why = res.reason === 'post-capacity-full'
            ? '已有人'
            : (res.reason === 'no-active-project'
                ? '施工已结束'
                : (res.reason === 'post-no-worker-slots' ? '已无工位' : '已拆除'));
        if (!state.pendingBriefLines) state.pendingBriefLines = [];
        state.pendingBriefLines.push(`${surv?.name || (mId === 'lead' ? '主角' : mId)}回营，原岗位「${postLabel}」${why}，需重新派工。`);
    }
}

// 单支非主角外派小队确定性结算收益 + 编写探险纪要
export function settleSingleDelegatedExpedition(state, config, exp, { getAbilityScore = null } = {}) {
    if (!exp || exp.status !== 'active') return null;
    const resDefs = getResourceDefsMap(config);
    const dest = resolveDestinationById(state, config, exp.destId);
    const traitMods = computeRegionTraitModifiers(dest);
    const danger = normalizeDangerLevel(dest?.danger);
    const power = computeSquadPower(state, exp.squad, getAbilityScore);
    const threshold = danger * 30;
    const ratio = power / Math.max(1, threshold);
    const rand = createPrng(`delegate|${exp.seed}|${exp.etaSlot}`);

    const successRoll = rand();
    const winChance = Math.min(0.95, Math.max(0.2, 0.45 + (ratio - 0.8) * 0.45 - traitMods.encounterRateDelta * 0.5));
    const succeeded = successRoll <= winChance;

    const salvageMult = hasCornerstone(state, 'cs_salvage_masters') ? 1.25 : 1;
    const victoryTraitMult = succeeded ? traitMods.victoryLootMult : 1;
    const lootMult = (succeeded ? Math.min(1.5, 0.75 + ratio * 0.35) * victoryTraitMult : 0.35) * salvageMult;
    const bonuses = getExpeditionPartySpecialtyBonuses(expeditionParty(state, exp.squad));
    const loot = dest ? rollLootBundle(dest, rand, lootMult) : {};
    for (const [resId, raw] of Object.entries(loot)) {
        const amt = specialtyScavengeAmount(raw, resId, bonuses);
        loot[resId] = amt;
        const mappedKey = resolveLootResourceKey(state.camp, config, resId);
        applyResourceChange(state.camp, config, mappedKey, amt);
        exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + amt;
    }

    const regionRewardSummary = finalizeExpeditionRegionRewards(state, config, exp, dest, bonuses, { isLed: false, succeeded });
    for (const [resId, bonusAmt] of Object.entries(regionRewardSummary?.firstExploreBonusLoot || {})) {
        loot[resId] = (loot[resId] || 0) + bonusAmt;
    }

    // 伤亡由程序按危险度与战力比确定性掷定
    const casualties = [];
    let triageLeft = bonuses.medicalTriageLevel;
    const woundRisk = Math.max(0.05, Math.min(0.75, (succeeded ? 0.12 : 0.45) + (danger - ratio) * 0.1 + traitMods.encounterRateDelta * 0.5));
    for (const mId of exp.squad) {
        if (rand() < woundRisk) {
            const lethal = !succeeded && danger >= 4 && rand() < 0.25;
            if (!lethal && triageLeft > 0) {
                triageLeft -= 1;
                continue;
            }
            applySurvivorWounds(state, mId, [lethal ? '重创身亡' : '外出负伤'], { dead: lethal });
            casualties.push({ survivorId: mId, dead: lethal });
        }
    }

    // Phase 4：小队代行成功时按确定性概率带回在野可招募访客（成员 ≤ 2 时大幅保底提升至 60%，确保 15 天内稳定扩编至 3~5 人）
    let broughtVisitor = null;
    if (succeeded) {
        const memberCount = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'member').length;
        const wildCount = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'wild').length;
        const recruitRollChance = memberCount <= 2 && wildCount === 0
            ? 0.65
            : clamp(Math.max(Number(dest?.survivorChance) || 0.35, 0.38) + traitMods.survivorChanceDelta, 0.1, 0.95);
        if (wildCount < 2 && rand() < specialtySurvivorChance(recruitRollChance, bonuses)) {
            broughtVisitor = spawnWastelandVisitor(state, config, {
                seed: `deleg-vis|${exp.seed}|${exp.etaSlot}`,
                initialFavor: 12,
                sourceNote: `小队前往「${exp.destName}」代行`,
            });
        }
    }

    exp.status = 'returned';
    const squadNames = resolveSquadDisplayNames(state, exp.squad);
    const lootSummary = Object.entries(loot)
        .map(([id, amt]) => `${resDefs.get(id)?.name || id}+${amt}`)
        .join('、') || '无收获';
    const casSummary = casualties.length
        ? `伤亡：${casualties.map((c) => `${state?.survivors?.byId?.[c.survivorId]?.name || c.survivorId}(${c.dead ? '阵亡' : '负伤'})`).join('、')}`
        : '全员无伤';
    const visSummary = broughtVisitor
        ? `，并带回在野访客「${broughtVisitor.name}」（${broughtVisitor.roleTitle}，可在成员页互动招募）`
        : '';
    exp.summary = `外派小队（${squadNames.join('、')}）从${exp.destName}归队（${succeeded ? '顺利' : '遇险'}，带回：${lootSummary}，${casSummary}${visSummary}）。${specialtyBrief(bonuses)}`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    state.pendingBriefLines.push(exp.summary);
    restoreExpeditionPosts(state, config, exp);

    const chronicle = formatDelegatedExpeditionChronicle({
        expedition: exp,
        dest,
        squadNames,
        destName: exp.destName,
        succeeded,
        lootText: lootSummary,
        casualtiesText: casSummary,
        day: state.clock?.day || 1,
        slotName: state.clock?.slotName || '白天',
    });
    appendChronicleEntry(state, chronicle);
    exp.chronicleId = chronicle.id;
    tryResolveQuestByExpedition(state, config, exp, { victory: succeeded });

    return {
        expId: exp.expId,
        succeeded,
        loot,
        casualties,
        broughtVisitor,
        firstExploreBonus: Boolean(regionRewardSummary?.firstExploreBonus),
        techPointsGained: Number(regionRewardSummary?.techPointsGained) || 0,
        regionProgress: regionRewardSummary?.regionProgress || null,
        summary: exp.summary,
        chronicle,
    };
}

// 4. 小队代行到期结算：按战力分 × 危险档位确定性结算收获与伤亡，并在下一回合 brief 与纪要账本中记录
export function settleDueDelegatedExpeditions(state, config, { getAbilityScore = null } = {}) {
    const nowSlot = getSlotTotal(state.clock);
    const settledList = [];

    for (const exp of Object.values(state.expeditions?.byId || {})) {
        if (exp.status !== 'active' || exp.mode !== 'delegated') continue;
        if (nowSlot < exp.etaSlot) continue;
        const settled = settleSingleDelegatedExpedition(state, config, exp, { getAbilityScore });
        if (settled) settledList.push(settled);
    }

    return settledList;
}

function clearReturnedDeputy(state, exp) {
    const led = exp.mode === 'led' || exp.leader === 'lead' || exp.squad?.includes('lead') || exp.spire;
    if (led && state.camp?.intrigue && !isProtagonistAway(state)) state.camp.intrigue.deputyId = null;
}

// 5. expedition-return op：结算非主角小队实时到期自动归队，或主角亲征确认返营结算收益与纪要
export function applyExpeditionReturnOp(state, config, op, { getAbilityScore = null } = {}) {
    const exp = state.expeditions?.byId?.[op.expId];
    if (!exp) return { ok: false, reason: 'expedition-not-found', message: `外出任务不存在：${op.expId}` };
    if (exp.status !== 'active') return { ok: true, expedition: exp, alreadyReturned: true };
    if (exp.spire) return { ok: false, reason: 'spire-extract-required' };

    if (exp.mode === 'delegated') {
        const settled = settleSingleDelegatedExpedition(state, config, exp, { getAbilityScore });
        state.expeditions.ops.push({ ...op });
        return { ok: true, expedition: exp, settled };
    }

    return settleLedExpeditionReturn(state, config, exp, {
        outcome: op.outcome === 'failed' ? 'failed' : (op.outcome === 'retreated' ? 'retreated' : 'returned'),
        returnNote: op.summary || '',
        bonusLoot: op.loot || null,
    });
}

function settleLedExpeditionReturn(state, config, exp, { outcome = 'returned', returnNote = '', bonusLoot = null } = {}) {
    const resDefs = getResourceDefsMap(config);
    const dest = resolveDestinationById(state, config, exp.destId);
    const settledLoot = {};
    const bonuses = getExpeditionPartySpecialtyBonuses(expeditionParty(state, exp.squad));

    if (bonusLoot && typeof bonusLoot === 'object') {
        for (const [resId, raw] of Object.entries(bonusLoot)) {
            const amt = exp.spire ? Number(raw) : specialtyScavengeAmount(Number(raw), resId, bonuses);
            if (Number(amt) > 0) {
                const mappedKey = resolveLootResourceKey(state.camp, config, resId);
                applyResourceChange(state.camp, config, mappedKey, Number(amt));
                exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + Number(amt);
                settledLoot[mappedKey] = (settledLoot[mappedKey] || 0) + Number(amt);
            }
        }
    } else if (outcome !== 'failed' && outcome !== 'retreated' && Object.keys(exp.collectedLoot || {}).length === 0 && dest) {
        // 若正文尚未通过 [surv:res] 结算，按目的地补给表保底结算一轮基础收益
        const rand = createPrng(`led-return|${exp.seed}|${state.clock?.day || 1}`);
        const baseLoot = rollLootBundle(dest, rand, 1.0);
        for (const [resId, raw] of Object.entries(baseLoot)) {
            const amt = specialtyScavengeAmount(raw, resId, bonuses);
            const mappedKey = resolveLootResourceKey(state.camp, config, resId);
            applyResourceChange(state.camp, config, mappedKey, amt);
            exp.collectedLoot[mappedKey] = (exp.collectedLoot[mappedKey] || 0) + amt;
            settledLoot[mappedKey] = (settledLoot[mappedKey] || 0) + amt;
        }
    }

    const isRetreatOrFail = outcome === 'failed' || outcome === 'retreated';
    const regionRewardSummary = finalizeExpeditionRegionRewards(state, config, exp, dest, bonuses, { isLed: true, succeeded: !isRetreatOrFail });
    for (const [resId, bonusAmt] of Object.entries(regionRewardSummary?.firstExploreBonusLoot || {})) {
        settledLoot[resId] = (settledLoot[resId] || 0) + bonusAmt;
    }

    // 主角带队返营早期遇人保底（仅针对未走快检节点的剧情探索，共享 65% 早期遇人保底）
    let broughtVisitor = null;
    if (!isRetreatOrFail && !exp._visitorMet && (!Array.isArray(exp.stepHistory) || exp.stepHistory.length === 0)) {
        const day = Number(state.clock?.day) || 1;
        const memberCount = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'member').length;
        const wildCount = Object.values(state.survivors?.byId || {}).filter((s) => s && s.status === 'wild').length;
        if (memberCount <= 3 && wildCount < 2 && day <= 8) {
            const traitMods = computeRegionTraitModifiers(dest);
            const ledRand = createPrng(`led-vis|${exp.seed}|d${day}`);
            const pityChance = clamp(Math.max(0.65, (Number(dest?.survivorChance) || 0.25) + traitMods.survivorChanceDelta), 0.65, 0.95);
            if (ledRand() < specialtySurvivorChance(pityChance, bonuses)) {
                broughtVisitor = spawnWastelandVisitor(state, config, {
                    seed: `led-vis|${exp.seed}|d${day}`,
                    initialFavor: 12,
                    sourceNote: `主角带队探索「${exp.destName}」`,
                });
            }
        }
    }
    exp.outcome = outcome;
    exp.status = outcome === 'retreated' ? 'retreated' : (outcome === 'failed' ? 'failed' : 'returned');
    exp.pendingEncounter = null;
    // 远征归来统一结算小队体能与精力消耗（强化体力/精力循环真实感）
    const elapsedFactor = Math.max(1, Math.min(3, Math.ceil((Number(exp.elapsedSlots) || 1) / 2)));
    for (const sId of Array.isArray(exp.squad) ? exp.squad : []) {
        const sObj = state.survivors?.byId?.[sId];
        if (sObj && sObj.status === 'member') {
            adjustSurvivorVitals(sObj, {
                staminaDelta: -10 * elapsedFactor,
                energyDelta: -8 * elapsedFactor,
            });
        }
    }
    if (outcome === 'retreated' && state.camp) {
        state.camp.morale = Math.max(0, readMorale(state.camp.morale) - 3);
    }
    const squadNames = resolveSquadDisplayNames(state, exp.squad);
    const lootText = Object.entries(exp.collectedLoot || {})
        .map(([id, amt]) => `${resDefs.get(id)?.name || id}+${amt}`)
        .join('、');
    exp.summary = outcome === 'retreated'
        ? `${squadNames.join('、')}中止「${exp.destName}」行动，紧急撤回营地整顿（士气 -3）。`
        : (returnNote
            ? `${squadNames.join('、')}从${exp.destName}返营：${returnNote}${lootText ? `（收益：${lootText}）` : ''}`
            : `${squadNames.join('、')}完成${exp.destName}探险并安全返回据点${lootText ? `（收益：${lootText}）` : ''}。`);
    if (!isRetreatOrFail) exp.summary += specialtyBrief(bonuses);
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    state.pendingBriefLines.push(exp.summary);
    restoreExpeditionPosts(state, config, exp);

    const chronicle = formatLedExpeditionChronicle({
        expedition: exp,
        outcome,
        squadNames,
        destName: exp.destName,
        returnNote: outcome === 'retreated' ? '中途紧急撤回营地' : returnNote,
        storyLogs: Array.isArray(exp.storyLogs) ? exp.storyLogs : [],
        lootText,
        day: state.clock?.day || 1,
        slotName: state.clock?.slotName || '白天',
    });
    appendChronicleEntry(state, chronicle);
    exp.chronicleId = chronicle.id;
    tryResolveQuestByExpedition(state, config, exp, { victory: !isRetreatOrFail });
    const fullLoot = { ...(exp.collectedLoot || {}) };
    return {
        ok: true,
        expedition: exp,
        loot: fullLoot,
        settledLoot,
        broughtVisitor,
        firstExploreBonus: Boolean(regionRewardSummary?.firstExploreBonus),
        techPointsGained: Number(regionRewardSummary?.techPointsGained) || 0,
        regionProgress: regionRewardSummary?.regionProgress || null,
        chronicle,
    };
}

// 6. 解析正文中的 [surv:exp-return|expId或目的地|返营简述]，仅当主角小队决定返回并成功抵达基地时结算
export function applyBodyExpeditionReturnTags(state, config, tags) {
    const settled = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'exp-return') continue;
        const [ref = '', note = ''] = tag.parts || [];
        const activeLed = Object.values(state.expeditions?.byId || {}).filter((e) => e && e.status === 'active' && e.mode === 'led');
        const target = activeLed.find((e) => e.expId === ref || e.destName === ref || e.destId === ref) || activeLed[0];
        if (!target || target.spire) continue;
        const res = settleLedExpeditionReturn(state, config, target, {
            outcome: 'returned',
            returnNote: note,
        });
        if (res.ok) settled.push(res);
    }
    return { settled };
}

// 解析某次探险关联的跨区调查/营救/追猎任务目标与已获线索（同时兼容老档运行时回查 state.quests）
export function resolveExpeditionQuestContext(state = null, expedition = null, dest = null) {
    const questsById = state?.quests?.byId || {};
    const matchedQuest = (expedition?.questId && questsById[expedition.questId])
        || (dest?.questId && questsById[dest.questId])
        || Object.values(questsById).find(
            (q) => q && q.expeditionDest?.id && (q.expeditionDest.id === expedition?.destId || q.expeditionDest.id === dest?.id),
        )
        || null;

    const isQuest = Boolean(
        matchedQuest
        || expedition?.isQuestRescue
        || expedition?.questId
        || dest?.isQuestRescue
        || dest?.questId
        || /^\[(搜救|营救|追猎|截停|电波)\]/.test(String(expedition?.destName || dest?.name || '')),
    );
    const questTitle = String(matchedQuest?.title || expedition?.questTitle || dest?.questTitle || '').trim();
    const questShortLabel = String(matchedQuest?.shortLabel || expedition?.questShortLabel || dest?.questShortLabel || (isQuest ? '营救/调查' : '')).trim();
    const victimName = String(matchedQuest?.victimName || expedition?.victimName || dest?.victimName || '').trim();
    const questSummary = String(matchedQuest?.summary || expedition?.questSummary || dest?.questSummary || '').trim();
    const destDescription = String(dest?.description || expedition?.destDescription || matchedQuest?.expeditionDest?.description || '').trim();
    const completedStepClues = matchedQuest && Array.isArray(matchedQuest.steps)
        ? matchedQuest.steps.filter((s) => s && s.completed && s.discoveryText).map((s) => String(s.discoveryText).trim())
        : [];
    const rawClues = (Array.isArray(expedition?.questClues) && expedition.questClues.length)
        ? expedition.questClues
        : (Array.isArray(dest?.cluesLog) && dest.cluesLog.length
            ? dest.cluesLog
            : (Array.isArray(matchedQuest?.cluesLog) && matchedQuest.cluesLog.length ? matchedQuest.cluesLog : completedStepClues));
    const clues = rawClues.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 5);
    const deadlineDay = Number(matchedQuest?.deadlineDay) || null;

    return {
        isQuest,
        questId: matchedQuest?.id || expedition?.questId || dest?.questId || null,
        questTitle,
        questShortLabel,
        victimName,
        questSummary,
        destDescription,
        clues,
        deadlineDay,
    };
}

// 7. 为主角带队探险构造严格上下文隔离的 <surv-turn> 简报（绝不混入据点内其他事件/留守人员/其他小队上下文，但完整携带任务目标！）
export function formatExpeditionScopedBrief(state, expedition, config = {}, maxLen = 580) {
    if (!expedition) return '';
    const day = state?.clock?.day || 1;
    const slotName = state?.clock?.slotName || '白天';
    const byId = state?.survivors?.byId || {};
    const dest = resolveDestinationById(state, config, expedition.destId);
    const destName = dest?.name || expedition.destName || '外部废墟';
    const questCtx = resolveExpeditionQuestContext(state, expedition, dest);
    const squadIds = Array.from(new Set((Array.isArray(expedition.squad) ? expedition.squad : ['lead']).filter(Boolean)));
    const squadMembers = squadIds.map((id) => byId[id] || { id, name: id === 'lead' ? '主角' : id, roleTitle: id === 'lead' ? '营长' : '队员' });
    const count = squadMembers.length;
    const lead = squadMembers.find((s) => s.id === 'lead') || byId.lead || null;
    const rosterText = squadMembers
        .map((s) => `${npcPromptName(s)}(${s.roleTitle || (s.id === 'lead' ? '主角' : '队员')})`)
        .join('、');
    const elapsedSlots = Number(expedition.elapsedSlots) || 0;
    const elapsedHours = elapsedSlots * 6;

    const parts = [
        `【外部探险独立上下文】当前时间：第 ${day} 天${slotName}${elapsedHours > 0 ? `（已离营 ${elapsedHours} 小时）` : ''}`,
        `目的地：「${destName}」（任务 ${expedition.expId}，危险度 ${dest?.danger || expedition.danger || 'normal'}）`,
    ];
    if (questCtx.isQuest || questCtx.questTitle || questCtx.questSummary) {
        const missionBits = [
            questCtx.questTitle ? `核心任务「${questCtx.questTitle}」` : '专项营救/调查任务',
            questCtx.victimName ? `目标对象：${questCtx.victimName}` : '',
            questCtx.questSummary ? `起因：${questCtx.questSummary.slice(0, 80)}` : '',
            questCtx.clues.length ? `已知线索：${questCtx.clues[questCtx.clues.length - 1].slice(0, 90)}` : '',
        ].filter(Boolean);
        parts.push(`★出征任务目标（必须围绕展开）：${missionBits.join('｜')}`);
    } else if (questCtx.destDescription) {
        parts.push(`探险目标：${questCtx.destDescription.slice(0, 80)}`);
    }
    parts.push(
        count <= 1
            ? `实际参与人数：共 1 人（仅主角「${lead?.name || '主角'}」独行，无其他同行队友）`
            : `实际参与人数：共 ${count} 人（仅以下成员在场：${rosterText}）`,
    );
    if (lead?.appearance) parts.push(`主角外貌：${lead.appearance.slice(0, 60)}`);
    const squadWounds = squadMembers
        .filter((s) => Array.isArray(s.wounds) && s.wounds.length > 0)
        .map((s) => `${s.name}:${s.wounds.map((w) => w.label || w).join('/')}`);
    if (squadWounds.length) parts.push(`队员伤势：${squadWounds.join('；')}`);
    const meds = Number(state?.camp?.resources?.medicine ?? state?.camp?.resources?.meds) || 0;
    parts.push(`随队便携急救药：${Math.min(3, Math.max(0, meds))} 份`);
    parts.push('严格隔离：本轮仅写本次探险与上述在场成员，禁止引入据点内其他突发事件或留守人员上下文');

    const text = parts.join('；');
    return text.length > maxLen ? text.slice(0, maxLen) : text;
}

// 8. 构建主角带队探险出发 & 后续指挥正文提示词（精确声明参与人数 + 强制任务目标锁定 + 严格上下文隔离 + 探险耗时推进）
export function buildLedExpeditionDepartPrompt({
    expedition,
    squadMembers = [],
    dest = null,
    camp = {},
    clock = {},
    state = null,
    combatRule = '若现场明确爆发敌对冲突需要交战，请在文末附 [igs-combat:start|遭遇名|敌人名×数量|无|normal]（玩家看完本轮剧情后会弹窗确认进入战斗）',
} = {}) {
    const campName = camp?.name || '据点';
    const day = clock?.day || 1;
    const slotName = clock?.slotName || '白天';
    const destName = dest?.name || expedition?.destName || '周边废墟';
    const questCtx = resolveExpeditionQuestContext(state, expedition, dest);
    const normalizedMembers = [];
    const seen = new Set();
    for (const raw of Array.isArray(squadMembers) ? squadMembers : []) {
        if (!raw) continue;
        const id = String(raw.id || raw.name || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        normalizedMembers.push(raw);
    }
    const count = normalizedMembers.length || 1;
    const lead = normalizedMembers.find((s) => s.id === 'lead') || normalizedMembers[0] || { id: 'lead', name: '主角', roleTitle: '营长' };
    const companions = normalizedMembers.filter((s) => s.id !== 'lead');
    const memberLines = normalizedMembers
        .map((s, idx) => {
            const look = String(s.appearance || s.spriteDesc || '').trim();
            return `${idx + 1}. ${s.name || s.id}（${s.roleTitle || (s.id === 'lead' ? '主角/营长' : '随行队员')}${s.id === 'lead' ? '，主角带队' : ''}${look ? `；外貌：${look}` : ''}）`;
        })
        .join('\n');

    const missionBriefInline = questCtx.questTitle
        ? `为了执行「${questCtx.questTitle}」${questCtx.victimName ? `（搜寻/营救对象：${questCtx.victimName}）` : ''}紧急任务，`
        : '';

    const introLine = count <= 1
        ? `${missionBriefInline}我独自一人从「${campName}」出发，前往「${destName}」展开实地行动。`
        : `${missionBriefInline}我在「${campName}」集结共 ${count} 人小队（我带队，同行：${companions.map((s) => s.name || s.id).join('、')}）出发，前往「${destName}」展开实地行动。`;

    const rosterHeader = count <= 1
        ? `本次出征实际参与人数：共 1 人（仅主角「${lead.name || '主角'}」1 人独行，没有任何同行队友，严禁虚构其他同伴随行）：`
        : `本次出征实际参与人数：共 ${count} 人（含主角在内严格仅以下 ${count} 人在场，其他留守据点的幸存者均未随行）：`;

    const missionBlockLines = [];
    if (questCtx.isQuest || questCtx.questTitle || questCtx.questSummary) {
        missionBlockLines.push(`【本次出征核心任务目标（全队对话与行动必须始终紧扣此目标，严禁忘记此行目的！）】`);
        if (questCtx.questTitle) {
            missionBlockLines.push(`- 任务名称：${questCtx.questTitle}${questCtx.questShortLabel ? `（${questCtx.questShortLabel}）` : ''}${questCtx.victimName ? `｜关键对象：${questCtx.victimName}` : ''}`);
        }
        if (questCtx.questSummary) {
            missionBlockLines.push(`- 事态起因：${questCtx.questSummary}`);
        }
        if (questCtx.destDescription) {
            missionBlockLines.push(`- 现场情报：${questCtx.destDescription}`);
        }
        if (questCtx.clues.length) {
            missionBlockLines.push(`- 出发前已在营地查明的前置线索：\n  ${questCtx.clues.map((c, idx) => `${idx + 1}) ${c}`).join('\n  ')}`);
        }
        missionBlockLines.push(`- 叙事硬要求：同行成员在途中与抵达现场后，必须围绕上述线索与营救/调查目标展开讨论、勘查与搜寻，绝不可写得像漫无目的的普通拾荒！`);
    } else if (questCtx.destDescription) {
        missionBlockLines.push(`地点特征与探险目的：${questCtx.destDescription}`);
    }

    return [
        introLine,
        '',
        `[主角带队探险 · 出发 · 第 ${day} 天 ${slotName}]`,
        `任务编号：${expedition?.expId || ''}｜目的地：${destName}（危险度：${dest?.danger || 'low'}）`,
        ...missionBlockLines,
        `${rosterHeader}\n${memberLines}`,
        `上下文隔离规则：本轮只聚焦本次「${destName}」外部探险本身与上述 ${count} 名实际参与人员的行动；不要带入或混写据点内其他突发事件、其他小队探险或留守营地人员的无关剧情。`,
        `输出规则：本轮只写小队抵达并展开初步搜寻/探索时遇到的局面，在关键抉择处收尾等待营长下一步指令；**除非小队已经决定返回且成功抵达据点，否则不要输出 [surv:exp-return|...]**。请按本次赶路与探查实际耗时在文末附 [surv:time|+1段|赶路与初步勘查]（每段=6小时，长途或鏖战可写 +2段）。若中途获得/消耗物资按实际附 [surv:res|资源|±数量|原因]；${combatRule}；仅当最终成功返回据点时才附 [surv:exp-return|${expedition?.expId || 'exp'}|返营简述] 与 [surv:chronicle|第${day}天·${destName}探险纪要|一句话核心概要|经过详情（2~3句）|物资与人员变动]。`,
    ].filter(Boolean).join('\n');
}

export function buildLedExpeditionCommandPrompt({
    expedition,
    squadMembers = [],
    commandText = '',
    camp = {},
    clock = {},
    state = null,
    dest = null,
    combatRule = '若现场爆发需要进入战斗的敌对冲突，请附 [igs-combat:start|遭遇名|敌人名×数量|无|normal]',
} = {}) {
    const campName = camp?.name || '据点';
    const day = clock?.day || 1;
    const slotName = clock?.slotName || '白天';
    const destName = expedition?.destName || dest?.name || '废墟';
    const questCtx = resolveExpeditionQuestContext(state, expedition, dest);
    const normalizedMembers = [];
    const seen = new Set();
    for (const raw of Array.isArray(squadMembers) ? squadMembers : []) {
        if (!raw) continue;
        const id = String(raw.id || raw.name || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        normalizedMembers.push(raw);
    }
    const count = normalizedMembers.length || 1;
    const names = normalizedMembers.map((s) => s.name || s.id).join('、') || '主角';
    const rosterSpec = count <= 1
        ? `实际在场人数：共 1 人（仅主角「${names}」独行，无其他同行队友）`
        : `实际在场人数：共 ${count} 人（仅限：${names}，其他留守人员不在现场）`;
    const elapsedSlots = Number(expedition?.elapsedSlots) || 0;
    const elapsedText = elapsedSlots > 0 ? `｜已离营耗时：${elapsedSlots * 6} 小时` : '';

    const missionBlockLines = [];
    if (questCtx.isQuest || questCtx.questTitle || questCtx.questSummary) {
        missionBlockLines.push(`【本次出征核心任务目标（持续锁定，严禁偏题或遗忘！）】`);
        if (questCtx.questTitle) {
            missionBlockLines.push(`- 正在执行：${questCtx.questTitle}${questCtx.victimName ? `（核心目标：${questCtx.victimName}）` : ''}`);
        }
        if (questCtx.questSummary) missionBlockLines.push(`- 事态起因：${questCtx.questSummary}`);
        if (questCtx.destDescription) missionBlockLines.push(`- 地点现场：${questCtx.destDescription}`);
        if (questCtx.clues.length) {
            missionBlockLines.push(`- 已知线索摘要：${questCtx.clues.slice(-3).join('；')}`);
        }
    } else if (questCtx.destDescription) {
        missionBlockLines.push(`地点特征：${questCtx.destDescription}`);
    }

    const playerText = String(commandText || '').trim() || `我指挥小队继续谨慎推进「${destName}」任务。`;
    const systemGuide = [
        `[主角带队探险 · 指挥推进 · 第 ${day} 天 ${slotName}]`,
        `任务编号：${expedition?.expId || ''}｜当前所在外部地点：${destName}（尚未返回「${campName}」）${elapsedText}｜${rosterSpec}`,
        ...missionBlockLines,
        `强空间锁定与上下文隔离：本轮剧情必须发生在「${destName}」现场，严禁在未撤离前突然切回「${campName}」描写留守营地人员或营地杂事！严格限定上述 ${count} 人在场，所有对话与动作须紧扣上述任务目标。`,
        `输出规则：承接上一轮探险局势执行营长指令；请按本轮搜寻/交锋/跋涉实际耗时在文末附 [surv:time|+1段|原因]（每段=6小时，耗时较长可写 +2段），基地时间将严格随探险耗时同步流逝。${combatRule}；**只有当小队明确决定撤离并已安全回到「${campName}」基地时**，才在文末输出 [surv:exp-return|${expedition?.expId || 'exp'}|安全返营简述] 与 [surv:chronicle|第${day}天·${destName}探险纪要|一句话核心概要|经过详情（2~3句）|物资与人员变动]，并按实际收获附 [surv:res|资源|±数量|原因]、[surv:favor|角色名|${SURVIVAL_FAVOR_LEVELS}|原因]、[surv:morale|±数值|原因]。`,
    ].filter(Boolean).join('\n');

    const turnPrompts = [
        {
            id: 'igs-survival-expedition-command-guide',
            position: 'system',
            role: 'system',
            content: systemGuide,
        },
    ];
    turnPrompts.push({
        id: 'igs-survival-expedition-command-reminder',
        position: 'depth',
        depth: 0,
        role: 'system',
        content: '若小队仍留在外部探险，请在下一处节点停下等待新指令（不要输出返营标签）。',
    });

    return {
        playerText,
        turnPrompts,
    };
}
