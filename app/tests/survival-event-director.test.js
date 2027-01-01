import { directorReply, emptyWorldInfo, questReply } from './survival-director-fixture.js';
import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildDirectorPromptMessages,
    selectDirectorType, EVENT_SLOT_CHANCE, QUEST_INTERVAL_DAYS,
    buildEventSpawnOp,
    createCampEventDirector,
    evaluateDirectorEventPreconditions,
    extractDirectorJson,
    sanitizeDirectorEvent,
} from '../src/survival/camp-event-director.js';
import { applyEventSpawnOp } from '../src/survival/camp-events.js';
import { getEventBehaviorSpec } from '../src/survival/camp-npc-autonomy.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOps } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { listZoneClueMarkers } from '../src/survival/quest-chain-engine.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeBaseState(day = 6) {
    return {
        clock: { day, slotName: '清晨' },
        camp: {
            established: true,
            name: '旧砖窖避难所',
            morale: 76,
            defense: 18,
            resources: { wood: 12, food: 10, water: 12, scrap: 14, medicine: 4, power: 2 },
            lots: { 'lot-core': { id: 'lot-core', building: { buildingId: 'hearth', level: 1 } } },
        },
        survivors: {
            byId: {
                lead: { id: 'lead', name: '陈默', roleTitle: '退役技师', status: 'member', dims: { 好感: 100, 信任: 100 } },
                m1: { id: 'm1', name: '老陶', roleTitle: '看窑人', status: 'member', dims: { 好感: 40, 信任: 35 } },
                m2: { id: 'm2', name: '阿九', roleTitle: '拾荒技师', status: 'member', dims: { 好感: 38, 信任: 32 } },
            },
        },
        expeditions: { byId: {} },
        events: { byId: {}, spawnedDays: [], ops: [] },
        raids: { queue: [{ id: 'r1', day: 14, title: '铁锈帮试探袭击', status: 'scheduled', effectiveStrength: 22 }] },
        chronicles: [
            {
                id: 'chr_radio',
                kind: 'event',
                day: 3,
                title: '收音机里的求救呼号',
                overview: '破旧短波机传出七三零三七二呼号与求水求救。',
                details: '阿九拆检测向指向旧诊所后侧管廊，老陶怀疑铁锈帮钓鱼。',
                participants: ['阿九', '老陶'],
                salience: 'milestone',
            },
        ],
    };
}

test('1. 容错 JSON 提取 + 数值硬钳位 + 零消耗保底 + 空气 NPC 防穿帮', () => {
    const state = makeBaseState(6);
    const dirtyLlmOutput = `<thought>先构思一个事件</thought>
\`\`\`json
{
  "events": [
    {
      "kind": "npc_visit",
      "badgeLabel": "空气人送礼",
      "title": "神秘访客的异常交易",
      "memoryHook": "第3天收音机呼号",
      "storyLead": "一名自称认识你们的怪人端着箱子在铁丝网外敲打，声称只要交出大量废铁就能换来无穷无尽的口粮和秘密武器。",
      "summary": "陌生人在外围提出可疑高额交易。",
      "npcName": "不存在的空气人",
      "anchorHint": "npc",
      "validDays": 99,
      "choices": [
        {
          "id": "pay_all",
          "label": "豪赌全换",
          "desc": "付出废铁换取超额口粮",
          "outcomeText": "清点后只拿到几盒罐头，好在没有吃大亏。",
          "cost": { "scrap": 99, "hack_res": 50 },
          "effects": { "resources": { "food": 999, "gold": 500 }, "morale": 88, "favorDelta": 99, "raidWeaken": 50, "craftItem": "nuke" }
        },
        { "label":"探路", "outcomeText":"守卫沿着道路探查了一番。", "cost":{"wood":1} },
        {
          "id": "pay_half",
          "label": "试探换一点",
          "desc": "花少量木材试探虚实",
          "outcomeText": "对方见你不肯冒进，留下一枚烟雾弹便转身消失在灰雾里。",
          "cost": { "wood": 4 },
          "effects": { "craftItem": "smoke_bomb", "morale": 3 }
        }
      ],
      "onIgnoreNote": "摆手打发走了可疑人影。"
    }
  ]
}
\`\`\``;

    const parsed = extractDirectorJson(dirtyLlmOutput);
    assert.ok(parsed && Array.isArray(parsed.events));

    const clean = sanitizeDirectorEvent(parsed.events[0], state, { generatedDay: 6, index: 0 });
    assert.ok(clean);
    // 空气 NPC 必须被清空且 npc_visit 自动降级为 anomaly
    assert.equal(clean.npcId, null);
    assert.equal(clean.npcName, '');
    assert.equal(clean.kind, 'anomaly');
    assert.equal(clean.preconditions.maxDay, 13, 'validDays 99 应钳位为上限 7 天（6+7=13）');

    // 第 1 选项数值硬钳位校验
    const c1 = clean.choices[0];
    assert.equal(c1.cost.scrap, 6, '单项 cost 必须钳位 <= 6');
    assert.equal(c1.cost.hack_res, undefined, '非白名单资源必须剔除');
    assert.equal(c1.effects.resources.food, 8, '单项收益必须钳位 <= 8');
    assert.equal(c1.effects.resources.gold, undefined);
    assert.equal(c1.effects.morale, 8, 'morale 必须钳位 <= 8');
    assert.equal(c1.effects.favorDelta, undefined, '无真实 NPC 时不产出 favorDelta');
    assert.equal(c1.effects.raidWeaken, 5, 'raidWeaken 必须钳位 <= 5');
    assert.equal(c1.effects.craftItem, undefined, '非法 craftItem 必须剔除');

    // 至少 1 个选项强制保底为零消耗，防死锁
    const c2 = clean.choices.at(-1);
    assert.deepEqual(c2.cost, {}, '所有选项均收费时最后一个选项必须强制清零 cost 防死锁');
    assert.equal(c2.effects.craftItem, 'smoke_bomb', '合法 craftItem 应保留');
});

