import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { runEventCheck } from '../src/survival/camp-skill-check.js';
import { eventCheckId, validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { createImmersiveSegmentRunner } from '../src/survival/immersive-segment-runner.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { composeTurnInput, projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { prepareGeneratedCompanions, replayJournal, replayWithPendingDrafts, takeEventRecruits } from '../src/survival/turn-journal/replay.js';
import { recruitCampGate, visitorRecruitOp, applySurvivorRecruit } from '../src/survival/survivor-engine.js';
import { renderEventStageDockHtml } from '../src/visual/survival/survival-igs-hud.js';
import { projectLogicalInput } from '../src/survival/logical-message-view.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'gate', protagonist: { name: '林野', occupation: '退役工兵' } };
const turn = (ops, body = '', ordinal = 1) => ({ turnId: `t${ordinal}`, ordinal, input: composeTurnInput({ playerText: '去门口。', ops }).input, body });
const proposal = '[surv:event-recruit|阿星|女|红围巾][surv:event-recruit|余河|male|背着旧枪]';
const trigger = '我试图说服他们。[surv:event-check|cha|困难|说服两名探子|二人动摇倒戈|恼羞成怒拔刀]';
const hidden = /检定|判定|骰值|\bDC\b|eventCheck|surv-turn|surv:event-recruit|isMole/i;

for (const kind of ['recruit', 'companion']) {
    test(`${kind} 旧楼层即使床满仍保留已入营者，新正文改为在野，序章不变`, () => {
        const body = `[surv:${kind}|雨声|车夫|旧衣|男]`;
        const old = replayJournal([turn([start], body)], config);
        const person = old.survivors.byId.comp_1ju5qg2;
        assert.equal(person.status, 'member');
        assert.equal(person.lastPersuasionCheck.roll, 12);
        assert.equal(person.hostileSource, undefined);
        assert.equal(person.isMole, undefined);
        const state = replayJournal([turn([start])], config);
        const fresh = prepareGeneratedCompanions(body, state, config);
        assert.equal(replayJournal([turn([start], fresh)], config).survivors.byId[person.id].status, 'wild');
        state.camp.beds = 10;
        state.camp.morale = 0;
        assert.match(prepareGeneratedCompanions(body, state, config), /surv:meet/);
        state.camp.established = false;
        const first = replayJournal([turn([{ ...start, prologue: true }], prepareGeneratedCompanions(body, state, config))], config);
        assert.equal(first.survivors.byId[person.id].status, 'member');
    });
}

test('拒绝非法字段、额外来源、越权、重复与第三位访客', () => {
    const op = { chronicleId: 'check_1_gate', eventCheck: { passed: true, eventId: 'gate' } };
    for (const bad of ['甲|未知|灰衣', '甲|男|', '甲|女|<红衣>', '甲|男|红\n衣', '甲|男|红衣|随便', '乙|男|灰衣|red_shield|伪造', `${'长'.repeat(33)}|男|旧衣`, `李|男|${'长'.repeat(161)}`]) {
        assert.deepEqual(takeEventRecruits(`[surv:event-recruit|${bad}]`, op), { body: '', meets: [] });
    }
    assert.deepEqual(takeEventRecruits(proposal), { body: '', meets: [] });
    const res = takeEventRecruits(`${proposal}[surv:event-recruit|何三|男|蓝衣]`, op);
    assert.deepEqual(res.meets.map(x => x.gender), ['fem', 'masc']);
    assert.equal(res.body, '');
});

for (const id of ['gate_win', 'gate_fail']) {
    test(`${id} 结果选项、草稿中断与重试、重放和入营`, async () => {
        const ops = [], data = new Map();
        const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
        const cfg = structuredClone(config);
        cfg.buildings[0].levels[0].effects.capacity.beds = 5;
        const history = [turn([start])];
        let interrupt = true;
        const view = () => {
            const { preview } = replayWithPendingDrafts(history, ops, cfg);
            preview.events.byId[id] = { code: 'raider_scout_extort' };
            return { preview, config: cfg, getAbilityScore: () => 10 };
        };
        const create = () => createImmersiveSegmentRunner({ storage, getEventCheckContext: view,
            saveEventCheck: (_, op) => {
                if (op.op === 'survivor-meet' && ops.length === 2 && interrupt) return { ok: false };
                ops.push(op);
                return { ok: true };
            },
            submitSegment: req => ({ ok: true, body: req.segmentIndex === 1 ? trigger : `他们沉默了。${proposal}[surv:event-choices|门口|试探|settle::离开::返回]` }),
            commitSegment: req => ({ ok: true, ordinal: req.segmentIndex + 1, turnId: `t${req.segmentIndex + 1}` }),
        });
        let runner = create();
        await runner.start('camp-event', id);
        const ready = await (await runner.openSegment(id)).outcomeFlight;
        assert.doesNotMatch(ready.segment.body, hidden);
        const choices = ready.choices.filter(c => c.type === 'recruit');
        assert.equal(choices.length, id === 'gate_win' ? 2 : 0);
        if (!choices.length) return;
        assert.equal((await runner.openSegment(id)).ok, false);
        assert.equal(ops.length, 2);
        interrupt = false;
        runner = create();
        assert.equal((await runner.openSegment(id)).ok, true);
        await runner.openSegment(id);
        assert.equal(ops.length, 3);
        const sid = choices[0].survivorId;
        const visitor = view().preview.survivors.byId[sid];
        assert.equal(visitor.status, 'wild');
        assert.equal(visitor.dims.好感, 20);
        assert.equal(visitor.hostileSource, 'raider_scout_extort');
        const result = await runner.chooseOption(id, choices[0].id);
        assert.equal(result.ok, true, result.reason);
        assert.equal(ops.at(-1).isMole, visitorRecruitOp(visitor, true).isMole);
        assert.equal(typeof ops.at(-1).isMole, 'boolean');
        const saved = turn([...ops, ops[1]], '', 2);
        for (const text of [projectLogicalInput(saved.input), projectSurvivalPromptInput(saved.input)]) assert.doesNotMatch(text, hidden);
        const replay = replayJournal([...history, saved], cfg);
        const member = replay.survivors.byId[sid];
        assert.equal(member.status, 'member');
        assert.equal(member.lastPersuasionCheck, undefined);
        assert.equal(member.isMole, ops.at(-1).isMole);
        assert.equal(member.campAdmission, 1);
        assert.equal(replay.camp.intrigue.hiddenRoles[sid] === 'spy', member.isMole);
        assert.equal(replay.survivors.ops.filter(op => op.op === 'survivor-meet').length, 2);
        const other = replay.survivors.byId[choices[1].id];
        for (const [beds, morale, reason] of [[2, 60, '床位已满'], [8, 20, '士气不足']]) {
            Object.assign(replay.camp, { beds, morale });
            const gate = recruitCampGate(replay.camp, cfg);
            assert.equal(gate.short, reason);
            const dom = new JSDOM(renderEventStageDockHtml({ mode: 'segment', choices: [{ ...choices[1], disabledReason: gate.short }] }));
            const btn = dom.window.document.querySelector('button');
            assert.ok(btn.disabled && btn.textContent.includes(reason));
            assert.doesNotMatch(btn.textContent, hidden);
            dom.window.close();
            assert.equal(applySurvivorRecruit(replay, cfg, visitorRecruitOp(other, true)).ok, false);
        }
        replay.camp.morale = 60;
        assert.equal(applySurvivorRecruit(replay, cfg, { ...visitorRecruitOp(other), rollOverride: 20 }).ok, true);
        assert.equal(other.recruitAttempts, 1);
    });
}

const buildBeds = [{ v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' }, { v: 1, op: 'clock', advance: 4 }];

test('带物资筹码的旧常规招募草稿不套用事件字段白名单，物资与魅力照常结算', () => {
    const op = { v: 1, op: 'recruit', survivorId: 'npc_1', name: '老赵', favor: 30, extraOffer: { food: 1 }, rollOverride: 20 };
    const history = [turn([start])];
    const before = replayWithPendingDrafts(history, buildBeds, config).preview;
    const { preview, pendingRejected, pendingAccepted } = replayWithPendingDrafts(history, [...buildBeds, op], config);
    assert.deepEqual(pendingRejected, []);
    assert.deepEqual(pendingAccepted.at(-1).op, op);
    assert.equal(preview.survivors.byId.npc_1.status, 'member');
    assert.equal(preview.survivors.byId.npc_1.lastPersuasionCheck.offerBonus, 2);
    assert.equal(preview.camp.resources.food, before.camp.resources.food - 1);
});

function visit(eventId) {
    const eventCheck = runEventCheck({ eventId, segmentIndex: 1, check: { stat: 'cha', dc: 10 } });
    const op = { v: 1, op: 'chronicle-add', kind: 'event', title: '来客', summary: '来客',
        chronicleId: eventCheckId(eventId, 1), eventCheck };
    const state = { events: { byId: { [eventId]: { code: 'raider_scout_extort' } } } };
    const { meets } = takeEventRecruits(`[surv:event-recruit|访客${eventId}|女|旧衣]`, op, state);
    return [op, meets[0]];
}

// 第三位入营者：这两组种子的普通间谍分配恰好与事件结果相反。
for (const [id, spy] of [['gate19', true], ['gate24', false]]) {
    test(`${id} 保留入营序号，隐藏身份只取入营指令并在重放时保持不变`, () => {
        const cfg = structuredClone(config);
        cfg.buildings[0].levels[0].effects.capacity.beds = 6;
        const history = [turn([start])];
        for (const event of ['gate32', 'gate41', id]) {
            const ops = visit(event);
            const { preview } = replayWithPendingDrafts(history, ops, cfg);
            const visitor = preview.survivors.byId[ops[1].survivorId];
            const recruit = visitorRecruitOp(visitor, true);
            assert.equal(recruit.isMole, event === id && spy);
            assert.equal(validateOp({ ...recruit, eventInvite: false, extraOffer: { food: 1 }, offerBonus: 2 }).ok, true);
            assert.equal(validateOp({ ...recruit, bypassPersuasion: true }).ok, false);
            history.push(turn([...ops, recruit], '', history.length + 1));
            const state = replayJournal(history, cfg);
            assert.equal(state.survivors.byId[visitor.id].campAdmission, history.length - 1);
            assert.equal(state.camp.intrigue.hiddenRoles[visitor.id], recruit.isMole ? 'spy' : undefined);
        }
        const first = replayJournal(history, cfg);
        const second = replayJournal(history, cfg);
        assert.deepEqual(first.camp, second.camp);
        assert.deepEqual(first.survivors, second.survivors);
    });
}

test('历史楼层与 3feb6e0a 的幸存者和营地完整状态一致', () => {
    // 对照旧分支同一开局无标签的结果：仅新增雨声档案，营地仅 memberCount 从 2 变为 3。
    const expected = replayJournal([turn([start])], config);
    expected.camp.memberCount = 3;
    const sprite = '青年，胡茬橄榄绿眸，身高中等，体型匀称，铜褐冷峻三七偏分短发，身穿做旧机修工装皮夹克';
    expected.survivors.byId.comp_1ju5qg2 = {
        id: 'comp_1ju5qg2', name: '雨声', status: 'member', gender: 'masc',
        recipe: { kitId: 'wasteland-v3', kitVersion: '3.0.0', seed: 'gate|comp_1ju5qg2|雨声|车夫', gender: 'masc',
            picks: { base: 'masc_rugged_scout', outfit: 'engineer', hair: 'masc_side_part' },
            body: { height: 'average', build: 'average' }, palette: { hair: '#a85a38' } },
        abilities: { str: 8, dex: 14, con: 11, int: 14, wis: 10, cha: 13 }, dims: { 好感: 20, 信任: 15, 愧疚: 0 },
        daily: { day: 1, gained: {}, dropped: 0 }, wounds: [], injury: 0, stamina: 100, energy: 100,
        exhaustionDays: 0, grudge: false, grudgeReason: '', metTurnId: 't1', recruitedDay: 1, expelledCount: 0,
        roleTitle: '车夫', narrativeAppearance: '旧衣', rawAppearance: '旧衣', appearance: '旧衣',
        spriteAppearance: sprite, spriteDesc: sprite, recruitAttempts: 1, campAdmission: 1,
        lastPersuasionCheck: { ok: true, roll: 12, chaScore: 10, chaMod: 0, speechBonus: 0, affinityBonus: 0,
            offerBonus: 0, moraleBonus: 0, total: 12, dc: 11, margin: 1, affinity: 10, morale: 62,
            critSuccess: false, critFail: false, seed: 'gate|recruit-persuasion|d1|comp_1ju5qg2|att0',
            breakdown: '1d20(12) + 魅力(+0) = 12 vs DC 11', failAdvice: '' },
        personalQuest: { id: 'pq_comp_1ju5qg2_build_facility', kind: 'build_facility', title: '安身立命',
            desc: '营地建成工坊、诊所或围墙中的任意一座', rewardAbility: 'wis', completed: false, completedDay: null },
    };
    const actual = replayJournal([turn([start], '[surv:companion|雨声|车夫|旧衣|男]')], config);
    assert.deepEqual(actual.survivors, expected.survivors);
    assert.deepEqual(actual.camp, expected.camp);
});

async function runtime(t, bodies, initial = [start]) {
    const { window: win } = new JSDOM('<!doctype html><div id="chat"></div>', { url: 'http://localhost/' });
    const scope = { sessionId: 'gate', branchId: 'main' };
    win.SillyTavern = { getContext: () => ({ chatId: 'gate', name1: '林野', chat: [] }) };
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    const create = win.document.createElement.bind(win.document);
    win.document.createElement = (name, ...args) => {
        const el = create(name, ...args);
        if (name === 'style') el.type = 'text/plain';
        return el;
    };
    win.scrollTo = () => {};
    const turns = [{ ...turn(initial, '刚刚踏入废土。'), parentTurnId: null }];
    const requests = [];
    const submit = async (input, opts) => {
        requests.push({ input, opts });
        return { ok: true, ...scope, body: bodies.shift() };
    };
    win.AutoCardUpdaterAPI = {
        submitZeroLayerConcurrent: submit, submitZeroLayerInput: submit,
        async commitZeroLayerPreparedTurn({ input, body }) {
            const ordinal = turns.length + 1, turnId = `t${ordinal}`;
            turns.push({ turnId, ordinal, body, input, parentTurnId: turns.at(-1).turnId });
            return { ok: true, turnId, ordinal };
        },
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: { protocolVersion: 1, ...scope,
                carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: turns.length,
                headTurnId: turns.at(-1).turnId, currentBody: turns.at(-1).body, status: 'published', snapshotToken: `s${turns.length}` } }; },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: win, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoEnterSurvivalUi: false, autoAttachExplorationPill: false });
    t.after(async () => { await api.shutdown(); win.close(); });
    await api.replayCampWithDrafts();
    return { api, requests, turns, reader: () => win.document.querySelector('#igs-overlay') };
}

