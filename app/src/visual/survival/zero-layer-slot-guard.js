// 零层自有文本槽（.acu-zero-layer-body）条件隐藏与故障自动恢复守卫（计划第 9 节 / G5）。
// 原则：
// 1. 不修改、不删除、不移动 .acu-zero-layer-body DOM 节点本身（避免触发 ZeroLayerStableView_ACU.assertSlot 的 view-out-of-sync）；
// 2. 仅通过 document.documentElement[data-igs-survival-slot-hidden="1"] 条件 CSS 隐藏；
// 3. 只有“生存版已挂载 + 未销毁 + 逻辑快照可读且非 recovery-required + 无运行故障”全部满足时才隐藏；
// 4. 快照读取失败、未启用零层、运行时异常、或销毁时立即摘除属性，文本槽自动恢复显示。

export const SLOT_GUARD_STYLE_ID = 'igs-survival-slot-guard-style';
export const SLOT_HIDDEN_ATTR = 'data-igs-survival-slot-hidden';

const SLOT_GUARD_CSS = `
html[${SLOT_HIDDEN_ATTR}="1"] .acu-zero-layer-body {
  display: none !important;
}
`.trim();

function resolveDocs(globalObject) {
    const docs = [];
    const add = (doc) => {
        if (doc && doc.documentElement && !docs.includes(doc)) docs.push(doc);
    };
    try { add(globalObject && globalObject.document); } catch { /* ignore */ }
    try { add(globalObject && globalObject.top && globalObject.top.document); } catch { /* ignore */ }
    return docs;
}

function isRuntimeErrorFromSurvival(event) {
    const msg = String(event?.message || event?.error?.message || '');
    const file = String(event?.filename || event?.error?.stack || '');
    return /igs-survival|bootstrap-survival|survival|igs-overlay|igsUi|logicalSource/i.test(`${msg} ${file}`);
}

export function createZeroLayerSlotGuard({
    global = globalThis.window || globalThis,
    logicalSource = null,
    attachErrorListener = true,
} = {}) {
    let snapshotReadable = false;
    let faultReason = null;
    let hidden = false;
    let destroyed = false;
    let offSource = null;
    let onWindowError = null;
    const listeners = new Set();

    function notify() {
        const snapshot = getState();
        for (const fn of [...listeners]) {
            try { fn(snapshot); } catch { /* ignore */ }
        }
    }

    function ensureStyle(doc) {
        if (!doc || !doc.head) return;
        if (doc.getElementById(SLOT_GUARD_STYLE_ID)) return;
        const style = doc.createElement('style');
        style.id = SLOT_GUARD_STYLE_ID;
        style.textContent = SLOT_GUARD_CSS;
        doc.head.appendChild(style);
    }

    function applyDom() {
        const nextHidden = !destroyed && snapshotReadable && !faultReason;
        const docs = resolveDocs(global);
        for (const doc of docs) {
            if (!destroyed) ensureStyle(doc);
            const root = doc.documentElement;
            if (!root) continue;
            if (nextHidden) {
                if (root.getAttribute(SLOT_HIDDEN_ATTR) !== '1') {
                    root.setAttribute(SLOT_HIDDEN_ATTR, '1');
                }
            } else if (root.hasAttribute(SLOT_HIDDEN_ATTR)) {
                root.removeAttribute(SLOT_HIDDEN_ATTR);
            }
        }
        const changed = nextHidden !== hidden;
        hidden = nextHidden;
        if (changed) notify();
        return hidden;
    }

    function evaluateSnapshot(snap) {
        const readable = Boolean(
            snap
            && snap.ok === true
            && snap.modeDisabled !== true
            && snap.status !== 'recovery-required',
        );
        const prev = snapshotReadable;
        snapshotReadable = readable;
        applyDom();
        if (prev !== readable) notify();
        return getState();
    }

    function markFault(reason = 'runtime-error') {
        const next = String(reason || 'runtime-error');
        const changed = faultReason !== next;
        faultReason = next;
        applyDom();
        if (changed) notify();
        return getState();
    }

    function clearFault() {
        if (!faultReason) return getState();
        faultReason = null;
        applyDom();
        notify();
        return getState();
    }

    function getState() {
        return {
            hidden,
            snapshotReadable,
            faultReason,
            destroyed,
        };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function syncFromCache() {
        if (destroyed) return getState();
        const cached = logicalSource && typeof logicalSource.getCached === 'function'
            ? logicalSource.getCached()
            : null;
        return evaluateSnapshot(cached);
    }

    if (logicalSource && typeof logicalSource.subscribe === 'function') {
        offSource = logicalSource.subscribe((ev) => {
            if (destroyed) return;
            evaluateSnapshot(ev);
        });
    }

    if (attachErrorListener && global && typeof global.addEventListener === 'function') {
        onWindowError = (event) => {
            if (destroyed) return;
            if (isRuntimeErrorFromSurvival(event)) {
                markFault(event?.message || 'survival-runtime-error');
            }
        };
        try {
            global.addEventListener('error', onWindowError);
        } catch {
            onWindowError = null;
        }
    }

    syncFromCache();

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        snapshotReadable = false;
        if (typeof offSource === 'function') {
            try { offSource(); } catch { /* ignore */ }
        }
        offSource = null;
        if (onWindowError && global && typeof global.removeEventListener === 'function') {
            try { global.removeEventListener('error', onWindowError); } catch { /* ignore */ }
        }
        onWindowError = null;
        applyDom();
        for (const doc of resolveDocs(global)) {
            const style = doc.getElementById(SLOT_GUARD_STYLE_ID);
            if (style && style.parentNode) style.parentNode.removeChild(style);
        }
        listeners.clear();
    }

    return {
        evaluateSnapshot,
        syncFromCache,
        markFault,
        clearFault,
        getState,
        subscribe,
        destroy,
    };
}
