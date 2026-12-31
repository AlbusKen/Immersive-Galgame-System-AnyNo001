// 营地统一属性过判定引擎（纯函数、确定性、零外部依赖）：
// 覆盖三大场景：
// 1. 设施使用过判定（化验水质 / 勘察泥垄 / 棚内套话 / 登墙巡哨 / 瞭望远眺 / 清创包扎 / 拆拣细活 / 熬制热汤）；
// 2. 同伴互动探问线索过判定（魅力套话 / 感知察言观色 + 好感信任加值）；
// 3. 营地特殊事件抉择过判定（部分高收益或线索抉择需过属性判定，成功给奖励/线索，失手走合理受挫结局）。
// 严禁在玩家文案中泄露原始骰点/DC 机制词，统一用沉浸式把握度标签呈现。

import { getSurvivorVitalTier } from './survivor-vitals.js';
import { getSkillCheckSpecialtyBonus } from './specialty-bonuses.js';

export const SKILL_STAT_LABELS = Object.freeze({
    str: '力量',
    dex: '敏捷',
    con: '体质',
    int: '智力',
    wis: '感知',
    cha: '魅力',
});

const VALID_STATS = new Set(Object.keys(SKILL_STAT_LABELS));

function hashFnv1a(text) {
    let h = 2166136261 >>> 0;
    const str = String(text ?? '');
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    // Murmur3 32-bit avalanche finalizer — 消除 FNV-1a 末尾公共后缀（如 |11）导致的低位偏斜
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
}

export function normalizeSkillStat(raw) {
    const k = String(raw || '').trim().toLowerCase();
    return VALID_STATS.has(k) ? k : 'wis';
}

export function getSkillStatLabel(stat) {
    return SKILL_STAT_LABELS[normalizeSkillStat(stat)] || '感知';
}

export function resolveProtagonistStatScore(state, stat, getAbilityScore = null) {
    const key = normalizeSkillStat(stat);
    if (typeof getAbilityScore === 'function') {
        try {
            const v = Number(getAbilityScore('lead', key));
            if (Number.isFinite(v) && v >= 1 && v <= 30) return Math.round(v);
        } catch { /* fall through */ }
    }
    const lead = state?.survivors?.byId?.lead;
    const direct = Number(lead?.abilities?.[key] ?? lead?.attributes?.[key] ?? lead?.stats?.[key]);
    if (Number.isFinite(direct) && direct >= 1 && direct <= 30) return Math.round(direct);
    const occ = String(state?.startConfig?.protagonist?.occupation || lead?.roleTitle || '').trim();
    const occMap = {
        退役工兵: { str: 14, dex: 12, con: 14, int: 13, wis: 11, cha: 10 },
        战地医护: { str: 10, dex: 12, con: 11, int: 15, wis: 14, cha: 12 },
        急诊医生: { str: 10, dex: 12, con: 11, int: 15, wis: 14, cha: 12 },
        荒原斥候: { str: 11, dex: 14, con: 12, int: 11, wis: 15, cha: 11 },
        拾荒向导: { str: 11, dex: 14, con: 12, int: 11, wis: 15, cha: 11 },
        拾荒木工: { str: 14, dex: 12, con: 13, int: 12, wis: 11, cha: 10 },
        前电力检修工: { str: 12, dex: 12, con: 12, int: 15, wis: 13, cha: 10 },
        旧电台主播: { str: 9, dex: 11, con: 11, int: 13, wis: 13, cha: 15 },
    };
    if (occMap[occ] && Number.isFinite(occMap[occ][key])) return occMap[occ][key];
    return 11;
}

export function resolveProtagonistVitalCheckMod(state) {
    const lead = state?.survivors?.byId?.lead;
    if (!lead) return 0;
    return Number(getSurvivorVitalTier(lead).checkMod) || 0;
}

export function abilityModifier(score) {
    const s = Number.isFinite(Number(score)) ? Number(score) : 10;
    return Math.floor((s - 10) / 2);
}

