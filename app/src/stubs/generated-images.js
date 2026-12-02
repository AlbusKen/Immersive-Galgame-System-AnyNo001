// 生存版禁用桩：generated-images/** 全部生图、插图、NAI、画师与提示词写词服务。
// 所有操作均 fail-closed 返回 { ok: false, reason: 'feature-disabled' }，不探测宿主。
import { featureDisabled, featureDisabledAsync, noop, noopUnsubscribe } from './feature-disabled.js';

export const IMAGE_ACTIVITY_EVENT = 'igs:image-activity';
export const ILLUSTRATION_PROGRESS_EVENT = 'igs:illustration-progress';
export const ILLUSTRATION_UPDATED_EVENT = 'igs:illustration-updated';
export const GENERATED_ASSET_UPDATED_EVENT = 'igs:generated-asset-updated';
export const IMAGE_JOB_LOG_STORAGE_KEY = 'igs:image-job-log:v1';
export const LLM_CALL_LOG_STORAGE_KEY = 'igs:llm-call-log:v1';

export const NSFW_COUNT_MAX = 16;
export const CONSISTENCY_MODEL_OPTIONS = Object.freeze([]);
export const EMBEDDED_PHONE_MAX_WIDTH = 640;
export const NAI_OFFICIAL_MODELS = Object.freeze([]);
export const PROMPT_KINDS = Object.freeze([]);
export const BUILTIN_PROMPTS = Object.freeze({});
export const SCENE_DICTIONARY = Object.freeze({});

const clampInt = (v, min, max, fallback) => {
    const n = Math.round(Number(v));
    return v == null || v === '' || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};
const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);

export function normalizeAutoIllustrationSettings(value) {
    const src = value && typeof value === 'object' ? value : {};
    const llm = src.llm && typeof src.llm === 'object' ? src.llm : {};
    return {
        enabled: false,
        cgEnabled: false,
        consistencyStrength: 0.6,
        consistencyModel: '',
        nsfwEnabled: false,
        nsfwCount: 1,
        interludeEnabled: false,
        interludeProbability: 0,
        interludeMaxCount: 1,
        backfillOldFloors: false,
        retry: { enabled: false, times: 0 },
        assets: {
            spriteEnabled: false,
            outfitAutoGenerate: false,
            backgroundEnabled: false,
            strictMatch: false,
            creatureAutoProfile: false,
            dayFirst: false,
            maxPerFloor: 1,
            spriteSize: '832x1216',
            backgroundSize: '1216x832',
            cgSize: '',
            anchoredWidth: 0,
            anchoredHeight: 0,
            templates: {},
        },
        llm: {
            source: llm.source === 'openai' ? 'openai' : 'tavern',
            presetName: str(llm.presetName),
            endpoint: str(llm.endpoint),
            apiKey: str(llm.apiKey),
            model: str(llm.model),
            contextFloors: clampInt(llm.contextFloors, 0, 3, 1),
            timeoutMs: clampInt(llm.timeoutMs, 10000, 300000, 90000),
            jailbreakHead: str(llm.jailbreakHead),
            jailbreakTail: str(llm.jailbreakTail),
            includeHeaders: str(llm.includeHeaders),
            includeBody: str(llm.includeBody),
            excludeBody: str(llm.excludeBody),
        },
        nai: {
            transport: 'direct',
            endpoint: '',
            apiKey: '',
            model: '',
            effort: '',
            size: '832x1216',
            steps: 28,
            scale: 5,
            sampler: '',
            noiseSchedule: '',
            artistPrefix: '',
            negativePrompt: '',
            artistByKind: {},
            artistLibrary: { items: [], selectedId: '' },
            timeoutMs: 90000,
            minIntervalEnabled: false,
            directorEmotion: false,
            expressionRoute: 'full',
            minIntervalMs: 0,
            cloudQueue: { enabled: false, endpoint: '', timeoutMs: 30000 },
        },
    };
}

export function isStrictBackgroundMatch() { return false; }

export function normalizeItemImageSettings() {
    return { enabled: false, autoGenerate: false, maxPerFloor: 0 };
}

export function mergeLegacyNaiSettings(autoIllustration) {
    return normalizeAutoIllustrationSettings(autoIllustration);
}

export function normalizeImageSourceMode() { return 'disabled'; }

export function describeLlmReady(llm) {
    const cfg = llm && typeof llm === 'object' ? llm : {};
    if (cfg.presetName && String(cfg.presetName).trim()) return { ok: true, mode: 'shujuku-preset' };
    if (cfg.source === 'openai') {
        const ready = Boolean(str(cfg.endpoint).trim() && str(cfg.model).trim());
        return ready ? { ok: true, mode: 'openai' } : { ok: false, reason: 'llm-not-configured' };
    }
    return { ok: true, mode: 'tavern' };
}

