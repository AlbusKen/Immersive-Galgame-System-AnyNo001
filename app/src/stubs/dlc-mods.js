// 生存版禁用桩：mods/**、api/dlc-api 与 visual/igs-ui/dlc-* 全部 DLC / 外部皮肤 / Mod 预设模块。
import { featureDisabled, noopUnsubscribe } from './feature-disabled.js';

export const DLC_API_VERSION = 0;

export function createStageFxApi() {
    return {
        register: () => featureDisabled(),
        unregister: () => featureDisabled(),
        get: () => null,
        list: () => [],
    };
}

export function createUiSkinsApi() {
    return {
        register: () => featureDisabled(),
        unregister: () => featureDisabled(),
        get: () => null,
        list: () => [],
    };
}

export function drainDlcQueue() { return featureDisabled(); }
export function cancelDlcFx() { return featureDisabled(); }
export function hasDlcFx() { return false; }
export function syncDlcFx() { return featureDisabled(); }
export function dlcBorrowSkin() { return ''; }
export function dlcSkinVersion() { return 0; }
export function getDlcSkin() { return null; }
export function isDlcSkinId() { return false; }
export function listDlcSkins() { return []; }
export function onDlcSkinsChange() { return noopUnsubscribe(); }
export function guardDlcCss() { return { css: '', warnings: [] }; }
export function isSafeAssetUrl() { return false; }
export function rescopeSkinRules() { return ''; }
export function resolveDlcFxPromptRule() { return ''; }
export function loadMods() { return featureDisabled({ mods: [] }); }
export function registerMod() { return featureDisabled(); }
export function listDlcPresets() { return []; }
export function applyDlcPreset() { return featureDisabled(); }
