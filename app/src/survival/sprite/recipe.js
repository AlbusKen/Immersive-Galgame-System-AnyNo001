// 拼装立绘配方生成器（计划第 14 节）：
// 支持外貌关键词匹配、确定性种子补全、requires / excludes 约束重抽（有上限，抽满上限后该层留空并记诊断）。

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

    // 1. 当前部件的 requires 必须全部已在已选集合中命中
    for (const req of part.requires || []) {
        if (!existingTokens.has(req)) {
            return { ok: false, reason: 'requires-unmet', ref: req };
        }
    }

    // 2. 当前部件的 excludes 不能命中任何已选部件/标签
    for (const exc of part.excludes || []) {
        if (existingTokens.has(exc)) {
            return { ok: false, reason: 'excluded-by-self', ref: exc };
        }
    }

    // 3. 已选部件的 excludes 不能排斥当前候选部件或其标签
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

function weightedPick(parts, rand) {
    const total = parts.reduce((sum, p) => sum + Math.max(1, Number(p.weight) || 1), 0);
    let r = rand() * total;
    for (const p of parts) {
        r -= Math.max(1, Number(p.weight) || 1);
        if (r <= 0) return p;
    }
    return parts[parts.length - 1] || null;
}

function matchKeywordCandidates(parts, appearanceText) {
    const text = String(appearanceText || '').toLowerCase();
    if (!text) return [];
    const scored = [];
    for (const part of parts) {
        let hits = 0;
        for (const kw of part.keywords || []) {
            const k = String(kw || '').trim().toLowerCase();
            if (k && text.includes(k)) hits += 1;
        }
        if (hits > 0) scored.push({ part, hits });
    }
    scored.sort((a, b) => b.hits - a.hits);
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

export function rollRecipe(kit, {
    seed = 'default-seed',
    appearanceText = '',
    overrides = {},
    paletteOverrides = {},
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

        // 1. 若调用方显式指定该层 override，先验证约束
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

        // 3. 种子加权重抽（受 maxRetries 次数上限约束）
        if (!chosen) {
            for (let attempt = 0; attempt < retryCap; attempt += 1) {
                const candidate = weightedPick(parts, rand);
                if (candidate && checkPartConstraints(layer.id, candidate, picks, layerMap).ok) {
                    chosen = candidate;
                    break;
                }
            }
        }

        if (chosen) {
            picks[layer.id] = chosen.id;
        } else {
            // 抽满上限后该层留空并记诊断，绝不死循环或输出冲突组合
            diagnostics.push({
                code: 'layer-roll-exhausted',
                layerId: layer.id,
                attempts: retryCap,
                required: Boolean(layer.required),
                message: `图层 ${layer.id} 连续重抽 ${retryCap} 次均命中约束冲突，已留空`,
            });
        }
    }

    // 调色板选择
    for (const layer of kit.layers) {
        if (!layer.tintable) continue;
        const pKey = layer.paletteKey || layer.id;
        if (paletteOverrides && typeof paletteOverrides[layer.id] === 'string' && paletteOverrides[layer.id].trim()) {
            palette[layer.id] = paletteOverrides[layer.id].trim();
            continue;
        }
        const colors = kit.palettes?.[pKey] || [];
        if (colors.length > 0) {
            const idx = Math.floor(rand() * colors.length) % colors.length;
            palette[layer.id] = colors[idx];
        }
    }

    const recipe = {
        kitId: kit.kitId,
        kitVersion: String(kit.kitVersion),
        seed: String(seed),
        picks,
        ...(Object.keys(palette).length ? { palette } : {}),
    };

    return {
        ok: true,
        recipe,
        diagnostics,
    };
}
