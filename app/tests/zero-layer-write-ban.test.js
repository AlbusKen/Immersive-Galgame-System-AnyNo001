import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    ZERO_LAYER_WRITE_FORBIDDEN,
    createZeroLayerDiagnostics,
    isForbiddenSlashCommand,
    registerZeroLayerRuntime,
    unregisterZeroLayerRuntime,
} from '../src/survival/zero-layer-guard.js';
import { insertFloorNote, withFloorNote } from '../src/survival/floor-note-survival.js';
import { createCombatChatRecord } from '../src/survival/combat-outbox-adapter.js';
import { createPointsFloorRecord } from '../src/survival/points-floor-record-survival.js';
import { createZeroLayerHostAdapter } from '../src/survival/zero-layer-host-adapter.js';
import { createZeroLayerMessageHost } from '../src/survival/zero-layer-message-host.js';
import {
    ensureMessageImagePlaceholders,
    getChatFromContext,
    getSillyTavernContext,
    getTavernHelper,
    removeMessageImagePlaceholders,
} from '../src/survival/tavern-helper-adapter-survival.js';
import { createRewindController } from '../src/survival/rewind-survival.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';

function makeLogicalApi(turns = []) {
    return {
        zeroLayer: {
            async getSnapshot({ version }) {
                assert.equal(version, 1);
                const head = turns.length ? turns[turns.length - 1] : null;
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-wb',
                        branchId: 'branch-main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision: turns.length + 1,
                        headTurnId: head ? head.turnId : null,
                        currentBody: head ? head.body : 'Opening physical seed',
                        currentPublicState: { availability: 'unavailable', value: null },
                        status: 'published',
                        snapshotToken: 'tok-wb',
                    },
                };
            },
            async readHistory() {
                return {
                    ok: true,
                    value: {
                        items: structuredClone(turns),
                        snapshotToken: 'tok-wb',
                        sourceRevision: turns.length + 1,
                        nextCursor: null,
                        hasMore: false,
                    },
                };
            },
            subscribe() { return () => {}; },
        },
        callAI: async () => 'secondary-reply',
    };
}

function makeSpiedHostEnv() {
    const calls = {
        saveChat: 0,
        saveChatConditional: 0,
        updateMessageBlock: 0,
        sendMessageAsUser: 0,
        ctxGenerate: 0,
        ctxGenerateRaw: 0,
        ctxSlash: 0,
        helperSetChatMessages: 0,
        helperTypeAndSend: 0,
        helperGenerate: 0,
        helperGenerateRaw: 0,
        helperTriggerSlash: 0,
    };
    const physicalChat = [{ is_user: false, is_system: false, mes: 'PHYSICAL FLOOR 0 ONLY', swipe_id: 0, extra: {} }];
    const rawCtx = {
        chat: physicalChat,
        chatId: 'Seraphina-test',
        getCurrentChatId: () => 'Seraphina-test',
        name1: 'Hero',
        name2: 'Seraphina',
        characters: [],
        saveChat: async () => { calls.saveChat += 1; return true; },
        saveChatConditional: async () => { calls.saveChatConditional += 1; return true; },
        updateMessageBlock: () => { calls.updateMessageBlock += 1; },
        sendMessageAsUser: async () => { calls.sendMessageAsUser += 1; },
        generate: async () => { calls.ctxGenerate += 1; },
        generateRaw: async () => { calls.ctxGenerateRaw += 1; return 'raw'; },
        executeSlashCommands: async () => { calls.ctxSlash += 1; return { pipe: 'ok' }; },
        executeSlashCommandsWithOptions: async () => { calls.ctxSlash += 1; return { pipe: 'ok' }; },
    };
    const rawHelper = {
        setChatMessages: async () => { calls.helperSetChatMessages += 1; },
        typeAndSend: async () => { calls.helperTypeAndSend += 1; return true; },
        generate: async () => { calls.helperGenerate += 1; return 'gen'; },
        generateRaw: async () => { calls.helperGenerateRaw += 1; return 'raw'; },
        triggerSlash: async () => { calls.helperTriggerSlash += 1; },
        getChatMessages: () => [{ message_id: 0, message: 'PHYSICAL FLOOR 0 ONLY' }],
    };
    return { calls, physicalChat, rawCtx, rawHelper };
}

