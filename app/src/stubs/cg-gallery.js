// 生存版禁用桩：CG 库、生图审核、抠图编辑器、NAI 配额/画师库/生图提示词编辑器、剧情衣装生成等模块。
import { disabledController, featureDisabled, featureDisabledAsync, noopUnsubscribe } from './feature-disabled.js';

export const CG_GALLERY_STYLE_TEXT = '';
export const CG_PORTRAIT_STYLE_TEXT = '';
export const ASSET_REVIEW_STYLE_TEXT = '';
export const ITEM_IMAGE_VIEWER_STYLE_TEXT = '';

export function createCgGalleryPanel() {
    return {
        ...disabledController(),
        whenIdle: () => Promise.resolve(),
    };
}
export function createCgLibraryView() {
    return {
        statusText: () => '',
        tileOf: () => ({ url: '', state: 'disabled', reason: 'feature-disabled' }),
        refresh: () => featureDisabledAsync(),
        destroy: () => featureDisabled(),
    };
}
export function runCgConsistencyAction() { return featureDisabledAsync(); }
export function applyCgPortrait() { return featureDisabled(); }
export function enterCgPortraitEdit() { return featureDisabled(); }
export function renderAssetReviewPanel() { return ''; }
export function openItemImageViewer() { return featureDisabled(); }
export function closeItemImageViewer() { return featureDisabled(); }

export function createItemAndCgServices() {
    return {
        itemImages: disabledController(),
        cgGallery: {
            ...disabledController(),
            syncIndex: () => featureDisabledAsync({ entries: [] }),
        },
        itemLedger: disabledController(),
        onItemImageUpdated: noopUnsubscribe,
    };
}

export function createCharacterReferenceRecovery() {
    return () => featureDisabledAsync();
}

export function createStoryOutfitRuntime() {
    return {
        ...disabledController(),
        prepareFloorDirectives: () => ({ context: null, directives: [] }),
        observe: () => featureDisabled(),
        autoGenerate: () => featureDisabledAsync(),
    };
}

export function handleEventCgAction() { return featureDisabledAsync(); }
export function renderEventCgList() { return ''; }
export function withCharacterDnaDraftSync(target) { return target; }
export function needsSettingsExternalSpriteDna() { return false; }
export function prepareSettingsExternalSpriteDna() { return featureDisabledAsync(); }
export function handleImagePromptAction() { return featureDisabledAsync(); }
export function createImagePromptEditor() {
    return {
        state: { preset: null, baseRevision: 0, draftRevision: 0, dirty: false, status: 'feature-disabled', errors: {}, preview: null },
        initialize: () => featureDisabled(),
    };
}
export function pickImagePromptFile() { return featureDisabledAsync(); }
export function describeFailure(reason) { return String(reason || 'feature-disabled'); }
export function imagePromptStatusClass() { return ''; }
export function imagePromptStatusText() { return ''; }
export function renderImagePromptPanel() { return ''; }
export function renderPromptKindsPanel() { return ''; }
export function clearNaiQuota() { return featureDisabled(); }
export function syncNaiQuota() { return featureDisabledAsync(); }
export function querySettingsNaiQuota() { return featureDisabledAsync(); }
export function renderNaiQuota() { return ''; }
export function handleArtistLibraryAction() { return featureDisabledAsync(); }
export function setArtistSelection() { return featureDisabled(); }
export function renderArtistSelector() { return ''; }
export function renderGlobalArtistRow() { return ''; }
export function handleOutfitAction() { return featureDisabledAsync(); }
export function guardDefaultOutfitImages() { return featureDisabled(); }
export function loadMatteEditor() { return featureDisabledAsync(); }
export function mountMatteEditor() { return featureDisabled(); }
export function createCanvasImageCodec() {
    return { encode: () => featureDisabledAsync(), decode: () => featureDisabledAsync() };
}