// 计算某次过判定的沉浸式把握度预览（供按钮标签展示，绝不暴露 DC/d20 字样）
export function previewCampSkillCheck({
    stat = 'wis', dc = 12, score = 11, bonus = 0,
    state, survivor, party, tags, context, specialtyBonus, specialtyName,
} = {}) {
    const normStat = normalizeSkillStat(stat);
    const statLabel = getSkillStatLabel(normStat);
    const mod = abilityModifier(score);
    const actors = party ?? survivor ?? state?.survivors?.byId?.lead ?? state?.startConfig?.protagonist;
    const match = actors && specialtyBonus == null
        ? getSkillCheckSpecialtyBonus(actors, { stat: normStat, tags, context }) : null;
    const extra = Math.max(0, Math.min(2, Math.round(Number(specialtyBonus ?? match?.bonus) || 0)));
    const name = String(specialtyName || match?.matchedName || '').trim();
    const note = extra ? `专精加持${name ? `(${name})` : ''} · ` : '';
    const needRoll = Math.max(1, Math.min(21, Math.round(Number(dc) || 12) - mod - Math.round(Number(bonus) || 0) - extra));
    // d20 中满足 roll >= needRoll 的概率（保留 1 必定失手、20 必定成功的自然张力）
    const successFaces = Math.max(1, Math.min(19, 21 - needRoll));
    const chancePct = Math.round((successFaces / 20) * 100);

    let graspLabel = '颇有变数';
    let graspTone = 'accent';
    if (chancePct >= 75) {
        graspLabel = '十拿九稳';
        graspTone = 'good';
    } else if (chancePct >= 55) {
        graspLabel = '把握较大';
        graspTone = 'good';
    } else if (chancePct < 38) {
        graspLabel = '风险颇高';
        graspTone = 'bad';
    }

    return {
        stat: normStat,
        statLabel,
        score: Math.round(Number(score) || 10),
        mod,
        bonus: Math.round(Number(bonus) || 0),
        dc: Math.round(Number(dc) || 12),
        chancePct,
        graspLabel,
        graspTone,
        ...(extra ? { specialtyBonus: extra, specialtyName: name } : {}),
        badgeText: `${statLabel}判定 · ${note}${graspLabel}`,
    };
}

export function passedCampSkillCheck(roll, total, dc) {
    return roll === 20 || (roll !== 1 && total >= dc);
}

// 执行确定性属性过判定（回放完全一致，且掷点不依赖 score 以保证属性越高严格单调更稳）
export function runCampSkillCheck({ seed = '', ...options } = {}) {
    const prev = previewCampSkillCheck(options);
    const h = hashFnv1a(`${seed}|${prev.stat}|${prev.dc}`);
    const roll = (h % 20) + 1;
    const total = roll + prev.mod + prev.bonus + (prev.specialtyBonus || 0);
    const passed = passedCampSkillCheck(roll, total, prev.dc);
    const tier = roll === 20
        ? 'crit_pass'
        : (roll === 1 ? 'crit_fail' : (passed ? 'pass' : 'fail'));
    const outcomeBadge = passed
        ? (tier === 'crit_pass' ? `${prev.statLabel}大成` : `${prev.statLabel}判定通过`)
        : `${prev.statLabel}判定失手`;
    return {
        ...prev,
        roll,
        total,
        passed,
        tier,
        outcomeBadge,
    };
}

// 悬念段提交后调用；只保存重放需要的程序事实，不生成可见徽标。
export function runEventCheck({ eventId, segmentIndex, check, state, getAbilityScore }) {
    const { stat, dc } = check;
    const score = resolveProtagonistStatScore(state, stat, getAbilityScore);
    const { roll, total, passed } = runCampSkillCheck({ state, stat, dc, score, seed: `${eventId}|${segmentIndex}` });
    return { eventId, segmentIndex, stat, dc, roll, modifier: total - roll, passed };
}
