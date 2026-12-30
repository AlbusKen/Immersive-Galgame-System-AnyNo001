import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import {
    applyCampDefensePlanOp, applyCampWorkStartOp, applyThreatPlanOp, applyThreatClueOp,
    advanceWorkQueueBySlots, ensureLotsDurability, getThreatHudView, isNpcThreatExpert,
    listZoneThreatTraces, resolveThreatResponseMode, buildNpcThreatCluePromptBlock,
    evaluateSilentThreatPerception as perceive,
} from '../src/survival/threat-intel-engine.js';
import { evaluateTacticalReadiness, buildThreatCombatTactics, resolveThreatOutcome } from '../src/survival/tactical-check-engine.js';
import { buildSurvivalCombatSetup } from '../src/survival/survival-combat-session.js';

const config = buildSampleSurvivalConfig();
config.starterMembers = [{ id: 'guard', name: '柯林' }];
const plan = { v: 1, op: 'threat-plan', threatId: 'fog', title: '酸雨', archetype: 'acid_rain', maxIntel: 6 };
const start = [
    { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'stealth' },
    { v: 1, op: 'camp-establish', campName: '营地' },
];
const clock = { v: 1, op: 'clock', advance: 1 };
const clue = { v: 1, op: 'threat-clue', channel: 'igs-event' };
const stance = key => ({ v: 1, op: 'camp-defense-plan', action: 'set-stance', stance: key });
const assign = (zoneKey, survivorId = 'guard') => ({ v: 1, op: 'camp-defense-plan', action: 'assign-zone', zoneKey, survivorId });
const prep = (targetId, zoneKey) => ({ v: 1, op: 'camp-work-start', kind: 'prep', targetId, zoneKey });
function replay(ops, sessionId = 's1', cfg = config) {
    const { ok, block: input, reason } = formatTurnBlock({ batchId: 'b_1', ops: [...start, ...ops] });
    assert.ok(ok, reason);
    return replayJournal([{ input, turnId: 't1', parentTurnId: null, ordinal: 1, body: '' }], cfg, { sessionId });
}
function fixture(archetype = 'acid_rain', level = 0) {
    const state = replay([]);
    applyThreatPlanOp(state, { ...plan, archetype, title: archetype });
    const { camp, survivors } = state;
    for (const [id, buildingId] of [['lot-1a', 'well'], ['lot-1b', 'garden'], ['lot-1c', 'workshop']]) {
        camp.lots[id].building = { buildingId, level: 1 };
        camp.lots[id].durability = 100;
    }
    survivors.byId.guard.roleTitle = '医护';
    survivors.byId.guard.dims = { 好感: 0, 信任: 50 };
    for (let i = 0; i < level; i++) applyThreatClueOp(state, clue);
    return state;
}
function command(state, op) {
    assert.equal(validateOp(op).ok, true);
    const res = applyCampDefensePlanOp(state, op);
    assert.equal(res.ok, true, res.reason);
}
function settle(state, mode = 'combat-defeat') {
    state.threat.active.status = 'arrived';
    const res = resolveThreatOutcome(state, config, { mode });
    assert.ok(res.ok);
    return res.record;
}

test('未生效、已解决及未察觉危机完全无预览；突发抵达不因预置工事免除惩罚', () => {
    const state = fixture('zombie_horde');
    const active = state.threat.active;
    assert.equal(getThreatHudView({ camp: state.camp }), null);
    assert.equal(resolveThreatResponseMode(active), 'hidden');
    assert.equal(getThreatHudView(state), null);
    assert.deepEqual(listZoneThreatTraces(state), []);
    active.status = 'resolved';
    assert.equal(getThreatHudView(state), null);
    active.status = 'arrived';
    state.camp.deployedPreps = ['flame_barrels', 'silent_lockdown'];
    assert.equal(getThreatHudView(state).unprepared, true);
    const pkg = buildThreatCombatTactics(active, state.camp);
    assert.equal(pkg.readiness.unprepared, true);
    assert.equal(pkg.mode, 'disadvantage');
    assert.equal(pkg.startEnergyDelta, -1);
    assert.equal(settle(state).moraleDelta, -17);
});

