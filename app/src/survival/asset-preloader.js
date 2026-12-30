// 开局核心资产优先预载器（基础地图、捏人角色立绘核心部件、核心开局背景）：
// - 接入大陆多镜像自动重试切换（cdn-mirrors.js），并将下载好的 Blob 写入共享内存缓存；
// - 立绘合成器（sprite/composer.js）直接命中内存 Blob，进入捏人页与切换外观实现零等待秒出图；
// - Tier 1 必载包（基础地图 + 捏人 4 出身主力素体/服装/发型 + 开局主景）完成后即解锁「开始求生」，
//   Tier 2 其余部件在后台低并发静默续传。

import { buildJsDelivrMirrorUrls, getPreferredMirrorHost, rememberWorkingMirrorHost } from './cdn-mirrors.js';
import { SURVIVAL_BG_ASSETS } from './survival-bg-catalog.js';

const MAX_BLOB_CACHE_ENTRIES = 128;
const preloadedBlobs = new Map();
const inflightFetches = new Map();

// 捏人页首屏与四出身男/女预设覆盖的核心部件 ID（保证进捏人切换性别/出身即时出图）
const CORE_SPRITE_PART_IDS = Object.freeze({
    base: new Set(['masc_young', 'fem_young', 'masc_broad', 'fem_petite_flat', 'fem_older', 'youth_slim', 'masc_older']),
    outfit: new Set(['engineer', 'medic', 'scout', 'parka', 'tactical_vest', 'fitted_jacket', 'knit_sweater',
        'masc_medic_coat', 'masc_scout_poncho', 'fp_hoodie', 'fo_medic', 'my_hoodie', 'mb_heavy_exo', 'mo_parka']),
    hair: new Set(['short', 'messy', 'ponytail', 'bob', 'long_wavy', 'masc_messy_fringe',
        'fp_twin_braid', 'fo_bun', 'my_messy', 'mb_spiky', 'mo_older_short']),
    hair_back: new Set(['long_wavy_back', 'fp_twin_braid_back']),
});

function normalizeBlobKey(url) {
    const clean = String(url || '').trim();
    if (!clean) return '';
    try {
        const parsed = new URL(clean);
        // 同一文件在不同镜像域名下共享同一个缓存键，避免切换镜像后重复拉取
        return `${parsed.pathname}${parsed.search}`;
    } catch {
        return clean;
    }
}

export function getPreloadedAssetBlob(url) {
    const key = normalizeBlobKey(url);
    if (!key) return null;
    const hit = preloadedBlobs.get(key) || null;
    if (hit) {
        // LRU 刷新
        preloadedBlobs.delete(key);
        preloadedBlobs.set(key, hit);
    }
    return hit;
}

export function rememberPreloadedAssetBlob(url, blob) {
    const key = normalizeBlobKey(url);
    if (!key || !blob) return;
    if (preloadedBlobs.has(key)) preloadedBlobs.delete(key);
    preloadedBlobs.set(key, blob);
    while (preloadedBlobs.size > MAX_BLOB_CACHE_ENTRIES) {
        const oldestKey = preloadedBlobs.keys().next().value;
        if (oldestKey === undefined) break;
        preloadedBlobs.delete(oldestKey);
    }
}

export function clearPreloadedAssetBlobs() {
    preloadedBlobs.clear();
    inflightFetches.clear();
}

