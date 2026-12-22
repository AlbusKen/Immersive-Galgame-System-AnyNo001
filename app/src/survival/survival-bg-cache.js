// 生存版 survival-bg 场景图本地缓存层：
// - 复用 app/src/media/idb-connection.js（IDB 连接生命周期与事务管理）与 app/src/media/image-load-queue.js（并发队列）
// - 独立数据库 igs-survival-bg-cache，避免与聊天/CG 图片缓存（igs-image-cache）互相驱逐、被 displayCompression 改写，或在后台预取时提前创建 blob URL 占用 64MB 内存预算
// - 键格式 "<file>:<sha256前12位>"，由 survival-bg-manifest.js 派生；后台静默预取只写 IDB，渲染按需插队并暂停后台队列，任何网络/CORS/opaque/IDB 失败静默回退原 URL。

import { createIdbConnection } from '../media/idb-connection.js';
import { createImageLoadQueue } from '../media/image-load-queue.js';
import { SURVIVAL_BG_MANIFEST } from './survival-bg-manifest.js';
import { buildJsDelivrMirrorUrls, getPreferredMirrorHost, rememberWorkingMirrorHost } from './cdn-mirrors.js';

export const SURVIVAL_BG_CACHE_DB_NAME = 'igs-survival-bg-cache';
export const SURVIVAL_BG_CACHE_STORE = 'entries';
export const SURVIVAL_BG_SRC_ATTR = 'data-survival-bg-src';
export const SURVIVAL_BG_CACHE_MAX_BYTES = 32 * 1024 * 1024;

// 配额恢复最多驱逐 8 条（31 张清单约四分之一），避免一次失败清空缓存；额外留 25% 给记录/索引开销。
const QUOTA_EVICTION_MAX_ENTRIES = 8;
const QUOTA_EVICTION_HEADROOM_RATIO = 1.25;

