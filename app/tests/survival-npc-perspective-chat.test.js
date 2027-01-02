import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildNpcPerspectivePacket, buildSceneParticipantsPerspective, synthesizeNpcMoodAndStance } from '../src/survival/npc-perspective.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { buildDeepInteractionPrompt, buildQuickGreeting, buildAmbientChatter } from '../src/survival/camp-interaction.js';
import { buildChatterPromptMessages, buildContextualFallbackChatterPool, createCampChatterDirector, pickNextGreeting } from '../src/survival/camp-chatter-director.js';
import { pickDynamicPairLines } from '../src/visual/survival/camp-roaming.js';
import { createCampIntrigue, applyCampIntrigueActionOp, seedCampCaseChain, applyCaseDiscoverOp,
    resolveDialogueSkillCheck, tryProximityCaseDiscovery } from '../src/survival/camp-intrigue-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { SUPPORTED_OPS, validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { parseBodySurvivalTags, replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';

const privateWords = /间谍|内鬼|暗线|潜伏者|叛变|叛徒|hiddenRoles|wavering|suspectIds|turncoat|spy/i;
const excluded = /旧营密语|密室谈话|无主记录|山洞口令|前路细节|未定日|未来消息|数据库私话|秘密审讯|旁人作案|张嫌疑|全局剧透/;
function captureChat(calls) {
    return createShujukuSecondaryLlm({ AutoCardUpdaterAPI: {
        zeroLayer: { getSnapshot: () => ({ ok: true, value: { status: 'published' } }) },
        recallZeroLayerChronicles: () => ({ ok: true, value: { text: '', rows: [] } }),
        callAI(messages) { calls.push(messages); return '我们坐下说。'; },
    } });
}

function fixture() {
    const byId = {};
    for (const [id, name] of Object.entries({ a: '林原', b: '卓飞', c: '魏克', d: '胡宁', e: '姚临' })) {
        byId[id] = { id, name, status: 'member', recruitedDay: 4, dims: { 好感: 21, 信任: 18 } };
    }
    byId.b.intrigueClueIds = ['b1'];
    byId.c.intrigueClueIds = ['c1'];
    return {
        clock: { day: 6, slotIndex: 2 }, survivors: { byId },
        camp: { name: '西院', assignments: { a: 'gate' }, lots: { gate: { building: { name: '风车房' } } },
            order: 32, morale: 40, resources: { food: 1, water: 2 }, activeEdict: 'overtime',
            intrigue: { ...createCampIntrigue(), deputyId: 'a', hiddenRoles: { b: 'spy', c: 'turncoat' }, wavering: { a: 33 },
                clues: [
                    { id: 'b1', day: 5, kind: 'sabotage', severity: 'hint', publicSummary: '闸门损坏。', summary: '张嫌疑：秘密审讯', suspectIds: ['a', 'b', 'c'] },
                    { id: 'c1', day: 6, kind: 'sabotage', severity: 'strong', summary: '旁人作案', suspectIds: ['c', 'b'] },
                ], recentDisobey: [{ day: 5, reason: '有人拒绝加班。' }] } },
        strategic: { outpostsById: { m: { name: '旧车站' } } },
        expeditions: { byId: { x: { status: 'active', squad: ['e'] } } },
        chronicles: [
            { day: 3, kind: 'interaction', participants: ['林原'], details: '旧营密语' },
            { day: 4, kind: 'interaction', participants: ['林原'], details: '本人私聊' },
            { day: 4, kind: 'interaction', participants: ['b'], details: '关于林原的密室谈话' },
            { day: 5, kind: 'interaction', details: '林原无主记录' },
            { day: 5, kind: 'expedition', participants: ['b'], location: '北坡', title: '山洞口令', details: '前路细节' },
            { day: 6, kind: 'expedition', participants: ['a'], location: '林区', overview: '林区归来', details: '亲见路障' },
            { kind: 'event', participants: ['a'], details: '未定日' },
            { day: 7, kind: 'event', participants: ['a'], details: '未来消息' },
        ],
    };
}

test('硬过滤先于召回；时间、显式参与、异地传闻、现状和代理观察独立，不改变输入', () => {
    const s = fixture();
    const before = structuredClone(s);
    const packet = buildNpcPerspectivePacket(s, 'a', { queryText: '山洞口令', locationLabel: '侧门',
        acuTableData: { sheet_1: { name: '纪要', content: [['id','概要'], [1,'第6天林原数据库私话']] } } });
    const text = JSON.stringify(packet);
    assert.doesNotMatch(text, excluded);
    assert.doesNotMatch(text, privateWords);
    for (const word of ['侧门', '风车房', '旧车站', '留守代理', '出勤', '闸门损坏', '拒绝加班', '本人私聊', '亲见路障', '随队归来']) assert.ok(text.includes(word), word);
    assert.equal(packet.blindSpots.length, 4);
    assert.match(packet.blindSpots.join(''), /第4天才入营.*北坡.*沿途细节.*私下谈话.*不清楚/);
    assert.equal(buildNpcPerspectivePacket(s, 'none'), null);
    assert.deepEqual(s, before);
});

