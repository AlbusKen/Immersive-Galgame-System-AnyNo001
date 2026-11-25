// 回合日志重放核心：纯函数 replayJournal(lineageOrTurns, config, handlers)。
// 严格顺序：按血统每回合先处理 input ops，再处理 body 标签；
// 当 config 包含合法 survival_config（resources/buildings/lots）时，自动驱动时钟、营地引擎与跨日 7 阶段结算，
// 并支持 replayWithPendingDrafts 叠加本地待提交草稿供建设页纯程序即时演算部署（2026-11-25 助手裁决）。

import { extractJournalLineage } from './lineage.js';
import { applyBodyTimeTags, applyClockOp, createInitialClock } from '../clock.js';
import {
    applyBodyResourceTags,
    applyBuildCancel,
    applyBuildStart,
    applyBuildUpgrade,
    applyCampAssign,
    applyCampTrade,
    applyCampUnassign,
    createInitialCampState,
    formatCampBrief,
    recomputeCampDerived,
    settleCampDay,
} from '../camp-engine.js';
import {
    applyBodyFavorTags,
    applySurvivorAttack,
    applySurvivorExpel,
    applySurvivorMeet,
    applySurvivorRecipeEdit,
    applySurvivorRecruit,
    canAssignSurvivorToCamp,
    createInitialSurvivorsState,
} from '../survivor-engine.js';
import {
    applyCombatReportOp,
    applyExpeditionChoice,
    applyExpeditionDepart,
    settleDueDelegatedExpeditions,
} from '../expedition-planner.js';
import {
    applyEdictOp,
    applyRaidCombatReport,
    applyRaidRespondOp,
    createInitialRaidsState,
} from '../edict-raid-engine.js';

const SURV_TAG_RE = /\[surv:(time|res|favor)\|([^\]]+)\]/gi;

export function parseBodySurvivalTags(body) {
    const text = String(body ?? '');
    const tags = [];
    let match;
    SURV_TAG_RE.lastIndex = 0;
    let index = 0;
    while ((match = SURV_TAG_RE.exec(text))) {
        const kind = match[1].toLowerCase();
        const parts = match[2].split('|').map((s) => s.trim());
        tags.push({
            index: index++,
            kind,
            raw: match[0],
            parts,
        });
    }
    return tags;
}

function hasFullSurvivalConfig(config) {
    return Boolean(
        config
        && typeof config === 'object'
        && Array.isArray(config.resources)
        && Array.isArray(config.buildings)
        && Array.isArray(config.lots),
    );
}

