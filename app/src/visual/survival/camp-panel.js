// 生存版营地面板 UI（计划第 12 节）：
// - 俯视环形地形底图 + 建筑厚涂立牌 + 地块详情（建造/升级/取消/派工） + 资源与士气 HUD + 待提交操作列表；
// - 全部采用正规 WebP 游戏美术素材，零 SVG 简笔画；
// - 遵循纯程序即时部署原则（2026-11-25 助手裁决）：
//   面板基于「已发布血统 + surv-drafts 本地草稿」叠加态实时渲染，所有操作写草稿即刻重算生效，
//   不触发酒馆 AI、绝不被探索 busy 阻塞；下次派遣探索时自动打包进 <surv-turn> 归档。

import { readMorale } from '../../survival/morale.js';
import {
    abilityEfficiencyMultiplier,
    applyBodyIncidentTags,
    applyBuildStart,
    applyBuildUpgrade,
    applyBuildUpgradeBranch,
    getBuildStartCost,
    getBuildingDefsMap,
    getCampUnlockStatus,
    getResourceDefsMap,
    isManufacturingBuilding,
    recomputeCampDerived,
    resolveBuildingWorkerSlots,
    UNMANNED_BASE_EFFICIENCY,
} from '../../survival/camp-engine.js';
import { EDICT_VITALS_MODIFIERS } from '../../survival/day-settle.js';
import {
    buildDeepInteractionPrompt,
    buildQuickGreeting,
} from '../../survival/camp-interaction.js';
import { recallChroniclesForNpc, sortChroniclesChronologically } from '../../survival/camp-chronicles.js';
import { listActiveSpecialEvents, settleCampEventIgnore } from '../../survival/camp-events.js';
import { eventDisplayText } from '../../survival/camp-event-runner.js';
import { isLedExpeditionStoryEntry } from '../../survival/turn-journal/replay.js';
import { parseTurnBlock } from '../../survival/turn-journal/block.js';
import { buildEventSpawnOp } from '../../survival/camp-event-director.js';
import {
    buildCombatBridgePayload,
    canForgeArmoryGear,
    canRepairArmoryGear,
    computeArmoryRepairPlan,
    getActiveGearRepairJob,
    listCampRepairBays,
    computeArmorySalvage,
    computeForgeQualityOdds,
    FORGED_GEAR_QUALITIES,
    listForgedGear,
    ARMORY_FORGE_RECIPES,
    getArmoryForgeRecipe,
    listUnlockedArmoryRecipes,
    resolveRecipeCost,
} from '../../survival/camp-arsenal.js';
import { getCornerstoneDefs, hasCornerstone, listActiveOrders } from '../../survival/camp-orders.js';
import { deriveNpcBehaviorProfile, getEventBehaviorSpec } from '../../survival/camp-npc-autonomy.js';
import {
    getAvailableDestinations,
    getRegionDiscoveryQuota,
    getUnlockedRegionRings,
    resolveDestinationById,
} from '../../survival/expedition-planner.js';
import {
    evaluateRecruitPersuasionCheck,
    getNextBondMilestone,
    getSurvivorDisplayAppearance,
    parseFavorDelta,
    resolveCampResourceId,
} from '../../survival/survivor-engine.js';
import { getRegionTraitDefs, RING_BUDGET_CONFIG } from '../../survival/region-compiler.js';
import { createRegionDirector } from '../../survival/region-director.js';
import { ensureSurvivorVitals, getSurvivorVitalTier } from '../../survival/survivor-vitals.js';
import { TIME_SLOTS } from '../../survival/clock.js';
import { CAMP_EDICTS, getEdictDef, listPendingRaids, previewRaidAutoDefense } from '../../survival/edict-raid-engine.js';
import { stripThinkBlocksForReader } from '../../survival/logical-message-view.js';
import {
    createWorldClockSync,
    DEFAULT_REALTIME_DAY_MS,
    REALTIME_DAY_MS_PRESETS,
} from '../../survival/world-clock-sync.js';
import {
    computeGameClock24h,
    computeSyncedRealtimeAdvance,
    formatDurationMmSs,
    formatSlotsAndRealTime,
    loadRealtimeAnchor,
    saveRealtimeAnchor,
} from '../../survival/realtime-clock-engine.js';
import { getBuildingUseView } from '../../survival/building-use-engine.js';
import { isUnderTreatment, treatmentJob } from '../../survival/injury-care.js';
import {
    evaluateSilentThreatPerception,
    getThreatCommandState,
    COUNTER_PREP_CATALOG,
    ensureActiveThreat,
    getThreatActionLabels,
    getThreatHudView,
    listZoneThreatTraces,
} from '../../survival/threat-intel-engine.js';
import { buildContextualFallbackChatterPool } from '../../survival/camp-chatter-director.js';
import { buildCombatTacticalPackage, evaluateThreatReadiness, previewThreatAutoDefense } from '../../survival/tactical-check-engine.js';
import { getBuildingSpecialtyBonus } from '../../survival/specialty-bonuses.js';
import {
    evaluateLotAdjacency,
    evaluateZoneSpecialization,
    EXTERNAL_EXPEDITION_ZONE_ID,
    getBiomeResourceMultiplier,
    getLotsForZone,
    getZoneBiomePreset,
    getZoneBiomeRule,
    getZoneById,
    getZonePortalsView,
    isBuildingAllowedInBiome,
    listExpandableFrontiers,
    listUnlockedZones,
} from '../../survival/zone-map-engine.js';
import {
    FACILITY_MODS_CATALOG,
    getDurabilityStatus,
    getEffectiveBuildingLevelDef,
    getFacilityModDef,
    getRecipe,
    checkRecipe,
    createRecipeContext,
    INDUSTRY_RESOURCES_V2,
    RECIPES,
    V2_BUILDING_CATALOG,
    isBuildingUnlocked,
} from '../../survival/industry-engine.js';
import {
    evaluateCampNoise,
    evaluatePowerGrid,
    evaluateThermalNetwork,
    getWeatherForDay,
} from '../../survival/grid-thermal-engine.js';
import {
    getBlueprintSlotLimit,
    listCustomBlueprints,
    VALID_BLUEPRINT_KINDS,
} from '../../survival/blueprint-compiler.js';
import { storyBlueprintChoices } from '../../survival/story-blueprints.js';
import {
    detectStoryProposalHints,
    requestBlueprintDraft,
} from '../../survival/blueprint-director.js';
import {
    BACKBONE_TECH_MAP,
    listVisibleBackboneTechs,
    summarizeTechEffects,
    canStartTech,
    computeCurrentEra,
    getZeitgeistModifiers,
    TECH_TRACKS,
    TECH_TRACK_LABELS,
    ZEITGEIST_ROUTES,
} from '../../survival/tech-zeitgeist-engine.js';
import {
    canAccessRegionalNode,
    getVehicleExpeditionBonuses,
    MAX_OUTPOSTS,
    OUTPOST_CATALOG,
    REGIONAL_MAP_NODES,
    VEHICLE_MOD_CATALOG,
} from '../../survival/outpost-vehicle-engine.js';
import {
    computeKeepsakeScripPrice,
    computeSettlementMarketPrices,
    WASTELAND_SETTLEMENTS,
} from '../../survival/faction-diplomacy-engine.js';
import {
    classifyCouncilFactions,
    CRAFT_DOMAIN_IDS,
    CRAFT_DOMAINS,
    ensureSurvivorMastery,
    evaluateCampNeedsLadder,
    getCraftEfficiencyBonus,
    NEEDS_DIMENSIONS,
} from '../../survival/social-mastery-engine.js';
import {
    ERA_BY_NUMBER,
    ERA_DEFINITIONS,
    evaluateEraProgression,
    getMegaprojectDef,
    MEGAPROJECT_CATALOG,
} from '../../survival/megaproject-engine.js';
import {
    getKitbashShellFallbackUrl,
    loadPersonalBlueprintLibrary,
    removeFromPersonalBlueprintLibrary,
    renderBlueprintArchiveCardHtml,
    renderKitbashDeskSketchDataUrl,
    renderKitbashOilDataUrl,
    saveToPersonalBlueprintLibrary,
} from './camp-kitbash-renderer.js';
import {
    listActiveQuests,
    listUnlockedQuestDestinations,
    listZoneClueMarkers,
} from '../../survival/quest-chain-engine.js';
import {
    CROP_CATALOG,
    getCropDef,
    getLivestockDef,
    LIVESTOCK_CATALOG,
    listHomesteadForZone,
} from '../../survival/homestead-engine.js';
import { deriveActiveSystemQuest, mountEventTransition, renderEventTransitionHtml } from './survival-igs-hud.js';
import { inventoryIconKey, RECORD_ICONS } from '../igs-ui/record-icons.js';
import {
    activeSquadIds, isDetained, isProtagonistAway, readCampOrder, revealsPrivateRole,
    CASE_RESOLUTIONS, listCampCaseViews, tryProximityCaseDiscovery,
} from '../../survival/camp-intrigue-engine.js';
import {
    buildingArtImg,
    getEmotionArtUrl,
    getOutcomeIllustrationSpec,
    resourceArtImg,
    shelterCrestImg,
    tileArtImg,
    uiArtImg,
} from './camp-panel-icons.js';
import { bindPassiveChips, renderPassiveChips, describeInjuryTier, resolveDestinationBgSpec, renderExpeditionPlan, renderRegionFilters, validExpeditionDeputy, EXPEDITION_PLAN_CSS } from './expedition-panel.js';
export { describeInjuryTier, resolveDestinationBgSpec };
import { computeIsoLayout, renderRingMapHtml } from './camp-panel-map.js';
import { collectActiveExpeditionMemberIds, createCampRoamingController, getLeadStation } from './camp-roaming.js';
import { createCamp3dController } from './camp-3d-atmosphere.js';
import { createCampOnboardingGuide } from './camp-onboarding-guide.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID, CAMP_PANEL_STYLE_ID } from './camp-panel-style.js';

const ABILITY_LABEL = Object.freeze({
    str: '力量',
    dex: '敏捷',
    con: '体质',
    int: '智力',
    wis: '感知',
    cha: '魅力',
});

export const CAMP_RESOURCE_LABELS = Object.freeze({
    wood: '木材',
    food: '口粮',
    water: '净水',
    scrap: '废铁',
    medicine: '药品',
    meds: '药品',
    medkit: '药品',
    food_raw: '口粮',
    power: '电力',
    fuel: '燃料',
    alloy: '精炼钢材',
    component: '精密零件',
    chemical: '化工原料',
    core_cell: '能源核',
    ammo: '弹药',
    repairPoints: '维修点',
    parts: '零件',
    cloth: '布料',
    ration: '口粮',
    rations: '口粮',
    research: '科研点',
    credits: '废土信用券',
    scrip: '废土信用券',
});

export const OUTCOME_RES_LABEL = CAMP_RESOURCE_LABELS;

export function resolveCampResourceLabel(resId, resDefs = null) {
    const key = String(resId || '').trim();
    if (!key) return '';
    const lower = key.toLowerCase();
    if (resDefs && typeof resDefs.get === 'function') {
        const defEntry = resDefs.get(key) || resDefs.get(lower);
        const defName = typeof defEntry === 'string' ? defEntry : defEntry?.name;
        if (defName) return defName;
    }
    return CAMP_RESOURCE_LABELS[key] || CAMP_RESOURCE_LABELS[lower] || key;
}

const OUTCOME_RES_ORDER = Object.freeze([
    'food',
    'water',
    'wood',
    'scrap',
    'medicine',
    'meds',
    'fuel',
    'ammo',
    'power',
]);

// T19：固定可读顺序整理全部非零资源增量，供 formatBattleLedgerLine 与 buildResourceAndMoraleChips 100% 同源复用
export function collectOrderedResourceDeltas(resourceDeltas) {
    if (!resourceDeltas || typeof resourceDeltas !== 'object') return [];
    const seen = new Set();
    const out = [];
    const pushKey = (k) => {
        if (seen.has(k)) return;
        seen.add(k);
        const val = Math.round(Number(resourceDeltas[k]) || 0);
        if (!val) return;
        out.push({ key: k, label: OUTCOME_RES_LABEL[k] || k, val });
    };
    for (const k of OUTCOME_RES_ORDER) {
        if (Object.prototype.hasOwnProperty.call(resourceDeltas, k)) pushKey(k);
    }
    for (const k of Object.keys(resourceDeltas)) pushKey(k);
    return out;
}

// T19：本场结算明细行，全量按序输出全部非零资源（含木材/净水等）与士气，与筹码芯片 100% 同源
export function formatBattleLedgerLine(resourceDeltas, moraleDelta) {
    const fmt = (n) => (n > 0 ? `+${n}` : String(n));
    const ordered = collectOrderedResourceDeltas(resourceDeltas);
    const mDelta = Math.round(Number(moraleDelta) || 0);
    if (ordered.length === 0 && mDelta === 0) {
        return '本场结算：物资无增减、士气 0';
    }
    const bits = ordered.map((item) => `${item.label} ${fmt(item.val)}`);
    if (mDelta !== 0) bits.push(`士气 ${fmt(mDelta)}`);
    return `本场结算：${bits.join('、')}`;
}

// T25：讣告、黎明简报、GAME OVER 同源死因映射（保留 reason='shortage' 兼容旧档，按 shortageKind 区分单资源断供）
export function describeDeathCause(reason, shortageKind = null) {
    if (reason === 'burnout') {
        return {
            farewellDesc: '长期体精透支，油尽灯枯',
            gameOverTitle: '油尽灯枯 · 避难所陷落',
            gameOverCause: '长期体力精力透支，过劳倒下',
            briefDesc: '过劳透支身亡',
        };
    }
    if (reason === 'raid') {
        return {
            farewellDesc: '在据点防线上力战牺牲',
            gameOverTitle: '防线失守 · 避难所陷落',
            gameOverCause: '在据点防线上力战牺牲',
            briefDesc: '守御据点阵亡',
        };
    }
    if (reason === 'starvation-and-exhaustion') {
        return {
            farewellDesc: '断供与过劳并发，伤势累积离世',
            gameOverTitle: '油尽灯枯 · 避难所陷落',
            gameOverCause: '断供与过劳并发，伤势累积致死',
            briefDesc: '断供与过劳并发身亡',
        };
    }
    if (reason === 'burnout-or-wounds') {
        return {
            farewellDesc: '重伤与过劳累积离世',
            gameOverTitle: '油尽灯枯 · 避难所陷落',
            gameOverCause: '重伤与过劳累积致死',
            briefDesc: '重伤过劳身亡',
        };
    }
    if (reason === 'shortage' || reason === 'starvation') {
        if (shortageKind === 'water') {
            return {
                farewellDesc: '持续断水，脱水衰竭离世',
                gameOverTitle: '断水绝源 · 避难所陷落',
                gameOverCause: '持续断水，脱水衰竭倒下',
                briefDesc: '持续断水，脱水衰竭离世',
            };
        }
        if (shortageKind === 'food') {
            return {
                farewellDesc: '持续断粮，饥饿衰竭离世',
                gameOverTitle: '断粮绝炊 · 避难所陷落',
                gameOverCause: '持续断粮，饥饿衰竭倒下',
                briefDesc: '持续断粮，饥饿衰竭离世',
            };
        }
        return {
            farewellDesc: '持续断粮缺水，衰竭离世',
            gameOverTitle: '断粮绝水 · 避难所陷落',
            gameOverCause: '持续断粮缺水，衰竭倒下',
            briefDesc: '持续断粮缺水，衰竭离世',
        };
    }
    if (reason === 'morale-collapse') {
        return {
            farewellDesc: '据点士气溃散，人心离散',
            gameOverTitle: '人心涣散 · 避难所瓦解',
            gameOverCause: '士气彻底溃散，据点分崩离析',
            briefDesc: '士气溃散瓦解',
        };
    }
    if (reason === 'all-dead' || reason === 'all-survivors-dead') {
        return {
            farewellDesc: '在绝境中力竭倒下，据点无人生还',
            gameOverTitle: '全员覆没 · 避难所终结',
            gameOverCause: '据点全员覆没，无人生还',
            briefDesc: '全员覆没',
        };
    }
    if (reason === 'protagonist-dead' || reason === 'lead-dead') {
        return {
            farewellDesc: '营长倒下，据点群龙无首',
            gameOverTitle: '营长倒下 · 避难所失守',
            gameOverCause: '营长阵亡，据点群龙无首',
            briefDesc: '营长倒下',
        };
    }
    if (reason === 'raid-destroyed' || reason === 'raid-defeat') {
        return {
            farewellDesc: '在敌袭中防线崩溃，据点沦陷',
            gameOverTitle: '防线失守 · 避难所沦陷',
            gameOverCause: '敌袭攻破防线，据点沦陷',
            briefDesc: '敌袭失守',
        };
    }
    if (reason === 'collapse') {
        return {
            farewellDesc: '据点秩序彻底崩塌',
            gameOverTitle: '据点瓦解 · 避难所陷落',
            gameOverCause: '据点秩序崩塌，难以维系',
            briefDesc: '据点瓦解',
        };
    }
    return {
        farewellDesc: '持续断粮缺水，衰竭离世',
        gameOverTitle: '营长倒下，据点失守',
        gameOverCause: '连日危机叠加，据点失守',
        briefDesc: '意外身亡',
    };
}

// Wave 2：Game Over 英文枚举自然中文映射（绝不向玩家裸露原始英文枚举）
const GAME_OVER_REASON_MAP = Object.freeze({
    'morale-collapse': '士气彻底溃散，众人绝望四散，据点分崩离析。',
    'all-dead': '据点全员覆没，无人生还，营火彻底熄灭。',
    'all-survivors-dead': '据点全员覆没，无人生还，营火彻底熄灭。',
    'protagonist-dead': '营长不幸倒下，据点群龙无首，避难所终至解体。',
    'lead-dead': '营长不幸倒下，据点群龙无首，避难所终至解体。',
    'raid-destroyed': '防线在强敌袭击中彻底崩溃，避难所沦陷。',
    'raid-defeat': '防线在强敌袭击中彻底崩溃，避难所沦陷。',
    raid: '在据点防线上力战失守，避难所沦陷。',
    burnout: '长期体力精力透支，过劳倒下，避难所无以为继。',
    'starvation-and-exhaustion': '断供与过劳并发，伤势累积压垮了最后的生机。',
    'burnout-or-wounds': '重伤与过劳累积，终究没能撑过黎明。',
    collapse: '据点防线与秩序彻底崩塌，再难维系运转。',
});

export function describeGameOverReason(reason, shortageKind = null) {
    const raw = String(reason ?? '').trim();
    if (!raw) {
        return '连日透支与重创终于压垮了最后一根稻草，营地无人再能主持大局。';
    }
    const key = raw.toLowerCase();
    if (key === 'shortage' || key === 'starvation') {
        if (shortageKind === 'water') return '持续断水导致脱水衰竭，避难所彻底解体。';
        if (shortageKind === 'food') return '持续断粮导致饥饿衰竭，避难所彻底解体。';
        return '持续断粮缺水，生机耗尽，避难所彻底解体。';
    }
    if (Object.prototype.hasOwnProperty.call(GAME_OVER_REASON_MAP, key)) {
        return GAME_OVER_REASON_MAP[key];
    }
    // 若已是自然中文描述则保留；纯英文/下划线/短横线枚举绝不直接暴露给玩家
    if (/[\u4e00-\u9fff]/.test(raw) && !/^[a-z0-9_-]+$/i.test(raw)) {
        return raw;
    }
    return '连日透支与重创终于压垮了最后一根稻草，营地无人再能主持大局。';
}

// T26：按 resource 聚合黎明简报短缺项并求和缺口（不改写 dayReports 原始持久化结构）
export function aggregateShortages(shortages) {
    const out = [];
    const byRes = new Map();
    for (const s of Array.isArray(shortages) ? shortages : []) {
        if (!s || !s.resource) continue;
        const deficit = Number(s.deficit) || 0;
        if (deficit <= 0) continue;
        if (!byRes.has(s.resource)) {
            const entry = { resource: s.resource, deficit: 0 };
            byRes.set(s.resource, entry);
            out.push(entry);
        }
        const target = byRes.get(s.resource);
        target.deficit = Math.round((target.deficit + deficit) * 100) / 100;
    }
    return out;
}

// T22：威胁线索上限悬浮说明（0/3、0/5、0/7 等按威胁体量动态变化）
export function formatThreatIntelCapTitle(intelLevel, maxIntel) {
    const cur = Math.max(0, Number(intelLevel) || 0);
    const max = Math.max(1, Number(maxIntel) || 3);
    return `已收集 ${cur}/${max} 条威胁线索。线索上限随威胁规模动态变化（小型 1~2、常规 3、较强 5、大型 7、特大 9），可通过外围侦查、勘查营内异常痕迹或与同伴交谈收集。`;
}

// T18：跨日净产受低士气 / 设施损毁 / 空岗 / 作息排班影响时的简短归因说明
export function describeDailyNetAttributions(camp, config, resId) {
    const notes = [];
    const workPenalty = Number(camp?.workPenalty) || 0;
    if (workPenalty > 0) {
        notes.push(`低士气减产 -${Math.round(workPenalty * 100)}%`);
    }
    if (camp?.activeEdict === 'rest_ration') {
        notes.push('休整排班工效 -10%');
    } else if (camp?.activeEdict === 'overtime') {
        notes.push('战时加班工效 +25%');
    }
    const bDefs = getBuildingDefsMap(config);
    for (const lot of Object.values(camp?.lots || {})) {
        if (!lot?.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        if (!lvDef || !(Number(lvDef.effects?.produce?.[resId]) > 0)) continue;
        const bName = bDef?.name || lot.building.buildingId;
        const dur = Number.isFinite(Number(lot.durability)) ? Math.round(Number(lot.durability)) : 100;
        if (dur <= 0) {
            notes.push(`${bName}损毁停工(0%)`);
        } else if (dur < 80) {
            notes.push(`${bName}受损减产(${dur}%)`);
        }
        const slots = resolveBuildingWorkerSlots(bDef, lvDef);
        const workers = Array.isArray(lot.workers) ? lot.workers.length : 0;
        if (slots > 0 && workers === 0) {
            notes.push(`${bName}无人值守 · ${isManufacturingBuilding(bDef.id, bDef) ? '停工' : '低效运转'}`);
        }
    }
    return notes;
}

// 仅把玩家在营地面板中亲手下达、且可直觉撤回的营地调度纳入「本轮调整」撤回条；
// 战斗快照（combat-panel）、楼层记录（floor-note）、开局建档（start）、纪要/事件日志等内部同步包绝不暴露给玩家看。
const REVERSIBLE_CAMP_OPS = new Set([
    'build-start',
    'build-upgrade',
    'build-cancel',
    'build-demolish',
    'assign',
    'unassign',
    'clock',
    'edict',
    'trade',
    'recipe-edit',
    'recruit',
]);

function filterReversibleCampPendingItems(items) {
    if (!Array.isArray(items)) return [];
    return items.filter((item) => item?.op?.op && REVERSIBLE_CAMP_OPS.has(item.op.op));
}

function formatAssignmentLabel(post, camp, config) {
    const raw = String(post || '').trim();
    if (!raw) return '闲置';
    const isBuild = raw.startsWith('build:');
    const lotId = isBuild ? raw.slice(6) : raw;
    const lot = camp?.lots?.[lotId];
    const bDefs = getBuildingDefsMap(config);
    const bId = isBuild ? (lot?.project?.buildingId || lot?.building?.buildingId) : lot?.building?.buildingId;
    const bName = bId ? (bDefs.get(bId)?.name || bId) : '';
    const lotLabel = lot?.label || config?.lots?.find((l) => l.id === lotId)?.label || lotId;
    if (isBuild) return bName ? `施工 ${bName}（${lotLabel}）` : `施工 ${lotLabel}`;
    return bName ? `值守 ${bName}（${lotLabel}）` : `值守 ${lotLabel}`;
}

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function round1(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    const r = Math.round(num * 10) / 10;
    return Object.is(r, -0) ? 0 : r;
}

// Wave 2：库存值统一按可实际消耗整数展示（非负数向下取整，避免 7.6 显示为 8 却在建造 8 耗材时报错「资源不足」），消除碎小数与 -0
export function formatStockInteger(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    const floored = num >= 0 ? Math.floor(num + 1e-6) : Math.ceil(num - 1e-6);
    return String(Object.is(floored, -0) ? 0 : floored);
}

// Wave 2：日净变化（/日）去碎小数格式化：
// - 消除浮点误差与 -0；
// - |x| >= 1 或整数取干净整数（如 +6/日、-4/日、0/日）；
// - 0 < |x| < 1 仅显示干净的 ±0.5 或 ±1，避免微小净变化被误归零或出现 +1.3 / 0.3333 等碎小数。
export function formatDailyDelta(n, { withUnit = false, signed = true, zeroText = '0' } = {}) {
    const num = Number(n);
    if (!Number.isFinite(num)) return withUnit ? `${zeroText}/日` : zeroText;
    const clean = Math.abs(num) < 1e-6 ? 0 : Math.round(num * 1000) / 1000;
    const unit = withUnit ? '/日' : '';
    if (clean === 0) return `${zeroText}${unit}`;
    const abs = Math.abs(clean);
    const prefix = clean > 0 ? (signed ? '+' : '') : '-';
    if (abs >= 1) {
        return `${prefix}${Math.round(abs)}${unit}`;
    }
    const snapped = abs >= 0.75 ? '1' : '0.5';
    return `${prefix}${snapped}${unit}`;
}

// 方案 A：旧版独立「法令」抽屉已降级收编，任何残留 edicts 抽屉请求安全回退至「布防 (threat)」
export function normalizeDrawerTab(drawerId) {
    const raw = String(drawerId || '').trim();
    if (!raw) return null;
    if (raw === 'edicts') return 'threat';
    return raw;
}

export const DIPLOMACY_TIER_LABELS = Object.freeze({
    allied: '盟友',
    friendly: '友善',
    neutral: '中立',
    wary: '戒备',
    hostile: '敌对',
});

export function formatDiplomacyTierLabel(tier, hostile = false) {
    if (hostile) return '敌对';
    const raw = String(tier || '').trim();
    if (!raw) return '中立';
    const mapped = DIPLOMACY_TIER_LABELS[raw.toLowerCase()];
    return mapped || raw;
}

export function formatChronicleReportExcerpt(rawBody) {
    return stripThinkBlocksForReader(rawBody || '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn>/gi, '')
        .replace(/<\/?surv-turn\b[^>]*>/gi, '')
        .replace(/\[surv:[^\]]*\]/gi, '')
        .replace(/\[igs-scene:[^\]]*\]/gi, '')
        .replace(/\[igs-bg:[^\]]*\]/gi, '')
        .replace(/\[igs-fx:[^\]]*\]/gi, '')
        .replace(/\[igs-char:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '$1：「$2」')
        .replace(/\[igs-thought:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '（$1）$2')
        .replace(/\[igs-[^\]]*\]/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function resolveDisplayedDrawerLot(camp, activeZoneId, selectedLotId, viewMode = 'oil') {
    if (!camp || !camp.lots || typeof camp.lots !== 'object') return null;
    const direct = selectedLotId ? (camp.lots[selectedLotId] || null) : null;
    if (viewMode === 'oil') {
        if (direct && direct.building) return direct;
        const zoneLots = Object.values(getLotsForZone(camp, activeZoneId));
        return zoneLots.find((l) => l && l.building)
            || Object.values(camp.lots).find((l) => l && l.building)
            || direct
            || null;
    }
    return direct;
}

export function shouldAutoPopupSpecialEvent(ev) {
    if (!ev || typeof ev !== 'object') return false;
    if (ev.autoPopup === true) return true;
    const kind = String(ev.kind || '').trim().toLowerCase();
    return kind === 'urgent' || kind === 'crisis';
}

export function listDamagedCampLots(camp, threshold = 70) {
    if (!camp || !camp.lots || typeof camp.lots !== 'object') return [];
    const limit = Number.isFinite(Number(threshold)) ? Number(threshold) : 70;
    return Object.values(camp.lots)
        .filter((lot) => {
            if (!lot || typeof lot !== 'object') return false;
            const hasBuilt = Boolean(
                (lot.building && (lot.building.buildingId || lot.building.id || typeof lot.building === 'object'))
                || lot.buildingId
                || lot.built === true,
            );
            if (!hasBuilt) return false;
            const isConstructing = Boolean(
                (lot.project && (!lot.project.status || lot.project.status === 'building'))
                || lot.status === 'building',
            );
            if (isConstructing) return false;
            const dur = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
            return dur < limit;
        })
        .sort((a, b) => {
            const da = Number.isFinite(Number(a.durability)) ? Number(a.durability) : 100;
            const db = Number.isFinite(Number(b.durability)) ? Number(b.durability) : 100;
            if (da !== db) return da - db;
            return String(a.id || '').localeCompare(String(b.id || ''));
        });
}

const preloadedDestBgUrls = new Set();

export function preloadDestinationBgUrls(
    destinations = [],
    { ImageCtor = (typeof Image === 'function' ? Image : null), cache = preloadedDestBgUrls } = {},
) {
    if (!Array.isArray(destinations) || destinations.length === 0) return [];
    const warmed = [];
    for (const d of destinations) {
        if (!d) continue;
        const spec = resolveDestinationBgSpec(d);
        const url = spec?.url;
        if (!url || cache.has(url)) continue;
        cache.add(url);
        warmed.push(url);
        if (typeof ImageCtor === 'function') {
            try {
                const img = new ImageCtor();
                img.decoding = 'async';
                img.src = url;
            } catch { /* ignore */ }
        }
    }
    return warmed;
}

function addCssClass(el, cls) {
    if (!el || !cls) return;
    if (el.classList && typeof el.classList.add === 'function') {
        el.classList.add(cls);
        return;
    }
    const cur = String(el.className || '').trim();
    const parts = cur ? cur.split(/\s+/) : [];
    if (!parts.includes(cls)) {
        parts.push(cls);
        el.className = parts.join(' ');
    }
}

export function formatReportFileCode({ day = 1, campName = '', prefix = 'FILE', suffix = '' } = {}) {
    const dayStr = String(Math.max(1, Math.round(Number(day) || 1))).padStart(2, '0');
    const loc = String(suffix || campName || '废土据点').trim().slice(0, 18);
    return `${String(prefix || 'FILE').toUpperCase()} // DAY-${dayStr}${loc ? ` · ${loc}` : ''}`;
}

export function renderReportFileCodeHtml(opts = {}) {
    return `<div class="igs-report-file-code" aria-hidden="true">${escapeHtml(formatReportFileCode(opts))}</div>`;
}

export function renderReportStampButtonHtml({
    action,
    tone = 'crimson',
    mainLabel = '已阅 · 归档',
    subLabel = '',
    extraAttrs = '',
} = {}) {
    const attrPart = extraAttrs ? ` ${String(extraAttrs).trim()}` : '';
    const subHtml = subLabel ? `\n        <span class="igs-stamp-sub">${escapeHtml(subLabel)}</span>` : '';
    return `
      <button type="button" class="igs-report-stamp-btn" data-camp-action="${escapeHtml(action)}" data-stamp-tone="${escapeHtml(tone)}"${attrPart}>
        <span class="igs-stamp-main">${escapeHtml(mainLabel)}</span>${subHtml}
      </button>
    `;
}

export function triggerReportStampClose(
    btnEl,
    modalEl,
    onAfterStamp,
    {
        noShake = false,
        closeDelayMs = 240,
        finishDelayMs = 400,
        reducedMotion = null,
        timerRegistry = null,
        globalObj = null,
    } = {},
) {
    if (btnEl) {
        const alreadyStamping = btnEl.dataset?.stamping === '1'
            || (typeof btnEl.getAttribute === 'function' && btnEl.getAttribute('data-stamping') === '1');
        if (alreadyStamping) return false;
        if (btnEl.dataset) btnEl.dataset.stamping = '1';
        if (typeof btnEl.setAttribute === 'function') btnEl.setAttribute('data-stamping', '1');
        addCssClass(btnEl, 'is-stamping');
    }

    const tone = String(
        (typeof btnEl?.getAttribute === 'function' ? btnEl.getAttribute('data-stamp-tone') : '')
        || btnEl?.dataset?.stampTone
        || '',
    ).toLowerCase();
    const isAsh = tone === 'ash';
    const hostGlobal = globalObj || (typeof globalThis !== 'undefined' ? globalThis : null);
    let isReduced = reducedMotion === true;
    if (reducedMotion === null) {
        try {
            isReduced = Boolean(hostGlobal?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
        } catch {
            isReduced = false;
        }
    }

    if (!noShake && !isAsh && !isReduced && modalEl) {
        addCssClass(modalEl, 'is-stamp-shaking');
    }

    const closeWait = Math.max(0, Number(closeDelayMs) || 0);
    const finishWait = Math.max(0, Number(finishDelayMs) || 0);
    const backdropEl = modalEl?.parentNode && String(modalEl.parentNode.className || '').includes('backdrop')
        ? modalEl.parentNode
        : null;

    const runAfter = () => {
        if (typeof onAfterStamp === 'function') onAfterStamp();
    };

    if (finishWait <= 0) {
        if (modalEl) addCssClass(modalEl, 'igs-report-closing');
        if (backdropEl) addCssClass(backdropEl, 'igs-report-closing');
        runAfter();
        return true;
    }

    const setTimer = typeof hostGlobal?.setTimeout === 'function' ? hostGlobal.setTimeout.bind(hostGlobal) : setTimeout;
    const tClose = setTimer(() => {
        timerRegistry?.delete?.(tClose);
        if (modalEl) addCssClass(modalEl, 'igs-report-closing');
        if (backdropEl) addCssClass(backdropEl, 'igs-report-closing');
    }, Math.min(closeWait, finishWait));
    timerRegistry?.add?.(tClose);

    const tDone = setTimer(() => {
        timerRegistry?.delete?.(tDone);
        runAfter();
    }, finishWait);
    timerRegistry?.add?.(tDone);

    return true;
}

export const INDUSTRIAL_TIER_RESOURCE_IDS = Object.freeze([
    'ration',
    'alloy',
    'component',
    'chemical',
    'core_cell',
    'scrip',
]);

const INDUSTRIAL_TIER_RESOURCE_SET = new Set(INDUSTRIAL_TIER_RESOURCE_IDS);

export function isEra1IndustrialResourcesEmpty(currentEra, resources = {}) {
    if ((Number(currentEra) || 1) > 1) return false;
    return INDUSTRIAL_TIER_RESOURCE_IDS.every((id) => (Number(resources?.[id]) || 0) <= 0);
}

export function partitionBottomBarResources(configResources = [], fallbackIndustryResources = [], currentEra = 1, resources = {}, expanded = false) {
    const cfgList = Array.isArray(configResources) ? configResources : [];
    const fallbackById = new Map((Array.isArray(fallbackIndustryResources) ? fallbackIndustryResources : []).map((r) => [r.id, r]));
    const cfgById = new Map(cfgList.map((r) => [r.id, r]));

    const baseResources = cfgList.filter((r) => r && !INDUSTRIAL_TIER_RESOURCE_SET.has(r.id));
    const industrialResources = INDUSTRIAL_TIER_RESOURCE_IDS
        .map((id) => cfgById.get(id) || fallbackById.get(id))
        .filter(Boolean);

    const era1IndustrialEmpty = isEra1IndustrialResourcesEmpty(currentEra, resources);
    const hideIndustrial = era1IndustrialEmpty && !expanded;
    return {
        baseResources,
        industrialResources,
        era1IndustrialEmpty,
        hideIndustrial,
        showToggle: era1IndustrialEmpty,
        toggleLabel: expanded ? '收起 ▴' : '工业物资 (0) ▸',
    };
}

const ABILITY_SHORT_LABEL = Object.freeze({
    str: '力',
    dex: '敏',
    con: '体',
    int: '智',
    wis: '感',
    cha: '魅',
});

export function formatCompactAbilityTag(abKey, score) {
    const shortName = ABILITY_SHORT_LABEL[abKey] || ABILITY_LABEL[abKey] || String(abKey || '').toUpperCase();
    return `${shortName}${Math.round(Number(score) || 10)}×${abilityEfficiencyMultiplier(score).toFixed(2)}`;
}

const CAMP_PANEL_M3M4_CSS = `
/* M3/M4: 顶部横幅让位不遮挡据点/探索/成员核心页签 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-header { position: relative; z-index: 65; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tabs { position: relative; z-index: 68; }
html[data-camp-panel-open="1"] #igs-survival-igs-hud .igs-sh-banner {
  top: 68px !important;
  left: auto !important;
  right: 16px !important;
  transform: none !important;
  max-width: min(400px, calc(100vw - 32px)) !important;
}
/* M3/M4: 战略面板载具改装卡片标题横向通栏，杜绝单字竖排 */
#${CAMP_PANEL_ROOT_ID} .igs-vehicle-mod-card {
  flex-direction: column !important;
  align-items: stretch !important;
  gap: 6px !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-vehicle-mod-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}
#${CAMP_PANEL_ROOT_ID} .igs-vehicle-mod-title {
  white-space: nowrap;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-vehicle-mod-head .igs-camp-btn {
  flex: 0 0 auto;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-vehicle-mod-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}
/* M3/M4: 底部 Toast 上移避开底栏资源条 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast {
  bottom: 132px !important;
  max-width: min(560px, calc(100vw - 32px));
  text-align: center;
  white-space: normal;
}
/* M3/M4: 纪元1全零工业物资折叠时真正隐藏6枚高阶芯片并内联收尾，消除空第三行 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-resources[data-t2-collapsed-era1="1"] {
  min-height: 0;
  row-gap: 4px;
  align-items: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-t2-toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  cursor: pointer;
}
@media (max-width: 540px) {
  #${CAMP_PANEL_ROOT_ID} [data-camp-event-outcome-modal] .igs-camp-outcome-modal {
    width: 100%;
    max-height: 100%;
    overflow-y: auto;
  }
  #${CAMP_PANEL_ROOT_ID} [data-camp-event-outcome-modal] .igs-camp-outcome-hero {
    flex-shrink: 0;
  }
  #${CAMP_PANEL_ROOT_ID} [data-camp-event-outcome-modal] .igs-camp-outcome-foot {
    flex-wrap: wrap;
  }
}
`;

const SCHEDULE_DISPLAY_META = Object.freeze({
    none: Object.freeze({ title: '常规排班', shortLabel: '常规', tone: 'accent' }),
    overtime: Object.freeze({ title: '战时加班', shortLabel: '加班', tone: 'warn' }),
    rest_ration: Object.freeze({ title: '休整减负', shortLabel: '休整', tone: 'good' }),
});

// 方案 A：基于引擎真实口径（CAMP_EDICTS + EDICT_VITALS_MODIFIERS + recomputeCampDerived + estimateDailyNet）
// 生成 3 档营地作息排班的即时数值与切换对比预览，零硬编码分叉。
export function buildCampSchedulePreview(preview, config) {
    const camp = preview?.camp || null;
    const activeDef = getEdictDef(camp?.activeEdict);
    const activeId = activeDef.id;
    const difficultyId = preview?.startConfig?.difficulty || null;
    const resNameMap = new Map((config?.resources || []).map((r) => [r.id, r.name || r.id]));
    const keyResOrder = ['food', 'water', 'wood', 'scrap', 'medicine', 'meds', 'power'];
    const orderedResIds = [
        ...keyResOrder.filter((id) => resNameMap.has(id)),
        ...(config?.resources || []).map((r) => r.id).filter((id) => !keyResOrder.includes(id)),
    ];

    const computeNetForEdict = (edictId) => {
        if (!camp || !config) return {};
        const probeCamp = cloneCampForProbe(camp);
        probeCamp.activeEdict = edictId;
        recomputeCampDerived(probeCamp, config, { survivors: preview?.survivors });
        return estimateDailyNet(probeCamp, config, difficultyId);
    };

    const activeNet = computeNetForEdict(activeId);
    const options = Object.values(CAMP_EDICTS).map((ed) => {
        const meta = SCHEDULE_DISPLAY_META[ed.id] || { title: ed.name, shortLabel: ed.shortLabel, tone: 'accent' };
        const workEffPct = Math.round((Number(ed.workEffDelta) || 0) * 100);
        const buildPowerBonus = Number(ed.buildPowerBonus) || 0;
        const dailyMoraleDelta = Number(ed.dailyMoraleDelta) || 0;
        const vitalsMod = EDICT_VITALS_MODIFIERS[ed.id] || EDICT_VITALS_MODIFIERS.none;
        const dailyNet = ed.id === activeId ? activeNet : computeNetForEdict(ed.id);
        const netDiffs = [];
        for (const resId of orderedResIds) {
            const diff = Math.round(((Number(dailyNet[resId]) || 0) - (Number(activeNet[resId]) || 0)) * 100) / 100;
            if (Math.abs(diff) >= 0.05) {
                const label = resolveCampResourceLabel(resId, resNameMap);
                netDiffs.push({
                    resId,
                    name: label,
                    diff,
                    text: `${label} ${formatDailyDelta(diff, { withUnit: true })}`,
                });
            }
        }
        const netSummaryItems = orderedResIds
            .slice(0, 4)
            .map((resId) => {
                const label = resolveCampResourceLabel(resId, resNameMap);
                return {
                    resId,
                    name: label,
                    val: Number(dailyNet[resId]) || 0,
                    text: `${label} ${formatDailyDelta(Number(dailyNet[resId]) || 0, { withUnit: true })}`,
                };
            });
        const fmtSignInt = (n) => (n > 0 ? `+${n}` : `${n}`);
        let vitalsSummary = '跨日体精按常规结算';
        if (vitalsMod.workingStamina !== 0 || vitalsMod.workingEnergy !== 0 || vitalsMod.idleStamina !== 0 || vitalsMod.idleEnergy !== 0) {
            const parts = [];
            if (vitalsMod.workingStamina !== 0 || vitalsMod.workingEnergy !== 0) {
                parts.push(`在岗 体${fmtSignInt(vitalsMod.workingStamina)}/精${fmtSignInt(vitalsMod.workingEnergy)}`);
            }
            if (vitalsMod.idleStamina !== 0 || vitalsMod.idleEnergy !== 0) {
                parts.push(`闲置 体${fmtSignInt(vitalsMod.idleStamina)}/精${fmtSignInt(vitalsMod.idleEnergy)}`);
            }
            vitalsSummary = `跨日 ${parts.join(' · ')}`;
        }
        const effectBits = [
            `工效 ${workEffPct > 0 ? `+${workEffPct}%` : `${workEffPct}%`}`,
            ...(buildPowerBonus > 0 ? [`建造 +${buildPowerBonus}/人`] : []),
            `士气 ${dailyMoraleDelta > 0 ? `+${dailyMoraleDelta}` : `${dailyMoraleDelta}`}/日`,
        ];
        const moraleDiffFromActive = dailyMoraleDelta - (Number(activeDef.dailyMoraleDelta) || 0);
        return {
            id: ed.id,
            active: ed.id === activeId,
            title: meta.title,
            shortLabel: meta.shortLabel,
            tone: meta.tone,
            engineName: ed.name,
            workEffPct,
            buildPowerBonus,
            dailyMoraleDelta,
            moraleDiffFromActive,
            vitalsMod,
            vitalsSummary,
            effectSummary: effectBits.join(' · '),
            dailyNet,
            netSummaryItems,
            netDiffs,
        };
    });

    const activeOption = options.find((o) => o.active) || options[0];
    return { activeId, activeOption, options };
}

function formatNumber(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    const clean = Math.abs(num) < 1e-6 ? 0 : round1(num);
    if (clean === 0) return '0';
    return Number.isInteger(clean) ? String(clean) : String(clean);
}

// Wave 2：计算显式深休整（+6h）当前体/精恢复加成（与 replay.js 阶段 2.3 完全同口径）
export function describeDeepRestRecovery(camp) {
    const memberCount = Number(camp?.memberCount) || 1;
    const beds = Number(camp?.beds) || 0;
    const hasBed = memberCount <= beds;
    const hasSupplies = (Number(camp?.resources?.food) || 0) > 0 && (Number(camp?.resources?.water) || 0) > 0;
    const baseStamina = hasBed ? 16 : 10;
    const baseEnergy = hasBed ? 14 : 9;
    const shortageFactor = hasSupplies ? 1 : 0.7;
    const staminaGain = Math.round(baseStamina * shortageFactor);
    const energyGain = Math.round(baseEnergy * shortageFactor);
    const condLabel = hasBed
        ? (hasSupplies ? '有床位' : '有床位·断供折减')
        : (hasSupplies ? '缺床位' : '缺床位·断供折减');
    return {
        hasBed,
        hasSupplies,
        staminaGain,
        energyGain,
        shortHint: `${condLabel} 体+${staminaGain}/精+${energyGain}`,
        detailHint: `全员深休整 +6h（${condLabel}：体力 +${staminaGain} / 精力 +${energyGain}）`,
    };
}

// Wave 2：士气归零 24h「濒临瓦解」缓冲窗警示信息（士气拉回 ≥10 自动消除）
export function getMoraleCollapseGraceInfo(camp) {
    const graceDay = Number.isInteger(camp?.collapseGraceDay) ? camp.collapseGraceDay : null;
    const morale = Math.max(0, Math.min(100, Math.round(Number(camp?.morale) || 0)));
    if (graceDay === null || morale >= 10) return null;
    return {
        graceDay,
        morale,
        urgentText: `士气濒临瓦解 · 第 ${graceDay} 天日结前拉回至 ≥10 否则据点崩溃`,
        hudBadge: `濒临瓦解·第${graceDay}天日结前需≥10`,
    };
}

// Wave 2：事件 2 天决策窗口剩余天数格式化（expiresDay = day + 1 => 剩余 2 天；expiresDay <= day => 今日截止）
export function formatEventWindowRemainText(ev, currentDay = 1) {
    const cur = Math.max(1, Number(currentDay) || 1);
    const exp = Number(ev?.expiresDay);
    if (!Number.isFinite(exp)) {
        return { remainDays: 1, isLastDay: true, label: '今日截止', tone: 'bad' };
    }
    const diff = Math.max(0, Math.floor(exp) - cur);
    if (diff === 0) {
        return { remainDays: 1, isLastDay: true, label: '今日截止', tone: 'bad' };
    }
    const inclusiveDays = diff + 1;
    return { remainDays: inclusiveDays, isLastDay: false, label: `剩余 ${inclusiveDays} 天`, tone: 'accent' };
}

// Wave 2：判断当前是否应强弹 Day 14 / 抵近威胁迎战大弹窗
export function shouldTriggerThreatArrivalModal(preview, threatHud, dismissedKeys = null, scopeKey = 'default') {
    const activeThreat = preview?.threat?.active || null;
    if (!activeThreat || activeThreat.status === 'resolved') return null;
    if (activeThreat.status !== 'arrived' && (!(Number(activeThreat.intelLevel) >= 1) || threatHud?.responseMode === 'unknown')) return null;
    const curDay = Math.max(1, Number(preview?.clock?.day) || 1);
    const arrived = Boolean(
        threatHud?.arrived
        || activeThreat.status === 'arrived'
        || (Number.isFinite(Number(activeThreat.countdownSlots)) && Number(activeThreat.countdownSlots) <= 0),
    );
    const isDay14Major = Boolean(
        curDay >= 14
        && (
            arrived
            || (Number.isFinite(Number(activeThreat.countdownSlots)) && Number(activeThreat.countdownSlots) <= 4)
            || activeThreat.isMajor
            || /潮|总攻|血月|满月|大举|突袭/.test(String(activeThreat.title || ''))
        ),
    );
    if (!arrived && !isDay14Major) return null;
    const key = `${scopeKey || 'default'}|${activeThreat.id || 'active'}|d${curDay}`;
    if (dismissedKeys && typeof dismissedKeys.has === 'function' && dismissedKeys.has(key)) {
        return null;
    }
    return {
        key,
        threat: activeThreat,
        arrived,
        isDay14Major,
        day: curDay,
    };
}

function cloneCampForProbe(camp) {
    return JSON.parse(JSON.stringify(camp));
}

// 按当前存量与日净消耗估算口粮/净水还能撑几天（<2 天触发告急）
export function estimateSupplyDaysLeft(amount, dailyDelta, memberCount = 1) {
    const val = Math.max(0, Number(amount) || 0);
    const delta = Number(dailyDelta) || 0;
    if (val <= 0 && (Number(memberCount) || 0) > 0 && delta <= 0) return 0;
    if (delta < 0) return val / Math.abs(delta);
    return Infinity;
}

// 断供或体精透支时，按 day-settle.js 同口径推算死亡倒计时（P73 / P81 / P93）
export function estimateDeathCountdown(survivor, camp, dailyNet = {}) {
    if (!survivor || survivor.status === 'dead') return null;
    const curInjury = Math.max(0, Math.min(100, Math.round(Number(survivor.injury) || 0)));
    if (curInjury >= 100) return { days: 0, nextDayGain: 0, hasShortage: true, hasBurnout: false };
    const food = Number(camp?.resources?.food) || 0;
    const water = Number(camp?.resources?.water) || 0;
    const members = Math.max(1, Number(camp?.memberCount) || 1);
    const foodDays = estimateSupplyDaysLeft(food, dailyNet?.food, members);
    const waterDays = estimateSupplyDaysLeft(water, dailyNet?.water, members);
    const hasShortage = food <= 0 || water <= 0 || foodDays < 1 || waterDays < 1 || (Number(camp?.consecutiveStarvationDays) || 0) > 0;

    const vitals = ensureSurvivorVitals(survivor);
    const stamina = Math.round(Number(vitals.stamina) || 0);
    const energy = Math.round(Number(vitals.energy) || 0);
    const isWorking = Boolean(camp?.assignments?.[survivor.id]);
    const hasBurnout = (stamina <= 0 || energy <= 0)
        && (hasShortage || isWorking || (Number(survivor.exhaustionDays) || 0) >= 1);

    if (!hasShortage && !hasBurnout) return null;

    let inj = curInjury;
    let starvDays = Number(camp?.consecutiveStarvationDays) || 0;
    let nextDayGain = 0;
    for (let d = 1; d <= 14; d += 1) {
        let gain = 0;
        if (hasShortage) {
            starvDays += 1;
            gain += starvDays >= 3 ? 20 : 12;
        }
        if (hasBurnout) {
            gain += (stamina <= 0 && energy <= 0) ? 26 : 16;
        }
        if (d === 1) nextDayGain = gain;
        inj += gain;
        if (inj >= 100) {
            return { days: d, nextDayGain, hasShortage, hasBurnout };
        }
    }
    return { days: 14, nextDayGain, hasShortage, hasBurnout };
}

// R31：致命预测的补救建议按成因分开给（断供时休整不降伤势，只有补给或包扎有效）
export function describeDeathCountdownAdvice(countdown, { short = false } = {}) {
    if (!countdown) return '';
    if (countdown.hasShortage && countdown.hasBurnout) {
        return short ? '断供需补给或包扎；过劳需包扎或休整' : '断供：请立即补给或包扎（断供时休整无效）；过劳：包扎或休整';
    }
    if (countdown.hasShortage) return short ? '补给或包扎（休整无效）' : '请立即补给或包扎（断供时休整无效）';
    return '包扎或休整';
}

// 估算当前配置下各资源的每日净产出/消耗（仅用于 HUD 速览）
export function estimateDailyNet(camp, config, difficultyId = null) {
    const net = {};
    for (const r of config?.resources || []) net[r.id] = 0;
    const diff = difficultyId ? config?.difficulty?.[difficultyId] : Object.values(config?.difficulty || {})[0];
    const resMult = Number(diff?.resourceMult) || 1;
    const consumeMult = Number(diff?.consumeMult) || 1;
    const workFactor = Math.max(0.25, 1 - (Number(camp?.workPenalty) || 0));
    const bDefs = getBuildingDefsMap(config);

    for (const lot of Object.values(camp?.lots || {})) {
        if (!lot.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        if (!lvDef) continue;
        const isDestroyed = Number.isFinite(Number(lot.durability)) && Number(lot.durability) <= 0;
        const mult = isDestroyed ? 0 : ((Number(lot.efficiencyMult) || 0) * resMult * workFactor);
        const lotBiome = lot.biome || 'yard';
        for (const [resId, amt] of Object.entries(lvDef.effects?.produce || {})) {
            if (Object.prototype.hasOwnProperty.call(net, resId)) {
                net[resId] += (Number(amt) || 0) * mult * getBiomeResourceMultiplier(lotBiome, resId);
            }
        }
        const unmanned = resolveBuildingWorkerSlots(bDef, lvDef) && !lot.workers?.length;
        const upkeepMult = unmanned ? (isManufacturingBuilding(bDef.id, bDef) ? 0 : UNMANNED_BASE_EFFICIENCY) : 1;
        for (const [resId, amt] of Object.entries(lvDef.upkeep || {})) {
            if (Object.prototype.hasOwnProperty.call(net, resId)) {
                net[resId] -= (Number(amt) || 0) * upkeepMult;
            }
        }
    }

    const members = Math.max(1, Number(camp?.memberCount) || 1);
    const rationMult = hasCornerstone(camp, 'cs_ration_discipline') ? 0.85 : 1;
    let grossWaterProd = 0;
    for (const lot of Object.values(camp?.lots || {})) {
        if (!lot.building) continue;
        const bDef = bDefs.get(lot.building.buildingId);
        const lvDef = bDef?.levels?.[(lot.building.level || 1) - 1];
        if (lvDef?.effects?.produce?.water > 0 && (Number(lot.efficiencyMult) || 0) > 0) {
            grossWaterProd += Number(lvDef.effects.produce.water) * (Number(lot.efficiencyMult) || 0);
        }
    }
    if (hasCornerstone(camp, 'cs_field_distill') && grossWaterProd > 0) {
        const medKey = Object.prototype.hasOwnProperty.call(net, 'medicine') ? 'medicine' : (Object.prototype.hasOwnProperty.call(net, 'meds') ? 'meds' : '');
        if (medKey) net[medKey] += 1;
    }
    for (const r of config?.resources || []) {
        if (r.dailyConsumePerMember > 0) {
            const csMult = (r.id === 'food' || r.id === 'water') ? rationMult : 1;
            net[r.id] -= r.dailyConsumePerMember * members * consumeMult * csMult;
        }
    }

    for (const k of Object.keys(net)) net[k] = round1(net[k]);
    return net;
}

// 估算招募 1 名新成员后的每日粮水消耗增量与净值变化（P47）
export function formatRecruitSupplyImpact(camp, config, difficultyId = null) {
    const diff = difficultyId ? config?.difficulty?.[difficultyId] : Object.values(config?.difficulty || {})[0];
    const consumeMult = Number(diff?.consumeMult) || 1;
    const rationMult = hasCornerstone(camp, 'cs_ration_discipline') ? 0.85 : 1;
    const resources = Array.isArray(config?.resources) ? config.resources : [];
    const foodDef = resources.find((r) => r.id === 'food');
    const waterDef = resources.find((r) => r.id === 'water');
    const foodAdd = round1((Number(foodDef?.dailyConsumePerMember) || 1) * consumeMult * rationMult);
    const waterAdd = round1((Number(waterDef?.dailyConsumePerMember) || 1) * consumeMult * rationMult);
    const curNet = estimateDailyNet(camp, config, difficultyId);
    const afterFoodNet = round1((Number(curNet.food) || 0) - foodAdd);
    const afterWaterNet = round1((Number(curNet.water) || 0) - waterAdd);
    const fmtSign = (n) => formatDailyDelta(n);
    const nextMembers = Math.max(1, (Number(camp?.memberCount) || 1) + 1);
    const foodAmt = Number(camp?.resources?.food) || 0;
    const waterAmt = Number(camp?.resources?.water) || 0;
    const foodDaysAfter = estimateSupplyDaysLeft(foodAmt, afterFoodNet, nextMembers);
    const waterDaysAfter = estimateSupplyDaysLeft(waterAmt, afterWaterNet, nextMembers);
    const fmtDaysWarn = (label, days) => {
        if (days <= 0) return `${label}已断供`;
        if (days < 1) return `${label}不足1天`;
        return `${label}仅够约${formatNumber(round1(days))}天`;
    };
    const warnParts = [];
    if (Number.isFinite(foodDaysAfter) && foodDaysAfter < 3) {
        warnParts.push(fmtDaysWarn('口粮', foodDaysAfter));
    }
    if (Number.isFinite(waterDaysAfter) && waterDaysAfter < 3) {
        warnParts.push(fmtDaysWarn('净水', waterDaysAfter));
    }
    const shortText = `入营将增日耗：口粮 ${formatDailyDelta(foodAdd, { withUnit: true })} · 净水 ${formatDailyDelta(waterAdd, { withUnit: true })}（招后日净 粮${fmtSign(afterFoodNet)} / 水${fmtSign(afterWaterNet)}${warnParts.length ? ` · ⚠ ${warnParts.join('、')}` : ''}）`;
    const detailText = `日耗增 口粮${formatDailyDelta(foodAdd)} / 净水${formatDailyDelta(waterAdd)} · 招后日净 粮${fmtSign(afterFoodNet)}/水${fmtSign(afterWaterNet)}${warnParts.length ? `（${warnParts.join('、')}）` : ''}`;
    return { foodAdd, waterAdd, afterFoodNet, afterWaterNet, foodDaysAfter, waterDaysAfter, shortText, detailText };
}

// 检查某成员是否为某个运转设施或施工项目的唯一值守人（P87：休整撤岗停工预警）
export function getSoleWorkerFacilityWarning(camp, config, survivorId) {
    if (!camp || !survivorId) return null;
    const bDefs = getBuildingDefsMap(config);
    const stalledNames = [];
    for (const lot of Object.values(camp.lots || {})) {
        if (!lot) continue;
        if (lot.building && Array.isArray(lot.workers) && lot.workers.length === 1 && lot.workers[0] === survivorId) {
            const bName = bDefs.get(lot.building.buildingId)?.name || lot.building.buildingId || lot.label || lot.id;
            stalledNames.push(bName);
        }
        if (lot.project && lot.project.status === 'building' && Array.isArray(lot.project.workers) && lot.project.workers.length === 1 && lot.project.workers[0] === survivorId) {
            const pName = bDefs.get(lot.project.buildingId)?.name || lot.project.buildingId || lot.label || lot.id;
            stalledNames.push(`${pName}施工`);
        }
    }
    if (!stalledNames.length) return null;
    const joined = stalledNames.join('、');
    return {
        stalledNames,
        shortText: `撤岗将致「${joined}」停工`,
        detailText: `⚠ 唯一值守：休整撤岗将导致「${joined}」暂时停工，请留意补派人手`,
    };
}

// 解析当前营地可用于派工的成员名单（排除正在外出探险的成员）
export function resolveCampRoster(state, getAbilityScore) {
    const out = [];
    const seen = new Set();
    const byId = state?.survivors?.byId || {};
    const outOnExp = collectActiveExpeditionMemberIds(state?.expeditions);
    for (const [id, surv] of Object.entries(byId)) {
        if (surv && surv.status && surv.status !== 'member') continue;
        if (outOnExp.has(id)) continue;
        seen.add(id);
        out.push({ id, name: surv?.name || id });
    }
    for (const survId of Object.keys(state?.camp?.assignments || {})) {
        if (seen.has(survId) || outOnExp.has(survId)) continue;
        seen.add(survId);
        out.push({ id: survId, name: survId === 'lead' ? '营长（主角）' : `成员 ${survId}` });
    }
    const targetCount = Math.max(1, Number(state?.camp?.memberCount) || 2);
    for (let idx = 1; out.length + outOnExp.size < targetCount; idx += 1) {
        const id = idx === 1 && !seen.has('lead') && !outOnExp.has('lead') ? 'lead' : `m${idx}`;
        if (seen.has(id) || outOnExp.has(id)) continue;
        seen.add(id);
        out.push({ id, name: id === 'lead' ? '营长（主角）' : `幸存者 #${idx}` });
    }
    return out.map((m) => ({
        ...m,
        abilityScore: (key) => {
            if (typeof getAbilityScore === 'function') {
                const v = getAbilityScore(m.id, key);
                if (Number.isFinite(v)) return v;
            }
            const s = byId[m.id]?.abilities?.[key];
            return Number.isFinite(s) ? s : 10;
        },
    }));
}

// 格式化单条待提交 op 的简洁中文标签
const INTRIGUE_LABELS = Object.freeze({
    audit: '暗查', detain: '看管', release: '放行', expel: '逐出', execute: '流放',
});

const CASE_LABELS = Object.freeze({
    adopt_plan: '采纳方案', care_rest: '准假照料', gentle_reprimand: '私下敲打',
    strict_discipline: '按规看管', expose_confront: '当面追责',
});

export function formatPendingOpLabel(op, config) {
    const bDefs = getBuildingDefsMap(config);
    const lotLabel = (lotId) => config?.lots?.find((l) => l.id === lotId)?.label || lotId;
    const bName = (bId) => bDefs.get(bId)?.name || bId;
    if (!op || typeof op !== 'object') return '未知操作';
    switch (op.op) {
        case 'camp-deputy': return '调整留守';
        case 'camp-case-discover': return '记下线索';
        case 'camp-case-resolve': return CASE_LABELS[op.resolution] || '结案';
        case 'camp-intrigue-action': return INTRIGUE_LABELS[op.action] || '营地治安';
        case 'build-start':
            return `开工 · ${bName(op.buildingId)}（${lotLabel(op.lotId)}）`;
        case 'build-upgrade':
            return `升级 · ${lotLabel(op.lotId)}`;
        case 'build-cancel':
            return `取消施工 · ${lotLabel(op.lotId)}`;
        case 'build-demolish':
            return `拆除建筑 · ${lotLabel(op.lotId)}`;
        case 'assign': {
            const isBuild = String(op.post || '').startsWith('build:');
            const target = isBuild ? `施工 ${lotLabel(op.post.slice(6))}` : `值守 ${lotLabel(op.post)}`;
            return `派工 · ${op.survivorId} → ${target}`;
        }
        case 'unassign':
            return `撤回 · ${op.survivorId}`;
        case 'clock':
            return `推进时段 +${op.advance}${op.reason ? `（${op.reason}）` : ''}`;
        case 'trade':
            return `交易 · ${op.give} → ${op.take}`;
        case 'edict': {
            const meta = SCHEDULE_DISPLAY_META[op.edictId];
            return `作息排班 · ${meta?.title || getEdictDef(op.edictId).name}`;
        }
        case 'raid-respond':
            return op.mode === 'fight-in-person'
                ? `袭击 · 亲自迎战（${op.raidId}）`
                : `袭击 · 防线迎击（${op.raidId}）`;
        case 'incident-resolve':
            return `平息危机 · ${op.incidentId}`;
        case 'expedition-depart':
            return `探险出发 · ${op.destId}`;
        case 'expedition-quick-step':
            return op.action === 'breakout'
                ? `探险强行突围 · ${op.expeditionId || op.expId || ''}`.trim()
                : `探险快速检定 · ${op.expeditionId || op.expId || ''}`.trim();
        case 'expedition-return':
            return `探险归队 · ${op.expId}`;
        case 'chronicle-add':
            return `纪要 · ${op.title}`;
        case 'event-spawn':
            return `营地动态 · ${op.title || '新事件'}`;
        case 'event-resolve':
            return `处置事件 · ${op.eventId}`;
        case 'event-trigger':
            return `事件处理 · ${op.eventId}`;
        case 'event-ignore':
            return `忽略事件 · ${op.eventId}`;
        case 'combat-panel':
            return '战备状态整备';
        case 'floor-note':
            return '营地日志记录';
        case 'recipe-edit':
            return `外观调整 · ${op.survivorId || '成员'}`;
        case 'recruit':
            return `招募同伴 · ${op.survivorId || ''}`.trim();
        case 'establish-camp':
        case 'camp-establish':
            return `建立据点 · ${op.campName || op.name || '避难所'}`;
        case 'start':
            return '据点建档';
        case 'lot-clear':
            return `清障拓地 · ${op.lotId}`;
        case 'upgrade-branch':
            return `专精升级 Lv.3${op.branch || ''} · ${op.lotId}`;
        case 'mod-install':
            return `加装插件 · ${op.modId} → ${op.lotId}`;
        case 'mod-remove':
            return `拆卸插件 · ${op.modId} ← ${op.lotId}`;
        case 'bill-set':
            return op.remove ? `移除工单 · ${op.billId || op.id || ''}` : `工单配置 · ${op.recipeId}`;
        case 'power-toggle':
            return `${op.enabled === false ? '拉闸停电' : '恢复通电'} · ${op.lotId}`;
        case 'clock-speed':
            return op.advanceToMilestone ? '推进至下一关键节点' : `调整时钟流速 · ${op.speed}x`;
        case 'event-blueprint-pick':
            return '领取剧情蓝图';
        case 'custom-blueprint-register':
            return `立项自创蓝图 · ${op.blueprint?.name || op.draft?.name || op.blueprint?.id || '新蓝图'}`;
        case 'custom-blueprint-remove':
            return `移除自创蓝图 · ${op.blueprintId || op.id || ''}`;
        case 'tech-start':
            return `启动科技研发 · ${op.techId || op.id || ''}`;
        case 'zeitgeist-pick':
            return `确立营地思潮 · ${op.routeId || op.zeitgeist || ''}`;
        case 'relic-reverse':
            return `遗物逆向工程 · ${op.relicName || op.relicId || '旧世残骸'}`;
        case 'vehicle-repair':
            return '修复废土越野车';
        case 'vehicle-mod-install':
            return `改装载具 · ${op.modId || op.id || ''}`;
        case 'outpost-establish':
            return `建立外围前哨 · ${op.nodeId || ''}`;
        case 'outpost-convoy':
            return `调整补给线 · ${op.outpostId || op.id || ''}`;
        case 'settlement-trade':
            return `聚落贸易 · ${op.settlementId || ''}`;
        case 'settlement-contract-accept':
            return `承接聚落合同 · ${op.settlementId || op.contract?.settlementId || ''}`;
        case 'settlement-contract-fulfill':
            return `交付聚落合同 · ${op.contractId || op.id || ''}`;
        case 'settlement-diplomacy':
            return `聚落外交 · ${op.settlementId || ''} (${op.action || ''})`;
        case 'council-vote':
            return `营火议事表决 · ${op.choiceId || ''}`;
        case 'megaproject-select':
            return `立项奇迹工程 · ${op.megaprojectId || op.id || ''}`;
        case 'megaproject-contribute':
            return `投入奇迹工程物料 · 阶段 ${(Number(op.stageIndex) || 0) + 1}`;
        case 'megaproject-crisis-resolve':
            return `应对奇迹终局危机 · ${op.crisisId || ''}`;
        case 'endless-toggle':
            return op.enabled === false ? '退出无尽沙盒' : '开启无尽沙盒';
        case 'armory-forge':
            return `打造 · ${getArmoryForgeRecipe(op.gearId || op.recipeId)?.name || '装备'}`;
        case 'armory-repair': return '维修装备';
        case 'armory-dismantle': return '拆解装备';
        default:
            return `${op.op}`;
    }
}

function summarizeEffects(lvDef, resDefs, bDef) {
    const eff = lvDef?.effects || {};
    const tags = [];
    if (eff.capacity?.beds) tags.push(`床位 +${eff.capacity.beds}`);
    if (eff.defense) tags.push(`防御 +${eff.defense}`);
    if (eff.heal) tags.push(`医疗 +${eff.heal}`);
    if (eff.morale) tags.push(`士气 ${eff.morale > 0 ? '+' : ''}${eff.morale}`);
    if (Number.isInteger(eff.unlock?.ring)) tags.push(`解锁 R${eff.unlock.ring}`);
    for (const [resId, amt] of Object.entries(eff.produce || {})) {
        const rName = resolveCampResourceLabel(resId, resDefs);
        tags.push(`日产 ${rName}+${amt}`);
    }
    const slots = resolveBuildingWorkerSlots(bDef, lvDef);
    if (slots) tags.push(`工位 ${slots}`);
    return tags;
}

function renderCostPills(cost, currentResources, resDefs) {
    const entries = Object.entries(cost || {}).filter(([, v]) => Number(v) > 0);
    if (!entries.length) return '<span class="igs-camp-kv-pill">免费</span>';
    return entries.map(([resId, amt]) => {
        const def = resDefs.get(resId);
        const have = Number(currentResources?.[resId]) || 0;
        const lack = have + 1e-9 < Number(amt);
        return `<span class="igs-camp-kv-pill" data-lack="${lack ? '1' : '0'}">${resourceArtImg(def?.icon || resId, 16, 'igs-camp-mini-art')} ${escapeHtml(resolveCampResourceLabel(resId, resDefs))} ${formatNumber(amt)}</span>`;
    }).join('');
}

export function createCampPanel({
    global = globalThis.window || globalThis,
    logicalSource = null,
    draftsStore = null,
    replayCampWithDrafts = null,
    autoAttachCampLauncher = false,
    getAbilityScore = null,
    spriteProvider = null,
    spriteEditor = null,
    survivalBgCache = null,
    survivorNpcChat = null,
    eventDirector = null,
    chatterDirector = null,
    regionDirector = null,
    guideStorage = null,
    guideStampDelayMs = undefined,
    reportStampTiming = null,
    worldClockSync = null,
    segmentRunner = null,
    eventRunner = null,
    onPregenerateImmersiveEvent = null,
    onOpenImmersiveEvent = null,
    onRetryImmersiveEvent = null,
    onForceResolveImmersiveEvent = null,
    onAbandonImmersiveEvent = null,
    eventPregenDelayMs = 1800,
    turnComposer = null,
    readAcuTables = null,
    getRecallIdentity = null,
    getRecentMainTurns = null,
    onRecordMemoryRecall = null,
    delegatedSlotMs = null,
    departureAnimMs = null,
    onOpenReader = null,
    onOpenHeroBag = null,
    onOpenHeroDeck = null,
    getHeroInventory = null,
    onSellKeepsakeToSettlement = null,
    onSubmitStoryTurn = null,
    onSubmitBackgroundExpeditionTurn = null,
    onStartRaidCombat = null,
    onStartLocalCombat = null,
} = {}) {
    let root = null;
    let passives;
    let launcher = null;
    let panelStyle = null;
    let isOpen = false;
    let primaryMode = false;
    let cachedHeroInventory = null;

    function bgImgSrcAttrs(url) {
        const raw = String(url || '').trim();
        if (!raw) return 'src=""';
        const firstSrc = survivalBgCache?.firstFrameSrc?.(raw) || raw;
        const managedAttr = survivalBgCache?.isManagedUrl?.(raw)
            ? ` data-survival-bg-src="${escapeHtml(raw)}"`
            : '';
        return `src="${escapeHtml(firstSrc)}"${managedAttr} fetchpriority="high"`;
    }
    let activeTab = 'build'; // 'build' | 'expedition' | 'survivors'
    let selectedSurvivorId = null;
    const greetingCursors = new Map();
    const pendingChats = new Set();
    let interactState = null;
    let activeEventModalId = null;
    let activeEventAutoPopped = false;
    let pendingOpenEventModalId = null;
    const autoShownEventKeys = new Set(); // Wave 2：按 scope|eventId|dN 记录当日已自动弹出的事件
    const dismissedThreatModalKeys = new Set(); // Wave 2：按 scope|threatId|dN 记录当日已手动关闭的迎战大弹窗
    let manualThreatModalOpen = false;
    let lastQuickCompletedExp = null; // Wave 2：记录刚刚由快速检定推进自动完成归队的探索结果卡片
    let resolvedEventOutcome = null; // { kind, title, badgeLabel, badgeTone, subtitle, imageUrl, imagePosition, outcomeText, detailLines, chips, storyOutcomeOrdinal?, immersiveEventId? }
    let pendingOutcomeModals = [];
    function enqueueOutcomeModal(payload) {
        if (!payload || typeof payload !== 'object') return false;
        const item = { ...payload };
        if (activeEventModalId && activeEventAutoPopped) {
            activeEventModalId = null;
            activeEventAutoPopped = false;
        }
        if (!resolvedEventOutcome && !activeEventModalId) {
            resolvedEventOutcome = item;
        } else {
            pendingOutcomeModals.push(item);
        }
        return true;
    }
    function advanceOutcomeModalQueue() {
        resolvedEventOutcome = null;
        if (!activeEventModalId && pendingOutcomeModals.length > 0) {
            resolvedEventOutcome = pendingOutcomeModals.shift();
        }
    }
    let activeLeadBuildingUseTaskId = null;
    let activeLeadEventLockTaskId = null;
    const activeEventPinTaskIds = new Set();
    let eventPregenTimer = null;
    const pregenBackoff = new Map(); // eventId -> { attempts, retryAfter }
    const inFlightPregenIds = new Set();
    let activeCornerstoneOrderId = null;
    let fullMoonModalOpen = false;
    let fullMoonAutoShown = false;
    let activeHandlingEvent = null; // { id, title, badgeLabel, kind, xPct, yPct, npcId }
    let storyTurnInFlight = false;
    let directorDeployInFlight = false;
    const deployedDirectorDays = new Set();
    let offDirector = null;
    let offChatter = null;
    let rtHeartbeatCount = 0;
    let selectedExpSquad = ['lead'];
    let selectedDeputyId = null;
    let selectedDestinationId = null;
    const pendingDepartIds = new Set();
    const ledExpUi = new Map(); // expId -> { rallying, generating, needsCommand, lastReadTurnId, lastError }
    const delegatedTimers = new Map(); // expId -> { startedAt, durationMs, pct, tickTimer, doneTimer, settling }
    let prevActiveExpIds = new Set();
    let seenAutoResolvedEvents = null;
    let seenExpiredEvents = null;
    const shownUnhandledOutcomeEventIds = new Set();
    let activeDrawer = null;
    let mapPanRatio = 0.5; // null | 'lot' | 'orders' | 'arsenal' | 'threat' | 'zones' | 'quests' | 'homestead'
    let storyArchiveOpen = false;
    let activeDailyReportState = null; // { reports: [...], index: number }
    let activeDeathFarewell = null; // { day, campName, deaths: [{ survivorId, name, reason }] }
    let activeZoneId = 'kiln_yard';
    let selectedHomesteadItem = null; // { kind: 'bed'|'pen', id }
    let activeClueNotice = null; // { title, markerLabel, discoveryText, nextHint, unlockedExpedition }
    let activeRegionDiscoveryModal = null; // { region, source, fallback }
    let activeExpRingFilter = 'all'; // 'all' | 1 | 2 | 3
    let discoverRegionBusy = false;
    let lazyRegionDirector = null;
    const activeStampTimers = new Set();
    let onboardingGuide = null;
    const lastRecruitCheckBySurvivorId = new Map();
    function getRegionDirectorInstance() {
        if (regionDirector && typeof regionDirector.generateRegionCandidate === 'function') {
            return regionDirector;
        }
        if (!lazyRegionDirector) {
            lazyRegionDirector = createRegionDirector({ storage: getSafeLocalStorage() });
        }
        return lazyRegionDirector;
    }
    function clearActiveStampTimers() {
        const clr = typeof global?.clearTimeout === 'function' ? global.clearTimeout.bind(global) : clearTimeout;
        for (const tid of Array.from(activeStampTimers)) {
            try { clr(tid); } catch { /* ignore */ }
        }
        activeStampTimers.clear();
    }
    function triggerPanelReportStampClose(btnEl, onAfterStamp, { noShake = false } = {}) {
        const modalEl = btnEl?.closest?.('.igs-report-frosted, .igs-camp-outcome-modal, .igs-daily-report-modal, .igs-death-modal, .igs-camp-fullmoon-modal, .igs-clue-modal-card') || null;
        const closeDelayMs = Number.isFinite(Number(reportStampTiming?.closeDelayMs))
            ? Number(reportStampTiming.closeDelayMs)
            : 240;
        const finishDelayMs = Number.isFinite(Number(reportStampTiming?.finishDelayMs))
            ? Number(reportStampTiming.finishDelayMs)
            : 400;
        return triggerReportStampClose(btnEl, modalEl, () => {
            if (destroyed) return;
            onAfterStamp();
        }, {
            noShake,
            closeDelayMs,
            finishDelayMs,
            timerRegistry: activeStampTimers,
            globalObj: global,
        });
    }
    function ensureOnboardingGuide() {
        if (destroyed || !root) return null;
        if (!onboardingGuide) {
            onboardingGuide = createCampOnboardingGuide({
                rootEl: root,
                storage: guideStorage || getSafeLocalStorage(),
                stampDelayMs: guideStampDelayMs,
                getGuideContext: () => {
                    const survMap = lastView?.preview?.survivors?.byId || {};
                    const all = Object.values(survMap).filter(Boolean);
                    const companions = all
                        .filter((s) => s.id !== 'lead' && s.status !== 'dead' && s.status !== 'hostile')
                        .map((s) => ({
                            id: s.id,
                            name: s.name || s.id,
                            title: s.roleTitle || '营地同伴',
                            portraitUrl: portraitUrls.get(s.id) || '',
                            isProtagonist: false,
                        }));
                    const lead = survMap.lead || null;
                    const protagonist = lead ? {
                        id: 'lead',
                        name: lead.name || '营长',
                        title: lead.roleTitle || '营地领袖',
                        portraitUrl: portraitUrls.get('lead') || '',
                        isProtagonist: true,
                    } : null;
                    return { companions, protagonist };
                },
                onSwitchTab: (tab) => {
                    const mapped = tab === 'camp' ? 'build' : (tab === 'members' ? 'survivors' : tab);
                    if (mapped && mapped !== activeTab) {
                        activeTab = mapped;
                        if (isOpen) renderCurrentView();
                    }
                },
                onComplete: ({ rewardGift } = {}) => {
                    const gift = rewardGift && typeof rewardGift === 'object' ? rewardGift : { food: 2, water: 2 };
                    void enqueueDraftOp(
                        { v: 1, op: 'onboarding-gift', resources: { food: Number(gift.food) || 2, water: Number(gift.water) || 2 } },
                        `已领取启程行囊：口粮 +${Number(gift.food) || 2}、净水 +${Number(gift.water) || 2}！`,
                    );
                },
                onDismiss: () => {},
            });
        }
        return onboardingGuide;
    }
    function hasBlockingModalForGuide(view) {
        return Boolean(
            activeEventModalId
            || resolvedEventOutcome
            || activeDailyReportState
            || activeDeathFarewell
            || fullMoonModalOpen
            || activeCornerstoneOrderId
            || activeClueNotice
            || activeRegionDiscoveryModal
            || manualThreatModalOpen
            || storyArchiveOpen
            || interactState
            || view?.preview?.camp?.gameOver,
        );
    }
    function maybeAutoStartOnboardingGuide(view) {
        if (!isOpen || destroyed || !view?.ok || !root) return false;
        if (view.preview?.camp?.established === false) return false;
        if (view.preview?.flags?.onboardingGiftClaimed === true) return false;
        if (hasBlockingModalForGuide(view)) return false;
        const guide = ensureOnboardingGuide();
        if (!guide || guide.isActive()) return false;
        const scopeKey = resolveRtScopeKey(view);
        if (!guide.shouldAutoStart(scopeKey)) return false;
        return guide.start({ scopeKey });
    }
    function getSafeLocalStorage() {
        try {
            return global?.localStorage || null;
        } catch {
            return null;
        }
    }
    const clockSync = worldClockSync || createWorldClockSync({
        fetchImpl: global && typeof global.fetch === 'function' ? global.fetch.bind(global) : null,
        storage: getSafeLocalStorage(),
    });
    let rtHeartbeatTimer = null;
    let rtSyncBusy = false;
    let latestRtAdvance = null;
    let offlineCatchupBanner = '';
    let threatPlanRequestedKey = '';
    let offSegmentRunner = null;
    let offEventRunner = null;
    // 视图属于本次营地会话，不继承旧缓存中的建设模式。
    let mapViewMode = 'oil';
    let commandDesk = null;
    const perceptionKeys = new Set();

    function exitCommandDesk() {
        if (!commandDesk) return;
        mapViewMode = commandDesk.returnMode;
        commandDesk = null;
        renderCurrentView();
    }

    async function recordPerception(result, whisper) {
        if (!result.dedupeKey || perceptionKeys.has(result.dedupeKey)) return;
        perceptionKeys.add(result.dedupeKey);
        if (!result.detected) return;
        const active = lastView?.preview?.threat?.active;
        if (active?.status !== 'approaching' || active.id !== result.clueOp.threatId) return;
        const res = await enqueueDraftOp(result.clueOp, whisper, { silentError: true });
        if (!res.ok) perceptionKeys.delete(result.dedupeKey);
    }
    let mapHeatmapLayer = 'none'; // 'none' | 'power' | 'thermal' | 'adjacency'
    let depotTab = null;
    let depotSelection = { gear: null, stock: null };
    let blueprintProposalKind = 'custom_building';
    let blueprintProposalText = '';
    let blueprintDraftState = null; // { loading, blueprint, balanceReport, source, fallbackReason, warnings, error }
    let billDraftRecipeId = 'cook_ration';
    let billDraftMode = 'keep_stock';
    let billDraftTarget = 10;
    let dismissedStoryHintText = '';
    let activeTechTrack = 'engineering';
    let activeStrategySubTab = 'outposts'; // 'outposts' | 'diplomacy' | 'megaproject'
    let activeDiplomacySettlementId = 'rust_caravan';
    let portraitUrls = new Map();
    const roaming = createCampRoamingController({ tickMs: 240 });
    const camp3d = createCamp3dController({ global });
    let destroyed = false;
    let selectedLotId = null;
    let highlightedBuildId = null; // T24：补救建议跳转至空地时预选高亮的目标建筑 ID
    let threatAdvanceArmedKey = ''; // T22：压境态顶栏推进二次确认键
    let threatAdvanceArmedTimer = null;
    let pendingRaidConfirmKey = ''; // R4：未处置活跃袭击跨日防呆二次确认键（8秒窗口）
    let pendingRaidConfirmTimer = null;
    function disarmThreatAdvance() {
        threatAdvanceArmedKey = '';
        if (threatAdvanceArmedTimer !== null) {
            clearTimeout(threatAdvanceArmedTimer);
            threatAdvanceArmedTimer = null;
        }
    }
    function disarmPendingRaidConfirm() {
        pendingRaidConfirmKey = '';
        if (pendingRaidConfirmTimer !== null) {
            clearTimeout(pendingRaidConfirmTimer);
            pendingRaidConfirmTimer = null;
        }
    }
    function pickQuickBuilderCandidate(preview, config, targetLotId) {
        const camp = preview?.camp;
        const survById = preview?.survivors?.byId || {};
        if (!camp) return null;
        const activeExpIds = new Set();
        for (const exp of Object.values(preview?.expeditions?.byId || {})) {
            if (exp && exp.status === 'active') {
                for (const sid of exp.squad || []) activeExpIds.add(sid);
                if (exp.mode === 'led') activeExpIds.add('lead');
            }
        }
        const assignments = camp.assignments || {};
        const livingMembers = Object.values(survById).filter((s) => s && s.status === 'member');
        const hasWoundedMembers = livingMembers.some((s) => (Number(s.injury) || 0) >= 45);
        const healthyMembers = livingMembers.filter((s) => {
            if (activeExpIds.has(s.id)) return false;
            if ((Number(s.injury) || 0) >= 70) return false;
            const vt = getSurvivorVitalTier(s);
            return vt.stamina >= 30 && vt.energy >= 30;
        });
        const strScore = (s) => Number(s?.abilities?.str ?? 10) || 10;

        // 1) 优先指派空闲健康成员
        const idleCandidates = healthyMembers
            .filter((s) => !assignments[s.id])
            .sort((a, b) => strScore(b) - strScore(a));
        if (idleCandidates.length > 0) {
            return { survivor: idleCandidates[0], fromPost: null, fromLabel: '' };
        }

        // 2) 无空闲时，从库存最宽裕/非断供的普通产线抽调 1 名健康成员
        const bDefsMap = getBuildingDefsMap(config || {}, preview?.customRegistry || null);
        const memberCount = Math.max(1, livingMembers.length);
        const resources = camp.resources || {};
        const workersPerPost = new Map();
        for (const [sid, post] of Object.entries(assignments)) {
            if (!post) continue;
            if (!workersPerPost.has(post)) workersPerPost.set(post, []);
            workersPerPost.get(post).push(sid);
        }

        const reassignCandidates = [];
        for (const s of healthyMembers) {
            const post = String(assignments[s.id] || '');
            if (!post || post.startsWith('build:') || post === `build:${targetLotId}`) continue;
            const lot = camp.lots?.[post];
            if (!lot?.building) continue;
            const bDef = bDefsMap.get(lot.building.buildingId);
            const category = String(bDef?.category || '');
            // 有重伤员时不从急救站抽人
            if (hasWoundedMembers && (category === 'medical' || lot.building.buildingId === 'medical' || lot.building.buildingId === 'clinic')) {
                continue;
            }
            const lvIdx = Math.max(0, (Number(lot.building.level) || 1) - 1);
            const lvDef = bDef?.levels?.[lvIdx] || bDef?.levels?.[0] || {};
            const produceMap = lvDef?.effects?.produce || {};
            const producedKeys = Object.keys(produceMap).filter((k) => (Number(produceMap[k]) || 0) > 0);
            const coworkersCount = (workersPerPost.get(post) || []).length;

            // 防止从已经断供/告急的口粮或净水产线抽走最后一名工人
            let blockedByShortage = false;
            let minSurplusDays = 12;
            for (const resId of producedKeys) {
                const stock = Math.max(0, Number(resources[resId]) || 0);
                if (resId === 'food' || resId === 'water') {
                    const daysCover = stock / Math.max(1, memberCount * 2);
                    if (daysCover < 2 && coworkersCount <= 1) {
                        blockedByShortage = true;
                        break;
                    }
                    minSurplusDays = Math.min(minSurplusDays, daysCover);
                } else {
                    minSurplusDays = Math.min(minSurplusDays, stock / 6);
                }
            }
            if (blockedByShortage) continue;

            const multiWorkerBonus = coworkersCount > 1 ? 20 : 0;
            const nonEssentialBonus = producedKeys.some((k) => k === 'food' || k === 'water') ? 0 : 6;
            const score = multiWorkerBonus + nonEssentialBonus + minSurplusDays * 3 + strScore(s) * 0.25;
            const lotLabel = bDef?.name || lot.label || post;
            reassignCandidates.push({ survivor: s, fromPost: post, fromLabel: lotLabel, score });
        }

        if (reassignCandidates.length > 0) {
            reassignCandidates.sort((a, b) => b.score - a.score);
            return reassignCandidates[0];
        }
        return null;
    }
    const assignSelectionByPost = new Map(); // R18：按岗位记住派工下拉里的选择，重绘后恢复
    let supplyRemedyResId = null; // R21：当前展开补救建议的告急资源
    let lastView = null;
    let stickyReplayOptions = {};
    let toastTimer = null;
    let activeToast = null; // { message, tone } — 跨 renderCurrentView 重绘保留当前提示，避免 refresh/render 瞬间抹掉 toast
    let offSource = null;
    let offDrafts = null;
    let refreshSeq = 0;
    let draftWrites = 0;
    let draftChanged = false;

    function isLeadAway(preview) {
        const outIds = collectActiveExpeditionMemberIds(preview?.expeditions);
        return outIds.has('lead');
    }

    function getLeadName(preview) {
        return preview?.survivors?.byId?.lead?.name || '营长';
    }

    async function openQuickInteractModal(clickedId, locLabel = '营地', initialTopic = '', { pendingBondMilestone = 0 } = {}) {
        const preview = lastView?.preview;
        const byId = preview?.survivors?.byId || {};
        if (!clickedId || !byId[clickedId]) return false;
        const target = byId[clickedId];
        const away = activeSquadIds(preview);
        const nearbyEntries = clickedId === 'lead' || away.has(clickedId) ? []
            : roaming.getNearbySurvivors(clickedId, 34)
                .filter(({ id }) => id !== 'lead' && !away.has(id) && ['member', 'wild'].includes(byId[id]?.status))
                .slice(0, 3);
        // 每次打开只取一次，草稿回放、回信和后台重绘都不能换掉开场白。
        const greetingCursor = greetingCursors.get(clickedId) || 0;
        const greeting = buildQuickGreeting({
            target, camp: preview.camp, locationLabel: locLabel,
            assignedPost: preview.camp?.assignments?.[clickedId] || '',
            companions: nearbyEntries.slice(0, 1).map(({ id }) => byId[id]),
            chatterPool: chatterDirector?.getActivePool?.(preview, lastView.config),
            greetingCursor, seed: greetingCursor,
        });
        greetingCursors.set(clickedId, greetingCursor + 1);
        if (clickedId !== 'lead') {
            survivorNpcChat?.markRead?.(clickedId);
            if (!interactionLocked(preview, target)) roaming.pauseActor(clickedId, 30);
        }
        interactState = {
            targetId: clickedId, nearbyEntries, greeting, locationLabel: locLabel,
            customTopic: String(initialTopic || ''), pendingBondMilestone,
        };
        if (!portraitUrls.has(clickedId)) {
            if (isOpen) renderCurrentView();
            if (!await resolveSurvivorPortraits(preview)) return true;
        }
        if (!destroyed && isOpen) renderCurrentView();
        return true;
    }

    function caseAbility(preview) {
        const lead = preview.survivors?.byId?.lead;
        return (id, stat) => {
            const value = Number(lead?.abilities?.[stat] ?? lead?.attributes?.[stat] ?? lead?.stats?.[stat]
                ?? preview.startConfig?.protagonist?.abilities?.[stat] ?? getAbilityScore?.(id, stat));
            return value >= 1 && value <= 30 ? value : 12;
        };
    }

    // 地块坐标与漫步层共用；只在实景移动时取现场快照，时段去重交给规则层。
    let mapLots = new Map();
    let lastLeadPosition = null;
    function noticeNearbyLot(arrivedLotId = null) {
        const preview = lastView?.preview;
        if (!isOpen || destroyed || !preview?.camp || activeTab !== 'build' || mapViewMode !== 'oil'
            || isProtagonistAway(preview) || pendingDepartIds.has('lead')) return;
        const pos = roaming.getActorPosition('lead');
        if (!pos || pos.source !== 'roamer') return;
        if (!arrivedLotId && pos.x === lastLeadPosition?.x && pos.y === lastLeadPosition?.y) return;
        lastLeadPosition = pos;
        if (preview.threat?.active?.status === 'approaching' && !getProtagonistBusyLock(preview)) {
            const discovery = evaluateSilentThreatPerception(preview, {
                mode: 'patrol', zoneId: activeZoneId, xPct: pos.x, yPct: pos.y,
                sessionId: lastView.scope?.sessionId, abilityScore: caseAbility(preview),
            });
            if (discovery.dedupeKey) void recordPerception(discovery, discovery.whisper);
        }
        for (const [lotId, { xPct, yPct }] of mapLots) {
            if (arrivedLotId && arrivedLotId !== lotId) continue;
            if (!arrivedLotId && Math.hypot(pos.x - xPct, pos.y - yPct) > 9) continue;
            const lot = preview.camp.lots?.[lotId];
            if (!lot || lot.unlocked === false || lot.needsClear) continue;
            const buildingId = lot.building?.buildingId;
            const result = tryProximityCaseDiscovery(preview, lastView.config, {
                lotId, buildingId, abilityScore: caseAbility(preview), slotKey: preview.clock?.slotIndex ?? preview.clock?.slot ?? 0,
            });
            if (result.discovered !== true || !result.op) continue;
            const place = lot.building?.name || getBuildingDefsMap(lastView.config, preview.customRegistry).get(buildingId)?.name || lot.label || '这里';
            void enqueueDraftOp(result.op, `路过${publicDialogue(place)}时，你注意到${publicDialogue(result.revealText)}`, { silentError: true })
                .catch(() => showToast('线索暂未记下', 'info'));
            break;
        }
    }

    function interactionLocked(state, member) {
        return !member || (!['member', 'wild'].includes(member.status) && member.id !== 'lead')
            || isProtagonistAway(state) || activeSquadIds(state).has(member.id)
            || Boolean(getProtagonistBusyLock(state)) || pendingChats.has(member.id);
    }

    function resolveEventMapCoords(ev, camp) {
        let ex = Number(ev?.xPct) || 50;
        let ey = Number(ev?.yPct) || 46;
        if (ev?.anchorType === 'npc' && ev.npcId) {
            const pos = roaming.getActorPosition(ev.npcId);
            if (pos) {
                ex = pos.x;
                ey = Math.max(16, pos.y - 4);
            }
        } else if (ev?.anchorType === 'lot' && ev.anchorId && camp?.lots) {
            const iso = computeIsoLayout(camp.lots);
            const hit = iso.placed.find((p) => p.lot.id === ev.anchorId);
            if (hit) {
                ex = hit.xPct;
                ey = Math.max(16, hit.yPct - 4);
            }
        }
        return { x: ex, y: ey };
    }

    function resolveLotMapCoords(lotId, camp) {
        if (!lotId || !camp?.lots) return null;
        const iso = computeIsoLayout(camp.lots);
        const hit = iso.placed.find((p) => p.lot.id === lotId);
        return hit ? { x: hit.xPct, y: hit.yPct } : null;
    }

    function readSafeAcuTables() {
        try {
            return readAcuTables?.(lastView?.snapshot) ?? null;
        } catch {
            return null;
        }
    }

    function triggerSilentEventPrefetch(view, { force = false } = {}) {
        if (!eventDirector || typeof eventDirector.maybePrefetch !== 'function') return;
        if (destroyed || storyTurnInFlight) return;
        const preview = view?.preview;
        if (!preview?.camp || preview.camp.established === false) return;
        void eventDirector.maybePrefetch({
            state: preview,
            config: view?.config || null,
            acuTableData: readSafeAcuTables(),
            force,
        }).catch(() => {});
    }

    async function maybeDeployPreparedEvent(view) {
        if (!eventDirector || typeof eventDirector.consumeReadyEvent !== 'function') return false;
        if (destroyed || directorDeployInFlight || activeEventModalId || resolvedEventOutcome || !eventDirector.isEnabled?.()) return false;
        const preview = view?.preview;
        if (!preview?.camp || preview.camp.established === false) return false;
        const curDay = Number(preview.clock?.day) || 1;
        if (curDay < 2) return false;
        const scopeKey = view?.scope ? `${view.scope.sessionId}|${view.scope.branchId}` : 'default';
        const dayKey = `${scopeKey}|d${curDay}`;
        if (deployedDirectorDays.has(dayKey)) return false;

        const allEvs = Object.values(preview.events?.byId || {});
        // 当日已有 AI 事件（含已处理）或已有超过 1 个活跃 AI 事件时不再重复投放
        if (allEvs.some((e) => e && e.aiGenerated && Number(e.day) === curDay)) {
            deployedDirectorDays.add(dayKey);
            return false;
        }
        const activeAi = listActiveSpecialEvents(preview).filter((e) => e.aiGenerated);
        if (activeAi.length >= 1) return false;

        const readyEv = eventDirector.consumeReadyEvent(
            preview,
            (ev) => Boolean(ev?.id && isEventOpeningReady(ev.id)),
        );
        if (!readyEv) return false;

        const spawnOp = buildEventSpawnOp(readyEv, curDay);
        if (!spawnOp) return false;

        directorDeployInFlight = true;
        deployedDirectorDays.add(dayKey);
        try {
            const res = await enqueueDraftOp(spawnOp, '');
            if (!res?.ok) {
                deployedDirectorDays.delete(dayKey);
                return false;
            }
            return true;
        } finally {
            directorDeployInFlight = false;
        }
    }

    function clearDelegatedTimer(expId) {
        const entry = delegatedTimers.get(expId);
        if (!entry) return;
        if (entry.tickTimer != null) clearInterval(entry.tickTimer);
        if (entry.doneTimer != null) clearTimeout(entry.doneTimer);
        delegatedTimers.delete(expId);
    }

    function ensureDelegatedAutoReturnTimer(exp, preview) {
        if (!exp || exp.status !== 'active' || exp.mode !== 'delegated') return;
        if (delegatedTimers.has(exp.expId)) return;
        const slots = Math.max(1, Number(exp.travelSlots) || 1);
        const slotMs = Number.isFinite(Number(delegatedSlotMs)) && Number(delegatedSlotMs) > 0
            ? Number(delegatedSlotMs)
            : Math.round(clockSync.getDayMs() / 4);
        const durationMs = Math.max(40, slots * Math.max(20, slotMs));
        const startedAt = Date.now();
        const entry = {
            startedAt,
            durationMs,
            pct: 0,
            settling: false,
            tickTimer: null,
            doneTimer: null,
        };
        const tickInterval = Math.min(800, Math.max(25, Math.floor(durationMs / 10)));
        entry.tickTimer = setInterval(() => {
            if (destroyed || !delegatedTimers.has(exp.expId)) return;
            const elapsed = Date.now() - entry.startedAt;
            entry.pct = Math.min(99, Math.round((elapsed / entry.durationMs) * 100));
            const bar = root?.querySelector(`.igs-iso-exp-pill[data-exp-id="${exp.expId}"] .igs-iso-exp-mini-bar > span`);
            if (bar) bar.style.width = `${entry.pct}%`;
        }, tickInterval);
        entry.tickTimer?.unref?.();

        entry.doneTimer = setTimeout(async () => {
            if (destroyed || entry.settling) return;
            entry.settling = true;
            clearDelegatedTimer(exp.expId);
            const currentExp = lastView?.preview?.expeditions?.byId?.[exp.expId];
            if (!currentExp || currentExp.status !== 'active') return;
            const res = await enqueueDraftOp(
                { v: 1, op: 'expedition-return', expId: exp.expId, outcome: 'auto' },
                '',
            );
            if (res.ok) {
                const lootText = formatLootText(lastView?.preview?.expeditions?.byId?.[exp.expId]?.collectedLoot);
                showToast(`外派小队从「${currentExp.destName}」自动归队，${lootText ? `带回：${lootText}` : '未带回物资'}`, 'info');
            }
            if (res.ok && lastView?.preview) {
                roaming.playReturnSequence({
                    memberIds: currentExp.squad || [],
                    survivorsById: lastView.preview.survivors?.byId || {},
                    destName: currentExp.destName || '废土',
                    returnMs: departureAnimMs?.returnMs ?? 1900,
                });
            }
        }, durationMs);
        entry.doneTimer?.unref?.();
        delegatedTimers.set(exp.expId, entry);
    }

    function syncExpeditionTrackers(view) {
        if (!view?.preview) return;
        const preview = view.preview;
        const exps = Object.values(preview.expeditions?.byId || {});
        const nowActiveIds = new Set();
        const headTurnId = view.snapshot?.headTurnId || null;
        const isZeroBusy = view.snapshot?.status === 'busy' || view.snapshot?.status === 'preparing' || Boolean(turnComposer?.isSubmitting?.());

        for (const exp of exps) {
            if (exp.status === 'active') {
                nowActiveIds.add(exp.expId);
                if (exp.mode === 'delegated') {
                    ensureDelegatedAutoReturnTimer(exp, preview);
                } else if (exp.mode === 'led') {
                    const prev = ledExpUi.get(exp.expId) || {
                        rallying: false,
                        generating: false,
                        needsCommand: false,
                        lastReadTurnId: null,
                        lastError: '',
                    };
                    // 若酒馆已生成完毕（非 busy）且最新血统推进到新的回合，点亮「小队需要指挥」
                    const hasNewStory = Boolean(
                        headTurnId
                        && headTurnId !== prev.lastReadTurnId
                        && (exp.storyTurns >= 1 || prev.generating),
                    );
                    if (!isZeroBusy && hasNewStory) {
                        prev.generating = false;
                        prev.needsCommand = true;
                    }
                    ledExpUi.set(exp.expId, prev);
                }
            } else {
                clearDelegatedTimer(exp.expId);
                if (prevActiveExpIds.has(exp.expId)) {
                    // 刚返营完成：播放小人归队动画！
                    ledExpUi.delete(exp.expId);
                    roaming.playReturnSequence({
                        memberIds: exp.squad || [],
                        survivorsById: preview.survivors?.byId || {},
                        destName: exp.destName || '废土',
                        returnMs: departureAnimMs?.returnMs ?? 1900,
                    });
                    if (exp.mode === 'led') {
                        const lootText = formatLootText(exp.collectedLoot);
                        showToast(`小队从「${exp.destName}」返营，${lootText ? `本次共带回：${lootText}` : '未带回物资'}`, 'info');
                    }
                }
            }
        }
        prevActiveExpIds = nowActiveIds;

        // 检测新增的「同伴自主处置突发事件」：播放动画并强制弹出结果弹窗（绝不静默消失）
        const autoEvents = Object.values(preview.events?.byId || {}).filter((ev) => ev && ev.status === 'auto-resolved' && ev.autoResolution);
        if (seenAutoResolvedEvents === null) {
            seenAutoResolvedEvents = new Set(autoEvents.map((ev) => ev.id));
        } else {
            for (const ev of autoEvents) {
                if (seenAutoResolvedEvents.has(ev.id)) continue;
                seenAutoResolvedEvents.add(ev.id);
                const ar = ev.autoResolution;
                const spec = getEventBehaviorSpec(ev);
                roaming.playAutonomousEventAction({
                    actorId: ar.actorId,
                    helperId: ar.helperId || null,
                    survivorsById: preview.survivors?.byId || {},
                    targetX: ev.xPct || 50,
                    targetY: ev.yPct || 48,
                    bubble: spec?.bubbleCallout || `我来处理${ev.badgeLabel || ''}！`,
                    outcomeBubble: `${ar.outcomeLabel}！`,
                });
                enqueueUnhandledEventOutcomeModalOnce(ev, { reason: 'auto-resolved' });
            }
        }

        // 检测新增的「逾期未处理突发事件」：无论 NPC 自行接手还是恶化，一律弹出结果弹窗，绝不静默消失
        const expiredEvents = Object.values(preview.events?.byId || {}).filter((ev) => ev && ev.status === 'expired');
        if (seenExpiredEvents === null) {
            seenExpiredEvents = new Set(expiredEvents.map((ev) => ev.id));
        } else {
            for (const ev of expiredEvents) {
                if (seenExpiredEvents.has(ev.id)) continue;
                seenExpiredEvents.add(ev.id);
                enqueueUnhandledEventOutcomeModalOnce(ev, { reason: 'expired' });
            }
        }
    }

    function buildUnhandledEventOutcomeModal(ev, { reason = 'ignored', evBefore = null } = {}) {
        const ref = ev || evBefore || {};
        const title = ref.title || ref.badgeLabel || '营地事件';
        if (ev?.status === 'auto-resolved' && ev.autoResolution) {
            const ar = ev.autoResolution;
            const rawEffects = Array.isArray(ar.effects) ? ar.effects : [];
            const chips = rawEffects
                .map((txt) => String(txt || '').trim())
                .filter(Boolean)
                .map((label) => ({
                    label,
                    tone: /-[0-9]|伤|损|降|失|耗/.test(label)
                        ? 'bad'
                        : (/\+[0-9]|稳|增|获|回升/.test(label) ? 'good' : 'accent'),
                }));
            if (!chips.length) {
                chips.push({ label: ar.outcomeLabel || '同伴自主处置', tone: ar.tier === 'mishap' ? 'bad' : 'good' });
            }
            const actorName = ar.actorName || '营地同伴';
            const traitStr = Array.isArray(ar.actorTraits) && ar.actorTraits.length ? `（${ar.actorTraits.join('·')}）` : '';
            const outcomeText = String(ar.narrative || ar.summary || '').trim()
                || `${actorName}${traitStr}主动接手处理了「${title}」，最终结果：${ar.outcomeLabel || '已收尾'}。`;
            const art = getOutcomeIllustrationSpec({
                kind: ref.kind === 'urgent' ? 'event' : 'visit',
                title: `${title} ${outcomeText}`,
            });
            return {
                kind: ref.kind || 'event',
                eventId: ref.id || '',
                title,
                badgeLabel: `同伴自主处置 · ${ar.outcomeLabel || '已接手'}`,
                badgeTone: ar.tier === 'mishap' ? 'bad' : 'good',
                subtitle: `${actorName}${traitStr}主动出手处理`,
                imageUrl: ref.imageUrl || art.url,
                imagePosition: ref.imagePosition || art.focalPos,
                outcomeText,
                detailLines: [],
                chips,
            };
        }
        const pen = ev?.onIgnore || evBefore?.onIgnore || {};
        const chips = buildResourceAndMoraleChips({
            resourceDeltas: pen.resources || null,
            moraleDelta: pen.morale || 0,
        });
        if (Number.isFinite(Number(pen.favorDelta)) && Number(pen.favorDelta) !== 0) {
            const fv = Math.round(Number(pen.favorDelta));
            chips.push({
                label: `${ref.npcName || '同伴'}好感 ${fv > 0 ? `+${fv}` : fv}`,
                tone: fv > 0 ? 'good' : 'bad',
            });
        }
        const isVisit = ref.kind === 'npc_visit';
        const hasNegative = chips.some((c) => c.tone === 'bad');
        const outcomeText = String(pen.note || '').trim()
            || (isVisit
                ? `${ref.npcName || '同伴'}见你事务缠身，点点头先回岗位，改日再聊。`
                : `因无人及时处置「${title}」，据点局势随之生变。`);
        if (!chips.length) {
            chips.push({ label: isVisit ? '无损耗 · 改日再叙' : '事态自行演化', tone: hasNegative ? 'bad' : 'accent' });
        }
        const art = getOutcomeIllustrationSpec({
            kind: ref.kind === 'urgent' ? 'event' : 'visit',
            title: `${title} ${outcomeText}`,
        });
        const badgeLabel = isVisit
            ? '改日再聊'
            : (reason === 'expired'
                ? (hasNegative ? '逾期未处 · 局势恶化' : '逾期散去')
                : (hasNegative ? '无人处置 · 局势恶化' : '暂缓搁置'));
        return {
            kind: ref.kind || 'event',
            eventId: ref.id || '',
            title,
            badgeLabel,
            badgeTone: hasNegative ? 'bad' : 'accent',
            subtitle: reason === 'expired' ? '超过处置时限 · 自动结算' : (isVisit ? '暂未应约 · 改日再叙' : '未派人处理 · 后果结算'),
            imageUrl: ref.imageUrl || art.url,
            imagePosition: ref.imagePosition || art.focalPos,
            outcomeText,
            detailLines: [],
            chips,
        };
    }

    function enqueueUnhandledEventOutcomeModalOnce(ev, { reason = 'ignored', evBefore = null } = {}) {
        const id = String(ev?.id || evBefore?.id || '').trim();
        if (id && shownUnhandledOutcomeEventIds.has(id)) return false;
        if (id) shownUnhandledOutcomeEventIds.add(id);
        return enqueueOutcomeModal(buildUnhandledEventOutcomeModal(ev, { reason, evBefore }));
    }

    function markExpeditionCommandSubmitted(expId) {
        const id = String(expId || '').trim();
        if (!id) return;
        const cur = ledExpUi.get(id) || { rallying: false, generating: true, needsCommand: false, lastReadTurnId: null, lastError: '' };
        cur.generating = true;
        cur.needsCommand = false;
        cur.lastReadTurnId = lastView?.snapshot?.headTurnId || cur.lastReadTurnId;
        ledExpUi.set(id, cur);
        if (isOpen) renderCurrentView();
    }

    function markExpeditionTurnReady(expId, headTurnId = null) {
        const id = String(expId || '').trim();
        if (!id) return;
        const cur = ledExpUi.get(id) || { rallying: false, generating: false, needsCommand: true, lastReadTurnId: null, lastError: '' };
        cur.generating = false;
        cur.rallying = false;
        const exp = lastView?.preview?.expeditions?.byId?.[id];
        if (!exp || exp.status === 'active') {
            cur.needsCommand = true;
            if (headTurnId && cur.lastReadTurnId === headTurnId) cur.lastReadTurnId = null;
            ledExpUi.set(id, cur);
        } else {
            ledExpUi.delete(id);
        }
        if (isOpen) renderCurrentView();
    }

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function ensureStyle(d) {
        if (!d || !d.head || d.getElementById(CAMP_PANEL_STYLE_ID)) return;
        const style = d.createElement('style');
        style.id = CAMP_PANEL_STYLE_ID;
        style.textContent = `${CAMP_PANEL_CSS}\n${CAMP_PANEL_M3M4_CSS}\n${EXPEDITION_PLAN_CSS}`;
        panelStyle = d.head.appendChild(style);
    }

    function showToast(message, tone = 'info') {
        activeToast = { message: String(message || ''), tone: String(tone || 'info') };
        const el = root ? root.querySelector('[data-camp-toast]') : null;
        if (el) {
            el.textContent = activeToast.message;
            el.setAttribute('data-tone', activeToast.tone);
            el.setAttribute('data-show', '1');
        }
        if (toastTimer != null) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastTimer = null;
            activeToast = null;
            const liveEl = root ? root.querySelector('[data-camp-toast]') : null;
            if (liveEl) liveEl.setAttribute('data-show', '0');
        }, 2400);
        toastTimer?.unref?.();
    }

    function isEditableKeyTarget(target) {
        if (!target || typeof target !== 'object') return false;
        const tag = String(target.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (target.isContentEditable) return true;
        if (typeof target.closest === 'function' && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
            return true;
        }
        return false;
    }

    function handleWindowKeydownCapture(event) {
        if (destroyed || !isOpen || !root || root.getAttribute('data-open') !== '1') return;
        const key = String(event?.key || '');
        if (key === 'Escape' && commandDesk && !depotTab && !interactState && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            if (commandDesk.zoneKey) {
                commandDesk.zoneKey = null;
                renderCurrentView();
            } else exitCommandDesk();
            return;
        }
        if (interactState && !event.isComposing) {
            if (key === 'Escape') {
                if (root.querySelector('[data-camp-interact-modal] [data-passive-open]')) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                interactState = null;
                renderCurrentView();
                return;
            }
            if (key === 'Enter' && event.target?.matches?.('[data-camp-interact-topic]')) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (!event.repeat) root.querySelector('[data-camp-action="send-npc-chat"]')?.click();
                return;
            }
        }
        if (depotTab && key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeDepot();
            return;
        }
        if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
        if (depotTab) {
            if (event.target.closest?.('[data-depot-tab]')) {
                event.preventDefault();
                root.querySelector('[data-depot-tab][aria-selected="false"]').click();
            }
            return;
        }
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        const activeEl = doc()?.activeElement || null;
        if (isEditableKeyTarget(event.target) || isEditableKeyTarget(activeEl)) return;
        event.preventDefault();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        event.stopPropagation();
    }

    let windowKeydownBound = false;

    function ensureMounted() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        ensureStyle(d);
        if (!root) {
            root = d.createElement('div');
            root.id = CAMP_PANEL_ROOT_ID;
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-label', '营地建设面板');
            root.setAttribute('data-open', '0');
            root.setAttribute('data-primary', '0');
            root.addEventListener('click', handleClick);
            root.addEventListener('input', handleInput);
            root.addEventListener('change', handleInput);
            root.addEventListener('keydown', handleKeydown);
            passives = bindPassiveChips(root);
            (d.documentElement || d.body).appendChild(root);
        }
        if (!windowKeydownBound && global && typeof global.addEventListener === 'function') {
            global.addEventListener('keydown', handleWindowKeydownCapture, true);
            windowKeydownBound = true;
        }
        return root;
    }

    function closeDepot() {
        depotTab = null;
        renderCurrentView();
        root.querySelector('[data-camp-action="toggle-t2-resources"]')?.focus();
    }

    function handleKeydown(event) {
        if (!depotTab || event.key !== 'Tab') return;
        const buttons = root.querySelectorAll('.igs-depot-head button:not([tabindex="-1"]), .igs-depot-page:not([hidden]) button:enabled');
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
        }
    }

    function handleInput(event) {
        if (event.target?.matches?.('[data-exp-deputy]')) {
            if (event.type !== 'change') return;
            selectedDeputyId = event.target.value || null;
            renderCurrentView();
            root.querySelector('[data-exp-deputy]')?.focus({ preventScroll: true });
            return;
        }
        const assignSel = event.target?.closest?.('[data-camp-assign-select]');
        if (assignSel) {
            const postKey = assignSel.getAttribute('data-camp-assign-select');
            const nextVal = String(assignSel.value || '');
            assignSelectionByPost.set(postKey, nextVal);
            // T07：下拉切换候选成员时实时刷新「将从原岗位撤下」提示
            const hintNode = root?.querySelector?.(`[data-camp-reassign-hint="${postKey}"]`);
            if (hintNode && lastView?.preview?.camp) {
                const prevPost = lastView.preview.camp.assignments?.[nextVal] || '';
                if (prevPost) {
                    hintNode.textContent = `⚠ 将从原岗位「${formatAssignmentLabel(prevPost, lastView.preview.camp, lastView.config)}」撤下`;
                    hintNode.style.display = '';
                } else {
                    hintNode.textContent = '';
                    hintNode.style.display = 'none';
                }
            }
            return;
        }
        const topicEl = event.target?.closest?.('[data-camp-interact-topic]');
        if (topicEl && interactState && !pendingChats.has(interactState.targetId)) {
            interactState.customTopic = String(topicEl.value || '');
            return;
        }
        const bpInputEl = event.target?.closest?.('[data-bp-proposal-input]');
        if (bpInputEl) {
            blueprintProposalText = String(bpInputEl.value || '');
            return;
        }
        const bpKindSel = event.target?.closest?.('[data-bp-kind-select]');
        if (bpKindSel) {
            blueprintProposalKind = String(bpKindSel.value || 'custom_building');
            return;
        }
        const billRecSel = event.target?.closest?.('[data-bill-recipe-select]');
        if (billRecSel) {
            billDraftRecipeId = String(billRecSel.value || 'cook_ration');
            return;
        }
        const billModeSel = event.target?.closest?.('[data-bill-mode-select]');
        if (billModeSel) {
            billDraftMode = String(billModeSel.value || 'keep_stock');
            return;
        }
        const billTargetEl = event.target?.closest?.('[data-bill-target-input]');
        if (billTargetEl) {
            billDraftTarget = Math.max(1, Math.min(999, Math.floor(Number(billTargetEl.value) || 10)));
            return;
        }
    }

    async function resolveSurvivorPortraits(preview) {
        if (!spriteProvider || typeof spriteProvider.resolveAsync !== 'function') return false;
        const survs = Object.values(preview?.survivors?.byId || {});
        let changed = false;
        for (const s of survs) {
            try {
                const res = await spriteProvider.resolveAsync(s.name || s.id, '平和', { survivor: s });
                if (res?.url && portraitUrls.get(s.id) !== res.url) {
                    portraitUrls.set(s.id, res.url);
                    changed = true;
                }
            } catch { /* ignore */ }
        }
        return changed;
    }

    // 草稿仓在写入返回前同步通知。由发起写入的路径负责刷新，不抢跑一次回放。
    async function writeCampDraft(write) {
        draftWrites++;
        let result;
        try {
            result = await write();
            return result;
        } finally {
            draftWrites--;
            if (!draftWrites && draftChanged) {
                draftChanged = false;
                if (!result?.ok && !destroyed) void refresh();
            }
        }
    }

    async function enqueueDraftOp(op, successText, { silentError = false } = {}) {
        if (!lastView || !lastView.ok || !lastView.scope) {
            if (!silentError) showToast('营地快照尚未就绪', 'bad');
            return { ok: false, reason: 'camp-view-not-ready' };
        }
        if (!draftsStore || typeof draftsStore.enqueueOp !== 'function') {
            if (!silentError) showToast('草稿存储不可用', 'bad');
            return { ok: false, reason: 'drafts-store-unavailable' };
        }
        const { scope } = lastView;
        const prevRejCount = lastView.pendingRejected?.length || 0;
        const res = await writeCampDraft(() => draftsStore.enqueueOp(scope, op, { source: 'camp-panel' }));
        if (!res.ok) {
            if (!silentError) showToast(res.message || res.reason || '操作入队失败', 'bad');
            return res;
        }
        let rejection;
        const view = await refresh({}, async next => {
            if (!next?.ok || !next.pendingRejected?.length) return next;
            const index = next.pendingItems?.findIndex(item => item.id === res.id) ?? -1;
            rejection = next.pendingRejected.find(r => r.index === index && index >= 0)
                || next.pendingRejected.slice(prevRejCount).find(r => r.index == null && r.op?.op === op.op);
            if (!rejection || !res.id) return next;
            const removed = await writeCampDraft(() => draftsStore.removeOp(scope, res.id));
            if (removed?.ok === false) return next;
            // 拒收项未应用到 preview。仅校正面板的草稿列表与回放索引，不重放第二遍。
            const withoutItem = items => items?.filter((_, i) => i !== index);
            const reindex = entries => entries?.filter(r => r !== rejection).map(r =>
                index >= 0 && r.index > index ? { ...r, index: r.index - 1 } : r);
            return {
                ...next, pendingItems: withoutItem(next.pendingItems), pendingOps: withoutItem(next.pendingOps),
                pendingAccepted: reindex(next.pendingAccepted), pendingRejected: reindex(next.pendingRejected),
            };
        });
        if (rejection || !view?.ok) {
            const error = rejection || view;
            if (!silentError) showToast(error?.message || (rejection ? '操作被规则拒收' : '营地刷新失败'), 'bad');
            return { ok: false, reason: error?.reason, message: error?.message };
        }
        if (successText) showToast(successText, 'info');
        return { ok: true, id: res.id };
    }

    function getActiveLeadBuildingUseJob(preview) {
        const queue = Array.isArray(preview?.camp?.workQueue) ? preview.camp.workQueue : [];
        return queue.find((j) => j && j.status === 'running' && j.kind === 'building-use') || null;
    }

    function getEventSegState(eventId) {
        const id = String(eventId || '').trim();
        if (!id) return null;
        if (segmentRunner && typeof segmentRunner.getState === 'function') {
            const rec = segmentRunner.getState(id);
            if (rec) return rec;
        }
        return eventRunner?.getEventState?.(id) || null;
    }

    function isEventOpeningReady(eventId) {
        const id = String(eventId || '').trim();
        if (!id) return false;
        if (segmentRunner && typeof segmentRunner.getState === 'function') {
            const rec = segmentRunner.getState(id);
            if (rec && (rec.phase === 'segment-ready' || rec.phase === 'viewing')) {
                const seg = Array.isArray(rec.segments) ? rec.segments[rec.segments.length - 1] : null;
                return Boolean(seg && typeof seg.body === 'string' && seg.body.trim());
            }
            return false;
        }
        const st = eventRunner?.getEventState?.(id);
        return Boolean(
            eventRunner?.isOpeningReady?.(id)
            || (st && st.phase === 'opening-ready' && (Number.isInteger(st.openingOrdinal) || Boolean(st.staged && st.openingBody))),
        );
    }

    function isEventVisibleOnMap(ev) {
        if (!ev || !ev.id || ev.status !== 'active') return false;
        if (typeof onPregenerateImmersiveEvent !== 'function') return true;
        if (isEventOpeningReady(ev.id)) return true;
        const seg = getEventSegState(ev.id);
        if (!seg) return false;
        return Boolean(
            seg.engaged
            || seg.phase === 'failed'
            || seg.phase === 'error'
            || seg.phase === 'force-resolve-pending',
        );
    }

    function listVisibleSpecialEvents(preview) {
        return listActiveSpecialEvents(preview).filter((ev) => isEventVisibleOnMap(ev));
    }

    function isEventOpeningPreparing(eventId) {
        const id = String(eventId || '').trim();
        if (!id) return false;
        if (isEventOpeningReady(id)) return false;
        const seg = getEventSegState(id);
        if (seg?.engaged) return false;
        const phase = seg?.phase || '';
        if (phase === 'failed' || phase === 'error' || phase === 'force-resolve-pending') return false;
        return Boolean(inFlightPregenIds.has(id) || phase === 'generating' || phase === 'processing');
    }

    function flushPendingOpenEventModal() {
        if (!pendingOpenEventModalId || !isOpen || destroyed) return false;
        const targetId = pendingOpenEventModalId;
        const ev = lastView?.preview?.events?.byId?.[targetId];
        if (!ev || ev.status !== 'active') {
            pendingOpenEventModalId = null;
            return false;
        }
        const seg = getEventSegState(targetId);
        const phase = seg?.phase || '';
        const isTerminalReady = isEventOpeningReady(targetId)
            || phase === 'failed'
            || phase === 'error'
            || phase === 'force-resolve-pending'
            || Boolean(seg?.engaged);
        if (!isTerminalReady && isEventOpeningPreparing(targetId)) return false;
        pendingOpenEventModalId = null;
        resolvedEventOutcome = null;
        activeEventModalId = targetId;
        activeEventAutoPopped = false;
        return true;
    }

    function collectEventParticipantIds(ev, survivorsById = {}, awayIds = null) {
        if (!ev || typeof ev !== 'object') return [];
        const raw = [];
        if (ev.npcId) raw.push(ev.npcId);
        if (ev.secondaryNpcId) raw.push(ev.secondaryNpcId);
        if (ev.targetNpcId) raw.push(ev.targetNpcId);
        if (ev.partnerId) raw.push(ev.partnerId);
        if (Array.isArray(ev.npcIds)) raw.push(...ev.npcIds);
        if (Array.isArray(ev.participantIds)) raw.push(...ev.participantIds);
        if (Array.isArray(ev.actors)) raw.push(...ev.actors);
        const hasRoster = Boolean(survivorsById && Object.keys(survivorsById).length > 0);
        const ids = [];
        for (const item of raw) {
            const id = typeof item === 'string' ? item.trim() : String(item?.id || '').trim();
            if (!id || id === 'lead' || ids.includes(id)) continue;
            if (awayIds && awayIds.has(id)) continue;
            if (hasRoster && (!survivorsById[id] || survivorsById[id].status === 'dead')) continue;
            ids.push(id);
        }
        if (hasRoster) {
            const hay = `${ev.title || ''} ${ev.badgeLabel || ''} ${ev.summary || ''} ${ev.storyLead || ''}`;
            for (const surv of Object.values(survivorsById)) {
                if (!surv || !surv.id || surv.id === 'lead' || surv.status === 'dead' || ids.includes(surv.id)) continue;
                if (awayIds && awayIds.has(surv.id)) continue;
                const nm = String(surv.name || '').trim();
                if (nm.length >= 2 && hay.includes(nm)) {
                    ids.push(surv.id);
                }
            }
        }
        return ids;
    }

    function getEngagedCampEventRecord() {
        if (segmentRunner && typeof segmentRunner.listActive === 'function') {
            const list = segmentRunner.listActive();
            return list.find((r) => r && r.engaged === true) || null;
        }
        return null;
    }

    // 统一主角忙碌互斥锁：只要主角外出探险 / 正在处理或待继续观看沉浸事件 / 正在使用设施，一律禁止四处乱走或并发做事！
    function getProtagonistBusyLock(preview) {
        const leadName = getLeadName(preview);
        if (isLeadAway(preview)) {
            return {
                kind: 'expedition',
                label: '外出探险',
                message: `${leadName}正在外出探险，暂无法在营内行动`,
            };
        }
        const station = getLeadStation(preview?.camp);
        if (station) {
            const def = getBuildingDefsMap(lastView?.config, preview.customRegistry).get(station.buildingId);
            const name = def?.name || preview.camp.lots?.[station.lotId]?.label;
            return {
                kind: 'station',
                ...station,
                message: `主角正在${station.label}${name ? `（${name}）` : ''}，请先撤回岗位`,
            };
        }
        const segLock = segmentRunner?.getProtagonistLockInfo?.() || null;
        if (segLock) {
            const lbl = segLock.badgeLabel || segLock.title || '营地事件';
            const rec = segmentRunner?.getState?.(segLock.id) || null;
            const linkedEv = preview?.events?.byId?.[segLock.id] || null;
            const summary = segLock.pendingActionSummary || lbl;
            let message = rec?.pendingAction?.kind === 'custom'
                ? `${leadName}正在应对：${segLock.title || linkedEv?.title || lbl}，待告一段落后方可离开`
                : `${leadName}正在进行「${summary}」，待告一段落后方可离开`;
            if (segLock.phase === 'segment-ready' || segLock.phase === 'viewing') {
                message = '主角正在忙，无法进行探索';
            } else if (segLock.phase === 'failed') {
                message = `「${lbl}」生成中断，请先重试、强制结案或放弃后再行动`;
            } else if (segLock.phase === 'force-resolve-pending') {
                message = `「${lbl}」已达段数上限，请先强制结案或放弃后再行动`;
            }
            return {
                kind: 'immersive-event',
                eventId: segLock.id,
                phase: segLock.phase,
                taskId: `im_seg_${segLock.id}`,
                x: Number.isFinite(Number(linkedEv?.xPct ?? rec?.meta?.xPct)) ? Number(linkedEv?.xPct ?? rec?.meta?.xPct) : 50,
                y: Number.isFinite(Number(linkedEv?.yPct ?? rec?.meta?.yPct)) ? Number(linkedEv?.yPct ?? rec?.meta?.yPct) : 45,
                label: lbl,
                summary,
                message,
            };
        }
        const imEv = eventRunner?.getState?.() || null;
        if (imEv && imEv.phase === 'processing') {
            const lbl = imEv.badgeLabel || imEv.title || '营地事件';
            return {
                kind: 'immersive-event',
                eventId: imEv.linkedEventId || imEv.eventId,
                phase: imEv.phase,
                taskId: `im_proc_${imEv.eventId}`,
                x: Number.isFinite(Number(imEv.xPct)) ? Number(imEv.xPct) : 50,
                y: Number.isFinite(Number(imEv.yPct)) ? Number(imEv.yPct) : 45,
                label: lbl,
                message: `${leadName}正在现场处理「${lbl}」，待告一段落后方可离开`,
            };
        }
        if (activeHandlingEvent || storyTurnInFlight) {
            const lbl = activeHandlingEvent?.badgeLabel || activeHandlingEvent?.title || '营地事件';
            return {
                kind: 'special-event',
                taskId: `ev_handle_${activeHandlingEvent?.id || 'story'}`,
                x: Number.isFinite(Number(activeHandlingEvent?.xPct)) ? Number(activeHandlingEvent.xPct) : 50,
                y: Number.isFinite(Number(activeHandlingEvent?.yPct)) ? Number(activeHandlingEvent.yPct) : 48,
                label: lbl,
                message: `${leadName}正在现场处理「${lbl}」，待处理完毕后方可离开`,
            };
        }
        return getLeadBuildingUseLock(preview);
    }

    function getLeadBuildingUseLock(preview) {
        const job = getActiveLeadBuildingUseJob(preview);
        if (job) {
            return {
                kind: 'building-use',
                taskId: job.id,
                lotId: job.lotId,
                label: job.label || '使用设施',
                message: `${getLeadName(preview)}正在「${job.label || '使用设施'}」，待完成后方可离开`,
            };
        }
        return null;
    }

    function getLeadBusyBuildingUseMessage(preview) {
        const lock = getProtagonistBusyLock(preview);
        return lock ? lock.message : '';
    }

    function syncProtagonistBuildingUseLock(view, activeZone = null) {
        const preview = view?.preview;
        const lock = getProtagonistBusyLock(preview);
        const survivorsById = preview?.survivors?.byId || {};
        const awayIds = collectActiveExpeditionMemberIds(preview?.expeditions);
        const snapNow = roaming.getSnapshot();
        const actorMap = new Map(snapNow.map((a) => [a.id, a]));

        // 1. 同步「事件处理中」现场锚定锁（同时锁定主角与该事件的全部关联 NPC，双人事件双方在地图上都静止不动）
        let lockedEventId = null;
        if (lock && (lock.kind === 'immersive-event' || lock.kind === 'special-event')) {
            if (!activeZone || activeZone.id === 'kiln_yard' || lock.kind === 'special-event') {
                lockedEventId = lock.eventId || activeHandlingEvent?.id || null;
                const linkedEv = (lockedEventId && preview?.events?.byId?.[lockedEventId]) || activeHandlingEvent || null;
                const npcIds = collectEventParticipantIds(linkedEv, survivorsById, awayIds);
                const actorIds = ['lead', ...npcIds];
                const allSynced = activeLeadEventLockTaskId === lock.taskId
                    && actorIds.every((aid) => {
                        const a = actorMap.get(aid);
                        return a && a.phase === 'event-handle' && a.taskId === lock.taskId;
                    });
                if (!allSynced) {
                    if (lockedEventId && activeEventPinTaskIds.has(`ev_pin_${lockedEventId}`)) {
                        roaming.releaseTask(`ev_pin_${lockedEventId}`);
                        activeEventPinTaskIds.delete(`ev_pin_${lockedEventId}`);
                    }
                    activeLeadEventLockTaskId = lock.taskId;
                    const arriveBubbles = { lead: `▶ 处理「${lock.label}」…` };
                    for (const nid of npcIds) arriveBubbles[nid] = '';
                    roaming.dispatchToTask({
                        taskId: lock.taskId,
                        actorIds,
                        survivorsById,
                        targetX: lock.x,
                        targetY: Math.min(82, lock.y + 4),
                        phase: 'event-handle',
                        walkBubbles: { lead: '过去处理…' },
                        arriveBubbles,
                        faceX: lock.x,
                    });
                }
            }
        } else if (activeLeadEventLockTaskId) {
            const prevEvTask = activeLeadEventLockTaskId;
            activeLeadEventLockTaskId = null;
            roaming.releaseTask(prevEvTask);
        }

        // 1b. 同步「地图上待处理事件」的关联 NPC 驻足锁定（仅对已就绪可见的事件锁定，防止事件涉及角色在地图上四处乱逛）
        const desiredPinTasks = new Set();
        if (!activeZone || activeZone.id === 'kiln_yard') {
            for (const ev of listVisibleSpecialEvents(preview)) {
                if (!ev || ev.status !== 'active') continue;
                if (lockedEventId && ev.id === lockedEventId) continue;
                const pIds = collectEventParticipantIds(ev, survivorsById, awayIds);
                if (!pIds.length) continue;
                const pinTaskId = `ev_pin_${ev.id}`;
                desiredPinTasks.add(pinTaskId);
                const alreadyPinned = pIds.every((pid) => {
                    const a = actorMap.get(pid);
                    return a && a.phase === 'event-handle' && a.taskId === pinTaskId;
                });
                if (!alreadyPinned) {
                    const tx = Number.isFinite(Number(ev.xPct)) ? Number(ev.xPct) : 50;
                    const ty = Math.min(82, (Number.isFinite(Number(ev.yPct)) ? Number(ev.yPct) : 48) + 3);
                    if (pIds.length === 1) {
                        roaming.anchorActorInPlace({
                            taskId: pinTaskId,
                            actorId: pIds[0],
                            survivorsById,
                            faceX: tx,
                            bubble: '',
                            phase: 'event-handle',
                        });
                    } else {
                        roaming.dispatchToTask({
                            taskId: pinTaskId,
                            actorIds: pIds,
                            survivorsById,
                            targetX: tx,
                            targetY: ty,
                            phase: 'event-handle',
                            walkBubbles: {},
                            arriveBubbles: {},
                            faceX: tx,
                        });
                    }
                }
                activeEventPinTaskIds.add(pinTaskId);
            }
        }
        for (const tid of Array.from(activeEventPinTaskIds)) {
            if (!desiredPinTasks.has(tid)) {
                roaming.releaseTask(tid);
                activeEventPinTaskIds.delete(tid);
            }
        }

        // 2. 同步「设施使用中」现场锚定锁
        const activeJob = getActiveLeadBuildingUseJob(preview);
        if (!activeJob) {
            if (activeLeadBuildingUseTaskId) {
                const prevTaskId = activeLeadBuildingUseTaskId;
                activeLeadBuildingUseTaskId = null;
                roaming.releaseTask(prevTaskId);
            }
            return;
        }
        const lot = activeJob.lotId ? preview?.camp?.lots?.[activeJob.lotId] : null;
        const jobZoneId = String(lot?.zoneId || 'kiln_yard');
        if (activeZone && activeZone.id !== jobZoneId) return;
        const pos = resolveLotMapCoords(activeJob.lotId, preview?.camp);
        const tx = pos?.x ?? 50;
        const ty = Math.min(82, (pos?.y ?? 52) + 5);
        const shortLabel = String(activeJob.label || '设施事务').split('·').pop() || '设施事务';
        const leadActor = roaming.getSnapshot().find((a) => a.id === 'lead');
        if (activeLeadBuildingUseTaskId !== activeJob.id || !leadActor || leadActor.phase !== 'building-use') {
            activeLeadBuildingUseTaskId = activeJob.id;
            roaming.dispatchToTask({
                taskId: activeJob.id,
                actorIds: ['lead'],
                survivorsById: preview?.survivors?.byId || {},
                targetX: tx,
                targetY: ty,
                phase: 'building-use',
                walkBubbles: { lead: `前往${shortLabel}…` },
                arriveBubbles: { lead: `▶ ${shortLabel}…` },
                faceX: tx,
            });
        }
    }

    function scheduleSpecialEventPregen(view) {
        if (destroyed || !isOpen || typeof onPregenerateImmersiveEvent !== 'function') return;
        const preview = view?.preview;
        if (!preview?.camp || preview.camp.established === false) return;
        const acuApi = global && global.AutoCardUpdaterAPI;
        const canConcurrent = Boolean(acuApi && typeof acuApi.submitZeroLayerConcurrent === 'function');
        const canPreviewStage = Boolean(canConcurrent && typeof acuApi.commitZeroLayerPreparedTurn === 'function');
        if (!canConcurrent && (storyTurnInFlight || activeHandlingEvent || segmentRunner?.isProtagonistLocked?.() || eventRunner?.isProtagonistBusy?.())) return;

        const now = Date.now();
        const isCandidateEligible = (ev) => {
            if (!ev || !ev.id) return false;
            if (inFlightPregenIds.has(ev.id)) return false;
            if (isEventOpeningReady(ev.id)) return false;
            const st = getEventSegState(ev.id);
            if (st && st.phase && st.phase !== 'idle' && st.phase !== 'resolved' && st.phase !== 'completed') {
                return false;
            }
            const bk = pregenBackoff.get(ev.id);
            if (bk && (bk.attempts >= 3 || now < bk.retryAfter)) return false;
            return true;
        };

        const candidates = [];
        const seenIds = new Set();
        // 优先级 1：当前已在地图上活跃但尚未预生成的事件
        for (const ev of listActiveSpecialEvents(preview)) {
            if (!ev || ev.status !== 'active' || seenIds.has(ev.id)) continue;
            if (isCandidateEligible(ev)) {
                seenIds.add(ev.id);
                candidates.push({ ev, stageOnly: canPreviewStage });
            }
        }
        // 优先级 2：导演池中即将投放的未来事件（仅当支持零层并发 previewOnly 缓存时，提前一整天在后台静默跑完长推理模型，不污染正文聊天！）
        if (canPreviewStage && eventDirector && typeof eventDirector.peekReadyEvents === 'function') {
            for (const poolEv of eventDirector.peekReadyEvents(preview, 2)) {
                if (!poolEv || !poolEv.id || seenIds.has(poolEv.id)) continue;
                if (isCandidateEligible(poolEv)) {
                    seenIds.add(poolEv.id);
                    candidates.push({ ev: poolEv, stageOnly: true });
                }
            }
        }

        const maxConcurrent = canConcurrent ? 2 : 1;
        if (!candidates.length || inFlightPregenIds.size >= maxConcurrent) return;
        if (eventPregenTimer != null) return;

        const delayMs = Number.isFinite(Number(eventPregenDelayMs)) && Number(eventPregenDelayMs) >= 0
            ? Math.max(50, Number(eventPregenDelayMs))
            : 250;
        eventPregenTimer = setTimeout(() => {
            eventPregenTimer = null;
            if (destroyed || !isOpen) return;
            const curAcuApi = global && global.AutoCardUpdaterAPI;
            const curCanConcurrent = Boolean(curAcuApi && typeof curAcuApi.submitZeroLayerConcurrent === 'function');
            const curCanPreviewStage = Boolean(curCanConcurrent && typeof curAcuApi.commitZeroLayerPreparedTurn === 'function');
            if (!curCanConcurrent && (storyTurnInFlight || activeHandlingEvent || segmentRunner?.isProtagonistLocked?.() || eventRunner?.isProtagonistBusy?.())) return;
            const cachedSnap = logicalSource?.getCached?.();
            if (!curCanConcurrent && cachedSnap && cachedSnap.ok === true && cachedSnap.status !== 'published') return;

            const freshPreview = lastView?.preview;
            if (!freshPreview?.camp || freshPreview.camp.established === false) return;
            const slotsLeft = Math.max(0, (curCanConcurrent ? 2 : 1) - inFlightPregenIds.size);
            if (slotsLeft <= 0) return;

            const launchList = [];
            const pickedIds = new Set();
            const nowRun = Date.now();
            const canLaunchNow = (ev) => {
                if (!ev || !ev.id || pickedIds.has(ev.id) || inFlightPregenIds.has(ev.id)) return false;
                if (isEventOpeningReady(ev.id)) return false;
                const st = getEventSegState(ev.id);
                if (st && st.phase && st.phase !== 'idle' && st.phase !== 'resolved' && st.phase !== 'completed') return false;
                const bk = pregenBackoff.get(ev.id);
                if (bk && (bk.attempts >= 3 || nowRun < bk.retryAfter)) return false;
                return true;
            };

            for (const ev of listActiveSpecialEvents(freshPreview)) {
                if (launchList.length >= slotsLeft) break;
                if (ev?.status === 'active' && canLaunchNow(ev)) {
                    pickedIds.add(ev.id);
                    launchList.push({ ev, stageOnly: curCanPreviewStage });
                }
            }
            if (curCanPreviewStage && launchList.length < slotsLeft && eventDirector && typeof eventDirector.peekReadyEvents === 'function') {
                for (const poolEv of eventDirector.peekReadyEvents(freshPreview, 2)) {
                    if (launchList.length >= slotsLeft) break;
                    if (canLaunchNow(poolEv)) {
                        pickedIds.add(poolEv.id);
                        launchList.push({ ev: poolEv, stageOnly: true });
                    }
                }
            }

            for (const item of launchList) {
                const targetEv = item.ev;
                inFlightPregenIds.add(targetEv.id);
                void Promise.resolve(onPregenerateImmersiveEvent({
                    linkedEvent: targetEv,
                    priority: 'background',
                    stageOnly: item.stageOnly,
                })).then((res) => {
                    inFlightPregenIds.delete(targetEv.id);
                    if (res?.ok) {
                        pregenBackoff.delete(targetEv.id);
                        flushPendingOpenEventModal();
                        if (isOpen && !destroyed) {
                            renderCurrentView();
                            if (lastView?.ok) scheduleSpecialEventPregen(lastView);
                        }
                    } else if (res?.reason !== 'linked-event-not-active' && res?.reason !== 'camp-locked' && res?.reason !== 'scope-changed') {
                        const prev = pregenBackoff.get(targetEv.id) || { attempts: 0, retryAfter: 0 };
                        pregenBackoff.set(targetEv.id, {
                            attempts: prev.attempts + 1,
                            retryAfter: Date.now() + 12000,
                        });
                        console.warn('[IGS Survival] event pregen retry scheduled:', targetEv.id, res?.reason || res);
                        if (pendingOpenEventModalId === targetEv.id) {
                            flushPendingOpenEventModal();
                            if (isOpen && !destroyed) renderCurrentView();
                        }
                    }
                }).catch((err) => {
                    inFlightPregenIds.delete(targetEv.id);
                    const prev = pregenBackoff.get(targetEv.id) || { attempts: 0, retryAfter: 0 };
                    pregenBackoff.set(targetEv.id, {
                        attempts: prev.attempts + 1,
                        retryAfter: Date.now() + 12000,
                    });
                    console.warn('[IGS Survival] event pregen exception:', targetEv.id, err);
                    if (pendingOpenEventModalId === targetEv.id) {
                        flushPendingOpenEventModal();
                        if (isOpen && !destroyed) renderCurrentView();
                    }
                });
            }
        }, delayMs);
        eventPregenTimer?.unref?.();
    }

    function buildResourceAndMoraleChips({ resourceDeltas = null, moraleDelta = 0, wounds = [], deaths = [], damagedLots = null } = {}) {
        const chips = [];
        const mDelta = Math.round(Number(moraleDelta) || 0);
        if (mDelta !== 0) {
            chips.push({ label: `士气 ${mDelta > 0 ? `+${mDelta}` : mDelta}`, tone: mDelta > 0 ? 'good' : 'bad' });
        }
        for (const item of collectOrderedResourceDeltas(resourceDeltas)) {
            chips.push({ label: `${item.label} ${item.val > 0 ? `+${item.val}` : item.val}`, tone: item.val > 0 ? 'good' : 'bad' });
        }
        if (Array.isArray(damagedLots)) {
            if (damagedLots.length > 0) {
                chips.push({ label: `设施受损 ×${damagedLots.length}`, tone: 'bad' });
            } else {
                chips.push({ label: '营地设施完好', tone: 'good' });
            }
        }
        if (Array.isArray(wounds) && wounds.length > 0) {
            chips.push({ label: `负伤 ${wounds.length} 人`, tone: 'bad' });
        }
        if (Array.isArray(deaths) && deaths.length > 0) {
            chips.push({ label: `阵亡 ${deaths.length} 人`, tone: 'bad' });
        }
        return chips;
    }

    function formatLootText(loot) {
        return Object.entries(loot || {})
            .filter(([, v]) => Number(v) > 0)
            .map(([k, v]) => `${OUTCOME_RES_LABEL[k] || k} +${formatNumber(v)}`)
            .join('、');
    }

    function buildThreatOutcomeModal(rec, actionLabel = '依托防线应对') {
        if (!rec) return null;
        const tier = rec.checkResult?.tier || 'clean_hold';
        const tierMetaMap = {
            perfect_counter: { badge: '完胜化解', tone: 'good', lead: '事先布置的反制措施精准奏效，营地几乎未受波及，还趁势收拢了一批可用物资。' },
            clean_hold: { badge: '稳妥守住', tone: 'good', lead: '防线顶住了这波正面冲击，只有零星擦损，整体局势安稳可控。' },
            costly_hold: { badge: '苦战险守', tone: 'accent', lead: '全员咬紧牙关总算扛了下来，但外围工事和建材付出了不小代价。' },
            breached: { badge: '防线受损', tone: 'bad', lead: '防御缺口被撕开一角，物资与设施遭到波及，还出现了伤员。' },
            catastrophic_collapse: { badge: '防线重创', tone: 'bad', lead: '仓促迎击之下防线大面积失守，营地设施与人手都蒙受惨重损失。' },
        };
        const tMeta = tierMetaMap[tier] || tierMetaMap.clean_hold;
        const advLabel = rec.advantageMode === 'advantage'
            ? '克制周全'
            : (rec.advantageMode === 'disadvantage' ? '仓促应对' : '正面抗衡');
        const archFlavor = {
            acid_rain: '腐蚀性酸雨持续冲刷营地顶棚与水井，雨水在焦土上嘶嘶作响。',
            deep_freeze: '刺骨寒潮顺着风口灌入庭院，火塘与棉被经受了彻夜考验。',
            zombie_horde: '游荡尸群沿着墙外铁丝网反复扑撞，守卫与掩体迎来了最漫长的一夜。',
            mutant_beasts: '变异兽群借着雾色扑向栅栏与畜棚，荒原上回荡着低沉嘶吼。',
            raider_ambush: '掠夺者借夜色抵近营地外线，枪火与呐喊在掩体间来回炸响。',
        }[rec.archetype] || '这场压境风波终于落下帷幕。';
        const detailLines = [];
        detailLines.push(formatBattleLedgerLine(rec.resourceDeltas, rec.moraleDelta));
        if (Array.isArray(rec.damagedLots) && rec.damagedLots.length > 0) {
            detailLines.push(`受损设施：${rec.damagedLots.map((d) => `${d.label || d.lotId}（完好度 ${d.durability}%）`).join('、')}`);
        } else {
            detailLines.push('设施状况：营地所有建筑安然无恙。');
        }
        if (Array.isArray(rec.homesteadNotes) && rec.homesteadNotes.length > 0) {
            for (const note of rec.homesteadNotes.slice(0, 3)) {
                detailLines.push(`农牧坡：${note}`);
            }
        }
        if (Array.isArray(rec.wounds) && rec.wounds.length > 0) {
            detailLines.push(`负伤同伴：${rec.wounds.map((w) => w.name || w.survivorId).join('、')}`);
        }
        const art = getOutcomeIllustrationSpec({ kind: 'threat', archetype: rec.archetype, title: rec.title });
        return {
            kind: 'threat',
            title: rec.title || '压境危机落幕',
            badgeLabel: tMeta.badge,
            badgeTone: tMeta.tone,
            subtitle: `${actionLabel} · ${advLabel}`,
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: `${archFlavor}${tMeta.lead}`,
            detailLines,
            chips: buildResourceAndMoraleChips({
                resourceDeltas: rec.resourceDeltas,
                moraleDelta: rec.moraleDelta,
                wounds: rec.wounds,
                damagedLots: rec.damagedLots || [],
            }),
        };
    }

    function buildRaidOutcomeModal(raid) {
        if (!raid) return null;
        const outcome = raid.outcome || 'contested';
        const meta = outcome === 'repelled'
            ? { badge: '击退来袭', tone: 'good', text: `营地依托现有防线稳稳挡住了「${raid.title || '来袭之敌'}」，敌人丢下零散补给退回荒原。` }
            : (outcome === 'contested'
                ? { badge: '险守防线', tone: 'accent', text: `守卫者与「${raid.title || '来袭之敌'}」在墙外苦战一场，总算保住了营地核心，但消耗了不少修缮料材。` }
                : { badge: '防线被破', tone: 'bad', text: `「${raid.title || '来袭之敌'}」冲破外围掩体掠走了一批物资，营地付出了惨痛代价。` });
        const isFought = raid.mode === 'fight-in-person';
        const detailLines = [formatBattleLedgerLine(raid.resourceDeltas, raid.moraleDelta)];
        if (Array.isArray(raid.wounds) && raid.wounds.length > 0) {
            detailLines.push(`负伤守卫：${raid.wounds.map((w) => w.name || w.survivorId).join('、')}`);
        }
        if (Array.isArray(raid.deaths) && raid.deaths.length > 0) {
            detailLines.push(`阵亡记录：${raid.deaths.length} 名守卫在阵地上牺牲`);
        }
        const art = getOutcomeIllustrationSpec({ kind: 'raid', title: raid.title });
        return {
            kind: 'raid',
            title: raid.title || '营地袭防战报',
            badgeLabel: meta.badge,
            badgeTone: meta.tone,
            subtitle: isFought ? '亲自迎战' : '依托防线迎击',
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: meta.text,
            detailLines,
            chips: buildResourceAndMoraleChips({
                resourceDeltas: raid.resourceDeltas,
                moraleDelta: raid.moraleDelta,
                wounds: raid.wounds,
                deaths: raid.deaths,
            }),
        };
    }

    function buildIncidentOutcomeModal(inc) {
        if (!inc) return null;
        const art = getOutcomeIllustrationSpec({ kind: 'incident', title: inc.title });
        return {
            kind: 'incident',
            title: inc.title || '营地骚动平息',
            badgeLabel: '局势平息',
            badgeTone: 'good',
            subtitle: '现场强力处置',
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: inc.summary
                ? `「${inc.title}」的骚动已被迅速压下，营地秩序重回正轨。原委：${inc.summary}`
                : '这场内部骚动已被迅速平息，大伙重新回到各自岗位。',
            detailLines: [],
            chips: [{ label: '营地恢复秩序', tone: 'good' }],
        };
    }

    function buildSkillCheckOutcomeModal({ title, subtitle = '', outcomeBadge = '判定结果', passed = true, message = '', clueText = '', extraChips = [], artQuery = '' } = {}) {
        const art = getOutcomeIllustrationSpec({ kind: 'event', title: artQuery || title });
        const detailLines = clueText ? [`查获线索：${clueText}`] : [];
        const chips = [
            ...(clueText ? [{ label: '威胁情报 +1', tone: 'good' }] : []),
            ...extraChips,
        ];
        return {
            kind: 'event',
            title: title || '实地查探',
            badgeLabel: outcomeBadge,
            badgeTone: passed ? 'good' : 'bad',
            subtitle,
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: message,
            detailLines,
            chips,
        };
    }

    function spawnWalkRipple(xPct, yPct) {
        const layer = root?.querySelector?.('[data-walk-ripple-layer]');
        if (!layer || !global?.document) return;
        const ring = global.document.createElement('span');
        ring.className = 'igs-walk-ripple';
        ring.style.left = `${Number(xPct).toFixed(2)}%`;
        ring.style.top = `${Number(yPct).toFixed(2)}%`;
        layer.appendChild(ring);
        setTimeout(() => { try { ring.remove(); } catch { /* ignore */ } }, 650);
    }

    function switchToZone(nextZoneId, { spawnX = null, spawnY = null } = {}) {
        const preview = lastView?.preview;
        const zone = getZoneById(preview, nextZoneId);
        if (!zone || !zone.unlocked) return false;
        const preset = getZoneBiomePreset(zone.biome);
        const defWp = preset.waypoints?.[0] || { x: 50, y: 58 };
        activeZoneId = zone.id;
        selectedLotId = null;
        selectedHomesteadItem = null;
        if (activeDrawer === 'lot' || activeDrawer === 'homestead') activeDrawer = null;
        roaming.setZone({
            zoneId: zone.id,
            waypoints: preset.waypoints,
            walkBounds: preset.walkBounds,
            spawnX: Number.isFinite(spawnX) ? spawnX : defWp.x,
            spawnY: Number.isFinite(spawnY) ? spawnY : defWp.y,
        });
        renderCurrentView();
        return true;
    }

    async function submitInteractionStory(story) {
        storyTurnInFlight = true;
        if (isOpen) renderCurrentView();
        try {
            if (typeof onSubmitStoryTurn === 'function') {
                const result = await onSubmitStoryTurn(story);
                if (result?.ok === false) showToast('剧情暂未推进', 'bad');
                return;
            }
            const { playerText } = story;
            const result = turnComposer?.submitTurnQueued
                ? await turnComposer.submitTurnQueued({ playerText, priority: 'foreground', concurrent: true, idleWaitMs: 180000 })
                : await turnComposer?.submitTurn?.({ playerText });
            if (!result || result.ok === false) {
                showToast(result?.guidance || result?.message || '剧情暂未推进', 'bad');
                return;
            }
            await onOpenReader?.();
            if (isOpen) close();
        } catch {
            showToast('剧情暂未推进', 'bad');
        } finally {
            storyTurnInFlight = false;
            if (!destroyed && isOpen) renderCurrentView();
        }
    }

    async function handleChatIncident(survivorId, { kind, summary }) {
        // 危机只能由正文落档。沿用正文裁定预检，不能改写预览或伪造 incident-resolve。
        const { preview, config } = lastView;
        const { applied } = applyBodyIncidentTags(structuredClone(preview), config, [
            { kind: 'incident', parts: [kind, survivorId, summary] },
        ]);
        const crisis = applied[0];
        if (!crisis) return;
        showToast(crisis.title, 'info');
        if (getProtagonistBusyLock(preview) || activeSquadIds(preview).has(survivorId)) return;
        if (interactState?.targetId === survivorId) interactState = null;
        const fact = crisis.summary.replace(/[|｜\[\]【】\r\n]/g, ' ');
        await submitInteractionStory({
            title: crisis.title, kind: 'incident', actorName: getLeadName(preview), activityText: crisis.title,
            playerText: `与${crisis.actorName}交谈时，${fact}。承接现场危机，保留我的应对选择。正文末尾仅记录一次 [surv:incident|${crisis.kind}|${survivorId}|${fact}]。`,
        });
    }

    async function enterImmersiveEvent(target, mode, eventId) {
        if (typeof onOpenImmersiveEvent !== 'function') return;
        const ev = lastView?.preview?.events?.byId?.[eventId] || { id: eventId };
        target.disabled = true;
        activeHandlingEvent = ev;
        activeEventModalId = null;
        activeDrawer = null;
        renderCurrentView();
        try {
            const result = await onOpenImmersiveEvent(mode, eventId);
            if (result?.ok === false) showToast(result.message || '现场展开受阻，请稍后重试', 'bad');
        } catch (error) {
            showToast(error?.message || '现场展开受阻，请稍后重试', 'bad');
        } finally {
            // 阅读器接管时据点已关闭；只有仍停留在据点时才恢复交互。
            if (activeHandlingEvent === ev) {
                activeHandlingEvent = null;
                if (isOpen) renderCurrentView();
            }
        }
    }

    // 按动作而非 DOM 身份互斥，避免快照刷新换掉按钮后再次提交。普通操作不占用主角事件锁。
    const pendingActions = new Map();
    let transition = null;

    function markPending(button, buttons) {
        if (button.disabled) return;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        buttons.add(button);
    }

    function restorePendingActions(el) {
        if (transition) el.appendChild(transition);
        if (!pendingActions.size) return;
        for (const buttons of pendingActions.values()) buttons.clear();
        for (const button of el.querySelectorAll('[data-camp-action], [data-bp-action]')) {
            const buttons = pendingActions.get(button.dataset.bpAction || button.dataset.campAction);
            if (buttons) markPending(button, buttons);
        }
    }

    async function handleClick(event) {
        if (activeHandlingEvent || transition) return;
        if (passives.click(event)) return;
        const target = event.target?.closest?.('[data-camp-action], [data-camp-select-lot], [data-bp-action]');
        if (!target) {
            if (event.target?.matches?.('.igs-depot, .igs-depot-window, .igs-depot-page, .igs-depot-body, .igs-depot-main, .igs-depot-grid')) {
                closeDepot();
                return;
            }
            if (event.target?.hasAttribute?.('data-camp-interact-modal')) {
                interactState = null;
                renderCurrentView();
                return;
            }
            if (event.target?.hasAttribute?.('data-camp-event-modal')) {
                activeEventModalId = null;
                renderCurrentView();
                return;
            }
            if (event.target?.hasAttribute?.('data-camp-event-outcome-modal')) {
                const prevOut = resolvedEventOutcome;
                advanceOutcomeModalQueue();
                if (prevOut?.immersiveEventId) {
                    eventRunner?.completeEvent?.(prevOut.immersiveEventId);
                }
                renderCurrentView();
                return;
            }
            if (event.target?.hasAttribute?.('data-camp-clue-modal')) {
                activeClueNotice = null;
                renderCurrentView();
                return;
            }
            if (event.target?.hasAttribute?.('data-camp-story-archive-modal')) {
                storyArchiveOpen = false;
                renderCurrentView();
                return;
            }
            // 油画实景点击空地：控制主角棋子自由平滑走动过去（同时收起打开的抽屉；使用设施期间禁止移动！）
            const walkStage = event.target?.closest?.('[data-camp-walk-surface="1"]');
            if (walkStage && mapViewMode === 'oil' && activeTab === 'build') {
                const busyMsg = getLeadBusyBuildingUseMessage(lastView?.preview);
                if (busyMsg) {
                    showToast(busyMsg, 'info');
                    return;
                }
                const hadDrawer = Boolean(activeDrawer);
                if (hadDrawer) {
                    activeDrawer = null;
                    renderCurrentView();
                }
                const stageNow = root?.querySelector?.('[data-camp-walk-surface="1"]') || walkStage;
                const rect = stageNow?.getBoundingClientRect?.();
                if (rect && rect.width > 20 && rect.height > 20) {
                    const xPct = Math.max(8, Math.min(92, ((event.clientX - rect.left) / rect.width) * 100));
                    const yPct = Math.max(16, Math.min(88, ((event.clientY - rect.top) / rect.height) * 100));
                    const moved = roaming.moveLeadTo(xPct, yPct, { onArrive: () => noticeNearbyLot() });
                    if (moved.ok) {
                        spawnWalkRipple(xPct, yPct);
                    } else if (moved.reason === 'busy') {
                        showToast('主角正在处理事务', 'info');
                    }
                }
                return;
            }
            if (activeDrawer && event.target?.closest?.('.igs-camp-map-pane')) {
                activeDrawer = null;
                renderCurrentView();
                return;
            }
            if (event.target === root) close();
            return;
        }

        const action = target.dataset.campAction;
        if ((action === 'inspect-threat-trace' || action === 'inspect-clue') && mapViewMode === 'oil' && !isLeadAway(lastView?.preview)) {
            // 走动可被改道，抵达后才占用操作；无主角时 moveLeadTo 也会同步调用 onArrive。
            const busyMsg = getLeadBusyBuildingUseMessage(lastView?.preview);
            if (busyMsg) return showToast(busyMsg, 'info');
            const trace = action === 'inspect-threat-trace';
            const cx = Number(target.dataset.clueX) || (trace ? 46 : 50);
            const cy = Number(target.dataset.clueY) || (trace ? 58 : 55);
            spawnWalkRipple(cx, cy);
            const mv = roaming.moveLeadTo(cx, cy, {
                arriveThreshold: 9, bubble: trace ? `查查看「${target.dataset.traceLabel || '异常痕迹'}」` : '',
                onArrive: () => { void runCampAction(target, action); },
            });
            if (mv.ok || mv.reason === 'no-lead') return;
        }
        return runCampAction(target, action);
    }

    async function runCampAction(target, action) {
        const key = target.dataset.bpAction || action;
        if (!isOpen || target.disabled || pendingActions.has(key)) return;
        let buttons;
        let layer;
        function wait(label) {
            if (buttons) return;
            buttons = new Set();
            pendingActions.set(key, buttons);
            const group = action === 'camp-case-resolve' ? target.parentElement.querySelectorAll('button') : [target];
            for (const button of group) markPending(button, buttons);
            if (!target.isConnected) restorePendingActions(root);
            if (label) layer = transition = mountEventTransition(root, label);
        }
        try {
            return await dispatchCampAction(target, action, wait);
        } catch (error) {
            if (key === 'redraft' || key === 'bp-request-draft') {
                blueprintDraftState = { loading: false, error: '起草蓝图失败' };
                if (isOpen) renderCurrentView();
            }
            if (!destroyed && isOpen) showToast(error?.message || '操作未完成，请稍后重试', 'bad');
        } finally {
            if (buttons) {
                pendingActions.delete(key);
                buttons.add(target);
                for (const button of buttons) {
                    button.disabled = false;
                    button.removeAttribute('aria-busy');
                }
                layer?.remove();
                if (transition === layer) transition = null;
            }
        }
    }

    async function dispatchCampAction(target, action, wait) {
        // 通过点击触发的多步提交持续到整个分支完成，后台心跳、聊天等不锁住营地。
        function enqueueCampOp(...args) {
            wait(action === 'raid-fight' ? '准备迎战…' : '');
            return enqueueDraftOp(...args);
        }
        if (action === 'retry-replay') {
            wait('重新载入据点中…');
            await refresh({ force: true });
            return;
        }
        if (action === 'close-depot' || (action === 'toggle-t2-resources' && depotTab)) {
            closeDepot();
            return;
        }
        if (action === 'depot-tab') {
            depotTab = target.dataset.depotTab;
            renderCurrentView();
            return;
        }
        if (action === 'select-depot-item' && depotTab) {
            depotSelection[depotTab] = target.dataset.forgedInstance ?? target.dataset.campRes;
            renderCurrentView();
            root.querySelector('.igs-depot-page:not([hidden]) [aria-current="true"]')?.focus({ preventScroll: true });
            return;
        }
        if (action !== 'armory-repair' && action !== 'armory-dismantle') depotTab = null;
        const tools = root?.querySelector?.('.igs-camp-tools[open]');
        if (tools && target.getAttribute('data-camp-action') !== 'clock-speed') tools.open = false;
        const selectLot = target.getAttribute('data-camp-select-lot');
        if (selectLot) {
            highlightedBuildId = null;
            selectedLotId = selectLot;
            const lx = Number(target.getAttribute('data-lot-x'));
            const ly = Number(target.getAttribute('data-lot-y'));
            const leadBusyLock = getProtagonistBusyLock(lastView?.preview);
            if (mapViewMode === 'oil' && Number.isFinite(lx) && Number.isFinite(ly) && !leadBusyLock) {
                roaming.moveLeadTo(lx, Math.min(82, ly + 6), {
                    arriveThreshold: 8, onArrive: () => noticeNearbyLot(selectLot),
                });
            }
            activeDrawer = 'lot';
            renderCurrentView();
            return;
        }

        const bpAction = target.getAttribute('data-bp-action');
        if (bpAction) {
            if (bpAction === 'cancel') {
                blueprintDraftState = null;
                renderCurrentView();
                return;
            }
            if (bpAction === 'approve') {
                const draftBp = blueprintDraftState?.blueprint || null;
                if (!draftBp) return;
                const cleanBp = JSON.parse(JSON.stringify(draftBp));
                const res = await enqueueCampOp(
                    { v: 1, op: 'custom-blueprint-register', kind: cleanBp.kind || 'custom_building', blueprint: cleanBp },
                    `已批准立项：「${cleanBp.name || cleanBp.id}」已载入工程目录`,
                );
                if (res?.ok !== false) {
                    blueprintDraftState = null;
                    blueprintProposalText = '';
                    renderCurrentView();
                }
                return;
            }
            if (bpAction === 'redraft') {
                const proposal = String(blueprintProposalText || blueprintDraftState?.blueprint?.name || '').trim();
                if (!proposal) return;
                wait('正在重拟蓝图…');
                blueprintDraftState = { ...(blueprintDraftState || {}), loading: true };
                renderCurrentView();
                const prev = lastView?.preview;
                const existingIds = Object.keys(prev?.customRegistry?.byId || {});
                const era = Number(prev?.era ?? prev?.tech?.era ?? prev?.camp?.era ?? 1) || 1;
                const res = await requestBlueprintDraft({
                    proposalText: proposal,
                    kind: blueprintProposalKind || blueprintDraftState?.blueprint?.kind || 'custom_building',
                    era,
                    campSummary: prev?.brief || '',
                    proposerName: getLeadName(prev),
                    directiveHint: '更省电、低噪音、降低建造成本，控制在当前纪元预算内',
                    existingIds,
                    globalObject: global,
                });
                blueprintDraftState = res.ok
                    ? { loading: false, blueprint: res.blueprint, balanceReport: res.balanceReport, source: res.source, fallbackReason: res.fallbackReason || '', warnings: res.warnings || [] }
                    : { loading: false, error: res.error || '重拟蓝图失败' };
                renderCurrentView();
                return;
            }
        }

        if (!action) return;

        if (action === 'switch-heatmap') {
            const nextLayer = String(target.getAttribute('data-heatmap') || 'none');
            mapHeatmapLayer = ['none', 'power', 'thermal', 'adjacency'].includes(nextLayer) ? nextLayer : 'none';
            renderCurrentView();
            return;
        }
        if (action === 'toggle-t2-resources' || action === 'open-depot-gear') {
            depotTab = 'gear';
            depotSelection = { gear: null, stock: null };
            activeDrawer = null;
            renderCurrentView();
            return;
        }
        if (action === 'clock-speed') {
            const isMilestone = target.getAttribute('data-milestone') === '1';
            if (isMilestone) {
                await enqueueCampOp({ v: 1, op: 'clock-speed', advanceToMilestone: true }, '已推进至下一关键节点');
                return;
            }
            const nextSpeed = Number(target.getAttribute('data-speed'));
            if (![0, 1, 2].includes(nextSpeed)) return;
            await enqueueCampOp({ v: 1, op: 'clock-speed', speed: nextSpeed }, nextSpeed === 0 ? '时钟已暂停 (0x)' : `时钟流速切换为 ${nextSpeed}x`);
            return;
        }
        if (action === 'lot-clear') {
            const lotId = target.getAttribute('data-lot-id');
            if (!lotId) return;
            await enqueueCampOp({ v: 1, op: 'lot-clear', lotId }, '废墟清障完成，已解锁可用地块');
            return;
        }
        if (action === 'upgrade-branch') {
            const lotId = target.getAttribute('data-lot-id');
            const branch = String(target.getAttribute('data-branch') || '').toUpperCase();
            const buildingId = target.getAttribute('data-building-id') || undefined;
            if (!lotId || (branch !== 'A' && branch !== 'B')) return;
            await enqueueCampOp(
                { v: 1, op: 'upgrade-branch', lotId, branch, ...(buildingId ? { buildingId } : {}) },
                `已立项 Lv.3${branch} 专精分支升级`,
            );
            return;
        }
        if (action === 'power-toggle') {
            const lotId = target.getAttribute('data-lot-id');
            if (!lotId) return;
            const curEnabled = lastView?.preview?.camp?.lots?.[lotId]?.powerEnabled !== false;
            const nextEnabled = !curEnabled;
            await enqueueCampOp(
                { v: 1, op: 'power-toggle', lotId, enabled: nextEnabled },
                nextEnabled ? '已恢复设施供电' : '已拉闸断电（降载控噪）',
            );
            return;
        }
        if (action === 'mod-install') {
            const lotId = target.getAttribute('data-lot-id');
            const modId = target.getAttribute('data-mod-id');
            if (!lotId || !modId) return;
            const modDef = getFacilityModDef(modId, lastView?.preview?.customRegistry);
            await enqueueCampOp(
                { v: 1, op: 'mod-install', lotId, modId },
                `已加装插件「${modDef?.name || modId}」`,
            );
            return;
        }
        if (action === 'mod-remove') {
            const lotId = target.getAttribute('data-lot-id');
            const modId = target.getAttribute('data-mod-id');
            if (!lotId || !modId) return;
            const modDef = getFacilityModDef(modId, lastView?.preview?.customRegistry);
            await enqueueCampOp(
                { v: 1, op: 'mod-remove', lotId, modId },
                `已拆卸「${modDef?.name || modId}」入库，可免费转移安装`,
            );
            return;
        }
        if (action === 'bill-add') {
            const recSel = root?.querySelector?.('[data-bill-recipe-select]');
            const modeSel = root?.querySelector?.('[data-bill-mode-select]');
            const targetIn = root?.querySelector?.('[data-bill-target-input]');
            const recipeId = String(recSel?.value || '').trim();
            const mode = String(modeSel?.value || billDraftMode || 'keep_stock').trim();
            const targetAmount = Math.max(1, Math.min(999, Math.floor(Number(targetIn?.value ?? billDraftTarget) || 10)));
            const billId = `bill_${recipeId}_${Date.now().toString(36).slice(-4)}`;
            const rec = getRecipe(recipeId, lastView?.preview?.customRegistry);
            if (!checkRecipe(rec, createRecipeContext(lastView.preview, lastView.config), 'bill-set').canSchedule) return;
            await enqueueCampOp(
                { v: 1, op: 'bill-set', billId, recipeId, mode, targetAmount, enabled: true },
                `已添加自动化工单「${rec?.name || recipeId}」`,
            );
            return;
        }
        if (action === 'bill-toggle') {
            const billId = target.getAttribute('data-bill-id');
            const bill = lastView?.preview?.camp?.productionBills?.find(b => b.id === billId);
            if (!bill) return;
            const nextEnabled = bill.enabled === false;
            await enqueueCampOp(
                { v: 1, op: 'bill-set', billId: bill.id, recipeId: bill.recipeId, mode: bill.mode, targetAmount: bill.targetAmount || 10, enabled: nextEnabled },
                nextEnabled ? '工单已恢复执行' : '工单已暂停',
            );
            return;
        }
        if (action === 'bill-remove') {
            const billId = target.getAttribute('data-bill-id');
            if (!billId) return;
            await enqueueCampOp({ v: 1, op: 'bill-set', billId, remove: true }, '已移除自动化工单');
            return;
        }
        if (action === 'event-blueprint-pick') {
            const { eventId, candidateId } = target.dataset;
            await enqueueCampOp({ v: 1, op: 'event-blueprint-pick', eventId, candidateId }, '已领取蓝图');
            return;
        }
        if (action === 'bp-select-kind') {
            const kind = String(target.getAttribute('data-bp-kind') || 'custom_building');
            if (VALID_BLUEPRINT_KINDS.includes(kind)) {
                blueprintProposalKind = kind;
                renderCurrentView();
            }
            return;
        }
        if (action === 'bp-apply-preset') {
            const kind = String(target.getAttribute('data-bp-kind') || 'custom_building');
            const text = String(target.getAttribute('data-bp-text') || '');
            if (VALID_BLUEPRINT_KINDS.includes(kind)) blueprintProposalKind = kind;
            blueprintProposalText = text;
            renderCurrentView();
            return;
        }
        if (action === 'bp-open-story-hint') {
            const kind = String(target.getAttribute('data-bp-kind') || 'custom_building');
            const text = String(target.getAttribute('data-bp-text') || '');
            if (VALID_BLUEPRINT_KINDS.includes(kind)) blueprintProposalKind = kind;
            if (text) blueprintProposalText = text;
            activeTab = 'build';
            activeDrawer = 'blueprints';
            renderCurrentView();
            return;
        }
        if (action === 'bp-dismiss-story-hint') {
            dismissedStoryHintText = String(target.getAttribute('data-bp-text') || '');
            renderCurrentView();
            return;
        }
        if (action === 'bp-request-draft') {
            const textEl = root?.querySelector?.('[data-bp-proposal-input]');
            const proposal = String(textEl?.value ?? blueprintProposalText ?? '').trim();
            if (!proposal) {
                showToast('请填写改装设想', 'bad');
                return;
            }
            blueprintProposalText = proposal;
            wait();
            blueprintDraftState = { loading: true };
            renderCurrentView();
            const prev = lastView?.preview;
            const existingIds = Object.keys(prev?.customRegistry?.byId || {});
            const era = Number(prev?.era ?? prev?.tech?.era ?? prev?.camp?.era ?? 1) || 1;
            const res = await requestBlueprintDraft({
                proposalText: proposal,
                kind: blueprintProposalKind || 'custom_building',
                era,
                campSummary: prev?.brief || '',
                proposerName: getLeadName(prev),
                existingIds,
                globalObject: global,
            });
            blueprintDraftState = res.ok
                ? { loading: false, blueprint: res.blueprint, balanceReport: res.balanceReport, source: res.source, fallbackReason: res.fallbackReason || '', warnings: res.warnings || [] }
                : { loading: false, error: res.error || '起草蓝图失败' };
            renderCurrentView();
            return;
        }
        if (action === 'bp-remove-registered') {
            const blueprintId = target.getAttribute('data-blueprint-id');
            if (!blueprintId) return;
            const isBuilt = Object.values(lastView?.preview?.camp?.lots || {}).some(
                (l) => l?.building?.buildingId === blueprintId || l?.project?.buildingId === blueprintId,
            );
            if (isBuilt) {
                showToast('该自创蓝图当前已有已建或在建建筑，请先拆除后再移除', 'bad');
                return;
            }
            await enqueueCampOp({ v: 1, op: 'custom-blueprint-remove', blueprintId }, '已移除自创蓝图');
            return;
        }
        if (action === 'bp-save-personal') {
            const blueprintId = target.getAttribute('data-blueprint-id');
            const bp = lastView?.preview?.customRegistry?.byId?.[blueprintId] || null;
            if (!bp) return;
            const saved = saveToPersonalBlueprintLibrary(bp, getSafeLocalStorage());
            showToast(saved.ok ? `已收藏「${bp.name}」至个人废土图鉴库` : '收藏失败', saved.ok ? 'info' : 'bad');
            renderCurrentView();
            return;
        }
        if (action === 'bp-import-personal') {
            const blueprintId = target.getAttribute('data-blueprint-id');
            const lib = loadPersonalBlueprintLibrary(getSafeLocalStorage());
            const bp = lib.find((item) => item && item.id === blueprintId);
            if (!bp) return;
            await enqueueCampOp(
                { v: 1, op: 'custom-blueprint-register', kind: bp.kind || 'custom_building', blueprint: JSON.parse(JSON.stringify(bp)) },
                `已从个人图鉴库导入「${bp.name || bp.id}」`,
            );
            return;
        }
        if (action === 'bp-delete-personal') {
            const blueprintId = target.getAttribute('data-blueprint-id');
            if (!blueprintId) return;
            removeFromPersonalBlueprintLibrary(blueprintId, getSafeLocalStorage());
            showToast('已从个人废土图鉴库移除', 'info');
            renderCurrentView();
            return;
        }
        // Phase 3 & 4 战略交互委托
        if (action === 'tech-track-switch') {
            const tr = String(target.getAttribute('data-track') || 'engineering');
            if (TECH_TRACKS.includes(tr)) {
                activeTechTrack = tr;
                renderCurrentView();
            }
            return;
        }
        if (action === 'tech-start') {
            const techId = target.getAttribute('data-tech-id');
            if (!techId) return;
            await enqueueCampOp({ v: 1, op: 'tech-start', techId }, '已开始研发该科技项目');
            return;
        }
        if (action === 'zeitgeist-pick') {
            const routeId = target.getAttribute('data-route-id');
            if (!routeId) return;
            const routeName = ZEITGEIST_ROUTES[routeId]?.name || routeId;
            await enqueueCampOp({ v: 1, op: 'zeitgeist-pick', routeId }, `营地思潮已永久确立为「${routeName}」`);
            return;
        }
        if (action === 'relic-reverse') {
            const relicId = target.getAttribute('data-relic-id') || undefined;
            const targetTechId = target.getAttribute('data-target-tech-id') || lastView?.preview?.tech?.activeTechId || undefined;
            await enqueueCampOp(
                { v: 1, op: 'relic-reverse', ...(relicId ? { relicId } : {}), ...(targetTechId ? { targetTechId } : {}), mode: 'research_boost' },
                '遗物逆向解析完成，大幅推进科研进度',
            );
            return;
        }
        if (action === 'strategy-subtab') {
            const sub = String(target.getAttribute('data-subtab') || 'outposts');
            if (['outposts', 'diplomacy', 'megaproject'].includes(sub)) {
                activeStrategySubTab = sub;
                renderCurrentView();
            }
            return;
        }
        if (action === 'diplomacy-select') {
            const sid = String(target.getAttribute('data-settlement-id') || 'rust_caravan');
            if (WASTELAND_SETTLEMENTS[sid]) {
                activeDiplomacySettlementId = sid;
                renderCurrentView();
            }
            return;
        }
        if (action === 'vehicle-repair') {
            await enqueueCampOp({ v: 1, op: 'vehicle-repair', condition: 100 }, '废土改装越野车已修复，解锁中远环探索与前哨建站');
            return;
        }
        if (action === 'vehicle-mod-install') {
            const modId = target.getAttribute('data-mod-id');
            if (!modId) return;
            const mName = VEHICLE_MOD_CATALOG[modId]?.name || modId;
            await enqueueCampOp({ v: 1, op: 'vehicle-mod-install', modId }, `已为载具加装「${mName}」`);
            return;
        }
        if (action === 'outpost-establish') {
            const nodeId = target.getAttribute('data-node-id');
            const kind = target.getAttribute('data-kind') || undefined;
            if (!nodeId) return;
            await enqueueCampOp({ v: 1, op: 'outpost-establish', nodeId, ...(kind ? { kind } : {}) }, '外围前哨站建立完成，已开启补给线');
            return;
        }
        if (action === 'outpost-convoy-toggle') {
            const outpostId = target.getAttribute('data-outpost-id');
            const enabled = target.getAttribute('data-enabled') === '1';
            if (!outpostId) return;
            await enqueueCampOp({ v: 1, op: 'outpost-convoy', outpostId, enabled }, enabled ? '已恢复前哨补给车队发车' : '已暂停前哨补给车队');
            return;
        }
        if (action === 'outpost-convoy-escort') {
            const outpostId = target.getAttribute('data-outpost-id');
            const escortLevel = Math.max(0, Math.min(3, Number(target.getAttribute('data-escort')) || 0));
            if (!outpostId) return;
            await enqueueCampOp({ v: 1, op: 'outpost-convoy', outpostId, escortLevel }, `已调整补给线护航等级至 Lv.${escortLevel}`);
            return;
        }
        if (action === 'open-hero-bag' || action === 'open-hero-deck') {
            const bag = action === 'open-hero-bag';
            wait(bag ? '正在打开背包…' : '正在打开卡组…');
            const result = await (bag ? onOpenHeroBag() : onOpenHeroDeck());
            if (result?.ok === false) showToast(result.message || (bag ? '背包暂时无法打开' : '卡组暂时无法打开'), 'bad');
            return;
        }
        if (action === 'settlement-sell-keepsake') {
            const settlementId = target.getAttribute('data-settlement-id');
            const keepsakeId = target.getAttribute('data-keepsake-id');
            const keepsakeName = target.getAttribute('data-keepsake-name') || '战利品杂物';
            const rarity = target.getAttribute('data-keepsake-rarity') || 'common';
            const junk = target.getAttribute('data-keepsake-junk') === '1';
            if (!settlementId || !keepsakeId || typeof onSellKeepsakeToSettlement !== 'function') return;
            wait();
            const res = await onSellKeepsakeToSettlement({
                settlementId,
                keepsake: { lootId: keepsakeId, itemId: keepsakeId, name: keepsakeName, rarity, junk },
            });
            if (res && res.ok !== false) {
                showToast(`已将「${keepsakeName}」售予行商，获得 ${res.totalScrip || ''} 废土信用券`, 'good');
                await refresh({ force: true });
            } else {
                showToast(res?.message || res?.reason || '出售杂物失败', 'bad');
            }
            return;
        }
        if (action === 'settlement-trade') {
            const settlementId = target.getAttribute('data-settlement-id');
            const tradeAction = target.getAttribute('data-trade-action') || 'buy';
            const resource = target.getAttribute('data-resource');
            const quantity = Math.max(1, Number(target.getAttribute('data-qty')) || 1);
            if (!settlementId || !resource) return;
            await enqueueCampOp(
                { v: 1, op: 'settlement-trade', settlementId, action: tradeAction, resource, quantity },
                tradeAction === 'buy' ? `已购入 ${quantity} 份物资` : `已售出 ${quantity} 份物资换取信用券`,
            );
            return;
        }
        if (action === 'settlement-contract-accept') {
            const settlementId = target.getAttribute('data-settlement-id');
            const resource = target.getAttribute('data-resource');
            const quantity = Math.max(1, Number(target.getAttribute('data-qty')) || 5);
            if (!settlementId || !resource) return;
            await enqueueCampOp(
                { v: 1, op: 'settlement-contract-accept', settlementId, resource, quantity },
                '已承接聚落物资委托合同',
            );
            return;
        }
        if (action === 'settlement-contract-fulfill') {
            const contractId = target.getAttribute('data-contract-id');
            if (!contractId) return;
            await enqueueCampOp({ v: 1, op: 'settlement-contract-fulfill', contractId }, '已交付合同并领取报酬与声望');
            return;
        }
        if (action === 'settlement-diplomacy') {
            const settlementId = target.getAttribute('data-settlement-id');
            const dipAction = target.getAttribute('data-dip-action');
            if (!settlementId || !dipAction) return;
            await enqueueCampOp({ v: 1, op: 'settlement-diplomacy', settlementId, action: dipAction }, '聚落外交行动已生效');
            return;
        }
        if (action === 'council-vote') {
            const issueId = target.getAttribute('data-issue-id') || undefined;
            const choiceId = target.getAttribute('data-choice-id');
            if (!choiceId) return;
            await enqueueCampOp({ v: 1, op: 'council-vote', ...(issueId ? { issueId } : {}), choiceId }, '营火议事表决已落定');
            return;
        }
        if (action === 'megaproject-select') {
            const megaprojectId = target.getAttribute('data-mp-id');
            if (!megaprojectId) return;
            const mpName = getMegaprojectDef(megaprojectId)?.name || megaprojectId;
            await enqueueCampOp({ v: 1, op: 'megaproject-select', megaprojectId }, `已立项「${mpName}」`);
            return;
        }
        if (action === 'megaproject-contribute') {
            const megaprojectId = target.getAttribute('data-mp-id');
            const stageIndex = Number(target.getAttribute('data-stage-index')) || 0;
            if (!megaprojectId) return;
            await enqueueCampOp({ v: 1, op: 'megaproject-contribute', megaprojectId, stageIndex }, '已向奇迹工程投入本阶段物料');
            return;
        }
        if (action === 'megaproject-crisis-resolve') {
            const crisisId = target.getAttribute('data-crisis-id');
            if (!crisisId) return;
            await enqueueCampOp({ v: 1, op: 'megaproject-crisis-resolve', crisisId, outcome: 'victory' }, '终局危机已成功化解');
            return;
        }
        if (action === 'endless-toggle') {
            const enabled = target.getAttribute('data-enabled') !== '0';
            await enqueueCampOp({ v: 1, op: 'endless-toggle', enabled }, enabled ? '已切入无尽沙盒建设模式' : '已退出无尽沙盒模式');
            return;
        }
        if (action === 'armory-forge') {
            const gearId = target.getAttribute('data-gear-id');
            if (!gearId) return;
            const state = lastView?.preview;
            if (!canForgeArmoryGear(state?.camp, lastView?.config, gearId, { state, allowDuplicate: true }).ok) return;
            await enqueueCampOp({ v: 1, op: 'armory-forge', gearId, allowDuplicate: true }, '');
            return;
        }
        if (action === 'armory-repair' || action === 'armory-dismantle') {
            const instanceId = target.getAttribute('data-instance-id');
            if (!instanceId || target.disabled) return;
            await enqueueCampOp({ v: 1, op: action, instanceId }, action === 'armory-repair' ? '' : '已拆解');
            return;
        }

        if (action === 'building-use') {
            const lotId = target.getAttribute('data-lot-id') || selectedLotId || '';
            const actionId = target.getAttribute('data-use-id') || '';
            if (!lotId || !actionId) return;
            const preview = lastView?.preview;
            if (isLeadAway(preview)) {
                showToast(`${getLeadName(preview)}正在外出探险`, 'bad');
                return;
            }
            const busyMsg = getLeadBusyBuildingUseMessage(preview);
            if (busyMsg) {
                showToast(busyMsg, 'info');
                return;
            }
            const useView = getBuildingUseView(preview, lastView?.config, lotId, { dayMs: clockSync.getDayMs() });
            const act = useView?.actions?.find((a) => a.id === actionId);
            if (!act) return;
            if (['test_water', 'inspect_soil', 'check_bunks', 'patrol_wall', 'tower_lookout'].includes(actionId) && preview && !preview.threat?.active) {
                wait();
                await materializeThreatPlanIfMissing(lastView);
            }
            const jobId = `job_use_${lotId}_${actionId}_${Date.now().toString(36).slice(-4)}`;
            const res = await enqueueCampOp({
                v: 1,
                op: 'camp-work-start',
                kind: 'building-use',
                targetId: `${lotId}:${actionId}`,
                jobId,
            }, '');
            if (res?.ok !== false) {
                kickstartRealtimeClockAnchor(lastView);
                const pos = resolveLotMapCoords(lotId, lastView?.preview?.camp);
                if (pos && mapViewMode === 'oil') {
                    activeLeadBuildingUseTaskId = jobId;
                    roaming.dispatchToTask({
                        taskId: jobId,
                        actorIds: ['lead'],
                        survivorsById: lastView?.preview?.survivors?.byId || {},
                        targetX: pos.x,
                        targetY: Math.min(82, pos.y + 5),
                        phase: 'building-use',
                        walkBubbles: { lead: `前往${act.label}…` },
                        arriveBubbles: { lead: `▶ ${act.label}…` },
                        faceX: pos.x,
                    });
                }
                showToast(`开始「${act.label}」· 剩余：${act.timing.realText}`, 'info');
            }
            return;
        }
        if (action === 'inspect-threat-trace') {
            const busyMsg = getLeadBusyBuildingUseMessage(lastView?.preview);
            if (busyMsg) {
                showToast(busyMsg, 'info');
                return;
            }
            const traceId = target.getAttribute('data-trace-id') || '';
            const clueKey = target.getAttribute('data-clue-key') || '';
            const label = target.getAttribute('data-trace-label') || '异常痕迹';
            const sourceName = target.getAttribute('data-trace-source') || '现场勘查';
            const clueText = target.getAttribute('data-trace-text') || '发现迫近危机的蛛丝马迹。';
            if (!traceId || !clueKey) return;
            wait('正在勘查…');
            if (lastView?.preview && !lastView.preview.threat?.active) {
                await materializeThreatPlanIfMissing(lastView);
            }
            {
                const thrId = lastView?.preview?.threat?.active?.id || target.getAttribute('data-threat-id') || '';
                if (!thrId) return;
                const res = await enqueueCampOp({
                    v: 1,
                    op: 'threat-clue',
                    threatId: thrId,
                    channel: 'field-trace',
                    clueKey,
                    sourceName,
                    text: clueText,
                }, '');
                if (!res.ok) return;
                const thr = lastView?.preview?.threat?.active;
                activeClueNotice = {
                    title: `威胁线索 ${thr?.intelLevel || 1}/${thr?.maxIntel || 3}`,
                    markerLabel: label,
                    discoveryText: clueText,
                    nextHint: thr && thr.intelLevel >= thr.maxIntel
                        ? '已拼合全部线索，可前往「布防图纸」查看针对工事。'
                        : '继续排查营内设施、询问同伴或留意其余分区异常。',
                    unlockedExpedition: null,
                };
                renderCurrentView();
            }
            return;
        }

        if (action === 'open-supply-remedy') {
            const resId = target.getAttribute('data-resource-id') || '';
            supplyRemedyResId = supplyRemedyResId === resId ? null : resId;
            renderCurrentView();
            return;
        }
        if (action === 'toggle-drawer') {
            activeTab = 'build';
            const metric = target.getAttribute('data-camp-metric') || '';
            if ((metric === 'power-grid' || metric === 'thermal') && target.getAttribute('data-zero-grid') === '1') {
                showToast('电网未接入', 'info');
            }
            const nextTab = normalizeDrawerTab(target.getAttribute('data-drawer')) || 'lot';
            activeDrawer = activeDrawer === nextTab ? null : nextTab;
            renderCurrentView();
            return;
        }
        if (action === 'open-strategy-diplomacy') {
            activeTab = 'build';
            activeDrawer = 'strategy';
            activeStrategySubTab = 'diplomacy';
            renderCurrentView();
            return;
        }
        if (action === 'open-drawer') {
            activeDrawer = normalizeDrawerTab(target.getAttribute('data-drawer')) || 'lot';
            const lotHint = target.getAttribute('data-lot-id');
            if (lotHint) selectedLotId = lotHint;
            renderCurrentView();
            return;
        }
        if (action === 'close-drawer') {
            activeDrawer = null;
            renderCurrentView();
            return;
        }
        if (action === 'switch-map-mode' || action === 'open-build-blueprint') {
            const nextMode = action === 'open-build-blueprint'
                ? (activeTab === 'build' && mapViewMode === 'desk' ? 'oil' : 'desk')
                : (target.getAttribute('data-mode') === 'desk' ? 'desk' : 'oil');
            if (action === 'open-build-blueprint') activeTab = 'build';
            if (nextMode !== mapViewMode || action === 'open-build-blueprint') {
                mapViewMode = nextMode;
                const hasUrgentThreatDrawerItems = listPendingRaids(lastView?.preview).some((r) => r && (r.status === 'pending' || r.status === 'in-combat' || r.status === 'active'))
                    || (Array.isArray(lastView?.preview?.camp?.incidents) && lastView.preview.camp.incidents.some((i) => i && i.status === 'active'));
                if (mapViewMode === 'oil' && activeDrawer === 'threat' && !hasUrgentThreatDrawerItems) activeDrawer = null;
                renderCurrentView();
            }
            return;
        }
        if (action === 'switch-zone') {
            const nextZoneId = target.getAttribute('data-zone-id') || 'kiln_yard';
            if (nextZoneId !== activeZoneId) {
                // 主角外出探险时允许自由切换分区视角（远程巡看并调度留守人员施工/升级），仅在营内正操作设施或处理事件时锁定切区
                const busyLock = mapViewMode === 'oil' ? getProtagonistBusyLock(lastView?.preview) : null;
                if (busyLock && busyLock.kind !== 'expedition') {
                    showToast(busyLock.message, 'info');
                    return;
                }
                switchToZone(nextZoneId);
            }
            return;
        }
        if (action === 'walk-portal') {
            const busyLock = mapViewMode === 'oil' ? getProtagonistBusyLock(lastView?.preview) : null;
            if (busyLock && busyLock.kind !== 'expedition') {
                const toZoneHint = target.getAttribute('data-to-zone') || '';
                const isExtHint = target.getAttribute('data-is-external') === '1' || toZoneHint === EXTERNAL_EXPEDITION_ZONE_ID;
                showToast(isExtHint && busyLock.kind !== 'station' ? '主角正在忙，无法进行探索' : busyLock.message, 'info');
                return;
            }
            const toZone = target.getAttribute('data-to-zone') || '';
            const isExt = target.getAttribute('data-is-external') === '1' || toZone === EXTERNAL_EXPEDITION_ZONE_ID;
            const px = Number(target.getAttribute('data-portal-x')) || 50;
            const py = Number(target.getAttribute('data-portal-y')) || 50;
            const spawnX = Number(target.getAttribute('data-spawn-x'));
            const spawnY = Number(target.getAttribute('data-spawn-y'));
            const arriveFn = () => {
                if (isExt) {
                    activeTab = 'expedition';
                    renderCurrentView();
                } else {
                    switchToZone(toZone, {
                        spawnX: Number.isFinite(spawnX) ? spawnX : null,
                        spawnY: Number.isFinite(spawnY) ? spawnY : null,
                    });
                }
            };
            if (mapViewMode === 'oil' && !isLeadAway(lastView?.preview)) {
                spawnWalkRipple(px, py);
                const mv = roaming.moveLeadTo(px, py, { ignoreBounds: true, arriveThreshold: 8, onArrive: arriveFn });
                if (!mv.ok) arriveFn();
            } else {
                arriveFn();
            }
            return;
        }
        if (action === 'inspect-clue') {
            const busyMsg = getLeadBusyBuildingUseMessage(lastView?.preview);
            if (busyMsg) {
                showToast(busyMsg, 'info');
                return;
            }
            const questId = target.getAttribute('data-quest-id') || '';
            const stepId = target.getAttribute('data-step-id') || '';
            if (!questId) return;
            wait('正在勘查…');
            {
                const beforeQuest = lastView?.preview?.quests?.byId?.[questId];
                const beforeStep = beforeQuest?.steps?.find((s) => s.id === stepId) || beforeQuest?.steps?.[beforeQuest?.currentStepIndex || 0];
                const res = await enqueueCampOp({ v: 1, op: 'quest-step', questId, stepId });
                if (!res.ok) return;
                const afterQuest = lastView?.preview?.quests?.byId?.[questId];
                const nextStep = afterQuest?.status === 'active' ? afterQuest.steps?.[afterQuest.currentStepIndex] : null;
                activeClueNotice = {
                    title: afterQuest?.title || beforeQuest?.title || '现场勘查',
                    markerLabel: beforeStep?.markerLabel || '发现线索',
                    discoveryText: beforeStep?.discoveryText || '发现关键痕迹。',
                    nextHint: nextStep ? nextStep.hint : '',
                    unlockedExpedition: afterQuest?.status === 'expedition_unlocked' ? afterQuest.expeditionDest : null,
                };
                renderCurrentView();
            }
            return;
        }
        if (action === 'dismiss-clue-notice') {
            triggerPanelReportStampClose(target, () => {
                activeClueNotice = null;
                renderCurrentView();
            });
            return;
        }
        if (action === 'dismiss-region-discovery') {
            triggerPanelReportStampClose(target, () => {
                activeRegionDiscoveryModal = null;
                renderCurrentView();
            });
            return;
        }
        if (action === 'region-discovery-go-expedition') {
            activeRegionDiscoveryModal = null;
            activeTab = 'expedition';
            renderCurrentView();
            return;
        }
        if (action === 'replay-onboarding-guide') {
            const guide = ensureOnboardingGuide();
            if (guide) {
                guide.start({ force: true, scopeKey: resolveRtScopeKey(lastView) });
            }
            return;
        }
        if (action === 'clue-go-expedition') {
            activeClueNotice = null;
            activeTab = 'expedition';
            renderCurrentView();
            return;
        }
        if (action === 'zone-expand') {
            const zoneId = target.getAttribute('data-zone-id') || '';
            const parentZoneId = target.getAttribute('data-parent-zone') || activeZoneId;
            const edge = target.getAttribute('data-edge') || 'east';
            const biome = target.getAttribute('data-biome') || 'wall';
            const name = target.getAttribute('data-name') || '';
            const shortName = target.getAttribute('data-short-name') || '';
            if (!zoneId) return;
            const op = { v: 1, op: 'zone-expand', zoneId, parentZoneId, edge, biome };
            if (name) op.name = name;
            if (shortName) op.shortName = shortName;
            const res = await enqueueCampOp(op, `已打通新分区：${name || zoneId}`);
            if (res.ok) {
                switchToZone(zoneId);
            }
            return;
        }
        if (action === 'camp-intrigue-action') {
            const state = lastView?.preview;
            if (!state || target.disabled) return;
            const { targetId, clueId, intrigueAction } = target.dataset;
            if (intrigueAction === 'audit') {
                if (activeDrawer !== 'quests' || interactState) return;
            } else if (!targetId || targetId !== interactState?.targetId) return;
            if (isProtagonistAway(state) || getProtagonistBusyLock(state) || !Object.hasOwn(INTRIGUE_LABELS, intrigueAction)) return;
            if (targetId && interactionLocked(state, state.survivors.byId[targetId])) return;
            // 确认只属于当前按钮，移焦、切页或快照刷新后即失效。
            if (intrigueAction === 'execute' && !target.hasAttribute('data-confirm')) {
                target.focus({ preventScroll: true });
                target.dataset.confirm = '1';
                target.textContent = `确认${INTRIGUE_LABELS.execute}`;
                target.addEventListener('blur', () => {
                    target.removeAttribute('data-confirm');
                    target.textContent = INTRIGUE_LABELS.execute;
                }, { once: true });
                return;
            }
            const op = { v: 1, op: action, action: intrigueAction, ...(intrigueAction === 'audit' ? { clueId } : { targetId }) };
            const result = await enqueueCampOp(op);
            if (result.ok && ['expel', 'execute'].includes(intrigueAction) && interactState?.targetId === targetId) {
                interactState = null;
                renderCurrentView();
            }
            return;
        }
        if (action === 'camp-case-resolve') {
            const preview = lastView?.preview;
            const { caseId, resolution } = target.dataset;
            if (target.disabled || activeDrawer !== 'quests' || interactState || !preview || isProtagonistAway(preview)
                || getProtagonistBusyLock(preview) || !CASE_RESOLUTIONS.includes(resolution)
                || !listCampCaseViews(preview).some(item => item.id === caseId && item.status === 'ready')) return;
            await enqueueCampOp({ v: 1, op: action, caseId, resolution }, CASE_LABELS[resolution]);
            return;
        }
        if (action === 'open-homestead-item') {
            const hsKind = target.getAttribute('data-hs-kind') || 'bed';
            const hsId = target.getAttribute('data-hs-id') || '';
            const hx = Number(target.getAttribute('data-hs-x')) || 50;
            const hy = Number(target.getAttribute('data-hs-y')) || 55;
            if (!hsId) return;
            const openFn = () => {
                selectedHomesteadItem = { kind: hsKind, id: hsId };
                activeDrawer = 'homestead';
                renderCurrentView();
            };
            const leadBusyLock = getProtagonistBusyLock(lastView?.preview);
            if (mapViewMode === 'oil' && leadBusyLock?.kind === 'station') {
                showToast(leadBusyLock.message, 'info');
                return;
            }
            if (mapViewMode === 'oil' && !leadBusyLock) {
                spawnWalkRipple(hx, hy);
                const mv = roaming.moveLeadTo(hx, hy, { arriveThreshold: 11, onArrive: openFn });
                if (!mv.ok) openFn();
            } else {
                openFn();
            }
            return;
        }
        if (action === 'homestead-act') {
            const hsAction = target.getAttribute('data-hs-action') || '';
            const isDeskFortify = mapViewMode === 'desk' && (hsAction === 'tarp' || hsAction === 'fence' || hsAction === 'guard-pen');
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock && !isDeskFortify) {
                showToast(
                    busyLock.kind === 'expedition'
                        ? `${getLeadName(lastView?.preview)}正在外出探险，暂无法亲自打理农牧（可在布防图安排棚布/刺栅防线）`
                        : busyLock.message,
                    busyLock.kind === 'expedition' ? 'bad' : 'info',
                );
                return;
            }
            const targetId = target.getAttribute('data-target-id') || '';
            const itemId = target.getAttribute('data-item-id') || '';
            if (!hsAction || !targetId) return;
            const op = { v: 1, op: 'homestead-action', action: hsAction, targetId };
            if (itemId) op.itemId = itemId;
            await enqueueCampOp(op, '农牧照料完成');
            return;
        }
        if (action === 'open-desk-threat') {
            const hud = getThreatHudView(lastView?.preview);
            if (hud?.arrived) {
                manualThreatModalOpen = true;
                renderCurrentView();
                return;
            }
            activeTab = 'build';
            commandDesk = hud ? { threatId: hud.id, zoneKey: null, returnMode: mapViewMode } : null;
            mapViewMode = 'desk';
            activeDrawer = hud ? null : 'threat';
            renderCurrentView();
            return;
        }
        if (action === 'exit-command') {
            exitCommandDesk();
            return;
        }
        if (commandDesk && action === 'command-zone') {
            commandDesk.zoneKey = target.getAttribute('data-zone-key') || null;
            renderCurrentView();
            return;
        }
        if (commandDesk && action === 'command-stance') {
            await enqueueCampOp({ v: 1, op: 'camp-defense-plan', action: 'set-stance', stance: target.getAttribute('data-stance') });
            return;
        }
        if (commandDesk?.zoneKey && action === 'command-guard') {
            const survivorId = target.getAttribute('data-survivor-id');
            await enqueueCampOp({ v: 1, op: 'camp-defense-plan', zoneKey: commandDesk.zoneKey,
                ...(survivorId ? { action: 'assign-zone', survivorId } : { action: 'unassign-zone' }) });
            return;
        }
        if (action === 'open-desk-lot') {
            const lotHint = target.getAttribute('data-lot-id') || '';
            const buildingHint = target.getAttribute('data-building-id') || '';
            const remedyKind = target.getAttribute('data-remedy-kind') || '';
            const camp = lastView?.preview?.camp;
            const config = lastView?.config;
            const bDefs = getBuildingDefsMap(config);
            const targetBDef = buildingHint ? bDefs.get(buildingHint) : null;
            const isBuildRemedy = remedyKind === 'build' || remedyKind === 'gap';
            const canBuildOnLot = (lot) => {
                if (!lot || !lot.unlocked || lot.building || lot.project) return false;
                if (!targetBDef) return true;
                if (targetBDef.ring != null && targetBDef.ring !== lot.ring) return false;
                const biome = lot.biome || getZoneById(lastView?.preview, lot.zoneId || activeZoneId)?.biome || 'yard';
                return isBuildingAllowedInBiome(biome, targetBDef).ok;
            };
            let resolvedLot = lotHint && camp?.lots?.[lotHint] ? camp.lots[lotHint] : null;
            if (isBuildRemedy && (!resolvedLot || !canBuildOnLot(resolvedLot))) {
                const fallbackLot = Object.values(camp?.lots || {}).find((l) => canBuildOnLot(l)) || null;
                if (fallbackLot) {
                    resolvedLot = fallbackLot;
                } else {
                    supplyRemedyResId = null;
                    highlightedBuildId = null;
                    showToast(`当前暂无可修建${targetBDef ? `「${targetBDef.name}」` : '该设施'}的空置地块，请先解锁外环或拆除旧设施`, 'bad');
                    renderCurrentView();
                    return;
                }
            }
            if (resolvedLot) {
                selectedLotId = resolvedLot.id;
                if (resolvedLot.zoneId) activeZoneId = resolvedLot.zoneId;
            } else if (lotHint) {
                selectedLotId = lotHint;
            }
            highlightedBuildId = buildingHint || null;
            supplyRemedyResId = null;
            mapViewMode = 'desk';
            activeDrawer = 'lot';
            renderCurrentView();
            return;
        }
        if (action === 'dismiss-offline-banner') {
            offlineCatchupBanner = '';
            renderCurrentView();
            return;
        }
        if (action === 'set-realtime-day-ms') {
            const nextMs = Number(target.getAttribute('data-day-ms'));
            if (Number.isFinite(nextMs) && nextMs >= 60000) {
                clockSync.setDayMs(nextMs);
                showToast(`已切换现游比例：${Math.round(nextMs / 60000)} 分钟 = 1 游戏日`, 'info');
                renderCurrentView();
            }
            return;
        }
        if (action === 'focus-wounded-member') {
            const members = Object.values(lastView?.preview?.survivors?.byId || {})
                .filter((s) => s && s.status === 'member' && (Number(s.injury) || 0) >= 45)
                .sort((a, b) => (Number(b.injury) || 0) - (Number(a.injury) || 0));
            const targetId = members[0]?.id || target.getAttribute('data-survivor-id') || null;
            if (targetId) {
                selectedSurvivorId = targetId;
            }
            activeTab = 'survivors';
            renderCurrentView();
            if (members[0]) {
                showToast(`已定位最重伤成员「${members[0].name || members[0].id}」（伤势 ${Math.round(Number(members[0].injury) || 0)}%），可立即消耗药品救治`, 'info');
            }
            return;
        }
        if (action === 'quick-assign-builder') {
            const campNow = lastView?.preview?.camp;
            const lotId = target.getAttribute('data-lot-id') || '';
            const lot = lotId ? campNow?.lots?.[lotId] : null;
            if (!campNow || !lot || !lot.project || lot.project.status !== 'building') {
                showToast('当前未找到缺人的在建工程', 'info');
                return;
            }
            const bDefsMap = getBuildingDefsMap(lastView?.config || {}, lastView?.preview?.customRegistry || null);
            const projLabel = bDefsMap.get(lot.project.buildingId)?.name || lot.label || lotId;
            const picked = pickQuickBuilderCandidate(lastView?.preview, lastView?.config, lotId);
            if (!picked?.survivor) {
                activeTab = 'build';
                selectedLotId = lotId;
                activeDrawer = 'lot';
                renderCurrentView();
                showToast(`暂无空闲或富余产线健康人手，已打开「${projLabel}」地块面板供手动调配`, 'bad');
                return;
            }
            const sName = picked.survivor.name || (picked.survivor.id === 'lead' ? '营长' : picked.survivor.id);
            const toastMsg = picked.fromPost
                ? `已从「${picked.fromLabel}」急调「${sName}」顶上「${projLabel}」施工，工期已启动`
                : `已急派空闲成员「${sName}」前往「${projLabel}」施工，工期已启动`;
            const res = await enqueueCampOp({ v: 1, op: 'assign', survivorId: picked.survivor.id, post: `build:${lotId}` }, toastMsg);
            if (res?.ok !== false) {
                kickstartRealtimeClockAnchor(lastView);
            }
            return;
        }
        if (action === 'quick-repair-damaged') {
            const campNow = lastView?.preview?.camp;
            if (!campNow) {
                showToast('营地快照尚未就绪', 'bad');
                return;
            }
            const damagedList = listDamagedCampLots(campNow, 70);
            if (damagedList.length === 0) {
                showToast('当前无耐久低于 70% 的受损设施', 'info');
                return;
            }
            const isLotRepairing = (c, lotId) => (c?.workQueue || []).some(
                (j) => j && j.status === 'running' && j.kind === 'repair' && j.targetId === lotId,
            );
            const candidates = damagedList.filter((l) => !isLotRepairing(campNow, l.id));
            if (candidates.length === 0) {
                showToast(`全部 ${damagedList.length} 座受损设施均已在抢修队列中`, 'info');
                return;
            }
            let queuedCount = 0;
            let lastFailReason = '';
            let lastFailMsg = '';
            for (const lot of candidates) {
                const latestCamp = lastView?.preview?.camp || campNow;
                if (isLotRepairing(latestCamp, lot.id)) continue;
                const res = await enqueueCampOp({
                    v: 1,
                    op: 'camp-work-start',
                    kind: 'repair',
                    targetId: lot.id,
                    jobId: `job_repair_${lot.id}_${Date.now().toString(36).slice(-4)}_${queuedCount}`,
                }, '', { silentError: true });
                if (res?.ok !== false) {
                    queuedCount += 1;
                } else {
                    lastFailReason = String(res?.reason || '');
                    lastFailMsg = String(res?.message || '');
                    break;
                }
            }
            if (queuedCount > 0) {
                kickstartRealtimeClockAnchor(lastView);
                const remaining = candidates.length - queuedCount;
                const msg = remaining > 0 && (lastFailReason === 'insufficient-resources' || /木|铁|物资/.test(lastFailMsg))
                    ? `已排入 ${queuedCount} 座受损设施抢修，其余因物资不足暂缓（需木材 2 废铁 1 或木材 4 应急木修）`
                    : `已排入 ${queuedCount} 座受损设施抢修`;
                renderCurrentView();
                showToast(msg, 'info');
            } else {
                const isMatShort = lastFailReason === 'insufficient-resources' || /木|铁|物资/.test(lastFailMsg);
                showToast(
                    isMatShort
                        ? '物资不足（需木材 2 废铁 1 或木材 4 应急木修）'
                        : (lastFailMsg || '当前物资或队列暂无法安排抢修'),
                    'bad',
                );
            }
            return;
        }
        if (action === 'start-camp-work') {
            const kind = target.getAttribute('data-work-kind') || '';
            const targetId = target.getAttribute('data-target-id') || '';
            const directRepair = kind === 'repair' && target.getAttribute('data-direct-repair') === '1';
            if (!kind || !targetId) return;
            if (mapViewMode !== 'desk' && !directRepair) {
                mapViewMode = 'desk';
                activeDrawer = kind === 'repair' ? 'lot' : 'threat';
                showToast('设施修缮与反制布防需在「布防图纸」界面安排，已为你切至图纸台', 'info');
                renderCurrentView();
                return;
            }
            const preview = lastView?.preview;
            if (kind === 'recon' && preview && !preview.threat?.active) {
                wait();
                await materializeThreatPlanIfMissing(lastView);
            }
            const freshPreview = lastView?.preview || preview;
            const resolvedTargetId = kind === 'recon'
                ? (freshPreview?.threat?.active?.id || targetId)
                : targetId;
            const activeLead = freshPreview?.survivors?.byId?.lead;
            const res = await enqueueCampOp({
                v: 1,
                op: 'camp-work-start',
                kind,
                targetId: resolvedTargetId,
                ...(kind === 'prep' && commandDesk?.zoneKey ? { zoneKey: commandDesk.zoneKey } : {}),
                jobId: `job_${kind}_${resolvedTargetId}_${Date.now().toString(36).slice(-4)}`,
                ...(kind === 'recon' ? { actorName: activeLead?.name || '营地斥候' } : {}),
            }, '');
            if (res?.ok !== false) {
                kickstartRealtimeClockAnchor(lastView);
                if (!commandDesk) showToast(kind === 'recon' ? '外围侦查中' : (kind === 'repair' ? '设施抢修中' : '筹备已安排'), 'info');
            }
            return;
        }
        if (action === 'dismiss-threat-arrival-modal' || action === 'defer-threat-arrival-modal') {
            const modalKey = target.getAttribute('data-threat-modal-key') || '';
            if (modalKey) dismissedThreatModalKeys.add(modalKey);
            manualThreatModalOpen = false;
            if (action === 'defer-threat-arrival-modal') {
                activeTab = 'build';
                mapViewMode = 'desk';
                activeDrawer = 'threat';
            }
            renderCurrentView();
            return;
        }
        if (action === 'open-threat-arrival-modal') {
            manualThreatModalOpen = true;
            renderCurrentView();
            return;
        }
        if (action === 'encounter-threat') {
            if (target.getAttribute('data-from-arrival-modal') === '1') {
                const mk = target.getAttribute('data-threat-modal-key') || '';
                if (mk) dismissedThreatModalKeys.add(mk);
                manualThreatModalOpen = false;
            }
            if (lastView?.preview && !lastView.preview.threat?.active) {
                wait('正在查探敌情…');
                await materializeThreatPlanIfMissing(lastView);
            }
            const preview = lastView?.preview;
            const activeThreat = preview?.threat?.active;
            if (!activeThreat) return;
            // 按钮文案带「（未侦明 · 可能直接判定）」提示，弹窗副标题只取动作本身，避免整段重复
            const btnLabel = String(target.textContent || '直面遭遇').trim().replace(/（[^）]*）$/, '').trim() || '直面遭遇';
            // 0/N 迷雾「直面遭遇」：点击后才按真实威胁类型分流——战斗型进伏击战，天灾型走抗灾应对，事前绝不剧透！
            if (activeThreat.isCombatThreat && typeof onStartLocalCombat === 'function') {
                const busyMsg = getLeadBusyBuildingUseMessage(preview);
                if (busyMsg) {
                    showToast(busyMsg, 'info');
                    return;
                }
                if (eventRunner?.isProtagonistBusy?.()) {
                    showToast('主角正忙于营地事务，可先凭现有防线硬扛', 'bad');
                    return;
                }
                const tacticalPackage = buildCombatTacticalPackage(activeThreat, preview?.camp, {
                    state: preview,
                    day: Number(preview?.clock?.day || preview?.camp?.day || 1),
                    difficulty: preview?.startConfig?.difficulty || preview?.meta?.difficulty || preview?.camp?.difficulty || 'standard',
                });
                wait('准备迎战…');
                await onStartLocalCombat({
                    kind: 'raid',
                    combatId: `threat_${activeThreat.id}_${Date.now().toString(36).slice(-4)}`,
                    threatId: activeThreat.id,
                    encounterTitle: activeThreat.title,
                    enemyName: activeThreat.title,
                    threat: activeThreat.severity || 24,
                    tacticalPackage,
                });
            } else {
                const res = await enqueueCampOp({
                    v: 1,
                    op: 'threat-resolve',
                    threatId: activeThreat.id,
                    mode: 'check',
                }, '');
                if (res?.ok !== false) {
                    const lastRec = lastView?.preview?.threat?.lastResolution;
                    if (lastRec && lastRec.id === activeThreat.id) {
                        resolvedEventOutcome = buildThreatOutcomeModal(lastRec, btnLabel);
                        renderCurrentView();
                    } else {
                        showToast('已完成压境危机应对', 'info');
                    }
                }
            }
            return;
        }
        if (action === 'resolve-threat-check') {
            if (target.getAttribute('data-from-arrival-modal') === '1') {
                const mk = target.getAttribute('data-threat-modal-key') || '';
                if (mk) dismissedThreatModalKeys.add(mk);
                manualThreatModalOpen = false;
            }
            if (lastView?.preview && !lastView.preview.threat?.active) {
                wait();
                await materializeThreatPlanIfMissing(lastView);
            }
            const threatId = lastView?.preview?.threat?.active?.id || target.getAttribute('data-threat-id') || '';
            if (!threatId) return;
            const btnLabel = String(target.textContent || '依托防线阻击').trim() || '依托防线阻击';
            const res = await enqueueCampOp({
                v: 1,
                op: 'threat-resolve',
                threatId,
                mode: 'check',
            }, '');
            if (res?.ok !== false) {
                const lastRec = lastView?.preview?.threat?.lastResolution;
                if (lastRec && (lastRec.id === threatId || lastRec.title)) {
                    resolvedEventOutcome = buildThreatOutcomeModal(lastRec, btnLabel);
                    renderCurrentView();
                } else {
                    showToast('已完成压境危机应对', 'info');
                }
            }
            return;
        }
        if (action === 'fight-threat-combat') {
            if (target.getAttribute('data-from-arrival-modal') === '1') {
                const mk = target.getAttribute('data-threat-modal-key') || '';
                if (mk) dismissedThreatModalKeys.add(mk);
                manualThreatModalOpen = false;
            }
            if (lastView?.preview && !lastView.preview.threat?.active) {
                wait('准备迎战…');
                await materializeThreatPlanIfMissing(lastView);
            }
            const preview = lastView?.preview;
            const activeThreat = preview?.threat?.active;
            if (!activeThreat) return;
            const busyMsg = getLeadBusyBuildingUseMessage(preview);
            if (busyMsg) {
                showToast(busyMsg, 'info');
                return;
            }
            if (eventRunner?.isProtagonistBusy?.()) {
                showToast('主角正在处理营地事务，可先依托防线硬扛', 'bad');
                return;
            }
            if (typeof onStartLocalCombat === 'function') {
                const tacticalPackage = buildCombatTacticalPackage(activeThreat, preview?.camp, {
                    state: preview,
                    day: Number(preview?.clock?.day || preview?.camp?.day || 1),
                    difficulty: preview?.startConfig?.difficulty || preview?.meta?.difficulty || preview?.camp?.difficulty || 'standard',
                });
                wait('准备迎战…');
                await onStartLocalCombat({
                    kind: 'raid',
                    combatId: `threat_${activeThreat.id}_${Date.now().toString(36).slice(-4)}`,
                    threatId: activeThreat.id,
                    encounterTitle: activeThreat.title,
                    enemyName: activeThreat.title,
                    threat: activeThreat.severity || 24,
                    tacticalPackage,
                });
            }
            return;
        }
        if (action === 'refresh-ai-threat') {
            if (!eventDirector || typeof eventDirector.generateDynamicThreatPlan !== 'function') {
                showToast('外围侦察研判尚未就绪', 'bad');
                return;
            }
            showToast('正在结合近况研判外围动向…', 'info');
            wait();
            const planRes = await eventDirector.generateDynamicThreatPlan({
                state: lastView?.preview,
                config: lastView?.config,
                acuTableData: readSafeAcuTables(),
            });
            if (planRes?.ok && planRes.op) {
                await enqueueCampOp(planRes.op, '外围风向异动已更新');
            } else {
                showToast(planRes?.message || '外围一时静默，暂维持当前警情', 'bad');
            }
            return;
        }
        if (action === 'trigger-immersive-event') {
            if (typeof onPregenerateImmersiveEvent !== 'function') return;
            showToast('已在暗处留心营地异动，稍后有变故会浮现提示', 'info');
            wait();
            const res = await onPregenerateImmersiveEvent({ force: false });
            if (res?.ok) {
                showToast(`营地有新动静「${res.event?.title || '营地事件'}」，点击地图标即可查看`, 'info');
                if (isOpen) renderCurrentView();
            } else if (res && res.reason !== 'immersive-event-already-active') {
                showToast(res.message || '眼下四周暂无新的异动', 'bad');
            }
            return;
        }
        if (action === 'open-immersive-event') {
            const mode = target.getAttribute('data-mode') || 'continue';
            const linkedEventId = target.getAttribute('data-event-id') || getEngagedCampEventRecord()?.id || null;
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            const isSameLockedEvent = Boolean(
                linkedEventId && (busyLock?.eventId === linkedEventId
                    || segmentRunner?.getProtagonistLockInfo()?.id === linkedEventId),
            );
            if (busyLock && !isSameLockedEvent) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            return enterImmersiveEvent(target, mode, linkedEventId);
        }
        if (action === 'retry-immersive-event') {
            const eventId = target.getAttribute('data-event-id') || getEngagedCampEventRecord()?.id || activeEventModalId || null;
            if (typeof onRetryImmersiveEvent === 'function') {
                wait('正在重试…');
                const res = await onRetryImmersiveEvent(eventId);
                if (res?.ok === false) showToast(res.message || res.error?.message || '重试失败', 'bad');
            }
            return;
        }
        if (action === 'force-resolve-immersive-event') {
            const eventId = target.getAttribute('data-event-id') || getEngagedCampEventRecord()?.id || activeEventModalId || null;
            if (activeEventModalId && (!eventId || activeEventModalId === eventId)) {
                activeEventModalId = null;
            }
            if (typeof onForceResolveImmersiveEvent === 'function') {
                wait('正在结案…');
                const res = await onForceResolveImmersiveEvent(eventId);
                if (res && res.ok === false && res.message) {
                    showToast(res.message, 'bad');
                }
            }
            if (isOpen && !destroyed) renderCurrentView();
            return;
        }
        if (action === 'abandon-immersive-event') {
            wait('正在结算…');
            const eventId = target.getAttribute('data-event-id') || getEngagedCampEventRecord()?.id || activeEventModalId || null;
            if (typeof onAbandonImmersiveEvent === 'function') {
                const res = await onAbandonImmersiveEvent(eventId);
                if (res?.ok === false) {
                    showToast(res.message || res.error?.message || res.reason, 'bad');
                    return res;
                }
            } else if (eventId) {
                const evBefore = lastView?.preview?.events?.byId?.[eventId];
                segmentRunner?.abort?.(eventId, { discard: true });
                const settleRes = draftsStore && lastView?.scope
                    ? await settleCampEventIgnore({
                        eventId,
                        draftsStore,
                        scope: lastView.scope,
                        preview: lastView.preview,
                        pendingRejected: lastView.pendingRejected,
                        replay: async () => {
                            await refresh();
                            return lastView;
                        },
                        source: 'camp-panel-abandon',
                    })
                    : { ok: true, skipped: true };
                if (settleRes && settleRes.ok === false && settleRes.reason !== 'event-not-found') {
                    showToast(settleRes.message || settleRes.reason || '放弃结算失败', 'bad');
                    return;
                }
                const cleared = segmentRunner?.getState?.(eventId) ? segmentRunner.clearRecord(eventId) : null;
                if (cleared?.ok === false) {
                    showToast(cleared.error?.message || cleared.message || cleared.reason, 'bad');
                    return cleared;
                }
                const evAfterAbandon = settleRes?.event || lastView?.preview?.events?.byId?.[eventId] || evBefore || null;
                if (settleRes?.enqueued && !settleRes?.duplicate && (settleRes?.status === 'ignored' || settleRes?.status === 'auto-resolved')) {
                    enqueueUnhandledEventOutcomeModalOnce(evAfterAbandon, {
                        reason: settleRes.status === 'auto-resolved' ? 'auto-resolved' : 'ignored',
                        evBefore,
                    });
                } else if (settleRes?.status !== 'auto-resolved') {
                    showToast('已放弃当前事件进度，主角行动已解锁', 'info');
                }
            }
            if (activeEventModalId && (!eventId || activeEventModalId === eventId)) {
                activeEventModalId = null;
            }
            if (isOpen && !destroyed) renderCurrentView();
            return;
        }

        if (action === 'close') {
            close();
            return;
        }
        if (action === 'interact-close') {
            interactState = null;
            renderCurrentView();
            return;
        }
        if (action === 'close-special-event') {
            activeEventModalId = null;
            activeEventAutoPopped = false;
            advanceOutcomeModalQueue();
            renderCurrentView();
            return;
        }
        if (action === 'close-event-outcome') {
            triggerPanelReportStampClose(target, () => {
                const prevOut = resolvedEventOutcome;
                advanceOutcomeModalQueue();
                if (prevOut?.immersiveEventId) {
                    eventRunner?.completeEvent?.(prevOut.immersiveEventId);
                }
                renderCurrentView();
            });
            return;
        }
        if (action === 'open-outcome-story') {
            wait('正在载入剧情…');
            const prevOut = resolvedEventOutcome;
            const ord = Number(target.getAttribute('data-turn-ordinal')) || Number(prevOut?.storyOutcomeOrdinal) || 0;
            const imEvId = target.getAttribute('data-immersive-event-id') || prevOut?.immersiveEventId || '';
            advanceOutcomeModalQueue();
            renderCurrentView();
            const curIm = eventRunner?.getState?.();
            if (imEvId && curIm && curIm.eventId === imEvId && curIm.phase === 'outcome-ready' && typeof onOpenImmersiveEvent === 'function') {
                await onOpenImmersiveEvent('outcome');
            } else if (ord >= 1 && typeof onOpenReader === 'function') {
                if (imEvId) eventRunner?.completeEvent?.(imEvId);
                await onOpenReader({ ordinal: ord });
            }
            return;
        }
        if (action === 'open-special-event') {
            const eventId = target.getAttribute('data-event-id');
            const preview = lastView?.preview;
            const ev = eventId ? preview?.events?.byId?.[eventId] : null;
            if (!eventId || !ev) return;
            const busyLock = getProtagonistBusyLock(preview);
            const isSameLockedEvent = Boolean(
                busyLock
                && busyLock.kind === 'immersive-event'
                && busyLock.eventId === eventId,
            );
            if (busyLock && !isSameLockedEvent) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            // 若事件剧情仍在预生成中且尚未就绪，绝不弹出带「准备中」的未就绪弹窗；改在就绪后自动弹出
            const curEvSt = getEventSegState(eventId);
            const isFailedOrCap = curEvSt && (curEvSt.phase === 'failed' || curEvSt.phase === 'error' || curEvSt.phase === 'force-resolve-pending');
            const isEngagedNow = Boolean(curEvSt?.engaged);
            if (!isEventOpeningReady(eventId) && !isFailedOrCap && !isEngagedNow) {
                const alreadyInFlight = inFlightPregenIds.has(eventId)
                    || curEvSt?.phase === 'generating'
                    || curEvSt?.phase === 'processing';
                if (alreadyInFlight) {
                    pendingOpenEventModalId = eventId;
                    showToast(`${ev.title || ev.badgeLabel || '营地事件'} · 准备中`, 'info');
                    return;
                }
                if (typeof onPregenerateImmersiveEvent === 'function') {
                    const canStartPregen = !curEvSt || curEvSt.phase === 'idle' || curEvSt.phase === 'resolved' || curEvSt.phase === 'completed';
                    if (canStartPregen) {
                        const acuApi = global && global.AutoCardUpdaterAPI;
                        const canStage = Boolean(
                            acuApi
                            && typeof acuApi.submitZeroLayerConcurrent === 'function'
                            && typeof acuApi.commitZeroLayerPreparedTurn === 'function',
                        );
                        pregenBackoff.delete(eventId);
                        inFlightPregenIds.add(eventId);
                        pendingOpenEventModalId = eventId;
                        showToast(`${ev.title || ev.badgeLabel || '营地事件'} · 准备中`, 'info');
                        void Promise.resolve(onPregenerateImmersiveEvent({
                            linkedEvent: ev,
                            priority: 'foreground',
                            stageOnly: canStage,
                        })).finally(() => {
                            inFlightPregenIds.delete(eventId);
                            if (pendingOpenEventModalId === eventId) {
                                flushPendingOpenEventModal();
                            }
                            if (isOpen && !destroyed) renderCurrentView();
                        }).catch(() => {});
                        return;
                    }
                }
            }
            pendingOpenEventModalId = null;
            resolvedEventOutcome = null;
            activeEventModalId = eventId;
            activeEventAutoPopped = false;
            renderCurrentView();
            return;
        }
        if (action === 'ignore-special-event') {
            const eventId = target.getAttribute('data-event-id') || activeEventModalId;
            if (!eventId) return;
            const evBefore = lastView?.preview?.events?.byId?.[eventId];
            const cleared = segmentRunner?.getState?.(eventId) ? segmentRunner.clearRecord(eventId) : null;
            if (cleared?.ok === false) {
                showToast(cleared.error?.message || cleared.message || cleared.reason, 'bad');
                return cleared;
            }
            activeEventModalId = null;
            if (pendingOpenEventModalId === eventId) pendingOpenEventModalId = null;
            eventRunner?.clearLinkedEvent?.(eventId);
            wait('正在结算…');
            const res = await settleCampEventIgnore({
                eventId,
                draftsStore,
                scope: lastView?.scope || null,
                preview: lastView?.preview || null,
                pendingRejected: lastView?.pendingRejected || null,
                replay: async () => {
                    await refresh();
                    return lastView;
                },
                source: 'camp-panel',
            });
            if (!res.ok) {
                showToast(res.message || res.reason || '操作入队失败', 'bad');
                return;
            }
            if (res.enqueued && !res.duplicate) {
                const evAfter = res.event || lastView?.preview?.events?.byId?.[eventId] || evBefore || null;
                enqueueUnhandledEventOutcomeModalOnce(evAfter, {
                    reason: res.status === 'auto-resolved' ? 'auto-resolved' : 'ignored',
                    evBefore,
                });
                if (isOpen && !destroyed) renderCurrentView();
            }
            return;
        }
        if (action === 'camp-craft') {
            const recipeId = target.getAttribute('data-recipe-id');
            const recipeName = target.getAttribute('data-recipe-name') || recipeId;
            const recipe = getRecipe(recipeId, lastView?.preview?.customRegistry);
            if (!checkRecipe(recipe, createRecipeContext(lastView?.preview, lastView?.config), 'camp-craft').ok) return;
            await enqueueCampOp({ v: 1, op: 'camp-craft', recipeId }, `已制作「${recipeName}」`);
            return;
        }
        if (action === 'open-cornerstone-modal') {
            const orderId = target.getAttribute('data-order-id');
            if (!orderId) return;
            activeCornerstoneOrderId = orderId;
            renderCurrentView();
            return;
        }
        if (action === 'close-cornerstone-modal') {
            activeCornerstoneOrderId = null;
            renderCurrentView();
            return;
        }
        if (action === 'pick-cornerstone') {
            const orderId = target.getAttribute('data-order-id') || activeCornerstoneOrderId;
            const cornerstoneId = target.getAttribute('data-cornerstone-id');
            const csName = target.getAttribute('data-cornerstone-name') || cornerstoneId;
            if (!orderId || !cornerstoneId) return;
            activeCornerstoneOrderId = null;
            await enqueueCampOp({ v: 1, op: 'cornerstone-pick', orderId, cornerstoneId }, `已确立废土基石「${csName}」！`);
            return;
        }
        if (action === 'open-full-moon-modal') {
            fullMoonModalOpen = true;
            renderCurrentView();
            return;
        }
        if (action === 'dismiss-full-moon') {
            triggerPanelReportStampClose(target, () => {
                fullMoonModalOpen = false;
                fullMoonAutoShown = true;
                renderCurrentView();
            });
            return;
        }
        if (action === 'full-moon-epilogue') {
            wait('正在载入终章…');
            const preview = lastView?.preview;
            const leadName = getLeadName(preview);
            const ms = preview?.milestones?.fullMoonSummary || {};
            fullMoonModalOpen = false;
            fullMoonAutoShown = true;
            const campName = preview?.camp?.name || '避难所';
            const memberList = (ms.memberNames || []).join('、') || leadName;
            const msMorale = readMorale(ms.morale ?? preview?.camp?.morale);
            const promptText = `第 ${preview?.clock?.day || 28} 天，铁锈帮满月总攻已被彻底击退！「${campName}」的篝火重新高燃，我召集全员（${memberList}）围坐在火塘旁举杯庆功，回顾这二十八天从废墟起步到筑起铁壁防线（防御 ${ms.defense || preview?.camp?.defense || 0}、士气 ${msMorale}）的生死历程，并商议第二幕向更深废土扩张的下一步计划。`;
            if (typeof onSubmitStoryTurn === 'function') {
                await Promise.resolve(onSubmitStoryTurn({
                    playerText: promptText,
                    title: '满月破围庆功终章',
                    activityText: `${leadName}正在主持满月破围庆功会`,
                    actorName: leadName,
                    kind: 'story',
                }));
            } else if (turnComposer && typeof turnComposer.submitTurn === 'function') {
                await turnComposer.submitTurn({ playerText: promptText });
            }
            return;
        }
        if (action === 'trigger-special-event') {
            const eventId = target.getAttribute('data-event-id') || activeEventModalId;
            const preview = lastView?.preview;
            const ev = eventId ? preview?.events?.byId?.[eventId] : null;
            if (!ev || !preview) return;
            const busyLock = getProtagonistBusyLock(preview);
            const isSameLockedEvent = Boolean(
                busyLock
                && busyLock.kind === 'immersive-event'
                && busyLock.eventId === ev.id,
            );
            if (busyLock && !isSameLockedEvent) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const segState = getEventSegState(ev.id);
            const isReadyNow = isEventOpeningReady(ev.id)
                || Boolean(segState && (segState.phase === 'segment-ready' || segState.phase === 'viewing' || segState.phase === 'force-resolve-pending'));
            const isStillPregenGenerating = Boolean(segState && (segState.phase === 'generating' || segState.phase === 'processing'));
            if (!isReadyNow && isStillPregenGenerating) {
                showToast('现场仍在准备中，请稍候', 'info');
                return;
            }
            return enterImmersiveEvent(target, segState?.engaged ? 'continue' : 'opening', ev.id);
        }
        if (['interact-survivor', 'inspect-member', 'open-npc-chat'].includes(action)) {
            const clickedId = target.getAttribute('data-survivor-id');
            const locLabel = target.getAttribute('data-location-label') || '营地';
            const preview = lastView?.preview;
            const member = preview?.survivors?.byId?.[clickedId];
            if (!member || (action === 'inspect-member' && member.status !== 'member')) return;
            const npcPos = action === 'interact-survivor' && clickedId !== 'lead' && roaming.getActorPosition(clickedId);
            if (action === 'interact-survivor' && clickedId !== 'lead' && mapViewMode === 'oil') {
                const lock = getProtagonistBusyLock(preview);
                if (lock?.kind === 'station') {
                    showToast(lock.message, 'info');
                    return;
                }
            }
            if (npcPos && mapViewMode === 'oil' && !interactionLocked(preview, member)) {
                const standX = npcPos.x > 50 ? Math.max(16, npcPos.x - 5) : Math.min(84, npcPos.x + 5);
                const standY = Math.min(84, npcPos.y + 1.5);
                roaming.moveLeadTo(standX, standY, { faceX: npcPos.x, arriveThreshold: 6 });
            }
            await openQuickInteractModal(clickedId, locLabel, '');
            return;
        }
        if (action === 'interact-deep-start') {
            if (!interactState || !lastView?.preview) return;
            const preview = lastView.preview;
            const leadName = getLeadName(preview);
            const byId = preview.survivors?.byId || {};
            const targetSurv = byId[interactState.targetId];
            if (target.disabled || interactionLocked(preview, targetSurv)) return;
            const nearbyObjs = (interactState.nearbyEntries || [])
                .map((entry) => {
                    const s = byId[entry.id];
                    if (!s || s.id === targetSurv.id) return null;
                    return {
                        ...s,
                        _nearbyNote: entry.relation === 'station-nearby' ? '在附近设施值守' : '在不远处闲逛',
                    };
                })
                .filter(Boolean);
            const recentChat = survivorNpcChat?.getRecentDialogueSnippets?.(targetSurv.id, 4) || [];
            const recentMain = typeof getRecentMainTurns === 'function' ? (getRecentMainTurns() || []) : [];
            const recalled = recallChroniclesForNpc({
                mode: 'npc',
                identity: getRecallIdentity?.(),
                queryText: String(interactState.customTopic || '').trim(),
                recentTurns: [...recentMain.slice(-1), ...recentChat].slice(-2),
                target: targetSurv,
                nearby: nearbyObjs,
                locationHint: interactState.locationLabel || '',
                state: preview,
                config: lastView?.config || null,
                stateChronicles: preview.chronicles || [],
                acuTableData: readSafeAcuTables(),
                limit: 6,
            });
            try {
                onRecordMemoryRecall?.({
                    at: Date.now(),
                    mode: 'npc',
                    queryText: String(interactState.customTopic || targetSurv.name || '').slice(0, 160),
                    source: 'camp-deep-interact',
                    entries: recalled.entries,
                    promptBlock: recalled.promptBlock,
                    diagnostics: recalled.diagnostics,
                });
            } catch { /* ignore */ }
            const pendingMilestone = Number(interactState.pendingBondMilestone) || 0;
            if (pendingMilestone > 0) {
                const meeting = interactState;
                const result = await enqueueCampOp({
                    v: 1,
                    op: 'survivor-action',
                    survivorId: targetSurv.id,
                    action: 'bond-milestone',
                    milestone: pendingMilestone,
                }, '');
                if (!result.ok || interactState !== meeting) return;
            }
            const promptText = buildDeepInteractionPrompt({
                target: targetSurv,
                nearby: nearbyObjs,
                locationLabel: interactState.locationLabel,
                state: preview,
                config: lastView.config,
                recentPrivateChat: recentChat,
                customTopic: interactState.customTopic,
            });
            interactState = null;

            // 让主角走到对方身旁，并让对方停步面向主角等待交谈，告别各自乱晃！
            const taskId = `interact_${targetSurv.id}_${Date.now().toString(36)}`;
            const targetPos = roaming.getActorPosition(targetSurv.id) || { x: 52, y: 54 };
            const leadPos = roaming.getActorPosition('lead') || { x: 46, y: 54 };
            const approachX = Math.max(14, Math.min(86, targetPos.x + (leadPos.x <= targetPos.x ? -8.5 : 8.5)));
            const approachY = Math.max(20, Math.min(84, targetPos.y + 1.5));
            roaming.anchorActorInPlace({
                taskId,
                actorId: targetSurv.id,
                survivorsById: byId,
                faceX: approachX,
                bubble: '正想找你聊聊',
                phase: 'interacting',
            });
            roaming.dispatchToTask({
                taskId,
                actorIds: ['lead'],
                survivorsById: byId,
                targetX: approachX,
                targetY: approachY,
                phase: 'interacting',
                walkBubbles: { lead: `${targetSurv.name}，聊几句` },
                arriveBubbles: { lead: `与${targetSurv.name}交谈中…` },
                faceX: targetPos.x,
            });


            try {
                await submitInteractionStory({
                    playerText: promptText, title: `与${targetSurv.name}交谈`,
                    activityText: `${leadName}正与${targetSurv.name}交谈`, actorName: leadName,
                    kind: 'interact', participants: [targetSurv, ...nearbyObjs],
                });
            } finally {
                roaming.releaseTask(taskId);
            }
            return;
        }
        if (action === 'incident-resolve') {
            const incidentId = target.getAttribute('data-incident-id');
            if (!incidentId) return;
            const incBefore = (lastView?.preview?.camp?.incidents || []).find((x) => x && x.id === incidentId) || null;
            const res = await enqueueCampOp({ v: 1, op: 'incident-resolve', incidentId, resolution: 'suppressed' }, '');
            if (res?.ok !== false) {
                resolvedEventOutcome = buildIncidentOutcomeModal(incBefore || { id: incidentId, title: '营地危机' });
                renderCurrentView();
            }
            return;
        }
        if (action === 'incident-combat') {
            const incidentId = target.getAttribute('data-incident-id');
            const inc = (lastView?.preview?.camp?.incidents || []).find((x) => x.id === incidentId);
            if (!inc) return;
            if (typeof onStartLocalCombat === 'function') {
                wait('准备迎战…');
                await onStartLocalCombat({
                    kind: 'incident',
                    combatId: `inc_${incidentId}`,
                    encounterTitle: `${inc.title} · ${inc.actorName || '叛乱分子'}`,
                    enemyName: inc.actorName || inc.title || '营地叛乱者',
                    threat: inc.threat || 24,
                    incidentId,
                    actorId: inc.actorId || null,
                });
            } else {
                await enqueueCampOp({ v: 1, op: 'incident-resolve', incidentId, resolution: 'suppressed' }, `已平息「${inc.title}」`);
            }
            return;
        }
        if (action === 'build-on-map') {
            activeDrawer = null;
            highlightedBuildId = null;
            activeTab = 'build';
            mapViewMode = 'desk';
            renderCurrentView();
            return;
        }
        if (action === 'switch-tab') {
            const tab = target.getAttribute('data-tab') || 'build';
            if (tab !== 'expedition') selectedDeputyId = null;
            const tabMode = target.getAttribute('data-camp-tab-mode');
            if (tab === 'build' && (tabMode === 'oil' || tabMode === 'desk')) {
                const nextMode = (tabMode === 'desk' && activeTab === 'build' && mapViewMode === 'desk')
                    ? 'oil'
                    : tabMode;
                activeTab = 'build';
                mapViewMode = nextMode;
                activeDrawer = null;
            } else {
                activeTab = tab;
            }
            if (tab === 'survivors' && lastView?.preview) {
                wait('正在载入成员…');
                await resolveSurvivorPortraits(lastView.preview);
            }
            if (tab === 'expedition' && lastView) {
                const hasRegionsState = Boolean(lastView.preview && typeof lastView.preview === 'object' && lastView.preview.regions && typeof lastView.preview.regions === 'object');
                const warmDests = getAvailableDestinations(lastView.preview, lastView.config, { includeAllStatic: !hasRegionsState });
                if (!survivalBgCache) {
                    preloadDestinationBgUrls(warmDests, { ImageCtor: global?.Image });
                }
            }
            // 若顶栏仍停留在旧的 busy 快照但当前并未在提交正文，主动刷新一次零层状态防止「探索中」黄灯常亮
            if (
                (lastView?.snapshot?.status === 'busy' || lastView?.snapshot?.status === 'preparing')
                && !storyTurnInFlight
                && !turnComposer?.isSubmitting?.()
                && typeof logicalSource?.read === 'function'
            ) {
                void logicalSource.read({ force: true }).then(() => { if (isOpen) void refresh(); }).catch(() => {});
            }
            renderCurrentView();
            return;
        }
        if (action === 'open-story-archive') {
            storyArchiveOpen = true;
            renderCurrentView();
            wait();
            await refresh({ force: true });
            return;
        }
        if (action === 'close-story-archive') {
            storyArchiveOpen = false;
            renderCurrentView();
            return;
        }
        if (action === 'close-death-modal') {
            triggerPanelReportStampClose(target, () => {
                activeDeathFarewell = null;
                renderCurrentView();
            }, { noShake: true });
            return;
        }
        if (action === 'close-daily-report') {
            triggerPanelReportStampClose(target, () => {
                activeDailyReportState = null;
                renderCurrentView();
            });
            return;
        }
        if (action === 'daily-report-select') {
            const idx = Number(target.getAttribute('data-report-index'));
            if (activeDailyReportState && Number.isInteger(idx) && idx >= 0 && idx < activeDailyReportState.reports.length) {
                activeDailyReportState = { ...activeDailyReportState, index: idx };
                renderCurrentView();
            }
            return;
        }
        if (action === 'daily-report-goto-raids') {
            activeDailyReportState = null;
            activeTab = 'build';
            activeDrawer = 'threat';
            renderCurrentView();
            return;
        }
        if (action === 'open-story-turn') {
            wait('正在载入剧情…');
            const turnOrd = Number(target.getAttribute('data-turn-ordinal'));
            storyArchiveOpen = false;
            if (typeof onOpenReader === 'function') {
                await onOpenReader(Number.isInteger(turnOrd) && turnOrd >= 1 ? { ordinal: turnOrd } : {});
            }
            return;
        }
        if (action === 'open-reader') {
            wait('正在载入剧情…');
            storyArchiveOpen = false;
            if (typeof onOpenReader === 'function') await onOpenReader();
            return;
        }
        if (action === 'open-report') {
            wait('正在载入战报…');
            const turnIdx = Number(target.getAttribute('data-turn-ordinal'));
            if (typeof onOpenReader === 'function') await onOpenReader({ ordinal: Number.isInteger(turnIdx) ? turnIdx : undefined });
            return;
        }
        if (action === 'sync-and-open-reader') {
            if (interactState?.targetId === 'lead') {
                if (target.disabled || getProtagonistBusyLock(lastView.preview)) return;
                interactState = null;
                renderCurrentView();
            }
            if (typeof onSubmitStoryTurn !== 'function' && (!turnComposer || typeof turnComposer.submitTurn !== 'function')) {
                wait('正在载入剧情…');
                if (typeof onOpenReader === 'function') await onOpenReader();
                return;
            }
            const preview = lastView?.preview;
            const leadName = getLeadName(preview);
            const campName = preview?.camp?.name || '据点';
            const day = preview?.clock?.day || 1;
            const pendingCount = lastView?.pendingItems?.length || 0;
            const text = pendingCount > 0
                ? `我完成了第 ${day} 天「${campName}」的营地部署与调度，准备查验最新战况与外出探索进展。`
                : `我巡查完第 ${day} 天「${campName}」的防线与库存，准备展开下一步行动。`;
            if (storyTurnInFlight) {
                showToast(`${leadName}正忙于当前行动，稍后再试`, 'info');
                return;
            }
            const taskId = `patrol_${Date.now().toString(36)}`;
            roaming.dispatchToTask({
                taskId,
                actorIds: ['lead'],
                survivorsById: preview?.survivors?.byId || {},
                targetX: 50,
                targetY: 56,
                phase: 'patrol',
                walkBubbles: { lead: '巡视一下防线' },
                arriveBubbles: { lead: `正在巡视「${campName}」…` },
            });
            const activityText = `${leadName}正在巡视「${campName}」`;
            storyTurnInFlight = true;
            renderCurrentView();
            try {
                if (typeof onSubmitStoryTurn === 'function') {
                    await Promise.resolve(onSubmitStoryTurn({
                        playerText: text,
                        title: `巡视「${campName}」`,
                        activityText,
                        actorName: leadName,
                        kind: 'patrol',
                    }));
                } else {
                    showToast(activityText, 'info');
                    const res = typeof turnComposer.submitTurnQueued === 'function'
                        ? await turnComposer.submitTurnQueued({ playerText: text, priority: 'foreground', concurrent: true, idleWaitMs: 180000 })
                        : await turnComposer.submitTurn({ playerText: text });
                    if (res && res.ok !== false) {
                        if (typeof onOpenReader === 'function') await onOpenReader();
                        if (isOpen) close();
                    } else {
                        showToast(`巡视未能继续：${res?.guidance || res?.message || res?.reason || '请重试'}`, 'bad');
                    }
                }
            } catch (err) {
                showToast(`巡视中断：${err?.message || err}`, 'bad');
            } finally {
                storyTurnInFlight = false;
                roaming.releaseTask(taskId);
                if (isOpen) renderCurrentView();
            }
            return;
        }
        if (action === 'exp-select-site') {
            selectedDestinationId = target.getAttribute('data-dest-card');
            renderCurrentView();
            root?.querySelector?.('.igs-exp-site[aria-pressed="true"]')?.focus?.({ preventScroll: true });
            return;
        }
        if (action === 'exp-toggle-member') {
            const memberId = target.getAttribute('data-member-id');
            if (!memberId) return;
            if (isDetained(lastView?.preview?.camp, memberId)) return;
            const outIds = activeSquadIds(lastView?.preview);
            if (outIds.has(memberId)) {
                showToast('该成员正在外出探险中', 'bad');
                return;
            }
            if (selectedExpSquad.includes(memberId)) {
                selectedExpSquad = selectedExpSquad.filter((id) => id !== memberId);
            } else {
                selectedExpSquad = [...selectedExpSquad, memberId];
            }
            renderCurrentView();
            return;
        }
        if (action === 'exp-quick-step' || action === 'exp-quick-breakout') {
            const expId = target.getAttribute('data-exp-id');
            if (!expId) return;
            const stepAction = action === 'exp-quick-breakout' ? 'breakout' : 'step';
            const beforeExp = lastView?.preview?.expeditions?.byId?.[expId] || null;
            const res = await enqueueCampOp(
                { v: 1, op: 'expedition-quick-step', expeditionId: expId, action: stepAction },
                '',
            );
            if (res?.ok !== false) {
                const afterExp = lastView?.preview?.expeditions?.byId?.[expId] || null;
                const stepRes = afterExp?.lastQuickStepResult || null;
                if (afterExp?.status === 'returned') {
                    if (segmentRunner?.getState(expId)) {
                        const cleared = segmentRunner.clearRecord(expId);
                        if (!cleared.ok) {
                            showToast(cleared.error?.message || cleared.reason, 'bad');
                            return cleared;
                        }
                    }
                    const lootText = formatLootText(stepRes?.totalCollectedLoot || afterExp?.collectedLoot);
                    lastQuickCompletedExp = {
                        expId,
                        destName: afterExp?.destName || beforeExp?.destName || '废土',
                        summary: afterExp?.summary || stepRes?.summary || '探索已完成并安全归队。',
                        stepResult: stepRes,
                        lootText,
                    };
                    ledExpUi.delete(expId);
                    clearDelegatedTimer(expId);
                    showToast(
                        `探索完成！「${lastQuickCompletedExp.destName}」已带回物资${lootText ? `（${lootText}）` : ''}，全员自动复岗`,
                        'info',
                    );
                } else if (stepRes?.encounterKind === 'combat') {
                    showToast(`遭遇敌情「${stepRes.enemyName || '废土敌群'}」：可选择进入卡牌战或强行突围`, 'bad');
                } else if (stepRes?.summary) {
                    showToast(stepRes.summary, stepRes.check?.passed === false ? 'bad' : 'info');
                } else {
                    showToast(stepAction === 'breakout' ? '已完成突围推进' : '已完成单步快速检定推进', 'info');
                }
                renderCurrentView();
            }
            return;
        }
        if (action === 'exp-quick-combat') {
            const expId = target.getAttribute('data-exp-id');
            if (!expId) return;
            const expObj = lastView?.preview?.expeditions?.byId?.[expId] || null;
            if (!expObj || expObj.status !== 'active') return;
            const stepRes = expObj.lastQuickStepResult || null;
            const enc = stepRes?.encounter || expObj.pendingEncounter || null;
            if (!enc) {
                showToast('当前节点暂无可迎战敌情', 'info');
                return;
            }
            if (typeof onStartLocalCombat !== 'function') {
                showToast('当前环境未接入卡牌战斗入口，请点击「强行突围」', 'bad');
                return;
            }
            wait('准备迎战…');
            await onStartLocalCombat({
                kind: 'expedition',
                combatId: enc.combatId || `exp_qcombat_${expId}_${Date.now().toString(36).slice(-4)}`,
                expId,
                expeditionId: expId,
                destId: enc.destId || expObj.destId,
                destName: enc.destName || expObj.destName,
                nodeIndex: enc.nodeIndex ?? expObj.currentNodeIndex ?? 0,
                encounterTitle: `${expObj.destName || '外出探索'} · ${enc.enemyName || '废土敌群'}`,
                enemyName: enc.enemyName || '废土敌群',
                enemyTier: enc.enemyTier || 'normal',
                threat: Math.max(12, (Number(enc.danger) || 1) * 10 + 12),
                allies: Array.isArray(enc.allies) ? enc.allies : [],
                encounter: enc,
            });
            return;
        }
        if (action === 'dismiss-exp-quick-completed') {
            lastQuickCompletedExp = null;
            renderCurrentView();
            return;
        }
        if (action === 'command-expedition' || action === 'header-command-expedition') {
            const expId = target.getAttribute('data-exp-id');
            if (expId && ledExpUi.has(expId)) {
                const st = ledExpUi.get(expId);
                st.needsCommand = false;
                st.lastReadTurnId = lastView?.snapshot?.headTurnId || st.lastReadTurnId;
                ledExpUi.set(expId, st);
            }
            if (typeof onOpenReader === 'function') {
                wait('正在进入探险现场…');
                const res = await onOpenReader({ expeditionId: expId || undefined, jumpToEnd: true });
                if (res?.ok === false) showToast(res.message || '暂时无法进入探险现场', 'bad');
                else if (res && isOpen) close();
            } else {
                close();
            }
            return;
        }
        if (action === 'exp-depart-squad' || action === 'exp-depart') {
            const destId = target.getAttribute('data-dest-id');
            if (!destId || !lastView?.preview) return;
            const preview = lastView.preview;
            const byId = preview.survivors?.byId || {};
            const outIds = activeSquadIds(preview);
            const available = id => byId[id]?.status === 'member' && !outIds.has(id) && !isDetained(preview.camp, id);
            const membersInCamp = Object.values(byId).filter(s => s && available(s.id));

            let squad = [];
            if (action === 'exp-depart-squad') {
                squad = selectedExpSquad.filter(available);
            } else {
                const reqMode = target.getAttribute('data-mode') || 'led';
                if (reqMode === 'led') {
                    squad = selectedExpSquad.filter(available);
                    if (!squad.includes('lead') && !outIds.has('lead')) squad = ['lead', ...squad];
                } else {
                    const nonLead = selectedExpSquad.filter(id => id !== 'lead' && available(id));
                    const fallback = membersInCamp.find((s) => s.id !== 'lead');
                    squad = nonLead.length ? nonLead : (fallback ? [fallback.id] : []);
                }
            }

            if (!squad.length) {
                showToast('请先选择至少一名在营成员出发', 'bad');
                return;
            }
            const hasLead = squad.includes('lead');
            if (hasLead && outIds.has('lead')) {
                showToast('主角已在探险途中', 'bad');
                return;
            }
            if (hasLead) {
                const busyLock = getProtagonistBusyLock(preview);
                if (busyLock) {
                    showToast('主角正在忙，无法进行探索', 'info');
                    return;
                }
            }
            const mode = hasLead ? 'led' : 'delegated';
            const leader = hasLead ? 'lead' : squad[0];
            const expId = `exp_${Date.now().toString(36)}`;
            const dest = resolveDestinationById(lastView?.preview, lastView?.config, destId);
            const destName = dest?.name || destId;
            const deputyId = validExpeditionDeputy(preview, squad, selectedDeputyId);
            const op = { v: 1, op: 'expedition-depart', expId, leader, squad, destId, deputyId };
            selectedDeputyId = null;

            // 1. 先切回 2.5D 据点地图页面（绝不直接跳转 IGS），让玩家亲眼看到小人集结与离开！
            activeTab = 'build';
            if (hasLead) activeEventModalId = null;
            selectedExpSquad = selectedExpSquad.filter((id) => !squad.includes(id));
            for (const id of squad) pendingDepartIds.add(id);

            // 2. 启动「集结 -> 离开」两段式动画
            const rallyMs = departureAnimMs?.rallyMs ?? 1200;
            const departMs = departureAnimMs?.departMs ?? 1300;
            if (mode === 'led') {
                ledExpUi.set(expId, {
                    rallying: true,
                    generating: true,
                    needsCommand: false,
                    lastReadTurnId: lastView?.snapshot?.headTurnId || null,
                    lastError: '',
                });
            }
            roaming.playDepartureSequence({
                memberIds: squad,
                survivorsById: byId,
                destName,
                rallyMs,
                departMs,
                onPhaseChange: () => {
                    if (isOpen) renderCurrentView();
                },
                onComplete: () => {
                    const st = ledExpUi.get(expId);
                    if (st) st.rallying = false;
                    if (isOpen) renderCurrentView();
                },
            });

            // 3. 写入 expedition-depart 账本草稿（主角带队前先冻结当前段内真实时间与施工进度，杜绝停表瞬间时钟倒跳与工程归零）
            if (mode === 'led' && lastView?.ok && lastView.preview) {
                const sk = resolveRtScopeKey(lastView);
                const curTotalSlots = Number(lastView.preview?.clock?.totalSlots) || 0;
                const slotMsNow = clockSync.getDayMs() / 4;
                const prevSaved = loadRealtimeAnchor(sk, getSafeLocalStorage());
                const carriedMs = Math.max(
                    (prevSaved && prevSaved.lastTotalSlots === curTotalSlots) ? (Number(prevSaved.carriedSubSlotMs) || 0) : 0,
                    Math.round((Number(latestRtAdvance?.subSlotRatio) || 0) * slotMsNow),
                );
                saveRealtimeAnchor(sk, {
                    anchorUtcMs: clockSync.nowUtcMs(),
                    carriedSubSlotMs: Math.min(Math.max(0, Math.round(slotMsNow - 1000)), carriedMs),
                    lastTotalSlots: curTotalSlots,
                    wasActive: false,
                }, getSafeLocalStorage());
            }
            let res;
            try {
                res = await enqueueCampOp(op, `${mode === 'led' ? '主角带队' : '外派小队'}正在集结前往「${destName}」…`);
            } finally {
                for (const id of squad) pendingDepartIds.delete(id);
            }
            if (!res.ok) {
                ledExpUi.delete(expId);
                return;
            }

            // 4. 若主角带队：留在据点页面，后台异步触发酒馆零层生成 + 正常填表；生成完毕后自动点亮「小队需要指挥」
            if (mode === 'led') {
                const runBgTurn = onSubmitBackgroundExpeditionTurn({ expId, departure: true });
                void Promise.resolve(runBgTurn).then(async (turnRes) => {
                    if (destroyed) return;
                    if (turnRes && turnRes.ok) {
                        await refresh();
                        markExpeditionTurnReady(expId, turnRes.headTurnId || lastView?.snapshot?.headTurnId || null);
                    } else {
                        const st = ledExpUi.get(expId);
                        if (st) {
                            st.generating = false;
                            st.lastError = turnRes?.guidance || turnRes?.message || turnRes?.reason || '生成失败';
                        }
                        if (isOpen) {
                            showToast(`前线暂时失去联络：${turnRes?.guidance || turnRes?.reason || '请重试'}`, 'bad');
                            renderCurrentView();
                        }
                    }
                }).catch(() => {});
            } else {
                // 非主角小队：绝不触发酒馆正文生成，到期自动归队结算收益并写入纪要
                const expObj = lastView?.preview?.expeditions?.byId?.[expId];
                if (expObj) ensureDelegatedAutoReturnTimer(expObj, lastView.preview);
            }
            return;
        }
        if (action === 'exp-return-now') {
            const expId = target.getAttribute('data-exp-id');
            if (!expId) return;
            const expObj = lastView?.preview?.expeditions?.byId?.[expId];
            if (expObj && expObj.mode === 'led') {
                showToast('主角带队探险须在剧情现场推进至返营，若遇异常请点「紧急撤回营地」', 'info');
                return;
            }
            clearDelegatedTimer(expId);
            await enqueueCampOp({ v: 1, op: 'expedition-return', expId, outcome: 'returned' }, '已结算外派小队归队与收益');
            return;
        }
        if (action === 'exp-emergency-retreat') {
            const expId = target.getAttribute('data-exp-id');
            if (!expId) return;
            if (segmentRunner?.getState(expId)) {
                wait('正在撤回…');
                await onAbandonImmersiveEvent(expId);
                return;
            }
            const res = await enqueueCampOp({
                v: 1,
                op: 'expedition-return',
                expId,
                outcome: 'retreated',
                summary: '营长下令中断本次外探，全队紧急撤回据点休整。',
            }, '探险小队已紧急撤回营地，据点恢复常规运转');
            if (res.ok) {
                ledExpUi.delete(expId);
                clearDelegatedTimer(expId);
                renderCurrentView();
            }
            return;
        }
        if (action === 'exp-choice') {
            const expId = target.getAttribute('data-exp-id');
            const index = Number(target.getAttribute('data-node-index')) || 0;
            const choice = target.getAttribute('data-choice') || 'take';
            if (!expId) return;
            await enqueueCampOp({ v: 1, op: 'expedition-choice', expId, index, choice }, '已执行探索节点决策');
            return;
        }
        if (action === 'exp-combat') {
            // 铁律：探险战斗一律在 IGS 剧情页阅读后弹窗确认触发，绝不在据点直接开战！
            const expId = target.getAttribute('data-exp-id');
            if (typeof onOpenReader === 'function') {
                wait('正在进入探险现场…');
                const result = await onOpenReader({ expeditionId: expId || undefined });
                if (result?.ok === false) showToast(result.message || '暂时无法进入探险现场', 'bad');
                else if (isOpen) close();
            } else {
                showToast('请先进入探险剧情现场，再由剧情触发战斗', 'info');
            }
            return;
        }
        if (action === 'toggle-cam-3d') {
            const next = !camp3d.isCamera3d();
            camp3d.setCamera3d(next);
            const btnEl = root?.querySelector('[data-camp-action="toggle-cam-3d"]');
            if (btnEl) {
                btnEl.setAttribute('data-active', next ? '1' : '0');
                btnEl.textContent = next ? '微视差 · 开' : '微视差 · 关';
            }
            return;
        }
        if (action === 'select-survivor') {
            const survivorId = target.getAttribute('data-survivor-id');
            if (survivorId) {
                selectedSurvivorId = survivorId;
                renderCurrentView();
            }
            return;
        }
        if (action === 'cancel-treatment') {
            const jobId = target.dataset.jobId;
            return enqueueCampOp({ v: 1, op: 'camp-work-cancel', jobId }, '已取消疗伤，伤势不变');
        }
        if (action === 'survivor-do-action') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const survivorId = target.getAttribute('data-survivor-id');
            const actKind = target.getAttribute('data-action-kind');
            const resId = target.getAttribute('data-resource-id') || '';
            if (!survivorId || !actKind) return;
            const preview = lastView?.preview;
            const surv = preview?.survivors?.byId?.[survivorId];
            if (!surv) return;
            if (target.disabled || interactionLocked(preview, surv)) return;
            const soleWarn = actKind === 'rest'
                ? getSoleWorkerFacilityWarning(preview?.camp, lastView?.config, survivorId)
                : null;
            const op = { v: 1, op: 'survivor-action', survivorId, action: actKind, ...(resId ? { resource: resId } : {}) };
            if (actKind === 'treat') {
                const res = await enqueueCampOp(op);
                if (!res.ok) return;
                const job = treatmentJob(lastView.preview.camp);
                if (job?.targetSurvivorId === survivorId) {
                    const { gameText } = formatSlotsAndRealTime(job.durationSlots, clockSync.getDayMs());
                    showToast(`已安排 ${surv.name || survivorId} 疗伤，预计 ${gameText}后完成`);
                }
                return;
            }
            const toastMap = {
                gift: `已向 ${surv.name} 发放额外配给（好感+5、次日工效+25%）`,
                spar: `与 ${surv.name} 完成联合特训（属性+1、好感+3，+1 时段）`,
                inspire: `已与 ${surv.name} 完成战前动员（士气+4、好感+3）`,
                rest: soleWarn
                    ? `已安排 ${surv.name} 暂离岗位休整（注意：「${soleWarn.stalledNames.join('、')}」已暂时停工，记得补派值守）`
                    : `已安排 ${surv.name} 暂离岗位休整，恢复体力与精力`,
            };
            const res = await enqueueCampOp(op, toastMap[actKind] || '成员互动已完成');
            if (res.ok && actKind === 'spar') {
                await enqueueCampOp({ v: 1, op: 'clock', advance: 1, reason: `联合特训 · ${surv.name}` }, '');
            }
            return;
        }
        if (action === 'trigger-bond-event') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const survivorId = target.getAttribute('data-survivor-id');
            const milestone = Number(target.getAttribute('data-milestone')) || 0;
            const preview = lastView?.preview;
            const surv = preview?.survivors?.byId?.[survivorId];
            if (!surv) return;
            await openQuickInteractModal(
                survivorId,
                '营火旁',
                `【信任 ${milestone} 羁绊事件】与 ${surv.name} 深入敞开心扉，谈谈这段时间并肩求生的真实想法与羁绊`,
                { pendingBondMilestone: milestone },
            );
            return;
        }
        if (action === 'exp-filter-ring') {
            const rawRing = target.getAttribute('data-ring') || 'all';
            activeExpRingFilter = rawRing === 'all' ? 'all' : Math.max(1, Math.min(3, Number(rawRing) || 1));
            renderCurrentView();
            root?.querySelector?.('.igs-exp-ring-tab[aria-pressed="true"]')?.focus?.({ preventScroll: true });
            return;
        }
        if (action === 'discover-new-region') {
            if (discoverRegionBusy || !lastView?.ok) return;
            const preview = lastView.preview;
            const config = lastView.config;
            const unlockedRings = getUnlockedRegionRings(preview);
            const targetRing = Number(target.getAttribute('data-ring')) || (activeExpRingFilter !== 'all' ? Number(activeExpRingFilter) : (unlockedRings.at(-1) || 1));
            const quota = getRegionDiscoveryQuota(preview, config, targetRing);
            if (!quota.canDiscover) {
                showToast(!quota.unlocked ? '本环未解锁' : !quota.remainingSlots ? '本环已探明' : '需要探索线索', 'info');
                return;
            }
            const hasRegionsState = Boolean(preview && typeof preview === 'object' && preview.regions && typeof preview.regions === 'object');
            const existingRegions = getAvailableDestinations(preview, config, { includeAllStatic: !hasRegionsState });
            const latestClue = Array.isArray(preview?.regions?.clueLogs) && preview.regions.clueLogs.length
                ? String(preview.regions.clueLogs[preview.regions.clueLogs.length - 1]?.text || '')
                : '';
            discoverRegionBusy = true;
            renderCurrentView();
            try {
                const director = getRegionDirectorInstance();
                const res = await director.generateRegionCandidate({
                    state: preview,
                    config,
                    ring: targetRing,
                    clueText: latestClue,
                    existingRegions,
                    seed: `${resolveRtScopeKey(lastView)}|d${preview?.clock?.day || 1}|r${targetRing}|n${existingRegions.length}`,
                    era: Number(preview?.era ?? preview?.camp?.era) || 1,
                    discoveredDay: Number(preview?.clock?.day) || 1,
                });
                if (!res || !res.ok || !res.op) {
                    showToast(res?.message || '勘探信号破译失败，请稍后重试', 'bad');
                    return;
                }
                const enq = await enqueueCampOp(res.op, '');
                if (enq.ok) {
                    selectedDestinationId = res.region.id;
                    activeRegionDiscoveryModal = {
                        region: res.region,
                        source: res.source || 'procedural',
                        fallback: Boolean(res.fallback),
                    };
                    if (activeExpRingFilter !== 'all' && Number(activeExpRingFilter) !== Number(res.region?.ring || targetRing)) {
                        activeExpRingFilter = 'all';
                    }
                    renderCurrentView();
                }
            } catch (err) {
                showToast(`破译新区域异常：${err?.message || err}`, 'bad');
            } finally {
                discoverRegionBusy = false;
                if (isOpen) renderCurrentView();
            }
            return;
        }
        if (action === 'recruit-survivor' || action === 'recruit-survivor-offer') {
            const survivorId = target.getAttribute('data-survivor-id');
            if (!survivorId) return;
            const prevPreview = lastView?.preview || null;
            const prevSurv = prevPreview?.survivors?.byId?.[survivorId] || null;
            const withOffer = action === 'recruit-survivor-offer';
            if (withOffer && prevSurv) {
                const curDay = Number(prevPreview?.clock?.day) || 1;
                const giftedToday = prevSurv.actionLog?.giftDay === curDay;
                const foodHave = Math.floor(Number(prevPreview?.camp?.resources?.food) || 0);
                if (!giftedToday && foodHave >= 1) {
                    await enqueueCampOp(
                        { v: 1, op: 'survivor-action', survivorId, kind: 'gift', resourceId: 'food' },
                        '',
                        { silentError: true },
                    );
                }
            }
            const preEvalPreview = lastView?.preview || prevPreview;
            const preEvalSurv = preEvalPreview?.survivors?.byId?.[survivorId] || prevSurv;
            const res = await enqueueCampOp({ v: 1, op: 'recruit', survivorId }, '', { silentError: true });
            const nextSurv = lastView?.preview?.survivors?.byId?.[survivorId] || null;
            const recordedCheck = nextSurv?.lastPersuasionCheck
                || (preEvalSurv ? evaluateRecruitPersuasionCheck(preEvalPreview, preEvalSurv, { getAbilityScore }) : null);
            if (res.ok) {
                if (recordedCheck) {
                    lastRecruitCheckBySurvivorId.set(survivorId, { check: recordedCheck, passed: true, message: '' });
                }
                const targetName = nextSurv?.name || prevSurv?.name || survivorId;
                showToast(
                    recordedCheck?.breakdown
                        ? `招募成功！${targetName} 已入营（${recordedCheck.breakdown}）`
                        : `${targetName} 已招募入营`,
                    'info',
                );
            } else {
                const failCheck = res.reason === 'recruit-persuasion-failed'
                    ? (recordedCheck ? { ...recordedCheck, ok: false } : null)
                    : null;
                if (failCheck) {
                    lastRecruitCheckBySurvivorId.set(survivorId, {
                        check: failCheck,
                        passed: false,
                        message: res.message || '',
                    });
                }
                showToast(
                    res.message
                    || (failCheck ? `游说未通过（${failCheck.breakdown}）${failCheck.failAdvice ? ` · ${failCheck.failAdvice}` : ''}` : (res.reason || '招募未通过')),
                    'bad',
                );
                renderCurrentView();
            }
            return;
        }
        if (action === 'send-npc-chat') {
            const meeting = interactState;
            const survivorId = meeting?.targetId;
            const text = meeting?.customTopic.trim();
            const preview = lastView?.preview;
            const surv = preview?.survivors?.byId?.[survivorId];
            if (!text || target.disabled || survivorId === 'lead' || interactionLocked(preview, surv) || !survivorNpcChat?.send) return;
            const { config, scope } = lastView;
            const sameScope = () => !destroyed && scope?.sessionId === lastView?.scope?.sessionId
                && scope?.branchId === lastView?.scope?.branchId && scope?.headTurnId === lastView?.scope?.headTurnId;
            const acuTableData = readSafeAcuTables();
            const recentChat = survivorNpcChat?.getRecentDialogueSnippets?.(survivorId, 2) || [];
            const recentMain = typeof getRecentMainTurns === 'function' ? (getRecentMainTurns() || []) : [];
            const recalled = recallChroniclesForNpc({
                mode: 'npc',
                identity: getRecallIdentity?.(),
                queryText: text,
                recentTurns: [...recentMain.slice(-1), ...recentChat].slice(-2),
                target: surv,
                locationHint: meeting.locationLabel,
                state: preview,
                config: lastView?.config || null,
                stateChronicles: preview?.chronicles || [],
                acuTableData,
                limit: 6,
            });
            try {
                onRecordMemoryRecall?.({
                    at: Date.now(),
                    mode: 'npc',
                    queryText: text.slice(0, 160),
                    source: 'npc-private-chat',
                    targetName: surv?.name || survivorId,
                    entries: recalled.entries,
                    promptBlock: recalled.promptBlock,
                    diagnostics: recalled.diagnostics,
                });
            } catch { /* ignore */ }
            pendingChats.add(survivorId);
            meeting.customTopic = '';
            const field = root.querySelector('[data-camp-interact-topic]');
            if (field) field.value = '';
            let trustDelta = 0;
            let incident = null;
            const sessionId = preview.startConfig?.seed ?? scope?.sessionId ?? 'default';
            const abilityScore = caseAbility(preview);
            let markedClue;
            try {
                // send 在首次 await 前写入玩家消息，立即重绘可同时显示发言和等待状态。
                const response = survivorNpcChat.send({
                    survivorId, survivorName: surv.name, playerText: text,
                    state: preview, config, locationLabel: meeting.locationLabel, acuTableData,
                    recalledChroniclesPrompt: recalled.promptBlock,
                    abilityScore, seed: sessionId,
                    onDialogueCheckTriggered: async result => {
                        if (sameScope() && result.passed && result.op) await enqueueDraftOp(result.op);
                    },
                    onThreatClueUnlocked: ({ op }) => { if (sameScope()) markedClue = op; },
                    // 私聊引擎先派发信任，最后统一派发纪要。只由后者提交本轮关系变化。
                    onTrustChanged: ({ trustDelta: change }) => { trustDelta = change; },
                    onIntrigueClueUpgraded: async ({ op }) => {
                        if (!sameScope() || op?.targetId !== survivorId) return;
                        await enqueueDraftOp(op, op.severity === 'proof' ? '掌握确证' : '记下新的疑点', { silentError: true });
                    },
                    onIncidentTriggered: event => { incident = event; },
                    onChronicleRecorded: async ({ survivorName, reply, favorTags = [] }) => {
                        if (!sameScope()) return;
                        const total = favorTags.reduce((sum, tag) => sum + (parseFavorDelta(tag.parts?.[1] ?? tag.delta) ?? 0), 0);
                        const delta = Math.max(-20, Math.min(20, total));
                        // 在野来访者仍走原好感协议；成员显式传 0，避免自动联动信任。
                        const member = surv.status === 'member';
                        if (delta || (member && trustDelta)) {
                            const result = await enqueueDraftOp({
                                v: 1, op: 'survivor-action', survivorId, action: 'chat-favor', delta,
                                ...(member ? { trustDelta } : {}),
                            });
                            if (!result.ok || !sameScope()) return;
                        }
                        const topic = text.replace(/\s+/g, ' ').trim();
                        const replyFull = String(reply || '').replace(/\s+/g, ' ').trim();
                        if (!delta && (topic.length < 24 || replyFull.length < 80)) return;
                        if (revealsPrivateRole(topic) || revealsPrivateRole(replyFull)) return;
                        const day = preview?.clock?.day || 1;
                        const overview = `在${preview?.camp?.name || '据点'}与${survivorName}交谈，围绕「${topic.slice(0, 40)}」交换了看法。`;
                        const details = `营长谈及「${topic.slice(0, 40)}」，${survivorName}回应：${replyFull.slice(0, 220)}`;
                        const impact = delta ? `${survivorName}好感 ${delta > 0 ? '+' : ''}${delta}` : '长谈留档';
                        await enqueueDraftOp({
                            v: 1,
                            op: 'chronicle-add',
                            chronicleId: `chr_chat_${survivorId}_${Date.now().toString(36)}`,
                            kind: 'interaction',
                            title: `第${day}天·与${survivorName}交谈`,
                            overview,
                            details,
                            impact,
                            summary: `【第${day}天｜交谈】${overview}${survivorName}回应：${replyFull.slice(0, 140)}`,
                            participants: [survivorName],
                            location: preview?.camp?.name || '营地',
                            outcome: 'chat',
                            tags: ['交谈', '营地互动'],
                        }, '');
                    },
                    max_tokens: 2048,
                });
                renderCurrentView();
                const res = await response;
                if (!sameScope()) return;
                if (!res?.ok) {
                    if (interactState === meeting) meeting.customTopic = text;
                    showToast('暂时没有回应', 'info');
                    return;
                }
                if (preview.threat?.active?.status === 'approaching') {
                    const result = markedClue
                        ? { detected: true, clueOp: markedClue, dedupeKey: `${markedClue.threatId}|${markedClue.clueKey}` }
                        : evaluateSilentThreatPerception(preview, { mode: 'npc-chat', npc: surv, sessionId, abilityScore });
                    const active = preview.threat.active;
                    const hint = result.detected && (active.clueBank?.[active.intelLevel]?.text || active.omen);
                    await recordPerception(result, hint ? `${surv.name}：${publicDialogue(hint)}` : '这事有些蹊跷。');
                }
                if (interactState?.targetId === survivorId) survivorNpcChat.markRead?.(survivorId);
                if (incident) await handleChatIncident(survivorId, incident);
            } catch {
                if (sameScope()) showToast('交谈中断', 'bad');
            } finally {
                pendingChats.delete(survivorId);
                if (!destroyed && isOpen) renderCurrentView();
            }
            return;
        }
        if (action === 'clock-advance') {
            const isExpAdvance = target.getAttribute('data-expedition-advance') === '1';
            if (isLeadAway(lastView?.preview) && !isExpAdvance) {
                showToast(`${getLeadName(lastView?.preview)}正在带队探险，基地时间严格随探险剧情推进`, 'info');
                return;
            }
            const steps = Math.max(1, Math.min(4, Number(target.getAttribute('data-steps')) || 1));
            const reason = target.getAttribute('data-reason') || (steps === 1 ? '营地休整' : '结束今日');
            // R4：存在未处置的 pending 活跃袭击时，跨日/结束今日先防呆拦截并展开布防面板，8 秒内二次点击确认才放行
            const pendingRaids = listPendingRaids(lastView?.preview).filter((r) => r && r.status === 'pending');
            const curSlotIdx = Number(lastView?.preview?.clock?.slotIndex ?? lastView?.preview?.clock?.slot ?? 0) || 0;
            const wouldCrossDay = reason === '结束今日' || (curSlotIdx + steps >= 4);
            const arrivedThreat = lastView?.preview?.threat?.active?.status === 'arrived';
            const armKey = `${steps}:${reason}`;
            if (pendingRaids.length > 0 && wouldCrossDay && pendingRaidConfirmKey !== armKey) {
                pendingRaidConfirmKey = armKey;
                if (arrivedThreat) threatAdvanceArmedKey = armKey;
                if (pendingRaidConfirmTimer !== null) clearTimeout(pendingRaidConfirmTimer);
                pendingRaidConfirmTimer = setTimeout(() => {
                    pendingRaidConfirmTimer = null;
                    if (pendingRaidConfirmKey === armKey) {
                        pendingRaidConfirmKey = '';
                        if (isOpen) renderCurrentView();
                    }
                }, 8000);
                pendingRaidConfirmTimer?.unref?.();
                activeTab = 'build';
                activeDrawer = 'threat';
                const firstRaidTitle = pendingRaids[0]?.title || '外围袭击';
                renderCurrentView();
                showToast(`⚠ 当前仍有 ${pendingRaids.length} 起未处置袭击（${firstRaidTitle}）！跨日将按防线自动结算，已为你展开布防面板；8 秒内再次点击确认可放行跨日`, 'bad');
                return;
            }
            // T22：压境威胁已抵近防线时，顶栏时间推进先弹明确预警并二次确认
            if (arrivedThreat && threatAdvanceArmedKey !== armKey) {
                threatAdvanceArmedKey = armKey;
                if (threatAdvanceArmedTimer !== null) clearTimeout(threatAdvanceArmedTimer);
                threatAdvanceArmedTimer = setTimeout(() => {
                    threatAdvanceArmedTimer = null;
                    if (threatAdvanceArmedKey === armKey) {
                        threatAdvanceArmedKey = '';
                        if (isOpen) renderCurrentView();
                    }
                }, 5000);
                threatAdvanceArmedTimer?.unref?.();
                renderCurrentView();
                showToast('危机已至 · 再次点击确认推进', 'bad');
                return;
            }
            disarmPendingRaidConfirm();
            disarmThreatAdvance();
            const prevDay = Number(lastView?.preview?.clock?.day) || 1;
            const prevTotalSlots = Number(lastView?.preview?.clock?.totalSlots) || 0;
            const res = await enqueueCampOp({ v: 1, op: 'clock', advance: steps, reason }, `${reason}（+${steps * 6} 小时）`);
            if (res.ok && lastView?.ok) {
                // 手动跳时段后立刻同步刷新实时锚点与段内偏移，杜绝与 1 秒心跳竞态导致时钟卡滞
                const nextTotalSlots = Number(lastView.preview?.clock?.totalSlots) || (prevTotalSlots + steps);
                latestRtAdvance = null;
                saveRealtimeAnchor(resolveRtScopeKey(lastView), {
                    anchorUtcMs: clockSync.nowUtcMs(),
                    carriedSubSlotMs: 0,
                    lastTotalSlots: nextTotalSlots,
                    wasActive: false,
                }, getSafeLocalStorage());
                const nextDay = Number(lastView.preview?.clock?.day) || prevDay;
                if (nextDay > prevDay) {
                    const allReports = Array.isArray(lastView.preview?.dayReports) ? lastView.preview.dayReports : [];
                    const crossedReports = allReports.filter((r) => Number(r?.nextDay) > prevDay && Number(r?.nextDay) <= nextDay);
                    if (crossedReports.length > 0) {
                        activeDailyReportState = {
                            reports: crossedReports,
                            index: crossedReports.length - 1,
                        };
                        const companionDeaths = [];
                        for (const r of crossedReports) {
                            for (const d of r.injury?.deaths || []) {
                                if (d && d.survivorId !== 'lead') companionDeaths.push(d);
                            }
                            for (const rd of r.raidsAutoSettled || []) {
                                for (const d of rd.deaths || []) {
                                    const sid = typeof d === 'string' ? d : d?.survivorId;
                                    if (sid && sid !== 'lead') {
                                        companionDeaths.push(typeof d === 'string'
                                            ? { survivorId: d, name: lastView.preview?.survivors?.byId?.[d]?.name || d, reason: 'raid' }
                                            : d);
                                    }
                                }
                            }
                        }
                        // 同日减员与 GAME OVER 并存时也先发讣告：讣告 → 黎明简报 → GAME OVER 由 renderCurrentView 串行呈现
                        if (companionDeaths.length > 0) {
                            activeDeathFarewell = {
                                day: nextDay,
                                campName: lastView.preview?.camp?.name || '避难所',
                                deaths: companionDeaths,
                            };
                        }
                    }
                    await maybeDeployPreparedEvent(lastView);
                }
                triggerSilentEventPrefetch(lastView);
                scheduleSpecialEventPregen(lastView);
                renderCurrentView();
            }
            return;
        }
        if (action === 'build-start') {
            const lotId = target.getAttribute('data-lot-id');
            const buildingId = target.getAttribute('data-building-id');
            const name = target.getAttribute('data-building-name') || buildingId;
            const def = getBuildingDefsMap(lastView?.config, lastView?.preview?.customRegistry).get(buildingId);
            if (!isBuildingUnlocked(def, lastView?.preview)) return;
            highlightedBuildId = null;
            const res = await enqueueCampOp({ v: 1, op: 'build-start', lotId, buildingId }, '');
            if (res.ok) {
                const nextLot = lastView?.preview?.camp?.lots?.[lotId] || null;
                const projWorkers = Array.isArray(nextLot?.project?.workers) ? nextLot.project.workers : [];
                const autoAssignedWorkerId = res.autoAssignedWorkerId || projWorkers[0] || null;
                if (nextLot?.project && !autoAssignedWorkerId) {
                    showToast(`已立项：${name}（暂无空闲人手，请点击施工地块手动指派成员）`, 'warn');
                } else if (nextLot?.project && autoAssignedWorkerId) {
                    const workerName = lastView?.preview?.survivors?.byId?.[autoAssignedWorkerId]?.name || autoAssignedWorkerId;
                    showToast(`已立项：${name}（已自动指派 ${workerName} 施工）`, 'info');
                } else {
                    showToast(`已立项：${name}`, 'info');
                }
                const pos = resolveLotMapCoords(lotId, lastView?.preview?.camp);
                if (pos) roaming.nudgeActorToward({ actorId: 'lead', targetX: pos.x, targetY: Math.min(82, pos.y + 6), bubble: `开工！建${name}` });
            }
            return;
        }
        if (action === 'build-upgrade') {
            const lotId = target.getAttribute('data-lot-id');
            const buildingId = target.getAttribute('data-building-id')
                || lastView?.preview?.camp?.lots?.[lotId]?.building?.buildingId;
            const nextLevel = Number(target.getAttribute('data-next-level'))
                || ((lastView?.preview?.camp?.lots?.[lotId]?.building?.level || 1) + 1);
            const res = await enqueueCampOp({ v: 1, op: 'build-upgrade', lotId, buildingId, level: nextLevel }, '已开始扩建');
            if (res.ok) {
                const pos = resolveLotMapCoords(lotId, lastView?.preview?.camp);
                if (pos) roaming.nudgeActorToward({ actorId: 'lead', targetX: pos.x, targetY: Math.min(82, pos.y + 6), bubble: '扩建施工！' });
            }
            return;
        }
        if (action === 'set-edict') {
            const edictId = target.getAttribute('data-edict-id') || 'none';
            const edict = getEdictDef(edictId);
            const meta = SCHEDULE_DISPLAY_META[edict.id];
            const effPct = Math.round((Number(edict.workEffDelta) || 0) * 100);
            const mDelta = Number(edict.dailyMoraleDelta) || 0;
            const summaryNote = `工效 ${effPct > 0 ? `+${effPct}%` : `${effPct}%`} · 士气 ${mDelta > 0 ? `+${mDelta}` : `${mDelta}`}/日`;
            await enqueueCampOp(
                { v: 1, op: 'edict', edictId: edict.id },
                `已切换作息排班：${meta?.title || edict.name}（${summaryNote}）`,
            );
            return;
        }
        if (action === 'raid-auto') {
            const raidId = target.getAttribute('data-raid-id');
            if (!raidId) return;
            const res = await enqueueCampOp({ v: 1, op: 'raid-respond', raidId, mode: 'defend-auto' }, '');
            if (res?.ok !== false) {
                const resolvedRaid = lastView?.preview?.raids?.byId?.[raidId] || null;
                if (resolvedRaid) {
                    resolvedEventOutcome = buildRaidOutcomeModal(resolvedRaid);
                    renderCurrentView();
                } else {
                    showToast('防线迎击已完成结算', 'info');
                }
            }
            return;
        }
        if (action === 'raid-fight') {
            const raidId = target.getAttribute('data-raid-id');
            const combatId = target.getAttribute('data-combat-id') || undefined;
            if (!raidId) return;
            const res = await enqueueCampOp(
                { v: 1, op: 'raid-respond', raidId, mode: 'fight-in-person', ...(combatId ? { combatId } : {}) },
                '已进入亲自迎战部署',
            );
            if (res.ok && typeof onStartRaidCombat === 'function') {
                const raid = lastView?.preview?.raids?.byId?.[raidId] || null;
                await onStartRaidCombat({ raidId, combatId: raid?.combatId || combatId, encounter: raid?.encounter || null });
            }
            return;
        }
        if (action === 'build-cancel') {
            const lotId = target.getAttribute('data-lot-id');
            await enqueueCampOp({ v: 1, op: 'build-cancel', lotId }, '已取消施工并退还资源');
            return;
        }
        if (action === 'build-demolish') {
            const lotId = target.getAttribute('data-lot-id');
            const buildingId = target.getAttribute('data-building-id')
                || lastView?.preview?.camp?.lots?.[lotId]?.building?.buildingId;
            const bName = target.getAttribute('data-building-name') || '建筑';
            await enqueueCampOp({ v: 1, op: 'build-demolish', lotId, ...(buildingId ? { buildingId } : {}) }, `已拆除 ${bName}（退还 50% 建材）`);
            return;
        }
        if (action === 'assign-worker') {
            const post = target.getAttribute('data-post');
            const select = root?.querySelector(`[data-camp-assign-select="${post}"]`);
            const survivorId = select ? String(select.value || '').trim() : '';
            if (!survivorId) {
                showToast('请先选择可指派的成员', 'bad');
                return;
            }
            const sName = lastView?.preview?.survivors?.byId?.[survivorId]?.name || (survivorId === 'lead' ? '营长' : survivorId);
            const prevPost = lastView?.preview?.camp?.assignments?.[survivorId] || '';
            const prevText = prevPost ? formatAssignmentLabel(prevPost, lastView?.preview?.camp, lastView?.config) : '';
            const isBuildPost = String(post || '').startsWith('build:');
            const toastMsg = isBuildPost
                ? `已指派 ${sName} 施工，工期时钟已启动`
                : (prevText ? `已调派 ${sName}（原：${prevText}）` : `已指派 ${sName}`);
            const res = await enqueueCampOp({ v: 1, op: 'assign', survivorId, post }, toastMsg);
            if (res?.ok !== false) assignSelectionByPost.delete(post);
            if (res?.ok !== false && isBuildPost) {
                kickstartRealtimeClockAnchor(lastView);
            }
            return;
        }
        if (action === 'unassign-worker') {
            const survivorId = target.getAttribute('data-survivor-id');
            if (!survivorId) return;
            // 撤守本身就能解除驻岗锁，仅拦截尚未完成的设施作业。
            const jobLock = survivorId === 'lead' && getLeadBuildingUseLock(lastView?.preview);
            if (jobLock) {
                showToast(jobLock.message, 'info');
                return;
            }
            const sName = lastView?.preview?.survivors?.byId?.[survivorId]?.name || (survivorId === 'lead' ? '营长' : survivorId);
            await enqueueCampOp({ v: 1, op: 'unassign', survivorId }, `已撤回 ${sName}`);
            return;
        }
        if (action === 'remove-draft') {
            const itemId = target.getAttribute('data-draft-id');
            if (!itemId || !lastView?.scope || !draftsStore) return;
            wait();
            const removed = await writeCampDraft(() => draftsStore.removeOp(lastView.scope, itemId));
            if (removed?.ok === false) return showToast(removed.message || '撤销失败', 'bad');
            await refresh();
            showToast('已撤销该待提交操作', 'info');
        }
    }

    // R21：告急补救建议全部由配置推导（不写死设施名）：空岗的产出设施 → 买得起的可建产出设施 → 材料缺口对应的出路
    function buildSupplyRemedies(preview, config, resId) {
        const camp = preview?.camp;
        const customRegistry = preview?.customRegistry || null;
        const bDefs = getBuildingDefsMap(config, customRegistry);
        const resDefs = getResourceDefsMap(config);
        const resName = (id) => resolveCampResourceLabel(id, resDefs);
        const lots = Object.values(camp?.lots || {});
        const have = (id) => Number(camp?.resources?.[id]) || 0;
        const lotBiome = (lot) => lot.biome || getZoneById(preview, lot.zoneId || activeZoneId)?.biome || 'yard';
        const openLots = lots.filter((lot) => lot.unlocked && !lot.building && !lot.project);
        const staffGaps = (rid) => lots.flatMap((lot) => {
            if (!lot.building) return [];
            const bDef = bDefs.get(lot.building.buildingId);
            const lv = bDef?.levels?.[(lot.building.level || 1) - 1];
            const slots = resolveBuildingWorkerSlots(bDef, lv);
            const workers = Array.isArray(lot.workers) ? lot.workers.length : 0;
            if (!(Number(lv?.effects?.produce?.[rid]) > 0) || slots <= 0 || workers >= slots) return [];
            return [{ kind: 'staff', lotId: lot.id, buildingId: lot.building.buildingId, text: `「${bDef?.name || lot.building.buildingId}」· ${lot.label || lot.id} · 值守 ${workers}/${slots} · ${resName(rid)}增产` }];
        });
        const producers = (rid) => (config?.buildings || []).flatMap((bDef) => {
            if (!isBuildingUnlocked(bDefs.get(bDef.id) || bDef, preview)) return [];
            const lv1 = bDef.levels?.[0];
            const amt = Number(lv1?.effects?.produce?.[rid]) || 0;
            if (amt <= 0) return [];
            const fitLots = openLots.filter((lot) => (bDef.ring == null || bDef.ring === lot.ring) && isBuildingAllowedInBiome(lotBiome(lot), bDef).ok);
            if (!fitLots.length) return [];
            const missing = Object.entries(getBuildStartCost(lv1.cost, preview) || {})
                .filter(([r, a]) => have(r) + 1e-9 < Number(a))
                .map(([r, a]) => ({ resId: r, need: Number(a), have: have(r) }));
            if (missing.length) return [{ bDef, amt, lot: fitLots[0], missing }];
            const lot = fitLots.find((l) => applyBuildStart(
                cloneCampForProbe(camp),
                config,
                { v: 1, op: 'build-start', lotId: l.id, buildingId: bDef.id },
                { day: preview?.clock?.day || 1, customRegistry, state: preview },
            ).ok);
            return lot ? [{ bDef, amt, lot, missing }] : [];
        });
        const buildable = (list, rid) => list.filter((p) => !p.missing.length)
            .map((p) => ({ kind: 'build', lotId: p.lot.id, buildingId: p.bDef.id, text: `可建「${p.bDef.name || p.bDef.id}」· ${p.lot.label || p.lot.id}，日产${resName(rid)}+${p.amt}` }));
        const mainProducers = producers(resId);
        const items = [...staffGaps(resId), ...buildable(mainProducers, resId)];
        const seenGap = new Set();
        for (const p of mainProducers.filter((x) => x.missing.length)) {
            const gapText = p.missing.map((m) => `${resName(m.resId)} ${formatNumber(m.have)}/${formatNumber(m.need)}`).join('、');
            items.push({ kind: 'gap', lotId: p.lot.id, buildingId: p.bDef.id, text: `「${p.bDef.name || p.bDef.id}」缺 ${gapText}` });
            for (const m of p.missing) {
                if (seenGap.has(m.resId)) continue;
                seenGap.add(m.resId);
                const sub = [...staffGaps(m.resId), ...buildable(producers(m.resId), m.resId)];
                if (sub.length) items.push(...sub.map((s) => ({ ...s, depth: 1 })));
                else items.push({ kind: 'none', depth: 1, text: `营地暂无${resName(m.resId)}的产出出路，可外出搜刮` });
            }
        }
        return items;
    }

    function renderSupplyRemedyHtml(preview, config, resId, resLabel) {
        const kindLabel = { staff: '空岗', build: '可建', gap: '缺料', none: '无出路' };
        const rows = buildSupplyRemedies(preview, config, resId).map((it) => {
            const inner = `<span class="igs-camp-remedy-kind" data-kind="${it.kind}">${kindLabel[it.kind]}</span><span class="igs-camp-remedy-text">${escapeHtml(it.text)}</span>`;
            return it.lotId
                ? `<button type="button" class="igs-camp-remedy-item" data-depth="${it.depth || 0}" data-remedy-kind="${it.kind}" data-camp-action="open-desk-lot" data-lot-id="${escapeHtml(it.lotId)}"${it.buildingId ? ` data-building-id="${escapeHtml(it.buildingId)}"` : ''}>${inner}</button>`
                : `<div class="igs-camp-remedy-item" data-depth="${it.depth || 0}" data-remedy-kind="${it.kind}">${inner}</div>`;
        }).join('');
        const hasActiveCaravan = Array.isArray(preview?.diplomacy?.activeCaravans) && preview.diplomacy.activeCaravans.length > 0;
        const caravanRemedyBtn = (resId === 'food' || resId === 'water') && hasActiveCaravan
            ? '<button type="button" class="igs-camp-remedy-item" data-remedy-kind="trade" data-camp-action="open-strategy-diplomacy"><span class="igs-camp-remedy-kind" data-kind="build">行市</span><span class="igs-camp-remedy-text">商队在营 · 前往「战略 → 聚落实时行市」救急采购</span></button>'
            : '';
        return `
          <div class="igs-camp-remedy-panel" data-camp-supply-remedy="${escapeHtml(resId)}">
            <div class="igs-camp-remedy-title">${escapeHtml(resLabel)}补救建议</div>
            ${rows || '<div class="igs-camp-remedy-item" data-remedy-kind="none"><span class="igs-camp-remedy-text">据点内暂无可派工或可建的出路</span></div>'}
            ${caravanRemedyBtn}
            <button type="button" class="igs-camp-remedy-item" data-remedy-kind="explore" data-camp-action="switch-tab" data-tab="expedition"><span class="igs-camp-remedy-kind" data-kind="explore">探索</span><span class="igs-camp-remedy-text">外出搜刮物资 · 前往探索页</span></button>
          </div>
        `;
    }

    function renderLotDetailHtml(view) {
        const { config, preview } = view;
        const camp = preview.camp;
        const clock = preview.clock;
        const lotIds = Object.keys(getLotsForZone(camp, activeZoneId));
        if (!selectedLotId || !camp.lots[selectedLotId]) {
            selectedLotId = lotIds.find((id) => camp.lots[id].unlocked && !camp.lots[id].building && !camp.lots[id].project)
                || lotIds[0]
                || null;
        }
        const lot = selectedLotId ? camp.lots[selectedLotId] : null;
        if (!lot) {
            return '<div class="igs-camp-section"><div class="igs-camp-section-title">暂无可选地块</div></div>';
        }

        const customRegistry = preview?.customRegistry || null;
        const bDefs = getBuildingDefsMap(config, customRegistry);
        const resDefs = getResourceDefsMap(config);
        const roster = resolveCampRoster(preview, getAbilityScore);
        const assignments = camp.assignments || {};

        const sortAssignCandidates = (list) => list.slice().sort((a, b) => {
            const pa = assignments[a.id] || '';
            const pb = assignments[b.id] || '';
            const rank = (p) => (!p ? 0 : (p.startsWith('build:') ? 2 : 1));
            return rank(pa) - rank(pb) || (a.id === 'lead' ? 1 : -1);
        });

        const construction = lot.project?.status === 'building';
        const building = construction ? lot.project : lot.building;
        const def = bDefs.get(building?.buildingId);
        const facility = !construction && def ? {
            id: def.id, category: def.category,
            effects: getEffectiveBuildingLevelDef(def.id, building.level || 1, building.branch, config, preview.customRegistry)?.effects,
        } : def;
        const specialtyLabel = (id) => {
            const { bonusLabel } = getBuildingSpecialtyBonus(preview.survivors?.byId?.[id], facility, { isConstruction: construction });
            return bonusLabel ? ` · 专精对口 · ${bonusLabel}` : '';
        };


        // R18/R28：下拉按岗位恢复玩家的选择；默认跳过体力归零、重伤及以上的成员；选项写明体力 / 精力 / 透支状态
        const renderAssignSelect = (post, candidates, describeSkill) => {
            const rows = candidates.map((m) => {
                const surv = preview?.survivors?.byId?.[m.id];
                const vitals = ensureSurvivorVitals(surv);
                const vitalTier = getSurvivorVitalTier(surv);
                const injuryVal = Math.round(Number(surv?.injury) || 0);
                const injuryTier = describeInjuryTier(injuryVal);
                const unfit = vitals.stamina <= 0 || ['severe', 'critical', 'fatal'].includes(injuryTier.id);
                return { m, vitals, vitalTier, injuryVal, injuryTier, unfit };
            });
            const saved = assignSelectionByPost.get(post);
            const chosen = rows.find((r) => r.m.id === saved) || rows.find((r) => !r.unfit) || rows[0];
            const options = rows.map((r) => {
                const curPost = assignments[r.m.id];
                const cur = curPost ? `·原:${formatAssignmentLabel(curPost, camp, config)}` : '·闲';
                const state = [`体${Math.round(r.vitals.stamina)}/精${Math.round(r.vitals.energy)}`];
                if (r.vitalTier.tier !== 'fresh') state.push(r.vitalTier.label);
                if (r.injuryVal > 0) state.push(`${r.injuryTier.label}${r.injuryVal}%`);
                return `<option value="${escapeHtml(r.m.id)}"${r === chosen ? ' selected' : ''}>${escapeHtml(`${r.m.name} · ${describeSkill(r.m)}${specialtyLabel(r.m.id)} · ${state.join(' ')} ${cur}`)}</option>`;
            }).join('');
            const chosenPrevPost = chosen ? (assignments[chosen.m.id] || '') : '';
            const reassignHint = `<div class="igs-camp-reason" data-camp-reassign-hint="${escapeHtml(post)}"${chosenPrevPost ? '' : ' style="display:none;"'}>${chosenPrevPost ? `⚠ 将从原岗位「${escapeHtml(formatAssignmentLabel(chosenPrevPost, camp, config))}」撤下` : ''}</div>`;
            const hint = rows.every((r) => r.unfit)
                ? `<div class="igs-camp-reason" data-camp-assign-hint="${escapeHtml(post)}">可派成员都已体力归零或重伤，已默认选中 ${escapeHtml(chosen.m.name)}，派出前请确认</div>${reassignHint}`
                : reassignHint;
            return { selectHtml: `<select class="igs-camp-select" data-camp-assign-select="${escapeHtml(post)}">${options}</select>`, hint };
        };
        const strSkill = (m) => formatCompactAbilityTag('str', m.abilityScore('str'));

        let headThumbHtml;
        if (!lot.unlocked) {
            headThumbHtml = tileArtImg('locked', 24, 'igs-camp-head-art');
        } else if (lot.building) {
            const bDef = bDefs.get(lot.building.buildingId);
            headThumbHtml = buildingArtImg(lot.building.buildingId, bDef?.category, 24, 'igs-camp-head-art');
        } else if (lot.project) {
            const pDef = bDefs.get(lot.project.buildingId);
            headThumbHtml = buildingArtImg(lot.project.buildingId, pDef?.category, 24, 'igs-camp-head-art');
        } else {
            headThumbHtml = tileArtImg('empty', 24, 'igs-camp-head-art');
        }

        const lotTopDur = Math.round(Number(lot.durability ?? 100));
        const lotTopCanRepair = Boolean(lot.building && !(lot.project && lot.project.status === 'building') && lotTopDur < 85);
        const lotTopRepairRunning = lotTopCanRepair
            && (camp.workQueue || []).some((j) => j && j.status === 'running' && j.kind === 'repair' && j.targetId === lot.id);
        const lotTopRepairBtnHtml = lotTopCanRepair
            ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-lot-top-repair="1" data-direct-repair="1" data-camp-action="start-camp-work" data-work-kind="repair" data-target-id="${escapeHtml(lot.id)}" ${lotTopRepairRunning ? 'disabled' : ''}>${lotTopRepairRunning ? '抢修中…' : `抢修 (${lotTopDur}%)`}</button>`
            : '';

        const lotHeader = `
          <div class="igs-camp-section-head">
            <div class="igs-camp-section-title">
              ${headThumbHtml}
              <span>${escapeHtml(lot.label || lot.id)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              ${lotTopRepairBtnHtml}
              <span class="igs-camp-tag" data-tone="${lot.unlocked ? 'accent' : 'bad'}">R${lot.ring} · ${lot.unlocked ? '已解锁' : '未解锁'}</span>
            </div>
          </div>
        `;

        // 1. 待清障废墟地块 / 未解锁外环
        if (lot.needsClear) {
            const clearCostPills = renderCostPills(lot.clearCost || { wood: 4, scrap: 2 }, camp.resources, resDefs);
            const clearRewardBits = Object.entries(lot.clearReward || {})
                .filter(([, v]) => Number(v) > 0)
                .map(([k, v]) => `${resDefs.get(k)?.name || OUTCOME_RES_LABEL[k] || k} +${formatNumber(v)}`);
            if (Number(lot.clearBonusKw) > 0) clearRewardBits.push(`常驻电网 +${lot.clearBonusKw}kW`);
            return `
              <div class="igs-camp-section" data-lot-needs-clear="1">
                ${lotHeader}
                <div class="igs-camp-feature-banner">
                  ${tileArtImg('locked', 56, 'igs-camp-card-art')}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-kv-row"><span class="igs-camp-tag" data-tone="warn">废墟阻障 · 清障后解锁营位</span></div>
                    <div class="igs-camp-kv-row">${clearCostPills}</div>
                    ${clearRewardBits.length ? `<div class="igs-camp-kv-row">${clearRewardBits.map((r) => `<span class="igs-camp-tag" data-tone="good">预计收获 ${escapeHtml(r)}</span>`).join('')}</div>` : ''}
                  </div>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="lot-clear" data-lot-id="${escapeHtml(lot.id)}">立即清障拓地</button>
                </div>
              </div>
            `;
        }
        if (!lot.unlocked) {
            return `
              <div class="igs-camp-section">
                ${lotHeader}
                <div class="igs-camp-feature-banner">
                  ${tileArtImg('locked', 56, 'igs-camp-card-art')}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-reason">需升级围墙解锁至第 ${lot.ring} 环</div>
                  </div>
                </div>
              </div>
            `;
        }

        const blocks = [];

        // 2. 在建 / 升级中项目
        if (lot.project && lot.project.status === 'building') {
            const proj = lot.project;
            const pDef = bDefs.get(proj.buildingId);
            const buildPost = `build:${lot.id}`;
            const activeWorkers = Array.isArray(proj.workers) ? proj.workers : [];
            const refundRate = proj.progress === 0 ? '100%' : '50%';
            const candidates = sortAssignCandidates(roster.filter((m) => assignments[m.id] !== buildPost));

            const workerRows = activeWorkers.length
                ? activeWorkers.map((wId) => {
                    const m = roster.find((x) => x.id === wId) || { id: wId, name: wId, abilityScore: () => 10 };
                    const score = m.abilityScore('str');
                    const mult = abilityEfficiencyMultiplier(score);
                    return `
                      <div class="igs-camp-worker-row">
                        <span class="igs-camp-worker-info">${uiArtImg('hammer', 22, 'igs-camp-mini-art')} <strong>${escapeHtml(m.name)}</strong> <span class="igs-camp-tag">STR ${score} · ×${mult.toFixed(2)}${escapeHtml(specialtyLabel(wId))}</span></span>
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="unassign-worker" data-survivor-id="${escapeHtml(wId)}">撤回</button>
                      </div>
                    `;
                }).join('')
                : '<div class="igs-camp-muted-note">待派工</div>';

            const buildAssign = candidates.length ? renderAssignSelect(buildPost, candidates, strSkill) : null;
            const assignBar = buildAssign
                ? `
                  <div class="igs-camp-assign-bar">
                    ${buildAssign.selectHtml}
                    <button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="assign-worker" data-post="${escapeHtml(buildPost)}">指派施工</button>
                  </div>
                  ${buildAssign.hint}
                `
                : '';

            const liveBuildTask = (latestRtAdvance?.tasks || []).find((t) => t.id === `build:${lot.id}`) || null;
            const buildPct = liveBuildTask
                ? liveBuildTask.liveProgressPct
                : (proj.buildDays > 0 ? Math.min(100, Math.round((proj.progress / proj.buildDays) * 100)) : 0);
            const buildRemText = liveBuildTask
                ? (liveBuildTask.pausedByLeadExpedition
                    ? `${buildPct}% · 亲征暂停（剩余：${liveBuildTask.liveRemainingText}）`
                    : `${buildPct}% · 剩余：${liveBuildTask.liveRemainingText}`)
                : (activeWorkers.length > 0
                    ? `${buildPct}% · 施工中`
                    : '待派工');
            blocks.push(`
              <div class="igs-camp-section">
                ${lotHeader}
                <div class="igs-camp-feature-banner">
                  ${buildingArtImg(proj.buildingId, pDef?.category, 56, 'igs-camp-card-art')}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-kv-row">
                      <span class="igs-camp-tag" data-tone="accent">${proj.kind === 'upgrade' ? '升级施工中' : '新建施工中'}：${escapeHtml(pDef?.name || proj.buildingId)} Lv.${proj.targetLevel}</span>
                      <span class="igs-camp-tag">进度 ${proj.progress}/${proj.buildDays} 天</span>
                      <span class="igs-camp-tag">日建造力 ${formatNumber(proj.buildPower)}</span>
                    </div>
                  </div>
                </div>
                <div class="igs-work-row">
                  <div style="display:flex;justify-content:space-between;font-size:11.5px;color:${activeWorkers.length > 0 ? '#e8edf5' : '#9cc6ee'};">
                    <span>${activeWorkers.length > 0 ? '工程进度' : '尚未派工'}</span>
                    <span data-live-job-rem="build:${escapeHtml(lot.id)}">${escapeHtml(buildRemText)}</span>
                  </div>
                  <div class="igs-work-bar-track"><div class="igs-work-bar-fill" data-live-job-bar="build:${escapeHtml(lot.id)}" style="width:${buildPct}%"></div></div>
                </div>
                <div class="igs-camp-worker-list">${workerRows}</div>
                ${assignBar}
                <div>
                  <button type="button" class="igs-camp-btn" data-variant="danger" data-camp-action="build-cancel" data-lot-id="${escapeHtml(lot.id)}">取消施工（退还 ${refundRate}）</button>
                </div>
              </div>
            `);
        }

        // 3. 已建成建筑详情 + 生产岗派工 + 升级入口
        if (lot.building) {
            const bDef = bDefs.get(lot.building.buildingId);
            const curLv = lot.building.level || 1;
            const lvDef = getEffectiveBuildingLevelDef(lot.building.buildingId, curLv, lot.building.branch, config, customRegistry);
            const nextLvDef = bDef?.levels?.[curLv] || null;
            const slots = Number(lvDef?.workerSlots) || 0;
            const abKey = bDef?.ability || 'str';
            const effectTags = summarizeEffects(lvDef, resDefs, bDef);

            let workerSection = '';
            if (slots > 0) {
                const post = lot.id;
                const activeWorkers = Array.isArray(lot.workers) ? lot.workers : [];
                const candidates = sortAssignCandidates(roster.filter((m) => assignments[m.id] !== post));
                const rows = activeWorkers.length
                    ? activeWorkers.map((wId) => {
                        const m = roster.find((x) => x.id === wId) || { id: wId, name: wId, abilityScore: () => 10 };
                        const score = m.abilityScore(abKey);
                        const mult = abilityEfficiencyMultiplier(score);
                        return `
                          <div class="igs-camp-worker-row">
                            <span class="igs-camp-worker-info">${uiArtImg('people', 22, 'igs-camp-mini-art')} <strong>${escapeHtml(m.name)}</strong> <span class="igs-camp-tag">${ABILITY_LABEL[abKey] || abKey} ${score} · ×${mult.toFixed(2)}${escapeHtml(specialtyLabel(wId))}</span></span>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="unassign-worker" data-survivor-id="${escapeHtml(wId)}">撤回</button>
                          </div>
                        `;
                    }).join('')
                    : `<div class="igs-camp-muted-note">无人值守 · ${isManufacturingBuilding(bDef?.id, bDef) ? '停工' : '低效运转'}</div>`;

                const postAssign = activeWorkers.length < slots && candidates.length
                    ? renderAssignSelect(post, candidates, (m) => formatCompactAbilityTag(abKey, m.abilityScore(abKey)))
                    : null;
                const assignBar = postAssign
                    ? `
                      <div class="igs-camp-assign-bar">
                        ${postAssign.selectHtml}
                        <button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="assign-worker" data-post="${escapeHtml(post)}">派工值守</button>
                      </div>
                      ${postAssign.hint}
                    `
                    : '';

                workerSection = `
                  <div class="igs-camp-kv-row">
                    <span class="igs-camp-tag" data-tone="${lot.efficiencyMult > 0 ? 'good' : 'bad'}">岗位 ${activeWorkers.length}/${slots} · 效率 ×${Number(lot.efficiencyMult || 0).toFixed(2)}</span>
                    <span class="igs-camp-tag">关联属性：${ABILITY_LABEL[abKey] || abKey}</span>
                  </div>
                  <div class="igs-camp-worker-list">${rows}</div>
                  ${assignBar}
                `;
            }

            let upgradeSection = '';
            if (nextLvDef && !lot.project) {
                const probe = applyBuildUpgrade(
                    cloneCampForProbe(camp),
                    config,
                    { v: 1, op: 'build-upgrade', lotId: lot.id, buildingId: lot.building.buildingId, level: nextLvDef.level },
                    { day: clock.day, customRegistry, state: preview },
                );
                const nextEffects = summarizeEffects(nextLvDef, resDefs, bDef);
                upgradeSection = `
                  <div class="igs-camp-build-card" data-disabled="${probe.ok ? '0' : '1'}">
                    ${buildingArtImg(lot.building.buildingId, bDef?.category, 66, 'igs-camp-card-art', nextLvDef.level)}
                    <div class="igs-camp-build-card-body">
                      <div class="igs-camp-build-top">
                        <span class="igs-camp-build-name">升级至 Lv.${nextLvDef.level} <span class="igs-camp-tag">${nextLvDef.buildDays} 天</span></span>
                        <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="build-upgrade" data-lot-id="${escapeHtml(lot.id)}" data-building-id="${escapeHtml(lot.building.buildingId)}" data-next-level="${nextLvDef.level}" ${probe.ok ? '' : 'disabled'}>开工升级</button>
                      </div>
                      <div class="igs-camp-kv-row">${renderCostPills(nextLvDef.cost, camp.resources, resDefs)}</div>
                      <div class="igs-camp-kv-row">${nextEffects.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}</div>
                      ${probe.ok ? '' : `<div class="igs-camp-reason">${escapeHtml(probe.message || probe.reason)}</div>`}
                    </div>
                  </div>
                `;
            } else if (curLv === 2 && !lot.project && bDef?.branches && (bDef.branches.A || bDef.branches.B)) {
                const branchCards = ['A', 'B'].map((brKey) => {
                    const brDef = bDef.branches[brKey];
                    if (!brDef) return '';
                    const probe = applyBuildUpgradeBranch(
                        cloneCampForProbe(camp),
                        config,
                        { v: 1, op: 'upgrade-branch', lotId: lot.id, branch: brKey, buildingId: lot.building.buildingId },
                        { day: clock.day, customRegistry, state: preview },
                    );
                    const brEffects = summarizeEffects({ ...brDef, level: 3 }, resDefs, bDef);
                    if (brDef.powerGenKw) brEffects.push(`发电 +${brDef.powerGenKw}kW`);
                    if (brDef.powerDrawKw) brEffects.push(`功耗 ${brDef.powerDrawKw}kW`);
                    if (brDef.heatOutput) brEffects.push(`产热 +${brDef.heatOutput}`);
                    return `
                      <div class="igs-camp-build-card igs-camp-branch-card" data-branch="${brKey}" data-disabled="${probe.ok ? '0' : '1'}">
                        <div class="igs-camp-build-card-body">
                          <div class="igs-camp-build-top">
                            <span class="igs-camp-build-name">Lv.3${brKey} · ${escapeHtml(brDef.name || `分支 ${brKey}`)} <span class="igs-camp-tag">${brDef.buildDays || 2} 天</span></span>
                            <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="upgrade-branch" data-lot-id="${escapeHtml(lot.id)}" data-building-id="${escapeHtml(lot.building.buildingId)}" data-branch="${brKey}" ${probe.ok ? '' : 'disabled'}>专精升级</button>
                          </div>
                          ${brDef.description ? `<div class="igs-camp-muted-note">${escapeHtml(brDef.description)}</div>` : ''}
                          <div class="igs-camp-kv-row">${renderCostPills(brDef.cost, camp.resources, resDefs)}</div>
                          <div class="igs-camp-kv-row">${brEffects.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}</div>
                          ${probe.ok ? '' : `<div class="igs-camp-reason">${escapeHtml(probe.message || probe.reason)}</div>`}
                        </div>
                      </div>
                    `;
                }).join('');
                upgradeSection = `<div class="igs-camp-branch-group" data-lot-branch-upgrade="1"><div class="igs-camp-section-subtitle">Lv.3 专精</div>${branchCards}</div>`;
            }

            const curDur = Math.round(Number(lot.durability ?? 100));
            const durInfo = getDurabilityStatus(curDur);
            const isDestroyed = curDur <= 0 || durInfo.status === 'halted';
            const repRunning = (camp.workQueue || []).some((j) => j && j.status === 'running' && j.kind === 'repair' && j.targetId === lot.id);
            const durStateLabel = `（${durInfo.label}）`;
            const isPoweredOn = lot.powerEnabled !== false;
            const powerDrawVal = Number(bDef?.powerDrawKw || 0);
            const powerGenVal = Number(bDef?.powerGenKw || 0);
            const powerControlBlock = `
              <div class="igs-camp-power-row" data-lot-power-row="1">
                <div class="igs-camp-kv-row">
                  <span class="igs-camp-tag" data-tone="${isPoweredOn ? 'good' : 'warn'}">${isPoweredOn ? '通电' : '已拉闸'}</span>
                  ${powerGenVal > 0 ? `<span class="igs-camp-tag" data-tone="good">发电 +${powerGenVal}kW</span>` : ''}
                  ${powerDrawVal > 0 ? `<span class="igs-camp-tag">功耗 ${powerDrawVal}kW</span>` : ''}
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="power-toggle" data-lot-id="${escapeHtml(lot.id)}" data-power-enabled="${isPoweredOn ? '1' : '0'}">${isPoweredOn ? '拉闸停电' : '恢复通电'}</button>
              </div>
            `;

            const maxModSlots = Math.max(1, Number(bDef?.maxModSlots) || 2);
            const installedModIds = Array.isArray(lot.mods) ? lot.mods : [];
            const customModDefs = Object.values(customRegistry?.mods || {}).filter((mod) =>
                mod && !mod.lockedByResearch && !customRegistry.byId?.[mod.id]?.lockedByResearch);
            const allModDefs = [...customModDefs, ...FACILITY_MODS_CATALOG];
            const compatibleAvailableMods = allModDefs.filter((m) => {
                if (!m || !m.id || installedModIds.includes(m.id)) return false;
                const allowed = Array.isArray(m.allowedCategories) ? m.allowedCategories : ['all'];
                return allowed.includes('all') || !bDef?.category || allowed.includes(bDef.category);
            });
            const installedModsHtml = installedModIds.length
                ? installedModIds.map((mId) => {
                    const md = getFacilityModDef(mId, customRegistry);
                    return `
                      <div class="igs-camp-mod-row" data-installed-mod="${escapeHtml(mId)}">
                        <div class="igs-camp-mod-copy">
                          <strong>${escapeHtml(md?.name || mId)}${md?.isCustom ? ' <span class="igs-camp-tag" data-tone="accent">自创</span>' : ''}</strong>
                          <span>${escapeHtml(md?.description || '')}</span>
                        </div>
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="mod-remove" data-lot-id="${escapeHtml(lot.id)}" data-mod-id="${escapeHtml(mId)}">拆卸入库</button>
                      </div>
                    `;
                }).join('')
                : '';
            const canInstallMoreMods = installedModIds.length < maxModSlots && compatibleAvailableMods.length > 0;
            const modPickerHtml = canInstallMoreMods
                ? `
                  <div class="igs-camp-mod-catalog">
                    ${compatibleAvailableMods.slice(0, 8).map((md) => {
                        const invCount = Number(camp.modInventory?.[md.id]) || 0;
                        const costText = invCount > 0
                            ? `库存 ×${invCount} 免费转移`
                            : Object.entries(md.cost || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${resDefs.get(k)?.name || OUTCOME_RES_LABEL[k] || k}${v}`).join(' ');
                        return `
                          <div class="igs-camp-mod-opt">
                            <div class="igs-camp-mod-copy">
                              <strong>${escapeHtml(md.name)}${md.isCustom ? ' <span class="igs-camp-tag" data-tone="accent">自创</span>' : ''}</strong>
                              <span>${escapeHtml(md.description || '')} · ${escapeHtml(costText || '免费')}</span>
                            </div>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="mod-install" data-lot-id="${escapeHtml(lot.id)}" data-mod-id="${escapeHtml(md.id)}">安装</button>
                          </div>
                        `;
                    }).join('')}
                  </div>
                `
                : '';
            const modsSection = `
              <div class="igs-camp-mod-section" data-lot-mod-section="1">
                <div class="igs-camp-section-subtitle">改装 · ${installedModIds.length}/${maxModSlots}</div>
                ${installedModsHtml}
                ${modPickerHtml}
              </div>
            `;

            const customBpForLot = customRegistry?.byId?.[lot.building.buildingId] || null;
            const customArchiveHtml = customBpForLot && customBpForLot.visualSpec
                ? `<div class="igs-camp-lot-bp-archive">${renderBlueprintArchiveCardHtml(customBpForLot, { showApprovalActions: false })}</div>`
                : '';

            const demolishBlock = lot.ring > 0 && !lot.project
                ? `
                  <div style="display:flex;justify-content:flex-end;padding-top:2px;">
                    <button
                      type="button"
                      class="igs-camp-btn"
                      data-variant="danger"
                      data-size="sm"
                      data-camp-action="build-demolish"
                      data-lot-id="${escapeHtml(lot.id)}"
                      data-building-id="${escapeHtml(lot.building.buildingId)}"
                      data-building-name="${escapeHtml(bDef?.name || lot.building.buildingId)}"
                    >拆除</button>
                  </div>
                `
                : '';

            const durabilityBlock = `
              <div class="igs-work-row" style="flex-direction:column;gap:5px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;">
                  <span style="font-size:11.5px;color:${curDur < 40 ? '#ff9c9e' : (curDur < 80 ? '#a6c6f0' : '#8edba8')};" data-facility-durability="${curDur}"${isDestroyed ? ' data-facility-stalled="1"' : ''}>
                    设施耐久 <strong>${curDur}%</strong>${escapeHtml(durStateLabel)}
                  </span>
                  ${curDur < 98
                      ? (mapViewMode === 'desk'
                          ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="start-camp-work" data-work-kind="repair" data-target-id="${escapeHtml(lot.id)}" ${repRunning ? 'disabled' : ''}>${repRunning ? '抢修中…' : '抢修 · 木3 铁2'}</button>`
                          : `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-desk-lot" data-lot-id="${escapeHtml(lot.id)}">切布防图纸修缮</button>`)
                      : '<span>结构完好</span>'}
                </div>
                <div class="igs-work-bar-track"><div class="igs-work-bar-fill" style="width:${curDur}%;background:${curDur < 40 ? '#e06666' : (curDur < 80 ? '#9aaef0' : '#6fd19c')};"></div></div>
              </div>
            `;

            const bannerArtHtml = customBpForLot && customBpForLot.visualSpec
                ? `<img class="igs-camp-art-img igs-camp-card-art" src="${escapeHtml(getKitbashShellFallbackUrl(customBpForLot, { viewMode: 'oil', level: curLv }))}" data-kitbash-lot-img="${escapeHtml(customBpForLot.id)}" data-kitbash-mode="oil" width="66" height="66" alt="${escapeHtml(bDef?.name || customBpForLot.name)}" decoding="async" draggable="false">`
                : buildingArtImg(lot.building.buildingId, bDef?.category, 66, 'igs-camp-card-art', curLv);

            blocks.push(`
              <div class="igs-camp-section">
                ${lot.project ? '' : lotHeader}
                <div class="igs-camp-feature-banner">
                  ${bannerArtHtml}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-kv-row">
                      <span class="igs-camp-tag" data-tone="accent">${escapeHtml(bDef?.name || lot.building.buildingId)} Lv.${curLv}${lot.building.branch ? lot.building.branch : ''}</span>
                      ${customBpForLot ? '<span class="igs-camp-tag" data-tone="good">自创蓝图</span>' : ''}
                      ${isDestroyed ? '<span class="igs-camp-tag" data-tone="bad" data-facility-stalled="1">损毁停工</span>' : ''}
                      ${effectTags.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}
                    </div>
                  </div>
                </div>
                ${durabilityBlock}
                ${powerControlBlock}
                ${workerSection}
                ${modsSection}
                ${upgradeSection}
                ${customArchiveHtml}
                ${demolishBlock}
              </div>
            `);
        }

        // 4. 空地块：按当前地形（biome）筛选原生 22 建筑 + 已批准自创建筑目录，并直观标注地形差异化产出加成！
        if (!lot.building && !lot.project) {
            const lotBiome = lot.biome || getZoneById(preview, lot.zoneId || activeZoneId)?.biome || 'yard';
            const biomeRule = getZoneBiomeRule(lotBiome);
            const mergedDefsById = new Map();
            const buildingNames = new Set();
            // 同名原生建筑优先采用剧本配置，玩家自创蓝图仍按 ID 独立保留。
            for (const def of [...(config.buildings || []), ...V2_BUILDING_CATALOG.filter((b) => b.category !== 'core')]) {
                if (!def?.id || mergedDefsById.has(def.id)) continue;
                const bDef = bDefs.get(def.id) || def;
                if (bDef.name && buildingNames.has(bDef.name)) continue;
                mergedDefsById.set(def.id, bDef);
                if (bDef.name) buildingNames.add(bDef.name);
            }
            for (const [customId, customDef] of Object.entries(customRegistry?.buildings || {})) {
                if (customDef && !mergedDefsById.has(customId)) {
                    mergedDefsById.set(customId, customDef);
                }
            }
            const allowedCandidates = Array.from(mergedDefsById.values()).filter((bDef) =>
                (bDef.ring == null || bDef.ring === lot.ring)
                && isBuildingUnlocked(bDef, preview)
                && isBuildingAllowedInBiome(lotBiome, bDef).ok);

            const orderedCandidates = highlightedBuildId
                ? allowedCandidates.slice().sort((a, b) => (a.id === highlightedBuildId ? -1 : (b.id === highlightedBuildId ? 1 : 0)))
                : allowedCandidates;

            const buildCards = orderedCandidates.map((bDef) => {
                const lv1 = bDef.levels?.[0];
                if (!lv1) return '';
                const isHighlighted = Boolean(highlightedBuildId && bDef.id === highlightedBuildId);
                const customBp = customRegistry?.byId?.[bDef.id] || null;
                const probe = applyBuildStart(
                    cloneCampForProbe(camp),
                    config,
                    { v: 1, op: 'build-start', lotId: lot.id, buildingId: bDef.id },
                    { day: clock.day, customRegistry, state: preview },
                );
                const effects = summarizeEffects(lv1, resDefs, bDef);
                if (bDef.powerGenKw) effects.push(`发电 +${bDef.powerGenKw}kW`);
                if (bDef.powerDrawKw) effects.push(`功耗 ${bDef.powerDrawKw}kW`);
                if (bDef.heatOutput) effects.push(`产热 +${bDef.heatOutput}`);
                if (bDef.noise > 0) effects.push(`噪音 +${bDef.noise}`);
                const biomeBonusTags = [];
                for (const [resId, baseAmt] of Object.entries(lv1.effects?.produce || {})) {
                    const bm = getBiomeResourceMultiplier(lotBiome, resId);
                    if (bm > 1.001) {
                        const rName = resolveCampResourceLabel(resId, resDefs);
                        const boosted = round1((Number(baseAmt) || 0) * bm);
                        biomeBonusTags.push(`${rName}地形加成 → +${boosted}/日 (+${Math.round((bm - 1) * 100)}%)`);
                    }
                }
                if ((Number(lv1.effects?.defense) || 0) > 0 && (Number(biomeRule.defenseMult) || 1) > 1.001) {
                    const boostedDef = Math.round(Number(lv1.effects.defense) * biomeRule.defenseMult);
                    biomeBonusTags.push(`防御地形加成 → +${boostedDef} (+${Math.round((biomeRule.defenseMult - 1) * 100)}%)`);
                }
                const buildTiming = lv1.buildDays === 0 ? null : formatSlotsAndRealTime(lv1.buildDays * 4, clockSync.getDayMs());
                const buildTimeLabel = buildTiming ? `${buildTiming.gameText} · 现实 ${buildTiming.realText}` : '即时';
                const cardArtHtml = customBp && customBp.visualSpec
                    ? `<img class="igs-camp-art-img igs-camp-card-art" src="${escapeHtml(getKitbashShellFallbackUrl(customBp, { viewMode: 'oil', level: 1 }))}" data-kitbash-lot-img="${escapeHtml(customBp.id)}" data-kitbash-mode="oil" width="60" height="60" alt="${escapeHtml(bDef.name)}" decoding="async" draggable="false">`
                    : buildingArtImg(bDef.id, bDef.category, 60, 'igs-camp-card-art');
                return `
                  <div class="igs-camp-build-card" data-disabled="${probe.ok ? '0' : '1'}" data-highlighted="${isHighlighted ? '1' : '0'}" data-custom-building="${bDef.isCustom ? '1' : '0'}" data-camp-build-option="${escapeHtml(bDef.id)}">
                    ${cardArtHtml}
                    <div class="igs-camp-build-card-body">
                      <div class="igs-camp-build-top">
                        <span class="igs-camp-build-name">${escapeHtml(bDef.name)} ${bDef.isCustom ? '<span class="igs-camp-tag" data-tone="good">自创</span> ' : ''}${isHighlighted ? '<span class="igs-camp-tag" data-tone="accent">建议建造</span> ' : ''}<span class="igs-camp-tag">${escapeHtml(buildTimeLabel)}</span></span>
                        <button
                          type="button"
                          class="igs-camp-btn"
                          data-variant="primary"
                          data-size="sm"
                          data-camp-action="build-start"
                          data-lot-id="${escapeHtml(lot.id)}"
                          data-building-id="${escapeHtml(bDef.id)}"
                          data-building-name="${escapeHtml(bDef.name)}"
                          ${probe.ok ? '' : 'disabled'}
                        >建造</button>
                      </div>
                      <div class="igs-camp-kv-row">${renderCostPills(getBuildStartCost(lv1.cost, preview), camp.resources, resDefs)}</div>
                      <div class="igs-camp-kv-row">
                        ${effects.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}
                        ${biomeBonusTags.map((t) => `<span class="igs-camp-tag" data-tone="good">${escapeHtml(t)}</span>`).join('')}
                      </div>
                      ${probe.ok ? '' : `<div class="igs-camp-reason">${escapeHtml(probe.message || probe.reason)}</div>`}
                    </div>
                  </div>
                `;
            }).join('');

            blocks.push(`
              <div class="igs-camp-section">
                ${lotHeader}
                <div class="igs-camp-kv-row" style="margin-bottom:6px;padding:6px 10px;border-radius:6px;background:rgba(122,174,224,0.12);">
                  <span class="igs-camp-tag" data-tone="accent">${escapeHtml(biomeRule.label)}</span>
                  ${(biomeRule.traitBadges || []).map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}
                </div>
                <div class="igs-camp-build-list">
                  ${buildCards || '<div class="igs-camp-reason">该地形暂无适配建筑</div>'}
                </div>
              </div>
            `);
        }

        return blocks.join('');
    }

    function renderActiveRaidsAndIncidentsHtml(view) {
        const camp = view?.preview?.camp;
        if (!camp) return '';
        const pendingRaids = listPendingRaids(view.preview);

        const raidBlock = pendingRaids.length
            ? pendingRaids.map((raid) => {
                // 防线迎击预测与结算同源：直接调用 previewRaidAutoDefense，界面不重算阈值
                const pv = previewRaidAutoDefense(view.preview, view.config, raid.id);
                const pvShort = { repelled: '击退', contested: '险守', breached: '被破' }[pv?.outcome] || '';
                const autoNote = pv?.ok ? `防线预测 · ${pvShort}` : '';
                return `
              <div class="igs-camp-section" data-camp-raid-id="${escapeHtml(raid.id)}">
                <div class="igs-camp-section-head">
                  <div class="igs-camp-section-title">
                    ${uiArtImg('shield', 22, 'igs-camp-head-art')}
                    <span>袭击 · ${escapeHtml(raid.title)}</span>
                  </div>
                  <span class="igs-camp-tag" data-tone="bad">威胁 ${formatStockInteger(raid.effectiveStrength)} / 防御 ${formatStockInteger(camp.defense)}</span>
                </div>
                ${raid.brief ? `<div class="igs-camp-reason">${escapeHtml(raid.brief)}</div>` : ''}
                <div class="igs-camp-kv-row">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="raid-fight" data-raid-id="${escapeHtml(raid.id)}" data-combat-id="${escapeHtml(raid.combatId)}">亲自迎战</button>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="raid-auto" data-raid-id="${escapeHtml(raid.id)}">防线迎击</button>
                </div>
                ${autoNote ? `<div class="igs-camp-reason" data-raid-auto-forecast="${escapeHtml(pv.outcome)}">${escapeHtml(autoNote)}</div>` : ''}
              </div>
            `;
            }).join('')
            : '';

        const activeIncidents = (camp.incidents || []).filter((inc) => inc && inc.status === 'active');
        const incidentBlock = activeIncidents.length
            ? activeIncidents.map((inc) => `
              <div class="igs-camp-incident-card" data-camp-incident-id="${escapeHtml(inc.id)}">
                <div class="igs-camp-section-head">
                  <div class="igs-camp-section-title">
                    ${uiArtImg('shield', 22, 'igs-camp-head-art')}
                    <span>${escapeHtml(inc.title)} · ${escapeHtml(inc.actorName)}</span>
                  </div>
                  <span class="igs-camp-tag" data-tone="bad">威胁 ${inc.threat || 22}</span>
                </div>
                <div class="igs-camp-reason" style="color:#ffd8cc;">${escapeHtml(inc.summary)}</div>
                <div class="igs-camp-kv-row">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="incident-combat" data-incident-id="${escapeHtml(inc.id)}">武力平息</button>
                  <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="incident-resolve" data-incident-id="${escapeHtml(inc.id)}">强行压制</button>
                </div>
              </div>
            `).join('')
            : '';

        return `${incidentBlock}${raidBlock}`;
    }

    function renderCampScheduleBarHtml(view) {
        const preview = view?.preview;
        const config = view?.config;
        if (!preview?.camp) return '';
        const sched = buildCampSchedulePreview(preview, config);
        const activeOpt = sched.activeOption;
        const activeNetText = activeOpt?.netSummaryItems?.length
            ? activeOpt.netSummaryItems.map((it) => it.text).join(' · ')
            : '日净产 0';
        const optionBtnsHtml = sched.options.map((opt) => {
            const diffSummary = opt.active
                ? '当前生效'
                : [
                    ...(opt.netDiffs.length ? opt.netDiffs.slice(0, 3).map((d) => d.text) : ['日净产无变化']),
                    ...(opt.moraleDiffFromActive !== 0 ? [`士气 ${opt.moraleDiffFromActive > 0 ? `+${opt.moraleDiffFromActive}` : opt.moraleDiffFromActive}/日`] : []),
                ].join(' · ');
            return `
              <button
                type="button"
                class="igs-camp-schedule-opt"
                data-camp-action="set-edict"
                data-edict-id="${escapeHtml(opt.id)}"
                data-active="${opt.active ? '1' : '0'}"
                data-tone="${escapeHtml(opt.tone)}"
                aria-pressed="${opt.active ? 'true' : 'false'}"
                title="${escapeHtml(`${opt.title}：${opt.effectSummary}；${opt.vitalsSummary}`)}"
              >
                <span class="igs-camp-schedule-opt-top">
                  <strong>${escapeHtml(opt.title)}</strong>
                  <span class="igs-camp-tag" data-tone="${opt.active ? 'good' : opt.tone}">${opt.active ? '当前' : escapeHtml(opt.shortLabel)}</span>
                </span>
                <span class="igs-camp-schedule-opt-eff">${escapeHtml(opt.effectSummary)}</span>
                <span class="igs-camp-schedule-opt-vitals">${escapeHtml(opt.vitalsSummary)}</span>
                <span class="igs-camp-schedule-opt-diff" data-schedule-diff="${escapeHtml(opt.id)}">${escapeHtml(opt.active ? '正在执行此作息排班' : `切换预计：${diffSummary}`)}</span>
              </button>
            `;
        }).join('');

        return `
          <div class="igs-camp-schedule-bar" data-camp-schedule-bar="1" data-camp-edict-section="1" data-active-edict="${escapeHtml(sched.activeId)}">
            <div class="igs-camp-schedule-head">
              <div class="igs-camp-schedule-title-wrap">
                <span class="igs-camp-deep-rest-title">营地作息排班</span>
                <span class="igs-camp-deep-rest-meta" data-schedule-active-preview="1">预计日净：${escapeHtml(activeNetText)} · ${escapeHtml(activeOpt?.vitalsSummary || '')}</span>
              </div>
              <span class="igs-camp-tag" data-tone="${escapeHtml(activeOpt?.tone || 'accent')}">${escapeHtml(activeOpt?.title || '常规排班')}</span>
            </div>
            <div class="igs-camp-schedule-grid">${optionBtnsHtml}</div>
          </div>
        `;
    }

    // Phase 7：第 28 天满月破围里程碑横幅
    function renderFullMoonBannerHtml(view) {
        const ms = view?.preview?.milestones;
        if (!ms?.fullMoonCleared) return '';
        const sum = ms.fullMoonSummary || {};
        return `
          <div class="igs-camp-fullmoon-banner" data-camp-fullmoon-banner="1">
            <div class="igs-camp-fullmoon-copy">
              <span class="igs-camp-tag" data-tone="good">第一幕通关 · 第二幕已启</span>
              <strong>满月破围（第 ${ms.fullMoonDay || 28} 天）</strong>
            </div>
            <div class="igs-camp-kv-row">
              <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="open-full-moon-modal">战报</button>
              <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="full-moon-epilogue">庆功终章</button>
            </div>
          </div>
        `;
    }

    // Phase 3：阶段指令（Orders）与废土基石（Cornerstones）速览面板
    function renderOrdersAndCornerstonesHtml(view) {
        const preview = view?.preview;
        if (!preview?.camp || preview.camp.established === false) return '';
        const sessionId = view?.scope?.sessionId || preview.startConfig?.seed || 'default';
        const activeOrders = listActiveOrders(preview, sessionId);
        const ownedCornerstones = getCornerstoneDefs(preview);
        if (!activeOrders.length && !ownedCornerstones.length) {
            return `
              <div class="igs-camp-section" data-camp-orders-section="1" data-camp-orders-empty="1">
                <div class="igs-camp-section-head">
                  <div class="igs-camp-section-title">
                    ${shelterCrestImg(18, 'igs-camp-head-art')}
                    <span>阶段指令</span>
                  </div>
                  <span class="igs-camp-tag">暂无指令</span>
                </div>
              </div>
            `;
        }

        const orderRows = activeOrders.map((ord) => {
            const pct = Math.min(100, Math.round((Number(ord.current) / Math.max(1, Number(ord.target))) * 100));
            return `
              <div class="igs-camp-order-row" data-order-id="${escapeHtml(ord.id)}" data-done="${ord.done ? '1' : '0'}">
                <div class="igs-camp-order-top">
                  <div class="igs-camp-order-title">
                    <strong>${escapeHtml(ord.title)}</strong>
                    <span class="igs-camp-order-prog">${ord.current}/${ord.target}</span>
                  </div>
                  ${ord.done
                      ? `<button type="button" class="igs-camp-btn igs-camp-btn-bond" data-variant="primary" data-size="sm" data-camp-action="open-cornerstone-modal" data-order-id="${escapeHtml(ord.id)}">领取基石</button>`
                      : '<span class="igs-camp-tag">进行中</span>'}
                </div>
                <div class="igs-camp-order-desc">${escapeHtml(ord.goalText)}</div>
                <div class="igs-camp-order-bar"><span style="width:${pct}%"></span></div>
              </div>
            `;
        }).join('');

        const ownedHtml = ownedCornerstones.length
            ? `<div class="igs-camp-cs-strip" data-camp-owned-cornerstones="1">${ownedCornerstones.map((c) => `<span class="igs-camp-cs-chip" title="${escapeHtml(`${c.name}（${c.tag}）：${c.desc}`)}">${escapeHtml(c.name)}</span>`).join('')}</div>`
            : '';

        return `
          <div class="igs-camp-section" data-camp-orders-section="1">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${shelterCrestImg(18, 'igs-camp-head-art')}
                <span>阶段指令</span>
              </div>
              <span class="igs-camp-tag" data-tone="${activeOrders.some((o) => o.done) ? 'good' : 'accent'}">基石 ${ownedCornerstones.length}</span>
            </div>
            ${orderRows}
            ${ownedHtml}
          </div>
        `;
    }

    function recipeHints(recipe, check, buildings, resDefs) {
        const names = recipe.buildings.map(id => buildings.get(id)?.name).filter(Boolean);
        const station = `${[...new Set(names)].join(' / ')} Lv.${recipe.minLevel} 起`;
        const missing = [];
        if (!check.facility) missing.push('缺达标设施');
        if (!check.unlocked) {
            const tech = BACKBONE_TECH_MAP[recipe.requiredTechId];
            missing.push(tech ? `缺科技：${tech.name}${recipe.requiredBlueprintId ? '或对应图纸' : ''}` : '待研究');
        }
        if (check.reason === 'no-operator') missing.push('待驻岗');
        if (check.reason === 'no-power') missing.push('缺电');
        if (check.reason === 'no-operational-facility') missing.push('设施停机');
        for (const { id, need, have } of check.missing) {
            const name = resDefs.get(id)?.name || OUTCOME_RES_LABEL[id] || id;
            missing.push(`缺 ${name} ${formatNumber(have)}/${formatNumber(need)}`);
        }
        return `<div class="igs-camp-craft-tag">${escapeHtml(station)}</div>${missing.length
            ? `<div class="igs-camp-reason" data-craft-missing="1">${escapeHtml(missing.join(' · '))}</div>` : ''}`;
    }

    // 主面板、快捷入口、科技和工单共享本次预览的设施与图纸，不缓存跨回合状态。
    function recipeView(preview, config, power) {
        const registry = preview.customRegistry;
        const context = createRecipeContext(preview, config, registry, power);
        const buildings = getBuildingDefsMap(config, registry);
        const resDefs = getResourceDefsMap(config);
        const era = computeCurrentEra(preview);
        const production = [];
        const craft = [];
        const byId = new Map();
        const recipes = [];
        const builtins = RECIPES.filter(r => getRecipe(r.id, registry) === r);
        for (const recipe of [...Object.values(registry?.recipes || {}), ...builtins]) {
            if (recipe?.era > era && !context.blueprintIds.has(recipe.requiredBlueprintId)) continue;
            const bill = recipe?.destination === 'resources';
            const check = checkRecipe(recipe, context, bill ? 'bill-set' : 'camp-craft');
            if (check.unlocked == null || (!check.unlocked && Object.hasOwn(registry?.recipes || {}, recipe.id))) continue;
            recipes.push(recipe);
            const row = { recipe, check, hints: recipeHints(recipe, check, buildings, resDefs) };
            (bill ? production : craft).push(row);
            byId.set(recipe.id, row);
        }
        const bills = (preview.camp?.productionBills || []).filter(bill => byId.get(bill?.recipeId)?.recipe.destination === 'resources');
        return { context, era, buildings, recipes, craft, production, bills, byId };
    }

    // 据点制作：消耗品、装备及作战加成
    const ARMORY_STAT_LABELS = {
        atk: '攻击',
        attack: '攻击',
        def: '防御',
        defense: '防御',
        shield: '护盾',
        maxHp: '生命',
        hp: '生命',
        crit: '暴击',
    };

    const ARMORY_SLOT_LABELS = {
        weapon: '武器',
        armor: '护甲',
        ammo: '弹药',
        gadget: '器具',
        optic: '瞄具',
        support: '支援',
    };

    const depotStockIcons = {
        fuel: 'flame', ration: 'food', alloy: 'tool', component: 'compass',
        chemical: 'potion', core_cell: 'gem', scrip: 'ticket',
    };
    const depotSlotIcons = { weapon: 'weapon', armor: 'armor', ammo: 'box', gadget: 'tool', optic: 'glasses', support: 'box' };

    function depotGearIcon({ name, slot }) {
        const key = inventoryIconKey(name);
        return RECORD_ICONS[key === 'generic' ? depotSlotIcons[slot] : key] || RECORD_ICONS.box;
    }

    function depotStockIcon({ id, name }) {
        if (['food', 'water', 'wood', 'scrap', 'medicine', 'meds', 'power'].includes(id)) return resourceArtImg(id, 48);
        return RECORD_ICONS[depotStockIcons[id] || inventoryIconKey(name)] || RECORD_ICONS.box;
    }

    function renderDepotHead(icon, kicker, name, tags) {
        return `<div class="igs-depot-item-head">
            <span class="igs-depot-stand">${icon}</span>
            <div class="igs-depot-copy">
                <div class="igs-gear-summary">${kicker}</div>
                <h3>${escapeHtml(name)}</h3>
                <div class="igs-depot-tags">${tags}</div>
            </div>
        </div>`;
    }

    function renderDepotGrid(cells, detail, { qualityColor, metrics = '' } = {}) {
        const empty = `<div class="igs-depot-empty">${RECORD_ICONS.box}暂无${metrics ? '物资' : '装备'}</div>`;
        return `<div class="igs-depot-body">
            <div class="igs-depot-main">
                <div class="igs-depot-grid">${cells.length ? cells.join('') : empty}</div>
                ${metrics}
            </div>
            ${detail ? `<div class="igs-depot-detail" aria-live="polite"${qualityColor ? ` style="--gear:${qualityColor}"` : ''}>${detail}</div>` : ''}
        </div>`;
    }

    function renderDepotStockHtml(camp, resources, dailyNet, metrics) {
        const stock = r => formatStockInteger(camp.resources?.[r.id]);
        // 旧剧本资源表可能没有燃料等工业系统后续入账的物资。
        const defined = new Set(resources.map(r => r.id));
        const fallback = INDUSTRY_RESOURCES_V2.filter(r => !defined.has(r.id));
        const owned = [...resources, ...fallback].filter(r => Number(camp.resources?.[r.id]) > 0);
        const selected = owned.find(r => r.id === depotSelection.stock) || owned[0];
        if (!selected) return renderDepotGrid([], '', { metrics });
        const cells = owned.map(r => `
            <button type="button" class="igs-depot-cell" data-camp-action="select-depot-item"
              data-camp-res="${escapeHtml(r.id)}" aria-current="${selected === r}">
              <span class="igs-depot-icon">${depotStockIcon(r)}</span>
              <span class="igs-depot-caption"><strong>${escapeHtml(r.name)}</strong><span>${stock(r)}</span></span>
            </button>`);
        const category = INDUSTRIAL_TIER_RESOURCE_SET.has(selected.id) ? '工业物资' : '基础物资';
        const tags = `<span>库存 ${stock(selected)}${escapeHtml(selected.unit || '')}</span>`;
        return renderDepotGrid(cells, `
            ${renderDepotHead(depotStockIcon(selected), category, selected.name, tags)}
            <div class="igs-depot-description">日净 <span>${formatDailyDelta(dailyNet[selected.id])}</span></div>`, { metrics });
    }

    function renderDurabilityTrack({ durability, maxDurability, baseMaxDurability }) {
        return `<span class="igs-armory-track" aria-hidden="true"><i style="width:${100 * maxDurability / baseMaxDurability}%"><i style="width:${100 * durability / (maxDurability || 1)}%"></i></i></span>`;
    }

    function renderDepotGearHtml(camp, config, items) {
        const selected = items.find(g => g.instanceId === depotSelection.gear) || items[0];
        if (!selected) return renderDepotGrid([], '');
        const cells = items.map(gear => {
            const badge = getActiveGearRepairJob(camp, gear.instanceId) ? '修'
                : computeArmoryRepairPlan(gear).reason === 'armory-gear-fatigued' ? '疲' : gear.broken ? '毁' : '';
            return `<button type="button" class="igs-depot-cell" data-camp-action="select-depot-item"
                data-forged-instance="${escapeHtml(gear.instanceId)}" style="--gear:${gear.qualityColor}" aria-current="${selected === gear}">
                <span class="igs-depot-corners"><b>${gear.qualityLabel}</b>${badge ? `<span>${badge}</span>` : ''}</span>
                <span class="igs-depot-icon">${depotGearIcon(gear)}</span>
                <span class="igs-depot-caption"><strong>${escapeHtml(gear.name)}</strong><span>${gear.durability}/${gear.maxDurability}</span></span>
                ${renderDurabilityTrack(gear)}
            </button>`;
        });
        const resDefs = getResourceDefsMap(config);
        const materials = cost => Object.entries(cost).map(([id, n]) => {
            const label = { wood: '木', scrap: '铁' }[id] || resolveCampResourceLabel(id, resDefs);
            return `${label}${n}`;
        }).join(' ');
        const repairLabels = {
            'armory-gear-full': '完好', 'armory-gear-fatigued': '疲劳',
            'armory-no-repair-facility': '无维修点', 'armory-repair-bays-full': '维修点满', 'insufficient-resources': '缺料',
        };
        const { instanceId, durability, maxDurability, broken, slot, card } = selected;
        const { job, ok, reason, cost, loss } = canRepairArmoryGear(camp, config, selected);
        const recipe = getArmoryForgeRecipe(selected.gearId);
        const refund = computeArmorySalvage(recipe);
        const status = job ? `维修中 · ${job.buildingName} · 剩${Math.ceil(job.durationSlots - job.progressSlots)}段`
            : reason === 'armory-gear-fatigued' ? '疲劳' : broken ? '损毁' : '';
        const stats = Object.entries(selected.statBonus).map(([k, v]) => `<span>${escapeHtml(`${ARMORY_STAT_LABELS[k] || k}+${v}`)}</span>`).join('');
        const tags = stats + (status ? `<span data-repair-state="${job ? 'running' : 'bad'}">${escapeHtml(status)}</span>` : '');
        const kicker = `<b>${selected.qualityLabel}</b> · ${ARMORY_SLOT_LABELS[slot] || '装备'}`;
        const description = card?.description || recipe?.description || card?.name;
        const attrs = `type="button" data-instance-id="${escapeHtml(instanceId)}"`;
        return renderDepotGrid(cells, `
            ${renderDepotHead(depotGearIcon(selected), kicker, selected.name, tags)}
            <div class="igs-depot-description">
              ${description ? `<div>${escapeHtml(description)}</div>` : ''}
              <div class="igs-armory-condition">
                <span>耐久</span><span>${durability}/${maxDurability}</span>${renderDurabilityTrack(selected)}
              </div>
            </div>
            <div class="igs-gear-actions">
              ${cost ? `<small>${escapeHtml(materials(cost))} · 上限-${loss}</small>` : ''}
              <button ${attrs} data-camp-action="armory-repair" ${ok ? '' : 'disabled'}>${repairLabels[reason] || '维修'}</button>
              <button ${attrs} data-camp-action="armory-dismantle" title="${refund ? `回收 ${escapeHtml(materials(refund))}` : ''}" ${refund && !job ? '' : 'disabled'}>拆解</button>
            </div>`, { qualityColor: selected.qualityColor });
    }

    function renderCampArsenalHtml(view, forgedGear, catalog) {
        const { config, preview } = view;
        const camp = preview?.camp;
        if (!camp || camp.established === false) return '';
        const resDefs = getResourceDefsMap(config);
        const bag = camp.tacticalBag || {};
        const bagTotal = Object.values(bag).reduce((a, b) => a + (Number(b) || 0), 0);
        const stockLabel = [camp.battleBuff && '热餐', bagTotal > 0 && bagTotal].filter(Boolean).join(' · ');

        const recipeRows = catalog.craft.map(({ recipe, check, hints }) => {
            const { cost } = check;
            const meal = recipe.destination === 'battleBuff';
            const count = meal ? (camp.battleBuff?.id === recipe.id ? 1 : 0) : (Number(bag[recipe.id]) || 0);
            const isFull = check.reason === 'craft-buff-already-active' || check.reason === 'craft-bag-full';
            const countLabel = meal ? (count > 0 ? '已备好' : '') : `${count}/${recipe.maxStack}`;
            return `
              <div class="igs-camp-craft-row" data-recipe-id="${escapeHtml(recipe.id)}" data-can-craft="${check.ok ? '1' : '0'}">
                <div class="igs-camp-craft-info">
                  <div class="igs-camp-craft-head">
                    <strong>${escapeHtml(recipe.name)}</strong>
                    ${countLabel ? `<span class="igs-camp-tag" data-tone="${count > 0 ? 'good' : ''}">${escapeHtml(countLabel)}</span>` : ''}
                  </div>
                  <div class="igs-camp-craft-tag">${escapeHtml(recipe.shortTag)}</div>
                  ${hints}
                  <div class="igs-camp-kv-row">${renderCostPills(cost, camp.resources, resDefs)}</div>
                </div>
                <button
                  type="button"
                  class="igs-camp-btn"
                  data-variant="${check.ok ? 'primary' : ''}"
                  data-size="sm"
                  data-camp-action="camp-craft"
                  data-recipe-id="${escapeHtml(recipe.id)}"
                  data-recipe-name="${escapeHtml(recipe.name)}"
                  ${check.ok ? '' : 'disabled'}
                >${isFull ? '已满' : (meal ? '备餐' : '制作')}</button>
              </div>
            `;
        }).join('');

        const counts = new Map();
        for (const { gearId } of forgedGear) counts.set(gearId, (counts.get(gearId) || 0) + 1);
        const { odds, factors } = computeForgeQualityOdds(preview);
        const oddsHtml = Object.entries(odds).map(([id, pct]) => {
            const quality = FORGED_GEAR_QUALITIES[id];
            return `<span style="color:${quality.color}" data-quality="${id}">${quality.label} ${pct}%</span>`;
        }).join('');
        const factorHtml = factors.map(({ label, delta }) =>
            `<span class="igs-camp-tag">${escapeHtml(label)}${delta > 0 ? '+' : ''}${delta}</span>`).join('');
        const { blueprintIds } = catalog.context;
        const armoryRecipes = listUnlockedArmoryRecipes(preview, blueprintIds)
            .filter(r => !r.requiredTechId || BACKBONE_TECH_MAP[r.requiredTechId].era <= catalog.era);
        const armoryRows = armoryRecipes.map((recipe) => {
            const count = counts.get(recipe.id) || 0;
            const check = canForgeArmoryGear(camp, config, recipe.id, { state: preview, allowDuplicate: true, blueprintIds });
            const cost = resolveRecipeCost(recipe, camp, config);
            const slotLabel = ARMORY_SLOT_LABELS[recipe.slot] || recipe.slot || '装备';
            const statParts = Object.entries(recipe.statBonus || {})
                .map(([k, v]) => `${ARMORY_STAT_LABELS[k] || k}+${v}`);
            return `
              <div class="igs-camp-craft-row" data-armory-gear-id="${escapeHtml(recipe.id)}">
                <div class="igs-camp-craft-info">
                  <div class="igs-camp-craft-head">
                    <strong>${escapeHtml(recipe.name)}</strong>
                    <span class="igs-camp-tag">${escapeHtml(slotLabel)}</span>
                    ${count ? `<span class="igs-forge-count">×${count}</span>` : ''}
                  </div>
                  <div class="igs-camp-craft-tag">${escapeHtml([recipe.shortTag, ...statParts].filter(Boolean).join(' · '))}</div>
                  <div class="igs-camp-kv-row">${renderCostPills(cost, camp.resources, resDefs)}</div>
                </div>
                <button
                  type="button"
                  class="igs-camp-btn"
                  data-variant="${check.ok ? 'primary' : ''}"
                  data-size="sm"
                  data-camp-action="armory-forge"
                  data-gear-id="${escapeHtml(recipe.id)}"
                  data-gear-name="${escapeHtml(recipe.name)}"
                  ${check.ok ? '' : 'disabled'}
                >打造</button>
              </div>
            `;
        }).join('');

        const vehBonuses = getVehicleExpeditionBonuses(preview);
        const bridgePayload = buildCombatBridgePayload(camp, {
            customRegistry: preview?.customRegistry || null,
            vehicleBonuses: { ...vehBonuses, cards: vehBonuses.supportCards || [] },
            isBaseDefense: true,
        });
        const injectedCards = Array.isArray(bridgePayload?.allInjectedCards) ? bridgePayload.allInjectedCards : [];
        const turretSalvos = Array.isArray(bridgePayload?.turretSalvos) ? bridgePayload.turretSalvos : [];
        const bridgeStatEntries = Object.entries(bridgePayload?.statBonuses || {}).filter(([, v]) => Number(v) !== 0);
        const bonusTags = bridgeStatEntries.map(([k, v]) =>
            `<span class="igs-camp-tag" data-tone="good">${escapeHtml(ARMORY_STAT_LABELS[k] || k)} +${v}</span>`);
        if (turretSalvos.length) {
            bonusTags.push(`<span class="igs-camp-tag" data-tone="accent">炮台 ×${turretSalvos.length} · +${bridgePayload.totalTurretDamagePerTurn || 0} 伤/回合</span>`);
        }
        const bonusCards = injectedCards.map((c) =>
            `<span class="igs-camp-tag" data-tone="accent" title="${escapeHtml(c.description || '')}">${escapeHtml(c.name || c.cardId || '支援牌')}${Number(c.copies) > 1 ? ` ×${c.copies}` : ''}</span>`
        ).join('');

        return `
          <div class="igs-camp-section" data-camp-arsenal-section="1">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${uiArtImg('hammer', 18, 'igs-camp-head-art')}
                <span>消耗品</span>
              </div>
              ${stockLabel ? `<span class="igs-camp-tag" data-tone="good">${escapeHtml(stockLabel)}</span>` : ''}
            </div>
            <div class="igs-camp-craft-list">${recipeRows}</div>
          </div>
          <div class="igs-camp-section" data-camp-armory-forge="1" role="group" aria-labelledby="igs-armory-title">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${uiArtImg('shield', 18, 'igs-camp-head-art')}
                <span id="igs-armory-title">装备</span>
              </div>
              <button type="button" class="igs-depot-link" data-camp-action="open-depot-gear">仓库装备 ${forgedGear.length}</button>
            </div>
            <div class="igs-armory-odds" aria-label="品质概率">${oddsHtml}</div>
            ${factorHtml ? `<div class="igs-camp-kv-row">${factorHtml}</div>` : ''}
            <div class="igs-camp-craft-list">${armoryRows}</div>
          </div>
          ${bonusTags.length || bonusCards ? `<div class="igs-camp-section" data-camp-combat-bridge="1">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${uiArtImg('sword', 18, 'igs-camp-head-art')}
                <span>作战加成</span>
              </div>
            </div>
            ${bonusTags.length ? `<div class="igs-camp-kv-row" style="flex-wrap:wrap;gap:5px;">${bonusTags.join('')}</div>` : ''}
            ${bonusCards ? `<div class="igs-armory-bridge-cards">${bonusCards}</div>` : ''}
          </div>` : ''}
        `;
    }

    // 助手裁决：营地面板不再展示不断累积的右下角「本轮调整 / 撤回」抽屉（拆除与取消施工直接在对应地块操作）
    function renderPendingDrawerHtml() {
        return '';
    }

    function renderUnassignedBuildWarningHtml(view) {
        const bDefs = getBuildingDefsMap(view.config);
        const idleProjects = Object.values(view.preview?.camp?.lots || {})
            .filter((l) => l.project && l.project.status === 'building' && (l.project.workers?.length || 0) === 0);
        if (!idleProjects.length) return '';
        const names = idleProjects.map((l) => `${bDefs.get(l.project.buildingId)?.name || l.project.buildingId}（${l.label || l.id}）`).join('、');
        return `<div class="igs-camp-warn-strip" data-camp-unassigned-warn="1">⚠ 未派工：<strong>${escapeHtml(names)}</strong></div>`;
    }

    function renderExpeditionAndReportsTabHtml(view) {
        const { config, preview, snapshot } = view;
        const hasRegionsState = Boolean(preview && typeof preview === 'object' && preview.regions && typeof preview.regions === 'object');
        const allDestinations = getAvailableDestinations(preview, config, { includeAllStatic: !hasRegionsState });
        const unlockedRings = getUnlockedRegionRings(preview);
        if (activeExpRingFilter !== 'all' && !unlockedRings.includes(Number(activeExpRingFilter))) {
            activeExpRingFilter = 'all';
        }
        const destinations = activeExpRingFilter === 'all'
            ? allDestinations
            : allDestinations.filter((d) => (Number(d.ring) || 1) === Number(activeExpRingFilter));
        if (!survivalBgCache) {
            preloadDestinationBgUrls(allDestinations, { ImageCtor: global?.Image });
        }
        const byId = preview?.survivors?.byId || {};
        const outIds = activeSquadIds(preview);
        const activeExps = Object.values(preview?.expeditions?.byId || {}).filter((e) => e.status === 'active');
        const chronicles = sortChroniclesChronologically(preview?.chronicles, { descending: true });
        const turns = Array.isArray(snapshot?.turns) ? [...snapshot.turns].reverse() : [];

        // 保持已选队员列表仅包含当前在营成员
        const validSelected = selectedExpSquad.filter(id => !outIds.has(id) && byId[id]?.status === 'member' && !isDetained(preview.camp, id));
        const hasLeadSelected = validSelected.includes('lead');
        const selectedModeLabel = validSelected.length
            ? (hasLeadSelected ? `主角带队 (${validSelected.length}人)` : `小队代行 (${validSelected.length}人)`)
            : '请先选人';

        const renderQuickStepResultHtml = (exp, stepRes) => {
            if (!stepRes) return '';
            const lootEntries = Object.entries(stepRes.lootGained || {}).filter(([, amt]) => Number(amt) > 0);
            const totalLootEntries = Object.entries(stepRes.totalCollectedLoot || exp?.collectedLoot || {}).filter(([, amt]) => Number(amt) > 0);
            const fmtResPair = ([k, v]) => `${OUTCOME_RES_LABEL[k] || k} +${formatStockInteger(v)}`;
            const vCost = stepRes.vitalsCost || {};
            const check = stepRes.check || null;
            const riskNotes = Array.isArray(stepRes.riskNotes) ? stepRes.riskNotes.filter(Boolean) : [];
            const isCombat = stepRes.encounterKind === 'combat';
            return `
              <div class="igs-exp-quick-result" data-exp-quick-result="${escapeHtml(exp?.expId || '')}" data-encounter="${escapeHtml(stepRes.encounterKind || 'loot')}">
                <div class="igs-exp-quick-head">
                  <strong>节点 ${(Number(stepRes.nodeIndex) || 0) + 1}/${Number(stepRes.totalNodes) || 1} · ${escapeHtml(stepRes.nodeTitle || '探索推进')}</strong>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                    ${stepRes.actorName ? `<span class="igs-camp-tag">出战 ${escapeHtml(stepRes.actorName)}</span>` : ''}
                    ${check?.outcomeBadge ? `<span class="igs-camp-tag" data-tone="${check.passed ? 'good' : 'bad'}" data-exp-check-badge="1">${escapeHtml(check.outcomeBadge)}</span>` : ''}
                  </div>
                </div>
                ${stepRes.summary ? `<div class="igs-exp-quick-summary">${escapeHtml(stepRes.summary)}</div>` : ''}
                ${riskNotes.length ? `<div class="igs-exp-quick-summary" style="color:#f0b6b6;">${escapeHtml(riskNotes.join('；'))}</div>` : ''}
                <div class="igs-exp-quick-chips">
                  ${lootEntries.map((pair) => `<span class="igs-camp-tag" data-tone="good">本步 ${escapeHtml(fmtResPair(pair))}</span>`).join('')}
                  ${(Number(vCost.stamina) || 0) !== 0 ? `<span class="igs-camp-tag" data-tone="warn">体力 ${formatStockInteger(vCost.stamina)}</span>` : ''}
                  ${(Number(vCost.energy) || 0) !== 0 ? `<span class="igs-camp-tag" data-tone="warn">精力 ${formatStockInteger(vCost.energy)}</span>` : ''}
                  ${totalLootEntries.length ? `<span class="igs-camp-tag" data-tone="accent">累计收获：${escapeHtml(totalLootEntries.map(fmtResPair).join('、'))}</span>` : ''}
                </div>
                ${isCombat && exp?.status === 'active' && exp?.pendingEncounter && !exp.pendingEncounter.resolved ? `
                  <div class="igs-exp-quick-combat-bar" data-exp-combat-branch="1">
                    <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="exp-quick-combat" data-exp-id="${escapeHtml(exp.expId)}">进入卡牌战</button>
                    <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="exp-quick-breakout" data-exp-id="${escapeHtml(exp.expId)}">强行突围</button>
                  </div>
                ` : ''}
              </div>
            `;
        };

        const quickCompletedBannerHtml = lastQuickCompletedExp
            ? `
              <div class="igs-exp-quick-completed" data-exp-quick-completed="1">
                <div class="igs-exp-quick-head">
                  <strong>✓ 探索归队 · ${escapeHtml(lastQuickCompletedExp.destName)}</strong>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="dismiss-exp-quick-completed">收起</button>
                </div>
                <div class="igs-exp-quick-summary">${escapeHtml(lastQuickCompletedExp.summary)}</div>
                <div class="igs-exp-quick-chips">
                  <span class="igs-camp-tag" data-tone="good">已自动复岗</span>
                  ${lastQuickCompletedExp.lootText ? `<span class="igs-camp-tag" data-tone="accent">带回物资：${escapeHtml(lastQuickCompletedExp.lootText)}</span>` : ''}
                </div>
              </div>
            `
            : '';

        const activeExpHtml = activeExps.length
            ? activeExps.map((exp) => {
                const names = (exp.squad || []).map((id) => byId[id]?.name || (id === 'lead' ? '主角' : id)).join('、');
                const uiSt = ledExpUi.get(exp.expId) || {};
                const segment = segmentRunner?.getState(exp.expId);
                const segmentReady = segment && ['segment-ready', 'viewing', 'force-resolve-pending'].includes(segment.phase);
                const prog = delegatedTimers.get(exp.expId);
                const elapsedHours = Math.max(0, (Number(exp.elapsedSlots) || 0) * 6);
                const hasStoryEncounter = Boolean(exp.mode === 'led' && exp.pendingEncounter && (Number(exp.storyTurns) || 0) >= 1);
                const totalNodes = Array.isArray(exp.nodes) ? exp.nodes.length : 0;
                const curNodeNum = totalNodes > 0 ? Math.min(totalNodes, (Number(exp.currentNodeIndex) || 0) + 1) : 0;
                const lastQuickStep = exp.lastQuickStepResult || null;
                const isQuickCombatPending = Boolean(
                    lastQuickStep?.encounterKind === 'combat'
                    && exp.pendingEncounter
                    && !exp.pendingEncounter.resolved,
                );
                const canQuickStep = totalNodes > 0 && !isQuickCombatPending;
                return `
                  <div class="igs-camp-report-card igs-exp-quick-card" data-active-exp="${escapeHtml(exp.expId)}">
                    <div class="igs-camp-section-head">
                      <span class="igs-camp-section-title">${escapeHtml(exp.destName)} · ${escapeHtml(names)}</span>
                      <span class="igs-camp-tag" data-tone="${isQuickCombatPending ? 'bad' : (uiSt.needsCommand || hasStoryEncounter ? 'good' : 'accent')}">${isQuickCombatPending ? `⚔ 遇敌 · ${escapeHtml(lastQuickStep.enemyName || '废土敌群')}` : (exp.mode === 'led' ? `${hasStoryEncounter ? '剧情遭遇' : (uiSt.needsCommand ? '需要指挥' : '带队探险中')}${elapsedHours > 0 ? ` · 已离营 ${elapsedHours}h` : ''}` : `外派中${prog ? ` ${prog.pct}%` : ''}`)}${totalNodes > 0 ? ` · 节点 ${curNodeNum}/${totalNodes}` : ''}</span>
                    </div>
                    ${exp.questTitle ? `<div class="igs-camp-reason" style="color:#a8cef2;">★ 任务目标：${escapeHtml(exp.questTitle)}${exp.victimName ? `（${escapeHtml(exp.victimName)}）` : ''}</div>` : ''}
                    ${renderQuickStepResultHtml(exp, lastQuickStep)}
                    ${exp.mode === 'led' ? `
                      <div class="igs-camp-kv-row" style="margin-top:6px;">
                        ${canQuickStep ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="exp-quick-step" data-exp-id="${escapeHtml(exp.expId)}">快速检定推进</button>` : ''}
                        <button type="button" class="igs-camp-btn" data-variant="${canQuickStep ? '' : 'primary'}" data-size="sm" data-camp-action="command-expedition" data-exp-id="${escapeHtml(exp.expId)}">${segmentReady ? '前往' : hasStoryEncounter ? '沉浸探索 · 剧情遭遇' : (uiSt.needsCommand ? '沉浸探索 · 需指挥' : '沉浸探索')}</button>
                        <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="exp-emergency-retreat" data-exp-id="${escapeHtml(exp.expId)}">紧急撤回</button>
                      </div>
                    ` : `
                      <div class="igs-camp-kv-row" style="margin-top:6px;">
                        ${canQuickStep ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="exp-quick-step" data-exp-id="${escapeHtml(exp.expId)}">快速检定推进</button>` : ''}
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="exp-return-now" data-exp-id="${escapeHtml(exp.expId)}">立即结算归队</button>
                      </div>
                    `}
                  </div>
                `;
            }).join('')
            : (quickCompletedBannerHtml ? '' : '<div class="igs-camp-kv-row"><span class="igs-camp-tag">无进行中探险</span></div>');

        const ringTabsHtml = renderRegionFilters(unlockedRings, activeExpRingFilter, 'data-camp-action="exp-filter-ring"');
        const expDayMs = clockSync.getDayMs();
        const fogTargetRing = activeExpRingFilter === 'all' ? unlockedRings.at(-1) : activeExpRingFilter;
        const { pendingClues, remainingSlots, maxRegions, canDiscover } = getRegionDiscoveryQuota(preview, config, fogTargetRing, { destinations: allDestinations });
        const fogDiscoverCardHtml = `
          <div class="igs-exp-fog-card" data-exp-fog-card="1" data-target-ring="${fogTargetRing}" data-pending-clues="${pendingClues}">
            <span class="igs-exp-fog-badge">${RING_BUDGET_CONFIG[fogTargetRing].label}</span>
            ${!remainingSlots ? `本环已探明（${maxRegions}/${maxRegions}）` : `
              <button type="button" class="igs-exp-fog-cta" data-camp-action="discover-new-region" data-ring="${fogTargetRing}"
                ${discoverRegionBusy || !canDiscover ? 'disabled' : ''}>${discoverRegionBusy ? '破译中…' : canDiscover ? `破译新信号（余 ${pendingClues} 条线索）` : '待获取探索线索'}</button>`}
          </div>
        `;

        const chronicleCards = chronicles.length
            ? chronicles.slice(0, 12).map((c) => {
                const isAuto = c.source === 'npc-autonomy';
                const kindLabel = isAuto
                    ? '同伴自主处置'
                    : (c.kind === 'expedition' ? '探险纪要' : (c.kind === 'interaction' ? '互动纪要' : '事件纪要'));
                const kindTone = isAuto ? 'good' : (c.kind === 'expedition' ? 'good' : (c.outcome === 'ignored' ? 'bad' : 'accent'));
                const display = c.kind === 'event' ? eventDisplayText : String;
                const overviewText = display(c.overview || c.summary || c.title);
                const detailsText = c.details && c.details !== overviewText ? display(c.details) : '';
                const impactText = display(c.impact || '');
                const metaBits = [
                    c.day ? `第${c.day}天${c.slotName ? `·${c.slotName}` : ''}` : '',
                    c.location ? c.location : '',
                    c.participants?.length ? `参与：${c.participants.join('、')}` : '',
                ].filter(Boolean);
                const CHRONICLE_TAG_ZH = {
                    raider_ambush: '掠夺突袭',
                    zombie_horde: '尸潮压境',
                    mutant_beasts: '畸变兽群',
                    acid_rain: '酸雨侵蚀',
                    deep_freeze: '极寒霜冻',
                    camp_hazard: '营地险情',
                    compromise: '折中调和',
                    appease: '安抚让步',
                    decree: '强硬裁定',
                    raid: '敌袭冲击',
                    siege: '围城总攻',
                    weather: '极端天灾',
                    sabotage: '内部破坏',
                    power: '电网过载',
                    collapse: '结构险情',
                };
                const tagsHtml = (Array.isArray(c.tags) ? c.tags : []).slice(0, 4)
                    .map(display).filter(Boolean)
                    .map((t) => `<span class="igs-camp-chr-chip">${escapeHtml(CHRONICLE_TAG_ZH[t] || t)}</span>`)
                    .join('');
                return `
                  <div class="igs-camp-report-card igs-camp-chr-card" data-chronicle-id="${escapeHtml(c.id)}" data-chronicle-kind="${escapeHtml(c.kind || 'note')}">
                    <div class="igs-camp-section-head">
                      <span class="igs-camp-section-title">${escapeHtml(c.title)}</span>
                      <span class="igs-camp-tag" data-tone="${kindTone}">${escapeHtml(kindLabel)}</span>
                    </div>
                    ${metaBits.length ? `<div class="igs-camp-chr-meta">${escapeHtml(metaBits.join(' ｜ '))}</div>` : ''}
                    <div class="igs-camp-chr-overview" data-chr-overview>
                      <span class="igs-camp-chr-label">概要</span>
                      <span>${escapeHtml(overviewText)}</span>
                    </div>
                    ${detailsText ? `<div class="igs-camp-chr-details" data-chr-details><span class="igs-camp-chr-sublabel">经过：</span>${escapeHtml(detailsText)}</div>` : ''}
                    ${(impactText || tagsHtml) ? `
                      <div class="igs-camp-chr-foot">
                        ${impactText ? `<span class="igs-camp-chr-impact" data-chr-impact>变动：${escapeHtml(impactText)}</span>` : ''}
                        ${tagsHtml ? `<span class="igs-camp-chr-tags">${tagsHtml}</span>` : ''}
                      </div>
                    ` : ''}
                  </div>
                `;
            }).join('')
            : '<div class="igs-camp-kv-row"><span class="igs-camp-tag">暂无纪要</span></div>';

        const formatReportExcerpt = (rawBody) => formatChronicleReportExcerpt(rawBody);
        const reportCards = turns.length
            ? turns.slice(0, 10).map((t) => {
                const clean = formatReportExcerpt(t.body || '');
                const excerpt = clean.slice(0, 110) + (clean.length > 110 ? '…' : '');
                return `
                  <div class="igs-camp-report-card" data-report-ordinal="${t.ordinal}">
                    <div class="igs-camp-section-head">
                      <span class="igs-camp-section-title">第 #${t.ordinal} 轮</span>
                      <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="open-report" data-turn-ordinal="${t.ordinal}">阅读</button>
                    </div>
                    <div class="igs-camp-report-excerpt">${escapeHtml(excerpt || '记录封存')}</div>
                  </div>
                `;
            }).join('')
            : '<div class="igs-camp-kv-row"><span class="igs-camp-tag">暂无报告</span></div>';

        const leadLock = hasLeadSelected ? getProtagonistBusyLock(preview) : null;
        const reportsOpen = root?.querySelector?.('[data-exp-reports]')?.open ?? Boolean(activeExps.length || quickCompletedBannerHtml);
        const links = `
          <button type="button" data-camp-action="open-reader">进入剧情</button>
          <details data-exp-reports ${reportsOpen ? 'open' : ''}>
            <summary>进行中探险 ${activeExps.length} · 查看战报</summary>
            <div class="igs-camp-stack-list">${quickCompletedBannerHtml}${activeExpHtml}</div>
            <h3>营地纪要 · ${chronicles.length} 条</h3><div class="igs-camp-stack-list">${chronicleCards}</div>
            <h3>历史卷宗 · ${turns.length} 份</h3><div class="igs-camp-stack-list">${reportCards}</div>
          </details>`;
        selectedDeputyId = validExpeditionDeputy(preview, validSelected, selectedDeputyId);
        return renderExpeditionPlan({
            view, selectedDeputyId, destinations, destinationId: selectedDestinationId, selectedIds: validSelected, getAbilityScore,
            getPortrait: (m) => portraitUrls.get(m.id) || m.portraitUrl, bgImgSrcAttrs,
            siteAction: 'data-camp-action="exp-select-site"', memberAction: 'data-camp-action="exp-toggle-member"',
            backAction: 'data-camp-action="switch-tab" data-tab="build" data-camp-tab-mode="oil"',
            status: escapeHtml(leadLock ? '主角忙碌中' : selectedModeLabel), links,
            filters: ringTabsHtml, discovery: fogDiscoverCardHtml,
            travelTime: (d) => {
                const time = formatSlotsAndRealTime(Math.max(1, Number(d.travelSlots) || 1), expDayMs);
                return `${time.gameText} · 现实 ${time.realText}`;
            },
            renderDispatch: (d) => `<button type="button" data-primary="1" data-camp-action="exp-depart-squad"
                data-dest-id="${escapeHtml(d.id)}" ${leadLock ? `data-lead-locked="1" title="${escapeHtml(leadLock.message || '主角忙碌中')}"` : ''}
                ${!validSelected.length || leadLock ? 'disabled' : ''}>${hasLeadSelected || !validSelected.length ? '率队出发' : '小队代行'}</button>`,
        });
    }

    function memberPassives(preview, member, spotlight = false) {
        const fallback = member.id === 'lead' && !member.specialties?.length && preview.startConfig?.protagonist?.specialties;
        return renderPassiveChips(fallback ? { ...member, specialties: fallback } : member, { spotlight });
    }

    function renderCancelTreatment(camp, memberId) {
        if (!isUnderTreatment(camp, memberId)) return '';
        return `<button type="button" data-camp-action="cancel-treatment" data-job-id="${escapeHtml(treatmentJob(camp).id)}"
            style="background:#292b2d;color:#eceae4;border:1px solid #55585b;border-radius:6px;padding:7px 12px;white-space:nowrap">取消疗伤</button>`;
    }

    function renderSurvivorsAndChatTabHtml(view) {
        const preview = view.preview;
        const survs = Object.values(preview?.survivors?.byId || {});
        const outIds = collectActiveExpeditionMemberIds(preview?.expeditions);
        const leadAway = isLeadAway(preview);
        const heightMap = { short: '偏矮', average: '中等', tall: '高挑' };
        const buildMap = { slim: '偏瘦', average: '匀称', stocky: '壮硕' };
        const statusMap = { member: '在营', wild: '暂居', hostile: '敌对', dead: '阵亡', unmet: '未结识' };

        if (!selectedSurvivorId || !preview?.survivors?.byId?.[selectedSurvivorId]) {
            const firstCompanion = survs.find((s) => s && s.id !== 'lead');
            selectedSurvivorId = firstCompanion?.id || survs[0]?.id || null;
        }
        const activeSurv = (selectedSurvivorId && preview?.survivors?.byId?.[selectedSurvivorId]) || survs[0] || null;

        const currentDay = Number(preview?.clock?.day) || 1;
        const campResources = preview?.camp?.resources || {};
        const medResId = resolveCampResourceId(preview?.camp, lastView?.config, ['medicine', 'meds'], '药品');
        const medCount = Math.floor(Number(campResources[medResId]) || 0);
        const foodCount = Math.floor(Number(campResources.food) || 0);
        const rosterDailyNet = estimateDailyNet(preview?.camp, lastView?.config, preview?.startConfig?.difficulty);
        const recruitSupplyImpact = formatRecruitSupplyImpact(preview?.camp, lastView?.config, preview?.startConfig?.difficulty);
        // R32：所有受伤成员卡片 / 聚焦卡直接给「包扎」，药品不足时禁用并写明原因（不再藏在互动菜单里）
        const renderTreatBtn = (surv, { size = 'sm', variant = '' } = {}) => {
            const cancel = renderCancelTreatment(preview.camp, surv.id);
            if (cancel) return cancel;
            const noMed = medCount < 1;
            const treatTip = noMed
                ? '药品不足：需 药品×1'
                : '耗 药品×1 · 安排清创包扎，完成后结算伤势';
            return `<button type="button" class="igs-camp-btn" ${variant ? `data-variant="${variant}" ` : ''}${size ? `data-size="${size}" ` : ''}data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="treat" data-resource-id="${escapeHtml(medResId)}" data-camp-treat="${escapeHtml(surv.id)}" title="${treatTip}" ${noMed || leadAway ? 'disabled' : ''}>${noMed ? '包扎（药品不足）' : '包扎 · 药1'}</button>`;
        };

        const rosterCards = survs.map((s) => {
            const imgUrl = portraitUrls.get(s.id) || '';
            const hTxt = heightMap[s.recipe?.body?.height] || '中等';
            const bTxt = buildMap[s.recipe?.body?.build] || '匀称';
            const isOut = outIds.has(s.id);
            const stTxt = isOut ? '探险中' : (statusMap[s.status] || s.status);
            const favor = s.dims?.好感 ?? 0;
            const favorPct = Math.max(0, Math.min(100, Math.round(Number(favor) || 0)));
            const woundsCount = Array.isArray(s.wounds) ? s.wounds.length : 0;
            const injuryVal = Math.round(Number(s.injury) || 0);
            const hasWounds = woundsCount > 0 || injuryVal > 0;
            const vitals = ensureSurvivorVitals(s);
            const vitalTier = getSurvivorVitalTier(s);
            const staminaVal = Math.round(Number(vitals.stamina) || 0);
            const energyVal = Math.round(Number(vitals.energy) || 0);
            const vitalBadge = (s.status !== 'dead' && vitalTier.id !== 'fresh')
                ? `<span class="igs-camp-tag" data-tone="${vitalTier.tone}" title="${escapeHtml(vitalTier.desc)}">${escapeHtml(vitalTier.label)}</span>`
                : '';
            const vitalsBarsHtml = s.status !== 'dead' ? `
              <div class="igs-camp-vitals-grid" title="体力与精力过低会拖慢工效、削弱判定，持续透支可能导致伤病乃至虚脱倒下">
                <div class="igs-camp-vital-row">
                  <span class="igs-camp-vital-label">体力</span>
                  <span class="igs-camp-vital-bar"><span class="igs-camp-vital-fill" data-kind="stamina" data-low="${staminaVal < 30 ? '1' : '0'}" style="width:${staminaVal}%"></span></span>
                  <span class="igs-camp-vital-val">${staminaVal}</span>
                </div>
                <div class="igs-camp-vital-row">
                  <span class="igs-camp-vital-label">精力</span>
                  <span class="igs-camp-vital-bar"><span class="igs-camp-vital-fill" data-kind="energy" data-low="${energyVal < 30 ? '1' : '0'}" style="width:${energyVal}%"></span></span>
                  <span class="igs-camp-vital-val">${energyVal}</span>
                </div>
              </div>
            ` : '';
            const restedToday = s.actionLog?.restDay === currentDay;
            const needsRest = s.status === 'member' && !isOut && (staminaVal < 80 || energyVal < 80);
            const motivated = (Number(s.motivatedUntilDay) || 0) >= currentDay;
            const injuryTier = describeInjuryTier(injuryVal);
            const woundBadge = s.status === 'dead'
                ? ''
                : (woundsCount > 0
                    ? `<span class="igs-camp-tag" data-tone="bad" title="${escapeHtml(s.wounds.map((w) => w?.label || w).filter(Boolean).join('、'))}">${injuryTier.label ? `${injuryTier.label} ${injuryVal}% · ` : ''}负伤×${woundsCount}</span>`
                    : (injuryVal > 0 ? `<span class="igs-camp-tag" data-tone="${injuryTier.tone}">${escapeHtml(injuryTier.label)} ${injuryVal}%</span>` : ''));
            const deathCountdown = estimateDeathCountdown(s, preview?.camp, rosterDailyNet);
            const deathCountdownHtml = deathCountdown
                ? `<div class="igs-camp-death-countdown" data-urgent="${deathCountdown.days <= 2 ? '1' : '0'}">${deathCountdown.days <= 1
                    ? `⚠ 危殆：次日跨日将致命（预计伤势 +${deathCountdown.nextDayGain}%，${describeDeathCountdownAdvice(deathCountdown)}）`
                    : `⚠ ${deathCountdown.hasShortage && deathCountdown.hasBurnout ? '断供+过劳' : (deathCountdown.hasShortage ? '断供趋势' : '过劳透支')}：约 ${deathCountdown.days} 天后致命（次日预计 +${deathCountdown.nextDayGain}% · ${describeDeathCountdownAdvice(deathCountdown, { short: true })}）`}</div>`
                : '';
            const canChat = s.id !== 'lead' && !isOut && (s.status === 'member' || s.status === 'wild');
            const nextMilestone = canChat ? getNextBondMilestone(s) : null;
            const traitProfile = s.id !== 'lead' ? deriveNpcBehaviorProfile(s, preview) : null;
            const bondChips = [
                ...(s.id !== 'lead' && s.status === 'member' && Number(favor) >= 30 ? ['<span class="igs-camp-chr-chip" data-tone="good">挚友被动</span>'] : []),
                ...(s.id !== 'lead' && s.status === 'member' && Number(favor) >= 60 ? ['<span class="igs-camp-chr-chip" data-tone="good">助战×1.35</span>'] : []),
            ].join('');
            const traitLine = (traitProfile?.traitLabels?.length || motivated || bondChips)
                ? `<div class="igs-camp-chr-tags">${(traitProfile?.traitLabels || []).map((t) => `<span class="igs-camp-chr-chip">${escapeHtml(t)}</span>`).join('')}${motivated ? '<span class="igs-camp-chr-chip" data-tone="good">干劲+25%</span>' : ''}${bondChips}</div>`
                : '';
            const pqLine = (s.id !== 'lead' && s.status === 'member' && s.personalQuest)
                ? `<div class="igs-camp-pq-line" data-done="${s.personalQuest.completed ? '1' : '0'}">${s.personalQuest.completed ? '✓' : '◇'} 心愿「${escapeHtml(s.personalQuest.title)}」· ${escapeHtml(s.personalQuest.completed ? '已达成' : s.personalQuest.desc)}</div>`
                : '';
            const assignedPost = preview?.camp?.assignments?.[s.id] || '';
            const postLabel = assignedPost
                ? (assignedPost.startsWith('build:') ? '施工中' : '岗位值守')
                : (isOut ? '外出探险' : '自由活动');
            const soleWarn = (s.status === 'member' && !restedToday)
                ? getSoleWorkerFacilityWarning(preview?.camp, lastView?.config, s.id)
                : null;
            const isSelected = activeSurv && activeSurv.id === s.id;
            const survSpecialties = memberPassives(preview, s);
            const survProfileSummary = String(
                s.profileSummary
                || (s.id === 'lead' ? preview?.startConfig?.protagonist?.profileSummary : '')
                || '',
            ).trim();
            const specialtiesHtml = survSpecialties.length
                ? `<div class="igs-camp-chr-tags" data-surv-specialties="${escapeHtml(s.id)}">${survSpecialties}</div>`
                : '';
            const profileSummaryHtml = survProfileSummary
                ? `<div class="igs-camp-surv-meta" data-surv-profile-summary="${escapeHtml(s.id)}">${escapeHtml(survProfileSummary)}</div>`
                : '';
            const wildPersuasionPrev = s.status === 'wild'
                ? evaluateRecruitPersuasionCheck(preview, s, { getAbilityScore })
                : null;
            const wildPersuasionRecord = s.lastPersuasionCheck
                || lastRecruitCheckBySurvivorId.get(s.id)?.check
                || (preview?.camp?.lastSkillCheckOutcome?.kind === 'recruit-persuasion' && preview.camp.lastSkillCheckOutcome.survivorId === s.id
                    ? preview.camp.lastSkillCheckOutcome.persuasionCheck
                    : null);
            const formatSignedVal = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
            const wildPersuasionLineHtml = wildPersuasionPrev
                ? `<div class="igs-camp-surv-meta" data-camp-recruit-persuasion="${escapeHtml(s.id)}">DC ${wildPersuasionPrev.dc} · 魅力 ${formatSignedVal(wildPersuasionPrev.chaMod)}${wildPersuasionPrev.speechBonus ? ` · 口才 +${wildPersuasionPrev.speechBonus}` : ''}${wildPersuasionPrev.affinityBonus ? ` · 好感 +${wildPersuasionPrev.affinityBonus}` : ''}${wildPersuasionPrev.moraleBonus ? ` · 士气 ${formatSignedVal(wildPersuasionPrev.moraleBonus)}` : ''}</div>`
                : '';
            const shortPersuasionTip = (!wildPersuasionRecord?.ok && wildPersuasionRecord?.failAdvice)
                ? String(wildPersuasionRecord.failAdvice).split(/[，。]/)[0].trim()
                : '';
            const wildPersuasionResultHtml = wildPersuasionRecord?.breakdown
                ? `<div class="igs-camp-surv-meta" data-camp-persuasion-result="${escapeHtml(s.id)}" style="color:${wildPersuasionRecord.ok ? '#8de4b5' : '#f5b49b'};" title="${escapeHtml(wildPersuasionRecord.failAdvice || '')}">${escapeHtml(wildPersuasionRecord.breakdown)}${shortPersuasionTip ? ` · ${escapeHtml(shortPersuasionTip)}` : ''}</div>`
                : '';
            const canOfferFoodForRecruit = s.status === 'wild' && foodCount >= 1 && s.actionLog?.giftDay !== currentDay;
            return `
              <div class="igs-camp-surv-card" data-surv-card="${escapeHtml(s.id)}" data-is-lead="${s.id === 'lead' ? '1' : '0'}" data-selected="${isSelected ? '1' : '0'}">
                <button type="button" class="igs-camp-surv-select-hit" data-camp-action="interact-survivor" data-survivor-id="${escapeHtml(s.id)}" aria-label="检视 ${escapeHtml(s.name)}">
                  <div class="igs-camp-surv-portrait-wrap">
                    <img class="igs-camp-surv-portrait" src="${escapeHtml(imgUrl)}" alt="${escapeHtml(s.name)}" />
                    <span class="igs-camp-surv-duty-pill">${escapeHtml(postLabel)}</span>
                  </div>
                </button>
                <div class="igs-camp-surv-body">
                  <div class="igs-camp-surv-head">
                    <button type="button" class="igs-camp-surv-name-btn" data-camp-action="select-survivor" data-survivor-id="${escapeHtml(s.id)}">
                      <strong class="igs-camp-surv-name">${escapeHtml(s.name)}</strong>
                      <span class="igs-camp-surv-role">${escapeHtml(s.roleTitle || (s.id === 'lead' ? '营地领袖' : '幸存者'))}</span>
                    </button>
                    <span class="igs-camp-surv-badges">
                      ${woundBadge}
                      ${vitalBadge}
                      <span class="igs-camp-tag" data-tone="${isOut ? 'accent' : (s.status === 'dead' ? 'bad' : (s.status === 'member' ? 'good' : 'accent'))}">${escapeHtml(stTxt)}</span>
                    </span>
                  </div>
                  <div class="igs-camp-surv-meta">${hTxt} · ${bTxt}${s.id === 'lead' ? ' · 营长核心' : ''}</div>
                  ${getSurvivorDisplayAppearance(s) ? `<div class="igs-camp-surv-appearance" title="${escapeHtml(getSurvivorDisplayAppearance(s))}">${escapeHtml(getSurvivorDisplayAppearance(s))}</div>` : ''}
                  ${vitalsBarsHtml}
                  ${deathCountdownHtml}
                  ${s.id !== 'lead' ? `
                    <div class="igs-camp-favor-row">
                      <span class="igs-camp-favor-label">信任</span>
                      <span class="igs-camp-favor-bar"><span class="igs-camp-favor-fill" style="width:${favorPct}%"></span></span>
                      <span class="igs-camp-favor-val">${favor}</span>
                    </div>
                  ` : ''}
                  ${traitLine}
                  ${specialtiesHtml}
                  ${profileSummaryHtml}
                  ${(() => {
                      const mState = ensureSurvivorMastery(s);
                      const topCraft = CRAFT_DOMAINS
                          .map((d) => ({ def: d, info: getCraftEfficiencyBonus(s, d.id), entry: mState[d.id] }))
                          .filter((x) => (x.info.level > 0 || (x.entry?.xp || 0) > 0))
                          .sort((a, b) => (b.info.level - a.info.level) || ((b.entry?.xp || 0) - (a.entry?.xp || 0)))
                          .slice(0, 3);
                      if (!topCraft.length) return '';
                      return `<div class="igs-surv-mastery-row" data-surv-mastery="1">${topCraft.map((x) => `<span class="igs-camp-tag" data-tone="${x.info.level >= 4 ? 'good' : 'accent'}" title="${escapeHtml(`${x.def.name} Lv.${x.info.level} ${x.info.title} · 效率+${Math.round(x.info.efficiencyBonus * 100)}%`)}">${escapeHtml(x.def.name)} Lv.${x.info.level}</span>`).join('')}</div>`;
                  })()}
                  ${pqLine}
                  ${canChat ? `
                    <div class="igs-camp-kv-row igs-camp-surv-actions">
                      ${nextMilestone
                          ? `<button type="button" class="igs-camp-btn igs-camp-btn-bond" data-variant="primary" data-size="sm" data-camp-action="trigger-bond-event" data-survivor-id="${escapeHtml(s.id)}" data-milestone="${nextMilestone}" ${leadAway ? 'disabled title="外出探险中"' : ''}>★ 羁绊事件 · ${nextMilestone}</button>`
                          : `<button type="button" class="igs-camp-btn" data-camp-action="open-npc-chat" data-survivor-id="${escapeHtml(s.id)}">聊一聊</button>`}
                      ${hasWounds ? renderTreatBtn(s) : ''}
                      ${needsRest && vitalTier.id !== 'fresh' ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(s.id)}" data-action-kind="rest" data-sole-worker-warn="${soleWarn ? '1' : '0'}" title="${escapeHtml(soleWarn ? soleWarn.detailText : '暂离岗位歇息，恢复体力与精力')}" ${leadAway || restedToday ? 'disabled' : ''}>${restedToday ? '已轮休' : (soleWarn ? '安排休整（会停工）' : '安排休整')}</button>` : ''}
                      ${s.status === 'wild' ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="recruit-survivor" data-survivor-id="${escapeHtml(s.id)}" title="${escapeHtml([recruitSupplyImpact.shortText, recruitSupplyImpact.detailText].filter(Boolean).join(' · '))}">魅力游说招募</button>` : ''}
                      ${s.status === 'wild' ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="recruit-survivor-offer" data-survivor-id="${escapeHtml(s.id)}" title="先赠予口粮×1提升好感(+5)再发起魅力游说" ${canOfferFoodForRecruit && !leadAway ? '' : 'disabled'}>携带口粮筹码游说</button>` : ''}
                    </div>
                    ${wildPersuasionLineHtml}
                    ${wildPersuasionResultHtml}
                    ${soleWarn && needsRest && vitalTier.id !== 'fresh' ? `<div class="igs-camp-surv-meta" data-camp-sole-warn="1">${escapeHtml(soleWarn.detailText)}</div>` : ''}
                  ` : (s.id === 'lead' && !isOut && s.status !== 'dead' ? `
                    <div class="igs-camp-kv-row igs-camp-surv-actions">
                      ${needsRest ? `<button type="button" class="igs-camp-btn" data-variant="${vitalTier.id === 'exhausted' || vitalTier.id === 'collapsed' ? 'primary' : ''}" data-size="sm" data-camp-action="survivor-do-action" data-survivor-id="lead" data-action-kind="rest" ${restedToday ? 'disabled' : ''}>${restedToday ? '今日已休整' : '原地小憩'}</button>` : ''}
                      ${hasWounds ? renderTreatBtn(s) : ''}
                    </div>
                  ` : '')}
                </div>
              </div>
            `;
        }).join('');

        let spotlightHtml = '';
        if (activeSurv) {
            const spUrl = portraitUrls.get(activeSurv.id) || '';
            const spOut = outIds.has(activeSurv.id);
            const spSt = spOut ? '探险中' : (statusMap[activeSurv.status] || activeSurv.status);
            const spCanChat = activeSurv.id !== 'lead' && !spOut && (activeSurv.status === 'member' || activeSurv.status === 'wild');
            const spHasWounds = (Array.isArray(activeSurv.wounds) && activeSurv.wounds.length > 0) || (Number(activeSurv.injury) || 0) > 0;
            const spMotivated = (Number(activeSurv.motivatedUntilDay) || 0) >= currentDay;
            const spMilestone = spCanChat ? getNextBondMilestone(activeSurv) : null;
            const spFavor = activeSurv.dims?.好感 ?? 0;
            const spVitals = ensureSurvivorVitals(activeSurv);
            const spVitalTier = getSurvivorVitalTier(activeSurv);
            const spInjVal = Math.round(Number(activeSurv.injury) || 0);
            const spInjTier = describeInjuryTier(spInjVal);
            const spCountdown = estimateDeathCountdown(activeSurv, preview?.camp, rosterDailyNet);
            const spTraits = activeSurv.id !== 'lead' ? (deriveNpcBehaviorProfile(activeSurv, preview)?.traitLabels || []) : ['据点核心', '指挥决策'];

            const spProfileSummary = String(
                activeSurv.profileSummary
                || (activeSurv.id === 'lead' ? preview?.startConfig?.protagonist?.profileSummary : '')
                || '',
            ).trim();
            const spWildPersuasionRecord = activeSurv.lastPersuasionCheck
                || lastRecruitCheckBySurvivorId.get(activeSurv.id)?.check
                || null;
            spotlightHtml = `
              <div class="igs-camp-op-stage">
                <div class="igs-camp-op-watermark" aria-hidden="true">${escapeHtml(activeSurv.name)}</div>
                <div class="igs-camp-op-figure-wrap">
                  ${spUrl ? `<img class="igs-camp-op-figure" src="${escapeHtml(spUrl)}" alt="${escapeHtml(activeSurv.name)}" />` : ''}
                </div>
                <div class="igs-camp-op-overlay">
                  <div class="igs-camp-op-id">
                    <span class="igs-camp-op-role">${escapeHtml(activeSurv.roleTitle || (activeSurv.id === 'lead' ? '营地领袖' : '幸存者'))}</span>
                    <h3 class="igs-camp-op-name">${escapeHtml(activeSurv.name)}</h3>
                  </div>
                  <div class="igs-camp-op-stats">
                    <span class="igs-camp-tag" data-tone="${spOut ? 'accent' : (activeSurv.status === 'dead' ? 'bad' : 'good')}">${escapeHtml(spSt)}</span>
                    ${activeSurv.status !== 'dead' && spInjVal > 0 ? `<span class="igs-camp-tag" data-tone="${spInjTier.tone}">${escapeHtml(spInjTier.label)} ${spInjVal}%</span>` : ''}
                    ${activeSurv.status !== 'dead' ? `<span class="igs-camp-tag" data-tone="${spVitalTier.tone}">体力 ${Math.round(spVitals.stamina)} · 精力 ${Math.round(spVitals.energy)}</span>` : ''}
                    ${activeSurv.id !== 'lead' ? `<span class="igs-camp-tag" data-tone="accent">好感 ${spFavor}</span>` : ''}
                    ${spMotivated ? '<span class="igs-camp-tag" data-tone="good">干劲+25%</span>' : ''}
                    ${(activeSurv.id !== 'lead' && activeSurv.status === 'member' && Number(spFavor) >= 30) ? '<span class="igs-camp-tag" data-tone="good">挚友被动</span>' : ''}
                    ${(activeSurv.id !== 'lead' && activeSurv.status === 'member' && Number(spFavor) >= 60) ? '<span class="igs-camp-tag" data-tone="good">助战×1.35</span>' : ''}
                    ${spTraits.map((t) => `<span class="igs-camp-chr-chip">${escapeHtml(t)}</span>`).join('')}
                    ${memberPassives(preview, activeSurv, true)}
                  </div>
                  ${spProfileSummary ? `<div class="igs-camp-op-appearance" data-spotlight-profile-summary="1">${escapeHtml(spProfileSummary)}</div>` : ''}
                  ${spWildPersuasionRecord?.breakdown ? `<div class="igs-camp-op-appearance" data-spotlight-persuasion-result="1" style="color:${spWildPersuasionRecord.ok ? '#8de4b5' : '#f5b49b'};">游说检定：${escapeHtml(spWildPersuasionRecord.breakdown)}${!spWildPersuasionRecord.ok && spWildPersuasionRecord.failAdvice ? ` · ${escapeHtml(spWildPersuasionRecord.failAdvice)}` : ''}</div>` : ''}
                  ${(activeSurv.id !== 'lead' && activeSurv.status === 'member' && activeSurv.personalQuest) ? `<div class="igs-camp-pq-line" data-done="${activeSurv.personalQuest.completed ? '1' : '0'}">${activeSurv.personalQuest.completed ? '✓' : '◇'} 心愿「${escapeHtml(activeSurv.personalQuest.title)}」· ${escapeHtml(activeSurv.personalQuest.completed ? '已达成' : activeSurv.personalQuest.desc)}</div>` : ''}
                  ${getSurvivorDisplayAppearance(activeSurv) ? `<div class="igs-camp-op-appearance">${escapeHtml(getSurvivorDisplayAppearance(activeSurv))}</div>` : ''}
                  ${spCountdown ? `<div class="igs-camp-death-countdown" data-urgent="${spCountdown.days <= 2 ? '1' : '0'}">${spCountdown.days <= 1 ? `⚠ 危殆：次日跨日将致命（预计伤势 +${spCountdown.nextDayGain}%，${describeDeathCountdownAdvice(spCountdown)}）` : `⚠ 按当前趋势约 ${spCountdown.days} 天后致命（次日预计 +${spCountdown.nextDayGain}% · ${describeDeathCountdownAdvice(spCountdown, { short: true })}）`}</div>` : ''}
                  ${spCanChat ? `
                    <div class="igs-camp-op-actions">
                      ${spMilestone
                          ? `<button type="button" class="igs-camp-btn igs-camp-btn-bond" data-variant="primary" data-camp-action="trigger-bond-event" data-survivor-id="${escapeHtml(activeSurv.id)}" data-milestone="${spMilestone}" ${leadAway ? 'disabled' : ''}>★ 羁绊事件 · 信任 ${spMilestone}</button>`
                          : `<button type="button" class="igs-camp-btn" data-camp-action="open-npc-chat" data-survivor-id="${escapeHtml(activeSurv.id)}">聊一聊</button>`}
                      ${spHasWounds ? renderTreatBtn(activeSurv, { size: '' }) : ''}
                    </div>
                  ` : (activeSurv.id === 'lead' && !spOut && spHasWounds ? `
                    <div class="igs-camp-op-actions">
                      ${renderTreatBtn(activeSurv, { size: '', variant: 'primary' })}
                    </div>
                  ` : '')}
                </div>
              </div>
            `;
        }

        const survDeepRest = describeDeepRestRecovery(preview?.camp);
        const survArrivedWarn = preview?.threat?.active?.status === 'arrived';
        const survRestArmed = survArrivedWarn && threatAdvanceArmedKey === '1:深休整';
        const scheduleBarHtml = renderCampScheduleBarHtml(view);
        const needsReport = evaluateCampNeedsLadder(preview?.camp, survs, preview?.customRegistry || null);
        const councilFactions = classifyCouncilFactions(survs);
        const councilState = preview?.council || null;
        const activeCouncilIssue = councilState?.activeIssue || null;
        const factionNames = {
            pragmatic_crafters: '务实工匠',
            mutual_healers: '互助医疗',
            iron_guards: '铁血防卫',
        };
        const needsLadderHtml = `
          <div class="igs-camp-section igs-needs-card" data-camp-needs-ladder="1">
            <div class="igs-camp-section-head">
              <span class="igs-camp-section-title">五维心智需求阶梯</span>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="igs-camp-tag" data-tone="${needsReport.overallScore >= 65 ? 'good' : (needsReport.overallScore >= 40 ? 'accent' : 'warn')}">综合 ${Math.round(needsReport.overallScore)} · ${escapeHtml(needsReport.qualityLabel || '勉强维系')}</span>
                <span class="igs-camp-tag" data-tone="${needsReport.dailyMoraleDelta >= 0 ? 'good' : 'bad'}">士气 ${needsReport.dailyMoraleDelta >= 0 ? '+' : ''}${formatNumber(needsReport.dailyMoraleDelta)}/日</span>
              </div>
            </div>
            <div class="igs-needs-grid">
              ${NEEDS_DIMENSIONS.map((dim) => {
                  const rawDim = needsReport.dimensions?.[dim.id];
                  const dimScore = typeof rawDim === 'number' ? rawDim : Number(rawDim?.score);
                  const pct = Math.max(0, Math.min(100, Math.round(Number.isFinite(dimScore) ? dimScore : 0)));
                  const tone = pct >= 65 ? 'good' : (pct >= 40 ? 'accent' : 'warn');
                  return `
                    <div class="igs-needs-row" data-need-dim="${escapeHtml(dim.id)}">
                      <span class="igs-needs-label">${escapeHtml(dim.name)}</span>
                      <span class="igs-needs-bar"><span class="igs-needs-fill" data-tone="${tone}" style="width:${pct}%"></span></span>
                      <span class="igs-needs-val">${pct}</span>
                    </div>
                  `;
              }).join('')}
            </div>
            ${Array.isArray(needsReport.customSources) && needsReport.customSources.length > 0
                ? `<div class="igs-camp-muted-note">自创设施贡献：${needsReport.customSources.slice(0, 4).map((cs) => escapeHtml(cs.name || cs.blueprintId || '自创设施')).join('、')}</div>`
                : ''}
          </div>
        `;
        const councilCardHtml = (councilFactions.active || activeCouncilIssue)
            ? `
              <div class="igs-camp-section igs-council-card" data-camp-council-card="1">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">营火议事与派系</span>
                  <span class="igs-camp-tag" data-tone="${activeCouncilIssue ? 'warn' : 'accent'}">${activeCouncilIssue ? '待表决提案' : `派系活跃（${councilFactions.memberCount} 人）`}</span>
                </div>
                <div class="igs-council-factions">
                  ${Object.entries(factionNames).map(([fid, fname]) => {
                      const sat = Math.round(Number(councilState?.factionSatisfaction?.[fid] ?? 50));
                      const cnt = councilFactions.factions?.[fid]?.count || 0;
                      const tone = sat >= 60 ? 'good' : (sat >= 35 ? 'accent' : 'bad');
                      return `<span class="igs-camp-tag" data-tone="${tone}">${escapeHtml(fname)} ${cnt}人 · 满意度 ${sat}</span>`;
                  }).join('')}
                </div>
                ${activeCouncilIssue ? `
                  <div class="igs-council-issue" data-council-issue-id="${escapeHtml(activeCouncilIssue.issueId || activeCouncilIssue.id || '')}">
                    <div class="igs-council-issue-title">${escapeHtml(activeCouncilIssue.title || '营地议题')}</div>
                    <div class="igs-camp-muted-note">${escapeHtml(activeCouncilIssue.summary || activeCouncilIssue.description || '')}</div>
                    <div class="igs-council-choices">
                      ${(activeCouncilIssue.choices || []).map((ch) => `
                        <button
                          type="button"
                          class="igs-camp-btn igs-council-choice-btn"
                          data-size="sm"
                          data-camp-action="council-vote"
                          data-choice-id="${escapeHtml(ch.id)}"
                          data-choice-label="${escapeHtml(ch.label || ch.id)}"
                          title="${escapeHtml(ch.description || '')}"
                        >${escapeHtml(ch.label || ch.id)}${Number(ch.moraleDelta) ? `（士气 ${ch.moraleDelta > 0 ? '+' : ''}${ch.moraleDelta}）` : ''}</button>
                      `).join('')}
                    </div>
                  </div>
                ` : '<div class="igs-camp-muted-note">当前无待表决的营火提案，跨日将按营地局势自动触发新议题。</div>'}
              </div>
            `
            : '';
        return `
          <div class="igs-camp-op-hall">
            ${spotlightHtml}
            <div class="igs-camp-op-roster-col">
              ${leadAway ? '<div class="igs-camp-warn-strip">主角外出探险中</div>' : ''}
              ${scheduleBarHtml}
              <div class="igs-camp-deep-rest-bar" data-camp-deep-rest-section="survivors">
                <div class="igs-camp-deep-rest-copy">
                  <span class="igs-camp-deep-rest-title">营地全员深休整 (+6h)</span>
                  <span class="igs-camp-deep-rest-meta">${escapeHtml(survDeepRest.shortHint)} · 压低过劳风险</span>
                </div>
                <button
                  type="button"
                  class="igs-camp-btn"
                  data-size="sm"
                  data-variant="primary"
                  data-camp-action="clock-advance"
                  data-steps="1"
                  data-reason="深休整"
                  data-deep-rest-btn="survivors"
                  ${survArrivedWarn ? 'data-threat-arrived-warn="1"' : ''}
                  title="${escapeHtml(survArrivedWarn ? `⚠ 压境威胁已抵近防线！${survDeepRest.detailHint}，需二次点击确认` : survDeepRest.detailHint)}"
                  ${leadAway ? 'disabled' : ''}
                >${survRestArmed ? '确认深休整 +6h' : (survArrivedWarn ? '⚠ 深休整 +6h' : '深休整 +6h')}</button>
              </div>
              ${needsLadderHtml}
              ${councilCardHtml}
              <div class="igs-camp-section" style="flex:1 1 auto;">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">${uiArtImg('people', 20, 'igs-camp-head-art')} <span>在册成员</span></span>
                  <span class="igs-camp-tag" data-tone="accent">${survs.length} 人</span>
                </div>
                <div class="igs-camp-surv-grid">${rosterCards || '<span class="igs-camp-tag">无</span>'}</div>
              </div>
            </div>
          </div>
        `;
    }

    function renderStoryBlueprint(event, preview, ids) {
        const offer = event?.blueprintOffer;
        if (!offer) return '';
        const picked = offer.candidates.find(row => row.id === offer.pickedId);
        if (picked) {
            const result = picked.kind === 'tech'
                ? `研究进度 +${offer.boostPoints} · ${preview.tech.progressById[picked.targetId]}/${BACKBONE_TECH_MAP[picked.targetId].cost}`
                : picked.kind === 'card' ? '已加入开战卡组' : '图纸已解锁';
            return `<div class="igs-story-blueprint" data-story-picked="${escapeHtml(picked.id)}"><strong>已领取 · ${escapeHtml(picked.name)}</strong><div>${result}</div></div>`;
        }
        const choices = storyBlueprintChoices(preview, event, ids);
        if (!choices.length) return '<div class="igs-story-blueprint">蓝图均已掌握，本次选择已结束。</div>';
        const labels = { tech: '科技', recipe: '配方', building: '建筑', card: '战术卡' };
        const eras = ['', '残火', '工业', '联防', '奇迹'];
        return `<details class="igs-story-blueprint" data-story-offer="${escapeHtml(event.id)}">
          <summary>找回蓝图 · ${choices.length === 1 ? '领取剩余图纸' : `${choices.length} 选 1`}</summary>
          <div class="igs-story-blueprint-list">${choices.map(row => `
            <button type="button" data-camp-action="event-blueprint-pick" data-event-id="${escapeHtml(event.id)}" data-candidate-id="${escapeHtml(row.id)}">
              <small>${eras[row.era]} · ${labels[row.kind]}</small><strong>${escapeHtml(row.name)}</strong>
              <span>${escapeHtml(row.detail)}</span>
            </button>`).join('')}</div>
        </details>`;
    }

    function renderSpecialEventModalHtml(view, blueprintIds) {
        if (resolvedEventOutcome && !activeEventModalId) {
            const out = resolvedEventOutcome;
            const tone = out.badgeTone || 'good';
            const artFallback = getOutcomeIllustrationSpec({ kind: out.kind || 'event', title: out.title });
            const heroUrl = out.imageUrl || artFallback.url;
            const heroPos = out.imagePosition || artFallback.focalPos || '50% 54%';
            const subtitle = out.subtitle || (out.choiceLabel ? `抉择 · ${out.choiceLabel}` : '');
            const detailLines = Array.isArray(out.detailLines) ? out.detailLines.filter(Boolean) : [];
            const chips = Array.isArray(out.chips) && out.chips.length
                ? out.chips
                : (out.impactText ? [{ label: out.impactText, tone: 'accent' }] : []);
            const reportDay = Number(view?.preview?.clock?.day) || 1;
            const reportCampName = view?.preview?.camp?.name || '废土据点';
            return `
              <div class="igs-camp-interact-backdrop" data-camp-event-outcome-modal="1">
                <div class="igs-camp-outcome-modal igs-report-frosted" data-tone="${escapeHtml(tone)}" data-outcome-kind="${escapeHtml(out.kind || 'event')}">
                  ${renderReportFileCodeHtml({ day: reportDay, campName: reportCampName, prefix: 'FILE' })}
                  <div class="igs-camp-outcome-hero">
                    <img class="igs-camp-outcome-hero-img" ${bgImgSrcAttrs(heroUrl)} alt="${escapeHtml(out.title)}" style="object-position:${escapeHtml(heroPos)};" decoding="async" draggable="false" />
                    <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                    <div class="igs-camp-outcome-hero-bar">
                      <span class="igs-camp-tag" data-tone="${escapeHtml(tone)}">${escapeHtml(out.badgeLabel || '处置落定')}</span>
                    </div>
                    <div class="igs-camp-outcome-hero-title">
                      <h3>${escapeHtml(out.title || '营地战报')}</h3>
                      ${subtitle ? `<div class="igs-camp-outcome-hero-sub">${escapeHtml(subtitle)}</div>` : ''}
                    </div>
                  </div>
                  <div class="igs-camp-outcome-body">
                    <div class="igs-camp-outcome-text">${escapeHtml(out.outcomeText || '')}</div>
                    ${detailLines.length ? `
                      <div class="igs-camp-outcome-notes">
                        ${detailLines.map((line) => `<div>• ${escapeHtml(line)}</div>`).join('')}
                      </div>
                    ` : ''}
                    ${chips.length ? `
                      <div class="igs-camp-outcome-chips">
                        ${chips.map((c) => `<span class="igs-camp-tag" data-tone="${escapeHtml(c.tone || 'accent')}">${escapeHtml(c.label)}</span>`).join('')}
                      </div>
                    ` : ''}
                    ${renderStoryBlueprint(view.preview.events?.byId?.[out.eventId], view.preview, blueprintIds)}
                    <div class="igs-camp-outcome-foot" style="gap:8px;align-items:center;">
                      ${Number.isInteger(out.storyOutcomeOrdinal) && out.storyOutcomeOrdinal >= 1
                          ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-outcome-story" data-turn-ordinal="${out.storyOutcomeOrdinal}" data-immersive-event-id="${escapeHtml(out.immersiveEventId || '')}">查看完整剧情 →</button>`
                          : ''}
                      ${renderReportStampButtonHtml({
                          action: 'close-event-outcome',
                          tone: 'crimson',
                          mainLabel: '已阅 · 归档',
                      })}
                    </div>
                  </div>
                </div>
              </div>
            `;
        }
        if (!activeEventModalId || !view?.preview) return '';
        const ev = view.preview.events?.byId?.[activeEventModalId];
        if (!ev || ev.status !== 'active') return '';
        const kindLabel = ev.kind === 'urgent' ? '紧急事件' : (ev.kind === 'npc_visit' ? '同伴来访' : '营地奇遇');
        const kindTone = ev.kind === 'urgent' ? 'bad' : 'accent';
        const leadBusyLock = getProtagonistBusyLock(view.preview);
        const isSameLockedEvent = Boolean(
            leadBusyLock
            && leadBusyLock.kind === 'immersive-event'
            && leadBusyLock.eventId === ev.id,
        );
        const blockedByOther = Boolean(leadBusyLock && !isSameLockedEvent);
        const segState = getEventSegState(ev.id);
        const segPhase = segState?.phase || '';
        const isEngaged = Boolean(segState?.engaged);
        const isFailed = segPhase === 'failed' || segPhase === 'error';
        const isForceResolvePending = segPhase === 'force-resolve-pending';
        const isProcessing = segPhase === 'processing' || (segPhase === 'generating' && isEngaged);
        const pregenReady = Boolean(
            isEventOpeningReady(ev.id)
            || (segState && (segPhase === 'segment-ready' || segPhase === 'viewing')),
        );
        const hasSegBody = Boolean(
            Array.isArray(segState?.segments)
            && segState.segments.some((s) => s && typeof s.body === 'string' && s.body.trim()),
        );

        const storyBody = ev.storyLead && ev.storyLead !== ev.summary
            ? `<div class="igs-camp-event-story" data-ai-story-lead="1">${escapeHtml(ev.storyLead)}</div>`
            : `<div class="igs-camp-outcome-text">${escapeHtml(ev.summary)}</div>`;

        const ignoreActionLabel = ev.kind === 'npc_visit' ? '改日再聊' : '不管了';
        const abandonTitleAttr = escapeHtml(
            `放弃本事件，后果等同于「${ignoreActionLabel}」并解锁主角`,
        );
        let recoveryBoxHtml = '';
        if (isFailed) {
            const errMsg = String(segState?.lastError?.message || segState?.lastError || '事件生成中断，未自动重发。');
            recoveryBoxHtml = `
              <div class="igs-camp-event-recovery-box" data-event-recovery="failed" data-tone="bad">
                <div><strong>生成中断</strong> · ${escapeHtml(errMsg)}</div>
                <div class="igs-camp-event-recovery-actions">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="retry-immersive-event" data-event-id="${escapeHtml(ev.id)}">重试</button>
                  ${isEngaged ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="force-resolve-immersive-event" data-event-id="${escapeHtml(ev.id)}">强制结案</button>` : ''}
                  ${isEngaged ? `<button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="abandon-immersive-event" data-event-id="${escapeHtml(ev.id)}" title="${abandonTitleAttr}">放弃</button>` : ''}
                </div>
              </div>
            `;
        } else if (isForceResolvePending) {
            const diagMsg = String(
                segState?.forceResolveDiagnostic?.message
                || '未检出结案标记，请强制结案或放弃。',
            );
            recoveryBoxHtml = `
              <div class="igs-camp-event-recovery-box" data-event-recovery="force-resolve-pending" data-tone="warn">
                <div><strong>待结案</strong> · ${escapeHtml(diagMsg)}</div>
                <div class="igs-camp-event-recovery-actions">
                  ${hasSegBody ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-immersive-event" data-mode="continue" data-event-id="${escapeHtml(ev.id)}">前往</button>` : ''}
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="force-resolve-immersive-event" data-event-id="${escapeHtml(ev.id)}">强制结案</button>
                  <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="abandon-immersive-event" data-event-id="${escapeHtml(ev.id)}" title="${abandonTitleAttr}">放弃</button>
                </div>
              </div>
            `;
        }

        const isPregenGenerating = (segPhase === 'generating' && !isEngaged)
            || (!pregenReady && !isFailed && !isForceResolvePending && !isEngaged && inFlightPregenIds.has(ev.id));
        if (isPregenGenerating) {
            return '';
        }
        const canGoNow = (pregenReady || isEngaged) && !blockedByOther && !isFailed && !isForceResolvePending && !isProcessing;
        const handleBtnLabel = blockedByOther
            ? (leadBusyLock?.kind === 'expedition' ? '主角外出中' : '主角忙碌中')
            : (isProcessing ? '进行中' : (canGoNow ? '前往' : '准备中'));

        const evCurDay = Math.max(1, Number(view?.preview?.clock?.day) || 1);
        const evWindow = formatEventWindowRemainText(ev, evCurDay);
        const evCampName = view?.preview?.camp?.name || '废土据点';
        const heroArt = getOutcomeIllustrationSpec({
            kind: ev.kind === 'urgent' ? 'event' : 'visit',
            title: `${ev.title || ''} ${ev.summary || ''}`,
        });
        const heroUrl = ev.imageUrl || heroArt.url;
        const heroPos = ev.imagePosition || heroArt.focalPos || '50% 54%';
        const npcObj = ev.npcId ? view.preview.survivors?.byId?.[ev.npcId] || null : null;
        const npcPortraitUrl = ev.npcId ? (portraitUrls.get(ev.npcId) || '') : '';
        const heroSub = npcObj?.name
            ? `${npcObj.name}${npcObj.roleTitle ? ` · ${npcObj.roleTitle}` : ''}`
            : '';
        return `
          <div class="igs-camp-interact-backdrop" data-camp-event-modal="1" data-event-id="${escapeHtml(ev.id)}" data-ai-event="${ev.aiGenerated ? '1' : '0'}">
            <div class="igs-camp-outcome-modal igs-report-frosted igs-camp-event-modal" data-tone="${kindTone}" role="dialog" aria-label="${escapeHtml(ev.title || '营地事件')}">
              ${renderReportFileCodeHtml({ day: evCurDay, campName: evCampName, prefix: 'EVENT' })}
              <div class="igs-camp-outcome-hero"${npcPortraitUrl ? ' data-has-portrait="1"' : ''}>
                <img class="igs-camp-outcome-hero-img" ${bgImgSrcAttrs(heroUrl)} alt="${escapeHtml(ev.title)}" style="object-position:${escapeHtml(heroPos)};" decoding="async" draggable="false" />
                <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                ${npcPortraitUrl ? `
                  <div class="igs-camp-event-hero-portrait" aria-hidden="true">
                    <img src="${escapeHtml(npcPortraitUrl)}" alt="${escapeHtml(npcObj?.name || '')}" decoding="async" draggable="false" />
                  </div>
                ` : ''}
                <div class="igs-camp-outcome-hero-bar">
                  <span class="igs-camp-tag" data-tone="${kindTone}">${escapeHtml(kindLabel)}</span>
                  <span class="igs-camp-tag" data-tone="${escapeHtml(evWindow.tone)}" data-event-window-tag="1">${escapeHtml(evWindow.label)}</span>
                </div>
                <div class="igs-camp-outcome-hero-title">
                  <h3>${escapeHtml(ev.title)}</h3>
                  ${heroSub ? `<div class="igs-camp-outcome-hero-sub">${escapeHtml(heroSub)}</div>` : ''}
                </div>
              </div>
              <div class="igs-camp-outcome-body igs-camp-event-body">
                ${storyBody}
                ${recoveryBoxHtml}
                <div class="igs-camp-event-foot">
                  <div class="igs-camp-event-foot-left">
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-special-event">稍后</button>
                    ${!isEngaged ? `<button type="button" class="igs-camp-btn" data-variant="${ev.kind === 'npc_visit' ? '' : 'danger'}" data-size="sm" data-camp-action="ignore-special-event" data-event-id="${escapeHtml(ev.id)}">${ev.kind === 'npc_visit' ? '改日再聊' : '不管了'}</button>` : ''}
                    ${isEngaged && isProcessing ? `<button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="abandon-immersive-event" data-event-id="${escapeHtml(ev.id)}" title="${abandonTitleAttr}">放弃</button>` : ''}
                  </div>
                  ${(!isFailed && !isForceResolvePending) ? `<button type="button" class="igs-camp-btn" data-variant="${canGoNow ? 'primary' : ''}" data-pregen-ready="${pregenReady ? '1' : '0'}" data-size="sm" data-camp-action="trigger-special-event" data-event-id="${escapeHtml(ev.id)}" ${canGoNow ? '' : 'disabled'}>${escapeHtml(handleBtnLabel)}</button>` : ''}
                </div>
              </div>
            </div>
          </div>
        `;
    }

    // Phase 3：废土基石三选一弹窗
    function renderCornerstoneModalHtml(view) {
        if (!activeCornerstoneOrderId || !view?.preview) return '';
        const sessionId = view?.scope?.sessionId || view.preview.startConfig?.seed || 'default';
        const ord = listActiveOrders(view.preview, sessionId).find((o) => o.id === activeCornerstoneOrderId && o.done);
        if (!ord || !ord.choices?.length) return '';
        const csCampName = view?.preview?.camp?.name || '废土据点';
        const csArt = getOutcomeIllustrationSpec({
            kind: 'event',
            title: `${ord.title || ''} 据点建设 废土基石`,
        });
        return `
          <div class="igs-camp-interact-backdrop" data-camp-cornerstone-modal="1" data-order-id="${escapeHtml(ord.id)}">
            <div class="igs-camp-outcome-modal igs-report-frosted igs-camp-cs-modal" data-tone="good" role="dialog" aria-label="${escapeHtml(ord.title)} · 废土基石">
              <div class="igs-report-file-code" aria-hidden="true">MILESTONE // 废土基石 · ${escapeHtml(csCampName)}</div>
              <div class="igs-camp-outcome-hero">
                <img class="igs-camp-outcome-hero-img" ${bgImgSrcAttrs(csArt.url)} alt="${escapeHtml(ord.title)}" style="object-position:${escapeHtml(csArt.focalPos || '50% 56%')};" decoding="async" draggable="false" />
                <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                <div class="igs-camp-outcome-hero-bar">
                  <span class="igs-camp-tag" data-tone="good">指令达成</span>
                </div>
                <div class="igs-camp-outcome-hero-title">
                  <h3>${escapeHtml(ord.title)}</h3>
                  <div class="igs-camp-outcome-hero-sub">废土基石三选一</div>
                </div>
              </div>
              <div class="igs-camp-outcome-body igs-camp-cs-body">
                <div class="igs-camp-cs-grid">
                  ${ord.choices.map((cs) => `
                    <button
                      type="button"
                      class="igs-camp-cs-card"
                      data-camp-action="pick-cornerstone"
                      data-order-id="${escapeHtml(ord.id)}"
                      data-cornerstone-id="${escapeHtml(cs.id)}"
                      data-cornerstone-name="${escapeHtml(cs.name)}"
                    >
                      <span class="igs-camp-tag" data-tone="accent">${escapeHtml(cs.tag)}</span>
                      <strong class="igs-camp-cs-name">${escapeHtml(cs.name)}</strong>
                      <span class="igs-camp-cs-desc">${escapeHtml(cs.desc)}</span>
                      <span class="igs-camp-cs-cta">确立此基石</span>
                    </button>
                  `).join('')}
                </div>
                <div class="igs-camp-cs-foot">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-cornerstone-modal">稍后抉择</button>
                </div>
              </div>
            </div>
          </div>
        `;
    }

    // Phase 7：第 28 天满月破围战报弹窗
    function renderFullMoonModalHtml(view) {
        const ms = view?.preview?.milestones;
        if (!ms?.fullMoonCleared || !fullMoonModalOpen) return '';
        const sum = ms.fullMoonSummary || {};
        const liveMembers = Math.max(Number(sum.memberCount) || 0, Number(view.preview.camp?.memberCount) || 1);
        const liveDefense = Math.max(Number(sum.defense) || 0, Number(view.preview.camp?.defense) || 0);
        const liveMorale = Number(view.preview.camp?.morale ?? sum.morale ?? 60);
        const liveRepelled = Math.max(
            Number(sum.raidsRepelled) || 1,
            (view.preview.raids?.history || []).filter((r) => r && r.outcome === 'repelled').length,
        );
        const liveCornerstones = Math.max(
            Number(sum.cornerstonesCount) || 0,
            Array.isArray(view.preview.orders?.cornerstones) ? view.preview.orders.cornerstones.length : 0,
        );
        const fullMoonCampName = view.preview.camp?.name || '避难所';
        const fullMoonDay = ms.fullMoonDay || 28;
        return `
          <div class="igs-camp-interact-backdrop" data-camp-fullmoon-modal="1">
            <div class="igs-camp-event-modal igs-camp-fullmoon-modal igs-report-frosted">
              ${renderReportFileCodeHtml({ day: fullMoonDay, campName: fullMoonCampName, prefix: 'ACT-I' })}
              <div class="igs-camp-section-head igs-camp-modal-head">
                <div class="igs-camp-section-title">
                  <span class="igs-camp-tag" data-tone="good">第一幕通关</span>
                  <span>第 ${fullMoonDay} 天 · 满月破围战报</span>
                </div>
              </div>
              <div style="padding:18px;display:flex;flex-direction:column;gap:14px;">
                <div style="font-size:14px;line-height:1.7;color:#e8edf5;">
                  据点「<strong>${escapeHtml(fullMoonCampName)}</strong>」成功扛住了铁锈帮满月总攻！第二幕无尽求生已自动开启，此后每 14 天将迎来更强外荒原大潮。
                </div>
                <div class="igs-camp-fullmoon-stats">
                  <div class="igs-camp-fm-stat"><span>在册成员</span><strong>${liveMembers} 人</strong></div>
                  <div class="igs-camp-fm-stat"><span>据点防御</span><strong>${liveDefense}</strong></div>
                  <div class="igs-camp-fm-stat"><span>营地士气</span><strong>${liveMorale}</strong></div>
                  <div class="igs-camp-fm-stat"><span>击退袭击</span><strong>${liveRepelled} 次</strong></div>
                  <div class="igs-camp-fm-stat"><span>废土基石</span><strong>${liveCornerstones} 枚</strong></div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="full-moon-epilogue">开启满月庆功终章</button>
                  ${renderReportStampButtonHtml({
                      action: 'dismiss-full-moon',
                      tone: 'gold',
                      mainLabel: '嘉奖 · 记功',
                  })}
                </div>
              </div>
            </div>
          </div>
        `;
    }

    function resolveRtScopeKey(view) {
        const sc = view?.scope || {};
        return `${sc.sessionId || 'default'}|${sc.branchId || 'main'}`;
    }

    function kickstartRealtimeClockAnchor(view) {
        if (!view?.ok || !view.preview) return;
        const sk = resolveRtScopeKey(view);
        const curTotalSlots = Number(view.preview?.clock?.totalSlots) || 0;
        const prevSaved = loadRealtimeAnchor(sk, getSafeLocalStorage());
        const slotMsNow = clockSync.getDayMs() / 4;
        const carriedNow = (prevSaved && prevSaved.lastTotalSlots === curTotalSlots)
            ? Math.max(Number(prevSaved.carriedSubSlotMs) || 0, Math.round((latestRtAdvance?.subSlotRatio || 0) * slotMsNow))
            : Math.round((latestRtAdvance?.subSlotRatio || 0) * slotMsNow);
        saveRealtimeAnchor(sk, {
            anchorUtcMs: clockSync.nowUtcMs(),
            carriedSubSlotMs: Math.min(Math.max(0, Math.round(slotMsNow - 1000)), carriedNow),
            lastTotalSlots: curTotalSlots,
            wasActive: true,
        }, getSafeLocalStorage());
        if (isOpen && !destroyed) {
            void syncRealtimeClockTick({ allowOfflineBanner: false }).catch(() => {});
        }
    }

    function syncDynamicRoamerChatter(view, { force = false } = {}) {
        const preview = view?.preview;
        if (!preview?.camp || preview.camp.established === false) return;
        if (chatterDirector && typeof chatterDirector.getActivePool === 'function') {
            roaming.setChatterPool(chatterDirector.getActivePool(preview));
            if (typeof chatterDirector.maybeRefresh === 'function') {
                void chatterDirector.maybeRefresh({ state: preview, config: view?.config || null, force }).catch(() => {});
            }
        } else {
            roaming.setChatterPool(buildContextualFallbackChatterPool(preview));
        }
    }

    function stopRtHeartbeat() {
        if (rtHeartbeatTimer != null) {
            clearInterval(rtHeartbeatTimer);
            rtHeartbeatTimer = null;
        }
    }

    async function syncRealtimeClockTick({ allowOfflineBanner = false } = {}) {
        if (destroyed || !isOpen || rtSyncBusy || !lastView?.ok || !lastView.preview) return;
        const preview = lastView.preview;
        if (!getCampUnlockStatus(preview).unlocked) return;
        const scopeKey = resolveRtScopeKey(lastView);
        const nowUtc = clockSync.nowUtcMs();
        const dayMs = clockSync.getDayMs();
        const saved = loadRealtimeAnchor(scopeKey, getSafeLocalStorage());
        const curTotalSlots = Number(preview.clock?.totalSlots) || 0;
        // 若用户刚手动跳时段，或切换/重置到了不同时段的新存档，立即刷新锚点避免跨存档误算离线补跑
        const anchorDesynced = Boolean(saved && saved.lastTotalSlots !== curTotalSlots);
        const anchorUtcMs = (!saved || anchorDesynced) ? nowUtc : saved.anchorUtcMs;
        const carriedSubSlotMs = (!saved || anchorDesynced) ? 0 : saved.carriedSubSlotMs;

        const adv = computeSyncedRealtimeAdvance({
            state: preview,
            anchorUtcMs,
            nowUtcMs: nowUtc,
            dayMs,
            carriedSubSlotMs,
        });
        const prevRtAdvance = latestRtAdvance;
        latestRtAdvance = adv;

        if (!adv.active) {
            const preservedSubMs = (saved && saved.lastTotalSlots === curTotalSlots)
                ? Math.max(
                    Number(saved.carriedSubSlotMs) || 0,
                    Number(adv.nextSubSlotMs) || 0,
                    Math.round((Number(prevRtAdvance?.subSlotRatio) || 0) * (dayMs / 4)),
                )
                : 0;
            saveRealtimeAnchor(scopeKey, {
                anchorUtcMs: nowUtc,
                carriedSubSlotMs: preservedSubMs,
                lastTotalSlots: curTotalSlots,
                wasActive: false,
            }, getSafeLocalStorage());
            const rtEl = root?.querySelector('[data-live-rt-pill="1"]');
            if (rtEl) {
                rtEl.setAttribute('data-running', '0');
                rtEl.style.display = 'none';
                rtEl.textContent = '';
            }
            const chronoEl = root?.querySelector('[data-live-clock-chronometer="1"]');
            if (chronoEl) chronoEl.setAttribute('data-running', '0');
            return;
        }

        if (adv.completedQueueJobs.length > 0 || adv.advanceSlots > 0) {
            rtSyncBusy = true;
            try {
                const runningBefore = Array.isArray(preview.camp?.workQueue) ? preview.camp.workQueue : [];
                const completedMeta = adv.completedQueueJobs.map((id) => runningBefore.find((j) => j && j.id === id)).filter(Boolean);
                const nextTotalSlots = curTotalSlots + adv.advanceSlots;
                // 先落盘新锚点与段内保留分钟数，确保后续 refresh() 渲染 24h 时计时严格停在最新分钟（绝不闪烁倒跳）
                saveRealtimeAnchor(scopeKey, {
                    anchorUtcMs: nowUtc,
                    carriedSubSlotMs: adv.nextSubSlotMs,
                    lastTotalSlots: nextTotalSlots,
                    wasActive: !adv.stoppedBy,
                }, getSafeLocalStorage());
                latestRtAdvance = { ...adv, active: !adv.stoppedBy };
                for (const jobId of adv.completedQueueJobs) {
                    await enqueueDraftOp({ v: 1, op: 'camp-work-complete', jobId }, '');
                }
                let remSlots = adv.advanceSlots;
                while (remSlots > 0) {
                    const step = Math.min(4, remSlots);
                    await enqueueDraftOp({ v: 1, op: 'clock', advance: step, reason: '现实时间同步推进' }, '');
                    remSlots -= step;
                }
                // 为刚自然完工的设施操作 / 布防 / 侦查给出清晰结果回执（含属性过判定时弹出带插图回执弹窗）
                if (!allowOfflineBanner && completedMeta.length > 0) {
                    const lastJob = completedMeta[completedMeta.length - 1];
                    const useOut = lastView?.preview?.camp?.lastBuildingUseOutcome;
                    if (lastJob.kind === 'building-use' && useOut && useOut.actionId === lastJob.actionId) {
                        if (useOut.check && (useOut.clueFound || !useOut.check.passed)) {
                            resolvedEventOutcome = buildSkillCheckOutcomeModal({
                                title: `${useOut.buildingName || '营地设施'} · ${useOut.label || lastJob.label}`,
                                subtitle: `${useOut.check.statLabel}判定 · 设施操作`,
                                outcomeBadge: useOut.check.outcomeBadge,
                                passed: useOut.check.passed,
                                message: useOut.message,
                                clueText: useOut.clueFound ? useOut.message : '',
                                artQuery: `${useOut.buildingName || ''} ${useOut.label || ''}`,
                            });
                            renderCurrentView();
                        } else {
                            showToast(useOut.check ? `【${useOut.check.outcomeBadge}】${useOut.message}` : (useOut.message || `${lastJob.label}已完成`), 'info');
                        }
                    } else {
                        showToast(`已完成：${lastJob.label}`, 'info');
                    }
                }
                if (allowOfflineBanner && adv.effectiveElapsedMs >= 45000) {
                    const stopText = adv.stoppedBy === 'threat-due' && lastView?.preview?.threat?.active?.status === 'arrived'
                        ? '威胁已抵近防线'
                        : (adv.stoppedBy === 'all-complete' ? '全部工程已完工' : '其余工程仍在推进');
                    offlineCatchupBanner = `离开 ${formatDurationMmSs(adv.effectiveElapsedMs)}：推进 ${adv.advanceSlots} 时段，完工 ${adv.completedQueueJobs.length} 项 · ${stopText}`;
                    renderCurrentView();
                }
            } finally {
                rtSyncBusy = false;
            }
            return;
        }

        // 未跨整段且无完工项：局部实时刷新 24 小时机械时计、进度条与倒计时（零重排、不打断输入！）
        const liveClock24 = computeGameClock24h(preview.clock, adv.subSlotRatio);
        const chronoEl = root?.querySelector('[data-live-clock-chronometer="1"]');
        if (chronoEl) {
            chronoEl.setAttribute('data-running', '1');
            chronoEl.setAttribute('data-phase', liveClock24.phaseKey);
        }
        const hhmmEl = root?.querySelector('[data-live-clock-hhmm="1"]');
        if (hhmmEl) hhmmEl.textContent = liveClock24.hhmm;
        const phaseEl = root?.querySelector('[data-live-clock-phase="1"]');
        if (phaseEl) phaseEl.textContent = liveClock24.phaseLabel;
        const dialEl = root?.querySelector('[data-live-clock-dial="1"]');
        if (dialEl) dialEl.style.setProperty('--igs-dial-deg', `${liveClock24.dialDeg}deg`);
        const rtEl = root?.querySelector('[data-live-rt-pill="1"]');
        if (rtEl) {
            rtEl.setAttribute('data-running', '1');
            rtEl.style.display = '';
            rtEl.textContent = `现实推进中 · 作业 ${adv.runningCount}`;
            rtEl.title = '存在进行中的工程/作业时，现实时间会同步推动游戏时钟与每日补给消耗；全部完工后自动停表';
        }
        const cdEl = root?.querySelector('[data-live-threat-countdown="1"]');
        const thHud = cdEl && getThreatHudView(preview, { dayMs, subSlotRatio: adv.subSlotRatio });
        if (cdEl && thHud) {
            cdEl.textContent = thHud.arrived ? '已抵达' : `${thHud.timing.gameText} · 剩余：${thHud.timing.realText}`;
        }
        if (!adv.tasks?.length) return;
        const tasks = new Map(adv.tasks.map(t => [t.id, t]));
        for (const bar of root.querySelectorAll('[data-live-job-bar]')) {
            const task = tasks.get(bar.dataset.liveJobBar);
            if (task) bar.style.width = `${task.liveProgressPct}%`;
        }
        for (const txt of root.querySelectorAll('[data-live-job-rem]')) {
            const task = tasks.get(txt.dataset.liveJobRem);
            if (task) txt.textContent = `${txt.dataset.liveJobPrefix || ''}${task.liveProgressPct}% · 剩余：${task.liveRemainingText}`;
        }
    }

    function startRtHeartbeat() {
        stopRtHeartbeat();
        rtHeartbeatCount = 0;
        void clockSync.sync().then(() => syncRealtimeClockTick({ allowOfflineBanner: true })).catch(() => {});
        rtHeartbeatTimer = setInterval(() => {
            if (!isOpen || destroyed) return;
            rtHeartbeatCount += 1;
            noticeNearbyLot();
            void syncRealtimeClockTick({ allowOfflineBanner: false }).catch(() => {});
            // 每隔约 90 秒在后台检查是否需要让 AI 刷新地图小人台词（含防抖节流）
            if (rtHeartbeatCount % 90 === 0 && lastView?.ok) {
                syncDynamicRoamerChatter(lastView);
            }
        }, 1000);
        rtHeartbeatTimer?.unref?.();
    }

    async function materializeThreatPlanIfMissing(view) {
        if (!view?.ok || !view.preview) return;
        const preview = view.preview;
        if (!getCampUnlockStatus(preview).unlocked) return;
        if (preview.threat?.active && preview.threat.active.status !== 'resolved') return;
        const clone = structuredClone(preview);
        const seeded = ensureActiveThreat(clone, { sessionId: view?.scope?.sessionId || 'default' });
        if (seeded) {
            await enqueueDraftOp({
                v: 1,
                op: 'threat-plan',
                threatId: seeded.id,
                archetype: seeded.archetype,
                title: seeded.title,
                omen: seeded.omen,
                targetLabel: seeded.targetLabel,
                targetLots: seeded.targetLots,
                severity: seeded.severity,
                maxIntel: seeded.maxIntel,
                countdownSlots: seeded.countdownSlots,
                counterIds: seeded.counterIds,
                weaknessText: seeded.weaknessText,
                isCombatThreat: seeded.isCombatThreat,
                clueBank: seeded.clueBank,
                aiGenerated: false,
            }, '');
        }
    }

    function renderOilBuildingUseHtml(view, catalog) {
        const preview = view?.preview;
        const camp = preview?.camp;
        const config = view?.config;
        if (!preview || !camp) return '';
        const resDefs = getResourceDefsMap(config);
        const byId = preview?.survivors?.byId || {};
        const lot = resolveDisplayedDrawerLot(camp, activeZoneId, selectedLotId, 'oil');
        if (!lot || !lot.building) {
            return `
              <div class="igs-threat-drawer">
                <div class="igs-threat-card">
                  <div style="font-size:12px;color:#aebbc9;">此区域眼下尚无建成设施。</div>
                </div>
              </div>
            `;
        }
        const dayMs = clockSync.getDayMs();
        const useView = getBuildingUseView(preview, config, lot.id, { dayMs, getAbilityScore });
        if (!useView) return '';
        const leadBusyLock = getProtagonistBusyLock(preview);
        const liveTaskMap = new Map((latestRtAdvance?.tasks || []).map((t) => [t.id, t]));
        const bName = useView.bDef?.name || lot.building.buildingId;
        const outIds = collectActiveExpeditionMemberIds(preview?.expeditions);
        const stationed = useView.stationedIds
            .filter((id) => !outIds.has(id))
            .map((id) => byId[id] || { id, name: id === 'lead' ? '营长' : id, roleTitle: '成员' });

        const stationedHtml = stationed.length
            ? `
              <div class="igs-oil-use-crew">
                ${stationed.map((s) => {
                    const url = portraitUrls.get(s.id) || '';
                    return `
                      <div class="igs-oil-crew-card" data-survivor-id="${escapeHtml(s.id)}">
                        <span class="igs-oil-crew-avatar">
                          ${url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(s.name)}">` : `<em>${escapeHtml((s.name || '?').slice(0, 1))}</em>`}
                        </span>
                        <span class="igs-oil-crew-meta">
                          <strong>${escapeHtml(s.name || s.id)}</strong>
                          <span>${escapeHtml(s.roleTitle || '值守中')}</span>
                        </span>
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="unassign-worker" data-survivor-id="${escapeHtml(s.id)}">撤守</button>
                        ${s.id !== 'lead' ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="interact-survivor"
                          data-survivor-id="${escapeHtml(s.id)}" data-location-label="${escapeHtml(bName)}">攀谈 →</button>` : ''}
                      </div>
                    `;
                }).join('')}
              </div>
            `
            : `<div class="igs-oil-crew-empty">此刻无人值守</div>`;

        const actionCardsHtml = useView.actions.map((act) => {
            const hasCost = Object.keys(act.cost || {}).length > 0;
            const durText = act.timing ? `${act.timing.gameText} · 现实 ${act.timing.realText}` : '1小时 · 现实 00:20';
            const liveTask = act.runningJobId ? liveTaskMap.get(act.runningJobId) : null;
            const livePct = liveTask ? liveTask.liveProgressPct : 4;
            const liveRem = liveTask ? liveTask.liveRemainingText : (act.timing?.realText || '00:20');
            const blockedByEvent = Boolean(leadBusyLock && leadBusyLock.kind !== 'building-use' && !act.running);
            const isDisabled = act.disabled || blockedByEvent;
            const disabledLabel = blockedByEvent ? '主角忙碌中' : (act.disabledReason || '不可用');
            return `
              <div class="igs-threat-card igs-oil-use-card" data-adv="${act.running ? 'advantage' : (act.exhausted ? '' : 'advantage')}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <strong style="font-size:13px;color:#edf2f8;">${escapeHtml(act.label)}</strong>
                  <span style="font-size:10.5px;color:#93a2b5;">${escapeHtml(durText)}</span>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:11.5px;color:#a5b2c4;line-height:1.45;flex:1 1 160px;">${escapeHtml(act.desc)}</span>
                  <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;flex-shrink:0;">
                    ${act.checkPreview ? `<span class="igs-camp-tag" data-tone="${escapeHtml(act.checkPreview.graspTone)}">${escapeHtml(act.checkPreview.badgeText)}</span>` : ''}
                    <span class="igs-camp-tag" data-tone="${isDisabled ? '' : 'accent'}">${escapeHtml(act.effectTag)}</span>
                  </div>
                </div>
                ${act.running && act.runningJobId ? `
                  <div class="igs-work-row" style="margin-top:2px;">
                    <div style="display:flex;justify-content:space-between;font-size:11px;color:#eceae4;">
                      <span>▶ 处理中</span>
                      <span data-live-job-rem="${escapeHtml(act.runningJobId)}">${livePct}% · 剩余：${escapeHtml(liveRem)}</span>
                    </div>
                    <div class="igs-work-bar-track"><div class="igs-work-bar-fill" data-live-job-bar="${escapeHtml(act.runningJobId)}" style="width:${livePct}%"></div></div>
                  </div>
                ` : ''}
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px;">
                  <div class="igs-camp-kv-row">${hasCost ? renderCostPills(act.cost, camp.resources, resDefs) : '<span class="igs-camp-kv-pill">无消耗</span>'}</div>
                  <button
                    type="button"
                    class="igs-camp-btn"
                    data-variant="${isDisabled ? '' : 'primary'}"
                    data-size="sm"
                    data-camp-action="building-use"
                    data-lot-id="${escapeHtml(lot.id)}"
                    data-use-id="${escapeHtml(act.id)}"
                    ${isDisabled ? 'disabled' : ''}
                  >${escapeHtml(isDisabled ? disabledLabel : '执行')}</button>
                </div>
              </div>
            `;
        }).join('');

        // 工坊/拆柴棚现场提供随手制作战备物资入口
        let craftHtml = '';
        if (useView.supportsCraft) {
            const quickRecipes = catalog.craft.slice(0, 3).map(({ recipe: rec, check, hints }) => {
                return `
                  <div class="igs-threat-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="font-size:12.5px;color:#e8edf5;">${escapeHtml(rec.name)}</strong>
                      <div style="display:flex;align-items:center;gap:4px;">
                        <span class="igs-camp-tag">${escapeHtml(rec.shortTag || '战备')}</span>
                      </div>
                    </div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                      <div>${hints}<div class="igs-camp-kv-row">${renderCostPills(check.cost, camp.resources, resDefs)}</div></div>
                      <button type="button" class="igs-camp-btn" data-size="sm" data-variant="${check.ok ? 'primary' : ''}" data-camp-action="camp-craft" data-recipe-id="${escapeHtml(rec.id)}" data-recipe-name="${escapeHtml(rec.name)}" ${check.ok ? '' : 'disabled'}>敲制</button>
                    </div>
                  </div>
                `;
            }).join('');
            craftHtml = `
              <div class="igs-camp-section-head" style="margin-top:8px;">
                <span class="igs-camp-section-title">现场造物</span>
              </div>
              ${quickRecipes}
            `;
        }

        const durVal = Math.round(Number(useView.durability ?? 100));
        const durDestroyed = durVal <= 0;
        const durColor = durVal < 50 ? '#ef7f86' : (durVal < 85 ? '#a6c6f0' : '#8edba8');
        const oilCanTopRepair = Boolean(durVal < 85 && !(lot.project && lot.project.status === 'building'));
        const oilRepRunning = oilCanTopRepair
            && (camp.workQueue || []).some((j) => j && j.status === 'running' && j.kind === 'repair' && j.targetId === lot.id);
        const oilTopRepairBtnHtml = oilCanTopRepair
            ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-lot-top-repair="1" data-direct-repair="1" data-camp-action="start-camp-work" data-work-kind="repair" data-target-id="${escapeHtml(lot.id)}" ${oilRepRunning ? 'disabled' : ''}>${oilRepRunning ? '抢修中…' : '抢修'}</button>`
            : '';
        return `
          <div class="igs-threat-drawer igs-oil-use-drawer">
            <div class="igs-camp-feature-banner">
              ${buildingArtImg(lot.building.buildingId, useView.bDef?.category, 66, 'igs-camp-card-art', useView.level)}
              <div class="igs-camp-feature-info">
                <div style="font-family:var(--igs-serif,serif);font-size:15px;font-weight:700;color:#edf2f8;">${escapeHtml(bName)} · Lv.${useView.level}</div>
                <div class="igs-camp-kv-row" style="margin-top:4px;align-items:center;">
                  <span class="igs-camp-tag" ${durDestroyed ? 'data-tone="bad" data-facility-stalled="1"' : ''} style="color:${durColor};">完好度 ${durVal}%${durDestroyed ? ' · 损毁停工' : ''}</span>
                  ${oilTopRepairBtnHtml}
                  ${lot.project ? `<span class="igs-camp-tag" data-tone="accent">扩建施工中</span>` : ''}
                </div>
              </div>
            </div>
            <div class="igs-camp-section-head" style="margin-top:6px;">
              <span class="igs-camp-section-title">驻守人员 (${stationed.length})</span>
            </div>
            ${stationedHtml}
            <div class="igs-camp-section-head" style="margin-top:8px;">
              <span class="igs-camp-section-title">设施使用</span>
            </div>
            ${actionCardsHtml}
            ${craftHtml}
          </div>
        `;
    }

    function renderZonesDrawerHtml(view) {
        const preview = view?.preview;
        const camp = preview?.camp;
        const config = view?.config;
        if (!preview || !camp) return '';
        const resDefs = getResourceDefsMap(config);
        const unlocked = listUnlockedZones(preview);
        const frontiers = listExpandableFrontiers(preview);

        const unlockedHtml = unlocked.map((z) => {
            const lotsInZone = Object.values(getLotsForZone(camp, z.id));
            const builtCount = lotsInZone.filter((l) => l && l.building).length;
            const isCur = z.id === activeZoneId;
            return `
              <div class="igs-threat-card" data-adv="${isCur ? 'advantage' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:12.5px;color:#e8edf5;">${escapeHtml(z.name)}</strong>
                  <span style="font-size:10.5px;color:#93a2b5;">${builtCount}/${lotsInZone.length} 营位</span>
                </div>
                <div style="font-size:11px;color:#8e9bad;">${escapeHtml(z.description || '')}</div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-variant="${isCur ? 'primary' : ''}" data-camp-action="switch-zone" data-zone-id="${escapeHtml(z.id)}" ${isCur ? 'disabled' : ''}>${isCur ? '当前所在' : '前往'}</button>
                </div>
              </div>
            `;
        }).join('');

        const frontiersHtml = frontiers.length
            ? frontiers.map((f) => {
                const costHtml = renderCostPills(f.cost, camp.resources, resDefs);
                return `
                  <div class="igs-threat-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <strong style="font-size:12.5px;color:#dce8f6;">${escapeHtml(f.arrow)} ${escapeHtml(f.name)}</strong>
                      <span class="igs-camp-tag">自「${escapeHtml(f.parentZoneName)}」</span>
                    </div>
                    <div style="font-size:11px;color:#8e9bad;">${escapeHtml(f.description || '')}</div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                      <div class="igs-camp-kv-row">${costHtml}</div>
                      <button
                        type="button"
                        class="igs-camp-btn"
                        data-variant="primary"
                        data-size="sm"
                        data-camp-action="zone-expand"
                        data-zone-id="${escapeHtml(f.zoneId)}"
                        data-parent-zone="${escapeHtml(f.parentZoneId)}"
                        data-edge="${escapeHtml(f.edge)}"
                        data-biome="${escapeHtml(f.biome)}"
                        data-name="${escapeHtml(f.name)}"
                        data-short-name="${escapeHtml(f.shortName)}"
                      >拓疆打通</button>
                    </div>
                  </div>
                `;
            }).join('')
            : '<div class="igs-threat-card"><span style="font-size:11.5px;color:#8e9bad;">周边均已贯通。</span></div>';

        return `
          <div class="igs-threat-drawer">
            <div class="igs-camp-section-head" style="margin-top:2px;">
              <span class="igs-camp-section-title">已连通分区 (${unlocked.length})</span>
            </div>
            ${unlockedHtml}
            <div class="igs-camp-section-head" style="margin-top:8px;">
              <span class="igs-camp-section-title">向外拓疆</span>
            </div>
            ${frontiersHtml}
          </div>
        `;
    }

    function renderGovernance(state, member) {
        if (member.status !== 'member' || member.id === 'lead') return '';
        const detained = isDetained(state.camp, member.id);
        const disabled = interactionLocked(state, member);
        const id = escapeHtml(member.id);
        const actions = [detained ? 'release' : 'detain', 'expel', 'execute'];
        return `<section class="igs-governance" aria-label="营地治营" data-governance-id="${id}">
            <details name="camp-member-actions"><summary>${chatIcon('flag')}治营${chatIcon('down', 12)}</summary>
                <div class="igs-member-menu">
                ${actions.map(key => `<button type="button" data-camp-action="camp-intrigue-action" data-intrigue-action="${key}" data-target-id="${id}" ${disabled ? 'disabled' : ''}>${INTRIGUE_LABELS[key]}</button>`).join('')}
                </div>
            </details>
        </section>`;
    }

    function renderCampSecurity(state) {
        const { camp } = state;
        const { deputyId, clues = [], recentDisobey = [] } = camp.intrigue || {};
        const byId = state.survivors?.byId || {};
        const leadAway = isProtagonistAway(state);
        const memberLink = id => byId[id]?.status === 'member' && id !== 'lead'
            ? `<button type="button" data-camp-action="inspect-member" data-survivor-id="${escapeHtml(id)}">${escapeHtml(byId[id].name || id)}</button>` : '';
        const cases = listCampCaseViews(state);
        const deputy = leadAway && deputyId ? memberLink(deputyId) : '';
        // 投影只包含已经发现的节点，保留规则层给出的顺序。
        const caseRows = cases.map(({ id, surfaceSummary, keyNodes, status }) => `
            <article class="igs-security-case">
                <strong>${escapeHtml(publicDialogue(surfaceSummary))}</strong>
                ${keyNodes.map(node => `<div>${escapeHtml(publicDialogue(node.revealText))}</div>`).join('')}
                ${status === 'ready' ? `<div class="igs-case-actions">${CASE_RESOLUTIONS.map(key =>
                    `<button type="button" data-camp-action="camp-case-resolve" data-case-id="${escapeHtml(id)}" data-resolution="${key}" ${leadAway || getProtagonistBusyLock(state) ? 'disabled' : ''}>${CASE_LABELS[key]}</button>`).join('')}</div>` : ''}
            </article>`).join('');
        const clueRows = clues.map(({ id, severity, summary, suspectIds = [] }) => {
            const label = severity === 'proof' ? '确证' : severity === 'strong' ? '疑点' : '异动';
            return `<div class="igs-security-clue">
                <span class="igs-security-mark">${label}</span>
                <div>${escapeHtml(publicDialogue(summary))}<div class="igs-security-names">${suspectIds.map(memberLink).join('')}</div></div>
                ${severity === 'proof' ? '' : `<button type="button" data-camp-action="camp-intrigue-action" data-intrigue-action="audit" data-clue-id="${escapeHtml(id)}" ${leadAway || getProtagonistBusyLock(state) ? 'disabled' : ''}>暗查</button>`}
            </div>`;
        }).join('');
        const refusals = recentDisobey.slice(-2).reverse().map(({ day, reason }) =>
            `<div class="igs-security-fact">第${Number(day)}天 · ${escapeHtml(publicDialogue(reason))}</div>`).join('');
        return `<section class="igs-security" aria-label="营地治安">
            <h3>营地治安</h3>
            <div class="igs-security-meta"><span>秩序 ${readCampOrder(camp)}</span>${deputy ? `<span>代理：${deputy}</span>` : ''}<span>营长${leadAway ? '离营' : '在营'}</span></div>
            ${caseRows}
            ${clueRows ? `<h4>营地异动</h4>${clueRows}` : ''}
            ${refusals ? `<h4>近期抗命</h4>${refusals}` : ''}
        </section>`;
    }

    function renderQuestsDrawerHtml(view) {
        const preview = view?.preview;
        if (!preview) return '';
        const activeList = listActiveQuests(preview);
        const completedList = Array.isArray(preview.quests?.completed) ? [...preview.quests.completed].reverse().slice(0, 5) : [];
        const unlockedZones = listUnlockedZones(preview);
        const zoneNameOf = (zId) => unlockedZones.find((z) => z.id === zId)?.name || `${preview?.camp?.name || '据点'}内院`;
        const activeExps = Object.values(preview?.expeditions?.byId || {}).filter((e) => e && e.status === 'active');
        const activeHtml = activeList.length
            ? activeList.map((q) => {
                const isRescue = q.status === 'expedition_unlocked';
                const runningQuestExp = isRescue
                    ? activeExps.find((e) => e.destId === q.expeditionDest?.id || (q.id && e.questId === q.id))
                    : null;
                const cluesHtml = (q.cluesLog || []).map((c) => `
                  <div class="igs-quest-clue-row">
                    <strong>◈ ${escapeHtml(c.markerLabel)}</strong>
                    <span>${escapeHtml(c.text)}</span>
                  </div>
                `).join('');
                return `
                  <div class="igs-threat-card" data-adv="${isRescue ? 'disadvantage' : ''}">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <strong style="font-size:13px;color:#edf2f8;">${escapeHtml(q.title)}</strong>
                      <span class="igs-camp-tag" data-tone="${q.remainDays <= 1 ? 'bad' : 'accent'}">剩 ${q.remainDays} 天</span>
                    </div>
                    <div style="font-size:11.5px;color:#b2bfd0;line-height:1.5;">${escapeHtml(q.summary)}</div>
                    ${cluesHtml ? `<div class="igs-quest-clues-box">${cluesHtml}</div>` : ''}
                    ${isRescue ? `
                      <div class="igs-quest-next-box" data-urgent="1">
                        <span>已锁定外部目标：<strong>${escapeHtml(q.expeditionDest?.name || '外部搜寻点')}</strong></span>
                        ${runningQuestExp
                            ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="command-expedition" data-exp-id="${escapeHtml(runningQuestExp.expId)}">进入探险现场 →</button>`
                            : `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="switch-tab" data-tab="expedition">带队出征 →</button>`}
                      </div>
                    ` : `
                      <div class="igs-quest-next-box">
                        <span>${escapeHtml(q.nextStep?.hint || `前往「${zoneNameOf(q.targetZoneId)}」查探`)}</span>
                        ${q.targetZoneId && q.targetZoneId !== activeZoneId
                            ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="switch-zone" data-zone-id="${escapeHtml(q.targetZoneId)}">去${escapeHtml(unlockedZones.find((z) => z.id === q.targetZoneId)?.shortName || '该区')}</button>`
                            : ''}
                      </div>
                    `}
                  </div>
                `;
            }).join('')
            : '';

        const historyHtml = completedList.length
            ? `
              <div class="igs-camp-section-head" style="margin-top:8px;">
                <span class="igs-camp-section-title">已结案件</span>
              </div>
              ${completedList.map((h) => `
                <div class="igs-threat-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <strong style="font-size:12px;color:#ccd6e4;">${escapeHtml(h.title)}</strong>
                    <span class="igs-camp-tag" data-tone="${h.status === 'resolved_good' ? 'good' : 'bad'}">${h.status === 'resolved_good' ? '圆满' : '受挫'}</span>
                  </div>
                  <div style="font-size:11px;color:#8e9bad;">${escapeHtml(h.resolutionNote || '')}</div>
                </div>
              `).join('')}
            `
            : '';

        return `<div class="igs-threat-drawer">${activeDrawer === 'quests' ? renderCampSecurity(preview) : ''}${activeHtml}${historyHtml}</div>`;
    }

    function renderHomesteadDrawerHtml(view) {
        const preview = view?.preview;
        const camp = preview?.camp;
        const config = view?.config;
        if (!preview || !camp) return '';
        const resDefs = getResourceDefsMap(config);
        const hs = listHomesteadForZone(preview, activeZoneId);
        const sel = selectedHomesteadItem;

        const formatMiniCost = (costObj = {}) => {
            const shortRes = { food: '粮', water: '水', wood: '木', scrap: '铁', medicine: '药', meds: '药', fuel: '燃', power: '电' };
            const bits = Object.entries(costObj || {})
                .filter(([, n]) => Number(n) > 0)
                .map(([k, n]) => `${shortRes[k] || resolveCampResourceLabel(k, resDefs)}${n}`);
            return bits.length ? ` (${bits.join('')})` : '';
        };
        const bedsHtml = hs.beds.map((bed) => {
            const def = bed.cropId ? getCropDef(bed.cropId) : null;
            const pct = def ? Math.min(100, Math.round(((Number(bed.progressSlots) || 0) / Math.max(1, def.growSlots)) * 100)) : 0;
            const ripe = Boolean(def && pct >= 100);
            const isSel = sel && sel.kind === 'bed' && sel.id === bed.id;
            return `
              <div class="igs-threat-card" data-adv="${isSel || ripe ? 'advantage' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:12.5px;color:#e8edf5;">${escapeHtml(bed.label)} · ${escapeHtml(def ? def.name : '空畦')}</strong>
                  <span style="font-size:10.5px;color:${ripe ? '#8edba8' : '#93a2b5'};">${def ? (ripe ? '已成熟' : `${pct}% · 湿 ${bed.moisture}%`) : '待播种'}</span>
                </div>
                ${def ? `
                  <div class="igs-work-bar-track"><div class="igs-work-bar-fill" style="width:${pct}%"></div></div>
                  <div style="font-size:11px;color:#95a4b8;">长势 ${bed.health}%${bed.fertilized ? ' · 已施粪肥' : ''}${bed.tarpCovered ? ' · 防酸棚已盖' : ' · 露天易受酸雨'}</div>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    ${ripe ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="homestead-act" data-hs-action="harvest-crop" data-target-id="${escapeHtml(bed.id)}">收获</button>` : ''}
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="water" data-target-id="${escapeHtml(bed.id)}">浇水 (水1)</button>
                    ${!bed.fertilized ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="fertilize" data-target-id="${escapeHtml(bed.id)}" ${hs.manureStock > 0 ? '' : 'disabled'}>施粪肥 (${hs.manureStock})</button>` : ''}
                    ${!bed.tarpCovered ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="tarp" data-target-id="${escapeHtml(bed.id)}">盖防酸棚 (木2铁1)</button>` : ''}
                  </div>
                ` : `
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    ${CROP_CATALOG.map((c) => `
                      <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="plant" data-target-id="${escapeHtml(bed.id)}" data-item-id="${escapeHtml(c.id)}" title="${escapeHtml(c.shortTag)}">种·${escapeHtml(c.name)}${escapeHtml(formatMiniCost(c.seedCost))}</button>
                    `).join('')}
                  </div>
                `}
              </div>
            `;
        }).join('');

        const pensHtml = hs.pens.map((pen) => {
            const def = pen.speciesId ? getLivestockDef(pen.speciesId) : null;
            const hasStock = Boolean(def && (Number(pen.count) || 0) > 0);
            const isSel = sel && sel.kind === 'pen' && sel.id === pen.id;
            const cleanEnough = (Number(pen.hygiene) || 0) >= 92;
            return `
              <div class="igs-threat-card" data-adv="${isSel || pen.readyHarvest ? 'advantage' : (pen.sick ? 'disadvantage' : '')}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:12.5px;color:#e8edf5;">${escapeHtml(pen.label)}${hasStock ? ` · ${escapeHtml(def.name)} ×${pen.count}` : ' · 空栏'}</strong>
                  <span style="font-size:10.5px;color:${pen.sick ? '#ef7f86' : '#93a2b5'};">${hasStock ? (pen.sick ? '疫病告警' : `洁净 ${pen.hygiene}%`) : '待引种'}</span>
                </div>
                ${hasStock ? `
                  <div style="font-size:11px;color:#95a4b8;">${pen.fed ? '已投喂' : '缺料待喂'}${pen.guarded ? ' · 防狼刺栅已固' : ' · 未固防狼栅'}</div>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    ${pen.readyHarvest ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="homestead-act" data-hs-action="harvest-pen" data-target-id="${escapeHtml(pen.id)}">收畜产</button>` : ''}
                    ${!pen.fed ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="feed-pen" data-target-id="${escapeHtml(pen.id)}">投喂 (粮${def.dailyFeed})</button>` : ''}
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="clean-pen" data-target-id="${escapeHtml(pen.id)}" ${cleanEnough ? 'disabled title="畜棚尚算洁净，无需重复清扫"' : ''}>${cleanEnough ? '已洁净' : '清粪集肥'}</button>
                    ${!pen.guarded ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="guard-pen" data-target-id="${escapeHtml(pen.id)}">加固刺栅 (木3铁2)</button>` : ''}
                    ${pen.count < def.maxCount ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="stock-pen" data-target-id="${escapeHtml(pen.id)}" data-item-id="${escapeHtml(def.id)}">再添一只${escapeHtml(formatMiniCost(def.buyCost))}</button>` : ''}
                  </div>
                ` : `
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    ${LIVESTOCK_CATALOG.map((l) => `
                      <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="homestead-act" data-hs-action="stock-pen" data-target-id="${escapeHtml(pen.id)}" data-item-id="${escapeHtml(l.id)}" title="${escapeHtml(l.shortTag)}">养·${escapeHtml(l.name)}${escapeHtml(formatMiniCost(l.buyCost))}</button>
                    `).join('')}
                  </div>
                `}
              </div>
            `;
        }).join('');

        return `
          <div class="igs-threat-drawer">
            <div class="igs-camp-section-head" style="margin-top:2px;">
              <span class="igs-camp-section-title">废土菜畦</span>
              <span class="igs-camp-tag">粪肥库存 ${hs.manureStock}</span>
            </div>
            ${bedsHtml}
            ${pensHtml ? `<div class="igs-camp-section-head" style="margin-top:8px;">
              <span class="igs-camp-section-title">废土畜棚</span>
            </div>
            ${pensHtml}` : ''}
          </div>
        `;
    }

    function renderStoryArchiveModalHtml(view) {
        if (!storyArchiveOpen) return '';
        const viewTurns = Array.isArray(view?.snapshot?.turns) ? view.snapshot.turns : [];
        const cachedTurns = Array.isArray(logicalSource?.getCached?.()?.turns) ? logicalSource.getCached().turns : [];
        const turns = cachedTurns.length > viewTurns.length ? cachedTurns : viewTurns;
        const items = turns.slice().reverse().map((t, revIdx) => {
            const ordinal = Number.isInteger(t?.ordinal) ? t.ordinal : (turns.length - revIdx);
            const rawBody = String(t?.body || '');
            const rawInput = String(t?.input || '');
            const visibleBody = stripThinkBlocksForReader(rawBody);
            const sceneMatches = [...visibleBody.matchAll(/\[igs-scene:([^|\]]+)(?:\|([^|\]]+))?(?:\|([^\]]+))?\]/gi)];
            const validSceneM = sceneMatches.find((m) => {
                const candidate = String(m[1] || '').trim();
                return candidate && !/^(?:场景名|地点|地点名|scene)$/i.test(candidate);
            }) || null;
            const customCampName = String(view?.preview?.camp?.name || '').trim();
            const rawSceneTitle = validSceneM ? String(validSceneM[1] || '').trim() : '';
            const sceneTitle = (customCampName && /^(?:旧砖[窑窖](?:避难所|营地|高地)?|灰烬避难所)$/.test(rawSceneTitle))
                ? customCampName
                : rawSceneTitle.replace(/旧砖窖/g, '旧砖窑');
            const rawTimeLabel = validSceneM ? String(validSceneM[2] || '').trim() : '';
            const timeLabel = /^(?:时间|时段|time)$/i.test(rawTimeLabel) ? '' : rawTimeLabel;
            const dayM = /第\s*(\d+)\s*天/.exec(`${rawInput} ${visibleBody}`);
            const dayTag = dayM ? `第 ${dayM[1]} 天` : '';
            const parsedBlock = (!t?.brief && rawInput.includes('<surv-turn')) ? parseTurnBlock(rawInput) : null;
            const entryForClassify = {
                brief: String(t?.brief || parsedBlock?.brief || ''),
                playerText: String(t?.playerText || parsedBlock?.playerText || ''),
                input: rawInput,
            };
            const bodyNoThink = rawBody.replace(/<(?:think|thinking)\b[^>]*>[\s\S]*?<\/(?:think|thinking)\s*>/gi, '');
            let kindTag = '主线剧情';
            if (ordinal === 1) kindTag = '序幕启程';
            else if (isLedExpeditionStoryEntry(entryForClassify)) kindTag = '带队探险';
            else if (/\[surv:(?:event-resolve|event-choices)\|/i.test(bodyNoThink) || /营地事件|特殊事件|沉浸式/.test(rawInput)) kindTag = '营地事件';
            else if (/羁绊|畅聊|谈谈|互动/.test(rawInput)) kindTag = '同伴互动';
            const cleanBody = visibleBody
                .replace(/\[igs-scene:[^\]]*\]/gi, '')
                .replace(/\[igs-fx:[^\]]*\]/gi, '')
                .replace(/\[igs-char:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '$1：「$2」')
                .replace(/\[igs-thought:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '（$1）$2')
                .replace(/\[igs-[^\]]+\]/gi, '')
                .replace(/\[surv:[^\]]+\]/gi, '')
                .replace(/<[^>]+>/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            const excerpt = cleanBody.slice(0, 120) || '点击阅览本幕正文';
            const title = sceneTitle
                ? `第 ${ordinal} 幕 · ${sceneTitle}`
                : `第 ${ordinal} 幕 · ${kindTag}`;
            return `
              <button
                type="button"
                class="igs-story-chapter-item"
                data-camp-action="open-story-turn"
                data-turn-ordinal="${ordinal}"
              >
                <div class="igs-story-chapter-top">
                  <span class="igs-story-chapter-title">${escapeHtml(title)}</span>
                  <span class="igs-story-chapter-meta">
                    <span class="igs-camp-tag" data-tone="${kindTag === '带队探险' ? 'accent' : (ordinal === turns.length ? 'good' : '')}">${escapeHtml(kindTag)}</span>
                    ${dayTag || timeLabel ? `<span>${escapeHtml([dayTag, timeLabel].filter(Boolean).join(' · '))}</span>` : ''}
                    <span>阅览 →</span>
                  </span>
                </div>
                <div class="igs-story-chapter-excerpt">${escapeHtml(excerpt)}</div>
              </button>
            `;
        }).join('');

        const archiveDay = Math.max(1, Number(view?.preview?.clock?.day) || 1);
        const archiveCampName = view?.preview?.camp?.name || '废土据点';
        return `
          <div class="igs-camp-interact-backdrop igs-story-archive-backdrop" data-camp-story-archive-modal="1">
            <div class="igs-story-archive-modal igs-report-frosted" role="dialog" aria-label="过往剧情目录">
              ${renderReportFileCodeHtml({ day: archiveDay, campName: archiveCampName, prefix: 'ARCHIVE' })}
              <div class="igs-story-archive-head">
                <div class="igs-camp-section-title">
                  <span>过往剧情目录</span>
                  <span class="igs-camp-tag" data-tone="accent">共 ${turns.length} 幕</span>
                </div>
                ${turns.length ? '<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="open-reader">继续最新剧情 →</button>' : ''}
              </div>
              <div class="igs-story-archive-list">
                ${items || '<div class="igs-camp-reason" style="padding:20px;text-align:center;">尚无已记录的过往剧情章节</div>'}
              </div>
              <div class="igs-story-archive-foot">
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-story-archive">返回营地</button>
              </div>
            </div>
          </div>
        `;
    }

    function renderClueNoticeModalHtml(view) {
        if (!activeClueNotice) return '';
        const n = activeClueNotice;
        const clueDay = Number(view?.preview?.clock?.day) || 1;
        const clueCampName = view?.preview?.camp?.name || '废土据点';
        return `
          <div class="igs-camp-interact-backdrop igs-camp-modal-backdrop" data-camp-clue-modal="1">
            <div class="igs-camp-modal-card igs-clue-modal-card igs-report-frosted">
              ${renderReportFileCodeHtml({ day: clueDay, campName: clueCampName, prefix: 'INTEL' })}
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">◈ ${escapeHtml(n.markerLabel)}</span>
                <span class="igs-camp-tag" data-tone="accent">${escapeHtml(n.title)}</span>
              </div>
              <div class="igs-clue-modal-body">${escapeHtml(n.discoveryText)}</div>
              ${n.unlockedExpedition ? `
                <div class="igs-clue-modal-unlock">⚡ 已锁定外部目标：<strong>${escapeHtml(n.unlockedExpedition.name)}</strong></div>
              ` : (n.nextHint ? `<div class="igs-clue-modal-hint">${escapeHtml(n.nextHint)}</div>` : '')}
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:12px;">
                <div>
                  ${n.unlockedExpedition
                      ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="clue-go-expedition">立刻整队出征 →</button>`
                      : ''}
                </div>
                ${renderReportStampButtonHtml({
                    action: 'dismiss-clue-notice',
                    tone: 'indigo',
                    mainLabel: '情报 · 入卷',
                })}
              </div>
            </div>
          </div>
        `;
    }

    function renderRegionDiscoveryModalHtml(view) {
        if (!activeRegionDiscoveryModal || !activeRegionDiscoveryModal.region) return '';
        const { region, source } = activeRegionDiscoveryModal;
        const ringNum = Number(region.ring) || 1;
        const ringCfg = RING_BUDGET_CONFIG[ringNum] || RING_BUDGET_CONFIG[1];
        const bgSpec = resolveDestinationBgSpec(region);
        const traitDefs = getRegionTraitDefs(region.traitIds || []);
        const landmarks = Array.isArray(region.landmarks) ? region.landmarks.filter(Boolean) : [];
        const dangerMap = { low: '低危', medium: '中危', high: '高危', extreme: '极危' };
        const discDay = Number(region.discoveredDay ?? view?.preview?.clock?.day) || 1;
        const discCamp = view?.preview?.camp?.name || '废土据点';
        const srcLabel = source === 'ai' ? 'AI 信号破译' : '废土测绘锁定';
        return `
          <div class="igs-camp-interact-backdrop" data-camp-region-discovery-modal="1" data-region-id="${escapeHtml(region.id)}">
            <div class="igs-camp-outcome-modal igs-report-frosted" data-tone="accent" data-outcome-kind="region-discovery">
              ${renderReportFileCodeHtml({ day: discDay, campName: discCamp, prefix: `RECON-R${ringNum}` })}
              <div class="igs-camp-outcome-hero">
                <img class="igs-camp-outcome-hero-img" ${bgImgSrcAttrs(bgSpec.url)} alt="${escapeHtml(region.name)}" style="object-position:${escapeHtml(bgSpec.focalPos || '50% 54%')};" decoding="async" draggable="false" />
                <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                <div class="igs-camp-outcome-hero-bar">
                  <span class="igs-camp-tag" data-tone="accent">🗺️ 新区域勘探简报 · ${escapeHtml(ringCfg.label)} (Ring ${ringNum})</span>
                  <span class="igs-camp-tag" data-tone="good">${escapeHtml(srcLabel)}</span>
                </div>
                <div class="igs-camp-outcome-hero-title">
                  <h3>${escapeHtml(region.name)}</h3>
                  <div class="igs-camp-outcome-hero-sub">${escapeHtml(dangerMap[region.danger] || region.danger || '中危')} · 行程 ${Number(region.travelSlots) || 1} 时段${region.factionPresence ? ` · ${escapeHtml(region.factionPresence)}` : ''}</div>
                </div>
              </div>
              <div class="igs-camp-outcome-body">
                <div class="igs-camp-outcome-text">${escapeHtml(region.description || '已锁定一处全新的未探索废土扇区。')}</div>
                ${region.rumor ? `<div class="igs-camp-outcome-notes"><div>• 拾荒传闻：${escapeHtml(region.rumor)}</div>${landmarks.length ? `<div>• 关键地标：${escapeHtml(landmarks.join(' / '))}</div>` : ''}</div>` : (landmarks.length ? `<div class="igs-camp-outcome-notes"><div>• 关键地标：${escapeHtml(landmarks.join(' / '))}</div></div>` : '')}
                ${traitDefs.length ? `
                  <div class="igs-camp-outcome-chips">
                    <span class="igs-camp-tag" data-tone="good">✨ 首探富矿 ×1.4</span>
                    ${traitDefs.map((t) => `<span class="igs-exp-trait-chip" data-tone="${t.id === 'ambush_chokepoint' || t.id === 'acid_haze' ? 'danger' : (t.id === 'tech_relics' ? 'rare' : 'good')}" title="${escapeHtml(t.effectSummary || t.description || '')}">${escapeHtml(t.shortLabel || t.name)} · ${escapeHtml(t.effectSummary || '')}</span>`).join('')}
                  </div>
                ` : '<div class="igs-camp-outcome-chips"><span class="igs-camp-tag" data-tone="good">✨ 首探富矿 ×1.4</span></div>'}
                <div class="igs-camp-outcome-foot" style="gap:8px;align-items:center;">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="region-discovery-go-expedition">查看探索列表 →</button>
                  ${renderReportStampButtonHtml({
                      action: 'dismiss-region-discovery',
                      tone: 'indigo',
                      mainLabel: '情报 · 入卷',
                  })}
                </div>
              </div>
            </div>
          </div>
        `;
    }

    function renderThreatForecastBoxHtml(threatForecast, { attrName = 'data-threat-auto-forecast' } = {}) {
        if (!threatForecast?.ok) return '';
        if (threatForecast.isUnknown) {
            return `
              <div class="igs-threat-forecast-box" ${attrName}="1" data-forecast-tier="unknown" data-tone="bad">
                <div class="igs-threat-forecast-head">
                  <strong>硬扛防线预警</strong>
                  <span class="igs-camp-tag" data-tone="bad">当前防御 ${formatStockInteger(threatForecast.defense)} · 已布防 ${escapeHtml(threatForecast.prepRatioText)}</span>
                </div>
                <div class="igs-threat-forecast-text">${escapeHtml(threatForecast.warningText)}</div>
              </div>
            `;
        }
        return `
          <div class="igs-threat-forecast-box" ${attrName}="1" data-forecast-tier="${escapeHtml(threatForecast.tier)}" data-tone="${escapeHtml(threatForecast.tone)}">
            <div class="igs-threat-forecast-head">
              <strong>硬扛量化预测 · ${escapeHtml(threatForecast.predictedLabel)}</strong>
              <span class="igs-camp-tag" data-tone="${escapeHtml(threatForecast.tone)}">防御 ${formatStockInteger(threatForecast.defense)} vs 强度 ${formatStockInteger(threatForecast.severity)}</span>
            </div>
            <div class="igs-threat-forecast-meta">
              <span>情报/布防修正 ${threatForecast.prepBonus >= 0 ? `+${threatForecast.prepBonus}` : threatForecast.prepBonus}</span>
              <span>防线加成 +${threatForecast.defenseBonus}</span>
              <span>稳守概率 ${threatForecast.holdChancePct}%</span>
            </div>
            ${threatForecast.riskItems?.length ? `<div class="igs-threat-forecast-text">${escapeHtml(threatForecast.riskItems.join('；'))}</div>` : ''}
          </div>
        `;
    }

    function renderThreatArrivalModalHtml(view, threatHud, triggerInfo) {
        if (!triggerInfo || !threatHud || !view?.preview?.camp) return '';
        const preview = view.preview;
        const camp = preview.camp;
        const activeThreat = triggerInfo.threat || preview.threat?.active;
        if (!activeThreat) return '';
        const readiness = evaluateThreatReadiness(activeThreat, camp, preview);
        const actLbl = threatHud.actionLabels || getThreatActionLabels(threatHud);
        const leadAwayNow = isLeadAway(preview);
        const hasIntel = (Number(threatHud.intelLevel) || 0) > 0;
        const badgeText = triggerInfo.isDay14Major ? '⚡ 大潮压境' : '⚡ 威胁抵近';
        const canDirectCombat = Boolean(actLbl.canDirectCombat || activeThreat.isCombatThreat);
        const primaryCombatAction = actLbl.isUnknown ? 'encounter-threat' : 'fight-threat-combat';
        const primaryCombatLabel = actLbl.isUnknown ? '⚔️ 直面迎战' : '⚔️ 迎战';
        const modalKey = triggerInfo.key || `${resolveRtScopeKey(view)}|${activeThreat.id}|d${triggerInfo.day}`;
        const threatDay = Number(triggerInfo.day || preview.clock?.day) || 1;
        const heroArt = getOutcomeIllustrationSpec({
            kind: 'threat',
            archetype: activeThreat.archetype || '',
            title: `${activeThreat.title || ''} ${threatHud.displayTitle || ''} ${activeThreat.omen || ''}`,
        });
        const heroUrl = activeThreat.imageUrl || heroArt.url;
        const heroPos = activeThreat.imagePosition || heroArt.focalPos || '50% 45%';
        const statusLine = [
            `防线 ${formatStockInteger(camp.defense)}`,
            hasIntel ? `强度 ${formatStockInteger(activeThreat.severity)}` : '',
            `情报 ${threatHud.intelLevel}/${threatHud.maxIntel}`,
            readiness?.label || '',
            leadAwayNow ? '主角外出中' : '',
        ].filter(Boolean).join(' · ');

        return `
          <div class="igs-camp-interact-backdrop" data-camp-threat-arrival-modal="1" data-threat-id="${escapeHtml(activeThreat.id)}" data-day14-major="${triggerInfo.isDay14Major ? '1' : '0'}">
            <div class="igs-camp-outcome-modal igs-report-frosted igs-threat-arrival-modal" data-tone="bad" role="dialog" aria-label="威胁抵近迎战决策">
              ${renderReportFileCodeHtml({ day: threatDay, campName: camp.name || '废土据点', prefix: 'ALERT' })}
              <div class="igs-camp-outcome-hero">
                <img class="igs-camp-outcome-hero-img" ${bgImgSrcAttrs(heroUrl)} alt="${escapeHtml(threatHud.displayTitle)}" style="object-position:${escapeHtml(heroPos)};" decoding="async" draggable="false" />
                <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                <div class="igs-camp-outcome-hero-bar">
                  <span class="igs-camp-tag" data-tone="bad">${escapeHtml(badgeText)}</span>
                </div>
                <div class="igs-camp-outcome-hero-title">
                  <h3>${escapeHtml(threatHud.displayTitle)}</h3>
                  <div class="igs-camp-outcome-hero-sub">${escapeHtml(statusLine)}</div>
                </div>
              </div>
              <div class="igs-camp-outcome-body">
                <div class="igs-camp-outcome-text">${escapeHtml(threatHud.displaySubtitle)}</div>
                <div class="igs-threat-arrival-foot">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="defer-threat-arrival-modal" data-threat-modal-key="${escapeHtml(modalKey)}">暂缓整备</button>
                  <div class="igs-threat-arrival-actions">
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="resolve-threat-check" data-threat-id="${escapeHtml(activeThreat.id)}" data-from-arrival-modal="1" data-threat-modal-key="${escapeHtml(modalKey)}">策略周旋</button>
                    ${(actLbl.isUnknown || canDirectCombat) ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="${primaryCombatAction}" data-from-arrival-modal="1" data-threat-modal-key="${escapeHtml(modalKey)}" ${leadAwayNow ? 'disabled title="主角正在外带队探险，暂无法亲率迎战"' : ''}>${escapeHtml(primaryCombatLabel)}</button>` : ''}
                  </div>
                </div>
              </div>
            </div>
          </div>
        `;
    }

    function buildDeskCommand(preview, hud, dayMs) {
        const { camp, threat, survivors } = preview;
        const jobs = (camp.workQueue || []).filter(j => j.status === 'running');
        const zones = hud.zones.map(z => ({ ...z, pending: jobs
            .filter(j => j.kind === 'prep' && j.zoneKey === z.key).map(j => j.targetId) }));
        const zone = zones.find(z => z.key === commandDesk.zoneKey);
        const data = { zones, selected: zone?.key, card: '', reconBusy: jobs.some(j => j.kind === 'recon'),
            readiness: hud.responseMode === 'unknown' ? '待核实' : evaluateThreatReadiness(threat.active, camp, preview).label };
        if (!zone) return data;

        const full = zone.preps.length + zone.pending.length >= zone.maxPreps;
        const measures = COUNTER_PREP_CATALOG.filter(def => zone.allowedPreps.includes(def.id)).map(def => {
            const ready = hud.deployedPreps.includes(def.id);
            const busy = jobs.some(j => j.kind === 'prep' && j.targetId === def.id);
            const matched = hud.recommendedPreps.some(rec => rec.id === def.id);
            const cost = Object.entries(def.cost).map(([id, count]) => `${resolveCampResourceLabel(id)} ${count}`).join(' · ');
            const duration = def.instant ? '即时' : formatSlotsAndRealTime(def.durationSlots, dayMs).gameText;
            const status = ready ? (def.instant ? '解除' : '就绪') : busy ? '施工中' : full ? '已满' : '部署';
            return `<button type="button" data-camp-action="start-camp-work" data-work-kind="prep" data-target-id="${def.id}" data-zone-key="${zone.key}"
                ${(ready ? !def.instant : full || busy) ? 'disabled' : ''}>
                <span>${escapeHtml(def.name)}${matched ? '<em>克制</em>' : ''}<small>${escapeHtml(cost ? `${cost} · ${duration}` : duration)}</small></span><span>${status}</span>
              </button>`;
        }).join('');
        const away = activeSquadIds(preview);
        const guards = Object.values(survivors.byId).filter(s => s.status === 'member' && s.id !== 'lead'
            && !away.has(s.id) && !isDetained(camp, s.id) && !pendingDepartIds.has(s.id) && !s.dead && !s.away && !s.detained).map(s => {
            const assigned = zone.survivorId === s.id;
            // 按引擎的同一配岗规则投影候选者，不另维护专长判定表。
            const candidate = assigned ? zone : getThreatCommandState(threat.active,
                { defensePlan: { zones: { [zone.key]: { survivorId: s.id } } } }, preview).zones.find(z => z.key === zone.key);
            const other = zones.find(z => z.survivorId === s.id);
            return `<button type="button" data-camp-action="command-guard" data-survivor-id="${assigned ? '' : escapeHtml(s.id)}" aria-pressed="${assigned}">
                <span>${escapeHtml(s.name)}${candidate.matchedSkills.length ? '<em>专长</em>' : ''}</span><span>${assigned ? '撤岗' : other ? `调自${other.label}` : '指派'}</span></button>`;
        }).join('');
        data.card = `<aside class="igs-command-card" aria-label="防区指挥卡" data-command-card="${zone.key}">
            <header><strong>${zone.label}</strong><button type="button" data-camp-action="command-zone" aria-label="收起指挥卡">×</button></header>
            ${measures}<h4>留守同伴</h4>${guards || '<small>暂无可派同伴</small>'}</aside>`;
        return data;
    }

    function renderThreatAndPrepDrawerHtml(view, threatHud) {
        const preview = view?.preview;
        const camp = preview?.camp;
        const config = view?.config;
        if (!preview || !camp) return '';
        const activeThreat = preview.threat?.active || null;
        const readiness = threatHud ? evaluateThreatReadiness(activeThreat, camp, preview) : null;
        const runningJobs = (camp.workQueue || []).filter((j) => j && j.status === 'running');
        const reconRunning = runningJobs.some((j) => j.kind === 'recon');

        const damagedLots = Object.values(camp.lots || {})
            .filter((l) => l && l.building && (Number(l.durability ?? 100) < 98));

        const threatForecast = (threatHud?.arrived && activeThreat)
            ? previewThreatAutoDefense(preview, config, activeThreat)
            : null;
        const forecastHtml = renderThreatForecastBoxHtml(threatForecast, { attrName: 'data-threat-auto-forecast' });
        const raidsAndIncidentsHtml = renderActiveRaidsAndIncidentsHtml(view);

        return `
          <div style="display:flex;flex-direction:column;gap:10px;">
            ${raidsAndIncidentsHtml}
            <div class="igs-threat-card" data-adv="${readiness?.advantageMode || ''}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong style="font-size:13.5px;color:#e8edf5;">${threatHud ? escapeHtml(threatHud.displayTitle) : '防线平静'}</strong>
                ${threatHud ? `<span class="igs-camp-tag" data-tone="${threatHud.arrived ? 'bad' : 'accent'}" title="${escapeHtml(formatThreatIntelCapTitle(threatHud.intelLevel, threatHud.maxIntel))}">线索 ${threatHud.intelLevel}/${threatHud.maxIntel}</span>` : ''}
              </div>
              ${threatHud ? `
                <div style="font-size:11.5px;color:#b8c5d6;line-height:1.45;">${escapeHtml(threatHud.displaySubtitle)}</div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;flex-wrap:wrap;">
                  <span style="color:#eceae4;">${threatHud.arrived ? '已抵近防线' : `${escapeHtml(threatHud.timing.gameText)} · 剩余：${escapeHtml(threatHud.timing.realText)}`}</span>
                  ${readiness ? `<span class="igs-threat-readiness-pill" data-adv="${escapeHtml(readiness.advantageMode)}" aria-label="当前战备态势">态势 · ${escapeHtml(readiness.label)}</span>` : ''}
                </div>
                ${threatHud.cluesFound.length ? `
                  <div style="display:flex;flex-direction:column;gap:4px;padding-top:6px;margin-top:2px;">
                    ${threatHud.cluesFound.map((c) => `<div style="font-size:11px;color:#d6e0ee;">${escapeHtml(c.sourceName)}：${escapeHtml(c.text)}</div>`).join('')}
                  </div>
                ` : ''}
                ${threatHud.eliminatedLabels?.length ? `
                  <div class="igs-camp-kv-row" style="padding-top:2px;">
                    <span class="igs-camp-tag">已排除：${escapeHtml(threatHud.eliminatedLabels.join('、'))}</span>
                  </div>
                ` : ''}
                ${forecastHtml}
                <div class="igs-threat-action-row" style="display:flex;gap:6px;flex-wrap:wrap;padding-top:4px;">
                  ${(() => {
                      const actLbl = threatHud.actionLabels || getThreatActionLabels(threatHud);
                      if (threatHud.arrived) {
                          if (actLbl.isUnknown) {
                              return `
                                <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="encounter-threat">${escapeHtml(actLbl.primaryLabel)}</button>
                                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="resolve-threat-check" data-threat-id="${escapeHtml(threatHud.id)}">${escapeHtml(actLbl.secondaryLabel)}</button>
                              `;
                          }
                          if (actLbl.canDirectCombat) {
                              return `
                                <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="fight-threat-combat">${escapeHtml(actLbl.primaryLabel)}</button>
                                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="resolve-threat-check" data-threat-id="${escapeHtml(threatHud.id)}">${escapeHtml(actLbl.secondaryLabel)}</button>
                              `;
                          }
                          return `
                            <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="resolve-threat-check" data-threat-id="${escapeHtml(threatHud.id)}">${escapeHtml(actLbl.primaryLabel)}</button>
                          `;
                      }
                      const reconExhausted = threatHud.reconRemaining <= 0;
                      const reconLabel = threatHud.intelLevel >= threatHud.maxIntel
                          ? '线索已明'
                          : (reconRunning
                              ? '侦查中…'
                              : (reconExhausted
                                  ? '外围线索已尽'
                                  : `外围侦查 (${threatHud.reconRemaining}/${threatHud.reconCap}) · 粮1水1`));
                      return `
                        <button type="button" class="igs-camp-btn" data-size="sm" data-variant="${reconExhausted ? '' : 'primary'}" data-camp-action="start-camp-work" data-work-kind="recon" data-target-id="${escapeHtml(threatHud.id)}" ${reconRunning || reconExhausted || threatHud.intelLevel >= threatHud.maxIntel ? 'disabled' : ''}>${escapeHtml(reconLabel)}</button>
                      `;
                  })()}
                </div>
              ` : ''}
            </div>

            ${runningJobs.length ? `
              <div style="display:flex;flex-direction:column;gap:6px;">
                <div style="font-size:11.5px;font-weight:700;color:#eceae4;">施工队列</div>
                ${renderWorkRows(runningJobs)}
              </div>
            ` : ''}

            ${damagedLots.length ? `
              <div style="display:flex;flex-direction:column;gap:6px;">
                <div style="font-size:11.5px;font-weight:700;color:#ff9c90;">设施修缮</div>
                ${damagedLots.map((lot) => {
                    const repRunning = runningJobs.some((j) => j.kind === 'repair' && j.targetId === lot.id);
                    const pct = Math.round(lot.durability);
                    return `
                      <div class="igs-work-row" style="flex-direction:row;justify-content:space-between;align-items:center;">
                        <span style="font-size:11.5px;color:${pct <= 0 ? '#ff9c9e' : '#e8edf5'};">${escapeHtml(lot.label || lot.id)} · ${pct}%${pct <= 0 ? '（损毁停工）' : ''}</span>
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="start-camp-work" data-work-kind="repair" data-target-id="${escapeHtml(lot.id)}" ${repRunning ? 'disabled' : ''}>${repRunning ? '抢修中' : '抢修 · 木3铁2'}</button>
                      </div>
                    `;
                }).join('')}
              </div>
            ` : ''}

            ${threatHud && !threatHud.arrived ? `<button type="button" class="igs-camp-btn" data-camp-action="open-desk-threat">${threatHud.modeTitle}</button>` : ''}
          </div>
        `;
    }

    function publicDialogue(text) {
        return revealsPrivateRole(text) || /嫌疑人|实锤|处决|换一句|盘问/.test(text) ? '…' : text;
    }

    const chatIcons = {
        story: 'M5 5Q5 3 7 3H19V21H7A2 2 0 0 1 5 19ZM5 19Q5 17 7 17H19M9 8H15M9 11H13',
        chat: 'M21 11.5C21 16.2 17 19.5 12 19.5Q10 19.5 8 18.7L3.5 20L4.7 16C3.6 14.7 3 13.2 3 11.5A9 8 0 1 1 21 11.5ZM8 11.5H8.2M12 11.5H12.2M16 11.5H16.2',
        flag: 'M5 21V4Q9 2 13 4T20 4V14Q17 16 13 14T5 14',
        down: 'M6 9L12 15L18 9',
    };
    function chatIcon(key, size = 16) {
        return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="${chatIcons[key]}"/></svg>`;
    }

    function renderMemberActions(view, member, locked) {
        const { camp, clock } = view.preview;
        const stock = camp.resources || {};
        const med = resolveCampResourceId(camp, view.config, ['medicine', 'meds'], '药品');
        const food = (stock.food || 0) >= (stock.water || 0) ? 'food' : 'water';
        const cancel = renderCancelTreatment(camp, member.id);
        const wounded = !cancel && (member.wounds?.length || member.injury > 0);
        const tired = member.status === 'member' && Math.min(member.energy ?? 100, member.stamina ?? 100) < 80;
        const action = (kind, label, resource = '') => {
            const used = member.actionLog?.[`${kind}Day`] === (clock?.day || 1);
            const disabled = locked || used || (resource && !(stock[resource] >= 1));
            return `<button type="button" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(member.id)}"
                data-action-kind="${kind}" data-resource-id="${escapeHtml(resource)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
        };
        if (member.id === 'lead' && !wounded && !tired) return cancel ? `<footer class="igs-member-actions">${cancel}</footer>` : '';
        return `<footer class="igs-member-actions">
            ${cancel}
            <details name="camp-member-actions"><summary>${chatIcon('chat')}日常${chatIcon('down', 12)}</summary>
                <div class="igs-member-menu">
                    ${wounded ? action('treat', '包扎', med) : ''}
                    ${tired ? action('rest', '休整') : ''}
                    ${member.id === 'lead' ? '' : `${action('gift', '赠礼', food)}${member.status === 'member' ? action('spar', '特训') : ''}${action('inspire', '鼓舞')}`}
                </div>
            </details>
            ${renderGovernance(view.preview, member)}
        </footer>`;
    }

    function renderInteractModalHtml(view) {
        if (!interactState || !view?.preview) return '';
        const { targetId, greeting, customTopic } = interactState;
        const { preview } = view;
        const member = preview.survivors?.byId?.[targetId];
        if (!member) return '';
        const self = targetId === 'lead';
        const name = escapeHtml(member.name || targetId);
        const thread = self ? null : survivorNpcChat?.getThread?.(targetId);
        const generating = thread?.phase === 'generating' || pendingChats.has(targetId);
        const locked = generating || interactionLocked(preview, member);
        const status = isDetained(preview.camp, targetId) ? '看管中' : activeSquadIds(preview).has(targetId) ? '离营' : '';
        function chatRow({ id, text, role, systemCheck }) {
            const speakerId = role === 'user' ? 'lead' : id || targetId;
            const speaker = preview.survivors.byId[speakerId];
            const label = speaker?.name || (speakerId === 'lead' ? '营长' : '同伴');
            const portrait = portraitUrls.get(speakerId) || speaker?.portraitUrl;
            const nearby = speakerId !== targetId && speakerId !== 'lead';
            const bust = portrait
                ? `<img class="igs-chat-bust" src="${escapeHtml(portrait)}" alt="${escapeHtml(label)}" draggable="false">`
                : `<span class="igs-chat-bust" aria-hidden="true">${escapeHtml(Array.from(label)[0])}</span>`;
            return `${systemCheck ? `<div class="igs-chat-check">${escapeHtml(publicDialogue(systemCheck.label))}</div>` : ''}
                <article class="igs-chat-row" data-self="${role === 'user'}">${bust}
                    <div>${nearby ? `<small data-camp-nearby-tag>${escapeHtml(label)}</small>` : ''}
                        <p class="${role ? 'igs-camp-chat-msg' : 'igs-camp-greet-line'}" data-role="${role === 'user' ? 'user' : 'npc'}">${escapeHtml(publicDialogue(text))}</p>
                    </div>
                </article>`;
        }
        const greetingHtml = greeting.speakerLines.map(chatRow).join('');
        const messages = (thread?.messages || []).map(chatRow).join('');
        return `<div class="igs-camp-interact-backdrop" data-camp-interact-modal="1" data-target-id="${escapeHtml(targetId)}">
            <div class="igs-member-sheet" role="dialog" aria-modal="true" aria-label="${name}">
                <header class="igs-member-head">
                    <div class="igs-member-identity">
                        <h3>${name}</h3>
                        <span>${escapeHtml(member.roleTitle || (self ? '营长' : '幸存者'))}${status ? ` · ${status}` : ''}</span>
                        ${self ? '' : `<span class="igs-member-stats">好感 ${Number(member.dims?.好感 ?? member.favor ?? 0)} · 信任 ${Number(member.dims?.信任 ?? member.trust ?? 50)}</span>`}
                        <button type="button" data-camp-action="interact-close" aria-label="关闭">×</button>
                    </div>
                    <div class="igs-member-traits">${memberPassives(preview, member)}</div>
                </header>
                <div class="igs-camp-chat-log" data-camp-npc-chat="${escapeHtml(targetId)}" role="log">
                    ${greetingHtml}${messages}${generating ? '<span role="status">回应中…</span>' : ''}
                </div>
                <div class="igs-member-input">
                    ${self ? `<button type="button" data-camp-action="sync-and-open-reader" ${locked ? 'disabled' : ''}>巡视据点</button>` : `
                    <input type="text" data-camp-interact-topic value="${escapeHtml(customTopic)}" placeholder="聊点什么…" aria-label="聊点什么" autocomplete="off" ${locked ? 'disabled' : ''}>
                    <button type="button" data-camp-action="send-npc-chat" ${locked || !survivorNpcChat?.send ? 'disabled' : ''}>发送</button>
                    <button type="button" data-camp-action="interact-deep-start" ${locked ? 'disabled' : ''}>${chatIcon('story')}剧情事件</button>`}
                </div>
                ${renderMemberActions(view, member, locked)}
            </div>
        </div>`;
    }

    function renderDailySettleModalHtml(view) {
        if (!activeDailyReportState || !Array.isArray(activeDailyReportState.reports) || !activeDailyReportState.reports.length) return '';
        const reports = activeDailyReportState.reports;
        const idx = Math.max(0, Math.min(reports.length - 1, Number(activeDailyReportState.index) || 0));
        const r = reports[idx];
        if (!r) return '';
        const resNameMap = new Map((view?.config?.resources || []).map((x) => [x.id, x.name || x.id]));
        const bNameMap = new Map((view?.config?.buildings || []).map((x) => [x.id, x.name || x.id]));
        const byId = view?.preview?.survivors?.byId || {};

        const deaths = [
            ...(r.injury?.deaths || []),
            ...((r.raidsAutoSettled || []).flatMap((rd) => rd.deaths || [])),
        ];
        const autoRaids = Array.isArray(r.raidsAutoSettled) ? r.raidsAutoSettled : [];
        const newRaids = Array.isArray(r.raidsTriggered) ? r.raidsTriggered : [];
        const shortages = Array.isArray(r.consume?.shortages) ? r.consume.shortages : [];
        const resDeltas = Object.entries(r.resourceDeltas || {}).filter(([, v]) => Number(v) !== 0);
        const moraleBefore = Number.isFinite(Number(r.moraleBeforeAll)) ? Number(r.moraleBeforeAll) : (Number.isFinite(Number(r.morale?.before)) ? Number(r.morale.before) : 60);
        const moraleAfter = Number.isFinite(Number(r.moraleFinal)) ? Number(r.moraleFinal) : (Number.isFinite(Number(r.morale?.after)) ? Number(r.morale.after) : moraleBefore);
        const moraleNet = Math.round(moraleAfter - moraleBefore);
        const moraleBreakdown = [
            ...(Array.isArray(r.morale?.breakdown) ? r.morale.breakdown : []).map(m => m.key === 'intrigue' ? { ...m, label: '看管争议' } : m),
            ...autoRaids.filter((rd) => Number(rd.moraleDelta) !== 0).map((rd) => ({ label: `袭击「${rd.title}」`, delta: Number(rd.moraleDelta) })),
            ...((r.timeline?.dueNodes || []).filter((n) => Number(n?.effects?.morale)).map((n) => ({ label: n.title, delta: Number(n.effects.morale) }))),
            ...(r.randomEvents?.triggered && Number(r.randomEvents.triggered.morale) !== 0
                ? [{ label: `夜间事件「${r.randomEvents.triggered.title}」`, delta: Number(r.randomEvents.triggered.morale) }]
                : []),
        ];
        const deathReasonText = (d) => describeDeathCause(d?.reason, d?.shortageKind).briefDesc;

        const pinnedAlerts = [];
        if (r.morale?.collapseWarning) {
            pinnedAlerts.push(`
              <div class="igs-daily-pinned" data-kind="collapse-warning" data-daily-collapse-warning="1">
                <div class="igs-daily-pinned-title">! 士气归零 · 濒临瓦解缓冲警报</div>
                <div class="igs-daily-pinned-desc">${escapeHtml(r.morale.collapseWarning)}</div>
              </div>
            `);
        }
        if (deaths.length > 0) {
            pinnedAlerts.push(`
              <div class="igs-daily-pinned" data-kind="death">
                <div class="igs-daily-pinned-title">✕ 成员阵亡（${deaths.length} 人）</div>
                <ul class="igs-daily-list">
                  ${deaths.map((d) => {
                      const name = d?.name || byId[d?.survivorId]?.name || d?.survivorId || '营地成员';
                      return `<li><strong>${escapeHtml(name)}</strong> · ${escapeHtml(deathReasonText(d))}</li>`;
                  }).join('')}
                </ul>
              </div>
            `);
        }
        for (const rd of autoRaids) {
            const lossBits = Object.entries(rd.resourceDeltas || {})
                .filter(([, v]) => Number(v) !== 0)
                .map(([k, v]) => `${resolveCampResourceLabel(k, resNameMap)} ${v > 0 ? `+${formatNumber(v)}` : formatNumber(v)}`);
            if (rd.moraleDelta) lossBits.push(`士气 ${rd.moraleDelta > 0 ? `+${rd.moraleDelta}` : rd.moraleDelta}`);
            pinnedAlerts.push(`
              <div class="igs-daily-pinned" data-kind="raid">
                <div class="igs-daily-pinned-title">! 袭击结算 · 第 ${rd.day} 天「${escapeHtml(rd.title)}」（${escapeHtml(rd.outcomeLabel || '已结算')}）</div>
                <div class="igs-daily-pinned-desc">${escapeHtml(rd.summaryLine || (lossBits.length ? `影响：${lossBits.join('、')}` : '已由据点防线自动迎击'))}</div>
                ${lossBits.length ? `<div class="igs-daily-chips">${lossBits.map((b) => `<span class="igs-camp-tag" data-tone="bad">${escapeHtml(b)}</span>`).join('')}</div>` : ''}
              </div>
            `);
        }
        for (const nr of newRaids) {
            pinnedAlerts.push(`
              <div class="igs-daily-pinned" data-kind="raid">
                <div class="igs-daily-pinned-title">! 敌袭临近 · 第 ${nr.day} 天「${escapeHtml(nr.title)}」（威胁强度 ${nr.effectiveStrength}）</div>
                <div class="igs-daily-pinned-desc">计划内袭击已抵近据点外沿，请尽快前往「布防」抽屉选择亲自迎战或依托防线迎击，逾期跨日将自动结算。</div>
                <div style="margin-top:8px;">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="daily-report-goto-raids">立即前往应对袭击 →</button>
                </div>
              </div>
            `);
        }

        const resChipsHtml = resDeltas.length
            ? resDeltas.map(([k, v]) => {
                const name = resolveCampResourceLabel(k, resNameMap);
                const afterVal = Number(r.resourcesAfter?.[k]) || 0;
                const tone = v < 0 ? 'bad' : 'good';
                return `<span class="igs-camp-tag" data-tone="${tone}">${escapeHtml(name)} ${formatDailyDelta(v)}（余 ${formatStockInteger(afterVal)}）</span>`;
            }).join('')
            : '<span class="igs-daily-muted">各项物资净变动为 0</span>';

        const aggregatedShortages = aggregateShortages(shortages);
        const shortageHtml = aggregatedShortages.length
            ? `<div class="igs-daily-sub-alert" data-daily-shortages="1">物资短缺：${aggregatedShortages.map((s) => `${escapeHtml(resolveCampResourceLabel(s.resource, resNameMap))}（缺口 ${formatNumber(s.deficit)}）`).join('、')}</div>`
            : '';

        // T18：跨日产出骤降归因（低士气工效扣减 / 设施损毁）
        const prodDropNotes = [];
        if ((Number(r.morale?.workPenalty) || 0) > 0) {
            prodDropNotes.push(`低士气工效 -${Math.round(Number(r.morale.workPenalty) * 100)}%`);
        }
        const damagedBDefsMap = getBuildingDefsMap(view?.config || {}, view?.preview?.customRegistry || null);
        const damagedFacilityNames = Object.values(view?.preview?.camp?.lots || {})
            .filter((l) => l?.building && Number.isFinite(Number(l.durability)) && Number(l.durability) < 80)
            .map((l) => {
                const dur = Math.round(Number(l.durability));
                const bn = damagedBDefsMap.get(l.building.buildingId)?.name
                    || bNameMap.get(l.building.buildingId)
                    || l.building.buildingId;
                return dur <= 0 ? `${bn}损毁停工(0%)` : `${bn}受损(${dur}%)`;
            });
        if (damagedFacilityNames.length > 0) {
            prodDropNotes.push(`设施影响：${damagedFacilityNames.slice(0, 3).join('、')}`);
        }
        const prodAttributionHtml = prodDropNotes.length
            ? `<div class="igs-daily-muted" data-daily-prod-attribution="1" style="margin-top:4px;">净产受限归因：${escapeHtml(prodDropNotes.join(' · '))}</div>`
            : '';
        const damagedForQuickRepair = listDamagedCampLots(view?.preview?.camp, 70);
        const quickRepairReportHtml = damagedForQuickRepair.length > 0
            ? `<div style="margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;" data-daily-quick-repair-row="1"><button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-quick-repair-all="1" data-camp-action="quick-repair-damaged">🔧 一键抢修受损设施 (${damagedForQuickRepair.length})</button></div>`
            : '';

        // 读 day-settle 的按人汇总 injury.byMember（final 为结算后 member.injury）；dayReports 每次由重放重新生成，必带该字段。
        const injuryReasonText = { shortage: '断供', burnout: '过劳', heal: '疗伤' };
        const injuryRows = r.injury?.byMember || [];
        const injuryRowIds = new Set(injuryRows.map((row) => row.survivorId));
        const injuryLines = [];
        for (const row of injuryRows) {
            const name = row.name || byId[row.survivorId]?.name || row.survivorId;
            const tier = describeInjuryTier(row.final);
            const partsText = (row.parts || [])
                .map((p) => `${injuryReasonText[p.reason] || '其他'} ${Number(p.added) > 0 ? `+${p.added}` : p.added}%`)
                .join('、');
            injuryLines.push(`<li data-tone="bad" data-injury-member="${escapeHtml(row.survivorId)}"><strong>${escapeHtml(name)}</strong> 伤势 ${escapeHtml(tier.label || '伤势')} ${Number(row.final) || 0}%${row.dead ? ' · 已身亡' : ''}（今日 ${escapeHtml(partsText)}）</li>`);
        }
        for (const h of r.injury?.healed || []) {
            if (injuryRowIds.has(h.survivorId)) continue;
            const name = h.name || byId[h.survivorId]?.name || h.survivorId;
            injuryLines.push(`<li data-tone="good"><strong>${escapeHtml(name)}</strong> 疗伤恢复 -${h.recovered}%（剩余 ${h.remaining}%）${h.curedWound ? ` · 治愈「${escapeHtml(h.curedWound)}」` : ''}</li>`);
        }
        // T26：已身亡成员从透支名单剔除，不对死者提示「体精透支（亟需休整）」
        const deadMemberSet = new Set();
        for (const d of deaths) {
            if (d?.survivorId) deadMemberSet.add(d.survivorId);
            if (d?.name) deadMemberSet.add(d.name);
        }
        for (const row of injuryRows) {
            if (row?.dead) {
                if (row.survivorId) deadMemberSet.add(row.survivorId);
                if (row.name) deadMemberSet.add(row.name);
            }
        }
        for (const surv of Object.values(byId)) {
            if (surv && surv.status === 'dead') {
                if (surv.id) deadMemberSet.add(surv.id);
                if (surv.name) deadMemberSet.add(surv.name);
            }
        }
        const livingOverworkWarnings = (Array.isArray(r.injury?.overworkWarnings) ? r.injury.overworkWarnings : [])
            .filter((w) => w && !deadMemberSet.has(w.survivorId) && !deadMemberSet.has(w.name));
        if (livingOverworkWarnings.length > 0) {
            const owNames = livingOverworkWarnings.map((w) => w.name || byId[w.survivorId]?.name || w.survivorId).join('、');
            injuryLines.push(`<li data-tone="warn" data-daily-overwork-warning="1">⚠ 过劳预警：<strong>${escapeHtml(owNames)}</strong> 首次体精透支归零，今日暂不叠伤；请及时撤岗或深休整，次日持续透支将产生过劳伤</li>`);
        }
        const livingExhaustedNames = (r.injury?.exhaustedNames || []).filter((n) => n && !deadMemberSet.has(n));
        if (livingExhaustedNames.length > 0) {
            injuryLines.push(`<li data-tone="warn" data-daily-exhausted="1">体精透支：${escapeHtml(livingExhaustedNames.join('、'))}（亟需休整）</li>`);
        }

        const eventLines = [];
        for (const c of r.build?.completed || []) {
            if (c?.transitionNote) {
                eventLines.push({ text: c.transitionNote, tone: 'good', attr: 'data-daily-build-transition="1"' });
            } else {
                eventLines.push({ text: `设施竣工：${bNameMap.get(c.buildingId) || c.buildingId} Lv.${c.level}`, tone: '', attr: '' });
            }
        }
        for (const n of r.timeline?.dueNodes || []) {
            eventLines.push({ text: `节点「${n.title}」：${n.brief || ''}`, tone: '', attr: '' });
        }
        if (r.randomEvents?.triggered) {
            eventLines.push({ text: `夜间「${r.randomEvents.triggered.title}」：${r.randomEvents.triggered.brief || ''}`, tone: '', attr: '' });
        }
        for (const ex of r.expiredEvents || []) {
            eventLines.push({
                text: ex.autoHandled
                    ? `同伴自主处置「${ex.title}」（${ex.actorName || '留守成员'} · ${ex.outcomeLabel || '已处理'}）`
                    : `未理会过期「${ex.title}」`,
                tone: '',
                attr: '',
            });
        }

        const daySwitcherHtml = reports.length > 1
            ? `<div class="igs-daily-tabs">${reports.map((item, i) => `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="${i === idx ? 'primary' : ''}" data-camp-action="daily-report-select" data-report-index="${i}">第 ${item.settledDay}→${item.nextDay} 天</button>`).join('')}</div>`
            : '';

        const dailyCampName = view?.preview?.camp?.name || '废土据点';
        return `
          <div class="igs-camp-interact-backdrop igs-daily-backdrop" data-camp-daily-report-modal="1">
            <div class="igs-camp-outcome-modal igs-daily-report-modal igs-report-frosted" role="dialog" aria-label="跨日结算汇总">
              ${renderReportFileCodeHtml({ day: r.nextDay || r.settledDay || 1, campName: dailyCampName, prefix: 'DAWN' })}
              <div class="igs-daily-head">
                <div>
                  <span class="igs-camp-tag" data-tone="accent">跨日汇总 · 第 ${r.settledDay} 天 → 第 ${r.nextDay} 天</span>
                  <h2>黎明结算简报</h2>
                </div>
              </div>
              ${daySwitcherHtml}
              <div class="igs-daily-body">
                ${pinnedAlerts.join('')}
                <section class="igs-daily-sec">
                  <h4>物资增减与短缺</h4>
                  ${shortageHtml}
                  <div class="igs-daily-chips">${resChipsHtml}</div>
                  ${prodAttributionHtml}
                </section>
                <section class="igs-daily-sec">
                  <h4>士气变动（${moraleBefore} → ${moraleAfter}，${moraleNet >= 0 ? `+${moraleNet}` : moraleNet}）</h4>
                  ${(() => {
                      const effectiveMoraleBreakdown = moraleBreakdown.length > 0
                          ? moraleBreakdown
                          : (moraleNet !== 0
                              ? [{ label: moraleNet < 0 ? '士气低谷/基础扣减' : '士气自然回升/其他加成', delta: moraleNet }]
                              : []);
                      return effectiveMoraleBreakdown.length > 0
                          ? `<div class="igs-daily-chips" data-daily-morale-chips="1">${effectiveMoraleBreakdown.map((m) => `<span class="igs-camp-tag" data-tone="${m.delta >= 0 ? 'good' : 'bad'}">${escapeHtml(m.label)} ${m.delta >= 0 ? `+${m.delta}` : m.delta}</span>`).join('')}</div>`
                          : '<span class="igs-daily-muted">士气无额外加减项</span>';
                  })()}
                  ${r.morale?.collapseWarning ? `<div class="igs-daily-sub-alert" data-daily-collapse-warning-note="1">${escapeHtml(r.morale.collapseWarning)}</div>` : ''}
                  ${r.morale?.collapseGraceCleared ? `<div class="igs-daily-muted" style="color:#6fd19c;margin-top:4px;">✓ 士气已拉回至 10 以上，解除濒临瓦解危机</div>` : ''}
                  ${(Number(r.morale?.workPenalty) || 0) > 0 ? `<div class="igs-daily-sub-alert">低士气惩罚：当前工效下降 ${Math.round(r.morale.workPenalty * 100)}%</div>` : ''}
                </section>
                <section class="igs-daily-sec">
                  <h4>伤势与体精变化</h4>
                  ${injuryLines.length ? `<ul class="igs-daily-list">${injuryLines.join('')}</ul>` : '<span class="igs-daily-muted">今日无人伤势恶化</span>'}
                </section>
                ${eventLines.length ? `
                  <section class="igs-daily-sec">
                    <h4>夜间动态与完工</h4>
                    <ul class="igs-daily-list">${eventLines.map((item) => `<li${item.tone ? ` data-tone="${escapeHtml(item.tone)}"` : ''}${item.attr ? ` ${item.attr}` : ''}>${escapeHtml(item.text)}</li>`).join('')}</ul>
                  </section>
                ` : ''}
              </div>
              <div class="igs-daily-foot" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <div>${quickRepairReportHtml}</div>
                ${renderReportStampButtonHtml({
                    action: 'close-daily-report',
                    tone: 'amber',
                    mainLabel: '签收 · 启程',
                })}
              </div>
            </div>
          </div>
        `;
    }

    function renderDeathFarewellModalHtml() {
        if (!activeDeathFarewell || !Array.isArray(activeDeathFarewell.deaths) || !activeDeathFarewell.deaths.length) return '';
        const { day, campName, deaths } = activeDeathFarewell;
        const reasonDesc = (d) => describeDeathCause(d?.reason, d?.shortageKind).farewellDesc;
        return `
          <div class="igs-camp-interact-backdrop igs-death-backdrop" data-camp-death-modal="1">
            <div class="igs-camp-outcome-modal igs-death-modal igs-report-frosted" data-tone="bad" data-stamp-tone="ash" role="dialog" aria-label="同伴阵亡告别">
              ${renderReportFileCodeHtml({ day, campName, prefix: 'OBIT' })}
              <div class="igs-emotion-art-slot" data-art-slot="death-farewell" data-has-art="1">
                <img class="igs-emotion-art-img" ${bgImgSrcAttrs(getEmotionArtUrl('death-farewell'))} alt="寒夜失伴 · 永诀" decoding="async">
                <div class="igs-emotion-art-scrim" aria-hidden="true"></div>
              </div>
              <div class="igs-gameover-head">
                <span class="igs-camp-tag" data-tone="bad">同伴阵亡 · 减员讣告</span>
                <h2>有人没能撑过昨夜</h2>
                <div class="igs-gameover-sub">第 ${day} 天清晨 · ${escapeHtml(campName)}</div>
              </div>
              <div class="igs-gameover-body">
                <ul class="igs-daily-list">
                  ${deaths.map((d) => `<li data-tone="bad"><strong>${escapeHtml(d.name || d.survivorId)}</strong> — ${escapeHtml(reasonDesc(d))}</li>`).join('')}
                </ul>
                <p style="margin-top:10px;">营地士气遭受重创，他们的空位已登记至营地纪要。余下的人必须想办法活下去。</p>
                <div class="igs-camp-outcome-foot" style="margin-top:14px;">
                  ${renderReportStampButtonHtml({
                      action: 'close-death-modal',
                      tone: 'ash',
                      mainLabel: '追悼 · 录档',
                  })}
                </div>
              </div>
            </div>
          </div>
        `;
    }

    function renderGameOverModalHtml(view) {
        const go = view?.preview?.camp?.gameOver;
        if (!go) return '';
        const camp = view.preview.camp || {};
        const day = Number(go.day) || Number(view?.preview?.clock?.day) || 1;
        const builtCount = Object.values(camp.lots || {}).filter((l) => l && l.building).length;
        const deathsCount = Math.max(1, Number(camp.deaths) || 1);
        const goKind = go.reason === 'shortage' ? 'shortage' : 'burnout';
        // 死因复盘只取 dayReports：最后一份报告给出关键扣减；连续断供天数按报告尾部连续出现口粮/净水短缺的份数计
        // （dayReports 由重放从开局逐日推入、从不截断，与 day-settle 的 consecutiveStarvationDays 同口径；没有报告时写「未知」）。
        const reports = Array.isArray(view.preview.dayReports) ? view.preview.dayReports : [];
        const lastReport = reports.find((rp) => Number(rp?.nextDay) === Number(go.day)) || reports[reports.length - 1] || null;
        const isSevereShortage = (rp) => (rp?.consume?.shortages || []).some((s) => s.resource === 'food' || s.resource === 'water');
        let starveStreak = 0;
        for (let i = reports.indexOf(lastReport); i >= 0 && isSevereShortage(reports[i]); i -= 1) starveStreak += 1;
        const causeInfo = describeDeathCause(go.reason, go.shortageKind || null);
        const causeText = causeInfo.gameOverCause;
        const resolvedGoTitle = go.title || causeInfo.gameOverTitle || '营长倒下，据点失守';
        const leadRow = (lastReport?.injury?.byMember || []).find((row) => row?.survivorId === 'lead') || null;
        const reasonText = { shortage: '断供', burnout: '过劳', heal: '疗伤' };
        const lastBits = [];
        if (leadRow) {
            lastBits.push(`${leadRow.name || '营长'}伤势 ${(leadRow.parts || []).map((p) => `${reasonText[p.reason] || '其他'} ${Number(p.added) > 0 ? `+${p.added}` : p.added}%`).join('、')} → ${Number(leadRow.final) || 0}%`);
        }
        for (const [k, v] of Object.entries(lastReport?.resourceDeltas || {})) {
            if (Number(v) < 0) lastBits.push(`${OUTCOME_RES_LABEL[k] || k} ${formatNumber(v)}`);
        }
        const reviewLines = [
            `死因：${causeText}`,
            `连续断供：${lastReport ? `${starveStreak} 天` : '未知'}`,
            `最后一次跨日${lastReport ? `（第 ${lastReport.settledDay} → ${lastReport.nextDay} 天）` : ''}关键扣减：${lastBits.length ? lastBits.join('；') : '未知'}`,
        ];
        const goSummaryText = go.summary || describeGameOverReason(go.reason || go.cause, go.shortageKind || null);
        const goCampName = camp.name || '避难所';
        const goDayStr = String(Math.max(1, Math.round(day))).padStart(2, '0');
        return `
          <div class="igs-camp-interact-backdrop igs-gameover-backdrop" data-camp-gameover-modal="1">
            <div class="igs-camp-outcome-modal igs-report-frosted igs-gameover-modal" data-tone="bad" role="dialog" aria-label="营地陷落">
              <div class="igs-report-file-code" aria-hidden="true">ARCHIVE // FALLEN · DAY-${goDayStr} · ${escapeHtml(goCampName)}</div>
              <div class="igs-camp-outcome-hero igs-gameover-hero" data-art-slot="gameover-scene" data-gameover-kind="${escapeHtml(goKind)}" data-has-art="1">
                <img class="igs-camp-outcome-hero-img igs-emotion-art-img" ${bgImgSrcAttrs(getEmotionArtUrl(goKind === 'shortage' ? 'gameover-shortage' : 'gameover-burnout'))} alt="${escapeHtml(resolvedGoTitle)}" decoding="async" draggable="false" />
                <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                <div class="igs-camp-outcome-hero-bar">
                  <span class="igs-camp-tag" data-tone="bad">据点终结 · GAME OVER</span>
                </div>
                <div class="igs-camp-outcome-hero-title">
                  <h2>${escapeHtml(resolvedGoTitle)}</h2>
                  <div class="igs-camp-outcome-hero-sub">第 ${day} 天 · ${escapeHtml(goCampName)}</div>
                </div>
              </div>
              <div class="igs-camp-outcome-body igs-gameover-body">
                <p data-gameover-summary="1">${escapeHtml(goSummaryText)}</p>
                <ul class="igs-daily-list" data-gameover-review="1">
                  ${reviewLines.map((l) => `<li data-tone="bad">${escapeHtml(l)}</li>`).join('')}
                </ul>
                <div class="igs-camp-outcome-chips">
                  <span class="igs-camp-tag" data-tone="accent">坚持 ${day} 天</span>
                  <span class="igs-camp-tag">建成设施 ${builtCount} 座</span>
                  <span class="igs-camp-tag" data-tone="bad">累计罹难 ${deathsCount} 人</span>
                </div>
                <div class="igs-camp-outcome-foot" style="margin-top:14px;">
                  ${typeof onOpenReader === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-story-archive">翻阅过往剧情</button>' : ''}
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="close">返回酒馆重开</button>
                </div>
              </div>
            </div>
          </div>
        `;
    }

    const BLUEPRINT_KIND_LABELS = Object.freeze({
        custom_building: '建筑',
        custom_mod: '插件',
        custom_recipe: '配方',
        custom_tactical_card: '战术牌',
    });

    const BLUEPRINT_QUICK_PRESETS = Object.freeze([
        { label: '废土铁皮KTV', kind: 'custom_building', text: '把废旧集装箱改装成废土铁皮KTV，靠接电驱动点歌机和破音箱，大幅提升大家每天士气，但动静很大且费电' },
        { label: '土法蛋托隔音层', kind: 'custom_mod', text: '用废弃鸡蛋托和旧棉被铺设土法蛋托隔音层，装在嘈杂设施上大幅消噪隔音' },
        { label: '灰薯私酿酒坊', kind: 'custom_building', text: '用灰薯和净水搭一座小型私酿酒坊，每日酿制劣质烈酒换取营地券并提振士气，但需要原料维持' },
    ]);

    function renderWorkRows(jobs) {
        if (!jobs.length) return '';
        const dayMs = clockSync.getDayMs();
        const liveTaskMap = new Map((latestRtAdvance?.tasks || []).map((t) => [t.id, t]));
        return jobs.map((job) => {
            const live = liveTaskMap.get(job.id);
            const pct = live ? live.liveProgressPct : Math.round(((job.progressSlots || 0) / Math.max(0.05, job.durationSlots || 0.3)) * 100);
            const remTxt = live ? live.liveRemainingText : formatDurationMmSs(((job.durationSlots || 0.3) - (job.progressSlots || 0)) * (dayMs / 4));
            return `
              <div class="igs-work-row">
                <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#e8edf5;">
                  <span>${escapeHtml(job.label)}</span>
                  <span data-live-job-rem="${escapeHtml(job.id)}">${pct}% · 剩余：${escapeHtml(remTxt)}</span>
                </div>
                <div class="igs-work-bar-track"><div class="igs-work-bar-fill" data-live-job-bar="${escapeHtml(job.id)}" style="width:${pct}%"></div></div>
              </div>
            `;
        }).join('');
    }

    function renderIndustryDrawerHtml(view, catalog) {
        const preview = view?.preview;
        const config = view?.config || {};
        const camp = preview?.camp;
        if (!camp) return '<div class="igs-camp-section"><div class="igs-camp-muted-note">营地数据未就绪</div></div>';
        const customRegistry = preview?.customRegistry || null;
        const curDay = Math.max(1, Number(preview?.clock?.day) || 1);
        const resDefs = getResourceDefsMap(config);
        const weather = getWeatherForDay(curDay, config);
        const adjacency = evaluateLotAdjacency(camp, config, customRegistry);
        const grid = evaluatePowerGrid(camp, config, customRegistry, {
            day: curDay,
            weather,
            adjacencyByLot: adjacency.byLot,
        });
        const thermal = evaluateThermalNetwork(camp, curDay, config, customRegistry, {
            weather,
            gridRatio: grid.ratio,
            adjacencyByLot: adjacency.byLot,
        });
        const noise = evaluateCampNoise(camp, config, customRegistry);

        const { bills, production } = catalog;
        const allRecipes = production.filter(row => row.check.canSchedule).map(row => row.recipe);
        const modeLabels = { keep_stock: '维持库存', make_count: '定量制造', continuous: '持续运转' };
        const formatResMap = (obj) => Object.entries(obj || {})
            .filter(([, v]) => Number(v) > 0)
            .map(([k, v]) => `${resDefs.get(k)?.name || OUTCOME_RES_LABEL[k] || k}×${formatNumber(v)}`)
            .join(' + ');

        const billRowsHtml = bills.length
            ? bills.map((b) => {
                const row = catalog.byId.get(b.recipeId);
                const rec = row.recipe;
                const hints = b.lotId ? recipeHints(rec, checkRecipe(rec, catalog.context, 'bill-set', b.lotId),
                    catalog.buildings, resDefs) : row.hints;
                const enabled = b.enabled !== false;
                const modeTxt = modeLabels[b.mode] || b.mode;
                const targetTxt = b.mode === 'continuous'
                    ? '不限'
                    : (b.mode === 'make_count' ? `剩 ${b.remainingCount ?? b.targetAmount ?? 0}` : `目标 ${b.targetAmount ?? 10}`);
                return `
                  <div class="igs-ind-bill-row" data-bill-id="${escapeHtml(b.id)}" data-enabled="${enabled ? '1' : '0'}">
                    <div class="igs-ind-bill-copy">
                      <strong>${escapeHtml(rec?.name || b.recipeId)}${rec?.isCustom ? ' <span class="igs-camp-tag" data-tone="accent">自创</span>' : ''}</strong>
                      <span>${escapeHtml(modeTxt)} · ${escapeHtml(targetTxt)} · ${escapeHtml(formatResMap(rec.inputs))} → ${escapeHtml(formatResMap(rec.outputs))}</span>
                      ${hints}
                    </div>
                    <div class="igs-ind-bill-actions">
                      <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="bill-toggle" data-bill-id="${escapeHtml(b.id)}">${enabled ? '暂停' : '启用'}</button>
                      <button type="button" class="igs-camp-btn" data-size="sm" data-variant="danger" data-camp-action="bill-remove" data-bill-id="${escapeHtml(b.id)}">移除</button>
                    </div>
                  </div>
                `;
            }).join('')
            : '';

        const catalogHtml = production.map(({ recipe, check, hints }) => `
          <div class="igs-camp-craft-row" data-production-recipe="${escapeHtml(recipe.id)}">
            <div class="igs-camp-craft-info">
              <div class="igs-camp-craft-head"><strong>${escapeHtml(recipe.name)}</strong>
                <span class="igs-camp-tag" data-tone="${check.ok ? 'good' : 'warn'}">${check.ok ? '可生产' : check.canSchedule ? '可挂单' : '未开放'}</span>
              </div>
              ${hints}
              <div class="igs-camp-craft-tag">${escapeHtml(formatResMap(check.cost))} → ${escapeHtml(formatResMap(recipe.outputs))}</div>
            </div>
          </div>`).join('');
        const recipeOptionsHtml = allRecipes.map((r) => `
          <option value="${escapeHtml(r.id)}"${r.id === billDraftRecipeId ? ' selected' : ''}>${escapeHtml(`${r.name}（${formatResMap(r.inputs)} → ${formatResMap(r.outputs)}）`)}</option>
        `).join('');

        const ZONE_FALLBACK_NAMES = {
            kiln_yard: '旧砖窑内院',
            wasteland_gate: '荒原路口',
            farm_slope: '东侧农牧坡',
            outer_wall: '南侧外墙带',
            west_scrapyard: '西侧废车场',
            river_bank: '东侧河谷岸',
            substation_ruin: '南侧变电站遗迹',
        };
        const thermalZoneRows = Object.values(thermal.byZone || {}).map((z) => {
            const covPct = Math.round((Number(z.coverageRatio) || 0) * 100);
            const tone = z.frostbiteRisk >= 0.35 ? 'bad' : (covPct >= 80 ? 'good' : 'warn');
            const zoneLabel = preview?.zones?.byId?.[z.zoneId]?.name
                || getZoneById(preview, z.zoneId)?.name
                || ZONE_FALLBACK_NAMES[z.zoneId]
                || z.zoneId;
            return `<span class="igs-camp-tag" data-tone="${tone}" data-thermal-zone="${escapeHtml(z.zoneId)}">${escapeHtml(zoneLabel)} · ${covPct}% · ${Math.round(z.effectiveTemp)}°C</span>`;
        }).join('');

        const noiseTopHtml = (noise.topSources || []).length
            ? noise.topSources.map((s) => `<span class="igs-camp-tag" data-tone="${s.noise >= 8 ? 'bad' : 'warn'}">${escapeHtml(s.name)} +${s.noise}</span>`).join('')
            : '';

        return `
          <div class="igs-ind-drawer" data-camp-industry-drawer="1">
            <div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">生产工单</span>
                ${bills.length ? `<span class="igs-camp-tag" data-tone="accent">${bills.length} 条</span>` : ''}
              </div>
              ${billRowsHtml ? `<div class="igs-ind-bill-list">${billRowsHtml}</div>` : ''}
              <div class="igs-ind-bill-form">
                <select class="igs-camp-select" data-bill-recipe-select="1">${recipeOptionsHtml}</select>
                <div class="igs-ind-bill-form-row">
                  <select class="igs-camp-select" data-bill-mode-select="1">
                    <option value="keep_stock"${billDraftMode === 'keep_stock' ? ' selected' : ''}>维持库存</option>
                    <option value="make_count"${billDraftMode === 'make_count' ? ' selected' : ''}>定量制造</option>
                    <option value="continuous"${billDraftMode === 'continuous' ? ' selected' : ''}>持续运转</option>
                  </select>
                  <input type="number" min="1" max="999" class="igs-ind-target-input" data-bill-target-input="1" value="${escapeHtml(billDraftTarget)}" title="目标库存/制造次数" />
                  <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="bill-add" ${allRecipes.length ? '' : 'disabled'}>添加</button>
                </div>
              </div>
              <details data-production-catalog="1" style="margin-top:10px">
                <summary class="igs-camp-craft-head" style="cursor:pointer">配方目录 · ${production.length} 项　▾</summary>
                <div class="igs-camp-craft-list">${catalogHtml}</div>
              </details>
            </div>

            <div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">电网</span>
                <span class="igs-camp-tag" data-tone="${grid.overloaded ? 'bad' : 'good'}">${grid.overloaded ? '过载降效' : '供电稳定'}</span>
              </div>
              <div class="igs-camp-kv-row">
                <span class="igs-camp-tag">总发电 ${formatNumber(grid.capacityKw)}kW</span>
                <span class="igs-camp-tag">总负载 ${formatNumber(grid.loadKw)}kW</span>
                <span class="igs-camp-tag" data-tone="${grid.netKw >= 0 ? 'good' : 'bad'}">净余 ${grid.netKw >= 0 ? '+' : ''}${formatNumber(grid.netKw)}kW</span>
                <span class="igs-camp-tag">蓄电池 ${formatNumber(grid.batteryStored)}/${formatNumber(grid.batteryCap)}kWh</span>
              </div>
              ${grid.fuelRequired > 0 ? `<div class="igs-camp-muted-note">日耗燃料 ${formatNumber(grid.fuelRequired)}</div>` : ''}
            </div>

            <div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">气候与热网</span>
                <span class="igs-camp-tag" data-tone="${thermal.frostbiteRisk >= 0.35 ? 'bad' : 'good'}">${escapeHtml(weather.name)} · ${Math.round(weather.ambientTemp)}°C</span>
              </div>
              <div class="igs-camp-kv-row">
                <span class="igs-camp-tag">全营供暖覆盖 ${Math.round((Number(thermal.overallCoverage) || 0) * 100)}%</span>
                ${thermal.heatingFuelNeeded > 0 ? `<span class="igs-camp-tag">采暖日耗燃料 ${formatNumber(thermal.heatingFuelNeeded)}</span>` : ''}
              </div>
              <div class="igs-camp-kv-row">${thermalZoneRows}</div>
            </div>

            <div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">噪音</span>
                <span class="igs-camp-tag" data-tone="${noise.noiseLevel >= 35 ? 'bad' : (noise.noiseLevel >= 15 ? 'warn' : 'good')}">${noise.noiseLevel} · ${escapeHtml(noise.label)}</span>
              </div>
              <div class="igs-camp-kv-row">
                <span class="igs-camp-tag">袭击压力增益 +${noise.raidPressureBonus}</span>
                ${noise.threatCountdownAccel ? '<span class="igs-camp-tag" data-tone="bad">高噪加速威胁倒计时</span>' : ''}
              </div>
              ${noiseTopHtml ? `<div class="igs-camp-kv-row">${noiseTopHtml}</div>` : ''}
            </div>
          </div>
        `;
    }

    function visibleCustomBlueprints(preview, unlocked) {
        return listCustomBlueprints(preview).filter(bp => unlocked.has(bp.id));
    }

    function renderBlueprintsDrawerHtml(view, registered, offers, blueprintIds) {
        const preview = view?.preview;
        if (!preview) return '<div class="igs-camp-section"><div class="igs-camp-muted-note">蓝图未就绪</div></div>';
        const slotLimit = getBlueprintSlotLimit(preview);
        const personalLib = loadPersonalBlueprintLibrary(getSafeLocalStorage());

        const kindPillsHtml = VALID_BLUEPRINT_KINDS.map((k) => `
          <button type="button" class="igs-bp-kind-pill" data-camp-action="bp-select-kind" data-bp-kind="${escapeHtml(k)}" data-active="${blueprintProposalKind === k ? '1' : '0'}">${escapeHtml(BLUEPRINT_KIND_LABELS[k] || k)}</button>
        `).join('');

        const presetBtnsHtml = BLUEPRINT_QUICK_PRESETS.map((p) => `
          <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="bp-apply-preset" data-bp-kind="${escapeHtml(p.kind)}" data-bp-text="${escapeHtml(p.text)}">${escapeHtml(p.label)}</button>
        `).join('');

        let draftCardHtml = '';
        if (blueprintDraftState?.error) {
            draftCardHtml = `<div class="igs-camp-section"><div class="igs-camp-reason">${escapeHtml(blueprintDraftState.error)}</div></div>`;
        } else if (blueprintDraftState?.blueprint) {
            draftCardHtml = `
              <div class="igs-bp-approval-wrap" data-bp-approval-wrap="1">
                ${renderBlueprintArchiveCardHtml(blueprintDraftState.blueprint, {
                    showApprovalActions: true,
                    balanceReport: blueprintDraftState.balanceReport || null,
                })}
              </div>
            `;
        }

        const registeredHtml = registered.length
            ? registered.map((bp) => `
              <div class="igs-bp-list-row" data-registered-bp="${escapeHtml(bp.id)}">
                <div class="igs-bp-list-copy">
                  <strong>${escapeHtml(bp.name || bp.id)} <span class="igs-camp-tag" data-tone="accent">${escapeHtml(BLUEPRINT_KIND_LABELS[bp.kind] || bp.kind || '自创')}</span></strong>
                  <span>${escapeHtml(bp.description || (Array.isArray(bp.atomDescriptions) ? bp.atomDescriptions.slice(0, 2).join('；') : ''))}</span>
                </div>
                <div class="igs-bp-list-actions">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="bp-save-personal" data-blueprint-id="${escapeHtml(bp.id)}">存图鉴</button>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-variant="danger" data-camp-action="bp-remove-registered" data-blueprint-id="${escapeHtml(bp.id)}">移除</button>
                </div>
              </div>
            `).join('')
            : '';

        const personalHtml = personalLib.length
            ? personalLib.map((bp) => {
                const alreadyInRun = Boolean(preview.customRegistry?.byId?.[bp.id]);
                return `
                  <div class="igs-bp-list-row" data-personal-bp="${escapeHtml(bp.id)}">
                    <div class="igs-bp-list-copy">
                      <strong>${escapeHtml(bp.name || bp.id)} <span class="igs-camp-tag">${escapeHtml(BLUEPRINT_KIND_LABELS[bp.kind] || '自创')}</span></strong>
                      <span>${escapeHtml(bp.description || '')}</span>
                    </div>
                    <div class="igs-bp-list-actions">
                      <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="bp-import-personal" data-blueprint-id="${escapeHtml(bp.id)}" ${alreadyInRun ? 'disabled' : ''}>${alreadyInRun ? '已入库' : '导入本局'}</button>
                      <button type="button" class="igs-camp-btn" data-size="sm" data-variant="danger" data-camp-action="bp-delete-personal" data-blueprint-id="${escapeHtml(bp.id)}">删</button>
                    </div>
                  </div>
                `;
            }).join('')
            : '';

        return `
          <div class="igs-bp-drawer" data-camp-blueprints-drawer="1">
            ${offers.map(event => `<div class="igs-camp-section"><strong>${escapeHtml(event.title)}</strong>${renderStoryBlueprint(event, preview, blueprintIds)}</div>`).join('')}
            <div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">蓝图拟定</span>
                <span class="igs-camp-tag" data-tone="accent">${registered.length}/${slotLimit}</span>
              </div>
              <div class="igs-bp-kind-row">${kindPillsHtml}</div>
              <textarea class="igs-bp-textarea" data-bp-proposal-input="1" rows="3" placeholder="描述想改装的设施、配方或装备…">${escapeHtml(blueprintProposalText)}</textarea>
              <div class="igs-bp-presets-row">${presetBtnsHtml}</div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="bp-request-draft" ${blueprintDraftState?.loading ? 'disabled' : ''}>${blueprintDraftState?.loading ? '起草中…' : '起草'}</button>
              </div>
            </div>

            ${draftCardHtml}

            ${registeredHtml ? `<div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">已批蓝图</span>
                <span class="igs-camp-tag">${registered.length} 项</span>
              </div>
              <div class="igs-bp-list">${registeredHtml}</div>
            </div>` : ''}

            ${personalHtml ? `<div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">个人图鉴</span>
                <span class="igs-camp-tag">${personalLib.length} 项</span>
              </div>
              <div class="igs-bp-list">${personalHtml}</div>
            </div>` : ''}
          </div>
        `;
    }

    function indexTechUnlocks(catalog) {
        const byTech = new Map();
        const add = (techId, type, name) => {
            if (!techId) return;
            if (!byTech.has(techId)) byTech.set(techId, { buildings: [], recipes: [] });
            byTech.get(techId)[type].push(name);
        };
        for (const def of catalog.buildings.values()) {
            add(def.requiredTechId, 'buildings', def.name);
            for (const level of def.levels || []) {
                if (level?.requires?.techId) add(level.requires.techId, 'buildings', `${def.name} Lv.${level.level}`);
            }
            for (const [key, branch] of Object.entries(def.branches || {})) {
                if (branch?.requires?.techId) add(branch.requires.techId, 'buildings', `${def.name} Lv.3${key}`);
            }
        }
        for (const recipes of [catalog.recipes, ARMORY_FORGE_RECIPES]) {
            for (const recipe of recipes) add(recipe.requiredTechId, 'recipes', recipe.name);
        }
        return byTech;
    }

    function describeTechBenefits(id, unlocks, resDefs) {
        const { researchSpeedBonus, buildCostDiscount, yieldBonus } = summarizeTechEffects([id]);
        const lines = [];
        if (unlocks?.buildings.length) lines.push(`建筑：${unlocks.buildings.join('、')}`);
        if (unlocks?.recipes.length) lines.push(`配方：${unlocks.recipes.join('、')}`);
        if (researchSpeedBonus) lines.push(`研究速度 +${Math.round(researchSpeedBonus * 100)}%`);
        if (buildCostDiscount) lines.push(`新建材料成本 −${Math.round(buildCostDiscount * 100)}%（逐项向上取整）`);
        for (const [resId, bonus] of Object.entries(yieldBonus)) {
            lines.push(`${resolveCampResourceLabel(resId, resDefs)}日产量 +${Math.round(bonus * 100)}%`);
        }
        return lines.map(line => `<div>${escapeHtml(line)}</div>`).join('');
    }

    function renderTechDrawerHtml(view, catalog) {
        const preview = view?.preview;
        if (!preview) return '<div class="igs-camp-section"><div class="igs-camp-muted-note">科技树未就绪</div></div>';
        const tech = preview.tech || { unlockedIds: [], activeTechId: null, progressById: {}, zeitgeist: null, relicInventory: [] };
        const unlockedSet = new Set(Array.isArray(tech.unlockedIds) ? tech.unlockedIds : []);
        const activeTechId = tech.activeTechId || null;
        const curEra = catalog.era;
        const zeitMod = getZeitgeistModifiers(preview);
        const visibleTechs = listVisibleBackboneTechs(tech);
        const trackNodes = visibleTechs.filter((n) => n.track === activeTechTrack);
        const activeNode = visibleTechs.find(node => node.id === activeTechId);
        const { blueprintIds } = catalog.context;
        const blueprints = [...catalog.buildings.values(), ...catalog.recipes, ...ARMORY_FORGE_RECIPES]
            .filter(r => r.requiredBlueprintId && blueprintIds.has(r.requiredBlueprintId));
        const relics = (tech.relicInventory || []).filter((relic) => {
            const id = typeof relic === 'string' ? relic : relic?.id;
            return id && !relic?.lockedByResearch && !relic?.pendingParent && !relic?.blueprintId && !blueprintIds.has(id);
        });

        const activeBarHtml = activeNode
            ? (() => {
                const node = activeNode;
                const cost = Math.max(1, Number(node?.cost) || 30);
                const prog = Math.min(cost, Math.round(Number(tech.progressById?.[activeTechId]) || 0));
                const pct = Math.min(100, Math.round((prog / cost) * 100));
                return `
                  <div class="igs-tech-active-box" data-active-tech="${escapeHtml(activeTechId)}">
                    <div class="igs-camp-section-head">
                      <strong>研发中：${escapeHtml(node?.name || activeTechId)}</strong>
                      <span class="igs-camp-tag" data-tone="accent">${prog}/${cost} (${pct}%)</span>
                    </div>
                    <div class="igs-needs-bar"><span class="igs-needs-fill" data-tone="accent" style="width:${pct}%"></span></div>
                  </div>
                `;
            })()
            : '';

        const eraNames = ['', '残火', '工业', '联防', '奇迹'];
        const unlocks = indexTechUnlocks(catalog);
        const resDefs = getResourceDefsMap(view.config);
        const nodeCardsHtml = trackNodes.map((node) => {
            const done = unlockedSet.has(node.id);
            const researching = activeTechId === node.id;
            const check = canStartTech(tech, node.id);
            const progress = tech.progressById?.[node.id];
            return `
              <div class="igs-tech-node-card" data-tech-id="${escapeHtml(node.id)}" data-state="${done ? 'done' : (researching ? 'active' : 'ready')}">
                <div class="igs-tech-node-main">
                  <div class="igs-camp-craft-head">
                    <strong>${eraNames[node.era]} · ${escapeHtml(node.name)}</strong>
                    <span class="igs-camp-tag" data-tone="${done ? 'good' : (researching ? 'accent' : '')}">${done ? '已掌握' : `${researching ? '研发中 ' : ''}${progress ? `${progress}/` : ''}${node.cost} 点`}</span>
                  </div>
                  <div class="igs-camp-craft-tag">${escapeHtml(node.description || '')}</div>
                  <div class="igs-camp-order-desc" data-tech-benefits="${escapeHtml(node.id)}">
                    <strong>本节点解锁</strong>
                    ${describeTechBenefits(node.id, unlocks.get(node.id), resDefs)}
                  </div>

                </div>
                <button
                  type="button"
                  class="igs-camp-btn"
                  data-size="sm"
                  data-variant="${check.ok ? 'primary' : ''}"
                  data-camp-action="tech-start"
                  data-tech-id="${escapeHtml(node.id)}"
                  data-tech-name="${escapeHtml(node.name)}"
                  ${check.ok ? '' : 'disabled'}
                >${done ? '已掌握' : (researching ? '研发中' : '立项')}</button>
              </div>
            `;
        }).join('');

        const zeitgeistCardsHtml = Object.values(ZEITGEIST_ROUTES).map((route) => {
            const picked = tech.zeitgeist === route.id;
            if (curEra < (route.minEra || 2) || (tech.zeitgeist && !picked)) return '';
            const canPick = !picked;
            return `
              <div class="igs-zeitgeist-card" data-zeitgeist-id="${escapeHtml(route.id)}" data-picked="${picked ? '1' : '0'}">
                <div class="igs-camp-craft-head">
                  <strong>${escapeHtml(route.name)}</strong>
                  <span class="igs-camp-tag" data-tone="${picked ? 'good' : 'accent'}">${picked ? '已确立' : '可选路线'}</span>
                </div>
                <div class="igs-camp-craft-tag">${escapeHtml(route.tagline || '')}</div>
                <button
                  type="button"
                  class="igs-camp-btn"
                  data-size="sm"
                  data-variant="${canPick ? 'primary' : ''}"
                  data-camp-action="zeitgeist-pick"
                  data-route-id="${escapeHtml(route.id)}"
                  data-route-name="${escapeHtml(route.name)}"
                  ${canPick ? '' : 'disabled'}
                >${picked ? '当前思潮' : '确立此思潮'}</button>
              </div>
            `;
        }).join('');

        return `
          <div class="igs-tech-drawer" data-camp-tech-drawer="1">
            <div class="igs-camp-section">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">科技研发</span>
                <span class="igs-camp-tag" data-tone="accent">已掌握 ${unlockedSet.size} 项 · ${eraNames[curEra]}纪元</span>
              </div>
              ${activeBarHtml}
              <div class="igs-bp-kind-row" style="margin-top:6px;">
                ${TECH_TRACKS.map((tr) => `
                  <button type="button" class="igs-bp-kind-pill" data-camp-action="tech-track-switch" data-track="${escapeHtml(tr)}" data-active="${activeTechTrack === tr ? '1' : '0'}">${escapeHtml(TECH_TRACK_LABELS[tr] || tr)}</button>
                `).join('')}
              </div>
              <div class="igs-tech-list">${nodeCardsHtml}</div>
            </div>
            ${blueprints.length ? `<div class="igs-camp-section" data-camp-blueprint-section="1">
              <span class="igs-camp-section-title">已获得图纸</span>
              ${blueprints.map((r) => `<span class="igs-camp-tag" data-blueprint-id="${escapeHtml(r.requiredBlueprintId)}">${escapeHtml(r.name)}</span>`).join('')}
            </div>` : ''}
            ${relics.length ? `<div class="igs-camp-section" data-camp-relic-section="1">
              <span class="igs-camp-section-title">残骸解析</span>
              ${relics.map((relic) => `<div class="igs-camp-section-head">
                <span>${escapeHtml(relic.name || '旧世残骸')}</span>
                <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="relic-reverse" data-relic-id="${escapeHtml(relic.id || relic)}" data-mode="research_boost" ${activeNode ? '' : 'disabled'}>逆向加速</button>
              </div>`).join('')}
            </div>` : ''}
            ${zeitgeistCardsHtml ? `<div class="igs-camp-section" data-camp-zeitgeist-section="1">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">营地思潮路线</span>
                <span class="igs-camp-tag" data-tone="${tech.zeitgeist ? 'good' : 'accent'}">${escapeHtml(zeitMod.routeName || '未确立')}</span>
              </div>
              <div class="igs-zeitgeist-list">${zeitgeistCardsHtml}</div>
            </div>` : ''}
          </div>
        `;
    }

    function renderStrategyDrawerHtml(view) {
        const preview = view?.preview;
        const config = view?.config || {};
        const camp = preview?.camp;
        if (!camp) return '<div class="igs-camp-section"><div class="igs-camp-muted-note">战略模块未就绪</div></div>';
        const resDefs = getResourceDefsMap(config);
        const curDay = Math.max(1, Number(preview?.clock?.day) || 1);
        const formatCostText = (obj) => Object.entries(obj || {})
            .filter(([, v]) => Number(v) > 0)
            .map(([k, v]) => `${resDefs.get(k)?.name || OUTCOME_RES_LABEL[k] || k}×${formatNumber(v)}`)
            .join(' · ');

        const subTabBar = `
          <div class="igs-bp-kind-row igs-strat-subtabs">
            <button type="button" class="igs-bp-kind-pill" data-camp-action="strategy-subtab" data-subtab="outposts" data-active="${activeStrategySubTab === 'outposts' ? '1' : '0'}">载具与前哨</button>
            <button type="button" class="igs-bp-kind-pill" data-camp-action="strategy-subtab" data-subtab="diplomacy" data-active="${activeStrategySubTab === 'diplomacy' ? '1' : '0'}">聚落外交</button>
            <button type="button" class="igs-bp-kind-pill" data-camp-action="strategy-subtab" data-subtab="megaproject" data-active="${activeStrategySubTab === 'megaproject' ? '1' : '0'}">纪元与工程</button>
          </div>
        `;

        let bodyHtml = '';
        if (activeStrategySubTab === 'outposts') {
            const strat = preview.strategic || { vehicle: { repaired: false, condition: 0, mods: [] }, outpostsById: {}, outpostOrder: [] };
            const veh = strat.vehicle || { repaired: false, condition: 0, mods: [] };
            const vehBonus = getVehicleExpeditionBonuses(preview);
            const vehOperational = Boolean(vehBonus.operational);
            const installedMods = Array.isArray(veh.mods) ? veh.mods : [];
            const outpostList = Object.values(strat.outpostsById || {});
            const occupiedNodes = new Set(outpostList.map((o) => o.nodeId));
            const ringCounts = { near: 0, mid: 0, forbidden: 0 };
            for (const n of REGIONAL_MAP_NODES) {
                if (canAccessRegionalNode(preview, n.id).ok) ringCounts[n.ring] = (ringCounts[n.ring] || 0) + 1;
            }
            const buildableNodes = REGIONAL_MAP_NODES.filter((n) => !occupiedNodes.has(n.id) && canAccessRegionalNode(preview, n.id).ok).slice(0, 6);

            bodyHtml = `
              <div class="igs-camp-section" data-strat-vehicle="1">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">废土载具 · ${escapeHtml(veh.name || '废土改装越野车')}</span>
                  <span class="igs-camp-tag" data-tone="${vehOperational ? 'good' : 'warn'}">${vehOperational ? `可出动 · 车况 ${Math.round(Number(veh.condition) || 0)}%` : '待修复'}</span>
                </div>
                <div class="igs-camp-kv-row" style="flex-wrap:wrap;gap:5px;">
                  <span class="igs-camp-tag">负重 ×${formatNumber(vehBonus.cargoMult || 1)}</span>
                  <span class="igs-camp-tag">改装槽 ${installedMods.length}/4</span>
                  ${vehBonus.supportCards?.length ? `<span class="igs-camp-tag">支援牌 ${vehBonus.supportCards.length} 张</span>` : ''}
                  <button type="button" class="igs-camp-btn" data-size="sm" data-variant="${vehOperational ? '' : 'primary'}" data-camp-action="vehicle-repair">${vehOperational ? '检修车况' : '修复载具'}</button>
                </div>
                <div class="igs-tech-list" style="margin-top:6px;">
                  ${Object.values(VEHICLE_MOD_CATALOG).map((mod) => {
                      const hasMod = installedMods.includes(mod.id);
                      const canInstall = vehOperational && !hasMod && installedMods.length < 4;
                      return `
                        <div class="igs-tech-node-card igs-vehicle-mod-card" data-vehicle-mod-id="${escapeHtml(mod.id)}">
                          <div class="igs-vehicle-mod-head">
                            <strong class="igs-vehicle-mod-title">${escapeHtml(mod.name)}</strong>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-variant="${canInstall ? 'primary' : ''}" data-camp-action="vehicle-mod-install" data-mod-id="${escapeHtml(mod.id)}" data-mod-name="${escapeHtml(mod.name)}" ${canInstall ? '' : 'disabled'}>${hasMod ? '已装' : '加装'}</button>
                          </div>
                          <div class="igs-vehicle-mod-meta">
                            <div><span class="igs-camp-tag" data-tone="${hasMod ? 'good' : ''}">${hasMod ? '已加装' : escapeHtml(formatCostText(mod.cost))}</span></div>
                            <div class="igs-camp-craft-tag">${escapeHtml(mod.description || '')}</div>
                          </div>
                        </div>
                      `;
                  }).join('')}
                </div>
              </div>
              <div class="igs-camp-section" data-strat-outposts="1">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">外围前哨</span>
                  <span class="igs-camp-tag" data-tone="accent">${outpostList.length}/${MAX_OUTPOSTS} 座</span>
                </div>
                <div class="igs-camp-kv-row" style="flex-wrap:wrap;gap:5px;margin-bottom:6px;">
                  <span class="igs-camp-tag" data-tone="good">近郊环可达 ${ringCounts.near}/7</span>
                  <span class="igs-camp-tag" data-tone="${ringCounts.mid > 0 ? 'accent' : ''}">中环工业 ${ringCounts.mid}/7</span>
                  <span class="igs-camp-tag" data-tone="${ringCounts.forbidden > 0 ? 'warn' : ''}">禁区环 ${ringCounts.forbidden}/6</span>
                </div>
                ${outpostList.map((op) => {
                    const def = OUTPOST_CATALOG[op.kind] || {};
                    const convoyOn = op.convoyEnabled !== undefined ? Boolean(op.convoyEnabled) : (op.convoy?.enabled !== false);
                    const escortLv = Math.max(0, Number(op.escortLevel ?? op.convoy?.escortLevel) || 0);
                    return `
                      <div class="igs-tech-node-card" data-outpost-id="${escapeHtml(op.id)}">
                        <div class="igs-tech-node-main">
                          <div class="igs-camp-craft-head">
                            <strong>${escapeHtml(op.name || def.name || op.kind)}</strong>
                            <span class="igs-camp-tag" data-tone="good">日产：${escapeHtml(formatCostText(def.dailyOutput))}</span>
                          </div>
                          <div class="igs-camp-muted-note">车队补给：${convoyOn ? '开启' : '暂停'} · 护航 Lv.${escortLv}</div>
                        </div>
                        <div style="display:flex;gap:4px;">
                          <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="outpost-convoy-toggle" data-outpost-id="${escapeHtml(op.id)}" data-enabled="${convoyOn ? '0' : '1'}">${convoyOn ? '停运' : '发车'}</button>
                          <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="outpost-convoy-escort" data-outpost-id="${escapeHtml(op.id)}" data-escort="${escortLv > 0 ? '0' : '1'}">${escortLv > 0 ? '撤护航' : '武装护航'}</button>
                        </div>
                      </div>
                    `;
                }).join('')}
                ${outpostList.length < MAX_OUTPOSTS && buildableNodes.length ? `
                  <div class="igs-tech-list">
                    ${buildableNodes.map((n) => {
                        const def = OUTPOST_CATALOG[n.outpostKind] || OUTPOST_CATALOG.mining;
                        return `
                          <div class="igs-tech-node-card" data-regional-node-id="${escapeHtml(n.id)}">
                            <div class="igs-tech-node-main">
                              <div class="igs-camp-craft-head">
                                <strong>${escapeHtml(n.name)}</strong>
                                <span class="igs-camp-tag">${escapeHtml(def.name)}</span>
                              </div>
                              <div class="igs-camp-muted-note">建造成本：${escapeHtml(formatCostText(def.buildCost))}</div>
                            </div>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="outpost-establish" data-node-id="${escapeHtml(n.id)}" data-kind="${escapeHtml(def.id)}" data-node-name="${escapeHtml(n.name)}">设立前哨</button>
                          </div>
                        `;
                    }).join('')}
                  </div>
                ` : ''}
              </div>
            `;
        } else if (activeStrategySubTab === 'diplomacy') {
            const dip = preview.diplomacy || { settlements: {}, activeContracts: [], activeCaravans: [] };
            const weather = getWeatherForDay(curDay, config);
            const allSettlements = Object.values(WASTELAND_SETTLEMENTS);
            const curSid = WASTELAND_SETTLEMENTS[activeDiplomacySettlementId] ? activeDiplomacySettlementId : allSettlements[0]?.id;
            const curDef = WASTELAND_SETTLEMENTS[curSid] || allSettlements[0];
            const curState = dip.settlements?.[curSid] || { reputation: curDef?.initialReputation || 0, tier: '中立', hostile: false };
            const market = computeSettlementMarketPrices(curSid, {
                weather: weather?.id || 'normal',
                reputation: curState.reputation,
                day: curDay,
            });
            const tradeItems = ['food_raw', 'water', 'wood', 'scrap', 'fuel', 'ration', 'alloy', 'component', 'medkit'];
            const contracts = (dip.activeContracts || []).filter((c) => c && c.settlementId === curSid);
            const hasCaravan = (dip.activeCaravans || []).some((cv) => cv && cv.settlementId === curSid);

            const soldSet = new Set(Array.isArray(dip.soldKeepsakeIds) ? dip.soldKeepsakeIds : []);
            const sellableKeepsakes = (Array.isArray(cachedHeroInventory?.collection) ? cachedHeroInventory.collection : [])
                .filter((ks) => ks && (ks.lootId || ks.itemId) && !soldSet.has(ks.lootId || ks.itemId));

            bodyHtml = `
              <div class="igs-camp-section" data-strat-diplomacy="1">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">四大废土聚落</span>
                  <span class="igs-camp-tag" data-tone="accent">废土信用券 ${formatStockInteger(camp.resources?.scrip || 0)}</span>
                </div>
                <div class="igs-bp-kind-row">
                  ${allSettlements.map((st) => {
                      const stInfo = dip.settlements?.[st.id] || { reputation: st.initialReputation || 0 };
                      return `<button type="button" class="igs-bp-kind-pill" data-camp-action="diplomacy-select" data-settlement-id="${escapeHtml(st.id)}" data-active="${curSid === st.id ? '1' : '0'}">${escapeHtml(st.name)} (${stInfo.reputation >= 0 ? '+' : ''}${Math.round(Number(stInfo.reputation) || 0)})</button>`;
                  }).join('')}
                </div>
                <div class="igs-strat-settlement-box">
                  <div class="igs-camp-craft-head">
                    <strong>${escapeHtml(curDef.name)} · ${escapeHtml(curDef.archetype)}</strong>
                    <span class="igs-camp-tag" data-tone="${curState.hostile ? 'bad' : (curState.reputation >= 25 ? 'good' : 'accent')}">${escapeHtml(formatDiplomacyTierLabel(market.tier || curState.tier, curState.hostile))} (${curState.reputation >= 0 ? '+' : ''}${Math.round(Number(curState.reputation) || 0)})</span>
                    ${hasCaravan ? '<span class="igs-camp-tag" data-tone="good">商队在营</span>' : ''}
                  </div>
                  <div class="igs-camp-muted-note">${escapeHtml(curDef.description || '')}</div>
                  <div class="igs-camp-kv-row" style="flex-wrap:wrap;gap:5px;margin-top:6px;">
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="settlement-diplomacy" data-settlement-id="${escapeHtml(curSid)}" data-dip-action="intel_exchange" data-dip-label="互通情报">互通情报</button>
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="settlement-diplomacy" data-settlement-id="${escapeHtml(curSid)}" data-dip-action="gift" data-dip-label="馈赠示好">馈赠示好</button>
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="settlement-diplomacy" data-settlement-id="${escapeHtml(curSid)}" data-dip-action="borrow_troops" data-dip-label="借兵协防">借兵协防</button>
                    ${curState.hostile ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="settlement-diplomacy" data-settlement-id="${escapeHtml(curSid)}" data-dip-action="make_peace" data-dip-label="停战和解">停战和解</button>` : ''}
                  </div>
                </div>
                <div class="igs-camp-section-title" style="margin-top:6px;">行市 · ${escapeHtml(weather?.name || '常规')}</div>
                <div class="igs-tech-list">
                  ${tradeItems.map((rid) => {
                      const p = market.prices?.[rid];
                      if (!p) return '';
                      const label = resDefs.get(rid)?.name || OUTCOME_RES_LABEL[rid] || (rid === 'food_raw' ? '口粮' : (rid === 'medkit' ? '药品' : rid));
                      const storageKey = rid === 'food_raw' ? 'food' : (rid === 'medkit' ? 'medicine' : rid);
                      const haveStock = Number(camp.resources?.[storageKey] ?? camp.resources?.[rid]) || 0;
                      return `
                        <div class="igs-tech-node-card" data-market-res="${escapeHtml(rid)}">
                          <div class="igs-tech-node-main">
                            <div class="igs-camp-craft-head">
                              <strong>${escapeHtml(label)}</strong>
                              <span class="igs-camp-tag" data-tone="muted">余 ${formatStockInteger(haveStock)}</span>
                              <span class="igs-camp-tag">买 ${formatNumber(p.buyPrice)} / 卖 ${formatNumber(p.sellPrice)} 券</span>
                            </div>
                          </div>
                          <div style="display:flex;gap:4px;">
                            <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="settlement-trade" data-settlement-id="${escapeHtml(curSid)}" data-trade-action="buy" data-resource="${escapeHtml(rid)}" data-qty="2" ${curState.hostile ? 'disabled' : ''}>买2</button>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="settlement-trade" data-settlement-id="${escapeHtml(curSid)}" data-trade-action="sell" data-resource="${escapeHtml(rid)}" data-qty="2" ${curState.hostile ? 'disabled' : ''}>卖2</button>
                          </div>
                        </div>
                      `;
                  }).join('')}
                </div>
                ${typeof onSellKeepsakeToSettlement === 'function' && sellableKeepsakes.length ? `
                    <div class="igs-camp-section-title" style="margin-top:8px;" data-keepsake-market="1">杂物回收</div>
                    <div class="igs-tech-list">
                      ${sellableKeepsakes.map((ks) => {
                          const ksId = ks.lootId || ks.itemId;
                          const quote = computeKeepsakeScripPrice(ks, { settlementId: curSid, reputation: curState.reputation, day: curDay });
                          return `
                            <div class="igs-tech-node-card" data-market-keepsake="${escapeHtml(ksId)}">
                              <div class="igs-tech-node-main">
                                <div class="igs-camp-craft-head">
                                  <strong>${escapeHtml(ks.name || '战利品杂物')}</strong>
                                  <span class="igs-camp-tag" data-tone="accent">+${quote} 废土信用券</span>
                                </div>
                                ${ks.origin ? `<div class="igs-camp-muted-note">${escapeHtml(ks.origin)}</div>` : ''}
                              </div>
                              <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="settlement-sell-keepsake" data-settlement-id="${escapeHtml(curSid)}" data-keepsake-id="${escapeHtml(ksId)}" data-keepsake-name="${escapeHtml(ks.name || '战利品杂物')}" data-keepsake-rarity="${escapeHtml(ks.rarity || 'common')}" data-keepsake-junk="${ks.junk === true ? '1' : '0'}" ${curState.hostile ? 'disabled' : ''}>卖给行商</button>
                            </div>
                          `;
                      }).join('')}
                    </div>
                ` : ''}
                ${contracts.length ? `
                  <div class="igs-camp-section-title" style="margin-top:6px;">聚落委托</div>
                  <div class="igs-tech-list">
                    ${contracts.map((c) => `
                      <div class="igs-tech-node-card" data-contract-id="${escapeHtml(c.id)}">
                        <div class="igs-tech-node-main">
                          <strong>${escapeHtml(c.title || '物资委托')}</strong>
                          <div class="igs-camp-muted-note">状态：${escapeHtml(c.status)} · 截止第 ${c.dueDay || curDay} 天</div>
                        </div>
                        ${c.status === 'offered'
                            ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="settlement-contract-accept" data-contract-id="${escapeHtml(c.id)}">接取</button>`
                            : (c.status === 'accepted'
                                ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="settlement-contract-fulfill" data-contract-id="${escapeHtml(c.id)}">交付</button>`
                                : '')}
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            `;
        } else {
            const unlockedZonesCount = listUnlockedZones(preview).length;
            const eraRep = evaluateEraProgression(preview, { day: curDay, unlockedZones: unlockedZonesCount });
            const mp = preview.megaproject || { selectedId: null, status: 'idle', currentStageIndex: 0, stages: [], endlessMode: false };
            const mpDef = mp.selectedId ? getMegaprojectDef(mp.selectedId) : null;

            bodyHtml = `
              <div class="igs-camp-section" data-strat-era="1">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">纪元进程</span>
                  <span class="igs-camp-tag" data-tone="accent">纪元 ${eraRep.currentEra} · ${escapeHtml(eraRep.eraDef?.name || '残火求生')} (${eraRep.progressPct}%)</span>
                </div>
                <div class="igs-era-roadmap">
                  ${ERA_DEFINITIONS.map((ed) => `
                    <div class="igs-era-step" data-done="${eraRep.currentEra > ed.era ? '1' : '0'}" data-current="${eraRep.currentEra === ed.era ? '1' : '0'}">
                      <strong>E${ed.era} ${escapeHtml(ed.name)}</strong>
                      <span>D${ed.daySpan[0]}-${ed.daySpan[1]}</span>
                    </div>
                  `).join('')}
                </div>
                ${Array.isArray(eraRep.unmetRequirements) && eraRep.unmetRequirements.length > 0
                    ? `<div class="igs-camp-muted-note">下一纪元条件：${escapeHtml(eraRep.unmetRequirements.join('；'))}</div>`
                    : ''}
              </div>
              <div class="igs-camp-section" data-strat-megaproject="1">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">大型工程</span>
                  <span class="igs-camp-tag" data-tone="${mp.status === 'completed' ? 'good' : (mp.selectedId ? 'accent' : '')}">${mp.status === 'completed' ? '已竣工胜利' : (mpDef ? mpDef.name : '未立项')}</span>
                </div>
                ${mp.status === 'completed' ? `
                  <div class="igs-mega-victory-box" data-mega-victory="1">
                    <strong>${escapeHtml(mpDef?.victoryTitle || '工程竣工')}</strong>
                    ${mpDef?.victorySummary ? `<div class="igs-camp-muted-note">${escapeHtml(mpDef.victorySummary)}</div>` : ''}
                    <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="endless-toggle" data-enabled="${mp.endlessMode ? '0' : '1'}">${mp.endlessMode ? '退出无尽沙盒' : '开启无尽沙盒继续经营'}</button>
                  </div>
                ` : (!mp.selectedId ? `
                  <div class="igs-tech-list">
                    ${MEGAPROJECT_CATALOG.map((m) => `
                      <div class="igs-tech-node-card" data-megaproject-id="${escapeHtml(m.id)}">
                        <div class="igs-tech-node-main">
                          <div class="igs-camp-craft-head">
                            <strong>${escapeHtml(m.name)}</strong>
                            <span class="igs-camp-tag" data-tone="accent">4 阶段</span>
                          </div>
                          <div class="igs-camp-craft-tag">${escapeHtml(m.shortTag || '')}</div>
                          <div class="igs-camp-muted-note">${escapeHtml(m.description || '')}</div>
                        </div>
                        <button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="megaproject-select" data-mp-id="${escapeHtml(m.id)}" data-megaproject-name="${escapeHtml(m.name)}">立项</button>
                      </div>
                    `).join('')}
                  </div>
                ` : `
                  <div class="igs-tech-list">
                    ${(mp.stages || []).map((st, idx) => {
                        const isCur = idx === mp.currentStageIndex && !st.completed;
                        const needCrisis = isCur && st.crisisTriggered && !st.crisisCleared;
                        return `
                          <div class="igs-tech-node-card" data-mega-stage="${idx}" data-done="${st.completed ? '1' : '0'}">
                            <div class="igs-tech-node-main">
                              <div class="igs-camp-craft-head">
                                <strong>${escapeHtml(st.name || `阶段 ${idx + 1}`)}</strong>
                                <span class="igs-camp-tag" data-tone="${st.completed ? 'good' : (needCrisis ? 'bad' : 'accent')}">${st.completed ? '已完工' : (needCrisis ? '危机待解' : `施工 ${st.buildProgressDays || 0}/${st.buildDays || 4} 天`)}</span>
                              </div>
                              <div class="igs-camp-muted-note">建材需求：${escapeHtml(formatCostText(st.requiredCost))}</div>
                            </div>
                            ${isCur && !st.costSatisfied ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="megaproject-contribute" data-mp-id="${escapeHtml(mp.selectedId)}" data-stage-index="${idx}">投入建材</button>` : ''}
                            ${needCrisis ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="megaproject-crisis-resolve" data-crisis-id="${escapeHtml(st.crisisId || st.crisis?.id || '')}">化解危机</button>` : ''}
                          </div>
                        `;
                    }).join('')}
                  </div>
                `)}
              </div>
            `;
        }

        return `
          <div class="igs-strat-drawer" data-camp-strategy-drawer="1" data-subtab="${escapeHtml(activeStrategySubTab)}">
            ${subTabBar}
            ${bodyHtml}
          </div>
        `;
    }

    function hydrateKitbashImages(container, customRegistry, draftBp = null) {
        if (!container) return;
        const bpById = { ...(customRegistry?.byId || {}) };
        if (draftBp?.id) bpById[draftBp.id] = draftBp;
        const imgNodes = container.querySelectorAll('img[data-kitbash-lot-img], img[data-kitbash-oil-img], img[data-kitbash-desk-img]');
        for (const img of imgNodes) {
            const lotBpId = img.getAttribute('data-kitbash-lot-img');
            const oilBpId = img.getAttribute('data-kitbash-oil-img');
            const deskBpId = img.getAttribute('data-kitbash-desk-img');
            const bpId = lotBpId || oilBpId || deskBpId || '';
            const bp = bpById[bpId];
            if (!bp || !bp.visualSpec) continue;
            const mode = deskBpId ? 'desk' : (oilBpId ? 'oil' : (img.getAttribute('data-kitbash-mode') === 'desk' ? 'desk' : 'oil'));
            const task = mode === 'desk'
                ? renderKitbashDeskSketchDataUrl(bp, { document: doc() })
                : renderKitbashOilDataUrl(bp, { document: doc() });
            void Promise.resolve(task).then((url) => {
                if (url && !destroyed && img.isConnected) {
                    img.setAttribute('src', url);
                }
            }).catch(() => {});
        }
    }

    function renderZoneRoster(preview, config, zone, zoneLots, roamers) {
        const { camp, survivors, expeditions, customRegistry } = preview;
        const away = collectActiveExpeditionMemberIds(expeditions);
        const present = new Set(roamers.map((actor) => actor.id));
        const defs = getBuildingDefsMap(config, customRegistry);
        // 漫步者由 roaming.sync 按分区派发；生产、施工岗位不在漫步快照中，单独按地块归属取交集。
        const rows = [];
        for (const member of Object.values(survivors?.byId || {})) {
            if (!member || !['member', 'wild'].includes(member.status)) continue;
            const { id } = member;
            if (away.has(id) || pendingDepartIds.has(id)) continue;
            const post = camp.assignments?.[id];
            const building = post?.startsWith('build:');
            const lot = post ? zoneLots[building ? post.slice(6) : post] : null;
            if (post ? !lot : !present.has(id)) continue;
            const facility = building ? lot?.project : lot?.building;
            const def = defs.get(facility?.buildingId);
            const duty = lot ? `${building ? '施工 · ' : ''}${def?.name || lot.label}`
                : (id === 'lead' ? '统筹营地' : (member.status === 'wild' ? '来访' : '闲置'));
            const match = def && getBuildingSpecialtyBonus(member, building ? def : {
                ...def, effects: getEffectiveBuildingLevelDef(def.id, facility.level || 1, facility.branch, config, customRegistry)?.effects,
            }, { isConstruction: building });
            const injury = describeInjuryTier(member.injury);
            const image = portraitUrls.get(id) || member.portraitUrl;
            const name = escapeHtml(member.name || member.roleTitle || '幸存者');
            rows.push(`<button type="button" class="igs-zone-person" data-camp-action="interact-survivor"
                data-survivor-id="${escapeHtml(id)}" data-location-label="${escapeHtml(duty)}">
              <span class="igs-zone-avatar">${image ? `<img src="${escapeHtml(image)}" alt="">` : escapeHtml(member.name?.[0])}</span>
              <span><strong>${name}</strong><small>${escapeHtml(duty)}
                ${match?.bonusLabel ? `<em title="专精对口 · ${escapeHtml(match.bonusLabel)}">+${Math.round((match.mult - 1) * 100)}%</em>` : ''}
                ${injury.label ? `<b> · ${injury.label}</b>` : ''}</small></span>
            </button>`);
        }
        return `<aside class="igs-zone-roster" data-camp-zone-roster="${escapeHtml(zone.id)}">
          <div>当前区域 · ${escapeHtml(zone.name || zone.shortName)}<span>${rows.length}人</span></div>
          <section>${rows.join('')}</section>
        </aside>`;
    }

    function renderCurrentView() {
        passives?.dismiss();
        const el = ensureMounted();
        if (!el) return;
        el.setAttribute('data-primary', primaryMode ? '1' : '0');
        if (!lastView || !lastView.ok) {
            const msg = lastView?.errors?.[0]?.message || lastView?.reason || '未检测到有效的 survival_config 卡片配置。';
            el.innerHTML = `
              <div class="igs-camp-shell">
                <div class="igs-camp-header">
                  <div class="igs-camp-title-row">
                    ${shelterCrestImg(28, 'igs-camp-crest')}
                    <h2 class="igs-camp-title">据点主界面</h2>
                  </div>
                  <button type="button" class="igs-camp-btn" data-camp-action="close">× 收起</button>
                </div>
                <div class="igs-camp-detail-scroll">
                  <div class="igs-camp-section">
                    <div class="igs-camp-reason">${escapeHtml(msg)}</div>
                    <button type="button" class="igs-camp-btn" data-camp-action="retry-replay">重试</button>
                  </div>
                </div>
                <div class="igs-camp-toast" data-camp-toast data-show="0"></div>
              </div>
            `;
            restorePendingActions(el);
            return;
        }

        const { config, preview, snapshot } = lastView;
        const camp = preview.camp;
        const clock = preview.clock;
        const slotIdx = Number.isInteger(clock.slot) ? clock.slot : (Number(clock.slotIndex) || 0);
        const slotName = TIME_SLOTS[slotIdx] || clock.slotName || '清晨';
        const remainingSlotsToday = Math.max(1, TIME_SLOTS.length - slotIdx);
        const dailyNet = estimateDailyNet(camp, config, preview.startConfig?.difficulty);
        const morale = Math.max(0, Math.min(100, Math.round(Number(camp.morale) || 0)));
        const order = readCampOrder(camp);
        const moraleTier = morale >= 55 ? 'good' : (morale >= 30 ? 'warn' : 'bad');
        const isExploreBusy = snapshot?.status === 'busy' || snapshot?.status === 'preparing';
        const isRecovery = snapshot?.status === 'recovery-required';
        const quest = deriveActiveSystemQuest(preview);
        const campTitle = camp.name || '据点主界面';

        const supplyCriticals = [];
        const renderResourceChip = r => {
            const val = Number(camp.resources?.[r.id]) || 0;
            const rawDelta = Number(dailyNet[r.id]) || 0;
            const delta = Math.abs(rawDelta) < 1e-6 ? 0 : rawDelta;
            const stockText = formatStockInteger(val);
            const deltaShort = delta === 0 ? '0' : formatDailyDelta(delta);
            const deltaHtml = delta === 0 ? '' : `<span class="igs-chip-delta" data-sign="${delta > 0 ? 'pos' : 'neg'}">${deltaShort}</span>`;
            const isVitalSupply = r.id === 'food' || r.id === 'water';
            const daysLeft = isVitalSupply ? estimateSupplyDaysLeft(val, delta, camp.memberCount) : Infinity;
            const isCritical = isVitalSupply && daysLeft < 2;
            const critLabel = isCritical
                ? (val <= 0 ? '已断供' : `告急·${daysLeft < 1 ? '<1' : formatNumber(daysLeft)}天`)
                : '';
            if (isCritical) {
                supplyCriticals.push({ id: r.id, name: r.name, val, daysLeft, critLabel });
            }
            const netAttrs = describeDailyNetAttributions(camp, config, r.id);
            const attrSuffix = netAttrs.length ? ` · 影响：${netAttrs.join('、')}` : '';
            const tip = `${r.name}：${stockText}（日净 ${deltaShort}${isCritical ? ` · ${critLabel}` : ''}${attrSuffix}）`;
            return `
              <div class="igs-ledger-item" data-camp-res="${escapeHtml(r.id)}" data-critical="${isCritical ? '1' : '0'}" title="${escapeHtml(tip)}">
                <span class="igs-chip-label">${escapeHtml(r.name)}</span>
                <span class="igs-chip-val">${stockText}</span>
                ${deltaHtml}
              </div>
            `;
        };
        const coreIds = ['food', 'water', 'wood', 'scrap', config.resources.some((r) => r.id === 'meds') ? 'meds' : 'medicine'];
        const resourceChips = coreIds.map((id) => config.resources.find((r) => r.id === id))
            .filter(Boolean).map((r) => renderResourceChip({ ...r, name: CAMP_RESOURCE_LABELS[r.id] })).join('');

        const unlockedZones = listUnlockedZones(preview);
        const activeZone = getZoneById(preview, activeZoneId);
        if (activeZone && activeZone.id !== activeZoneId) activeZoneId = activeZone.id;
        const customRegistry = preview?.customRegistry || null;
        const curDayForV2 = Math.max(1, Number(clock?.day) || 1);
        const curWeather = getWeatherForDay(curDayForV2, config);
        const adjacencyReport = evaluateLotAdjacency(camp, config, customRegistry);
        const zoneSpecReport = evaluateZoneSpecialization(camp, preview.zones, config, customRegistry);
        const activeZoneSpec = zoneSpecReport?.byZone?.[activeZone.id] || null;
        const powerGridReport = evaluatePowerGrid(camp, config, customRegistry, {
            day: curDayForV2,
            weather: curWeather,
            adjacencyByLot: adjacencyReport.byLot,
        });
        const thermalReport = evaluateThermalNetwork(camp, curDayForV2, config, customRegistry, {
            weather: curWeather,
            gridRatio: powerGridReport.ratio,
            adjacencyByLot: adjacencyReport.byLot,
        });
        const noiseReport = evaluateCampNoise(camp, config, customRegistry);
        const catalog = recipeView(preview, config, powerGridReport.ratio);
        const registered = visibleCustomBlueprints(preview, catalog.context.blueprintIds);
        const offers = Object.values(preview.events?.byId || {}).filter(event => event.blueprintOffer && !event.blueprintOffer.pickedId
            && storyBlueprintChoices(preview, event, catalog.context.blueprintIds).length);
        const registeredBpCount = registered.length + offers.length;
        const forgedGear = listForgedGear(camp);
        const gearJobs = (camp.workQueue || []).filter(job => job.kind === 'gear-repair' && job.status === 'running');
        const billsCount = catalog.bills.length + gearJobs.length;
        const eraReport = evaluateEraProgression(preview, {
            day: curDayForV2,
            gridReport: powerGridReport,
            unlockedZones: unlockedZones.length,
        });
        const zeitgeistMod = getZeitgeistModifiers(preview);
        const techUnlockedCount = Array.isArray(preview?.tech?.unlockedIds) ? preview.tech.unlockedIds.length : 0;
        const outpostCount = Object.keys(preview?.strategic?.outpostsById || {}).length;
        const latestTurnEntry = Array.isArray(snapshot?.turns) && snapshot.turns.length
            ? snapshot.turns[snapshot.turns.length - 1]
            : null;
        const storyHint = latestTurnEntry
            ? detectStoryProposalHints(latestTurnEntry.body || '', latestTurnEntry.playerText || latestTurnEntry.input || '')
            : null;
        const activeStoryHint = (storyHint && storyHint.detected && storyHint.proposalSnippet && storyHint.proposalSnippet !== dismissedStoryHintText)
            ? storyHint
            : null;
        const activeZonePreset = getZoneBiomePreset(activeZone?.biome || 'yard');
        const zonePortals = getZonePortalsView(preview, activeZone.id);
        const expandableFrontiers = listExpandableFrontiers(preview);
        const activeQuests = listActiveQuests(preview);
        const zoneClueMarkers = listZoneClueMarkers(preview, activeZone.id);
        const zoneThreatTraces = listZoneThreatTraces(preview, activeZone.id);
        const liveTaskMap = new Map((latestRtAdvance?.tasks || []).map((t) => [t.id, t]));
        const zoneHomestead = activeZone?.hasHomestead ? listHomesteadForZone(preview, activeZone.id) : null;
        const zoneLots = getLotsForZone(camp, activeZone.id);
        const isoLayout = computeIsoLayout(zoneLots, mapViewMode);
        const lotCoords = new Map(isoLayout.placed.map((p) => [p.lot.id, { xPct: p.xPct, yPct: p.yPct, lotLabel: p.lot.label || p.lot.id }]));
        mapLots = lotCoords;
        roaming.setZone({ zoneId: activeZone.id, waypoints: activeZonePreset.waypoints, walkBounds: activeZonePreset.walkBounds });
        let roamerSnapshot = activeTab === 'build'
            ? roaming.sync({
                camp,
                clock,
                survivors: preview.survivors,
                expeditions: preview.expeditions,
                lotCoords,
                activeZoneId: activeZone.id,
                unlockedZones,
            })
            : [];
        if (activeTab === 'build') {
            syncProtagonistBuildingUseLock(lastView, activeZone);
            roamerSnapshot = roaming.getSnapshot();
            lastLeadPosition = roaming.getActorPosition('lead');
        }
        const activeExpeditions = Object.values(preview?.expeditions?.byId || {}).filter((e) => e && e.status === 'active');
        const mapExpeditions = pendingDepartIds.size > 0
            ? [...activeExpeditions, { expId: '__pending_depart__', status: 'active', squad: Array.from(pendingDepartIds) }]
            : activeExpeditions;
        const ledExpeditionUiObj = {};
        for (const [k, v] of ledExpUi.entries()) ledExpeditionUiObj[k] = { ...v };
        const allPendingSpecialEvents = listVisibleSpecialEvents(preview);
        const activeSpecialEvents = activeZone.id === 'kiln_yard' ? allPendingSpecialEvents : [];
        const curDayNum = Math.max(1, Number(clock?.day) || 1);
        const soonestEventWindow = allPendingSpecialEvents.length > 0
            ? allPendingSpecialEvents
                .map((ev) => formatEventWindowRemainText(ev, curDayNum))
                .sort((a, b) => a.remainDays - b.remainDays)[0]
            : null;
        const pendingEventDeadlineText = soonestEventWindow ? soonestEventWindow.label : '';
        const leadAway = isLeadAway(preview);
        const sessionIdForOrders = lastView?.scope?.sessionId || preview?.startConfig?.seed || 'default';
        const activeOrdersList = listActiveOrders(preview, sessionIdForOrders);
        const ordersReadyCount = activeOrdersList.filter((o) => o && o.done).length;
        const activeRaidsList = listPendingRaids(preview).filter((r) => r && (r.status === 'pending' || r.status === 'in-combat' || r.status === 'active'));
        const activeIncidentsList = Array.isArray(camp?.incidents) ? camp.incidents.filter((i) => i && i.status === 'active') : [];
        const threatUrgentCount = activeRaidsList.length + activeIncidentsList.length;
        const bag = camp?.tacticalBag || {};
        const tacticalTotal = Object.values(bag).reduce((acc, n) => acc + Math.max(0, Number(n) || 0), 0)
            + (camp?.battleBuff?.id ? 1 : 0);
        // 检查施工项目是否真的缺人（施工工人挂在 lot.project.workers 而非生产岗位 lot.workers！）
        const unassignedProjectLot = Object.values(camp?.lots || {}).find((l) => {
            if (!l || !l.project || l.project.status !== 'building') return false;
            const pWorkers = Array.isArray(l.project.workers) ? l.project.workers : [];
            const lWorkers = !l.building && Array.isArray(l.workers) ? l.workers : [];
            return pWorkers.length === 0 && lWorkers.length === 0;
        });
        const rtDayMs = clockSync.getDayMs();
        const threatHud = getThreatHudView(preview, { dayMs: rtDayMs, subSlotRatio: latestRtAdvance?.subSlotRatio || 0 });
        if (commandDesk && (activeTab !== 'build' || mapViewMode !== 'desk' || activeDrawer || threatHud?.arrived || threatHud?.id !== commandDesk.threatId)) {
            commandDesk = null;
        }
        const command = commandDesk ? buildDeskCommand(preview, threatHud, rtDayMs) : null;
        const realtimeInfo = {
            active: Boolean(latestRtAdvance?.active),
            runningCount: Number(latestRtAdvance?.runningCount) || 0,
        };
        const engagedImmersiveEvent = getEngagedCampEventRecord();
        const immersiveEvent = activeZone.id === 'kiln_yard'
            ? (engagedImmersiveEvent || eventRunner?.getState?.() || null)
            : null;
        const eventStatesById = {};
        for (const ev of activeSpecialEvents) {
            if (ev?.id) {
                const st = getEventSegState(ev.id);
                if (st) eventStatesById[ev.id] = st;
            }
        }

        const normalizedActiveDrawer = normalizeDrawerTab(activeDrawer);
        if (normalizedActiveDrawer !== activeDrawer) activeDrawer = normalizedActiveDrawer;
        const collapseGrace = getMoraleCollapseGraceInfo(camp);
        const urgentAlertBits = [];
        if (collapseGrace) {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill igs-camp-collapse-alert" data-camp-collapse-alert="1" data-tone="bad" data-camp-action="switch-tab" data-tab="survivors">${escapeHtml(collapseGrace.urgentText)}</button>`);
        }
        for (const sc of supplyCriticals) {
            const pillText = sc.val <= 0
                ? `${sc.name}已断供 · 成员将持续加重伤势`
                : `${sc.name}告急 · 仅够 ${sc.daysLeft < 1 ? '不足 1' : sc.daysLeft.toFixed(1)} 天`;
            const remedyOpen = supplyRemedyResId === sc.id;
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-supply-alert="${escapeHtml(sc.id)}" data-camp-action="open-supply-remedy" data-resource-id="${escapeHtml(sc.id)}" data-open="${remedyOpen ? '1' : '0'}">${escapeHtml(pillText)}</button>`);
            if (remedyOpen) urgentAlertBits.push(renderSupplyRemedyHtml(preview, config, sc.id, sc.name));
        }
        const woodStock = Number(camp?.resources?.wood) || 0;
        if (woodStock < 6) {
            const hearthLot = Object.values(camp?.lots || {}).find((l) => l?.building?.buildingId === 'hearth') || null;
            const hearthLotAttr = hearthLot ? ` data-lot-id="${escapeHtml(hearthLot.id)}"` : '';
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-tone="warn" data-camp-wood-remedy-hint="1" data-camp-action="open-drawer" data-drawer="lot"${hearthLotAttr}>木材紧缺（${Math.floor(woodStock)}）· 火塘 · 院边拆捡柴铁（无消耗）</button>`);
        }
        const hasCaravanInCamp = Array.isArray(preview?.diplomacy?.activeCaravans) && preview.diplomacy.activeCaravans.length > 0;
        const foodOrWaterUrgent = supplyCriticals.some((sc) => sc.id === 'food' || sc.id === 'water');
        if (foodOrWaterUrgent && hasCaravanInCamp) {
            urgentAlertBits.push('<button type="button" class="igs-camp-urgent-pill" data-tone="accent" data-camp-caravan-remedy-hint="1" data-camp-action="open-strategy-diplomacy">商队在营 · 战略 · 聚落实时行市救急</button>');
        }
        const repairingLotIds = new Set(
            (Array.isArray(camp?.workQueue) ? camp.workQueue : [])
                .filter((j) => j && j.status === 'running' && j.kind === 'repair' && j.targetId)
                .map((j) => String(j.targetId)),
        );
        const damagedCampLots = listDamagedCampLots(camp, 70).filter((l) => !repairingLotIds.has(String(l.id)));
        if (damagedCampLots.length > 0) {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-tone="warn" data-camp-quick-repair-all="1" data-camp-action="quick-repair-damaged">设施受损 (${damagedCampLots.length}座) · 一键抢修</button>`);
        }
        const livingMembersForRisk = Object.values(preview?.survivors?.byId || {}).filter((s) => s && s.status === 'member');
        const woundedMembers = livingMembersForRisk
            .filter((s) => (Number(s.injury) || 0) >= 45)
            .sort((a, b) => (Number(b.injury) || 0) - (Number(a.injury) || 0));
        if (woundedMembers.length > 0) {
            const worstWounded = woundedMembers[0];
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-tone="bad" data-camp-wounded-alert="1" data-camp-action="focus-wounded-member" data-survivor-id="${escapeHtml(worstWounded.id)}" title="${escapeHtml(`最重伤：${worstWounded.name || worstWounded.id}（伤势 ${Math.round(Number(worstWounded.injury) || 0)}%）`)}">伤员告急 (${woundedMembers.length}人) · 前往救治</button>`);
        }
        let mostUrgentDeath = null;
        for (const m of livingMembersForRisk) {
            const cd = estimateDeathCountdown(m, camp, dailyNet);
            if (cd && cd.days <= 3 && (!mostUrgentDeath || cd.days < mostUrgentDeath.days)) {
                mostUrgentDeath = { name: m.name || m.id, ...cd };
            }
        }
        if (mostUrgentDeath) {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-death-alert="1" data-camp-action="switch-tab" data-tab="survivors">危殆 · ${escapeHtml(mostUrgentDeath.name)}${mostUrgentDeath.days <= 1 ? '次日将致命' : `约 ${mostUrgentDeath.days} 天后致命`} · ${escapeHtml(describeDeathCountdownAdvice(mostUrgentDeath, { short: true }))}</button>`);
        }
        if (activeRaidsList.length > 0 && activeDrawer !== 'threat') {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-action="open-drawer" data-drawer="threat">袭击警报 · ${escapeHtml(activeRaidsList[0].title || '敌袭临近')}</button>`);
        } else if (activeIncidentsList.length > 0 && activeDrawer !== 'threat') {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-action="open-drawer" data-drawer="threat">营地危机</button>`);
        }
        if (allPendingSpecialEvents.length > 0) {
            const firstEv = allPendingSpecialEvents[0];
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-pending-event-alert="1" data-camp-action="open-special-event" data-event-id="${escapeHtml(firstEv.id)}">待处理事件（${allPendingSpecialEvents.length}）· ${escapeHtml(firstEv.title || '营地事件')} · ${escapeHtml(pendingEventDeadlineText)}</button>`);
        }
        if (unassignedProjectLot) {
            const projName = getBuildingDefsMap(config, customRegistry).get(unassignedProjectLot.project?.buildingId)?.name
                || unassignedProjectLot.label
                || unassignedProjectLot.id;
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-tone="warn" data-camp-quick-assign-builder="1" data-camp-action="quick-assign-builder" data-lot-id="${escapeHtml(unassignedProjectLot.id)}" title="${escapeHtml(`优先派空闲成员或从富余产线急调 1 名健康人手前往「${projName}」施工`)}">施工缺人 · 急调人手</button>`);
        }
        if (activeStoryHint) {
            const snippet = escapeHtml(activeStoryHint.proposalSnippet);
            urgentAlertBits.push(`<span class="igs-camp-urgent-pill igs-story-bp-hint" data-story-bp-hint="1">
                <button type="button" data-camp-action="bp-open-story-hint" data-bp-kind="${escapeHtml(activeStoryHint.suggestedKind || 'custom_building')}" data-bp-text="${snippet}">剧情创意立项 · ${escapeHtml(activeStoryHint.suggestedTitle || '新构想')}</button>
                <button type="button" data-camp-action="bp-dismiss-story-hint" data-bp-text="${snippet}" aria-label="关闭">×</button>
            </span>`);
        }
        const urgentAlertHtml = urgentAlertBits.join('');
        const drawerOpen = Boolean(activeDrawer);
        const drawerTab = activeDrawer || 'lot';
        const selectedLot = camp.lots?.[selectedLotId];
        // 固定时间线和动态危机各自推进，不用前者的标题与日期替未侦明威胁预警。
        const nextNode = !threatHud || threatHud.responseMode === 'unknown' ? null
            : (config.timeline || []).filter(n => n.day > curDayNum).sort((a, b) => a.day - b.day)[0];
        const projectLot = unassignedProjectLot || Object.values(camp.lots || {}).find((lot) => lot.project?.status === 'building');
        const project = projectLot?.project;
        const projectName = project && getBuildingDefsMap(config, customRegistry).get(project.buildingId)?.name;
        const objectivesHtml = `
          ${nextNode ? `<div class="igs-phase-goal">
            <strong>备战${escapeHtml(nextNode.title)}</strong><span>剩余 ${nextNode.day - curDayNum} 日</span>
            <small title="${escapeHtml(nextNode.brief)}">${escapeHtml(nextNode.brief || quest.title)}</small>
          </div>` : ''}
          ${project ? `<button type="button" class="igs-phase-goal" data-camp-action="open-desk-lot" data-lot-id="${escapeHtml(projectLot.id)}">
            <strong>${project.kind === 'upgrade' ? '扩建' : '建造'}${escapeHtml(projectName || projectLot.label)}</strong>
            <small>${project.workers?.length ? `${project.workers.length} 人施工中` : '等待派工'} · ${formatNumber(project.progress)} / ${project.buildDays} 日</small>
          </button>` : `<div class="igs-phase-goal"><strong>${escapeHtml(quest.title)}</strong><small>当前防线 ${formatStockInteger(camp.defense)}</small></div>`}`;

        const mainBodyHtml = activeTab === 'expedition'
            ? renderExpeditionAndReportsTabHtml(lastView)
            : (activeTab === 'survivors'
                ? renderSurvivorsAndChatTabHtml(lastView)
                : `
                  <div class="igs-camp-body" data-building="${activeDrawer === 'lot' ? '1' : '0'}" data-drawer-open="${drawerOpen ? '1' : '0'}">
                    <div class="igs-camp-map-pane">
                    ${command ? '' : renderZoneRoster(preview, config, activeZone, zoneLots, roamerSnapshot)}
                      ${renderRingMapHtml({
                          camp,
                          config,
                          selectedLotId: activeDrawer === 'lot' ? selectedLotId : null,
                          survivors: preview.survivors,
                          portraitUrls,
                          clock,
                          roamers: roamerSnapshot,
                          activeExpeditions: mapExpeditions,
                          ledExpeditionUiState: ledExpeditionUiObj,
                          delegatedProgressMap: delegatedTimers,
                          specialEvents: activeSpecialEvents,
                          activeHandlingEvent,
                          getActorPosition: roaming.getActorPosition,
                          isLeadAway: leadAway,
                        quest, objectivesHtml,
                          urgentAlertHtml,
                          viewMode: mapViewMode,
                          threatHud,
                          command,
                          realtimeInfo,
                          immersiveEvent,
                          engagedImmersiveEvent,
                          eventStatesById,
                          activeZone,
                          unlockedZones,
                          portals: zonePortals,
                          clueMarkers: zoneClueMarkers,
                          threatTraces: zoneThreatTraces,
                          homesteadData: zoneHomestead,
                          activeQuests,
                          expandableFrontiers,
                          liveTaskMap,
                          customRegistry,
                          heatmapLayer: mapHeatmapLayer,
                          powerGrid: powerGridReport,
                          thermalReport,
                          zoneSpec: activeZoneSpec,
                          adjacencyReport,
                      })}
                      ${offlineCatchupBanner ? `
                        <div class="igs-offline-banner" data-camp-offline-banner="1">
                          <span>${escapeHtml(offlineCatchupBanner)}</span>
                          <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="dismiss-offline-banner">知道了</button>
                        </div>
                      ` : ''}
                    </div>
                    ${command ? '' : `<div class="igs-camp-side-pane" data-open="${drawerOpen ? '1' : '0'}" data-drawer-tab="${escapeHtml(drawerTab)}" data-single-facility="${drawerTab === 'lot' ? '1' : '0'}">
                      <div class="igs-camp-drawer-bar">
                        ${drawerTab === 'lot'
                            ? (() => {
                              const selLot = selectedLot;
                                const bDefsMap = getBuildingDefsMap(lastView?.config || {}, customRegistry);
                                const selBDef = selLot?.building ? bDefsMap.get(selLot.building.buildingId) : null;
                                const selProjDef = selLot?.project ? bDefsMap.get(selLot.project.buildingId) : null;
                                const lotBiomeRule = getZoneBiomeRule(selLot?.biome || activeZone?.biome || 'yard');
                                const facTitle = selLot?.building
                                    ? `${selBDef?.name || selLot.building.buildingId} · Lv.${selLot.building.level || 1}`
                                    : (selLot?.project
                                        ? `${selProjDef?.name || selLot.project.buildingId} · 施工中`
                                        : `${selLot?.label || '空置地块'} · ${lotBiomeRule.label}`);
                                return `<span class="igs-camp-drawer-title">${escapeHtml(facTitle)}</span>`;
                            })()
                            : `
                                <div class="igs-camp-drawer-tabs">
                                  ${activeZone?.hasHomestead ? `<button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="homestead" data-active="${drawerTab === 'homestead' ? '1' : '0'}">农牧</button>` : ''}
                                  ${(threatHud || threatUrgentCount > 0 || drawerTab === 'threat') ? `<button type="button" class="igs-camp-drawer-tab" data-camp-action="${threatHud && !threatUrgentCount ? 'open-desk-threat' : 'open-drawer'}" data-drawer="threat" data-active="${drawerTab === 'threat' ? '1' : '0'}">${threatHud?.actionLabel || '营防'}${threatUrgentCount > 0 ? ` !${threatUrgentCount}` : (threatHud?.arrived ? ' !' : '')}</button>` : ''}
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="quests" data-active="${drawerTab === 'quests' ? '1' : '0'}">调查${activeQuests.length ? ` (${activeQuests.length})` : ''}</button>
                                  ${mapViewMode === 'desk' ? `<button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="zones" data-active="${drawerTab === 'zones' ? '1' : '0'}">拓疆</button>` : ''}
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="orders" data-active="${drawerTab === 'orders' ? '1' : '0'}">指令${ordersReadyCount > 0 ? ` (${ordersReadyCount})` : ''}</button>
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="industry" data-active="${drawerTab === 'industry' ? '1' : '0'}">工单${billsCount > 0 ? ` (${billsCount})` : ''}</button>
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="blueprints" data-active="${drawerTab === 'blueprints' ? '1' : '0'}">蓝图${registeredBpCount > 0 ? ` (${registeredBpCount})` : ''}</button>
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="tech" data-active="${drawerTab === 'tech' ? '1' : '0'}">科技${techUnlockedCount > 0 ? ` (${techUnlockedCount})` : ''}</button>
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="strategy" data-active="${drawerTab === 'strategy' ? '1' : '0'}">战略${outpostCount > 0 ? ` (${outpostCount})` : ''}</button>
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="arsenal" data-active="${drawerTab === 'arsenal' ? '1' : '0'}">制作</button>
                            <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-strategy-diplomacy">外交商路</button>
                                </div>
                            `}
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-drawer">收起</button>
                      </div>
                      <div class="igs-camp-detail-scroll">
                        <div class="igs-camp-drawer-pane" data-drawer-pane="lot" data-active="${drawerTab === 'lot' ? '1' : '0'}">
                      ${renderWorkRows(gearJobs.filter(job => job.lotId === selectedLot?.id))}
                      ${mapViewMode === 'oil' && selectedLot?.building ? `
                        <details class="igs-facility-management"><summary>派工 · 升级与管理</summary>${renderLotDetailHtml(lastView)}</details>
                        ${renderOilBuildingUseHtml(lastView, catalog)}` : renderLotDetailHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="homestead" data-active="${drawerTab === 'homestead' ? '1' : '0'}">
                          ${renderHomesteadDrawerHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="threat" data-active="${drawerTab === 'threat' ? '1' : '0'}">
                          ${drawerTab === 'threat' ? renderThreatAndPrepDrawerHtml(lastView, threatHud) : ''}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="quests" data-active="${drawerTab === 'quests' ? '1' : '0'}">
                          ${renderQuestsDrawerHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="zones" data-active="${drawerTab === 'zones' ? '1' : '0'}">
                          ${renderZonesDrawerHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="orders" data-active="${drawerTab === 'orders' ? '1' : '0'}">
                          ${renderOrdersAndCornerstonesHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="industry" data-active="${drawerTab === 'industry' ? '1' : '0'}">
                          ${renderWorkRows(gearJobs)}
                          ${renderIndustryDrawerHtml(lastView, catalog)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="blueprints" data-active="${drawerTab === 'blueprints' ? '1' : '0'}">
                          ${renderBlueprintsDrawerHtml(lastView, registered, offers, catalog.context.blueprintIds)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="tech" data-active="${drawerTab === 'tech' ? '1' : '0'}">
                          ${renderTechDrawerHtml(lastView, catalog)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="strategy" data-active="${drawerTab === 'strategy' ? '1' : '0'}">
                          ${renderStrategyDrawerHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="arsenal" data-active="${drawerTab === 'arsenal' ? '1' : '0'}">
                          ${renderCampArsenalHtml(lastView, forgedGear, catalog)}
                        </div>
                      </div>
                      ${renderPendingDrawerHtml(lastView)}
                    </div>`}
                  </div>
                `);

        const interactModalHtml = renderInteractModalHtml(lastView);
        const currentScopeKey = resolveRtScopeKey(lastView);
        // 跨日与紧急弹层串行优先级：
        // deathFarewell · dailySettle · outcomePending · gameOver（既有跨日串行队列）
        // 当上述高层弹层及 gameOver 均未激活时：threatArrivalModal > specialEventAutoPopup
        const hasGameOver = Boolean(preview?.camp?.gameOver);
        const deathFarewellModalHtml = renderDeathFarewellModalHtml();
        const dailySettleModalHtml = deathFarewellModalHtml ? '' : renderDailySettleModalHtml(lastView);
        if (!resolvedEventOutcome && !activeEventModalId && pendingOutcomeModals.length > 0) {
            resolvedEventOutcome = pendingOutcomeModals.shift();
        }
        const outcomePending = Boolean(resolvedEventOutcome && !activeEventModalId);
        const gameOverModalHtml = (deathFarewellModalHtml || dailySettleModalHtml || outcomePending) ? '' : renderGameOverModalHtml(lastView);
        const higherPriorityModalActive = Boolean(
            hasGameOver
            || gameOverModalHtml
            || deathFarewellModalHtml
            || dailySettleModalHtml
            || outcomePending
            || fullMoonModalOpen
            || activeCornerstoneOrderId,
        );
        const autoThreatTrigger = (!higherPriorityModalActive && isOpen)
            ? shouldTriggerThreatArrivalModal(preview, threatHud, dismissedThreatModalKeys, currentScopeKey)
            : null;
        const threatModalTrigger = !higherPriorityModalActive && (
            manualThreatModalOpen && preview?.threat?.active && threatHud
                ? {
                    key: `${currentScopeKey}|${preview.threat.active.id || 'active'}|d${curDayNum}`,
                    threat: preview.threat.active,
                    arrived: Boolean(threatHud.arrived),
                    isDay14Major: curDayNum >= 14,
                    day: curDayNum,
                }
                : autoThreatTrigger
        );
        const threatArrivalModalHtml = threatModalTrigger
            ? renderThreatArrivalModalHtml(lastView, threatHud, threatModalTrigger)
            : '';

        // 清晨/打开营地存在未处理事件时，仅对 autoPopup / 致命紧急危机（kind === 'urgent' || kind === 'crisis'）自动弹窗；
        // 普通同伴闲谈/奇遇/访客/行商仅停靠顶部角标与地图图钉，不阻断操作（按 eventId + day 去重）
        if (
            isOpen
            && !higherPriorityModalActive
            && !threatArrivalModalHtml
            && !activeEventModalId
            && !interactState
            && !storyArchiveOpen
            && !getProtagonistBusyLock(preview)
            && allPendingSpecialEvents.length > 0
        ) {
            const firstUrgentEv = allPendingSpecialEvents.find((ev) => (
                shouldAutoPopupSpecialEvent(ev)
                && !isEventOpeningPreparing(ev.id)
                && (typeof onPregenerateImmersiveEvent !== 'function' || isEventOpeningReady(ev.id))
            )) || null;
            if (firstUrgentEv?.id) {
                const autoKey = `${currentScopeKey}|${firstUrgentEv.id}|d${curDayNum}`;
                if (!autoShownEventKeys.has(autoKey)) {
                    autoShownEventKeys.add(autoKey);
                    activeEventModalId = firstUrgentEv.id;
                    activeEventAutoPopped = true;
                }
            }
        }
        const specialEventModalHtml = (
            (outcomePending && (deathFarewellModalHtml || dailySettleModalHtml))
            || (!outcomePending && (higherPriorityModalActive || threatArrivalModalHtml))
        )
            ? ''
            : renderSpecialEventModalHtml(lastView, catalog.context.blueprintIds);
        const cornerstoneModalHtml = renderCornerstoneModalHtml(lastView);
        const fullMoonModalHtml = renderFullMoonModalHtml(lastView);
        const clueNoticeModalHtml = renderClueNoticeModalHtml(lastView);
        const regionDiscoveryModalHtml = renderRegionDiscoveryModalHtml(lastView);
        const storyArchiveModalHtml = renderStoryArchiveModalHtml(lastView);
        const leadSurv = preview?.survivors?.byId?.lead || null;
        const leadVitals = leadSurv ? ensureSurvivorVitals(leadSurv) : { stamina: 100, energy: 100 };
        const leadVitalTier = leadSurv ? getSurvivorVitalTier(leadSurv) : { id: 'fresh', tone: 'good', label: '精力充沛' };

        const deepRestInfo = describeDeepRestRecovery(camp);
        const dockArrivedWarn = Boolean(threatHud?.arrived);
        const dockRestArmed = dockArrivedWarn && threatAdvanceArmedKey === '1:深休整';
        const dockHtml = activeTab === 'build' && !command
            ? `
              <div class="igs-camp-dock" data-camp-dock="1">
                ${!leadAway ? `
                  <button
                    type="button"
                    class="igs-camp-dock-btn"
                    data-camp-action="clock-advance"
                    data-steps="1"
                    data-reason="深休整"
                    data-deep-rest-btn="dock"
                    ${dockArrivedWarn ? 'data-threat-arrived-warn="1"' : ''}
                    title="${escapeHtml(dockArrivedWarn ? `压境威胁已抵近防线！${deepRestInfo.detailHint}，需二次点击确认` : deepRestInfo.detailHint)}"
                  >
                    <span>${dockRestArmed ? '确认深休整' : '深休整 +6h'}</span>
                    <span class="igs-camp-dock-badge" data-tone="good">体+${deepRestInfo.staminaGain}/精+${deepRestInfo.energyGain}</span>
                  </button>
                ` : ''}
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="quests" data-active="${activeDrawer === 'quests' ? '1' : '0'}">
                  <span>调查</span>
                  ${activeQuests.length
                      ? `<span class="igs-camp-dock-badge" data-tone="accent">${activeQuests.length}</span>`
                      : `<span class="igs-camp-dock-badge">0</span>`}
                </button>
                ${threatUrgentCount || threatHud ? `<button type="button" class="igs-camp-dock-btn"
                    data-camp-action="${threatUrgentCount ? 'toggle-drawer' : 'open-desk-threat'}" data-drawer="threat">
                    <span>${threatUrgentCount ? '营防' : threatHud.actionLabel}</span>
                    <span class="igs-camp-dock-badge">${threatUrgentCount ? `!${threatUrgentCount}` : `${threatHud.intelLevel}/${threatHud.maxIntel}`}</span>
                  </button>` : ''}
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="orders" data-active="${activeDrawer === 'orders' ? '1' : '0'}" title="${ordersReadyCount > 0 ? `有 ${ordersReadyCount} 项指令可领取` : '营地指令与基石'}">
                  <span>指令</span>
                  <span class="igs-camp-dock-badge" ${ordersReadyCount > 0 ? 'data-tone="accent"' : ''}>${ordersReadyCount}</span>
                </button>
                ${(eraReport.currentEra >= 2 || billsCount > 0 || powerGridReport.overloaded || activeDrawer === 'industry') ? `
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="industry" data-active="${activeDrawer === 'industry' ? '1' : '0'}" title="生产工单、电网、热网与噪音">
                  <span>工单</span>
                  <span class="igs-camp-dock-badge" ${powerGridReport.overloaded ? 'data-tone="bad"' : (billsCount > 0 ? 'data-tone="accent"' : '')}>${powerGridReport.overloaded ? '!' : billsCount}</span>
                </button>
                ` : ''}
                ${(eraReport.currentEra >= 2 || registeredBpCount > 0 || activeDrawer === 'blueprints') ? `
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="blueprints" data-active="${activeDrawer === 'blueprints' ? '1' : '0'}" title="蓝图拟定与个人图鉴">
                  <span>蓝图</span>
                  <span class="igs-camp-dock-badge" ${registeredBpCount > 0 ? 'data-tone="accent"' : ''}>${registeredBpCount}</span>
                </button>
                ` : ''}
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="tech" data-active="${activeDrawer === 'tech' ? '1' : '0'}" title="科技研发">
                  <span>科技</span>
                  <span class="igs-camp-dock-badge" ${preview?.tech?.activeTechId ? 'data-tone="accent"' : ''}>${techUnlockedCount}</span>
                </button>
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="strategy" data-active="${activeDrawer === 'strategy' ? '1' : '0'}" title="载具前哨、聚落外交与大型工程">
                  <span>战略</span>
                  <span class="igs-camp-dock-badge" ${preview?.megaproject?.selectedId ? 'data-tone="good"' : (outpostCount > 0 ? 'data-tone="accent"' : '')}>E${eraReport.currentEra}</span>
                </button>
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="arsenal" data-active="${activeDrawer === 'arsenal' ? '1' : '0'}">
                  <span>制作</span>
                  <span class="igs-camp-dock-badge">${tacticalTotal}</span>
                </button>
              </div>
            `
            : '';

        const savedAnchorForRender = loadRealtimeAnchor(resolveRtScopeKey(lastView), getSafeLocalStorage());
        const curSlotsForRender = Number(clock?.totalSlots) || 0;
        const renderSubSlotRatio = latestRtAdvance?.active
            ? (latestRtAdvance.subSlotRatio || 0)
            : ((savedAnchorForRender && savedAnchorForRender.lastTotalSlots === curSlotsForRender)
                ? Math.min(0.999, Math.max(0, (Number(savedAnchorForRender.carriedSubSlotMs) || 0) / Math.max(1, rtDayMs / 4)))
                : 0);
        const clock24 = computeGameClock24h(clock, renderSubSlotRatio);
        const clockSpeedVal = Number.isInteger(Number(clock?.speed)) ? Number(clock.speed) : 1;
        const depotOpen = depotTab !== null;
        const { totalBays, busyBays } = depotOpen ? listCampRepairBays(camp, config) : {};
        const resPartition = partitionBottomBarResources(
            config.resources,
            INDUSTRY_RESOURCES_V2,
            eraReport.currentEra,
            camp.resources,
            depotOpen,
        );
        const isZeroPowerGrid = (Number(powerGridReport.capacityKw) || 0) <= 0 && (Number(powerGridReport.loadKw) || 0) <= 0;
        const thermalCovPct = Math.round((Number(thermalReport.overallCoverage) || 0) * 100);
        const depotMetrics = depotTab === 'stock' ? `
            <div class="igs-depot-metrics">
              <div class="igs-camp-chip" data-camp-metric="lead-vitals" data-tone="${leadVitalTier.tone}" title="营长体力 ${Math.round(leadVitals.stamina)} / 精力 ${Math.round(leadVitals.energy)}（${escapeHtml(leadVitalTier.label)}）">
                <span class="igs-chip-label">体/精</span>
                <span class="igs-chip-val">${Math.round(leadVitals.stamina)}/${Math.round(leadVitals.energy)}</span>
              </div>
              <button type="button" class="igs-camp-chip igs-camp-metric-btn" data-camp-metric="power-grid" data-zero-grid="${isZeroPowerGrid ? '1' : '0'}" data-tone="${powerGridReport.overloaded ? 'bad' : 'good'}" data-camp-action="toggle-drawer" data-drawer="industry" title="${isZeroPowerGrid ? '电网未接入' : `营地电网：发电 ${formatNumber(powerGridReport.capacityKw)}kW / 负载 ${formatNumber(powerGridReport.loadKw)}kW${powerGridReport.overloaded ? '（过载）' : ''}`}">
                <span class="igs-chip-label">电网</span>
                <span class="igs-chip-val">${formatStockInteger(powerGridReport.capacityKw)}/${formatStockInteger(powerGridReport.loadKw)}kW</span>
              </button>
              <button type="button" class="igs-camp-chip igs-camp-metric-btn" data-camp-metric="thermal" data-zero-grid="${isZeroPowerGrid ? '1' : '0'}" data-tone="${thermalReport.frostbiteRisk >= 0.35 ? 'bad' : 'accent'}" data-camp-action="toggle-drawer" data-drawer="industry" title="${escapeHtml(`${curWeather.name} ${Math.round(curWeather.ambientTemp)}°C · 供暖覆盖 ${thermalCovPct}%${isZeroPowerGrid ? ' · 电网未接入' : ''}`)}">
                <span class="igs-chip-label">温控</span>
                <span class="igs-chip-val">${thermalCovPct}%</span>
              </button>
              <button type="button" class="igs-camp-chip igs-camp-metric-btn" data-camp-metric="noise" data-tone="${noiseReport.noiseLevel >= 35 ? 'bad' : (noiseReport.noiseLevel >= 15 ? 'warn' : 'good')}" data-camp-action="toggle-drawer" data-drawer="industry" title="营地噪音 ${noiseReport.noiseLevel}（${escapeHtml(noiseReport.label)}）· 袭击压力 +${noiseReport.raidPressureBonus}">
                <span class="igs-chip-label">噪音</span>
                <span class="igs-chip-val">${noiseReport.noiseLevel}</span>
              </button>
            </div>` : '';
        const hoursSinceDawn = ((Number(clock24.hour) || 0) + (Number(clock24.minute) || 0) / 60 + 18) % 24;
        const dayRemainHours = Math.max(1, Math.min(24, Math.round(24 - hoursSinceDawn) || remainingSlotsToday * 6));
        const headerInitialTerrain = camp?.initialTerrain && typeof camp.initialTerrain === 'object' ? camp.initialTerrain : null;
        const headerTerrainTraits = Array.isArray(headerInitialTerrain?.traits) ? headerInitialTerrain.traits.filter(Boolean) : [];
        const headerTerrainTooltip = [
            headerInitialTerrain?.summary || '',
            headerTerrainTraits.length ? `特质加成：${headerTerrainTraits.join(' / ')}` : '',
        ].filter(Boolean).join(' · ');
        const headerTerrainBadgeHtml = headerInitialTerrain?.name
            ? `<span class="igs-camp-tag" data-tone="accent" data-camp-terrain-pill="${escapeHtml(headerInitialTerrain.terrainId || 'brick_kiln')}" title="${escapeHtml(headerTerrainTooltip)}">${escapeHtml(headerInitialTerrain.name)}</span>`
            : '';
        const preservedGuideOverlay = onboardingGuide?.isActive?.()
            ? (typeof el.querySelector === 'function'
                ? el.querySelector('[data-guide-root="1"]')
                : (Array.isArray(el.children) ? el.children.find((c) => c?.getAttribute?.('data-guide-root') === '1') : null))
            : null;
        if (preservedGuideOverlay && preservedGuideOverlay.parentNode === el && typeof el.removeChild === 'function') {
            el.removeChild(preservedGuideOverlay);
        }
        const advanceReason = leadAway ? '探险推进' : '营地休整';
        const advanceKey = `1:${advanceReason}`;
        const advanceArmed = threatAdvanceArmedKey === advanceKey || pendingRaidConfirmKey === advanceKey;
        const leadExp = activeExpeditions.find((e) => e.squad?.includes('lead')) || activeExpeditions[0];
        const endArmKey = `${remainingSlotsToday}:结束今日`;
        const hasPendingRaid = activeRaidsList.some((r) => r.status === 'pending');
        const endArmed = threatAdvanceArmedKey === endArmKey || pendingRaidConfirmKey === endArmKey;
        const endWarnAttr = (dockArrivedWarn || hasPendingRaid) ? ' data-threat-arrived-warn="1"' : '';
        const endRaidAttr = hasPendingRaid ? ' data-pending-raid-warn="1"' : '';
        const endWarnTitle = dockArrivedWarn ? '压境威胁已抵近防线，需二次确认'
            : (hasPendingRaid ? '未处置袭击跨日将按防线自动结算，需二次确认' : '');
        const controlsOpen = endArmed || dockRestArmed || el.querySelector?.('.igs-camp-tools')?.open;
        const controlsHtml = `
          <details class="igs-camp-tools" ${controlsOpen ? 'open' : ''}>
            <summary>营务</summary>
            <div class="igs-camp-tools-body">
              <strong>${escapeHtml(campTitle)}</strong>
              <div>
                  <span class="igs-clock-dial" data-live-clock-dial="1" style="--igs-dial-deg:${clock24.dialDeg}deg;" aria-hidden="true">
                    <span class="igs-clock-dial-hand"></span>
                  </span>
                  <span data-live-clock-hhmm="1">${escapeHtml(clock24.hhmm)}</span>
                  <div class="igs-clock-speed-bar" data-camp-speed-bar="1" role="group" aria-label="时钟流速控制">
                    <button type="button" class="igs-clock-speed-btn" data-camp-action="clock-speed" data-speed="0" data-active="${clockSpeedVal === 0 ? '1' : '0'}" title="暂停实时流速">0x</button>
                    <button type="button" class="igs-clock-speed-btn" data-camp-action="clock-speed" data-speed="1" data-active="${clockSpeedVal === 1 ? '1' : '0'}" title="标准流速">1x</button>
                    <button type="button" class="igs-clock-speed-btn" data-camp-action="clock-speed" data-speed="2" data-active="${clockSpeedVal === 2 ? '1' : '0'}" title="两倍流速">2x</button>
                    <button type="button" class="igs-clock-speed-btn igs-clock-milestone-btn" data-camp-action="clock-speed" data-milestone="1" title="一键推进至下一竣工、事件或跨日节点">下一节点</button>
                  </div>
                  <span class="igs-camp-era-pill" data-camp-era="${eraReport.currentEra}" title="${escapeHtml(`${eraReport.eraDef?.name || '残火求生'}（${eraReport.progressPct}%）`)}">纪元 ${['', 'I', 'II', 'III', 'IV'][eraReport.currentEra] || eraReport.currentEra} · ${escapeHtml(eraReport.eraDef?.name || '残火求生')}${zeitgeistMod.routeId ? ` · ${escapeHtml(zeitgeistMod.routeName)}` : ''}</span>
                  ${headerTerrainBadgeHtml}
                  <span class="igs-camp-explore-tag" data-busy="${isExploreBusy ? '1' : '0'}">${isRecovery ? '局势待定' : (isExploreBusy ? '探索中' : '营地运转')}</span>
                  ${allPendingSpecialEvents.length ? `<span class="igs-tab-event-dot" data-pending-events="${allPendingSpecialEvents.length}" aria-label="有待处理营地事件"></span><span class="igs-tab-count igs-tab-event-badge">${escapeHtml(pendingEventDeadlineText)}</span>` : ''}
                  ${typeof onOpenHeroBag === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-hero-bag" title="打开主角随身背包与统一战备袋">背包</button>' : ''}
                  ${typeof onOpenHeroDeck === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-hero-deck" title="打开主角人物状态与卡组构筑">构筑</button>' : ''}
                  ${typeof onOpenReader === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-story-archive" title="浏览过往剧情目录">剧情</button>' : ''}
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close">${primaryMode ? '返回酒馆' : '关闭'}</button>
              </div>
              <div>
                ${leadAway ? (leadExp ? `<button type="button" data-camp-action="header-command-expedition" data-exp-id="${escapeHtml(leadExp.expId)}">探险现场</button>` : '<button type="button" data-camp-action="switch-tab" data-tab="expedition">查看探险</button>') : `
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="clock-advance" data-steps="${remainingSlotsToday}" data-reason="结束今日"${endWarnAttr}${endRaidAttr}${endWarnTitle ? ` title="${escapeHtml(endWarnTitle)}"` : ''}>${endArmed ? '确认' : ''}结束今日 (+${dayRemainHours}h)</button>
                `}
              </div>
              ${dockHtml}
            </div>
          </details>`;
        const campHud = `
          <header class="igs-ledger" aria-label="营地总账">
            <div class="igs-core-stock" data-t2-collapsed-era1="${resPartition.hideIndustrial ? '1' : '0'}">${resourceChips}</div>
            <span class="igs-ledger-sep" aria-hidden="true"></span>
            <div class="igs-core-stats">
              <div class="igs-ledger-item" data-camp-metric="morale" data-collapse-grace="${collapseGrace ? '1' : '0'}"${collapseGrace ? ` title="${escapeHtml(collapseGrace.urgentText)}"` : ''}>
                <span class="igs-chip-label">士气</span>
                <span class="igs-chip-val">${morale}</span>
                <span class="igs-camp-morale-bar"><span class="igs-camp-morale-fill" data-tier="${moraleTier}" style="width:${morale}%"></span></span>
                ${collapseGrace ? `<span class="igs-chip-collapse-tag" data-camp-morale-grace-tag="1">${escapeHtml(collapseGrace.hudBadge)}</span>` : ''}
              </div>
              <button type="button" class="igs-ledger-item" data-camp-metric="order" data-critical="${order < 60 ? '1' : '0'}"
                data-camp-action="toggle-drawer" data-drawer="quests" aria-expanded="${activeDrawer === 'quests'}">
                <span class="igs-chip-label">秩序</span><span class="igs-chip-val">${order}</span>
              </button>
              <div class="igs-ledger-item" data-camp-metric="defense">
                <span class="igs-chip-label">防线</span>
                <span class="igs-chip-val">${formatStockInteger(camp.defense)}</span>
              </div>
              <div class="igs-ledger-item" data-camp-metric="beds">
                <span class="igs-chip-label">床位</span>
                <span class="igs-chip-val">${camp.memberCount}/${camp.beds}</span>
              </div>
              <button type="button" data-camp-action="toggle-t2-resources" aria-haspopup="dialog" data-expanded="${depotOpen ? '1' : '0'}" aria-expanded="${depotOpen}">仓库</button>
            </div>
          </header>
          <div class="igs-depot" ${depotOpen ? '' : 'hidden'}>
            <section class="igs-depot-window" role="dialog" aria-modal="true" aria-label="仓库">
              <div class="igs-depot-head">
                <button type="button" data-camp-action="close-depot" aria-label="返回营地">${RECORD_ICONS.back}</button>
                <div role="tablist" aria-label="仓库分类">
                  ${[['gear', `装备 <small>${forgedGear.length}</small>`], ['stock', '物资']].map(([id, label]) => `
                    <button type="button" id="igs-depot-tab-${id}" role="tab" aria-selected="${depotTab === id}"
                      aria-controls="igs-depot-${id}" tabindex="${depotTab === id ? 0 : -1}"
                      data-camp-action="depot-tab" data-depot-tab="${id}">${label}</button>`).join('')}
                </div>
                <span class="igs-depot-bays">${totalBays ? `维修点 <span aria-hidden="true">${'◆'.repeat(busyBays)}${'◇'.repeat(Math.max(0, totalBays - busyBays))}</span> ${busyBays}/${totalBays}` : '无维修点'}</span>
              </div>
              <div class="igs-depot-page igs-depot-equipment" role="tabpanel" id="igs-depot-gear" aria-labelledby="igs-depot-tab-gear" ${depotTab === 'gear' ? '' : 'hidden'}>
                ${depotTab === 'gear' ? renderDepotGearHtml(camp, config, forgedGear) : ''}
              </div>
              <div class="igs-depot-page" role="tabpanel" id="igs-depot-stock" aria-labelledby="igs-depot-tab-stock" ${depotTab === 'stock' ? '' : 'hidden'}>
                ${depotTab === 'stock' ? renderDepotStockHtml(camp,
                    [...resPartition.baseResources, ...resPartition.industrialResources], dailyNet, depotMetrics) : ''}
              </div>
            </section>
          </div>
          <div class="igs-camp-header-actions igs-command-desk">
              <div class="igs-command-time" data-live-clock-chronometer="1" data-running="${realtimeInfo.active ? '1' : '0'}" data-phase="${escapeHtml(clock24.phaseKey)}" title="${realtimeInfo.active ? '存在进行中的工程/作业：现实时间正在同步推动游戏时钟与每日补给消耗，全部完工后自动停表' : '当前无进行中作业，时钟暂停；开启施工、侦查或建筑作业时，现实时间将同步推进游戏时钟'}">
                DAY ${String(clock24.day).padStart(2, '0')} · <span data-live-clock-phase="1">${escapeHtml(clock24.phaseLabel || slotName)}</span>
              </div>
              <div class="igs-phase-track">
                ${['晨', '昼', '昏', '夜'].map((phase, i) => `<span data-phase="${i === slotIdx ? 'current' : (i < slotIdx ? 'past' : 'future')}">${phase}</span>`).join('')}
              </div>
              ${nextNode ? `<div class="igs-next-crisis">距「${escapeHtml(nextNode.title)}」<span>${nextNode.day - curDayNum} 日</span></div>` : ''}
              <button type="button" class="igs-advance" data-camp-action="clock-advance" data-steps="1"
                data-reason="${advanceReason}" ${leadAway ? 'data-expedition-advance="1"' : ''} ${dockArrivedWarn ? 'data-threat-arrived-warn="1"' : ''}
                title="${dockArrivedWarn ? '压境威胁已抵近防线，需二次点击确认' : '推进 6 小时'}">${advanceArmed ? '确认推进' : '推进时段'}${leadAway ? '<small>探险中</small>' : ''}</button>
          </div>
          <nav class="igs-camp-orders" aria-label="营地指令">
            <button type="button" data-camp-action="switch-tab" data-tab="build" data-camp-tab-mode="oil" data-active="${mapViewMode === 'oil' ? '1' : '0'}" aria-pressed="${mapViewMode === 'oil'}">营地</button>
            <button type="button" data-camp-action="build-on-map" data-camp-tab-mode="desk" data-active="${mapViewMode === 'desk' ? '1' : '0'}" aria-pressed="${mapViewMode === 'desk'}">建造</button>
            <button type="button" class="igs-camp-tab" data-camp-action="switch-tab" data-tab="expedition" data-active="0">探索</button>
            <button type="button" data-camp-action="toggle-drawer" data-drawer="arsenal" data-active="${['arsenal', 'strategy', 'threat'].includes(activeDrawer) ? '1' : '0'}">制作·商路</button>
            <button type="button" data-camp-action="toggle-drawer" data-drawer="tech" data-active="${activeDrawer === 'tech' ? '1' : '0'}">发展</button>
            <button type="button" class="igs-camp-tab" data-camp-action="switch-tab" data-tab="survivors" data-active="0">关系</button>
          </nav>`;
        const depotPage = depotOpen && el.querySelector(`#igs-depot-${depotTab}`);
        const depotScroll = depotPage && depotPage.querySelector('.igs-depot-grid')?.scrollTop;
        const pageScroll = depotPage && depotPage.scrollTop;
        const previousInput = el.querySelector('[data-camp-interact-topic]');
        const editing = previousInput && doc()?.activeElement === previousInput;
        const securityScroll = activeDrawer === 'quests' && el.querySelector('[data-drawer-tab="quests"] .igs-camp-detail-scroll')?.scrollTop;
        el.innerHTML = `
          <div class="igs-camp-shell" data-command-mode="${command ? threatHud.responseMode : ''}" data-camp-day="${clock.day}" data-camp-slot="${slotIdx}" data-view-mode="${activeTab === 'build' ? mapViewMode : 'oil'}" data-page="${escapeHtml(activeTab)}">
            ${activeTab === 'build' ? campHud : ''}
            ${activeTab === 'expedition' || command ? '' : controlsHtml}
            ${activeTab === 'survivors' ? '<button class="igs-hub-back" type="button" data-camp-action="switch-tab" data-tab="build" data-camp-tab-mode="oil">返回营地</button>' : ''}
            ${mainBodyHtml}

            ${interactModalHtml}
            ${activeHandlingEvent
                ? `<div class="igs-camp-interact-backdrop">${renderEventTransitionHtml('前往中…')}</div>`
                : specialEventModalHtml}
            ${threatArrivalModalHtml}
            ${cornerstoneModalHtml}
            ${fullMoonModalHtml}
            ${clueNoticeModalHtml}
            ${regionDiscoveryModalHtml}
            ${dailySettleModalHtml}
            ${deathFarewellModalHtml}
            ${storyArchiveOpen ? '' : gameOverModalHtml}
            ${storyArchiveModalHtml}

            <div class="igs-camp-toast" data-camp-toast data-tone="${escapeHtml(activeToast?.tone || 'info')}" data-show="${activeToast ? '1' : '0'}">${escapeHtml(activeToast?.message || '')}</div>
          </div>
        `;
        restorePendingActions(el);

        if (interactModalHtml) {
            const log = el.querySelector('[data-camp-npc-chat]');
            if (log) log.scrollTop = log.scrollHeight;
            if (editing) {
                const input = el.querySelector('[data-camp-interact-topic]');
                input?.focus({ preventScroll: true });
                input?.setSelectionRange(previousInput.selectionStart, previousInput.selectionEnd);
            }
        }
        if (securityScroll && activeTab === 'build') {
            el.querySelector('[data-drawer-tab="quests"] .igs-camp-detail-scroll').scrollTop = securityScroll;
        }
        if (depotOpen && activeTab === 'build') {
            el.querySelector('[data-depot-tab][aria-selected="true"]').focus({ preventScroll: true });
            if (pageScroll) el.querySelector(`#igs-depot-${depotTab}`).scrollTop = pageScroll;
            if (depotScroll) el.querySelector(`#igs-depot-${depotTab} .igs-depot-grid`).scrollTop = depotScroll;
        }
        if (survivalBgCache) {
            survivalBgCache.hydrateContainer(el);
        }

        if (isOpen && activeTab === 'build') {
            const stage = el.querySelector('[data-camp-ring-stage]');
            if (stage) {
                stage.setAttribute('data-cam-3d', camp3d.isCamera3d() ? '1' : '0');
                roaming.start(stage);
            }
            const scroller = el.querySelector('[data-camp-map-scroller]');
            if (scroller) {
                const syncPan = () => {
                    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
                    if (maxScroll > 4) scroller.scrollLeft = Math.round(maxScroll * mapPanRatio);
                };
                syncPan();
                if (typeof global?.requestAnimationFrame === 'function') global.requestAnimationFrame(syncPan);
                scroller.addEventListener('scroll', () => {
                    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
                    if (maxScroll > 4) mapPanRatio = Math.max(0, Math.min(1, scroller.scrollLeft / maxScroll));
                }, { passive: true });
                let dragStartX = 0;
                let dragStartLeft = 0;
                let dragging = false;
                scroller.addEventListener('pointerdown', (ev) => {
                    if (ev.pointerType === 'touch' || ev.button !== 0) return;
                    if (scroller.scrollWidth - scroller.clientWidth <= 4) return;
                    if (ev.target?.closest?.('button, [data-camp-action]')) return;
                    dragging = true;
                    dragStartX = ev.clientX;
                    dragStartLeft = scroller.scrollLeft;
                    scroller.setAttribute('data-dragging', '1');
                });
                scroller.addEventListener('pointermove', (ev) => {
                    if (!dragging) return;
                    scroller.scrollLeft = dragStartLeft - (ev.clientX - dragStartX);
                });
                const endDrag = () => {
                    if (!dragging) return;
                    dragging = false;
                    scroller.removeAttribute('data-dragging');
                };
                scroller.addEventListener('pointerup', endDrag);
                scroller.addEventListener('pointercancel', endDrag);
                scroller.addEventListener('pointerleave', endDrag);
            }
        } else {
            roaming.stop();
        }
        if (isOpen) {
            camp3d.attach(el);
            hydrateKitbashImages(el, customRegistry, blueprintDraftState?.blueprint || null);
            if (preservedGuideOverlay && onboardingGuide?.isActive?.()) {
                if (preservedGuideOverlay.parentNode !== el && typeof el.appendChild === 'function') {
                    el.appendChild(preservedGuideOverlay);
                }
                onboardingGuide.reposition?.();
            } else {
                maybeAutoStartOnboardingGuide(lastView);
            }
        } else {
            camp3d.detach();
        }
    }

    function isCampUnlockedFromView(view = lastView) {
        if (!view || view.ok !== true) return false;
        const preview = view.preview || view.authoritative || null;
        if (!preview) return false;
        return getCampUnlockStatus(preview).unlocked === true;
    }

    function updateLauncherBadge() {
        // 随已有回放刷新懒挂载；读取失败不撤掉本聊天已解锁的入口。
        if (!launcher && autoAttachCampLauncher && isCampUnlockedFromView()) {
            mountLauncher();
            return;
        }
        if (!launcher) return;
        const unlocked = lastView?.ok ? isCampUnlockedFromView() : launcher.dataset.campUnlocked === '1';
        launcher.style.display = unlocked ? '' : 'none';
        launcher.setAttribute('data-camp-unlocked', unlocked ? '1' : '0');
        launcher.setAttribute('data-panel-open', isOpen ? '1' : '0');
        const badge = launcher.querySelector('[data-camp-launcher-badge]');
        if (!badge) return;
        const count = filterReversibleCampPendingItems(lastView?.pendingItems).length;
        if (unlocked && count > 0) {
            badge.textContent = `${count}`;
            badge.style.display = '';
        } else {
            badge.textContent = '';
            badge.style.display = 'none';
        }
    }

    function mountLauncher(container = null) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const d = doc();
        if (!d) return { ok: false, reason: 'no-document' };
        ensureStyle(d);
        const host = container || d.body;
        if (!host) return { ok: false, reason: 'no-mount-target' };
        if (launcher && launcher.parentNode) launcher.parentNode.removeChild(launcher);
        launcher = d.createElement('button');
        launcher.type = 'button';
        launcher.id = CAMP_LAUNCHER_ID;
        launcher.setAttribute('data-survival-camp-launcher', '1');
        launcher.style.display = 'none';
        launcher.setAttribute('data-camp-unlocked', '0');
        launcher.style.background = 'rgba(26, 26, 26, .94)';
        launcher.style.color = '#eceae4';
        launcher.innerHTML = `${shelterCrestImg(20, 'igs-camp-hud-art')}<span>回营</span><span class="igs-camp-launcher-badge" data-camp-launcher-badge style="display:none"></span>`;
        launcher.addEventListener('click', () => { void toggle({ primaryMode: true }); });
        host.appendChild(launcher);
        updateLauncherBadge();
        if (!lastView) void refresh().catch(() => {});
        return { ok: true, element: launcher };
    }

    async function refresh(refreshOptions = {}, beforePublish = null) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const seq = ++refreshSeq;
        if (typeof replayCampWithDrafts !== 'function') {
            lastView = { ok: false, reason: 'replay-provider-missing' };
            if (isOpen) renderCurrentView();
            updateLauncherBadge();
            return lastView;
        }
        const mergedOpts = { ...stickyReplayOptions, ...(refreshOptions && typeof refreshOptions === 'object' ? refreshOptions : {}) };
        const replayed = await replayCampWithDrafts(mergedOpts);
        const view = beforePublish && !destroyed ? await beforePublish(replayed) : replayed;
        if (destroyed || seq !== refreshSeq) return view;
        const prevCleared = Boolean(lastView?.preview?.milestones?.fullMoonCleared);
        const nowCleared = Boolean(view?.preview?.milestones?.fullMoonCleared);
        const prevScopeKey = lastView?.preview ? resolveRtScopeKey(lastView) : '';
        const nextScopeKey = view?.preview ? resolveRtScopeKey(view) : '';
        if (prevScopeKey && nextScopeKey && prevScopeKey !== nextScopeKey) {
            selectedDeputyId = null;
            latestRtAdvance = null;
            offlineCatchupBanner = '';
            resolvedEventOutcome = null;
            pendingOutcomeModals = [];
            activeEventModalId = null;
            activeHandlingEvent = null;
            activeEventAutoPopped = false;
            pendingOpenEventModalId = null;
            seenAutoResolvedEvents = null;
            seenExpiredEvents = null;
            shownUnhandledOutcomeEventIds.clear();
            for (const tid of Array.from(activeEventPinTaskIds)) {
                roaming.releaseTask(tid);
            }
            activeEventPinTaskIds.clear();
            autoShownEventKeys.clear();
            dismissedThreatModalKeys.clear();
            perceptionKeys.clear();
            commandDesk = null;
            manualThreatModalOpen = false;
            lastQuickCompletedExp = null;
            activeDailyReportState = null;
            activeDeathFarewell = null;
            activeClueNotice = null;
            activeRegionDiscoveryModal = null;
            fullMoonModalOpen = false;
            lastRecruitCheckBySurvivorId.clear();
            fullMoonAutoShown = false;
        } else if (lastView?.preview && view?.preview && prevScopeKey === nextScopeKey) {
            // 亲自迎战与战斗型压境威胁回执：同作用域内由未结算转为战斗结算时入队弹战报，
            // 首次加载/换聊天不回放历史记录；已有弹层时入队依次展示而非降级 toast。
            const prevRaids = lastView.preview.raids?.byId || {};
            for (const raid of Object.values(view.preview.raids?.byId || {})) {
                if (raid?.status !== 'resolved' || raid.mode !== 'fight-in-person') continue;
                if (prevRaids[raid.id]?.status !== 'in-combat') continue;
                enqueueOutcomeModal(buildRaidOutcomeModal(raid));
            }
            const prevThreatResId = lastView.preview.threat?.lastResolution?.id || null;
            const nextThreatRes = view.preview.threat?.lastResolution || null;
            if (
                nextThreatRes?.id
                && nextThreatRes.id !== prevThreatResId
                && (nextThreatRes.mode === 'combat-victory' || nextThreatRes.mode === 'combat-defeat')
            ) {
                enqueueOutcomeModal(buildThreatOutcomeModal(
                    nextThreatRes,
                    nextThreatRes.mode === 'combat-victory' ? '亲率迎战' : '迎战失利',
                ));
            }
        }
        lastView = view;
        if (lastView && !prevCleared && nowCleared && !fullMoonAutoShown && isOpen) {
            fullMoonAutoShown = true;
            fullMoonModalOpen = true;
        }
        syncExpeditionTrackers(view);
        if (isOpen && view?.ok === true && !isCampUnlockedFromView(view) && refreshOptions.allowLocked !== true) {
            close();
            updateLauncherBadge();
            return view;
        }
        if (isOpen && view?.preview) {
            await resolveSurvivorPortraits(view.preview);
        }
        if (isOpen && typeof getHeroInventory === 'function') {
            try { cachedHeroInventory = await getHeroInventory(); } catch { /* ignore */ }
        }
        if (isOpen) renderCurrentView();
        updateLauncherBadge();
        if (isOpen && view?.ok === true && view.preview?.camp?.established !== false) {
            void maybeDeployPreparedEvent(view).catch(() => {});
            triggerSilentEventPrefetch(view);
            syncDynamicRoamerChatter(view);
            scheduleSpecialEventPregen(view);
        }
        return view;
    }

    async function open(openOptions = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const el = ensureMounted();
        if (!el) return { ok: false, reason: 'document-unavailable' };
        if (openOptions.lotId) {
            selectedLotId = String(openOptions.lotId);
            activeDrawer = 'lot';
        } else {
            activeDrawer = null;
        }
        selectedDeputyId = null;
        activeTab = String(openOptions.tab || 'build');
        depotTab = null;
        if (openOptions.viewMode === 'desk' || openOptions.viewMode === 'oil') {
            mapViewMode = openOptions.viewMode;
        } else if (!isOpen) {
            mapViewMode = 'oil';
        }
        if (openOptions.primaryMode !== undefined) primaryMode = Boolean(openOptions.primaryMode);
        if (openOptions.outcomeModal && typeof openOptions.outcomeModal === 'object') {
            activeEventModalId = null;
            pendingOpenEventModalId = null;
            if (openOptions.outcomeModal.eventId) {
                shownUnhandledOutcomeEventIds.add(String(openOptions.outcomeModal.eventId));
            }
            resolvedEventOutcome = { ...openOptions.outcomeModal };
        }
        if (openOptions && typeof openOptions === 'object') {
            stickyReplayOptions = {};
            if (openOptions.config) stickyReplayOptions.config = openOptions.config;
            if (openOptions.cardOverride) stickyReplayOptions.cardOverride = openOptions.cardOverride;
            if (openOptions.handlers) stickyReplayOptions.handlers = openOptions.handlers;
        }
        if (openOptions.allowLocked !== true) {
            const preCheck = await refresh(openOptions);
            if (destroyed || preCheck?.reason === 'scope-changed') return preCheck;
            if (preCheck && preCheck.ok === true) {
                const unlock = getCampUnlockStatus(preCheck.preview || preCheck.authoritative);
                if (!unlock.unlocked) {
                    close();
                    const reasonMsg = !unlock.started
                        ? '尚未开局，请先在开场白设定主角并开始序章'
                        : (!unlock.hasCompanion && !unlock.hasBase
                            ? '据点尚未解锁：请先在全屏 IGS 序章中找到至少 1 名同伴并完成寻找根据地'
                            : (!unlock.hasCompanion
                                ? '据点尚未解锁：候选根据地已选定，还须先找到至少 1 名同伴'
                                : '据点尚未解锁：同伴已入队，请继续完成寻找根据地任务'));
                    try { global?.toastr?.info?.(reasonMsg, '据点建设尚未解锁'); } catch { /* ignore */ }
                    if (unlock.started && typeof onOpenReader === 'function' && openOptions.redirectToReader !== false) {
                        void Promise.resolve(onOpenReader({ mode: 'web' })).catch(() => {});
                    }
                    return { ok: false, reason: 'camp-locked', unlock, message: reasonMsg };
                }
            }
        }
        isOpen = true;
        el.setAttribute('data-open', '1');
        el.setAttribute('data-primary', primaryMode ? '1' : '0');
        try { doc()?.documentElement?.setAttribute?.('data-camp-panel-open', '1'); } catch { /* ignore */ }
        if (launcher) launcher.setAttribute('data-panel-open', '1');
        startRtHeartbeat();
        if (
            (lastView?.snapshot?.status === 'busy' || lastView?.snapshot?.status === 'preparing')
            && !storyTurnInFlight
            && !turnComposer?.isSubmitting?.()
            && typeof logicalSource?.read === 'function'
        ) {
            await logicalSource.read({ force: true }).catch(() => {});
        }
        return refresh(openOptions);
    }

    function close() {
        passives?.dismiss();
        isOpen = false;
        activeHandlingEvent = null;
        interactState = null;
        storyArchiveOpen = false;
        highlightedBuildId = null;
        disarmPendingRaidConfirm();
        disarmThreatAdvance();
        stopRtHeartbeat();
        if (eventPregenTimer != null) {
            clearTimeout(eventPregenTimer);
            eventPregenTimer = null;
        }
        roaming.stop();
        camp3d.detach();
        if (root) root.setAttribute('data-open', '0');
        try { doc()?.documentElement?.removeAttribute?.('data-camp-panel-open'); } catch { /* ignore */ }
        if (launcher) launcher.setAttribute('data-panel-open', '0');
        return { ok: true };
    }

    async function toggle(openOptions = {}) {
        return isOpen ? close() : open(openOptions);
    }

    function getState() {
        return {
            open: isOpen,
            primaryMode,
            activeTab,
            mapViewMode,
            selectedLotId,
            pendingCount: lastView?.pendingItems?.length || 0,
            day: lastView?.preview?.clock?.day ?? null,
            slotIndex: lastView?.preview?.clock?.slotIndex ?? null,
            morale: lastView?.preview?.camp?.morale ?? null,
            lastView,
        };
    }

    if (logicalSource && typeof logicalSource.subscribe === 'function') {
        offSource = logicalSource.subscribe(() => {
            if (!destroyed) void refresh();
        });
    }
    if (draftsStore && typeof draftsStore.subscribe === 'function') {
        offDrafts = draftsStore.subscribe(() => {
            if (draftWrites) draftChanged = true;
            else if (!destroyed) void refresh();
        });
    }
    if (eventDirector && typeof eventDirector.subscribe === 'function') {
        offDirector = eventDirector.subscribe((st) => {
            if (destroyed || !isOpen) return;
            if (st && !st.inFlight && st.readyCount > 0 && lastView?.ok) {
                void maybeDeployPreparedEvent(lastView).finally(() => {
                    if (!destroyed && isOpen && lastView?.ok) {
                        scheduleSpecialEventPregen(lastView);
                    }
                }).catch(() => {});
            }
        });
    }
    if (chatterDirector && typeof chatterDirector.subscribe === 'function') {
        offChatter = chatterDirector.subscribe((pool) => {
            if (destroyed || !pool) return;
            roaming.setChatterPool(pool);
        });
    }
    if (segmentRunner && typeof segmentRunner.subscribe === 'function') {
        offSegmentRunner = segmentRunner.subscribe(() => {
            if (!destroyed && isOpen) {
                flushPendingOpenEventModal();
                renderCurrentView();
            }
        });
    }
    if (eventRunner && typeof eventRunner.subscribe === 'function') {
        offEventRunner = eventRunner.subscribe(() => {
            if (!destroyed && isOpen) {
                flushPendingOpenEventModal();
                renderCurrentView();
            }
        });
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        isOpen = false;
        stopRtHeartbeat();
        if (eventPregenTimer != null) {
            clearTimeout(eventPregenTimer);
            eventPregenTimer = null;
        }
        interactState = null;
        activeEventModalId = null;
        activeEventAutoPopped = false;
        pendingOpenEventModalId = null;
        activeEventPinTaskIds.clear();
        shownUnhandledOutcomeEventIds.clear();
        autoShownEventKeys.clear();
        dismissedThreatModalKeys.clear();
        commandDesk = null;
        perceptionKeys.clear();
        manualThreatModalOpen = false;
        lastQuickCompletedExp = null;
        resolvedEventOutcome = null;
        pendingOutcomeModals = [];
        highlightedBuildId = null;
        disarmPendingRaidConfirm();
        disarmThreatAdvance();
        activeLeadBuildingUseTaskId = null;
        activeLeadEventLockTaskId = null;
        activeCornerstoneOrderId = null;
        activeRegionDiscoveryModal = null;
        fullMoonModalOpen = false;
        clearActiveStampTimers();
        onboardingGuide?.destroy?.();
        onboardingGuide = null;
        lastRecruitCheckBySurvivorId.clear();
        for (const expId of Array.from(delegatedTimers.keys())) clearDelegatedTimer(expId);
        roaming.destroy();
        try { doc()?.documentElement?.removeAttribute?.('data-camp-panel-open'); } catch { /* ignore */ }
        camp3d.destroy();
        if (toastTimer != null) clearTimeout(toastTimer);
        activeToast = null;
        if (typeof offSource === 'function') { try { offSource(); } catch { /* ignore */ } }
        if (typeof offDrafts === 'function') { try { offDrafts(); } catch { /* ignore */ } }
        if (typeof offDirector === 'function') { try { offDirector(); } catch { /* ignore */ } }
        if (typeof offChatter === 'function') { try { offChatter(); } catch { /* ignore */ } }
        if (typeof offSegmentRunner === 'function') { try { offSegmentRunner(); } catch { /* ignore */ } }
        if (typeof offEventRunner === 'function') { try { offEventRunner(); } catch { /* ignore */ } }
        if (windowKeydownBound && global && typeof global.removeEventListener === 'function') {
            global.removeEventListener('keydown', handleWindowKeydownCapture, true);
            windowKeydownBound = false;
        }
        if (root) {
            root.removeEventListener('click', handleClick);
            root.removeEventListener('input', handleInput);
            root.removeEventListener('change', handleInput);
            root.removeEventListener('keydown', handleKeydown);
            passives.destroy();
            root.remove();
            root = null;
        }
        if (launcher) {
            launcher.remove();
            launcher = null;
        }
        panelStyle?.remove();
        panelStyle = null;
    }

    function showEventOutcomeModal(payload) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (payload && typeof payload === 'object') {
            activeEventModalId = null;
            resolvedEventOutcome = { ...payload };
        } else {
            resolvedEventOutcome = null;
            pendingOutcomeModals = [];
        }
        if (isOpen) renderCurrentView();
        return { ok: true, visible: Boolean(resolvedEventOutcome), campOpen: isOpen };
    }

    return {
        open,
        close,
        toggle,
        refresh,
        showToast,
        mountLauncher,
        resetLauncher() {
            refreshSeq += 1;
            if (launcher) {
                launcher.dataset.campUnlocked = '0';
                launcher.style.display = 'none';
            }
        },
        showEventOutcomeModal,
        getProtagonistBusyLock,
        markExpeditionCommandSubmitted,
        markExpeditionTurnReady,
        getState,
        destroy,
    };
}
