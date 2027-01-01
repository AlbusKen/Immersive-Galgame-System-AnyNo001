// R3 副 API 静默区域与初始营地地形导演（Region Director）：
// - 参考 camp-event-director.js 的 extractDirectorJson 与 secondaryLlm.request 模式；
// - 在后台通过副 API 生成贴合剧情线索、营地缺料与开局地貌的 JSON 提案，并 100% 过 region-compiler.js 防作弊核价；
// - 无副 API / 请求超时 / 返回乱码 / 抛错时静默无缝降级至确定性种子池与关键词编译器，绝不抛错阻塞；
// - 严禁导入 visual / host / core。

import { extractDirectorJson } from './camp-event-director.js';
import {
    CAMP_TERRAIN_CATALOG,
    REGION_TRAITS,
    RING_BUDGET_CONFIG,
    VALID_CAMP_TERRAIN_IDS,
    VALID_REGION_BIOMES,
    VALID_REGION_TRAIT_IDS,
    compileDynamicRegion,
    compileInitialCampTerrain,
    pickProceduralRegionSeed,
} from './region-compiler.js';
import { getAvailableDestinations, getRegionDiscoveryQuota } from './expedition-planner.js';

const REGION_DIRECTOR_STORAGE_KEY = 'igs_surv_region_director_meta_v1';
const DEFAULT_TIMEOUT_MS = 15000;

const VALID_CAMP_TERRAIN_SET = new Set(VALID_CAMP_TERRAIN_IDS);
const TERRAIN_ALIAS_SET = new Set([
    ...VALID_CAMP_TERRAIN_IDS,
    'yard', 'kiln', 'default', 'river', 'farm', 'scrap', 'gate', 'highway', 'wall', 'fortress', 'power', 'electric',
]);

const RESOURCE_LABELS = Object.freeze({
    food: '食物',
    water: '清水',
    wood: '木材',
    scrap: '废铁',
    medicine: '药品',
    fuel: '燃料',
    alloy: '钢材/合金',
    component: '精密零件',
    chemical: '化工原料',
    core_cell: '核电芯',
});

