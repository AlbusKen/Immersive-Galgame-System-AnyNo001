// OPT2 回归测试（T02/T13/T08/T16/T17/R25）：
// 1. T02-IGS：原生输入变换注册/注销、自动打包 <surv-turn>、防重复打包、未发布不清草稿、发布命中后原子清草稿且保留并发新草稿；
// 2. T13/P74：零层 pending 战斗奖励卡立即可见于卡组页并标注「待同步」，权威账本不被污染，发布后自动去重且消除待同步标记；
// 3. T08-IGS：camp-event-runner 预生成重试上限（3次）+ 指数退避 + 切回合/手动重置；bootstrap 遇 persist-unknown 单飞只读 recoverZeroLayer({ abandonUnpublished: false })；
// 4. T16：zero-layer-host-adapter 稳定返回最新逻辑楼层解决 no-message；onOpenReader 失败不误关营地；后台探险失败暴露重试与本地结算降级按钮；
// 5. T17 & R25：紧急撤回二次确认；撤回/受挫/安全返营纪要区分文案；正常返营物资清单准确写入。

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { createCampEventRunner } from '../src/survival/camp-event-runner.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnJournalTables } from '../src/survival/turn-journal-tables.js';
import { createZeroLayerHostAdapter } from '../src/survival/zero-layer-host-adapter.js';
import { createCombatLedger } from '../src/combat/ledger.js';
import { createCombatDeckPanelController } from '../src/visual/igs-ui/combat-deck-panel.js';
import { createExpeditionPanel } from '../src/visual/survival/expedition-panel.js';
import { formatTurnBlock, parseTurnBlock } from '../src/survival/turn-journal/block.js';
import { buildSurvivalCombatLedgerEntries, buildSurvivalFlipContext } from '../src/survival/survival-combat-rewards.js';
import { chooseCard, emptyPick, flipCard, flipOrder, hasCardChoices, lootOf, pickCardChoice } from '../src/combat/flip.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { applyExpeditionDepart, applyExpeditionReturnOp } from '../src/survival/expedition-planner.js';
import { formatLedExpeditionChronicle } from '../src/survival/camp-chronicles.js';

function createFakeAcuZeroLayerApi({
    sessionId = 'sess-opt2',
    branchId = 'main',
    initialTurns = [],
    openingBody = '灰烬营地开场白。',
    onRecover = null,
    onConcurrent = null,
} = {}) {
    const turns = initialTurns.map((t) => ({ ...t }));
    let revision = turns.length + 1;
    let status = 'published';
    const listeners = new Set();
    const transforms = new Set();
    const recoverCalls = [];
    let seq = turns.length;

    const buildSnapshot = () => {
        const head = turns.length ? turns[turns.length - 1] : null;
        return {
            protocolVersion: 1,
            sessionId,
            branchId,
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            headTurnId: head ? head.turnId : null,
            revision,
            status,
            currentBody: head ? head.body : openingBody,
            currentPublicState: { availability: 'unavailable', value: null },
            snapshotToken: `tok-${branchId}-${revision}`,
        };
    };

    const emitChanged = () => {
        const snapshot = buildSnapshot();
        for (const fn of [...listeners]) {
            fn({ kind: 'changed', revision: snapshot.revision, headTurnId: snapshot.headTurnId, snapshot });
        }
    };

    return {
        recoverCalls,
        transforms,
        registerZeroLayerInputTransform(fn) {
            transforms.add(fn);
            return () => { transforms.delete(fn); };
        },
        async runNativeInputTransform(raw) {
            let text = String(raw ?? '');
            for (const fn of [...transforms]) {
                const res = await fn({
                    carrier: { carrierId: 'c0', swipeId: 0 },
                    envelope: { version: 1 },
                    sessionId,
                    activeBranchId: branchId,
                    raw: text,
                });
                if (typeof res === 'string') text = res;
            }
            return text;
        },
        zeroLayer: {
            async getSnapshot({ version }) {
                assert.equal(version, 1);
                return { ok: true, value: buildSnapshot() };
            },
            async readHistory({ version }) {
                assert.equal(version, 1);
                return {
                    ok: true,
                    value: {
                        items: turns.map((t) => ({ ...t })),
                        hasMore: false,
                        nextCursor: null,
                    },
                };
            },
            subscribe(arg1, arg2) {
                const listener = typeof arg1 === 'function' ? arg1 : arg2;
                if (typeof listener !== 'function') return () => {};
                listeners.add(listener);
                listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                return () => listeners.delete(listener);
            },
        },
        async recoverZeroLayer(opts = {}) {
            recoverCalls.push({ ...opts });
            if (typeof onRecover === 'function') return onRecover(opts, { setStatus: (s) => { status = s; revision += 1; } });
            return { ok: true, action: 'reconciled' };
        },
        async submitZeroLayerConcurrent(prompt, opts = {}) {
            if (typeof onConcurrent === 'function') return onConcurrent(prompt, opts);
            return { ok: false, reason: 'not-mocked' };
        },
        async commitZeroLayerPreparedTurn() {
            return { ok: true, turnId: `t-${++seq}`, ordinal: seq };
        },
        publishTurn(inputText, bodyText = '新一回合正文。') {
            const parentTurnId = turns.length ? turns[turns.length - 1].turnId : null;
            const turnId = `t-${++seq}`;
            turns.push({
                turnId,
                parentTurnId,
                ordinal: turns.length + 1,
                input: String(inputText ?? ''),
                body: bodyText,
                createdAt: Date.now() + seq,
            });
            revision += 1;
            emitChanged();
            return turnId;
        },
        setStatus(next) {
            status = next;
            revision += 1;
            emitChanged();
        },
    };
}

