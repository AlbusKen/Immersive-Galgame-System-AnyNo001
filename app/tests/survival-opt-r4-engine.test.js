// R4 核心引擎调优定向单测：
// 1) 次级试探袭击自动结算防秒杀保护（非濒危主角钳位至 <= 82 + 清晰简报；濒危主角 >= 85 允许阵亡；普通健康成员防无预警秒杀）
// 2) 中前期木材平衡（salvage_shed Lv.1/Lv.2 木材日产 7/11；wall Lv.1 造价 wood:10/scrap:8；3-4 人营地 D7-D10 自然建墙）
// 3) 极寒供暖燃料大缺口应急烧木单日封顶 6
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import {
    createInitialCampState,
    recomputeCampDerived,
    applyBuildStart,
} from '../src/survival/camp-engine.js';
import {
    createInitialRaidsState,
    registerTimelineRaids,
    resolveRaidAutoDefense,
    settleOverdueRaidsAuto,
} from '../src/survival/edict-raid-engine.js';
import { settleDay } from '../src/survival/day-settle.js';
import { getBuildingDefV2, getEffectiveBuildingLevelDef } from '../src/survival/industry-engine.js';
import { getWeatherForDay } from '../src/survival/grid-thermal-engine.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeBaseState(cfg, overrides = {}) {
    const camp = createInitialCampState(cfg, { name: '青禾渡口' });
    camp.established = true;
    camp.memberCount = 1;
    camp.beds = 4;
    camp.morale = 60;
    camp.defense = 0;
    camp.resources = {
        ...camp.resources,
        food: 30,
        water: 30,
        wood: 25,
        scrap: 20,
        fuel: 0,
        medicine: 4,
    };
    const state = {
        clock: { day: 4, slot: 3, slotIndex: 3, slotName: '夜晚', totalSlots: 16 },
        startConfig: { difficulty: 'standard', seed: 'r4-engine-test' },
        era: 1,
        camp,
        raids: createInitialRaidsState(),
        survivors: {
            byId: {
                lead: {
                    id: 'lead',
                    name: '林野',
                    status: 'member',
                    isProtagonist: true,
                    injury: 0,
                    stamina: 85,
                    energy: 85,
                    exhaustionDays: 0,
                    abilities: { str: 12, dex: 11, con: 12, int: 11, wis: 11, cha: 12 },
                },
            },
        },
        chronicles: [],
        pendingBriefLines: [],
        ...overrides,
    };
    recomputeCampDerived(state.camp, cfg, { survivors: state.survivors, currentDay: state.clock.day });
    return state;
}

function registerSampleRaid(state, cfg, { id = 'raid_probe_d4', day = 4, title = '外围拾荒者试探', raidStrength = 26 } = {}) {
    const res = registerTimelineRaids(state, cfg, [{
        id,
        kind: 'raid',
        day,
        title,
        brief: '外围出现武装试探小队。',
        raidStrength,
    }], { sessionId: 'r4-raid-sess' });
    assert.equal(res.length, 1);
    return res[0];
}