test('隐情只写本人行为，反向隔离口供、强度、其他当事人与调查进度', () => {
    const s = fixture();
    const b = buildNpcPerspectivePacket(s, 'b');
    assert.match(b.secretSelf, /外部间谍.*亲手.*闸门损坏.*你不知道营长目前到底掌握了哪些线索或证据/);
    assert.doesNotMatch(JSON.stringify(b), /旁人作案|秘密审讯|张嫌疑|内生叛变|本人私聊|strong|suspectIds/);
    const c = buildNpcPerspectivePacket(s, 'c');
    assert.match(c.secretSelf, /内生叛变.*积怨/);
    assert.doesNotMatch(c.secretSelf, /间谍|闸门损坏|秘密审讯/);
    assert.match(c.blindSpots.join(''), /营长手里握有哪些证据/);
    const before = buildNpcPerspectivePacket(s, 'a');
    s.camp.intrigue.hiddenRoles = {};
    s.camp.intrigue.wavering = {};
    assert.deepEqual(buildNpcPerspectivePacket(s, 'a'), before);
});

test('被看管、逐出、流放的亲友和宿敌改变心境；体精、派系和营地同时生效', () => {
    const s = fixture();
    const { a, b } = s.survivors.byId;
    a.stamina = a.energy = 10;
    a.wounds = [{ label: '裂伤' }];
    a.abilities = { int: 18 };
    s.council = { factionSatisfaction: { pragmatic_crafters: 12 } };
    b.relationships = { a: { type: 'friend' } };
    s.camp.intrigue.detainedIds = ['b'];
    const mood = synthesizeNpcMoodAndStance(s, a);
    assert.match(mood, /工匠.*口粮.*净水.*加班.*伤.*两腿.*困.*挚友卓飞被看管.*不信/);
    assert.equal(mood.match(/。/g).length, 3);
    s.camp.intrigue.detainedIds = ['a'];
    s.chronicles.push({ day: 5, kind: 'event', participants: ['b'], title: '逐出营地：卓飞' });
    b.relationships.a.type = 'lover';
    assert.match(synthesizeNpcMoodAndStance(s, a), /恋人卓飞被逐出.*正被看管/);
    b.relationships.a.type = 'rival';
    s.chronicles.at(-1).title = '流放';
    assert.match(synthesizeNpcMoodAndStance(s, a), /宿敌卓飞被流放.*松了口气/);
});

test('四段式写实口语、零萌系泄漏；拒绝外部简报、跨角色上下文，当前发言仅一次', async () => {
    const s = fixture();
    s.protagonist = { gender: '女' };
    const calls = [];
    const chat = createCampNpcInteraction({ getCampSummary: () => '全局剧透', secondaryLlm: captureChat(calls) });
    for (const id of ['b', 'a']) {
        const response = await chat.send({ state: s, survivorId: id, playerText: `问句${id}`, locationLabel: '钟楼',
            recalledChroniclesPrompt: '全局剧透', narrativeFields: { memo: '全局剧透' }, threatCluePrompt: '全局剧透' });
        assert.ok(response.ok, response.message);
    }
    const spy = calls[0].at(-1).content;
    assert.match(spy, /外部间谍.*你不知道营长目前到底掌握了哪些线索或证据/s);
    assert.match(spy, /不演眼神慌乱.*冷静圆谎.*步步紧逼/);
    assert.deepEqual(calls[0][0], calls[1][0]);
    const prompt = calls[1].map(m => m.content).join('\n');
    assert.match(prompt, /营长性别：女/);
    assert.doesNotMatch(prompt, excluded);
    assert.doesNotMatch(prompt, privateWords);
    assert.doesNotMatch(JSON.stringify(calls), /猫神|喵|萌系|Meowssiah|小鱼干|😸/i);
    assert.match(prompt, /【活人感演绎与静默事件协议】.*【你是谁与当下心境】.*【你确实知道的事】.*钟楼.*【你绝不知道的事】/s);
    for (const w of ['直白生活化口语','不讨好玩家','停顿','语速','不抢话','反呛','眼里闪过一丝','语气带着不容置疑','空气仿佛凝固','绝不代写玩家']) assert.ok(prompt.includes(w), w);
    assert.equal(JSON.stringify(calls[1]).match(/问句a/g).length, 1);
    assert.doesNotMatch(JSON.stringify(calls[1]), /问句b/);
});

