// 回合日志重放骨架：纯函数 replayJournal(lineage, config, handlers)。
// 严格顺序：按血统每回合先处理 input ops，再处理 body 标签；
// 被拒条目带结构化诊断，不影响同回合其余合法条目；遇到未知高版本标记 haltsWrite = true（fail-closed）。

import { extractJournalLineage } from './lineage.js';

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

export function replayJournal(lineageOrTurns, config = {}, handlers = {}) {
    const lineage = lineageOrTurns && !Array.isArray(lineageOrTurns) && Array.isArray(lineageOrTurns.entries)
        ? lineageOrTurns
        : extractJournalLineage(lineageOrTurns);

    const state = {
        version: 1,
        started: false,
        startConfig: null,
        clock: { day: 1, slot: 0 },
        camp: { lots: {}, resources: {}, morale: 60, ops: [] },
        survivors: { byId: {}, ops: [] },
        expeditions: { byId: {}, ops: [] },
        combatLedger: { reports: [], panelEntries: [] },
        statsLedger: { entries: [] },
        acceptedOps: [],
        rejectedOps: [],
        bodyTags: [],
        diagnostics: [...(lineage.diagnostics || [])],
        haltsWrite: Boolean(lineage.hasUnsupportedVersion),
        headTurnId: lineage.headTurnId || null,
        turnCount: lineage.entries.length,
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

            // 设计 7.2：start 只能出现在第一回合，且不能重复
            if (op.op === 'start') {
                if (entry.ordinal !== 1 || state.started) {
                    const reason = state.started ? 'start-already-executed' : 'start-must-be-first-turn';
                    const rejected = { turnId: entry.turnId, ordinal: entry.ordinal, batchId: entry.batchId, opIndex, op, reason };
                    state.rejectedOps.push(rejected);
                    state.diagnostics.push({
                        code: reason,
                        turnId: entry.turnId,
                        ordinal: entry.ordinal,
                        batchId: entry.batchId,
                        message: state.started ? 'start op 重复出现，已拒收。' : 'start op 只能出现在第一回合，已拒收。',
                    });
                    continue;
                }
                state.started = true;
                state.startConfig = { scenario: op.scenario, difficulty: op.difficulty, seed: String(op.seed) };
            }

            if (onOp) {
                const handled = onOp(state, op, ctx);
                if (handled && handled.ok === false) {
                    const reason = handled.reason || 'op-rejected';
                    state.rejectedOps.push({ turnId: entry.turnId, ordinal: entry.ordinal, batchId: entry.batchId, opIndex, op, reason });
                    state.diagnostics.push({
                        code: reason,
                        turnId: entry.turnId,
                        ordinal: entry.ordinal,
                        batchId: entry.batchId,
                        op: op.op,
                        message: handled.message || reason,
                    });
                    continue;
                }
            } else {
                // 默认骨架归类（第 8、10、11、13、15 步接入各自领域 reducer）
                if (op.op === 'combat-report') {
                    state.combatLedger.reports.push({ ...op, turnId: entry.turnId, ordinal: entry.ordinal, batchId: entry.batchId });
                } else if (op.op === 'combat-panel') {
                    state.combatLedger.panelEntries.push({ ...op, turnId: entry.turnId, ordinal: entry.ordinal, batchId: entry.batchId });
                } else if (op.op.startsWith('build-') || op.op === 'trade') {
                    state.camp.ops.push({ ...op, turnId: entry.turnId, ordinal: entry.ordinal });
                } else if (['assign', 'unassign', 'survivor-meet', 'recruit', 'expel', 'attack', 'recipe-edit'].includes(op.op)) {
                    state.survivors.ops.push({ ...op, turnId: entry.turnId, ordinal: entry.ordinal });
                } else if (op.op.startsWith('expedition-')) {
                    state.expeditions.ops.push({ ...op, turnId: entry.turnId, ordinal: entry.ordinal });
                }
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
            }
            state.bodyTags.push(record);
        }
    }

    return state;
}
