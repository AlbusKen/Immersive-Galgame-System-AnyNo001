// 现实走表的纯计算；锚点只存在于打开的营地面板。
// 核心规则（2026-12-03 助手终版裁决）：
// 1. 现实时间与游戏时间按同一把尺子同步推进（默认 现实 10 分钟 = 游戏 1 整天，即 2 分 30 秒 = 1 时段）；
// 2. 只有存在「正在进行的项目」（建造/升级且有人手、工坊/反制/抢修/侦查队列、或外出委派搜刮）时，才随现实时间推进；
// 3. 项目全部完工、或左上角「未知威胁倒计时」归零瞬间，自动停表（绝不离线空耗粮水或直接炸家！）；
// 4. 游戏内手动点击「休整 +1」或「结束今日 (+N)」与现实经过对应时长完全等价；
// 5. 根据当前时段与段内进度连续计算四段阳光光影（清晨→白天→黄昏→夜晚）。
// 严禁导入 visual / host / core。

import {
    buildTiming, formatDurationMmSs, formatSlotsAndRealTime, MINUTES_PER_DAY, MINUTES_PER_SLOT,
    minutesToBoundary, minutesToCompletion, SLOTS_PER_DAY, workMinutesLeft,
} from './clock.js';
import { computeOrderEfficiencyMult, isProtagonistAway } from './camp-intrigue-engine.js';
import { DEFAULT_REALTIME_DAY_MS, clampRealtimeDayMs } from './world-clock-sync.js';

export { formatDurationMmSs, formatSlotsAndRealTime };

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

// 24 小时游戏时计换算：4 时段 = 24 小时（清晨 06:00 → 正午 12:00 → 黄昏 18:00 → 深夜 00:00 → 次日 06:00）
// 默认 8 分钟 = 1 游戏日，即现实每 1 秒 = 游戏 3 分钟，每 20 秒 = 游戏 1 小时。
export function computeGameClock24h(clock = {}) {
    const day = Math.max(1, Number(clock?.day) || 1);
    const rawSlot = Number.isInteger(clock?.slot)
        ? clock.slot
        : (Number.isInteger(clock?.slotIndex) ? clock.slotIndex : 0);
    const slot = ((rawSlot % SLOTS_PER_DAY) + SLOTS_PER_DAY) % SLOTS_PER_DAY;
    const elapsedGameMin = slot * MINUTES_PER_SLOT + (clock?.minute ?? 0);
    const dayFraction = elapsedGameMin / MINUTES_PER_DAY;
    const minutesOfDay = (6 * 60 + elapsedGameMin) % MINUTES_PER_DAY;
    const hour = Math.floor(minutesOfDay / 60);
    const minute = minutesOfDay % 60;
    const pad = (n) => String(n).padStart(2, '0');
    const hhmm = `${pad(hour)}:${pad(minute)}`;
    const phaseKey = slot === 0 ? 'morning' : (slot === 1 ? 'noon' : (slot === 2 ? 'dusk' : 'night'));
    const phaseLabel = hour >= 5 && hour < 11
        ? '清晨'
        : (hour >= 11 && hour < 17 ? '正午' : (hour >= 17 && hour < 21 ? '黄昏' : '深夜'));
    // 表盘角度：06:00 为 0deg，顺时针一圈 360deg 走完 24 小时
    const dialDeg = Math.round(dayFraction * 360);
    const dayProgressPct = Math.round(dayFraction * 1000) / 10;
    return {
        day,
        slot,
        hour,
        minute,
        hhmm,
        phaseKey,
        phaseLabel,
        dialDeg,
        dayProgressPct,
        dayFraction,
    };
}

