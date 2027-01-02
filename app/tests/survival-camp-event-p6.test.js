import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { MEMORY_RECALL_COUNT } from '../src/survival/camp-chronicles.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { formatTurnBlock, parseTurnBlock } from '../src/survival/turn-journal/block.js';
import { createImmersiveSegmentRunner, SEGMENT_PHASES } from '../src/survival/immersive-segment-runner.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { IGS_EVENT_DOCK_SLOT_ID, IGS_HUD_ROOT_ID } from '../src/visual/survival/survival-igs-hud.js';
import { EXPEDITION_PANEL_ROOT_ID } from '../src/visual/survival/expedition-panel.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';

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
                { id: 'guard', label: '加派哨兵', desc: '安排两人轮流值守。', outcomeText: '门岗恢复秩序。', cost: {}, effects: { morale: 2 } },
                { id: 'wire', label: '加固围网', desc: '用铁丝绑紧松动的围网。', outcomeText: '围网不再晃动。', cost: { scrap: 1 }, effects: { morale: 1 } },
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
        pushProgressToMetadata() {},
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

function startLegacyGate(igs, { id, title, badgeLabel }, pregenerate = false) {
    return igs.segmentRunner.start('camp-event', id, {
        title, badgeLabel, pregenerate, playerText: '走近查看', meta: { linkedEventId: id },
    });
}

async function encodeGate({ user }) {
    const { choices } = JSON.parse(user);
    return JSON.stringify((choices || [null]).map((_, i) => ({ effects: { morale: i + 1 } })));
}

test('D3: 直接出泡，窗内自定义先生成再编码，点击可进入才发布正文，末页预设本地结算', async t => {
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
    });

    try {
        await igs.openCampMain({ tab: 'build' });
        await new Promise((r) => setTimeout(r, 20));
        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
        const pin = () => campEl.querySelector('.igs-iso-event-bubble[data-event-id="ev_p6_gate"]');
        assert.ok(pin());
        assert.ok(campEl.querySelector('[data-camp-pending-event-alert]'));
        assert.equal(api.concurrentCalls.length, 0);
        pin().click();
        assert.equal(campEl.querySelectorAll('[data-camp-event-choices] button').length, 3);
        const input = campEl.querySelector('[data-camp-event-custom-input]');
        input.value = '我端起手电靠近铁网低声喝问';
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false);
        const encoded = Promise.withResolvers();
        const request = t.mock.method(igs.secondaryLlm, 'request', () => encoded.promise);
        campEl.querySelector('[data-camp-action="resolve-special-event-custom"]').click();
        await waitForGate(() => api.concurrentCalls.length);
        assert.equal(pin().disabled, true);
        assert.equal(campEl.querySelector('[data-camp-event-modal]'), null);
        assert.equal(api.concurrentCalls.length, 1);
        assert.equal(api.concurrentCalls[0].opts.previewOnly, true);
        assert.deepEqual(api.concurrentCalls[0].opts.dbAssist, { plot: false, hybridRecall: true, hybridRecallCount: MEMORY_RECALL_COUNT });
        assert.ok(api.concurrentCalls[0].opts.turnPrompts.some(p => p.content.includes('自定义行动首段')));
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true);
        const before = (await igs.replayCampWithDrafts()).preview.camp.morale;
        api.concurrentCalls[0].resolve('[surv:morale|+2|发现线索]' + gateOpening.replace('修好了东门。', '修好了东门。[surv:morale|+5|误写]'));
        await waitForGate(() => request.mock.callCount());
        assert.equal(igs.segmentRunner.getState('ev_p6_gate').phase, 'encoding');
        assert.equal(pin().querySelector('.igs-iso-event-label').textContent, '正忙');
        assert.equal(api.commitCalls.length, 0);
        encoded.resolve(await encodeGate(request.mock.calls[0].arguments[0]));
        await waitForGate(() => !pin().disabled);
        const btnReady = pin();
        assert.equal(btnReady.disabled, false);
        assert.equal(btnReady.querySelector('.igs-iso-event-label').textContent, '可进入');

        // 点击「前往」 -> commitZeroLayerPreparedTurn 接入并打开阅读器 + 挂载 Galgame 全宽选项栏（不显示独立自定义框与 1/6 段）
        btnReady.click();
        await new Promise((r) => setTimeout(r, 60));

        assert.equal(api.commitCalls.length, 1, '前往 commits prepared turn via commitZeroLayerPreparedTurn');
        assert.equal(fakeIgsUi.openedReaders.length, 1, 'reader opens on committed turn');
        assert.equal(fakeIgsUi.openedReaders[0].messageId, 2);
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true, 'protagonist locked while viewing segment 1');

        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
        const dockSlot = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        assert.equal((await igs.replayCampWithDrafts()).preview.camp.morale, before + 2);
        assert.ok(dockSlot, 'event dock mounted inside #igs-overlay');
        assert.equal(dockSlot.getAttribute('data-layout'), 'galgame', 'event choices render in full-width Galgame layout');
        const advBtn = dockSlot.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="advance"]');
        const settleBtn = dockSlot.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="settle"]');
        assert.equal(advBtn, null);
        assert.equal(dockSlot.querySelectorAll('[data-choice-type="settle"]').length, 3);
        assert.ok(settleBtn, 'settle choice rendered in dock');
        assert.equal(dockSlot.querySelector('[data-sh-event-custom="1"]'), null, 'no duplicate custom input inside Galgame dock (uses bottom native input)');
        assert.doesNotMatch(dockSlot.textContent || '', /第\s*\d+\/\d+\s*段/, 'must not show 第 X/Y 段 annotation');

        // 点击 settle 选项 -> 0 AI 调用本地结算 → 解锁主角 → 回据点弹结果弹窗
        settleBtn.click();
        await new Promise((r) => setTimeout(r, 80));

        assert.equal((await igs.replayCampWithDrafts()).preview.camp.morale, before + 3);
        assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), ['event-settlement']);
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

test('P6-3 & P6-4: advance + custom action enter processing with HUD status, continue-watching marker, and conclusion 结束 button resolves with outcome modal', async t => {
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
    });

    try {
        await igs.openCampMain({ tab: 'build' });
        const pregenP = startLegacyGate(igs, { id: 'ev_p6_gate', title: '东门铁网异响', badgeLabel: '铁网异响' });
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
        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
        const dockSlot = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        const advBtn = dockSlot.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="advance"]');
        assert.ok(advBtn);
        igs.secondaryLlm.request = encodeGate;
        const close = t.mock.method(fakeIgsUi, 'closeReader');
        const second = igs.submitReaderInput('我靠近铁网喝问来者身份');
        await waitForGate(() => api.concurrentCalls.length === 2 && igs.campPanel.getState().open);
        await t.test('事件转后台回营不触发欢迎页', () => {
            assert.equal(close.mock.calls.at(-1)?.arguments[0]?.silent, true);
            assert.equal(close.mock.calls.at(-1)?.arguments[0]?.keepFullscreen, true);
        });

        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.equal(campEl.getAttribute('data-open'), '1', 'camp panel opens during processing');
        const procBar = campEl.querySelector('[data-camp-event-status-bar="processing"]');
        assert.ok(procBar, 'HUD status bar shows processing state');
        assert.equal(procBar.querySelector('strong').textContent, '东门铁网异响');
        assert.equal(procBar.querySelector('em').textContent, '正忙');
        assert.equal(api.concurrentCalls.length, 2, 'advance triggers background segment 2 generation');
        const segmentPrompts = api.concurrentCalls[1].opts.turnPrompts;
        assert.deepEqual(segmentPrompts.filter(p => p.position === 'input').map(p => p.id), ['igs-survival-format-input']);
        assert.ok(segmentPrompts.some(p => p.id === 'igs-survival-event-segment-guide' && p.position === 'system'));

        // 2. 第 2 段生成完成（仍含选项） -> 地图与 HUD 显示「进行中」
        api.concurrentCalls[1].resolve([
            '[igs-scene:东门外|夜晚|微风]',
            '来者举起双手，掏出一枚旧徽章。',
            '[surv:event-choices|东门铁网异响|铁网异响|settle::交给岗哨::查清旧徽章来历::岗哨接手盘问。|settle::放行入营::收留对方::你打开铁门收留了对方。|settle::谢绝::请他离开::对方退往暗处。]',
        ].join('\n'));
        await new Promise((r) => setTimeout(r, 50));

        assert.equal((await second).ok, true);
        const readyBar = campEl.querySelector('[data-camp-event-status-bar="segment-ready"]');
        assert.ok(readyBar, 'HUD status bar transitions to segment-ready');
        const continueBtn = readyBar.querySelector('[data-camp-action="open-immersive-event"]');
        assert.ok(continueBtn, '前往按钮已显示');
        assert.equal(continueBtn.querySelector('em').textContent, '可进入');
        const mapBubble = campEl.querySelector('.igs-iso-event-bubble[data-event-id="ev_p6_gate"]');
        assert.equal(mapBubble.querySelector('.igs-iso-event-label').textContent, '可进入');

        // 3. 点「前往」 -> commit 第 2 段并打开阅读器 -> 直接通过底部原生输入框提交自定义行动
        continueBtn.click();
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(api.commitCalls.length, 2, '前往提交第 2 段');
        assert.equal(fakeIgsUi.openedReaders[fakeIgsUi.openedReaders.length - 1].messageId, 3);

        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 3 });
        const custom = igs.submitReaderInput('我收下徽章并让他站在灯下说出接头暗号');
        await new Promise((r) => setTimeout(r, 40));

        assert.equal(api.concurrentCalls.length, 3, 'custom action triggers background segment 3 generation');
        const procBar2 = campEl.querySelector('[data-camp-event-status-bar="processing"]');
        assert.ok(procBar2, 'custom action enters processing state');
        assert.equal(procBar2.querySelector('strong').textContent, '东门铁网异响');
        assert.equal(procBar2.querySelector('em').textContent, '正忙');

        // 4. 第 3 段输出结案标签 [surv:event-resolve|...] -> 继续观看 -> 末页显示「返回营地」-> 弹结果并解锁主角
        api.concurrentCalls[2].resolve([
            '[igs-scene:东门铁丝网|夜晚|微风]',
            '[igs-char:林野|冷静|暗号对上了，是隔壁哨站派来的联络员。]',
            '[surv:morale|+4|确认友军联络]',
            '[surv:event-resolve|ev_p6_gate|核实联络员身份并安全接应入营]',
        ].join('\n'));
        const customRes = await custom;
        assert.equal(customRes.routed, 'event-custom');
        await new Promise((r) => setTimeout(r, 50));
        const continueBtn3 = campEl.querySelector('[data-camp-event-status-bar="segment-ready"]');
        assert.equal(continueBtn3.querySelector('em').textContent, '可进入');
        assert.equal(continueBtn3.querySelector('button').dataset.campAction, 'open-immersive-event');
        continueBtn3.querySelector('button').click();
        await new Promise((r) => setTimeout(r, 60));

        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 4 });
        const dockSlot3 = win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID);
        const endBtn = dockSlot3.querySelector('[data-sh-action="confirm-event-outcome"]');
        assert.ok(endBtn, 'conclusion segment dock shows confirm button');
        assert.equal(endBtn.textContent.trim(), '返回营地');
        close.mock.resetCalls();
        endBtn.click();
        await new Promise((r) => setTimeout(r, 80));
        await t.test('事件结束静默关闭阅读器，不触发欢迎页', () => {
            assert.equal(close.mock.calls.at(-1)?.arguments[0]?.silent, true);
            assert.equal(close.mock.calls.at(-1)?.arguments[0]?.keepFullscreen, true);
        });

        assert.equal(igs.segmentRunner.isProtagonistLocked(), false, 'protagonist unlocked after clicking 返回营地');
        assert.equal(igs.segmentRunner.getState('ev_p6_gate')?.phase, SEGMENT_PHASES.RESOLVED);
        const outcomeModal = campEl.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(outcomeModal, 'outcome modal pops up after clicking 返回营地');
        assert.match(outcomeModal.textContent, /核实联络员身份/);
    } finally {
        await igs.shutdown();
        dom.window.close();
    }
});

