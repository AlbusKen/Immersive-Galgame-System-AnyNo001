// 外部多画风立绘套件加载器与注册表（支持 NAI / ChatGPT 自制素材包热插拔）：
// 支持 3 种接入路径：
// 1. 标准目录清单 URL：loadFromUrl('http://.../kits/my-nai-pack/sprite-kit.json') —— 自动将相对路径 ./bases/xxx.webp 解析为绝对 URL；
// 2. 内联 JSON / Base64 导入：registerKitJson(rawJson, { baseUrl, setActive, persist })；
// 3. 本地持久化与热切换：localStorage 记住自定义套件源与当前生效画风套件，刷新酒馆自动恢复，且支持一键切回内置套件。

import { validateSpriteKit } from './kit-schema.js';

export const CUSTOM_KITS_STORAGE_KEY = 'igs:survival:custom-sprite-kits:v1';
export const ACTIVE_KIT_STORAGE_KEY = 'igs:survival:active-sprite-kit:v1';

// 只迁移旧内置套件的隐式引用，外部套件和编辑器显式选择不参与。
export function isLegacyWastelandKit(id) {
    return id === 'wasteland-v1' || id === 'wasteland-v2';
}

function isAbsoluteAssetUrl(url) {
    const s = String(url || '').trim();
    if (!s) return true;
    return /^(?:https?:|data:|blob:|file:|\/\/|\/)/i.test(s);
}

export function resolveAssetUrl(src, baseUrl = '') {
    const s = String(src || '').trim();
    if (!s || isAbsoluteAssetUrl(s) || !baseUrl) return s;
    try {
        return new URL(s, String(baseUrl)).href;
    } catch {
        return s;
    }
}

// 递归解析 sprite-kit.json 中的所有相对资源路径（silhouetteUrl / woundOverlays / layer.parts.src / moodVariants）
export function resolveKitAssetUrls(rawKit, baseUrl = '') {
    if (!rawKit || typeof rawKit !== 'object') return rawKit;
    const cloned = structuredClone(rawKit);
    if (!baseUrl) return cloned;

    if (cloned.silhouetteUrl) cloned.silhouetteUrl = resolveAssetUrl(cloned.silhouetteUrl, baseUrl);
    if (cloned.woundOverlays && typeof cloned.woundOverlays === 'object') {
        for (const [k, url] of Object.entries(cloned.woundOverlays)) {
            cloned.woundOverlays[k] = resolveAssetUrl(url, baseUrl);
        }
    }
    if (Array.isArray(cloned.layers)) {
        for (const layer of cloned.layers) {
            if (!Array.isArray(layer?.parts)) continue;
            for (const part of layer.parts) {
                if (part?.src) part.src = resolveAssetUrl(part.src, baseUrl);
                if (part?.moodVariants && typeof part.moodVariants === 'object') {
                    for (const [m, url] of Object.entries(part.moodVariants)) {
                        part.moodVariants[m] = resolveAssetUrl(url, baseUrl);
                    }
                }
            }
        }
    }
    return cloned;
}

