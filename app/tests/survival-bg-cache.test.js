import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import { createFakeIndexedDB } from './helpers/fake-idb.js';
import { SURVIVAL_BG_MANIFEST } from '../src/survival/survival-bg-manifest.js';
import {
    SURVIVAL_BG_CACHE_DB_NAME,
    SURVIVAL_BG_CACHE_MAX_BYTES,
    SURVIVAL_BG_CACHE_STORE,
    SURVIVAL_BG_SRC_ATTR,
    buildSurvivalBgCacheKey,
    createSurvivalBgCache,
    extractSurvivalBgFilename,
} from '../src/survival/survival-bg-cache.js';
import {
    SURVIVAL_BG_ASSETS_DIR,
    generateSurvivalBgManifest,
} from '../scripts/gen-survival-bg-manifest.mjs';
import { matchSurvivalBackground } from '../src/survival/survival-bg-catalog.js';
import {
    getDestinationBgSpec,
    getDestinationBgUrl,
    getEmotionArtUrl,
    getOutcomeIllustrationSpec,
} from '../src/visual/survival/camp-panel-icons.js';

function makeTestManifest(count = 4) {
    const names = [
        'bg-abandoned-clinic.webp',
        'bg-ash-highway.webp',
        'bg-brick-kiln-camp.webp',
        'bg-cold-night-shelter.webp',
        'evt-acid-rain.webp',
        'evt-zombie-defense.webp',
    ];
    return names.slice(0, count).map((file, idx) => ({
        file,
        hash: `hash0000000${idx}`,
        bytes: 120000 + idx * 1000,
        url: `https://cdn.example.test/app/dist/survival-bg/${file}`,
    }));
}

function makeFakeGlobal({
    indexedDB = createFakeIndexedDB(),
    fetchImpl = null,
    saveData = false,
    visibilityState = 'visible',
    withIdleCallback = true,
} = {}) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const doc = dom.window.document;
    let currentVisibility = visibilityState;
    Object.defineProperty(doc, 'visibilityState', {
        configurable: true,
        get: () => currentVisibility,
    });

    const createdBlobs = [];
    const revokedBlobs = [];
    let blobSeq = 0;
    const URLObj = {
        createObjectURL(blob) {
            const url = `blob:https://cdn.example.test/${++blobSeq}`;
            createdBlobs.push({ url, blob });
            return url;
        },
        revokeObjectURL(url) {
            revokedBlobs.push(url);
        },
    };

    const debugLogs = [];
    const idleQueue = [];
    let idleSeq = 0;

    const globalObj = {
        document: doc,
        indexedDB,
        URL: URLObj,
        AbortController,
        setTimeout,
        clearTimeout,
        addEventListener: dom.window.addEventListener.bind(dom.window),
        removeEventListener: dom.window.removeEventListener.bind(dom.window),
        dispatchEvent: dom.window.dispatchEvent.bind(dom.window),
        navigator: {
            connection: { saveData },
        },
        console: {
            debug: (...args) => debugLogs.push(args.join(' ')),
            warn: () => {},
            error: () => {},
        },
        ...(fetchImpl ? { fetch: fetchImpl } : {}),
        ...(withIdleCallback ? {
            requestIdleCallback(cb, opts) {
                const id = ++idleSeq;
                idleQueue.push({ id, cb, opts, cancelled: false });
                return id;
            },
            cancelIdleCallback(id) {
                const item = idleQueue.find((x) => x.id === id);
                if (item) item.cancelled = true;
            },
        } : {}),
    };

    return {
        dom,
        doc,
        globalObj,
        createdBlobs,
        revokedBlobs,
        debugLogs,
        idleQueue,
        setVisibility(next) {
            currentVisibility = next;
            doc.dispatchEvent(new dom.window.Event('visibilitychange'));
        },
        flushIdle() {
            const items = idleQueue.splice(0, idleQueue.length);
            for (const item of items) {
                if (!item.cancelled) item.cb({ didTimeout: false, timeRemaining: () => 50 });
            }
        },
    };
}

