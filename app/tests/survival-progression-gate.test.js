import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CONFIG_PATH } from '../scripts/simulate-balance-30d.mjs';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { settleDay } from '../src/survival/day-settle.js';
import { loadSurvivalConfig } from '../src/survival/config/load.js';
import {
    applyBuildCancel, applyBuildStart, applyBuildUpgrade, applyBuildUpgradeBranch, applyCampEstablish,
    applyProductionBillSet, createInitialCampState, getBuildingDefsMap, getBuildStartCost, recomputeCampDerived,
} from '../src/survival/camp-engine.js';
import { ensureV2ResourcesOnCamp, getBuildingDefV2, processProductionBills, V2_BUILDING_CATALOG } from '../src/survival/industry-engine.js';
import { BACKBONE_TECH_MAP, BACKBONE_TECH_TREE, settleTechDailyProgress } from '../src/survival/tech-zeitgeist-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';

function fixture() {
    const config = buildSampleSurvivalConfig();
    const camp = createInitialCampState(config);
    const state = { camp, clock: { day: 1 }, tech: { unlockedIds: [] } };
    return { config, camp, state };
}

test('无状态不能开工、升级、挂单或执行；建筑科技与每级科技均须满足', () => {
    const { config, camp, state } = fixture();
    const lotId = 'lot-1a';
    const build = { lotId, buildingId: 'smelter' };
    const bill = { recipeId: 'smelt_alloy' };
    ensureV2ResourcesOnCamp(camp);
    const before = { ...camp.resources };
    assert.equal(applyBuildStart(camp, config, { lotId, buildingId: 'well' }).reason, 'building-locked');
    assert.equal(applyBuildStart(camp, config, build).reason, 'building-locked');
    assert.equal(applyProductionBillSet(camp, config, bill).reason, 'recipe-locked');
    assert.equal(processProductionBills(camp, [bill]).skipped[0].reason, 'recipe-locked');
    assert.deepEqual(camp.productionBills, []);
    camp.lots[lotId].building = { buildingId: 'smelter', level: 1 };
    const upgrade = { ...build, level: 2 };
    assert.equal(applyBuildUpgrade(camp, config, upgrade).reason, 'building-locked');
    assert.equal(applyBuildUpgrade(camp, config, upgrade, { state }).reason, 'building-locked');
    assert.deepEqual(camp.resources, before);
    assert.equal(camp.lots[lotId].project, null);
    state.tech.unlockedIds.push('eng_dc_microgrid');
    assert.equal(applyProductionBillSet(camp, config, bill, { state }).ok, true);
});

test('自定义建筑从同一注册表开工、升级和专精，逐级检查科技、围墙、天数、前置建筑', () => {
    const { config, camp, state } = fixture();
    const op = { lotId: 'lot-1a', buildingId: 'forge' };
    const level = { cost: { wood: 1 }, buildDays: 0, workerSlots: 1, effects: {} };
    const forge = {
        id: 'forge', name: '锻台', requiredTechId: 'eng_manual_salvage',
        levels: [
            { ...level, level: 1, requires: { techId: 'mil_melee_forging' } },
            { ...level, level: 2, requires: { techId: 'eng_dc_microgrid', wallLevel: 1, day: 4, buildings: { well: 2 } } },
            { ...level, level: 3, requires: { techId: 'eng_precision_machining' } },
        ],
        branches: { A: { ...level, name: '精制锻台', requires: { day: 5 } } },
    };
    const customRegistry = { buildings: { forge }, byId: { forge: { lockedByResearch: true } } };
    const ctx = { state, customRegistry };
    const start = () => applyBuildStart(camp, config, op, ctx);
    const upgrade = () => applyBuildUpgrade(camp, config, { ...op, level: 2 }, ctx);
    const branch = () => applyBuildUpgradeBranch(camp, config, { ...op, branch: 'A' }, ctx);
    const wood = camp.resources.wood;
    state.tech.unlockedIds.push('eng_manual_salvage');
    assert.equal(start().reason, 'building-locked');
    customRegistry.byId.forge.lockedByResearch = false;
    assert.equal(start().reason, 'building-locked');
    state.tech.unlockedIds.push('mil_melee_forging');
    assert.equal(start().ok, true);
    assert.equal(upgrade().reason, 'building-locked');
    state.tech.unlockedIds.push('eng_dc_microgrid');
    customRegistry.byId.forge.lockedByResearch = true;
    assert.equal(upgrade().reason, 'building-locked');
    customRegistry.byId.forge.lockedByResearch = false;
    assert.equal(upgrade().reason, 'requires-wall-level');
    camp.lots['lot-1b'].building = { buildingId: 'wall', level: 1 };
    assert.equal(upgrade().reason, 'requires-day');
    state.clock.day = 4;
    assert.equal(upgrade().reason, 'requires-building');
    camp.lots['lot-1c'].building = { buildingId: 'well', level: 2 };
    assert.equal(upgrade().ok, true);
    assert.equal(branch().reason, 'building-locked');
    state.tech.unlockedIds.push('eng_precision_machining');
    assert.equal(branch().reason, 'requires-day');
    state.clock.day = 5;
    assert.equal(branch().ok, true);
    assert.deepEqual(camp.lots[op.lotId].building, { buildingId: 'forge', level: 3, branch: 'A' });
    assert.equal(camp.resources.wood, wood - 3);
});

