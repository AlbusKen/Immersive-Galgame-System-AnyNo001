import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    bootstrapIGS,
    buildImmersiveEventOpeningTurnPayload,
    buildImmersiveEventOutcomeTurnPayload,
    buildSurvivalZeroLayerContextSegment,
    buildZeroLayerSubmitOptions,
} from '../src/core/bootstrap-survival.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildLedExpeditionCommandPrompt } from '../src/survival/expedition-planner.js';
import { appendChronicleEntry } from '../src/survival/camp-chronicles.js';
import { rollDailySpecialEvent } from '../src/survival/camp-events.js';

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
                    body: '[igs-scene:北侧闸口|黄昏|阴]\n铁桶敲响。\n[surv:event-choices|闸口异动|闸口|上前交涉::稳住局面::双方暂且退让::士气+1|先手警戒::戒备试探::对方见防备严密撤离::士气+2]',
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

    return { dom, win, api, serialCalls, concurrentCalls, setExtensionPromptCalls, extensionPrompts };
}

test('P4-1: turnComposer forwards full submit options and fixes dbAssist={plot:false,hybridRecall:false} on both serial & concurrent branches', async () => {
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

        // 1. 并发分支：完整透传 previewOnly / turnPrompts / markerId / skipTableBackfill / signal / onPreview，且 dbAssist 固定关闭
        const concRes = await igs.turnComposer.submitTurnQueued({
            playerText: '查看北侧闸口情况',
            concurrent: true,
            previewOnly: true,
            markerId: 'mk-conc-1',
            skipTableBackfill: true,
            signal: controller.signal,
            onPreview,
            turnPrompts: customTurnPrompts,
            dbAssist: { plot: true, hybridRecall: true }, // 即使调用方传 true 也必须被覆盖为 false
        });
        assert.equal(concRes.ok, true);
        assert.equal(concRes.previewOnly, true);
        assert.equal(env.concurrentCalls.length, 1);
        const concCall = env.concurrentCalls[0];
        assert.equal(concCall.opts.markerId, 'mk-conc-1');
        assert.equal(concCall.opts.previewOnly, true);
        assert.equal(concCall.opts.skipTableBackfill, true);
        assert.equal(concCall.opts.signal, controller.signal);
        assert.equal(concCall.opts.onPreview, onPreview);
        assert.deepEqual(concCall.opts.dbAssist, { plot: false, hybridRecall: false });
        assert.equal('concurrent' in concCall.opts, false, 'submitZeroLayerConcurrent options should not leak concurrent flag');
        assert.ok(concCall.opts.turnPrompts.some((p) => p.id === 'custom-sys' && p.position === 'system'));
        assert.ok(concCall.opts.turnPrompts.some((p) => p.id === 'custom-d0' && p.position === 'depth' && p.depth === 0));
        assert.ok(concCall.opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx' && p.position === 'depth' && p.depth === 1));

        // 2. 非并发（串行）分支：同样完整透传并固定 dbAssist 关闭，同时保留 <surv-turn> 拼在末尾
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
        assert.match(serCall.input, /^去净水井找老陶核对滤网\n<surv-turn\b/);
        assert.doesNotMatch(serCall.input, /系统引导段|深度0短提醒/);
        assert.equal(serCall.opts.markerId, 'mk-ser-1');
        assert.equal(serCall.opts.skipTableBackfill, true);
        assert.equal(serCall.opts.signal, controller.signal);
        assert.equal(serCall.opts.onPreview, onPreview);
        assert.deepEqual(serCall.opts.dbAssist, { plot: false, hybridRecall: false });
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'custom-sys' && p.position === 'system'));
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'custom-d0' && p.position === 'depth' && p.depth === 0));
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx' && p.position === 'depth' && p.depth === 1));
        assert.ok(serCall.opts.turnPrompts.some((p) => p.id === 'igs-survival-memory-recall' && p.position === 'depth' && p.depth === 1));
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-2: zero-layer mode never injects memory recall or region/prologue via setExtensionPrompt; permanent stage segments stay intact', async () => {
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
        startupDelayMs: 0,
    });

    try {
        // 先经由带队探险入口触发一次真实 syncSceneAssetsInjection('normal')，验证常驻舞台段仍在 setExtensionPrompt 中，
        // 而区域序章与记忆召回绝不写入 setExtensionPrompt
        const bgRes = await igs.submitBackgroundExpeditionTurn({
            expId: 'exp_p4_check',
            playerText: '检查营地周边旧管网',
            title: '探险 · 周边',
        });
        assert.equal(bgRes.ok, true);

        // 再触发一轮串行提交（包含净水井记忆查询与已解锁区域上下文）
        const res = await igs.turnComposer.submitTurn({
            playerText: '去检查净水井滤网和旧管网渗水情况',
        });
        assert.equal(res.ok, true);
        assert.equal(env.serialCalls.length, 1);

        // setExtensionPrompt 中绝不出现记忆召回与区域/序章常驻段，但舞台格式常驻段不受影响
        const injectedIds = env.setExtensionPromptCalls.map((c) => c.id);
        assert.equal(injectedIds.includes('igs-survival-region-prologue-ctx'), false, 'region/prologue must not be injected via setExtensionPrompt');
        assert.equal(injectedIds.includes('igs-survival-memory-recall'), false, 'memory recall must not be injected via setExtensionPrompt');
        assert.equal('igs-survival-region-prologue-ctx' in env.extensionPrompts, false);
        assert.equal('igs-survival-memory-recall' in env.extensionPrompts, false);
        assert.equal('igs-scene-assets-format-rule' in env.extensionPrompts, true, 'permanent stage format prompt must stay in setExtensionPrompt');

        // 本次提交的 turnPrompts 包含 depth=1 的区域序章段与记忆召回段
        const sentPrompts = env.serialCalls[0].opts.turnPrompts || [];
        const regionSeg = sentPrompts.find((p) => p.id === 'igs-survival-region-prologue-ctx');
        const recallSeg = sentPrompts.find((p) => p.id === 'igs-survival-memory-recall');
        assert.ok(regionSeg, 'region/prologue segment must enter turnPrompts');
        assert.equal(regionSeg.position, 'depth');
        assert.equal(regionSeg.depth, 1);
        assert.ok(regionSeg.content.includes('[surv:region-clue|'));

        assert.ok(recallSeg, 'memory recall segment must enter turnPrompts');
        assert.equal(recallSeg.position, 'depth');
        assert.equal(recallSeg.depth, 1);
        assert.match(recallSeg.content, /净水井|滤网/);

        // buildSurvivalZeroLayerContextSegment 独立输出依然符合 depth 1 契约
        const view = await igs.replayCampWithDrafts();
        const standaloneSeg = buildSurvivalZeroLayerContextSegment(view.preview, cfg);
        assert.equal(standaloneSeg?.id, 'igs-survival-region-prologue-ctx');
        assert.equal(standaloneSeg?.position, 'depth');
        assert.equal(standaloneSeg?.depth, 1);
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-3: camp event opening & outcome prompts split playerText from system guide and depth-0 reminder', () => {
    const cfg = getConfig();
    const state = replayJournal([makeStartTurn()], cfg, { sessionId: 'sess-p4-ev' });
    const ev = rollDailySpecialEvent(state, cfg, { sessionId: 'sess-p4-ev', day: 2, force: true });
    assert.ok(ev, 'rolled daily event exists');

    // 1. 开篇拆分
    const opening = buildImmersiveEventOpeningTurnPayload({ state, config: cfg, linkedEvent: ev });
    assert.ok(opening.playerText.length > 0 && opening.playerText.length <= 60, 'opening playerText is a short entry description');
    assert.doesNotMatch(opening.playerText, /【演出硬性要求】|\[surv:event-choices|\[营地沉浸事件|本事件既有预选项/);

    const openSys = opening.turnPrompts.find((p) => p.position === 'system');
    const openD0 = opening.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);
    assert.ok(openSys, 'opening has system guide');
    assert.ok(openSys.content.includes('[营地沉浸事件·开篇预生成'), 'system guide carries event header');
    assert.ok(openSys.content.includes('【演出硬性要求】'), 'system guide carries performance rules');
    assert.ok(openSys.content.includes('[surv:event-choices|'), 'system guide carries choice tag protocol');
    assert.ok(openSys.content.includes('本事件既有预选项'), 'system guide carries preset choices');
    assert.ok(openD0, 'opening has depth-0 reminder');
    assert.match(openD0.content, /本轮绝不要替营长做决定/);
    assert.match(openD0.content, /输出严格格式化的选择标签/);

    // 2. 结局拆分（自定义动作）
    const outcome = buildImmersiveEventOutcomeTurnPayload({
        event: { eventId: 'ev_1', title: ev.title, linkedEventId: ev.id, npcName: ev.npcName || '' },
        action: { kind: 'custom', text: '我带人把铁门反锁，再从高处喊话试探对方来意。' },
        state,
        linkedEvent: ev,
    });
    assert.equal(outcome.playerText, '我带人把铁门反锁，再从高处喊话试探对方来意。');
    assert.doesNotMatch(outcome.playerText, /【演出硬性要求】|【当前权威实时状态|\[surv:event-resolve/);

    const outSys = outcome.turnPrompts.find((p) => p.position === 'system');
    const outD0 = outcome.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);
    assert.ok(outSys, 'outcome has system guide');
    assert.ok(outSys.content.includes('[营地沉浸事件·结局结算'), 'outcome system guide carries header');
    assert.ok(outSys.content.includes('【当前权威实时状态'), 'outcome system guide carries authoritative state');
    assert.ok(outSys.content.includes('【演出硬性要求】'), 'outcome system guide carries rules');
    assert.ok(outSys.content.includes(`[surv:event-resolve|${ev.id}|`), 'outcome system guide carries resolve protocol');
    assert.doesNotMatch(outSys.content, /^营长没有采用预设选项/m, 'player action is moved out of system guide into playerText');
    assert.ok(outD0, 'outcome has depth-0 reminder');
    assert.match(outD0.content, /【极速精炼约束】/);
});

