import test from 'node:test';
import assert from 'node:assert/strict';

import { compileCustomBlueprint } from '../src/survival/blueprint-compiler.js';
import {
    BACKBONE_TECH_MAP,
    BACKBONE_TECH_TREE,
    TECH_TRACKS,
    ZEITGEIST_ROUTES,
    applyRelicReverseEngineerOp,
    applyTechStartOp,
    applyZeitgeistPickOp,
    canStartTech,
    createInitialTechState,
    getZeitgeistModifiers,
    registerDerivedTechNode,
    settleTechDailyProgress,
} from '../src/survival/tech-zeitgeist-engine.js';
import {
    MAX_OUTPOSTS,
    OUTPOST_CATALOG,
    REGIONAL_MAP_NODES,
    VEHICLE_MOD_CATALOG,
    applyOutpostConvoyConfigOp,
    applyOutpostEstablishOp,
    applyVehicleModInstallOp,
    applyVehicleRepairOp,
    canAccessRegionalNode,
    createInitialOutpostVehicleState,
    getVehicleExpeditionBonuses,
    listAccessibleRegionalNodes,
    settleOutpostsDaily,
} from '../src/survival/outpost-vehicle-engine.js';
import {
    SETTLEMENT_IDS,
    WASTELAND_SETTLEMENTS,
    applySettlementContractAcceptOp,
    applySettlementContractFulfillOp,
    applySettlementDiplomacyActionOp,
    applySettlementTradeOp,
    computeSettlementMarketPrices,
    createInitialDiplomacyState,
    settleDiplomacyDaily,
} from '../src/survival/faction-diplomacy-engine.js';

test('1. 混合科技树：4 轨 24 项固定骨干完备、前置链路严守、日结推进与纪元自动晋升', () => {
    assert.equal(BACKBONE_TECH_TREE.length, 24, '必须精确定义 24 项固定骨干科技');
    assert.equal(Object.keys(BACKBONE_TECH_MAP).length, 24);
    assert.equal(TECH_TRACKS.length, 4);

    const byTrack = BACKBONE_TECH_TREE.reduce((acc, t) => {
        acc[t.track] = (acc[t.track] || 0) + 1;
        return acc;
    }, {});
    assert.deepEqual(byTrack, { engineering: 6, ecology: 6, military: 6, society: 6 });

    const tech = createInitialTechState();
    // 未解锁前置禁止越级研发
    const blocked = canStartTech(tech, 'eng_dc_microgrid');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'missing_prereqs');

    // 依次解锁 3 项 Era 1 骨干自动晋升 Era 2
    assert.equal(applyTechStartOp(tech, { techId: 'eng_manual_salvage' }).ok, true);
    const d1 = settleTechDailyProgress(tech, { researchPower: 30, hasLab: false });
    assert.ok(d1.completedIds.includes('eng_manual_salvage'));

    assert.equal(applyTechStartOp(tech, { techId: 'eng_dc_microgrid' }).ok, true);
    assert.equal(applyTechStartOp(tech, { techId: 'eco_rain_filter', queueIfBusy: true }).ok, true);

    const d2 = settleTechDailyProgress(tech, { researchPower: 55, hasLab: true });
    assert.ok(d2.completedIds.includes('eng_dc_microgrid'));
    assert.ok(d2.completedIds.includes('eco_rain_filter'), '溢出的每日科研点应自动承接队列下一项');
    assert.equal(d2.era, 2, '解锁 3 项 Era 1 骨干后应自动晋升 Era 2');
    assert.equal(d2.eraAdvanced, true);
});

