import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    buildCallAiOptions,
    createSecondaryLlmCallLog,
    createShujukuSecondaryLlm,
} from '../src/host/shujuku-secondary-llm.js';
import { SecondaryLlmError } from '../src/host/secondary-llm-result.js';

function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function makeFakeApi({
    status = 'published',
    snapshotResult = null,
    snapshotThrows = null,
    callAI = async () => 'ok',
} = {}) {
    const snapshotCalls = [];
    const callAiCalls = [];
    return {
        snapshotCalls,
        callAiCalls,
        api: {
            zeroLayer: {
                async getSnapshot(arg) {
                    snapshotCalls.push(arg);
                    if (snapshotThrows) throw snapshotThrows;
                    if (snapshotResult) return snapshotResult;
                    return {
                        ok: true,
                        value: {
                            version: 1,
                            status,
                            sessionId: 'sess-1',
                            branchId: 'branch-1',
                            headTurnId: 'turn-1',
                        },
                    };
                },
            },
            callAI(messages, options) {
                callAiCalls.push({ messages, options });
                return callAI(messages, options);
            },
        },
    };
}

test('buildCallAiOptions: requires presetName and strictly whitelists presetName + positive int max_tokens', () => {
    assert.throws(
        () => buildCallAiOptions(''),
        (err) => err instanceof SecondaryLlmError && err.reason === 'secondary-preset-missing',
    );
    assert.throws(
        () => buildCallAiOptions('   '),
        (err) => err instanceof SecondaryLlmError && err.reason === 'secondary-preset-missing',
    );

    const basic = buildCallAiOptions('  Minimax  ', {
        apiKey: 'sk-secret',
        endpoint: 'https://evil.example/v1',
        model: 'gpt-x',
        temperature: 0.9,
        maxTokens: 999,
        source: 'openai',
        includeHeaders: '{"X-Key":"1"}',
    });
    assert.deepEqual(basic, { presetName: 'Minimax' });
    assert.deepEqual(Object.keys(basic), ['presetName']);

    const withMax = buildCallAiOptions('Minimax', { max_tokens: 256.9, temperature: 0.2, apiKey: 'hidden' });
    assert.deepEqual(withMax, { presetName: 'Minimax', max_tokens: 256 });
    assert.deepEqual(Object.keys(withMax), ['presetName', 'max_tokens']);

    for (const invalid of [0, -10, NaN, Infinity, '', null, 'abc']) {
        const res = buildCallAiOptions('Minimax', { max_tokens: invalid });
        assert.deepEqual(res, { presetName: 'Minimax' });
    }
});

test('missing preset rejects with secondary-preset-missing and never falls back to main API or callAI', async () => {
    const fake = makeFakeApi();
    let generateRawCalled = 0;
    const fakeGlobal = {
        AutoCardUpdaterAPI: fake.api,
        TavernHelper: { generateRaw: () => { generateRawCalled += 1; return 'main-api'; } },
        SillyTavern: { getContext: () => ({ generateRaw: () => { generateRawCalled += 1; return 'main-api'; } }) },
    };
    const log = createSecondaryLlmCallLog();
    const llm = createShujukuSecondaryLlm(fakeGlobal, { getPresetName: () => '', log });

    await assert.rejects(
        () => llm.request({ system: 'sys', user: 'usr' }),
        (err) => err instanceof SecondaryLlmError && err.reason === 'secondary-preset-missing',
    );
    assert.equal(fake.callAiCalls.length, 0);
    assert.equal(fake.snapshotCalls.length, 0);
    assert.equal(generateRawCalled, 0);
    assert.equal(log.list().length, 1);
    assert.equal(log.list()[0].meta.reason, 'secondary-preset-missing');
});

test('callAI returning null, undefined, empty string, or unclosed think normalizes to secondary-llm-empty without retry', async () => {
    for (const emptyReturn of [null, undefined, '', '   ', '<think>still thinking without close']) {
        const fake = makeFakeApi({ callAI: async () => emptyReturn });
        const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax' });
        await assert.rejects(
            () => llm.request({ system: 's', user: 'u' }),
            (err) => err instanceof SecondaryLlmError && err.reason === 'secondary-llm-empty',
        );
        assert.equal(fake.callAiCalls.length, 1, 'must not auto-retry on empty result');
    }
});

test('non-whitelist options are stripped before reaching callAI and leading think block is stripped from reply', async () => {
    const fake = makeFakeApi({
        callAI: async () => '<think>internal reasoning</think>\n{"ok":true}',
    });
    const log = createSecondaryLlmCallLog();
    const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax', log });

    const reply = await llm.request(
        { system: 'system prompt', user: 'user prompt' },
        {
            max_tokens: 128,
            apiKey: 'sk-should-be-stripped',
            endpoint: 'https://example.invalid',
            model: 'other-model',
            temperature: 0.7,
            source: 'openai',
            leaseKey: 'stats',
            shouldStart: () => true,
        },
    );

    assert.equal(reply, '{"ok":true}');
    assert.deepEqual(fake.snapshotCalls, [{ version: 1 }]);
    assert.equal(fake.callAiCalls.length, 1);
    assert.deepEqual(fake.callAiCalls[0].options, { presetName: 'Minimax', max_tokens: 128 });
    assert.deepEqual(Object.keys(fake.callAiCalls[0].options), ['presetName', 'max_tokens']);
    assert.deepEqual(fake.callAiCalls[0].messages, [
        { role: 'system', content: 'system prompt' },
        { role: 'user', content: 'user prompt' },
    ]);
    assert.equal(log.list()[0].level, 'success');
    assert.equal(log.list().some((e) => e.message.includes('sk-should-be-stripped')), false);
});

