import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { applyRadioRespondOp, listPendingRadioCalls } from '../src/survival/radio-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { createRadioPanel, RADIO_PANEL_STYLE_ID } from '../src/visual/survival/radio-panel.js';
import { createSpirePanel } from '../src/visual/survival/spire-panel.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const scope = { sessionId: 'spire', branchId: 'main' };
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '林野' } };
const depart = { v: 1, op: 'expedition-depart', expId: 'run', leader: 'lead', squad: ['lead'], destId: 'ruined-gas', spire: true };
const clock = advance => ({ v: 1, op: 'clock', advance, reason: '巡逻' });
function callOp(context, id = 'radio_1') {
    return { v: 1, op: 'radio-spawn', eventId: id, context, speakerId: 'm1', expId: context === 'spire' ? 'run' : 'away',
        day: 1, kind: 'anomaly', badgeLabel: '短波', title: '清理路障', summary: '路上有倒木。', message: '倒木挡道，怎么处理？',
        choices: [
            { id: 'clear', label: '动手清理', outcomeText: '道路畅通。', cost: context === 'spire' ? { food: 1 } : {},
                effects: { morale: 1, resources: context === 'spire' ? {} : { wood: 2 } } },
            { id: 'wait', label: '等候', outcomeText: '原地等候。', effects: { morale: -1 } },
            { id: 'leave', label: '绕道', outcomeText: '绕过倒木。', effects: { morale: 1 } },
        ] };
}
const field = [start, { v: 1, op: 'expedition-depart', expId: 'away', leader: 'm1', squad: ['m1'], destId: 'old-hospital' }, clock(1), callOp('camp')];
const respond = fields => ({ v: 1, op: 'radio-respond', callId: 'radio_1', ...fields });
const tick = () => new Promise(resolve => setImmediate(resolve));
function replay(ops) {
    const view = replayWithPendingDrafts([], ops, config, scope);
    assert.deepEqual(view.pendingRejected, []);
    return view.preview;
}
function turn(ops, body = '风声渐远。') {
    const block = formatTurnBlock({ batchId: 'radio-test', ops });
    assert.ok(block.ok, block.reason);
    return { turnId: 't1', ordinal: 1, parentTurnId: null, input: `出门\n${block.block}`, body };
}
function climb(floors, op = null, calls = [2, 6]) {
    const ops = [start, depart];
    for (let i = 0; i < floors; i++) {
        const exp = replay(ops).expeditions.byId.run;
        const routes = exp.spireMap.floors[i].filter(n => !i || n.prevIds.includes(exp.currentNodeId));
        const node = routes.find(n => !n.threat) || routes[0];
        ops.push({ v: 1, op: 'spire-move', expId: 'run', nodeId: node.id });
        const { pendingEncounter: encounter, pendingRoom } = replay(ops).expeditions.byId.run;
        if (pendingRoom) {
            const choose = optionId => ops.push({ v: 1, op: 'spire-move', expId: 'run', nodeId: node.id, optionId });
            choose(({ rest: 'rest', scout: 'mark', event: 'avoid' })[node.kind] || 'leave');
            if (['scout', 'event'].includes(node.kind)) choose('continue');
        }
        if (encounter) ops.push({ v: 1, op: 'combat-report', reportId: `report_${encounter.combatId}`, combatId: encounter.combatId, outcome: 'victory' });
        if (calls.includes(i + 1)) ops.push(callOp('spire', `radio_${calls.indexOf(i + 1) + 1}`));
        if (i === 1 && op) ops.push(op);
        if (i === 4 && floors > 5) ops.push({ v: 1, op: 'spire-story-settle', expId: 'run', nodeId: node.id, outcomeText: '继续向前。' });
    }
    return ops;
}
function panelFor(t) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const panel = createRadioPanel({ global: dom.window, spriteProvider: { resolveSync: () => ({ url: '/portrait.png' }) } });
    t.after(() => { panel.destroy(); dom.window.close(); });
    return { doc: dom.window.document, panel, window: dom.window };
}

