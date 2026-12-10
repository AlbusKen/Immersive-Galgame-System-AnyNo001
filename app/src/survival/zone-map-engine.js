// 动态多区域连通营地拓扑引擎（纯函数，无宿主/UI 依赖）。
// 核心设计：
// 1. 不固定分区数量：营地以「旧砖窑内院」为枢纽，连通「荒原路口」，随营地扩建、围墙升级、玩家拓疆或 AI 导演事件
//    动态解锁并无限拓展新分区，彼此通过双向路标（north/south/east/west/down/up）无缝拼接成 RPG 城镇结构；
// 2. 向后兼容：原有存档的所有地块（lot-core / lot-1a..2b）默认归属 kiln_yard，既有测试与旧存档零破坏；
// 3. 每个分区自带双态视觉元数据（油画实景 / 布防图纸底图键）、可行走区边界、路标坐标与分区专属地块模板。

import { applyResourceChange, deductResources, hasEnoughResources } from './camp-engine.js';
import { computeLotModBonuses, ensureV2ResourcesOnCamp, getBuildingDefV2 } from './industry-engine.js';
export {
    ZONE_BIOME_RULES,
    resolveBuildingSemanticKind,
    getZoneBiomeRule,
    isBuildingAllowedInBiome,
    getBiomeResourceMultiplier,
    formatBiomeTraitSummary,
} from './zone-biome-rules.js';

export const EXTERNAL_EXPEDITION_ZONE_ID = '__expedition__';

const OPPOSITE_EDGE = Object.freeze({
    north: 'south',
    south: 'north',
    east: 'west',
    west: 'east',
    down: 'up',
    up: 'down',
});

const EDGE_ARROW = Object.freeze({
    north: '↑',
    south: '↓',
    east: '→',
    west: '←',
    down: '↘',
    up: '↖',
});

// 各方位路标与入场出生点默认百分比坐标
const EDGE_PORTAL_DEFAULTS = Object.freeze({
    north: { x: 52, y: 18, spawnX: 52, spawnY: 79 },
    south: { x: 50, y: 85, spawnX: 50, spawnY: 23 },
    east: { x: 89, y: 50, spawnX: 15, spawnY: 52 },
    west: { x: 11, y: 52, spawnX: 84, spawnY: 50 },
    down: { x: 25, y: 78, spawnX: 28, spawnY: 32 },
    up: { x: 25, y: 24, spawnX: 28, spawnY: 72 },
});

export const ZONE_BIOME_PRESETS = Object.freeze({
    yard: {
        biome: 'yard',
        oilArtKey: 'isoTerrain',
        oilNightArtKey: 'isoTerrainNight',
        deskArtKey: 'deskMapBg',
        walkBounds: { minX: 16, maxX: 86, minY: 22, maxY: 82 },
        waypoints: [
            { id: 'plaza-s', x: 51, y: 61 },
            { id: 'plaza-e', x: 63, y: 50 },
            { id: 'plaza-w', x: 38, y: 50 },
            { id: 'plaza-n', x: 50, y: 37 },
            { id: 'north-walk', x: 50, y: 26 },
            { id: 'east-plank', x: 76, y: 49 },
            { id: 'west-plank', x: 25, y: 49 },
            { id: 'south-plank', x: 52, y: 74 },
            { id: 'ne-boardwalk', x: 64, y: 31 },
            { id: 'se-boardwalk', x: 78, y: 72 },
        ],
        lotCoordsOil: [
            { xPct: 33, yPct: 44 },
            { xPct: 67, yPct: 44 },
            { xPct: 50, yPct: 66 },
            { xPct: 34, yPct: 68 },
        ],
        lotCoordsDesk: [
            { xPct: 38, yPct: 42 },
            { xPct: 63, yPct: 42 },
            { xPct: 51, yPct: 66 },
            { xPct: 38, yPct: 67 },
        ],
    },
    farm: {
        biome: 'farm',
        oilArtKey: 'zoneFarmOil',
        oilNightArtKey: 'zoneFarmOil',
        deskArtKey: 'zoneFarmDesk',
        walkBounds: { minX: 14, maxX: 86, minY: 26, maxY: 80 },
        waypoints: [
            { id: 'farm-w', x: 24, y: 52 },
            { id: 'farm-c', x: 48, y: 54 },
            { id: 'farm-n', x: 54, y: 36 },
            { id: 'farm-e', x: 74, y: 50 },
            { id: 'farm-s', x: 52, y: 70 },
            { id: 'farm-se', x: 70, y: 66 },
        ],
        lotCoordsOil: [
            { xPct: 30, yPct: 38 },
            { xPct: 69, yPct: 39 },
            { xPct: 68, yPct: 66 },
        ],
        lotCoordsDesk: [
            { xPct: 38, yPct: 38 },
            { xPct: 64, yPct: 40 },
            { xPct: 62, yPct: 65 },
        ],
    },
    wall: {
        biome: 'wall',
        oilArtKey: 'zoneWallOil',
        oilNightArtKey: 'zoneWallOil',
        deskArtKey: 'zoneWallDesk',
        walkBounds: { minX: 15, maxX: 85, minY: 25, maxY: 79 },
        waypoints: [
            { id: 'wall-n', x: 50, y: 34 },
            { id: 'wall-w', x: 28, y: 52 },
            { id: 'wall-c', x: 50, y: 54 },
            { id: 'wall-e', x: 72, y: 50 },
            { id: 'wall-sw', x: 34, y: 68 },
            { id: 'wall-se', x: 66, y: 68 },
        ],
        lotCoordsOil: [
            { xPct: 30, yPct: 46 },
            { xPct: 50, yPct: 58 },
            { xPct: 71, yPct: 46 },
            { xPct: 50, yPct: 36 },
        ],
        lotCoordsDesk: [
            { xPct: 37, yPct: 47 },
            { xPct: 52, yPct: 64 },
            { xPct: 66, yPct: 47 },
            { xPct: 52, yPct: 35 },
        ],
    },
    gate: {
        biome: 'gate',
        oilArtKey: 'zoneGateOil',
        oilNightArtKey: 'zoneGateOil',
        deskArtKey: 'zoneGateDesk',
        walkBounds: { minX: 16, maxX: 84, minY: 24, maxY: 80 },
        waypoints: [
            { id: 'gate-s', x: 50, y: 72 },
            { id: 'gate-c', x: 50, y: 54 },
            { id: 'gate-w', x: 32, y: 52 },
            { id: 'gate-e', x: 68, y: 52 },
            { id: 'gate-n', x: 52, y: 34 },
        ],
        lotCoordsOil: [
            { xPct: 24, yPct: 48 },
            { xPct: 76, yPct: 48 },
            { xPct: 26, yPct: 68 },
        ],
        lotCoordsDesk: [
            { xPct: 25, yPct: 48 },
            { xPct: 75, yPct: 48 },
            { xPct: 27, yPct: 68 },
        ],
    },
    scrapyard: {
        biome: 'scrapyard',
        oilArtKey: 'zoneScrapyardOil',
        oilNightArtKey: 'zoneScrapyardOil',
        deskArtKey: 'zoneScrapyardDesk',
        walkBounds: { minX: 16, maxX: 84, minY: 26, maxY: 78 },
        waypoints: [
            { id: 'scrap-c', x: 50, y: 52 },
            { id: 'scrap-w', x: 30, y: 50 },
            { id: 'scrap-e', x: 70, y: 50 },
            { id: 'scrap-n', x: 50, y: 34 },
            { id: 'scrap-s', x: 48, y: 68 },
        ],
        lotCoordsOil: [
            { xPct: 30, yPct: 44 },
            { xPct: 70, yPct: 44 },
            { xPct: 50, yPct: 66 },
        ],
        lotCoordsDesk: [
            { xPct: 31, yPct: 44 },
            { xPct: 69, yPct: 44 },
            { xPct: 50, yPct: 66 },
        ],
    },
    river: {
        biome: 'river',
        oilArtKey: 'zoneRiverOil',
        oilNightArtKey: 'zoneRiverOil',
        deskArtKey: 'zoneRiverDesk',
        walkBounds: { minX: 14, maxX: 86, minY: 32, maxY: 82 },
        waypoints: [
            { id: 'riv-c', x: 50, y: 56 },
            { id: 'riv-w', x: 28, y: 58 },
            { id: 'riv-e', x: 74, y: 54 },
            { id: 'riv-s', x: 52, y: 74 },
        ],
        lotCoordsOil: [
            { xPct: 30, yPct: 48 },
            { xPct: 70, yPct: 46 },
            { xPct: 52, yPct: 68 },
        ],
        lotCoordsDesk: [
            { xPct: 31, yPct: 48 },
            { xPct: 69, yPct: 46 },
            { xPct: 52, yPct: 68 },
        ],
    },
    substation: {
        biome: 'substation',
        oilArtKey: 'zoneSubstationOil',
        oilNightArtKey: 'zoneSubstationOil',
        deskArtKey: 'zoneSubstationDesk',
        walkBounds: { minX: 18, maxX: 84, minY: 26, maxY: 80 },
        waypoints: [
            { id: 'sub-c', x: 52, y: 52 },
            { id: 'sub-nw', x: 38, y: 40 },
            { id: 'sub-ne', x: 68, y: 40 },
            { id: 'sub-s', x: 54, y: 68 },
        ],
        lotCoordsOil: [
            { xPct: 34, yPct: 46 },
            { xPct: 68, yPct: 44 },
            { xPct: 52, yPct: 68 },
        ],
        lotCoordsDesk: [
            { xPct: 35, yPct: 46 },
            { xPct: 67, yPct: 44 },
            { xPct: 52, yPct: 68 },
        ],
    },
});

