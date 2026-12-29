// 拼装立绘配方生成器（计划第 14 节 / v3 多脸型与女性胸型配套）：
// 先锁定性别，再按外貌、种子与套件推荐挑选同轨部件；始终保留 requires / excludes 约束。

import { BASE_TEMPLATE_META, OUTFIT_TEMPLATE_META } from './kits.js';
import { WASTELAND_V2_MANIFEST } from './wasteland-v2-manifest.js';

// 兼容沿用内置前后发 ID、尚未声明性别的旧清单。
const hairGenders = new Map(WASTELAND_V2_MANIFEST.layers.filter((l) => l.id === 'hair' || l.id === 'hair_back')
    .flatMap((l) => l.parts.map((p) => [p.id, p.meta.gender])));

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

export function normalizeSpriteGender(raw) {
    if (typeof raw !== 'string') return null;
    const value = raw.trim().toLowerCase();
    if (['masc', 'male', 'm', '男', '男性'].includes(value)) return 'masc';
    if (['fem', 'female', 'f', '女', '女性'].includes(value)) return 'fem';
    return null;
}

export function resolvePartGender(part, layerId = '') {
    if (!part) return null;
    const raw = part.meta?.gender;
    if (raw === 'unisex' || raw === 'neutral') return 'unisex';
    const gender = normalizeSpriteGender(raw);
    if (gender) return gender;
    // 外部套件可跨层复用 ID，模板回查只作用于对应层。
    const base = (!layerId || layerId === 'base') && BASE_TEMPLATE_META[part.id]?.gender;
    const outfit = (!layerId || layerId === 'outfit') && OUTFIT_TEMPLATE_META[part.id]?.baseWidthClass;
    if (base || outfit) return base || outfit;
    const tags = part.tags || [];
    if (tags.includes('masc') || tags.includes('masc-hair')) return 'masc';
    if (tags.includes('fem') || tags.includes('fem-hair')) return 'fem';
    if (tags.includes('unisex-hair')) return 'unisex';
    if (layerId === 'hair' || layerId === 'hair_back') return hairGenders.get(part.id) || null;
    return null;
}

export function isPartCompatibleWithGender(part, gender, layerId = '') {
    const target = normalizeSpriteGender(gender);
    if (!target) return true;
    if (!part) return false;
    const actual = resolvePartGender(part, layerId);
    if (actual === target) return true;
    if (layerId === 'base' || layerId === 'portrait') return false;
    if (layerId === 'outfit') return part.meta?.gender === 'unisex';
    if (layerId === 'hair') return actual === 'unisex';
    return actual === 'unisex' || !actual;
}

export function filterPartsForGender(parts, gender, layerId = '') {
    return Array.isArray(parts) ? parts.filter((p) => isPartCompatibleWithGender(p, gender, layerId)) : [];
}

export function resolvePartRig(part) {
    return part?.meta?.rig?.trim() || '';
}

export function isPartCompatibleWithRig(part, rig) {
    if (!rig) return true;
    if (!part) return false;
    const partRig = resolvePartRig(part);
    return !partRig || partRig === rig;
}

export function filterPartsForRig(parts, rig) {
    if (!Array.isArray(parts)) return [];
    return rig ? parts.filter((part) => isPartCompatibleWithRig(part, rig)) : parts;
}

function selectedPart(layerMap, picks, layerId) {
    const id = picks?.[layerId];
    return id ? layerMap.get(layerId)?.parts?.find((p) => p.id === id) : null;
}

