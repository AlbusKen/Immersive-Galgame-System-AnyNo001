import test from 'node:test';
import assert from 'node:assert/strict';

import {
    LOGICAL_HISTORY_MAX_PAGE_LIMIT,
    classifyZeroLayerError,
    createLogicalChatSource,
} from '../src/survival/logical-chat-source.js';
import {
    findLogicalTurnById,
    findLogicalTurnByOrdinal,
    getAdjacentLogicalMessage,
    toCurrentReaderMessage,
    toLogicalChatList,
    toLogicalMessageView,
    toLogicalTurnMessages,
} from '../src/survival/logical-message-view.js';

function makeTurnChain(count, prefix = 't', startParent = null) {
    const items = [];
    let parent = startParent;
    for (let i = 1; i <= count; i += 1) {
        const turnId = `${prefix}-${i}`;
        items.push({
            turnId,
            parentTurnId: parent,
            input: `input-${turnId}`,
            body: `body-${turnId}`,
            publicState: { availability: 'available', value: { idx: i } },
            settlement: [{ kind: 'table', status: 'durable' }],
        });
        parent = turnId;
    }
    return items;
}

function createFakeZeroLayer(initial = {}) {
    let sessionId = initial.sessionId ?? 'sess-1';
    let branchId = initial.branchId ?? 'branch-main';
    let revision = initial.revision ?? 1;
    let status = initial.status ?? 'published';
    let seedBody = initial.seedBody ?? 'Opening seed body.';
    let branches = new Map(Object.entries(initial.branches || { [branchId]: [] }));
    let tokenCounter = 0;
    let cursorCounter = 0;
    const snapshots = new Map(); // token -> { sessionId, branchId, revision, items, cursors: Map }
    const subscribers = new Set();

    const snapshotCalls = [];
    const historyCalls = [];
    let nextSnapshotOverride = null;
    let nextHistoryHook = null;

    function currentItems() {
        return (branches.get(branchId) || []).map((item) => ({ ...item }));
    }

    function issueSnapshot() {
        const items = currentItems();
        const head = items.length ? items[items.length - 1] : null;
        const token = `tok-${++tokenCounter}`;
        const value = {
            protocolVersion: 1,
            sessionId,
            branchId,
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            revision,
            headTurnId: head ? head.turnId : null,
            currentBody: head ? head.body : seedBody,
            currentPublicState: head ? head.publicState : { availability: 'unavailable', value: null },
            status,
            snapshotToken: token,
        };
        snapshots.set(token, { sessionId, branchId, revision, items, cursors: new Map() });
        return value;
    }

    const api = {
        zeroLayer: {
            async getSnapshot(query) {
                snapshotCalls.push(query);
                if (!query || query.version !== 1) {
                    return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                }
                if (typeof nextSnapshotOverride === 'function') {
                    const fn = nextSnapshotOverride;
                    nextSnapshotOverride = null;
                    return fn(issueSnapshot);
                }
                return { ok: true, value: issueSnapshot() };
            },

            async readHistory(query) {
                historyCalls.push(query);
                if (typeof nextHistoryHook === 'function') {
                    const overridden = await nextHistoryHook(query, snapshots);
                    if (overridden !== undefined) return overridden;
                }
                if (!query || query.version !== 1) {
                    return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                }
                const snap = query.snapshotToken ? snapshots.get(query.snapshotToken) : null;
                if (query.snapshotToken && !snap) {
                    return { ok: false, error: { code: 'snapshot-stale', message: 'token expired', retryable: true, recoveryAction: 'reload' } };
                }
                const activeSnap = snap || (() => {
                    const val = issueSnapshot();
                    return snapshots.get(val.snapshotToken);
                })();
                if (activeSnap.sessionId !== sessionId || activeSnap.branchId !== branchId) {
                    return { ok: false, error: { code: 'scope-changed', message: 'scope changed', retryable: true, recoveryAction: 'reload' } };
                }
                const limit = Math.min(LOGICAL_HISTORY_MAX_PAGE_LIMIT, Math.max(1, Number(query.limit) || 20));
                const direction = query.direction || 'older';
                const cursor = query.cursor ? activeSnap.cursors.get(query.cursor) : null;
                if (query.cursor && !cursor) {
                    return { ok: false, error: { code: 'snapshot-stale', message: 'cursor stale', retryable: true, recoveryAction: 'reload' } };
                }
                const boundary = cursor ? activeSnap.items.findIndex((t) => t.turnId === cursor.boundary) : -1;
                const start = direction === 'newer'
                    ? (cursor ? boundary + 1 : 0)
                    : Math.max(0, (cursor ? boundary : activeSnap.items.length) - limit);
                const end = direction === 'newer'
                    ? Math.min(activeSnap.items.length, start + limit)
                    : (cursor ? boundary : activeSnap.items.length);
                const items = activeSnap.items.slice(start, end);
                const hasMore = direction === 'newer' ? end < activeSnap.items.length : start > 0;
                let nextCursor = null;
                if (hasMore) {
                    nextCursor = `cur-${++cursorCounter}`;
                    const nextBoundary = direction === 'newer' ? items[items.length - 1].turnId : items[0].turnId;
                    activeSnap.cursors.set(nextCursor, { direction, boundary: nextBoundary });
                }
                return {
                    ok: true,
                    value: {
                        items: structuredClone(items),
                        snapshotToken: query.snapshotToken || '',
                        sourceRevision: activeSnap.revision,
                        nextCursor,
                        hasMore,
                    },
                };
            },

            subscribe(listener) {
                subscribers.add(listener);
                const items = currentItems();
                listener({
                    kind: 'snapshot',
                    sessionId,
                    branchId,
                    revision,
                    headTurnId: items.length ? items[items.length - 1].turnId : null,
                });
                return () => subscribers.delete(listener);
            },
        },
    };

    return {
        api,
        snapshotCalls,
        historyCalls,
        setNextSnapshotOverride(fn) { nextSnapshotOverride = fn; },
        setHistoryHook(fn) { nextHistoryHook = fn; },
        setBranch(nextBranchId, items) {
            branchId = nextBranchId;
            if (items) branches.set(nextBranchId, items);
            revision += 1;
        },
        appendTurns(extraTurns) {
            const existing = branches.get(branchId) || [];
            branches.set(branchId, [...existing, ...extraTurns]);
            revision += 1;
        },
        setStatus(nextStatus) { status = nextStatus; revision += 1; },
        invalidateSnapshots() { snapshots.clear(); },
        emitChange(kind = 'changed') {
            const items = currentItems();
            const change = {
                kind,
                sessionId,
                branchId,
                revision,
                headTurnId: items.length ? items[items.length - 1].turnId : null,
            };
            for (const fn of [...subscribers]) {
                if (kind === 'scope-invalidated') subscribers.delete(fn);
                fn(change);
            }
        },
        subscriberCount() { return subscribers.size; },
    };
}

