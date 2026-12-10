import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { classifyShortageKind, settleDay } from '../src/survival/day-settle.js';
import { computeThreatCheckParams, previewThreatAutoDefense } from '../src/survival/tactical-check-engine.js';
import { createInitialCampState, recomputeCampDerived } from '../src/survival/camp-engine.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeBaseState(cfg, overrides = {}) {
    const camp = createInitialCampState(cfg, { name: '旧砖窑' });
    camp.established = true;
    camp.memberCount = 2;
    camp.beds = 4;
    camp.morale = 60;
    camp.resources = { ...camp.resources, food: 20, water: 20, wood: 20, scrap: 20, medicine: 4 };
    const state = {
        clock: { day: 3, slot: 3, slotIndex: 3, slotName: '夜晚', totalSlots: 15 },
        startConfig: { difficulty: 'standard', seed: 'day-settle-test' },
        camp,
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', injury: 0, stamina: 80, energy: 80, exhaustionDays: 0 },
                s1: { id: 's1', name: '苏禾', status: 'member', injury: 0, stamina: 80, energy: 80, exhaustionDays: 0 },
            },
        },
        chronicles: [],
        pendingBriefLines: [],
        ...overrides,
    };
    recomputeCampDerived(state.camp, cfg, { survivors: state.survivors, currentDay: 3 });
    return state;
}

test('T25: classifyShortageKind and defaultSettleInjury distinguish water-only, food-only, and dual shortages while keeping reason=shortage', () => {
    assert.equal(classifyShortageKind([{ resource: 'water', deficit: 2 }]), 'water');
    assert.equal(classifyShortageKind([{ resource: 'food', deficit: 2 }]), 'food');
    assert.equal(classifyShortageKind([{ resource: 'food', deficit: 1 }, { resource: 'water', deficit: 2 }]), 'both');
    assert.equal(classifyShortageKind([{ resource: 'wood', deficit: 3 }]), null);

    const cfg = getConfig();

    // 1. 仅断水（口粮充足、净水归零）
    const waterState = makeBaseState(cfg);
    waterState.camp.resources.food = 30;
    waterState.camp.resources.water = 0;
    waterState.camp.consecutiveStarvationDays = 2;
    waterState.survivors.byId.lead.injury = 90;
    waterState.survivors.byId.s1.injury = 90;
    const waterRes = settleDay(waterState, cfg, { sessionId: 't25-water', settledDay: 3, nextDay: 4 });
    assert.equal(waterRes.ok, true);
    assert.equal(waterRes.report.injury.deaths.length, 2);
    for (const d of waterRes.report.injury.deaths) {
        assert.equal(d.reason, 'shortage', 'legacy reason=shortage must be preserved');
        assert.equal(d.shortageKind, 'water', 'water-only shortage must tag shortageKind=water');
    }
    assert.equal(waterRes.state.camp.gameOver.reason, 'shortage');
    assert.equal(waterRes.state.camp.gameOver.shortageKind, 'water');
    assert.equal(waterRes.state.camp.gameOver.title, '断水绝源 · 避难所陷落');
    assert.ok(waterRes.state.camp.gameOver.summary.includes('断水'), 'water summary must cite 断水');
    assert.ok(!waterRes.state.camp.gameOver.summary.includes('断粮'), 'water-only summary must not mention 断粮');

    // 2. 仅断粮（净水充足、口粮归零）
    const foodState = makeBaseState(cfg);
    foodState.camp.resources.food = 0;
    foodState.camp.resources.water = 30;
    foodState.camp.consecutiveStarvationDays = 2;
    foodState.survivors.byId.lead.injury = 90;
    const foodRes = settleDay(foodState, cfg, { sessionId: 't25-food', settledDay: 3, nextDay: 4 });
    assert.equal(foodRes.report.injury.deaths[0].reason, 'shortage');
    assert.equal(foodRes.report.injury.deaths[0].shortageKind, 'food');
    assert.equal(foodRes.state.camp.gameOver.title, '断粮绝炊 · 避难所陷落');
    assert.ok(foodRes.state.camp.gameOver.summary.includes('断粮'));
    assert.ok(!foodRes.state.camp.gameOver.summary.includes('断水'));

    // 3. 双断供（口粮与净水双双归零）
    const bothState = makeBaseState(cfg);
    bothState.camp.resources.food = 0;
    bothState.camp.resources.water = 0;
    bothState.camp.consecutiveStarvationDays = 2;
    bothState.survivors.byId.lead.injury = 90;
    const bothRes = settleDay(bothState, cfg, { sessionId: 't25-both', settledDay: 3, nextDay: 4 });
    assert.equal(bothRes.report.injury.deaths[0].reason, 'shortage');
    assert.equal(bothRes.report.injury.deaths[0].shortageKind, 'both');
    assert.equal(bothRes.state.camp.gameOver.title, '断粮绝水 · 避难所陷落');
});

