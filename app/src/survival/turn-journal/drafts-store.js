// 本地草稿存储（IndexedDB surv-drafts）：
// 键严格为 `${sessionId}|${branchId}|${headTurnId || 'root'}`，分支切换后自动隔离、绝不迁移旧分支草稿。
// 浏览器环境使用 IndexedDB；测试或无 IDB 环境支持注入自定义存储或安全回退内存存储。

import { validateOp } from './ops-schema.js';
import { generateBatchId } from './block.js';

export const SURV_DRAFTS_DB_NAME = 'surv-drafts';
export const SURV_DRAFTS_STORE_NAME = 'drafts';
const SURV_DRAFTS_DB_VERSION = 1;

export function draftScopeKey(scope) {
    if (!scope || typeof scope !== 'object') return '';
    const sessionId = String(scope.sessionId || '').trim();
    const branchId = String(scope.branchId || '').trim();
    if (!sessionId || !branchId) return '';
    const head = scope.headTurnId == null || String(scope.headTurnId).trim() === ''
        ? 'root'
        : String(scope.headTurnId).trim();
    return `${sessionId}|${branchId}|${head}`;
}

function emptyDraft(key, scope) {
    return {
        key,
        sessionId: String(scope.sessionId),
        branchId: String(scope.branchId),
        headTurnId: scope.headTurnId == null || scope.headTurnId === '' ? null : String(scope.headTurnId),
        batchId: null,
        items: [],
        updatedAt: Date.now(),
    };
}

function createMemoryBackend() {
    const map = new Map();
    return {
        kind: 'memory',
        async get(key) {
            const val = map.get(key);
            return val ? structuredClone(val) : null;
        },
        async put(key, record) {
            map.set(key, structuredClone(record));
        },
        async delete(key) {
            map.delete(key);
        },
        async keys() {
            return Array.from(map.keys());
        },
    };
}

function createIndexedDbBackend(idb) {
    let dbPromise = null;
    const openDb = () => {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            try {
                const req = idb.open(SURV_DRAFTS_DB_NAME, SURV_DRAFTS_DB_VERSION);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(SURV_DRAFTS_STORE_NAME)) {
                        db.createObjectStore(SURV_DRAFTS_STORE_NAME, { keyPath: 'key' });
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => {
                    dbPromise = null;
                    reject(req.error || new Error('indexeddb-open-failed'));
                };
            } catch (error) {
                dbPromise = null;
                reject(error);
            }
        });
        return dbPromise;
    };

    const runTx = (mode, fn) => openDb().then((db) => new Promise((resolve, reject) => {
        try {
            const tx = db.transaction(SURV_DRAFTS_STORE_NAME, mode);
            const store = tx.objectStore(SURV_DRAFTS_STORE_NAME);
            const req = fn(store);
            let result;
            if (req && typeof req === 'object' && 'onsuccess' in req) {
                req.onsuccess = () => { result = req.result; };
                req.onerror = () => reject(req.error || new Error('indexeddb-req-failed'));
            }
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error || new Error('indexeddb-tx-failed'));
            tx.onabort = () => reject(tx.error || new Error('indexeddb-tx-aborted'));
        } catch (error) {
            reject(error);
        }
    }));

    return {
        kind: 'indexeddb',
        async get(key) {
            const rec = await runTx('readonly', (store) => store.get(key));
            return rec ? structuredClone(rec) : null;
        },
        async put(key, record) {
            await runTx('readwrite', (store) => store.put({ ...structuredClone(record), key }));
        },
        async delete(key) {
            await runTx('readwrite', (store) => store.delete(key));
        },
        async keys() {
            const keys = await runTx('readonly', (store) => store.getAllKeys());
            return Array.isArray(keys) ? keys.map(String) : [];
        },
    };
}

