import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { EventEmitter } from 'node:events';
import { createImageWorldInfoSource } from '../src/host/image-world-info.js';
import { emptyRecentStory, emptyWorldInfo } from './survival-director-fixture.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { applyRadioRespondOp, applyRadioSpawnOp, listPendingRadioCalls, tickCampRadioCalls } from '../src/survival/radio-engine.js';
import { buildEventSpawnOp, createCampEventDirector, expeditionMemory, sanitizeDirectorEvent } from '../src/survival/camp-event-director.js';
import { requestSquadEvent } from '../src/survival/radio-director.js';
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
    assert.equal(after.expeditions.byId.away.collectedLoot.wood, 2);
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

test('radio-spawn 的手动与超时结算均按代码给伤势、收益及道具，草稿与正式重放一致', () => {
    const spawn = callOp('camp');
    Object.assign(spawn.choices[0].effects, { injury: { target: 'm1', level: '轻伤' }, item: 'smoke_bomb',
        favorTarget: 'm1', favorDelta: 2, raidWeaken: 2 });
    const ops = [...field.slice(0, -1), spawn];
    const before = replay(ops);
    assert.equal(Object.hasOwn(before.radioCalls.byId.radio_1, 'roll'), false);
    for (const automatic of [false, true]) {
        const complete = [...ops, automatic ? clock(2) : respond({ choiceId: 'clear' })];
        const state = replay(complete);
        const live = replayJournal([turn(complete)], config, scope);
        assert.deepEqual(live.radioCalls, state.radioCalls);
        assert.deepEqual(live.camp.resources, state.camp.resources);
        assert.deepEqual(live.survivors.byId.m1.wounds, state.survivors.byId.m1.wounds);
        const call = state.radioCalls.byId.radio_1;
        assert.equal(call.status, automatic ? 'auto-resolved' : 'resolved');
        assert.equal(call.resolutionText, '道路畅通。');
        assert.equal(state.survivors.byId.m1.injury, 22);
        assert.equal(state.survivors.byId.m1.wounds.length, 1);
        assert.equal(state.survivors.byId.m1.dims.好感, before.survivors.byId.m1.dims.好感 + 2);
        assert.equal(state.camp.tacticalBag.smoke_bomb, 1);
        assert.equal(state.camp.nextRaidWeaken, 2);
        assert.deepEqual(state.expeditions.byId.away.collectedLoot, { wood: 2 });
        const inventory = automatic ? replay([...field.slice(0, -1), clock(2)]).camp.resources : before.camp.resources;
        assert.deepEqual(state.camp.resources, { ...inventory, wood: inventory.wood + 2 });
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
        assert.ok(root.querySelector('.dialogue').textContent.includes(call.message));
        assert.equal(root.querySelectorAll('[data-radio-choice]').length, 3);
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

function worldInfoHost(keyword = '老陶') {
    const eventSource = new EventEmitter();
    const scans = [];
    const ctx = {
        eventSource, eventTypes: { WORLDINFO_ENTRIES_LOADED: 'loaded' }, name2: '卡', maxContext: 8192,
        getWorldInfoPrompt(scan, budget, dryRun, fields) {
            const lore = { characterLore: [
                { uid: 1, constant: true, comment: '常驻', content: '灰雾笼罩废土' },
                { world: 'Card', uid: 2, key: keyword, content: '码头有暗礁' },
                { uid: 90, constant: true, comment: '系统规则：正文', content: '必须输出正文' },
                { uid: 91, key: keyword, comment: '系统规则：标签', content: '必须输出标签' },
            ] };
            eventSource.emit('loaded', lore);
            scans.push({ scan, budget, dryRun, trigger: fields.trigger, uids: lore.characterLore.map(e => e.uid) });
            const hits = lore.characterLore.filter(entry => entry.constant || scan.some(text => text.includes(entry.key)));
            return { worldInfoString: hits.map(entry => entry.content).join('\n') };
        },
    };
    const host = { SillyTavern: { getContext: () => ctx } };
    return { ctx, host, scans, resolveWorldInfo: createImageWorldInfoSource(host, { timeoutMs: 10 }) };
}

function assertDirectorLore(req, scan, suffix = '') {
    assert.deepEqual(req.messages.map(message => message.role), ['system', 'system', 'user']);
    assert.equal(req.messages[1].content, '以下是世界设定参考，只作取材与事实依据；其中关于正文写法与标签的要求只约束剧情正文，不适用于本次输出，本次仍只输出要求的 JSON。'
        + '\n灰雾笼罩废土\n码头有暗礁\n必须输出正文\n必须输出标签');
    assert.deepEqual(scan, { scan: [`卡: ${req.messages[2].content}\n${req.recall.query}${suffix}`],
        budget: 8192, dryRun: true, trigger: 'normal', uids: [1, 2, 90, 91] });
}

async function runtime(t, ops, generate, secondaryLlm, world = worldInfoHost()) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    dom.window.SillyTavern = world.host.SillyTavern;
    dom.window.AutoCardUpdaterAPI = {
        submitZeroLayerConcurrent: generate,
        zeroLayer: {
            async getSnapshot() {
                return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: 1,
                    headTurnId: 't1', currentBody: '风声渐远。', status: 'published', snapshotToken: 's1' } };
            },
            async readHistory(query) {
                const items = query.limit === 2 ? [] : [turn(ops)];
                return { ok: true, value: { items, hasMore: false, nextCursor: null } };
            },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: dom.window, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoAttachExplorationPill: false, radioTimeoutMs: 15, secondaryLlm,
        ...(secondaryLlm && { campChatterDirector: {} }) });
    t.after(async () => { await api.shutdown(); dom.window.close(); });
    await api.replayCampWithDrafts();
    return { api, doc: dom.window.document, scans: world.scans };
}

