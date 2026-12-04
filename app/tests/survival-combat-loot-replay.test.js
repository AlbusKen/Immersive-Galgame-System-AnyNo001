// P74 回归测试：生存版同回合 surv-combat 重放顺序（offer 先于 loot）与 combatLedger.append 失败显式提示
import test from 'node:test';
import assert from 'node:assert/strict';

import { createCombatLedger } from '../src/combat/ledger.js';
import { createTurnJournalTables } from '../src/survival/turn-journal-tables.js';
import { buildSurvivalCombatLedgerEntries, buildSurvivalFlipContext } from '../src/survival/survival-combat-rewards.js';
import { chooseCard, emptyPick, flipCard, flipOrder, hasCardChoices, lootOf, pickCardChoice } from '../src/combat/flip.js';
import { createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';

function buildSeededSource(turns) {
    const snap = {
        ok: true,
        state: 'ready',
        sessionId: 'p74-session',
        branchId: 'main',
        headTurnId: turns[turns.length - 1]?.turnId || 'root',
        revision: turns.length,
        turns,
    };
    return {
        getCached: () => snap,
        read: async () => snap,
        subscribe: () => () => {},
    };
}

test('P74: same-turn surv-combat entries replay offer before loot with zero combat-loot-offer-missing', async () => {
    const startTurn = {
        turnId: 'turn-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-start',
            ops: [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'p74-seed',
                protagonist: { name: '林野', occupation: '退役工兵' },
            }],
        }).block}`,
        body: '开局正文',
    };

    // 先取得开局档案以构造合法的 flipContext 与战利品
    const initTables = createTurnJournalTables(buildSeededSource([startTurn]), null, { userName: () => '林野' });
    const initFloors = [
        { mes: '', swipe_id: 0, turnId: 'root' },
        { mes: startTurn.body, swipe_id: 0, turnId: startTurn.turnId, ordinal: 1 },
    ];
    const initLedger = createCombatLedger({
        tables: initTables.subset(['profile', 'ledger', 'attribute']),
        chat: () => initFloors,
        userName: () => '林野',
        zeroLayer: true,
        inventory: null,
    });
    const initState = await initLedger.effectiveState({ raw: true });
    assert.equal(initState.ok, true);
    const heroView = [...initState.characters.values()][0];
    assert.ok(heroView, 'protagonist profile must exist');

    // 找到一张翻牌中含卡牌奖励的战斗种子，把 offer / exp / battle-points / loot 全部写进同一回合
    let chosenCtx = null;
    let chosenSlotIndex = -1;
    let chosenCardSlot = null;
    let chosenCardName = '';
    for (let i = 0; i < 40; i += 1) {
        const ctx = buildSurvivalFlipContext({
            combatId: `threat_p74_${i}`,
            tier: 'elite',
            heroView,
            encounterTitle: '铁锈帮袭营',
            seedKey: `p74-card-${i}`,
        });
        const idx = (ctx?.offer?.slots || []).findIndex((s) => s && s.kind === 'card' && (s.card?.name || s.choices?.[0]?.name));
        if (idx >= 0) {
            chosenCtx = ctx;
            chosenSlotIndex = idx;
            chosenCardSlot = ctx.offer.slots[idx];
            chosenCardName = chosenCardSlot.card?.name || chosenCardSlot.choices?.[0]?.name || '';
            break;
        }
    }
    assert.ok(chosenCtx && chosenCardSlot && chosenCardName, 'should generate a card loot offer');

    const displayPos = flipOrder(chosenCtx.offer, 'main').indexOf(chosenSlotIndex);
    assert.ok(displayPos >= 0, 'card slot must appear in display order');
    const flipped = flipCard(chosenCtx.offer, emptyPick(), displayPos);
    let pick = (flipped.ok ? flipped : chooseCard(chosenCtx.offer, emptyPick(), displayPos)).pick;
    assert.ok(pick, 'flipCard or chooseCard must succeed');
    if (hasCardChoices(chosenCardSlot)) {
        const picked = pickCardChoice(chosenCtx.offer, pick, 0);
        assert.equal(picked.ok, true, `pickCardChoice should succeed: ${JSON.stringify(picked)}`);
        pick = picked.pick;
    }
    const resolvedLoot = lootOf(chosenCtx.offer, pick);
    assert.ok(resolvedLoot, 'lootOf must resolve chosen card slot');

    const ledgerEntries = buildSurvivalCombatLedgerEntries({
        flipContext: chosenCtx,
        loot: resolvedLoot,
        turnId: 'turn-1',
        now: 1700000000000,
    });
    // 故意按倒序（loot 在 offer 之前）写入同一回合，验证重放排序不受输入顺序影响
    const reversed = [...ledgerEntries].reverse();

    const turnWithLoot = {
        turnId: 'turn-1',
        parentTurnId: null,
        ordinal: 1,
        input: `战后入账\n${formatTurnBlock({
            batchId: 'b-p74-1',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed: 'p74-seed',
                    protagonist: { name: '林野', occupation: '退役工兵' },
                },
                {
                    v: 1,
                    op: 'combat-panel',
                    kind: 'table-append',
                    table: 'ledger',
                    entries: reversed,
                },
            ],
        }).block}`,
        body: '战后正文',
    };

    const tables = createTurnJournalTables(buildSeededSource([turnWithLoot]), null, { userName: () => '林野' });
    const ledger = createCombatLedger({
        tables: tables.subset(['profile', 'ledger', 'attribute']),
        chat: () => [
            { mes: '', swipe_id: 0, turnId: 'root' },
            { mes: turnWithLoot.body, swipe_id: 0, turnId: 'turn-1', ordinal: 1 },
        ],
        userName: () => '林野',
        zeroLayer: true,
        inventory: null,
    });

    const state = await ledger.effectiveState({ raw: true });
    assert.equal(state.ok, true);
    assert.equal(state.inactive.length, 0);
    assert.deepEqual(
        state.diagnostics.filter((d) => d.code === 'combat-loot-offer-missing'),
        [],
        'loot must not fail with combat-loot-offer-missing',
    );
    assert.equal(state.applied.length, ledgerEntries.length);

    const hero = state.characters.get(heroView.id);
    assert.equal(hero.deck.length, heroView.deck.length + 1, 'looted card must enter deck');
    const deckNames = hero.deck.map((id) => hero.catalog.get(id)?.name);
    assert.ok(deckNames.includes(chosenCardName), `deck must include ${chosenCardName}`);
});

test('P74: survival-combat-session surfaces combatLedger.append rejection and exceptions instead of swallowing them', async () => {
    const startTurn = {
        turnId: 'turn-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-start-2',
            ops: [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'p74-seed-2',
                protagonist: { name: '林野', occupation: '退役工兵' },
            }],
        }).block}`,
        body: '开局正文',
    };
    const tables = createTurnJournalTables(buildSeededSource([startTurn]), null, { userName: () => '林野' });
    const ledger = createCombatLedger({
        tables: tables.subset(['profile', 'ledger', 'attribute']),
        chat: () => [{ mes: '', swipe_id: 0, turnId: 'root' }, { mes: '开局正文', swipe_id: 0, turnId: 'turn-1', ordinal: 1 }],
        userName: () => '林野',
        zeroLayer: true,
        inventory: null,
    });
    const initState = await ledger.effectiveState({ raw: true });
    const heroView = [...initState.characters.values()][0];

    const runWithAppendBehavior = async (appendFn) => {
        let capturedSummary = null;
        const sess = createSurvivalCombatSession({
            kind: 'expedition',
            combatId: 'p74_fail_cbt',
            enemyName: '弱化游荡尸',
            enemyThreat: 6,
            defenseBonus: 20,
            protagonist: {
                id: 'lead',
                name: '林野',
                occupation: '退役工兵',
                abilities: { str: 18, dex: 16, con: 18, int: 14, wis: 14, cha: 12 },
                wounds: [],
            },
            heroLedgerView: heroView,
            combatLedger: { append: appendFn },
            getAnchorTurnId: async () => 'turn-1',
            onCommitReport: async (_op, summary) => {
                capturedSummary = summary;
                return { ok: true };
            },
        });
        assert.equal(sess.start().ok, true);
        assert.equal(sess.autoPlay().ok, true);
        assert.equal(sess.state().battle.outcome, 'victory');
        const fin = await sess.finish({ allowIncompleteFlip: true });
        return { fin, summary: capturedSummary, state: sess.state() };
    };

    // 1. rejected 返回值不得静默吞掉
    const rejRes = await runWithAppendBehavior(async () => ({
        ok: false,
        reason: 'combat-entry-invalid',
        rejected: [{ id: 'sloot_test', reason: 'combat-entry-invalid' }],
    }));
    assert.equal(rejRes.fin.ledgerOk, false);
    assert.match(rejRes.fin.ledgerError || '', /combat-entry-invalid/);
    assert.match(rejRes.summary?.ledgerError || '', /combat-entry-invalid/);
    assert.match(rejRes.state.settlementError || '', /combat-entry-invalid/);

    // 2. append 抛异常不得被空 catch 吞掉
    const errRes = await runWithAppendBehavior(async () => {
        throw new Error('idb-quota-exceeded');
    });
    assert.equal(errRes.fin.ledgerOk, false);
    assert.match(errRes.fin.ledgerError || '', /idb-quota-exceeded/);
    assert.match(errRes.summary?.ledgerError || '', /idb-quota-exceeded/);
    assert.match(errRes.state.settlementError || '', /idb-quota-exceeded/);
});
