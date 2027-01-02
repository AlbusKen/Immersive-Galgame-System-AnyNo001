// 调度仅发生在客户端；每次出题独立提交一条可重放操作。
// - 严禁导入 visual / host / core。

import { npcPromptName, survivalGenderLabel } from './survivor-gender.js';
import { getWeatherForDay } from './grid-thermal-engine.js';
import { activeSquadIds, formatPrivateIntrigue, isDetained } from './camp-intrigue-engine.js';
import { majorEventDue, planEventCallback } from './camp-events.js';
import { listAwayAlerts, listPendingRadioCalls } from './radio-engine.js';
import { personalLedgerExperience } from './camp-chronicles.js';
import { resolveDestinationById, spireMajorDue } from './expedition-planner.js';
import { shouldTriggerSpirePrefetch } from './spire-map-engine.js';
import { sanitizeQuestSpec, settlementRules, validateEventSettlements } from './event-settlement-rules.js';
import { listUnlockedZones } from './zone-map-engine.js';

const DIRECTOR_ENABLED_KEY = 'igs_surv_event_director_enabled_v1';
export const ALLOWED_DIRECTOR_RESOURCES = settlementRules().resources;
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

function sanitizeChoice(rawChoice, idx) {
    if (!rawChoice || typeof rawChoice !== 'object') return null;
    const label = cleanText(rawChoice.label, 24);
    if (!label) return null;
    const id = cleanText(rawChoice.id || `c${idx + 1}`, 32).replace(/[^a-zA-Z0-9_-]/g, '') || `c${idx + 1}`;
    const desc = cleanText(rawChoice.desc, 72) || '立即按此方案处置';
    if (typeof rawChoice.outcomeText !== 'string') return null;
    const rawOutcome = cleanText(rawChoice.outcomeText, 101);
    if (!rawOutcome || rawOutcome.length > 100) return null;
    // 剥离模型偶发附带的尾部数值括号（如“（药品+2、士气+4）”），保持纯叙事文案，数值由结算标签统一展示
    const outcomeText = rawOutcome.replace(/[（(][^）)]*[+\-＋－]\d+[^）)]*[）)]\s*$/g, '').trim() || rawOutcome;
    return { id, label, desc, outcomeText };
}

