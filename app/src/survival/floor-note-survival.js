// 生存版楼层备注替代模块（替换 combat/floor-note.js）：
// 零层模式下禁止修改物理开场白楼层 mes；操作改为写入待提交队列接口。
// 第 6 步先注入接口并默认 fail-closed（zero-layer-write-forbidden），第 7 步接入回合编排器草稿队列。

import { getZeroLayerRuntime, zeroLayerWriteForbidden } from './zero-layer-guard.js';

export const sanitizeFloorNote = (note) => String(note ?? '')
    .replace(/[[\]\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

const actionSucceeded = (result) => result?.ok === true && !(result.stock || []).some((entry) => entry.ok === false);
const actionFailureReason = (result) => result?.reason
    || (result?.stock || []).find((entry) => entry.ok === false)?.reason
    || 'combat-action-failed';

let defaultPendingQueue = null;

export function setPendingFloorNoteQueue(queue) {
    defaultPendingQueue = queue && typeof queue.enqueue === 'function' ? queue : null;
}

export function getPendingFloorNoteQueue(globalObject = null) {
    const runtime = getZeroLayerRuntime(globalObject || globalThis.window || globalThis);
    if (runtime && runtime.pendingFloorNoteQueue && typeof runtime.pendingFloorNoteQueue.enqueue === 'function') {
        return runtime.pendingFloorNoteQueue;
    }
    return defaultPendingQueue;
}

// 零层模式下禁止直接向物理楼层文本插写备注
export function insertFloorNote(_floorText, note, options = {}) {
    const diagnostics = options.diagnostics || getZeroLayerRuntime(options.global)?.diagnostics || null;
    const line = sanitizeFloorNote(note);
    if (!line) return { ok: false, reason: 'floor-note-empty' };
    return zeroLayerWriteForbidden('insertFloorNote', '零层模式禁止直接改写物理楼层正文，请改用待提交队列。', diagnostics, { note: line });
}

// 零层模式下不调用 writeFloor：把备注操作写入待提交队列接口，未接入队列时 fail-closed 返回 zero-layer-write-forbidden。
export async function withFloorNote({ messageId, note, sourceFilter, action, global = null, pendingQueue = null, diagnostics = null } = {}) {
    const runtime = getZeroLayerRuntime(global || globalThis.window || globalThis);
    const diag = diagnostics || runtime?.diagnostics || null;
    const line = sanitizeFloorNote(note);
    if (!line) return { ok: false, reason: 'floor-note-empty' };

    const queue = pendingQueue && typeof pendingQueue.enqueue === 'function'
        ? pendingQueue
        : getPendingFloorNoteQueue(global);

    if (!queue) {
        return zeroLayerWriteForbidden(
            'withFloorNote',
            '待提交队列尚未接入，拒绝向物理楼层写入备注。',
            diag,
            { messageId: messageId ?? null, note: line },
        );
    }

    let queued;
    try {
        queued = await queue.enqueue({
            kind: 'floor-note',
            messageId: messageId ?? null,
            note: line,
            sourceFilter: sourceFilter ?? null,
        });
    } catch (error) {
        return {
            ok: false,
            reason: error?.reason || 'pending-queue-enqueue-failed',
            message: String(error?.message || error || '待提交队列入队失败。'),
        };
    }
    if (!queued || queued.ok !== true) {
        return {
            ok: false,
            reason: queued?.reason || 'pending-queue-rejected',
            ...(queued?.diagnostic ? { diagnostic: queued.diagnostic } : {}),
        };
    }

    let result;
    try {
        result = typeof action === 'function' ? await action() : { ok: true };
    } catch {
        result = { ok: false, reason: 'combat-action-threw' };
    }
    if (actionSucceeded(result)) {
        return { ...result, ok: true, note: line, pendingOpId: queued.id ?? null };
    }

    let rollbackStatus = 'skipped';
    if (typeof queue.rollback === 'function' && queued.id != null) {
        try {
            const rolled = await queue.rollback(queued.id);
            rollbackStatus = rolled?.ok === true ? 'done' : 'failed';
        } catch {
            rollbackStatus = 'failed';
        }
    }
    return {
        ...result,
        ok: false,
        reason: actionFailureReason(result),
        queueRollback: rollbackStatus,
    };
}
