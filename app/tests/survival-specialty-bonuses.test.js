import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildProtagonistProfile } from '../src/survival/protagonist-profile.js';
import { buildSurvivorRelationshipProfile } from '../src/survival/survivor-engine.js';
import {
    resolveSurvivorSpecialties, getBuildingSpecialtyBonus, getSkillCheckSpecialtyBonus,
    getExpeditionPartySpecialtyBonuses, buildAllySpecialtyCombatPassive,
} from '../src/survival/specialty-bonuses.js';
import { createInitialCampState, recomputeCampDerived, settleCampDay } from '../src/survival/camp-engine.js';
import { previewCampSkillCheck, runCampSkillCheck } from '../src/survival/camp-skill-check.js';
import { applyBuildingUseOp, getBuildingUseView } from '../src/survival/building-use-engine.js';
import { applyEventResolveOp, createInitialEventsState } from '../src/survival/camp-events.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import {
    planExpedition, applyExpeditionChoice, applyExpeditionQuickStep, applyCombatReportOp,
    settleSingleDelegatedExpedition,
} from '../src/survival/expedition-planner.js';
import { buildSurvivalCombatSetup } from '../src/survival/survival-combat-session.js';
import { createBattle, applyAction, seedFor } from '../src/combat/engine.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const member = (id, roleTitle = '') => ({ id, name: id, roleTitle, status: 'member', wounds: [] });
const mechanic = member('s_g', '机械师');
const scout = member('s_y', '斥候');
const medic = member('s_m', '医护');

test('显式擅长优先；普通成员与在野访客的职业擅长和人际面板同序', () => {
    const lead = buildProtagonistProfile({ occupation: '拾荒木工' });
    assert.deepEqual(resolveSurvivorSpecialties(lead).map((s) => s.name), ['木作搭建', '慧眼拾荒', '营地百工']);
    for (const s of [mechanic, scout, medic, { ...mechanic, roleTitle: '木匠', status: 'wild' }]) {
        const names = buildSurvivorRelationshipProfile(s).sheet.strong.map((label) => label.split(' ')[0]);
        assert.deepEqual(resolveSurvivorSpecialties(s).map((sp) => sp.name), names);
    }
    const custom = { ...medic, specialties: ['工程抢修'] };
    const result = resolveSurvivorSpecialties(custom);
    assert.equal(result.length, 1);
    assert.equal(result[0].id, 'spec_field_repair');
    result[0].tags.length = 0;
    assert.ok(resolveSurvivorSpecialties(custom)[0].tags.includes('repair'));
    assert.deepEqual(resolveSurvivorSpecialties(member('s')), []);
    assert.equal(buildAllySpecialtyCombatPassive({}), null);
});

test('职业名优先于履历和模糊关键词，原有电工与猎手称呼仍匹配旧专精', () => {
    for (const [roleTitle, tags] of [
        ['暗巷猎手', ['stealth', 'recon', 'breakout']], ['磁暴电工', ['engineering', 'maintenance', 'salvage']],
        ['机犬驯手', ['defense', 'salvage', 'recon']], ['短波联络员', ['social', 'recruit', 'recon']],
    ]) {
        const specs = resolveSurvivorSpecialties({ roleTitle, bio: '曾在军医院工作' });
        assert.deepEqual(specs.map(s => s.id), buildProtagonistProfile({ occupation: roleTitle }).specialties.map(s => s.id));
        for (const tag of tags) assert.ok(specs.some(s => s.tags.includes(tag)), `${roleTitle}: ${tag}`);
    }
    for (const roleTitle of ['电工', '老电工']) assert.equal(resolveSurvivorSpecialties({ roleTitle })[0].name, '工程抢修');
    for (const roleTitle of ['猎手', '流浪猎手']) assert.equal(resolveSurvivorSpecialties({ roleTitle })[0].name, '荒原侦察');
});