test('classifyZeroLayerError maps errors into waiting, scope-invalidated, and read-failed', () => {
    assert.equal(classifyZeroLayerError('loading'), 'waiting');
    assert.equal(classifyZeroLayerError('not-ready'), 'waiting');
    assert.equal(classifyZeroLayerError('snapshot-stale'), 'scope-invalidated');
    assert.equal(classifyZeroLayerError('scope-changed'), 'scope-invalidated');
    assert.equal(classifyZeroLayerError('scope-invalidated'), 'scope-invalidated');
    assert.equal(classifyZeroLayerError('storage-read-failed'), 'read-failed');
    assert.equal(classifyZeroLayerError('corrupt-data'), 'read-failed');
    assert.equal(classifyZeroLayerError('history-unavailable'), 'read-failed');
    assert.equal(classifyZeroLayerError('mode-disabled'), 'read-failed');
});

test('multi-page (>100 turns) pagination backtracks full lineage and incremental refresh fetches only newest page', async () => {
    const chain = makeTurnChain(245, 'turn');
    const fake = createFakeZeroLayer({ branches: { 'branch-main': chain }, revision: 245 });
    const source = createLogicalChatSource(fake.api);

    const res1 = await source.read();
    assert.equal(res1.ok, true);
    assert.equal(res1.state, 'ready');
    assert.equal(res1.turns.length, 245);
    assert.equal(res1.turns[0].turnId, 'turn-1');
    assert.equal(res1.turns[0].ordinal, 1);
    assert.equal(res1.turns[0].parentTurnId, null);
    assert.equal(res1.turns[244].turnId, 'turn-245');
    assert.equal(res1.turns[244].ordinal, 245);
    assert.equal(res1.turns[244].parentTurnId, 'turn-244');
    // 245 条按 100 条/页应恰好翻 3 页
    assert.equal(fake.historyCalls.length, 3);
    assert.ok(fake.historyCalls.every((q) => q.limit === 100 && q.direction === 'older' && q.version === 1));

    // 同 revision 二次读取直接命中缓存，不发 readHistory
    const resCached = await source.read();
    assert.equal(resCached.ok, true);
    assert.equal(resCached.turns.length, 245);
    assert.equal(fake.historyCalls.length, 3);

    // 同分支新增 2 个回合 -> 增量读取只翻 1 页（重叠拼接）
    fake.appendTurns([
        { turnId: 'turn-246', parentTurnId: 'turn-245', input: 'in-246', body: 'body-246' },
        { turnId: 'turn-247', parentTurnId: 'turn-246', input: 'in-247', body: 'body-247' },
    ]);
    const res2 = await source.read();
    assert.equal(res2.ok, true);
    assert.equal(res2.turns.length, 247);
    assert.equal(res2.turns[245].turnId, 'turn-246');
    assert.equal(res2.turns[245].ordinal, 246);
    assert.equal(res2.turns[246].turnId, 'turn-247');
    assert.equal(res2.turns[246].ordinal, 247);
    assert.equal(fake.historyCalls.length, 4, 'incremental refresh should issue only 1 readHistory page');
});

