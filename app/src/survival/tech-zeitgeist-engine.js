// 生存版 2.0 混合动态科技树 + AI 衍生分支节点 + 三大互斥营地思潮引擎（纯函数，0ms）：
// - 严禁导入 visual / host / core；
// - 4 轨 24 项固定时代骨干科技（工程能源 / 生存生态 / 军工反制 / 社会通讯），保障长局核心进度骨架；
// - 支持挂载 Phase 2A 编译出的 custom_tech 作为 AI 衍生分支节点并纳入研发队列；
// - 纪元 II+ 支持从 3 条互斥思潮路线（重工铁幕派 / 绿洲共生派 / 流浪战团派）中三选一并永久锁定。

export const TECH_TRACKS = Object.freeze(['engineering', 'ecology', 'military', 'society']);

export const TECH_TRACK_LABELS = Object.freeze({
    engineering: '工程能源',
    ecology: '生存生态',
    military: '军工反制',
    society: '社会通讯',
});

// 4 轨 24 项固定时代骨干科技（每轨 6 项，跨 Era 1 -> Era 4）
export const BACKBONE_TECH_TREE = Object.freeze([
    // ==================== 一、工程能源（6 项） ====================
    Object.freeze({
        id: 'eng_manual_salvage',
        track: 'engineering',
        tier: 1,
        era: 1,
        name: '手工拆解',
        description: '规范化拆解旧世金属构件，提升废铁回收率并解锁基础工坊改造。',
        cost: 25,
        prereqs: Object.freeze([]),
        effects: Object.freeze({ salvageYieldBonus: 0.15, unlocks: ['salvage_bench'] }),
    }),
    Object.freeze({
        id: 'eng_dc_microgrid',
        track: 'engineering',
        tier: 2,
        era: 1,
        name: '直流微电网',
        description: '架设低损直流配电母线与蓄电池组，解锁营地实时电网与单设施断电调度。',
        cost: 40,
        prereqs: Object.freeze(['eng_manual_salvage']),
        effects: Object.freeze({ gridCapBonusKw: 8, batteryCapBonus: 20, unlocks: ['dc_grid'] }),
    }),
    Object.freeze({
        id: 'eng_biogas_wind',
        track: 'engineering',
        tier: 3,
        era: 2,
        name: '沼气风电微网',
        description: '结合沼气发电与废旧扇叶风电，降低纯柴油依赖并支持中程工业负荷。',
        cost: 65,
        prereqs: Object.freeze(['eng_dc_microgrid']),
        effects: Object.freeze({ gridCapBonusKw: 15, fuelSaveRate: 0.15, unlocks: ['wind_turbine', 'biogas_gen'] }),
    }),
    Object.freeze({
        id: 'eng_precision_machining',
        track: 'engineering',
        tier: 4,
        era: 2,
        name: '精密机床工艺',
        description: '修复车床与铣床，实现精炼钢材与精密零件的稳定自产，并解锁载具深度改装。',
        cost: 90,
        prereqs: Object.freeze(['eng_biogas_wind']),
        effects: Object.freeze({ craftSpeedBonus: 0.2, unlocks: ['machine_shop', 'vehicle_mods'] }),
    }),
    Object.freeze({
        id: 'eng_geothermal_drilling',
        track: 'engineering',
        tier: 5,
        era: 3,
        name: '地热深井钻探',
        description: '钻探地下稳定热源与地热发电井，抗衡世纪极寒并支撑高阶设施集群。',
        cost: 130,
        prereqs: Object.freeze(['eng_precision_machining']),
        effects: Object.freeze({ gridCapBonusKw: 30, heatAuraBonus: 12, unlocks: ['geothermal_well'] }),
    }),
    Object.freeze({
        id: 'eng_automated_lines',
        track: 'engineering',
        tier: 6,
        era: 4,
        name: '自动化产线控制',
        description: '引入继电器与机械臂自动产线，大幅削减人工岗需求并解锁奇迹工程核心制造。',
        cost: 180,
        prereqs: Object.freeze(['eng_geothermal_drilling']),
        effects: Object.freeze({ productionMultBonus: 0.25, upkeepReduceRate: 0.2, unlocks: ['mega_foundry'] }),
    }),

    // ==================== 二、生存生态（6 项） ====================
    Object.freeze({
        id: 'eco_rain_filter',
        track: 'ecology',
        tier: 1,
        era: 1,
        name: '雨水过滤',
        description: '利用石英砂、木炭与多层滤布净化废土降水，稳定营地基础饮水安全。',
        cost: 25,
        prereqs: Object.freeze([]),
        effects: Object.freeze({ waterYieldBonus: 0.18, unlocks: ['rain_collector'] }),
    }),
    Object.freeze({
        id: 'eco_acid_greenhouse',
        track: 'ecology',
        tier: 2,
        era: 1,
        name: '防酸拱棚',
        description: '以防蚀棚膜与波纹铁框保护作物，抵御强酸雨季对农田产出的冲击。',
        cost: 40,
        prereqs: Object.freeze(['eco_rain_filter']),
        effects: Object.freeze({ acidRainResist: 0.5, foodYieldBonus: 0.15, unlocks: ['acid_greenhouse'] }),
    }),
    Object.freeze({
        id: 'eco_livestock_biogas',
        track: 'ecology',
        tier: 3,
        era: 2,
        name: '畜牧沼气闭环',
        description: '将畜棚粪肥与厨余接入厌氧发酵池，产出肥料与可燃沼气反哺电网。',
        cost: 65,
        prereqs: Object.freeze(['eco_acid_greenhouse']),
        effects: Object.freeze({ fuelPerDayBonus: 2, foodYieldBonus: 0.12, unlocks: ['biogas_digester'] }),
    }),
    Object.freeze({
        id: 'eco_hydroponic_tower',
        track: 'ecology',
        tier: 4,
        era: 2,
        name: '密闭水培塔',
        description: '垂直多层无土栽培与循环营养液系统，大幅提高单位地块粮食产出。',
        cost: 90,
        prereqs: Object.freeze(['eco_livestock_biogas']),
        effects: Object.freeze({ foodYieldBonus: 0.3, waterSaveRate: 0.2, unlocks: ['hydroponic_tower'] }),
    }),
    Object.freeze({
        id: 'eco_bio_fermentation',
        track: 'ecology',
        tier: 5,
        era: 3,
        name: '抗疫生物发酵',
        description: '建立洁净菌种培养与抗生素提纯工艺，全面遏制感染、瘟疫与重伤恶化。',
        cost: 130,
        prereqs: Object.freeze(['eco_hydroponic_tower']),
        effects: Object.freeze({ healingBonus: 0.35, plagueResist: 0.65, unlocks: ['bio_lab'] }),
    }),
    Object.freeze({
        id: 'eco_biosphere_dome',
        track: 'ecology',
        tier: 6,
        era: 4,
        name: '生态自循环穹顶',
        description: '闭合空气、水文与温控微生态循环，为地热穹顶城邦奇迹奠定最终技术基础。',
        cost: 180,
        prereqs: Object.freeze(['eco_bio_fermentation']),
        effects: Object.freeze({ foodYieldBonus: 0.35, waterYieldBonus: 0.35, moraleDailyBonus: 4, unlocks: ['mega_dome'] }),
    }),

    // ==================== 三、军工反制（6 项） ====================
    Object.freeze({
        id: 'mil_melee_forging',
        track: 'military',
        tier: 1,
        era: 1,
        name: '冷兵器锻造',
        description: '以弹簧钢与废铁批量锻造长矛、砍刀与护臂，提高初期自卫与拾荒胜率。',
        cost: 25,
        prereqs: Object.freeze([]),
        effects: Object.freeze({ campDefenseBonus: 6, squadAtkBonus: 1, unlocks: ['forge_melee'] }),
    }),
    Object.freeze({
        id: 'mil_blackpowder_incendiary',
        track: 'military',
        tier: 2,
        era: 1,
        name: '黑火药与燃烧剂',
        description: '掌握硝石提纯与凝胶燃烧弹工艺，解锁破片雷与火焰战术道具量产。',
        cost: 40,
        prereqs: Object.freeze(['mil_melee_forging']),
        effects: Object.freeze({ squadAtkBonus: 2, unlocks: ['arsenal_incendiary'] }),
    }),
    Object.freeze({
        id: 'mil_sentry_turret',
        track: 'military',
        tier: 3,
        era: 2,
        name: '哨戒机枪塔',
        description: '在外围防线部署半自动哨戒火力点，保卫战中每回合提供自动齐射压制。',
        cost: 65,
        prereqs: Object.freeze(['mil_blackpowder_incendiary']),
        effects: Object.freeze({ campDefenseBonus: 14, turretSalvoBonus: 2, unlocks: ['sentry_turret'] }),
    }),
    Object.freeze({
        id: 'mil_armor_welding',
        track: 'military',
        tier: 4,
        era: 2,
        name: '装甲钢板焊接',
        description: '掌握复合装甲焊接技术，强化城墙耐久、成员护甲与废土载具抗伏击能力。',
        cost: 90,
        prereqs: Object.freeze(['mil_sentry_turret']),
        effects: Object.freeze({ campDefenseBonus: 18, squadDefBonus: 2, unlocks: ['vehicle_armor_bay'] }),
    }),
    Object.freeze({
        id: 'mil_radar_warning',
        track: 'military',
        tier: 5,
        era: 3,
        name: '雷达预警网络',
        description: '架设低频脉冲警戒雷达，提前数日锁定掠夺者动向并大幅降低补给线遇袭率。',
        cost: 130,
        prereqs: Object.freeze(['mil_armor_welding']),
        effects: Object.freeze({ intelBonus: 0.35, raidDelayDays: 2, unlocks: ['radar_array'] }),
    }),
    Object.freeze({
        id: 'mil_integrated_firenet',
        track: 'military',
        tier: 6,
        era: 4,
        name: '重型联防火力网',
        description: '将高压电网、多座自动炮台与雷达火控并网联动，正面抗衡终末联军围城。',
        cost: 180,
        prereqs: Object.freeze(['mil_radar_warning']),
        effects: Object.freeze({ campDefenseBonus: 35, turretSalvoBonus: 4, unlocks: ['mega_firenet'] }),
    }),

    // ==================== 四、社会通讯（6 项） ====================
    Object.freeze({
        id: 'soc_emergency_radio',
        track: 'society',
        tier: 1,
        era: 1,
        name: '基础应急广播',
        description: '修复短波收发机，监听周边幸存者频段并开启营地初步对外联络。',
        cost: 25,
        prereqs: Object.freeze([]),
        effects: Object.freeze({ intelBonus: 0.15, recruitChanceBonus: 0.1, unlocks: ['radio_desk'] }),
    }),
    Object.freeze({
        id: 'soc_trade_cipher',
        track: 'society',
        tier: 2,
        era: 1,
        name: '区域贸易密码本',
        description: '掌握废土商帮通用暗号与信用券验真规则，降低交易价差并解锁委托合同。',
        cost: 40,
        prereqs: Object.freeze(['soc_emergency_radio']),
        effects: Object.freeze({ tradeDiscount: 0.1, unlocks: ['trade_contracts'] }),
    }),
    Object.freeze({
        id: 'soc_apprenticeship',
        track: 'society',
        tier: 3,
        era: 2,
        name: '标准学徒制',
        description: '建立以老带新的工种培训规范，加速全体幸存者工种熟练度与科研产出。',
        cost: 65,
        prereqs: Object.freeze(['soc_trade_cipher']),
        effects: Object.freeze({ skillXpMultBonus: 0.25, researchSpeedBonus: 0.15, unlocks: ['training_hall'] }),
    }),
    Object.freeze({
        id: 'soc_camp_charter',
        track: 'society',
        tier: 4,
        era: 2,
        name: '营地宪章议会',
        description: '确立透明配给与营火议事制度，稳固大规模营地士气并扩容工程设计室蓝图名额。',
        cost: 90,
        prereqs: Object.freeze(['soc_apprenticeship']),
        effects: Object.freeze({ moraleDailyBonus: 3, blueprintSlotBonus: 3, unlocks: ['council_hall'] }),
    }),
    Object.freeze({
        id: 'soc_relay_network',
        track: 'society',
        tier: 5,
        era: 3,
        name: '跨区中继电台',
        description: '在外围前哨与山脊架设中继站，实现远郊禁区实时通讯与跨聚落联防协约。',
        cost: 130,
        prereqs: Object.freeze(['soc_camp_charter']),
        effects: Object.freeze({ diplomacyRepBonus: 0.25, convoyAmbushReduce: 0.15, unlocks: ['relay_tower'] }),
    }),
    Object.freeze({
        id: 'soc_regional_revival',
        track: 'society',
        tier: 6,
        era: 4,
        name: '区域复兴总控',
        description: '整合跨省频段广播、聚落盟约与物资调度网络，解锁跨省复兴电台塔终局奇迹。',
        cost: 180,
        prereqs: Object.freeze(['soc_relay_network']),
        effects: Object.freeze({ diplomacyRepBonus: 0.35, moraleDailyBonus: 5, researchSpeedBonus: 0.25, unlocks: ['mega_radio_tower'] }),
    }),
]);

