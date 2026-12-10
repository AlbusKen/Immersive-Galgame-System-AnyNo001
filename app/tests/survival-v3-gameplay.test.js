import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { buildSurvivalCombatLedgerEntries, buildSurvivalFlipContext } from '../src/survival/survival-combat-rewards.js';
import { createCombatLedger } from '../src/combat/ledger.js';
import { normalizeLedgerEntry } from '../src/combat/schema.js';
import { createBattle } from '../src/combat/engine.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';

function createSampleSurvivalConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { applyCampCraft, CAMP_CRAFT_RECIPES, canCraftRecipe, consumeCampCombatPrep } from '../src/survival/camp-arsenal.js';
import { listActiveOrders, WASTELAND_CORNERSTONES } from '../src/survival/camp-orders.js';
import { getEventChoices, rollDailySpecialEvent, SPECIAL_EVENT_TEMPLATE_COUNT } from '../src/survival/camp-events.js';
import { spawnWastelandVisitor } from '../src/survival/expedition-planner.js';
import { assignPersonalQuest, buildAllyBondPassive, buildSurvivorSkillCharacter } from '../src/survival/survivor-engine.js';
import { buildRaidCombatEncounter, registerTimelineRaids } from '../src/survival/edict-raid-engine.js';
import { deriveActiveSystemQuest } from '../src/visual/survival/survival-igs-hud.js';

function makeStartTurn(seed = 'v3-seed-1', extraOps = []) {
    return {
        turnId: 'turn-1',
        parentTurnId: null,
        input: formatTurnBlock({
            batchId: 'b_v3_start',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed,
                    protagonist: { name: '林野', occupation: '退役工兵', trait: '稳重' },
                },
                ...extraOps,
            ],
        }).block,
        body: '第1天清晨，营地火塘点亮。',
    };
}

function makeFakeHeroLedgerView({ battleWins = 0 } = {}) {
    const basicCatalog = {
        basic_strike: {
            id: 'basic_strike',
            name: '精准点射',
            type: 'attack',
            cost: 1,
            rarity: 'basic',
            effects: [{ op: 'damage', amount: 8, target: 'enemy' }],
            upgraded: { effects: [{ op: 'damage', amount: 11, target: 'enemy' }] },
        },
        basic_guard: {
            id: 'basic_guard',
            name: '掩体护盾',
            type: 'skill',
            cost: 1,
            rarity: 'basic',
            effects: [{ op: 'block', amount: 7, target: 'self' }],
            upgraded: { effects: [{ op: 'block', amount: 10, target: 'self' }] },
        },
    };
    const deckEntries = [];
    for (let i = 0; i < 10; i += 1) {
        deckEntries.push({
            copyId: `copy_s_${i}`,
            cardId: 'basic_strike',
            card: basicCatalog.basic_strike,
            upgraded: false,
            removed: false,
            source: 'init',
        });
    }
    for (let i = 0; i < 8; i += 1) {
        deckEntries.push({
            copyId: `copy_g_${i}`,
            cardId: 'basic_guard',
            card: basicCatalog.basic_guard,
            upgraded: false,
            removed: false,
            source: 'init',
        });
    }
    const wins = Array.from({ length: battleWins }, (_, idx) => `rep_prev_${idx + 1}`);
    return {
        id: 'hero_linye',
        name: '林野',
        kind: 'deck-character',
        className: '战士',
        classProfile: { archetype: 'warrior', className: '战士' },
        level: 1,
        exp: 0,
        points: 120,
        purge: { battle: battleWins, cost: 30, available: false, wins },
        upgrade: { battle: battleWins, available: false, wins },
        deckEntries,
        deck: deckEntries.map((e) => e.cardId),
        catalog: new Map(Object.entries(basicCatalog)),
        profile: {
            base: { hp: 85, speed: 100, energy: 3, draw: 5 },
            heroSkill: { id: 'hs_1', name: '火力校准', effects: [{ op: 'damage', amount: 6, target: 'enemy' }] },
        },
        gear: { slots: {} },
        traits: [],
        attributes: { role: 'warrior', proficiency: 2, scores: { str: 14, dex: 12, con: 13, int: 10, wis: 10, cha: 10 }, className: '战士' },
    };
}

