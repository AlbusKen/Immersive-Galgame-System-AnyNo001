// 生存版零层物理写入禁令与运行时登记表。
// 所有被拦截的物理楼层写操作、物理发送、物理生成都统一返回 zero-layer-write-forbidden，
// 并把诊断写入共享诊断器，绝不静默吞掉。

export const ZERO_LAYER_WRITE_FORBIDDEN = 'zero-layer-write-forbidden';

const DEFAULT_MAX_DIAGNOSTICS = 100;
const RUNTIME_BY_GLOBAL = new WeakMap();

// 会触发物理楼层变更、物理发送、物理正文生成或物理分支创建的斜杠命令
const FORBIDDEN_SLASH_RE = /^\s*\/(?:send|sendas|sys|comment|generate|gen|genraw|trigger|continue|impersonate|branch-create|cut|del|delete|hide|unhide|swipes-del|chat-jump)\b/i;

export function isForbiddenSlashCommand(command) {
    const text = String(command ?? '').trim();
    if (!text) return false;
    // 支持以 | 分隔的管道斜杠命令，只要任一段命中即拒绝
    return text.split('|').some((segment) => FORBIDDEN_SLASH_RE.test(segment));
}

export function createZeroLayerDiagnostics(options = {}) {
    const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0
        ? options.maxEntries
        : DEFAULT_MAX_DIAGNOSTICS;
    const entries = [];
    const listeners = new Set();

    function record(entry) {
        const normalized = Object.freeze({
            at: Date.now(),
            code: String(entry?.code || ZERO_LAYER_WRITE_FORBIDDEN),
            operation: String(entry?.operation || 'unknown'),
            detail: String(entry?.detail || ''),
            ...(entry?.meta && typeof entry.meta === 'object' ? { meta: { ...entry.meta } } : {}),
        });
        entries.unshift(normalized);
        if (entries.length > maxEntries) entries.length = maxEntries;
        for (const fn of [...listeners]) {
            try { fn(normalized); } catch { /* 诊断回调异常不阻断主流程 */ }
        }
        return normalized;
    }

    return {
        record,
        list() {
            return entries.slice();
        },
        count() {
            return entries.length;
        },
        clear() {
            entries.length = 0;
        },
        subscribe(fn) {
            if (typeof fn !== 'function') return () => {};
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
    };
}

export function zeroLayerWriteForbidden(operation, detail = '', diagnostics = null, meta = null) {
    const op = String(operation || 'physical-write');
    const detailText = String(detail || '');
    const entry = diagnostics && typeof diagnostics.record === 'function'
        ? diagnostics.record({
            code: ZERO_LAYER_WRITE_FORBIDDEN,
            operation: op,
            detail: detailText,
            ...(meta ? { meta } : {}),
        })
        : Object.freeze({
            at: Date.now(),
            code: ZERO_LAYER_WRITE_FORBIDDEN,
            operation: op,
            detail: detailText,
            ...(meta ? { meta } : {}),
        });
    return {
        ok: false,
        reason: ZERO_LAYER_WRITE_FORBIDDEN,
        operation: op,
        message: detailText
            ? `零层模式下禁止物理写入（${op}：${detailText}）。`
            : `零层模式下禁止物理写入（${op}）。`,
        diagnostic: entry,
    };
}

export function zeroLayerForbiddenError(operation, detail = '', diagnostics = null, meta = null) {
    const result = zeroLayerWriteForbidden(operation, detail, diagnostics, meta);
    const error = new Error(result.message);
    error.reason = ZERO_LAYER_WRITE_FORBIDDEN;
    error.code = ZERO_LAYER_WRITE_FORBIDDEN;
    error.operation = result.operation;
    error.diagnostic = result.diagnostic;
    return error;
}

export function registerZeroLayerRuntime(globalObject, runtime) {
    if (!globalObject || (typeof globalObject !== 'object' && typeof globalObject !== 'function')) return;
    RUNTIME_BY_GLOBAL.set(globalObject, runtime);
}

export function unregisterZeroLayerRuntime(globalObject, runtime = null) {
    if (!globalObject || (typeof globalObject !== 'object' && typeof globalObject !== 'function')) return;
    if (!runtime || RUNTIME_BY_GLOBAL.get(globalObject) === runtime) {
        RUNTIME_BY_GLOBAL.delete(globalObject);
    }
}

export function getZeroLayerRuntime(globalObject = globalThis.window || globalThis) {
    if (!globalObject || (typeof globalObject !== 'object' && typeof globalObject !== 'function')) return null;
    return RUNTIME_BY_GLOBAL.get(globalObject) || null;
}