test('T26: members who die during day settlement (burnout or shortage) are removed from exhaustedNames and briefLines', () => {
    const cfg = getConfig();
    const state = makeBaseState(cfg);
    // 常规排班已启用低体精自动调休（方案 A），过劳致死场景需显式切至战时加班排班
    state.camp.activeEdict = 'overtime';
    // s1 体力精力归零且重伤 90%，本轮会因过劳直接阵亡；lead 仅体力归零且无伤，存活并保持透支
    state.camp.assignments = { s1: 'lot-1a', lead: 'lot-1b' };
    state.survivors.byId.s1.stamina = 0;
    state.survivors.byId.s1.energy = 0;
    state.survivors.byId.s1.injury = 90;
    state.survivors.byId.s1.exhaustionDays = 2;
    state.survivors.byId.lead.stamina = 5;
    state.survivors.byId.lead.energy = 5;
    state.survivors.byId.lead.injury = 0;

    const res = settleDay(state, cfg, { sessionId: 't26-dead-exhaust', settledDay: 3, nextDay: 4 });
    assert.equal(res.state.survivors.byId.s1.status, 'dead');
    assert.equal(res.state.survivors.byId.lead.status, 'member');
    assert.ok(!res.report.injury.exhaustedNames.includes('苏禾'), 'dead member must not appear in exhaustedNames');
    assert.ok(res.report.injury.exhaustedNames.includes('林野'), 'living exhausted member should remain in exhaustedNames');
    const exhaustBrief = res.report.briefLines.find((l) => l.includes('亟需撤岗休整')) || '';
    assert.ok(!exhaustBrief.includes('苏禾'), 'dead member must not be told to rest in briefLines');
    assert.ok(exhaustBrief.includes('林野'));

    // 另一场景：因断供而非过劳阵亡，但同日体精归零 -> 同样从 exhaustedNames 剔除
    const state2 = makeBaseState(cfg);
    state2.camp.resources.food = 0;
    state2.camp.resources.water = 0;
    state2.camp.consecutiveStarvationDays = 2;
    state2.survivors.byId.s1.stamina = 0;
    state2.survivors.byId.s1.energy = 50;
    state2.survivors.byId.s1.injury = 75; // burnout +16 -> 91, shortage +20 -> 100 (dies in defaultSettleInjury)
    state2.survivors.byId.s1.exhaustionDays = 2;
    const res2 = settleDay(state2, cfg, { sessionId: 't26-shortage-dead', settledDay: 3, nextDay: 4 });
    assert.equal(res2.state.survivors.byId.s1.status, 'dead');
    assert.ok(!res2.report.injury.exhaustedNames.includes('苏禾'), 'shortage-dead member must also be excluded from exhaustedNames');
});