test('大型危机单条仅给模糊方位；六类危机分流、坐标和九种互斥方针', () => {
    for (const [type, mode, label] of [
        ['zombie_horde', 'combat', '布防'], ['raider_ambush', 'combat', '布防'], ['mutant_beasts', 'combat', '布防'],
        ['acid_rain', 'disaster', '防灾'], ['deep_freeze', 'disaster', '防灾'], ['camp_hazard', 'hazard', '抢险'],
    ]) {
        const state = fixture(type, 1);
        const fog = getThreatHudView(state);
        assert.equal(fog.responseMode, 'unknown');
        assert.equal(fog.actionLabel, '应对');
        assert.equal(fog.revealedCategory, null);
        assert.equal(fog.archetype, null);
        assert.deepEqual(fog.recommendedPreps, []);
        assert.deepEqual(fog.zones, []);
        assert.equal(applyCampDefensePlanOp(state, stance('hold_line')).ok, false);
        applyThreatClueOp(state, clue);
        const hud = getThreatHudView(state);
        assert.equal(hud.responseMode, mode);
        assert.equal(hud.actionLabel, label);
        assert.equal(hud.stances.length, 3);
        assert.deepEqual(hud.zones.map(z => z.maxPreps), [2, 2, 1]);
        assert.ok(hud.zones.every(z => z.xPct >= 36 && z.xPct <= 69 && z.yPct >= 26 && z.yPct <= 70));
        for (const { key } of hud.stances) {
            command(state, stance(key));
            assert.equal(getThreatHudView(state).activeStance, key);
        }
        assert.equal(applyCampDefensePlanOp(state, stance('invalid')).ok, false);
    }
});

test('巡查、闲谈、值守三种确定性暗骰：失败无提示、成功标准 op，纯函数不留痕', () => {
    const state = fixture();
    state.camp.assignments.guard = 'lot-1a';
    const npc = state.survivors.byId.guard;
    const [point] = listZoneThreatTraces(state, 'kiln_yard', { includeHidden: true });
    const patrol = { mode: 'patrol', zoneId: point.zoneId, xPct: point.xPct - 14, yPct: point.yPct };
    assert.equal(perceive(state, { ...patrol, xPct: point.xPct - 15 }).reason, 'out-of-range');
    for (const [opts, channel] of [[patrol, 'field-trace'], [{ mode: 'npc-chat', npc }, 'npc-chat'], [{ mode: 'watch' }, 'recon']]) {
        const copy = structuredClone(state);
        const run = sessionId => perceive(copy, { ...opts, sessionId, abilityScore: 11 });
        const miss = run('s5');
        assert.deepEqual(miss, { detected: false, reason: 'miss', dedupeKey: miss.dedupeKey });
        assert.deepEqual(run('s5'), miss);
        const hit = run('s3');
        assert.deepEqual(run('s3'), hit);
        assert.deepEqual(copy, state);
        assert.equal(hit.detected, true, opts.mode);
        assert.equal(hit.clueOp.channel, channel);
        assert.equal(validateOp(hit.clueOp).ok, true);
        if (opts === patrol) assert.ok(hit.whisper.includes(point.label));
        assert.equal(applyThreatClueOp(copy, hit.clueOp).intelLevel, 1);
        assert.equal(run('s3').detected, false);
        assert.equal(listZoneThreatTraces(copy).some(t => t.clueKey === point.clueKey), opts !== patrol);
    }
    assert.equal(perceive(state, { mode: 'npc-chat', npc: { id: 'other', roleTitle: '厨师' } }).reason, 'not-expert');
    assert.equal(isNpcThreatExpert({ id: 'guard' }, 'acid_rain', state), true);
    assert.equal(isNpcThreatExpert({ specialties: [{ name: '熟手', tags: ['engineering'] }] }, 'deep_freeze', state), true);
    npc.sleeping = true;
    assert.equal(perceive(state, { mode: 'watch', sessionId: 's3' }).reason, 'no-watch');
});

test('私聊只有对口成功才给提示及回调 op，失败即使伪造标记也不入账', async () => {
    const state = fixture();
    state.camp.assignments.guard = 'lot-1a';
    const npc = state.survivors.byId.guard;
    for (const seed of ['s5', 's3']) {
        const hits = [];
        let prompt;
        const chat = createCampNpcInteraction({ secondaryLlm: { request: ({ messages }) => {
            prompt = JSON.stringify(messages);
            return '井边积水有股酸味。[clue:unlock]';
        } } });
        const res = await chat.send({ state, config, survivorId: 'guard', seed, abilityScore: 11, playerText: '井边怎么样？',
            onThreatClueUnlocked: ({ op }) => hits.push(op) });
        assert.ok(res.ok, res.message);
        assert.equal(prompt.includes('[clue:unlock]'), seed === 's3');
        assert.equal(buildNpcThreatCluePromptBlock(state, npc, { sessionId: seed, abilityScore: 11 }).includes('[clue:unlock]'), seed === 's3');
        assert.equal(hits.length, Number(seed === 's3'));
        if (hits.length) assert.equal(validateOp(hits[0]).ok, true);
    }
});