// 旧存档仍可手工强制结案或放弃；新段落不再产生这个阶段。
function restorePendingLegacyConclusion(runner, storage, id) {
    const key = runner.getStorageKey();
    const envelope = JSON.parse(storage.getItem(key));
    const rec = envelope.records[id];
    rec.phase = SEGMENT_PHASES.FORCE_RESOLVE_PENDING;
    rec.choices = [];
    rec.forceResolveRequired = true;
    rec.forceResolveDiagnostic = { code: 'conclusion-without-resolution', message: '旧结案段缺少标签' };
    storage.setItem(key, JSON.stringify(envelope));
    assert.equal(runner.load().ok, true);
}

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
        });

        try {
            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6_gate', title: '东门铁网异响' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('开篇正文[surv:event-choices|东门铁网异响|铁网异响|advance::追查::追查::我追出去看|settle::收尾::收尾::平息。::士气+1]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');

            // 推进第 2 段并模拟失败
            igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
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
            await igs.openCampMain({ tab: 'build' });
            const failedBar = campEl.querySelector('[data-camp-event-status-bar="failed"]');
            assert.ok(failedBar, 'failed status bar is visible');
            const retryBtn = failedBar.querySelector('[data-camp-action="retry-immersive-event"]');
            const forceBtn = failedBar.querySelector('[data-camp-action="force-resolve-immersive-event"]');
            const abandonBtn = failedBar.querySelector('[data-camp-action="abandon-immersive-event"]');
            assert.ok(retryBtn && abandonBtn);
            assert.equal(forceBtn, null, '普通失败不可绕过编码强制落账');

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

    // Part B: force-resolve-pending 状态（收束未结案）提供可见「强制结案」「放弃」出口并解锁主角
    {
        const { dom, win } = createFakeReaderDom();
        const api = createMockHost();
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const customRunner = createImmersiveSegmentRunner({
            storage: win.localStorage,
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
        });

        try {
            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6_gate', title: '东门铁网异响' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('第1段[surv:event-choices|东门铁网异响|铁网异响|advance::继续追查::追查::我继续追查|settle::收尾::收尾::收尾。::士气+1]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');

            igs.survivalIgsHud.setReaderLastPage(true);
            restorePendingLegacyConclusion(customRunner, win.localStorage, 'ev_p6_gate');
            await igs.openCampMain({ tab: 'build' });
            await igs.campPanel.refresh();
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
    });

    try {
        await igs.openCampMain({ tab: 'build' });
        // 预生成两个事件
        const p1 = startLegacyGate(igs, { id: 'ev_p6_gate', title: '东门铁网异响' });
        const p2 = startLegacyGate(igs, { id: 'ev_p6_well', title: '水井滤网堵塞' }, true);
        await new Promise((r) => setTimeout(r, 20));
        api.concurrentCalls[0].resolve('事件1开篇[surv:event-choices|东门铁网异响|铁网异响|advance::追查::追查::我追出去看|settle::收尾::收尾::收尾。::士气+1]');
        api.concurrentCalls[1].resolve('事件2开篇[surv:event-choices|水井滤网堵塞|滤网堵塞|settle::清理::清理::清理完毕。::净水+2]');
        await Promise.all([p1, p2]);

        // 进入事件 1 并推进至第 2 段 segment-ready（待继续观看态）
        await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
        assert.ok(win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`));
        igs.secondaryLlm.request = encodeGate;
        const second = igs.submitReaderInput('我追出去看');
        await waitForGate(() => api.concurrentCalls[2]);
        api.concurrentCalls[2].resolve(gateOpening);
        assert.equal((await second).ok, true);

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

function createP6aConsequenceHost({
    eventId = 'ev_p6a_gate',
    eventTitle = '净水箱渗漏告警',
    eventKind = 'urgent',
    onIgnore = { morale: -4, favorDelta: -6, resources: { water: -2, food: -1 }, note: '无人及时抢修，净水与口粮受损且士气受挫。' },
    npcId = 'm1',
    npcName = '老陶',
    extraTurns = [],
} = {}) {
    const startBlock = formatTurnBlock({
        batchId: 'b_p6a_start',
        ops: [
            {
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'seed_p6a_abandon',
                protagonist: { name: '林野', occupation: '退役工兵' },
            },
            {
                v: 1,
                op: 'event-spawn',
                eventId,
                kind: eventKind,
                title: eventTitle,
                badgeLabel: '净水渗漏',
                summary: '储水接口渗漏，急需检查处理。',
                storyLead: '水箱下方积了一滩水渍，必须尽快决定是否接手。',
                day: 1,
                expiresDay: 3,
                ...(npcId ? { npcId, npcName } : {}),
                onIgnore,
                choices: [
                    {
                        id: 'c_fix_valve',
                        label: '紧固渗漏接口',
                        desc: '临时修补水箱接口。',
                        outcomeText: '你用防水布和铁箍重新紧固了渗漏处。',
                        cost: {},
                        effects: { morale: 2 },
                    },
                ],
            },
        ],
        brief: '第1天，避难所运转中。',
    });
    assert.equal(startBlock.ok, true);

    const turns = [
        {
            turnId: 't-1',
            parentTurnId: null,
            ordinal: 1,
            input: `开局\n${startBlock.block}`,
            body: `[igs-scene:旧砖窑内院|清晨|微风]\n[igs-char:林野|平和|检查营地水箱。]${npcId ? '\n[surv:favor|苏禾|-15|初见疏离]' : ''}`,
            createdAt: 1000,
        },
        ...extraTurns,
    ];
    const listeners = new Set();
    let revision = turns.length;
    const concurrentCalls = [];
    const commitCalls = [];

    const buildSnapshot = () => {
        const head = turns[turns.length - 1];
        return {
            protocolVersion: 1,
            sessionId: 'sess-p6a',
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

    return {
        concurrentCalls,
        commitCalls,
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
                    d.resolve({ ok: true, body: bodyText, sessionId: 'sess-p6a', branchId: 'main' });
                },
                fail(code = 'mock-timeout', message = '模拟超时') {
                    d.resolve({ ok: false, code, reason: code, message });
                },
            };
            concurrentCalls.push(entry);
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
    };
}

function pickConsequenceStateSnapshot(preview, eventId) {
    return {
        morale: preview?.camp?.morale,
        resources: structuredClone(preview?.camp?.resources || {}),
        survivorDims: Object.fromEntries(
            Object.entries(preview?.survivors?.byId || {}).map(([id, s]) => [id, {
                dims: structuredClone(s?.dims || {}),
                wounds: structuredClone(s?.wounds || []),
            }]),
        ),
        event: structuredClone(preview?.events?.byId?.[eventId] || null),
        eventOps: structuredClone(preview?.events?.ops || []),
        pendingBriefLines: structuredClone(preview?.pendingBriefLines || []),
        chronicles: structuredClone(preview?.chronicles || []),
        threat: structuredClone(preview?.threat || null),
    };
}

test('P6a-1: abandon produces identical replay state diff to 不管了 (including preserving committed mid-event segments without refund or extra penalty)', async () => {
    // 场景 A：同一个初始事件（无留守自治介入，直接触发 ignored 后果），分别走「不管了」与「已进入事件后失败放弃」
    const extraSegmentTurn = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '我前往查看净水箱渗漏告警',
        body: '[igs-scene:储水区|上午|阴]\n你先顺手码好散落的木板。[surv:res|wood|+3|顺手抢收干木料]\n[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::拆阀检查::拆开止回阀::我拧开阀门|settle::收尾::收尾::收尾。::士气+1]',
        createdAt: 2000,
    };

    // 分支 1：同样处于第 1 段已提交（t-2 含 wood+3）后的状态，点击「不管了」（ignore-special-event）
    const ignoreResult = await (async () => {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost({ extraTurns: [extraSegmentTurn] });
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
        });

        try {
            const beforeView = await igs.replayCampWithDrafts({ force: true });
            const beforeSnap = pickConsequenceStateSnapshot(beforeView.preview, 'ev_p6a_gate');
            await igs.openCampMain({ tab: 'build' });
            await new Promise((r) => setTimeout(r, 20));
            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const pregenP = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' }, true);
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve(extraSegmentTurn.body);
            await pregenP;
            await new Promise((r) => setTimeout(r, 30));
            campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6a_gate"]').click();
            await new Promise((r) => setTimeout(r, 20));
            campEl.querySelector('[data-camp-action="ignore-special-event"][data-event-id="ev_p6a_gate"]').click();
            await new Promise((r) => setTimeout(r, 50));

            const afterView = await igs.replayCampWithDrafts({ force: true });
            const afterSnap = pickConsequenceStateSnapshot(afterView.preview, 'ev_p6a_gate');
            const bubbleGone = campEl.querySelector('.igs-iso-event-bubble[data-event-id="ev_p6a_gate"]') === null;
            return { beforeSnap, afterSnap, bubbleGone };
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    })();

    // 分支 2：开局后真实走完段 1（commit 段 1 含 wood+3），推进段 2 失败后点击「放弃」
    const abandonResult = await (async () => {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost();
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
        });

        try {
            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve(extraSegmentTurn.body);
            await p1;

            // 前往并接入第 1 段（t-2 写入 wood+3）
            await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
            const beforeView = await igs.replayCampWithDrafts({ force: true });
            const beforeSnap = pickConsequenceStateSnapshot(beforeView.preview, 'ev_p6a_gate');

            // 推进第 2 段并模拟失败
            // 测试阅读器不发翻页通知，首次播放需模拟读至末页，推进后也不再自动返回据点。
            igs.survivalIgsHud.setReaderLastPage(true);
            win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
            await new Promise((r) => setTimeout(r, 30));
            api.concurrentCalls[1].fail('llm-timeout', '模型超时');
            await new Promise((r) => setTimeout(r, 50));

            await igs.openCampMain({ tab: 'build' });
            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            campEl.querySelector('[data-camp-event-status-bar="failed"] [data-camp-action="abandon-immersive-event"]').click();
            await new Promise((r) => setTimeout(r, 60));

            const afterView = await igs.replayCampWithDrafts({ force: true });
            const afterSnap = pickConsequenceStateSnapshot(afterView.preview, 'ev_p6a_gate');
            const bubbleGone = campEl.querySelector('.igs-iso-event-bubble[data-event-id="ev_p6a_gate"]') === null;
            return {
                beforeSnap,
                afterSnap,
                bubbleGone,
                turnsLen: api.turns.length,
                committedBody: api.turns[1]?.body || '',
                locked: igs.segmentRunner.isProtagonistLocked(),
            };
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    })();

    assert.deepEqual(abandonResult.beforeSnap, ignoreResult.beforeSnap, 'pre-settlement state must match');
    assert.deepEqual(abandonResult.afterSnap, ignoreResult.afterSnap, '放弃与不管了 replay 后状态差异必须完全一致（ignored 惩罚路径）');
    assert.equal(abandonResult.afterSnap.event.status, 'ignored');
    assert.equal(abandonResult.afterSnap.morale, abandonResult.beforeSnap.morale - 4, 'morale penalty applied identically');
    assert.equal(abandonResult.afterSnap.resources.water, abandonResult.beforeSnap.resources.water - 2, 'water penalty applied');
    assert.equal(abandonResult.afterSnap.resources.food, abandonResult.beforeSnap.resources.food - 1, 'food penalty applied');
    assert.equal(
        abandonResult.afterSnap.survivorDims.m1.dims.好感,
        abandonResult.beforeSnap.survivorDims.m1.dims.好感 - 6,
        'npc favor penalty applied identically',
    );
    assert.equal(abandonResult.afterSnap.resources.wood, abandonResult.beforeSnap.resources.wood, 'committed segment wood+3 must NOT be refunded');
    assert.equal(abandonResult.turnsLen, 2, 'committed segment turn must remain intact');
    assert.match(abandonResult.committedBody, /\[surv:res\|wood\|\+3\|/);
    assert.equal(abandonResult.bubbleGone, true, 'map event bubble disappears after abandon');
    assert.equal(ignoreResult.bubbleGone, true, 'map event bubble disappears after ignore');
    assert.equal(abandonResult.locked, false, 'protagonist unlocked after abandon');

    // 场景 B：留守同伴可自主接手的紧急事件（npcId: null -> auto-resolved 路径），验证「放弃」与「不管了」replay 后状态差异同样完全一致
    const autoSegTurn = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '我前往查看净水箱渗漏告警',
        body: '[igs-scene:储水区|上午|阴]\n开篇。[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::查阀::查阀::查阀]',
        createdAt: 2000,
    };
    const runAutoBranch = async (mode) => {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost({
            npcId: null,
            npcName: '',
            extraTurns: mode === 'ignore' ? [autoSegTurn] : [],
        });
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
        });
        try {
            await igs.openCampMain({ tab: 'build' });
            if (mode === 'ignore') {
                const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
                const pregenP = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' }, true);
                await new Promise((r) => setTimeout(r, 20));
                api.concurrentCalls[0].resolve(autoSegTurn.body);
                await pregenP;
                await new Promise((r) => setTimeout(r, 30));
                campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6a_gate"]').click();
                await new Promise((r) => setTimeout(r, 20));
                campEl.querySelector('[data-camp-action="ignore-special-event"][data-event-id="ev_p6a_gate"]').click();
                await new Promise((r) => setTimeout(r, 50));
            } else {
                const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
                await new Promise((r) => setTimeout(r, 20));
                api.concurrentCalls[0].resolve(autoSegTurn.body);
                await p1;
                await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
                igs.survivalIgsHud.setReaderLastPage(true);
                win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
                await new Promise((r) => setTimeout(r, 30));
                api.concurrentCalls[1].fail('llm-timeout', '超时');
                await new Promise((r) => setTimeout(r, 40));
                await igs.abandonImmersiveCampEvent('ev_p6a_gate');
            }
            const afterView = await igs.replayCampWithDrafts({ force: true });
            return pickConsequenceStateSnapshot(afterView.preview, 'ev_p6a_gate');
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    };
    const autoIgnoreSnap = await runAutoBranch('ignore');
    const autoAbandonSnap = await runAutoBranch('abandon');
    assert.equal(autoIgnoreSnap.event.status, 'auto-resolved');
    assert.deepEqual(autoAbandonSnap, autoIgnoreSnap, '放弃与不管了在同伴自主处置路径下 replay 后状态差异也必须完全一致');
});

test('P6a-2: abandon in failed, force-resolve-pending (HUD + camp), and processing all settle event-ignore & unlock; late processing result is discarded', async () => {
    // 1. force-resolve-pending：从阅读器 HUD 停靠栏点击「放弃」（data-sh-action="abandon-event"）
    {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost();
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const customRunner = createImmersiveSegmentRunner({
            storage: win.localStorage,
            submitSegment: async ({ playerText, signal }) => api.submitZeroLayerConcurrent(playerText, { previewOnly: true, signal }),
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
        });

        try {
            const beforeView = await igs.replayCampWithDrafts({ force: true });
            const moraleBefore = beforeView.preview.camp.morale;

            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('第1段[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::深入检查::深入检查::我继续检查]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');

            // 载入旧档 force-resolve-pending
            igs.survivalIgsHud.setReaderLastPage(true);
            restorePendingLegacyConclusion(customRunner, win.localStorage, 'ev_p6a_gate');
            await igs.openCampMain({ tab: 'build' });
            await igs.campPanel.refresh();
            assert.equal(customRunner.getState('ev_p6a_gate')?.phase, SEGMENT_PHASES.FORCE_RESOLVE_PENDING);
            // 点「继续观看」进入阅读器并在 HUD 停靠栏点「放弃」
            await igs.openImmersiveCampEvent('continue', 'ev_p6a_gate');
            const hudAbandonBtn = win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="abandon-event"]`);
            assert.ok(hudAbandonBtn, 'HUD force-resolve-pending dock exposes abandon-event button');
            assert.match(hudAbandonBtn.getAttribute('title') || '', /不管了/, 'HUD abandon button explains consequence matches 不管了');
            hudAbandonBtn.click();
            await new Promise((r) => setTimeout(r, 80));

            assert.equal(customRunner.isProtagonistLocked(), false, 'force-resolve-pending abandon unlocks protagonist');
            assert.equal(customRunner.getState('ev_p6a_gate'), null, 'force-resolve-pending abandon clears runner record');
            const afterView = await igs.replayCampWithDrafts({ force: true });
            assert.equal(afterView.preview.events.byId.ev_p6a_gate.status, 'ignored', 'force-resolve-pending abandon settles event-ignore');
            assert.equal(afterView.preview.camp.morale, moraleBefore - 4);
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }

    // 2. processing 状态：点击状态栏「放弃」-> 中止在途生成、结算并解锁；晚到的预生成结果被丢弃，不写回不重锁
    {
        const { dom, win } = createFakeReaderDom();
        const toasts = { error: [], success: [], warning: [], info: [] };
        win.toastr = {
            error: (m) => toasts.error.push(m),
            success: (m) => toasts.success.push(m),
            warning: (m) => toasts.warning.push(m),
            info: (m) => toasts.info.push(m),
        };
        const api = createP6aConsequenceHost();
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
        });

        try {
            const beforeView = await igs.replayCampWithDrafts({ force: true });
            const moraleBefore = beforeView.preview.camp.morale;

            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('第1段[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::拆阀检查::拆阀::我拆阀检查]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');

            // 触发推进进入 processing / generating 在途态
            igs.survivalIgsHud.setReaderLastPage(true);
            win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
            await new Promise((r) => setTimeout(r, 40));

            assert.equal(api.concurrentCalls.length, 2, 'segment 2 generation is in flight');
            assert.equal(igs.segmentRunner.isProtagonistLocked(), true);

            await igs.openCampMain({ tab: 'build' });
            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const procAbandonBtn = campEl.querySelector('[data-camp-event-status-bar="processing"] [data-camp-action="abandon-immersive-event"]');
            assert.ok(procAbandonBtn, 'processing status bar exposes abandon button');
            assert.match(procAbandonBtn.getAttribute('title') || '', /不管了/, 'processing status bar abandon button explains consequence matches 不管了');
            procAbandonBtn.click();
            await new Promise((r) => setTimeout(r, 80));

            assert.equal(api.concurrentCalls[1].opts.signal?.aborted, true, 'in-flight request AbortSignal must be aborted');
            assert.equal(igs.segmentRunner.isProtagonistLocked(), false, 'processing abandon immediately unlocks protagonist');
            assert.equal(igs.segmentRunner.getState('ev_p6a_gate'), null, 'processing abandon clears runner record');
            const afterAbandonView = await igs.replayCampWithDrafts({ force: true });
            assert.equal(afterAbandonView.preview.events.byId.ev_p6a_gate.status, 'ignored', 'processing abandon settles event-ignore');
            assert.equal(afterAbandonView.preview.camp.morale, moraleBefore - 4);

            // 模拟宿主无视 AbortSignal，晚到返回第 2 段有效正文
            const errorCountBeforeLate = toasts.error.length;
            const successCountBeforeLate = toasts.success.length;
            api.concurrentCalls[1].resolve('晚到的第2段正文[surv:event-choices|净水箱渗漏告警|净水渗漏|settle::收尾::收尾::收尾。::士气+2]');
            await new Promise((r) => setTimeout(r, 60));

            assert.equal(igs.segmentRunner.getState('ev_p6a_gate'), null, 'late processing result must be discarded (no write-back)');
            assert.equal(igs.segmentRunner.isProtagonistLocked(), false, 'late processing result must NOT re-lock protagonist');
            assert.equal(toasts.error.length, errorCountBeforeLate, 'late discarded result must NOT trigger error toast');
            assert.equal(toasts.success.length, successCountBeforeLate, 'late discarded result must NOT trigger ready success toast');
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }
});