test('non-ready zero-layer statuses reject before callAI while busy permits parallel callAI per leaseKey', async () => {
    for (const status of ['preparing', 'recovery-required', 'uninitialized']) {
        const fake = makeFakeApi({ status });
        const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax' });
        await assert.rejects(
            () => llm.request({ system: 's', user: 'u' }),
            (err) => err instanceof SecondaryLlmError && err.reason === 'zero-layer-not-published',
        );
        assert.equal(fake.callAiCalls.length, 0);
        assert.equal(llm.hasInFlight(), false);
    }

    // 2026-11-25 助手裁决：零层 busy（如探索正在酒馆生成正文）期间，数据库 callAI 允许按独立 leaseKey 并行
    const busyFake = makeFakeApi({ status: 'busy', callAI: async (msgs) => `reply:${msgs[1].content}` });
    const busyLlm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: busyFake.api }, { getPresetName: () => 'Minimax' });
    const [r1, r2] = await Promise.all([
        busyLlm.request({ system: 's', user: 'npc-alice' }, { leaseKey: 'npc-chat:alice' }),
        busyLlm.request({ system: 's', user: 'npc-bob' }, { leaseKey: 'npc-chat:bob' }),
    ]);
    assert.equal(r1, 'reply:npc-alice');
    assert.equal(r2, 'reply:npc-bob');
    assert.equal(busyFake.callAiCalls.length, 2);

    const notEnabled = makeFakeApi({
        snapshotResult: { ok: false, error: { code: 'not-enabled', message: 'disabled' } },
    });
    const llmNotReady = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: notEnabled.api }, { getPresetName: () => 'Minimax' });
    await assert.rejects(
        () => llmNotReady.request({ system: 's', user: 'u' }),
        (err) => err instanceof SecondaryLlmError && err.reason === 'zero-layer-not-ready',
    );
    assert.equal(notEnabled.callAiCalls.length, 0);

    const noZlLlm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: { callAI: async () => 'x' } }, { getPresetName: () => 'Minimax' });
    await assert.rejects(
        () => noZlLlm.request({ system: 's', user: 'u' }),
        (err) => err instanceof SecondaryLlmError && err.reason === 'zero-layer-not-ready',
    );
});

test('in-flight lease rejects duplicate calls on same leaseKey while permitting different leaseKeys', async () => {
    const d1 = createDeferred();
    const d2 = createDeferred();
    let callCount = 0;
    const fake = makeFakeApi({
        callAI: () => {
            callCount += 1;
            return callCount === 1 ? d1.promise : d2.promise;
        },
    });
    const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax' });

    const p1 = llm.request({ system: 's', user: 'u1' }, { leaseKey: 'stats' });
    // 等待 getSnapshot 微任务完成
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(llm.hasInFlight('stats'), true);

    await assert.rejects(
        () => llm.request({ system: 's', user: 'u-dup' }, { leaseKey: 'stats' }),
        (err) => err instanceof SecondaryLlmError && err.reason === 'secondary-llm-busy',
    );
    assert.equal(fake.callAiCalls.length, 1);

    const pOther = llm.request({ system: 's', user: 'u2' }, { leaseKey: 'combat' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(llm.hasInFlight('combat'), true);
    assert.equal(fake.callAiCalls.length, 2);

    d1.resolve('reply-1');
    d2.resolve('reply-2');
    assert.equal(await p1, 'reply-1');
    assert.equal(await pOther, 'reply-2');
    assert.equal(llm.hasInFlight('stats'), false);
    assert.equal(llm.hasInFlight('combat'), false);
});

test('non-cancellable lease: abort discards late result, keeps lease until callAI settles, logs once', async () => {
    const deferred = createDeferred();
    const fake = makeFakeApi({ callAI: () => deferred.promise });
    const log = createSecondaryLlmCallLog();
    const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax', log });

    const controller = new AbortController();
    const first = llm.request({ system: 's', user: 'u1' }, { leaseKey: 'stats', signal: controller.signal });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fake.callAiCalls.length, 1);

    controller.abort();
    await assert.rejects(() => first, (err) => err?.reason === 'request-stale');

    // 底层 callAI 尚未 settle，原租约必须仍被占用，重复调用被拒
    assert.equal(llm.hasInFlight('stats'), true);
    await assert.rejects(
        () => llm.request({ system: 's', user: 'u2' }, { leaseKey: 'stats' }),
        (err) => err instanceof SecondaryLlmError && err.reason === 'secondary-llm-busy',
    );
    assert.equal(fake.callAiCalls.length, 1);

    // 底层 callAI 迟到完成 -> 丢弃结果并释放租约
    deferred.resolve('late-reply-should-be-discarded');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(llm.hasInFlight('stats'), false);

    const staleLogs = log.list().filter((e) => e.meta?.reason === 'request-stale');
    assert.equal(staleLogs.length, 1, 'should log late discard exactly once');

    // 租约释放后可以发起新请求
    const nextFake = makeFakeApi({ callAI: async () => 'fresh-reply' });
    const llm2 = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: nextFake.api }, { getPresetName: () => 'Minimax' });
    assert.equal(await llm2.request({ system: 's', user: 'u3' }, { leaseKey: 'stats' }), 'fresh-reply');
});

