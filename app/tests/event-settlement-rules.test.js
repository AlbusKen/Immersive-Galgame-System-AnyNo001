import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeQuestSpec, settlementRules, validateEventSettlements } from '../src/survival/event-settlement-rules.js';
import { questReply } from './survival-director-fixture.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';

const allowed = { participants: ['m1', 'm2'], itemCatalog: ['rope', 'smoke_bomb'] };
const spire = { ...allowed, profile: 'spire' };
const one = (raw, context = allowed) => validateEventSettlements([raw], context)?.[0] ?? null;

test('规则分段快照：基础与尖塔字段的含义、边界、示例', () => {
    const camp = settlementRules('camp').text;
    const tower = settlementRules('spire').text;
    assert.equal(camp, `每项为 {"cost":{},"effects":{}}，可另带 check。只写实际发生的字段，零变化省略。多个选项至少一项零消耗。
资源键限可用资源与以下名单的交集：food/water/wood/scrap/medicine/power/fuel/ration/alloy/component/chemical/core_cell/scrip。
cost：支付资源，最多 2 种，每种整数 0～6，无消耗用 {}。例：{"wood":2}
effects.resources：资源增减，最多 3 种，每种整数 -5～8。例：{"food":2,"water":-1}
effects.morale：营地士气变化，整数 -6～8。例：2
effects.favorDelta：参与角色好感变化，整数 -10～12。例：3
effects.allMemberFavorDelta：全员好感变化，整数 -4～6。例：-1
effects.raidWeaken：削弱来袭强度，整数 0～5。例：1
effects.favorTarget：好感对象，只能填参与角色 ID，仅一人时可省略。例："m1"
effects.craftItem：战术道具一件，限物品目录内的 frag_grenade/caltrops/stim_shot/smoke_bomb。例："smoke_bomb"
effects.item：获得道具一件，只能填物品目录中的 ID。例："bandage"
effects.injury：受伤，target 为参与角色 ID，level 限 轻伤/重伤。例：{"target":"m1","level":"轻伤"}
check：属性检定，stat 限 str/dex/con/int/wis/cha，dc 为难度整数 10～15。例：{"stat":"wis","dc":12}
check.grantsThreatClue：成功是否获得来袭线索，布尔值。例：true
check.clueText：线索文案，最多 96 字。例："北边有车辙"
check.failOutcomeText：失败结果文案，最多 160 字。例："线索中断"
check.failEffects.resources：失败资源变化，最多 2 种，每种整数 -4～2。例：{"wood":-1}
check.failEffects.morale：失败士气变化，整数 -4～2。例：-1`);
    assert.equal(tower, `${camp}
effects.stamina：体力代价，整数 6～14。例：7
effects.points：情报积分，整数 10～25。例：15
effects.hp：生命代价百分比，限 5/6/8/9。例：5
effects.bagItems：收入行囊的物品 ID 数组，每件限物品目录。例：["bandage"]
effects.reward：卡牌或装备奖励槽，限 card/weapon/armor/accessory。例："card"
effects.rarity：卡牌或装备奖励档位，仅随 reward，限 rare。例："rare"`);
});

test('资源、代价：只留合法整数、名单交集和规定种数，不篡改输入', () => {
    const raw = { cost: { wood: 6, fake: 1, water: -1, food: 7, meds: 1, power: 2 },
        effects: { resources: { fake: 1, wood: 8, water: -5, power: 3, food: 1 } } };
    assert.deepEqual(one(raw), { cost: { wood: 6, medicine: 1 }, effects: { resources: { wood: 8, water: -5, power: 3 } } });
    assert.deepEqual(one(raw, { resources: ['water'] }), { cost: {}, effects: { resources: { water: -5 } } });
    for (const value of [9, -6, 1.5, true, '2', null]) assert.equal(one({ effects: { resources: { wood: value } } }), null);
    assert.equal(raw.cost.food, 7);
});

test('士气、好感、全员、来袭和尖塔数值上下界，越界或非法类型直接丢弃', () => {
    for (const [key, min, max] of [['morale', -6, 8], ['favorDelta', -10, 12], ['allMemberFavorDelta', -4, 6],
        ['raidWeaken', 0, 5], ['stamina', 6, 14], ['points', 10, 25]]) {
        for (const value of [min || 1, max, min - 1, max + 1, '1', 1.2]) {
            const effects = { [key]: value, favorTarget: 'm1', item: 'rope' };
            const valid = Number.isInteger(value) && value >= min && value <= max;
            assert.equal(one({ effects }, spire).effects[key], valid ? value : undefined, `${key} ${value}`);
        }
    }
});