test('P6a-3: rapid double-click, repeated abandon calls, and page reload never double-deduct consequences', async () => {
    const sharedDraftsStore = createDraftsStore({ indexedDB: null });
    const sharedStorageMap = new Map();
    const sharedLocalStorage = {
        getItem: (k) => (sharedStorageMap.has(k) ? sharedStorageMap.get(k) : null),
        setItem: (k, v) => sharedStorageMap.set(k, String(v)),
        removeItem: (k) => sharedStorageMap.delete(k),
    };
    const api = createP6aConsequenceHost();

    let moraleBefore;
    let waterBefore;
    let afterFirstAbandonSnap;

    // 第一次会话：连点并发放弃 + 再次串行调用放弃
    {
        const { dom, win } = createFakeReaderDom();
        Object.defineProperty(win, 'localStorage', { value: sharedLocalStorage, configurable: true });
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const igs = bootstrapIGS({
            global: win,
            igsUi: fakeIgsUi,
            indexedDB: null,
            draftsStore: sharedDraftsStore,
            logicalSource,
            survivalConfig: getConfig(),
            autoAttachExplorationPill: false,
            autoAttachCampLauncher: false,
            autoEnterSurvivalUi: false,
            startupDelayMs: 60000,
        });

        try {
            const beforeView = await igs.replayCampWithDrafts({ force: true });
            moraleBefore = beforeView.preview.camp.morale;
            waterBefore = beforeView.preview.camp.resources.water;

            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve('第1段[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::拆阀::拆阀::拆阀]');
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
            igs.survivalIgsHud.setReaderLastPage(true);
            win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
            await new Promise((r) => setTimeout(r, 30));
            api.concurrentCalls[1].fail('llm-timeout', '超时');
            await new Promise((r) => setTimeout(r, 40));

            // 并发连点 3 次 + 串行再调 2 次
            await Promise.all([
                igs.abandonImmersiveCampEvent('ev_p6a_gate'),
                igs.abandonImmersiveCampEvent('ev_p6a_gate'),
                igs.abandonImmersiveCampEvent('ev_p6a_gate'),
            ]);
            await igs.abandonImmersiveCampEvent('ev_p6a_gate');
            await igs.abandonImmersiveCampEvent('ev_p6a_gate');

            const scope = { sessionId: 'sess-p6a', branchId: 'main', headTurnId: 't-2' };
            const loadedDraft = await sharedDraftsStore.load(scope);
            const ignoreOps = (loadedDraft.draft?.items || []).filter((it) => it?.op?.op === 'event-ignore' && it.op.eventId === 'ev_p6a_gate');
            assert.equal(ignoreOps.length, 1, 'draftsStore must contain at most 1 event-ignore op despite rapid clicks & repeats');

            const afterView = await igs.replayCampWithDrafts({ force: true });
            afterFirstAbandonSnap = pickConsequenceStateSnapshot(afterView.preview, 'ev_p6a_gate');
            assert.equal(afterFirstAbandonSnap.morale, moraleBefore - 4, 'morale deducted exactly once');
            assert.equal(afterFirstAbandonSnap.resources.water, waterBefore - 2, 'water deducted exactly once');
            assert.equal(afterFirstAbandonSnap.chronicles.filter((c) => c.id === 'chr_ev_ign_ev_p6a_gate').length, 1, 'chronicle recorded once');
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }

    // 模拟刷新页面：全新 bootstrapIGS 实例共用同一 persisted draftsStore 与 localStorage
    {
        const { dom, win } = createFakeReaderDom();
        Object.defineProperty(win, 'localStorage', { value: sharedLocalStorage, configurable: true });
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const igsReloaded = bootstrapIGS({
            global: win,
            igsUi: fakeIgsUi,
            indexedDB: null,
            draftsStore: sharedDraftsStore,
            logicalSource,
            survivalConfig: getConfig(),
            autoAttachExplorationPill: false,
            autoAttachCampLauncher: false,
            autoEnterSurvivalUi: false,
            startupDelayMs: 60000,
        });

        try {
            const reloadedView = await igsReloaded.replayCampWithDrafts({ force: true });
            const reloadedSnap = pickConsequenceStateSnapshot(reloadedView.preview, 'ev_p6a_gate');
            assert.deepEqual(reloadedSnap, afterFirstAbandonSnap, 'reloaded state matches post-abandon state without double-deduction');
            assert.equal(igsReloaded.segmentRunner.isProtagonistLocked(), false, 'protagonist stays unlocked after reload');
            assert.equal(igsReloaded.segmentRunner.getState('ev_p6a_gate'), null);

            // 刷新后再次重复调用放弃，仍不重复扣
            await igsReloaded.abandonImmersiveCampEvent('ev_p6a_gate');
            const afterSecondView = await igsReloaded.replayCampWithDrafts({ force: true });
            assert.deepEqual(
                pickConsequenceStateSnapshot(afterSecondView.preview, 'ev_p6a_gate'),
                afterFirstAbandonSnap,
                'repeated abandon after reload must not deduct again',
            );
        } finally {
            await igsReloaded.shutdown();
            dom.window.close();
        }
    }
});

test('P6a-4: unengaged event (engaged:false) keeps original 不管了 modal/action behavior unchanged', async () => {
    const { dom, win } = createFakeReaderDom();
    const api = createP6aConsequenceHost();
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
    });

    try {
        const beforeView = await igs.replayCampWithDrafts({ force: true });
        const moraleBefore = beforeView.preview.camp.morale;

        await igs.openCampMain({ tab: 'build' });
        await new Promise((r) => setTimeout(r, 20));
        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 后台预生成触发（engaged: false），然后模拟预生成失败 -> 失败态进入恢复气泡并可点开选择「不管了」
        const pregenFailP = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' }, true);
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(igs.segmentRunner.getState('ev_p6a_gate')?.engaged, false);
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false);

        api.concurrentCalls[0].fail('pregen-err', '预生成失败');
        await pregenFailP;
        await new Promise((r) => setTimeout(r, 40));
        campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6a_gate"]').click();
        await new Promise((r) => setTimeout(r, 20));

        // engaged: false 时：失败恢复框不显示「放弃」「强制结案」，底部保留「稍后」与「不管了」
        assert.equal(campEl.querySelector('[data-camp-action="abandon-immersive-event"]'), null, 'engaged:false must NOT show 放弃');
        assert.equal(campEl.querySelector('[data-camp-action="force-resolve-immersive-event"]'), null, 'engaged:false must NOT show 强制结案');
        assert.ok(campEl.querySelector('[data-camp-action="close-special-event"]'), 'engaged:false keeps 稍后');
        const ignoreBtn = campEl.querySelector('[data-camp-action="ignore-special-event"][data-event-id="ev_p6a_gate"]');
        assert.ok(ignoreBtn, 'engaged:false keeps 不管了 button');
        assert.equal(ignoreBtn.textContent.trim(), '不管了');

        // 点击「不管了」：按原路径结算并清理预生成记录与地图气泡
        ignoreBtn.click();
        await new Promise((r) => setTimeout(r, 60));

        const afterView = await igs.replayCampWithDrafts({ force: true });
        assert.equal(afterView.preview.events.byId.ev_p6a_gate.status, 'ignored');
        assert.equal(afterView.preview.camp.morale, moraleBefore - 4);
        assert.equal(igs.segmentRunner.getState('ev_p6a_gate'), null);
        assert.equal(campEl.querySelector('.igs-iso-event-bubble[data-event-id="ev_p6a_gate"]'), null);
    } finally {
        await igs.shutdown();
        dom.window.close();
    }
});


test('P6a-5: abandon auto-resolved feedback matches 不管了 toast (even when camp panel was never opened) and shows no outcome modal', async t => {
    const autoSegTurn = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '我前往查看净水箱渗漏告警',
        body: '[igs-scene:储水区|上午|阴]\n开篇。[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::查阀::查阀::查阀]',
        createdAt: 2000,
    };

    const runCase = async (mode) => {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost({
            npcId: null,
            npcName: '',
            extraTurns: mode === 'ignore' ? [autoSegTurn] : [],
        });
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
        });
        try {
            if (mode === 'ignore') {
                await igs.openCampMain({ tab: 'build' });
                const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
                const pregenP = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' }, true);
                await new Promise((r) => setTimeout(r, 20));
                api.concurrentCalls[0].resolve(autoSegTurn.body);
                await pregenP;
                await new Promise((r) => setTimeout(r, 30));
                campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6a_gate"]').click();
                await new Promise((r) => setTimeout(r, 20));
                campEl.querySelector('[data-camp-action="ignore-special-event"][data-event-id="ev_p6a_gate"]').click();
                await new Promise((r) => setTimeout(r, 60));
            } else {
                // 不提前打开 campPanel（模拟刷新后直接停留在 IGS 阅读器里点放弃，此时 seenAutoResolvedEvents 仍为 null）
                const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
                await new Promise((r) => setTimeout(r, 20));
                api.concurrentCalls[0].resolve(autoSegTurn.body);
                await p1;
                await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
                igs.survivalIgsHud.setReaderLastPage(true);
                win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
                await new Promise((r) => setTimeout(r, 30));
                api.concurrentCalls[1].fail('llm-timeout', '超时');
                await new Promise((r) => setTimeout(r, 40));
                const close = t.mock.method(fakeIgsUi, 'closeReader');
                const res = await igs.abandonImmersiveCampEvent('ev_p6a_gate');
                assert.equal(res.ok, true);
                assert.equal(res.status, 'auto-resolved');
                await t.test('事件放弃静默关闭阅读器，不触发欢迎页', () => {
                    assert.equal(close.mock.calls.at(-1)?.arguments[0]?.silent, true);
                    assert.equal(close.mock.calls.at(-1)?.arguments[0]?.keepFullscreen, true);
                });
            }
            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const outcomeEl = campEl?.querySelector('[data-camp-event-outcome-modal]');
            return {
                hasOutcomeModal: Boolean(outcomeEl),
                outcomeText: outcomeEl?.textContent || '',
            };
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    };

    const ignoreFeedback = await runCase('ignore');
    const abandonFeedback = await runCase('abandon');
    assert.equal(ignoreFeedback.hasOutcomeModal, true, '「不管了」触发同伴自主处置必须弹出结果弹窗');
    assert.match(ignoreFeedback.outcomeText, /同伴自主处置/);
    assert.equal(abandonFeedback.hasOutcomeModal, true, '「放弃」触发同伴自主处置必须弹出结果弹窗');
    assert.match(abandonFeedback.outcomeText, /同伴自主处置/);
});