function makeBlobResponse(text = 'fake-webp-bytes', { ok = true, status = 200, type = 'cors' } = {}) {
    const blob = new Blob([text], { type: 'image/webp' });
    return {
        ok,
        status,
        type,
        async blob() {
            return blob;
        },
    };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

async function seedIdbEntry(idb, row) {
    const db = await new Promise((resolve, reject) => {
        const req = idb.open(SURVIVAL_BG_CACHE_DB_NAME, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(SURVIVAL_BG_CACHE_STORE)) {
                req.result.createObjectStore(SURVIVAL_BG_CACHE_STORE, { keyPath: 'key' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
        const tx = db.transaction(SURVIVAL_BG_CACHE_STORE, 'readwrite');
        tx.objectStore(SURVIVAL_BG_CACHE_STORE).put(row);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
}

async function readIdbKeys(idb) {
    const db = await new Promise((resolve, reject) => {
        const req = idb.open(SURVIVAL_BG_CACHE_DB_NAME, 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return new Promise((resolve, reject) => {
        const tx = db.transaction(SURVIVAL_BG_CACHE_STORE, 'readonly');
        const req = tx.objectStore(SURVIVAL_BG_CACHE_STORE).getAllKeys();
        tx.oncomplete = () => resolve(req.result || []);
        tx.onabort = () => reject(tx.error);
    });
}

// 在 fake IDB 的异步 put job 内注入错误，保留其事务回滚/串行提交语义；不修改共享 helper。
function injectPutFailures(idb, errors, { beforeDelete } = {}) {
    const puts = [];
    const deletes = [];
    let transactionId = 0;
    const open = idb.open.bind(idb);
    idb.open = (...args) => {
        const request = open(...args);
        Object.defineProperty(request, 'onsuccess', {
            set(callback) {
                this.onOpen = () => {
                    const db = request.result;
                    const transaction = db.transaction.bind(db);
                    db.transaction = (...txArgs) => {
                        const tx = transaction(...txArgs);
                        const id = ++transactionId;
                        const objectStore = tx.objectStore.bind(tx);
                        tx.objectStore = (name) => {
                            const store = objectStore(name);
                            const put = store.put;
                            const remove = store.delete;
                            store.put = (value) => {
                                const committedKeys = [...idb.databases.get(SURVIVAL_BG_CACHE_DB_NAME).stores.get(name).rows.keys()];
                                puts.push({ id, key: value.key, committedKeys });
                                const error = errors.shift();
                                if (!error) return put(value);
                                return put(Object.defineProperty({}, store.keyPath, { get() { throw error; } }));
                            };
                            store.delete = (key) => {
                                deletes.push({ id, key });
                                beforeDelete?.();
                                return remove(key);
                            };
                            return store;
                        };
                        return tx;
                    };
                    callback?.();
                };
            },
            get() { return this.onOpen; },
        });
        return request;
    };
    return { puts, deletes };
}

function cacheRow(entry, bytes = 100, lastUsedAt = 1) {
    return { ...entry, key: buildSurvivalBgCacheKey(entry.file, entry.hash), bytes,
        blob: new Blob(['x'.repeat(bytes)], { type: 'image/webp' }), updatedAt: lastUsedAt, lastUsedAt };
}

test('extractSurvivalBgFilename reads an absolute package URL with query and fragment', () => {
    const url = 'https://cdn.jsdmirror.com/gh/AlbusKen/igs-survival-assets@1111111111111111111111111111111111111111/survival-bg/bg-camp.webp?v=1#scene';
    assert.equal(extractSurvivalBgFilename(url), 'bg-camp.webp');
});

test('manifest stays strictly in sync with app/assets/survival-bg/*.webp', () => {
    const diskFiles = fs.readdirSync(SURVIVAL_BG_ASSETS_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.webp'))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, 'en'));

    assert.ok(diskFiles.length >= 31, `expected at least 31 survival-bg webp assets, got ${diskFiles.length}`);
    assert.deepEqual(
        SURVIVAL_BG_MANIFEST.map((item) => item.file),
        diskFiles,
        'SURVIVAL_BG_MANIFEST files must match app/assets/survival-bg/*.webp (run: node app/scripts/gen-survival-bg-manifest.mjs)',
    );

    for (const item of SURVIVAL_BG_MANIFEST) {
        const buf = fs.readFileSync(path.join(SURVIVAL_BG_ASSETS_DIR, item.file));
        const expectedHash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
        assert.equal(item.hash, expectedHash, `hash mismatch for ${item.file}`);
        assert.equal(item.bytes, buf.length, `bytes mismatch for ${item.file}`);
        assert.ok(item.url.endsWith(`/survival-bg/${item.file}`), `url should resolve to /survival-bg/${item.file}`);
    }

    const check = generateSurvivalBgManifest({ checkOnly: true });
    assert.equal(check.ok, true, 'gen-survival-bg-manifest.mjs --check must report in sync');
});

test('prefetch skips already cached same-hash entries, prunes stale hash entries, and does not create blob URLs eagerly', async () => {
    const manifest = makeTestManifest(3);
    const idb = createFakeIndexedDB();
    const keepKey = buildSurvivalBgCacheKey(manifest[0].file, manifest[0].hash);
    const staleKey = buildSurvivalBgCacheKey(manifest[1].file, 'oldhash99999');

    await seedIdbEntry(idb, {
        key: keepKey,
        file: manifest[0].file,
        hash: manifest[0].hash,
        bytes: 12,
        blob: new Blob(['cached-0'], { type: 'image/webp' }),
        updatedAt: 1,
    });
    await seedIdbEntry(idb, {
        key: staleKey,
        file: manifest[1].file,
        hash: 'oldhash99999',
        bytes: 12,
        blob: new Blob(['stale-1'], { type: 'image/webp' }),
        updatedAt: 1,
    });

    const requested = [];
    const env = makeFakeGlobal({
        indexedDB: idb,
        fetchImpl: async (url, init) => {
            requested.push({ url, priority: init?.priority });
            return makeBlobResponse(`bytes:${url}`);
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest, prefetchConcurrency: 2 });
    const res = await cache.prefetch();

    assert.equal(res.ok, true);
    assert.equal(res.skippedExisting, 1);
    assert.equal(res.pruned, 1);
    assert.equal(res.fetched, 2);
    assert.deepEqual(
        requested.map((r) => r.url).sort(),
        [manifest[1].url, manifest[2].url].sort(),
    );
    assert.ok(requested.every((r) => r.priority === 'low'), 'prefetch must use priority: low');
    assert.equal(env.createdBlobs.length, 0, 'prefetch must not eagerly create blob URLs');

    const keys = await readIdbKeys(idb);
    assert.ok(!keys.includes(staleKey), 'stale hash key must be pruned');
    assert.ok(keys.includes(keepKey));
    assert.ok(keys.includes(buildSurvivalBgCacheKey(manifest[1].file, manifest[1].hash)));
    assert.ok(keys.includes(buildSurvivalBgCacheKey(manifest[2].file, manifest[2].hash)));

    // On-demand read of prefetched entry hits IDB without any extra network fetch and lazily creates blob URL
    const resolved = await cache.resolveDetailed(manifest[1].url);
    assert.equal(resolved.ok, true);
    assert.equal(resolved.source, 'idb');
    assert.ok(resolved.url.startsWith('blob:'));
    assert.equal(requested.length, 2, 'IDB hit must not trigger network fetch');
    assert.equal(cache.peek(manifest[1].url), resolved.url, 'subsequent peek must return blob URL synchronously');

    cache.destroy();
});

test('on-demand request jumps ahead with priority:high, pauses background queue until done, then resumes', async () => {
    const manifest = makeTestManifest(5);
    const gates = new Map();
    const calls = [];
    const env = makeFakeGlobal({
        fetchImpl: (url, init) => {
            calls.push({ url, priority: init?.priority });
            const gate = deferred();
            gates.set(url, gate);
            return gate.promise;
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest, prefetchConcurrency: 1 });
    const prefetchDone = cache.prefetch();

    // Wait for first background item to enter fetch
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, manifest[0].url);
    assert.equal(calls[0].priority, 'low');

    // Trigger on-demand request for manifest[4] while manifest[0] is still in-flight
    const urgentPromise = cache.resolveDetailed(manifest[4].url, { priority: 'high' });
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(calls.length, 2, 'on-demand request must jump ahead immediately');
    assert.equal(calls[1].url, manifest[4].url);
    assert.equal(calls[1].priority, 'high');

    // Complete manifest[0] while urgent manifest[4] is STILL in-flight -> background must stay PAUSED
    gates.get(manifest[0].url).resolve(makeBlobResponse('img-0'));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(calls.length, 2, 'background queue must stay paused while on-demand fetch is in-flight');

    // Now finish urgent manifest[4] -> background resumes for manifest[1..3] and skips already-cached manifest[4]
    gates.get(manifest[4].url).resolve(makeBlobResponse('img-4'));
    const urgentRes = await urgentPromise;
    assert.equal(urgentRes.ok, true);
    assert.equal(urgentRes.source, 'network');
    assert.ok(urgentRes.url.startsWith('blob:'));

    // Release remaining background items
    for (let i = 1; i <= 3; i += 1) {
        await new Promise((r) => setTimeout(r, 15));
        const gate = gates.get(manifest[i].url);
        assert.ok(gate, `expected background queue to resume for ${manifest[i].file}`);
        gate.resolve(makeBlobResponse(`img-${i}`));
    }
    const pfRes = await prefetchDone;
    assert.equal(pfRes.ok, true);
    assert.equal(
        calls.filter((c) => c.url === manifest[4].url).length,
        1,
        'already-resolved on-demand entry must not be fetched a second time by background prefetch',
    );

    cache.destroy();
});

test('prefetch is skipped when navigator.connection.saveData is true', async () => {
    const manifest = makeTestManifest(3);
    let fetchCount = 0;
    const env = makeFakeGlobal({
        saveData: true,
        fetchImpl: async () => {
            fetchCount += 1;
            return makeBlobResponse('x');
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest });
    const sched = cache.schedulePrefetch();
    assert.equal(sched.skipped, 'save-data');
    env.flushIdle();
    const res = await cache.prefetch();
    assert.equal(res.skipped, 'save-data');
    assert.equal(fetchCount, 0);

    cache.destroy();
});

test('background prefetch pauses while page is hidden and resumes when visible again', async () => {
    const manifest = makeTestManifest(3);
    const gates = new Map();
    const calls = [];
    const env = makeFakeGlobal({
        visibilityState: 'hidden',
        fetchImpl: (url) => {
            calls.push(url);
            const gate = deferred();
            gates.set(url, gate);
            return gate.promise;
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest, prefetchConcurrency: 1 });
    const pfPromise = cache.prefetch();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(calls.length, 0, 'must not start fetches while document.visibilityState is hidden');

    // Make page visible -> first item starts
    env.setVisibility('visible');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(calls.length, 1);
    assert.equal(calls[0], manifest[0].url);

    // Hide page again before item 0 completes -> item 1 must wait
    env.setVisibility('hidden');
    gates.get(manifest[0].url).resolve(makeBlobResponse('img-0'));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(calls.length, 1, 'must pause next prefetch item after page becomes hidden');

    // Become visible again -> remaining items finish
    env.setVisibility('visible');
    for (let i = 1; i < manifest.length; i += 1) {
        await new Promise((r) => setTimeout(r, 15));
        gates.get(manifest[i].url).resolve(makeBlobResponse(`img-${i}`));
    }
    const res = await pfPromise;
    assert.equal(res.ok, true);
    assert.equal(res.fetched, 3);

    cache.destroy();
});

test('CORS TypeError or opaque response falls back to original URL with console.debug, while logic errors are not swallowed', async () => {
    const manifest = makeTestManifest(3);
    const env = makeFakeGlobal({
        fetchImpl: async (url) => {
            if (url === manifest[0].url) {
                throw new TypeError('Failed to fetch (CORS blocked)');
            }
            if (url === manifest[1].url) {
                return makeBlobResponse('opaque-body', { ok: false, status: 0, type: 'opaque' });
            }
            throw new RangeError('simulated-logic-bug');
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest });

    // CORS TypeError -> fallback cleanly, keep original img src
    const imgCors = env.doc.createElement('img');
    imgCors.setAttribute('src', manifest[0].url);
    imgCors.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[0].url);
    env.doc.body.appendChild(imgCors);

    const corsRes = await cache.hydrateImage(imgCors);
    assert.equal(corsRes.ok, false);
    assert.equal(corsRes.replaced, false);
    assert.equal(imgCors.getAttribute('src'), manifest[0].url, 'CORS error must leave original URL intact');
    assert.ok(env.debugLogs.some((line) => line.includes('fetch-cors-or-network-fallback')));

    // Opaque response -> fallback cleanly, never cached
    const imgOpaque = env.doc.createElement('img');
    imgOpaque.setAttribute('src', manifest[1].url);
    imgOpaque.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[1].url);
    env.doc.body.appendChild(imgOpaque);

    const opaqueRes = await cache.hydrateImage(imgOpaque);
    assert.equal(opaqueRes.ok, false);
    assert.equal(opaqueRes.replaced, false);
    assert.equal(imgOpaque.getAttribute('src'), manifest[1].url, 'opaque response must leave original URL intact');
    assert.ok(env.debugLogs.some((line) => line.includes('fetch-opaque-response-fallback')));

    // Non-network/storage logic error must NOT be swallowed
    await assert.rejects(() => cache.resolve(manifest[2].url), /simulated-logic-bug/);

    cache.destroy();
});

test('IDB unavailable or QuotaExceededError falls back cleanly without blanking image', async () => {
    const manifest = makeTestManifest(2);

    // Case A: indexedDB missing
    let fetchCalled = 0;
    const envNoIdb = makeFakeGlobal({
        indexedDB: null,
        fetchImpl: async () => {
            fetchCalled += 1;
            return makeBlobResponse('x');
        },
    });
    const cacheNoIdb = createSurvivalBgCache(envNoIdb.globalObj, { manifest });
    const pfNoIdb = await cacheNoIdb.prefetch();
    assert.equal(pfNoIdb.skipped, 'idb-unavailable');

    const imgA = envNoIdb.doc.createElement('img');
    imgA.setAttribute('src', manifest[0].url);
    imgA.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[0].url);
    const resA = await cacheNoIdb.hydrateImage(imgA);
    assert.equal(resA.ok, false);
    assert.equal(imgA.getAttribute('src'), manifest[0].url);
    assert.equal(fetchCalled, 0, 'should not double-download when IDB is unavailable');
    assert.ok(envNoIdb.debugLogs.some((line) => line.includes('idb-unavailable-fallback')));
    cacheNoIdb.destroy();

    // Case B: indexedDB.open fails with SecurityError
    const failingIdb = {
        open() {
            const req = {};
            queueMicrotask(() => {
                req.error = Object.assign(new Error('blocked in private mode'), { name: 'SecurityError' });
                req.onerror?.();
            });
            return req;
        },
    };
    const envFailOpen = makeFakeGlobal({
        indexedDB: failingIdb,
        fetchImpl: async () => makeBlobResponse('x'),
    });
    const cacheFailOpen = createSurvivalBgCache(envFailOpen.globalObj, { manifest });
    const resFailOpen = await cacheFailOpen.resolveDetailed(manifest[0].url);
    assert.equal(resFailOpen.ok, false);
    assert.equal(resFailOpen.source, 'idb-unavailable');
    assert.ok(envFailOpen.debugLogs.some((line) => line.includes('idb-open-fallback')));
    cacheFailOpen.destroy();

    // Case C: QuotaExceededError on write
    const quotaIdb = createFakeIndexedDB();
    quotaIdb.controls.failNextWrite = { store: SURVIVAL_BG_CACHE_STORE, message: 'disk full' };
    const envQuota = makeFakeGlobal({
        indexedDB: quotaIdb,
        fetchImpl: async () => makeBlobResponse('quota-bytes'),
    });
    const cacheQuota = createSurvivalBgCache(envQuota.globalObj, { manifest });
    const imgQ = envQuota.doc.createElement('img');
    imgQ.setAttribute('src', manifest[0].url);
    imgQ.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[0].url);
    const resQ = await cacheQuota.hydrateImage(imgQ);
    assert.equal(resQ.ok, false);
    assert.equal(imgQ.getAttribute('src'), manifest[0].url, 'QuotaExceededError must fall back to original URL');
    assert.ok(envQuota.debugLogs.some((line) => line.includes('idb-write-fallback')));
    cacheQuota.destroy();
});

test('destroy revokes all created blob URLs and aborts in-flight requests', async () => {
    const manifest = makeTestManifest(3);
    const abortedSignals = [];
    const pendingGate = deferred();
    const env = makeFakeGlobal({
        fetchImpl: (url, init) => {
            if (url === manifest[0].url) {
                return Promise.resolve(makeBlobResponse('ready-0'));
            }
            init?.signal?.addEventListener('abort', () => {
                abortedSignals.push(url);
                pendingGate.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
            }, { once: true });
            return pendingGate.promise;
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest, prefetchConcurrency: 1 });
    const blob0 = await cache.resolve(manifest[0].url);
    assert.ok(blob0.startsWith('blob:'));
    assert.equal(env.createdBlobs.length, 1);

    // Kick off in-flight fetch for manifest[1]
    const inflightPromise = cache.resolve(manifest[1].url);
    await new Promise((r) => setTimeout(r, 15));

    cache.destroy();
    const inflightRes = await inflightPromise;
    assert.equal(inflightRes, '');
    assert.deepEqual(abortedSignals, [manifest[1].url], 'destroy must abort active fetch signals');
    assert.deepEqual(env.revokedBlobs, [blob0], 'destroy must revoke every created blob URL');
    assert.equal(cache.peek(manifest[0].url), '');
});

test('hydrateImage enforces same-image verification, skips flicker when original already loaded, and swaps when matching', async () => {
    const manifest = makeTestManifest(3);
    const gates = new Map();
    const env = makeFakeGlobal({
        fetchImpl: (url) => {
            const g = deferred();
            gates.set(url, g);
            return g.promise;
        },
    });
    const cache = createSurvivalBgCache(env.globalObj, { manifest });

    // 1. Matching element still loading -> replaces src with blob URL
    const imgMatch = env.doc.createElement('img');
    imgMatch.setAttribute('src', manifest[0].url);
    imgMatch.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[0].url);
    env.doc.body.appendChild(imgMatch);
    const pMatch = cache.hydrateImage(imgMatch);
    await new Promise((r) => setTimeout(r, 10));
    gates.get(manifest[0].url).resolve(makeBlobResponse('img-0'));
    const rMatch = await pMatch;
    assert.equal(rMatch.ok, true);
    assert.equal(rMatch.replaced, true);
    assert.ok(imgMatch.src.startsWith('blob:'), 'matching unfinished img should swap to blob URL');

    // 2. Element switches to a different logical image while fetch is in flight -> MUST NOT overwrite
    const imgSwitched = env.doc.createElement('img');
    imgSwitched.setAttribute('src', manifest[1].url);
    imgSwitched.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[1].url);
    env.doc.body.appendChild(imgSwitched);
    const pSwitched = cache.hydrateImage(imgSwitched);
    await new Promise((r) => setTimeout(r, 10));
    // Simulate re-render switching the element to manifest[2]
    imgSwitched.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[2].url);
    imgSwitched.setAttribute('src', manifest[2].url);
    gates.get(manifest[1].url).resolve(makeBlobResponse('img-1'));
    const rSwitched = await pSwitched;
    assert.equal(rSwitched.replaced, false);
    assert.equal(rSwitched.reason, 'src-mismatch');
    assert.equal(imgSwitched.getAttribute('src'), manifest[2].url, 'switched element must not be overwritten with stale image');

    // 3. Original URL already finished displaying (complete && naturalWidth > 0) -> do not replace src, but entry is cached
    const imgLoaded = env.doc.createElement('img');
    imgLoaded.setAttribute('src', manifest[2].url);
    imgLoaded.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[2].url);
    Object.defineProperty(imgLoaded, 'complete', { value: true });
    Object.defineProperty(imgLoaded, 'naturalWidth', { value: 1280 });
    env.doc.body.appendChild(imgLoaded);
    const pLoaded = cache.hydrateImage(imgLoaded);
    await new Promise((r) => setTimeout(r, 10));
    gates.get(manifest[2].url).resolve(makeBlobResponse('img-2'));
    const rLoaded = await pLoaded;
    assert.equal(rLoaded.ok, true);
    assert.equal(rLoaded.replaced, false);
    assert.equal(rLoaded.reason, 'already-loaded');
    assert.equal(imgLoaded.getAttribute('src'), manifest[2].url, 'already-loaded img must not flicker');
    assert.ok(cache.peek(manifest[2].url).startsWith('blob:'), 'entry must still be written to cache');

    // 4. Reused img element still holding another image's blob: src must be replaced when logical URL changes
    const imgReused = env.doc.createElement('img');
    imgReused.setAttribute('src', cache.peek(manifest[0].url));
    imgReused.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[2].url);
    env.doc.body.appendChild(imgReused);
    const rReused = await cache.hydrateImage(imgReused);
    assert.equal(rReused.ok, true);
    assert.equal(rReused.replaced, true);
    assert.equal(imgReused.src, cache.peek(manifest[2].url), 'reused img holding another blob URL must switch to target blob URL');

    // 5. survival-camp and survival-cards URLs must NOT be managed by survival-bg cache
    assert.equal(cache.isManagedUrl('https://cdn.example.test/app/dist/survival-camp/iso-terrain.webp'), false);
    assert.equal(cache.isManagedUrl('https://cdn.example.test/app/dist/survival-cards/card-strike.webp'), false);

    cache.destroy();
});

test('schedulePrefetch supports requestIdleCallback, setTimeout fallback, and cancellation on destroy', async () => {
    const manifest = makeTestManifest(2);
    let fetches = 0;
    const envIdle = makeFakeGlobal({
        withIdleCallback: true,
        fetchImpl: async () => {
            fetches += 1;
            return makeBlobResponse('idle');
        },
    });
    const cacheIdle = createSurvivalBgCache(envIdle.globalObj, { manifest });
    const s1 = cacheIdle.schedulePrefetch();
    assert.equal(s1.mode, 'idle');
    assert.equal(envIdle.idleQueue.length, 1);
    cacheIdle.destroy();
    envIdle.flushIdle();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fetches, 0, 'destroy before idle fires must cancel scheduled prefetch');

    // Fallback to setTimeout when requestIdleCallback is absent
    let fallbackFetches = 0;
    const envTimer = makeFakeGlobal({
        withIdleCallback: false,
        fetchImpl: async () => {
            fallbackFetches += 1;
            return makeBlobResponse('timer');
        },
    });
    const cacheTimer = createSurvivalBgCache(envTimer.globalObj, { manifest, idleDelayMs: 15 });
    const s2 = cacheTimer.schedulePrefetch();
    assert.equal(s2.mode, 'timeout');
    assert.equal(fallbackFetches, 0, 'timer fallback should wait for idleDelayMs');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(fallbackFetches, 2, 'timer fallback should run prefetch after delay');
    cacheTimer.destroy();
});

test('applyBackground and hydrateContainer enforce same-image verification across background layers and camp modal/card containers', async () => {
    const manifest = makeTestManifest(3);
    const gates = new Map();
    const env = makeFakeGlobal({
        fetchImpl: (url) => {
            const g = deferred();
            gates.set(url, g);
            return g.promise;
        },
    });
    const cache = createSurvivalBgCache(env.globalObj, { manifest });

    // 1. applyBackground first-frame renders original URL, then swaps to blob on same logical URL
    const bgEl = env.doc.createElement('div');
    env.doc.body.appendChild(bgEl);
    const bgPromise = cache.applyBackground(bgEl, manifest[0].url);
    assert.ok(bgEl.style.backgroundImage.includes(manifest[0].url), 'first frame must immediately paint original URL');
    await new Promise((r) => setTimeout(r, 10));
    gates.get(manifest[0].url).resolve(makeBlobResponse('bg-0'));
    const bgRes = await bgPromise;
    assert.equal(bgRes.ok, true);
    assert.equal(bgRes.replaced, true);
    assert.ok(bgEl.style.backgroundImage.includes('blob:'), 'hydrated background should switch to blob URL');

    // 2. applyBackground cancels overwrite if element switched to another background before completion
    const bgRace = env.doc.createElement('div');
    env.doc.body.appendChild(bgRace);
    const p1 = cache.applyBackground(bgRace, manifest[1].url);
    await new Promise((r) => setTimeout(r, 10));
    const p2 = cache.applyBackground(bgRace, manifest[2].url);
    await new Promise((r) => setTimeout(r, 10));
    gates.get(manifest[2].url).resolve(makeBlobResponse('bg-2'));
    const r2 = await p2;
    assert.equal(r2.replaced, true);
    const latestBg = bgRace.style.backgroundImage;
    gates.get(manifest[1].url).resolve(makeBlobResponse('bg-1'));
    const r1 = await p1;
    assert.equal(r1.replaced, false);
    assert.equal(r1.reason, 'src-mismatch');
    assert.equal(bgRace.style.backgroundImage, latestBg, 'stale background resolution must not overwrite newer scene');

    // 3. hydrateContainer hydrates outcome hero, destination card, and emotion imgs inside rendered container
    const container = env.doc.createElement('div');
    container.innerHTML = `
      <div class="igs-camp-outcome-hero">
        <img class="igs-camp-outcome-hero-img" src="${manifest[0].url}" ${SURVIVAL_BG_SRC_ATTR}="${manifest[0].url}" fetchpriority="high" decoding="async" />
      </div>
      <img class="igs-camp-dest-img" src="${manifest[1].url}" ${SURVIVAL_BG_SRC_ATTR}="${manifest[1].url}" fetchpriority="high" decoding="async" />
      <img class="igs-emotion-art-img" src="${manifest[2].url}" ${SURVIVAL_BG_SRC_ATTR}="${manifest[2].url}" fetchpriority="high" decoding="async" />
    `;
    env.doc.body.appendChild(container);
    const results = await Promise.all(cache.hydrateContainer(container));
    assert.equal(results.length, 3);
    assert.ok(results.every((r) => r.ok && r.replaced), 'all 3 rendered survival-bg images should hydrate from cache');
    for (const img of container.querySelectorAll('img')) {
        assert.ok(img.src.startsWith('blob:'));
        assert.equal(img.getAttribute('fetchpriority'), 'high');
        assert.equal(img.getAttribute('decoding'), 'async');
    }

    cache.destroy();
});

test('sync URL helpers remain unchanged and return original .webp URLs across all 4 asset categories', () => {
    const outcomeAcid = getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'acid_rain' });
    const outcomeFallback = getOutcomeIllustrationSpec({ kind: 'event', title: '常规营地事务' });
    assert.ok(outcomeAcid.url.includes('outcome-acid-rain.webp'));
    assert.ok(outcomeFallback.url.includes('outcome-camp-general.webp'));
    assert.ok(getDestinationBgSpec('dest_clinic', '废墟社区诊所').url.includes('bg-abandoned-clinic.webp'));
    assert.ok(getDestinationBgUrl('dest_market', '废弃超市').includes('bg-ruined-supermarket.webp'));
    assert.ok(getEmotionArtUrl('death-farewell').includes('emotion-death-farewell.webp'));
    assert.ok(getEmotionArtUrl('gameover-shortage').includes('emotion-gameover-shortage.webp'));
    assert.ok(getEmotionArtUrl('gameover-burnout').includes('emotion-gameover-burnout.webp'));
    assert.ok(matchSurvivalBackground({ scene: '旧国道废墟' }).url.includes('bg-ash-highway.webp'));
    assert.ok(matchSurvivalBackground({ scene: '旧砖窖避难所' }).url.includes('bg-brick-kiln-camp.webp'));

    const cache = createSurvivalBgCache(makeFakeGlobal().globalObj);
    assert.equal(cache.isManagedUrl(outcomeAcid.url), true, 'new outcome art is automatically managed by survival-bg-cache');
    assert.equal(cache.isManagedUrl(outcomeFallback.url), true, 'fallback outcome art is automatically managed by survival-bg-cache');
    assert.equal(cache.stats().manifestCount, 31);
    cache.destroy();
});

test('QuotaExceededError stops background prefetch immediately and skips subsequent prefetch until clear()', async () => {
    const manifest = makeTestManifest(4);
    const idb = createFakeIndexedDB();
    idb.controls.failNextWrite = { store: SURVIVAL_BG_CACHE_STORE, message: 'QuotaExceededError: disk full' };
    const requested = [];
    const env = makeFakeGlobal({
        indexedDB: idb,
        fetchImpl: async (url) => {
            requested.push(url);
            return makeBlobResponse(`bytes:${url}`);
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest, prefetchConcurrency: 1 });
    const pf1 = await cache.prefetch();
    assert.equal(pf1.ok, false);
    assert.equal(pf1.skipped, 'quota-exceeded');
    assert.equal(pf1.stoppedByQuota, true);
    assert.equal(pf1.fetched, 0);
    assert.equal(pf1.failed, 1);
    assert.equal(requested.length, 1, 'must stop prefetch immediately after QuotaExceededError without fetching remaining items');
    assert.ok(env.debugLogs.some((line) => line.includes('quota-exceeded')));

    // Subsequent schedulePrefetch / prefetch must remain paused while quotaExceeded is set
    const sched = cache.schedulePrefetch();
    assert.equal(sched.skipped, 'quota-exceeded');
    const pf2 = await cache.prefetch();
    assert.equal(pf2.skipped, 'quota-exceeded');
    assert.equal(requested.length, 1);

    // clear() resets quotaExceeded flag so future prefetch can proceed
    await cache.clear();
    const pf3 = await cache.prefetch();
    assert.equal(pf3.ok, true);
    assert.equal(pf3.stoppedByQuota, false);
    assert.equal(pf3.fetched, 4);

    cache.destroy();
});

test('32MB default capacity limit, LRU eviction under maxBytes, getUsage(), and clear()', async () => {
    assert.equal(SURVIVAL_BG_CACHE_MAX_BYTES, 32 * 1024 * 1024);

    const manifest = makeTestManifest(4);
    const idbDefault = createFakeIndexedDB();
    const envDefault = makeFakeGlobal({
        indexedDB: idbDefault,
        fetchImpl: async () => makeBlobResponse('a'.repeat(40)),
    });
    const defaultCache = createSurvivalBgCache(envDefault.globalObj, { manifest });
    const defaultUsage = await defaultCache.getUsage();
    assert.equal(defaultUsage.maxBytes, 32 * 1024 * 1024);
    assert.equal(defaultUsage.count, 0);
    assert.equal(defaultUsage.bytes, 0);
    defaultCache.destroy();

    // Small custom budget (100 bytes) with 45-byte payloads -> at most 2 entries fit (90 bytes <= 100)
    let tick = 1000;
    const idbSmall = createFakeIndexedDB();
    const envSmall = makeFakeGlobal({
        indexedDB: idbSmall,
        fetchImpl: async (url) => {
            if (url === manifest[3].url) {
                return makeBlobResponse('z'.repeat(120)); // exceeds maxBytes on its own
            }
            return makeBlobResponse('b'.repeat(45));
        },
    });
    const smallCache = createSurvivalBgCache(envSmall.globalObj, {
        manifest,
        maxBytes: 100,
        now: () => {
            tick += 10;
            return tick;
        },
    });

    // 未暴露 blob URL 的磁盘缓存才可驱逐；已显示的图由后续保护用例覆盖。
    await seedIdbEntry(idbSmall, cacheRow(manifest[0], 45, 1));
    await seedIdbEntry(idbSmall, cacheRow(manifest[1], 45, 2));

    const usageAfter2 = await smallCache.getUsage();
    assert.equal(usageAfter2.count, 2);
    assert.equal(usageAfter2.bytes, 90);
    assert.equal(usageAfter2.maxBytes, 100);
    assert.equal(usageAfter2.memoryBlobCount, 0);

    // Writing item 2 (45 bytes) evicts oldest item 0 so total remains 90 <= 100
    const b2 = await smallCache.resolve(manifest[2].url);
    assert.ok(b2.startsWith('blob:'));
    const usageAfter3 = await smallCache.getUsage();
    assert.equal(usageAfter3.count, 2);
    assert.equal(usageAfter3.bytes, 90);
    assert.ok(usageAfter3.bytes <= usageAfter3.maxBytes);
    const storedFiles = usageAfter3.entries.map((e) => e.file).sort();
    assert.deepEqual(storedFiles, [manifest[1].file, manifest[2].file].sort());

    // Single item larger than maxBytes (120 > 100) is rejected cleanly without wiping existing entries
    const overRes = await smallCache.resolveDetailed(manifest[3].url);
    assert.equal(overRes.ok, false);
    assert.ok(envSmall.debugLogs.some((line) => line.includes('idb-over-budget')));
    const usageAfterOver = await smallCache.getUsage();
    assert.equal(usageAfterOver.count, 2);
    assert.equal(usageAfterOver.bytes, 90);

    // clear() revokes all blob URLs and wipes IDB entries
    const clearRes = await smallCache.clear();
    assert.equal(clearRes.ok, true);
    assert.equal(clearRes.clearedIdb, true);
    assert.equal(clearRes.revokedCount, 1);
    assert.equal(envSmall.revokedBlobs.length, 1);
    assert.equal(smallCache.peek(manifest[1].url), '');

    const usageAfterClear = await smallCache.getUsage();
    assert.equal(usageAfterClear.count, 0);
    assert.equal(usageAfterClear.bytes, 0);
    assert.equal(usageAfterClear.memoryBlobCount, 0);

    smallCache.destroy();
});

test('window pagehide/unload aborts in-flight fetches and revokes all blob URLs', async () => {
    const manifest = makeTestManifest(2);
    const aborted = [];
    const pendingGate = deferred();
    const env = makeFakeGlobal({
        fetchImpl: (url, init) => {
            if (url === manifest[0].url) return Promise.resolve(makeBlobResponse('ok-0'));
            init?.signal?.addEventListener('abort', () => {
                aborted.push(url);
                pendingGate.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
            }, { once: true });
            return pendingGate.promise;
        },
    });

    const cache = createSurvivalBgCache(env.globalObj, { manifest });
    const blob0 = await cache.resolve(manifest[0].url);
    assert.ok(blob0.startsWith('blob:'));

    const inflight = cache.resolve(manifest[1].url);
    await new Promise((r) => setTimeout(r, 15));

    // Persisted pagehide (BFCache) should NOT destroy cache
    const persistedEvent = new env.dom.window.Event('pagehide');
    Object.defineProperty(persistedEvent, 'persisted', { value: true });
    env.globalObj.dispatchEvent(persistedEvent);
    assert.equal(cache.destroyed, false);
    assert.equal(aborted.length, 0);

    // Real unload destroys cache, aborts in-flight fetch, and revokes blob URLs
    env.globalObj.dispatchEvent(new env.dom.window.Event('unload'));
    const inflightRes = await inflight;
    assert.equal(inflightRes, '');
    assert.equal(cache.destroyed, true);
    assert.deepEqual(aborted, [manifest[1].url]);
    assert.deepEqual(env.revokedBlobs, [blob0]);
});


test('isRecoverableStorageError narrows fallback to storage errors only and rethrows generic DOMException or logic errors', async () => {
    const manifest = makeTestManifest(2);

    const makeOpenErrorIdb = (err) => ({
        open() {
            const req = {};
            queueMicrotask(() => {
                req.error = err;
                req.onerror?.();
            });
            return req;
        },
    });

    // 1. 泛化 DOMException（非具体存储错误名）不得被吞掉
    {
        const env = makeFakeGlobal({
            indexedDB: makeOpenErrorIdb(Object.assign(new Error('unrelated dom failure'), { name: 'DOMException' })),
            fetchImpl: async () => makeBlobResponse('x'),
        });
        const cache = createSurvivalBgCache(env.globalObj, { manifest });
        await assert.rejects(() => cache.resolveDetailed(manifest[0].url), /unrelated dom failure/);
        cache.destroy();
    }

    // 2. 消息含 idb / indexeddb / quota 的逻辑错误不得被当成存储错误吞掉
    for (const logicErr of [
        new TypeError('bad idb payload shape'),
        new Error('indexeddb helper assertion failed'),
        new Error('invalid quota parameter'),
    ]) {
        const env = makeFakeGlobal({
            indexedDB: makeOpenErrorIdb(logicErr),
            fetchImpl: async () => makeBlobResponse('x'),
        });
        const cache = createSurvivalBgCache(env.globalObj, { manifest });
        await assert.rejects(() => cache.resolveDetailed(manifest[0].url), new RegExp(logicErr.message));
        cache.destroy();
    }

    // 3. idb-connection 无 req.error 时抛出的明确 code（idb-open-failed）仍可正常回退
    {
        const env = makeFakeGlobal({
            indexedDB: makeOpenErrorIdb(null),
            fetchImpl: async () => makeBlobResponse('x'),
        });
        const cache = createSurvivalBgCache(env.globalObj, { manifest });
        const res = await cache.resolveDetailed(manifest[0].url);
        assert.equal(res.ok, false);
        assert.equal(res.source, 'idb-unavailable');
        assert.ok(env.debugLogs.some((line) => line.includes('idb-open-fallback')));
        cache.destroy();
    }
});

test('hydrateImage writes to IDB without swapping already-loaded original img, but still swaps reused img holding another blob', async () => {
    const manifest = makeTestManifest(2);
    const env = makeFakeGlobal({
        fetchImpl: async (url) => makeBlobResponse(`bytes:${url}`),
    });
    const cache = createSurvivalBgCache(env.globalObj, { manifest });

    // 原图已加载完成 -> 跳过替换 src，但确保写入 IDB 缓存
    const imgOriginalLoaded = env.doc.createElement('img');
    imgOriginalLoaded.setAttribute('src', manifest[0].url);
    imgOriginalLoaded.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[0].url);
    Object.defineProperty(imgOriginalLoaded, 'complete', { value: true });
    Object.defineProperty(imgOriginalLoaded, 'naturalWidth', { value: 1280 });
    env.doc.body.appendChild(imgOriginalLoaded);

    const resLoaded = await cache.hydrateImage(imgOriginalLoaded);
    assert.equal(resLoaded.ok, true);
    assert.equal(resLoaded.replaced, false);
    assert.equal(resLoaded.reason, 'already-loaded');
    assert.equal(imgOriginalLoaded.getAttribute('src'), manifest[0].url);
    const usage = await cache.getUsage();
    assert.equal(usage.count, 1, 'already-loaded original image must still be persisted into IDB');

    // 复用 img 元素持有上一张图的已加载 blob URL -> 必须切换为目标图的 blob URL
    const imgReusedLoaded = env.doc.createElement('img');
    imgReusedLoaded.setAttribute('src', cache.peek(manifest[0].url));
    imgReusedLoaded.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[1].url);
    Object.defineProperty(imgReusedLoaded, 'complete', { value: true });
    Object.defineProperty(imgReusedLoaded, 'naturalWidth', { value: 1280 });
    env.doc.body.appendChild(imgReusedLoaded);

    const resReused = await cache.hydrateImage(imgReusedLoaded);
    assert.equal(resReused.ok, true);
    assert.equal(resReused.replaced, true);
    assert.equal(resReused.reason, 'hydrated');
    assert.equal(imgReusedLoaded.src, cache.peek(manifest[1].url));

    cache.destroy();
});


test('quota name/code variants evict the LRU entry in a separate committed transaction and retry once', async (t) => {
    for (const marker of [
        { name: 'QuotaExceededError' },
        { name: 'NS_ERROR_DOM_QUOTA_REACHED' },
        { name: 'DOMException', code: 22 },
        { name: 'DOMException', code: 1014 },
    ]) {
        await t.test(JSON.stringify(marker), async () => {
            const manifest = makeTestManifest(4);
            const idb = createFakeIndexedDB();
            const rows = [cacheRow(manifest[0], 100, 30), cacheRow(manifest[1], 100, 10), cacheRow(manifest[2], 100, 20)];
            for (const row of rows) await seedIdbEntry(idb, row);
            const trace = injectPutFailures(idb, [Object.assign(new Error('disk full'), marker)]);
            const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => makeBlobResponse('x'.repeat(40)) });
            const cache = createSurvivalBgCache(env.globalObj, { manifest });
            t.after(() => cache.destroy());
            const result = await cache.resolveDetailed(manifest[3].url);
            assert.equal(result.ok, true);
            assert.equal(result.source, 'network');
            assert.equal(trace.puts.length, 2, 'one failed put and exactly one retry');
            assert.deepEqual(trace.deletes.map((item) => item.key), [rows[1].key], 'lastUsedAt, not row order, determines LRU');
            assert.notEqual(trace.deletes[0].id, trace.puts[0].id);
            assert.notEqual(trace.deletes[0].id, trace.puts[1].id);
            assert.ok(!trace.puts[1].committedKeys.includes(rows[1].key), 'deletion must commit before retry');
            assert.equal(cache.stats().quotaExceeded, false);
            assert.equal(cache.stats().quotaEvictedCount, 1);
            assert.equal((await cache.getUsage()).quotaEvictedCount, 1);
        });
    }
});