export const BACKBONE_TECH_MAP = Object.freeze(
    Object.fromEntries(BACKBONE_TECH_TREE.map((t) => [t.id, t])),
);

// 三大互斥营地思潮路线（纪元 II 起三选一，确立后永久互斥锁定）
export const ZEITGEIST_ROUTES = Object.freeze({
    iron_curtain: Object.freeze({
        id: 'iron_curtain',
        name: '重工铁幕派',
        tagline: '机械自动化、重火力炮台、高产高污染',
        minEra: 2,
        modifiers: Object.freeze({
            productionMult: 1.25,
            researchSpeedMult: 1.1,
            powerCostMult: 1.15,
            noiseMult: 1.25,
            pollutionMult: 1.3,
            turretFirepowerBonus: 2,
            campDefenseBonus: 12,
            healingMult: 0.95,
            diplomacyRepGainMult: 0.9,
            lootMult: 1.0,
            vehicleCargoBonus: 0.1,
        }),
    }),
    oasis_symbiosis: Object.freeze({
        id: 'oasis_symbiosis',
        name: '绿洲共生派',
        tagline: '零耗电生态闭环、低噪隐蔽、高外交与医疗',
        minEra: 2,
        modifiers: Object.freeze({
            productionMult: 1.05,
            researchSpeedMult: 1.15,
            powerCostMult: 0.78,
            noiseMult: 0.7,
            pollutionMult: 0.65,
            turretFirepowerBonus: 0,
            campDefenseBonus: 4,
            healingMult: 1.25,
            diplomacyRepGainMult: 1.3,
            lootMult: 1.0,
            vehicleCargoBonus: 0,
        }),
    }),
    nomad_warband: Object.freeze({
        id: 'nomad_warband',
        name: '流浪战团派',
        tagline: '重装战车、高战利品倍率、以战养营',
        minEra: 2,
        modifiers: Object.freeze({
            productionMult: 0.95,
            researchSpeedMult: 1.0,
            powerCostMult: 1.0,
            noiseMult: 1.15,
            pollutionMult: 1.05,
            turretFirepowerBonus: 1,
            campDefenseBonus: 10,
            healingMult: 1.0,
            diplomacyRepGainMult: 0.95,
            lootMult: 1.35,
            vehicleCargoBonus: 0.25,
        }),
    }),
});

