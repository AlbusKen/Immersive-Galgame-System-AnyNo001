import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createCampPanel, formatPendingOpLabel } from '../src/visual/survival/camp-panel.js';
import { createExpeditionPanel } from '../src/visual/survival/expedition-panel.js';
import { resolveSurvivorSpecialties } from '../src/survival/specialty-bonuses.js';
import { createSeededRng, hashSeed32 } from '../src/survival/day-settle.js';
import { buildSurvivalZeroLayerContextSegment } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { ALL_SUPPORTED_OPS, SUPPORTED_OPS, validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { applyBodyIncidentTags, applyCampAssign, applyIncidentResolveOp, formatCampBrief, settleCampDay } from '../src/survival/camp-engine.js';
import { buildDirectorPromptMessages, evaluateDirectorEventPreconditions } from '../src/survival/camp-event-director.js';
import { evaluateAutonomousEventHandling } from '../src/survival/camp-npc-autonomy.js';
import { settleLeadAwayAutonomousEvents } from '../src/survival/camp-events.js';
import {
    advanceCampOrderBySlots, applyCampDeputyOp, applyCampIntrigueActionOp, checkAwayDisobedience,
    computeOrderEfficiencyMult, createCampIntrigue, evaluateAwayRisk, INTRIGUE_ACTIONS, isDetained,
    isProtagonistAway, readCampOrder, registerCampRecruits, settleCampOrderAndIntrigue,
    seedCampCaseChain, listCampCaseViews, tryProximityCaseDiscovery, resolveDialogueSkillCheck,
    applyCaseDiscoverOp, applyCaseResolveOp, ORDINARY_CASE_KINDS,
} from '../src/survival/camp-intrigue-engine.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
test('拆分营地依赖后原入口与叶子模块共用同一实现，既有种子的随机序列不变', async () => {
    const rng = await import('../src/survival/seeded-rng.js');
    const resources = await import('../src/survival/camp-resources.js');
    const camp = await import('../src/survival/camp-engine.js');
    const survivors = await import('../src/survival/survivor-engine.js');
    assert.equal(createSeededRng, rng.createSeededRng);
    assert.equal(hashSeed32, rng.hashSeed32);
    assert.equal(hashSeed32('bust9'), 2765676618);
    const stream = createSeededRng('bust9');
    assert.deepEqual([stream.next(), stream.int(0, 50), stream.next()], [0.6251965134870261, 46, 0.3318991691339761]);
    assert.equal(camp.applyResourceChange, resources.applyResourceChange);
    assert.equal(camp.getBuildingDefsMap(config), resources.getBuildingDefsMap(config));
    assert.equal(camp.getResourceDefsMap(config), resources.getResourceDefsMap(config));
    assert.equal(survivors.resolveCampResourceId, resources.resolveCampResourceId);
});

config.starterMembers = [{ id: 'guard', name: '柯林' }];
config.lots[1].initialBuilding = { buildingId: 'farm', level: 1 };
const post = config.lots[1].id;
const depart = { v: 1, op: 'expedition-depart', expId: 'road', leader: 'lead', squad: [], destId: 'ruined-gas' };
const assign = { v: 1, op: 'assign', survivorId: 'guard', post };
const deputy = survivorId => ({ v: 1, op: 'camp-deputy', survivorId });
const action = (action, targetId) => ({ v: 1, op: 'camp-intrigue-action', action, targetId });
const clock = advance => ({ v: 1, op: 'clock', advance });
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'cmd11' };
function turn(ops, body = '', ordinal = 1) {
    const input = formatTurnBlock({ batchId: `batch${ordinal}`, ops });
    assert.ok(input.ok, input.reason);
    return { turnId: `t${ordinal}`, ordinal, parentTurnId: ordinal === 1 ? null : `t${ordinal - 1}`, body,
        input: input.block };
}
const replay = (ops = [], body = '') => replayJournal([turn([start, ...ops], body)], config);
const person = id => ({ id, name: id, status: 'member', dims: { 信任: 75, 好感: 40 }, wounds: [] });
function fixture() {
    const s = replay();
    Object.assign(s.survivors.byId, { a: person('a'), b: person('b'), c: person('c') });
    s.camp.memberCount = 5;
    s.survivors.byId.guard.dims.信任 = 70;
    return s;
}
function leave(s, squad = ['lead']) {
    s.expeditions.byId.road = { status: 'active', squad };
}
const home = s => { s.expeditions.byId.road.status = 'returned'; };
const appoint = (s, id) => applyCampDeputyOp(s, config, deputy(id));
const act = (s, kind, id = 'a') => applyCampIntrigueActionOp(s, config, action(kind, id));
function night(s) {
    settleCampOrderAndIntrigue(s, config, { settledDay: s.clock.day });
    s.clock.day++;
}
function until(s, predicate, limit = 60) {
    for (let i = 0; i < limit && !predicate(); i++) night(s);
    assert.ok(predicate(), `未在 ${limit} 夜内触发`);
}

test('协议只扩展 ALL_SUPPORTED_OPS；草稿与已提交操作共用严格授权和在营判定', () => {
    assert.equal(SUPPORTED_OPS.length, 77);
    for (const op of [deputy(null), deputy('guard'), action('detain', 'guard'),
        { v: 1, op: 'camp-intrigue-action', action: 'audit', clueId: 'c1' }]) {
        assert.ok(ALL_SUPPORTED_OPS.includes(op.op));
        assert.ok(!SUPPORTED_OPS.includes(op.op));
        assert.equal(validateOp(op).ok, true);
    }
    const forged = { ...action('execute', 'guard'), proof: true };
    for (const op of [forged, deputy(''), action('execute'), action('override', 'guard'), { ...deputy(null), v: 99 }]) {
        assert.equal(validateOp(op).ok, false);
    }
    const input = [turn([start])];
    const ops = [deputy('guard'), forged, action('detain', 'guard'), assign, { ...depart, squad: ['guard'] }, action('release', 'guard')];
    const { authoritative, preview, pendingRejected } = replayWithPendingDrafts(input, ops, config);
    assert.deepEqual(pendingRejected.map(r => r.reason), ['unknown-field', 'member-detained', 'member-detained']);
    const persisted = replayJournal([...input, turn(ops, '', 2)], config);
    assert.deepEqual(persisted.camp.intrigue, preview.camp.intrigue);
    assert.deepEqual(authoritative.camp.intrigue, createCampIntrigue());
    assert.equal(persisted.camp.intrigue.deputyId, null);
    assert.equal(persisted.survivors.byId.guard.status, 'member');
});

