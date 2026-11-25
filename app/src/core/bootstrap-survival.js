// 生存版运行时启动入口：由 core/bootstrap.js 派生，只装配数值、战斗、阅读器与数据库适配层。
// 原 core/bootstrap.js 保持不动；所有禁用功能经 stubs/* fail-closed 返回 { ok: false, reason: 'feature-disabled' }。

import { normalizePromptEntries, resolveEntryPlacement } from '../scene/prompt-entries.js';
import { createMediaRuntime } from '../media/media-runtime.js';
import { createPublicApi, attachPublicApi, detachPublicApi } from '../api/public-api.js';
import { getSillyTavernContext } from '../survival/tavern-helper-adapter-survival.js';
import { createLogicalChatSource } from '../survival/logical-chat-source.js';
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
import { createDraftsStore, createPendingFloorNoteQueue } from '../survival/turn-journal/drafts-store.js';
import { replayJournal, replayWithPendingDrafts } from '../survival/turn-journal/replay.js';
import { loadSurvivalConfig } from '../survival/config/load.js';
import { collectPendingDraftsForSnapshot, createTurnComposer } from '../survival/turn-composer.js';
import { createCampNpcInteraction } from '../survival/camp-npc-interaction.js';
import { buildSurvivorSkillCharacter, joinSurvivorNarrativeTable } from '../survival/survivor-engine.js';
import { buildRaidCombatEncounter, CAMP_EDICTS, listPendingRaids } from '../survival/edict-raid-engine.js';
import { createSpriteCache } from '../survival/sprite/cache.js';
import { createSurvivalSpriteProvider } from '../survival/sprite/provider.js';
import { buildTuku1TransitionKit, buildWastelandV1Kit } from '../survival/sprite/kits.js';
import { createSpriteEditorPanel } from '../visual/survival/sprite-editor-panel.js';
import { createExpeditionPanel } from '../visual/survival/expedition-panel.js';
import { resolveSpriteAsset } from '../scene/asset-match.js';
import { createTurnInputBar } from '../visual/survival/turn-input-bar.js';
import { createZeroLayerSlotGuard } from '../visual/survival/zero-layer-slot-guard.js';
import { createExplorationStatusPill } from '../visual/survival/exploration-status-pill.js';
import { createCampPanel } from '../visual/survival/camp-panel.js';
import { DIALOG_SKIN_WASTELAND_RUST } from '../visual/igs-ui/dialog-theme-wasteland.js';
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
import { createStatsSheetContext } from '../host/stats-sheet-context.js';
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

