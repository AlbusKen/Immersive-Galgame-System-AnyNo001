// 生存版逻辑聊天源：封装 AutoCardUpdaterAPI.zeroLayer 只读历史接口。
// 约束：
// 1. 以 getSnapshot({ version: 1 }) 取得 snapshotToken，经 readHistory 分页回溯（每页最多 100 条）拼出当前分支血统；
// 2. 订阅 subscribe 的 changed / scope-invalidated 事件，同分支优先增量拼接，作用域失效或切分支立刻清缓存；
// 3. 失败分三态：waiting（loading / not-ready）、read-failed（storage-read-failed / corrupt-data / history-unavailable 等）、
//    scope-invalidated（snapshot-stale / scope-changed / scope-invalidated，自动清缓存重读）；
// 4. 读取失败绝不当作空历史；并发/过期读取的迟到结果一律丢弃，不得回写缓存。

export const ZERO_LAYER_PROTOCOL_VERSION = 1;
export const LOGICAL_HISTORY_MAX_PAGE_LIMIT = 100;
const DEFAULT_MAX_RELOAD_ATTEMPTS = 3;

const WAITING_ERROR_CODES = new Set(['loading', 'not-ready']);
const SCOPE_INVALIDATED_ERROR_CODES = new Set(['snapshot-stale', 'scope-changed', 'scope-invalidated']);

export function classifyZeroLayerError(code) {
    const normalized = String(code || '').trim();
    if (WAITING_ERROR_CODES.has(normalized)) return 'waiting';
    if (SCOPE_INVALIDATED_ERROR_CODES.has(normalized)) return 'scope-invalidated';
    return 'read-failed';
}

function resolveZeroLayerApi(apiOrGetter) {
    let raw = null;
    try {
        raw = typeof apiOrGetter === 'function' ? apiOrGetter() : apiOrGetter;
    } catch {
        return null;
    }
    if (!raw || typeof raw !== 'object') return null;
    const zl = raw.zeroLayer && typeof raw.zeroLayer === 'object' ? raw.zeroLayer : raw;
    if (typeof zl.getSnapshot !== 'function' || typeof zl.readHistory !== 'function') return null;
    return zl;
}

function makeFailure(code, message, extra = {}) {
    const reason = String(code || 'unknown');
    const state = extra.state || classifyZeroLayerError(reason);
    return {
        ok: false,
        state,
        reason,
        message: String(message || reason),
        retryable: Boolean(extra.retryable ?? (state === 'waiting' || state === 'scope-invalidated')),
        recoveryAction: String(extra.recoveryAction || ''),
        turns: null,
        ...(reason === 'mode-disabled' ? { modeDisabled: true } : {}),
    };
}

function failureFromApiError(errorObj, fallbackCode = 'storage-read-failed') {
    if (errorObj && typeof errorObj === 'object') {
        const code = typeof errorObj.code === 'string' && errorObj.code.trim()
            ? errorObj.code.trim()
            : fallbackCode;
        return makeFailure(code, errorObj.message || code, {
            retryable: errorObj.retryable,
            recoveryAction: errorObj.recoveryAction,
        });
    }
    return makeFailure(fallbackCode, String(errorObj || fallbackCode));
}

function failureFromThrown(error, fallbackCode = 'storage-read-failed') {
    if (error && typeof error === 'object') {
        const code = typeof error.code === 'string' && error.code.trim()
            ? error.code.trim()
            : typeof error.reason === 'string' && error.reason.trim()
                ? error.reason.trim()
                : fallbackCode;
        return makeFailure(code, error.message || code, {
            retryable: error.retryable,
            recoveryAction: error.recoveryAction,
        });
    }
    return makeFailure(fallbackCode, String(error || fallbackCode));
}

function normalizeTurnItem(raw, ordinal) {
    return Object.freeze({
        turnId: String(raw.turnId),
        parentTurnId: raw.parentTurnId == null || raw.parentTurnId === '' ? null : String(raw.parentTurnId),
        ordinal,
        input: String(raw.input ?? ''),
        body: String(raw.body ?? ''),
        publicState: raw.publicState && typeof raw.publicState === 'object'
            ? raw.publicState
            : Object.freeze({ availability: 'unavailable', value: null }),
        settlement: Array.isArray(raw.settlement) ? raw.settlement.map((s) => ({ ...s })) : [],
    });
}

