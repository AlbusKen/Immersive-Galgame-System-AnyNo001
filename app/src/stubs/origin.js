// 生存版禁用桩：origin-* 与 scene/origin/** 随身系统模块。
// 仅保留 points-policy / combat ledger 依赖的纯数学与空记录兼容函数，不携带任何 Origin 业务逻辑。
import { disabledController, featureDisabled, featureDisabledAsync } from './feature-disabled.js';

export const ORIGIN_PANEL_STYLE_TEXT = '';
export const ORIGIN_DERIVED_TOKENS = '';
export const ORIGIN_CREDIT = '';
export const ORIGIN_DEFAULT_NAME = '';
export const ORIGIN_MODS = Object.freeze([]);
export const ORIGIN_MOD_LABELS = Object.freeze({});
export const ORIGIN_PERSONALITIES = Object.freeze([]);
export const ORIGIN_REPO_URL = '';
export const ORIGIN_ECON_STYLES = Object.freeze([]);

// 纯哈希函数（cyrb53），供 points-policy 生成稳定指纹使用。
export function hash53(str, seed = 0) {
    const text = String(str ?? '');
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function isAiMsg(m) {
    return !!(m && !m.is_user && !(m.is_system && (m.name === 'System' || (m.extra && m.extra.type))));
}

export function isOriginRecord() { return false; }
export function mergeOriginRecords() { return { ok: true, raw: null, revision: null }; }
export function originPointsOf() { return { ok: true, balance: 0 }; }

export function createOriginRuntime() {
    return {
        ...disabledController(),
        rawStats: () => null,
    };
}

export function originLegacyActive() { return false; }

export function createOriginStore() {
    return {
        read: () => featureDisabled({ raw: null, revision: null }),
        write: () => featureDisabledAsync(),
        reset: () => featureDisabledAsync(),
    };
}

export function createOriginPageController() {
    return {
        ...disabledController(),
        escape: () => false,
        reload: () => featureDisabled(),
    };
}
export function resolveOriginBinding() { return null; }
export function getAttachedOrigin() { return null; }
export function originChatStatus() { return { ok: false, reason: 'feature-disabled', active: false }; }
export function runAttachedOriginOp() { return featureDisabledAsync(); }
export function normalizeOriginSettings() { return { enabled: false }; }
export function originEconStyle() { return 'off'; }
