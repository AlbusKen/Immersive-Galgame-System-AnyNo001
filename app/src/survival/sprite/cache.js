// 拼装立绘合成缓存（计划第 14 节）：
// IndexedDB 库名 surv-sprite-cache；缓存键严格包含 kitVersion，套件升级版本后旧缓存自动失效。

export const SPRITE_CACHE_DB_NAME = 'surv-sprite-cache';
const STORE_NAME = 'sprites';
// 无配方时仅标识裁切几何版本；实际配方使用合成版本，隔离旧的变形与跨骨架成图。
const GEOMETRY_CACHE_REV = 4;
const COMPOSER_CACHE_REV = 6;

function stableJson(obj) {
    if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
    if (Array.isArray(obj)) return `[${obj.map(stableJson).join(',')}]`;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',')}}`;
}

export function buildSpriteCacheKey({ kitId, kitVersion, recipe, mood = '平和', wounds = [] } = {}) {
    const ver = String(kitVersion || recipe?.kitVersion || '0');
    const normalizedWounds = (Array.isArray(wounds) ? wounds : [])
        .map((w) => (typeof w === 'string' ? w : (w?.severity || w?.label || '')))
        .filter(Boolean)
        .sort();
    const bodyKey = recipe?.body
        ? `${String(recipe.body.height || 'average')}:${String(recipe.body.build || 'average')}:${String(recipe.body.bust || '')}`
        : '';
    return [
        String(kitId || recipe?.kitId || 'unknown'),
        `v=${ver}`,
        `cv=${recipe ? COMPOSER_CACHE_REV : GEOMETRY_CACHE_REV}`,
        `g=${recipe?.gender || ''}`,
        `m=${String(mood || '平和')}`,
        `p=${stableJson(recipe?.picks || {})}`,
        `c=${stableJson(recipe?.palette || {})}`,
        ...(bodyKey ? [`b=${bodyKey}`] : []),
        `w=${normalizedWounds.join(',')}`,
    ].join('|');
}

function createMemoryBackend() {
    const map = new Map();
    return {
        kind: 'memory',
        async get(key) { return map.get(key) || null; },
        async put(key, entry) { map.set(key, entry); },
        async del(key) { map.delete(key); },
        async listKeys() { return [...map.keys()]; },
        async clear() { map.clear(); },
    };
}

function createIdbBackend(idbFactory) {
    let dbPromise = null;
    const openDb = () => {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const req = idbFactory.open(SPRITE_CACHE_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'key' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('idb-open-failed'));
        });
        return dbPromise;
    };

    const runTx = async (mode, fn) => {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, mode);
            const store = tx.objectStore(STORE_NAME);
            const req = fn(store);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('idb-tx-failed'));
        });
    };

    return {
        kind: 'indexeddb',
        async get(key) {
            return (await runTx('readonly', (s) => s.get(key))) || null;
        },
        async put(key, entry) {
            await runTx('readwrite', (s) => s.put({ ...entry, key }));
        },
        async del(key) {
            await runTx('readwrite', (s) => s.delete(key));
        },
        async listKeys() {
            return (await runTx('readonly', (s) => s.getAllKeys())) || [];
        },
        async clear() {
            await runTx('readwrite', (s) => s.clear());
        },
    };
}

export function createSpriteCache({ indexedDB = null, maxEntries = 120 } = {}) {
    const backend = indexedDB && typeof indexedDB.open === 'function'
        ? createIdbBackend(indexedDB)
        : createMemoryBackend();
    const memoryHot = new Map();

    async function get(key) {
        if (memoryHot.has(key)) return memoryHot.get(key);
        try {
            const found = await backend.get(key);
            if (found) memoryHot.set(key, found);
            return found;
        } catch {
            return null;
        }
    }

    async function set(key, value) {
        const entry = {
            key,
            url: String(value?.url || ''),
            kitId: String(value?.kitId || ''),
            kitVersion: String(value?.kitVersion || ''),
            source: String(value?.source || 'composed'),
            updatedAt: Date.now(),
        };
        memoryHot.set(key, entry);
        if (memoryHot.size > maxEntries) {
            const oldestKey = memoryHot.keys().next().value;
            if (oldestKey) memoryHot.delete(oldestKey);
        }
        try {
            await backend.put(key, entry);
        } catch { /* ignore storage quota error */ }
        return entry;
    }

    async function pruneKitVersions(kitId, activeVersion) {
        const prefix = `${kitId}|`;
        const keepSeg = `${kitId}|v=${String(activeVersion)}|`;
        let removed = 0;
        for (const k of [...memoryHot.keys()]) {
            if (k.startsWith(prefix) && !k.startsWith(keepSeg)) {
                memoryHot.delete(k);
                removed += 1;
            }
        }
        try {
            const keys = await backend.listKeys();
            for (const k of keys) {
                if (typeof k === 'string' && k.startsWith(prefix) && !k.startsWith(keepSeg)) {
                    await backend.del(k);
                    removed += 1;
                }
            }
        } catch { /* ignore */ }
        return { ok: true, removed };
    }

    async function clear() {
        memoryHot.clear();
        try { await backend.clear(); } catch { /* ignore */ }
        return { ok: true };
    }

    return {
        backendKind: backend.kind,
        buildKey: buildSpriteCacheKey,
        get,
        set,
        pruneKitVersions,
        clear,
    };
}