export function readCgViewport() { return { width: 1216, height: 832, portrait: false }; }
export function readWindowViewport() { return { width: 1216, height: 832, portrait: false }; }
export function resolutionNearCap() { return false; }
export function isPortraitTouchWindow(win) {
    if (!win || !(win.innerWidth > 0) || !(win.innerHeight > win.innerWidth)) return false;
    try { return typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches; } catch { return false; }
}
export function cgSizeForMode(backgroundSize, mode, viewport) {
    const base = String(backgroundSize || '').trim() || '1216x832';
    const portrait = mode === 'mobile' || Boolean(viewport && viewport.portrait === true);
    return portrait ? '832x1216' : base;
}

export function createGenerationQueue() {
    return {
        enqueue: () => featureDisabledAsync(),
        cancel: () => featureDisabled(),
        clear: () => featureDisabled(),
        getState: () => ({ ok: false, reason: 'feature-disabled', pending: 0 }),
    };
}

export function createReaderImageService() {
    return {
        registerProviders: () => featureDisabled(),
        collect: () => featureDisabledAsync({ images: [] }),
        generate: () => featureDisabledAsync(),
        regenerate: () => featureDisabledAsync(),
        save: () => featureDisabledAsync(),
        test: () => featureDisabledAsync(),
        fetchModels: () => featureDisabledAsync({ models: [] }),
        destroy: () => featureDisabled(),
    };
}

export function createNaiOfficialClient() {
    return {
        generate: () => featureDisabledAsync(),
        test: () => featureDisabledAsync(),
        fetchModels: () => featureDisabledAsync({ models: [] }),
    };
}

export function createImageBackend() {
    return {
        generate: () => featureDisabledAsync(),
        generateForReader: () => featureDisabledAsync(),
        testForReader: () => featureDisabledAsync(),
        describeEdit: () => featureDisabledAsync(),
        edit: () => featureDisabledAsync(),
    };
}

export function createBuiltinImageTaskRuntime() {
    return {
        start: () => featureDisabled(),
        stop: () => featureDisabled(),
        dispose: () => featureDisabled(),
        resolve: () => featureDisabled(),
    };
}

export function createImagePromptLlm(secondaryLlm) {
    return secondaryLlm || {
        request: () => featureDisabledAsync(),
        fetchModels: () => featureDisabledAsync({ models: [] }),
    };
}

export function createAutoIllustrationService() {
    return {
        start: () => featureDisabled(),
        stop: () => featureDisabled(),
        clearCache: noop,
        processMessage: () => featureDisabledAsync(),
        standaloneCgStatus: () => ({ status: 'disabled', url: '' }),
        paintStandaloneCg: () => featureDisabledAsync(),
        floorCgStatus: () => ({ status: 'disabled', slots: [] }),
        whenFloorSettled: () => Promise.resolve({ ok: false, reason: 'feature-disabled' }),
        getIllustrationUrl: () => featureDisabledAsync({ url: '' }),
        clearIllustration: () => featureDisabledAsync(),
        clearFloorIllustrations: () => featureDisabledAsync(),
        generateForFloor: () => featureDisabledAsync(),
        rerollSlot: () => featureDisabledAsync(),
        rerollFloor: () => featureDisabledAsync(),
        preflightConsistency: () => featureDisabledAsync(),
        redrawConsistency: () => featureDisabledAsync(),
        acceptConsistency: () => featureDisabledAsync(),
        cancelConsistency: () => featureDisabled(),
        describeConsistency: () => null,
    };
}