test('跨日暗埋，旧档兼容、至多两件；稳定成员只有生活原因，风险成员约三成真实隐患', () => {
    const s = fixture();
    delete s.camp.intrigue.cases;
    assert.deepEqual(listCampCaseViews(s), []);
    const twin = structuredClone(s);
    for (let day = 0; day < 4; day++) { night(s); night(twin); }
    const cases = s.camp.intrigue.cases;
    assert.deepEqual(cases, twin.camp.intrigue.cases);
    assert.equal(cases.length, 2);
    assert.doesNotMatch(JSON.stringify(listCampCaseViews(s)), /hiddenTruth|actorId|witnessIds|revealText|间谍|内鬼|spy|turncoat/);
    let risks = 0;
    const kinds = new Set();
    for (let i = 0; i < 1000; i++) {
        const draw = () => {
            cases.length = 0;
            const item = seedCampCaseChain(s, config, { seed: `case-${i}` });
            assert.equal(item.status, 'active');
            assert.deepEqual(item.keyNodes.map(n => n.kind), ['physical', 'witness', 'confront']);
            assert.doesNotMatch(JSON.stringify(item.keyNodes), /间谍|内鬼|spy|turncoat/);
            return item.hiddenTruth;
        };
        assert.ok(ORDINARY_CASE_KINDS.includes(draw().truthKind));
        s.camp.intrigue.hiddenRoles.b = 'spy';
        s.camp.intrigue.wavering.a = 5;
        const { truthKind, actorId } = draw();
        kinds.add(truthKind);
        if (!ORDINARY_CASE_KINDS.includes(truthKind)) {
            risks++;
            assert.equal(actorId, truthKind === 'spy_infiltration' ? 'b' : 'a');
        }
        delete s.camp.intrigue.hiddenRoles.b;
        delete s.camp.intrigue.wavering.a;
    }
    assert.equal(kinds.size, 6);
    assert.ok(risks > 250 && risks < 350, String(risks));
});

test('案件按实际真相奖惩，不能抢先结案、重复领赏或伪造确证', () => {
    function resolve(kind, resolution) {
        const s = fixture();
        const { camp } = s;
        Object.assign(camp, { order: 55, morale: 55, resources: { wood: 10, scrap: 10, food: 10 } });
        if (kind === 'spy_infiltration') camp.intrigue.hiddenRoles.b = 'spy';
        if (kind === 'turncoat_sabotage') s.survivors.byId.a.dims.信任 = 15;
        let item;
        for (let seed = 1; seed <= 100; seed++) {
            camp.intrigue.cases = [];
            item = seedCampCaseChain(s, config, { seed });
            if (item.hiddenTruth.truthKind === kind) break;
        }
        assert.equal(item.hiddenTruth.truthKind, kind);
        const actor = s.survivors.byId[item.hiddenTruth.actorId];
        Object.assign(actor, { injury: 14, wounds: [{ label: '轻伤' }], stamina: 30, energy: 30, dims: { 信任: 50, 好感: 10 } });
        const node = item.keyNodes.find(n => n.kind === 'confront');
        const finish = { v: 1, op: 'camp-case-resolve', caseId: item.id, resolution };
        assert.equal(applyCaseResolveOp(s, config, finish).ok, false);
        const params = { stat: 'cha', dc: node.dc, caseId: item.id, nodeId: node.id, targetId: actor.id, abilityScore: 30 };
        assert.equal(resolveDialogueSkillCheck(s, config, { ...params, dc: 1 }).ok, false);
        let hit;
        for (let seed = 0; seed < 32 && !hit?.passed; seed++) hit = resolveDialogueSkillCheck(s, config, { ...params, seed });
        assert.ok(hit.caseReady);
        assert.ok(applyCaseDiscoverOp(s, config, hit.op).ok);
        assert.equal(item.status, 'ready');
        assert.equal(applyCaseDiscoverOp(s, config, hit.op).ok, false);
        assert.ok(applyCaseResolveOp(s, config, finish).ok);
        assert.equal(item.status, 'resolved');
        assert.equal(applyCaseResolveOp(s, config, finish).ok, false);
        return { s, camp, actor };
    }
    const plan = resolve('better_plan', 'adopt_plan');
    assert.deepEqual(plan.camp.resources, { wood: 13, scrap: 13, food: 10 });
    assert.deepEqual([plan.camp.morale, plan.actor.dims.信任], [59, 58]);
    const wrong = resolve('better_plan', 'strict_discipline');
    assert.deepEqual([wrong.camp.morale, wrong.actor.dims.信任], [50, 35]);
    const rest = resolve('unwell', 'care_rest').actor;
    assert.deepEqual(rest.dims, { 信任: 58, 好感: 20 });
    assert.equal(rest.injury, 14);
    assert.deepEqual(rest.wounds, [{ label: '轻伤' }]);
    assert.ok(rest.energy > 30 && rest.stamina > 30);
    assert.equal(resolve('hungry_pilfer', 'gentle_reprimand').camp.resources.food, 12);
    const strict = resolve('hungry_pilfer', 'strict_discipline');
    assert.deepEqual([strict.camp.order, strict.actor.dims.信任], [60, 40]);
    for (const choice of ['gentle_reprimand', 'care_rest']) assert.equal(resolve('personal_friction', choice).camp.morale, 59);
    assert.deepEqual(resolve('unwell', 'expose_confront').camp.intrigue.clues, []);
    for (const kind of ['turncoat_sabotage', 'spy_infiltration']) {
        const { s, camp, actor } = resolve(kind, 'expose_confront');
        assert.equal(camp.order, 61);
        const [proof] = camp.intrigue.clues;
        assert.equal(proof.severity, 'proof');
        assert.deepEqual(proof.suspectIds, [actor.id]);
        assert.ok(act(s, 'expel', actor.id).ok);
        assert.equal(camp.order, 73);
    }
});

test('靠近目标时才掷感知，失败完全静默，同一时段只执行一次，不更改权威快照', () => {
    const s = fixture();
    const item = seedCampCaseChain(s, config);
    const { lotId, buildingId, id: nodeId, revealText } = item.keyNodes[0];
    const silent = { discovered: false, silent: true };
    const before = structuredClone(s);
    let rolls = 0;
    const check = (state, options) => tryProximityCaseDiscovery(state, config, { lotId, buildingId,
        abilityScore: (id, stat) => { rolls++; assert.equal(id, 'lead'); assert.equal(stat, 'wis'); return 10; }, ...options });
    assert.deepEqual(check(s, { lotId: 'wrong' }), silent);
    assert.equal(rolls, 0);
    const miss = Array.from({ length: 50 }, (_, seed) => seed).find(seed => !check(structuredClone(s), { seed }).discovered);
    assert.notEqual(miss, undefined);
    rolls = 0;
    assert.deepEqual(check(s, { seed: miss }), silent);
    assert.deepEqual(check(s, { seed: 'reroll' }), silent);
    assert.equal(rolls, 1);
    assert.deepEqual(s, before);
    s.clock.slot++;
    const hit = Array.from({ length: 50 }, (_, seed) => seed).find(seed => check(structuredClone(s), { seed }).discovered);
    const result = check(s, { seed: hit, lotId: undefined });
    assert.ok(result.discovered);
    assert.equal(result.revealText, revealText);
    assert.deepEqual(check(s, { seed: hit }), silent);
    assert.deepEqual(result.op, { v: 1, op: 'camp-case-discover', caseId: item.id, nodeId, channel: 'proximity' });
    assert.ok(applyCaseDiscoverOp(s, config, result.op).ok);
    assert.equal(item.status, 'active');
    assert.equal(listCampCaseViews(s)[0].keyNodes.length, 1);
});