test('2. 前置条件实时守卫：NPC 外出探险延后不丢，离队或过期自动淘汰', () => {
    const state = makeBaseState(6);
    const ev = sanitizeDirectorEvent({
        kind: 'npc_visit',
        badgeLabel: '阿九调频',
        title: '短波机再闪杂音',
        storyLead: '阿九举着刚焊好的稳压电容跑进砖窖，说那台旧短波机刚刚又跳出了七三零三七二频段的脉冲。',
        summary: '阿九发现旧短波机再次闪出微弱脉冲。',
        memoryHook: '第3天收音机呼号',
        npcName: '阿九',
        anchorHint: 'npc',
        validDays: 4,
        choices: [
          { id: 'c1', label: '接电复测', desc: '消耗电力复核信号', outcomeText: '锁定了北坡新坐标。', cost: { power: 1 }, effects: { raidWeaken: 2, favorDelta: 6 } },
          { id: 'c2', label: '先记频段', desc: '无消耗静默记录', outcomeText: '阿九把波段刻在铁皮本上。', cost: {}, effects: { morale: 2, favorDelta: 3 } },
          { label: '拆掉天线', outcomeText: '屋里恢复安静。', effects: { morale: -1 } },
        ],
    }, state, { generatedDay: 6, index: 0 });

    assert.equal(ev.npcId, 'm2');
    assert.deepEqual(ev.preconditions.requiredInCampIds, ['m2']);
    assert.equal(evaluateDirectorEventPreconditions(ev, state).ok, true);

    // 阿九外出探险 -> 延后（drop: false）
    state.expeditions.byId.exp1 = { expId: 'exp1', status: 'active', squad: ['m2'] };
    const awayCheck = evaluateDirectorEventPreconditions(ev, state);
    assert.equal(awayCheck.ok, false);
    assert.equal(awayCheck.reason, 'npc-away-on-expedition');
    assert.equal(awayCheck.drop, false);

    // 阿九归队但天数超过 maxDay (6 + 4 = 10) -> 过期淘汰（drop: true）
    state.expeditions.byId = {};
    state.clock.day = 11;
    const expCheck = evaluateDirectorEventPreconditions(ev, state);
    assert.equal(expCheck.ok, false);
    assert.equal(expCheck.reason, 'expired');
    assert.equal(expCheck.drop, true);

    // 回到第 7 天但阿九离队 -> 淘汰（drop: true）
    state.clock.day = 7;
    state.survivors.byId.m2.status = 'departed';
    const goneCheck = evaluateDirectorEventPreconditions(ev, state);
    assert.equal(goneCheck.ok, false);
    assert.equal(goneCheck.drop, true);
});