// 首批核心与预设外扩分区目录（支持在此之后无限动态拓疆新分区）
export const BUILTIN_ZONE_CATALOG = Object.freeze([
    {
        id: 'kiln_yard',
        name: '旧砖窑内院',
        shortName: '内院',
        biome: 'yard',
        kind: 'core',
        defaultUnlocked: true,
        order: 0,
        description: '火塘与旧砖窑所在的内庭，营地生活与议事中心。',
        expandCost: null,
        portals: [
            { toZoneId: 'wasteland_gate', edge: 'north', x: 49, y: 14, spawnX: 50, spawnY: 76 },
            { toZoneId: 'farm_slope', edge: 'east', x: 91, y: 49, spawnX: 16, spawnY: 52 },
            { toZoneId: 'outer_wall', edge: 'south', x: 52, y: 88, spawnX: 50, spawnY: 24 },
            { toZoneId: 'west_scrapyard', edge: 'west', x: 10, y: 49, spawnX: 83, spawnY: 52 },
        ],
        zoneLots: [], // 直接沿用 config.lots（lot-core / lot-1a..2b）
    },
    {
        id: 'wasteland_gate',
        name: '荒原路口',
        shortName: '荒原口',
        biome: 'gate',
        kind: 'core',
        defaultUnlocked: true,
        order: 1,
        description: '北门木栅外的旧国道岔口，外勤集结、脚印排查与行商停靠之处。',
        expandCost: null,
        portals: [
            { toZoneId: EXTERNAL_EXPEDITION_ZONE_ID, edge: 'north', label: '出营荒原', x: 52, y: 17, spawnX: 52, spawnY: 26 },
            { toZoneId: 'kiln_yard', edge: 'south', x: 50, y: 85, spawnX: 62, spawnY: 28 },
        ],
        zoneLots: [
            { id: 'z-gate-1', ring: 1, label: '北门哨卡位', xOil: 23, yOil: 50, xDesk: 24, yDesk: 50 },
            { id: 'z-gate-2', ring: 2, label: '路障掩体位', xOil: 77, yOil: 50, xDesk: 76, yDesk: 50 },
            {
                id: 'z-gate-3',
                ring: 2,
                label: '堵路货柜堆（待清障）',
                xOil: 26,
                yOil: 68,
                xDesk: 27,
                yDesk: 68,
                needsClear: true,
                clearCost: { wood: 4, scrap: 2 },
                clearReward: { scrap: 6, scrip: 3, component: 1 },
            },
        ],
    },
    {
        id: 'farm_slope',
        name: '东侧农牧坡',
        shortName: '农牧坡',
        biome: 'farm',
        kind: 'expansion',
        defaultUnlocked: false,
        autoUnlockRule: { minRing: 2 },
        order: 2,
        description: '向阳缓坡，可垦废土菜畦与搭设畜棚，也需严防酸雨与夜狼侵袭。',
        expandCost: { wood: 8, scrap: 4 },
        expandSeconds: 40,
        portals: [
            { toZoneId: 'kiln_yard', edge: 'west', x: 11, y: 52, spawnX: 83, spawnY: 50 },
            { toZoneId: 'outer_wall', edge: 'south', x: 48, y: 85, spawnX: 82, spawnY: 48 },
            { toZoneId: 'river_bank', edge: 'east', x: 89, y: 50, spawnX: 16, spawnY: 52 },
        ],
        zoneLots: [
            { id: 'z-farm-1', ring: 2, label: '东坡棚舍位', xOil: 30, yOil: 37, xDesk: 38, yDesk: 38 },
            { id: 'z-farm-2', ring: 2, label: '坡顶蓄水位', xOil: 71, yOil: 38, xDesk: 64, yDesk: 40 },
            {
                id: 'z-farm-3',
                ring: 2,
                label: '荒坡旧谷仓（待清障）',
                xOil: 68,
                yOil: 66,
                xDesk: 62,
                yDesk: 65,
                needsClear: true,
                clearCost: { wood: 4 },
                clearReward: { food: 8, wood: 6, fuel: 2 },
            },
        ],
        hasHomestead: true,
    },
    {
        id: 'outer_wall',
        name: '南侧外墙带',
        shortName: '外墙带',
        biome: 'wall',
        kind: 'expansion',
        defaultUnlocked: false,
        autoUnlockRule: { minWallLevel: 1, minRing: 2 },
        order: 3,
        description: '正面迎向废土南坡的工事与工坊带，架设围墙、哨塔与陷阱的核心防线。',
        expandCost: { wood: 10, scrap: 8 },
        expandSeconds: 45,
        portals: [
            { toZoneId: 'kiln_yard', edge: 'north', x: 50, y: 18, spawnX: 50, spawnY: 78 },
            { toZoneId: 'farm_slope', edge: 'east', x: 89, y: 48, spawnX: 48, spawnY: 76 },
            { toZoneId: 'substation_ruin', edge: 'south', x: 52, y: 85, spawnX: 50, spawnY: 22 },
        ],
        zoneLots: [
            { id: 'z-wall-1', ring: 2, label: '南防堡垒位', xOil: 25, yOil: 44, xDesk: 26, yDesk: 44 },
            { id: 'z-wall-2', ring: 2, label: '南坡哨位', xOil: 74, yOil: 42, xDesk: 73, yDesk: 42 },
            { id: 'z-wall-3', ring: 2, label: '工防修械位', xOil: 52, yOil: 56, xDesk: 52, yDesk: 56 },
            {
                id: 'z-wall-4',
                ring: 2,
                label: '塌方弹药壕（待清障）',
                xOil: 50,
                yOil: 36,
                xDesk: 52,
                yDesk: 35,
                needsClear: true,
                clearCost: { wood: 5, scrap: 4 },
                clearReward: { alloy: 3, chemical: 2, scrap: 6 },
            },
        ],
    },
    {
        id: 'west_scrapyard',
        name: '西侧废车场',
        shortName: '废车场',
        biome: 'scrapyard',
        kind: 'frontier',
        defaultUnlocked: false,
        order: 4,
        parentZoneId: 'kiln_yard',
        parentEdge: 'west',
        description: '锈蚀货车与钢架林立的废料沟，拆解棚与工坊废铁产出 +50%、木材 +25%（不适合农耕或住人）。',
        expandCost: { wood: 12, scrap: 8 },
        expandSeconds: 50,
        portals: [
            { toZoneId: 'kiln_yard', edge: 'east', x: 89, y: 52, spawnX: 16, spawnY: 52 },
        ],
        zoneLots: [
            { id: 'z-scrap-1', ring: 2, label: '拆解坪东', xOil: 30, yOil: 45, xDesk: 31, yDesk: 45 },
            { id: 'z-scrap-2', ring: 2, label: '拆解坪西', xOil: 68, yOil: 45, xDesk: 67, yDesk: 45 },
            { id: 'z-scrap-3', ring: 2, label: '废车棚位', xOil: 50, yOil: 65, xDesk: 50, yDesk: 65 },
            {
                id: 'z-scrap-4',
                ring: 2,
                label: '报废重卡残骸（待清障）',
                xOil: 50,
                yOil: 34,
                xDesk: 50,
                yDesk: 35,
                needsClear: true,
                clearCost: { wood: 4, fuel: 1 },
                clearReward: { scrap: 12, alloy: 3, component: 3 },
            },
        ],
    },
    {
        id: 'river_bank',
        name: '东谷干涸河滩',
        shortName: '干河滩',
        biome: 'river',
        kind: 'frontier',
        defaultUnlocked: false,
        order: 5,
        parentZoneId: 'farm_slope',
        parentEdge: 'east',
        description: '尚存地下水脉的淤泥河滩，水井产出 +50%、菜圃 +25%（低洼湿滑不可建重工事）。',
        expandCost: { wood: 14, scrap: 10 },
        expandSeconds: 55,
        portals: [
            { toZoneId: 'farm_slope', edge: 'west', x: 11, y: 52, spawnX: 83, spawnY: 50 },
        ],
        zoneLots: [
            { id: 'z-river-1', ring: 2, label: '河滩水井位', xOil: 30, yOil: 48, xDesk: 31, yDesk: 48 },
            { id: 'z-river-2', ring: 2, label: '淤泥垦殖位', xOil: 70, yOil: 46, xDesk: 69, yDesk: 46 },
            {
                id: 'z-river-3',
                ring: 2,
                label: '淤塞滤水闸（待清障）',
                xOil: 52,
                yOil: 68,
                xDesk: 52,
                yDesk: 68,
                needsClear: true,
                clearCost: { wood: 4, scrap: 3 },
                clearReward: { water: 10, chemical: 3, component: 1 },
            },
        ],
        hasHomestead: true,
    },
    {
        id: 'substation_ruin',
        name: '南郊废弃变电站',
        shortName: '变电站',
        biome: 'substation',
        kind: 'frontier',
        defaultUnlocked: false,
        order: 6,
        parentZoneId: 'outer_wall',
        parentEdge: 'south',
        description: '残存高压铁架与水泥掩体的旧电厂基座，电力产出 +60%、废铁 +25%、防御 +25%（全硬质水泥面无法农耕掘井）。',
        expandCost: { wood: 16, scrap: 14 },
        expandSeconds: 60,
        portals: [
            { toZoneId: 'outer_wall', edge: 'north', x: 50, y: 18, spawnX: 52, spawnY: 78 },
        ],
        zoneLots: [
            { id: 'z-sub-1', ring: 2, label: '配电室基座', xOil: 34, yOil: 46, xDesk: 35, yDesk: 46 },
            { id: 'z-sub-2', ring: 2, label: '铁塔哨台位', xOil: 68, yOil: 44, xDesk: 67, yDesk: 44 },
            { id: 'z-sub-3', ring: 2, label: '外环截击位', xOil: 52, yOil: 68, xDesk: 52, yDesk: 68 },
            {
                id: 'z-sub-4',
                ring: 2,
                label: '受损主变压器（待清障修复）',
                xOil: 52,
                yOil: 34,
                xDesk: 52,
                yDesk: 34,
                needsClear: true,
                clearCost: { scrap: 6, component: 2 },
                clearReward: { component: 2, scrap: 4 },
                clearBonusKw: 15,
            },
        ],
    },
]);

