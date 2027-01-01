import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { applyAction, createBattle, legalActions, replayBattle } from '../src/combat/engine.js';
import { chooseSkillIntent } from '../src/combat/policy.js';
import { fixedPoolsFor } from '../src/combat/fixed-cards/index.js';
import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { createCombatPanelController } from '../src/visual/igs-ui/combat-panel.js';

const scores = (n) => ({ str: n, dex: n, con: n, int: n, wis: n, cha: n });
const mate = { id: 'a', name: '小林', status: 'member', abilities: scores(10) };
const base = {
    combatId: 'npc-tactics', allies: [mate], enemyThreat: 24,
    protagonist: { name: '阿光', occupation: '拾荒木工', wounds: ['旧伤', '旧伤', '旧伤'] },
    tacticalBag: { gun: 1, ammo: 1, grenade: 1, bandage: 1 },
};
const setupFor = (options = {}) => buildSurvivalCombatSetup({ ...base, ...options }).setup;
function checked(result) {
    assert.equal(result.ok, true, JSON.stringify(result.error));
    return result.state;
}
const battle = (options, seed = 1) => checked(createBattle(setupFor(options), seed));
const order = (state, value) => checked(applyAction(state, { type: 'ally-order', order: value }));
const role = (state) => state.units.surv_a.skills.find((s) => s.id === state.intents.surv_a.skillId).role;
const count = (state, itemId) => state.items.list.find((it) => it.itemId === itemId).count;
function turn(state, value) {
    const result = applyAction(order(state, value), { type: 'end-turn' });
    checked(result);
    return result;
}

test('同一组判定值下指令提高目标动作占比但不强制执行，濒死可临机救护，省弹严格禁耗', () => {
    const state = battle();
    const npc = state.units.surv_a;
    const at = (allyOrder, roll) => {
        const { skillId } = chooseSkillIntent({ ...state, allyOrder }, npc.id, roll);
        return npc.skills.find(s => s.id === skillId).role;
    };
    const rolls = Array.from({ length: 200 }, (_, i) => (i + 0.5) / 200);
    for (const [command, roles] of Object.entries({
        offense: ['basic-attack', 'firearm'], defend: ['basic-defend'], heal: ['heal-item'], throw: ['throw'],
    })) {
        const hits = order => rolls.filter(r => roles.includes(at(order, r))).length;
        assert.ok(hits(command) >= hits('balanced') + 25, command);
        assert.ok(hits(command) < rolls.length, command);
    }
    assert.equal(at('offense', 0.6), 'firearm');
    state.units.hero.maxHp = 100;
    state.units.hero.hp = 35;
    assert.equal(at('offense', 0.6), 'heal-item');
    assert.deepEqual(new Set(rolls.map(r => at('conserve', r))), new Set(['basic-attack', 'basic-defend']));
});

test('相同战况下，专长被动增加对应动作的判定区间', () => {
    const state = battle();
    const npc = state.units.surv_a;
    const rolls = Array.from({ length: 100 }, (_, i) => i / 100);
    for (const [key, expected] of Object.entries({ healMult: 'heal-item', firearmMult: 'firearm', throwMult: 'throw', defendMult: 'basic-defend' })) {
        const hits = () => rolls.filter(roll => {
            const intent = chooseSkillIntent(state, npc.id, roll);
            return npc.skills.find(s => s.id === intent.skillId).role === expected;
        }).length;
        const before = hits();
        npc.tacticalPassives[key] = 1.5;
        assert.ok(hits() > before, key);
        npc.tacticalPassives[key] = 1;
    }
});