test('2. AI 衍生科技挂载与遗物逆向：父骨干未解锁拒挂，解锁后可挂载并经遗物逆向完成研发', () => {
    const tech = createInitialTechState();
    const customTechBp = compileCustomBlueprint({
        kind: 'custom_tech',
        name: '废土脉冲焊装工艺',
        description: '从旧世焊机残骸逆向提炼的低耗焊装技术。',
        atoms: [
            { id: 'craft_speed_bonus', amount: 18 },
            { id: 'upkeep_reduce', amount: 12 },
        ],
    }, { era: 2 }).blueprint;

    // 父骨干未解锁前严禁挂载
    const earlyMount = registerDerivedTechNode(tech, customTechBp, 'eng_manual_salvage');
    assert.equal(earlyMount.ok, false);
    assert.equal(earlyMount.reason, 'parent_not_unlocked');

    // 先解锁父骨干
    applyTechStartOp(tech, { techId: 'eng_manual_salvage' });
    settleTechDailyProgress(tech, { researchPower: 30 });
    assert.ok(tech.unlockedIds.includes('eng_manual_salvage'));

    // 遗物逆向直接挂载衍生科技并注入初始进度
    tech.relicInventory.push({ id: 'relic_welder_01', name: '旧世脉冲焊机残骸' });
    const rev = applyRelicReverseEngineerOp(tech, {
        relicId: 'relic_welder_01',
        relicName: '旧世脉冲焊机残骸',
        mode: 'derived_tech',
        customTechBlueprint: customTechBp,
        parentBackboneId: 'eng_manual_salvage',
        day: 6,
    });
    assert.equal(rev.ok, true);
    assert.equal(rev.node.isDerived, true);
    assert.equal(rev.node.parentId, 'eng_manual_salvage');
    assert.ok(rev.seedProgress >= 10);
    assert.equal(tech.relicInventory.length, 0, '逆向消耗对应遗物');

    // 日结完成该 AI 衍生科技
    const done = settleTechDailyProgress(tech, { researchPower: 200, hasLab: true });
    assert.ok(done.completedIds.includes(rev.node.id), 'AI 衍生科技应能正常在队列中研发解锁');
    assert.ok(tech.unlockedIds.includes(rev.node.id));
});

test('3. 三大互斥营地思潮路线：Era 1 禁选，Era 2 确立后永久互斥锁定并输出全局修正', () => {
    assert.deepEqual(Object.keys(ZEITGEIST_ROUTES), ['iron_curtain', 'oasis_symbiosis', 'nomad_warband']);

    const tech = createInitialTechState();
    assert.equal(getZeitgeistModifiers(tech).routeId, null);

    // Era 1 不得选择思潮
    const tooEarly = applyZeitgeistPickOp(tech, { routeId: 'oasis_symbiosis' });
    assert.equal(tooEarly.ok, false);
    assert.equal(tooEarly.reason, 'era_too_low');

    // 推进至 Era 2 后选择绿洲共生派
    tech.era = 2;
    const picked = applyZeitgeistPickOp(tech, { routeId: 'oasis_symbiosis' });
    assert.equal(picked.ok, true);
    assert.equal(tech.zeitgeist, 'oasis_symbiosis');
    assert.equal(tech.zeitgeistLocked, true);

    const mods = getZeitgeistModifiers(tech);
    assert.equal(mods.routeId, 'oasis_symbiosis');
    assert.ok(mods.powerCostMult < 0.85, '绿洲共生派应降低功耗');
    assert.ok(mods.noiseMult < 0.8, '绿洲共生派应降低噪音');
    assert.ok(mods.diplomacyRepGainMult > 1.2, '绿洲共生派应提升外交声望获取');

    // 尝试切换至互斥的「重工铁幕派」或「流浪战团派」必被拒绝
    const switchIron = applyZeitgeistPickOp(tech, { routeId: 'iron_curtain' });
    assert.equal(switchIron.ok, false);
    assert.equal(switchIron.reason, 'zeitgeist_already_locked');

    const switchNomad = applyZeitgeistPickOp(tech, { routeId: 'nomad_warband' });
    assert.equal(switchNomad.ok, false);
    assert.equal(switchNomad.reason, 'zeitgeist_already_locked');
});