test('P4-4: buildLedExpeditionCommandPrompt splits player command from system guide, depth-1 recall, and depth-0 reminder without duplicating recall', async () => {
    const cfg = getConfig();
    const state = replayJournal([makeStartTurn()], cfg, { sessionId: 'sess-p4-exp' });
    appendChronicleEntry(state, {
        id: 'chr_exp_old',
        kind: 'expedition',
        day: 1,
        title: '旧诊所勘察',
        overview: '曾发现配电室后门被锁死。',
        participants: ['林野'],
        location: '旧诊所',
    });

    const payload = buildLedExpeditionCommandPrompt({
        expedition: { expId: 'exp_9', destId: 'clinic', destName: '旧诊所', squad: ['lead'], elapsedSlots: 2 },
        squadMembers: [state.survivors.byId.lead],
        commandText: '撬开配电室后门，用手电检查地下室入口。',
        camp: state.camp,
        clock: state.clock,
        state,
        dest: { id: 'clinic', name: '旧诊所', description: '废弃社区诊所', danger: 'medium' },
        recalledChroniclesPrompt: '[探险相关过往记忆]\n- 旧诊所配电室后门曾被铁链锁死。',
    });

    assert.equal(payload.playerText, '撬开配电室后门，用手电检查地下室入口。');
    assert.doesNotMatch(payload.playerText, /\[主角带队探险|强空间锁定|输出规则|\[探险相关过往记忆/);

    const sysPrompt = payload.turnPrompts.find((p) => p.position === 'system');
    const recallPrompt = payload.turnPrompts.find((p) => p.id === 'igs-survival-memory-recall');
    const d0Prompt = payload.turnPrompts.find((p) => p.position === 'depth' && p.depth === 0);

    assert.ok(sysPrompt, 'expedition command has system guide');
    assert.ok(sysPrompt.content.includes('[主角带队探险 · 指挥推进'));
    assert.ok(sysPrompt.content.includes('强空间锁定与上下文隔离'));
    assert.ok(sysPrompt.content.includes('[igs-scene:旧诊所|'));
    assert.ok(sysPrompt.content.includes('输出规则：'));
    assert.ok(sysPrompt.content.includes('[surv:exp-return|exp_9|'));

    assert.ok(recallPrompt, 'expedition recalled chronicles move into depth-1 turnPrompts');
    assert.equal(recallPrompt.position, 'depth');
    assert.equal(recallPrompt.depth, 1);
    assert.ok(recallPrompt.content.includes('[探险相关过往记忆]'));

    assert.ok(d0Prompt, 'expedition command has depth-0 short reminder');
    assert.match(d0Prompt.content, /请在下一处节点停下等待新指令/);

    // 通过 turnComposer 提交时，不重复注入第二条 igs-survival-memory-recall，且仍附带 depth-1 区域段
    const submitted = [];
    const composer = createTurnComposer({
        logicalSource: {
            read: async () => ({ ok: true, status: 'published', sessionId: 's1', branchId: 'main', headTurnId: 't1', turns: [] }),
        },
        draftsStore: {
            listScopes: async () => [],
            load: async () => ({ ok: true, draft: { items: [], batchId: null } }),
            clear: async () => ({ ok: true }),
        },
        onBeforeSubmit: ({ turnPrompts }) => ({
            turnPrompts: [
                { id: 'igs-survival-region-prologue-ctx', position: 'depth', depth: 1, role: 'system', content: '区域段' },
                { id: 'igs-survival-memory-recall', position: 'depth', depth: 1, role: 'system', content: '不应覆盖调用方召回' },
            ],
        }),
        submitZeroLayerConcurrent: async (input, opts) => {
            submitted.push({ input, opts });
            return { ok: true, turnId: 't2', headTurnId: 't2' };
        },
    });
    const res = await composer.submitTurnQueued({
        playerText: payload.playerText,
        turnPrompts: payload.turnPrompts,
        concurrent: true,
        markerId: 'exp_9_cmd',
    });
    assert.equal(res.ok, true);
    const recalls = submitted[0].opts.turnPrompts.filter((p) => p.id === 'igs-survival-memory-recall');
    assert.equal(recalls.length, 1, 'caller expedition recall must not be duplicated');
    assert.ok(recalls[0].content.includes('[探险相关过往记忆]'));
    assert.ok(submitted[0].opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx'));
});

test('P4-5: pregenerateImmersiveCampEvent previewOnly path sends clean playerText + turnPrompts + dbAssist disabled', async () => {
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
        const pregenRes = await igs.pregenerateImmersiveCampEvent({
            linkedEvent: linkedEv,
            stageOnly: true,
            force: true,
        });
        assert.equal(pregenRes.ok, true);
        assert.equal(pregenRes.staged, true);
        assert.equal(env.concurrentCalls.length, 1);

        const call = env.concurrentCalls[0];
        assert.match(call.input, /北侧闸口敲桶试探/);
        assert.doesNotMatch(call.input, /【演出硬性要求】|\[surv:event-choices|\[营地沉浸事件/);
        assert.equal(call.opts.previewOnly, true);
        assert.deepEqual(call.opts.dbAssist, { plot: false, hybridRecall: false });
        assert.ok(call.opts.turnPrompts.some((p) => p.id === 'igs-survival-event-opening-guide' && p.position === 'system'));
        assert.ok(call.opts.turnPrompts.some((p) => p.id === 'igs-survival-event-opening-reminder' && p.position === 'depth' && p.depth === 0));
        assert.ok(call.opts.turnPrompts.some((p) => p.id === 'igs-survival-region-prologue-ctx' && p.position === 'depth' && p.depth === 1));
    } finally {
        igs.destroy?.();
        env.dom.window.close();
    }
});

test('P4-6: buildZeroLayerSubmitOptions preserves defined fields and enforces dbAssist disabled', () => {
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
        dbAssist: { plot: true, hybridRecall: true },
    }, { includeConcurrent: false });

    assert.deepEqual(concOpts, {
        dbAssist: { plot: false, hybridRecall: false },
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
        dbAssist: { plot: false, hybridRecall: false },
        concurrent: false,
        markerId: 'm2',
    });
});
