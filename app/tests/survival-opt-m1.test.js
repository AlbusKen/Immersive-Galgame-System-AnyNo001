import { directorReply, emptyWorldInfo, recruitFixture } from './survival-director-fixture.js';
import { createCampEventDirector } from '../src/survival/camp-event-director.js';
// M1 核心生存闭环与前 15 天数值重构：定向单元测试 + 16 天确定性模拟回归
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
import { EDICT_VITALS_MODIFIERS, settleDay } from '../src/survival/day-settle.js';
import { CAMP_EDICTS } from '../src/survival/edict-raid-engine.js';
import { buildCombatTacticalPackage } from '../src/survival/tactical-check-engine.js';
import {
    createInitialEventsState,
    applyEventResolveOp,
    applyEventSpawnOp,
    shouldEventAutoPopup,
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
        startConfig: { difficulty: 'standard', seed: 'm1-test' },
        camp,
        survivors,
        expeditions: { byId: {} },
        events: createInitialEventsState(),
        chronicles: [],
        pendingBriefLines: [],
        ...overrides,
    };
    recomputeCampDerived(state.camp, config, { day: state.clock.day, survivors: state.survivors });
    return state;
}

test('M1-1: applyBuildStart auto-assigns highest-STR idle healthy member and leaves unassigned when none eligible', () => {
    const config = getSampleConfig();
    const state = makeTestCampState(config);
    // 增加一名力量更高但体力不足(<30)的成员、一名重伤(>=70)成员、一名正在远征成员
    state.survivors.byId.s_tired = {
        id: 's_tired', name: '疲惫者', status: 'member', injury: 0, stamina: 20, energy: 80,
        abilities: { str: 18 }, dims: { 好感: 10, 信任: 10 },
    };
    state.survivors.byId.s_hurt = {
        id: 's_hurt', name: '重伤员', status: 'member', injury: 75, stamina: 90, energy: 90,
        abilities: { str: 18 }, dims: { 好感: 10, 信任: 10 },
    };
    state.survivors.byId.s_away = {
        id: 's_away', name: '远征者', status: 'member', injury: 0, stamina: 90, energy: 90,
        abilities: { str: 18 }, dims: { 好感: 10, 信任: 10 },
    };
    state.expeditions.byId.exp_1 = { id: 'exp_1', status: 'active', squad: ['s_away'] };

    // 1) 自动指派：排除疲惫/重伤/远征，按 str 降序选中 s1 (str 15 > lead str 12)
    const r1 = applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    );
    assert.equal(r1.ok, true);
    assert.equal(r1.autoAssignedWorkerId, 's1');
    assert.equal(r1.autoAssignedWorkerName, '苏禾');
    assert.equal(state.camp.assignments.s1, 'build:lot-1a');
    assert.deepEqual(state.camp.lots['lot-1a'].project.workers, ['s1']);
    assert.ok(state.camp.lots['lot-1a'].project.buildPower > 0);

    // 2) autoAssign: false 时不自动指派
    const r2 = applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'tent', autoAssign: false },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    );
    assert.equal(r2.ok, true);
    assert.equal(r2.autoAssignedWorkerId, null);
    assert.equal(r2.autoAssignedWorkerName, '');
    assert.deepEqual(state.camp.lots['lot-1b'].project.workers, []);
    assert.equal(state.camp.assignments.lead, undefined);

    // 3) 占满最后一名健康空闲成员后，新开工无空闲人手时保留待派工供 UI 强引导
    state.camp.assignments.lead = 'build:lot-1b';
    const r3 = applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: 'lot-1c', buildingId: 'farm' },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    );
    assert.equal(r3.ok, true);
    assert.equal(r3.autoAssignedWorkerId, null);
    assert.equal(r3.autoAssignedWorkerName, '');
    assert.deepEqual(state.camp.lots['lot-1c'].project.workers, []);
});