test('3. 每推进一时段掷一次，50%边界、同段去重、分支隔离与开关', async () => {
    const storeMap = new Map();
    const storage = {
        getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
        setItem: (k, v) => storeMap.set(k, String(v)),
    };
    let scope = 'sess_1|main';
    let callCount = 0;
    const mockLlm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: {
        zeroLayer: { getSnapshot: () => ({ ok: true, value: { status: 'published' } }) },
        recallZeroLayerChronicles: () => ({ ok: true, value: { text: '', rows: [] } }),
        callAI(messages) {
            callCount += 1;
            assert.ok(mockLlm.hasInFlight('camp-event-director'));
            assert.ok(messages[1].content.includes('七三零三七二'), '导演最终消息必须包含账本里的过往伏笔');
            return JSON.stringify({
                events: [
                    {
                        kind: 'npc_visit',
                        badgeLabel: '阿九调频',
                        title: `短波复现#${callCount}`,
                        memoryHook: '第3天收音机呼号',
                        storyLead: '阿九拧紧电池盖跑过来，说短波机里刚刚又闪过熟悉的七三零三七二节奏。',
                        summary: '阿九监听到熟悉短波脉冲。',
                        npcName: '阿九',
                        choices: [
                            { id: 'c1', label: '接电回呼', desc: '耗电力+1', outcomeText: '对方回应了半句坐标。', cost: { power: 1 }, effects: { raidWeaken: 2, favorDelta: 5 } },
                            { id: 'c2', label: '静默记录', desc: '零消耗', outcomeText: '记下频段变化以备不时之需。', cost: {}, effects: { morale: 2 } },
                            { id: 'c3', label: '原地等候', outcomeText: '呼声渐渐远去。', effects: { morale: 1 } },
                        ],
                    },
                ],
            });
        },
    } });

    const state = makeBaseState(6);
    state.quests = { completed: [{ resolvedDay: 5 }] };
    const rolls = [0.5, 0.4999, 0.2, 0.8];
    const ops = [];
    const director = createCampEventDirector({ secondaryLlm: mockLlm, storage, getScopeKey: () => scope,
        resolveWorldInfo: emptyWorldInfo,
        random: () => rolls.shift(), publish: op => { ops.push(op); return { ok: true }; } });
    const advance = totalSlots => director.advance({ preview: { ...state, clock: { ...state.clock, totalSlots } } });
    assert.equal(EVENT_SLOT_CHANCE, 0.5);
    await advance(20);
    await advance(21);
    assert.equal(callCount, 0);
    await advance(22);
    assert.equal(callCount, 1);
    assert.equal(ops.length, 1);
    assert.equal(ops[0].title, '短波复现#1');
    assert.equal(ops[0].choices.length, 3);
    await advance(22);
    assert.equal(callCount, 1);
    await advance(24);
    assert.equal(callCount, 2);
    assert.deepEqual(rolls, []);
    assert.equal(storeMap.size, 0);
    scope = 'sess_1|alternate';
    await advance(30);
    assert.equal(callCount, 2);
    director.setEnabled(false);
    await advance(31);
    assert.equal(callCount, 2);
    assert.equal(createCampEventDirector({ storage }).isEnabled(), false);
});