export async function fetchAssetBlobWithMirrors(url, {
    globalObj = globalThis,
    fetchImpl = null,
    timeoutMs = 8000,
} = {}) {
    const clean = String(url || '').trim();
    if (!clean) return null;
    const cached = getPreloadedAssetBlob(clean);
    if (cached) return cached;

    const key = normalizeBlobKey(clean);
    if (inflightFetches.has(key)) {
        return inflightFetches.get(key);
    }

    const fetchFn = fetchImpl || (typeof globalObj?.fetch === 'function' ? globalObj.fetch.bind(globalObj) : null);
    if (!fetchFn) return null;

    const task = (async () => {
        const candidates = buildJsDelivrMirrorUrls(clean, { preferredHost: getPreferredMirrorHost(globalObj) });
        const safeTimeout = Math.max(1500, Number(timeoutMs) || 8000);
        for (const candidateUrl of candidates) {
            const controller = typeof globalObj?.AbortController === 'function' ? new globalObj.AbortController() : null;
            let timer = null;
            if (controller) {
                timer = setTimeout(() => controller.abort(), safeTimeout);
            }
            try {
                const resp = await fetchFn(candidateUrl, {
                    mode: 'cors',
                    credentials: 'omit',
                    ...(controller ? { signal: controller.signal } : {}),
                });
                if (!resp || !resp.ok || resp.type === 'opaque') continue;
                const blob = typeof resp.blob === 'function' ? await resp.blob() : null;
                if (!blob || (Number.isFinite(Number(blob.size)) && Number(blob.size) <= 0)) continue;
                rememberWorkingMirrorHost(candidateUrl, globalObj);
                rememberPreloadedAssetBlob(clean, blob);
                return blob;
            } catch {
                // 自动切换下一大陆镜像
            } finally {
                if (timer) clearTimeout(timer);
            }
        }
        return null;
    })();

    inflightFetches.set(key, task);
    try {
        return await task;
    } finally {
        inflightFetches.delete(key);
    }
}

export function collectSurvivalPreloadManifest({
    spriteProvider = null,
    extraMapItems = [],
} = {}) {
    const seen = new Set();
    const tier1 = [];
    const tier2 = [];
    const pushItem = (list, item) => {
        const key = normalizeBlobKey(item?.url);
        if (!key || seen.has(key)) return;
        seen.add(key);
        list.push(item);
    };

    // 1. 开局主场景与轮播核心背景（优先前 3 张，其余进 Tier 2）
    const coreBgList = [
        { label: '寒夜避难所', category: 'scene', url: SURVIVAL_BG_ASSETS.cold_night_shelter },
        { label: '旧砖窑避难所', category: 'scene', url: SURVIVAL_BG_ASSETS.brick_kiln_camp },
        { label: '旧国道废墟', category: 'scene', url: SURVIVAL_BG_ASSETS.ash_highway },
    ];
    const extraBgList = [
        { label: '红砖五金厂', category: 'scene', url: SURVIVAL_BG_ASSETS.rusted_outpost },
        { label: '枯林水井谷', category: 'scene', url: SURVIVAL_BG_ASSETS.forest_ruins },
        { label: '废墟社区诊所', category: 'scene', url: SURVIVAL_BG_ASSETS.abandoned_clinic },
        { label: '铁锈帮封锁线', category: 'scene', url: SURVIVAL_BG_ASSETS.raider_ambush },
        { label: '废弃超市', category: 'scene', url: SURVIVAL_BG_ASSETS.ruined_supermarket },
    ];
    for (const item of coreBgList) pushItem(tier1, item);

    // 2. 基础地图与影棚底材
    for (const item of Array.isArray(extraMapItems) ? extraMapItems : []) {
        pushItem(tier1, item);
    }

    // 3. 捏人页角色立绘核心部件（Tier 1）与其余扩展部件（Tier 2）
    const defaultKitId = spriteProvider?.getDefaultKitId?.() || 'wasteland-v3';
    const kit = spriteProvider?.getKit?.(defaultKitId) || null;
    if (kit && Array.isArray(kit.layers)) {
        for (const layer of kit.layers) {
            const coreIds = CORE_SPRITE_PART_IDS[layer.id] || null;
            for (const part of layer.parts || []) {
                if (!part?.src) continue;
                const entry = {
                    label: `角色素材·${part.id}`,
                    category: 'sprite',
                    layerId: layer.id,
                    url: part.src,
                };
                if (coreIds && coreIds.has(part.id)) {
                    pushItem(tier1, entry);
                } else {
                    pushItem(tier2, entry);
                }
            }
        }
    }

    for (const item of extraBgList) pushItem(tier2, item);
    return { tier1, tier2 };
}