test('snapshot-stale mid-pagination discards partial pages and reloads cleanly from new snapshot', async () => {
    const chain = makeTurnChain(150, 't');
    const fake = createFakeZeroLayer({ branches: { 'branch-main': chain }, revision: 10 });
    let injectedOnce = false;
    fake.setHistoryHook((query) => {
        // 第 2 页（带 cursor）首次触发 snapshot-stale
        if (query.cursor && !injectedOnce) {
            injectedOnce = true;
            return {
                ok: false,
                error: { code: 'snapshot-stale', message: 'changed during pagination', retryable: true, recoveryAction: 'reload' },
            };
        }
        return undefined;
    });

    const source = createLogicalChatSource(fake.api);
    const res = await source.read();
    assert.equal(res.ok, true);
    assert.equal(res.turns.length, 150);
    assert.equal(res.turns[0].turnId, 't-1');
    assert.equal(res.turns[149].turnId, 't-150');
    assert.equal(fake.snapshotCalls.length, 2, 'should re-fetch snapshot after snapshot-stale');
    assert.equal(fake.historyCalls.length, 4, '2 calls failed + 2 calls succeeded on reload');
});

test('scope-invalidated clears cache immediately, notifies subscriber, and reloads new branch', async () => {
    const branchA = makeTurnChain(3, 'a');
    const branchB = [
        branchA[0],
        { turnId: 'b-2', parentTurnId: 'a-1', input: 'in-b2', body: 'body-b2' },
    ];
    const fake = createFakeZeroLayer({
        branches: { 'branch-a': branchA, 'branch-b': branchB },
        branchId: 'branch-a',
        revision: 5,
    });
    const source = createLogicalChatSource(fake.api);

    const initial = await source.read();
    assert.equal(initial.ok, true);
    assert.equal(source.getCached().branchId, 'branch-a');

    const events = [];
    let cacheDuringInvalidated = 'not-checked';
    const unsub = source.subscribe((ev) => {
        events.push(ev);
        if (ev.kind === 'scope-invalidated') {
            cacheDuringInvalidated = source.getCached();
        }
    });

    // 等待初始 subscribe 的 snapshot 刷新稳定
    await new Promise((r) => setTimeout(r, 20));

    // 切到分支 B 并广播 scope-invalidated
    fake.setBranch('branch-b');
    fake.emitChange('scope-invalidated');

    assert.equal(cacheDuringInvalidated, null, 'cache must be cleared synchronously on scope-invalidated');
    assert.ok(events.some((e) => e.kind === 'scope-invalidated' && e.state === 'scope-invalidated'));

    await new Promise((r) => setTimeout(r, 30));
    const after = source.getCached();
    assert.ok(after, 'source should reload after scope-invalidated');
    assert.equal(after.branchId, 'branch-b');
    assert.deepEqual(after.turns.map((t) => t.turnId), ['a-1', 'b-2']);
    assert.deepEqual(after.turns.map((t) => t.ordinal), [1, 2]);
    assert.equal(fake.subscriberCount(), 1, 'should re-subscribe upstream after invalidation');

    unsub();
    assert.equal(fake.subscriberCount(), 0);
});

