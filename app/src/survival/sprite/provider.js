// 拼装立绘提供者链（计划第 14 节）：
// 介入 resolveSpriteAsset 之前，严格优先级：手动立绘 > 拼装立绘（命中缓存或实时合成） > 剪影。

import { composeSprite } from './composer.js';
import { buildSpriteCacheKey } from './cache.js';
import { isLegacyWastelandKit } from './kit-loader.js';
import { inferGenderFromText, normalizeSpriteGender, rollRecipe, sanitizeRecipeGender } from './recipe.js';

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
    const warming = new Set();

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

    function resolveSpriteInput(character, ctx) {
        const surv = resolveSurvivorRecord(character, ctx);
        const explicitRecipe = ctx?.recipe?.picks ? ctx.recipe : null;
        const explicitId = explicitRecipe?.kitId || ctx?.kitId;
        const savedId = surv?.recipe?.kitId;
        const upgrade = !explicitId && activeDefaultKitId === 'wasteland-v3'
            && kitMap.has('wasteland-v3') && isLegacyWastelandKit(savedId);
        const kit = getKit(upgrade ? activeDefaultKitId : explicitId || savedId);
        const input = explicitRecipe || surv?.recipe;
        // 返回的配方可能再次作为显式预览输入；不要改写原始存档。
        const saved = upgrade && input?.picks ? { ...input, kitId: kit.kitId, kitVersion: kit.kitVersion } : input;
        return { kit, surv, saved };
    }

    // 同步预热、异步合成和缓存查询必须使用完全相同的已修复配方。
    function resolveRecipe(kit, character, ctx, surv, saved) {
        const gender = normalizeSpriteGender(ctx?.gender) || normalizeSpriteGender(surv?.gender)
            || normalizeSpriteGender(surv?.recipe?.gender);
        if (saved?.picks) {
            const diagnostics = [];
            return { recipe: sanitizeRecipeGender(kit, saved, gender, { diagnostics }), diagnostics };
        }
        // 文本先创建的同伴没有性别线索时保持剪影，不随机决定性别。
        if (surv && surv.id !== 'lead' && !gender && !inferGenderFromText(ctx?.appearanceText || surv.appearance)) return null;
        return rollRecipe(kit, {
            gender,
            seed: surv?.id || String(character || 'anon'),
            appearanceText: ctx?.appearanceText || surv?.appearance || '',
        });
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
        const { kit, surv, saved } = resolveSpriteInput(character, ctx);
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

        const resolved = resolveRecipe(kit, character, ctx, surv, saved);
        if (!resolved) return { ok: true, character, mood, url: fallbackSilhouette, source: 'silhouette', diagnostics: [] };
        const { recipe, diagnostics } = resolved;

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

        // 冷启动从持久缓存取回的成图也要通知已显示剪影的同步读方。
        const cached = cache && typeof cache.get === 'function' ? await cache.get(cacheKey) : null;
        const cacheHit = Boolean(cached?.url && cached.source !== 'composed-direct-fallback');
        const composed = cacheHit ? cached : await composer(kit, recipe, { mood, wounds });
        diagnostics.push(...(composed.diagnostics || []));

        if (composed.url && !composed.fallback) {
            const result = {
                ok: true, character, mood, url: composed.url, cacheHit, cacheKey, recipe, diagnostics,
                source: composed.source || (cacheHit ? 'composed-cache' : 'composed'),
            };
            // 无画布时合成器只给出第一层供异步调用方参考，不能作为成图回填或缓存。
            if (result.source === 'composed-direct-fallback') return result;
            const wasNew = !syncMemory.has(cacheKey) || syncMemory.get(cacheKey) !== composed.url;
            syncMemory.set(cacheKey, composed.url);
            syncByRecipe.set(recipeKey, composed.url);
            if (!cacheHit && cache && typeof cache.set === 'function') {
                await cache.set(cacheKey, {
                    url: composed.url,
                    kitId: kit.kitId,
                    kitVersion: kit.kitVersion,
                    source: composed.source || 'composed',
                });
            }
            if (wasNew && typeof onComposed === 'function') {
                onComposed({ character, mood, url: composed.url, cacheKey, recipe, silhouetteUrl: fallbackSilhouette });
            }
            return result;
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

    // 同步读口：未命中时触发异步预热，成图就绪前仅显示剪影。
    function resolveSync(character, mood = '平和', ctx = {}, outfit = '') {
        const manual = resolveManual(character, mood, ctx, outfit);
        if (manual) return manual;

        const { kit, surv, saved } = resolveSpriteInput(character, ctx);
        const fallbackSilhouette = kit?.silhouetteUrl || silhouetteUrl || '';
        if (!kit) {
            return { url: fallbackSilhouette, character, mood, source: 'silhouette', reason: '' };
        }

        const resolved = resolveRecipe(kit, character, ctx, surv, saved);
        if (!resolved) return { url: fallbackSilhouette, character, mood, source: 'silhouette', reason: '' };
        const { recipe } = resolved;
        const wounds = Array.isArray(ctx?.wounds) ? ctx.wounds : (Array.isArray(surv?.wounds) ? surv.wounds : []);
        const cacheKey = buildSpriteCacheKey({ kitId: kit.kitId, kitVersion: kit.kitVersion, recipe, mood, wounds });
        const recipeKey = buildSpriteCacheKey({ kitId: kit.kitId, kitVersion: kit.kitVersion, recipe, mood: '', wounds });

        if (syncMemory.has(cacheKey)) {
            return { url: syncMemory.get(cacheKey), character, mood, source: 'composed-cache', reason: '' };
        }

        // 头像、大图和通知重绘可能同时请求同一配方，只预热一次。
        if (!warming.has(cacheKey)) {
            warming.add(cacheKey);
            void resolveAsync(character, mood, ctx, outfit)
                .catch(error => console.warn('[IGS 生存] 立绘预热失败：', character, mood, error))
                .finally(() => warming.delete(cacheKey));
        }

        // 若同配方（如「平和」情绪）已完成多层缝合，立刻复用完整多层缝合图，绝不退回裸素体！
        if (syncByRecipe.has(recipeKey)) {
            return { url: syncByRecipe.get(recipeKey), character, mood, source: 'composed-cache', reason: '' };
        }

        return { url: fallbackSilhouette, character, mood, source: 'silhouette', reason: '' };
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