test('M1-2: normal schedule vitals -10/-8, auto-rest <=15 with +25/+22 & dawn brief, overtime retains hardcore burnout', () => {
    const config = getSampleConfig();

    // 1) 常规排班每日体精消耗 -10 / -8；战时加班总消耗 -22 / -18
    assert.equal(EDICT_VITALS_MODIFIERS.none.workingStamina, 0);
    assert.equal(EDICT_VITALS_MODIFIERS.none.workingEnergy, 0);
    assert.equal(EDICT_VITALS_MODIFIERS.overtime.workingStamina, -12);
    assert.equal(EDICT_VITALS_MODIFIERS.overtime.workingEnergy, -10);
    assert.ok(CAMP_EDICTS.overtime.description.includes('-22/-18'));

    const normalState = makeTestCampState(config);
    normalState.camp.assignments = { s1: 'lot-1a' };
    normalState.camp.activeEdict = 'none';
    const normalRes = settleDay(normalState, config, { sessionId: 'm1-normal', settledDay: 1, nextDay: 2 });
    assert.equal(normalRes.state.survivors.byId.s1.stamina, 90);
    assert.equal(normalRes.state.survivors.byId.s1.energy, 92);

    const otState = makeTestCampState(config);
    otState.camp.assignments = { s1: 'lot-1a' };
    otState.camp.activeEdict = 'overtime';
    const otRes = settleDay(otState, config, { sessionId: 'm1-ot', settledDay: 1, nextDay: 2 });
    assert.equal(otRes.state.survivors.byId.s1.stamina, 78);
    assert.equal(otRes.state.survivors.byId.s1.energy, 82);

    // 2) 常规排班下在岗成员扣减后体精 <= 15：自动撤岗休养 1 天、回补 +25/+22、跳过过劳加伤、写黎明简报
    const autoRestState = makeTestCampState(config);
    autoRestState.camp.activeEdict = 'none';
    autoRestState.camp.assignments = { s1: 'lot-1a' };
    autoRestState.survivors.byId.s1.stamina = 22; // -10 -> 12 (<=15) -> +25 -> 37
    autoRestState.survivors.byId.s1.energy = 20;  // -8  -> 12 (<=15) -> +22 -> 34
    autoRestState.survivors.byId.s1.injury = 0;

    const restRes = settleDay(autoRestState, config, { sessionId: 'm1-autorest', settledDay: 2, nextDay: 3 });
    const s1After = restRes.state.survivors.byId.s1;
    assert.equal(restRes.state.camp.assignments.s1, undefined, 'low-vitals worker should be unassigned');
    assert.equal(s1After.stamina, 37);
    assert.equal(s1After.energy, 34);
    assert.equal(s1After.injury, 0, 'auto-rest must skip burnout injury');
    assert.equal(s1After.autoRestUntilDay, 3);
    assert.equal(restRes.report.injury.autoRested.length, 1);
    assert.ok(
        restRes.report.briefLines.some((line) => line.includes('【自动调休】苏禾 体精偏低已暂离岗位休养恢复')),
        'dawn briefing must include auto-rest notice',
    );

    // 3) 战时加班关闭自动调休保护，保留硬核过劳预警与 12/8 加伤直至致死
    const hardcoreOtState = makeTestCampState(config);
    hardcoreOtState.camp.activeEdict = 'overtime';
    hardcoreOtState.camp.assignments = { s1: 'lot-1a' };
    hardcoreOtState.survivors.byId.s1.stamina = 10;
    hardcoreOtState.survivors.byId.s1.energy = 10;
    hardcoreOtState.survivors.byId.s1.injury = 0;

    // 第 1 天归零：触发过劳预警，暂不加伤
    const otDay1 = settleDay(hardcoreOtState, config, { sessionId: 'm1-ot-burn1', settledDay: 2, nextDay: 3 });
    assert.equal(otDay1.state.camp.assignments.s1, 'lot-1a', 'overtime must not auto-rest');
    assert.equal(otDay1.report.injury.overworkWarnings.length, 1);
    assert.equal(otDay1.state.survivors.byId.s1.injury, 0);

    // 第 2 天持续双零过劳：加伤 12（新调优值，原 18）
    const otDay2 = settleDay(otDay1.state, config, { sessionId: 'm1-ot-burn2', settledDay: 3, nextDay: 4 });
    assert.equal(otDay2.state.survivors.byId.s1.injury, 12);

    // 伤势接近阈值时持续加班仍会过劳致死
    otDay2.state.survivors.byId.s1.injury = 92;
    const otDay3 = settleDay(otDay2.state, config, { sessionId: 'm1-ot-burn3', settledDay: 4, nextDay: 5 });
    assert.equal(otDay3.state.survivors.byId.s1.status, 'dead');
    assert.equal(otDay3.report.injury.deaths.length, 1);
    assert.equal(otDay3.report.injury.deaths[0].reason, 'burnout');
});

