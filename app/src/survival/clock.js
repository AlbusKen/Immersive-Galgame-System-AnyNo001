// 生存版时钟模块（设计第 8 节 / 计划第 10 节，纯函数）：
// - day（从 1 起）与 slot（0=清晨, 1=白天, 2=黄昏, 3=夜晚）；
// - 默认每逻辑回合不推进时间；只有 clock / clock-tick op、外出节点耗时、[surv:time] 标签会推进；
// - [surv:time|+N段|原因]：单回合累计最多前进 2 段，只能前进，负数/0/倒退一律拒收并记诊断。

import { DEFAULT_REALTIME_DAY_MS, clampRealtimeDayMs } from './world-clock-sync.js';

export const TIME_SLOTS = Object.freeze(['清晨', '白天', '黄昏', '夜晚']);
export const SLOTS_PER_DAY = TIME_SLOTS.length;
export const MINUTES_PER_SLOT = 360;
export const MINUTES_PER_DAY = SLOTS_PER_DAY * MINUTES_PER_SLOT;
export const MAX_BODY_TIME_ADVANCE = 2;
export const MAX_CLOCK_OP_ADVANCE = 4;
export const CLOCK_SPEEDS = Object.freeze([0, 1, 2]);

function normalizeClockSpeed(speed) {
    const n = Number(speed);
    return CLOCK_SPEEDS.includes(n) ? n : 1;
}

export function createInitialClock(day = 1, slot = 0, speed = 1, minute = 0, mode = 'slot') {
    const safeDay = Number.isInteger(day) && day >= 1 ? day : 1;
    const safeSlot = Number.isInteger(slot) && slot >= 0 && slot < SLOTS_PER_DAY ? slot : 0;
    return {
        day: safeDay,
        slot: safeSlot,
        slotName: TIME_SLOTS[safeSlot],
        totalSlots: (safeDay - 1) * SLOTS_PER_DAY + safeSlot,
        speed: normalizeClockSpeed(speed),
        minute: Number.isInteger(minute) && minute >= 0 && minute < MINUTES_PER_SLOT ? minute : 0,
        mode: mode === 'minute' ? 'minute' : 'slot',
    };
}

function normalizeClock(clock) {
    return createInitialClock(clock?.day, clock?.slot, clock?.speed, clock?.minute, clock?.mode);
}

export function setClockSpeed(clock, speed) {
    const base = normalizeClock(clock);
    if (!CLOCK_SPEEDS.includes(Number(speed))) {
        return {
            ok: false,
            reason: 'invalid-clock-speed',
            clock: base,
            message: `时钟流速仅支持 0（暂停）/ 1（标准）/ 2（加速），收到：${String(speed)}`,
        };
    }
    const nextSpeed = Number(speed);
    return {
        ok: true,
        speed: nextSpeed,
        clock: { ...base, speed: nextSpeed },
    };
}

export function formatClock(clock) {
    const day = Number.isInteger(clock?.day) ? clock.day : 1;
    const slot = Number.isInteger(clock?.slot) && clock.slot >= 0 && clock.slot < SLOTS_PER_DAY ? clock.slot : 0;
    return `第 ${day} 天 · ${TIME_SLOTS[slot]}`;
}