test('两类新 op 只进扩展协议，草稿/持久化一致，拒绝越权字段、错误通道及离营调查', () => {
    const input = [turn([start, clock(4)])];
    const [item] = replayJournal(input, config).camp.intrigue.cases;
    const discover = { v: 1, op: 'camp-case-discover', caseId: item.id, nodeId: item.keyNodes.at(-1).id, channel: 'dialogue', passed: true };
    const resolve = { v: 1, op: 'camp-case-resolve', caseId: item.id, resolution: 'care_rest' };
    for (const op of [discover, resolve]) {
        assert.ok(validateOp(op).ok && ALL_SUPPORTED_OPS.includes(op.op) && !SUPPORTED_OPS.includes(op.op));
    }
    const forged = [{ ...discover, passed: false }, { ...discover, targetId: 'guard' }, { ...resolve, resolution: 'cheat' },
        { ...discover, nodeId: item.keyNodes[0].id }, { ...resolve, truthKind: 'unwell' }];
    const ops = [...forged, discover, resolve];
    const { preview, pendingRejected } = replayWithPendingDrafts(input, ops, config);
    assert.equal(pendingRejected.length, forged.length);
    assert.equal(preview.camp.intrigue.cases[0].status, 'resolved');
    assert.deepEqual(replayJournal([...input, turn(ops, '', 2)], config).camp.intrigue, preview.camp.intrigue);
    assert.deepEqual(replayWithPendingDrafts(input, [depart, discover, resolve], config).pendingRejected.map(r => r.reason), ['protagonist-away', 'protagonist-away']);
});

test('旧档缺省、序章、在营/委派/尖塔/归队、时段上限和日结基数', () => {
    const s = fixture();
    delete s.camp.intrigue;
    delete s.camp.order;
    assert.equal(readCampOrder(s.camp), 78);
    leave(s, ['guard']);
    assert.equal(isProtagonistAway(s), false);
    advanceCampOrderBySlots(s, 2);
    assert.equal(s.camp.order, 82);
    s.expeditions.byId.road.spire = {};
    assert.equal(isProtagonistAway(s), true);
    advanceCampOrderBySlots(s, 99);
    assert.equal(s.camp.order, 0);
    home(s);
    night(s);
    assert.equal(s.camp.order, 6);
    advanceCampOrderBySlots(s, 99);
    assert.equal(s.camp.order, 100);
    assert.equal(replay([clock(4)]).camp.order, 92);
    assert.equal(replay([depart, clock(4)]).camp.order, 66);
    const trip = replay([depart, clock(4), clock(4)]);
    assert.ok(trip.camp.order < 60 && computeOrderEfficiencyMult(trip.camp) < 1);
    assert.equal(replay([depart, clock(2)], '[surv:time|+2段|侦查]').camp.order, 66);
    assert.equal(replay([], '[surv:time|+2段|侦查]').camp.order, 82);
    const prologue = replayJournal([turn([{ ...start, prologue: true }, clock(2)])], config);
    assert.equal(prologue.camp.order, 78);
    assert.equal(appoint(prologue, 'guard').reason, 'camp-locked');
});

test('风险预估不改状态，不以预览泄密；拟派出代理与缺粮水、寒冷、议事不满、加班令', () => {
    const s = fixture();
    assert.equal(appoint(s, 'lead').ok, false);
    assert.equal(appoint(s, 'missing').ok, false);
    assert.ok(appoint(s, 'guard').ok);
    const before = structuredClone(s);
    const safe = evaluateAwayRisk(s, config, { squad: ['lead', 'b'] });
    assert.equal(safe.deputyName, '柯林');
    assert.equal(safe.stayingCount, 3);
    assert.equal(safe.orderDriftPerSlot, -1.5);
    assert.equal(safe.riskLevel, 'low');
    assert.deepEqual(s, before);
    s.camp.intrigue.hiddenRoles.guard = 'spy';
    assert.deepEqual(evaluateAwayRisk(s, config, { squad: ['lead', 'b'] }), safe);
    leave(s);
    advanceCampOrderBySlots(s, 2);
    assert.equal(s.camp.order, 72);
    delete s.camp.intrigue.hiddenRoles.guard;
    advanceCampOrderBySlots(s, 2);
    assert.equal(s.camp.order, 69);
    s.camp.resources.food = s.camp.resources.water = 0;
    s.camp.thermal = { frostbiteRisk: 0.55 };
    s.camp.activeEdict = 'overtime';
    s.council = { factionSatisfaction: { iron_guards: 10 } };
    const risk = evaluateAwayRisk(s, config, { squad: ['guard', 'a', 'b', 'c'] });
    assert.equal(risk.stayingCount, 0);
    assert.equal(risk.deputyInCamp, false);
    assert.equal(risk.riskLevel, 'high');
    assert.equal(risk.orderDriftPerSlot, -6);
    assert.ok(risk.tags.length >= 5);
    leave(s, ['lead', 'guard']);
    assert.equal(appoint(s, 'guard').reason, 'member-away');
    assert.ok(appoint(s, null).ok);
});

test('远程派工、加班令确定性抗命，拒单不改岗位；在营、正常信任及非法岗位不会伪造记录', () => {
    const overtime = { v: 1, op: 'edict', edictId: 'overtime' };
    const commands = [depart, assign, overtime];
    const s = replay(commands);
    assert.deepEqual(s.rejectedOps.map(o => o.reason), ['away-disobedience', 'away-disobedience']);
    assert.deepEqual(s.camp.intrigue.recentDisobey, replay(commands).camp.intrigue.recentDisobey);
    assert.equal(s.camp.intrigue.recentDisobey.length, 2);
    assert.equal(s.camp.assignments.guard, undefined);
    assert.equal(s.camp.activeEdict, 'none');
    assert.equal(replay([depart, { ...assign, post: 'missing' }]).camp.intrigue.recentDisobey.length, 0);
    const normal = replay([assign, overtime]);
    assert.equal(normal.camp.assignments.guard, post);
    assert.equal(normal.camp.activeEdict, 'overtime');
    normal.camp.order = 0;
    assert.equal(checkAwayDisobedience(normal, 'guard', 'assign', 'a').disobeyed, false);
    leave(normal);
    normal.camp.order = 55;
    normal.survivors.byId.guard.dims.信任 = 30;
    for (let i = 0; i < 100; i++) assert.equal(checkAwayDisobedience(normal, 'guard', 'assign', i).disobeyed, false);
    normal.camp.order = 15;
    for (let i = 0; i < 100; i++) checkAwayDisobedience(normal, 'guard', 'assign', i);
    assert.equal(normal.camp.intrigue.recentDisobey.length, 6);
});

