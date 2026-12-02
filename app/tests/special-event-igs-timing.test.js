import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { IGS_HUD_ROOT_ID } from '../src/visual/survival/survival-igs-hud.js';

function createDemoSurvivalConfig() {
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

function createDeferredSpecialEventHost() {
    const startBlock = formatTurnBlock({
        batchId: 'b_ev_start',
        ops: [
            {
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'seed_ev_timing',
                protagonist: { name: '林野', occupation: '退役工兵' },
            },
            { v: 1, op: 'clock', advance: 1, reason: '推进到上午触发特殊事件' },
        ],
        brief: '第1天，旧砖窖营火已建成。',
    });
    assert.equal(startBlock.ok, true);

    const turns = [{
        turnId: 't-prev-unrelated',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${startBlock.block}`,
        body: '[igs-scene:旧砖窖营火|清晨|灰烬阴天]\n[igs-char:老陶|平和|这是上一轮完全不相干的旧对话！]',
        createdAt: 1000,
    }];
    const listeners = new Set();
    let revision = 1;
    let status = 'published';
    let pendingSubmit = null;

    const buildSnapshot = () => {
        const head = turns[turns.length - 1];
        return {
            protocolVersion: 1,
            sessionId: 'sess-ev-timing',
            branchId: 'main',
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            headTurnId: head.turnId,
            revision,
            status,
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
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: buildSnapshot() }; },
            async readHistory() {
                return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
            },
            subscribe(listenerOrReq, maybeListener) {
                const listener = typeof listenerOrReq === 'function' ? listenerOrReq : maybeListener;
                if (typeof listener === 'function') {
                    listeners.add(listener);
                }
                const unsubscribe = () => { if (typeof listener === 'function') listeners.delete(listener); };
                return unsubscribe;
            },
        },
        submitZeroLayerInput(inputText) {
            const d = createDeferred();
            pendingSubmit = {
                inputText: String(inputText || ''),
                finishSuccess(bodyText) {
                    const nextOrdinal = turns.length + 1;
                    const turnId = `t-new-${nextOrdinal}`;
                    turns.push({
                        turnId,
                        parentTurnId: turns[turns.length - 1].turnId,
                        ordinal: nextOrdinal,
                        input: String(inputText || ''),
                        body: bodyText,
                        createdAt: Date.now(),
                    });
                    revision += 1;
                    status = 'published';
                    emit();
                    d.resolve({ ok: true, turnId });
                },
                finishFailure(reason = 'mock-llm-error') {
                    status = 'published';
                    d.resolve({ ok: false, reason, message: '模拟正文模型超时' });
                },
            };
            return d.promise;
        },
        getPendingSubmit: () => pendingSubmit,
    };
    return api;
}

test('special event waits for generation to finish before closing camp and opening IGS (never pops up previous unrelated dialogue)', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    const api = createDeferredSpecialEventHost();
    win.AutoCardUpdaterAPI = api;
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-ev-timing',
            name1: 'User',
            chat: [{ is_user: false, mes: '<start>开场白</start>' }],
            characters: [{ name: '末日求生卡', data: { extensions: {} } }],
            characterId: 0,
        }),
    };

    const openedReaders = [];
    const fakeIgsUi = {
        openReader(payload) {
            openedReaders.push({
                mode: payload?.mode || 'web',
                messageId: payload?.messageId,
                text: String(payload?.text || payload?.source || payload?.rawText || ''),
            });
            return { ok: true };
        },
        closeReader() { return { ok: true }; },
        getState() { return { activeReader: openedReaders.length ? { mode: 'web' } : null }; },
        refreshCurrentScene() {},
        destroy() {},
    };

    const instance = bootstrapIGS({
        global: win,
        igsUi: fakeIgsUi,
        indexedDB: null,
        startupDelayMs: 0,
        autoEnterSurvivalUi: false,
        survivalConfig: createDemoSurvivalConfig(),
    });

    try {
        await instance.logicalSource.read();
        await instance.openCampMain({ tab: 'build' });
        await new Promise((r) => setTimeout(r, 30));

        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(campEl, 'camp panel should be mounted');
        assert.equal(campEl.getAttribute('data-open'), '1');

        // 触发一个处于 active 状态的营地特殊事件
        const view = await instance.replayCampWithDrafts();
        const activeEv = Object.values(view.preview?.events?.byId || {}).find((e) => e && e.status === 'active');
        assert.ok(activeEv, 'an active special event should exist on Day 1');

        // 点击地图上的特殊事件标记打开详情弹窗，再点击「前往处理」
        const pin = campEl.querySelector(`[data-camp-action="open-special-event"][data-event-id="${activeEv.id}"]`)
            || campEl.querySelector('[data-camp-action="open-special-event"]');
        assert.ok(pin, 'special event trigger button should exist');
        pin.click();
        await new Promise((r) => setTimeout(r, 20));

        const goBtn = campEl.querySelector('[data-camp-action="trigger-special-event"]');
        assert.ok(goBtn, '前往处理 button should exist in special event modal');
        goBtn.click();
        await new Promise((r) => setTimeout(r, 40));

        // 1. 生成尚未完成时：绝不能提前弹出 IGS（更不能展示上一轮「老陶」不相干对话！），必须停留在据点并展示生成等待条
        assert.ok(api.getPendingSubmit(), 'special event turn should be in flight');
        assert.equal(openedReaders.length, 0, 'IGS must NOT pop up while special event is still generating');
        assert.equal(campEl.getAttribute('data-open'), '1', 'camp panel must stay open while generating');

        const hudEl = win.document.getElementById(IGS_HUD_ROOT_ID);
        assert.ok(hudEl, 'survival HUD should mount diegetic activity banner');
        const pendingBanner = hudEl.querySelector('[data-turn-pending="generating"]');
        assert.ok(pendingBanner, 'diegetic activity banner must be visible over camp panel while waiting');
        assert.match(pendingBanner.textContent, /正在处理/);
        assert.equal(pendingBanner.textContent.includes('正在生成'), false, 'must NOT expose developer jargon 正在生成');
        assert.equal(pendingBanner.textContent.includes('自动弹出 IGS'), false, 'must NOT expose developer jargon 自动弹出 IGS');

        // 1b. 主角小人必须已跑往事件位置（data-phase="event-handle"），且事件现场标牌保持处理中状态而非消失
        const leadRoamer = campEl.querySelector('[data-camp-roamer-id="lead"]');
        assert.ok(leadRoamer, 'protagonist roamer must remain visible on camp map while handling event');
        assert.equal(leadRoamer.getAttribute('data-phase'), 'event-handle', 'protagonist roamer must enter event-handle phase toward event site');
        const handlingPin = campEl.querySelector('.igs-iso-event-bubble[data-handling="1"]');
        assert.ok(handlingPin, 'event site should display handling beacon while protagonist is responding');

        // 2. 模拟新回合生成完成并发布：此时才自动关闭据点并弹出 IGS，且展示的必须是新事件正文
        api.getPendingSubmit().finishSuccess(
            `[igs-scene:旧砖窖营火|上午|风沙]\n[igs-char:林野|警惕|特殊事件「${activeEv.title}」现场已经稳住！]`,
        );
        await new Promise((r) => setTimeout(r, 80));

        assert.equal(campEl.getAttribute('data-open'), '0', 'camp panel closes only after generation finishes');
        assert.equal(openedReaders.length, 1, 'IGS should pop up exactly once after generation completes');
        assert.equal(openedReaders[0].messageId, 2, 'IGS must open the newly generated turn 2, not previous turn 1');
        assert.equal(hudEl.querySelector('[data-turn-pending]'), null, 'generating banner clears once IGS opens');
    } finally {
        await instance.shutdown();
        dom.window.close();
    }
});

test('special event keeps camp open and never pops up stale IGS when generation fails', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    const api = createDeferredSpecialEventHost();
    win.AutoCardUpdaterAPI = api;
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-ev-fail',
            name1: 'User',
            chat: [{ is_user: false, mes: '<start>开场白</start>' }],
            characters: [{ name: '末日求生卡', data: { extensions: {} } }],
            characterId: 0,
        }),
    };

    const openedReaders = [];
    const fakeIgsUi = {
        openReader(payload) { openedReaders.push(payload); return { ok: true }; },
        closeReader() { return { ok: true }; },
        getState() { return { activeReader: null }; },
        refreshCurrentScene() {},
        destroy() {},
    };

    const instance = bootstrapIGS({
        global: win,
        igsUi: fakeIgsUi,
        indexedDB: null,
        startupDelayMs: 0,
        autoEnterSurvivalUi: false,
        survivalConfig: createDemoSurvivalConfig(),
    });

    try {
        await instance.logicalSource.read();
        await instance.openCampMain({ tab: 'build' });
        await new Promise((r) => setTimeout(r, 30));

        const campEl = win.document.getElementById(CAMP_PANEL_ROOT_ID);
        campEl.querySelector('[data-camp-action="open-special-event"]').click();
        await new Promise((r) => setTimeout(r, 20));
        campEl.querySelector('[data-camp-action="trigger-special-event"]').click();
        await new Promise((r) => setTimeout(r, 40));

        assert.ok(api.getPendingSubmit());
        api.getPendingSubmit().finishFailure('llm-timeout');
        await new Promise((r) => setTimeout(r, 60));

        assert.equal(openedReaders.length, 0, 'failed special event must NEVER pop up stale previous IGS dialogue');
        assert.equal(campEl.getAttribute('data-open'), '1', 'camp panel remains open so player can retry');
        const errBanner = win.document.getElementById(IGS_HUD_ROOT_ID)?.querySelector('[data-turn-pending="error"]');
        assert.ok(errBanner, 'error banner with retry button should display');
    } finally {
        await instance.shutdown();
        dom.window.close();
    }
});

test('zero-layer reader never triggers resumeReply recovery popup on host generation events or failed submit', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"><div class="mes" mesid="0" is_user="false"><div class="mes_text">&lt;start&gt;开场白&lt;/start&gt;</div></div></div></body></html>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    const api = createDeferredSpecialEventHost();
    let submitCount = 0;
    const origSubmit = api.submitZeroLayerInput.bind(api);
    api.submitZeroLayerInput = (text) => {
        submitCount += 1;
        return origSubmit(text);
    };
    win.AutoCardUpdaterAPI = api;

    const eventHandlers = new Map();
    const eventSource = {
        on(name, fn) {
            if (!eventHandlers.has(name)) eventHandlers.set(name, new Set());
            eventHandlers.get(name).add(fn);
        },
        off(name, fn) { eventHandlers.get(name)?.delete(fn); },
        removeListener(name, fn) { eventHandlers.get(name)?.delete(fn); },
        emit(name, ...args) {
            for (const fn of [...(eventHandlers.get(name) || [])]) fn(...args);
        },
    };
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-zl-no-resume',
            name1: 'User',
            chat: [{ is_user: false, mes: '<start>开场白</start>' }],
            characters: [{ name: '末日求生卡', data: { extensions: {} } }],
            characterId: 0,
            eventSource,
            event_types: {
                GENERATION_STARTED: 'generation_started',
                GENERATION_ENDED: 'generation_ended',
                GENERATION_STOPPED: 'generation_stopped',
                GENERATION_FAILED: 'generation_failed',
            },
        }),
    };

    const instance = bootstrapIGS({
        global: win,
        indexedDB: null,
        startupDelayMs: 0,
        autoEnterSurvivalUi: false,
        survivalConfig: createDemoSurvivalConfig(),
    });

    try {
        await instance.logicalSource.read();
        const opened = await instance.openLatestAvailable('web', { skipTitle: true });
        assert.equal(opened.ok, true, 'real IGS reader should open on logical turn 1');

        // 1. 模拟酒馆宿主触发 GENERATION_STARTED -> GENERATION_ENDED（如零层后台生成/填表/特殊事件）
        eventSource.emit('generation_started', 'normal', {}, false);
        eventSource.emit('generation_ended');
        await new Promise((r) => setTimeout(r, 950));

        const noticeTextAfterHostGen = win.document.body.textContent || '';
        assert.equal(
            noticeTextAfterHostGen.includes('零层模式下禁止物理写入'),
            false,
            'host generation events must NEVER trigger resumeReply zero-layer-write-forbidden popup',
        );
        assert.equal(win.document.querySelector('.igs-recovery-message'), null);

        // 2. 模拟 IGS 原生输入发送失败 -> 仅发一次（绝不自动重试双发），不丢草稿，且绝不触发 resumeReply 弹窗
        const inputEl = win.document.querySelector('#igs-input');
        const sendBtn = win.document.querySelector('#igs-send-btn');
        assert.ok(inputEl && sendBtn, 'native IGS #igs-input and #igs-send-btn should exist');
        inputEl.value = '探查废墟前方';
        inputEl.dispatchEvent(new win.Event('input', { bubbles: true }));
        sendBtn.click();
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(submitCount, 1);
        api.getPendingSubmit().finishFailure('llm-timeout');
        await new Promise((r) => setTimeout(r, 120));

        assert.equal(submitCount, 1, 'zero-layer submit must NOT auto-retry failed paid LLM turns');
        assert.equal(inputEl.value, '探查废墟前方', 'failed zero-layer submit should preserve user draft in input');
        assert.equal(
            (win.document.body.textContent || '').includes('resumeReply'),
            false,
            'failed zero-layer submit must NEVER call resumeReply or pop up recovery-notice',
        );
        assert.equal(win.document.querySelector('.igs-recovery-message'), null);
        assert.equal(win.document.querySelector('#igs-overlay')?.classList?.contains('igs-awaiting-reply'), false);
    } finally {
        await instance.shutdown();
        dom.window.close();
    }
});