test('P6a-6: failed settleCampEventIgnore leaves processing/failed event recoverable via retryable abandon button (camp UI & HUD) without deadlock', async () => {
    // Part A: processing 态首次放弃因 draftsStore.enqueueOp 失败 -> 在途生成作废、记录停在 processing，UI 仍可再次点「放弃」并顺利解锁
    {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost();
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const realDraftsStore = createDraftsStore({ indexedDB: null });
        let failOnce = true;
        const flakyDraftsStore = {
            ...realDraftsStore,
            async enqueueOp(scope, op, meta) {
                if (failOnce && op?.op === 'event-ignore') {
                    failOnce = false;
                    return { ok: false, reason: 'simulated-store-busy', message: '草稿写入暂时失败，请重试' };
                }
                return realDraftsStore.enqueueOp(scope, op, meta);
            },
        };

        const igs = bootstrapIGS({
            global: win,
            igsUi: fakeIgsUi,
            indexedDB: null,
            draftsStore: flakyDraftsStore,
            logicalSource,
            survivalConfig: getConfig(),
            autoAttachExplorationPill: false,
            autoAttachCampLauncher: false,
            autoEnterSurvivalUi: false,
            startupDelayMs: 60000,
        });

        try {
            await igs.openCampMain({ tab: 'build' });
            const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve(
                '[igs-scene:储水区|上午|阴]\n段1。[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::查阀::查阀::查阀]',
            );
            await p1;

            await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
            igs.survivalIgsHud.setReaderLastPage(true);
            win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-choice-type="advance"]`).click();
            await new Promise((r) => setTimeout(r, 40));

            await igs.openCampMain({ tab: 'build' });
            const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const firstAbandonBtn = campEl.querySelector('[data-camp-event-status-bar="processing"] [data-camp-action="abandon-immersive-event"]');
            assert.ok(firstAbandonBtn, 'processing status bar exposes abandon button');
            firstAbandonBtn.click();
            await new Promise((r) => setTimeout(r, 60));

            // 首次结算失败：在途请求已作废，但运行器记录保留 processing 且未提前解锁
            assert.equal(api.concurrentCalls[1].opts.signal?.aborted, true, 'in-flight generation aborted on first abandon attempt');
            assert.ok(
                ['processing', 'generating'].includes(igs.segmentRunner.getState('ev_p6a_gate')?.phase),
                'record remains in processing/generating state after settlement failure',
            );
            assert.equal(igs.segmentRunner.getState('ev_p6a_gate')?.engaged, true);
            assert.equal(igs.segmentRunner.isProtagonistLocked(), true, 'protagonist remains locked while settlement failed');

            // 晚到结果必须被丢弃，不会把状态改乱
            api.concurrentCalls[1].resolve('[igs-scene:储水区|上午|阴]\n晚到段落。[surv:event-resolve|ev_p6a_gate|settled|晚到结案]');
            await new Promise((r) => setTimeout(r, 40));
            assert.ok(
                ['processing', 'generating'].includes(igs.segmentRunner.getState('ev_p6a_gate')?.phase),
                'late discarded result must not mutate processing/generating phase',
            );

            // UI 状态栏与事件详情弹窗均仍提供可点击的「放弃」按钮，不会卡死
            const secondAbandonBtn = campEl.querySelector('[data-camp-event-status-bar="processing"] [data-camp-action="abandon-immersive-event"]');
            assert.ok(secondAbandonBtn, 'abandon button remains visible in processing status bar after settlement failure');
            campEl.querySelector('[data-camp-action="open-special-event"][data-event-id="ev_p6a_gate"]').click();
            await new Promise((r) => setTimeout(r, 20));
            const modalAbandonBtn = campEl.querySelector('[data-camp-event-modal="1"] [data-camp-action="abandon-immersive-event"]');
            assert.ok(modalAbandonBtn, 'event detail modal also exposes abandon button while stuck in processing');

            // 第二次点击「放弃」-> 结算成功、清理记录并解锁主角
            modalAbandonBtn.click();
            await new Promise((r) => setTimeout(r, 60));
            assert.equal(igs.segmentRunner.getState('ev_p6a_gate'), null);
            assert.equal(igs.segmentRunner.isProtagonistLocked(), false);
            const afterView = await igs.replayCampWithDrafts({ force: true });
            assert.equal(afterView.preview.events.byId.ev_p6a_gate.status, 'ignored');
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }

    // Part B: 阅读器 HUD force-resolve-pending 停靠栏点击放弃遇到结算失败 -> 停靠栏恢复显示且可再次点击放弃/强制结案
    {
        const { dom, win } = createFakeReaderDom();
        const api = createP6aConsequenceHost();
        win.AutoCardUpdaterAPI = api;
        const fakeIgsUi = createFakeIgsUi();
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();

        const realDraftsStore = createDraftsStore({ indexedDB: null });
        let failOnce = true;
        const flakyDraftsStore = {
            ...realDraftsStore,
            async enqueueOp(scope, op, meta) {
                if (failOnce && op?.op === 'event-ignore') {
                    failOnce = false;
                    return { ok: false, reason: 'hud-settle-failed', message: 'HUD 放弃结算失败' };
                }
                return realDraftsStore.enqueueOp(scope, op, meta);
            },
        };

        const customRunner = createImmersiveSegmentRunner({
            storage: win.localStorage,
            submitSegment: async ({ playerText, signal }) => api.submitZeroLayerConcurrent(playerText, { previewOnly: true, signal }),
            commitSegment: async ({ input, body, markerId }) => api.commitZeroLayerPreparedTurn({ input, body, markerId }),
        });

        const igs = bootstrapIGS({
            global: win,
            igsUi: fakeIgsUi,
            indexedDB: null,
            segmentRunner: customRunner,
            draftsStore: flakyDraftsStore,
            logicalSource,
            survivalConfig: getConfig(),
            autoAttachExplorationPill: false,
            autoAttachCampLauncher: false,
            autoEnterSurvivalUi: false,
            startupDelayMs: 60000,
        });

        try {
            const p1 = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
            await new Promise((r) => setTimeout(r, 20));
            api.concurrentCalls[0].resolve(
                '[igs-scene:储水区|上午|阴]\n段1。[surv:event-choices|净水箱渗漏告警|净水渗漏|advance::查阀::查阀::查阀]',
            );
            await p1;
            await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
            igs.survivalIgsHud.setReaderLastPage(true);
            restorePendingLegacyConclusion(customRunner, win.localStorage, 'ev_p6a_gate');
            await igs.openCampMain({ tab: 'build' });
            await igs.campPanel.refresh();
            assert.equal(customRunner.getState('ev_p6a_gate')?.phase, SEGMENT_PHASES.FORCE_RESOLVE_PENDING);
            await igs.openImmersiveCampEvent('continue', 'ev_p6a_gate');
            const hudAbandon1 = win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="abandon-event"]`);
            assert.ok(hudAbandon1, 'HUD force-resolve-pending dock exposes abandon-event');
            hudAbandon1.click();
            await new Promise((r) => setTimeout(r, 60));

            // 结算失败后 HUD 停靠栏必须恢复显示「放弃」与「强制结案」
            const hudAbandon2 = win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="abandon-event"]`);
            const hudForce = win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="force-resolve-event"]`);
            assert.ok(hudAbandon2 && hudForce, 'HUD dock restores abandon and force-resolve buttons on settlement failure');

            // 再次点击放弃 -> 成功解锁
            hudAbandon2.click();
            await new Promise((r) => setTimeout(r, 60));
            assert.equal(customRunner.getState('ev_p6a_gate'), null);
            assert.equal(customRunner.isProtagonistLocked(), false);
        } finally {
            await igs.shutdown();
            dom.window.close();
        }
    }
});

for (const failure of ['enqueue-false', 'enqueue-throw', 'replay-rejected', 'replay-failed', 'replay-throw', 'runner-write']) {
    test(`FX1-B1: ${failure} retains lock, restores HUD, reloads and retries exactly once`, async () => {
        const { dom, win } = createFakeReaderDom();
        const api = createMockHost();
        win.AutoCardUpdaterAPI = api;
        const errors = [];
        win.toastr.error = (message) => errors.push(message);
        const map = new Map();
        let inject = true;
        const storage = {
            getItem: (key) => map.get(key) ?? null,
            setItem(key, value) {
                if (inject && failure === 'runner-write' && JSON.parse(value).records.ev_p6_gate?.phase === 'resolved') throw new Error('runner disk full');
                map.set(key, value);
            },
        };
        const makeRunner = () => createImmersiveSegmentRunner({
            storage, sessionId: 'sess-p6', branchId: 'main',
            submitSegment: async () => ({ ok: true, body: '等待营长拍板。' }),
            commitSegment: (req) => api.commitZeroLayerPreparedTurn(req),
        });
        const realStore = createDraftsStore({ indexedDB: null });
        let enqueues = 0;
        let enqueued = false;
        const store = { ...realStore, async enqueueOp(scope, op, meta) {
            if (op.op === 'event-resolve') {
                enqueues += 1;
                if (inject && failure === 'enqueue-false') return { ok: false, reason: 'injected-write-failure' };
                if (inject && failure === 'enqueue-throw') throw new Error('injected store exception');
            }
            const res = await realStore.enqueueOp(scope, op, meta);
            if (op.op === 'event-resolve') enqueued = true;
            return res;
        } };
        let runner = makeRunner();
        await runner.start('camp-event', 'ev_p6_gate', { title: '东门铁网异响' });
        await runner.openSegment('ev_p6_gate');
        restorePendingLegacyConclusion(runner, storage, 'ev_p6_gate');
        const boot = async () => {
            const logicalSource = createLogicalChatSource(() => api);
            await logicalSource.read();
            const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
                draftsStore: store, segmentRunner: runner, logicalSource, survivalConfig: getConfig(),
                autoAttachExplorationPill: false, autoAttachCampLauncher: false, autoEnterSurvivalUi: false,
                startupDelayMs: 60000 });
            const replay = igs.replayCampWithDrafts.bind(igs);
            igs.replayCampWithDrafts = async (opts) => {
                if (inject && enqueued) {
                    if (failure === 'replay-failed') return { ok: false };
                    if (failure === 'replay-throw') throw new Error('injected replay exception');
                    if (failure === 'replay-rejected') {
                        const view = await replay(opts);
                        return { ...view, preview: { ...view.preview, events: { ...view.preview.events,
                            byId: { ...view.preview.events.byId, ev_p6_gate: { ...view.preview.events.byId.ev_p6_gate, status: 'active' } } } } };
                    }
                }
                return replay(opts);
            };
            return igs;
        };
        let igs = await boot();
        try {
            await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
            const failed = await igs.forceResolveImmersiveCampEvent('ev_p6_gate');
            assert.equal(failed.ok, false);
            assert.match(failed.message, /结案保存失败/);
            assert.equal(runner.getState('ev_p6_gate').phase, 'force-resolve-pending');
            assert.equal(runner.isProtagonistLocked(), true);
            // HUD 会先清空 dock；第二次从真实按钮触发失败必须重新挂载。
            win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="force-resolve-event"]`).click();
            await new Promise((resolve) => setTimeout(resolve, 60));
            assert.ok(win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="force-resolve-event"]`));
            assert.ok(win.document.querySelector(`#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-action="abandon-event"]`));
            assert.ok(errors.length > 0);
            await igs.shutdown();
            runner = makeRunner();
            assert.equal(runner.getState('ev_p6_gate').phase, 'force-resolve-pending');
            assert.equal(runner.isProtagonistLocked(), true);
            inject = false;
            igs = await boot();
            const results = await Promise.all([igs.forceResolveImmersiveCampEvent('ev_p6_gate'), igs.forceResolveImmersiveCampEvent('ev_p6_gate')]);
            assert.equal(results.every((res) => res.ok), true);
            assert.equal(results[1].duplicate, true);
            assert.equal(runner.getState('ev_p6_gate').phase, 'resolved');
            assert.equal(runner.isProtagonistLocked(), false);
            const view = await igs.replayCampWithDrafts({ force: true });
            assert.equal(view.preview.events.byId.ev_p6_gate.status, 'resolved');
            const draft = await store.load(view.scope);
            assert.equal(draft.draft.items.filter((item) => item.op.op === 'event-resolve').length, 1);
            assert.equal(enqueues, failure.startsWith('enqueue-') ? 3 : 1);
        } finally { await igs.shutdown(); dom.window.close(); }
    });
}

test('FX1-B1: mismatched narrative tag leaves linked event active; failed fallback enqueue retains conclusion and HUD', async () => {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost();
    win.AutoCardUpdaterAPI = api;
    const runner = createImmersiveSegmentRunner({
        submitSegment: async () => ({ ok: true, body: '结局。[surv:event-resolve|wrong_event|收场]' }),
        commitSegment: (req) => api.commitZeroLayerPreparedTurn(req),
    });
    await runner.start('camp-event', 'ev_p6_gate');
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const realStore = createDraftsStore({ indexedDB: null });
    let attempts = 0;
    const store = { ...realStore, enqueueOp: (...args) => args[1].op === 'event-resolve' && ++attempts === 1
        ? Promise.resolve({ ok: false, reason: 'narrative-write-failure' }) : realStore.enqueueOp(...args) };
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
        draftsStore: store, segmentRunner: runner, logicalSource, survivalConfig: getConfig(),
        autoAttachExplorationPill: false, autoAttachCampLauncher: false, autoEnterSurvivalUi: false,
        startupDelayMs: 60000 });
    try {
        await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
        assert.equal((await igs.replayCampWithDrafts({ force: true })).preview.events.byId.ev_p6_gate.status, 'active');
        igs.survivalIgsHud.setReaderLastPage(true);
        win.document.querySelector('[data-sh-action="confirm-event-outcome"]').click();
        await new Promise((resolve) => setTimeout(resolve, 60));
        assert.equal(runner.getState('ev_p6_gate').phase, 'viewing');
        assert.equal(runner.isProtagonistLocked(), true);
        const failure = win.document.querySelector('[data-sh-event-dock="failed"]');
        assert.match(failure.textContent, /结案保存失败/);
        assert.ok(failure.querySelector('[data-sh-action="abandon-event"]'));
        assert.equal(failure.querySelector('[data-sh-action="confirm-event-outcome"]'), null);
        igs.survivalIgsHud.setReaderLastPage(true);
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(attempts, 1);
        failure.querySelector('[data-sh-action="retry-event-segment"]').click();
        await new Promise((resolve) => setTimeout(resolve, 60));
        assert.equal(attempts, 2);
        assert.equal(runner.getState('ev_p6_gate').phase, 'resolved');
        assert.equal((await igs.replayCampWithDrafts({ force: true })).preview.events.byId.ev_p6_gate.status, 'resolved');
    } finally { await igs.shutdown(); dom.window.close(); }
});