test('4. event-spawn 唯一落地，确定性重放并经 event-resolve 写回 outcomeText 纪要', () => {
    const cfg = getConfig();
    const baseState = makeBaseState(2);
    const aiEv = sanitizeDirectorEvent({
        kind: 'anomaly',
        badgeLabel: '短波再响',
        title: '短波机再闪七三零呼号',
        memoryHook: '第3天收音机呼号',
        storyLead: '清晨刚点起火塘，阿九端着修补过的短波机跑过来，指针正对着七三零三七二微微抖动。',
        summary: '修补后的短波机再度收到熟悉呼号。',
        npcName: '阿九',
        anchorHint: 'npc',
        choices: [
            { id: 'c1', label: '接电测向', desc: '消耗电力+1锁定来源', outcomeText: '测向针稳稳指向北坡铁塔，顺手截获了铁锈帮的换班时间表！', cost: { power: 1 }, effects: { raidWeaken: 3, morale: 4, favorDelta: 6 } },
            { id: 'c2', label: '关机静观', desc: '零消耗稳妥防范', outcomeText: '两人默默记下频段后切断电源，避免暴露据点位置。（士气+1）', cost: {}, effects: { morale: 1 } },
            { label: '派人打探', outcomeText: '巡逻队沿路搜寻信号。', effects: { morale: 1 } },
        ],
    }, baseState, { generatedDay: 2, index: 0 });

    const spawnOp = buildEventSpawnOp(aiEv, 2);
    const checked = validateOps([spawnOp]);
    assert.equal(checked.ok, true, `event-spawn op 必须通过严格 schema 校验: ${JSON.stringify(checked.rejected)}`);

    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-1',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'dir-replay-1', protagonist: { name: '陈默', occupation: '退役技师' } },
                { v: 1, op: 'clock', advance: 4, reason: '跨入第2天' },
                spawnOp,
            ],
        }).block,
        body: '第二天清晨到来。',
    };
    const replayed = replayJournal([t1], cfg, { sessionId: 'sess-dir' });
    const activeDay2 = Object.values(replayed.events.byId).filter((e) => e.status === 'active');
    assert.equal(activeDay2.length, 1, '跨日不自动生成气泡，只有导演投放的事件');
    assert.equal(activeDay2[0].id, spawnOp.eventId);
    assert.equal(activeDay2[0].aiGenerated, true);
    assert.equal(activeDay2[0].memoryHook, '第3天收音机呼号');

    // 选择零消耗选项 c2 即时结算 -> outcomeText 写入纪要闭环
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-2',
            ops: [{ v: 1, op: 'event-resolve', eventId: spawnOp.eventId, choiceId: 'c2' }],
        }).block,
        body: '处置完成。',
    };
    const afterResolve = replayJournal([t1, t2], cfg, { sessionId: 'sess-dir' });
    assert.equal(afterResolve.events.byId[spawnOp.eventId].status, 'resolved');
    const chr = afterResolve.chronicles.find((c) => c.id === `chr_ev_res_${spawnOp.eventId}_c2`);
    assert.ok(chr, '抉择后应写入营地纪要');
    assert.ok(chr.details.includes('切断电源'), '纪要经过详情应保留 AI 撰写的 outcomeText 供后续召回');
    assert.ok(!aiEv.choices[1].outcomeText.includes('士气+1'), 'outcomeText 尾部数值括号应自动剥离，保持纯叙事文案');
    assert.ok(chr.tags.includes('营地事件') && !chr.tags.includes('局势演化'), '纪要标签应无缝融入原生营地标签，不露 AI 元注释');
});

test('5. NPC 自主处置文案修复：ammo_crate 不再错套旧收音机铜线天线，ai_director 有专属处置模板', () => {
    const ammoSpec = getEventBehaviorSpec({ code: 'ammo_crate', kind: 'anomaly' });
    assert.ok(ammoSpec.actionDesc.includes('铁箱') && !ammoSpec.actionDesc.includes('收音机'));

    const aiAnomSpec = getEventBehaviorSpec({ code: 'ai_director', kind: 'anomaly', aiGenerated: true });
    assert.ok(!aiAnomSpec.actionDesc.includes('收音机'));

    const aiUrgentSpec = getEventBehaviorSpec({ code: 'ai_director', kind: 'urgent', aiGenerated: true });
    assert.ok(aiUrgentSpec.actionDesc.includes('急况'));

    // Prompt 构造纯函数冒烟
    const msgs = buildDirectorPromptMessages({ state: makeBaseState(6), config: getConfig() });
    assert.equal(msgs.length, 2);
    assert.ok(msgs[1].content.includes('老陶') && msgs[1].content.includes('阿九'));
});

