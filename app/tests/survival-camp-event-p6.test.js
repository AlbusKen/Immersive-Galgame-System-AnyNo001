import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createImmersiveSegmentRunner, SEGMENT_PHASES } from '../src/survival/immersive-segment-runner.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { IGS_EVENT_DOCK_SLOT_ID, IGS_HUD_ROOT_ID } from '../src/visual/survival/survival-igs-hud.js';
import { EXPEDITION_PANEL_ROOT_ID } from '../src/visual/survival/expedition-panel.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function createMockHost({ extraTurns = [], eventId = 'ev_p6_gate', eventTitle = '东门铁网异响', secondEventId = null } = {}) {
    const ops = [
        {
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'seed_p6_camp',
            protagonist: { name: '林野', occupation: '退役工兵' },
        },
        {
            v: 1,
            op: 'event-spawn',
            eventId,
            kind: 'urgent',
            title: eventTitle,
            badgeLabel: '铁网异响',
            summary: '夜风里有人在东门铁丝网外反复敲击铁管。',
            storyLead: '火光边缘传来急促的金属敲击声，守夜同伴立刻示意你过去查看。',
            day: 1,
            expiresDay: 3,
            choices: [
                {
                    id: 'c_calm',
                    label: '隔网安抚并收尾',
                    desc: '先稳住对方情绪并清点外围。',
                    outcomeText: '你隔着铁网喊话稳住来者，查清只是迷路拾荒者，现场迅速归于平静。',
                    cost: {},
                    effects: { morale: 3 },
                },
            ],
        },
    ];
    if (secondEventId) {
        ops.push({
            v: 1,
            op: 'event-spawn',
            eventId: secondEventId,
            kind: 'anomaly',
            title: '水井滤网堵塞',
            badgeLabel: '滤网堵塞',
            summary: '抽水泵发出异响，净水井滤网被淤泥堵住。',
            day: 1,
            expiresDay: 3,
            choices: [],
        });
    }
    const startBlock = formatTurnBlock({
        batchId: 'b_p6_start',
        ops,
        brief: '第1天，旧砖窑避难所运转正常。',
    });
    assert.equal(startBlock.ok, true);

    const turns = [
        {
            turnId: 't-1',
            parentTurnId: null,
            ordinal: 1,
            input: `开局\n${startBlock.block}`,
            body: '[igs-scene:旧砖窑内院|清晨|微风]\n[igs-char:老陶|平和|营地刚安定下来。]',
            createdAt: 1000,
        },
        ...extraTurns,
    ];

    const listeners = new Set();
    let revision = 1;
    const concurrentCalls = [];
    const commitCalls = [];
    const nativeInputCalls = [];
    const pendingConcurrentQueue = [];

    const buildSnapshot = () => {
        const head = turns[turns.length - 1];
        return {
            protocolVersion: 1,
            sessionId: 'sess-p6',
            branchId: 'main',
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            headTurnId: head.turnId,
            revision,
            status: 'published',
            currentBody: head.body,
            currentPublicState: { availability: 'unavailable', value: null },
            snapshotToken: `tok-${revision}`,
        };
    };

    const emit = () => {
        const snapshot = buildSnapshot();
        for (const fn of [...listeners]) {
            fn({ kind: 'changed', revision: snapshot.revision, headTurnId: snapshot.headTurnId, snapshot });
        }
    };

    const api = {
        concurrentCalls,
        commitCalls,
        nativeInputCalls,
        pendingConcurrentQueue,
        turns,
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: buildSnapshot() }; },
            async readHistory() {
                return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
            },
            subscribe(listenerOrReq, maybeListener) {
                const fn = typeof listenerOrReq === 'function' ? listenerOrReq : maybeListener;
                if (typeof fn === 'function') listeners.add(fn);
                return () => { if (typeof fn === 'function') listeners.delete(fn); };
            },
        },
        submitZeroLayerConcurrent(inputText, opts = {}) {
            const d = createDeferred();
            const entry = {
                inputText: String(inputText || ''),
                opts,
                resolve(bodyText) {
                    d.resolve({ ok: true, body: bodyText, sessionId: 'sess-p6', branchId: 'main' });
                },
                fail(code = 'mock-timeout', message = '模拟网络超时') {
                    d.resolve({ ok: false, code, reason: code, message });
                },
            };
            concurrentCalls.push(entry);
            pendingConcurrentQueue.push(entry);
            return d.promise;
        },
        async commitZeroLayerPreparedTurn({ input, body, markerId }) {
            const nextOrdinal = turns.length + 1;
            const turnId = `t-${nextOrdinal}`;
            commitCalls.push({ input, body, markerId, turnId, ordinal: nextOrdinal });
            turns.push({
                turnId,
                parentTurnId: turns[turns.length - 1].turnId,
                ordinal: nextOrdinal,
                input: String(input || ''),
                body: String(body || ''),
                createdAt: Date.now(),
            });
            revision += 1;
            emit();
            return { ok: true, turnId, ordinal: nextOrdinal };
        },
        async submitZeroLayerInput(inputText, opts = {}) {
            nativeInputCalls.push({ inputText: String(inputText || ''), opts });
            const nextOrdinal = turns.length + 1;
            const turnId = `t-nat-${nextOrdinal}`;
            turns.push({
                turnId,
                parentTurnId: turns[turns.length - 1].turnId,
                ordinal: nextOrdinal,
                input: String(inputText || ''),
                body: '[igs-scene:内院|上午|阴]\n普通主线回合。',
                createdAt: Date.now(),
            });
            revision += 1;
            emit();
            return { ok: true, turnId, ordinal: nextOrdinal };
        },
    };
    return api;
}