const CATALOG_BY_ID = new Map(BUILTIN_ZONE_CATALOG.map((z) => [z.id, z]));

const DYNAMIC_FRONTIER_NAMES = Object.freeze([
    { name: '外环林缘垦区', shortName: '林缘区', biome: 'farm' },
    { name: '旧窑外壕哨段', shortName: '外壕段', biome: 'wall' },
    { name: '碎石坡补给坪', shortName: '碎石坡', biome: 'gate' },
    { name: '残钢车骸沟', shortName: '车骸沟', biome: 'scrapyard' },
    { name: '荒谷浅滩水脉', shortName: '浅滩谷', biome: 'river' },
    { name: '铁塔高压外翼', shortName: '铁塔翼', biome: 'substation' },
]);

function clonePortal(p) {
    return {
        toZoneId: String(p.toZoneId),
        edge: String(p.edge || 'east'),
        label: p.label ? String(p.label) : '',
        x: Number(p.x) || 50,
        y: Number(p.y) || 50,
        spawnX: Number(p.spawnX) || 50,
        spawnY: Number(p.spawnY) || 55,
    };
}

function createZoneRecordFromTemplate(tpl, unlockedOverride = null) {
    return {
        id: tpl.id,
        name: tpl.name,
        shortName: tpl.shortName || tpl.name.slice(0, 4),
        biome: tpl.biome || 'yard',
        kind: tpl.kind || 'expansion',
        order: Number.isFinite(tpl.order) ? tpl.order : 99,
        unlocked: unlockedOverride !== null ? Boolean(unlockedOverride) : Boolean(tpl.defaultUnlocked),
        description: tpl.description || '',
        expandCost: tpl.expandCost ? { ...tpl.expandCost } : null,
        expandSeconds: Number(tpl.expandSeconds) || 45,
        hasHomestead: Boolean(tpl.hasHomestead),
        portals: (tpl.portals || []).map(clonePortal),
        zoneLots: (tpl.zoneLots || []).map((l) => ({ ...l })),
        custom: false,
    };
}