test('只有参与者可成为好感或伤势对象；目录白名单、非法字段、整项失败', () => {
    const effects = { favorTarget: 'm1', favorDelta: 2, craftItem: 'smoke_bomb', item: 'rope', injury: { target: 'm2', level: '重伤' } };
    assert.deepEqual(one({ effects: { ...effects, cheat: true } }).effects, effects);
    assert.deepEqual(one({ effects: { favorDelta: 2 } }, { participants: ['m2'] }).effects, { favorTarget: 'm2', favorDelta: 2 });
    for (const invalid of [{ favorDelta: 2 }, { favorTarget: 'm3', favorDelta: 2 }, { item: 'fake' }, { craftItem: 'caltrops' },
        { craftItem: 'rope' }, { injury: { target: 'm3', level: '重伤' } }, { injury: { target: 'm1', level: '恢复' } }, { hack: true }]) {
        assert.equal(validateEventSettlements([{ effects }, { effects: invalid }], allowed), null);
    }
    for (const raw of [null, [], {}, { cost: {}, effects: {} }]) assert.equal(one(raw), null);
});

test('检定不猜属性或难度；线索与失败效果独立清洗', () => {
    const check = { stat: 'dex', dc: 15, grantsThreatClue: true, clueText: '车辙', failOutcomeText: '滑倒',
        failEffects: { morale: -4, resources: { food: -4, water: 2 } } };
    assert.deepEqual(one({ check }).check, check);
    for (const invalid of [{ stat: 'bad' }, { dc: 9 }, { dc: 16 }, { dc: '12' }]) assert.equal(one({ check: { ...check, ...invalid } }), null);
    assert.deepEqual(one({ check: { stat: 'wis', dc: 10, grantsThreatClue: 'yes', clueText: 'x'.repeat(97),
        failOutcomeText: 'x'.repeat(161), failEffects: { morale: 3, resources: { wood: -5, food: 3 } } } }).check,
    { stat: 'wis', dc: 10, failEffects: {} });
});

test('尖塔扩展字段只在尖塔生效，物品与奖励档位受限', () => {
    const effects = { hp: 9, stamina: 14, bagItems: ['rope'], points: 25, reward: 'weapon', rarity: 'rare' };
    assert.equal(one({ effects }), null);
    assert.deepEqual(one({ effects: { ...effects, bagItems: ['rope', 'bad'] } }, spire).effects, effects);
    assert.deepEqual(one({ effects: { reward: 'card', rarity: 'mythic' } }, spire).effects, { reward: 'card' });
    for (const invalid of [{ hp: 101 }, { hp: -5 }, { reward: 'fake' }, { rarity: 'rare' }, { bagItems: ['bad'] }, { bagItems: 'rope' }]) {
        assert.equal(one({ effects: invalid }, spire), null);
    }
});

test('一组抉择至少一项免费，已有免费项不改；结局单项不免代价', () => {
    const first = { cost: { food: 3 }, effects: { morale: 2 } };
    const second = { cost: { wood: 2 }, effects: { stamina: 6, hp: 5, points: 10 } };
    assert.deepEqual(validateEventSettlements([first, second], spire), [first, { cost: {}, effects: { points: 10 } }]);
    const free = { cost: {}, effects: { morale: 1 } };
    assert.deepEqual(validateEventSettlements([free, second], spire), [free, second]);
    assert.deepEqual(one(second, spire), second);
});

test('重放：只记正文所得和伤势，不提前兑现预写结果；普通回合仍走原额度', () => {
    const cfg = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
    const { block } = formatTurnBlock({ batchId: 'event_d1', ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard',
        seed: 'settlement', protagonist: { name: '林野', occupation: '工兵' } }], brief: '' });
    const replay = body => replayJournal([{ turnId: 't1', parentTurnId: null, ordinal: 1, input: block, body }], cfg);
    const base = replay('');
    const body = '[surv:res|木材|+3][surv:res|food|+9][surv:morale|+2][surv:injury|主角|轻伤|擦伤]'
        + '[igs-fx:item|获得|铁牌|残缺|宝物|稀有][surv:event-choices|水箱|修补|settle::修补::检查::完成::口粮+4]';
    const state = replay(body);
    assert.equal(state.camp.resources.wood, base.camp.resources.wood + 3);
    assert.equal(state.camp.resources.food, base.camp.resources.food + 9);
    assert.equal(state.camp.morale, base.camp.morale + 2);
    assert.ok(state.survivors.byId.lead.injury >= 22);
    assert.equal(state.protagonist.bagItems.at(-1).name, '铁牌');
    assert.equal(replay('[surv:res|food|+9]').camp.resources.food, base.camp.resources.food + 9);
    const capped = replay('[surv:res|food|+20][surv:morale|+10][surv:event-resolve|gate|收尾]');
    assert.equal(capped.camp.resources.food, base.camp.resources.food + 15);
    assert.equal(capped.camp.morale, base.camp.morale + 10);
});

