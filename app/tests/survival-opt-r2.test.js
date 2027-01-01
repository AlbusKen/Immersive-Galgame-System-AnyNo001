import { recruitFixture } from './survival-director-fixture.js';
// R2 核心引擎稳态重构：定向单元测试 + 含 2 波威胁与自动调休循环的 16 天确定性模拟回归
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import {
    createInitialCampState,
    applyBuildStart,
    applyCampAssign,
    recomputeCampDerived,
    transitionProjectWorkersOnComplete,
} from '../src/survival/camp-engine.js';
import { settleDay } from '../src/survival/day-settle.js';
import { settleFacilityWearAndMaintenance } from '../src/survival/industry-engine.js';
import {
    applyCampWorkStartOp,
    applyCampWorkCompleteOp,
    advanceWorkQueueBySlots,
    createInitialThreatState,
} from '../src/survival/threat-intel-engine.js';
import { resolveThreatArrivalOp } from '../src/survival/tactical-check-engine.js';
import { createSurvivalCombatSession, normalizeEnemyDisplayName } from '../src/survival/survival-combat-session.js';
import {
    createInitialEventsState,
    applyEventResolveOp,
} from '../src/survival/camp-events.js';
import { createInitialMegaprojectState } from '../src/survival/megaproject-engine.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true, 'sample config should validate');
    return res.value;
}

function loadDoomsdayCardConfig() {
    const raw = JSON.parse(fs.readFileSync('E:/xiangmu/奶龙王一键制卡/output/末日求生卡/survival_config.json', 'utf8'));
    const res = validateSurvivalConfig(raw);
    assert.equal(res.ok, true, `survival_config.json should validate: ${JSON.stringify(res.errors || [])}`);
    return res.value;
}