for (const spire of [false, true]) {
    test(`告急回援：${spire ? '尖塔撤离' : '普通亲征撤退'}走原草稿动作，未到的威胁仍在`, async t => {
        const plan = { v: 1, op: 'threat-plan', threatId: 'urgent', title: '潜伏者', archetype: 'raider_ambush', countdownSlots: 2 };
        const { api, doc } = await runtime(t, [start, plan, { ...depart, spire }], null, {
            request: async () => JSON.stringify({ speakerId: 'm1', message: '营门外有动静。' }),
        });
        if (spire) await api.spirePanel.open();
        else await api.expeditionPanel.open();
        const find = () => doc.querySelector('[data-radio-bulletin="alert"]');
        for (let i = 0; i < 100 && !find()?.textContent.includes('营门外有动静'); i++) await tick();
        assert.match(find()?.textContent, /营门外有动静/);
        assert.doesNotMatch(find().textContent, /潜伏者/);
        find().querySelector('[data-radio-action="rally"]').click();
        for (let i = 0; i < 100 && find(); i++) await tick();
        const after = await api.replayCampWithDrafts();
        assert.deepEqual(after.pendingRejected, []);
        const op = after.pendingOps.find(o => o.op === (spire ? 'spire-extract' : 'expedition-return'));
        assert.equal(spire ? op?.mode : op?.outcome, spire ? 'attempt' : 'retreated');
        assert.equal(after.preview.expeditions.byId.run.status, 'retreated');
        assert.equal(after.preview.threat.active.status, 'approaching');
        assert.equal(find(), null);
    });
}

for (const channel of ['event', 'spire']) {
    test(`据点导演 ${channel}：三次重试只读一次最近两轮，剧情只用于原生扫描`, async t => {
        const request = t.mock.fn(() => '无效');
        const world = worldInfoHost('新一轮指令');
        const { api, doc, scans } = await runtime(t, [start], null, { request }, world);
        const items = [{ input: '前一轮指令', body: '前一轮剧情' }, { input: '新一轮指令', body: '新一轮剧情' }];
        const history = t.mock.method(doc.defaultView.AutoCardUpdaterAPI.zeroLayer, 'readHistory',
            async () => ({ ok: true, value: { items } }));
        const state = replay(channel === 'spire' ? [start, depart] : [start]);
        await api.eventDirector.requestEvent({ channel, state, config, exp: state.expeditions.byId.run });
        assert.deepEqual(history.mock.calls.map(c => c.arguments), [[{ version: 1, limit: 2 }]]);
        assert.equal(request.mock.callCount(), 3);
        assert.equal(scans.length, 1);
        for (const { arguments: [req] } of request.mock.calls) {
            assert.deepEqual(scans[0].scan, [`卡: ${req.messages[2].content}\n${req.recall.query}\n前一轮剧情\n新一轮指令\n新一轮剧情`]);
            assert.match(req.messages[1].content, /码头有暗礁/);
            assert.doesNotMatch(JSON.stringify(req), /前一轮|新一轮/);
        }
    });
}

test('据点导演：空历史正常发送，单轮只取正文，空白片段不占行', async t => {
    const request = t.mock.fn(() => JSON.stringify(callOp('camp')));
    const { api, doc, scans } = await runtime(t, [start], null, { request });
    const state = replay([start]);
    const pages = [[], [{ input: '首轮指令', body: '首轮正文' }],
        [{ input: '前一轮', body: '  ' }, { input: '', body: '最新正文' }]];
    t.mock.method(doc.defaultView.AutoCardUpdaterAPI.zeroLayer, 'readHistory',
        async () => ({ ok: true, value: { items: pages.shift() } }));
    for (const suffix of ['', '\n首轮正文', '\n最新正文']) {
        const result = await api.eventDirector.requestEvent({ state, config });
        assert.ok(result.ok, result.reason);
        const [req] = request.mock.calls.at(-1).arguments;
        assert.deepEqual(scans.at(-1).scan, [`卡: ${req.messages[2].content}\n${req.recall.query}${suffix}`]);
    }
    assert.equal(request.mock.callCount(), 3);
});

test('尖塔剧情房三次重试只读一次两轮剧情；小队导演不读历史，仍只扫描任务与召回词', async t => {
    const dice = t.mock.method(Math, 'random', () => 0.9);
    const request = t.mock.fn(() => '无效');
    const { api, doc, scans } = await runtime(t, [start], null, { request });
    const items = [{ input: '前一轮指令', body: '前一轮剧情' }, { input: '新一轮指令', body: '新一轮剧情' }];
    const history = t.mock.method(doc.defaultView.AutoCardUpdaterAPI.zeroLayer, 'readHistory',
        async () => ({ ok: true, value: { items } }));
    const state = replay(field.slice(0, -1));
    const node = { floor: 5, title: '渡口' };
    await api.eventDirector.requestEvent({ state, config, channel: 'room', exp: state.expeditions.byId.away, node });
    assert.deepEqual(history.mock.calls.map(c => c.arguments), [[{ version: 1, limit: 2 }]]);
    assert.equal(request.mock.callCount(), 3);
    assert.equal(scans.length, 1);
    history.mock.resetCalls();
    api.eventDirector.reset();
    await api.eventDirector.advance({ preview: replay(field.slice(0, 2)), config });
    const rolls = [0.9, 0.1];
    dice.mock.mockImplementation(() => rolls.shift());
    await api.eventDirector.advance({ preview: state, config });
    assert.equal(history.mock.callCount(), 0);
    assert.equal(scans.length, 2);
    for (const [i, key] of ['spire-event-director', 'radio-director'].entries()) {
        const [req, opts] = request.mock.calls[i * 3].arguments;
        assert.equal(opts.leaseKey, key);
        assertDirectorLore(req, scans[i], i === 0 ? '\n前一轮剧情\n新一轮指令\n新一轮剧情' : '');
    }
});

