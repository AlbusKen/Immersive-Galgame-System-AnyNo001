// 生存版 2.0 区域战略大地图（20 节点 × 3 危险环带）+ 外围前哨站与护航补给线 + 废土载具改装引擎（纯函数，0ms）：
// - 严禁导入 visual / host / core；
// - 严格实行载具访问门槛：无可用载具禁入中程载具环（mid）与远郊禁区环（forbidden）；
// - 外围前哨站上限 4 座，支持护航补给线定期运回主营与确定性路途遇袭告警事件；
// - 废土载具提供 4 槽改装，直接反哺远征负重、遇险减免与野外战斗支援卡。

export const MAX_OUTPOSTS = 4;
export const MAX_VEHICLE_MOD_SLOTS = 4;

export const REGIONAL_RINGS = Object.freeze(['near', 'mid', 'forbidden']);

// 20 节点 × 3 危险环带区域大地图（near: 7 / mid: 7 / forbidden: 6）
export const REGIONAL_MAP_NODES = Object.freeze([
    // ==================== 一、近郊步行环（7 节点，步行可达） ====================
    Object.freeze({
        id: 'node_old_clinic',
        name: '旧诊所',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 1,
        travelSlots: 1,
        outpostKind: 'relay',
        description: '街角废弃社区诊所，药柜里仍残留抗生素与纱布。',
        lootTable: Object.freeze([
            { resource: 'medkit', min: 1, max: 3, weight: 40 },
            { resource: 'chemical', min: 1, max: 3, weight: 30 },
            { resource: 'scrap', min: 2, max: 5, weight: 30 },
        ]),
    }),
    Object.freeze({
        id: 'node_hardware_street',
        name: '五金街',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 1,
        travelSlots: 1,
        outpostKind: 'mining',
        description: '倒塌卷帘门后的五金商铺群，堆满角钢、木材与工具零件。',
        lootTable: Object.freeze([
            { resource: 'scrap', min: 4, max: 8, weight: 45 },
            { resource: 'wood', min: 3, max: 7, weight: 35 },
            { resource: 'component', min: 1, max: 2, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_gas_station',
        name: '加油站',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 2,
        travelSlots: 1,
        outpostKind: 'oil',
        description: '旧国道旁的加油站地下油罐与检修间，常有拾荒者出没。',
        lootTable: Object.freeze([
            { resource: 'fuel', min: 3, max: 6, weight: 45 },
            { resource: 'scrap', min: 2, max: 5, weight: 30 },
            { resource: 'component', min: 1, max: 2, weight: 25 },
        ]),
    }),
    Object.freeze({
        id: 'node_water_plant',
        name: '水处理厂',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 2,
        travelSlots: 1,
        outpostKind: 'relay',
        description: '河岸沉降池与加压泵站，可拆出滤芯与工业净水剂。',
        lootTable: Object.freeze([
            { resource: 'water', min: 5, max: 9, weight: 45 },
            { resource: 'chemical', min: 1, max: 3, weight: 30 },
            { resource: 'scrap', min: 2, max: 5, weight: 25 },
        ]),
    }),
    Object.freeze({
        id: 'node_abandoned_farm',
        name: '弃耕农场',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 1,
        travelSlots: 1,
        outpostKind: 'farm',
        description: '杂草丛生的旧农庄与木谷仓，仍能收获耐旱块茎与木材。',
        lootTable: Object.freeze([
            { resource: 'food_raw', min: 4, max: 8, weight: 50 },
            { resource: 'wood', min: 3, max: 6, weight: 30 },
            { resource: 'water', min: 2, max: 4, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_community_market',
        name: '社区超市',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 2,
        travelSlots: 1,
        outpostKind: 'relay',
        description: '货架倾倒的街区卖场，地下冷库藏有未开封罐头与旧币。',
        lootTable: Object.freeze([
            { resource: 'ration', min: 2, max: 5, weight: 40 },
            { resource: 'food_raw', min: 3, max: 6, weight: 35 },
            { resource: 'scrip', min: 2, max: 5, weight: 25 },
        ]),
    }),
    Object.freeze({
        id: 'node_broken_substation',
        name: '破损变电箱',
        ring: 'near',
        requiresVehicle: false,
        dangerTier: 2,
        travelSlots: 1,
        outpostKind: 'radar',
        description: '铜线裸露的片区配电枢纽，蕴藏稀有继电器与钢壳。',
        lootTable: Object.freeze([
            { resource: 'component', min: 1, max: 3, weight: 45 },
            { resource: 'alloy', min: 1, max: 3, weight: 30 },
            { resource: 'scrap', min: 3, max: 6, weight: 25 },
        ]),
    }),

    // ==================== 二、中程载具环（7 节点，必须拥有可用载具） ====================
    Object.freeze({
        id: 'node_chemical_park',
        name: '重型化工园',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 3,
        travelSlots: 2,
        outpostKind: 'oil',
        description: '锈蚀反应釜林立的旧化工园区，盛产化工药剂、燃料与旧世残骸。',
        lootTable: Object.freeze([
            { resource: 'chemical', min: 3, max: 6, weight: 35 },
            { resource: 'fuel', min: 4, max: 8, weight: 30 },
            { resource: 'alloy', min: 2, max: 4, weight: 20 },
            { resource: 'relic', min: 1, max: 1, weight: 15 },
        ]),
    }),
    Object.freeze({
        id: 'node_rail_yard',
        name: '铁路编组站',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 2,
        travelSlots: 2,
        outpostKind: 'mining',
        description: '废弃货运车皮绵延数里，蕴含海量精炼钢材与重工零件。',
        lootTable: Object.freeze([
            { resource: 'alloy', min: 3, max: 7, weight: 40 },
            { resource: 'scrap', min: 6, max: 12, weight: 25 },
            { resource: 'component', min: 2, max: 4, weight: 20 },
            { resource: 'relic', min: 1, max: 1, weight: 15 },
        ]),
    }),
    Object.freeze({
        id: 'node_old_armory',
        name: '废弃军火库',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 3,
        travelSlots: 2,
        outpostKind: 'radar',
        description: '封存的地区警备弹药仓，高危但能缴获火药基料、装甲钢与战术遗物。',
        lootTable: Object.freeze([
            { resource: 'alloy', min: 3, max: 6, weight: 30 },
            { resource: 'chemical', min: 3, max: 6, weight: 30 },
            { resource: 'scrip', min: 4, max: 8, weight: 20 },
            { resource: 'relic', min: 1, max: 1, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_university_lab',
        name: '大学实验室',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 3,
        travelSlots: 2,
        outpostKind: 'radar',
        description: '灾变前科研院所实验楼，留存大量精密仪器、抗生素与蓝图磁盘。',
        lootTable: Object.freeze([
            { resource: 'component', min: 2, max: 5, weight: 35 },
            { resource: 'medkit', min: 2, max: 4, weight: 25 },
            { resource: 'chemical', min: 2, max: 4, weight: 20 },
            { resource: 'relic', min: 1, max: 1, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_radio_hill',
        name: '无线电转播山',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 2,
        travelSlots: 2,
        outpostKind: 'radar',
        description: '俯瞰全区的高地通讯转播站，是建立雷达哨的天然制高点。',
        lootTable: Object.freeze([
            { resource: 'component', min: 3, max: 5, weight: 40 },
            { resource: 'scrip', min: 3, max: 7, weight: 35 },
            { resource: 'relic', min: 1, max: 1, weight: 25 },
        ]),
    }),
    Object.freeze({
        id: 'node_grain_silo',
        name: '大型粮库',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 2,
        travelSlots: 2,
        outpostKind: 'farm',
        description: '钢筋混凝土筒仓群，干燥密闭的谷仓尚存大量储备粮与热餐。',
        lootTable: Object.freeze([
            { resource: 'food_raw', min: 7, max: 14, weight: 45 },
            { resource: 'ration', min: 3, max: 7, weight: 35 },
            { resource: 'scrip', min: 2, max: 5, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_repair_depot',
        name: '旧世维修厂',
        ring: 'mid',
        requiresVehicle: true,
        dangerTier: 2,
        travelSlots: 2,
        outpostKind: 'mining',
        description: '大型重卡检修车间与液压举升机，盛产精密零件、合金与柴油。',
        lootTable: Object.freeze([
            { resource: 'component', min: 3, max: 6, weight: 35 },
            { resource: 'alloy', min: 3, max: 6, weight: 30 },
            { resource: 'fuel', min: 3, max: 6, weight: 20 },
            { resource: 'relic', min: 1, max: 1, weight: 15 },
        ]),
    }),

    // ==================== 三、远郊禁区环（6 节点，高危稀缺 core_cell 与遗物核心产区） ====================
    Object.freeze({
        id: 'node_hydro_dam',
        name: '旧世水电站',
        ring: 'forbidden',
        requiresVehicle: true,
        dangerTier: 4,
        travelSlots: 3,
        outpostKind: 'oil',
        description: '拦河大坝涡轮机大厅，封存着稀缺旧世能源核与高压精密部件。',
        lootTable: Object.freeze([
            { resource: 'core_cell', min: 1, max: 2, weight: 30 },
            { resource: 'component', min: 4, max: 7, weight: 30 },
            { resource: 'alloy', min: 4, max: 8, weight: 20 },
            { resource: 'relic', min: 1, max: 2, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_missile_bunker',
        name: '地下导弹避难所',
        ring: 'forbidden',
        requiresVehicle: true,
        dangerTier: 4,
        travelSlots: 3,
        outpostKind: 'radar',
        description: '深埋山体的防核掩体，门禁森严但藏有能源核、军用急救包与旧世遗物。',
        lootTable: Object.freeze([
            { resource: 'core_cell', min: 1, max: 2, weight: 30 },
            { resource: 'alloy', min: 5, max: 9, weight: 25 },
            { resource: 'medkit', min: 3, max: 5, weight: 20 },
            { resource: 'relic', min: 1, max: 2, weight: 25 },
        ]),
    }),
    Object.freeze({
        id: 'node_warlord_fort',
        name: '军阀前进要塞',
        ring: 'forbidden',
        requiresVehicle: true,
        dangerTier: 4,
        travelSlots: 3,
        outpostKind: 'mining',
        description: '废土军阀盘踞的钢铁营垒，攻克后可夺取巨额钢材、燃料与信用券。',
        lootTable: Object.freeze([
            { resource: 'alloy', min: 6, max: 11, weight: 30 },
            { resource: 'scrip', min: 8, max: 16, weight: 30 },
            { resource: 'fuel', min: 5, max: 10, weight: 20 },
            { resource: 'relic', min: 1, max: 1, weight: 20 },
        ]),
    }),
    Object.freeze({
        id: 'node_epicenter_lab',
        name: '灾变震中实验室',
        ring: 'forbidden',
        requiresVehicle: true,
        dangerTier: 4,
        travelSlots: 3,
        outpostKind: 'radar',
        description: '高污染禁区核心科研穹顶，蕴含顶级生物药剂、能源核与绝密遗物。',
        lootTable: Object.freeze([
            { resource: 'core_cell', min: 1, max: 2, weight: 30 },
            { resource: 'medkit', min: 3, max: 6, weight: 25 },
            { resource: 'chemical', min: 4, max: 8, weight: 20 },
            { resource: 'relic', min: 1, max: 2, weight: 25 },
        ]),
    }),
    Object.freeze({
        id: 'node_frozen_port',
        name: '冻土货运港',
        ring: 'forbidden',
        requiresVehicle: true,
        dangerTier: 3,
        travelSlots: 3,
        outpostKind: 'relay',
        description: '冰封集装箱码头与搁浅货轮，堆满工业零件、合金与跨境商贸物。',
        lootTable: Object.freeze([
            { resource: 'alloy', min: 5, max: 9, weight: 30 },
            { resource: 'component', min: 4, max: 8, weight: 30 },
            { resource: 'scrip', min: 6, max: 12, weight: 25 },
            { resource: 'relic', min: 1, max: 1, weight: 15 },
        ]),
    }),
    Object.freeze({
        id: 'node_provincial_tower',
        name: '旧省广播塔遗址',
        ring: 'forbidden',
        requiresVehicle: true,
        dangerTier: 4,
        travelSlots: 3,
        outpostKind: 'relay',
        description: '耸立在灰雾深处的跨省发射塔残骸，回收核心频段模块与能源核的关键地标。',
        lootTable: Object.freeze([
            { resource: 'core_cell', min: 1, max: 2, weight: 30 },
            { resource: 'component', min: 4, max: 8, weight: 30 },
            { resource: 'scrip', min: 5, max: 10, weight: 20 },
            { resource: 'relic', min: 1, max: 2, weight: 20 },
        ]),
    }),
]);

export const REGIONAL_MAP_NODE_MAP = Object.freeze(
    Object.fromEntries(REGIONAL_MAP_NODES.map((n) => [n.id, n])),
);

// 5 类外围前哨站目录
export const OUTPOST_CATALOG = Object.freeze({
    mining: Object.freeze({
        id: 'mining',
        name: '采矿拆解哨',
        description: '就地拆解废铁与精炼钢材，定期通过补给车队送回主营。',
        buildCost: Object.freeze({ wood: 12, scrap: 14, alloy: 4 }),
        dailyOutput: Object.freeze({ scrap: 6, alloy: 2 }),
        convoyIntervalDays: 3,
        baseAmbushChance: 0.22,
        radarWarningBonus: 0,
        relayRangeBonus: 0,
    }),
    oil: Object.freeze({
        id: 'oil',
        name: '油井化工哨',
        description: '抽取并粗炼柴油燃料与化工原料，是中后期电网与载具命脉。',
        buildCost: Object.freeze({ wood: 10, scrap: 16, component: 3 }),
        dailyOutput: Object.freeze({ fuel: 5, chemical: 2 }),
        convoyIntervalDays: 3,
        baseAmbushChance: 0.26,
        radarWarningBonus: 0,
        relayRangeBonus: 0,
    }),
    farm: Object.freeze({
        id: 'farm',
        name: '外围农垦哨',
        description: '在肥沃弃耕区建立外围粮仓，稳定补充生粮与净水。',
        buildCost: Object.freeze({ wood: 14, scrap: 8, water: 6 }),
        dailyOutput: Object.freeze({ food_raw: 7, water: 3 }),
        convoyIntervalDays: 2,
        baseAmbushChance: 0.16,
        radarWarningBonus: 0,
        relayRangeBonus: 0,
    }),
    radar: Object.freeze({
        id: 'radar',
        name: '高地雷达哨',
        description: '扫描周边区域威胁并回收电子零件，显著降低所有补给线遇袭率。',
        buildCost: Object.freeze({ scrap: 14, alloy: 4, component: 4 }),
        dailyOutput: Object.freeze({ component: 2 }),
        convoyIntervalDays: 4,
        baseAmbushChance: 0.14,
        radarWarningBonus: 18,
        relayRangeBonus: 0,
    }),
    relay: Object.freeze({
        id: 'relay',
        name: '补给中转站',
        description: '缩短远郊探索补给链路，囤积信用券与战备并降低车队风险。',
        buildCost: Object.freeze({ wood: 12, scrap: 12, fuel: 4 }),
        dailyOutput: Object.freeze({ scrip: 3, ration: 2 }),
        convoyIntervalDays: 3,
        baseAmbushChance: 0.12,
        radarWarningBonus: 8,
        relayRangeBonus: 1,
    }),
});

// 废土载具 4 槽改装件目录（直接反哺探索负重、降危与野外战斗支援牌）
export const VEHICLE_MOD_CATALOG = Object.freeze({
    cargo_bed: Object.freeze({
        id: 'cargo_bed',
        name: '货斗扩容架',
        description: '焊接加高货厢与捆扎锚点，探索战利品负重 +45%，战斗注入「车载补给投送」牌。',
        cost: Object.freeze({ wood: 10, scrap: 14, alloy: 4 }),
        cargoMultBonus: 0.45,
        dangerReduction: 0,
        ambushReduction: 0,
        fuelCostMult: 1.0,
        travelSpeedBonus: 0,
        intelBonus: 0,
        battleCard: Object.freeze({
            id: 'card_veh_supply_drop',
            name: '车载补给投送',
            copies: 1,
            energyCost: 1,
            effectText: '抽 2 张牌并恢复全体小队 4 点护盾',
        }),
    }),
    steel_armor: Object.freeze({
        id: 'steel_armor',
        name: '焊钢装甲板',
        description: '车身加焊复合钢板与撞角，路途遇险 -22%、车队遇袭 -12%，战斗注入「焊钢撞角冲锋」牌。',
        cost: Object.freeze({ scrap: 16, alloy: 8, component: 2 }),
        cargoMultBonus: 0,
        dangerReduction: 0.22,
        ambushReduction: 0.12,
        fuelCostMult: 1.05,
        travelSpeedBonus: 0,
        intelBonus: 0,
        battleCard: Object.freeze({
            id: 'card_veh_ramming_plow',
            name: '焊钢撞角冲锋',
            copies: 1,
            energyCost: 2,
            effectText: '对敌阵前排造成 12 点破甲撞击伤害并施加 1 层眩晕',
        }),
    }),
    ethanol_engine: Object.freeze({
        id: 'ethanol_engine',
        name: '改醇增压引擎',
        description: '兼容生物乙醇并优化供油，出行油耗 -30%、行军提速 +25%，战斗注入「乙醇涡轮突围」牌。',
        cost: Object.freeze({ scrap: 12, alloy: 6, component: 4, fuel: 4 }),
        cargoMultBonus: 0,
        dangerReduction: 0.08,
        ambushReduction: 0.06,
        fuelCostMult: 0.7,
        travelSpeedBonus: 0.25,
        intelBonus: 0,
        battleCard: Object.freeze({
            id: 'card_veh_nitro_drift',
            name: '乙醇涡轮突围',
            copies: 1,
            energyCost: 1,
            effectText: '全体获得 8 点闪避护盾并立即获得 1 点行动费用',
        }),
    }),
    vehicle_radio: Object.freeze({
        id: 'vehicle_radio',
        name: '车载短波电台',
        description: '实时回传侦察坐标并与营地炮台/外勤联动，遇袭 -15%、情报 +15%，战斗注入「车载电台呼唤」牌。',
        cost: Object.freeze({ scrap: 10, component: 6, alloy: 2 }),
        cargoMultBonus: 0,
        dangerReduction: 0.12,
        ambushReduction: 0.15,
        fuelCostMult: 1.0,
        travelSpeedBonus: 0,
        intelBonus: 15,
        battleCard: Object.freeze({
            id: 'card_veh_radio_barrage',
            name: '车载电台协同呼唤',
            copies: 1,
            energyCost: 2,
            effectText: '呼叫营地远程支援，对全体敌人造成 9 点压制伤害并标记弱点',
        }),
    }),
});

function hashFnv1a(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function createPrng(seedText) {
    let a = hashFnv1a(seedText) || 0x9e3779b9;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function cleanText(text, maxLen = 40) {
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function createInitialOutpostVehicleState() {
    return {
        schemaVersion: 1,
        vehicle: {
            repaired: false,
            condition: 0,
            maxCondition: 100,
            name: '废土改装越野车',
            mods: [],
            modSlots: MAX_VEHICLE_MOD_SLOTS,
        },
        clearedNodeIds: [],
        outpostsById: {},
        outpostOrder: [],
        pendingAmbushEvents: [],
    };
}

function ensureStrategicState(target) {
    if (!target || typeof target !== 'object') return null;
    if (Object.prototype.hasOwnProperty.call(target, 'outpostsById') && Object.prototype.hasOwnProperty.call(target, 'vehicle')) {
        if (!Array.isArray(target.clearedNodeIds)) target.clearedNodeIds = [];
        if (!Array.isArray(target.outpostOrder)) target.outpostOrder = Object.keys(target.outpostsById || {});
        if (!Array.isArray(target.pendingAmbushEvents)) target.pendingAmbushEvents = [];
        if (!Array.isArray(target.vehicle.mods)) target.vehicle.mods = [];
        return target;
    }
    if (!target.strategic || typeof target.strategic !== 'object') {
        target.strategic = createInitialOutpostVehicleState();
    }
    return ensureStrategicState(target.strategic);
}

// =========================================================================
// 废土载具修复、4 槽改装与远征/战斗加成查询
// =========================================================================

export function getVehicleExpeditionBonuses(vehicleOrState) {
    const vehicle = vehicleOrState?.vehicle
        || vehicleOrState?.strategic?.vehicle
        || vehicleOrState
        || null;
    const operational = Boolean(vehicle && vehicle.repaired && (Number(vehicle.condition) || 0) > 0);
    if (!operational) {
        return {
            operational: false,
            canEnterMidRing: false,
            canEnterForbiddenRing: false,
            cargoMult: 1.0,
            dangerReduction: 0,
            ambushReduction: 0,
            fuelCostMult: 1.0,
            travelSpeedBonus: 0,
            intelBonus: 0,
            installedMods: [],
            supportCards: [],
        };
    }

    let cargoMult = 1.25; // 基础载具已自带 +25% 负重
    let dangerReduction = 0.08;
    let ambushReduction = 0.05;
    let fuelCostMult = 1.0;
    let travelSpeedBonus = 0.15;
    let intelBonus = 0;
    const supportCards = [];
    const installedMods = [];

    for (const modId of Array.isArray(vehicle.mods) ? vehicle.mods : []) {
        const mod = VEHICLE_MOD_CATALOG[modId];
        if (!mod) continue;
        installedMods.push(modId);
        cargoMult += mod.cargoMultBonus;
        dangerReduction += mod.dangerReduction;
        ambushReduction += mod.ambushReduction;
        fuelCostMult *= mod.fuelCostMult;
        travelSpeedBonus += mod.travelSpeedBonus;
        intelBonus += mod.intelBonus;
        if (mod.battleCard) {
            supportCards.push({ ...mod.battleCard, sourceModId: modId });
        }
    }

    return {
        operational: true,
        canEnterMidRing: true,
        canEnterForbiddenRing: true,
        cargoMult: round2(cargoMult),
        dangerReduction: round2(clamp(dangerReduction, 0, 0.65)),
        ambushReduction: round2(clamp(ambushReduction, 0, 0.5)),
        fuelCostMult: round2(clamp(fuelCostMult, 0.45, 1.3)),
        travelSpeedBonus: round2(travelSpeedBonus),
        intelBonus,
        installedMods,
        supportCards,
    };
}

export function canAccessRegionalNode(state, nodeId) {
    const node = REGIONAL_MAP_NODE_MAP[String(nodeId || '').trim()];
    if (!node) return { ok: false, reason: 'unknown_node', message: `未知区域节点 ${nodeId}` };
    const bonuses = getVehicleExpeditionBonuses(state);
    if (node.requiresVehicle && !bonuses.operational) {
        return {
            ok: false,
            reason: 'vehicle_required',
            message: `「${node.name}」位于 ${node.ring === 'mid' ? '中程载具环' : '远郊禁区环'}，必须先修复废土载具方可前往`,
            node,
        };
    }
    return { ok: true, node, vehicleBonuses: bonuses };
}

export function listAccessibleRegionalNodes(state, ring = null) {
    const bonuses = getVehicleExpeditionBonuses(state);
    return REGIONAL_MAP_NODES.filter((node) => {
        if (ring && node.ring !== ring) return false;
        if (node.requiresVehicle && !bonuses.operational) return false;
        return true;
    });
}

export function applyVehicleRepairOp(state, op = {}) {
    const strat = ensureStrategicState(state);
    if (!strat) return { ok: false, reason: 'invalid_state' };

    const targetCondition = clamp(Math.round(Number(op.condition) || 100), 20, 100);
    strat.vehicle.repaired = true;
    strat.vehicle.condition = targetCondition;
    if (op.name) {
        strat.vehicle.name = cleanText(op.name, 28) || strat.vehicle.name;
    }

    return {
        ok: true,
        vehicle: { ...strat.vehicle, mods: [...strat.vehicle.mods] },
        bonuses: getVehicleExpeditionBonuses(strat.vehicle),
    };
}

export function applyVehicleModInstallOp(state, op = {}) {
    const strat = ensureStrategicState(state);
    if (!strat) return { ok: false, reason: 'invalid_state' };

    const modId = String(op.modId || op.id || '').trim();
    const mod = VEHICLE_MOD_CATALOG[modId];
    if (!mod) {
        return { ok: false, reason: 'unknown_vehicle_mod', message: `未知载具改装件 ${modId}` };
    }
    if (!strat.vehicle.repaired || strat.vehicle.condition <= 0) {
        return { ok: false, reason: 'vehicle_not_repaired', message: '请先在北侧废车场修复首辆废土载具后再加装改装件' };
    }
    if (strat.vehicle.mods.includes(modId)) {
        return { ok: false, reason: 'mod_already_installed', message: `载具已安装「${mod.name}」` };
    }
    if (strat.vehicle.mods.length >= (strat.vehicle.modSlots || MAX_VEHICLE_MOD_SLOTS)) {
        return { ok: false, reason: 'mod_slots_full', message: '载具改装槽位已满（最多 4 槽）' };
    }

    strat.vehicle.mods.push(modId);
    return {
        ok: true,
        modId,
        mod,
        installedCount: strat.vehicle.mods.length,
        bonuses: getVehicleExpeditionBonuses(strat.vehicle),
    };
}

// =========================================================================
// 外围前哨站建设、补给线配置与每日产出/遇袭结算
// =========================================================================

export function applyOutpostEstablishOp(state, op = {}) {
    const strat = ensureStrategicState(state);
    if (!strat) return { ok: false, reason: 'invalid_state' };

    const nodeId = String(op.nodeId || '').trim();
    const access = canAccessRegionalNode(state, nodeId);
    if (!access.ok) return access;

    const node = access.node;
    const kind = String(op.kind || node.outpostKind || 'mining').trim();
    const catalog = OUTPOST_CATALOG[kind];
    if (!catalog) {
        return { ok: false, reason: 'unknown_outpost_kind', message: `未知前哨类型 ${kind}` };
    }

    if (strat.outpostOrder.length >= MAX_OUTPOSTS) {
        return {
            ok: false,
            reason: 'outpost_limit_reached',
            message: `外围前哨站已达上限（${MAX_OUTPOSTS} 座）`,
            limit: MAX_OUTPOSTS,
        };
    }

    const alreadyAtNode = Object.values(strat.outpostsById).some((o) => o && o.nodeId === nodeId);
    if (alreadyAtNode) {
        return { ok: false, reason: 'node_already_occupied', message: `「${node.name}」已建有前哨站` };
    }

    if (op.requireCleared && !strat.clearedNodeIds.includes(nodeId)) {
        return { ok: false, reason: 'node_not_cleared', message: `需先清剿「${node.name}」威胁后方可建哨` };
    }

    const outpostId = cleanText(op.outpostId || `outpost_${nodeId.replace(/^node_/, '')}`, 48);
    const intervalDays = clamp(Math.round(Number(op.intervalDays) || catalog.convoyIntervalDays), 1, 7);
    const escortLevel = clamp(Math.round(Number(op.escortLevel) || 1), 0, 3);

    const outpost = {
        id: outpostId,
        nodeId,
        nodeName: node.name,
        ring: node.ring,
        dangerTier: node.dangerTier,
        kind,
        name: cleanText(op.name || `${node.name}·${catalog.name}`, 32),
        establishedDay: Math.max(1, Math.round(Number(op.day) || 1)),
        integrity: 100,
        stockpile: {},
        convoy: {
            enabled: op.convoyEnabled !== false,
            intervalDays,
            daysUntilDispatch: intervalDays,
            escortLevel,
        },
    };

    strat.outpostsById[outpostId] = outpost;
    strat.outpostOrder.push(outpostId);
    if (!strat.clearedNodeIds.includes(nodeId)) {
        strat.clearedNodeIds.push(nodeId);
    }

    return {
        ok: true,
        outpost,
        outpostCount: strat.outpostOrder.length,
    };
}

export function applyOutpostConvoyConfigOp(state, op = {}) {
    const strat = ensureStrategicState(state);
    if (!strat) return { ok: false, reason: 'invalid_state' };

    const outpostId = String(op.outpostId || op.id || '').trim();
    const outpost = strat.outpostsById[outpostId];
    if (!outpost) {
        return { ok: false, reason: 'outpost_not_found', message: `未找到前哨站 ${outpostId}` };
    }

    if (typeof op.enabled === 'boolean') {
        outpost.convoy.enabled = op.enabled;
    }
    if (op.intervalDays !== undefined) {
        outpost.convoy.intervalDays = clamp(Math.round(Number(op.intervalDays) || 3), 1, 7);
        outpost.convoy.daysUntilDispatch = Math.min(outpost.convoy.daysUntilDispatch, outpost.convoy.intervalDays);
    }
    if (op.escortLevel !== undefined) {
        outpost.convoy.escortLevel = clamp(Math.round(Number(op.escortLevel) || 1), 0, 3);
    }

    return {
        ok: true,
        outpostId,
        convoy: { ...outpost.convoy },
    };
}

// 每日外围前哨结算：产出入哨仓 + 到期发车补给 + 确定性路途遇袭告警事件
export function settleOutpostsDaily(state, { rng = null, weather = 'normal', day = 1 } = {}) {
    const strat = ensureStrategicState(state);
    if (!strat) {
        return { ok: false, produced: {}, delivered: {}, ambushEvents: [], intelBonus: 0 };
    }

    const rand = typeof rng === 'function'
        ? rng
        : createPrng(`outposts|d${day}|n${strat.outpostOrder.length}|w${weather}`);

    const vehicleBonuses = getVehicleExpeditionBonuses(strat.vehicle);
    let globalRadarReduction = 0;
    let totalIntelBonus = vehicleBonuses.intelBonus;

    for (const id of strat.outpostOrder) {
        const op = strat.outpostsById[id];
        if (!op || op.integrity <= 0) continue;
        const cat = OUTPOST_CATALOG[op.kind];
        if (cat?.radarWarningBonus) {
            totalIntelBonus += cat.radarWarningBonus;
            globalRadarReduction += cat.radarWarningBonus * 0.004; // 每座雷达哨降遇袭 ~7.2%
        }
    }

    const produced = {};
    const delivered = {};
    const ambushEvents = [];
    const weatherKey = String(weather || 'normal').toLowerCase();

    for (const id of strat.outpostOrder) {
        const outpost = strat.outpostsById[id];
        if (!outpost || outpost.integrity <= 0) continue;
        const cat = OUTPOST_CATALOG[outpost.kind];
        if (!cat) continue;

        // 1. 每日产出（气候调节：酸雨/极寒影响农垦，沙暴略影响矿场）
        let weatherMult = 1.0;
        if (outpost.kind === 'farm' && (weatherKey === 'acid_rain' || weatherKey === 'blizzard')) {
            weatherMult = 0.7;
        } else if (outpost.kind === 'mining' && weatherKey === 'sandstorm') {
            weatherMult = 0.85;
        }
        const integrityMult = outpost.integrity >= 50 ? 1.0 : 0.6;

        for (const [resId, baseAmt] of Object.entries(cat.dailyOutput)) {
            const gain = Math.max(1, Math.round(baseAmt * weatherMult * integrityMult));
            outpost.stockpile[resId] = (outpost.stockpile[resId] || 0) + gain;
            produced[resId] = (produced[resId] || 0) + gain;
        }

        // 2. 护航补给线定时发车
        if (!outpost.convoy?.enabled) continue;
        outpost.convoy.daysUntilDispatch = Math.max(0, (Number(outpost.convoy.daysUntilDispatch) || 1) - 1);
        if (outpost.convoy.daysUntilDispatch > 0) continue;

        // 重置发车周期
        outpost.convoy.daysUntilDispatch = outpost.convoy.intervalDays || cat.convoyIntervalDays;

        const cargo = { ...outpost.stockpile };
        const hasCargo = Object.values(cargo).some((v) => Number(v) > 0);
        if (!hasCargo) continue;

        // 计算确定性遇袭概率
        const ringPenalty = outpost.ring === 'forbidden' ? 0.16 : (outpost.ring === 'mid' ? 0.08 : 0);
        const weatherPenalty = weatherKey === 'sandstorm' || weatherKey === 'blizzard' ? 0.06 : 0;
        const escortReduce = (Number(outpost.convoy.escortLevel) || 0) * 0.08;
        const ambushChance = clamp(
            cat.baseAmbushChance + ringPenalty + weatherPenalty - escortReduce - vehicleBonuses.ambushReduction - globalRadarReduction,
            0.02,
            0.75,
        );

        const roll = rand();
        if (roll < ambushChance) {
            const combatHex = hashFnv1a(`convoy|d${day}|${outpost.id}`).toString(16).padStart(8, '0');
            const event = {
                id: `ambush_${outpost.id}_d${day}`,
                type: 'convoy_ambush',
                day,
                outpostId: outpost.id,
                outpostName: outpost.name,
                nodeId: outpost.nodeId,
                ring: outpost.ring,
                dangerTier: outpost.dangerTier,
                combatId: `surv_cbt_${combatHex}`,
                cargoAtRisk: cargo,
                ambushChance: round2(ambushChance),
                message: `「${outpost.name}」发往主营的补给车队在途中遭遇掠夺者伏击，急需驰援！`,
            };
            ambushEvents.push(event);
            strat.pendingAmbushEvents.push(event);
            // 遇袭后货物暂扣为待驰援物资（高护航保住一半、低护航损耗 40%，避免白丢或刷货）
            const salvageRatio = outpost.convoy.escortLevel >= 2 ? 0.5 : 0.35;
            outpost.stockpile = {};
            for (const [resId, amt] of Object.entries(cargo)) {
                const rescued = Math.floor(amt * salvageRatio);
                if (rescued > 0) {
                    delivered[resId] = (delivered[resId] || 0) + rescued;
                }
            }
        } else {
            // 安全送达主营
            for (const [resId, amt] of Object.entries(cargo)) {
                if (amt > 0) {
                    delivered[resId] = (delivered[resId] || 0) + amt;
                }
            }
            outpost.stockpile = {};
        }
    }

    // 若调用方传入含 camp.resources 的完整 state，则同步入库安全送达的补给
    if (state?.camp?.resources && typeof state.camp.resources === 'object') {
        for (const [resId, amt] of Object.entries(delivered)) {
            state.camp.resources[resId] = round2((Number(state.camp.resources[resId]) || 0) + amt);
        }
    }

    return {
        ok: true,
        day,
        produced,
        delivered,
        ambushEvents,
        intelBonus: totalIntelBonus,
    };
}
