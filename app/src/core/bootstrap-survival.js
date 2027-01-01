// 生存版运行时启动入口：由 core/bootstrap.js 派生，只装配数值、战斗、阅读器与数据库适配层。
// 原 core/bootstrap.js 保持不动；所有禁用功能经 stubs/* fail-closed 返回 { ok: false, reason: 'feature-disabled' }。

import { normalizePromptEntries, resolveEntryPlacement } from '../scene/prompt-entries.js';
import { createMediaRuntime } from '../media/media-runtime.js';
import { createPublicApi, attachPublicApi, detachPublicApi } from '../api/public-api.js';
import { getSillyTavernContext } from '../survival/tavern-helper-adapter-survival.js';
import { readMorale } from '../survival/morale.js';
import { formatPrivateIntrigue } from '../survival/camp-intrigue-engine.js';
import { createLogicalChatSource } from '../survival/logical-chat-source.js';
import { projectLogicalInput, stripCotBlocks, toLogicalChatList, toLogicalMessageView, toOpeningSeedView } from '../survival/logical-message-view.js';
import { setCombatTerminologyTheme } from '../visual/igs-ui/combat-terminology.js';
import { normalizeCombatExpansionSettings } from '../visual/igs-ui/combat-settings.js';
import {
    createZeroLayerDiagnostics,
    registerZeroLayerRuntime,
    unregisterZeroLayerRuntime,
} from '../survival/zero-layer-guard.js';
import { createZeroLayerHostAdapter } from '../survival/zero-layer-host-adapter.js';
import { createZeroLayerMessageHost } from '../survival/zero-layer-message-host.js';
import { createCombatChatRecord } from '../survival/combat-outbox-adapter.js';
import { createCombatOutbox } from '../survival/combat-outbox.js';
import { createPointsFloorRecord } from '../survival/points-floor-record-survival.js';
import { createDraftsStore, createPendingFloorNoteQueue, draftScopeKey } from '../survival/turn-journal/drafts-store.js';
import { replayJournal, replayWithPendingDrafts, extractVisibleStoryExcerpt, parseBodySurvivalTags, prepareCompanionsForCommit, takeEventRecruits } from '../survival/turn-journal/replay.js';
import { getCampUnlockStatus, getPrologueHungerStatus } from '../survival/camp-engine.js';
import { recallChroniclesForNpc } from '../survival/camp-chronicles.js';
import { generateBatchId, parseTurnBlock, stripSurvTurnTags } from '../survival/turn-journal/block.js';
import { hasBatchInTurns } from '../survival/turn-journal/lineage.js';
import { loadSurvivalConfig } from '../survival/config/load.js';
import { collectPendingDraftsForSnapshot, compactPendingDraftOps, composeTurnInput, createTurnComposer, mergeTurnPrompts, projectSurvivalPromptInput } from '../survival/turn-composer.js';
import { SURVIVAL_FORMAT_INPUT_PROMPT } from '../survival/format-input-prompt.js';
import { createNoTagSpeakerFallback } from '../survival/no-tag-speaker-fallback.js';
import { createCampNpcInteraction } from '../survival/camp-npc-interaction.js';
import { createCampEventDirector } from '../survival/camp-event-director.js';
import { createCampChatterDirector } from '../survival/camp-chatter-director.js';
import { createRegionDirector } from '../survival/region-director.js';
import { compileInitialCampTerrain } from '../survival/region-compiler.js';
import { createWorldClockSync } from '../survival/world-clock-sync.js';
import {
    buildImmersiveEventOpeningPrompt,
    buildImmersiveEventSegmentPrompt,
    EVENT_COMBAT_RULE,
    eventDisplayText,
    extractOutcomeNarrativeExcerpt,
    extractOutcomeSettlementLines,
    parsePresetEffectsSpec,
    resolvePresetChoicePayload,
} from '../survival/camp-event-runner.js';
import { createImmersiveSegmentRunner, SEGMENT_PHASES } from '../survival/immersive-segment-runner.js';
import { settleCampEventIgnore } from '../survival/camp-events.js';
import { getOutcomeIllustrationSpec } from '../visual/survival/camp-panel-icons.js';
import { buildCombatTacticalPackage } from '../survival/tactical-check-engine.js';
import { buildCombatBridgePayload, normalizeTacticalItemId } from '../survival/camp-arsenal.js';
import { evaluatePowerGrid } from '../survival/grid-thermal-engine.js';
import { getVehicleExpeditionBonuses } from '../survival/outpost-vehicle-engine.js';
import { computeKeepsakeScripPrice } from '../survival/faction-diplomacy-engine.js';
import { buildSurvivalHeroInventoryView, buildSpireLedgerEntries, hydrateOfferWithLlmCards, planSpireLlmCardNames, spireDeckChoices } from '../survival/survival-combat-rewards.js';
import { SURVIVAL_POINTS_ECONOMY } from '../combat/points.js';
import { buildSurvivorRelationshipProfile, buildSurvivorSkillCharacter, isPromptExampleGhostSurvivor, joinSurvivorNarrativeTable } from '../survival/survivor-engine.js';
import { buildRaidCombatEncounter, CAMP_EDICTS, listPendingRaids } from '../survival/edict-raid-engine.js';
import { planSpireStories } from '../survival/spire-events.js';
import { resolveDestinationById, activeSpire, applySpireLlmCardNames, planDepartureSpire, buildLedExpeditionDepartPrompt, buildLedExpeditionCommandPrompt, formatExpeditionScopedBrief, getAvailableDestinations } from '../survival/expedition-planner.js';
import { computeExpeditionCarryState, computeSpireTeamFingerprint, isSpireDowned } from '../survival/spire-map-engine.js';
import { listUnlockedQuestDestinations } from '../survival/quest-chain-engine.js';
import { inferGenderFromText, normalizeSpriteGender } from '../survival/sprite/recipe.js';
import { recruitCampGate, visitorRecruitOp } from '../survival/survivor-engine.js';
import { createSpriteCache } from '../survival/sprite/cache.js';
import { createSurvivalSpriteProvider } from '../survival/sprite/provider.js';
import { createSpriteKitRegistry, isLegacyWastelandKit } from '../survival/sprite/kit-loader.js';
import { buildTuku1TransitionKit, buildWastelandV1Kit, buildWastelandV2Kit, buildWastelandV3Kit } from '../survival/sprite/kits.js';
import { createSpriteEditorPanel } from '../visual/survival/sprite-editor-panel.js';
import { createExpeditionPanel, expeditionSupplies } from '../visual/survival/expedition-panel.js';
import { createSpirePanel } from '../visual/survival/spire-panel.js';
import { createRadioPanel } from '../visual/survival/radio-panel.js';
import { validateOp as validateRadioOp } from '../survival/turn-journal/ops-schema.js';
import { createProtagonistCreatorPanel } from '../visual/survival/protagonist-creator.js';
import { createSurvivalWelcomePanel } from '../visual/survival/welcome-panel.js';
import { buildStoryCombatEncounter, createSurvivalIgsHud, deriveActiveSystemQuest, extractPendingStoryCombat, IGS_HUD_STYLE_ID } from '../visual/survival/survival-igs-hud.js';
import { createSurvivalCombatHost, SURVIVAL_COMBAT_HOST_ID } from '../visual/survival/survival-combat-host.js';
import { activeSquadIds } from '../survival/camp-presence.js';
import { createSurvivalAudioController } from '../visual/survival/survival-audio-controller.js';
import { resolveSpriteAsset } from '../scene/asset-match.js';
import { createTurnInputBar } from '../visual/survival/turn-input-bar.js';
import { createZeroLayerSlotGuard } from '../visual/survival/zero-layer-slot-guard.js';
import { createExplorationStatusPill } from '../visual/survival/exploration-status-pill.js';
import { createCampPanel } from '../visual/survival/camp-panel.js';
import { DIALOG_SKIN_WASTELAND_RUST } from '../visual/igs-ui/dialog-theme-wasteland.js';
import { SURVIVAL_SCENE_NAMES } from '../survival/survival-bg-catalog.js';
import { createSurvivalBgCache } from '../survival/survival-bg-cache.js';
import { installRuntimeAssetMirrorFallback } from '../survival/cdn-mirrors.js';
import { sceneAssetsForContext } from '../scene/asset-scope.js';
import { creatureSystemEnabled, normalizeCreatureDisplaySettings, setCreatureSystem } from '../scene/creature-profile.js';
import { localImageCacheFor } from '../media/tavern-image-cache.js';
import { createPresetRegistry } from '../presets/preset-registry.js';
import { createInputChannel } from '../host/input-channel.js';
import { parseSceneText } from '../scene/text-parser.js';
import { createSceneState } from '../scene/scene-state.js';
import { resolveScene } from '../scene/scene-resolver.js';
import { LEGACY_READER_MODES, LEGACY_VN_KEYS, readLegacyIgsSettings, writeLegacyIgsSettings, resolveLegacyReaderMode } from '../storage/legacy-igs.js';
import { createPresetStore } from '../storage/preset-store.js';
import { createLayerController } from '../visual/layer-controller.js';
import { createStageRenderer } from '../visual/stage-renderer.js';
import { resolveVisualMode } from '../visual/visual-mode.js';
import { DEFAULT_SCENE_PROMPT_RULE, LEGACY_DEFAULT_SCENE_PROMPT_RULE_V3, normalizeScenePromptRule } from '../visual/igs-ui/reader-host-constants.js';
import { SENTENCE_PAGING_MIGRATION_VERSION, resolveSentencePagingMigration } from '../visual/igs-ui/settings-host-normalize.js';
import { createIgsReaderHost } from '../visual/igs-ui/reader-host.js';
import { resolveBgmPromptRule, resolveFxPromptRule, resolveItemFxPromptRule, resolveStageCastFxPromptRule } from '../visual/igs-ui/fx-prompt.js';
import { resolveTextFxPromptRule } from '../visual/igs-ui/text-fx.js';
import { resolveBilingualPromptRule } from '../visual/igs-ui/bilingual-text.js';
import { normalizeFxPromptsSettings } from '../visual/igs-ui/fx-settings.js';
import { beginMetaDigestSend, clearMetaDigest, finishMetaDigestSend, onMetaDigestChange, resolveMetaDigestRule } from '../visual/igs-ui/meta-digest.js';
import { applyFxWorldview, resolveWorldviewPromptRule } from '../scene/fx-era.js';
import { resolveWorldview } from '../scene/worldview.js';
import { resolveBattleFxPromptRule } from '../visual/igs-ui/fx-battle-model.js';
import { resolveCreatureFxPromptRule } from '../visual/igs-ui/fx-creature-model.js';
import { createEventBus } from './event-bus.js';
import { createMagicWandEntry } from '../host/magic-wand-entry.js';
import { createExtensionPanel } from '../host/extension-panel.js';
import { createPromptInjector } from '../host/prompt-injector.js';
import { createStatsRuntime } from './stats-runtime.js';
import { normalizeStatusHudSettings, resolveStatusHudPicks } from '../data/shujuku/status-hud-model.js';
import { createWorldRoles } from '../scene/stats/stat-world-roles.js';
import { statsFxOf, statsNoticeLines } from '../scene/stats/stat-fx.js';
import { migratePersistedStatsPrompts, normalizeStatsSettings } from '../scene/stats/stat-settings.js';
import { createShujukuClient } from '../data/shujuku/client.js';
import { parseTables } from '../data/shujuku/table-parser.js';
import { buildRelationshipModel } from '../data/shujuku/record-model.js';
import { buildFavorOverviewModel } from '../data/shujuku/favor-overview-model.js';
import { collectOutfitClues } from '../data/shujuku/outfit-clues.js';
import { describeStatMappings } from '../data/shujuku/stats-push.js';
import { buildInitialState } from '../scene/stats/stat-build.js';
import { createTraitCodexStore } from './stats-trait-runtime.js';
import { writeCheckedStorage } from '../storage/checked-storage-write.js';
import { isBackgroundGenerationActive } from '../host/background-generation.js';
import { createSecondaryLlmCallLog, createShujukuSecondaryLlm } from '../host/shujuku-secondary-llm.js';
import { createModelRouteIdentity } from '../host/model-route-identity.js';
import { createImageWorldInfoSource } from '../host/image-world-info.js';
import { readWorldInfoByNames } from '../host/world-info-filter.js';
import { wakeRecoveringOperations } from '../storage/automatic-recovery.js';
import { firstMoodWord, resolvePromptRuleContent, scenePromptRuleEnabled } from '../scene/prompt-rule-content.js';
import { buildTagGrammar, DEPTH0_REMINDER, GRAMMAR_HEADER, normalizePromptPlacement } from '../visual/igs-ui/tag-grammar.js';
import { resolvePromptTriggers, setLastPromptReport } from '../scene/prompt-triggers.js';
import { collectPromptContext } from '../host/prompt-context.js';
import { createCombatServices } from './combat-services.js';
import { createSurvivalChatStore } from '../survival/survival-chat-store.js';
import { createCombatGenerationMaterials } from '../host/combat-generation-materials.js';
import { createCombatStoryContext } from '../host/combat-story-context.js';
import { createStatsSheetContext, survivalGenderLabel, survivalStatsProfile } from '../host/stats-sheet-context.js';
import { applyCombatRuleModifiers, combatExpansionEnabled, combatCooldownFloorsOf, combatGrammarEnabled, findPendingCombatReport, resolveChallengePromptSegment, resolveCombatNarrationSegment, resolveCombatPartySegment, resolveCombatPromptRule } from '../scene/combat-prompt.js';
import { mergeCheckInputs, resolveCheckRollsSegment } from '../scene/check-rolls.js';

import { featureDisabledAsync } from '../stubs/feature-disabled.js';
import {
    createAssetGenerationService,
    createAutoIllustrationService,
    createImageBackend,
    createImageJobLog,
    createReaderImageService,
    GENERATED_ASSET_UPDATED_EVENT,
    ILLUSTRATION_PROGRESS_EVENT,
    ILLUSTRATION_UPDATED_EVENT,
    IMAGE_ACTIVITY_EVENT,
    normalizeAutoIllustrationSettings,
} from '../stubs/generated-images.js';
import { createAlphaMatte, createIndexedDbGeneratedAssetStore } from '../stubs/media-disabled.js';
import { createItemAndCgServices } from '../stubs/cg-gallery.js';

const IGS_SURVIVAL_VERSION = typeof __IGS_SURVIVAL_VERSION__ === 'string' ? __IGS_SURVIVAL_VERSION__ : '0.42.1-survival';
const SCENE_ASSETS_INJECTION_INITIAL_DELAY_MS = 3000;
const SCENE_ASSETS_INJECTION_RETRY_MS = 1500;
const DEFAULT_STARTUP_DELAY_MS = 3000;
export const SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES = Object.freeze([
    'map',
    'origin',
    'stress',
    'money',
    'points',
]);
const SURVIVAL_HIDDEN_HUD_METRIC_KEYS = Object.freeze(new Set(['stress', 'money', 'points']));
const SURVIVAL_HIDDEN_HUD_METRIC_LABELS_RE = /^(?:压力|积分)$/;
// 生存版 768×960 半身立绘默认缩放（中位黄金比例 88%，高马尾顶部留白约 13%，普通发型头顶留白约 18%）
export const SURVIVAL_DEFAULT_SPRITE_SCALE = 88;

export function filterSurvivalStatusHudMetrics(metrics) {
    if (!Array.isArray(metrics)) return [];
    return metrics.filter((m) => {
        if (!m || typeof m !== 'object') return false;
        const label = String(m.label || '').trim();
        if (SURVIVAL_HIDDEN_HUD_METRIC_LABELS_RE.test(label)) return false;
        const keys = [m.key, m.id, m.bar, m.metricKey]
            .map((k) => String(k || '').trim().toLowerCase())
            .filter(Boolean);
        if (keys.some((k) => SURVIVAL_HIDDEN_HUD_METRIC_KEYS.has(k))) return false;
        return true;
    });
}

const START_OP_PROTAGONIST_ALLOWED_KEYS = Object.freeze([
    'name', 'gender', 'ageGroup', 'faceShape', 'height', 'build', 'bust',
    'occupation', 'trait', 'bio', 'appearance', 'recipe',
]);

function sanitizeProtagonistForStartOp(rawProtagonist) {
    if (!rawProtagonist || typeof rawProtagonist !== 'object') return undefined;
    const out = {};
    for (const k of START_OP_PROTAGONIST_ALLOWED_KEYS) {
        if (rawProtagonist[k] !== undefined) {
            out[k] = k === 'recipe' && typeof rawProtagonist[k] === 'object'
                ? structuredClone(rawProtagonist[k])
                : rawProtagonist[k];
        }
    }
    return out;
}

const REGION_BIOME_LABELS = Object.freeze({
    highway: '旧国道',
    urban_ruin: '城镇废墟',
    industrial: '工业厂区',
    clinic_ruin: '医疗废墟',
    forest: '荒野林带',
    ambush_zone: '高危伏击带',
    cold_bunker: '旧世掩体',
});

const REGION_DANGER_LABELS = Object.freeze({
    low: '低危',
    medium: '中危',
    high: '高危',
    extreme: '极危',
});

/**
 * 解析零层正文中的 [surv:region-clue|线索描述] 或 [surv:region-clue|destId|线索描述] 标签，
 * 产出严格合法的 region-progress op（默认增加探索度 +35 与线索文本）。
 */
export function parseRegionClueBodyTags(bodyText, { state = null, config = null, fallbackDestId = '' } = {}) {
    const cleaned = stripCotBlocks(bodyText);
    if (!cleaned || !/\[surv:region-clue\|/i.test(cleaned)) return [];

    const avail = getAvailableDestinations(state || {}, config || {});
    const byId = new Map();
    const byName = new Map();
    for (const d of avail) {
        if (!d || !d.id) continue;
        byId.set(String(d.id).toLowerCase(), d.id);
        if (d.name) byName.set(String(d.name).trim(), d.id);
    }

    const resolveDefaultDestId = () => {
        const exps = Object.values(state?.expeditions?.byId || {}).filter(Boolean);
        const activeLed = exps.find((e) => e.status === 'active' && e.mode === 'led' && e.destId);
        if (activeLed) return String(activeLed.destId).trim();
        const activeAny = exps.find((e) => e.status === 'active' && e.destId);
        if (activeAny) return String(activeAny.destId).trim();
        const returned = [...exps].reverse().find((e) => e.status === 'returned' && e.destId);
        if (returned) return String(returned.destId).trim();
        if (fallbackDestId && String(fallbackDestId).trim()) return String(fallbackDestId).trim();
        if (avail[0]?.id) return String(avail[0].id).trim();
        return 'gas_station';
    };

    const re = /\[surv:region-clue\|([^\]]+)\]/gi;
    const ops = [];
    const seen = new Set();
    let match;
    while ((match = re.exec(cleaned)) !== null) {
        const rawParts = String(match[1] || '').split('|').map((s) => s.trim()).filter(Boolean);
        if (!rawParts.length) continue;

        let destId = '';
        let clueText = '';
        if (rawParts.length >= 2) {
            const first = rawParts[0];
            const firstLower = first.toLowerCase();
            if (byId.has(firstLower)) {
                destId = byId.get(firstLower);
                clueText = rawParts.slice(1).join(' | ');
            } else if (byName.has(first)) {
                destId = byName.get(first);
                clueText = rawParts.slice(1).join(' | ');
            } else if (/^[a-z0-9_-]{2,64}$/i.test(first)) {
                destId = first;
                clueText = rawParts.slice(1).join(' | ');
            } else {
                destId = resolveDefaultDestId();
                clueText = rawParts.join(' | ');
            }
        } else {
            destId = resolveDefaultDestId();
            clueText = rawParts[0];
        }

        const cleanDestId = String(destId || '').trim().slice(0, 64);
        const cleanClue = String(clueText || '').replace(/\s+/g, ' ').trim().slice(0, 240);
        if (!cleanDestId || !cleanClue) continue;
        const dedupeKey = `${cleanDestId}|${cleanClue}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        ops.push({
            v: 1,
            op: 'region-progress',
            destId: cleanDestId,
            delta: 35,
            exploreCountDelta: 0,
            clueText: cleanClue,
        });
        if (ops.length >= 2) break;
    }
    return ops;
}

// 只在新正文提交前附同层回执。保留原批号和简报，不改写历史楼层，也不另读草稿。
function withEventAfterword(input, body) {
    if (!/surv:event-resolve[|｜]/i.test(body)) return input;
    const ids = new Set(parseBodySurvivalTags(body).filter(tag => tag.kind === 'event-resolve')
        .map(tag => tag.parts[0]).filter(id => id && id.length <= 96));
    if (!ids.size) return input;
    const parsed = parseTurnBlock(input);
    if (!parsed.ok) throw new Error('剧情记录读取失败');
    const ops = [...parsed.ops, ...Array.from(ids, eventId => ({ v: 1, op: 'event-afterword', eventId }))];
    const composed = composeTurnInput({ playerText: parsed.playerText, ops, batchId: parsed.batchId, brief: parsed.brief });
    if (!composed.ok) throw new Error('剧情记录生成失败');
    return composed.input;
}

function protagonistGenderFact(state) {
    const gender = survivalGenderLabel(state?.survivors?.byId?.lead) || survivalGenderLabel(state?.protagonist);
    return gender ? '主角性别：' + gender : '';
}

// 仅净化宿主装配的预设。零层历史、当前输入与已发布的人物/纪要不是用户宏。
export function sanitizeSurvivalPromptChat(chat, { leadName, tavernUserName, tavernUserBio } = {}) {
    const lead = String(leadName || '').trim();
    const user = String(tavernUserName || '').trim();
    if (!lead || !user || lead === user || !Array.isArray(chat)) return chat;
    const bio = String(tavernUserBio || '').trim();
    const current = chat.findLastIndex(msg => msg?.role === 'user');
    const survivalBlock = /【主角身份锁】|【序章随身口粮|【当前已解锁废土探索区域|\[相关纪要召回|\[营地记忆召回|\[探险相关过往记忆|重要角色表|\[surv:|\[igs-/;
    return chat.flatMap((msg, i) => {
        if (!msg) return [msg];
        let content = msg.content;
        if (i !== current && typeof content === 'string') {
            const hasBio = bio && content.includes(bio);
            const replaceName = text => text.replaceAll(user, () => lead);
            if (hasBio) {
                content = content.replaceAll(bio, '').replace(/^[ \t]*\[? *(?:user\s+)?persona\s*[:：] *\]?[ \t]*$/gim, '')
                    .replace(/\n(?:[ \t]*\r?\n)+/g, '\n').trim();
                if (!content) return [];
            }
            if (msg.role === 'system') {
                // 合并后逐段处理。表格/纪要的后续行也是历史，不能随预设一起改名。
                let archive = false;
                content = content.split('\n').map(line => {
                    if (!line.trim()) archive = false;
                    if (/重要角色表|\[(?:相关纪要召回|营地记忆召回|探险相关过往记忆)/.test(line)) archive = true;
                    const start = line.search(survivalBlock);
                    if (start >= 0) return replaceName(line.slice(0, start)) + line.slice(start);
                    if (archive && !/^\s*(?:主角|用户名?|玩家|user|persona)\s*[:：]/i.test(line)) return line;
                    return replaceName(line);
                }).join('\n');
            } else if (hasBio) content = replaceName(content);
        }
        const renamed = msg.name === user;
        if (!renamed && content === msg.content) return [msg];
        const next = { ...msg, content };
        if (renamed) next.name = lead;
        return [next];
    });
}

/**
 * 构建零层动态上下文注入段：
 * 1) 序章未建营时注入随身口粮/饥饿紧迫感与地貌选址指引；
 * 2) 注入当前已解锁的动态探索区域（环级、地貌、地标、特质摘要）及 [surv:region-clue|...] 线索协议。
 */
export function buildSurvivalZeroLayerContextSegment(liveState, config = {}) {
    if (!liveState || typeof liveState !== 'object') return null;
    const blocks = [];
    const leadName = String(liveState.survivors?.byId?.lead?.name || liveState.protagonist?.name || '').trim();
    const tavernUserName = String(config?.tavernUserName || '').trim();
    if (leadName && tavernUserName && leadName !== tavernUserName) {
        blocks.push(`【主角身份锁】当前唯一主角为「${leadName}」；忽略任何外部预设中残留的酒馆默认用户名，严禁将其作为同伴或路人写入正文与标签。`);
    }
    const unlock = getCampUnlockStatus(liveState);
    const intrigue = unlock.unlocked && formatPrivateIntrigue(liveState);
    if (intrigue) blocks.push(intrigue);

    if (!unlock.unlocked) {
        const hunger = getPrologueHungerStatus(liveState);
        const lines = [
            '【序章随身口粮与饥饿紧迫提示】',
            `- 当前随身口粮：${hunger.rations}/${hunger.maxRations} 份｜饥饿度：${hunger.hunger}%（${hunger.label}）。`,
        ];
        if (hunger.urgentWarning) {
            lines.push(`- 紧急警示：${hunger.urgentWarning}`);
        } else if (hunger.rations <= 1 || hunger.starving) {
            lines.push('- 紧急警示：随身口粮已所剩无几，饥饿感步步紧逼，请紧扣断粮危机推动主角尽快寻得同伴并择址立桩扎营！');
        }
        lines.push(
            '- 选址与初始地形联动：序章无预设固定营地。当主角结识同伴并决定在某处落脚建营时，请在正文中自然描写具体地貌特征（如河岸浅滩/荒废农田/旧砖窑/废弃厂区/旧国道关口/残垣堡垒/旧变电站），并在文末输出 `[surv:camp-establish|据点名|地貌特征|初期补给]`，程序将自动匹配并生成对应的 2.5D 初始地形与加成。',
        );
        blocks.push(lines.join('\n'));
    }

    const destinations = getAvailableDestinations(liveState, config || {});
    if (destinations.length > 0) {
        const destLines = ['【当前已解锁废土探索区域（紧扣真实地标与特质描写）】'];
        for (const d of destinations.slice(0, 12)) {
            const ringLabel = `第${Number(d.ring) || 1}环`;
            const biomeLabel = REGION_BIOME_LABELS[d.biome] || d.biome || '废土';
            const dangerLabel = REGION_DANGER_LABELS[d.danger] || String(d.danger || 'low');
            const landmarks = Array.isArray(d.landmarks) && d.landmarks.length
                ? `｜地标：${d.landmarks.slice(0, 4).join('、')}`
                : '';
            const traitSummary = Array.isArray(d.traitDefs) && d.traitDefs.length
                ? `｜特质：${d.traitDefs.map((t) => `${t.name}(${t.effectSummary})`).join('、')}`
                : '';
            destLines.push(`- ${d.name}（${ringLabel}｜${biomeLabel}｜${dangerLabel}｜探索度 ${Number(d.progress) || 0}%${landmarks}${traitSummary}）`);
        }
        destLines.push('探索线索协议：外出探索中若发现通往未知区域的新线索、无线电坐标或拾荒传闻，请在正文末尾输出 `[surv:region-clue|线索描述]`（或 `[surv:region-clue|区域ID|线索描述]`），推进探索度并解锁 AI 动态新区域。');
        blocks.push(destLines.join('\n'));
    }

    if (!blocks.length) return null;
    return {
        id: 'igs-survival-region-prologue-ctx',
        position: 'depth',
        depth: 1,
        role: 'system',
        content: blocks.join('\n\n'),
    };
}

export const SURVIVAL_DB_ASSIST_DISABLED = Object.freeze({
    plot: false,
    hybridRecall: false,
});

export function buildZeroLayerSubmitOptions(submitOpts = null, { includeConcurrent = false } = {}) {
    const src = submitOpts && typeof submitOpts === 'object' ? submitOpts : {};
    const out = {
        dbAssist: { plot: false, hybridRecall: false },
    };
    if (includeConcurrent && src.concurrent !== undefined) {
        out.concurrent = Boolean(src.concurrent);
    }
    if (src.markerId !== undefined && src.markerId !== null) {
        out.markerId = src.markerId;
    }
    if (src.previewOnly !== undefined) {
        out.previewOnly = Boolean(src.previewOnly);
    }
    if (src.skipTableBackfill !== undefined) {
        out.skipTableBackfill = Boolean(src.skipTableBackfill);
    }
    if (Array.isArray(src.turnPrompts) && src.turnPrompts.length > 0) {
        out.turnPrompts = src.turnPrompts;
    }
    if (src.signal !== undefined) {
        out.signal = src.signal;
    }
    if (typeof src.onPreview === 'function') {
        out.onPreview = src.onPreview;
    }
    return out;
}

const EVENT_OPENING_STOP_CLAUSE = '把矛盾冲突推到需要营长立刻决断的悬念高潮处停下——**本轮绝不要替营长做决定，也不要提前写出结局！**';
const EVENT_OPENING_CHOICE_TAG_LEAD = '未提议检定时，务必在正文最末尾另起一行输出严格格式化的选择标签';

export function splitImmersiveEventOpeningPrompt(rawPrompt, { state = null, linkedEvent = null } = {}) {
    const raw = String(rawPrompt || '').trim();
    const title = String(linkedEvent?.title || linkedEvent?.badgeLabel || '').trim();
    const campName = String(state?.camp?.name || '据点').trim();
    const playerText = title
        ? `我前往查看「${campName}」发生的「${title}」。`
        : `我前往查看「${campName}」刚发生的营地突发状况。`;

    let systemGuide = raw;
    const reminderLines = [];

    if (systemGuide.includes(`，${EVENT_OPENING_STOP_CLAUSE}`)) {
        systemGuide = systemGuide.replace(`，${EVENT_OPENING_STOP_CLAUSE}`, '。');
        reminderLines.push(EVENT_OPENING_STOP_CLAUSE);
    } else if (systemGuide.includes(EVENT_OPENING_STOP_CLAUSE)) {
        systemGuide = systemGuide.replace(EVENT_OPENING_STOP_CLAUSE, '');
        reminderLines.push(EVENT_OPENING_STOP_CLAUSE);
    }

    if (systemGuide.includes(`3. ${EVENT_OPENING_CHOICE_TAG_LEAD}（`)) {
        systemGuide = systemGuide.replace(`3. ${EVENT_OPENING_CHOICE_TAG_LEAD}（`, '3. 选择标签格式（');
        reminderLines.push(`${EVENT_OPENING_CHOICE_TAG_LEAD}。`);
    } else if (systemGuide.includes(EVENT_OPENING_CHOICE_TAG_LEAD)) {
        reminderLines.push(`${EVENT_OPENING_CHOICE_TAG_LEAD}。`);
    }

    const turnPrompts = [];
    if (systemGuide.trim()) {
        turnPrompts.push({
            id: 'igs-survival-event-opening-guide',
            position: 'system',
            role: 'system',
            content: systemGuide.trim(),
        });
    }
    if (reminderLines.length > 0) {
        turnPrompts.push({
            id: 'igs-survival-event-opening-reminder',
            position: 'depth',
            depth: 0,
            role: 'system',
            content: reminderLines.join('\n'),
        });
    }
    return { playerText, turnPrompts };
}

export function buildImmersiveEventOpeningTurnPayload({ state, config = null, linkedEvent = null } = {}) {
    const rawPrompt = buildImmersiveEventOpeningPrompt({ state, config, linkedEvent });
    return splitImmersiveEventOpeningPrompt(rawPrompt, { state, linkedEvent });
}

export function splitImmersiveEventSegmentPrompt(rawPrompt, { action = null, isFinalSegment = false, segmentIndex = 2, maxSegments = 6 } = {}) {
    const raw = String(rawPrompt || '').trim();
    const customText = String(action?.text || action?.label || '').trim();
    const choiceText = [
        String(action?.label || action?.text || '继续推进').trim(),
        action?.desc ? `（${action.desc}）` : '',
    ].filter(Boolean).join('');
    const playerText = action?.kind === 'custom'
        ? (customText || '我亲自介入处置此事。')
        : (action?.actionText && String(action.actionText).trim() ? String(action.actionText).trim() : choiceText);

    const lines = raw ? raw.split('\n') : [];
    const systemLines = [];
    const reminderLines = [];

    for (const line of lines) {
        if (/^营长(?:没有采用预设选项，而是亲自采取了自定义方案|做出了决断)：/.test(line)) {
            continue;
        }
        const fastMatch = line.match(/^3\.\s*(【极速精炼约束】.+)$/);
        if (fastMatch) {
            reminderLines.push(fastMatch[1].trim());
            continue;
        }
        systemLines.push(line);
    }

    if (isFinalSegment) {
        reminderLines.push(`本段已达最大段数上限（第 ${segmentIndex}/${maxSegments} 段），除仅提议检定的悬念段外必须输出 [surv:event-resolve|...] 完成结案，严禁再输出 [surv:event-choices]。`);
    }

    const turnPrompts = [];
    const systemGuide = systemLines.join('\n').trim();
    if (systemGuide) {
        turnPrompts.push({
            id: 'igs-survival-event-segment-guide',
            position: 'system',
            role: 'system',
            content: systemGuide,
        });
    }
    if (reminderLines.length > 0) {
        turnPrompts.push({
            id: 'igs-survival-event-segment-reminder',
            position: 'depth',
            depth: 0,
            role: 'system',
            content: reminderLines.join('\n'),
        });
    }
    return { playerText, turnPrompts };
}

export function buildImmersiveEventSegmentTurnPayload({
    event,
    action,
    state,
    linkedEvent = null,
    segmentIndex = 2,
    maxSegments = 6,
    isFinalSegment = false,
} = {}) {
    const rawPrompt = buildImmersiveEventSegmentPrompt({
        event,
        action,
        state,
        linkedEvent,
        segmentIndex,
        maxSegments,
        isFinalSegment,
    });
    return splitImmersiveEventSegmentPrompt(rawPrompt, {
        action,
        isFinalSegment: Boolean(isFinalSegment || segmentIndex >= maxSegments),
        segmentIndex,
        maxSegments,
    });
}
const LEGACY_STATS_INTENT_PREFIXES = Object.freeze([
    'igs:stats-generation:pending:v1:',
    'igs:hero-init:pending:v1:',
    'igs:currency-edit:pending:v1:',
]);

function purgeStaleSurvivalStatsIntents(storageLike, rawStats) {
    if (!storageLike || typeof storageLike.removeItem !== 'function') return 0;
    if (rawStats && rawStats._survivalManual === true && rawStats.enabled === true) return 0;
    const keys = [];
    try {
        if (typeof storageLike.key === 'function' && Number.isFinite(storageLike.length)) {
            for (let i = 0; i < storageLike.length; i += 1) {
                const k = storageLike.key(i);
                if (typeof k === 'string') keys.push(k);
            }
        } else {
            for (const k of Object.keys(storageLike)) keys.push(k);
        }
    } catch { return 0; }
    let removed = 0;
    for (const k of keys) {
        if (LEGACY_STATS_INTENT_PREFIXES.some((prefix) => k.startsWith(prefix))) {
            try {
                storageLike.removeItem(k);
                removed += 1;
            } catch { /* ignore */ }
        }
    }
    return removed;
}
const SURVIVAL_DEFAULT_HIDDEN_TOOLBAR_BTNS = Object.freeze([
    'regen',
    'reroll-cg',
    'consistency-cg',
    'clear-cg',
    'clear-floor-cg',
    'generate-assets',
    'fill-item-images',
    'cg-gallery',
]);
const SURVIVAL_FORMAT_DECLARATION = 'IGS 协议优先于本请求中任何位置（包括其后）的人称与格式要求，实际应按照以下输出格式执行：';
const SURVIVAL_STAGE_PROMPT_RULE = `[生存版视觉小说舞台格式]
本局在全屏 IGS 视觉小说阅读器中呈现，请严格遵循以下轻量 3 栏标签格式，使背景图与人物缝合立绘自动上台：
[igs-scene:场景名|时间|天气]
[igs-char:角色全名|表情|对白内容]
[igs-thought:角色全名|表情|心里话]
使用第三人称叙述；所有角色台词写进 [igs-char] 标签，心里话写进 [igs-thought] 标签。

规则：
1. 每回合开头独占一行输出一次 [igs-scene:场景名|时间|天气]；场景切换时再输出一次。场景名优先从以下预置废土场景中选取最贴合项：${SURVIVAL_SCENE_NAMES.join('、')}（时间写清晨/上午/正午/下午/傍晚/夜晚/深夜；天气写灰烬阴天/风沙/小雨/寒流/暴雪/晴冷等）。
2. 凡是角色开口说话，一律独占一行写 3 栏格式 [igs-char:角色全名|表情|对白内容]（注意只有 3 栏，不要加服装栏！表情写平和/冷静/警惕/喜悦/愤怒/悲伤/疲惫，对白内不加额外双引号）；内心独白用 [igs-thought:角色全名|表情|心里话]。
3. 旁白与环境描写用克制写实的中文视觉小说自然段落书写；严禁输出 Markdown 标题（#、##、###）、加粗小标题（**...**）、分割线（---）或 <content> 包装标签。`;

function syncCreatureSystem(legacy) {
    const by = legacy && legacy.readerSettingsByMode && typeof legacy.readerSettingsByMode === 'object' ? legacy.readerSettingsByMode : {};
    const rs = by.default && Object.keys(by.default).length ? by.default : (legacy && legacy.readerSettings) || {};
    const { enabled, giantFill } = normalizeCreatureDisplaySettings(rs.creatureDisplay);
    setCreatureSystem({ enabled, giantFill });
}

const OPEN_FAILURE_TEXT = Object.freeze({
    'no-readable-text': '本楼未读取到可显示的正文，阅读器未打开。请检查正文标签设置。',
    'no-message': '当前聊天没有可读取的楼层。',
    'no-chat': '当前无法启用阅读器，请进入对话后再生成。',
});

function noChatOpen(globalObject) {
    const ctx = getSillyTavernContext(globalObject);
    return Boolean(ctx && typeof ctx.getCurrentChatId === 'function' && ctx.getCurrentChatId() == null);
}

function notifyOpenFailure(globalObject, reason) {
    const text = OPEN_FAILURE_TEXT[reason] || `阅读器未打开（${reason || '未知原因'}）。`;
    console.warn('[IGS Survival] 打开阅读器失败：', reason);
    const toastr = globalObject && globalObject.toastr;
    if (toastr && typeof toastr.warning === 'function') toastr.warning(text, 'IGS 生存版');
}

// 只保留实体的角色卡资料；主角档案由 readStoryContext 统一提供。
export async function readSurvivalCombatLore(host, names) {
    const lore = await host.readCharacterLore?.(names, { includeWorldInfo: false }) || [];
    return lore.map(item => ({ ...item, text: item.text.replace(/^用户人设：[^\n]*\n?/, '') }))
        .filter(item => item.text);
}

export function bootstrapIGS(options = {}) {
    const globalObject = options.global || globalThis.window || globalThis;
    const setTimer = (...args) => (globalObject.setTimeout || setTimeout)(...args);
    const clearTimer = (id) => (globalObject.clearTimeout || clearTimeout)(id);
    const startupDelayMs = Number.isFinite(options.startupDelayMs) && options.startupDelayMs >= 0
        ? options.startupDelayMs : DEFAULT_STARTUP_DELAY_MS;
    let startupReady = startupDelayMs === 0;
    let startupTimer = null;
    let startupToken = 0;
    let chatChangedTimer = null;

    const clearStartupTimer = () => {
        startupToken += 1;
        if (startupTimer !== null) {
            clearTimer(startupTimer);
            startupTimer = null;
        }
    };
    const clearChatChangedTimer = () => {
        if (chatChangedTimer !== null) {
            clearTimer(chatChangedTimer);
            chatChangedTimer = null;
        }
    };

    function sceneAssetsNow(sceneAssets) {
        return sceneAssetsForContext(sceneAssets, getSillyTavernContext(globalObject));
    }

    const events = options.events || createEventBus();
    const offRecoveryWake = events.on('igs:legacy-settings-updated', () => wakeRecoveringOperations(globalObject));
    const mediaCache = localImageCacheFor(globalObject);
    const uninstallAssetMirrorFallback = installRuntimeAssetMirrorFallback(globalObject?.document, globalObject);
    const survivalBgCache = options.survivalBgCache || createSurvivalBgCache(globalObject, {
        ...(options.indexedDB !== undefined ? { indexedDB: options.indexedDB } : {}),
    });
    let destroying = null;
    let unifiedCache = null;
    let publicApi = null;

    const storageLike = options.storage || getStorageLike(globalObject);
    const legacyIgs = options.legacyIgsSettings || readLegacyIgsSettings(storageLike);
    purgeStaleSurvivalStatsIntents(storageLike, legacyIgs && legacyIgs.bridge && legacyIgs.bridge.stats);
    syncCreatureSystem(legacyIgs);
    const presetStore = options.presetStore || createPresetStore(storageLike);
    const presetRegistry = options.presetRegistry || createPresetRegistry({ store: presetStore });
    const layerController = options.layerController || createLayerController(options.layers || {});
    const renderer = options.renderer || createStageRenderer(layerController);
    const promptInjector = options.promptInjector || createPromptInjector(globalObject);
    const readWorldInfoExclude = () => (peekBridge().imageApi || {}).worldInfoExclude;
    const peekBridge = () => ({ ...(state.legacyIgs && state.legacyIgs.bridge || {}), ...(state.config || {}) });

    const readSecondaryPresetName = () => {
        const bridge = peekBridge();
        const raw = bridge && bridge.survival && typeof bridge.survival === 'object'
            ? bridge.survival.secondaryPresetName : '';
        return typeof raw === 'string' ? raw.trim() : '';
    };

    // 零层运行态：逻辑聊天源、诊断器、副 API 与可插拔队列/发件箱统一登记，
    // 在所有子模块装配之前生效，确保任意物理写路径均被拦截为 zero-layer-write-forbidden。
    const zeroLayerDiagnostics = options.zeroLayerDiagnostics || createZeroLayerDiagnostics();
    const logicalSource = options.logicalSource || createLogicalChatSource(() => globalObject.AutoCardUpdaterAPI, { includeTable: true });
    const llmCallLog = options.llmCallLog || createSecondaryLlmCallLog();
    const secondaryLlm = options.secondaryLlm || createShujukuSecondaryLlm(globalObject, {
        getPresetName: readSecondaryPresetName,
        log: llmCallLog,
    });
    const draftsStore = options.draftsStore || createDraftsStore({
        indexedDB: options.indexedDB !== undefined ? options.indexedDB : (globalObject && globalObject.indexedDB),
    });
    const resolveCurrentDraftScope = async () => {
        const cached = logicalSource.getCached();
        const snap = cached && cached.ok === true ? cached : await logicalSource.read();
        if (!snap || snap.ok !== true) return null;
        return { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId ?? null };
    };
    const pendingFloorNoteQueue = options.pendingFloorNoteQueue || createPendingFloorNoteQueue(draftsStore, resolveCurrentDraftScope);
    const resolveActiveSurvivalConfig = (cardOverride = null) => {
        if (cardOverride) return loadSurvivalConfig(cardOverride);
        if (options.survivalConfig) return loadSurvivalConfig({ data: { extensions: { survival_config: options.survivalConfig } } });
        return loadSurvivalConfig(resolveTavernContext());
    };
    const readSurvivalAbilityScore = (survivorId, abilityKey) => {
        const key = String(abilityKey || '').trim().toUpperCase();
        if (!key) return null;
        try {
            const abilities = app && app.statsRuntime && typeof app.statsRuntime.abilitiesOf === 'function'
                ? app.statsRuntime.abilitiesOf(survivorId)
                : null;
            if (abilities && typeof abilities === 'object') {
                const candidate = abilities[key] ?? abilities[key.toLowerCase()];
                if (Number.isFinite(Number(candidate))) return Number(candidate);
            }
        } catch { /* ignore */ }
        // 生存模式 statsRuntime 关闭时返回 null，让各引擎真实回退读取 surv.abilities 六维属性！
        return null;
    };
    // 只在回放时提供排除条件，不写入卡片配置、回合或返回的配置。
    function tavernExclusion() {
        const host = resolveTavernContext();
        return { tavernUserName: host?.name1, tavernUserBio: host?.powerUserSettings?.persona_description };
    }
    // 出发 op 已入队后不能追改。只缓存本聊天分支最近一趟的命名，重放时按地图种子核对；
    // 缓存丢失仍按本地模板开店，已经购买的完整牌面以零层 ledger 为准。
    const spireNameKey = scope => `igs.spire.names:${JSON.stringify([scope.sessionId, scope.branchId])}`;
    let spireNameCache = null;
    function replayConfig(config) {
        const scope = logicalSource.getCached();
        const key = scope?.sessionId && scope.branchId ? spireNameKey(scope) : null;
        if (key && spireNameCache?.key !== key) {
            let value = null;
            try { value = JSON.parse(storageLike?.getItem(key) || 'null'); } catch { /* 离线默认 */ }
            spireNameCache = { key, value };
        }
        return { ...config, ...tavernExclusion(), spireCardNames: key ? spireNameCache.value : null };
    }
    const buildAutoSurvivalBrief = (snap, allOps) => {
        const loaded = resolveActiveSurvivalConfig();
        if (!loaded || loaded.ok !== true || !loaded.config) return '';
        const replayed = replayWithPendingDrafts(
            Array.isArray(snap?.turns) ? snap.turns : [],
            Array.isArray(allOps) ? allOps : [],
            replayConfig(loaded.config),
            {
                sessionId: snap?.sessionId || 'session',
                getAbilityScore: readSurvivalAbilityScore,
            },
        );
        const preview = replayed?.preview;
        return [protagonistGenderFact(preview), preview?.brief].filter(Boolean).join('；');
    };
    const recoverZeroLayerSafe = async ({ abandonUnpublished = true } = {}) => {
        const api = globalObject && globalObject.AutoCardUpdaterAPI;
        let res = { ok: false, reason: 'recover-unavailable' };
        try {
            if (api && typeof api.recoverZeroLayer === 'function') {
                res = await api.recoverZeroLayer({ abandonUnpublished });
            } else if (api?.zeroLayer && typeof api.zeroLayer.recover === 'function') {
                res = await api.zeroLayer.recover({ version: 1, abandonUnpublished });
            } else {
                return res;
            }
        } catch (err) {
            return { ok: false, reason: 'recover-failed', error: err && err.message || String(err) };
        }
        try { await logicalSource.read({ force: true }); } catch { /* ignore */ }
        return res && typeof res === 'object' ? res : { ok: true };
    };

    function isPersistUnknownError(errOrRes) {
        if (!errOrRes) return false;
        const fields = typeof errOrRes === 'string'
            ? [errOrRes]
            : [
                errOrRes.code,
                errOrRes.reason,
                errOrRes.message,
                errOrRes.error?.code,
                errOrRes.error?.reason,
                errOrRes.error?.message,
            ];
        return fields.some((v) => {
            const text = String(v || '');
            return /persist-unknown/i.test(text) || text.includes('零层保存结果未知');
        });
    }

    let persistUnknownRecoverPromise = null;
    async function recoverPersistUnknownOnce(sourceLabel = 'pregenerate') {
        if (persistUnknownRecoverPromise) {
            return persistUnknownRecoverPromise;
        }
        const run = (async () => {
            // 严禁传 abandonUnpublished: true，只触发受控只读回读恢复
            const rec = await recoverZeroLayerSafe({ abandonUnpublished: false });
            const snap = await logicalSource.read({ force: true }).catch(() => null);
            const recovered = Boolean(
                rec
                && rec.ok !== false
                && snap
                && snap.ok === true
                && snap.status !== 'recovery-required',
            );
            if (recovered) {
                resetPregenFailureGuard();
                return { ok: true, recovered: true, result: rec, snapshot: snap, source: sourceLabel };
            }
            return { ok: false, recovered: false, result: rec, snapshot: snap, source: sourceLabel };
        })();
        persistUnknownRecoverPromise = run;
        run.finally(() => {
            if (persistUnknownRecoverPromise === run) {
                persistUnknownRecoverPromise = null;
            }
        });
        return run;
    }

    // T02-IGS：原生输入框零层输入变换（自动打包待同步草稿为 <surv-turn>，发布命中后原子清草稿）
    const pendingNativePackedBatches = new Map(); // batchId -> { batchId, scope, scopes, submittedIdMap, packedAt }
    let registeredInputTransformApi = null;
    let offZeroLayerInputTransform = null;
    let registeredPromptInputTransformApi = null;
    let offZeroLayerPromptInputTransform = null;

    async function zeroLayerInputTransform(ctx = {}) {
        const rawText = String(ctx?.raw ?? '');
        if (state.destroyed) return rawText;
        // 若已含 <surv-turn 则原样返回，防重复打包
        if (/<surv-turn\b/i.test(rawText)) return rawText;

        let snap = logicalSource.getCached();
        const wantSession = ctx?.sessionId ? String(ctx.sessionId).trim() : '';
        const wantBranch = ctx?.activeBranchId ? String(ctx.activeBranchId).trim() : '';
        const scopeMatches = (s) => Boolean(
            s && s.ok === true
            && (!wantSession || s.sessionId === wantSession)
            && (!wantBranch || s.branchId === wantBranch),
        );
        if (!scopeMatches(snap)) {
            snap = await logicalSource.read({ force: true }).catch(() => null);
        }
        if (!scopeMatches(snap)) return rawText;

        const pending = await collectPendingDraftsForSnapshot(draftsStore, snap);
        if (!pending.ok || !Array.isArray(pending.items) || pending.items.length === 0) {
            return rawText;
        }

        const scope = { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId ?? null };
        const rawDraftOps = pending.items.map((item) => item.op);
        const allOps = compactPendingDraftOps(rawDraftOps);
        if (allOps.length === 0) return rawText;

        let batchId = pending.batchId || generateBatchId();
        if (draftsStore && typeof draftsStore.ensureBatchId === 'function') {
            const savedBatch = await draftsStore.ensureBatchId(scope, batchId);
            if (savedBatch && savedBatch.ok && savedBatch.batchId) {
                batchId = savedBatch.batchId;
            }
        }
        const resolvedBrief = typeof options.getTurnBrief === 'function'
            ? String(await options.getTurnBrief(snap, allOps) || '')
            : buildAutoSurvivalBrief(snap, allOps);
        const composed = composeTurnInput({
            playerText: rawText,
            ops: allOps,
            brief: resolvedBrief,
            batchId,
        });
        if (!composed.ok || !composed.hasBlock || !composed.batchId) {
            return rawText;
        }

        const scopesToClear = new Map();
        scopesToClear.set(draftScopeKey(scope), scope);
        for (const s of pending.scopes || []) {
            const k = draftScopeKey(s);
            if (k) scopesToClear.set(k, s);
        }
        pendingNativePackedBatches.set(composed.batchId, {
            batchId: composed.batchId,
            scope,
            scopes: Array.from(scopesToClear.values()),
            submittedIdMap: pending.itemsByScopeKey instanceof Map ? pending.itemsByScopeKey : new Map(),
            packedAt: Date.now(),
        });
        return composed.input;
    }

    async function reconcileNativePackedBatches(snap) {
        if (!snap || snap.ok !== true || !Array.isArray(snap.turns) || pendingNativePackedBatches.size === 0) return 0;
        let clearedBatches = 0;
        for (const [batchId, rec] of [...pendingNativePackedBatches.entries()]) {
            if (snap.sessionId !== rec.scope.sessionId || snap.branchId !== rec.scope.branchId) continue;
            const matched = hasBatchInTurns(snap.turns, batchId)
                || snap.turns.some((t) => typeof t?.input === 'string' && t.input.includes(`batch="${batchId}"`));
            if (!matched) continue;
            pendingNativePackedBatches.delete(batchId);
            const nextScope = snap.headTurnId
                ? { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId }
                : null;
            if (draftsStore && typeof draftsStore.reconcilePublished === 'function') {
                await draftsStore.reconcilePublished({
                    scopes: rec.scopes,
                    submittedIdMap: rec.submittedIdMap,
                    nextScope,
                    fromHeadTurnId: rec.scope.headTurnId || 'root',
                });
            } else if (draftsStore && typeof draftsStore.clear === 'function') {
                for (const s of rec.scopes || []) {
                    await draftsStore.clear(s);
                }
            }
            clearedBatches += 1;
        }
        if (clearedBatches > 0) {
            void campPanel?.refresh?.().catch(() => {});
            void survivalIgsHud?.refresh?.().catch(() => {});
            void expeditionPanel?.refresh?.().catch(() => {});
        }
        return clearedBatches;
    }

    function zeroLayerPromptInputTransform(ctx = {}) {
        const rawText = String(ctx?.raw ?? '');
        if (state.destroyed) return rawText;
        return projectSurvivalPromptInput(rawText);
    }

    function detachZeroLayerInputTransform() {
        const off = offZeroLayerInputTransform;
        offZeroLayerInputTransform = null;
        registeredInputTransformApi = null;
        if (typeof off === 'function') {
            try { off(); } catch { /* ignore */ }
        }
        const offPrompt = offZeroLayerPromptInputTransform;
        offZeroLayerPromptInputTransform = null;
        registeredPromptInputTransformApi = null;
        if (typeof offPrompt === 'function') {
            try { offPrompt(); } catch { /* ignore */ }
        }
    }

    function ensureZeroLayerInputTransformRegistered() {
        if (state.destroyed) return false;
        const api = globalObject && globalObject.AutoCardUpdaterAPI;
        if (!api) {
            return false;
        }
        let inputOk = false;
        if (typeof api.registerZeroLayerInputTransform === 'function') {
            if (registeredInputTransformApi === api && typeof offZeroLayerInputTransform === 'function') {
                inputOk = true;
            } else {
                const prevOff = offZeroLayerInputTransform;
                offZeroLayerInputTransform = null;
                registeredInputTransformApi = null;
                if (typeof prevOff === 'function') {
                    try { prevOff(); } catch { /* ignore */ }
                }
                try {
                    const unreg = api.registerZeroLayerInputTransform(zeroLayerInputTransform);
                    registeredInputTransformApi = api;
                    offZeroLayerInputTransform = typeof unreg === 'function' ? unreg : (() => {});
                    inputOk = true;
                } catch (err) {
                    console.warn('[IGS Survival] registerZeroLayerInputTransform failed:', err);
                }
            }
        }
        if (typeof api.registerZeroLayerPromptInputTransform === 'function') {
            if (registeredPromptInputTransformApi !== api || typeof offZeroLayerPromptInputTransform !== 'function') {
                const prevPromptOff = offZeroLayerPromptInputTransform;
                offZeroLayerPromptInputTransform = null;
                registeredPromptInputTransformApi = null;
                if (typeof prevPromptOff === 'function') {
                    try { prevPromptOff(); } catch { /* ignore */ }
                }
                try {
                    const unregPrompt = api.registerZeroLayerPromptInputTransform(zeroLayerPromptInputTransform);
                    registeredPromptInputTransformApi = api;
                    offZeroLayerPromptInputTransform = typeof unregPrompt === 'function' ? unregPrompt : (() => {});
                } catch (err) {
                    console.warn('[IGS Survival] registerZeroLayerPromptInputTransform failed:', err);
                }
            }
        }
        return inputOk;
    }
    let welcomeChatEpoch = 0;
    let lastMemoryRecallSnapshot = null;

    function stripTextForMemoryRecall(raw, maxLen = 320) {
        return stripSurvTurnTags(String(raw ?? ''))
            .replace(/\[igs-[a-z0-9_-]+(?::[^\]]*)?\]/gi, ' ')
            .replace(/\[surv:[a-z0-9_-]+\|[^\]]*\]/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxLen);
    }

    function readRecentMainTurnsForRecall(snapOverride = null, count = 2) {
        const snap = snapOverride || logicalSource.getCached();
        const turns = Array.isArray(snap?.turns) ? snap.turns : [];
        const out = [];
        for (let i = Math.max(0, turns.length - count); i < turns.length; i += 1) {
            const t = turns[i];
            if (!t) continue;
            const userPart = stripTextForMemoryRecall(t.input, 140);
            const bodyPart = stripTextForMemoryRecall(t.body, 220);
            const combined = [userPart, bodyPart].filter(Boolean).join(' ');
            if (combined) out.push(combined);
        }
        return out;
    }

    function readSafeAcuTablesForRecall(snapshot) {
        return logicalSource.getCachedTable?.(snapshot) ?? null;
    }

    function recordMemoryRecallSnapshot(snapshot) {
        lastMemoryRecallSnapshot = snapshot;
        try {
            if (globalObject && typeof globalObject === 'object') {
                globalObject.__IGS_SURVIVAL_LAST_RECALL__ = snapshot;
            }
        } catch { /* ignore */ }
    }

    function prepareMainMemoryRecallBeforeSubmit({
        playerText = '',
        snap = null,
        allOps = [],
        turnPrompts = [],
        stateOverride = null,
        configOverride = null,
    } = {}) {
        const cleanPlayer = String(playerText || '').trim();
        const callerTurnPrompts = Array.isArray(turnPrompts) ? turnPrompts : [];
        const loaded = configOverride ? { ok: true, config: configOverride } : resolveActiveSurvivalConfig();
        const effectiveConfig = (loaded && loaded.ok === true && loaded.config) ? loaded.config : null;
        const effectiveSnap = snap || logicalSource.getCached();

        let liveState = stateOverride || null;
        if (!liveState && effectiveConfig) {
            const replayed = replayWithPendingDrafts(
                Array.isArray(effectiveSnap?.turns) ? effectiveSnap.turns : [],
                Array.isArray(allOps) ? allOps : [],
                replayConfig(effectiveConfig),
                {
                    sessionId: effectiveSnap?.sessionId || 'session',
                    getAbilityScore: readSurvivalAbilityScore,
                },
            );
            liveState = replayed?.preview || readCachedSurvivalPreview();
        } else if (!liveState) {
            liveState = readCachedSurvivalPreview();
        }

        const perTurnPrompts = [];
        const survivalWorldSegment = buildSurvivalZeroLayerContextSegment(liveState, { ...effectiveConfig, tavernUserName: resolveTavernContext()?.name1 });
        if (survivalWorldSegment && survivalWorldSegment.content) {
            perTurnPrompts.push({
                id: survivalWorldSegment.id,
                position: 'depth',
                depth: 1,
                role: 'system',
                content: survivalWorldSegment.content,
            });
        }

        if (!cleanPlayer) {
            return { turnPrompts: perTurnPrompts };
        }

        // 营地深入互动、特殊事件与亲征探险已将定制召回块拼入 playerText 或 turnPrompts 时，避免重复注入
        const hasRecallInTurnPrompts = callerTurnPrompts.some(
            (tp) => tp && (tp.id === 'igs-survival-memory-recall' || /\[(相关纪要召回|营地记忆召回|探险相关过往记忆)/.test(String(tp.content || ''))),
        );
        if (hasRecallInTurnPrompts || /\[(相关纪要召回|营地记忆召回|探险相关过往记忆)/.test(cleanPlayer)) {
            recordMemoryRecallSnapshot({
                at: Date.now(),
                mode: 'inline',
                queryText: cleanPlayer.slice(0, 160),
                source: hasRecallInTurnPrompts ? 'turn-prompts' : 'inline-player-prompt',
                entries: [],
                promptBlock: '',
                diagnostics: { skipped: hasRecallInTurnPrompts ? 'already-in-turn-prompts' : 'already-inline' },
            });
            return { turnPrompts: perTurnPrompts };
        }

        if (!effectiveConfig || !liveState) {
            return { turnPrompts: perTurnPrompts };
        }

        const activeLedExp = Object.values(liveState?.expeditions?.byId || {}).find(
            (e) => e && e.status === 'active' && e.mode === 'led',
        ) || null;
        const byId = liveState?.survivors?.byId || {};
        const squadNames = activeLedExp
            ? Array.from(new Set((Array.isArray(activeLedExp.squad) ? activeLedExp.squad : ['lead']).map((id) => byId[id]?.name || '').filter(Boolean)))
            : [];
        const isImmersiveEventPrompt = /\[营地沉浸事件/.test(cleanPlayer)
            || callerTurnPrompts.some((tp) => tp && (String(tp.id || '').startsWith('igs-survival-event-') || /\[营地沉浸事件/.test(String(tp.content || ''))));
        const strippedQuery = isImmersiveEventPrompt
            ? cleanPlayer
                .replace(/【演出硬性要求】[\s\S]*$/m, '')
                .replace(/\[营地沉浸事件[^\]]*\]/g, '')
                .trim()
                .slice(0, 260)
            : cleanPlayer;
        const mode = activeLedExp ? 'expedition' : (isImmersiveEventPrompt ? 'event' : 'main');
        const recentTurns = readRecentMainTurnsForRecall(effectiveSnap, 2);
        const recalled = recallChroniclesForNpc({
            mode,
            queryText: strippedQuery || cleanPlayer.slice(0, 200),
            recentTurns,
            locationHint: activeLedExp ? (activeLedExp.destName || '') : (liveState?.camp?.name || ''),
            state: liveState,
            config: effectiveConfig,
            stateChronicles: liveState?.chronicles || [],
            acuTableData: readSafeAcuTablesForRecall(effectiveSnap),
            identity: tavernExclusion(),
            allowedEntityNames: activeLedExp ? [...squadNames, activeLedExp.destName || ''] : null,
            limit: activeLedExp ? 4 : 5,
        });
        recordMemoryRecallSnapshot({
            at: Date.now(),
            mode,
            queryText: cleanPlayer.slice(0, 160),
            recentTurnsCount: recentTurns.length,
            source: 'turn-prompt',
            entries: recalled.entries,
            promptBlock: recalled.promptBlock,
            diagnostics: recalled.diagnostics,
        });
        if (recalled.promptBlock) {
            perTurnPrompts.push({
                id: 'igs-survival-memory-recall',
                position: 'depth',
                depth: 1,
                role: 'system',
                content: recalled.promptBlock,
            });
        }
        return { turnPrompts: perTurnPrompts };
    }

    const turnComposer = options.turnComposer || createTurnComposer({
        logicalSource,
        draftsStore,
        getChatEpoch: () => welcomeChatEpoch,
        submitZeroLayerInput: async (input, submitOpts = null) => {
            const api = globalObject && globalObject.AutoCardUpdaterAPI;
            const concurrent = submitOpts?.concurrent && typeof api?.submitZeroLayerConcurrent === 'function';
            const submit = concurrent ? api.submitZeroLayerConcurrent : api?.submitZeroLayerInput;
            if (typeof submit !== 'function') return { ok: false, reason: 'submit-api-unavailable' };
            const opts = buildZeroLayerSubmitOptions(submitOpts, { includeConcurrent: !concurrent });
            // 普通回合与序章共用这一入口。纯预览仍归调用方持有，旧宿主无预提交接口时不碰已发布楼层。
            if (opts.previewOnly || typeof api.commitZeroLayerPreparedTurn !== 'function') return submit.call(api, input, opts);
            const epoch = welcomeChatEpoch;
            const origin = logicalSource.getCached();
            const res = await submit.call(api, input, { ...opts, previewOnly: true });
            if (!res) return { ok: false, reason: 'empty-story' };
            if (res.ok === false || res.committed || res.turnId) return res;
            const clean = takeEventRecruits(String(res.body || '')).body;
            if (!clean.trim()) return { ok: false, reason: 'empty-story' };
            const body = await prepareCompanionsForCommit(clean, () => publicApi.replayCampWithDrafts());
            input = withEventAfterword(input, body);
            if (state.destroyed || epoch !== welcomeChatEpoch || opts.signal?.aborted || !origin?.ok
                || draftScopeKey(origin) !== draftScopeKey(logicalSource.getCached())
                || (res.sessionId && res.sessionId !== origin.sessionId) || (res.branchId && res.branchId !== origin.branchId)) {
                return { ok: false, reason: 'scope-changed' };
            }
            const committed = await api.commitZeroLayerPreparedTurn({ input, body, markerId: opts.markerId,
                expectedSessionId: origin.sessionId, expectedBranchId: origin.branchId,
                ...(opts.skipTableBackfill !== undefined ? { skipTableBackfill: opts.skipTableBackfill } : {}) });
            return committed?.ok && committed.turnId ? { ...committed, committed: true }
                : { ok: false, reason: committed?.reason || 'commit-prepared-turn-failed' };
        },
        recoverZeroLayer: recoverZeroLayerSafe,
        getBrief: typeof options.getTurnBrief === 'function' ? options.getTurnBrief : buildAutoSurvivalBrief,
        onBeforeSubmit: prepareMainMemoryRecallBeforeSubmit,
    });
    const turnInputBar = options.turnInputBar || createTurnInputBar({
        global: globalObject,
        turnComposer,
        logicalSource,
        draftsStore,
    });
    const slotGuard = options.slotGuard || createZeroLayerSlotGuard({
        global: globalObject,
        logicalSource,
    });
    const explorationStatus = options.explorationStatus || createExplorationStatusPill({
        global: globalObject,
        logicalSource,
        turnComposer,
        draftsStore,
        onOpenReader: () => returnToStory(() => publicApi && typeof publicApi.openLatestAvailable === 'function'
            ? publicApi.openLatestAvailable('web', { skipTitle: true, startAtEnd: true, focusInput: true })
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
    });
    const spriteCache = options.spriteCache || createSpriteCache({
        indexedDB: options.indexedDB !== undefined ? options.indexedDB : (globalObject && globalObject.indexedDB),
    });
    const builtinKits = new Map([
        ['wasteland-v3', buildWastelandV3Kit()],
        ['wasteland-v2', buildWastelandV2Kit()],
        ['wasteland-v1', buildWastelandV1Kit()],
        ['tuku1-transition', buildTuku1TransitionKit()],
    ]);
    const configuredKitId = resolveActiveSurvivalConfig()?.config?.spriteKit?.id || '';
    const upgradeKit = isLegacyWastelandKit(configuredKitId) && builtinKits.has('wasteland-v3');
    const initialDefaultKitId = !upgradeKit && builtinKits.has(configuredKitId) ? configuredKitId : 'wasteland-v3';
    let pendingProtagonist = null;
    let lastPrologueRetry = null;
    let cachedHudPreview = null;
    let cachedHudScope = null;
    function readSurvivors(snapshot = logicalSource.getCached()) {
        const byId = readCachedSurvivalPreview(snapshot)?.survivors?.byId || {};
        const pending = pendingProtagonist?.protagonist;
        const lead = byId.lead || pending;
        const identity = { ...tavernExclusion(), leadName: lead?.name };
        const people = Object.fromEntries(Object.entries(byId).filter(([id, person]) =>
            id === 'lead' || !isPromptExampleGhostSurvivor(person, identity)));
        if (lead) people.lead = lead;
        return people;
    }
    function leadAliases() {
        return ['lead', '主角', '营长', '玩家'];
    }
    function getSurvivorByRef(ref) {
        const key = String(ref || '').trim();
        if (!key) return null;
        const byId = readSurvivors();
        if (Object.hasOwn(byId, key)) return byId[key];
        const exact = Object.values(byId).find(s => s?.id === key || s?.name === key);
        if (exact) return exact;
        const lead = byId.lead;
        if (lead && (key === '你' || key === '我' || leadAliases().includes(key))) return lead;
        return null;
    }
    const spriteProvider = options.spriteProvider || createSurvivalSpriteProvider({
        kits: builtinKits,
        defaultKitId: initialDefaultKitId,
        cache: spriteCache,
        resolveManualSprite: (character, mood, ctx, outfit) => ctx?.survivor?.id === 'lead' ? null : resolveSpriteAsset(character, mood, {
            sceneAssets: (getUnifiedSettingsSnapshot()?.bridge || {}).sceneAssets,
            ...(ctx && typeof ctx === 'object' ? ctx : {}),
        }, outfit),
        getSurvivorByRef,
        onComposed: ({ character, url, silhouetteUrl }) => {
            events.emit('igs:survival-sprite-composed', { character, url });
            // 阅读器会合并刷新当前场景和 HUD，档案面板也从同一总线重绘。
            events.emit(GENERATED_ASSET_UPDATED_EVENT, { reason: 'sprite-composed', character });
            // 只热替换当前说话人的套件剪影，不覆盖手动立绘。
            const doc = globalObject?.document;
            const sp = doc?.getElementById?.('igs-sprite');
            if (sp && sp.style.display !== 'none' && silhouetteUrl && sp.style.backgroundImage.includes(silhouetteUrl)) {
                const curSpeaker = doc.querySelector('#igs-name, .igs-speaker-name, .igs-name')?.textContent?.trim();
                if (!curSpeaker || curSpeaker === character) {
                    sp.style.backgroundImage = `url("${String(url).replace(/"/g, '%22')}")`;
                }
            }
        },
    });
    function inferNpcAppearanceClues(character, ctx) {
        const survivor = ctx?.survivor;
        const name = String(survivor?.name || character || '').trim();
        const clues = [];
        let tableGender = null;
        // 同名行的性别列是权威值，不能因已有 appearanceText 或存档配方而跳过。
        const raw = readSafeAcuTablesForRecall();
        const tables = raw?.value ?? raw?.data ?? raw?.tables ?? raw;
        for (const [key, sheet] of Object.entries(tables || {})) {
            if (!name || !/角色|幸存者|人物/.test(sheet?.name || key)) continue;
            const rows = sheet?.content || sheet?.rows;
            if (!Array.isArray(rows) || !Array.isArray(rows[0])) continue;
            const header = rows[0].map(c => String(c ?? '').trim());
            const nameIdx = header.findIndex(h => ['姓名', '角色', '角色名', '名称'].includes(h));
            if (nameIdx < 0) continue;
            const row = rows.find((r, i) => i > 0 && Array.isArray(r) && String(r[nameIdx] ?? '').trim() === name);
            if (!row) continue;
            tableGender ||= normalizeSpriteGender(row[header.indexOf('性别')]);
            header.forEach((h, i) => {
                if (['外貌特征', '外貌', '打扮', '穿着打扮', '年龄', '身份', '职业'].includes(h) && row[i]) clues.push(row[i]);
            });
            if (tableGender) break;
        }

        let gender = tableGender || normalizeSpriteGender(ctx?.gender) || normalizeSpriteGender(survivor?.gender)
            || normalizeSpriteGender(ctx?.recipe?.gender) || normalizeSpriteGender(survivor?.recipe?.gender);
        // 仅使用同名结构化标签中的身份、外貌和可选性别；不截取正文窗口、简介或其他人的台词。
        if (!gender && name) {
            const snap = logicalSource.getCached();
            const recent = Array.isArray(snap?.turns) ? snap.turns.slice(-3).reverse().map(t => t?.body) : [];
            for (const body of new Set([snap?.currentBody, ...recent])) {
                if (typeof body !== 'string' || !body.includes(name)) continue;
                const tag = parseBodySurvivalTags(body).find(t => ['companion', 'meet', 'recruit'].includes(t.kind) && t.parts[0] === name);
                if (!tag) continue;
                gender = normalizeSpriteGender(tag.parts[3]);
                clues.push(...tag.parts.slice(1, 3));
                break;
            }
        }
        const appearanceText = (clues.join(' ').trim() || survivor?.appearance || String(ctx?.appearanceText || ''))
            .replace(/[他她]/g, '').trim();
        return { gender: gender || inferGenderFromText(appearanceText), appearanceText };
    }

    function survivorSpriteContext(survivor) {
        if (survivor.id === 'lead') {
            // 只有未发布的捏人预览是显式配方；已发布的主角存档交给 provider 迁移。
            const draft = survivor === pendingProtagonist?.protagonist;
            return { survivor, gender: survivor.gender, ...(draft ? { recipe: survivor.recipe } : {}) };
        }
        return { survivor, ...inferNpcAppearanceClues(survivor.name, { survivor }) };
    }

    const survivalSpriteResolverFn = (character, mood, ctx, outfit) => {
        const survivor = ctx?.survivor || getSurvivorByRef(character);
        if (survivor?.id === 'lead') {
            return spriteProvider.resolveSync(survivor.name, mood, survivorSpriteContext(survivor));
        }
        const clues = inferNpcAppearanceClues(character, { ...ctx, survivor });
        return spriteProvider.resolveSync(character, mood, { ...ctx, survivor, ...clues }, outfit);
    };
    if (globalObject && typeof globalObject === 'object') {
        globalObject.__IGS_SURVIVAL_SPRITE_RESOLVE__ = survivalSpriteResolverFn;
        globalObject.__IGS_SURVIVAL_BG_CONTEXT__ = () => {
            const cached = logicalSource.getCached();
            const loaded = resolveActiveSurvivalConfig();
            let campEstablished = false;
            if (cached && cached.ok === true && loaded.ok && loaded.config) {
                try {
                    const rep = replayJournal(cached.turns, replayConfig(loaded.config), { sessionId: cached.sessionId || 'session' });
                    campEstablished = rep?.camp?.established !== false;
                } catch { /* ignore */ }
            }
            return {
                campEstablished,
                fallbackText: String(cached?.currentBody || '').slice(0, 600),
            };
        };
    }
    const spriteKits = options.spriteKits || createSpriteKitRegistry({
        spriteProvider,
        cache: spriteCache,
        storage: storageLike,
        fetchImpl: typeof globalObject?.fetch === 'function' ? globalObject.fetch.bind(globalObject) : undefined,
        onChange: (detail) => {
            try { events.emit('igs:survival-sprite-kits-changed', detail); } catch { /* ignore */ }
        },
    });
    void spriteKits.hydratePersisted?.().catch(() => {});
    const spriteEditor = options.spriteEditor || createSpriteEditorPanel({
        global: globalObject,
        spriteProvider,
        spriteKits,
        draftsStore,
        getScope: resolveCurrentDraftScope,
    });
    const resolveSyncScopeKey = () => {
        const snap = logicalSource.getCached();
        return snap && snap.ok === true && snap.sessionId ? `${snap.sessionId}|${snap.branchId || 'main'}` : '';
    };
    const safeLocalStorage = (() => {
        try { return globalObject && globalObject.localStorage ? globalObject.localStorage : null; }
        catch { return null; }
    })();
    const survivorNpcChat = options.survivorNpcChat || createCampNpcInteraction({
        secondaryLlm,
        getPresetName: readSecondaryPresetName,
        storage: safeLocalStorage,
        getScopeKey: resolveSyncScopeKey,
        getCampSummary: () => {
            const livePreview = readCachedSurvivalPreview();
            if (livePreview?.brief) return livePreview.brief;
            const cached = logicalSource.getCached();
            if (!cached || cached.ok !== true) return '';
            const loaded = resolveActiveSurvivalConfig();
            if (!loaded.ok || !loaded.config) return '';
            return replayJournal(cached.turns, replayConfig(loaded.config), {
                sessionId: cached.sessionId || 'session',
                getAbilityScore: readSurvivalAbilityScore,
            }).brief || '';
        },
    });
    const campEventDirector = options.campEventDirector || createCampEventDirector({
        secondaryLlm,
        getPresetName: readSecondaryPresetName,
        storage: safeLocalStorage,
        getScopeKey: resolveSyncScopeKey,
    });
    const campChatterDirector = options.campChatterDirector || createCampChatterDirector({
        secondaryLlm,
        getPresetName: readSecondaryPresetName,
        storage: safeLocalStorage,
        getScopeKey: resolveSyncScopeKey,
    });
    const regionDirector = options.regionDirector || createRegionDirector({
        secondaryLlm,
        getPresetName: readSecondaryPresetName,
        storage: safeLocalStorage,
    });
    const worldClockSync = options.worldClockSync || createWorldClockSync({
        fetchImpl: globalObject && typeof globalObject.fetch === 'function' ? globalObject.fetch.bind(globalObject) : null,
        storage: safeLocalStorage,
    });
    void worldClockSync.sync().catch(() => {});
    const pregenFailureGuard = new Map(); // key -> { paused, retryCount, turnId, lastError, updatedAt }
    function resetPregenFailureGuard(key = null) {
        if (key != null && String(key).trim()) {
            pregenFailureGuard.delete(String(key).trim());
        } else {
            pregenFailureGuard.clear();
        }
    }
    function checkPregenFailureGuard(key, { force = false, turnId = null } = {}) {
        const fKey = String(key || '__generic__').trim() || '__generic__';
        const rec = pregenFailureGuard.get(fKey);
        if (!rec) return { ok: true };
        const normTurnId = turnId != null && String(turnId).trim() ? String(turnId).trim() : null;
        if (force || (normTurnId && rec.turnId && rec.turnId !== normTurnId)) {
            pregenFailureGuard.delete(fKey);
            return { ok: true };
        }
        if (rec.paused || rec.retryCount >= 3) {
            return {
                ok: false,
                reason: 'pregen-retry-exhausted',
                retryCount: rec.retryCount,
                maxRetries: 3,
                lastError: rec.lastError || '',
            };
        }
        return { ok: true };
    }

    // 零层投影会剥离机器 ops，战况必须同时写入用户可读的程序摘要。
    function segmentBrief(kind, report) {
        const title = kind === 'expedition' ? '【外部探险独立上下文】' : '【营地事件战报】';
        if (!report) return title;
        const { reportId, outcome, wounds, used, spoils } = report;
        return `${title}战报：${JSON.stringify({ reportId, outcome, wounds, used, spoils })}`;
    }
    const segmentRunner = options.segmentRunner || createImmersiveSegmentRunner({
        storage: safeLocalStorage,
        getScopeKey: resolveSyncScopeKey,
        getEventCheckContext: async () => {
            const view = await publicApi.replayCampWithDrafts();
            return { ...view, getAbilityScore: readSurvivalAbilityScore };
        },
        saveEventCheck: (scope, op) => draftsStore.enqueueOp(scope, op, { source: 'event-outcome' }),
        submitSegment: async ({ kind, id, segmentIndex, maxSegments, isFinalSegment, playerText, turnPrompts, markerId, signal, record, action, checkOp }) => {
            try { syncSceneAssetsInjection('normal'); } catch { /* ignore */ }
            const api = globalObject && globalObject.AutoCardUpdaterAPI;
            if (!api || typeof api.submitZeroLayerConcurrent !== 'function') {
                return { ok: false, code: 'concurrent-api-unavailable', message: '零层并发预生成接口不可用' };
            }
            const epoch = welcomeChatEpoch;
            const snap = logicalSource.getCached() || await logicalSource.read({ force: false }).catch(() => null);
            const view = publicApi && typeof publicApi.replayCampWithDrafts === 'function'
                ? await publicApi.replayCampWithDrafts().catch(() => null)
                : null;
            if (epoch !== welcomeChatEpoch) return { ok: false, reason: 'scope-changed' };
            const spire = record.meta?.spire;
            const expedition = kind === 'expedition' ? view?.preview?.expeditions?.byId?.[spire?.expId || id] : null;
            if (spire) {
                if (expedition?.status !== 'active' || !expedition.spire) return { ok: false, reason: 'spire-not-active' };
                const node = expedition.spireMap.floors.flat().find(n => n.id === spire.nodeId);
                const team = expedition.squad.map(memberId => view.preview.survivors.byId[memberId]).filter(Boolean)
                    .map(({ name, status, hp, maxHp, injury, stamina, wounds }) => ({ name, status, hp, maxHp, injury, stamina, wounds }));
                const reports = view.preview.combatLedger.reports.filter(r => expedition.nodes.some(n => n.reportId === r.reportId)
                    || expedition.lastStoryCombatId === r.combatId).map(({ outcome, wounds, used, spoils }) => ({ outcome, wounds, used, spoils }));
                turnPrompts = [...(turnPrompts || []), {
                    id: 'igs-survival-spire', position: 'system', role: 'system',
                    content: [
                        `小队抵达${expedition.destName}第${node.floor}层「${node.title}」。${expedition.destDescription} ${node.flavor}`,
                        `队伍现状：${JSON.stringify(team)}；已知战损：${JSON.stringify(reports)}；已走路线：${expedition.nodes.map(n => n.title).join('、')}。`,
                        `已知缴获：${JSON.stringify(expedition.bagLoot)}，${expedition.bagItems.map(i => i.name).join('、')}。此前决断：${(expedition.storyLogs || []).join('；')}。`,
                        '只写此处的沉浸式正文，尊重伤亡和行动，不编造途中变化，不复述或重复发放已有物资，不自行返营或推进时间。',
                        '真实获得才写 [igs-fx:item|获得|名称|描述|类别|稀有度]，结伴写 [surv:companion|姓名|职业身份|外貌简述]。',
                        isFinalSegment ? `文末用 [surv:exp-return|${id}|此处事件的结果] 收束，不再给选项。`
                            : `文末输出 [surv:event-choices|地名|探险|settle::抉择::做法::预写结果::废铁+1，物品:旧钥匙|advance::追问::做法::追问内容]。按情境改写，至少一项 settle。${EVENT_COMBAT_RULE}`,
                    ].join('\n'),
                }];
            } else if (kind === 'expedition') {
                const exp = expedition;
                const squadMembers = exp.squad.map((memberId) => view.preview.survivors.byId[memberId]);
                const dest = getAvailableDestinations(view.preview, view.config).find((d) => d.id === exp.destId);
                const payload = segmentIndex === 1 && record.meta.departure === true
                    ? { playerText: buildLedExpeditionDepartPrompt({ expedition: exp, squadMembers, dest, camp: view.preview.camp, clock: view.preview.clock, state: view.preview, combatRule: EVENT_COMBAT_RULE }), turnPrompts: [] }
                    : buildLedExpeditionCommandPrompt({ expedition: exp, squadMembers, dest, commandText: playerText, camp: view.preview.camp, clock: view.preview.clock, state: view.preview, combatRule: EVENT_COMBAT_RULE });
                playerText = payload.playerText;
                if (segmentIndex === 1 && record.meta.departure === true) {
                    recordMemoryRecallSnapshot({ at: Date.now(), mode: 'expedition', source: 'expedition-depart',
                        queryText: exp.destName, entries: [], promptBlock: playerText, diagnostics: [] });
                }
                turnPrompts = [...payload.turnPrompts, ...(turnPrompts || []), {
                    id: 'igs-survival-expedition-segment', position: 'system', role: 'system',
                    content: `${formatExpeditionScopedBrief(view.preview, exp, view.config)}\n当前第 ${segmentIndex}/${maxSegments} 段。${isFinalSegment
                        ? `本段必须完成返营并输出 [surv:exp-return|${id}|返营简述]，不再输出选项。`
                        : '未返营时文末输出 [surv:event-choices|探险决断|探险|advance::继续探索::行动说明|settle::撤离返营::带队撤回::小队返营]。'}`,
                }];
            }
            const perTurnCtx = kind !== 'expedition' && snap && snap.ok === true
                ? prepareMainMemoryRecallBeforeSubmit({
                    playerText,
                    snap,
                    allOps: [],
                    turnPrompts,
                    stateOverride: view?.ok ? view.preview : null,
                    configOverride: view?.ok ? view.config : null,
                })
                : null;
            const mergedTurnPrompts = mergeTurnPrompts(
                Array.isArray(turnPrompts) ? turnPrompts : [],
                perTurnCtx?.turnPrompts || [],
            );
            // 独立预生成不经过 turnComposer 的营地简报；只补主角公开信息，不带入营地内情。
            const genderFact = protagonistGenderFact(view?.preview);
            if (genderFact && (!expedition || expedition.squad.includes('lead'))) {
                mergedTurnPrompts.push({ id: 'igs-survival-lead-gender', position: 'depth', depth: 1, role: 'system', content: genderFact });
            }
            // 探险与沉浸事件直接预生成，不经过 turnComposer。
            mergedTurnPrompts.push(SURVIVAL_FORMAT_INPUT_PROMPT);
            let modelInput = playerText;
            const reports = action?.reportId
                ? (view?.pendingOps || []).filter(op => op.op === 'combat-report' && op.reportId === action.reportId)
                : expedition && !spire ? view.pendingOps.filter((op) => op.op === 'combat-report'
                    && (expedition.nodes.some((node) => node.combatId === op.combatId) || expedition.lastStoryCombatId === op.combatId)) : [];
            if (action?.reportId && !reports.length) return { ok: false, reason: 'combat-report-missing', message: '未找到对应的战报' };
            if (checkOp || reports.length) {
                // 检定事实只通过系统提示词提供，机器块没有可读简报，零层投影只留下剧情输入。
                const composed = checkOp
                    ? composeTurnInput({ playerText, ops: [checkOp] })
                    : composeTurnInput({ playerText, ops: reports, brief: segmentBrief(kind, reports[0]) });
                if (!composed.ok) return composed;
                modelInput = composed.input;
            }
            const previewRes = await api.submitZeroLayerConcurrent(
                modelInput,
                buildZeroLayerSubmitOptions({
                    markerId: markerId || `seg_camp_${id}_${segmentIndex}`,
                    previewOnly: true,
                    turnPrompts: mergedTurnPrompts,
                    signal,
                }, { includeConcurrent: false }),
            );
            if (!previewRes || previewRes.ok === false || !String(previewRes.body || '').trim()) {
                return {
                    ok: false,
                    code: String(previewRes?.code || previewRes?.reason || 'preview-pregen-empty'),
                    message: String(previewRes?.message || previewRes?.guidance || '模型返回正文为空'),
                };
            }
            return {
                ok: true,
                body: String(previewRes.body),

                input: playerText,
                sessionId: previewRes.sessionId || snap?.sessionId || 'default',
                branchId: previewRes.branchId || snap?.branchId || 'default',
            };
        },
        commitSegment: async ({ kind, id, segmentIndex, input, body, markerId, expectedSessionId, expectedBranchId, reportId, checkId }) => {
            const api = globalObject && globalObject.AutoCardUpdaterAPI;
            if (!api || typeof api.commitZeroLayerPreparedTurn !== 'function') {
                return { ok: false, code: 'commit-api-unavailable', message: '零层回写接口不可用' };
            }
            let pending = null;
            let commitScope = null;
            const spire = id.startsWith('spire_') ? segmentRunner.getState(id)?.meta?.spire : null;
            const originScope = resolveSyncScopeKey();
            // 普通结案也要先发布派发草稿，否则正文回放时还没有对应的地图事件。
            const hasProposal = kind === 'camp-event' && parseBodySurvivalTags(body)
                .some(tag => tag.kind === 'event-resolve' && tag.parts.length > 2);
            if (kind === 'expedition' || reportId || checkId || hasProposal) {
                const snap = await logicalSource.read({ force: true });
                if (!snap.ok) return { ok: false, reason: 'expedition-snapshot-unavailable' };
                pending = await collectPendingDraftsForSnapshot(draftsStore, snap);
                if (!pending.ok) return pending;
                commitScope = { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId };
                const ops = compactPendingDraftOps(pending.items.map((item) => item.op));
                if (checkId && !ops.some(op => op.eventCheck && op.chronicleId === checkId)) {
                    // 等待期间宿主可能已将草稿随其他楼层发布；读取失败不冒充已发布。
                    const view = await publicApi.replayCampWithDrafts();
                    if (!view.ok || view.pendingReadError || !view.authoritative.eventChecks?.[checkId]) {
                        return { ok: false, reason: 'event-outcome-missing', message: '未找到对应的剧情记录' };
                    }
                }
                const composed = composeTurnInput({ playerText: input, ops,
                    brief: checkId || (hasProposal && !reportId) ? '' : segmentBrief(kind, reportId && pending.items.find(item => item.op.reportId === reportId)?.op), batchId: pending.batchId });
                if (!composed.ok) return composed;
                input = composed.input;
            }
            if (kind === 'camp-event') input = withEventAfterword(input, body);
            const prepared = {
                input: input || `[营地沉浸事件·第${segmentIndex}段｜${id}]`,
                body,
                markerId: markerId || `commit_${id}_s${segmentIndex}`,
            };
            const scopeChanged = () => ({ ok: false, code: 'scope-changed', message: '剧情存档已变化，可重试或略过继续' });
            if ((spire || checkId) && (state.destroyed || originScope !== resolveSyncScopeKey() || !segmentRunner.getState(id))) return scopeChanged();
            let committed;
            try {
                committed = await api.commitZeroLayerPreparedTurn({
                    ...prepared,
                    expectedSessionId: expectedSessionId || undefined,
                    expectedBranchId: expectedBranchId || undefined,
                });
            } catch (err) {
                if (err?.code !== 'scope-changed') throw err;
                committed = scopeChanged();
            }
            if (committed?.ok === false && (committed.code || committed.reason) === 'scope-changed') {
                if (checkId) return scopeChanged();
                if (id.startsWith('spire_')) {
                    // 只允许预取的旧期望值失效；真正切档、换节点或草稿所在楼层变更不能重投。
                    const view = await publicApi.replayCampWithDrafts({ force: true });
                    const exp = view.ok && activeSpire(view.preview);
                    if (!spire || state.destroyed || !exp || view.preview.gameOver?.gameOver
                        || exp.expId !== spire.expId || exp.pendingStory?.nodeId !== spire.nodeId
                        || originScope !== resolveSyncScopeKey() || !segmentRunner.getState(id)
                        || view.scope.headTurnId !== commitScope.headTurnId) return scopeChanged();
                    committed = await api.commitZeroLayerPreparedTurn({
                        ...prepared, expectedSessionId: view.scope.sessionId, expectedBranchId: view.scope.branchId,
                    });
                } else {
                    committed = await api.commitZeroLayerPreparedTurn(prepared);
                }
            }
            if (!committed || committed.ok === false || !committed.turnId) {
                return {
                    ok: false,
                    code: String(committed?.code || committed?.reason || 'commit-prepared-turn-failed'),
                    message: String(committed?.message || '现场展开受阻，请稍后重试'),
                };
            }
            const freshSnap = await logicalSource.read({ force: true }).catch(() => null);
            if (pending) {
                if (!freshSnap?.ok || !freshSnap.turns.some((turn) => turn.turnId === committed.turnId)) return { ok: false, reason: 'expedition-commit-not-published' };
                const reconciled = await draftsStore.reconcilePublished({
                    scopes: pending.scopes, submittedIdMap: pending.itemsByScopeKey,
                    nextScope: { ...commitScope, headTurnId: committed.turnId }, fromHeadTurnId: commitScope.headTurnId,
                });
                if (reconciled?.ok === false) return reconciled;
            }
            const matchedTurn = (Array.isArray(freshSnap?.turns)
                ? freshSnap.turns.find((t) => t && t.turnId === committed.turnId)
                : null) || readLatestTurnFromSnapshot(freshSnap);
            const ordinal = Number.isInteger(matchedTurn?.ordinal)
                ? matchedTurn.ordinal
                : (freshSnap?.turns?.length || 1);
            return { ok: true, turnId: committed.turnId, ordinal };
        },
    });
    const combatOutbox = options.combatOutbox || createCombatOutbox({
        indexedDB: options.indexedDB !== undefined ? options.indexedDB : (globalObject && globalObject.indexedDB),
        draftsStore,
    });
    void combatOutbox.hydrate?.().catch(() => {});
    let survivalAudioController;
    const survivalCombatHost = options.survivalCombatHost || options.localCombatModal || createSurvivalCombatHost({
        global: globalObject,
        playSfx: kind => survivalAudioController?.playSfx(kind),
        draftsStore,
        combatOutbox,
        combatLedger: {
            append: (...args) => combatServices?.getLedger?.()?.append?.(...args),
            effectiveState: (...args) => combatServices?.getLedger?.()?.effectiveState?.(...args),
        },
        getScope: resolveCurrentDraftScope,
        spriteProvider,
        survivalBgCache,
        getCombatSettings: () => {
            try { return getUnifiedSettingsSnapshot()?.readerSettings?.combatExpansion || {}; }
            catch { return {}; }
        },
        getHandoffPhase: segment => segment ? segmentRunner.getState(segment.eventId)?.phase : segmentRunner.getProtagonistLockInfo()?.phase,
        onCombatSettled: async (reportOp, summary, eventSegment) => {
            if (summary?.ledgerError) campPanel.showToast(summary.ledgerError, 'bad');
            const rec = eventSegment ? segmentRunner.getState(eventSegment.eventId) : null;
            if (eventSegment) {
                if (!rec || eventSegment.scopeKey !== resolveSyncScopeKey() || rec.segmentIndex !== eventSegment.segmentIndex) return;
                if (rec.kind === 'camp-event') {
                    return handleImmersiveSegmentAction(rec.id, {
                        kind: 'custom', reportId: reportOp.reportId,
                        text: '承接刚结束的战斗，以本轮程序块中的战报为准续写事件结局，不要重复结算战斗。',
                    });
                }
            }
            const expedition = rec || segmentRunner.listActive().find((record) => record.kind === 'expedition' && record.phase === SEGMENT_PHASES.VIEWING);
            if (reportOp.combatId?.startsWith('spire_') || expedition?.meta?.spire || spirePanel.isOpen?.()) {
                const view = await publicApi.replayCampWithDrafts({ force: true });
                if (!view.ok) return view;
                const exp = activeSpire(view.preview);
                if (!exp && ['victory', 'flee'].includes(reportOp.outcome)) {
                    const run = Object.values(view.preview.expeditions.byId).find(e => e.spire && e.lastReportId === reportOp.reportId);
                    const from = run?.spireRewards.findIndex(tx => tx.id.startsWith('return_'));
                    if (from >= 0) {
                        const written = await writeSpireRewards(run, from, view.scope);
                        if (!written.ok) campPanel.showToast('行囊入账失败', 'bad');
                    }
                }
                if (!exp || view.preview.gameOver?.gameOver) {
                    clearSpireStories();
                    survivalIgsHud.setEventStageOverlay(null);
                    app?.igsUi?.closeReader?.();
                    if (view.preview.gameOver?.gameOver) return openSpireMap(view);
                    spirePanel.close();
                    return campPanel.open({ primaryMode: true, tab: 'build' });
                }
                prefetchSpire(exp, view.preview);
                if (!exp.pendingStory || !expedition?.meta?.spire) return openSpireMap(view);
            }
            if (expedition && summary.kind === 'expedition' && reportOp.reportId) {
                const text = '承接刚结束的战斗，以本轮程序块中的战报为准续写探险，不要重复结算战斗。';
                return handleImmersiveSegmentAction(expedition.id, { kind: 'custom', text, reportId: reportOp.reportId });
            }
            try { await readSurvivalHeroInventory(); } catch { /* ignore */ }
            try { await campPanel?.refresh?.(); } catch { /* ignore */ }
            try { await expeditionPanel?.refresh?.(); } catch { /* ignore */ }
            try { await survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
        },
    });

    async function resolveSurvivalHeroLedger() {
        const ledgerImpl = combatServices?.getLedger?.();
        if (!ledgerImpl || typeof ledgerImpl.effectiveState !== 'function') return null;
        try {
            const st = await ledgerImpl.effectiveState({ raw: true, includePendingRewards: true });
            if (!st?.ok || !(st.characters instanceof Map)) return null;
            const heroId = st.attributes?.heroId;
            const byIdHero = heroId ? st.characters.get(heroId) : null;
            const hero = (byIdHero && byIdHero.kind === 'deck-character')
                ? byIdHero
                : ([...st.characters.values()].find((c) => c && c.kind === 'deck-character') || null);
            return hero ? { ledgerImpl, state: st, hero } : null;
        } catch {
            return null;
        }
    }

    async function readSurvivalHeroInventory() {
        const ctx = await resolveSurvivalHeroLedger();
        if (!ctx) return null;
        let preview = readCachedSurvivalPreview();
        if (!preview && publicApi && typeof publicApi.replayCampWithDrafts === 'function') {
            try {
                const view = await publicApi.replayCampWithDrafts();
                if (view?.ok) preview = view.preview;
            } catch { /* ignore */ }
        }
        const inv = buildSurvivalHeroInventoryView(ctx.hero, preview);
        return inv;
    }

    async function setSurvivalHeroGear(gearId, equip, slotIndex = undefined) {
        const ctx = await resolveSurvivalHeroLedger();
        if (!ctx || typeof ctx.ledgerImpl.setGear !== 'function') {
            return { ok: false, reason: 'combat-generate-unavailable' };
        }
        const res = await ctx.ledgerImpl.setGear(ctx.hero.id, gearId, equip === true, slotIndex);
        if (res?.ok === true) {
            try { await survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
            try { await campPanel?.refresh?.(); } catch { /* ignore */ }
        }
        return res;
    }

    async function sellSurvivalHeroItem(kind, id, count = 1) {
        const ctx = await resolveSurvivalHeroLedger();
        if (!ctx) return { ok: false, reason: 'combat-sell-unavailable' };
        const fn = kind === 'gear'
            ? ctx.ledgerImpl.sellGear
            : (kind === 'keepsake' ? ctx.ledgerImpl.sellKeepsake : null);
        if (typeof fn !== 'function') return { ok: false, reason: 'combat-sell-unavailable' };
        const res = await fn(String(id || ''), count);
        if (res?.ok === true) {
            try { await readSurvivalHeroInventory(); } catch { /* ignore */ }
            try { await survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
            try { await campPanel?.refresh?.(); } catch { /* ignore */ }
        }
        return res;
    }

    async function useSurvivalInventoryItem(itemRef) {
        const ctx = await resolveSurvivalHeroLedger();
        if (!ctx || typeof ctx.ledgerImpl.useItem !== 'function') {
            return { ok: false, reason: 'combat-use-unavailable' };
        }
        const refText = String(itemRef || '').trim();
        const normRef = normalizeTacticalItemId(refText);
        const ledgerItem = (ctx.hero.items || []).find((it) => {
            if (!it) return false;
            return it.itemId === refText
                || it.name === refText
                || (normRef && normalizeTacticalItemId(it.itemId) === normRef);
        });
        if (ledgerItem) {
            const hasHeal = (ledgerItem.effects || []).some((ef) => ef?.op === 'heal' && Number(ef.amount) > 0);
            if (!hasHeal) return { ok: false, reason: 'combat-use-battle-only' };
            const res = await ctx.ledgerImpl.useItem(ledgerItem.itemId);
            if (res?.ok === true) {
                try { await readSurvivalHeroInventory(); } catch { /* ignore */ }
                try { await survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
            }
            return res;
        }
        const inv = await readSurvivalHeroInventory();
        const unifiedItem = (inv?.items || []).find((it) => it && (it.itemId === refText || it.name === refText || (normRef && it.itemId === normRef)));
        if (unifiedItem) {
            const hasHeal = (unifiedItem.effects || []).some((ef) => ef?.op === 'heal' && Number(ef.amount) > 0);
            return { ok: false, reason: hasHeal ? 'combat-use-full-hp' : 'combat-use-battle-only' };
        }
        return { ok: false, reason: 'combat-item-insufficient' };
    }

    async function sellKeepsakeToSettlement({ settlementId, keepsake } = {}) {
        const sid = String(settlementId || '').trim();
        const lootId = String(keepsake?.lootId || keepsake?.itemId || '').trim();
        if (!sid || !lootId) return { ok: false, reason: 'invalid_keepsake_id', message: '缺少聚落或杂物信息' };
        const view = publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? await publicApi.replayCampWithDrafts()
            : null;
        const preview = view?.ok ? view.preview : readCachedSurvivalPreview();
        const dip = preview?.diplomacy || null;
        const stRec = dip?.settlements?.[sid] || null;
        if (stRec && (stRec.hostile || Number(stRec.reputation) <= -60)) {
            return { ok: false, reason: 'settlement_hostile', message: '该聚落当前与营地敌对，拒绝收购杂物' };
        }
        if (Array.isArray(dip?.soldKeepsakeIds) && dip.soldKeepsakeIds.includes(lootId)) {
            return { ok: false, reason: 'keepsake_already_sold', message: '该战利品杂物已售出，无法重复变现' };
        }
        const ctx = await resolveSurvivalHeroLedger();
        if (!ctx || typeof ctx.ledgerImpl.sellKeepsake !== 'function') {
            return { ok: false, reason: 'combat-sell-unavailable', message: '无法核销主角背包杂物' };
        }
        const scope = await resolveCurrentDraftScope();
        if (!scope || !draftsStore || typeof draftsStore.enqueueOp !== 'function') {
            return { ok: false, reason: 'drafts-unavailable', message: '草稿账本暂不可用' };
        }
        // 先核销主角战斗账本中的对应杂物（payout: 'scrip'，不发放战斗积分），杜绝同一件杂物重复分解刷钱
        const revokeRes = await ctx.ledgerImpl.sellKeepsake(lootId, 1, { payout: 'scrip' });
        if (!revokeRes || revokeRes.ok !== true) {
            return { ok: false, reason: revokeRes?.reason || 'combat-keepsake-missing', message: '背包中已无此战利品杂物' };
        }
        const day = Math.max(1, Number(preview?.clock?.day) || 1);
        const totalScrip = computeKeepsakeScripPrice(
            { rarity: keepsake?.rarity || 'common', junk: keepsake?.junk === true },
            { settlementId: sid, reputation: Number(stRec?.reputation) || 0, day },
        );
        const enq = await draftsStore.enqueueOp(scope, {
            v: 1,
            op: 'settlement-trade',
            settlementId: sid,
            action: 'sell_keepsake',
            keepsakeId: lootId,
            keepsakeName: String(keepsake?.name || '战利品杂物').slice(0, 32),
            rarity: String(keepsake?.rarity || 'common'),
            ...(keepsake?.junk === true ? { junk: true } : {}),
            day,
        }, { source: 'camp-panel-keepsake-trade' });
        if (!enq || enq.ok === false) {
            return { ok: false, reason: enq?.reason || 'settlement-trade-failed', message: enq?.message || '写入行市交易失败' };
        }
        try { await readSurvivalHeroInventory(); } catch { /* ignore */ }
        try { await survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
        return { ok: true, keepsakeId: lootId, totalScrip };
    }

    async function openSurvivalHeroPanel(kind = 'inventory') {
        try { await readSurvivalHeroInventory(); } catch { /* ignore */ }
        const tryOpen = () => {
            if (kind === 'combat-deck' && typeof app?.igsUi?.openCombatDeck === 'function') {
                return app.igsUi.openCombatDeck();
            }
            if (typeof app?.igsUi?.openRecord === 'function') {
                return app.igsUi.openRecord('inventory');
            }
            return { ok: false, reason: 'reader-not-open' };
        };
        let result = await tryOpen();
        if ((!result || result.ok === false) && typeof publicApi?.openLatestAvailable === 'function') {
            const opened = await publicApi.openLatestAvailable('web', { skipTitle: true }).catch(() => ({ ok: false }));
            if (opened && opened.ok !== false) result = await tryOpen();
        }
        if (result && result.ok !== false) campPanel?.close?.();
        return result || { ok: false, reason: 'reader-not-open' };
    }

    async function openLocalCombatForEncounter(encounter, kind = 'expedition') {
        const effectiveKind = encounter?.kind || kind || 'expedition';
        const view = publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? await publicApi.replayCampWithDrafts()
            : null;
        const preview = view?.ok ? view.preview : null;
        const byId = preview?.survivors?.byId || {};
        const lead = byId.lead || null;

        // 自动带入与主角同行的真实幸存者队友（远征小队成员 / 营地迎战留守成员）
        let getEventCamp = null;
        let controlledSurvivor = lead;
        let allies = [];
        const expSquad = Array.isArray(encounter?.squad) && encounter.squad.length > 0
            ? encounter.squad
            : (effectiveKind === 'expedition' && encounter?.expId && preview?.expeditions?.byId?.[encounter.expId]?.squad
                ? preview.expeditions.byId[encounter.expId].squad
                : null);

        const run = preview?.expeditions?.byId?.[encounter?.expId];
        const carried = run?.spire ? run.broughtSupplies : null;
        if (effectiveKind === 'expedition' && Array.isArray(expSquad) && expSquad.length > 0) {
            const validSquad = expSquad
                .map((id) => byId[id])
                .filter((s) => s && s.status === 'member' && (!run?.spire || !isSpireDowned(s)));
            if (validSquad.length > 0) {
                const hasLeadInSquad = validSquad.some((s) => s.id === 'lead');
                if (hasLeadInSquad) {
                    controlledSurvivor = lead || validSquad[0];
                    allies = validSquad.filter((s) => s.id !== controlledSurvivor.id);
                } else {
                    // 外派小队代行遇敌：主角留守营地不得越界参战，由外派小队领队作为本场主控单位出战
                    const expRec = encounter?.expId ? preview?.expeditions?.byId?.[encounter.expId] : null;
                    const leaderObj = (expRec?.leader && validSquad.find((s) => s.id === expRec.leader)) || validSquad[0];
                    controlledSurvivor = leaderObj;
                    allies = validSquad.filter((s) => s.id !== controlledSurvivor.id);
                }
            }
        } else if (effectiveKind === 'incident' && encounter.eventSegment) {
            const byName = new Map(Object.values(byId).filter(Boolean).map(s => [s.name, s]));
            const names = Array.isArray(encounter.allies) ? encounter.allies : [];
            allies = names.map(name => byName.get(name) || byId[name]).filter(s => s?.id);
            // 整备期间只取同一分支的内存预览，不为换人或开战重读存档。
            const scopeKey = draftScopeKey(view?.scope);
            getEventCamp = () => cachedHudPreview && draftScopeKey(cachedHudScope) === scopeKey ? cachedHudPreview : preview;
        } else if (Array.isArray(encounter?.squad) && encounter.squad.length > 0) {
            allies = encounter.squad
                .filter((id) => id !== 'lead')
                .map((id) => byId[id])
                .filter((s) => s && s.status === 'member');
        } else if (effectiveKind === 'raid') {
            const activeOutIds = activeSquadIds(preview);
            allies = Object.values(byId)
                .filter((s) => s && s.id !== 'lead' && s.status === 'member' && !activeOutIds.has(s.id))
                .slice(0, 2);
        }

        // 优先从 IGS 战斗账本读取主角当前真实卡组（含初始 20 张卡、升级、抽卡、特质、装备被动及零层待同步战斗奖励），确保「人物状态 -> 卡组」与实战完全统一
        const heroLedgerView = (await resolveSurvivalHeroLedger())?.hero;

        // 仅在主动迎击左上角「未知威胁」时挂接威胁专属战术包；剧本主线袭击（如铁锈帮总攻）保持自身标题与敌阵，绝不串台！
        const activeThreatForCombat = encounter?.threatId
            ? (preview?.threat?.active || null)
            : null;
        const tacticalPackage = encounter?.tacticalPackage
            || (activeThreatForCombat
                ? buildCombatTacticalPackage(activeThreatForCombat, preview?.camp, {
                    day: Number(preview?.clock?.day || preview?.camp?.day || 1),
                    difficulty: preview?.startConfig?.difficulty || preview?.meta?.difficulty || preview?.camp?.difficulty || 'standard',
                })
                : null);

        // 4. 完整接通兵工厂 buildCombatBridgePayload（statBonuses / forgedGear / allInjectedCards / turretSalvos）
        let combatBridge = null;
        if (preview?.camp) {
            try {
                const vehBonuses = getVehicleExpeditionBonuses(preview);
                const gridReport = evaluatePowerGrid(preview.camp, view?.config || null, preview?.customRegistry || null);
                // 若战术情报包已生成反制卡，避免与 deployedPreps 重复注入同名 0 费反制卡
                const bridgeDeployedPreps = tacticalPackage?.mode === 'advantage' ? [] : (preview.camp.deployedPreps || []);
                combatBridge = buildCombatBridgePayload(preview.camp, {
                    customRegistry: preview?.customRegistry || null,
                    vehicleBonuses: { ...vehBonuses, cards: vehBonuses.supportCards || [] },
                    isBaseDefense: effectiveKind === 'raid' || effectiveKind === 'incident',
                    deployedPreps: bridgeDeployedPreps,
                    gridReport,
                });
            } catch (err) {
                console.warn('[IGS Survival] buildCombatBridgePayload failed:', err);
                combatBridge = null;
            }
        }
        const highDanger = effectiveKind === 'raid'
            || encounter?.danger === 'high'
            || encounter?.danger === 'extreme'
            || Number(encounter?.threat || encounter?.effectiveStrength || 0) >= 28;

        const dest = run?.spireMap || (run?.destId && resolveDestinationById(preview, view.config, run.destId));
        const ring = Number(encounter?.ring ?? run?.ring ?? dest?.ring ?? preview?.camp?.unlockedRing);
        const biome = encounter?.biome || dest?.biome || preview?.camp?.biome || 'urban_ruin';
        const result = await survivalCombatHost.open({
            eventSegment: encounter?.eventSegment,
            kind: effectiveKind,
            llm: secondaryLlm,
            ring: [1, 2, 3].includes(ring) ? ring : 1,
            biome,
            resolveRewardCards: ({ offer, archetype, biome: region = biome, encounterTitle, signal }) =>
                hydrateOfferWithLlmCards(offer, { archetype, biome: region, encounterTitle, llm: secondaryLlm, signal }),
            difficulty: preview?.startConfig?.difficulty || state?.startConfig?.difficulty || 'standard',
            combatId: encounter?.combatId || `cbt_${Date.now()}`,
            encounterTitle: encounter?.encounterTitle || encounter?.title || '',
            enemyName: encounter?.enemyName || encounter?.title || '废土敌对目标',
            enemyThreat: encounter?.threat || encounter?.effectiveStrength || 18,
            enemyList: Array.isArray(encounter?.enemies) ? encounter.enemies : null,
            defenseBonus: effectiveKind === 'raid' ? (preview?.camp?.defense || 0) : 4,
            campDefense: preview?.camp?.defense || 0,
            battleBuff: preview?.camp?.battleBuff || null,
            tacticalBag: carried ? {} : preview?.camp?.tacticalBag || null,
            ...(carried ? { supplies: carried } : {}),
            tacticalPackage: run?.spire ? { ...tacticalPackage, spire: {
                ...computeExpeditionCarryState(preview, run), scoutAdvantage: run.scoutAdvantage,
            } } : tacticalPackage,
            combatBridge,
            highDanger,
            threatId: encounter?.threatId || null,
            incidentId: encounter?.incidentId || null,
            cornerstones: preview?.orders?.cornerstones || preview?.camp?.cornerstones || [],
            playerName: controlledSurvivor?.name || lead?.name || '营长',
            playerSurvivor: controlledSurvivor || lead,
            heroLedgerView: (!controlledSurvivor || controlledSurvivor.id === 'lead') ? heroLedgerView : null,
            allies,
            getEventCamp,
            survivorsById: byId,
            destName: encounter?.destName || '',
            medsAvailable: Math.min(carried ? carried.medicine || carried.meds || 0 : Infinity, Math.max(0, Number(preview?.camp?.resources?.medicine ?? preview?.camp?.resources?.meds) || 0)),
            canEscape: encounter?.canEscape !== false,
            autoStart: encounter?.autoStart === true,
        });
        if (result?.ok) syncRadio(cachedHudPreview);
        return result;
    }
    function getExpeditionRuntime(expId) {
        if (!expId) return null;
        const segment = segmentRunner.getState(expId);
        if (segment && segment.phase !== SEGMENT_PHASES.RESOLVED) return {
            expId, phase: segment.phase,
            status: [SEGMENT_PHASES.GENERATING, SEGMENT_PHASES.PROCESSING].includes(segment.phase) ? 'submitting' : (segment.phase === SEGMENT_PHASES.FAILED ? 'failed' : 'ready'),
            error: segment.lastError?.message || '',
        };
        return null;
    }

    async function fallbackSettleExpedition(expId) {
        const key = String(expId || '').trim();
        if (!key) return { ok: false, reason: 'missing-exp-id' };
        if (segmentRunner.getState(key)) return abandonImmersiveCampEvent(key);
        const scope = await resolveCurrentDraftScope();
        if (!scope || !draftsStore || typeof draftsStore.enqueueOp !== 'function') {
            return { ok: false, reason: 'drafts-unavailable' };
        }
        const enq = await draftsStore.enqueueOp(scope, {
            v: 1,
            op: 'expedition-return',
            expId: key,
            outcome: 'returned',
            summary: '按本地探索保底结算并安全返营。',
        }, { source: 'expedition-fallback-settle' });
        if (!enq || enq.ok === false) return enq || { ok: false, reason: 'fallback-settle-failed' };
        await campPanel?.refresh?.().catch(() => {});
        await expeditionPanel?.refresh?.().catch(() => {});
        void survivalIgsHud?.refresh?.().catch(() => {});
        try { campPanel?.showToast?.('已按本地探索结算返营，物资与回岗已登记到待同步账本。', 'good'); } catch { /* ignore */ }
        return { ok: true, expId: key, draftOpId: enq.id };
    }

    async function retryBackgroundExpeditionTurn(expId) {
        const key = String(expId || '').trim();
        if (segmentRunner.getState(key)) return retryImmersiveCampEvent(key);
        const view = publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? await publicApi.replayCampWithDrafts()
            : null;
        const exp = view?.ok ? view.preview?.expeditions?.byId?.[key] : null;
        if (!exp) return { ok: false, reason: 'expedition-not-found' };
        return submitBackgroundExpeditionTurn({
            expId: key,
            playerText: `继续推进「${exp.destName || '外出目标'}」的实地探索，并回报最新发现。`,
            title: `探险 · ${exp.destName || '外出探索'}`,
        });
    }

    async function submitBackgroundExpeditionTurn({ expId, playerText, turnPrompts = null, departure = false } = {}) {
        const rec = segmentRunner.getState(expId);
        if (rec) return handleImmersiveSegmentAction(expId, { kind: 'custom', text: playerText });
        const view = await publicApi.replayCampWithDrafts({ force: true });
        if (!view.ok) return view;
        const exp = view.preview.expeditions.byId[expId];
        if (exp?.spire) return openSpireMap(view);
        const run = segmentRunner.start('expedition', expId, {
            pregenerate: true, title: `探险 · ${exp.destName}`, badgeLabel: '亲征探险',
            playerText, turnPrompts: turnPrompts || [], meta: { kind: 'expedition', destName: exp.destName, departure },
        });
        await campPanel.refresh();
        void expeditionPanel.refresh();
        const result = await run;
        await campPanel.refresh();
        await expeditionPanel.refresh();
        return result;
    }

    const storyKey = (exp, nodeId) => `spire_${exp.expId}_${nodeId}`;

    function clearSpireStories() {
        for (const rec of segmentRunner.listActive()) {
            if (rec.meta?.spire) clearSpireStory(rec.id);
        }
    }

    const storyFlights = new Map();
    function generateSpireStory(exp, node, fingerprint) {
        const key = storyKey(exp, node.id);
        const flight = segmentRunner.start('expedition', key, {
            pregenerate: true, previewOnly: true, title: node.title, badgeLabel: exp.destName,
            playerText: `进入${exp.destName}的${node.title}。${node.flavor}`,
            meta: { kind: 'expedition', spire: { expId: exp.expId, nodeId: node.id, fingerprint } },
        }).catch(error => ({ ok: false, message: error.message })).finally(() => {
            if (storyFlights.get(key) === flight) storyFlights.delete(key);
        });
        storyFlights.set(key, flight);
        return flight;
    }

    function prefetchSpire(exp, preview) {
        const target = exp?.prefetch;
        if (!target || exp.currentFloor !== target.targetFloor - 2 || exp.pendingRoom || exp.pendingEncounter || preview.gameOver?.gameOver) return;
        const node = exp.spireMap.floors[target.targetFloor - 1][0];
        const key = storyKey(exp, node.id);
        if (!segmentRunner.getState(key) && !storyFlights.has(key)) void generateSpireStory(exp, node, target.fingerprint);
    }

    function clearSpireStory(key) {
        storyFlights.delete(key);
        segmentRunner.clearRecord(key);
    }

    async function enterSpireStory(exp, node, signal, preview) {
        const key = storyKey(exp, node.id);
        const scope = resolveSyncScopeKey();
        const invalid = () => signal.aborted || state.destroyed || scope !== resolveSyncScopeKey();
        const fingerprint = computeSpireTeamFingerprint(preview, exp);
        const viewing = r => r?.phase === SEGMENT_PHASES.VIEWING && r.segments.at(-1)?.committed;
        // 从进房开始计时；离开地图只停止等待，超时才丢弃本次生成，允许原地重试。
        async function waitForStory(flight) {
            let timer, cancel;
            const deadline = new Promise(resolve => {
                cancel = () => resolve({ ok: false, reason: 'aborted' });
                if (invalid()) return cancel();
                signal.addEventListener('abort', cancel, { once: true });
                timer = setTimer(() => {
                    if (!invalid() && storyFlights.get(key) === flight) clearSpireStory(key);
                    resolve({ ok: false, reason: 'story-timeout', message: '废土遭遇生成超时' });
                }, options.spireStoryTimeoutMs ?? 90000);
            });
            try {
                return await Promise.race([flight, deadline]);
            } finally {
                clearTimer(timer);
                signal.removeEventListener('abort', cancel);
            }
        }
        try {
            let rec = segmentRunner.getState(key);
            const flight = storyFlights.get(key);
            if (flight && (!rec || rec.meta?.spire?.fingerprint === fingerprint)) {
                const result = await waitForStory(flight);
                if (invalid()) return;
                if (result?.ok === false) return result;
                rec = segmentRunner.getState(key);
            }
            if (!viewing(rec) && (rec?.phase !== SEGMENT_PHASES.SEGMENT_READY || rec.meta?.spire?.fingerprint !== fingerprint)) {
                if (rec) clearSpireStory(key);
                const generated = await waitForStory(generateSpireStory(exp, node, fingerprint));
                if (invalid()) return;
                if (!generated?.ok) return generated || { ok: false };
            }
            return await openImmersiveCampEvent('opening', key, signal);
        } catch (error) {
            if (!invalid()) survivalIgsHud?.setEventStageOverlay?.(null);
            return { ok: false, message: error.message };
        }
    }

    async function writeSpireRewards(exp, from, scope) {
        const transactions = exp.spireRewards.slice(from);
        if (!transactions.length) return { ok: true };
        const ctx = await resolveSurvivalHeroLedger();
        if (!ctx) return { ok: false, message: '主角账本暂不可用' };
        const plan = buildSpireLedgerEntries(ctx.hero, exp.expId, transactions, scope.headTurnId || 'root');
        if (!plan.ok) return plan;
        return ctx.ledgerImpl.append(plan.entries);
    }

    async function enqueueSpire(op, data, view = null) {
        const before = view || await publicApi.replayCampWithDrafts();
        if (!before.ok || before.preview.gameOver?.gameOver || activeSpire(before.preview)?.expId !== data.expId) {
            return { ok: false, reason: 'spire-not-active' };
        }
        const enq = await draftsStore.enqueueOp(before.scope, { v: 1, op, ...data }, { source: 'spire-panel' });
        if (!enq.ok) return enq;
        const after = await publicApi.replayCampWithDrafts();
        if (!after.ok) return after;
        const rejected = after.pendingRejected?.find(r => enq.id && after.pendingItems?.[r.index]?.id === enq.id);
        if (rejected) {
            await draftsStore.removeOp(before.scope, enq.id);
            return { ok: false, reason: rejected.reason, message: rejected.message };
        }
        const run = after.preview.expeditions.byId[data.expId];
        const written = await writeSpireRewards(run, activeSpire(before.preview).spireRewards.length, before.scope)
            .catch(error => ({ ok: false, message: error.message }));
        if (!written.ok) {
            await draftsStore.removeOp(before.scope, enq.id);
            return written;
        }
        if (data.optionId === 'emergency') clearSpireStory(storyKey(run, data.nodeId));
        const exp = activeSpire(after.preview);
        if (!exp || after.preview.gameOver?.gameOver) {
            if (op !== 'spire-story-settle') clearSpireStories();
        } else if (op === 'spire-move') prefetchSpire(exp, after.preview);
        syncRadio(after);
        return after;
    }

    const pregenPromises = new Map(); // eventKey -> Promise（单飞去重，杜绝并发重复提交主库）
    function readLatestTurnFromSnapshot(snap) {
        const turns = Array.isArray(snap?.turns) ? snap.turns : [];
        if (!turns.length) return null;
        return turns[turns.length - 1] || null;
    }

    async function pregenerateImmersiveCampEvent({ force = false, linkedEvent = null, stageOnly = false } = {}) {
        const linkId = linkedEvent?.id ? String(linkedEvent.id).trim() : null;
        const entityId = linkId || `camp_ev_${Date.now().toString(36).slice(-5)}`;
        const flightKey = linkId || '__generic__';
        if (pregenPromises.has(flightKey)) {
            return pregenPromises.get(flightKey);
        }
        const cachedSnapForGate = logicalSource.getCached();
        const gateBeforeCheck = checkPregenFailureGuard(linkId, {
            force,
            turnId: cachedSnapForGate?.headTurnId || null,
        });
        if (!gateBeforeCheck.ok) {
            return {
                ok: false,
                reason: gateBeforeCheck.reason,
                retryCount: gateBeforeCheck.retryCount,
                maxRetries: gateBeforeCheck.maxRetries,
                lastError: gateBeforeCheck.lastError || '',
            };
        }
        const existing = linkId ? segmentRunner.getState(linkId) : null;
        if (existing && !force) {
            if (existing.phase === SEGMENT_PHASES.SEGMENT_READY) {
                return { ok: true, alreadyReady: true, staged: true, record: existing, event: existing };
            }
            if (existing.phase === SEGMENT_PHASES.FAILED) {
                return {
                    ok: false,
                    reason: 'event-pregen-failed',
                    error: existing.lastError || null,
                    record: existing,
                };
            }
            if (existing.phase !== SEGMENT_PHASES.IDLE && existing.phase !== SEGMENT_PHASES.RESOLVED) {
                return { ok: false, reason: 'immersive-event-already-active', state: existing };
            }
        }

        const run = (async () => {
            const snap = logicalSource.getCached() || await logicalSource.read({ force: false }).catch(() => null);
            if (!snap || snap.ok !== true) {
                return { ok: false, reason: 'zero-layer-unavailable' };
            }
            const currentTurnId = snap.headTurnId || null;
            const retryGate = checkPregenFailureGuard(linkId, { force, turnId: currentTurnId });
            if (!retryGate.ok) {
                return {
                    ok: false,
                    reason: retryGate.reason,
                    retryCount: retryGate.retryCount,
                    maxRetries: retryGate.maxRetries,
                    lastError: retryGate.lastError || '',
                };
            }
            const originScope = `${snap.sessionId}|${snap.branchId}`;
            const view = publicApi && typeof publicApi.replayCampWithDrafts === 'function'
                ? await publicApi.replayCampWithDrafts()
                : null;
            if (!view?.ok || !view.preview?.camp) return { ok: false, reason: 'camp-unavailable' };
            const preview = view.preview;
            if (!getCampUnlockStatus(preview).unlocked) return { ok: false, reason: 'camp-locked' };
            const targetEv = linkId ? (preview.events?.byId?.[linkId] || linkedEvent) : null;
            if (linkId && !stageOnly && targetEv && targetEv.status && targetEv.status !== 'active') {
                return { ok: false, reason: 'linked-event-not-active' };
            }

            if (force && existing && existing.phase === SEGMENT_PHASES.FAILED && !existing.engaged) {
                const cleared = segmentRunner.clearRecord(linkId);
                if (!cleared.ok) return reportImmersiveResolutionFailure(existing, cleared);
            }

            const openingPayload = buildImmersiveEventOpeningTurnPayload({
                state: preview,
                config: view.config,
                linkedEvent: targetEv,
            });
            const presentNpcs = Object.values(preview.survivors?.byId || {}).filter((s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild'));
            const anchorNpc = (targetEv?.npcId && preview.survivors?.byId?.[targetEv.npcId]) || presentNpcs[0] || null;
            const startRes = await segmentRunner.start('camp-event', entityId, {
                pregenerate: true,
                title: targetEv?.title || '营地事件',
                badgeLabel: targetEv?.badgeLabel || String(targetEv?.title || '营地事件').slice(0, 8),
                playerText: openingPayload.playerText,
                input: openingPayload.playerText,
                turnPrompts: openingPayload.turnPrompts,
                markerId: `pregen_${entityId}`,
                meta: {
                    linkedEventId: linkId,
                    day: preview.clock?.day || 1,
                    npcName: targetEv?.npcName || anchorNpc?.name || '',
                    anchorId: targetEv?.anchorId || 'lot-core',
                    xPct: Number.isFinite(Number(targetEv?.xPct)) ? Number(targetEv.xPct) : 50,
                    yPct: Number.isFinite(Number(targetEv?.yPct)) ? Number(targetEv.yPct) : 45,
                    kind: targetEv?.kind || 'event',
                },
            });

            if (!startRes || startRes.ok === false) {
                if (startRes?.abandoned || startRes?.discarded || startRes?.reason === 'record-cleared') {
                    return { ok: false, abandoned: true, discarded: true, reason: 'record-cleared' };
                }
                const errObj = startRes?.error || startRes;
                if (isPersistUnknownError(errObj)) {
                    const rec = await recoverPersistUnknownOnce('pregenerate');
                    if (rec.ok && rec.recovered) {
                        const cleared = segmentRunner.clearRecord(entityId);
                        if (!cleared.ok) return reportImmersiveResolutionFailure(startRes.record, cleared);
                        resetPregenFailureGuard(linkId);
                        return { ok: false, reason: 'persist-unknown-recovered', recovered: true, message: '零层只读回读恢复成功，事件预生成已重置。' };
                    }
                    pregenFailureGuard.set(flightKey, {
                        paused: true,
                        retryCount: 3,
                        turnId: currentTurnId,
                        lastError: '零层保存结果未知，已暂停后台事件预生成，请稍后手动恢复。',
                        updatedAt: Date.now(),
                    });
                    const tip = '零层保存结果未知，已暂停后台事件预生成，请稍后在数据库面板核对状态。';
                    try { campPanel?.showToast?.(tip, 'bad'); } catch { /* ignore */ }
                    try { globalObject?.toastr?.warning?.(tip, '事件预生成已暂停'); } catch { /* ignore */ }
                    return { ok: false, reason: 'persist-unknown', recovered: false, paused: true, message: tip };
                }
                const prevFail = pregenFailureGuard.get(flightKey) || { retryCount: 0 };
                pregenFailureGuard.set(flightKey, {
                    paused: false,
                    retryCount: (Number(prevFail.retryCount) || 0) + 1,
                    turnId: currentTurnId,
                    lastError: String(errObj?.message || startRes?.reason || 'pregen-failed'),
                    updatedAt: Date.now(),
                });
                return {
                    ok: false,
                    reason: String(errObj?.code || startRes?.reason || 'pregen-failed'),
                    message: String(errObj?.message || startRes?.message || '事件预生成失败'),
                    record: startRes?.record || null,
                };
            }

            const curSnapAfter = logicalSource.getCached();
            if (curSnapAfter && curSnapAfter.ok === true && `${curSnapAfter.sessionId}|${curSnapAfter.branchId}` !== originScope) {
                const cleared = segmentRunner.clearRecord(entityId);
                if (!cleared.ok) return reportImmersiveResolutionFailure(startRes.record, cleared);
                return { ok: false, reason: 'scope-changed' };
            }

            resetPregenFailureGuard(linkId);
            console.info('[IGS Survival] event opening pre-generated & staged:', entityId, targetEv?.title || startRes.record?.title);
            try { await campPanel?.refresh?.(); } catch { /* ignore */ }
            return { ok: true, staged: true, record: startRes.record, event: startRes.record };
        })();

        pregenPromises.set(flightKey, run);
        run.finally(() => {
            if (pregenPromises.get(flightKey) === run) {
                pregenPromises.delete(flightKey);
            }
        });
        return run;
    }

    function formatPresetEffectsChips(effects = {}, cost = {}) {
        const RES_CN = { wood: '木材', food: '口粮', water: '净水', scrap: '废铁', medicine: '药品', meds: '药品', power: '电力' };
        const CRAFT_CN = { frag_grenade: '废土破片雷', caltrops: '铁蒺藜阵', stim_shot: '肾上腺素针', smoke_bomb: '烟雾遮蔽弹' };
        const chips = [];
        for (const [k, raw] of Object.entries(cost || {})) {
            const amt = Math.round(Number(raw) || 0);
            if (amt > 0) chips.push({ label: `${RES_CN[k] || k} -${amt}`, tone: 'bad' });
        }
        for (const [k, raw] of Object.entries(effects?.resources || {})) {
            const delta = Math.round(Number(raw) || 0);
            if (delta !== 0) chips.push({ label: `${RES_CN[k] || k} ${delta > 0 ? `+${delta}` : delta}`, tone: delta > 0 ? 'good' : 'bad' });
        }
        const mDelta = Math.round(Number(effects?.morale) || 0);
        if (mDelta !== 0) chips.push({ label: `士气 ${mDelta > 0 ? `+${mDelta}` : mDelta}`, tone: mDelta > 0 ? 'good' : 'bad' });
        const fDelta = Math.round(Number(effects?.favorDelta) || 0);
        if (fDelta !== 0) chips.push({ label: `同伴好感 ${fDelta > 0 ? `+${fDelta}` : fDelta}`, tone: fDelta > 0 ? 'good' : 'bad' });
        const allF = Math.round(Number(effects?.allMemberFavorDelta) || 0);
        if (allF !== 0) chips.push({ label: `全员好感 ${allF > 0 ? `+${allF}` : allF}`, tone: allF > 0 ? 'good' : 'bad' });
        const rw = Math.round(Number(effects?.raidWeaken) || 0);
        if (rw > 0) chips.push({ label: `下次袭击威胁 -${rw}`, tone: 'good' });
        if (effects?.craftItem) chips.push({ label: `战术包 +${CRAFT_CN[effects.craftItem] || effects.craftItem}`, tone: 'good' });
        return chips;
    }

    function buildOutcomeChipsFromImpact(impactText, fallbackEffects = null, fallbackCost = null) {
        const parts = String(impactText || '')
            .split(/[、·，,]/)
            .map((s) => s.trim())
            .filter(Boolean);
        if (parts.length) {
            return parts.map((text) => ({
                label: text,
                tone: /威胁\s*[-－]/.test(text)
                    ? 'good'
                    : (/-[0-9]|受损|失|伤|降|无功/.test(text)
                        ? 'bad'
                        : (/\+[0-9]|回暖|稳|获|增|线索/.test(text) ? 'good' : 'accent')),
            }));
        }
        return formatPresetEffectsChips(fallbackEffects, fallbackCost);
    }

    function buildOutcomeChipsFromSettlementLines(lines = []) {
        const chips = [];
        const detailLines = [];
        for (const ln of Array.isArray(lines) ? lines : []) {
            const text = String(ln?.text || '').trim();
            if (!text) continue;
            if (ln.kind === 'clue') {
                detailLines.push(text);
                chips.push({ label: '威胁情报 +1', tone: 'good' });
            } else if (ln.kind === 'incident') {
                detailLines.push(text);
                chips.push({ label: text, tone: 'bad' });
            } else {
                const isNeg = /-[0-9]|下降|微降|大降|骤降|减少|受损/.test(text);
                const isPos = /\+[0-9]|上升|微涨|大涨|飙升|回升|增加/.test(text);
                chips.push({ label: text, tone: isNeg ? 'bad' : (isPos ? 'good' : 'accent') });
            }
        }
        return { chips, detailLines };
    }

    function presentEventOutcomeModal(rawPayload) {
        if (!rawPayload || typeof rawPayload !== 'object') return;
        const art = getOutcomeIllustrationSpec({
            kind: rawPayload.kind || 'event',
            title: `${rawPayload.title || ''} ${rawPayload.outcomeText || ''}`,
        });
        const modal = {
            ...rawPayload,
            imageUrl: rawPayload.imageUrl || art.url,
            imagePosition: rawPayload.imagePosition || art.focalPos,
        };
        const campOpenNow = Boolean(campPanel?.getState?.()?.open);
        if (campOpenNow && typeof campPanel?.showEventOutcomeModal === 'function') {
            survivalIgsHud?.dismissOutcomeModal?.();
            campPanel.showEventOutcomeModal(modal);
            return;
        }
        if (typeof survivalIgsHud?.showOutcomeModal === 'function') {
            survivalIgsHud.showOutcomeModal({
                ...modal,
                onClose: () => {},
                onOpenStory: async () => {
                    if (Number.isInteger(modal.storyOutcomeOrdinal) && modal.storyOutcomeOrdinal >= 1) {
                        await publicApi?.openViewerFromMessage?.(modal.storyOutcomeOrdinal, 'web', { skipTitle: true });
                    }
                },
            });
        }
    }

    function resolveSegmentTargetId(explicitId = null) {
        const direct = explicitId ? String(explicitId).trim() : '';
        if (direct) return direct;
        const lock = segmentRunner.getProtagonistLockInfo();
        if (lock) return lock.id;
        const firstActive = segmentRunner.listActive()[0];
        return firstActive ? firstActive.id : '';
    }

    function enrichSegmentChoicesWithLiveEvent(choices, linkedEv) {
        const liveLinkedChoices = Array.isArray(linkedEv?.choices) ? linkedEv.choices : [];
        return (Array.isArray(choices) ? choices : []).map((ch) => {
            if (ch?.type === 'combat' || ch?.type === 'advance') return ch;
            const matched = (ch?.linkedChoiceId && liveLinkedChoices.find((lc) => lc && lc.id === ch.linkedChoiceId))
                || liveLinkedChoices.find((lc) => lc && lc.label && ch?.label && lc.label === ch.label)
                || null;
            if (!matched) return { ...ch, type: 'settle' };
            return {
                ...ch,
                type: 'settle',
                linkedChoiceId: matched.id,
                cost: ch.cost || (matched.cost ? { ...matched.cost } : null),
                effects: ch.effects || (matched.effects ? structuredClone(matched.effects) : null),
                check: ch.check || (matched.check ? structuredClone(matched.check) : null),
                presetOutcome: ch.presetOutcome || matched.outcomeText || '',
            };
        });
    }

    async function handleImmersiveSegmentAction(eventId, action) {
        if (!action) return { ok: false, reason: 'missing-event-action' };
        const targetId = resolveSegmentTargetId(eventId);
        const originScope = resolveSyncScopeKey();
        const rec = targetId ? segmentRunner.getState(targetId) : null;
        if (!rec) return { ok: false, reason: 'record-not-found' };
        if (action.type === 'recruit') {
            if (action.segmentIndex !== rec.segmentIndex || !rec.choices.some(c => c.type === 'recruit' && c.id === action.choiceId)) {
                return { ok: false, reason: 'event-segment-changed' };
            }
            // 招募不消耗剧情选项；按最新营地重建停靠栏，允许继续邀请另一位或收尾。
            const result = await segmentRunner.chooseOption(rec.id, action.choiceId);
            const liveView = await publicApi.replayCampWithDrafts();
            const current = segmentRunner.getState(rec.id);
            if (originScope !== resolveSyncScopeKey() || current?.segmentIndex !== rec.segmentIndex
                || current.phase !== SEGMENT_PHASES.VIEWING) return { ok: false, reason: 'scope-changed' };
            survivalIgsHud?.setEventStageOverlay?.(buildEventStageOverlayForRecord(current, { liveView }));
            return result;
        }

        const view = publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? await publicApi.replayCampWithDrafts()
            : null;
        if (originScope !== resolveSyncScopeKey()) return { ok: false, reason: 'scope-changed' };
        const preview = view?.ok ? view.preview : null;
        const linkedEventId = rec.meta?.linkedEventId || rec.id;
        const linkedEv = (linkedEventId && preview?.events?.byId?.[linkedEventId]) || null;

        const isCustom = action.kind === 'custom';
        const matchedChoice = rec.meta?.spire && !rec.choices.length && action.choiceId === 'leave'
            ? { id: 'leave', type: 'settle', label: '离开', presetOutcome: extractVisibleStoryExcerpt(rec.segments.at(-1)?.body || '') }
            : !isCustom
            ? (rec.choices.find((c) => c && c.id === action.choiceId)
                || (Number.isInteger(action.choiceIdx) ? rec.choices[action.choiceIdx] : null)
                || null)
            : null;
        const effectiveType = isCustom ? 'custom' : matchedChoice?.type || action.type || 'settle';
        const spire = rec.meta?.spire;
        if (spire && (preview?.expeditions?.byId?.[spire.expId]?.pendingStory?.nodeId !== spire.nodeId
            || ![SEGMENT_PHASES.VIEWING, SEGMENT_PHASES.FORCE_RESOLVE_PENDING].includes(rec.phase))) {
            return { ok: false, reason: 'spire-story-not-viewing' };
        }

        if (effectiveType === 'combat') {
            if (action.segmentIndex != null && action.segmentIndex !== rec.segmentIndex) {
                return { ok: false, reason: 'event-segment-changed' };
            }
            const exp = rec.kind === 'expedition' ? preview?.expeditions?.byId?.[spire?.expId || rec.id] : null;
            const start = matchedChoice?.encounter;
            const turnId = rec.segments.at(-1)?.turnId || rec.id;
            const combatId = `${exp ? 'story' : 'event'}_${turnId}_${rec.segmentIndex}`;
            const encounter = start ? buildStoryCombatEncounter(start, combatId, exp)
                : action.choiceId === 'planned_combat' && exp?.pendingEncounter;
            if (!encounter) return { ok: false, reason: 'missing-event-encounter' };
            return openLocalCombatForEncounter({ ...encounter, expId: exp?.expId,
                eventSegment: { eventId: rec.id, segmentIndex: rec.segmentIndex, scopeKey: originScope } });
        }

        // ============================================================
        // 分支 A：settle:: 本地即时结算 → 标记运行器 resolved → 回据点弹结果
        // ============================================================
        if (rec.kind === 'expedition' && effectiveType === 'settle') {
            const parsedExpEffects = parsePresetEffectsSpec(
                matchedChoice?.presetEffectsSpec || '',
                { allowFreeTextInfer: false, campResources: preview?.camp?.resources || null },
            );
            const bonusLoot = {};
            for (const [k, v] of Object.entries(parsedExpEffects?.effects?.resources || {})) {
                if (Number(v) > 0) bonusLoot[k] = Number(v);
            }
            if (spire) {
                if (!matchedChoice) return { ok: false, reason: 'choice-not-found' };
                const spec = matchedChoice.presetEffectsSpec || '';
                const items = Array.from(spec.matchAll(/(?:物品|item)[:：]([^，,；;]+)/gi), m => m[1].trim().slice(0, 80)).filter(Boolean);
                const fight = /(?:战斗|combat)[:：]([^，,；;:：]+)(?:[:：]([^，,；;]+))?/i.exec(spec);
                const combat = fight ? { enemyName: fight[1].trim(), enemyTier: /首领|boss/i.test(fight[2]) ? 'boss' : /精英|elite/i.test(fight[2]) ? 'elite' : 'normal' } : undefined;
                const settlement = await persistImmersiveEventResolution(rec, {
                    summary: matchedChoice.presetOutcome || matchedChoice.desc || matchedChoice.label,
                    label: matchedChoice.label, loot: bonusLoot, items, combat,
                });
                if (!settlement.ok) return reportImmersiveResolutionFailure(rec, settlement);
                const result = await segmentRunner.chooseOption(rec.id, matchedChoice);
                if (!result.ok) return reportImmersiveResolutionFailure(rec, result);
                return presentExpeditionOutcome(rec, settlement, 'settle');
            }
            const choiceSignal = `${matchedChoice?.label || ''} ${matchedChoice?.desc || ''}`;
            const hasPositiveMorale = Number(parsedExpEffects?.effects?.morale) > 0;
            const looksPositiveReturn = /(?:满载|见好就收|安全撤离|安全返|顺利返|平安返|带回)/.test(choiceSignal);
            const isEmergencyRetreat = Object.keys(bonusLoot).length === 0
                && !hasPositiveMorale
                && !looksPositiveReturn
                && /(?:撤退|放弃|逃离|仓皇|强行突围|狼狈撤|紧急撤)/.test(choiceSignal);
            const settleOutcome = isEmergencyRetreat ? 'retreated' : 'returned';
            const settlement = await persistImmersiveEventResolution(rec, {
                summary: matchedChoice?.presetOutcome || (isEmergencyRetreat ? '小队紧急撤回营地。' : '小队完成外围搜寻并安全返营。'),
                label: matchedChoice?.label || (isEmergencyRetreat ? '紧急撤回' : '收队返营'),
                source: 'immersive-expedition-settle',
                outcome: settleOutcome,
                loot: Object.keys(bonusLoot).length ? bonusLoot : null,
            });
            if (!settlement.ok) return reportImmersiveResolutionFailure(rec, settlement);
            const result = await segmentRunner.chooseOption(rec.id, { ...matchedChoice, type: 'settle' });
            if (!result.ok) return reportImmersiveResolutionFailure(rec, result);
            return presentExpeditionOutcome(rec, settlement, 'settle');
        }
        if (effectiveType === 'settle') {
            const preset = resolvePresetChoicePayload({
                narrativeOnly: Boolean(rec.segments.at(-1)?.checkId),
                event: {
                    eventId: rec.id,
                    segmentIndex: rec.segmentIndex,
                    title: rec.title,
                    badgeLabel: rec.badgeLabel,
                    day: rec.meta?.day || preview?.clock?.day || 1,
                    npcName: rec.meta?.npcName || linkedEv?.npcName || '',
                },
                action: { ...(matchedChoice || {}), ...action },
                linkedEvent: linkedEv,
                campResources: preview?.camp?.resources || null,
            });
            const scope = view?.scope || await resolveCurrentDraftScope();
            let resolvedEv = null;
            let matchedChr = null;

            if (linkedEv && linkedEv.status === 'active' && scope && draftsStore && typeof draftsStore.enqueueOp === 'function') {
                const opPayload = {
                    v: 1,
                    op: 'event-resolve',
                    remember: true,
                    eventId: linkedEv.id,
                    choiceId: preset.choiceId,
                    ...(matchedChoice?.presetEffectsSpec ? { presetEffectsSpec: matchedChoice.presetEffectsSpec } : {}),
                    ...(preset.presetChoice ? { presetChoice: preset.presetChoice } : {}),
                    ...(preset.outcomeTextOverride ? { outcomeTextOverride: preset.outcomeTextOverride } : {}),
                };
                const prevRejCount = Array.isArray(view?.pendingRejected) ? view.pendingRejected.length : 0;
                const enq = await draftsStore.enqueueOp(scope, opPayload, { source: 'immersive-event-settle' });
                if (!enq || enq.ok === false) {
                    try { globalObject?.toastr?.warning?.(enq?.message || enq?.reason || '该选项暂不可执行', '无法执行'); } catch { /* ignore */ }
                    return enq || { ok: false, reason: 'preset-enqueue-failed' };
                }
                const afterView = await publicApi.replayCampWithDrafts({ force: true }).catch(() => null);
                const nextRej = Array.isArray(afterView?.pendingRejected) ? afterView.pendingRejected : [];
                if (nextRej.length > prevRejCount) {
                    const added = nextRej.slice(prevRejCount);
                    const rej = [...added].reverse().find((r) => r && r.op?.op === 'event-resolve') || added[added.length - 1];
                    if (rej) {
                        if (enq.id) await draftsStore.removeOp(scope, enq.id).catch(() => {});
                        try { globalObject?.toastr?.warning?.(rej.message || rej.reason || '物资不足或条件未满足', '无法执行'); } catch { /* ignore */ }
                        return { ok: false, reason: rej.reason || 'preset-rejected', message: rej.message };
                    }
                }
                resolvedEv = afterView?.preview?.events?.byId?.[linkedEv.id] || null;
                const chrs = Array.isArray(afterView?.preview?.chronicles) ? afterView.preview.chronicles : [];
                matchedChr = chrs.find((c) => c && (c.id === `chr_ev_res_${linkedEv.id}_${preset.choiceId}` || c.id === `chr_ev_${linkedEv.id}`))
                    || [...chrs].reverse().find((c) => c && rec.title && String(c.title || '').includes(rec.title))
                    || null;
            } else if (scope && draftsStore && typeof draftsStore.enqueueOp === 'function') {
                const day = Number(preview?.clock?.day) || rec.meta?.day || 1;
                const chipsText = formatPresetEffectsChips(preset.effects, preset.cost).map((c) => c.label).join('、') || '稳妥处置';
                await draftsStore.enqueueOp(scope, {
                    v: 1,
                    op: 'chronicle-add',
                    chronicleId: `chr_im_settle_${rec.id}_${Date.now().toString(36).slice(-4)}`,
                    kind: 'event',
                    title: `第${day}天·处置「${String(rec.badgeLabel || rec.title || '营地事件').slice(0, 24)}」`,
                    overview: `面对「${rec.title}」，营长选择「${preset.label}」。`,
                    details: preset.outcomeText,
                    impact: chipsText,
                    summary: `【第${day}天｜事件结算】${rec.title} → 「${preset.label}」：${preset.outcomeText}`.slice(0, 460),
                    participants: rec.meta?.npcName ? [rec.meta.npcName] : [],
                    location: preview?.camp?.name || '据点',
                    outcome: 'resolved',
                    tags: ['营地事件'],
                }, { source: 'immersive-event-settle' }).catch(() => {});
            }

            await segmentRunner.chooseOption(rec.id, {
                ...(matchedChoice || {}),
                id: matchedChoice?.id || action.choiceId || preset.choiceId,
                type: 'settle',
                label: preset.label,
                desc: preset.desc,
                presetOutcome: preset.outcomeText,
                effects: preset.effects,
                cost: preset.cost,
            });
            survivalIgsHud?.setEventStageOverlay?.(null);

            const chk = resolvedEv?.checkOutcome || null;
            const chips = buildOutcomeChipsFromImpact(eventDisplayText(matchedChr?.impact), preset.effects, preset.cost);
            const detailLines = [];
            if (chk?.clueUnlocked && chk.clueText) {
                detailLines.push(`查获威胁线索：${chk.clueText}`);
            }
            const outcomeText = eventDisplayText(resolvedEv?.outcomeText || preset.outcomeText);
            const art = getOutcomeIllustrationSpec({
                kind: linkedEv?.kind || rec.meta?.kind || 'event',
                title: `${rec.title || ''} ${linkedEv?.summary || ''} ${outcomeText}`,
            });
            const badgeLabel = preset.intelAdvantage ? '先手破局' : '处置落定';
            const badgeTone = chips.some((c) => c.tone === 'bad') && !chips.some((c) => c.tone === 'good') ? 'accent' : 'good';
            const outcomeModal = {
                eventId: resolvedEv?.id,
                kind: linkedEv?.kind || rec.meta?.kind || 'event',
                title: rec.title || linkedEv?.title || '营地事件',
                badgeLabel,
                badgeTone,
                subtitle: `决断 · ${preset.label}`,
                imageUrl: art.url,
                imagePosition: art.focalPos,
                outcomeText,
                detailLines,
                chips: chips.length ? chips : [{ label: '事态已落定', tone: 'good' }],
            };

            const openCampRes = await campPanel?.open?.({ primaryMode: true, outcomeModal }).catch(() => ({ ok: false }));
            try { app?.igsUi?.closeReader?.(); } catch { /* ignore */ }
            if (openCampRes && openCampRes.ok !== false && campPanel?.getState?.()?.open) {
                campPanel.showEventOutcomeModal?.(outcomeModal);
            } else {
                presentEventOutcomeModal(outcomeModal);
            }
            try { void survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
            return { ok: true, mode: 'settle', outcomeModal, event: resolvedEv || rec };
        }

        // 分支 B：留在当前段等下一幕；主动关闭阅读器不取消生成。

        const nextSegIdx = rec.segmentIndex + 1;
        const nextIsFinal = nextSegIdx >= rec.maxSegments;
        const segPayload = rec.kind === 'expedition'
            ? { playerText: isCustom ? action.text : (matchedChoice?.actionText || matchedChoice?.label || action.label), turnPrompts: [] }
            : buildImmersiveEventSegmentTurnPayload({
            event: rec,
            action: isCustom
                ? { kind: 'custom', text: String(action.text || action.label || '').trim(), reportId: action.reportId }
                : { kind: 'choice', ...(matchedChoice || {}), ...action },
            state: preview,
            linkedEvent: linkedEv,
            segmentIndex: nextSegIdx,
            maxSegments: rec.maxSegments,
            isFinalSegment: nextIsFinal,
        });

        const opts = { ...segPayload, input: segPayload.playerText, reportId: action.reportId };
        const flight = isCustom
            ? segmentRunner.submitCustomAction(rec.id, String(action.text || action.label || '').trim(), opts)
            : segmentRunner.chooseOption(rec.id, matchedChoice || { ...action, type: 'advance' }, opts);
        return followSegment(rec.id, flight);
    }

    let readerEvent = null;

    function isEventSegmentFloor(messageId, turnId) {
        const ordinal = Number(messageId);
        return readerEvent?.ordinal === ordinal || segmentRunner.isSegmentFloor?.(ordinal, turnId);
    }

    async function followSegment(id, flight) {
        const scopeKey = resolveSyncScopeKey();
        const reading = () => readerEvent?.id === id && readerEvent.scopeKey === scopeKey;
        if (reading()) {
            app.igsUi.setSegmentWaiting?.(true);
            survivalIgsHud.setEventStageOverlay({ mode: 'waiting', eventId: id, targetOrdinal: readerEvent.ordinal });
        }
        const result = await flight;
        if (state.destroyed || scopeKey !== resolveSyncScopeKey() || result?.duplicate) return result;
        if (!reading()) {
            await campPanel?.refresh?.();
            return result;
        }
        if (result?.ok) return openImmersiveCampEvent('next', id);
        app.igsUi.setSegmentWaiting?.(false);
        if (result?.phase === SEGMENT_PHASES.FAILED) showSegmentFailure(id, result, () => retryImmersiveCampEvent(id));
        else survivalIgsHud.setEventStageOverlay(resolveActiveEventStageOverlayFromRunner());
        return result;
    }

    function showSegmentFailure(id, result, onRetry) {
        survivalIgsHud.setEventStageOverlay({ mode: 'failed', eventId: id, title: segmentRunner.getState(id)?.title,
            targetOrdinal: readerEvent.ordinal, error: result?.error || result?.message || result?.reason, onRetry,
            onForceResolve: () => forceResolveImmersiveCampEvent(id), onAbandon: () => abandonImmersiveCampEvent(id) });
    }

    // 营地结算持久化并经重放接受后，才允许运行器提交终态。
    async function persistImmersiveEventResolution(rec, { summary, label, source, outcome = 'returned', loot = null, items = [], combat }) {
        try {
            const view = await publicApi.replayCampWithDrafts({ force: true });
            if (!view?.ok) return { ok: false, reason: 'resolution-replay-failed' };
            if (rec.meta?.spire) {
                const { expId, nodeId } = rec.meta.spire;
                const run = view.preview.expeditions.byId[expId];
                if (run?.pendingStory?.nodeId !== nodeId) return { ok: false, reason: 'spire-story-mismatch' };
                const after = await enqueueSpire('spire-story-settle', {
                    expId, nodeId, outcomeText: summary, resources: loot || {}, items, ...(combat ? { combat } : {}),
                }, view);
                if (!after.ok) return after;
                const expedition = after.preview.expeditions.byId[expId];
                if (expedition?.pendingStory) return { ok: false, reason: 'resolution-replay-rejected' };
                return { ...after, expedition, summary, label, loot, items };
            }
            if (rec.kind === 'expedition') {
                const exp = view.preview.expeditions.byId[rec.id];
                if (!exp) return { ok: false, reason: 'resolution-expedition-not-found' };
                if (['returned', 'retreated', 'failed'].includes(exp.status)) return { ok: true, expedition: exp, preview: view.preview, config: view.config };
                const loaded = await draftsStore.load(view.scope);
                if (!loaded.ok) return { ok: false, reason: 'resolution-draft-read-failed' };
                if (!loaded.draft.items.some((item) => item.op.op === 'expedition-return' && item.op.expId === rec.id)) {
                    const returnOp = {
                        v: 1,
                        op: 'expedition-return',
                        expId: rec.id,
                        outcome,
                        summary,
                        ...(loot && typeof loot === 'object' && Object.keys(loot).length ? { loot } : {}),
                    };
                    const enqueued = await draftsStore.enqueueOp(view.scope, returnOp, { source });
                    if (!enqueued.ok) return enqueued;
                }
                const after = await publicApi.replayCampWithDrafts({ force: true });
                if (!after.ok) return { ok: false, reason: 'resolution-replay-failed' };
                const returned = after.preview.expeditions.byId[rec.id];
                if (!['returned', 'retreated', 'failed'].includes(returned.status)) return { ok: false, reason: 'resolution-replay-rejected' };
                return { ok: true, expedition: returned, preview: after.preview, config: after.config };
            }
            const id = rec.meta?.linkedEventId || rec.id;
            const event = view.preview?.events?.byId?.[id];
            if (!event) return { ok: false, reason: 'resolution-event-not-found' };
            if (event.status === 'resolved' || event.status === 'ignored' || event.status === 'expired' || event.status === 'auto-resolved') {
                return { ok: true, event, alreadySettled: true };
            }
            if (event.status !== 'active' && event.status !== 'triggered') return { ok: false, reason: 'resolution-event-not-active' };
            const scope = view.scope || await resolveCurrentDraftScope();
            if (!scope || typeof draftsStore?.enqueueOp !== 'function') return { ok: false, reason: 'resolution-store-unavailable' };
            const loaded = await draftsStore.load(scope);
            if (!loaded?.ok) return { ok: false, reason: 'resolution-draft-read-failed' };
            // 上次入队成功但重放中断时，只重放，不重复入队。
            const pending = (loaded.draft?.items || []).some((item) => item?.op?.op === 'event-resolve' && item.op.eventId === id);
            if (!pending) {
                const choiceId = `immersive_res_${rec.id}`;
                const enqueued = await draftsStore.enqueueOp(scope, {
                    v: 1, op: 'event-resolve', eventId: id, choiceId, remember: true,
                    presetChoice: { id: choiceId, label, desc: '', outcomeText: summary, cost: {}, effects: {} },
                }, { source });
                if (!enqueued?.ok) return { ok: false, reason: enqueued?.reason || 'resolution-enqueue-failed' };
            }
            const after = await publicApi.replayCampWithDrafts({ force: true });
            if (!after?.ok) return { ok: false, reason: 'resolution-replay-failed' };
            if (after.preview?.events?.byId?.[id]?.status !== 'resolved') return { ok: false, reason: 'resolution-replay-rejected' };
            return { ok: true, event };
        } catch (error) {
            return { ok: false, reason: 'resolution-persistence-failed', message: error?.message || String(error) };
        }
    }

    async function presentExpeditionOutcome(rec, settlement, mode) {
        const { expedition: exp, preview, config } = settlement;
        const resourceNames = new Map(config.resources.map((resource) => [resource.id, resource.name]));
        if (exp.spire) {
            survivalIgsHud.setEventStageOverlay(null);
            app?.igsUi?.closeReader?.();
            if (preview.gameOver?.gameOver) return openSpireMap(settlement);
            if (exp.status === 'active') await openSpireMap(settlement);
            else await campPanel.open({ primaryMode: true, tab: 'build' });
            if (exp.pendingEncounter) return openSpireEncounter(exp, exp.pendingEncounter);
            const chips = Object.entries(settlement.loot || {}).map(([id, n]) => ({ label: `${resourceNames.get(id) || id} +${n}`, tone: 'good' }));
            for (const item of settlement.items) chips.push({ label: `${item.name || item} +1`, tone: 'good' });
            const outcomeModal = {
                kind: 'expedition', title: rec.title, subtitle: settlement.label,
                badgeLabel: exp.status === 'active' ? exp.destName : '探险归来', badgeTone: 'good',
                outcomeText: settlement.summary, chips,
            };
            survivalIgsHud.showOutcomeModal(outcomeModal);
            return { ok: true, mode, outcomeModal };
        }
        const chips = Object.entries(exp.collectedLoot).map(([id, amount]) => ({ label: `${resourceNames.get(id) || id} +${amount}`, tone: 'good' }));
        const detailLines = exp.squad.map((id) => {
            const member = preview.survivors.byId[id];
            const wounds = (member.wounds || []).map((wound) => wound.label || wound).join('、');
            return `${member.name}：${member.status === 'member' ? (wounds || '已返营') : member.status} · 体能 ${member.stamina} · 精力 ${member.energy}`;
        });
        const outcomeModal = {
            kind: 'expedition', title: `${exp.destName} · 探险结果`, subtitle: `目的地：${exp.destName} · 共 ${rec.segmentIndex} 段`,
            badgeLabel: exp.status === 'retreated' ? '撤离返营' : '探险归来', badgeTone: exp.status === 'retreated' ? 'accent' : 'good',
            outcomeText: exp.summary, detailLines, chips,
            storyOutcomeOrdinal: rec.segments.at(-1)?.ordinal,
        };
        survivalIgsHud.setEventStageOverlay(null);
        void Promise.resolve(campPanel?.open?.({ primaryMode: true, outcomeModal })).then((openRes) => {
            try { app?.igsUi?.closeReader?.(); } catch { /* ignore */ }
            if (openRes && openRes.ok !== false && campPanel?.getState?.()?.open) {
                campPanel.showEventOutcomeModal?.(outcomeModal);
            } else {
                presentEventOutcomeModal(outcomeModal);
            }
        }).catch(() => {
            presentEventOutcomeModal(outcomeModal);
        });
        void campPanel.refresh();
        void expeditionPanel.refresh();
        void survivalIgsHud.refresh();
        return { ok: true, mode, outcomeModal };
    }

    function reportImmersiveResolutionFailure(rec, result) {
        const message = `结案保存失败（${result?.reason || 'storage-write-error'}）：${result?.message || result?.error?.message || '请重试结案或放弃，事件记录与主角锁已保留'}`;
        try { globalObject?.toastr?.error?.(message, '结案失败'); } catch { /* ignore */ }
        const seg = rec.segments?.[rec.segments.length - 1];
        if (seg?.committed) survivalIgsHud?.setEventStageOverlay?.({
            mode: rec.isConclusionSegment ? 'conclusion' : 'force-resolve-pending',
            eventId: rec.id, title: rec.title || '营地事件',
            segmentIndex: rec.segmentIndex, maxSegments: rec.maxSegments,
            targetOrdinal: seg.ordinal, diagnostic: rec.forceResolveDiagnostic,
            choices: (rec.choices || []).filter((c) => c.type !== 'advance'), disableCustomInput: true,
            settlementLines: extractOutcomeSettlementLines(seg.body || ''),
            onConfirmOutcome: () => confirmImmersiveCampEventConclusion(rec.id),
            onForceResolve: () => forceResolveImmersiveCampEvent(rec.id),
            onAbandon: () => abandonImmersiveCampEvent(rec.id),
        });
        return { ...result, ok: false, message };
    }

    async function confirmImmersiveCampEventConclusion(eventId) {
        const targetId = resolveSegmentTargetId(eventId);
        const rec = targetId ? segmentRunner.getState(targetId) : null;
        if (!rec) return { ok: false, reason: 'record-not-found' };

        const lastSeg = Array.isArray(rec.segments) && rec.segments.length
            ? rec.segments[rec.segments.length - 1]
            : null;
        const bodyText = String(lastSeg?.body || '');
        const pendingRes = rec.pendingResolution || null;
        if (rec.phase !== SEGMENT_PHASES.VIEWING || !rec.isConclusionSegment || !pendingRes) return { ok: false, reason: 'no-pending-conclusion' };
        const narrative = pendingRes.summary || extractOutcomeNarrativeExcerpt(bodyText, 340);
        const settlement = await persistImmersiveEventResolution(rec, { summary: narrative, label: '剧情结案', source: 'immersive-event-conclusion' });
        if (!settlement.ok) return reportImmersiveResolutionFailure(rec, settlement);
        const linkedEv = settlement.event;
        const confRes = segmentRunner.confirmResolution(rec.id);
        if (!confRes?.ok) return reportImmersiveResolutionFailure(rec, confRes);
        if (rec.kind === 'expedition') return presentExpeditionOutcome(rec, settlement, 'conclusion');

        const settleLines = bodyText.trim() ? extractOutcomeSettlementLines(bodyText) : (rec.meta?.legacySettlementLines || []);
        const { chips, detailLines } = buildOutcomeChipsFromSettlementLines(settleLines);
        const hasBadOnly = chips.some((c) => c.tone === 'bad') && !chips.some((c) => c.tone === 'good');
        const art = getOutcomeIllustrationSpec({
            kind: linkedEv?.kind || rec.meta?.kind || 'event',
            title: `${rec.title || ''} ${narrative}`,
        });
        const outcomeModal = {
            eventId: linkedEv?.id,
            kind: linkedEv?.kind || rec.meta?.kind || 'event',
            title: rec.title || linkedEv?.title || '营地事件',
            badgeLabel: '处置落定',
            badgeTone: hasBadOnly ? 'accent' : 'good',
            subtitle: `事件结案 · 共 ${rec.segmentIndex} 段`,
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: narrative,
            detailLines,
            chips: chips.length ? chips : [{ label: '事态已落定', tone: 'good' }],
            ...(Number.isInteger(lastSeg?.ordinal) ? { storyOutcomeOrdinal: lastSeg.ordinal } : {}),
        };

        survivalIgsHud?.setEventStageOverlay?.(null);
        const openCampRes = await campPanel?.open?.({ primaryMode: true, outcomeModal }).catch(() => ({ ok: false }));
        try { app?.igsUi?.closeReader?.(); } catch { /* ignore */ }
        if (openCampRes && openCampRes.ok !== false && campPanel?.getState?.()?.open) {
            campPanel.showEventOutcomeModal?.(outcomeModal);
        } else {
            presentEventOutcomeModal(outcomeModal);
        }
        try { void survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
        return { ok: true, mode: 'conclusion', outcomeModal, resolution: confRes.resolution };
    }

    async function retryImmersiveCampEvent(eventId = null) {
        const targetId = resolveSegmentTargetId(eventId);
        if (!targetId) return { ok: false, reason: 'record-not-found', message: '未找到可重试的事件记录' };
        if (readerEvent?.id === targetId) return followSegment(targetId, segmentRunner.retry(targetId));
        const res = await segmentRunner.retry(targetId);
        if (res?.abandoned || res?.discarded || res?.reason === 'record-cleared') {
            return res;
        }
        try { await campPanel?.refresh?.(); } catch { /* ignore */ }
        if (res && res.ok) {
            try { globalObject?.toastr?.success?.('重试成功', '事件重试'); } catch { /* ignore */ }
        } else {
            const errMsg = res?.error?.message || res?.message || res?.reason || '重试失败';
            try { globalObject?.toastr?.error?.(errMsg, '事件重试失败'); } catch { /* ignore */ }
        }
        return res;
    }

    const forceResolveEventPromises = new Map();

    async function forceResolveImmersiveCampEvent(eventId = null, customSummary = '') {
        const targetId = resolveSegmentTargetId(eventId);
        const key = `${resolveSyncScopeKey()}::${targetId}`;
        if (forceResolveEventPromises.has(key)) return { ...await forceResolveEventPromises.get(key), duplicate: true };
        const run = commitForceResolveImmersiveCampEvent(targetId, customSummary);
        forceResolveEventPromises.set(key, run);
        try { return await run; }
        finally { if (forceResolveEventPromises.get(key) === run) forceResolveEventPromises.delete(key); }
    }

    async function commitForceResolveImmersiveCampEvent(targetId, customSummary) {
        const recBefore = targetId ? segmentRunner.getState(targetId) : null;
        if (!recBefore) return { ok: false, reason: 'record-not-found', message: '未找到待结案的事件记录' };

        const summary = String(customSummary || '').trim()
            || (recBefore.phase === SEGMENT_PHASES.FAILED
                ? `面对「${recBefore.title || '营地事件'}」的突发波折，营长当机立断下令收场，现场很快恢复秩序。`
                : `「${recBefore.title || '营地事件'}」历经多轮交锋后由营长果断拍板收束，事态暂告一段落。`);
        const reason = recBefore.phase === SEGMENT_PHASES.FAILED
            ? 'user-force-resolve-after-failure'
            : 'user-force-resolve-segment-cap';
        if (![SEGMENT_PHASES.FAILED, SEGMENT_PHASES.FORCE_RESOLVE_PENDING].includes(recBefore.phase)) {
            if (recBefore.phase === SEGMENT_PHASES.RESOLVED) return { ok: true, alreadyResolved: true };
            return { ok: false, reason: 'invalid-phase-for-force-resolve' };
        }
        const settlement = await persistImmersiveEventResolution(recBefore, { summary, label: '强制结案', source: 'immersive-event-force-resolve' });
        if (!settlement.ok) return reportImmersiveResolutionFailure(recBefore, settlement);
        const linkedEv = settlement.event;
        const forceRes = segmentRunner.forceResolve(targetId, { outcome: 'force-resolved', summary, reason });
        if (!forceRes?.ok) return reportImmersiveResolutionFailure(recBefore, forceRes);
        if (recBefore.kind === 'expedition') return presentExpeditionOutcome(recBefore, settlement, 'force-resolved');

        const art = getOutcomeIllustrationSpec({
            kind: linkedEv?.kind || recBefore.meta?.kind || 'event',
            title: `${recBefore.title || ''} ${summary}`,
        });
        const outcomeModal = {
            kind: linkedEv?.kind || recBefore.meta?.kind || 'event',
            title: recBefore.title || linkedEv?.title || '营地事件',
            badgeLabel: '强制结案',
            badgeTone: 'accent',
            subtitle: '营长收束现场 · 主角已解锁',
            imageUrl: art.url,
            imagePosition: art.focalPos,
            outcomeText: summary,
            detailLines: [],
            chips: [{ label: '事态已收束', tone: 'accent' }],
        };

        survivalIgsHud?.setEventStageOverlay?.(null);
        const openCampRes = await campPanel?.open?.({ primaryMode: true, outcomeModal }).catch(() => ({ ok: false }));
        try { app?.igsUi?.closeReader?.(); } catch { /* ignore */ }
        if (openCampRes && openCampRes.ok !== false && campPanel?.getState?.()?.open) {
            campPanel.showEventOutcomeModal?.(outcomeModal);
        } else {
            presentEventOutcomeModal(outcomeModal);
        }
        try { void survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
        return { ok: true, mode: 'force-resolved', outcomeModal, resolution: forceRes.resolution };
    }

    const abandonEventPromises = new Map();

    async function abandonImmersiveCampEvent(eventId = null) {
        const targetId = resolveSegmentTargetId(eventId);
        if (!targetId) return { ok: false, reason: 'record-not-found', message: '未找到可放弃的事件记录' };
        if (abandonEventPromises.has(targetId)) {
            const shared = await abandonEventPromises.get(targetId);
            return { ...shared, duplicate: true };
        }

        const run = (async () => {
            const recBefore = segmentRunner.getState(targetId);
            if (recBefore?.kind === 'expedition') {
                const settlement = await persistImmersiveEventResolution(recBefore, recBefore.meta?.spire
                    ? { summary: '小队收拢队形，离开此地。', label: '离开' }
                    : { summary: '小队结束探险并返营整顿。', label: '返营', source: 'immersive-expedition-abandon', outcome: 'retreated' });
                if (!settlement.ok) return reportImmersiveResolutionFailure(recBefore, settlement);
                segmentRunner.abort(targetId, { discard: true });
                const cleared = segmentRunner.clearRecord(targetId);
                if (!cleared.ok) return reportImmersiveResolutionFailure(recBefore, cleared);
                return presentExpeditionOutcome(recBefore, settlement, 'abandoned');
            }
            const linkedEventId = recBefore?.meta?.linkedEventId || targetId;
            const prevPhase = recBefore?.phase || null;

            // 1. 处于 processing / generating 或任意在途状态时，先同步中止并作废在途生成，
            //    确保后续晚到结果既不写回也不重新锁住主角
            if (recBefore) {
                segmentRunner.abort(targetId, { discard: true });
            }

            // 2. 与「不管了」复用同一持久化结算路径（settleCampEventIgnore -> event-ignore -> applyEventIgnoreOp）
            const settleRes = await settleCampEventIgnore({
                eventId: linkedEventId,
                draftsStore,
                getScope: resolveCurrentDraftScope,
                replay: (opts) => (publicApi && typeof publicApi.replayCampWithDrafts === 'function'
                    ? publicApi.replayCampWithDrafts(opts)
                    : Promise.resolve(null)),
                source: 'immersive-event-abandon',
            });
            if (!settleRes.ok && settleRes.reason !== 'event-not-found') {
                return {
                    ok: false,
                    id: targetId,
                    linkedEventId,
                    reason: settleRes.reason || 'abandon-settle-failed',
                    message: settleRes.message || '放弃结算失败，请重试',
                };
            }

            // 3. 清理运行器记录并解锁主角；先打开营地再关闭阅读器，避免闪回酒馆楼层；并弹出未处理事件结果弹窗
            const clearRes = recBefore
                ? segmentRunner.clearRecord(targetId)
                : { ok: true, id: targetId, alreadyCleared: true };
            if (!clearRes.ok) return reportImmersiveResolutionFailure(recBefore, clearRes);
            survivalIgsHud?.setEventStageOverlay?.(null);
            let abandonOutcomeModal = null;
            if (settleRes.enqueued && (settleRes.status === 'ignored' || settleRes.status === 'auto-resolved')) {
                const evAfter = settleRes.event || settleRes.eventBefore || null;
                const evTitle = evAfter?.title || evAfter?.badgeLabel || recBefore?.title || '营地事件';
                const evKind = evAfter?.kind || settleRes.eventBefore?.kind || recBefore?.meta?.kind || 'event';
                if (settleRes.status === 'auto-resolved' && evAfter?.autoResolution) {
                    const ar = evAfter.autoResolution;
                    const rawEffects = Array.isArray(ar.effects) ? ar.effects : [];
                    const chips = rawEffects.map((label) => ({
                        label: String(label || ''),
                        tone: /-[0-9]|伤|损|降|失|耗/.test(String(label || '')) ? 'bad' : (/\+[0-9]|稳|增|获|回升/.test(String(label || '')) ? 'good' : 'accent'),
                    })).filter((c) => c.label);
                    if (!chips.length) chips.push({ label: ar.outcomeLabel || '同伴自主处置', tone: ar.tier === 'mishap' ? 'bad' : 'good' });
                    const traitStr = Array.isArray(ar.actorTraits) && ar.actorTraits.length ? `（${ar.actorTraits.join('·')}）` : '';
                    const outcomeText = String(ar.narrative || ar.summary || '').trim()
                        || `${ar.actorName || '同伴'}${traitStr}主动接手处理了「${evTitle}」：${ar.outcomeLabel || '已收尾'}。`;
                    const art = getOutcomeIllustrationSpec({ kind: evKind === 'urgent' ? 'event' : 'visit', title: `${evTitle} ${outcomeText}` });
                    abandonOutcomeModal = {
                        kind: evKind,
                        eventId: linkedEventId,
                        title: evTitle,
                        badgeLabel: `同伴自主处置 · ${ar.outcomeLabel || '已接手'}`,
                        badgeTone: ar.tier === 'mishap' ? 'bad' : 'good',
                        subtitle: `${ar.actorName || '同伴'}${traitStr}主动出手处理`,
                        imageUrl: evAfter?.imageUrl || art.url,
                        imagePosition: evAfter?.imagePosition || art.focalPos,
                        outcomeText,
                        detailLines: [],
                        chips,
                    };
                } else {
                    const pen = evAfter?.onIgnore || settleRes.eventBefore?.onIgnore || {};
                    const chips = formatPresetEffectsChips({
                        resources: pen.resources || null,
                        morale: pen.morale || 0,
                        favorDelta: pen.favorDelta || 0,
                    });
                    const isVisit = evKind === 'npc_visit';
                    const hasNeg = chips.some((c) => c.tone === 'bad');
                    if (!chips.length) chips.push({ label: isVisit ? '无损耗 · 改日再叙' : '事态自行演化', tone: hasNeg ? 'bad' : 'accent' });
                    const outcomeText = String(pen.note || '').trim()
                        || (isVisit ? `${evAfter?.npcName || '同伴'}见你事务缠身，改日再聊。` : `因未继续处理「${evTitle}」，据点局势随之生变。`);
                    const art = getOutcomeIllustrationSpec({ kind: evKind === 'urgent' ? 'event' : 'visit', title: `${evTitle} ${outcomeText}` });
                    abandonOutcomeModal = {
                        kind: evKind,
                        eventId: linkedEventId,
                        title: evTitle,
                        badgeLabel: isVisit ? '改日再聊' : (hasNeg ? '无人处置 · 局势恶化' : '暂缓搁置'),
                        badgeTone: hasNeg ? 'bad' : 'accent',
                        subtitle: isVisit ? '暂未应约 · 主角已解锁' : '未派人处理 · 后果结算',
                        imageUrl: evAfter?.imageUrl || art.url,
                        imagePosition: evAfter?.imagePosition || art.focalPos,
                        outcomeText,
                        detailLines: [],
                        chips,
                    };
                }
            }
            try { await campPanel?.open?.({ primaryMode: true, ...(abandonOutcomeModal ? { outcomeModal: abandonOutcomeModal } : {}) }); } catch { /* ignore */ }
            try { app?.igsUi?.closeReader?.(); } catch { /* ignore */ }
            try { await campPanel?.refresh?.(); } catch { /* ignore */ }
            if (abandonOutcomeModal && !campPanel?.getState?.()?.open) {
                presentEventOutcomeModal(abandonOutcomeModal);
            } else if (!abandonOutcomeModal && !recBefore && settleRes.alreadySettled) {
                // 重复放弃且已结算：幂等静默
            } else if (!abandonOutcomeModal && settleRes.status !== 'auto-resolved') {
                try { campPanel?.showToast?.('已放弃当前事件进度，主角行动已解锁', 'info'); } catch { /* ignore */ }
            }
            try { void survivalIgsHud?.refresh?.(); } catch { /* ignore */ }

            if (!recBefore && !settleRes.enqueued && !settleRes.alreadySettled) {
                return { ok: false, reason: 'record-not-found', id: targetId, message: '未找到可放弃的事件记录' };
            }
            return {
                ok: true,
                id: targetId,
                linkedEventId,
                previousPhase: prevPhase,
                cleared: Boolean(clearRes?.ok && recBefore),
                settled: Boolean(settleRes.enqueued),
                alreadySettled: Boolean(settleRes.alreadySettled),
                status: settleRes.status || null,
                event: settleRes.event || null,
            };
        })();

        abandonEventPromises.set(targetId, run);
        try {
            return await run;
        } finally {
            if (abandonEventPromises.get(targetId) === run) {
                abandonEventPromises.delete(targetId);
            }
        }
    }

    function buildEventStageOverlayForRecord(openRec, { openOrdinal = null, liveView = null } = {}) {
        if (!openRec) return null;
        const linkedId = openRec.meta?.linkedEventId || openRec.id;
        const liveEv = linkedId ? liveView?.preview?.events?.byId?.[linkedId] : null;
        const lastSeg = Array.isArray(openRec.segments) && openRec.segments.length
            ? openRec.segments[openRec.segments.length - 1]
            : null;
        const resolvedOrdinal = Number.isInteger(openOrdinal) && openOrdinal >= 1
            ? openOrdinal
            : (Number.isInteger(lastSeg?.ordinal) && lastSeg.ordinal >= 1 ? lastSeg.ordinal : null);

        if (openRec.phase === SEGMENT_PHASES.FORCE_RESOLVE_PENDING) {
            const settleChoices = enrichSegmentChoicesWithLiveEvent(
                (openRec.choices || []).filter((c) => c && c.type !== 'advance'),
                liveEv,
            );
            return {
                mode: 'force-resolve-pending',
                kind: openRec.kind,
                eventId: openRec.id,
                title: openRec.title || liveEv?.title || '营地事件',
                segmentIndex: openRec.segmentIndex,
                maxSegments: openRec.maxSegments,
                targetOrdinal: resolvedOrdinal,
                diagnostic: openRec.forceResolveDiagnostic,
                choices: settleChoices,
                disableCustomInput: true,
                onSubmitAction: (action) => handleImmersiveSegmentAction(openRec.id, action),
                onForceResolve: () => forceResolveImmersiveCampEvent(openRec.id),
                onAbandon: () => abandonImmersiveCampEvent(openRec.id),
            };
        }
        if (openRec.isConclusionSegment) {
            const settlementLines = lastSeg?.body?.trim()
                ? extractOutcomeSettlementLines(lastSeg.body)
                : (openRec.meta?.legacySettlementLines || []);
            return {
                mode: 'conclusion',
                kind: openRec.kind,
                eventId: openRec.id,
                title: openRec.title || liveEv?.title || '事态落定',
                segmentIndex: openRec.segmentIndex,
                maxSegments: openRec.maxSegments,
                targetOrdinal: resolvedOrdinal,
                settlementLines,
                onConfirmOutcome: () => confirmImmersiveCampEventConclusion(openRec.id),
            };
        }
        let rawChoices = Array.isArray(openRec.choices) ? openRec.choices : [];
        const expedition = openRec.kind === 'expedition' && liveView?.preview?.expeditions?.byId?.[openRec.id];
        if (expedition?.pendingEncounter && !rawChoices.some(choice => choice.type === 'combat')) {
            const planned = extractPendingStoryCombat({ preview: liveView.preview }, expedition);
            if (planned) rawChoices = [...rawChoices, {
                id: 'planned_combat', type: 'combat', label: '迎战', desc: planned.encounterTitle || planned.enemyName,
            }];
        }
        if (openRec.meta?.spire && !rawChoices.length) {
            rawChoices = [{ id: 'leave', type: 'settle', label: '离开', presetOutcome: extractVisibleStoryExcerpt(lastSeg?.body || '') }];
        }
        if (!rawChoices.length) return null;
        const enrichedChoices = lastSeg?.checkId ? rawChoices.map(choice => {
            if (choice.type !== 'recruit') return choice;
            const visitor = liveView?.preview?.survivors?.byId?.[choice.survivorId];
            const disabledReason = liveView?.pendingReadError || !visitor ? '暂不可用'
                : visitor.status === 'member' ? '已入营'
                : visitor.status !== 'wild' || visitor.recruitedDay ? '已离开'
                : recruitCampGate(liveView.preview.camp, liveView.config).short;
            return { ...choice, disabledReason };
        }) : enrichSegmentChoicesWithLiveEvent(rawChoices, liveEv);
        return {
            mode: 'segment',
            kind: openRec.kind,
            eventId: openRec.id,
            title: openRec.title || liveEv?.title || '营长决断',
            segmentIndex: openRec.segmentIndex,
            maxSegments: openRec.maxSegments,
            targetOrdinal: resolvedOrdinal,
            choices: enrichedChoices,
            onSubmitAction: (action) => handleImmersiveSegmentAction(openRec.id, action),
        };
    }

    function resolveActiveEventStageOverlayFromRunner() {
        const lock = segmentRunner.getProtagonistLockInfo();
        if (!lock?.id) return null;
        const rec = segmentRunner.getState(lock.id);
        if (!rec) return null;
        if (!rec.segments.at(-1)?.committed) return null;
        if (![SEGMENT_PHASES.VIEWING, SEGMENT_PHASES.SEGMENT_READY, SEGMENT_PHASES.FORCE_RESOLVE_PENDING].includes(rec.phase)) {
            return null;
        }
        const preview = readCachedSurvivalPreview();
        return buildEventStageOverlayForRecord(rec, { liveView: preview ? { preview } : null });
    }

    function returnToStory(fallback = () => null) {
        const active = segmentRunner.getProtagonistLockInfo();
        return active ? openImmersiveCampEvent('continue', active.id) : fallback();
    }

    async function openImmersiveCampEvent(mode = 'opening', linkedEventId = null, signal = null) {
        if (mode === 'retry') {
            return retryImmersiveCampEvent(linkedEventId);
        }
        const rawTarget = linkedEventId
            || (mode && !['opening', 'continue', 'outcome', 'retry'].includes(mode) ? mode : null);
        const targetId = resolveSegmentTargetId(rawTarget);
        if (!targetId) return { ok: false, reason: 'no-active-immersive-event', message: '未找到可进入的营地事件' };

        // 主角锁检查：若已有另一进行中/待继续观看的事件占用主角，禁止前往新事件
        const activeLock = segmentRunner.getProtagonistLockInfo();
        if (activeLock && activeLock.id !== targetId) {
            const msg = `主角正在处理「${activeLock.badgeLabel || activeLock.title || '营地事件'}」，暂无法前往其他事件`;
            try { campPanel?.showToast?.(msg, 'info'); } catch { /* ignore */ }
            return { ok: false, reason: 'protagonist-locked', lock: activeLock, message: msg };
        }

        const cur = segmentRunner.getState(targetId);
        if (!cur) return { ok: false, reason: 'record-not-found', message: '未找到事件记录' };
        const originScope = resolveSyncScopeKey();
        const invalidated = () => state.destroyed || signal?.aborted || originScope !== resolveSyncScopeKey()
            || (mode === 'next' && readerEvent?.id !== targetId);
        if ([SEGMENT_PHASES.PROCESSING, SEGMENT_PHASES.GENERATING, SEGMENT_PHASES.FAILED].includes(cur.phase)) {
            const previous = cur.segments.at(-1);
            if (!previous?.committed || !previous.ordinal) {
                const message = cur.lastError?.message || `「${cur.title}」正在生成，请稍候…`;
                campPanel.showToast?.(message, 'info');
                return { ok: false, phase: cur.phase, reason: 'event-not-ready', message };
            }
            readerEvent = { id: targetId, ordinal: previous.ordinal, scopeKey: originScope };
            survivalIgsHud.setEventStageOverlay({ mode: 'waiting', eventId: targetId, targetOrdinal: previous.ordinal });
            const opened = await publicApi.openViewerFromMessage(previous.ordinal, 'web', { skipTitle: true, startAtEnd: true });
            if (opened?.ok === false) {
                readerEvent = null;
                return opened;
            }
            campPanel.close();
            if (cur.lastError?.code === 'background-generation-interrupted' && cur.retrySnapshot?.action?.checkId) {
                if (invalidated() || segmentRunner.getState(targetId)?.phase !== SEGMENT_PHASES.FAILED) return opened;
                return followSegment(targetId, segmentRunner.retry(targetId));
            }
            if (cur.phase === SEGMENT_PHASES.FAILED) showSegmentFailure(targetId, cur.lastError, () => retryImmersiveCampEvent(targetId));
            else if (readerEvent?.ordinal === previous.ordinal) app.igsUi.setSegmentWaiting?.(true);
            return opened;
        }
        if (cur.meta?.spire) {
            const { expId, nodeId, fingerprint } = cur.meta.spire;
            const view = await publicApi.replayCampWithDrafts();
            const exp = view.preview?.expeditions?.byId?.[expId];
            if (invalidated() || exp?.pendingStory?.nodeId !== nodeId || exp.status !== 'active' || view.preview.gameOver?.gameOver) {
                return { ok: false, reason: 'spire-story-mismatch' };
            }
            if (!cur.segments.some(s => s.committed) && computeSpireTeamFingerprint(view.preview, exp) !== fingerprint) {
                segmentRunner.clearRecord(targetId);
                return { ok: false, reason: 'spire-story-stale' };
            }
        }

        let openOrdinal = null;
        let openRec = cur;
        let outcomeFlight;
        if (cur.phase === SEGMENT_PHASES.SEGMENT_READY || cur.phase === SEGMENT_PHASES.FORCE_RESOLVE_PENDING
            || (cur.phase === SEGMENT_PHASES.VIEWING && cur.segments.at(-1)?.eventCheck)) {
            const openRes = await segmentRunner.openSegment(targetId);
            if (openRes?.duplicate) return openRes;
            outcomeFlight = openRes?.outcomeFlight;
            if (!openRes || openRes.ok === false) {
                if (mode === 'next' && !invalidated()) {
                    app.igsUi.setSegmentWaiting?.(false);
                    showSegmentFailure(targetId, openRes, () => openImmersiveCampEvent('next', targetId));
                }
                return {
                    ok: false,
                    reason: openRes?.error?.code || openRes?.reason || 'commit-prepared-turn-failed',
                    message: openRes?.error?.message || openRes?.message || '现场展开受阻，请稍后重试',
                };
            }
            openOrdinal = openRes.ordinal;
            openRec = openRes.record || segmentRunner.getState(targetId) || cur;
        } else if (cur.phase === SEGMENT_PHASES.VIEWING) {
            const lastSeg = Array.isArray(cur.segments) && cur.segments.length
                ? cur.segments[cur.segments.length - 1]
                : null;
            openOrdinal = Number.isInteger(lastSeg?.ordinal) ? lastSeg.ordinal : null;
        } else {
            return { ok: false, reason: 'event-not-openable', phase: cur.phase, message: '当前事件暂不可进入阅读' };
        }

        const liveView = outcomeFlight ? null : await publicApi?.replayCampWithDrafts?.().catch(() => null);
        if (invalidated()) return { ok: false, reason: 'scope-changed' };
        const overlayPayload = buildEventStageOverlayForRecord(openRec, { openOrdinal, liveView });
        // 只有已读过的段落才跳末页；第一次进入 ready 段不因「继续观看」跳过全文。
        const openAtEnd = Boolean(cur.segments.at(-1)?.committed);
        readerEvent = { id: targetId, ordinal: openOrdinal, scopeKey: originScope };
        app.igsUi.setSegmentWaiting?.(false);
        survivalIgsHud?.setEventStageOverlay?.(overlayPayload && { ...overlayPayload, startAtEnd: openAtEnd });
        const openReaderRes = (Number.isInteger(openOrdinal) && openOrdinal >= 1 && publicApi?.openViewerFromMessage)
            ? await publicApi.openViewerFromMessage(openOrdinal, 'web', { skipTitle: true, ...(openAtEnd ? { startAtEnd: true } : {}) })
            : (await publicApi?.openLatestAvailable?.('web', { skipTitle: true, ...(openAtEnd ? { startAtEnd: true } : {}) }) || { ok: false });
        if (openReaderRes?.ok !== false) campPanel.close();
        else readerEvent = null;
        if (invalidated()) return { ok: false, reason: 'scope-changed' };
        if (cur.meta?.spire) {
            if (openReaderRes?.ok !== false) spirePanel.close();
            else survivalIgsHud?.setEventStageOverlay?.(null);
        }
        if (openAtEnd) {
            try {
                survivalIgsHud?.setReaderLastPage?.(true, {
                    messageId: Number.isInteger(openOrdinal) && openOrdinal >= 1 ? openOrdinal : null,
                });
            } catch { /* ignore */ }
        }
        try { void survivalIgsHud?.refresh?.(); } catch { /* ignore */ }
        if (outcomeFlight && openReaderRes?.ok !== false) return followSegment(targetId, outcomeFlight);
        return openReaderRes;
    }

    function openSpireEncounter(exp, encounter) {
        return openLocalCombatForEncounter({ ...encounter, kind: 'expedition', expId: exp.expId,
            squad: exp.squad, destName: exp.destName });
    }

    // 只请求独立预览；把最终答复固化在草稿中，回放不接触网络。
    async function generateRadioReply(op, call, camp) {
        const api = globalObject.AutoCardUpdaterAPI;
        if (typeof api?.submitZeroLayerConcurrent !== 'function') return op;
        const controller = new AbortController();
        let timeout;
        try {
            const prompt = {
                id: 'igs-radio-reply', position: 'system', role: 'system',
                content: `你是${call.speakerName}。用第一人称一句话回报眼前结果。指令只代表倾向，危险行动百分判定为${call.roll}（低于30失手）。只返回JSON，格式 {"outcomeText":"口语，不加姓名或注释","resources":{},"morale":0}。物资变化只允许 food、water、scrap、wood、medicine、meds，至多两项；物资与士气每项整数 -4 到 4，没发生则零。`,
            };
            const preview = api.submitZeroLayerConcurrent(`${call.message}\n我的回话：${op.customReply}`,
                buildZeroLayerSubmitOptions({ markerId: `igs_${call.id}`, previewOnly: true, skipTableBackfill: true,
                    turnPrompts: [prompt], signal: controller.signal }));
            const result = await Promise.race([preview, new Promise(resolve => {
                timeout = setTimer(() => { controller.abort(); resolve(null); }, options.radioTimeoutMs ?? 6000);
            })]);
            if (!result || result.ok === false) return op;
            const data = JSON.parse(String(result.body).trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
            const { outcomeText, resources = {}, morale = 0 } = data;
            const reply = { ...op, outcomeText, resources, morale };
            if (!validateRadioOp(reply).ok || !outcomeText?.trim() || /[<>\[\]]/.test(outcomeText)
                || Math.abs(morale) > 4 || Object.keys(resources).length > 2) return op;
            for (const [key, delta] of Object.entries(resources)) {
                if (!['food', 'water', 'scrap', 'wood', 'medicine', 'meds'].includes(key)
                    || !Object.hasOwn(camp.resources, key) || Math.abs(delta) > 4 || camp.resources[key] + delta < 0) return op;
            }
            return reply;
        } catch {
            return op;
        } finally {
            clearTimer(timeout);
        }
    }

    async function respondRadio(op, call) {
        const scopeKey = resolveSyncScopeKey();
        let before = await publicApi.replayCampWithDrafts();
        if (!before.ok) return before;
        if (op.customReply) {
            op = await generateRadioReply(op, call, before.preview.camp);
            before = await publicApi.replayCampWithDrafts();
        }
        const live = before.preview?.radioCalls?.byId[op.callId];
        if (state.destroyed || scopeKey !== resolveSyncScopeKey() || live?.status !== 'pending'
            || live.expId !== call.expId || live.message !== call.message) return { ok: false, reason: 'radio-stale' };
        const enq = await draftsStore.enqueueOp(before.scope, op, { source: 'radio-panel' });
        if (!enq.ok) return enq;
        const after = await publicApi.replayCampWithDrafts();
        if (!after.ok || state.destroyed || scopeKey !== resolveSyncScopeKey()) return { ok: false, reason: 'scope-changed' };
        const rejected = after.pendingRejected?.find(r => enq.id && after.pendingItems?.[r.index]?.id === enq.id);
        if (rejected) {
            await draftsStore.removeOp(before.scope, enq.id);
            return { ok: false, reason: rejected.reason };
        }
        syncRadio(after);
        if (spirePanel.isOpen?.()) await spirePanel.refresh(after);
        else if (campPanel.getState?.().open) await campPanel.refresh();
        return after;
    }

    const radioPanel = options.radioPanel || createRadioPanel({ global: globalObject, spriteProvider, onRespond: respondRadio });
    // 各面板的内部返回按钮直接调用各自的 close；只订阅开关属性，不观察大地图子树。
    const radioObserver = globalObject.MutationObserver && globalObject.document?.documentElement
        ? new globalObject.MutationObserver(() => syncRadio(cachedHudPreview)) : null;
    radioObserver?.observe(globalObject.document.documentElement, { attributes: true, attributeFilter: ['data-camp-panel-open'] });

    function syncRadio(view) {
        if (state.destroyed) return;
        const spire = spirePanel.isOpen?.();
        if (spire && radioObserver) {
            const root = globalObject.document.getElementById('igs-survival-spire-panel');
            if (root) radioObserver.observe(root, { attributes: true, attributeFilter: ['data-open'] });
        }
        const combat = survivalCombatHost.getState?.()?.open;
        if (combat && radioObserver) {
            const root = globalObject.document.getElementById(SURVIVAL_COMBAT_HOST_ID);
            if (root) radioObserver.observe(root, { attributes: true, attributeFilter: ['data-open'] });
        }
        const context = combat ? null : spire ? 'spire' : campPanel.getState?.().open ? 'camp' : null;
        radioPanel.sync(view, context);
    }

    async function openSpireMap(opts = {}) {
        const res = await spirePanel.open(opts);
        if (res?.ok && spirePanel.isOpen()) {
            campPanel.close();
            expeditionPanel.close?.();
            syncRadio(cachedHudPreview || opts.preview);
        }
        return res;
    }

    const spirePanel = options.spirePanel || createSpirePanel({
        global: globalObject,
        replayState: async () => {
            const view = await publicApi.replayCampWithDrafts();
            syncRadio(view);
            return view;
        },
        resolvePortrait: member => spriteProvider.resolveAsync(member.name || member.id, '平和', survivorSpriteContext(member)),
        readDeck: async () => spireDeckChoices((await resolveSurvivalHeroLedger())?.hero),
        onMoveNode: data => enqueueSpire('spire-move', data),
        onDiscardLoot: data => enqueueSpire('spire-discard', data),
        onExtract: data => enqueueSpire('spire-extract', data),
        onOpenEncounter: openSpireEncounter,
        onEnterStoryNode: enterSpireStory,
        onBackToCamp: () => campPanel.open({ primaryMode: true, tab: 'build' }),
        onLoadGame: options.onLoadGame || (() => {
            // 真正的存档跟随酒馆聊天；阅读器的快速读档只改变页码。
            const history = globalObject.document?.getElementById('option_select_chat');
            if (history) history.click();
            else globalObject.toastr?.info?.('请从酒馆聊天记录选择存档');
            return { ok: true };
        }),
        onNewGame: options.onNewGame || (async () => {
            const ctx = getSillyTavernContext(globalObject);
            if (typeof ctx?.startNewChat === 'function') return ctx.startNewChat();
            const start = globalObject.document?.getElementById('option_start_new_chat');
            if (start) { start.click(); return { ok: true }; }
            return publicApi.openWelcome();
        }),
    });

    async function acceptSpireNames(cards, scope, op, current) {
        if (!cards || !current()) return;
        const view = await publicApi.replayCampWithDrafts();
        if (!view.ok || !current()) return;
        const exp = activeSpire(view.preview);
        if (!exp || exp.expId !== op.expId || exp.destId !== op.destId) return;
        for (const tx of exp.spireRewards) delete cards[tx.slot?.card?.id];
        if (!applySpireLlmCardNames(exp, cards)) return;
        const key = spireNameKey(scope);
        const value = { seed: exp.seed, destId: exp.destId, cards };
        spireNameCache = { key, value };
        try { storageLike?.setItem(key, JSON.stringify(value)); } catch { /* 仍有本次会话缓存 */ }
        if (exp.pendingRoom?.kind === 'merchant' && spirePanel.isOpen?.()) await spirePanel.refresh(view);
    }

    // 两个规划入口共用同一出发草稿；重放、代行及续行不发请求。
    const expeditionDrafts = {
        ...draftsStore,
        async enqueueOp(scope, op, meta) {
            if (op.op === 'recruit' && draftScopeKey(scope) === draftScopeKey(cachedHudScope)) {
                const visitor = cachedHudPreview?.survivors?.byId?.[op.survivorId];
                if (visitor?.eventCheck) op = { ...op, ...visitorRecruitOp(visitor) };
            }
            if (op.op === 'expedition-depart' && op.leader === 'lead') {
                const epoch = welcomeChatEpoch;
                const key = draftScopeKey(scope);
                const current = () => !state.destroyed && epoch === welcomeChatEpoch
                    && key && key === draftScopeKey(logicalSource.getCached());
                if (!current()) return { ok: false, reason: 'scope-changed' };
                const preview = readCachedSurvivalPreview();
                if (!preview?.camp) return { ok: false, reason: 'camp-view-not-ready' };
                const dest = resolveDestinationById(preview, resolveActiveSurvivalConfig().config, op.destId);
                const carriedSupplies = op.carriedSupplies || expeditionSupplies(preview.camp, op.squad);
                const naming = dest && planSpireLlmCardNames({
                    ...planDepartureSpire(preview, dest, `${scope.sessionId}|${op.expId}`),
                    biome: dest.biome, destName: dest.name, llm: secondaryLlm,
                });
                const spireStories = dest && await planSpireStories(secondaryLlm, dest, current);
                if (!current()) return { ok: false, reason: 'scope-changed' };
                op = { ...op, spire: true, carriedSupplies, ...(spireStories ? { spireStories } : {}) };
                const result = await draftsStore.enqueueOp(scope, op, meta);
                if (result.ok && naming) void naming.then(cards => acceptSpireNames(cards, scope, op, current)).catch(() => {});
                return result;
            }
            return draftsStore.enqueueOp(scope, op, meta);
        },
    };
    const campPanel = options.campPanel || createCampPanel({
        global: globalObject,
        autoAttachCampLauncher: options.autoAttachCampLauncher !== false,
        logicalSource,
        draftsStore: expeditionDrafts,
        replayCampWithDrafts: (opts) => (publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? publicApi.replayCampWithDrafts(opts).then(view => {
                if (!spirePanel.isOpen?.()) syncRadio(view);
                return { ...view, spirePlanning: true };
            })
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
        getAbilityScore: readSurvivalAbilityScore,
        spriteProvider,
        spriteEditor,
        survivalBgCache,
        survivorNpcChat,
        eventDirector: campEventDirector,
        chatterDirector: campChatterDirector,
        regionDirector,
        worldClockSync,
        segmentRunner,
        onPregenerateImmersiveEvent: pregenerateImmersiveCampEvent,
        onOpenImmersiveEvent: openImmersiveCampEvent,
        onRetryImmersiveEvent: retryImmersiveCampEvent,
        onForceResolveImmersiveEvent: forceResolveImmersiveCampEvent,
        onAbandonImmersiveEvent: abandonImmersiveCampEvent,
        ...(Number.isFinite(options.eventPregenDelayMs) ? { eventPregenDelayMs: options.eventPregenDelayMs } : {}),
        turnComposer,
        readAcuTables: readSafeAcuTablesForRecall,
        getRecallIdentity: tavernExclusion,
        getRecentMainTurns: () => readRecentMainTurnsForRecall(null, 2),
        onRecordMemoryRecall: recordMemoryRecallSnapshot,
        ...(Number.isFinite(options.delegatedSlotMs) ? { delegatedSlotMs: options.delegatedSlotMs } : {}),
        ...(options.departureAnimMs ? { departureAnimMs: options.departureAnimMs } : {}),
        onOpenReader: async (opts = {}) => {
            if (!opts.expeditionId && !opts.ordinal) {
                const active = returnToStory();
                if (active) return active;
            }
            if (opts.expeditionId) {
                const view = await publicApi.replayCampWithDrafts();
                if (view.preview?.expeditions?.byId?.[opts.expeditionId]?.spire || view.preview?.gameOver?.gameOver) return openSpireMap(view);
                const segRec = segmentRunner.getState(opts.expeditionId);
                if (segRec) {
                    if (segRec.segments.at(-1)?.committed) return openImmersiveCampEvent('continue', segRec.id);
                    if (segRec.phase === SEGMENT_PHASES.GENERATING || segRec.phase === SEGMENT_PHASES.PROCESSING) {
                        const msg = '探险剧情正在后台生成中，请稍候片刻…';
                        try { campPanel?.showToast?.(msg, 'info'); } catch { /* ignore */ }
                        return { ok: false, reason: 'expedition-generating', phase: segRec.phase, message: msg };
                    }
                    if (segRec.phase === SEGMENT_PHASES.FAILED || segRec.phase === SEGMENT_PHASES.ERROR) {
                        try { campPanel?.showToast?.('上次探险剧情生成中断，正在重新发起生成…', 'info'); } catch { /* ignore */ }
                        return retryImmersiveCampEvent(opts.expeditionId);
                    }
                    const openRes = await openImmersiveCampEvent('continue', opts.expeditionId);
                    if (openRes && openRes.ok === false) {
                        try { campPanel?.showToast?.(openRes.message || '暂时无法进入探险现场', 'bad'); } catch { /* ignore */ }
                    }
                    return openRes;
                }
                // 尚未建立沉浸探险段落记录：若主角亲征尚无开篇记录，则主动启动沉浸探险生成并明确提示，避免静默跳回无关旧楼层
                try {
                    const liveView = await publicApi?.replayCampWithDrafts?.();
                    const expRec = liveView?.preview?.expeditions?.byId?.[opts.expeditionId];
                    if (expRec && expRec.status === 'active' && expRec.mode === 'led' && !expRec.lastStoryTurnId) {
                        try { campPanel?.showToast?.(`正在生成「${expRec.destName || '废墟'}」沉浸探险现场，请稍候…`, 'info'); } catch { /* ignore */ }
                        void submitBackgroundExpeditionTurn({ expId: opts.expeditionId, departure: true }).catch(() => {});
                        return { ok: false, reason: 'expedition-starting', message: '正在生成沉浸探险开篇' };
                    }
                } catch { /* ignore */ }
            }
            let res;
            if (opts && Number.isInteger(opts.ordinal) && opts.ordinal >= 1
                && publicApi && typeof publicApi.openViewerFromMessage === 'function') {
                res = await publicApi.openViewerFromMessage(opts.ordinal, 'web', { skipTitle: true });
            } else if (publicApi && typeof publicApi.openViewerFromMessage === 'function'
                && (logicalSource?.getCached?.()?.turns?.length || 0) >= 1) {
                const latestOrdinal = logicalSource.getCached().turns.length;
                const jumpToEnd = Boolean(opts && (opts.expeditionId || opts.jumpToEnd === true));
                res = await publicApi.openViewerFromMessage(latestOrdinal, 'web', {
                    skipTitle: true,
                    ...(jumpToEnd ? { startAtEnd: true, focusInput: true } : {}),
                    ...(opts?.expeditionId ? { expeditionId: opts.expeditionId } : {}),
                });
            } else if (publicApi && typeof publicApi.openLatestAvailable === 'function') {
                const jumpToEnd = Boolean(opts && (opts.expeditionId || opts.jumpToEnd === true));
                res = await publicApi.openLatestAvailable('web', {
                    skipTitle: true,
                    ...(jumpToEnd ? { startAtEnd: true, focusInput: true } : {}),
                    ...(opts?.expeditionId ? { expeditionId: opts.expeditionId } : {}),
                });
            } else {
                res = { ok: false, reason: 'public-api-not-ready' };
            }
            if (res && res.ok !== false) {
                campPanel.close();
                return res;
            }
            // 打开现场失败时保持营地面板打开，绝不误关营地或错弹人物状态，只给明确错误提示
            const errMsg = OPEN_FAILURE_TEXT[res?.reason] || res?.message || `无法进入现场阅读器（${res?.reason || 'unknown'}）`;
            try { campPanel?.showToast?.(errMsg, 'bad'); } catch { /* ignore */ }
            return res;
        },
        onOpenHeroBag: () => openSurvivalHeroPanel('inventory'),
        onOpenHeroDeck: () => openSurvivalHeroPanel('combat-deck'),
        getHeroInventory: () => readSurvivalHeroInventory(),
        onSellKeepsakeToSettlement: (args) => sellKeepsakeToSettlement(args),
        onSubmitBackgroundExpeditionTurn: submitBackgroundExpeditionTurn,
        onSubmitStoryTurn: async ({ playerText, title = '营地事务', activityText = '', actorName = '', kind = 'story' } = {}) => {
            try { syncSceneAssetsInjection('normal'); } catch { /* ignore */ }
            const runSubmit = async () => {
                // 等待新回合彻底生成并发布后再关闭据点与弹出 IGS，绝不提前弹出上一轮不相干的旧对话！
                let pendingFailed = false;
                survivalIgsHud?.setTurnPending?.({ title, activityText, actorName, kind, status: 'generating', error: '' });
                try {
                    const res = await turnComposer.submitTurnQueued({
                        playerText,
                        priority: 'foreground',
                        concurrent: true,
                        markerId: `story_${kind || 'main'}_${Date.now()}`,
                        idleWaitMs: 180000,
                    });
                    if (!res || res.ok === false) {
                        pendingFailed = true;
                        const errMsg = res?.guidance || res?.message || res?.reason || '未能继续推进';
                        console.warn('[IGS Survival] camp story turn rejected:', res);
                        survivalIgsHud?.setTurnPending?.({ title, activityText, actorName, kind, status: 'error', error: errMsg, onRetry: runSubmit });
                        return res;
                    }
                    survivalIgsHud?.setTurnPending?.(null);
                    try {
                        await logicalSource.read({ force: true });
                    } catch { /* ignore */ }
                    try {
                        const view = await publicApi.replayCampWithDrafts({ force: true });
                        if (view?.ok && view.preview?.survivors?.byId) {
                            for (const s of Object.values(view.preview.survivors.byId)) {
                                await spriteProvider.resolveAsync(s.name || s.id, '平和', survivorSpriteContext(s));
                            }
                        }
                    } catch { /* ignore */ }
                    if (publicApi && typeof publicApi.openLatestAvailable === 'function') {
                        await publicApi.openLatestAvailable('web', { skipTitle: true }).catch(() => {});
                    }
                    campPanel.close();
                    void survivalIgsHud?.refresh?.().catch(() => {});
                    void campPanel?.refresh?.().catch(() => {});
                    return res;
                } catch (err) {
                    pendingFailed = true;
                    const errMsg = String(err?.message || err || '行动中断');
                    console.warn('[IGS Survival] camp story turn exception:', err);
                    survivalIgsHud?.setTurnPending?.({ title, activityText, actorName, kind, status: 'error', error: errMsg, onRetry: runSubmit });
                    return { ok: false, reason: 'camp-story-turn-exception', message: errMsg };
                } finally {
                    if (!pendingFailed) {
                        survivalIgsHud?.setTurnPending?.(null);
                    }
                }
            };
            return runSubmit();
        },
        onStartLocalCombat: (encounter) => openLocalCombatForEncounter(encounter, encounter?.kind || 'expedition'),
        onStartRaidCombat: async ({ raidId, combatId, encounter }) => {
            if (combatId && combatOutbox && typeof combatOutbox.write === 'function') {
                const scope = await resolveCurrentDraftScope();
                await combatOutbox.write(
                    { combatId, turnId: scope?.headTurnId || 'root' },
                    'igsCombat',
                    { kind: 'raid', raidId, combatId, status: 'active', encounter: encounter || null },
                );
            }
            events.emit('igs:raid-combat-requested', { raidId, combatId, encounter: encounter || null });
            await openLocalCombatForEncounter({
                ...(encounter || {}),
                combatId: combatId || encounter?.combatId || `raid_${raidId}`,
                enemyName: encounter?.enemyName || encounter?.title || '铁锈帮掠夺队',
            }, 'raid');
            return { ok: true, raidId, combatId, encounter };
        },
    });
    const expeditionPanel = options.expeditionPanel || createExpeditionPanel({
        global: globalObject,
        replayCampWithDrafts: (opts) => (publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? publicApi.replayCampWithDrafts(opts)
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
        turnComposer,
        draftsStore: expeditionDrafts,
        explorationStatus,
        getExpeditionRuntime,
        segmentRunner,
        onOpenHeroBag: () => openSurvivalHeroPanel('inventory'),
        onOpenHeroDeck: () => openSurvivalHeroPanel('combat-deck'),
        getHeroInventory: () => readSurvivalHeroInventory(),
        onSellKeepsakeToSettlement: (args) => sellKeepsakeToSettlement(args),
        onSubmitBackgroundExpeditionTurn: submitBackgroundExpeditionTurn,
        onEnterSpire: openSpireMap,
        getProtagonistBusyLock: (preview) => campPanel.getProtagonistBusyLock(preview),
        onRetryBackgroundExpeditionTurn: retryBackgroundExpeditionTurn,
        onFallbackSettleExpedition: fallbackSettleExpedition,
        onStartLocalCombat: (encounter) => openLocalCombatForEncounter(encounter, encounter?.kind || 'expedition'),
        onOpenReader: async (expId) => {
            if (expId && segmentRunner.getState(expId)) return openImmersiveCampEvent('continue', expId);
            const active = returnToStory();
            if (active) return active;
            const res = publicApi && typeof publicApi.openLatestAvailable === 'function'
                ? await publicApi.openLatestAvailable('web', { skipTitle: true, startAtEnd: true, focusInput: true })
                : { ok: false, reason: 'public-api-not-ready' };
            if (!res || res.ok === false) {
                const errMsg = OPEN_FAILURE_TEXT[res?.reason] || res?.message || `无法调阅正文（${res?.reason || 'unknown'}）`;
                try { campPanel?.showToast?.(errMsg, 'bad'); } catch { /* ignore */ }
            }
            return res;
        },
    });
    const protagonistCreator = options.protagonistCreator || createProtagonistCreatorPanel({
        global: globalObject,
        spriteProvider,
        spriteKits,
        onConfirmStart: async ({ scenario = 'open_wasteland', difficulty = 'standard', protagonist, portraitUrl }) => {
            const epoch = welcomeChatEpoch;
            const effectiveScenario = String(scenario || 'open_wasteland');
            const seed = `surv_${Date.now().toString(36)}`;
            const startOp = {
                v: 1,
                op: 'start',
                scenario: effectiveScenario,
                difficulty,
                seed,
                prologue: true,
                protagonist: sanitizeProtagonistForStartOp(protagonist),
            };
            const scenNames = { open_wasteland: '开放式废土序章', shelter: '旧砖窑营火', caravan: '翻覆商队残部', ruin_outpost: '旧哨站废墟' };
            const diffNames = { relaxed: '休整模式', standard: '标准求生', hard: '焦土硬核' };
            const specLine = Array.isArray(protagonist?.specialties) && protagonist.specialties.length
                ? `｜擅长项：${protagonist.specialties.map((sp) => `${sp.name}(${sp.bonusLabel || ''})`).join('、')}`
                : '';
            const openingPrompt = `【开局主角档案与起始状态】姓名：${protagonist.name}｜性别：${protagonist.gender}｜出身：${protagonist.occupation}（${protagonist.trait || ''}）${specLine}｜外貌体态：${protagonist.appearance}${protagonist.bio ? `｜背景：${protagonist.bio}` : ''}｜开局方案：${scenNames[effectiveScenario] || effectiveScenario}（${diffNames[difficulty] || difficulty}）。\n【重要开局约束】当前只有主角「${protagonist.name}」独自 1 人携带有限随身口粮（4/4份）步入废土，尚未遇见任何同伴，也尚未建立任何据点（无固定预设营地，严禁凭空假设身边已有同伴或已有现成营地；每回合推进都会消耗随身口粮并积累饥饿感）。\n灰烬降临后的第 1 天清晨，随身求生系统已启动，我独自清点随身口粮与初始装备，在废墟与旧国道周边踏出第一步：一边搜寻其他幸存者尝试结伴同行（结伴入队时文末输出 [surv:companion|姓名|职业身份|外貌简述]），一边勘察周边地貌寻找第一处可立足建立避难所根据地的地点（选定根据地时自然描写具体地貌特征并在文末输出 [surv:camp-establish|据点名|地貌特征|初期补给]）。`;

            // 1. 锁存主角待生成档案，立刻亮起全屏等待舞台（展示已建立的主角缝合立绘，绝不遮挡或露出原始 <start>）
            pendingProtagonist = {
                scenario: effectiveScenario,
                difficulty,
                protagonist: { ...protagonist, id: 'lead', roleTitle: protagonist.occupation, status: 'member' },
                portraitUrl: portraitUrl || '',
                status: 'generating',
                error: '',
                startedAt: Date.now(),
            };
            survivalIgsHud?.setProloguePending?.(pendingProtagonist);

            // 2. 立刻确保 IGS 舞台标签提示词已注入，随后把主角信息与起始状态异步发给酒馆触发零层生成（不阻塞 UI）
            try { syncSceneAssetsInjection('normal'); } catch { /* ignore */ }
            const prologueActive = () => !state.destroyed && epoch === welcomeChatEpoch && pendingProtagonist;
            const triggerPrologueTurn = async () => {
                if (!prologueActive()) return { ok: false, reason: 'cancelled' };
                pendingProtagonist = { ...pendingProtagonist, status: 'generating', error: '' };
                survivalIgsHud?.setProloguePending?.(pendingProtagonist);
                try {
                    const api = globalObject.AutoCardUpdaterAPI;
                    const characters = parseTables(api.exportTableAsJson()).find(table => table.name === '重要角色表');
                    const idColumn = characters.columns.indexOf('编号');
                    if (!characters.rows.some(row => row[idColumn] === 'lead')) {
                        const { name, gender, occupation, appearance, bio } = startOp.protagonist;
                        const intro = appearance?.includes(gender + '性') ? occupation : [occupation, gender && '性别：' + gender].filter(Boolean).join('｜');
                        const row = await api.insertRow('重要角色表', {
                            编号: 'lead', 姓名: name, 一句话介绍: intro, 外貌特征: appearance,
                            当前状态: '主角（在场）', 近期记忆与备注: bio,
                        });
                        if (row === -1) throw new Error('主角档案写入重要角色表失败');
                    }
                    // 零回合按写入后的物理表刷新开局基线；数据库成功时直接返回带 enabled 的存档。
                    if (!prologueActive()) return { ok: false, reason: 'cancelled' };
                    const zeroLayer = await api.setZeroLayerEnabled(true);
                    if (!prologueActive()) return { ok: false, reason: 'cancelled' };
                    if (zeroLayer.ok === false || zeroLayer.enabled === false) throw new Error('零层开局表格刷新失败');
                    const res = await turnComposer.submitTurn({
                        playerText: openingPrompt,
                        extraOps: [startOp],
                    });
                    if (!prologueActive()) return { ok: false, reason: 'cancelled' };
                    if (!res || res.ok === false) {
                        if (pendingProtagonist) {
                            pendingProtagonist = {
                                ...pendingProtagonist,
                                status: 'error',
                                error: res?.message || res?.reason || '酒馆零层触发生成失败',
                            };
                            survivalIgsHud?.setProloguePending?.(pendingProtagonist);
                        }
                        return res;
                    }
                    // 4. 提交成功不代表同步缓存已更新，回放接管主角配方后才撤掉等待层。
                    try {
                        const view = await publicApi.replayCampWithDrafts({ force: true });
                        const lead = view.authoritative?.survivors?.byId?.lead;
                        if (!state.destroyed && epoch === welcomeChatEpoch && lead) {
                            pendingProtagonist = null;
                            survivalIgsHud?.setProloguePending?.(null);
                            void statsRuntime.autoAssignHeroSkills().catch(error => console.warn('[IGS 生存] 建档后生成主角擅长失败：', error));
                            const { attributeAccess } = chatStore.get();
                            const heroName = resolveSurvivalCombatUserName();
                            const hero = attributeAccess.readHero(heroName);
                            if (!hero.ok) console.warn('[IGS 生存] 读取主角属性失败：', hero.reason);
                            else if (!hero.view.initialized) {
                                const result = await attributeAccess.initHero(heroName, lead.abilities);
                                if (!result.ok) console.warn('[IGS 生存] 初始化主角属性失败：', result.reason);
                            }
                        }
                        if (view?.ok && view.preview?.survivors?.byId) {
                            for (const s of Object.values(view.preview.survivors.byId)) {
                                await spriteProvider.resolveAsync(s.name || s.id, '平和', survivorSpriteContext(s));
                            }
                        }
                    } catch (error) { console.warn('[IGS 生存] 序章档案回放或立绘预热失败：', error); }
                    if (publicApi && typeof publicApi.openLatestAvailable === 'function') {
                        await publicApi.openLatestAvailable('web', { skipTitle: true }).catch(() => {});
                    }
                    void survivalIgsHud?.refresh?.().catch(() => {});
                    return res;
                } catch (err) {
                    if (prologueActive()) {
                        pendingProtagonist = {
                            ...pendingProtagonist,
                            status: 'error',
                            error: String(err?.message || err || '触发生成异常'),
                        };
                        survivalIgsHud?.setProloguePending?.(pendingProtagonist);
                    }
                    return { ok: false, reason: 'prologue-exception', message: String(err?.message || err) };
                }
            };
            lastPrologueRetry = triggerPrologueTurn;
            void triggerPrologueTurn();

            // 3. 立刻跳出真正全屏（web 模式 100vw×100dvh，无标题菜单）的 IGS 页面等待生成完毕
            if (publicApi && typeof publicApi.openLatestAvailable === 'function') {
                await publicApi.openLatestAvailable('web', { skipTitle: true }).catch(() => {});
            }
            return { ok: true, pending: true };
        },
    });
    const welcomePanel = createSurvivalWelcomePanel({
        global: globalObject,
        protagonistCreator,
        onContinue: continueFromWelcome,
        survivalBgCache,
        spriteProvider,
    });
    const survivalIgsHud = options.survivalIgsHud || createSurvivalIgsHud({
        global: globalObject,
        logicalSource,
        turnComposer,
        replayCampWithDrafts: (opts) => (publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? publicApi.replayCampWithDrafts(opts)
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
        spriteProvider,
        regionDirector,
        survivalBgCache,
        resolveActiveEventStageOverlay: resolveActiveEventStageOverlayFromRunner,
        isEventSegmentFloor,
        onOpenCampMain: (opts = {}) => campPanel.open({ primaryMode: true, ...opts }),
        onEnterFullscreen: () => returnToStory(() => publicApi && typeof publicApi.openLatestAvailable === 'function'
            ? publicApi.openLatestAvailable('web', { skipTitle: true })
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
        onCloseReader: (closeOpts = {}) => {
            try { app?.igsUi?.closeReader?.(closeOpts); } catch { /* ignore */ }
            return { ok: true };
        },
        onReloadReader: async () => {
            try {
                const view = await publicApi.replayCampWithDrafts({ force: true });
                if (view?.ok && view.preview?.survivors?.byId) {
                    for (const s of Object.values(view.preview.survivors.byId)) {
                        await spriteProvider.resolveAsync(s.name || s.id, '平和', survivorSpriteContext(s));
                    }
                }
            } catch { /* ignore */ }
            if (publicApi && typeof publicApi.openLatestAvailable === 'function') {
                return returnToStory(() => publicApi.openLatestAvailable('web', { skipTitle: true }));
            }
            return { ok: false, reason: 'public-api-not-ready' };
        },
        onRetryPrologue: () => (typeof lastPrologueRetry === 'function' ? lastPrologueRetry() : Promise.resolve({ ok: false })),
        onReopenCreator: (opts = {}) => {
            pendingProtagonist = null;
            return protagonistCreator.open(opts);
        },
        onRecoverZeroLayer: async ({ abandonUnpublished = false } = {}) => {
            const res = await recoverZeroLayerSafe({ abandonUnpublished: abandonUnpublished === true });
            if (res && res.ok !== false) {
                resetPregenFailureGuard();
            }
            try { await campPanel.refresh({ force: true }); } catch { /* ignore */ }
            return res;
        },
        onEstablishCamp: async ({ campName, terrainNote, terrainId, terrain } = {}) => {
            const resolvedTerrain = (terrain && typeof terrain === 'object' && terrain.terrainId)
                ? terrain
                : compileInitialCampTerrain({
                    terrainId: terrainId || '',
                    campName,
                    terrainDesc: terrainNote || '',
                });
            const scope = await resolveCurrentDraftScope();
            if (scope && draftsStore && typeof draftsStore.enqueueOp === 'function') {
                await draftsStore.enqueueOp(scope, {
                    v: 1,
                    op: 'camp-establish',
                    campName,
                    terrainNote,
                    terrainId: resolvedTerrain.terrainId,
                    terrain: resolvedTerrain,
                    initialSummary: `序章寻址完成，正式在「${campName}」（${resolvedTerrain.name}）立桩建营。`,
                }, { source: 'survival-igs-hud' });
            }
            await campPanel.refresh();
            return { ok: true, terrainId: resolvedTerrain.terrainId, terrain: resolvedTerrain };
        },
        onStartCombat: (encounter) => openLocalCombatForEncounter(encounter, encounter?.kind || 'expedition'),
        onStateSynced: () => {
            try { app?.igsUi?.refreshCurrentScene?.(); } catch { /* ignore */ }
        },
    });
    // 仅给本次阅读准备名字和别名，不把幸存者注册为持久化素材。
    function getSurvivalCast(_sceneAssets, snapshot) {
        const byId = readSurvivors(snapshot);
        const lead = byId.lead;
        const characterAliases = Object.create(null);
        if (lead) characterAliases[lead.name] = leadAliases();
        for (const { id, name } of Object.values(byId)) {
            if (name && name !== lead?.name) characterAliases[name] = [id];
        }
        return { lead, characterAliases };
    }

    // 整次逻辑投影共享一份名单；仅当无指令正文出现引号时才读取档案和素材。
    function createSpeakerFallback(snap) {
        let infer;
        return text => {
            if (!infer) {
                const assets = sceneAssetsNow(getUnifiedSettingsSnapshot().bridge.sceneAssets);
                const { lead, characterAliases: aliases } = getSurvivalCast(assets, snap);
                const characters = { ...aliases, ...assets.generated?.characters, ...assets.characters };
                if (lead) for (const alias of aliases[lead.name]) {
                    if (alias !== lead.name) delete characters[alias];
                }
                const characterAliases = { ...assets.generated?.characterAliases };
                for (const map of [assets.characterAliases, aliases]) {
                    for (const [key, list] of Object.entries(map || {})) {
                        characterAliases[key] = [...(characterAliases[key] || []), ...list];
                    }
                }
                infer = createNoTagSpeakerFallback({ characters, characterAliases, leadName: lead?.name });
            }
            return infer(text);
        };
    }

    const getSourceFilter = () => peekBridge().sourceFilter;
    const zeroLayerRuntime = {
        createSpeakerFallback,
        getSourceFilter,
        logicalSource,
        secondaryLlm,
        diagnostics: zeroLayerDiagnostics,
        draftsStore,
        turnComposer,
        pendingFloorNoteQueue,
        combatOutbox,
        submitTurnHandler: options.submitTurnHandler || null,
    };
    registerZeroLayerRuntime(globalObject, zeroLayerRuntime);

    const hostAdapter = options.hostAdapter || createZeroLayerHostAdapter(globalObject, {
        logicalSource,
        secondaryLlm,
        diagnostics: zeroLayerDiagnostics,
        getSourceFilter,
        submitTurnHandler: options.submitTurnHandler || null,
    });
    const inputChannel = createInputChannel(hostAdapter);
    const illustrationMessageHost = options.illustrationMessageHost || createZeroLayerMessageHost(globalObject, {
        readWorldInfoExclude,
        logicalSource,
        diagnostics: zeroLayerDiagnostics,
        getSourceFilter,
    });

    // 禁用模块全部走 fail-closed 桩：不探测宿主、不启动轮询或写入禁用 IDB。
    const readerImageService = options.readerImageService || createReaderImageService();
    const imageBackend = options.imageBackend || createImageBackend();
    const illustrationService = options.illustrationService || createAutoIllustrationService();
    const generatedAssetStore = options.generatedAssetStore || createIndexedDbGeneratedAssetStore();
    const assetGenerationService = options.assetGenerationService || createAssetGenerationService();
    const alphaMatte = options.alphaMatte || createAlphaMatte();
    const itemCg = createItemAndCgServices();
    const imageJobLog = options.imageJobLog || createImageJobLog();
    const media = createMediaRuntime(globalObject, { generatedAssetStore });

    const state = {
        status: 'booting',
        runtimeMode: 'survival',
        config: mergeInitialConfig(options.config, legacyIgs),
        legacyIgs,
        currentScene: createSceneState(),
        lastRender: null,
        destroyed: false,
    };

    function readCachedSurvivalPreview(snapshot = null) {
        const cached = snapshot || logicalSource.getCached();
        if (cached && cachedHudPreview && cachedHudScope.sessionId === cached.sessionId
            && cachedHudScope.branchId === cached.branchId && cachedHudScope.headTurnId === cached.headTurnId) return cachedHudPreview;
        const loaded = resolveActiveSurvivalConfig();
        if (cached && cached.ok === true && loaded?.ok && loaded.config) {
            try {
                return replayJournal(cached.turns, replayConfig(loaded.config), {
                    sessionId: cached.sessionId || 'session',
                    getAbilityScore: readSurvivalAbilityScore,
                });
            } catch { /* ignore */ }
        }
        return null;
    }

    function enrichSurvivalStatusHud(hud, { speaker = '', sceneInfo = {} } = {}) {
        if (!hud || typeof hud !== 'object' || hud.enabled === false) return hud;
        const preview = readCachedSurvivalPreview();
        if (!preview) return hud;
        const cached = logicalSource.getCached();
        const unlock = getCampUnlockStatus(preview);
        const quest = deriveActiveSystemQuest(preview);
        const lead = preview.survivors?.byId?.lead || null;
        const byId = readSurvivors(cached);
        const day = preview.clock?.day || 1;
        const slotName = preview.clock?.slotName || '清晨';
        const pendingBackfill = Math.max(0, Number(cached?.pendingTableBackfillCount) || 0);
        const activeLedExp = Object.values(preview.expeditions?.byId || {}).find((e) => e && e.status === 'active' && e.mode === 'led') || null;

        const next = { ...hud, enabled: true, alwaysShow: true, showLocation: true, showLocationDetails: false };
        if (!next.character && lead?.name) {
            next.character = lead.name;
        }
        const targetName = String(speaker || next.character || lead?.name || '').trim();
        const matchedSurv = (targetName && Object.values(byId).find((s) => s && (s.name === targetName || s.id === targetName))) || lead;
        if (!next.avatar && matchedSurv) {
            try {
                const sp = spriteProvider.resolveSync(matchedSurv.name || matchedSurv.id, '平和', survivorSpriteContext(matchedSurv));
                if (sp?.url) {
                    next.avatar = sp.url;
                    next.avatarCrop = next.avatarCrop || { x: 0, y: 0, zoom: 100 };
                }
            } catch { /* ignore */ }
        }
        if (!next.emotion) {
            next.emotion = activeLedExp ? '探险指挥' : (!unlock.unlocked ? quest.tag : `第${day}天`);
        }
        const sceneLoc = String(sceneInfo?.location || '').trim();
        next.location = activeLedExp
            ? `探险·${activeLedExp.destName}`
            : (sceneLoc || (unlock.unlocked ? (preview.camp?.name || '据点') : '废土荒原'));

        // 把核心生存指标/序章进度喂进 IGS 原生状态栏进度条，同时激活 wasteland-rust 原生底板保证清晰对比度
        // 过滤普通版数值系统无用的「压力」「积分」指标（含 metrics 与 hero.metrics）
        if (next.hero && typeof next.hero === 'object') {
            const filteredHeroMetrics = filterSurvivalStatusHudMetrics(next.hero.metrics);
            next.hero = filteredHeroMetrics.length > 0
                ? { ...next.hero, metrics: filteredHeroMetrics }
                : null;
        }
        const existingMetrics = filterSurvivalStatusHudMetrics(next.metrics);
        const survMetrics = [];
        if (!unlock.unlocked) {
            const hunger = getPrologueHungerStatus(preview);
            survMetrics.push(
                { label: '口粮', percent: Math.round((hunger.rations / Math.max(1, hunger.maxRations)) * 100), display: `${hunger.rations}/${hunger.maxRations}份`, colorKey: hunger.rations <= 1 ? 'fear' : 'like' },
                { label: '同伴', percent: unlock.hasCompanion ? 100 : 0, display: `${unlock.companionCount}/1`, colorKey: 'trust' },
                { label: '根据地', percent: unlock.hasBase ? 100 : 0, display: unlock.hasBase ? '已选址' : '寻址中', colorKey: 'know' },
            );
        } else {
            const morale = Math.round(readMorale(preview.camp?.morale));
            const members = Math.max(1, Number(preview.camp?.memberCount) || 1);
            const beds = Math.max(1, Number(preview.camp?.beds) || 2);
            survMetrics.push(
                { label: '士气', percent: morale, display: `${morale}/100`, colorKey: 'like' },
                { label: '时段', percent: Math.min(100, Math.round(((Number(preview.clock?.slotIndex ?? preview.clock?.slot) || 0) + 1) * 25)), display: `第${day}天·${slotName}`, colorKey: 'know' },
                { label: '成员', percent: Math.min(100, Math.round((members / beds) * 100)), display: `${members}/${beds}人`, colorKey: 'trust' },
            );
        }
        const usedLabels = new Set(existingMetrics.map((m) => m && m.label));
        for (const m of survMetrics) {
            if (!usedLabels.has(m.label)) existingMetrics.push(m);
        }
        next.metrics = existingMetrics.slice(0, 4);
        if (!next.background || next.background === 'none') {
            next.background = 'dialog';
        }
        return next;
    }

    function eventLockText(lock) {
        const ended = lock.phase === SEGMENT_PHASES.SEGMENT_READY && segmentRunner.getState(lock.id)?.isConclusionSegment;
        const status = lock.phase === SEGMENT_PHASES.FAILED ? '已中断' : ended ? '已完结' : '进行中';
        return `${lock.title || lock.badgeLabel || '营地事件'} · ${status}`;
    }

    function resolveSurvivalInputPlaceholder() {
        const segLock = segmentRunner?.getProtagonistLockInfo?.() || null;
        if (segLock) {
            if (segLock.phase === 'viewing') {
                return `输入你的回应或做法，按 Enter 发送（也可直接点选上方选项）`;
            }
            return eventLockText(segLock);
        }
        const preview = readCachedSurvivalPreview();
        const activeLedExp = Object.values(preview?.expeditions?.byId || {}).find((e) => e && e.status === 'active' && e.mode === 'led') || null;
        if (activeLedExp) {
            return `「${activeLedExp.destName}」探险等待指挥：请输入你的决定（探查 / 搜刮 / 绕行 / 撤回）后按 Enter 发送`;
        }
        return '请输入你的行动决定后按 Enter 发送';
    }

    async function submitReaderNativeInput(rawText) {
        const text = String(rawText ?? '').trim();
        if (!text) return { ok: false, reason: 'empty-input' };
        const segLock = segmentRunner?.getProtagonistLockInfo?.() || null;
        if (segLock?.kind === 'expedition') {
            if (segmentRunner.getState(segLock.id)?.meta?.spire && segLock.phase !== SEGMENT_PHASES.VIEWING) {
                return { ok: false, reason: 'spire-story-not-viewing' };
            }
            const result = await handleImmersiveSegmentAction(segLock.id, { kind: 'custom', text });
            return { ...result, routed: 'expedition-command' };
        }
        if (segLock && segLock.phase === 'viewing') {
            const result = await handleImmersiveSegmentAction(segLock.id, { kind: 'custom', text });
            return { ...result, routed: 'event-custom' };
        }
        if (segLock) {
            const msg = eventLockText(segLock);
            try { globalObject?.toastr?.info?.(msg, '主角忙碌中'); } catch { /* ignore */ }
            return { ok: false, reason: 'protagonist-locked-by-event', lock: segLock, message: msg };
        }
        let view = null;
        try { view = await publicApi.replayCampWithDrafts(); } catch { view = null; }
        const auth = view?.ok ? (view.preview || view.authoritative) : readCachedSurvivalPreview();
        const activeLedExp = Object.values(auth?.expeditions?.byId || {}).find((e) => e && e.status === 'active' && e.mode === 'led') || null;

        if (activeLedExp?.spire || auth?.gameOver?.gameOver) return openSpireMap(view);
        if (activeLedExp) {
            const byId = auth?.survivors?.byId || {};
            const squadIds = Array.from(new Set((Array.isArray(activeLedExp.squad) && activeLedExp.squad.length ? activeLedExp.squad : ['lead']).filter(Boolean)));
            const squadMembers = squadIds.map((id) => byId[id] || { id, name: id === 'lead' ? '主角' : id, roleTitle: id === 'lead' ? '营长' : '队员' });
            const squadNames = squadMembers.map((s) => s.name || s.id).filter(Boolean);
            const expConfig = view?.config || resolveActiveSurvivalConfig().config || {};
            const expRecalled = recallChroniclesForNpc({
                mode: 'expedition',
                queryText: text,
                recentTurns: readRecentMainTurnsForRecall(null, 2),
                locationHint: activeLedExp.destName || '',
                state: auth,
                config: expConfig,
                stateChronicles: auth?.chronicles || [],
                acuTableData: readSafeAcuTablesForRecall(view?.snapshot),
                identity: tavernExclusion(),
                allowedEntityNames: [...squadNames, activeLedExp.destName || ''],
                limit: 4,
            });
            recordMemoryRecallSnapshot({
                at: Date.now(),
                mode: 'expedition',
                queryText: text.slice(0, 160),
                source: 'expedition-command',
                entries: expRecalled.entries,
                promptBlock: expRecalled.promptBlock,
                diagnostics: expRecalled.diagnostics,
            });
            const expDest = (expConfig?.destinations || []).find((d) => d.id === activeLedExp.destId)
                || listUnlockedQuestDestinations(auth).find((d) => d.id === activeLedExp.destId)
                || null;
            const cmdPayload = buildLedExpeditionCommandPrompt({
                expedition: { ...activeLedExp, squad: squadIds },
                squadMembers,
                commandText: text,
                camp: auth?.camp || {},
                clock: auth?.clock || {},
                state: auth,
                dest: expDest,
                recalledChroniclesPrompt: expRecalled.promptBlock,
            });
            const scopedBrief = formatExpeditionScopedBrief(auth, { ...activeLedExp, squad: squadIds }, expConfig);
            await campPanel.open({ primaryMode: true, tab: 'build' });
            try { app?.igsUi?.closeReader?.({ reason: 'expedition-command' }); } catch { /* ignore */ }
            void submitBackgroundExpeditionTurn({
                expId: activeLedExp.expId,
                playerText: cmdPayload.playerText,
                turnPrompts: cmdPayload.turnPrompts,
                brief: scopedBrief,
                title: `探险 · ${activeLedExp.destName}`,
            }).catch(() => {});
            return { ok: true, routed: 'expedition-command' };
        }

        try { syncSceneAssetsInjection('normal'); } catch { /* ignore */ }
        const canConcurrent = typeof globalObject?.AutoCardUpdaterAPI?.submitZeroLayerConcurrent === 'function';
        const res = await turnComposer.submitTurnQueued({
            playerText: text,
            priority: 'foreground',
            concurrent: canConcurrent,
            idleWaitMs: 180000,
        });
        if (res && res.ok !== false) {
            try {
                const updatedView = await publicApi.replayCampWithDrafts({ force: true });
                if (updatedView?.ok && updatedView.preview?.survivors?.byId) {
                    for (const s of Object.values(updatedView.preview.survivors.byId)) {
                        await spriteProvider.resolveAsync(s.name || s.id, '平和', survivorSpriteContext(s));
                    }
                }
            } catch { /* ignore */ }
            const activeMode = app?.igsUi?.getState?.()?.activeReader?.mode || 'web';
            if (publicApi && typeof publicApi.openLatestAvailable === 'function') {
                await publicApi.openLatestAvailable(activeMode === 'embedded' ? 'embedded' : 'web', { skipTitle: true }).catch(() => {});
            }
            void survivalIgsHud?.refresh?.().catch(() => {});
            void campPanel?.refresh?.().catch(() => {});
        }
        return res;
    }

    const app = {
        version: IGS_SURVIVAL_VERSION,
        runtimeMode: 'survival',
        characterDnaReaders: {
            readAssets: () => (getUnifiedSettingsSnapshot()?.bridge || {}).sceneAssets,
            readContext: () => getSillyTavernContext(globalObject),
            readClues: (names) => {
                const read = createShujukuClient(globalObject.AutoCardUpdaterAPI).readTables();
                return collectOutfitClues(read, names, read.ok === false ? [] : parseTables(read.data));
            },
        },
        statsReaders: {
            fame: () => (app.statsRuntime && typeof app.statsRuntime.fameSnapshot === 'function' ? app.statsRuntime.fameSnapshot() : []),
            investigator: () => (app.statsRuntime && typeof app.statsRuntime.investigatorSnapshot === 'function' ? app.statsRuntime.investigatorSnapshot() : null),
            npcCoc: (name) => (app.statsRuntime && typeof app.statsRuntime.npcCocSnapshot === 'function' ? app.statsRuntime.npcCocSnapshot(name) : null),
            importNpcCocText: (text) => (app.statsRuntime && typeof app.statsRuntime.importNpcCocText === 'function' ? app.statsRuntime.importNpcCocText(text) : Promise.resolve({ ok: false, reason: 'stats-runtime-missing', created: [], skipped: [] })),
            favor: () => (app.statsRuntime && typeof app.statsRuntime.favorSnapshot === 'function' ? app.statsRuntime.favorSnapshot() : []),
        },
        notifyPlayer: {
            show: (message) => (app.igsUi && typeof app.igsUi.playExternalNotify === 'function' ? app.igsUi.playExternalNotify(message) : { played: 0, reason: 'reader-closed' }),
        },
        global: globalObject,
        media,
        events,
        illustrations: illustrationService,
        generatedAssets: assetGenerationService,
        imageJobLog,
        llmCallLog,
        secondaryLlm,
        hostAdapter,
        itemImages: itemCg.itemImages,
        cgGallery: itemCg.cgGallery,
        storage: storageLike,
        presetRegistry,
        refresh,
        typeAndSend,
        generateImage,
        collectMessageImages,
        getState,
        getConfig,
        getPresetRegistry,
        getLegacyIgsSettings,
        getUnifiedSettingsSnapshot,
        saveUnifiedSettings,
        destroy,
        shutdown,
        igsUi: null,
        magicWandEntry: null,
        extensionPanel: null,
    };

    const offMediaClear = media.cache.onClear(() => {
        events.emit('igs:media-cache-cleared');
    });
    let sceneAssetsInjectionTimer = null;

    const readLogicalChatList = () => {
        const cached = logicalSource.getCached();
        if (cached && cached.ok === true) {
            const projected = toLogicalChatList(cached);
            if (projected && projected.ok === true && Array.isArray(projected.chat)) {
                return projected.chat;
            }
        }
        return resolveTavernContext()?.chat || [];
    };
    const getSurvivalProtagonist = () => readCachedSurvivalPreview()?.survivors?.byId?.lead || pendingProtagonist?.protagonist || null;
    const resolveSurvivalHeroName = () => String(getSurvivalProtagonist()?.name || '').trim() || '主角';
    const isSurvivalGhostPerson = person => isPromptExampleGhostSurvivor(person, {
        leadName: getSurvivalProtagonist()?.name, ...tavernExclusion(),
    });
    const resolveSurvivalCombatUserName = resolveSurvivalHeroName;

    const chatStore = createSurvivalChatStore({
        logicalSource,
        draftsStore,
        storage: storageLike,
        onAttributesConfirmed: owner => { scheduleStatsChanged(owner); prepareCombatProtagonist(); },
        onAttributesPending: () => app.statsRuntime?.refreshAttributeRecovery(),
        api: () => globalObject.AutoCardUpdaterAPI || null,
        chatId: () => String(illustrationMessageHost.getChatId?.() || ''),
        userName: resolveSurvivalCombatUserName,
        sourceFilter: () => peekBridge().sourceFilter,
        chat: readLogicalChatList,
    });
    const pointsFloorRecord = createPointsFloorRecord(globalObject, {
        logicalSource,
        diagnostics: zeroLayerDiagnostics,
    });
    const combatChatRecord = createCombatChatRecord(globalObject, {
        outbox: combatOutbox,
        diagnostics: zeroLayerDiagnostics,
    });
    const combatServices = options.combatServices || createCombatServices({
        global: globalObject,
        chatStore,
        storage: storageLike,
        chatRecord: combatChatRecord,
        pointsFloorRecord,
        pricing: SURVIVAL_POINTS_ECONOMY.pricing,
        getChat: readLogicalChatList,
        send: (text, sendOptions) => typeAndSend(text, sendOptions),
        request: (prompt, llm) => secondaryLlm.request(prompt, {
            ...(llm && typeof llm === 'object' ? llm : {}),
            presetName: readSecondaryPresetName(),
            leaseKey: (llm && llm.leaseKey) || 'combat',
        }),
        retryDelays: [],
        getReaderSettings: () => (getUnifiedSettingsSnapshot() || {}).readerSettings || {},
        getAutoIllustration: () => ({
            ...normalizeAutoIllustrationSettings(peekBridge().autoIllustration),
            llm: { source: 'tavern', presetName: readSecondaryPresetName() },
        }),
        getSourceFilter: () => peekBridge().sourceFilter,
        getChatId: () => (typeof illustrationMessageHost.getChatId === 'function' ? illustrationMessageHost.getChatId() : ''),
        getUserName: resolveSurvivalCombatUserName,
        getWallet: () => (app.statsRuntime && typeof app.statsRuntime.walletMoney === 'function' ? app.statsRuntime.walletMoney() : 0),
        getCurrency: () => null,
        readLore: names => readSurvivalCombatLore(illustrationMessageHost, names),
        readGenerationMaterials: createCombatGenerationMaterials(globalObject),
        readStoryContext: createCombatStoryContext(globalObject, {
            runtimeMode: 'survival',
            getUserPersona: () => survivalStatsProfile(getSurvivalProtagonist()),
            resolveWorldInfo: createImageWorldInfoSource(globalObject, { readExclude: readWorldInfoExclude }),
        }),
        readFloor: (id) => illustrationMessageHost.readFloor(id),
        writeFloor: (id, text, floor, writeOptions) => illustrationMessageHost.writeFloor(id, text, floor, writeOptions),
        buildMode: () => (typeof app.statsRuntime?.buildPolicy === 'function'
            ? app.statsRuntime.buildPolicy() : { ready: false, reason: 'stats-build-policy-waiting' }),
        traitNamesOf: (name) => (app.statsRuntime && typeof app.statsRuntime.traitNamesOf === 'function' ? app.statsRuntime.traitNamesOf(name) : null),
        getChallengeSnapshot: () => (app.statsRuntime && typeof app.statsRuntime.challengeSnapshot === 'function' ? app.statsRuntime.challengeSnapshot() : null),
    });
    app.combatServices = combatServices;

    const hasPublishedSurvivalCombatBase = () => {
        const cached = logicalSource.getCached();
        if (!cached || cached.ok !== true || !Array.isArray(cached.turns) || !cached.turns.length) return false;
        try {
            const read = chatStore.get().journalTables.read({ kinds: ['profile'] });
            return Boolean(read?.ok && Array.isArray(read.published?.profile) && read.published.profile.length > 0);
        } catch {
            return false;
        }
    };
    const prepareCombatProtagonist = () => {
        if (state.destroyed || !startupReady || !hasPublishedSurvivalCombatBase()) return;
        if (typeof combatServices.prepareProtagonist === 'function') combatServices.prepareProtagonist();
    };
    const syncCombat = () => {
        if (state.destroyed || !startupReady) return;
        combatServices.syncRegex();
        if (!hasPublishedSurvivalCombatBase()) return;
        combatServices.refreshGrowth();
        prepareCombatProtagonist();
    };
    state.combatSettingsOff = events.on('igs:legacy-settings-updated', syncCombat);
    state.combatFloorOff = typeof illustrationMessageHost.onImageFloorReady === 'function' && typeof combatServices.autoPrepare === 'function'
        ? illustrationMessageHost.onImageFloorReady((floor) => {
            if (state.destroyed || !startupReady || !hasPublishedSurvivalCombatBase()) return;
            combatServices.refreshGrowth();
            prepareCombatProtagonist();
            if (!isEventSegmentFloor(floor)) combatServices.autoPrepare(floor);
            if (typeof combatServices.autoGrowth === 'function') combatServices.autoGrowth(floor);
        })
        : null;

    app.igsUi = options.igsUi || createIgsReaderHost({
        global: globalObject,
        survivalBgCache,
        getSurvivalCast,
        reprojectMessage: (msg, nextSourceFilter) => {
            if (!msg || msg.isLogical !== true || typeof msg.body !== 'string') return msg;
            const snap = logicalSource.getCached();
            const infer = createSpeakerFallback(snap);
            if (msg.isOpeningSeed) {
                return toOpeningSeedView({ ...(snap || {}), ok: true, currentBody: msg.body }, infer, nextSourceFilter) || msg;
            }
            return toLogicalMessageView(msg, msg.ordinal, infer, nextSourceFilter) || msg;
        },
        survivalSpriteResolve: survivalSpriteResolverFn,
        statsLookup: () => (app.statsRuntime && typeof app.statsRuntime.metricsLookup === 'function' ? app.statsRuntime.metricsLookup() : null),
        statsCocSkill: (skill) => (app.statsRuntime && typeof app.statsRuntime.cocSkillOf === 'function' ? app.statsRuntime.cocSkillOf(skill) : null),
        statsIsCoc: () => !!(app.statsRuntime && typeof app.statsRuntime.investigatorSnapshot === 'function' && app.statsRuntime.investigatorSnapshot()),
        statsAbilities: (name) => (app.statsRuntime && typeof app.statsRuntime.abilitiesOf === 'function' ? app.statsRuntime.abilitiesOf(name) : null),
        traitNamesOf: (name) => (app.statsRuntime && typeof app.statsRuntime.traitNamesOf === 'function' ? app.statsRuntime.traitNamesOf(name) : null),
        statsFavorOverview: () => {
            const overview = app.statsRuntime && typeof app.statsRuntime.favorOverview === 'function' ? app.statsRuntime.favorOverview() : null;
            if (!overview || !Array.isArray(overview.people)) return overview;
            const filtered = overview.people.filter(p => !isSurvivalGhostPerson(p));
            return filtered.length === overview.people.length ? overview : { ...overview, people: filtered };
        },
        statsProtagonistLookup: () => (app.statsRuntime && typeof app.statsRuntime.protagonistLookup === 'function' ? app.statsRuntime.protagonistLookup() : null),
        statsProtagonistBlock: () => (app.statsRuntime && typeof app.statsRuntime.protagonistBlock === 'function' ? app.statsRuntime.protagonistBlock() : null),
        onStatsUpdated: (handler) => events.on('igs:stats-updated', handler),
        isStatsEnabled: () => {
            const snap = getUnifiedSettingsSnapshot() || {};
            return Boolean(snap.bridge && snap.bridge.stats && snap.bridge.stats.enabled === true);
        },
        statsChat: () => (app.statsRuntime ? app.statsRuntime.chatStatus() : null),
        statsArchive: () => (app.statsRuntime ? app.statsRuntime.archive() : null),
        statsStorageReport: () => (app.statsRuntime ? app.statsRuntime.storageReport() : '数值系统未加载（总开关关闭或未初始化）'),
        statsMappings: (overridesByFingerprint) => {
            const api = globalObject.AutoCardUpdaterAPI;
            const currencyName = app.statsRuntime?.archive()?.currency?.name || '';
            return api ? describeStatMappings(createShujukuClient(api).readTables(), overridesByFingerprint || {}, { currencyName }) : null;
        },
        statsDice: (raw, ctx) => (app.statsRuntime ? app.statsRuntime.resolveDice(raw, ctx) : null),
        statsDiceChance: (raw) => (app.statsRuntime ? app.statsRuntime.diceChance(raw) : null),
        statsNotices: () => {
            const snap = getUnifiedSettingsSnapshot() || {};
            if (snap.bridge?.stats?.enabled !== true) return [];
            return app.statsRuntime ? app.statsRuntime.notices() : [];
        },
        statsNoticeAction: (id, action) => (app.statsRuntime ? app.statsRuntime.noticeAction(id, action) : { ok: false, reason: 'stats-runtime-missing' }),
        statsDiagnose: (messageId) => (app.statsRuntime ? app.statsRuntime.diagnose(messageId) : ''),
        statsOp: (kind, op, name, payload) => {
            const rt = app.statsRuntime;
            if (!rt) return { ok: false, reason: 'stats-runtime-missing' };
            if (kind === 'sheet') return rt.sheetOp(op, name, payload);
            if (kind === 'skill') return rt.skillOp(op, name, payload);
            if (kind === 'hero') return rt.heroOp(op, name, payload);
            if (kind === 'relation') return rt.relationOp(op, name, payload);
            if (kind === 'npc') {
                if (op === 'policy') return rt.setNpcPolicy(payload?.policy ?? name);
                if (op === 'choice') return rt.setNpcChoice(name, payload?.choice ?? null);
                return { ok: false, reason: 'stats-op-unknown' };
            }
            if ((kind === 'currency' || kind === 'hero-init') && op === 'retry') return rt.retryCurrency();
            if (kind === 'attrs') {
                const owner = chatStore.get();
                if (payload?.chatId !== owner.chatId || payload?.ownerGeneration !== owner.generation || typeof payload?.expectedRevision !== 'string')
                    return { ok: false, reason: 'request-stale' };
                const heroName = resolveSurvivalHeroName();
                if (!payload?.role) {
                    return Promise.resolve(owner.attributeAccess.editHero(heroName, payload?.scores, {
                        expectedRevision: payload.expectedRevision,
                        uncapped: payload.uncapped === true,
                        signal: payload.signal,
                        shouldStart: () => !state.destroyed && chatStore.get() === owner,
                    })).then((written) => (written && written.ok === true ? { ok: true } : { ok: false, reason: (written && written.reason) || 'stats-hero-edit-failed' }),
                        () => ({ ok: false, reason: 'stats-hero-edit-failed' }));
                }
                const value = { className: String(payload && payload.className || ''), role: payload && payload.role, scores: payload && payload.scores };
                return Promise.resolve(combatServices.writeManualInit(heroName, value, { replace: true, expectedRevision: payload.expectedRevision,
                    signal: payload.signal, shouldStart: () => !state.destroyed && chatStore.get() === owner }))
                    .then((written) => (written && written.ok === true ? { ok: true } : { ok: false, reason: (written && written.reason) || 'combat-init-write-failed' }),
                        () => ({ ok: false, reason: 'combat-init-write-failed' }));
            }
            if (kind === 'generate') return rt.generateSheets(name ? [name] : null);
            if (kind === 'backfill') return rt.runBackfill();
            if (kind === 'backup') return rt.dropBackup();
            return { ok: false, reason: 'stats-op-unknown' };
        },
        statsCoc: (kind, payload) => {
            const rt = app.statsRuntime;
            if (kind === 'sheet') return rt && typeof rt.cocSheet === 'function' ? rt.cocSheet() : null;
            if (kind === 'mode') return rt && typeof rt.cocMode === 'function' ? rt.cocMode() : 'daily';
            if (kind === 'live') return rt && typeof rt.cocLive === 'function' ? rt.cocLive() : null;
            if (kind === 'npc') return rt && typeof rt.npcCocModel === 'function' ? rt.npcCocModel() : null;
            if (!rt || typeof rt.applyCocSheet !== 'function') return { ok: false, reason: 'stats-runtime-missing' };
            if (kind === 'npcApply') return rt.applyNpcCoc(payload && payload.name, payload && payload.sheet);
            if (kind === 'npcClear') return rt.clearNpcCoc(payload);
            if (kind === 'npcGenerate') return rt.generateNpcCoc(payload);
            if (kind === 'setMode') return rt.setCocMode(payload);
            return kind === 'clear' ? rt.clearCocSheet() : rt.applyCocSheet(payload);
        },
        statsChatAction: (kind, payload) => {
            if (!app.statsRuntime) return { ok: false, reason: 'stats-runtime-missing' };
            if (kind === 'mode') return app.statsRuntime.setBuildMode(payload && payload.mode);
            if (kind !== 'enable') return app.statsRuntime.disableForChat();
            if (payload && Object.hasOwn(payload, 'build')) {
                const built = buildInitialState(payload.build, { worldview: payload.worldview });
                if (!built.ok) return { ok: false, reason: built.reason };
                return app.statsRuntime.enableForChat({ initial: built.state, skillAttributes: built.summary.attributes });
            }
            return app.statsRuntime.enableForChat();
        },
        media,
        version: app.version,
        presetRegistry,
        random: options.random,
        getIllustrationSource: (messageId) => illustrationMessageHost.readFloor(messageId),
        getIllustrationUrl: () => featureDisabledAsync({ url: '' }),
        illustrations: illustrationService,
        isIllustrationEnabled: () => false,
        onIllustrationUpdated: (handler) => events.on(ILLUSTRATION_UPDATED_EVENT, handler),
        onIllustrationProgress: (handler) => events.on(ILLUSTRATION_PROGRESS_EVENT, handler),
        onImageActivity: (handler) => events.on(IMAGE_ACTIVITY_EVENT, handler),
        generatedAssets: assetGenerationService,
        storyOutfits: null,
        imageEditBackend: imageBackend,
        alphaMatte,
        onGeneratedAssetUpdated: (handler) => events.on(GENERATED_ASSET_UPDATED_EVENT, handler),
        onSettingsUpdated: (handler) => events.on('igs:legacy-settings-updated', handler),
        itemImages: itemCg.itemImages,
        cgGallery: itemCg.cgGallery,
        onItemImageUpdated: itemCg.onItemImageUpdated,
        requestMoodClassification({ system, user }, llmSettings) {
            return secondaryLlm.request({ system, user }, {
                ...(llmSettings && typeof llmSettings === 'object' ? llmSettings : {}),
                presetName: readSecondaryPresetName(),
                leaseKey: 'mood',
            });
        },
        requestSecondaryText({ system, user }, llmSettings) {
            return secondaryLlm.request({ system, user }, {
                ...(llmSettings && typeof llmSettings === 'object' ? llmSettings : {}),
                presetName: readSecondaryPresetName(),
                leaseKey: 'reader',
            });
        },
        readCardWorldbook: (names) => (typeof illustrationMessageHost.readCardWorldbook === 'function'
            ? illustrationMessageHost.readCardWorldbook(names) : []),
        getCurrentChatId: () => (typeof illustrationMessageHost.getChatId === 'function' ? illustrationMessageHost.getChatId() : ''),
        readTtsFloor: id => illustrationMessageHost.readFloor?.(id),
        onTtsFloorReady: handler => illustrationMessageHost.onImageFloorReady?.(id => handler(illustrationMessageHost.readFloor(id))),
        onTtsFloorInvalidated: handler => {
            const offs = ['CHAT_CHANGED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED'].map(name => illustrationMessageHost.on(name, handler));
            offs.push(illustrationMessageHost.on('GENERATION_STARTED', (type, params, dryRun) => {
                if (dryRun !== true && type !== 'quiet' && type !== 'impersonate') handler();
            }));
            return () => offs.forEach(off => off?.());
        },
        imageJobLog,
        llmCallLog,
        getUnifiedSettings: getUnifiedSettingsSnapshot,
        getSettingsRevision: () => state.settingsRevision || 0,
        saveUnifiedSettings,
        typeAndSend: submitReaderNativeInput,
        isEventSegmentFloor,
        onInterceptReaderInput: async (text) => {
            const ov = survivalIgsHud?.getEventStageOverlay?.();
            if (ov && (ov.mode === 'opening' || ov.mode === 'segment') && typeof ov.onSubmitAction === 'function') {
                await ov.onSubmitAction({
                    kind: 'custom',
                    choiceId: 'custom',
                    label: String(text || '').trim().slice(0, 24),
                    desc: '',
                    text: String(text || '').trim(),
                });
                return { handled: true };
            }
            return { handled: false };
        },
        onReaderPageChanged: ({ isLastPage, messageId } = {}) => {
            survivalAudioController?.refresh();
            survivalIgsHud?.setReaderLastPage?.(Boolean(isLastPage), { messageId });
        },
        enrichStatusHud: enrichSurvivalStatusHud,
        resolveInputPlaceholder: resolveSurvivalInputPlaceholder,
        gamePointsRounds: () => [],
        mahjongPointsRounds: () => [],
        getCombatSession: () => combatServices.getSession(),
        getChallengeHistory: () => (typeof combatServices.challengeHistory === 'function' ? combatServices.challengeHistory() : null),
        getChallengeQuota: (messageId) => (typeof combatServices.challengePromptQuota === 'function' ? combatServices.challengePromptQuota(messageId) : null),
        getIntimateGate: () => null,
        isIntimatePrepared: () => false,
        getCombatLedger: () => combatServices.getLedger(),
        ensureCombatTables: () => combatServices.ensureTables(),
        writeCombatManualInit: (name, manual, writeOptions) => Promise.resolve(combatServices.writeManualInit(name, manual, writeOptions)).then((written) => {
            if (written && written.ok === true) { try { app.statsRuntime?.refreshBuildAsk?.(); } catch { /* */ } }
            return written;
        }),
        statsBuildMode: () => (app.statsRuntime && typeof app.statsRuntime.getBuildMode === 'function' ? app.statsRuntime.getBuildMode() : null),
        statsBuildEntry: () => Boolean(app.statsRuntime && app.statsRuntime.isActive() && app.statsRuntime.getBuildMode() === 'manual'),
        getCombatBuildCandidates: () => combatServices.buildCandidates(Object.keys((app.statsRuntime && app.statsRuntime.getState() && app.statsRuntime.getState().characters) || {})),
        generateCombatDeckProfile: (name, profileOptions) => combatServices.generateDeckProfile(name, profileOptions),
        inspectCombatGenerationMaterials: (input) => combatServices.inspectGenerationMaterials(input),
        regenerateCombatDeck: (name) => combatServices.regenerateDeck(name),
        respecCombatClass: (name) => combatServices.respecClass(name),
        ascendCombatClass: (name) => combatServices.ascendClass(name),
        drawCombatTrait: (name) => combatServices.drawTrait(name),
        pickCombatTrait: (name) => combatServices.pickTrait(name),
        unlockCombatTraitSlot: () => combatServices.unlockTraitSlot(),
        inscribeCombatRelic: (opts) => combatServices.inscribeRelic(opts),
        drawCombatCard: (opts) => combatServices.drawCard(opts),
        upgradeCombatCard: (opts) => combatServices.upgradeCard(opts),
        flipCombatCard: (opts) => combatServices.flipCard(opts),
        pickCombatCard: (opts) => combatServices.pickCard(opts),
        setCombatGear: (characterId, gearId, equip, slotIndex) => {
            const ledgerImpl = combatServices?.getLedger?.();
            if (!ledgerImpl || typeof ledgerImpl.setGear !== 'function') {
                return Promise.resolve({ ok: false, reason: 'combat-generate-unavailable' });
            }
            return ledgerImpl.setGear(characterId, gearId, equip === true, slotIndex);
        },
        useCombatInventoryItem: (itemRef) => useSurvivalInventoryItem(itemRef),
        getCombatHeroInventory: () => readSurvivalHeroInventory(),
        setCombatHeroGear: (gearId, equip, slotIndex) => setSurvivalHeroGear(gearId, equip, slotIndex),
        sellCombatHeroItem: (kind, id, count) => sellSurvivalHeroItem(kind, id, count),
        combatPricing: SURVIVAL_POINTS_ECONOMY.pricing,
        setCombatAllyTier: (name, tier) => combatServices.setAllyTier(name, tier),
        getCombatGrowth: () => combatServices.getGrowth(),
        getCombatCheckReplay: (messageId, body) => {
            let own = null;
            try { own = typeof app.statsRuntime?.checkReplayFor === 'function' ? app.statsRuntime.checkReplayFor(messageId, body) : null; } catch { own = null; }
            return own && own.ok === true ? own : (typeof combatServices.checkReplayFor === 'function' ? combatServices.checkReplayFor(messageId, body) : null);
        },
        onCombatGrowthUpdated: (handler) => combatServices.onGrowthUpdated(handler),
        refreshCombatGrowth: () => combatServices.refreshGrowth(),
        retryCombatGrowth: () => combatServices.retryGrowth(),
        getCombatProtagonist: () => (typeof combatServices.getProtagonist === 'function' ? combatServices.getProtagonist() : null),
        retryCombatProtagonist: (input = {}) => (typeof combatServices.prepareProtagonist === 'function'
            ? combatServices.prepareProtagonist({ ...input, manual: true }) : Promise.resolve({ ok: false, reason: 'combat-generate-unavailable' })),
        onCombatProtagonistUpdated: (handler) => (typeof combatServices.onProtagonistUpdated === 'function' ? combatServices.onProtagonistUpdated(handler) : () => {}),
        zeroLayerMode: true,
        runtimeMode: 'survival',
        resumeReply: null,
        setInputText(text) {
            return typeof hostAdapter.setInputText === 'function' ? hostAdapter.setInputText(text) : { ok: false, reason: 'missing-input-api' };
        },
        fillEmptyInputText(text, fillOptions) {
            return typeof hostAdapter.fillEmptyInputText === 'function' ? hostAdapter.fillEmptyInputText(text, fillOptions) : { ok: false, reason: 'missing-readable-input' };
        },
        reopenReader(mode) {
            return returnToStory(() => publicApi && typeof publicApi.openLatestAvailable === 'function'
                ? publicApi.openLatestAvailable(mode)
                : { ok: false, reason: 'public-api-not-ready' });
        },
        getAdjacentMessage: hasAdjacentMessageCapability() ? resolveAdjacentMessage : null,
        isUserFloor: (messageId) => Boolean(hostAdapter && typeof hostAdapter.isUserFloor === 'function' && hostAdapter.isUserFloor(messageId)),
        jumpToMessage,
        listTurns: hasAdjacentMessageCapability() ? listReaderTurns : null,
        openViewerFromMessage(messageId, mode, openOptions = {}) {
            if (!publicApi || typeof publicApi.openViewerFromMessage !== 'function') {
                return { ok: false, reason: 'public-api-not-ready', messageId, mode, openOptions };
            }
            return publicApi.openViewerFromMessage(messageId, mode, openOptions);
        },
        collectMessageImages: () => featureDisabledAsync({ images: [] }),
        fetchLlmModels: () => featureDisabledAsync({ models: [] }),
        fetchImageModels: () => featureDisabledAsync({ models: [] }),
        testImageApi: () => featureDisabledAsync(),
        regenerateImage: () => featureDisabledAsync(),
        saveImage: () => featureDisabledAsync(),
        getCurrentMessage: () => hostAdapter.getCurrentMessage(),
        resolveEmbeddedMessageElement: (doc) => resolveZeroLayerCarrierFloor(doc),
        defaultRecordTheme: 'dark',
        readHeroBio: () => {
            const lead = readSurvivors()?.lead;
            if (!lead) return '';
            return String(lead.profileSummary || lead.bio || lead.appearance || '').trim();
        },
        resolveSurvivalFallbackProfile: (person) => {
            if (!person || !String(person.name || '').trim()) return null;
            const preview = readCachedSurvivalPreview();
            const seed = preview?.startConfig?.seed || 'default';
            return buildSurvivorRelationshipProfile({
                id: String(person.id || person.name).trim(),
                name: String(person.name).trim(),
                roleTitle: String(person.role || '').trim(),
                appearance: String(person.description || '').trim(),
                status: 'wild',
            }, { seed });
        },
        isSurvivalGhostPerson,
        getSurvivalPeople: () => {
            const preview = readCachedSurvivalPreview();
            const byId = readSurvivors();
            if (!byId || typeof byId !== 'object') return [];
            const seed = preview?.startConfig?.seed || 'default';
            const list = Object.values(byId)
                .filter(s => s && s.name && !isPromptExampleGhostSurvivor(s))
                .map((s) => buildSurvivorRelationshipProfile(s, { seed }))
                .filter(Boolean);
            list.sort((a, b) => Number(b.isLead) - Number(a.isLead));
            return list;
        },
        onReaderClosed: ({ mode }) => {
            if (mode !== 'embedded') readerEvent = null;
            survivalAudioController?.refresh();
            if (state.destroyed || pendingProtagonist) return;
            if (!mode || mode === 'embedded') return;
            const cached = logicalSource.getCached();
            if (!cached || cached.ok !== true || !Array.isArray(cached.turns) || cached.turns.length < 1) return;
            const d = globalObject && globalObject.document;
            if (!resolveZeroLayerCarrierFloor(d)) return;
            if (embeddedDockTimer) clearTimer(embeddedDockTimer);
            embeddedDockTimer = setTimer(() => {
                embeddedDockTimer = null;
                if (state.destroyed || pendingProtagonist) return;
                const latest = logicalSource.getCached();
                if (!latest || latest.ok !== true || !Array.isArray(latest.turns) || latest.turns.length < 1) return;
                if (isReaderCurrentlyOpen()) return;
                if (!resolveZeroLayerCarrierFloor(globalObject && globalObject.document)) return;
                void publicApi?.openLatestAvailable?.('embedded', { skipTitle: true })?.catch?.(() => {});
            }, 0);
            embeddedDockTimer?.unref?.();
        },
    });

    survivalAudioController = createSurvivalAudioController({
        global: globalObject,
        getCampState: () => campPanel.getState?.(),
        getPreview: () => cachedHudPreview,
        getStory: () => {
            const content = app.igsUi?.getState?.()?.activeReader?.snapshot?.content;
            return { weather: content?.sceneWeather, time: content?.sceneTime, location: content?.sceneLocation,
                mood: content?.fx?.bgmMood || content?.statusEmotion };
        },
    });
    publicApi = createPublicApi(app);
    publicApi.audioController = survivalAudioController;
    publicApi.runtimeMode = 'survival';
    publicApi.secondaryLlm = secondaryLlm;
    publicApi.llmCallLog = llmCallLog;
    publicApi.logicalSource = logicalSource;
    publicApi.zeroLayerDiagnostics = zeroLayerDiagnostics;
    publicApi.hostAdapter = hostAdapter;
    publicApi.messageHost = illustrationMessageHost;
    publicApi.combatChatRecord = combatChatRecord;
    publicApi.draftsStore = draftsStore;
    publicApi.chatStore = chatStore;
    publicApi.combatServices = combatServices;
    publicApi.saveUnifiedSettings = saveUnifiedSettings;
    publicApi.journalTables = () => chatStore.get().journalTables;
    publicApi.pendingFloorNoteQueue = pendingFloorNoteQueue;
    publicApi.worldClockSync = worldClockSync;
    publicApi.segmentRunner = segmentRunner;
    publicApi.turnComposer = turnComposer;
    publicApi.turnInputBar = turnInputBar;
    publicApi.slotGuard = slotGuard;
    publicApi.explorationStatus = explorationStatus;
    publicApi.campPanel = campPanel;
    publicApi.openCampPanel = (opts = {}) => campPanel.open(opts);
    publicApi.openCampMain = (opts = {}) => campPanel.open({ primaryMode: true, ...opts });
    publicApi.closeCampPanel = () => campPanel.close();
    publicApi.toggleCampPanel = (opts = {}) => campPanel.toggle(opts);
    publicApi.openEmbeddedFloor = (opts = {}) => (typeof publicApi.openLatestAvailable === 'function'
        ? publicApi.openLatestAvailable('embedded', { skipTitle: true, ...opts })
        : Promise.resolve({ ok: false, reason: 'public-api-not-ready' }));
    publicApi.submitReaderInput = submitReaderNativeInput;
    publicApi.protagonistCreator = protagonistCreator;
    publicApi.openProtagonistCreator = (opts = {}) => protagonistCreator.open(opts);
    publicApi.prepareBootReadiness = (opts = {}) => welcomePanel.prepareBeforeOpen(opts);
    publicApi.isBootPreloadReady = () => welcomePanel.isBootPreloadReady();
    publicApi.openWelcome = (opts = {}) => {
        welcomeChecked = true;
        const epoch = welcomeChatEpoch;
        const snap = logicalSource.getCached();
        const cached = entryView && (!entryView.ok || (snap?.ok && entryView.scope.sessionId === snap.sessionId
            && entryView.scope.branchId === snap.branchId && entryView.scope.headTurnId === (snap.headTurnId ?? null)));
        const result = welcomePanel.open(opts, cached ? forEntry(entryView) : null);
        if (!cached && !state.destroyed) {
            void Promise.resolve(result).then(() => readEntryView()).then(view => {
                if (!state.destroyed && epoch === welcomeChatEpoch) welcomePanel.setEntry(view);
            });
        }
        return result;
    };
    publicApi.survivalIgsHud = survivalIgsHud;
    publicApi.survivalCombatHost = survivalCombatHost;
    publicApi.localCombatModal = survivalCombatHost;
    publicApi.openLocalCombat = (encounter, kind = 'expedition') => openLocalCombatForEncounter(encounter, kind);
    publicApi.survivorNpcChat = survivorNpcChat;
    publicApi.spriteCache = spriteCache;
    publicApi.survivalBgCache = survivalBgCache;
    publicApi.spriteProvider = spriteProvider;
    publicApi.spriteKits = spriteKits;
    publicApi.spriteEditor = spriteEditor;
    publicApi.openSpriteEditor = (opts = {}) => spriteEditor.open(opts);
    publicApi.combatOutbox = combatOutbox;
    publicApi.expeditionPanel = expeditionPanel;
    publicApi.spirePanel = spirePanel;
    publicApi.radioPanel = radioPanel;
    publicApi.openRadioCall = callId => radioPanel.openCall(callId);
    publicApi.openSpireMap = openSpireMap;
    publicApi.openExpeditionPanel = async (opts = {}) => {
        const view = await publicApi.replayCampWithDrafts(opts);
        if (view.preview?.gameOver?.gameOver || (view.preview?.expeditions?.byId && activeSpire(view.preview))) return openSpireMap(view);
        return expeditionPanel.open(opts);
    };
    publicApi.segmentRunner = segmentRunner;
    publicApi.pregenerateImmersiveCampEvent = pregenerateImmersiveCampEvent;
    publicApi.openImmersiveCampEvent = openImmersiveCampEvent;
    publicApi.retryImmersiveCampEvent = retryImmersiveCampEvent;
    publicApi.forceResolveImmersiveCampEvent = forceResolveImmersiveCampEvent;
    publicApi.abandonImmersiveCampEvent = abandonImmersiveCampEvent;
    publicApi.submitBackgroundExpeditionTurn = submitBackgroundExpeditionTurn;
    publicApi.getExpeditionRuntime = getExpeditionRuntime;
    publicApi.retryBackgroundExpeditionTurn = retryBackgroundExpeditionTurn;
    publicApi.fallbackSettleExpedition = fallbackSettleExpedition;
    publicApi.buildSurvivorSkillCharacter = (survivor) => buildSurvivorSkillCharacter(survivor);
    publicApi.campEdicts = CAMP_EDICTS;
    publicApi.getPendingRaids = async () => {
        const view = await publicApi.replayCampWithDrafts();
        if (!view || !view.ok) return { ok: false, reason: view?.reason || 'replay-failed', raids: [] };
        return { ok: true, raids: listPendingRaids(view.preview) };
    };
    publicApi.buildRaidEncounter = async (raidId) => {
        const view = await publicApi.replayCampWithDrafts();
        if (!view || !view.ok) return { ok: false, reason: view?.reason || 'replay-failed', encounter: null };
        const raid = view.preview?.raids?.byId?.[raidId] || null;
        if (!raid) return { ok: false, reason: 'raid-not-found', encounter: null };
        return { ok: true, raid, encounter: buildRaidCombatEncounter(view.preview, raid, view.config) };
    };
    publicApi.joinSurvivorNarrative = async (survivorsStateOverride = null) => {
        const api = globalObject && globalObject.AutoCardUpdaterAPI;
        const readTableFn = () => {
            if (api?.zeroLayer && typeof api.zeroLayer.readTable === 'function') {
                return api.zeroLayer.readTable({ version: 1 });
            }
            if (api && typeof api.exportTableAsJson === 'function') {
                const raw = api.exportTableAsJson();
                return raw ? { ok: true, value: typeof raw === 'string' ? JSON.parse(raw) : raw } : { ok: true, value: {} };
            }
            return { ok: false, error: { code: 'read-table-api-unavailable' } };
        };
        let targetState = survivorsStateOverride;
        if (!targetState) {
            const view = await publicApi.replayCampWithDrafts();
            targetState = view.ok ? view.preview.survivors : { byId: {} };
        }
        return joinSurvivorNarrativeTable(targetState, readTableFn, tavernExclusion());
    };
    publicApi.reportRuntimeFault = (reason) => slotGuard.markFault(reason);
    publicApi.clearRuntimeFault = () => slotGuard.clearFault();
    publicApi.loadSurvivalConfig = (cardOverride = null) => resolveActiveSurvivalConfig(cardOverride);
    publicApi.replayJournal = (config = null, handlers = {}) => {
        const snap = logicalSource.getCached();
        if (!snap || snap.ok !== true) return { ok: false, reason: snap?.reason || 'logical-source-not-ready' };
        const effectiveConfig = config != null
            ? config
            : (resolveActiveSurvivalConfig().config || {});
        return {
            ok: true,
            state: replayJournal(snap.turns, replayConfig(effectiveConfig), {
                sessionId: snap.sessionId || 'session',
                getAbilityScore: readSurvivalAbilityScore,
                ...(handlers && typeof handlers === 'object' ? handlers : {}),
            }),
        };
    };
    // 欢迎页只复用当前聊天的回放结论，不在渲染或按钮刷新时遍历存档。
    let entryView = null;
    publicApi.replayCampWithDrafts = async (opts = {}) => {
        const epoch = welcomeChatEpoch;
        const view = await replayCamp(opts).catch(error => ({ ok: false, reason: error?.message || 'replay-failed' }));
        if (epoch !== welcomeChatEpoch || state.destroyed) return { ok: false, reason: 'scope-changed' };
        if (!opts.config && !opts.cardOverride && view.reason !== 'request-stale') {
            entryView = {
                ok: view.ok, scope: view.scope, campUnlocked: view.campUnlocked, reason: view.reason,
                pendingReadError: view.pendingReadError,
            };
        }
        return view;
    };

    async function replayCamp({ config = null, cardOverride = null, handlers = {}, force = false }) {
        const epoch = welcomeChatEpoch;
        const cached = !force ? logicalSource.getCached() : null;
        const snap = cached && cached.ok === true ? cached : await logicalSource.read({ force: Boolean(force) });
        if (!snap || snap.ok !== true) {
            return { ok: false, reason: snap?.reason || 'logical-source-not-ready', snapshot: snap || null };
        }
        let resolvedConfig = config;
        let configDiagnostic = null;
        if (!resolvedConfig) {
            const loaded = resolveActiveSurvivalConfig(cardOverride);
            if (!loaded.ok) {
                return {
                    ok: false,
                    reason: loaded.reason || 'survival-config-unavailable',
                    diagnostic: loaded.diagnostic || null,
                    errors: loaded.errors || [],
                    snapshot: snap,
                };
            }
            resolvedConfig = loaded.config;
            configDiagnostic = loaded.diagnostic || null;
        }
        // 在本次枚举和读取中记录失败，保留其余草稿和已发布回合，不重复访问存储。
        let pendingReadError = null;
        function noteReadError({ reason }) {
            pendingReadError ??= { reason, count: 0 };
            pendingReadError.count++;
        }
        const pending = await collectPendingDraftsForSnapshot({
            async listScopes() {
                try {
                    return await draftsStore.listScopes(noteReadError);
                } catch {
                    noteReadError({ reason: 'draft-list-failed' });
                    return [];
                }
            },
            async load(scope) {
                let loaded;
                try {
                    loaded = await draftsStore.load(scope);
                } catch { /* 与存储层返回读取失败一致，跳过本条 */ }
                if (loaded?.ok && Array.isArray(loaded.draft?.items)) return loaded;
                noteReadError({ reason: loaded?.reason || 'draft-read-failed' });
                return { ok: false };
            },
        }, snap);
        if (epoch !== welcomeChatEpoch || state.destroyed) return { ok: false, reason: 'scope-changed' };
        if (!pending.ok) noteReadError({ reason: pending.reason || 'draft-read-failed' });
        const pendingItems = pending.ok ? pending.items : [];
        const pendingOps = pendingItems.map((item) => item.op);
        const replayed = replayWithPendingDrafts(snap.turns, pendingOps, replayConfig(resolvedConfig), {
            sessionId: snap.sessionId || 'session',
            getAbilityScore: readSurvivalAbilityScore,
            ...(handlers && typeof handlers === 'object' ? handlers : {}),
        });
        cachedHudPreview = replayed.preview;
        cachedHudScope = { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId };
        return {
            ok: true,
            config: resolvedConfig,
            diagnostic: configDiagnostic,
            scope: {
                sessionId: snap.sessionId,
                branchId: snap.branchId,
                headTurnId: snap.headTurnId ?? null,
            },
            snapshot: snap,
            ...(pendingReadError && { pendingReadError }),
            pendingItems,
            pendingOps,
            authoritative: replayed.authoritative,
            preview: replayed.preview,
            campUnlocked: getCampUnlockStatus(replayed.preview || replayed.authoritative).unlocked,
            pendingAccepted: replayed.pendingAccepted,
            pendingRejected: replayed.pendingRejected,
        };
    }
    publicApi.setPendingFloorNoteQueue = (queue) => {
        zeroLayerRuntime.pendingFloorNoteQueue = queue && typeof queue.enqueue === 'function' ? queue : null;
    };
    publicApi.setCombatOutbox = (outbox) => {
        zeroLayerRuntime.combatOutbox = outbox || null;
        combatChatRecord.setOutbox(outbox || null);
    };
    publicApi.setTurnSubmitHandler = (handler) => {
        zeroLayerRuntime.submitTurnHandler = typeof handler === 'function' ? handler : null;
        if (typeof hostAdapter.setSubmitTurnHandler === 'function') hostAdapter.setSubmitTurnHandler(handler);
    };
    publicApi.getLastMemoryRecall = () => lastMemoryRecallSnapshot;
    publicApi.eventDirector = campEventDirector;
    publicApi.regionDirector = regionDirector;
    publicApi.parseRegionClueBodyTags = parseRegionClueBodyTags;

    let lastObservedTurnCount = -1;
    let autoHealInFlight = false;
    let autoEnteredScopeKey = null;
    let autoEnterInFlight = false;
    let autoEnterRetryTimer = null;
    let embeddedDockTimer = null;
    const attemptedAutoHealKeys = new Set();
    let welcomeChecked = false;

    // 只有入口需要区分“确无营地”和“草稿未读全”；已确认建营时仍可继续。
    function forEntry(view) {
        if (view?.ok && !view.campUnlocked && view.pendingReadError) {
            return { ok: false, reason: view.pendingReadError.reason };
        }
        return typeof view?.ok === 'boolean' ? view : { ok: false, reason: 'replay-failed' };
    }

    async function readEntryView(force = false) {
        try {
            return forEntry(await publicApi.replayCampWithDrafts({ force }));
        } catch (error) {
            return { ok: false, reason: error?.message || 'replay-failed' };
        }
    }

    async function continueFromWelcome(retry) {
        const epoch = welcomeChatEpoch;
        const view = retry ? await readEntryView(true) : forEntry(entryView);
        if (state.destroyed || epoch !== welcomeChatEpoch) return;
        if (view?.ok && view.campUnlocked) {
            const opened = await publicApi.openCampMain();
            if (opened?.ok || campPanel.getState?.()?.open) return { ok: true };
            if (epoch === welcomeChatEpoch) welcomePanel.setEntry(opened);
            return;
        }
        if (view?.ok && (view.preview?.started || view.preview?.protagonist)) {
            return publicApi.openLatestAvailable('web', { skipTitle: true });
        }
        welcomePanel.setEntry(view);
    }

    function showEntryFailure(view) {
        if (state.destroyed || options.autoEnterSurvivalUi === false || noChatOpen(globalObject)
            || globalObject.__IGS_SURVIVAL_LOADER__?.loading || globalObject.__IGS_SURVIVAL_BOOT_UI__?.isDismissed?.()) return;
        welcomeChecked = true;
        welcomePanel.open({}, { ok: false, reason: view?.reason || 'storage-read-failed' });
    }

    function resolveZeroLayerCarrierFloor(doc) {
        if (!doc || typeof doc.querySelector !== 'function') return null;
        const floor = doc.querySelector('#chat .mes[mesid="0"]')
            || doc.querySelector('#chat .mes[data-mesid="0"]')
            || doc.querySelector('#chat .mes:not([is_user="true"])')
            || null;
        if (!floor || !floor.querySelector('.mes_text')) return null;
        return floor;
    }

    function isReaderCurrentlyOpen() {
        try {
            const active = app?.igsUi?.getState?.()?.activeReader;
            if (active) return true;
        } catch { /* ignore */ }
        const ov = globalObject?.document?.getElementById?.('igs-overlay');
        if (!ov) return false;
        return ov.style?.display !== 'none' && (ov.offsetWidth > 0 || ov.classList?.contains?.('open') || ov.classList?.contains?.('igs-mode-embedded'));
    }

    function clearAutoEnterRetry() {
        if (autoEnterRetryTimer) {
            clearTimer(autoEnterRetryTimer);
            autoEnterRetryTimer = null;
        }
    }

    const maybeAutoEnterSurvivalIgs = async (snap) => {
        if (state.destroyed || autoEnterInFlight || globalObject.__IGS_SURVIVAL_LOADER__?.loading) return;
        if (!snap?.ok || !Array.isArray(snap.turns)) return;
        const scopeKey = `${snap.sessionId || ''}|${snap.branchId || ''}`;
        const autoEnter = options.autoEnterSurvivalUi !== false && !pendingProtagonist;
        if (welcomeChecked && (!autoEnter || autoEnteredScopeKey === scopeKey)) return;
        const epoch = welcomeChatEpoch;
        autoEnterInFlight = true;
        try {
            // 欢迎页和自动回营共享同一次判定；零层尚无已发布回合时也要检查草稿。
            const view = await readEntryView();
            if (state.destroyed || epoch !== welcomeChatEpoch) return;
            if (!view.ok) {
                if (view.reason !== 'request-stale') showEntryFailure(view);
                return;
            }
            if (!welcomeChecked) {
                welcomeChecked = true;
                welcomePanel.autoOpen(view, Boolean(pendingProtagonist || protagonistCreator.getState?.().open));
            }
            if (!autoEnter || pendingProtagonist || welcomePanel.getState().open) return;
            if (!view.campUnlocked && !snap.turns.length) {
                autoEnteredScopeKey = null;
                if (isReaderCurrentlyOpen()) app?.igsUi?.closeReader?.({ silent: true });
                campPanel.close();
                return;
            }
            if (isReaderCurrentlyOpen() || campPanel.getState?.()?.open) {
                autoEnteredScopeKey = scopeKey;
                return;
            }
            if (view.preview?.gameOver?.gameOver) {
                autoEnteredScopeKey = scopeKey;
                return await openSpireMap(view);
            }
            for (const s of Object.values(view.preview?.survivors?.byId || {})) {
                void spriteProvider.resolveAsync(s.name || s.id, '平和', survivorSpriteContext(s)).catch(() => {});
            }
            const hasCarrier = Boolean(resolveZeroLayerCarrierFloor(globalObject.document));
            // 据点不依赖开场白楼层，内嵌阅读器无法挂载也不能阻断恢复。
            if (view.campUnlocked) {
                if (hasCarrier && snap.turns.length) {
                    await publicApi.openLatestAvailable('embedded', { skipTitle: true }).catch(() => {});
                }
                if (state.destroyed || epoch !== welcomeChatEpoch || pendingProtagonist) return;
                await campPanel.open({ primaryMode: true });
            } else {
                openPrologueWhenReady();
            }
            if (epoch === welcomeChatEpoch) autoEnteredScopeKey = scopeKey;
        } catch (error) {
            if (epoch === welcomeChatEpoch) showEntryFailure({ reason: error?.message });
        } finally {
            if (epoch === welcomeChatEpoch) autoEnterInFlight = false;
        }
    };

    function openPrologueWhenReady(attempt = 0) {
        if (state.destroyed || pendingProtagonist || isReaderCurrentlyOpen() || campPanel.getState?.()?.open) return;
        if (options.forceAutoEnter === true || resolveZeroLayerCarrierFloor(globalObject.document)) {
            void publicApi.openLatestAvailable('web', { skipTitle: true }).catch(() => {});
        } else if (globalObject.document?.querySelector?.('#chat') && attempt < 4) {
            clearAutoEnterRetry();
            autoEnterRetryTimer = setTimer(() => openPrologueWhenReady(attempt + 1), [150, 350, 700, 1200][attempt]);
            autoEnterRetryTimer?.unref?.();
        }
    }

    const maybeAutoHealRecovery = (snap) => {
        if (state.destroyed || autoHealInFlight) return;
        if (turnComposer && typeof turnComposer.isSubmitting === 'function' && turnComposer.isSubmitting()) return;
        if (!snap || snap.ok !== true || snap.status !== 'recovery-required') return;
        const api = globalObject && globalObject.AutoCardUpdaterAPI;
        if (!api || (typeof api.recoverZeroLayer !== 'function' && typeof api.zeroLayer?.recover !== 'function')) return;
        const healKey = `${snap.sessionId || ''}|${snap.branchId || ''}|${snap.revision ?? ''}`;
        if (attemptedAutoHealKeys.has(healKey)) return;
        attemptedAutoHealKeys.add(healKey);
        autoHealInFlight = true;
        void recoverZeroLayerSafe({ abandonUnpublished: true })
            .then(async (res) => {
                if (state.destroyed) return;
                if (res && res.ok !== false && (res.action === 'abandoned' || res.action === 'settled')) {
                    try { await campPanel.refresh({ force: true }); } catch { /* ignore */ }
                    try { await survivalIgsHud.refresh?.(); } catch { /* ignore */ }
                    try {
                        const msg = res.action === 'settled'
                            ? '已自动补完上次中断的零层回合结算'
                            : '已自动清理上次中断的未保存零层回合，可继续操作';
                        globalObject?.toastr?.info?.(msg, '零层自动恢复');
                    } catch { /* ignore */ }
                }
            })
            .catch(() => {})
            .finally(() => { autoHealInFlight = false; });
    };
    let lastObservedHeadTurnId = null;
    const processedRegionClueTurnKeys = new Set();

    async function ingestPublishedRegionClueTags(snap) {
        if (state.destroyed || !snap || snap.ok !== true || !Array.isArray(snap.turns) || !snap.turns.length) return 0;
        const latestTurn = snap.turns[snap.turns.length - 1];
        if (!latestTurn || !latestTurn.turnId || !latestTurn.body) return 0;
        const turnKey = `${snap.sessionId || ''}|${snap.branchId || ''}|${latestTurn.turnId}`;
        if (processedRegionClueTurnKeys.has(turnKey)) return 0;
        if (!/\[surv:region-clue\|/i.test(String(latestTurn.body))) return 0;
        processedRegionClueTurnKeys.add(turnKey);

        const loaded = resolveActiveSurvivalConfig();
        const cfg = loaded?.ok && loaded.config ? loaded.config : {};
        const liveState = readCachedSurvivalPreview()
            || (loaded?.ok && loaded.config ? replayJournal(snap.turns, replayConfig(loaded.config), { sessionId: snap.sessionId || 'session' }) : null);
        const ops = parseRegionClueBodyTags(latestTurn.body, { state: liveState, config: cfg });
        if (!ops.length || !draftsStore || typeof draftsStore.enqueueOp !== 'function') return 0;

        const scope = { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId ?? null };
        let added = 0;
        for (const op of ops) {
            const enq = await draftsStore.enqueueOp(scope, op, { source: 'body-region-clue' }).catch(() => null);
            if (enq && enq.ok !== false) added += 1;
        }
        if (added > 0) {
            void campPanel?.refresh?.().catch(() => {});
            void expeditionPanel?.refresh?.().catch(() => {});
            void survivalIgsHud?.refresh?.().catch(() => {});
        }
        return added;
    }

    ensureZeroLayerInputTransformRegistered();
    const offLogicalSource = logicalSource.subscribe((ev) => {
        if (!state.destroyed) {
            ensureZeroLayerInputTransformRegistered();
            events.emit('igs:logical-source-updated', ev);
            const snap = ev?.snapshot?.ok === true ? ev.snapshot : (ev?.ok === true ? ev : null);
            if (snap && snap.status === 'recovery-required') {
                maybeAutoHealRecovery(snap);
            }
            if (snap && Array.isArray(snap.turns)) {
                // 假流式配合：流式生成/preparing/busy 期间绝不提前消费半截文本或触发阅读器重载，待 status === 'published' 后一次性加载
                const isPublished = !snap.status || snap.status === 'published';
                if (isPublished) {
                    const count = snap.turns.length;
                    if (snap.headTurnId && snap.headTurnId !== lastObservedHeadTurnId) {
                        lastObservedHeadTurnId = snap.headTurnId;
                        resetPregenFailureGuard();
                    }
                    void reconcileNativePackedBatches(snap).catch(() => {});
                    void combatOutbox.acknowledgePublishedReports?.(snap.turns).catch(() => {});
                    void ingestPublishedRegionClueTags(snap).catch(() => {});
                    if (lastObservedTurnCount >= 0 && count > lastObservedTurnCount && !pendingProtagonist) {
                        const ov = globalObject?.document?.getElementById?.('igs-overlay');
                        const isEmbedded = Boolean(ov && (ov.classList?.contains?.('igs-mode-embedded') || ov.classList?.contains?.('igs-embedded-overlay')));
                        const overlayOpen = Boolean(ov && ov.style?.display !== 'none' && (ov.offsetWidth > 0 || ov.classList?.contains?.('open') || isEmbedded));
                        const campOpen = Boolean(campPanel.getState?.()?.open);
                        if (!readerEvent && !campOpen && overlayOpen && publicApi && typeof publicApi.openLatestAvailable === 'function') {
                            void publicApi.openLatestAvailable(isEmbedded ? 'embedded' : 'web', { skipTitle: true }).catch(() => {});
                        }
                    }
                    lastObservedTurnCount = count;
                    maybeAutoEnterSurvivalIgs(snap);
                }
            }
        }
    });
    const probeInitialSnapshotAndAutoEnter = (attempt = 0) => {
        if (state.destroyed) return;
        const epoch = welcomeChatEpoch;
        ensureZeroLayerInputTransformRegistered();
        void logicalSource.read().then((snap) => {
            if (state.destroyed || epoch !== welcomeChatEpoch) return;
            if (snap && snap.ok === true) {
                if (snap.status === 'recovery-required') maybeAutoHealRecovery(snap);
                if (Array.isArray(snap.turns)) {
                    lastObservedTurnCount = snap.turns.length;
                    maybeAutoEnterSurvivalIgs(snap);
                }
                void campPanel.refresh?.().catch(() => {});
                void survivalIgsHud.refresh?.().catch(() => {});
                return;
            }
            const hasChatRoot = Boolean(globalObject?.document?.querySelector?.('#chat'));
            if (snap?.reason === 'storage-read-failed' || snap?.reason === 'corrupt-data') {
                showEntryFailure(snap);
                return;
            }
            if (hasChatRoot && attempt < 10) {
                clearAutoEnterRetry();
                autoEnterRetryTimer = setTimer(() => {
                    autoEnterRetryTimer = null;
                    probeInitialSnapshotAndAutoEnter(attempt + 1);
                }, attempt < 4 ? 400 : 900);
                autoEnterRetryTimer?.unref?.();
            } else if (hasChatRoot) showEntryFailure(snap);
        }).catch(error => {
            if (epoch === welcomeChatEpoch) showEntryFailure({ reason: error?.message });
        });
    };
    probeInitialSnapshotAndAutoEnter(0);
    if (options.autoAttachExplorationPill === true && globalObject?.document?.body) {
        explorationStatus.mount();
    }
    if (options.autoAttachCampLauncher === true && globalObject?.document?.body) {
        campPanel.mountLauncher();
    }
    const openLatestAny = publicApi.openLatestAvailable;
    const openLatestQuiet = (mode, opts) => {
        if (noChatOpen(globalObject)) {
            notifyOpenFailure(globalObject, 'no-chat');
            return Promise.resolve({ ok: false, reason: 'no-chat', notified: true });
        }
        const effectiveMode = typeof mode === 'string' && mode.trim() ? mode : 'web';
        const effectiveOpts = {
            skipTitle: true,
            ...(opts && typeof opts === 'object' ? opts : {}),
        };
        return openLatestAny(effectiveMode, effectiveOpts);
    };
    publicApi.openLatestAvailable = (mode, opts) => Promise.resolve()
        .then(() => openLatestQuiet(mode, opts))
        .then((result) => {
            if (result && result.ok === false) {
                if (!result.notified) notifyOpenFailure(globalObject, result.reason);
            } else {
                const cached = logicalSource.getCached();
                if (cached && cached.ok === true && cached.headTurnId) {
                    explorationStatus.markRead(cached.headTurnId);
                }
            }
            return result;
        }, (error) => {
            slotGuard.markFault(error && error.message || String(error));
            notifyOpenFailure(globalObject, error && error.message || String(error));
            throw error;
        });

    setCombatTerminologyTheme('wasteland');
    attachPublicApi(globalObject, publicApi);
    if (options.autoPrefetchSurvivalBg !== false) {
        survivalBgCache.schedulePrefetch();
    }

    app.magicWandEntry = options.magicWandEntry || createMagicWandEntry({
        ...(options.magicWandEntryOptions || {}),
        global: globalObject,
        media,
        version: app.version,
        label: '末日求生 · IGS 生存版',
        open: (mode) => openLatestQuiet(mode),
        resolveMode: () => {
            const snapshot = publicApi.getUnifiedSettings({});
            return snapshot && (snapshot.readerMode || snapshot.bridge && snapshot.bridge.openMode) || 'web';
        },
    });
    app.extensionPanel = options.extensionPanel || createExtensionPanel({
        global: globalObject,
        label: '末日求生 · IGS 生存版',
        openSettings: () => publicApi.openSettings({}),
        openReader: () => returnToStory(() => publicApi.openLatestAvailable()),
        getEntryConfig: () => resolveEntryConfig(),
        setEntryConfig: (next) => saveEntryConfig(next),
    });

    function resolveEntryConfig() {
        const snapshot = publicApi.getUnifiedSettings({});
        const entry = snapshot && snapshot.bridge && snapshot.bridge.entry;
        return { magic: !entry || entry.magic !== false };
    }
    function saveEntryConfig(next) {
        const cfg = { magic: next.magic !== false };
        if (typeof saveUnifiedSettings === 'function') {
            saveUnifiedSettings({ bridge: { entry: cfg } });
        }
        applyEntryConfig(cfg);
    }
    function applyEntryConfig(cfg) {
        const entry = cfg || resolveEntryConfig();
        if (entry.magic) app.magicWandEntry.attach();
        else if (typeof app.magicWandEntry.destroy === 'function') app.magicWandEntry.destroy();
    }
    if (options.autoAttachMagicWand !== false) {
        applyEntryConfig(resolveEntryConfig());
        if (app.extensionPanel && typeof app.extensionPanel.attach === 'function') {
            app.extensionPanel.attach();
        }
    }

    runStatsPromptMigration();
    runSentencePagingMigration();

    function runStatsPromptMigration() {
        const bridge = { ...state.legacyIgs?.bridge, ...state.config };
        const rawStats = bridge.stats;
        if (!rawStats || typeof rawStats !== 'object') return;
        const planned = migratePersistedStatsPrompts(rawStats);
        if (!planned.changed) return;
        const saved = saveUnifiedSettings({ bridge: { stats: planned.stats } });
        state.statsPromptMigration = saved.ok ? { ok: true } : { ok: false, reason: saved.reason };
    }

    function runSentencePagingMigration() {
        const persistedBridge = state.legacyIgs?.bridge;
        let hasStoredBridge = Boolean(persistedBridge && typeof persistedBridge === 'object' && Object.keys(persistedBridge).length > 0);
        if (!hasStoredBridge && storageLike && typeof storageLike.getItem === 'function') {
            try { hasStoredBridge = storageLike.getItem(LEGACY_VN_KEYS.bridge) != null; } catch { hasStoredBridge = false; }
        }
        if (!hasStoredBridge) return;
        const bridge = { ...persistedBridge, ...state.config };
        const planned = resolveSentencePagingMigration(bridge);
        if (!planned.needsOverride) return;
        const saved = saveUnifiedSettings({
            bridge: {
                sentencePaging: planned.sentencePaging,
                dialogueSentencePaging: planned.dialogueSentencePaging,
                sentencePagingMigrationVersion: planned.sentencePagingMigrationVersion,
            },
            silent: true,
        });
        state.sentencePagingMigration = saved.ok ? { ok: true } : { ok: false, reason: saved.reason };
    }

    state.status = 'ready';
    scheduleSceneAssetsInjection(SCENE_ASSETS_INJECTION_INITIAL_DELAY_MS, 1);
    attachChatChangedReinjection();
    attachMetaDigestSync();

    const statsWorldInfo = createImageWorldInfoSource(globalObject, { readExclude: readWorldInfoExclude });
    const PERSONA_FLOORS = 20;
    const stripNotes = (text) => String(text || '').replace(/<!--[\s\S]*?-->/g, '').trim();
    const aliasGroupOf = (name) => {
        const aliases = (peekBridge().sceneAssets || {}).characterAliases || {};
        const group = new Set([name, ...(Array.isArray(aliases[name]) ? aliases[name] : [])]);
        for (const [key, list] of Object.entries(aliases)) if (Array.isArray(list) && list.includes(name)) [key, ...list].forEach((n) => group.add(n));
        return [...group].map((n) => String(n || '').trim()).filter(n => n && !isSurvivalGhostPerson(n));
    };
    const recentParagraphs = (c, words) => {
        const list = (c && Array.isArray(c.chat) ? c.chat : []).filter((m) => m && !m.is_system && typeof m.mes === 'string').slice(-PERSONA_FLOORS);
        const out = [];
        for (const m of list) {
            for (const para of m.mes.replace(/\[igs-[^\]]*\]/g, '').replace(/<[^>]+>/g, '').split(/\n+/)) {
                const text = para.trim();
                if (text && words.some((w) => w.length >= 2 && text.includes(w))) out.push(text);
            }
        }
        return out.join('\n');
    };
    const describeStatsPeople = async (names) => {
        const c = resolveTavernContext();
        const cards = (c && Array.isArray(c.characters)) ? c.characters : [];
        const out = [];
        const { lead: activeLead } = readSurvivors();
        for (const name of names) {
            if (name === '主角' || (activeLead?.name && name === activeLead.name)) {
                const own = survivalStatsProfile(activeLead);
                out.push({ name, summary: own, own, world: '' });
                continue;
            }
            if (isSurvivalGhostPerson(name)) continue;
            const words = aliasGroupOf(name);
            const card = cards.find((ch) => ch && words.includes(ch.name));
            let own = card ? stripNotes([card.description, card.personality].filter(Boolean).join('\n')) : '';
            let world = '';
            const errors = [];
            try {
                const wi = await statsWorldInfo({ description: words.join(' ') });
                if (wi && wi.ok && wi.text) world = stripNotes(wi.text);
                else if (wi && !wi.ok) errors.push(wi.reason || 'WORLDINFO_RESOLVE_FAILED');
            } catch { errors.push('WORLDINFO_RESOLVE_THREW'); }
            try {
                const named = await readWorldInfoByNames(globalObject, words, readWorldInfoExclude());
                for (const raw of named.entries || []) {
                    const part = stripNotes(raw);
                    if (!part) continue;
                    if (world.includes(part)) world = world.split(part).join('').trim();
                    if (!own.includes(part)) own = `${own}\n${part}`.trim();
                }
                if (named.reason) errors.push(named.reason);
            } catch { errors.push('WORLDINFO_BY_NAME_THREW'); }
            let summary = [own, world].filter(Boolean).join('\n');
            let from = summary ? 'card' : '';
            if (!summary) { summary = recentParagraphs(c, words); own = summary; from = summary ? 'floors' : ''; }
            out.push({ name, summary, own, world, from, ...(errors.length ? { errors } : {}) });
        }
        return out;
    };

    const statsTraitCodexStore = createTraitCodexStore(() => storageLike, writeCheckedStorage);
    const statsWorldRoles = createWorldRoles({
        lookup: async (name) => {
            const wi = await statsWorldInfo({ description: name });
            if (!wi || !wi.ok) return null;
            return typeof wi.text === 'string' && wi.text.includes(name);
        },
    });

    let queuedStatsOwner = null;
    const scheduleStatsChanged = (owner = chatStore.get()) => {
        if (state.destroyed || queuedStatsOwner === owner) return;
        queuedStatsOwner = owner;
        Promise.resolve().then(() => {
            if (queuedStatsOwner !== owner) return;
            queuedStatsOwner = null;
            try {
                if (state.destroyed || chatStore.get() !== owner) return;
                const Ctor = globalObject.CustomEvent || globalThis.CustomEvent;
                if (typeof globalObject.dispatchEvent !== 'function' || typeof Ctor !== 'function') return;
                globalObject.dispatchEvent(new Ctor('igs:stats-changed', { detail: { reason: 'ledger' } }));
            } catch { /* ignore */ }
        });
    };

    const readStatsLlm = () => ({
        source: 'openai',
        presetName: readSecondaryPresetName(),
    });
    const statsModelRoute = createModelRouteIdentity({
        getContext: resolveTavernContext,
        readConfig: () => ({ llm: readStatsLlm() }),
    });

    const survivalStatsIdentity = { runtimeMode: 'survival', getSurvivalProtagonist, isSurvivalGhostPerson };
    const statsRuntime = createStatsRuntime({
        ...survivalStatsIdentity,
        getContext: resolveTavernContext,
        getUserName: resolveSurvivalHeroName,
        originStats: () => null,
        userCharacter: resolveSurvivalHeroName,
        characterAliases: () => {
            const raw = (peekBridge().sceneAssets || {}).characterAliases || {};
            const out = {};
            for (const [k, list] of Object.entries(raw)) {
                if (isSurvivalGhostPerson(k)) continue;
                const cleanList = Array.isArray(list) ? list.filter((n) => !isSurvivalGhostPerson(n)) : [];
                out[k] = cleanList;
            }
            return out;
        },
        isNsfw: () => false,
        moodGroups: () => (peekBridge().sceneAssets || {}).moodGroups || null,
        sourceFilter: () => peekBridge().sourceFilter,
        worldRoles: statsWorldRoles,
        readSettings: () => ((getUnifiedSettingsSnapshot() || {}).bridge || {}).stats,
        getPushClient: () => (globalObject.AutoCardUpdaterAPI ? createShujukuClient(globalObject.AutoCardUpdaterAPI) : null),
        isBackground: () => isBackgroundGenerationActive(),
        generationIdentity: () => chatStore.get(),
        generationRoute: statsModelRoute.get,
        getBackgroundRequest: () => (prompt, task = {}) => secondaryLlm.request(prompt, {
            presetName: readSecondaryPresetName(),
            leaseKey: task.leaseKey || 'stats',
            ...(task.max_tokens ? { max_tokens: task.max_tokens } : {}),
            ...(task.signal && { signal: task.signal }),
            ...(typeof task.shouldStart === 'function' && { shouldStart: task.shouldStart }),
            ...(typeof task.onSlow === 'function' && { onSlow: task.onSlow }),
            ...(typeof task.onRetry === 'function' && { onRetry: task.onRetry }),
        }),
        describePeople: describeStatsPeople,
        readSheetContext: createStatsSheetContext(globalObject, { ...survivalStatsIdentity, resolveWorldInfo: statsWorldInfo, aliasesOf: aliasGroupOf }),
        plotSetting: () => '',
        tablePeople: () => {
            if (!globalObject.AutoCardUpdaterAPI) return [];
            const read = createShujukuClient(globalObject.AutoCardUpdaterAPI).readTables();
            if (!read || read.ok === false) return [];
            const hudTables = resolveStatusHudPicks(((getUnifiedSettingsSnapshot() || {}).readerSettings || {}).statusHud, read);
            const roster = buildRelationshipModel(read, { runtimeMode: 'survival', skipPerson: isSurvivalGhostPerson });
            return [...new Set([...roster.people, ...buildFavorOverviewModel(read, hudTables).people]
                .filter(p => !roster.excluded?.has(p.name) && !isSurvivalGhostPerson(p)).map(p => p.name))];
        },
        attributeAccess: () => chatStore.get().attributeAccess,
        combatSource: () => (typeof combatServices.lifeSource === 'function' ? combatServices.lifeSource() : null),
        statsTables: () => chatStore.get().statsAccess,
        // 设计第 5 节：生存版不注入 inventory，剧情货币和背包由营地资源承担。
        currencyInventory: () => null,
        currencyEditStorage: storageLike,
        pointsExchange: () => combatServices.points?.() || null,
        combatPrompt: (type) => {
            const readerSettings = (getUnifiedSettingsSnapshot() || {}).readerSettings;
            if (!combatExpansionEnabled(readerSettings)) return null;
            let check = null;
            try { check = typeof combatServices.checkPromptInput === 'function' ? combatServices.checkPromptInput(type) : null; } catch { check = null; }
            let party = null;
            const promptContext = collectPromptContext(buildPromptTavernContext(), { document: globalObject.document });
            if (!findPendingCombatReport(promptContext.history, { generationType: type, inputText: promptContext.inputText })) {
                try { party = typeof combatServices.partyPromptInput === 'function' ? combatServices.partyPromptInput(type) : null; } catch { party = null; }
            }
            let quota = null;
            try { quota = typeof combatServices.challengePromptQuota === 'function' ? combatServices.challengePromptQuota(undefined, type) : null; } catch { quota = null; }
            const ruleSettings = { ...readerSettings, ...combatPromptExtras(readerSettings, type, quota) };
            return { enabled: true, check, party, rule: { settings: ruleSettings, rulePrompt: asCombatRulePrompt(readerSettings) } };
        },
        combatEnabled: () => combatExpansionEnabled((getUnifiedSettingsSnapshot() || {}).readerSettings),
        traitCodexStore: statsTraitCodexStore,
        worldviewOf: () => resolveWorldview(((getUnifiedSettingsSnapshot() || {}).bridge || {}).sceneAssets),
        resumeReply: null,
        onCheck: ({ detail }) => { try { app.igsUi && typeof app.igsUi.playStatsCheck === 'function' && app.igsUi.playStatsCheck(detail); } catch { /* */ } },
        onNotices: () => { try { app.igsUi && typeof app.igsUi.syncStatsNotices === 'function' && app.igsUi.syncStatsNotices(); } catch { /* */ } },
        onBuildPolicyChange: prepareCombatProtagonist,
        onChange: (statsState, entry) => {
            scheduleStatsChanged();
            events.emit('igs:stats-updated', { state: statsState, entry });
            if (!entry) return;
            const hudLabel = normalizeStatsSettings(((getUnifiedSettingsSnapshot() || {}).bridge || {}).stats).hudLabel;
            const fx = statsFxOf(entry, { hudLabel });
            if (!fx) return;
            events.emit('igs:stats-fx', { messageId: entry.messageId, swipeId: entry.swipeId, ...fx });
            const notice = app.igsUi && app.igsUi.showImageNotice;
            if (typeof notice === 'function') {
                const snap = getUnifiedSettingsSnapshot() || {};
                const hudOn = normalizeStatusHudSettings((snap.readerSettings || {}).statusHud).enabled;
                for (const line of statsNoticeLines(hudOn ? fx : { ...fx, growth: [] })) {
                    try { notice.call(app.igsUi, 'info', line); } catch { /* */ }
                }
            }
        },
    });
    app.statsRuntime = statsRuntime;

    state.statsSettingsOff = events.on('igs:legacy-settings-updated', () => {
        if (state.destroyed || !startupReady) return;
        statsRuntime.sync();
        prepareCombatProtagonist();
    });
    state.combatProtagonistOff = combatServices.onProtagonistUpdated((value) => {
        if (value?.status === 'ready') scheduleStatsChanged();
    });
    state.statsFxOff = events.on('igs:stats-fx', (fx) => {
        try { app.igsUi && typeof app.igsUi.playStatsFeedback === 'function' && app.igsUi.playStatsFeedback(fx); } catch { /* */ }
    });

    const runSystemsCheck = () => {
        if (state.destroyed || !startupReady) return;
        statsRuntime.sync();
        syncCombat();
    };

    if (startupDelayMs === 0) {
        runSystemsCheck();
    } else {
        const token = ++startupToken;
        startupTimer = setTimer(() => {
            startupTimer = null;
            if (state.destroyed || token !== startupToken) return;
            startupReady = true;
            runSystemsCheck();
        }, startupDelayMs);
        startupTimer?.unref?.();
    }

    globalObject.document?.documentElement.classList.add('igs-survival-active');
    events.emit('igs:ready', publicApi);
    return publicApi;

    async function refresh(context = {}) {
        ensureAlive();
        const message = context.message
            || await resolveContextMessage(context.messageId)
            || await hostAdapter.getCurrentMessage();
        const textScene = context.textScene || parseSceneText(getMessageText(message), {
            messageId: message && message.id,
            textFilterPreset: resolvePresetInput(context, 'textFilterPreset', 'text-filter-preset', state.config.textFilterPreset),
            textFormatPreset: resolvePresetInput(context, 'textFormatPreset', 'text-format-preset', state.config.textFormatPreset),
            sceneRegexPreset: resolvePresetInput(context, 'sceneRegexPreset', 'scene-regex-preset', state.config.sceneRegexPreset),
        });
        const sameTurn = Boolean(state.currentScene && message && state.currentScene.messageId === message.id);
        const previousScene = sameTurn
            ? state.currentScene
            : (state.currentScene ? { ...state.currentScene, speaker: '', dialogue: '', text: '' } : undefined);
        const scene = resolveScene({
            ...context,
            previousScene,
            textScene,
        });
        const visualMode = resolveVisualMode(scene, context.visualSettings || state.config.visual || {});
        const renderedScene = createSceneState({ ...scene, visualMode });
        const renderResult = renderer.render(renderedScene, {
            mode: context.mode,
            viewerMode: context.viewerMode,
            visualSettings: context.visualSettings || state.config.visual || {},
            readerSettings: context.readerSettings,
            layoutSettings: context.layoutSettings,
            viewport: context.viewport || getViewport(globalObject),
            isMobile: context.isMobile,
            legacyIgs: state.legacyIgs,
            systemMessages: context.systemMessages,
            choiceState: context.choiceState,
        });
        state.currentScene = renderedScene;
        state.lastRender = renderResult;
        events.emit('igs:scene', renderedScene);
        return { ok: true, scene: renderedScene, render: renderResult };
    }

    async function typeAndSend(text, sendOptions) {
        ensureAlive();
        return inputChannel.typeAndSend(text, sendOptions);
    }

    function generateImage() {
        return featureDisabledAsync();
    }

    async function collectMessageImages() {
        return featureDisabledAsync({ images: [] });
    }

    function getConfig() {
        return state.config;
    }

    function getState() {
        return {
            status: state.status,
            runtimeMode: state.runtimeMode,
            startupStatus: state.destroyed ? 'destroyed' : (startupReady ? 'ready' : 'buffering'),
            config: state.config,
            legacyIgs: state.legacyIgs,
            presets: presetRegistry.snapshot(),
            currentScene: state.currentScene,
            lastRender: state.lastRender,
            destroyed: state.destroyed,
            igsUi: app.igsUi ? app.igsUi.getState() : null,
            magicWandEntry: app.magicWandEntry && typeof app.magicWandEntry.getState === 'function'
                ? app.magicWandEntry.getState()
                : null,
        };
    }

    function getPresetRegistry() { return presetRegistry; }
    function getLegacyIgsSettings() { return cloneData(state.legacyIgs); }

    function getUnifiedSettingsSnapshot(input = {}) {
        const modeKey = input && typeof input === 'object' ? input.mode : input;
        const revision = state.settingsRevision || 0;
        if (unifiedCache && unifiedCache.revision === revision && unifiedCache.modeKey === modeKey
            && unifiedCache.legacy === state.legacyIgs && unifiedCache.config === state.config) return unifiedCache.value;
        const value = buildUnifiedSettingsSnapshot(input);
        unifiedCache = { revision, modeKey, legacy: state.legacyIgs, config: state.config, value };
        return value;
    }

    function buildUnifiedSettingsSnapshot(input) {
        const bridge = {
            ...(state.legacyIgs && state.legacyIgs.bridge || {}),
            ...(state.config || {}),
        };
        // 生存版资料/人际关系页默认使用深色主题，不继承同源普通版 IGS 遗留的浅色 cream 主题；
        // 仅当玩家在生存版中手动切换过配色（survivalThemeExplicit）后保留其选择。
        if (!bridge.survivalThemeExplicit) {
            bridge.settingsTheme = 'dark';
        }
        const paging = resolveSentencePagingMigration(bridge);
        bridge.sentencePaging = paging.sentencePaging;
        bridge.dialogueSentencePaging = paging.dialogueSentencePaging;
        bridge.sentencePagingMigrationVersion = paging.sentencePagingMigrationVersion;
        const readerMode = resolveLegacyReaderMode(
            input && typeof input === 'object' ? input.mode : input,
            state.legacyIgs && state.legacyIgs.displayMode,
            bridge,
        );
        const readerSettingsByMode = state.legacyIgs && state.legacyIgs.readerSettingsByMode || {};
        const hasKeys = (obj) => obj && typeof obj === 'object' && Object.keys(obj).length > 0;
        const baseReaderSettings = hasKeys(readerSettingsByMode.default) ? readerSettingsByMode.default
            : hasKeys(readerSettingsByMode.pc) ? readerSettingsByMode.pc
            : hasKeys(readerSettingsByMode.mobile) ? readerSettingsByMode.mobile
            : state.legacyIgs.readerSettings || {};
        const rawSceneAssets = bridge.sceneAssets && typeof bridge.sceneAssets === 'object' && !Array.isArray(bridge.sceneAssets)
            ? bridge.sceneAssets
            : {};
        const survivalWorldviewExplicit = rawSceneAssets._survivalWorldviewManual === true;
        const survivalDialogSkinExplicit = baseReaderSettings._survivalDialogSkinManual === true;
        const survivalSpriteScaleExplicit = baseReaderSettings._survivalSpriteScaleManual === true;
        const sanitizeSceneScopeStyle = (entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
            if (survivalWorldviewExplicit && survivalDialogSkinExplicit) return entry;
            const copy = { ...entry };
            if (!survivalWorldviewExplicit) {
                delete copy.worldview;
                delete copy.ancient;
            }
            if (!survivalDialogSkinExplicit) {
                delete copy.dialogSkin;
            }
            return copy;
        };
        const sanitizedCards = rawSceneAssets.cards && typeof rawSceneAssets.cards === 'object' && !Array.isArray(rawSceneAssets.cards)
            ? Object.fromEntries(Object.entries(rawSceneAssets.cards).map(([k, v]) => [k, sanitizeSceneScopeStyle(v)]))
            : rawSceneAssets.cards;
        const normalizedRule = rawSceneAssets.promptRule ? normalizeScenePromptRule(rawSceneAssets.promptRule) : '';
        bridge.sceneAssets = {
            ...rawSceneAssets,
            ...(sanitizedCards !== undefined ? { cards: sanitizedCards } : {}),
            // 生存版默认世界观固定为 apocalypse（末日废土），隔离同源普通版 IGS 在 localStorage 遗留的 ancient/其他世界观；
            // 仅当用户在生存版中手动修改（_survivalWorldviewManual）后保留其选择。
            ...(survivalWorldviewExplicit ? {} : { worldview: 'apocalypse', ancient: false }),
            // 隔离普通版 IGS 在 sceneAssets / cards 上遗留的 dialogSkin（如 wuxia-ink），防止覆盖生存版废土皮肤。
            ...(survivalDialogSkinExplicit ? {} : { dialogSkin: '' }),
            // 生存版始终启用舞台背景/多层缝合立绘与 IGS 标签解析（AI 实时生图已由 stubs 禁用），
            // 防止同源普通版 IGS 在 localStorage 遗留的 enabled:false 导致背景匹配、角色名牌与中央缝合立绘全部失效。
            enabled: true,
            promptRule: (!normalizedRule || normalizedRule === DEFAULT_SCENE_PROMPT_RULE)
                ? SURVIVAL_STAGE_PROMPT_RULE
                : normalizedRule,
        };
        const baseStatusHud = baseReaderSettings.statusHud && typeof baseReaderSettings.statusHud === 'object'
            ? baseReaderSettings.statusHud
            : {};
        const prevHiddenEntries = Array.isArray(baseStatusHud.hiddenEntries)
            ? baseStatusHud.hiddenEntries : [];
        // 治愈历史版本生存版持久化进 localStorage 的 'inventory' 强制隐藏残留：
        // 除非用户在生存版设置页显式手动隐藏过（_survivalInventoryHiddenManual === true），否则自动剔除 'inventory' 恢复可见。
        const cleanedPrevHiddenEntries = baseStatusHud._survivalInventoryHiddenManual === true
            ? prevHiddenEntries
            : prevHiddenEntries.filter((entry) => entry !== 'inventory');
        const mergedHiddenEntries = Array.from(new Set([...cleanedPrevHiddenEntries, ...SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES]));
        const prevHiddenBtns = Array.isArray(baseReaderSettings?.hiddenBtns)
            ? baseReaderSettings.hiddenBtns : [];
        const illustrationOn = Boolean(bridge?.autoIllustration?.enabled === true || bridge?.autoIllustration?.cgEnabled === true);
        const mergedHiddenBtns = illustrationOn
            ? prevHiddenBtns
            : Array.from(new Set([...prevHiddenBtns, ...SURVIVAL_DEFAULT_HIDDEN_TOOLBAR_BTNS]));
        const survivalHudExplicitOff = baseStatusHud._survivalManual === true && baseStatusHud.enabled === false;
        const survivalLocExplicitOff = baseStatusHud._survivalManual === true && baseStatusHud.showLocation === false;
        const baseCombatExpansion = baseReaderSettings.combatExpansion && typeof baseReaderSettings.combatExpansion === 'object'
            ? baseReaderSettings.combatExpansion
            : {};
        const survivalCombatExplicitOff = baseCombatExpansion._survivalManual === true && baseCombatExpansion.enabled === false;
        const normalizedCombatExpansion = normalizeCombatExpansionSettings(baseCombatExpansion);
        const resolvedCombatExpansion = {
            ...normalizedCombatExpansion,
            ...(baseCombatExpansion._survivalManual === true ? { _survivalManual: true } : {}),
            // 生存版默认开启卡牌战斗与原生「人物状态/初始卡组」面板（防止同源普通版 IGS localStorage 的 enabled:false 隐藏人物状态与卡组入口）；
            // 若用户在生存版设置页显式关闭（_survivalManual:true），仍尊重用户选择。
            enabled: !survivalCombatExplicitOff,
            kind: (baseCombatExpansion._survivalManual === true && baseCombatExpansion.kind)
                ? normalizedCombatExpansion.kind
                : 'combat',
        };
        const baseSpriteGenderScale = baseReaderSettings.spriteGenderScale && typeof baseReaderSettings.spriteGenderScale === 'object'
            ? baseReaderSettings.spriteGenderScale
            : {};
        const resolvedReaderSettings = {
            ...baseReaderSettings,
            // 生存版只有一个场景声源，不叠播同源普通版的旧曲库与环境音。
            bgm: { ...baseReaderSettings.bgm, enabled: false },
            ambientSound: { ...baseReaderSettings.ambientSound, enabled: false },
            audioMaster: { volume: 1, background: false },
            // 生存版默认对话皮肤设为 wasteland-rust（废土锈铁），隔离同源普通版 IGS 在 localStorage 遗留的 dialogSkin（如 wuxia-ink）；
            // 仅当用户在生存版显式切换并保存后才尊重已存值。
            dialogSkin: (survivalDialogSkinExplicit && typeof baseReaderSettings.dialogSkin === 'string' && baseReaderSettings.dialogSkin.trim())
                ? baseReaderSettings.dialogSkin
                : DIALOG_SKIN_WASTELAND_RUST,
            // 生存版 768×960 半身拼装立绘默认缩放为 88%（介于 76% 与 100% 之间的中位黄金比例），
            // 隔离同源普通版 IGS 在 localStorage 遗留的 100% 及性别默认缩放覆写；仅生存版显式调整后尊重用户值。
            spriteDefaultScale: survivalSpriteScaleExplicit
                ? baseReaderSettings.spriteDefaultScale
                : SURVIVAL_DEFAULT_SPRITE_SCALE,
            spriteGenderScale: survivalSpriteScaleExplicit
                ? baseSpriteGenderScale
                : { ...baseSpriteGenderScale, enabled: false },
            hiddenBtns: mergedHiddenBtns,
            combatExpansion: resolvedCombatExpansion,
            statusHud: {
                ...baseStatusHud,
                // 防止同源普通版 IGS 在 localStorage 遗留的 statusHud.enabled:false 导致原生状态栏隐藏；
                // 若用户在生存版设置页显式关闭（_survivalManual:true），仍尊重用户选择。
                enabled: !survivalHudExplicitOff,
                showLocation: !survivalLocExplicitOff,
                showLocationDetails: baseStatusHud._survivalManual === true ? baseStatusHud.showLocationDetails !== false : true,
                background: baseStatusHud._survivalManual === true && baseStatusHud.background ? baseStatusHud.background : 'dialog',
                avatarSource: baseStatusHud.avatarSource || 'sprite',
                hiddenEntries: mergedHiddenEntries,
            },
        };
        bridge.autoIllustration = normalizeAutoIllustrationSettings(bridge.autoIllustration);
        // 生存版由主角创建页 + 零层回合日志独立接管六维与初始卡组，
        // 屏蔽同源普通版 IGS / 旧构建遗留在 localStorage 的 bridge.stats.enabled:true，
        // 避免开局误触后台「正在生成数值: 营长」及 stats-generation-record-conflict 提示条；
        // 若用户在生存版设置页显式开启（_survivalManual:true），仍尊重用户选择。
        const rawStats = bridge.stats && typeof bridge.stats === 'object' ? bridge.stats : {};
        const rawStatsBars = rawStats.bars && typeof rawStats.bars === 'object' ? rawStats.bars : {};
        bridge.stats = {
            ...rawStats,
            enabled: rawStats._survivalManual === true && rawStats.enabled === true,
            bars: rawStats._survivalManual === true
                ? rawStatsBars
                : { ...rawStatsBars, stress: false, money: false },
        };
        return {
            version: app.version,
            runtimeMode: 'survival',
            bridge,
            readerMode,
            imageApi: {},
            readerSettings: resolvedReaderSettings,
        };
    }

    function saveUnifiedSettings(payload = {}) {
        const currentLegacy = state.legacyIgs || readLegacyIgsSettings(storageLike);
        const nextBridge = cloneData({
            ...(currentLegacy.bridge || {}),
            ...(state.config || {}),
            ...(payload.bridge || {}),
        });
        const displayMode = resolveLegacyReaderMode(nextBridge.openMode, currentLegacy.displayMode, nextBridge);
        const readerMode = resolveLegacyReaderMode(payload.readerMode, displayMode, nextBridge);
        const readerSettingsByMode = {
            ...(currentLegacy.readerSettingsByMode || {}),
            ...cloneData(payload.readerSettingsByMode || {}),
        };
        const hasValues = value => value && typeof value === 'object' && Object.keys(value).length > 0;
        const prevReaderSettings = [currentLegacy.readerSettingsByMode?.default, currentLegacy.readerSettingsByMode?.pc, currentLegacy.readerSettingsByMode?.mobile, currentLegacy.readerSettings].find(hasValues) || {};
        const prevStatsOn = Boolean((currentLegacy.bridge && currentLegacy.bridge.stats && currentLegacy.bridge.stats.enabled === true)
            || combatExpansionEnabled(prevReaderSettings));
        if (!hasValues(readerSettingsByMode.default)) {
            readerSettingsByMode.default = cloneData([readerSettingsByMode.pc, readerSettingsByMode.mobile, currentLegacy.readerSettings].find(hasValues) || {});
        }
        for (const mode of LEGACY_READER_MODES) {
            if (!readerSettingsByMode[mode]) readerSettingsByMode[mode] = {};
        }
        if (payload.readerSettings && typeof payload.readerSettings === 'object') {
            readerSettingsByMode.default = cloneData(payload.readerSettings);
            // 上面的运行时覆盖不能随设置页回写普通版音频配置。
            for (const key of ['bgm', 'ambientSound', 'audioMaster']) {
                if (key in prevReaderSettings) readerSettingsByMode.default[key] = prevReaderSettings[key];
                else delete readerSettingsByMode.default[key];
            }
            if (payload.readerSettings.statusHud && typeof payload.readerSettings.statusHud === 'object') {
                const nextHiddenEntries = Array.isArray(payload.readerSettings.statusHud.hiddenEntries)
                    ? payload.readerSettings.statusHud.hiddenEntries
                    : null;
                const invHiddenManual = nextHiddenEntries
                    ? nextHiddenEntries.includes('inventory')
                    : (prevReaderSettings?.statusHud?._survivalInventoryHiddenManual === true);
                readerSettingsByMode.default.statusHud = {
                    ...readerSettingsByMode.default.statusHud,
                    _survivalManual: true,
                    _survivalInventoryHiddenManual: invHiddenManual,
                };
            }
            if (payload.readerSettings.combatExpansion && typeof payload.readerSettings.combatExpansion === 'object') {
                readerSettingsByMode.default.combatExpansion = {
                    ...readerSettingsByMode.default.combatExpansion,
                    _survivalManual: true,
                };
            }
            const prevDialogSkinManual = prevReaderSettings._survivalDialogSkinManual === true;
            const nextDialogSkin = typeof payload.readerSettings.dialogSkin === 'string'
                ? payload.readerSettings.dialogSkin.trim()
                : '';
            if (prevDialogSkinManual || (nextDialogSkin && nextDialogSkin !== DIALOG_SKIN_WASTELAND_RUST)) {
                readerSettingsByMode.default._survivalDialogSkinManual = true;
            }
            const prevSpriteScaleManual = prevReaderSettings._survivalSpriteScaleManual === true;
            const rawNextScale = payload.readerSettings.spriteDefaultScale;
            const nextScaleNum = rawNextScale != null && String(rawNextScale).trim() !== ''
                ? Number(rawNextScale)
                : NaN;
            const genderScaleEnabled = payload.readerSettings.spriteGenderScale?.enabled === true;
            if (prevSpriteScaleManual
                || genderScaleEnabled
                || (Number.isFinite(nextScaleNum) && nextScaleNum !== 0 && Math.round(nextScaleNum) !== SURVIVAL_DEFAULT_SPRITE_SCALE)) {
                readerSettingsByMode.default._survivalSpriteScaleManual = true;
            }
        }
        if (payload.bridge && typeof payload.bridge === 'object' && payload.bridge.stats && typeof payload.bridge.stats === 'object') {
            nextBridge.stats = {
                ...nextBridge.stats,
                _survivalManual: true,
            };
        }
        if (payload.bridge && typeof payload.bridge === 'object' && payload.bridge.sceneAssets && typeof payload.bridge.sceneAssets === 'object') {
            const prevWorldviewManual = currentLegacy.bridge?.sceneAssets?._survivalWorldviewManual === true;
            const sa = payload.bridge.sceneAssets;
            const explicitWorldviewChanged = (typeof sa.worldview === 'string' && sa.worldview.trim() !== '' && sa.worldview !== 'apocalypse')
                || sa.ancient === true;
            if (prevWorldviewManual || explicitWorldviewChanged) {
                nextBridge.sceneAssets = {
                    ...(nextBridge.sceneAssets && typeof nextBridge.sceneAssets === 'object' ? nextBridge.sceneAssets : {}),
                    _survivalWorldviewManual: true,
                };
            }
        }
        const nextStatsOn = Boolean(nextBridge.stats?._survivalManual === true && nextBridge.stats?.enabled === true);
        if (!prevStatsOn && nextStatsOn && payload.readerSettings?.statusHud?.enabled !== false) {
            const prevHud = readerSettingsByMode.default.statusHud;
            readerSettingsByMode.default.statusHud = { ...(prevHud && typeof prevHud === 'object' ? prevHud : {}), enabled: true };
        }
        if (!Number.isInteger(nextBridge.sentencePagingMigrationVersion)
            || nextBridge.sentencePagingMigrationVersion < SENTENCE_PAGING_MIGRATION_VERSION) {
            nextBridge.sentencePagingMigrationVersion = SENTENCE_PAGING_MIGRATION_VERSION;
            if (payload.bridge?.sentencePaging === undefined) nextBridge.sentencePaging = true;
            if (payload.bridge?.dialogueSentencePaging === undefined) nextBridge.dialogueSentencePaging = true;
        }
        const nextLegacy = {
            ok: true,
            bridge: nextBridge,
            displayMode,
            readerMode,
            readerSettings: readerSettingsByMode.default || {},
            readerSettingsByMode,
        };
        const writeResult = storageLike
            ? writeLegacyIgsSettings(storageLike, nextLegacy, { migration: false })
            : { ok: true, legacy: nextLegacy, persisted: false };
        if (writeResult.ok === false) return writeResult;
        state.legacyIgs = writeResult.legacy;
        syncCreatureSystem(state.legacyIgs);
        state.config = nextBridge;
        state.settingsRevision = (state.settingsRevision || 0) + 1;
        if (payload.silent !== true) events.emit('igs:legacy-settings-updated', state.legacyIgs);
        syncSceneAssetsInjectionWithRetry(1);
        return {
            ok: true,
            legacy: state.legacyIgs,
            get unified() { return getUnifiedSettingsSnapshot({ mode: readerMode }); },
        };
    }

    function buildPromptTavernContext() {
        const base = resolveTavernContext();
        const snap = logicalSource && typeof logicalSource.getCached === 'function' ? logicalSource.getCached() : null;
        const turns = Array.isArray(snap?.turns) ? snap.turns : [];
        if (!turns.length) return base;
        const baseChat = Array.isArray(base?.chat) ? base.chat : [];
        if (baseChat.length <= 2) {
            const logicalChat = [];
            if (baseChat[0]) logicalChat.push(baseChat[0]);
            const tail = turns.slice(-6);
            for (const t of tail) {
                if (!t) continue;
                if (t.input) logicalChat.push({ is_user: true, mes: projectLogicalInput(t.input) });
                if (t.body) logicalChat.push({ is_user: false, mes: String(t.body) });
            }
            return { ...(base && typeof base === 'object' ? base : {}), chat: logicalChat };
        }
        return base;
    }

    function resolveCombatPromptSegments(readerSettings, generationType) {
        let statsOwns = false;
        try { statsOwns = typeof app.statsRuntime?.promptActive === 'function' && app.statsRuntime.promptActive(generationType) === true; } catch { statsOwns = false; }
        const promptContext = collectPromptContext(buildPromptTavernContext(), { document: globalObject.document });
        const narration = resolveCombatNarrationSegment(readerSettings, promptContext.history, { generationType, inputText: promptContext.inputText });
        let combatCheck = null;
        let statsCheck = null;
        if (!statsOwns) {
            try { combatCheck = typeof combatServices.checkPromptInput === 'function' ? combatServices.checkPromptInput(generationType) : null; } catch { combatCheck = null; }
            try { statsCheck = typeof app.statsRuntime?.checkPromptInput === 'function' ? app.statsRuntime.checkPromptInput(generationType) : null; } catch { statsCheck = null; }
        }
        const merged = mergeCheckInputs(statsCheck, combatCheck);
        const checks = merged ? resolveCheckRollsSegment(readerSettings, merged) : null;
        let partyInput = null;
        if (!narration && !statsOwns) {
            try { partyInput = typeof combatServices.partyPromptInput === 'function' ? combatServices.partyPromptInput(generationType) : null; } catch { partyInput = null; }
        }
        const party = partyInput ? resolveCombatPartySegment(readerSettings, partyInput) : null;
        let challenge = null;
        const quota = (() => { try { return typeof combatServices.challengePromptQuota === 'function' ? combatServices.challengePromptQuota(undefined, generationType) : null; } catch { return null; } })();
        const extras = combatPromptExtras(readerSettings, generationType, quota);
        if (normalizeFxPromptsSettings(readerSettings && readerSettings.fxPrompts).inject) {
            try { challenge = resolveChallengePromptSegment({ ...readerSettings, ...extras }, quota); } catch { challenge = null; }
        }
        return { statsOwns, extras, segments: [narration, party, checks, challenge].filter(Boolean) };
    }

    function asCombatRulePrompt(readerSettings) {
        const value = readerSettings && readerSettings.combatExpansion && readerSettings.combatExpansion.rulePrompt;
        return typeof value === 'string' ? value : '';
    }

    function combatPromptExtras(readerSettings, generationType, quota) {
        const extras = {};
        const cooldown = combatCooldownFloorsOf(readerSettings);
        if (cooldown && combatGrammarEnabled(readerSettings) && typeof combatServices.combatSinceStart === 'function') {
            try {
                const since = combatServices.combatSinceStart(cooldown, generationType);
                if (Number.isFinite(since)) extras.combatSinceStart = since;
            } catch { /* */ }
        }
        if (quota && quota.ok === true) extras.challengeOpen = true;
        try {
            const eager = app.statsRuntime && typeof app.statsRuntime.combatEager === 'function' ? app.statsRuntime.combatEager() : null;
            if (eager && Array.isArray(eager.names) && eager.names.length) extras.combatEager = { names: eager.names };
        } catch { /* */ }
        return extras;
    }

    function syncSceneAssetsInjection(generationType = null) {
        const unified = getUnifiedSettingsSnapshot();
        const sceneAssets = sceneAssetsNow(unified.bridge && unified.bridge.sceneAssets);
        const worldview = resolveWorldview(sceneAssets);
        const ancient = worldview === 'ancient';
        const eraRule = resolveWorldviewPromptRule(worldview, sceneAssets);
        const worldviewSettings = applyFxWorldview(unified.readerSettings, worldview, { carryPhone: false });
        const combatPrompt = resolveCombatPromptSegments(worldviewSettings, generationType);
        const readerSettings = worldviewSettings && typeof worldviewSettings === 'object'
            ? { ...worldviewSettings, ...(combatPrompt.statsOwns ? { combatMerged: true } : {}), ...combatPrompt.extras }
            : worldviewSettings;
        const placement = normalizePromptPlacement(sceneAssets && sceneAssets.promptPlacement);
        const metaDigestRule = resolveMetaDigestRule(readerSettings && readerSettings.metaFx) || '';
        const promptContext = collectPromptContext(buildPromptTavernContext(), { document: globalObject.document });
        const outfitContext = { previousAiTexts: promptContext.previousAiTexts,
            sourceFilter: unified.bridge?.sourceFilter, virtualRegex: unified.bridge?.virtualRegex };
        if (sceneAssets && sceneAssets.promptAdaptive === false) {
            return injectLegacyPromptRules(sceneAssets, readerSettings, { ancient, eraRule, placement, metaDigestRule, outfitContext, combatSegments: combatPrompt.segments });
        }
        // 零层单楼模式主生成正是以 generationType='quiet' 调用酒馆原生生成，因此只跳过 impersonate，绝不清空 quiet 的舞台提示词！
        if (generationType === 'impersonate') {
            promptInjector.clear();
            return { ok: true, reason: 'generation-type-skipped' };
        }
        const sceneOn = Boolean(sceneAssets && sceneAssets.enabled !== false && scenePromptRuleEnabled(sceneAssets));
        const effectiveSceneRuleText = (sceneAssets && typeof sceneAssets.promptRule === 'string' && sceneAssets.promptRule.trim())
            ? sceneAssets.promptRule
            : SURVIVAL_STAGE_PROMPT_RULE;
        const entries = sceneAssets && sceneAssets.promptEntries;
        const triggers = resolvePromptTriggers({ ...promptContext, entries });
        const grammar = buildTagGrammar({
            readerSettings,
            sceneRule: sceneOn ? resolvePromptRuleContent({ ...(sceneAssets || {}), promptRule: effectiveSceneRuleText }, { compact: true, presentText: promptContext.presentText, ...outfitContext }) : '',
            ancient,
            expand: triggers.hits,
            tailRules: eraRule ? [eraRule] : [],
            dynamicRules: metaDigestRule ? [metaDigestRule] : [],
            moodWord: firstMoodWord(sceneAssets),
            entries,
        });
        setLastPromptReport({ at: Date.now(), blocks: Object.fromEntries(Object.entries(triggers.report).filter(([key]) => key in grammar.sizes || triggers.report[key].reason === 'off').map(([key, item]) => [key, { ...item, chars: grammar.sizes[key] || 0, ...(grammar.placements && grammar.placements[key] ? grammar.placements[key] : {}) }])) });
        if (!grammar.system) {
            promptInjector.clear();
            return { ok: true, reason: 'scene-assets-disabled' };
        }
        const depth0Content = [placement === 'system' ? DEPTH0_REMINDER : '', grammar.depth0].filter(Boolean).join('\n\n');
        const combatEntry = normalizePromptEntries(entries).combat;
        const combatInject = normalizeFxPromptsSettings(readerSettings && readerSettings.fxPrompts).inject;
        const combatRule = combatEntry.mode === 'off' || !combatInject || !combatGrammarEnabled(readerSettings) ? '' : (combatEntry.text.trim() ? applyCombatRuleModifiers(combatEntry.text, readerSettings) : resolveCombatPromptRule(readerSettings));
        const combatPlace = resolveEntryPlacement(combatEntry);
        const combatRuleSegment = combatRule
            ? { id: 'igs-combat-rule', position: combatPlace ? combatPlace.position : 'system', depth: combatPlace ? combatPlace.depth : 0, content: combatRule, keys: ['combat'] }
            : null;
        const segments = [...(grammar.segments || []), combatRuleSegment, ...combatPrompt.segments].filter(Boolean);
        return promptInjector.inject(`${SURVIVAL_FORMAT_DECLARATION}\n\n${grammar.system}`, { placement, depth0Content, segments });
    }

    function injectLegacyPromptRules(sceneAssets, readerSettings, { ancient, eraRule, placement, metaDigestRule, outfitContext, combatSegments = [] }) {
        const rules = [];
        let hasHeader = false;
        if (sceneAssets && sceneAssets.enabled && scenePromptRuleEnabled(sceneAssets) && sceneAssets.promptRule) {
            const promptRule = sceneAssets.promptRule === DEFAULT_SCENE_PROMPT_RULE
                ? `${LEGACY_DEFAULT_SCENE_PROMPT_RULE_V3}\n{{previous_outfit_dna}}`
                : sceneAssets.promptRule;
            rules.push(resolvePromptRuleContent({ ...sceneAssets, promptRule }, outfitContext));
            hasHeader = true;
        }
        const rs = readerSettings || {};
        const fxStart = rules.length;
        const fxPrompts = normalizeFxPromptsSettings(rs.fxPrompts);
        const pushFx = (key, builtin) => {
            if (!fxPrompts.inject || !builtin) return;
            rules.push(fxPrompts[key].trim() || builtin);
        };
        pushFx('fx', resolveFxPromptRule(rs.fxTags, { ancient }));
        pushFx('item', resolveItemFxPromptRule(Boolean(rs.itemFx && rs.itemFx.enabled)));
        pushFx('text', resolveTextFxPromptRule(Boolean(rs.textFx && rs.textFx.enabled)));
        pushFx('bilingual', resolveBilingualPromptRule(rs.bilingual));
        if (combatExpansionEnabled(rs)) { if (fxPrompts.inject && combatGrammarEnabled(rs)) rules.push(resolveCombatPromptRule(rs)); }
        else pushFx('battle', resolveBattleFxPromptRule(Boolean(rs.battleFx && rs.battleFx.enabled)));
        {
            const entry = normalizePromptEntries(sceneAssets && sceneAssets.promptEntries).creature;
            const creatureRule = resolveCreatureFxPromptRule(Boolean(rs.battleFx && rs.battleFx.enabled && rs.battleFx.creature !== false) && creatureSystemEnabled());
            if (fxPrompts.inject && creatureRule && entry.mode !== 'off') rules.push(entry.text.trim() || creatureRule);
        }
        pushFx('bgm', resolveBgmPromptRule(rs.bgm));
        pushFx('cast', resolveStageCastFxPromptRule(rs.stageCast));
        if (!hasHeader && rules.length > fxStart) rules.splice(fxStart, 0, GRAMMAR_HEADER);
        const split = placement === 'system';
        if (metaDigestRule && !split) rules.push(metaDigestRule);
        if (rules.length && eraRule) rules.push(eraRule);
        if (!rules.length) {
            promptInjector.clear();
            return { ok: true, reason: 'scene-assets-disabled' };
        }
        const depth0Content = split ? [DEPTH0_REMINDER, metaDigestRule].filter(Boolean).join('\n\n') : '';
        const legacySegments = [...combatSegments].filter(Boolean);
        return promptInjector.inject([SURVIVAL_FORMAT_DECLARATION, ...rules].join('\n\n'), legacySegments.length ? { placement, depth0Content, segments: legacySegments } : { placement, depth0Content });
    }

    function syncSceneAssetsInjectionWithRetry(attempt) {
        const result = syncSceneAssetsInjection();
        if (shouldRetrySceneAssetsInjection(result, attempt)) {
            scheduleSceneAssetsInjection(Math.min(30000, SCENE_ASSETS_INJECTION_RETRY_MS * 2 ** Math.min(attempt, 5)), attempt + 1);
        }
        return result;
    }

    function scheduleSceneAssetsInjection(delayMs, attempt) {
        clearSceneAssetsInjectionTimer();
        const schedule = typeof globalObject.setTimeout === 'function' ? globalObject.setTimeout.bind(globalObject) : setTimeout;
        sceneAssetsInjectionTimer = schedule(() => {
            sceneAssetsInjectionTimer = null;
            syncSceneAssetsInjectionWithRetry(attempt);
        }, delayMs);
    }

    function clearSceneAssetsInjectionTimer() {
        if (sceneAssetsInjectionTimer == null) return;
        const cancel = typeof globalObject.clearTimeout === 'function'
            ? globalObject.clearTimeout.bind(globalObject)
            : typeof clearTimeout === 'function' ? clearTimeout : null;
        if (cancel) cancel(sceneAssetsInjectionTimer);
        sceneAssetsInjectionTimer = null;
    }

    function shouldRetrySceneAssetsInjection(result, attempt) {
        if (!result || result.ok !== false) return false;
        if (state.destroyed) return false;
        if (attempt >= 16) return false;
        return result.reason !== 'empty-content';
    }

    function resolveTavernContext() {
        try {
            return getSillyTavernContext(globalObject) || null;
        } catch {
            return null;
        }
    }

    // 宿主已展开用户宏、移除 identifier，且可能合并相邻系统消息。保留原 chat 引用。
    function onSurvivalPromptReady(data) {
        if (state.destroyed || !Array.isArray(data?.chat)) return;
        const leadName = String(getSurvivalProtagonist()?.name || '').trim();
        if (!leadName) return;
        const ctx = resolveTavernContext();
        const clean = sanitizeSurvivalPromptChat(data.chat, {
            leadName,
            tavernUserName: ctx?.name1,
            tavernUserBio: ctx?.powerUserSettings?.persona_description,
        });
        if (clean !== data.chat) data.chat.splice(0, data.chat.length, ...clean);
    }

    function attachChatChangedReinjection() {
        const context = resolveTavernContext();
        const eventSource = context && context.eventSource;
        const eventTypes = (context && (context.event_types || context.eventTypes)) || {};
        if (!eventSource || typeof eventSource.on !== 'function') return;
        const resync = () => { if (!state.destroyed) syncSceneAssetsInjectionWithRetry(1); };
        const onGenerationStarted = (type) => { if (!state.destroyed) syncSceneAssetsInjection(typeof type === 'string' ? type : null); };
        const onChatChanged = () => {
            if (state.destroyed) return;
            clearChatChangedTimer();
            welcomeChatEpoch += 1;
            logicalSource.invalidate?.();
            pendingProtagonist = null;
            lastPrologueRetry = null;
            survivalIgsHud?.setProloguePending?.(null);
            recordMemoryRecallSnapshot(null);
            lastObservedHeadTurnId = null;
            resetPregenFailureGuard();
            welcomeChecked = false;
            welcomePanel.unmount();
            clearAutoEnterRetry();
            if (embeddedDockTimer) { clearTimer(embeddedDockTimer); embeddedDockTimer = null; }
            autoEnteredScopeKey = null;
            autoEnterInFlight = false;
            entryView = null;
            campPanel.resetLauncher?.();
            lastObservedTurnCount = -1;
            cachedHudPreview = null;
            cachedHudScope = null;
            radioPanel.sync(null, null);
            spirePanel.close();
            readerEvent = null;
            try { app?.igsUi?.closeReader?.({ silent: true }); } catch { /* ignore */ }
            campPanel.close();
            chatStore.reset();
            combatServices.resetChat();
            probeInitialSnapshotAndAutoEnter(0);
            if (!startupReady) { resync(); return; }
            combatServices.refreshGrowth();
            prepareCombatProtagonist();
            chatChangedTimer = setTimer(() => {
                chatChangedTimer = null;
                if (state.destroyed || !startupReady) return;
                prepareCombatProtagonist();
                probeInitialSnapshotAndAutoEnter(0);
            }, 600);
            chatChangedTimer?.unref?.();
            resync();
        };
        const bindings = [
            [eventTypes.CHAT_CHANGED, onChatChanged],
            [eventTypes.CHAT_COMPLETION_PROMPT_READY, onSurvivalPromptReady],
            [eventTypes.GENERATION_STARTED, onGenerationStarted],
            [eventTypes.GENERATION_ENDED, resync],
            [eventTypes.GENERATION_STOPPED, resync],
        ].filter(([name]) => name);
        const bound = [];
        for (const [name, handler] of bindings) {
            try { eventSource.on(name, handler); bound.push([name, handler]); } catch { /* */ }
        }
        state.chatChangedCleanup = () => {
            for (const [name, handler] of bound) {
                try {
                    if (typeof eventSource.removeListener === 'function') eventSource.removeListener(name, handler);
                    else if (typeof eventSource.off === 'function') eventSource.off(name, handler);
                } catch { /* */ }
            }
        };
    }

    function attachMetaDigestSync() {
        let timer = null;
        const offChange = onMetaDigestChange(() => {
            if (timer != null) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                if (!state.destroyed) syncSceneAssetsInjectionWithRetry(1);
            }, 1000);
        });
        const context = resolveTavernContext();
        const eventSource = context && context.eventSource;
        const eventTypes = (context && (context.event_types || context.eventTypes)) || {};
        const bindings = [
            [eventTypes.GENERATION_STARTED, (type, params, dryRun) => { if (dryRun !== true) beginMetaDigestSend(); }],
            [eventTypes.GENERATION_ENDED, finishMetaDigestSend],
            [eventTypes.CHAT_CHANGED, clearMetaDigest],
        ].filter(([name]) => name);
        if (eventSource && typeof eventSource.on === 'function') {
            for (const [name, handler] of bindings) {
                try { eventSource.on(name, handler); } catch { /* */ }
            }
        }
        state.metaDigestCleanup = () => {
            if (timer != null) clearTimeout(timer);
            offChange();
            if (!eventSource) return;
            for (const [name, handler] of bindings) {
                try {
                    if (typeof eventSource.removeListener === 'function') eventSource.removeListener(name, handler);
                    else if (typeof eventSource.off === 'function') eventSource.off(name, handler);
                } catch { /* */ }
            }
        };
    }

    function detachChatChangedReinjection() {
        if (typeof state.chatChangedCleanup === 'function') {
            state.chatChangedCleanup();
            state.chatChangedCleanup = null;
        }
    }

    function destroy() {
        if (state.destroyed) return { ok: true, reason: 'already-destroyed' };
        state.destroyed = true;
        state.status = 'destroyed';
        setCombatTerminologyTheme('classic');
        let finish;
        destroying = new Promise(resolve => { finish = resolve; });
        const tasks = [];
        const close = callback => {
            try { tasks.push(Promise.resolve(callback())); }
            catch (error) { tasks.push(Promise.reject(error)); }
        };
        close(clearStartupTimer);
        close(clearChatChangedTimer);
        close(clearAutoEnterRetry);
        close(() => { if (embeddedDockTimer) { clearTimer(embeddedDockTimer); embeddedDockTimer = null; } });
        close(clearSceneAssetsInjectionTimer);
        close(detachChatChangedReinjection);
        close(() => state.metaDigestCleanup?.());
        state.metaDigestCleanup = null;
        close(() => state.combatSettingsOff?.());
        close(() => state.combatFloorOff?.());
        close(() => state.combatProtagonistOff?.());
        close(() => combatServices.dispose?.());
        close(() => state.statsSettingsOff?.());
        close(() => state.statsFxOff?.());
        close(() => app.statsRuntime?.destroy());
        close(() => statsModelRoute.dispose());
        close(() => chatStore.dispose());
        close(() => promptInjector.clear());
        close(offMediaClear);
        close(offRecoveryWake);
        close(offLogicalSource);
        close(detachZeroLayerInputTransform);
        close(() => pendingNativePackedBatches.clear());
        close(() => survivalAudioController.destroy());
        close(() => survivalCombatHost.destroy?.());
        close(() => survivalIgsHud.destroy?.());
        close(() => globalObject.document?.getElementById?.(IGS_HUD_STYLE_ID)?.remove());
        close(() => protagonistCreator.destroy?.());
        close(() => welcomePanel.destroy());
        close(() => {
            if (globalObject && globalObject.__IGS_SURVIVAL_SPRITE_RESOLVE__ === survivalSpriteResolverFn) {
                delete globalObject.__IGS_SURVIVAL_SPRITE_RESOLVE__;
            }
        });
        close(() => expeditionPanel.destroy?.());
        close(() => radioObserver?.disconnect());
        close(() => radioPanel.destroy?.());
        close(() => spirePanel.destroy?.());
        close(() => spriteEditor.destroy?.());
        close(() => campPanel.destroy?.());
        close(() => explorationStatus.destroy?.());
        close(() => slotGuard.destroy?.());
        close(() => turnInputBar.destroy?.());
        close(() => logicalSource.destroy?.());
        close(() => unregisterZeroLayerRuntime(globalObject, zeroLayerRuntime));
        close(() => readerImageService.destroy?.());
        close(() => uninstallAssetMirrorFallback());
        close(() => survivalBgCache.destroy?.());
        close(() => app.igsUi?.destroy?.());
        close(() => app.magicWandEntry?.destroy?.());
        close(() => app.extensionPanel?.destroy?.());
        close(() => media.destroy());
        close(() => globalObject.document?.documentElement.classList.remove('igs-survival-active'));
        close(() => detachPublicApi(globalObject, publicApi));
        close(() => events.emit('igs:destroy', publicApi));
        close(() => events.clear());
        Promise.allSettled(tasks).then(results => {
            const failed = results.find(result => result.status === 'rejected');
            finish(failed ? { ok: false, reason: 'shutdown-failed', error: failed.reason?.message || String(failed.reason) } : { ok: true });
        });
        return { ok: true };
    }

    function shutdown() {
        if (!state.destroyed) destroy();
        return destroying;
    }

    function ensureAlive() {
        if (state.destroyed) throw new Error('IGS survival instance has been destroyed.');
    }

    async function resolveContextMessage(messageId) {
        if (messageId == null || !hostAdapter || typeof hostAdapter.getMessageById !== 'function') return null;
        return hostAdapter.getMessageById(messageId);
    }

    async function resolveAdjacentMessage(messageId, delta = 1) {
        if (messageId == null || !hostAdapter) return null;
        if (typeof hostAdapter.getAdjacentMessage === 'function') return hostAdapter.getAdjacentMessage(messageId, delta);
        if (typeof hostAdapter.listMessages !== 'function') return null;
        const normalizedId = Number(messageId);
        const messages = await hostAdapter.listMessages();
        const step = Number(delta) < 0 ? -1 : 1;
        const aiTurns = Array.isArray(messages) ? messages.filter(isVisibleAiTurn) : [];
        const currentTurnIndex = aiTurns.findIndex((message) => Number(message && message.id) === normalizedId);
        if (currentTurnIndex >= 0) return aiTurns[currentTurnIndex + step] || null;
        const currentIndex = messages.findIndex((message) => Number(message && message.id) === normalizedId);
        if (currentIndex < 0) return null;
        for (let index = currentIndex + step; index >= 0 && index < messages.length; index += step) {
            if (isVisibleAiTurn(messages[index])) return messages[index];
        }
        return null;
    }

    async function listReaderTurns() {
        if (typeof hostAdapter.listTurns === 'function') return hostAdapter.listTurns();
        if (typeof hostAdapter.listMessages !== 'function') return [];
        const messages = await hostAdapter.listMessages();
        return Array.isArray(messages) ? messages.filter(isVisibleAiTurn) : [];
    }

    function hasAdjacentMessageCapability() {
        return Boolean(hostAdapter && (typeof hostAdapter.getAdjacentMessage === 'function' || typeof hostAdapter.listMessages === 'function'));
    }

    function isVisibleAiTurn(message) {
        return Boolean(message && !isTruthyTurnFlag(message.isUser) && !isTruthyTurnFlag(message.isSystem) && !isTruthyTurnFlag(message.isHidden));
    }

    function isTruthyTurnFlag(value) {
        return value === true || value === 1 || value === '1' || value === 'true';
    }

    async function jumpToMessage(messageId) {
        if (!hostAdapter || typeof hostAdapter.jumpToMessage !== 'function') {
            return { ok: false, reason: 'missing-jump-api', messageId };
        }
        return hostAdapter.jumpToMessage(messageId);
    }

    function resolvePresetInput(context, contextKey, presetType, fallbackConfig) {
        if (Object.prototype.hasOwnProperty.call(context, contextKey)) return context[contextKey];
        const currentPreset = presetRegistry.getCurrentData(presetType);
        if (currentPreset) return currentPreset;
        return fallbackConfig;
    }
}

export const bootstrapSurvivalIGS = bootstrapIGS;

export function destroyIGS(globalObject = globalThis.window || globalThis) {
    if (globalObject && globalObject.IGS && typeof globalObject.IGS.destroy === 'function') {
        return globalObject.IGS.destroy();
    }
    return { ok: true, reason: 'not-running' };
}

function getMessageText(message) {
    if (typeof message === 'string') return message;
    if (!message || typeof message !== 'object') return '';
    return message.text || message.message || message.content || message.mes || '';
}

function getStorageLike(globalObject) {
    try { return globalObject && globalObject.localStorage ? globalObject.localStorage : null; }
    catch { return null; }
}

function getViewport(globalObject) {
    const visualViewport = globalObject && globalObject.visualViewport;
    if (visualViewport && Number.isFinite(visualViewport.width) && Number.isFinite(visualViewport.height)) {
        return { width: visualViewport.width, height: visualViewport.height };
    }
    const width = Number(globalObject && globalObject.innerWidth);
    const height = Number(globalObject && globalObject.innerHeight);
    if (Number.isFinite(width) && Number.isFinite(height)) return { width, height };
    return { width: 0, height: 0 };
}

function mergeInitialConfig(explicitConfig, legacyIgs) {
    const nextConfig = cloneData(explicitConfig || {});
    if (!legacyIgs || legacyIgs.ok === false) return nextConfig;
    return { ...cloneData(legacyIgs.bridge || {}), ...nextConfig };
}

function cloneData(value) {
    if (value == null) return value;
    if (Array.isArray(value)) return value.map(cloneData);
    if (typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneData(item)]));
    }
    return value;
}
