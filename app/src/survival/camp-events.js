// 营地每日概率特殊事件纯函数引擎（地图特殊气泡 + 点击触发正文与填表 + 忽略变动后果）：
// - 每日按确定性种子概率刷出紧急事件、NPC 主动邀约或废土奇遇；
// - 地图上亮起特殊气泡；点击前往后记录 event-trigger 并进入酒馆正文生成与正常填表；
// - 若放任不管（跨日过期或主动忽略），自动结算资源/士气/好感变动并写入纪要。
// - 严禁导入 visual / host / core。

import { applyResourceChange, getResourceDefsMap } from './camp-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { applyAutonomousEventResolution, evaluateAutonomousEventHandling } from './camp-npc-autonomy.js';

function hashFnv1a(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function createPrng(seedText) {
    let a = hashFnv1a(seedText) || 0x9e3779b9;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function createInitialEventsState() {
    return {
        byId: {},
        spawnedDays: [],
        ops: [],
    };
}

const URGENT_TEMPLATES = Object.freeze([
    {
        code: 'filter_leak',
        badgeLabel: '滤芯渗漏',
        title: '储水桶接口突发渗漏',
        summary: '营地储水装置接头松动漏水，急需检查修补。',
        anchorType: 'lot',
        anchorId: 'lot-1b',
        xPct: 50,
        yPct: 64,
        onIgnore: { resources: { water: -3 }, morale: -4, note: '渗漏未及时处理，损失 3 份净水，营地士气下降。' },
    },
    {
        code: 'perimeter_noise',
        badgeLabel: '围墙异响',
        title: '营地外围传来可疑脚步声',
        summary: '北侧废墟阴影里有不明动静，疑似踩点或野兽摸近。',
        anchorType: 'lot',
        anchorId: 'lot-1d',
        xPct: 50,
        yPct: 22,
        onIgnore: { resources: { wood: -2, scrap: -2 }, morale: -5, note: '放任外围异响不管，夜里被摸走部分建材，众人不安。' },
    },
    {
        code: 'injured_knocker',
        badgeLabel: '伤员求救',
        title: '南门外有负伤流民叩门求救',
        summary: '一名满身尘土的陌路人跌在南路口喊救命，身份不明。',
        anchorType: 'coord',
        anchorId: 'south-gate',
        xPct: 45,
        yPct: 79,
        onIgnore: { morale: -5, note: '无人理会门外求救声，次日人已消失，营地气氛沉闷。' },
    },
    {
        code: 'hearth_spark',
        badgeLabel: '柴堆冒烟',
        title: '工棚旁的干柴堆窜起火星',
        summary: '风向突变把火星卷向建材堆，需要立刻上前扑救。',
        anchorType: 'lot',
        anchorId: 'lot-1a',
        xPct: 74,
        yPct: 42,
        onIgnore: { resources: { wood: -4 }, morale: -4, note: '火星引燃了边缘柴垛，白白烧毁 4 根木材。' },
    },
]);

const NPC_VISIT_TEMPLATES = Object.freeze([
    {
        code: 'npc_hangout',
        badgeSuffix: '找你聊聊',
        titleTpl: '{npc}端着热茶找你歇脚',
        summaryTpl: '{npc}难得偷闲，在火塘边朝你招手想一起坐会儿闲聊。',
        onIgnore: { favorDelta: -4, morale: -2, noteTpl: '一直没去赴约，{npc}等久了有些失落。' },
    },
    {
        code: 'npc_find',
        badgeSuffix: '有新发现',
        titleTpl: '{npc}拉你去看刚翻出的旧物件',
        summaryTpl: '{npc}在废墟砖缝里摸出样稀罕东西，兴冲冲想先拿给你瞧瞧。',
        onIgnore: { favorDelta: -3, morale: -1, noteTpl: '{npc}见你抽不开身，只好默默把东西收了起来。' },
    },
    {
        code: 'npc_confide',
        badgeSuffix: '想谈心事',
        titleTpl: '{npc}神色犹豫，想私下跟你说几句话',
        summaryTpl: '{npc}站在角落张望了半天，似乎有关于营地或过往的心事。',
        onIgnore: { favorDelta: -5, morale: -3, noteTpl: '{npc}憋了一肚子话没处说，情绪变得低落疏离。' },
    },
]);

const ANOMALY_TEMPLATES = Object.freeze([
    {
        code: 'radio_signal',
        badgeLabel: '电台信号',
        title: '破旧收音机突然传出断续人声',
        summary: '电流杂音里夹着一串坐标与求救呼号，信号随时会断。',
        anchorType: 'lot',
        anchorId: 'lot-core',
        xPct: 50,
        yPct: 41,
        onIgnore: { morale: -2, note: '没来得及调频记录，电台信号彻底沉寂。' },
    },
    {
        code: 'wandering_trader',
        badgeLabel: '行商招手',
        title: '独行拾荒行商在西口停下脚步',
        summary: '一名背着铁皮箱的行商冲营地挥手，似乎愿意以物易物或透露消息。',
        anchorType: 'coord',
        anchorId: 'west-gate',
        xPct: 24,
        yPct: 60,
        onIgnore: { morale: -1, note: '无人出面交涉，行商摇摇头转身消失在风沙里。' },
    },
    {
        code: 'cellar_crack',
        badgeLabel: '旧窖暗格',
        title: '砖窖墙脚塌开一道暗格缝隙',
        summary: '碎砖滑落后露出一截带锁铁盒，不知里面封着补给还是隐患。',
        anchorType: 'lot',
        anchorId: 'lot-1c',
        xPct: 26,
        yPct: 42,
        onIgnore: { morale: -1, note: '夜风灌塌了残墙，暗格再次被碎石掩埋。' },
    },
]);

function getActiveExpeditionMemberSet(state) {
    const out = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp && exp.status === 'active') {
            for (const id of exp.squad || []) out.add(id);
        }
    }
    return out;
}

