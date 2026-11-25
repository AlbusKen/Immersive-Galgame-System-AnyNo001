// 生存版战斗发件箱（计划第 15 节）：
// - 使用 IndexedDB（库名 surv-combat-outbox，无 IDB 时降级内存）替代物理楼 extra.igsCombat，
//   彻底满足零层物理楼数恒 1 约束；
// - 填上第 6 步 combat-outbox-adapter.js 的 read / write 接口，支持中断后续战、战报幂等重发、
//   以及在新回合血统中确认同 reportId 已回执后自动清理。

import { parseTurnBlock } from './turn-journal/block.js';

export const COMBAT_OUTBOX_DB_NAME = 'surv-combat-outbox';
const STATE_STORE = 'combat_states';
const REPORT_STORE = 'pending_reports';

function anchorKeyOf(anchor, key) {
    const scope = anchor && typeof anchor === 'object'
        ? (anchor.turnId ?? anchor.messageId ?? anchor.combatId ?? 'default')
        : String(anchor ?? 'default');
    return `${String(scope)}|${String(key || 'igsCombat')}`;
}

function createMemoryStorage() {
    const states = new Map();
    const reports = new Map();
    return {
        kind: 'memory',
        async getAllStates() { return [...states.values()].map((v) => structuredClone(v)); },
        async putState(record) { states.set(record.id, structuredClone(record)); },
        async deleteState(id) { states.delete(id); },
        async getAllReports() { return [...reports.values()].map((v) => structuredClone(v)); },
        async putReport(record) { reports.set(record.reportId, structuredClone(record)); },
        async deleteReport(reportId) { reports.delete(reportId); },
        async clearAll() { states.clear(); reports.clear(); },
    };
}

function createIdbStorage(idbFactory) {
    let dbPromise = null;
    const openDb = () => {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const req = idbFactory.open(COMBAT_OUTBOX_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STATE_STORE)) {
                    db.createObjectStore(STATE_STORE, { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains(REPORT_STORE)) {
                    db.createObjectStore(REPORT_STORE, { keyPath: 'reportId' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('combat-outbox-idb-open-failed'));
        });
        return dbPromise;
    };

    const runTx = async (storeName, mode, fn) => {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, mode);
            const store = tx.objectStore(storeName);
            const req = fn(store);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('combat-outbox-idb-tx-failed'));
        });
    };

    return {
        kind: 'indexeddb',
        async getAllStates() { return (await runTx(STATE_STORE, 'readonly', (s) => s.getAll())) || []; },
        async putState(record) { await runTx(STATE_STORE, 'readwrite', (s) => s.put(record)); },
        async deleteState(id) { await runTx(STATE_STORE, 'readwrite', (s) => s.delete(id)); },
        async getAllReports() { return (await runTx(REPORT_STORE, 'readonly', (s) => s.getAll())) || []; },
        async putReport(record) { await runTx(REPORT_STORE, 'readwrite', (s) => s.put(record)); },
        async deleteReport(reportId) { await runTx(REPORT_STORE, 'readwrite', (s) => s.delete(reportId)); },
        async clearAll() {
            await runTx(STATE_STORE, 'readwrite', (s) => s.clear());
            await runTx(REPORT_STORE, 'readwrite', (s) => s.clear());
        },
    };
}