const NEUTRAL_ZEITGEIST_MODIFIERS = Object.freeze({
    routeId: null,
    routeName: '未确立思潮',
    productionMult: 1.0,
    researchSpeedMult: 1.0,
    powerCostMult: 1.0,
    noiseMult: 1.0,
    pollutionMult: 1.0,
    turretFirepowerBonus: 0,
    campDefenseBonus: 0,
    healingMult: 1.0,
    diplomacyRepGainMult: 1.0,
    lootMult: 1.0,
    vehicleCargoBonus: 0,
});

function round2(v) {
    return Math.round(v * 100) / 100;
}

function cleanText(text, maxLen = 120) {
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function createInitialTechState() {
    return {
        schemaVersion: 1,
        era: 1,
        unlockedIds: [],
        unlockedBlueprints: [],
        activeTechId: null,
        progressById: {},
        queue: [],
        derivedNodes: {},
        zeitgeist: null,
        zeitgeistLocked: false,
        relicInventory: [],
        reverseHistory: [],
    };
}

function ensureTechState(target) {
    if (!target || typeof target !== 'object') return null;
    // 兼容传入完整 state（含 state.tech）或直接传入 techState
    if (Object.prototype.hasOwnProperty.call(target, 'unlockedIds')
        || (!target.tech && !target.camp && Object.hasOwn(target, 'unlockedBlueprints'))) {
        if (!Array.isArray(target.unlockedIds)) target.unlockedIds = [];
        if (!Array.isArray(target.unlockedBlueprints)) target.unlockedBlueprints = [];
        if (!target.progressById || typeof target.progressById !== 'object') target.progressById = {};
        if (!Array.isArray(target.queue)) target.queue = [];
        if (!target.derivedNodes || typeof target.derivedNodes !== 'object') target.derivedNodes = {};
        if (!Array.isArray(target.relicInventory)) target.relicInventory = [];
        if (!Array.isArray(target.reverseHistory)) target.reverseHistory = [];
        if (!Number.isFinite(Number(target.era)) || target.era < 1) target.era = 1;
        return target;
    }
    if (!target.tech || typeof target.tech !== 'object') {
        target.tech = createInitialTechState();
    }
    if (!Array.isArray(target.tech.unlockedIds)) target.tech.unlockedIds = [];
    return ensureTechState(target.tech);
}

export function getTechNode(techStateOrRoot, techId) {
    const tech = ensureTechState(techStateOrRoot);
    const id = String(techId || '').trim();
    if (!id) return null;
    if (Object.prototype.hasOwnProperty.call(BACKBONE_TECH_MAP, id)) {
        return BACKBONE_TECH_MAP[id];
    }
    if (tech && tech.derivedNodes && Object.prototype.hasOwnProperty.call(tech.derivedNodes, id)) {
        return tech.derivedNodes[id];
    }
    return null;
}

// 根据已解锁骨干科技推进纪元：
// - 解锁 >= 3 项 Era 1 骨干（或任一 Era 2 骨干）-> Era 2
// - 解锁 >= 2 项 Era 2 骨干（或任一 Era 3 骨干）-> Era 3
// - 解锁 >= 2 项 Era 3 骨干（或任一 Era 4 骨干）-> Era 4
export function computeCurrentEra(techStateOrRoot) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech) return 1;
    let era1Done = 0;
    let era2Done = 0;
    let era3Done = 0;
    let maxUnlockedEra = 1;

    for (const id of tech.unlockedIds) {
        const node = BACKBONE_TECH_MAP[id];
        if (!node) continue;
        if (node.era === 1) era1Done += 1;
        if (node.era === 2) era2Done += 1;
        if (node.era === 3) era3Done += 1;
        if (node.era > maxUnlockedEra) maxUnlockedEra = node.era;
    }

    let derivedEra = Math.max(1, Number(tech.era) || 1, maxUnlockedEra);
    if (era1Done >= 3) derivedEra = Math.max(derivedEra, 2);
    if (era2Done >= 2) derivedEra = Math.max(derivedEra, 3);
    if (era3Done >= 2) derivedEra = Math.max(derivedEra, 4);
    return Math.min(4, derivedEra);
}

