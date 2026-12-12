import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import {
    stripThinkBlocksForReader,
    toCurrentReaderMessage,
    toLogicalMessageView,
} from '../src/survival/logical-message-view.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';
import {
    SLOT_GUARD_STYLE_ID,
    SLOT_HIDDEN_ATTR,
    createZeroLayerSlotGuard,
} from '../src/visual/survival/zero-layer-slot-guard.js';
import {
    EXPLORATION_PILL_ROOT_ID,
    EXPLORATION_PILL_STYLE_ID,
    createExplorationStatusPill,
} from '../src/visual/survival/exploration-status-pill.js';

function createFakeZeroLayerApi(initialTurns = []) {
    let turns = initialTurns.map((t) => ({ ...t }));
    let sessionId = 'sess-s09';
    let branchId = 'main';
    let revision = 1;
    let status = 'published';
    let currentBodyOverride = null;
    let failGetSnapshot = null;
    const listeners = new Set();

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
            currentBody: currentBodyOverride !== null ? currentBodyOverride : (head ? head.body : '废土营地开场白。'),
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
        zeroLayer: {
            async getSnapshot({ version }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                if (failGetSnapshot) return { ok: false, error: failGetSnapshot };
                return { ok: true, value: buildSnapshot() };
            },
            async readHistory({ version, snapshotToken, limit = 100 }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                const cur = buildSnapshot();
                if (snapshotToken && snapshotToken !== cur.snapshotToken) {
                    return { ok: false, error: { code: 'snapshot-stale', message: 'stale', retryable: true, recoveryAction: 'reload' } };
                }
                return {
                    ok: true,
                    value: {
                        items: turns.slice(-limit).map((t) => ({ ...t })),
                        hasMore: false,
                        nextCursor: null,
                    },
                };
            },
            subscribe(listener) {
                if (typeof listener !== 'function') throw new TypeError('listener required');
                listeners.add(listener);
                listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                return () => listeners.delete(listener);
            },
        },
        _setStatus(nextStatus) {
            status = nextStatus;
            revision += 1;
            emitChanged();
        },
        _setCurrentBody(nextBody) {
            currentBodyOverride = nextBody;
            revision += 1;
            emitChanged();
        },
        _setFail(err) {
            failGetSnapshot = err;
            revision += 1;
            emitChanged();
        },
        _pushTurn(turn) {
            const parentTurnId = turns.length ? turns[turns.length - 1].turnId : null;
            turns.push({
                turnId: turn.turnId,
                parentTurnId,
                ordinal: turns.length + 1,
                input: turn.input || '',
                body: turn.body || '',
            });
            currentBodyOverride = null;
            status = 'published';
            revision += 1;
            emitChanged();
        },
    };
}

test('logical-message-view strips <think>/<thinking> for reader while preserving raw body for tag scanning', () => {
    const raw = '<think>内部推理：此处检查资源和敌人状态</think>\n风沙卷过锈铁围墙。\n[igs-char:凛|警惕|东北方有动静。]';
    assert.equal(stripThinkBlocksForReader(raw), '风沙卷过锈铁围墙。\n[igs-char:凛|警惕|东北方有动静。]');
    assert.equal(stripThinkBlocksForReader('<think>只有思考没有正文</think>'), '<think>只有思考没有正文</think>');

    const view = toLogicalMessageView({
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: '观察四周',
        body: raw,
    });
    assert.equal(view.body, raw, 'raw body must remain untouched');
    assert.equal(view.text.includes('<think>'), false, 'reader text must strip think block');
    assert.ok(view.text.includes('风沙卷过锈铁围墙'));

    const current = toCurrentReaderMessage({
        ok: true,
        sessionId: 's',
        branchId: 'main',
        revision: 2,
        headTurnId: 't-1',
        status: 'published',
        currentBody: '<thinking>预览思考</thinking>\n最新正文抵达营地。',
        turns: [{ turnId: 't-1', parentTurnId: null, ordinal: 1, input: '观察', body: raw }],
    });
    assert.equal(current.ok, true);
    assert.equal(current.message.text, '最新正文抵达营地。');
    assert.ok(current.message.body.includes('<thinking>'));
});