test('quota retry failure stops prefetch, cancels scheduled work, and on-demand fallback never evicts or downloads again', async (t) => {
    const manifest = makeTestManifest(4);
    const idb = createFakeIndexedDB();
    await seedIdbEntry(idb, cacheRow(manifest[0], 100, 1));
    await seedIdbEntry(idb, cacheRow(manifest[1], 100, 2));
    const quota = () => Object.assign(new Error('disk full'), { name: 'QuotaExceededError' });
    const trace = injectPutFailures(idb, [quota(), quota()]);
    let downloads = 0;
    const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => { downloads += 1; return makeBlobResponse('x'.repeat(40)); } });
    const cache = createSurvivalBgCache(env.globalObj, { manifest, prefetchConcurrency: 1 });
    t.after(() => cache.destroy());
    cache.schedulePrefetch();
    const result = await cache.prefetch();
    assert.equal(result.stoppedByQuota, true);
    assert.equal(result.failed, 1);
    assert.equal(downloads, 1);
    assert.equal(trace.puts.length, 2);
    assert.equal(trace.deletes.length, 1);
    assert.equal(cache.stats().quotaExceeded, true);
    assert.equal(env.idleQueue[0].cancelled, true);
    for (let i = 0; i < 2; i += 1) {
        const img = env.doc.createElement('img');
        img.src = manifest[3].url;
        img.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[3].url);
        const hydrated = await cache.hydrateImage(img);
        assert.equal(hydrated.ok, false);
        assert.equal(img.getAttribute('src'), manifest[3].url);
    }
    assert.equal((await cache.prefetch()).skipped, 'quota-exceeded');
    assert.equal(cache.schedulePrefetch().skipped, 'quota-exceeded');
    assert.equal(downloads, 1);
    assert.equal(trace.puts.length, 2);
    assert.equal(trace.deletes.length, 1);
    // Quota only disables writes/misses; existing disk hits remain usable.
    assert.equal((await cache.resolveDetailed(manifest[1].url)).source, 'idb');
    await cache.clear();
    assert.equal(cache.stats().quotaExceeded, false);
    assert.equal(cache.stats().quotaEvictedCount, 0);
});

