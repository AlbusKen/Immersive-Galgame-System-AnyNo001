// 《末日求生》2.0 四纪元 100 天演进与三条终局奇迹工程纯函数引擎（Phase 4）：
// 1. 4 纪元（残火求生 → 拾荒工业 → 区域联防 → 奇迹工程）实时进度与门槛评估；
// 2. 3 条 4 阶段终局「奇迹工程」：
//    - trans_province_radio（跨省复兴电台塔）：峰值电网 35→60 kW + 3 波终末联军围城；
//    - geothermal_dome（深井地热穹顶城邦）：闭合 5 区生态与深井地热 + 抗住世纪极寒冻潮；
//    - iron_expedition_train（钢铁远征列车）：重构机车 + 动力/工坊/武装 3 节车厢荒原突围；
// 3. 通关胜利结算与一键切入无尽沙盒模式（endlessMode）。
// 严禁导入 visual / host / core；全部为确定性纯函数，支持 Turn Journal 重放。

import { appendChronicleEntry } from './camp-chronicles.js';
import { ensureV2ResourcesOnCamp } from './industry-engine.js';

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

// ============================================================================
// 1. 四纪元演进定义与实时评估
// ============================================================================

export const ERA_DEFINITIONS = Object.freeze([
    {
        era: 1,
        id: 'ember_survival',
        name: '残火求生',
        daySpan: [1, 14],
        summary: '搭建火塘、净水与口粮基线，熬过开局断供与初次袭击。',
        unlockHint: '开局初始纪元',
    },
    {
        era: 2,
        id: 'scavenger_industry',
        name: '拾荒工业',
        daySpan: [12, 34],
        summary: '点亮稳定电网（≥10kW）并拓展 ≥2 个功能分区，迈入炼钢与自动化工单时代。',
        unlockHint: '通电 ≥ 10 kW 且解锁 ≥ 2 个分区（或推进至第 12 天）',
    },
    {
        era: 3,
        id: 'regional_defense',
        name: '区域联防',
        daySpan: [32, 65],
        summary: '确立营地思潮或建成工坊/电台，构建炮台防线、外围据点与区域商路。',
        unlockHint: '到达第 32 天且确立思潮/建成工坊或电台（或第 38 天自然迈入）',
    },
    {
        era: 4,
        id: 'miracle_engineering',
        name: '奇迹工程',
        daySpan: [65, 100],
        summary: '抵御中期大考并选定终局奇迹工程蓝图，倾全营之力冲刺百日胜利。',
        unlockHint: '抵御中期大考且选定奇迹工程蓝图（或推进至第 65 天）',
    },
]);

export const ERA_BY_NUMBER = Object.freeze(Object.fromEntries(ERA_DEFINITIONS.map((e) => [e.era, e])));

export function resolveEraDefs(config) {
    if (!config?.eras?.length) return ERA_DEFINITIONS;
    return ERA_DEFINITIONS.map((base) => {
        const era = config.eras.find((e) => e.era === base.era || e.id === base.id);
        return era ? { ...base, ...era, era: base.era } : base;
    });
}

function countUnlockedZones(state, overrideCount = null) {
    if (overrideCount !== null && overrideCount !== undefined && Number.isFinite(Number(overrideCount))) {
        return Math.max(1, Math.floor(Number(overrideCount)));
    }
    const camp = state?.camp;
    if (Array.isArray(camp?.unlockedZones) && camp.unlockedZones.length > 0) {
        return camp.unlockedZones.length;
    }
    const biomes = new Set();
    for (const lot of Object.values(camp?.lots || {})) {
        if (lot?.biome && lot.unlocked !== false) biomes.add(lot.biome);
    }
    return Math.max(1, biomes.size);
}

function hasWorkshopOrRadioFacility(camp) {
    for (const lot of Object.values(camp?.lots || {})) {
        const bId = lot?.building?.buildingId;
        if (bId === 'workshop' || bId === 'radio' || bId === 'radar_station' || bId === 'machine_shop' || bId === 'design_studio') {
            return true;
        }
    }
    return false;
}

function hasEstablishedZeitgeist(state) {
    if (state?.zeitgeist || state?.camp?.zeitgeist || state?.tech?.zeitgeist) return true;
    if ((state?.council?.resolvedHistory?.length || 0) >= 1) return true;
    return false;
}

function hasClearedMidgameCrisis(state) {
    if (state?.midgameCrisisCleared === true) return true;
    if ((Number(state?.camp?.raidsDefended) || 0) >= 2) return true;
    if ((Number(state?.threat?.defendedCount) || 0) >= 2) return true;
    return false;
}