// 盘点当前营地所有「正在运行、应驱动现实时间推进」的活跃项目
export function listActiveRealtimeProjects(state, dayMs = DEFAULT_REALTIME_DAY_MS) {
    const cleanDayMs = clampRealtimeDayMs(dayMs);
    const slotMs = cleanDayMs / SLOTS_PER_DAY;
    const tasks = [];
    const byMinute = state?.clock?.mode === 'minute';
    const camp = state?.camp;
    const orderMult = byMinute ? computeOrderEfficiencyMult(camp, isProtagonistAway(state)) : null;

    // 1. 有工人值守的建造 / 升级工程（1 游戏日 = 4 时段 = dayMs，按 buildPower 精确折算剩余工期）
    for (const lot of Object.values(camp?.lots || {})) {
        const proj = lot?.project;
        if (!proj) continue;
        if (byMinute) {
            const timing = buildTiming(proj, orderMult);
            if (!timing) continue;
            const remainingSlots = timing.minutes / MINUTES_PER_SLOT;
            const progressRatio = proj.progress / proj.buildDays;
            tasks.push({
                id: `build:${lot.id}`,
                kind: proj.kind === 'upgrade' ? 'upgrade' : 'build',
                lotId: lot.id,
                label: `${lot.label || lot.id}·${proj.kind === 'upgrade' ? '扩建' : '施工'}`,
                totalMs: remainingSlots * slotMs / (1 - progressRatio),
                remainingMs: remainingSlots * slotMs,
                remainingSlots,
                progressRatio,
            });
            continue;
        }
        const workers = Array.isArray(proj.workers) ? proj.workers.length : 0;
        if (workers <= 0) continue; // 缺工停工的工程不驱动实时时钟
        const buildDays = Math.max(1, Number(proj.buildDays) || 1);
        const progress = Math.max(0, Number(proj.progress) || 0);
        const buildPower = Math.max(0.5, Number(proj.buildPower) || 1);
        const remDays = Math.max(0.25, (buildDays - progress) / buildPower);
        // 每天跨午夜推进一次 buildDays：准确剩余时段 = 当前日剩余时段 + (ceil(remDays) - 1) * 4
        const curSlot = Number.isInteger(state?.clock?.slot) ? state.clock.slot : 0;
        const slotsToNextDawn = Math.max(1, SLOTS_PER_DAY - curSlot);
        const remBuildDaysInt = Math.max(1, Math.ceil(remDays));
        const remSlots = slotsToNextDawn + (remBuildDaysInt - 1) * SLOTS_PER_DAY;
        const totalBuildSlots = Math.max(remSlots, Math.ceil(buildDays / buildPower) * SLOTS_PER_DAY);
        tasks.push({
            id: `build:${lot.id}`,
            kind: proj.kind === 'upgrade' ? 'upgrade' : 'build',
            lotId: lot.id,
            label: `${lot.label || lot.id}·${proj.kind === 'upgrade' ? '扩建' : '施工'}`,
            totalMs: totalBuildSlots * slotMs,
            remainingMs: remSlots * slotMs,
            remainingSlots: remSlots,
            progressRatio: clamp(1 - remSlots / totalBuildSlots, 0, 0.99),
        });
    }

    // 2. 工坊 / 反制布置 / 设施抢修 / 主动侦查 实时作业队列（30s ~ 180s+）
    const queue = Array.isArray(camp?.workQueue) ? camp.workQueue : [];
    for (const job of queue) {
        if (!job || job.status !== 'running') continue;
        const totalSlots = Math.max(0.05, Number(job.durationSlots) || 0.3);
        const doneSlots = Math.max(0, Number(job.progressSlots) || 0);
        const remSlots = byMinute ? workMinutesLeft(job) / MINUTES_PER_SLOT : Math.max(0, totalSlots - doneSlots);
        if (remSlots <= 1e-6) continue;
        tasks.push({
            id: job.id,
            kind: job.kind || 'prep',
            targetId: job.targetId || null,
            label: job.label || job.id,
            totalMs: Math.round(totalSlots * slotMs),
            remainingMs: Math.round(remSlots * slotMs),
            remainingSlots: remSlots,
            progressRatio: clamp(doneSlots / totalSlots, 0, 0.99),
        });
    }

    // 3. 委派外出搜刮小队（不含主线带队等待 AI 的小队）
    const totalSlotsNow = Number(state?.clock?.totalSlots) || 0;
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (!exp || exp.status !== 'active' || exp.mode !== 'delegated') continue;
        const dueSlot = Number.isFinite(Number(exp.etaSlot)) ? Number(exp.etaSlot) : Number(exp.dueTotalSlots);
        const slotsToReturn = Number.isFinite(dueSlot)
            ? Math.max(1, dueSlot - totalSlotsNow)
            : Math.max(1, Number(exp.travelSlots) || 2);
        const remSlots = byMinute ? minutesToBoundary(state.clock, slotsToReturn) / MINUTES_PER_SLOT : slotsToReturn;
        tasks.push({
            id: `exp:${exp.expId}`,
            kind: 'expedition',
            expId: exp.expId,
            label: `外勤搜刮·${exp.destName || exp.destId || '荒原'}`,
            totalMs: Math.max(1, Number(exp.travelSlots) || 2) * slotMs,
            remainingMs: Math.round(remSlots * slotMs),
            remainingSlots: remSlots,
            progressRatio: 0.2,
        });
    }

    return tasks;
}