test('FX1-B2: bootstrap upgrades staged opening and committed outcome with settlement HUD and no regeneration', async () => {
    for (const phase of ['opening-ready', 'outcome-ready']) {
        const { dom, win } = createFakeReaderDom();
        const api = createMockHost();
        win.AutoCardUpdaterAPI = api;
        const old = { eventId: 'imev_ev_p6_gate', linkedEventId: 'ev_p6_gate', phase, title: '东门铁网异响',
            stageOnly: phase === 'opening-ready', staged: phase === 'opening-ready',
            openingBody: phase === 'opening-ready' ? '旧档开篇。[surv:event-choices|东门铁网异响|铁网|收尾::安抚::已平息::士气+1]' : '',
            openingOrdinal: phase === 'outcome-ready' ? 1 : null,
            outcomeOrdinal: phase === 'outcome-ready' ? 1 : null,
            outcomeNarrative: '旧档处置落定', settlementLines: [{ kind: 'morale', text: '营地士气 +3' }],
            choices: [{ id: 'legacy-settle', label: '收尾', presetOutcome: '已平息', effects: { morale: 1 } }] };
        win.localStorage.setItem('igs_surv_immersive_event_runner_v1:sess-p6|main', JSON.stringify({ v: 2,
            event: phase === 'outcome-ready' ? old : null, readyByEventId: phase === 'opening-ready' ? { ev_p6_gate: old } : {} }));
        const logicalSource = createLogicalChatSource(() => api);
        await logicalSource.read();
        const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
            logicalSource, survivalConfig: getConfig(), autoAttachExplorationPill: false,
            autoAttachCampLauncher: false, autoEnterSurvivalUi: false, startupDelayMs: 60000 });
        try {
            const opened = await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
            assert.notEqual(opened.ok, false);
            assert.equal(api.concurrentCalls.length, 0);
            assert.equal(api.commitCalls.length, phase === 'opening-ready' ? 1 : 0);
            assert.equal(igs.segmentRunner.isProtagonistLocked(), true);
            if (phase === 'outcome-ready') {
                assert.match(win.document.getElementById(IGS_EVENT_DOCK_SLOT_ID).textContent, /营地士气 \+3/);
                win.document.querySelector('[data-sh-action="confirm-event-outcome"]').click();
                await new Promise((resolve) => setTimeout(resolve, 60));
                assert.equal(igs.segmentRunner.getState('ev_p6_gate').phase, 'resolved');
                assert.equal((await igs.replayCampWithDrafts({ force: true })).preview.events.byId.ev_p6_gate.status, 'resolved');
            } else {
                igs.survivalIgsHud.setReaderLastPage(true);
                assert.ok(win.document.querySelector('[data-sh-action="pick-event-choice"]'));
            }
        } finally { await igs.shutdown(); dom.window.close(); }
    }
});

test('FX6-B2: triggered legacy outcome-ready ends once and releases the protagonist lock', async () => {
    const { dom, win } = createFakeReaderDom();
    const block = formatTurnBlock({ batchId: 'b_legacy_outcome',
        ops: [{ v: 1, op: 'event-trigger', eventId: 'ev_p6_gate', resolution: '已亲赴处理' }] });
    assert.equal(block.ok, true);
    const api = createMockHost({ extraTurns: [{ turnId: 't-2', parentTurnId: 't-1', ordinal: 2,
        input: block.block, body: '旧档处置落定。[surv:morale|+3|旧档结局]' }] });
    win.AutoCardUpdaterAPI = api;
    const old = { eventId: 'imev_ev_p6_gate', linkedEventId: 'ev_p6_gate', phase: 'outcome-ready',
        title: '东门铁网异响', openingOrdinal: 1, outcomeOrdinal: 2, outcomeNarrative: '旧档处置落定',
        settlementLines: [{ kind: 'morale', text: '营地士气 +3' }] };
    win.localStorage.setItem('igs_surv_immersive_event_runner_v1:sess-p6|main',
        JSON.stringify({ v: 2, event: old, readyByEventId: {} }));
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const store = createDraftsStore({ indexedDB: null });
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
        draftsStore: store, logicalSource, survivalConfig: getConfig(), autoAttachExplorationPill: false,
        autoAttachCampLauncher: false, autoEnterSurvivalUi: false, startupDelayMs: 60000 });
    try {
        const opened = await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
        assert.notEqual(opened.ok, false);
        const migrated = igs.segmentRunner.getState('ev_p6_gate');
        assert.equal(migrated.phase, 'viewing');
        assert.equal(migrated.pendingResolution.targetId, 'ev_p6_gate');
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true);
        const before = await igs.replayCampWithDrafts({ force: true });
        assert.equal(before.preview.events.byId.ev_p6_gate.status, 'triggered');
        const finish = win.document.querySelector('[data-sh-action="confirm-event-outcome"]');
        assert.ok(finish);
        finish.click();
        await new Promise((resolve) => setTimeout(resolve, 60));
        assert.equal(igs.segmentRunner.getState('ev_p6_gate').phase, 'resolved');
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false);
        const after = await igs.replayCampWithDrafts({ force: true });
        assert.equal(after.preview.events.byId.ev_p6_gate.status, 'resolved');
        assert.deepEqual(after.preview.camp, before.preview.camp, 'legacy body settlement is not applied again');
        assert.equal(after.preview.events.ops.filter((op) => op.op === 'event-resolve').length, 1);
        const draft = await store.load(after.scope);
        assert.equal(draft.draft.items.filter((item) => item.op.op === 'event-resolve').length, 1);
        finish.click();
        await new Promise((resolve) => setTimeout(resolve, 60));
        const repeated = await igs.replayCampWithDrafts({ force: true });
        assert.deepEqual(repeated.preview.events, after.preview.events);
        assert.deepEqual(repeated.preview.camp, after.preview.camp);
        assert.equal((await store.load(repeated.scope)).draft.items.filter((item) => item.op.op === 'event-resolve').length, 1);
        assert.equal(api.concurrentCalls.length, 0);
    } finally { await igs.shutdown(); dom.window.close(); }
});


test('FX4-E1: B1 force-resolution followed by a committed late tag never settles twice', async () => {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost();
    win.AutoCardUpdaterAPI = api;
    const runner = createImmersiveSegmentRunner({
        storage: win.localStorage,
        submitSegment: async () => ({ ok: true, body: '等待营长拍板。' }),
        commitSegment: (req) => api.commitZeroLayerPreparedTurn(req),
    });
    const source = createLogicalChatSource(() => api);
    await source.read();
    const store = createDraftsStore({ indexedDB: null });
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
        draftsStore: store, segmentRunner: runner, logicalSource: source, survivalConfig: getConfig(),
        autoAttachExplorationPill: false, autoAttachCampLauncher: false, autoEnterSurvivalUi: false,
        startupDelayMs: 60000 });
    try {
        await runner.start('camp-event', 'ev_p6_gate', { title: '东门铁网异响' });
        await runner.openSegment('ev_p6_gate');
        restorePendingLegacyConclusion(runner, win.localStorage, 'ev_p6_gate');
        await igs.openImmersiveCampEvent('opening', 'ev_p6_gate');
        assert.equal((await igs.forceResolveImmersiveCampEvent('ev_p6_gate')).ok, true);
        const forced = await igs.replayCampWithDrafts({ force: true });
        assert.equal(forced.preview.events.byId.ev_p6_gate.status, 'resolved');
        const pending = await store.load(forced.scope);
        const ops = pending.draft.items.map((item) => item.op);
        assert.equal(ops.filter((op) => op.op === 'event-resolve').length, 1);
        // 真实顺序：B1 草稿先提交进 journal，随后另一个已提交回合才到达结案标签。
        const block = formatTurnBlock({ batchId: 'b_force_terminal', ops, brief: '强制结案' });
        assert.equal(block.ok, true);
        await api.commitZeroLayerPreparedTurn({ input: block.block, body: '', markerId: 'force-terminal' });
        const before = await igs.replayCampWithDrafts({ force: true });
        await api.commitZeroLayerPreparedTurn({ input: '后续正文',
            body: '[surv:event-resolve|ev_p6_gate|迟到的结案]', markerId: 'late-terminal' });
        const after = await igs.replayCampWithDrafts({ force: true });
        assert.equal(after.authoritative.events.byId.ev_p6_gate.status, 'resolved');
        assert.equal(after.preview.events.byId.ev_p6_gate.resolution, before.preview.events.byId.ev_p6_gate.resolution);
        assert.deepEqual(pickConsequenceStateSnapshot(after.preview, 'ev_p6_gate'),
            pickConsequenceStateSnapshot(before.preview, 'ev_p6_gate'));
        assert.ok(after.preview.diagnostics.some((d) => d.code === 'event-not-active' && d.eventId === 'ev_p6_gate'));
        assert.equal(runner.getState('ev_p6_gate').phase, 'resolved');
        assert.equal(runner.isProtagonistLocked(), false);
    } finally { await igs.shutdown(); dom.window.close(); }
});

async function createP7Harness({ legacy = false, backend = undefined } = {}) {
    const { dom, win } = createFakeReaderDom();
    const legacyOps = formatTurnBlock({ batchId: 'b_p7_legacy', ops: [
        { v: 1, op: 'expedition-depart', expId: 'exp_legacy', leader: 'lead', squad: ['lead'], destId: 'ruined-gas' },
    ] });
    const api = createMockHost({ extraTurns: legacy ? [{ turnId: 't-2', parentTurnId: 't-1', ordinal: 2,
        input: legacyOps.block, body: '已抵达仓库后门。[surv:time|+2段|搜寻仓库]' }] : [] });
    win.AutoCardUpdaterAPI = api;
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const store = createDraftsStore({ indexedDB: null, backend });
    const config = getConfig();
    config.destinations.find((dest) => dest.id === 'ruined-gas').enemyPool = [];
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
        draftsStore: store, logicalSource, survivalConfig: config,
        autoAttachExplorationPill: false, autoAttachCampLauncher: false, autoEnterSurvivalUi: false,
        startupDelayMs: 60000 });
    const tick = () => new Promise((resolve) => setTimeout(resolve, 60));
    await igs.expeditionPanel.open();
    const departure = legacy ? null : igs.expeditionPanel.dispatchExpedition('ruined-gas');
    await tick();
    const rec = igs.segmentRunner.listActive().find((record) => record.kind === 'expedition');
    return { dom, win, api, store, igs, tick, departure, id: legacy ? 'exp_legacy' : rec.id,
        async ready(body = '探索现场。[surv:event-choices|探险决断|探险|advance::继续搜索::检查仓库|settle::撤离返营::带队撤回::小队返营]') {
            api.concurrentCalls.at(-1).resolve(body);
            await tick();
        },
        async close() { await igs.shutdown(); dom.window.close(); },
    };
}

async function queueMixedCampDrafts(h) {
    const view = await h.igs.replayCampWithDrafts({ force: true });
    const ops = [
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'edict', edictId: 'overtime' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1a' },
        { v: 1, op: 'combat-report', combatId: 'foreign-combat', reportId: 'foreign-report', outcome: 'flee' },
    ];
    for (const op of ops) assert.equal((await h.store.enqueueOp(view.scope, op)).ok, true);
    assert.equal((await h.igs.replayCampWithDrafts()).pendingRejected.length, 0);
    return ops;
}

function assertScopedReportInput(input, reportOp) {
    const packed = parseTurnBlock(input);
    assert.equal(packed.ok, true);
    assert.deepEqual(packed.ops, [reportOp]);
    assert.equal(input.split(reportOp.reportId).length - 1, 1);
    assert.equal(input.split('combat-report').length - 1, 1);
    assert.doesNotMatch(input, /build-start|overtime|build:lot-1a|foreign-report/);
}

function assertMixedPublishedInput(input, reportOp, mixedOps) {
    const packed = parseTurnBlock(input);
    assert.equal(packed.ok, true);
    assert.deepEqual(packed.ops, [...mixedOps, reportOp]);
    assert.equal(input.split(reportOp.reportId).length - 1, 1);
}

test('P7-1: led departure queues depart and locks protagonist during background first segment', async () => {
    const h = await createP7Harness();
    try {
        assert.equal(h.api.nativeInputCalls.length, 0);
        assert.equal(h.api.concurrentCalls.length, 1);
        assert.equal(h.api.concurrentCalls[0].opts.previewOnly, true);
        assert.match(h.api.concurrentCalls[0].opts.turnPrompts.map((prompt) => prompt.content).join('\n'), /【外部探险独立上下文】/);
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'generating');
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), true);
        assert.equal((await h.igs.replayCampWithDrafts()).preview.expeditions.byId[h.id].status, 'active');
        await h.ready();
        assert.equal((await h.departure).ok, true);
        assert.equal(h.win.document.getElementById(EXPEDITION_PANEL_ROOT_ID).querySelector('[data-exp-action="read-body"][data-exp-id]').textContent, '前往');
        await h.igs.openImmersiveCampEvent('continue', h.id);
        assert.match(h.api.commitCalls[0].input, /expedition-depart/);
        assert.equal((await h.igs.replayCampWithDrafts({ force: true })).authoritative.expeditions.byId[h.id].status, 'active');
    } finally { await h.close(); }
});

test('P7-2: advance choice and custom input generate following segments while keeping lock', async () => {
    const h = await createP7Harness();
    try {
        await h.ready(); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        h.win.document.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="advance"]').click();
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2);
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), true);
        await h.ready();
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const custom = h.igs.submitBackgroundExpeditionTurn({ expId: h.id, playerText: '绕到仓库后门调查' });
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 3);
        assert.match(h.api.concurrentCalls[2].inputText, /绕到仓库后门调查/);
        await h.ready(); await custom;
        assert.equal(h.igs.segmentRunner.getState(h.id).segmentIndex, 3);
    } finally { await h.close(); }
});

test('P7-3: retreat settlement persists return before unlock and presents expedition outcome', async () => {
    const h = await createP7Harness();
    try {
        await h.ready(); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        h.win.document.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="settle"]').click();
        await h.tick();
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
        const view = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(view.preview.expeditions.byId[h.id].status, 'retreated');
        assert.equal((await h.store.load(view.scope)).draft.items.filter((item) => item.op.op === 'expedition-return').length, 1);
        assert.match(h.win.document.querySelector('[data-sh-outcome-modal="1"]').textContent, /废弃加油站.*探险结果/s);
        assert.equal(h.api.concurrentCalls.length, 1);
    } finally { await h.close(); }
});

test('P7-4: combat handoff publishes one draft report with narrative-only player action', async () => {
    const h = await createP7Harness();
    try {
        await h.ready('仓库遇袭。[igs-combat-start|仓库遭遇|废土暴徒|normal]'); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        await h.igs.survivalIgsHud.refresh();
        assert.ok(h.win.document.querySelector('[data-sh-action="start-story-combat"]'));
        h.win.document.querySelector('[data-sh-action="start-story-combat"]').click();
        await h.tick();
        assert.equal(h.igs.survivalCombatHost.getState().open, true);
        const settled = await h.igs.survivalCombatHost.getSession().abandon();
        assert.equal(settled.ok, true);
        await h.tick();
        assert.match(h.api.concurrentCalls[1].inputText, /combat-report/);
        assert.equal(h.api.concurrentCalls[1].inputText.split(settled.reportOp.reportId).length - 1, 1);
        assert.match(parseTurnBlock(h.api.concurrentCalls[1].inputText).playerText, /承接刚结束的战斗/);
        const view = await h.igs.replayCampWithDrafts();
        assert.ok((await h.store.load(view.scope)).draft.items.some((item) => item.op.op === 'combat-report'));
        await h.igs.survivalCombatHost.getSession().finish();
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2, 'settled session must not hand off twice');
        await h.ready();
        assert.equal(h.igs.segmentRunner.getState(h.id).segmentIndex, 2);
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const input = h.api.commitCalls.at(-1).input;
        assert.equal(input.split(settled.reportOp.reportId).length - 1, 1, 'entire published input has exactly one report');
        assert.equal(input.split('combat-report').length - 1, 1);
        const published = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(published.pendingOps.filter((op) => op.op === 'combat-report').length, 0);
        assert.deepEqual(published.authoritative.camp.resources, view.preview.camp.resources);
        assert.deepEqual(published.authoritative.survivors.byId.lead.wounds, view.preview.survivors.byId.lead.wounds);
    } finally { await h.close(); }
});