test('Phase 1: victory flip reward + 5-win purge/upgrade roundtrip into zero-layer combatLedger', async () => {
    // 1. Verify flip context on regular victory (battleWins = 0 -> no purge/upgrade yet)
    const hero0 = makeFakeHeroLedgerView({ battleWins: 0 });
    const ctx0 = buildSurvivalFlipContext({
        combatId: 'surv_cbt_v3_01',
        reportId: 'rep_v3_01',
        tier: 'normal',
        enemyTiers: ['normal'],
        encounterTitle: '荒原遭遇 · 掠夺者',
        heroView: hero0,
        heroName: '林野',
        seedKey: 'v3-flip-01',
    });
    assert.ok(ctx0);
    assert.equal(ctx0.offer.slots.length, 3);
    assert.equal(ctx0.offer.slots.some((s) => s.kind === 'card' && Array.isArray(s.choices) && s.choices.length === 3), true);
    assert.equal(ctx0.purge, null);
    assert.equal(ctx0.upgrade, null);

    // 2. Verify 5th win triggers BOTH purge and card-upgrade!
    const hero4 = makeFakeHeroLedgerView({ battleWins: 4 });
    const ctx5 = buildSurvivalFlipContext({
        combatId: 'surv_cbt_v3_05',
        reportId: 'rep_v3_05',
        tier: 'elite',
        enemyTiers: ['elite'],
        encounterTitle: '铁锈帮突袭队',
        heroView: hero4,
        heroName: '林野',
        seedKey: 'v3-flip-05',
    });
    assert.ok(ctx5);
    assert.equal(ctx5.purge.available, true);
    assert.equal(ctx5.upgrade.available, true);
    assert.ok(ctx5.purge.cards.length > 0);
    assert.ok(ctx5.upgrade.cards.length > 0);

    // 3. Full session flip -> choose -> pickCard -> pickPurge -> pickUpgrade -> finish() -> combatLedger.append()
    const appendedBatches = [];
    const fakeLedger = {
        async append(entries) {
            appendedBatches.push(entries);
            return { ok: true, appended: entries.length };
        },
    };
    const committedReports = [];
    const sess = createSurvivalCombatSession({
        kind: 'expedition',
        combatId: 'surv_cbt_v3_win5',
        enemyName: '废土拾荒贼',
        enemyThreat: 10,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: { str: 16, dex: 12, con: 14 } },
        heroLedgerView: hero4,
        combatLedger: fakeLedger,
        getAnchorTurnId: async () => 'turn-1',
        onCommitReport: async (reportOp, summary) => {
            committedReports.push({ reportOp, summary });
            return { ok: true };
        },
    });
    assert.equal(sess.start().ok, true);
    // Win battle via autoPlay
    const auto = sess.autoPlay();
    assert.equal(auto.ok, true);
    assert.equal(sess.state().battle.outcome, 'victory');
    const flip0 = sess.state().flip;
    assert.equal(flip0.status, 'ready');
    assert.equal(flip0.purge.available, true);
    assert.equal(flip0.upgrade.available, true);

    // Finishing before choosing flip must be rejected unless allowIncompleteFlip
    const blockedFinish = await sess.finish();
    assert.equal(blockedFinish.ok, false);
    assert.equal(blockedFinish.reason, 'combat-flip-required');

    // Flip slot 0 (1-flip auto-selects it per native IGS rules); if card slot, pick choice index 0; also pick purge + upgrade
    assert.equal((await sess.flip(0)).ok, true);
    const revealed = sess.state().flip;
    if (revealed.cards[0]?.kind === 'card' && revealed.cards[0]?.choices?.length) {
        assert.equal((await sess.pickCard(0)).ok, true);
    }
    assert.equal((await sess.pickPurge('copy_s_0')).ok, true);
    assert.equal((await sess.pickUpgrade('copy_s_1')).ok, true);

    const doneRes = await sess.finish();
    assert.equal(doneRes.ok, true);
    assert.equal(committedReports.length, 1);
    assert.equal(appendedBatches.length, 1);
    const kinds = appendedBatches[0].map((e) => e.type);
    assert.ok(kinds.includes('offer'));
    assert.ok(kinds.includes('exp'));
    assert.ok(kinds.includes('battle-points'));
    assert.ok(kinds.includes('loot'));
    assert.ok(kinds.includes('purge'));
    assert.ok(kinds.includes('card-upgrade'));

    // 4. Verify zero-layer combatLedger accepts survival entries & rolls back cleanly if anchor turn disappears
    const entries = buildSurvivalCombatLedgerEntries({
        flipContext: ctx5,
        loot: {
            set: 'main',
            index: 0,
            slot: ctx5.offer.slots[0],
            ...(ctx5.offer.slots[0].kind === 'card' ? { pick: 0 } : {}),
        },
        purgeCard: ctx5.purge.cards[0],
        upgradeCard: ctx5.upgrade.cards[1] || ctx5.upgrade.cards[0],
        turnId: 'turn-1',
    });
    assert.ok(entries.length >= 4);
    assert.ok(entries.every((e) => e.anchor?.turnId === 'turn-1'));
    // Every single generated ledger entry MUST pass strict native combat/schema.js normalizeLedgerEntry (zeroLayer: true)!
    for (const entry of entries) {
        const norm = normalizeLedgerEntry(entry, { zeroLayer: true });
        assert.equal(norm.ok, true, `entry ${entry.type} failed schema validation: ${JSON.stringify(norm.errors)}`);
    }
    for (const entry of appendedBatches[0]) {
        const norm = normalizeLedgerEntry(entry, { zeroLayer: true });
        assert.equal(norm.ok, true, `session entry ${entry.type} failed schema validation: ${JSON.stringify(norm.errors)}`);
    }
});