test('时段命中后按位置分流，三类各自单飞，已投放未处理时不再出题', async () => {
    const state = makeBaseState();
    state.quests = { completed: [{ resolvedDay: 5 }] };
    const ops = [];
    const requests = [];
    let squadRecall;
    const director = createCampEventDirector({
        resolveWorldInfo: emptyWorldInfo,
        random: () => 0,
        secondaryLlm: { request(req) {
            requests.push(req);
            return JSON.stringify(directorReply({ message: '桥上有人招手！', speakerId: 'm1' }));
        } },
        requestSquadEvent: async ({ exp, recall }) => {
            squadRecall = recall;
            return { ok: true, op: { op: 'radio-spawn', context: 'camp', expId: exp.expId } };
        },
        publish(op) { ops.push(op); return { ok: true }; },
    });
    const advance = totalSlots => director.advance({ preview: { ...state, clock: { ...state.clock, totalSlots } } });
    state.chronicles = [
        { day: 2, title: '本队捡到背包', participants: ['阿九'] },
        { day: 2, title: '留守者捡到背包', participants: ['老陶'] },
        { day: 3, title: '内鬼身份', participants: ['阿九'] },
    ];
    state.expeditions.byId.team = { expId: 'team', status: 'active', mode: 'delegated', squad: ['m2'], etaSlot: 30,
        destId: 'dock', destName: '码头' };
    await advance(20);
    await advance(23);
    assert.deepEqual(ops.map(o => o.op).sort(), ['event-spawn', 'radio-spawn']);
    assert.equal(ops.find(o => o.context === 'camp').expId, 'team');
    assert.deepEqual(squadRecall.participants, ['阿九', '陈默']);
    assert.deepEqual(squadRecall.entities, ['阿九', '陈默', '码头']);
    assert.deepEqual(squadRecall.state.chronicles, [state.chronicles[0]]);
    assert.doesNotMatch(JSON.stringify(squadRecall), /内鬼|暗线|留守者|老陶/);
    state.events.byId.e = { status: 'active', title: '前一件事件' };
    state.radioCalls = { order: ['c'], byId: { c: { context: 'camp', status: 'pending' } } };
    await advance(24);
    assert.equal(ops.length, 2);
    state.expeditions.byId.run = { expId: 'run', status: 'active', spire: true, currentFloor: 4, squad: ['lead'] };
    await advance(26);
    assert.equal(ops.length, 3);
    assert.equal(ops[2].context, 'spire');
    assert.equal(ops[2].speakerId, 'm1');
    assert.equal(ops[2].message, '桥上有人招手！');
    assert.ok(validateOps([ops[2]]).ok);
    state.radioCalls.byId.s = { context: 'spire', status: 'pending' };
    state.radioCalls.order.push('s');
    await advance(27);
    assert.equal(ops.length, 3);
    assert.equal(requests.length, 2);
});

test('据点来电只追加一句；系统、名单、召回对象与普通据点题逐项相等', async () => {
    const state = makeBaseState();
    state.quests = { completed: [{ resolvedDay: 5 }] };
    const calls = [];
    const director = createCampEventDirector({ resolveWorldInfo: emptyWorldInfo, secondaryLlm: { request(req) {
        calls.push(structuredClone(req));
        return JSON.stringify(directorReply({ speakerId: 'm1', message: '门前有人。' }));
    } } });
    const camp = await director.requestEvent({ state });
    const radio = await director.requestEvent({ state, channel: 'spire', exp: { expId: 'run' } });
    assert.equal(calls.length, 2);
    assert.equal(camp.op.op, 'event-spawn');
    assert.equal(radio.op.op, 'radio-spawn');
    assert.deepEqual(camp.op.choices, radio.op.choices);
    calls[0].messages.at(-1).content += '\n主角外出，另写一段留守成员的来电对话。';
    assert.deepEqual(calls[1], calls[0]);
});

test('接口错误、非单题、少选项、超长文案均尝试三次后放弃，不产生操作', async () => {
    const valid = directorReply();
    const long = directorReply();
    long.choices[0].outcomeText = '字'.repeat(101);
    for (const invalid of [null, { events: [valid, valid] }, directorReply({ choices: valid.choices.slice(1) }),
        directorReply({ choices: [...valid.choices, valid.choices[0]] }), long]) {
        const state = makeBaseState();
        let calls = 0;
        const saved = [];
        const director = createCampEventDirector({ random: () => 0, publish: op => saved.push(op),
            resolveWorldInfo: emptyWorldInfo,
            secondaryLlm: { request() {
                calls++;
                if (!invalid) throw Error('网络中断');
                return JSON.stringify(invalid);
            } },
        });
        director.advance({ preview: { ...state, clock: { totalSlots: 0 } } });
        await director.advance({ preview: { ...state, clock: { totalSlots: 1 } } });
        assert.equal(calls, 3);
        assert.deepEqual(saved, []);
        assert.match(director.getStatus().lastError, invalid ? /三项/ : /网络中断/);
        assert.equal(director.getStatus().inFlight, false);
    }
    long.choices[0].outcomeText = '字'.repeat(100);
    assert.equal(sanitizeDirectorEvent(long, makeBaseState()).choices[0].outcomeText.length, 100);
});