test('效率阈值与跨日真实生产：看管撤岗不免口粮，错误看管日扣士气，不能自动复岗或任命', () => {
    assert.equal(computeOrderEfficiencyMult({ order: 60 }, true), 1);
    assert.equal(computeOrderEfficiencyMult({ order: 45 }, false), 1);
    assert.ok(computeOrderEfficiencyMult({ order: 44 }, false) < 1);
    assert.equal(computeOrderEfficiencyMult({ order: 0 }), 0.65);
    const s = replay([assign, deputy('guard')]);
    s.camp.order = 50;
    const baseline = settleCampDay(structuredClone(s), config).report;
    const remote = structuredClone(s);
    leave(remote);
    const reduced = settleCampDay(remote, config).report;
    assert.ok(reduced.produce.produced.food < baseline.produce.produced.food);
    assert.ok(act(s, 'detain', 'guard').ok);
    assert.equal(s.camp.assignments.guard, undefined);
    assert.deepEqual(s.camp.lots[post].workers, []);
    assert.equal(s.camp.intrigue.deputyId, null);
    assert.equal(appoint(s, 'guard').ok, false);
    assert.equal(applyCampAssign(s.camp, config, assign).ok, false);
    assert.equal(act(s, 'detain', 'guard').ok, false);
    const held = settleCampDay(s, config);
    assert.equal(held.report.consume.consumed.food, baseline.consume.consumed.food);
    assert.equal(held.report.produce.produced.food || 0, 0);
    assert.equal(held.report.moraleFinal, baseline.moraleFinal - 3);
    assert.equal(held.state.camp.assignments.guard, undefined);
    assert.ok(act(s, 'release', 'guard').ok);
    assert.equal(act(s, 'release', 'guard').ok, false);
});

test('真实招募检定后才抽身份；开局和最早两位保护、再次入队不重抽、同时至多一名', () => {
    const cfg = structuredClone(config);
    cfg.rules.recruitRequirements = { minFavor: 0, requireBed: false };
    cfg.starterVisitors = [...'abcdefg'].map(id => ({ id, name: `Scout${id}` }));
    const ops = [{ ...start, seed: 'seed1', protagonist: { name: 'Fort' } },
        ...cfg.starterVisitors.map(({ id }) => ({ v: 1, op: 'recruit', survivorId: id }))];
    const s = replayJournal([turn(ops)], cfg);
    assert.equal(s.survivors.byId.guard.campAdmission, 0);
    assert.deepEqual(s.camp.intrigue.hiddenRoles, { d: 'spy' });
    assert.equal(s.survivors.byId.d.campAdmission, 3);
    assert.equal(s.survivors.byId.a.campAdmission, undefined);
    assert.deepEqual(replayJournal([turn(ops)], cfg).camp.intrigue, s.camp.intrigue);
    const chain = [turn(ops), turn([deputy('d'), depart, clock(4), clock(4)], '', 2)];
    const mission = replayJournal(chain, cfg);
    assert.equal(mission.camp.intrigue.deputyId, 'd');
    assert.ok(mission.camp.intrigue.clues.length > 0);
    assert.deepEqual(mission.camp.intrigue, replayJournal(chain, cfg).camp.intrigue);
    const investigation = replayJournal([turn(ops), turn([action('interrogate', 'd'), action('detain', 'd'), action('expel', 'd')], '', 2)], cfg);
    assert.deepEqual(investigation.camp.intrigue.hiddenRoles, {});
    assert.equal(investigation.camp.order, 90);
    assert.equal(investigation.camp.morale, s.camp.morale + 4);
    const recruited = Object.values(s.survivors.byId).filter(m => m.status === 'member');
    for (let i = 0; i < 40; i++) {
        const next = person(`r${i}`);
        s.survivors.byId[next.id] = next;
        registerCampRecruits(s, [...recruited, next]);
    }
    assert.deepEqual(s.camp.intrigue.hiddenRoles, { d: 'spy' });
    let count = 0;
    for (let i = 0; i < 1000; i++) {
        const byId = { lead: person('lead'), a: person('a'), b: person('b'), c: person('c') };
        const sample = { camp: {}, survivors: { byId }, startConfig: { seed: `game${i}` } };
        registerCampRecruits(sample, [byId.a, byId.b, byId.c]);
        const roles = sample.camp.intrigue.hiddenRoles;
        assert.equal(roles.a || roles.b, undefined);
        if (roles.c) count++;
    }
    assert.ok(count > 100 && count < 180, `千次确定性抽样出现 ${count} 次`);
});

test('低信任或低好感需与士气/秩序压力叠加并持续；改善可回落', () => {
    const s = fixture();
    leave(s);
    s.survivors.byId.a.dims.信任 = 20;
    s.survivors.byId.b.dims.好感 = -15;
    s.camp.order = 45;
    night(s);
    assert.deepEqual(s.camp.intrigue.wavering, {});
    s.camp.order = 44;
    night(s);
    assert.deepEqual(s.camp.intrigue.wavering, { a: 25, b: 25 });
    s.camp.order = 80;
    night(s);
    assert.deepEqual(s.camp.intrigue.wavering, {});
    s.camp.morale = 44;
    s.survivors.byId.a.dims.信任 = 21;
    for (let i = 0; i < 3; i++) night(s);
    assert.deepEqual(s.camp.intrigue.hiddenRoles, {});
    night(s);
    assert.deepEqual(s.camp.intrigue.hiddenRoles, { b: 'turncoat' });
});

test('主角离营禁止六项调查和处置，看管/出征完全阻断潜伏行动及正文越权危机', () => {
    const remote = replay([depart, { v: 1, op: 'expel', survivorId: 'guard' }, action('execute', 'guard')]);
    assert.deepEqual(remote.rejectedOps.map(o => o.reason), ['protagonist-away', 'protagonist-away']);
    const s = fixture();
    s.camp.intrigue.hiddenRoles.a = 'spy';
    leave(s, ['lead', 'a']);
    for (const kind of INTRIGUE_ACTIONS) assert.equal(act(s, kind).reason, 'protagonist-away');
    for (let i = 0; i < 25; i++) night(s);
    assert.deepEqual(s.camp.intrigue.clues, []);
    home(s);
    assert.ok(act(s, 'detain').ok);
    assert.ok(isDetained(s.camp, 'a'));
    assert.equal(applyBodyIncidentTags(s, config, ['[surv:incident|rebellion|a|暴动]']).applied.length, 0);
    leave(s);
    const morale = s.camp.morale;
    for (let i = 0; i < 25; i++) night(s);
    assert.deepEqual(s.camp.incidents, []);
    assert.equal(s.camp.morale, morale);
});