test('剧情事件衔接私聊，限制每个在场视角，真实身份不进 playerText', () => {
    const s = fixture();
    const { a, c } = s.survivors.byId;
    const views = buildSceneParticipantsPerspective(s, ['a','c'], null);
    assert.match(views, /林原个人视角.*本人私聊.*魏克个人视角/s);
    assert.doesNotMatch(views.split('魏克个人视角')[1], /本人私聊/);
    const prompt = buildDeepInteractionPrompt({ state: s, target: a, nearby: [c], recentPrivateChat: ['营长：再说一遍。'], recalledChroniclesPrompt: '全局剧透' });
    assert.ok(prompt.includes(views));
    assert.match(prompt, /再说一遍.*surv:trust\|.*surv:intrigue-clue\|/s);
    assert.doesNotMatch(prompt, excluded);
    assert.doesNotMatch(prompt, privateWords);
});

const cfg = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
cfg.starterMembers = [{ id: 'guard', name: '柯林' }];
cfg.rules.recruitRequirements = { minFavor: 0, requireBed: false };
cfg.starterVisitors = [...'abcdefg'].map(id => ({ id, name: `Scout${id}` }));
function turn(n, ops, body = '') {
    const { block } = formatTurnBlock({ batchId: `batch${n}`, ops });
    return { turnId: `t${n}`, ordinal: n, parentTurnId: n === 1 ? null : `t${n-1}`, input: block, body };
}
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'seed29', protagonist: { name: 'Fort' } };
const first = turn(1, [start, ...cfg.starterVisitors.map(({ id }) => ({ v: 1, op: 'recruit', survivorId: id })), { v: 1, op: 'clock', advance: 4 }]);
const clueTag = '[surv:intrigue-clue|strong|Scoutf|两次说的换岗时间不同]';
const trustTag = '[surv:trust|Scoutf|微降|逼问]';

test('私聊只有本人获知苦衷、目击者只知片段，其他人、场景与闲聊无泄漏；真实隐患不知调查进度', async () => {
    const state = fixture();
    const { intrigue } = state.camp;
    intrigue.hiddenRoles = {};
    intrigue.wavering = {};
    for (const person of Object.values(state.survivors.byId)) person.dims.信任 = 65;
    const item = seedCampCaseChain(state, cfg);
    const [physical, witness, actor] = item.keyNodes;
    const other = Object.keys(state.survivors.byId).find(id => ![witness.targetId, actor.targetId].includes(id));
    const prompts = {};
    const chat = createCampNpcInteraction({ secondaryLlm: { request({ messages }, { leaseKey }) {
        prompts[leaseKey.slice('camp-npc:'.length)] = messages.at(-1).content;
        return '刚交班。';
    } } });
    const send = survivorId => chat.send({ survivorId, state, config: cfg, playerText: '忙完了吗？' });
    for (const id of [witness.targetId, actor.targetId, other]) assert.ok((await send(id)).ok);
    const secret = item.hiddenTruth.secretNarrative;
    const heard = prompts[witness.targetId];
    assert.ok(heard.includes(witness.revealText) && heard.includes(witness.id));
    assert.ok(!heard.includes(secret) && !heard.includes(actor.id) && !heard.includes(physical.revealText));
    const self = prompts[actor.targetId];
    assert.ok(self.includes(secret) && self.includes(actor.id) && !self.includes(witness.revealText));
    assert.match(self, /委屈顶嘴.*松口/s);
    for (const text of [prompts[other], buildSceneParticipantsPerspective(state, [actor.targetId, witness.targetId], cfg),
        JSON.stringify(buildNpcPerspectivePacket(state, actor.targetId, { config: cfg, ambient: true }))]) {
        assert.ok(!text.includes(secret) && !text.includes(witness.revealText) && !text.includes(item.id));
        assert.doesNotMatch(text, /surv:check|hiddenTruth/);
    }
    intrigue.hiddenRoles[actor.targetId] = 'spy';
    item.hiddenTruth.truthKind = 'spy_infiltration';
    await send(actor.targetId);
    const prior = prompts[actor.targetId];
    assert.ok(!prior.includes(secret));
    assert.match(prior, /守口如瓶/);
    physical.discovered = witness.discovered = true;
    item.status = 'ready';
    await send(actor.targetId);
    assert.equal(prompts[actor.targetId], prior);
    await send(witness.targetId);
    assert.doesNotMatch(prompts[witness.targetId], /surv:check/);
});