export function canStartTech(techStateOrRoot, techId) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech) return { ok: false, reason: 'invalid_state' };
    const node = getTechNode(tech, techId);
    if (!node) return { ok: false, reason: 'unknown_tech' };
    if (tech.unlockedIds.includes(node.id)) {
        return { ok: false, reason: 'already_unlocked' };
    }
    const missingPrereqs = (node.prereqs || []).filter((pid) => !tech.unlockedIds.includes(pid));
    if (missingPrereqs.length) {
        return { ok: false, reason: 'missing_prereqs', missingPrereqs };
    }
    const currentEra = computeCurrentEra(tech);
    if (Number(node.era || 1) > currentEra + 1) {
        return { ok: false, reason: 'era_locked', requiredEra: node.era, currentEra };
    }
    return { ok: true, node };
}

export function listVisibleBackboneTechs(techStateOrRoot) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech) return [];
    return BACKBONE_TECH_TREE.filter(({ id }) => tech.unlockedIds.includes(id)
        || tech.activeTechId === id || canStartTech(tech, id).ok);
}

// 挂载 Phase 2A 编译器产出的 custom_tech 蓝图作为 AI 衍生分支节点
export function registerDerivedTechNode(techStateOrRoot, customTechBlueprint, parentBackboneId) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech) return { ok: false, reason: 'invalid_state', message: '缺少科技状态对象' };
    if (!customTechBlueprint || typeof customTechBlueprint !== 'object') {
        return { ok: false, reason: 'invalid_blueprint', message: '缺少自定义科技蓝图' };
    }
    if (customTechBlueprint.kind && customTechBlueprint.kind !== 'custom_tech') {
        return { ok: false, reason: 'wrong_blueprint_kind', message: '仅支持挂载 custom_tech 类型蓝图' };
    }

    const parentId = String(parentBackboneId || customTechBlueprint.techSpec?.parentTechId || '').trim();
    const parentNode = BACKBONE_TECH_MAP[parentId];
    if (!parentNode) {
        return { ok: false, reason: 'invalid_parent_backbone', message: `未知骨干节点 ${parentId}` };
    }
    if (!tech.unlockedIds.includes(parentId)) {
        return {
            ok: false,
            reason: 'parent_not_unlocked',
            message: `必须先解锁骨干科技「${parentNode.name}」才能挂载其衍生分支`,
        };
    }

    const nodeId = cleanText(customTechBlueprint.id || `dt_${parentId}_${Object.keys(tech.derivedNodes).length + 1}`, 48);
    if (BACKBONE_TECH_MAP[nodeId]) {
        return { ok: false, reason: 'id_collision', message: '衍生科技 ID 与骨干科技冲突' };
    }

    const cost = Math.max(
        20,
        Math.round(Number(customTechBlueprint.techSpec?.researchPoints ?? customTechBlueprint.requiredResearchPoints ?? 45)),
    );

    const derivedNode = {
        id: nodeId,
        isDerived: true,
        track: parentNode.track,
        tier: parentNode.tier + 1,
        era: Math.max(parentNode.era, Number(customTechBlueprint.compiledEra || parentNode.era)),
        parentId,
        prereqs: [parentId],
        name: cleanText(customTechBlueprint.name || 'AI 衍生科技', 28),
        description: cleanText(customTechBlueprint.description || '基于残骸逆向或创意立项诞生的衍生科技分支', 180),
        cost,
        blueprintId: customTechBlueprint.id || nodeId,
        atoms: Array.isArray(customTechBlueprint.atoms)
            ? customTechBlueprint.atoms.map((a) => ({ ...a }))
            : [],
        passiveEffects: Array.isArray(customTechBlueprint.techSpec?.passiveEffects)
            ? [...customTechBlueprint.techSpec.passiveEffects]
            : (Array.isArray(customTechBlueprint.atomDescriptions) ? [...customTechBlueprint.atomDescriptions] : []),
    };

    tech.derivedNodes[nodeId] = derivedNode;
    return { ok: true, node: derivedNode };
}