export function evaluateEraProgression(state, options = {}) {
    const day = Math.max(1, Math.floor(Number(options.day ?? state?.clock?.day) || 1));
    const capacityKw = round2(
        Number(options.gridReport?.capacityKw ?? state?.camp?.grid?.capacityKw ?? 0) || 0,
    );
    const unlockedZones = countUnlockedZones(state, options.unlockedZones);
    const hasWorkshopOrRadio = hasWorkshopOrRadioFacility(state?.camp);
    const zeitgeistReady = hasEstablishedZeitgeist(state);
    const midgameCleared = hasClearedMidgameCrisis(state);
    const megaprojectSelected = Boolean(state?.megaproject?.selectedId);

    const eras = resolveEraDefs(options.config);
    const { minPowerKw = 10, minUnlockedZones = 2 } = eras[1];
    const industryDay = eras[1].daySpan[0];
    const defenseDay = eras[2].daySpan[0];
    const miracleDay = eras[3].daySpan[0];
    // 联防窗口开始 6 天后自然晋升（默认第 32 → 38 天）。
    const era2Met = (capacityKw >= minPowerKw && unlockedZones >= minUnlockedZones) || day >= industryDay;
    const era3Met = era2Met && ((day >= defenseDay && (zeitgeistReady || hasWorkshopOrRadio)) || day >= defenseDay + 6);
    const era4Met = era3Met && ((midgameCleared && megaprojectSelected) || day >= miracleDay);

    const computedEra = era4Met ? 4 : (era3Met ? 3 : (era2Met ? 2 : 1));
    const priorEra = clamp(Math.floor(Number(state?.era) || 1), 1, 4);
    const currentEra = Math.max(priorEra, computedEra);
    const eraDef = eras[currentEra - 1];
    const nextEraDef = eras[currentEra] || null;

    let progressPct = 100;
    const unmetRequirements = [];

    if (currentEra === 1) {
        const kwRatio = minPowerKw ? clamp(capacityKw / minPowerKw, 0, 1) : 1;
        const zoneRatio = minUnlockedZones ? clamp(unlockedZones / minUnlockedZones, 0, 1) : 1;
        const dayRatio = clamp(day / industryDay, 0, 1);
        progressPct = Math.round(Math.max((kwRatio + zoneRatio) * 50, dayRatio * 100));
        if (capacityKw < minPowerKw) unmetRequirements.push(`电网出力达到 ${minPowerKw} kW（当前 ${capacityKw} kW）`);
        if (unlockedZones < minUnlockedZones) unmetRequirements.push(`解锁至少 ${minUnlockedZones} 个营地分区（当前 ${unlockedZones} 个）`);
        if (day < industryDay) unmetRequirements.push(`或生存至第 ${industryDay} 天（当前第 ${day} 天）`);
    } else if (currentEra === 2) {
        const dayRatio = clamp((day - industryDay) / Math.max(1, defenseDay - industryDay), 0, 1);
        const structScore = (zeitgeistReady || hasWorkshopOrRadio) ? 1 : 0;
        progressPct = Math.round(clamp(dayRatio * 65 + structScore * 35, 0, 99));
        if (day < defenseDay) unmetRequirements.push(`生存至第 ${defenseDay} 天（当前第 ${day} 天）`);
        if (!zeitgeistReady && !hasWorkshopOrRadio) {
            unmetRequirements.push('确立营地思潮或建成工坊/电台设施');
        }
    } else if (currentEra === 3) {
        const dayRatio = clamp((day - defenseDay) / Math.max(1, miracleDay - defenseDay), 0, 1);
        const gateScore = (midgameCleared ? 0.5 : 0) + (megaprojectSelected ? 0.5 : 0);
        progressPct = Math.round(clamp(Math.max(dayRatio * 100, gateScore * 90), 0, 99));
        if (!midgameCleared) unmetRequirements.push('抵御中期联军/袭营大考');
        if (!megaprojectSelected) unmetRequirements.push('选定一项终局奇迹工程蓝图');
        if (day < miracleDay) unmetRequirements.push(`或生存至第 ${miracleDay} 天（当前第 ${day} 天）`);
    } else {
        // Era 4 进度反映奇迹工程 4 阶段总体完工度
        const mp = state?.megaproject;
        if (mp && mp.status === 'completed') {
            progressPct = 100;
        } else if (mp && Array.isArray(mp.stages) && mp.stages.length > 0) {
            const totalUnits = mp.stages.length;
            let doneUnits = 0;
            for (const st of mp.stages) {
                if (st.completed) doneUnits += 1;
                else {
                    const buildRatio = st.buildDays > 0 ? clamp((Number(st.buildProgressDays) || 0) / st.buildDays, 0, 1) : 0;
                    doneUnits += (st.costSatisfied ? 0.35 : 0) + buildRatio * 0.65;
                }
            }
            progressPct = Math.round(clamp((doneUnits / totalUnits) * 100, 0, 99));
        } else {
            progressPct = 10;
            unmetRequirements.push('选择并启动一项终局奇迹工程');
        }
    }

    return {
        currentEra,
        eraDef,
        progressPct,
        nextEra: nextEraDef ? nextEraDef.era : null,
        nextEraDef,
        unmetRequirements,
        milestones: {
            day,
            capacityKw,
            unlockedZones,
            hasWorkshopOrRadio,
            zeitgeistReady,
            midgameCleared,
            megaprojectSelected,
        },
    };
}