async function runConcurrentPreload(items, {
    globalObj = globalThis,
    fetchImpl = null,
    survivalBgCache = null,
    concurrency = 6,
    timeoutMs = 8000,
    onItemDone = null,
    isCancelled = null,
} = {}) {
    const list = Array.isArray(items) ? items : [];
    const total = list.length;
    if (!total) return { total: 0, loaded: 0, failed: 0 };

    let cursor = 0;
    let done = 0;
    let loaded = 0;
    let failed = 0;

    async function worker() {
        while (cursor < total) {
            if (isCancelled?.()) return;
            const idx = cursor;
            cursor += 1;
            const item = list[idx];
            let ok = false;
            try {
                if (item.category === 'scene' && survivalBgCache && typeof survivalBgCache.resolveDetailed === 'function') {
                    const res = await survivalBgCache.resolveDetailed(item.url, { priority: 'high' });
                    ok = Boolean(res?.ok || res?.url);
                }
                if (!ok) {
                    const blob = await fetchAssetBlobWithMirrors(item.url, { globalObj, fetchImpl, timeoutMs });
                    ok = Boolean(blob);
                }
            } catch {
                ok = false;
            }
            if (isCancelled?.()) return;
            done += 1;
            if (ok) loaded += 1;
            else failed += 1;
            onItemDone?.({ item, ok, done, total, loaded, failed, pct: Math.round((done / total) * 100) });
        }
    }

    const workerCount = Math.max(1, Math.min(concurrency, total));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return { total, loaded, failed };
}

function phaseLabelForCategory(category) {
    if (category === 'sprite') return '正在预载角色立绘部件';
    if (category === 'map') return '正在预载基础营地地图';
    if (category === 'scene') return '正在预载废土场景画卷';
    return '正在预载核心界面材质';
}

export async function preloadSurvivalCoreAssets({
    globalObj = globalThis,
    fetchImpl = null,
    spriteProvider = null,
    survivalBgCache = null,
    extraMapItems = [],
    concurrency = 6,
    timeoutMs = 8000,
    maxDurationMs,
    onProgress = null,
    isCancelled = null,
    startBackgroundTier2 = true,
} = {}) {
    const { tier1, tier2 } = collectSurvivalPreloadManifest({ spriteProvider, extraMapItems });
    const total = tier1.length;
    if (!total) {
        onProgress?.({ state: 'ready', label: '核心素材已就绪', done: 0, total: 0, loaded: 0, failed: 0, pct: 100 });
        return { ok: true, state: 'ready', total: 0, loaded: 0, failed: 0 };
    }

    onProgress?.({
        state: 'loading',
        label: '正在拉取基础地图与角色素材',
        done: 0,
        total,
        loaded: 0,
        failed: 0,
        pct: 0,
    });

    // 限时只解除前台等待；原队列继续复用在途下载和缓存，不重复派发。
    let deadline;
    let foreground = true;
    let loadedCount = 0;
    const downloads = runConcurrentPreload(tier1, {
        globalObj,
        fetchImpl,
        survivalBgCache,
        concurrency,
        timeoutMs,
        isCancelled,
        onItemDone: ({ item, done, loaded, failed, pct }) => {
            if (!foreground) return;
            loadedCount = loaded;
            onProgress?.({
                state: 'loading',
                label: phaseLabelForCategory(item?.category),
                currentLabel: item?.label || '',
                done,
                total,
                loaded,
                failed,
                pct,
            });
        },
    });

    let res;
    try {
        res = maxDurationMs > 0 && Number.isFinite(maxDurationMs)
            ? await Promise.race([downloads, new Promise(resolve => {
                deadline = setTimeout(() => resolve({ total, loaded: loadedCount, failed: total - loadedCount }), maxDurationMs);
            })])
            : await downloads;
    } finally {
        foreground = false;
        clearTimeout(deadline);
    }
    if (isCancelled?.()) {
        return { ok: false, state: 'cancelled', ...res };
    }

    const finalState = res.failed === 0 ? 'ready' : 'partial';
    onProgress?.({
        state: finalState,
        label: finalState === 'ready'
            ? '基础地图与角色素材已就绪'
            : `核心素材已就绪（${res.failed} 项将于后台补载）`,
        done: total,
        total,
        loaded: res.loaded,
        failed: res.failed,
        pct: 100,
    });

    // Tier 1 完成后静默后台续传其余立绘部件与场景图，零阻塞
    if (startBackgroundTier2 && tier2.length > 0 && !isCancelled?.()) {
        void downloads.then(() => runConcurrentPreload(tier2, {
            globalObj,
            fetchImpl,
            survivalBgCache,
            concurrency: 2,
            timeoutMs: 10000,
            isCancelled,
        }));
    }

    return { ok: true, state: finalState, ...res };
}