test('M1-3: buildCombatTacticalPackage eases ambush disadvantage on day<=6 non-hardcore, keeps full ambush on day>=7 or hardcore', () => {
    const threatDay5 = {
        id: 'thr_wave1',
        title: '游荡尸潮前哨',
        archetype: 'zombie_horde',
        intelLevel: 0,
        maxIntel: 3,
        counterIds: ['flame_barrels', 'silent_lockdown'],
        arrivalDay: 5,
    };
    const campStd = { deployedPreps: [], difficulty: 'standard', day: 5 };

    // 第 5 天非硬核：教学降压级
    const pkgTutorial = buildCombatTacticalPackage(threatDay5, campStd);
    assert.equal(pkgTutorial.mode, 'disadvantage');
    assert.equal(pkgTutorial.tutorialGrace, true);
    assert.equal(pkgTutorial.startEnergyDelta, 0);
    assert.equal(pkgTutorial.playerStartStatuses.vulnerable, 1);
    assert.deepEqual(pkgTutorial.enemyStartStatuses, { block: 6 });
    assert.equal(pkgTutorial.enemyCountDelta, 0);
    assert.ok(pkgTutorial.hazardCurseCards.length <= 1);

    // 第 5 天硬核：保留完整严苛伏击
    const pkgHardcore = buildCombatTacticalPackage(threatDay5, { deployedPreps: [], difficulty: 'hardcore', day: 5 });
    assert.equal(pkgHardcore.mode, 'disadvantage');
    assert.equal(pkgHardcore.tutorialGrace, false);
    assert.equal(pkgHardcore.startEnergyDelta, -1);
    assert.equal(pkgHardcore.playerStartStatuses.vulnerable, 2);
    assert.deepEqual(pkgHardcore.enemyStartStatuses, { strength: 2, block: 10 });
    assert.equal(pkgHardcore.enemyCountDelta, 1);
    assert.equal(pkgHardcore.hazardCurseCards.length, 2);

    // 第 8 天标准难度：保留完整严苛伏击
    const pkgDay8 = buildCombatTacticalPackage({ ...threatDay5, arrivalDay: 8 }, { deployedPreps: [], difficulty: 'standard', day: 8 });
    assert.equal(pkgDay8.mode, 'disadvantage');
    assert.equal(pkgDay8.tutorialGrace, false);
    assert.equal(pkgDay8.startEnergyDelta, -1);
    assert.equal(pkgDay8.playerStartStatuses.vulnerable, 2);
    assert.deepEqual(pkgDay8.enemyStartStatuses, { strength: 2, block: 10 });
    assert.equal(pkgDay8.enemyCountDelta, 1);
    assert.equal(pkgDay8.hazardCurseCards.length, 2);

    // 第 3 天「灰皮腐狼群夜袭」即使 camp 无 day 且 threat.arrivalDay 缺失或为 7，只要调用方透传 { day: 3, difficulty: 'standard' } 必须生效教学降压
    const wolfDay3 = {
        id: 'thr_wolf_d3',
        title: '灰皮腐狼群夜袭',
        archetype: 'mutant_beasts',
        intelLevel: 0,
        maxIntel: 3,
        arrivalDay: 7,
    };
    const pkgWolfDay3 = buildCombatTacticalPackage(wolfDay3, { deployedPreps: [] }, { day: 3, difficulty: 'standard' });
    assert.equal(pkgWolfDay3.mode, 'disadvantage');
    assert.equal(pkgWolfDay3.tutorialGrace, true);
    assert.equal(pkgWolfDay3.startEnergyDelta, 0);
    assert.equal(pkgWolfDay3.playerStartStatuses.vulnerable, 1);
    assert.deepEqual(pkgWolfDay3.enemyStartStatuses, { block: 6 });
    assert.equal(pkgWolfDay3.enemyStartStatuses.strength, undefined);
    assert.equal(pkgWolfDay3.enemyCountDelta, 0);

    // 校验 camp-panel.js 与 bootstrap-survival.js 的全部 buildCombatTacticalPackage 调用点均透传 { day, difficulty }
    for (const relPath of ['../src/visual/survival/camp-panel.js', '../src/core/bootstrap-survival.js']) {
        const src = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
        const calls = [...src.matchAll(/buildCombatTacticalPackage\(([^;]+?)\);/gs)];
        assert.ok(calls.length >= 1, `${relPath} must invoke buildCombatTacticalPackage`);
        for (const match of calls) {
            const callBody = match[1];
            assert.ok(callBody.includes('day:') && callBody.includes('difficulty:'), `${relPath} call must pass { day, difficulty }: ${callBody}`);
        }
    }
});

