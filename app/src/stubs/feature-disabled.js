// 生存版功能禁用桩公共辅助：统一返回 { ok: false, reason: 'feature-disabled' }，不探测宿主。

export const FEATURE_DISABLED_REASON = 'feature-disabled';

export function featureDisabled(extra = null) {
    return extra && typeof extra === 'object'
        ? { ok: false, reason: FEATURE_DISABLED_REASON, ...extra }
        : { ok: false, reason: FEATURE_DISABLED_REASON };
}

export function featureDisabledAsync(extra = null) {
    return Promise.resolve(featureDisabled(extra));
}

export function noop() {}

export function noopUnsubscribe() {
    return noop;
}

export function disabledController() {
    return {
        ok: false,
        reason: FEATURE_DISABLED_REASON,
        start: () => featureDisabled(),
        stop: () => featureDisabled(),
        open: () => featureDisabled(),
        close: () => featureDisabled(),
        toggle: () => featureDisabled(),
        refresh: () => featureDisabled(),
        sync: () => featureDisabled(),
        render: () => featureDisabled(),
        destroy: () => featureDisabled(),
        dispose: () => featureDisabled(),
        isOpen: () => false,
        isEnabled: () => false,
        getState: () => ({ ok: false, reason: FEATURE_DISABLED_REASON, open: false, enabled: false }),
    };
}
