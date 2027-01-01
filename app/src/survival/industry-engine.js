// 《末日求生》2.0 工业与能源底层纯函数引擎（Phase 1A）。
// 严禁导入 visual、host、core 或任何循环依赖模块；所有状态演进均确定性可重放。
// 覆盖：
// - 3 层 12 种资源目录（100% 兼容 v1 food/water/wood/scrap/medicine ID）；
// - 22 种原生建筑扩展目录 + 核心建筑 Lv.1 → Lv.2 → Lv.3A / Lv.3B 战略分支；
// - 24 种原生设施改装插件（每座设施 1–2 个插件槽，可随时拆装转移）；
// - 营地生产、战备制作、工坊高级配方 + RimWorld 式自动化生产工单队列（keep_stock / make_count / continuous）；
// - 设施耐久损耗（0..100，<40% 效率减半，<15% 故障停机）与自动维护保养。

import { BACKBONE_TECH_MAP } from './tech-zeitgeist-engine.js';

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// 1. 三层 12 种精炼资源目录（完全兼容 v1 的 food / water / wood / scrap / medicine）
// ---------------------------------------------------------------------------
export const INDUSTRY_RESOURCES_V2 = Object.freeze([
    // Tier 1（5 种基础原料）
    { id: 'food', name: '生粮/口粮', tier: 1, unit: '份', initial: 28, min: 0, max: 999, dailyConsumePerMember: 2, storageWeight: 1, icon: 'food' },
    { id: 'water', name: '净水', tier: 1, unit: '桶', initial: 28, min: 0, max: 999, dailyConsumePerMember: 2, storageWeight: 1, icon: 'water' },
    { id: 'wood', name: '木材', tier: 1, unit: '捆', initial: 34, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 1, icon: 'wood' },
    { id: 'scrap', name: '废铁', tier: 1, unit: '件', initial: 24, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 1, icon: 'scrap' },
    { id: 'fuel', name: '燃料', tier: 1, unit: '升', initial: 6, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 1, icon: 'fuel' },
    // Tier 2（5 种工业加工品）
    { id: 'ration', name: '加工军粮', tier: 2, unit: '份', initial: 0, min: 0, max: 999, dailyConsumePerMember: 0, moraleBonus: 2, storageWeight: 1, icon: 'ration' },
    { id: 'alloy', name: '精炼钢材', tier: 2, unit: '锭', initial: 0, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 2, icon: 'alloy' },
    { id: 'component', name: '精密零件', tier: 2, unit: '套', initial: 0, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 1, icon: 'component' },
    { id: 'chemical', name: '化工药剂', tier: 2, unit: '瓶', initial: 0, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 1, icon: 'chemical' },
    { id: 'medicine', name: '外科急救包', tier: 2, unit: '盒', initial: 8, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 1, icon: 'medicine' },
    // Tier 3（2 种战略稀缺物）
    { id: 'core_cell', name: '旧世能源核', tier: 3, unit: '枚', initial: 0, min: 0, max: 999, dailyConsumePerMember: 0, storageWeight: 2, icon: 'core_cell' },
    { id: 'scrip', name: '废土信用券', tier: 3, unit: '张', initial: 0, min: 0, max: 9999, dailyConsumePerMember: 0, storageWeight: 0, icon: 'scrip' },
]);

export const INDUSTRY_RESOURCES_BY_ID = Object.freeze(
    Object.fromEntries(INDUSTRY_RESOURCES_V2.map((r) => [r.id, r])),
);

export function ensureV2ResourcesOnCamp(camp, { seedDefaults = false } = {}) {
    if (!camp || typeof camp !== 'object') return {};
    if (!camp.resources || typeof camp.resources !== 'object') camp.resources = {};
    for (const def of INDUSTRY_RESOURCES_V2) {
        if (!Object.prototype.hasOwnProperty.call(camp.resources, def.id)) {
            camp.resources[def.id] = seedDefaults ? (def.tier === 1 && def.id === 'fuel' ? def.initial : 0) : 0;
        }
    }
    return camp.resources;
}

