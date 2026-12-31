// AI 静默事件导演（Event Director）：
// - 每隔数日（或缓冲池余量不足时），在后台通过副 API（secondaryLlm.request，独立 leaseKey）
//   结合当前营地状态与混合记忆召回的高显著度纪要，静默预生成 2~3 个结构化动态事件存入作用域缓冲池；
// - 玩家跨日后在 2.5D 地图点击事件气泡时 0ms 秒开、点选抉择 0ms 秒结，并支持升级进主线深演；
// - 四道工程护栏：
//   1. 前置条件校验（NPC 是否仍在营且未外出、未过期、不重题），绝不穿帮；
//   2. 严格白名单 + 数值硬钳位 + 至少 1 个零消耗保底选项，绝不破坏平衡或死锁；
//   3. 缓冲池按 sessionId|branchId 隔离存 localStorage（零物理楼层写入），派发落盘走 event-spawn op 保障回退确定性；
//   4. 节流冷却 + 单在途防重入 + 可随时开关，解析失败静默降级回原生静态模板。
// - 严禁导入 visual / host / core。

import { extractAcuChroniclesFromTables, recallCampMemories } from './camp-chronicles.js';
import { getWeatherForDay } from './grid-thermal-engine.js';
import { activeSquadIds, formatPrivateIntrigue, isDetained } from './camp-intrigue-engine.js';
import { buildCallbackEvent, planEventCallback } from './camp-events.js';

const DIRECTOR_STORAGE_PREFIX = 'igs_surv_event_director_v1:';
const DIRECTOR_ENABLED_KEY = 'igs_surv_event_director_enabled_v1';
const MAX_PERSISTED_BYTES = 48000;
export const ALLOWED_DIRECTOR_RESOURCES = Object.freeze([
    'food', 'water', 'wood', 'scrap', 'medicine', 'power',
    'fuel', 'ration', 'alloy', 'component', 'chemical', 'core_cell', 'scrip',
]);
const ALLOWED_RESOURCES = new Set(ALLOWED_DIRECTOR_RESOURCES);
const ALLOWED_CRAFT_ITEMS = new Set(['frag_grenade', 'caltrops', 'stim_shot', 'smoke_bomb']);
const ALLOWED_KINDS = new Set(['urgent', 'anomaly', 'npc_visit']);

const ZEITGEIST_LABELS = Object.freeze({
    iron_curtain: '重工铁幕派',
    oasis_symbiosis: '绿洲共生派',
    nomad_warband: '流浪战团派',
});

const ANCHOR_PRESETS = Object.freeze({
    core: { anchorType: 'lot', anchorId: 'lot-core', xPct: 50, yPct: 48 },
    water: { anchorType: 'map', anchorId: null, xPct: 32, yPct: 58 },
    medical: { anchorType: 'map', anchorId: null, xPct: 68, yPct: 56 },
    workshop: { anchorType: 'map', anchorId: null, xPct: 36, yPct: 36 },
    perimeter: { anchorType: 'map', anchorId: null, xPct: 58, yPct: 24 },
    gate: { anchorType: 'map', anchorId: null, xPct: 48, yPct: 76 },
});

function narrativeText(value) {
    return String(value ?? '').replace(/伏笔|回调|权重|震慑值|seed|echo:[\w:-]+/gi, '');
}

function cleanText(text, maxLen = 280) {
    return String(text ?? '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function clampInt(val, min, max, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function listPresentNpcs(state) {
    const outIds = activeSquadIds(state);
    return Object.values(state?.survivors?.byId || {}).filter(
        (s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild') && !outIds.has(s.id) && !isDetained(state.camp, s.id),
    );
}

// 从副 API 原始文本中容错提取 JSON 对象（自动剥离 <thought>、Markdown 代码围栏与前后杂文）
export function extractDirectorJson(rawText) {
    let text = String(rawText ?? '').trim();
    if (!text) return null;
    text = text.replace(/<thought>[\s\S]*?<\/thought>/gi, '').trim();
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
        text = fence[1].trim();
    }
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace < 0 || lastBrace <= firstBrace) return null;
    const candidate = text.slice(firstBrace, lastBrace + 1);
    try {
        return JSON.parse(candidate);
    } catch {
        // 兼容常见尾随逗号
        try {
            return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'));
        } catch {
            return null;
        }
    }
}

function sanitizeResourceMap(raw, { min = -5, max = 8, maxKeys = 3, positiveOnly = false } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    let count = 0;
    for (const [rawKey, rawVal] of Object.entries(raw)) {
        if (count >= maxKeys) break;
        const key = rawKey === 'meds' ? 'medicine' : String(rawKey || '').trim().toLowerCase();
        if (!ALLOWED_RESOURCES.has(key)) continue;
        const val = clampInt(rawVal, positiveOnly ? 0 : min, max, 0);
        if (val === 0) continue;
        out[key] = val;
        count += 1;
    }
    return out;
}