test('R4-ENG-1: non-critical protagonist (injury 0 or 60 or 78) survives breached auto-raid clamped <= 82 with clear warning brief and no gameOver', () => {
    const cfg = getConfig();

    // 1a) 健康主角 (injury: 0) 遭遇防线被破，不致死、不触发 gameOver，简报明确写出失窃与警示
    const sHealthy = makeBaseState(cfg);
    sHealthy.camp.defense = 0;
    const rHealthy = registerSampleRaid(sHealthy, cfg, { id: 'raid_d4_healthy', day: 4, raidStrength: 28 });
    const resHealthy = resolveRaidAutoDefense(sHealthy, cfg, rHealthy.id, { sessionId: 'r4-healthy' });
    assert.equal(resHealthy.ok, true);
    assert.equal(resHealthy.raid.outcome, 'breached');
    assert.equal(sHealthy.survivors.byId.lead.status, 'member');
    assert.ok(sHealthy.survivors.byId.lead.injury > 0 && sHealthy.survivors.byId.lead.injury <= 82);
    assert.equal(resHealthy.raid.deaths.length, 0);
    assert.ok(resHealthy.summaryLine.includes('物资失窃'), `summary should mention 物资失窃: ${resHealthy.summaryLine}`);
    assert.ok(resHealthy.summaryLine.includes('修筑防线'), `summary should advise 修筑防线: ${resHealthy.summaryLine}`);

    // 1b) 中重伤但非濒危主角 (injury: 60 / 78) 经跨日逾期自动结算 + settleDay，伤势严格钳位至 82，绝不秒杀触发 gameOver
    for (const initInjury of [60, 78]) {
        const st = makeBaseState(cfg);
        st.camp.defense = 0;
        st.survivors.byId.lead.injury = initInjury;
        const raid = registerSampleRaid(st, cfg, { id: `raid_d4_inj_${initInjury}`, day: 4, raidStrength: 30 });

        const settledRaids = settleOverdueRaidsAuto(st, cfg, { sessionId: `r4-clamp-${initInjury}`, currentDay: 5 });
        assert.equal(settledRaids.length, 1);
        assert.equal(settledRaids[0].outcome, 'breached');
        assert.equal(st.survivors.byId.lead.status, 'member', `lead with initial injury ${initInjury} must not be one-shot killed`);
        assert.ok(st.survivors.byId.lead.injury <= 82, `lead injury must clamp <= 82, got ${st.survivors.byId.lead.injury}`);
        assert.equal(st.survivors.byId.lead.injury, 82, `lead injury (${initInjury} + 22..34) should clamp exactly to 82`);
        assert.equal(settledRaids[0].deaths.length, 0);
        assert.equal(settledRaids[0].wounds[0].clampedByProtection, true);

        const lastBrief = st.pendingBriefLines[st.pendingBriefLines.length - 1] || '';
        assert.ok(lastBrief.includes('物资失窃'), `brief should cite 物资失窃: ${lastBrief}`);
        assert.ok(lastBrief.includes('重伤告急'), `brief should cite 重伤告急: ${lastBrief}`);
        assert.ok(lastBrief.includes('救治'), `brief should prompt 救治: ${lastBrief}`);
        assert.ok(lastBrief.includes('修筑防线'), `brief should prompt 修筑防线: ${lastBrief}`);

        // 继续走 settleDay（无断供无过劳），绝不误判为油尽灯枯 gameOver
        const dayRes = settleDay(st, cfg, { sessionId: `r4-clamp-${initInjury}`, settledDay: 4, nextDay: 5 });
        assert.equal(dayRes.ok, true);
        assert.equal(dayRes.state.survivors.byId.lead.status, 'member');
        assert.equal(dayRes.state.camp.gameOver || null, null);
    }

    // 1c) 次级试探袭击下普通健康成员 (injury: 65 < 70) 单次自动结算同样钳位至 <= 82 不被无预警秒杀
    const stMember = makeBaseState(cfg);
    stMember.camp.defense = 0;
    stMember.camp.memberCount = 1;
    stMember.survivors.byId = {
        guard1: {
            id: 'guard1',
            name: '苏禾',
            status: 'member',
            injury: 65,
            stamina: 80,
            energy: 80,
            exhaustionDays: 0,
        },
    };
    const rMem = registerSampleRaid(stMember, cfg, { id: 'raid_d4_member_guard', day: 4, raidStrength: 28 });
    const resMem = resolveRaidAutoDefense(stMember, cfg, rMem.id, { sessionId: 'r4-member-clamp' });
    assert.equal(resMem.ok, true);
    assert.equal(stMember.survivors.byId.guard1.status, 'member');
    assert.equal(stMember.survivors.byId.guard1.injury, 82);
    assert.equal(resMem.raid.deaths.length, 0);
});