// v1 的显式性别不应遮蔽原模板中的年龄、体型和推荐款。
function baseMetadata(part) {
    if (!part) return null;
    return { ...BASE_TEMPLATE_META[part.id], ...part.meta, gender: resolvePartGender(part, 'base') };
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
    const base = selectedPart(layerMap, picks, 'base');
    const baseGender = resolvePartGender(base, 'base');
    if (!isPartCompatibleWithGender(part, baseGender, layerId)) {
        return { ok: false, reason: 'gender-mismatch', ref: `base:${picks.base}` };
    }
    const baseRig = resolvePartRig(base);
    if (baseRig && layerId !== 'base' && !isPartCompatibleWithRig(part, baseRig)) {
        return { ok: false, reason: 'rig-mismatch', ref: `rig:${baseRig}` };
    }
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

const EXPLICIT_GARMENT_KW_RE = /(?:冲锋衣|防风衣|派克|大衣|夹克|皮衣|风衣|卫衣|毛衣|背心|工装|连体服|长袍|战甲|战术|防弹|白大褂|斗篷|外套)/;
const LIMB_BANDAGE_RE = /(?:左手|右手|手臂|手腕|脚踝|小腿|大腿|肩膀|掌心|指节|胳膊|手背)[^，,。；;]{0,6}绷带/g;

function matchKeywordCandidates(parts, appearanceText, layerId = '') {
    let text = String(appearanceText || '').toLowerCase();
    if (!text) return [];
    if (layerId === 'gear') {
        text = text.replace(LIMB_BANDAGE_RE, '');
    }
    const scored = [];
    for (const part of parts) {
        let score = 0;
        let hits = 0;
        let maxLen = 0;
        for (const kw of part.keywords || []) {
            const k = String(kw || '').trim().toLowerCase();
            if (k && text.includes(k)) {
                hits += 1;
                const garmentBoost = (layerId === 'outfit' && EXPLICIT_GARMENT_KW_RE.test(k)) ? 3 : 1;
                score += garmentBoost;
                if (k.length > maxLen) maxLen = k.length;
            }
        }
        if (hits > 0) scored.push({ part, score, hits, maxLen });
    }
    scored.sort((a, b) => b.score - a.score || b.hits - a.hits || b.maxLen - a.maxLen);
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
        if ((layerId === 'base' || layerId === 'portrait') && !isPartCompatibleWithGender(part, recipe.gender, layerId)) {
            conflicts.push({ layerId, partId, reason: 'gender-mismatch', ref: `gender:${recipe.gender}` });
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

export const DEFAULT_SKIN_PALETTE = Object.freeze(['#fff3ea', '#f5dbc8', '#e6bd9d', '#cc966e', '#a36e4c']);
const SKIN_NAMES = ['冷白', '自然暖', '小麦', '荒原晒棕', '深古铜'];

export function skinToneName(color) {
    return SKIN_NAMES[DEFAULT_SKIN_PALETTE.indexOf(String(color || '').toLowerCase())] || '';
}

function inferSkinTone(text) {
    if (/古铜|黝黑/.test(text)) return DEFAULT_SKIN_PALETTE[4];
    if (/晒棕|晒黑/.test(text)) return DEFAULT_SKIN_PALETTE[3];
    if (/小麦/.test(text)) return DEFAULT_SKIN_PALETTE[2];
    if (/自然暖肤色/.test(text)) return DEFAULT_SKIN_PALETTE[1];
    if (/白皙|冷白/.test(text)) return DEFAULT_SKIN_PALETTE[0];
    return '';
}

const HAIR_COLOR_NAME_MAP = Object.freeze({
    '#231f20': '乌黑',
    '#2c2520': '深黑',
    '#4a3528': '深棕',
    '#8c694a': '浅棕',
    '#a9b0ba': '灰银',
    '#7f8389': '花白',
    '#8f3a36': '暗红',
    '#33445a': '青灰',
    '#d8c39e': '浅亚麻',
    '#5b6355': '灰橄榄',
    '#a85a38': '铜褐',
    '#d8dce2': '银白',
});

// 从职业/外貌/称谓文本中稳健推断性别，防止男性同伴（如司机/修理工/汉子）落入女性素体
export function inferGenderFromText(appearanceText = '') {
    const text = String(appearanceText || '').trim();
    if (!text) return null;
    const explicitFem = /(?:女性|青年女|中年女|年长女|姑娘|女孩|少女|御姐|阿姨|大姐|大姐姐|小妹|女工兵|女战士|女技师|女队长|护士|圣女|平胸|丰满|丰腴|大胸|瓜子脸|丹凤|鹅蛋脸|双马尾|麻花辫|长波浪)/.test(text);
    const explicitMasc = /(?:男性|青年男|中年男|年长男|小伙|汉子|大叔|大哥|老伯|老爷子|老陶|老周|胡茬|胡子|寸头|平头|方颌|宽肩|壮汉|硬汉|老兵|暴徒|匪徒|男医生|斯文男|书生)/.test(text);
    if (explicitFem && !explicitMasc) return 'fem';
    if (explicitMasc && !explicitFem) return 'masc';
    if (/女/.test(text) && !/男/.test(text)) return 'fem';
    if (/男/.test(text) && !/女/.test(text)) return 'masc';
    if (/她/.test(text) && !/他/.test(text)) return 'fem';
    if (/他/.test(text) && !/她/.test(text)) return 'masc';
    if (/林医生|老奶奶|老太太|老妪|婆婆/.test(text)) return 'fem';
    if (/阿七|少年|老爷爷|老村长/.test(text)) return 'masc';
    // 典型无性别标记但强男性倾向的传统废土职业称谓（仅当无任何女性词时生效）
    if (/(?:司机|修理工|机修工|泥瓦匠|瓦匠|木匠|铁匠|电工|工兵|搬运工|保镖|水手|矿工|老窑工)/.test(text) && !/女/.test(text)) {
        return 'masc';
    }
    return null;
}

// 将固定立绘配方转写为自然简洁的中文外貌描述（写入人物档案与 AI 提示词，保证文案与立绘 100% 一致）
export function describeSpriteRecipe(kit, recipe, { includeBody = true } = {}) {
    if (!recipe || !recipe.picks) return '';
    const picks = recipe.picks || {};
    const layers = Array.isArray(kit?.layers) ? kit.layers : [];
    const findPart = (layerId, partId) => {
        if (!partId) return null;
        const layer = layers.find((l) => l.id === layerId);
        return layer?.parts?.find((p) => p.id === partId) || null;
    };
    const basePart = findPart('base', picks.base);
    const baseMeta = baseMetadata(basePart) || BASE_TEMPLATE_META[picks.base];
    const hairPart = findPart('hair', picks.hair);
    const outfitPart = findPart('outfit', picks.outfit);
    const gearPart = findPart('gear', picks.gear);

    const parts = [];
    if (baseMeta?.ageGroup) parts.push(baseMeta.ageGroup);
    if (baseMeta?.faceShape) parts.push(baseMeta.faceShape);
    const skin = skinToneName(recipe.palette?.skin);
    if (skin) parts.push(`${skin}肤色`);

    if (includeBody && recipe.body) {
        const hMap = { short: '身材偏矮', average: '身高中等', tall: '身材高挑' };
        const bMap = { slim: '身形偏瘦', average: '体型匀称', stocky: '体格壮硕' };
        if (hMap[recipe.body.height]) parts.push(hMap[recipe.body.height]);
        if (bMap[recipe.body.build]) parts.push(bMap[recipe.body.build]);
    }

    if (hairPart?.label) {
        const cleanHair = String(hairPart.label).replace(/（[^）]*）/g, '').trim();
        const hex = String(recipe.palette?.hair || '').toLowerCase();
        const colorName = HAIR_COLOR_NAME_MAP[hex] || '';
        parts.push(colorName && !cleanHair.includes(colorName) ? `${colorName}${cleanHair}` : cleanHair);
    }
    if (outfitPart?.label) {
        const cleanOutfit = String(outfitPart.label).replace(/（[^）]*）/g, '').trim();
        parts.push(`身穿${cleanOutfit}`);
    }
    if (gearPart?.label) {
        const cleanGear = String(gearPart.label).replace(/（[^）]*）/g, '').trim();
        parts.push(`佩戴${cleanGear}`);
    }
    return parts.filter(Boolean).join('，');
}

// 融合角色原始外貌简述与固定立绘描述（确保立绘特征写入人物描述且不冗长重复）
export function mergeSpriteDescription(existingAppearance = '', spriteDesc = '') {
    const raw = String(existingAppearance || '').trim();
    const spr = String(spriteDesc || '').trim();
    if (!spr) return raw;
    if (!raw) return spr;
    if (raw.includes(spr)) return raw;
    // 若原始描述已包含 3 个以上立绘关键词段则不重复拼接，否则把立绘视觉特征放在前/后清晰合并
    const sprSegs = spr.split(/[，,、]/).map((s) => s.trim()).filter(Boolean);
    const overlap = sprSegs.filter((seg) => raw.includes(seg)).length;
    if (overlap >= Math.max(3, Math.ceil(sprSegs.length * 0.6))) return raw;
    return `${spr}；${raw}`.slice(0, 260);
}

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
    if (meta?.gender !== 'masc' && bust && BUST_VALUES.has(bust)) out.bust = bust;
    return out;
}

function isLinkedLayer(kit, layer) {
    return layer.hiddenInUi || (layer.id === 'hair_back' && kit.style?.composeMode === 'pixel-locked');
}

// 只替换冲突项，不重抽用户保留的选择、调色或空配饰；返回副本，不改写存档对象。
// 直接合成时按清单优先级兜底，读档时按原种子修复。
export function sanitizeRecipeGender(kit, recipe, explicitGender = null, { firstSafe = false, diagnostics = [] } = {}) {
    if (!recipe?.picks || !Array.isArray(kit?.layers)) return recipe;
    const layerMap = new Map(kit.layers.map((l) => [l.id, l]));
    const baseId = layerMap.has('base') ? 'base' : 'portrait';
    const picks = { ...recipe.picks };
    const staleGear = 'gear' in picks && !layerMap.get('gear')?.parts?.length;
    if (staleGear) delete picks.gear;
    const gender = normalizeSpriteGender(explicitGender) || normalizeSpriteGender(recipe.gender)
        || normalizeSpriteGender(resolvePartGender(selectedPart(layerMap, picks, baseId), baseId));
    if (!gender && !resolvePartRig(selectedPart(layerMap, picks, 'base'))) {
        return staleGear ? { ...recipe, picks } : recipe;
    }
    const rand = createPrng(`${kit.kitId}|${kit.kitVersion}|${recipe.seed ?? 'default-seed'}`);
    function repair(layer, code) {
        const layerId = layer.id;
        const safe = filterPartsForGender(layer.parts, gender, layerId)
            .filter((p) => p.src && checkPartConstraints(layerId, p, picks, layerMap).ok);
        // 隐藏后发应由修复后的前发重新联动，不独立补抽。
        const replacement = isLinkedLayer(kit, layer) ? null : (firstSafe ? safe[0] : weightedPick(safe, rand));
        if (replacement) picks[layerId] = replacement.id;
        diagnostics.push({
            code, layerId, partId: recipe.picks[layerId], replacement: replacement?.id || null,
            message: `图层 ${layerId} 与 ${code === 'rig-mismatch' ? '当前骨架' : gender} 不兼容，${replacement ? `已替换为 ${replacement.id}` : '已移除'}`,
        });
    }

    // 先移除性别错配，再按修复后的素体检查骨架，不能沿用旧素体的 rig。
    const conflicts = new Map();
    for (const layer of kit.layers) {
        const part = selectedPart(layerMap, picks, layer.id);
        // 不把不存在的配饰等误报成性别冲突，交给合成器按缺图策略处理。
        if (!part && layer.id !== baseId && layer.id !== 'outfit' && layer.id !== 'hair') continue;
        if (!picks[layer.id] && !(layer.required && (layer.id === 'hair' || layer.id === baseId))) continue;
        if (isPartCompatibleWithGender(part, gender, layer.id)) continue;
        delete picks[layer.id];
        conflicts.set(layer, recipe.picks[layer.id] ? 'gender-mismatch' : 'required-layer-empty');
    }
    const baseLayer = layerMap.get(baseId);
    if (conflicts.has(baseLayer)) {
        repair(baseLayer, conflicts.get(baseLayer));
        conflicts.delete(baseLayer);
    }
    const baseRig = resolvePartRig(selectedPart(layerMap, picks, 'base'));
    if (baseRig) {
        for (const layer of kit.layers) {
            if (layer.id === 'base' || !picks[layer.id]) continue;
            if (isPartCompatibleWithRig(selectedPart(layerMap, picks, layer.id), baseRig)) continue;
            delete picks[layer.id];
            conflicts.set(layer, 'rig-mismatch');
        }
    }
    for (const [layer, code] of conflicts) repair(layer, code);
    const result = { ...recipe, ...(gender ? { gender } : {}), picks };
    if (gender === 'masc' && recipe.body?.bust) {
        result.body = { ...recipe.body };
        delete result.body.bust;
    }
    return result;
}

// 没有任何性别线索时，双轨套件先等概率选轨；只有一轨或完全无标注的旧外部包不虚构另一轨。
function defaultKitGender(parts, rand, layerId) {
    const genders = new Set();
    for (const part of parts || []) {
        const gender = normalizeSpriteGender(resolvePartGender(part, layerId));
        if (gender) genders.add(gender);
        if (genders.size === 2) return rand() < 0.5 ? 'masc' : 'fem';
    }
    return genders.values().next().value || null;
}

export function rollRecipe(kit, {
    seed = 'default-seed',
    gender = null,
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
    const baseLayerId = layerMap.has('base') ? 'base' : 'portrait';
    const forcedBase = selectedPart(layerMap, overrides, baseLayerId);
    const targetGender = normalizeSpriteGender(gender)
        || normalizeSpriteGender(resolvePartGender(forcedBase, baseLayerId))
        || inferGenderFromText(appearanceText)
        || defaultKitGender(layerMap.get(baseLayerId)?.parts, rand, baseLayerId);

    // 清单按绘制顺序排列，后发等层可能先于素体，分轨套件必须先抽素体。
    const baseLayer = layerMap.get('base');
    const layers = baseLayer !== kit.layers[0] && baseLayer?.parts.some(resolvePartRig)
        ? [baseLayer, ...kit.layers.filter((l) => l !== baseLayer)] : kit.layers;
    for (const layer of layers) {
        if (layer.id === 'gear' && !layer.parts?.length) continue;
        // 隐藏联动层（如 hair_back）由前发 linkedPart 驱动，除非显式传 override 否则不独立乱抽
        if (isLinkedLayer(kit, layer) && overrides?.[layer.id] === undefined) continue;
        const baseRig = resolvePartRig(selectedPart(layerMap, picks, 'base'));
        const parts = filterPartsForRig(filterPartsForGender(layer.parts, targetGender, layer.id), baseRig);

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

        // 2. 年龄与关键词仅在同性候选池内匹配。
        let eligibleParts = parts;
        if (layer.id === 'base') {
            const appAgeText = String(appearanceText || '');
            const isExplicitYoungOrThirties = /(?:十[六七八九]|二十[一二三四五六七八九]?|三十[一二三四五六七八九]?|[123]\d)\s*岁|青年|小伙|姑娘|少女|年轻/.test(appAgeText);
            const isExplicitElder = /(?:五十|六十|七十|[567]\d)\s*岁|老人|老伯|老妪|老年|年长|花甲|苍老|银发|白发/.test(appAgeText);
            if (isExplicitYoungOrThirties && !isExplicitElder) {
                const nonElderPool = eligibleParts.filter((p) => p.id !== 'masc_older' && p.id !== 'fem_elder' && !(p.tags || []).includes('older') && !(p.tags || []).includes('elder'));
                if (nonElderPool.length > 0) eligibleParts = nonElderPool;
            }
        }
        const keywordPool = matchKeywordCandidates(eligibleParts, appearanceText, layer.id);
        let chosen = null;
        for (const kwPart of keywordPool) {
            if (checkPartConstraints(layer.id, kwPart, picks, layerMap).ok) {
                chosen = kwPart;
                break;
            }
        }

        // 3. 种子加权重抽（带性别/脸型智能推荐配套偏置 + maxRetries 上限；兼容外部套件 part.meta.recommended）
        // 配饰层（gear）在角色有明确外貌描述且未提及任何配饰关键词时，不强行随机塞眼镜/护目镜导致与简介冲突。
        if (!chosen && layer.id === 'gear' && !layer.required && String(appearanceText || '').trim() && keywordPool.length === 0) {
            continue;
        }
        if (!chosen && eligibleParts.length) {
            const baseMeta = baseMetadata(selectedPart(layerMap, picks, 'base'));
            const recList = baseMeta?.recommended?.[layer.id]
                || (layer.id === 'hair' ? baseMeta?.recommendedHairs : (layer.id === 'outfit' ? baseMeta?.recommendedOutfits : null));
            const biasFn = (part) => Array.isArray(recList) && recList.includes(part.id) ? 2.6 : 1;
            for (let attempt = 0; attempt < retryCap; attempt += 1) {
                const candidate = weightedPick(eligibleParts, rand, biasFn);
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
        if (isLinkedLayer(kit, layer)) continue;
        const colors = kit.palettes?.[pKey] || [];
        if (colors.length > 0) {
            const appStr = String(appearanceText || '');
            const wantsSilverHair = /(银发|白发|花白|灰发|霜发|老人|老陶)/.test(appStr);
            const isElderBase = picks.base === 'masc_older' || picks.base === 'fem_elder';
            if (layer.id === 'hair' && (isElderBase || wantsSilverHair)) {
                palette[layer.id] = kit.kitId === 'wasteland-v3' ? '#a9b0ba' : '#7f8389';
            } else {
                const pool = layer.id === 'hair'
                    ? colors.filter((c) => String(c || '').toLowerCase() !== '#7f8389')
                    : colors;
                const finalPool = pool.length > 0 ? pool : colors;
                const idx = Math.floor(rand() * finalPool.length) % finalPool.length;
                palette[layer.id] = finalPool[idx];
            }
        }
    }

    const skin = overrides?.skin ?? inferSkinTone(appearanceText);
    if (skin) palette.skin = skin;

    const body = inferBodyMetrics({
        appearanceText,
        basePartId: picks.base || '',
        baseMetaOverride: baseMetadata(selectedPart(layerMap, picks, 'base')),
        overrides: bodyOverrides,
    });

    const recipe = {
        kitId: kit.kitId,
        kitVersion: String(kit.kitVersion),
        seed: String(seed),
        gender: targetGender,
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