test('无落盘操作时不自产来电；第三层收到的导演题目与剧情房预取可确定性重放', () => {
    assert.deepEqual(listPendingRadioCalls(replay(climb(6, null, []))), []);
    assert.deepEqual(listPendingRadioCalls(replay(field.slice(0, -1))), []);
    const ops = climb(3, null, [3]);
    const { context, speakerId, message, ...story } = callOp('spire', 'story_5');
    ops.push({ ...story, op: 'spire-story-spawn', nodeId: 'f5_0' });
    const state = replay(ops);
    const [call] = listPendingRadioCalls(state);
    assert.equal(call.floor, 3);
    assert.equal(call.message, message);
    assert.deepEqual(call.choices.map(c => c.text), story.choices.map(c => c.label));
    assert.equal(state.expeditions.byId.run.prefetch.event.title, story.title);
    const live = replayJournal([turn(ops)], config, scope);
    assert.deepEqual(live.radioCalls, state.radioCalls);
    assert.deepEqual(live.expeditions.byId.run.prefetch, state.expeditions.byId.run.prefetch);
});

test('亲征：二层来电，挂断保留，只有实际前进三层才结案，第六层可以再次来电', t => {
    const { doc, panel } = panelFor(t);
    const before = replay(climb(2));
    const [call] = listPendingRadioCalls(before, 'spire');
    assert.deepEqual([call.speakerName, call.channel, call.freq, call.signal, call.remainingSteps], ['老陶', 'CH-04', '142.85 MHz', 3, 3]);
    panel.sync(before, 'spire');
    doc.querySelector('[data-radio-action="answer"]').click();
    doc.querySelector('[data-radio-action="hang"]').click();
    assert.ok(doc.querySelector('[data-radio-alert="1"]'));
    assert.equal(listPendingRadioCalls(replay([...climb(2), clock(1)]))[0].remainingSteps, 3);
    assert.equal(listPendingRadioCalls(replay(climb(4)))[0].remainingSteps, 1);
    const after = replay(climb(5));
    const done = after.radioCalls.byId[call.id];
    assert.equal(done.status, 'auto-resolved');
    assert.ok(after.pendingBriefLines.some(line => line.includes(done.resolutionText)));
    panel.sync(after, 'spire');
    assert.equal(doc.querySelector('[data-radio-alert]'), null);
    assert.equal(doc.querySelector('[role=status]'), null);
    assert.equal(replay(climb(6)).radioCalls.seq, 2);
    assert.deepEqual(replayJournal([turn(climb(5))], config, scope).radioCalls, after.radioCalls);
});

test('外派：真实领队弱信号、跨时段结算一次、提前归队无来电残留', () => {
    const before = replay(field);
    const [call] = listPendingRadioCalls(before, 'camp');
    assert.deepEqual([call.speakerId, call.channel, call.freq, call.signal, call.remainingSlots], ['m1', 'CH-07', '146.20 MHz', 1, 2]);
    const after = replay([...field, clock(2)]);
    const done = after.radioCalls.byId[call.id];
    assert.equal(done.status, 'auto-resolved');
    assert.ok(after.pendingBriefLines.some(line => line.includes(done.resolutionText)));
    assert.ok(Object.keys(after.expeditions.byId.away.collectedLoot).length || after.survivors.byId.m1.injury >= 22);
    assert.deepEqual(after.radioCalls, replay([...field, clock(1), clock(1)]).radioCalls);
    assert.equal(listPendingRadioCalls(replay([...field, { v: 1, op: 'expedition-return', expId: 'away', outcome: 'auto' }])).length, 0);
});