test('empty cache quota failure performs one put, no deletion and no retry loop', async (t) => {
    const manifest = makeTestManifest(2);
    const idb = createFakeIndexedDB();
    const trace = injectPutFailures(idb, [Object.assign(new Error('full'), { name: 'QuotaExceededError' })]);
    const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => makeBlobResponse('x') });
    const cache = createSurvivalBgCache(env.globalObj, { manifest });
    t.after(() => cache.destroy());
    assert.equal(await cache.resolve(manifest[0].url), '');
    assert.equal(await cache.resolve(manifest[1].url), '');
    assert.equal(trace.puts.length, 1);
    assert.equal(trace.deletes.length, 0);
    assert.equal(cache.stats().quotaExceeded, true);
    assert.equal(cache.stats().quotaEvictedCount, 0);
});

test('quota eviction protects displayed blobs, pending hydration and the incoming entry', async (t) => {
    const manifest = makeTestManifest(4);
    const idb = createFakeIndexedDB();
    const displayed = cacheRow(manifest[0], 100, 1);
    const hydrating = cacheRow(manifest[1], 100, 2);
    const unused = cacheRow(manifest[2], 100, 3);
    await seedIdbEntry(idb, displayed);
    await seedIdbEntry(idb, unused);
    // 已有同键但无有效 blob 的记录也不能成为配额驱逐对象。
    const incoming = { ...cacheRow(manifest[3], 100, 0), blob: null };
    await seedIdbEntry(idb, incoming);
    const started = deferred();
    const gate = deferred();
    const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async (url) => {
        if (url === manifest[1].url) { started.resolve(); return gate.promise; }
        return makeBlobResponse('x'.repeat(40));
    } });
    // 不让读取更新的内存时间掩盖保护逻辑：显示中/待 hydrate 的条目仍是最老两个。
    const cache = createSurvivalBgCache(env.globalObj, { manifest, now: () => 0 });
    t.after(() => cache.destroy());
    const img = env.doc.createElement('img');
    img.src = manifest[0].url;
    img.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[0].url);
    await cache.hydrateImage(img);
    const displayedUrl = img.src;
    const pendingImg = env.doc.createElement('img');
    pendingImg.src = manifest[1].url;
    pendingImg.setAttribute(SURVIVAL_BG_SRC_ATTR, manifest[1].url);
    const pending = cache.hydrateImage(pendingImg);
    await started.promise;
    // Simulate another connection committing the pending key while hydration is waiting on fetch.
    await seedIdbEntry(idb, hydrating);
    idb.controls.failNextWrite = { store: SURVIVAL_BG_CACHE_STORE, message: 'full' };
    const result = await cache.resolveDetailed(manifest[3].url);
    assert.equal(result.ok, true);
    const keys = await readIdbKeys(idb);
    assert.ok(keys.includes(displayed.key));
    assert.ok(keys.includes(hydrating.key));
    assert.ok(!keys.includes(unused.key));
    assert.ok(keys.includes(buildSurvivalBgCacheKey(manifest[3].file, manifest[3].hash)));
    assert.equal(img.src, displayedUrl);
    assert.deepEqual(env.revokedBlobs, []);
    assert.equal(cache.stats().quotaEvictedCount, 1);
    gate.resolve(makeBlobResponse('x'.repeat(40)));
    assert.equal((await pending).ok, true);
});