function sanitizeChoice(rawChoice, idx, { hasNpc = false } = {}) {
    if (!rawChoice || typeof rawChoice !== 'object') return null;
    const label = cleanText(rawChoice.label, 24);
    if (!label) return null;
    const id = cleanText(rawChoice.id || `c${idx + 1}`, 32).replace(/[^a-zA-Z0-9_-]/g, '') || `c${idx + 1}`;
    const desc = cleanText(rawChoice.desc, 72) || '立即按此方案处置';
    const rawOutcome = cleanText(rawChoice.outcomeText || rawChoice.resultText || rawChoice.desc, 180);
    // 剥离模型偶发附带的尾部数值括号（如“（药品+2、士气+4）”），保持纯叙事文案，数值由结算标签统一展示
    const outcomeText = rawOutcome.replace(/[（(][^）)]*[+\-＋－]\d+[^）)]*[）)]\s*$/g, '').trim() || rawOutcome;
    const cost = sanitizeResourceMap(rawChoice.cost, { min: 0, max: 6, maxKeys: 2, positiveOnly: true });

    const rawEff = rawChoice.effects && typeof rawChoice.effects === 'object' ? rawChoice.effects : {};
    const resources = sanitizeResourceMap(rawEff.resources, { min: -5, max: 8, maxKeys: 3 });
    const morale = clampInt(rawEff.morale, -6, 8, 0);
    const favorDelta = hasNpc ? clampInt(rawEff.favorDelta, -10, 12, 0) : 0;
    const allMemberFavorDelta = clampInt(rawEff.allMemberFavorDelta, -4, 6, 0);
    const raidWeaken = clampInt(rawEff.raidWeaken, 0, 5, 0);
    const rawCraft = String(rawEff.craftItem || '').trim().toLowerCase();
    const craftItem = ALLOWED_CRAFT_ITEMS.has(rawCraft) ? rawCraft : '';

    const effects = {};
    if (Object.keys(resources).length) effects.resources = resources;
    if (morale !== 0) effects.morale = morale;
    if (favorDelta !== 0) effects.favorDelta = favorDelta;
    if (allMemberFavorDelta !== 0) effects.allMemberFavorDelta = allMemberFavorDelta;
    if (raidWeaken > 0) effects.raidWeaken = raidWeaken;
    if (craftItem) effects.craftItem = craftItem;

    // 支持属性过判定抉择（部分线索/高回报选项需过属性判定）
    let check = null;
    if (rawChoice.check && typeof rawChoice.check === 'object') {
        const rawStat = String(rawChoice.check.stat || '').trim().toLowerCase();
        const validStat = ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(rawStat) ? rawStat : 'wis';
        const failRes = sanitizeResourceMap(rawChoice.check.failEffects?.resources, { min: -4, max: 2, maxKeys: 2 });
        const failMorale = clampInt(rawChoice.check.failEffects?.morale, -4, 2, -1);
        const failEffects = {};
        if (Object.keys(failRes).length) failEffects.resources = failRes;
        if (failMorale !== 0) failEffects.morale = failMorale;
        check = {
            stat: validStat,
            dc: clampInt(rawChoice.check.dc, 10, 15, 12),
            grantsThreatClue: Boolean(rawChoice.check.grantsThreatClue),
            ...(cleanText(rawChoice.check.clueText, 96) ? { clueText: cleanText(rawChoice.check.clueText, 96) } : {}),
            failOutcomeText: cleanText(rawChoice.check.failOutcomeText || '一时没能拿捏准火候，这次试探无功而返。', 160),
            failEffects,
        };
    }

    return {
        id,
        label,
        desc,
        outcomeText,
        cost,
        effects,
        ...(check ? { check } : {}),
    };
}

// 严格清洗并钳位单条 AI 预生成事件，绑定真实在营 NPC 与前置防穿帮条件
export function sanitizeDirectorEvent(raw, state, { generatedDay = 1, index = 0 } = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanText(raw.title, 44);
    const storyLead = cleanText(raw.storyLead || raw.story || raw.narrative || raw.summary, 320);
    const summary = cleanText(raw.summary || storyLead, 140);
    if (!title || storyLead.length < 16) return null;

    const rawKind = String(raw.kind || 'anomaly').trim().toLowerCase();
    let kind = ALLOWED_KINDS.has(rawKind) ? rawKind : 'anomaly';

    // 校验 NPC 必须严格存在于当前在营人员中，防编造空气人或穿帮
    const presentNpcs = listPresentNpcs(state);
    const wantedNpc = cleanText(raw.npcName || raw.npc || '', 32);
    const matchedNpc = wantedNpc
        ? presentNpcs.find((s) => s.name === wantedNpc || s.id === wantedNpc || (s.name && wantedNpc.includes(s.name)))
        : null;

    if (kind === 'npc_visit' && !matchedNpc) {
        kind = 'anomaly';
    }

    const npcId = matchedNpc ? matchedNpc.id : null;
    const npcName = matchedNpc ? (matchedNpc.name || matchedNpc.id) : '';
    const hasNpc = Boolean(npcId);

    const anchorHint = String(raw.anchorHint || (hasNpc ? 'npc' : 'perimeter')).trim().toLowerCase();
    let anchorType = 'map';
    let anchorId = null;
    let xPct = 52;
    let yPct = 36;
    if (hasNpc && (anchorHint === 'npc' || kind === 'npc_visit')) {
        anchorType = 'npc';
        anchorId = npcId;
        xPct = 50;
        yPct = 45;
    } else {
        const preset = ANCHOR_PRESETS[anchorHint] || ANCHOR_PRESETS[kind === 'urgent' ? 'perimeter' : 'core'];
        anchorType = preset.anchorType;
        anchorId = preset.anchorId;
        xPct = preset.xPct;
        yPct = preset.yPct;
    }

    const rawChoices = Array.isArray(raw.choices) ? raw.choices : [];
    const choices = [];
    const seenChoiceIds = new Set();
    for (let i = 0; i < rawChoices.length && choices.length < 3; i += 1) {
        const sanitized = sanitizeChoice(rawChoices[i], i, { hasNpc });
        if (!sanitized) continue;
        let cid = sanitized.id;
        if (seenChoiceIds.has(cid)) cid = `c${choices.length + 1}`;
        seenChoiceIds.add(cid);
        choices.push({ ...sanitized, id: cid });
    }
    if (choices.length < 2) return null;

    // 强制保底至少 1 个零资源消耗选项，绝不把玩家卡死在“全点不动”
    const hasFreeChoice = choices.some((c) => !c.cost || Object.keys(c.cost).length === 0);
    if (!hasFreeChoice) {
        choices[choices.length - 1] = {
            ...choices[choices.length - 1],
            cost: {},
        };
    }

    const validSpan = clampInt(raw.validDays, 2, 7, 5);
    const badgeLabel = cleanText(raw.badgeLabel || title, 18);
    const memoryHook = cleanText(raw.memoryHook || raw.hook || '', 64);

    // 忽略后果：npc_visit 严格零惩罚，anomaly 温和，urgent 限幅
    const onIgnoreNote = cleanText(
        raw.onIgnoreNote || raw.onIgnore?.note || (kind === 'npc_visit' ? `${npcName || '同伴'}见你忙碌，便笑着改日再聊。` : `暂未处置「${title}」，营地气氛略显紧绷。`),
        100,
    );
    const onIgnore = kind === 'npc_visit'
        ? { favorDelta: 0, morale: 0, resources: null, note: onIgnoreNote }
        : (kind === 'anomaly'
            ? { favorDelta: 0, morale: -1, resources: null, note: onIgnoreNote }
            : { favorDelta: 0, morale: -3, resources: null, note: onIgnoreNote });

    const uid = `ev_ai_d${generatedDay}_${Date.now().toString(36).slice(-4)}_${index + 1}`;
    return {
        id: uid,
        code: 'ai_director',
        aiGenerated: true,
        kind,
        badgeLabel,
        title,
        summary,
        storyLead,
        memoryHook,
        anchorType,
        anchorId,
        npcId,
        npcName,
        xPct,
        yPct,
        choices,
        onIgnore,
        generatedDay,
        preconditions: {
            requiredInCampIds: npcId ? [npcId] : [],
            minDay: generatedDay,
            maxDay: generatedDay + validSpan,
        },
    };
}