test('Phase 2: camp-craft prepares hot_meal buff & tacticalBag items, injects into combat, and consumes after battle', () => {
    const config = createSampleSurvivalConfig();
    const turns = [makeStartTurn('v3-p2')];
    const res = replayWithPendingDrafts(turns, [
        { v: 1, op: 'camp-craft', recipeId: 'hot_meal' },
        { v: 1, op: 'camp-craft', recipeId: 'frag_grenade' },
        { v: 1, op: 'camp-craft', recipeId: 'stim_shot' },
    ], config);

    assert.equal(res.pendingRejected.length, 0);
    assert.equal(res.preview.camp.battleBuff?.id, 'hot_meal');
    assert.equal(res.preview.camp.tacticalBag?.frag_grenade, 1);
    assert.equal(res.preview.camp.tacticalBag?.stim_shot, 1);

    // Duplicate hot_meal while active is rejected
    const dupCheck = canCraftRecipe(res.preview.camp, config, 'hot_meal');
    assert.equal(dupCheck.ok, false);

    // Inject into combat setup & verify battle engine accepts and activates buff + items
    const baseSetup = buildSurvivalCombatSetup({
        combatId: 'cbt_base',
        protagonist: res.preview.survivors.byId.lead,
    });
    const buffedSetup = buildSurvivalCombatSetup({
        combatId: 'cbt_buffed',
        protagonist: res.preview.survivors.byId.lead,
        battleBuff: res.preview.camp.battleBuff,
        tacticalBag: res.preview.camp.tacticalBag,
    });
    assert.equal(buffedSetup.setup.units[0].maxHp, baseSetup.setup.units[0].maxHp + 14);
    assert.ok(buffedSetup.setup.items.some((it) => it.itemId === 'craft_frag_grenade' && it.count === 1));
    assert.ok(buffedSetup.setup.items.some((it) => it.itemId === 'craft_stim_shot' && it.count === 1));

    const battle = createBattle(buffedSetup.setup, 42);
    assert.equal(battle.ok, true);
    // Start energy should be 3 + 1 = 4 thanks to hot_meal battle-start passive!
    assert.equal(battle.state.units.hero.energy, 4);

    // Post-combat report consumes hot_meal buff and used frag_grenade, keeping unused stim_shot
    const afterCombat = replayWithPendingDrafts(turns, [
        { v: 1, op: 'camp-craft', recipeId: 'hot_meal' },
        { v: 1, op: 'camp-craft', recipeId: 'frag_grenade' },
        { v: 1, op: 'camp-craft', recipeId: 'stim_shot' },
        {
            v: 1,
            op: 'combat-report',
            combatId: 'cbt_buffed',
            reportId: 'rep_buffed',
            outcome: 'victory',
            used: [{ resource: 'craft_frag_grenade', amount: 1 }],
            wounds: [],
            growth: [],
        },
    ], config);
    assert.equal(afterCombat.preview.camp.battleBuff, null);
    assert.equal(afterCombat.preview.camp.tacticalBag?.frag_grenade, undefined);
    assert.equal(afterCombat.preview.camp.tacticalBag?.stim_shot, 1);
    assert.equal(CAMP_CRAFT_RECIPES.length, 5);
});