test('匿名征兆 → 代理泄密 → 低秩序摊牌 → 既有战斗平叛接口；同种子一致', () => {
    function scenario() {
        const s = fixture();
        s.camp.intrigue.hiddenRoles.a = 'spy';
        s.threat = { active: { status: 'approaching', countdownSlots: 4 } };
        appoint(s, 'a');
        leave(s);
        until(s, () => s.camp.intrigue.clues.length);
        assert.equal(s.camp.incidents.length, 0);
        const first = s.camp.intrigue.clues[0];
        assert.equal(first.severity, 'hint');
        assert.ok(first.suspectIds.includes('a') && first.suspectIds.length === 3);
        assert.equal(first.actorId, undefined);
        until(s, () => s.camp.incidents.length);
        assert.equal(s.camp.incidents[0].kind, 'sabotage');
        assert.equal(s.camp.incidents[0].actorId, null);
        assert.equal(s.threat.active.status, 'arrived');
        assert.equal(s.threat.active.countdownSlots, 0);
        s.camp.order = 24;
        until(s, () => s.camp.incidents.some(i => i.kind === 'rebellion'));
        return s;
    }
    const s = scenario();
    assert.deepEqual(s.camp.intrigue, scenario().camp.intrigue);
    const battle = s.camp.incidents.find(i => i.kind === 'rebellion');
    const op = { v: 1, op: 'incident-resolve', incidentId: battle.id, resolution: 'combat-victory' };
    assert.ok(validateOp(op).ok && applyIncidentResolveOp(s, config, op).ok);
    assert.equal(applyIncidentResolveOp(s, config, op).ok, false);
    assert.equal(s.survivors.byId.a.status, 'hostile');
    assert.deepEqual(s.camp.intrigue.hiddenRoles, {});
});

test('设施、仓储、蓄电、外部威胁确实受损，首次破坏不直接摊牌', () => {
    for (const kind of ['building', 'food', 'power', 'intel']) {
        const s = fixture();
        s.camp.intrigue.hiddenRoles.a = 'turncoat';
        s.camp.resources = { food: kind === 'food' ? 5 : 0, power: kind === 'power' ? 3 : 0 };
        s.camp.lots = kind === 'building' ? { core: { building: {}, durability: 100 } } : {};
        s.threat = kind === 'intel' ? { active: { status: 'approaching', countdownSlots: 6 } } : null;
        leave(s);
        until(s, () => s.camp.incidents.length > 0);
        assert.deepEqual(s.camp.incidents.map(i => i.kind), ['sabotage']);
        if (kind === 'building') assert.equal(s.camp.lots.core.durability, 82);
        if (kind === 'food') assert.equal(s.camp.resources.food, 2);
        if (kind === 'power') assert.equal(s.camp.resources.power, 1);
        if (kind === 'intel') assert.equal(s.threat.active.countdownSlots, 4);
    }
});

test('暗查不损信任，连获强证逼急真凶；盘问生成单人铁证，有证处置清除暗线', () => {
    const s = fixture();
    s.camp.intrigue.hiddenRoles.a = 'spy';
    leave(s);
    until(s, () => s.camp.intrigue.clues.length >= 2);
    home(s);
    const [first, second] = s.camp.intrigue.clues;
    const audit = (clueId, targetId) => applyCampIntrigueActionOp(s, config, { action: 'audit', clueId, targetId });
    assert.equal(audit('bad', 'a').ok, false);
    assert.ok(audit(first.id, first.suspectIds.find(id => id !== 'a')).ok);
    assert.equal(first.suspectIds.length, 2);
    for (const clue of [first, second]) {
        assert.ok(audit(clue.id, 'a').ok);
        assert.equal(clue.severity, 'strong');
        assert.ok(clue.suspectIds.length >= 2);
    }
    assert.equal(s.survivors.byId.a.dims.信任, 75);
    const proof = act(s, 'interrogate').clue;
    assert.equal(proof.severity, 'proof');
    assert.deepEqual(proof.suspectIds, ['a']);
    assert.ok(s.camp.incidents.some(i => i.kind === 'assassination'));
    for (const kind of ['execute', 'expel']) {
        const clone = structuredClone(s);
        assert.ok(act(clone, kind).ok);
        assert.equal(clone.camp.order, 90);
        assert.equal(clone.camp.morale, s.camp.morale + 4);
        assert.equal(clone.camp.memberCount, 4);
        assert.deepEqual(clone.camp.intrigue.hiddenRoles, {});
        assert.deepEqual(clone.camp.intrigue.clues, []);
        assert.equal(clone.survivors.byId.a.status, kind === 'execute' ? 'dead' : 'wild');
        assert.equal(act(clone, kind).ok, false);
    }
});

test('错审连累挚友和同派系，别人的实锤不能用于处置，无证处置真实潜伏者也受罚', () => {
    const s = fixture();
    s.survivors.byId.a.traits = ['veteran'];
    s.survivors.byId.a.relationships = { b: { type: 'friend', affinity: 80 } };
    s.camp.intrigue.hiddenRoles.c = 'turncoat';
    assert.ok(act(s, 'interrogate').ok);
    assert.equal(s.survivors.byId.a.dims.信任, 57);
    assert.equal(s.survivors.byId.a.dims.好感, 28);
    assert.equal(s.survivors.byId.b.dims.信任, 65);
    assert.equal(s.council.factionSatisfaction.iron_guards, 50);
    const hidden = structuredClone(s);
    assert.ok(act(hidden, 'expel', 'c').ok);
    assert.equal(hidden.camp.order, 68);
    act(s, 'interrogate', 'c');
    for (const kind of ['expel', 'execute']) {
        const clone = structuredClone(s);
        assert.ok(act(clone, kind).ok);
        assert.equal(clone.camp.order, 68);
        assert.equal(clone.camp.morale, s.camp.morale - (kind === 'execute' ? 18 : 10));
        assert.equal(clone.council.factionSatisfaction.iron_guards, 30);
        assert.equal(clone.camp.intrigue.clues[0].severity, 'proof');
    }
});