function createFakeReaderDom() {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="chat"></div>
      <div id="igs-overlay" class="open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`, { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    win.toastr = { info() {}, warning() {}, error() {}, success() {} };
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-p6',
            name1: 'User',
            chat: [{ is_user: false, mes: '<start>开场白</start>' }],
            characters: [{ name: '末日求生卡', data: { extensions: {} } }],
            characterId: 0,
        }),
    };
    return { dom, win };
}

function createFakeIgsUi() {
    const openedReaders = [];
    let closedCount = 0;
    return {
        openedReaders,
        get closedCount() { return closedCount; },
        openReader(payload) {
            openedReaders.push({
                mode: payload?.mode || 'web',
                messageId: payload?.messageId,
            });
            return { ok: true };
        },
        closeReader() {
            closedCount += 1;
            return { ok: true };
        },
        getState() {
            return { activeReader: openedReaders.length ? { mode: 'web' } : null };
        },
        refreshCurrentScene() {},
        destroy() {},
    };
}

test('P6-1 & P6-2: map event modal shows only 准备中/前往 (no choices/custom), commits prepared turn on 前往, and settle choice resolves locally with outcome modal', async () => {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost();
    win.AutoCardUpdaterAPI = api;
    const fakeIgsUi = createFakeIgsUi();
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: win,
        igsUi: fakeIgsUi,
        indexedDB: null,
        logicalSource,
        survivalConfig: getConfig(),
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        autoEnterSurvivalUi: false,
        startupDelayMs: 60000,
        eventPregenDelayMs: 60000,
    });

    try {
        await igs.openCampMain({ tab: 'build' });
        await new Promise((r) => setTimeout(r, 20));
        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 点击地图事件标记 -> 弹出弹窗，首段未就绪显示「准备中」不可点，无选项列表也无自定义输入框
        const pin = campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6_gate"]');
        assert.ok(pin, 'map event pin exists');
        pin.click();
        await new Promise((r) => setTimeout(r, 30));

        assert.equal(campEl.querySelector('[data-camp-event-choices="1"]'), null, 'event modal must NOT render choices');
        assert.equal(campEl.querySelector('[data-camp-event-custom-input="1"]'), null, 'event modal must NOT render custom input');
        const btnPending = campEl.querySelector('[data-camp-action="trigger-special-event"]');
        assert.ok(btnPending, 'trigger button exists');
        assert.equal(btnPending.disabled, true, 'trigger button is disabled while segment 1 is preparing');
        assert.equal(btnPending.textContent.trim(), '准备中');

        // 核对后台预生成调用参数：previewOnly: true + dbAssist:{plot:false,hybridRecall:false} + turnPrompts
        assert.equal(api.concurrentCalls.length, 1, 'pregeneration submitted via submitZeroLayerConcurrent');
        assert.equal(api.concurrentCalls[0].opts.previewOnly, true);
        assert.deepEqual(api.concurrentCalls[0].opts.dbAssist, { plot: false, hybridRecall: false });
        assert.ok(Array.isArray(api.concurrentCalls[0].opts.turnPrompts) && api.concurrentCalls[0].opts.turnPrompts.length > 0);
        // 后台预生成阶段未锁定主角
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false);

        // 预生成完成 -> 弹窗按钮自动切为「前往」且可点击
        api.concurrentCalls[0].resolve([
            '[igs-scene:东门铁丝网|夜晚|微风]',
            '[igs-char:林野|警惕|有人在铁网外敲铁管。]',
            '[surv:event-choices|东门铁网异响|铁网异响|advance::摸近盘问::靠近铁网查探对方来历::我端起手电靠近铁网低声喝问|settle::隔网安抚并收尾::稳住对方情绪并清点外围::你隔着铁网喊话稳住来者，查清只是迷路拾荒者。::士气+3]',
        ].join('\n'));
        await new Promise((r) => setTimeout(r, 40));

        const btnReady = campEl.querySelector('[data-camp-action="trigger-special-event"]');
        assert.equal(btnReady.disabled, false, 'button becomes enabled once segment 1 is ready');
        assert.equal(btnReady.textContent.trim(), '前往');

        // 点击「前往」 -> commitZeroLayerPreparedTurn 接入并打开阅读器 + 挂载末页停靠栏
        btnReady.click();
        await new Promise((r) => setTimeout(r, 60));

        assert.equal(api.commitCalls.length, 1, '前往 commits prepared turn via commitZeroLayerPreparedTurn');
        assert.equal(fakeIgsUi.openedReaders.length, 1, 'reader opens on committed turn');
        assert.equal(fakeIgsUi.openedReaders[0].messageId, 2);
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true, 'protagonist locked while viewing segment 1');

        const dockSlot = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        assert.ok(dockSlot, 'event dock mounted inside #igs-overlay');
        const advBtn = dockSlot.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="advance"]');
        const settleBtn = dockSlot.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="settle"]');
        const customInput = dockSlot.querySelector('[data-sh-event-custom="1"]');
        assert.ok(advBtn, 'advance choice rendered in dock');
        assert.ok(settleBtn, 'settle choice rendered in dock');
        assert.ok(customInput, 'custom input rendered in dock');

        // 点击 settle 选项 -> 0 AI 调用本地结算 → 解锁主角 → 回据点弹结果弹窗
        settleBtn.click();
        await new Promise((r) => setTimeout(r, 80));

        assert.equal(api.concurrentCalls.length, 1, 'settle choice must NOT call LLM again');
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false, 'protagonist unlocked after settle');
        assert.equal(igs.segmentRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.RESOLVED);
        const outcomeModal = campEl.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(outcomeModal, 'outcome modal pops up in camp panel after settle');
        assert.match(outcomeModal.textContent, /东门铁网异响/);
    } finally {
        await igs.shutdown();
        dom.window.close();
    }
});