export function createInitialZonesState() {
    const byId = {};
    const order = [];
    for (const tpl of BUILTIN_ZONE_CATALOG) {
        byId[tpl.id] = createZoneRecordFromTemplate(tpl);
        order.push(tpl.id);
    }
    return {
        byId,
        order,
        activeZoneId: 'kiln_yard',
        dynamicCount: 0,
        ops: [],
    };
}

export function ensureZonesState(state) {
    if (!state || typeof state !== 'object') return createInitialZonesState();
    if (!state.zones || !state.zones.byId) {
        state.zones = createInitialZonesState();
    } else {
        for (const tpl of BUILTIN_ZONE_CATALOG) {
            if (!state.zones.byId[tpl.id]) {
                state.zones.byId[tpl.id] = createZoneRecordFromTemplate(tpl);
                if (!state.zones.order.includes(tpl.id)) state.zones.order.push(tpl.id);
            }
        }
    }
    return state.zones;
}

// 为已解锁的新分区把它的专属地块注入 state.camp.lots（不覆盖已有地块，保持老存档完整）
export function materializeZoneLotsIntoCamp(state, zoneId) {
    const zones = ensureZonesState(state);
    const zone = zones.byId[zoneId];
    if (!zone || !zone.unlocked || !state?.camp?.lots) return [];
    const added = [];
    const preset = ZONE_BIOME_PRESETS[zone.biome] || ZONE_BIOME_PRESETS.yard;
    const lotDefs = Array.isArray(zone.zoneLots) ? zone.zoneLots : [];
    lotDefs.forEach((def, idx) => {
        if (!def || !def.id) return;
        if (state.camp.lots[def.id]) {
            if (!state.camp.lots[def.id].zoneId) state.camp.lots[def.id].zoneId = zoneId;
            state.camp.lots[def.id].biome = zone.biome || 'yard';
            // 同步新版宽视野坐标，避免老存档继续挤在旧坐标上
            if (Number.isFinite(def.xOil)) state.camp.lots[def.id].xOil = def.xOil;
            if (Number.isFinite(def.yOil)) state.camp.lots[def.id].yOil = def.yOil;
            if (Number.isFinite(def.xDesk)) state.camp.lots[def.id].xDesk = def.xDesk;
            if (Number.isFinite(def.yDesk)) state.camp.lots[def.id].yDesk = def.yDesk;
            return;
        }
        const oilFallback = preset.lotCoordsOil[idx % preset.lotCoordsOil.length] || { xPct: 50, yPct: 50 };
        const deskFallback = preset.lotCoordsDesk[idx % preset.lotCoordsDesk.length] || { xPct: 50, yPct: 50 };
        state.camp.lots[def.id] = {
            id: def.id,
            zoneId,
            biome: zone.biome || 'yard',
            ring: Number.isInteger(def.ring) ? def.ring : 2,
            label: def.label || `${zone.shortName}营位${idx + 1}`,
            angle: idx * 90,
            unlocked: !def.needsClear,
            needsClear: Boolean(def.needsClear),
            cleared: !def.needsClear,
            ...(def.clearCost ? { clearCost: { ...def.clearCost } } : {}),
            ...(def.clearReward ? { clearReward: { ...def.clearReward } } : {}),
            ...(Number.isFinite(Number(def.clearBonusKw)) ? { clearBonusKw: Number(def.clearBonusKw) } : {}),
            building: null,
            project: null,
            mods: [],
            powerEnabled: true,
            workers: [],
            efficiencyMult: 0,
            durability: 100,
            xOil: Number.isFinite(def.xOil) ? def.xOil : oilFallback.xPct,
            yOil: Number.isFinite(def.yOil) ? def.yOil : oilFallback.yPct,
            xDesk: Number.isFinite(def.xDesk) ? def.xDesk : deskFallback.xPct,
            yDesk: Number.isFinite(def.yDesk) ? def.yDesk : deskFallback.yPct,
        };
        added.push(def.id);
    });
    return added;
}

// 依据营地现有进度（外环解锁/围墙等级）同步首批核心分区的自动解锁，并确保所有地块都带 zoneId
export function syncZonesWithCampState(state) {
    const zones = ensureZonesState(state);
    const camp = state?.camp;
    if (!camp) return zones;

    // 既有默认地块归属 kiln_yard
    for (const lot of Object.values(camp.lots || {})) {
        if (lot && !lot.zoneId) {
            lot.zoneId = 'kiln_yard';
        }
    }

    const unlockedRing = Number(camp.unlockedRing) || 1;
    const wallLevel = Number(camp.wallLevel) || 0;

    for (const tpl of BUILTIN_ZONE_CATALOG) {
        const rec = zones.byId[tpl.id];
        if (!rec) continue;
        // 老存档自动迁移到专属地形（废车场->scrapyard / 干河滩->river / 变电站->substation）与新版宽阔坐标
        if (tpl.biome && rec.biome !== tpl.biome) rec.biome = tpl.biome;
        if (tpl.description) rec.description = tpl.description;
        if (Array.isArray(tpl.zoneLots) && tpl.zoneLots.length) {
            rec.zoneLots = tpl.zoneLots.map((l) => ({ ...l }));
        }
        if (Array.isArray(tpl.portals) && tpl.portals.length && Array.isArray(rec.portals)) {
            const tplPortalByTo = new Map(tpl.portals.map((p) => [p.toZoneId, p]));
            for (const p of rec.portals) {
                const tp = tplPortalByTo.get(p?.toZoneId);
                if (tp) {
                    p.x = tp.x;
                    p.y = tp.y;
                    p.spawnX = tp.spawnX;
                    p.spawnY = tp.spawnY;
                }
            }
        }
        if (tpl.defaultUnlocked) rec.unlocked = true;
        if (!rec.unlocked && tpl.autoUnlockRule) {
            const r = tpl.autoUnlockRule;
            const hitRing = Number.isInteger(r.minRing) && unlockedRing >= r.minRing;
            const hitWall = Number.isInteger(r.minWallLevel) && wallLevel >= r.minWallLevel;
            if (hitRing || hitWall) {
                rec.unlocked = true;
            }
        }
        if (rec.unlocked) {
            materializeZoneLotsIntoCamp(state, rec.id);
        }
    }

    // 同步任何自定义/动态拓疆分区的地块，并确保全营地块全部标明所属 biome
    for (const zId of zones.order) {
        const rec = zones.byId[zId];
        if (rec && rec.unlocked) {
            materializeZoneLotsIntoCamp(state, zId);
        }
    }
    for (const lot of Object.values(camp.lots || {})) {
        if (!lot) continue;
        const z = zones.byId[lot.zoneId || 'kiln_yard'];
        lot.biome = z?.biome || 'yard';
    }

    if (!zones.activeZoneId || !zones.byId[zones.activeZoneId]?.unlocked) {
        zones.activeZoneId = 'kiln_yard';
    }
    return zones;
}