export function createCombatOutbox({
    indexedDB = null,
    draftsStore = null,
} = {}) {
    const backend = indexedDB && typeof indexedDB.open === 'function'
        ? createIdbStorage(indexedDB)
        : createMemoryStorage();

    // 同步热缓存：让 combat-services 的同步 read() 零延迟获取进行中的战斗存档，重启经 hydrate() 自动复原
    const stateCache = new Map(); // id -> { id, anchor, key, value, updatedAt }
    const reportCache = new Map(); // reportId -> { reportId, combatId, op, scope, status, attempts, updatedAt }
    let hydrated = false;

    async function hydrate() {
        try {
            const [states, reports] = await Promise.all([
                backend.getAllStates(),
                backend.getAllReports(),
            ]);
            stateCache.clear();
            for (const s of states) {
                if (s && s.id) stateCache.set(s.id, s);
            }
            reportCache.clear();
            for (const r of reports) {
                if (r && r.reportId) reportCache.set(r.reportId, r);
            }
            hydrated = true;
            return { ok: true, states: stateCache.size, pendingReports: reportCache.size };
        } catch (error) {
            return { ok: false, reason: 'combat-outbox-hydrate-failed', message: String(error?.message || error) };
        }
    }

    // 兼容第 6 步 combat-outbox-adapter.js 的同步 read 接口
    function read(anchor, key) {
        const id = anchorKeyOf(anchor, key);
        const entry = stateCache.get(id);
        return { ok: true, value: entry ? structuredClone(entry.value) : null };
    }

    // 兼容第 6 步 combat-outbox-adapter.js 的 write 接口（绝不触碰物理楼层或 saveChat）
    async function write(anchor, key, patch, options = {}) {
        const id = anchorKeyOf(anchor, key);
        const prev = stateCache.get(id)?.value;
        const nextValue = options.replace === true
            ? structuredClone(patch)
            : (prev && typeof prev === 'object' && patch && typeof patch === 'object' && !Array.isArray(patch)
                ? { ...structuredClone(prev), ...structuredClone(patch) }
                : structuredClone(patch));
        const record = {
            id,
            anchor: anchor && typeof anchor === 'object' ? { ...anchor } : { raw: anchor ?? null },
            key: String(key || 'igsCombat'),
            value: nextValue,
            updatedAt: Date.now(),
        };
        stateCache.set(id, record);
        try {
            await backend.putState(record);
        } catch (error) {
            return { ok: false, reason: 'combat-outbox-write-failed', message: String(error?.message || error) };
        }
        return { ok: true, id, value: structuredClone(nextValue) };
    }

    async function clearState(anchor, key) {
        const id = anchorKeyOf(anchor, key);
        stateCache.delete(id);
        try { await backend.deleteState(id); } catch { /* ignore */ }
        return { ok: true };
    }

    function listActiveStates() {
        return [...stateCache.values()].map((s) => structuredClone(s));
    }

    // 写入待回执战报并幂等投递 combat-report op 至 draftsStore（同 reportId 重发不产生重复草稿）
    async function enqueueCombatReport({
        combatId,
        reportId,
        outcome,
        used = [],
        wounds = [],
        growth = [],
        scope = null,
    } = {}) {
        const cId = String(combatId || '').trim();
        const rId = String(reportId || `rep_${cId}`).trim();
        if (!cId) return { ok: false, reason: 'invalid-combat-id' };
        const op = {
            v: 1,
            op: 'combat-report',
            combatId: cId,
            reportId: rId,
            outcome: String(outcome || 'victory'),
            ...(Array.isArray(used) && used.length ? { used: structuredClone(used) } : {}),
            ...(wounds && ((Array.isArray(wounds) && wounds.length) || (!Array.isArray(wounds) && Object.keys(wounds).length))
                ? { wounds: structuredClone(wounds) }
                : {}),
            ...(Array.isArray(growth) && growth.length ? { growth: structuredClone(growth) } : {}),
        };

        const existing = reportCache.get(rId);
        const record = {
            reportId: rId,
            combatId: cId,
            op,
            scope: scope ? { ...scope } : (existing?.scope || null),
            status: 'pending',
            attempts: (existing?.attempts || 0) + 1,
            updatedAt: Date.now(),
        };
        reportCache.set(rId, record);
        await backend.putReport(record);

        const delivery = await flushReportToDrafts(record);
        return {
            ok: true,
            reportId: rId,
            combatId: cId,
            op,
            duplicated: Boolean(existing),
            deliveredToDrafts: delivery.ok,
            skippedDuplicateInDrafts: Boolean(delivery.skippedDuplicate),
        };
    }

    async function flushReportToDrafts(record, scopeOverride = null) {
        const targetScope = scopeOverride || record?.scope;
        if (!draftsStore || !targetScope) return { ok: false, reason: 'drafts-or-scope-missing' };
        const loaded = await draftsStore.load(targetScope);
        const alreadyInDrafts = loaded.ok && loaded.draft?.items?.some(
            (it) => it?.op?.op === 'combat-report' && it.op.reportId === record.reportId,
        );
        if (alreadyInDrafts) {
            return { ok: true, skippedDuplicate: true };
        }
        const enq = await draftsStore.enqueueOp(targetScope, record.op, { source: 'combat-outbox' });
        return enq;
    }

    // 幂等重发所有未回执战报到当前草稿作用域（中断重启或切回后恢复）
    async function resendPendingReports(scope) {
        const results = [];
        for (const record of reportCache.values()) {
            record.attempts = (record.attempts || 0) + 1;
            record.updatedAt = Date.now();
            if (scope) record.scope = { ...scope };
            await backend.putReport(record);
            const res = await flushReportToDrafts(record, scope);
            results.push({ reportId: record.reportId, combatId: record.combatId, ...res });
        }
        return { ok: true, count: results.length, results };
    }

    // 扫描已发布的逻辑血统：凡同 reportId 已出现在任何回合的 <surv-turn> 中，即视为已回执并自动清理！
    async function acknowledgePublishedReports(turns = []) {
        const publishedIds = new Set();
        for (const turn of Array.isArray(turns) ? turns : []) {
            const parsed = parseTurnBlock(turn?.input ?? '');
            if (!parsed.ok || !parsed.hasBlock) continue;
            for (const op of parsed.ops || []) {
                if (op && op.op === 'combat-report' && op.reportId) {
                    publishedIds.add(String(op.reportId));
                }
            }
        }

        const cleaned = [];
        for (const rId of [...reportCache.keys()]) {
            if (!publishedIds.has(rId)) continue;
            const rec = reportCache.get(rId);
            reportCache.delete(rId);
            await backend.deleteReport(rId);
            // 同步清理该场战斗的进行中状态
            for (const [sId, sRec] of [...stateCache.entries()]) {
                if (sRec?.anchor?.combatId === rec.combatId || sRec?.value?.combatId === rec.combatId) {
                    stateCache.delete(sId);
                    await backend.deleteState(sId);
                }
            }
            cleaned.push(rId);
        }
        return { ok: true, cleaned, remaining: reportCache.size };
    }

    function listPendingReports() {
        return [...reportCache.values()].map((r) => structuredClone(r));
    }

    async function clearAll() {
        stateCache.clear();
        reportCache.clear();
        await backend.clearAll();
        return { ok: true };
    }

    return {
        backendKind: backend.kind,
        isHydrated: () => hydrated,
        hydrate,
        read,
        write,
        clearState,
        listActiveStates,
        enqueueCombatReport,
        resendPendingReports,
        acknowledgePublishedReports,
        listPendingReports,
        clearAll,
    };
}