test('NPC 自动处置排除看管、离队、极低信任与暗线角色，留守代理提高撞破概率', () => {
    const s = fixture();
    s.camp.intrigue.hiddenRoles.a = 'spy';
    s.survivors.byId.b.dims.信任 = 20;
    act(s, 'detain', 'c');
    leave(s, ['lead', 'guard']);
    const ev = { id: 'urgent1', status: 'active', kind: 'urgent', title: '走水' };
    s.events = { byId: { urgent1: ev } };
    assert.equal(evaluateAutonomousEventHandling(s, ev).reason, 'no-eligible-npc');
    assert.deepEqual(settleLeadAwayAutonomousEvents(s, config), []);
    assert.equal(evaluateDirectorEventPreconditions({ preconditions: { requiredInCampIds: ['c'] } }, s).ok, false);
    const base = fixture();
    base.camp.intrigue.hiddenRoles.a = 'spy';
    leave(base);
    let alone = 0, loyal = 0;
    for (let i = 0; i < 60; i++) {
        base.startConfig.seed = `night-${i}`;
        for (const id of [null, 'guard']) {
            const copy = structuredClone(base);
            appoint(copy, id);
            until(copy, () => copy.camp.intrigue.clues.length === 2);
            if (copy.camp.intrigue.clues[1].severity === 'strong') id ? loyal++ : alone++;
        }
    }
    assert.ok(loyal > alone);
});

test('简报高优展示秩序而不揭底，导演末条、零层系统消息分别注入伏笔', () => {
    const s = fixture();
    s.survivors.byId.a.name = '洛秋';
    s.camp.intrigue.hiddenRoles.a = 'spy';
    appoint(s, 'guard');
    leave(s);
    until(s, () => s.camp.intrigue.clues.length);
    const brief = formatCampBrief(s, config, 85);
    assert.match(brief, /秩序 78.*主角离营.*代理：柯林.*异常线索 1 条/);
    assert.doesNotMatch(brief, /间谍|叛变|洛秋|spy/);
    const [director, user] = buildDirectorPromptMessages({ state: s, config });
    const zero = buildSurvivalZeroLayerContextSegment(s, config);
    assert.equal(director.role, 'system');
    assert.equal(user.role, 'user');
    assert.equal(zero.role, 'system');
    for (const part of [user, zero]) {
        assert.match(part.content, /洛秋（间谍）.*巡夜簿.*言行破绽.*不在场矛盾.*严禁替玩家直接揭底剧透/);
    }
    assert.doesNotMatch(director.content, /洛秋（间谍）/);
});

