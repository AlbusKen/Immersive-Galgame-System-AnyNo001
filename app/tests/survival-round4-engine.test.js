import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { loadSurvivalConfig } from '../src/survival/config/load.js';
import { DEFAULT_CONFIG_PATH } from '../scripts/simulate-balance-30d.mjs';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import {
    applyCampEstablish,
    createInitialCampState,
    getCampUnlockStatus,
    recomputeCampDerived,
    settleCampDay,
    transitionProjectWorkersOnComplete,
} from '../src/survival/camp-engine.js';
import { getSurvivorVitalTier } from '../src/survival/survivor-vitals.js';
import { settleDay } from '../src/survival/day-settle.js';
import { applyEventSpawnOp, settleExpiredSpecialEvents } from '../src/survival/camp-events.js';
import { applyExpeditionDepart, applyExpeditionQuickStep } from '../src/survival/expedition-planner.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(turnId, parentTurnId, ordinal, ops, body = '', prefixText = '') {
    const block = ops.length ? formatTurnBlock({ batchId: `b_${turnId}`, ops }).block : '';
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: [prefixText, block].filter(Boolean).join('\n'),
        body,
    };
}

// ① camp-locked 自愈 & 延迟首帧 start 容错
test('R4-1.1: camp-locked self-heals when established && !started, and delayed first start op on ordinal > 1 succeeds while duplicate start is rejected', () => {
    const cfg = getSampleConfig();

    // 1. established && !started -> getCampUnlockStatus.unlocked 必须为 true，绝不倒锁回 camp-locked
    const healedUnlock = getCampUnlockStatus({
        started: false,
        camp: { established: true, baseFound: true },
        survivors: { byId: { lead: { id: 'lead', status: 'member' } } },
    });
    assert.equal(healedUnlock.established, true);
    assert.equal(healedUnlock.started, false);
    assert.equal(healedUnlock.unlocked, true, 'established camp must never fall back to camp-locked when started is false');

    // 2. applyCampEstablish 建营成功分支同步兜底 state.started = true
    const bareState = {
        started: false,
        clock: { day: 1, slotIndex: 0 },
        camp: { ...createInitialCampState(cfg), established: false, baseFound: false },
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member' } } },
    };
    const estRes = applyCampEstablish(bareState, cfg, { campName: '砖窑新营' });
    assert.equal(estRes.ok, true);
    assert.equal(bareState.camp.established, true);
    assert.equal(bareState.started, true, 'applyCampEstablish must self-heal state.started = true');

    // 3. 延迟首帧 start：第 1 回合无 start op，第 2 回合 (ordinal=2) 首个 start 正常落盘；第 3 回合重复 start 仍被严格拒收
    const t1 = makeTurn('t-1', null, 1, [], '序幕对话（尚未落盘 start op）', '环顾四周');
    const t2 = makeTurn('t-2', 't-1', 2, [
        {
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'delayed-start-seed',
            protagonist: { name: '林野', occupation: '退役工兵' },
        },
    ], '正式建营开局');
    const t3 = makeTurn('t-3', 't-2', 3, [
        {
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'dup-start-seed',
        },
    ], '重复 start 尝试');

    const replayed = replayJournal([t1, t2, t3], cfg, { sessionId: 'r4-delayed-start' });
    assert.equal(replayed.started, true);
    assert.equal(replayed.startConfig?.seed, 'delayed-start-seed');
    assert.equal(replayed.camp.established, true);
    assert.equal(getCampUnlockStatus(replayed).unlocked, true);
    assert.ok(replayed.acceptedOps.some((x) => x.turnId === 't-2' && x.op.op === 'start'), 'ordinal=2 first start op must be accepted');
    assert.ok(replayed.rejectedOps.some((x) => x.turnId === 't-3' && x.op.op === 'start' && x.reason === 'start-already-executed'), 'duplicate start op must still be rejected');
});