export function applyTechStartOp(techStateOrRoot, op) {
    const tech = ensureTechState(techStateOrRoot);
    const techId = String(op?.techId || op?.id || '').trim();
    const check = canStartTech(tech, techId);
    if (!check.ok) return check;

    if (!tech.activeTechId || !op?.queueIfBusy) {
        if (tech.activeTechId && tech.activeTechId !== techId && !tech.queue.includes(tech.activeTechId)) {
            tech.queue.unshift(tech.activeTechId);
        }
        tech.activeTechId = techId;
        tech.queue = tech.queue.filter((id) => id !== techId);
    } else if (tech.activeTechId !== techId && !tech.queue.includes(techId)) {
        tech.queue.push(techId);
    }

    if (!Number.isFinite(tech.progressById[techId])) {
        tech.progressById[techId] = 0;
    }

    return {
        ok: true,
        activeTechId: tech.activeTechId,
        queued: tech.queue.includes(techId),
        node: check.node,
    };
}

// 纪元 II+ 三选一思潮路线，确立后永久互斥锁定
export function applyZeitgeistPickOp(techStateOrRoot, op) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech) return { ok: false, reason: 'invalid_state' };

    const routeId = String(op?.routeId || op?.zeitgeist || '').trim();
    const route = Object.prototype.hasOwnProperty.call(ZEITGEIST_ROUTES, routeId)
        ? ZEITGEIST_ROUTES[routeId]
        : null;
    if (!route) {
        return { ok: false, reason: 'unknown_zeitgeist', message: `未知思潮路线 ${routeId}` };
    }
    if (tech.zeitgeistLocked && tech.zeitgeist) {
        return {
            ok: false,
            reason: 'zeitgeist_already_locked',
            message: `营地思潮已永久确立为「${ZEITGEIST_ROUTES[tech.zeitgeist]?.name || tech.zeitgeist}」，不可切换互斥路线`,
            currentZeitgeist: tech.zeitgeist,
        };
    }

    const currentEra = computeCurrentEra(tech);
    tech.era = currentEra;
    if (!op?.bypassEraCheck && currentEra < route.minEra) {
        return {
            ok: false,
            reason: 'era_too_low',
            message: `需进入纪元 ${route.minEra} 后方可确立营地思潮路线`,
            currentEra,
            requiredEra: route.minEra,
        };
    }

    tech.zeitgeist = route.id;
    tech.zeitgeistLocked = true;
    return {
        ok: true,
        zeitgeist: route.id,
        route,
        modifiers: getZeitgeistModifiers(tech),
    };
}

