import { formatLedgerLine } from './camp-chronicles.js';
import {
    applyLedgerProgress, buildLedgerRow, isLedgerCovered, ledgerItems, ledgerMessages, parseLedgerSummary, readChronicleContext,
    resolveLedgerCursor, selectLedgerBatch,
} from './camp-ledger-compression.js';

const sameBranch = (a, b) => a?.sessionId === b?.sessionId && a?.branchId === b?.branchId;
const published = snap => snap?.ok && snap.status === 'published' && snap.headTurnId && !snap.pendingTableBackfillCount;
const identity = snap => ({
    expectedSessionId: snap.sessionId, expectedBranchId: snap.branchId,
    expectedHeadTurnId: snap.headTurnId, expectedRevision: snap.revision,
});

// 单实例覆盖计数、生成、待确认写入及回执。所有异步工作均在发布之后，不等待下一次玩家输入。
export function createLedgerCompressionRunner({ getContext, getApi, logicalSource, replay, secondaryLlm, recover, onView, warn }) {
    let active;
    let queued;
    let last;
    let owner;
    let saving;
    const counts = new Map();
    let unknown;
    let knownPending;
    let receipt;

    // saveMetadata 需要先挂载候选对象。未获保存确认前，投影和新一轮重放只可读旧进度。
    function read(snap) {
        const metadata = getContext()?.chatMetadata;
        const data = saving && saving.metadata === metadata ? saving.before : metadata?.igsSurvivalLedger;
        return data?.[snap?.sessionId];
    }

    async function save(job, data) {
        if (!job.alive()) return false;
        const { context, snap } = job;
        const metadata = context.chatMetadata;
        const before = metadata.igsSurvivalLedger;
        const candidate = { ...before, [snap.sessionId]: data };
        saving = { metadata, before };
        metadata.igsSurvivalLedger = candidate;
        try {
            const result = await context.saveMetadata();
            if (result === false || result?.ok === false || metadata.igsSurvivalLedger !== candidate) throw Error('metadata-save-failed');
            counts.clear();
            return job.alive();
        } catch (error) {
            if (metadata.igsSurvivalLedger === candidate) {
                if (before === undefined) delete metadata.igsSurvivalLedger;
                else metadata.igsSurvivalLedger = before;
            }
            throw error;
        } finally {
            saving = null;
        }
    }

    async function summarize(job, batch, table) {
        for (let attempt = 0; attempt < 2 && job.alive(); attempt++) {
            const messages = ledgerMessages(job.state, batch.entries, table.recent,
                attempt ? '上次格式或字数不符，请严格遵守 JSON 字段和字数限制。' : '');
            const text = await secondaryLlm.request({ messages }, {
                leaseKey: 'survival-ledger-compression', shouldStart: job.alive,
            });
            const summary = parseLedgerSummary(text);
            if (summary) return summary;
        }
        return null;
    }

    async function prepare(job, data, items) {
        const { context, state, snap } = job;
        const tokenCounts = { ...data.tokenCounts };
        let added = false;
        for (const { entry, key } of items) {
            if (entry.tokenCount != null) continue;
            if (!job.alive()) return;
            if (!counts.has(key)) {
                let n;
                try { n = await context.getTokenCountAsync(`${formatLedgerLine(entry)}\n`); }
                catch { warn('tokenizer-unavailable'); break; }
                if (!job.alive()) return;
                if (!Number.isFinite(n) || n < 0) break;
                counts.set(key, Math.ceil(n));
            }
            entry.tokenCount = tokenCounts[key] = counts.get(key);
            added = true;
        }
        const batch = selectLedgerBatch(state, items);
        let pending;
        try {
            const table = batch && readChronicleContext(logicalSource.getCachedTable(snap));
            if (!table) return;
            const summary = await summarize(job, batch, table);
            if (!summary || !job.alive()) return;
            const fresh = await logicalSource.read();
            if (!job.alive() || !published(fresh) || !sameBranch(snap, fresh)) return;
            const latest = fresh.revision === snap.revision ? table : readChronicleContext(logicalSource.getCachedTable(fresh));
            if (!latest || !fresh.turns.some(t => t.turnId === batch.boundary.turnId)) return;
            const row = buildLedgerRow(state, batch.entries, latest.indexCode, summary);
            pending = { boundary: batch.boundary, input: { ...identity(fresh), batchId: batch.boundary.batchId, row } };
            data = { ...data, pending: { ...data.pending, [snap.branchId]: pending } };
        } finally {
            // 本次发布的新增计数和待写原文合并保存；没有增量不写盘。
            if ((added || pending) && job.alive()) await save(job, { ...data, tokenCounts });
        }
        return pending;
    }

    async function confirm(job, receipt) {
        const { snap, state } = job;
        const data = read(snap);
        const pending = data.pending[snap.branchId];
        const batch = { ...pending.boundary, anchorTurnId: pending.input.expectedHeadTurnId, indexCode: receipt.indexCode };
        const confirmed = [...data.confirmed, batch];
        const cursor = resolveLedgerCursor(state, confirmed);
        if (cursor.through !== batch.lastSeq) return;
        const next = { confirmed, pending: { ...data.pending }, tokenCounts: { ...data.tokenCounts } };
        delete next.pending[snap.branchId];
        for (const { entry, key } of ledgerItems(state)) {
            if (isLedgerCovered(cursor, entry)) delete next.tokenCounts[key];
        }
        if (await save(job, next)) onView(snap, { ledgerCursor: cursor });
    }

    async function submit(job, pending) {
        const { snap, api } = job;
        const { input, boundary } = pending;
        if (!job.alive()) return;
        // 重启后仅剩待确认原文，先恢复；不能假定上次调用一定未开始。
        if (unknown === pending || knownPending !== pending) {
            const recovered = await recover({ abandonUnpublished: false });
            if (!recovered?.ok || !job.alive()) return;
            const fresh = await logicalSource.read();
            if (!job.alive() || !published(fresh) || !sameBranch(fresh, snap)) return;
            unknown = null;
            knownPending = pending;
        }
        // 用原 revision 探测同批同内容。接口先查 duplicate，未命中时旧身份不能误写到新 head。
        let result;
        try { result = await api.appendZeroLayerChronicle(input); }
        catch { result = { ok: false, error: { code: 'persist-unknown' } }; }
        if (!job.alive()) return;
        if (result?.ok === true) {
            // 新行会增加 revision。回执快照单独消费，避免本次发布既存 pending 又存游标。
            // 宿主会合并同头通知，所以还需主动刷新；重启丢失回执时由原稿 duplicate 恢复。
            if (result.value.duplicate && result.value.revision === snap.revision) {
                await confirm(job, result.value);
                return;
            }
            receipt = { pending, value: result.value };
            const fresh = await logicalSource.read();
            if (job.alive() && published(fresh) && sameBranch(fresh, snap)) notify(fresh);
            return;
        }
        const code = result?.error?.code;
        warn(code || 'append-failed');
        if (code === 'persist-unknown') {
            // 仅在显式恢复成功且重新取得本分支快照后，以原稿再确认一次。
            unknown = pending;
            if (!job.recovering) {
                job.recovering = true;
                await submit(job, pending);
            }
        } else if (code === 'revision-conflict' || code === 'index-conflict') {
            // 这两个结果意味着原批次确实不存在。只重定写入身份和被 AI 占用的编号，不重新生成。
            const fresh = await logicalSource.read();
            if (!job.alive() || !published(fresh) || !sameBranch(fresh, snap)) return;
            const table = readChronicleContext(logicalSource.getCachedTable(fresh));
            if (!table) return;
            const data = read(fresh);
            const latest = replay(fresh);
            const target = { ...boundary, anchorTurnId: fresh.headTurnId };
            if (!latest || resolveLedgerCursor(latest, [...data.confirmed, target]).through !== boundary.lastSeq) return;
            const replacement = { boundary, input: { ...input, ...identity(fresh), row: { ...input.row, indexCode: table.indexCode } } };
            if (fresh.revision === input.expectedRevision && table.indexCode === input.row.indexCode) return;
            if (await save(job, { ...data, pending: { ...data.pending, [snap.branchId]: replacement } })) {
                knownPending = replacement;
                if (fresh.revision !== snap.revision) notify(fresh);
            }
        }
    }

    async function run(snap) {
        const context = getContext();
        const api = getApi();
        if (!context?.chatMetadata || typeof context.saveMetadata !== 'function' || !api?.appendZeroLayerChronicle) return;
        const current = owner;
        const alive = () => current === owner && context.chatMetadata === getContext()?.chatMetadata
            && sameBranch(logicalSource.getCached(), snap);
        if (!alive()) return;
        const data = read(snap) || { confirmed: [], pending: {}, tokenCounts: {} };
        // 每次处理从本快照正式重放，不从 HUD 草稿取数据。
        const state = replay(snap);
        if (!state || state.haltsWrite) return;
        applyLedgerProgress(state, data);
        onView(snap, state);
        const job = { context, api, snap, state, alive };
        let pending = data.pending[snap.branchId];
        if (pending) {
            const batch = { ...pending.boundary, anchorTurnId: pending.input.expectedHeadTurnId };
            if (resolveLedgerCursor(state, [...data.confirmed, batch]).through !== batch.lastSeq) return;
            if (receipt?.pending === pending && snap.revision >= receipt.value.revision) {
                const confirmed = receipt.value;
                receipt = null;
                await confirm(job, confirmed);
                return;
            }
        } else {
            if (typeof context.getTokenCountAsync !== 'function') return;
            pending = await prepare(job, data, ledgerItems(state));
            if (alive()) knownPending = pending;
        }
        if (pending && alive()) await submit(job, pending);
    }

    function reset() {
        owner = null;
        queued = last = null;
        unknown = null;
        knownPending = null;
        receipt = null;
        counts.clear();
    }

    function notify(snap) {
        if (snap?.ok && owner && !sameBranch(owner, snap)) reset();
        if (!published(snap)) return active;
        if (!sameBranch(owner, snap)) {
            reset();
            owner = { sessionId: snap.sessionId, branchId: snap.branchId };
        }
        if (last?.revision === snap.revision && last.headTurnId === snap.headTurnId) return active;
        queued = last = snap;
        if (!active) active = Promise.resolve().then(async () => {
            try {
                while (queued) {
                    const next = queued;
                    queued = null;
                    try { await run(next); } catch (error) { warn(error?.reason || error?.message || 'compression-failed'); }
                }
            } finally { active = null; }
        });
        return active;
    }
    return { notify, reset, read };
}