// ② 极低体精 + 极低士气产出保底 + 过劳伤平滑 + 标准难度 2 人稳健打法存活至 Day 15
test('R4-2.1: vital workMult curve, production floor under collapsed+low-morale, softened burnout with first-day warning, and 2-member standard survival through Day 15', () => {
    const cfg = getSampleConfig();

    // 1. 体精效率阶梯核对：0.55 / 0.75 / 0.90 / 1.0
    assert.equal(getSurvivorVitalTier({ stamina: 0, energy: 50 }).workMult, 0.55);
    assert.equal(getSurvivorVitalTier({ stamina: 20, energy: 80 }).workMult, 0.75);
    assert.equal(getSurvivorVitalTier({ stamina: 45, energy: 90 }).workMult, 0.9);
    assert.equal(getSurvivorVitalTier({ stamina: 80, energy: 80 }).workMult, 1.0);

    // 2. 极低体精(0/0 -> 0.55) + 极低士气(workPenalty=0.40) 下：
    //    - 基础生存产线（well: water 6, farm: food 6）乘数保底 0.60 * resourceMult -> 产出 >= 3.6
    //    - 非基础产线（仅产 power）乘数保底 0.50 * resourceMult
    //    - 无人值守按 35% 运行，不套用人工产线的保底
    const floorCfg = structuredClone(cfg);
    floorCfg.buildings.push({
        id: 'gen',
        name: '手摇发电机',
        category: 'facility',
        ability: 'int',
        description: '仅产电力',
        levels: [{ level: 1, cost: { wood: 4 }, buildDays: 1, workerSlots: 1, effects: { produce: { power: 4 } } }],
    });
    const camp = createInitialCampState(floorCfg, { difficultyId: 'standard' });
    camp.morale = 10;
    camp.workPenalty = 0.4;
    camp.beds = 4;
    camp.memberCount = 3;
    camp.resources = { food: 20, water: 20, wood: 20, scrap: 20, meds: 4, power: 0 };
    camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 }; // water: 6, 2 slots
    camp.lots['lot-1b'].building = { buildingId: 'farm', level: 1 }; // food: 6, 2 slots
    camp.lots['lot-1c'].building = { buildingId: 'gen', level: 1 };  // power: 4, 1 slot
    camp.lots['lot-1d'].building = { buildingId: 'well', level: 1 };
    camp.assignments = { lead: 'lot-1a', s1: 'lot-1b', s2: 'lot-1c' };
    const lowState = {
        clock: { day: 3, slot: 3, slotIndex: 3, slotName: '夜晚', totalSlots: 15 },
        startConfig: { difficulty: 'standard', seed: 'r4-floor' },
        camp,
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', injury: 0, stamina: 0, energy: 0, exhaustionDays: 0, abilities: { con: 8 } },
                s1: { id: 's1', name: '苏禾', status: 'member', injury: 0, stamina: 0, energy: 0, exhaustionDays: 0, abilities: { wis: 8 } },
                s2: { id: 's2', name: '老陶', status: 'member', injury: 0, stamina: 0, energy: 0, exhaustionDays: 0, abilities: { int: 8 } },
            },
        },
        chronicles: [],
        pendingBriefLines: [],
    };
    recomputeCampDerived(lowState.camp, floorCfg, { survivors: lowState.survivors, currentDay: 3 });
    assert.ok(lowState.camp.lots['lot-1a'].efficiencyMult > 0 && lowState.camp.lots['lot-1a'].efficiencyMult < 0.6);
    assert.equal(lowState.camp.lots['lot-1d'].efficiencyMult, 0.35);

    const floorRes = settleDay(lowState, floorCfg, { sessionId: 'r4-floor', settledDay: 3, nextDay: 4 });
    // well (6 * 0.60 = 3.6), farm (6 * 0.60 = 3.6), gen (4 * 0.50 = 2.0)
    assert.equal(floorRes.report.produce.produced.water, 4.86, 'staffed 3.6 + unattended 6 × 0.35 × 0.6');
    assert.equal(floorRes.report.produce.produced.food, 3.6, 'basic food line must respect 0.60 * resourceMult floor');
    assert.equal(floorRes.report.produce.produced.power, 2, 'non-basic power line must respect 0.50 * resourceMult floor');

    // 3. R2-1 自动调休保护 + 过劳伤平滑（f3266924）：
    //    - 非战时加班且无断供时，体精 <= 15 触发自动调休撤岗并回补 +25/+22，不叠伤、清空 overworkWarned
    assert.equal(floorRes.state.survivors.byId.lead.injury, 0, 'normal schedule without severe shortage must auto-rest with 0 injury');
    assert.equal(floorRes.state.survivors.byId.lead.overworkWarned, false, 'auto-rest protection clears overworkWarned');
    assert.ok((floorRes.report.injury.autoRested || []).some((w) => w.survivorId === 'lead'), 'autoRested must include lead under normal schedule');

    //    - 战时加班（activeEdict = overtime）且无严重断供时关闭自动调休：首次透支仅记录过劳预警不叠伤，次日持续透支叠 12/8 伤；脱离透支清除预警
    const overtimeState = structuredClone(lowState);
    overtimeState.camp.activeEdict = 'overtime';
    const overtimeDay1Res = settleDay(overtimeState, floorCfg, { sessionId: 'r4-floor-ot', settledDay: 3, nextDay: 4 });
    assert.equal(overtimeDay1Res.state.survivors.byId.lead.injury, 0, 'first overwork day without severe shortage must warn only (0 injury)');
    assert.equal(overtimeDay1Res.state.survivors.byId.lead.overworkWarned, true, 'overworkWarned must be set on first overwork day under overtime');
    assert.ok((overtimeDay1Res.report.injury.overworkWarnings || []).some((w) => w.survivorId === 'lead'));
    assert.ok(overtimeDay1Res.report.briefLines.some((l) => l.includes('过劳预警')));

    // 次日继续透支（f3266924 平滑为 12/8）：lead 双归零 -> +12；s1 仅 stamina 归零 -> +8
    const day2State = structuredClone(overtimeDay1Res.state);
    day2State.survivors.byId.s1.stamina = 0;
    day2State.survivors.byId.s1.energy = 50;
    const day2Res = settleDay(day2State, floorCfg, { sessionId: 'r4-floor-ot', settledDay: 4, nextDay: 5 });
    assert.equal(day2Res.state.survivors.byId.lead.injury, 12, 'second consecutive dual-zero overwork day should add 12 injury');
    assert.equal(day2Res.state.survivors.byId.s1.injury, 8, 'second consecutive single-zero overwork day should add 8 injury');

    // 脱离透支后清除预警标记
    const recoverState = structuredClone(day2Res.state);
    delete recoverState.camp.assignments.lead;
    recoverState.survivors.byId.lead.stamina = 10;
    recoverState.survivors.byId.lead.energy = 10;
    const recoverRes = settleDay(recoverState, floorCfg, { sessionId: 'r4-floor-ot', settledDay: 5, nextDay: 6 });
    assert.equal(recoverRes.state.survivors.byId.lead.overworkWarned, false, 'leaving 0-vital overwork must clear overworkWarned');

    // 4. 标准难度 2 人稳健打法（使用真实末日求生卡配置）存活至 Day 15
    const rawCardCfg = JSON.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, 'utf8'));
    const loaded = loadSurvivalConfig({ data: { extensions: { survival_config: rawCardCfg } } });
    assert.equal(loaded.ok, true);
    const realCfg = loaded.config;

    const turns = [];
    let state = replayJournal([], realCfg, { sessionId: 'r4-day15-2p' });
    let prevId = null;
    for (let day = 1; day <= 15; day += 1) {
        const ops = [];
        if (day === 1) {
            ops.push({
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'r4-2p-steady',
                protagonist: { name: '林野', occupation: '退役工兵' },
            });
            ops.push({ v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' });
            ops.push({ v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' });
        } else {
            const campNow = state.camp;
            // 及时处理当日特殊气泡与袭击，避免白白过期扣粮扣水
            for (const ev of Object.values(state.events?.byId || {})) {
                if (ev && ev.status === 'active') {
                    ops.push({ v: 1, op: 'event-trigger', eventId: ev.id, resolution: 'handled' });
                }
            }
            for (const raid of Object.values(state.raids?.byId || {})) {
                if (raid && raid.status === 'pending') {
                    ops.push({ v: 1, op: 'raid-respond', raidId: raid.id, mode: 'defend-auto' });
                }
            }
            // 有同伴在营后依次建造菜圃与围墙；建筑竣工后会自动转值守！
            const hasActiveProj = Object.values(campNow.lots).some((l) => l.project?.status === 'building');
            let newBuildLotId = null;
            if (!hasActiveProj && !campNow.lots['lot-1b'].building && !campNow.lots['lot-1b'].project) {
                ops.push({ v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'garden' });
                newBuildLotId = 'lot-1b';
            } else if (!hasActiveProj && day >= 6 && !campNow.lots['lot-1c'].building && !campNow.lots['lot-1c'].project) {
                ops.push({ v: 1, op: 'build-start', lotId: 'lot-1c', buildingId: 'wall' });
                newBuildLotId = 'lot-1c';
            }
            const members = Object.values(state.survivors.byId).filter((s) => s && s.status === 'member');
            const activeProjLot = Object.values(campNow.lots).find((l) => l.project?.status === 'building');
            const buildLotId = newBuildLotId || activeProjLot?.id || null;
            const wellLot = Object.values(campNow.lots).find((l) => l.building?.buildingId === 'well');
            const gardenLot = Object.values(campNow.lots).find((l) => l.building?.buildingId === 'garden');
            const plannedAssignments = { ...(campNow.assignments || {}) };
            for (const m of members) {
                const needRest = (m.stamina <= 30 || m.energy <= 30);
                if (needRest && plannedAssignments[m.id]) {
                    ops.push({ v: 1, op: 'unassign', survivorId: m.id });
                    delete plannedAssignments[m.id];
                } else if (!needRest && !plannedAssignments[m.id]) {
                    if (buildLotId && !Object.values(plannedAssignments).includes(`build:${buildLotId}`)) {
                        ops.push({ v: 1, op: 'assign', survivorId: m.id, post: `build:${buildLotId}` });
                        plannedAssignments[m.id] = `build:${buildLotId}`;
                    } else if (wellLot && !Object.values(plannedAssignments).includes(wellLot.id)) {
                        ops.push({ v: 1, op: 'assign', survivorId: m.id, post: wellLot.id });
                        plannedAssignments[m.id] = wellLot.id;
                    } else if (gardenLot && !Object.values(plannedAssignments).includes(gardenLot.id)) {
                        ops.push({ v: 1, op: 'assign', survivorId: m.id, post: gardenLot.id });
                        plannedAssignments[m.id] = gardenLot.id;
                    }
                }
            }
            // 若全员已进入疲惫区间，用 1 段显式「休整 +6h」+ 3 段常规推进完成当日 24h
            let usedRestSlot = false;
            if (members.some((m) => m.stamina <= 45 || m.energy <= 45)) {
                ops.push({ v: 1, op: 'clock', advance: 1, reason: '营地休整 +6h' });
                usedRestSlot = true;
            }
            if (campNow.morale < 45 && campNow.activeEdict !== 'rest_ration') {
                ops.push({ v: 1, op: 'edict', edictId: 'rest_ration' });
            }
            ops.push({ v: 1, op: 'clock', advance: usedRestSlot ? 3 : 4, reason: `steady-d${day}` });
        }
        if (day === 1) {
            ops.push({ v: 1, op: 'clock', advance: 4, reason: `steady-d${day}` });
        }
        const body = day === 1
            ? '[surv:companion|老陶|泥瓦木工|五十二岁敦实中年男]'
            : (day % 4 === 0 ? '[surv:res|wood|+4|拾荒][surv:res|scrap|+4|拾荒]' : '');
        const tid = `s15_d${day}`;
        turns.push(makeTurn(tid, prevId, day, ops, body));
        prevId = tid;
        state = replayJournal(turns, realCfg, { sessionId: 'r4-day15-2p' });
    }
    assert.ok(state.clock.day >= 15, `expected to reach day >= 15, got ${state.clock.day}`);
    assert.equal(state.camp.gameOver || null, null, `2-member steady play must survive through Day 15 without game over: ${JSON.stringify(state.camp.gameOver)}`);
    assert.equal(state.camp.deaths, 0, '2-member steady play should suffer 0 deaths through Day 15');
    assert.ok(state.camp.morale >= 10, `morale should remain healthy, got ${state.camp.morale}`);
});

// ③ 建筑竣工自动转值守（含超槽位释放与 dayReports 文案）
test('R4-2.2: transitionProjectWorkersOnComplete auto-assigns builders up to workerSlots, releases overflow, and records transition copy in dayReports', () => {
    const cfg = getSampleConfig();
    // 旧配置仅一工位，也能转入两人，第三人释放为空闲。
    const testCfg = structuredClone(cfg);
    testCfg.buildings.find((b) => b.id === 'well').levels[0].workerSlots = 1;

    const camp = createInitialCampState(testCfg, { difficultyId: 'standard' });
    camp.beds = 4;
    camp.memberCount = 2;
    camp.resources = { food: 20, water: 20, wood: 20, scrap: 20, meds: 4, power: 0 };
    camp.lots['lot-1a'].project = {
        status: 'building',
        kind: 'build',
        buildingId: 'well',
        targetLevel: 1,
        buildDays: 1,
        progress: 0,
        paidCost: { wood: 10, scrap: 6 },
        requiredWorkers: 1,
        workers: ['lead', 's1', 's2'],
        buildPower: 2,
        delayedDays: 0,
    };
    camp.assignments = { lead: 'build:lot-1a', s1: 'build:lot-1a', s2: 'build:lot-1a' };

    const state = {
        clock: { day: 1, slotIndex: 3, slotName: '夜晚' },
        startConfig: { difficulty: 'standard', seed: 'r4-build-trans' },
        camp,
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', injury: 0, stamina: 90, energy: 90 },
                s1: { id: 's1', name: '苏禾', status: 'member', injury: 0, stamina: 90, energy: 90 },
            },
        },
        raids: { byId: {}, history: [], ops: [] },
        orders: { cornerstones: [] },
        chronicles: [],
        pendingBriefLines: [],
    };

    state.survivors.byId.s2 = { ...state.survivors.byId.s1, id: 's2', name: '老陶' };
    const settled = settleCampDay(state, testCfg, { sessionId: 'r4-build-trans', settledDay: 1, nextDay: 2 });
    assert.equal(settled.ok, true);
    assert.equal(settled.state.camp.lots['lot-1a'].building?.buildingId, 'well');
    assert.equal(settled.state.camp.assignments.lead, 'lot-1a', 'first builder must auto-transition into facility post');
    assert.equal(settled.state.camp.assignments.s1, 'lot-1a');
    assert.equal(settled.state.camp.assignments.s2, undefined, 'overflow builder beyond workerSlots must be released to idle');
    assert.deepEqual(settled.state.camp.lots['lot-1a'].workers, ['lead', 's1']);

    const comp = settled.report.build.completed[0];
    assert.equal(comp.lotId, 'lot-1a');
    assert.equal(comp.buildingId, 'well');
    assert.equal(comp.level, 1);
    assert.deepEqual(comp.assignedIds, ['lead', 's1']);
    assert.deepEqual(comp.releasedIds, ['s2']);
    assert.ok(comp.transitionNote.includes('【集水井 Lv.1】已竣工，林野、苏禾已自动转入值守'), `unexpected transitionNote: ${comp.transitionNote}`);
    assert.ok(settled.report.briefLines.some((l) => l.includes(comp.transitionNote)));

    // 0 工位建筑（如帆布帐篷）竣工时全部施工人员释放为空闲
    const campZeroSlot = createInitialCampState(testCfg, { difficultyId: 'standard' });
    campZeroSlot.lots['lot-1b'].building = { buildingId: 'tent', level: 1 };
    campZeroSlot.assignments = { lead: 'build:lot-1b', s1: 'build:lot-1b' };
    const zeroTrans = transitionProjectWorkersOnComplete(campZeroSlot, 'lot-1b', testCfg);
    assert.deepEqual(zeroTrans.assignedIds, []);
    assert.deepEqual(zeroTrans.releasedIds, ['lead', 's1']);
    assert.equal(campZeroSlot.assignments.lead, undefined);
});