test('早期招募优先于到期旧事，其次任务链、普通；招募名单沿用事件访客语法并拒绝擅定结果', async () => {
    const state = makeBaseState(4);
    delete state.survivors.byId.m2;
    state.eventCallbacks = [{ id: 'old', title: '门口', summary: '留下铜哨', type: '报复', participants: [], day: 1, count: 0 }];
    state.startConfig = { seed: 'gate' };
    assert.equal(selectDirectorType(state).profile, 'recruit');
    const raw = directorReply();
    const visitor = { name: '余霜', gender: '女', description: '短发信使', isMole: true };
    raw.choices[0].effects.persuasionRecruit = { visitor, passed: true, dc: 1 };
    const requests = [];
    const director = createCampEventDirector({ resolveWorldInfo: emptyWorldInfo,
        secondaryLlm: { request(req) { requests.push(req); return JSON.stringify(raw); } } });
    const recruit = await director.requestEvent({ state });
    assert.equal(recruit.op.earlyRecruit, true);
    assert.match(requests[0].messages[0].content, /persuasionRecruit/);
    assert.deepEqual(recruit.op.choices[0].effects.persuasionRecruit, {
        visitor: { name: '余霜', gender: 'fem', description: '短发信使', factionId: undefined },
    });
    visitor.name = '主角';
    assert.equal(sanitizeDirectorEvent(raw, state, selectDirectorType(state)), null);
    state.events.earlyRecruitTriggered = true;
    assert.equal(selectDirectorType(state).profile, 'callback');
    const callback = await director.requestEvent({ state });
    assert.equal(callback.op.memoryHook, 'old');
    assert.equal(callback.op.continuationType, '报复');
    assert.match(requests[1].messages[0].content, /报复\/报恩\/再遇\/后果/);
    assert.equal(callback.op.choices[0].effects.persuasionRecruit, undefined);
    state.lastCallbackDay = 4;
    assert.equal(selectDirectorType(state).profile, 'quest');
    assert.equal(selectDirectorType(state, true).profile, 'camp');
    state.quests = { byId: { q: { status: 'active' } }, completed: [] };
    assert.equal(selectDirectorType(state).profile, 'camp');
    state.quests.byId.q.status = 'expedition_unlocked';
    assert.equal(selectDirectorType(state).profile, 'camp');
    state.quests.byId.q.status = 'expired';
    state.quests.completed.push({ resolvedDay: 4 });
    state.clock.day = 4 + QUEST_INTERVAL_DAYS - 1;
    state.eventCallbacks = [];
    assert.equal(selectDirectorType(state).profile, 'camp');
    state.clock.day++;
    assert.equal(selectDirectorType(state).profile, 'quest');
});

