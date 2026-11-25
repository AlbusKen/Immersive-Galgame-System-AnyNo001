// 回合日志血统解析与按 batchId 去重。
// 按根 -> head 血统顺序解析每回合 input 中的 <surv-turn> 块，
// 同一 batchId 在血统上二次出现时整批去重跳过并记录诊断。

import { parseTurnBlock } from './block.js';
import { validateOps } from './ops-schema.js';

export function extractJournalLineage(turns = []) {
    const list = Array.isArray(turns) ? turns : [];
    const seenBatches = new Set();
    const entries = [];
    const diagnostics = [];
    let hasUnsupportedVersion = false;

    for (let i = 0; i < list.length; i += 1) {
        const turn = list[i];
        if (!turn || typeof turn !== 'object') continue;
        const ordinal = Number.isInteger(turn.ordinal) && turn.ordinal >= 1 ? turn.ordinal : i + 1;
        const turnId = String(turn.turnId || `ordinal-${ordinal}`);
        const parentTurnId = turn.parentTurnId == null || turn.parentTurnId === '' ? null : String(turn.parentTurnId);
        const input = String(turn.input ?? '');
        const body = String(turn.body ?? '');

        const parsed = parseTurnBlock(input);
        if (!parsed.ok) {
            if (parsed.reason === 'unsupported-block-version') hasUnsupportedVersion = true;
            diagnostics.push({
                code: parsed.reason,
                turnId,
                ordinal,
                message: parsed.message || parsed.reason,
                ...(parsed.version ? { version: parsed.version } : {}),
            });
            entries.push({
                turnId,
                parentTurnId,
                ordinal,
                playerText: parsed.playerText || '',
                body,
                hasBlock: false,
                batchId: parsed.batchId || null,
                duplicateBatch: false,
                brief: '',
                validOps: [],
                rejectedOps: [],
                blockError: parsed,
            });
            continue;
        }

        if (!parsed.hasBlock) {
            entries.push({
                turnId,
                parentTurnId,
                ordinal,
                playerText: parsed.playerText,
                body,
                hasBlock: false,
                batchId: null,
                duplicateBatch: false,
                brief: '',
                validOps: [],
                rejectedOps: [],
                blockError: null,
            });
            continue;
        }

        if (seenBatches.has(parsed.batchId)) {
            diagnostics.push({
                code: 'duplicate-batch-skipped',
                turnId,
                ordinal,
                batchId: parsed.batchId,
                message: `批次 ${parsed.batchId} 已在更早的祖先回合执行，本回合重复块已跳过。`,
            });
            entries.push({
                turnId,
                parentTurnId,
                ordinal,
                playerText: parsed.playerText,
                body,
                hasBlock: true,
                batchId: parsed.batchId,
                duplicateBatch: true,
                brief: parsed.brief,
                validOps: [],
                rejectedOps: [],
                blockError: null,
            });
            continue;
        }

        seenBatches.add(parsed.batchId);
        const checked = validateOps(parsed.ops);
        if (checked.hasUnsupportedVersion) hasUnsupportedVersion = true;
        for (const rej of checked.rejected) {
            diagnostics.push({
                code: rej.reason,
                turnId,
                ordinal,
                batchId: parsed.batchId,
                opIndex: rej.index,
                op: rej.op || null,
                field: rej.field || null,
                message: rej.message || rej.reason,
            });
        }

        entries.push({
            turnId,
            parentTurnId,
            ordinal,
            playerText: parsed.playerText,
            body,
            hasBlock: true,
            batchId: parsed.batchId,
            duplicateBatch: false,
            brief: parsed.brief,
            validOps: checked.valid,
            rejectedOps: checked.rejected,
            blockError: null,
        });
    }

    return {
        entries,
        seenBatches: Array.from(seenBatches),
        diagnostics,
        hasUnsupportedVersion,
        headTurnId: entries.length ? entries[entries.length - 1].turnId : null,
    };
}

export function hasBatchInTurns(turns, batchId) {
    const clean = String(batchId || '').trim();
    if (!clean || !Array.isArray(turns)) return false;
    for (let i = turns.length - 1; i >= 0; i -= 1) {
        const parsed = parseTurnBlock(turns[i]?.input ?? '');
        if (parsed.ok && parsed.hasBlock && parsed.batchId === clean) return true;
    }
    return false;
}