// ④ 显式「休整 +6h」增强恢复（含断供下 0.7 折减）
test('R4-2.3: explicit rest +6h clock grants 16/14 (with bed) and 10/9 (no bed), and applies 0.7 shortage multiplier instead of 0.4', () => {
    const cfg = getSampleConfig();

    const makeBaseTurns = (seed, extraBody = '', restReason = '全员休整 +6h') => [
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed, protagonist: { name: '林野', occupation: '退役工兵' } },
        ], extraBody),
        // 先让 lead 处于有床位/断供或有供状态并降低体精，通过一次休整 clock 观察精确增量
        makeTurn('t2', 't1', 2, [
            { v: 1, op: 'clock', advance: 1, reason: restReason },
        ]),
    ];

    // 1. 有床位 + 断供（先跨 1 天消耗体精至 < 80 避免触顶 100 截断）：体力 +Math.round(16 * 0.7) = +11，精力 +Math.round(14 * 0.7) = +10
    const shortageCfg = structuredClone(cfg);
    shortageCfg.resources.find((r) => r.id === 'food').initial = 0;
    shortageCfg.resources.find((r) => r.id === 'water').initial = 0;
    const beforeRestShort = replayJournal([
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r4-rest-short', protagonist: { name: '林野', occupation: '退役工兵' } },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'clock', advance: 4, reason: '施工一整日' },
        ]),
    ], shortageCfg, { sessionId: 'r4-rest-short' });
    const sBefore = beforeRestShort.survivors.byId.lead.stamina;
    const eBefore = beforeRestShort.survivors.byId.lead.energy;
    assert.ok(sBefore <= 80 && eBefore <= 80, `lead vitals should drop well below 100 (got ${sBefore}/${eBefore})`);

    const afterRestShort = replayJournal([
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r4-rest-short', protagonist: { name: '林野', occupation: '退役工兵' } },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'clock', advance: 4, reason: '施工一整日' },
        ]),
        makeTurn('t2', 't1', 2, [
            { v: 1, op: 'clock', advance: 1, reason: '全员休整 +6h' },
        ]),
    ], shortageCfg, { sessionId: 'r4-rest-short' });
    assert.equal(afterRestShort.survivors.byId.lead.stamina - sBefore, Math.round(16 * 0.7), 'rest +6h with bed under shortage must restore +11 stamina');
    assert.equal(afterRestShort.survivors.byId.lead.energy - eBefore, Math.round(14 * 0.7), 'rest +6h with bed under shortage must restore +10 energy');

    // 2. 无床位 + 断供：体力 +Math.round(10 * 0.7) = +7，精力 +Math.round(9 * 0.7) = +6
    const noBedCfg = structuredClone(shortageCfg);
    noBedCfg.buildings.find((b) => b.id === 'core-fire').levels[0].effects.capacity.beds = 0;
    const beforeNoBed = replayJournal([
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r4-rest-nobed', protagonist: { name: '林野', occupation: '退役工兵' } },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'clock', advance: 4, reason: '施工一整日' },
        ]),
    ], noBedCfg, { sessionId: 'r4-rest-nobed' });
    const afterNoBed = replayJournal([
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r4-rest-nobed', protagonist: { name: '林野', occupation: '退役工兵' } },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'clock', advance: 4, reason: '施工一整日' },
        ]),
        makeTurn('t2', 't1', 2, [
            { v: 1, op: 'clock', advance: 1, reason: '原地休息 +6h' },
        ]),
    ], noBedCfg, { sessionId: 'r4-rest-nobed' });
    assert.equal(afterNoBed.survivors.byId.lead.stamina - beforeNoBed.survivors.byId.lead.stamina, Math.round(10 * 0.7));
    assert.equal(afterNoBed.survivors.byId.lead.energy - beforeNoBed.survivors.byId.lead.energy, Math.round(9 * 0.7));

    // 3. 有床位 + 供足：体力 +16、精力 +14（f3266924 将日常在岗跨日消耗降至 -10/-8，需连续工作 2 日降至 80/84 以避免 +16/+14 触顶 100 截断）
    const suppliedPreTurns = [
        makeTurn('t1', null, 1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r4-rest-ok', protagonist: { name: '林野', occupation: '退役工兵' } },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'clock', advance: 4, reason: 'day1' },
        ]),
        makeTurn('t2', 't1', 2, [
            { v: 1, op: 'clock', advance: 4, reason: 'day2' },
        ]),
    ];
    const beforeSupplied = replayJournal(suppliedPreTurns, cfg, { sessionId: 'r4-rest-ok' });
    assert.ok(
        beforeSupplied.survivors.byId.lead.stamina <= 84 && beforeSupplied.survivors.byId.lead.energy <= 86,
        `lead vitals must leave >= 16/14 headroom below 100 (got ${beforeSupplied.survivors.byId.lead.stamina}/${beforeSupplied.survivors.byId.lead.energy})`,
    );
    const afterSupplied = replayJournal([
        ...suppliedPreTurns,
        makeTurn('t3', 't2', 3, [
            { v: 1, op: 'clock', advance: 1, reason: '休整 +6h' },
        ]),
    ], cfg, { sessionId: 'r4-rest-ok' });
    assert.equal(afterSupplied.survivors.byId.lead.stamina - beforeSupplied.survivors.byId.lead.stamina, 16);
    assert.equal(afterSupplied.survivors.byId.lead.energy - beforeSupplied.survivors.byId.lead.energy, 14);
});