test('真实时钟重放：岗位缺席不赠线索，关联设施每日每岗仅一次；未带防区的旧作业照常完成', () => {
    const cfg = structuredClone(config);
    cfg.buildings.find(b => b.id === 'well').levels[0].buildDays = 1;
    const setup = [
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { ...clock, advance: 4 },
    ];
    assert.equal(replay([...setup, plan, clock], 's1', cfg).threat.active.intelLevel, 0);
    const ops = [...setup, { v: 1, op: 'assign', survivorId: 'guard', post: 'lot-1a' }, plan, clock, clock];
    const result = replay(ops, 's1', cfg);
    assert.equal(result.threat.active.intelLevel, 1);
    assert.equal(result.threat.active.cluesFound[0].channel, 'recon');
    assert.equal(replay(ops, 's0', cfg).threat.active.intelLevel, 0);
    const legacy = replay([plan, prep('acid_tarps'), clock]);
    assert.ok(legacy.camp.deployedPreps.includes('acid_tarps'));
    delete legacy.camp.defensePlan;
    ensureLotsDurability(legacy.camp);
    assert.deepEqual(legacy.camp.defensePlan, { stance: null, zones: {} });
    assert.ok(evaluateTacticalReadiness(legacy.threat.active, legacy.camp).matchedPreps.includes('acid_tarps'));
    const planned = replay([plan, clue, clue, stance('protect_yield'), assign('water_farm')]);
    assert.equal(planned.camp.defensePlan.stance, 'protect_yield');
    assert.equal(planned.camp.defensePlan.zones.water_farm.survivorId, 'guard');
});

test('严格 Schema，防区成员不分身、不可派外勤/被拘/死亡者；施工也占槽，满槽不扣款', () => {
    const state = fixture('zombie_horde', 2);
    const work = op => applyCampWorkStartOp(state, config, op);
    for (const invalid of [prep('flame_barrels', ''), prep('flame_barrels', 'a'.repeat(33)),
        { ...stance('hold_line'), extra: 1 }, { ...assign('frontline'), survivorId: '' }]) assert.equal(validateOp(invalid).ok, false);
    command(state, assign('frontline'));
    command(state, assign('outer_ambush'));
    const zones = state.camp.defensePlan.zones;
    assert.equal(zones.frontline.survivorId, null);
    assert.equal(zones.outer_ambush.survivorId, 'guard');
    command(state, { v: 1, op: 'camp-defense-plan', action: 'unassign-zone', zoneKey: 'outer_ambush' });
    assert.equal(zones.outer_ambush.survivorId, null);
    state.expeditions = { byId: { trip: { status: 'active', squad: ['guard'] } } };
    assert.equal(applyCampDefensePlanOp(state, assign('frontline')).ok, false);
    state.expeditions.byId = {};
    state.camp.intrigue.detainedIds = ['guard'];
    assert.equal(applyCampDefensePlanOp(state, assign('frontline')).ok, false);
    state.camp.intrigue.detainedIds = [];
    state.survivors.byId.guard.status = 'dead';
    assert.equal(applyCampDefensePlanOp(state, assign('frontline')).ok, false);
    assert.equal(work(prep('acid_tarps', 'frontline')).ok, false);
    assert.ok(work(prep('flame_barrels', 'frontline')).ok);
    assert.ok(work(prep('silent_lockdown', 'frontline')).ok);
    const resources = { ...state.camp.resources };
    assert.equal(work(prep('spotlight_torches', 'frontline')).reason, 'zone-full');
    assert.deepEqual(state.camp.resources, resources);
    assert.equal(work(prep('spotlight_torches')).job.zoneKey, 'outer_ambush');
    advanceWorkQueueBySlots(state, 1);
    assert.deepEqual(zones.frontline.preps, ['silent_lockdown', 'flame_barrels']);
    assert.equal(getThreatHudView(state).zones[1].preps[0], 'spotlight_torches');
    settle(state);
    assert.deepEqual(zones.frontline, { survivorId: null, preps: ['silent_lockdown'] });
    assert.ok(!state.camp.deployedPreps.includes('flame_barrels'));
});