test('重放：事件正文不能给未在场的已有成员增加好感', () => {
    const cfg = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
    const { block } = formatTurnBlock({ batchId: 'event_favor', ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard',
        seed: 'settlement', protagonist: { name: '林野', occupation: '工兵' } }], brief: '' });
    const favor = body => replayJournal([{ turnId: 't1', parentTurnId: null, ordinal: 1, input: block, body }], cfg)
        .survivors.byId.m1.dims.好感;
    const tag = '[surv:favor|m1|+2|帮忙]';
    assert.equal(favor(tag), favor('') + 2);
    assert.equal(favor(`${tag}[surv:event-choices|水箱|修补|settle::修补::检查::完成]`), favor(''));
});

const questLists = {
    zones: [{ id: 'kiln_yard' }, { id: 'wasteland_gate' }], members: [{ id: 'm1', name: '老陶' }],
    resources: ['food', 'water', 'meds'],
};

test('任务链：只留解锁区、在营问话人、敌人目录、掉落与基础资源规则允许的内容', () => {
    const raw = questReply({ rewardResources: { food: 100, meds: 2, gold: 5, morale: 99 },
        penaltyResources: { scrap: -1, bad: -2, water: -9, morale: -7 } });
    const ask = { ...raw.steps[0], kind: 'npc_ask', npcId: 'm1', npcName: '假名' };
    raw.steps = [{ ...ask, npcId: 'away' }, ask, { ...raw.steps[0], zoneId: 'locked' }, raw.steps[1]];
    raw.expeditionDest.enemyPool.push('杜撰敌人');
    const loot = raw.expeditionDest.lootTable[0];
    raw.expeditionDest.lootTable.push({ ...loot, resource: 'gold' }, { ...loot, resource: 'scrap' },
        { ...loot, min: 5 }, { ...loot, max: 13 }, { ...loot, weight: 0 });
    const spec = sanitizeQuestSpec(raw, questLists);
    assert.deepEqual(spec.steps.map(s => s.kind), ['npc_ask', 'expedition_rescue']);
    assert.equal(spec.steps[0].npcId, 'm1');
    assert.equal(spec.steps[0].npcName, '老陶');
    assert.deepEqual(spec.expeditionDest.enemyPool, ['流窜土枪手']);
    assert.deepEqual(spec.expeditionDest.lootTable, [loot]);
    assert.deepEqual(spec.rewardResources, { food: 8, meds: 2, morale: 8 });
    assert.deepEqual(spec.penaltyResources, { water: -5, morale: -6 });
    assert.match(settlementRules('quest').text, /流窜土枪手/);
    assert.doesNotMatch(settlementRules('camp').text, /expeditionDest/);
});

test('任务链：非法必需项、有效步骤不足或超过四步、掉落或奖惩全无效均整项失败', () => {
    const { steps, expeditionDest: dest } = questReply();
    for (const invalid of [
        { title: '' }, { summary: '' }, { deadlineDays: 0 }, { deadlineDays: 5 }, { recruitsSurvivor: 'true' },
        { threatClueOnResolve: '' }, { steps: [...steps, ...steps, steps[0]] },
        { steps: [steps[0], { ...steps[1], kind: 'unknown' }] },
        { steps: [steps[0], { ...steps[1], kind: 'npc_ask', npcId: 'away' }] },
        { rewardResources: { gold: 10 } }, { penaltyResources: {} },
        ...[{ enemyPool: ['假敌人'] }, { lootTable: [] }, { travelSlots: 12 }, { danger: '超高' }]
            .map(fields => ({ expeditionDest: { ...dest, ...fields } })),
    ]) assert.equal(sanitizeQuestSpec(questReply(invalid), questLists), null, JSON.stringify(invalid));
    for (const deadlineDays of [1, 4]) {
        const spec = sanitizeQuestSpec(questReply({ deadlineDays, steps: [...steps, ...steps] }), questLists);
        assert.equal(spec.steps.length, 4);
        assert.equal(spec.deadlineDays, deadlineDays);
    }
});