export function listActiveSpecialEvents(state) {
    return Object.values(state?.events?.byId || {}).filter((ev) => ev && ev.status === 'active');
}

// 每日按确定性概率刷新 0~1 个特殊地图气泡事件
export function rollDailySpecialEvent(state, config, { sessionId = 'default', day = 1, force = false } = {}) {
    if (!state || !state.camp || state.camp.established === false) return null;
    if (!state.events) state.events = createInitialEventsState();
    const targetDay = Math.max(1, Number(day) || state.clock?.day || 1);
    if (state.events.spawnedDays.includes(targetDay)) return null;
    state.events.spawnedDays.push(targetDay);

    // 若当天已有未处理的活跃特殊气泡，不堆叠过多干扰
    const existingActive = listActiveSpecialEvents(state);
    if (existingActive.length >= 2) return null;

    const rand = createPrng(`special-event|${sessionId}|day-${targetDay}`);
    // 每天约 65% 概率触发特殊气泡；第 2 天（首次正式进入营地日常）保底刷出 1 个以便体验鲜活营地
    const roll = rand();
    const shouldSpawn = force || targetDay === 2 || roll < 0.65;
    if (!shouldSpawn) return null;

    const outIds = getActiveExpeditionMemberSet(state);
    const presentNpcs = Object.values(state.survivors?.byId || {}).filter(
        (s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild') && !outIds.has(s.id),
    );

    const kindRoll = rand();
    let kind = 'urgent';
    if (presentNpcs.length > 0 && kindRoll < 0.44) kind = 'npc_visit';
    else if (kindRoll < 0.74) kind = 'urgent';
    else kind = 'anomaly';

    const eventId = `ev_d${targetDay}_${kind}_${Math.floor(rand() * 9000 + 1000)}`;
    let record;

    if (kind === 'npc_visit' && presentNpcs.length > 0) {
        const npc = presentNpcs[Math.floor(rand() * presentNpcs.length) % presentNpcs.length];
        const tpl = NPC_VISIT_TEMPLATES[Math.floor(rand() * NPC_VISIT_TEMPLATES.length) % NPC_VISIT_TEMPLATES.length];
        const npcName = npc.name || npc.id;
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'npc_visit',
            code: tpl.code,
            badgeLabel: `${npcName}${tpl.badgeSuffix}`,
            title: tpl.titleTpl.replace(/\{npc\}/g, npcName),
            summary: tpl.summaryTpl.replace(/\{npc\}/g, npcName),
            anchorType: 'npc',
            anchorId: npc.id,
            npcId: npc.id,
            npcName,
            xPct: 50,
            yPct: 45,
            status: 'active',
            onIgnore: {
                favorDelta: tpl.onIgnore.favorDelta || -4,
                morale: tpl.onIgnore.morale || -2,
                resources: null,
                note: tpl.onIgnore.noteTpl.replace(/\{npc\}/g, npcName),
            },
        };
    } else if (kind === 'anomaly') {
        const tpl = ANOMALY_TEMPLATES[Math.floor(rand() * ANOMALY_TEMPLATES.length) % ANOMALY_TEMPLATES.length];
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'anomaly',
            code: tpl.code,
            badgeLabel: tpl.badgeLabel,
            title: tpl.title,
            summary: tpl.summary,
            anchorType: tpl.anchorType,
            anchorId: tpl.anchorId,
            npcId: null,
            npcName: '',
            xPct: tpl.xPct,
            yPct: tpl.yPct,
            status: 'active',
            onIgnore: { ...tpl.onIgnore },
        };
    } else {
        const tpl = URGENT_TEMPLATES[Math.floor(rand() * URGENT_TEMPLATES.length) % URGENT_TEMPLATES.length];
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'urgent',
            code: tpl.code,
            badgeLabel: tpl.badgeLabel,
            title: tpl.title,
            summary: tpl.summary,
            anchorType: tpl.anchorType,
            anchorId: tpl.anchorId,
            npcId: null,
            npcName: '',
            xPct: tpl.xPct,
            yPct: tpl.yPct,
            status: 'active',
            onIgnore: {
                morale: tpl.onIgnore.morale || -4,
                resources: tpl.onIgnore.resources ? { ...tpl.onIgnore.resources } : null,
                note: tpl.onIgnore.note,
            },
        };
    }

    state.events.byId[eventId] = record;
    return record;
}