test('战术包真实增强：死守全体盾、值守先手与助战、诱敌先伤和王牌与战利品、暴露及静默减员', () => {
    const state = fixture('zombie_horde', 6);
    const pkg = () => buildThreatCombatTactics(state.threat.active, state.camp);
    command(state, stance('lure_ambush'));
    assert.equal(pkg().mode, 'disadvantage');
    assert.equal(pkg().readiness.unprepared, false);
    assert.ok(applyCampWorkStartOp(state, config, prep('flame_barrels', 'outer_ambush')).ok);
    advanceWorkQueueBySlots(state, 1);
    const lure = pkg();
    assert.equal(lure.bonusTrumpCards[0].cost, 0);
    const setup = buildSurvivalCombatSetup({ kind: 'raid', enemyName: '先锋', enemyThreat: 26, tacticalPackage: lure });
    const card = setup.setup.units.find(u => u.id === 'hero').catalog.tact_ignite_barrels;
    command(state, stance('hold_line'));
    const hold = pkg();
    assert.ok(lure.enemyStartHpPctLoss > hold.enemyStartHpPctLoss);
    assert.ok(card.effects[0].amount > hold.bonusTrumpCards[0].effects[0].amount);
    assert.ok(lure.victoryBonusLoot.scrap > hold.victoryBonusLoot.scrap);
    assert.ok(hold.playerStartPassives.some(p => p.effects.some(e => e.op === 'block' && e.target === 'all-allies')));
    state.survivors.byId.guard.roleTitle = '老兵';
    command(state, assign('outer_ambush'));
    assert.ok(pkg().extraDraw > hold.extraDraw);
    assert.ok(pkg().playerStartStatuses.strength > 0);
    assert.ok(pkg().readiness.prepBonus > hold.readiness.prepBonus);
    const held = settle(structuredClone(state));
    command(state, stance('silent_evade'));
    assert.equal(pkg().enemyCountDelta, -1);
    const evade = settle(structuredClone(state));
    assert.ok(evade.resourceDeltas.food > held.resourceDeltas.food);
    assert.ok(evade.damagedLots[0].loss > held.damagedLots[0].loss);
    command(state, stance('lure_ambush'));
    const won = settle(state, 'combat-victory');
    assert.equal(won.resourceDeltas.scrap, lure.victoryBonusLoot.scrap);
    assert.deepEqual(state.camp.defensePlan, { stance: null, zones: {} });
});

test('灾害结算：保田保井、封棚保人、农夫减损及切换方针不可刷抢收', () => {
    const base = fixture('acid_rain', 2);
    const plain = settle(structuredClone(base));
    const crops = structuredClone(base);
    command(crops, stance('protect_yield'));
    settle(crops);
    assert.equal(crops.camp.lots['lot-1a'].durability, 100);
    assert.equal(crops.camp.lots['lot-1b'].durability, 100);
    assert.equal(crops.camp.resources.water, base.camp.resources.water);
    const people = structuredClone(base);
    command(people, stance('shelter_people'));
    const shelter = settle(people);
    assert.ok(people.survivors.byId.guard.injury < 15);
    assert.ok(shelter.moraleDelta > plain.moraleDelta);
    assert.ok(shelter.damagedLots[0].loss > plain.damagedLots[0].loss);
    const farmer = structuredClone(base);
    farmer.survivors.byId.guard.roleTitle = '农夫';
    command(farmer, assign('water_farm'));
    assert.ok(settle(farmer).damagedLots[0].loss < plain.damagedLots[0].loss);
    for (const key of ['early_harvest', 'protect_yield', 'early_harvest', 'early_harvest']) command(base, stance(key));
    assert.equal(base.threat.active.earlyHarvest, true);
    const harvest = settle(base, 'combat-victory');
    assert.deepEqual(harvest.resourceDeltas, { food: 3, water: 2 });
    assert.equal(resolveThreatOutcome(base, config).ok, false);
});

test('营内急患：隔离阻断二次伤病，抢修保产并受工程医护影响，安抚保护秩序士气', () => {
    const base = fixture('camp_hazard', 2);
    const plain = settle(structuredClone(base));
    assert.equal(plain.wounds.length, 2);
    const isolated = structuredClone(base);
    command(isolated, stance('strict_quarantine'));
    const quarantine = settle(isolated);
    assert.equal(quarantine.wounds.length, 1);
    assert.equal(quarantine.damagedLots.length, 1);
    const repair = structuredClone(base);
    command(repair, stance('repair_in_place'));
    const alone = settle(structuredClone(repair));
    repair.survivors.byId.lead.roleTitle = '工程师';
    command(repair, assign('power_hearth', 'lead'));
    command(repair, assign('quarantine_ward'));
    const team = settle(repair);
    assert.ok(team.damagedLots[0].loss < alone.damagedLots[0].loss);
    assert.ok(alone.damagedLots[0].loss < plain.damagedLots[0].loss);
    assert.ok(repair.survivors.byId.guard.injury < 20);
    command(base, stance('public_reassure'));
    const calm = settle(base);
    assert.ok(calm.orderDelta > plain.orderDelta);
    assert.ok(calm.moraleDelta > plain.moraleDelta);
});