test('AI 仅提议本人节点，程序按属性/好感/专精检定，成功与现场合流入草稿；失败、越权及重载隔离', async () => {
    const state = replayJournal([first], cfg);
    const [item] = state.camp.intrigue.cases;
    const [physical, witness, actor] = item.keyNodes;
    const { id: nodeId, targetId, dc } = witness;
    const base = { targetId, caseId: item.id, nodeId, stat: 'wis', dc, abilityScore: 10, intent: '核对时间' };
    const roll = (seed, s = state) => resolveDialogueSkillCheck(s, cfg, { ...base, seed });
    const seeds = Array.from({ length: 80 }, (_, i) => `dialogue-${i}`);
    const success = seeds.find(seed => roll(seed).passed);
    const miss = seeds.find(seed => !roll(seed).passed);
    assert.ok(success && miss);
    assert.deepEqual(roll(success), roll(success));
    const boosted = structuredClone(state);
    boosted.survivors.byId.lead = { id: 'lead', roleTitle: '荒原斥候' };
    boosted.survivors.byId[targetId].dims = { 好感: 50, 信任: 80 };
    const plain = structuredClone(boosted);
    plain.survivors.byId.lead.roleTitle = '';
    plain.survivors.byId[targetId].dims = { 好感: 0, 信任: 50 };
    assert.equal(roll(success, boosted).total - roll(success, plain).total, 5);
    const near = seed => tryProximityCaseDiscovery(structuredClone(state), cfg, { lotId: physical.lotId, seed });
    const find = near(seeds.find(seed => near(seed).discovered));
    assert.ok(applyCaseDiscoverOp(state, cfg, find.op).ok);
    const messages = [], events = [], memory = new Map();
    const options = { getScopeKey: () => 'test', storage: { getItem: k => memory.get(k), setItem: (k, v) => memory.set(k, v) },
        secondaryLlm: { request: body => { messages.push(body.messages); return reply; } } };
    const chat = createCampNpcInteraction(options);
    const send = seed => chat.send({ survivorId: targetId, state, config: cfg, playerText: '当时看见什么了？', seed,
        abilityScore: 10, onDialogueCheckTriggered: e => events.push(e) });
    let reply;
    for (const tag of [`wis|1|${nodeId}`, `wis|${actor.dc}|${actor.id}`, `dex|${dc}|${nodeId}`]) {
        reply = `你再说一遍。[surv:check|${tag}|核对时间]`;
        const invalid = await send(success);
        assert.equal(invalid.reply, '你再说一遍。');
        assert.equal(invalid.dialogueCheck, undefined);
    }
    assert.equal(events.length, 0);
    reply = `让我想想。【surv:check｜wis｜${dc}｜${nodeId}｜核对时间】[surv:check|cha|${dc}|${nodeId}|再试]`;
    const failed = await send(miss);
    assert.equal(events.length, 1);
    assert.equal(events[0].op, null);
    assert.equal(events[0].revealText, '');
    assert.match(failed.thread.messages.at(-1).systemCheck.label, /未通过/);
    const passed = await send(success);
    assert.equal(events.length, 2);
    assert.ok(events[1].caseReady);
    assert.equal(passed.reply, '让我想想。');
    assert.equal(witness.discovered, false);
    const note = passed.thread.messages.at(-1).systemCheck;
    assert.deepEqual(note, { label: '感知检定 · 成功', detail: witness.revealText });
    assert.deepEqual(createCampNpcInteraction(options).getThread(targetId).messages.at(-1).systemCheck, note);
    assert.doesNotMatch(JSON.stringify(passed.thread), /surv:|hiddenTruth|case_\d/);
    const ops = [find.op, events[1].op];
    const { preview, pendingRejected } = replayWithPendingDrafts([first], ops, cfg);
    assert.deepEqual(pendingRejected, []);
    assert.equal(preview.camp.intrigue.cases[0].status, 'ready');
    assert.deepEqual(preview.camp.intrigue.cases, replayJournal([first, turn(2, ops)], cfg).camp.intrigue.cases);
    assert.ok(applyCaseDiscoverOp(state, cfg, events[1].op).ok);
    await send(success);
    assert.equal(events.length, 2);
    assert.doesNotMatch(JSON.stringify(messages.at(-1)), /surv:check|感知检定/);
    assert.ok(!JSON.stringify(chat.getRecentDialogueSnippets(targetId)).includes(witness.revealText));
});

