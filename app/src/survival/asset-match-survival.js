// 生存版资产匹配包装器（通过 build-survival.js WRAPPER_PASSTHROUGH 注入，上游 scene/asset-match.js 零改动）：
// 背景解析严格优先级：用户手动上传背景 > 生存版预置 8 张废土场景背景图自动匹配（绝不留纯黑空背景，也不触发 AI 实时生图）。

export {
    GENERATED_ASSET_URL_PREFIX,
    isGeneratedAssetUrl,
    generatedAssetIdOf,
    normalizeGeneratedLibrary,
    setGeneratedExpressionImage,
    setGeneratedExpressionNote,
    bindGeneratedSprite,
    bindGeneratedBackground,
    addGeneratedAssetToLibrary,
    renameGeneratedLibraryEntry,
    removeGeneratedLibraryEntry,
    collectGeneratedImageIds,
    fileGeneratedHoldings,
    transferGeneratedLibraryEntry,
    resolveSpriteAsset,
    resolveNudeSpriteAsset,
    isNonSpriteSpeaker,
    collectAssetNeeds,
    tempAssetKeyOf,
} from '../scene/asset-match.js';

import { resolveBackgroundAsset as resolveOriginalBackgroundAsset } from '../scene/asset-match.js';
import { matchSurvivalBackground } from './survival-bg-catalog.js';

export function resolveBackgroundAsset(sceneState, ctx = {}) {
    const hit = resolveOriginalBackgroundAsset(sceneState, ctx);
    if (hit && hit.url && hit.source === 'user') {
        return hit;
    }

    let campEstablished = false;
    let fallbackText = '';
    try {
        const resolverCtx = typeof globalThis !== 'undefined' && typeof globalThis.__IGS_SURVIVAL_BG_CONTEXT__ === 'function'
            ? globalThis.__IGS_SURVIVAL_BG_CONTEXT__()
            : null;
        if (resolverCtx && typeof resolverCtx === 'object') {
            campEstablished = resolverCtx.campEstablished === true;
            fallbackText = String(resolverCtx.fallbackText || '');
        }
    } catch { /* ignore */ }

    const matched = matchSurvivalBackground(sceneState, { campEstablished, fallbackText });
    if (matched && matched.url) {
        return {
            ...(hit || {}),
            url: matched.url,
            source: matched.source,
            quality: 'preset',
            matchedSceneName: matched.sceneName,
            needsGeneration: false,
        };
    }
    return hit;
}