test('每名队友每轮一次；指令立即刷新，不重抽、不消耗随机数，次轮归均衡', () => {
    const state = battle({ allies: [{ ...mate, abilities: scores(20) }] });
    const npc = state.units.surv_a;
    assert.equal(npc.actions, 1);
    assert.deepEqual(new Set(npc.skills.map((s) => s.role)), new Set(['basic-attack', 'basic-defend', 'firearm', 'throw', 'heal-item']));
    assert.deepEqual(npc.skills.filter((s) => !s.consumesItem).map((s) => s.name), ['普通攻击', '掩护防御']);
    assert.equal(legalActions(state).filter((a) => a.type === 'ally-order').length, 6);
    assert.equal(applyAction(state, { type: 'ally-order', order: 'bad' }).ok, false);
    let next = state;
    for (const command of ['offense', 'defend', 'heal', 'throw']) {
        next = order(next, command);
        assert.deepEqual(next.intents.surv_a, chooseSkillIntent({ ...state, allyOrder: command }, npc.id, npc.orderRoll));
        assert.equal(next.rng, state.rng);
        assert.equal(next.turn, state.turn);
        assert.equal(next.units.hero.energy, state.units.hero.energy);
        assert.deepEqual(next.piles.hero, state.piles.hero);
    }
    assert.notEqual(role(order(battle({ protagonist: { name: '主角' } }), 'heal')), 'heal-item');
    for (let i = 0; i < 2; i++) {
        const result = turn(next, 'conserve');
        const actions = result.events.filter((e) => e.type === 'skill' && e.unitId === npc.id);
        assert.equal(actions.length, 1);
        assert.ok(['普通攻击', '掩护防御'].includes(actions[0].name));
        next = result.state;
        assert.equal(next.allyOrder, 'balanced');
        assert.deepEqual(next.items, state.items);
        assert.deepEqual(next.consumedSupplies, {});
    }
});

for (const [command, itemId] of [['offense', 'ammo'], ['throw', 'grenade'], ['throw', 'flashbang'], ['heal', 'bandage'], ['heal', 'meds'], ['heal', 'stim']]) {
    test(`两人计划用同一份 ${itemId}：只扣一次，后出手者回退基础动作`, () => {
        const state = battle({ allies: [mate, { ...mate, id: 'b', name: '小王' }], tacticalBag: { [itemId]: 1 } }, 6);
        const planned = order(state, command);
        for (const id of ['surv_a', 'surv_b']) {
            assert.equal(planned.units[id].skills.find(s => s.id === planned.intents[id].skillId).consumesItem, itemId);
        }
        const result = turn(state, command);
        assert.equal(count(state, itemId), 1);
        assert.equal(count(result.state, itemId), 0);
        assert.deepEqual(result.state.consumedSupplies, { [itemId]: 1 });
        const actions = result.events.filter((e) => e.type === 'skill' && e.unitId.startsWith('surv_'));
        assert.equal(actions.length, 2);
        assert.ok(['普通攻击', '掩护防御'].includes(actions[1].name));
        assert.match(role(order(result.state, command)), /^basic-/);
    });
}

test('职业和六维倍率实际参与伤害、防御和最低血线救护', () => {
    for (const [command, type, seed] of [['heal', 'heal', 2], ['offense', 'damage', 11], ['throw', 'damage', 3], ['defend', 'block', 0]]) {
        const normal = battle({}, seed);
        const expert = battle({ allies: [{ ...mate, roleTitle: '战地医护', abilities: scores(18) }] }, seed);
        assert.equal(expert.units.surv_a.tacticalPassives.healMult, 1.5);
        assert.equal(role(order(normal, command)), role(order(expert, command)));
        const effect = (state) => turn(state, command).events.find((e) => e.type === type && e.source?.kind === 'skill' && e.source.unitId === 'surv_a');
        assert.ok(effect(expert).amount > effect(normal).amount, command);
        if (type === 'heal' || type === 'block') assert.equal(effect(expert).target, 'hero');
    }
});

test('工兵可触发省弹，固定种子可重放命中及未命中分支', () => {
    const setup = setupFor({ allies: [{ ...mate, roleTitle: '退役工兵' }] });
    assert.equal(setup.units[1].tacticalPassives.ammoSaveChance, 0.25);
    const actions = [{ type: 'ally-order', order: 'offense' }, { type: 'end-turn' }];
    const counts = new Set();
    for (let seed = 0; seed < 32 && counts.size < 2; seed++) {
        const result = replayBattle(setup, seed, actions);
        const state = checked(result);
        if (!result.events.some(e => e.type === 'ammo-saved' || (e.type === 'supply-consumed' && e.itemId === 'ammo'))) continue;
        const left = count(state, 'ammo');
        counts.add(left);
        assert.equal(state.consumedSupplies.ammo || 0, 1 - left);
        assert.deepEqual(checked(replayBattle(setup, seed, actions)), state);
    }
    assert.equal(counts.size, 2);
});