test('4. 20 节点 × 3 危险环带区域大地图：无车禁入中远环，修车后全面开放', () => {
    assert.equal(REGIONAL_MAP_NODES.length, 20, '必须精确定义 20 个区域节点');
    const byRing = REGIONAL_MAP_NODES.reduce((acc, n) => {
        acc[n.ring] = (acc[n.ring] || 0) + 1;
        return acc;
    }, {});
    assert.deepEqual(byRing, { near: 7, mid: 7, forbidden: 6 });

    const state = { strategic: createInitialOutpostVehicleState() };

    // 无载具时：近郊 7 节点可进，中程与远郊全部被拦截
    assert.equal(listAccessibleRegionalNodes(state).length, 7);
    assert.equal(canAccessRegionalNode(state, 'node_old_clinic').ok, true);

    const midBlocked = canAccessRegionalNode(state, 'node_chemical_park');
    assert.equal(midBlocked.ok, false);
    assert.equal(midBlocked.reason, 'vehicle_required');

    const forbBlocked = canAccessRegionalNode(state, 'node_hydro_dam');
    assert.equal(forbBlocked.ok, false);
    assert.equal(forbBlocked.reason, 'vehicle_required');

    // 修复首辆废土载具后，20 个节点全部开放
    const repaired = applyVehicleRepairOp(state, { condition: 100 });
    assert.equal(repaired.ok, true);
    assert.equal(listAccessibleRegionalNodes(state).length, 20);
    assert.equal(canAccessRegionalNode(state, 'node_chemical_park').ok, true);
    assert.equal(canAccessRegionalNode(state, 'node_hydro_dam').ok, true);
});

test('5. 废土载具 4 槽改装：未修车拒装，4 槽装满反哺负重/降危/省油与 4 张野外战斗支援牌', () => {
    assert.deepEqual(Object.keys(VEHICLE_MOD_CATALOG), ['cargo_bed', 'steel_armor', 'ethanol_engine', 'vehicle_radio']);

    const state = { strategic: createInitialOutpostVehicleState() };
    // 未修车不能装改装件
    const preRepair = applyVehicleModInstallOp(state, { modId: 'cargo_bed' });
    assert.equal(preRepair.ok, false);
    assert.equal(preRepair.reason, 'vehicle_not_repaired');

    applyVehicleRepairOp(state, { condition: 100 });
    const baseBonuses = getVehicleExpeditionBonuses(state);
    assert.equal(baseBonuses.operational, true);
    assert.equal(baseBonuses.supportCards.length, 0);

    for (const modId of ['cargo_bed', 'steel_armor', 'ethanol_engine', 'vehicle_radio']) {
        const inst = applyVehicleModInstallOp(state, { modId });
        assert.equal(inst.ok, true, `应成功安装改装件 ${modId}`);
    }

    // 重复安装拦截
    const dup = applyVehicleModInstallOp(state, { modId: 'cargo_bed' });
    assert.equal(dup.ok, false);
    assert.equal(dup.reason, 'mod_already_installed');

    const fullBonuses = getVehicleExpeditionBonuses(state);
    assert.ok(fullBonuses.cargoMult >= 1.7, `装满货斗扩容后负重倍率应 >= 1.7，实际 ${fullBonuses.cargoMult}`);
    assert.ok(fullBonuses.dangerReduction >= 0.4, `遇险减免应显著提升，实际 ${fullBonuses.dangerReduction}`);
    assert.ok(fullBonuses.fuelCostMult < 0.8, `改醇引擎应显著降低油耗，实际 ${fullBonuses.fuelCostMult}`);
    assert.equal(fullBonuses.intelBonus, 15);
    assert.equal(fullBonuses.supportCards.length, 4, '4 个改装槽应向野外战斗注入 4 张专属车载支援牌');
});