export function getZeitgeistModifiers(techStateOrRoot) {
    const tech = ensureTechState(techStateOrRoot);
    const routeId = tech?.zeitgeist;
    if (!routeId || !Object.prototype.hasOwnProperty.call(ZEITGEIST_ROUTES, routeId)) {
        return { ...NEUTRAL_ZEITGEIST_MODIFIERS };
    }
    const route = ZEITGEIST_ROUTES[routeId];
    return {
        routeId: route.id,
        routeName: route.name,
        ...route.modifiers,
    };
}

// 遗物逆向工程：消耗探索带回的旧世遗物，加速当前/指定科技研发，或直接挂载 AI 衍生科技并注入初始进度
export function applyRelicReverseEngineerOp(techStateOrRoot, op) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech || !op || typeof op !== 'object') {
        return { ok: false, reason: 'invalid_args' };
    }

    const relicId = cleanText(op.relicId || `relic_${tech.reverseHistory.length + 1}`, 48);
    const relicName = cleanText(op.relicName || '旧世奇特残骸', 32);
    const mode = String(op.mode || (op.customTechBlueprint ? 'derived_tech' : 'research_boost'));

    // 若背包内存在该 relicId 则移除（也允许直接传参逆向）
    const invIdx = tech.relicInventory.findIndex((r) => (typeof r === 'string' ? r === relicId : r?.id === relicId));
    if (invIdx >= 0) {
        tech.relicInventory.splice(invIdx, 1);
    }

    if (mode === 'derived_tech' && op.customTechBlueprint) {
        const reg = registerDerivedTechNode(tech, op.customTechBlueprint, op.parentBackboneId);
        if (!reg.ok) return reg;
        const seedProgress = Math.max(10, Math.round(reg.node.cost * 0.35));
        tech.progressById[reg.node.id] = seedProgress;
        if (!tech.activeTechId) {
            tech.activeTechId = reg.node.id;
        }
        tech.reverseHistory.push({ relicId, relicName, mode: 'derived_tech', derivedNodeId: reg.node.id, day: Number(op.day) || 1 });
        return {
            ok: true,
            mode: 'derived_tech',
            node: reg.node,
            seedProgress,
        };
    }

    const targetId = String(op.targetTechId || tech.activeTechId || '').trim();
    const node = getTechNode(tech, targetId);
    if (!node || tech.unlockedIds.includes(node.id)) {
        return { ok: false, reason: 'no_valid_target_tech', message: '未指定可逆向加速的在研科技' };
    }
    const boostPoints = Math.max(12, Math.round(Number(op.boostPoints) || Math.ceil(node.cost * 0.45)));
    tech.progressById[node.id] = round2((tech.progressById[node.id] || 0) + boostPoints);

    let completed = false;
    if (tech.progressById[node.id] >= node.cost) {
        tech.unlockedIds.push(node.id);
        tech.progressById[node.id] = node.cost;
        completed = true;
        if (tech.activeTechId === node.id) {
            tech.activeTechId = tech.queue.shift() || null;
        }
        tech.era = computeCurrentEra(tech);
    }

    tech.reverseHistory.push({ relicId, relicName, mode: 'research_boost', targetTechId: node.id, boostPoints, completed, day: Number(op.day) || 1 });
    return {
        ok: true,
        mode: 'research_boost',
        targetTechId: node.id,
        boostPoints,
        completed,
        era: tech.era,
    };
}