// ⑤ 士气归零 24h“濒临瓦解”缓冲窗（抢救成功 & 逾期瓦解）
test('R4-2.4: morale zero grants a 24h collapseGraceDay buffer; recovering to >= 10 clears grace, staying < 10 next day triggers morale-collapse gameOver', () => {
    const cfg = structuredClone(getSampleConfig());
    cfg.rules.randomEventChance = 0; // 排除随机事件干扰士气验证
    cfg.timeline = [];

    const baseCamp = createInitialCampState(cfg, { difficultyId: 'standard' });
    baseCamp.morale = 2;
    baseCamp.beds = 2;
    baseCamp.memberCount = 1;
    baseCamp.resources = { food: 0, water: 0, wood: 10, scrap: 10, meds: 4, power: 0 };
    // 移除核心火塘士气加成确保当日归零
    baseCamp.lots['lot-core'].building = null;

    const baseState = {
        clock: { day: 3, slotIndex: 3, slotName: '夜晚' },
        startConfig: { difficulty: 'standard', seed: 'r4-grace' },
        camp: baseCamp,
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', injury: 0, stamina: 80, energy: 80, exhaustionDays: 0 },
            },
        },
        chronicles: [],
        pendingBriefLines: [],
    };

    // 第 3 -> 4 天结算：士气首次归零，不立即 Game Over，写入 collapseGraceDay = 4
    const day4Res = settleDay(baseState, cfg, { sessionId: 'r4-grace', settledDay: 3, nextDay: 4 });
    assert.equal(day4Res.state.camp.morale, 0);
    assert.equal(day4Res.state.camp.gameOver || null, null, 'first morale-zero day must NOT immediately trigger gameOver');
    assert.equal(day4Res.state.camp.collapseGraceDay, 4);
    assert.ok(day4Res.report.morale.collapseWarning?.includes('士气归零 · 濒临瓦解'));
    assert.ok(day4Res.report.briefLines.some((l) => l.includes('明日结算前拉回至 ≥10 可稳住局势')));

    // 分支 A：次日结算前拉回士气至 >= 10 -> 清除 collapseGraceDay，无 Game Over
    const rescueInput = structuredClone(day4Res.state);
    rescueInput.camp.resources.food = 20;
    rescueInput.camp.resources.water = 20;
    rescueInput.camp.morale = 18;
    const rescuedRes = settleDay(rescueInput, cfg, { sessionId: 'r4-grace', settledDay: 4, nextDay: 5 });
    assert.ok(rescuedRes.state.camp.morale >= 10);
    assert.equal(rescuedRes.state.camp.collapseGraceDay, null, 'recovering morale >= 10 must clear collapseGraceDay');
    assert.equal(rescuedRes.state.camp.gameOver || null, null);
    assert.equal(rescuedRes.report.morale.collapseGraceCleared, true);

    // 分支 B：次日结算仍 < 10 -> 正式触发 morale-collapse Game Over
    const failInput = structuredClone(day4Res.state);
    failInput.camp.resources.food = 20;
    failInput.camp.resources.water = 20;
    failInput.camp.morale = 5; // 仍 < 10
    const failedRes = settleDay(failInput, cfg, { sessionId: 'r4-grace', settledDay: 4, nextDay: 5 });
    assert.ok(failedRes.state.camp.gameOver, 'failing to raise morale to >= 10 by collapseGraceDay must trigger gameOver');
    assert.equal(failedRes.state.camp.gameOver.reason, 'morale-collapse');
    assert.equal(failedRes.report.morale.collapseTriggered, true);
});