test('6. 外围前哨站（上限 4 座）：每日产出、补给线定期交付、确定性路途遇袭告警与上限拦截', () => {
    assert.equal(MAX_OUTPOSTS, 4);
    assert.deepEqual(Object.keys(OUTPOST_CATALOG), ['mining', 'oil', 'farm', 'radar', 'relay']);

    const state = {
        camp: { resources: { scrap: 0, alloy: 0, fuel: 0, chemical: 0, food_raw: 0, water: 0, component: 0 } },
        strategic: createInitialOutpostVehicleState(),
    };
    applyVehicleRepairOp(state, { condition: 100 });

    assert.equal(applyOutpostEstablishOp(state, { nodeId: 'node_hardware_street', kind: 'mining', intervalDays: 2, escortLevel: 1 }).ok, true);
    assert.equal(applyOutpostEstablishOp(state, { nodeId: 'node_chemical_park', kind: 'oil', intervalDays: 2, escortLevel: 0 }).ok, true);
    assert.equal(applyOutpostEstablishOp(state, { nodeId: 'node_abandoned_farm', kind: 'farm', intervalDays: 2, escortLevel: 2 }).ok, true);
    assert.equal(applyOutpostEstablishOp(state, { nodeId: 'node_radio_hill', kind: 'radar', intervalDays: 3, escortLevel: 1 }).ok, true);

    // 第 5 座前哨站必须被上限拦截
    const over5 = applyOutpostEstablishOp(state, { nodeId: 'node_frozen_port', kind: 'relay' });
    assert.equal(over5.ok, false);
    assert.equal(over5.reason, 'outpost_limit_reached');

    // 配置护航等级与发车周期
    const miningId = state.strategic.outpostOrder[0];
    const cfg = applyOutpostConvoyConfigOp(state, { outpostId: miningId, intervalDays: 2, escortLevel: 3 });
    assert.equal(cfg.ok, true);
    assert.equal(cfg.convoy.escortLevel, 3);

    // 第 1 天：产出入前哨仓，尚未发车
    const day1 = settleOutpostsDaily(state, { day: 1, weather: 'normal', rng: () => 0.99 });
    assert.ok(day1.produced.scrap >= 6 && day1.produced.fuel >= 5);
    assert.equal(Object.keys(day1.delivered).length, 0);
    assert.ok(day1.intelBonus >= 18, '高地雷达哨应提供全局情报预警加成');

    // 第 2 天（安全发车 rng=0.99）：2 天产出打包安全运抵主营
    const day2Safe = settleOutpostsDaily(state, { day: 2, weather: 'normal', rng: () => 0.99 });
    assert.equal(day2Safe.ambushEvents.length, 0);
    assert.ok(day2Safe.delivered.scrap >= 12 && day2Safe.delivered.fuel >= 10);
    assert.equal(state.camp.resources.scrap, day2Safe.delivered.scrap);

    // 第 3~4 天（强制低随机数 rng=0.001 触发路途伏击）：生成 convoy_ambush 告警与 combatId
    settleOutpostsDaily(state, { day: 3, weather: 'sandstorm', rng: () => 0.99 });
    const day4Ambush = settleOutpostsDaily(state, { day: 4, weather: 'sandstorm', rng: () => 0.001 });
    assert.ok(day4Ambush.ambushEvents.length >= 1, '发车遇袭应触发确定性 convoy_ambush 事件');
    assert.equal(day4Ambush.ambushEvents[0].type, 'convoy_ambush');
    assert.ok(day4Ambush.ambushEvents[0].combatId.startsWith('surv_cbt_'));
});