test('手动与队友共用消耗品库存，撤退战报也回传实耗；枪械本身不能消耗', async () => {
    const session = createSurvivalCombatSession({ ...base, seedKey: 'shared0', tacticalSupplies: { gun: 1, ammo: 1, grenade: 2 } });
    assert.ok(session.start().ok);
    assert.equal(session.act({ type: 'item', itemId: 'gun' }).ok, false);
    assert.ok(session.act({ type: 'item', itemId: 'grenade' }).ok);
    assert.ok(session.act({ type: 'ally-order', order: 'throw' }).ok);
    assert.ok(session.act({ type: 'end-turn' }).ok);
    assert.equal(count(session.state().battle, 'grenade'), 0);
    assert.ok(session.act({ type: 'escape' }).ok);
    const result = await session.finish();
    assert.deepEqual(result.reportOp.consumedSupplies, { grenade: 2 });
    assert.deepEqual(result.reportOp.used, [{ itemId: 'grenade', amount: 2 }]);
    session.dispose();
});

test('同类携行品与营地道具分别结算，急救包不重复装填或扣减', async t => {
    const session = createSurvivalCombatSession({
        combatId: 'mixed', enemyThreat: 24, supplies: { meds: 1, grenade: 1 },
        tacticalBag: { frag_grenade: 1 }, medsAvailable: 1,
    });
    t.after(() => session.dispose());
    assert.ok(session.start().ok);
    assert.ok(!session.state().battle.items.list.some(it => it.itemId === 'meds'));
    assert.ok(session.act({ type: 'item', itemId: 'grenade' }).ok);
    assert.ok(session.act({ type: 'item', itemId: 'craft_frag_grenade' }).ok);
    assert.ok(session.act({ type: 'item', itemId: 'camp_medkit', targetId: 'hero' }).ok);
    assert.ok(session.act({ type: 'escape' }).ok);
    const { reportOp } = await session.finish();
    assert.deepEqual(reportOp.consumedSupplies, { grenade: 2, meds: 1 });
    assert.deepEqual(reportOp.used, [
        { resource: 'medicine', amount: 1 },
        { resource: 'craft_frag_grenade', amount: 1 },
        { itemId: 'grenade', amount: 1 },
    ]);
});

test('无账本时生存出身与其他 IGS 职业均有 20 张模板牌、双造牌池、职业被动和六维策略', () => {
    for (const [occupation, archetype] of Object.entries({
        退役工兵: 'guardian', 战地医护: 'priest', 荒原斥候: 'ranger', 拾荒木工: 'warrior',
        刺客: 'assassin', 法师: 'mage', 召唤师: 'summoner', 乐师: 'bard',
    })) {
        const setup = setupFor({ protagonist: { occupation, abilities: scores(13) } });
        const hero = setup.units[0];
        assert.equal(hero.deck.length, 20);
        assert.ok(hero.deck.every((id) => hero.catalog[id]?.upgradeModel));
        assert.ok(hero.passives.some((p) => p.source === 'class'));
        assert.deepEqual(hero.pools, fixedPoolsFor(archetype));
        const state = checked(createBattle(setup, 1));
        assert.equal(state.units.hero.attributePolicy.role, archetype);
        assert.deepEqual(state.units.hero.attributePolicy.scores, scores(13));
        assert.ok(state.pools.hero.class && state.pools.hero.general);
    }
});

test('非生存技能队友保留原有双动与意图，不能下达战术指令', () => {
    const attack = { id: 'hit', intent: 'attack', name: '挥砍', effects: [{ op: 'damage', amount: 1, target: 'enemy' }] };
    const setup = { controlledId: 'hero', units: [
        { id: 'hero', side: 'ally', kind: 'deck', maxHp: 50, deck: ['hit'], catalog: { hit: { ...attack, cost: 1, type: 'attack' } } },
        { id: 'mate', side: 'ally', kind:'skill', actions: 2, maxHp: 40, skills: [attack] },
        { id: 'foe', side: 'enemy', kind: 'skill', maxHp: 80, skills: [attack] },
    ] };
    const state = checked(createBattle(setup, 1));
    assert.ok(!('allyOrder' in state) && !('consumedSupplies' in state));
    assert.equal(legalActions(state).some((a) => a.type === 'ally-order'), false);
    assert.equal(applyAction(state, { type: 'ally-order', order: 'throw' }).ok, false);
    for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
        assert.deepEqual(chooseSkillIntent(state, 'mate', roll), { skillId: 'hit', targetId: 'foe' });
    }
    const result = applyAction(state, { type: 'end-turn' });
    assert.equal(result.events.filter((e) => e.type === 'skill' && e.unitId === 'mate').length, 2);
});

