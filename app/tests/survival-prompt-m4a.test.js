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
    const action = { kind: 'custom', text: '谈妥后放行' };
    const linked = buildImmersiveEventSegmentPrompt({ event, linkedEvent: event, action });
    assertFavor(linked);
    assert.match(linked, /surv:res.*surv:favor.*surv:morale.*surv:chronicle.*surv:event-resolve\|gate\|/);
    assertFavor(buildImmersiveEventSegmentPrompt({ event, action }));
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

test('M4a：营地深入互动、事件开篇与推进、亲征出发及指挥只写现场事实，不再示范舞台标签', () => {
    const talk = buildDeepInteractionPrompt({ target, nearby: [nearby] });
    assert.match(talk, /卓飞[\s\S]*一起加入对话/);
    const depart = buildLedExpeditionDepartPrompt(trip);
    assert.match(depart, /前往「旧诊所」/);
    for (const text of [talk, depart, buildImmersiveEventOpeningPrompt({ linkedEvent: event }),
        buildImmersiveEventSegmentPrompt({ event }), buildImmersiveEventSegmentPrompt({ event, action: { kind: 'custom', text: '谈妥后放行' } }),
        ...buildLedExpeditionCommandPrompt(trip).turnPrompts.map(p => p.content)]) {
        assert.doesNotMatch(text, /\[igs-(?:scene|char|thought):/);
    }
});

test('营地开篇至超期：节奏只进系统引导，战报和检定续写除外', async () => {
    const { buildImmersiveEventOpeningTurnPayload, buildImmersiveEventSegmentTurnPayload } = await import('../src/core/bootstrap-survival.js');
    const { segmentPacingGuide } = await import('../src/survival/camp-event-runner.js');
    const fixed = buildImmersiveEventOpeningPrompt().match(/预设选项全部为当场结案.*\n只有自定义输入.*开篇段禁止输出结案标签.*本段写完结局并输出当前目标的结案标签.*$/m)[0];
    for (let k = 1; k <= 8; k++) {
        const turn = k === 1 ? buildImmersiveEventOpeningTurnPayload({ linkedEvent: event })
            : buildImmersiveEventSegmentTurnPayload({ event, action: { kind: 'custom', text: '再追问' }, segmentIndex: k });
        const guide = turn.turnPrompts.find(p => p.position === 'system').content;
        assert.ok(guide.includes(k < 4 ? `本事件预计约 6 段内收束（当前第 ${k} 段）。本段就把矛盾推到需要营长表态的节点，不要只写铺垫` : k < 6 ? '已接近预期篇幅' : '已超出预期篇幅'));
        assert.ok(guide.includes(fixed));
        assert.doesNotMatch(guide, /advance::/);
        assert.match(guide, /固定给出 3 个 settle::.*预写结果不超过 100 字.*其中一项可替换为 combat::/);
        const example = guide.match(/\[surv:event-choices\|[^\]]+\]/)[0];
        assert.equal(example.match(/\|settle::/g).length, 3);
        assert.doesNotMatch(guide, /50~100/);
        if (k > 1) assert.match(guide, /正文照常写出完整结局.*供结局弹窗使用的 60–120 字结局叙述/);
        if (k === 1) assert.doesNotMatch(guide, /\[surv:(event-resolve|exp-return)\|/);
        assert.doesNotMatch(turn.playerText, /本事件预计|预期篇幅|推荐|建议|最佳/);
        assert.doesNotMatch(guide.split('\n').filter(line => line.startsWith('[surv:event-choices')).join(''), /本事件预计|预期篇幅|推荐|建议|最佳/);
    }
    for (const action of [{ checkId: 'check' }, { reportId: 'report' }]) {
        assert.doesNotMatch(buildImmersiveEventSegmentPrompt({ event, action }), /本事件预计|预期篇幅|推荐|建议|最佳/);
        assert.equal(segmentPacingGuide('spire', 4, action), '');
    }
});
