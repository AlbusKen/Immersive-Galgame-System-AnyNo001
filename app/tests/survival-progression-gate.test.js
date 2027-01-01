import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CONFIG_PATH } from '../scripts/simulate-balance-30d.mjs';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { loadSurvivalConfig } from '../src/survival/config/load.js';
import {
    applyBuildStart, applyBuildUpgrade, applyBuildUpgradeBranch, applyCampEstablish,
    applyProductionBillSet, createInitialCampState, getBuildingDefsMap, recomputeCampDerived,
} from '../src/survival/camp-engine.js';
import { ensureV2ResourcesOnCamp, getBuildingDefV2, processProductionBills } from '../src/survival/industry-engine.js';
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

test('衍生科技挂载拒收有诊断，跨日重试不刷屏，研究后挂载成功', () => {
    const replay = journal(buildSampleSurvivalConfig());
    const draft = { kind: 'custom_tech', name: '余热回收', atoms: [{ id: 'research_speed_pct', amount: 15 }, { id: 'power_draw', amount: 2 }] };
    const state = replay([start, { op: 'custom-blueprint-register', draft }, ...days(1)]);
    const [id] = state.customRegistry.order;
    assert.ok(id, JSON.stringify(state.rejectedOps));
    assert.equal(state.customRegistry.techs[id].registrationError, 'parent_not_unlocked');
    assert.equal(state.diagnostics.filter(d => d.blueprintId === id && d.code === 'parent_not_unlocked').length, 1);
    const next = replay([{ op: 'tech-start', techId: 'eng_manual_salvage' }, ...days(3)]);
    assert.equal(next.tech.derivedNodes[id].parentId, 'eng_manual_salvage');
    assert.equal(next.customRegistry.techs[id].registrationError, undefined);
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