// ============================================================================
// 2. 三条 4 阶段终局「奇迹工程」目录
// ============================================================================

export const MEGAPROJECT_CATALOG = Object.freeze([
    {
        id: 'trans_province_radio',
        name: '跨省复兴电台塔',
        shortTag: '峰值电网 35→60 kW · 3 波联军围城',
        victoryTitle: '复兴电波响彻废土',
        victorySummary: '跨省复兴电台塔满功率点火，清晰坐标与物资协议传遍三省，幸存者聚落网络在废土重生。',
        description: '耗费高阶精炼钢材、精密零件与旧世能源核构筑百米发射阵列，顶住峰值供电压力与三波终末联军围城。',
        stages: [
            {
                id: 'radio_s1_foundation',
                name: '阶段一·防雷塔基与地网铺设',
                cost: { alloy: 14, component: 6, scrap: 20 },
                buildDays: 4,
                minPowerKw: 20,
                crisis: null,
            },
            {
                id: 'radio_s2_mast',
                name: '阶段二·高功率发射塔架吊装',
                cost: { alloy: 20, component: 12, fuel: 10 },
                buildDays: 5,
                minPowerKw: 35,
                crisis: {
                    id: 'radio_siege_wave_1',
                    kind: 'siege_wave',
                    wave: 1,
                    title: '终末联军先遣侦察团围城',
                    threatPower: 45,
                    description: '电台试播信号暴露营地坐标，敌对联军先遣火力车队逼近外围防线。',
                },
            },
            {
                id: 'radio_s3_amplifier',
                name: '阶段三·能源核谐振功放阵列',
                cost: { alloy: 24, component: 16, core_cell: 2 },
                buildDays: 6,
                minPowerKw: 48,
                crisis: {
                    id: 'radio_siege_wave_2',
                    kind: 'siege_wave',
                    wave: 2,
                    title: '终末联军主力攻城波',
                    threatPower: 75,
                    description: '掠夺者联军调集重装破城车与燃烧弹小队猛攻营地防线。',
                },
            },
            {
                id: 'radio_s4_broadcast',
                name: '阶段四·全频段跨省复兴广播点火',
                cost: { alloy: 26, component: 20, core_cell: 3, fuel: 16 },
                buildDays: 6,
                minPowerKw: 60,
                crisis: {
                    id: 'radio_siege_wave_3',
                    kind: 'siege_wave',
                    wave: 3,
                    title: '终末联军决战总攻',
                    threatPower: 105,
                    description: '发射塔进入最后充能倒计时，终末联军倾巢而出企图摧毁电台！',
                },
            },
        ],
    },
    {
        id: 'geothermal_dome',
        name: '深井地热穹顶城邦',
        shortTag: '闭合 5 区地热生态 · 抗住世纪极寒',
        victoryTitle: '地热穹顶永恒灯火',
        victorySummary: '五区地热管网与透明生态穹顶彻底合拢，世纪极寒再也无法撼动这座永不熄火的地下与地上共生城邦。',
        description: '钻探深井地热并串联 5 个营地分区生态循环，构筑抵御世纪极寒冻潮的恒温穹顶城邦。',
        stages: [
            {
                id: 'dome_s1_borehole',
                name: '阶段一·深井地热勘探钻孔',
                cost: { alloy: 14, component: 8, fuel: 12 },
                buildDays: 4,
                minHeatCoverage: 0.5,
                minUnlockedZones: 3,
                crisis: null,
            },
            {
                id: 'dome_s2_thermal_loop',
                name: '阶段二·跨区地热蒸汽管网闭合',
                cost: { alloy: 22, component: 12, wood: 24 },
                buildDays: 5,
                minHeatCoverage: 0.7,
                minUnlockedZones: 4,
                crisis: {
                    id: 'dome_freeze_trial_1',
                    kind: 'century_freeze',
                    wave: 1,
                    title: '世纪极寒前锋寒流',
                    ambientDrop: -15,
                    description: '寒潮提前南下，气温骤降 15°C，考验跨区供暖管网承压极限。',
                },
            },
            {
                id: 'dome_s3_eco_frame',
                name: '阶段三·五区生态穹顶钢架合龙',
                cost: { alloy: 26, component: 16, core_cell: 2, water: 20 },
                buildDays: 6,
                minHeatCoverage: 0.85,
                minUnlockedZones: 5,
                crisis: {
                    id: 'dome_freeze_trial_2',
                    kind: 'century_freeze',
                    wave: 2,
                    title: '白昼冰封暴雪',
                    ambientDrop: -25,
                    description: '暴雪遮蔽天空，太阳光热归零，必须维持 85% 以上热网覆盖保住农田与宿区。',
                },
            },
            {
                id: 'dome_s4_closure',
                name: '阶段四·生态自循环穹顶终极封顶',
                cost: { alloy: 28, component: 18, core_cell: 3, chemical: 10 },
                buildDays: 6,
                minHeatCoverage: 0.9,
                minUnlockedZones: 5,
                crisis: {
                    id: 'dome_freeze_trial_3',
                    kind: 'century_freeze',
                    wave: 3,
                    title: '世纪极寒终极冻潮',
                    ambientDrop: -35,
                    description: '百年一遇的绝对寒流席卷荒原，熬过最终考验即宣告地热城邦落成！',
                },
            },
        ],
    },
    {
        id: 'iron_expedition_train',
        name: '钢铁远征列车',
        shortTag: '机车 + 动力/工坊/武装三节车厢突围',
        victoryTitle: '钢铁巨龙驶向黎明',
        victorySummary: '重型钢铁远征列车拉响汽笛冲破封锁线，满载全营幸存者与工业火种驶向沿海宜居绿洲。',
        description: '修复旧世重型机车并依次打造动力补给、移动工坊与武装突击三节车厢，带全营突围迁徙。',
        stages: [
            {
                id: 'train_s1_locomotive',
                name: '阶段一·重型牵引机车大修重构',
                cost: { alloy: 16, component: 10, scrap: 24 },
                buildDays: 4,
                minPowerKw: 15,
                crisis: null,
            },
            {
                id: 'train_s2_power_car',
                name: '阶段二·动力与燃料补给车厢',
                cost: { alloy: 20, component: 12, fuel: 20, core_cell: 1 },
                buildDays: 5,
                minPowerKw: 25,
                crisis: {
                    id: 'train_breakout_1',
                    kind: 'breakout_encounter',
                    wave: 1,
                    title: '废铁帮铁路劫车伏击',
                    threatPower: 50,
                    description: '试车途中遭遇废铁帮路障伏击，必须保住动力车厢完好。',
                },
            },
            {
                id: 'train_s3_workshop_car',
                name: '阶段三·移动工坊与医疗车厢',
                cost: { alloy: 22, component: 16, medicine: 8, chemical: 8 },
                buildDays: 6,
                minPowerKw: 30,
                crisis: {
                    id: 'train_breakout_2',
                    kind: 'breakout_encounter',
                    wave: 2,
                    title: '断桥封锁线强行突围战',
                    threatPower: 80,
                    description: '沿线军阀试图扣押远征列车，必须在护航战中强行打通桥梁通道。',
                },
            },
            {
                id: 'train_s4_armored_car',
                name: '阶段四·武装突击车头与全员登车',
                cost: { alloy: 28, component: 20, core_cell: 3, fuel: 24 },
                buildDays: 6,
                minPowerKw: 35,
                crisis: {
                    id: 'train_breakout_3',
                    kind: 'breakout_encounter',
                    wave: 3,
                    title: '荒原巨兽与终极突围',
                    threatPower: 110,
                    description: '全员登车发车前夕迎来荒原最终阻截，撞碎防线即驶向新世界！',
                },
            },
        ],
    },
]);