function makeStartTurn(turnId = 't-1', name = '林野') {
    return {
        turnId,
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-start-opt2',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed: 'opt2-seed',
                    protagonist: { name, occupation: '退役工兵' },
                },
                {
                    v: 1,
                    op: 'camp-establish',
                    campName: '灰烬营地',
                    terrainNote: '旧砖窖',
                },
            ],
        }).block}`,
        body: '开局正文，灰烬营地已建立。',
        createdAt: 1000,
    };
}

test('T02-IGS: bootstrap registers ACU zero-layer input transform, packs pending drafts, skips double-pack, preserves on cancel, and clears atomically on publish', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'https://example.test/' });
    const win = dom.window;
    const api = createFakeAcuZeroLayerApi({ initialTurns: [makeStartTurn()] });
    win.AutoCardUpdaterAPI = api;
    win.toastr = { warning() {}, info() {}, error() {} };

    const draftsStore = createDraftsStore({ indexedDB: null });
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: win,
        indexedDB: null,
        draftsStore,
        logicalSource,
        survivalConfig: buildSampleSurvivalConfig(),
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 60000,
    });

    try {
        assert.equal(api.transforms.size, 1, 'bootstrap must register zero-layer input transform');

        // 1. 无待同步草稿时原样返回
        const untouched = await api.runNativeInputTransform('巡查营地四周');
        assert.equal(untouched, '巡查营地四周');

        // 2. 入队待同步草稿后，原生输入自动打包 <surv-turn>
        const scope = { sessionId: 'sess-opt2', branchId: 'main', headTurnId: 't-1' };
        const enq1 = await draftsStore.enqueueOp(scope, { v: 1, op: 'edict', edictId: 'rest_ration' });
        assert.equal(enq1.ok, true);
        const packed = await api.runNativeInputTransform('宣布配给法令');
        assert.match(packed, /宣布配给法令/);
        assert.match(packed, /<surv-turn\b[^>]*>/);
        const parsed = parseTurnBlock(packed);
        assert.equal(parsed.ok, true);
        assert.equal(parsed.hasBlock, true);
        assert.ok(parsed.ops.some((o) => o.op === 'edict' && o.edictId === 'rest_ration'));

        // 3. 已含 <surv-turn 时原样返回，不重复打包
        const repacked = await api.runNativeInputTransform(packed);
        assert.equal(repacked, packed);

        // 4. 若玩家取消未发布，草稿绝不误清
        const stillPending = await draftsStore.load(scope);
        assert.equal(stillPending.draft.items.length, 1, 'draft must stay intact before turn publish');

        // 5. 并发期间新增另一条操作，发布仅清除已打包草稿、并发操作迁往新 headTurnId
        await draftsStore.enqueueOp(scope, { v: 1, op: 'clock', advance: 1 });
        const newHead = api.publishTurn(packed, '营地执行配给。');
        await new Promise((r) => setTimeout(r, 30));

        const oldDraft = await draftsStore.load(scope);
        assert.equal(oldDraft.draft.items.length, 0, 'published draft scope must be atomically cleared');
        const nextDraft = await draftsStore.load({ sessionId: 'sess-opt2', branchId: 'main', headTurnId: newHead });
        assert.equal(nextDraft.draft.items.length, 1, 'concurrent new op must carry over to new head');
        assert.equal(nextDraft.draft.items[0].op.op, 'clock');

        // 6. 再打包并发操作并发布 -> 待同步计数彻底归零
        const packed2 = await api.runNativeInputTransform('推进时间');
        api.publishTurn(packed2, '夜幕降临。');
        await new Promise((r) => setTimeout(r, 30));
        const finalSummary = await igs.turnComposer.getPendingSummary();
        assert.equal(finalSummary.count, 0, 'pending draft count must reach zero after publish');
    } finally {
        await igs.shutdown();
        assert.equal(api.transforms.size, 0, 'destroy must unregister zero-layer input transform');
    }
});

test('T13/P74: zero-layer pending combat loot card appears immediately in deck panel with 待同步 tag, keeps authoritative ledger clean, and deduplicates on publish', async () => {
    const startTurn = makeStartTurn('t-1', '林野');
    const api = createFakeAcuZeroLayerApi({ initialTurns: [startTurn] });
    const source = createLogicalChatSource(() => api);
    const drafts = createDraftsStore({ indexedDB: null });
    await source.read();
    const tables = createTurnJournalTables(source, drafts, { userName: () => '林野' });
    await tables.refreshDrafts();

    const getFloors = () => {
        const snap = source.getCached();
        return [
            { mes: '', swipe_id: 0, turnId: 'root', isLogical: true },
            ...(snap?.turns || []).map((t) => ({ mes: t.body, swipe_id: 0, turnId: t.turnId, ordinal: t.ordinal, isLogical: true })),
        ];
    };
    const ledger = createCombatLedger({
        tables: tables.subset(['profile', 'ledger', 'attribute']),
        chat: getFloors,
        userName: () => '林野',
        zeroLayer: true,
        inventory: null,
    });

    const baseState = await ledger.effectiveState({ raw: true });
    assert.equal(baseState.ok, true);
    const heroBase = [...baseState.characters.values()][0];
    const baseDeckSize = heroBase.deck.length;

    // 找一张带卡牌战利品的战斗奖励
    let chosenCtx = null;
    let chosenSlotIndex = -1;
    let chosenCardName = '';
    for (let i = 0; i < 40; i += 1) {
        const ctx = buildSurvivalFlipContext({
            combatId: `opt2_cbt_${i}`,
            tier: 'elite',
            heroView: heroBase,
            encounterTitle: '掠夺者前哨',
            seedKey: `opt2-card-${i}`,
        });
        const idx = (ctx?.offer?.slots || []).findIndex((s) => s && s.kind === 'card' && (s.card?.name || s.choices?.[0]?.name));
        if (idx >= 0) {
            chosenCtx = ctx;
            chosenSlotIndex = idx;
            const slot = ctx.offer.slots[idx];
            chosenCardName = slot.card?.name || slot.choices?.[0]?.name || '';
            break;
        }
    }
    assert.ok(chosenCtx && chosenCardName, 'should generate a card reward offer');
    const displayPos = flipOrder(chosenCtx.offer, 'main').indexOf(chosenSlotIndex);
    const flipped = flipCard(chosenCtx.offer, emptyPick(), displayPos);
    let pick = (flipped.ok ? flipped : chooseCard(chosenCtx.offer, emptyPick(), displayPos)).pick;
    if (hasCardChoices(chosenCtx.offer.slots[chosenSlotIndex])) {
        pick = pickCardChoice(chosenCtx.offer, pick, 0).pick;
    }
    const resolvedLoot = lootOf(chosenCtx.offer, pick);
    const entries = buildSurvivalCombatLedgerEntries({
        flipContext: chosenCtx,
        loot: resolvedLoot,
        turnId: 't-1',
        now: 1700000100000,
    });

    // 写入草稿（尚未发布，pending: true）
    const appRes = await tables.append('ledger', entries);
    assert.equal(appRes.ok, true);

    // 1. 权威账本默认不含 pending 奖励
    const authState = await ledger.effectiveState({ raw: true });
    const authHero = authState.characters.get(heroBase.id);
    assert.equal(authHero.deck.length, baseDeckSize, 'authoritative ledger must stay unpolluted by pending drafts');

    // 2. 合并视图立即可见且带 pendingSync 标注
    const mergedState = await ledger.effectiveState({ includePendingRewards: true });
    const mergedHero = mergedState.characters.get(heroBase.id);
    assert.equal(mergedHero.deck.length, baseDeckSize + 1, 'pending reward card must enter zero-layer deck view immediately');
    assert.ok(mergedHero.pendingSync && mergedHero.pendingSync.count > 0, 'pendingSync metadata must be attached');

    // 3. 卡组面板直接显示该卡并标注「待同步」
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/' });
    const panel = createCombatDeckPanelController(dom.window.document, {
        getLedger: () => ledger,
        getSession: () => null,
    });
    const openRes = panel.open(dom.window.document.body);
    assert.equal(openRes.ok, true);
    await panel.reload();
    const deckTabBtn = dom.window.document.querySelector('[data-deck-act="page"][data-deck-id="deck"]');
    assert.ok(deckTabBtn, 'deck tab button must exist');
    deckTabBtn.click();
    const htmlBeforePublish = dom.window.document.body.innerHTML;
    assert.ok(htmlBeforePublish.includes(chosenCardName), 'deck panel must show pending loot card immediately');
    assert.ok(htmlBeforePublish.includes('待同步'), 'pending loot card must display 待同步 tag');
    assert.ok(dom.window.document.querySelector('[data-pending-sync="1"]'), 'pending tag must carry data-pending-sync=1');

    // 4. 发布回合落盘后：卡组张数保持 +1（绝不重复），且待同步标签自动消除
    const publishBlock = formatTurnBlock({
        batchId: 'b-opt2-loot',
        ops: [{ v: 1, op: 'combat-panel', kind: 'table-append', table: 'ledger', entries }],
    }).block;
    api.publishTurn(`结算战利品\n${publishBlock}`, '战利品入库。');
    await drafts.clear({ sessionId: 'sess-opt2', branchId: 'main', headTurnId: 't-1' });
    await source.read({ force: true });
    await tables.refreshDrafts();

    const afterState = await ledger.effectiveState({ includePendingRewards: true });
    const afterHero = afterState.characters.get(heroBase.id);
    assert.equal(afterHero.deck.length, baseDeckSize + 1, 'published card must deduplicate with no duplicate copy');
    assert.equal(afterHero.pendingSync, undefined, 'pendingSync must clear after publish');

    await panel.reload();
    dom.window.document.querySelector('[data-deck-act="page"][data-deck-id="deck"]')?.click();
    assert.equal(dom.window.document.querySelector('[data-pending-sync="1"]'), null, '待同步 badge must disappear after publish');
    panel.close();
});

test('T08-IGS: camp-event-runner enforces exponential backoff and 3-retry cap; bootstrap triggers single-flight read-only recoverZeroLayer({ abandonUnpublished: false }) on persist-unknown', async () => {
    // Part A: camp-event-runner 退避与 3 次上限
    let fakeNow = 100000;
    const runner = createCampEventRunner({
        storage: null,
        pregenMaxRetries: 3,
        pregenRetryBaseMs: 15000,
        now: () => fakeNow,
    });
    runner.beginPregenerate({ linkedEventId: 'ev_1', title: '水井异响' });
    const f1 = runner.markPregenerateFailed('ev_1', { reason: 'timeout', error: '超时1', turnId: 't-1' });
    assert.equal(f1.retryCount, 1);
    assert.equal(f1.exhausted, false);
    assert.equal(runner.canPregenerate('ev_1', { turnId: 't-1' }).reason, 'pregen-cooldown');

    fakeNow += 15001;
    assert.equal(runner.canPregenerate('ev_1', { turnId: 't-1' }).ok, true);
    runner.beginPregenerate({ linkedEventId: 'ev_1', title: '水井异响' });
    const f2 = runner.markPregenerateFailed('ev_1', { reason: 'timeout', error: '超时2', turnId: 't-1' });
    assert.equal(f2.retryCount, 2);
    assert.equal(f2.backoffMs, 30000);
    assert.equal(runner.canPregenerate('ev_1', { turnId: 't-1' }).reason, 'pregen-cooldown');

    fakeNow += 30001;
    runner.beginPregenerate({ linkedEventId: 'ev_1', title: '水井异响' });
    const f3 = runner.markPregenerateFailed('ev_1', { reason: 'timeout', error: '超时3', turnId: 't-1' });
    assert.equal(f3.retryCount, 3);
    assert.equal(f3.exhausted, true);
    assert.equal(runner.getEventState('ev_1')?.phase, 'error');
    assert.equal(runner.canPregenerate('ev_1', { turnId: 't-1' }).reason, 'pregen-retry-exhausted');

    // 切回合自动重置
    assert.equal(runner.canPregenerate('ev_1', { turnId: 't-2' }).ok, true);

    // Part B: bootstrap 遇 persist-unknown 单飞调用 recoverZeroLayer({ abandonUnpublished: false })
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'https://example.test/' });
    const win = dom.window;
    let concurrentCalls = 0;
    const api = createFakeAcuZeroLayerApi({
        initialTurns: [makeStartTurn()],
        onConcurrent: async () => {
            concurrentCalls += 1;
            const err = new Error('零层保存结果未知（persist-unknown）');
            err.code = 'persist-unknown';
            throw err;
        },
        onRecover: async () => {
            await new Promise((r) => setTimeout(r, 25));
            return { ok: false, reason: 'still-unknown' };
        },
    });
    win.AutoCardUpdaterAPI = api;
    win.toastr = { warning() {}, info() {}, error() {} };
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: win,
        indexedDB: null,
        logicalSource,
        survivalConfig: buildSampleSurvivalConfig(),
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 60000,
    });

    try {
        // 并发触发两个不同 linkedEvent 的预生成同时命中 persist-unknown -> 仅单飞一次只读恢复
        const [r1, r2] = await Promise.all([
            igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_pu_1', title: '异响A' }, stageOnly: true }),
            igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_pu_2', title: '异响B' }, stageOnly: true }),
        ]);
        assert.equal(r1.ok, false);
        assert.equal(r1.paused, true);
        assert.equal(r2.ok, false);
        assert.equal(r2.paused, true);
        assert.equal(api.recoverCalls.length, 1, 'persist-unknown recovery must be single-flight');
        assert.equal(api.recoverCalls[0].abandonUnpublished, false, 'must NEVER pass abandonUnpublished: true on persist-unknown');

        // 暂停后再次调用不会再发后台请求（杜绝 28s 无限重试）
        const beforeCalls = concurrentCalls;
        const blocked = await igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_pu_1', title: '异响A' }, stageOnly: true });
        assert.equal(blocked.ok, false);
        assert.equal(blocked.reason, 'pregen-retry-exhausted');
        assert.equal(concurrentCalls, beforeCalls, 'paused pregeneration must not keep calling backend');
    } finally {
        await igs.shutdown();
    }
});

test('T16: zero-layer-host-adapter stabilizes getCurrentMessage (no no-message on request-stale or opening seed) and expedition-panel handles read-body failure & background expedition failure fallback', async () => {
    // Part A: zero-layer-host-adapter 稳定返回最新逻辑楼层与开场白
    let readCount = 0;
    const validSnap = {
        ok: true,
        state: 'ready',
        sessionId: 'sess-t16',
        branchId: 'main',
        revision: 2,
        headTurnId: 't-2',
        status: 'published',
        currentBody: '最新逻辑回合正文。',
        turns: [
            { turnId: 't-1', parentTurnId: null, input: 'a', body: '第一回合' },
            { turnId: 't-2', parentTurnId: 't-1', input: 'b', body: '最新逻辑回合正文。' },
        ],
    };
    const flakySource = {
        getCached: () => validSnap,
        async read() {
            readCount += 1;
            if (readCount === 1) return { ok: false, state: 'read-failed', reason: 'request-stale', turns: null };
            return validSnap;
        },
    };
    const adapter = createZeroLayerHostAdapter({}, { logicalSource: flakySource });
    const cur = await adapter.getCurrentMessage();
    assert.ok(cur, 'getCurrentMessage must not return null on transient request-stale');
    assert.equal(cur.turnId, 't-2');
    assert.equal(cur.ordinal, 2);

    // 0 回合开场白场景
    const openingSource = {
        getCached: () => null,
        async read() {
            return {
                ok: true,
                state: 'ready',
                sessionId: 'sess-open',
                branchId: 'main',
                revision: 1,
                headTurnId: null,
                status: 'published',
                currentBody: '',
                openingBody: '载体开场白正文。',
                turns: [],
            };
        },
    };
    const openAdapter = createZeroLayerHostAdapter({}, { logicalSource: openingSource });
    const seedMsg = await openAdapter.getCurrentMessage();
    assert.ok(seedMsg, '0-turn opening seed must return reader message instead of null');
    assert.equal(seedMsg.isOpeningSeed, true);
    assert.equal(seedMsg.body, '载体开场白正文。');

    // Part B: expedition-panel 后台失败降级按钮 + read-body 失败不关闭 + 紧急撤回二次确认
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/' });
    const win = dom.window;
    const drafts = createDraftsStore({ indexedDB: null });
    const scope = { sessionId: 'sess-exp', branchId: 'main', headTurnId: 't-1' };
    let retriedExpId = null;
    let settledExpId = null;
    let runtimeState = { status: 'failed', error: '零层会话超时', reason: 'publish-timeout' };
    const activeExp = {
        expId: 'exp_1',
        destId: 'ruins',
        destName: '旧废墟医院',
        mode: 'led',
        status: 'active',
        squad: ['lead', 'm2'],
        currentNodeIndex: 0,
        nodes: [{ type: 'loot' }, { type: 'event' }],
        pendingEncounter: null,
    };

    const panel = createExpeditionPanel({
        global: win,
        draftsStore: drafts,
        getExpeditionRuntime: (id) => (id === 'exp_1' ? runtimeState : null),
        onRetryBackgroundExpeditionTurn: async (id) => { retriedExpId = id; return { ok: true }; },
        onFallbackSettleExpedition: async (id) => { settledExpId = id; activeExp.status = 'returned'; return { ok: true }; },
        onOpenReader: async () => ({ ok: false, reason: 'no-message', message: '当前暂无可调阅正文' }),
        replayCampWithDrafts: async () => ({
            ok: true,
            scope,
            config: { destinations: [] },
            preview: { expeditions: { byId: { exp_1: activeExp } } },
        }),
    });

    await panel.open();
    const root = win.document.getElementById('igs-survival-expedition-panel');
    assert.equal(root.getAttribute('data-open'), '1');

    // 1. read-body 失败时不关闭面板且给出明确提示
    root.querySelector('[data-exp-action="read-body"]').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(root.getAttribute('data-open'), '1', 'read-body failure must keep panel open');
    assert.match(root.textContent, /当前暂无可调阅正文/);

    // 2. 失败态显示重试与本地结算按钮
    assert.ok(root.querySelector('[data-exp-error="exp_1"]'), 'failed runtime must display error alert');
    root.querySelector('[data-exp-action="retry-turn"]').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(retriedExpId, 'exp_1');

    // 3. T17：点击「紧急撤回」先出现二次确认（含士气 -3 与体精损耗），未确认不入队
    root.querySelector('[data-exp-action="retreat-request"]').click();
    const confirmBox = root.querySelector('[data-retreat-confirm-box="exp_1"]');
    assert.ok(confirmBox, 'clicking retreat must show second confirmation box');
    assert.match(confirmBox.textContent, /士气 -3/);
    assert.match(confirmBox.textContent, /体能与精力/);
    assert.equal((await drafts.load(scope)).draft.items.length, 0, 'retreat must not enqueue before confirmation');

    // 取消后确认框消失
    root.querySelector('[data-exp-action="retreat-cancel"]').click();
    assert.equal(root.querySelector('[data-retreat-confirm-box="exp_1"]'), null);

    // 再次点击并确认撤回 -> 入队 outcome: retreated
    root.querySelector('[data-exp-action="retreat-request"]').click();
    root.querySelector('[data-exp-action="retreat-confirm"]').click();
    await new Promise((r) => setTimeout(r, 15));
    const afterRetreat = await drafts.load(scope);
    assert.equal(afterRetreat.draft.items.length, 1);
    assert.equal(afterRetreat.draft.items[0].op.op, 'expedition-return');
    assert.equal(afterRetreat.draft.items[0].op.outcome, 'retreated');

    // 4. 点击「按本地探索结算返营」触发降级结算
    root.querySelector('[data-exp-action="fallback-settle"]').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(settledExpId, 'exp_1');
    panel.destroy();

    // Part C: bootstrap submitBackgroundExpeditionTurn 失败写入运行态 -> fallbackSettleExpedition 清除并入队返营
    const dom2 = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'https://example.test/' });
    const win2 = dom2.window;
    const api2 = createFakeAcuZeroLayerApi({
        initialTurns: [makeStartTurn()],
        onConcurrent: async () => ({ ok: false, reason: 'zero-layer-busy', message: '零层会话忙碌' }),
    });
    win2.AutoCardUpdaterAPI = api2;
    win2.toastr = { warning() {}, info() {}, error() {} };
    const source2 = createLogicalChatSource(() => api2);
    await source2.read();
    const drafts2 = createDraftsStore({ indexedDB: null });
    const igs2 = bootstrapIGS({
        global: win2,
        indexedDB: null,
        draftsStore: drafts2,
        logicalSource: source2,
        survivalConfig: buildSampleSurvivalConfig(),
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 60000,
    });
    try {
        const failRes = await igs2.submitBackgroundExpeditionTurn({
            expId: 'exp_bg_fail',
            playerText: '推进废墟探索',
        });
        assert.equal(failRes.ok, false);
        const rt = igs2.getExpeditionRuntime('exp_bg_fail');
        assert.equal(rt?.status, 'failed');
        assert.ok(String(rt?.error || '').length > 0);

        const fbRes = await igs2.fallbackSettleExpedition('exp_bg_fail');
        assert.equal(fbRes.ok, true);
        assert.equal(igs2.getExpeditionRuntime('exp_bg_fail'), null);
        const queued = await drafts2.load({ sessionId: 'sess-opt2', branchId: 'main', headTurnId: 't-1' });
        assert.ok(queued.draft.items.some((i) => i.op.op === 'expedition-return' && i.op.expId === 'exp_bg_fail' && i.op.outcome === 'returned'));
    } finally {
        await igs2.shutdown();
    }
});

test('T17 & R25: chronicles distinguish retreated / failed / returned outcomes and normal return populates complete loot manifest', () => {
    const validated = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(validated.ok, true);
    const config = validated.value;
    const dest = config.destinations[0];
    assert.ok(dest, 'default config must have at least one destination');
    const makeBaseState = (seed) => replayJournal([
        {
            turnId: 't-1',
            parentTurnId: null,
            ordinal: 1,
            input: `开局\n${formatTurnBlock({
                batchId: `b_${seed}`,
                ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed }],
            }).block}`,
            body: '荒原营地开局。',
        },
    ], config, { sessionId: seed });

    // 1. 撤回纪要绝不写「探查完毕安全返营」
    const stateRetreat = makeBaseState('opt2-retreat');
    const dep1 = applyExpeditionDepart(stateRetreat, config, {
        expId: 'exp_retreat_1',
        leader: 'lead',
        squad: ['lead'],
        destId: dest.id,
    });
    assert.equal(dep1.ok, true);
    const ret1 = applyExpeditionReturnOp(stateRetreat, config, {
        expId: 'exp_retreat_1',
        outcome: 'retreated',
        summary: '遭遇尸潮提前撤退',
    });
    assert.equal(ret1.ok, true);
    assert.equal(ret1.chronicle.outcome, 'retreated');
    assert.doesNotMatch(ret1.chronicle.impact, /安全返营/);
    assert.match(ret1.chronicle.impact, /紧急撤回/);
    assert.ok(ret1.chronicle.tags.includes('紧急撤回'));

    // 2. 失败折返纪要区分文案
    const failedChronicle = formatLedExpeditionChronicle({
        expedition: { expId: 'exp_fail_1', outcome: 'failed' },
        outcome: 'failed',
        squadNames: ['林野'],
        destName: dest.name,
        day: 3,
    });
    assert.equal(failedChronicle.outcome, 'failed');
    assert.doesNotMatch(failedChronicle.impact, /安全返营/);
    assert.match(failedChronicle.impact, /受挫折返/);
    assert.ok(failedChronicle.tags.includes('受挫折返'));

    // 3. 正常返营：写入完整物资清单（含途经搜刮 + 保底）且纪要为安全返营
    const stateReturn = makeBaseState('opt2-return');
    const dep2 = applyExpeditionDepart(stateReturn, config, {
        expId: 'exp_return_1',
        leader: 'lead',
        squad: ['lead'],
        destId: dest.id,
    });
    assert.equal(dep2.ok, true);
    const ret2 = applyExpeditionReturnOp(stateReturn, config, {
        expId: 'exp_return_1',
        outcome: 'returned',
    });
    assert.equal(ret2.ok, true);
    assert.equal(ret2.chronicle.outcome, 'returned');
    assert.match(ret2.chronicle.impact, /安全返营/);
    assert.ok(Object.keys(ret2.loot || {}).length > 0, 'normal return must report loot manifest');
    assert.deepEqual(ret2.loot, ret2.expedition.collectedLoot);
});