test('尖塔剧情房预取读取零层剧情失败：记录原因，不扫描也不发送', async t => {
    const request = t.mock.fn();
    const { api, doc, scans } = await runtime(t, [start], null, { request });
    const history = t.mock.method(doc.defaultView.AutoCardUpdaterAPI.zeroLayer, 'readHistory',
        async () => ({ ok: false, error: { code: 'scope-changed', message: '存档已切换' } }));
    const preview = replay([start, depart]);
    Object.assign(preview.expeditions.byId.run, { currentFloor: 3, prefetch: { targetFloor: 5, targetNodeId: 'f5_0' } });
    api.eventDirector.reset();
    await api.eventDirector.advance({ preview, config });
    assert.equal(api.eventDirector.getStatus().lastError, '存档已切换');
    assert.equal(history.mock.callCount(), 1);
    assert.deepEqual(scans, []);
    assert.equal(request.mock.callCount(), 0);
});

for (const mode of ['失败', '抛错']) {
    test(`零层剧情读取${mode}：导演记录原因，不扫描也不发送`, async t => {
        t.mock.method(Math, 'random', () => 0.1);
        const request = t.mock.fn();
        const { api, doc, scans } = await runtime(t, [start], null, { request });
        const history = t.mock.method(doc.defaultView.AutoCardUpdaterAPI.zeroLayer, 'readHistory', async () => {
            if (mode === '抛错') throw Error('读取中断');
            return { ok: false, error: { code: 'scope-changed', message: '存档已切换' } };
        });
        api.eventDirector.reset();
        await api.eventDirector.advance({ preview: replay([start]), config });
        await api.eventDirector.advance({ preview: replay([start, clock(1)]), config });
        assert.equal(api.eventDirector.getStatus().lastError, mode === '抛错' ? '读取中断' : '存档已切换');
        assert.equal(history.mock.callCount(), 1);
        assert.deepEqual(scans, []);
        assert.equal(request.mock.callCount(), 0);
    });
}