test('预设扣费、库存不足拒绝、重复结案拒绝、自定义指令及有界增减重放', () => {
    const state = replay(climb(2));
    const [call] = listPendingRadioCalls(state);
    const first = call.choices[0];
    const op = respond({ choiceId: first.id });
    const result = replay(climb(2, op));
    for (const [key, delta] of Object.entries(first.resources)) assert.equal(result.camp.resources[key], state.camp.resources[key] + delta);
    assert.equal(result.camp.morale, state.camp.morale + first.morale);
    assert.equal(applyRadioRespondOp(result, config, op).ok, false);
    state.camp.resources[Object.keys(first.resources)[0]] = 0;
    assert.equal(applyRadioRespondOp(state, config, op).ok, false);
    assert.equal(call.status, 'pending');
    const custom = respond({ customReply: '留个记号', outcomeText: '记好了。', resources: { scrap: 2, food: -1 }, morale: 2 });
    assert.ok(validateOp(custom).ok);
    for (const bad of [respond({}), { ...op, morale: 1 }, { ...custom, resources: { food: 999 } }, { ...custom, resources: { constructor: 3 } }]) {
        assert.equal(validateOp(bad).ok, false);
    }
    const before = replay(field);
    const after = replay([...field, custom]);
    assert.equal(after.radioCalls.byId.radio_1.customReply, custom.customReply);
    assert.equal(after.radioCalls.byId.radio_1.resolutionText, custom.outcomeText);
    assert.equal(after.expeditions.byId.away.collectedLoot.scrap, 2);
    assert.equal(after.camp.resources.food, before.camp.resources.food - 1);
    assert.equal(after.camp.resources.scrap, before.camp.resources.scrap + 2);
    assert.equal(after.camp.morale, before.camp.morale + 2);
    assert.deepEqual(replayJournal([turn([...field, custom])], config, scope).radioCalls, after.radioCalls);
});

test('外派行动需要判定，失败只结伤、成功只入库一次', () => {
    for (const roll of [1, 100]) {
        const state = replay(field);
        const [call] = listPendingRadioCalls(state);
        call.roll = roll;
        const first = call.choices[0];
        first.risk = 50; // 旧来电选项仍按既有风险字段结算。
        const inventory = { ...state.camp.resources };
        assert.ok(applyRadioRespondOp(state, config, respond({ choiceId: first.id })).ok);
        if (roll === 1) {
            assert.deepEqual(state.camp.resources, inventory);
            assert.equal(state.survivors.byId.m1.injury, 22);
        } else {
            assert.deepEqual(state.expeditions.byId.away.collectedLoot, first.resources);
            for (const [key, n] of Object.entries(first.resources)) assert.equal(state.camp.resources[key], inventory[key] + n);
        }
    }
});

test('两种链路的 DOM：纯姓名、无刻度或注释、双轨与实耗、刷新保留口令', t => {
    const { panel, doc } = panelFor(t);
    for (const state of [replay(field), replay(climb(2))]) {
        const [call] = listPendingRadioCalls(state);
        panel.sync(null, null);
        panel.sync({ preview: state }, call.context);
        const strip = doc.querySelector('[data-radio-alert="1"]');
        assert.equal(strip.textContent.replace(/\s/g, ''), `${call.source}·老陶${call.freq}接听`.replace(/\s/g, ''));
        panel.openCall(call.id);
        const root = doc.querySelector('[data-radio-open="1"]');
        assert.equal(root.querySelector('figure').textContent.trim(), '老陶');
        assert.equal(root.querySelectorAll('figure img').length, 3);
        assert.doesNotMatch(root.textContent, /留守负责|营地负责|外派领队|负责人|短波呼入|短波接入|稳妥避险|逾期|系统提示|剩余|士气可能波动/);
        assert.doesNotMatch(root.querySelector('header').textContent, /剩余|层|时段/);
        assert.equal(root.querySelectorAll('header path[stroke-width="1"]').length, 2);
        assert.equal(root.querySelectorAll('.ticks i').length, call.signal);
        assert.equal(root.querySelectorAll('button svg').length, 0);
        assert.equal(root.querySelectorAll('.cost').length, call.choices.filter(c => Object.values(c.resources).some(n => n < 0)).length);
        root.querySelector('input').value = '记住';
        panel.sync(structuredClone(state), call.context);
        assert.equal(doc.querySelector('input').value, '记住');
    }
    assert.match(doc.getElementById(RADIO_PANEL_STYLE_ID).textContent, /@supports not selector\(::-webkit-scrollbar\)/);
});

test('正文伤势写入数值，爬塔血条同步且轻伤不覆盖重伤', async t => {
    const ops = [start, { ...depart, squad: ['lead', 'm1'] }];
    const tag = '[surv:injury|老陶|轻伤|擦伤]';
    const state = replayJournal([turn(ops, tag)], config, scope);
    assert.equal(state.survivors.byId.m1.injury, 22);
    assert.ok(replayJournal([turn(ops, `[surv:injury|老陶|重伤|骨折]${tag}`)], config, scope).survivors.byId.m1.injury >= 68);
    const { doc, window } = panelFor(t);
    const spire = createSpirePanel({ global: window, replayState: () => state });
    t.after(() => spire.destroy());
    await spire.open();
    assert.equal(doc.querySelector('.member[title^="老陶"] .health').textContent, '78 / 100');
});