test('P7-5: exp-return conclusion ends once, preserves body settlement and unlocks', async () => {
    const h = await createP7Harness();
    try {
        await h.ready(`安全返营。[surv:res|废铁|+2|带回零件][surv:exp-return|${h.id}|带回补给]`); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const before = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(before.preview.expeditions.byId[h.id].status, 'returned');
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), true);
        const finish = h.win.document.querySelector('[data-sh-action="confirm-event-outcome"]');
        assert.equal(finish.textContent.trim(), '结束');
        finish.click(); await h.tick(); finish.click(); await h.tick();
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
        assert.ok(h.win.document.querySelector('[data-sh-outcome-modal="1"]'));
        const after = await h.igs.replayCampWithDrafts({ force: true });
        assert.deepEqual(after.preview.camp, before.preview.camp);
        assert.equal((await h.store.load(after.scope)).draft.items.filter((item) => item.op.op === 'expedition-return').length, 0);
    } finally { await h.close(); }
});

test('P7-6: return persistence failure retains protagonist lock and recovery dock', async (t) => {
    const h = await createP7Harness();
    try {
        await h.ready(); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const enqueue = h.store.enqueueOp;
        h.store.enqueueOp = async () => ({ ok: false, reason: 'p7-write-failed' });
        h.win.document.querySelector('[data-sh-action="pick-event-choice"][data-choice-type="settle"]').click();
        await h.tick();
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), true);
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'viewing');
        assert.ok(h.win.document.querySelector('[data-sh-action="abandon-event"]'));
        h.store.enqueueOp = enqueue;
        const before = h.igs.segmentRunner.getState(h.id);
        const setItem = h.win.Storage.prototype.setItem;
        t.mock.method(h.win.Storage.prototype, 'setItem', function (key, value) {
            if (key === h.igs.segmentRunner.getStorageKey() && JSON.parse(value).records[h.id]?.phase === 'resolved') {
                throw new Error('p7-runner-write-failed');
            }
            return setItem.call(this, key, value);
        });
        const failed = await h.igs.segmentRunner.chooseOption(h.id, before.choices.find((choice) => choice.type === 'settle'));
        assert.equal(failed.ok, false);
        assert.equal(failed.reason, 'storage-write-error');
        assert.deepEqual(h.igs.segmentRunner.getState(h.id), before, 'runner persistence failure rolls back the complete expedition record');
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), true);
        assert.ok(h.win.document.querySelector('[data-sh-action="abandon-event"]'));
    } finally { await h.close(); }
});

for (const phase of ['generating', 'segment-ready']) test(`P7-B1: quick return clears ${phase} runner, discards late generation and stays unlocked after reload`, async () => {
    const h = await createP7Harness();
    try {
        if (phase === 'segment-ready') { await h.ready(); await h.departure; }
        await h.igs.campPanel.open({ tab: 'expedition', allowLocked: true });
        h.win.document.querySelector('[data-guide-action="skip"]')?.click();
        await h.igs.campPanel.open({ tab: 'expedition', allowLocked: true });
        let view = await h.igs.replayCampWithDrafts();
        const nodes = view.preview.expeditions.byId[h.id].nodes;
        for (let i = 0; i < nodes.length; i += 1) {
            const step = h.win.document.querySelector(`[data-camp-action="exp-quick-step"][data-exp-id="${h.id}"]`);
            assert.ok(step, `quick step ${i + 1} is available`);
            step.click(); await h.tick();
        }
        view = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(view.preview.expeditions.byId[h.id].status, 'returned');
        assert.equal(h.igs.segmentRunner.getState(h.id), null);
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
        if (phase === 'generating') {
            assert.equal(h.api.concurrentCalls[0].opts.signal.aborted, true);
            await h.ready('迟到的出发剧情。');
            assert.equal((await h.departure).discarded, true);
        }
        assert.equal(h.igs.segmentRunner.load().ok, true);
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
        const reloaded = await h.igs.replayCampWithDrafts({ force: true });
        assert.deepEqual(reloaded.preview.camp.resources, view.preview.camp.resources);
        assert.deepEqual(reloaded.preview.expeditions.byId[h.id].collectedLoot, view.preview.expeditions.byId[h.id].collectedLoot);
        assert.equal(reloaded.pendingOps.filter((op) => op.op === 'expedition-return').length, 0);
        assert.equal(reloaded.pendingOps.filter((op) => op.op === 'expedition-quick-step').length, nodes.length);
        assert.equal(h.api.commitCalls.length, 0);
    } finally { await h.close(); }
});

test('P7-B2: first legacy active expedition continuation preserves command and elapsed history without departure prompt', async () => {
    const h = await createP7Harness({ legacy: true });
    try {
        assert.equal(h.igs.segmentRunner.getState(h.id), null);
        const result = await h.igs.submitReaderInput('沿仓库后门追踪脚印，不再集结');
        assert.equal(result.routed, 'expedition-command');
        await h.tick();
        const sent = h.api.concurrentCalls[0];
        assert.equal(sent.inputText, '沿仓库后门追踪脚印，不再集结');
        const prompts = sent.opts.turnPrompts.map((prompt) => prompt.content).join('\n');
        assert.match(prompts, /指挥推进/);
        assert.match(prompts, /已离营.*12/);
        assert.doesNotMatch(sent.inputText + prompts, /主角带队探险 · 出发|从「.*」出发|本轮只写小队抵达/);
        assert.equal('maxSegments' in h.igs.segmentRunner.getState(h.id), false);
        await h.ready();
    } finally { await h.close(); }
});

test('P7-recovery: real expedition opening generation failure retries explicitly then retreats without duplicate return', async () => {
    const h = await createP7Harness();
    try {
        h.api.concurrentCalls[0].fail('p7-opening-timeout');
        assert.equal((await h.departure).ok, false);
        assert.equal(h.igs.getExpeditionRuntime(h.id).status, 'failed');
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 1);
        const retry = h.igs.retryBackgroundExpeditionTurn(h.id);
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2);
        assert.match(h.api.concurrentCalls[1].inputText, /主角带队探险 · 出发/);
        const retreat = await h.igs.fallbackSettleExpedition(h.id);
        assert.equal(retreat.ok, true);
        assert.equal(h.api.concurrentCalls[1].opts.signal.aborted, true);
        await h.ready();
        assert.equal((await retry).discarded, true);
        const view = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(view.preview.expeditions.byId[h.id].status, 'retreated');
        assert.equal(view.pendingOps.filter((op) => op.op === 'expedition-return').length, 1);
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
        h.igs.segmentRunner.load();
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
    } finally { await h.close(); }
});

for (const failure of ['reject', 'throw']) test(`P7-B3: ${failure} loot ledger still hands saved report off once across repeated finish and runner reload`, async (t) => {
    const h = await createP7Harness();
    try {
        await h.ready(); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const mixedOps = await queueMixedCampDrafts(h);
        const ledger = h.igs.combatServices.getLedger();
        assert.ok(ledger);
        const heroState = await ledger.effectiveState({ includePendingRewards: true });
        assert.equal(heroState.ok, true);
        const hero = [...heroState.characters.values()].find((character) => character.kind === 'deck-character');
        assert.ok(hero);
        let writes = 0;
        t.mock.method(ledger, 'append', async () => {
            writes += 1;
            if (failure === 'throw') throw new Error('p7-ledger-throw');
            return { ok: false, rejected: [{ id: 'p7-loot', reason: 'p7-ledger-reject' }] };
        });
        const notices = [];
        t.mock.method(h.igs.campPanel, 'showToast', (message) => notices.push(message));
        const opened = await h.igs.survivalCombatHost.open({ kind: 'expedition', combatId: `story_p7-ledger-${failure}`,
            enemyName: '弱化游荡尸', enemyThreat: 6, defenseBonus: 20, heroLedgerView: hero,
            playerSurvivor: { id: 'lead', name: '林野', abilities: { str: 18, dex: 16, con: 18, int: 14, wis: 14, cha: 12 }, wounds: [] } });
        assert.equal(opened.session.start().ok, true);
        assert.equal(opened.session.autoPlay().ok, true);
        assert.equal(opened.session.state().battle.outcome, 'victory');
        const finished = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(finished.ok, true);
        assert.equal(finished.ledgerOk, false);
        assert.match(finished.ledgerError, new RegExp(`p7-ledger-${failure}`));
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2);
        assert.equal(h.api.concurrentCalls[1].inputText.split(finished.reportOp.reportId).length - 1, 1);
        assert.equal(h.api.concurrentCalls[1].inputText.split('combat-report').length - 1, 1);
        assert.equal(parseTurnBlock(h.api.concurrentCalls[1].inputText).ops.length, 1);
        assertScopedReportInput(h.api.concurrentCalls[1].inputText, finished.reportOp);
        assert.ok(notices.some((message) => message.includes(`p7-ledger-${failure}`)));
        await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(writes, 1);
        h.api.concurrentCalls[1].fail('p7-report-generation-interrupted');
        await h.tick();
        assert.equal(h.igs.segmentRunner.load().ok, true);
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'failed');
        const retry = h.igs.retryBackgroundExpeditionTurn(h.id);
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 3);
        assert.equal(h.api.concurrentCalls[2].inputText.split(finished.reportOp.reportId).length - 1, 1);
        assert.equal(h.api.concurrentCalls[2].inputText.split('combat-report').length - 1, 1);
        assert.equal(parseTurnBlock(h.api.concurrentCalls[2].inputText).ops.length, 1);
        assertScopedReportInput(h.api.concurrentCalls[2].inputText, finished.reportOp);
        await h.ready();
        assert.equal((await retry).ok, true);
        const record = h.igs.segmentRunner.getState(h.id);
        assert.equal(record.segmentIndex, 2);
        assert.equal(h.igs.segmentRunner.load().ok, true);
        await opened.session.finish({ allowIncompleteFlip: true });
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 3);
        const view = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(view.pendingOps.filter((op) => op.op === 'combat-report' && op.reportId === finished.reportOp.reportId).length, 1);
        assert.equal(writes, 1);
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const input = h.api.commitCalls.at(-1).input;
        assert.equal(input.split(finished.reportOp.reportId).length - 1, 1, 'model-failure retry publishes a single report across the entire input');
        assertMixedPublishedInput(input, finished.reportOp, mixedOps);
        const published = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(published.pendingOps.length, 0);
        assert.deepEqual(published.authoritative.camp.resources, view.preview.camp.resources);
        assert.deepEqual(published.authoritative.survivors.byId.lead.wounds, view.preview.survivors.byId.lead.wounds);
        assert.deepEqual(published.authoritative.camp.assignments, view.preview.camp.assignments);
        assert.deepEqual(published.authoritative.camp.lots, view.preview.camp.lots);
    } finally { await h.close(); }
});


for (const mode of ['abandon', 'ignore', 'panel-abandon']) test(`F1: engaged P6 ${mode} retains lock and actionable entrance after clear storage failure`, async (t) => {
    const { dom, win } = createFakeReaderDom();
    const api = createP6aConsequenceHost();
    win.AutoCardUpdaterAPI = api;
    const errors = [];
    win.toastr = { error: (message) => errors.push(message) };
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const store = createDraftsStore({ indexedDB: null });
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null,
        logicalSource, draftsStore: store, survivalConfig: getConfig(), autoAttachExplorationPill: false,
        autoAttachCampLauncher: false, autoEnterSurvivalUi: false, startupDelayMs: 60000 });
    let panel = null;
    try {
        const pending = startLegacyGate(igs, { id: 'ev_p6a_gate', title: '净水箱渗漏告警' });
        await new Promise((resolve) => setTimeout(resolve, 20));
        api.concurrentCalls[0].resolve('检查水箱。[surv:event-choices|水箱|水箱|advance::追查::追查]');
        await pending;
        await igs.openImmersiveCampEvent('opening', 'ev_p6a_gate');
        assert.equal(igs.segmentRunner.getState('ev_p6a_gate').engaged, true);
        const storageKey = igs.segmentRunner.getStorageKey();
        const setItem = win.Storage.prototype.setItem;
        let failWrite = true;
        t.mock.method(win.Storage.prototype, 'setItem', function (key, value) {
            if (failWrite && key === storageKey && !JSON.parse(value).records.ev_p6a_gate) throw new Error('p6-clear-full');
            return setItem.call(this, key, value);
        });
        let act;
        if (mode === 'abandon') {
            act = () => igs.abandonImmersiveCampEvent('ev_p6a_gate');
        } else {
            // 真实面板与运行器；仅截取已注册的真实 DOM 处理函数以检查异步返回值。
            let clickHandler;
            const add = win.EventTarget.prototype.addEventListener;
            t.mock.method(win.EventTarget.prototype, 'addEventListener', function (type, listener, ...rest) {
                if (this.id === CAMP_PANEL_ROOT_ID && type === 'click') clickHandler = listener;
                return add.call(this, type, listener, ...rest);
            });
            igs.campPanel.destroy();
            panel = createCampPanel({ global: win, segmentRunner: igs.segmentRunner,
                draftsStore: store, replayCampWithDrafts: (opts) => igs.replayCampWithDrafts(opts) });
            await panel.open({ primaryMode: true });
            const root = win.document.getElementById(CAMP_PANEL_ROOT_ID);
            const button = win.document.createElement('button');
            button.setAttribute('data-camp-action', mode === 'ignore' ? 'ignore-special-event' : 'abandon-immersive-event');
            button.setAttribute('data-event-id', 'ev_p6a_gate');
            root.append(button);
            act = () => clickHandler({ target: button });
        }
        const result = await act();
        assert.equal(result.ok, false);
        assert.equal(result.reason, 'storage-write-error');
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true);
        const toast = win.document.querySelector('[data-camp-toast]')?.textContent || '';
        assert.match(errors.join('\n') + toast, /p6-clear-full/);
        assert.doesNotMatch(errors.join('\n') + toast, /主角行动已解锁/);
        failWrite = false;
        await act();
        assert.equal(igs.segmentRunner.getState('ev_p6a_gate'), null);
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false);
    } finally { panel?.destroy(); await igs.shutdown(); dom.window.close(); }
});