test('storage-read-failed, corrupt-data, loading/not-ready, and mode-disabled never degrade into empty turns', async () => {
    const fake = createFakeZeroLayer({ branches: { 'branch-main': makeTurnChain(2, 't') } });
    const source = createLogicalChatSource(fake.api);

    // 1. storage-read-failed
    fake.setNextSnapshotOverride(() => ({
        ok: false,
        error: { code: 'storage-read-failed', message: 'disk io error', retryable: true, recoveryAction: 'retry' },
    }));
    const failed = await source.read();
    assert.equal(failed.ok, false);
    assert.equal(failed.state, 'read-failed');
    assert.equal(failed.reason, 'storage-read-failed');
    assert.equal(failed.turns, null);

    // 2. readHistory 报 storage-read-failed
    fake.setHistoryHook(() => ({
        ok: false,
        error: { code: 'storage-read-failed', message: 'page io error', retryable: true, recoveryAction: 'retry' },
    }));
    const pageFailed = await source.read();
    assert.equal(pageFailed.ok, false);
    assert.equal(pageFailed.state, 'read-failed');
    assert.equal(pageFailed.reason, 'storage-read-failed');
    assert.equal(pageFailed.turns, null);
    fake.setHistoryHook(null);

    // 3. loading -> waiting
    fake.setNextSnapshotOverride(() => ({
        ok: false,
        error: { code: 'loading', message: 'loading carrier', retryable: true, recoveryAction: 'wait' },
    }));
    const waiting = await source.read();
    assert.equal(waiting.ok, false);
    assert.equal(waiting.state, 'waiting');
    assert.equal(waiting.reason, 'loading');
    assert.equal(waiting.turns, null);

    // 4. mode-disabled -> read-failed + modeDisabled: true
    fake.setNextSnapshotOverride(() => ({
        ok: false,
        error: { code: 'mode-disabled', message: 'zero layer off', retryable: false, recoveryAction: 'enable' },
    }));
    const disabled = await source.read();
    assert.equal(disabled.ok, false);
    assert.equal(disabled.state, 'read-failed');
    assert.equal(disabled.reason, 'mode-disabled');
    assert.equal(disabled.modeDisabled, true);
    assert.equal(disabled.turns, null);

    // 5. 未挂载 API -> waiting (not-ready)
    const unmounted = createLogicalChatSource(() => null);
    const notReady = await unmounted.read();
    assert.equal(notReady.ok, false);
    assert.equal(notReady.state, 'waiting');
    assert.equal(notReady.reason, 'not-ready');
    assert.equal(notReady.turns, null);
});