export function buildSpriteKitManifestTemplate({
    kitId = 'custom-nai-pack',
    name = '自定义 NAI / ChatGPT 精致立绘包',
    width = 768,
    height = 960,
} = {}) {
    return {
        version: 1,
        kitId,
        kitVersion: '1.0.0',
        name,
        description: '使用 pack_kit.py 自动校准打包的多层画风套件模板，支持前后发联动、独立表情层与锚点自适应。',
        mode: 'layered',
        width,
        height,
        silhouetteUrl: './silhouette.webp',
        style: {
            artStyle: 'nai-anime',
            generator: 'NovelAI v4 / ChatGPT',
            tintMode: 'ink-preserving',
            inkLumThreshold: 0.14,
            hairSourceMidtone: 0.56,
            outfitTintStrength: 0.45,
            shadowColor: [32, 24, 30],
            shadowOpacity: 0.28,
            shadowBlur: 3.0,
        },
        palettes: {
            hair: ['#231f20', '#4a3528', '#8c694a', '#a9b0ba', '#8f3a36', '#33445a', '#d8c39e'],
            outfit: ['#5f5345', '#3d4c42', '#353e4a', '#6e4538', '#4b4540'],
        },
        layers: [
            {
                id: 'hair_back',
                label: '后发层（自动随前发联动）',
                zIndex: 5,
                required: false,
                tintable: true,
                paletteKey: 'hair',
                hiddenInUi: true,
                parts: [
                    { id: 'long_wavy_back', label: '大波浪后发', src: './hair_back/long_wavy_back.webp', weight: 10 },
                ],
            },
            {
                id: 'base',
                label: '脸型与身材素体',
                zIndex: 10,
                required: true,
                tintable: false,
                parts: [
                    {
                        id: 'fem_standard',
                        label: '精致少女（20岁 · 瓜子脸 · 匀称）',
                        src: './bases/fem_standard.webp',
                        weight: 10,
                        keywords: ['女', '少女', '青年女'],
                        tags: ['fem', 'young'],
                        meta: {
                            gender: 'fem',
                            shortLabel: '精致少女 · 瓜子脸',
                            ageGroup: '20岁少女',
                            faceShape: '精致瓜子脸',
                            defaultHeight: 'average',
                            defaultBuild: 'slim',
                            defaultBust: 'medium',
                            sleeveless: true,
                            anchors: {
                                crownY: Math.round(height * (92 / 640)),
                                foreheadW: Math.round(width * (144 / 512)),
                                earW: Math.round(width * (150 / 512)),
                                eyeY: Math.round(height * (204 / 640)),
                                neckW: Math.round(width * (64 / 512)),
                                shoulderY: Math.round(height * (338 / 640)),
                                shoulderW: Math.round(width * (296 / 512)),
                            },
                            recommended: { hair: ['long_wavy'], outfit: ['coat_default'] },
                        },
                    },
                ],
            },
            {
                id: 'outfit',
                label: '服装',
                zIndex: 20,
                required: false,
                tintable: true,
                paletteKey: 'outfit',
                parts: [
                    {
                        id: 'coat_default',
                        label: '默认外套',
                        src: './outfits/coat_default.webp',
                        weight: 10,
                        keywords: ['外套'],
                        meta: {
                            clipMode: 'open_collar',
                            bustResponsive: true,
                            intrinsicW: Math.round(width * (298 / 512)),
                        },
                    },
                ],
            },
            {
                id: 'hair',
                label: '发型与发色',
                zIndex: 30,
                required: true,
                tintable: true,
                paletteKey: 'hair',
                parts: [
                    {
                        id: 'long_wavy',
                        label: '大波浪长发',
                        src: './hair_front/long_wavy.webp',
                        weight: 10,
                        keywords: ['长发', '波浪'],
                        meta: { linkedPart: { hair_back: 'long_wavy_back' } },
                    },
                ],
            },
            {
                id: 'gear',
                label: '头颈配饰',
                zIndex: 40,
                required: false,
                tintable: false,
                parts: [
                    {
                        id: 'glasses',
                        label: '细框眼镜',
                        src: './gear/glasses.webp',
                        weight: 10,
                        keywords: ['眼镜'],
                        meta: { gearAnchor: 'eyes' },
                    },
                ],
            },
        ],
    };
}

