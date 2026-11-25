// 生存版时钟模块（设计第 8 节 / 计划第 10 节，纯函数）：
// - day（从 1 起）与 slot（0=清晨, 1=白天, 2=黄昏, 3=夜晚）；
// - 默认每逻辑回合不推进时间；只有 clock op、外出节点耗时、[surv:time] 标签会推进；
// - [surv:time|+N段|原因]：单回合累计最多前进 2 段，只能前进，负数/0/倒退一律拒收并记诊断。

export const TIME_SLOTS = Object.freeze(['清晨', '白天', '黄昏', '夜晚']);
export const SLOTS_PER_DAY = TIME_SLOTS.length;
export const MAX_BODY_TIME_ADVANCE = 2;
export const MAX_CLOCK_OP_ADVANCE = 4;

export function createInitialClock(day = 1, slot = 0) {
    const safeDay = Number.isInteger(day) && day >= 1 ? day : 1;
    const safeSlot = Number.isInteger(slot) && slot >= 0 && slot < SLOTS_PER_DAY ? slot : 0;
    return {
        day: safeDay,
        slot: safeSlot,
        slotName: TIME_SLOTS[safeSlot],
        totalSlots: (safeDay - 1) * SLOTS_PER_DAY + safeSlot,
    };
}

export function formatClock(clock) {
    const day = Number.isInteger(clock?.day) ? clock.day : 1;
    const slot = Number.isInteger(clock?.slot) && clock.slot >= 0 && clock.slot < SLOTS_PER_DAY ? clock.slot : 0;
    return `第 ${day} 天 · ${TIME_SLOTS[slot]}`;
}

export function advanceClock(clock, deltaSlots, { reason = '', source = 'clock' } = {}) {
    const base = createInitialClock(clock?.day, clock?.slot);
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
        },
        crossedDays,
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