test('branch switching returns exact lineage for active branch without stale turns from old branch', async () => {
    const t1 = { turnId: 't1', parentTurnId: null, input: 'start', body: 'day 1' };
    const t2 = { turnId: 't2', parentTurnId: 't1', input: 'go north', body: 'north' };
    const t3 = { turnId: 't3', parentTurnId: 't2', input: 'camp', body: 'camp north' };
    const t4 = { turnId: 't4', parentTurnId: 't1', input: 'go south', body: 'south' };
    const t5 = { turnId: 't5', parentTurnId: 't4', input: 'scavenge', body: 'loot south' };

    const fake = createFakeZeroLayer({
        branchId: 'main',
        branches: {
            main: [t1, t2, t3],
            'fork-south': [t1, t4, t5],
        },
    });
    const source = createLogicalChatSource(fake.api);

    const rMain = await source.read();
    assert.equal(rMain.ok, true);
    assert.deepEqual(rMain.turns.map((t) => [t.ordinal, t.turnId]), [[1, 't1'], [2, 't2'], [3, 't3']]);

    fake.setBranch('fork-south');
    const rFork = await source.read();
    assert.equal(rFork.ok, true);
    assert.equal(rFork.branchId, 'fork-south');
    assert.deepEqual(rFork.turns.map((t) => [t.ordinal, t.turnId]), [[1, 't1'], [2, 't4'], [3, 't5']]);

    fake.setBranch('main');
    const rBack = await source.read();
    assert.equal(rBack.ok, true);
    assert.deepEqual(rBack.turns.map((t) => [t.ordinal, t.turnId]), [[1, 't1'], [2, 't2'], [3, 't3']]);
});

test('late read results are discarded and never overwrite newer branch cache or aborted reads', async () => {
    const branchA = makeTurnChain(2, 'a');
    const branchB = makeTurnChain(3, 'b');
    const fake = createFakeZeroLayer({
        branchId: 'branch-a',
        branches: { 'branch-a': branchA, 'branch-b': branchB },
    });

    let releaseSlowPage;
    const slowPagePromise = new Promise((res) => { releaseSlowPage = res; });
    let blockedFirst = false;

    fake.setHistoryHook(async (query, snapshots) => {
        if (!blockedFirst) {
            blockedFirst = true;
            await slowPagePromise;
            const snap = snapshots.get(query.snapshotToken);
            return {
                ok: true,
                value: {
                    items: structuredClone(snap.items),
                    snapshotToken: query.snapshotToken,
                    sourceRevision: snap.revision,
                    nextCursor: null,
                    hasMore: false,
                },
            };
        }
        return undefined;
    });

    const source = createLogicalChatSource(fake.api);
    // 启动分支 A 的慢读取
    const slowRead = source.read();
    await new Promise((r) => setTimeout(r, 10));

    // 在慢读取完成前切到分支 B 并发起快读取
    fake.setBranch('branch-b');
    const fastRead = await source.read();
    assert.equal(fastRead.ok, true);
    assert.equal(fastRead.branchId, 'branch-b');
    assert.deepEqual(fastRead.turns.map((t) => t.turnId), ['b-1', 'b-2', 'b-3']);

    // 现在放行分支 A 的迟到响应
    releaseSlowPage();
    const lateResult = await slowRead;
    assert.equal(lateResult.ok, false);
    assert.equal(lateResult.reason, 'request-stale');
    assert.equal(lateResult.turns, null);

    // 缓存必须仍为分支 B
    const cached = source.getCached();
    assert.equal(cached.branchId, 'branch-b');
    assert.deepEqual(cached.turns.map((t) => t.turnId), ['b-1', 'b-2', 'b-3']);

    // AbortSignal 中止测试
    const controller = new AbortController();
    controller.abort();
    const aborted = await source.read({ signal: controller.signal });
    assert.equal(aborted.ok, false);
    assert.equal(aborted.reason, 'request-stale');
});