test('Phase 3: short-term orders unlock deterministic 3-choice cornerstones with real economy & combat effects', () => {
    const config = createSampleSurvivalConfig();
    assert.equal(WASTELAND_CORNERSTONES.length, 12);
    // Boost starting water so ord_water_reserve (water >= 18) is clearly satisfied on Day 3
    const waterDef = config.resources.find((r) => r.id === 'water');
    if (waterDef) waterDef.initial = 30;
    for (const s of Object.values(config.scenarios || {})) {
        if (s?.startingResources?.water != null) s.startingResources.water = 30;
    }

    // Advance to Day 3 so ord_water_reserve (water >= 18 or well) unlocks and completes
    const turns = [makeStartTurn('v3-p3')];
    const day3 = replayWithPendingDrafts(turns, [
        { v: 1, op: 'clock', advance: 4 },
        { v: 1, op: 'clock', advance: 4 },
    ], config);
    const activeOrders = listActiveOrders(day3.preview, 'v3-p3');
    assert.ok(activeOrders.length >= 1);

    const waterOrder = activeOrders.find((o) => o.id === 'ord_water_reserve');
    assert.ok(waterOrder && waterOrder.done, 'ord_water_reserve should be complete on Day 3');
    assert.equal(waterOrder.choices.length, 3);

    const picked = replayWithPendingDrafts(turns, [
        { v: 1, op: 'clock', advance: 4 },
        { v: 1, op: 'clock', advance: 4 },
        { v: 1, op: 'cornerstone-pick', orderId: 'ord_water_reserve', cornerstoneId: 'cs_spoils_of_war' },
        {
            v: 1,
            op: 'combat-report',
            combatId: 'cbt_spoils',
            reportId: 'rep_spoils',
            outcome: 'victory',
            used: [],
            wounds: [],
            growth: [],
        },
    ], config);
    assert.equal(picked.pendingRejected.length, 0);
    assert.ok(picked.preview.orders.cornerstones.includes('cs_spoils_of_war'));
    // Compare scrap/food against baseline without cs_spoils_of_war
    const baseline = replayWithPendingDrafts(turns, [
        { v: 1, op: 'clock', advance: 4 },
        { v: 1, op: 'clock', advance: 4 },
        {
            v: 1,
            op: 'combat-report',
            combatId: 'cbt_spoils',
            reportId: 'rep_spoils',
            outcome: 'victory',
            used: [],
            wounds: [],
            growth: [],
        },
    ], config);
    assert.equal(picked.preview.camp.resources.scrap, baseline.preview.camp.resources.scrap + 4);
    assert.equal(picked.preview.camp.resources.food, baseline.preview.camp.resources.food + 3);

    // Combat cornerstones (cs_fortified_draw + cs_veteran_might + cs_iron_bulwark) activate in real createBattle
    const csSetup = buildSurvivalCombatSetup({
        combatId: 'cbt_cs_test',
        campDefense: 30,
        defenseBonus: 0,
        cornerstones: ['cs_fortified_draw', 'cs_veteran_might', 'cs_iron_bulwark', 'cs_field_suture'],
        protagonist: picked.preview.survivors.byId.lead,
    });
    const battle = createBattle(csSetup.setup, 100);
    assert.equal(battle.ok, true);
    assert.equal(battle.state.units.hero.statuses.strength >= 1, true);
    assert.equal(battle.state.units.hero.block >= 8, true);
    // Base draw 5 + 2 from cs_fortified_draw (defense 30 / 15 = 2) = 7 cards in opening hand!
    assert.equal(battle.state.piles.hero.hand.length, 7);
});