async function mountCamp(t, state) {
    state.clock.mode = 'minute'; // 本夹具只处理治营与调查，使用已切换的营地。
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const ops = [];
    const panel = createCampPanel({
        global: dom.window,
        draftsStore: { enqueueOp: async (_, op) => {
            assert.ok(validateOp(op).ok);
            const result = op.op === 'camp-case-resolve' ? applyCaseResolveOp(state, config, op)
                : op.op === 'camp-case-discover' ? applyCaseDiscoverOp(state, config, op)
                : applyCampIntrigueActionOp(state, config, op);
            assert.ok(result.ok, result.reason);
            ops.push(op);
            return { ok: true };
        } },
        replayCampWithDrafts: async () => ({
            ok: true, config, scope: { sessionId: 'security', branchId: 'main', headTurnId: 't1' },
            pendingOps: ops, pendingItems: [], pendingRejected: [], preview: state, authoritative: state,
            snapshot: { status: 'published', turns: [turn([start])] },
        }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    assert.ok((await panel.open()).ok);
    const doc = dom.window.document;
    const query = selector => doc.querySelector(selector);
    const click = async selector => {
        const el = query(selector);
        assert.ok(el && !el.disabled, selector);
        el.click();
        await new Promise(resolve => setImmediate(resolve));
    };
    return { query, click, ops, panel };
}

test('营地治安：线索链接单人详情，治营按零层协议入队，流放须原地再确认', async t => {
    const state = fixture();
    const { camp } = state;
    camp.order = 56.5;
    camp.intrigue.hiddenRoles.a = 'spy';
    camp.intrigue.wavering.b = 'private-marker';
    state.survivors.byId.a.name = '陆秋';
    state.survivors.byId.b.name = '程荻';
    state.survivors.byId.c.name = '江岸';
    state.survivors.byId.visitor = { ...person('visitor'), status: 'visitor' };
    camp.intrigue.clues.push({ id: 'cl_1_0', summary: '巡夜簿有涂改。', severity: 'hint', suspectIds: ['a', 'b', 'c'], extra: 'private-marker' });
    camp.intrigue.recentDisobey = [1, 2, 3].map(day => ({ day, reason: `抗命记录${day}` }));
    const { query, click, ops, panel } = await mountCamp(t, state);
    const ledger = '.igs-ledger [data-camp-metric="order"]';
    assert.equal(query(`${ledger} .igs-chip-val`).textContent, '56.5');
    assert.equal(query(ledger).dataset.critical, '1');
    await click(ledger);
    const drawer = () => query('[data-drawer-pane="quests"][data-active="1"] .igs-security');
    const member = (key, id = 'a') => `[data-intrigue-action="${key}"][data-target-id="${id}"]`;
    const appointBtn = '[data-camp-action="camp-deputy"][data-target-id="a"]';
    const close = '[data-camp-action="interact-close"]';
    const auditBtn = '[data-intrigue-action="audit"]';
    assert.match(drawer().textContent, /营长在营/);
    assert.doesNotMatch(drawer().textContent, /代理：/);
    assert.match(drawer().textContent, /营地异动[\s\S]*异动[\s\S]*巡夜簿有涂改。/);
    assert.match(drawer().textContent, /抗命记录3[\s\S]*抗命记录2/);
    assert.doesNotMatch(drawer().outerHTML, /抗命记录1|visitor|hiddenRoles|wavering|private-marker|间谍|内鬼|嫌疑人|实锤|暗线|处决|叛变|spy|target-id="lead"/);
    const publicHtml = drawer().outerHTML;
    camp.intrigue.hiddenRoles = { b: 'spy' };
    await panel.refresh();
    assert.equal(drawer().outerHTML, publicHtml);
    camp.intrigue.hiddenRoles = { a: 'spy' };
    await click(auditBtn);
    assert.deepEqual(ops.at(-1), { v: 1, op: 'camp-intrigue-action', action: 'audit', clueId: 'cl_1_0' });
    assert.equal(drawer().querySelectorAll('.igs-security-names button').length, 2);
    assert.equal(drawer().querySelector('.igs-security-member,[data-camp-action="camp-deputy"],[data-target-id]'), null);
    await click('.igs-security-names [data-survivor-id="a"]');
    await click('[data-camp-interact-modal][data-target-id="a"] .igs-governance summary');
    assert.ok(query('.igs-governance details[open]'));
    assert.match(query('.igs-governance').textContent, /看管逐出流放/);
    assert.equal(query(member('interrogate')), null);
    assert.ok(query('.igs-member-sheet [data-camp-interact-topic]'));
    assert.doesNotMatch(query('.igs-member-sheet').textContent, /盘问|处决|间谍|内鬼|嫌疑人|实锤|暗线/);
    assert.equal(query(appointBtn), null);
    await click(close);
    await click(auditBtn);
    assert.match(drawer().textContent, /疑点/);
    await click('.igs-security-names [data-survivor-id="a"]');
    await click(member('detain'));
    assert.deepEqual(ops.at(-1), action('detain', 'a'));
    assert.equal(query(member('release')).textContent, '放行');
    assert.equal(query(member('interrogate')), null);
    camp.intrigue.clues.push({ id: 'cl_2', severity: 'proof', suspectIds: ['a'], summary: '核对了交接签字。' });
    await panel.refresh();
    assert.match(drawer().textContent, /确证/);
    assert.equal(drawer().querySelectorAll(auditBtn).length, 1);
    await click(member('release'));
    assert.deepEqual(ops.at(-1), action('release', 'a'));
    const n = ops.length;
    await click(member('execute'));
    assert.equal(query(member('execute')).textContent, '确认流放');
    query(member('execute')).blur();
    assert.equal(query(member('execute')).textContent, '流放');
    assert.equal(ops.length, n);
    await click(member('execute'));
    await click(member('execute'));
    assert.deepEqual(ops.at(-1), action('execute', 'a'));
    assert.equal(formatPendingOpLabel(ops.at(-1), config), '流放');
    assert.equal(query(member('execute')), null);
    assert.equal(query('[data-camp-interact-modal]'), null);
});

test('单人详情：无事时仅保留营地概况，治营始终折叠，逐出后关闭', async t => {
    const state = fixture();
    state.survivors.byId.guard.roleTitle = '警卫';
    appoint(state, 'guard');
    const { click, query, ops, panel } = await mountCamp(t, state);
    await click('[data-camp-metric="order"]');
    assert.doesNotMatch(query('.igs-security').textContent, /营地异动|暗查|间谍|内鬼|暗线/);
    assert.equal(query('.igs-security :is(h4,.igs-security-clue,.igs-security-names)'), null);
    state.camp.intrigue.clues.push({ id: 'cl_other', severity: 'hint', suspectIds: ['a'], summary: '仓房失物' });
    await panel.refresh();
    assert.doesNotMatch(query('.igs-security').textContent, /代理：/);
    await click('[data-camp-action="switch-tab"][data-tab="survivors"]');
    await click('.igs-camp-surv-select-hit[data-survivor-id="guard"]');
    assert.equal(query('.igs-member-sheet [data-camp-action="interact-deep-start"]').textContent, '剧情事件');
    assert.equal(query('.igs-governance details').open, false);
    await click('.igs-governance summary');
    assert.equal(query('.igs-governance details').open, true);
    await click('.igs-member-sheet [data-exp-passive]');
    assert.match(query('.igs-exp-passive-tip').textContent, /设施建造\/抢修/);
    state.survivors.byId.guard.dims.信任 = 54;
    await panel.refresh();
    assert.equal(query('.igs-exp-passive-tip'), null);
    assert.equal(query('.igs-governance details').open, false);
    await click('.igs-governance summary');
    await click('.igs-governance [data-intrigue-action="expel"]');
    assert.deepEqual(ops.at(-1), action('expel', 'guard'));
    assert.equal(query('[data-camp-interact-modal]'), null);
});

test('离营禁用暗查及处置；临时代理只读', async t => {
    const state = fixture();
    state.camp.intrigue.clues.push({ id: 'cl_2', severity: 'hint', summary: '巡夜记录不符。', suspectIds: ['a', 'guard'] });
    appoint(state, 'a');
    leave(state, ['lead', 'guard']);
    const { query, click, ops } = await mountCamp(t, state);
    await click('[data-camp-metric="order"]');
    const drawer = query('.igs-security');
    assert.match(drawer.textContent, /营长离营/);
    assert.ok(drawer.querySelector('[data-intrigue-action="audit"]').disabled);
    assert.equal(drawer.querySelector('[data-intrigue-action]:enabled'), null);
    await click('.igs-security-names [data-survivor-id="guard"]');
    assert.match(drawer.textContent, /代理：a/);
    assert.equal(query('[data-camp-action="camp-deputy"]'), null);
    await click('[data-camp-action="interact-close"]');
    await click('.igs-security-names [data-survivor-id="a"]');
    assert.ok(query('.igs-member-sheet .igs-camp-greet-line'));
    for (const action of ['send-npc-chat', 'interact-deep-start']) assert.ok(query(`.igs-member-sheet [data-camp-action="${action}"]`).disabled);
    assert.equal(query('.igs-governance [data-intrigue-action]:enabled'), null);
    assert.equal(query('[data-camp-action="camp-deputy"]'), null);
    assert.deepEqual(ops, []);
});

for (const standalone of [false, true]) {
    test(`出征代理（${standalone ? '独立' : '营地'}）：选定不单独写账，仅随亲征入队`, async t => {
        const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
        const scope = { sessionId: 'deputy', branchId: 'main', headTurnId: 't1' };
        const ops = [];
        const turns = [turn([start, { v: 1, op: 'clock-mode', mode: 'minute' }])];
        const preview = () => replayWithPendingDrafts(turns, ops, config, scope);
        const panel = (standalone ? createExpeditionPanel : createCampPanel)({
            global: dom.window,
            draftsStore: { enqueueOp: async (_, op) => { ops.push(op); return { ok: true }; } },
            replayCampWithDrafts: async () => ({ ok: true, config, scope, ...preview(), pendingOps: ops,
                pendingItems: [], snapshot: { status: 'published', turns } }),
            onSubmitBackgroundExpeditionTurn: async () => ({ ok: true }),
        });
        t.after(() => { panel.destroy(); dom.window.close(); });
        assert.ok((await panel.open()).ok);
        const query = selector => dom.window.document.querySelector(selector);
        if (!standalone) {
            query('.igs-camp-orders [data-tab="expedition"]').click();
            await new Promise(resolve => setImmediate(resolve));
        }
        const select = query('[data-exp-deputy]');
        assert.equal(select.value, '');
        select.value = 'guard';
        select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
        assert.deepEqual(ops, []);
        query(standalone ? '[data-exp-action="depart-led"]' : '[data-camp-action="exp-depart-squad"]').click();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(ops.map(op => [op.op, op.deputyId]), [['expedition-depart', 'guard']]);
        assert.deepEqual(preview().pendingRejected, []);
        assert.equal(preview().preview.camp.intrigue.deputyId, 'guard');
    });

    test(`出征特性（${standalone ? '独立' : '营地'}）：悬停、点按、关闭不误选，角色键盘可选`, async t => {
        const state = fixture();
        const guard = state.survivors.byId.guard;
        guard.roleTitle = '警卫';
        const specs = resolveSurvivorSpecialties(guard);
        const { click, query, panel } = await mountCamp(t, state);
        const doc = query('body').ownerDocument;
        const win = doc.defaultView;
        if (standalone) {
            panel.close();
            const planner = createExpeditionPanel({ global: win, replayCampWithDrafts: async () => ({ ok: true, preview: state, config }) });
            t.after(() => planner.destroy());
            await planner.open();
        } else await click('.igs-camp-orders [data-tab="expedition"]');
        const card = () => query('.igs-exp-member[data-member-id="guard"]');
        const chips = [...card().querySelectorAll('button[data-exp-passive]')];
        assert.deepEqual(chips.map(e => e.textContent), specs.map(s => s.name));
        assert.ok(!card().textContent.includes(specs[0].bonusLabel));
        const tip = () => query('.igs-exp-passive-tip');
        chips[0].dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));
        assert.equal(tip().textContent, specs[0].name + specs[0].bonusLabel);
        chips[0].click();
        chips[0].dispatchEvent(new win.MouseEvent('mouseout', { bubbles: true }));
        assert.equal(chips[0].dataset.passiveOpen, '1');
        assert.equal(tip().textContent, specs[0].name + specs[0].bonusLabel);
        assert.equal(card().dataset.selected, '0');
        doc.body.click();
        assert.equal(tip(), null);
        chips[1].click();
        assert.equal(tip().textContent, specs[1].name + specs[1].bonusLabel);
        win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
        assert.equal(tip(), null);
        assert.equal(card().getAttribute('aria-pressed'), 'false');
        for (const key of ['Enter', ' ']) {
            card().dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true }));
            assert.equal(card().dataset.selected, key === 'Enter' ? '1' : '0');
        }
    });
}