test('M1-4: early day 2-4 recruit event uses persuasion check (pass joins, fail retains wild visitor), and autoPopup grading', async () => {
    const config = getSampleConfig();

    // 1A) 第 2 天正式成员 <= 2：刷出求助事件；达标掷点 + 高魅力/口粮筹码 -> 交涉通过正式招募
    const state = makeTestCampState(config);
    state.clock.day = 2;
    state.survivors.byId.lead.abilities.cha = 14;
    const evDay2 = recruitFixture(state);
    assert.ok(evDay2, 'day 2 with <=2 members should spawn early recruit event');
    assert.equal(evDay2.code, 'early_direct_recruit');
    assert.equal(evDay2.kind, 'urgent');
    assert.equal(evDay2.autoPopup, true);

    const resolveRes = applyEventResolveOp(state, config, {
        v: 1,
        op: 'event-resolve',
        eventId: evDay2.id,
        choiceId: 'welcome_recruit',
        rollOverride: 15,
    });
    assert.equal(resolveRes.ok, true);
    assert.ok(resolveRes.persuasionCheck && resolveRes.persuasionCheck.ok === true, 'accept choice must run persuasionCheck and pass on high roll');
    assert.ok(resolveRes.recruitedMember, 'passing persuasion must recruit member');
    assert.equal(resolveRes.recruitedMember.status, 'member');
    const formalMembers = Object.values(state.survivors.byId).filter((s) => s.status === 'member');
    assert.equal(formalMembers.length, 3);
    assert.equal(state.camp.memberCount, 3);

    // 1B) 魅力偏低 + 掷点未达标 -> 不无条件直招，而是保留为在野访客而非丢失 NPC
    const failState = makeTestCampState(config);
    failState.clock.day = 2;
    failState.survivors.byId.lead.abilities.cha = 8;
    const evFail = recruitFixture(failState);
    assert.ok(evFail && evFail.code === 'early_direct_recruit');
    const failRes = applyEventResolveOp(failState, config, {
        v: 1,
        op: 'event-resolve',
        eventId: evFail.id,
        choiceId: 'welcome_shelter',
        rollOverride: 3,
    });
    assert.equal(failRes.ok, true);
    assert.ok(failRes.persuasionCheck && failRes.persuasionCheck.ok === false, 'low roll must fail persuasionCheck');
    assert.equal(failRes.recruitedMember, null, 'failed persuasion must not unconditionally join');
    assert.ok(failRes.spawnedVisitor && failRes.spawnedVisitor.status === 'wild', 'failed persuasion must retain NPC as wild visitor');
    assert.equal(failState.survivors.byId[failRes.spawnedVisitor.id]?.status, 'wild');
    assert.equal(failState.camp.memberCount, 2);

    // 2) autoPopup 分级校验
    assert.equal(shouldEventAutoPopup('urgent'), true);
    assert.equal(shouldEventAutoPopup('crisis'), true);
    assert.equal(shouldEventAutoPopup('npc_visit'), false);
    assert.equal(shouldEventAutoPopup('anomaly'), false);

    const spawnedCrisis = applyEventSpawnOp(state, {
        eventId: 'ev_crisis_1',
        day: 5,
        kind: 'crisis',
        title: '蓄水池裂缝危机',
        summary: '需要立即处理',
    });
    assert.equal(spawnedCrisis.ok, true);
    assert.equal(spawnedCrisis.event.autoPopup, true);

    const spawnedChat = applyEventSpawnOp(state, {
        eventId: 'ev_chat_1',
        day: 5,
        kind: 'npc_visit',
        title: '火塘边闲谈',
        summary: '轻松聊天',
    });
    assert.equal(spawnedChat.ok, true);
    assert.equal(spawnedChat.event.autoPopup, false);

    // 用等距样本固定覆盖 [0,1)，每次只推进一个时段。
    let spawnedCount = 0;
    const trials = 200;
    for (let i = 0; i < trials; i += 1) {
        const s = makeTestCampState(config);
        s.clock.day = 6;
        s.quests = { completed: [{ resolvedDay: 5 }] }; // 处于任务间隔，测试普通事件概率。
        s.clock.totalSlots = 20;
        const director = createCampEventDirector({ random: () => i / trials,
            resolveWorldInfo: emptyWorldInfo,
            secondaryLlm: { request: () => JSON.stringify(directorReply()) },
            publish(op) {
                const result = applyEventSpawnOp(s, op);
                if (result.ok) {
                    spawnedCount++;
                    const ev = result.event;
                    assert.equal(ev.autoPopup, ev.kind === 'urgent' || ev.kind === 'crisis');
                }
                return result;
            },
        });
        director.advance({ preview: s });
        s.clock.totalSlots++;
        await director.advance({ preview: s });
    }
    assert.equal(spawnedCount, 100);
    const observedRate = spawnedCount / trials;
    assert.ok(observedRate >= 0.38 && observedRate <= 0.62, `expected daily special event rate near 0.50, got ${observedRate}`);
});

