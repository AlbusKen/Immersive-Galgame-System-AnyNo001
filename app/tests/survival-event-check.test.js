import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createImmersiveSegmentRunner, parseSegmentOutcome } from '../src/survival/immersive-segment-runner.js';
import { buildImmersiveEventOpeningPrompt, buildImmersiveEventSegmentPrompt, eventDisplayText, resolvePresetChoicePayload } from '../src/survival/camp-event-runner.js';
import { renderEventStageDockHtml } from '../src/visual/survival/survival-igs-hud.js';
import { runEventCheck, SKILL_STAT_LABELS } from '../src/survival/camp-skill-check.js';
import { applyEventResolveOp } from '../src/survival/camp-events.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { toLogicalChatList, toLogicalMessageView } from '../src/survival/logical-message-view.js';
import { composeTurnInput, projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { parseTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { parseBodySurvivalTags, replayJournal } from '../src/survival/turn-journal/replay.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'gate', protagonist: { name: '林野', occupation: '退役工兵' } };
const tag = '[surv:event-check|cha|困难|说服两名探子|二人动摇倒戈|恼羞成怒拔刀]';
const choices = '[surv:event-choices|闸口|来客|advance::交涉::询问|settle::撤离::关门::众人撤离]';
const fight = '[surv:event-choices|闸口|冲突|combat::迎战::保护门卫::闸口激战::探子*2::普通|settle::退避::关门::众人后退]';
const suspense = `我放下了手中的枪。${tag}`;
const hidden = /eventCheck|event-check|surv-turn|检定|判定|掷骰|骰子|\bDC\b|d20|"roll"|"passed"|"modifier"/i;
const event = { kind: 'camp-event' };
const tick = () => new Promise(resolve => setImmediate(resolve));

function memory() {
    const data = new Map();
    return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('只识别事件提议：六维中英文、四档难度、悬念段无选项且不结案', () => {
    for (const [key, label] of Object.entries(SKILL_STAT_LABELS)) {
        for (const skill of [key, label]) {
            for (const [level, dc] of Object.entries({ 简单: 10, 普通: 12, 困难: 15, 极难: 18 })) {
                const text = tag.replace('cha', skill).replace('困难', level);
                const parsed = parseSegmentOutcome(`${text}${choices}[surv:event-resolve|gate|完结]`, event);
                assert.equal(parsed.check.stat, key);
                assert.equal(parsed.check.dc, dc);
                assert.equal(parsed.concluded, false);
                assert.deepEqual(parsed.choices, []);
                assert.deepEqual(parsed.diagnostics, []);
            }
        }
    }
    assert.equal(parseSegmentOutcome(suspense, { kind: 'expedition' }).check, undefined);
    assert.equal(parseSegmentOutcome(`<think>${tag}</think>${choices}`, event).check, undefined);
});

test('非法技能、难度、空字段、缺字段、附加骰值及嵌入标签整条丢弃，不影响普通选项', () => {
    for (const bad of ['运气|简单|甲|乙|丙', 'constructor|普通|甲|乙|丙', 'str|18|甲|乙|丙', 'dex|toString|甲|乙|丙',
        'wis|简单|甲|乙', 'con|困难|甲||丙', 'int|普通|甲|乙|丙|20', 'cha|普通|甲|乙|<surv-turn>']) {
        const text = `[surv:event-check|${bad}]`;
        assert.deepEqual(parseBodySurvivalTags(text), []);
        assert.deepEqual(parseSegmentOutcome(text + choices, event), parseSegmentOutcome(choices, event));
    }
});

test('开篇和自定义行动提示词约束提议边界，不让模型先写结局或选择', () => {
    for (const prompt of [buildImmersiveEventOpeningPrompt(), buildImmersiveEventSegmentPrompt({ action: { kind: 'custom', text: '我说服他们。' } })]) {
        assert.match(prompt, /surv:event-check/);
        assert.match(prompt, /不输出 \[surv:event-choices\]/);
        assert.match(prompt, /不得指定骰值/);
        assert.match(prompt, /不得翻案/);
    }
});

for (const [id, passed] of [['gate_win', true], ['gate_fail', false]]) {
    test(`提交后自动续写，${id} 只注入对应分支；后续推进、并发、重放均不重复`, async () => {
        const storage = memory();
        const ops = [];
        let reads = 0, commits = 0, generations = 0;
        const runner = createImmersiveSegmentRunner({
            storage,
            getEventCheckContext: () => ({ getAbilityScore() { reads++; return 10; } }),
            saveEventCheck: async (_, op) => {
                assert.equal(commits, 1);
                assert.deepEqual(JSON.parse(storage.getItem(runner.getStorageKey())).records[id].segments[0].checkResult, op.eventCheck);
                ops.push(op);
                return { ok: true };
            },
            submitSegment: async req => {
                generations++;
                if (req.segmentIndex === 3) return { ok: true, body: '继续观察。' };
                if (req.segmentIndex === 1) return { ok: true, body: `${suspense}${choices}[surv:res|food|-5]${tag}` };
                assert.equal(ops.length, 1);
                assert.equal(req.action.checkId, ops[0].chronicleId);
                assert.equal(req.checkOp.eventCheck.passed, passed);
                const guide = req.turnPrompts[0].content;
                assert.match(guide, /【事件检定·程序裁定】/);
                assert.ok(guide.includes(passed ? '二人动摇倒戈' : '恼羞成怒拔刀'));
                assert.ok(!guide.includes(passed ? '恼羞成怒拔刀' : '二人动摇倒戈'));
                assert.doesNotMatch(req.playerText, hidden);
                const ending = passed ? `他们放下了武器。[surv:event-resolve|${id}|暂时休战]` : `他们亮出刀刃。${fight}`;
                return { ok: true, body: `${ending}${tag}[surv:res|food|-90][surv:morale|-99][surv:injury|主角|重伤|无][igs-fx:item|获得|枪]` };
            },
            commitSegment: async () => { commits++; await tick(); return { ok: true, turnId: `t${commits}`, ordinal: commits }; },
        });
        const ready = await runner.start('camp-event', id);
        assert.equal(ready.phase, 'segment-ready');
        assert.equal(ready.segment.body, '我放下了手中的枪。');
        assert.equal(reads, 0);
        assert.equal(generations, 1);
        const [opened, duplicate] = await Promise.all([runner.openSegment(id), runner.openSegment(id)]);
        assert.equal(duplicate.duplicate, true);
        const outcome = await opened.outcomeFlight;
        assert.ok(outcome.ok, outcome.error?.message);
        assert.equal(outcome.segment.segmentIndex, 2);
        assert.equal(reads, 1);
        assert.equal(generations, 2);
        assert.equal(ops.length, 1);
        assert.equal(commits, 1);
        assert.equal(outcome.record.segments[0].checkResult.passed, passed);
        assert.doesNotMatch(outcome.segment.body, /event-check|surv:res|morale|injury|igs-fx:item/);
        assert.equal(outcome.isConclusionSegment, passed);
        if (!passed) assert.deepEqual(outcome.choices.map(c => c.type), ['combat', 'settle']);
        const [committed, repeated] = await Promise.all([runner.openSegment(id), runner.openSegment(id)]);
        assert.equal(committed.ok, true);
        assert.equal(repeated.duplicate, true);
        assert.equal(commits, 2);
        const next = await runner.submitCustomAction(id, '继续');
        if (passed) assert.equal(next.reason, 'segment-already-concluded');
        else assert.equal(next.segment.segmentIndex, 3);
        assert.equal(generations, passed ? 2 : 3);
        assert.equal(ops.length, 1);
        const check = parseSegmentOutcome(tag, event).check;
        const args = { check, segmentIndex: 1, eventId: id };
        assert.deepEqual(runEventCheck(args), runEventCheck(args));
        assert.deepEqual(ops[0].eventCheck, runEventCheck(args));
        const turns = [1, 2].map(ordinal => ({ ordinal, turnId: `t${ordinal}`, body: '', input: composeTurnInput({ playerText: '我等着。', ops }).input }));
        const state = replayJournal(turns, config);
        assert.deepEqual(state.eventChecks, { [ops[0].chronicleId]: ops[0].eventCheck });
        assert.equal(state.acceptedOps.length, 1);
        assert.deepEqual(state.chronicles, []);
        assert.equal(validateOp({ ...ops[0], eventCheck: { ...ops[0].eventCheck, roll: 21 } }).ok, false);
        assert.equal(validateOp({ ...ops[0], eventCheck: { ...ops[0].eventCheck, passed: !passed } }).ok, false);
    });
}

test('失败后选择退避不触发同名预设检定、资源效果或奖励', () => {
    const preset = resolvePresetChoicePayload({ event: { segmentIndex: 3 }, narrativeOnly: true,
        action: { choiceIdx: 1, label: '退避', presetEffectsSpec: '口粮-90,士气-90', intelAdvantage: true },
        linkedEvent: { choices: [{ id: 'danger', label: '退避', check: { stat: 'cha', dc: 12 }, cost: { food: 2 } }] } });
    assert.deepEqual(preset.effects, {});
    assert.deepEqual(preset.cost, {});
    assert.equal(preset.presetChoice.check, undefined);
    assert.equal(preset.choiceId, 'outcome_3_1');
});

test('中断重载和生成失败重试只续写，不重读六维、不重复入账', async () => {
    const storage = memory();
    const suspended = Promise.withResolvers();
    const journal = {};
    const requests = [];
    let saves = 0, reads = 0;
    const create = () => createImmersiveSegmentRunner({
        storage, getEventCheckContext: () => ({ preview: { eventChecks: journal }, getAbilityScore() { reads++; return 12; } }),
        saveEventCheck: (_, op) => { saves++; journal[op.chronicleId] = op.eventCheck; return { ok: true }; },
        commitSegment: () => ({ ok: true, ordinal: 1, turnId: 't1' }),
        submitSegment: req => {
            if (!req.action) return { ok: true, body: suspense };
            requests.push(req);
            if (requests.length === 1) return suspended.promise;
            if (requests.length === 2) return { ok: false, message: '信号中断' };
            return { ok: true, body: '探子后退。[surv:event-resolve|gate|收场]' };
        },
    });
    const runner = create();
    await runner.start('camp-event', 'gate');
    await runner.openSegment('gate');
    await tick();
    assert.equal(requests.length, 1);
    const recovered = create();
    assert.equal(recovered.getState('gate').lastError.code, 'background-generation-interrupted');
    assert.equal((await recovered.retry('gate')).phase, 'failed');
    assert.equal((await recovered.retry('gate')).isConclusionSegment, true);
    assert.equal(requests.length, 3);
    assert.equal(reads, 1);
    assert.equal(saves, 1);
    for (const request of requests) {
        assert.deepEqual(request.checkOp, requests[0].checkOp);
        assert.deepEqual(request.turnPrompts, requests[0].turnPrompts);
    }
});

test('提交失败不掷骰，草稿写入失败阻止生成，重试复用原段结果', async () => {
    let commits = 0, saves = 0, reads = 0, generations = 0;
    const runner = createImmersiveSegmentRunner({
        storage: memory(), getEventCheckContext: () => ({ getAbilityScore() { reads++; return 10; } }),
        commitSegment: () => ({ ok: ++commits > 1, ordinal: 1, turnId: 't1' }),
        saveEventCheck: () => ({ ok: ++saves > 1 }),
        submitSegment: () => ({ ok: true, body: ++generations === 1 ? suspense : '他们后退了。[surv:event-resolve|gate|后退]' }),
    });
    await runner.start('camp-event', 'gate');
    assert.equal((await runner.openSegment('gate')).ok, false);
    assert.equal(reads, 0);
    assert.equal((await (await runner.openSegment('gate')).outcomeFlight).phase, 'failed');
    assert.equal(generations, 1);
    assert.equal((await runner.retry('gate')).ok, true);
    assert.equal(reads, 1);
    assert.equal(generations, 2);
});

test('预设事件选项、结果与纪要隐藏机制词，不改原记录', () => {
    const preset = { label: '打探', desc: '魅力判定 → 摸清路线', check: { stat: 'cha', dc: 15 } };
    const html = renderEventStageDockHtml({ mode: 'segment', kind: 'camp-event', choices: [preset] });
    assert.doesNotMatch(html, hidden);
    assert.match(html, /摸清路线/);
    assert.equal(preset.desc, '魅力判定 → 摸清路线');
    assert.equal(eventDisplayText('选择「打探」（魅力判定失手）。'), '选择「打探」。');
    assert.equal(eventDisplayText('魅力/口才交涉通过（1d20(17) + 魅力(+2) = 19 vs DC 15），来客留下。'), '来客留下。');
});

test('无新字段旧档照常恢复，旧预设选项仍封顶 15', async () => {
    const storage = memory();
    const create = () => createImmersiveSegmentRunner({ storage,
        submitSegment: () => ({ ok: true, body: `门口有人。${choices}` }),
        commitSegment: () => ({ ok: true, ordinal: 1, turnId: 't1' }) });
    await create().start('camp-event', 'gate');
    const restored = create();
    const opened = await restored.openSegment('gate');
    assert.equal(opened.outcomeFlight, undefined);
    assert.equal(opened.phase, 'viewing');
    assert.equal((await restored.chooseOption('gate', 'choice_2')).mode, 'settle');
    const state = replayJournal([{ turnId: 't1', ordinal: 1, body: '', input: composeTurnInput({ ops: [start] }).input }], config);
    state.events.byId.gate = { id: 'gate', title: '探子', status: 'active', choices: [] };
    const res = applyEventResolveOp(state, config, { eventId: 'gate', choiceId: 'ask',
        presetChoice: { id: 'ask', label: '询问', check: { stat: 'cha', dc: 18 } } });
    assert.ok(res.ok, res.reason);
    assert.equal(res.choice.check.dc, 15);
});

test('自定义行动经真实 bootstrap 自动续写，先入日志再请求；阅读器、输入投影和用户楼层不露机制', async t => {
    const { window: win } = new JSDOM('<!doctype html><div id="chat"></div>', { url: 'http://localhost/' });
    const scope = { sessionId: 'gate', branchId: 'main' };
    win.SillyTavern = { getContext: () => ({ chatId: 'gate', name1: '林野', chat: [] }) };
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    // 仅验证剧情、输入和等待状态，不让 jsdom 解析整套舞台主题。
    const create = win.document.createElement.bind(win.document);
    win.document.createElement = (name, ...args) => {
        const el = create(name, ...args);
        if (name === 'style') el.type = 'text/plain';
        return el;
    };
    win.scrollTo = () => {};
    const turns = [{ turnId: 't1', ordinal: 1, parentTurnId: null, body: '刚刚踏入废土。',
        input: composeTurnInput({ ops: [start, { v: 1, op: 'camp-establish', campName: '旧砖窑营地' }] }).input }];
    const requests = [];
    const outcome = Promise.withResolvers();
    win.AutoCardUpdaterAPI = {
        async submitZeroLayerConcurrent(input, opts) {
            requests.push({ input, opts });
            if (requests.length === 1) return { ok: true, ...scope, body: `门口有人。${choices}` };
            if (requests.length === 2) return { ok: true, ...scope, body: suspense };
            return outcome.promise;
        },
        async commitZeroLayerPreparedTurn({ input, body }) {
            const ordinal = turns.length + 1, turnId = `t${ordinal}`;
            turns.push({ turnId, ordinal, body, input, parentTurnId: turns.at(-1).turnId });
            return { ok: true, turnId, ordinal };
        },
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: turns.length,
                headTurnId: turns.at(-1).turnId, currentBody: turns.at(-1).body, status: 'published', snapshotToken: `s${turns.length}` } }; },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: win, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoEnterSurvivalUi: false, autoAttachExplorationPill: false });
    t.after(async () => { await api.shutdown(); win.close(); });
    await api.replayCampWithDrafts();
    await api.segmentRunner.start('camp-event', 'gate', { title: '探子', playerText: '去闸口。' });
    assert.equal((await api.openImmersiveCampEvent('opening', 'gate')).ok, true);
    assert.equal((await api.submitReaderInput('我试着说服他们。')).ok, true);
    assert.equal(api.campPanel.getState().open, true);
    assert.equal(requests.length, 2);
    const flight = api.openImmersiveCampEvent('continue', 'gate');
    const reader = () => win.document.querySelector('#igs-overlay');
    for (let i = 0; i < 200 && (requests.length < 3 || api.getState().igsUi.activeReader?.snapshot?.messageId !== 3); i++) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(requests.length, 3);
    assert.equal(turns.length, 3);
    assert.equal(api.getState().igsUi.activeReader.snapshot.messageId, 3);
    assert.ok(reader().classList.contains('igs-awaiting-reply'));
    assert.equal(reader().querySelector('[data-choice-type]'), null);
    assert.equal(reader().querySelector('[data-sh-action="conclude-event"]'), null);
    const assertSilent = () => {
        assert.doesNotMatch(reader().textContent, hidden);
        assert.doesNotMatch(reader().querySelector('#igs-input')?.value || '', hidden);
    };
    assertSilent();
    const op = parseTurnBlock(requests.at(-1).input).ops.find(o => o.eventCheck);
    assert.deepEqual((await api.replayCampWithDrafts()).preview.eventChecks[op.chronicleId], op.eventCheck);
    assert.ok(requests.at(-1).opts.turnPrompts.some(p => p.content.includes('【事件检定·程序裁定】')));
    assert.doesNotMatch(projectSurvivalPromptInput(requests.at(-1).input), hidden);
    outcome.resolve({ ok: true, ...scope, body: '探子缓缓收回刀。[surv:event-resolve|gate|探子退开]' });
    const result = await flight;
    assert.ok(result.ok, result.reason);
    assert.equal(turns.length, 4);
    assert.equal(api.getState().igsUi.activeReader.snapshot.messageId, 4);
    assertSilent();
    const last = turns.at(-1);
    assert.equal(parseTurnBlock(last.input).brief, '');
    assert.deepEqual(parseTurnBlock(last.input).ops.filter(o => o.eventCheck), [op]);
    assert.doesNotMatch(toLogicalMessageView(last).input, hidden);
    assert.doesNotMatch(toLogicalChatList({ ok: true, turns }).chat.at(-2).mes, hidden);
    assert.doesNotMatch(api.segmentRunner.getState('gate').segments.at(-1).input, hidden);
    const after = await api.replayCampWithDrafts({ force: true });
    assert.deepEqual(after.authoritative.eventChecks[op.chronicleId], op.eventCheck);
    assert.equal(after.pendingOps.filter(o => o.eventCheck).length, 0);
});