// 每日科研进度结算（纯函数，确定性推进队列并自动晋升纪元）
export function settleTechDailyProgress(
    techStateOrRoot,
    { researchPower = 12, hasLab = false, powerScale = 1.0 } = {},
) {
    const tech = ensureTechState(techStateOrRoot);
    if (!tech) return { ok: false, reason: 'invalid_state', gained: 0, completedIds: [] };

    const prevEra = computeCurrentEra(tech);
    tech.era = prevEra;

    if (!tech.activeTechId && tech.queue.length > 0) {
        while (tech.queue.length > 0) {
            const nextId = tech.queue.shift();
            if (canStartTech(tech, nextId).ok) {
                tech.activeTechId = nextId;
                break;
            }
        }
    }

    if (!tech.activeTechId) {
        return {
            ok: true,
            gained: 0,
            completedIds: [],
            activeTechId: null,
            era: tech.era,
            eraAdvanced: false,
        };
    }

    const pScale = Math.max(0, Math.min(1.5, Number.isFinite(Number(powerScale)) ? Number(powerScale) : 1.0));
    const labMult = hasLab ? 1.35 : 1.0;
    const zeitgeistMult = getZeitgeistModifiers(tech).researchSpeedMult;

    let techSpeedBonus = 0;
    for (const id of tech.unlockedIds) {
        const uNode = BACKBONE_TECH_MAP[id];
        if (uNode?.effects?.researchSpeedBonus) {
            techSpeedBonus += uNode.effects.researchSpeedBonus;
        }
    }

    const totalGained = round2(Math.max(0, Number(researchPower) || 0) * labMult * pScale * zeitgeistMult * (1 + techSpeedBonus));
    let remainingBudget = totalGained;
    const completedIds = [];
    let guard = 0;

    while (remainingBudget > 0 && tech.activeTechId && guard < 6) {
        guard += 1;
        const node = getTechNode(tech, tech.activeTechId);
        if (!node || tech.unlockedIds.includes(node.id)) {
            tech.activeTechId = tech.queue.shift() || null;
            continue;
        }
        const curr = Number(tech.progressById[node.id]) || 0;
        const need = Math.max(0, node.cost - curr);

        if (remainingBudget + 1e-6 >= need) {
            tech.progressById[node.id] = node.cost;
            tech.unlockedIds.push(node.id);
            completedIds.push(node.id);
            remainingBudget = round2(Math.max(0, remainingBudget - need));
            tech.era = computeCurrentEra(tech);

            tech.activeTechId = null;
            while (tech.queue.length > 0) {
                const candidateId = tech.queue.shift();
                if (canStartTech(tech, candidateId).ok) {
                    tech.activeTechId = candidateId;
                    break;
                }
            }
        } else {
            tech.progressById[node.id] = round2(curr + remainingBudget);
            remainingBudget = 0;
        }
    }

    const nextEra = computeCurrentEra(tech);
    tech.era = nextEra;

    return {
        ok: true,
        gained: totalGained,
        completedIds,
        activeTechId: tech.activeTechId,
        era: nextEra,
        eraAdvanced: nextEra > prevEra,
    };
}