export const MEGAPROJECT_IDS = Object.freeze(MEGAPROJECT_CATALOG.map((m) => m.id));
export const MEGAPROJECT_BY_ID = Object.freeze(Object.fromEntries(MEGAPROJECT_CATALOG.map((m) => [m.id, m])));

export function resolveMegaprojectCatalog(config) {
    if (!config?.megaprojects?.length) return MEGAPROJECT_CATALOG;
    return MEGAPROJECT_CATALOG.map((base) => {
        const project = config.megaprojects.find((m) => m.id === base.id);
        if (!project) return base;
        if (!Array.isArray(project.stages)) return { ...base, ...project, stages: base.stages };
        const stages = base.stages.map((stage, index) => {
            const override = project.stages.find((s, i) => s.id ? s.id === stage.id : i === index);
            if (!override) return stage;
            const merged = { ...stage, ...override };
            // 卡内危机通常省略 description；显式 null 则取消该阶段危机。
            if (override.crisis) merged.crisis = { ...stage.crisis, ...override.crisis };
            return merged;
        });
        return { ...base, ...project, stages };
    });
}

export function getMegaprojectDef(megaprojectId, config = null) {
    const key = String(megaprojectId || '').trim();
    return resolveMegaprojectCatalog(config).find((m) => m.id === key) || null;
}

