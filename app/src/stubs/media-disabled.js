// 生存版禁用桩：media/cg-*、media/illustration-*、generated-asset-store、alpha-matte、matte-*、tavern-map-images 等。
// 不打开禁用 IndexedDB，不探测宿主，所有操作 fail-closed 返回 { ok: false, reason: 'feature-disabled' }。
import { featureDisabled, featureDisabledAsync } from './feature-disabled.js';

function disabledStore() {
    return {
        get: () => featureDisabledAsync(),
        getImage: () => featureDisabledAsync(),
        readImage: () => featureDisabledAsync(),
        put: () => featureDisabledAsync(),
        set: () => featureDisabledAsync(),
        delete: () => featureDisabledAsync(),
        deleteImage: () => featureDisabledAsync(),
        clear: () => featureDisabledAsync(),
        list: () => Promise.resolve([]),
        auditImages: () => Promise.resolve([]),
        setReferenceResolver: () => {},
        close: () => featureDisabled(),
    };
}

export function createIndexedDbCgIndexStore() { return disabledStore(); }
export function createIndexedDbIllustrationStore() { return disabledStore(); }
export function createIndexedDbGeneratedAssetStore() { return disabledStore(); }
export function createIndexedDbAssetThumbStore() { return disabledStore(); }
export function createAssetThumbnailer() { return () => featureDisabledAsync(); }
export function withCgIndexSync(store) { return store || disabledStore(); }
export function withTavernIllustrationFiles(store) { return store || disabledStore(); }
export function withTavernGeneratedAssetFiles(store) { return store || disabledStore(); }
export function createAlphaMatte() { return () => featureDisabledAsync(); }
export function disposeMapImageRepository() { return featureDisabled(); }
export function downloadCgEntry() { return featureDisabledAsync(); }
export function downloadCgZip() { return featureDisabledAsync(); }
export function cgReasonText() { return '该功能在生存版已停用'; }
export function cgEntryFromPhoto() { return null; }
export function floorKeyOf(messageId, swipeId) { return `${messageId ?? ''}:${swipeId ?? 0}`; }
export function isMatteUnlocked() { return false; }
export function isMatteEntry() { return false; }
export function isMatteQueryBlocked() { return false; }
export function tryToggleMatteUnlock() { return featureDisabled({ unlocked: false }); }
export function readReferenceImageUrl() { return Promise.resolve(null); }
export function createCanvasImageCodec() {
    return {
        encode: () => featureDisabledAsync(),
        decode: () => featureDisabledAsync(),
    };
}