test('quota eviction respects the eight-entry cap and 25 percent headroom without partial destructive eviction', async (t) => {
    for (const incomingBytes of [64, 65]) {
        await t.test(`incoming=${incomingBytes}`, async () => {
            const manifest = Array.from({ length: 11 }, (_, i) => ({
                file: `bg-${i}.webp`, hash: `hash${i}`, bytes: 10,
                url: `https://cdn.example.test/survival-bg/bg-${i}.webp`,
            }));
            const idb = createFakeIndexedDB();
            for (let i = 0; i < 10; i += 1) await seedIdbEntry(idb, cacheRow(manifest[i], 10, i + 1));
            const trace = injectPutFailures(idb, [Object.assign(new Error('full'), { name: 'QuotaExceededError' })]);
            const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => makeBlobResponse('x'.repeat(incomingBytes)) });
            const cache = createSurvivalBgCache(env.globalObj, { manifest });
            t.after(() => cache.destroy());
            const result = await cache.resolveDetailed(manifest[10].url);
            assert.equal(result.ok, incomingBytes === 64);
            assert.equal(trace.deletes.length, incomingBytes === 64 ? 8 : 0);
            assert.equal(trace.puts.length, incomingBytes === 64 ? 2 : 1);
            assert.equal(cache.stats().quotaExceeded, incomingBytes !== 64);
        });
    }
});