// ============================================================================
// 3. 奇迹工程纯函数状态机
// ============================================================================

export function createInitialMegaprojectState() {
    return {
        selectedId: null,
        status: 'idle', // 'idle' | 'in_progress' | 'completed'
        currentStageIndex: 0,
        stages: [],
        triggeredCrises: [],
        completedDay: null,
        victoryEnding: null,
        endlessMode: false,
        endlessEnteredDay: null,
    };
}

function ensureMegaprojectState(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state.megaproject || typeof state.megaproject !== 'object') {
        state.megaproject = createInitialMegaprojectState();
    }
    return state.megaproject;
}

function resolveCampResKey(camp, key) {
    if (key === 'medicine') {
        if (camp?.resources && Object.prototype.hasOwnProperty.call(camp.resources, 'medicine')) return 'medicine';
        if (camp?.resources && Object.prototype.hasOwnProperty.call(camp.resources, 'meds')) return 'meds';
    }
    return key;
}

export function applyMegaprojectSelectOp(state, op = {}, config = null) {
    if (!state || typeof state !== 'object') {
        return { ok: false, reason: 'invalid-state' };
    }
    const mp = ensureMegaprojectState(state);
    const megaprojectId = String(op.megaprojectId || op.id || '').trim();
    const def = getMegaprojectDef(megaprojectId, config);
    if (!def) {
        return { ok: false, reason: 'megaproject-unknown', megaprojectId };
    }
    if (mp.status === 'in_progress' && mp.selectedId && (mp.selectedId === megaprojectId || !op.allowSwitch)) {
        return { ok: false, reason: 'megaproject-already-selected', selectedId: mp.selectedId };
    }
    if (mp.status === 'completed' && !mp.endlessMode) {
        return { ok: false, reason: 'megaproject-already-completed', selectedId: mp.selectedId };
    }

    mp.selectedId = def.id;
    mp.status = 'in_progress';
    mp.currentStageIndex = 0;
    mp.completedDay = null;
    mp.victoryEnding = null;
    mp.triggeredCrises = [];
    mp.stages = def.stages.map((st, idx) => ({
        stageIndex: idx,
        id: st.id,
        name: st.name,
        requiredCost: { ...st.cost },
        contributed: Object.fromEntries(Object.keys(st.cost).map((k) => [k, 0])),
        costSatisfied: Object.values(st.cost).every((amount) => amount === 0),
        buildDays: st.buildDays,
        buildProgressDays: 0,
        completed: false,
        completedDay: null,
        crisisTriggered: false,
        crisisCleared: !st.crisis,
        crisisId: st.crisis ? st.crisis.id : null,
    }));

    const day = Number(state.clock?.day) || 1;
    appendChronicleEntry(state, {
        id: `chr_mega_select_${def.id}_d${day}`,
        kind: 'event',
        day,
        title: `第${day}天·立项终局奇迹「${def.name}」`,
        overview: `营地正式选定终局奇迹工程「${def.name}」（${def.shortTag}）。`,
        details: def.description,
        impact: '进入奇迹工程建设阶段（共 4 阶段）',
        participants: [],
        location: state.camp?.name || '据点',
        outcome: 'megaproject_selected',
        tags: ['奇迹工程', def.id],
    });

    return { ok: true, megaprojectId: def.id, def, megaproject: mp };
}