export function getZoneBiomePreset(biome) {
    return ZONE_BIOME_PRESETS[biome] || ZONE_BIOME_PRESETS.yard;
}

export function listUnlockedZones(state) {
    const zones = ensureZonesState(state);
    return zones.order
        .map((id) => zones.byId[id])
        .filter((z) => z && z.unlocked);
}

export function getZoneById(state, zoneId) {
    const zones = ensureZonesState(state);
    return zones.byId[zoneId] || zones.byId.kiln_yard;
}

// 取得当前分区的所有地块（返回一个 { [lotId]: lot } 映射，直接兼容 computeIsoLayout）
export function getLotsForZone(camp, zoneId = 'kiln_yard') {
    const target = zoneId || 'kiln_yard';
    const out = {};
    for (const [id, lot] of Object.entries(camp?.lots || {})) {
        if (!lot) continue;
        const lotZone = lot.zoneId || 'kiln_yard';
        if (lotZone === target) out[id] = lot;
    }
    return out;
}

// 查找当前分区的所有出口路标（含已连通分区、出营荒原入口、以及尚未解锁的可拓疆方向）
export function getZonePortalsView(state, zoneId) {
    const zones = ensureZonesState(state);
    const zone = zones.byId[zoneId];
    if (!zone) return [];
    const out = [];
    for (const p of zone.portals || []) {
        if (p.toZoneId === EXTERNAL_EXPEDITION_ZONE_ID) {
            out.push({
                ...p,
                unlocked: true,
                isExternal: true,
                arrow: EDGE_ARROW[p.edge] || '↑',
                displayLabel: p.label || '出营荒原',
                targetName: '出营荒原',
            });
            continue;
        }
        const target = zones.byId[p.toZoneId];
        if (!target) continue;
        out.push({
            ...p,
            unlocked: Boolean(target.unlocked),
            isExternal: false,
            arrow: EDGE_ARROW[p.edge] || '→',
            displayLabel: p.label || target.shortName || target.name,
            targetName: target.name,
            expandCost: target.expandCost || { wood: 12, scrap: 8 },
            biome: target.biome,
        });
    }
    return out;
}

// 列出当前可以拓疆解锁的所有候选方向（优先列出已连通但未解锁的预设分区，全部解锁后允许在任意空余边无限开辟新荒原分区！）
export function listExpandableFrontiers(state, fromZoneId = null) {
    const zones = ensureZonesState(state);
    const unlocked = listUnlockedZones(state);
    const candidates = [];
    const seenTarget = new Set();

    // 1. 已解锁分区直接相连但尚未解锁的预设分区
    for (const z of unlocked) {
        if (fromZoneId && z.id !== fromZoneId) continue;
        for (const p of z.portals || []) {
            if (p.toZoneId === EXTERNAL_EXPEDITION_ZONE_ID) continue;
            const target = zones.byId[p.toZoneId];
            if (target && !target.unlocked && !seenTarget.has(target.id)) {
                seenTarget.add(target.id);
                candidates.push({
                    kind: 'unlock-builtin',
                    zoneId: target.id,
                    parentZoneId: z.id,
                    parentZoneName: z.shortName || z.name,
                    edge: p.edge,
                    arrow: EDGE_ARROW[p.edge] || '→',
                    name: target.name,
                    shortName: target.shortName,
                    biome: target.biome,
                    description: target.description,
                    cost: target.expandCost || { wood: 12, scrap: 8 },
                    hasHomestead: Boolean(target.hasHomestead),
                });
            }
        }
    }

    // 2. 无限动态拓疆：在当前已解锁分区的空闲方位（north/east/south/west 尚未有路标）提供新建拓疆分区选项
    const hostZones = fromZoneId ? [zones.byId[fromZoneId]].filter(Boolean) : unlocked;
    const edgeOrder = ['east', 'south', 'west', 'north'];
    const dynIndex = Number(zones.dynamicCount) || 0;
    for (const hz of hostZones) {
        if (!hz || !hz.unlocked) continue;
        const usedEdges = new Set((hz.portals || []).map((p) => p.edge));
        const freeEdge = edgeOrder.find((e) => !usedEdges.has(e));
        if (!freeEdge) continue;
        // 只有在没有预设待解锁项，或用户聚焦特定边界分区时才展示动态新垦区
        if (candidates.length >= 3) break;
        const template = DYNAMIC_FRONTIER_NAMES[(dynIndex + candidates.length) % DYNAMIC_FRONTIER_NAMES.length];
        const nextId = `frontier_${dynIndex + 1}`;
        const scale = 1 + Math.floor(dynIndex / 2) * 0.35;
        candidates.push({
            kind: 'annex-dynamic',
            zoneId: nextId,
            parentZoneId: hz.id,
            parentZoneName: hz.shortName || hz.name,
            edge: freeEdge,
            arrow: EDGE_ARROW[freeEdge] || '→',
            name: `${template.name}${dynIndex >= DYNAMIC_FRONTIER_NAMES.length ? `·${dynIndex + 1}` : ''}`,
            shortName: template.shortName,
            biome: template.biome,
            description: `自「${hz.shortName}」向${freeEdge === 'east' ? '东' : (freeEdge === 'west' ? '西' : (freeEdge === 'north' ? '北' : '南'))}侧清障拓疆，新增 3 处可建营位${template.biome === 'farm' ? '与垦殖缓坡' : ''}。`,
            cost: {
                wood: Math.round(14 * scale),
                scrap: Math.round(10 * scale),
            },
            hasHomestead: template.biome === 'farm',
        });
    }

    return candidates;
}