const IGS_SURVIVAL_VERSION = '0.41.41-survival';
const SCENE_ASSETS_INJECTION_INITIAL_DELAY_MS = 3000;
const SCENE_ASSETS_INJECTION_RETRY_MS = 1500;
const DEFAULT_STARTUP_DELAY_MS = 3000;
const SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES = Object.freeze(['map', 'origin', 'inventory']);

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
    let destroying = null;
    let unifiedCache = null;

    const storageLike = options.storage || getStorageLike(globalObject);
    const legacyIgs = options.legacyIgsSettings || readLegacyIgsSettings(storageLike);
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
    const logicalSource = options.logicalSource || createLogicalChatSource(() => globalObject.AutoCardUpdaterAPI);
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
        if (!key) return 10;
        try {
            const abilities = app && app.statsRuntime && typeof app.statsRuntime.abilitiesOf === 'function'
                ? app.statsRuntime.abilitiesOf(survivorId)
                : null;
            if (abilities && typeof abilities === 'object') {
                const candidate = abilities[key] ?? abilities[key.toLowerCase()];
                if (Number.isFinite(Number(candidate))) return Number(candidate);
            }
        } catch { /* ignore */ }
        return 10;
    };
    const buildAutoSurvivalBrief = (snap, allOps) => {
        const loaded = resolveActiveSurvivalConfig();
        if (!loaded || loaded.ok !== true || !loaded.config) return '';
        const replayed = replayWithPendingDrafts(
            Array.isArray(snap?.turns) ? snap.turns : [],
            Array.isArray(allOps) ? allOps : [],
            loaded.config,
            {
                sessionId: snap?.sessionId || 'session',
                getAbilityScore: readSurvivalAbilityScore,
            },
        );
        return String(replayed?.preview?.brief || '');
    };
    const turnComposer = options.turnComposer || createTurnComposer({
        logicalSource,
        draftsStore,
        submitZeroLayerInput: (input) => {
            const api = globalObject && globalObject.AutoCardUpdaterAPI;
            if (!api || typeof api.submitZeroLayerInput !== 'function') {
                return Promise.resolve({ ok: false, reason: 'submit-api-unavailable' });
            }
            return api.submitZeroLayerInput(input);
        },
        getBrief: typeof options.getTurnBrief === 'function' ? options.getTurnBrief : buildAutoSurvivalBrief,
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
        onOpenReader: () => (publicApi && typeof publicApi.openLatestAvailable === 'function'
            ? publicApi.openLatestAvailable()
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
    });
    const spriteCache = options.spriteCache || createSpriteCache({
        indexedDB: options.indexedDB !== undefined ? options.indexedDB : (globalObject && globalObject.indexedDB),
    });
    const builtinKits = new Map([
        ['wasteland-v1', buildWastelandV1Kit()],
        ['tuku1-transition', buildTuku1TransitionKit()],
    ]);
    const spriteProvider = options.spriteProvider || createSurvivalSpriteProvider({
        kits: builtinKits,
        cache: spriteCache,
        resolveManualSprite: (character, mood, ctx, outfit) => resolveSpriteAsset(character, mood, {
            sceneAssets: (getUnifiedSettingsSnapshot()?.bridge || {}).sceneAssets,
            ...(ctx && typeof ctx === 'object' ? ctx : {}),
        }, outfit),
        getSurvivorByRef: (ref) => {
            const cached = logicalSource.getCached();
            const loaded = resolveActiveSurvivalConfig();
            if (!cached || cached.ok !== true || !loaded.ok || !loaded.config) return null;
            const rep = replayJournal(cached.turns, loaded.config, { sessionId: cached.sessionId || 'session' });
            const key = String(ref || '').trim();
            return rep.survivors?.byId?.[key]
                || Object.values(rep.survivors?.byId || {}).find((s) => s.name === key)
                || null;
        },
    });
    const spriteEditor = options.spriteEditor || createSpriteEditorPanel({
        global: globalObject,
        spriteProvider,
        draftsStore,
        getScope: resolveCurrentDraftScope,
    });
    const survivorNpcChat = options.survivorNpcChat || createCampNpcInteraction({
        secondaryLlm,
        getPresetName: readSecondaryPresetName,
        getCampSummary: () => {
            const cached = logicalSource.getCached();
            if (!cached || cached.ok !== true) return '';
            const loaded = resolveActiveSurvivalConfig();
            if (!loaded.ok || !loaded.config) return '';
            return replayJournal(cached.turns, loaded.config, {
                sessionId: cached.sessionId || 'session',
                getAbilityScore: readSurvivalAbilityScore,
            }).brief || '';
        },
    });
    const campPanel = options.campPanel || createCampPanel({
        global: globalObject,
        logicalSource,
        draftsStore,
        replayCampWithDrafts: (opts) => (publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? publicApi.replayCampWithDrafts(opts)
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
        getAbilityScore: readSurvivalAbilityScore,
        onOpenReader: () => {
            campPanel.close();
            return publicApi && typeof publicApi.openLatestAvailable === 'function'
                ? publicApi.openLatestAvailable()
                : Promise.resolve({ ok: false, reason: 'public-api-not-ready' });
        },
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
            return { ok: true, raidId, combatId, encounter };
        },
    });
    const combatOutbox = options.combatOutbox || createCombatOutbox({
        indexedDB: options.indexedDB !== undefined ? options.indexedDB : (globalObject && globalObject.indexedDB),
        draftsStore,
    });
    void combatOutbox.hydrate?.().catch(() => {});
    const expeditionPanel = options.expeditionPanel || createExpeditionPanel({
        global: globalObject,
        replayCampWithDrafts: (opts) => (publicApi && typeof publicApi.replayCampWithDrafts === 'function'
            ? publicApi.replayCampWithDrafts(opts)
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
        turnComposer,
        draftsStore,
        explorationStatus,
        onOpenReader: () => (publicApi && typeof publicApi.openLatestAvailable === 'function'
            ? publicApi.openLatestAvailable()
            : Promise.resolve({ ok: false, reason: 'public-api-not-ready' })),
    });
    const zeroLayerRuntime = {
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
        submitTurnHandler: options.submitTurnHandler || null,
    });
    const inputChannel = createInputChannel(hostAdapter);
    const illustrationMessageHost = options.illustrationMessageHost || createZeroLayerMessageHost(globalObject, {
        readWorldInfoExclude,
        logicalSource,
        diagnostics: zeroLayerDiagnostics,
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
    let publicApi = null;
    let sceneAssetsInjectionTimer = null;

    const chatStore = createSurvivalChatStore({
        logicalSource,
        draftsStore,
        storage: storageLike,
        onAttributesConfirmed: owner => { scheduleStatsChanged(owner); prepareCombatProtagonist(); },
        onAttributesPending: () => app.statsRuntime?.refreshAttributeRecovery(),
        api: () => globalObject.AutoCardUpdaterAPI || null,
        chatId: () => String(illustrationMessageHost.getChatId?.() || ''),
        userName: () => illustrationMessageHost.getUserName?.() || '',
        sourceFilter: () => peekBridge().sourceFilter,
        chat: () => resolveTavernContext()?.chat || [],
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
        getUserName: () => (typeof illustrationMessageHost.getUserName === 'function' ? illustrationMessageHost.getUserName() : ''),
        getWallet: () => (app.statsRuntime && typeof app.statsRuntime.walletMoney === 'function' ? app.statsRuntime.walletMoney() : 0),
        getCurrency: () => null,
        readLore: (name) => (typeof illustrationMessageHost.readCharacterLore === 'function'
            ? illustrationMessageHost.readCharacterLore(name, { includeWorldInfo: false }) : []),
        readGenerationMaterials: createCombatGenerationMaterials(globalObject),
        readStoryContext: createCombatStoryContext(globalObject, {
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

    const prepareCombatProtagonist = () => {
        if (state.destroyed || !startupReady) return;
        if (typeof combatServices.prepareProtagonist === 'function') combatServices.prepareProtagonist();
    };
    const syncCombat = () => {
        if (state.destroyed || !startupReady) return;
        combatServices.syncRegex();
        combatServices.refreshGrowth();
        prepareCombatProtagonist();
    };
    state.combatSettingsOff = events.on('igs:legacy-settings-updated', syncCombat);
    state.combatFloorOff = typeof illustrationMessageHost.onImageFloorReady === 'function' && typeof combatServices.autoPrepare === 'function'
        ? illustrationMessageHost.onImageFloorReady((floor) => {
            if (state.destroyed || !startupReady) return;
            combatServices.refreshGrowth();
            prepareCombatProtagonist();
            combatServices.autoPrepare(floor);
            if (typeof combatServices.autoGrowth === 'function') combatServices.autoGrowth(floor);
        })
        : null;

    app.igsUi = options.igsUi || createIgsReaderHost({
        global: globalObject,
        statsLookup: () => (app.statsRuntime && typeof app.statsRuntime.metricsLookup === 'function' ? app.statsRuntime.metricsLookup() : null),
        statsCocSkill: (skill) => (app.statsRuntime && typeof app.statsRuntime.cocSkillOf === 'function' ? app.statsRuntime.cocSkillOf(skill) : null),
        statsIsCoc: () => !!(app.statsRuntime && typeof app.statsRuntime.investigatorSnapshot === 'function' && app.statsRuntime.investigatorSnapshot()),
        statsAbilities: (name) => (app.statsRuntime && typeof app.statsRuntime.abilitiesOf === 'function' ? app.statsRuntime.abilitiesOf(name) : null),
        traitNamesOf: (name) => (app.statsRuntime && typeof app.statsRuntime.traitNamesOf === 'function' ? app.statsRuntime.traitNamesOf(name) : null),
        statsFavorOverview: () => (app.statsRuntime && typeof app.statsRuntime.favorOverview === 'function' ? app.statsRuntime.favorOverview() : null),
        statsProtagonistLookup: () => (app.statsRuntime && typeof app.statsRuntime.protagonistLookup === 'function' ? app.statsRuntime.protagonistLookup() : null),
        statsProtagonistBlock: () => (app.statsRuntime && typeof app.statsRuntime.protagonistBlock === 'function' ? app.statsRuntime.protagonistBlock() : null),
        onStatsUpdated: (handler) => events.on('igs:stats-updated', handler),
        isStatsEnabled: () => {
            const snap = getUnifiedSettingsSnapshot() || {};
            return Boolean((snap.bridge && snap.bridge.stats && snap.bridge.stats.enabled === true) || combatExpansionEnabled(snap.readerSettings));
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
        statsNotices: () => (app.statsRuntime ? app.statsRuntime.notices() : []),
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
                const heroName = (typeof illustrationMessageHost.getUserName === 'function' && String(illustrationMessageHost.getUserName() || '').trim()) || '主角';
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
        itemLedger: itemCg.itemLedger,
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
        typeAndSend,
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
        setCombatGear: typeof combatServices.setGear === 'function' ? (name, gearId, equip, slotIndex) => combatServices.setGear(name, gearId, equip, null, slotIndex) : undefined,
        useCombatInventoryItem: undefined,
        getCombatHeroInventory: undefined,
        setCombatHeroGear: undefined,
        sellCombatHeroItem: undefined,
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
        resumeReply: () => hostAdapter.resumeReply?.() || { ok: false, reason: 'reply-host-not-ready' },
        setInputText(text) {
            return typeof hostAdapter.setInputText === 'function' ? hostAdapter.setInputText(text) : { ok: false, reason: 'missing-input-api' };
        },
        fillEmptyInputText(text, fillOptions) {
            return typeof hostAdapter.fillEmptyInputText === 'function' ? hostAdapter.fillEmptyInputText(text, fillOptions) : { ok: false, reason: 'missing-readable-input' };
        },
        reopenReader(mode) {
            return publicApi && typeof publicApi.openLatestAvailable === 'function'
                ? publicApi.openLatestAvailable(mode)
                : { ok: false, reason: 'public-api-not-ready' };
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
    });

    publicApi = createPublicApi(app);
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
    publicApi.journalTables = () => chatStore.get().journalTables;
    publicApi.pendingFloorNoteQueue = pendingFloorNoteQueue;
    publicApi.turnComposer = turnComposer;
    publicApi.turnInputBar = turnInputBar;
    publicApi.slotGuard = slotGuard;
    publicApi.explorationStatus = explorationStatus;
    publicApi.campPanel = campPanel;
    publicApi.openCampPanel = (opts = {}) => campPanel.open(opts);
    publicApi.closeCampPanel = () => campPanel.close();
    publicApi.toggleCampPanel = (opts = {}) => campPanel.toggle(opts);
    publicApi.survivorNpcChat = survivorNpcChat;
    publicApi.spriteCache = spriteCache;
    publicApi.spriteProvider = spriteProvider;
    publicApi.spriteEditor = spriteEditor;
    publicApi.openSpriteEditor = (opts = {}) => spriteEditor.open(opts);
    publicApi.combatOutbox = combatOutbox;
    publicApi.expeditionPanel = expeditionPanel;
    publicApi.openExpeditionPanel = (opts = {}) => expeditionPanel.open(opts);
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
        return joinSurvivorNarrativeTable(targetState, readTableFn);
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
            state: replayJournal(snap.turns, effectiveConfig, {
                sessionId: snap.sessionId || 'session',
                getAbilityScore: readSurvivalAbilityScore,
                ...(handlers && typeof handlers === 'object' ? handlers : {}),
            }),
        };
    };
    publicApi.replayCampWithDrafts = async ({ config = null, cardOverride = null, handlers = {}, force = false } = {}) => {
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
        const pending = await collectPendingDraftsForSnapshot(draftsStore, snap);
        const pendingItems = pending.ok ? pending.items : [];
        const pendingOps = pendingItems.map((item) => item.op);
        const replayed = replayWithPendingDrafts(snap.turns, pendingOps, resolvedConfig, {
            sessionId: snap.sessionId || 'session',
            getAbilityScore: readSurvivalAbilityScore,
            ...(handlers && typeof handlers === 'object' ? handlers : {}),
        });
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
            pendingItems,
            pendingOps,
            authoritative: replayed.authoritative,
            preview: replayed.preview,
            pendingAccepted: replayed.pendingAccepted,
            pendingRejected: replayed.pendingRejected,
        };
    };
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

    const offLogicalSource = logicalSource.subscribe((ev) => {
        if (!state.destroyed) {
            events.emit('igs:logical-source-updated', ev);
            if (ev?.snapshot?.ok === true && Array.isArray(ev.snapshot.turns)) {
                void combatOutbox.acknowledgePublishedReports?.(ev.snapshot.turns).catch(() => {});
            }
        }
    });
    void logicalSource.read().catch(() => {});
    if (options.autoAttachExplorationPill !== false && globalObject?.document?.body) {
        explorationStatus.mount();
    }
    if (options.autoAttachCampLauncher !== false && globalObject?.document?.body) {
        campPanel.mountLauncher();
    }
    const openLatestAny = publicApi.openLatestAvailable;
    const openLatestQuiet = (...args) => (noChatOpen(globalObject)
        ? (notifyOpenFailure(globalObject, 'no-chat'), Promise.resolve({ ok: false, reason: 'no-chat', notified: true }))
        : openLatestAny(...args));
    publicApi.openLatestAvailable = (...args) => Promise.resolve()
        .then(() => openLatestQuiet(...args))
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

    attachPublicApi(globalObject, publicApi);

    app.magicWandEntry = options.magicWandEntry || createMagicWandEntry({
        ...(options.magicWandEntryOptions || {}),
        global: globalObject,
        media,
        version: app.version,
        label: '末日求生 · IGS 生存版',
        open: (mode) => openLatestQuiet(mode),
        resolveMode: () => {
            const snapshot = publicApi.getUnifiedSettings({});
            return snapshot && (snapshot.readerMode || snapshot.bridge && snapshot.bridge.openMode) || 'pc';
        },
    });
    app.extensionPanel = options.extensionPanel || createExtensionPanel({
        global: globalObject,
        label: '末日求生 · IGS 生存版',
        openSettings: () => publicApi.openSettings({}),
        openReader: () => publicApi.openLatestAvailable(),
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
        return [...group].map((n) => String(n || '').trim()).filter(Boolean);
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
        for (const name of names) {
            if (name === '主角') {
                const own = String((c && c.powerUserSettings && c.powerUserSettings.persona_description) || '').trim();
                let world = '';
                const userName = String((c && c.name1) || '').trim();
                if (userName) {
                    try {
                        const wi = await statsWorldInfo({ description: userName });
                        if (wi && wi.ok && wi.text) world = stripNotes(wi.text);
                    } catch { /* ignore */ }
                }
                out.push({ name, summary: [own, world].filter(Boolean).join('\n'), own, world });
                continue;
            }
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

    const statsRuntime = createStatsRuntime({
        getContext: resolveTavernContext,
        originStats: () => null,
        userCharacter: () => String((peekBridge().sceneAssets || {}).userCharacter || ''),
        characterAliases: () => (peekBridge().sceneAssets || {}).characterAliases || {},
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
        readSheetContext: createStatsSheetContext(globalObject, { resolveWorldInfo: statsWorldInfo, aliasesOf: aliasGroupOf }),
        plotSetting: () => '',
        tablePeople: () => {
            if (!globalObject.AutoCardUpdaterAPI) return [];
            const read = createShujukuClient(globalObject.AutoCardUpdaterAPI).readTables();
            if (!read || read.ok === false) return [];
            const hudTables = resolveStatusHudPicks(((getUnifiedSettingsSnapshot() || {}).readerSettings || {}).statusHud, read);
            return [...new Set([...buildRelationshipModel(read).people, ...buildFavorOverviewModel(read, hudTables).people].map((p) => p.name))];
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
            const promptContext = collectPromptContext(resolveTavernContext(), { document: globalObject.document });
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
        resumeReply: () => hostAdapter.resumeReply?.(),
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
        const paging = resolveSentencePagingMigration(bridge);
        bridge.sentencePaging = paging.sentencePaging;
        bridge.dialogueSentencePaging = paging.dialogueSentencePaging;
        bridge.sentencePagingMigrationVersion = paging.sentencePagingMigrationVersion;
        if (bridge.sceneAssets && typeof bridge.sceneAssets === 'object' && !Array.isArray(bridge.sceneAssets)) {
            bridge.sceneAssets = {
                ...bridge.sceneAssets,
                promptRule: normalizeScenePromptRule(bridge.sceneAssets.promptRule),
            };
        }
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
        const prevHiddenEntries = Array.isArray(baseReaderSettings?.statusHud?.hiddenEntries)
            ? baseReaderSettings.statusHud.hiddenEntries : [];
        const mergedHiddenEntries = Array.from(new Set([...prevHiddenEntries, ...SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES]));
        const resolvedReaderSettings = {
            ...baseReaderSettings,
            // 计划第 9 节：生存版默认对话皮肤设为 wasteland-rust（废土锈铁），用户显式改过则尊重已存值。
            dialogSkin: (typeof baseReaderSettings.dialogSkin === 'string' && baseReaderSettings.dialogSkin.trim())
                ? baseReaderSettings.dialogSkin
                : DIALOG_SKIN_WASTELAND_RUST,
            statusHud: {
                ...(baseReaderSettings.statusHud && typeof baseReaderSettings.statusHud === 'object' ? baseReaderSettings.statusHud : {}),
                hiddenEntries: mergedHiddenEntries,
            },
        };
        if (combatExpansionEnabled(resolvedReaderSettings) && bridge.stats?.enabled !== true) {
            bridge.stats = { ...(bridge.stats || {}), enabled: true };
        }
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
        }
        if (combatExpansionEnabled(readerSettingsByMode.default) && nextBridge.stats?.enabled !== true) {
            nextBridge.stats = { ...(nextBridge.stats || {}), enabled: true };
        }
        const nextStatsOn = Boolean(nextBridge.stats?.enabled === true || combatExpansionEnabled(readerSettingsByMode.default));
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

    function resolveCombatPromptSegments(readerSettings, generationType) {
        let statsOwns = false;
        try { statsOwns = typeof app.statsRuntime?.promptActive === 'function' && app.statsRuntime.promptActive(generationType) === true; } catch { statsOwns = false; }
        const promptContext = collectPromptContext(resolveTavernContext(), { document: globalObject.document });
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
        const promptContext = collectPromptContext(resolveTavernContext(), { document: globalObject.document });
        const outfitContext = { previousAiTexts: promptContext.previousAiTexts,
            sourceFilter: unified.bridge?.sourceFilter, virtualRegex: unified.bridge?.virtualRegex };
        if (sceneAssets && sceneAssets.promptAdaptive === false) {
            return injectLegacyPromptRules(sceneAssets, readerSettings, { ancient, eraRule, placement, metaDigestRule, outfitContext, combatSegments: combatPrompt.segments });
        }
        if (generationType === 'impersonate' || generationType === 'quiet') {
            promptInjector.clear();
            return { ok: true, reason: 'generation-type-skipped' };
        }
        const sceneOn = Boolean(sceneAssets && sceneAssets.enabled && scenePromptRuleEnabled(sceneAssets) && sceneAssets.promptRule);
        const entries = sceneAssets && sceneAssets.promptEntries;
        const triggers = resolvePromptTriggers({ ...promptContext, entries });
        const grammar = buildTagGrammar({
            readerSettings,
            sceneRule: sceneOn ? resolvePromptRuleContent(sceneAssets, { compact: true, presentText: promptContext.presentText, ...outfitContext }) : '',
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
        return promptInjector.inject(grammar.system, { placement, depth0Content, segments });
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
        return promptInjector.inject(rules.join('\n\n'), combatSegments.length ? { placement, depth0Content, segments: combatSegments } : { placement, depth0Content });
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
            chatStore.reset();
            combatServices.resetChat();
            if (!startupReady) { resync(); return; }
            combatServices.refreshGrowth();
            prepareCombatProtagonist();
            chatChangedTimer = setTimer(() => {
                chatChangedTimer = null;
                if (state.destroyed || !startupReady) return;
                prepareCombatProtagonist();
            }, 2000);
            chatChangedTimer?.unref?.();
            resync();
        };
        const bindings = [
            [eventTypes.CHAT_CHANGED, onChatChanged],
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
        let finish;
        destroying = new Promise(resolve => { finish = resolve; });
        const tasks = [];
        const close = callback => {
            try { tasks.push(Promise.resolve(callback())); }
            catch (error) { tasks.push(Promise.reject(error)); }
        };
        close(clearStartupTimer);
        close(clearChatChangedTimer);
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
        close(() => expeditionPanel.destroy?.());
        close(() => spriteEditor.destroy?.());
        close(() => campPanel.destroy?.());
        close(() => explorationStatus.destroy?.());
        close(() => slotGuard.destroy?.());
        close(() => turnInputBar.destroy?.());
        close(() => logicalSource.destroy?.());
        close(() => unregisterZeroLayerRuntime(globalObject, zeroLayerRuntime));
        close(() => readerImageService.destroy?.());
        close(() => app.igsUi?.destroy?.());
        close(() => app.magicWandEntry?.destroy?.());
        close(() => app.extensionPanel?.destroy?.());
        close(() => media.destroy());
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