test('六维和专精按人叠乘一次：施工、医疗、驻防和日结产出', () => {
    const camp = createInitialCampState(config);
    const builder = { ...member('b', '木匠'), abilities: { str: 14 } };
    const guard = { ...member('g', '退役工兵'), injury: 10, lightInjuryDays: 2 };
    const state = { camp, clock: { day: 1 }, survivors: { byId: { b: builder, g: guard, s_m: structuredClone(medic), s_g: structuredClone(mechanic) } } };
    const [a, b, c, d] = Object.values(camp.lots).filter((lot) => !lot.building);
    a.building = { buildingId: 'clinic', level: 1 };
    b.building = { buildingId: 'salvage_shed', level: 1 };
    c.building = { buildingId: 'wall', level: 1 };
    d.project = { buildingId: 'well', targetLevel: 1, status: 'building', buildDays: 3, progress: 0 };
    camp.assignments = { s_m: a.id, s_g: b.id, g: c.id, b: `build:${d.id}` };
    recomputeCampDerived(camp, config, state);
    assert.equal(a.efficiencyMult, 1.25);
    assert.equal(b.efficiencyMult, 1.2);
    assert.equal(c.efficiencyMult, 1.15);
    assert.equal(camp.defense, 17);
    assert.equal(d.project.buildPower, 1.44);
    assert.equal(getBuildingSpecialtyBonus(scout, { id: 'workshop' }).mult, 1);
    assert.equal(getBuildingSpecialtyBonus(medic, { category: 'medical' }, { isConstruction: true }).mult, 1);
    const day = settleCampDay(state, config);
    assert.equal(day.state.camp.lots[d.id].project.progress, 1.44);
    assert.equal(day.report.produce.produced.wood, 8.4);
    // 医疗岗位效率已在上方验证，日结只结算连续三天的轻伤自然恢复。
    assert.deepEqual(day.report.injury.healed, [{ survivorId: 'g', name: 'g', recovered: 1, remaining: 9 }]);
    assert.equal(day.state.survivors.byId.g.injury, 9);
});

