// 生存版营地面板 UI（计划第 12 节）：
// - 俯视环形地形底图 + 建筑厚涂立牌 + 地块详情（建造/升级/取消/派工） + 资源与士气 HUD + 待提交操作列表；
// - 全部采用正规 WebP 游戏美术素材，零 SVG 简笔画；
// - 遵循纯程序即时部署原则（2026-11-25 助手裁决）：
//   面板基于「已发布血统 + surv-drafts 本地草稿」叠加态实时渲染，所有操作写草稿即刻重算生效，
//   不触发酒馆 AI、绝不被探索 busy 阻塞；下次派遣探索时自动打包进 <surv-turn> 归档。

import { readMorale } from '../../survival/morale.js';
import {
    abilityEfficiencyMultiplier,
    applyBuildStart,
    applyBuildUpgrade,
    getBuildingDefsMap,
    getCampUnlockStatus,
    getResourceDefsMap,
    recomputeCampDerived,
} from '../../survival/camp-engine.js';
import { EDICT_VITALS_MODIFIERS } from '../../survival/day-settle.js';
import {
    assessInteractionOutlook,
    buildDeepInteractionPrompt,
    buildQuickGreeting,
} from '../../survival/camp-interaction.js';
import { recallChroniclesForNpc, sortChroniclesChronologically } from '../../survival/camp-chronicles.js';
import { buildSpecialEventPrompt, getEventChoices, listActiveSpecialEvents } from '../../survival/camp-events.js';
import { buildEventSpawnOp } from '../../survival/camp-event-director.js';
import { CAMP_CRAFT_RECIPES, canCraftRecipe, resolveRecipeCost } from '../../survival/camp-arsenal.js';
import { getCornerstoneDefs, hasCornerstone, listActiveOrders } from '../../survival/camp-orders.js';
import { deriveNpcBehaviorProfile, getEventBehaviorSpec } from '../../survival/camp-npc-autonomy.js';
import { buildLedExpeditionDepartPrompt } from '../../survival/expedition-planner.js';
import { getNextBondMilestone, resolveCampResourceId } from '../../survival/survivor-engine.js';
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
import {
    buildNpcThreatCluePromptBlock,
    COUNTER_PREP_CATALOG,
    ensureActiveThreat,
    getThreatActionLabels,
    getThreatHudView,
    listZoneThreatTraces,
} from '../../survival/threat-intel-engine.js';
import { buildContextualFallbackChatterPool } from '../../survival/camp-chatter-director.js';
import { buildCombatTacticalPackage, evaluateThreatReadiness, previewThreatAutoDefense } from '../../survival/tactical-check-engine.js';
import { previewCampSkillCheck, resolveProtagonistStatScore } from '../../survival/camp-skill-check.js';
import {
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
    listActiveQuests,
    listUnlockedQuestDestinations,
    listZoneClueMarkers,
    pickRecommendedQuestArchetype,
} from '../../survival/quest-chain-engine.js';
import {
    CROP_CATALOG,
    getCropDef,
    getLivestockDef,
    LIVESTOCK_CATALOG,
    listHomesteadForZone,
} from '../../survival/homestead-engine.js';
import { deriveActiveSystemQuest } from './survival-igs-hud.js';
import {
    buildingArtImg,
    expeditionIconImg,
    getDestinationBgSpec,
    getEmotionArtUrl,
    getOutcomeIllustrationSpec,
    resourceArtImg,
    shelterCrestImg,
    tileArtImg,
    uiArtImg,
} from './camp-panel-icons.js';
import { computeIsoLayout, renderRingMapHtml } from './camp-panel-map.js';
import { collectActiveExpeditionMemberIds, createCampRoamingController } from './camp-roaming.js';
import { createCamp3dController } from './camp-3d-atmosphere.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID, CAMP_PANEL_STYLE_ID } from './camp-panel-style.js';

const ABILITY_LABEL = Object.freeze({
    str: '力量',
    dex: '敏捷',
    con: '体质',
    int: '智力',
    wis: '感知',
    cha: '魅力',
});

export const OUTCOME_RES_LABEL = Object.freeze({
    food: '口粮',
    water: '净水',
    wood: '木材',
    scrap: '废铁',
    medicine: '药品',
    meds: '药品',
    fuel: '燃料',
    ammo: '弹药',
    power: '电力',
});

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
        const slots = Number(lvDef.workerSlots) || 0;
        const workers = Array.isArray(lot.workers) ? lot.workers.length : 0;
        if (slots > 0 && workers === 0) {
            notes.push(`${bName}空岗停转`);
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

// Wave 2：库存值统一四舍五入为干净整数，消除碎小数与 -0
export function formatStockInteger(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    const rounded = Math.round(num);
    return String(Object.is(rounded, -0) ? 0 : rounded);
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
                netDiffs.push({
                    resId,
                    name: resNameMap.get(resId) || resId,
                    diff,
                    text: `${resNameMap.get(resId) || resId} ${formatDailyDelta(diff, { withUnit: true })}`,
                });
            }
        }
        const netSummaryItems = orderedResIds
            .slice(0, 4)
            .map((resId) => ({
                resId,
                name: resNameMap.get(resId) || resId,
                val: Number(dailyNet[resId]) || 0,
                text: `${resNameMap.get(resId) || resId} ${formatDailyDelta(Number(dailyNet[resId]) || 0, { withUnit: true })}`,
            }));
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