// 派发前实时前置条件校验：防止状态漂移（NPC 已外出/离队/过期/重题）造成穿帮
export function evaluateDirectorEventPreconditions(ev, state) {
    if (!ev || !state || !state.camp) return { ok: false, reason: 'invalid-state', drop: true };
    const currentDay = Number(state.clock?.day) || 1;
    const pre = ev.preconditions || {};
    if (ev.continuationType) {
        if (ev.generatedDay > currentDay) return { ok: false, reason: 'not-due', drop: false };
        const plan = planEventCallback(state, currentDay, { refine: true });
        if (!plan || plan.id !== ev.memoryHook || plan.type !== ev.continuationType || ev.generatedDay !== currentDay
            || ev.visitorName !== plan.visitorName || ev.originEventId !== plan.eventId || ev.originSummary !== plan.summary) {
            return { ok: false, reason: 'expired', drop: true };
        }
    }
    if (Number.isFinite(Number(pre.maxDay)) && currentDay > Number(pre.maxDay)) {
        return { ok: false, reason: 'expired', drop: true };
    }
    const outIds = activeSquadIds(state);
    const byId = state.survivors?.byId || {};
    for (const reqId of Array.isArray(pre.requiredInCampIds) ? pre.requiredInCampIds : []) {
        const s = byId[reqId];
        if (!s || (s.status !== 'member' && s.status !== 'wild')) {
            return { ok: false, reason: 'npc-missing-or-hostile', drop: true };
        }
        if (isDetained(state.camp, reqId)) return { ok: false, reason: 'member-detained', drop: false };
        if (outIds.has(reqId)) {
            // 仅暂时外出探险 -> 延后不丢弃
            return { ok: false, reason: 'npc-away-on-expedition', drop: false };
        }
    }
    // 防止与当前地图上已有的活跃事件标题重复
    for (const activeEv of Object.values(state.events?.byId || {})) {
        if (activeEv && activeEv.status === 'active' && activeEv.title === ev.title) {
            return { ok: false, reason: 'duplicate-active-title', drop: true };
        }
    }
    return { ok: true, reason: 'ready', drop: false };
}

function buildDirectorV2ContextLines(state, day) {
    const lines = [];
    const camp = state?.camp || {};

    // 1. 已入库/已建成的自定义设施（含供电与噪音概况）
    const customRegMap = state?.customRegistry?.buildings && typeof state.customRegistry.buildings === 'object'
        ? state.customRegistry.buildings
        : {};
    const builtCustom = [];
    const builtCustomIds = new Set();
    for (const lot of Object.values(camp.lots || {})) {
        const b = lot?.building;
        if (!b) continue;
        const reg = customRegMap[b.buildingId] || (b.customBlueprintId ? customRegMap[b.customBlueprintId] : null);
        if (reg || b.isCustom) {
            const name = reg?.name || b.name || b.buildingId;
            const powerNote = lot.powerEnabled === false ? '已断电' : (camp.grid?.overloaded ? '供电紧张' : '运行中');
            const noiseVal = Number(reg?.noise ?? b.noise ?? 0) || 0;
            const noiseNote = noiseVal > 0 ? `、噪音${noiseVal}` : '';
            builtCustom.push(`「${name}」Lv.${b.level || 1}(${powerNote}${noiseNote})`);
            builtCustomIds.add(b.buildingId);
            if (b.customBlueprintId) builtCustomIds.add(b.customBlueprintId);
        }
    }
    const extraCustomList = Array.isArray(camp.customFacilities) ? camp.customFacilities : [];
    for (const item of extraCustomList) {
        const name = typeof item === 'string' ? item : item?.name;
        if (name && !builtCustom.some((s) => s.includes(name))) {
            builtCustom.push(`「${name}」`);
        }
    }
    const registeredUnbuilt = Object.values(customRegMap)
        .filter((reg) => reg && reg.id && !builtCustomIds.has(reg.id) && reg.name)
        .map((reg) => `「${reg.name}」`);
    if (builtCustom.length || registeredUnbuilt.length) {
        const parts = [];
        if (builtCustom.length) parts.push(`已建成：${builtCustom.slice(0, 6).join('、')}`);
        if (registeredUnbuilt.length) parts.push(`蓝图库待建：${registeredUnbuilt.slice(0, 4).join('、')}`);
        lines.push(`自定义设施：${parts.join('｜')}`);
    }

    // 2. 电网过载/停电、4 季气候与营地噪音级别
    const envParts = [];
    const grid = camp.grid || state?.grid || null;
    if (grid && typeof grid === 'object') {
        const cap = Number(grid.capacityKw);
        const load = Number(grid.loadKw);
        const status = grid.blackout
            ? '全网停电'
            : (grid.overloaded ? '电网过载跳闸风险' : '供电稳定');
        const kwInfo = Number.isFinite(cap) || Number.isFinite(load)
            ? `${Number.isFinite(cap) ? cap : 0}kW/${Number.isFinite(load) ? load : 0}kW `
            : '';
        envParts.push(`电网 ${kwInfo}(${status})`);
    }
    const explicitWeather = state?.weather || camp.weather || state?.climate || null;
    const seasonInfo = explicitWeather && typeof explicitWeather === 'object'
        ? explicitWeather
        : (typeof explicitWeather === 'string'
            ? { id: explicitWeather, name: explicitWeather }
            : getWeatherForDay(day));
    const hasExplicitWeather = Boolean(explicitWeather);
    if (seasonInfo && (hasExplicitWeather || (seasonInfo.id && seasonInfo.id !== 'ash_mist'))) {
        const seasonLabel = seasonInfo.name || seasonInfo.shortLabel || seasonInfo.id;
        const tempStr = Number.isFinite(Number(seasonInfo.ambientTemp)) ? ` ${seasonInfo.ambientTemp}℃` : '';
        envParts.push(`气候：${seasonLabel}${tempStr}`);
    }
    const rawNoise = camp.noise ?? state?.noise ?? null;
    if (rawNoise != null) {
        const noiseLevel = typeof rawNoise === 'object' ? Number(rawNoise.noiseLevel ?? rawNoise.level ?? 0) : Number(rawNoise);
        const noiseLabel = (typeof rawNoise === 'object' && rawNoise.label)
            ? rawNoise.label
            : (noiseLevel >= 60 ? '轰鸣震耳' : (noiseLevel >= 35 ? '工业喧嚣' : (noiseLevel >= 15 ? '微有动静' : '静默隐蔽')));
        if (Number.isFinite(noiseLevel)) {
            envParts.push(`营地噪音：${Math.round(noiseLevel)}（${noiseLabel}）`);
        }
    }
    if (envParts.length) {
        lines.push(`能源与环境：${envParts.join('｜')}`);
    }

    // 3. 思潮路线、外部聚落声望、前哨站与奇迹工程进度
    const macroParts = [];
    const rawZeit = state?.tech?.zeitgeist ?? state?.zeitgeist ?? camp.zeitgeist ?? state?.ideology ?? null;
    if (rawZeit) {
        const zKey = typeof rawZeit === 'object' ? (rawZeit.id || rawZeit.name || '') : String(rawZeit);
        const zLabel = (typeof rawZeit === 'object' && (rawZeit.name || rawZeit.label))
            || ZEITGEIST_LABELS[zKey]
            || zKey;
        if (zLabel) macroParts.push(`思潮路线：${zLabel}`);
    }
    const rawSettlements = state?.diplomacy?.settlements || state?.settlements?.byId || state?.factions?.byId || state?.regional?.settlements || null;
    const settlementItems = Array.isArray(rawSettlements)
        ? rawSettlements
        : (rawSettlements && typeof rawSettlements === 'object' ? Object.values(rawSettlements) : []);
    if (settlementItems.length) {
        const repText = settlementItems
            .filter((s) => s && (s.name || s.id))
            .slice(0, 4)
            .map((s) => `${s.name || s.id}(声望${s.reputation ?? s.rep ?? s.standing ?? 0}${s.tier ? `/${s.tier}` : ''})`)
            .join('、');
        if (repText) macroParts.push(`聚落外交：${repText}`);
    }
    const rawOutposts = state?.outposts?.byId || state?.regional?.outposts || camp.outposts || state?.outposts || null;
    const outpostItems = Array.isArray(rawOutposts)
        ? rawOutposts
        : (rawOutposts && typeof rawOutposts === 'object' ? Object.values(rawOutposts) : []);
    const activeOutposts = outpostItems.filter((o) => o && o.status !== 'abandoned' && (o.name || o.id));
    if (activeOutposts.length) {
        macroParts.push(`前哨站(${activeOutposts.length})：${activeOutposts.slice(0, 3).map((o) => o.name || o.id).join('、')}`);
    }
    const rawMega = state?.megaproject || camp.megaproject || (Array.isArray(state?.megaprojects) ? state.megaprojects.find((m) => m && m.status !== 'locked') : null) || null;
    if (rawMega && typeof rawMega === 'object' && (rawMega.name || rawMega.title || rawMega.id)) {
        const megaName = rawMega.name || rawMega.title || rawMega.id;
        const stageText = rawMega.stage != null
            ? `第${rawMega.stage}${rawMega.maxStage ? `/${rawMega.maxStage}` : ''}阶段`
            : (rawMega.progress != null ? `${Math.round(Number(rawMega.progress))}%` : '筹备中');
        macroParts.push(`奇迹工程：「${megaName}」(${stageText})`);
    }
    if (macroParts.length) {
        lines.push(`战略格局：${macroParts.join('｜')}`);
    }

    return lines;
}

