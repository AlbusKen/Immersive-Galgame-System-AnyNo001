// IGS 账本的回合日志表适配器：实现 IGS tables 接口（read / append / ensure）。
// 约束：
// 1. read()：从逻辑聊天源重放当前血统上已发布的条目，再叠加当前作用域草稿中标记为 pending: true 的草稿条目；
//    逻辑源未就绪或读取失败时返回失败，绝不当作空表；
// 2. append(kind, records)：把记录编码为 combat-panel (kind: 'table-append') op 写入本地草稿库；
// 3. ensure()：恒为 ok（零层模式不建数据库受管表，不触碰数据库表 CRUD）。

import { extractJournalLineage } from './turn-journal/lineage.js';
import { collectPendingDraftsForSnapshot } from './turn-composer.js';
import { buildSurvivalStarterCombatRecords } from './survival-starter-deck.js';

export const JOURNAL_TABLE_KINDS = Object.freeze(['profile', 'ledger', 'attribute', 'stats', 'points']);
const ALLOWED_KINDS = new Set(JOURNAL_TABLE_KINDS);

function cloneRow(row, pending = false) {
    const copy = structuredClone(row);
    if (pending) copy.pending = true;
    return copy;
}

function makeEmptyBuckets() {
    return {
        profile: [],
        ledger: [],
        attribute: [],
        stats: [],
        points: [],
    };
}

function collectOpEntries(op) {
    if (!op || op.op !== 'combat-panel' || op.kind !== 'table-append') return null;
    const table = typeof op.table === 'string' ? op.table.trim() : '';
    if (!ALLOWED_KINDS.has(table)) return null;
    const list = Array.isArray(op.entries)
        ? op.entries
        : (op.entry && typeof op.entry === 'object' ? [op.entry] : []);
    return { table, list };
}

function pushDedup(target, seen, row, pending) {
    if (!row || typeof row !== 'object') return;
    const key = row.id != null
        ? (row.version != null && row.definition ? `${row.id}|${row.version}` : String(row.id))
        : null;
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    target.push(cloneRow(row, pending));
}