test('non-quota storage and logic failures never trigger quota eviction or retry', async (t) => {
    for (const error of [Object.assign(new Error('read only'), { name: 'ReadOnlyError' }), new RangeError('logic bug')]) {
        await t.test(error.name, async () => {
            const manifest = makeTestManifest(2);
            const idb = createFakeIndexedDB();
            const row = cacheRow(manifest[0]);
            await seedIdbEntry(idb, row);
            const trace = injectPutFailures(idb, [error]);
            const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => makeBlobResponse('x') });
            const cache = createSurvivalBgCache(env.globalObj, { manifest });
            t.after(() => cache.destroy());
            if (error.name === 'RangeError') await assert.rejects(() => cache.resolve(manifest[1].url), /logic bug/);
            else assert.equal(await cache.resolve(manifest[1].url), '');
            assert.equal(trace.puts.length, 1);
            assert.deepEqual(trace.deletes, []);
            assert.deepEqual(await readIdbKeys(idb), [row.key]);
            assert.equal(cache.stats().quotaExceeded, false);
        });
    }
});

test('internal budget eviction also preserves all exposed blob entries', async (t) => {
    const manifest = makeTestManifest(3);
    const env = makeFakeGlobal({ fetchImpl: async () => makeBlobResponse('x'.repeat(45)) });
    const cache = createSurvivalBgCache(env.globalObj, { manifest, maxBytes: 100 });
    t.after(() => cache.destroy());
    assert.ok((await cache.resolve(manifest[0].url)).startsWith('blob:'));
    assert.ok((await cache.resolve(manifest[1].url)).startsWith('blob:'));
    assert.equal(await cache.resolve(manifest[2].url), '');
    const usage = await cache.getUsage();
    assert.equal(usage.count, 2);
    assert.equal(usage.bytes, 90);
    assert.equal(cache.stats().quotaExceeded, false);
});


