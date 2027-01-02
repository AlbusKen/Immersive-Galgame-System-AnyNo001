import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { applyBodyCompanionTags } from '../src/survival/survivor-engine.js';
import { survivalGenderLabel } from '../src/host/stats-sheet-context.js';
import { buildDirectorPromptMessages, createCampEventDirector, expeditionMemory } from '../src/survival/camp-event-director.js';
import { buildChatterPromptMessages } from '../src/survival/camp-chatter-director.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { formatExpeditionScopedBrief } from '../src/survival/expedition-planner.js';
import { buildMajorEventOpening, buildImmersiveEventOpeningPrompt, buildImmersiveEventSegmentPrompt } from '../src/survival/camp-event-runner.js';
import { buildSurvivalZeroLayerContextSegment } from '../src/core/bootstrap-survival.js';
import { requestSquadEvent } from '../src/survival/radio-director.js';
import { directorReply, emptyDirectorContext } from './survival-director-fixture.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'npc' };
const preview = () => replayWithPendingDrafts([], [start], config, { sessionId: 'npc' }).preview;
function check(value) {
    const text = JSON.stringify(value);
    assert.equal(text.split('老陶（男）').length, 2, text.slice(0, 150));
    assert.doesNotMatch(text, /老陶（女）/);
}

test('文本标签第四栏锁定立绘与性别，已有角色不受后文冲突影响，未知不随机', () => {
    const state = preview();
    for (const gender of ['男', 'masc', 'male', 'm', '男性']) assert.equal(survivalGenderLabel({ gender }), '男');
    assert.equal(survivalGenderLabel({ recipe: { gender: 'female' } }), '女');
    assert.match(buildSurvivalZeroLayerContextSegment(state, config).content, /companion\|姓名\|职业身份\|外貌简述\|性别/);
    applyBodyCompanionTags(state, config, ['[surv:meet|吴江|护士|长发|男]', '[surv:meet|吴江|护士|长发|女]', '[surv:meet|辛羊|向导|灰衣]']);
    const people = Object.values(state.survivors.byId);
    const npc = people.find(s => s.name === '吴江');
    assert.equal(npc.gender, 'masc');
    assert.equal(npc.recipe.gender, npc.gender);
    assert.equal(survivalGenderLabel(people.find(s => s.name === '辛羊')), '');
});

test('在营名单、访客、导演、普通与重要段落、推进、闲聊和私聊均使用同一份存档性别', async () => {
    const state = preview();
    const event = { ...directorReply(), id: 'gate', npcName: '老陶', npcId: 'm1' };
    check(state.brief);
    assert.match(state.brief, /苏禾（女）/);
    check(buildDirectorPromptMessages({ state, config }));
    check(buildMajorEventOpening({ state, event }));
    check(buildImmersiveEventOpeningPrompt({ state, linkedEvent: event }));
    check(buildImmersiveEventSegmentPrompt({ state, event, linkedEvent: event }));
    check(buildChatterPromptMessages({ state, config }));
    let sent;
    const chat = createCampNpcInteraction({ secondaryLlm: { request(req) { sent = req; return '没事。'; } } });
    await chat.send({ state, config, survivorId: 'm1', playerText: '好吗？' });
    check(sent.messages);
    assert.deepEqual(sent.recall.participants, ['老陶']);
});

test('尖塔、亲征、小队来电只标当前队友，召回姓名不带注解', async () => {
    const state = preview();
    const exp = { leader: 'm1', squad: ['m1'], destId: config.destinations[0].id, destName: '码头', spire: true };
    let sent;
    const secondaryLlm = { request(req) { sent = req; return JSON.stringify(directorReply({ message: '请指示。' })); } };
    const director = createCampEventDirector({ secondaryLlm, ...emptyDirectorContext });
    await director.requestEvent({ state, config, exp, channel: 'room', node: { floor: 2, title: '桥' } });
    check(sent.messages);
    assert.doesNotMatch(JSON.stringify(sent.messages), /苏禾/);
    check(formatExpeditionScopedBrief(state, { ...exp, squad: ['lead', 'm1'] }, config));
    sent = null;
    await requestSquadEvent(secondaryLlm, { state, exp, recall: { ...expeditionMemory(state, exp.squad), query: '码头' }, shouldStart: () => true, ...emptyDirectorContext });
    check(sent.messages);
    assert.ok(sent.recall.participants.includes('老陶'));
});
