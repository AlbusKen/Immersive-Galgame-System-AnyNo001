// R3-CORE-EXP 定向单元测试：主角自动建档、开局 2 近郊起点与三环重放、探索激励与 7 特质、序章口粮饥饿与初始 7 地形加成
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSurvivalZeroLayerContextSegment } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import {
    STARTER_OCCUPATION_IDS,
    buildProtagonistProfile,
    hasProtagonistSpecialty,
} from '../src/survival/protagonist-profile.js';
import {
    compileDynamicRegion,
    pickProceduralRegionSeed,
    VALID_CAMP_TERRAIN_IDS,
} from '../src/survival/region-compiler.js';
import {
    applyExpeditionDepart,
    applyExpeditionQuickStep,
    applyExpeditionReturnOp,
    computeRegionTraitModifiers,
    getAvailableDestinations,
    getUnlockedRegionRings,
    planExpedition,
    settleSingleDelegatedExpedition,
} from '../src/survival/expedition-planner.js';
import {
    applyCampEstablish,
    formatCampBrief,
    getPrologueHungerStatus,
    recomputeCampDerived,
    settleCampDay,
} from '../src/survival/camp-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(turnId, parentTurnId, ops, body = '', playerText = '') {
    const formatted = formatTurnBlock({
        batchId: `batch_${turnId}`,
        ops,
        brief: '',
    });
    const input = `${playerText ? `${playerText}\n` : ''}${formatted.block}`;
    return { turnId, parentTurnId, input, body };
}

test('R3-CORE-1: 主角自动建档（8 职业 + 通用兜底 + 自定义微调兼容）并在 replayJournal 自动落盘至 lead 与 state.protagonist', () => {
    assert.deepEqual([...STARTER_OCCUPATION_IDS], ['退役工兵', '战地医护', '荒原斥候', '拾荒木工', '暗巷猎手', '磁暴电工', '机犬驯手', '短波联络员']);

    for (const occ of [...STARTER_OCCUPATION_IDS, '流浪拾荒客']) {
        const profile = buildProtagonistProfile({ name: '林野', occupation: occ });
        assert.equal(profile.autoProfiled, true);
        assert.equal(profile.name, '林野');
        for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
            assert.ok(Number.isInteger(profile.abilities[k]) && profile.abilities[k] >= 10 && profile.abilities[k] <= 15,
                `${occ}.${k} 应在合理区间: ${profile.abilities[k]}`);
        }
        assert.ok(Array.isArray(profile.specialties) && profile.specialties.length >= 2 && profile.specialties.length <= 3);
        for (const sp of profile.specialties) {
            assert.ok(sp.id && sp.name && sp.category && sp.desc && sp.bonusLabel);
            assert.ok(Array.isArray(sp.tags) && sp.tags.length > 0);
        }
        assert.ok(Array.isArray(profile.skills) && profile.skills.length >= 3 && profile.skills.length <= 4);
        assert.equal(profile.traits.length, 2);
        assert.ok(profile.profileSummary.length >= 10);
    }

    // 自定义微调兼容保留
    const tweaked = buildProtagonistProfile({
        name: '苏明',
        occupation: '荒原斥候',
        abilities: { cha: 16, str: 9 },
        trait: '过目不忘',
    });
    assert.equal(tweaked.abilities.cha, 16);
    assert.equal(tweaked.abilities.str, 9);
    assert.equal(tweaked.abilities.dex, 14);
    assert.equal(tweaked.traits[0], '过目不忘');

    // replayJournal start op 自动建档写入 lead 与 state.protagonist
    const config = getConfig();
    const state = replayJournal([
        makeTurn('t1', null, [{
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'prot-replay-01',
            prologue: true,
            protagonist: { name: '陈锋', occupation: '退役工兵', trait: '坚韧不拔' },
        }], '序章开始'),
    ], config);

    const lead = state.survivors.byId.lead;
    assert.ok(lead, 'lead 实体应已创建');
    assert.equal(lead.autoProfiled, true);
    assert.equal(lead.abilities.str, 14);
    assert.equal(lead.abilities.con, 14);
    assert.equal(lead.specialties.length, 3);
    assert.equal(hasProtagonistSpecialty(state, 'engineering'), true);
    assert.ok(state.protagonist && state.protagonist.autoProfiled === true);
    assert.deepEqual(state.protagonist.specialties.map((s) => s.id), lead.specialties.map((s) => s.id));
    assert.ok(state.protagonist.profileSummary.length > 0);
});