// 只给出既定事实，不把内部编号与调度条件交给模型。
function callbackMaterial(plan) {
    if (!plan) return '';
    const context = [plan.participants.join('、'), plan.factionName, plan.disposition].filter(Boolean).join('；');
    return narrativeText([
        `第${plan.day}天「${plan.title}」${context}：${plan.summary}`,
        `本场只写${plan.type}${plan.type === '报复' ? '（对方已被激怒）' : ''}，不可逆转缘由、改换人物或复活死者。`,
        plan.visitorName ? `仅让${plan.visitorName}的口供露出一点破绽，不揭底，不替营长下结论。` : '',
    ].filter(Boolean).join('\n'));
}

// 静态气泡和未命中预取的续篇也由主导演展开；仅在生成开篇时召回，不进重放或每回合提示。
export function buildCallbackOpeningContext(state, event, config) {
    if (!event?.continuationType) return '';
    const source = state?.eventCallbacks?.find(h => h.id === event.memoryHook);
    if (!source) return '';
    const plan = { ...source, type: event.continuationType, visitorName: event.visitorName };
    const material = callbackMaterial(plan);
    const recalled = recallCampMemories({
        mode: 'event', state, config, limit: 6, queryText: `当初 ${material}`,
        ...callbackQuery(plan),
    });
    return narrativeText([material, recalled.promptBlock].filter(Boolean).join('\n'));
}

function currentPlan(state) {
    return planEventCallback(state, state?.clock?.day || 1, { refine: true });
}

// 搭既有预取批次提前准备，绝不为续篇多发请求。当日落地时还要按最新状态复核。
function prefetchPlan(state) {
    const day = state?.clock?.day || 1;
    return currentPlan(state) || planEventCallback(state, day + 1) || planEventCallback(state, day + 2);
}

function callbackQuery(plan) {
    if (!plan) return {};
    return {
        sourceChronicleId: plan.chronicleId,
        target: { name: plan.visitorName || plan.participants[0] },
        nearby: plan.participants.map(name => ({ name })),
    };
}