function makeTestCampState(config, overrides = {}) {
    const camp = createInitialCampState(config);
    camp.established = true;
    camp.resources.wood = 40;
    camp.resources.scrap = 30;
    camp.resources.food = 30;
    camp.resources.water = 30;
    camp.resources.medicine = 8;
    camp.beds = 4;
    camp.memberCount = 2;
    camp.assignments = {};
    const survivors = {
        byId: {
            lead: {
                id: 'lead',
                name: '林野',
                status: 'member',
                injury: 0,
                stamina: 100,
                energy: 100,
                exhaustionDays: 0,
                abilities: { str: 12, dex: 11, con: 12, int: 11, wis: 11, cha: 12 },
                dims: { 好感: 50, 信任: 50 },
                wounds: [],
            },
            s1: {
                id: 's1',
                name: '苏禾',
                status: 'member',
                injury: 0,
                stamina: 100,
                energy: 100,
                exhaustionDays: 0,
                abilities: { str: 15, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
                dims: { 好感: 30, 信任: 25 },
                wounds: [],
            },
        },
        ops: [],
    };
    const state = {
        clock: { day: 1, slotIndex: 0, slotName: '清晨' },
        startConfig: { difficulty: 'standard', seed: 'r2-test' },
        era: 1,
        camp,
        survivors,
        expeditions: { byId: {} },
        threat: createInitialThreatState(),
        events: createInitialEventsState(),
        chronicles: [],
        pendingBriefLines: [],
        ...overrides,
    };
    recomputeCampDerived(state.camp, config, { day: state.clock.day, survivors: state.survivors });
    return state;
}

test('R2-1: auto-rest records autoRestReturnPost, auto-returns after 1 full rest day, transitions completed builds, and respects manual/full-slot/expedition guards', () => {
    const config = getSampleConfig();

    // 1) 普通岗位：低体精触发自动调休 -> 记录原岗 -> 休养满 1 天恢复后次日自动返岗并写入黎明简报
    const state = makeTestCampState(config);
    state.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    state.camp.lots['lot-1b'].building = { buildingId: 'farm', level: 1 };
    state.camp.assignments = { s1: 'lot-1a' };
    state.survivors.byId.s1.stamina = 22; // -10 -> 12 (<=15) -> +25 -> 37
    state.survivors.byId.s1.energy = 20;  // -8  -> 12 (<=15) -> +22 -> 34
    recomputeCampDerived(state.camp, config, { day: 2, survivors: state.survivors });

    const day2Res = settleDay(state, config, { sessionId: 'r2-1-basic', settledDay: 2, nextDay: 3 });
    const s1Day3 = day2Res.state.survivors.byId.s1;
    assert.equal(day2Res.state.camp.assignments.s1, undefined, 's1 should be unassigned on auto-rest');
    assert.equal(s1Day3.autoRestUntilDay, 3);
    assert.equal(s1Day3.autoRestReturnPost, 'lot-1a');
    assert.equal(day2Res.report.injury.autoRested.length, 1);
    assert.equal(day2Res.report.injury.autoReturned.length, 0);

    // 第 3 天休养满 1 天并跨入第 4 天：恢复体精并自动返岗 lot-1a
    const day3Res = settleDay(day2Res.state, config, { sessionId: 'r2-1-basic', settledDay: 3, nextDay: 4 });
    const s1Day4 = day3Res.state.survivors.byId.s1;
    assert.equal(day3Res.state.camp.assignments.s1, 'lot-1a', 's1 should auto-return to original lot-1a');
    assert.equal(s1Day4.autoRestUntilDay, undefined);
    assert.equal(s1Day4.autoRestReturnPost, undefined);
    assert.ok(s1Day4.stamina >= 60 && s1Day4.energy >= 60, 's1 should have received full rest recovery before returning');
    assert.equal(day3Res.report.injury.autoReturned.length, 1);
    assert.equal(day3Res.report.injury.autoReturned[0].id, 's1');
    assert.equal(day3Res.report.injury.autoReturned[0].name, '苏禾');
    assert.equal(day3Res.report.injury.autoReturned[0].post, 'lot-1a');
    assert.ok(
        day3Res.report.briefLines.some((line) => line.includes('【自动返岗】苏禾 休养完毕，已自动返回「') && line.includes('继续值守')),
        'dawn briefing must contain auto-return message',
    );
    assert.ok(day3Res.state.camp.lots['lot-1a'].workers.includes('s1'), 'lot.workers should sync immediately for next produce');

    // 2) 施工岗位在休养期间竣工：自动转为生产/值守岗位 <lotId>
    const buildState = makeTestCampState(config);
    buildState.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    buildState.camp.lots['lot-1a'].project = null;
    buildState.survivors.byId.s1.stamina = 60;
    buildState.survivors.byId.s1.energy = 60;
    buildState.survivors.byId.s1.autoRestUntilDay = 3;
    buildState.survivors.byId.s1.autoRestReturnPost = 'build:lot-1a';
    const buildRetRes = settleDay(buildState, config, { sessionId: 'r2-1-build-done', settledDay: 3, nextDay: 4 });
    assert.equal(buildRetRes.state.camp.assignments.s1, 'lot-1a', 'completed build post should transition to guard/production post');
    assert.equal(buildRetRes.report.injury.autoReturned.length, 1);
    assert.equal(buildRetRes.report.injury.autoReturned[0].post, 'lot-1a');

    // 3) 玩家在休养当天手动改派新岗位：清空自动调休标记，绝不覆盖玩家排班
    const manualState = makeTestCampState(config);
    manualState.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    manualState.camp.lots['lot-1b'].building = { buildingId: 'farm', level: 1 };
    manualState.survivors.byId.s1.autoRestUntilDay = 3;
    manualState.survivors.byId.s1.autoRestReturnPost = 'lot-1a';
    manualState.camp.assignments.s1 = 'lot-1b';
    const manualRes = settleDay(manualState, config, { sessionId: 'r2-1-manual', settledDay: 3, nextDay: 4 });
    assert.equal(manualRes.state.camp.assignments.s1, 'lot-1b', 'manual assignment must never be overwritten');
    assert.equal(manualRes.state.survivors.byId.s1.autoRestUntilDay, undefined);
    assert.equal(manualRes.state.survivors.byId.s1.autoRestReturnPost, undefined);
    assert.equal(manualRes.report.injury.autoReturned.length, 0);

    // 4) 原岗位已被他人占满：不超编覆盖，安全清空标记保持空闲
    const fullState = makeTestCampState(config);
    fullState.camp.lots['lot-1a'].building = { buildingId: 'clinic', level: 1 };
    fullState.camp.assignments.lead = 'lot-1a';
    fullState.camp.assignments.s2 = 'lot-1a';
    fullState.survivors.byId.s1.autoRestUntilDay = 3;
    fullState.survivors.byId.s1.autoRestReturnPost = 'lot-1a';
    const fullRes = settleDay(fullState, config, { sessionId: 'r2-1-full', settledDay: 3, nextDay: 4 });
    assert.equal(fullRes.state.camp.assignments.lead, 'lot-1a');
    assert.equal(fullRes.state.camp.assignments.s1, undefined, 'must not exceed workerSlots when slot is full');
    assert.equal(fullRes.state.survivors.byId.s1.autoRestUntilDay, undefined);
    assert.equal(fullRes.report.injury.autoReturned.length, 0);

    // 5) 活跃远征中的成员不触发自动返岗
    const expState = makeTestCampState(config);
    expState.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    expState.survivors.byId.s1.autoRestUntilDay = 3;
    expState.survivors.byId.s1.autoRestReturnPost = 'lot-1a';
    expState.expeditions.byId.exp_1 = { id: 'exp_1', status: 'active', squad: ['s1'] };
    const expRes = settleDay(expState, config, { sessionId: 'r2-1-exp', settledDay: 3, nextDay: 4 });
    assert.equal(expRes.state.camp.assignments.s1, undefined, 'active expedition member must not auto-return');
    assert.equal(expRes.report.injury.autoReturned.length, 0);
});

test('R2-2: Era 1 civilian wear=2/idle=1, heavy wear=5/idle=2, wood fallback auto-maintenance (+14), civilian repair (2w+1s) and emergency wood repair (4w -> +35)', () => {
    const config = getSampleConfig();
    const state = makeTestCampState(config);
    state.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    state.camp.lots['lot-1a'].workers = ['s1'];
    state.camp.lots['lot-1a'].durability = 100;

    state.camp.lots['lot-1b'].building = { buildingId: 'garden', level: 1 };
    state.camp.lots['lot-1b'].workers = [];
    state.camp.lots['lot-1b'].durability = 100;

    state.camp.lots['lot-1c'].building = { buildingId: 'smelter', level: 1 };
    state.camp.lots['lot-1c'].workers = ['lead'];
    state.camp.lots['lot-1c'].durability = 100;

    state.camp.lots['lot-1d'].building = { buildingId: 'machine_shop', level: 1 };
    state.camp.lots['lot-1d'].workers = [];
    state.camp.lots['lot-1d'].powerEnabled = false;
    state.camp.lots['lot-1d'].durability = 100;

    // 1) 日磨损：民生在岗 2 / 闲置 1，重工在岗 5 / 闲置 2
    const wearRes = settleFacilityWearAndMaintenance(state.camp, config, {
        weather: { id: 'ash_mist', wearMult: 1 },
        autoMaintain: false,
        applyChanges: true,
        era: 1,
    });
    assert.equal(state.camp.lots['lot-1a'].durability, 98, 'active civilian well wears by 2');
    assert.equal(state.camp.lots['lot-1b'].durability, 99, 'idle civilian garden wears by 1');
    assert.equal(state.camp.lots['lot-1c'].durability, 95, 'active heavy smelter wears by 5');
    assert.equal(state.camp.lots['lot-1d'].durability, 98, 'idle heavy machine_shop wears by 2');
    assert.ok(wearRes.wornLots.length >= 4);

    // 2) 有废铁时自动保养消耗 scrap 1 回复 +22
    state.camp.lots['lot-1a'].durability = 70; // -2 -> 68 (<75) -> +22 -> 90
    state.camp.resources.scrap = 2;
    state.camp.resources.wood = 5;
    const scrapMaint = settleFacilityWearAndMaintenance(state.camp, config, {
        weather: { id: 'ash_mist', wearMult: 1 },
        autoMaintain: true,
        applyChanges: true,
        era: 1,
    });
    assert.equal(state.camp.lots['lot-1a'].durability, 90, 'scrap auto-maintenance should restore +22');
    assert.equal(scrapMaint.consumed.scrap, 1);

    // 3) 无废铁木料备选自动保养：非重工 <65 且 scrap < 1 && wood >= 2 -> 耗 wood 1 回 +14；重工不走木料备选
    state.camp.lots['lot-1a'].durability = 62; // -2 -> 60 (<65) -> +14 -> 74
    state.camp.lots['lot-1c'].durability = 60; // -5 -> 55 (heavy -> no wood fallback)
    state.camp.resources.scrap = 0;
    state.camp.resources.component = 0;
    state.camp.resources.wood = 3;
    const woodMaint = settleFacilityWearAndMaintenance(state.camp, config, {
        weather: { id: 'ash_mist', wearMult: 1 },
        autoMaintain: true,
        applyChanges: true,
        era: 1,
    });
    assert.equal(state.camp.lots['lot-1a'].durability, 74, 'wood fallback auto-maintenance should restore +14');
    assert.equal(state.camp.lots['lot-1c'].durability, 55, 'heavy facility must not use wood fallback');
    assert.equal(state.camp.resources.wood, 2);
    assert.equal(woodMaint.consumed.wood, 1);
    assert.ok(woodMaint.repairedLots.some((r) => r.lotId === 'lot-1a' && r.gained === 14 && r.cost?.wood === 1));

    // 4) 主动抢修：民生标准抢修 (wood 2, scrap 1 -> +45)
    const repairState = makeTestCampState(config);
    repairState.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    repairState.camp.lots['lot-1a'].durability = 40;
    repairState.camp.resources.wood = 2;
    repairState.camp.resources.scrap = 1;
    const stdRepair = applyCampWorkStartOp(repairState, config, { kind: 'repair', targetId: 'lot-1a' });
    assert.equal(stdRepair.ok, true);
    assert.equal(stdRepair.emergencyWood, false);
    assert.equal(repairState.camp.resources.wood, 0);
    assert.equal(repairState.camp.resources.scrap, 0);
    const stdDone = applyCampWorkCompleteOp(repairState, { jobId: stdRepair.job.id });
    assert.equal(stdDone.ok, true);
    assert.equal(repairState.camp.lots['lot-1a'].durability, 85, 'standard civilian repair restores +45');

    // 5) 民生无铁应急木修 (scrap 0, wood 4 -> +35)
    repairState.camp.lots['lot-1a'].durability = 40;
    repairState.camp.resources.wood = 5;
    repairState.camp.resources.scrap = 0;
    const woodRepair = applyCampWorkStartOp(repairState, config, { kind: 'repair', targetId: 'lot-1a' });
    assert.equal(woodRepair.ok, true);
    assert.equal(woodRepair.emergencyWood, true);
    assert.equal(woodRepair.job.repairAmount, 35);
    assert.equal(repairState.camp.resources.wood, 1);
    const completed = advanceWorkQueueBySlots(repairState, 1);
    assert.equal(completed.length, 1);
    assert.equal(repairState.camp.lots['lot-1a'].durability, 75, 'emergency wood repair restores +35');

    // 6) 重工/外环防线维持 wood 3, scrap 2，不走无铁木修
    repairState.camp.lots['lot-1b'].building = { buildingId: 'watchtower', level: 1 };
    repairState.camp.lots['lot-1b'].durability = 50;
    repairState.camp.resources.wood = 10;
    repairState.camp.resources.scrap = 0;
    const towerFail = applyCampWorkStartOp(repairState, config, { kind: 'repair', targetId: 'lot-1b' });
    assert.equal(towerFail.ok, false);
    assert.equal(towerFail.reason, 'insufficient-resources');
    repairState.camp.resources.scrap = 2;
    const towerOk = applyCampWorkStartOp(repairState, config, { kind: 'repair', targetId: 'lot-1b' });
    assert.equal(towerOk.ok, true);
    assert.equal(repairState.camp.resources.wood, 7);
    assert.equal(repairState.camp.resources.scrap, 0);
});

test('R2-3: Era 1 non-hardcore threat arrival buffers durability loss (-6/-14/-24/-34 with floors 40/35/20/15); Era 2 & hardcore keep original penalties', () => {
    const config = getSampleConfig();

    const setupThreatState = ({ era = 1, difficulty = 'standard', day = 5, initialDur = 100 } = {}) => {
        const s = makeTestCampState(config, {
            era,
            clock: { day, slotIndex: 0, slotName: '清晨' },
            startConfig: { difficulty, seed: 'r2-3' },
        });
        s.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
        s.camp.lots['lot-1a'].durability = initialDur;
        s.camp.lots['lot-1b'].building = { buildingId: 'garden', level: 1 };
        s.camp.lots['lot-1b'].durability = initialDur;
        s.camp.lots['lot-1c'].building = { buildingId: 'tent', level: 1 };
        s.camp.lots['lot-1c'].durability = initialDur;
        s.threat.active = {
            id: 'thr_r2_test',
            title: '铁锈帮摸黑踩点掠夺',
            archetype: 'raider_ambush',
            status: 'active',
            severity: 22,
            intelLevel: 0,
            maxIntel: 3,
            counterIds: ['cellar_stash', 'spotlight_torches'],
            targetLots: ['lot-1a', 'lot-1b'],
        };
        return s;
    };

    // 1) Era 1 standard clean_hold: 1 座 -6，下限 40
    const sClean = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 100 });
    const rClean = resolveThreatArrivalOp(sClean, config, { mode: 'combat-victory' });
    assert.equal(rClean.ok, true);
    assert.equal(rClean.record.checkResult.tier, 'clean_hold');
    assert.equal(rClean.record.damagedLots.length, 1);
    assert.equal(rClean.record.damagedLots[0].loss, 6);
    assert.equal(sClean.camp.lots['lot-1a'].durability, 94);

    const sCleanFloor = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 42 });
    resolveThreatArrivalOp(sCleanFloor, config, { mode: 'combat-victory' });
    assert.equal(sCleanFloor.camp.lots['lot-1a'].durability, 40, 'Era 1 clean_hold floor must be 40');

    // 2) Era 1 standard catastrophic_collapse: 至多 2 座各 -34，下限 15
    const sCat = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 100 });
    const rCat = resolveThreatArrivalOp(sCat, config, { mode: 'combat-defeat' });
    assert.equal(rCat.record.checkResult.tier, 'catastrophic_collapse');
    assert.equal(rCat.record.damagedLots.length, 2, 'Era 1 catastrophic_collapse damages at most 2 lots');
    assert.equal(rCat.record.damagedLots[0].loss, 34);
    assert.equal(sCat.camp.lots['lot-1a'].durability, 66);
    assert.equal(sCat.camp.lots['lot-1b'].durability, 66);
    assert.equal(sCat.camp.lots['lot-1c'].durability, 100);

    const sCatFloor = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 25 });
    resolveThreatArrivalOp(sCatFloor, config, { mode: 'combat-defeat' });
    assert.equal(sCatFloor.camp.lots['lot-1a'].durability, 15, 'Era 1 catastrophic_collapse floor must be 15');

    // 3) 确定性种子覆盖 costly_hold (-14, floor 35) 与 breached (-24, floor 20)
    let seenCostly = false;
    let seenBreached = false;
    for (let i = 0; i < 60 && (!seenCostly || !seenBreached); i += 1) {
        const sTry = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 100 });
        sTry.threat.active.intelLevel = 1;
        const res = resolveThreatArrivalOp(sTry, config, { mode: 'check' }, { sessionId: `r2-tier-probe-${i}` });
        const tier = res.record.checkResult.tier;
        if (tier === 'costly_hold' && !seenCostly) {
            seenCostly = true;
            assert.equal(res.record.damagedLots.length, 2);
            assert.equal(res.record.damagedLots[0].loss, 14);
            assert.equal(sTry.camp.lots['lot-1a'].durability, 86);
            // 验证下限 35
            const sFloor = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 40 });
            sFloor.threat.active.intelLevel = 1;
            resolveThreatArrivalOp(sFloor, config, { mode: 'check' }, { sessionId: `r2-tier-probe-${i}` });
            assert.equal(sFloor.camp.lots['lot-1a'].durability, 35, 'Era 1 costly_hold floor must be 35');
        } else if (tier === 'breached' && !seenBreached) {
            seenBreached = true;
            assert.equal(res.record.damagedLots.length, 2);
            assert.equal(res.record.damagedLots[0].loss, 24);
            assert.equal(sTry.camp.lots['lot-1a'].durability, 76);
            // 验证下限 20
            const sFloor = setupThreatState({ era: 1, difficulty: 'standard', initialDur: 30 });
            sFloor.threat.active.intelLevel = 1;
            resolveThreatArrivalOp(sFloor, config, { mode: 'check' }, { sessionId: `r2-tier-probe-${i}` });
            assert.equal(sFloor.camp.lots['lot-1a'].durability, 20, 'Era 1 breached floor must be 20');
        }
    }
    assert.ok(seenCostly, 'probe should hit costly_hold tier');
    assert.ok(seenBreached, 'probe should hit breached tier');

    // 4) Era 2 与 hardcore 保留原扣减（clean_hold -8, catastrophic_collapse 3 座 -52）
    const sEra2 = setupThreatState({ era: 2, difficulty: 'standard', day: 14, initialDur: 100 });
    const rEra2 = resolveThreatArrivalOp(sEra2, config, { mode: 'combat-defeat' });
    assert.equal(rEra2.record.damagedLots.length, 3);
    assert.equal(rEra2.record.damagedLots[0].loss, 52);
    assert.equal(sEra2.camp.lots['lot-1a'].durability, 48);

    const sHardcore = setupThreatState({ era: 1, difficulty: 'hardcore', day: 4, initialDur: 100 });
    const rHardcore = resolveThreatArrivalOp(sHardcore, config, { mode: 'combat-victory' });
    assert.equal(rHardcore.record.damagedLots[0].loss, 8);
    assert.equal(sHardcore.camp.lots['lot-1a'].durability, 92);
});