function applyIgnoreConsequence(state, config, ev, reasonNote = '') {
    const pen = ev?.onIgnore || {};
    const effects = [];
    const resDefs = getResourceDefsMap(config);
    if (pen.resources && state.camp) {
        for (const [resId, delta] of Object.entries(pen.resources)) {
            if (!Number.isFinite(Number(delta)) || Number(delta) === 0) continue;
            if (Object.prototype.hasOwnProperty.call(state.camp.resources || {}, resId)) {
                applyResourceChange(state.camp, config, resId, Number(delta));
                effects.push(`${resDefs.get(resId)?.name || resId}${delta > 0 ? '+' : ''}${delta}`);
            }
        }
    }
    if (Number.isFinite(Number(pen.morale)) && Number(pen.morale) !== 0 && state.camp) {
        state.camp.morale = Math.max(0, Math.min(100, Math.round((Number(state.camp.morale) || 0) + Number(pen.morale))));
        effects.push(`士气${pen.morale > 0 ? '+' : ''}${pen.morale}`);
    }
    if (ev.npcId && Number.isFinite(Number(pen.favorDelta)) && Number(pen.favorDelta) !== 0) {
        const surv = state.survivors?.byId?.[ev.npcId];
        if (surv && surv.dims) {
            surv.dims.好感 = Math.max(-100, Math.min(100, (Number(surv.dims.好感) || 0) + Number(pen.favorDelta)));
            effects.push(`${surv.name}好感${pen.favorDelta > 0 ? '+' : ''}${pen.favorDelta}`);
        }
    }

    const note = pen.note || `未处理「${ev.title}」，引发了连锁变动。`;
    const impactText = effects.length ? effects.join('、') : '营地士气受挫';
    const effectStr = effects.length ? `（${impactText}）` : '';
    const line = `[未处理事件] ${ev.title}：${note}${effectStr}`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    state.pendingBriefLines.push(line);

    const overview = `「${ev.title}」未能及时处置，最终引发据点变动。`;
    const details = `${ev.summary || ev.title}${reasonNote ? ` ${reasonNote}` : ''} ${note}`.trim();

    appendChronicleEntry(state, {
        id: `chr_ev_ign_${ev.id}`,
        kind: 'event',
        day: state.clock?.day || ev.day || 1,
        slotName: state.clock?.slotName || '',
        title: `第${ev.day}天·未处理「${ev.badgeLabel || ev.title}」`,
        overview,
        details,
        impact: impactText,
        summary: `【第${ev.day}天｜营地变动纪要】${overview}${note}${effectStr}`,
        participants: ev.npcName ? [ev.npcName] : [],
        location: state.camp?.name || '据点',
        outcome: 'ignored',
        tags: ['未处理', ev.kind === 'urgent' ? '突发险情' : '营地事件'],
        source: 'special-event',
    });
    return { line, effects };
}