test('T23: facilities at 0% durability halt daily production for both staffed (farm) and unstaffed-or-staffed (well) buildings', () => {
    const cfg = getConfig();
    // 对照组：完好度 100% 正常产出净水与口粮
    const intactState = makeBaseState(cfg);
    intactState.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    intactState.camp.lots['lot-1a'].durability = 100;
    intactState.camp.lots['lot-1b'].building = { buildingId: 'farm', level: 1 };
    intactState.camp.lots['lot-1b'].durability = 100;
    intactState.camp.assignments = { lead: 'lot-1a', s1: 'lot-1b' };
    recomputeCampDerived(intactState.camp, cfg, { survivors: intactState.survivors, currentDay: 3 });
    const intactRes = settleDay(intactState, cfg, { sessionId: 't23-dur100', settledDay: 3, nextDay: 4 });
    assert.ok((intactRes.report.produce.produced.water || 0) > 0, '100% durability well should produce water');
    assert.ok((intactRes.report.produce.produced.food || 0) > 0, '100% durability farm should produce food');

    // 实验组：完好度 0% 损毁停工，净水与口粮产出均为 0
    const brokenState = makeBaseState(cfg);
    brokenState.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    brokenState.camp.lots['lot-1a'].durability = 0;
    brokenState.camp.lots['lot-1b'].building = { buildingId: 'farm', level: 1 };
    brokenState.camp.lots['lot-1b'].durability = 0;
    brokenState.camp.assignments = { lead: 'lot-1a', s1: 'lot-1b' };
    recomputeCampDerived(brokenState.camp, cfg, { survivors: brokenState.survivors, currentDay: 3 });

    const brokenRes = settleDay(brokenState, cfg, { sessionId: 't23-dur0', settledDay: 3, nextDay: 4 });
    assert.equal(brokenRes.report.produce.produced.water || 0, 0, '0% durability well must produce 0 water');
    assert.equal(brokenRes.report.produce.produced.food || 0, 0, '0% durability farm must produce 0 food');
});

test('T20 / R35: previewThreatAutoDefense hides spoilers at intel 0 and gives same-source quantitative forecast at intel >= 1', () => {
    const cfg = getConfig();
    const state = makeBaseState(cfg);
    state.camp.defense = 12;
    state.camp.deployedPreps = [];
    const threat = {
        id: 'thr_r35_1',
        archetype: 'acid_rain',
        title: '黄绿强酸腐蚀暴雨',
        severity: 24,
        intelLevel: 0,
        maxIntel: 3,
        status: 'arrived',
        counterIds: ['acid_tarps', 'charcoal_filter', 'gasmask_serum'],
        weaknessText: '防酸油布可护住菜圃与屋顶',
    };
    state.threat = { active: threat, history: [] };

    // 情报 0 级：不剧透灾种/真名/弱点/DC
    const pv0 = previewThreatAutoDefense(state, cfg, threat);
    assert.equal(pv0.ok, true);
    assert.equal(pv0.isUnknown, true);
    assert.equal(pv0.defense, 12);
    assert.equal(pv0.prepRatioText, '0/3');
    assert.ok(pv0.warningText.includes('未侦明'));
    const serialized0 = JSON.stringify(pv0);
    assert.ok(!serialized0.includes('acid_rain'), 'intel 0 forecast must not leak archetype');
    assert.ok(!serialized0.includes('黄绿强酸'), 'intel 0 forecast must not leak threat title');
    assert.ok(!serialized0.includes('防酸油布'), 'intel 0 forecast must not leak weakness');

    // 情报 >= 1 级且防线薄弱 -> 与 computeThreatCheckParams 同源量化预测
    threat.intelLevel = 1;
    const params1 = computeThreatCheckParams(state, threat);
    const pv1 = previewThreatAutoDefense(state, cfg, threat);
    assert.equal(pv1.ok, true);
    assert.equal(pv1.isUnknown, false);
    assert.equal(pv1.defense, params1.defense);
    assert.equal(pv1.severity, params1.severity);
    assert.equal(pv1.dc, params1.dc);
    assert.equal(pv1.prepBonus, params1.prepBonus);
    assert.equal(pv1.defenseBonus, params1.defenseBonus);
    assert.ok(['稳住守住', '苦战险守', '防线重创'].includes(pv1.predictedLabel));
    assert.ok(pv1.riskItems.length >= 1);

    // 情报满 + 克制工事齐备 + 高防御 -> 预测提升为「稳住守住」
    threat.intelLevel = 3;
    state.camp.defense = 48;
    state.camp.deployedPreps = ['acid_tarps', 'charcoal_filter'];
    const pvHigh = previewThreatAutoDefense(state, cfg, threat);
    assert.equal(pvHigh.isUnknown, false);
    assert.equal(pvHigh.tier, 'steady');
    assert.equal(pvHigh.predictedLabel, '稳住守住');
    assert.ok(pvHigh.holdChancePct >= 55);
});