test('R2-4: normalizeEnemyDisplayName cleans trailing 掠夺 event titles while preserving concrete raider unit names', () => {
    assert.equal(normalizeEnemyDisplayName('铁锈帮摸黑踩点掠夺'), '铁锈帮掠夺头目');
    assert.equal(normalizeEnemyDisplayName('铁锈帮摸黑踩点掠夺', 'raid'), '铁锈帮掠夺头目');
    assert.equal(normalizeEnemyDisplayName('锈刀掠夺者'), '锈刀掠夺者');
    assert.equal(normalizeEnemyDisplayName('铁锈帮掠夺队', 'raid'), '锈刀掠夺者头目');
    assert.equal(normalizeEnemyDisplayName('铁锈帮袭击', 'raid'), '铁锈帮突击手');
    assert.equal(normalizeEnemyDisplayName('沙尘游民掠夺'), '沙尘游民');
});

test('R2-5: 16-day realistic simulation with 2 threat waves, v2 wear/maintenance, and auto-rest/auto-return loop enters Era 2 with all facilities >= 60%', () => {
    const config = loadDoomsdayCardConfig();
    const state = makeTestCampState(config, {
        era: 1,
        megaproject: createInitialMegaprojectState(),
        zones: { byId: { kiln_yard: { id: 'kiln_yard', unlocked: true } } },
    });
    state.camp.v2Enabled = true;
    for (const r of config.resources) {
        state.camp.resources[r.id] = r.initial;
    }
    state.camp.memberCount = 2;
    recomputeCampDerived(state.camp, config, { day: 1, survivors: state.survivors });

    const openLots = Object.values(state.camp.lots)
        .filter((l) => l && l.unlocked && !l.building && !l.project)
        .map((l) => l.id);
    assert.ok(openLots.length >= 4, 'should have at least 4 buildable lots');

    assert.equal(applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: openLots[0], buildingId: 'well' },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    ).ok, true);
    assert.equal(applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: openLots[1], buildingId: 'garden' },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    ).ok, true);

    let currentState = state;
    let totalDeaths = 0;
    let totalAutoRests = 0;
    let totalAutoReturns = 0;
    let threatsResolved = 0;
    let tentStarted = false;
    let shedStarted = false;
    let secondGardenStarted = false;

    for (let day = 1; day <= 16; day += 1) {
        currentState.clock.day = day;

        const ev = recruitFixture(currentState);
        if (ev && ev.code === 'early_direct_recruit') {
            const choiceId = (Number(currentState.camp.resources.food) || 0) >= 1 ? 'welcome_recruit' : 'welcome_shelter';
            const r = applyEventResolveOp(currentState, config, {
                v: 1,
                op: 'event-resolve',
                eventId: ev.id,
                choiceId,
                rollOverride: 14, // 固定交涉通过的模拟前提，不依赖旧模板派生的访客 ID。
            });
            assert.equal(r.ok, true);
            assert.equal(r.persuasionCheck.ok, true);
        }

        if (!tentStarted && (Number(currentState.camp.resources.wood) || 0) >= 8) {
            const r = applyBuildStart(
                currentState.camp,
                config,
                { v: 1, op: 'build-start', lotId: openLots[2], buildingId: 'tent' },
                { state: currentState, day, survivors: currentState.survivors, expeditions: currentState.expeditions },
            );
            if (r.ok) tentStarted = true;
        }
        if (!shedStarted && (Number(currentState.camp.resources.scrap) || 0) >= 4) {
            const r = applyBuildStart(
                currentState.camp,
                config,
                { v: 1, op: 'build-start', lotId: openLots[3], buildingId: 'salvage_shed' },
                { state: currentState, day, survivors: currentState.survivors, expeditions: currentState.expeditions },
            );
            if (r.ok) shedStarted = true;
        }
        if (!secondGardenStarted && openLots[4] && (Number(currentState.camp.resources.wood) || 0) >= 12 && (Number(currentState.camp.resources.water) || 0) >= 4) {
            const r = applyBuildStart(
                currentState.camp,
                config,
                { v: 1, op: 'build-start', lotId: openLots[4], buildingId: 'garden' },
                { state: currentState, day, survivors: currentState.survivors, expeditions: currentState.expeditions },
            );
            if (r.ok) secondGardenStarted = true;
        }

        // 只派工从未挂靠自动调休返岗的新人/空闲者，其余完全依赖 R2-1 引擎自动返岗闭环！
        const idleUnbound = Object.values(currentState.survivors.byId).filter((s) => (
            s && s.status === 'member'
            && !currentState.camp.assignments[s.id]
            && s.autoRestUntilDay == null
            && (Number(s.stamina) || 0) >= 35
            && (Number(s.energy) || 0) >= 35
        ));
        for (const worker of idleUnbound) {
            const pendingProjectLot = Object.values(currentState.camp.lots).find(
                (l) => l?.project?.status === 'building' && (l.project.workers?.length || 0) === 0,
            );
            if (pendingProjectLot) {
                applyCampAssign(currentState.camp, config, { survivorId: worker.id, post: `build:${pendingProjectLot.id}` }, { day, survivors: currentState.survivors });
                continue;
            }
            for (const targetBId of ['garden', 'well', 'salvage_shed']) {
                const prodLot = Object.values(currentState.camp.lots).find((l) => {
                    if (!l?.building || l.building.buildingId !== targetBId) return false;
                    const assignedCount = Object.values(currentState.camp.assignments).filter((p) => p === l.id).length;
                    return assignedCount < 1;
                });
                if (prodLot) {
                    applyCampAssign(currentState.camp, config, { survivorId: worker.id, post: prodLot.id }, { day, survivors: currentState.survivors });
                    break;
                }
            }
        }

        // 模拟 2 波威胁到达：第 6 天（变异兽夜袭）与第 11 天（铁锈帮摸黑踩点掠夺）
        if (day === 6 || day === 11) {
            const builtOuter = Object.values(currentState.camp.lots)
                .filter((l) => l?.building && l.ring > 0)
                .map((l) => l.id);
            currentState.threat.active = {
                id: `thr_wave_${day}`,
                title: day === 6 ? '灰皮腐狼群夜袭' : '铁锈帮摸黑踩点掠夺',
                archetype: day === 6 ? 'mutant_beasts' : 'raider_ambush',
                status: 'active',
                severity: day === 6 ? 20 : 23,
                intelLevel: 2,
                maxIntel: 3,
                counterIds: day === 6 ? ['spotlight_torches'] : ['cellar_stash'],
                targetLots: builtOuter.slice(0, 2),
            };
            const tRes = resolveThreatArrivalOp(
                currentState,
                config,
                { mode: day === 6 ? 'combat-victory' : 'check' },
                { sessionId: `sim-16d-r2-w${day}` },
            );
            assert.equal(tRes.ok, true);
            threatsResolved += 1;
        }

        // 若有设施耐久跌破 65%，主动发起民生抢修（含无铁应急木修降级）并当日完成
        for (const lot of Object.values(currentState.camp.lots)) {
            if (!lot?.building || lot.ring === 0) continue;
            if ((Number(lot.durability) || 100) < 65) {
                const rep = applyCampWorkStartOp(currentState, config, { kind: 'repair', targetId: lot.id });
                if (rep.ok) {
                    advanceWorkQueueBySlots(currentState, 1);
                }
            }
        }

        recomputeCampDerived(currentState.camp, config, { day, survivors: currentState.survivors });
        const settled = settleDay(currentState, config, {
            sessionId: 'sim-16d-r2',
            settledDay: day,
            nextDay: day + 1,
            difficultyId: 'standard',
        });
        assert.equal(settled.ok, true);
        currentState = settled.state;
        for (const comp of settled.report.build?.completed || []) {
            transitionProjectWorkersOnComplete(currentState.camp, comp.lotId, config, {
                day: day + 1,
                survivors: currentState.survivors,
                expeditions: currentState.expeditions,
                projectWorkers: comp.projectWorkers,
            });
        }
        recomputeCampDerived(currentState.camp, config, { day: day + 1, survivors: currentState.survivors });

        totalDeaths += (settled.report.injury.deaths || []).length;
        totalAutoRests += (settled.report.injury.autoRested || []).length;
        totalAutoReturns += (settled.report.injury.autoReturned || []).length;
    }

    assert.equal(threatsResolved, 2, 'must resolve 2 threat waves across 16 days');
    assert.equal(currentState.camp.gameOver || null, null, '16-day simulation must not Game Over');
    assert.equal(totalDeaths, 0, 'zero deaths across 16 days with 2 threats and auto-rest loop');
    const aliveMembers = Object.values(currentState.survivors.byId).filter((s) => s && s.status === 'member');
    assert.ok(aliveMembers.length >= 3, `expected >=3 surviving formal members, got ${aliveMembers.length}`);
    assert.ok(totalAutoRests >= 1, `expected auto-rest to trigger at least once, got ${totalAutoRests}`);
    assert.ok(totalAutoReturns >= 1, `expected R2-1 auto-return to trigger at least once, got ${totalAutoReturns}`);
    assert.ok((currentState.era || 1) >= 2, `expected to enter Era 2 by Day 16, got era=${currentState.era}`);

    const builtLots = Object.values(currentState.camp.lots).filter((l) => l && l.building);
    assert.ok(builtLots.length >= 3, 'should have built facilities');
    for (const lot of builtLots) {
        const dur = Number(lot.durability);
        assert.ok(dur >= 60, `expected built facility ${lot.id}(${lot.building.buildingId}) durability >= 60, got ${dur}`);
    }
});