function applySingleOpToState(state, op, ctx, { config, fullConfig, sessionId, getAbilityScore, onOp }) {
    const { turnId, ordinal, batchId, opIndex } = ctx;

    // 设计 7.2：start 只能出现在第一回合，且不能重复
    if (op.op === 'start') {
        if (ordinal !== 1 || state.started) {
            const reason = state.started ? 'start-already-executed' : 'start-must-be-first-turn';
            return {
                ok: false,
                reason,
                message: state.started ? 'start op 重复出现，已拒收。' : 'start op 只能出现在第一回合，已拒收。',
            };
        }
        state.started = true;
        state.startConfig = { scenario: op.scenario, difficulty: op.difficulty, seed: String(op.seed) };
        if (fullConfig) {
            const scen = config.scenarios?.[op.scenario];
            state.clock = createInitialClock(scen?.startingDay ?? 1, 0);
            state.camp = createInitialCampState(config, { scenarioId: op.scenario, difficultyId: op.difficulty });
        }
    }

    if (onOp) {
        const handled = onOp(state, op, ctx);
        if (handled && handled.ok === false) return handled;
        return { ok: true };
    }

    // 接入内置时钟与营地引擎（存在完整配置时）
    if (fullConfig) {
        const campCtx = { day: state.clock.day, survivors: state.survivors, getAbilityScore };
        if (op.op === 'build-start') {
            const res = applyBuildStart(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'build-cancel') {
            const res = applyBuildCancel(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'build-upgrade') {
            const res = applyBuildUpgrade(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'assign') {
            const memberCheck = canAssignSurvivorToCamp(state, op.survivorId);
            if (!memberCheck.ok) return memberCheck;
            const res = applyCampAssign(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.survivors.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'unassign') {
            const res = applyCampUnassign(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.survivors.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'survivor-meet') {
            return applySurvivorMeet(state, config, op, ctx);
        }
        if (op.op === 'recruit') {
            const res = applySurvivorRecruit(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'expel') {
            const res = applySurvivorExpel(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'attack') {
            const res = applySurvivorAttack(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'recipe-edit') {
            return applySurvivorRecipeEdit(state, op, ctx);
        }
        if (op.op === 'trade') {
            const res = applyCampTrade(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'edict') {
            const res = applyEdictOp(state.camp, op);
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'raid-respond') {
            const res = applyRaidRespondOp(state, config, op, { sessionId });
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            state.raids.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'expedition-depart') {
            const res = applyExpeditionDepart(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'expedition-choice') {
            const res = applyExpeditionChoice(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'combat-report') {
            state.combatLedger.reports.push({ ...op, turnId, ordinal, batchId });
            const raidRes = applyRaidCombatReport(state, config, op);
            if (raidRes.matchedRaid) {
                recomputeCampDerived(state.camp, config, campCtx);
                return { ok: true };
            }
            const res = applyCombatReportOp(state, config, op, ctx);
            recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'clock') {
            const step = applyClockOp(state.clock, op);
            if (!step.ok) return step;
            state.clock = step.clock;
            for (const settledDay of step.crossedDays) {
                const settled = settleCampDay(state, config, {
                    sessionId,
                    settledDay,
                    nextDay: settledDay + 1,
                    difficultyId: state.startConfig?.difficulty || null,
                    getAbilityScore,
                });
                state.camp = settled.state.camp;
                state.survivors = settled.state.survivors;
                state.raids = settled.state.raids || state.raids;
                state.timelineTriggered = settled.state.timelineTriggered;
                state.pendingBriefLines = settled.state.pendingBriefLines;
                state.dayReports.push(settled.report);
            }
            settleDueDelegatedExpeditions(state, config, { getAbilityScore });
            recomputeCampDerived(state.camp, config, campCtx);
            return { ok: true };
        }
    }

    // 其余领域骨架归类（第 8、13、15、19 步各自消费）
    if (op.op === 'combat-report') {
        state.combatLedger.reports.push({ ...op, turnId, ordinal, batchId });
    } else if (op.op === 'combat-panel') {
        state.combatLedger.panelEntries.push({ ...op, turnId, ordinal, batchId });
    } else if (op.op.startsWith('build-') || op.op === 'trade' || op.op === 'edict') {
        state.camp.ops.push({ ...op, turnId, ordinal });
    } else if (op.op === 'raid-respond') {
        state.raids.ops.push({ ...op, turnId, ordinal });
    } else if (['assign', 'unassign', 'survivor-meet', 'recruit', 'expel', 'attack', 'recipe-edit'].includes(op.op)) {
        state.survivors.ops.push({ ...op, turnId, ordinal });
    } else if (op.op.startsWith('expedition-')) {
        state.expeditions.ops.push({ ...op, turnId, ordinal });
    }
    return { ok: true, opIndex };
}

export function replayJournal(lineageOrTurns, config = {}, handlers = {}) {
    const lineage = lineageOrTurns && !Array.isArray(lineageOrTurns) && Array.isArray(lineageOrTurns.entries)
        ? lineageOrTurns
        : extractJournalLineage(lineageOrTurns);

    const fullConfig = hasFullSurvivalConfig(config);
    const sessionId = String(handlers.sessionId || config?.sessionId || 'default-session');
    const getAbilityScore = typeof handlers.getAbilityScore === 'function' ? handlers.getAbilityScore : null;

    const state = {
        version: 1,
        started: false,
        startConfig: null,
        clock: createInitialClock(1, 0),
        camp: fullConfig
            ? createInitialCampState(config)
            : { lots: {}, resources: {}, morale: 60, ops: [] },
        survivors: createInitialSurvivorsState(),
        raids: createInitialRaidsState(),
        expeditions: { byId: {}, ops: [] },
        combatLedger: { reports: [], panelEntries: [] },
        statsLedger: { entries: [] },
        timelineTriggered: [],
        dayReports: [],
        pendingBriefLines: [],
        acceptedOps: [],
        rejectedOps: [],
        bodyTags: [],
        diagnostics: [...(lineage.diagnostics || [])],
        haltsWrite: Boolean(lineage.hasUnsupportedVersion),
        headTurnId: lineage.headTurnId || null,
        turnCount: lineage.entries.length,
        brief: '',
    };

    const onOp = typeof handlers.onOp === 'function' ? handlers.onOp : null;
    const onBodyTag = typeof handlers.onBodyTag === 'function' ? handlers.onBodyTag : null;

    for (const entry of lineage.entries) {
        const ctx = {
            turnId: entry.turnId,
            parentTurnId: entry.parentTurnId,
            ordinal: entry.ordinal,
            batchId: entry.batchId,
            config,
        };

        // 1. 先处理本回合 input 中的合法 ops
        for (let opIndex = 0; opIndex < entry.validOps.length; opIndex += 1) {
            const op = entry.validOps[opIndex];
            const res = applySingleOpToState(state, op, { ...ctx, opIndex }, {
                config,
                fullConfig,
                sessionId,
                getAbilityScore,
                onOp,
            });
            if (res && res.ok === false) {
                const reason = res.reason || 'op-rejected';
                state.rejectedOps.push({ turnId: entry.turnId, ordinal: entry.ordinal, batchId: entry.batchId, opIndex, op, reason });
                state.diagnostics.push({
                    code: reason,
                    turnId: entry.turnId,
                    ordinal: entry.ordinal,
                    batchId: entry.batchId,
                    op: op.op,
                    message: res.message || reason,
                });
                continue;
            }

            state.acceptedOps.push({
                turnId: entry.turnId,
                ordinal: entry.ordinal,
                batchId: entry.batchId,
                phase: 'input-op',
                op,
            });
        }

        // 记录解析期被拒收的非法 ops
        for (const bad of entry.rejectedOps || []) {
            state.rejectedOps.push({
                turnId: entry.turnId,
                ordinal: entry.ordinal,
                batchId: entry.batchId,
                opIndex: bad.index,
                op: bad.raw,
                reason: bad.reason,
            });
        }

        // 2. 再处理本回合 body 中的模型标签
        const tags = parseBodySurvivalTags(entry.body);
        const turnTimeTags = [];
        const turnResTags = [];
        const turnFavorTags = [];

        for (const tag of tags) {
            const record = { ...tag, turnId: entry.turnId, ordinal: entry.ordinal, phase: 'body-tag' };
            if (onBodyTag) {
                const tagRes = onBodyTag(state, record, ctx);
                if (tagRes && tagRes.ok === false) {
                    state.diagnostics.push({
                        code: tagRes.reason || 'body-tag-rejected',
                        turnId: entry.turnId,
                        ordinal: entry.ordinal,
                        tag: tag.raw,
                        message: tagRes.message || tagRes.reason || 'body tag rejected',
                    });
                    continue;
                }
            } else if (fullConfig) {
                if (tag.kind === 'time') turnTimeTags.push(record);
                else if (tag.kind === 'res') turnResTags.push(record);
                else if (tag.kind === 'favor') turnFavorTags.push(record);
            }
            state.bodyTags.push(record);
        }

        if (fullConfig && !onBodyTag) {
            if (turnResTags.length) {
                const resOutcome = applyBodyResourceTags(state.camp, config, turnResTags);
                for (const d of resOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
            }
            if (turnFavorTags.length) {
                const favorOutcome = applyBodyFavorTags(state, config, turnFavorTags, {
                    favorTier: handlers.favorTier || 'normal',
                });
                for (const d of favorOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
            }
            if (turnTimeTags.length) {
                const timeOutcome = applyBodyTimeTags(state.clock, turnTimeTags);
                state.clock = timeOutcome.clock;
                for (const d of timeOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
                for (const settledDay of timeOutcome.crossedDays) {
                    const settled = settleCampDay(state, config, {
                        sessionId,
                        settledDay,
                        nextDay: settledDay + 1,
                        difficultyId: state.startConfig?.difficulty || null,
                        getAbilityScore,
                    });
                    state.camp = settled.state.camp;
                    state.survivors = settled.state.survivors;
                    state.raids = settled.state.raids || state.raids;
                    state.timelineTriggered = settled.state.timelineTriggered;
                    state.pendingBriefLines = settled.state.pendingBriefLines;
                    state.dayReports.push(settled.report);
                }
                settleDueDelegatedExpeditions(state, config, { getAbilityScore });
            }
            recomputeCampDerived(state.camp, config, { survivors: state.survivors, getAbilityScore });
        }
    }

    if (fullConfig) {
        state.brief = formatCampBrief(state, config);
    }

    return state;
}

// 2026-11-25 助手裁决：建设页面纯程序即时演算部署（权威血统 + 本地待提交草稿叠加），
// 不修改 authoritative，返回即时生效的 preview 态及每条草稿的接纳/拒收结果。
export function replayWithPendingDrafts(lineageOrTurns, pendingOps = [], config = {}, handlers = {}) {
    const authoritative = replayJournal(lineageOrTurns, config, handlers);
    const preview = structuredClone(authoritative);
    const fullConfig = hasFullSurvivalConfig(config);
    const sessionId = String(handlers.sessionId || config?.sessionId || 'default-session');
    const getAbilityScore = typeof handlers.getAbilityScore === 'function' ? handlers.getAbilityScore : null;
    const onOp = typeof handlers.onOp === 'function' ? handlers.onOp : null;
    const pendingAccepted = [];
    const pendingRejected = [];
    const nextOrdinal = (authoritative.turnCount || 0) + 1;

    for (let i = 0; i < (Array.isArray(pendingOps) ? pendingOps.length : 0); i += 1) {
        const raw = pendingOps[i];
        const op = raw && raw.op ? raw : (raw?.op?.op ? raw.op : null);
        if (!op) continue;
        const res = applySingleOpToState(
            preview,
            op,
            { turnId: 'pending-draft', ordinal: nextOrdinal, batchId: 'pending', opIndex: i, config },
            { config, fullConfig, sessionId, getAbilityScore, onOp },
        );
        if (res && res.ok === false) {
            pendingRejected.push({ index: i, op, reason: res.reason || 'op-rejected', message: res.message || '' });
        } else {
            pendingAccepted.push({ index: i, op });
        }
    }

    if (fullConfig) {
        recomputeCampDerived(preview.camp, config, { survivors: preview.survivors, getAbilityScore });
        preview.brief = formatCampBrief(preview, config);
    }

    return {
        authoritative,
        preview,
        pendingAccepted,
        pendingRejected,
    };
}