test('尖塔沿用第三层预取，无时段推进也只出一次题；实际宿主召回与未总结记录只含队员经历', async () => {
    const state = makeBaseState();
    state.clock.totalSlots = 20;
    state.camp.intrigue = { hiddenRoles: { m1: 'spy' } };
    state.chronicles = [
        { day: 3, title: '队员发现', overview: '出发前的航线', participants: ['m2'] },
        { day: 3, title: '留守秘闻', overview: '老陶值守', participants: ['m1'] },
        { day: 4, title: '营地暗线', overview: '内鬼身份', participants: ['lead'] },
    ];
    const node = { id: 'f5_0', floor: 5, title: '河边的梯子' };
    state.expeditions.byId.run = { expId: 'run', spire: true, status: 'active', currentFloor: 3,
        destId: 'dock', destName: '码头', squad: ['lead', 'm2'], spireMap: { biome: 'marsh', floors: [[], [], [], [], [node]] },
        prefetch: { targetFloor: 5, targetNodeId: node.id } };
    const queries = [], sent = [], saved = [];
    const secondaryLlm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: {
        zeroLayer: { getSnapshot: () => ({ ok: true, value: { status: 'published' } }) },
        recallZeroLayerChronicles(input) { queries.push(input); return { ok: true, value: { text: '', rows: [] } }; },
        callAI(messages) { sent.push(messages); return JSON.stringify(directorReply()); },
    } });
    const director = createCampEventDirector({ secondaryLlm, random: () => 0, resolveWorldInfo: emptyWorldInfo,
        publish(op) { saved.push(op); return { ok: true }; } });
    await director.advance({ preview: state, config: getConfig() });
    await director.advance({ preview: state, config: getConfig() });
    assert.equal(sent.length, 1, director.getStatus().lastError);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0].participants, ['陈默', '阿九']);
    assert.deepEqual(queries[0].entities, ['陈默', '阿九', '码头', 'marsh']);
    assert.equal(queries[0].query, '码头 第5层 河边的梯子');
    const text = sent[0].map(m => m.content).join('\n');
    assert.match(text, /出发前的航线/);
    assert.match(text, /effects.stamina/);
    assert.doesNotMatch(text, /老陶|留守秘闻|内鬼|暗线|hiddenRoles|旧砖窖避难所/);
    assert.equal(saved[0].op, 'spire-story-spawn');
    assert.equal(saved[0].nodeId, node.id);
    assert.ok(validateOps(saved).ok);
});

test('第 3 天尖塔来电不消耗早期招募，主角返营再命中时才投放招募', async () => {
    const state = makeBaseState(3);
    delete state.survivors.byId.m2;
    state.events.earlyRecruitTriggered = false;
    state.radioCalls = { byId: {}, order: [], seq: 0 };
    state.expeditions.byId.run = { expId: 'run', status: 'active', spire: true, squad: ['lead'], currentFloor: 2 };
    const prompts = [];
    const director = createCampEventDirector({
        resolveWorldInfo: emptyWorldInfo,
        random: () => 0,
        secondaryLlm: { request({ messages }) {
            prompts.push(messages[0].content);
            const raw = directorReply({ speakerId: 'm1', message: '桥上有人招手。' });
            raw.choices[0].effects.persuasionRecruit = { visitor: { name: '余霜', gender: 'fem', description: '短发信使' } };
            return JSON.stringify(raw);
        } },
        publish: op => applyEventSpawnOp(state, op),
    });
    const advance = totalSlots => director.advance({ preview: { ...state, clock: { ...state.clock, totalSlots } } });
    await advance(8);
    await advance(9);
    const call = state.radioCalls.byId[state.radioCalls.order[0]];
    assert.equal(call.context, 'spire');
    assert.doesNotMatch(prompts[0], /persuasionRecruit/);
    assert.equal(call.choices[0].effects.persuasionRecruit, undefined);
    assert.equal(state.events.earlyRecruitTriggered, false);
    state.expeditions.byId.run.status = 'returned';
    await advance(10);
    assert.equal(prompts.length, 2);
    assert.match(prompts[1], /persuasionRecruit/);
    assert.equal(Object.values(state.events.byId)[0].code, 'early_direct_recruit');
    assert.equal(state.events.earlyRecruitTriggered, true);
});

test('任务链只在据点出题，合法名单与校验一致；三次失败不发布', async () => {
    assert.equal(selectDirectorType(makeBaseState(2)).profile, 'camp');
    const state = makeBaseState(3);
    assert.equal(selectDirectorType(state).profile, 'quest');
    state.expeditions.byId.r = { status: 'active', squad: ['m2'] };
    state.survivors.byId.w = { id: 'w', name: '访客', status: 'wild' };
    state.survivors.byId.d = { id: 'd', name: '被拘者', status: 'member' };
    state.camp.intrigue = { detainedIds: ['d'], hiddenRoles: {} };
    const calls = [], saved = [];
    const director = createCampEventDirector({ random: () => 0,
        resolveWorldInfo: emptyWorldInfo,
        secondaryLlm: { request({ messages }) {
            const raw = questReply();
            Object.assign(raw.steps[0], { kind: 'npc_ask', npcId: ['m2', 'w', 'd'][calls.length] });
            calls.push(messages);
            return JSON.stringify(raw);
        } }, publish(op) { saved.push(op); return { ok: true }; },
    });
    const advance = totalSlots => director.advance({ preview: { ...state, clock: { ...state.clock, totalSlots } } });
    await advance(8);
    await advance(9);
    assert.equal(calls.length, 3);
    assert.deepEqual(saved, []);
    assert.match(director.getStatus().lastError, /任务链/);
    const [system, user] = calls[0];
    assert.match(system.content, /expeditionDest/);
    assert.doesNotMatch(system.content, /choices 恰好 3 项/);
    assert.match(user.content, /zoneId：kiln_yard=.*wasteland_gate=/);
    assert.doesNotMatch(user.content, /farm_slope/);
    assert.match(user.content, /问话对象 npcId：m1=老陶\n/);
    assert.doesNotMatch(buildDirectorPromptMessages({ state, radio: true })[0].content, /expeditionDest/);
});