test('五类静默标记剥离，回调、返回与真实零层草稿；只允许本人，标签不可回流历史', async () => {
    const state = replayJournal([first], cfg);
    const ops = [];
    let incident;
    const raw = `我说的是换岗前。[surv:favor|Scoutf|上升|解释]${trustTag}[clue:unlock]${clueTag}[surv:incident|sabotage|Scoutf|踢倒了柜子]`;
    const chat = createCampNpcInteraction({ secondaryLlm: { request: () => `<think>想法[surv:trust|Scoutf|大涨|思考]</think>${raw}[surv:trust|柯林|大涨|伪造]` } });
    const res = await chat.send({ survivorId: 'f', state, config: cfg, playerText: '你什么时候换岗？',
        onTrustChanged: ({ op }) => ops.push(op), onIntrigueClueUpgraded: ({ op }) => ops.push(op),
        onIncidentTriggered: e => { incident = e; },
        onThreatClueUnlocked: ({ survivorName }) => ops.push({ v: 1, op: 'threat-clue', threatId: state.threat.active.id, channel: 'npc-chat', sourceName: survivorName }),
    });
    assert.ok(res.ok, res.message);
    assert.equal(res.reply, '我说的是换岗前。');
    assert.doesNotMatch(JSON.stringify(res.thread.messages), /surv:|clue:|想法/);
    for (const key of ['favorTags','trustTags','intrigueClueTags','incidentTags']) assert.equal(res[key].length, 1);
    assert.equal(res.threatClueUnlocked, false, '非对口同伴伪造的标记不可解锁威胁');
    assert.equal(incident.kind, 'sabotage');
    assert.equal(ops.length, 2);
    const { preview, authoritative, pendingRejected } = replayWithPendingDrafts([first], ops, cfg);
    assert.deepEqual(pendingRejected, []);
    const persisted = replayJournal([first, turn(2, ops)], cfg);
    for (const view of [preview, persisted]) {
        assert.equal(view.camp.intrigue.clues[0].severity, 'strong');
        assert.equal(view.threat.active.intelLevel, authoritative.threat.active.intelLevel);
        assert.equal(view.survivors.byId.f.dims.信任, authoritative.survivors.byId.f.dims.信任 - 2);
        assert.equal(view.chronicles.filter(c => c.source === 'chat-clue').length, 1);
        assert.doesNotMatch(JSON.stringify(buildNpcPerspectivePacket(view, 'f')), /两次说的换岗时间不同/);
        const calls = [];
        const next = createCampNpcInteraction({ secondaryLlm: captureChat(calls) });
        assert.ok((await next.send({ survivorId: 'f', state: view, config: cfg, playerText: '交班了吗？' })).ok);
        assert.equal(calls.length, 1);
        assert.doesNotMatch(JSON.stringify(calls[0]), /两次说的换岗时间不同/);
    }
    assert.equal(authoritative.camp.intrigue.clues[0].severity, 'hint');
    const onlyTags = createCampNpcInteraction({ secondaryLlm: { request: () => '[clue:unlock]【surv:trust｜Scoutf｜大涨｜虚构】' } });
    assert.equal((await onlyTags.send({ survivorId: 'f', state, playerText: '嗯？' })).ok, false);
    assert.doesNotMatch(JSON.stringify(onlyTags.getThread('f')), /surv:|clue:/);
});

test('正文重放升级原线索不造新证、不串案、不重复；信任与好感独立，危机沿用既有裁定', () => {
    const base = replayJournal([first], cfg);
    const events = `[surv:favor|Scoutf|微涨|坦白]${trustTag}${trustTag}${clueTag}[surv:incident|sabotage|柯林|摔坏门锁]`;
    assert.deepEqual(parseBodySurvivalTags(events).map(t => t.kind), ['favor','trust','trust','intrigue-clue','incident']);
    const next = turn(2, [], events);
    const s = replayJournal([first, next], cfg);
    const who = s.survivors.byId.f;
    assert.equal(who.dims.好感, base.survivors.byId.f.dims.好感 + 2);
    assert.equal(who.dims.信任, base.survivors.byId.f.dims.信任 - 2);
    assert.equal(s.camp.intrigue.clues[0].severity, 'strong');
    assert.ok(s.camp.incidents.some(i => i.kind === 'sabotage' && i.actorId === 'guard'));
    const proof = turn(3, [], '[surv:intrigue-clue|proof|f|当面核对了签字]');
    const chain = [first, next, proof];
    const closed = replayJournal(chain, cfg);
    assert.deepEqual(closed.camp.intrigue, replayJournal(chain, cfg).camp.intrigue);
    assert.equal(closed.camp.intrigue.clues.length, 1);
    assert.equal(closed.camp.intrigue.clues[0].severity, 'proof');
    assert.deepEqual(closed.camp.intrigue.clues[0].suspectIds, ['f']);
    assert.equal(replayJournal([first], cfg).camp.intrigue.clues[0].severity, 'hint');
});