function clampInt(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanText(text, maxLen = 220) {
    return String(text ?? '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function collectExistingRegions(state, existingRegions) {
    const ids = new Set();
    const names = new Set();

    const ingestEntry = (entry) => {
        if (!entry) return;
        if (typeof entry === 'string') {
            const s = entry.trim();
            if (s) {
                ids.add(s);
                names.add(s);
            }
            return;
        }
        if (typeof entry === 'object') {
            const id = String(entry.id || entry.destId || '').trim();
            const name = String(entry.name || entry.title || '').trim();
            if (id) ids.add(id);
            if (name) names.add(name);
        }
    };

    const ingestCollection = (col) => {
        if (!col) return;
        if (Array.isArray(col)) {
            for (const item of col) ingestEntry(item);
        } else if (typeof col === 'object') {
            if (col.byId && typeof col.byId === 'object') {
                for (const item of Object.values(col.byId)) ingestEntry(item);
            } else {
                for (const item of Object.values(col)) ingestEntry(item);
            }
        }
    };

    ingestCollection(existingRegions);
    ingestCollection(state?.regions?.byId || state?.regions);
    ingestCollection(state?.world?.regions);
    ingestCollection(state?.expeditions?.dynamicRegions);
    ingestCollection(state?.expeditions?.destinations);

    return {
        existingIds: [...ids],
        existingNames: [...names],
    };
}

function analyzeResourceShortages(state, ring) {
    const cfg = RING_BUDGET_CONFIG[ring] || RING_BUDGET_CONFIG[1];
    const stock = state?.camp?.resources && typeof state.camp.resources === 'object'
        ? state.camp.resources
        : null;
    if (!stock) return cfg.fallbackResources.slice(0, 3);

    const thresholds = {
        food: 16,
        water: 16,
        wood: 18,
        scrap: 16,
        medicine: 6,
        fuel: 8,
        alloy: 8,
        component: 8,
        chemical: 6,
        core_cell: 3,
    };

    return [...cfg.allowedResources]
        .map((res) => {
            const cur = Number(stock[res]);
            const qty = Number.isFinite(cur) ? cur : 0;
            const target = thresholds[res] || 10;
            return { res, ratio: qty / target, qty };
        })
        .sort((a, b) => a.ratio - b.ratio || a.qty - b.qty)
        .slice(0, 3)
        .map((x) => x.res);
}

export function buildRegionPromptMessages({
    state = null,
    ring = 1,
    clueText = '',
    existingNames = [],
    shortageResources = [],
} = {}) {
    const targetRing = clampInt(ring, 1, 3, 1);
    const cfg = RING_BUDGET_CONFIG[targetRing];
    const campName = cleanText(state?.camp?.name || '末日避难所', 40);
    const day = clampInt(state?.clock?.day, 1, 9999, 1);
    const traitListText = VALID_REGION_TRAIT_IDS
        .map((tid) => `${tid}(${REGION_TRAITS[tid].name}:${REGION_TRAITS[tid].effectSummary})`)
        .join(' / ');
    const shortageLine = (shortageResources.length ? shortageResources : cfg.fallbackResources.slice(0, 3))
        .map((r) => `${r}(${RESOURCE_LABELS[r] || r})`)
        .join('、');

    const systemPrompt = [
        '你是硬核废土生存策略游戏的「探索区域导演」。请设计一个尚未探索的新废土区域 JSON 提案。',
        '强硬规则：',
        '1. ring、danger 与 travelSlots 必须遵守本次目标环约束。',
        `2. biome 必须取自白名单：${VALID_REGION_BIOMES.join(' / ')}。`,
        `3. traitIds 选 1~2 个玩法特质（严禁同时选 ambush_chokepoint 与 quiet_scavenge）：${traitListText}。`,
        '4. focusResources 选 2~3 个本环允许的资源倾向（不要虚构 lootTable 数值，数值由引擎确定性核价）。',
        '5. 严禁与已有区域重名，严禁夹带 XML 标签或数值括号，直接输出紧凑合法的 JSON 对象，不要解释文字。',
        '输出 JSON 模板：',
        '{"name":"12字内具象地名","biome":"urban_ruin","danger":"low","travelSlots":1,"description":"60~120字废土现场感描写","rumor":"30~70字拾荒传闻或线索","landmarks":["地标1","地标2","地标3"],"factionPresence":"盘踞势力或危险源","traitIds":["quiet_scavenge"],"focusResources":["scrap","food","water"]}',
    ].join('\n');

    const userPrompt = [
        `当前进度：第 ${day} 天｜据点「${campName}」｜目标探索环：Ring ${targetRing}（${cfg.label}）`,
        `ring 固定为 ${targetRing}；danger 必须取自：${cfg.allowedDangers.join(' / ')}；travelSlots 取 ${cfg.travelSlotsMin}~${cfg.travelSlotsMax}。`,
        `本环允许的资源倾向：${cfg.allowedResources.join(' / ')}。`,
        `营地当前缺料倾向：${shortageLine}`,
        clueText ? `本次触发线索/剧情背景：${cleanText(clueText, 200)}` : '本次触发背景：外围侦察队发现了新的未探索信号与废墟坐标。',
        existingNames.length ? `已发现区域（严禁重名或高度雷同）：${existingNames.slice(-16).join('、')}` : '',
        '请生成 1 个风格鲜明、紧扣线索与缺料倾向的新区域 JSON。',
    ].filter(Boolean).join('\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

export function buildInitialTerrainPromptMessages({
    campName = '',
    terrainDesc = '',
    storyExcerpt = '',
} = {}) {
    const catalogLines = VALID_CAMP_TERRAIN_IDS.map((id) => {
        const def = CAMP_TERRAIN_CATALOG[id];
        return `- ${id}（${def.name}）：${def.traits.join('、')}`;
    });

    const systemPrompt = [
        '你是硬核废土生存游戏的「初始营地地形勘测导演」。',
        '请根据玩家开局故事与据点描述，从以下 7 套固定 2.5D 地形中选择最贴切的一套，并提炼简明扼要的地形勘测摘要：',
        ...catalogLines,
        '强硬规则：',
        `1. terrainId 必须严格取自：${VALID_CAMP_TERRAIN_IDS.join(' / ')}。`,
        '2. summary 写 20~90 字贴合当前据点故事的地貌概述，不要夹带系统标签或数值公式。',
        '3. features 可选提供 0~2 个 6 字以内据点特色短词。',
        '4. 直接输出严格合法的紧凑 JSON 对象，不要输出任何额外解释。',
        '输出 JSON 模板：{"terrainId":"riverbank","summary":"据点背靠浅滩活水与残破防洪堤，取水便利且视野开阔。","features":["活水浅滩","高堤视野"]}',
    ].join('\n');

    const userPrompt = [
        campName ? `据点名称：${cleanText(campName, 48)}` : '据点名称：未命名初始避难所',
        terrainDesc ? `地形描述：${cleanText(terrainDesc, 200)}` : '',
        storyExcerpt ? `开局剧情摘录：${cleanText(storyExcerpt, 320)}` : '',
        '请输出最匹配的初始营地地形 JSON。',
    ].filter(Boolean).join('\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

async function requestSecondaryWithTimeout(secondaryLlm, messages, { recall, presetName = '', leaseKey = 'region-director', timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    const controller = new AbortController();
    const reqPromise = Promise.resolve().then(() => secondaryLlm.request({ messages, recall }, {
        signal: controller.signal,
        presetName,
        leaseKey,
    }));

    const limit = clampInt(timeoutMs, 50, 60000, DEFAULT_TIMEOUT_MS);
    let timer = null;
    try {
        const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('region-director-timeout')), limit);
        });
        return await Promise.race([reqPromise, timeoutPromise]);
    } finally {
        if (timer !== null) clearTimeout(timer);
        controller.abort();
    }
}

function extractRawResponseText(res) {
    if (res && typeof res === 'object' && res.ok === false) {
        return { ok: false, reason: String(res.reason || res.message || 'llm-failed'), text: '' };
    }
    const text = String(typeof res === 'string' ? res : (res?.text || res?.content || '')).trim();
    if (!text) return { ok: false, reason: 'llm-empty', text: '' };
    return { ok: true, reason: '', text };
}

/**
 * 创建 AI 模块化三环探索区域 + 初始营地 7 地形副 API 导演
 * @param {object} options { secondaryLlm, storage, getPresetName, timeoutMs }
 */
export function createRegionDirector({
    secondaryLlm = null,
    storage = null,
    getPresetName = () => '',
    timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
    let generatedRegions = 0;
    let generatedTerrains = 0;
    let fallbackCount = 0;
    let lastError = '';

    function persistMeta(extra = {}) {
        if (!storage || typeof storage.setItem !== 'function') return;
        try {
            storage.setItem(REGION_DIRECTOR_STORAGE_KEY, JSON.stringify({
                v: 1,
                generatedRegions,
                generatedTerrains,
                fallbackCount,
                lastError,
                updatedAt: Date.now(),
                ...extra,
            }));
        } catch { /* ignore storage quota/privacy failures */ }
    }

    function resolvePresetName() {
        if (typeof getPresetName !== 'function') return '';
        try { return String(getPresetName() || '').trim(); }
        catch { return ''; }
    }

    /**
     * 生成单个符合三环预算与防作弊铁律的新探索区域候选
     * 离线或任何副 API 异常均静默降级至确定性种子池，永不抛错。
     */
    async function generateRegionCandidate({
        state = null,
        config = null,
        free = false,
        source = '',
        ring = 1,
        clueText = '',
        existingRegions = [],
        seed = '',
        era = null,
        discoveredDay = null,
    } = {}) {
        const targetRing = clampInt(ring, 1, 3, 1);
        const destinations = getAvailableDestinations(state, config);
        const known = Array.isArray(existingRegions) ? existingRegions : Object.values(existingRegions?.byId || existingRegions || {});
        const quota = getRegionDiscoveryQuota(state, config, targetRing, {
            destinations, existingRegions: known, free: free === true || source === 'quest',
        });
        if (!quota.canDiscover) return { ok: false, reason: quota.reason };
        const discoveryOp = region => ({ v: 1, op: 'region-discover', region,
            ...(source === 'quest' ? { source } : free === true ? { free } : {}),
        });
        const day = clampInt(discoveredDay ?? state?.clock?.day, 1, 9999, 1);
        const resolvedEra = clampInt(era ?? state?.camp?.era, 1, 4, Math.min(4, targetRing));
        const { existingIds, existingNames } = collectExistingRegions(state, [...destinations, ...known]);
        const effectiveSeed = String(seed || `${state?.meta?.seed || state?.seed || 'offline'}|d${day}|r${targetRing}|${cleanText(clueText, 64)}|n${existingIds.length}`);
        const shortageResources = analyzeResourceShortages(state, targetRing);

        let fallbackReason = '';

        if (secondaryLlm && typeof secondaryLlm.request === 'function') {
            try {
                const messages = buildRegionPromptMessages({
                    state,
                    ring: targetRing,
                    clueText,
                    existingNames,
                    shortageResources,
                });
                const res = await requestSecondaryWithTimeout(secondaryLlm, messages, {
                    presetName: resolvePresetName(),
                    recall: {
                        state, entities: [state?.camp?.name, ...shortageResources.map(id => RESOURCE_LABELS[id] || id)],
                        query: [state?.camp?.name, `第${targetRing}环`, clueText, ...shortageResources].filter(Boolean).join(' '),
                    },
                    leaseKey: 'survival-region-director',
                    timeoutMs,
                });
                const extracted = extractRawResponseText(res);
                if (!extracted.ok) {
                    fallbackReason = extracted.reason;
                } else {
                    const parsed = extractDirectorJson(extracted.text);
                    const candidate = (parsed && typeof parsed === 'object' && parsed.region && typeof parsed.region === 'object')
                        ? parsed.region
                        : parsed;
                    const cleanName = cleanText(candidate?.name || '', 40);
                    if (candidate && typeof candidate === 'object' && cleanName.length >= 2 && !existingNames.includes(cleanName)) {
                        const region = compileDynamicRegion(candidate, {
                            ring: targetRing,
                            era: resolvedEra,
                            seed: effectiveSeed,
                            existingIds,
                            existingNames,
                            source: 'ai',
                            discoveredDay: day,
                        });
                        generatedRegions += 1;
                        lastError = '';
                        persistMeta({ lastRegionId: region.id });
                        return {
                            ok: true,
                            region,
                            source: 'ai',
                            fallback: false,
                            op: discoveryOp(region),
                        };
                    }
                    fallbackReason = 'invalid-region-json';
                }
            } catch (err) {
                fallbackReason = String(err?.message || err || 'region-director-threw');
            }
        } else {
            fallbackReason = 'secondary-llm-unavailable';
        }

        // 离线或副 API 失败：无缝静默降级至 21 种子确定性生成器 + 三环防作弊核价编译器
        const seedProposal = pickProceduralRegionSeed({
            ring: targetRing,
            discoveredCount: quota.discoveredCount,
            seed: effectiveSeed,
            existingIds,
            existingNames,
        });
        if (!seedProposal) return { ok: false, reason: 'region-seeds-exhausted' };
        const region = compileDynamicRegion(seedProposal, {
            ring: targetRing,
            era: resolvedEra,
            seed: effectiveSeed,
            existingIds,
            existingNames,
            source: 'procedural',
            discoveredDay: day,
        });
        generatedRegions += 1;
        fallbackCount += 1;
        lastError = fallbackReason;
        persistMeta({ lastRegionId: region.id });

        return {
            ok: true,
            region,
            source: 'procedural',
            fallback: true,
            fallbackReason,
            op: discoveryOp(region),
        };
    }

    /**
     * 生成/提炼初始营地 7 大 2.5D 双态地形方案
     * 离线或任何副 API 异常均静默降级至 compileInitialCampTerrain，永不抛错。
     */
    async function generateInitialTerrain({
        state,
        campName = '',
        terrainDesc = '',
        storyExcerpt = '',
        seed = '',
    } = {}) {
        const baseInput = { campName, terrainDesc, storyExcerpt };
        let fallbackReason = '';

        if (secondaryLlm && typeof secondaryLlm.request === 'function') {
            try {
                const messages = buildInitialTerrainPromptMessages(baseInput);
                const res = await requestSecondaryWithTimeout(secondaryLlm, messages, {
                    presetName: resolvePresetName(),
                    recall: { state, entities: [campName],
                        query: [campName || '未命名初始避难所', terrainDesc, storyExcerpt].filter(Boolean).join(' ') },
                    leaseKey: 'survival-initial-terrain-director',
                    timeoutMs,
                });
                const extracted = extractRawResponseText(res);
                if (!extracted.ok) {
                    fallbackReason = extracted.reason;
                } else {
                    const parsed = extractDirectorJson(extracted.text);
                    const candidate = (parsed && typeof parsed === 'object' && parsed.terrain && typeof parsed.terrain === 'object')
                        ? parsed.terrain
                        : parsed;
                    const rawTid = String(candidate?.terrainId || candidate?.biome || '').trim().toLowerCase();
                    if (candidate && typeof candidate === 'object' && (VALID_CAMP_TERRAIN_SET.has(rawTid) || TERRAIN_ALIAS_SET.has(rawTid))) {
                        const terrain = compileInitialCampTerrain(
                            {
                                ...baseInput,
                                terrainId: rawTid,
                                summary: candidate.summary,
                                features: candidate.features,
                            },
                            { seed },
                        );
                        generatedTerrains += 1;
                        lastError = '';
                        persistMeta({ lastTerrainId: terrain.terrainId });
                        return {
                            ok: true,
                            terrain,
                            terrainId: terrain.terrainId,
                            source: 'ai',
                            fallback: false,
                        };
                    }
                    fallbackReason = 'invalid-terrain-json';
                }
            } catch (err) {
                fallbackReason = String(err?.message || err || 'terrain-director-threw');
            }
        } else {
            fallbackReason = 'secondary-llm-unavailable';
        }

        const terrain = compileInitialCampTerrain(baseInput, { seed });
        generatedTerrains += 1;
        fallbackCount += 1;
        lastError = fallbackReason;
        persistMeta({ lastTerrainId: terrain.terrainId });

        return {
            ok: true,
            terrain,
            terrainId: terrain.terrainId,
            source: 'procedural',
            fallback: true,
            fallbackReason,
        };
    }

    function getStatus() {
        return {
            hasSecondaryLlm: Boolean(secondaryLlm && typeof secondaryLlm.request === 'function'),
            generatedRegions,
            generatedTerrains,
            fallbackCount,
            lastError,
        };
    }

    return {
        generateRegionCandidate,
        generateInitialTerrain,
        getStatus,
    };
}
