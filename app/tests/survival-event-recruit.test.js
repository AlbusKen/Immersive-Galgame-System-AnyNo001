import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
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