const SURVIVAL_BG_FILE_RE = /(?:^|\/)survival-bg\/([^/?#]+\.webp)(?:[?#]|$)/i;
const STORAGE_ERROR_NAMES = new Set([
    'QuotaExceededError',
    'NS_ERROR_DOM_QUOTA_REACHED',
    'SecurityError',
    'InvalidStateError',
    'UnknownError',
    'AbortError',
    'VersionError',
    'NotFoundError',
    'DataCloneError',
    'TransactionInactiveError',
    'ConstraintError',
    'ReadOnlyError',
]);
const STORAGE_ERROR_CODES = new Set([
    'idb-unavailable',
    'idb-open-failed',
    'idb-tx-failed',
    'idb-tx-aborted',
    'media-stopped',
]);
const FATAL_IDB_ERROR_NAMES = new Set([
    'SecurityError',
    'VersionError',
    'InvalidStateError',
    'UnknownError',
]);

class BgFetchFailure extends Error {
    constructor(reason, detail = '') {
        super(detail ? `${reason}: ${detail}` : reason);
        this.name = 'BgFetchFailure';
        this.reason = reason;
    }
}

function isRecoverableFetchError(error) {
    if (!error) return false;
    if (error instanceof BgFetchFailure) return true;
    const name = String(error.name || '');
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'TypeError') return true;
    if (error.code === 'bg-fetch-failed') return true;
    return false;
}

function isRecoverableStorageError(error) {
    if (!error) return false;
    const name = String(error.name || '');
    if (STORAGE_ERROR_NAMES.has(name)) return true;
    if (isQuotaExceededError(error)) return true;
    const code = typeof error.code === 'string' ? error.code : '';
    if (code && STORAGE_ERROR_CODES.has(code)) return true;
    if (error.message === 'media-stopped') return true;
    return false;
}

function isQuotaExceededError(error) {
    if (!error) return false;
    const name = String(error.name || '');
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
    if (error.code === 22 || error.code === 1014) return true;
    return false;
}

export function buildSurvivalBgCacheKey(file, hash) {
    return `${String(file || '').trim()}:${String(hash || '').trim()}`;
}

export function extractSurvivalBgFilename(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const match = SURVIVAL_BG_FILE_RE.exec(raw);
    return match ? match[1] : '';
}

function normalizeManifest(manifest) {
    const list = Array.isArray(manifest) ? manifest : [];
    return list
        .filter((item) => item && typeof item.file === 'string' && item.file.trim() && typeof item.hash === 'string' && item.hash.trim())
        .map((item) => {
            const file = item.file.trim();
            const hash = item.hash.trim();
            return Object.freeze({
                file,
                hash,
                bytes: Math.max(0, Number(item.bytes) || 0),
                url: String(item.url || '').trim(),
                key: buildSurvivalBgCacheKey(file, hash),
            });
        });
}

export function createSurvivalBgCache(globalObject = globalThis, options = {}) {
    const manifestEntries = normalizeManifest(options.manifest || SURVIVAL_BG_MANIFEST);
    const byUrl = new Map();
    const byFile = new Map();
    const byFileLower = new Map();
    const activeKeys = new Set();
    for (const entry of manifestEntries) {
        if (entry.url) byUrl.set(entry.url, entry);
        byFile.set(entry.file, entry);
        byFileLower.set(entry.file.toLowerCase(), entry);
        activeKeys.add(entry.key);
    }

    const concurrency = Math.max(1, Math.min(2, Math.round(Number(options.prefetchConcurrency) || 2)));
    const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
        ? Math.floor(Number(options.maxBytes))
        : SURVIVAL_BG_CACHE_MAX_BYTES;
    const idleDelayMs = Math.max(0, Number.isFinite(Number(options.idleDelayMs)) ? Number(options.idleDelayMs) : 2500);
    const idleTimeoutMs = Math.max(0, Number.isFinite(Number(options.idleTimeoutMs)) ? Number(options.idleTimeoutMs) : 4000);
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const logger = options.logger || globalObject?.console || console;
    const fetchImpl = typeof options.fetchImpl === 'function'
        ? options.fetchImpl
        : (typeof globalObject?.fetch === 'function' ? globalObject.fetch.bind(globalObject) : null);
    const idbFactory = options.indexedDB !== undefined ? options.indexedDB : globalObject?.indexedDB;
    const AbortCtor = globalObject?.AbortController || globalThis.AbortController;
    const masterController = AbortCtor ? new AbortCtor() : null;

    const bgQueue = createImageLoadQueue(concurrency);
    const memoryBlobs = new Map(); // cacheKey -> blobUrl
    const blobUrls = new Set();
    const lastAccessAt = new Map(); // cacheKey -> timestamp
    const inFlight = new Map(); // cacheKey -> { priority, promise, cancelQueued }
    const resolvingKeys = new Map(); // cacheKey -> pending resolve count (含 IDB 读取/hydrate)
    const pauseWaiters = new Set();

    let destroyed = false;
    let idbUnavailable = !(idbFactory && typeof idbFactory.open === 'function');
    let idbMissingLogged = false;
    let idbOpened = false;
    let quotaExceeded = false;
    let quotaEvictedCount = 0;
    let highPriorityPending = 0;
    let prefetchPromise = null;
    let idleHandle = null;
    let idleHandleKind = '';
    let visibilityBound = false;
    let unloadBound = false;

    const conn = idbUnavailable
        ? null
        : createIdbConnection(idbFactory, SURVIVAL_BG_CACHE_DB_NAME, 1, (db) => {
            if (!db.objectStoreNames.contains(SURVIVAL_BG_CACHE_STORE)) {
                db.createObjectStore(SURVIVAL_BG_CACHE_STORE, { keyPath: 'key' });
            }
        });

    function debugLog(stage, detail, error) {
        try {
            if (typeof logger?.debug === 'function') {
                const msg = error?.message || (error ? String(error) : '');
                logger.debug(`[IGS survival-bg-cache] ${stage}${detail ? ` (${detail})` : ''}${msg ? `: ${msg}` : ''}`);
            }
        } catch { /* ignore logger failures */ }
    }

    function resolveEntry(url) {
        const raw = String(url || '').trim();
        if (!raw) return null;
        const direct = byUrl.get(raw);
        if (direct) return direct;
        const file = extractSurvivalBgFilename(raw);
        if (!file) return null;
        return byFile.get(file) || byFileLower.get(file.toLowerCase()) || null;
    }

    function isManagedUrl(url) {
        return resolveEntry(url) !== null;
    }

    function isSaveDataEnabled() {
        try {
            return globalObject?.navigator?.connection?.saveData === true;
        } catch {
            return false;
        }
    }

    function isPageHidden() {
        try {
            return globalObject?.document?.visibilityState === 'hidden';
        } catch {
            return false;
        }
    }

    function isBackgroundPaused() {
        return highPriorityPending > 0 || isPageHidden();
    }

    function notifyResume() {
        if (!destroyed && isBackgroundPaused()) return;
        for (const wake of [...pauseWaiters]) {
            pauseWaiters.delete(wake);
            wake();
        }
    }

    const onVisibilityChange = () => {
        notifyResume();
    };
    const onUnload = () => {
        destroy();
    };
    const onPageHide = (event) => {
        if (event && event.persisted === true) return;
        destroy();
    };

    if (typeof globalObject?.document?.addEventListener === 'function') {
        globalObject.document.addEventListener('visibilitychange', onVisibilityChange);
        visibilityBound = true;
    }
    if (typeof globalObject?.addEventListener === 'function') {
        globalObject.addEventListener('unload', onUnload, { once: true });
        globalObject.addEventListener('pagehide', onPageHide);
        unloadBound = true;
    }

    function waitUntilBackgroundAllowed(signal) {
        if (destroyed || signal?.aborted || !isBackgroundPaused()) return Promise.resolve();
        return new Promise((resolve) => {
            let settled = false;
            const wake = () => {
                if (settled) return;
                if (!destroyed && !signal?.aborted && isBackgroundPaused()) return;
                settled = true;
                pauseWaiters.delete(wake);
                signal?.removeEventListener?.('abort', wake);
                resolve();
            };
            pauseWaiters.add(wake);
            signal?.addEventListener?.('abort', wake, { once: true });
        });
    }

    async function ensureIdbReady() {
        if (destroyed) return false;
        if (idbUnavailable || !conn) {
            if (!conn && !idbMissingLogged) {
                idbMissingLogged = true;
                debugLog('idb-unavailable-fallback', SURVIVAL_BG_CACHE_DB_NAME);
            }
            return false;
        }
        if (idbOpened) return true;
        try {
            await conn.open();
            idbOpened = true;
            return true;
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            idbUnavailable = true;
            debugLog('idb-open-fallback', SURVIVAL_BG_CACHE_DB_NAME, error);
            return false;
        }
    }

    async function idbGetBlob(key) {
        if (!await ensureIdbReady()) return null;
        try {
            const row = await conn.transact(
                SURVIVAL_BG_CACHE_STORE,
                'readonly',
                (tx) => tx.objectStore(SURVIVAL_BG_CACHE_STORE).get(key),
                { signal: masterController?.signal },
            );
            if (row?.blob) {
                lastAccessAt.set(key, now());
                return row.blob;
            }
            return null;
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            if (FATAL_IDB_ERROR_NAMES.has(error?.name)) idbUnavailable = true;
            debugLog('idb-read-fallback', key, error);
            return null;
        }
    }

    function rowBytes(row) {
        return Math.max(0, Number(row?.bytes) || 0);
    }

    function lruCandidates(rows, incomingKey) {
        return rows.filter((row) => row && row.key !== incomingKey
            && !inFlight.has(row.key) && !resolvingKeys.has(row.key) && !memoryBlobs.has(row.key))
            .sort((a, b) => {
                const ta = Math.max(Number(a.lastUsedAt) || Number(a.updatedAt) || 0, lastAccessAt.get(a.key) || 0);
                const tb = Math.max(Number(b.lastUsedAt) || Number(b.updatedAt) || 0, lastAccessAt.get(b.key) || 0);
                return ta - tb;
            });
    }

    async function writeBlobOnce(entry, blob, incomingBytes, ts) {
        const evictedKeys = [];
        let fitsBudget = true;
        await conn.transact(
            SURVIVAL_BG_CACHE_STORE,
            'readwrite',
            (tx) => {
                const store = tx.objectStore(SURVIVAL_BG_CACHE_STORE);
                const req = store.getAll();
                req.onsuccess = () => {
                    const rows = Array.isArray(req.result) ? req.result : [];
                    let totalBytes = incomingBytes + rows.reduce((sum, row) => sum + (row?.key === entry.key ? 0 : rowBytes(row)), 0);
                    const victims = [];
                    for (const row of lruCandidates(rows, entry.key)) {
                        if (totalBytes <= maxBytes) break;
                        victims.push(row);
                        totalBytes -= rowBytes(row);
                    }
                    // 使用中的条目不可删；空间不足时不提交任何部分驱逐。
                    if (totalBytes > maxBytes) {
                        fitsBudget = false;
                        return;
                    }
                    for (const row of victims) {
                        store.delete(row.key);
                        evictedKeys.push(row.key);
                    }
                    store.put({
                        key: entry.key,
                        file: entry.file,
                        hash: entry.hash,
                        bytes: incomingBytes,
                        blob,
                        updatedAt: ts,
                        lastUsedAt: ts,
                    });
                };
            },
            { signal: masterController?.signal },
        );
        if (!fitsBudget) return { ok: false, reason: 'over-budget', quotaExceeded: false };
        for (const key of evictedKeys) lastAccessAt.delete(key);
        lastAccessAt.set(entry.key, ts);
        return { ok: true, evictedKeys, quotaExceeded: false };
    }

    async function evictForQuota(entry, incomingBytes) {
        const evictedKeys = [];
        const targetBytes = Math.ceil(incomingBytes * QUOTA_EVICTION_HEADROOM_RATIO);
        // 必须独立提交删除：失败写事务中的删除会随配额错误一起回滚。
        await conn.transact(
            SURVIVAL_BG_CACHE_STORE,
            'readwrite',
            (tx) => {
                const store = tx.objectStore(SURVIVAL_BG_CACHE_STORE);
                const req = store.getAll();
                req.onsuccess = () => {
                    if (quotaExceeded) return;
                    const rows = Array.isArray(req.result) ? req.result : [];
                    const victims = [];
                    let freedBytes = 0;
                    for (const row of lruCandidates(rows, entry.key)) {
                        if (freedBytes >= targetBytes || victims.length >= QUOTA_EVICTION_MAX_ENTRIES) break;
                        if (rowBytes(row) <= 0) continue;
                        victims.push(row);
                        freedBytes += rowBytes(row);
                    }
                    if (freedBytes < targetBytes) return;
                    for (const row of victims) {
                        store.delete(row.key);
                        evictedKeys.push(row.key);
                    }
                };
            },
            { signal: masterController?.signal },
        );
        for (const key of evictedKeys) lastAccessAt.delete(key);
        quotaEvictedCount += evictedKeys.length;
        debugLog('idb-quota-evicted', `${entry.key}: ${evictedKeys.length} entries`);
        return evictedKeys.length;
    }

    async function idbPutBlob(entry, blob) {
        if (quotaExceeded) return { ok: false, reason: 'quota-exceeded', quotaExceeded: true };
        if (!await ensureIdbReady()) return { ok: false, reason: 'idb-unavailable', quotaExceeded: false };
        if (quotaExceeded) return { ok: false, reason: 'quota-exceeded', quotaExceeded: true };
        const incomingBytes = Number.isFinite(Number(blob?.size)) && Number(blob.size) > 0
            ? Number(blob.size)
            : entry.bytes;
        if (incomingBytes > maxBytes) {
            debugLog('idb-over-budget', `${entry.key} (${incomingBytes} > ${maxBytes})`);
            return { ok: false, reason: 'over-budget', quotaExceeded: false };
        }
        const ts = now();
        try {
            return await writeBlobOnce(entry, blob, incomingBytes, ts);
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            if (isQuotaExceededError(error)) {
                try {
                    if (!quotaExceeded && await evictForQuota(entry, incomingBytes) > 0 && !quotaExceeded) {
                        const result = await writeBlobOnce(entry, blob, incomingBytes, ts);
                        if (result.ok) return result;
                    }
                } catch (retryError) {
                    if (!isRecoverableStorageError(retryError)) throw retryError;
                    if (FATAL_IDB_ERROR_NAMES.has(retryError?.name)) idbUnavailable = true;
                    debugLog('idb-quota-retry-fallback', entry.key, retryError);
                }
                quotaExceeded = true;
                cancelScheduledPrefetch();
                debugLog('idb-write-fallback', `${entry.key} (quota-exceeded)`, error);
                return { ok: false, reason: 'quota-exceeded', quotaExceeded: true };
            }
            if (FATAL_IDB_ERROR_NAMES.has(error?.name)) idbUnavailable = true;
            debugLog('idb-write-fallback', entry.key, error);
            return { ok: false, reason: 'storage-error', quotaExceeded: false };
        }
    }

    async function idbListKeys() {
        if (!await ensureIdbReady()) return null;
        try {
            const keys = await conn.transact(
                SURVIVAL_BG_CACHE_STORE,
                'readonly',
                (tx) => tx.objectStore(SURVIVAL_BG_CACHE_STORE).getAllKeys(),
                { signal: masterController?.signal },
            );
            return Array.isArray(keys) ? keys : [];
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            if (FATAL_IDB_ERROR_NAMES.has(error?.name)) idbUnavailable = true;
            debugLog('idb-keys-fallback', SURVIVAL_BG_CACHE_DB_NAME, error);
            return null;
        }
    }

    async function idbDeleteKeys(keys) {
        if (!Array.isArray(keys) || keys.length === 0) return 0;
        if (!await ensureIdbReady()) return 0;
        try {
            await conn.transact(
                SURVIVAL_BG_CACHE_STORE,
                'readwrite',
                (tx) => {
                    const store = tx.objectStore(SURVIVAL_BG_CACHE_STORE);
                    for (const key of keys) store.delete(key);
                    return () => keys.length;
                },
                { signal: masterController?.signal },
            );
            return keys.length;
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            debugLog('idb-prune-fallback', `${keys.length} keys`, error);
            return 0;
        }
    }

    function ensureBlobUrl(key, blob) {
        if (destroyed || !blob) return '';
        if (memoryBlobs.has(key)) return memoryBlobs.get(key);
        const createObjectURL = globalObject?.URL?.createObjectURL;
        if (typeof createObjectURL !== 'function') {
            debugLog('create-object-url-unavailable', key);
            return '';
        }
        const blobUrl = String(createObjectURL.call(globalObject.URL, blob) || '');
        if (!blobUrl) return '';
        memoryBlobs.set(key, blobUrl);
        blobUrls.add(blobUrl);
        return blobUrl;
    }

    async function fetchImageBlob(fetchUrl, { priority = 'low', signal } = {}) {
        if (destroyed || signal?.aborted || !fetchImpl) return null;
        const init = {
            mode: 'cors',
            credentials: 'omit',
            priority,
            ...(signal ? { signal } : {}),
        };
        const candidates = buildJsDelivrMirrorUrls(fetchUrl, { preferredHost: getPreferredMirrorHost(globalObject) });
        for (const candidateUrl of candidates) {
            if (destroyed || signal?.aborted) return null;
            let response;
            try {
                response = await fetchImpl(candidateUrl, init);
            } catch (error) {
                if (!isRecoverableFetchError(error)) throw error;
                if (error?.name === 'AbortError') return null;
                if (!destroyed) {
                    debugLog('fetch-cors-or-network-fallback', candidateUrl, error);
                }
                continue;
            }
            if (destroyed || signal?.aborted) return null;
            if (!response) {
                debugLog('fetch-empty-response-fallback', candidateUrl);
                continue;
            }
            if (response.type === 'opaque') {
                debugLog('fetch-opaque-response-fallback', candidateUrl);
                continue;
            }
            if (!response.ok) {
                debugLog('fetch-http-error-fallback', `${candidateUrl} status=${response.status}`);
                continue;
            }
            let blob;
            try {
                blob = typeof response.blob === 'function' ? await response.blob() : null;
            } catch (error) {
                if (!isRecoverableFetchError(error)) throw error;
                if (error?.name === 'AbortError') return null;
                if (!destroyed) {
                    debugLog('fetch-blob-read-fallback', candidateUrl, error);
                }
                continue;
            }
            if (destroyed || signal?.aborted) return null;
            if (!blob || (Number.isFinite(Number(blob.size)) && Number(blob.size) <= 0)) {
                debugLog('fetch-empty-blob-fallback', candidateUrl);
                continue;
            }
            rememberWorkingMirrorHost(candidateUrl, globalObject);
            return blob;
        }
        return null;
    }

    function peek(url) {
        if (destroyed) return '';
        const entry = resolveEntry(url);
        if (!entry) return '';
        const hit = memoryBlobs.get(entry.key) || '';
        if (hit) lastAccessAt.set(entry.key, now());
        return hit;
    }

    async function resolveDetailed(url, opts = {}) {
        const key = resolveEntry(url)?.key;
        if (key) resolvingKeys.set(key, (resolvingKeys.get(key) || 0) + 1);
        try {
            return await resolveEntryDetailed(url, opts);
        } finally {
            const remaining = (resolvingKeys.get(key) || 0) - 1;
            if (remaining > 0) resolvingKeys.set(key, remaining);
            else resolvingKeys.delete(key);
        }
    }

    async function resolveEntryDetailed(url, { priority = 'high' } = {}) {
        if (destroyed) return { ok: false, url: '', source: 'destroyed', key: '' };
        const entry = resolveEntry(url);
        if (!entry) return { ok: false, url: '', source: 'unmanaged', key: '' };

        const memHit = memoryBlobs.get(entry.key);
        if (memHit) {
            lastAccessAt.set(entry.key, now());
            return { ok: true, url: memHit, source: 'memory', key: entry.key };
        }

        if (!await ensureIdbReady()) {
            return { ok: false, url: '', source: 'idb-unavailable', key: entry.key };
        }

        const diskBlob = await idbGetBlob(entry.key);
        if (destroyed) return { ok: false, url: '', source: 'destroyed', key: entry.key };
        if (diskBlob) {
            const blobUrl = ensureBlobUrl(entry.key, diskBlob);
            if (blobUrl) return { ok: true, url: blobUrl, source: 'idb', key: entry.key };
            return { ok: false, url: '', source: 'fallback', key: entry.key };
        }

        if (quotaExceeded) return { ok: false, url: '', source: 'quota-exceeded', key: entry.key };

        if (!fetchImpl) {
            return { ok: false, url: '', source: 'no-fetch', key: entry.key };
        }

        const existingFlight = inFlight.get(entry.key);
        if (existingFlight) {
            // 如果同图已在后台请求中，等待同一次请求并转为 blobUrl，避免重复下载；高优等待期间暂停新后台任务。
            const isHighWait = priority !== 'low';
            if (isHighWait) highPriorityPending += 1;
            let blob = null;
            try {
                blob = await existingFlight.promise;
            } finally {
                if (isHighWait) {
                    highPriorityPending = Math.max(0, highPriorityPending - 1);
                    notifyResume();
                }
            }
            if (destroyed || !blob) return { ok: false, url: '', source: 'fallback', key: entry.key };
            const blobUrl = ensureBlobUrl(entry.key, blob);
            return blobUrl
                ? { ok: true, url: blobUrl, source: 'network', key: entry.key }
                : { ok: false, url: '', source: 'fallback', key: entry.key };
        }

        const fetchUrl = String(url || '').trim() || entry.url;
        const isHigh = priority !== 'low';
        if (isHigh) highPriorityPending += 1;
        const flightPromise = (async () => {
            try {
                const blob = await fetchImageBlob(fetchUrl, {
                    priority: isHigh ? 'high' : 'low',
                    signal: masterController?.signal,
                });
                if (!blob || destroyed) return null;
                const putRes = await idbPutBlob(entry, blob);
                if (!putRes.ok) return null;
                return blob;
            } finally {
                if (inFlight.get(entry.key)?.promise === flightPromise) {
                    inFlight.delete(entry.key);
                }
                if (isHigh) {
                    highPriorityPending = Math.max(0, highPriorityPending - 1);
                    notifyResume();
                }
            }
        })();

        inFlight.set(entry.key, { priority: isHigh ? 'high' : 'low', promise: flightPromise });
        const blob = await flightPromise;
        if (destroyed || !blob) return { ok: false, url: '', source: 'fallback', key: entry.key };
        const blobUrl = ensureBlobUrl(entry.key, blob);
        return blobUrl
            ? { ok: true, url: blobUrl, source: 'network', key: entry.key }
            : { ok: false, url: '', source: 'fallback', key: entry.key };
    }

    async function resolve(url, opts = {}) {
        const res = await resolveDetailed(url, opts);
        return res.ok ? res.url : '';
    }

    async function prefetch() {
        if (destroyed) return { ok: false, skipped: 'destroyed', stoppedByQuota: false, fetched: 0, skippedExisting: 0, pruned: 0, failed: 0 };
        if (quotaExceeded) {
            debugLog('prefetch-skip-quota-exceeded');
            return { ok: false, skipped: 'quota-exceeded', stoppedByQuota: true, fetched: 0, skippedExisting: 0, pruned: 0, failed: 0 };
        }
        if (isSaveDataEnabled()) {
            debugLog('prefetch-skip-save-data');
            return { ok: true, skipped: 'save-data', stoppedByQuota: false, fetched: 0, skippedExisting: 0, pruned: 0, failed: 0 };
        }
        if (!fetchImpl) {
            return { ok: false, skipped: 'no-fetch', stoppedByQuota: false, fetched: 0, skippedExisting: 0, pruned: 0, failed: 0 };
        }
        if (prefetchPromise) return prefetchPromise;

        prefetchPromise = (async () => {
            const existingKeys = await idbListKeys();
            if (destroyed) return { ok: false, skipped: 'destroyed', stoppedByQuota: false, fetched: 0, skippedExisting: 0, pruned: 0, failed: 0 };
            if (existingKeys === null) {
                return { ok: false, skipped: 'idb-unavailable', stoppedByQuota: false, fetched: 0, skippedExisting: 0, pruned: 0, failed: 0 };
            }

            const existingSet = new Set(existingKeys);
            const staleKeys = existingKeys.filter((key) => !activeKeys.has(key));
            const pruned = staleKeys.length ? await idbDeleteKeys(staleKeys) : 0;

            const toFetch = manifestEntries.filter((entry) => !existingSet.has(entry.key) && entry.url);
            const skippedExisting = manifestEntries.length - toFetch.length;
            let fetched = 0;
            let failed = 0;

            // 通过复用的 createImageLoadQueue(1..2) 控制并发，并在每个条目开始前遵守暂停闸门（高优按需请求或页面隐藏时暂停）。
            let cursor = 0;
            const runWorker = async () => {
                while (!destroyed && !quotaExceeded && !masterController?.signal?.aborted) {
                    await waitUntilBackgroundAllowed(masterController?.signal);
                    if (destroyed || quotaExceeded || masterController?.signal?.aborted) break;
                    if (isSaveDataEnabled()) break;
                    const index = cursor;
                    cursor += 1;
                    if (index >= toFetch.length) break;
                    const entry = toFetch[index];
                    if (!entry || memoryBlobs.has(entry.key) || existingSet.has(entry.key)) continue;

                    await bgQueue.run(async (signal) => {
                        await waitUntilBackgroundAllowed(signal);
                        if (destroyed || quotaExceeded || signal?.aborted) return;
                        if (memoryBlobs.has(entry.key) || existingSet.has(entry.key)) return;
                        if (inFlight.has(entry.key)) {
                            await inFlight.get(entry.key).promise;
                            return;
                        }
                        const flightPromise = (async () => {
                            try {
                                const blob = await fetchImageBlob(entry.url, { priority: 'low', signal });
                                if (!blob || destroyed || quotaExceeded || signal?.aborted) {
                                    if (!destroyed && !quotaExceeded && !signal?.aborted) failed += 1;
                                    return null;
                                }
                                // 预取只写 IDB，不创建 blob URL，节省内存。
                                const putRes = await idbPutBlob(entry, blob);
                                if (putRes.ok) {
                                    existingSet.add(entry.key);
                                    fetched += 1;
                                    return blob;
                                }
                                failed += 1;
                                return null;
                            } finally {
                                if (inFlight.get(entry.key)?.promise === flightPromise) {
                                    inFlight.delete(entry.key);
                                }
                            }
                        })();
                        inFlight.set(entry.key, { priority: 'low', promise: flightPromise });
                        await flightPromise;
                    }, masterController?.signal, { high: false });
                }
            };

            const workers = [];
            const workerCount = Math.min(concurrency, Math.max(1, toFetch.length));
            for (let i = 0; i < workerCount; i += 1) {
                workers.push(runWorker());
            }
            await Promise.all(workers);

            return {
                ok: !quotaExceeded,
                skipped: quotaExceeded ? 'quota-exceeded' : '',
                stoppedByQuota: quotaExceeded,
                fetched,
                skippedExisting,
                pruned,
                failed,
            };
        })().finally(() => {
            prefetchPromise = null;
        });

        return prefetchPromise;
    }

    function cancelScheduledPrefetch() {
        if (idleHandle == null) return;
        const handle = idleHandle;
        const kind = idleHandleKind;
        idleHandle = null;
        idleHandleKind = '';
        if (kind === 'idle') {
            if (typeof globalObject?.cancelIdleCallback === 'function') {
                try { globalObject.cancelIdleCallback(handle); } catch { /* ignore */ }
            } else if (typeof globalThis.cancelIdleCallback === 'function') {
                try { globalThis.cancelIdleCallback(handle); } catch { /* ignore */ }
            }
        } else if (kind === 'timeout') {
            if (typeof globalObject?.clearTimeout === 'function') {
                globalObject.clearTimeout(handle);
            } else {
                clearTimeout(handle);
            }
        }
    }

    function schedulePrefetch() {
        if (destroyed) return { ok: false, skipped: 'destroyed' };
        if (quotaExceeded) {
            debugLog('schedule-prefetch-skip-quota-exceeded');
            return { ok: false, skipped: 'quota-exceeded' };
        }
        if (isSaveDataEnabled()) {
            debugLog('schedule-prefetch-skip-save-data');
            return { ok: true, skipped: 'save-data' };
        }
        if (idleHandle != null || prefetchPromise) return { ok: true, scheduled: true, alreadyPending: true };

        const trigger = () => {
            idleHandle = null;
            idleHandleKind = '';
            if (destroyed) return;
            void prefetch();
        };

        if (typeof globalObject?.requestIdleCallback === 'function') {
            idleHandleKind = 'idle';
            idleHandle = globalObject.requestIdleCallback(trigger, { timeout: idleTimeoutMs });
            return { ok: true, scheduled: true, mode: 'idle' };
        }
        const setTimer = typeof globalObject?.setTimeout === 'function'
            ? globalObject.setTimeout.bind(globalObject)
            : setTimeout;
        idleHandleKind = 'timeout';
        idleHandle = setTimer(trigger, idleDelayMs);
        idleHandle?.unref?.();
        return { ok: true, scheduled: true, mode: 'timeout' };
    }

    function firstFrameSrc(url) {
        const raw = String(url || '').trim();
        if (!raw) return '';
        return peek(raw) || raw;
    }

    async function hydrateImage(imgEl, explicitLogicalUrl = '') {
        if (destroyed || !imgEl) return { ok: false, replaced: false, reason: 'invalid' };
        const logicalUrl = String(explicitLogicalUrl || imgEl.getAttribute?.(SURVIVAL_BG_SRC_ATTR) || '').trim();
        if (!logicalUrl || !isManagedUrl(logicalUrl)) {
            return { ok: false, replaced: false, reason: 'unmanaged' };
        }
        if (typeof imgEl.setAttribute === 'function' && imgEl.getAttribute?.(SURVIVAL_BG_SRC_ATTR) !== logicalUrl) {
            imgEl.setAttribute(SURVIVAL_BG_SRC_ATTR, logicalUrl);
        }
        const currentSrc = String(imgEl.getAttribute?.('src') || imgEl.src || '').trim();
        const expectedBlob = peek(logicalUrl);
        if (expectedBlob && currentSrc === expectedBlob) {
            return { ok: true, replaced: false, source: 'memory', reason: 'already-blob' };
        }

        const wasConnected = imgEl.isConnected === true;
        const result = await resolveDetailed(logicalUrl, { priority: 'high' });
        if (destroyed || !result.ok || !result.url) {
            return { ok: false, replaced: false, source: result.source, reason: 'fallback' };
        }
        // 同图校验：元素已被卸载或切换为另一张逻辑图时禁止替换，防止错图。
        if (wasConnected && imgEl.isConnected === false) {
            return { ok: false, replaced: false, source: result.source, reason: 'detached' };
        }
        if (imgEl.getAttribute?.(SURVIVAL_BG_SRC_ATTR) !== logicalUrl) {
            return { ok: false, replaced: false, source: result.source, reason: 'src-mismatch' };
        }
        const liveSrc = String(imgEl.getAttribute?.('src') || imgEl.src || '').trim();
        const holdingOtherBlob = liveSrc.startsWith('blob:') && liveSrc !== result.url;
        // 原图已完成显示则不再替换为 blob，避免二次闪烁（但缓存已经写入）。
        if (!holdingOtherBlob && imgEl.complete === true && Number(imgEl.naturalWidth) > 0) {
            return { ok: true, replaced: false, source: result.source, reason: 'already-loaded' };
        }
        imgEl.src = result.url;
        return { ok: true, replaced: true, source: result.source, reason: 'hydrated' };
    }

    function hydrateContainer(containerEl) {
        if (destroyed || !containerEl || typeof containerEl.querySelectorAll !== 'function') return [];
        const imgs = Array.from(containerEl.querySelectorAll(`img[${SURVIVAL_BG_SRC_ATTR}]`));
        return imgs.map((img) => hydrateImage(img));
    }

    function applyBackground(el, logicalUrl, { onApply } = {}) {
        const raw = String(logicalUrl || '').trim();
        if (!el || !raw) return Promise.resolve({ ok: false, replaced: false, reason: 'invalid' });
        const writeBg = (targetUrl) => {
            if (typeof onApply === 'function') {
                onApply(targetUrl);
            } else if (el.style) {
                el.style.backgroundImage = targetUrl ? `url("${String(targetUrl).replace(/"/g, '%22')}")` : '';
            }
        };
        if (!isManagedUrl(raw)) {
            if (typeof el.removeAttribute === 'function') el.removeAttribute(SURVIVAL_BG_SRC_ATTR);
            writeBg(raw);
            return Promise.resolve({ ok: false, replaced: false, reason: 'unmanaged' });
        }
        if (typeof el.setAttribute === 'function') el.setAttribute(SURVIVAL_BG_SRC_ATTR, raw);
        const memHit = peek(raw);
        writeBg(memHit || raw);
        if (memHit) return Promise.resolve({ ok: true, replaced: false, source: 'memory', reason: 'already-blob' });

        const wasConnected = el.isConnected === true;
        return resolveDetailed(raw, { priority: 'high' }).then((result) => {
            if (destroyed || !result.ok || !result.url) {
                return { ok: false, replaced: false, source: result.source, reason: 'fallback' };
            }
            if (wasConnected && el.isConnected === false) {
                return { ok: false, replaced: false, source: result.source, reason: 'detached' };
            }
            if (el.getAttribute?.(SURVIVAL_BG_SRC_ATTR) !== raw) {
                return { ok: false, replaced: false, source: result.source, reason: 'src-mismatch' };
            }
            writeBg(result.url);
            return { ok: true, replaced: true, source: result.source, reason: 'hydrated' };
        });
    }

    async function getUsage() {
        const base = {
            count: 0,
            bytes: 0,
            maxBytes,
            memoryBlobCount: memoryBlobs.size,
            quotaExceeded,
            quotaEvictedCount,
            entries: [],
            idbUnavailable,
        };
        if (destroyed || !await ensureIdbReady()) {
            return { ...base, idbUnavailable };
        }
        try {
            const rows = await conn.transact(
                SURVIVAL_BG_CACHE_STORE,
                'readonly',
                (tx) => tx.objectStore(SURVIVAL_BG_CACHE_STORE).getAll(),
                { signal: masterController?.signal },
            );
            const list = Array.isArray(rows) ? rows : [];
            const entries = list.map((row) => ({
                key: String(row?.key || ''),
                file: String(row?.file || ''),
                hash: String(row?.hash || ''),
                bytes: Math.max(0, Number(row?.bytes) || 0),
                updatedAt: Number(row?.updatedAt) || 0,
            }));
            const bytes = entries.reduce((sum, item) => sum + item.bytes, 0);
            return {
                count: entries.length,
                bytes,
                maxBytes,
                memoryBlobCount: memoryBlobs.size,
                quotaExceeded,
                quotaEvictedCount,
                entries,
                idbUnavailable: false,
            };
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            if (FATAL_IDB_ERROR_NAMES.has(error?.name)) idbUnavailable = true;
            debugLog('idb-usage-fallback', SURVIVAL_BG_CACHE_DB_NAME, error);
            return { ...base, idbUnavailable };
        }
    }

    function revokeAllBlobUrls() {
        const revokedCount = blobUrls.size;
        const revokeObjectURL = globalObject?.URL?.revokeObjectURL;
        if (typeof revokeObjectURL === 'function') {
            for (const url of blobUrls) {
                try { revokeObjectURL.call(globalObject.URL, url); } catch { /* ignore */ }
            }
        }
        blobUrls.clear();
        memoryBlobs.clear();
        return revokedCount;
    }

    async function clear() {
        const revokedCount = revokeAllBlobUrls();
        lastAccessAt.clear();
        quotaExceeded = false;
        quotaEvictedCount = 0;
        if (destroyed || !await ensureIdbReady()) {
            return { ok: !destroyed && !idbUnavailable, revokedCount, clearedIdb: false };
        }
        try {
            await conn.transact(
                SURVIVAL_BG_CACHE_STORE,
                'readwrite',
                (tx) => tx.objectStore(SURVIVAL_BG_CACHE_STORE).clear(),
                { signal: masterController?.signal },
            );
            return { ok: true, revokedCount, clearedIdb: true };
        } catch (error) {
            if (!isRecoverableStorageError(error)) throw error;
            if (FATAL_IDB_ERROR_NAMES.has(error?.name)) idbUnavailable = true;
            debugLog('idb-clear-fallback', SURVIVAL_BG_CACHE_DB_NAME, error);
            return { ok: false, revokedCount, clearedIdb: false };
        }
    }

    function destroy() {
        if (destroyed) return { ok: true, reason: 'already-destroyed' };
        destroyed = true;
        cancelScheduledPrefetch();
        if (visibilityBound && typeof globalObject?.document?.removeEventListener === 'function') {
            globalObject.document.removeEventListener('visibilitychange', onVisibilityChange);
            visibilityBound = false;
        }
        if (unloadBound && typeof globalObject?.removeEventListener === 'function') {
            globalObject.removeEventListener('unload', onUnload);
            globalObject.removeEventListener('pagehide', onPageHide);
            unloadBound = false;
        }
        masterController?.abort();
        notifyResume();
        revokeAllBlobUrls();
        lastAccessAt.clear();
        inFlight.clear();
        resolvingKeys.clear();
        if (conn) void conn.close().catch(() => {});
        return { ok: true };
    }

    return {
        get destroyed() { return destroyed; },
        get manifest() { return manifestEntries; },
        isManagedUrl,
        resolveEntry,
        peek,
        firstFrameSrc,
        resolve,
        resolveDetailed,
        prefetch,
        schedulePrefetch,
        hydrateImage,
        hydrateContainer,
        applyBackground,
        getUsage,
        clear,
        destroy,
        stats: () => ({
            manifestCount: manifestEntries.length,
            memoryBlobCount: memoryBlobs.size,
            inFlightCount: inFlight.size,
            highPriorityPending,
            maxBytes,
            quotaExceeded,
            quotaEvictedCount,
            idbUnavailable,
            destroyed,
            queue: bgQueue.stats(),
        }),
    };
}