// 执行「拓疆分区」op（支持解锁预设分区 OR 无限新增动态自定义/AI 命名分区）
export function applyZoneExpandOp(state, op = {}) {
    const zones = ensureZonesState(state);
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'no-camp', message: '营地尚未建立。' };

    const rawZoneId = String(op.zoneId || '').trim();
    if (!rawZoneId) return { ok: false, reason: 'missing-zone-id', message: '缺少目标分区 ID。' };

    const existing = zones.byId[rawZoneId];
    if (existing) {
        if (existing.unlocked) {
            return { ok: true, alreadyUnlocked: true, zone: existing };
        }
        const cost = existing.expandCost || { wood: 10, scrap: 6 };
        if (!op.free) {
            const afford = hasEnoughResources(camp.resources, cost);
            if (!afford.ok) {
                return { ok: false, reason: 'insufficient-resources', message: '拓疆所需建材不足。' };
            }
            deductResources(camp, cost);
        }
        existing.unlocked = true;
        const addedLots = materializeZoneLotsIntoCamp(state, existing.id);
        zones.ops.push({ ...op, resolvedZoneId: existing.id, addedLots });
        return { ok: true, zone: existing, addedLots };
    }

    // 动态无限拓疆：根据 parentZoneId + edge 创建全新连通分区
    const parentId = String(op.parentZoneId || 'kiln_yard').trim();
    const parent = zones.byId[parentId];
    if (!parent || !parent.unlocked) {
        return { ok: false, reason: 'invalid-parent-zone', message: '父级连通分区不存在或未解锁。' };
    }
    const edge = ['north', 'south', 'east', 'west', 'down', 'up'].includes(op.edge) ? op.edge : 'east';
    const oppEdge = OPPOSITE_EDGE[edge] || 'west';
    const biome = ZONE_BIOME_PRESETS[op.biome] ? op.biome : 'wall';
    const dynIndex = (Number(zones.dynamicCount) || 0) + 1;
    const tpl = DYNAMIC_FRONTIER_NAMES[(dynIndex - 1) % DYNAMIC_FRONTIER_NAMES.length];
    const name = String(op.name || tpl.name).trim().slice(0, 24);
    const shortName = String(op.shortName || name.slice(0, 4)).trim().slice(0, 8);
    const scale = 1 + Math.floor((dynIndex - 1) / 2) * 0.35;
    const cost = { wood: Math.round(14 * scale), scrap: Math.round(10 * scale) };

    if (!op.free) {
        const afford = hasEnoughResources(camp.resources, cost);
        if (!afford.ok) {
            return { ok: false, reason: 'insufficient-resources', message: '拓疆所需建材不足。' };
        }
        deductResources(camp, cost);
    }

    const preset = ZONE_BIOME_PRESETS[biome];
    const parentPortalPos = EDGE_PORTAL_DEFAULTS[edge] || EDGE_PORTAL_DEFAULTS.east;
    const childPortalPos = EDGE_PORTAL_DEFAULTS[oppEdge] || EDGE_PORTAL_DEFAULTS.west;

    const newZone = {
        id: rawZoneId,
        name,
        shortName,
        biome,
        kind: 'frontier',
        order: zones.order.length,
        unlocked: true,
        description: String(op.description || `由「${parent.name}」外扩开辟的新营地分区。`).slice(0, 120),
        expandCost: cost,
        expandSeconds: 50,
        hasHomestead: biome === 'farm',
        portals: [
            {
                toZoneId: parent.id,
                edge: oppEdge,
                label: parent.shortName,
                x: childPortalPos.x,
                y: childPortalPos.y,
                spawnX: parentPortalPos.spawnX,
                spawnY: parentPortalPos.spawnY,
            },
        ],
        zoneLots: [0, 1, 2].map((i) => ({
            id: `z-${rawZoneId}-${i + 1}`,
            ring: 2,
            label: `${shortName}营位${i + 1}`,
            xOil: preset.lotCoordsOil[i]?.xPct ?? (32 + i * 18),
            yOil: preset.lotCoordsOil[i]?.yPct ?? 50,
            xDesk: preset.lotCoordsDesk[i]?.xPct ?? (38 + i * 13),
            yDesk: preset.lotCoordsDesk[i]?.yPct ?? 50,
        })),
        custom: true,
    };

    zones.byId[rawZoneId] = newZone;
    zones.order.push(rawZoneId);
    zones.dynamicCount = dynIndex;

    // 双向挂接父级分区路标（若父级该方向尚未绑定）
    if (!parent.portals.some((p) => p.toZoneId === rawZoneId)) {
        parent.portals.push({
            toZoneId: rawZoneId,
            edge,
            label: shortName,
            x: parentPortalPos.x,
            y: parentPortalPos.y,
            spawnX: childPortalPos.spawnX,
            spawnY: childPortalPos.spawnY,
        });
    }

    const addedLots = materializeZoneLotsIntoCamp(state, rawZoneId);
    zones.ops.push({ ...op, resolvedZoneId: rawZoneId, addedLots });
    return { ok: true, zone: newZone, addedLots };
}

// 为空闲漫游的 NPC 按稳定哈希分配到当前已解锁的各分区（保证切区时各区都有生活气息，且主角始终跟随玩家所在分区）
export function assignRoamerZoneId(survivorId, unlockedZones = [], { camp = null, questZoneMap = null } = {}) {
    if (survivorId === 'lead') return null; // 主角由玩家控制所在区
    if (questZoneMap && questZoneMap.has(survivorId)) {
        return questZoneMap.get(survivorId);
    }
    const post = camp?.assignments?.[survivorId];
    if (post) {
        const lotId = String(post).startsWith('build:') ? String(post).slice(6) : String(post);
        const lot = camp?.lots?.[lotId];
        if (lot?.zoneId) return lot.zoneId;
        return 'kiln_yard';
    }
    const list = Array.isArray(unlockedZones) && unlockedZones.length ? unlockedZones : [{ id: 'kiln_yard' }];
    let h = 2166136261 >>> 0;
    const s = String(survivorId || '');
    for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    // 约 55% 留在核心内院，其余自然分布到农牧坡/外墙带/荒原口与新扩分区
    if (list.length === 1 || (h % 100) < 50) return 'kiln_yard';
    const others = list.filter((z) => z.id !== 'kiln_yard');
    return others[h % others.length]?.id || 'kiln_yard';
}

export function getCatalogZoneById(zoneId) {
    return CATALOG_BY_ID.get(zoneId) || null;
}