test('F3: malformed persisted draft leaves viewing handoff recoverable by next player action with one saved report', async () => {
    const records = new Map();
    let corruptRead = true;
    const h = await createP7Harness({ backend: { kind: 'memory',
        async get(key) {
            const record = structuredClone(records.get(key));
            if (corruptRead && new Error().stack.includes('handleImmersiveSegmentAction')) {
                corruptRead = false;
                return { ...record, items: null };
            }
            return record;
        },
        async put(key, record) { records.set(key, structuredClone(record)); },
        async delete(key) { records.delete(key); },
        async keys() { return [...records.keys()]; },
    } });
    const notices = [];
    h.win.toastr = { error: (message) => notices.push(message) };
    try {
        await h.ready(); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const mixedOps = await queueMixedCampDrafts(h);
        const opened = await h.igs.survivalCombatHost.open({ kind: 'expedition', combatId: 'story_handoff-read', enemyName: '游荡尸', enemyThreat: 6 });
        const finished = await opened.session.abandon();
        await h.tick();
        assert.equal(finished.ok, true);
        assert.equal(opened.session.state().status, 'done');
        assert.equal((await opened.session.retrySend()).ok, true, 'done session returns the saved report without resending');
        await opened.session.finish();
        assert.ok(notices.some((message) => message.includes('null')));
        assert.ok(notices.some((message) => message.includes('可继续行动。') && !message.includes('段落重试')));
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'viewing');
        assert.equal(h.api.concurrentCalls.length, 1);
        corruptRead = false;
        let view = await h.igs.replayCampWithDrafts({ force: true });
        const settledState = view.preview;
        assert.equal(view.pendingOps.filter((op) => op.op === 'combat-report' && op.reportId === finished.reportOp.reportId).length, 1);
        const continued = h.igs.submitBackgroundExpeditionTurn({ expId: h.id, playerText: '战后继续检查仓库' });
        await h.tick(); await h.ready();
        assert.equal(h.api.concurrentCalls.at(-1).inputText.split(finished.reportOp.reportId).length - 1, 1);
        assert.equal(h.api.concurrentCalls.at(-1).inputText.split('combat-report').length - 1, 1);
        assertScopedReportInput(h.api.concurrentCalls.at(-1).inputText, finished.reportOp);
        assert.equal((await continued).ok, true);
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const input = h.api.commitCalls.at(-1).input;
        assert.equal(input.split(finished.reportOp.reportId).length - 1, 1);
        assertMixedPublishedInput(input, finished.reportOp, mixedOps);
        const packed = parseTurnBlock(input);
        assert.equal(packed.ops.filter((op) => op.op === 'combat-report' && op.reportId === finished.reportOp.reportId).length, 1);
        view = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(view.pendingOps.length, 0, 'all published drafts are cleared');
        assert.deepEqual(view.authoritative.camp.resources, settledState.camp.resources);
        assert.deepEqual(view.authoritative.survivors.byId.lead.wounds, settledState.survivors.byId.lead.wounds);
        assert.deepEqual(view.authoritative.camp.assignments, settledState.camp.assignments);
        assert.deepEqual(view.authoritative.camp.lots, settledState.camp.lots);
        assert.equal(h.api.commitCalls.reduce((count, call) => count + parseTurnBlock(call.input).ops.filter((op) => op.op === 'combat-report' && op.reportId === finished.reportOp.reportId).length, 0), 1);
    } finally { await h.close(); }
});

test('F3: bootstrap observes report snapshot write failure without reopening combat settlement', async (t) => {
    const h = await createP7Harness();
    const errors = [];
    h.win.toastr = { error: (message) => errors.push(message) };
    try {
        await h.ready(); await h.departure;
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const setItem = h.win.Storage.prototype.setItem;
        let failWrite = true;
        t.mock.method(h.win.Storage.prototype, 'setItem', function (key, value) {
            const rec = key === h.igs.segmentRunner.getStorageKey() ? JSON.parse(value).records[h.id] : null;
            if (failWrite && rec) throw new Error('handoff-snapshot-full');
            return setItem.call(this, key, value);
        });
        const opened = await h.igs.survivalCombatHost.open({ kind: 'expedition', combatId: 'story_snapshot-handoff', enemyName: '游荡尸', enemyThreat: 6 });
        const finished = await opened.session.abandon();
        await h.tick();
        assert.equal(finished.ok, true);
        assert.equal(opened.session.state().status, 'done');
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'failed');
        assert.ok(errors.some((message) => message.includes('handoff-snapshot-full')));
        assert.ok(errors.some((message) => message.includes('请使用段落重试入口。') && !message.includes('可继续行动')));
        assert.equal(h.api.concurrentCalls.length, 1);
        assert.equal((await opened.session.retrySend()).ok, true, 'done session returns the saved report without resending');
        const settled = await h.igs.replayCampWithDrafts({ force: true });
        await h.igs.campPanel.refresh();
        const retryButton = h.win.document.querySelector('[data-camp-event-status-bar="failed"] [data-camp-action="retry-immersive-event"]');
        assert.ok(retryButton, 'real camp map HUD renders failed segment retry button');
        retryButton.click();
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 1, 'persistent storage failure blocks retry model call');
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'failed');
        assert.equal(h.igs.segmentRunner.getState(h.id).lastError.code, 'storage-write-error');
        assert.match(h.igs.segmentRunner.getState(h.id).retrySnapshot.playerText, /承接刚结束的战斗/);
        failWrite = false;
        await h.igs.campPanel.refresh();
        const recoveredRetryButton = h.win.document.querySelector('[data-camp-event-status-bar="failed"] [data-camp-action="retry-immersive-event"]');
        assert.ok(recoveredRetryButton);
        recoveredRetryButton.click();
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2);
        assert.equal(h.api.concurrentCalls[1].inputText.split(finished.reportOp.reportId).length - 1, 1);
        await h.tick(); await h.ready();
        assert.equal(h.igs.segmentRunner.getState(h.id).phase, 'segment-ready');
        await h.igs.openImmersiveCampEvent('continue', h.id);
        const input = h.api.commitCalls.at(-1).input;
        assert.equal(input.split(finished.reportOp.reportId).length - 1, 1);
        assert.equal(input.split('combat-report').length - 1, 1);
        assert.equal(parseTurnBlock(input).ops.filter((op) => op.op === 'combat-report').length, 1);
        const published = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(published.pendingOps.filter((op) => op.op === 'combat-report').length, 0);
        assert.deepEqual(published.authoritative.camp.resources, settled.preview.camp.resources);
        assert.deepEqual(published.authoritative.survivors.byId.lead.wounds, settled.preview.survivors.byId.lead.wounds);
        await opened.session.finish();
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2, 'recovered handoff never settles again');
    } finally { await h.close(); }
});

test('营地三项处置无收束按钮，自定义行动后的结案楼自动落账一次并回到营地', async () => {
    const { dom, win } = createFakeReaderDom();
    win.document.querySelector('#igs-overlay').remove();
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    win.scrollTo = () => {};
    const api = createMockHost();
    win.AutoCardUpdaterAPI = api;
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const igs = bootstrapIGS({ global: win, indexedDB: null,
        logicalSource, survivalConfig: getConfig(), autoAttachExplorationPill: false,
        autoAttachCampLauncher: false, autoEnterSurvivalUi: false,
        startupDelayMs: 60000 });
    const tick = () => new Promise(resolve => setTimeout(resolve, 80));
    try {
        const id = 'ev_p6_gate';
        const opening = startLegacyGate(igs, { id, title: '东门铁网异响' });
        await waitForGate(() => api.concurrentCalls[0]);
        api.concurrentCalls[0].resolve(gateOpening);
        await opening;
        await igs.openImmersiveCampEvent('opening', id);
        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
        const dock = win.document.querySelector('[data-sh-event-dock="segment"]');
        assert.equal(dock.querySelectorAll('button').length, 3);
        assert.equal(dock.querySelector('[data-sh-action="conclude-event"]'), null);
        igs.secondaryLlm.request = encodeGate;
        const next = igs.submitReaderInput('绑好松动的铁网，放行哨兵');
        await waitForGate(() => api.concurrentCalls[1]);
        const { opts, inputText } = api.concurrentCalls[1];
        assert.equal(opts.previewOnly, true);
        assert.equal(inputText, '绑好松动的铁网，放行哨兵');
        const guide = opts.turnPrompts.find(p => p.id === 'igs-survival-event-segment-guide').content;
        assert.ok(guide.includes(`[surv:event-resolve|${id}|供结局弹窗使用的 60–120 字结局叙述]`));
        assert.doesNotMatch(guide, /advance::|最大段数/);
        api.concurrentCalls[1].resolve(`风停了，铁网牢牢固定在木桩上。[surv:morale|+1|东门安定][surv:event-resolve|${id}|${gateOutcome}]`);
        await next;
        assert.equal((await igs.openImmersiveCampEvent('continue', id)).ok, true);
        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 3 });
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true);
        assert.equal(win.document.querySelector('[data-sh-event-dock="conclusion"] button').textContent.trim(), '返回营地');
        await waitForGate(() => win.document.querySelector('[data-camp-event-outcome-modal]'));
        assert.equal(win.document.querySelector('[data-sh-action="conclude-event"]'), null);
        assert.equal(api.commitCalls.length, 2);
        assert.equal(igs.segmentRunner.getState(id).phase, SEGMENT_PHASES.RESOLVED);
        assert.equal(win.document.querySelector('[data-sh-action="confirm-event-outcome"]'), null);
        const view = await igs.replayCampWithDrafts({ force: true });
        assert.equal(view.authoritative.events.byId[id].status, 'resolved');
        assert.equal(view.pendingOps.filter(op => op.op === 'event-resolve').length, 0);
        assert.equal(igs.segmentRunner.isProtagonistLocked(), false);
        assert.equal(igs.campPanel.getState().open, true);
        const modal = win.document.querySelector('[data-camp-event-outcome-modal]');
        assert.ok(modal.textContent.includes(gateOutcome));
        assert.equal(modal.querySelector('[data-camp-action="open-outcome-story"]').dataset.turnOrdinal, '3');
        modal.querySelector('[data-camp-action="close-event-outcome"]').click();
        for (let i = 0; i < 15 && modal.isConnected; i++) await tick();
        assert.equal(win.document.querySelector('[data-camp-event-outcome-modal]'), null);
        assert.equal(igs.campPanel.getState().open, true);
        assert.equal(api.concurrentCalls.length, 2);
    } finally { await igs.shutdown(); dom.window.close(); }
});

test('旧带队探险保留推进兼容，按返营标签一次结算', async () => {
    const h = await createP7Harness({ legacy: true });
    try {
        await h.igs.submitReaderInput('沿仓库后门追踪脚印');
        await h.tick();
        await h.ready();
        await h.igs.openImmersiveCampEvent('continue', h.id);
        h.igs.survivalIgsHud.setReaderLastPage(true);
        const doc = h.win.document;
        assert.equal(doc.querySelector('[data-sh-action="conclude-event"]'), null);
        const advance = doc.querySelector('[data-choice-type="advance"]');
        assert.ok(advance);
        advance.click();
        await h.tick();
        assert.equal(h.api.concurrentCalls.length, 2);
        const prompt = h.api.concurrentCalls[1].opts.turnPrompts.map(p => p.content).join('\n');
        assert.match(prompt, /未返营时文末输出/);
        assert.doesNotMatch(prompt, /主角带队探险 · 出发|本段必须完成返营|本事件预计|预期篇幅/);
        await h.ready(`小队平安抵达。[surv:exp-return|${h.id}|带回补给]`);
        h.igs.survivalIgsHud.setReaderLastPage(true);
        const finish = doc.querySelector('[data-sh-action="confirm-event-outcome"]');
        finish.click();
        finish.click();
        await h.tick();
        const after = await h.igs.replayCampWithDrafts({ force: true });
        assert.equal(after.authoritative.expeditions.byId[h.id].status, 'returned');
        assert.equal(after.pendingOps.filter(op => op.op === 'expedition-return').length, 0);
        assert.equal(h.igs.segmentRunner.isProtagonistLocked(), false);
        assert.equal(h.api.commitCalls.length, 2);
        assert.equal(h.api.concurrentCalls.length, 2);
        assert.equal(h.igs.campPanel.getState().open, true);
        assert.match(doc.querySelector('[data-camp-event-outcome-modal]').textContent, /探险结果/);
    } finally { await h.close(); }
});

test('自动结案：只计结案楼末页、回翻和关闭取消、重开后按字数停留并转场；与点击并发只提交一次', async t => {
    const { createSurvivalIgsHud } = await import('../src/visual/survival/survival-igs-hud.js');
    const { dom, win } = createFakeReaderDom();
    const hud = createSurvivalIgsHud({ global: win });
    t.after(() => { hud.destroy(); dom.window.close(); });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const clock = t.mock.timers;
    const overlay = win.document.getElementById('igs-overlay');
    const text = win.document.createElement('div');
    text.id = 'igs-text';
    overlay.append(text);
    let confirmed = 0;
    const ending = { mode: 'conclusion', kind: 'camp-event', returnLabel: '返回营地', targetOrdinal: 3, startAtEnd: false,
        onConfirmOutcome: () => { confirmed++; hud.setEventStageOverlay(null); } };
    const page = (id = 3, last = true) => hud.setReaderLastPage(last, { messageId: id });
    hud.setEventStageOverlay(ending);
    page(2);
    clock.tick(8000);
    assert.equal(hud.getEventStageOverlay().mode, 'conclusion');
    page();
    clock.tick(1999);
    page(3, false);
    clock.tick(8000);
    assert.equal(hud.getEventStageOverlay().mode, 'conclusion');
    page();
    overlay.remove();
    clock.tick(8000);
    assert.equal(hud.getEventStageOverlay().mode, 'conclusion');
    win.document.body.append(overlay);
    for (const [length, dwell] of [[1, 2000], [102, 6000], [36, 3000]]) {
        text.textContent = '字'.repeat(length);
        page();
        clock.tick(dwell - 1);
        page();
        assert.equal(hud.getEventStageOverlay().mode, 'conclusion');
        clock.tick(1);
        assert.equal(hud.getEventStageOverlay().mode, 'waiting');
        assert.match(overlay.textContent, /返回营地……/);
        if (length !== 36) {
            page(3, false);
            assert.doesNotMatch(overlay.textContent, /返回营地……/);
        }
    }
    clock.tick(999);
    assert.match(overlay.textContent, /返回营地……/);
    assert.equal(confirmed, 0);
    clock.tick(1);
    await Promise.resolve();
    assert.equal(confirmed, 1);
    hud.setEventStageOverlay(ending);
    page();
    clock.tick(2999);
    const finish = overlay.querySelector('[data-sh-action="confirm-event-outcome"]');
    finish.click();
    finish.click();
    clock.tick(1);
    await Promise.resolve();
    assert.equal(confirmed, 2);
    clock.tick(8000);
    assert.equal(confirmed, 2);
});