export function createSpriteKitRegistry({
    spriteProvider,
    cache = null,
    storage = null,
    fetchImpl = typeof fetch === 'function' ? fetch : null,
    builtinKitIds = ['wasteland-v3', 'wasteland-v2', 'wasteland-v1', 'tuku1-transition'],
    onChange = null,
} = {}) {
    const builtinSet = new Set(builtinKitIds);
    const customMeta = new Map(); // kitId -> { sourceUrl, inlineJson }
    const diagnostics = [];

    function readStorageJson(key, fallback) {
        if (!storage || typeof storage.getItem !== 'function') return fallback;
        try {
            const raw = storage.getItem(key);
            // 兼容早期直接存储的未加 JSON 引号的内置 ID。
            if (key === ACTIVE_KIT_STORAGE_KEY && isLegacyWastelandKit(raw)) return raw;
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    }

    function writeStorageJson(key, value) {
        if (!storage || typeof storage.setItem !== 'function') return;
        try {
            storage.setItem(key, JSON.stringify(value));
        } catch { /* ignore quota */ }
    }

    function persistCustomEntries() {
        const entries = [];
        for (const [kitId, meta] of customMeta.entries()) {
            entries.push({
                kitId,
                ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}),
                ...(meta.inlineJson ? { inlineJson: meta.inlineJson } : {}),
            });
        }
        writeStorageJson(CUSTOM_KITS_STORAGE_KEY, entries);
    }

    function notifyChange(eventName, detail = {}) {
        if (typeof onChange === 'function') {
            try { onChange({ event: eventName, activeKitId: getActiveKitId(), ...detail }); } catch { /* ignore */ }
        }
    }

    function getActiveKitId() {
        return spriteProvider?.getDefaultKitId?.() || 'wasteland-v1';
    }

    function setActiveKit(kitId, { persist = true } = {}) {
        const id = String(kitId || '').trim();
        const found = spriteProvider?.getKit?.(id);
        if (!found || found.kitId !== id) {
            return { ok: false, reason: 'kit-not-found', kitId: id };
        }
        spriteProvider?.setDefaultKitId?.(id);
        if (persist) writeStorageJson(ACTIVE_KIT_STORAGE_KEY, id);
        notifyChange('active-kit-changed', { kitId: id });
        return { ok: true, kitId: id, kit: found };
    }

    async function registerKitJson(rawKit, {
        baseUrl = '',
        sourceUrl = '',
        setActive = false,
        persist = false,
    } = {}) {
        const resolved = resolveKitAssetUrls(rawKit, baseUrl);
        const validated = validateSpriteKit(resolved);
        if (!validated.ok) {
            return {
                ok: false,
                reason: validated.reason || 'schema-validation-failed',
                errors: validated.errors,
            };
        }
        const kit = validated.value;
        spriteProvider?.registerKit?.(kit);
        if (cache && typeof cache.pruneKitVersions === 'function') {
            try { await cache.pruneKitVersions(kit.kitId, kit.kitVersion); } catch { /* ignore */ }
        }

        if (!builtinSet.has(kit.kitId)) {
            customMeta.set(kit.kitId, {
                sourceUrl: sourceUrl || '',
                inlineJson: !sourceUrl && persist ? resolved : null,
            });
            if (persist) persistCustomEntries();
        }
        if (setActive) {
            setActiveKit(kit.kitId, { persist });
        } else {
            notifyChange('kit-registered', { kitId: kit.kitId });
        }
        return { ok: true, kit, sourceUrl: sourceUrl || '' };
    }

    async function loadFromUrl(manifestUrl, { setActive = true, persist = true } = {}) {
        const url = String(manifestUrl || '').trim();
        if (!url) return { ok: false, reason: 'empty-url', message: '请提供有效的 sprite-kit.json URL' };
        if (typeof fetchImpl !== 'function') {
            return { ok: false, reason: 'fetch-unavailable', message: '当前环境不支持网络拉取外部套件' };
        }
        try {
            const sep = url.includes('?') ? '&' : '?';
            const res = await fetchImpl(`${url}${sep}_t=${Date.now()}`, { cache: 'no-store' });
            if (!res.ok) {
                return { ok: false, reason: 'http-error', status: res.status, message: `拉取套件失败（HTTP ${res.status}）` };
            }
            const rawJson = await res.json();
            return await registerKitJson(rawJson, {
                baseUrl: url,
                sourceUrl: url,
                setActive,
                persist,
            });
        } catch (err) {
            return {
                ok: false,
                reason: 'network-or-parse-error',
                message: `外部套件读取或 JSON 解析失败：${String(err?.message || err)}`,
            };
        }
    }

    function removeCustomKit(kitId) {
        const id = String(kitId || '').trim();
        if (!id || builtinSet.has(id)) {
            return { ok: false, reason: 'cannot-remove-builtin', kitId: id };
        }
        customMeta.delete(id);
        spriteProvider?.unregisterKit?.(id);
        persistCustomEntries();
        if (getActiveKitId() === id) {
            const fallbackKitId = [...builtinSet].find(key => spriteProvider?.getKit?.(key)?.kitId === key)
                || 'wasteland-v1';
            setActiveKit(fallbackKitId, { persist: true });
        } else {
            notifyChange('kit-removed', { kitId: id });
        }
        return { ok: true, kitId: id };
    }

    function list() {
        const activeId = getActiveKitId();
        const kits = spriteProvider?.listKits?.() || [];
        return kits.map((k) => ({
            kitId: k.kitId,
            kitVersion: k.kitVersion,
            name: k.name,
            description: k.description || '',
            mode: k.mode,
            width: k.width,
            height: k.height,
            artStyle: k.style?.artStyle || '',
            generator: k.style?.generator || '',
            isBuiltin: builtinSet.has(k.kitId),
            sourceUrl: customMeta.get(k.kitId)?.sourceUrl || '',
            active: k.kitId === activeId,
            layerCount: Array.isArray(k.layers) ? k.layers.length : 0,
        }));
    }

    async function hydratePersisted() {
        const entries = readStorageJson(CUSTOM_KITS_STORAGE_KEY, []);
        const savedActive = readStorageJson(ACTIVE_KIT_STORAGE_KEY, '');
        if (Array.isArray(entries)) {
            for (const entry of entries) {
                if (entry?.sourceUrl) {
                    const res = await loadFromUrl(entry.sourceUrl, { setActive: false, persist: false });
                    if (!res.ok) {
                        diagnostics.push({ code: 'persisted-kit-load-failed', sourceUrl: entry.sourceUrl, message: res.message || res.reason });
                    }
                } else if (entry?.inlineJson) {
                    const res = await registerKitJson(entry.inlineJson, { setActive: false, persist: false });
                    if (!res.ok) {
                        diagnostics.push({ code: 'persisted-inline-kit-invalid', kitId: entry.kitId, errors: res.errors });
                    }
                }
            }
        }
        if (isLegacyWastelandKit(savedActive) && getActiveKitId() === 'wasteland-v3'
            && spriteProvider?.getKit?.('wasteland-v3')?.kitId === 'wasteland-v3') {
            setActiveKit('wasteland-v3');
        } else if (savedActive && spriteProvider?.getKit?.(savedActive)?.kitId === savedActive) {
            setActiveKit(savedActive, { persist: false });
        }
        return { ok: true, loadedCount: customMeta.size, activeKitId: getActiveKitId(), diagnostics: [...diagnostics] };
    }

    return {
        list,
        getKit: (kitId) => spriteProvider?.getKit?.(kitId) || null,
        getActiveKitId,
        setActiveKit,
        registerKitJson,
        loadFromUrl,
        removeCustomKit,
        hydratePersisted,
        exportManifestTemplate: buildSpriteKitManifestTemplate,
        getDiagnostics: () => [...diagnostics],
    };
}