function isProtagonistAwayOnExpedition(state) {
    return Object.values(state?.expeditions?.byId || {}).some(
        (exp) => exp && exp.status === 'active' && (exp.mode === 'led' || (Array.isArray(exp.squad) && exp.squad.includes('lead'))),
    );
}

// 主角不在据点（外出探险）期间：留守且符合特质的 NPC 会按自主行为算法主动上前处理突发事件，结果完整落账并记入纪要
export function settleLeadAwayAutonomousEvents(state, config, { sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId || !isProtagonistAwayOnExpedition(state)) return [];
    const resolved = [];
    for (const ev of Object.values(state.events.byId)) {
        if (!ev || ev.status !== 'active') continue;
        const decision = evaluateAutonomousEventHandling(state, ev, {
            sessionId,
            triggerReason: 'lead-away',
            getAbilityScore,
        });
        if (!decision.intervened) continue;
        const applied = applyAutonomousEventResolution(state, config, ev, decision);
        if (applied) {
            resolved.push({
                eventId: ev.id,
                title: ev.title,
                autoHandled: true,
                actorId: decision.actor.id,
                actorName: decision.actor.name,
                helperId: decision.helper?.id || null,
                tier: decision.tier,
                outcomeLabel: decision.outcomeLabel,
                effects: applied.effects,
                chronicle: applied.chronicle,
            });
        }
    }
    return resolved;
}

// 跨日结算：未理会的过期特殊事件先经 NPC 自主行为算法判定（特质匹配的留守同伴可能主动出手），若无人出手再结算过期变动后果
export function settleExpiredSpecialEvents(state, config, { currentDay = 1, sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId) return [];
    const settled = [];
    const leadAway = isProtagonistAwayOnExpedition(state);
    for (const ev of Object.values(state.events.byId)) {
        if (!ev || ev.status !== 'active') continue;
        if (currentDay <= (ev.expiresDay || ev.day || 1)) continue;
        const decision = evaluateAutonomousEventHandling(state, ev, {
            sessionId,
            triggerReason: leadAway ? 'lead-away' : 'unhandled',
            getAbilityScore,
        });
        if (decision.intervened) {
            const applied = applyAutonomousEventResolution(state, config, ev, decision);
            if (applied) {
                settled.push({
                    eventId: ev.id,
                    title: ev.title,
                    autoHandled: true,
                    actorName: decision.actor.name,
                    tier: decision.tier,
                    outcomeLabel: decision.outcomeLabel,
                    effects: applied.effects,
                });
                continue;
            }
        }
        ev.status = 'expired';
        const res = applyIgnoreConsequence(state, config, ev, decision.reasonText || '');
        settled.push({ eventId: ev.id, title: ev.title, autoHandled: false, ...res });
    }
    return settled;
}

