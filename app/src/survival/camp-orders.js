// 阶段指令（Orders）与「废土基石三选一（Cornerstones）」纯函数引擎（Phase 3：借《风暴之城 Against the Storm》）：
// - 把 28 天长线拆成每 3~4 天即可兑现的短目标（Orders）；
// - 达成任一条指令后，确定性抽出 3 枚不重复的「废土基石」供玩家三选一，获得贯通经营与战斗的局内永久流派增益！
// 严禁导入 visual / host / core。

import { appendChronicleEntry } from './camp-chronicles.js';

function hashFnv1a(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

export const WASTELAND_CORNERSTONES = Object.freeze([
    {
        id: 'cs_fortified_draw',
        name: '战备工事',
        category: 'combat',
        tag: '战斗 · 抓牌',
        desc: '营地每有 15 点防御，战斗首回合主角额外抽 1 张牌（最多 +2）。',
    },
    {
        id: 'cs_spoils_of_war',
        name: '以战养营',
        category: 'hybrid',
        tag: '战斗 · 掠夺',
        desc: '每次战斗胜利自动缴获废铁 +4、口粮 +3 带回营地。',
    },
    {
        id: 'cs_veteran_might',
        name: '百战余威',
        category: 'combat',
        tag: '战斗 · 进攻',
        desc: '战斗开局主角自动获得 1 层力量，强压首轮节奏。',
    },
    {
        id: 'cs_field_suture',
        name: '战地包扎',
        category: 'combat',
        tag: '战斗 · 续航',
        desc: '战斗中每回合结束时主角自动回复 2 点生命。',
    },
    {
        id: 'cs_iron_bulwark',
        name: '铁壁掩体',
        category: 'combat',
        tag: '战斗 · 防御',
        desc: '战斗开局主角额外获得 +8 点格挡。',
    },
    {
        id: 'cs_field_distill',
        name: '野战配药',
        category: 'economy',
        tag: '经营 · 医疗',
        desc: '每日只要营地有净水产出，便顺手提纯 1 份药品。',
    },
    {
        id: 'cs_crew_synergy',
        name: '熟手班组',
        category: 'economy',
        tag: '经营 · 产能',
        desc: '营地在册成员达到 3 人及以上时，全部生产建筑效率 +20%。',
    },
    {
        id: 'cs_ration_discipline',
        name: '节流配给',
        category: 'economy',
        tag: '经营 · 减耗',
        desc: '全员每日口粮与净水消耗降低 15%。',
    },
    {
        id: 'cs_fast_rigging',
        name: '巧手速建',
        category: 'economy',
        tag: '经营 · 基建',
        desc: '每名施工工人每日额外提供 +0.4 建造力，大幅缩短工期。',
    },
    {
        id: 'cs_wasteland_repute',
        name: '荒原声望',
        category: 'social',
        tag: '招募 · 声望',
        desc: '新结识访客初始好感 +12，招募所需好感门槛降低 5 点。',
    },
    {
        id: 'cs_salvage_masters',
        name: '回收专家',
        category: 'expedition',
        tag: '探险 · 收益',
        desc: '外派代行小队带回的资源收益提升 +25%。',
    },
    {
        id: 'cs_iron_will',
        name: '钢铁意志',
        category: 'economy',
        tag: '士气 · 法令',
        desc: '营地士气下限锁定 ≥ 45，且战时加班令的每日士气损耗减半。',
    },
]);

export const CORNERSTONE_MAP = Object.freeze(
    Object.fromEntries(WASTELAND_CORNERSTONES.map((c) => [c.id, c])),
);

export const CAMP_ORDER_DEFS = Object.freeze([
    {
        id: 'ord_first_infra',
        unlockDay: 2,
        title: '站稳脚跟',
        goalText: '建成至少 2 座外围功能设施（除核心火塘外）',
        evaluate(state) {
            const count = Object.values(state?.camp?.lots || {}).filter((l) => l && l.ring > 0 && l.building).length;
            return { current: count, target: 2, done: count >= 2 };
        },
    },
    {
        id: 'ord_water_reserve',
        unlockDay: 3,
        title: '蓄水防旱',
        goalText: '营地净水存量达到 18 升或建成集水井',
        evaluate(state) {
            const water = Math.floor(Number(state?.camp?.resources?.water) || 0);
            const hasWell = Object.values(state?.camp?.lots || {}).some((l) => l?.building?.buildingId === 'well');
            return { current: hasWell ? 18 : Math.min(18, water), target: 18, done: hasWell || water >= 18 };
        },
    },
    {
        id: 'ord_first_expedition',
        unlockDay: 5,
        title: '外围侦察',
        goalText: '完成至少 1 次外出探险（亲征或小队代行均可）',
        evaluate(state) {
            const count = Object.values(state?.expeditions?.byId || {}).filter((e) => e && e.status === 'returned').length;
            return { current: count, target: 1, done: count >= 1 };
        },
    },
    {
        id: 'ord_expand_crew',
        unlockDay: 7,
        title: '招兵买马',
        goalText: '营地在册正式成员达到 3 人',
        evaluate(state) {
            const count = Object.values(state?.survivors?.byId || {}).filter((s) => s && s.status === 'member').length;
            return { current: count, target: 3, done: count >= 3 };
        },
    },
    {
        id: 'ord_ring2_wall',
        unlockDay: 9,
        title: '构筑防线',
        goalText: '建成锈铁围墙解锁第 2 环（防御 ≥ 15）',
        evaluate(state) {
            const def = Number(state?.camp?.defense) || 0;
            const ring = Number(state?.camp?.unlockedRing) || 1;
            return { current: Math.min(15, def), target: 15, done: ring >= 2 || def >= 15 };
        },
    },
    {
        id: 'ord_battle_prep',
        unlockDay: 12,
        title: '备战整军',
        goalText: '完成 1 次战备制作（热餐或便携军备）或击退 1 次袭击',
        evaluate(state) {
            const crafted = Boolean(state?.camp?.battleBuff)
                || Object.values(state?.camp?.tacticalBag || {}).some((n) => Number(n) > 0)
                || (state?.chronicles || []).some((c) => (c.tags || []).includes('战备制作'));
            const raided = (state?.raids?.history || []).some((r) => r.outcome === 'repelled');
            const done = crafted || raided;
            return { current: done ? 1 : 0, target: 1, done };
        },
    },
    {
        id: 'ord_fortress_lv2',
        unlockDay: 16,
        title: '铁壁升级',
        goalText: '营地防御达到 30（或任意建筑升至 Lv.2 且累计建成 4 座设施）',
        evaluate(state) {
            const def = Number(state?.camp?.defense) || 0;
            const lv2 = Object.values(state?.camp?.lots || {}).some((l) => l?.building && (l.building.level || 1) >= 2);
            const built = Object.values(state?.camp?.lots || {}).filter((l) => l && l.ring > 0 && l.building).length;
            const done = def >= 30 || (lv2 && built >= 4);
            return { current: done ? 30 : Math.min(30, def), target: 30, done };
        },
    },
    {
        id: 'ord_full_moon_stand',
        unlockDay: 22,
        title: '决战满月',
        goalText: '击退第 28 天铁锈帮总攻或累计完成 3 次探险',
        evaluate(state) {
            const cleared = Boolean(state?.milestones?.fullMoonCleared);
            const exps = Object.values(state?.expeditions?.byId || {}).filter((e) => e && e.status === 'returned').length;
            const done = cleared || exps >= 3;
            return { current: done ? 3 : Math.min(3, exps), target: 3, done };
        },
    },
]);

export function createInitialOrdersState() {
    return {
        claimedOrderIds: [],
        cornerstones: [],
    };
}

export function hasCornerstone(stateOrCamp, cornerstoneId) {
    const list = stateOrCamp?.orders?.cornerstones || stateOrCamp?.cornerstones || [];
    return Array.isArray(list) && list.includes(cornerstoneId);
}

export function getCornerstoneDefs(state) {
    const ids = Array.isArray(state?.orders?.cornerstones) ? state.orders.cornerstones : [];
    return ids.map((id) => CORNERSTONE_MAP[id]).filter(Boolean);
}

// 为某条已达成的指令确定性抽出 3 枚尚未持有的废土基石候选
export function offerCornerstonesForOrder(state, orderId, sessionId = 'default') {
    const owned = new Set(Array.isArray(state?.orders?.cornerstones) ? state.orders.cornerstones : []);
    const pool = WASTELAND_CORNERSTONES.filter((c) => !owned.has(c.id));
    if (pool.length <= 3) return pool;
    const shuffled = pool.slice().sort((a, b) => {
        const ha = hashFnv1a(`cs-pick|${sessionId}|${orderId}|${a.id}`);
        const hb = hashFnv1a(`cs-pick|${sessionId}|${orderId}|${b.id}`);
        return ha - hb;
    });
    return shuffled.slice(0, 3);
}

// 返回当前界面应展示的至多 2 条活跃阶段指令（优先展示已达成可领基石的指令）
export function listActiveOrders(state, sessionId = 'default') {
    if (!state?.camp || state.camp.established === false) return [];
    const day = Number(state.clock?.day) || 1;
    const claimed = new Set(Array.isArray(state.orders?.claimedOrderIds) ? state.orders.claimedOrderIds : []);
    const candidates = [];
    for (const def of CAMP_ORDER_DEFS) {
        if (claimed.has(def.id)) continue;
        if (day < def.unlockDay) continue;
        const progress = def.evaluate(state);
        candidates.push({
            id: def.id,
            title: def.title,
            goalText: def.goalText,
            unlockDay: def.unlockDay,
            current: progress.current,
            target: progress.target,
            done: Boolean(progress.done),
            choices: progress.done ? offerCornerstonesForOrder(state, def.id, sessionId) : [],
        });
    }
    candidates.sort((a, b) => Number(b.done) - Number(a.done) || a.unlockDay - b.unlockDay);
    return candidates.slice(0, 2);
}

export function applyCornerstonePick(state, op, { sessionId = 'default' } = {}) {
    if (!state) return { ok: false, reason: 'state-missing' };
    if (!state.orders) state.orders = createInitialOrdersState();
    const orderId = String(op?.orderId || '').trim();
    const cornerstoneId = String(op?.cornerstoneId || '').trim();
    const orderDef = CAMP_ORDER_DEFS.find((d) => d.id === orderId);
    if (!orderDef) return { ok: false, reason: 'order-not-found', message: `未知阶段指令：${orderId}` };
    if (state.orders.claimedOrderIds.includes(orderId)) {
        return { ok: false, reason: 'order-already-claimed', message: `指令「${orderDef.title}」已领取过基石` };
    }
    const check = orderDef.evaluate(state);
    if (!check.done) return { ok: false, reason: 'order-not-completed', message: `指令「${orderDef.title}」尚未达成` };
    const cs = CORNERSTONE_MAP[cornerstoneId];
    if (!cs) return { ok: false, reason: 'cornerstone-not-found', message: `未知废土基石：${cornerstoneId}` };
    if (state.orders.cornerstones.includes(cornerstoneId)) {
        return { ok: false, reason: 'cornerstone-duplicate', message: `已持有基石「${cs.name}」` };
    }

    state.orders.claimedOrderIds.push(orderId);
    state.orders.cornerstones.push(cornerstoneId);
    if (state.camp) state.camp.cornerstones = state.orders.cornerstones.slice();

    const day = state.clock?.day || 1;
    appendChronicleEntry(state, {
        id: `chr_cs_${orderId}_${cornerstoneId}`,
        kind: 'event',
        day,
        title: `第${day}天·确立废土基石「${cs.name}」`,
        overview: `达成阶段指令「${orderDef.title}」，确立据点基石「${cs.name}」。`,
        details: cs.desc,
        impact: `永久生效：${cs.name}（${cs.tag}）`,
        participants: [],
        location: state.camp?.name || '据点',
        outcome: 'cornerstone',
        tags: ['阶段指令', '废土基石'],
    });
    return { ok: true, order: orderDef, cornerstone: cs, sessionId };
}