test('7. 四大外部聚落与 4 季动态供需市场：严寒燃料暴涨、瘟疫医疗翻倍与真实套利盈利', () => {
    assert.deepEqual(SETTLEMENT_IDS, ['rust_caravan', 'ash_commune', 'red_shield', 'scrap_raiders']);
    assert.equal(Object.keys(WASTELAND_SETTLEMENTS).length, 4);

    // 严寒期燃料暴涨，瘟疫期急救包翻倍，酸雨期净水/药品大涨
    const normalRed = computeSettlementMarketPrices('red_shield', { weather: 'normal', reputation: 15, day: 5 });
    const blizzardRed = computeSettlementMarketPrices('red_shield', { weather: 'blizzard', reputation: 15, day: 5 });
    const plagueRaiders = computeSettlementMarketPrices('scrap_raiders', { weather: 'plague', reputation: 15, day: 5 });
    const normalRaiders = computeSettlementMarketPrices('scrap_raiders', { weather: 'normal', reputation: 15, day: 5 });
    const acidCommune = computeSettlementMarketPrices('ash_commune', { weather: 'acid_rain', reputation: 15, day: 5 });
    const normalCommune = computeSettlementMarketPrices('ash_commune', { weather: 'normal', reputation: 15, day: 5 });

    assert.ok(
        blizzardRed.prices.fuel.sellPrice > normalRed.prices.fuel.sellPrice * 1.7,
        '严寒冻潮期燃料收购价应暴涨',
    );
    assert.ok(
        plagueRaiders.prices.medkit.sellPrice > normalRaiders.prices.medkit.sellPrice * 1.9,
        '瘟疫期医疗品价格应翻倍',
    );
    assert.ok(
        acidCommune.prices.water.buyPrice > normalCommune.prices.water.buyPrice * 1.4,
        '酸雨季净水价格应显著上涨',
    );

    // 实战跨聚落 + 跨季节套利：常温期在拾荒游帮（燃料余量）低价买入 10 份燃料，严寒期高价卖给红盾残部（燃料缺口）
    const state = {
        camp: { resources: { scrip: 200, fuel: 0 } },
        diplomacy: createInitialDiplomacyState(),
    };
    state.diplomacy.settlements.scrap_raiders.reputation = 20;
    state.diplomacy.settlements.red_shield.reputation = 20;

    const buy = applySettlementTradeOp(state, {
        settlementId: 'scrap_raiders',
        action: 'buy',
        resource: 'fuel',
        quantity: 10,
        weather: 'normal',
        day: 4,
    });
    assert.equal(buy.ok, true);
    assert.equal(state.camp.resources.fuel, 10);

    const sell = applySettlementTradeOp(state, {
        settlementId: 'red_shield',
        action: 'sell',
        resource: 'fuel',
        quantity: 10,
        weather: 'blizzard',
        day: 16,
    });
    assert.equal(sell.ok, true);
    assert.equal(state.camp.resources.fuel, 0);
    assert.ok(
        state.camp.resources.scrip > 200,
        `跨聚落跨季节低买高卖应净赚信用券（最终 ${state.camp.resources.scrip} > 初始 200）`,
    );
});

test('8. 聚落委托合同、外交行动（情报/赠礼/借兵/宣战/和解）与每日商队刷新', () => {
    const state = {
        camp: { resources: { scrip: 100, food_raw: 20, ration: 10 } },
        diplomacy: createInitialDiplomacyState(),
    };

    // 承接并按期交付委托合同
    const acc = applySettlementContractAcceptOp(state, {
        day: 3,
        contract: {
            id: 'c_red_food_1',
            settlementId: 'red_shield',
            resource: 'food_raw',
            quantity: 10,
            rewardScrip: 45,
            rewardResources: { alloy: 4 },
            repReward: 18,
            deadlineDay: 8,
        },
    });
    assert.equal(acc.ok, true);

    const ful = applySettlementContractFulfillOp(state, { contractId: 'c_red_food_1', day: 6 });
    assert.equal(ful.ok, true);
    assert.equal(state.camp.resources.food_raw, 10);
    assert.equal(state.camp.resources.alloy, 4);
    assert.equal(state.camp.resources.scrip, 145);
    assert.equal(state.diplomacy.settlements.red_shield.reputation, 18);

    // 赠礼提升声望至友好（>=25）后成功借兵协防
    const gift = applySettlementDiplomacyActionOp(state, {
        settlementId: 'red_shield',
        action: 'gift',
        giftResource: 'ration',
        giftAmount: 5,
        day: 6,
    });
    assert.equal(gift.ok, true);
    assert.ok(state.diplomacy.settlements.red_shield.reputation >= 25);

    const troops = applySettlementDiplomacyActionOp(state, {
        settlementId: 'red_shield',
        action: 'borrow_troops',
        day: 6,
        durationDays: 4,
    });
    assert.equal(troops.ok, true);
    assert.equal(troops.aid.defenseBonus, WASTELAND_SETTLEMENTS.red_shield.troopAidDefense);

    // 互通情报
    const intel = applySettlementDiplomacyActionOp(state, {
        settlementId: 'rust_caravan',
        action: 'intel_exchange',
        day: 6,
    });
    assert.equal(intel.ok, true);
    assert.equal(intel.intelCluesGained, 2);

    // 宣战后立即禁止贸易，赔款和解后恢复贸易
    const war = applySettlementDiplomacyActionOp(state, { settlementId: 'scrap_raiders', action: 'declare_war', day: 7 });
    assert.equal(war.ok, true);
    const blockedTrade = applySettlementTradeOp(state, {
        settlementId: 'scrap_raiders',
        action: 'buy',
        resource: 'scrap',
        quantity: 2,
        day: 7,
    });
    assert.equal(blockedTrade.ok, false);
    assert.equal(blockedTrade.reason, 'settlement_hostile');

    const peace = applySettlementDiplomacyActionOp(state, {
        settlementId: 'scrap_raiders',
        action: 'make_peace',
        reparationsScrip: 30,
        day: 8,
    });
    assert.equal(peace.ok, true);
    assert.equal(state.diplomacy.settlements.scrap_raiders.hostile, false);

    // 每日外交结算：过期违约罚声望 + 周期性商队来访
    applySettlementContractAcceptOp(state, {
        day: 8,
        contract: { id: 'c_expire_test', settlementId: 'ash_commune', resource: 'alloy', quantity: 5, deadlineDay: 9 },
    });
    let totalCaravans = 0;
    let expiredSeen = 0;
    for (let d = 9; d <= 16; d += 1) {
        const res = settleDiplomacyDaily(state, { day: d, weather: d >= 14 ? 'blizzard' : 'normal' });
        totalCaravans += res.arrivingCaravans.length;
        expiredSeen += res.expiredContracts.length;
    }
    assert.ok(totalCaravans >= 2, `连续 8 天应有多个定期商队到访，实际 ${totalCaravans}`);
    assert.equal(expiredSeen, 1, '过期未履约合同应被清理并扣减声望');
    assert.ok(state.diplomacy.settlements.ash_commune.reputation < WASTELAND_SETTLEMENTS.ash_commune.initialReputation);
});