export function applyMegaprojectContributeOp(state, config = null, op = {}) {
    if (!state?.camp || typeof state !== 'object') {
        return { ok: false, reason: 'invalid-state' };
    }
    const mp = ensureMegaprojectState(state);
    if (mp.status !== 'in_progress' || !mp.selectedId) {
        return { ok: false, reason: 'megaproject-not-active' };
    }
    const megaprojectId = String(op.megaprojectId || mp.selectedId).trim();
    if (megaprojectId !== mp.selectedId) {
        return { ok: false, reason: 'megaproject-id-mismatch', expected: mp.selectedId, got: megaprojectId };
    }
    const stageIndex = Number.isInteger(op.stageIndex) ? op.stageIndex : mp.currentStageIndex;
    if (stageIndex < 0 || stageIndex >= mp.stages.length) {
        return { ok: false, reason: 'megaproject-stage-invalid', stageIndex };
    }
    if (stageIndex > mp.currentStageIndex) {
        return { ok: false, reason: 'megaproject-stage-locked', currentStageIndex: mp.currentStageIndex };
    }
    const stage = mp.stages[stageIndex];
    if (stage.completed) {
        return { ok: false, reason: 'megaproject-stage-already-completed', stageIndex };
    }

    ensureV2ResourcesOnCamp(state.camp);
    const campRes = state.camp.resources;
    const requested = op.resources && typeof op.resources === 'object' ? op.resources : null;
    const contributedNow = {};
    let totalAdded = 0;

    const requiredCost = config?.megaprojects?.length
        ? getMegaprojectDef(megaprojectId, config)?.stages[stageIndex]?.cost ?? stage.requiredCost
        : stage.requiredCost;
    for (const [reqKey, reqTotal] of Object.entries(requiredCost)) {
        const already = Number(stage.contributed[reqKey]) || 0;
        const remainingNeed = Math.max(0, round2(reqTotal - already));
        if (remainingNeed <= 0) continue;

        const campKey = resolveCampResKey(state.camp, reqKey);
        const available = Math.max(0, Number(campRes[campKey]) || 0);
        if (available <= 0) continue;

        let want = remainingNeed;
        if (requested) {
            const reqAmt = Number(requested[reqKey] ?? requested[campKey] ?? 0);
            if (!Number.isFinite(reqAmt) || reqAmt <= 0) continue;
            want = Math.min(remainingNeed, reqAmt);
        }
        const actual = round2(Math.min(want, available));
        if (actual <= 0) continue;

        campRes[campKey] = Math.max(0, round2(available - actual));
        stage.contributed[reqKey] = round2(already + actual);
        contributedNow[reqKey] = actual;
        totalAdded = round2(totalAdded + actual);
    }

    const remainingCost = {};
    let allMet = true;
    for (const [reqKey, reqTotal] of Object.entries(requiredCost)) {
        const rem = Math.max(0, round2(reqTotal - (Number(stage.contributed[reqKey]) || 0)));
        if (rem > 1e-6) {
            remainingCost[reqKey] = rem;
            allMet = false;
        }
    }
    stage.costSatisfied = allMet;

    if (totalAdded <= 0 && !allMet) {
        return {
            ok: false,
            reason: 'insufficient-resources',
            stageIndex,
            remainingCost,
        };
    }

    return {
        ok: true,
        megaprojectId: mp.selectedId,
        stageIndex,
        contributedNow,
        remainingCost,
        costSatisfied: stage.costSatisfied,
    };
}

export function resolveMegaprojectCrisisOp(state, { crisisId, outcome = 'victory' } = {}) {
    const mp = ensureMegaprojectState(state);
    if (!mp || !mp.selectedId) return { ok: false, reason: 'megaproject-not-active' };
    const stage = mp.stages.find((s) => s.crisisId && (!crisisId || s.crisisId === crisisId) && s.crisisTriggered && !s.crisisCleared);
    if (!stage) {
        return { ok: false, reason: 'megaproject-crisis-not-found', crisisId };
    }
    if (outcome === 'victory' || outcome === 'survived' || outcome === 'cleared') {
        stage.crisisCleared = true;
        const record = mp.triggeredCrises.find((c) => c.id === stage.crisisId);
        if (record) {
            record.cleared = true;
            record.clearedDay = Number(state.clock?.day) || 1;
        }
        return { ok: true, crisisId: stage.crisisId, stageIndex: stage.stageIndex, cleared: true };
    }
    // 失利会回退部分本阶段施工进度，但不会永久死锁
    stage.buildProgressDays = Math.max(0, round2(stage.buildProgressDays - 2));
    return { ok: true, crisisId: stage.crisisId, stageIndex: stage.stageIndex, cleared: false, setbackDays: 2 };
}