test('R4-ENG-2: already critical protagonist (injury >= 85) can die when breached raid is left undefended', () => {
    const cfg = getConfig();
    const st = makeBaseState(cfg);
    st.camp.defense = 0;
    st.survivors.byId.lead.injury = 86;
    const raid = registerSampleRaid(st, cfg, { id: 'raid_d4_critical_lead', day: 4, raidStrength: 30 });

    const res = resolveRaidAutoDefense(st, cfg, raid.id, { sessionId: 'r4-critical-die' });
    assert.equal(res.ok, true);
    assert.equal(res.raid.outcome, 'breached');
    assert.equal(st.survivors.byId.lead.injury, 100);
    assert.equal(st.survivors.byId.lead.status, 'dead');
    assert.deepEqual(res.raid.deaths, ['lead']);

    const dayRes = settleDay(st, cfg, { sessionId: 'r4-critical-die', settledDay: 4, nextDay: 5 });
    assert.equal(dayRes.ok, true);
    assert.ok(dayRes.state.camp.gameOver, 'dead critical protagonist should trigger gameOver on day settle');
});

test('R4-ENG-3: salvage_shed Lv.1/Lv.2 wood output (7/11), wall Lv.1 cost ({wood:10, scrap:8}), and D7-D10 wall reachability', () => {
    const cfg = getConfig();

    const v2Cfg = {
        ...cfg,
        buildings: (cfg.buildings || []).filter((b) => b.id !== 'wall'),
    };
    const shedDef = getBuildingDefV2('salvage_shed', v2Cfg);
    assert.ok(shedDef, 'salvage_shed building definition must exist');
    const shedLv1 = getEffectiveBuildingLevelDef('salvage_shed', 1, null, v2Cfg);
    const shedLv2 = getEffectiveBuildingLevelDef('salvage_shed', 2, null, v2Cfg);
    assert.equal(shedLv1.effects.produce.wood, 7);
    assert.equal(shedLv1.effects.produce.scrap, 2);
    assert.equal(shedLv2.effects.produce.wood, 11);
    assert.equal(shedLv2.effects.produce.scrap, 5);

    const wallLv1 = getEffectiveBuildingLevelDef('wall', 1, null, v2Cfg);
    assert.deepEqual(wallLv1.cost, { wood: 10, scrap: 8 });
    assert.equal(wallLv1.buildDays, 2);
    assert.equal(wallLv1.effects.defense, 18);
    assert.equal(wallLv1.effects.unlock?.ring, undefined);

    // 3 人营地拥有 Lv.1 拆柴工棚，验证在 D7-D10 窗口内可自然攒够资源开工并建成锈铁围墙
    const st = makeBaseState(v2Cfg);
    st.clock.day = 3;
    st.camp.memberCount = 3;
    st.camp.resources = {
        ...st.camp.resources,
        food: 40,
        water: 40,
        wood: 2,
        scrap: 4,
        fuel: 0,
        medicine: 4,
    };
    st.survivors.byId.s1 = {
        id: 's1', name: '苏禾', status: 'member', injury: 0, stamina: 95, energy: 95, exhaustionDays: 0,
        abilities: { str: 14, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
    };
    st.survivors.byId.s2 = {
        id: 's2', name: '陈木', status: 'member', injury: 0, stamina: 95, energy: 95, exhaustionDays: 0,
        abilities: { str: 13, dex: 11, con: 11, int: 10, wis: 10, cha: 10 },
    };
    // 已建成 1 级拆柴工棚与基础火塘，s1 驻守拆柴工棚
    st.camp.lots['lot-1a'].building = { buildingId: 'salvage_shed', level: 1 };
    st.camp.lots['lot-1a'].durability = 100;
    st.camp.assignments = { s1: 'lot-1a' };
    recomputeCampDerived(st.camp, v2Cfg, { survivors: st.survivors, currentDay: 3 });

    let wallStartedDay = null;
    let wallCompletedDay = null;
    let cur = st;
    for (let day = 3; day <= 10; day += 1) {
        if (!wallStartedDay && cur.camp.resources.wood >= 10 && cur.camp.resources.scrap >= 8) {
            const buildRes = applyBuildStart(cur.camp, v2Cfg, {
                lotId: 'lot-1b',
                buildingId: 'wall',
            }, { state: cur, survivors: cur.survivors, day });
            assert.equal(buildRes.ok, true, `wall build-start should succeed on day ${day}: ${buildRes.message}`);
            wallStartedDay = day;
        }
        const dayRes = settleDay(cur, v2Cfg, { sessionId: 'r4-wall-pacing', settledDay: day, nextDay: day + 1 });
        assert.equal(dayRes.ok, true);
        cur = dayRes.state;
        if (!wallCompletedDay && cur.camp.lots['lot-1b']?.building?.buildingId === 'wall') {
            wallCompletedDay = day + 1;
            break;
        }
    }
    assert.ok(wallStartedDay !== null && wallStartedDay <= 8, `expected wall to start by D8, started on D${wallStartedDay}`);
    assert.ok(wallCompletedDay !== null && wallCompletedDay <= 10, `expected wall to complete by D10, completed on D${wallCompletedDay}`);
});

test('R4-ENG-4: deep freeze heating fuel deficit (>= 8) caps emergency wood burn at 6 per day', () => {
    const cfg = getConfig();
    // Day 43 为 deep_freeze 极寒季 (freezeRisk = true)
    const deepFreezeDay = 43;
    const weather = getWeatherForDay(deepFreezeDay);
    assert.equal(weather.id, 'deep_freeze');
    assert.equal(weather.freezeRisk, true);

    const st = makeBaseState(cfg);
    st.clock.day = deepFreezeDay;
    st.camp.resources = {
        ...st.camp.resources,
        food: 40,
        water: 40,
        wood: 20,
        scrap: 20,
        fuel: 0,
        medicine: 4,
    };
    // 放置 3 座 100% 耐久全区蒸汽管网中枢（fuelUpkeep=2，极寒系数 ×1.5 -> 每座需求 3 燃料 -> 总缺口 9 >= 8）
    const lotIds = Object.keys(st.camp.lots);
    const hubLots = lotIds.filter((id) => !st.camp.lots[id].building).slice(0, 3);
    assert.equal(hubLots.length, 3, 'camp should have at least 3 open lots');
    for (const lid of hubLots) {
        st.camp.lots[lid].building = { buildingId: 'thermal_hub', level: 3, branch: 'B' };
        st.camp.lots[lid].durability = 100;
        st.camp.lots[lid].powerEnabled = true;
    }
    // 将所有已有设施耐久置满且禁用可能产生额外木材产出的岗位，确保木材净变化仅来自寒潮应急烧木
    for (const lot of Object.values(st.camp.lots)) {
        lot.durability = 100;
    }
    st.camp.assignments = {};
    // 关闭事件/随机事件对木材的干扰，专注验证热网应急烧木上限
    const woodBefore = st.camp.resources.wood;
    const res = settleDay(st, cfg, {
        sessionId: 'r4-cold-wood-cap',
        settledDay: deepFreezeDay,
        nextDay: deepFreezeDay + 1,
        callbacks: {
            randomEvents: () => ({ triggered: null }),
            timeline: () => ({ dueNodes: [] }),
        },
    });
    assert.equal(res.ok, true);
    assert.ok(
        res.state.camp.thermal.heatingFuelNeeded >= 8,
        `expected heatingFuelNeeded >= 8 in deep freeze, got ${res.state.camp.thermal.heatingFuelNeeded}`,
    );
    const woodBurned = woodBefore - res.state.camp.resources.wood;
    assert.equal(woodBurned, 6, `emergency wood burn must be capped at 6 even with fuel deficit ${res.state.camp.thermal.heatingFuelNeeded}, got ${woodBurned}`);
    assert.equal(res.state.camp.resources.wood, 14, 'remaining wood should be preserved (20 - 6 = 14) instead of drained dry');
});