export function createAssetGenerationService() {
    return {
        start: () => featureDisabled(),
        stop: () => featureDisabled(),
        clearCache: noop,
        usesCharacterTemplates: () => false,
        processMessage: () => featureDisabledAsync(),
        resolveUrl: () => '',
        resolveThumbUrl: () => '',
        thumbSourceId: () => '',
        isMissingImage: () => false,
        hasMissingImages: () => false,
        isUnavailableImage: () => false,
        hasUnavailableImages: () => false,
        tempBackground: () => null,
        tempSceneTime: () => null,
        tempSprite: () => null,
        tempSpriteTags: () => [],
        tempSpriteForOutfit: () => null,
        listReview: () => [],
        reviewPage: () => ({ items: [], total: 0, page: 1, pages: 1 }),
        listTemp: () => [],
        tempPage: () => ({ items: [], total: 0, page: 1, pages: 1 }),
        changeTempPage: () => featureDisabled(),
        retryMetadata: () => featureDisabledAsync(),
        readRecord: () => null,
        getRecord: () => null,
        setStatus: () => featureDisabledAsync(),
        deleteImages: () => featureDisabledAsync(),
        getImageDataUrl: () => featureDisabledAsync({ dataUrl: '' }),
        getImagePrompt: () => featureDisabledAsync({ prompt: '' }),
        saveImagePrompt: () => featureDisabledAsync(),
        readStoredImage: () => featureDisabledAsync({ dataUrl: '' }),
        readStoredImageRecord: () => featureDisabledAsync({ record: null }),
        writeStoredImage: () => featureDisabledAsync(),
        importAssetImage: () => featureDisabledAsync(),
        prepareExternalSpriteDna: () => featureDisabledAsync(),
        generateMissing: () => featureDisabledAsync(),
        generateExpressionSet: () => featureDisabledAsync(),
        generateExpressionImage: () => featureDisabledAsync(),
        paintDirectorExpressions: () => featureDisabledAsync(),
        supportsDirectorExpressions: () => false,
        directorExpressionStatus: () => ({ status: 'disabled' }),
        paintFaceExpressions: () => featureDisabledAsync(),
        faceExpressionStatus: () => ({ status: 'disabled' }),
        paintExpressionCaptions: () => featureDisabledAsync(),
        generateCharacterSprite: () => featureDisabledAsync(),
        generateCharacterAvatar: () => featureDisabledAsync(),
        generateSceneVariants: () => featureDisabledAsync(),
        writeWardrobePrompt: () => featureDisabledAsync(),
        paintWardrobeReference: () => featureDisabledAsync(),
        getEditableImage: () => featureDisabledAsync(),
        saveMatteEdit: () => featureDisabledAsync(),
        imageAvailability: () => ({ ok: false, reason: 'feature-disabled' }),
        retryImageRead: () => featureDisabledAsync(),
        clearImageReadFailures: noop,
        waitForFloor: () => Promise.resolve(),
        prewarmCombatFloor: () => featureDisabledAsync(),
    };
}

export function createStoryOutfitService() {
    return {
        start: () => featureDisabled(),
        stop: () => featureDisabled(),
        dispose: noop,
        clearCache: noop,
        subscribe: noopUnsubscribe,
        list: () => [],
        prepareFloorDirectives: () => ({ context: null, directives: [] }),
        observe: () => ({ ok: false, reason: 'feature-disabled' }),
        autoGenerate: () => featureDisabledAsync(),
        defer: () => featureDisabled(),
        retry: () => featureDisabledAsync(),
        alias: () => featureDisabledAsync(),
        adopt: () => featureDisabledAsync(),
        generate: () => featureDisabledAsync(),
        resolve: () => null,
        processMessage: () => featureDisabledAsync(),
    };
}

export function createInpaintTransaction() {
    return {
        run: () => featureDisabledAsync(),
        cancel: () => featureDisabled(),
    };
}

export function createPromptSchemeReader() {
    return () => featureDisabled();
}

export function createImageJobLog() {
    return {
        add: noop,
        list: () => [],
        clear: () => featureDisabled(),
        prune: noop,
    };
}

export function trackImageActivity(backend) { return backend; }
export function blockImageBackend(backend) { return backend; }
export function forumBlocksImages() { return false; }
export function withImagesBlocked(bridge) { return bridge; }
export function protectedAssetImageIds() { return new Set(); }

export function preserveConfiguredArtists(value) { return { ok: true, value: value || {} }; }
export function collectDomRegenerateButtonCandidates() { return []; }
export function promptProvenance() { return null; }
export function formatEditablePrompt() { return ''; }
export function formatStoredPrompt() { return ''; }
export function normalizeStoredPrompt(value) { return value || ''; }
export function parseEditablePrompt() { return featureDisabled(); }
export function characterPromptRecovery() { return featureDisabled(); }
export function clearCurrentCg() { return featureDisabledAsync(); }
export function faceBoxFromScan() { return null; }
export function normalizeFaceBox() { return null; }
export function findDbgenApi() { return null; }
export function formatImageJobLogText() { return ''; }
export function normalizeImageJobLogSettings() { return { retainDays: 7, maxEntries: 100 }; }
export function formatImageJobLogTime() { return ''; }
export function imageJobLogLevelLabel(level) { return String(level || ''); }
export function clearPromptCaptures() { return featureDisabled(); }
export function formatAllPromptCaptures() { return ''; }
export function formatPromptCapture() { return ''; }
export function listPromptCaptures() { return []; }
export function formatCaptureTime() { return ''; }
export function promptCaptureKindLabel(kind) { return String(kind || ''); }
export function isImageSeed() { return false; }
export function normalizeNaiCloudQueue() { return { enabled: false, endpoint: '', timeoutMs: 30000 }; }
export function normalizeNaiEffort() { return ''; }
export function isNaiMediumModel() { return false; }
export function resolveNaiEffortSettings() { return { supported: false, value: '' }; }
export function supportsNaiEffort() { return false; }
export function normalizeArtistByKind() { return {}; }
export const onImageActivity = noopUnsubscribe;