test('严格草稿、出征、清白误指、无关联证据与伪造摘要均拒绝；兼容旧好感联动', () => {
    assert.equal(SUPPORTED_OPS.length, 77);
    const chat = { v: 1, op: 'survivor-action', action: 'chat-favor', survivorId: 'guard', delta: 4 };
    const op = { v: 1, op: 'camp-intrigue-action', action: 'chat-clue', targetId: 'f', severity: 'proof', summary: '证词矛盾' };
    for (const invalid of [{ ...chat, trustDelta: 21 }, { ...chat, trustDelta: -2.5 }, { ...op, severity: 'hint' }, { ...op, summary: '间谍' }, { ...op, summary: '' }]) {
        assert.equal(validateOp(invalid).ok, false);
        assert.equal(replayWithPendingDrafts([first], [invalid], cfg).pendingRejected.length, 1);
    }
    const initial = replayJournal([first], cfg);
    const trust = initial.survivors.byId.guard.dims.信任;
    for (const [item, change] of [[chat, 2], [{ ...chat, trustDelta: 0 }, 0], [{ ...chat, trustDelta: -4 }, -4]]) {
        assert.equal(replayWithPendingDrafts([first], [item], cfg).preview.survivors.byId.guard.dims.信任, trust + change);
    }
    const fake = replayJournal([first, turn(2, [], '[surv:intrigue-clue|proof|柯林|误指][surv:trust|未知|微涨|未知]')], cfg);
    assert.deepEqual(fake.camp.intrigue, initial.camp.intrigue);
    assert.equal(applyCampIntrigueActionOp(fake, cfg, { ...op, clueId: 'ghost' }).ok, false);
    fake.expeditions.byId.away = { status: 'active', squad: ['f'] };
    assert.equal(applyCampIntrigueActionOp(fake, cfg, op).reason, 'member-away');
    const depart = { v: 1, op: 'expedition-depart', expId: 'road', leader: 'lead', squad: ['guard'], destId: 'ruined-gas' };
    const away = replayJournal([first, turn(2, [depart], '[surv:trust|柯林|大涨|伪造]')], cfg);
    assert.equal(away.expeditions.byId.road.status, 'active');
    assert.equal(away.survivors.byId.guard.dims.信任, trust);
    const f = fixture();
    assert.equal(applyCampIntrigueActionOp(f, cfg, { ...op, targetId: 'b', clueId: 'c1' }).ok, false);
    f.camp.intrigue.clues = [];
    assert.equal(applyCampIntrigueActionOp(f, cfg, { ...op, targetId: 'b' }).ok, false);
});

test('三轨仅一次请求，不向导演暴露私聊或名单；实人配对、离线覆盖、首句轮换', async () => {
    const s = fixture();
    s.survivors.byId.a.relationships = { b: { type: 'friend' } };
    const prompt = JSON.stringify(buildChatterPromptMessages({ state: s }));
    assert.match(prompt, /greetings/);
    assert.match(prompt, /挚友/);
    assert.doesNotMatch(prompt, privateWords);
    assert.doesNotMatch(prompt, /本人私聊|密室谈话|张嫌疑|前路细节|秘密审讯|山洞口令/);
    const offline = buildContextualFallbackChatterPool(s);
    assert.deepEqual(new Set(offline.pairs.flatMap(p => [p.a,p.b])), new Set(['a','b','c','d']));
    assert.ok(['a','b','c','d'].every(id => offline.solo[id].length && offline.greetings[id].length >= 2));
    let calls = 0;
    const director = createCampChatterDirector({ secondaryLlm: { request: () => {
        calls++;
        return JSON.stringify({ solo: { a: ['风车又响了。'] }, greetings: { a: ['来得正好。','你说，我听着。','我是间谍。'], e: ['不在营地。'] },
            pairs: [{ a: '林原', b: '卓飞', lineA: '私有甲。', lineB: '私有乙。' }] });
    } } });
    const { pool } = await director.maybeRefresh({ state: s });
    assert.equal(calls, 1);
    assert.equal(pool.source, 'ai');
    assert.deepEqual(pool.solo.a, ['风车又响了。']);
    assert.deepEqual(pool.greetings.a, ['来得正好。','你说，我听着。']);
    assert.equal(pool.greetings.e, undefined);
    assert.equal(pickNextGreeting(pool, 'a', 2), '来得正好。');
    assert.equal(buildQuickGreeting({ target: s.survivors.byId.a, chatterPool: pool, greetingCursor: 1 }).speakerLines[0].text, '你说，我听着。');
    const { a, b, c } = s.survivors.byId;
    assert.deepEqual(pickDynamicPairLines(pool, a, b, 0), { speakerText: '私有甲。', listenerText: '私有乙。' });
    assert.deepEqual(pickDynamicPairLines(pool, b, a, 0), { speakerText: '私有乙。', listenerText: '私有甲。' });
    const onlyAB = { pairs: [pool.pairs[0]] };
    assert.deepEqual(pickDynamicPairLines(onlyAB, a, c, 3, s.camp, s.clock), buildAmbientChatter({ speaker: a, listener: c, seed: 3, camp: s.camp, clock: s.clock }));
});