test('真实营地面板派工备选显示专精对口，不为无关岗位标注', async () => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const turns = [{ turnId: 't-1', parentTurnId: null, ordinal: 1, body: '', input: formatTurnBlock({
        batchId: 'b-init', ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'specialty' }],
    }).block }];
    const scope = { sessionId: 'specialty', branchId: 'main', headTurnId: 't-1' };
    const preview = replayJournal(turns, config, scope);
    preview.survivors.byId.s_m = structuredClone(medic);
    preview.camp.lots['lot-1a'].building = { buildingId: 'clinic', level: 1 };
    preview.camp.lots['lot-1b'].building = { buildingId: 'well', level: 1 };
    const panel = createCampPanel({
        global: dom.window, draftsStore: createDraftsStore({ indexedDB: null }),
        replayCampWithDrafts: async () => ({ ok: true, config, scope, preview, authoritative: preview,
            pendingItems: [], pendingOps: [], snapshot: { status: 'published', turns } }),
    });
    try {
        await panel.open({ viewMode: 'desk', lotId: 'lot-1a' });
        const doc = dom.window.document;
        assert.match(doc.querySelector('option[value="s_m"]').textContent, /专精对口 · 战地急救 \+25%/);
        doc.querySelector('[data-camp-select-lot="lot-1b"]').click();
        assert.doesNotMatch(doc.querySelector('option[value="s_m"]').textContent, /专精对口/);
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('检定预览与落骰一致，队伍选最高不叠加，保留普通加值和原始骰点', () => {
    const grit = { specialties: ['废土求生'] };
    const opts = { stat: 'cha', dc: 14, score: 12, bonus: 1, seed: 'social' };
    const basic = runCampSkillCheck(opts);
    const party = [grit, medic, scout];
    const preview = previewCampSkillCheck({ ...opts, party });
    const result = runCampSkillCheck({ ...opts, party });
    assert.equal(result.roll, basic.roll);
    assert.equal(result.total, basic.total + 2);
    assert.equal(preview.chancePct, basic.chancePct + 10);
    assert.equal(preview.badgeText, result.badgeText);
    assert.match(result.badgeText, /魅力判定 · 专精加持\(废土交涉\)/);
    assert.doesNotMatch(result.badgeText, /dc|d20/i);
    assert.equal(runCampSkillCheck({ ...opts, survivor: grit }).total, basic.total + 1);
    assert.equal(runCampSkillCheck({ ...opts, state: { survivors: { byId: { lead: medic } } } }).total, result.total);
    assert.equal(getSkillCheckSpecialtyBonus(party, { stat: 'dex' }).actorName, scout.name);
    assert.equal(getSkillCheckSpecialtyBonus(mechanic, { tags: ['repair'] }).bonus, 2);
    assert.equal(getSkillCheckSpecialtyBonus({ specialties: ['药剂调配'] }, { stat: 'wis' }).bonus, 2);
    assert.deepEqual(runCampSkillCheck({ ...opts, survivor: mechanic }), basic);
});

test('设施拆拣和谈心事件：同骰差两点时，情境标签使主角专精改变实际结算', () => {
    // 这两个固定种子下，敏捷和感知均为 10 时，基础结果分别为 9/11、10/12。
    const run = (specialties) => {
        const lead = { ...member('lead'), abilities: { dex: 10, wis: 10 }, specialties };
        const camp = createInitialCampState(config);
        const state = { camp, clock: { day: 1 }, survivors: { byId: { lead } }, events: createInitialEventsState() };
        const lotId = 'lot-1a';
        camp.lots[lotId].building = { buildingId: 'salvage_shed', level: 1 };
        const actionId = 'salvage_sort';
        const preview = getBuildingUseView(state, config, lotId).actions.find((a) => a.id === actionId).checkPreview;
        const scrap = camp.resources.scrap;
        const use = applyBuildingUseOp(state, config, { lotId, actionId }, { sessionId: 'camp-14' });
        assert.ok(use.ok);
        state.events.byId.ev_confide = { id: 'ev_confide', code: 'npc_confide', title: '谈心', status: 'active', choices: [{
            id: 'listen_warm', label: '察言观色顺藤追问', effects: { favorDelta: 5, morale: 3 },
            check: { tags: ['social'], stat: 'wis', dc: 12, grantsThreatClue: true, failEffects: { favorDelta: 2, morale: 1 } },
        }] };
        const morale = camp.morale;
        const event = applyEventResolveOp(state, config, {
            eventId: 'ev_confide', choiceId: 'listen_warm',
        }, { sessionId: 'camp-6' });
        assert.ok(event.ok);
        return { preview, use: use.check.passed, event: event.checkOutcome.passed,
            scrap: camp.resources.scrap - scrap, morale: camp.morale - morale };
    };
    const base = run([]);
    const skilled = run(['拆解回收', '废土交涉']);
    assert.equal(skilled.preview.specialtyBonus, 2);
    assert.match(skilled.preview.badgeText, /专精加持\(拆解回收\)/);
    assert.equal(skilled.preview.chancePct, base.preview.chancePct + 10);
    assert.deepEqual([base.use, base.event], [false, false]);
    assert.deepEqual([skilled.use, skilled.event], [true, true]);
    assert.deepEqual([base.scrap, skilled.scrap], [0, 2]);
    assert.deepEqual([base.morale, skilled.morale], [1, 3]);
});

function outing(nodes, members = [member('lead'), mechanic, medic, scout]) {
    const dest = config.destinations[0];
    const exp = { expId: 'e', status: 'active', mode: 'led', seed: 'specialty', destId: dest.id, destName: dest.name,
        squad: members.map((s) => s.id), leader: members[0].id, nodes, currentNodeIndex: 0, collectedLoot: {} };
    const state = { clock: { day: 12 }, camp: createInitialCampState(config),
        survivors: { byId: Object.fromEntries(members.map((s) => [s.id, structuredClone(s)])) },
        regions: { totalExpeditions: 3, progressById: { [dest.id]: { progress: 0, exploreCount: 1 } } },
        expeditions: { byId: { e: exp }, ops: [] } };
    return { state, exp, dest };
}

test('队员侦察提高遇人概率与探索度，搜刮只放大正数建材并向上取整', () => {
    const { state, exp, dest } = outing([{ kind: 'loot', loot: { scrap: 6, wood: 2, food: 3 } }]);
    const plan = (base) => planExpedition({ ...dest, survivorChance: base }, exp.squad, state.clock, 'day|e', undefined, { state });
    assert.equal(plan(0.3).effectiveSurvivorChance, 0.36);
    assert.equal(plan(0.8).effectiveSurvivorChance, 0.85);
    assert.equal(getExpeditionPartySpecialtyBonuses([scout, scout]).clueProgressMult, 1.2);
    const before = state.camp.resources.scrap;
    assert.ok(applyExpeditionChoice(state, config, { expId: 'e', index: 0, choice: 'take' }).ok);
    assert.deepEqual(exp.collectedLoot, { scrap: 8, wood: 3, food: 3 });
    assert.equal(state.camp.resources.scrap, before + 8);
    assert.equal(exp.regionProgressResult.progress, 60);
    assert.match(exp.summary, /荒原侦察.*拆解回收/);
});

test('快速探索真实触发突围专精和急救缓冲，不改原有检定随机序列', () => {
    const run = (withMedic, i) => {
        const { state } = outing([{ kind: 'enemy', enemyName: '劫匪' }, { kind: 'loot' }], [member('lead'), scout, withMedic ? medic : member('s_m')]);
        const { stepResult } = applyExpeditionQuickStep(state, config, { expId: 'e', action: 'breakout' }, { sessionId: `s${i}`, getAbilityScore: () => 6 });
        return { check: stepResult.check, injury: state.survivors.byId[stepResult.actorId].injury };
    };
    for (let i = 0; i < 20; i += 1) {
        const base = run(false, i);
        if (!base.injury) continue;
        const treated = run(true, i);
        assert.equal(treated.check.specialtyName, '潜行摸哨');
        assert.equal(treated.check.roll, base.check.roll);
        assert.equal(base.injury, 10);
        assert.equal(treated.injury, 5);
        return;
    }
    assert.fail('未找到突围失手样本');
});

test('战报清创限于匹配小队的一处新伤，不删除旧伤，也不复活', () => {
    const { state } = outing([{ kind: 'enemy', combatId: 'c' }, { kind: 'loot' }]);
    state.survivors.byId.lead.wounds.push({ label: '旧伤' });
    applyCombatReportOp(state, config, { combatId: 'c', outcome: 'victory', wounds: [
        { survivorId: 'lead', label: '重度战伤', severity: 'heavy' },
        { survivorId: 's_g', label: '擦伤' }, { survivorId: 's_y', label: '阵亡', dead: true },
    ] });
    assert.equal(state.survivors.byId.lead.wounds[0].label, '旧伤');
    assert.equal(state.survivors.byId.lead.wounds[1].severity, 'light');
    assert.equal(state.survivors.byId.s_g.wounds.length, 1);
    assert.equal(state.survivors.byId.s_y.status, 'dead');
    assert.ok(state.pendingBriefLines.some((line) => line.includes('战地急救')));
});

test('代行小队独立结算侦察进度和建材，不借用营地成员', () => {
    const { state, exp } = outing([], [mechanic, scout]);
    exp.mode = 'delegated';
    const result = settleSingleDelegatedExpedition(state, config, exp, { getAbilityScore: () => 18 });
    assert.equal(result.regionProgress.progress, 42);
    assert.match(exp.summary, /拆解回收/);
    assert.doesNotMatch(exp.summary, /战地急救/);
});

function battle(allies) {
    const built = buildSurvivalCombatSetup({ combatId: 'test_cbt', enemyThreat: 15,
        protagonist: { id: 'lead', name: '阿光', wounds: ['旧伤', '旧伤', '旧伤'] }, allies });
    const result = createBattle(built.setup, seedFor('test_cbt'));
    assert.equal(result.ok, true, result.reason);
    return result;
}

test('真实战斗只触发头号专精：工程全队格挡、侦察全敌易伤', () => {
    const { state, events } = battle([mechanic, scout]);
    assert.equal(events.filter((e) => e.passiveId === 'ally_specialty').length, 2);
    for (const u of Object.values(state.units)) {
        if (u.side === 'ally') {
            assert.ok(u.block >= 5);
            assert.ok(events.some((e) => e.type === 'block' && e.target === u.id && e.amount === 5 && e.source.id === 'ally_specialty'));
        } else assert.equal(u.statuses.vulnerable, 1);
    }
});

test('真实回合结束医疗回复最低血量友军，交涉队友开局获得力量', () => {
    const { state, events } = battle([medic, { ...mechanic, specialties: ['废土交涉'] }]);
    assert.ok(events.some((e) => e.type === 'status' && e.status === 'strength' && e.stacks === 1 && e.source.id === 'ally_specialty'));
    const turn = applyAction(state, { type: 'end-turn' });
    assert.ok(turn.ok);
    assert.ok(turn.events.some((e) => e.type === 'heal' && e.amount === 4 && e.source.id === 'ally_specialty'));
});