test('corrupt lineage (broken parent chain or looping cursor) fails closed with corrupt-data', async () => {
    const broken = [
        { turnId: 't1', parentTurnId: null, input: 'i1', body: 'b1' },
        { turnId: 't3', parentTurnId: 't2-missing', input: 'i3', body: 'b3' },
    ];
    const fake = createFakeZeroLayer({ branches: { 'branch-main': broken } });
    const source = createLogicalChatSource(fake.api);
    const res = await source.read();
    assert.equal(res.ok, false);
    assert.equal(res.state, 'read-failed');
    assert.equal(res.reason, 'corrupt-data');
    assert.equal(res.turns, null);

    // 循环游标防御
    const loopFake = createFakeZeroLayer({ branches: { 'branch-main': makeTurnChain(120, 'l') } });
    loopFake.setHistoryHook(() => ({
        ok: true,
        value: {
            items: [{ turnId: 'l-120', parentTurnId: 'l-119', input: 'i', body: 'b' }],
            snapshotToken: 'tok-1',
            sourceRevision: 1,
            nextCursor: 'same-cursor-forever',
            hasMore: true,
        },
    }));
    const loopRes = await createLogicalChatSource(loopFake.api).read();
    assert.equal(loopRes.ok, false);
    assert.equal(loopRes.state, 'read-failed');
    assert.equal(loopRes.reason, 'corrupt-data');
    assert.equal(loopRes.turns, null);
});

test('subscribe delivers incremental updates on changed and handles synchronous mode-disabled throw gracefully', async () => {
    const fake = createFakeZeroLayer({ branches: { 'branch-main': makeTurnChain(2, 's') }, revision: 2 });
    const source = createLogicalChatSource(fake.api);
    const received = [];
    const unsub = source.subscribe((ev) => received.push(ev));
    await new Promise((r) => setTimeout(r, 20));

    fake.appendTurns([{ turnId: 's-3', parentTurnId: 's-2', input: 'in-s3', body: 'body-s3' }]);
    fake.emitChange('changed');
    await new Promise((r) => setTimeout(r, 25));

    const last = received[received.length - 1];
    assert.equal(last.ok, true);
    assert.equal(last.turns.length, 3);
    assert.equal(last.turns[2].turnId, 's-3');
    assert.equal(last.turns[2].ordinal, 3);
    unsub();

    // 上游 subscribe 同步抛 mode-disabled 时不崩溃，以 error 事件通知监听者
    const throwingApi = {
        zeroLayer: {
            async getSnapshot() {
                return { ok: false, error: { code: 'mode-disabled', message: 'off', retryable: false, recoveryAction: '' } };
            },
            async readHistory() {
                return { ok: false, error: { code: 'mode-disabled', message: 'off', retryable: false, recoveryAction: '' } };
            },
            subscribe() {
                throw Object.assign(new Error('zero layer off'), { code: 'mode-disabled' });
            },
        },
    };
    const errs = [];
    const s2 = createLogicalChatSource(throwingApi);
    const u2 = s2.subscribe((ev) => errs.push(ev));
    assert.equal(errs.length, 1);
    assert.equal(errs[0].kind, 'error');
    assert.equal(errs[0].ok, false);
    assert.equal(errs[0].reason, 'mode-disabled');
    assert.equal(errs[0].modeDisabled, true);
    u2();
});