test('Phase 4: deterministic wasteland visitor spawning supports reliable 3-5 crew expansion', () => {
    const config = createSampleSurvivalConfig();
    const state = replayJournal([makeStartTurn('v3-p4')], config);
    const v1 = spawnWastelandVisitor(state, config, { seed: 'exp-1', initialFavor: 18, sourceNote: '外派探险' });
    const v2 = spawnWastelandVisitor(state, config, { seed: 'exp-2', initialFavor: 18, sourceNote: '外派探险' });
    assert.ok(v1 && v2);
    assert.notEqual(v1.id, v2.id);
    assert.equal(v1.status, 'wild');
    assert.ok(v1.spriteDesc && v1.spriteAppearance === v1.spriteDesc && v1.narrativeAppearance);
    assert.ok(v1.dims.好感 >= 18);
});

test('Phase 5: 18+ event templates with zero-wait choices and zero-penalty npc_visit skip', () => {
    assert.ok(SPECIAL_EVENT_TEMPLATE_COUNT >= 18, `expected >= 18 event templates, got ${SPECIAL_EVENT_TEMPLATE_COUNT}`);
    const config = createSampleSurvivalConfig();
    const turns = [makeStartTurn('v3-p5')];
    const state = replayJournal(turns, config);
    const ev = rollDailySpecialEvent(state, config, { sessionId: 'v3-p5', day: 2, force: true });
    assert.ok(ev);
    const choices = getEventChoices(ev);
    assert.ok(choices.length >= 2, 'every event must have >= 2 zero-wait choices');

    // Resolve via event-resolve op
    const resolved = replayWithPendingDrafts(turns, [
        { v: 1, op: 'clock', advance: 4 },
    ], config);
    const activeEv = Object.values(resolved.preview.events.byId).find((e) => e.status === 'active');
    assert.ok(activeEv, 'Day 2 guarantees an active special event');
    const freeChoice = getEventChoices(activeEv).find((c) => !c.cost) || getEventChoices(activeEv)[0];
    const afterResolve = replayWithPendingDrafts(turns, [
        { v: 1, op: 'clock', advance: 4 },
        { v: 1, op: 'event-resolve', eventId: activeEv.id, choiceId: freeChoice.id },
    ], config);
    assert.equal(afterResolve.pendingRejected.length, 0);
    assert.equal(afterResolve.preview.events.byId[activeEv.id].status, 'resolved');

    // Verify npc_visit ignore has ZERO favor/morale penalty
    let npcEv = null;
    for (let d = 3; d < 40 && !npcEv; d += 1) {
        const probe = replayJournal(turns, config);
        const rolled = rollDailySpecialEvent(probe, config, { sessionId: `npc-probe-${d}`, day: d, force: true });
        if (rolled?.kind === 'npc_visit') npcEv = rolled;
    }
    assert.ok(npcEv, 'should be able to roll an npc_visit event');
    assert.equal(npcEv.onIgnore.favorDelta, 0);
    assert.equal(npcEv.onIgnore.morale, 0);
});