const gateOpening = '[igs-scene:砖窑营地|黄昏|阴]\n风里传来铁网撞击声。[surv:event-choices|东门铁网异响|东门|settle::加派哨兵::轮流驻守::守住东门。::士气+1|settle::加固铁网::取来铁丝::修好了东门。::废铁-1|settle::封闭东门::改走侧门::东门暂时封闭。::士气-1]';
const gateOutcome = '营长用铁丝重新绑紧东门的围网，又让哨兵绕着木桩检查了一圈。风从荒地吹来，铁网不再发出刺耳的响动。值夜的人点亮了门岗的灯，营地渐渐安静下来。';

for (const result of [gateOutcome, '']) {
    test(`自动结案：营地点击立即返回，弹窗使用${result ? '结果栏' : '正文摘录'}，不另发结案请求`, async t => {
        const { igs, api, id, doc, request } = await openGateStory(t);
        const before = await igs.replayCampWithDrafts();
        const next = result ? igs.submitReaderInput('修好东门后放行')
            : igs.segmentRunner.chooseOption(id, { id: 'old', type: 'advance', label: '修好东门后放行' });
        await waitForGate(() => api.concurrentCalls[1]);
        const body = '风停了，铁网已被固定。';
        api.concurrentCalls[1].resolve(`${body}[surv:morale|+1|门岗恢复][surv:event-resolve|${id}|${result}]`);
        await next;
        assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), result ? ['event-settlement'] : []);
        assert.equal((await igs.openImmersiveCampEvent('continue', id)).ok, true);
        igs.survivalIgsHud.setReaderLastPage(true, { messageId: 3 });
        const dock = doc.querySelector('[data-sh-event-dock="conclusion"]');
        assert.equal(dock.querySelectorAll('button').length, 1);
        assert.match(dock.textContent, /营地士气 \+1\s*返回营地/);
        assert.equal(dock.classList.contains('igs-sh-cinema'), false);
        dock.querySelector('button').click();
        assert.equal(doc.querySelector('[data-event-transition]'), null);
        await waitForGate(() => doc.querySelector('[data-camp-event-outcome-modal]'));
        const modal = doc.querySelector('[data-camp-event-outcome-modal]');
        assert.ok(modal.textContent.includes(result || body));
        assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), result ? ['event-settlement'] : []);
        const view = await igs.replayCampWithDrafts({ force: true });
        assert.equal(view.preview.camp.morale, before.preview.camp.morale + 1);
        assert.equal(view.authoritative.events.byId[id].status, 'resolved');
        assert.equal(api.concurrentCalls.length, 2);
        assert.equal(api.commitCalls.length, 2);
    });
}

async function openGateStory(t) {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost();
    const reader = createFakeIgsUi();
    win.AutoCardUpdaterAPI = api;
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const igs = bootstrapIGS({ global: win, igsUi: reader, indexedDB: null, logicalSource, survivalConfig: getConfig(),
        // 排除回营地时独立的导演预取，直接监测完整副请求通道。
        campEventDirector: {}, campChatterDirector: {},
        autoAttachExplorationPill: false, autoAttachCampLauncher: false, autoEnterSurvivalUi: false,
        startupDelayMs: 60000 });
    t.after(async () => { await igs.shutdown(); dom.window.close(); });
    const id = 'ev_p6_gate';
    const request = t.mock.method(igs.secondaryLlm, 'request', encodeGate);
    const opening = startLegacyGate(igs, { id, title: '东门铁网异响' });
    await waitForGate(() => api.concurrentCalls[0]);
    api.concurrentCalls[0].resolve(gateOpening);
    await opening;
    await igs.openImmersiveCampEvent('opening', id);
    igs.survivalIgsHud.setReaderLastPage(true, { messageId: 2 });
    assert.equal(reader.openedReaders.at(-1).messageId, 2);
    return { igs, api, id, doc: win.document, request };
}

async function waitForGate(fn) {
    for (let i = 0; i < 200; i++) {
        if (fn()) return;
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail(`未等到 ${fn}`);
}

test('全结案预设：重放与 HUD 正常，只有自定义输入推进，本地处置不发新请求', async t => {
    const { igs, api, doc, id, request } = await openGateStory(t);
    const dock = () => doc.querySelector('[data-sh-event-dock="segment"]');
    assert.equal(dock().querySelectorAll('[data-choice-type="settle"]').length, 3);
    assert.doesNotMatch(dock().textContent + api.turns.at(-1).body + igs.segmentRunner.getState(id).title, /推荐|建议|最佳|本事件预计/);
    const next = igs.submitReaderInput('走近查看');
    await waitForGate(() => api.concurrentCalls[1]);
    api.concurrentCalls[1].resolve('门外露出一截断锁。[surv:event-choices|东门|断锁|settle::换锁::换上新锁::新锁拴好了。::废铁-1|settle::插销::装上插销::插销固定了。::士气+1|settle::加岗::加强巡逻::门口有人守着。::士气+1]');
    await next;
    assert.equal(igs.segmentRunner.getState(id).phase, 'segment-ready');
    assert.equal((await igs.openImmersiveCampEvent('continue', id)).ok, true);
    igs.survivalIgsHud.setReaderLastPage(true, { messageId: 3 });
    assert.deepEqual(igs.segmentRunner.getState(id).choices.map(c => c.type), ['settle', 'settle', 'settle']);
    assert.equal(dock().querySelectorAll('[data-choice-type="settle"]').length, 3);
    assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), ['event-settlement']);
    assert.equal(dock().querySelectorAll('button').length, 3);
    dock().querySelector('[data-choice-type="settle"]').click();
    await waitForGate(() => doc.querySelector('[data-camp-event-outcome-modal]'));
    assert.equal(api.concurrentCalls.length, 2);
    assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), ['event-settlement']);
    assert.equal((await igs.replayCampWithDrafts({ force: true })).preview.events.byId[id].status, 'resolved');
});

async function openGateCamp(t) {
    const { dom, win } = createFakeReaderDom();
    const api = createMockHost();
    win.AutoCardUpdaterAPI = api;
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null, logicalSource, survivalConfig: getConfig(),
        campEventDirector: {}, campChatterDirector: {}, autoAttachExplorationPill: false, autoAttachCampLauncher: false,
        autoEnterSurvivalUi: false, startupDelayMs: 60000 });
    t.after(async () => { await igs.shutdown(); dom.window.close(); });
    const request = t.mock.method(igs.secondaryLlm, 'request', async () => 'bad json');
    await igs.openCampMain({ tab: 'build' });
    const query = selector => win.document.querySelector(selector);
    const pin = () => query('.igs-iso-event-bubble[data-event-id="ev_p6_gate"]');
    pin().click();
    return { igs, api, query, pin, request };
}

test('D3：关闭不算选择，再开后选择预设，仅本地结算一次，不触发任何模型请求', async t => {
    const { igs, api, query, pin, request } = await openGateCamp(t);
    const before = (await igs.replayCampWithDrafts()).preview.camp.morale;
    query('[data-camp-action="close-special-event"]').click();
    assert.equal(query('[data-camp-event-modal]'), null);
    assert.equal((await igs.replayCampWithDrafts()).preview.events.byId.ev_p6_gate.status, 'active');
    pin().click();
    query('[data-choice-id="c_calm"]').click();
    await waitForGate(() => query('[data-camp-event-outcome-modal]'));
    assert.match(query('[data-camp-event-outcome-modal]').textContent, /迷路拾荒者/);
    const view = await igs.replayCampWithDrafts({ force: true });
    assert.equal(view.preview.camp.morale, before + 3);
    assert.equal(view.preview.events.byId.ev_p6_gate.status, 'resolved');
    assert.equal(api.concurrentCalls.length, 0);
    assert.equal(request.mock.callCount(), 0);
    assert.equal(igs.segmentRunner.isProtagonistLocked(), false);
});

test('D3：三次编码失败不发布正文，中断可重试、放弃', async t => {
    const { igs, api, query, pin, request } = await openGateCamp(t);
    const before = (await igs.replayCampWithDrafts()).preview.camp.morale;
    query('[data-camp-event-custom-input]').value = '仔细查看';
    query('[data-camp-action="resolve-special-event-custom"]').click();
    for (let i = 0; i < 2; i++) {
        await waitForGate(() => api.concurrentCalls[i]);
        api.concurrentCalls[i].resolve('[surv:morale|+2|发现线索]' + gateOpening);
        await waitForGate(() => pin()?.textContent.includes('推演中断'));
        assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), Array((i + 1) * 3).fill('event-settlement'));
        assert.equal(api.commitCalls.length, 0);
        assert.equal((await igs.replayCampWithDrafts({ force: true })).preview.camp.morale, before);
        assert.equal(igs.segmentRunner.isProtagonistLocked(), true);
        pin().click();
        const panel = query('[data-event-recovery="failed"]');
        assert.match(panel.textContent, /推演中断.*重试.*放弃/s);
        panel.querySelector(`[data-camp-action="${i ? 'abandon' : 'retry'}-immersive-event"]`).click();
    }
    await waitForGate(() => !igs.segmentRunner.isProtagonistLocked());
    assert.equal((await igs.replayCampWithDrafts()).preview.events.byId.ev_p6_gate.status, 'auto-resolved');
});

async function playCustomEnding(t, { body, ending, effects }) {
    const { dom, win } = createFakeReaderDom();
    const api = createP6aConsequenceHost();
    win.AutoCardUpdaterAPI = api;
    const logicalSource = createLogicalChatSource(() => api);
    await logicalSource.read();
    const igs = bootstrapIGS({ global: win, igsUi: createFakeIgsUi(), indexedDB: null, logicalSource, survivalConfig: getConfig(),
        campEventDirector: {}, campChatterDirector: {}, autoAttachExplorationPill: false, autoAttachCampLauncher: false,
        autoEnterSurvivalUi: false, startupDelayMs: 60000 });
    t.after(async () => { await igs.shutdown(); dom.window.close(); });
    const request = t.mock.method(igs.secondaryLlm, 'request', async () => JSON.stringify([{ effects }]));
    const view = await igs.replayCampWithDrafts();
    const linkedEvent = view.preview.events.byId.ev_p6a_gate;
    const flight = igs.startCampEventAction({ linkedEvent, view, text: '修好水箱，把工具还给同伴。' });
    await waitForGate(() => api.concurrentCalls.length === 1);
    api.concurrentCalls[0].resolve(`${body}[surv:event-resolve|${linkedEvent.id}|${ending}]`);
    assert.equal((await flight).ok, true);
    assert.equal(api.commitCalls.length, 0);
    assert.deepEqual(request.mock.calls.map(c => c.arguments[1].leaseKey), ['event-settlement']);
    const input = JSON.parse(request.mock.calls[0].arguments[0].user);
    assert.deepEqual(input.participants, ['m1']);
    assert.equal(input.ending, ending);
    assert.equal(JSON.stringify(input).includes(body), false);
    assert.equal((await igs.openImmersiveCampEvent('continue', linkedEvent.id)).ok, true);
    assert.equal(api.commitCalls.length, 1);
    const ops = parseTurnBlock(api.commitCalls[0].input).ops.filter(op => op.op === 'event-resolve');
    assert.equal(ops.length, 1);
    const after = await igs.replayCampWithDrafts({ force: true });
    assert.equal(after.authoritative.events.byId[linkedEvent.id].status, 'resolved');
    assert.equal(after.pendingOps.filter(op => op.op === 'event-resolve').length, 0);
    return { before: view.authoritative, after: after.authoritative, settled: ops[0].presetChoice.effects };
}

test('D3：首段结案，正文抢收木料和结局回收净水各入账一次', async t => {
    const { before, after, settled } = await playCustomEnding(t, {
        body: '我收起水箱旁的干木板。[surv:res|wood|+2|抢收木板]',
        ending: '水箱的接口已经拧紧，接缝不再渗漏。守在旁边的同伴把接水盆端到滤网边，将刚才接住的清水重新滤过，装进干净的水壶里，一起交回仓库。',
        // 结局编码不能按导演规则把字符串转成数字，也不能把非参与角色的好感改指 m1。
        effects: { resources: { water: 3, food: '2' }, favorTarget: 'lead', favorDelta: 4 },
    });
    assert.deepEqual(settled, { resources: { water: 3 } });
    assert.equal(after.camp.resources.wood, before.camp.resources.wood + 2);
    assert.equal(after.camp.resources.water, before.camp.resources.water + 3);
});

test('D3：同楼同种资源不同数量，结局新增的木料不被正文吞掉', async t => {
    const { before, after, settled } = await playCustomEnding(t, {
        body: '我收起水箱旁的干木板。[surv:res|wood|+2|抢收木板]',
        ending: '修完水箱后，众人把不再需要的旧支架也拆了下来。几根结实的横梁取下铁钉后还能派上用场，值守的同伴把它们另捆成一束送到了木料仓。',
        effects: { resources: { wood: 3 } },
    });
    assert.deepEqual(settled.resources, { wood: 3 });
    assert.equal(after.camp.resources.wood, before.camp.resources.wood + 5);
});

test('D3：同楼结果重复正文的同一人好感，只兑现正文一次，不再附加结局信任', async t => {
    const { before, after, settled } = await playCustomEnding(t, {
        body: '我替同伴接过沉重的扳手。[surv:favor|m1|+2|帮忙修好水箱]',
        ending: '同伴把最后一颗螺丝拧紧，擦干手上的水，临走前特意道谢。刚才我替他接过沉重的扳手，帮忙修好水箱，他对我的态度也比先前亲切了些。',
        effects: { favorDelta: 2 },
    });
    assert.deepEqual(settled, {});
    assert.equal(after.survivors.byId.m1.dims.好感, before.survivors.byId.m1.dims.好感 + 2);
    assert.equal(after.survivors.byId.m1.dims.信任, before.survivors.byId.m1.dims.信任);
});