test('isForbiddenSlashCommand detects physical write/send/generate slash commands including piped forms', () => {
    for (const cmd of ['/send hello', '/generate', '/gen foo', '/genraw bar', '/trigger', '/branch-create 0', '/del 1', '/hide 0', '/echo ok | /send sneaky']) {
        assert.equal(isForbiddenSlashCommand(cmd), true, `expected forbidden: ${cmd}`);
    }
    for (const safe of ['/echo hi', '/pass ok', 'plain text']) {
        assert.equal(isForbiddenSlashCommand(safe), false, `expected allowed: ${safe}`);
    }
});

test('floor-note-survival: fail-closed with zero-layer-write-forbidden until pending queue is attached, never writes floor', async () => {
    const diagnostics = createZeroLayerDiagnostics();
    let writeFloorCalled = 0;

    const ins = insertFloorNote('body', 'used potion', { diagnostics });
    assert.equal(ins.ok, false);
    assert.equal(ins.reason, ZERO_LAYER_WRITE_FORBIDDEN);
    assert.equal(diagnostics.count(), 1);

    const blocked = await withFloorNote({
        readFloor: () => ({ isAi: true, isLatest: true, text: 'body' }),
        writeFloor: async () => { writeFloorCalled += 1; return { ok: true }; },
        messageId: 1,
        note: '喝了药水',
        action: async () => ({ ok: true }),
        diagnostics,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, ZERO_LAYER_WRITE_FORBIDDEN);
    assert.equal(writeFloorCalled, 0);
    assert.equal(diagnostics.count(), 2);

    // 接入待提交队列后：走队列，action 失败则回滚队列，全程不调 writeFloor
    const queued = [];
    const rolledBack = [];
    const queue = {
        async enqueue(item) {
            const id = `op-${queued.length + 1}`;
            queued.push({ id, ...item });
            return { ok: true, id };
        },
        async rollback(id) {
            rolledBack.push(id);
            return { ok: true };
        },
    };
    const okRes = await withFloorNote({
        writeFloor: async () => { writeFloorCalled += 1; return { ok: true }; },
        messageId: 2,
        note: '使用绷带',
        action: async () => ({ ok: true }),
        pendingQueue: queue,
        diagnostics,
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.pendingOpId, 'op-1');
    assert.equal(writeFloorCalled, 0);

    const failRes = await withFloorNote({
        writeFloor: async () => { writeFloorCalled += 1; return { ok: true }; },
        messageId: 2,
        note: '使用失败',
        action: async () => ({ ok: false, reason: 'no-stock' }),
        pendingQueue: queue,
        diagnostics,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.reason, 'no-stock');
    assert.equal(failRes.queueRollback, 'done');
    assert.deepEqual(rolledBack, ['op-2']);
    assert.equal(writeFloorCalled, 0);
});

test('combat-outbox-adapter and points-floor-record-survival never touch physical extra or saveChat', async () => {
    const diagnostics = createZeroLayerDiagnostics();
    const env = makeSpiedHostEnv();
    const fakeGlobal = { SillyTavern: { getContext: () => env.rawCtx } };

    const record = createCombatChatRecord(fakeGlobal, { diagnostics });
    assert.deepEqual(record.read({ messageId: 0, swipeId: 0 }, 'c1'), { ok: true, value: null });
    const writeBlocked = await record.write({ messageId: 0, swipeId: 0 }, 'c1', { hp: 10 });
    assert.equal(writeBlocked.ok, false);
    assert.equal(writeBlocked.reason, ZERO_LAYER_WRITE_FORBIDDEN);
    assert.equal(env.calls.saveChat, 0);
    assert.deepEqual(env.physicalChat[0].extra, {});
    assert.equal(diagnostics.count(), 1);

    // 注入发件箱后正常转发
    const box = new Map();
    record.setOutbox({
        read: (_a, k) => ({ ok: true, value: box.get(k) || null }),
        write: async (_a, k, patch) => { box.set(k, patch); return { ok: true, value: patch }; },
    });
    const wrote = await record.write({ turnId: 't1' }, 'c1', { hp: 8 });
    assert.equal(wrote.ok, true);
    assert.deepEqual(record.read({ turnId: 't1' }, 'c1'), { ok: true, value: { hp: 8 } });
    assert.equal(env.calls.saveChat, 0);

    // points-floor-record-survival: 无逻辑回合时 fail-closed，有逻辑回合时只读返回 turnId 锚点
    const emptySource = createLogicalChatSource(makeLogicalApi([]));
    const ptsEmpty = createPointsFloorRecord(fakeGlobal, { logicalSource: emptySource, diagnostics });
    const ensureBlocked = await ptsEmpty.ensure();
    assert.equal(ensureBlocked.ok, false);
    assert.equal(ensureBlocked.reason, ZERO_LAYER_WRITE_FORBIDDEN);
    assert.equal(env.calls.saveChat, 0);

    const populatedSource = createLogicalChatSource(makeLogicalApi([
        { turnId: 'turn-1', parentTurnId: null, input: 'in1', body: 'body1' },
    ]));
    await populatedSource.read();
    const ptsReady = createPointsFloorRecord(fakeGlobal, { logicalSource: populatedSource, diagnostics });
    const ensureOk = await ptsReady.ensure();
    assert.equal(ensureOk.ok, true);
    assert.equal(ensureOk.anchor.floorId, 'turn-1');
    assert.equal(env.calls.saveChat, 0);
});

test('zero-layer-host-adapter blocks all physical write/send/generate paths, preserves diagnostics, routes generateRaw to secondaryLlm, and reads logical source', async () => {
    const diagnostics = createZeroLayerDiagnostics();
    const turns = [
        { turnId: 't1', parentTurnId: null, input: 'go camp', body: 'Arrived at camp.' },
        { turnId: 't2', parentTurnId: 't1', input: 'scout', body: 'Found supplies.' },
    ];
    const logicalSource = createLogicalChatSource(makeLogicalApi(turns));
    const secondaryCalls = [];
    const secondaryLlm = {
        async request(prompt, opts) {
            secondaryCalls.push({ prompt, opts });
            return 'from-shujuku-callai';
        },
    };
    const adapter = createZeroLayerHostAdapter({}, { logicalSource, secondaryLlm, diagnostics });

    // 全部读口走逻辑源
    assert.equal(await adapter.getLastMessageId(), 2);
    const cur = await adapter.getCurrentMessage();
    assert.equal(cur.turnId, 't2');
    assert.equal(cur.body, 'Found supplies.');
    const prev = await adapter.getAdjacentMessage(2, -1);
    assert.equal(prev.turnId, 't1');
    assert.equal((await adapter.listTurns()).length, 2);

    // 全部物理写/发送/生成禁令路径
    const writeChecks = [
        ['typeAndSend', () => adapter.typeAndSend('hi')],
        ['sendMessageAsUser', () => adapter.sendMessageAsUser('hi')],
        ['triggerSlash /send', () => adapter.triggerSlash('/send hi')],
        ['triggerSlash /generate', () => adapter.triggerSlash('/generate')],
        ['resumeReply', () => adapter.resumeReply()],
        ['generate', () => adapter.generate({ prompt: 'x' })],
        ['updateMessageBlock', () => adapter.updateMessageBlock(0)],
        ['editFloor', () => adapter.editFloor(0)],
        ['setChatMessages', () => adapter.setChatMessages([])],
        ['saveChat', () => adapter.saveChat()],
        ['ensureMessageImagePlaceholders', () => adapter.ensureMessageImagePlaceholders(0)],
        ['removeMessageImagePlaceholders', () => adapter.removeMessageImagePlaceholders(0)],
    ];
    for (const [label, fn] of writeChecks) {
        const res = await fn();
        assert.equal(res.ok, false, `${label} must fail`);
        assert.equal(res.reason, ZERO_LAYER_WRITE_FORBIDDEN, `${label} must return zero-layer-write-forbidden`);
        assert.ok(res.diagnostic && res.diagnostic.code === ZERO_LAYER_WRITE_FORBIDDEN, `${label} must carry diagnostic`);
    }
    assert.equal(diagnostics.count(), writeChecks.length, 'every forbidden attempt must be recorded without swallowing');

    // generateRaw 副请求路由到 secondaryLlm（s04）
    const rawReply = await adapter.generateRaw({ systemPrompt: 'sys', prompt: 'usr' }, { leaseKey: 'stats' });
    assert.equal(rawReply, 'from-shujuku-callai');
    assert.equal(secondaryCalls.length, 1);
    assert.deepEqual(secondaryCalls[0].prompt, { system: 'sys', user: 'usr' });
});

test('survival context/helper proxies expose stable logical chat and block all underlying host writes', async () => {
    const diagnostics = createZeroLayerDiagnostics();
    const env = makeSpiedHostEnv();
    const turns = [
        { turnId: 't1', parentTurnId: null, input: 'u1', body: 'b1' },
        { turnId: 't2', parentTurnId: 't1', input: 'u2', body: 'b2' },
    ];
    const logicalSource = createLogicalChatSource(makeLogicalApi(turns));
    await logicalSource.read();

    const secondaryCalls = [];
    const secondaryLlm = {
        async request(prompt) {
            secondaryCalls.push(prompt);
            return 'via-callai';
        },
    };
    const fakeGlobal = {
        SillyTavern: { getContext: () => env.rawCtx },
        TavernHelper: env.rawHelper,
    };
    const runtime = { logicalSource, secondaryLlm, diagnostics };
    registerZeroLayerRuntime(fakeGlobal, runtime);

    try {
        const ctx = getSillyTavernContext(fakeGlobal);
        const helper = getTavernHelper(fakeGlobal);

        // ctx.chat 投影为逻辑交错列表（2 回合 = 4 项），同 revision 引用稳定，绝不透出物理楼
        const chat1 = ctx.chat;
        const chat2 = ctx.chat;
        assert.equal(chat1, chat2, 'logical chat reference must stay stable within same revision');
        assert.equal(chat1.length, 4);
        assert.equal(chat1[0].mes, 'u1');
        assert.equal(chat1[3].mes, 'b2');
        assert.equal(getChatFromContext(fakeGlobal), chat1);

        // 所有上下文物理写方法被拦截
        assert.equal((await ctx.saveChat()).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await ctx.saveChatConditional()).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal(ctx.updateMessageBlock(0, {}).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await ctx.sendMessageAsUser('hi')).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await ctx.executeSlashCommands('/send hi')).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        await assert.rejects(() => ctx.generate('normal'), (err) => err?.reason === ZERO_LAYER_WRITE_FORBIDDEN);

        // 所有 TavernHelper 物理写方法被拦截，generateRaw 改走 secondaryLlm
        assert.equal((await helper.setChatMessages([{ message_id: 0, message: 'x' }])).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await helper.typeAndSend('x')).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await helper.triggerSlash('/generate')).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        await assert.rejects(() => helper.generate({}), (err) => err?.reason === ZERO_LAYER_WRITE_FORBIDDEN);

        const rawRes = await helper.generateRaw({ ordered_prompts: [{ role: 'user', content: 'ping' }] });
        assert.equal(rawRes, 'via-callai');
        assert.equal(secondaryCalls.length, 1);

        // helper.getChatMessages 返回逻辑回合而非物理楼
        const logicalMsgs = helper.getChatMessages('0-0');
        assert.equal(logicalMsgs.length, 2);
        assert.equal(logicalMsgs[1].turnId, 't2');
        assert.equal(logicalMsgs[1].message, 'b2');

        // 零层消息宿主 readFloor / writeFloor + rewind
        const msgHost = createZeroLayerMessageHost(fakeGlobal, { logicalSource, diagnostics });
        assert.equal(msgHost.readFloor(2).text, 'b2');
        assert.deepEqual(msgHost.readPreviousAiTexts(2, 2), ['b1']);
        assert.equal((await msgHost.writeFloor(2, 'hacked')).reason, ZERO_LAYER_WRITE_FORBIDDEN);

        const rewind = createRewindController({ global: fakeGlobal, diagnostics });
        assert.equal((await rewind.rewind({ id: 0 })).reason, ZERO_LAYER_WRITE_FORBIDDEN);

        assert.equal(ensureMessageImagePlaceholders({ id: 0 }).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal(removeMessageImagePlaceholders({ id: 0 }).reason, ZERO_LAYER_WRITE_FORBIDDEN);

        // 确认底层真实物理 API 全程调用次数严格为 0，物理楼数恒为 1
        assert.deepEqual(env.calls, {
            saveChat: 0,
            saveChatConditional: 0,
            updateMessageBlock: 0,
            sendMessageAsUser: 0,
            ctxGenerate: 0,
            ctxGenerateRaw: 0,
            ctxSlash: 0,
            helperSetChatMessages: 0,
            helperTypeAndSend: 0,
            helperGenerate: 0,
            helperGenerateRaw: 0,
            helperTriggerSlash: 0,
        });
        assert.equal(env.physicalChat.length, 1);
        assert.ok(diagnostics.count() >= 12);
    } finally {
        unregisterZeroLayerRuntime(fakeGlobal, runtime);
    }
});

test('bundled igs-survival.bundle.js enforces zero-layer write bans end-to-end without touching physical floor', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="extensionsMenu"></div><div id="extensions_settings2"></div></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const env = makeSpiedHostEnv();
    const turns = [
        { turnId: 't1', parentTurnId: null, input: 'day1', body: 'Day 1 narrative.' },
        { turnId: 't2', parentTurnId: 't1', input: 'day2', body: 'Day 2 narrative.' },
    ];
    dom.window.SillyTavern = { getContext: () => env.rawCtx };
    dom.window.TavernHelper = env.rawHelper;
    dom.window.AutoCardUpdaterAPI = makeLogicalApi(turns);

    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    let api = null;
    try {
        const mod = await import(`../dist/igs-survival.bundle.js?s06=${Date.now()}`);
        api = mod.bootstrapIGS({
            global: dom.window,
            startupDelayMs: 0,
            autoAttachMagicWand: false,
        });
        await api.logicalSource.read();

        assert.equal((await api.typeAndSend('blocked physical send')).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await api.hostAdapter.resumeReply()).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        assert.equal((await api.messageHost.writeFloor(1, 'blocked edit')).reason, ZERO_LAYER_WRITE_FORBIDDEN);
        // s15 默认接入 surv-combat-outbox 后，写本地发件箱成功且仍不碰物理楼；显式拔掉发件箱后仍 fail-closed
        const outboxWrite = await api.combatChatRecord.write({ turnId: 't2' }, 'c1', { x: 1 });
        assert.equal(outboxWrite.ok, true);
        api.setCombatOutbox(null);
        assert.equal((await api.combatChatRecord.write({ messageId: 0, swipeId: 0 }, 'c1', { x: 1 })).reason, ZERO_LAYER_WRITE_FORBIDDEN);

        const cur = await api.hostAdapter.getCurrentMessage();
        assert.equal(cur.turnId, 't2');
        assert.equal(cur.body, 'Day 2 narrative.');
        assert.equal(api.zeroLayerDiagnostics.count() >= 4, true);
        assert.equal(env.calls.saveChat, 0);
        assert.equal(env.calls.helperSetChatMessages, 0);
        assert.equal(env.calls.helperTypeAndSend, 0);
        assert.equal(env.calls.updateMessageBlock, 0);
        assert.equal(env.physicalChat.length, 1);
    } finally {
        if (api) await api.shutdown();
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        dom.window.close();
    }
});
