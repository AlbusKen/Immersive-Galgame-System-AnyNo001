import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { buildCombatBridgePayload } from '../src/survival/camp-arsenal.js';
import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';

const config = buildSampleSurvivalConfig();
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'loadout' };
function turn(ordinal, ops, body = '') {
    const block = formatTurnBlock({ batchId: `loadout-${ordinal}`, ops });
    assert.ok(block.ok);
    return { ordinal, turnId: `t${ordinal}`, parentTurnId: ordinal > 1 ? `t${ordinal - 1}` : null, input: block.block, body };
}
const battle = { combatId: 'gate-defense', enemyThreat: 24, kind: 'raid' };
function startBattle(t, state, heroLedgerView) {
    const combatBridge = buildCombatBridgePayload(state.camp, { customRegistry: state.customRegistry });
    const session = createSurvivalCombatSession({ ...battle, combatBridge, heroLedgerView });
    t.after(() => session.dispose());
    const result = session.start();
    assert.ok(result.ok, JSON.stringify(result.error));
    const { battle: b } = session.state();
    const { hand, draw, discard } = b.piles.hero;
    return { catalog: b.catalog.hero, ids: [...hand, ...draw, ...discard].map(key => b.cards[key].cardId) };
}

test('剧情战术蓝图从结案、选择到真实开战：初始套组与账本卡组均装入一张有效牌', t => {
    const eventId = 'gate';
    const history = [turn(1, [start, { v: 1, op: 'event-spawn', eventId, day: 1, kind: 'urgent',
        title: '防线', badgeLabel: '防线', summary: '保卫防线', choices: [{ id: 'end', label: '结束' }] },
        { v: 1, op: 'event-afterword', eventId }], '[surv:event-resolve|gate|取得战术手册|蓝图:战术卡]')];
    const before = replayJournal(history, config);
    const first = before.events.byId.gate.blueprintOffer.candidates[0];
    assert.equal(first.id, 'card:strike_1');
    const state = replayJournal([...history, turn(2, [{ v: 1, op: 'event-blueprint-pick', eventId, candidateId: first.id }])], config);
    assert.deepEqual(state.rejectedOps, []);
    const hero = buildSurvivalCombatSetup(battle).setup.units.find(u => u.id === 'hero');
    const ledger = { id: 'lead', kind: 'deck-character', level: 1, classProfile: { archetype: 'warrior' },
        attributes: { proficiency: 2, scores: { str: 12, dex: 12, con: 12, int: 12, wis: 12, cha: 12 } }, hpMax: 80, profile: { base: { speed: 100 } },
        catalog: hero.catalog, deckEntries: hero.deck.slice(0, 16).map(cardId => ({ cardId })) };
    for (const view of [null, ledger]) {
        const original = startBattle(t, before, view);
        assert.equal(original.ids.length, view ? 16 : hero.deck.length);
        const { catalog, ids } = startBattle(t, state, view);
        const card = catalog[first.blueprintId];
        assert.equal(ids.length, original.ids.length + 1);
        assert.equal(ids.filter(id => id === first.blueprintId).length, 1);
        assert.equal(card.cost, 1);
        assert.equal(card.rarity, 'common');
        assert.deepEqual(card.effects, [{ op: 'damage', amount: 11, target: 'enemy' }]);
    }
});

test('自创战术蓝图按编译值装填，两桶不重复；移除、锁定和空效果不入组', t => {
    const id = 'cc_defend';
    const draft = { id, kind: 'custom_tactical_card', name: '反击', effects: [{ op: 'damage', amount: 99 }],
        atoms: [{ id: 'battle_card_inject', copies: 2, cardName: '反击' }, { id: 'combat_stat_buff', stat: 'def', amount: 1 }] };
    const history = [turn(1, [start, { v: 1, op: 'custom-blueprint-register', draft }])];
    const state = replayJournal(history, config);
    const spec = state.customRegistry.byId[id].cardSpec;
    const { catalog, ids } = startBattle(t, state);
    assert.equal(ids.filter(key => key === id).length, 2);
    assert.equal(catalog[id].cost, spec.energyCost);
    assert.deepEqual(catalog[id].effects, [{ op: 'damage', amount: 6, target: 'enemy' }, { op: 'block', amount: 4, target: 'self' }]);
    const removed = replayJournal([...history, turn(2, [{ v: 1, op: 'custom-blueprint-remove', blueprintId: id }])], config);
    assert.equal(startBattle(t, removed).catalog[id], undefined);
    state.customRegistry.byId[id].lockedByResearch = true;
    assert.equal(startBattle(t, state).catalog[id], undefined);
    state.customRegistry.byId[id].lockedByResearch = false;
    state.customRegistry.byId[id].cardSpec = { ...spec, damage: 0, shield: 0 };
    assert.equal(startBattle(t, state).catalog[id], undefined);
});