export function createDraftsStore(options = {}) {
    const idb = options.indexedDB !== undefined
        ? options.indexedDB
        : (typeof globalThis !== 'undefined' && globalThis.indexedDB ? globalThis.indexedDB : null);
    const backend = options.backend || (idb && typeof idb.open === 'function' ? createIndexedDbBackend(idb) : createMemoryBackend());
    const listeners = new Set();
    const scopeLocks = new Map(); // key -> Promise tail，保证同一作用域 IndexedDB 读改写严格串行无竞态丢单
    let itemSeq = 0;

    function withScopeLock(key, task) {
        const lockKey = String(key || '__global__');
        const prev = scopeLocks.get(lockKey) || Promise.resolve();
        const run = prev.then(task, task);
        const tail = run.catch(() => {});
        scopeLocks.set(lockKey, tail);
        tail.finally(() => {
            if (scopeLocks.get(lockKey) === tail) {
                scopeLocks.delete(lockKey);
            }
        });
        return run;
    }

    function withMultiScopeLock(keys, task) {
        const uniqueSorted = Array.from(new Set(keys.filter(Boolean).map(String))).sort();
        const runAt = (idx) => {
            if (idx >= uniqueSorted.length) return task();
            return withScopeLock(uniqueSorted[idx], () => runAt(idx + 1));
        };
        return runAt(0);
    }

    function notify(event) {
        for (const fn of [...listeners]) {
            try { fn(event); } catch { /* ignore */ }
        }
    }

    async function loadUnlocked(scope) {
        const key = draftScopeKey(scope);
        if (!key) return { ok: false, reason: 'invalid-draft-scope', draft: null };
        try {
            const found = await backend.get(key);
            return {
                ok: true,
                key,
                draft: found || emptyDraft(key, scope),
            };
        } catch (error) {
            return { ok: false, reason: 'draft-read-failed', message: String(error?.message || error), draft: null };
        }
    }

    async function load(scope) {
        return loadUnlocked(scope);
    }

    async function enqueueOp(scope, rawOp, meta = null) {
        const key = draftScopeKey(scope);
        if (!key) return { ok: false, reason: 'invalid-draft-scope' };
        const checked = validateOp(rawOp);
        if (!checked.ok) return checked;

        return withScopeLock(key, async () => {
            const loaded = await loadUnlocked(scope);
            if (!loaded.ok) return loaded;
            const draft = loaded.draft;
            const id = `d_${Date.now().toString(36)}_${++itemSeq}`;
            draft.items.push({
                id,
                op: checked.value,
                addedAt: Date.now(),
                ...(meta && typeof meta === 'object' ? { meta: structuredClone(meta) } : {}),
            });
            draft.updatedAt = Date.now();
            try {
                await backend.put(key, draft);
            } catch (error) {
                return { ok: false, reason: 'draft-write-failed', message: String(error?.message || error) };
            }
            notify({ kind: 'changed', key, count: draft.items.length, draft: structuredClone(draft) });
            return { ok: true, id, key, count: draft.items.length, draft: structuredClone(draft) };
        });
    }

    async function removeOp(scope, opId) {
        const key = draftScopeKey(scope);
        if (!key) return { ok: false, reason: 'invalid-draft-scope' };
        return withScopeLock(key, async () => {
            const loaded = await loadUnlocked(scope);
            if (!loaded.ok) return loaded;
            const draft = loaded.draft;
            const before = draft.items.length;
            draft.items = draft.items.filter((item) => item.id !== opId);
            if (draft.items.length === before) return { ok: true, removed: false, count: before };
            draft.updatedAt = Date.now();
            try {
                if (draft.items.length === 0 && !draft.batchId) {
                    await backend.delete(key);
                } else {
                    await backend.put(key, draft);
                }
            } catch (error) {
                return { ok: false, reason: 'draft-write-failed', message: String(error?.message || error) };
            }
            notify({ kind: 'changed', key, count: draft.items.length, draft: structuredClone(draft) });
            return { ok: true, removed: true, count: draft.items.length };
        });
    }

    async function ensureBatchId(scope, explicitBatchId = null) {
        const key = draftScopeKey(scope);
        if (!key) return { ok: false, reason: 'invalid-draft-scope' };
        return withScopeLock(key, async () => {
            const loaded = await loadUnlocked(scope);
            if (!loaded.ok) return loaded;
            const draft = loaded.draft;
            const batchId = explicitBatchId || draft.batchId || generateBatchId();
            draft.batchId = batchId;
            draft.updatedAt = Date.now();
            try {
                await backend.put(key, draft);
            } catch (error) {
                return { ok: false, reason: 'draft-write-failed', message: String(error?.message || error) };
            }
            notify({ kind: 'batch-assigned', key, batchId, count: draft.items.length, draft: structuredClone(draft) });
            return { ok: true, key, batchId, draft: structuredClone(draft) };
        });
    }

    async function clear(scope) {
        const key = draftScopeKey(scope);
        if (!key) return { ok: false, reason: 'invalid-draft-scope' };
        return withScopeLock(key, async () => {
            try {
                await backend.delete(key);
            } catch (error) {
                return { ok: false, reason: 'draft-delete-failed', message: String(error?.message || error) };
            }
            notify({ kind: 'cleared', key, count: 0 });
            return { ok: true, key };
        });
    }

    // 原子化清理已发布草稿并无缝迁移并发期间新产生的营地操作到新 headTurnId（彻底杜绝并发覆盖丢单）
    async function reconcilePublished({ scopes = [], submittedIdMap = new Map(), nextScope = null, fromHeadTurnId = 'root' } = {}) {
        const scopeMap = new Map();
        for (const s of Array.isArray(scopes) ? scopes : []) {
            const k = draftScopeKey(s);
            if (k) scopeMap.set(k, s);
        }
        const nextKey = nextScope ? draftScopeKey(nextScope) : '';
        const lockKeys = [...scopeMap.keys(), ...(nextKey ? [nextKey] : [])];
        if (!lockKeys.length) return { ok: true, carriedCount: 0 };

        return withMultiScopeLock(lockKeys, async () => {
            const survivors = [];
            for (const [sKey, s] of scopeMap.entries()) {
                const submittedIds = submittedIdMap instanceof Map ? (submittedIdMap.get(sKey) || new Set()) : new Set();
                const latest = await loadUnlocked(s);
                const latestItems = latest?.ok && Array.isArray(latest.draft?.items) ? latest.draft.items : [];
                for (const item of latestItems) {
                    if (item && (!item.id || !submittedIds.has(item.id))) {
                        survivors.push(item);
                    }
                }
                await backend.delete(sKey);
                notify({ kind: 'cleared', key: sKey, count: 0 });
            }
            if (survivors.length > 0 && nextKey && nextScope) {
                const loadedNext = await loadUnlocked(nextScope);
                if (loadedNext.ok && loadedNext.draft) {
                    const nextDraft = loadedNext.draft;
                    for (const item of survivors) {
                        const checked = validateOp(item.op);
                        if (!checked.ok) continue;
                        nextDraft.items.push({
                            id: `d_${Date.now().toString(36)}_${++itemSeq}`,
                            op: checked.value,
                            addedAt: Number(item.addedAt) || Date.now(),
                            meta: {
                                ...(item.meta && typeof item.meta === 'object' ? structuredClone(item.meta) : {}),
                                carriedOverFrom: fromHeadTurnId || 'root',
                            },
                        });
                    }
                    nextDraft.updatedAt = Date.now();
                    await backend.put(nextKey, nextDraft);
                    notify({ kind: 'changed', key: nextKey, count: nextDraft.items.length, draft: structuredClone(nextDraft) });
                }
            }
            return { ok: true, carriedCount: survivors.length };
        });
    }

    async function listScopes(onReadError) {
        try {
            return await backend.keys();
        } catch (error) {
            // 原调用方仍按空列表容错，入口回放可在本次枚举中收集诊断。
            if (typeof onReadError === 'function') onReadError({ reason: 'draft-list-failed', message: String(error?.message || error) });
            return [];
        }
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    return {
        backendKind: backend.kind,
        load,
        enqueueOp,
        removeOp,
        ensureBatchId,
        clear,
        reconcilePublished,
        listScopes,
        subscribe,
    };
}

// 落地第 6 步 floor-note-survival.js 的待提交队列接口
export function createPendingFloorNoteQueue(draftsStore, getScope) {
    const scopeOf = async () => {
        const raw = typeof getScope === 'function' ? await getScope() : null;
        return raw && raw.sessionId && raw.branchId ? raw : null;
    };
    const itemScopes = new Map();

    return {
        async enqueue({ kind = 'floor-note', messageId = null, note = '' } = {}) {
            const scope = await scopeOf();
            if (!scope) return { ok: false, reason: 'zero-layer-scope-unavailable' };
            const op = {
                v: 1,
                op: 'combat-panel',
                kind: String(kind || 'floor-note'),
                note: String(note || '').trim(),
                ...(messageId != null ? { messageId } : {}),
            };
            const res = await draftsStore.enqueueOp(scope, op, { source: 'floor-note' });
            if (res.ok && res.id) itemScopes.set(res.id, scope);
            return res;
        },
        async rollback(id) {
            const scope = itemScopes.get(id) || await scopeOf();
            itemScopes.delete(id);
            if (!scope) return { ok: false, reason: 'zero-layer-scope-unavailable' };
            return draftsStore.removeOp(scope, id);
        },
    };
}