test('任务链：单题失败后重试发布 quest-start，schema 只管形状，重放确定且三个调查类型都能推进', async () => {
    const config = getConfig();
    const initial = [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'quest-replay',
        protagonist: { name: '陈默', occupation: '退役技师' } }];
    const replay = ops => replayJournal([{ turnId: 't1', parentTurnId: null, ordinal: 1,
        input: formatTurnBlock({ batchId: 'quest', ops: [...initial, ...ops] }).block, body: '' }], config);
    const state = replay([]);
    state.clock.day = 5;
    const raw = questReply({ recruitsSurvivor: false });
    raw.steps.splice(1, 0, { ...raw.steps[0], kind: 'npc_ask', npcId: 'm1', markerLabel: '询问值班人' });
    const saved = [];
    let calls = 0;
    const director = createCampEventDirector({ random: () => 0,
        resolveWorldInfo: emptyWorldInfo,
        secondaryLlm: { request: () => JSON.stringify(++calls === 1 ? directorReply() : raw) },
        publish(op) { saved.push(op); return { ok: true }; },
    });
    const advance = totalSlots => director.advance({ config, preview: { ...state, clock: { ...state.clock, totalSlots } } });
    await advance(16);
    await advance(17);
    assert.equal(calls, 2);
    assert.equal(saved.length, 1);
    const [op] = saved;
    assert.equal(op.op, 'quest-start');
    assert.equal(validateOps(saved).ok, true);
    assert.equal(validateOps([{ ...op, expeditionDest: { ...op.expeditionDest, lootTable: [null] } }]).ok, false);
    assert.equal(validateOps([{ ...op, penaltyResources: { food: '负二' } }]).ok, false);
    assert.equal(validateOps([{ ...op, steps: {} }]).ok, false);
    assert.equal(validateOps([{ ...op, deadlineDays: 5 }]).ok, true);
    const first = replay(saved);
    assert.deepEqual(replay(saved).quests, first.quests);
    const questId = first.quests.order[0];
    const quest = first.quests.byId[questId];
    assert.equal(quest.title, raw.title);
    assert.equal(quest.witnessId, 'm1');
    assert.equal(quest.witnessName, state.survivors.byId.m1.name);
    assert.equal(quest.recruitsSurvivor, false);
    assert.equal(quest.expeditionDest.name, raw.expeditionDest.name);
    assert.equal(quest.threatClueOnResolve, raw.threatClueOnResolve);
    assert.equal(quest.deadlineDay, first.clock.day + raw.deadlineDays);
    const ops = [...saved];
    for (const step of quest.steps) {
        const [marker] = listZoneClueMarkers(replay(ops), step.zoneId);
        assert.equal(marker.stepId, step.id);
        ops.push({ v: 1, op: 'quest-step', questId, stepId: marker.stepId });
    }
    assert.equal(replay(ops).quests.byId[questId].status, 'expedition_unlocked');
    const resolved = replay([...ops, { v: 1, op: 'quest-resolve', questId, outcome: 'good' }]);
    assert.deepEqual(Object.keys(resolved.survivors.byId), Object.keys(first.survivors.byId));
    assert.equal(resolved.quests.byId[questId].status, 'resolved_good');
    assert.equal(resolved.camp.morale, first.camp.morale + raw.rewardResources.morale);
    assert.equal(replay([...ops, { v: 1, op: 'quest-resolve', questId, outcome: 'grim' }]).camp.morale,
        first.camp.morale + raw.penaltyResources.morale);
});
