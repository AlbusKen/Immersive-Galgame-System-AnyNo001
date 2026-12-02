// 拼装立绘提供者链（计划第 14 节）：
// 介入 resolveSpriteAsset 之前，严格优先级：手动立绘 > 拼装立绘（命中缓存或实时合成） > 剪影。

import { composeSprite } from './composer.js';
import { buildSpriteCacheKey } from './cache.js';
import { rollRecipe } from './recipe.js';

export function createSurvivalSpriteProvider({
    kits = new Map(),
    cache = null,
    composer = composeSprite,
    resolveManualSprite = null,
    getSurvivorByRef = null,
    onComposed = null,
    defaultKitId = 'wasteland-v1',
    silhouetteUrl = '',
} = {}) {
    const kitMap = kits instanceof Map
        ? kits
        : new Map(Object.entries(kits || {}));
    let activeDefaultKitId = String(defaultKitId || 'wasteland-v1');
    const syncMemory = new Map(); // cacheKey (with mood) -> url
    const syncByRecipe = new Map(); // recipeKey (mood-agnostic) -> url

    function registerKit(kit) {
        if (!kit || !kit.kitId) return;
        kitMap.set(kit.kitId, kit);
    }

    function unregisterKit(kitId) {
        if (!kitId) return false;
        return kitMap.delete(kitId);
    }

    function setDefaultKitId(kitId) {
        const id = String(kitId || '').trim();
        if (id && kitMap.has(id)) {
            activeDefaultKitId = id;
            return true;
        }
        return false;
    }

    function getDefaultKitId() {
        return activeDefaultKitId;
    }

    function getKit(kitId) {
        return kitMap.get(kitId) || kitMap.get(activeDefaultKitId) || [...kitMap.values()][0] || null;
    }

    function resolveManual(character, mood, ctx, outfit) {
        if (typeof resolveManualSprite !== 'function') return null;
        try {
            const hit = resolveManualSprite(character, mood, ctx, outfit);
            if (hit && hit.url) return { ...hit, providerSource: 'manual' };
        } catch { /* ignore */ }
        return null;
    }

    function resolveSurvivorRecord(character, ctx = {}) {
        if (ctx && ctx.survivor && typeof ctx.survivor === 'object') return ctx.survivor;
        if (typeof getSurvivorByRef === 'function') {
            try { return getSurvivorByRef(character) || null; } catch { return null; }
        }
        return null;
    }

    // 异步完整解析（用于预热缓存、幸存者列表、捏脸预览与阅读器刷新）
    async function resolveAsync(character, mood = '平和', ctx = {}, outfit = '') {
        // 1. 最高优先级：手动立绘（用户手动上传或指定；实时捏脸/编辑显式传 ignoreManual 或 previewRecipe 时跳过）
        const manual = ctx?.ignoreManual ? null : resolveManual(character, mood, ctx, outfit);
        if (manual) {
            return {
                ok: true,
                character,
                mood,
                url: manual.url,
                source: 'manual',
                hit: manual,
                diagnostics: [],
            };
        }

        // 2. 次优先级：拼装立绘（显式 ctx.recipe 优先于存档 surv.recipe，确保捏脸/立绘编辑器对同名角色实时生效）
        const surv = resolveSurvivorRecord(character, ctx);
        const explicitRecipe = ctx?.recipe && ctx.recipe.picks ? ctx.recipe : null;
        const kit = getKit(explicitRecipe?.kitId || ctx?.kitId || surv?.recipe?.kitId || activeDefaultKitId);
        const fallbackSilhouette = kit?.silhouetteUrl || silhouetteUrl || '';

        if (!kit) {
            return {
                ok: true,
                character,
                mood,
                url: fallbackSilhouette,
                source: 'silhouette',
                diagnostics: [{ code: 'kit-not-found', message: '未加载可用立绘套件，回退剪影' }],
            };
        }

        let recipe = explicitRecipe || surv?.recipe || null;
        const diagnostics = [];
        if (!recipe || !recipe.picks) {
            const rolled = rollRecipe(kit, {
                seed: surv?.id || String(character || 'anon'),
                appearanceText: ctx?.appearanceText || surv?.appearance || '',
            });
            recipe = rolled.recipe;
            diagnostics.push(...(rolled.diagnostics || []));
        }

        const wounds = Array.isArray(ctx?.wounds) ? ctx.wounds : (Array.isArray(surv?.wounds) ? surv.wounds : []);
        const cacheKey = buildSpriteCacheKey({
            kitId: kit.kitId,
            kitVersion: kit.kitVersion,
            recipe,
            mood,
            wounds,
        });
        const recipeKey = buildSpriteCacheKey({
            kitId: kit.kitId,
            kitVersion: kit.kitVersion,
            recipe,
            mood: '',
            wounds,
        });

        if (cache && typeof cache.get === 'function') {
            const cached = await cache.get(cacheKey);
            if (cached && cached.url) {
                syncMemory.set(cacheKey, cached.url);
                syncByRecipe.set(recipeKey, cached.url);
                return {
                    ok: true,
                    character,
                    mood,
                    url: cached.url,
                    source: cached.source || 'composed-cache',
                    cacheHit: true,
                    cacheKey,
                    recipe,
                    diagnostics,
                };
            }
        }

        const composed = await composer(kit, recipe, { mood, wounds });
        diagnostics.push(...(composed.diagnostics || []));

        if (composed && composed.url && !composed.fallback) {
            const wasNew = !syncMemory.has(cacheKey) || syncMemory.get(cacheKey) !== composed.url;
            syncMemory.set(cacheKey, composed.url);
            syncByRecipe.set(recipeKey, composed.url);
            if (cache && typeof cache.set === 'function') {
                await cache.set(cacheKey, {
                    url: composed.url,
                    kitId: kit.kitId,
                    kitVersion: kit.kitVersion,
                    source: composed.source || 'composed',
                });
            }
            if (wasNew && typeof onComposed === 'function') {
                try { onComposed({ character, mood, url: composed.url, cacheKey, recipe }); } catch { /* ignore */ }
            }
            return {
                ok: true,
                character,
                mood,
                url: composed.url,
                source: composed.source || 'composed',
                cacheHit: false,
                cacheKey,
                recipe,
                diagnostics,
            };
        }

        // 3. 兜底优先级：剪影
        return {
            ok: true,
            character,
            mood,
            url: composed?.url || fallbackSilhouette,
            source: 'silhouette',
            cacheHit: false,
            cacheKey,
            recipe,
            diagnostics,
        };
    }

    // 同步读口（供 IGS 阅读器同步 resolveSpriteAsset 管线直接调用，未命中时同步触发异步预热并返回单层图或剪影）
    function resolveSync(character, mood = '平和', ctx = {}, outfit = '') {
        const manual = resolveManual(character, mood, ctx, outfit);
        if (manual) return manual;

        const surv = resolveSurvivorRecord(character, ctx);
        const explicitRecipe = ctx?.recipe && ctx.recipe.picks ? ctx.recipe : null;
        const kit = getKit(explicitRecipe?.kitId || ctx?.kitId || surv?.recipe?.kitId || activeDefaultKitId);
        const fallbackSilhouette = kit?.silhouetteUrl || silhouetteUrl || '';
        if (!kit) {
            return { url: fallbackSilhouette, character, mood, source: 'silhouette', reason: '' };
        }

        const appearanceText = String(ctx?.appearanceText || surv?.appearance || '');
        const recipe = explicitRecipe || surv?.recipe || rollRecipe(kit, { seed: surv?.id || String(character || 'anon'), appearanceText }).recipe;
        const wounds = Array.isArray(ctx?.wounds) ? ctx.wounds : (Array.isArray(surv?.wounds) ? surv.wounds : []);
        const cacheKey = buildSpriteCacheKey({ kitId: kit.kitId, kitVersion: kit.kitVersion, recipe, mood, wounds });
        const recipeKey = buildSpriteCacheKey({ kitId: kit.kitId, kitVersion: kit.kitVersion, recipe, mood: '', wounds });

        if (syncMemory.has(cacheKey)) {
            return { url: syncMemory.get(cacheKey), character, mood, source: 'composed-cache', reason: '' };
        }

        // 后台预热精确 mood 版本
        void resolveAsync(character, mood, ctx, outfit).catch(() => {});

        // 若同配方（如「平和」情绪）已完成多层缝合，立刻复用完整多层缝合图，绝不退回裸素体！
        if (syncByRecipe.has(recipeKey)) {
            return { url: syncByRecipe.get(recipeKey), character, mood, source: 'composed-cache', reason: '' };
        }

        // 若是单层过渡套件或已有主图层 URL，可立即直出避免闪黑；否则返回剪影
        const primaryLayer = kit.layers.find((l) => l.required) || kit.layers[0];
        const partId = primaryLayer ? recipe?.picks?.[primaryLayer.id] : null;
        const part = primaryLayer?.parts?.find((p) => p.id === partId);
        const instantUrl = (mood && part?.moodVariants?.[mood]) || part?.src || fallbackSilhouette;
        return {
            url: instantUrl,
            character,
            mood,
            source: instantUrl === fallbackSilhouette ? 'silhouette' : 'composed-preview',
            reason: '',
        };
    }

    return {
        registerKit,
        unregisterKit,
        setDefaultKitId,
        getDefaultKitId,
        getKit,
        listKits: () => [...kitMap.values()],
        resolveAsync,
        resolveSync,
    };
}