// ---------------------------------------------------------------------------
// 2. 22 种原生建筑扩展目录（兼容原 9 种建筑 + 13 种工业/能源/战略新建筑，支持 Lv.3A/3B）
// ---------------------------------------------------------------------------
export const V2_BUILDING_CATALOG = Object.freeze([
    {
        id: 'hearth',
        name: '营地火塘',
        category: 'facility',
        ring: 0,
        maxCount: 1,
        ability: 'cha',
        maxModSlots: 2,
        heatOutput: 14,
        insulation: 8,
        noise: 1,
        pollution: 1,
        description: '避难所核心火源，维系基础床位、夜间取暖与士气。',
        levels: [
            { level: 1, cost: { wood: 0 }, buildDays: 0, workerSlots: 0, effects: { capacity: { beds: 2 }, morale: 2 } },
            { level: 2, cost: { wood: 14, scrap: 8 }, buildDays: 2, workerSlots: 1, effects: { capacity: { beds: 3 }, morale: 5, produce: { power: 2 } }, powerGenKw: 4, heatOutput: 20 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '中央锅炉房',
                description: '加装蒸汽余热锅炉，大幅提升核心供暖与基础发电。',
                cost: { alloy: 6, component: 3, scrap: 12 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 12,
                heatOutput: 34,
                noise: 5,
                pollution: 3,
                upkeep: { fuel: 1 },
                effects: { capacity: { beds: 3 }, morale: 5, produce: { power: 4 } },
            },
            B: {
                id: 'B',
                name: '聚落议事厅',
                description: '扩建温暖的木石大厅，显著提振士气与容纳人口。',
                cost: { wood: 24, alloy: 4, scrip: 4 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 4,
                heatOutput: 24,
                noise: 2,
                pollution: 0,
                effects: { capacity: { beds: 5 }, morale: 10 },
            },
        },
    },
    {
        id: 'tent',
        name: '帆布帐篷',
        category: 'shelter',
        ability: 'con',
        maxModSlots: 1,
        heatOutput: 0,
        insulation: 10,
        noise: 0,
        pollution: 0,
        description: '防风隔潮的基础住所，提供床位与夜间保暖。',
        levels: [
            { level: 1, cost: { wood: 8 }, buildDays: 1, workerSlots: 0, effects: { capacity: { beds: 2 }, morale: 2 } },
            { level: 2, cost: { wood: 12, scrap: 6 }, buildDays: 2, workerSlots: 0, effects: { capacity: { beds: 4 }, morale: 4 }, insulation: 16 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '隔热保暖宿舍',
                description: '双层岩棉隔热宿舍，极寒期抗冻能力倍增并稳定士气。',
                cost: { wood: 16, alloy: 4, component: 2 },
                buildDays: 2,
                workerSlots: 0,
                insulation: 32,
                effects: { capacity: { beds: 5 }, morale: 7 },
            },
            B: {
                id: 'B',
                name: '集装箱公寓',
                description: '多层钢制集装箱隔间，以极高床位密度支撑大型营地。',
                cost: { alloy: 6, scrap: 14 },
                buildDays: 2,
                workerSlots: 0,
                insulation: 18,
                effects: { capacity: { beds: 8 }, morale: 4 },
            },
        },
    },
    {
        id: 'well',
        name: '集水井',
        category: 'production',
        ability: 'con',
        maxModSlots: 2,
        powerDrawKw: 0,
        noise: 1,
        pollution: 0,
        description: '手摇铁泵与过滤蓄水塔，派驻成员后稳定产出净水。',
        levels: [
            { level: 1, cost: { wood: 10, scrap: 6 }, buildDays: 2, workerSlots: 1, effects: { produce: { water: 7 } } },
            { level: 2, cost: { wood: 14, scrap: 12 }, buildDays: 2, workerSlots: 2, effects: { produce: { water: 13 } }, powerDrawKw: 2 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '深层电动水泵',
                description: '接入电网抽取深层地下水，单井产出翻倍。',
                cost: { alloy: 5, component: 4 },
                buildDays: 2,
                workerSlots: 2,
                powerDrawKw: 5,
                noise: 4,
                effects: { produce: { water: 22 } },
            },
            B: {
                id: 'B',
                name: '生态雨水蓄滤井',
                description: '零耗电砂石层滤井，酸雨季仍可稳定蓄滤清泉。',
                cost: { wood: 16, alloy: 3, chemical: 2 },
                buildDays: 2,
                workerSlots: 1,
                powerDrawKw: 0,
                noise: 1,
                effects: { produce: { water: 16 } },
            },
        },
    },
    {
        id: 'garden',
        name: '废土菜圃',
        category: 'production',
        ability: 'wis',
        maxModSlots: 2,
        powerDrawKw: 0,
        noise: 0,
        pollution: 0,
        description: '波纹铁箱与耐旱作物，需耗少量净水维持每日生粮供应。',
        levels: [
            { level: 1, cost: { wood: 12, water: 4 }, buildDays: 2, workerSlots: 1, effects: { produce: { food: 6 } }, upkeep: { water: 1 } },
            { level: 2, cost: { wood: 16, scrap: 8 }, buildDays: 3, workerSlots: 2, effects: { produce: { food: 13 } }, upkeep: { water: 2 } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '全电水培塔',
                description: '补光灯与营养液循环塔，不受沙暴酸雨影响且高产。',
                cost: { alloy: 6, component: 5, chemical: 3 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 6,
                noise: 2,
                upkeep: { water: 1 },
                effects: { produce: { food: 22 } },
            },
            B: {
                id: 'B',
                name: '抗酸生态梯田',
                description: '零耗电耐旱抗酸复合梯田，顺带收获药草与燃料作物。',
                cost: { wood: 20, chemical: 3 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 0,
                noise: 0,
                upkeep: { water: 1 },
                effects: { produce: { food: 17, fuel: 2 } },
            },
        },
    },
    {
        id: 'salvage_shed',
        name: '拆柴工棚',
        category: 'production',
        ability: 'str',
        maxModSlots: 2,
        powerDrawKw: 0,
        noise: 4,
        pollution: 2,
        description: '就地拆解周边废弃门框、旧托盘与生锈铁架，稳定产出木材与废铁。',
        levels: [
            { level: 1, cost: { scrap: 4 }, buildDays: 1, workerSlots: 1, effects: { produce: { wood: 7, scrap: 2 } } },
            { level: 2, cost: { scrap: 8, wood: 4 }, buildDays: 2, workerSlots: 2, effects: { produce: { wood: 11, scrap: 5 } } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '液压拆解流水线',
                description: '电动液压剪全速分解重型废钢，废铁与木材爆产。',
                cost: { alloy: 6, component: 3 },
                buildDays: 2,
                workerSlots: 2,
                powerDrawKw: 5,
                noise: 9,
                pollution: 4,
                effects: { produce: { wood: 14, scrap: 10 } },
            },
            B: {
                id: 'B',
                name: '精细分拣回收站',
                description: '无损拆解精密电子废件，额外回收精密零件与燃料。',
                cost: { wood: 14, alloy: 4, component: 2 },
                buildDays: 2,
                workerSlots: 2,
                powerDrawKw: 2,
                noise: 3,
                pollution: 1,
                effects: { produce: { wood: 8, scrap: 6, component: 2 } },
            },
        },
    },
    {
        id: 'medical',
        name: '急救帐篷',
        category: 'medical',
        ability: 'int',
        maxModSlots: 2,
        powerDrawKw: 1,
        insulation: 6,
        noise: 0,
        pollution: 0,
        description: '野战清创与伤员休养点，降低重伤恶化风险并提振士气。',
        levels: [
            { level: 1, cost: { wood: 10, medicine: 2 }, buildDays: 2, workerSlots: 1, effects: { heal: 22, morale: 4 } },
            { level: 2, cost: { wood: 12, scrap: 8, medicine: 3 }, buildDays: 2, workerSlots: 2, effects: { heal: 40, morale: 6 }, powerDrawKw: 3 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '创伤外科中心',
                description: '无菌手术室与监护仪，重伤救治与防减员能力拉满。',
                cost: { alloy: 5, component: 4, medicine: 4 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 5,
                insulation: 14,
                effects: { heal: 70, morale: 8 },
            },
            B: {
                id: 'B',
                name: '战地制药实验室',
                description: '兼顾治疗与抗生素提纯，每日自动产出外科急救包。',
                cost: { alloy: 4, chemical: 5, component: 3 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 4,
                insulation: 10,
                effects: { heal: 45, morale: 6, produce: { medicine: 2 } },
            },
        },
    },
    {
        id: 'wall',
        name: '锈铁围墙',
        category: 'wall',
        maxCount: 1,
        ability: 'str',
        maxModSlots: 2,
        powerDrawKw: 0,
        noise: 0,
        pollution: 0,
        description: '工字钢与波纹铁皮构筑的外圈防线，升至 2 级解锁第二环，3 级解锁第三环。',
        levels: [
            { level: 1, cost: { wood: 10, scrap: 8 }, buildDays: 2, workerSlots: 1, effects: { defense: 18 } },
            { level: 2, cost: { wood: 18, scrap: 18 }, buildDays: 3, workerSlots: 2, effects: { defense: 38, unlock: { ring: 2 } } },
            { level: 3, cost: { wood: 26, scrap: 28 }, buildDays: 4, workerSlots: 3, effects: { defense: 58, unlock: { ring: 3 } } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '高压通电铁幕',
                description: '通电防攀爬电网围墙，极高威慑防御但需持续供电。',
                cost: { alloy: 10, component: 4 },
                buildDays: 3,
                workerSlots: 1,
                powerDrawKw: 6,
                noise: 3,
                effects: { defense: 68 },
            },
            B: {
                id: 'B',
                name: '钢筋混凝土堡垒墙',
                description: '零耗电厚重钢筋掩体与射击垛口，极耐炮击与酸蚀。',
                cost: { alloy: 12, wood: 16, scrap: 16 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 0,
                noise: 0,
                effects: { defense: 60, morale: 4 },
            },
        },
    },
    {
        id: 'watchtower',
        name: '探照哨塔',
        category: 'defense',
        ring: 2,
        ability: 'dex',
        maxModSlots: 2,
        powerDrawKw: 2,
        noise: 1,
        pollution: 0,
        description: '架设在外环的高架瞭望塔，提供高额防线火力与预警。',
        levels: [
            { level: 1, cost: { wood: 12, scrap: 12 }, buildDays: 2, workerSlots: 1, requires: { wallLevel: 1 }, effects: { defense: 22, morale: 3 } },
            { level: 2, cost: { alloy: 6, scrap: 10, component: 2 }, buildDays: 2, workerSlots: 1, requires: { wallLevel: 1 }, effects: { defense: 38, morale: 4 }, powerDrawKw: 3 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '重机枪火力塔',
                description: '重装甲压制射击位，正面硬抗大型尸潮与武装掠夺队。',
                cost: { alloy: 8, component: 4, chemical: 2 },
                buildDays: 2,
                workerSlots: 2,
                powerDrawKw: 3,
                noise: 4,
                effects: { defense: 62, morale: 5 },
            },
            B: {
                id: 'B',
                name: '远距狙击警戒塔',
                description: '高倍光学侦察与狙击台，大幅提升早期情报与精准点杀。',
                cost: { alloy: 5, component: 5 },
                buildDays: 2,
                workerSlots: 1,
                powerDrawKw: 2,
                noise: 1,
                effects: { defense: 48, morale: 6 },
            },
        },
    },
    {
        id: 'workshop',
        name: '废土工坊',
        category: 'facility',
        ring: 2,
        ability: 'str',
        maxModSlots: 2,
        powerDrawKw: 3,
        noise: 6,
        pollution: 4,
        description: '拆解废旧机械、维护设备与加工基础工业零件的综合车间。',
        levels: [
            { level: 1, cost: { wood: 14, scrap: 14 }, buildDays: 2, workerSlots: 1, requires: { wallLevel: 1 }, effects: { produce: { scrap: 5, wood: 5, power: 3 } } },
            { level: 2, cost: { alloy: 6, scrap: 14, component: 2 }, buildDays: 2, workerSlots: 2, requires: { wallLevel: 1 }, effects: { produce: { scrap: 8, wood: 6, alloy: 2 } }, powerDrawKw: 4 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '军工兵工厂',
                description: '专精弹药、护甲与防御工事预制件，提供额外营地防务。',
                cost: { alloy: 10, component: 5, chemical: 4 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 6,
                noise: 9,
                pollution: 5,
                effects: { defense: 16, produce: { alloy: 4, scrap: 6 } },
            },
            B: {
                id: 'B',
                name: '自动化机械中心',
                description: '半自动加工母机，全营加工工单增效并稳定产出精密零件。',
                cost: { alloy: 8, component: 8 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 7,
                noise: 7,
                pollution: 3,
                effects: { produce: { component: 4, alloy: 3 } },
            },
        },
    },
    // --- 以下为 Phase 1A 新增的 13 种工业/能源/战略原生建筑（共 22 种）---
    {
        id: 'smelter',
        requiredTechId: 'eng_dc_microgrid',
        name: '炼钢炉',
        category: 'production',
        ability: 'str',
        maxModSlots: 2,
        powerDrawKw: 4,
        heatOutput: 8,
        noise: 10,
        pollution: 8,
        description: '高温冶炼废铁与燃料铸造精炼钢材的重工炉窑（高噪音高污染）。',
        levels: [
            { level: 1, cost: { scrap: 16, wood: 10 }, buildDays: 2, workerSlots: 1, effects: { produce: { alloy: 3 } }, upkeep: { scrap: 3, fuel: 1 } },
            { level: 2, cost: { alloy: 6, scrap: 14, component: 2 }, buildDays: 2, workerSlots: 2, effects: { produce: { alloy: 6 } }, upkeep: { scrap: 5, fuel: 1 }, powerDrawKw: 6 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '电弧高炉',
                description: '工业电弧熔炼，钢材日产翻倍但对电网与消音提出极高要求。',
                cost: { alloy: 10, component: 6 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 10,
                heatOutput: 14,
                noise: 14,
                pollution: 10,
                upkeep: { scrap: 8, fuel: 1 },
                effects: { produce: { alloy: 11 } },
            },
            B: {
                id: 'B',
                name: '低噪循环熔炉',
                description: '加装废气回燃与隔音外壳，兼顾环保降噪与钢材节能冶炼。',
                cost: { alloy: 8, component: 5, chemical: 2 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 5,
                heatOutput: 10,
                noise: 5,
                pollution: 3,
                upkeep: { scrap: 5 },
                effects: { produce: { alloy: 8 } },
            },
        },
    },
    {
        id: 'machine_shop',
        requiredTechId: 'eng_precision_machining',
        name: '精密机床',
        category: 'facility',
        ability: 'int',
        maxModSlots: 2,
        powerDrawKw: 5,
        noise: 8,
        pollution: 4,
        description: '将钢材与废铁车削为精密零件的工业母机，电网与插件升级核心。',
        levels: [
            { level: 1, cost: { alloy: 6, scrap: 12, wood: 8 }, buildDays: 2, workerSlots: 1, effects: { produce: { component: 3 } }, upkeep: { alloy: 2, scrap: 2 } },
            { level: 2, cost: { alloy: 10, component: 4 }, buildDays: 2, workerSlots: 2, effects: { produce: { component: 6 } }, upkeep: { alloy: 3, scrap: 3 }, powerDrawKw: 7 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '数控精工中心',
                description: '高精度自动化车床，突破能源核封装与高端零件产能瓶颈。',
                cost: { alloy: 12, component: 8, core_cell: 1 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 9,
                noise: 6,
                pollution: 2,
                upkeep: { alloy: 4 },
                effects: { produce: { component: 10 } },
            },
            B: {
                id: 'B',
                name: '军用配件生产线',
                description: '标准化批量压铸枪械与载具零件，兼顾零件产线与防线补给。',
                cost: { alloy: 10, component: 6, scrap: 12 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 7,
                noise: 10,
                pollution: 5,
                upkeep: { alloy: 3, scrap: 4 },
                effects: { defense: 10, produce: { component: 8 } },
            },
        },
    },
    {
        id: 'chem_lab',
        requiredTechId: 'eco_bio_fermentation',
        name: '化工厂',
        category: 'production',
        ability: 'int',
        maxModSlots: 2,
        powerDrawKw: 4,
        noise: 5,
        pollution: 9,
        description: '提炼化工药剂、化肥、火药基料与消毒原液的反应釜车间。',
        levels: [
            { level: 1, cost: { scrap: 12, wood: 10, water: 6 }, buildDays: 2, workerSlots: 1, effects: { produce: { chemical: 4 } }, upkeep: { water: 2, wood: 2 } },
            { level: 2, cost: { alloy: 6, component: 4, water: 8 }, buildDays: 2, workerSlots: 2, effects: { produce: { chemical: 7, medicine: 1 } }, upkeep: { water: 2, wood: 3 }, powerDrawKw: 6 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '合成制药厂',
                description: '高纯度蒸馏塔，稳定量产外科急救包与低污染医用原液。',
                cost: { alloy: 8, component: 6, medicine: 3 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 6,
                noise: 4,
                pollution: 4,
                upkeep: { water: 2 },
                effects: { produce: { chemical: 6, medicine: 4 } },
            },
            B: {
                id: 'B',
                name: '火药化工合成车间',
                description: '高产化工药剂与合成燃料，支撑军工与重型能源消耗。',
                cost: { alloy: 8, component: 5, fuel: 6 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 7,
                noise: 8,
                pollution: 12,
                upkeep: { water: 2, wood: 3 },
                effects: { produce: { chemical: 11, fuel: 3 } },
            },
        },
    },
    {
        id: 'biogas_digester',
        requiredTechId: 'eco_livestock_biogas',
        name: '沼气发酵池',
        category: 'facility',
        ability: 'wis',
        maxModSlots: 2,
        powerGenKw: 6,
        heatOutput: 4,
        noise: 2,
        pollution: 2,
        description: '利用有机废料与农牧副产物发酵产气，稳定提供燃料与清洁电力。',
        levels: [
            { level: 1, cost: { wood: 12, scrap: 8, water: 4 }, buildDays: 2, workerSlots: 1, powerGenKw: 6, effects: { produce: { fuel: 3 } }, upkeep: { water: 1 } },
            { level: 2, cost: { alloy: 5, component: 3, wood: 10 }, buildDays: 2, workerSlots: 1, powerGenKw: 11, effects: { produce: { fuel: 5 } }, upkeep: { water: 1 } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '高效厌氧产气塔',
                description: '恒温厌氧罐大幅提升沼气发电与生物乙醇燃料产出。',
                cost: { alloy: 8, component: 5 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 18,
                heatOutput: 8,
                noise: 3,
                upkeep: { water: 1 },
                effects: { produce: { fuel: 8 } },
            },
            B: {
                id: 'B',
                name: '农肥联产堆肥池',
                description: '发电同时产出高肥力营养沼渣，直接反哺生粮产出。',
                cost: { wood: 16, alloy: 4, chemical: 2 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 12,
                heatOutput: 6,
                noise: 1,
                effects: { produce: { fuel: 5, food: 5 } },
            },
        },
    },
    {
        id: 'diesel_gen',
        requiredTechId: 'eng_dc_microgrid',
        name: '柴油发电机',
        category: 'facility',
        ability: 'int',
        maxModSlots: 2,
        powerGenKw: 18,
        fuelUpkeep: 2,
        heatOutput: 6,
        noise: 12,
        pollution: 7,
        description: '重型内燃发电枢纽，消耗燃料输出澎湃实时千瓦电力（噪音显著）。',
        levels: [
            { level: 1, cost: { scrap: 16, wood: 8, component: 2 }, buildDays: 2, workerSlots: 1, powerGenKw: 18, fuelUpkeep: 2, effects: {} },
            { level: 2, requires: { techId: 'eng_biogas_wind' }, cost: { alloy: 8, component: 4 }, buildDays: 2, workerSlots: 1, powerGenKw: 30, fuelUpkeep: 3, effects: {} },
        ],
        branches: {
            A: {
                id: 'A',
                name: '重型涡轮机组',
                description: '工业级大功率涡轮发电机，单机撑起整个重工区电网。',
                cost: { alloy: 12, component: 8 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 48,
                fuelUpkeep: 4,
                heatOutput: 10,
                noise: 16,
                pollution: 10,
                effects: {},
            },
            B: {
                id: 'B',
                name: '静音余热联供机组',
                description: '加装消声罩与废热管网，低噪发电同时提供丰沛供暖热量。',
                cost: { alloy: 10, component: 7 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 34,
                fuelUpkeep: 2,
                heatOutput: 22,
                noise: 5,
                pollution: 3,
                effects: {},
            },
        },
    },
    {
        id: 'battery_bank',
        requiredTechId: 'eng_dc_microgrid',
        name: '蓄电池组',
        category: 'facility',
        ability: 'int',
        maxModSlots: 2,
        powerDrawKw: 0,
        batteryCapKw: 30,
        noise: 1,
        pollution: 1,
        description: '存储电网富余电力，在峰值负荷、燃料中断或沙暴期稳住不断电。',
        levels: [
            { level: 1, cost: { scrap: 10, component: 3 }, buildDays: 1, workerSlots: 0, batteryCapKw: 30, effects: {} },
            { level: 2, requires: { techId: 'eng_biogas_wind' }, cost: { alloy: 5, component: 5, chemical: 2 }, buildDays: 2, workerSlots: 0, batteryCapKw: 65, effects: {} },
        ],
        branches: {
            A: {
                id: 'A',
                name: '高压快充储能矩阵',
                description: '超高容量储能阵列，轻松缓冲奇迹工程峰值负荷。',
                cost: { alloy: 8, component: 8, chemical: 4 },
                buildDays: 2,
                workerSlots: 0,
                batteryCapKw: 120,
                noise: 2,
                effects: {},
            },
            B: {
                id: 'B',
                name: '孤网应急备用阵列',
                description: '自带稳压冗余与微弱自充，确保核心医疗与防线永不失电。',
                cost: { alloy: 6, component: 7 },
                buildDays: 2,
                workerSlots: 0,
                powerGenKw: 4,
                batteryCapKw: 85,
                noise: 0,
                effects: {},
            },
        },
    },
    {
        id: 'water_tower',
        requiredTechId: 'eco_rain_filter',
        name: '蓄水净水塔',
        category: 'production',
        ability: 'con',
        maxModSlots: 2,
        powerDrawKw: 2,
        storageCapBonus: 40,
        noise: 2,
        pollution: 0,
        description: '高架沉淀净水塔，兼具大规模净水储备与全营地稳压供水。',
        levels: [
            { level: 1, cost: { wood: 14, scrap: 12 }, buildDays: 2, workerSlots: 1, powerDrawKw: 2, storageCapBonus: 40, effects: { produce: { water: 10 } } },
            { level: 2, cost: { alloy: 6, component: 3 }, buildDays: 2, workerSlots: 1, powerDrawKw: 3, storageCapBonus: 80, effects: { produce: { water: 18 } } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '反渗透净水塔',
                description: '工业反渗透膜阵列，无视强酸污染产出海量高纯净水。',
                cost: { alloy: 8, component: 6, chemical: 3 },
                buildDays: 3,
                workerSlots: 1,
                powerDrawKw: 5,
                storageCapBonus: 100,
                effects: { produce: { water: 28 } },
            },
            B: {
                id: 'B',
                name: '重力蓄水稳压塔',
                description: '低耗电巨型储水罐，兼顾极高仓储上限与全营防火抗旱。',
                cost: { alloy: 9, wood: 14 },
                buildDays: 3,
                workerSlots: 1,
                powerDrawKw: 1,
                storageCapBonus: 160,
                effects: { produce: { water: 20 }, morale: 3 },
            },
        },
    },
    {
        id: 'trade_post',
        requiredTechId: 'soc_trade_cipher',
        name: '商队驿站',
        category: 'facility',
        ability: 'cha',
        maxModSlots: 2,
        powerDrawKw: 1,
        noise: 3,
        pollution: 0,
        description: '设于闸口的过境商队歇脚点，赚取废土信用券并享商队交易折扣。',
        levels: [
            { level: 1, cost: { wood: 14, scrap: 8 }, buildDays: 2, workerSlots: 1, effects: { produce: { scrip: 4 }, morale: 2 } },
            { level: 2, cost: { wood: 16, alloy: 4, component: 2 }, buildDays: 2, workerSlots: 2, effects: { produce: { scrip: 8 }, morale: 4 } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '黑市情报交易所',
                description: '高溢价流通稀有零件与外部威胁情报。',
                cost: { alloy: 6, scrip: 12 },
                buildDays: 2,
                workerSlots: 2,
                powerDrawKw: 2,
                effects: { produce: { scrip: 14, component: 1 }, morale: 3 },
            },
            B: {
                id: 'B',
                name: '区域商队集散站',
                description: '稳健大宗货栈，持续带来信用券、口粮与营地人气。',
                cost: { wood: 20, alloy: 6, scrip: 8 },
                buildDays: 2,
                workerSlots: 2,
                powerDrawKw: 2,
                storageCapBonus: 60,
                effects: { produce: { scrip: 11, food: 4 }, morale: 6 },
            },
        },
    },
    {
        id: 'design_studio',
        requiredTechId: 'eng_precision_machining',
        name: '工程设计室',
        category: 'facility',
        ability: 'int',
        maxModSlots: 2,
        powerDrawKw: 3,
        noise: 1,
        pollution: 0,
        customBlueprintCapBonus: 5,
        description: '绘图台、测绘仪与旧世资料柜，解锁高级科技与 AI 蓝图创意容量。',
        levels: [
            { level: 1, cost: { wood: 14, scrap: 10, component: 2 }, buildDays: 2, workerSlots: 1, customBlueprintCapBonus: 5, effects: { morale: 2 } },
            { level: 2, cost: { alloy: 6, component: 5 }, buildDays: 2, workerSlots: 2, customBlueprintCapBonus: 12, effects: { morale: 4, produce: { component: 1 } }, powerDrawKw: 4 },
        ],
        branches: {
            A: {
                id: 'A',
                name: '逆向拆解实验室',
                description: '专攻旧世遗物逆向工程与能源核解析。',
                cost: { alloy: 8, component: 8, chemical: 3 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 6,
                customBlueprintCapBonus: 20,
                effects: { morale: 4, produce: { component: 3 } },
            },
            B: {
                id: 'B',
                name: '废土总工院',
                description: '取消创意蓝图名额限制，全面提升全营工业建造与研发速度。',
                cost: { alloy: 10, component: 6, scrip: 10 },
                buildDays: 3,
                workerSlots: 2,
                powerDrawKw: 5,
                customBlueprintCapBonus: 99,
                effects: { morale: 7 },
            },
        },
    },
    {
        id: 'radar_station',
        requiredTechId: 'mil_radar_warning',
        name: '雷达侦察站',
        category: 'defense',
        ability: 'wis',
        maxModSlots: 2,
        powerDrawKw: 6,
        noise: 3,
        pollution: 0,
        description: '旋转预警雷达与无线电测向台，大幅提早识破来袭威胁。',
        levels: [
            { level: 1, cost: { alloy: 6, component: 5, scrap: 10 }, buildDays: 2, workerSlots: 1, powerDrawKw: 6, effects: { defense: 14 } },
            { level: 2, requires: { techId: 'soc_relay_network' }, cost: { alloy: 8, component: 7 }, buildDays: 2, workerSlots: 1, powerDrawKw: 8, effects: { defense: 26, morale: 3 } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '早预警广域雷达',
                description: '全境扫描阵列，提前 48 小时锁定袭击路线与禁区信号。',
                cost: { alloy: 10, component: 9 },
                buildDays: 3,
                workerSlots: 1,
                powerDrawKw: 10,
                noise: 4,
                effects: { defense: 38, morale: 5 },
            },
            B: {
                id: 'B',
                name: '电子干扰监听站',
                description: '截获掠夺帮派通讯并干扰敌方协同，削弱每次来袭强度。',
                cost: { alloy: 8, component: 10, core_cell: 1 },
                buildDays: 3,
                workerSlots: 1,
                powerDrawKw: 9,
                noise: 2,
                effects: { defense: 44, morale: 4 },
            },
        },
    },
    {
        id: 'auto_turret',
        requiredTechId: 'mil_sentry_turret',
        name: '自动哨戒塔',
        category: 'defense',
        ability: 'dex',
        maxModSlots: 2,
        powerDrawKw: 5,
        noise: 4,
        pollution: 0,
        description: '零人工值守的电动自动机枪炮台，通电即提供高额防线火力。',
        levels: [
            { level: 1, cost: { alloy: 8, component: 5 }, buildDays: 2, workerSlots: 0, powerDrawKw: 5, effects: { defense: 28 } },
            { level: 2, requires: { techId: 'mil_integrated_firenet' }, cost: { alloy: 10, component: 7, chemical: 2 }, buildDays: 2, workerSlots: 0, powerDrawKw: 7, effects: { defense: 48 } },
        ],
        branches: {
            A: {
                id: 'A',
                name: '加特林火网炮台',
                description: '六管旋转机枪与弹链供弹系统，极高正面拦截火力。',
                cost: { alloy: 14, component: 8, chemical: 4 },
                buildDays: 3,
                workerSlots: 0,
                powerDrawKw: 8,
                noise: 7,
                effects: { defense: 78 },
            },
            B: {
                id: 'B',
                name: '电弧脉冲拦截塔',
                description: '高压脉冲放电弧，无弹药损耗并有效瘫痪重甲敌群。',
                cost: { alloy: 10, component: 10, core_cell: 1 },
                buildDays: 3,
                workerSlots: 0,
                powerDrawKw: 11,
                noise: 5,
                effects: { defense: 84 },
            },
        },
    },
    {
        id: 'storage_hub',
        requiredTechId: 'eng_manual_salvage',
        name: '仓储枢纽',
        category: 'facility',
        ability: 'str',
        maxModSlots: 2,
        powerDrawKw: 1,
        storageCapBonus: 80,
        noise: 1,
        pollution: 0,
        adjacencyAura: Object.freeze({ prodMult: 0.15 }),
        description: '集中化货架与滑轨中转库，大幅扩容仓储并对相邻设施提供 +15% 效率光环。',
        levels: [
            { level: 1, cost: { wood: 14, scrap: 10 }, buildDays: 2, workerSlots: 0, storageCapBonus: 80, effects: {} },
            { level: 2, cost: { wood: 16, alloy: 6, component: 2 }, buildDays: 2, workerSlots: 0, storageCapBonus: 160, effects: {} },
        ],
        branches: {
            A: {
                id: 'A',
                name: '冷链恒温粮仓',
                description: '恒温保鲜库，大幅提升仓储并对相邻农牧/伙房额外增产。',
                cost: { alloy: 8, component: 5 },
                buildDays: 2,
                workerSlots: 0,
                powerDrawKw: 4,
                storageCapBonus: 220,
                adjacencyAura: Object.freeze({ prodMult: 0.22 }),
                effects: { morale: 3 },
            },
            B: {
                id: 'B',
                name: '自动化分拣物流库',
                description: '全向传送轨，极大扩展仓储上限并强化相邻重工产线效率。',
                cost: { alloy: 10, component: 7 },
                buildDays: 2,
                workerSlots: 0,
                powerDrawKw: 3,
                storageCapBonus: 280,
                adjacencyAura: Object.freeze({ prodMult: 0.25 }),
                effects: {},
            },
        },
    },
    {
        id: 'thermal_hub',
        requiredTechId: 'eng_geothermal_drilling',
        name: '热力枢纽',
        category: 'facility',
        ability: 'con',
        maxModSlots: 2,
        powerDrawKw: 3,
        fuelUpkeep: 1,
        heatOutput: 24,
        noise: 3,
        pollution: 2,
        adjacencyAura: Object.freeze({ heatBonus: 10, powerSaveRatio: 0.1 }),
        description: '区域供暖换热中枢，覆盖所在分区供暖并对相邻地块提供 +10 热力与 -10% 节能光环。',
        levels: [
            { level: 1, cost: { alloy: 5, scrap: 12, wood: 8 }, buildDays: 2, workerSlots: 0, powerDrawKw: 3, fuelUpkeep: 1, heatOutput: 24, effects: {} },
            { level: 2, cost: { alloy: 8, component: 4 }, buildDays: 2, workerSlots: 0, powerDrawKw: 4, fuelUpkeep: 1, heatOutput: 40, effects: {} },
        ],
        branches: {
            A: {
                id: 'A',
                name: '地热循环泵站',
                description: '深钻地热井，零燃料消耗持续输出稳定热源与微弱发电。',
                cost: { alloy: 12, component: 8, core_cell: 1 },
                buildDays: 3,
                workerSlots: 1,
                powerGenKw: 6,
                powerDrawKw: 0,
                fuelUpkeep: 0,
                heatOutput: 58,
                noise: 2,
                pollution: 0,
                adjacencyAura: Object.freeze({ heatBonus: 16, powerSaveRatio: 0.15 }),
                effects: { morale: 3 },
            },
            B: {
                id: 'B',
                name: '全区蒸汽管网中枢',
                description: '高压蒸汽管道贯通整片分区，极寒期将冻伤风险压降至零。',
                cost: { alloy: 12, component: 6, scrap: 12 },
                buildDays: 3,
                workerSlots: 0,
                powerDrawKw: 4,
                fuelUpkeep: 2,
                heatOutput: 70,
                noise: 4,
                pollution: 2,
                adjacencyAura: Object.freeze({ heatBonus: 20, powerSaveRatio: 0.12 }),
                effects: { morale: 2 },
            },
        },
    },
].map(def => def.requiredTechId ? { ...def, requiredBlueprintId: `bp_building_${def.id}` } : def));

export const V2_BUILDINGS_BY_ID = Object.freeze(
    Object.fromEntries(V2_BUILDING_CATALOG.map((b) => [b.id, b])),
);

const cachedConfigBuildingMap = new WeakMap();

function hasIndustryAccess(def, state, customRegistry, levelTechId, blueprintIds) {
    if (!state || !def || def.lockedByResearch) return false;
    const entry = customRegistry?.byId?.[def.id] ?? state.customRegistry?.byId?.[def.id];
    if (entry?.lockedByResearch) return false;
    const unlocked = (state.tech || state).unlockedIds;
    const hasTech = (id) => !id || (Array.isArray(unlocked) && unlocked.includes(id));
    if (!hasTech(levelTechId)) return false;
    return hasTech(def.requiredTechId) || Boolean(def.requiredBlueprintId
        && (blueprintIds ?? collectUnlockedBlueprintIds(state)).has(def.requiredBlueprintId));
}

export function isBuildingUnlocked(def, state, level = def?.levels?.[0], customRegistry) {
    return hasIndustryAccess(def, state, customRegistry, level?.requires?.techId);
}

// 同级只接收卡内数值和文案；门槛、分支、解锁效果及等级编号由目录定义。
function mergeBuildingConfig(def, card) {
    const levels = def.levels.slice();
    const overrides = Array.isArray(card.levels) ? card.levels : [];
    overrides.forEach((override, i) => {
        if (!override) return;
        const base = levels[i];
        if (!base) {
            levels[i] = override;
            return;
        }
        const effects = { ...base.effects };
        for (const key of ['produce', 'capacity', 'defense', 'morale', 'heal']) {
            if (override.effects?.[key] != null) effects[key] = override.effects[key];
        }
        const level = { ...base, effects };
        for (const key of ['cost', 'buildDays', 'workerSlots', 'upkeep', 'name', 'description']) {
            if (override[key] != null) level[key] = override[key];
        }
        levels[i] = level;
    });
    return { ...def, name: card.name ?? def.name, description: card.description ?? def.description, levels };
}

export function getBuildingDefV2(buildingId, config = null, customRegistry = null) {
    const id = String(buildingId || '').trim();
    if (!id) return null;
    const customDef = customRegistry?.buildings?.[id] || null;
    if (customDef) return customDef;
    if (config && Array.isArray(config.buildings)) {
        let cfgMap = cachedConfigBuildingMap.get(config);
        if (!cfgMap) {
            cfgMap = new Map();
            for (const b of config.buildings) {
                if (!b || !b.id) continue;
                const v2Def = V2_BUILDINGS_BY_ID[b.id] || null;
                cfgMap.set(b.id, v2Def ? mergeBuildingConfig(v2Def, b) : b);
            }
            cachedConfigBuildingMap.set(config, cfgMap);
        }
        const hit = cfgMap.get(id);
        if (hit) return hit;
    }
    return V2_BUILDINGS_BY_ID[id] || null;
}

// 底层工单和日结不能反向依赖 camp-engine；由营地引擎统一导出同一组岗位规则。
export const UNMANNED_BASE_EFFICIENCY = 0.35;

export function isManufacturingBuilding(buildingId, bDef) {
    return ['workshop', 'smelter', 'machine_shop', 'chem_lab'].includes(buildingId)
        || bDef?.category === 'manufacturing' || bDef?.requiresOperator === true
        || bDef?.customKind === 'custom_recipe' || bDef?.kind === 'custom_recipe';
}

export function resolveBuildingWorkerSlots(bDef, levelDef) {
    if (!levelDef) return 0;
    const slots = Number(levelDef.workerSlots) || 0;
    if (slots < 1 && !isManufacturingBuilding(bDef?.id, bDef)) return 0;
    const level = levelDef.level ?? (bDef?.levels?.indexOf(levelDef) + 1 || 1);
    return Math.max(slots, level >= 2 ? 3 : 2);
}

export function getEffectiveBuildingLevelDef(buildingId, level = 1, branch = null, config = null, customRegistry = null) {
    const bDef = getBuildingDefV2(buildingId, config, customRegistry);
    if (!bDef) return null;
    const lv = Math.max(1, Number(level) || 1);
    const br = lv >= 3 && branch && bDef.branches?.[branch];
    const lvDef = br || bDef.levels?.[lv - 1] || bDef.levels?.at(-1);
    if (!lvDef) return null;
    const effective = { ...lvDef, level: lv, effects: lvDef.effects || {} };
    if (br) {
        effective.branch = branch;
        const unlock = bDef.levels?.[lv - 1]?.effects?.unlock;
        if (unlock) effective.effects = { ...effective.effects, unlock };
    }
    effective.workerSlots = resolveBuildingWorkerSlots(bDef, effective);
    return effective;
}

// ---------------------------------------------------------------------------
// 3. 24 种原生设施改装插件目录（每座建筑 1–2 个插件槽，支持拆装转移）
// ---------------------------------------------------------------------------
export const FACILITY_MODS_CATALOG = Object.freeze([
    { id: 'carbon_filter', name: '活性炭滤芯', category: 'water', cost: { wood: 4, scrap: 3 }, allowedCategories: ['production', 'facility'], description: '净水产出 +25%，酸雨耐久损耗 -30%', effects: { prodMult: 0.25, acidWearMult: 0.7 } },
    { id: 'muffler', name: '静音消声器', category: 'noise', cost: { scrap: 5, component: 1 }, allowedCategories: ['all'], description: '设施噪音 -50%（至少降 4 点）', effects: { noiseMult: 0.5, noiseFlat: -4 } },
    { id: 'thermal_lining', name: '隔热内衬', category: 'thermal', cost: { wood: 6, scrap: 4 }, allowedCategories: ['all'], description: '隔热 +12，极寒磨损 -30%', effects: { insulation: 12, freezeWearMult: 0.7 } },
    { id: 'hv_fence', name: '高压电网', category: 'defense', cost: { alloy: 3, component: 2 }, allowedCategories: ['wall', 'defense'], description: '防线防御 +10，功耗 +2kW，噪音 +2', effects: { defense: 10, powerDrawKw: 2, noiseFlat: 2 } },
    { id: 'auto_arm', name: '自动化机械臂', category: 'industry', cost: { alloy: 4, component: 3 }, allowedCategories: ['production', 'facility'], description: '岗位与加工效率 +20%，功耗 +2kW', effects: { effMult: 0.2, powerDrawKw: 2 } },
    { id: 'vinyl_player', name: '黑胶唱机', category: 'morale', cost: { scrap: 4, component: 1 }, allowedCategories: ['shelter', 'facility', 'medical'], description: '每日士气 +3，略微增加 1 点噪音', effects: { morale: 3, noiseFlat: 1 } },
    { id: 'searchlight', name: '探照灯组', category: 'defense', cost: { scrap: 5, component: 2 }, allowedCategories: ['wall', 'defense', 'facility'], description: '防御 +8，预警增强，功耗 +2kW', effects: { defense: 8, intelBonus: 1, powerDrawKw: 2 } },
    { id: 'acid_canopy', name: '防酸棚顶', category: 'weather', cost: { alloy: 3, wood: 4 }, allowedCategories: ['all'], description: '酸雨耐久损耗 -65%，护住设施不锈蚀', effects: { acidWearMult: 0.35 } },
    { id: 'solar_panel', name: '光伏补电板', category: 'power', cost: { alloy: 2, component: 3 }, allowedCategories: ['all'], description: '屋顶补电 +4kW（沙暴期出力减半）', effects: { powerGenKw: 4, isSolar: true } },
    { id: 'heat_exchanger', name: '余热回收器', category: 'thermal', cost: { alloy: 3, component: 2 }, allowedCategories: ['facility', 'production'], description: '回收余热 +8，采暖燃料省 25%', effects: { heatOutput: 8, fuelSaveRatio: 0.25 } },
    { id: 'dust_seal', name: '防尘密闭阀', category: 'weather', cost: { scrap: 4, component: 1 }, allowedCategories: ['all'], description: '沙暴损耗 -60%，机械效率 +10%', effects: { dustWearMult: 0.4, effMult: 0.1 } },
    { id: 'reinforced_frame', name: '加固钢架', category: 'structure', cost: { alloy: 4, scrap: 4 }, allowedCategories: ['all'], description: '防御 +6，日常耐久损耗 -35%', effects: { defense: 6, wearMult: 0.65 } },
    { id: 'precision_jig', name: '精密夹具', category: 'industry', cost: { alloy: 3, component: 3 }, allowedCategories: ['facility', 'production'], description: '加工产出 +25%，工单效率提升', effects: { prodMult: 0.25, billYieldMult: 0.2 } },
    { id: 'bio_catalyst', name: '生物催化槽', category: 'chem', cost: { chemical: 3, component: 2 }, allowedCategories: ['production', 'medical', 'facility'], description: '化工/沼气/制药产出 +30%', effects: { prodMult: 0.3 } },
    { id: 'capacitor_bank', name: '稳压电容组', category: 'power', cost: { component: 3, chemical: 1 }, allowedCategories: ['all'], description: '蓄电上限 +12kWh，功耗 -1kW', effects: { batteryCapKw: 12, powerDrawKw: -1 } },
    { id: 'drip_irrigation', name: '滴灌节水网', category: 'farm', cost: { scrap: 4, component: 1 }, allowedCategories: ['production'], description: '农田产出 +15%，省水防旱', effects: { prodMult: 0.15, waterSaveRatio: 0.5 } },
    { id: 'trauma_lamp', name: '无影手术灯', category: 'medical', cost: { component: 2, alloy: 2 }, allowedCategories: ['medical'], description: '医疗治疗力 +12，功耗 +1kW', effects: { heal: 12, powerDrawKw: 1 } },
    { id: 'cargo_rack', name: '重载货架', category: 'logistics', cost: { wood: 6, scrap: 4 }, allowedCategories: ['facility', 'shelter'], description: '仓储上限 +35', effects: { storageCapBonus: 35 } },
    { id: 'bunker_slit', name: '堡垒射孔', category: 'defense', cost: { alloy: 4, wood: 4 }, allowedCategories: ['wall', 'defense'], description: '防御 +12，掩蔽减噪 -1', effects: { defense: 12, noiseFlat: -1 } },
    { id: 'scrub_chimney', name: '废气洗气塔', category: 'ecology', cost: { alloy: 3, chemical: 2 }, allowedCategories: ['production', 'facility'], description: '污染 -60%，改善士气 +1，功耗 +1kW', effects: { pollutionMult: 0.4, morale: 1, powerDrawKw: 1 } },
    { id: 'backup_dynamo', name: '手摇应急电机', category: 'power', cost: { scrap: 6, component: 1 }, allowedCategories: ['all'], description: '应急发电 +2kW，断电时仍保底 40% 运转', effects: { powerGenKw: 2, unpoweredFloor: 0.4 } },
    { id: 'radio_booster', name: '短波信号放大器', category: 'intel', cost: { component: 3, scrap: 4 }, allowedCategories: ['defense', 'facility'], description: '预警与外交信号 +1，功耗 +1kW', effects: { intelBonus: 1, powerDrawKw: 1 } },
    { id: 'insulated_pipe', name: '保温蒸汽管', category: 'thermal', cost: { alloy: 3, scrap: 4 }, allowedCategories: ['all'], description: '产热 +10，邻接热力辐射 +4', effects: { heatOutput: 10, adjHeatBonus: 4 } },
    { id: 'lube_feeder', name: '自动注油器', category: 'maintenance', cost: { component: 2, fuel: 2 }, allowedCategories: ['all'], description: '每日自动保养 +4 耐久，损耗 -30%', effects: { autoRepair: 4, wearMult: 0.7 } },
]);

export const FACILITY_MODS_BY_ID = Object.freeze(
    Object.fromEntries(FACILITY_MODS_CATALOG.map((m) => [m.id, m])),
);

export function getFacilityModDef(modId, customRegistry = null) {
    const id = String(modId || '').trim();
    if (!id) return null;
    return customRegistry?.mods?.[id] || FACILITY_MODS_BY_ID[id] || null;
}

export function computeLotModBonuses(lot, customRegistry = null) {
    const out = {
        mods: [],
        prodMult: 0,
        effMult: 0,
        billYieldMult: 0,
        defense: 0,
        heal: 0,
        morale: 0,
        powerGenKw: 0,
        solarGenKw: 0,
        powerDrawKw: 0,
        batteryCapKw: 0,
        heatOutput: 0,
        adjHeatBonus: 0,
        insulation: 0,
        noiseFlat: 0,
        noiseMult: 1,
        pollutionMult: 1,
        wearMult: 1,
        acidWearMult: 1,
        dustWearMult: 1,
        freezeWearMult: 1,
        fuelSaveRatio: 0,
        storageCapBonus: 0,
        autoRepair: 0,
        unpoweredFloor: 0,
        intelBonus: 0,
    };
    const modIds = Array.isArray(lot?.mods) ? lot.mods : [];
    for (const mId of modIds) {
        const def = getFacilityModDef(mId, customRegistry);
        if (!def) continue;
        out.mods.push(def);
        const e = def.effects || {};
        out.prodMult += Number(e.prodMult) || 0;
        out.effMult += Number(e.effMult) || 0;
        out.billYieldMult += Number(e.billYieldMult) || 0;
        out.defense += Number(e.defense) || 0;
        out.heal += Number(e.heal) || 0;
        out.morale += Number(e.morale) || 0;
        if (e.isSolar) out.solarGenKw += Number(e.powerGenKw) || 0;
        else out.powerGenKw += Number(e.powerGenKw) || 0;
        out.powerDrawKw += Number(e.powerDrawKw) || 0;
        out.batteryCapKw += Number(e.batteryCapKw) || 0;
        out.heatOutput += Number(e.heatOutput) || 0;
        out.adjHeatBonus += Number(e.adjHeatBonus) || 0;
        out.insulation += Number(e.insulation) || 0;
        out.noiseFlat += Number(e.noiseFlat) || 0;
        if (Number.isFinite(Number(e.noiseMult))) out.noiseMult *= Number(e.noiseMult);
        if (Number.isFinite(Number(e.pollutionMult))) out.pollutionMult *= Number(e.pollutionMult);
        if (Number.isFinite(Number(e.wearMult))) out.wearMult *= Number(e.wearMult);
        if (Number.isFinite(Number(e.acidWearMult))) out.acidWearMult *= Number(e.acidWearMult);
        if (Number.isFinite(Number(e.dustWearMult))) out.dustWearMult *= Number(e.dustWearMult);
        if (Number.isFinite(Number(e.freezeWearMult))) out.freezeWearMult *= Number(e.freezeWearMult);
        out.fuelSaveRatio = Math.min(0.6, out.fuelSaveRatio + (Number(e.fuelSaveRatio) || 0));
        out.storageCapBonus += Number(e.storageCapBonus) || 0;
        out.autoRepair += Number(e.autoRepair) || 0;
        out.unpoweredFloor = Math.max(out.unpoweredFloor, Number(e.unpoweredFloor) || 0);
        out.intelBonus += Number(e.intelBonus) || 0;
    }
    return out;
}

// ---------------------------------------------------------------------------
// 4. 营地配方：按产出去向决定即时制作或日结工单，科技节点决定展示纪元。
// ---------------------------------------------------------------------------
function tacticalRecipe({ id, name, description, combatDescription, effects, ...spec }) {
    const itemId = `craft_${id}`;
    return {
        id, name, description, destination: 'tacticalBag', outputs: { [id]: 1 }, itemId, ...spec,
        combatItem: { itemId, name, description: combatDescription || description, effects },
    };
}

export const RECIPES = Object.freeze([
    { id: 'cook_ration', name: '烹制加工军粮', inputs: { food: 3, water: 1 }, outputs: { ration: 3 }, primaryOutput: 'ration', buildings: ['hearth', 'core-fire', 'garden', 'farm', 'workshop'], requiresPower: false },
    { id: 'smelt_alloy', requiredTechId: 'eng_dc_microgrid', name: '熔炼精炼钢材', inputs: { scrap: 4, fuel: 1 }, outputs: { alloy: 2 }, primaryOutput: 'alloy', buildings: ['smelter', 'workshop'], requiresPower: true },
    { id: 'charcoal_fuel', name: '炭化制取燃料', inputs: { wood: 4 }, outputs: { fuel: 2 }, primaryOutput: 'fuel', buildings: ['hearth', 'core-fire', 'smelter', 'biogas_digester', 'workshop'], requiresPower: false },
    { id: 'biogas_fuel', requiredTechId: 'eco_livestock_biogas', name: '沼气提纯燃料', inputs: { food: 2, water: 1 }, outputs: { fuel: 3 }, primaryOutput: 'fuel', buildings: ['biogas_digester'], requiresPower: false },
    { id: 'craft_component', requiredTechId: 'eng_precision_machining', name: '车削精密零件', inputs: { alloy: 2, scrap: 2 }, outputs: { component: 2 }, primaryOutput: 'component', buildings: ['machine_shop', 'workshop'], requiresPower: true },
    { id: 'brew_chemical', requiredTechId: 'eco_bio_fermentation', name: '提炼化工药剂', inputs: { water: 2, wood: 2 }, outputs: { chemical: 2 }, primaryOutput: 'chemical', buildings: ['chem_lab', 'medical', 'clinic', 'workshop'], requiresPower: false },
    { id: 'synth_medicine', requiredTechId: 'eco_bio_fermentation', name: '合成外科急救包', inputs: { chemical: 2, water: 1 }, outputs: { medicine: 2 }, primaryOutput: 'medicine', buildings: ['chem_lab', 'medical', 'clinic'], requiresPower: false },
    { id: 'salvage_to_parts', requiredTechId: 'eng_manual_salvage', name: '精拆废料制件', inputs: { scrap: 5, wood: 2 }, outputs: { alloy: 1, component: 1 }, primaryOutput: 'component', buildings: ['salvage_shed', 'workshop'], requiresPower: false },
    { id: 'distill_water', name: '煮沸蒸馏净水', inputs: { wood: 2 }, outputs: { water: 4 }, primaryOutput: 'water', buildings: ['hearth', 'core-fire', 'well', 'water_tower'], requiresPower: false },
    { id: 'fortify_ammo_scrip', requiredTechId: 'mil_blackpowder_incendiary', name: '军械外销换券', inputs: { alloy: 1, chemical: 1 }, outputs: { scrip: 4 }, primaryOutput: 'scrip', buildings: ['trade_post', 'workshop'], requiresPower: false },
    { id: 'trade_goods_scrip', requiredTechId: 'soc_trade_cipher', name: '打包货品换券', inputs: { ration: 2, wood: 3 }, outputs: { scrip: 3 }, primaryOutput: 'scrip', buildings: ['trade_post'], requiresPower: false },
    { id: 'assemble_core_cell', minLevel: 2, requiredTechId: 'eng_automated_lines', name: '封装旧世能源核', inputs: { alloy: 4, component: 4, chemical: 3, fuel: 4 }, outputs: { core_cell: 1 }, primaryOutput: 'core_cell', buildings: ['machine_shop', 'design_studio', 'workshop'], requiresPower: true },
    { id: 'recycle_wood_scrap', requiredTechId: 'eng_manual_salvage', name: '废料综合回炉', inputs: { wood: 3, scrap: 3 }, outputs: { alloy: 1, fuel: 1 }, primaryOutput: 'alloy', buildings: ['smelter', 'workshop', 'salvage_shed'], requiresPower: false },
    { id: 'field_fertilizer', requiredTechId: 'eco_acid_greenhouse', name: '化肥催产口粮', inputs: { chemical: 1, water: 1 }, outputs: { food: 4 }, primaryOutput: 'food', buildings: ['garden', 'farm', 'chem_lab'], requiresPower: false },
    // 工坊高级配方：两个专精分支均继承 Lv.2 的工艺。
    { id: 'master_handcrafted_component', name: '废铁手搓精密零件', buildings: ['workshop'], minLevel: 2, requiredTechId: 'mil_armor_welding', inputs: { scrap: 6 }, outputs: { component: 1 } },
    { id: 'master_zero_chem_medkit', name: '无化工野战急救包', buildings: ['workshop'], minLevel: 2, requiredTechId: 'eco_bio_fermentation', inputs: { water: 2, food: 2 }, outputs: { medicine: 1 } },
    { id: 'master_low_cost_fortify', name: '榫卯省料加固维护', buildings: ['workshop'], minLevel: 2, requiredTechId: 'soc_camp_charter', inputs: { wood: 2, scrap: 1 }, outputs: { repairPoints: 45 } },
    { id: 'master_high_yield_ration', name: '高产浓缩军粮', buildings: ['workshop'], minLevel: 2, requiredTechId: 'eco_hydroponic_tower', inputs: { food: 2, water: 1 }, outputs: { ration: 3 } },
    { id: 'master_intel_brokerage', name: '暗线情报换券', buildings: ['workshop'], minLevel: 2, requiredTechId: 'soc_relay_network', inputs: { wood: 1 }, outputs: { scrip: 2 } },
    { id: 'master_precision_munitions', name: '精工复装战术弹药', buildings: ['workshop'], minLevel: 2, requiredTechId: 'mil_armor_welding', inputs: { scrap: 3, fuel: 1 }, outputs: { ammo: 1, alloy: 1 } },
    {
        id: 'hot_meal', buildings: ['hearth', 'core-fire'],
        name: '战前热餐',
        destination: 'battleBuff', outputs: { hot_meal: 1 },
        shortTag: '全员 HP+14 · 首回合+1费',
        description: '火塘现煮热汤配干粮：下一场战斗全员最大生命 +14、主角首回合能量 +1（战后消耗）。',
        inputs: { food: 3, water: 2 },
        maxStack: 1,
        battleBuff: {
            id: 'hot_meal',
            name: '热餐饱腹',
            maxHpBonus: 14,
            startEnergy: 1,
        },
    },
    tacticalRecipe({
        id: 'cloth_bandage', buildings: ['hearth', 'core-fire', 'medical', 'clinic'], name: '布条绷带', supplyKey: 'bandage',
        shortTag: '回复12生命', description: '用浸药布条包扎伤口，恢复 12 点生命。',
        inputs: { wood: 2, medicine: 1 }, maxStack: 5,
        effects: [{ op: 'heal', amount: 12, target: 'self' }],
    }),
    tacticalRecipe({
        id: 'trail_ration', buildings: ['hearth', 'core-fire'], name: '行军干粮', supplyKey: 'ration',
        shortTag: '回复6生命 · 格挡+4', description: '补充体力，恢复 6 点生命并获得 4 点格挡。',
        inputs: { food: 2, wood: 1 }, maxStack: 5,
        effects: [{ op: 'heal', amount: 6, target: 'self' }, { op: 'block', amount: 4, target: 'self' }],
    }),
    tacticalRecipe({
        id: 'frag_grenade', buildings: ['workshop'],
        requiredTechId: 'mil_blackpowder_incendiary',
        requiredBlueprintId: 'bp_frag_grenade',
        supplyKey: 'grenade',
        name: '废土破片雷',
        shortTag: '全体14伤 · 易伤×2',
        description: '铁管填充钉片与黑火药的土制手雷，投入战场造成全体 14 点伤害并施加 2 层易伤。',
        inputs: { scrap: 4, wood: 2 },
        maxStack: 3,
        combatDescription: '对全体敌人造成 14 点伤害并施加 2 层易伤。',
        effects: [
            { op: 'damage', amount: 14, target: 'all-enemies' },
            { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' },
        ],
    }),
    tacticalRecipe({
        id: 'caltrops', buildings: ['hearth', 'core-fire', 'workshop'],
        supplyKey: 'caltrops',
        name: '铁蒺藜阵',
        shortTag: '格挡+12 · 荆棘×3',
        description: '弯折钢筋焊制的阻截钉阵，获得 12 点格挡与 3 层荆棘反伤。',
        inputs: { scrap: 3, wood: 2 },
        maxStack: 3,
        combatDescription: '主角获得 12 点格挡与 3 层荆棘反伤。',
        effects: [
            { op: 'block', amount: 12, target: 'self' },
            { op: 'status', status: 'thorns', stacks: 3, target: 'self' },
        ],
    }),
    tacticalRecipe({
        id: 'stim_shot', buildings: ['medical', 'clinic', 'chem_lab'],
        requiredTechId: 'eco_bio_fermentation',
        requiredBlueprintId: 'bp_stim_shot',
        supplyKey: 'stim',
        name: '肾上腺素针',
        shortTag: '抽2牌 · +2费 · 力量+2',
        description: '浓缩战地急救兴奋剂，立刻抽 2 张牌、回复 2 点能量并获得 2 层力量。',
        inputs: { medicine: 2 },
        maxStack: 3,
        combatDescription: '立刻获得 2 点能量、抽 2 张牌并赋予 2 层力量。',
        effects: [
            { op: 'energy', amount: 2 },
            { op: 'draw', amount: 2 },
            { op: 'status', status: 'strength', stacks: 2, target: 'self' },
        ],
    }),
    tacticalRecipe({
        id: 'smoke_bomb', buildings: ['hearth', 'core-fire', 'workshop'],
        supplyKey: 'smoke_bomb',
        name: '烟雾遮蔽弹',
        shortTag: '格挡+10 · 全体虚弱×2',
        description: '简易硝烟罐，拉环后立刻获得 10 点格挡并令全体敌人虚弱 2 回合。',
        inputs: { scrap: 2, wood: 3 },
        maxStack: 3,
        combatDescription: '获得 10 点格挡并令全体敌人陷入 2 层虚弱。',
        effects: [
            { op: 'block', amount: 10, target: 'self' },
            { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' },
        ],
    }),
    tacticalRecipe({
        id: 'ammo_pack', buildings: ['hearth', 'core-fire', 'workshop'], name: '复装弹药', supplyKey: 'ammo', supplyGrant: 3,
        requiredTechId: 'mil_blackpowder_incendiary', requiredBlueprintId: 'bp_ammo_pack',
        shortTag: '探险弹药×3', description: '每包提供 3 发探险弹药，整包用于战斗时造成 11 点伤害。',
        inputs: { scrap: 3, chemical: 1 }, maxStack: 6,
        effects: [{ op: 'damage', amount: 11, target: 'enemy' }],
    }),
    tacticalRecipe({
        id: 'flashbang', buildings: ['workshop'], name: '震撼闪光弹', supplyKey: 'flashbang',
        requiredTechId: 'mil_blackpowder_incendiary', requiredBlueprintId: 'bp_flashbang',
        shortTag: '全体6伤 · 虚弱×2', description: '对全体敌人造成 6 点伤害并施加 2 层虚弱。',
        inputs: { scrap: 3, chemical: 1 }, maxStack: 3,
        effects: [
            { op: 'damage', amount: 6, target: 'all-enemies' },
            { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' },
        ],
    }),
].map(recipe => Object.freeze({
    destination: 'resources', minLevel: 1,
    era: recipe.requiredTechId ? BACKBONE_TECH_MAP[recipe.requiredTechId].era : 1,
    ...(recipe.requiredTechId ? { requiredBlueprintId: `bp_${recipe.id}` } : {}),
    ...recipe,
})));

const recipesById = new Map(RECIPES.map(recipe => [recipe.id, recipe]));

export function getRecipe(recipeId, registry) {
    const id = String(recipeId || '').trim();
    return registry?.recipes && Object.hasOwn(registry.recipes, id)
        ? registry.recipes[id] : recipesById.get(id) || null;
}

export function collectUnlockedBlueprintIds(state) {
    const ids = new Set();
    const tech = state?.tech || state;
    for (const list of [state?.tech?.unlockedBlueprints, state?.camp?.unlockedBlueprints, state?.unlockedBlueprints]) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
            const id = typeof entry === 'string' ? entry : entry?.blueprintId || entry?.id;
            if (typeof id === 'string' && id && !entry?.lockedByResearch && !entry?.pendingParent) ids.add(id);
        }
    }
    // 普通残骸不等于图纸；仅接受有明确图纸标记的掉落。
    for (const list of [tech?.relicInventory, state?.protagonist?.bagItems]) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            if (item?.lockedByResearch || item?.pendingParent) continue;
            const id = typeof item === 'string' ? item : item?.id;
            if (item?.blueprintId) ids.add(item.blueprintId);
            else if (typeof id === 'string' && id.startsWith('bp_')) ids.add(id);
            else if (typeof item?.itemId === 'string' && item.itemId.startsWith('bp_')) ids.add(item.itemId);
        }
    }
    const registry = state?.customRegistry;
    for (const [id, bp] of Object.entries(registry?.byId || {})) {
        if (bp && !bp.lockedByResearch && !bp.pendingParent && !registry.removedIds?.includes(id)) ids.add(id);
    }
    return ids;
}

export function getDurabilityStatus(durability) {
    const d = Number.isFinite(Number(durability)) ? clamp(Number(durability), 0, 100) : 100;
    if (d < 15) return { durability: d, status: 'halted', mult: 0, label: '故障停机' };
    if (d < 40) return { durability: d, status: 'degraded', mult: 0.5, label: '磨损降效' };
    if (d < 80) return { durability: d, status: 'worn', mult: round2(Math.max(0.65, (d + 20) / 100)), label: '轻度磨损' };
    return { durability: d, status: 'good', mult: 1.0, label: '运行良好' };
}

export function isRecipeUnlocked(recipe, state, blueprintIds, registry) {
    return hasIndustryAccess(recipe, state, registry, null, blueprintIds);
}

// 每次渲染或结算共享地块索引；只在确需图纸时读取一次背包和注册表。
export function createRecipeContext(state, config, registry = state?.customRegistry, power = state?.camp?.grid?.ratio) {
    const camp = state?.camp;
    const stations = new Map();
    for (const lot of Object.values(camp?.lots || {})) {
        const id = lot?.building?.buildingId;
        if (!id) continue;
        if (!stations.has(id)) stations.set(id, []);
        stations.get(id).push(lot);
    }
    let blueprints;
    return {
        state, config, registry, power, stations,
        get blueprintIds() { return blueprints ??= collectUnlockedBlueprintIds(state); },
    };
}

function missingInputs(resources, inputs) {
    const missing = [];
    for (const [id, need] of Object.entries(inputs)) {
        const have = Number(resources?.[id]) || 0;
        if (have + 1e-9 < need) missing.push({ id, have, need });
    }
    return missing;
}

// 可挂单只要求工艺与指定设施达标；实际生产另需岗位、电力和本批原料。
export function checkRecipe(recipe, context, op, lotId) {
    const { state, registry, stations, config, power } = context;
    const camp = state?.camp;
    if (!recipe?.id || !recipe.name || !Array.isArray(recipe.buildings) || !recipe.buildings.length
        || !recipe.inputs || !recipe.outputs || !(recipe.minLevel >= 1)) {
        return { ok: false, reason: 'unknown-recipe' };
    }
    const production = recipe.destination === 'resources';
    if (production ? op !== 'bill-set' : op !== 'camp-craft'
        || !['tacticalBag', 'battleBuff'].includes(recipe.destination)) {
        return { ok: false, reason: 'recipe-destination' };
    }
    const unlocked = isRecipeUnlocked(recipe, state, recipe.requiredBlueprintId ? context.blueprintIds : null, registry);
    const resources = camp?.resources;
    let cost = recipe.inputs;
    if (!production && cost.medicine && resources?.medicine == null && resources?.meds != null) {
        const { medicine, ...others } = cost;
        cost = { ...others, meds: medicine };
    }
    const missing = missingInputs(resources, cost);
    let facility = false;
    let hostLot;
    let idleReason = 'no-operational-facility';
    for (const id of recipe.buildings) {
        const lots = stations.get(id);
        if (!lots) continue;
        const def = getBuildingDefV2(id, config, registry);
        for (const lot of lots) {
            if (lotId && lot.id !== lotId) continue;
            const { level, branch } = lot.building;
            if (!(level >= recipe.minLevel)) continue;
            const levelDef = def?.levels?.[level - 1];
            if (!isBuildingUnlocked(def, state, levelDef, registry)) continue;
            if (branch && !isBuildingUnlocked(def, state, def.branches?.[branch], registry)) continue;
            facility = true;
            if (getDurabilityStatus(lot.durability).status === 'halted') continue;
            if (production && (!lot.workers?.length && isManufacturingBuilding(id, def) || lot.efficiencyMult <= 0)) {
                idleReason = 'no-operator';
                continue;
            }
            if (recipe.requiresPower && (lot.powerEnabled === false || power <= 0.05)) {
                idleReason = 'no-power';
                continue;
            }
            hostLot = lot;
            break;
        }
        if (hostLot) break;
    }
    const canSchedule = production && unlocked && facility;
    let reason;
    if (!unlocked) reason = 'recipe-locked';
    else if (!facility) reason = 'requires-building';
    else if (!hostLot) reason = idleReason;
    else if (recipe.destination === 'battleBuff' && camp.battleBuff?.id === recipe.id) reason = 'craft-buff-already-active';
    else if (recipe.destination === 'tacticalBag' && camp.tacticalBag?.[recipe.id] >= recipe.maxStack) reason = 'craft-bag-full';
    else if (missing.length) reason = production ? 'insufficient-inputs' : 'insufficient-resources';
    return { ok: !reason, reason, unlocked, facility, canSchedule, hostLot, cost, missing };
}

export function processProductionBills(camp, bills = null, {
    config = null,
    powerScale = 1,
    workerEfficiency = 1,
    maxBatchesPerBill = 3,
    customRegistry = null,
    state = null,
} = {}) {
    const list = Array.isArray(bills)
        ? bills
        : (Array.isArray(camp?.productionBills) ? camp.productionBills : []);
    const executed = [];
    const skipped = [];
    const totalInputs = {};
    const totalOutputs = {};

    if (!camp || !camp.resources || list.length === 0) {
        return { executed, skipped, totalInputs, totalOutputs };
    }
    ensureV2ResourcesOnCamp(camp);

    const safePower = clamp(Number.isFinite(Number(powerScale)) ? Number(powerScale) : 1, 0, 1.5);
    const safeEff = clamp(Number.isFinite(Number(workerEfficiency)) ? Number(workerEfficiency) : 1, 0.25, 2.5);
    const context = createRecipeContext(state, config, customRegistry ?? state?.customRegistry, safePower);
    const ordered = list
        .filter((b) => b && typeof b === 'object')
        .slice()
        .sort((a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0));

    for (const bill of ordered) {
        if (bill.enabled === false) {
            skipped.push({ id: bill.id, recipeId: bill.recipeId, reason: 'disabled' });
            continue;
        }
        const recipe = getRecipe(bill.recipeId, context.registry);
        const check = checkRecipe(recipe, context, 'bill-set', bill.lotId);
        if (!check.ok && check.reason !== 'insufficient-inputs') {
            skipped.push({ id: bill.id, recipeId: bill.recipeId, reason: check.reason });
            continue;
        }
        const { hostLot } = check;
        const durStat = getDurabilityStatus(hostLot.durability);
        const modBonus = computeLotModBonuses(hostLot, customRegistry);
        const lotEff = hostLot.efficiencyMult ?? 1;
        const effectiveMult = clamp(safeEff * lotEff * durStat.mult * (recipe.requiresPower ? Math.max(0.35, safePower) : 1) * (1 + modBonus.billYieldMult), 0.35, 2.5);
        const batchCap = Math.max(1, Math.round(maxBatchesPerBill * (recipe.requiresPower ? Math.max(0.34, Math.min(1, safePower)) : 1)));

        const mode = ['keep_stock', 'make_count', 'continuous'].includes(bill.mode) ? bill.mode : 'keep_stock';
        const primaryOut = recipe.primaryOutput || Object.keys(recipe.outputs || {})[0] || '';
        const targetAmount = Math.max(0, Number(bill.targetAmount) || 0);

        let batchesDone = 0;
        const billIn = {};
        const billOut = {};

        for (let i = 0; i < batchCap; i += 1) {
            if (mode === 'keep_stock') {
                const have = Number(camp.resources[primaryOut]) || 0;
                if (have >= targetAmount) break;
            } else if (mode === 'make_count') {
                const rem = Number.isFinite(Number(bill.remainingCount)) ? Number(bill.remainingCount) : targetAmount;
                if (rem <= 0) {
                    bill.remainingCount = 0;
                    bill.enabled = false;
                    break;
                }
            }

            if (i === 0 ? check.missing.length : missingInputs(camp.resources, recipe.inputs).length) {
                if (batchesDone === 0) skipped.push({ id: bill.id, recipeId: bill.recipeId, reason: 'insufficient-inputs' });
                break;
            }

            for (const [resId, amt] of Object.entries(recipe.inputs || {})) {
                const need = round2(Number(amt) || 0);
                if (need <= 0) continue;
                camp.resources[resId] = round2(Math.max(0, (Number(camp.resources[resId]) || 0) - need));
                billIn[resId] = round2((billIn[resId] || 0) + need);
                totalInputs[resId] = round2((totalInputs[resId] || 0) + need);
            }

            const yieldScale = effectiveMult >= 1.25 ? 1.25 : 1;
            for (const [resId, amt] of Object.entries(recipe.outputs || {})) {
                const gained = Math.max(1, Math.round((Number(amt) || 0) * yieldScale));
                camp.resources[resId] = round2((Number(camp.resources[resId]) || 0) + gained);
                billOut[resId] = round2((billOut[resId] || 0) + gained);
                totalOutputs[resId] = round2((totalOutputs[resId] || 0) + gained);
            }

            batchesDone += 1;
            if (mode === 'make_count') {
                const curRem = Number.isFinite(Number(bill.remainingCount)) ? Number(bill.remainingCount) : targetAmount;
                bill.remainingCount = Math.max(0, curRem - 1);
                if (bill.remainingCount <= 0) {
                    bill.enabled = false;
                    break;
                }
            }
        }

        if (batchesDone > 0) {
            executed.push({
                id: bill.id,
                recipeId: recipe.id,
                recipeName: recipe.name,
                mode,
                lotId: hostLot.id,
                batches: batchesDone,
                inputs: billIn,
                outputs: billOut,
            });
        }
    }

    return { executed, skipped, totalInputs, totalOutputs };
}

// ---------------------------------------------------------------------------
// 5. 设施每日损耗与自动保养维护（Wear & Auto-Maintenance）
// ---------------------------------------------------------------------------
const HEAVY_FACILITY_IDS = new Set(['smelter', 'machine_shop', 'chem_lab', 'diesel_gen']);
const BASIC_CIVILIAN_FACILITY_IDS = new Set([
    'hearth', 'tent', 'well', 'garden', 'farm', 'salvage_shed', 'medical', 'clinic', 'shelter', 'storage', 'greenhouse', 'kitchen', 'compost',
]);

export function settleFacilityWearAndMaintenance(camp, config = null, {
    weather = null,
    gridReport = null,
    customRegistry = null,
    autoMaintain = true,
    applyChanges = true,
    era = null,
} = {}) {
    const wornLots = [];
    const repairedLots = [];
    const haltedLots = [];
    const degradedLots = [];
    const consumed = {};

    if (!camp || !camp.lots) {
        return { wornLots, repairedLots, haltedLots, degradedLots, consumed };
    }

    const weatherId = String(weather?.id || 'ash_mist');
    const baseWeatherMult = Number.isFinite(Number(weather?.wearMult)) ? Number(weather.wearMult) : 1;
    const eraNum = Number(era);
    const isEra1 = Number.isFinite(eraNum) && eraNum > 0 && eraNum <= 1;

    for (const lot of Object.values(camp.lots)) {
        if (!lot?.building) continue;
        const bId = lot.building.buildingId;
        const bDef = getBuildingDefV2(bId, config, customRegistry);
        const modBonus = computeLotModBonuses(lot, customRegistry);
        const curDur = Number.isFinite(Number(lot.durability)) ? clamp(Number(lot.durability), 0, 100) : 100;

        // 计算当日磨损（基础民生设施与纪元 1 非重工设施回调为在岗 2 / 闲置 1，重工在岗 5 / 闲置 2）
        const isHeavy = HEAVY_FACILITY_IDS.has(bId);
        const isBasicCivilian = !isHeavy && (BASIC_CIVILIAN_FACILITY_IDS.has(bId) || isEra1);
        const isActive = (lot.workers?.length || 0) > 0 || (lot.powerEnabled !== false && ((bDef?.powerDrawKw || 0) > 0 || (bDef?.powerGenKw || 0) > 0));
        let rawWear;
        if (lot.ring === 0) {
            rawWear = 1;
        } else if (isHeavy) {
            rawWear = isActive ? 5 : 2;
        } else if (isBasicCivilian) {
            rawWear = isActive ? 2 : 1;
        } else {
            rawWear = isActive ? 4 : 2;
        }
        if (gridReport?.overloaded && isActive && (bDef?.powerDrawKw || 0) > 0) {
            rawWear += 2;
        }

        let weatherFactor = baseWeatherMult;
        if (weatherId === 'acid_rain') weatherFactor *= modBonus.acidWearMult;
        else if (weatherId === 'dust_storm') weatherFactor *= modBonus.dustWearMult;
        else if (weatherId === 'deep_freeze') weatherFactor *= modBonus.freezeWearMult;

        const netWear = Math.max(0, Math.round(rawWear * weatherFactor * modBonus.wearMult) - modBonus.autoRepair);
        const minFloor = lot.ring === 0 ? 50 : 0;
        let nextDur = clamp(curDur - netWear, minFloor, 100);

        if (applyChanges) {
            lot.durability = nextDur;
        }
        if (netWear > 0) {
            wornLots.push({ lotId: lot.id, buildingId: bId, wear: netWear, durability: nextDur });
        }

        // 自动维护保养：耐久低于 75 时优先使用维修点，再考虑废铁/精密零件；基础非重工设施无废铁且耐久 <65 时以木料备选保养防崩盘
        if (applyChanges && autoMaintain && nextDur < 75 && camp.resources) {
            const haveScrap = Number(camp.resources.scrap) || 0;
            const haveComp = Number(camp.resources.component) || 0;
            const haveWood = Number(camp.resources.wood) || 0;
            const points = Number(camp.resources.repairPoints) || 0;
            if (points > 0) {
                const gained = Math.min(100 - nextDur, points);
                nextDur += gained;
                lot.durability = nextDur;
                camp.resources.repairPoints = round2(points - gained);
                consumed.repairPoints = (consumed.repairPoints || 0) + gained;
                repairedLots.push({ lotId: lot.id, buildingId: bId, gained, durability: nextDur, cost: { repairPoints: gained } });
            } else if (isHeavy && haveComp >= 1 && haveScrap >= 1) {
                camp.resources.component = round2(haveComp - 1);
                camp.resources.scrap = round2(haveScrap - 1);
                consumed.component = (consumed.component || 0) + 1;
                consumed.scrap = (consumed.scrap || 0) + 1;
                const before = nextDur;
                nextDur = clamp(nextDur + 28, 0, 100);
                lot.durability = nextDur;
                repairedLots.push({ lotId: lot.id, buildingId: bId, gained: nextDur - before, durability: nextDur, cost: { scrap: 1, component: 1 } });
            } else if (haveScrap >= 1) {
                camp.resources.scrap = round2(haveScrap - 1);
                consumed.scrap = (consumed.scrap || 0) + 1;
                const before = nextDur;
                nextDur = clamp(nextDur + 22, 0, 100);
                lot.durability = nextDur;
                repairedLots.push({ lotId: lot.id, buildingId: bId, gained: nextDur - before, durability: nextDur, cost: { scrap: 1 } });
            } else if (!isHeavy && nextDur < 65 && haveScrap < 1 && haveWood >= 2) {
                camp.resources.wood = round2(haveWood - 1);
                consumed.wood = (consumed.wood || 0) + 1;
                const before = nextDur;
                nextDur = clamp(nextDur + 14, 0, 100);
                lot.durability = nextDur;
                repairedLots.push({
                    lotId: lot.id,
                    buildingId: bId,
                    gained: nextDur - before,
                    durability: nextDur,
                    cost: { wood: 1 },
                    mode: 'wood-fallback',
                });
            }
        }

        const status = getDurabilityStatus(nextDur);
        if (status.status === 'halted') {
            haltedLots.push({ lotId: lot.id, buildingId: bId, durability: nextDur });
        } else if (status.status === 'degraded') {
            degradedLots.push({ lotId: lot.id, buildingId: bId, durability: nextDur });
        }
    }

    return { wornLots, repairedLots, haltedLots, degradedLots, consumed };
}

export function hasV2IndustryActive(state, config = null) {
    if (!state || typeof state !== 'object') return false;
    if (Number(config?.schemaVersion) >= 2 || Number(config?.version) >= 2) return true;
    if (state.camp?.v2Enabled === true) return true;
    if (Array.isArray(state.camp?.productionBills) && state.camp.productionBills.length > 0) return true;
    const v2OnlyIds = new Set([
        'smelter', 'machine_shop', 'chem_lab', 'biogas_digester', 'diesel_gen',
        'battery_bank', 'water_tower', 'trade_post', 'design_studio',
        'radar_station', 'auto_turret', 'storage_hub', 'thermal_hub',
    ]);
    for (const lot of Object.values(state.camp?.lots || {})) {
        if (!lot) continue;
        if (lot.building && (v2OnlyIds.has(lot.building.buildingId) || lot.building.level >= 3 || lot.building.branch)) {
            return true;
        }
        if (Array.isArray(lot.mods) && lot.mods.length > 0) return true;
        if (lot.powerEnabled === false) return true;
    }
    return false;
}
