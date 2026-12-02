// 拼装立绘配方生成器（计划第 14 节 / v3 多脸型与女性胸型配套）：
// 支持外貌关键词匹配、确定性种子补全、性别/脸型智能配套偏置、requires / excludes 约束重抽（有上限，抽满上限后该层留空并记诊断）。

import { BASE_TEMPLATE_META } from './kits.js';

function hashString(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function createPrng(seedText) {
    let a = hashString(seedText) || 0x9e3779b9;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function collectSelectedTokens(picks, layerMap) {
    const tokens = new Set();
    for (const [layerId, partId] of Object.entries(picks || {})) {
        if (!partId) continue;
        tokens.add(`${layerId}:${partId}`);
        tokens.add(partId);
        const layer = layerMap.get(layerId);
        const part = layer?.parts?.find((p) => p.id === partId);
        if (part) {
            for (const tag of part.tags || []) tokens.add(`tag:${tag}`);
        }
    }
    return tokens;
}

// 双向检查候选部件与已选集合是否满足 requires / excludes 约束
export function checkPartConstraints(layerId, part, picks, layerMap) {
    if (!part) return { ok: false, reason: 'part-missing' };
    const existingTokens = collectSelectedTokens(picks, layerMap);

    for (const req of part.requires || []) {
        if (!existingTokens.has(req)) {
            return { ok: false, reason: 'requires-unmet', ref: req };
        }
    }

    for (const exc of part.excludes || []) {
        if (existingTokens.has(exc)) {
            return { ok: false, reason: 'excluded-by-self', ref: exc };
        }
    }

    const selfTokens = new Set([`${layerId}:${part.id}`, part.id, ...(part.tags || []).map((t) => `tag:${t}`)]);
    for (const [otherLayerId, otherPartId] of Object.entries(picks || {})) {
        if (!otherPartId || otherLayerId === layerId) continue;
        const otherLayer = layerMap.get(otherLayerId);
        const otherPart = otherLayer?.parts?.find((p) => p.id === otherPartId);
        if (!otherPart) continue;
        for (const exc of otherPart.excludes || []) {
            if (selfTokens.has(exc)) {
                return { ok: false, reason: 'excluded-by-existing', ref: `${otherLayerId}:${otherPartId}` };
            }
        }
    }

    return { ok: true };
}

function weightedPick(parts, rand, weightBiasFn = null) {
    const weights = parts.map((p) => {
        const baseW = Math.max(1, Number(p.weight) || 1);
        const mult = typeof weightBiasFn === 'function' ? Math.max(0.1, Number(weightBiasFn(p)) || 1) : 1;
        return baseW * mult;
    });
    const total = weights.reduce((sum, w) => sum + w, 0);
    let r = rand() * total;
    for (let i = 0; i < parts.length; i += 1) {
        r -= weights[i];
        if (r <= 0) return parts[i];
    }
    return parts[parts.length - 1] || null;
}

function matchKeywordCandidates(parts, appearanceText) {
    const text = String(appearanceText || '').toLowerCase();
    if (!text) return [];
    const scored = [];
    for (const part of parts) {
        let hits = 0;
        let maxLen = 0;
        for (const kw of part.keywords || []) {
            const k = String(kw || '').trim().toLowerCase();
            if (k && text.includes(k)) {
                hits += 1;
                if (k.length > maxLen) maxLen = k.length;
            }
        }
        if (hits > 0) scored.push({ part, hits, maxLen });
    }
    scored.sort((a, b) => b.hits - a.hits || b.maxLen - a.maxLen);
    return scored.map((s) => s.part);
}

// 校验整份配方在给定套件下是否存在任何冲突
export function validateRecipeConstraints(kit, recipe) {
    const layerMap = new Map((kit?.layers || []).map((l) => [l.id, l]));
    const picks = recipe?.picks || {};
    const conflicts = [];
    for (const [layerId, partId] of Object.entries(picks)) {
        if (!partId) continue;
        const layer = layerMap.get(layerId);
        const part = layer?.parts?.find((p) => p.id === partId);
        if (!part) {
            conflicts.push({ layerId, partId, reason: 'part-missing' });
            continue;
        }
        const others = { ...picks };
        delete others[layerId];
        const check = checkPartConstraints(layerId, part, others, layerMap);
        if (!check.ok) {
            conflicts.push({ layerId, partId, reason: check.reason, ref: check.ref });
        }
    }
    return { ok: conflicts.length === 0, conflicts };
}

const HEIGHT_VALUES = new Set(['short', 'average', 'tall']);
const BUILD_VALUES = new Set(['slim', 'average', 'stocky']);
const BUST_VALUES = new Set(['flat', 'medium', 'full']);

export function inferBodyMetrics({ appearanceText = '', basePartId = '', baseMetaOverride = null, overrides = null } = {}) {
    const text = String(appearanceText || '').toLowerCase();
    const meta = baseMetaOverride || BASE_TEMPLATE_META[basePartId] || null;
    let height = meta?.defaultHeight || 'average';
    let build = meta?.defaultBuild || 'average';
    let bust = meta?.gender === 'fem' ? (meta.defaultBust || 'medium') : '';

    if (/(高挑|瘦高|高大|魁梧|高个|修长)/.test(text)) height = 'tall';
    else if (/(矮小|娇小|偏矮|个矮|十几岁|少年|少女|童|萝莉)/.test(text)) height = 'short';

    if (/(壮硕|敦实|魁梧|微胖|壮实|胖|宽肩|大块头|肌肉)/.test(text)) build = 'stocky';
    else if (/(清瘦|消瘦|纤细|瘦高|瘦弱|骨感|偏瘦|苗条)/.test(text)) build = 'slim';

    if (meta?.gender === 'fem' || /(平胸|丰满|丰腴|饱满|大胸|巨乳|娇小少女)/.test(text)) {
        if (/(平胸|贫乳|飞机场|娇小平胸|纤细胸)/.test(text)) bust = 'flat';
        else if (/(丰满|丰腴|饱满|大胸|巨乳|傲人|曲线)/.test(text)) bust = 'full';
        else if (!bust && meta?.gender === 'fem') bust = 'medium';
    }

    if (overrides && typeof overrides === 'object') {
        if (HEIGHT_VALUES.has(overrides.height)) height = overrides.height;
        if (BUILD_VALUES.has(overrides.build)) build = overrides.build;
        if (overrides.bust === '') bust = '';
        else if (BUST_VALUES.has(overrides.bust)) bust = overrides.bust;
    }

    const out = { height, build };
    if (bust && BUST_VALUES.has(bust)) out.bust = bust;
    return out;
}

export function rollRecipe(kit, {
    seed = 'default-seed',
    appearanceText = '',
    overrides = {},
    paletteOverrides = {},
    bodyOverrides = null,
    maxRetries = 12,
} = {}) {
    if (!kit || !Array.isArray(kit.layers)) {
        return { ok: false, reason: 'invalid-kit', recipe: null, diagnostics: [] };
    }

    const rand = createPrng(`${kit.kitId}|${kit.kitVersion}|${seed}`);
    const layerMap = new Map(kit.layers.map((l) => [l.id, l]));
    const picks = {};
    const palette = {};
    const diagnostics = [];
    const retryCap = Math.max(1, Math.min(64, Number(maxRetries) || 12));

    for (const layer of kit.layers) {
        const parts = Array.isArray(layer.parts) ? layer.parts : [];
        if (parts.length === 0) continue;
        // 隐藏联动层（如 hair_back）由前发 linkedPart 驱动，除非显式传 override 否则不独立乱抽
        if (layer.hiddenInUi && overrides?.[layer.id] === undefined) continue;

        // 1. 显式 override
        const overrideId = overrides?.[layer.id];
        if (overrideId !== undefined) {
            if (overrideId === null || overrideId === '') {
                continue;
            }
            const forced = parts.find((p) => p.id === overrideId);
            if (forced && checkPartConstraints(layer.id, forced, picks, layerMap).ok) {
                picks[layer.id] = forced.id;
                continue;
            }
            diagnostics.push({
                code: 'override-constraint-conflict',
                layerId: layer.id,
                partId: String(overrideId),
                message: `指定部件 ${layer.id}:${overrideId} 不满足约束，已回退重抽`,
            });
        }

        // 2. 关键词匹配优先候选
        const keywordPool = matchKeywordCandidates(parts, appearanceText);
        let chosen = null;
        for (const kwPart of keywordPool) {
            if (checkPartConstraints(layer.id, kwPart, picks, layerMap).ok) {
                chosen = kwPart;
                break;
            }
        }

        // 3. 种子加权重抽（带性别/脸型智能推荐配套偏置 + maxRetries 上限；兼容外部套件 part.meta.recommended）
        if (!chosen) {
            const basePartObj = layerMap.get('base')?.parts?.find((p) => p.id === picks.base) || null;
            const baseMeta = basePartObj?.meta || BASE_TEMPLATE_META[picks.base] || null;
            const recList = baseMeta?.recommended?.[layer.id]
                || (layer.id === 'hair' ? baseMeta?.recommendedHairs : (layer.id === 'outfit' ? baseMeta?.recommendedOutfits : null));
            const biasFn = (part) => {
                if (!baseMeta) return 1;
                if (Array.isArray(recList) && recList.includes(part.id)) return 2.6;
                if (layer.id === 'hair' && baseMeta.gender === 'masc' && (part.tags || []).includes('fem-hair')) return 0.15;
                if (layer.id === 'outfit' && baseMeta.gender === 'masc' && (part.tags || []).includes('fitted')) return 0.2;
                return 1;
            };
            for (let attempt = 0; attempt < retryCap; attempt += 1) {
                const candidate = weightedPick(parts, rand, biasFn);
                if (candidate && checkPartConstraints(layer.id, candidate, picks, layerMap).ok) {
                    chosen = candidate;
                    break;
                }
            }
        }

        if (chosen) {
            picks[layer.id] = chosen.id;
        } else {
            diagnostics.push({
                code: 'layer-roll-exhausted',
                layerId: layer.id,
                attempts: retryCap,
                required: Boolean(layer.required),
                message: `图层 ${layer.id} 连续重抽 ${retryCap} 次均命中约束冲突，已留空`,
            });
        }
    }

    // 调色板选择（服装默认保留原画本色，发色默认按种子/年纪自动匹配自然色）
    for (const layer of kit.layers) {
        if (!layer.tintable) continue;
        const pKey = layer.paletteKey || layer.id;
        if (paletteOverrides && Object.prototype.hasOwnProperty.call(paletteOverrides, layer.id)) {
            const ov = String(paletteOverrides[layer.id] || '').trim();
            if (ov) palette[layer.id] = ov;
            continue;
        }
        if (layer.id === 'outfit') continue;
        // 联动后发不单独抽色，合成时按 `paletteKey` 使用前发颜色。
        if (layer.hiddenInUi) continue;
        const colors = kit.palettes?.[pKey] || [];
        if (colors.length > 0) {
            if (layer.id === 'hair' && (picks.base === 'masc_older' || /(银发|白发|花白|老人|老陶)/.test(String(appearanceText || '')))) {
                palette[layer.id] = '#7f8389';
            } else {
                const idx = Math.floor(rand() * colors.length) % colors.length;
                palette[layer.id] = colors[idx];
            }
        }
    }

    const chosenBasePart = layerMap.get('base')?.parts?.find((p) => p.id === picks.base) || null;
    const body = inferBodyMetrics({
        appearanceText,
        basePartId: picks.base || '',
        baseMetaOverride: chosenBasePart?.meta || null,
        overrides: bodyOverrides,
    });

    const recipe = {
        kitId: kit.kitId,
        kitVersion: String(kit.kitVersion),
        seed: String(seed),
        picks,
        body,
        ...(Object.keys(palette).length ? { palette } : {}),
    };

    return {
        ok: true,
        recipe,
        diagnostics,
    };
}