export function formatDurationMmSs(ms) {
    const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatSlotsAndRealTime(slots, dayMs = DEFAULT_REALTIME_DAY_MS) {
    const safeSlots = Math.max(0, Number(slots) || 0);
    const slotMs = clampRealtimeDayMs(dayMs) / SLOTS_PER_DAY;
    const totalHours = Math.round(safeSlots * 6 * 10) / 10;
    const days = Math.floor(totalHours / 24);
    const remHours = Math.round((totalHours - days * 24) * 10) / 10;
    let gameText;
    if (days > 0) {
        gameText = remHours > 0 ? `${days}天${remHours}小时` : `${days}天`;
    } else if (totalHours >= 1) {
        gameText = `${totalHours}小时`;
    } else {
        gameText = `${Math.max(15, Math.round(totalHours * 60))}分钟`;
    }
    const realText = formatDurationMmSs(safeSlots * slotMs);
    const realRemainText = `现实剩余 ${realText}`;
    return {
        slots: safeSlots,
        days,
        remSlots: Math.ceil(safeSlots) % SLOTS_PER_DAY,
        totalHours,
        gameText,
        realText,
        realRemainText,
        realMs: Math.round(safeSlots * slotMs),
    };
}

// 逻辑日清晨 06:00 开始，沿用夜晚 → 清晨时结算上一日的约定。
export function advanceClockMinutes(clock, minutes, { reason = '', source = 'clock' } = {}) {
    const base = normalizeClock(clock);
    const elapsed = base.minute + minutes;
    const total = base.totalSlots + Math.floor(elapsed / MINUTES_PER_SLOT);
    const at = (index, minute) => createInitialClock(Math.floor(index / SLOTS_PER_DAY) + 1,
        index % SLOTS_PER_DAY, base.speed, minute, base.mode);
    const crossedBoundaries = [];
    const crossedDays = [];
    for (let i = base.totalSlots + 1; i <= total; i += 1) {
        const boundary = at(i, 0);
        crossedBoundaries.push(boundary);
        if (boundary.slot === 0) crossedDays.push(boundary.day - 1);
    }
    return {
        ok: true, reason: null, source, note: String(reason || ''), minutes,
        clock: at(total, elapsed % MINUTES_PER_SLOT),
        advanced: crossedBoundaries.length, crossedBoundaries, crossedDays,
    };
}

export function minutesToBoundary(clock, slots = 1) {
    return slots * MINUTES_PER_SLOT - (clock.minute ?? 0);
}

export function advanceClock(clock, deltaSlots, { reason = '', source = 'clock' } = {}) {
    const base = normalizeClock(clock);
    if (!Number.isInteger(deltaSlots) || deltaSlots <= 0) {
        return {
            ok: false,
            reason: deltaSlots < 0 ? 'clock-backward-forbidden' : 'clock-advance-invalid',
            clock: base,
            crossedDays: [],
            advanced: 0,
            message: deltaSlots < 0 ? '时钟只能前进，禁止倒退。' : `无效的时间推进段数：${String(deltaSlots)}`,
        };
    }

    return advanceClockMinutes(base, minutesToBoundary(base, deltaSlots), { reason, source });
}

// 施工力保留两位小数，营令每半点对应 7/2400。用整数累计工分，
// 不把每次 tick 的浮点误差带入下次计算或完工分钟的向上取整。
const POWER_SCALE = 100 * 2400;
const DAY_UNITS = POWER_SCALE * MINUTES_PER_DAY;

export function hasBuildWorkers(project) {
    const workers = Array.isArray(project.workers) ? project.workers.length : Number(project.workerCount || 0);
    const required = Number(project.requiredWorkers ?? 1);
    return !(required > 0 && workers < required);
}

export function buildTiming(project, orderMult) {
    if (project?.status !== 'building' || !hasBuildWorkers(project) || !(project.buildPower > 0)) return null;
    const rate = Math.round(project.buildPower * orderMult * POWER_SCALE);
    const done = Math.round(project.progress * DAY_UNITS);
    const total = Math.round(project.buildDays * DAY_UNITS);
    return {
        minutes: Math.ceil((total - done) / rate),
        progressAfter: minutes => (done + rate * minutes) / DAY_UNITS,
    };
}

export function workMinutesLeft(job) {
    return Math.ceil(job.durationSlots * MINUTES_PER_SLOT) - Math.round(job.progressSlots * MINUTES_PER_SLOT);
}

// 合并只改变账本表示，不能丢弃超过单条记录上限的分钟。
export function canMergeTicks(prev, op) {
    return op.op === 'clock-tick' && prev?.op === 'clock-tick' && prev.minutes + op.minutes <= MINUTES_PER_DAY;
}

export function minutesToCompletion(state, orderMult) {
    let earliest = Infinity;
    for (const lot of Object.values(state.camp?.lots || {})) {
        const timing = buildTiming(lot?.project, orderMult);
        if (timing) earliest = Math.min(earliest, timing.minutes);
    }
    for (const job of state.camp?.workQueue || []) {
        if (job.status === 'running') earliest = Math.min(earliest, workMinutesLeft(job));
    }
    return earliest;
}

// 推进至下一关键节点（纯函数计算）：自动查找最近一项施工竣工 / 跨日清晨 / 外派返程 / 作业完成 / 威胁抵近 / 事件到期
// 分钟模式的调用者提供当前营令工效，与施工结算使用同一个倍率。
export function advanceToNextMilestone(state, { maxSlots = 16, orderMult } = {}) {
    const base = normalizeClock(state?.clock);
    const cap = Math.max(1, Math.min(64, Math.floor(Number(maxSlots) || 16)));
    const byMinute = base.mode === 'minute';
    const slotsToNextDawn = Math.max(1, SLOTS_PER_DAY - base.slot);
    const candidates = [
        { slots: slotsToNextDawn, kind: 'dawn', label: `第 ${base.day + 1} 天清晨结算` },
    ];

    // 1. 作业队列即将完成的任务
    for (const job of Array.isArray(state?.camp?.workQueue) ? state.camp.workQueue : []) {
        if (!job || job.status !== 'running') continue;
        const remain = Math.max(1, Math.ceil((Number(job.durationSlots) || 1) - (Number(job.progressSlots) || 0)));
        candidates.push({
            slots: remain, minutes: byMinute ? workMinutesLeft(job) : undefined,
            kind: 'work-job', label: `作业完成：${job.label || job.targetId || job.id}`,
        });
    }

    // 2. 在建施工项目（按当前建造力推算预计竣工天数）
    for (const lot of Object.values(state?.camp?.lots || {})) {
        const proj = lot?.project;
        if (!proj || proj.status !== 'building') continue;
        const label = `设施竣工：${proj.buildingId}（${lot.label || lot.id}）`;
        if (byMinute) {
            const timing = buildTiming(proj, orderMult);
            if (timing) candidates.push({ minutes: timing.minutes, kind: 'build-complete', label });
            continue;
        }
        const power = Number(proj.buildPower) || 0;
        if (power <= 0) continue;
        const remainDays = Math.max(1, Math.ceil(((Number(proj.buildDays) || 1) - (Number(proj.progress) || 0)) / power));
        const slots = slotsToNextDawn + (remainDays - 1) * SLOTS_PER_DAY;
        candidates.push({ slots, kind: 'build-complete', label });
    }

    // 3. 外派代行小队 ETA 归队
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (!exp || exp.status !== 'active' || exp.mode !== 'delegated') continue;
        const eta = Number(exp.etaSlot);
        if (Number.isFinite(eta) && eta > base.totalSlots) {
            candidates.push({ slots: eta - base.totalSlots, kind: 'expedition-return', label: `外派小队归队：${exp.destName || exp.expId}` });
        }
    }

    // 4. 活跃威胁抵近倒计时
    const activeThreat = state?.threat?.active;
    if (activeThreat && activeThreat.status !== 'resolved' && activeThreat.status !== 'arrived') {
        const cd = Math.ceil(Number(activeThreat.countdownSlots) || 0);
        if (cd >= 1) {
            candidates.push({ slots: cd, kind: 'threat-arrival', label: `威胁抵近：${activeThreat.intelLevel >= 2 ? activeThreat.title : '未知威胁'}` });
        }
    }

    // 5. 活跃特殊事件到期前一天清晨
    for (const ev of Object.values(state?.events?.byId || {})) {
        if (!ev || ev.status !== 'active') continue;
        const expDay = Number(ev.expiresDay) || Number(ev.day) || base.day;
        if (expDay >= base.day) {
            const daysAhead = (expDay + 1) - base.day;
            const slots = slotsToNextDawn + Math.max(0, daysAhead - 1) * SLOTS_PER_DAY;
            candidates.push({ slots, kind: 'event-expiry', label: `事件窗口截止：${ev.badgeLabel || ev.title}` });
        }
    }

    const distance = candidate => byMinute
        ? candidate.minutes ?? minutesToBoundary(base, candidate.slots)
        : candidate.slots;
    candidates.sort((a, b) => distance(a) - distance(b));
    const chosen = candidates[0];
    const options = { reason: `推进至节点：${chosen.label}`, source: 'clock-milestone' };
    const stepped = byMinute
        ? advanceClockMinutes(base, Math.min(minutesToBoundary(base, cap), distance(chosen)), options)
        : advanceClock(base, Math.max(1, Math.min(cap, chosen.slots)), options);

    return {
        ...stepped,
        milestoneKind: chosen.kind,
        label: chosen.label,
        advanceSlots: stepped.advanced,
        targetDay: stepped.clock.day,
        targetSlot: stepped.clock.slot,
    };
}