test('卡内按等级下标覆盖数值和文案，保留目录门槛、分支及两侧多出的等级', () => {
    const extra = { level: 4, cost: { wood: 40 }, buildDays: 5, effects: { defense: 90 } };
    const config = { buildings: [
        { id: 'watchtower', name: '瞭望塔', ring: null, branches: {}, levels: [
            { cost: { wood: 5 }, buildDays: 0, effects: { defense: 7 }, requires: {} },
        ] },
        { id: 'smelter', requiredTechId: null, levels: [{ effects: { produce: { alloy: 5 } } }] },
        { id: 'wall', levels: [{ effects: { unlock: { ring: 3 } } }, {}, {}, extra] },
    ] };
    const defs = getBuildingDefsMap(config);
    const tower = getBuildingDefV2('watchtower', config);
    assert.equal(tower, defs.get('watchtower'));
    assert.equal(tower.name, '瞭望塔');
    assert.equal(tower.ring, 2);
    assert.ok(tower.branches.A);
    assert.equal(tower.levels.length, 2);
    assert.deepEqual(tower.levels[0].cost, { wood: 5 });
    assert.equal(tower.levels[0].buildDays, 0);
    assert.deepEqual(tower.levels[0].effects, { defense: 7, morale: 3 });
    assert.equal(tower.levels[0].requires.wallLevel, 1);
    assert.equal(defs.get('smelter').requiredTechId, 'eng_dc_microgrid');
    assert.equal(defs.get('smelter').levels[0].effects.produce.alloy, 5);
    assert.deepEqual(defs.get('wall').levels[3], extra);
    assert.equal(defs.get('wall').levels[0].effects.unlock, undefined);
    assert.equal(getBuildingDefV2('watchtower').levels[0].effects.defense, 22);
});

test('营地第三环不能由开局、建营或非围墙效果解锁；围墙三级及两专精均可', () => {
    const config = buildSampleSurvivalConfig();
    config.scenarios.shelter.unlockedRing = 3;
    config.buildings.find(b => b.id === 'core-fire').levels[0].effects.unlock = { ring: 3 };
    config.lots.push({ id: 'lot-3a', ring: 3 });
    const camp = createInitialCampState(config, { scenarioId: 'shelter' });
    const outer = camp.lots['lot-3a'];
    assert.equal(outer.unlocked, false);
    applyCampEstablish({ camp }, config, { unlockedRing: 3 });
    recomputeCampDerived(camp, config);
    assert.equal(outer.unlocked, false);
    for (const branch of [null, 'A', 'B']) {
        camp.lots['lot-1a'].building = { buildingId: 'wall', level: 3, branch };
        recomputeCampDerived(camp, config);
        assert.equal(camp.unlockedRing, 3);
        assert.equal(outer.unlocked, true);
    }
});