test('M1-5: 16-day deterministic simulation with real doomsday survival_config.json enters Era 2 with zero silent burnout deaths', () => {
    const config = loadDoomsdayCardConfig();
    const state = makeTestCampState(config, {
        era: 1,
        megaproject: createInitialMegaprojectState(),
        zones: { byId: { kiln_yard: { id: 'kiln_yard', unlocked: true } } },
    });
    // 使用配置初始资源与 2 名初始正式成员
    for (const r of config.resources) {
        state.camp.resources[r.id] = r.initial;
    }
    state.camp.memberCount = 2;
    recomputeCampDerived(state.camp, config, { day: 1, survivors: state.survivors });

    // 第 1 天规划：优先建造集水井与废土菜圃（自动派工，优先保住水粮产线）
    const openLots = Object.values(state.camp.lots)
        .filter((l) => l && l.unlocked && !l.building && !l.project)
        .map((l) => l.id);
    assert.ok(openLots.length >= 4, 'should have at least 4 unlocked buildable lots');

    const buildWell = applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: openLots[0], buildingId: 'well' },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    );
    assert.equal(buildWell.ok, true);
    assert.ok(buildWell.autoAssignedWorkerId, 'first build should auto-assign an idle healthy member');

    const buildGarden = applyBuildStart(
        state.camp,
        config,
        { v: 1, op: 'build-start', lotId: openLots[1], buildingId: 'garden' },
        { state, day: 1, survivors: state.survivors, expeditions: state.expeditions },
    );
    assert.equal(buildGarden.ok, true);
    assert.ok(buildGarden.autoAssignedWorkerId, 'second build should auto-assign the second idle healthy member');

    let currentState = state;
    let totalBurnoutDeaths = 0;
    let totalAutoRests = 0;
    let earlyRecruitResolved = false;
    let shedStarted = false;
    let tentStarted = false;
    let secondGardenStarted = false;

    for (let day = 1; day <= 16; day += 1) {
        currentState.clock.day = day;

        // 命中时段判定后，只在招募窗口内投放招募题目
        const ev = recruitFixture(currentState);
        if (ev && ev.code === 'early_direct_recruit') {
            const choiceId = (Number(currentState.camp.resources.food) || 0) >= 1 ? 'welcome_recruit' : 'welcome_shelter';
            const r = applyEventResolveOp(currentState, config, {
                v: 1,
                op: 'event-resolve',
                eventId: ev.id,
                choiceId,
            });
            assert.equal(r.ok, true);
            assert.equal(r.recruitedMember?.status, 'member');
            earlyRecruitResolved = true;
        }

        // 补建帆布帐篷（床位）、拆柴工棚与第二座菜圃（保证 3 人营地口粮净正产出）
        if (!tentStarted && (Number(currentState.camp.resources.wood) || 0) >= 8) {
            const tentRes = applyBuildStart(
                currentState.camp,
                config,
                { v: 1, op: 'build-start', lotId: openLots[2], buildingId: 'tent' },
                { state: currentState, day, survivors: currentState.survivors, expeditions: currentState.expeditions },
            );
            if (tentRes.ok) tentStarted = true;
        }
        if (!shedStarted && (Number(currentState.camp.resources.scrap) || 0) >= 4) {
            const sRes = applyBuildStart(
                currentState.camp,
                config,
                { v: 1, op: 'build-start', lotId: openLots[3], buildingId: 'salvage_shed' },
                { state: currentState, day, survivors: currentState.survivors, expeditions: currentState.expeditions },
            );
            if (sRes.ok) shedStarted = true;
        }
        if (!secondGardenStarted && openLots[4] && (Number(currentState.camp.resources.wood) || 0) >= 12 && (Number(currentState.camp.resources.water) || 0) >= 4) {
            const g2Res = applyBuildStart(
                currentState.camp,
                config,
                { v: 1, op: 'build-start', lotId: openLots[4], buildingId: 'garden' },
                { state: currentState, day, survivors: currentState.survivors, expeditions: currentState.expeditions },
            );
            if (g2Res.ok) secondGardenStarted = true;
        }

        // 将体精充沛且未在调休期内的空闲成员优先分派至在建工程，其次按菜圃 > 集水井 > 拆柴工棚补位
        const idleHealthy = Object.values(currentState.survivors.byId).filter((s) => (
            s && s.status === 'member'
            && !currentState.camp.assignments[s.id]
            && (Number(s.autoRestUntilDay) || 0) < day
            && (Number(s.stamina) || 0) >= 35
            && (Number(s.energy) || 0) >= 35
        ));
        for (const worker of idleHealthy) {
            const pendingProjectLot = Object.values(currentState.camp.lots).find(
                (l) => l?.project?.status === 'building' && (l.project.workers?.length || 0) === 0,
            );
            if (pendingProjectLot) {
                applyCampAssign(currentState.camp, config, { survivorId: worker.id, post: `build:${pendingProjectLot.id}` }, { day, survivors: currentState.survivors });
                continue;
            }
            const priorityOrder = ['garden', 'well', 'salvage_shed'];
            let assigned = false;
            for (const targetBId of priorityOrder) {
                const prodLot = Object.values(currentState.camp.lots).find((l) => {
                    if (!l?.building || l.building.buildingId !== targetBId) return false;
                    const assignedCount = Object.values(currentState.camp.assignments).filter((p) => p === l.id).length;
                    return assignedCount < 1;
                });
                if (prodLot) {
                    applyCampAssign(currentState.camp, config, { survivorId: worker.id, post: prodLot.id }, { day, survivors: currentState.survivors });
                    assigned = true;
                    break;
                }
            }
            if (assigned) continue;
        }

        recomputeCampDerived(currentState.camp, config, { day, survivors: currentState.survivors });
        const settled = settleDay(currentState, config, {
            sessionId: 'sim-16d-m1',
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
        totalBurnoutDeaths += (settled.report.injury.deaths || []).filter((d) => d.reason === 'burnout').length;
        totalAutoRests += (settled.report.injury.autoRested || []).length;
    }

    assert.equal(earlyRecruitResolved, true, 'early direct recruit opportunity must trigger within days 2-4');
    assert.equal(currentState.camp.gameOver || null, null, '16-day normal survival must not Game Over');
    assert.equal(totalBurnoutDeaths, 0, 'zero silent burnout deaths across 16 days');
    const aliveMembers = Object.values(currentState.survivors.byId).filter((s) => s && s.status === 'member');
    assert.ok(aliveMembers.length >= 3, `expected >=3 surviving formal members, got ${aliveMembers.length}`);
    assert.ok(totalAutoRests >= 1, `expected auto-rest safety net to engage cleanly over 16 days, got ${totalAutoRests}`);
    assert.ok((currentState.era || 1) >= 2, `expected to enter Era 2 by Day 16, got era=${currentState.era}`);
    assert.ok(currentState.camp.lots[openLots[0]].building?.buildingId === 'well', 'well should be completed');
    assert.ok(currentState.camp.lots[openLots[1]].building?.buildingId === 'garden', 'garden should be completed');
});