test('9. Phase 3 中期循环全链路确定性重放验证（科技 + 载具 + 前哨 + 聚落外交）', () => {
    const runMidgameCycle = () => {
        const state = {
            camp: { resources: { scrip: 150, food_raw: 15, fuel: 10, scrap: 20 } },
            tech: createInitialTechState(),
            strategic: createInitialOutpostVehicleState(),
            diplomacy: createInitialDiplomacyState(),
        };

        // 1. 科技推进至 Era 2 并确立流浪战团派
        applyTechStartOp(state, { techId: 'eng_manual_salvage' });
        settleTechDailyProgress(state, { researchPower: 30 });
        applyTechStartOp(state, { techId: 'eng_dc_microgrid' });
        applyTechStartOp(state, { techId: 'mil_melee_forging', queueIfBusy: true });
        settleTechDailyProgress(state, { researchPower: 80, hasLab: true });
        applyZeitgeistPickOp(state, { routeId: 'nomad_warband' });

        // 2. 修复载具 + 装货斗与装甲 + 在中程化工园建油井哨
        applyVehicleRepairOp(state, { condition: 100 });
        applyVehicleModInstallOp(state, { modId: 'cargo_bed' });
        applyVehicleModInstallOp(state, { modId: 'steel_armor' });
        applyOutpostEstablishOp(state, { nodeId: 'node_chemical_park', kind: 'oil', intervalDays: 2, escortLevel: 2 });

        // 3. 模拟 4 天前哨补给 + 外交商队结算
        for (let d = 1; d <= 4; d += 1) {
            settleOutpostsDaily(state, { day: d, weather: d >= 3 ? 'blizzard' : 'normal' });
            settleDiplomacyDaily(state, { day: d, weather: d >= 3 ? 'blizzard' : 'normal' });
        }

        return state;
    };

    const runA = runMidgameCycle();
    const runB = runMidgameCycle();

    assert.equal(runA.tech.era, 2);
    assert.equal(runA.tech.zeitgeist, 'nomad_warband');
    assert.equal(getVehicleExpeditionBonuses(runA).supportCards.length, 2);
    assert.equal(runA.strategic.outpostOrder.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(runA)), JSON.parse(JSON.stringify(runB)), '两次独立重放状态必须 100% 确定一致');
});