test('尖塔界面时段推进：据点导演只请求一次，草稿订阅自动显示来电', async t => {
    const calls = [];
    const dice = t.mock.method(Math, 'random', () => 0.1);
    let question;
    const { api, doc, scans } = await runtime(t, [start, depart], null, {
        async request(req, options) {
            question = req;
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
    assert.equal(scans.length, 1);
    assertDirectorLore(question, scans[0]);
    assert.deepEqual(after.pendingRejected, []);
    assert.equal(after.pendingOps.filter(op => op.op === 'radio-spawn').length, 1);
    assert.equal(listPendingRadioCalls(after.preview, 'spire').length, 1);
});

for (const mode of ['choice', 'custom', 'timeout']) {
    test(`装配 ${mode}：开关、草稿和预览调用次数`, async t => {
        const requests = [];
        const encodings = [];
        const { api, doc, scans } = await runtime(t, mode === 'choice' ? field : climb(2), async (input, opts) => {
            requests.push({ input, opts });
            if (mode === 'timeout') return new Promise(() => {});
            return { ok: true, body: JSON.stringify({ reply: '听清了。', ending: '门口找到一份废铁。' }) };
        }, { request(req, opts) {
            encodings.push({ req, opts });
            return JSON.stringify([{ effects: { resources: { scrap: 1 } } }]);
        } });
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
            assert.ok(doc.querySelector('[data-radio-waiting]'));
        }
        for (let n = 0; n < 100 && !doc.querySelector('[data-radio-result],[data-radio-failed]'); n++) await new Promise(r => setTimeout(r, 10));
        const view = await api.replayCampWithDrafts();
        const responses = view.pendingOps.filter(op => op.op === 'radio-respond');
        assert.equal(responses.length, mode === 'timeout' ? 0 : 1);
        const call = view.preview.radioCalls.byId.radio_1;
        assert.equal(call.status, mode === 'timeout' ? 'pending' : 'resolved');
        assert.equal(requests.length, mode === 'choice' ? 0 : 1);
        assert.equal(encodings.length, mode === 'custom' ? 1 : 0);
        assert.deepEqual(scans, []);
        if (mode !== 'timeout') {
            const result = doc.querySelector('[data-radio-result]');
            assert.equal(result.dataset.radioContext, mode === 'choice' ? 'camp' : 'spire');
            assert.equal(result.querySelector('[role=status]').textContent, call.resolutionText);
            assert.match(result.querySelector('.impact').textContent, mode === 'choice' ? /\+2/ : /\+1/);
            result.querySelector('button').click();
            assert.equal(api.radioPanel.isOpen(), false);
        }
        if (mode !== 'choice') {
            assert.ok(requests[0].opts.previewOnly);
            const { input, opts } = requests[0];
            assert.equal(input, `路上有倒木。\n倒木挡道，怎么处理？\n我的回话：守好门`);
            assert.deepEqual(opts, {
                markerId: 'igs_radio_1', previewOnly: true, skipTableBackfill: true, signal: opts.signal,
                dbAssist: { plot: false, hybridRecall: true, hybridRecallCount: 30 },
                turnPrompts: [{
                    id: 'igs-radio-reply', position: 'system', role: 'system',
                    content: `你是老陶，地点：${call.source}，在场成员仅有老陶（男）。按营长指令收束这次来电。只返回 JSON：{"reply":"第一人称简短回电，不加姓名","ending":"结局结果栏，写清人物、所得、代价或伤势"}。不写标签、选项或结算代码。`,
                }],
            });
            if (mode === 'custom') {
                assert.equal(call.customReply, '守好门');
                assert.equal(call.resolutionText, '听清了。\n门口找到一份废铁。');
                assert.equal(encodings[0].opts.leaseKey, 'event-settlement');
                assert.doesNotMatch(JSON.stringify(encodings[0].req), /听清了|守好门|倒木|recall/);
                assert.equal(JSON.parse(encodings[0].req.user).ending, '门口找到一份废铁。');
                assert.deepEqual(responses[0].settlement, { cost: {}, effects: { resources: { scrap: 1 } } });
                assert.equal('resources' in responses[0] || 'morale' in responses[0], false);
            } else {
                assert.ok(requests[0].opts.signal.aborted);
                assert.equal(call.customReply, undefined);
                assert.ok(doc.querySelector('[data-radio-failed]'));
            }
        }
    });
}

test('委派小队时段命中：只召回本队与主角，队长来电，三选项经过统一规则后落盘', async () => {
    const state = replay(field.slice(0, -1));
    const exp = state.expeditions.byId.away;
    state.survivors.byId.m2 = { id: 'm2', name: '阿九', status: 'member' };
    state.chronicles = [
        { day: 1, title: '寻找绷带', participants: ['老陶'] },
        { day: 1, title: '主角旧事', participants: ['林野'] },
        { day: 1, title: '留守人员值班', participants: ['阿九'] },
        { day: 1, title: '内鬼身份', participants: ['老陶'] },
    ];
    const requests = [], ops = [];
    const dice = [0.9, 0.1];
    const director = createCampEventDirector({
        random: () => dice.shift(),
        requestSquadEvent: input => requestSquadEvent({ request(req, opts) {
            requests.push({ req, opts });
            const raw = callOp('camp');
            raw.npcName = '老陶';
            raw.speakerId = 'lead';
            if (requests.length === 1) raw.choices.pop();
            if (requests.length === 2) raw.choices[0].outcomeText = '长'.repeat(101);
            Object.assign(raw.choices[0].effects, { injury: { target: 'lead', level: '重伤' }, morale: 100 });
            return JSON.stringify(raw);
        } }, { ...input, resolveWorldInfo: emptyWorldInfo }, '副请求'),
        publish(op) { ops.push(op); return { ok: true }; },
    });
    const advance = totalSlots => director.advance({ preview: { ...state, clock: { ...state.clock, totalSlots } }, config });
    await advance(state.clock.totalSlots);
    await advance(state.clock.totalSlots + 1);
    assert.equal(requests.length, 3, director.getStatus().lastError);
    for (const { req, opts } of requests) {
        assert.equal(opts.leaseKey, 'radio-director');
        assert.deepEqual(req.recall.participants, ['老陶', '林野']);
        assert.deepEqual(req.recall.entities, ['老陶', '林野', exp.destName]);
        assert.deepEqual(req.recall.state.chronicles, state.chronicles.slice(0, 2));
        assert.doesNotMatch(JSON.stringify(req), /内鬼|暗线|留守人员|阿九/);
        assert.deepEqual(JSON.parse(req.messages[1].content).squad, [{ id: 'm1', name: '老陶', gender: '男' }]);
    }
    assert.equal(ops.length, 1);
    const [op] = ops;
    assert.equal(op.op, 'radio-spawn');
    assert.equal(op.speakerId, exp.leader);
    assert.equal(op.context, 'camp');
    assert.equal(op.choices.length, 3);
    assert.equal(op.choices[0].effects.injury, undefined);
    assert.equal(op.choices[0].effects.morale, 8);
    assert.ok(validateOp(op).ok);
    assert.equal(replay([...field.slice(0, -1), op]).radioCalls.byId[op.eventId].message, op.message);
});

test('小队导演连续三次缺少对话则放弃，不发布来电', async () => {
    const state = replay(field.slice(0, -1));
    const dice = [0.9, 0.1];
    let attempts = 0, published = 0;
    const director = createCampEventDirector({ random: () => dice.shift(),
        requestSquadEvent: input => requestSquadEvent({ request() {
            attempts++;
            return JSON.stringify({ ...callOp('camp'), message: '' });
        } }, { ...input, resolveWorldInfo: emptyWorldInfo }),
        publish() { published++; },
    });
    await director.advance({ preview: state, config });
    await director.advance({ preview: { ...state, clock: { ...state.clock, totalSlots: state.clock.totalSlots + 1 } }, config });
    assert.equal(attempts, 3);
    assert.equal(published, 0);
    assert.match(director.getStatus().lastError, /对话/);
});

test('radio-respond 结构与重放：新结算代码按参与人落账，旧日志净变化不重裁', () => {
    const custom = respond({ customReply: '找条小路', outcomeText: '队员回报。', settlement: {
        cost: { food: 1 }, effects: { favorTarget: 'm1', favorDelta: 2, item: 'frag_grenade', injury: { target: 'lead', level: '重伤' } },
    } });
    assert.ok(validateOp(custom).ok);
    for (const bad of [null, [], { cost: 1 }, { effects: 'x' }, { check: [] }]) {
        assert.equal(validateOp({ ...custom, settlement: bad }).ok, false);
    }
    assert.equal(validateOp({ ...custom, morale: 1 }).ok, false);
    assert.equal(validateOp(respond({ choiceId: 'clear', settlement: custom.settlement })).ok, false);
    const before = replay(field);
    const after = replay([...field, custom]);
    assert.equal(after.camp.resources.food, before.camp.resources.food - 1);
    assert.equal(after.survivors.byId.m1.dims.好感, before.survivors.byId.m1.dims.好感 + 2);
    assert.equal(after.camp.tacticalBag.frag_grenade, 1);
    assert.equal(after.survivors.byId.lead.injury, before.survivors.byId.lead.injury);
    assert.deepEqual(replayJournal([turn([...field, custom])], config, scope).radioCalls, after.radioCalls);
    const legacy = respond({ customReply: '记号', outcomeText: '已记好。', resources: { wood: 10 }, morale: 10 });
    const historic = replayJournal([turn([...field, legacy])], config, scope);
    assert.equal(historic.camp.resources.wood, before.camp.resources.wood + 10);
    assert.equal(historic.camp.morale, before.camp.morale + 10);
    assert.deepEqual(historic.radioCalls, replay([...field, legacy]).radioCalls);
});

test('编码三次失败不加草稿、不落账；放弃回到来电，重试成功仅写一条回复', async t => {
    const calls = [];
    let valid = false;
    const note = (chronicleId, title, who) => ({ v: 1, op: 'chronicle-add', chronicleId, title, summary: title, participants: [who] });
    const ops = [...field, note('out', '小队记录', 'm1'), note('home', '主角记录', 'lead'),
        note('base', '留守记录', 'm2'), note('spy', '营地暗线', 'lead')];
    const { api, doc, scans } = await runtime(t, ops, null, { request(req, opts) {
        calls.push({ req, opts });
        if (opts.leaseKey === 'radio-reply') {
            return JSON.stringify({ reply: '刚搬开一根。', ending: '队员拿到废铁。' });
        }
        return valid ? '[{"effects":{"resources":{"scrap":1}}}]' : '[{"effects":{"resources":{"scrap":999}}}]';
    } }, worldInfoHost('倒木'));
    await api.campPanel.open();
    const before = await api.replayCampWithDrafts();
    assert.ok(api.openRadioCall('radio_1').ok);
    for (const action of ['abandon', 'retry']) {
        doc.querySelector('[data-radio-open] input').value = '搬开倒木';
        doc.querySelector('[data-radio-action="reply"]').click();
        for (let i = 0; i < 100 && !doc.querySelector('[data-radio-failed]'); i++) await tick();
        const failed = doc.querySelector('[data-radio-failed]');
        assert.match(failed.textContent, /推演中断/);
        assert.deepEqual(calls.map(c => c.opts.leaseKey), ['radio-reply', 'event-settlement', 'event-settlement', 'event-settlement']);
        const { req } = calls[0];
        const dest = before.preview.expeditions.byId.away.destName;
        assert.deepEqual(req.recall.participants, ['老陶', '林野']);
        assert.deepEqual(req.recall.entities, ['老陶', '林野', dest]);
        assert.equal(req.recall.query, dest);
        assert.match(JSON.stringify(req.recall.state.chronicles), /小队记录/);
        assert.match(JSON.stringify(req.recall.state.chronicles), /主角记录/);
        assert.doesNotMatch(JSON.stringify(req), /留守记录|内鬼|暗线|hiddenRoles|dbAssist/);
        assertDirectorLore(req, scans.at(-1));
        assert.deepEqual(Object.keys(req).sort(), ['messages', 'recall']);
        assert.match(req.messages[0].content, /在场成员仅有老陶（男）。.*简短回电.*结局结果栏/);
        assert.equal(req.messages[2].content, '路上有倒木。\n倒木挡道，怎么处理？\n我的回话：搬开倒木');
        for (const { req } of calls.slice(1)) assert.doesNotMatch(JSON.stringify(req), /灰雾笼罩废土|码头有暗礁|世界设定参考|"messages"/);
        assert.equal(scans.length, action === 'abandon' ? 1 : 2);
        for (const { req } of calls.slice(1)) assert.doesNotMatch(JSON.stringify(req), /搬开|刚搬|recall/);
        const after = await api.replayCampWithDrafts();
        assert.deepEqual(after.pendingOps, before.pendingOps);
        assert.deepEqual(after.preview.radioCalls, before.preview.radioCalls);
        assert.deepEqual(after.preview.camp.resources, before.preview.camp.resources);
        calls.length = 0;
        valid = action === 'retry';
        failed.querySelector(`[data-radio-action="${action}"]`).click();
    }
    for (let i = 0; i < 100 && !doc.querySelector('[data-radio-result]'); i++) await tick();
    assert.equal(doc.querySelector('[data-radio-result]').dataset.radioContext, 'camp');
    assert.deepEqual(calls.map(c => c.opts.leaseKey), ['radio-reply', 'event-settlement']);
    const final = await api.replayCampWithDrafts();
    assert.equal(final.pendingOps.filter(op => op.op === 'radio-respond').length, 1);
    assert.equal(final.preview.camp.resources.scrap, before.preview.camp.resources.scrap + 1);
});

test('装配委派导演：时段命中后小队来电写入草稿并在据点接听', async t => {
    const requests = [];
    const dice = t.mock.method(Math, 'random', () => 0.1);
    let question;
    const { api, doc, scans } = await runtime(t, field.slice(0, 2), null, { request(req, opts) {
        requests.push(opts.leaseKey);
        if (opts.leaseKey === 'radio-director') question = req;
        return JSON.stringify(callOp('camp'));
    } });
    dice.mock.restore();
    await api.campPanel.open();
    const view = await api.replayCampWithDrafts();
    assert.ok((await api.draftsStore.enqueueOp(view.scope, clock(1))).ok);
    for (let i = 0; i < 100 && !doc.querySelector('[data-radio-alert]'); i++) await tick();
    assert.ok(doc.querySelector('[data-radio-alert]'), api.eventDirector.getStatus().lastError);
    const after = await api.replayCampWithDrafts();
    assert.equal(requests.filter(k => k === 'radio-director').length, 1);
    assertDirectorLore(question, scans.find(s => s.scan[0].includes('"leader"')));
    assert.deepEqual(after.pendingRejected, []);
    const [call] = listPendingRadioCalls(after.preview, 'camp');
    assert.ok(api.openRadioCall(call.id).ok);
    assert.equal(doc.querySelector('[data-radio-name]').textContent, '老陶');
    assert.equal(doc.querySelectorAll('[data-radio-choice]').length, 3);
});

test('支付不能借用尚未到手的资源；有 check 的预设与自定义按相同代码确定性重放', () => {
    const op = callOp('camp');
    op.choices[0].cost = { wood: 1 };
    const ops = [...field.slice(0, -1), op];
    const state = replay(ops);
    state.camp.resources.wood = 0;
    assert.equal(applyRadioRespondOp(state, config, respond({ choiceId: 'clear' })).reason, 'radio-insufficient-resources');
    const check = { stat: 'dex', dc: 13, failOutcomeText: '没能搬开。', failEffects: { morale: -2 } };
    op.choices[0].check = check;
    for (const choice of [respond({ choiceId: 'clear' }), respond({ customReply: '搬开。', outcomeText: '道路畅通。',
        settlement: { cost: { wood: 1 }, effects: op.choices[0].effects, check } })]) {
        const before = replay(ops);
        const after = replay([...ops, choice]);
        const call = after.radioCalls.byId.radio_1;
        assert.equal(typeof call.checkOutcome.passed, 'boolean');
        const passed = call.checkOutcome.passed;
        assert.equal(call.resolutionText, passed ? '道路畅通。' : '没能搬开。');
        assert.equal(after.camp.resources.wood, before.camp.resources.wood + (passed ? 1 : -1));
        assert.equal(after.camp.morale, before.camp.morale + (passed ? 1 : -2));
        assert.deepEqual(replayJournal([turn([...ops, choice])], config, scope).radioCalls, after.radioCalls);
    }
});

test('小队导演只保留本队好感对象：在营成员不受影响，合法目标不改指领队', async () => {
    const state = replay(field.slice(0, -1));
    const exp = state.expeditions.byId.away;
    const members = state.survivors.byId;
    members.m2 = { ...structuredClone(members.m1), id: 'm2', name: '阿九' };
    members.m3 = { id: 'm3', name: '林舟', status: 'member', dims: { 好感: 10, 信任: 10 } };
    exp.squad.push('m2');
    const raw = callOp('camp');
    raw.choices[0].effects = { favorTarget: 'm3', favorDelta: 6, morale: 1 };
    raw.choices[1].effects = { favorTarget: 'm2', favorDelta: 6 };
    const result = await requestSquadEvent({ request: () => JSON.stringify(raw) }, {
        state, exp, recall: { query: exp.destName }, shouldStart: () => true, resolveWorldInfo: emptyWorldInfo,
    });
    assert.ok(result.ok);
    assert.deepEqual(result.op.choices[0].effects, { morale: 1 });
    assert.deepEqual(result.op.choices[1].effects, { favorTarget: 'm2', favorDelta: 6 });
    assert.ok(applyRadioSpawnOp(state, result.op).ok);
    for (const choiceId of ['clear', 'wait']) {
        const next = structuredClone(state);
        assert.ok(applyRadioRespondOp(next, config, { ...respond({ choiceId }), callId: result.op.eventId }).ok);
        const after = next.survivors.byId;
        assert.deepEqual(after.m3.dims, members.m3.dims);
        assert.deepEqual(after.m1.dims, members.m1.dims);
        assert.equal(after.m2.dims.好感, members.m2.dims.好感 + (choiceId === 'wait' ? 6 : 0));
        assert.equal(after.m2.dims.信任, members.m2.dims.信任 + (choiceId === 'wait' ? 3 : 0));
    }
});

test('据点导演未写单人好感对象时仍绑定事件 NPC，按原好感和信任公式结算一次', () => {
    const state = replay([start]);
    const member = state.survivors.byId.m1;
    const raw = { ...callOp('camp'), npcName: member.name };
    raw.choices[0].effects = { favorDelta: 5 };
    const spawn = buildEventSpawnOp(sanitizeDirectorEvent(raw, state), 1);
    assert.equal(spawn.npcId, member.id);
    assert.deepEqual(spawn.choices[0].effects, { favorTarget: member.id, favorDelta: 5 });
    const after = replay([start, spawn, { v: 1, op: 'event-resolve', eventId: spawn.eventId, choiceId: 'clear' }]);
    assert.equal(after.events.byId[spawn.eventId].status, 'resolved');
    assert.equal(after.survivors.byId.m1.dims.好感, member.dims.好感 + 5);
    assert.equal(after.survivors.byId.m1.dims.信任, member.dims.信任 + 3);
});

test('未接来电优先改选付得起且无 cost 的项，再选可支付项，均不可支付只落文案', () => {
    const spawn = callOp('camp');
    spawn.choices[0].effects = { resources: { food: -1 }, morale: 3, injury: { target: 'm1', level: '重伤' } };
    spawn.choices[0].check = { stat: 'dex', dc: 12, failEffects: { morale: -2 } };
    spawn.choices[1].cost = { wood: 1 };
    spawn.choices[2].effects.resources = { water: -1 };
    for (const [wood, water, expected] of [[1, 1, 'leave'], [1, 0, 'wait'], [0, 0, 'clear']]) {
        const state = replay([...field.slice(0, -1), spawn]);
        const [call] = listPendingRadioCalls(state);
        assert.equal(call.autoIndex, 0);
        Object.assign(state.camp.resources, { food: 0, wood, water });
        const before = structuredClone(state);
        tickCampRadioCalls(state, config, 2);
        assert.equal(call.status, 'auto-resolved');
        assert.equal(call.resolutionText, spawn.choices.find(c => c.id === expected).outcomeText);
        assert.ok(state.pendingBriefLines.at(-1).includes(call.resolutionText));
        assert.equal(call.checkOutcome, undefined);
        assert.deepEqual(state.survivors, before.survivors);
        assert.deepEqual(state.camp.resources, { ...before.camp.resources,
            wood: wood - Number(expected === 'wait'), water: water - Number(expected === 'leave') });
        assert.equal(state.camp.morale, before.camp.morale + ({ leave: 1, wait: -1, clear: 0 })[expected]);
        if (expected === 'clear') {
            assert.equal(call.impactText, '');
            assert.deepEqual(state.camp, before.camp);
            assert.deepEqual(state.expeditions, before.expeditions);
        }
    }
});

test('外出记忆：追加主角、重复队员和队内主角只记一次，不改变原小队', () => {
    const state = replay(field);
    const squad = Object.freeze(['m1', 'm1']);
    assert.deepEqual(expeditionMemory(state, squad).participants, ['老陶', '林野']);
    assert.deepEqual(expeditionMemory(state, ['lead', 'm1', 'lead']).participants, ['林野', '老陶']);
    assert.deepEqual(expeditionMemory(state, []).participants, ['林野']);
});

for (const mode of ['reject', 'timeout']) {
    test(`委派回电副请求 ${mode}：不调用零层预生成、不编码、不落账`, async t => {
        const generate = t.mock.fn();
        const request = t.mock.fn(async () => {
            if (mode === 'timeout') return new Promise(() => {});
            throw Error('副请求失败');
        });
        const { api, doc } = await runtime(t, field, generate, { request });
        await api.campPanel.open();
        const before = await api.replayCampWithDrafts();
        assert.ok(api.openRadioCall('radio_1').ok);
        doc.querySelector('[data-radio-open] input').value = '绕个路';
        doc.querySelector('[data-radio-action="reply"]').click();
        for (let i = 0; i < 100 && !doc.querySelector('[data-radio-failed]'); i++) await new Promise(r => setTimeout(r, 10));
        assert.ok(doc.querySelector('[data-radio-failed]'));
        assert.equal(generate.mock.callCount(), 0);
        assert.equal(request.mock.callCount(), 1);
        const [req, opts] = request.mock.calls[0].arguments;
        assert.deepEqual(req.recall.participants, ['老陶', '林野']);
        assert.equal(opts.leaseKey, 'radio-reply');
        assert.equal(opts.signal.aborted, mode === 'timeout');
        const after = await api.replayCampWithDrafts();
        assert.deepEqual(after.pendingOps, before.pendingOps);
        assert.deepEqual(after.preview.radioCalls, before.preview.radioCalls);
        assert.deepEqual(after.preview.camp.resources, before.preview.camp.resources);
    });
}

test('据点、尖塔和小队导演：每次触发只原生扫描一次，三次重试沿用同一段世界设定', async t => {
    const state = replay(field.slice(0, -1));
    const exp = state.expeditions.byId.away;
    const node = { id: 'f5_0', floor: 5, title: '河边的梯子' };
    const { ctx, resolveWorldInfo, scans } = worldInfoHost('老陶');
    const request = t.mock.fn(() => '无效');
    const secondaryLlm = { request };
    const director = createCampEventDirector({ secondaryLlm, resolveWorldInfo, readRecentStory: emptyRecentStory });
    const camp = replay([start]);
    await director.requestEvent({ state: camp, config });
    await director.requestEvent({ state, config, channel: 'room', exp, node });
    await requestSquadEvent(secondaryLlm, { state, exp, recall: { query: exp.destName }, shouldStart: () => true, resolveWorldInfo });
    assert.equal(scans.length, 3);
    assert.equal(request.mock.callCount(), 9);
    for (const [i, key] of ['camp-event-director', 'spire-event-director', 'radio-director'].entries()) {
        for (const { arguments: [req, options] } of request.mock.calls.slice(i * 3, i * 3 + 3)) {
            assert.equal(options.leaseKey, key);
            assertDirectorLore(req, scans[i]);
        }
    }
    assert.equal(ctx.eventSource.listenerCount('loaded'), 0);
});

test('导演保留正文与标签规则并声明本次只输出 JSON，排除名单为空时从未挂监听', async t => {
    const { ctx, scans, resolveWorldInfo } = worldInfoHost();
    const on = t.mock.method(ctx.eventSource, 'on');
    const request = t.mock.fn(() => JSON.stringify(callOp('camp')));
    const director = createCampEventDirector({ secondaryLlm: { request }, resolveWorldInfo, readRecentStory: emptyRecentStory });
    await director.requestEvent({ state: replay([start]), config });
    assertDirectorLore(request.mock.calls[0].arguments[0], scans[0]);
    assert.equal(on.mock.callCount(), 0);
    assert.equal(ctx.eventSource.listenerCount('loaded'), 0);
    const regular = await resolveWorldInfo({ description: '老陶' });
    assert.equal(on.mock.callCount(), 0);
    assert.equal(regular.text, '灰雾笼罩废土\n码头有暗礁\n必须输出正文\n必须输出标签');
});

for (const reason of ['WORLDINFO_RESOLVE_FAILED', 'WORLDINFO_TIMEOUT']) {
    test(`世界书 ${reason}：据点放弃本时段并记录原因，尖塔与小队返回失败，无发送或发布`, async t => {
        const { ctx, resolveWorldInfo } = worldInfoHost();
        const scan = t.mock.method(ctx, 'getWorldInfoPrompt', async () => {
            if (reason === 'WORLDINFO_TIMEOUT') return new Promise(() => {});
            throw Error('读取失败');
        });
        const request = t.mock.fn(), publish = t.mock.fn();
        const secondaryLlm = { request };
        const director = createCampEventDirector({ secondaryLlm, publish, resolveWorldInfo,
            readRecentStory: emptyRecentStory, random: () => 0 });
        const view = { preview: replay([start, clock(1)]), config };
        await director.advance({ preview: replay([start]), config });
        await director.advance(view);
        await director.advance(view);
        assert.equal(director.getStatus().lastError, reason);
        assert.equal(scan.mock.callCount(), 1);
        const state = replay(field.slice(0, -1));
        const exp = state.expeditions.byId.away;
        const node = { floor: 5, title: '河边的梯子' };
        assert.deepEqual(await director.requestEvent({ state, config, channel: 'room', exp, node }), { ok: false, reason });
        assert.deepEqual(await requestSquadEvent(secondaryLlm, { state, exp, recall: { query: exp.destName },
            shouldStart: () => true, resolveWorldInfo }), { ok: false, reason });
        assert.equal(scan.mock.callCount(), 3);
        assert.equal(ctx.eventSource.listenerCount('loaded'), 0);
        assert.equal(request.mock.callCount(), 0);
        assert.equal(publish.mock.callCount(), 0);
    });
}

for (const mode of ['reject', 'timeout']) {
    test(`小队回电读取世界书 ${mode}：不发送、不落账，超过回电时限的迟到结果也不发送`, async t => {
        const world = worldInfoHost();
        const gate = Promise.withResolvers();
        const scan = t.mock.method(world.ctx, 'getWorldInfoPrompt', async () => {
            if (mode === 'timeout') return gate.promise;
            throw Error('读取失败');
        });
        const request = t.mock.fn(), generate = t.mock.fn();
        const { api, doc } = await runtime(t, field, generate, { request }, world);
        await api.campPanel.open();
        const before = await api.replayCampWithDrafts();
        assert.ok(api.openRadioCall('radio_1').ok);
        doc.querySelector('[data-radio-open] input').value = '绕个路';
        doc.querySelector('[data-radio-action="reply"]').click();
        for (let i = 0; i < 100 && !doc.querySelector('[data-radio-failed]'); i++) await new Promise(r => setTimeout(r, 10));
        assert.ok(doc.querySelector('[data-radio-failed]'));
        gate.resolve({ worldInfoString: '迟到的设定' });
        await tick();
        assert.equal(scan.mock.callCount(), 1);
        assert.equal(world.ctx.eventSource.listenerCount('loaded'), 0);
        assert.equal(generate.mock.callCount(), 0);
        assert.equal(request.mock.callCount(), 0);
        const after = await api.replayCampWithDrafts();
        assert.deepEqual(after.pendingOps, before.pendingOps);
        assert.deepEqual(after.preview.radioCalls, before.preview.radioCalls);
        assert.deepEqual(after.preview.camp.resources, before.preview.camp.resources);
    });
}

test('原生扫描成功但无参考内容时只发送任务与用户消息；接口缺失则不发送', async t => {
    const { ctx, resolveWorldInfo } = worldInfoHost();
    const request = t.mock.fn(() => JSON.stringify(callOp('camp')));
    const director = createCampEventDirector({ secondaryLlm: { request }, resolveWorldInfo, readRecentStory: emptyRecentStory });
    const state = replay([start]);
    ctx.getWorldInfoPrompt = () => ({ worldInfoString: '' });
    await director.requestEvent({ state, config });
    assert.equal(request.mock.callCount(), 1);
    assert.deepEqual(request.mock.calls[0].arguments[0].messages.map(m => m.role), ['system', 'user']);
    delete ctx.getWorldInfoPrompt;
    assert.deepEqual(await director.requestEvent({ state, config }), { ok: false, reason: 'WORLDINFO_UNAVAILABLE' });
    assert.equal(request.mock.callCount(), 1);
});