export function applyClockOp(clock, op) {
    if (!op || op.op !== 'clock') {
        return { ok: false, reason: 'not-clock-op', clock: normalizeClock(clock), crossedDays: [], advanced: 0 };
    }
    const delta = op.advance;
    if (!Number.isInteger(delta) || delta < 1 || delta > MAX_CLOCK_OP_ADVANCE) {
        return {
            ok: false,
            reason: delta < 0 ? 'clock-backward-forbidden' : 'clock-advance-out-of-range',
            clock: normalizeClock(clock),
            crossedDays: [],
            advanced: 0,
            message: `clock op 推进段数必须在 1..${MAX_CLOCK_OP_ADVANCE} 之间`,
        };
    }
    return advanceClock(clock, delta, { reason: op.reason || '', source: 'clock-op' });
}

// 解析单条 [surv:time|+N段|原因]（支持 +1段 / +2 / 2段，拒收负数/0/非法）
export function parseBodyTimeTag(tag) {
    const parts = Array.isArray(tag?.parts)
        ? tag.parts
        : String(tag || '').replace(/^\[surv:time\|/i, '').replace(/\]$/, '').split('|').map((s) => s.trim());
    const deltaRaw = String(parts[0] || '').trim();
    const reason = String(parts[1] || '').trim();

    // 显式捕获负号或“回退/倒退”字样
    if (/^-/.test(deltaRaw) || /回退|倒退|之前/.test(deltaRaw)) {
        return {
            ok: false,
            reason: 'time-tag-backward-forbidden',
            raw: tag?.raw || deltaRaw,
            delta: 0,
            requested: 0,
            clamped: false,
            note: reason,
            message: `时间标签禁止倒退：${deltaRaw}`,
        };
    }

    const match = /^\+?\s*(\d+)\s*段?$/.exec(deltaRaw);
    if (!match) {
        return {
            ok: false,
            reason: 'time-tag-invalid',
            raw: tag?.raw || deltaRaw,
            delta: 0,
            requested: 0,
            clamped: false,
            note: reason,
            message: `无法解析时间标签段数：${deltaRaw}`,
        };
    }

    const requested = Number.parseInt(match[1], 10);
    if (!Number.isInteger(requested) || requested <= 0) {
        return {
            ok: false,
            reason: 'time-tag-non-positive',
            raw: tag?.raw || deltaRaw,
            delta: 0,
            requested,
            clamped: false,
            note: reason,
            message: `时间标签推进段数必须为正整数：${deltaRaw}`,
        };
    }

    const clamped = requested > MAX_BODY_TIME_ADVANCE;
    const delta = Math.min(MAX_BODY_TIME_ADVANCE, requested);
    return {
        ok: true,
        reason: clamped ? 'time-tag-clamped' : null,
        raw: tag?.raw || deltaRaw,
        requested,
        delta,
        clamped,
        note: reason,
    };
}