test('P6-3 & P6-4: advance + custom action enter processing with HUD status, continue-watching marker, and conclusion 结束 button resolves with outcome modal', async () => {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost();
    win.AutoCardUpdaterAPI = api;
    const fakeIgsUi = createFakeIgsUi();
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: win,
        igsUi: fakeIgsUi,
        indexedDB: null,
        logicalSource,
        survivalConfig: getConfig(),
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        autoEnterSurvivalUi: false,
        startupDelayMs: 60000,
        eventPregenDelayMs: 60000,
    });

    try {
        await igs.openCampMain({ tab: 'build' });
        const pregenP = igs.pregenerateImmersiveCampEvent({
            linkedEvent: { id: 'ev_p6_gate', title: '东门铁网异响', badgeLabel: '铁网异响' },
        });
        await new Promise((r) => setTimeout(r, 20));
        api.concurrentCalls[0].resolve([
            '[igs-scene:东门铁丝网|夜晚|微风]',
            '铁丝网外传来脚步声。',
            '[surv:event-choices|东门铁网异响|铁网异响|advance::摸近盘问::靠近铁网查探来历::我靠近铁网喝问来者身份|settle::当场收尾::稳妥收场::风波很快平息。::士气+1]',
        ].join('\n'));
        await pregenP;

        await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
        await new Promise((r) => setTimeout(r, 30));

        // 1. 点击 advance 选项 -> 回据点，进入 processing，HUD/地图显示「主角正在进行：<摘要>」
        const dockSlot = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        const advBtn = dockSlot.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="advance"]');
        advBtn.click();
        await new Promise((r) => setTimeout(r, 40));

        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.equal(campEl.getAttribute('data-open'), '1', 'camp panel opens during processing');
        const procBar = campEl.querySelector('[data-camp-event-status-bar="processing"]');
        assert.ok(procBar, 'HUD status bar shows processing state');
        assert.match(procBar.textContent, /主角正在进行：摸近盘问/);
        assert.equal(api.concurrentCalls.length, 2, 'advance triggers background segment 2 generation');

        // 2. 第 2 段生成完成（仍含选项） -> 地图与 HUD 显示「继续观看」
        api.concurrentCalls[1].resolve([
            '[igs-scene:东门外|夜晚|微风]',
            '来者举起双手，掏出一枚旧徽章。',
            '[surv:event-choices|东门铁网异响|铁网异响|advance::追问徽章来源::查清旧徽章来历::我举灯细看徽章并追问来历|settle::放行入营::收留对方::你打开铁门收留了对方。::士气+2]',
        ].join('\n'));
        await new Promise((r) => setTimeout(r, 50));

        const readyBar = campEl.querySelector('[data-camp-event-status-bar="segment-ready"]');
        assert.ok(readyBar, 'HUD status bar transitions to segment-ready');
        const continueBtn = readyBar.querySelector('[data-camp-action="open-immersive-event"]');
        assert.ok(continueBtn, '继续观看 button rendered');
        assert.match(continueBtn.textContent, /继续观看/);
        const mapBubble = campEl.querySelector('.igs-iso-event-bubble[data-event-id="ev_p6_gate"]');
        assert.match(mapBubble?.textContent || '', /继续观看/);

        // 3. 点「继续观看」 -> commit 第 2 段并打开阅读器 -> 提交自定义行动
        continueBtn.click();
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(api.commitCalls.length, 2, '继续观看 commits segment 2');
        assert.equal(fakeIgsUi.openedReaders[fakeIgsUi.openedReaders.length - 1].messageId, 3);

        const dockSlot2 = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        const customInput = dockSlot2.querySelector('[data-sh-event-custom="1"]');
        customInput.value = '我收下徽章并让他站在灯下说出接头暗号';
        dockSlot2.querySelector('[data-sh-action="submit-event-custom"]').click();
        await new Promise((r) => setTimeout(r, 40));

        assert.equal(api.concurrentCalls.length, 3, 'custom action triggers background segment 3 generation');
        const procBar2 = campEl.querySelector('[data-camp-event-status-bar="processing"]');
        assert.ok(procBar2, 'custom action enters processing state');
        assert.match(procBar2.textContent, /主角正在进行：我收下徽章/);

        // 4. 第 3 段输出结案标签 [surv:event-resolve|...] -> 继续观看 -> 末页显示「结束」-> 弹结果并解锁主角
        api.concurrentCalls[2].resolve([
            '[igs-scene:东门铁丝网|夜晚|微风]',
            '[igs-char:林野|冷静|暗号对上了，是隔壁哨站派来的联络员。]',
            '[surv:morale|+4|确认友军联络]',
            '[surv:event-resolve|ev_p6_gate|核实联络员身份并安全接应入营]',
        ].join('\n'));
        await new Promise((r) => setTimeout(r, 50));

        const continueBtn3 = campEl.querySelector('[data-camp-event-status-bar="segment-ready"] [data-camp-action="open-immersive-event"]');
        assert.ok(continueBtn3, 'conclusion segment ready shows 继续观看');
        continueBtn3.click();
        await new Promise((r) => setTimeout(r, 60));

        const dockSlot3 = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        const endBtn = dockSlot3.querySelector('[data-sh-action="confirm-event-outcome"]');
        assert.ok(endBtn, 'conclusion segment dock shows confirm button');
        assert.equal(endBtn.textContent.trim(), '结束');
        endBtn.click();
        await new Promise((r) => setTimeout(r, 80));

        assert.equal(igs.segmentRunner.isProtagonistLocked(), false, 'protagonist unlocked after clicking 结束');
        assert.equal(igs.segmentRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.RESOLVED);
        const outcomeModal = campEl.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(outcomeModal, 'outcome modal pops up after clicking 结束');
        assert.match(outcomeModal.textContent, /核实联络员身份/);
    } finally {
        await igs.shutdown();
        dom.window.close();
    }
});