test('R3-CORE-2: 开局 2 近郊起点过滤、三环解锁条件与 region-discover/region-progress/onboarding-gift 幂等重放', () => {
    const config = getConfig();
    // 扩展静态配置至 5 项，验证默认开局仅暴露加油站 + 诊所 2 个近郊起点
    config.destinations = [
        { id: 'far-factory', name: '远郊机械厂', danger: 'high', travelSlots: 3, survivorChance: 0.2, lootTable: [{ resource: 'scrap', min: 4, max: 8, weight: 50 }], enemyPool: ['掠夺者'] },
        { id: 'ruined-gas', name: '废弃加油站', danger: 'low', travelSlots: 1, survivorChance: 0.3, lootTable: [{ resource: 'scrap', min: 2, max: 5, weight: 50 }], enemyPool: ['荒原掠夺者'] },
        { id: 'old-warehouse', name: '旧冷链仓库', danger: 'medium', travelSlots: 2, survivorChance: 0.25, lootTable: [{ resource: 'food', min: 2, max: 5, weight: 50 }], enemyPool: ['拾荒匪'] },
        { id: 'street-clinic', name: '街角旧诊所', danger: 'low', travelSlots: 1, survivorChance: 0.3, lootTable: [{ resource: 'meds', min: 1, max: 3, weight: 50 }], enemyPool: ['游荡感染者'] },
        { id: 'nuclear-vault', name: '深层地堡', danger: 'extreme', travelSlots: 4, survivorChance: 0.15, lootTable: [{ resource: 'scrap', min: 5, max: 10, weight: 50 }], enemyPool: ['重装匪'] },
    ];

    const dynSeed = pickProceduralRegionSeed({ ring: 1, seed: 'r3-disc-01' });
    const dynRegion = compileDynamicRegion(dynSeed, { ring: 1, era: 1, seed: 'r3-disc-01', discoveredDay: 2 });

    const turns = [
        makeTurn('t1', null, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r3-replay-02', protagonist: { name: '陆尘', occupation: '荒原斥候' } },
        ], '建立营地'),
        // 连续两次 onboarding-gift：第二次必须幂等不刷资源！
        makeTurn('t2', 't1', [
            { v: 1, op: 'onboarding-gift', resources: { food: 4, water: 3, wood: 5 } },
            { v: 1, op: 'onboarding-gift', resources: { food: 4, water: 3, wood: 5 } },
        ], '领取启程行囊'),
        // region-progress 跨过 50% -> pendingClues += 1
        makeTurn('t3', 't2', [
            { v: 1, op: 'region-progress', destId: 'ruined-gas', delta: 50, exploreCountDelta: 1, clueText: '在油站收银台找到换乘站路线图' },
        ], '探索度推进至50%'),
        // region-discover 消耗 pendingClues 并合并至动态区域（重复 discover 应去重）
        makeTurn('t4', 't3', [
            { v: 1, op: 'region-discover', region: dynRegion },
            { v: 1, op: 'region-discover', region: dynRegion },
        ], '发现新区域'),
        // 再次推进至 100% -> pendingClues 再次 +1
        makeTurn('t5', 't4', [
            { v: 1, op: 'region-progress', destId: 'ruined-gas', delta: 60, exploreCountDelta: 1 },
        ], '探索度满100%'),
    ];

    const state = replayJournal(turns, config);
    const baseState = replayJournal(turns.slice(0, 1), config);

    // 1) 开局仅 2 近郊起点（加油站 + 诊所），合并动态区域后为 3 个
    const initialAvail = getAvailableDestinations(baseState, config);
    assert.equal(initialAvail.length, 2);
    assert.deepEqual(initialAvail.map((d) => d.id), ['ruined-gas', 'street-clinic']);
    assert.equal(initialAvail[0].ring, 1);
    assert.equal(initialAvail[0].starter, true);
    assert.equal(initialAvail[0].firstExploreBonusAvailable, true);

    const afterAvail = getAvailableDestinations(state, config);
    assert.equal(afterAvail.length, 3);
    assert.ok(afterAvail.some((d) => d.id === dynRegion.id && d.isDynamic === true));
    const gasDest = afterAvail.find((d) => d.id === 'ruined-gas');
    assert.equal(gasDest.progress, 100);
    assert.equal(gasDest.exploreCount, 2);
    assert.equal(gasDest.firstExploreBonusAvailable, false);
    assert.equal(state.regions.discovered.length, 1, '重复 region-discover 必须去重');
    assert.equal(state.regions.pendingClues, 1, '50% (+1) -> discover (-1) -> 100% (+1) => 1');

    // 2) onboarding-gift 幂等防刷（只发放一次）
    assert.equal(state.flags.onboardingGiftClaimed, true);
    assert.equal(state.camp.resources.food, baseState.camp.resources.food + 4);
    assert.equal(state.camp.resources.water, baseState.camp.resources.water + 3);
    assert.equal(state.camp.resources.wood, baseState.camp.resources.wood + 5);

    // 3) 三环解锁条件判定
    assert.deepEqual(getUnlockedRegionRings(baseState), [1]);
    baseState.regions.totalExpeditions = 3;
    assert.deepEqual(getUnlockedRegionRings(baseState), [1, 2]);
    baseState.regions.totalExpeditions = 0;
    baseState.strategic.vehicle.repaired = true;
    baseState.strategic.vehicle.condition = 100;
    assert.deepEqual(getUnlockedRegionRings(baseState), [1, 2]);
    baseState.strategic.vehicle.mods = ['cargo_bed'];
    assert.deepEqual(getUnlockedRegionRings(baseState), [1, 2, 3]);
    baseState.strategic.vehicle.repaired = false;
    baseState.strategic.vehicle.mods = [];
    baseState.era = 3;
    assert.deepEqual(getUnlockedRegionRings(baseState), [1, 2, 3]);
});

