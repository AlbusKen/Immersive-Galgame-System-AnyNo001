import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    CRAFT_DOMAINS,
    NEEDS_DIMENSIONS,
    SURVIVOR_TRAITS,
    CAMP_COUNCIL_ISSUES,
    ensureSurvivorMastery,
    awardCraftXp,
    getCraftEfficiencyBonus,
    evaluateCampNeedsLadder,
    setSurvivorRelationship,
    addSurvivorTrauma,
    tryHealSurvivorTrauma,
    evaluatePairSynergy,
    classifyCouncilFactions,
    createInitialCouncilState,
    rollCouncilIssue,
    applyCouncilVoteOp,
} from '../src/survival/social-mastery-engine.js';

import {
    ERA_DEFINITIONS,
    MEGAPROJECT_CATALOG,
    MEGAPROJECT_IDS,
    evaluateEraProgression,
    createInitialMegaprojectState,
    applyMegaprojectSelectOp,
    applyMegaprojectContributeOp,
    resolveMegaprojectCrisisOp,
    settleMegaprojectDaily,
    applyEndlessModeToggleOp,
} from '../src/survival/megaproject-engine.js';

import {
    SUPPORTED_CRAFT_IDS,
    ARMORY_FORGE_RECIPES,
    SUPPORTED_FORGE_IDS,
    applyCampCraft,
    applyArmoryForgeOp,
    buildCombatBridgePayload,
} from '../src/survival/camp-arsenal.js';

import { RECIPES, ensureV2ResourcesOnCamp, isRecipeUnlocked } from '../src/survival/industry-engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SURVIVAL_DIR = path.resolve(__dirname, '../src/survival');