test('R2-6: standard 3-member full-status squad calling session.skip() against normal raid threat resolves to victory (not flee) and auto-resolves pending choices', async () => {
    const squadConfig = {
        kind: 'raid',
        enemyName: '铁锈帮摸黑踩点掠夺',
        enemyThreat: 20,
        defenseBonus: 12,
        protagonist: {
            id: 'lead',
            name: '林野',
            occupation: '退役工兵',
            abilities: { str: 14, dex: 13, con: 14, int: 11, wis: 11, cha: 10 },
            wounds: [],
        },
        allies: [
            {
                id: 'm1',
                name: '老陶',
                status: 'member',
                roleTitle: '拾荒木工',
                abilities: { str: 13, dex: 11, con: 13, int: 10, wis: 10, cha: 9 },
                wounds: [],
            },
            {
                id: 'm2',
                name: '苏禾',
                status: 'member',
                roleTitle: '急救医师',
                abilities: { str: 10, dex: 12, con: 11, int: 13, wis: 14, cha: 12 },
                wounds: [],
            },
        ],
        medsAvailable: 2,
    };

    const session = createSurvivalCombatSession({
        ...squadConfig,
        combatId: 'r2_skip_normal_raid',
        seedKey: 'r2-skip-normal-raid-seed',
    });

    assert.equal(session.state().status, 'lobby');
    assert.equal(session.state().lobby.allies.length, 3);

    const skipRes = await session.skip();
    assert.equal(skipRes.ok, true, `skip() should succeed, got: ${JSON.stringify(skipRes)}`);

    const st = session.state();
    assert.equal(st.status, 'ended', 'skip() should play battle to ended state');
    assert.equal(st.battle?.outcome, 'victory', `full 3-member squad skip() must resolve to victory, got ${st.battle?.outcome}`);
    assert.equal(st.final?.outcome, 'victory', `combat report outcome must be victory (not flee), got ${st.final?.outcome}`);

    // 额外校验：当手牌触发 battle.pending（选牌弃置）时，skip()/autoPlay() 自动提交 choose 选项继续打完并取胜，绝不退回 flee
    const pendingSession = createSurvivalCombatSession({
        ...squadConfig,
        combatId: 'r2_skip_pending_choice',
        seedKey: 'r2-skip-pending-choice-seed',
        tacticalPackage: {
            mode: 'advantage',
            bonusTrumpCards: [
                {
                    id: 'r2_test_sift',
                    name: '战术筛选',
                    type: 'skill',
                    cost: 0,
                    innate: true,
                    effects: [
                        { op: 'draw', amount: 1 },
                        { op: 'discard', mode: 'choose', amount: 1 },
                    ],
                },
            ],
        },
    });
    assert.equal(pendingSession.start().ok, true);
    const siftPlay = pendingSession.state().legal.find((a) => {
        if (a.type !== 'play') return false;
        const card = pendingSession.state().battle?.cards?.[a.inst];
        return card?.cardId === 'r2_test_sift';
    });
    assert.ok(siftPlay, 'innate pending-choice card should be playable on turn 1');
    assert.equal(pendingSession.act(siftPlay).ok, true);
    assert.ok(pendingSession.state().battle?.pending, 'playing sift card should enter battle.pending state');

    const pendingSkipRes = await pendingSession.skip();
    assert.equal(pendingSkipRes.ok, true, `skip() with active battle.pending must succeed, got: ${JSON.stringify(pendingSkipRes)}`);
    const pst = pendingSession.state();
    assert.equal(pst.status, 'ended');
    assert.ok(pst.record?.actions?.some((a) => a.type === 'choose'), 'autoPlay/skip must submit choose action to resolve battle.pending');
    assert.equal(pst.battle?.outcome, 'victory', `pending-choice skip() must resolve to victory, got ${pst.battle?.outcome}`);
    assert.equal(pst.final?.outcome, 'victory', `pending-choice report outcome must be victory (not flee), got ${pst.final?.outcome}`);
});