test('zero-layer-slot-guard hides .acu-zero-layer-body only when snapshot is readable and auto-restores on read failure, fault, or destroy', async () => {
    const dom = new JSDOM(
        '<!doctype html><html><head></head><body><div id="chat"><div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">开场白</div><div class="acu-zero-layer-body">零层正文文本槽</div></div></div></div></body></html>',
        { url: 'http://127.0.0.1:8000/' },
    );
    const api = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '探索', body: '废墟尽头的风声。' },
    ]);
    const source = createLogicalChatSource(() => api);
    const guard = createZeroLayerSlotGuard({ global: dom.window, logicalSource: source });

    try {
        const slotEl = dom.window.document.querySelector('.acu-zero-layer-body');
        // 1. 尚未读到快照前，绝不隐藏
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);

        // 2. 快照读取成功后，通过条件 CSS 属性隐藏，且不触碰 .acu-zero-layer-body 节点本身
        await source.read();
        assert.equal(guard.getState().hidden, true);
        assert.equal(dom.window.document.documentElement.getAttribute(SLOT_HIDDEN_ATTR), '1');
        assert.ok(dom.window.document.getElementById(SLOT_GUARD_STYLE_ID));
        assert.equal(slotEl.textContent, '零层正文文本槽', 'must never mutate .acu-zero-layer-body DOM');

        // 3. 模拟运行时异常 -> 立即恢复显示
        guard.markFault('reader-render-crash');
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);

        // 恢复故障后重新隐藏
        guard.clearFault();
        assert.equal(guard.getState().hidden, true);

        // 4. 模拟零层进入 recovery-required -> 自动恢复文本槽显示
        api._setStatus('recovery-required');
        await source.read({ force: true });
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);

        // 恢复 published 后重新隐藏
        api._setStatus('published');
        await source.read({ force: true });
        assert.equal(guard.getState().hidden, true);

        // 5. 模拟快照读取失败（storage-read-failed）-> 自动恢复文本槽显示
        api._setFail({ code: 'storage-read-failed', message: 'disk error', retryable: true, recoveryAction: '' });
        await source.read({ force: true });
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
    } finally {
        guard.destroy();
        source.destroy();
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
        assert.equal(dom.window.document.getElementById(SLOT_GUARD_STYLE_ID), null);
        dom.window.close();
    }
});

test('exploration-status-pill transitions idle -> exploring -> ready-unread -> click opens reader and marks read', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const api = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '第一回合废土正文。' },
    ]);
    const source = createLogicalChatSource(() => api);
    const drafts = createDraftsStore({ indexedDB: null });
    const composer = createTurnComposer({
        logicalSource: source,
        draftsStore: drafts,
        submitZeroLayerInput: async () => ({ ok: true }),
    });
    let openedCount = 0;
    const pill = createExplorationStatusPill({
        global: dom.window,
        logicalSource: source,
        turnComposer: composer,
        draftsStore: drafts,
        onOpenReader: async () => {
            openedCount += 1;
            return { ok: true };
        },
    });

    try {
        pill.mount();
        await source.read();

        const el = dom.window.document.getElementById(EXPLORATION_PILL_ROOT_ID);
        assert.ok(el);
        assert.equal(pill.getState().phase, 'idle');
        assert.equal(pill.getState().label, '阅读正文 · #1');

        // 1. 零层进入 busy（酒馆生成探索正文期间）-> 显示「正在探索…」
        api._setStatus('busy');
        await source.read({ force: true });
        assert.equal(pill.getState().phase, 'exploring');
        assert.equal(pill.getState().label, '正在探索…');
        assert.equal(el.getAttribute('data-explore-phase'), 'exploring');

        // 生成期间玩家在建设页写入 1 条草稿，不阻塞且胶囊附带待同步计数
        await drafts.enqueueOp(
            { sessionId: 'sess-s09', branchId: 'main', headTurnId: 't-1' },
            { v: 1, op: 'build-start', lotId: 'lot-1', buildingId: 'tent' },
        );
        await pill.refresh();
        assert.equal(pill.getState().pendingCount, 1);

        // 2. 酒馆生成完毕，新回合 t-2 发布 -> 切换为「探索完成 · 点击调阅」
        api._pushTurn({ turnId: 't-2', input: '探索废弃加油站', body: '在生锈油罐后找到一箱罐头。' });
        await source.read({ force: true });
        assert.equal(pill.getState().phase, 'ready-unread');
        assert.equal(pill.getState().unread, true);
        assert.equal(pill.getState().label, '探索完成 · 点击调阅');
        assert.equal(el.getAttribute('data-explore-unread'), '1');

        // 3. 点击胶囊 -> 调阅阅读器并清掉未读标记
        const clicked = await pill.click();
        assert.equal(clicked.ok, true);
        assert.equal(openedCount, 1);
        assert.equal(pill.getState().phase, 'idle');
        assert.equal(pill.getState().unread, false);
        assert.equal(pill.getState().label, '阅读正文 · #2');
    } finally {
        pill.destroy();
        source.destroy();
        assert.equal(dom.window.document.getElementById(EXPLORATION_PILL_ROOT_ID), null);
        assert.equal(dom.window.document.getElementById(EXPLORATION_PILL_STYLE_ID), null);
        dom.window.close();
    }
});

