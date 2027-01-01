import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { APOCALYPSE_ERA_PROMPT_RULE } from '../src/scene/fx-era.js';

import {
    bootstrapIGS,
    buildImmersiveEventOpeningTurnPayload,
    buildImmersiveEventSegmentTurnPayload,
    buildSurvivalZeroLayerContextSegment,
    buildZeroLayerSubmitOptions,
} from '../src/core/bootstrap-survival.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { normalizeTurnPrompts } from '../src/survival/turn-composer.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { isLedExpeditionStoryEntry, replayJournal } from '../src/survival/turn-journal/replay.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildLedExpeditionCommandPrompt, formatExpeditionScopedBrief } from '../src/survival/expedition-planner.js';
import { buildUnsummarizedLedgerBlock, MEMORY_RECALL_COUNT } from '../src/survival/camp-chronicles.js';
import { directorReply, spawnFixture } from './survival-director-fixture.js';
import { buildEventSpawnOp, sanitizeDirectorEvent } from '../src/survival/camp-event-director.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeStartTurn(turnId = 't-1') {
    return {
        turnId,
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-p4-start',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed: 'p4-seed',
                    protagonist: { name: '林野', occupation: '退役工兵' },
                },
                {
                    v: 1,
                    op: 'camp-establish',
                    campName: '灰烬营地',
                    terrainNote: '旧砖窖',
                },
                {
                    v: 1,
                    op: 'chronicle-add',
                    chronicleId: 'chr_p4_water',
                    kind: 'event',
                    title: '第1天·净水井滤网检修',
                    overview: '老陶在北侧净水井换下锈穿的滤网并记下水源读数。',
                    details: '发现北闸口外的旧管网渗水，需要尽快准备废铁修补。',
                    impact: '净水+2',
                    summary: '老陶检修净水井并发现北闸口旧管网渗水。',
                    participants: ['老陶'],
                    location: '灰烬营地',
                    outcome: 'resolved',
                    tags: ['净水井', '滤网'],
                },
                {
                    v: 1, op: 'chronicle-add', chronicleId: 'chr_p4_shed',
                    title: '库房交接', summary: '交还钥匙。',
                },
            ],
        }).block}`,
        body: '开局正文，灰烬营地已建立。',
        createdAt: 1000,
    };
}

function createFakeZeroLayerEnv({ initialTurns = [makeStartTurn()] } = {}) {
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'https://example.test/' });
    const win = dom.window;
    const turns = initialTurns.map((t) => ({ ...t }));
    const listeners = new Set();
    let revision = 1;
    let seq = turns.length;

    const serialCalls = [];
    const concurrentCalls = [];
    const setExtensionPromptCalls = [];
    const extensionPrompts = {};

    const buildSnapshot = () => ({
        version: 1,
        chatId: 'chat-p4',
        sessionId: 'sess-p4',
        branchId: 'main',
        status: 'published',
        headTurnId: turns.length ? turns[turns.length - 1].turnId : null,
        revision,
    });
    const emitChanged = () => {
        const snapshot = buildSnapshot();
        for (const fn of [...listeners]) {
            fn({ kind: 'changed', revision, headTurnId: snapshot.headTurnId, snapshot });
        }
    };

    const api = {
        exportTableAsJson: () => ({
            sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '编号', '姓名']] },
        }),
        async insertRow() { return 1; },
        async setZeroLayerEnabled(enabled) { return { enabled }; },
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: buildSnapshot() }; },
            async readHistory() {
                return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
            },
            subscribe(arg1, arg2) {
                const listener = typeof arg1 === 'function' ? arg1 : arg2;
                if (typeof listener !== 'function') return () => {};
                listeners.add(listener);
                listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                return () => listeners.delete(listener);
            },
        },
        async submitZeroLayerInput(input, opts) {
            serialCalls.push({ input, opts });
            if (opts?.previewOnly === true) {
                return { ok: true, body: '[igs-scene:灰烬营地|白天|阴]\n预览正文。', sessionId: 'sess-p4', branchId: 'main' };
            }
            const turnId = `t-ser-${++seq}`;
            turns.push({
                turnId,
                parentTurnId: turns.length ? turns[turns.length - 1].turnId : null,
                ordinal: turns.length + 1,
                input: String(input || ''),
                body: '[igs-scene:灰烬营地|白天|阴]\n串行正文。',
                createdAt: Date.now() + seq,
            });
            revision += 1;
            emitChanged();
            return { ok: true, turnId, headTurnId: turnId, committed: true };
        },
        async submitZeroLayerConcurrent(input, opts) {
            concurrentCalls.push({ input, opts });
            if (opts?.previewOnly === true) {
                return {
                    ok: true,
                    body: '[igs-scene:北侧闸口|黄昏|阴]\n铁桶敲响。\n[surv:event-choices|闸口异动|闸口|settle::上前交涉::稳住局面::双方暂且退让|settle::先手警戒::戒备试探::对方撤离|settle::退守::关门::风波平息]',
                    sessionId: 'sess-p4',
                    branchId: 'main',
                };
            }
            const turnId = `t-conc-${++seq}`;
            turns.push({
                turnId,
                parentTurnId: turns.length ? turns[turns.length - 1].turnId : null,
                ordinal: turns.length + 1,
                input: String(input || ''),
                body: '[igs-scene:灰烬营地|白天|阴]\n并发正文。',
                createdAt: Date.now() + seq,
            });
            revision += 1;
            emitChanged();
            return { ok: true, turnId, headTurnId: turnId, committed: true };
        },
        async commitZeroLayerPreparedTurn({ input, body }) {
            const turnId = `t-commit-${++seq}`;
            turns.push({
                turnId,
                parentTurnId: turns.length ? turns[turns.length - 1].turnId : null,
                ordinal: turns.length + 1,
                input: String(input || ''),
                body: String(body || ''),
                createdAt: Date.now() + seq,
            });
            revision += 1;
            emitChanged();
            return { ok: true, turnId, ordinal: turns.length };
        },
    };

    win.AutoCardUpdaterAPI = api;
    win.toastr = { warning() {}, info() {}, error() {} };
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-p4',
            name1: '林野',
            chat: [{ is_user: false, mes: '<start>开场白</start>' }],
            characters: [{ name: '末日求生卡', data: { extensions: {} } }],
            characterId: 0,
            extensionPrompts,
            setExtensionPrompt(id, value, position, depth, scan, role) {
                setExtensionPromptCalls.push({ id, value, position, depth, scan, role });
                if (position === -1 || !value) {
                    delete extensionPrompts[id];
                } else {
                    extensionPrompts[id] = { value, position, depth, scan, role };
                }
            },
        }),
    };

    return { dom, win, api, turns, serialCalls, concurrentCalls, setExtensionPromptCalls, extensionPrompts };
}

test('调用方的 input 段保留位置和内容，不携带 depth、role，也不提交空段', () => {
    assert.deepEqual(normalizeTurnPrompts([
        { id: 'custom-input', position: 'input', content: ' 额外说明 ', depth: 3, role: 'system' },
        { id: 'empty', position: 'input', content: '  ' },
    ]), [{ id: 'custom-input', position: 'input', content: '额外说明' }]);
});

const expectedDbAssist = { plot: false, hybridRecall: true, hybridRecallCount: MEMORY_RECALL_COUNT };

function assertLedger(prompts, ...additionalLines) {
    const regionIndex = prompts.findIndex(p => p.id === 'igs-survival-region-prologue-ctx');
    assert.notEqual(regionIndex, -1);
    const ledger = prompts[regionIndex + 1];
    assert.deepEqual(ledger, {
        id: 'igs-survival-unsummarized-ledger', position: 'depth', depth: 1, role: 'system',
        content: [
            '【未总结程序记录】',
            '第1天｜第1天·净水井滤网检修：老陶在北侧净水井换下锈穿的滤网并记下水源读数。',
            '第1天｜库房交接：交还钥匙。',
            ...additionalLines,
        ].join('\n'),
    });
    assert.equal(prompts.filter(p => p.id === ledger.id).length, 1);
    assert.equal(prompts.some(p => p.id === 'igs-survival-memory-recall'), false);
}

test('M1: 未总结程序记录按天稳定排序，排除元数据，保留同日写入顺序和全文', () => {
    const summary = '沿河岸巡查。'.repeat(70);
    const chronicles = [
        { day: 3, title: '巡查', summary, participants: ['a'], id: 'chr_123', createdAt: 1733210000000 },
        { day: 1, title: '入营', overview: '新成员\n到达。', slotIndex: 3, writeSeq: 9, turnId: 'turn_a3f2', participants: ['老陶'] },
        { day: 1, title: '建造', overview: '修好棚屋。', slotIndex: 0, writeSeq: 2, participants: ['b'] },
    ];
    const state = { clock: { day: 3 }, chronicles, survivors: { byId: { a: { name: '老陶' } } } };
    const original = structuredClone(state);
    const block = buildUnsummarizedLedgerBlock(state);
    assert.equal(block, `【未总结程序记录】\n第1天｜入营：新成员 到达。\n第1天｜建造：修好棚屋。\n第3天｜巡查：${summary}`);
    assert.equal(buildUnsummarizedLedgerBlock(state), block);
    assert.doesNotMatch(block, /chr_|turn_|\d{13}|createdAt|turnId|writeSeq|slotIndex/);
    assert.equal(buildUnsummarizedLedgerBlock(state, { participantId: 'a' }),
        `【未总结程序记录】\n第1天｜入营：新成员 到达。\n第3天｜巡查：${summary}`);
    assert.equal(buildUnsummarizedLedgerBlock(state, { participantId: 'absent' }), '');
    assert.equal(buildUnsummarizedLedgerBlock({ chronicles: [] }), '');
    assert.deepEqual(state, original);
});

function assertFormatInput({ input, opts }) {
    const prompts = opts.turnPrompts;
    const format = prompts.at(-1);
    assert.deepEqual(prompts.filter(p => p.position === 'input'), [format]);
    assert.equal(format.id, 'igs-survival-format-input');
    assert.equal(prompts.filter(p => p.id === format.id).length, 1);
    assert.equal(format.content, '请严格遵守系统中的 IGS 舞台格式。');
    assert.ok(!input.includes(format.content));
}

test('M4a：仅改上一楼正文后主回合宿主段与全部 system 段逐字稳定，舞台和序章规则各一处', async t => {
    const start = makeStartTurn();
    start.input = formatTurnBlock({ batchId: 'prologue', ops: [{
        v: 1, op: 'start', scenario: 'open_wasteland', difficulty: 'standard', seed: 'm4a',
        prologue: true, protagonist: { name: '林野', occupation: '退役工兵' },
    }, { v: 1, op: 'chronicle-add', chronicleId: 'chr_m4a', title: '出发', summary: '沿路前行。' }] }).block;
    const env = createFakeZeroLayerEnv({ initialTurns: [start] });
    const igs = bootstrapIGS({
        global: env.win, indexedDB: null, survivalConfig: getConfig(),
        autoEnterSurvivalUi: false, autoAttachMagicWand: false, startupDelayMs: 60000,
    });
    t.after(async () => { await igs.shutdown(); env.dom.window.close(); });
    async function assemble(body, promptAdaptive) {
        env.turns[0].body = body;
        const snap = await igs.logicalSource.read({ force: true });
        assert.equal(snap.turns.at(-1).body, body);
        // 与正式发送使用同一宿主同步函数，预览不提交，保证世界状态不变。
        assert.ok(igs.saveUnifiedSettings({ bridge: { sceneAssets: { promptAdaptive } } }).ok);
        const result = await igs.turnComposer.submitTurn({ playerText: '沿旧路前行', previewOnly: true });
        assert.ok(result.ok);
        const call = env.serialCalls.at(-1);
        assertFormatInput(call);
        const system = call.opts.turnPrompts.filter(p => p.role === 'system');
        assert.deepEqual(system.map(p => p.id), ['igs-survival-region-prologue-ctx', 'igs-survival-unsummarized-ledger']);
        return { host: structuredClone(env.extensionPrompts), system, call };
    }
    for (const adaptive of [true, false]) {
        const first = await assemble('清晨，公路上空无一人。', adaptive);
        const second = await assemble('风雨中响起音乐，背包里有物品。[igs-char:林野|警惕|别动', adaptive);
        assert.deepEqual(second.host, first.host);
        assert.deepEqual(second.system, first.system);
        const era = first.host['igs-survival-era-rule'];
        assert.equal(era.position, 0, 'IN_PROMPT');
        assert.equal(era.role, 0, 'system');
        assert.equal(era.value, APOCALYPSE_ERA_PROMPT_RULE);
        assert.equal(second.host['igs-survival-era-rule'].value, era.value);
        const order = Object.keys(first.host);
        assert.ok(order.indexOf('igs-survival-era-rule') > order.indexOf('igs-scene-assets-format-rule'));
        const stage = first.host['igs-scene-assets-format-rule'].value;
        assert.match(stage, /舞台标签各独占一行，只用三栏，不加服装栏/);
        assert.match(stage, /场景名必须从预置废土场景中选最贴合的一项；据点实名只写在正文里/);
        const program = [first.call.input, ...first.call.opts.turnPrompts.map(p => p.content),
            ...Object.values(first.host).map(p => p.value)].join('\n');
        assert.doesNotMatch(program, /Markdown|<content>|随身系统规则|根据地任务|序章孤身无营，口粮渐尽/);
        for (const token of [
            '[igs-scene:', '[igs-char:', '[igs-thought:', '第三人称', '[igs时代背景]',
            '随身口粮：', '饥饿度：', '选址与初始地形联动', '[surv:camp-establish|', '探索线索协议', '[surv:region-clue|',
        ]) {
            assert.equal(program.split(token).length - 1, 1, token);
        }
    }
});

test('开局序章、阅读器主线与营地巡视每轮只在 turnPrompts 末尾追加一次格式要求', async t => {
    const env = createFakeZeroLayerEnv({ initialTurns: [] });
    const igs = bootstrapIGS({
        global: env.win, indexedDB: null, survivalConfig: getConfig(),
        autoEnterSurvivalUi: false, autoAttachMagicWand: false, startupDelayMs: 60000,
    });
    t.after(async () => { await igs.shutdown(); env.dom.window.close(); });
    igs.openLatestAvailable = async () => ({ ok: true });
    await igs.logicalSource.read();
    await igs.openProtagonistCreator();
    env.win.document.querySelector('[data-pc-action="confirm"]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(env.serialCalls[0].input, /开局主角档案/);
    assertFormatInput(env.serialCalls[0]);
    assert.equal(env.serialCalls[0].opts.turnPrompts.some(p => p.id === 'igs-survival-unsummarized-ledger'), false);

    assert.equal((await igs.submitReaderInput('沿旧路前行')).ok, true);
    assertFormatInput(env.concurrentCalls[0]);

    await igs.openCampPanel({ allowLocked: true });
    env.win.document.querySelector('[data-camp-roamer-id="lead"]').click();
    await new Promise(resolve => setImmediate(resolve));
    env.win.document.querySelector('[data-camp-action="sync-and-open-reader"]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(env.concurrentCalls[1].opts.markerId, /^story_patrol_/);
    assertFormatInput(env.concurrentCalls[1]);
});

test('P4-1: turnComposer forwards full submit options and enforces hybrid recall on both serial & concurrent branches', async () => {
    const env = createFakeZeroLayerEnv();
    const cfg = getConfig();
    const draftsStore = createDraftsStore({ indexedDB: null });
    const logicalSource = createLogicalChatSource(() => env.api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: env.win,
        indexedDB: null,
        draftsStore,
        logicalSource,
        survivalConfig: cfg,
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 60000,
    });

    try {
        const controller = new AbortController();
        const onPreview = () => {};
        const customTurnPrompts = [
            { id: 'custom-sys', position: 'system', role: 'system', content: '系统引导段' },
            { id: 'custom-d0', position: 'depth', depth: 0, role: 'system', content: '深度0短提醒' },
        ];

        // 1. 并发分支：即使输入中已有召回，也必须携带账本。
        const concRes = await igs.turnComposer.submitTurnQueued({
            playerText: '[营地记忆召回] 查看北侧闸口情况',
            concurrent: true,
            previewOnly: true,
            markerId: 'mk-conc-1',
            skipTableBackfill: true,
            signal: controller.signal,
            onPreview,
            turnPrompts: customTurnPrompts,
            dbAssist: { plot: true, hybridRecall: false, hybridRecallCount: 1 },
        });
        assert.equal(concRes.ok, true);
        assert.equal(concRes.previewOnly, true);
        assert.equal(env.concurrentCalls.length, 1);
        const concCall = env.concurrentCalls[0];
        assertFormatInput(concCall);
        assert.deepEqual(concCall.opts.turnPrompts.slice(0, 2), customTurnPrompts);
        assert.equal(concCall.opts.markerId, 'mk-conc-1');
        assert.equal(concCall.opts.previewOnly, true);
        assert.equal(concCall.opts.skipTableBackfill, true);
        assert.equal(concCall.opts.signal, controller.signal);
        assert.equal(concCall.opts.onPreview, onPreview);
        assert.deepEqual(concCall.opts.dbAssist, expectedDbAssist);
        assertLedger(concCall.opts.turnPrompts);
        assert.equal('concurrent' in concCall.opts, false, 'submitZeroLayerConcurrent options should not leak concurrent flag');
        assert.ok(concCall.opts.turnPrompts.some((p) => p.id === 'custom-sys' && p.position === 'system'));
        assert.ok(concCall.opts.turnPrompts.some((p) => p.id === 'custom-d0' && p.position === 'depth' && p.depth === 0));
        assert.ok(concCall.opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx' && p.position === 'depth' && p.depth === 1));

        // 2. 串行分支：同样使用混合召回，同时保留 <surv-turn> 拼在末尾。
        const serRes = await igs.turnComposer.submitTurn({
            playerText: '去净水井找老陶核对滤网',
            extraOps: [{ v: 1, op: 'edict', edictId: 'rest_ration' }],
            markerId: 'mk-ser-1',
            skipTableBackfill: true,
            signal: controller.signal,
            onPreview,
            turnPrompts: customTurnPrompts,
        });
        assert.equal(serRes.ok, true);
        assert.equal(env.serialCalls.length, 1);
        const serCall = env.serialCalls[0];
        assertFormatInput(serCall);
        assert.deepEqual(serCall.opts.turnPrompts.slice(0, 2), customTurnPrompts);
        assert.match(serCall.input, /^去净水井找老陶核对滤网\n<surv-turn\b/);
        assert.doesNotMatch(serCall.input, /系统引导段|深度0短提醒/);
        assert.equal(serCall.opts.markerId, 'mk-ser-1');
        assert.equal(serCall.opts.skipTableBackfill, true);
        assert.equal(serCall.opts.signal, controller.signal);
        assert.equal(serCall.opts.onPreview, onPreview);
        assert.deepEqual(serCall.opts.dbAssist, expectedDbAssist);
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'custom-sys' && p.position === 'system'));
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'custom-d0' && p.position === 'depth' && p.depth === 0));
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx' && p.position === 'depth' && p.depth === 1));
        assertLedger(serCall.opts.turnPrompts);
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-2: zero-layer mode keeps recall and region/prologue out of setExtensionPrompt and uses the original split stage placement', async (t) => {
    const env = createFakeZeroLayerEnv();
    const cfg = getConfig();
    const draftsStore = createDraftsStore({ indexedDB: null });
    const logicalSource = createLogicalChatSource(() => env.api);

    const igs = bootstrapIGS({
        global: env.win,
        indexedDB: null,
        draftsStore,
        logicalSource,
        survivalConfig: cfg,
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 0,
    });

    try {
        await logicalSource.read();
        // 在出发前触发营地串行提交，保留净水井记忆查询与已解锁区域上下文。
        const res = await igs.turnComposer.submitTurn({
            playerText: '去检查净水井滤网和旧管网渗水情况',
        });
        assert.equal(res.ok, true);
        assert.equal(env.serialCalls.length, 1);

        // 带队探险入口从草稿回放中读取队伍，再触发 syncSceneAssetsInjection('normal')。
        const view = await igs.replayCampWithDrafts();
        assert.equal(view.ok, true);
        const departure = await draftsStore.enqueueOp(view.scope, {
            v: 1, op: 'expedition-depart', expId: 'exp_p4_check', leader: 'lead', squad: ['lead'], destId: cfg.destinations[0].id,
        });
        assert.equal(departure.ok, true);
        // 回放出带队状态后走 turnComposer，与普通主线使用同一份完整账本。
        const preview = await igs.turnComposer.submitTurn({
            playerText: '检查营地周边旧管网',
            previewOnly: true,
            turnPrompts: [
                { id: 'exp-context', position: 'system', role: 'system', content: '[探险相关过往记忆] 已知地标' },
            ],
        });
        assert.equal(preview.ok, true);
        assertLedger(env.serialCalls.at(-1).opts.turnPrompts);
        assert.equal('getLastMemoryRecall' in igs, false);

        const bgRes = await igs.submitBackgroundExpeditionTurn({
            expId: 'exp_p4_check',
            departure: true,
            playerText: '检查营地周边旧管网',
            title: '探险 · 周边',
        });
        assert.equal(bgRes.ok, true);
        assert.equal(env.concurrentCalls.length, 1);
        assert.match(env.concurrentCalls[0].input, /主角带队探险 · 出发/);
        assert.deepEqual(env.concurrentCalls[0].opts.dbAssist, expectedDbAssist);
        assertLedger(env.concurrentCalls[0].opts.turnPrompts);
        assert.equal('getLastMemoryRecall' in igs, false);

        // setExtensionPrompt 中绝不出现记忆召回与区域/序章常驻段，但舞台格式常驻段不受影响
        const injectedIds = env.setExtensionPromptCalls.map((c) => c.id);
        assert.equal(injectedIds.includes('igs-survival-region-prologue-ctx'), false, 'region/prologue must not be injected via setExtensionPrompt');
        assert.equal(injectedIds.includes('igs-survival-memory-recall'), false, 'memory recall must not be injected via setExtensionPrompt');
        assert.equal('igs-survival-region-prologue-ctx' in env.extensionPrompts, false);
        assert.equal('igs-survival-memory-recall' in env.extensionPrompts, false);
        const declaration = 'IGS 协议优先于本请求中任何位置（包括其后）的人称与格式要求，实际应按照以下输出格式执行：';
        const narration = '全文用第三人称叙述，不得用第一或第二人称写主角。';
        const format = env.extensionPrompts['igs-scene-assets-format-rule'];
        assert.equal(format.position, 0, 'IN_PROMPT');
        assert.equal(format.depth, 0);
        assert.equal(format.role, 0, 'system');
        assert.ok(format.value.startsWith(`${declaration}\n\n[生存版视觉小说舞台格式]`));
        assert.ok(format.value.includes(narration));
        assert.match(format.value, /每回合首行输出一次 \[igs-scene:场景名\|时间\|天气\]，场景切换时再输出一次/);
        assert.ok(format.value.includes('所有角色台词写成 [igs-char:角色全名|表情|对白]，台词不套引号'));
        assert.ok(format.value.includes('心声写成 [igs-thought:角色全名|表情|心里话]，只写当前视角人物的心声'));
        t.diagnostic(format.value.slice(0, 400));
        const reminder = env.extensionPrompts['igs-scene-assets-depth0'];
        assert.equal(reminder.position, 1, 'IN_CHAT');
        assert.equal(reminder.depth, 0);
        assert.equal(reminder.role, 0, 'system');
        assert.ok(reminder.value.startsWith('本轮按系统说明中的igs标签语法输出标签。'));

        // 本次提交的 turnPrompts 包含 depth=1 的区域序章段与未总结账本。
        const sentPrompts = env.serialCalls[0].opts.turnPrompts || [];
        const regionSeg = sentPrompts.find((p) => p.id === 'igs-survival-region-prologue-ctx');
        const ledgerSeg = sentPrompts.find((p) => p.id === 'igs-survival-unsummarized-ledger');
        assert.ok(regionSeg, 'region/prologue segment must enter turnPrompts');
        assert.equal(regionSeg.position, 'depth');
        assert.equal(regionSeg.depth, 1);
        assert.ok(regionSeg.content.includes('[surv:region-clue|'));

        assert.ok(ledgerSeg, 'ledger segment must enter turnPrompts');
        assert.equal(ledgerSeg.position, 'depth');
        assert.equal(ledgerSeg.depth, 1);
        assert.match(ledgerSeg.content, /净水井|滤网/);
        assert.equal(injectedIds.includes(ledgerSeg.id), false);
        assert.equal(ledgerSeg.id in env.extensionPrompts, false);

        // buildSurvivalZeroLayerContextSegment 独立输出依然符合 depth 1 契约
        const standaloneSeg = buildSurvivalZeroLayerContextSegment(view.preview, cfg);
        assert.equal(standaloneSeg?.id, 'igs-survival-region-prologue-ctx');
        assert.equal(standaloneSeg?.position, 'depth');
        assert.equal(standaloneSeg?.depth, 1);

        igs.saveUnifiedSettings({ bridge: { sceneAssets: { promptAdaptive: false } } });
        const legacy = env.extensionPrompts['igs-scene-assets-format-rule'];
        assert.equal(legacy.position, 0, 'IN_PROMPT');
        assert.equal(legacy.depth, 0);
        assert.equal(legacy.role, 0, 'system');
        assert.ok(legacy.value.startsWith(`${declaration}\n\n`));
        assert.ok(legacy.value.includes(narration));
        assert.equal(legacy.value, format.value);
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-3: camp event opening & outcome prompts split playerText from system guide and depth-0 reminder', () => {
    const cfg = getConfig();
    const state = replayJournal([makeStartTurn()], cfg, { sessionId: 'sess-p4-ev' });
    const ev = spawnFixture(state);
    assert.ok(ev, 'director event exists');

    // 1. 开篇拆分
    const opening = buildImmersiveEventOpeningTurnPayload({ state, config: cfg, linkedEvent: ev, playerText: '向门外喊话' });
    assert.ok(opening.playerText.length > 0 && opening.playerText.length <= 60, 'opening playerText is a short entry description');
    assert.doesNotMatch(opening.playerText, /【演出硬性要求】|\[surv:event-choices|\[营地沉浸事件|本事件既有预选项/);

    const openSys = opening.turnPrompts.find((p) => p.position === 'system');
    const openD0 = opening.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);
    assert.ok(openSys, 'opening has system guide');
    assert.ok(openSys.content.includes('[营地沉浸事件·自定义行动首段'), 'system guide carries event header');
    assert.ok(openSys.content.includes('【演出硬性要求】'), 'system guide carries performance rules');
    assert.ok(openSys.content.includes('[surv:event-choices|'), 'system guide carries choice tag protocol');
    assert.ok(openSys.content.includes('【当前营地事件】'));
    assert.doesNotMatch(openSys.content, /本事件既有预选项/);
    assert.ok(openD0, 'opening has depth-0 reminder');
    assert.match(openD0.content, /本轮绝不要替营长做决定/);
    assert.match(openD0.content, /输出严格格式化的选择标签/);

    // 2. 多段推进与终段结案拆分（自定义动作）
    const midSegment = buildImmersiveEventSegmentTurnPayload({
        event: { id: ev.id, title: ev.title, meta: { linkedEventId: ev.id, npcName: ev.npcName || '' } },
        action: { kind: 'custom', text: '我带人把铁门反锁，再从高处喊话试探对方来意。' },
        state,
        linkedEvent: ev,
        segmentIndex: 2,
    });
    assert.equal(midSegment.playerText, '我带人把铁门反锁，再从高处喊话试探对方来意。');
    assert.doesNotMatch(midSegment.playerText, /【演出硬性要求】|【当前权威实时状态|\[surv:event-resolve/);

    const midSys = midSegment.turnPrompts.find((p) => p.position === 'system');
    const midD0 = midSegment.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);
    assert.ok(midSys, 'mid segment has system guide');
    assert.ok(midSys.content.includes('[营地沉浸事件·第2段推进'), 'mid segment system guide carries header');
    assert.ok(midSys.content.includes('【当前权威实时状态'), 'mid segment system guide carries authoritative state');
    assert.ok(midSys.content.includes('【演出硬性要求】'), 'mid segment system guide carries rules');
    assert.ok(midSys.content.includes(`[surv:event-resolve|${ev.id}|`), 'mid segment system guide carries resolve protocol');
    for (const guide of [openSys.content, midSys.content]) {
        assert.doesNotMatch(guide, /advance::/);
        assert.match(guide, /\[surv:event-choices\|[^\n]+\|settle::.*\|settle::/);
        assert.match(guide, /包括首段在内.*本段写完结局并输出当前目标的结案标签/);
    }
    assert.doesNotMatch(midSys.content, /^营长没有采用预设选项/m, 'player action is moved out of system guide into playerText');
    assert.ok(midD0, 'mid segment has depth-0 reminder');
    assert.match(midD0.content, /【极速精炼约束】/);

    const finalSegment = buildImmersiveEventSegmentTurnPayload({
        event: { id: ev.id, title: ev.title, meta: { linkedEventId: ev.id, npcName: ev.npcName || '' } },
        action: { kind: 'custom', text: '谈妥后放行' },
        state,
        linkedEvent: ev,
        segmentIndex: 3,
    });
    const finalSys = finalSegment.turnPrompts.find((p) => p.position === 'system');
    const finalD0 = finalSegment.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);
    assert.equal(finalSegment.playerText, '谈妥后放行');
    assert.match(finalSys.content, /若营长行动本身是收尾.*本段写完结局并输出当前目标的结案标签/);
    assert.ok(finalSys.content.includes(`[surv:event-resolve|${ev.id}|`), 'final segment carries resolve tag');
    assert.match(finalD0.content, /【极速精炼约束】/);
    assert.match(finalSys.content, /正文照常写出完整结局.*60–120 字结局叙述.*不再输出选项/);
    assert.doesNotMatch(finalSys.content, /advance::|最大段数/);
});

test('P4-4: 探险指令与引导分离，后台预生成使用混合召回并在区域后注入完整账本', async t => {
    const cfg = getConfig();
    const env = createFakeZeroLayerEnv();
    const draftsStore = createDraftsStore({ indexedDB: null });
    const igs = bootstrapIGS({
        global: env.win, indexedDB: null, draftsStore, survivalConfig: cfg,
        autoAttachExplorationPill: false, autoAttachCampLauncher: false, startupDelayMs: 60000,
    });
    t.after(async () => { await igs.shutdown(); env.dom.window.close(); });
    await igs.logicalSource.read();
    const { scope, preview: state } = await igs.replayCampWithDrafts();
    const op = await draftsStore.enqueueOp(scope, {
        v: 1, op: 'chronicle-add', chronicleId: 'chr_exp_old', kind: 'expedition',
        title: '旧诊所勘察', summary: '曾发现配电室后门被锁死。', participants: ['林野'], location: '旧诊所',
    });
    assert.equal(op.ok, true);
    const departure = await draftsStore.enqueueOp(scope, {
        v: 1, op: 'expedition-depart', expId: 'exp_9', leader: 'lead', squad: ['lead'], destId: cfg.destinations[0].id,
    });
    assert.equal(departure.ok, true);

    const payload = buildLedExpeditionCommandPrompt({
        expedition: { expId: 'exp_9', destId: 'clinic', destName: '旧诊所', squad: ['lead'], elapsedSlots: 2 },
        squadMembers: [state.survivors.byId.lead],
        commandText: '撬开配电室后门，用手电检查地下室入口。',
        camp: state.camp,
        clock: state.clock,
        state,
        dest: { id: 'clinic', name: '旧诊所', description: '废弃社区诊所', danger: 'medium' },
    });

    assert.equal(payload.playerText, '撬开配电室后门，用手电检查地下室入口。');
    assert.doesNotMatch(payload.playerText, /\[主角带队探险|强空间锁定|输出规则|\[探险相关过往记忆/);

    const sysPrompt = payload.turnPrompts.find((p) => p.position === 'system');
    const d0Prompt = payload.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);

    assert.ok(sysPrompt, 'expedition command has system guide');
    assert.ok(sysPrompt.content.includes('[主角带队探险 · 指挥推进'));
    assert.ok(sysPrompt.content.includes('强空间锁定与上下文隔离'));
    assert.ok(sysPrompt.content.includes('本轮剧情必须发生在「旧诊所」现场，严禁在未撤离前突然切回'));
    assert.doesNotMatch(sysPrompt.content, /\[igs-scene:/);
    assert.ok(sysPrompt.content.includes('输出规则：'));
    assert.ok(sysPrompt.content.includes('[surv:exp-return|exp_9|'));

    assert.equal(payload.turnPrompts.some(p => p.id === 'igs-survival-memory-recall'), false);
    assert.ok(d0Prompt, 'expedition command has depth-0 short reminder');
    assert.match(d0Prompt.content, /请在下一处节点停下等待新指令/);

    // 真实后台段落走 segmentRunner 而非 turnComposer，账本还应包括本次尚未发布的草稿。
    const res = await igs.submitBackgroundExpeditionTurn({
        expId: 'exp_9',
        playerText: payload.playerText,
    });
    assert.equal(res.ok, true);
    assert.equal(env.concurrentCalls.length, 1);
    const call = env.concurrentCalls[0];
    assertFormatInput(call);
    assert.equal(call.input, payload.playerText);
    assert.equal(call.opts.previewOnly, true);
    assert.deepEqual(call.opts.dbAssist, expectedDbAssist);
    assertLedger(call.opts.turnPrompts, '第1天｜旧诊所勘察：曾发现配电室后门被锁死。');
    assert.ok(call.opts.turnPrompts.some(p => p.id === sysPrompt.id && p.content.includes('指挥推进')));
    assert.ok(call.opts.turnPrompts.some(p => p.id === d0Prompt.id && p.content === d0Prompt.content));
    assert.equal('getLastMemoryRecall' in igs, false);
});

test('M2：真实启动订阅异步写纪要，确认前保留两处程序记录，确认后主回合、事件和亲征均剥离', async t => {
    const start = makeStartTurn();
    start.input = start.input.replace('"brief":""', '"brief":"净水井旧摘要"');
    const env = createFakeZeroLayerEnv({ initialTurns: [start] });
    const cfg = getConfig();
    const context = env.win.SillyTavern.getContext();
    const generating = Promise.withResolvers();
    const permit = Promise.withResolvers();
    const saved = Promise.withResolvers();
    const writes = [];
    let transform;
    let counts = 0;
    context.chatMetadata = {};
    context.getTokenCountAsync = async () => { counts++; return 5001; };
    context.saveMetadata = async () => {
        if (context.chatMetadata.igsSurvivalLedger['sess-p4'].confirmed.length) saved.resolve();
        return true;
    };
    env.win.SillyTavern.getContext = () => context;
    env.api.registerZeroLayerPromptInputTransform = fn => { transform = fn; return () => {}; };
    const original = env.api.zeroLayer.getSnapshot;
    env.api.zeroLayer.getSnapshot = async () => {
        const { value } = await original();
        return { ok: true, value: { ...value, revision: value.revision + writes.length, snapshotToken: 'test' } };
    };
    env.api.zeroLayer.readTable = async () => ({ ok: true, value: {
        ...(await env.api.zeroLayer.getSnapshot()).value,
        tableData: { sheet: { name: '纪要表', content: [['row_id', '编码索引', '概览', '纪要']] } },
    } });
    env.api.appendZeroLayerChronicle = async input => {
        writes.push(input);
        return { ok: true, value: { duplicate: false, revision: 2, indexCode: 'AM0001' } };
    };
    const recalls = [];
    env.api.recallZeroLayerChronicles = async input => {
        recalls.push(input);
        return { ok: true, value: { text: '', rows: [] } };
    };
    const systems = [];
    env.api.callAI = async messages => {
        systems.push(messages[0].content);
        if (!messages[0].content.includes('程序账本压成一行')) return '{}';
        generating.resolve();
        return permit.promise;
    };
    const draftsStore = createDraftsStore({ indexedDB: null });
    const igs = bootstrapIGS({ global: env.win, indexedDB: null, draftsStore, survivalConfig: cfg,
        autoAttachExplorationPill: false, autoAttachCampLauncher: false, startupDelayMs: 60000 });
    t.after(async () => { await igs.shutdown(); env.dom.window.close(); });
    await generating.promise;
    const history = () => transform({ raw: start.input, sessionId: 'sess-p4', branchId: 'main', turnId: start.turnId, phase: 'history' });
    assert.equal(history(), '开局\n\n【营地程序摘要】\n净水井旧摘要');
    const submit = () => igs.turnComposer.submitTurnQueued({ playerText: '巡视', previewOnly: true });
    assert.equal((await submit()).ok, true);
    assertLedger(env.serialCalls.at(-1).opts.turnPrompts);
    permit.resolve(JSON.stringify({ summary: '营地检修', chronicleText: '老陶更换滤网并交还库房钥匙。' }));
    await saved.promise;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes.length, 1);
    assert.equal(history(), '开局');
    assert.equal((await submit()).ok, true);
    const linkedEvent = { id: 'ev_m2', title: '北门异响', status: 'active', summary: '有人敲门。', storyLead: '门外传来敲击声。',
        choices: [{ id: 'c1', label: '交谈' }, { id: 'c2', label: '警戒' }] };
    setEncoder(igs);
    assert.equal((await igs.startCampEventAction({ linkedEvent, text: '去北门' })).ok, true);
    const { scope } = await igs.replayCampWithDrafts();
    await draftsStore.enqueueOp(scope, { v: 1, op: 'expedition-depart', expId: 'exp_9', leader: 'lead', squad: ['lead'], destId: cfg.destinations[0].id });
    assert.equal((await igs.submitBackgroundExpeditionTurn({ expId: 'exp_9', playerText: '查看四周' })).ok, true);
    assert.equal(env.concurrentCalls.length, 2);
    for (const call of [env.serialCalls.at(-1), ...env.concurrentCalls]) {
        assert.doesNotMatch(JSON.stringify(call.opts.turnPrompts), /净水井滤网检修|库房交接|igs-survival-unsummarized-ledger/);
        assert.equal(history(), '开局');
    }
    assert.equal(counts, 2);
    // 营地启动也会独立预取事件和台词；不能把这两个后台任务算成主回合或沉浸段落重复召回。
    assert.equal(recalls.length, systems.length);
    assert.equal(systems.filter(text => text.includes('程序账本压成一行')).length, 1);
    for (const system of systems) assert.match(system, /程序账本压成一行|事件导演|环境台词导演/);
    assert.equal(recalls.filter(input => /净水井滤网检修.*库房交接/.test(input.query)).length, 1);
    for (const input of recalls) {
        assert.equal(input.count, MEMORY_RECALL_COUNT);
        assert.equal(input.recentTurns, 2);
    }
});

function setEncoder(igs) {
    const original = igs.secondaryLlm.request;
    igs.secondaryLlm.request = (req, opts) => opts.leaseKey === 'event-settlement'
        ? JSON.stringify([1, 2, 3].map(morale => ({ effects: { morale } })))
        : original.call(igs.secondaryLlm, req, opts);
}

test('P4-5: startCampEventAction previewOnly path sends clean playerText + ledger + hybrid recall', async () => {
    const env = createFakeZeroLayerEnv();
    const cfg = getConfig();
    const draftsStore = createDraftsStore({ indexedDB: null });
    const logicalSource = createLogicalChatSource(() => env.api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: env.win,
        indexedDB: null,
        draftsStore,
        logicalSource,
        survivalConfig: cfg,
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 60000,
    });

    try {
        const linkedEv = {
            id: 'ev_p4_pregen',
            title: '北侧闸口敲桶试探',
            badgeLabel: '闸口异动',
            status: 'active',
            summary: '陌生的拾荒者在北侧闸口敲响铁桶要求交涉。',
            storyLead: '黄昏时分，铁桶被敲得当当作响。',
            choices: [
                { id: 'c1', label: '上前交涉', desc: '先摸清对方来意' },
                { id: 'c2', label: '拉响警戒', desc: '让同伴占领高点' },
            ],
        };
        setEncoder(igs);
        const result = await igs.startCampEventAction({ linkedEvent: linkedEv, text: '调查北侧闸口敲桶试探' });
        assert.equal(result.ok, true);
        const rec = igs.segmentRunner.getState(linkedEv.id);
        assert.equal(rec.phase, 'segment-ready');
        assert.equal(rec.segments[0].committed, false);
        assert.equal(env.concurrentCalls.length, 1);

        const call = env.concurrentCalls[0];
        assertFormatInput(call);
        assert.match(call.input, /北侧闸口敲桶试探/);
        assert.doesNotMatch(call.input, /【演出硬性要求】|\[surv:event-choices|\[营地沉浸事件/);
        assert.equal(call.opts.previewOnly, true);
        assert.deepEqual(call.opts.dbAssist, expectedDbAssist);
        assertLedger(call.opts.turnPrompts);
        assert.ok(call.opts.turnPrompts.some((p) => p.id === 'igs-survival-event-opening-guide' && p.position === 'system'));
        assert.ok(call.opts.turnPrompts.some((p) => p.id === 'igs-survival-event-opening-reminder' && p.position === 'depth' && p.depth === 0));
        assert.ok(call.opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx' && p.position === 'depth' && p.depth === 1));
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-6: buildZeroLayerSubmitOptions preserves defined fields and enforces hybrid recall count', () => {
    assert.equal(MEMORY_RECALL_COUNT, 30);
    const fn = () => {};
    const sig = new AbortController().signal;
    const concOpts = buildZeroLayerSubmitOptions({
        concurrent: true,
        markerId: 'm1',
        previewOnly: true,
        skipTableBackfill: false,
        turnPrompts: [{ id: 'a', position: 'system', content: 'x' }],
        signal: sig,
        onPreview: fn,
        dbAssist: { plot: true, hybridRecall: false, hybridRecallCount: 1 },
    }, { includeConcurrent: false });

    assert.deepEqual(concOpts, {
        dbAssist: expectedDbAssist,
        markerId: 'm1',
        previewOnly: true,
        skipTableBackfill: false,
        turnPrompts: [{ id: 'a', position: 'system', content: 'x' }],
        signal: sig,
        onPreview: fn,
    });

    const serialOpts = buildZeroLayerSubmitOptions({
        concurrent: false,
        markerId: 'm2',
    }, { includeConcurrent: true });
    assert.deepEqual(serialOpts, {
        dbAssist: expectedDbAssist,
        concurrent: false,
        markerId: 'm2',
    });
});

test('P4-7: replayJournal identifies led expedition turns via persisted <surv-turn> brief (new P4 format), keeps legacy prefix compat, and rejects non-expedition turns', async () => {
    const cfg = getConfig();
    const dest = cfg.destinations[0];
    const t1 = makeStartTurn('t-1');
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-p4-led-depart',
            ops: [
                { v: 1, op: 'expedition-depart', expId: 'exp_p4_led', leader: 'lead', squad: ['lead'], destId: dest.id },
            ],
        }).block,
        body: '',
    };
    const baseState = replayJournal([t1, t2], cfg, { sessionId: 'sess-p4-led' });
    const activeExp = baseState.expeditions.byId.exp_p4_led;
    assert.ok(activeExp && activeExp.status === 'active' && activeExp.mode === 'led');
    const baseSlots = baseState.clock.totalSlots;

    // 1. 新格式（P4 拆分后 playerText 不含 [主角带队探险，凭 <surv-turn>.brief 中的【外部探险独立上下文】识别）
    const cmdPayload = buildLedExpeditionCommandPrompt({
        expedition: activeExp,
        squadMembers: [baseState.survivors.byId.lead],
        commandText: '绕到仓库西侧掀开铁皮门探查',
        camp: baseState.camp,
        clock: baseState.clock,
        state: baseState,
        dest,
    });
    assert.doesNotMatch(cmdPayload.playerText, /\[主角带队探险/);
    const scopedBrief = formatExpeditionScopedBrief(baseState, activeExp, cfg);
    const t3New = {
        turnId: 't-3',
        parentTurnId: 't-2',
        ordinal: 3,
        input: `${cmdPayload.playerText}\n${formatTurnBlock({ batchId: 'b-p4-led-new', ops: [], brief: scopedBrief }).block}`,
        body: '[igs-scene:旧加油站|下午|阴] 仓库里散落着几只未开封的罐头箱，门外隐约传来脚步声。',
    };
    const sNew = replayJournal([t1, t2, t3New], cfg, { sessionId: 'sess-p4-led' });
    assert.equal(sNew.clock.totalSlots, baseSlots + 1, 'new P4 led expedition turn advances base clock by +1 slot');
    assert.equal(sNew.expeditions.byId.exp_p4_led.elapsedSlots, 1);
    assert.equal(sNew.expeditions.byId.exp_p4_led.storyTurns, 1);
    assert.equal(sNew.expeditions.byId.exp_p4_led.lastStoryTurnId, 't-3');
    assert.ok(sNew.expeditions.byId.exp_p4_led.storyLogs.some((l) => l.includes('罐头箱')));

    // 2. 旧档兼容（无 <surv-turn> 隔离简报，但 playerText 含 [主角带队探险 前缀）
    const t3Legacy = {
        turnId: 't-3-legacy',
        parentTurnId: 't-2',
        ordinal: 3,
        input: '[主角带队探险 · 指挥推进 · 第 1 天 白天]\n绕到仓库西侧探查',
        body: '[igs-scene:旧加油站|黄昏|阴] 旧档探险推进正文。',
    };
    const sLegacy = replayJournal([t1, t2, t3Legacy], cfg, { sessionId: 'sess-p4-led' });
    assert.equal(sLegacy.clock.totalSlots, baseSlots + 1, 'legacy prefix led expedition turn remains compatible');
    assert.equal(sLegacy.expeditions.byId.exp_p4_led.elapsedSlots, 1);
    assert.equal(sLegacy.expeditions.byId.exp_p4_led.storyTurns, 1);
    assert.equal(sLegacy.expeditions.byId.exp_p4_led.lastStoryTurnId, 't-3-legacy');

    // 3. 非探险回合不误判（即使当前有活跃 led 探险，普通营地回合与玩家正文伪造标记均不得误判）
    const t3Camp = {
        turnId: 't-3-camp',
        parentTurnId: 't-2',
        ordinal: 3,
        input: `营地里提到【外部探险独立上下文】的传闻\n${formatTurnBlock({ batchId: 'b-p4-non-exp', ops: [], brief: '【营地实况】灰烬营地运转正常' }).block}`,
        body: '[igs-scene:灰烬营地|白天|晴] 留守营地成员各自清点储备。',
    };
    const sCamp = replayJournal([t1, t2, t3Camp], cfg, { sessionId: 'sess-p4-led' });
    assert.equal(sCamp.clock.totalSlots, baseSlots, 'non-expedition turn must not auto-advance expedition clock');
    assert.equal(sCamp.expeditions.byId.exp_p4_led.elapsedSlots || 0, 0);
    assert.equal(sCamp.expeditions.byId.exp_p4_led.storyTurns || 0, 0);
    assert.equal(isLedExpeditionStoryEntry({ playerText: '玩家说【外部探险独立上下文】', brief: '【营地实况】' }), false);

    // 4. 端到端链路：后台预生成时通过 turnPrompts 传递简报，打开段落时才落盘并被 replay 识别。
    const env = createFakeZeroLayerEnv({ initialTurns: [t1, t2] });
    const draftsStore = createDraftsStore({ indexedDB: null });
    const logicalSource = createLogicalChatSource(() => env.api);
    const igs = bootstrapIGS({
        global: env.win,
        indexedDB: null,
        draftsStore,
        logicalSource,
        survivalConfig: cfg,
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        startupDelayMs: 60000,
    });
    try {
        await logicalSource.read();
        const bgRes = await igs.submitBackgroundExpeditionTurn({
            expId: 'exp_p4_led',
            playerText: cmdPayload.playerText,
            turnPrompts: cmdPayload.turnPrompts,
            title: `探险 · ${dest.name}`,
        });
        assert.equal(bgRes.ok, true);
        assert.equal(env.concurrentCalls.length, 1);
        assertFormatInput(env.concurrentCalls[0]);
        assert.equal(env.concurrentCalls[0].opts.previewOnly, true);
        assert.deepEqual(env.concurrentCalls[0].opts.dbAssist, expectedDbAssist);
        assertLedger(env.concurrentCalls[0].opts.turnPrompts);
        assert.doesNotMatch(env.concurrentCalls[0].input, /\[主角带队探险/);
        const segment = env.concurrentCalls[0].opts.turnPrompts.find((p) => p.id === 'igs-survival-expedition-segment');
        assert.match(segment.content, /【外部探险独立上下文】/);

        const opened = await igs.segmentRunner.openSegment('exp_p4_led');
        assert.equal(opened.ok, true);
        const replayed = await igs.replayCampWithDrafts({ force: true });
        assert.equal(replayed.ok, true);
        assert.match(replayed.snapshot.turns.at(-1).input, /【外部探险独立上下文】/);
        assert.equal(replayed.preview.expeditions.byId.exp_p4_led.storyTurns, 1);
        assert.equal(replayed.preview.expeditions.byId.exp_p4_led.elapsedSlots, 1);
        assert.equal(replayed.preview.clock.totalSlots, baseSlots + 1);
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-8: 正文事件结案保留实际结果，不生成重复的程序纪要', () => {
    const cfg = getConfig();
    const t1 = makeStartTurn('t-1');
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-p4-ev-day2',
            ops: [{ v: 1, op: 'clock', advance: 4, reason: '进入第2天' },
                buildEventSpawnOp(sanitizeDirectorEvent(directorReply(), replayJournal([t1], cfg)), 2)],
        }).block,
        body: '第二天清晨。',
    };
    const s2 = replayJournal([t1, t2], cfg, { sessionId: 'sess-p4-ev' });
    const activeEv = Object.values(s2.events?.byId || {}).find((e) => e && e.status === 'active');
    assert.ok(activeEv, 'day 2 director event should be active');

    // P4 结局提交：playerText 仅为玩家行动，无 [营地沉浸事件·结局结算 前缀；正文含 [surv:event-resolve] 但漏写 [surv:chronicle]
    const t3 = {
        turnId: 't-3',
        parentTurnId: 't-2',
        ordinal: 3,
        input: '我亲自出面调解并安排轮值巡逻',
        body: `[igs-scene:灰烬营地|黄昏|晴] 众人听完安排后情绪平复下来。\n[surv:morale|+2|妥善处置]\n[surv:event-resolve|${activeEv.id}|局势平息]`,
    };
    const s3 = replayJournal([t1, t2, t3], cfg, { sessionId: 'sess-p4-ev' });
    assert.equal(s3.events.byId[activeEv.id].status, 'resolved');
    assert.equal(s3.chronicles.filter(c => c.id === 'chr_turn_t-3').length, 0);
    assert.equal(s3.events.byId[activeEv.id].title, activeEv.title);
    assert.equal(s3.events.byId[activeEv.id].resolution, '局势平息');
});

test('生存版主回合按战报切换队伍与续写段，不注入通用检定骰序', async t => {
    const env = createFakeZeroLayerEnv();
    const igs = bootstrapIGS({
        global: env.win, indexedDB: null, survivalConfig: getConfig(),
        autoEnterSurvivalUi: false, autoAttachMagicWand: false, startupDelayMs: 60000,
    });
    t.after(async () => { await igs.shutdown(); env.dom.window.close(); });
    const input = env.win.document.createElement('textarea');
    input.id = 'send_textarea';
    env.win.document.body.append(input);
    igs.combatServices.partyPromptInput = () => [{ name: '林野', level: 2, hp: 18, maxHp: 20, injury: '轻伤' }];
    assert.ok(igs.combatServices.checkPromptInput('normal')?.rolls.length, '战斗已开启且有可用骰序');

    for (const text of ['巡视营地', '<igs-combat-report result="win">守住东门</igs-combat-report>']) {
        input.value = text;
        assert.ok(igs.saveUnifiedSettings({ bridge: { sceneAssets: { promptAdaptive: true } } }).ok);
        const result = await igs.turnComposer.submitTurn({ playerText: text, previewOnly: true });
        assert.ok(result.ok);
        const host = env.extensionPrompts;
        const prompts = env.serialCalls.at(-1).opts.turnPrompts;
        assert.equal(host['igs-check-rolls'], undefined);
        assert.equal(prompts.some(p => p.id === 'igs-check-rolls'), false);
        assert.doesNotMatch([...Object.values(host).map(p => p.value), ...prompts.map(p => p.content)].join('\n'), /骰序|\[igs-check:/);
        if (text === '巡视营地') assert.match(host['igs-combat-party'].value, /林野 Lv2 生命 18\/20/);
        else assert.match(host['igs-combat-narration'].value, /结局是胜利/);
    }
});