async function until(predicate) {
    for (let i = 0; i < 300; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(`未等到 ${predicate}`);
}

for (const [id, passed] of [['gate19', true], ['gate_fail', false]]) {
    test(`真实阅读器 ${id}：成功才可邀请，床满置灰，搭帐篷后同一段招募`, async t => {
        const choices = '[surv:event-choices|闸口|来客|settle::告辞::关门::众人离开]';
        const { api, reader, requests, turns } = await runtime(t, [trigger, `他们低下了头。${proposal}${choices}`]);
        const button = () => reader()?.querySelector('[data-choice-type="recruit"]');
        await api.segmentRunner.start('camp-event', id, { title: '来客', playerText: '去闸口。' });
        const opened = await api.openImmersiveCampEvent('opening', id);
        assert.ok(opened.ok, opened.reason);
        await until(() => reader()?.querySelector('[data-choice-type="settle"]'));
        assert.equal(requests.length, 2);
        assert.equal(turns.length, 3);
        assert.equal(requests[1].opts.turnPrompts.some(p => p.content.includes('surv:event-recruit')), passed);
        assert.doesNotMatch(reader().textContent, hidden);
        assert.doesNotMatch(reader().querySelector('#igs-input')?.value || '', hidden);
        assert.doesNotMatch(projectLogicalInput(turns.at(-1).input), hidden);
        assert.doesNotMatch(turns.at(-1).body, hidden);
        const view = await api.replayCampWithDrafts({ force: true });
        const visitors = Object.values(view.authoritative.survivors.byId).filter(s => s.eventCheck);
        assert.equal(visitors.length, passed ? 2 : 0);
        if (!passed) return assert.equal(button(), null);
        assert.match(button().textContent, /招募 阿星.*床位已满/s);
        assert.equal(button().disabled, true);
        assert.equal(visitors[0].status, 'wild');
        for (const op of buildBeds) assert.ok((await api.draftsStore.enqueueOp(view.scope, op)).ok);
        assert.equal((await api.replayCampWithDrafts()).preview.camp.beds, 4);
        assert.ok((await api.openImmersiveCampEvent('continue', id)).ok);
        await until(() => button()?.disabled === false);
        button().click();
        await until(() => button()?.textContent.includes('已入营'));
        const after = await api.replayCampWithDrafts();
        const member = after.preview.survivors.byId[visitors[0].id];
        assert.equal(member.status, 'member');
        assert.equal(member.lastPersuasionCheck, undefined);
        assert.equal(member.campAdmission, 1);
        assert.equal(after.preview.survivors.byId[visitors[1].id].status, 'wild');
        assert.equal(after.pendingOps.filter(op => op.op === 'recruit').length, 1);
        assert.equal(requests.length, 2);
        assert.doesNotMatch(reader().textContent, hidden);
    });
}

test('段落接入时读取最新营地，床满的旧指令原字段转为 meet；普通串行和并发同样生效', async t => {
    const oldTag = '[surv:companion|雨声|车夫|旧衣|男|车队领路人]';
    const body = `雨声出现了。${oldTag}${proposal}`;
    const { api, requests, turns } = await runtime(t, [body, body, body]);
    const check = () => assert.equal(turns.at(-1).body, `雨声出现了。${oldTag.replace('companion', 'meet')}`);
    for (const concurrent of [true, false]) {
        const res = await api.turnComposer.submitTurn({ concurrent, playerText: '看看门口。' });
        assert.ok(res.ok, res.reason);
        check();
    }
    await api.segmentRunner.start('camp-event', 'arrival', { title: '新面孔', playerText: '我去接人。' });
    assert.equal((await api.segmentRunner.openSegment('arrival')).ok, true);
    check();
    assert.equal(requests.length, 3);
    assert.ok(requests.every(req => req.opts.previewOnly));
    const visitor = (await api.replayCampWithDrafts({ force: true })).authoritative.survivors.byId.comp_1ju5qg2;
    assert.equal(visitor.status, 'wild');
    assert.equal(visitor.gender, 'masc');
    assert.equal(visitor.roleTitle, '车夫');
    assert.equal(visitor.bio, '车队领路人');
});

test('序章首位同伴经串行预提交保留直接入队例外', async t => {
    const body = '雨声出现了。[surv:recruit|雨声|车夫|旧衣|男]';
    const { api, turns } = await runtime(t, [body], [{ ...start, prologue: true }]);
    assert.ok((await api.turnComposer.submitTurn({ playerText: '我去接人。' })).ok);
    assert.equal(turns.at(-1).body, body);
    const visitor = (await api.replayCampWithDrafts({ force: true })).authoritative.survivors.byId.comp_1ju5qg2;
    assert.equal(visitor.status, 'member');
    assert.equal(visitor.lastPersuasionCheck, undefined);
});

test('段落预取后才有空床：按接入时的预览招募；读取失败不发布、未消耗旧指令', async () => {
    const oldTag = '雨声出现了。[surv:recruit|雨声|车夫|旧衣|男]';
    const history = [turn([start])];
    let view = { ok: true, ...replayWithPendingDrafts(history, [], config), config };
    const committed = [];
    const data = new Map();
    const runner = createImmersiveSegmentRunner({
        storage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
        getEventCheckContext: () => view,
        submitSegment: () => ({ ok: true, body: oldTag }),
        commitSegment: req => { committed.push(req.body); return { ok: true, turnId: 't2', ordinal: 2 }; },
    });
    assert.equal(view.preview.camp.beds, view.preview.camp.memberCount);
    await runner.start('expedition', 'exp');
    view.pendingReadError = { reason: 'draft-read-failed' };
    assert.equal((await runner.openSegment('exp')).ok, false);
    assert.deepEqual(committed, []);
    view = { ok: true, ...replayWithPendingDrafts(history, buildBeds, config), config };
    assert.ok((await runner.openSegment('exp')).ok);
    assert.deepEqual(committed, [oldTag]);
});