test('生存策略每轮只弹一次，演出时隐藏，上轮高亮不改变引擎默认值；无队友不弹', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    const host = createSurvivalCombatHost({ global: dom.window });
    t.after(() => { host.destroy(); dom.window.close(); });
    const { session, controller } = await host.open({ ...base, autoStart: true });
    const doc = dom.window.document;
    const dialog = () => doc.querySelector('.igs-ally-orders[role="dialog"]:not([hidden])');
    assert.equal(dialog().querySelector('strong').textContent, '选择本轮策略');
    assert.deepEqual([...dialog().querySelectorAll('button')].map(b => b.textContent), ['均衡', '进攻', '防守', '治疗', '投掷', '省弹']);
    for (const [turn, highlighted] of [[1, 'balanced'], [2, 'offense']]) {
        assert.equal(session.state().battle.turn, turn);
        assert.equal(session.state().battle.allyOrder, 'balanced');
        assert.equal(dialog().querySelector('[aria-pressed="true"]').dataset.combatId, highlighted);
        const hand = doc.querySelector('.igs-combat-hand');
        assert.ok(hand);
        assert.equal(hand.closest('.igs-combat-foot').inert, true);
        dialog().querySelector('[data-combat-id="offense"]').click();
        const state = session.state().battle;
        assert.equal(state.allyOrder, 'offense');
        assert.deepEqual(session.state().record.actions.at(-1), { type: 'ally-order', order: 'offense' });
        assert.equal(dialog(), null);
        const { name } = state.units.surv_a.skills.find(s => s.id === state.intents.surv_a.skillId);
        assert.equal(doc.querySelector('.igs-ally-plan').textContent, name);
        assert.equal(doc.querySelector('.igs-combat-hand'), hand);
        assert.equal(hand.closest('.igs-combat-foot').inert, false);
        controller.refresh();
        assert.equal(dialog(), null);
        if (turn === 1) {
            const ended = controller.invoke('end-turn');
            assert.ok(ended.events.some(e => e.type === 'act' && e.side === 'enemy'));
            assert.ok(doc.querySelector('[data-igs-combat-auto]'));
            assert.equal(dialog(), null);
            t.mock.timers.tick(10000);
            assert.equal(doc.querySelector('[data-igs-combat-auto]'), null);
        }
    }
    await host.open({ ...base, autoStart: true });
    const balanced = dialog().querySelector('[aria-pressed="true"]');
    assert.equal(balanced.dataset.combatId, 'balanced');
    balanced.click();
    assert.deepEqual(host.getSession().state().record.actions, [{ type: 'ally-order', order: 'balanced' }]);
    assert.equal(dialog(), null);
    await host.open({ autoStart: true });
    assert.equal(doc.querySelector('.igs-ally-orders'), null);
});

test('普通 IGS 宿主沿用常驻指令条，仍可连续换令', t => {
    const dom = new JSDOM('<div id="igs-overlay"></div>');
    const doc = dom.window.document;
    const session = createSurvivalCombatSession(base);
    const panel = createCombatPanelController(doc, { getSession: () => session, reducedMotion: () => true });
    t.after(() => { panel.close(); session.dispose(); dom.window.close(); });
    assert.ok(session.start().ok);
    assert.ok(panel.open(doc.querySelector('#igs-overlay')).ok);
    const bar = doc.querySelector('.igs-ally-orders[role="group"]');
    assert.equal(bar.textContent, '均衡 · 进攻 · 防守 · 治疗 · 投掷 · 省弹');
    for (const command of ['offense', 'defend']) {
        const button = bar.querySelector(`[data-combat-id="${command}"]`);
        button.click();
        assert.equal(session.state().battle.allyOrder, command);
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        assert.ok(bar.isConnected);
    }
});
