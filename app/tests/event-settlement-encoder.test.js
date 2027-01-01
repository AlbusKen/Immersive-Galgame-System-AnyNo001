import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeEventSettlements } from '../src/survival/event-settlement-encoder.js';
import { settlementRules } from '../src/survival/event-settlement-rules.js';

const choices = [
    { title: '收集', outcomeText: '多了两桶水', body: '不能发送的正文' },
    { label: '撤离', outcomeText: '士气上升', effects: { morale: 5 } },
];
const valid = [{ effects: { resources: { water: 2 } } }, { effects: { morale: 1 } }];

test('独立租约只传规则、标题、结果和名单，去掉嵌套正文、状态和 recall', async () => {
    const calls = [];
    const result = await encodeEventSettlements({ request(req, opts) {
        calls.push({ req, opts });
        return JSON.stringify(valid);
    } }, {
        choices, body: '不能发送的正文', recall: { query: '回忆' }, state: { private: true },
        participants: [{ id: 'm1', history: '旧事' }], resources: ['water'], itemCatalog: [{ id: 'rope', body: '描述' }],
    });
    assert.equal(calls.length, 1);
    const [{ req, opts }] = calls;
    assert.equal(opts.leaseKey, 'event-settlement');
    assert.deepEqual(Object.keys(req).sort(), ['system', 'user']);
    assert.ok(req.system.includes(settlementRules('camp').text));
    assert.deepEqual(JSON.parse(req.user), {
        choices: [{ title: '收集', outcomeText: '多了两桶水' }, { title: '撤离', outcomeText: '士气上升' }],
        participants: ['m1'], resources: ['water'], itemCatalog: ['rope'],
    });
    assert.doesNotMatch(JSON.stringify(calls), /recall|不能发送的正文|旧事|回忆/);
    assert.deepEqual(result, { ok: true, codes: valid.map(code => ({ cost: {}, ...code })) });
});

test('严格 JSON：拒绝围栏；任一选项只有非法字段则整批重试，第三次成功', async () => {
    const answers = ['```json\n' + JSON.stringify(valid) + '\n```',
        JSON.stringify([valid[0], { effects: { favorDelta: 5, favorTarget: 'ghost' } }]), JSON.stringify(valid)];
    const result = await encodeEventSettlements({ request: () => answers.shift() }, { choices });
    assert.equal(answers.length, 0);
    assert.deepEqual(result.codes, valid.map(code => ({ cost: {}, ...code })));
});

test('缺项、坏 JSON、非法资源三次全部失败，不交付部分代码、不触碰账本', async () => {
    const state = { camp: { resources: { water: 1 }, morale: 55 } };
    const answers = [JSON.stringify([valid[0]]), '{', JSON.stringify(valid)];
    let calls = 0;
    const result = await encodeEventSettlements({ request: () => answers[calls++] }, { choices, state, resources: ['wood'] });
    assert.equal(calls, 3);
    assert.deepEqual(result, { ok: false, reason: 'event-settlement-invalid' });
    assert.deepEqual(state, { camp: { resources: { water: 1 }, morale: 55 } });
});

test('尖塔结局只发结果栏，profile 同时决定提示与可接受字段，单一结局保留代价', async () => {
    const calls = [];
    const secondaryLlm = { request(req) {
        calls.push(req);
        return '[{"effects":{"stamina":7,"bagItems":["rope","fake"]}}]';
    } };
    const input = { ending: '花费体力，收起绳索', itemCatalog: ['rope'], body: '这里是正文' };
    assert.deepEqual(await encodeEventSettlements(secondaryLlm, { ...input, profile: 'spire' }), {
        ok: true, codes: [{ cost: {}, effects: { stamina: 7, bagItems: ['rope'] } }],
    });
    assert.ok(calls[0].system.includes(settlementRules('spire').text));
    assert.equal(JSON.parse(calls[0].user).ending, input.ending);
    assert.doesNotMatch(calls[0].user, /choices|这里是正文/);
    assert.equal((await encodeEventSettlements(secondaryLlm, input)).ok, false);
    assert.equal(calls.length, 4);
    assert.doesNotMatch(calls[1].system, /stamina/);
});

test('取消或租约忙时不会再次发起或交付结果', async () => {
    const controller = new AbortController();
    let calls = 0;
    const interrupted = await encodeEventSettlements({ request() {
        calls++;
        controller.abort();
        return JSON.stringify(valid);
    } }, { choices, signal: controller.signal });
    assert.deepEqual(interrupted, { ok: false, reason: 'event-settlement-cancelled' });
    const busy = await encodeEventSettlements({ request() {
        calls++;
        throw Object.assign(new Error(), { reason: 'secondary-llm-busy' });
    } }, { choices });
    assert.deepEqual(busy, { ok: false, reason: 'secondary-llm-busy' });
    assert.equal(calls, 2);
});

test('副 API 前两次调用失败，第三次成功时交付完整代码', async () => {
    let calls = 0;
    const result = await encodeEventSettlements({ async request() {
        if (++calls < 3) throw Object.assign(new Error(), { reason: 'secondary-llm-call-failed' });
        return JSON.stringify(valid);
    } }, { choices });
    assert.equal(calls, 3);
    assert.deepEqual(result, { ok: true, codes: valid.map(code => ({ cost: {}, ...code })) });
});

test('请求异常与解析失败共用三次尝试，耗尽返回最后一次原因', async () => {
    let calls = 0;
    const result = await encodeEventSettlements({ request() {
        if (++calls === 2) return '{';
        throw Object.assign(new Error(), { reason: calls === 1 ? 'secondary-llm-call-failed' : 'request-timeout' });
    } }, { choices });
    assert.equal(calls, 3);
    assert.deepEqual(result, { ok: false, reason: 'request-timeout' });
});

test('过期或请求异常时已失去启动条件，不重试', async () => {
    for (const reason of ['request-stale', 'secondary-llm-call-failed']) {
        let calls = 0;
        const result = await encodeEventSettlements({ request() {
            calls++;
            throw Object.assign(new Error(), { reason });
        } }, { choices, shouldStart: () => reason === 'request-stale' || !calls });
        assert.equal(calls, 1);
        assert.deepEqual(result, { ok: false, reason });
    }
});