test('shouldStart flipping false before settle discards late result and logs once', async () => {
    const deferred = createDeferred();
    const fake = makeFakeApi({ callAI: () => deferred.promise });
    const log = createSecondaryLlmCallLog();
    const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax', log });

    let alive = true;
    const req = llm.request({ system: 's', user: 'u' }, { leaseKey: 'stats', shouldStart: () => alive });
    await new Promise((r) => setTimeout(r, 10));
    alive = false;
    deferred.resolve('too-late');

    await assert.rejects(() => req, (err) => err?.reason === 'request-stale');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(llm.hasInFlight('stats'), false);
    const staleLogs = log.list().filter((e) => e.meta?.reason === 'request-stale');
    assert.equal(staleLogs.length, 1, 'should log stale discard exactly once');
});

test('aborted call whose underlying callAI rejects releases lease cleanly without unhandled rejection', async () => {
    const deferred = createDeferred();
    const fake = makeFakeApi({ callAI: () => deferred.promise });
    const log = createSecondaryLlmCallLog();
    const llm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: fake.api }, { getPresetName: () => 'Minimax', log });

    const controller = new AbortController();
    const req = llm.request({ system: 's', user: 'u' }, { leaseKey: 'combat', signal: controller.signal });
    await new Promise((r) => setTimeout(r, 10));
    controller.abort();
    await assert.rejects(() => req, (err) => err?.reason === 'request-stale');
    assert.equal(llm.hasInFlight('combat'), true);

    deferred.reject(new Error('network boom'));
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(llm.hasInFlight('combat'), false);
    const staleLogs = log.list().filter((e) => e.meta?.reason === 'request-stale');
    assert.equal(staleLogs.length, 1);
});

test('bundled igs-survival persists bridge.survival.secondaryPresetName via settings UI, routes secondaryLlm via callAI, and renders log', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="extensionsMenu"></div><div id="extensions_settings2"></div></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const fake = makeFakeApi({
        callAI: async () => '{"protagonist":"ok"}',
    });
    dom.window.AutoCardUpdaterAPI = fake.api;
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    let api = null;

    try {
        const mod = await import(`../dist/igs-survival.bundle.js?s04=${Date.now()}`);
        api = mod.bootstrapIGS({
            global: dom.window,
            startupDelayMs: 0,
            autoAttachMagicWand: false,
        });
        // 未配置预设名时拒绝
        await assert.rejects(
            () => api.secondaryLlm.request({ system: 'stats-test', user: 'hi' }),
            (err) => err?.reason === 'secondary-preset-missing',
        );

        // 通过设置面板 UI 填写 bridge.survival.secondaryPresetName 并关闭落盘
        const openedEdit = api.openSettings({ tab: 'secondary-api' });
        assert.equal(openedEdit.ok, true);
        const setRes = openedEdit.controller.setValue('bridge.survival.secondaryPresetName', 'Minimax');
        assert.equal(setRes.ok, true);
        const closeRes = openedEdit.controller.close();
        assert.equal(closeRes.ok, true);

        assert.equal(api.getUnifiedSettings({}).bridge.survival.secondaryPresetName, 'Minimax');

        // 通过 secondaryLlm 发起请求 -> 走 AutoCardUpdaterAPI.callAI 且记录日志
        const reply = await api.secondaryLlm.request(
            { system: '数值评估', user: '测试角色' },
            { max_tokens: 64, leaseKey: 'stats', apiKey: 'must-strip' },
        );
        assert.equal(reply, '{"protagonist":"ok"}');
        assert.equal(fake.callAiCalls.length, 1);
        assert.deepEqual(fake.callAiCalls[0].options, { presetName: 'Minimax', max_tokens: 64 });

        // 重新打开副 API 设置页检查输入框持久化值与日志渲染
        const opened = api.openSettings({ tab: 'secondary-api' });
        assert.equal(opened.ok, true);
        const presetInput = dom.window.document.querySelector('[data-path="bridge.survival.secondaryPresetName"]');
        assert.ok(presetInput, 'preset input should exist in secondary-api tab');
        assert.equal(presetInput.value, 'Minimax');
        const logContainer = dom.window.document.querySelector('[data-survival-llm-log]');
        assert.ok(logContainer, 'llm call log list should render');
        assert.ok(logContainer.textContent.includes('Minimax'), 'log should show preset name');
        assert.ok(logContainer.textContent.includes('数值评估'), 'log should show request purpose');
    } finally {
        if (api) await api.shutdown();
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        dom.window.close();
    }
});
