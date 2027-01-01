import test from 'node:test';
import assert from 'node:assert/strict';
import { SURVIVAL_FAVOR_LEVELS } from '../src/survival/format-input-prompt.js';
import { parseFavorDelta } from '../src/survival/survivor-engine.js';
import { buildDeepInteractionPrompt } from '../src/survival/camp-interaction.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { buildImmersiveEventOpeningPrompt, buildImmersiveEventSegmentPrompt } from '../src/survival/camp-event-runner.js';
import { buildLedExpeditionDepartPrompt, buildLedExpeditionCommandPrompt } from '../src/survival/expedition-planner.js';

const target = { id: 'a', name: '林原', status: 'member' };
const nearby = { id: 'b', name: '卓飞', status: 'member' };
const event = { id: 'gate', title: '闸门异响' };
const trip = {
    expedition: { expId: 'exp_1', destName: '旧诊所', squad: ['lead', 'a'] },
    squadMembers: [{ id: 'lead', name: '白舟' }, target], camp: { name: '西院' },
};

function assertFavor(prompt) {
    const levels = [...prompt.matchAll(/\[surv:favor\|[^|]+\|([^|]+)\|原因\]/g)].map(m => m[1]);
    assert.deepEqual(levels, [SURVIVAL_FAVOR_LEVELS]);
}

test('M4a：五个入口共用六档好感，独立私聊保留自己的输出约束', async () => {
    assert.equal(SURVIVAL_FAVOR_LEVELS, '微涨/上升/明显上升/微降/下降/明显下降');
    assert.equal(parseFavorDelta('大涨'), 8);
    assert.equal(parseFavorDelta('大降'), -8);
    assert.equal(parseFavorDelta('明显上升'), 5);
    assert.equal(parseFavorDelta('明显下降'), -8);
    assertFavor(buildDeepInteractionPrompt({ target, nearby: [nearby] }));
    const linked = buildImmersiveEventSegmentPrompt({ event, linkedEvent: event, action: { kind: 'conclude' } });
    assertFavor(linked);
    assert.match(linked, /surv:res.*surv:favor.*surv:morale.*surv:chronicle.*surv:event-resolve\|gate\|/);
    assertFavor(buildImmersiveEventSegmentPrompt({ event, action: { kind: 'conclude' } }));
    assertFavor(buildLedExpeditionCommandPrompt(trip).turnPrompts.find(p => p.position === 'system').content);
    let system;
    const chat = createCampNpcInteraction({ secondaryLlm: { request({ messages }) {
        system = messages[0].content;
        return '我去看看。';
    } } });
    const sent = await chat.send({ survivorId: target.id, survivorProfile: target, playerText: '门外怎么了？' });
    assert.ok(sent.ok, sent.message);
    assertFavor(system);
    assert.match(system, /只写自己的话与动作，约60–180字.*不输出 XML/);
    assert.match(system, /\[surv:trust\|姓名\|微涨\/上升\/大涨\/微降\/下降\/骤降\|原因\]/);
});

test('M4a：营地深入互动、事件三阶段、亲征出发及指挥只写现场事实，不再示范舞台标签', () => {
    const talk = buildDeepInteractionPrompt({ target, nearby: [nearby] });
    assert.match(talk, /卓飞[\s\S]*一起加入对话/);
    const depart = buildLedExpeditionDepartPrompt(trip);
    assert.match(depart, /前往「旧诊所」/);
    for (const text of [talk, depart, buildImmersiveEventOpeningPrompt({ linkedEvent: event }),
        buildImmersiveEventSegmentPrompt({ event }), buildImmersiveEventSegmentPrompt({ event, action: { kind: 'conclude' } }),
        ...buildLedExpeditionCommandPrompt(trip).turnPrompts.map(p => p.content)]) {
        assert.doesNotMatch(text, /\[igs-(?:scene|char|thought):/);
    }
});