// 校验并按血统链（根 -> headTurnId）归一化全部原始历史项。
// 防御三类坏数据：重复 turnId、断链、与 headTurnId 不一致。
function normalizeLineage(rawItems, headTurnId) {
    if (headTurnId == null || headTurnId === '') {
        if (rawItems.length === 0) return { ok: true, turns: [] };
        return { ok: false, reason: 'corrupt-data', message: '零层快照 headTurnId 为空，但历史分页非空。' };
    }

    const byId = new Map();
    for (const item of rawItems) {
        if (!item || typeof item !== 'object' || typeof item.turnId !== 'string' || !item.turnId.trim()) {
            return { ok: false, reason: 'corrupt-data', message: '历史项缺少有效 turnId。' };
        }
        if (byId.has(item.turnId)) {
            return { ok: false, reason: 'corrupt-data', message: `历史血统存在重复 turnId：${item.turnId}` };
        }
        byId.set(item.turnId, item);
    }

    if (!byId.has(headTurnId)) {
        return { ok: false, reason: 'corrupt-data', message: `历史血统未包含快照头回合：${headTurnId}` };
    }

    // 从 headTurnId 沿 parentTurnId 严格回溯到根，既防环又保证顺序永远为 根 -> head
    const reversed = [];
    const visited = new Set();
    let cursorId = headTurnId;
    while (cursorId != null) {
        if (visited.has(cursorId)) {
            return { ok: false, reason: 'corrupt-data', message: `历史血统存在环：${cursorId}` };
        }
        const node = byId.get(cursorId);
        if (!node) {
            return { ok: false, reason: 'corrupt-data', message: `历史血统在父回合 ${cursorId} 处断裂。` };
        }
        visited.add(cursorId);
        reversed.push(node);
        cursorId = node.parentTurnId == null || node.parentTurnId === '' ? null : String(node.parentTurnId);
    }

    if (reversed.length !== byId.size) {
        return { ok: false, reason: 'corrupt-data', message: '历史分页包含不属于当前分支血统的孤立回合。' };
    }

    reversed.reverse();
    const turns = reversed.map((item, idx) => normalizeTurnItem(item, idx + 1));
    return { ok: true, turns };
}

function cloneSnapshotResult(snap) {
    if (!snap) return null;
    return {
        ok: true,
        state: 'ready',
        sessionId: snap.sessionId,
        branchId: snap.branchId,
        revision: snap.revision,
        headTurnId: snap.headTurnId,
        status: snap.status,
        pendingTableBackfillCount: Number(snap.pendingTableBackfillCount || 0),
        currentBody: snap.currentBody,
        currentPublicState: snap.currentPublicState,
        snapshotToken: snap.snapshotToken,
        turns: snap.turns.slice(),
    };
}