// ---------------------------------------------------------------------------
// Phase 1A：7 分区特化光环（同类建筑达 3 座触发 T1，5 座触发 T2）
// ---------------------------------------------------------------------------
export const ZONE_SPECIALIZATION_RULES = Object.freeze({
    yard: {
        biome: 'yard',
        title: '宜居社区',
        matchBuildings: ['hearth', 'core-fire', 'tent', 'medical', 'clinic', 'design_studio'],
        matchCategories: ['shelter', 'medical'],
        tier1: { minCount: 3, label: '宜居社区 I', bonuses: { energyRecBonus: 10, moraleBonus: 3, sanityDecayMult: 0.85 } },
        tier2: { minCount: 5, label: '宜居社区 II', bonuses: { energyRecBonus: 18, moraleBonus: 6, sanityDecayMult: 0.75 } },
    },
    farm: {
        biome: 'farm',
        title: '生态农牧区',
        matchBuildings: ['garden', 'farm', 'well', 'biogas_digester', 'water_tower'],
        matchCategories: ['production'],
        tier1: { minCount: 3, label: '生态农牧区 I', bonuses: { foodMult: 1.15, acidResistMult: 1.5, biogasPowerBonus: 3 } },
        tier2: { minCount: 5, label: '生态农牧区 II', bonuses: { foodMult: 1.25, acidResistMult: 2.0, biogasPowerBonus: 6 } },
    },
    scrapyard: {
        biome: 'scrapyard',
        title: '重工制造区',
        matchBuildings: ['smelter', 'machine_shop', 'salvage_shed', 'workshop'],
        matchCategories: ['facility', 'production'],
        tier1: { minCount: 3, label: '重工制造区 I', bonuses: { prodMult: 1.12, craftSpeedMult: 1.15, noiseDelta: 4 } },
        tier2: { minCount: 5, label: '重工制造区 II', bonuses: { prodMult: 1.2, craftSpeedMult: 1.25, noiseDelta: 8 } },
    },
    substation: {
        biome: 'substation',
        title: '能源枢纽区',
        matchBuildings: ['diesel_gen', 'battery_bank', 'thermal_hub', 'biogas_digester', 'workshop'],
        matchCategories: ['facility'],
        tier1: { minCount: 3, label: '能源枢纽区 I', bonuses: { fuelSaveRatio: 0.15, batteryCapMult: 1.5 } },
        tier2: { minCount: 5, label: '能源枢纽区 II', bonuses: { fuelSaveRatio: 0.25, batteryCapMult: 2.0 } },
    },
    river: {
        biome: 'river',
        title: '水文化工区',
        matchBuildings: ['well', 'water_tower', 'chem_lab', 'medical'],
        matchCategories: ['production', 'medical'],
        tier1: { minCount: 3, label: '水文化工区 I', bonuses: { waterMult: 1.2, chemMult: 1.15 } },
        tier2: { minCount: 5, label: '水文化工区 II', bonuses: { waterMult: 1.35, chemMult: 1.25 } },
    },
    gate: {
        biome: 'gate',
        title: '商贸物流区',
        matchBuildings: ['trade_post', 'storage_hub', 'watchtower', 'salvage_shed'],
        matchCategories: ['facility'],
        tier1: { minCount: 3, label: '商贸物流区 I', bonuses: { tradeDiscount: 0.1, storageCapMult: 1.15 } },
        tier2: { minCount: 5, label: '商贸物流区 II', bonuses: { tradeDiscount: 0.15, storageCapMult: 1.3 } },
    },
    wall: {
        biome: 'wall',
        title: '钢铁防线区',
        matchBuildings: ['wall', 'watchtower', 'auto_turret', 'radar_station'],
        matchCategories: ['wall', 'defense'],
        tier1: { minCount: 3, label: '钢铁防线区 I', bonuses: { defenseMult: 1.15, turretBonus: 1 } },
        tier2: { minCount: 5, label: '钢铁防线区 II', bonuses: { defenseMult: 1.25, turretBonus: 2 } },
    },
});

export function evaluateZoneSpecialization(camp, zones = null, config = null, customRegistry = null) {
    const byZone = {};
    const activeSpecializations = [];
    const grouped = new Map();

    for (const lot of Object.values(camp?.lots || {})) {
        if (!lot?.building) continue;
        const zId = lot.zoneId || 'kiln_yard';
        const biome = lot.biome || zones?.byId?.[zId]?.biome || 'yard';
        if (!grouped.has(zId)) grouped.set(zId, { zoneId: zId, biome, lots: [] });
        grouped.get(zId).lots.push(lot);
    }

    for (const [zId, entry] of grouped.entries()) {
        const rule = ZONE_SPECIALIZATION_RULES[entry.biome] || ZONE_SPECIALIZATION_RULES.yard;
        let matchingCount = 0;
        for (const lot of entry.lots) {
            const bId = lot.building.buildingId;
            const bDef = getBuildingDefV2(bId, config, customRegistry);
            const matched = rule.matchBuildings.includes(bId)
                || (bDef && rule.matchCategories.includes(bDef.category));
            if (matched) matchingCount += 1;
        }
        let tier = 0;
        let label = `${rule.title}（未成型）`;
        let bonuses = {};
        if (matchingCount >= rule.tier2.minCount) {
            tier = 2;
            label = rule.tier2.label;
            bonuses = { ...rule.tier2.bonuses };
        } else if (matchingCount >= rule.tier1.minCount) {
            tier = 1;
            label = rule.tier1.label;
            bonuses = { ...rule.tier1.bonuses };
        }
        const record = {
            zoneId: zId,
            biome: entry.biome,
            title: rule.title,
            label,
            matchingCount,
            tier,
            bonuses,
        };
        byZone[zId] = record;
        if (tier > 0) activeSpecializations.push(record);
    }

    return { byZone, activeSpecializations };
}

// ---------------------------------------------------------------------------
// Phase 1A：地块清障（applyLotClear）——清理废墟/阻障地块，解锁营位并获得惊喜零件/电力奖励
// ---------------------------------------------------------------------------
export function applyLotClear(camp, config, op = {}, context = {}) {
    if (!camp?.lots) return { ok: false, reason: 'camp-missing', message: '营地尚未初始化。' };
    const lotId = String(op.lotId || '').trim();
    const lot = camp.lots[lotId];
    if (!lot) return { ok: false, reason: 'lot-not-found', message: `地块不存在：${lotId}` };
    if (!lot.needsClear) {
        return { ok: false, reason: 'lot-already-clear', message: `地块 ${lot.label || lotId} 无需清障或已清理完毕。` };
    }

    ensureV2ResourcesOnCamp(camp);
    const cost = op.free ? {} : (lot.clearCost || { wood: 4, scrap: 2 });
    const afford = hasEnoughResources(camp.resources, cost);
    if (!afford.ok) {
        return {
            ok: false,
            reason: 'insufficient-resources',
            missing: afford.missing,
            message: `清障材料不足，无法清理 ${lot.label || lotId}。`,
        };
    }

    deductResources(camp, cost);
    lot.needsClear = false;
    lot.cleared = true;
    lot.unlocked = true;
    if (typeof lot.label === 'string') {
        lot.label = lot.label.replace(/（待清障[^）]*）/, '');
    }

    const rewards = {};
    for (const [resId, amt] of Object.entries(lot.clearReward || { scrap: 6, component: 1 })) {
        const gain = Number(amt) || 0;
        if (gain <= 0) continue;
        applyResourceChange(camp, config, resId, gain);
        rewards[resId] = gain;
    }

    let bonusKw = 0;
    if (Number.isFinite(Number(lot.clearBonusKw)) && Number(lot.clearBonusKw) > 0) {
        bonusKw = Number(lot.clearBonusKw);
        camp.substationBonusKw = (Number(camp.substationBonusKw) || 0) + bonusKw;
    }

    return {
        ok: true,
        lotId,
        zoneId: lot.zoneId || 'kiln_yard',
        cost,
        rewards,
        bonusKw,
        day: context.day || 1,
    };
}