// ⑥ AI 预生成事件默认 2 天决策窗口
test('R4-3.1: applyEventSpawnOp defaults expiresDay to targetDay + 1 (2 daytime windows) and honors explicit expiresDay', () => {
    const cfg = getSampleConfig();
    const state = {
        clock: { day: 2, slotIndex: 0 },
        camp: createInitialCampState(cfg, { difficultyId: 'standard' }),
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member' } } },
        events: { byId: {}, spawnedDays: [], ops: [] },
        chronicles: [],
        pendingBriefLines: [],
    };

    const spawnDefault = applyEventSpawnOp(state, {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_ai_2day',
        day: 2,
        kind: 'anomaly',
        badgeLabel: '电台杂音',
        title: '短波频道传来微弱坐标',
        summary: '信号断续，需尽快决断是否回呼。',
        choices: [{ id: 'c1', label: '监听记录', desc: '零消耗' }],
    });
    assert.equal(spawnDefault.ok, true);
    assert.equal(spawnDefault.event.expiresDay, 3, 'default expiresDay must be targetDay + 1');

    // 显式传入 expiresDay = 2 仍被尊重且通过 ops-schema 校验
    const opExplicit = {
        v: 1,
        op: 'event-spawn',
        eventId: 'ev_ai_1day',
        day: 2,
        expiresDay: 2,
        kind: 'urgent',
        badgeLabel: '紧急漏水',
        title: '水桶裂口扩大',
        summary: '当天内必须处理。',
        choices: [{ id: 'c1', label: '立即堵漏', desc: '零消耗' }],
    };
    assert.equal(validateOp(opExplicit).ok, true, 'ops-schema must accept optional expiresDay on event-spawn');
    const spawnExplicit = applyEventSpawnOp(state, opExplicit);
    assert.equal(spawnExplicit.ok, true);
    assert.equal(spawnExplicit.event.expiresDay, 2);

    // 跨至第 3 天：ev_ai_1day 过期，ev_ai_2day 保持 active（第 2 个白天窗口！）
    settleExpiredSpecialEvents(state, cfg, { currentDay: 3, sessionId: 'r4-ev-win' });
    assert.equal(state.events.byId.ev_ai_1day.status, 'expired');
    assert.equal(state.events.byId.ev_ai_2day.status, 'active', 'default AI event must remain active on targetDay + 1');

    // 跨至第 4 天：ev_ai_2day 过期
    settleExpiredSpecialEvents(state, cfg, { currentDay: 4, sessionId: 'r4-ev-win' });
    assert.equal(state.events.byId.ev_ai_2day.status, 'expired', 'default AI event must expire after targetDay + 1');
});

