// 生存版时钟模块（设计第 8 节 / 计划第 10 节，纯函数）：
// - day（从 1 起）与 slot（0=清晨, 1=白天, 2=黄昏, 3=夜晚）；
// - 默认每逻辑回合不推进时间；只有 clock op、外出节点耗时、[surv:time] 标签会推进；
// - [surv:time|+N段|原因]：单回合累计最多前进 2 段，只能前进，负数/0/倒退一律拒收并记诊断。

export const TIME_SLOTS = Object.freeze(['清晨', '白天', '黄昏', '夜晚']);
export const SLOTS_PER_DAY = TIME_SLOTS.length;
export const MAX_BODY_TIME_ADVANCE = 2;
export const MAX_CLOCK_OP_ADVANCE = 4;
export const CLOCK_SPEEDS = Object.freeze([0, 1, 2]);

function normalizeClockSpeed(speed) {
    const n = Number(speed);
    return CLOCK_SPEEDS.includes(n) ? n : 1;
}

export function createInitialClock(day = 1, slot = 0, speed = 1) {
    const safeDay = Number.isInteger(day) && day >= 1 ? day : 1;
    const safeSlot = Number.isInteger(slot) && slot >= 0 && slot < SLOTS_PER_DAY ? slot : 0;
    return {
        day: safeDay,
        slot: safeSlot,
        slotName: TIME_SLOTS[safeSlot],
        totalSlots: (safeDay - 1) * SLOTS_PER_DAY + safeSlot,
        speed: normalizeClockSpeed(speed),
    };
}

export function setClockSpeed(clock, speed) {
    const base = createInitialClock(clock?.day, clock?.slot, clock?.speed);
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

export function advanceClock(clock, deltaSlots, { reason = '', source = 'clock' } = {}) {
    const base = createInitialClock(clock?.day, clock?.slot, clock?.speed);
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

    const totalBefore = base.totalSlots;
    const totalAfter = totalBefore + deltaSlots;
    const nextDay = Math.floor(totalAfter / SLOTS_PER_DAY) + 1;
    const nextSlot = totalAfter % SLOTS_PER_DAY;

    // 列出每次跨过午夜（从夜晚进入次日清晨）结束的日号
    const crossedDays = [];
    for (let d = base.day; d < nextDay; d += 1) {
        crossedDays.push(d);
    }

    return {
        ok: true,
        reason: null,
        source,
        note: String(reason || ''),
        advanced: deltaSlots,
        clock: {
            day: nextDay,
            slot: nextSlot,
            slotName: TIME_SLOTS[nextSlot],
            totalSlots: totalAfter,
            speed: base.speed,
        },
        crossedDays,
    };
}

// 推进至下一关键节点（纯函数计算）：自动查找最近一项施工竣工 / 跨日清晨 / 外派返程 / 作业完成 / 威胁抵近 / 事件到期
export function advanceToNextMilestone(state, { maxSlots = 16 } = {}) {
    const base = createInitialClock(state?.clock?.day, state?.clock?.slot, state?.clock?.speed);
    const cap = Math.max(1, Math.min(64, Math.floor(Number(maxSlots) || 16)));
    const slotsToNextDawn = Math.max(1, SLOTS_PER_DAY - base.slot);
    const candidates = [
        { slots: slotsToNextDawn, kind: 'dawn', label: `第 ${base.day + 1} 天清晨结算` },
    ];

    // 1. 作业队列即将完成的任务
    for (const job of Array.isArray(state?.camp?.workQueue) ? state.camp.workQueue : []) {
        if (!job || job.status !== 'running') continue;
        const remain = Math.max(1, Math.ceil((Number(job.durationSlots) || 1) - (Number(job.progressSlots) || 0)));
        candidates.push({ slots: remain, kind: 'work-job', label: `作业完成：${job.label || job.targetId || job.id}` });
    }

    // 2. 在建施工项目（按当前建造力推算预计竣工天数）
    for (const lot of Object.values(state?.camp?.lots || {})) {
        const proj = lot?.project;
        if (!proj || proj.status !== 'building') continue;
        const power = Number(proj.buildPower) || 0;
        if (power <= 0) continue;
        const remainDays = Math.max(1, Math.ceil(((Number(proj.buildDays) || 1) - (Number(proj.progress) || 0)) / power));
        const slots = slotsToNextDawn + (remainDays - 1) * SLOTS_PER_DAY;
        candidates.push({ slots, kind: 'build-complete', label: `设施竣工：${proj.buildingId}（${lot.label || lot.id}）` });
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

    candidates.sort((a, b) => a.slots - b.slots);
    const chosen = candidates[0] || { slots: slotsToNextDawn, kind: 'dawn', label: `第 ${base.day + 1} 天清晨结算` };
    const advanceSlots = Math.max(1, Math.min(cap, chosen.slots));
    const stepped = advanceClock(base, advanceSlots, { reason: `推进至节点：${chosen.label}`, source: 'clock-milestone' });

    return {
        ...stepped,
        milestoneKind: chosen.kind,
        label: chosen.label,
        advanceSlots,
        targetDay: stepped.clock.day,
        targetSlot: stepped.clock.slot,
    };
}

export function applyClockOp(clock, op) {
    if (!op || op.op !== 'clock') {
        return { ok: false, reason: 'not-clock-op', clock: createInitialClock(clock?.day, clock?.slot), crossedDays: [], advanced: 0 };
    }
    const delta = op.advance;
    if (!Number.isInteger(delta) || delta < 1 || delta > MAX_CLOCK_OP_ADVANCE) {
        return {
            ok: false,
            reason: delta < 0 ? 'clock-backward-forbidden' : 'clock-advance-out-of-range',
            clock: createInitialClock(clock?.day, clock?.slot),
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
    let current = createInitialClock(clock?.day, clock?.slot);
    let remaining = MAX_BODY_TIME_ADVANCE;
    let totalAdvanced = 0;
    const crossedDays = [];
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
        const stepped = advanceClock(current, grant, { reason: parsed.note, source: 'body-time-tag' });
        if (stepped.ok) {
            current = stepped.clock;
            totalAdvanced += grant;
            remaining -= grant;
            crossedDays.push(...stepped.crossedDays);
            applied.push({ raw: parsed.raw, requested: parsed.requested, applied: grant, note: parsed.note });
        }
    }

    return {
        ok: true,
        clock: current,
        advanced: totalAdvanced,
        crossedDays,
        applied,
        diagnostics,
    };
}