test('R3-CORE-3: 前 2 次探索保底遇人、快速探索遇人失败降级为在野访客(好感 8)、首探×1.4、7 种 REGION_TRAITS 与 50%/100% 线索触发', () => {
    const config = getConfig();
    const state = replayJournal([
        makeTurn('t1', null, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'exp-r3-core', protagonist: { name: '白舟', occupation: '退役工兵' } },
        ], '开局'),
    ], config);

    // 构造带 tech_relics + acid_haze 的动态区域并加入 discovered
    const relicRegion = compileDynamicRegion({
        id: 'reg_test_relic_haze',
        name: '酸雾旧科研站',
        ring: 1,
        biome: 'clinic_ruin',
        danger: 'low',
        travelSlots: 1,
        traitIds: ['tech_relics', 'acid_haze'],
        focusResources: ['scrap', 'food', 'medicine'],
    }, { ring: 1, era: 1, seed: 'relic-seed-01', discoveredDay: 1 });
    state.regions.discovered.push(relicRegion);

    // 1) 前 2 次外出探索（totalExpeditions < 2）必定包含至少 1 个 survivor 节点
    const lowSurvDest = {
        ...relicRegion,
        survivorChance: 0.05,
        enemyPool: ['掠夺者'],
    };
    for (let i = 0; i < 2; i += 1) {
        const plan = planExpedition(lowSurvDest, ['lead'], { day: 1, slotIndex: 0 }, `t1|guarantee_${i}`, 'wasteland-v1', {
            state,
            totalExpeditions: i,
        });
        assert.equal(plan.ok, true);
        assert.equal(plan.earlyPityActive, true);
        assert.ok(plan.effectiveSurvivorChance >= 0.65, '早期遇人保底概率应 >= 0.65');
        assert.ok(plan.nodes.some((n) => n.kind === 'survivor'), `第 ${i + 1} 次探索必须保底含 survivor 节点`);
    }

    // 2) 校验 7 种 REGION_TRAITS 修饰器真实影响
    const mBeacon = computeRegionTraitModifiers(['survivor_beacon']);
    assert.equal(mBeacon.survivorChanceDelta, 0.25);
    const mMed = computeRegionTraitModifiers(['medical_cache']);
    assert.equal(mMed.lootMultByResource.medicine, 1.6);
    assert.equal(mMed.lootMultByResource.meds, 1.6);
    const mScrap = computeRegionTraitModifiers(['scrap_vein']);
    assert.equal(mScrap.lootMultByResource.scrap, 1.5);
    assert.equal(mScrap.lootMultByResource.alloy, 1.5);
    const mAmbush = computeRegionTraitModifiers(['ambush_chokepoint']);
    assert.equal(mAmbush.encounterRateDelta, 0.15);
    assert.equal(mAmbush.victoryLootMult, 1.4);
    const mAcid = computeRegionTraitModifiers(['acid_haze']);
    assert.equal(mAcid.extraStaminaCost, 10);
    assert.equal(mAcid.lootMultByResource.chemical, 1.5);
    assert.equal(mAcid.lootMultByResource.component, 1.5);
    const mTech = computeRegionTraitModifiers(['tech_relics']);
    assert.equal(mTech.firstExploreTechPoints, 15);
    const mQuiet = computeRegionTraitModifiers(['quiet_scavenge']);
    assert.equal(mQuiet.encounterRateDelta, -0.15);

    // 对比 ambush_chokepoint vs quiet_scavenge 实际遇敌率差值 = 0.30
    const baseD = { id: 'cmp_d', name: '测试区', danger: 'low', travelSlots: 1, survivorChance: 0.25, lootTable: { scrap: [2, 4] } };
    const pAmbush = planExpedition({ ...baseD, traitIds: ['ambush_chokepoint'] }, ['lead'], { day: 1, slotIndex: 0 }, 's|a');
    const pQuiet = planExpedition({ ...baseD, traitIds: ['quiet_scavenge'] }, ['lead'], { day: 1, slotIndex: 0 }, 's|a');
    assert.ok(pAmbush.effectiveEnemyChance > pQuiet.effectiveEnemyChance + 0.25);

    // 3) 出发探索 reg_test_relic_haze，验证：
    //    - 遇人节点 cha 检定失败降级为在野访客（好感 8，非 missed）
    //    - acid_haze 扣额外体精 -10
    //    - 首探完成触发 ×1.4 富矿 + tech_relics +15 科技点 + progress 50% 触发 pendingClues +1
    const dep = applyExpeditionDepart(state, config, {
        v: 1,
        op: 'expedition-depart',
        expId: 'exp_r3_1',
        leader: 'lead',
        squad: ['lead'],
        destId: relicRegion.id,
    }, { turnId: 't2', ordinal: 1 });
    assert.equal(dep.ok, true);
    const exp = dep.expedition;
    assert.ok(exp.nodes.some((n) => n.kind === 'survivor'));

    // 强制令 cha 分极低以确定性触发 survivor 检定失败（确保降级路径被验证）
    const survNodeIdx = exp.nodes.findIndex((n) => n.kind === 'survivor');
    const survNode = exp.nodes[survNodeIdx];
    const leadStaminaBefore = state.survivors.byId.lead.stamina;
    const techBefore = Number(state.tech?.researchPoints) || 0;

    let lastStep = null;
    for (let guard = 0; guard < 10 && exp.status === 'active'; guard += 1) {
        const curNode = exp.nodes[exp.currentNodeIndex];
        const act = curNode?.kind === 'enemy' ? 'breakout' : 'step';
        const stepRes = applyExpeditionQuickStep(state, config, {
            v: 1,
            op: 'expedition-quick-step',
            expeditionId: 'exp_r3_1',
            action: act,
        }, {
            turnId: 't2',
            ordinal: guard + 2,
            // 在 survivor 节点压低魅力到 1 以稳定触发检定失败分支
            getAbilityScore: (_id, stat) => (stat === 'cha' ? 1 : 12),
        });
        assert.equal(stepRes.ok, true);
        lastStep = stepRes.stepResult;
    }

    assert.equal(exp.status, 'returned');
    assert.notEqual(survNode.outcome, 'missed', '快速探索遇人失败不得再直接 missed 白跑');
    const metVisitor = state.survivors.byId[survNode.survivorId];
    assert.ok(metVisitor, '检定失败后仍必须写入在野访客');
    assert.equal(metVisitor.status, 'wild');
    if (survNode.outcome === 'contacted-cautious') {
        assert.equal(metVisitor.dims.好感, 8, '失败降级在野访客初始好感必须为 8');
    }

    // 首探 ×1.4 富矿 + tech_relics +15 + acid_haze 额外体力消耗 + 50% 线索触发
    assert.equal(exp.firstExploreBonus, true);
    assert.equal(lastStep.firstExploreBonus, true);
    assert.equal(exp.acidHazeExtraCost, 10);
    assert.ok(state.survivors.byId.lead.stamina <= leadStaminaBefore - 15, '酸雾滞留带应造成额外体力消耗');
    assert.equal(state.tech.researchPoints, techBefore + 15, 'tech_relics 首探必得 +15 科技点');
    assert.equal(state.regions.progressById[relicRegion.id].progress, 50);
    assert.equal(state.regions.progressById[relicRegion.id].exploreCount, 1);
    assert.equal(state.regions.pendingClues, 1, '首次探索跨过 50% 应触发 pendingClues +1');

    // 第二次带队探索返营：不再触发首探×1.4与科技点，但跨过 100% 再次触发 pendingClues +1
    const dep2 = applyExpeditionDepart(state, config, {
        v: 1,
        op: 'expedition-depart',
        expId: 'exp_r3_2',
        leader: 'lead',
        squad: ['lead'],
        destId: relicRegion.id,
    }, { turnId: 't3', ordinal: 1 });
    assert.equal(dep2.ok, true);
    const ret2 = applyExpeditionReturnOp(state, config, {
        v: 1,
        op: 'expedition-return',
        expId: 'exp_r3_2',
        outcome: 'returned',
    });
    assert.equal(ret2.ok, true);
    assert.equal(ret2.firstExploreBonus, false);
    assert.equal(ret2.techPointsGained, 0);
    assert.equal(state.tech.researchPoints, techBefore + 15, '二次探索不重复发放首探科技点');
    assert.equal(state.regions.progressById[relicRegion.id].progress, 100);
    assert.equal(state.regions.progressById[relicRegion.id].exploreCount, 2);
    assert.equal(state.regions.pendingClues, 2, '跨过 100% 应再次触发 pendingClues +1');

    // 外派代行结算：探索度 +35%
    const dep3 = applyExpeditionDepart(state, config, {
        v: 1,
        op: 'expedition-depart',
        expId: 'exp_r3_3',
        leader: 'm1',
        squad: ['m1'],
        destId: 'ruined-gas',
    }, { turnId: 't4', ordinal: 1 });
    assert.equal(dep3.ok, true);
    // 提升 m1 战力以确保外派成功
    if (state.survivors.byId.m1) {
        state.survivors.byId.m1.abilities = { str: 18, dex: 16, con: 16, int: 12, wis: 12, cha: 10 };
    }
    const delRes = settleSingleDelegatedExpedition(state, config, dep3.expedition);
    assert.ok(delRes);
    if (delRes.succeeded) {
        assert.equal(delRes.firstExploreBonus, true);
        assert.equal(state.regions.progressById['ruined-gas'].progress, 35);
    }
});