export function createLogicalChatSource(apiOrGetter, options = {}) {
    const rawLimit = Number(options.pageLimit);
    const pageLimit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= LOGICAL_HISTORY_MAX_PAGE_LIMIT
        ? rawLimit
        : LOGICAL_HISTORY_MAX_PAGE_LIMIT;
    const rawAttempts = Number(options.maxReloadAttempts);
    const maxReloadAttempts = Number.isInteger(rawAttempts) && rawAttempts >= 1 ? rawAttempts : DEFAULT_MAX_RELOAD_ATTEMPTS;

    let cached = null;
    let scopeEpoch = 0;
    let nextReadSeq = 0;
    let latestCommittedSeq = 0;
    let destroyed = false;

    const listeners = new Set();
    let upstreamUnsub = null;
    let upstreamApi = null;
    let pendingRefresh = null;
    let refreshQueued = false;

    let lastEmittedSig = '';

    function resultSignature(res) {
        if (!res || typeof res !== 'object') return '';
        if (res.ok === true) {
            return `ok|${res.sessionId || ''}|${res.branchId || ''}|${res.revision}|${res.headTurnId ?? 'null'}|${res.status || ''}|${res.pendingTableBackfillCount || 0}|${res.currentBody?.length ?? 0}`;
        }
        return `err|${res.state || ''}|${res.reason || ''}`;
    }

    function emit(event) {
        if (event && typeof event === 'object') {
            if (event.kind === 'scope-invalidated') {
                lastEmittedSig = 'scope-invalidated';
            } else {
                lastEmittedSig = resultSignature(event);
            }
        }
        for (const fn of [...listeners]) {
            try { fn(event); } catch { /* 订阅回调异常不得破坏聊天源状态 */ }
        }
    }

    function clearCacheAndBumpEpoch() {
        cached = null;
        scopeEpoch += 1;
    }

    function detachUpstream() {
        const unsub = upstreamUnsub;
        upstreamUnsub = null;
        upstreamApi = null;
        if (typeof unsub === 'function') {
            try { unsub(); } catch { /* ignore */ }
        }
    }

    function scheduleSubscriptionRefresh(triggerKind) {
        if (destroyed || listeners.size === 0) return;
        if (pendingRefresh) {
            refreshQueued = true;
            return;
        }
        pendingRefresh = Promise.resolve()
            .then(() => read({ _fromSubscription: true }))
            .then((result) => {
                if (destroyed || listeners.size === 0) return;
                if (result.ok) {
                    // 防止较早启动的订阅刷新覆盖已提交的更新快照（例如状态已切回 published）
                    if (cached && (
                        cached.sessionId !== result.sessionId
                        || cached.branchId !== result.branchId
                        || cached.revision > result.revision
                    )) {
                        return;
                    }
                    emit({ kind: triggerKind === 'snapshot' ? 'snapshot' : 'changed', ...result });
                } else if (result.reason !== 'request-stale') {
                    emit({ kind: 'error', ...result });
                }
            })
            .finally(() => {
                pendingRefresh = null;
                if (refreshQueued && !destroyed && listeners.size > 0) {
                    refreshQueued = false;
                    scheduleSubscriptionRefresh('changed');
                }
            });
    }

    function ensureUpstreamSubscription() {
        if (destroyed || listeners.size === 0) return;
        const zl = resolveZeroLayerApi(apiOrGetter);
        if (!zl || typeof zl.subscribe !== 'function') return;
        if (upstreamUnsub && upstreamApi === zl) return;
        detachUpstream();
        try {
            upstreamApi = zl;
            upstreamUnsub = zl.subscribe((change) => {
                if (destroyed) return;
                const kind = change && typeof change === 'object' ? change.kind : 'changed';
                if (kind === 'scope-invalidated') {
                    clearCacheAndBumpEpoch();
                    detachUpstream();
                    emit({
                        kind: 'scope-invalidated',
                        ok: false,
                        state: 'scope-invalidated',
                        reason: 'scope-invalidated',
                        message: '零层作用域已失效，缓存已清空。',
                        retryable: true,
                        recoveryAction: 'reload',
                        turns: null,
                        change: change ? { ...change } : null,
                    });
                    // 异步重新拉取并尝试重新挂接订阅（例如切分支后作用域已稳定到新分支）
                    Promise.resolve().then(() => {
                        if (destroyed || listeners.size === 0) return;
                        ensureUpstreamSubscription();
                        scheduleSubscriptionRefresh('changed');
                    });
                    return;
                }
                if (kind === 'changed' || kind === 'snapshot') {
                    // 检测会话或分支变更：即使没走 scope-invalidated，也要立刻清缓存
                    if (cached && change && (
                        (change.sessionId && change.sessionId !== cached.sessionId)
                        || (change.branchId && change.branchId !== cached.branchId)
                    )) {
                        clearCacheAndBumpEpoch();
                    }
                    scheduleSubscriptionRefresh(kind);
                }
            });
        } catch (error) {
            upstreamApi = null;
            upstreamUnsub = null;
            const fail = failureFromThrown(error, 'history-unavailable');
            if (fail.reason === 'mode-disabled' || fail.state === 'scope-invalidated') {
                clearCacheAndBumpEpoch();
            }
            emit({ kind: 'error', ...fail });
        }
    }

    async function read(readOptions = {}) {
        const result = await readCore(readOptions);
        if (!destroyed && !readOptions?._fromSubscription && listeners.size > 0) {
            if (result && result.ok === true) {
                const sig = resultSignature(result);
                if (sig !== lastEmittedSig) {
                    emit({ kind: 'changed', ...result });
                }
            } else if (result && result.reason !== 'request-stale') {
                const sig = resultSignature(result);
                if (sig !== lastEmittedSig) {
                    emit({ kind: 'error', ...result });
                }
            }
        }
        return result;
    }

    async function readCore(readOptions = {}) {
        if (destroyed) {
            return makeFailure('source-destroyed', '逻辑聊天源已销毁。', { state: 'read-failed', retryable: false });
        }
        const force = readOptions && readOptions.force === true;
        const signal = readOptions && readOptions.signal ? readOptions.signal : null;
        const reqSeq = ++nextReadSeq;
        let boundEpoch = scopeEpoch;

        const isStale = () => destroyed || Boolean(signal?.aborted) || boundEpoch !== scopeEpoch || reqSeq < latestCommittedSeq;
        const staleFailure = () => makeFailure('request-stale', '读取已过期，迟到结果已丢弃。', {
            state: 'scope-invalidated',
            retryable: true,
        });

        if (isStale()) return staleFailure();

        const zl = resolveZeroLayerApi(apiOrGetter);
        if (!zl) {
            return makeFailure('not-ready', '零层只读历史接口尚未就绪。', { state: 'waiting', retryable: true });
        }

        let lastReloadFailure = null;
        for (let attempt = 0; attempt < maxReloadAttempts; attempt += 1) {
            if (isStale()) return staleFailure();

            let snapRes;
            try {
                snapRes = await zl.getSnapshot({ version: ZERO_LAYER_PROTOCOL_VERSION });
            } catch (error) {
                if (isStale()) return staleFailure();
                return failureFromThrown(error, 'storage-read-failed');
            }
            if (isStale()) return staleFailure();

            if (!snapRes || snapRes.ok !== true || !snapRes.value) {
                const fail = failureFromApiError(snapRes && snapRes.error, 'storage-read-failed');
                if (fail.state === 'scope-invalidated') {
                    clearCacheAndBumpEpoch();
                    boundEpoch = scopeEpoch;
                    lastReloadFailure = fail;
                    continue;
                }
                if (fail.reason === 'mode-disabled') {
                    clearCacheAndBumpEpoch();
                }
                return fail;
            }

            const snap = snapRes.value;
            const sessionId = String(snap.sessionId || '');
            const branchId = String(snap.branchId || '');
            const revision = Number(snap.revision);
            const headTurnId = snap.headTurnId == null || snap.headTurnId === '' ? null : String(snap.headTurnId);
            const status = String(snap.status || 'published');
            const pendingTableBackfillCount = Math.max(0, Number(snap.pendingTableBackfillCount) || 0);
            const currentBody = String(snap.currentBody ?? '');
            const currentPublicState = snap.currentPublicState && typeof snap.currentPublicState === 'object'
                ? snap.currentPublicState
                : Object.freeze({ availability: 'unavailable', value: null });
            const snapshotToken = String(snap.snapshotToken || '');

            if (!sessionId || !branchId || !Number.isFinite(revision)) {
                return makeFailure('corrupt-data', '零层快照缺少必要元数据（sessionId/branchId/revision）。', {
                    state: 'read-failed',
                    retryable: false,
                });
            }

            const sameScope = Boolean(cached && cached.sessionId === sessionId && cached.branchId === branchId);
            const baseCache = sameScope && !force ? cached : null;
            if (cached && !sameScope) {
                // 会话或分支已变化，丢弃旧分支缓存
                cached = null;
            }

            // 快照无变化或仅状态/revision 前进但已发布 head 未变，直接复用缓存血统
            if (baseCache && baseCache.headTurnId === headTurnId && revision >= baseCache.revision) {
                if (isStale()) return staleFailure();
                cached = {
                    sessionId,
                    branchId,
                    revision,
                    headTurnId,
                    status,
                    pendingTableBackfillCount,
                    currentBody,
                    currentPublicState,
                    snapshotToken,
                    turns: baseCache.turns,
                };
                latestCommittedSeq = Math.max(latestCommittedSeq, reqSeq);
                if (listeners.size > 0) ensureUpstreamSubscription();
                return cloneSnapshotResult(cached);
            }

            // 0 个已发布回合（开局尚未提交任何逻辑回合）
            if (headTurnId === null) {
                if (isStale()) return staleFailure();
                cached = {
                    sessionId,
                    branchId,
                    revision,
                    headTurnId: null,
                    status,
                    pendingTableBackfillCount,
                    currentBody,
                    currentPublicState,
                    snapshotToken,
                    turns: [],
                };
                latestCommittedSeq = Math.max(latestCommittedSeq, reqSeq);
                if (listeners.size > 0) ensureUpstreamSubscription();
                return cloneSnapshotResult(cached);
            }

            // 以 snapshotToken 经 readHistory 分页回溯（每页最多 100 条），同分支命中旧 head 时重叠增量合并
            const collectedPages = [];
            const seenCursors = new Set();
            let cursor = null;
            let incrementalPrefix = null;
            let needsReload = false;
            let pageFailure = null;
            const prevHead = baseCache && baseCache.turns.length > 0
                ? baseCache.turns[baseCache.turns.length - 1]
                : null;

            while (true) {
                if (isStale()) return staleFailure();
                const query = {
                    version: ZERO_LAYER_PROTOCOL_VERSION,
                    ...(snapshotToken ? { snapshotToken } : {}),
                    direction: 'older',
                    limit: pageLimit,
                    ...(cursor ? { cursor } : {}),
                };
                let pageRes;
                try {
                    pageRes = await zl.readHistory(query);
                } catch (error) {
                    if (isStale()) return staleFailure();
                    return failureFromThrown(error, 'storage-read-failed');
                }
                if (isStale()) return staleFailure();

                if (!pageRes || pageRes.ok !== true || !pageRes.value) {
                    const fail = failureFromApiError(pageRes && pageRes.error, 'storage-read-failed');
                    if (fail.state === 'scope-invalidated') {
                        if (fail.reason === 'scope-changed' || fail.reason === 'scope-invalidated') {
                            clearCacheAndBumpEpoch();
                            boundEpoch = scopeEpoch;
                        }
                        lastReloadFailure = fail;
                        needsReload = true;
                        break;
                    }
                    pageFailure = fail;
                    break;
                }

                const page = pageRes.value;
                if (!Array.isArray(page.items)) {
                    pageFailure = makeFailure('corrupt-data', 'readHistory 返回的 items 不是数组。', { state: 'read-failed' });
                    break;
                }

                // 检查是否与缓存的旧 head 重叠（同分支增量刷新，跳过更老历史页）
                if (prevHead && page.items.length > 0) {
                    const overlapIdx = page.items.findIndex((item) => item
                        && item.turnId === prevHead.turnId
                        && (item.parentTurnId ?? null) === prevHead.parentTurnId);
                    if (overlapIdx >= 0) {
                        const tailSlice = page.items.slice(overlapIdx + 1);
                        if (tailSlice.length > 0) collectedPages.unshift(tailSlice);
                        incrementalPrefix = baseCache.turns;
                        break;
                    }
                }

                collectedPages.unshift(page.items);

                if (!page.hasMore) break;
                const nextCursor = typeof page.nextCursor === 'string' && page.nextCursor.trim()
                    ? page.nextCursor.trim()
                    : null;
                if (!nextCursor || seenCursors.has(nextCursor)) {
                    pageFailure = makeFailure('corrupt-data', 'readHistory 分页游标缺失或循环。', { state: 'read-failed' });
                    break;
                }
                seenCursors.add(nextCursor);
                cursor = nextCursor;
            }

            if (isStale()) return staleFailure();
            if (needsReload) continue;
            if (pageFailure) return pageFailure;

            const mergedRaw = incrementalPrefix
                ? [...incrementalPrefix, ...collectedPages.flat()]
                : collectedPages.flat();
            const normalized = normalizeLineage(mergedRaw, headTurnId);
            if (!normalized.ok) {
                // 若是增量拼接发现血统异常，清除缓存后退回全量重读一次
                if (incrementalPrefix) {
                    clearCacheAndBumpEpoch();
                    boundEpoch = scopeEpoch;
                    lastReloadFailure = makeFailure(normalized.reason, normalized.message, { state: 'read-failed' });
                    continue;
                }
                return makeFailure(normalized.reason, normalized.message, { state: 'read-failed', retryable: false });
            }

            if (isStale()) return staleFailure();
            cached = {
                sessionId,
                branchId,
                revision,
                headTurnId,
                status,
                pendingTableBackfillCount,
                currentBody,
                currentPublicState,
                snapshotToken,
                turns: normalized.turns,
            };
            latestCommittedSeq = Math.max(latestCommittedSeq, reqSeq);
            if (listeners.size > 0) ensureUpstreamSubscription();
            return cloneSnapshotResult(cached);
        }

        return lastReloadFailure || makeFailure('snapshot-stale', '快照连续失效，重读次数已达上限。', {
            state: 'scope-invalidated',
            retryable: true,
        });
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('subscribe listener must be a function');
        }
        if (destroyed) return () => {};
        listeners.add(listener);
        ensureUpstreamSubscription();
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) detachUpstream();
        };
    }

    function getCached() {
        return cloneSnapshotResult(cached);
    }

    function invalidate() {
        clearCacheAndBumpEpoch();
        detachUpstream();
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        clearCacheAndBumpEpoch();
        detachUpstream();
        listeners.clear();
    }

    return {
        read,
        subscribe,
        getCached,
        invalidate,
        destroy,
    };
}