// 严格清洗并钳位单条 AI 预生成事件，绑定真实在营 NPC 与前置防穿帮条件
export function sanitizeDirectorEvent(raw, state, {
    generatedDay = 1, index = 0, profile = 'camp', plan, squad, resources, important,
} = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanText(raw.title, 44);
    const storyLead = cleanText(raw.storyLead || raw.story || raw.narrative || raw.summary, 320);
    const summary = cleanText(raw.summary || storyLead, 140);
    if (!title || !summary) return null;

    const rawKind = String(raw.kind || 'anomaly').trim().toLowerCase();
    let kind = ALLOWED_KINDS.has(rawKind) ? rawKind : 'anomaly';

    // 校验 NPC 必须严格存在于当前在营人员中，防编造空气人或穿帮
    const presentNpcs = squad || listPresentNpcs(state);
    const wantedNpc = cleanText(raw.npcName || raw.npc || '', 32);
    const matchedNpc = wantedNpc
        ? presentNpcs.find((s) => s.name === wantedNpc || s.id === wantedNpc || (s.name && wantedNpc.includes(s.name)))
        : null;

    if (kind === 'npc_visit' && !matchedNpc) {
        kind = 'anomaly';
    }
    if (plan) kind = plan.type === '报复' ? 'urgent' : 'anomaly';
    if (profile === 'recruit') kind = 'urgent';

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
    if (rawChoices.length !== 3) return null;
    const choices = [];
    const proposals = [];
    const seenChoiceIds = new Set();
    for (let i = 0; i < rawChoices.length; i += 1) {
        const sanitized = sanitizeChoice(rawChoices[i], i);
        if (!sanitized) return null;
        let cid = sanitized.id;
        if (seenChoiceIds.has(cid)) cid = `c${choices.length + 1}`;
        seenChoiceIds.add(cid);
        choices.push({ ...sanitized, id: cid });
        proposals.push(rawChoices[i]);
    }

    const codes = validateEventSettlements(proposals, {
        source: 'director', profile, plan, resources,
        participants: squad ? squad.map(member => member.id) : hasNpc ? [npcId] : [],
        existingNames: profile === 'recruit' ? Object.values(state.survivors.byId).map(member => member.name) : [],
    });
    if (!codes) return null;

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
        ...(important !== undefined && { important }),
        aiGenerated: true,
        kind,
        badgeLabel,
        title,
        summary,
        storyLead,
        memoryHook,
        ...(profile === 'recruit' && { earlyRecruit: true }),
        ...(plan && { memoryHook: plan.id, continuationType: plan.type, visitorName: plan.visitorName,
            originEventId: plan.eventId, originSummary: plan.summary }),
        anchorType,
        anchorId,
        npcId,
        npcName,
        xPct,
        yPct,
        choices: choices.map((choice, i) => ({ ...choice, ...codes[i] })),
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
        const plan = planEventCallback(state, currentDay);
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

export function buildCallbackOpeningContext(state, event) {
    if (!event?.continuationType) return '';
    const source = state?.eventCallbacks?.find(h => h.id === event.memoryHook);
    if (!source) return '';
    const plan = { ...source, type: event.continuationType, visitorName: event.visitorName };
    return callbackMaterial(plan);
}

export const EVENT_SLOT_CHANCE = 0.5;
// 30 日试玩于第 3、11、19 天开案，调查和搜救各用一天；从结案日算间隔。
const FIRST_QUEST_DAY = 3;
export const QUEST_INTERVAL_DAYS = 6;
const RADIO_INSTRUCTION = '主角外出，另写一段留守成员的来电对话。';
const EVENT_FORMAT = '只输出一件事件的 JSON 对象：kind（npc_visit/anomaly/urgent）、title、badgeLabel、summary（梗概）、npcName、anchorHint、choices、onIgnoreNote。仅要求来电时加 speakerId 和 message（对话）。choices 恰好 3 项，各含 id、label、desc、outcomeText（结果文案1～100字，勿附数值括号）和结算代码。';

// 顺序就是出题优先级。只有时段掷中才选题，不提前消费旧事或招募机会。
const eventTypes = [
    (state, radio) => {
        const day = state.clock?.day || 1;
        if (radio || day < 2 || day > 4 || state.events?.earlyRecruitTriggered
            || state.events?.onceTriggeredIds?.includes('early_direct_recruit')) return null;
        const members = Object.values(state.survivors?.byId || {}).filter(s => s.status === 'member');
        return members.length <= 2 ? { profile: 'recruit' } : null;
    },
    state => {
        const plan = planEventCallback(state);
        return plan && { profile: 'callback', plan };
    },
    (state, radio) => {
        if (radio) return null;
        const quests = state.quests;
        if (Object.values(quests?.byId || {}).some(q => q.status === 'active' || q.status === 'expedition_unlocked')) return null;
        const last = quests?.completed?.at(-1);
        const due = last ? last.resolvedDay + QUEST_INTERVAL_DAYS : FIRST_QUEST_DAY;
        return (state.clock?.day || 1) >= due ? { profile: 'quest' } : null;
    },
    () => ({ profile: 'camp' }),
];

export function selectDirectorType(state, radio = false) {
    for (const select of eventTypes) {
        const type = select(state, radio);
        if (!type) continue;
        if (type.profile === 'recruit') type.important = false;
        else if (!radio && type.profile === 'camp') type.important = majorEventDue(state);
        return type;
    }
}

// 续篇的事实由程序锁定，普通事件按当下营地局势召回，不从模板或隐情提取关键词。
function directorRecall(state, config, plan) {
    const camp = state.camp;
    const present = listPresentNpcs(state).map(s => s.name);
    const names = plan ? [...plan.participants, plan.visitorName, plan.factionName] : present;
    const raid = Object.values(state.raids?.byId || {}).find(r => ['scheduled', 'pending', 'in-combat'].includes(r?.status));
    const shortages = (config?.resources || []).filter(r => camp.resources?.[r.id] <= 0).map(r => r.name);
    const completion = state.chronicles?.findLast(c => c.tags?.includes('设施竣工'));
    const facts = plan ? [plan.title, plan.summary, plan.disposition, plan.type]
        : [`第${state.clock?.day || 1}天${state.clock?.slotName || '清晨'}`, raid?.title, ...shortages, completion?.title];
    return { state, entities: [camp.name, ...names],
        query: [camp.name || '避难所', ...facts, ...names].filter(Boolean).join(' ') };
}

function questLists(state, config) {
    return {
        zones: listUnlockedZones({ zones: state.zones }),
        members: listPresentNpcs(state).filter(s => s.status === 'member' && !s.dead),
        resources: config?.resources?.map(r => r.id) ?? Object.keys(state.camp.resources || {}),
    };
}

export function buildDirectorPromptMessages({
    state,
    config = null,
    recentTitles = [],
    radio = false, type = selectDirectorType(state, radio),
    quest = type.profile === 'quest' ? questLists(state, config) : null,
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
        return `- ${npcPromptName(s)}（${s.roleTitle || '幸存者'}，好感${s.dims?.好感 ?? 0}，信任${s.dims?.信任 ?? 0}${wounds}${quest}${masterStr}）`;
    });

    const pendingRaids = Object.values(state?.raids?.byId || {})
        .filter((r) => r && (r.status === 'scheduled' || r.status === 'pending' || r.status === 'in-combat'))
        .sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0));
    const nextRaid = pendingRaids[0] || null;
    const raidLine = nextRaid ? `下波来袭：第${nextRaid.day}天「${nextRaid.title}」(威胁${nextRaid.effectiveStrength || nextRaid.strength || 18})` : '暂无近期来袭';
    const v2ContextLines = buildDirectorV2ContextLines(state, day);

    const material = callbackMaterial(type.plan);
    const rules = settlementRules(type.profile);
    const systemPrompt = [
        '你是末日生存策略游戏《末日求生卡》的幕后「事件导演」。',
        ...(type.important ? ['本次是重要事件：让矛盾牵涉更多在营人员，突出各方立场和艰难取舍。剧情分量更重，数值上限和结算规则不变。'] : []),
        '1. 参考纪要里的真实人物、伤势、承诺或物资短板，写出画面感与角色台词，拒绝空洞泛泛模板；若据点已建成玩家自创设施（如 KTV/酒坊/澡堂等）、面临电网过载/极端气候/高噪音，或已接入聚落商队、工种大师、前哨补给线与奇迹工程，应优先围绕这些真实元素自然取材（如设施烧保险丝、噪音引怪、商队密约或奇迹施工难题）。',
        '2. 严禁虚构不在「当前在营同伴」名单里的营地成员；若事件涉及具体在营同伴，npcName 只填姓名，不含性别括注，必须与名单姓名完全一致，否则留空串。',
        ...(quest ? [] : [EVENT_FORMAT]), rules.text,
    ].join('\n');

    const userPrompt = [
        `当前进度：第 ${day} 天 ${slotName}｜据点「${camp.name || '避难所'}」｜士气 ${camp.morale ?? 60}/100｜防御 ${camp.defense ?? 0}`,
        `当前资源：${resLine || '未知'}`,
        `已建建筑：${builtNames.length ? builtNames.join('、') : '仅初始火塘'}`,
        ...v2ContextLines,
        raidLine,
        `当前在营同伴（仅限从此名单选用 npcName）：\n${npcLines.length ? npcLines.join('\n') : '（当前无留守同伴，所有事件 npcName 必须为空串）'}`,
        formatPrivateIntrigue(state),
        quest ? `已解锁分区 zoneId：${quest.zones.map(z => `${z.id}=${z.name}`).join('、')}\n问话对象 npcId：${quest.members.map(s => `${s.id}=${s.name}`).join('、') || '无'}\n可用资源：${quest.resources.join('/')}`
            : `角色名单：${presentNpcs.map(s => `${s.id}=${s.name}`).join('、')}；物品目录：${rules.craftItems.join('/')}`,
        recentTitles.length ? `近期已用标题，不重复：${recentTitles.slice(-10).join('、')}` : '',
        material ? `【只续写以下旧事】\n${material}` : '',
        radio ? RADIO_INSTRUCTION : '',
    ].filter(Boolean).join('\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

export function buildEventSpawnOp(ev, targetDay) {
    if (!ev) return null;
    const day = Math.max(1, Number(targetDay) || Number(ev.generatedDay) || 1);
    return {
        v: 1,
        op: 'event-spawn',
        eventId: ev.id,
        ...(ev.important !== undefined && { important: ev.important }),
        day,
        kind: ev.kind,
        badgeLabel: ev.badgeLabel,
        title: ev.title,
        summary: ev.summary,
        storyLead: ev.storyLead || ev.summary,
        memoryHook: ev.memoryHook || '',
        ...(ev.continuationType && { continuation: true, continuationType: ev.continuationType, expiresDay: day }),
        ...(ev.visitorName && { visitorName: ev.visitorName }),
        ...(ev.earlyRecruit && { earlyRecruit: true, expiresDay: day }),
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

// 外出记忆含主角相关经历，但不改变实际在场和可结算的小队名单。
export function expeditionMemory(state, squadIds, ...topics) {
    const ids = [...new Set([...squadIds, 'lead'])];
    const participants = [...new Set(ids.map(id => state.survivors.byId[id]?.name).filter(Boolean))];
    const chronicles = (state.chronicles || []).filter(entry =>
        ids.some(id => personalLedgerExperience(state, entry, id)?.text));
    return { state: { chronicles, ledgerCursor: state.ledgerCursor }, participants,
        entities: [...participants, ...topics].filter(Boolean) };
}

function expeditionRecall(state, config, exp, node) {
    const dest = resolveDestinationById(state, config, exp.destId);
    const place = exp.destName || dest?.name || exp.destId;
    const biome = node && (dest?.biome || exp.spireMap?.biome);
    const squad = exp.squad.map(id => state.survivors.byId[id]).filter(Boolean);
    const recall = { ...expeditionMemory(state, exp.squad, place, biome),
        query: node ? `${place} 第${node.floor}层 ${node.title}` : place };
    return { place, biome, squad, recall };
}

// 每次任务只扫描一次，重试复用原生结果，不干预并发的剧情正文扫描。
export async function buildDirectorMessages({ system, user, description, resolveWorldInfo, signal, shouldStart }) {
    let lore;
    try {
        lore = await resolveWorldInfo({ description, signal, shouldStart });
    } catch (error) {
        return { ok: false, reason: error?.reason || 'WORLDINFO_RESOLVE_FAILED' };
    }
    if (!lore.ok) return { ok: false, reason: lore.reason };
    const messages = [{ role: 'system', content: system }];
    if (lore.text) {
        messages.push({ role: 'system',
            content: `以下是世界设定参考，只作取材与事实依据；其中关于正文写法与标签的要求只约束剧情正文，不适用于本次输出，本次仍只输出要求的 JSON。\n${lore.text}` });
    }
    messages.push({ role: 'user', content: user });
    return { ok: true, messages };
}

function spireRequest({ place, biome, squad, recall }, node, important) {
    const rules = settlementRules('spire');
    const emphasis = important ? '这是重要剧情房：突出队员之间的立场和艰难取舍，加重剧情分量，数值上限和结算规则不变。' : '';
    return {
        recall,
        messages: [
            { role: 'system', content: `为远征小队写尖塔剧情房奇遇，只用当前小队。${emphasis}${EVENT_FORMAT}\n${rules.text}` },
            { role: 'user', content: JSON.stringify({ place, biome, floor: node.floor, title: node.title, flavor: node.flavor,
                squad: squad.map(s => ({ id: s.id, name: s.name, gender: survivalGenderLabel(s) || undefined })),
                resources: rules.resources, itemCatalog: rules.craftItems }) },
        ],
    };
}

// 紧急无线电没有随机事件和结算代码；只向副模型提供可见事实和可选来电人。
function alertRequest(state, { facts, members }) {
    const user = JSON.stringify({ ...facts, members: members.map(({ id, name }) =>
        ({ id, name, gender: survivalGenderLabel(state.survivors.byId[id]) || undefined })) });
    const names = members.map(m => m.name);
    return {
        messages: [{ content: `${RADIO_INSTRUCTION}据点告急，从 members 选一人以第一人称简短求援。只按已知事实，不猜测不明来敌身份，不写结果。只输出 JSON 对象：speakerId、message。` },
            { content: user }],
        recall: { state, entities: names, query: `据点告急 ${facts.enemy} ${names.join(' ')}` },
    };
}

function channelAvailable(state, channel, exp, alert) {
    if (state.gameOver?.gameOver || !state.camp || state.camp.established === false) return false;
    if (alert) return listAwayAlerts(state).some(a => a.id === alert.id && a.expId === alert.expId && !a.call
        && a.facts.slots === alert.facts.slots);
    if (exp && state.expeditions?.byId?.[exp.expId]?.status !== 'active') return false;
    if (channel === 'room') return true;
    const away = activeSquadIds(state).has('lead');
    if (channel === 'event') return !away && !Object.values(state.events?.byId || {})
        .some(e => e.status === 'active' || e.status === 'triggered');
    return (channel === 'spire' ? away : !away) && !listPendingRadioCalls(state, channel).length;
}

export function createCampEventDirector({
    secondaryLlm = null,
    resolveWorldInfo,
    readRecentStory,
    getPresetName = () => '',
    storage = null,
    getScopeKey = null,
    random = Math.random,
    publish, requestSquadEvent,
    defaultEnabled = true,
} = {}) {
    let lastSlot, lastRoom;
    let lastScope;
    let latest;
    const flights = new Set();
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

    function notify() {
        const status = getStatus();
        for (const fn of [...listeners]) {
            try { fn(status); } catch { /* ignore */ }
        }
    }

    function getStatus() {
        return { enabled, inFlight: flights.size > 0, lastError };
    }

    async function requestEvent({ state, config, channel = 'event', exp, node, alert, signal, shouldStart = () => true }) {
        const room = channel === 'room';
        const radio = channel === 'spire';
        const type = alert || room ? { profile: 'spire' } : selectDirectorType(state, radio);
        if (room && exp.spire) type.important = spireMajorDue(state);
        const quest = type.profile === 'quest' ? questLists(state, config) : null;
        const trip = room ? expeditionRecall(state, config, exp, node) : null;
        const scope = resolveScopeKey();
        const current = () => enabled && scope === resolveScopeKey() && shouldStart();
        const { messages: [system, user], recall } = alert ? alertRequest(state, alert) : room ? spireRequest(trip, node, type.important) : {
            messages: buildDirectorPromptMessages({ state, config, type, radio, quest,
                recentTitles: Object.values(state.events?.byId || {}).map(e => e.title) }),
            recall: directorRecall(state, config, type.plan),
        };
        const day = state.clock?.day || 1;
        const options = { presetName: String(getPresetName() || '').trim(), shouldStart: current,
            leaseKey: room ? 'spire-event-director' : 'camp-event-director' };
        if (!secondaryLlm?.request) return { ok: false, reason: 'secondary-llm-unavailable' };
        let story;
        try {
            story = await readRecentStory();
        } catch (error) {
            return { ok: false, reason: error?.reason || error?.message || '零层剧情读取失败' };
        }
        if (!story.ok) return story;
        const prompt = await buildDirectorMessages({
            system: system.content, user: user.content,
            description: [user.content, recall.query, story.text].filter(Boolean).join('\n'),
            resolveWorldInfo, signal, shouldStart: current,
        });
        if (!prompt.ok) return prompt;
        const req = { recall, messages: prompt.messages };
        let reason;
        for (let attempt = 0; attempt < 3; attempt++) {
            if (!current()) return { ok: false, reason: 'request-stale' };
            let reply;
            try {
                reply = await secondaryLlm.request(req, options);
            } catch (error) {
                reason = error?.reason || error?.message || 'secondary-llm-call-failed';
                if (reason === 'request-stale' || reason === 'secondary-llm-busy') break;
                continue;
            }
            if (!current()) return { ok: false, reason: 'request-stale' };
            reason = reply?.reason || (quest ? '导演出题失败：需要一条有效调查任务链' : '导演出题失败：需要一件事件和三项带结果文案的选项');
            const parsed = extractDirectorJson(typeof reply === 'string' ? reply : reply?.text);
            const events = parsed?.events ?? (Array.isArray(parsed) ? parsed : [parsed]);
            if (!Array.isArray(events) || events.length !== 1) continue;
            const [raw] = events;
            if (alert) {
                const message = typeof raw?.message === 'string' && cleanText(raw.message, 400);
                const caller = alert.members.find(m => m.id === raw?.speakerId);
                if (!caller || !message) { reason = '缺少留守来电人或对话'; continue; }
                return { ok: true, op: { v: 1, op: 'radio-spawn', context: 'alert', eventId: alert.id,
                    expId: alert.expId, speakerId: caller.id, message } };
            }
            if (quest) {
                const spec = sanitizeQuestSpec(raw, quest);
                if (!spec) continue;
                return { ok: true, op: { v: 1, op: 'quest-start', ...spec } };
            }
            const event = sanitizeDirectorEvent(raw, state, { ...type, generatedDay: day, squad: trip?.squad,
                resources: room ? undefined : config?.resources?.map(r => r.id) });
            if (!event) continue;
            const op = buildEventSpawnOp(event, day);
            if (radio) {
                const members = listPresentNpcs(state).filter(s => s.status === 'member' && !s.dead);
                const caller = members.find(s => s.id === (raw.speakerId || event.npcId)) || members[0];
                const message = cleanText(raw.message, 400);
                if (!caller || !message) { reason = '缺少留守来电人或对话'; continue; }
                Object.assign(op, { op: 'radio-spawn', context: 'spire', expId: exp.expId, speakerId: caller.id, message });
            } else if (room) {
                Object.assign(op, { op: 'spire-story-spawn', expId: exp.expId, nodeId: node.id });
            }
            return { ok: true, event, op };
        }
        return { ok: false, reason };
    }

    async function dispatch(view, channel, exp, node, alert) {
        const { preview: state, config, scope } = view;
        const flight = alert ? `alert:${alert.id}` : channel;
        if (flights.has(flight) || !channelAvailable(state, channel, exp, alert)) return;
        const request = channel === 'camp' ? requestSquadEvent : requestEvent;
        if (!request) return;
        const key = resolveScopeKey();
        const current = () => enabled && resolveScopeKey() === key && latest
            && latest.preview.clock.totalSlots >= state.clock.totalSlots && channelAvailable(latest.preview, channel, exp, alert);
        flights.add(flight);
        lastError = '';
        notify();
        try {
            const input = { state, config, exp, node, alert, channel, shouldStart: current };
            if (channel === 'camp') input.recall = expeditionRecall(state, config, exp).recall;
            const result = await request(input);
            if (!current()) return;
            if (!result?.ok) { lastError = result?.reason || '导演出题失败'; return; }
            if (channel === 'room') {
                const run = latest.preview.expeditions.byId[exp.expId];
                if (run.prefetch?.targetNodeId !== node.id || run.currentFloor > node.floor
                    || (run.currentFloor === node.floor && !run.pendingStory)) return;
            } else if (result.event && !evaluateDirectorEventPreconditions(result.event, latest.preview).ok) return;
            const saved = await publish(result.op, latest.scope || scope);
            if (!saved?.ok) lastError = saved?.reason || '导演题目保存失败';
        } catch (error) {
            if (current()) lastError = error?.message || '导演请求失败';
        } finally {
            flights.delete(flight);
            notify();
        }
    }

    // 从客户端已读出的预览观察时段差值。初次装载、同段刷新或回退不补掷历史。
    function advance(view) {
        const state = view.preview;
        const slot = state.clock?.totalSlots;
        const key = resolveScopeKey();
        const previous = key === lastScope ? lastSlot : undefined;
        if (key !== lastScope) lastError = '';
        const previousAlerts = key === lastScope ? listAwayAlerts(latest?.preview) : [];
        latest = { preview: state, scope: view.scope };
        lastSlot = slot;
        lastScope = key;
        if (!enabled || !state.camp?.established || state.gameOver?.gameOver) return;
        const tasks = [];
        for (const alert of listAwayAlerts(state)) {
            if (!alert.call && alert.members.length && !previousAlerts.some(a => a.id === alert.id)) {
                tasks.push(dispatch(view, 'alert', null, null, alert));
            }
        }
        const active = Object.values(state.expeditions?.byId || {}).filter(exp => exp.status === 'active');
        const spire = active.find(exp => exp.spire);
        const target = spire?.prefetch;
        if (target && !target.event && shouldTriggerSpirePrefetch(spire)?.targetNodeId === target.targetNodeId
            && (spire.expId !== lastRoom?.expId || target.targetNodeId !== lastRoom?.nodeId || lastRoom.key !== key)) {
            const node = spire.spireMap.floors[target.targetFloor - 1][0];
            lastRoom = { expId: spire.expId, nodeId: node.id, key };
            tasks.push(dispatch(view, 'room', spire, node));
        }
        if (!target) lastRoom = null;
        if (slot > previous) {
            const delegated = !spire && active.find(exp => exp.mode === 'delegated' && exp.etaSlot > slot);
            for (let t = previous; t < slot; t++) {
                if (random() < EVENT_SLOT_CHANCE) tasks.push(dispatch(view, spire ? 'spire' : 'event', spire));
                if (delegated && random() < EVENT_SLOT_CHANCE) tasks.push(dispatch(view, 'camp', delegated));
            }
        }
        if (tasks.length) return Promise.all(tasks);
    }
    function subscribe(listener) {
        if (typeof listener !== 'function') return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function reset() {
        latest = lastSlot = lastRoom = null;
        lastScope = undefined;
        lastError = '';
        notify();
    }

    // M1 AI 动态世界导演：定期结合当前营地实况、伤亡与编年史，动态生成下一波压境未知威胁（线索总量 1~9 动态定标）
    let threatInFlight = false;
    async function generateDynamicThreatPlan({ state } = {}) {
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
        const members = listPresentNpcs(state);
        const presentNames = members.map((s) => `${npcPromptName(s)}(${s.roleTitle || '成员'})`);
        const pastTitles = (state.threat?.history || []).slice(-6).map((h) => h.title).filter(Boolean);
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
                    '5. clueBank 提供 3~9 条循序渐进的侦查/闲聊线索（先给模糊征兆，再点出威胁类型与攻击目标，最后揭示致命弱点），数量尽量贴合 maxIntel。每条线索必须符合所选类型的特征：',
                    'acid_rain 酸雨毒雾：黄绿酸云、刺鼻雾气、叶片焦蚀。',
                    'deep_freeze 极寒霜冻：气温骤降、墙面凝霜、水沟结冰。',
                    'zombie_horde 丧尸尸潮：腐臭、拖痕、成群游荡、墙面抓痕。',
                    'mutant_beasts 变异兽群：三趾兽印、鬃毛、低吼、夜间扑咬。',
                    'raider_ambush 武装掠夺：摩托车辙、烟头、弹壳、踩点记哨。',
                    'camp_hazard 营内急患：线路焦糊、污水渗漏、多人发热。',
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
                ].filter(Boolean).join('\n'),
            },
        ];

        const presetName = typeof getPresetName === 'function' ? String(getPresetName() || '').trim() : '';
        threatInFlight = true;
        try {
            const recall = { state, entities: [camp.name, ...members.map(s => s.name), ...pastTitles],
                query: [camp.name, `第${day}天`, `防御${camp.defense ?? 0}`, ...builtNames, ...pastTitles].filter(Boolean).join(' ') };
            const res = await secondaryLlm.request({ messages, recall }, {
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
        advance,
        requestEvent,
        generateDynamicThreatPlan,
        subscribe,
        reset,
    };
}