export function createTurnJournalTables(source, drafts, options = {}) {
    const allowedKinds = Array.isArray(options.kinds) && options.kinds.length
        ? options.kinds.filter((k) => ALLOWED_KINDS.has(k))
        : [...JOURNAL_TABLE_KINDS];
    const kindSet = new Set(allowedKinds);
    const resolveUserName = typeof options.userName === 'function'
        ? () => { try { return String(options.userName() || '').trim(); } catch { return ''; } }
        : () => String(options.userName || '').trim();

    let tableVersion = 1;
    let exportRef = {};
    let tail = Promise.resolve();
    const listeners = new Set();

    // 同步草稿镜像缓存：供同步 read() 叠加本地 pending 草稿，随 append / drafts.subscribe / source.subscribe 自动更新
    let pendingSnapshotKey = '';
    let pendingBuckets = makeEmptyBuckets();
    let pendingRawItems = [];

    const serial = (task) => {
        const run = tail.then(task, task);
        tail = run.catch(() => {});
        return run;
    };

    function bumpVersion() {
        tableVersion += 1;
        exportRef = { version: tableVersion };
        for (const fn of [...listeners]) {
            try { fn(); } catch { /* ignore */ }
        }
    }

    function snapshotScopeKey(snap) {
        if (!snap || snap.ok !== true) return '';
        return `${snap.sessionId}|${snap.branchId}|${snap.headTurnId ?? 'root'}|${snap.revision}`;
    }

    function applyPendingItems(snap, items) {
        const buckets = makeEmptyBuckets();
        const seenByKind = Object.fromEntries(JOURNAL_TABLE_KINDS.map((k) => [k, new Set()]));
        const rawList = [];
        for (const item of Array.isArray(items) ? items : []) {
            const extracted = collectOpEntries(item?.op);
            if (!extracted) continue;
            for (const rec of extracted.list) {
                pushDedup(buckets[extracted.table], seenByKind[extracted.table], rec, true);
                rawList.push({ kind: extracted.table, id: item.id, record: rec, pending: true });
            }
        }
        pendingSnapshotKey = snapshotScopeKey(snap);
        pendingBuckets = buckets;
        pendingRawItems = rawList;
        bumpVersion();
    }

    async function refreshDrafts(snapOverride = null) {
        const snap = snapOverride || source?.getCached?.() || (typeof source?.read === 'function' ? await source.read() : null);
        if (!snap || snap.ok !== true || !drafts) {
            pendingSnapshotKey = '';
            pendingBuckets = makeEmptyBuckets();
            pendingRawItems = [];
            bumpVersion();
            return { ok: false, reason: snap?.reason || 'logical-source-not-ready' };
        }
        const collected = await collectPendingDraftsForSnapshot(drafts, snap);
        if (!collected.ok) {
            pendingSnapshotKey = '';
            pendingBuckets = makeEmptyBuckets();
            pendingRawItems = [];
            bumpVersion();
            return collected;
        }
        applyPendingItems(snap, collected.items);
        return { ok: true, count: pendingRawItems.length };
    }

    let offSource = null;
    let offDrafts = null;
    if (source && typeof source.subscribe === 'function') {
        offSource = source.subscribe((ev) => {
            if (ev && ev.ok === true) {
                void refreshDrafts(ev);
            } else {
                pendingSnapshotKey = '';
                pendingBuckets = makeEmptyBuckets();
                pendingRawItems = [];
                bumpVersion();
            }
        });
    }
    if (drafts && typeof drafts.subscribe === 'function') {
        offDrafts = drafts.subscribe(() => {
            void refreshDrafts();
        });
    }

    const client = {
        version: () => tableVersion,
        stats: { exports: 0 },
        readTables: () => ({ ok: true, data: exportRef }),
        readSheets: () => ({ ok: true, sheets: [] }),
        invalidate: () => {
            exportRef = { version: tableVersion };
        },
        registerCallback: () => false,
        unregisterCallback: () => {},
        dispose: () => {
            if (typeof offSource === 'function') { try { offSource(); } catch { /* ignore */ } }
            if (typeof offDrafts === 'function') { try { offDrafts(); } catch { /* ignore */ } }
            offSource = null;
            offDrafts = null;
            listeners.clear();
        },
    };

    function layout() {
        const snap = source?.getCached?.();
        if (!snap || snap.ok !== true) {
            const waiting = !snap || snap.state === 'waiting';
            return {
                ok: false,
                status: waiting ? 'waiting' : 'failed',
                reason: snap?.reason || 'combat-table-not-ready',
            };
        }
        return {
            ok: true,
            status: 'ready',
            layout: 'v2',
            marked: true,
            zeroLayer: true,
            markerPending: false,
            hasRecords: true,
            hasEvidence: false,
        };
    }

    function read({ kinds = allowedKinds } = {}) {
        const selected = Array.isArray(kinds) ? kinds : allowedKinds;
        if (selected.some((k) => !kindSet.has(k))) {
            return { ok: false, status: 'failed', reason: 'combat-table-unknown-kind' };
        }
        const snap = source?.getCached?.();
        if (!snap || snap.ok !== true) {
            const waiting = !snap || snap.state === 'waiting';
            return {
                ok: false,
                status: waiting ? 'waiting' : 'failed',
                reason: snap?.reason || 'combat-table-not-ready',
            };
        }

        // 重放当前血统上所有已发布的 table-append 条目（按 batchId 去重）
        const lineage = extractJournalLineage(snap.turns || []);
        const published = makeEmptyBuckets();
        const seenPublished = Object.fromEntries(JOURNAL_TABLE_KINDS.map((k) => [k, new Set()]));
        let startOp = null;

        for (const entry of lineage.entries) {
            for (const op of entry.validOps) {
                if (!startOp && op && op.op === 'start') {
                    startOp = op;
                }
                const extracted = collectOpEntries(op);
                if (!extracted) continue;
                for (const rec of extracted.list) {
                    pushDedup(published[extracted.table], seenPublished[extracted.table], rec, false);
                }
            }
        }

        // 若当前血统已发布 survival start op，确定性派生主角的初始职业、20 张废土起始卡组与六维初始化（version: 0），
        // 零额外正文/prompt 开销且天然兼容回退与已有存档；任何后续已发布的显式档案/属性记录都会自动覆盖。
        if (startOp) {
            const seeded = buildSurvivalStarterCombatRecords(startOp, {
                userName: resolveUserName(),
                createdAt: 1,
            });
            if (seeded.ok) {
                const existingProfileIds = new Set(published.profile.map((p) => p && p.id).filter(Boolean));
                const existingDeckNames = new Set(
                    published.profile
                        .filter((p) => p && (p.kind === 'deck-character' || p.definition?.kind === 'deck-character'))
                        .map((p) => String(p.definition?.name || '').trim())
                        .filter(Boolean),
                );
                for (const prof of seeded.profiles) {
                    if (existingProfileIds.has(prof.id)) continue;
                    if (prof.kind === 'deck-character' && existingDeckNames.has(String(prof.definition?.name || '').trim())) continue;
                    pushDedup(published.profile, seenPublished.profile, prof, false);
                }
                const existingAttrBases = new Set(
                    published.attribute
                        .filter((a) => a && (a.type === 'init' || a.type === 'hero-base'))
                        .map((a) => a.character)
                        .filter(Boolean),
                );
                for (const attr of seeded.attributes) {
                    if (existingAttrBases.has(attr.character)) continue;
                    pushDedup(published.attribute, seenPublished.attribute, attr, false);
                }
            }
        }

        // 若当前快照作用域与内存镜像一致，叠加标记为 pending: true 的本地草稿条目
        const activePending = snapshotScopeKey(snap) === pendingSnapshotKey ? pendingBuckets : makeEmptyBuckets();

        const out = {
            ok: true,
            status: 'ready',
            layout: 'v2',
            zeroLayer: true,
            layoutPending: false,
            haltsWrite: Boolean(lineage.hasUnsupportedVersion),
            diagnostics: [],
            missing: [],
            optionalMissing: [],
            published: {},
            pending: {},
        };

        for (const kind of selected) {
            const pubList = published[kind] || [];
            const seenCombined = new Set(seenPublished[kind]);
            const merged = pubList.slice();
            const pendList = [];
            for (const rec of activePending[kind] || []) {
                const beforeLen = merged.length;
                pushDedup(merged, seenCombined, rec, true);
                if (merged.length > beforeLen) {
                    pendList.push(merged[merged.length - 1]);
                }
            }
            out[kind] = merged;
            out.published[kind] = pubList;
            out.pending[kind] = pendList;
        }
        return out;
    }

    async function ensure({ kinds = allowedKinds } = {}) {
        const selected = Array.isArray(kinds) ? kinds : allowedKinds;
        if (selected.some((k) => !kindSet.has(k))) {
            return { ok: false, status: 'failed', reason: 'combat-table-unknown-kind' };
        }
        // 恒为 ok：零层模式不向数据库表建表或改模板
        return {
            ok: true,
            status: 'ready',
            layout: 'v2',
            zeroLayer: true,
            created: [],
            ensured: selected.slice(),
        };
    }

    async function append(kind, records, appendOptions = {}) {
        if (!kindSet.has(kind)) {
            return { ok: false, status: 'failed', reason: 'combat-table-unknown-kind' };
        }
        if (appendOptions.signal?.aborted || (typeof appendOptions.shouldStart === 'function' && appendOptions.shouldStart() === false)) {
            return { ok: false, status: 'failed', reason: 'request-stale' };
        }
        const list = (Array.isArray(records) ? records : [records]).filter((r) => r && typeof r === 'object');
        if (!list.length) {
            return { ok: true, status: 'ready', written: [], rejected: [], pending: [] };
        }

        return serial(async () => {
            if (appendOptions.signal?.aborted || (typeof appendOptions.shouldStart === 'function' && appendOptions.shouldStart() === false)) {
                return { ok: false, status: 'failed', reason: 'request-stale' };
            }
            if (!drafts || typeof drafts.enqueueOp !== 'function') {
                return { ok: false, status: 'failed', reason: 'drafts-store-unavailable' };
            }

            let snap = source?.getCached?.();
            if (!snap || snap.ok !== true) {
                snap = typeof source?.read === 'function' ? await source.read() : null;
            }
            if (!snap || snap.ok !== true) {
                return { ok: false, status: snap?.state === 'waiting' ? 'waiting' : 'failed', reason: snap?.reason || 'combat-table-not-ready' };
            }

            const lineage = extractJournalLineage(snap.turns || []);
            if (lineage.hasUnsupportedVersion) {
                return { ok: false, status: 'failed', reason: 'unsupported-journal-version' };
            }

            const scope = { sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId ?? null };
            // 写入草稿前剥离临时 pending 标记，保留干净权威载荷
            const cleanEntries = list.map((rec) => {
                const copy = structuredClone(rec);
                delete copy.pending;
                return copy;
            });

            const op = {
                v: 1,
                op: 'combat-panel',
                kind: 'table-append',
                table: kind,
                entries: cleanEntries,
            };
            const enqueued = await drafts.enqueueOp(scope, op, { source: 'turn-journal-tables', table: kind });
            if (!enqueued || enqueued.ok !== true) {
                return { ok: false, status: 'failed', reason: enqueued?.reason || 'draft-enqueue-failed' };
            }

            await refreshDrafts(snap);
            return {
                ok: true,
                status: 'ready',
                written: cleanEntries.map((r) => ({ ...r, pending: true })),
                rejected: [],
                pending: cleanEntries.map((r) => ({ ...r, pending: true })),
                draftOpId: enqueued.id,
            };
        });
    }

    function subset(subKinds) {
        const filtered = Array.isArray(subKinds) ? subKinds.filter((k) => kindSet.has(k)) : [...allowedKinds];
        return {
            client,
            serial,
            layout,
            read: (opts = {}) => read({ ...opts, kinds: opts.kinds || filtered }),
            ensure: (opts = {}) => ensure({ ...opts, kinds: opts.kinds || filtered }),
            append,
            probe: () => ({ ok: true, missing: [], zeroLayer: true }),
            subscribe(listener) {
                if (typeof listener !== 'function') return () => {};
                listeners.add(listener);
                return () => listeners.delete(listener);
            },
            matchesIncomplete: () => false,
            pending: () => pendingRawItems.filter((item) => filtered.includes(item.kind)),
            flush: async () => ({ ok: true }),
            isWriting: () => false,
            refreshDrafts,
            zeroLayer: true,
        };
    }

    return {
        ...subset(allowedKinds),
        subset,
        dispose: () => client.dispose(),
    };
}