// ---------------------------------------------------------------------------
// 1. 纯函数隔离守卫：严禁导入 visual / host / core
// ---------------------------------------------------------------------------
test('Phase 4 引擎模块严格保持纯函数隔离（无 visual/host/core 导入）', () => {
    for (const file of ['social-mastery-engine.js', 'megaproject-engine.js', 'camp-arsenal.js']) {
        const src = fs.readFileSync(path.join(SURVIVAL_DIR, file), 'utf8');
        assert.doesNotMatch(src, /from\s+['"][^'"]*(\/visual\/|\/host\/|\/core\/)/, `${file} 不得导入 visual/host/core`);
    }
});

// ---------------------------------------------------------------------------
// 2. 六大工种熟练度（Lv.0–5）、Lv.4 专家与 Lv.5 大师隐藏配方
// ---------------------------------------------------------------------------
test('六大工种熟练度升级、Lv.4 专家效率 +25%/无损拆解与 Lv.5 大师称号不再解锁工坊配方', () => {
    assert.equal(CRAFT_DOMAINS.length, 6);
    const advanced = RECIPES.filter(r => r.id.startsWith('master_'));
    assert.equal(advanced.length, 6);

    const mechanic = { id: 'surv_mech', name: '陈工', status: 'active' };
    const doctor = { id: 'surv_doc', name: '苏医', status: 'active' };
    const fallen = { id: 'surv_dead', name: '阵亡者', status: 'dead' };

    ensureSurvivorMastery(mechanic);
    assert.equal(mechanic.mastery.mechanics.level, 0);

    // 升到 Lv.4 专家（阈值 280）
    const resExpert = awardCraftXp(mechanic, 'mechanical', 280);
    assert.equal(resExpert.ok, true);
    assert.equal(resExpert.domain, 'mechanics');
    assert.equal(resExpert.levelAfter, 4);
    assert.equal(resExpert.isExpert, true);
    assert.equal(resExpert.isMaster, false);
    assert.equal(Object.hasOwn(resExpert, 'unlockedMasterRecipes'), false);

    const expertBonus = getCraftEfficiencyBonus(mechanic, 'mechanics');
    assert.equal(expertBonus.efficiencyBonus, 0.25);
    assert.equal(expertBonus.efficiencyMult, 1.25);
    assert.equal(expertBonus.losslessDismantle, true);
    assert.equal(expertBonus.masterUnlocked, false);

    // 升到 Lv.5 大师（阈值 450，带 20% 经验加成）
    const resMaster = awardCraftXp(mechanic, 'mechanics', 150, { xpRateBonusPct: 20 });
    assert.equal(resMaster.ok, true);
    assert.equal(resMaster.levelAfter, 5);
    assert.equal(resMaster.isMaster, true);
    assert.equal(Object.hasOwn(resMaster, 'unlockedMasterRecipes'), false);
    assert.equal(resMaster.title, '大师');

    // 医疗大师与阵亡成员测试
    awardCraftXp(doctor, 'medicine', 460);
    awardCraftXp(fallen, 'construction', 500);

    const state = { survivors: [mechanic, doctor, fallen], tech: { unlockedIds: [] } };
    assert.deepEqual(advanced.filter(r => isRecipeUnlocked(r, state)), []);
    state.tech.unlockedIds.push('mil_armor_welding', 'eco_bio_fermentation');
    assert.deepEqual(advanced.filter(r => isRecipeUnlocked(r, state)).map(r => r.id),
        ['master_handcrafted_component', 'master_zero_chem_medkit', 'master_precision_munitions']);
});

// ---------------------------------------------------------------------------
// 3. 五维心智需求阶梯 + AI 自创 KTV（need_satisfy 原子）直连
// ---------------------------------------------------------------------------
test('五维心智需求阶梯准确评估，并直接消费自创 KTV 的 need_satisfy 与 trauma_heal 原子', () => {
    assert.equal(NEEDS_DIMENSIONS.length, 5);

    const survivors = [
        { id: 'p1', name: '林野', status: 'active', stamina: 76, energy: 72, wounds: 0, traits: ['optimist'] },
        { id: 'p2', name: '沈青', status: 'active', stamina: 70, energy: 68, wounds: 0, traits: ['engineer_soul'] },
    ];

    const baseCamp = {
        resources: { food: 18, ration: 4, water: 16, medicine: 4 },
        edict: 'none',
        lots: {
            lot_hearth: { id: 'lot_hearth', building: { buildingId: 'hearth', level: 1 }, durability: 100, powerEnabled: true },
            lot_tent: { id: 'lot_tent', building: { buildingId: 'tent', level: 1 }, durability: 100, powerEnabled: true },
        },
    };

    const baseline = evaluateCampNeedsLadder(baseCamp, survivors, null);
    assert.ok(baseline.dimensions.entertainment < 45, `无娱乐设施时精神娱乐应偏低，当前 ${baseline.dimensions.entertainment}`);

    // 注册 AI 自创「霓虹铁皮 KTV」蓝图（blueprint-compiler.js 格式 customRegistry.byId）
    const customRegistry = {
        schemaVersion: 1,
        byId: {
            cb_neon_ktv: {
                id: 'cb_neon_ktv',
                kind: 'custom_building',
                name: '霓虹铁皮 KTV',
                atoms: [
                    { id: 'need_satisfy', need: 'recreation', amount: 7 },
                    { id: 'morale_daily', amount: 4 },
                    { id: 'trauma_heal', amount: 5 },
                    { id: 'power_draw', amount: 3 },
                    { id: 'unpowered_penalty', amount: 100 },
                ],
            },
        },
        order: ['cb_neon_ktv'],
        removedIds: [],
    };

    const campWithKtv = {
        ...baseCamp,
        lots: {
            ...baseCamp.lots,
            lot_ktv: { id: 'lot_ktv', building: { buildingId: 'cb_neon_ktv', level: 1 }, durability: 100, powerEnabled: true },
        },
    };

    const withKtv = evaluateCampNeedsLadder(campWithKtv, survivors, customRegistry);
    assert.ok(
        withKtv.dimensions.entertainment >= baseline.dimensions.entertainment + 35,
        `通电 KTV 应大幅抬升精神娱乐：${baseline.dimensions.entertainment} -> ${withKtv.dimensions.entertainment}`,
    );
    assert.ok(withKtv.customEntertainmentBonus >= 40);
    assert.equal(withKtv.customTraumaHeal, 5);
    assert.ok(withKtv.dailyMoraleDelta > baseline.dailyMoraleDelta);
    assert.equal(withKtv.customSources.length, 1);
    assert.equal(withKtv.customSources[0].name, '霓虹铁皮 KTV');

    // 拉闸断电时（unpowered_penalty: 100）KTV 娱乐加成归零
    campWithKtv.lots.lot_ktv.powerEnabled = false;
    const unpoweredKtv = evaluateCampNeedsLadder(campWithKtv, survivors, customRegistry);
    assert.equal(unpoweredKtv.customEntertainmentBonus, 0);
    assert.equal(unpoweredKtv.dimensions.entertainment, baseline.dimensions.entertainment);
});

// ---------------------------------------------------------------------------
// 4. 性格特质、心理创伤治愈与同岗人际关系网协同
// ---------------------------------------------------------------------------
test('人际关系协同（挚友/恋人 +15% 回精、宿敌 -15% 与摩擦风险）及心理创伤治愈', () => {
    assert.ok(SURVIVOR_TRAITS.length >= 8);

    const a = { id: 's1', name: '林野', status: 'active', traits: ['optimist'] };
    const b = { id: 's2', name: '苏晚', status: 'active', traits: ['healer_heart'] };
    const c = { id: 's3', name: '雷克', status: 'active', traits: ['paranoid'] };

    setSurvivorRelationship(a, b, 'lover');
    setSurvivorRelationship(a, c, 'rival');

    const loverSyn = evaluatePairSynergy([a, b, c], ['s1', 's2']);
    assert.equal(loverSyn.efficiencyDelta, 0.15);
    assert.equal(loverSyn.efficiencyMult, 1.15);
    assert.equal(loverSyn.extraEnergyRecovery, 6);
    assert.equal(loverSyn.hasFrictionRisk, false);

    const rivalSyn = evaluatePairSynergy([a, b, c], ['s1', 's3']);
    assert.equal(rivalSyn.efficiencyDelta, -0.15);
    assert.equal(rivalSyn.efficiencyMult, 0.85);
    assert.equal(rivalSyn.hasFrictionRisk, true);
    assert.ok(rivalSyn.frictionRisk > 0);
    assert.equal(rivalSyn.frictionPairs.length, 1);

    // 心理创伤添加与多日治愈
    addSurvivorTrauma(b, { id: 'siege_ptsd', name: '围城恐慌', severity: 36, day: 18 });
    assert.equal(b.traumas.length, 1);
    const heal1 = tryHealSurvivorTrauma(b, { medicalScore: 80, entertainmentScore: 85, customTraumaHeal: 4 });
    assert.ok(heal1.healPower > 20);
    const heal2 = tryHealSurvivorTrauma(b, { medicalScore: 80, entertainmentScore: 85, customTraumaHeal: 4 });
    assert.ok(heal2.healedIds.includes('siege_ptsd'));
    assert.equal(b.traumas.length, 0);
});

// ---------------------------------------------------------------------------
// 5. 营地内部思潮（≥4 人激活 3 派系）与营火议事表决
// ---------------------------------------------------------------------------
test('营火议会：成员 ≥4 激活 3 派系、10+ 高张力议题确定性抽签与三类选项表决', () => {
    assert.ok(CAMP_COUNCIL_ISSUES.length >= 10);

    const smallState = {
        seed: 'council-seed',
        clock: { day: 5, slotName: '黄昏' },
        camp: { name: '砖窑', morale: 60, resources: { food: 20, water: 20, wood: 20, scrap: 20, medicine: 5, fuel: 10 } },
        survivors: [
            { id: 's1', name: '甲', status: 'active', traits: ['engineer_soul'] },
            { id: 's2', name: '乙', status: 'active', traits: ['healer_heart'] },
            { id: 's3', name: '丙', status: 'active', traits: ['veteran'] },
        ],
        council: createInitialCouncilState(),
        chronicles: [],
    };
    const blocked = rollCouncilIssue(smallState);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'council-not-active');

    // 加入第 4 人激活营火议会
    smallState.survivors.push({ id: 's4', name: '丁', status: 'active', traits: ['tinkerer'] });
    const cls = classifyCouncilFactions(smallState.survivors);
    assert.equal(cls.active, true);
    assert.equal(cls.factions.pragmatic_crafters.count, 2);
    assert.equal(cls.factions.mutual_healers.count, 1);
    assert.equal(cls.factions.iron_guards.count, 1);

    const stateClone = JSON.parse(JSON.stringify(smallState));
    const rolledA = rollCouncilIssue(smallState);
    const rolledB = rollCouncilIssue(stateClone);
    assert.equal(rolledA.ok, true);
    assert.equal(rolledA.issue.issueId, rolledB.issue.issueId, '同种子下营火议题抽签必须完全确定性');

    // 测试「资源安抚」选项（扣资源、涨士气、调派系、写纪要）
    const voteAppease = applyCouncilVoteOp(smallState, {
        issueId: 'refugee_intake',
        choiceId: 'appease',
    });
    assert.equal(voteAppease.ok, true);
    assert.equal(voteAppease.archetype, 'appease');
    assert.equal(smallState.camp.resources.medicine, 3);
    assert.equal(smallState.camp.resources.food, 17);
    assert.equal(smallState.camp.resources.scrap, 26);
    assert.equal(voteAppease.moraleAfter, 65);
    assert.equal(smallState.council.factionSatisfaction.mutual_healers, 70);
    assert.equal(smallState.chronicles.length, 1);

    // 测试「强硬拍板」选项（零耗材、防卫派大涨、医疗派受损）
    const voteDecree = applyCouncilVoteOp(smallState, {
        issueId: 'wartime_ration_tilt',
        choiceId: 'decree',
    });
    assert.equal(voteDecree.ok, true);
    assert.equal(voteDecree.archetype, 'decree');
    assert.equal(smallState.council.factionSatisfaction.iron_guards, 69);
    assert.equal(smallState.chronicles.length, 2);
});

// ---------------------------------------------------------------------------
// 6. 兵工厂军械锻造、炮台齐射与战经闭环 buildCombatBridgePayload
// ---------------------------------------------------------------------------
test('统一表含 9 条战备制作，并打通兵工厂锻造、自动炮台齐射、载具与 AI 王牌卡战斗载荷', () => {
    assert.equal(RECIPES.filter(r => r.destination !== 'resources').length, 9);
    assert.deepEqual(
        [...SUPPORTED_CRAFT_IDS],
        ['hot_meal', 'cloth_bandage', 'trail_ration', 'frag_grenade', 'caltrops', 'stim_shot', 'smoke_bomb', 'ammo_pack', 'flashbang'],
    );
    assert.equal(ARMORY_FORGE_RECIPES.length, 10);
    assert.equal(SUPPORTED_FORGE_IDS.length, 10);

    const state = {
        clock: { day: 25, slotName: '白天' },
        tech: { unlockedIds: ['mil_blackpowder_incendiary', 'mil_melee_forging', 'mil_armor_welding'] },
        camp: {
            name: '铁幕据点',
            resources: { food: 20, water: 20, wood: 20, scrap: 30, alloy: 20, component: 15, chemical: 10, fuel: 10, medicine: 8 },
            lots: {
                fire: { id: 'fire', building: { buildingId: 'hearth', level: 1 } },
                bench: { id: 'bench', building: { buildingId: 'workshop', level: 1 } },
                lot_turret: { id: 'lot_turret', building: { buildingId: 'auto_turret', level: 3, branch: 'A' }, durability: 100, powerEnabled: true, mods: ['searchlight'] },
                lot_wall: { id: 'lot_wall', building: { buildingId: 'wall', level: 3, branch: 'A' }, durability: 100, powerEnabled: true, mods: ['hv_fence'] },
                lot_custom_cannon: { id: 'lot_custom_cannon', building: { buildingId: 'cb_rail_mortar', level: 1 }, durability: 100, powerEnabled: true },
            },
            grid: { capacityKw: 40, loadKw: 22, overloaded: false },
        },
        chronicles: [],
    };

    // 满足设施和科技后制作战备
    assert.equal(applyCampCraft(state, null, { recipeId: 'hot_meal' }).ok, true);
    assert.equal(applyCampCraft(state, null, { recipeId: 'frag_grenade' }).ok, true);

    // 兵工厂锻造 2 件永久军械
    const f1 = applyArmoryForgeOp(state, null, { gearId: 'serrated_machete' });
    // 此处断言基础防御与护盾，固定锻造种子以隔离品质加成。
    const f2 = applyArmoryForgeOp(state, null, { gearId: 'reinforced_plate', rollSeed: 1 });
    assert.equal(f1.ok, true);
    assert.equal(f2.ok, true);
    assert.equal(f2.gear.quality, 'common');
    // 禁止重复锻造同件
    assert.equal(applyArmoryForgeOp(state, null, { gearId: 'serrated_machete' }).ok, false);

    // 构造包含自创炮台与自创战术王牌卡的 customRegistry
    const customRegistry = {
        schemaVersion: 1,
        byId: {
            cb_rail_mortar: {
                id: 'cb_rail_mortar',
                kind: 'custom_building',
                name: '磁轨迫击炮阵',
                atoms: [
                    { id: 'turret_salvo', amount: 6 },
                    { id: 'combat_stat_buff', stat: 'atk', amount: 3 },
                ],
            },
            cc_tesla_ace: {
                id: 'cc_tesla_ace',
                kind: 'custom_tactical_card',
                name: '高压电弧过载',
                energyCost: 1,
                atoms: [
                    { id: 'battle_card_inject', copies: 2, cardName: '高压电弧过载', effectText: '全体 15 伤并麻痹' },
                ],
            },
        },
        order: ['cb_rail_mortar', 'cc_tesla_ace'],
        removedIds: [],
    };

    const defensePayload = buildCombatBridgePayload(state.camp, {
        customRegistry,
        isBaseDefense: true,
        deployedPreps: [{ id: 'emp_trap', name: '电磁绊索阵', description: '0 费瘫痪敌军机械单位' }],
    });

    assert.equal(defensePayload.battleBuff.id, 'hot_meal');
    assert.equal(defensePayload.tacticalItems.length, 1);
    assert.equal(defensePayload.forgedGear.length, 2);
    assert.equal(defensePayload.forgedCards.length, 2);
    // 炮台齐射：auto_turret Lv.3A (16) + searchlight (2) + wall Lv.3A (5) + hv_fence (4) + custom rail_mortar (6) = 33
    assert.equal(defensePayload.turretSalvos.length, 5);
    assert.equal(defensePayload.totalTurretDamagePerTurn, 33);
    assert.equal(defensePayload.customTacticalCards.length, 1);
    assert.equal(defensePayload.customTacticalCards[0].name, '高压电弧过载');
    assert.equal(defensePayload.prepCounterCards.length, 1);
    assert.equal(defensePayload.prepCounterCards[0].cost, 0);
    assert.equal(defensePayload.statBonuses.atk, 5); // serrated_machete (+2) + custom_stat_buff (+3)
    assert.equal(defensePayload.statBonuses.def, 3);
    assert.equal(defensePayload.statBonuses.maxHp, 14);
    assert.equal(defensePayload.statBonuses.startEnergy, 1);
    assert.equal(defensePayload.allInjectedCards.length, 4); // 2 forged + 1 custom + 1 prep

    // 野外远征战：不触发基地固定炮台，但注入载具支援牌与装甲护盾
    const fieldPayload = buildCombatBridgePayload(state.camp, {
        customRegistry,
        isBaseDefense: false,
        vehicleBonuses: { vehicleName: '改装装甲皮卡', mountedWeaponDamage: 14, armorBonus: 6 },
    });
    assert.equal(fieldPayload.turretSalvos.length, 0);
    assert.equal(fieldPayload.totalTurretDamagePerTurn, 0);
    assert.equal(fieldPayload.vehicleSupportCards.length, 1);
    assert.equal(fieldPayload.vehicleSupportCards[0].name, '改装装甲皮卡·车载机枪');
    assert.equal(fieldPayload.statBonuses.shield, 10); // reinforced_plate (+4) + vehicle armor (+6)
});

// ---------------------------------------------------------------------------
// 7. 100 天确定性自动仿真：全部 3 条奇迹工程通关 + 无尽沙盒模式
// ---------------------------------------------------------------------------
function run100DayMegaprojectSimulation(megaprojectId) {
    const state = {
        seed: `sim100_${megaprojectId}`,
        era: 1,
        midgameCrisisCleared: false,
        clock: { day: 1, slotName: '清晨', slotIndex: 0 },
        camp: {
            name: `奇迹营地·${megaprojectId}`,
            morale: 65,
            raidsDefended: 0,
            unlockedZones: ['yard'],
            resources: {
                food: 30, water: 30, wood: 40, scrap: 30, fuel: 12,
                ration: 0, alloy: 0, component: 0, chemical: 0, medicine: 8, core_cell: 0, scrip: 0,
            },
            lots: {
                lot_hearth: { id: 'lot_hearth', biome: 'yard', building: { buildingId: 'hearth', level: 1 }, durability: 100, powerEnabled: true },
            },
            grid: { capacityKw: 0, loadKw: 0, overloaded: false },
            thermal: { coverageRatio: 0.4 },
        },
        survivors: [
            { id: 's1', name: '林野', status: 'active', traits: ['engineer_soul'], stamina: 80, energy: 80 },
            { id: 's2', name: '苏晚', status: 'active', traits: ['healer_heart'], stamina: 80, energy: 80 },
            { id: 's3', name: '陈锋', status: 'active', traits: ['veteran'], stamina: 80, energy: 80 },
            { id: 's4', name: '阿南', status: 'active', traits: ['tinkerer'], stamina: 80, energy: 80 },
        ],
        council: createInitialCouncilState(),
        megaproject: createInitialMegaprojectState(),
        chronicles: [],
    };
    ensureV2ResourcesOnCamp(state.camp);

    const eraHistory = new Set([1]);
    let victoryDay = null;
    let crisesClearedCount = 0;

    for (let day = 1; day <= 100; day += 1) {
        state.clock.day = day;

        // 模拟工业产线每日确定性产出（随纪元攀升）
        const res = state.camp.resources;
        res.wood += 4;
        res.scrap += 5;
        res.fuel += 3;
        res.water += 3;
        if (day >= 10) {
            state.camp.unlockedZones = ['yard', 'farm', 'scrapyard'];
            state.camp.grid.capacityKw = 22;
            state.camp.thermal.coverageRatio = 0.6;
            res.alloy += 2;
            res.component += 1;
        }
        if (day >= 28) {
            state.camp.lots.lot_ws = { id: 'lot_ws', biome: 'scrapyard', building: { buildingId: 'workshop', level: 2 }, durability: 100, powerEnabled: true };
            state.camp.unlockedZones = ['yard', 'farm', 'scrapyard', 'substation'];
            state.camp.grid.capacityKw = 38;
            state.camp.thermal.coverageRatio = 0.78;
            res.alloy += 2;
            res.component += 2;
            res.chemical += 1;
            res.medicine += 1;
        }
        if (day >= 45) {
            state.camp.raidsDefended = 2;
            state.midgameCrisisCleared = true;
            state.camp.unlockedZones = ['yard', 'farm', 'scrapyard', 'substation', 'river'];
            state.camp.grid.capacityKw = 65;
            state.camp.thermal.coverageRatio = 0.95;
            if (day % 4 === 0) res.core_cell += 1;
        }

        // Day 48 选定终局奇迹工程
        if (day === 48) {
            const sel = applyMegaprojectSelectOp(state, { megaprojectId });
            assert.equal(sel.ok, true, `${megaprojectId} 选定应成功`);
        }

        // 奇迹工程进行中：每日自动投入当前阶段缺口物料
        if (state.megaproject.status === 'in_progress') {
            const curStage = state.megaproject.stages[state.megaproject.currentStageIndex];
            if (curStage && !curStage.costSatisfied) {
                applyMegaprojectContributeOp(state, null, { megaprojectId });
            }
        }

        const settle = settleMegaprojectDaily(state, null, {
            day,
            gridReport: state.camp.grid,
            thermalReport: state.camp.thermal,
            unlockedZones: state.camp.unlockedZones.length,
        });
        assert.equal(settle.ok, true);
        eraHistory.add(settle.eraReport.currentEra);

        // 遇到阶段危机（终末联军围城 / 世纪极寒 / 荒原突围），在次日/当日经防线决战清除
        if (settle.triggeredCrisis) {
            const resolved = resolveMegaprojectCrisisOp(state, {
                crisisId: settle.triggeredCrisis.id,
                outcome: 'victory',
            });
            assert.equal(resolved.ok, true);
            assert.equal(resolved.cleared, true);
            crisesClearedCount += 1;
        }

        if (settle.victoryTriggered) {
            victoryDay = day;
            // 通关后立刻一键切入无尽沙盒模式，继续平稳运行至 Day 100
            const endlessRes = applyEndlessModeToggleOp(state, { enabled: true });
            assert.equal(endlessRes.ok, true);
            assert.equal(endlessRes.endlessMode, true);
        }
    }

    return { state, eraHistory: [...eraHistory].sort(), victoryDay, crisesClearedCount };
}

test('100 天确定性自动仿真分别跑通全部 3 条奇迹工程结局并切入无尽沙盒模式', () => {
    assert.equal(ERA_DEFINITIONS.length, 4);
    assert.equal(MEGAPROJECT_CATALOG.length, 3);

    for (const mpId of MEGAPROJECT_IDS) {
        const run1 = run100DayMegaprojectSimulation(mpId);

        // 完整历经 4 个纪元
        assert.deepEqual(run1.eraHistory, [1, 2, 3, 4], `${mpId} 必须顺序演进 Era 1→2→3→4`);
        // 必须在百日内达成奇迹结局并经历全部 3 波终局考验
        assert.ok(run1.victoryDay !== null && run1.victoryDay <= 100, `${mpId} 应在 100 天内通关，实际 ${run1.victoryDay}`);
        assert.equal(run1.crisesClearedCount, 3, `${mpId} 必须完整经历并通关 3 轮阶段危机`);
        assert.equal(run1.state.megaproject.status, 'completed');
        assert.equal(run1.state.megaproject.victoryEnding.megaprojectId, mpId);
        assert.equal(run1.state.megaproject.endlessMode, true, `${mpId} 通关后必须成功切入无尽沙盒模式`);
        assert.equal(run1.state.endlessMode, true);
        assert.equal(run1.state.clock.day, 100);

        // 确定性双跑比对
        const run2 = run100DayMegaprojectSimulation(mpId);
        assert.deepEqual(run1.state, run2.state, `${mpId} 100 天仿真必须 100% 确定性一致`);
    }
});

test('同一进行中工程即使允许切换也不能重选清空阶段、投入与危机', () => {
    const state = { camp: { resources: { alloy: 5 } } };
    const op = { megaprojectId: 'trans_province_radio' };
    applyMegaprojectSelectOp(state, op);
    state.megaproject.currentStageIndex = 1;
    state.megaproject.triggeredCrises.push({ id: 'radio_siege_wave_1' });
    applyMegaprojectContributeOp(state);
    const before = structuredClone(state);
    const repeat = applyMegaprojectSelectOp(state, { ...op, allowSwitch: true });
    assert.equal(repeat.ok, false);
    assert.deepEqual(state, before);
});

test('未传分区数时按营地已解锁分区判定拾荒工业', () => {
    const report = evaluateEraProgression({ camp: { unlockedZones: ['yard', 'farm'], grid: { capacityKw: 10 } } });
    assert.equal(report.milestones.unlockedZones, 2);
    assert.equal(report.currentEra, 2);
});

test('卡内单阶段造价和电力门槛只影响使用该配置的新局', () => {
    const id = 'trans_province_radio';
    const custom = { megaprojects: [{ id, name: '电台塔', stages: [{ cost: { alloy: 2 }, minPowerKw: 8 }] }] };
    for (const [config, alloy, progressed] of [[custom, 2, true], [null, 14, false]]) {
        const state = { camp: { resources: { alloy: 14, component: 6, scrap: 20 }, grid: { capacityKw: 8 } } };
        applyMegaprojectSelectOp(state, { megaprojectId: id }, config);
        assert.equal(applyMegaprojectContributeOp(state, config).contributedNow.alloy, alloy);
        assert.equal(settleMegaprojectDaily(state, config).progressed, progressed);
    }
});

test('奇迹工程未通关前禁止直接切入无尽模式，且电网/热网门槛不足时正确停工提示', () => {
    const state = {
        era: 3,
        clock: { day: 50 },
        camp: {
            name: '电力吃紧营',
            resources: { alloy: 100, component: 100, scrap: 100, fuel: 100, core_cell: 10 },
            lots: {},
            grid: { capacityKw: 12, loadKw: 10, overloaded: false },
            unlockedZones: ['yard', 'farm'],
        },
        megaproject: createInitialMegaprojectState(),
        chronicles: [],
    };

    const earlyEndless = applyEndlessModeToggleOp(state, { enabled: true });
    assert.equal(earlyEndless.ok, false);
    assert.equal(earlyEndless.reason, 'victory-required-for-endless');

    applyMegaprojectSelectOp(state, { megaprojectId: 'trans_province_radio' });
    const contrib = applyMegaprojectContributeOp(state, null, { megaprojectId: 'trans_province_radio' });
    assert.equal(contrib.ok, true);
    assert.equal(contrib.costSatisfied, true);

    // 电网 12kW < 阶段一要求 20kW → 停工等待电力扩容
    const stalled = settleMegaprojectDaily(state, null, {
        day: 50,
        gridReport: { capacityKw: 12, overloaded: false },
    });
    assert.equal(stalled.ok, true);
    assert.equal(stalled.progressed, false);
    assert.equal(stalled.stalledReason, 'insufficient_power_kw');
    assert.equal(stalled.requiredPowerKw, 20);
});