export function settleMegaprojectDaily(state, config = null, ctx = {}) {
    if (!state || typeof state !== 'object') {
        return { ok: false, reason: 'invalid-state' };
    }
    const day = Math.max(1, Math.floor(Number(ctx.day ?? state.clock?.day) || 1));
    const mp = ensureMegaprojectState(state);
    const gridReport = ctx.gridReport || state.camp?.grid || {};
    const thermalReport = ctx.thermalReport || state.camp?.thermal || {};
    const unlockedZones = countUnlockedZones(state, ctx.unlockedZones);

    const eraReport = evaluateEraProgression(state, { config, day, gridReport, unlockedZones });
    state.era = eraReport.currentEra;

    if (mp.status !== 'in_progress' || !mp.selectedId) {
        return {
            ok: true,
            status: mp.status,
            progressed: false,
            stalledReason: mp.status === 'completed' ? null : 'not_selected',
            stageCompleted: null,
            triggeredCrisis: null,
            victoryTriggered: false,
            victoryEnding: mp.victoryEnding,
            eraReport,
        };
    }

    const def = getMegaprojectDef(mp.selectedId, config);
    const stage = mp.stages[mp.currentStageIndex];
    const stageDef = def?.stages?.[mp.currentStageIndex];
    if (!def || !stage || !stageDef) {
        return { ok: false, reason: 'megaproject-corrupt-stage', eraReport };
    }

    // 校验物料是否备齐
    if (!stage.costSatisfied) {
        return {
            ok: true,
            status: mp.status,
            progressed: false,
            stalledReason: 'awaiting_materials',
            stageIndex: stage.stageIndex,
            stageCompleted: null,
            triggeredCrisis: null,
            victoryTriggered: false,
            victoryEnding: null,
            eraReport,
        };
    }

    // 校验硬性工程前置条件（电网峰值 / 热网覆盖率 / 解锁分区数）
    const capacityKw = Number(gridReport.capacityKw) || 0;
    const gridOverloaded = gridReport.overloaded === true;
    const heatCoverage = Number(thermalReport.coverageRatio ?? thermalReport.coverage ?? 1);

    if (stageDef.minPowerKw && (capacityKw + 1e-9 < stageDef.minPowerKw || gridOverloaded)) {
        return {
            ok: true,
            status: mp.status,
            progressed: false,
            stalledReason: gridOverloaded ? 'power_grid_overloaded' : 'insufficient_power_kw',
            requiredPowerKw: stageDef.minPowerKw,
            currentPowerKw: capacityKw,
            stageIndex: stage.stageIndex,
            stageCompleted: null,
            triggeredCrisis: null,
            victoryTriggered: false,
            victoryEnding: null,
            eraReport,
        };
    }

    if (stageDef.minHeatCoverage && heatCoverage + 1e-9 < stageDef.minHeatCoverage) {
        return {
            ok: true,
            status: mp.status,
            progressed: false,
            stalledReason: 'insufficient_heat_coverage',
            requiredHeatCoverage: stageDef.minHeatCoverage,
            currentHeatCoverage: heatCoverage,
            stageIndex: stage.stageIndex,
            stageCompleted: null,
            triggeredCrisis: null,
            victoryTriggered: false,
            victoryEnding: null,
            eraReport,
        };
    }

    if (stageDef.minUnlockedZones && unlockedZones < stageDef.minUnlockedZones) {
        return {
            ok: true,
            status: mp.status,
            progressed: false,
            stalledReason: 'insufficient_unlocked_zones',
            requiredUnlockedZones: stageDef.minUnlockedZones,
            currentUnlockedZones: unlockedZones,
            stageIndex: stage.stageIndex,
            stageCompleted: null,
            triggeredCrisis: null,
            victoryTriggered: false,
            victoryEnding: null,
            eraReport,
        };
    }

    // 推进施工进度
    const dailyRate = clamp(Number(ctx.workerBonus) || 1, 0.5, 2.5);
    stage.buildProgressDays = round2(Math.min(stage.buildDays, stage.buildProgressDays + dailyRate));

    // 检查是否触发阶段危机（达到 50% 施工进度触发 1 次）
    let triggeredCrisis = null;
    if (stageDef.crisis && !stage.crisisTriggered && stage.buildProgressDays >= stage.buildDays * 0.5) {
        stage.crisisTriggered = true;
        triggeredCrisis = {
            ...stageDef.crisis,
            megaprojectId: def.id,
            stageIndex: stage.stageIndex,
            day,
            cleared: false,
        };
        mp.triggeredCrises.push(triggeredCrisis);
        const MEGA_CRISIS_KIND_LABEL = {
            raid: '敌袭冲击',
            siege: '围城总攻',
            weather: '极端天灾',
            sabotage: '内部破坏',
            power: '电网过载',
            collapse: '结构险情',
        };
        appendChronicleEntry(state, {
            id: `chr_mega_crisis_${stageDef.crisis.id}_d${day}`,
            kind: 'raid',
            day,
            title: `第${day}天·奇迹危机「${stageDef.crisis.title}」`,
            overview: `推进「${stage.name}」时触发终局考验：${stageDef.crisis.title}。`,
            details: stageDef.crisis.description,
            impact: `第 ${stageDef.crisis.wave} 波终局危机已激活`,
            participants: [],
            location: state.camp?.name || '据点',
            outcome: 'crisis_triggered',
            tags: ['奇迹工程', '终局危机', MEGA_CRISIS_KIND_LABEL[stageDef.crisis.kind] || stageDef.crisis.kind],
        });
    }

    if (ctx.autoResolveCrisis === true && stage.crisisTriggered && !stage.crisisCleared) {
        resolveMegaprojectCrisisOp(state, { crisisId: stage.crisisId, outcome: 'victory' });
    }

    // 检查阶段完工
    let stageCompleted = null;
    let victoryTriggered = false;
    const requireCrisisClear = ctx.requireCrisisClear !== false;

    if (stage.buildProgressDays + 1e-6 >= stage.buildDays) {
        if (!requireCrisisClear || stage.crisisCleared) {
            stage.completed = true;
            stage.completedDay = day;
            stageCompleted = {
                stageIndex: stage.stageIndex,
                id: stage.id,
                name: stage.name,
                day,
            };

            appendChronicleEntry(state, {
                id: `chr_mega_stage_${stage.id}_d${day}`,
                kind: 'event',
                day,
                title: `第${day}天·奇迹阶段竣工「${stage.name}」`,
                overview: `「${def.name}」已完成 ${stage.name}。`,
                details: `阶段耗时 ${stage.buildDays} 天，已全部验收达标。`,
                impact: stage.stageIndex < mp.stages.length - 1 ? `解锁第 ${stage.stageIndex + 2} 阶段` : '全部四阶段圆满合龙！',
                participants: [],
                location: state.camp?.name || '据点',
                outcome: 'stage_completed',
                tags: ['奇迹工程', def.id],
            });

            if (stage.stageIndex + 1 < mp.stages.length) {
                mp.currentStageIndex = stage.stageIndex + 1;
            } else {
                // Stage 4 圆满竣工 → 达成终局胜利！
                mp.status = 'completed';
                mp.completedDay = day;
                mp.victoryEnding = {
                    megaprojectId: def.id,
                    name: def.name,
                    title: def.victoryTitle,
                    summary: def.victorySummary,
                    completedDay: day,
                    era: 4,
                    crisesSurvived: mp.triggeredCrises.length,
                };
                state.gameVictory = { ...mp.victoryEnding };
                victoryTriggered = true;

                appendChronicleEntry(state, {
                    id: `chr_mega_victory_${def.id}_d${day}`,
                    kind: 'event',
                    day,
                    title: `第${day}天·终局奇迹达成「${def.victoryTitle}」`,
                    overview: def.victorySummary,
                    details: `历时 ${day} 天，营地成功建成「${def.name}」并顶住全部 ${mp.triggeredCrises.length} 轮终局考验。`,
                    impact: '达成废土终局胜利，可随时切换无尽沙盒模式继续建设！',
                    participants: [],
                    location: state.camp?.name || '据点',
                    outcome: 'victory',
                    tags: ['奇迹工程', '终局胜利', def.id],
                });
            }
        } else {
            return {
                ok: true,
                status: mp.status,
                progressed: true,
                stalledReason: 'awaiting_crisis_resolution',
                stageIndex: stage.stageIndex,
                stageCompleted: null,
                triggeredCrisis,
                victoryTriggered: false,
                victoryEnding: null,
                eraReport,
            };
        }
    }

    const updatedEraReport = evaluateEraProgression(state, { config, day, gridReport, unlockedZones });
    state.era = updatedEraReport.currentEra;

    return {
        ok: true,
        status: mp.status,
        progressed: true,
        stalledReason: null,
        stageIndex: stage.stageIndex,
        stageProgressDays: stage.buildProgressDays,
        stageBuildDays: stage.buildDays,
        stageCompleted,
        triggeredCrisis,
        victoryTriggered,
        victoryEnding: mp.victoryEnding,
        eraReport: updatedEraReport,
    };
}