// ---------------------------------------------------------------------------
// Phase 1A：相邻地块连线效应（枢纽光环加成 + 重工紧邻居住/医疗污染惩罚）
// ---------------------------------------------------------------------------
const HEAVY_POLLUTER_IDS = new Set(['smelter', 'chem_lab', 'diesel_gen', 'machine_shop']);
const SENSITIVE_LIVING_IDS = new Set(['tent', 'medical', 'clinic', 'hearth', 'core-fire']);

function getLotCoord(lot, fallbackIndex = 0) {
    if (Number.isFinite(Number(lot?.xOil)) && Number.isFinite(Number(lot?.yOil))) {
        return { x: Number(lot.xOil), y: Number(lot.yOil) };
    }
    if (lot?.ring === 0) return { x: 50, y: 50 };
    const angle = Number.isFinite(Number(lot?.angle)) ? Number(lot.angle) : fallbackIndex * 90;
    const rad = (angle * Math.PI) / 180;
    const radius = (Number(lot?.ring) || 1) * 18;
    return { x: 50 + Math.cos(rad) * radius, y: 50 + Math.sin(rad) * radius };
}

export function evaluateLotAdjacency(camp, config = null, customRegistry = null, { radius = 40 } = {}) {
    const byLot = {};
    const links = [];
    let totalMoraleDelta = 0;

    const lotsByZone = new Map();
    for (const lot of Object.values(camp?.lots || {})) {
        if (!lot) continue;
        const zId = lot.zoneId || 'kiln_yard';
        if (!lotsByZone.has(zId)) lotsByZone.set(zId, []);
        lotsByZone.get(zId).push(lot);
        byLot[lot.id] = {
            lotId: lot.id,
            neighbors: [],
            effDelta: 0,
            heatBonus: 0,
            powerSaveRatio: 0,
            moraleDelta: 0,
            pollutionPenalty: 0,
        };
    }

    const seenPairs = new Set();
    for (const zoneLots of lotsByZone.values()) {
        const coords = zoneLots.map((l, idx) => getLotCoord(l, idx));
        for (let i = 0; i < zoneLots.length; i += 1) {
            for (let j = i + 1; j < zoneLots.length; j += 1) {
                const a = zoneLots[i];
                const b = zoneLots[j];
                const dx = coords[i].x - coords[j].x;
                const dy = coords[i].y - coords[j].y;
                const dist = Math.hypot(dx, dy);
                if (dist > radius) continue;

                byLot[a.id].neighbors.push(b.id);
                byLot[b.id].neighbors.push(a.id);

                if (!a.building || !b.building) continue;
                const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
                if (seenPairs.has(pairKey)) continue;
                seenPairs.add(pairKey);

                const applyDirected = (src, dst) => {
                    const srcId = src.building.buildingId;
                    const dstId = dst.building.buildingId;
                    const srcDef = getBuildingDefV2(srcId, config, customRegistry);
                    const dstDef = getBuildingDefV2(dstId, config, customRegistry);
                    const srcMod = computeLotModBonuses(src, customRegistry);
                    const targetRec = byLot[dst.id];

                    // 1. 仓储枢纽：对相邻生产/工坊提供效率光环
                    if (srcId === 'storage_hub' && ['production', 'facility'].includes(dstDef?.category)) {
                        const bonus = src.building.branch === 'B' ? 0.25 : (src.building.branch === 'A' ? 0.22 : 0.15);
                        targetRec.effDelta = Math.round((targetRec.effDelta + bonus) * 100) / 100;
                        links.push({ from: src.id, to: dst.id, kind: 'logistics_aura', label: `仓储枢纽 +${Math.round(bonus * 100)}% 效率` });
                    }
                    // 2. 热力枢纽 / 保温蒸汽管插件：对相邻地块提供热力与节能光环
                    if (srcId === 'thermal_hub' || srcMod.adjHeatBonus > 0) {
                        const hBonus = (srcId === 'thermal_hub' ? (src.building.branch === 'B' ? 20 : (src.building.branch === 'A' ? 16 : 10)) : 0) + srcMod.adjHeatBonus;
                        const pSave = srcId === 'thermal_hub' ? 0.1 : 0;
                        targetRec.heatBonus += hBonus;
                        targetRec.powerSaveRatio = Math.min(0.35, Math.round((targetRec.powerSaveRatio + pSave) * 100) / 100);
                        links.push({ from: src.id, to: dst.id, kind: 'thermal_aura', label: `热力连线 +${hBonus} 热力` });
                    }
                    // 3. 发电/蓄电设施邻接用电设施：线损降低 -10% 功耗
                    if (['diesel_gen', 'battery_bank', 'biogas_digester'].includes(srcId) && (Number(dstDef?.powerDrawKw) || 0) > 0) {
                        targetRec.powerSaveRatio = Math.min(0.35, Math.round((targetRec.powerSaveRatio + 0.1) * 100) / 100);
                        links.push({ from: src.id, to: dst.id, kind: 'power_aura', label: '就近供电 -10% 功耗' });
                    }
                    // 4. 重工/化工紧邻居住/医疗：污染与噪音惩罚
                    const rawPoll = Number(srcDef?.pollution) || 0;
                    const isPolluter = HEAVY_POLLUTER_IDS.has(srcId) || rawPoll >= 5;
                    const isSensitive = SENSITIVE_LIVING_IDS.has(dstId) || ['shelter', 'medical'].includes(dstDef?.category);
                    if (isPolluter && isSensitive && src.powerEnabled !== false) {
                        const mitigated = srcMod.pollutionMult * (srcMod.noiseMult < 1 ? 0.7 : 1);
                        const moraleDrop = -Math.max(1, Math.round(3 * mitigated));
                        const effDrop = -Math.round(0.1 * mitigated * 100) / 100;
                        targetRec.moraleDelta += moraleDrop;
                        targetRec.effDelta = Math.round((targetRec.effDelta + effDrop) * 100) / 100;
                        targetRec.pollutionPenalty += Math.abs(moraleDrop);
                        totalMoraleDelta += moraleDrop;
                        links.push({ from: src.id, to: dst.id, kind: 'pollution_penalty', label: `重工污染 士气${moraleDrop}` });
                    }
                };

                applyDirected(a, b);
                applyDirected(b, a);
            }
        }
    }

    return { byLot, totalMoraleDelta, links };
}
