import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildDirectorPromptMessages,
    buildEventSpawnOp,
    createCampEventDirector,
    evaluateDirectorEventPreconditions,
    extractDirectorJson,
    sanitizeDirectorEvent,
} from '../src/survival/camp-event-director.js';
import { getEventBehaviorSpec } from '../src/survival/camp-npc-autonomy.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOps } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';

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
    const c2 = clean.choices[1];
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

test('3. 静默预生成节流、作用域持久化、切分支隔离与一键开关', async () => {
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
                        ],
                    },
                    {
                        kind: 'urgent',
                        badgeLabel: '西墙渗灰',
                        title: `风沙压棚#${callCount}`,
                        memoryHook: '近期风沙',
                        storyLead: '老陶在工棚边大喊风沙把棚顶压弯了半寸，不立刻补撑恐怕要砸坏刚收好的干柴。',
                        summary: '强风沙压弯工棚铁皮顶。',
                        npcName: '老陶',
                        choices: [
                            { id: 'c1', label: '加固横梁', desc: '耗木材+2保住工棚', outcomeText: '两人合力顶起木梁，工棚纹丝不动。', cost: { wood: 2 }, effects: { morale: 3, favorDelta: 4 } },
                            { id: 'c2', label: '紧急抢搬干柴', desc: '零消耗先挪物资', outcomeText: '虽然顶棚塌了角，但干柴和工具全保住了。', cost: {}, effects: { scrap: 1 } },
                        ],
                    },
                ],
            });
        },
    } });

    const state = makeBaseState(6);
    const director = createCampEventDirector({
        secondaryLlm: mockLlm,
        storage,
        getScopeKey: () => scope,
        cooldownDays: 2,
        minPoolSize: 2,
    });

    // 首次静默预生成 -> 入池 2 条
    const r1 = await director.maybePrefetch({ state });
    assert.equal(r1.ok, true);
    assert.equal(r1.added.length, 2);
    assert.equal(callCount, 1);

    // 池已满 2 条 -> 跳过不调 AI
    const r2 = await director.maybePrefetch({ state });
    assert.equal(r2.skipped, true);
    assert.equal(r2.reason, 'pool-sufficient');
    assert.equal(callCount, 1);

    // 消费 1 条后同日再试 -> 冷却跳过（省 token）
    const picked1 = director.consumeReadyEvent(state);
    assert.ok(picked1 && picked1.title === '短波复现#1');
    const r3 = await director.maybePrefetch({ state });
    assert.equal(r3.skipped, true);
    assert.equal(r3.reason, 'cooldown');
    assert.equal(callCount, 1);

    // 模拟刷新页面：重新初始化应恢复剩余 1 条事件
    const directorReloaded = createCampEventDirector({
        secondaryLlm: mockLlm,
        storage,
        getScopeKey: () => scope,
        cooldownDays: 2,
        minPoolSize: 2,
    });
    assert.equal(directorReloaded.getStatus(state).readyCount, 1);

    // 推进 2 天后（Day 8）自动允许再次静默补货
    state.clock.day = 8;
    const r4 = await directorReloaded.maybePrefetch({ state });
    assert.equal(r4.ok, true);
    assert.equal(callCount, 2);

    // 切换分支作用域 -> 缓冲池严格隔离
    scope = 'sess_1|branch_alt';
    assert.equal(directorReloaded.getStatus(state).poolCount, 0);

    // 关闭开关 -> 跳过一切调用
    directorReloaded.setEnabled(false);
    const r5 = await directorReloaded.maybePrefetch({ state });
    assert.equal(r5.skipped, true);
    assert.equal(r5.reason, 'disabled');
});

test('4. event-spawn op 确定性重放、替换同日静态事件，并经 event-resolve 写回 outcomeText 纪要', () => {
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
                { v: 1, op: 'clock', advance: 4, reason: '跨入第2天' }, // 第2天会保底随出 1 个静态事件
                spawnOp, // 应干净替换同日未触碰静态事件
            ],
        }).block,
        body: '第二天清晨到来。',
    };
    const replayed = replayJournal([t1], cfg, { sessionId: 'sess-dir' });
    const activeDay2 = Object.values(replayed.events.byId).filter((e) => e.status === 'active');
    assert.equal(activeDay2.length, 1, 'AI 动态事件应替代同日未触碰静态事件，不出现双气泡堆叠');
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
    const msgs = buildDirectorPromptMessages({ state: makeBaseState(6), config: getConfig(), count: 2 });
    assert.equal(msgs.length, 2);
    assert.ok(msgs[1].content.includes('老陶') && msgs[1].content.includes('阿九'));
});