// 构造后台静默预生成提示词（结合当前营地态 + 混合记忆召回高显著度纪要）
export function buildDirectorPromptMessages({
    state,
    config = null,
    acuTableData = null,
    recentTitles = [],
    count = 2,
    plan = currentPlan(state),
} = {}) {
    const day = Number(state?.clock?.day) || 1;
    const slotName = state?.clock?.slotName || '清晨';
    const camp = state?.camp || {};
    const resDefs = Array.isArray(config?.resources) ? config.resources : [];
    const resLine = resDefs.length
        ? resDefs.map((r) => `${r.name}(${r.id}):${Math.round((Number(camp.resources?.[r.id]) || 0) * 10) / 10}`).join('、')
        : Object.entries(camp.resources || {}).map(([k, v]) => `${k}:${v}`).join('、');

    const customRegMap = state?.customRegistry?.buildings && typeof state.customRegistry.buildings === 'object'
        ? state.customRegistry.buildings
        : {};
    const bDefs = new Map((Array.isArray(config?.buildings) ? config.buildings : []).map((b) => [b.id, b.name]));
    for (const [cid, cdef] of Object.entries(customRegMap)) {
        if (cdef?.name) bDefs.set(cid, cdef.name);
    }
    const builtNames = Object.values(camp.lots || {})
        .filter((l) => l && l.building)
        .map((l) => `${bDefs.get(l.building.buildingId) || l.building.name || l.building.buildingId}Lv.${l.building.level || 1}`);

    const presentNpcs = listPresentNpcs(state);
    const npcLines = presentNpcs.map((s) => {
        const wounds = Array.isArray(s.wounds) && s.wounds.length ? `，伤势:${s.wounds.map((w) => w.label || w).join('/')}` : '';
        const quest = s.personalQuest?.title ? `，心愿「${s.personalQuest.title}」(${s.personalQuest.completed ? '已达成' : '未达成'})` : '';
        const mastery = s.masterTitle || s.mastery?.title || s.specialization || '';
        const masterStr = mastery ? `，工种大师:${mastery}` : '';
        return `- ${s.name}（${s.roleTitle || '幸存者'}，好感${s.dims?.好感 ?? 0}，信任${s.dims?.信任 ?? 0}${wounds}${quest}${masterStr}）`;
    });

    const pendingRaids = Object.values(state?.raids?.byId || {})
        .filter((r) => r && (r.status === 'scheduled' || r.status === 'pending' || r.status === 'in-combat'))
        .sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0));
    const nextRaid = pendingRaids[0] || null;
    const raidLine = nextRaid ? `下波来袭：第${nextRaid.day}天「${nextRaid.title}」(威胁${nextRaid.effectiveStrength || nextRaid.strength || 18})` : '暂无近期来袭';
    const v2ContextLines = buildDirectorV2ContextLines(state, day);

    const material = callbackMaterial(plan);
    const recalled = recallCampMemories({
        mode: 'event',
        queryText: material ? `当初 ${material}` : '线索 约定 心愿 伤势 失火 水源 铁锈帮 来袭 探险 信号 零件 菜种 蓝图 自创 电网 停电 过载 酸雨 极寒 聚落 商队 前哨 议会 思潮 奇迹',
        ...callbackQuery(plan),
        state,
        config,
        stateChronicles: state?.chronicles || [],
        acuRecords: extractAcuChroniclesFromTables(acuTableData),
        limit: 6,
    });

    const systemPrompt = [
        '你是末日生存策略游戏《末日求生卡》的幕后「事件导演」。',
        formatPrivateIntrigue(state),
        '任务：根据当前据点状况与过往纪要，一次性编写 2~3 个具体营地突发/奇遇/同伴互动事件。仅在明确指定时续写一件旧事，其余事件不得另起旧事续篇。',
        '强硬规则：',
        '1. 参考纪要里的真实人物、伤势、承诺或物资短板，写出画面感与角色台词，拒绝空洞泛泛模板；若据点已建成玩家自创设施（如 KTV/酒坊/澡堂等）、面临电网过载/极端气候/高噪音，或已接入聚落商队、工种大师、前哨补给线与奇迹工程，应优先围绕这些真实元素自然取材（如设施烧保险丝、噪音引怪、商队密约或奇迹施工难题）。',
        '2. 严禁虚构不在「当前在营同伴」名单里的营地成员；若事件涉及具体在营同伴，npcName 必须与名单姓名完全一致，否则留空串。',
        '3. 每个事件必须提供 2~3 个有明显策略取舍的选项（choices），且至少 1 个选项 cost 为空对象 {}（零资源消耗兜底）；可为其中 1 个涉及察言观色/套话/拆检/追查的选项附加 check 字段（如 {"stat":"wis","dc":12,"grantsThreatClue":true,"failOutcomeText":"失手后的简短叙事","failEffects":{"morale":-1}}，stat 限 str/dex/con/int/wis/cha），让部分线索与高回报需要过判定获得。',
        '4. 资源 key 只能使用 wood / food / water / scrap / medicine / power / fuel / ration / alloy / component / chemical / core_cell / scrip；单项 cost 为 1~5，单项 effects.resources 为 -4~+6，morale 为 -5~+6，favorDelta 为 -8~+10，raidWeaken 为 0~4，craftItem 只能为空串或 frag_grenade / caltrops / stim_shot / smoke_bomb。storyLead 与 outcomeText 只写沉浸式画面与角色对白，严禁夹带“（药品+2）”“承接第X天”等系统注释或数值括号。',
        '5. 请精简思考、直接输出严格合法的紧凑 JSON 对象，不要输出任何解释、XML 标签或 Markdown 以外的多余文字。',
        '输出 JSON 模板：',
        '{"events":[{"kind":"npc_visit|anomaly|urgent","badgeLabel":"6字内气泡标签","title":"事件标题","memoryHook":"承接的前文线索(20字内)","storyLead":"110~180字生动现场经过与角色对白","summary":"35~60字简明摘要","npcName":"在营同伴姓名或空串","anchorHint":"npc|core|perimeter|water|medical|workshop","validDays":5,"choices":[{"id":"c1","label":"选项短标题","desc":"简短说明与代价收益","outcomeText":"45~85字选择后的生动结果反馈","cost":{"scrap":2},"effects":{"resources":{"power":1},"morale":3,"favorDelta":6,"raidWeaken":0,"craftItem":""}}],"onIgnoreNote":"暂缓或忽略时的简短收尾"}]}',
    ].join('\n');

    const userPrompt = [
        `当前进度：第 ${day} 天 ${slotName}｜据点「${camp.name || '避难所'}」｜士气 ${camp.morale ?? 60}/100｜防御 ${camp.defense ?? 0}`,
        `当前资源：${resLine || '未知'}`,
        `已建建筑：${builtNames.length ? builtNames.join('、') : '仅初始火塘'}`,
        ...v2ContextLines,
        raidLine,
        `当前在营同伴（仅限从此名单选用 npcName）：\n${npcLines.length ? npcLines.join('\n') : '（当前无留守同伴，所有事件 npcName 必须为空串）'}`,
        recalled.promptBlock ? `\n${recalled.promptBlock}` : '\n[近期尚无历史纪要，请结合当前资源短板与据点初期生存压力创作]',
        recentTitles.length ? `\n近期已用事件标题（严禁重复雷同）：${recentTitles.slice(-10).join('、')}` : '',
        material ? `【仅第一场必须续写以下旧事，memoryHook 留空】\n${material}` : '',
        `\n请生成 ${clampInt(count, 2, 3, 2)} 个风格与侧重各不相同的预备事件 JSON。`,
    ].filter(Boolean).join('\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

// 将一条缓冲事件转为可入队重放的确定性 event-spawn op
export function buildEventSpawnOp(ev, targetDay) {
    if (!ev) return null;
    const day = Math.max(1, Number(targetDay) || Number(ev.generatedDay) || 1);
    return {
        v: 1,
        op: 'event-spawn',
        eventId: ev.id,
        day,
        kind: ev.kind,
        badgeLabel: ev.badgeLabel,
        title: ev.title,
        summary: ev.summary,
        storyLead: ev.storyLead || ev.summary,
        memoryHook: ev.memoryHook || '',
        ...(ev.continuationType ? { continuation: true } : {}),
        anchorType: ev.anchorType || 'map',
        anchorId: ev.anchorId || null,
        npcId: ev.npcId || null,
        npcName: ev.npcName || '',
        xPct: Number(ev.xPct) || 50,
        yPct: Number(ev.yPct) || 44,
        aiGenerated: true,
        choices: (ev.choices || []).map((c) => ({
            id: c.id,
            label: c.label,
            desc: c.desc || '',
            outcomeText: c.outcomeText || '',
            cost: c.cost ? { ...c.cost } : {},
            effects: c.effects ? structuredClone(c.effects) : {},
            ...(c.check ? { check: structuredClone(c.check) } : {}),
        })),
        onIgnore: ev.onIgnore ? structuredClone(ev.onIgnore) : { morale: 0, favorDelta: 0, resources: null, note: '' },
    };
}

// 创建带作用域持久化 + 节流防重入的 AI 静默事件导演控制器
export function createCampEventDirector({
    secondaryLlm = null,
    getPresetName = () => '',
    storage = null,
    getScopeKey = null,
    cooldownDays = 2,
    minPoolSize = 2,
    batchSize = 2,
    defaultEnabled = true,
} = {}) {
    let loadedScopeKey = null;
    let pool = []; // 待派发的预生成事件数组
    let usedTitles = []; // 已生成/已派发标题去重表
    let lastGeneratedDay = -99;
    let lastAttemptAt = 0;
    let inFlight = false;
    let lastError = '';
    const listeners = new Set();

    function readEnabled() {
        if (!storage || typeof storage.getItem !== 'function') return defaultEnabled;
        try {
            const v = storage.getItem(DIRECTOR_ENABLED_KEY);
            if (v === '0' || v === 'false') return false;
            if (v === '1' || v === 'true') return true;
        } catch { /* ignore */ }
        return defaultEnabled;
    }

    let enabled = readEnabled();

    function setEnabled(next) {
        enabled = Boolean(next);
        try {
            if (storage && typeof storage.setItem === 'function') {
                storage.setItem(DIRECTOR_ENABLED_KEY, enabled ? '1' : '0');
            }
        } catch { /* ignore */ }
        notify();
        return enabled;
    }

    function resolveScopeKey() {
        if (typeof getScopeKey !== 'function') return '';
        try { return String(getScopeKey() || '').trim(); }
        catch { return ''; }
    }

    function persistScope(scopeKey) {
        if (!storage || !scopeKey || typeof storage.setItem !== 'function') return;
        try {
            const payload = {
                v: 1,
                lastGeneratedDay,
                usedTitles: usedTitles.slice(-24),
                // 续篇只存在当前预览与正式日志，避免在回退后从本地缓冲读出另一条分支的故事。
                pool: pool.filter(e => !e.continuationType).slice(0, 6),
            };
            let raw = JSON.stringify(payload);
            if (raw.length > MAX_PERSISTED_BYTES) {
                payload.pool = payload.pool.slice(0, 3);
                raw = JSON.stringify(payload);
            }
            if (raw.length <= MAX_PERSISTED_BYTES) {
                storage.setItem(`${DIRECTOR_STORAGE_PREFIX}${scopeKey}`, raw);
            }
        } catch { /* ignore */ }
    }

    function ensureScopeLoaded() {
        const scopeKey = resolveScopeKey();
        if (!scopeKey || scopeKey === loadedScopeKey) return scopeKey;
        loadedScopeKey = scopeKey;
        pool = [];
        usedTitles = [];
        lastGeneratedDay = -99;
        lastError = '';
        if (!storage || typeof storage.getItem !== 'function') return scopeKey;
        try {
            const raw = storage.getItem(`${DIRECTOR_STORAGE_PREFIX}${scopeKey}`);
            if (!raw) return scopeKey;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                if (Array.isArray(parsed.pool)) pool = parsed.pool.filter((x) => x && typeof x === 'object' && x.id && x.title);
                if (Array.isArray(parsed.usedTitles)) usedTitles = parsed.usedTitles.map((s) => String(s || '')).filter(Boolean).slice(-24);
                if (Number.isFinite(Number(parsed.lastGeneratedDay))) lastGeneratedDay = Number(parsed.lastGeneratedDay);
            }
        } catch { /* ignore */ }
        return scopeKey;
    }

    function notify() {
        const status = getStatus();
        for (const fn of [...listeners]) {
            try { fn(status); } catch { /* ignore */ }
        }
    }

    function pruneInvalidPool(state) {
        if (!state || !pool.length) return 0;
        const kept = [];
        let dropped = 0;
        for (const ev of pool) {
            const check = evaluateDirectorEventPreconditions(ev, state);
            if (!check.ok && check.drop) {
                dropped += 1;
                continue;
            }
            kept.push(ev);
        }
        if (dropped > 0) {
            pool = kept;
            persistScope(resolveScopeKey());
        }
        return dropped;
    }

    function getStatus(state = null) {
        ensureScopeLoaded();
        if (state) pruneInvalidPool(state);
        const readyCount = state
            ? pool.filter((ev) => evaluateDirectorEventPreconditions(ev, state).ok).length
            : pool.length;
        return {
            enabled,
            inFlight,
            poolCount: pool.length,
            readyCount,
            lastGeneratedDay,
            lastError,
            titles: pool.map((e) => e.title),
        };
    }

    function shouldPrefetch(state, { force = false } = {}) {
        ensureScopeLoaded();
        if (!enabled) return { ok: false, reason: 'disabled' };
        if (!secondaryLlm || typeof secondaryLlm.request !== 'function') {
            return { ok: false, reason: 'secondary-llm-unavailable' };
        }
        if (inFlight) return { ok: false, reason: 'in-flight' };
        if (!state || !state.camp || state.camp.established === false) {
            return { ok: false, reason: 'camp-not-established' };
        }
        pruneInvalidPool(state);
        const currentDay = Number(state.clock?.day) || 1;
        if (!force) {
            if (pool.length >= minPoolSize) {
                return { ok: false, reason: 'pool-sufficient' };
            }
            // 距上次预生成不足 cooldownDays 且池里还有可用事件时跳过，省 token
            if (pool.length >= 1 && (currentDay - lastGeneratedDay) < cooldownDays) {
                return { ok: false, reason: 'cooldown' };
            }
            // 防止连续报错时在几秒内高频重试（失败退避 30s）
            if (lastAttemptAt > 0 && (Date.now() - lastAttemptAt) < 30000 && lastError) {
                return { ok: false, reason: 'error-backoff' };
            }
        }
        return { ok: true, reason: 'ready' };
    }

    async function maybePrefetch({ state, config = null, acuTableData = null, force = false } = {}) {
        const scopeKey = ensureScopeLoaded();
        const gate = shouldPrefetch(state, { force });
        if (!gate.ok) return { ok: false, skipped: true, reason: gate.reason, status: getStatus(state) };

        const currentDay = Number(state.clock?.day) || 1;
        const plan = prefetchPlan(state);
        const messages = buildDirectorPromptMessages({
            plan,
            state,
            config,
            acuTableData,
            recentTitles: [...usedTitles, ...pool.map((e) => e.title)],
            count: batchSize,
        });
        const presetName = typeof getPresetName === 'function' ? String(getPresetName() || '').trim() : '';

        inFlight = true;
        lastAttemptAt = Date.now();
        lastError = '';
        notify();

        try {
            // 不覆盖用户数据库预设的 max_tokens，避免推理模型（reasoning_content）在过小上限下耗尽额度导致正文为空
            const res = await secondaryLlm.request({ messages }, {
                presetName,
                leaseKey: 'camp-event-director',
            });
            // 生成期间若用户已切换存档/分支，抛弃迟到结果防串档
            if (scopeKey && resolveScopeKey() !== scopeKey) {
                return { ok: false, reason: 'scope-changed' };
            }
            if (res && typeof res === 'object' && res.ok === false) {
                lastError = String(res.message || res.reason || '副 API 返回失败');
                return { ok: false, reason: res.reason || 'llm-failed', message: lastError };
            }
            const rawText = String(typeof res === 'string' ? res : (res?.text || res?.content || '')).trim();
            const parsed = extractDirectorJson(rawText);
            const rawEvents = Array.isArray(parsed?.events)
                ? parsed.events
                : (Array.isArray(parsed) ? parsed : []);

            const existingTitles = new Set([...usedTitles, ...pool.map((e) => e.title)]);
            const accepted = [];
            for (let i = 0; i < rawEvents.length; i += 1) {
                const cleanEv = sanitizeDirectorEvent(rawEvents[i], state, { generatedDay: currentDay, index: i });
                if (!cleanEv) continue;
                if (existingTitles.has(cleanEv.title)) continue;
                if (i === 0 && plan) {
                    const basis = buildCallbackEvent(plan);
                    cleanEv.id = `ev_ai_echo_d${plan.dayDue}`;
                    cleanEv.generatedDay = plan.dayDue;
                    cleanEv.memoryHook = plan.id;
                    // 同一分支回退后，哪怕编号重用也不能沿用旧选择的正文；这两个字段不落盘。
                    cleanEv.originEventId = plan.eventId;
                    cleanEv.originSummary = plan.summary;
                    cleanEv.continuationType = plan.type;
                    if (plan.visitorName) cleanEv.visitorName = plan.visitorName;
                    cleanEv.kind = basis.kind;
                    cleanEv.onIgnore = basis.onIgnore;
                    cleanEv.summary = `${basis.summary} ${cleanEv.summary}`.slice(0, 200);
                    cleanEv.preconditions.maxDay = plan.dayDue;
                }
                existingTitles.add(cleanEv.title);
                accepted.push(cleanEv);
            }
            if (!accepted.length) {
                lastError = '未能解析出有效事件 JSON（已自动沿用原生模板）';
                return { ok: false, reason: 'parse-empty', message: lastError };
            }

            pool = (plan ? [...accepted, ...pool] : [...pool, ...accepted]).slice(0, 6);
            lastGeneratedDay = currentDay;
            lastError = '';
            persistScope(scopeKey);
            return { ok: true, added: accepted, status: getStatus(state) };
        } catch (err) {
            lastError = String(err?.message || err || '静默事件预生成异常');
            return { ok: false, reason: 'director-threw', message: lastError };
        } finally {
            inFlight = false;
            notify();
        }
    }

    // 非破坏性窥视当前条件满足的待派发缓冲事件（供后台提前用 previewOnly 预生成完整 IGS 剧情开篇！）
    function peekReadyEvents(state, limit = 2) {
        ensureScopeLoaded();
        if (!enabled || !state || !pool.length) return [];
        pruneInvalidPool(state);
        const cap = Math.max(1, Math.min(4, Number(limit) || 2));
        const out = [];
        for (const ev of pool) {
            if (!ev || !ev.id) continue;
            const check = evaluateDirectorEventPreconditions(ev, state);
            if (!check.ok) continue;
            out.push(structuredClone(ev));
            if (out.length >= cap) break;
        }
        return out;
    }

    // 消费一条当前条件满足的预生成事件（优先挑已完成 IGS 开篇预生成的事件，实现出现即秒进！）
    function consumeReadyEvent(state, preferFn = null) {
        const scopeKey = ensureScopeLoaded();
        if (!enabled || !state || !pool.length) return null;
        pruneInvalidPool(state);
        const plan = currentPlan(state);
        if (plan) {
            const idx = pool.findIndex(e => e.continuationType && evaluateDirectorEventPreconditions(e, state).ok);
            if (idx >= 0) {
                const [prepared] = pool.splice(idx, 1);
                return prepared;
            }
            // 没有匹配的预写正文时保留同日静态故事；当日未刷气泡则使用同一套确定性素材。
            if (plan.replace || inFlight) return null;
            const fallback = buildCallbackEvent(plan);
            return { ...fallback, id: `ev_ai_echo_d${plan.dayDue}`, aiGenerated: true, generatedDay: plan.dayDue, visitorName: plan.visitorName };
        }
        let pickedIdx = -1;
        for (let i = 0; i < pool.length; i += 1) {
            const ev = pool[i];
            const check = evaluateDirectorEventPreconditions(ev, state);
            if (!check.ok) continue;
            if (pickedIdx < 0) pickedIdx = i;
            if (typeof preferFn === 'function') {
                try {
                    if (preferFn(ev)) {
                        pickedIdx = i;
                        break;
                    }
                } catch { /* ignore */ }
            } else {
                break;
            }
        }
        if (pickedIdx < 0) return null;
        const ev = pool[pickedIdx];
        pool.splice(pickedIdx, 1);
        usedTitles.push(ev.title);
        if (usedTitles.length > 24) usedTitles = usedTitles.slice(-24);
        persistScope(scopeKey);
        notify();
        return ev;
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function reset() {
        pool = [];
        usedTitles = [];
        lastGeneratedDay = -99;
        lastError = '';
        loadedScopeKey = null;
        notify();
    }

    // M1 AI 动态世界导演：定期结合当前营地实况、伤亡与编年史，动态生成下一波压境未知威胁（线索总量 1~9 动态定标）
    let threatInFlight = false;
    async function generateDynamicThreatPlan({ state, config = null, acuTableData = null } = {}) {
        if (!enabled || !secondaryLlm || typeof secondaryLlm.request !== 'function' || !state?.camp) {
            return { ok: false, reason: 'director-unavailable' };
        }
        if (threatInFlight) return { ok: false, reason: 'threat-plan-in-flight' };
        const day = Number(state.clock?.day) || 1;
        const camp = state.camp;
        const builtNames = Object.values(camp.lots || {})
            .filter((l) => l && l.building)
            .map((l) => {
                const dur = Number.isFinite(Number(l.durability)) ? Math.round(Number(l.durability)) : 100;
                return `${l.label || l.id}(耐久${dur}%)`;
            });
        const presentNames = listPresentNpcs(state).map((s) => `${s.name}(${s.roleTitle || '成员'})`);
        const pastTitles = (state.threat?.history || []).slice(-6).map((h) => h.title).filter(Boolean);
        const recalled = recallCampMemories({
            mode: 'event',
            queryText: '丧尸 变异兽 酸雨 寒潮 掠夺 围墙 伤势 失火 危机',
            state,
            config,
            stateChronicles: state?.chronicles || [],
            acuRecords: extractAcuChroniclesFromTables(acuTableData),
            limit: 4,
        });

        const messages = [
            {
                role: 'system',
                content: [
                    '你是硬核末日生存游戏的「动态世界导演」。请结合当前据点处境，秘密编排下一波即将压境的未知危机（丧尸/特殊感染者、变异兽群、酸雨/毒雾、极寒寒潮、掠夺者或营内急患）。',
                    '强硬规则：',
                    '1. archetype 必须取自：acid_rain / deep_freeze / zombie_horde / mutant_beasts / raider_ambush / camp_hazard。',
                    '2. maxIntel 必须按威胁体量动态定在 1~9 之间：小型突发 1~2，常规压境 3~5，重大尸潮/变异领主/总攻 6~9！',
                    '3. countdownSlots 取 4~14（1 天 = 4 时段；大危机给更多准备窗口）。',
                    '4. counterIds 从以下精确挑 2~3 个最契合的反制项：acid_tarps / charcoal_filter / hearth_bellows / thermal_curtains / silent_lockdown / flame_barrels / beast_traps_bait / spotlight_torches / gasmask_serum / cellar_stash。',
                    '5. clueBank 提供 3~9 条循序渐进的侦查/闲聊线索（先给模糊征兆，再点出威胁类型与攻击目标，最后揭示致命弱点），数量尽量贴合 maxIntel。',
                    '6. 直接输出严格 JSON，不要任何解释。模板：',
                    '{"archetype":"mutant_beasts","title":"16字内危机真名","omen":"40字内完全不剧透真名的环境异常征兆","targetLabel":"盯上的设施/区域","severity":24,"maxIntel":4,"countdownSlots":8,"isCombatThreat":true,"counterIds":["beast_traps_bait","spotlight_torches"],"weaknessText":"50字内弱点与反制思路","clueBank":[{"channel":"npc-chat","text":"线索1"},{"channel":"recon","text":"线索2"},{"channel":"igs-event","text":"线索3"}]}',
                ].join('\n'),
            },
            {
                role: 'user',
                content: [
                    `第 ${day} 天｜据点「${camp.name || '避难所'}」｜士气 ${camp.morale ?? 60}｜防御 ${camp.defense ?? 0}`,
                    `现有建筑：${builtNames.join('、') || '仅火塘'}`,
                    `在营成员：${presentNames.join('、') || '主角独行'}`,
                    pastTitles.length ? `已历危机（避免雷同）：${pastTitles.join('、')}` : '',
                    recalled.promptBlock || '',
                ].filter(Boolean).join('\n'),
            },
        ];

        const presetName = typeof getPresetName === 'function' ? String(getPresetName() || '').trim() : '';
        threatInFlight = true;
        try {
            const res = await secondaryLlm.request({ messages }, {
                presetName,
                leaseKey: 'camp-world-director-threat',
            });
            const rawText = String(typeof res === 'string' ? res : (res?.text || res?.content || '')).trim();
            const parsed = extractDirectorJson(rawText);
            if (!parsed || typeof parsed !== 'object' || !parsed.archetype || !parsed.title) {
                return { ok: false, reason: 'threat-json-invalid' };
            }
            const validArch = ['acid_rain', 'deep_freeze', 'zombie_horde', 'mutant_beasts', 'raider_ambush', 'camp_hazard'].includes(parsed.archetype)
                ? parsed.archetype
                : 'mutant_beasts';
            const maxIntel = clampInt(parsed.maxIntel, 1, 9, 3);
            const countdownSlots = clampInt(parsed.countdownSlots, 4, 16, 4 + maxIntel);
            const severity = clampInt(parsed.severity, 12, 55, 22);
            const clueBank = (Array.isArray(parsed.clueBank) ? parsed.clueBank : [])
                .slice(0, 9)
                .map((c, idx) => ({
                    channel: ['npc-chat', 'recon', 'igs-event', 'expedition'].includes(c?.channel) ? c.channel : (['npc-chat', 'recon', 'igs-event', 'expedition'][idx % 4]),
                    text: cleanText(c?.text || '', 180),
                }))
                .filter((c) => c.text);
            const op = {
                v: 1,
                op: 'threat-plan',
                threatId: `thr_ai_d${day}_${Date.now().toString(36).slice(-4)}`,
                archetype: validArch,
                title: cleanText(parsed.title, 48),
                omen: cleanText(parsed.omen || '远处传来难以名状的异动……', 160),
                targetLabel: cleanText(parsed.targetLabel || '营地外环与关键设施', 64),
                severity,
                maxIntel,
                countdownSlots,
                isCombatThreat: Boolean(parsed.isCombatThreat),
                counterIds: Array.isArray(parsed.counterIds) ? parsed.counterIds.slice(0, 4).map(String) : undefined,
                weaknessText: cleanText(parsed.weaknessText || '', 180),
                clueBank: clueBank.length ? clueBank : undefined,
                aiGenerated: true,
            };
            return { ok: true, op };
        } catch (err) {
            return { ok: false, reason: 'threat-director-threw', message: String(err?.message || err) };
        } finally {
            threatInFlight = false;
        }
    }

    return {
        isEnabled: () => enabled,
        setEnabled,
        getStatus,
        shouldPrefetch,
        maybePrefetch,
        peekReadyEvents,
        consumeReadyEvent,
        generateDynamicThreatPlan,
        subscribe,
        reset,
    };
}