export function applyEndlessModeToggleOp(state, op = {}) {
    if (!state || typeof state !== 'object') {
        return { ok: false, reason: 'invalid-state' };
    }
    const mp = ensureMegaprojectState(state);
    const enabled = op.enabled !== undefined ? Boolean(op.enabled) : !mp.endlessMode;

    if (enabled && mp.status !== 'completed' && !op.force) {
        return {
            ok: false,
            reason: 'victory-required-for-endless',
            message: '需先完成一项终局奇迹工程后再切入无尽沙盒模式',
        };
    }

    const day = Number(state.clock?.day) || 1;
    mp.endlessMode = enabled;
    if (enabled && !mp.endlessEnteredDay) {
        mp.endlessEnteredDay = day;
    }
    state.endlessMode = enabled;

    appendChronicleEntry(state, {
        id: `chr_endless_${enabled ? 'on' : 'off'}_d${day}`,
        kind: 'note',
        day,
        title: `第${day}天·${enabled ? '开启无尽沙盒模式' : '退出无尽沙盒模式'}`,
        overview: enabled
            ? '奇迹建成后全营选择继续拓展废土家园，进入无尽自由建设模式。'
            : '暂停无尽沙盒模式。',
        details: mp.victoryEnding ? `已达成结局：${mp.victoryEnding.title}` : '',
        impact: enabled ? 'endlessMode = true' : 'endlessMode = false',
        participants: [],
        location: state.camp?.name || '据点',
        outcome: enabled ? 'endless_enabled' : 'endless_disabled',
        tags: ['无尽沙盒', '奇迹工程'],
    });

    return {
        ok: true,
        endlessMode: mp.endlessMode,
        endlessEnteredDay: mp.endlessEnteredDay,
        victoryEnding: mp.victoryEnding,
    };
}