// ⑦ expedition-quick-step 纯程序单步探索确定性推进与终点归队闭环
test('R4-3.3: expedition-quick-step validates schema, runs deterministically with skill checks, flags combat encounters, supports breakout, and auto-returns at final node', () => {
    const cfg = getSampleConfig();

    // 1. ops-schema 校验
    assert.equal(validateOp({ v: 1, op: 'expedition-quick-step', expeditionId: 'exp_q1' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'expedition-quick-step', expId: 'exp_q1', action: 'breakout' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'expedition-quick-step' }).ok, false);
    assert.equal(validateOp({ v: 1, op: 'expedition-quick-step', expeditionId: 'exp_q1', action: 'invalid' }).ok, false);

    // 2. 构造完整重放流程并核验确定性（同一血统重放两次结果完全一致）
    const buildTurns = () => [
        makeTurn('t1', null, 1, [
            {
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'r4-qstep-seed',
                protagonist: { name: '林野', occupation: '荒原斥候' },
            },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'expedition-depart', expId: 'exp_q1', leader: 'lead', squad: ['lead'], destId: 'ruined-gas' },
        ]),
    ];

    const sBase = replayJournal(buildTurns(), cfg, { sessionId: 'r4-qstep-sess' });
    const exp0 = sBase.expeditions.byId.exp_q1;
    assert.equal(exp0.status, 'active');
    assert.equal(sBase.camp.assignments.lead, undefined, 'lead post should be temporarily cleared while on expedition');
    const totalNodes = exp0.nodes.length;
    assert.ok(totalNodes >= 2);

    // 逐步推进直至终点归队（若命中 combat 遭遇则验证 encounterKind === 'combat' 后执行 breakout 强行突围）
    const turns = buildTurns();
    let prev = 't1';
    let curState = sBase;
    let sawCombat = false;
    let stepOrd = 2;

    for (let guard = 0; guard < 10 && curState.expeditions.byId.exp_q1.status === 'active'; guard += 1) {
        const expNow = curState.expeditions.byId.exp_q1;
        const lastRes = expNow.lastQuickStepResult;
        const needBreakout = Boolean(lastRes && lastRes.encounterKind === 'combat' && expNow.pendingEncounter);
        const tid = `t_qs_${stepOrd}`;
        turns.push(makeTurn(tid, prev, stepOrd, [
            {
                v: 1,
                op: 'expedition-quick-step',
                expeditionId: 'exp_q1',
                ...(needBreakout ? { action: 'breakout' } : {}),
            },
        ]));
        prev = tid;
        stepOrd += 1;
        curState = replayJournal(turns, cfg, { sessionId: 'r4-qstep-sess' });
        const stepRes = curState.expeditions.byId.exp_q1.lastQuickStepResult;
        assert.ok(stepRes, 'lastQuickStepResult must be populated');
        if (stepRes.encounterKind === 'combat') {
            sawCombat = true;
            assert.ok(stepRes.combatId && stepRes.enemyName && stepRes.encounter, 'combat quick-step must expose encounter metadata for UI');
        }
    }

    const finalExp = curState.expeditions.byId.exp_q1;
    assert.equal(finalExp.status, 'returned', 'reaching final node must auto-complete and return expedition');
    assert.equal(finalExp.lastQuickStepResult.completed, true);
    assert.ok(finalExp.stepHistory.length >= totalNodes);
    assert.ok(Object.keys(finalExp.collectedLoot).length > 0, 'completed quick-step expedition must collect loot');
    assert.equal(curState.camp.assignments.lead, 'build:lot-1a', 'returning squad member must restore prior camp post');
    assert.ok(curState.chronicles.some((c) => c.source === 'expedition-quick-step' || c.kind === 'expedition'), 'quick-step must write chronicles');

    // 确定性验证：重新重放相同血统必须得到完全一致的结果
    const replayedAgain = replayJournal(turns, cfg, { sessionId: 'r4-qstep-sess' });
    assert.deepEqual(replayedAgain.expeditions.byId.exp_q1.stepHistory, finalExp.stepHistory);
    assert.deepEqual(replayedAgain.camp.resources, curState.camp.resources);

    // 额外直接构造含明确 enemy 节点的探索，确保 100% 覆盖 combat 标注与非活跃拒收
    const directState = replayJournal(buildTurns(), cfg, { sessionId: 'r4-qstep-combat' });
    const dExp = directState.expeditions.byId.exp_q1;
    dExp.nodes = [
        {
            index: 0,
            kind: 'enemy',
            title: '遭遇敌情：荒原掠夺者',
            enemyName: '荒原掠夺者',
            enemyTier: 'normal',
            danger: 2,
            combatId: 'surv_cbt_test01',
            rewardLoot: { scrap: 6, food: 4 },
            resolved: false,
            outcome: null,
        },
        {
            index: 1,
            kind: 'loot',
            title: '搜刮点：加油站仓库',
            loot: { food: 4, water: 4 },
            resolved: false,
        },
    ];
    dExp.currentNodeIndex = 0;

    const cStep = applyExpeditionQuickStep(directState, cfg, { v: 1, op: 'expedition-quick-step', expeditionId: 'exp_q1' }, { sessionId: 'r4-qstep-combat' });
    assert.equal(cStep.ok, true);
    assert.equal(cStep.stepResult.encounterKind, 'combat');
    assert.equal(cStep.stepResult.combatId, 'surv_cbt_test01');
    assert.equal(cStep.stepResult.enemyName, '荒原掠夺者');
    assert.equal(dExp.status, 'active');

    const bStep = applyExpeditionQuickStep(directState, cfg, { v: 1, op: 'expedition-quick-step', expeditionId: 'exp_q1', action: 'breakout' }, { sessionId: 'r4-qstep-combat' });
    assert.equal(bStep.ok, true);
    assert.equal(bStep.stepResult.encounterKind, 'combat-breakout');
    assert.equal(dExp.currentNodeIndex, 1);

    const endStep = applyExpeditionQuickStep(directState, cfg, { v: 1, op: 'expedition-quick-step', expeditionId: 'exp_q1' }, { sessionId: 'r4-qstep-combat' });
    assert.equal(endStep.ok, true);
    assert.equal(endStep.stepResult.completed, true);
    assert.equal(dExp.status, 'returned');

    // 已结束探索再次快检应被拒收
    const rejectedAfterEnd = applyExpeditionQuickStep(directState, cfg, { v: 1, op: 'expedition-quick-step', expeditionId: 'exp_q1' }, { sessionId: 'r4-qstep-combat' });
    assert.equal(rejectedAfterEnd.ok, false);
    assert.equal(rejectedAfterEnd.reason, 'expedition-not-active');
    assert.ok(sawCombat || cStep.stepResult.encounterKind === 'combat');
});