test('P6-5: failed (no auto-retry) and force-resolve-pending expose visible retry / forceResolve / abandon exits that unlock protagonist', async () => {
    // Part A: failed 状态（不自动重发）提供「重试」「强制结案」「放弃」，强制结案与放弃均可解锁
    {
        const { dom, win } = createFakeReaderDom();
        const api = createMockHost();
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const igs = bootstrapIGS({
            global: win,
            igsUi: fakeIgsUi,
            indexedDB: null,
            logicalSource,
            survivalConfig: getConfig(),
            autoAttachExplorationPill: false,
            autoAttachCampLauncher: false,
            autoEnterSurvivalUi: false,
            startupDelayMs: 60000,
            eventPregenDelayMs: 60000,
        });

        try {
            await igs.openCampMain({ tab: 'build' });
            const p1 = igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_p6_gate', title: '东门铁网异响' } });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('开篇正文[surv:event-choices|东门铁网异响|铁网异响|advance::追查::追查::我追出去看|settle::收尾::收尾::平息。::士气+1]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');

            // 推进第 2 段并模拟失败
            const advBtn = win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`);
            advBtn.click();
            await new Promise((r) => setTimeout(r, 30));
            api.concurrentCalls[1].fail('llm-timeout', '模型请求超时');
            await new Promise((r) => setTimeout(r, 50));

            // 失败绝不自动重发
            assert.equal(api.concurrentCalls.length, 2, 'must NOT auto-retry on failure');
            assert.equal(igs.segmentRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.FAILED);
            assert.equal(igs.segmentRunner.isProtagonistLocked(), true, 'protagonist locked while engaged event is failed');

            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const failedBar = campEl.querySelector('[data-camp-event-status-bar="failed"]');
            assert.ok(failedBar, 'failed status bar is visible');
            const retryBtn = failedBar.querySelector('[data-camp-action="retry-immersive-event"]');
            const forceBtn = failedBar.querySelector('[data-camp-action="force-resolve-immersive-event"]');
            const abandonBtn = failedBar.querySelector('[data-camp-action="abandon-immersive-event"]');
            assert.ok(retryBtn && forceBtn && abandonBtn, 'all 3 exits (重试 / 强制结案 / 放弃) must be visible');

            // 显式点击「重试」才发第 3 次请求
            retryBtn.click();
            await new Promise((r) => setTimeout(r, 30));
            assert.equal(api.concurrentCalls.length, 3, 'explicit retry button sends new generation request');
            api.concurrentCalls[2].fail('llm-timeout-2', '再次超时');
            await new Promise((r) => setTimeout(r, 50));

            // 点击「放弃」立即解除主角锁
            const abandonBtn2 = campEl.querySelector('[data-camp-event-status-bar="failed"] [data-camp-action="abandon-immersive-event"]');
            abandonBtn2.click();
            await new Promise((r) => setTimeout(r, 40));
            assert.equal(igs.segmentRunner.isProtagonistLocked(), false, 'abandon clears record and unlocks protagonist');
            assert.equal(igs.segmentRunner.getState('ev_p6_gate'), null);
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }

    // Part B: force-resolve-pending 状态（达到段数上限未结案）提供可见「强制结案」「放弃」出口并解锁主角
    {
        const { dom, win } = createFakeReaderDom();
        const api = createMockHost();
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        // 使用 maxSegmentsByKind: { 'camp-event': 2 } 快速验证到达段数上限进入 force-resolve-pending
        const customRunner = createImmersiveSegmentRunner({
            maxSegmentsByKind: { 'camp-event': 2, expedition: 10 },
            submitSegment: async ({ playerText }) => {
                const res = await api.submitZeroLayerConcurrent(playerText, { previewOnly: true });
                return res;
            },
            commitSegment: async ({ input, body, markerId }) => api.commitZeroLayerPreparedTurn({ input, body, markerId }),
        });

        const igs = bootstrapIGS({
            global: win,
            igsUi: fakeIgsUi,
            indexedDB: null,
            logicalSource,
            segmentRunner: customRunner,
            survivalConfig: getConfig(),
            autoAttachExplorationPill: false,
            autoAttachCampLauncher: false,
            autoEnterSurvivalUi: false,
            startupDelayMs: 60000,
            eventPregenDelayMs: 60000,
        });

        try {
            await igs.openCampMain({ tab: 'build' });
            const p1 = igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_p6_gate', title: '东门铁网异响' } });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('第1段[surv:event-choices|东门铁网异响|铁网异响|advance::继续追查::追查::我继续追查|settle::收尾::收尾::收尾。::士气+1]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');

            // 推进至上限第 2/2 段，模型未输出 [surv:event-resolve] -> 进入 force-resolve-pending
            win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
            await new Promise((r) => setTimeout(r, 30));
            api.concurrentCalls[1].resolve('第2段仍未结案[surv:event-choices|东门铁网异响|铁网异响|advance::还要追::还要追::还要追]');
            await new Promise((r) => setTimeout(r, 50));

            assert.equal(customRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.FORCE_RESOLVE_PENDING);
            assert.equal(customRunner.isProtagonistLocked(), true);

            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const frBar = campEl.querySelector('[data-camp-event-status-bar="force-resolve-pending"]');
            assert.ok(frBar, 'force-resolve-pending status bar is visible');
            const forceBtn = frBar.querySelector('[data-camp-action="force-resolve-immersive-event"]');
            const abandonBtn = frBar.querySelector('[data-camp-action="abandon-immersive-event"]');
            assert.ok(forceBtn && abandonBtn, 'force-resolve and abandon buttons are visible');

            // 点击「强制结案」-> 解除主角锁定并弹出结果弹窗
            forceBtn.click();
            await new Promise((r) => setTimeout(r, 60));

            assert.equal(customRunner.isProtagonistLocked(), false, 'forceResolve unlocks protagonist');
            assert.equal(customRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.RESOLVED);
            const outcomeModal = campEl.querySelector('[data-camp-event-outcome-modal="1"]');
            assert.ok(outcomeModal, 'outcome modal pops up after forceResolve');
            assert.match(outcomeModal.textContent, /强制结案/);
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }
});

test('P6-6: protagonist lock covers segment-ready and blocks reader native input, led expedition depart, and opening another event while allowing delegated crew ops and 继续观看', async () => {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost({ secondEventId: 'ev_p6_well' });
    win.AutoCardUpdaterAPI = api;
    const fakeIgsUi = createFakeIgsUi();
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();

    const igs = bootstrapIGS({
        global: win,
        igsUi: fakeIgsUi,
        indexedDB: null,
        logicalSource,
        survivalConfig: getConfig(),
        autoAttachExplorationPill: false,
        autoAttachCampLauncher: false,
        autoEnterSurvivalUi: false,
        startupDelayMs: 60000,
        eventPregenDelayMs: 60000,
    });

    try {
        await igs.openCampMain({ tab: 'build' });
        // 预生成两个事件
        const p1 = igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_p6_gate', title: '东门铁网异响' } });
        const p2 = igs.pregenerateImmersiveCampEvent({ linkedEvent: { id: 'ev_p6_well', title: '水井滤网堵塞' } });
        await new Promise((r) => setTimeout(r, 20));
        api.concurrentCalls[0].resolve('事件1开篇[surv:event-choices|东门铁网异响|铁网异响|advance::追查::追查::我追出去看|settle::收尾::收尾::收尾。::士气+1]');
        api.concurrentCalls[1].resolve('事件2开篇[surv:event-choices|水井滤网堵塞|滤网堵塞|settle::清理::清理::清理完毕。::净水+2]');
        await Promise.all([p1, p2]);

        // 进入事件 1 并推进至第 2 段 segment-ready（待继续观看态）
        await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
        win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
        await new Promise((r) => setTimeout(r, 30));
        api.concurrentCalls[2].resolve('事件1第2段[surv:event-choices|东门铁网异响|铁网异响|settle::收尾::收尾::收尾。::士气+2]');
        await new Promise((r) => setTimeout(r, 50));

        assert.equal(igs.segmentRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.SEGMENT_READY);
        assert.equal(igs.segmentRunner.getState('ev_p6_gate')?.engaged, true);

        // 1. getProtagonistBusyLock 在 segment-ready 态必须锁定
        const view = await igs.replayCampWithDrafts();
        const lock = igs.campPanel.getProtagonistBusyLock(view.preview);
        assert.ok(lock, 'getProtagonistBusyLock must lock during segment-ready');
        assert.equal(lock.kind, 'immersive-event');
        assert.equal(lock.phase, 'segment-ready');
        assert.equal(lock.eventId, 'ev_p6_gate');

        // 2. 锁检查 1：阅读器原生输入被拦截
        const nativeRes = await igs.submitReaderInput('我想去仓库转转');
        assert.equal(nativeRes.ok, false);
        assert.equal(nativeRes.reason, 'protagonist-locked-by-event');
        assert.equal(api.nativeInputCalls.length, 0, 'blocked native input must NOT hit zero-layer');

        // 3. 锁检查 2：亲征出发被拦截（expeditionPanel 与 campPanel），而小队代行照常
        await igs.expeditionPanel.open();
        const expEl = win.document.getElementById(EXPEDITION_PANEL_ROOT_ID);
        const ledBtn = expEl.querySelector('[data-exp-action="depart-led"]');
        const delegatedBtn = expEl.querySelector('[data-exp-action="depart-delegated"]');
        assert.ok(ledBtn, 'depart-led button exists');
        assert.equal(ledBtn.disabled, true, 'depart-led must be disabled while protagonist locked');
        assert.ok(delegatedBtn && !delegatedBtn.disabled, 'depart-delegated remains enabled for other members');
        const ledDispatchRes = await igs.expeditionPanel.dispatchExpedition(ledBtn.getAttribute('data-dest-id'), { mode: 'led' });
        assert.equal(ledDispatchRes.ok, false);
        assert.equal(ledDispatchRes.reason, 'protagonist-locked');
        igs.expeditionPanel.close();

        // 4. 锁检查 3：新事件「前往」被拦截
        const openOtherRes = await igs.openImmersiveCampEvent('opening', 'ev_p6_well');
        assert.equal(openOtherRes.ok, false);
        assert.equal(openOtherRes.reason, 'protagonist-locked');
        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
        campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6_well"]')?.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(campEl.querySelector('[data-camp-event-modal="1"][data-event-id="ev_p6_well"]'), null, 'clicking another event pin is blocked while locked');

        // 5. 期间「继续观看」当前事件仍然允许
        const continueRes = await igs.openImmersiveCampEvent('continue', 'ev_p6_gate');
        assert.notEqual(continueRes?.ok, false, '继续观看 for the locked event must be allowed');
    } finally {
        await igs.shutdown();
        dom.window.close();
    }
});

test('P6-7: camp-panel story archive classifies led expedition via isLedExpeditionStoryEntry (brief marker + legacy prefix) and camp events via body tags + legacy prefix', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const cfg = getConfig();
    const expBlock = formatTurnBlock({
        batchId: 'b_exp_new',
        ops: [],
        brief: '【外部探险独立上下文】目标：旧诊所',
    });
    const turns = [
        {
            ordinal: 1,
            input: '开局',
            body: '[igs-scene:废土公路|清晨]启程。',
        },
        {
            ordinal: 2,
            input: `我带人撬开配电室后门。\n${expBlock.block}`,
            body: '[igs-scene:旧诊所|上午]发现物资箱。',
        },
        {
            ordinal: 3,
            input: '[主角带队探险] 沿旧国道侦察',
            body: '[igs-scene:旧国道|下午]老档格式带队探险。',
        },
        {
            ordinal: 4,
            input: '我前往查看「避难所」发生的「铁网异响」。',
            body: '[igs-scene:东门|夜晚]有人在敲铁网。[surv:event-choices|铁网异响|铁网异响|settle::收尾::收尾::完毕::士气+1]',
        },
        {
            ordinal: 5,
            input: '我核实对方暗号后放行。',
            body: '[igs-scene:东门|夜晚]风波落定。[surv:event-resolve|ev_1|核实身份]',
        },
        {
            ordinal: 6,
            input: '[营地事件·旧档] 处理水井问题',
            body: '[igs-scene:水井|正午]旧档事件正文。',
        },
        {
            ordinal: 7,
            input: '玩家口头提到【外部探险独立上下文】但并非探险回合',
            body: '[igs-scene:火塘旁|傍晚]营内日常交谈。',
        },
    ];

    const fakeView = {
        ok: true,
        config: cfg,
        preview: {
            started: true,
            clock: { day: 3, slot: 1, slotName: '上午' },
            camp: { established: true, name: '灰脊哨所', morale: 65, defense: 12, resources: { food: 10, water: 10, wood: 10, scrap: 10 }, lots: {} },
            survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member', roleTitle: '营长' } } },
            events: { byId: {} },
            expeditions: { byId: {} },
            chronicles: [],
        },
        authoritative: null,
        snapshot: { status: 'published', turns },
        pendingItems: [],
    };
    fakeView.authoritative = fakeView.preview;

    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => fakeView,
        onOpenReader: () => {},
    });
    try {
        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        root.querySelector('[data-camp-action="open-story-archive"]')?.click();
        await new Promise((r) => setTimeout(r, 20));

        const items = [...root.querySelectorAll('.igs-story-chapter-item')];
        const tagByOrdinal = new Map();
        for (const item of items) {
            const ord = Number(item.getAttribute('data-turn-ordinal'));
            const tag = item.querySelector('.igs-camp-tag')?.textContent?.trim() || '';
            tagByOrdinal.set(ord, tag);
        }

        assert.equal(tagByOrdinal.get(1), '序幕启程');
        assert.equal(tagByOrdinal.get(2), '带队探险', 'new brief marker 【外部探险独立上下文】 classifies as 带队探险');
        assert.equal(tagByOrdinal.get(3), '带队探险', 'legacy [主角带队探险 prefix still classifies as 带队探险');
        assert.equal(tagByOrdinal.get(4), '营地事件', 'body [surv:event-choices| classifies as 营地事件');
        assert.equal(tagByOrdinal.get(5), '营地事件', 'body [surv:event-resolve| classifies as 营地事件');
        assert.equal(tagByOrdinal.get(6), '营地事件', 'legacy camp event input prefix still classifies as 营地事件');
        assert.equal(tagByOrdinal.get(7), '主线剧情', 'plain player text mentioning marker without brief does NOT misclassify as 带队探险');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});