test('出征风险：代理留守、随行与小队代行实时切换，看管不计留守且不可出征', async t => {
    const state = fixture();
    act(state, 'detain', 'c');
    const { query, click } = await mountCamp(t, state);
    await click('.igs-camp-orders [data-tab="expedition"]');
    const risk = () => query('.igs-exp-away').textContent;
    const select = () => query('[data-exp-deputy]');
    assert.deepEqual([...select().options].map(o => o.value), ['', 'guard', 'a', 'b']);
    assert.match(risk(), /秩序 -3\/段/);
    select().value = 'guard';
    select().dispatchEvent(new (select().ownerDocument.defaultView.Event)('change', { bubbles: true }));
    assert.equal(select().value, 'guard');
    assert.equal(state.camp.intrigue.deputyId, null);
    assert.match(risk(), /离营风险 低[\s\S]*留守 3 人[\s\S]*秩序 -1.5\/段/);
    assert.equal(query('.igs-exp-member[data-member-id="c"]'), null);
    await click('.igs-exp-member[data-member-id="guard"]');
    assert.equal(select().value, '');
    assert.equal(select().querySelector('[value="guard"]'), null);
    assert.match(risk(), /留守 2 人[\s\S]*秩序 -3\/段/);
    await click('.igs-exp-member[data-member-id="lead"]');
    assert.equal(select(), null);
    assert.equal(risk(), '营长留守 · 秩序稳固');
    assert.equal(query('.igs-exp-launch [data-primary]').textContent, '小队代行');
    await click('.igs-exp-member[data-member-id="lead"]');
    assert.match(risk(), /离营风险/);
});

test('实景到达：未通过无提示、无草稿，同一时段不重检；下一时段成功只记一次', async t => {
    const state = fixture();
    const item = seedCampCaseChain(state, config);
    const [physical] = item.keyNodes;
    state.survivors.byId.lead.abilities = { wis: 12 };
    const findSeed = pass => Array.from({ length: 100 }, (_, i) => `lot-${i}`).find(seed =>
        tryProximityCaseDiscovery(structuredClone(state), config, { lotId: physical.lotId, seed, abilityScore: 12 }).discovered === pass);
    const { query, click, ops } = await mountCamp(t, state);
    const lot = `[data-camp-select-lot="${physical.lotId}"]`;
    const arrive = async () => {
        // 将点击目的地放在小人脚下，走真实的同步到达分支，不依赖定时器。
        const lead = query('[data-camp-roamer-id="lead"]');
        query(lot).dataset.lotX = parseFloat(lead.style.left);
        query(lot).dataset.lotY = parseFloat(lead.style.top) - 6;
        await click(lot);
    };
    state.startConfig.seed = findSeed(false);
    await arrive();
    state.startConfig.seed = findSeed(true);
    await arrive();
    assert.deepEqual(ops, []);
    assert.equal(query('[data-camp-toast]').textContent, '');
    state.clock.slot++;
    state.startConfig.seed = findSeed(true);
    await arrive();
    assert.ok(query('[data-camp-toast]').textContent.includes(physical.revealText));
    await arrive();
    assert.deepEqual(ops, [{ v: 1, op: 'camp-case-discover', caseId: item.id, nodeId: physical.id, channel: 'proximity' }]);
});

test('调查：仅公开已发现的关键点，备齐才可结案，不再手动开启旧任务', async t => {
    const state = fixture();
    const item = seedCampCaseChain(state, config);
    const [physical, witness, unseen] = item.keyNodes;
    const { panel, query, click, ops } = await mountCamp(t, state);
    await click('[data-camp-metric="order"]');
    const article = () => query('.igs-security-case');
    assert.equal(query('[data-camp-action="quest-start-case"]'), null);
    assert.doesNotMatch(query('[data-drawer-pane="quests"]').textContent, /追踪求救电波|追查夜袭血迹|追查失窃药品|搜寻走失同伴/);
    assert.equal(article().textContent.trim(), item.surfaceSummary);
    assert.equal(query('.igs-case-actions'), null);
    for (const node of [physical, witness]) {
        const channel = node === physical ? 'proximity' : 'dialogue';
        assert.ok(applyCaseDiscoverOp(state, config, { channel, caseId: item.id, nodeId: node.id,
            ...(channel === 'dialogue' ? { passed: true } : {}) }).ok);
        await panel.refresh();
        assert.ok(article().textContent.includes(node.revealText));
        assert.ok(!article().outerHTML.includes(unseen.revealText));
        assert.ok(!article().outerHTML.includes(item.hiddenTruth.truthKind));
    }
    assert.equal(article().querySelectorAll('button').length, 5);
    await click('[data-resolution="care_rest"]');
    assert.deepEqual(ops, [{ v: 1, op: 'camp-case-resolve', caseId: item.id, resolution: 'care_rest' }]);
    assert.equal(article(), null);
});