// 单回合聚合应用所有 [surv:time] 标签：整回合最多推进 2 段，禁止任何倒退，超出截断并输出诊断。
export function applyBodyTimeTags(clock, tags = []) {
    // 旧正文标签从默认倍率重建时钟；仅分钟档保留玩家已设倍率。
    const base = clock?.mode === 'minute' ? normalizeClock(clock) : createInitialClock(clock?.day, clock?.slot);
    let remaining = MAX_BODY_TIME_ADVANCE;
    let totalAdvanced = 0;
    const diagnostics = [];
    const applied = [];

    for (const tag of Array.isArray(tags) ? tags : []) {
        if (tag && typeof tag === 'object' && tag.kind && tag.kind !== 'time') continue;
        const parsed = parseBodyTimeTag(tag);
        if (!parsed.ok) {
            diagnostics.push({
                code: parsed.reason,
                tag: parsed.raw,
                message: parsed.message,
            });
            continue;
        }
        if (remaining <= 0) {
            diagnostics.push({
                code: 'time-tag-turn-cap-reached',
                tag: parsed.raw,
                requested: parsed.requested,
                applied: 0,
                message: `本回合时间标签已达单回合上限（${MAX_BODY_TIME_ADVANCE} 段），额外标签已截断。`,
            });
            continue;
        }
        const grant = Math.min(remaining, parsed.delta);
        const wasClamped = parsed.clamped || grant < parsed.requested;
        if (wasClamped) {
            diagnostics.push({
                code: 'time-tag-clamped',
                tag: parsed.raw,
                requested: parsed.requested,
                applied: grant,
                message: `[surv:time] 请求前进 ${parsed.requested} 段，按单回合上限截断为 ${grant} 段。`,
            });
        }
        totalAdvanced += grant;
        remaining -= grant;
        applied.push({ raw: parsed.raw, requested: parsed.requested, applied: grant, note: parsed.note });
    }

    return {
        ...advanceClockMinutes(base, totalAdvanced ? minutesToBoundary(base, totalAdvanced) : 0, { source: 'body-time-tag' }),
        applied,
        diagnostics,
    };
}