function journal(config) {
    const turns = [];
    return (ops, body = '') => {
        const ordinal = turns.length + 1;
        const block = formatTurnBlock({ batchId: `gate-${ordinal}`, ops: ops.map(op => ({ v: 1, ...op })) });
        assert.equal(block.ok, true, JSON.stringify(block.errors));
        turns.push({ turnId: `t${ordinal}`, parentTurnId: turns.at(-1)?.turnId ?? null, ordinal, input: block.block, body });
        return replayJournal(turns, config, { sessionId: 'progression-gate' });
    };
}

const start = { op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p1' };
const days = n => Array.from({ length: n }, () => ({ op: 'clock', advance: 4 }));

test('非法自创科技在编译时拒收，不落桶、不跨日挂载；剧情奖励注入已有科技', () => {
    const replay = journal(buildSampleSurvivalConfig());
    const draft = { kind: 'custom_tech', name: '余热回收', atoms: [{ id: 'research_speed_pct', amount: 15 }, { id: 'power_draw', amount: 2 }] };
    const state = replay([start, { op: 'custom-blueprint-register', draft }, ...days(1)]);
    assert.equal(state.customRegistry.order.length, 0);
    assert.deepEqual(state.rejectedOps.map(r => r.reason), ['compile_failed']);
    assert.equal(state.diagnostics.filter(d => d.code === 'parent_not_unlocked').length, 0);
    const next = replay([
        { op: 'event-spawn', eventId: 'old-plant', kind: 'anomaly', day: 2, title: '旧厂', badgeLabel: '旧厂',
            summary: '拆解机械', choices: [{ id: 'take', label: '回收' }] },
        { op: 'event-resolve', eventId: 'old-plant', choiceId: 'take', remember: true, presetEffectsSpec: '蓝图:科技' },
        { op: 'event-blueprint-pick', eventId: 'old-plant', candidateId: 'tech:eng_manual_salvage' },
    ]);
    assert.deepEqual(next.rejectedOps.map(r => r.reason), ['compile_failed']);
    assert.equal(next.tech.progressById.eng_manual_salvage, 12);
    const completed = replay([{ op: 'tech-start', techId: 'eng_manual_salvage' }, ...days(2)]);
    assert.deepEqual(completed.tech.unlockedIds, ['eng_manual_salvage']);
    assert.equal(Object.hasOwn(completed.tech, 'derivedNodes'), false);
    assert.equal(Object.hasOwn(completed.customRegistry, 'techs'), false);
});

test('真实卡新档冷回放：科研放行、围墙逐环、探照哨塔和工坊升级', () => {
    const raw = JSON.parse(readFileSync(DEFAULT_CONFIG_PATH, 'utf8'));
    const loaded = loadSurvivalConfig({ data: { extensions: { survival_config: raw } } });
    assert.equal(loaded.ok, true, JSON.stringify(loaded.errors));
    const replay = journal(loaded.config);
    const supply = ['wood', 'scrap', 'food', 'water', 'alloy', 'component'].map(id => `[surv:res|${id}|+15|补给]`).join('');
    const storage = { op: 'build-start', lotId: 'lot-1b', buildingId: 'storage_hub' };
    const before = replay([start, storage, { op: 'tech-start', techId: 'eng_manual_salvage' }, ...days(3)], supply);
    assert.equal(before.rejectedOps[0]?.reason, 'building-locked');
    assert.ok(before.tech.unlockedIds.includes('eng_manual_salvage'));
    const unlocked = replay([storage], supply);
    assert.equal(unlocked.camp.lots['lot-1b'].project?.buildingId, 'storage_hub');
    const complete = (lotId, buildingId, level, branch) => {
        const state = replay([
            branch
                ? { op: 'upgrade-branch', lotId, buildingId, branch }
                : { op: level === 1 ? 'build-start' : 'build-upgrade', lotId, buildingId, level },
            { op: 'assign', survivorId: 'lead', post: `build:${lotId}` },
            ...days(level === 3 ? 6 : 4),
        ], supply);
        assert.equal(state.rejectedOps.length, 1, JSON.stringify(state.rejectedOps));
        assert.equal(state.camp.lots[lotId].building?.level, level, `${buildingId} Lv.${level}`);
        return state.camp;
    };
    const first = complete('lot-1a', 'wall', 1);
    assert.equal(first.unlockedRing, 1);
    assert.equal(first.lots['lot-2a'].unlocked, false);
    const second = complete('lot-1a', 'wall', 2);
    assert.equal(second.unlockedRing, 2);
    assert.equal(second.lots['lot-2a'].unlocked, true);
    assert.equal(complete('lot-1a', 'wall', 3).unlockedRing, 3);
    for (const [lot, id] of [['lot-2a', 'watchtower'], ['lot-2b', 'workshop']]) {
        complete(lot, id, 1);
        complete(lot, id, 2);
        assert.equal(complete(lot, id, 3, 'B').lots[lot].building.branch, 'B');
    }
});

test('真实卡新档冷回放：仅凭程序目录与科研解锁 13 栋建筑，逐栋开工', () => {
    const raw = JSON.parse(readFileSync(DEFAULT_CONFIG_PATH, 'utf8'));
    const { config } = loadSurvivalConfig({ data: { extensions: { survival_config: raw } } });
    const replay = journal(config);
    const supply = ['wood', 'scrap', 'food', 'water', 'alloy', 'component'].map(id => `[surv:res|${id}|+15|补给]`).join('');
    const defs = V2_BUILDING_CATALOG.filter(b => b.requiredTechId);
    assert.equal(defs.length, 13);
    assert.deepEqual([1, 2, 3, 4].map(era => defs.filter(b => BACKBONE_TECH_MAP[b.requiredTechId].era === era).length), [6, 4, 2, 1]);
    const lotId = 'lot-1b';
    let state = replay([start], supply);
    const unlocked = new Set();
    for (const techId of [
        'eng_manual_salvage', 'eco_rain_filter', 'soc_emergency_radio', 'soc_trade_cipher', 'eng_dc_microgrid',
        'eng_biogas_wind', 'eng_precision_machining', 'eco_acid_greenhouse', 'eco_livestock_biogas',
        'eco_hydroponic_tower', 'eco_bio_fermentation', 'mil_melee_forging', 'mil_blackpowder_incendiary',
        'mil_sentry_turret', 'mil_armor_welding', 'mil_radar_warning', 'eng_geothermal_drilling',
    ]) {
        const turns = Math.ceil(BACKBONE_TECH_MAP[techId].cost / 10);
        state = replay([{ op: 'tech-start', techId }, ...days(turns)], supply);
        assert.ok(state.tech.unlockedIds.includes(techId), `${techId}: ${JSON.stringify(state.rejectedOps)}`);
        for (const def of defs.filter(b => b.requiredTechId === techId)) {
            assert.ok(!raw.buildings.some(b => b.id === def.id));
            const project = { lotId, buildingId: def.id };
            state = replay([{ op: 'build-start', ...project }], supply);
            assert.equal(state.camp.lots[lotId].project?.buildingId, def.id, JSON.stringify(state.rejectedOps));
            unlocked.add(def.id);
            state = replay([{ op: 'build-cancel', ...project }], supply);
            assert.deepEqual(state.rejectedOps, []);
        }
    }
    assert.equal(unlocked.size, 13);
});

test('真实卡 30 天科研对照：同一开局、派工和补给，仅改变科技研究', t => {
    const raw = JSON.parse(readFileSync(DEFAULT_CONFIG_PATH, 'utf8'));
    const { config } = loadSurvivalConfig({ data: { extensions: { survival_config: raw } } });
    const resources = ['food', 'water', 'scrap'];
    const run = research => {
        const replay = journal(config);
        const schedule = new Map([[1, 'eng_manual_salvage'], [4, 'eco_rain_filter'], [7, 'eco_acid_greenhouse']]);
        const buildings = ['salvage_shed', 'well', 'garden'];
        const series = [];
        for (let day = 1; day <= 30; day++) {
            const ops = day === 1 ? [start] : [];
            if (research && schedule.has(day)) ops.push({ op: 'tech-start', techId: schedule.get(day) });
            if ([2, 6, 10].includes(day)) {
                const i = (day - 2) / 4;
                const lotId = ['lot-1a', 'lot-1b', 'lot-1c'][i];
                ops.push({ op: 'build-start', lotId, buildingId: buildings[i] }, { op: 'assign', survivorId: 'lead', post: `build:${lotId}` });
            }
            const state = replay([...ops, ...days(1)], day <= 4 ? '[surv:res|wood|+10|补给][surv:res|water|+10|补给][surv:res|food|+10|补给][surv:res|scrap|+10|补给]' : '');
            assert.deepEqual(state.rejectedOps, []);
            if (day === 30 && research) assert.deepEqual(state.tech.unlockedIds, [...schedule.values()]);
            series.push(resources.map(id => state.camp.resources[id]));
        }
        return series;
    };
    const base = run(false);
    const tech = run(true);
    for (const day of [10, 20, 30]) t.diagnostic(`D${day} 口粮、净水、废铁：${base[day - 1]} → ${tech[day - 1]}`);
    for (const [i, resource] of resources.entries()) {
        const peak = Math.max(...tech.map((row, d) => row[i] / base[d][i]));
        t.diagnostic(`${resource} 最大增幅 ${((peak - 1) * 100).toFixed(2)}%`);
        assert.ok(peak < 1.4 && tech[29][i] > base[29][i], resource);
    }
});

test('四阶纪元保留 24 个节点，门槛仅由目录声明，研究加成相加', () => {
    assert.deepEqual([1, 2, 3, 4].map(era => BACKBONE_TECH_TREE.filter(n => n.era === era).length), [8, 5, 6, 5]);
    for (const { effects } of BACKBONE_TECH_TREE) {
        assert.ok(Object.keys(effects).every(key => ['researchSpeedBonus', 'buildCostDiscount', 'yieldBonus'].includes(key)));
    }
    const progress = (...unlockedIds) => settleTechDailyProgress({ activeTechId: 'eco_rain_filter', unlockedIds }, { researchPower: 10 }).gained;
    assert.equal(progress(), 10);
    assert.equal(progress('soc_emergency_radio'), 10.5);
    assert.equal(progress('soc_emergency_radio', 'soc_apprenticeship', 'soc_regional_revival'), 14.5);
});

test('卡内等级 techId 校验引用；开工仍由同一门槛判断', () => {
    const raw = buildSampleSurvivalConfig();
    const level = raw.buildings.find(b => b.id === 'clinic').levels[0];
    level.requires = { techId: 'not_a_tech' };
    assert.ok(validateSurvivalConfig(raw).errors.some(e => e.code === 'unknown-tech'));
    level.requires.techId = 'eco_rain_filter';
    const { value: config } = validateSurvivalConfig(raw);
    const camp = createInitialCampState(config);
    const state = { camp, tech: { unlockedIds: [] } };
    const build = () => applyBuildStart(camp, config, { lotId: 'lot-1a', buildingId: 'clinic' }, { state });
    assert.equal(build().reason, 'building-locked');
    state.tech.unlockedIds.push('eco_rain_filter');
    assert.equal(build().ok, true);
});

test('四栋建筑 Lv.2 在对应科技完成前拒绝升级，完成后按原价开工', () => {
    for (const [buildingId, techId] of [
        ['diesel_gen', 'eng_biogas_wind'], ['battery_bank', 'eng_biogas_wind'],
        ['radar_station', 'soc_relay_network'], ['auto_turret', 'mil_integrated_firenet'],
    ]) {
        const { config, camp, state } = fixture();
        const def = getBuildingDefV2(buildingId);
        const lotId = 'lot-1a';
        camp.lots[lotId].building = { buildingId, level: 1 };
        Object.assign(camp.resources, def.levels[1].cost);
        state.tech.unlockedIds.push(def.requiredTechId, 'soc_camp_charter');
        const upgrade = () => applyBuildUpgrade(camp, config, { lotId, buildingId, level: 2 }, { state });
        assert.equal(upgrade().reason, 'building-locked');
        state.tech.unlockedIds.push(techId);
        assert.equal(upgrade().ok, true);
        assert.deepEqual(camp.lots[lotId].project.paidCost, def.levels[1].cost);
    }
});

test('新建折扣：材料检查、实扣、项目记录和取消退款同价，不污染目录', () => {
    const { config, camp, state } = fixture();
    const op = { lotId: 'lot-1a', buildingId: 'storage_hub' };
    state.tech.unlockedIds.push('eng_manual_salvage');
    const cost = getBuildingDefV2(op.buildingId).levels[0].cost;
    Object.assign(camp.resources, { wood: 13, scrap: 9 });
    const build = () => applyBuildStart(camp, config, op, { state });
    assert.equal(build().reason, 'insufficient-resources');
    state.tech.unlockedIds.push('soc_camp_charter');
    assert.deepEqual(getBuildStartCost(cost, state), { wood: 13, scrap: 9 });
    assert.deepEqual(getBuildStartCost({ wood: 0.5, scrap: 0 }, state), { wood: 0.5, scrap: 0 });
    assert.equal(build().ok, true);
    assert.deepEqual(camp.lots[op.lotId].project.paidCost, { wood: 13, scrap: 9 });
    assert.deepEqual([camp.resources.wood, camp.resources.scrap], [0, 0]);
    assert.deepEqual(applyBuildCancel(camp, config, op, { state }).refunded, { wood: 13, scrap: 9 });
    assert.deepEqual([camp.resources.wood, camp.resources.scrap], [13, 9]);
    assert.deepEqual(cost, { wood: 14, scrap: 10 });
});

test('科技解锁真实生产配方：未研究不能挂单，研究后可加工入库', () => {
    const { config, camp, state } = fixture();
    ensureV2ResourcesOnCamp(camp);
    const lot = camp.lots['lot-1a'];
    lot.building = { buildingId: 'salvage_shed', level: 1 };
    lot.workers = ['lead'];
    lot.efficiencyMult = 1;
    const bill = { recipeId: 'salvage_to_parts', mode: 'make_count', remainingCount: 1 };
    assert.equal(applyProductionBillSet(camp, config, bill, { state }).reason, 'recipe-locked');
    state.tech.unlockedIds.push('eng_manual_salvage');
    assert.equal(applyProductionBillSet(camp, config, bill, { state }).ok, true);
    assert.deepEqual(processProductionBills(camp, camp.productionBills, { state, config }).skipped, []);
    assert.deepEqual([camp.resources.alloy, camp.resources.component], [1, 1]);
});

test('地块产量按资源只乘一次，废铁与零件真实入库，不放大同地块木材', () => {
    const { config, camp, state } = fixture();
    Object.assign(camp.resources, { fuel: 20, component: 0 });
    for (const [lotId, buildingId] of [['lot-1a', 'machine_shop'], ['lot-1b', 'salvage_shed'], ['lot-1c', 'garden'], ['lot-1d', 'diesel_gen']]) {
        Object.assign(camp.lots[lotId], { building: { buildingId, level: 1 }, workers: [lotId], efficiencyMult: 1 });
    }
    const produce = () => settleDay(state, config, { difficultyId: 'standard' });
    const base = produce().report.produce.produced;
    state.tech.unlockedIds.push('eng_manual_salvage', 'eng_automated_lines', 'eco_acid_greenhouse', 'eco_livestock_biogas');
    const day = produce();
    const boosted = day.report.produce.produced;
    assert.deepEqual([base.component, base.scrap, base.food], [3, 2, 6]);
    assert.deepEqual([boosted.component, boosted.scrap, boosted.food], [3.75, 2.3, 7.62]);
    assert.equal(boosted.wood, base.wood);
    assert.equal(day.state.camp.resources.component, 3.75);
});