// elapsedMs 只包括本次可见期间的增量；pendingMinutes 是该预览态之后已累计的整分钟。
// 到达任一结算点立即交账，下一次必须用回放后的状态重新判断能否继续走表。
export function computeRealtimeMinutes({ state, pendingMinutes = 0, elapsedMs, dayMs = DEFAULT_REALTIME_DAY_MS, speed = state.clock.speed }) {
    const stop = stoppedBy => ({ minutes: 0, shouldFlush: pendingMinutes > 0, stoppedBy });
    if (speed === 0) return stop('paused');
    const trips = Object.values(state.expeditions?.byId || {}).filter(exp => exp?.status === 'active');
    if (trips.some(exp => exp.mode === 'led')) return stop('lead-expedition');
    const threat = state.threat?.active;
    if (threat?.status === 'arrived') return stop('threat-due');
    const orderMult = computeOrderEfficiencyMult(state.camp, isProtagonistAway(state));
    const completion = minutesToCompletion(state, orderMult);
    if (completion === Infinity && !trips.some(exp => exp.mode === 'delegated')) return stop('idle');
    const boundary = minutesToBoundary(state.clock);
    const limit = Math.min(boundary, completion) - pendingMinutes;
    const elapsed = Math.floor(Math.max(0, elapsedMs) * speed * MINUTES_PER_DAY / clampRealtimeDayMs(dayMs));
    if (elapsed < limit) return { minutes: elapsed, shouldFlush: false, stoppedBy: null };
    const threatDue = boundary <= completion && threat?.status === 'approaching' && threat.countdownSlots <= 1;
    return {
        minutes: limit,
        shouldFlush: true,
        stoppedBy: threatDue ? 'threat-due' : completion <= boundary ? 'completion' : 'boundary',
    };
}

// 根据当前时段（0..3）与段内进度（0..1）生成四段连续日光与油画氛围光影参数
export function computeSunlightLighting(slot = 0, subSlotRatio = 0) {
    const safeSlot = Number.isInteger(slot) && slot >= 0 && slot < SLOTS_PER_DAY ? slot : 0;
    const p = clamp(Number(subSlotRatio) || 0, 0, 1);
    if (safeSlot === 0) {
        // 清晨：冷蓝晨雾渐退，斜射金桃色朝阳光柱增强
        return {
            phase: 'morning',
            label: '清晨微曦',
            sunAngleDeg: Math.round(18 + p * 22),
            warmth: Number((0.25 + p * 0.28).toFixed(2)),
            brightness: Number((0.94 + p * 0.12).toFixed(2)),
            rayOpacity: Number((0.22 + p * 0.18).toFixed(2)),
            mistOpacity: Number((0.36 - p * 0.18).toFixed(2)),
            hearthGlow: Number((0.18 - p * 0.1).toFixed(2)),
            skyTint: 'rgba(244, 198, 134, 0.16)',
        };
    }
    if (safeSlot === 1) {
        // 白天：明朗废土天光，正午高角度投光
        return {
            phase: 'noon',
            label: '苍白天光',
            sunAngleDeg: Math.round(52 + p * 24),
            warmth: Number((0.12 + p * 0.08).toFixed(2)),
            brightness: Number((1.06 + Math.sin(p * Math.PI) * 0.05).toFixed(2)),
            rayOpacity: Number((0.16 + Math.sin(p * Math.PI) * 0.08).toFixed(2)),
            mistOpacity: 0.1,
            hearthGlow: 0.08,
            skyTint: 'rgba(222, 232, 240, 0.10)',
        };
    }
    if (safeSlot === 2) {
        // 黄昏：浓郁铁锈橙红斜阳，火塘暖光渐起
        return {
            phase: 'dusk',
            label: '铁锈残阳',
            sunAngleDeg: Math.round(140 + p * 26),
            warmth: Number((0.55 + p * 0.35).toFixed(2)),
            brightness: Number((0.96 - p * 0.16).toFixed(2)),
            rayOpacity: Number((0.28 + p * 0.14).toFixed(2)),
            mistOpacity: Number((0.14 + p * 0.14).toFixed(2)),
            hearthGlow: Number((0.22 + p * 0.35).toFixed(2)),
            skyTint: 'rgba(232, 118, 56, 0.24)',
        };
    }
    // 夜晚：普鲁士蓝深宵，火塘余烬呼吸主导视野
    return {
        phase: 'night',
        label: '深宵寒夜',
        sunAngleDeg: 0,
        warmth: 0,
        brightness: 0.88,
        rayOpacity: 0,
        mistOpacity: 0.42,
        hearthGlow: Number((0.76 + Math.sin(p * Math.PI) * 0.14).toFixed(2)),
        skyTint: 'rgba(18, 34, 58, 0.30)',
    };
}