// 伤势百分比分档（P93：不再把 64%/93%/100% 统称“轻伤”）
export function describeInjuryTier(injuryPct) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(injuryPct) || 0)));
    if (pct <= 0) return { id: 'healthy', label: '', tone: 'good', pct: 0 };
    if (pct < 30) return { id: 'light', label: '轻伤', tone: 'warn', pct };
    if (pct < 60) return { id: 'moderate', label: '中伤', tone: 'warn', pct };
    if (pct < 85) return { id: 'severe', label: '重伤', tone: 'bad', pct };
    if (pct < 100) return { id: 'critical', label: '濒危', tone: 'bad', pct };
    return { id: 'fatal', label: '致命', tone: 'bad', pct: 100 };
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
        for (const [resId, amt] of Object.entries(lvDef.upkeep || {})) {
            if (Object.prototype.hasOwnProperty.call(net, resId)) {
                net[resId] -= Number(amt) || 0;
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
export function formatPendingOpLabel(op, config) {
    const bDefs = getBuildingDefsMap(config);
    const lotLabel = (lotId) => config?.lots?.find((l) => l.id === lotId)?.label || lotId;
    const bName = (bId) => bDefs.get(bId)?.name || bId;
    if (!op || typeof op !== 'object') return '未知操作';
    switch (op.op) {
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
        default:
            return `${op.op}`;
    }
}

function summarizeEffects(lvDef, resDefs) {
    const eff = lvDef?.effects || {};
    const tags = [];
    if (eff.capacity?.beds) tags.push(`床位 +${eff.capacity.beds}`);
    if (eff.defense) tags.push(`防御 +${eff.defense}`);
    if (eff.heal) tags.push(`医疗 +${eff.heal}`);
    if (eff.morale) tags.push(`士气 ${eff.morale > 0 ? '+' : ''}${eff.morale}`);
    if (Number.isInteger(eff.unlock?.ring)) tags.push(`解锁 R${eff.unlock.ring}`);
    for (const [resId, amt] of Object.entries(eff.produce || {})) {
        const rName = resDefs.get(resId)?.name || resId;
        tags.push(`日产 ${rName}+${amt}`);
    }
    if (lvDef?.workerSlots > 0) tags.push(`工位 ${lvDef.workerSlots}`);
    return tags;
}

function renderCostPills(cost, currentResources, resDefs) {
    const entries = Object.entries(cost || {}).filter(([, v]) => Number(v) > 0);
    if (!entries.length) return '<span class="igs-camp-kv-pill">免费</span>';
    return entries.map(([resId, amt]) => {
        const def = resDefs.get(resId);
        const have = Number(currentResources?.[resId]) || 0;
        const lack = have + 1e-9 < Number(amt);
        return `<span class="igs-camp-kv-pill" data-lack="${lack ? '1' : '0'}">${resourceArtImg(def?.icon || resId, 16, 'igs-camp-mini-art')} ${escapeHtml(def?.name || resId)} ${formatNumber(amt)}</span>`;
    }).join('');
}

export function createCampPanel({
    global = globalThis.window || globalThis,
    logicalSource = null,
    draftsStore = null,
    replayCampWithDrafts = null,
    getAbilityScore = null,
    spriteProvider = null,
    spriteEditor = null,
    survivorNpcChat = null,
    eventDirector = null,
    chatterDirector = null,
    worldClockSync = null,
    eventRunner = null,
    onPregenerateImmersiveEvent = null,
    onOpenImmersiveEvent = null,
    onRetryImmersiveEvent = null,
    onSubmitCustomEventAction = null,
    eventPregenDelayMs = 1800,
    turnComposer = null,
    readAcuTables = null,
    getRecentMainTurns = null,
    onRecordMemoryRecall = null,
    delegatedSlotMs = null,
    departureAnimMs = null,
    onOpenReader = null,
    onSubmitStoryTurn = null,
    onSubmitBackgroundExpeditionTurn = null,
    onStartRaidCombat = null,
    onStartLocalCombat = null,
} = {}) {
    let root = null;
    let launcher = null;
    let isOpen = false;
    let primaryMode = false;
    let activeTab = 'build'; // 'build' | 'expedition' | 'survivors'
    let selectedSurvivorId = null;
    let activeChatSurvivorId = null;
    let activeInteractMenuId = null;
    let activeInteractMenuScope = ''; // 'spotlight' | 'roster'
    let chatSending = false;
    let chatDraftText = '';
    let interactState = null; // { targetId, nearbyEntries, recalled, locationLabel, seed, customTopic }
    let activeEventModalId = null;
    let activeEventAutoPopped = false;
    const autoShownEventKeys = new Set(); // Wave 2：按 scope|eventId|dN 记录当日已自动弹出的事件
    const dismissedThreatModalKeys = new Set(); // Wave 2：按 scope|threatId|dN 记录当日已手动关闭的迎战大弹窗
    let manualThreatModalOpen = false;
    let lastQuickCompletedExp = null; // Wave 2：记录刚刚由快速检定推进自动完成归队的探索结果卡片
    const eventCustomDraftById = new Map();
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
    const pendingDepartIds = new Set();
    const ledExpUi = new Map(); // expId -> { rallying, generating, needsCommand, lastReadTurnId, lastError }
    const delegatedTimers = new Map(); // expId -> { startedAt, durationMs, pct, tickTimer, doneTimer, settling }
    let prevActiveExpIds = new Set();
    let seenAutoResolvedEvents = null;
    let activeDrawer = null;
    let mapPanRatio = 0.5; // null | 'lot' | 'orders' | 'arsenal' | 'threat' | 'zones' | 'quests' | 'homestead'
    let storyArchiveOpen = false;
    let activeDailyReportState = null; // { reports: [...], index: number }
    let activeDeathFarewell = null; // { day, campName, deaths: [{ survivorId, name, reason }] }
    let activeZoneId = 'kiln_yard';
    let selectedHomesteadItem = null; // { kind: 'bed'|'pen', id }
    let activeClueNotice = null; // { title, markerLabel, discoveryText, nextHint, unlockedExpedition }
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
    let offEventRunner = null;
    const CAMP_VIEW_MODE_KEY = 'igs_surv_camp_view_mode_v1';
    function readCampViewMode() {
        try {
            const v = global?.localStorage?.getItem?.(CAMP_VIEW_MODE_KEY);
            if (v === 'desk') return 'desk';
        } catch { /* ignore */ }
        return 'oil';
    }
    function writeCampViewMode(next) {
        try { global?.localStorage?.setItem?.(CAMP_VIEW_MODE_KEY, next === 'desk' ? 'desk' : 'oil'); } catch { /* ignore */ }
    }
    let mapViewMode = readCampViewMode(); // 'oil' | 'desk'
    let portraitUrls = new Map();
    const roaming = createCampRoamingController({ tickMs: 240 });
    const camp3d = createCamp3dController({ global });
    let destroyed = false;
    let selectedLotId = null;
    let highlightedBuildId = null; // T24：补救建议跳转至空地时预选高亮的目标建筑 ID
    let threatAdvanceArmedKey = ''; // T22：压境态顶栏推进二次确认键
    let threatAdvanceArmedTimer = null;
    function disarmThreatAdvance() {
        threatAdvanceArmedKey = '';
        if (threatAdvanceArmedTimer !== null) {
            clearTimeout(threatAdvanceArmedTimer);
            threatAdvanceArmedTimer = null;
        }
    }
    const assignSelectionByPost = new Map(); // R18：按岗位记住派工下拉里的选择，重绘后恢复
    let supplyRemedyResId = null; // R21：当前展开补救建议的告急资源
    let lastView = null;
    let stickyReplayOptions = {};
    let toastTimer = null;
    let offSource = null;
    let offDrafts = null;
    let refreshSeq = 0;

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
        const busyLock = getProtagonistBusyLock(preview);
        if (busyLock) {
            showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
            return false;
        }
        const nearbyFound = roaming.getNearbySurvivors(clickedId, 34)
            .filter((x) => x.id !== clickedId && x.id !== 'lead' && byId[x.id] && (byId[x.id].status === 'member' || byId[x.id].status === 'wild'));
        let primaryId = clickedId;
        let nearbyEntries = nearbyFound;
        if (clickedId === 'lead' && nearbyFound.length > 0) {
            primaryId = nearbyFound[0].id;
            nearbyEntries = roaming.getNearbySurvivors(primaryId, 34)
                .filter((x) => x.id !== primaryId && x.id !== 'lead' && byId[x.id] && (byId[x.id].status === 'member' || byId[x.id].status === 'wild'));
        }
        const targetSurv = byId[primaryId];
        const nearbyObjs = nearbyEntries.slice(0, 3).map((x) => byId[x.id]).filter(Boolean);
        const recentChat = survivorNpcChat?.getRecentDialogueSnippets?.(primaryId, 2) || [];
        const recentMain = typeof getRecentMainTurns === 'function' ? (getRecentMainTurns() || []) : [];
        const recalled = recallChroniclesForNpc({
            mode: 'npc',
            queryText: String(initialTopic || ''),
            recentTurns: [...recentMain.slice(-1), ...recentChat].slice(-2),
            target: targetSurv,
            nearby: nearbyObjs,
            locationHint: locLabel,
            state: preview,
            config: lastView?.config || null,
            stateChronicles: preview.chronicles || [],
            acuTableData: readSafeAcuTables(),
            limit: 6,
        });
        if (primaryId !== 'lead') roaming.pauseActor(primaryId, 30);
        interactState = {
            targetId: primaryId,
            nearbyEntries: nearbyEntries.slice(0, 3),
            recalled,
            locationLabel: locLabel,
            seed: (Date.now() % 89) + 1,
            customTopic: String(initialTopic || ''),
            pendingBondMilestone: Number(pendingBondMilestone) || 0,
        };
        await resolveSurvivorPortraits(preview);
        renderCurrentView();
        return true;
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
            if (typeof readAcuTables === 'function') return readAcuTables();
            return global?.AutoCardUpdaterAPI?.exportTableAsJson?.() || null;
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
            (ev) => Boolean(ev?.id && eventRunner?.isOpeningReady?.(ev.id)),
        );
        if (!readyEv) return false;

        const spawnOp = buildEventSpawnOp(readyEv, curDay);
        if (!spawnOp) return false;

        directorDeployInFlight = true;
        deployedDirectorDays.add(dayKey);
        try {
            const res = await enqueueCampOp(spawnOp, '');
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
            const res = await enqueueCampOp(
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

        // 检测新增的「同伴自主处置突发事件」：在 2.5D 地图上播放该 NPC 走往现场处置冒泡动画并弹出轻提示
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
                showToast(
                    `${ar.actorName}（${(ar.actorTraits || []).join('·')}）自主处置「${ev.badgeLabel || ev.title}」：${ar.outcomeLabel}`,
                    ar.tier === 'mishap' ? 'bad' : 'info',
                );
            }
        }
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
        style.textContent = CAMP_PANEL_CSS;
        d.head.appendChild(style);
    }

    function showToast(message, tone = 'info') {
        if (!root) return;
        const el = root.querySelector('[data-camp-toast]');
        if (!el) return;
        el.textContent = String(message || '');
        el.setAttribute('data-tone', tone);
        el.setAttribute('data-show', '1');
        if (toastTimer != null) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastTimer = null;
            if (el) el.setAttribute('data-show', '0');
        }, 2400);
        toastTimer?.unref?.();
    }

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
            (d.documentElement || d.body).appendChild(root);
        }
        return root;
    }

    function handleKeydown(event) {
        if (event.key === 'Enter' && event.target?.matches?.('[data-camp-event-custom-input]')) {
            event.preventDefault();
            const btn = root?.querySelector?.('[data-camp-action="resolve-special-event-custom"]');
            if (btn && !btn.disabled) btn.click();
        }
    }

    function handleInput(event) {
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
        const el = event.target?.closest?.('[data-camp-chat-input]');
        if (el) {
            chatDraftText = String(el.value || '');
            return;
        }
        const topicEl = event.target?.closest?.('[data-camp-interact-topic]');
        if (topicEl && interactState) {
            interactState.customTopic = String(topicEl.value || '');
            return;
        }
        const customEvEl = event.target?.closest?.('[data-camp-event-custom-input]');
        if (customEvEl) {
            const evId = customEvEl.getAttribute('data-event-id') || activeEventModalId || '';
            if (evId) eventCustomDraftById.set(evId, String(customEvEl.value || ''));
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

    async function enqueueCampOp(op, successText) {
        if (!lastView || !lastView.ok || !lastView.scope) {
            showToast('营地快照尚未就绪', 'bad');
            return { ok: false, reason: 'camp-view-not-ready' };
        }
        if (!draftsStore || typeof draftsStore.enqueueOp !== 'function') {
            showToast('草稿存储不可用', 'bad');
            return { ok: false, reason: 'drafts-store-unavailable' };
        }
        const prevRejCount = Array.isArray(lastView?.pendingRejected) ? lastView.pendingRejected.length : 0;
        const res = await draftsStore.enqueueOp(lastView.scope, op, { source: 'camp-panel' });
        if (!res.ok) {
            showToast(res.message || res.reason || '操作入队失败', 'bad');
            return res;
        }
        await refresh();
        const nextRejList = Array.isArray(lastView?.pendingRejected) ? lastView.pendingRejected : [];
        if (nextRejList.length > prevRejCount) {
            const addedRejs = nextRejList.slice(prevRejCount);
            const matchedRej = [...addedRejs].reverse().find((r) => r && r.op?.op === op.op) || addedRejs[addedRejs.length - 1];
            if (matchedRej) {
                if (res.id) await draftsStore.removeOp(lastView.scope, res.id);
                await refresh();
                showToast(matchedRej.message || matchedRej.reason || '操作被规则拒收', 'bad');
                return { ok: false, reason: matchedRej.reason, message: matchedRej.message };
            }
        }
        if (successText) showToast(successText, 'info');
        return { ok: true, id: res.id };
    }

    function getActiveLeadBuildingUseJob(preview) {
        const queue = Array.isArray(preview?.camp?.workQueue) ? preview.camp.workQueue : [];
        return queue.find((j) => j && j.status === 'running' && j.kind === 'building-use') || null;
    }

    // 统一主角忙碌互斥锁：只要主角外出探险 / 正在处理特殊事件或沉浸事件 / 正在使用设施，一律禁止四处乱走或并发做事！
    function getProtagonistBusyLock(preview) {
        const leadName = getLeadName(preview);
        if (isLeadAway(preview)) {
            return {
                kind: 'expedition',
                label: '外出探险',
                message: `${leadName}正在外出探险，暂无法在营内行动`,
            };
        }
        const imEv = eventRunner?.getState?.() || null;
        if (imEv && imEv.phase === 'processing') {
            const lbl = imEv.badgeLabel || imEv.title || '营地事件';
            return {
                kind: 'immersive-event',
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
        const job = getActiveLeadBuildingUseJob(preview);
        if (job) {
            return {
                kind: 'building-use',
                taskId: job.id,
                lotId: job.lotId,
                label: job.label || '使用设施',
                message: `${leadName}正在「${job.label || '使用设施'}」，待完成后方可离开`,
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

        // 1. 同步「事件处理中」现场锚定锁（沉浸事件结算中 / 特殊事件处理中）
        if (lock && (lock.kind === 'immersive-event' || lock.kind === 'special-event')) {
            if (!activeZone || activeZone.id === 'kiln_yard' || lock.kind === 'special-event') {
                const leadActor = roaming.getSnapshot().find((a) => a.id === 'lead');
                if (activeLeadEventLockTaskId !== lock.taskId || !leadActor || leadActor.phase !== 'event-handle') {
                    activeLeadEventLockTaskId = lock.taskId;
                    roaming.dispatchToTask({
                        taskId: lock.taskId,
                        actorIds: ['lead'],
                        survivorsById: preview?.survivors?.byId || {},
                        targetX: lock.x,
                        targetY: Math.min(82, lock.y + 4),
                        phase: 'event-handle',
                        walkBubbles: { lead: '过去处理…' },
                        arriveBubbles: { lead: `▶ 处理「${lock.label}」…` },
                        faceX: lock.x,
                    });
                }
            }
        } else if (activeLeadEventLockTaskId) {
            const prevEvTask = activeLeadEventLockTaskId;
            activeLeadEventLockTaskId = null;
            roaming.releaseTask(prevEvTask);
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
        if (!canConcurrent && (storyTurnInFlight || activeHandlingEvent || eventRunner?.isProtagonistBusy?.())) return;

        const now = Date.now();
        const isCandidateEligible = (ev) => {
            if (!ev || !ev.id) return false;
            if (inFlightPregenIds.has(ev.id)) return false;
            if (eventRunner?.isOpeningReady?.(ev.id)) return false;
            const st = eventRunner?.getEventState?.(ev.id);
            if (st && (st.phase === 'pregenerating' || st.phase === 'processing' || st.phase === 'outcome-ready' || st.phase === 'opening-ready')) {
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
            if (!curCanConcurrent && (storyTurnInFlight || activeHandlingEvent || eventRunner?.isProtagonistBusy?.())) return;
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
                if (eventRunner?.isOpeningReady?.(ev.id)) return false;
                const st = eventRunner?.getEventState?.(ev.id);
                if (st && st.phase !== 'completed') return false;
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
                    }
                }).catch((err) => {
                    inFlightPregenIds.delete(targetEv.id);
                    const prev = pregenBackoff.get(targetEv.id) || { attempts: 0, retryAfter: 0 };
                    pregenBackoff.set(targetEv.id, {
                        attempts: prev.attempts + 1,
                        retryAfter: Date.now() + 12000,
                    });
                    console.warn('[IGS Survival] event pregen exception:', targetEv.id, err);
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

    function buildSpecialEventOutcomeModal(evBefore, choiceBefore, chr, resolvedEv = null) {
        const title = evBefore?.title || '营地事件';
        const chk = resolvedEv?.checkOutcome || null;
        const outcomeRaw = String(resolvedEv?.outcomeText || choiceBefore?.outcomeText || '').trim();
        const fallbackBody = [chr?.overview, chr?.details].filter(Boolean).join(' ')
            || String(choiceBefore?.desc || evBefore?.summary || '营地已按你的决断完成处置。').trim();
        const impactParts = String(chr?.impact || '')
            .split(/[、·，,]/)
            .map((s) => s.trim())
            .filter(Boolean);
        const chips = impactParts.map((text) => ({
            label: text,
            tone: /威胁\s*[-－]/.test(text)
                ? 'good'
                : (/-[0-9]|受损|失|伤|降|无功/.test(text) ? 'bad' : (/\+[0-9]|回暖|稳|获|增|线索/.test(text) ? 'good' : 'accent')),
        }));
        const detailLines = [];
        if (chk?.clueUnlocked && chk.clueText) {
            detailLines.push(`查获威胁线索：${chk.clueText}`);
        }
        const art = getOutcomeIllustrationSpec({
            kind: evBefore?.kind || 'event',
            title: `${title} ${evBefore?.summary || ''} ${outcomeRaw}`,
        });
        const badgeLabel = chk ? chk.outcomeBadge : '处置落定';
        const badgeTone = chk
            ? (chk.passed ? 'good' : 'bad')
            : (chips.some((c) => c.tone === 'bad') && !chips.some((c) => c.tone === 'good') ? 'accent' : 'good');
        return {
            kind: 'event',
            title,
            badgeLabel,
            badgeTone,
            subtitle: choiceBefore?.label ? `抉择 · ${choiceBefore.label}` : '营地处置回执',
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: outcomeRaw || fallbackBody,
            detailLines,
            chips,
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

    async function handleClick(event) {
        const target = event.target?.closest?.('[data-camp-action], [data-camp-select-lot]');
        if (!target) {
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
                    const moved = roaming.moveLeadTo(xPct, yPct);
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

        const selectLot = target.getAttribute('data-camp-select-lot');
        if (selectLot) {
            selectedLotId = selectLot;
            const lx = Number(target.getAttribute('data-lot-x'));
            const ly = Number(target.getAttribute('data-lot-y'));
            const leadBusyLock = getProtagonistBusyLock(lastView?.preview);
            if (mapViewMode === 'oil' && Number.isFinite(lx) && Number.isFinite(ly) && !leadBusyLock) {
                roaming.moveLeadTo(lx, Math.min(82, ly + 6), { arriveThreshold: 8 });
            }
            activeDrawer = 'lot';
            renderCurrentView();
            return;
        }

        const action = target.getAttribute('data-camp-action');
        if (!action) return;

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
                showToast(`开始「${act.label}」（${act.timing.gameText} · ${act.timing.realRemainText || `现实剩余 ${act.timing.realText}`}；作业期间现实时间推进游戏时钟）`, 'info');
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
            const cx = Number(target.getAttribute('data-clue-x')) || 46;
            const cy = Number(target.getAttribute('data-clue-y')) || 58;
            if (!traceId || !clueKey) return;
            const doInspectTrace = async () => {
                if (lastView?.preview && !lastView.preview.threat?.active) {
                    await materializeThreatPlanIfMissing(lastView);
                }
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
            };
            if (mapViewMode === 'oil' && !isLeadAway(lastView?.preview)) {
                spawnWalkRipple(cx, cy);
                const mv = roaming.moveLeadTo(cx, cy, { arriveThreshold: 9, bubble: `查查看「${label}」`, onArrive: () => { void doInspectTrace(); } });
                if (!mv.ok) await doInspectTrace();
            } else {
                await doInspectTrace();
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
            const nextTab = normalizeDrawerTab(target.getAttribute('data-drawer')) || 'lot';
            activeDrawer = activeDrawer === nextTab ? null : nextTab;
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
        if (action === 'switch-map-mode') {
            const nextMode = target.getAttribute('data-mode') === 'desk' ? 'desk' : 'oil';
            if (nextMode !== mapViewMode) {
                mapViewMode = nextMode;
                const hasUrgentThreatDrawerItems = listPendingRaids(lastView?.preview).some((r) => r && (r.status === 'pending' || r.status === 'in-combat' || r.status === 'active'))
                    || (Array.isArray(lastView?.preview?.camp?.incidents) && lastView.preview.camp.incidents.some((i) => i && i.status === 'active'));
                if (mapViewMode === 'oil' && activeDrawer === 'threat' && !hasUrgentThreatDrawerItems) activeDrawer = null;
                writeCampViewMode(mapViewMode);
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
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock && busyLock.kind !== 'expedition') {
                showToast(busyLock.message, 'info');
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
            const cx = Number(target.getAttribute('data-clue-x')) || 50;
            const cy = Number(target.getAttribute('data-clue-y')) || 55;
            if (!questId) return;
            const doInspect = async () => {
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
            };
            if (mapViewMode === 'oil' && !isLeadAway(lastView?.preview)) {
                spawnWalkRipple(cx, cy);
                const mv = roaming.moveLeadTo(cx, cy, { arriveThreshold: 9, onArrive: () => { void doInspect(); } });
                if (!mv.ok) await doInspect();
            } else {
                await doInspect();
            }
            return;
        }
        if (action === 'dismiss-clue-notice') {
            activeClueNotice = null;
            renderCurrentView();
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
        if (action === 'quest-start-case') {
            const archId = target.getAttribute('data-archetype-id') || pickRecommendedQuestArchetype(lastView?.preview);
            const res = await enqueueCampOp({ v: 1, op: 'quest-start', archetypeId: archId }, '已接手营地调查');
            if (res.ok) {
                activeDrawer = 'quests';
                renderCurrentView();
            }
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
            mapViewMode = 'desk';
            writeCampViewMode('desk');
            activeDrawer = 'threat';
            renderCurrentView();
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
            writeCampViewMode('desk');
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
        if (action === 'start-camp-work') {
            const kind = target.getAttribute('data-work-kind') || '';
            const targetId = target.getAttribute('data-target-id') || '';
            if (!kind || !targetId) return;
            if (mapViewMode !== 'desk') {
                mapViewMode = 'desk';
                writeCampViewMode('desk');
                activeDrawer = kind === 'repair' ? 'lot' : 'threat';
                showToast('设施修缮与反制布防需在「布防图纸」界面安排，已为你切至图纸台', 'info');
                renderCurrentView();
                return;
            }
            const preview = lastView?.preview;
            if (kind === 'recon' && preview && !preview.threat?.active) {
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
                jobId: `job_${kind}_${resolvedTargetId}_${Date.now().toString(36).slice(-4)}`,
                ...(kind === 'recon' ? { actorName: activeLead?.name || '营地斥候' } : {}),
            }, '');
            if (res?.ok !== false) {
                kickstartRealtimeClockAnchor(lastView);
                showToast(kind === 'recon' ? '已派出外围侦查（3小时 · 现实剩余 01:00 后带回线索；作业期间现实时间推进游戏时钟）' : (kind === 'repair' ? '已启动设施抢修（1.5小时 · 现实剩余 00:30 完工；作业期间现实时间推进游戏时钟）' : '已启动针对性布防作业（作业期间现实时间将推动游戏时钟）'), 'info');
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
                writeCampViewMode('desk');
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
                const tacticalPackage = buildCombatTacticalPackage(activeThreat, preview?.camp);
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
                const tacticalPackage = buildCombatTacticalPackage(activeThreat, preview?.camp);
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
            const planRes = await eventDirector.generateDynamicThreatPlan({
                state: lastView?.preview,
                config: lastView?.config,
                acuTableData: typeof readAcuTables === 'function' ? readAcuTables() : null,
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
            void onPregenerateImmersiveEvent({ force: false }).then((res) => {
                if (res && res.ok) {
                    showToast(`营地有新动静「${res.event?.title || '营地事件'}」，点击地图标即可查看`, 'info');
                    renderCurrentView();
                } else if (res && res.reason !== 'immersive-event-already-active') {
                    showToast(res?.message || res?.reason || '眼下四周暂无新的异动', 'bad');
                }
            }).catch(() => {});
            renderCurrentView();
            return;
        }
        if (action === 'open-immersive-event') {
            const mode = target.getAttribute('data-mode') === 'outcome' ? 'outcome' : 'opening';
            const linkedEventId = target.getAttribute('data-event-id') || null;
            if (mode === 'opening') {
                const busyLock = getProtagonistBusyLock(lastView?.preview);
                if (busyLock && busyLock.kind !== 'immersive-event') {
                    showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                    return;
                }
            }
            if (typeof onOpenImmersiveEvent === 'function') {
                await onOpenImmersiveEvent(mode, linkedEventId);
            }
            return;
        }
        if (action === 'retry-immersive-event') {
            if (typeof onRetryImmersiveEvent === 'function') {
                await onRetryImmersiveEvent();
            }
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
            const prevOut = resolvedEventOutcome;
            advanceOutcomeModalQueue();
            if (prevOut?.immersiveEventId) {
                eventRunner?.completeEvent?.(prevOut.immersiveEventId);
            }
            renderCurrentView();
            return;
        }
        if (action === 'open-outcome-story') {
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
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            resolvedEventOutcome = null;
            activeEventModalId = eventId;
            activeEventAutoPopped = false;
            // 若玩家点开事件卡时该事件尚未开始预生成（如刚遭遇重试或首次打开），立即抢先触发并发预生成
            if (
                typeof onPregenerateImmersiveEvent === 'function'
                && !eventRunner?.isOpeningReady?.(eventId)
                && !inFlightPregenIds.has(eventId)
            ) {
                const curEvSt = eventRunner?.getEventState?.(eventId);
                if (!curEvSt || curEvSt.phase === 'completed') {
                    const acuApi = global && global.AutoCardUpdaterAPI;
                    const canStage = Boolean(
                        acuApi
                        && typeof acuApi.submitZeroLayerConcurrent === 'function'
                        && typeof acuApi.commitZeroLayerPreparedTurn === 'function',
                    );
                    pregenBackoff.delete(eventId);
                    inFlightPregenIds.add(eventId);
                    void Promise.resolve(onPregenerateImmersiveEvent({
                        linkedEvent: ev,
                        priority: 'foreground',
                        stageOnly: canStage,
                    })).finally(() => {
                        inFlightPregenIds.delete(eventId);
                        if (isOpen && !destroyed) renderCurrentView();
                    }).catch(() => {});
                }
            }
            renderCurrentView();
            return;
        }
        if (action === 'ignore-special-event') {
            const eventId = target.getAttribute('data-event-id') || activeEventModalId;
            if (!eventId) return;
            const evBefore = lastView?.preview?.events?.byId?.[eventId];
            activeEventModalId = null;
            eventRunner?.clearLinkedEvent?.(eventId);
            const res = await enqueueCampOp({ v: 1, op: 'event-ignore', eventId }, '');
            if (res.ok) {
                const updatedEv = lastView?.preview?.events?.byId?.[eventId];
                if (updatedEv?.status === 'ignored') {
                    showToast(evBefore?.kind === 'npc_visit' ? '已改日再聊' : '无人接手，营地局势生变', 'info');
                }
            }
            return;
        }
        if (action === 'resolve-special-event') {
            const eventId = target.getAttribute('data-event-id') || activeEventModalId;
            const choiceId = target.getAttribute('data-choice-id');
            if (!eventId || !choiceId) return;
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, 'info');
                return;
            }
            const evBefore = lastView?.preview?.events?.byId?.[eventId] || null;
            const choiceBefore = evBefore ? (getEventChoices(evBefore).find((c) => c.id === choiceId) || null) : null;
            activeEventModalId = null;
            const res = await enqueueCampOp(
                { v: 1, op: 'event-resolve', eventId, choiceId },
                '',
            );
            if (!res.ok) {
                activeEventModalId = eventId;
                renderCurrentView();
            } else {
                eventRunner?.clearLinkedEvent?.(eventId);
                const resolvedEv = lastView?.preview?.events?.byId?.[eventId] || null;
                const chr = (lastView?.preview?.chronicles || []).find(
                    (c) => c && (c.id === `chr_ev_res_${eventId}_${choiceId}` || c.id === `chr_ev_${eventId}`),
                ) || sortChroniclesChronologically(lastView?.preview?.chronicles || [], { descending: true }).find(
                    (c) => c && evBefore?.title && String(c.title || '').includes(evBefore.title),
                );
                resolvedEventOutcome = buildSpecialEventOutcomeModal(evBefore, choiceBefore, chr, resolvedEv);
                renderCurrentView();
            }
            return;
        }
        if (action === 'resolve-special-event-custom') {
            const eventId = target.getAttribute('data-event-id') || activeEventModalId;
            const preview = lastView?.preview;
            const ev = eventId ? preview?.events?.byId?.[eventId] : null;
            if (!eventId || !ev) return;
            const busyLock = getProtagonistBusyLock(preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const inputEl = root?.querySelector?.(`[data-camp-event-custom-input][data-event-id="${eventId}"]`)
                || root?.querySelector?.('[data-camp-event-custom-input]');
            const customText = String(inputEl?.value ?? eventCustomDraftById.get(eventId) ?? '').trim();
            if (!customText) {
                showToast('请先输入你想采取的自定义行动', 'info');
                try { inputEl?.focus?.(); } catch { /* ignore */ }
                return;
            }
            eventCustomDraftById.delete(eventId);
            activeEventModalId = null;
            resolvedEventOutcome = null;
            renderCurrentView();
            if (typeof onSubmitCustomEventAction === 'function') {
                void Promise.resolve(onSubmitCustomEventAction({ event: ev, text: customText })).catch(() => {});
            } else {
                showToast('眼下暂无法现场处置', 'bad');
            }
            return;
        }
        if (action === 'camp-craft') {
            const recipeId = target.getAttribute('data-recipe-id');
            const recipeName = target.getAttribute('data-recipe-name') || recipeId;
            if (!recipeId) return;
            await enqueueCampOp({ v: 1, op: 'camp-craft', recipeId }, `已制作战备「${recipeName}」`);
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
            fullMoonModalOpen = false;
            fullMoonAutoShown = true;
            renderCurrentView();
            return;
        }
        if (action === 'full-moon-epilogue') {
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
            const leadName = getLeadName(preview);
            const busyLock = getProtagonistBusyLock(preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            activeEventModalId = null;

            // 0 秒秒进 IGS：若该事件已在后台预生成完毕（含零层并发 previewOnly 缓存态），直接原子入链并瞬间打开 IGS 全屏沉浸体验！
            const pregenState = eventRunner?.getEventState?.(ev.id) || null;
            const isPregenReadyNow = Boolean(
                eventRunner?.isOpeningReady?.(ev.id)
                || (
                    pregenState
                    && pregenState.phase === 'opening-ready'
                    && (Number.isInteger(pregenState.openingOrdinal) || Boolean(pregenState.staged && pregenState.openingBody))
                ),
            );
            if (isPregenReadyNow && typeof onOpenImmersiveEvent === 'function') {
                const openRes = await onOpenImmersiveEvent('opening', ev.id);
                if (!openRes || openRes.ok !== false) {
                    return;
                }
                showToast(openRes.message || '正在赶往现场…', 'bad');
            }

            const evLabel = ev.badgeLabel || ev.title || '营地事件';
            const evCoords = resolveEventMapCoords(ev, preview.camp);
            const byId = preview.survivors?.byId || {};
            const taskId = `event_${ev.id}_${Date.now().toString(36)}`;

            // 1. 立即让对应角色跑向事件现场并原地驻留处理，同时在地图上保留「处理中」现场标记，绝不继续乱晃！
            activeTab = 'build';
            activeHandlingEvent = {
                id: ev.id,
                title: ev.title,
                badgeLabel: evLabel,
                kind: ev.kind,
                xPct: evCoords.x,
                yPct: evCoords.y,
                npcId: ev.npcId || null,
            };
            roaming.dispatchToTask({
                taskId,
                actorIds: ['lead'],
                survivorsById: byId,
                targetX: evCoords.x,
                targetY: Math.min(84, evCoords.y + 4),
                phase: 'event-handle',
                walkBubbles: { lead: ev.kind === 'urgent' ? '马上过去！' : '我去看看' },
                arriveBubbles: { lead: `正在处理「${evLabel}」…` },
                faceX: evCoords.x,
            });
            if (ev.npcId && ev.npcId !== 'lead' && byId[ev.npcId]) {
                roaming.anchorActorInPlace({
                    taskId,
                    actorId: ev.npcId,
                    survivorsById: byId,
                    faceX: evCoords.x,
                    bubble: `${leadName}，快看这边！`,
                    phase: 'event-handle',
                });
            }

            // 若后台预生成恰好正在收尾（phase === 'pregenerating'），复用同一单飞 Promise 等其落盘后立刻打开 IGS，零重复请求！
            if (
                pregenState
                && pregenState.phase === 'pregenerating'
                && typeof onPregenerateImmersiveEvent === 'function'
                && typeof onOpenImmersiveEvent === 'function'
            ) {
                storyTurnInFlight = true;
                renderCurrentView();
                showToast(`正在展开「${evLabel}」现场，马上进入剧情…`, 'info');
                try {
                    const preRes = await onPregenerateImmersiveEvent({ linkedEvent: ev, priority: 'foreground' });
                    if (preRes?.ok && preRes.event?.phase === 'opening-ready') {
                        await onOpenImmersiveEvent('opening', ev.id);
                        return;
                    }
                } finally {
                    storyTurnInFlight = false;
                    activeHandlingEvent = null;
                    roaming.releaseTask(taskId);
                    if (isOpen) renderCurrentView();
                }
            }

            await enqueueCampOp({ v: 1, op: 'event-trigger', eventId: ev.id, resolution: '前往现场处理' }, '');
            const outIds = collectActiveExpeditionMemberIds(preview.expeditions);
            const targetNpc = ev.npcId ? byId[ev.npcId] : null;
            const nearbyNpcs = ev.npcId
                ? roaming.getNearbySurvivors(ev.npcId, 34).map((x) => byId[x.id]).filter((s) => s && !outIds.has(s.id))
                : Object.values(byId).filter((s) => s && s.id !== 'lead' && s.status === 'member' && !outIds.has(s.id)).slice(0, 2);
            const recentMain = typeof getRecentMainTurns === 'function' ? (getRecentMainTurns() || []) : [];
            const recalled = recallChroniclesForNpc({
                mode: 'event',
                queryText: `${ev.title || ''} ${ev.summary || ''}`.trim(),
                recentTurns: recentMain.slice(-2),
                target: targetNpc,
                nearby: nearbyNpcs,
                locationHint: preview?.camp?.name || '',
                state: preview,
                config: lastView?.config || null,
                stateChronicles: preview.chronicles || [],
                acuTableData: readSafeAcuTables(),
                limit: 6,
            });
            try {
                onRecordMemoryRecall?.({
                    at: Date.now(),
                    mode: 'event',
                    queryText: `${ev.title || ''} ${ev.summary || ''}`.trim().slice(0, 160),
                    source: 'camp-event',
                    entries: recalled.entries,
                    promptBlock: recalled.promptBlock,
                    diagnostics: recalled.diagnostics,
                });
            } catch { /* ignore */ }
            const promptText = buildSpecialEventPrompt({
                event: ev,
                camp: preview.camp,
                clock: preview.clock,
                targetNpc,
                nearbyNpcs,
                recalledChroniclesPrompt: recalled.promptBlock,
            });
            const activityText = `${leadName}正在处理「${evLabel}」`;
            storyTurnInFlight = true;
            renderCurrentView();
            try {
                if (typeof onSubmitStoryTurn === 'function') {
                    await Promise.resolve(onSubmitStoryTurn({
                        playerText: promptText,
                        title: evLabel,
                        activityText,
                        actorName: leadName,
                        kind: 'event',
                    }));
                } else {
                    showToast(activityText, 'info');
                    const res = turnComposer && typeof turnComposer.submitTurnQueued === 'function'
                        ? await turnComposer.submitTurnQueued({ playerText: promptText, priority: 'foreground', concurrent: true, idleWaitMs: 180000 })
                        : (turnComposer && typeof turnComposer.submitTurn === 'function'
                            ? await turnComposer.submitTurn({ playerText: promptText })
                            : { ok: true });
                    if (res && res.ok !== false) {
                        close();
                        if (typeof onOpenReader === 'function') {
                            await Promise.resolve(onOpenReader());
                        }
                    } else {
                        showToast(`未能处理「${evLabel}」：${res?.guidance || res?.message || res?.reason || '请重试'}`, 'bad');
                    }
                }
            } catch (err) {
                showToast(`现场处理中断：${err?.message || err}`, 'bad');
            } finally {
                storyTurnInFlight = false;
                activeHandlingEvent = null;
                roaming.releaseTask(taskId);
                if (isOpen) renderCurrentView();
            }
            return;
        }
        if (action === 'interact-survivor') {
            const clickedId = target.getAttribute('data-survivor-id');
            const locLabel = target.getAttribute('data-location-label') || '营地';
            const leadBusyLock = getProtagonistBusyLock(lastView?.preview);
            if (leadBusyLock) {
                showToast(leadBusyLock.message, 'info');
                return;
            }
            const npcPos = clickedId && clickedId !== 'lead' ? roaming.getActorPosition(clickedId) : null;
            if (npcPos && mapViewMode === 'oil') {
                roaming.pauseActor(clickedId, 40);
                const standX = npcPos.x > 50 ? Math.max(16, npcPos.x - 5) : Math.min(84, npcPos.x + 5);
                const standY = Math.min(84, npcPos.y + 1.5);
                roaming.moveLeadTo(standX, standY, { faceX: npcPos.x, arriveThreshold: 6 });
            }
            await openQuickInteractModal(clickedId, locLabel, '');
            return;
        }
        if (action === 'probe-survivor-clue') {
            const survivorId = target.getAttribute('data-survivor-id') || interactState?.targetId;
            if (!survivorId) return;
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, 'info');
                return;
            }
            if (lastView?.preview && !lastView.preview.threat?.active) {
                await materializeThreatPlanIfMissing(lastView);
            }
            const res = await enqueueCampOp({ v: 1, op: 'survivor-action', survivorId, action: 'probe-clue' }, '');
            if (res.ok) {
                interactState = null;
                const chk = lastView?.preview?.camp?.lastSkillCheckOutcome;
                if (chk && chk.kind === 'npc-probe') {
                    resolvedEventOutcome = buildSkillCheckOutcomeModal({
                        title: `向「${chk.survivorName}」打探异动`,
                        subtitle: `${chk.statLabel}判定 · 营地探听`,
                        outcomeBadge: chk.outcomeBadge,
                        passed: chk.passed,
                        message: chk.message,
                        clueText: chk.clueUnlocked ? chk.clueText : '',
                        artQuery: `${chk.survivorName} ${chk.clueText || lastView?.preview?.camp?.name || '据点'}`,
                    });
                }
                renderCurrentView();
            }
            return;
        }
        if (action === 'interact-cycle-greeting') {
            if (!interactState) return;
            interactState.seed = (Number(interactState.seed) || 0) + 1;
            renderCurrentView();
            return;
        }
        if (action === 'interact-deep-start') {
            if (!interactState || !lastView?.preview) return;
            const preview = lastView.preview;
            const leadName = getLeadName(preview);
            if (isLeadAway(preview)) {
                showToast(`${leadName}正在外出探险`, 'bad');
                return;
            }
            const busyMsg = getLeadBusyBuildingUseMessage(preview);
            if (busyMsg) {
                showToast(busyMsg, 'info');
                return;
            }
            const byId = preview.survivors?.byId || {};
            const targetSurv = byId[interactState.targetId];
            if (!targetSurv) return;
            if (storyTurnInFlight) {
                showToast(`${leadName}正忙于当前行动，稍后再试`, 'info');
                return;
            }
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
            const recentChat = survivorNpcChat?.getRecentDialogueSnippets?.(targetSurv.id, 2) || [];
            const recentMain = typeof getRecentMainTurns === 'function' ? (getRecentMainTurns() || []) : [];
            const recalled = recallChroniclesForNpc({
                mode: 'npc',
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
                await enqueueCampOp({
                    v: 1,
                    op: 'survivor-action',
                    survivorId: targetSurv.id,
                    action: 'bond-milestone',
                    milestone: pendingMilestone,
                }, '');
            }
            const promptText = buildDeepInteractionPrompt({
                target: targetSurv,
                nearby: nearbyObjs,
                locationLabel: interactState.locationLabel,
                camp: preview.camp,
                clock: preview.clock,
                customTopic: interactState.customTopic,
                recalledChroniclesPrompt: recalled.promptBlock,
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

            const activityText = `${leadName}正与${targetSurv.name}交谈`;
            storyTurnInFlight = true;
            renderCurrentView();
            try {
                if (typeof onSubmitStoryTurn === 'function') {
                    await Promise.resolve(onSubmitStoryTurn({
                        playerText: promptText,
                        title: `与${targetSurv.name}交谈`,
                        activityText,
                        actorName: leadName,
                        kind: 'interact',
                        participants: [targetSurv, ...nearbyObjs],
                    }));
                } else {
                    showToast(activityText, 'info');
                    const res = turnComposer && typeof turnComposer.submitTurnQueued === 'function'
                        ? await turnComposer.submitTurnQueued({ playerText: promptText, priority: 'foreground', concurrent: true, idleWaitMs: 180000 })
                        : (turnComposer && typeof turnComposer.submitTurn === 'function'
                            ? await turnComposer.submitTurn({ playerText: promptText })
                            : { ok: true });
                    if (res && res.ok !== false) {
                        close();
                        if (typeof onOpenReader === 'function') {
                            await Promise.resolve(onOpenReader());
                        }
                    } else {
                        showToast(`未能进入对话：${res?.guidance || res?.message || res?.reason || '请重试'}`, 'bad');
                    }
                }
            } catch (err) {
                showToast(`对话中断：${err?.message || err}`, 'bad');
            } finally {
                storyTurnInFlight = false;
                roaming.releaseTask(taskId);
                if (isOpen) renderCurrentView();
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
        if (action === 'switch-tab') {
            const tab = target.getAttribute('data-tab') || 'build';
            activeTab = tab;
            if (tab === 'survivors' && lastView?.preview) {
                await resolveSurvivorPortraits(lastView.preview);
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
            return;
        }
        if (action === 'close-story-archive') {
            storyArchiveOpen = false;
            renderCurrentView();
            return;
        }
        if (action === 'close-death-modal') {
            activeDeathFarewell = null;
            renderCurrentView();
            return;
        }
        if (action === 'close-daily-report') {
            activeDailyReportState = null;
            renderCurrentView();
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
            const turnOrd = Number(target.getAttribute('data-turn-ordinal'));
            storyArchiveOpen = false;
            if (typeof onOpenReader === 'function') {
                await onOpenReader(Number.isInteger(turnOrd) && turnOrd >= 1 ? { ordinal: turnOrd } : {});
            }
            return;
        }
        if (action === 'open-reader') {
            storyArchiveOpen = false;
            if (typeof onOpenReader === 'function') await onOpenReader();
            return;
        }
        if (action === 'open-report') {
            const turnIdx = Number(target.getAttribute('data-turn-ordinal'));
            if (typeof onOpenReader === 'function') await onOpenReader({ ordinal: Number.isInteger(turnIdx) ? turnIdx : undefined });
            return;
        }
        if (action === 'sync-and-open-reader') {
            if (typeof onSubmitStoryTurn !== 'function' && (!turnComposer || typeof turnComposer.submitTurn !== 'function')) {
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
                        close();
                        if (typeof onOpenReader === 'function') await onOpenReader();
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
        if (action === 'exp-toggle-member') {
            const memberId = target.getAttribute('data-member-id');
            if (!memberId) return;
            const outIds = collectActiveExpeditionMemberIds(lastView?.preview?.expeditions);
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
                if (stepRes?.completed || afterExp?.status === 'returned') {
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
            close();
            if (typeof onOpenReader === 'function') {
                await onOpenReader({ expeditionId: expId || undefined, jumpToEnd: true });
            }
            return;
        }
        if (action === 'exp-depart-squad' || action === 'exp-depart') {
            const destId = target.getAttribute('data-dest-id');
            if (!destId || !lastView?.preview) return;
            const preview = lastView.preview;
            const byId = preview.survivors?.byId || {};
            const outIds = collectActiveExpeditionMemberIds(preview.expeditions);
            const membersInCamp = Object.values(byId).filter((s) => s && s.status === 'member' && !outIds.has(s.id));

            let squad = [];
            if (action === 'exp-depart-squad') {
                squad = selectedExpSquad.filter((id) => !outIds.has(id) && byId[id]?.status === 'member');
            } else {
                const reqMode = target.getAttribute('data-mode') || 'led';
                if (reqMode === 'led') {
                    squad = selectedExpSquad.filter((id) => !outIds.has(id) && byId[id]?.status === 'member');
                    if (!squad.includes('lead') && !outIds.has('lead')) squad = ['lead', ...squad];
                } else {
                    const nonLead = selectedExpSquad.filter((id) => id !== 'lead' && !outIds.has(id) && byId[id]?.status === 'member');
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
                const busyMsg = getLeadBusyBuildingUseMessage(preview);
                if (busyMsg) {
                    showToast(busyMsg, 'info');
                    return;
                }
            }
            const mode = hasLead ? 'led' : 'delegated';
            const leader = hasLead ? 'lead' : squad[0];
            const expId = `exp_${Date.now().toString(36)}`;
            const dest = (lastView?.config?.destinations || []).find((d) => d.id === destId)
                || listUnlockedQuestDestinations(lastView?.preview).find((d) => d.id === destId);
            const destName = dest?.name || destId;
            const op = { v: 1, op: 'expedition-depart', expId, leader, squad, destId };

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

            // 3. 写入 expedition-depart 账本草稿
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
                const expObj = lastView?.preview?.expeditions?.byId?.[expId] || { expId, destId, destName, squad, mode: 'led' };
                const actualSquadIds = Array.from(new Set((Array.isArray(expObj.squad) && expObj.squad.length ? expObj.squad : squad).filter(Boolean)));
                const squadMembers = actualSquadIds.map((id) => byId[id] || { id, name: id === 'lead' ? '主角' : id, roleTitle: id === 'lead' ? '营长' : '队员' });
                const squadNames = squadMembers.map((s) => s.name || s.id).filter(Boolean);
                // 严格上下文隔离：仅召回与本次探险目的地或随行队员直接相关的过往经历，绝不混入留守营地无关琐事
                const expRecalled = recallChroniclesForNpc({
                    mode: 'expedition',
                    queryText: `${destName} ${dest?.description || ''}`.trim(),
                    locationHint: destName,
                    state: preview,
                    config: lastView?.config || null,
                    stateChronicles: preview.chronicles || [],
                    acuTableData: readSafeAcuTables(),
                    allowedEntityNames: [...squadNames, destName],
                    limit: 4,
                });
                try {
                    onRecordMemoryRecall?.({
                        at: Date.now(),
                        mode: 'expedition',
                        queryText: destName,
                        source: 'expedition-depart',
                        entries: expRecalled.entries,
                        promptBlock: expRecalled.promptBlock,
                        diagnostics: expRecalled.diagnostics,
                    });
                } catch { /* ignore */ }
                const promptText = buildLedExpeditionDepartPrompt({
                    expedition: { ...expObj, squad: actualSquadIds },
                    squadMembers,
                    dest,
                    camp: preview.camp,
                    clock: preview.clock,
                    state: preview,
                    recalledChroniclesPrompt: expRecalled.promptBlock,
                });
                const runBgTurn = typeof onSubmitBackgroundExpeditionTurn === 'function'
                    ? onSubmitBackgroundExpeditionTurn({ expId, playerText: promptText, title: `探险 · ${destName}` })
                    : (turnComposer && typeof turnComposer.submitTurnQueued === 'function'
                        ? turnComposer.submitTurnQueued({ playerText: promptText, priority: 'foreground', concurrent: true, idleWaitMs: 180000 })
                        : (turnComposer && typeof turnComposer.submitTurn === 'function'
                            ? turnComposer.submitTurn({ playerText: promptText })
                            : Promise.resolve({ ok: false, reason: 'composer-unavailable' })));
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
                close();
                await onOpenReader({ expeditionId: expId || undefined });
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
                if (activeInteractMenuId && activeInteractMenuId !== survivorId) activeInteractMenuId = null;
                renderCurrentView();
            }
            return;
        }
        if (action === 'toggle-interact-menu') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const survivorId = target.getAttribute('data-survivor-id');
            const scope = target.getAttribute('data-menu-scope') || 'roster';
            if (!survivorId) return;
            selectedSurvivorId = survivorId;
            if (activeInteractMenuId === survivorId && activeInteractMenuScope === scope) {
                activeInteractMenuId = null;
                activeInteractMenuScope = '';
            } else {
                activeInteractMenuId = survivorId;
                activeInteractMenuScope = scope;
            }
            renderCurrentView();
            return;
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
            if (actKind === 'goto-assign') {
                activeInteractMenuId = null;
                activeTab = 'build';
                renderCurrentView();
                showToast(`已切换至据点，点击任意建筑即可指派 ${surv.name}`, 'info');
                return;
            }
            const soleWarn = actKind === 'rest'
                ? getSoleWorkerFacilityWarning(preview?.camp, lastView?.config, survivorId)
                : null;
            const op = { v: 1, op: 'survivor-action', survivorId, action: actKind, ...(resId ? { resource: resId } : {}) };
            const toastMap = {
                treat: `已为 ${surv.name} 包扎疗伤（好感+4、士气+3）`,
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
            activeInteractMenuId = null;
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
        if (action === 'escalate-chat-to-event') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const survivorId = target.getAttribute('data-survivor-id') || activeChatSurvivorId;
            if (!survivorId) return;
            const thread = survivorNpcChat?.getThread?.(survivorId);
            const lastUserMsg = (thread?.messages || []).slice().reverse().find((m) => m.role === 'user');
            const topicHint = String(chatDraftText || lastUserMsg?.text || '').trim().slice(0, 80);
            await openQuickInteractModal(survivorId, '营火旁', topicHint ? `延续刚才聊到的话题：${topicHint}` : '');
            return;
        }
        if (action === 'recruit-survivor') {
            const survivorId = target.getAttribute('data-survivor-id');
            if (!survivorId) return;
            activeInteractMenuId = null;
            await enqueueCampOp({ v: 1, op: 'recruit', survivorId }, '招募指令已入队生效');
            return;
        }
        if (action === 'open-npc-chat') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            const survivorId = target.getAttribute('data-survivor-id');
            selectedSurvivorId = survivorId || selectedSurvivorId;
            activeInteractMenuId = null;
            activeChatSurvivorId = activeChatSurvivorId === survivorId ? null : survivorId;
            renderCurrentView();
            return;
        }
        if (action === 'send-npc-chat') {
            const busyLock = getProtagonistBusyLock(lastView?.preview);
            if (busyLock) {
                showToast(busyLock.message, busyLock.kind === 'expedition' ? 'bad' : 'info');
                return;
            }
            if (!activeChatSurvivorId || chatSending || !survivorNpcChat) return;
            const text = String(chatDraftText || '').trim();
            if (!text) return;
            const preview = lastView?.preview;
            const surv = preview?.survivors?.byId?.[activeChatSurvivorId];
            const recentChat = survivorNpcChat?.getRecentDialogueSnippets?.(activeChatSurvivorId, 2) || [];
            const recentMain = typeof getRecentMainTurns === 'function' ? (getRecentMainTurns() || []) : [];
            const recalled = recallChroniclesForNpc({
                mode: 'npc',
                queryText: text,
                recentTurns: [...recentMain.slice(-1), ...recentChat].slice(-2),
                target: surv,
                locationHint: preview?.camp?.name || '',
                state: preview,
                config: lastView?.config || null,
                stateChronicles: preview?.chronicles || [],
                acuTableData: readSafeAcuTables(),
                limit: 6,
            });
            try {
                onRecordMemoryRecall?.({
                    at: Date.now(),
                    mode: 'npc',
                    queryText: text.slice(0, 160),
                    source: 'npc-private-chat',
                    targetName: surv?.name || activeChatSurvivorId,
                    entries: recalled.entries,
                    promptBlock: recalled.promptBlock,
                    diagnostics: recalled.diagnostics,
                });
            } catch { /* ignore */ }
            chatSending = true;
            renderCurrentView();
            try {
                const res = await survivorNpcChat.send({
                    survivorId: activeChatSurvivorId,
                    survivorName: surv?.name || activeChatSurvivorId,
                    playerText: text,
                    survivorProfile: surv || {},
                    recalledChroniclesPrompt: recalled.promptBlock,
                    threatCluePrompt: buildNpcThreatCluePromptBlock(preview, surv),
                    onThreatClueUnlocked: async ({ survivorName }) => {
                        if (lastView?.preview && !lastView.preview.threat?.active) {
                            await materializeThreatPlanIfMissing(lastView);
                        }
                        const thrId = lastView?.preview?.threat?.active?.id;
                        if (!thrId) return;
                        await enqueueCampOp({
                            v: 1,
                            op: 'threat-clue',
                            threatId: thrId,
                            channel: 'npc-chat',
                            sourceName: survivorName || surv?.name || '营地同伴',
                        }, '');
                        showToast(`✦ 从与 ${survivorName || '同伴'} 的交谈中挖出新的威胁线索！`, 'info');
                    },
                    onChronicleRecorded: async ({ survivorId: sId, survivorName, playerText: pText, reply, favorTags = [] }) => {
                        let totalFavorDelta = 0;
                        for (const tag of Array.isArray(favorTags) ? favorTags : []) {
                            const dir = String(tag?.delta || tag?.level || tag?.raw || '').trim();
                            if (/大涨|飙升/.test(dir)) totalFavorDelta += 5;
                            else if (/上升|增加|提高|\+/.test(dir)) totalFavorDelta += 3;
                            else if (/微涨|好转|认可/.test(dir)) totalFavorDelta += 2;
                            else if (/大降|骤降/.test(dir)) totalFavorDelta -= 5;
                            else if (/下降|降低|-/.test(dir)) totalFavorDelta -= 3;
                            else if (/微降|冷淡|不满/.test(dir)) totalFavorDelta -= 2;
                        }
                        if (totalFavorDelta !== 0 && sId) {
                            await enqueueCampOp({
                                v: 1,
                                op: 'survivor-action',
                                survivorId: sId,
                                action: 'chat-favor',
                                delta: Math.max(-10, Math.min(10, totalFavorDelta)),
                            }, '');
                        }
                        const topic = String(pText || '').replace(/\s+/g, ' ').trim();
                        const replyFull = String(reply || '').replace(/\s+/g, ' ').trim();
                        // 避免日常三两句寒暄淹没营地正式编年史；仅在好感变化或深入长谈时归档纪要
                        if (totalFavorDelta === 0 && (topic.length < 24 || replyFull.length < 80)) {
                            return;
                        }
                        const day = preview?.clock?.day || 1;
                        const overview = `在${preview?.camp?.name || '据点'}与${survivorName}交谈，围绕「${topic.slice(0, 40)}」交换了看法。`;
                        const details = `营长谈及「${topic.slice(0, 40)}」，${survivorName}回应：${replyFull.slice(0, 220)}`;
                        const impact = totalFavorDelta !== 0
                            ? `${survivorName}好感 ${totalFavorDelta > 0 ? `+${totalFavorDelta}` : totalFavorDelta}`
                            : '长谈留档';
                        await enqueueCampOp({
                            v: 1,
                            op: 'chronicle-add',
                            chronicleId: `chr_chat_${activeChatSurvivorId}_${Date.now().toString(36)}`,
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
                if (res && res.ok) {
                    chatDraftText = '';
                    showToast(`${surv?.name || '同伴'}已回应`, 'info');
                } else {
                    showToast(res?.message || res?.reason || `${surv?.name || '对方'}暂时没有回应`, 'bad');
                }
            } finally {
                chatSending = false;
                renderCurrentView();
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
            // T22：压境威胁已抵近防线时，顶栏时间推进先弹明确预警并二次确认
            const arrivedThreat = lastView?.preview?.threat?.active?.status === 'arrived';
            const armKey = `${steps}:${reason}`;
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
                showToast('⚠ 压境威胁已抵近防线！推进时间将直接承压，请先前往布防处置或再次点击确认推进', 'bad');
                renderCurrentView();
                return;
            }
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
            highlightedBuildId = null;
            const res = await enqueueCampOp({ v: 1, op: 'build-start', lotId, buildingId }, `已立项：${name}`);
            if (res.ok) {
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
            const sName = lastView?.preview?.survivors?.byId?.[survivorId]?.name || (survivorId === 'lead' ? '营长' : survivorId);
            await enqueueCampOp({ v: 1, op: 'unassign', survivorId }, `已撤回 ${sName}`);
            return;
        }
        if (action === 'remove-draft') {
            const itemId = target.getAttribute('data-draft-id');
            if (!itemId || !lastView?.scope || !draftsStore) return;
            await draftsStore.removeOp(lastView.scope, itemId);
            await refresh();
            showToast('已撤销该待提交操作', 'info');
        }
    }

    // R21：告急补救建议全部由配置推导（不写死设施名）：空岗的产出设施 → 买得起的可建产出设施 → 材料缺口对应的出路
    function buildSupplyRemedies(preview, config, resId) {
        const camp = preview?.camp;
        const bDefs = getBuildingDefsMap(config);
        const resDefs = getResourceDefsMap(config);
        const resName = (id) => resDefs.get(id)?.name || id;
        const lots = Object.values(camp?.lots || {});
        const have = (id) => Number(camp?.resources?.[id]) || 0;
        const lotBiome = (lot) => lot.biome || getZoneById(preview, lot.zoneId || activeZoneId)?.biome || 'yard';
        const openLots = lots.filter((lot) => lot.unlocked && !lot.building && !lot.project);
        const staffGaps = (rid) => lots.flatMap((lot) => {
            if (!lot.building) return [];
            const bDef = bDefs.get(lot.building.buildingId);
            const lv = bDef?.levels?.[(lot.building.level || 1) - 1];
            const slots = Number(lv?.workerSlots) || 0;
            const workers = Array.isArray(lot.workers) ? lot.workers.length : 0;
            if (!(Number(lv?.effects?.produce?.[rid]) > 0) || slots <= 0 || workers >= slots) return [];
            return [{ kind: 'staff', lotId: lot.id, buildingId: lot.building.buildingId, text: `「${bDef?.name || lot.building.buildingId}」· ${lot.label || lot.id} ${workers === 0 ? '空岗' : `缺人 ${workers}/${slots}`}，派人值守即恢复${resName(rid)}产出` }];
        });
        const producers = (rid) => (config?.buildings || []).flatMap((bDef) => {
            const lv1 = bDef.levels?.[0];
            const amt = Number(lv1?.effects?.produce?.[rid]) || 0;
            if (amt <= 0) return [];
            const fitLots = openLots.filter((lot) => (bDef.ring == null || bDef.ring === lot.ring) && isBuildingAllowedInBiome(lotBiome(lot), bDef).ok);
            if (!fitLots.length) return [];
            const missing = Object.entries(lv1.cost || {})
                .filter(([r, a]) => have(r) + 1e-9 < Number(a))
                .map(([r, a]) => ({ resId: r, need: Number(a), have: have(r) }));
            if (missing.length) return [{ bDef, amt, lot: fitLots[0], missing }];
            const lot = fitLots.find((l) => applyBuildStart(
                cloneCampForProbe(camp),
                config,
                { v: 1, op: 'build-start', lotId: l.id, buildingId: bDef.id },
                { day: preview?.clock?.day || 1 },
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
        return `
          <div class="igs-camp-remedy-panel" data-camp-supply-remedy="${escapeHtml(resId)}">
            <div class="igs-camp-remedy-title">${escapeHtml(resLabel)}补救建议</div>
            ${rows || '<div class="igs-camp-remedy-item" data-remedy-kind="none"><span class="igs-camp-remedy-text">据点内暂无可派工或可建的出路</span></div>'}
            <button type="button" class="igs-camp-remedy-item" data-remedy-kind="explore" data-camp-action="switch-tab" data-tab="expedition"><span class="igs-camp-remedy-kind" data-kind="explore">探索</span><span class="igs-camp-remedy-text">外出搜刮物资 · 前往探索页</span></button>
          </div>
        `;
    }

    function renderLotDetailHtml(view) {
        const { config, preview } = view;
        const camp = preview.camp;
        const clock = preview.clock;
        const lotIds = Object.keys(camp.lots || {});
        if (!selectedLotId || !camp.lots[selectedLotId]) {
            selectedLotId = lotIds.find((id) => camp.lots[id].ring === 1 && !camp.lots[id].building)
                || lotIds[0]
                || null;
        }
        const lot = selectedLotId ? camp.lots[selectedLotId] : null;
        if (!lot) {
            return '<div class="igs-camp-section"><div class="igs-camp-section-title">暂无可选地块</div></div>';
        }

        const bDefs = getBuildingDefsMap(config);
        const resDefs = getResourceDefsMap(config);
        const roster = resolveCampRoster(preview, getAbilityScore);
        const assignments = camp.assignments || {};

        const sortAssignCandidates = (list) => list.slice().sort((a, b) => {
            const pa = assignments[a.id] || '';
            const pb = assignments[b.id] || '';
            const rank = (p) => (!p ? 0 : (p.startsWith('build:') ? 2 : 1));
            return rank(pa) - rank(pb) || (a.id === 'lead' ? 1 : -1);
        });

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
                const cur = assignments[r.m.id] ? `（原：${formatAssignmentLabel(assignments[r.m.id], camp, config)}）` : '（闲置）';
                const state = [`体力 ${r.vitals.stamina}`, `精力 ${r.vitals.energy}`];
                if (r.vitalTier.tier !== 'fresh') state.push(r.vitalTier.label);
                if (r.injuryVal > 0) state.push(`${r.injuryTier.label} ${r.injuryVal}%`);
                return `<option value="${escapeHtml(r.m.id)}"${r === chosen ? ' selected' : ''}>${escapeHtml(`${r.m.name} · ${describeSkill(r.m)} · ${state.join(' · ')} ${cur}`)}</option>`;
            }).join('');
            const chosenPrevPost = chosen ? (assignments[chosen.m.id] || '') : '';
            const reassignHint = `<div class="igs-camp-reason" data-camp-reassign-hint="${escapeHtml(post)}"${chosenPrevPost ? '' : ' style="display:none;"'}>${chosenPrevPost ? `⚠ 将从原岗位「${escapeHtml(formatAssignmentLabel(chosenPrevPost, camp, config))}」撤下` : ''}</div>`;
            const hint = rows.every((r) => r.unfit)
                ? `<div class="igs-camp-reason" data-camp-assign-hint="${escapeHtml(post)}">可派成员都已体力归零或重伤，已默认选中 ${escapeHtml(chosen.m.name)}，派出前请确认</div>${reassignHint}`
                : reassignHint;
            return { selectHtml: `<select class="igs-camp-select" data-camp-assign-select="${escapeHtml(post)}">${options}</select>`, hint };
        };
        const strSkill = (m) => { const score = m.abilityScore('str'); return `STR ${score} ×${abilityEfficiencyMultiplier(score).toFixed(2)}`; };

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

        const lotHeader = `
          <div class="igs-camp-section-head">
            <div class="igs-camp-section-title">
              ${headThumbHtml}
              <span>${escapeHtml(lot.label || lot.id)}</span>
            </div>
            <span class="igs-camp-tag" data-tone="${lot.unlocked ? 'accent' : 'bad'}">R${lot.ring} · ${lot.unlocked ? '已解锁' : '未解锁'}</span>
          </div>
        `;

        // 1. 未解锁外环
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
                        <span class="igs-camp-worker-info">${uiArtImg('hammer', 22, 'igs-camp-mini-art')} <strong>${escapeHtml(m.name)}</strong> <span class="igs-camp-tag">STR ${score} · ×${mult.toFixed(2)}</span></span>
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
                ? `${buildPct}% · 现实剩余 ${liveBuildTask.liveRemainingText}`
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
            const lvDef = bDef?.levels?.[curLv - 1];
            const nextLvDef = bDef?.levels?.[curLv] || null;
            const slots = Number(lvDef?.workerSlots) || 0;
            const abKey = bDef?.ability || 'str';
            const effectTags = summarizeEffects(lvDef, resDefs);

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
                            <span class="igs-camp-worker-info">${uiArtImg('people', 22, 'igs-camp-mini-art')} <strong>${escapeHtml(m.name)}</strong> <span class="igs-camp-tag">${ABILITY_LABEL[abKey] || abKey} ${score} · ×${mult.toFixed(2)}</span></span>
                            <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="unassign-worker" data-survivor-id="${escapeHtml(wId)}">撤回</button>
                          </div>
                        `;
                    }).join('')
                    : '<div class="igs-camp-muted-note">空岗</div>';

                const postAssign = activeWorkers.length < slots && candidates.length
                    ? renderAssignSelect(post, candidates, (m) => { const score = m.abilityScore(abKey); return `${abKey.toUpperCase()} ${score} ×${abilityEfficiencyMultiplier(score).toFixed(2)}`; })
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
                    { day: clock.day },
                );
                const nextEffects = summarizeEffects(nextLvDef, resDefs);
                upgradeSection = `
                  <div class="igs-camp-build-card" data-disabled="${probe.ok ? '0' : '1'}">
                    ${buildingArtImg(lot.building.buildingId, bDef?.category, 66, 'igs-camp-card-art', nextLvDef.level)}
                    <div class="igs-camp-build-card-body">
                      <div class="igs-camp-build-top">
                        <span class="igs-camp-build-name">▲ 升级至 Lv.${nextLvDef.level} <span class="igs-camp-tag">${nextLvDef.buildDays} 天</span></span>
                        <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="build-upgrade" data-lot-id="${escapeHtml(lot.id)}" data-building-id="${escapeHtml(lot.building.buildingId)}" data-next-level="${nextLvDef.level}" ${probe.ok ? '' : 'disabled'}>开工升级</button>
                      </div>
                      <div class="igs-camp-kv-row">${renderCostPills(nextLvDef.cost, camp.resources, resDefs)}</div>
                      <div class="igs-camp-kv-row">${nextEffects.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}</div>
                      ${probe.ok ? '' : `<div class="igs-camp-reason">${escapeHtml(probe.message || probe.reason)}</div>`}
                    </div>
                  </div>
                `;
            }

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
                    >拆除（退还 50%）</button>
                  </div>
                `
                : '';

            const curDur = Math.round(Number(lot.durability ?? 100));
            const isDestroyed = curDur <= 0;
            const repRunning = (camp.workQueue || []).some((j) => j && j.status === 'running' && j.kind === 'repair' && j.targetId === lot.id);
            const durStateLabel = isDestroyed ? '（损毁停工）' : (curDur < 40 ? '（受损减产）' : '');
            const durabilityBlock = `
              <div class="igs-work-row" style="flex-direction:row;justify-content:space-between;align-items:center;gap:8px;">
                <span style="font-size:11.5px;color:${curDur < 50 ? '#ff9c9e' : (curDur < 85 ? '#a6c6f0' : '#8edba8')};" data-facility-durability="${curDur}"${isDestroyed ? ' data-facility-stalled="1"' : ''}>
                  设施耐久 <strong>${curDur}%</strong>${durStateLabel}
                </span>
                ${curDur < 98
                    ? (mapViewMode === 'desk'
                        ? `<button type="button" class="igs-camp-btn" data-size="sm" data-variant="primary" data-camp-action="start-camp-work" data-work-kind="repair" data-target-id="${escapeHtml(lot.id)}" ${repRunning ? 'disabled' : ''}>${repRunning ? '抢修中…' : '安排抢修 (现实 30s · 木3 铁2)'}</button>`
                        : `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-desk-lot" data-lot-id="${escapeHtml(lot.id)}">切布防图纸修缮 →</button>`)
                    : (mapViewMode === 'oil'
                        ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-desk-threat">切布防图纸布防 →</button>`
                        : '<span style="font-size:10.5px;color:#8e968e;">结构完好</span>')}
              </div>
            `;

            blocks.push(`
              <div class="igs-camp-section">
                ${lot.project ? '' : lotHeader}
                <div class="igs-camp-feature-banner">
                  ${buildingArtImg(lot.building.buildingId, bDef?.category, 66, 'igs-camp-card-art', curLv)}
                  <div class="igs-camp-feature-info">
                    <div class="igs-camp-kv-row">
                      <span class="igs-camp-tag" data-tone="accent">${escapeHtml(bDef?.name || lot.building.buildingId)} Lv.${curLv}</span>
                      ${isDestroyed ? '<span class="igs-camp-tag" data-tone="bad" data-facility-stalled="1">损毁停工</span>' : ''}
                      ${effectTags.map((t) => `<span class="igs-camp-tag">${escapeHtml(t)}</span>`).join('')}
                    </div>
                  </div>
                </div>
                ${durabilityBlock}
                ${workerSection}
                ${upgradeSection}
                ${demolishBlock}
              </div>
            `);
        }

        // 4. 空地块：按当前地形（biome）筛选专属可建建筑目录，并直观标注地形差异化产出加成！
        if (!lot.building && !lot.project) {
            const lotBiome = lot.biome || getZoneById(preview, lot.zoneId || activeZoneId)?.biome || 'yard';
            const biomeRule = getZoneBiomeRule(lotBiome);
            const ringCandidates = (config.buildings || []).filter((bDef) => bDef.ring == null || bDef.ring === lot.ring);
            const allowedCandidates = [];
            const restrictedNames = [];
            for (const bDef of ringCandidates) {
                const check = isBuildingAllowedInBiome(lotBiome, bDef);
                if (check.ok) allowedCandidates.push(bDef);
                else restrictedNames.push(bDef.name || bDef.id);
            }

            const orderedCandidates = highlightedBuildId
                ? allowedCandidates.slice().sort((a, b) => (a.id === highlightedBuildId ? -1 : (b.id === highlightedBuildId ? 1 : 0)))
                : allowedCandidates;

            const buildCards = orderedCandidates.map((bDef) => {
                const lv1 = bDef.levels?.[0];
                if (!lv1) return '';
                const isHighlighted = Boolean(highlightedBuildId && bDef.id === highlightedBuildId);
                const probe = applyBuildStart(
                    cloneCampForProbe(camp),
                    config,
                    { v: 1, op: 'build-start', lotId: lot.id, buildingId: bDef.id },
                    { day: clock.day },
                );
                const effects = summarizeEffects(lv1, resDefs);
                const biomeBonusTags = [];
                for (const [resId, baseAmt] of Object.entries(lv1.effects?.produce || {})) {
                    const bm = getBiomeResourceMultiplier(lotBiome, resId);
                    if (bm > 1.001) {
                        const rName = resDefs.get(resId)?.name || resId;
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
                return `
                  <div class="igs-camp-build-card" data-disabled="${probe.ok ? '0' : '1'}" data-highlighted="${isHighlighted ? '1' : '0'}" data-camp-build-option="${escapeHtml(bDef.id)}">
                    ${buildingArtImg(bDef.id, bDef.category, 60, 'igs-camp-card-art')}
                    <div class="igs-camp-build-card-body">
                      <div class="igs-camp-build-top">
                        <span class="igs-camp-build-name">${escapeHtml(bDef.name)} ${isHighlighted ? '<span class="igs-camp-tag" data-tone="accent">建议建造</span> ' : ''}<span class="igs-camp-tag">${escapeHtml(buildTimeLabel)}</span></span>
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
                      <div class="igs-camp-kv-row">${renderCostPills(lv1.cost, camp.resources, resDefs)}</div>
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
                ${restrictedNames.length ? `<div class="igs-camp-reason" style="margin-top:6px;">受地形限制，本区不适宜修建：${escapeHtml(restrictedNames.join('、'))}</div>` : ''}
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
                const autoNote = pv?.ok
                    ? `防线迎击：不进战斗，按当前防御 ${formatStockInteger(pv.defense)} 对威胁 ${formatStockInteger(pv.strength)}${pv.weaken ? `（情报已削弱 ${pv.weaken}）` : ''}，直接结算，预测「${pvShort}」。`
                    : '';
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
                <div class="igs-camp-reason">亲自迎战：主角带队进入卡牌战斗，胜负决定战利品与士气。</div>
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
        if (!activeOrders.length && !ownedCornerstones.length) return '';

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
                      ? `<button type="button" class="igs-camp-btn igs-camp-btn-bond" data-variant="primary" data-size="sm" data-camp-action="open-cornerstone-modal" data-order-id="${escapeHtml(ord.id)}">★ 领取基石</button>`
                      : '<span class="igs-camp-tag">进行中</span>'}
                </div>
                <div class="igs-camp-order-desc">${escapeHtml(ord.goalText)}</div>
                <div class="igs-camp-order-bar"><span style="width:${pct}%"></span></div>
              </div>
            `;
        }).join('');

        const ownedHtml = ownedCornerstones.length
            ? `<div class="igs-camp-cs-strip" data-camp-owned-cornerstones="1">${ownedCornerstones.map((c) => `<span class="igs-camp-cs-chip" title="${escapeHtml(`${c.name}（${c.tag}）：${c.desc}`)}">◆ ${escapeHtml(c.name)}</span>`).join('')}</div>`
            : '';

        return `
          <div class="igs-camp-section" data-camp-orders-section="1">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${shelterCrestImg(18, 'igs-camp-head-art')}
                <span>阶段指令 · 废土基石</span>
              </div>
              <span class="igs-camp-tag" data-tone="${activeOrders.some((o) => o.done) ? 'good' : 'accent'}">基石 ${ownedCornerstones.length}</span>
            </div>
            ${orderRows}
            ${ownedHtml}
          </div>
        `;
    }

    function formatMissingCraftMaterials(cost, resources, resDefs) {
        const missing = [];
        for (const [resId, needRaw] of Object.entries(cost || {})) {
            const need = Number(needRaw) || 0;
            const have = Number(resources?.[resId]) || 0;
            if (have + 1e-9 < need) {
                const name = resDefs.get(resId)?.name || OUTCOME_RES_LABEL[resId] || resId;
                missing.push(`${name} ${formatNumber(have)}/${formatNumber(need)}`);
            }
        }
        return missing.length ? `缺 ${missing.join('、')}` : '';
    }

    // Phase 2：营地战备制作（热餐 Buff + 便携战术道具 -> 直通 IGS 卡牌战斗）
    function renderCampArsenalHtml(view) {
        const { config, preview } = view;
        const camp = preview?.camp;
        if (!camp || camp.established === false) return '';
        const resDefs = getResourceDefsMap(config);
        const bag = camp.tacticalBag || {};
        const bagTotal = Object.values(bag).reduce((a, b) => a + (Number(b) || 0), 0);

        const recipeRows = CAMP_CRAFT_RECIPES.map((recipe) => {
            const check = canCraftRecipe(camp, config, recipe.id);
            const cost = resolveRecipeCost(recipe, camp, config);
            const count = recipe.kind === 'item' ? (Number(bag[recipe.id]) || 0) : (camp.battleBuff?.id === recipe.id ? 1 : 0);
            const isFull = recipe.kind === 'buff' ? count >= 1 : count >= (recipe.maxStack || 3);
            const missingLabel = (!check.ok && !isFull) ? formatMissingCraftMaterials(cost, camp.resources, resDefs) : '';
            return `
              <div class="igs-camp-craft-row" data-recipe-id="${escapeHtml(recipe.id)}" data-can-craft="${check.ok ? '1' : '0'}">
                <div class="igs-camp-craft-info">
                  <div class="igs-camp-craft-head">
                    <strong>${escapeHtml(recipe.name)}</strong>
                    <span class="igs-camp-tag" data-tone="${count > 0 ? 'good' : ''}">${recipe.kind === 'buff' ? (count > 0 ? '已备好' : '下场生效') : `${count}/${recipe.maxStack || 3}`}</span>
                    ${missingLabel ? `<span class="igs-camp-tag" data-tone="bad" data-craft-missing="1">${escapeHtml(missingLabel)}</span>` : ''}
                  </div>
                  <div class="igs-camp-craft-tag">${escapeHtml(recipe.shortTag)}</div>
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
                >${isFull ? '已满' : (recipe.kind === 'buff' ? '备餐' : '制作')}</button>
              </div>
            `;
        }).join('');

        return `
          <div class="igs-camp-section" data-camp-arsenal-section="1">
            <div class="igs-camp-section-head">
              <div class="igs-camp-section-title">
                ${uiArtImg('hammer', 18, 'igs-camp-head-art')}
                <span>战备制作</span>
              </div>
              <span class="igs-camp-tag" data-tone="${(camp.battleBuff || bagTotal > 0) ? 'good' : 'accent'}">${camp.battleBuff ? '热餐就绪 · ' : ''}战术包 ${bagTotal}</span>
            </div>
            <div class="igs-camp-craft-list">${recipeRows}</div>
          </div>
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
        const questDests = listUnlockedQuestDestinations(preview);
        const destinations = [...questDests, ...(config?.destinations || [])];
        const byId = preview?.survivors?.byId || {};
        const outIds = collectActiveExpeditionMemberIds(preview?.expeditions);
        const campMembers = Object.values(byId).filter((s) => s && s.status === 'member');
        const activeExps = Object.values(preview?.expeditions?.byId || {}).filter((e) => e.status === 'active');
        const chronicles = sortChroniclesChronologically(preview?.chronicles, { descending: true });
        const turns = Array.isArray(snapshot?.turns) ? [...snapshot.turns].reverse() : [];
        const pendingCount = filterReversibleCampPendingItems(view.pendingItems).length;

        // 保持已选队员列表仅包含当前在营成员
        const validSelected = selectedExpSquad.filter((id) => !outIds.has(id) && byId[id]?.status === 'member');
        const hasLeadSelected = validSelected.includes('lead');
        const selectedModeLabel = validSelected.length
            ? (hasLeadSelected ? `主角带队 (${validSelected.length}人)` : `小队代行 (${validSelected.length}人)`)
            : '请先选人';

        const squadPickerHtml = campMembers.map((m) => {
            const isOut = outIds.has(m.id);
            const selected = !isOut && validSelected.includes(m.id);
            const url = portraitUrls.get(m.id) || '';
            const roleTag = m.id === 'lead' ? (isOut ? '主角·探险中' : '主角') : (isOut ? '探险中' : '');
            return `
              <button
                type="button"
                class="igs-camp-squad-chip"
                data-camp-action="exp-toggle-member"
                data-member-id="${escapeHtml(m.id)}"
                data-selected="${selected ? '1' : '0'}"
                ${isOut ? 'disabled' : ''}
              >
                ${url ? `<img src="${escapeHtml(url)}" alt="">` : ''}
                <span>${escapeHtml(m.name)}${roleTag ? ` · ${roleTag}` : ''}${selected ? ' ✓' : ''}</span>
              </button>
            `;
        }).join('');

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
                    <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="exp-quick-combat" data-exp-id="${escapeHtml(exp.expId)}">⚔️ 进入卡牌战</button>
                    <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="exp-quick-breakout" data-exp-id="${escapeHtml(exp.expId)}">💨 强行突围</button>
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
                        ${canQuickStep ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="exp-quick-step" data-exp-id="${escapeHtml(exp.expId)}">⚡ 快速检定推进</button>` : ''}
                        <button type="button" class="igs-camp-btn" data-variant="${canQuickStep ? '' : 'primary'}" data-size="sm" data-camp-action="command-expedition" data-exp-id="${escapeHtml(exp.expId)}">${hasStoryEncounter ? '📖 沉浸探索 · 剧情遭遇' : (uiSt.needsCommand ? '📖 沉浸探索 · 需指挥' : '📖 沉浸探索')}</button>
                        <button type="button" class="igs-camp-btn" data-variant="danger" data-size="sm" data-camp-action="exp-emergency-retreat" data-exp-id="${escapeHtml(exp.expId)}">紧急撤回</button>
                      </div>
                    ` : `
                      <div class="igs-camp-kv-row" style="margin-top:6px;">
                        ${canQuickStep ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="exp-quick-step" data-exp-id="${escapeHtml(exp.expId)}">⚡ 快速检定推进</button>` : ''}
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="exp-return-now" data-exp-id="${escapeHtml(exp.expId)}">立即结算归队</button>
                      </div>
                    `}
                  </div>
                `;
            }).join('')
            : (quickCompletedBannerHtml ? '' : '<div class="igs-camp-kv-row"><span class="igs-camp-tag">无进行中探险</span></div>');

        const dangerLabelMap = { low: '低危', medium: '中危', high: '高危', extreme: '极危' };
        const expDayMs = clockSync.getDayMs();
        const destCards = destinations.map((d) => {
            const bgSpec = getDestinationBgSpec(d.id, d.name);
            const isQuestRescue = Boolean(d.isQuestRescue);
            const travelTiming = formatSlotsAndRealTime(Math.max(1, Number(d.travelSlots) || 1), expDayMs);
            const descText = d.description || d.desc || d.summary || '';
            return `
          <div class="igs-camp-report-card igs-camp-dest-card" data-dest-card="${escapeHtml(d.id)}" data-danger="${escapeHtml(d.danger || 'medium')}" data-quest-rescue="${isQuestRescue ? '1' : '0'}">
            <div class="igs-camp-dest-media">
              <img class="igs-camp-dest-img" src="${escapeHtml(bgSpec.url)}" alt="${escapeHtml(d.name)}" style="object-position:${escapeHtml(bgSpec.focalPos)};" loading="lazy" decoding="async" draggable="false" />
              <div class="igs-camp-dest-scrim" aria-hidden="true"></div>
              <div class="igs-camp-dest-top">
                <span class="igs-camp-tag" data-tone="${isQuestRescue ? 'bad' : (d.danger === 'low' ? 'good' : (d.danger === 'medium' ? 'accent' : 'bad'))}">${isQuestRescue ? `⚡ 限时搜救 · 剩 ${d.remainDays ?? 1} 天 · ${escapeHtml(travelTiming.gameText)}` : `${escapeHtml(dangerLabelMap[d.danger] || d.danger || '中危')} · ${escapeHtml(travelTiming.gameText)} (现实 ${escapeHtml(travelTiming.realText)})`}</span>
              </div>
            </div>
            <div class="igs-camp-dest-bottom">
              <div>
                <div class="igs-camp-dest-name">${escapeHtml(d.name)}</div>
                ${descText ? `<div class="igs-camp-dest-sub">${escapeHtml(descText)}</div>` : ''}
              </div>
              <div class="igs-camp-kv-row" style="margin-top:6px;">
                <button
                  type="button"
                  class="igs-camp-btn"
                  data-variant="primary"
                  data-size="sm"
                  data-camp-action="exp-depart-squad"
                  data-dest-id="${escapeHtml(d.id)}"
                  ${validSelected.length ? '' : 'disabled'}
                >集结出发 · ${escapeHtml(selectedModeLabel)}</button>
              </div>
            </div>
          </div>
        `;
        }).join('');

        const chronicleCards = chronicles.length
            ? chronicles.slice(0, 12).map((c) => {
                const isAuto = c.source === 'npc-autonomy';
                const kindLabel = isAuto
                    ? '同伴自主处置'
                    : (c.kind === 'expedition' ? '探险纪要' : (c.kind === 'interaction' ? '互动纪要' : '事件纪要'));
                const kindTone = isAuto ? 'good' : (c.kind === 'expedition' ? 'good' : (c.outcome === 'ignored' ? 'bad' : 'accent'));
                const overviewText = c.overview || c.summary || c.title;
                const detailsText = c.details && c.details !== overviewText ? c.details : '';
                const impactText = c.impact || '';
                const metaBits = [
                    c.day ? `第${c.day}天${c.slotName ? `·${c.slotName}` : ''}` : '',
                    c.location ? c.location : '',
                    c.participants?.length ? `参与：${c.participants.join('、')}` : '',
                ].filter(Boolean);
                const tagsHtml = (Array.isArray(c.tags) ? c.tags : []).slice(0, 4)
                    .map((t) => `<span class="igs-camp-chr-chip">${escapeHtml(t)}</span>`)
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

        const formatReportExcerpt = (rawBody) => stripThinkBlocksForReader(rawBody || '')
            .replace(/\[igs-scene:[^\]]*\]/gi, '')
            .replace(/\[igs-fx:[^\]]*\]/gi, '')
            .replace(/\[igs-char:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '$1：「$2」')
            .replace(/\[igs-thought:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '（$1）$2')
            .replace(/\s+/g, ' ')
            .trim();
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

        return `
          <div class="igs-camp-hub-scroll igs-camp-hub-backdrop">
            <div class="igs-camp-warroom">
              <div class="igs-camp-warroom-col">
                <div class="igs-camp-section">
                  <div class="igs-camp-section-head">
                    <span class="igs-camp-section-title">${expeditionIconImg(20, 'igs-camp-head-art')} <span>探险派遣</span></span>
                    <span class="igs-camp-tag" data-tone="accent">${escapeHtml(selectedModeLabel)}</span>
                  </div>
                  <div class="igs-camp-squad-bar" data-camp-squad-bar>${squadPickerHtml}</div>
                  <div class="igs-camp-dest-grid">${destCards}</div>
                </div>
                <div class="igs-camp-section">
                  <div class="igs-camp-section-head">
                    <span class="igs-camp-section-title">${uiArtImg('shield', 20, 'igs-camp-head-art')} <span>进行中探险</span></span>
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-reader">进入剧情</button>
                  </div>
                  <div class="igs-camp-stack-list">${quickCompletedBannerHtml}${activeExpHtml}</div>
                </div>
              </div>
              <div class="igs-camp-warroom-col">
                <div class="igs-camp-section">
                  <div class="igs-camp-section-head">
                    <span class="igs-camp-section-title">${uiArtImg('morale', 20, 'igs-camp-head-art')} <span>营地纪要</span></span>
                    <span class="igs-camp-tag">${chronicles.length} 条</span>
                  </div>
                  <div class="igs-camp-stack-list">${chronicleCards}</div>
                </div>
                <div class="igs-camp-section">
                  <div class="igs-camp-section-head">
                    <span class="igs-camp-section-title">${shelterCrestImg(20, 'igs-camp-head-art')} <span>历史卷宗</span></span>
                    <span class="igs-camp-tag">${turns.length} 份</span>
                  </div>
                  <div class="igs-camp-stack-list">${reportCards}</div>
                </div>
              </div>
            </div>
          </div>
        `;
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
            selectedSurvivorId = activeChatSurvivorId || firstCompanion?.id || survs[0]?.id || null;
        }
        const activeSurv = (selectedSurvivorId && preview?.survivors?.byId?.[selectedSurvivorId]) || survs[0] || null;

        const currentDay = Number(preview?.clock?.day) || 1;
        const campResources = preview?.camp?.resources || {};
        const medResId = resolveCampResourceId(preview?.camp, lastView?.config, ['medicine', 'meds'], '药品');
        const medCount = Math.floor(Number(campResources[medResId]) || 0);
        const foodCount = Math.floor(Number(campResources.food) || 0);
        const waterCount = Math.floor(Number(campResources.water) || 0);
        const giftResId = foodCount >= waterCount ? 'food' : 'water';
        const giftResName = giftResId === 'food' ? '口粮' : '净水';
        const hasGiftRes = Math.max(foodCount, waterCount) >= 1;
        const hasPendingRaid = listPendingRaids(preview).length > 0;
        const campMorale = readMorale(preview?.camp?.morale);
        const rosterDailyNet = estimateDailyNet(preview?.camp, lastView?.config, preview?.startConfig?.difficulty);
        const recruitSupplyImpact = formatRecruitSupplyImpact(preview?.camp, lastView?.config, preview?.startConfig?.difficulty);
        // R32：所有受伤成员卡片 / 聚焦卡直接给「包扎」，药品不足时禁用并写明原因（不再藏在互动菜单里）
        const renderTreatBtn = (surv, { size = 'sm', variant = '' } = {}) => {
            const noMed = medCount < 1;
            return `<button type="button" class="igs-camp-btn" ${variant ? `data-variant="${variant}" ` : ''}${size ? `data-size="${size}" ` : ''}data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="treat" data-resource-id="${escapeHtml(medResId)}" data-camp-treat="${escapeHtml(surv.id)}" title="${noMed ? '药品不足：需 药品×1' : '耗 药品×1 · 治愈伤势 · 好感+4'}" ${noMed || leadAway ? 'disabled' : ''}>${noMed ? '包扎（药品不足）' : '包扎 · 药1'}</button>`;
        };

        const renderActionMenuHtml = (surv) => {
            if (!surv || surv.id === 'lead' || activeInteractMenuId !== surv.id || leadAway) return '';
            const log = surv.actionLog || {};
            const giftedToday = log.giftDay === currentDay;
            const sparredToday = log.sparDay === currentDay;
            const inspiredToday = log.inspireDay === currentDay;
            const opts = [];

            if (surv.status === 'wild') {
                opts.push(`
                  <button type="button" class="igs-camp-act-opt" data-tone="good" data-camp-action="recruit-survivor" data-survivor-id="${escapeHtml(surv.id)}">
                    <span class="igs-camp-act-title">招募入营</span>
                    <span class="igs-camp-act-meta">${escapeHtml(recruitSupplyImpact.detailText)} · 需好感与空床位</span>
                  </button>
                `);
            }
            opts.push(`
              <button type="button" class="igs-camp-act-opt" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="gift" data-resource-id="${escapeHtml(giftResId)}" ${(giftedToday || !hasGiftRes) ? 'disabled' : ''}>
                <span class="igs-camp-act-title">额外配给</span>
                <span class="igs-camp-act-meta">${giftedToday ? '今日已发放配给' : (hasGiftRes ? `耗 ${giftResName}×1 · 好感+5 · 干劲+25%` : '口粮与净水不足')}</span>
              </button>
            `);
            if (surv.status === 'member') {
                opts.push(`
                  <button type="button" class="igs-camp-act-opt" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="spar" ${sparredToday ? 'disabled' : ''}>
                    <span class="igs-camp-act-title">联合特训</span>
                    <span class="igs-camp-act-meta">${sparredToday ? '今日已完成特训' : '耗 1 时段 · 属性+1 · 好感+3'}</span>
                  </button>
                `);
            }
            if (hasPendingRaid || campMorale < 90) {
                const label = hasPendingRaid ? '战前动员' : '火塘鼓舞';
                opts.push(`
                  <button type="button" class="igs-camp-act-opt" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="inspire" ${inspiredToday ? 'disabled' : ''}>
                    <span class="igs-camp-act-title">${label}</span>
                    <span class="igs-camp-act-meta">${inspiredToday ? '今日已鼓舞过' : '士气+4 · 好感+3'}</span>
                  </button>
                `);
            }
            if (surv.status === 'member') {
                const restedToday = log.restDay === currentDay;
                const soleWarn = !restedToday
                    ? getSoleWorkerFacilityWarning(preview?.camp, lastView?.config, surv.id)
                    : null;
                opts.push(`
                  <button type="button" class="igs-camp-act-opt" data-tone="${soleWarn ? 'warn' : 'good'}" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="rest" data-sole-worker-warn="${soleWarn ? '1' : '0'}" ${restedToday ? 'disabled' : ''}>
                    <span class="igs-camp-act-title">${soleWarn ? '安排休整（会致设施停工）' : '安排休整'}</span>
                    <span class="igs-camp-act-meta">${restedToday ? '今日已安排轮休' : (soleWarn ? escapeHtml(soleWarn.detailText) : '暂离岗位歇息 · 恢复体力与精力')}</span>
                  </button>
                `);
                opts.push(`
                  <button type="button" class="igs-camp-act-opt" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(surv.id)}" data-action-kind="goto-assign">
                    <span class="igs-camp-act-title">据点调岗</span>
                    <span class="igs-camp-act-meta">前往据点沙盘指派或更换工位</span>
                  </button>
                `);
            }
            return `<div class="igs-camp-act-menu" data-camp-interact-menu="${escapeHtml(surv.id)}">${opts.join('')}</div>`;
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
            const menuOpen = activeInteractMenuId === s.id && activeInteractMenuScope === 'roster';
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
            return `
              <div class="igs-camp-surv-card" data-surv-card="${escapeHtml(s.id)}" data-is-lead="${s.id === 'lead' ? '1' : '0'}" data-selected="${isSelected ? '1' : '0'}">
                <button type="button" class="igs-camp-surv-select-hit" data-camp-action="select-survivor" data-survivor-id="${escapeHtml(s.id)}" aria-label="检视 ${escapeHtml(s.name)}">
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
                  ${(s.appearance || s.spriteDesc) ? `<div class="igs-camp-surv-appearance" title="${escapeHtml(s.appearance || s.spriteDesc)}">${escapeHtml(s.appearance || s.spriteDesc)}</div>` : ''}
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
                  ${pqLine}
                  ${canChat ? `
                    <div class="igs-camp-kv-row igs-camp-surv-actions">
                      ${nextMilestone
                          ? `<button type="button" class="igs-camp-btn igs-camp-btn-bond" data-variant="primary" data-size="sm" data-camp-action="trigger-bond-event" data-survivor-id="${escapeHtml(s.id)}" data-milestone="${nextMilestone}" ${leadAway ? 'disabled title="外出探险中"' : ''}>★ 羁绊事件 · ${nextMilestone}</button>`
                          : `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="open-npc-chat" data-survivor-id="${escapeHtml(s.id)}" ${leadAway ? 'disabled title="外出探险中"' : ''}>${activeChatSurvivorId === s.id ? '收起对话' : '聊一聊'}</button>`}
                      <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="toggle-interact-menu" data-menu-scope="roster" data-survivor-id="${escapeHtml(s.id)}" data-open="${menuOpen ? '1' : '0'}" ${leadAway ? 'disabled title="外出探险中"' : ''}>互动 ${menuOpen ? '▴' : '▾'}${hasWounds || s.status === 'wild' || vitalTier.id === 'exhausted' || vitalTier.id === 'collapsed' ? '<span class="igs-camp-btn-dot" aria-hidden="true"></span>' : ''}</button>
                      ${hasWounds ? renderTreatBtn(s) : ''}
                      ${needsRest && vitalTier.id !== 'fresh' ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="survivor-do-action" data-survivor-id="${escapeHtml(s.id)}" data-action-kind="rest" data-sole-worker-warn="${soleWarn ? '1' : '0'}" title="${escapeHtml(soleWarn ? soleWarn.detailText : '暂离岗位歇息，恢复体力与精力')}" ${leadAway || restedToday ? 'disabled' : ''}>${restedToday ? '已轮休' : (soleWarn ? '安排休整（会停工）' : '安排休整')}</button>` : ''}
                      ${s.status === 'wild' ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="recruit-survivor" data-survivor-id="${escapeHtml(s.id)}" title="${escapeHtml(recruitSupplyImpact.detailText)}">招募</button>` : ''}
                    </div>
                    ${s.status === 'wild' ? `<div class="igs-camp-surv-meta" data-camp-recruit-cost="1">${escapeHtml(recruitSupplyImpact.shortText)}</div>` : ''}
                    ${soleWarn && needsRest && vitalTier.id !== 'fresh' ? `<div class="igs-camp-surv-meta" data-camp-sole-warn="1">${escapeHtml(soleWarn.detailText)}</div>` : ''}
                    ${menuOpen ? renderActionMenuHtml(s) : ''}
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
            const spMenuOpen = activeInteractMenuId === activeSurv.id && activeInteractMenuScope === 'spotlight';
            const spFavor = activeSurv.dims?.好感 ?? 0;
            const spVitals = ensureSurvivorVitals(activeSurv);
            const spVitalTier = getSurvivorVitalTier(activeSurv);
            const spInjVal = Math.round(Number(activeSurv.injury) || 0);
            const spInjTier = describeInjuryTier(spInjVal);
            const spCountdown = estimateDeathCountdown(activeSurv, preview?.camp, rosterDailyNet);
            const spTraits = activeSurv.id !== 'lead' ? (deriveNpcBehaviorProfile(activeSurv, preview)?.traitLabels || []) : ['据点核心', '指挥决策'];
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
                  </div>
                  ${(activeSurv.id !== 'lead' && activeSurv.status === 'member' && activeSurv.personalQuest) ? `<div class="igs-camp-pq-line" data-done="${activeSurv.personalQuest.completed ? '1' : '0'}">${activeSurv.personalQuest.completed ? '✓' : '◇'} 心愿「${escapeHtml(activeSurv.personalQuest.title)}」· ${escapeHtml(activeSurv.personalQuest.completed ? '已达成' : activeSurv.personalQuest.desc)}</div>` : ''}
                  ${(activeSurv.appearance || activeSurv.spriteDesc) ? `<div class="igs-camp-op-appearance">${escapeHtml(activeSurv.appearance || activeSurv.spriteDesc)}</div>` : ''}
                  ${spCountdown ? `<div class="igs-camp-death-countdown" data-urgent="${spCountdown.days <= 2 ? '1' : '0'}">${spCountdown.days <= 1 ? `⚠ 危殆：次日跨日将致命（预计伤势 +${spCountdown.nextDayGain}%，${describeDeathCountdownAdvice(spCountdown)}）` : `⚠ 按当前趋势约 ${spCountdown.days} 天后致命（次日预计 +${spCountdown.nextDayGain}% · ${describeDeathCountdownAdvice(spCountdown, { short: true })}）`}</div>` : ''}
                  ${spCanChat ? `
                    <div class="igs-camp-op-actions">
                      ${spMilestone
                          ? `<button type="button" class="igs-camp-btn igs-camp-btn-bond" data-variant="primary" data-camp-action="trigger-bond-event" data-survivor-id="${escapeHtml(activeSurv.id)}" data-milestone="${spMilestone}" ${leadAway ? 'disabled' : ''}>★ 羁绊事件 · 信任 ${spMilestone}</button>`
                          : `<button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="open-npc-chat" data-survivor-id="${escapeHtml(activeSurv.id)}" ${leadAway ? 'disabled' : ''}>${activeChatSurvivorId === activeSurv.id ? '收起对话' : '聊一聊'}</button>`}
                      <button type="button" class="igs-camp-btn" data-camp-action="toggle-interact-menu" data-menu-scope="spotlight" data-survivor-id="${escapeHtml(activeSurv.id)}" data-open="${spMenuOpen ? '1' : '0'}" ${leadAway ? 'disabled' : ''}>互动 ${spMenuOpen ? '▴' : '▾'}${spHasWounds || activeSurv.status === 'wild' ? '<span class="igs-camp-btn-dot" aria-hidden="true"></span>' : ''}</button>
                      ${spHasWounds ? renderTreatBtn(activeSurv, { size: '' }) : ''}
                    </div>
                    ${spMenuOpen ? renderActionMenuHtml(activeSurv) : ''}
                  ` : (activeSurv.id === 'lead' && !spOut && spHasWounds ? `
                    <div class="igs-camp-op-actions">
                      ${renderTreatBtn(activeSurv, { size: '', variant: 'primary' })}
                    </div>
                  ` : '')}
                </div>
              </div>
            `;
        }

        let chatBoxHtml = '';
        if (!leadAway && activeChatSurvivorId && preview?.survivors?.byId?.[activeChatSurvivorId]) {
            const targetSurv = preview.survivors.byId[activeChatSurvivorId];
            const thread = survivorNpcChat?.getThread?.(activeChatSurvivorId);
            const msgs = Array.isArray(thread?.messages) ? thread.messages : [];
            chatBoxHtml = `
              <div class="igs-camp-chat-box" data-camp-npc-chat="${escapeHtml(activeChatSurvivorId)}">
                <div class="igs-camp-section-head">
                  <span class="igs-camp-section-title">聊一聊 · ${escapeHtml(targetSurv.name)}</span>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span class="igs-camp-tag" data-tone="accent">好感 ${targetSurv.dims?.好感 ?? 0}</span>
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="escalate-chat-to-event" data-survivor-id="${escapeHtml(activeChatSurvivorId)}">转为剧情事件</button>
                  </div>
                </div>
                <div class="igs-camp-chat-log">
                  ${msgs.length ? msgs.map((m) => `<div class="igs-camp-chat-msg" data-role="${m.role === 'user' ? 'user' : 'npc'}"><strong>${m.role === 'user' ? '你' : escapeHtml(targetSurv.name)}：</strong>${escapeHtml(m.text)}</div>`).join('') : ''}
                </div>
                <div style="display:flex;gap:8px;">
                  <input type="text" class="igs-camp-chat-input" data-camp-chat-input value="${escapeHtml(chatDraftText)}" placeholder="对 ${escapeHtml(targetSurv.name)} 说点什么…" />
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="send-npc-chat" ${chatSending ? 'disabled' : ''}>${chatSending ? '发送中…' : '发送'}</button>
                </div>
              </div>
            `;
        }

        const survDeepRest = describeDeepRestRecovery(preview?.camp);
        const survArrivedWarn = preview?.threat?.active?.status === 'arrived';
        const survRestArmed = survArrivedWarn && threatAdvanceArmedKey === '1:深休整';
        const scheduleBarHtml = renderCampScheduleBarHtml(view);
        return `
          <div class="igs-camp-op-hall">
            ${spotlightHtml}
            <div class="igs-camp-op-roster-col">
              ${leadAway ? '<div class="igs-camp-warn-strip">主角外出探险中</div>' : ''}
              ${chatBoxHtml}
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

    function renderSpecialEventModalHtml(view) {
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
            return `
              <div class="igs-camp-interact-backdrop" data-camp-event-outcome-modal="1">
                <div class="igs-camp-outcome-modal" data-tone="${escapeHtml(tone)}" data-outcome-kind="${escapeHtml(out.kind || 'event')}">
                  <div class="igs-camp-outcome-hero">
                    <img class="igs-camp-outcome-hero-img" src="${escapeHtml(heroUrl)}" alt="${escapeHtml(out.title)}" style="object-position:${escapeHtml(heroPos)};" decoding="async" draggable="false" />
                    <div class="igs-camp-outcome-hero-vignette" aria-hidden="true"></div>
                    <div class="igs-camp-outcome-hero-bar">
                      <span class="igs-camp-tag" data-tone="${escapeHtml(tone)}">${escapeHtml(out.badgeLabel || '处置落定')}</span>
                      <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-event-outcome">× 关闭</button>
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
                    <div class="igs-camp-outcome-foot" style="gap:8px;">
                      ${Number.isInteger(out.storyOutcomeOrdinal) && out.storyOutcomeOrdinal >= 1
                          ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-outcome-story" data-turn-ordinal="${out.storyOutcomeOrdinal}" data-immersive-event-id="${escapeHtml(out.immersiveEventId || '')}">查看完整剧情 →</button>`
                          : ''}
                      <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="close-event-outcome">收下报告</button>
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
        const leadAway = Boolean(leadBusyLock);
        const pregenState = eventRunner?.getEventState?.(ev.id) || null;
        const pregenReady = Boolean(
            eventRunner?.isOpeningReady?.(ev.id)
            || (
                pregenState
                && pregenState.phase === 'opening-ready'
                && (Number.isInteger(pregenState.openingOrdinal) || Boolean(pregenState.staged && pregenState.openingBody))
            ),
        );
        const pregenBusy = Boolean(
            (pregenState && pregenState.phase === 'pregenerating')
            || inFlightPregenIds.has(ev.id),
        );
        const activeThreat = view.preview.threat?.active || null;
        const threatNeedsClue = Boolean(activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < activeThreat.maxIntel);
        const campRes = view.preview.camp?.resources || {};
        const choices = getEventChoices(ev);
        const choiceButtonsHtml = choices.length
            ? `
              <div class="igs-camp-event-choices" data-camp-event-choices="1">
                ${choices.map((ch) => {
                    let canAfford = true;
                    const costLabels = [];
                    const RES_NAMES = { wood: '木材', food: '口粮', water: '净水', scrap: '废铁', medicine: '药品', meds: '药品', power: '电力' };
                    for (const [k, need] of Object.entries(ch.cost || {})) {
                        const amt = Number(need) || 0;
                        if (amt <= 0) continue;
                        const resKey = (k === 'medicine' || k === 'meds')
                            ? resolveCampResourceId(view.preview.camp, view.config, ['medicine', 'meds'], '药品')
                            : k;
                        const label = RES_NAMES[k] || RES_NAMES[resKey] || resKey;
                        costLabels.push(`${label}${formatNumber(amt)}`);
                        if ((Number(campRes[resKey]) || 0) + 1e-9 < amt) {
                            canAfford = false;
                        }
                    }
                    const checkPrev = ch.check
                        ? previewCampSkillCheck({
                            stat: ch.check.stat,
                            dc: Number(ch.check.dc) || 12,
                            score: resolveProtagonistStatScore(view.preview, ch.check.stat, getAbilityScore),
                            bonus: (ev.npcId && ch.check.stat === 'cha' && (Number(view.preview.survivors?.byId?.[ev.npcId]?.dims?.好感) || 0) >= 35) ? 2 : 0,
                        })
                        : null;
                    const checkBadgeHtml = checkPrev
                        ? `<span class="igs-camp-tag" data-tone="${escapeHtml(checkPrev.graspTone)}" style="flex-shrink:0;">${escapeHtml(checkPrev.badgeText)}${ch.check.grantsThreatClue && threatNeedsClue ? ' · 可挖线索' : ''}</span>`
                        : '';
                    const costBadgeHtml = ev.aiGenerated
                        ? (costLabels.length
                            ? `<span class="igs-camp-tag" data-tone="${canAfford ? 'accent' : 'bad'}" style="margin-left:auto;flex-shrink:0;">耗 ${escapeHtml(costLabels.join(' · '))}</span>`
                            : '<span class="igs-camp-tag" data-tone="good" style="margin-left:auto;flex-shrink:0;">无消耗</span>')
                        : '';
                    return `
                      <button
                        type="button"
                        class="igs-camp-event-choice-btn"
                        data-camp-action="resolve-special-event"
                        data-event-id="${escapeHtml(ev.id)}"
                        data-choice-id="${escapeHtml(ch.id)}"
                        ${canAfford ? '' : 'disabled'}
                      >
                        <span class="igs-camp-event-choice-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;width:100%;">
                          <span>${escapeHtml(ch.label)}${canAfford ? '' : '（物资不足）'}</span>
                          ${checkBadgeHtml}
                          ${costBadgeHtml}
                        </span>
                        <span class="igs-camp-event-choice-desc">${escapeHtml(ch.desc || '')}</span>
                      </button>
                    `;
                }).join('')}
              </div>
            `
            : '';

        const storyBody = ev.storyLead && ev.storyLead !== ev.summary
            ? `<div class="igs-camp-event-story" data-ai-story-lead="1">${escapeHtml(ev.storyLead)}</div>`
            : `<div style="font-size:13.5px;line-height:1.65;color:#e2e8f0;">${escapeHtml(ev.summary)}</div>`;

        const handleBtnLabel = leadAway
            ? (leadBusyLock?.kind === 'expedition' ? '主角外出中' : '主角忙碌中')
            : (pregenReady ? '⚡ 亲赴现场 →' : (pregenBusy ? '亲赴现场…' : '亲赴现场 →'));
        const customDraft = eventCustomDraftById.get(ev.id) || '';
        const customRowHtml = typeof onSubmitCustomEventAction === 'function'
            ? `
                <div style="display:flex;align-items:center;gap:8px;padding-top:4px;">
                  <input
                    type="text"
                    class="igs-camp-chat-input"
                    data-camp-event-custom-input="1"
                    data-event-id="${escapeHtml(ev.id)}"
                    value="${escapeHtml(customDraft)}"
                    placeholder="或者写下你的处置…"
                    maxlength="240"
                    ${leadAway ? 'disabled' : ''}
                  />
                  <button
                    type="button"
                    class="igs-camp-btn"
                    data-size="sm"
                    data-camp-action="resolve-special-event-custom"
                    data-event-id="${escapeHtml(ev.id)}"
                    ${leadAway ? 'disabled' : ''}
                  >亲自处置</button>
                </div>
              `
            : '';

        const evCurDay = Math.max(1, Number(view?.preview?.clock?.day) || 1);
        const evWindow = formatEventWindowRemainText(ev, evCurDay);
        return `
          <div class="igs-camp-interact-backdrop" data-camp-event-modal="1" data-event-id="${escapeHtml(ev.id)}" data-ai-event="${ev.aiGenerated ? '1' : '0'}">
            <div class="igs-camp-event-modal">
              <div class="igs-camp-section-head igs-camp-modal-head">
                <div class="igs-camp-section-title">
                  <span class="igs-camp-tag" data-tone="${kindTone}">${escapeHtml(kindLabel)}</span>
                  <span class="igs-camp-tag" data-tone="${escapeHtml(evWindow.tone)}" data-event-window-tag="1">${escapeHtml(evWindow.label)}</span>
                  <span>${escapeHtml(ev.title)}</span>
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-special-event">× 关闭</button>
              </div>
              <div style="padding:16px;display:flex;flex-direction:column;gap:14px;">
                ${storyBody}
                ${choiceButtonsHtml}
                ${customRowHtml}
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-top:10px;margin-top:4px;">
                  <div style="display:flex;gap:8px;">
                    <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-special-event">稍后</button>
                    <button type="button" class="igs-camp-btn" data-variant="${ev.kind === 'npc_visit' ? '' : 'danger'}" data-size="sm" data-camp-action="ignore-special-event" data-event-id="${escapeHtml(ev.id)}">${ev.kind === 'npc_visit' ? '改日再聊' : '不管了'}</button>
                  </div>
                  <button type="button" class="igs-camp-btn" data-variant="${pregenReady && !leadAway ? 'primary' : ''}" data-pregen-ready="${pregenReady ? '1' : '0'}" data-size="sm" data-camp-action="trigger-special-event" data-event-id="${escapeHtml(ev.id)}" ${leadAway ? 'disabled' : ''}>${escapeHtml(handleBtnLabel)}</button>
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
        return `
          <div class="igs-camp-interact-backdrop" data-camp-cornerstone-modal="1" data-order-id="${escapeHtml(ord.id)}">
            <div class="igs-camp-cs-modal">
              <div class="igs-camp-section-head igs-camp-modal-head">
                <div class="igs-camp-section-title">
                  <span class="igs-camp-tag" data-tone="good">指令达成</span>
                  <span>${escapeHtml(ord.title)} · 废土基石三选一</span>
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-cornerstone-modal">× 稍后</button>
              </div>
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
                    <strong class="igs-camp-cs-name">◆ ${escapeHtml(cs.name)}</strong>
                    <span class="igs-camp-cs-desc">${escapeHtml(cs.desc)}</span>
                    <span class="igs-camp-cs-cta">确立此基石</span>
                  </button>
                `).join('')}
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
        return `
          <div class="igs-camp-interact-backdrop" data-camp-fullmoon-modal="1">
            <div class="igs-camp-event-modal">
              <div class="igs-camp-section-head igs-camp-modal-head">
                <div class="igs-camp-section-title">
                  <span class="igs-camp-tag" data-tone="good">第一幕通关</span>
                  <span>第 ${ms.fullMoonDay || 28} 天 · 满月破围战报</span>
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="dismiss-full-moon">× 关闭</button>
              </div>
              <div style="padding:18px;display:flex;flex-direction:column;gap:14px;">
                <div style="font-size:14px;line-height:1.7;color:#e8edf5;">
                  据点「<strong>${escapeHtml(view.preview.camp?.name || '避难所')}</strong>」成功扛住了铁锈帮满月总攻！第二幕无尽求生已自动开启，此后每 14 天将迎来更强外荒原大潮。
                </div>
                <div class="igs-camp-fullmoon-stats">
                  <div class="igs-camp-fm-stat"><span>在册成员</span><strong>${liveMembers} 人</strong></div>
                  <div class="igs-camp-fm-stat"><span>据点防御</span><strong>${liveDefense}</strong></div>
                  <div class="igs-camp-fm-stat"><span>营地士气</span><strong>${liveMorale}</strong></div>
                  <div class="igs-camp-fm-stat"><span>击退袭击</span><strong>${liveRepelled} 次</strong></div>
                  <div class="igs-camp-fm-stat"><span>废土基石</span><strong>${liveCornerstones} 枚</strong></div>
                </div>
                <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
                  <button type="button" class="igs-camp-btn" data-camp-action="dismiss-full-moon">继续第二幕求生</button>
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="full-moon-epilogue">开启满月庆功终章</button>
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
        // 若用户刚在游戏内手动点了「休整 +6h」或「结束今日」，立即刷新锚点避免重复计算
        const manualJumped = Boolean(saved && saved.lastTotalSlots !== curTotalSlots && curTotalSlots > saved.lastTotalSlots);
        const anchorUtcMs = (!saved || manualJumped) ? nowUtc : saved.anchorUtcMs;
        const carriedSubSlotMs = (!saved || manualJumped) ? 0 : saved.carriedSubSlotMs;

        const adv = computeSyncedRealtimeAdvance({
            state: preview,
            anchorUtcMs,
            nowUtcMs: nowUtc,
            dayMs,
            carriedSubSlotMs,
        });
        latestRtAdvance = adv;

        if (!adv.active) {
            const preservedSubMs = (saved && saved.lastTotalSlots === curTotalSlots)
                ? Math.max(Number(saved.carriedSubSlotMs) || 0, Math.round((latestRtAdvance?.subSlotRatio || 0) * (dayMs / 4)))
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
                    await enqueueCampOp({ v: 1, op: 'camp-work-complete', jobId }, '');
                }
                let remSlots = adv.advanceSlots;
                while (remSlots > 0) {
                    const step = Math.min(4, remSlots);
                    await enqueueCampOp({ v: 1, op: 'clock', advance: step, reason: '现实时间同步推进' }, '');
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
                    const stopText = adv.stoppedBy === 'threat-due'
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
        const thHud = getThreatHudView(preview, { dayMs, subSlotRatio: adv.subSlotRatio });
        const cdEl = root?.querySelector('[data-live-threat-countdown="1"]');
        if (cdEl && thHud) {
            cdEl.textContent = thHud.arrived ? '已抵近防线' : `${thHud.timing.gameText} · ${thHud.timing.realRemainText || `现实剩余 ${thHud.timing.realText}`}`;
        }
        for (const t of adv.tasks || []) {
            const bar = root?.querySelector(`[data-live-job-bar="${t.id}"]`);
            const txt = root?.querySelector(`[data-live-job-rem="${t.id}"]`);
            if (bar) bar.style.width = `${t.liveProgressPct}%`;
            if (txt) txt.textContent = `${t.liveProgressPct}% · 现实剩余 ${t.liveRemainingText}`;
        }
    }

    function startRtHeartbeat() {
        stopRtHeartbeat();
        rtHeartbeatCount = 0;
        void clockSync.sync().then(() => syncRealtimeClockTick({ allowOfflineBanner: true })).catch(() => {});
        rtHeartbeatTimer = setInterval(() => {
            if (!isOpen || destroyed) return;
            rtHeartbeatCount += 1;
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
            await enqueueCampOp({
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

    function renderOilBuildingUseHtml(view) {
        const preview = view?.preview;
        const camp = preview?.camp;
        const config = view?.config;
        if (!preview || !camp) return '';
        const resDefs = getResourceDefsMap(config);
        const byId = preview?.survivors?.byId || {};
        const zoneLots = Object.values(getLotsForZone(camp, activeZoneId));
        let lot = selectedLotId ? camp.lots?.[selectedLotId] : null;
        if (!lot || !lot.building) {
            lot = zoneLots.find((l) => l && l.building) || Object.values(camp.lots || {}).find((l) => l && l.building) || null;
        }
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
                      <button
                        type="button"
                        class="igs-oil-crew-card"
                        data-camp-action="interact-survivor"
                        data-survivor-id="${escapeHtml(s.id)}"
                        data-location-label="${escapeHtml(bName)}"
                      >
                        <span class="igs-oil-crew-avatar">
                          ${url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(s.name)}">` : `<em>${escapeHtml((s.name || '?').slice(0, 1))}</em>`}
                        </span>
                        <span class="igs-oil-crew-meta">
                          <strong>${escapeHtml(s.name || s.id)}</strong>
                          <span>${escapeHtml(s.roleTitle || '值守中')}</span>
                        </span>
                        <span class="igs-oil-crew-talk">攀谈 →</span>
                      </button>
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
                    <div style="display:flex;justify-content:space-between;font-size:11px;color:#a8cef2;">
                      <span>▶ 处理中</span>
                      <span data-live-job-rem="${escapeHtml(act.runningJobId)}">${livePct}% · 现实剩余 ${escapeHtml(liveRem)}</span>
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
            const quickRecipes = CAMP_CRAFT_RECIPES.slice(0, 3).map((rec) => {
                const check = canCraftRecipe(camp, config, rec.id);
                const cost = resolveRecipeCost(rec, camp, config);
                const missingLabel = !check.ok ? formatMissingCraftMaterials(cost, camp.resources, resDefs) : '';
                return `
                  <div class="igs-threat-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="font-size:12.5px;color:#e8edf5;">${escapeHtml(rec.name)}</strong>
                      <div style="display:flex;align-items:center;gap:4px;">
                        ${missingLabel ? `<span class="igs-camp-tag" data-tone="bad" data-craft-missing="1">${escapeHtml(missingLabel)}</span>` : ''}
                        <span class="igs-camp-tag">${escapeHtml(rec.shortTag || '战备')}</span>
                      </div>
                    </div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                      <div class="igs-camp-kv-row">${renderCostPills(cost, camp.resources, resDefs)}</div>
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
        return `
          <div class="igs-threat-drawer igs-oil-use-drawer">
            <div class="igs-camp-feature-banner">
              ${buildingArtImg(lot.building.buildingId, useView.bDef?.category, 66, 'igs-camp-card-art', useView.level)}
              <div class="igs-camp-feature-info">
                <div style="font-family:var(--igs-serif,serif);font-size:15px;font-weight:700;color:#edf2f8;">${escapeHtml(bName)} · Lv.${useView.level}</div>
                <div class="igs-camp-kv-row" style="margin-top:4px;">
                  <span class="igs-camp-tag" ${durDestroyed ? 'data-tone="bad" data-facility-stalled="1"' : ''} style="color:${durColor};">完好度 ${durVal}%${durDestroyed ? ' · 损毁停工' : ''}</span>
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

    function renderQuestsDrawerHtml(view) {
        const preview = view?.preview;
        if (!preview) return '';
        const activeList = listActiveQuests(preview);
        const completedList = Array.isArray(preview.quests?.completed) ? [...preview.quests.completed].reverse().slice(0, 5) : [];
        const unlockedZones = listUnlockedZones(preview);
        const zoneNameOf = (zId) => unlockedZones.find((z) => z.id === zId)?.name || `${preview?.camp?.name || '据点'}内院`;
        const activeExps = Object.values(preview?.expeditions?.byId || {}).filter((e) => e && e.status === 'active');
        const livingNonLeadCount = Object.values(preview?.survivors?.byId || {})
            .filter((s) => s && s.id !== 'lead' && s.status !== 'dead' && s.status !== 'hostile').length;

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
            : `
              <div class="igs-threat-card">
                <div style="font-size:12px;color:#aebbc9;line-height:1.5;">营地眼下暂未挂起追查案件。若察觉异状，可立刻派人摸排起底。</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="quest-start-case" data-archetype-id="faint_radio_sos">追踪求救电波</button>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="quest-start-case" data-archetype-id="predator_blood_trail">追查夜袭血迹</button>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="quest-start-case" data-archetype-id="stolen_antibiotics">追查失窃药品</button>
                  ${livingNonLeadCount >= 2 ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="quest-start-case" data-archetype-id="missing_child">搜寻走失同伴</button>' : ''}
                </div>
              </div>
            `;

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

        return `<div class="igs-threat-drawer">${activeHtml}${historyHtml}</div>`;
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
                .map(([k, n]) => `${shortRes[k] || resDefs.get(k)?.name || k}${n}`);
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
            ${bedsHtml || '<div class="igs-threat-card"><span style="font-size:11.5px;color:#8e9bad;">当前分区无垦殖菜畦。</span></div>'}
            <div class="igs-camp-section-head" style="margin-top:8px;">
              <span class="igs-camp-section-title">废土畜棚</span>
            </div>
            ${pensHtml || '<div class="igs-threat-card"><span style="font-size:11.5px;color:#8e9bad;">当前分区无畜棚。</span></div>'}
          </div>
        `;
    }

    function renderStoryArchiveModalHtml(view) {
        if (!storyArchiveOpen) return '';
        const turns = Array.isArray(view?.snapshot?.turns) ? view.snapshot.turns : [];
        const items = turns.slice().reverse().map((t, revIdx) => {
            const ordinal = Number.isInteger(t?.ordinal) ? t.ordinal : (turns.length - revIdx);
            const rawBody = String(t?.body || '');
            const rawInput = String(t?.input || '');
            const sceneM = /\[igs-scene:([^|\]]+)(?:\|([^|\]]+))?(?:\|([^\]]+))?\]/i.exec(rawBody);
            const sceneTitle = sceneM ? String(sceneM[1] || '').trim() : '';
            const timeLabel = sceneM ? String(sceneM[2] || '').trim() : '';
            const dayM = /第\s*(\d+)\s*天/.exec(`${rawInput} ${rawBody}`);
            const dayTag = dayM ? `第 ${dayM[1]} 天` : '';
            let kindTag = '主线剧情';
            if (ordinal === 1) kindTag = '序幕启程';
            else if (/\[主角带队探险/.test(rawInput)) kindTag = '带队探险';
            else if (/营地事件|特殊事件|沉浸式/.test(rawInput)) kindTag = '营地事件';
            else if (/羁绊|畅聊|谈谈|互动/.test(rawInput)) kindTag = '同伴互动';
            const cleanBody = stripThinkBlocksForReader(rawBody)
                .replace(/\[igs-scene:[^\]]*\]/gi, '')
                .replace(/\[igs-fx:[^\]]*\]/gi, '')
                .replace(/\[igs-char:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '$1：「$2」')
                .replace(/\[igs-thought:([^|\]]+)\|[^|\]]*\|([^\]]+)\]/gi, '（$1）$2')
                .replace(/\[igs-[^\]]+\]/gi, '')
                .replace(/\[surv:[^\]]+\]/gi, '')
                .replace(/<[^>]+>/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            const excerpt = cleanBody.slice(0, 120) || '（点击进入阅读本幕正文）';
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

        return `
          <div class="igs-story-archive-backdrop" data-camp-story-archive-modal="1">
            <div class="igs-story-archive-modal" role="dialog" aria-label="过往剧情目录">
              <div class="igs-story-archive-head">
                <div style="display:flex;align-items:center;gap:8px;">
                  <strong style="font-size:14.5px;color:#edf2f8;letter-spacing:0.08em;">过往剧情目录</strong>
                  <span class="igs-camp-tag">共 ${turns.length} 幕</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                  ${turns.length ? '<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="open-reader">继续最新剧情 →</button>' : ''}
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-story-archive">× 关闭</button>
                </div>
              </div>
              <div class="igs-story-archive-list">
                ${items || '<div class="igs-camp-reason" style="padding:20px;text-align:center;">尚无已记录的过往剧情章节</div>'}
              </div>
            </div>
          </div>
        `;
    }

    function renderClueNoticeModalHtml() {
        if (!activeClueNotice) return '';
        const n = activeClueNotice;
        return `
          <div class="igs-camp-modal-backdrop" data-camp-clue-modal="1">
            <div class="igs-camp-modal-card igs-clue-modal-card">
              <div class="igs-camp-section-head">
                <span class="igs-camp-section-title">◈ ${escapeHtml(n.markerLabel)}</span>
                <span class="igs-camp-tag" data-tone="accent">${escapeHtml(n.title)}</span>
              </div>
              <div class="igs-clue-modal-body">${escapeHtml(n.discoveryText)}</div>
              ${n.unlockedExpedition ? `
                <div class="igs-clue-modal-unlock">⚡ 已锁定外部目标：<strong>${escapeHtml(n.unlockedExpedition.name)}</strong></div>
              ` : (n.nextHint ? `<div class="igs-clue-modal-hint">${escapeHtml(n.nextHint)}</div>` : '')}
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
                ${n.unlockedExpedition
                    ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="clue-go-expedition">立刻整队出征 →</button>`
                    : ''}
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="dismiss-clue-notice">收起</button>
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
        const readiness = evaluateThreatReadiness(activeThreat, camp);
        const threatForecast = previewThreatAutoDefense(preview, view.config, activeThreat);
        const forecastHtml = renderThreatForecastBoxHtml(threatForecast, { attrName: 'data-threat-modal-forecast' });
        const actLbl = threatHud.actionLabels || getThreatActionLabels(threatHud);
        const leadAwayNow = isLeadAway(preview);
        const hasIntel = (Number(threatHud.intelLevel) || 0) > 0;
        const badgeText = triggerInfo.arrived
            ? (triggerInfo.isDay14Major ? `⚡ 第 ${triggerInfo.day} 天大潮压境` : '⚡ 威胁已抵近防线')
            : `⚡ 第 ${triggerInfo.day} 天重大威胁临近`;
        const canDirectCombat = Boolean(actLbl.canDirectCombat || activeThreat.isCombatThreat);
        const primaryCombatAction = actLbl.isUnknown ? 'encounter-threat' : 'fight-threat-combat';
        const primaryCombatLabel = actLbl.isUnknown ? '⚔️ 直面迎战（卡牌战/遭遇）' : '⚔️ 迎战（卡牌战）';
        const checkActionLabel = '🎲 策略周旋 / 检定';
        const modalKey = triggerInfo.key || `${resolveRtScopeKey(view)}|${activeThreat.id}|d${triggerInfo.day}`;

        return `
          <div class="igs-camp-interact-backdrop" data-camp-threat-arrival-modal="1" data-threat-id="${escapeHtml(activeThreat.id)}" data-day14-major="${triggerInfo.isDay14Major ? '1' : '0'}">
            <div class="igs-threat-arrival-modal" role="dialog" aria-label="威胁抵近迎战决策">
              <div class="igs-threat-arrival-head">
                <div>
                  <span class="igs-camp-tag" data-tone="bad">${escapeHtml(badgeText)}</span>
                  <h3>${escapeHtml(threatHud.displayTitle)}</h3>
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="dismiss-threat-arrival-modal" data-threat-modal-key="${escapeHtml(modalKey)}">× 关闭</button>
              </div>
              <div class="igs-threat-arrival-body">
                <div class="igs-threat-arrival-omen">${escapeHtml(threatHud.displaySubtitle)}</div>
                <div class="igs-threat-arrival-meta">
                  <span class="igs-camp-tag" data-tone="bad">${hasIntel ? `威胁强度 ${formatStockInteger(activeThreat.severity)}` : '威胁强度 未明'}</span>
                  <span class="igs-camp-tag" data-tone="accent">当前防御 ${formatStockInteger(camp.defense)}</span>
                  <span class="igs-camp-tag">线索 ${threatHud.intelLevel}/${threatHud.maxIntel}</span>
                  ${readiness ? `<span class="igs-threat-readiness-pill" data-adv="${escapeHtml(readiness.advantageMode)}">态势 · ${escapeHtml(readiness.label)}</span>` : ''}
                  <span class="igs-camp-tag" data-tone="${leadAwayNow ? 'warn' : 'good'}">${leadAwayNow ? '主角外出中 · 暂无法亲征' : '主角在营 · 可亲率迎战'}</span>
                </div>
                ${forecastHtml}
                <div class="igs-threat-arrival-actions">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="defer-threat-arrival-modal" data-threat-modal-key="${escapeHtml(modalKey)}">暂缓整备（进入备战抽屉）</button>
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="resolve-threat-check" data-threat-id="${escapeHtml(activeThreat.id)}" data-from-arrival-modal="1" data-threat-modal-key="${escapeHtml(modalKey)}">${escapeHtml(checkActionLabel)}</button>
                  ${(actLbl.isUnknown || canDirectCombat) ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="${primaryCombatAction}" data-from-arrival-modal="1" data-threat-modal-key="${escapeHtml(modalKey)}" ${leadAwayNow ? 'disabled title="主角正在外带队探险，暂无法亲率迎战"' : ''}>${escapeHtml(primaryCombatLabel)}</button>` : ''}
                </div>
              </div>
            </div>
          </div>
        `;
    }

    function renderThreatAndPrepDrawerHtml(view) {
        const preview = view?.preview;
        const camp = preview?.camp;
        const config = view?.config;
        if (!preview || !camp) return '';
        const resDefs = getResourceDefsMap(config);
        const dayMs = clockSync.getDayMs();
        const activeThreat = preview.threat?.active || null;
        const threatHud = getThreatHudView(preview, { dayMs, subSlotRatio: latestRtAdvance?.subSlotRatio || 0 });
        const readiness = activeThreat ? evaluateThreatReadiness(activeThreat, camp) : null;
        const deployed = new Set(camp.deployedPreps || []);
        const runningJobs = (camp.workQueue || []).filter((j) => j && j.status === 'running');
        const liveTaskMap = new Map((latestRtAdvance?.tasks || []).map((t) => [t.id, t]));
        const reconRunning = runningJobs.some((j) => j.kind === 'recon');

        const damagedLots = Object.values(camp.lots || {})
            .filter((l) => l && l.building && (Number(l.durability ?? 100) < 98));

        const prepCardsHtml = COUNTER_PREP_CATALOG.map((def) => {
            const isDeployed = deployed.has(def.id);
            const isRunning = runningJobs.some((j) => j.kind === 'prep' && j.targetId === def.id);
            const isRec = Boolean(threatHud?.recommendedPreps?.some((r) => r.id === def.id));
            const prepTiming = def.instant ? null : formatSlotsAndRealTime(def.durationSlots || 0, dayMs);
            const durLabel = prepTiming ? `${prepTiming.gameText} · 现实 ${prepTiming.realText}` : '即时';
            return `
              <div class="igs-threat-card" data-adv="${isDeployed ? 'advantage' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:12.5px;color:#e8edf5;">${escapeHtml(def.name)}${isRec ? ' <span class="igs-camp-tag" data-tone="good">克制</span>' : ''}</strong>
                  <span style="font-size:10.5px;color:#8e9bad;">${durLabel}</span>
                </div>
                <div style="font-size:11px;color:#a5b2c4;line-height:1.35;">${escapeHtml(def.shortTag)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">${renderCostPills(def.cost, camp.resources, resDefs)}</div>
                  <button
                    type="button"
                    class="igs-camp-btn"
                    data-size="sm"
                    data-variant="${isRec && !isDeployed ? 'primary' : ''}"
                    data-camp-action="start-camp-work"
                    data-work-kind="prep"
                    data-target-id="${escapeHtml(def.id)}"
                    ${isRunning || (isDeployed && !def.instant) ? 'disabled' : ''}
                  >${isRunning ? '施工中' : (isDeployed ? (def.instant ? '解除' : '就绪') : (def.instant ? '开启' : '布置'))}</button>
                </div>
              </div>
            `;
        }).join('');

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
                  <span style="color:#a8cef2;" title="尾部为现实剩余时间，有作业进行时随现实流逝倒计时">${threatHud.arrived ? '⚡ 已抵近防线' : `${escapeHtml(threatHud.timing.gameText)} · ${escapeHtml(threatHud.timing.realRemainText || `现实剩余 ${threatHud.timing.realText}`)}`}</span>
                  ${readiness ? `<span class="igs-threat-readiness-pill" data-adv="${escapeHtml(readiness.advantageMode)}" aria-label="当前战备态势">态势 · ${escapeHtml(readiness.label)}</span>` : ''}
                </div>
                ${threatHud.cluesFound.length ? `
                  <div style="display:flex;flex-direction:column;gap:4px;padding-top:6px;margin-top:2px;">
                    ${threatHud.cluesFound.map((c) => `<div style="font-size:11px;color:#d6e0ee;">✦ ${escapeHtml(c.sourceName)}：${escapeHtml(c.text)}</div>`).join('')}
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
                <div style="font-size:11.5px;font-weight:700;color:#a8cef2;">施工队列</div>
                ${runningJobs.map((job) => {
                    const live = liveTaskMap.get(job.id);
                    const pct = live ? live.liveProgressPct : Math.round(((job.progressSlots || 0) / Math.max(0.05, job.durationSlots || 0.3)) * 100);
                    const remTxt = live ? live.liveRemainingText : formatDurationMmSs(((job.durationSlots || 0.3) - (job.progressSlots || 0)) * (dayMs / 4));
                    return `
                      <div class="igs-work-row">
                        <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#e8edf5;">
                          <span>${escapeHtml(job.label)}</span>
                          <span data-live-job-rem="${escapeHtml(job.id)}">${pct}% · 现实剩余 ${escapeHtml(remTxt)}</span>
                        </div>
                        <div class="igs-work-bar-track"><div class="igs-work-bar-fill" data-live-job-bar="${escapeHtml(job.id)}" style="width:${pct}%"></div></div>
                      </div>
                    `;
                }).join('')}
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

            <div style="font-size:11.5px;font-weight:700;color:#c2cfe0;margin-top:2px;">防务工事</div>
            <div style="display:flex;flex-direction:column;gap:7px;">${prepCardsHtml}</div>
          </div>
        `;
    }

    function renderInteractModalHtml(view) {
        if (!interactState || !view?.preview) return '';
        const preview = view.preview;
        const camp = preview.camp;
        const byId = preview.survivors?.byId || {};
        const targetSurv = byId[interactState.targetId];
        if (!targetSurv) return '';

        const isSelfOnly = targetSurv.id === 'lead';
        const nearbyObjs = (interactState.nearbyEntries || [])
            .map((entry) => byId[entry.id])
            .filter((s) => s && s.id !== targetSurv.id && s.id !== 'lead');
        const assignedPost = camp?.assignments?.[targetSurv.id] || '';
        const greeting = buildQuickGreeting({
            target: targetSurv,
            companions: [],
            camp,
            locationLabel: interactState.locationLabel,
            assignedPost,
            seed: interactState.seed,
        });
        const outlook = greeting.outlook || assessInteractionOutlook({ participants: [targetSurv], camp });

        const url = portraitUrls.get(targetSurv.id) || '';
        const stageFigure = `
          <div class="igs-camp-interact-figure" data-primary="1">
            ${url
                ? `<img class="igs-camp-interact-portrait" src="${escapeHtml(url)}" alt="${escapeHtml(targetSurv.name)}" decoding="async" draggable="false">`
                : `<div class="igs-camp-surv-portrait" style="display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:800;color:#dce8f8;">${escapeHtml(String(targetSurv.name || '?').slice(0, 1))}</div>`}
            <span class="igs-camp-tag" data-tone="accent" style="margin-top:-10px;position:relative;z-index:2;">${escapeHtml(targetSurv.name)} · ${escapeHtml(targetSurv.roleTitle || '幸存者')}</span>
          </div>
        `;

        const greetLinesHtml = greeting.speakerLines.map((line) => `
          <div class="igs-camp-greet-line" data-tone="${escapeHtml(greeting.tone)}">
            <strong>${escapeHtml(line.name)}：</strong>「${escapeHtml(line.text)}」
          </div>
        `).join('');

        const outlookBadgesHtml = (outlook.badges || []).map(
            (b) => `<span class="igs-camp-tag" data-tone="${escapeHtml(b.tone || '')}">${escapeHtml(b.label)}</span>`,
        ).join('');

        const nearbyTagHtml = nearbyObjs.length > 0
            ? `<span class="igs-camp-tag" data-tone="accent" data-camp-nearby-tag>附近：${escapeHtml(nearbyObjs.map((s) => s.name).join('、'))}</span>`
            : '';
        const recalledTagHtml = '';

        return `
          <div class="igs-camp-interact-backdrop" data-camp-interact-modal="1" data-target-id="${escapeHtml(targetSurv.id)}">
            <div class="igs-camp-interact-modal">
              <div class="igs-camp-section-head igs-camp-modal-head">
                <div class="igs-camp-section-title">
                  <span>${escapeHtml(targetSurv.name)}</span>
                  <span class="igs-camp-tag" data-tone="accent">${escapeHtml(interactState.locationLabel || '营地')}</span>
                  ${!isSelfOnly ? `<span class="igs-camp-tag">好感 ${targetSurv.dims?.好感 ?? 0}</span>` : ''}
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="interact-close">× 关闭</button>
              </div>
              <div class="igs-camp-interact-stage">${stageFigure}</div>
              <div class="igs-camp-interact-body">
                <div class="igs-camp-greet-list">${greetLinesHtml}</div>
                <div class="igs-camp-kv-row">${outlookBadgesHtml}${nearbyTagHtml}${recalledTagHtml}</div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <input type="text" class="igs-camp-chat-input" data-camp-interact-topic value="${escapeHtml(interactState.customTopic || '')}" placeholder="聊点什么…" />
                </div>
                <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
                  <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="interact-cycle-greeting">换一句</button>
                  ${(() => {
                      if (isSelfOnly) return '';
                      const activeThr = preview.threat?.active;
                      const canProbe = Boolean(activeThr && activeThr.status !== 'resolved' && activeThr.intelLevel < activeThr.maxIntel);
                      if (!canProbe) return '';
                      const curDay = Number(preview.clock?.day) || 1;
                      const probedToday = targetSurv.actionLog?.probeClueDay === curDay;
                      const favor = Number(targetSurv.dims?.好感) || 0;
                      const trustBonus = favor >= 50 ? 3 : (favor >= 25 ? 2 : (favor >= 10 ? 1 : 0));
                      const stat = /医|工|修|技|电/.test(String(targetSurv.roleTitle || '')) ? 'wis' : 'cha';
                      const prev = previewCampSkillCheck({
                          stat,
                          dc: 12,
                          score: resolveProtagonistStatScore(preview, stat, getAbilityScore),
                          bonus: trustBonus,
                      });
                      return `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="probe-survivor-clue" data-survivor-id="${escapeHtml(targetSurv.id)}" ${probedToday ? 'disabled' : ''}>${probedToday ? '今日已试探' : `打探异动（${escapeHtml(prev.badgeText)}）`}</button>`;
                  })()}
                  ${isSelfOnly
                      ? `<button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="sync-and-open-reader">巡视据点</button>`
                      : `<button type="button" class="igs-camp-btn" data-variant="primary" data-camp-action="interact-deep-start">触发事件</button>`}
                </div>
              </div>
            </div>
          </div>
        `;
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
            ...(Array.isArray(r.morale?.breakdown) ? r.morale.breakdown : []),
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
                .map(([k, v]) => `${resNameMap.get(k) || k} ${v > 0 ? `+${formatNumber(v)}` : formatNumber(v)}`);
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
                const name = resNameMap.get(k) || k;
                const afterVal = Number(r.resourcesAfter?.[k]) || 0;
                const tone = v < 0 ? 'bad' : 'good';
                return `<span class="igs-camp-tag" data-tone="${tone}">${escapeHtml(name)} ${formatDailyDelta(v)}（余 ${formatStockInteger(afterVal)}）</span>`;
            }).join('')
            : '<span class="igs-daily-muted">各项物资净变动为 0</span>';

        const aggregatedShortages = aggregateShortages(shortages);
        const shortageHtml = aggregatedShortages.length
            ? `<div class="igs-daily-sub-alert" data-daily-shortages="1">物资短缺：${aggregatedShortages.map((s) => `${escapeHtml(resNameMap.get(s.resource) || s.resource)}（缺口 ${formatNumber(s.deficit)}）`).join('、')}</div>`
            : '';

        // T18：跨日产出骤降归因（低士气工效扣减 / 设施损毁）
        const prodDropNotes = [];
        if ((Number(r.morale?.workPenalty) || 0) > 0) {
            prodDropNotes.push(`低士气工效 -${Math.round(Number(r.morale.workPenalty) * 100)}%`);
        }
        const damagedFacilityNames = Object.values(view?.preview?.camp?.lots || {})
            .filter((l) => l?.building && Number.isFinite(Number(l.durability)) && Number(l.durability) < 80)
            .map((l) => {
                const dur = Math.round(Number(l.durability));
                const bn = bNameMap.get(l.building.buildingId) || l.building.buildingId;
                return dur <= 0 ? `${bn}损毁停工(0%)` : `${bn}受损(${dur}%)`;
            });
        if (damagedFacilityNames.length > 0) {
            prodDropNotes.push(`设施影响：${damagedFacilityNames.slice(0, 3).join('、')}`);
        }
        const prodAttributionHtml = prodDropNotes.length
            ? `<div class="igs-daily-muted" data-daily-prod-attribution="1" style="margin-top:4px;">净产受限归因：${escapeHtml(prodDropNotes.join(' · '))}</div>`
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

        return `
          <div class="igs-camp-interact-backdrop igs-daily-backdrop" data-camp-daily-report-modal="1">
            <div class="igs-camp-outcome-modal igs-daily-report-modal" role="dialog" aria-label="跨日结算汇总">
              <div class="igs-daily-head">
                <div>
                  <span class="igs-camp-tag" data-tone="accent">跨日汇总 · 第 ${r.settledDay} 天 → 第 ${r.nextDay} 天</span>
                  <h2>黎明结算简报</h2>
                </div>
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-daily-report">× 收起</button>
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
              <div class="igs-daily-foot">
                <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="close-daily-report">知悉，开始新的一天</button>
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
            <div class="igs-camp-outcome-modal igs-death-modal" data-tone="bad" role="dialog" aria-label="同伴阵亡告别">
              <div class="igs-emotion-art-slot" data-art-slot="death-farewell" data-has-art="1">
                <img class="igs-emotion-art-img" src="${escapeHtml(getEmotionArtUrl('death-farewell'))}" alt="寒夜失伴 · 永诀" decoding="async">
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
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="close-death-modal">默哀并查看跨日汇总</button>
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
        return `
          <div class="igs-camp-interact-backdrop igs-gameover-backdrop" data-camp-gameover-modal="1">
            <div class="igs-camp-outcome-modal igs-gameover-modal" data-tone="bad" role="dialog" aria-label="营地陷落">
              <div class="igs-emotion-art-slot" data-art-slot="gameover-scene" data-gameover-kind="${escapeHtml(goKind)}" data-has-art="1">
                <img class="igs-emotion-art-img" src="${escapeHtml(getEmotionArtUrl(goKind === 'shortage' ? 'gameover-shortage' : 'gameover-burnout'))}" alt="${escapeHtml(resolvedGoTitle)}" decoding="async">
                <div class="igs-emotion-art-scrim" aria-hidden="true"></div>
              </div>
              <div class="igs-gameover-head">
                <span class="igs-camp-tag" data-tone="bad">据点终结 · GAME OVER</span>
                <h2>${escapeHtml(resolvedGoTitle)}</h2>
                <div class="igs-gameover-sub">第 ${day} 天 · ${escapeHtml(camp.name || '避难所')}</div>
              </div>
              <div class="igs-gameover-body">
                <p data-gameover-summary="1">${escapeHtml(goSummaryText)}</p>
                <ul class="igs-daily-list" data-gameover-review="1">
                  ${reviewLines.map((l) => `<li data-tone="bad">${escapeHtml(l)}</li>`).join('')}
                </ul>
                <div class="igs-camp-outcome-chips">
                  <span class="igs-camp-tag" data-tone="accent">坚持 ${day} 天</span>
                  <span class="igs-camp-tag">建成设施 ${builtCount} 座</span>
                  <span class="igs-camp-tag" data-tone="bad">累计罹难 ${deathsCount} 人</span>
                </div>
                <div class="igs-camp-outcome-foot" style="margin-top:16px;">
                  ${typeof onOpenReader === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-story-archive">翻阅过往剧情</button>' : ''}
                  <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="close">返回酒馆重开</button>
                </div>
              </div>
            </div>
          </div>
        `;
    }

    function renderCurrentView() {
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
                  </div>
                </div>
                <div class="igs-camp-toast" data-camp-toast data-show="0"></div>
              </div>
            `;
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
        const moraleTier = morale >= 55 ? 'good' : (morale >= 30 ? 'warn' : 'bad');
        const isExploreBusy = snapshot?.status === 'busy' || snapshot?.status === 'preparing';
        const isRecovery = snapshot?.status === 'recovery-required';
        const pendingBackfill = Math.max(0, Number(snapshot?.pendingTableBackfillCount) || 0);
        const quest = deriveActiveSystemQuest(preview);
        const campTitle = camp.name || '据点主界面';
        const turnCount = snapshot?.turns?.length || 0;
        const survCount = Object.keys(preview?.survivors?.byId || {}).length;

        const supplyCriticals = [];
        const resourceChips = (config.resources || []).map((r) => {
            const val = Number(camp.resources?.[r.id]) || 0;
            const rawDelta = Number(dailyNet[r.id]) || 0;
            const delta = Math.abs(rawDelta) < 1e-6 ? 0 : rawDelta;
            const sign = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : 'zero');
            const stockText = formatStockInteger(val);
            const deltaText = delta === 0 ? '' : formatDailyDelta(delta, { withUnit: true });
            const deltaShort = delta === 0 ? '0' : formatDailyDelta(delta);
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
              <div class="igs-camp-chip" data-camp-res="${escapeHtml(r.id)}" data-critical="${isCritical ? '1' : '0'}" title="${escapeHtml(tip)}">
                ${resourceArtImg(r.icon || r.id, 16, 'igs-camp-hud-art')}
                <span class="igs-chip-label">${escapeHtml(r.name)}</span>
                <span class="igs-chip-val">${stockText}</span>
                ${deltaText ? `<span class="igs-chip-delta" data-sign="${sign}">${deltaText}</span>` : ''}
                ${critLabel ? `<span class="igs-chip-alert">${escapeHtml(critLabel)}</span>` : ''}
              </div>
            `;
        }).join('');

        const unlockedZones = listUnlockedZones(preview);
        const activeZone = getZoneById(preview, activeZoneId);
        if (activeZone && activeZone.id !== activeZoneId) activeZoneId = activeZone.id;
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
        }
        const activeExpeditions = Object.values(preview?.expeditions?.byId || {}).filter((e) => e && e.status === 'active');
        const mapExpeditions = pendingDepartIds.size > 0
            ? [...activeExpeditions, { expId: '__pending_depart__', status: 'active', squad: Array.from(pendingDepartIds) }]
            : activeExpeditions;
        const ledExpeditionUiObj = {};
        for (const [k, v] of ledExpUi.entries()) ledExpeditionUiObj[k] = { ...v };
        const allPendingSpecialEvents = listActiveSpecialEvents(preview);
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
        const realtimeInfo = {
            active: Boolean(latestRtAdvance?.active),
            runningCount: Number(latestRtAdvance?.runningCount) || 0,
        };
        const immersiveEvent = activeZone.id === 'kiln_yard' ? (eventRunner?.getState?.() || null) : null;
        const eventStatesById = {};
        for (const ev of activeSpecialEvents) {
            if (ev?.id) {
                const st = eventRunner?.getEventState?.(ev.id);
                if (st) eventStatesById[ev.id] = st;
            }
        }

        const normalizedActiveDrawer = normalizeDrawerTab(activeDrawer);
        if (normalizedActiveDrawer !== activeDrawer) activeDrawer = normalizedActiveDrawer;
        const collapseGrace = getMoraleCollapseGraceInfo(camp);
        const urgentAlertBits = [];
        if (collapseGrace) {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill igs-camp-collapse-alert" data-camp-collapse-alert="1" data-tone="bad" data-camp-action="switch-tab" data-tab="survivors">! ${escapeHtml(collapseGrace.urgentText)}</button>`);
        }
        for (const sc of supplyCriticals) {
            const pillText = sc.val <= 0
                ? `${sc.name}已断供 · 成员将持续加重伤势`
                : `${sc.name}告急 · 仅够 ${sc.daysLeft < 1 ? '不足 1' : sc.daysLeft.toFixed(1)} 天`;
            const remedyOpen = supplyRemedyResId === sc.id;
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-supply-alert="${escapeHtml(sc.id)}" data-camp-action="open-supply-remedy" data-resource-id="${escapeHtml(sc.id)}" data-open="${remedyOpen ? '1' : '0'}">! ${escapeHtml(pillText)} ${remedyOpen ? '▴' : '▾'}</button>`);
            if (remedyOpen) urgentAlertBits.push(renderSupplyRemedyHtml(preview, config, sc.id, sc.name));
        }
        const livingMembersForRisk = Object.values(preview?.survivors?.byId || {}).filter((s) => s && s.status === 'member');
        let mostUrgentDeath = null;
        for (const m of livingMembersForRisk) {
            const cd = estimateDeathCountdown(m, camp, dailyNet);
            if (cd && cd.days <= 3 && (!mostUrgentDeath || cd.days < mostUrgentDeath.days)) {
                mostUrgentDeath = { name: m.name || m.id, ...cd };
            }
        }
        if (mostUrgentDeath) {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-death-alert="1" data-camp-action="switch-tab" data-tab="survivors">! 危殆 · ${escapeHtml(mostUrgentDeath.name)}${mostUrgentDeath.days <= 1 ? '次日将致命' : `约 ${mostUrgentDeath.days} 天后致命`} · ${escapeHtml(describeDeathCountdownAdvice(mostUrgentDeath, { short: true }))}</button>`);
        }
        if (activeRaidsList.length > 0 && activeDrawer !== 'threat') {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-action="open-drawer" data-drawer="threat">! 袭击警报 · ${escapeHtml(activeRaidsList[0].title || '敌袭临近')}</button>`);
        } else if (activeIncidentsList.length > 0 && activeDrawer !== 'threat') {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-action="open-drawer" data-drawer="threat">! 营地危机</button>`);
        }
        if (allPendingSpecialEvents.length > 0) {
            const firstEv = allPendingSpecialEvents[0];
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-camp-pending-event-alert="1" data-camp-action="open-special-event" data-event-id="${escapeHtml(firstEv.id)}">● 待处理事件（${allPendingSpecialEvents.length}）· ${escapeHtml(firstEv.title || '营地事件')} · ${escapeHtml(pendingEventDeadlineText)}</button>`);
        }
        if (unassignedProjectLot && activeDrawer !== 'lot') {
            urgentAlertBits.push(`<button type="button" class="igs-camp-urgent-pill" data-tone="warn" data-camp-action="open-drawer" data-drawer="lot" data-lot-id="${escapeHtml(unassignedProjectLot.id)}">施工缺人 · ${escapeHtml(unassignedProjectLot.label || unassignedProjectLot.id)}</button>`);
        }
        const urgentAlertHtml = urgentAlertBits.join('');
        const drawerOpen = Boolean(activeDrawer);
        const drawerTab = activeDrawer || 'lot';

        const mainBodyHtml = activeTab === 'expedition'
            ? renderExpeditionAndReportsTabHtml(lastView)
            : (activeTab === 'survivors'
                ? renderSurvivorsAndChatTabHtml(lastView)
                : `
                  <div class="igs-camp-body" data-drawer-open="${drawerOpen ? '1' : '0'}">
                    <div class="igs-camp-map-pane">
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
                          quest,
                          urgentAlertHtml,
                          viewMode: mapViewMode,
                          threatHud,
                          realtimeInfo,
                          immersiveEvent,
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
                      })}
                      ${offlineCatchupBanner ? `
                        <div class="igs-offline-banner" data-camp-offline-banner="1">
                          <span>${escapeHtml(offlineCatchupBanner)}</span>
                          <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="dismiss-offline-banner">知道了</button>
                        </div>
                      ` : ''}
                    </div>
                    <div class="igs-camp-side-pane" data-open="${drawerOpen ? '1' : '0'}" data-drawer-tab="${escapeHtml(drawerTab)}" data-single-facility="${drawerTab === 'lot' ? '1' : '0'}">
                      <div class="igs-camp-drawer-bar">
                        ${drawerTab === 'lot'
                            ? (() => {
                                const selLot = selectedLotId ? camp?.lots?.[selectedLotId] : null;
                                const bDefsMap = getBuildingDefsMap(lastView?.config || {});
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
                                  ${(mapViewMode === 'desk' || threatUrgentCount > 0 || drawerTab === 'threat') ? `<button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="threat" data-active="${drawerTab === 'threat' ? '1' : '0'}">布防${threatUrgentCount > 0 ? ` !${threatUrgentCount}` : (threatHud?.arrived ? ' !' : '')}</button>` : ''}
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="quests" data-active="${drawerTab === 'quests' ? '1' : '0'}">调查${activeQuests.length ? ` (${activeQuests.length})` : ''}</button>
                                  ${mapViewMode === 'desk' ? `<button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="zones" data-active="${drawerTab === 'zones' ? '1' : '0'}">拓疆</button>` : ''}
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="orders" data-active="${drawerTab === 'orders' ? '1' : '0'}">指令${ordersReadyCount > 0 ? ` (${ordersReadyCount})` : ''}</button>
                                  <button type="button" class="igs-camp-drawer-tab" data-camp-action="open-drawer" data-drawer="arsenal" data-active="${drawerTab === 'arsenal' ? '1' : '0'}">战备</button>
                                </div>
                            `}
                        <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close-drawer">× 收起</button>
                      </div>
                      <div class="igs-camp-detail-scroll">
                        <div class="igs-camp-drawer-pane" data-drawer-pane="lot" data-active="${drawerTab === 'lot' ? '1' : '0'}">
                          ${mapViewMode === 'desk'
                              ? renderLotDetailHtml(lastView)
                              : renderOilBuildingUseHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="homestead" data-active="${drawerTab === 'homestead' ? '1' : '0'}">
                          ${renderHomesteadDrawerHtml(lastView)}
                        </div>
                        <div class="igs-camp-drawer-pane" data-drawer-pane="threat" data-active="${drawerTab === 'threat' ? '1' : '0'}">
                          ${renderThreatAndPrepDrawerHtml(lastView)}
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
                        <div class="igs-camp-drawer-pane" data-drawer-pane="arsenal" data-active="${drawerTab === 'arsenal' ? '1' : '0'}">
                          ${renderCampArsenalHtml(lastView)}
                        </div>
                      </div>
                      ${renderPendingDrawerHtml(lastView)}
                    </div>
                  </div>
                `);

        const interactModalHtml = renderInteractModalHtml(lastView);
        const currentScopeKey = resolveRtScopeKey(lastView);
        // 跨日与紧急弹层串行优先级：
        // deathFarewell → dailySettle → outcomePending → gameOver（既有跨日串行队列）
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

        // 清晨/打开营地存在未处理事件时，在无更高优先级弹层且主角空闲时自动弹出首条事件（按 eventId + day 去重）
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
            const firstPendingEv = allPendingSpecialEvents[0];
            if (firstPendingEv?.id) {
                const autoKey = `${currentScopeKey}|${firstPendingEv.id}|d${curDayNum}`;
                if (!autoShownEventKeys.has(autoKey)) {
                    autoShownEventKeys.add(autoKey);
                    activeEventModalId = firstPendingEv.id;
                    activeEventAutoPopped = true;
                }
            }
        }
        const specialEventModalHtml = (
            (outcomePending && (deathFarewellModalHtml || dailySettleModalHtml))
            || (!outcomePending && (higherPriorityModalActive || threatArrivalModalHtml))
        )
            ? ''
            : renderSpecialEventModalHtml(lastView);
        const cornerstoneModalHtml = renderCornerstoneModalHtml(lastView);
        const fullMoonModalHtml = renderFullMoonModalHtml(lastView);
        const clueNoticeModalHtml = renderClueNoticeModalHtml();
        const storyArchiveModalHtml = renderStoryArchiveModalHtml(lastView);
        const leadSurv = preview?.survivors?.byId?.lead || null;
        const leadVitals = leadSurv ? ensureSurvivorVitals(leadSurv) : { stamina: 100, energy: 100 };
        const leadVitalTier = leadSurv ? getSurvivorVitalTier(leadSurv) : { id: 'fresh', tone: 'good', label: '精力充沛' };

        const deepRestInfo = describeDeepRestRecovery(camp);
        const dockArrivedWarn = Boolean(threatHud?.arrived);
        const dockRestArmed = dockArrivedWarn && threatAdvanceArmedKey === '1:深休整';
        const dockHtml = activeTab === 'build'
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
                    title="${escapeHtml(dockArrivedWarn ? `⚠ 压境威胁已抵近防线！${deepRestInfo.detailHint}，需二次点击确认` : deepRestInfo.detailHint)}"
                  >
                    <span>${dockRestArmed ? '确认深休整' : (dockArrivedWarn ? '⚠ 深休整 +6h' : '深休整 +6h')}</span>
                    <span class="igs-camp-dock-badge" data-tone="good">体+${deepRestInfo.staminaGain}/精+${deepRestInfo.energyGain}</span>
                  </button>
                ` : ''}
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="quests" data-active="${activeDrawer === 'quests' ? '1' : '0'}">
                  <span>调查</span>
                  ${activeQuests.length
                      ? `<span class="igs-camp-dock-badge" data-tone="accent">${activeQuests.length}</span>`
                      : `<span class="igs-camp-dock-badge">0</span>`}
                </button>
                ${mapViewMode === 'desk'
                    ? `<button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="threat" data-active="${activeDrawer === 'threat' ? '1' : '0'}" title="${escapeHtml(threatHud ? formatThreatIntelCapTitle(threatHud.intelLevel, threatHud.maxIntel) : '情报、袭击响应与防务工事')}">
                        <span>布防</span>
                        ${threatUrgentCount > 0
                            ? `<span class="igs-camp-dock-badge" data-tone="bad">!${threatUrgentCount}</span>`
                            : (threatHud?.arrived
                                ? `<span class="igs-camp-dock-badge" data-tone="bad">⚡</span>`
                                : `<span class="igs-camp-dock-badge" data-tone="${threatHud && threatHud.intelLevel > 0 ? 'accent' : ''}">${threatHud ? `${threatHud.intelLevel}/${threatHud.maxIntel}` : '0'}</span>`)}
                      </button>`
                    : `<button type="button" class="igs-camp-dock-btn" data-camp-action="open-desk-threat" title="${escapeHtml(threatHud ? formatThreatIntelCapTitle(threatHud.intelLevel, threatHud.maxIntel) : '切换至布防图纸处理袭击、修缮与工事')}">
                        <span>布防</span>
                        ${threatUrgentCount > 0
                            ? `<span class="igs-camp-dock-badge" data-tone="bad">!${threatUrgentCount}</span>`
                            : (threatHud?.arrived
                                ? `<span class="igs-camp-dock-badge" data-tone="bad">⚡</span>`
                                : `<span class="igs-camp-dock-badge">${threatHud ? `${threatHud.intelLevel}/${threatHud.maxIntel}` : '0'}</span>`)}
                      </button>`}
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="orders" data-active="${activeDrawer === 'orders' ? '1' : '0'}" title="${ordersReadyCount > 0 ? `有 ${ordersReadyCount} 项指令可领取` : '营地指令与基石'}">
                  <span>指令</span>
                  <span class="igs-camp-dock-badge" ${ordersReadyCount > 0 ? 'data-tone="accent"' : ''}>${ordersReadyCount}</span>
                </button>
                <button type="button" class="igs-camp-dock-btn" data-camp-action="toggle-drawer" data-drawer="arsenal" data-active="${activeDrawer === 'arsenal' ? '1' : '0'}">
                  <span>战备</span>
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
        const dayRemainHours = remainingSlotsToday * 6;
        el.innerHTML = `
          <div class="igs-camp-shell" data-camp-day="${clock.day}" data-camp-slot="${clock.slotIndex}" data-view-mode="${activeTab === 'build' ? mapViewMode : 'oil'}">
            <div class="igs-camp-header">
              <div class="igs-camp-title-row">
                ${shelterCrestImg(32, 'igs-camp-crest')}
                <div class="igs-camp-title-meta">
                  <h2 class="igs-camp-title">${escapeHtml(campTitle)}</h2>
                  <div class="igs-camp-title-badges">
                    <div class="igs-clock-chronometer" data-live-clock-chronometer="1" data-running="${realtimeInfo.active ? '1' : '0'}" data-phase="${escapeHtml(clock24.phaseKey)}" title="${realtimeInfo.active ? '存在进行中的工程/作业：现实时间正在同步推动游戏时钟与每日补给消耗，全部完工后自动停表' : '当前无进行中作业，时钟暂停；开启施工、侦查或建筑作业时，现实时间将同步推进游戏时钟'}">
                      <span class="igs-clock-dial" data-live-clock-dial="1" style="--igs-dial-deg:${clock24.dialDeg}deg;" aria-hidden="true">
                        <span class="igs-clock-dial-hand"></span>
                      </span>
                      <span class="igs-clock-readout">
                        <strong class="igs-clock-day">第 ${clock24.day} 天</strong>
                        <em class="igs-clock-hhmm" data-live-clock-hhmm="1">${escapeHtml(clock24.hhmm)}</em>
                        <span class="igs-clock-phase" data-live-clock-phase="1">${escapeHtml(clock24.phaseLabel)}</span>
                      </span>
                    </div>
                    <span class="igs-camp-explore-tag" data-busy="${isExploreBusy ? '1' : '0'}"><span class="igs-camp-status-dot"></span>${isRecovery ? '局势待定' : (isExploreBusy ? '探索中' : '营地运转')}</span>
                  </div>
                </div>
              </div>
              <div class="igs-camp-tabs">
                <button type="button" class="igs-camp-tab" data-camp-action="switch-tab" data-tab="build" data-active="${activeTab === 'build' ? '1' : '0'}"${allPendingSpecialEvents.length > 0 ? ` title="有 ${allPendingSpecialEvents.length} 个未过期营地事件待处理（${escapeHtml(pendingEventDeadlineText)}）"` : ''}>${shelterCrestImg(16, 'igs-camp-tab-art')}<span>据点</span>${allPendingSpecialEvents.length > 0 ? `<span class="igs-tab-event-dot" data-pending-events="${allPendingSpecialEvents.length}" aria-label="有待处理营地事件"></span><em class="igs-tab-count igs-tab-event-badge">${escapeHtml(pendingEventDeadlineText)}</em>` : ''}</button>
                <button type="button" class="igs-camp-tab" data-camp-action="switch-tab" data-tab="expedition" data-active="${activeTab === 'expedition' ? '1' : '0'}">${expeditionIconImg(16, 'igs-camp-tab-art')}<span>探索</span>${activeExpeditions.length > 0 ? `<em class="igs-tab-count">${activeExpeditions.length}</em>` : ''}</button>
                <button type="button" class="igs-camp-tab" data-camp-action="switch-tab" data-tab="survivors" data-active="${activeTab === 'survivors' ? '1' : '0'}">${uiArtImg('people', 16, 'igs-camp-tab-art')}<span>成员</span><em class="igs-tab-count">${survCount}</em></button>
              </div>
              <div class="igs-camp-header-actions">
                ${(() => {
                    const arrivedWarn = Boolean(threatHud?.arrived);
                    const warnAttr = arrivedWarn ? ' data-threat-arrived-warn="1"' : '';
                    const warnTitle = arrivedWarn ? '⚠ 压境威胁已抵近防线！推进时间将直接承压，需二次点击确认' : '';
                    if (leadAway) {
                        const leadExp = activeExpeditions.find((e) => Array.isArray(e.squad) && e.squad.includes('lead')) || activeExpeditions[0] || null;
                        const expArmKey = '1:探险推进';
                        const expArmed = arrivedWarn && threatAdvanceArmedKey === expArmKey;
                        return `
                          <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="clock-advance" data-steps="1" data-reason="探险推进" data-expedition-advance="1"${warnAttr} title="${escapeHtml(warnTitle || '推进 6 小时并同步营地工期与外派进度')}">${expArmed ? '确认推进 (+6h)' : '探险中 · 推进 +6h'}</button>
                          ${leadExp
                              ? `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="header-command-expedition" data-exp-id="${escapeHtml(leadExp.expId)}" title="前往探险现场继续指挥或归队">探险现场 →</button>`
                              : `<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="switch-tab" data-tab="expedition">查看探险</button>`}
                        `;
                    }
                    const restArmKey = '1:营地休整';
                    const endArmKey = `${remainingSlotsToday}:结束今日`;
                    const restArmed = arrivedWarn && threatAdvanceArmedKey === restArmKey;
                    const endArmed = arrivedWarn && threatAdvanceArmedKey === endArmKey;
                    return `
                      <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="clock-advance" data-steps="1" data-reason="营地休整"${warnAttr} title="${escapeHtml(warnTitle || deepRestInfo.detailHint)}">${restArmed ? '确认休整 +6h' : (arrivedWarn ? '⚠ 休整 +6h' : '休整 +6h')}</button>
                      <button type="button" class="igs-camp-btn" data-variant="primary" data-size="sm" data-camp-action="clock-advance" data-steps="${remainingSlotsToday}" data-reason="结束今日"${warnAttr}${warnTitle ? ` title="${escapeHtml(warnTitle)}"` : ''}>${endArmed ? `确认结束今日 (+${dayRemainHours}h)` : (arrivedWarn ? `⚠ 结束今日 (+${dayRemainHours}h)` : `结束今日 (+${dayRemainHours}h)`)}</button>
                    `;
                })()}
                ${typeof onOpenReader === 'function' ? '<button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="open-story-archive" title="浏览过往剧情目录">剧情</button>' : ''}
                <button type="button" class="igs-camp-btn" data-size="sm" data-camp-action="close">${primaryMode ? '返回酒馆' : '× 关闭'}</button>
              </div>
            </div>

            ${mainBodyHtml}

            <div class="igs-camp-hud">
              <div class="igs-camp-metrics">
                <div class="igs-camp-chip" data-camp-metric="lead-vitals" data-tone="${leadVitalTier.tone}" title="营长体力 ${Math.round(leadVitals.stamina)} / 精力 ${Math.round(leadVitals.energy)}（${escapeHtml(leadVitalTier.label)}）；疲惫或透支时需烤火、喝热汤或安排休整">
                  <span class="igs-chip-label">体/精</span>
                  <span class="igs-chip-val">${Math.round(leadVitals.stamina)}/${Math.round(leadVitals.energy)}</span>
                </div>
                <div class="igs-camp-chip" data-camp-metric="morale" data-collapse-grace="${collapseGrace ? '1' : '0'}"${collapseGrace ? ` title="${escapeHtml(collapseGrace.urgentText)}"` : ''}>
                  ${uiArtImg('morale', 16, 'igs-camp-hud-art')}
                  <span class="igs-chip-label">士气</span>
                  <span class="igs-chip-val">${morale}</span>
                  <span class="igs-camp-morale-bar"><span class="igs-camp-morale-fill" data-tier="${moraleTier}" style="width:${morale}%"></span></span>
                  ${collapseGrace ? `<span class="igs-chip-collapse-tag" data-camp-morale-grace-tag="1">${escapeHtml(collapseGrace.hudBadge)}</span>` : ''}
                </div>
                <div class="igs-camp-chip" data-camp-metric="defense">
                  ${uiArtImg('shield', 16, 'igs-camp-hud-art')}
                  <span class="igs-chip-label">防御</span>
                  <span class="igs-chip-val">${formatStockInteger(camp.defense)}</span>
                </div>
                <div class="igs-camp-chip" data-camp-metric="beds">
                  ${uiArtImg('bed', 16, 'igs-camp-hud-art')}
                  <span class="igs-chip-label">床位</span>
                  <span class="igs-chip-val">${camp.memberCount}/${camp.beds}</span>
                </div>
              </div>
              <div class="igs-camp-resources">${resourceChips}</div>
              ${dockHtml}
            </div>

            ${interactModalHtml}
            ${specialEventModalHtml}
            ${threatArrivalModalHtml}
            ${cornerstoneModalHtml}
            ${fullMoonModalHtml}
            ${clueNoticeModalHtml}
            ${storyArchiveModalHtml}
            ${dailySettleModalHtml}
            ${deathFarewellModalHtml}
            ${gameOverModalHtml}

            <div class="igs-camp-toast" data-camp-toast data-show="0"></div>
          </div>
        `;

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
        if (!launcher) return;
        const unlocked = isCampUnlockedFromView(lastView);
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
        launcher.innerHTML = `${shelterCrestImg(20, 'igs-camp-hud-art')}<span>营地部署</span><span class="igs-camp-launcher-badge" data-camp-launcher-badge style="display:none"></span>`;
        launcher.addEventListener('click', () => { void toggle(); });
        host.appendChild(launcher);
        updateLauncherBadge();
        if (!lastView) void refresh().catch(() => {});
        return { ok: true, element: launcher };
    }

    async function refresh(refreshOptions = {}) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        const seq = ++refreshSeq;
        if (typeof replayCampWithDrafts !== 'function') {
            lastView = { ok: false, reason: 'replay-provider-missing' };
            if (isOpen) renderCurrentView();
            updateLauncherBadge();
            return lastView;
        }
        const mergedOpts = { ...stickyReplayOptions, ...(refreshOptions && typeof refreshOptions === 'object' ? refreshOptions : {}) };
        const view = await replayCampWithDrafts(mergedOpts);
        if (destroyed || seq !== refreshSeq) return view;
        const prevCleared = Boolean(lastView?.preview?.milestones?.fullMoonCleared);
        const nowCleared = Boolean(view?.preview?.milestones?.fullMoonCleared);
        const prevScopeKey = lastView?.preview ? resolveRtScopeKey(lastView) : '';
        const nextScopeKey = view?.preview ? resolveRtScopeKey(view) : '';
        if (prevScopeKey && nextScopeKey && prevScopeKey !== nextScopeKey) {
            resolvedEventOutcome = null;
            pendingOutcomeModals = [];
            activeEventModalId = null;
            activeEventAutoPopped = false;
            autoShownEventKeys.clear();
            dismissedThreatModalKeys.clear();
            manualThreatModalOpen = false;
            lastQuickCompletedExp = null;
            activeDailyReportState = null;
            activeDeathFarewell = null;
            activeClueNotice = null;
            fullMoonModalOpen = false;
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
        if (openOptions.tab) activeTab = String(openOptions.tab);
        if (openOptions.primaryMode !== undefined) primaryMode = Boolean(openOptions.primaryMode);
        if (openOptions.outcomeModal && typeof openOptions.outcomeModal === 'object') {
            activeEventModalId = null;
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
        isOpen = false;
        interactState = null;
        storyArchiveOpen = false;
        highlightedBuildId = null;
        disarmThreatAdvance();
        stopRtHeartbeat();
        if (eventPregenTimer != null) {
            clearTimeout(eventPregenTimer);
            eventPregenTimer = null;
        }
        roaming.stop();
        camp3d.detach();
        if (root) root.setAttribute('data-open', '0');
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
            if (!destroyed) void refresh();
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
    if (eventRunner && typeof eventRunner.subscribe === 'function') {
        offEventRunner = eventRunner.subscribe(() => {
            if (!destroyed && isOpen) renderCurrentView();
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
        autoShownEventKeys.clear();
        dismissedThreatModalKeys.clear();
        manualThreatModalOpen = false;
        lastQuickCompletedExp = null;
        resolvedEventOutcome = null;
        pendingOutcomeModals = [];
        highlightedBuildId = null;
        disarmThreatAdvance();
        activeLeadBuildingUseTaskId = null;
        activeLeadEventLockTaskId = null;
        activeCornerstoneOrderId = null;
        fullMoonModalOpen = false;
        for (const expId of Array.from(delegatedTimers.keys())) clearDelegatedTimer(expId);
        roaming.destroy();
        camp3d.destroy();
        if (toastTimer != null) clearTimeout(toastTimer);
        if (typeof offSource === 'function') { try { offSource(); } catch { /* ignore */ } }
        if (typeof offDrafts === 'function') { try { offDrafts(); } catch { /* ignore */ } }
        if (typeof offDirector === 'function') { try { offDirector(); } catch { /* ignore */ } }
        if (typeof offChatter === 'function') { try { offChatter(); } catch { /* ignore */ } }
        if (typeof offEventRunner === 'function') { try { offEventRunner(); } catch { /* ignore */ } }
        if (root) {
            root.removeEventListener('click', handleClick);
            root.removeEventListener('input', handleInput);
            root.removeEventListener('change', handleInput);
            root.removeEventListener('keydown', handleKeydown);
            root.remove();
            root = null;
        }
        if (launcher) {
            launcher.remove();
            launcher = null;
        }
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
        showEventOutcomeModal,
        markExpeditionCommandSubmitted,
        markExpeditionTurnReady,
        getState,
        destroy,
    };
}
