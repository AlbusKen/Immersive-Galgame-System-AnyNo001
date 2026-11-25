import { reportIdOf } from './report.js';
import { parseChallengeReport } from './challenge-report.js';

export const COMBAT_UNFINISHED_STATUSES = Object.freeze(['battle', 'ended', 'send-failed']);
const messageText = message => String(message?.mes ?? message?.text ?? '');

function resolveAfterIndex(floors, afterRef) {
    if (Number.isInteger(afterRef)) return afterRef;
    if (typeof afterRef === 'string' && afterRef) {
        const aiIdx = floors.findIndex((m) => m?.isLogical === true && m?.turnId === afterRef && m?.is_user !== true);
        if (aiIdx >= 0) return aiIdx;
        return floors.findIndex((m) => m?.isLogical === true && m?.turnId === afterRef);
    }
    if (afterRef && typeof afterRef === 'object') {
        if (typeof afterRef.turnId === 'string' && afterRef.turnId) return resolveAfterIndex(floors, afterRef.turnId);
        if (Number.isInteger(afterRef.messageId)) return afterRef.messageId;
    }
    return Number(afterRef);
}

export function findReportFloor(chat, afterIndex, reportId) {
    if (typeof reportId !== 'string' || !reportId) return -1;
    const floors = Array.isArray(chat) ? chat : [];
    const startAfter = resolveAfterIndex(floors, afterIndex);
    if (!Number.isFinite(startAfter) || startAfter < 0) return -1;
    for (let index = startAfter + 1; index < floors.length; index += 1) {
        const message = floors[index];
        if (message?.is_user !== true) continue;
        const text = messageText(message);
        if ((reportIdOf(text) ?? parseChallengeReport(text)?.reportId) === reportId) return index;
    }
    return -1;
}

export function resumableCombat(state, chat) {
    if (!state?.anchor || !COMBAT_UNFINISHED_STATUSES.includes(state.status)) return false;
    const reportId = state.reportId || state.report?.reportId || state.final?.reportId;
    return findReportFloor(chat, state.anchor.turnId ?? state.anchor.messageId, reportId) < 0;
}