test('生存版开启物品演出时可打开首回合，跳过账本事件与物品提及', async (t) => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '营地里还有滤芯。' },
    ]);
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-item-fx', chat: [] }) };
    const igs = bootstrapSurvivalIGS({ global: win, indexedDB: null, autoAttachMagicWand: false, autoEnterSurvivalUi: false });
    t.after(async () => { await igs.shutdown(); win.close(); });
    await igs.logicalSource.read();
    const { readerSettings } = igs.getUnifiedSettings();
    igs.saveUnifiedSettings({ readerSettings: { ...readerSettings, itemFx: { enabled: true, mention: true } } });
    assert.equal(igs.getUnifiedSettings().readerSettings.itemFx.enabled, true);

    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true);
    const { content } = igs.getState().igsUi.activeReader.snapshot;
    assert.match(content.displayText, /滤芯/);
    assert.deepEqual(content.fx.items, []);
    assert.equal(content.fx.itemMentions, undefined);
});

test('bundled igs-survival.bundle.js defaults to wasteland-rust skin, reads logical turns into reader, hides slot and restores on fault', async () => {
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const dom = new JSDOM(
        '<!doctype html><html><head></head><body><div id="chat"><div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">物理开场白</div><div class="acu-zero-layer-body">零层自有文本槽内容</div></div></div></div></body></html>',
        { url: 'http://127.0.0.1:8000/' },
    );
    const win = dom.window;
    const api = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '黄昏下的废弃高速路尘土飞扬。' },
        { turnId: 't-2', parentTurnId: 't-1', ordinal: 2, input: '搜索服务区', body: '<think>推理片段不应进对话框</think>\n[igs-char:苏菲|平静|这里还能找到干净的滤芯。]\n冷风吹过破损的玻璃窗。' },
    ]);
    win.AutoCardUpdaterAPI = api;
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-s09-bundle',
            name1: '拓荒者',
            name2: '废土',
            chat: [{ is_user: false, mes: '物理开场白' }],
            eventSource: { on() {}, off() {}, removeListener() {} },
            event_types: {},
        }),
    };

    const bundle = await import('../dist/igs-survival.bundle.js');
    const igs = bundle.bootstrapIGS({
        global: win,
        startupDelayMs: 0,
        indexedDB: null,
        autoAttachMagicWand: false,
    });
    try {
        await igs.logicalSource.read();

        // 1. 默认对话皮肤为 wasteland-rust
        const settings = igs.getUnifiedSettings({});
        assert.equal(settings.readerSettings.dialogSkin, 'wasteland-rust');

        // 2. 快照可读时，条件隐藏零层文本槽
        assert.equal(igs.slotGuard.getState().hidden, true);
        assert.equal(win.document.documentElement.getAttribute(SLOT_HIDDEN_ATTR), '1');

        // 3. 打开最新回合阅读器：渲染废土锈铁皮肤 + 剥离 <think> 后的第 2 回合正文
        const opened = await igs.openLatestAvailable('pc');
        assert.equal(opened.ok, true, JSON.stringify(opened));
        const overlay = win.document.getElementById('igs-overlay');
        assert.ok(overlay, 'reader overlay should mount');
        assert.equal(overlay.getAttribute('data-igs-dialog-skin'), 'wasteland-rust');
        const dialogText = overlay.textContent || '';
        assert.equal(dialogText.includes('推理片段不应进对话框'), false, 'think block must not appear in reader');
        assert.ok(dialogText.includes('滤芯') || dialogText.includes('破损的玻璃窗'), `expected turn 2 text in overlay, got: ${dialogText.slice(0, 200)}`);

        // 4. 回看历史第 1 回合（纯旁白），不得残留第 2 回合的说话人（苏菲）
        const turn1 = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
        assert.equal(turn1.ok, true);
        const turn1Text = win.document.getElementById('igs-overlay')?.textContent || '';
        assert.ok(turn1Text.includes('废弃高速路'));
        assert.equal(turn1Text.includes('苏菲'), false, 'switching turns must not leak previous turn speaker into pure narration');

        // 5. 模拟运行时故障 -> 零层自有文本槽立刻恢复显示
        igs.reportRuntimeFault('simulated-crash');
        assert.equal(igs.slotGuard.getState().hidden, false);
        assert.equal(win.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
    } finally {
        await igs.shutdown();
        assert.equal(win.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
        assert.equal(win.document.getElementById(SLOT_GUARD_STYLE_ID), null);
        assert.equal(win.document.getElementById(EXPLORATION_PILL_ROOT_ID), null);
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        dom.window.close();
    }
});