test('R3-CORE-4: 序章随身口粮逐回合扣减→断粮饥饿攀升扣体/扣士气与紧迫警示→建营清零', () => {
    const config = getConfig();
    const turns = [
        makeTurn('t1', null, [{
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'prologue-hunger-01',
            prologue: true,
            protagonist: { name: '沈毅', occupation: '荒原斥候' },
        }], '你在灰烬荒原中醒来，背囊里仅剩几份干粮。'),
        makeTurn('t2', 't1', [], '沿着荒废国道向北寻找水源与幸存者。', '继续沿公路搜寻'),
        makeTurn('t3', 't2', [], '穿过塌陷天桥，仍未发现合适的落脚点。', '穿过天桥'),
        makeTurn('t4', 't3', [], '夕阳西沉，你在断墙下短暂歇脚啃了份干粮。', '继续前进'),
        makeTurn('t5', 't4', [], '夜风刺骨，你吃下了背囊里最后一份随身口粮。', '寻找避风处'),
        makeTurn('t6', 't5', [], '次日清晨，胃里空空如也，必须尽快找到同伴和据点！', '强撑赶路'),
    ];

    // Turn 1（仅 start）：口粮满 4/4，饥饿 0
    const s1 = replayJournal(turns.slice(0, 1), config);
    assert.equal(s1.prologue.rations, 4);
    assert.equal(s1.prologue.hunger, 0);
    assert.equal(getPrologueHungerStatus(s1).active, true);
    assert.ok(buildSurvivalZeroLayerContextSegment(s1, config).content.includes('随身口粮：4/4 份'));
    assert.doesNotMatch(formatCampBrief(s1, config), /随身口粮|饥饿度|\[surv:/);

    // Turn 5（4 个普通回合后）：口粮归 0，饥饿 48
    const s5 = replayJournal(turns.slice(0, 5), config);
    assert.equal(s5.prologue.rations, 0);
    assert.equal(s5.prologue.hunger, 48);
    assert.equal(s5.prologue.turnsWithoutCamp, 4);
    assert.ok(s5.prologue.urgentWarning.length > 0);
    const staminaBeforeStarve = s5.survivors.byId.lead.stamina;
    const moraleBeforeStarve = s5.camp.morale;

    // Turn 6（口粮为 0 后推进）：饥饿 +28 => 76，主角体力 -10，士气 -6，带紧迫警示
    const s6 = replayJournal(turns.slice(0, 6), config);
    assert.equal(s6.prologue.rations, 0);
    assert.equal(s6.prologue.hunger, 76);
    assert.equal(s6.survivors.byId.lead.stamina, staminaBeforeStarve - 10);
    assert.equal(s6.camp.morale, moraleBeforeStarve - 6);
    assert.ok(s6.prologue.urgentWarning.includes('随身口粮已耗尽'));
    const context6 = buildSurvivalZeroLayerContextSegment(s6, config).content;
    assert.ok(context6.includes('随身口粮：0/4 份'));
    assert.ok(context6.includes('饥饿度：76%'));
    assert.ok(context6.includes(s6.prologue.urgentWarning));
    assert.doesNotMatch(formatCampBrief(s6, config), /随身口粮|饥饿度|紧迫警示|\[surv:/);

    // Turn 7：结伴 + camp-establish 正式建营 -> 清零序章饥饿紧迫态
    const turnsWithCamp = [
        ...turns,
        makeTurn('t7', 't6', [], '你在旧变电站遇到了同行机械师并决定扎营。[surv:companion|老周|退役电工|络腮胡中年汉子][surv:camp-establish|旧变电站避难所|保留备用变压器的旧变电站|背靠砖墙]', '就地扎营'),
    ];
    const s7 = replayJournal(turnsWithCamp, config);
    assert.equal(s7.camp.established, true);
    assert.equal(s7.prologue.hunger, 0);
    assert.equal(s7.prologue.urgentWarning, '');
    assert.equal(getPrologueHungerStatus(s7).active, false);
    assert.equal(s7.camp.terrainId, 'substation');
    assert.equal(s7.camp.initialTerrain.terrainId, 'substation');
    assert.ok(s7.camp.substationBonusKw >= 2, '旧变电站应赋予初始 +2 kW 供电');
    assert.ok((s7.camp.grid?.capacityKw || 0) >= 2, '电网可用千瓦应体现初始 +2 kW 供电');
});

test('R3-CORE-5: camp-establish 自动编译全部 7 大初始地形落盘且各项地形加成真实生效', () => {
    const config = getConfig();
    assert.equal(VALID_CAMP_TERRAIN_IDS.length, 7);

    const makeEstablishedState = (terrainId, campName) => {
        const st = replayJournal([
            makeTurn('t1', null, [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: `terrain-${terrainId}`,
                protagonist: { name: '营长', occupation: '拾荒木工' },
            }], '开局'),
        ], config);
        // 先标记未建营再走 camp-establish 以触发首次建营初始加成
        st.camp.established = false;
        st.camp.morale = 60;
        const estRes = applyCampEstablish(st, config, {
            campName,
            terrainId,
            forceUnlock: true,
        });
        assert.equal(estRes.ok, true);
        assert.equal(st.camp.terrainId, terrainId);
        assert.equal(st.camp.initialTerrain.terrainId, terrainId);
        assert.ok(st.camp.initialTerrain.oilArtKey);
        assert.ok(st.camp.initialTerrain.deskArtKey);
        return st;
    };

    // 1) brick_kiln: 士气 +2（建营即时 +2 & moraleBonus +2）
    const stKiln = makeEstablishedState('brick_kiln', '旧砖窖高地');
    assert.equal(stKiln.camp.morale, 62);
    assert.ok(stKiln.camp.moraleBonus >= 7, '核心火塘 +5 与旧砖窖 +2 叠加 >= 7');

    // 2) riverbank: 集水井效率/产出 +25%
    const stRiver = makeEstablishedState('riverbank', '河岸净水滩');
    stRiver.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    stRiver.camp.assignments.lead = 'lot-1a';
    recomputeCampDerived(stRiver.camp, config, { survivors: stRiver.survivors });
    const riverWellEff = stRiver.camp.lots['lot-1a'].efficiencyMult;

    const stBase = makeEstablishedState('brick_kiln', '基线对比');
    stBase.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
    stBase.camp.assignments.lead = 'lot-1a';
    recomputeCampDerived(stBase.camp, config, { survivors: stBase.survivors });
    const baseWellEff = stBase.camp.lots['lot-1a'].efficiencyMult;
    assert.ok(Math.abs(riverWellEff / baseWellEff - 1.25) < 0.03, `河岸集水井应 +25%: ${riverWellEff} vs ${baseWellEff}`);

    // 3) farmland: 菜圃效率/产出 +25%
    const stFarm = makeEstablishedState('farmland', '荒废农田谷地');
    stFarm.camp.lots['lot-1a'].building = { buildingId: 'farm', level: 1 };
    stFarm.camp.assignments.lead = 'lot-1a';
    recomputeCampDerived(stFarm.camp, config, { survivors: stFarm.survivors });
    const farmEff = stFarm.camp.lots['lot-1a'].efficiencyMult;
    stBase.camp.lots['lot-1a'].building = { buildingId: 'farm', level: 1 };
    recomputeCampDerived(stBase.camp, config, { survivors: stBase.survivors });
    const baseFarmEff = stBase.camp.lots['lot-1a'].efficiencyMult;
    assert.ok(Math.abs(farmEff / baseFarmEff - 1.25) < 0.03, `农田菜圃应 +25%: ${farmEff} vs ${baseFarmEff}`);

    // 4) scrapyard: 废铁/木材工棚产出 +25%
    const stScrap = makeEstablishedState('scrapyard', '废弃厂区废铁场');
    stScrap.camp.lots['lot-1a'].building = { buildingId: 'salvage_shed', level: 1 };
    stScrap.camp.assignments.lead = 'lot-1a';
    recomputeCampDerived(stScrap.camp, config, { survivors: stScrap.survivors });
    const scrapEff = stScrap.camp.lots['lot-1a'].efficiencyMult;
    stBase.camp.lots['lot-1a'].building = { buildingId: 'salvage_shed', level: 1 };
    recomputeCampDerived(stBase.camp, config, { survivors: stBase.survivors });
    const baseScrapEff = stBase.camp.lots['lot-1a'].efficiencyMult;
    assert.ok(Math.abs(scrapEff / baseScrapEff - 1.25) < 0.03, `废铁场拆解设施应 +25%: ${scrapEff} vs ${baseScrapEff}`);

    // 5) highway_gate: 防线 +15%
    const stGate = makeEstablishedState('highway_gate', '旧国道关口');
    stGate.camp.lots['lot-1a'].building = { buildingId: 'wall', level: 2 };
    recomputeCampDerived(stGate.camp, config, { survivors: stGate.survivors });
    stBase.camp.lots['lot-1a'].building = { buildingId: 'wall', level: 2 };
    recomputeCampDerived(stBase.camp, config, { survivors: stBase.survivors });
    assert.equal(stGate.camp.defense, Math.round(stBase.camp.defense * 1.15));

    // 6) fortress_wall: 基础防御 +10
    const stWall = makeEstablishedState('fortress_wall', '残垣堡垒');
    assert.equal(stWall.camp.defense, 10, '无围墙时残垣堡垒基础防御应为 +10');

    // 7) substation: 初始 +2 kW 供电与跨日科研 +15%
    const stSub = makeEstablishedState('substation', '旧变电站');
    assert.equal(stSub.camp.substationBonusKw, 2);
    assert.ok((stSub.camp.grid?.capacityKw || 0) >= 2);
    const settleSub = settleCampDay(stSub, config, { sessionId: 'sub-test', settledDay: 1, nextDay: 2 });
    assert.ok((settleSub.report.tech?.terrainBonusPoints || 0) > 0, '旧变电站跨日科研应获得额外点数加成');
});