test('Phase 6: bond combat passives (favor>=30), ally skill boost (favor>=60), personal quest, and hostile nemesis raid', () => {
    const config = createSampleSurvivalConfig();
    const state = replayJournal([makeStartTurn('v3-p6')], config);
    const ally = state.survivors.byId.m1;
    assert.ok(ally);

    // Personal quest assigned on starter companion
    assert.ok(ally.personalQuest && ally.personalQuest.id);

    // Below 30 favor: no bond passive, normal skill numbers
    ally.dims.好感 = 10;
    assert.equal(buildAllyBondPassive(ally), null);
    const baseSkill = buildSurvivorSkillCharacter(ally).profile.skills[0].effects[0].amount;

    // At 65 favor: bond passive active + ×1.35 ally skill boost
    ally.dims.好感 = 65;
    const bondPassive = buildAllyBondPassive(ally);
    assert.ok(bondPassive && bondPassive.source === 'bond');
    const boostedSkill = buildSurvivorSkillCharacter(ally).profile.skills[0].effects[0].amount;
    assert.ok(boostedSkill > baseSkill, `expected boosted skill (${boostedSkill}) > base (${baseSkill})`);

    // Hostile nemesis spawns as elite in raid encounter
    const nemesis = spawnWastelandVisitor(state, config, { seed: 'nem-1', initialFavor: 0 });
    nemesis.status = 'hostile';
    nemesis.grudge = true;
    const raids = registerTimelineRaids(state, config, [{ id: 'tl_raid_nem', day: 14, kind: 'raid', title: '铁锈帮突袭', raidStrength: 24 }]);
    const enc = buildRaidCombatEncounter(state, raids[0], config);
    assert.ok(Array.isArray(enc.enemies));
    assert.ok(enc.enemies.some((e) => e.name.includes(nemesis.name) && e.tier === 'elite'));
});

test('Phase 7: Day 28 Full Moon milestone clears Act 1, switches quest HUD to Act 2, and spawns Day 42 endless wave', () => {
    const config = createSampleSurvivalConfig();
    if (!config.timeline.some((n) => n.kind === 'raid' && n.day >= 28)) {
        config.timeline.push({
            id: 'tl_day28_siege',
            day: 28,
            kind: 'raid',
            title: '铁锈帮满月总攻',
            brief: '第 28 天满月之夜，铁锈帮全军压境！',
            raidStrength: 38,
        });
    }

    const toDay28Ops = Array.from({ length: 27 }, () => ({ v: 1, op: 'clock', advance: 4 }));
    const atDay28 = replayWithPendingDrafts([makeStartTurn('v3-p7')], toDay28Ops, config);
    assert.equal(atDay28.preview.clock.day, 28);
    const day28Raid = Object.values(atDay28.preview.raids.byId).find((r) => r.day >= 28);
    assert.ok(day28Raid, 'Day 28 raid should be pending');
    assert.equal(deriveActiveSystemQuest(atDay28.preview).id, 'q_raid');

    const wonOps = [
        ...toDay28Ops,
        { v: 1, op: 'raid-respond', raidId: day28Raid.id, mode: 'fight-in-person', combatId: day28Raid.combatId },
        { v: 1, op: 'combat-report', combatId: day28Raid.combatId, reportId: 'rep_d28', outcome: 'victory', used: [], wounds: [], growth: [] },
    ];
    const won = replayWithPendingDrafts([makeStartTurn('v3-p7')], wonOps, config);
    assert.equal(won.preview.milestones.fullMoonCleared, true);
    assert.equal(won.preview.milestones.fullMoonDay, 28);
    const quest = deriveActiveSystemQuest(won.preview);
    assert.equal(quest.id, 'q_act2_endless');
    assert.equal(quest.tag, '第二幕');
    assert.ok(quest.title.includes('42'));

    // Advance 14 more days to Day 42 -> Act 2 endless raid wave 1 spawns automatically!
    const day42 = replayWithPendingDrafts([makeStartTurn('v3-p7')], [
        ...wonOps,
        ...Array.from({ length: 14 }, () => ({ v: 1, op: 'clock', advance: 4 })),
    ], config);
    assert.equal(day42.preview.clock.day, 42);
    assert.ok(day42.preview.raids.byId.act2_wave_1, 'Day 42 Act 2 wave 1 should spawn');
    assert.equal(day42.preview.raids.byId.act2_wave_1.status, 'pending');
});