async function runtime(t, ops, generate, secondaryLlm) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    dom.window.AutoCardUpdaterAPI = {
        submitZeroLayerConcurrent: generate,
        zeroLayer: {
            async getSnapshot() {
                return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: 1,
                    headTurnId: 't1', currentBody: '风声渐远。', status: 'published', snapshotToken: 's1' } };
            },
            async readHistory() { return { ok: true, value: { items: [turn(ops)], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: dom.window, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoAttachExplorationPill: false, radioTimeoutMs: 15, secondaryLlm,
        ...(secondaryLlm && { campChatterDirector: {} }) });
    t.after(async () => { await api.shutdown(); dom.window.close(); });
    await api.replayCampWithDrafts();
    return { api, doc: dom.window.document };
}

test('尖塔界面时段推进：据点导演只请求一次，草稿订阅自动显示来电', async t => {
    const calls = [];
    const dice = t.mock.method(Math, 'random', () => 0.1);
    const { api, doc } = await runtime(t, [start, depart], null, {
        async request(req, options) {
            calls.push(options.leaseKey);
            return JSON.stringify(callOp('spire'));
        },
    });
    dice.mock.restore();
    await api.spirePanel.open();
    const view = await api.replayCampWithDrafts();
    assert.deepEqual(calls, []);
    assert.ok((await api.draftsStore.enqueueOp(view.scope, clock(1))).ok);
    for (let i = 0; i < 100 && !doc.querySelector('[data-radio-alert]'); i++) await tick();
    assert.ok(doc.querySelector('[data-radio-alert]'), api.eventDirector.getStatus().lastError);
    const after = await api.replayCampWithDrafts();
    assert.deepEqual(calls, ['camp-event-director']);
    assert.deepEqual(after.pendingRejected, []);
    assert.equal(after.pendingOps.filter(op => op.op === 'radio-spawn').length, 1);
    assert.equal(listPendingRadioCalls(after.preview, 'spire').length, 1);
});

for (const mode of ['choice', 'custom', 'timeout']) {
    test(`装配 ${mode}：开关、草稿和预览调用次数`, async t => {
        const requests = [];
        const { api, doc } = await runtime(t, mode === 'choice' ? field : climb(2), async (input, opts) => {
            requests.push({ input, opts });
            if (mode === 'timeout') return new Promise(() => {});
            return { ok: true, body: JSON.stringify({ outcomeText: '听清了。', resources: { scrap: 1 } }) };
        });
        const panel = mode === 'choice' ? api.campPanel : api.spirePanel;
        await panel.open();
        assert.ok(doc.querySelector('[data-radio-alert]'));
        panel.close();
        await tick();
        assert.equal(doc.querySelector('[data-radio-alert]'), null);
        await panel.open();
        assert.ok(api.openRadioCall('radio_1').ok);
        if (mode === 'choice') doc.querySelector('[data-radio-choice]').click();
        else {
            doc.querySelector('[data-radio-open] input').value = '守好门';
            doc.querySelector('[data-radio-action="reply"]').click();
        }
        for (let n = 0; n < 100 && api.radioPanel.isOpen(); n++) await new Promise(r => setTimeout(r, 10));
        const view = await api.replayCampWithDrafts();
        assert.equal(view.pendingOps.filter(op => op.op === 'radio-respond').length, 1);
        const call = view.preview.radioCalls.byId.radio_1;
        assert.equal(call.status, 'resolved');
        assert.equal(requests.length, mode === 'choice' ? 0 : 1);
        if (mode !== 'choice') {
            assert.ok(requests[0].opts.previewOnly);
            assert.equal(call.customReply, '守好门');
            if (mode === 'custom') assert.equal(call.resolutionText, '听清了。');
            else assert.ok(requests[0].opts.signal.aborted);
        }
    });
}