test('人物窗：真实私聊检定附在回复上方，仅成功入队；角色与营长分别用本人立绘', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const scope = { sessionId: 'check', branchId: 'main', headTurnId: 't1' };
    const ops = [];
    const replay = () => replayWithPendingDrafts([first], ops, cfg, scope);
    const { preview: state } = replay();
    const [item] = state.camp.intrigue.cases;
    const { targetId, id: nodeId, dc } = item.keyNodes[1];
    const seedFor = passed => Array.from({ length: 100 }, (_, i) => `check-${i}`).find(seed =>
        resolveDialogueSkillCheck(state, cfg, { stat: 'wis', dc, targetId, caseId: item.id, nodeId, seed, abilityScore: 16 }).passed === passed);
    let seed = seedFor(false);
    const chat = createCampNpcInteraction({ secondaryLlm: {
        request: async () => `我那时正好路过。[surv:check|wis|${dc}|${nodeId}|核对时间]`,
    } });
    const panel = createCampPanel({
        global: dom.window, survivorNpcChat: chat,
        spriteProvider: { resolveAsync: async (_, mood, { survivor }) => ({ url: `/portrait/${survivor.id}` }) },
        draftsStore: { enqueueOp: async (_, op) => { ops.push(op); return { ok: true }; } },
        replayCampWithDrafts: async () => {
            const view = replay();
            view.preview.startConfig.seed = seed;
            view.preview.survivors.byId.lead.abilities = { wis: 16 };
            return { ok: true, scope, config: cfg, pendingOps: ops, pendingItems: [], ...view,
                snapshot: { status: 'published', turns: [first] } };
        },
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    const q = selector => dom.window.document.querySelector(selector);
    const tick = () => new Promise(resolve => setImmediate(resolve));
    assert.ok((await panel.open()).ok);
    q('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
    await tick();
    q(`.igs-camp-surv-select-hit[data-survivor-id="${targetId}"]`).click();
    await tick();
    for (const passed of [false, true]) {
        seed = seedFor(passed);
        await panel.refresh();
        const field = q('[data-camp-interact-topic]');
        field.value = '昨晚的事还记得吗？';
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        field.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        assert.equal(field.value, '');
        await tick();
        const row = q('.igs-chat-row:last-child');
        assert.equal(row.previousElementSibling.textContent, `感知检定 · ${passed ? '成功' : '未通过'}`);
        assert.equal(row.querySelector('img').getAttribute('src'), `/portrait/${targetId}`);
        assert.equal(q('.igs-chat-row[data-self="true"] img').getAttribute('src'), '/portrait/lead');
        assert.doesNotMatch(q('.igs-member-sheet').textContent, /委任代理|surv:check|case_\d/);
        assert.deepEqual(ops[0], { v: 1, op: 'clock-mode', mode: 'minute' });
        assert.equal(ops.length, 1 + Number(passed));
    }
    assert.deepEqual(ops[1], { v: 1, op: 'camp-case-discover', caseId: item.id, nodeId, channel: 'dialogue', passed: true });
    assert.deepEqual(replay().pendingRejected, []);
});

test('人物窗：轮换首句、私聊合并关系变化、核对口供、衔接正文与危机', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const scope = { sessionId: 'dialogue', branchId: 'main', headTurnId: 't1' };
    const ops = [], stories = [], requests = [];
    const replies = [
        `我说的是换岗前。[surv:favor|Scoutf|上升|解释]${trustTag}${clueTag}[clue:unlock]`,
        '你可以去问值夜的人。[surv:trust|Scoutf|微涨|听完][surv:intrigue-clue|proof|Scoutf|当面核对了签字]',
        '别碰我的东西！[surv:incident|sabotage|柯林|踢倒了柜子]',
    ];
    const chat = createCampNpcInteraction({ secondaryLlm: { request: async ({ messages }) => {
        requests.push(messages);
        return replies.shift();
    } } });
    const preview = () => replayWithPendingDrafts([first], ops, cfg, scope);
    const panel = createCampPanel({
        global: dom.window, survivorNpcChat: chat,
        chatterDirector: { getActivePool: () => ({ greetings: { f: ['风停了。', '你又来了。'], guard: ['回来了？'] } }) },
        draftsStore: { enqueueOp: async (_, op) => { ops.push(op); return { ok: true }; } },
        replayCampWithDrafts: async () => ({ ok: true, scope, config: cfg, pendingOps: ops, pendingItems: [],
            ...preview(), snapshot: { status: 'published', turns: [first] } }),
        onSubmitStoryTurn: async story => { stories.push(story); return { ok: true }; },
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    const q = selector => dom.window.document.querySelector(selector);
    const tick = () => new Promise(resolve => setImmediate(resolve));
    const click = async selector => { const el = q(selector); assert.ok(el && !el.disabled, selector); el.click(); await tick(); };
    const modal = () => q('[data-camp-interact-modal]');
    const input = text => {
        const el = q('[data-camp-interact-topic]');
        el.value = text;
        el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        return el;
    };
    const enter = (el, isComposing = false) => el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing }));
    const open = id => click(`.igs-camp-surv-select-hit[data-survivor-id="${id}"]`);
    const close = () => click('[data-camp-action="interact-close"]');
    const send = () => click('[data-camp-action="send-npc-chat"]');
    const greeting = () => q('.igs-camp-greet-line').textContent;
    assert.ok((await panel.open()).ok);
    await click('[data-camp-action="switch-tab"][data-tab="survivors"]');
    await open('f');
    assert.equal(greeting(), '风停了。');
    const el = input('你什么时候换岗？');
    enter(el, true);
    assert.equal(requests.length, 0);
    enter(el);
    assert.match(modal().textContent, /回应中…/);
    assert.ok(q('[data-camp-action="send-npc-chat"]').disabled);
    await tick();
    assert.equal(greeting(), '风停了。');
    assert.equal(q('.igs-camp-chat-msg[data-role="user"]').textContent, '你什么时候换岗？');
    assert.equal(q('.igs-camp-chat-msg[data-role="npc"]').textContent, '我说的是换岗前。');
    assert.equal(q('[data-camp-toast]').textContent, '记下新的疑点');
    input('有人能证明吗？');
    await send();
    const { preview: state, authoritative, pendingRejected } = preview();
    assert.deepEqual(pendingRejected, []);
    assert.equal(state.threat.active.intelLevel, authoritative.threat.active.intelLevel);
    assert.equal(state.camp.intrigue.clues[0].severity, 'proof');
    assert.equal(q('[data-camp-toast]').textContent, '掌握确证');
    assert.deepEqual(ops.filter(op => op.action === 'chat-favor').map(op => [op.survivorId, op.delta, op.trustDelta]), [['f', 3, -2], ['f', 0, 2]]);
    assert.equal(state.survivors.byId.f.dims.好感, authoritative.survivors.byId.f.dims.好感 + 3);
    assert.equal(state.survivors.byId.f.dims.信任, authoritative.survivors.byId.f.dims.信任);
    assert.doesNotMatch(modal().textContent, privateWords);
    await close();
    await open('guard');
    assert.equal(greeting(), '回来了？');
    assert.equal(q('.igs-camp-chat-msg'), null);
    await close();
    await open('f');
    assert.equal(greeting(), '你又来了。');
    input('去找夜班的人');
    await click('[data-camp-action="interact-deep-start"]');
    assert.equal(modal(), null);
    assert.match(stories[0].playerText, /去找夜班的人.*你什么时候换岗？.*我说的是换岗前。.*你可以去问值夜的人。/s);
    assert.doesNotMatch(stories[0].playerText, privateWords);
    await open('guard');
    input('让我看看。');
    await send();
    assert.equal(stories[1].kind, 'incident');
    assert.match(stories[1].playerText, /\[surv:incident\|sabotage\|guard\|踢倒了柜子\]/);
    assert.equal(ops.some(op => op.op === 'incident-resolve'), false);
    await open('lead');
    assert.equal(modal(), null);
    assert.ok(q('[data-surv-card="lead"][data-selected="1"]'));
    assert.equal(q('[data-camp-action="send-npc-chat"]'), null);
    const patrol = '.igs-camp-op-stage [data-camp-action="sync-and-open-reader"]';
    assert.equal(q(patrol).textContent, '巡视据点');
    await click(patrol);
    assert.equal(stories[2].kind, 'patrol');
    assert.match(stories[2].title, /^巡视「.+」$/);
});