test('logical-message-view projects ordinal/turnId/input/body, handles 0-turn opening seed, and preserves failures', async () => {
    // 0 回合开场白
    const fakeEmpty = createFakeZeroLayer({ branches: { 'branch-main': [] }, seedBody: 'Welcome to the wasteland.' });
    const sourceEmpty = createLogicalChatSource(fakeEmpty.api);
    const snapEmpty = await sourceEmpty.read();
    assert.equal(snapEmpty.ok, true);
    assert.deepEqual(snapEmpty.turns, []);
    const readerOpening = toCurrentReaderMessage(snapEmpty);
    assert.equal(readerOpening.ok, true);
    assert.equal(readerOpening.message.ordinal, 0);
    assert.equal(readerOpening.message.turnId, null);
    assert.equal(readerOpening.message.body, 'Welcome to the wasteland.');
    assert.equal(readerOpening.message.isOpeningSeed, true);

    // 多回合投影
    const turns = makeTurnChain(3, 't');
    const fake = createFakeZeroLayer({ branches: { 'branch-main': turns } });
    const snap = await createLogicalChatSource(fake.api).read();
    const projected = toLogicalTurnMessages(snap);
    assert.equal(projected.ok, true);
    assert.equal(projected.messages.length, 3);
    assert.equal(projected.messages[1].ordinal, 2);
    assert.equal(projected.messages[1].turnId, 't-2');
    assert.equal(projected.messages[1].input, 'input-t-2');
    assert.equal(projected.messages[1].body, 'body-t-2');
    assert.equal(projected.messages[1].text, 'body-t-2');

    // 相邻查找与按 turnId/ordinal 查找
    assert.equal(findLogicalTurnById(projected.messages, 't-2').ordinal, 2);
    assert.equal(findLogicalTurnByOrdinal(projected.messages, 3).turnId, 't-3');
    assert.equal(getAdjacentLogicalMessage(projected.messages, 't-2', -1).turnId, 't-1');
    assert.equal(getAdjacentLogicalMessage(projected.messages, 2, 1).turnId, 't-3');
    assert.equal(getAdjacentLogicalMessage(projected.messages, 3, 1), null);

    // 交错聊天列表投影
    const chatProj = toLogicalChatList(snap);
    assert.equal(chatProj.ok, true);
    assert.equal(chatProj.chat.length, 6);
    assert.equal(chatProj.chat[0].is_user, true);
    assert.equal(chatProj.chat[0].mes, 'input-t-1');
    assert.equal(chatProj.chat[1].is_user, false);
    assert.equal(chatProj.chat[1].mes, 'body-t-1');

    // 错误态绝不投影为空数组
    const failedProj = toLogicalTurnMessages({ ok: false, state: 'read-failed', reason: 'storage-read-failed', turns: null });
    assert.equal(failedProj.ok, false);
    assert.equal(failedProj.reason, 'storage-read-failed');
    assert.equal(failedProj.messages, null);

    const failedChat = toLogicalChatList({ ok: false, state: 'waiting', reason: 'loading', turns: null });
    assert.equal(failedChat.ok, false);
    assert.equal(failedChat.state, 'waiting');
    assert.equal(failedChat.chat, null);

    assert.equal(toLogicalMessageView({ turnId: '', ordinal: 1 }), null);
    assert.equal(toLogicalMessageView({ turnId: 't-1', ordinal: 0 }), null);
});


test('table data is bound to the exact logical snapshot, discarded on stale reads and revision changes', async () => {
    const snap = { sessionId: 'a', branchId: 'main', headTurnId: 't1', revision: 1, snapshotToken: 'tok' };
    const api = {
        getSnapshot: () => ({ ok: true, value: { ...snap } }),
        readHistory: () => ({ ok: true, value: { items: [{ turnId: 't1', body: 'first' }] } }),
        readTable: ({ snapshotToken }) => ({ ok: true, value: { ...snap, tableData: { token: snapshotToken } } }),
    };
    const source = createLogicalChatSource(api, { includeTable: true });
    const first = await source.read();
    assert.deepEqual(source.getCachedTable(first), { token: 'tok' });
    snap.revision++;
    api.readTable = () => ({ ok: true, value: { ...snap, branchId: 'foreign', tableData: { leak: true } } });
    await source.read();
    assert.equal(source.getCachedTable(), null);
    const wait = Promise.withResolvers();
    const started = Promise.withResolvers();
    api.readTable = () => { started.resolve(); return wait.promise; };
    const pending = source.read();
    await started.promise;
    source.invalidate();
    wait.resolve({ ok: true, value: { ...snap, tableData: { late: true } } });
    assert.equal((await pending).reason, 'request-stale');
    assert.equal(source.getCachedTable(), null);
    source.destroy();
});