export function applyEventTriggerOp(state, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (ev.status !== 'active') return { ok: true, event: ev, alreadyHandled: true };
    ev.status = 'triggered';
    ev.resolution = op.resolution || 'handled';
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: ev };
}

export function applyEventIgnoreOp(state, config, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (ev.status !== 'active') return { ok: true, event: ev, alreadyHandled: true };
    // 玩家选择不管或无暇处理时，同样评估场上符合特质的留守同伴是否会主动接手处理
    const decision = evaluateAutonomousEventHandling(state, ev, {
        sessionId: ctx?.sessionId || state.startConfig?.seed || 'default',
        triggerReason: isProtagonistAwayOnExpedition(state) ? 'lead-away' : 'unhandled',
        getAbilityScore: ctx?.getAbilityScore || null,
    });
    if (decision.intervened) {
        const applied = applyAutonomousEventResolution(state, config, ev, decision);
        state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal, autoHandledBy: decision.actor.id });
        return { ok: true, event: ev, autoHandled: true, resolution: applied?.resolution || null };
    }
    ev.status = 'ignored';
    const res = applyIgnoreConsequence(state, config, ev, decision.reasonText || '');
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: ev, autoHandled: false, consequence: res };
}

export function applyBodyEventResolveTags(state, tags) {
    if (!state?.events?.byId) return { resolved: [] };
    const resolved = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'event-resolve') continue;
        const [eventId, note = ''] = tag.parts || [];
        const ev = state.events.byId[eventId]
            || Object.values(state.events.byId).find((x) => x.status === 'active' && (x.title === eventId || x.badgeLabel === eventId));
        if (!ev) continue;
        ev.status = 'resolved';
        ev.resolution = note || '正文已处理';
        resolved.push(ev.id);
    }
    return { resolved };
}

export function buildSpecialEventPrompt({
    event,
    camp = {},
    clock = {},
    targetNpc = null,
    nearbyNpcs = [],
    recalledChroniclesPrompt = '',
} = {}) {
    const campName = camp?.name || '据点';
    const day = clock?.day || 1;
    const slotName = clock?.slotName || '白天';
    const kindName = { urgent: '营地紧急事件', npc_visit: '同伴主动来访', anomaly: '营地突发奇遇' }[event?.kind] || '营地特殊事件';
    const nearbyList = (Array.isArray(nearbyNpcs) ? nearbyNpcs : []).filter((s) => s && s.id !== targetNpc?.id && s.id !== 'lead');

    const lines = [
        `我在「${campName}」注意到一处突发状况——${event?.title || '营地事件'}，立刻走上前查看并处理。`,
        '',
        `[营地特殊事件 · 第 ${day} 天 ${slotName} · ${kindName}]`,
        `事件编号：${event?.id || ''}`,
        `事件摘要：${event?.summary || event?.title || ''}`,
        `营地士气：${camp?.morale ?? 60}/100`,
        targetNpc ? `关联角色：${targetNpc.name}（${targetNpc.roleTitle || '幸存者'}，好感 ${targetNpc.dims?.好感 ?? 0}${targetNpc.appearance ? `；外貌着装：${targetNpc.appearance}` : ''}）` : '',
        nearbyList.length ? `周围不远处还有其他人在场：${nearbyList.map((s) => `${s.name}（${s.roleTitle || '幸存者'}${s.appearance ? `，${s.appearance.slice(0, 42)}` : ''}）`).join('、')}，若有动静可能自然凑过来搭话或帮忙。` : '',
        recalledChroniclesPrompt || '',
        '请以 IGS 舞台剧本格式展开该特殊事件的交互经过，并在文末附带实际发生的结果标签：[surv:event-resolve|' + (event?.id || 'event') + '|简短结果]、[surv:chronicle|简短纪要标题|一句话核心概要|经过详情（2~3句）|物资与关系变动]，如有数值变动按需附 [surv:favor|角色名|上升/大涨/下降|原因]、[surv:res|资源|±数量|原因]、[surv:morale|±数值|原因]。',
    ].filter(Boolean);

    return lines.join('\n');
}