test('quota recovery sees budget victims restored by the failed write transaction rollback', async (t) => {
    const manifest = makeTestManifest(3);
    const idb = createFakeIndexedDB();
    const rows = [cacheRow(manifest[0], 45, 1), cacheRow(manifest[1], 45, 2)];
    for (const row of rows) await seedIdbEntry(idb, row);
    const trace = injectPutFailures(idb, [Object.assign(new Error('full'), { name: 'QuotaExceededError' })]);
    const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => makeBlobResponse('x'.repeat(40)) });
    const cache = createSurvivalBgCache(env.globalObj, { manifest, maxBytes: 100 });
    t.after(() => cache.destroy());
    assert.ok((await cache.resolve(manifest[2].url)).startsWith('blob:'));
    assert.equal(trace.puts.length, 2);
    assert.deepEqual(trace.deletes.map((item) => item.key), [rows[0].key, rows[0].key, rows[1].key]);
    assert.equal(trace.deletes[0].id, trace.puts[0].id, 'first budget deletion rolls back with failed put');
    assert.equal(cache.stats().quotaEvictedCount, 2, 'only committed quota deletions are counted');
    assert.equal((await cache.getUsage()).bytes, 40);
});


test('quota eviction transaction failure rolls back deletion and falls back without a retry', async (t) => {
    const manifest = makeTestManifest(2);
    const idb = createFakeIndexedDB();
    const row = cacheRow(manifest[0]);
    await seedIdbEntry(idb, row);
    const trace = injectPutFailures(idb, [Object.assign(new Error('full'), { name: 'QuotaExceededError' })], {
        beforeDelete() { idb.controls.failNextWrite = { store: SURVIVAL_BG_CACHE_STORE, message: 'delete blocked' }; },
    });
    const env = makeFakeGlobal({ indexedDB: idb, fetchImpl: async () => makeBlobResponse('x'.repeat(40)) });
    const cache = createSurvivalBgCache(env.globalObj, { manifest });
    t.after(() => cache.destroy());
    assert.equal(await cache.resolve(manifest[1].url), '');
    assert.equal(cache.stats().quotaExceeded, true);
    assert.equal(cache.stats().quotaEvictedCount, 0);
    assert.deepEqual(await readIdbKeys(idb), [row.key]);
    assert.equal(trace.puts.length, 1);
    assert.equal(trace.deletes.length, 1);
});
