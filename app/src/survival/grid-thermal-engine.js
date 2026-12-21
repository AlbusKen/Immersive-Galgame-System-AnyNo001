// 《末日求生》2.0 实时电网、4 季气候热网与营地噪音纯函数引擎（Phase 1A）。
// 严禁导入 visual、host、core；全部评估与结算均为纯函数，结果完全可重放。

import {
    computeLotModBonuses,
    getBuildingDefV2,
    getDurabilityStatus,
    getEffectiveBuildingLevelDef,
} from './industry-engine.js';

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// 1. 4 季 14 天极端气候轮转（每 56 天完整轮转一周期）
// ---------------------------------------------------------------------------
export const SEASON_LENGTH_DAYS = 14;

export const WEATHER_SEASONS = Object.freeze([
    {
        id: 'ash_mist',
        index: 0,
        name: '常温灰雾',
        shortLabel: '灰雾季',
        ambientTemp: 14,
        heatDemandPerZone: 4,
        wearMult: 1.0,
        solarMult: 0.9,
        acidRisk: false,
        freezeRisk: false,
        waterDrainBonus: 0,
        description: '灰白浮尘笼罩废土，气温平缓，是扩建与储备的黄金窗口。',
    },
    {
        id: 'acid_rain',
        index: 1,
        name: '强酸雨季',
        shortLabel: '酸雨季',
        ambientTemp: 10,
        heatDemandPerZone: 8,
        wearMult: 1.35,
        solarMult: 0.55,
        acidRisk: true,
        freezeRisk: false,
        waterDrainBonus: 0,
        description: '黄绿酸雨持续冲刷露天设施与农田，加速金属锈蚀，需防酸棚顶与维护保养。',
    },
    {
        id: 'dust_storm',
        index: 2,
        name: '干热沙暴',
        shortLabel: '沙暴季',
        ambientTemp: 34,
        heatDemandPerZone: 2,
        wearMult: 1.25,
        solarMult: 0.5,
        acidRisk: false,
        freezeRisk: false,
        waterDrainBonus: 1,
        description: '热风裹挟细沙磨损机械轴承并削减光伏出力，营地净水消耗抬头。',
    },
    {
        id: 'deep_freeze',
        index: 3,
        name: '极寒冻潮',
        shortLabel: '极寒季',
        ambientTemp: -18,
        heatDemandPerZone: 20,
        wearMult: 1.3,
        solarMult: 0.7,
        acidRisk: false,
        freezeRisk: true,
        waterDrainBonus: 0,
        description: '气温骤降至零下，必须维持足够供暖覆盖与燃料储备，否则夜间将引发严重冻伤。',
    },
]);

export function getWeatherForDay(day = 1, config = null) {
    const safeDay = Math.max(1, Math.floor(Number(day) || 1));
    const zeroBased = safeDay - 1;
    const seasonIndex = Math.floor(zeroBased / SEASON_LENGTH_DAYS) % WEATHER_SEASONS.length;
    const dayInSeason = (zeroBased % SEASON_LENGTH_DAYS) + 1;
    const season = WEATHER_SEASONS[seasonIndex] || WEATHER_SEASONS[0];
    const timeline = Array.isArray(config?.timeline) ? config.timeline : null;
    const weatherEvent = timeline
        ? timeline.find((node) => node && node.kind === 'weather' && Number(node.day) === safeDay)
        : null;
    if (weatherEvent) {
        const title = String(weatherEvent.title || '异常寒流');
        const isCold = /寒|冻|雪|霜/.test(title);
        return {
            ...season,
            id: isCold ? 'cold_snap' : 'timeline_weather',
            name: title.replace(/过境$/, ''),
            shortLabel: isCold ? '寒流过境' : title.slice(0, 4),
            ambientTemp: isCold ? -12 : season.ambientTemp,
            heatDemandPerZone: isCold ? Math.max(16, Number(season.heatDemandPerZone) || 0) : season.heatDemandPerZone,
            freezeRisk: isCold ? true : season.freezeRisk,
            description: weatherEvent.brief || season.description,
            day: safeDay,
            dayInSeason,
            daysRemaining: 0,
            nextSeasonId: season.id,
            nextSeasonName: season.name,
            timelineWeatherId: weatherEvent.id || null,
        };
    }
    return {
        ...season,
        day: safeDay,
        dayInSeason,
        daysRemaining: SEASON_LENGTH_DAYS - dayInSeason,
        nextSeasonId: WEATHER_SEASONS[(seasonIndex + 1) % WEATHER_SEASONS.length].id,
        nextSeasonName: WEATHER_SEASONS[(seasonIndex + 1) % WEATHER_SEASONS.length].name,
    };
}

// 解析自定义原子（预留无缝兼容 Phase 2A 的 customRegistry.buildings[id].atoms）
function sumCustomAtom(bDef, atomKey, fallback = 0) {
    if (!bDef) return fallback;
    if (Number.isFinite(Number(bDef[atomKey]))) return Number(bDef[atomKey]);
    const atoms = Array.isArray(bDef.atoms) ? bDef.atoms : [];
    let total = 0;
    for (const a of atoms) {
        if (!a || typeof a !== 'object') continue;
        if (a.id === atomKey || a.type === atomKey || a.atom === atomKey) {
            total += Number(a.value ?? a.amount ?? a.power ?? 0) || 0;
        }
    }
    return total || fallback;
}

// ---------------------------------------------------------------------------
// 2. 实时电网评估（capacityKw / loadKw / batteryStored / batteryCap / ratio / overloaded）
// ---------------------------------------------------------------------------
export function evaluatePowerGrid(camp, defs = null, customRegistry = null, options = {}) {
    const lots = camp?.lots || {};
    const config = defs && Array.isArray(defs.buildings) ? defs : (Array.isArray(defs) ? { buildings: defs } : null);
    const weather = options.weather || getWeatherForDay(options.day || 1);
    const solarMult = Number.isFinite(Number(weather?.solarMult)) ? Number(weather.solarMult) : 1;
    const fuelAvailable = Number.isFinite(Number(options.fuelAvailable))
        ? Number(options.fuelAvailable)
        : (Number(camp?.resources?.fuel) || 0);
    const enforceFuel = options.enforceFuel === true;
    const substationSpecTier = Number(options.substationSpecTier) || 0;
    const adjacencyByLot = options.adjacencyByLot || {};

    let capacityKw = Math.max(0, Number(camp?.substationBonusKw) || 0);
    let loadKw = 0;
    let batteryCap = 0;
    let fuelRequired = 0;
    const lotPowerMap = {};

    for (const lot of Object.values(lots)) {
        if (!lot?.building) continue;
        const bId = lot.building.buildingId;
        const bDef = getBuildingDefV2(bId, config, customRegistry);
        const lvDef = getEffectiveBuildingLevelDef(bId, lot.building.level || 1, lot.building.branch || null, config, customRegistry);
        const modBonus = computeLotModBonuses(lot, customRegistry);
        const durStat = getDurabilityStatus(lot.durability);
        const powerEnabled = lot.powerEnabled !== false;

        const baseGen = Number(lvDef?.powerGenKw ?? bDef?.powerGenKw ?? sumCustomAtom(bDef, 'power_gen', 0)) || 0;
        const baseDraw = Number(lvDef?.powerDrawKw ?? bDef?.powerDrawKw ?? sumCustomAtom(bDef, 'power_draw', 0)) || 0;
        const baseBat = Number(lvDef?.batteryCapKw ?? bDef?.batteryCapKw ?? 0) || 0;
        const baseFuelNeed = Number(lvDef?.fuelUpkeep ?? bDef?.fuelUpkeep ?? 0) || 0;

        let lotFuelNeed = 0;
        let lotGen = 0;
        let lotDraw = 0;
        let lotBat = baseBat + modBonus.batteryCapKw;
        let fuelStarved = false;

        if (durStat.status !== 'halted') {
            if (powerEnabled) {
                const subFuelSave = (lot.biome === 'substation' ? 0.2 : 0) + (substationSpecTier >= 2 ? 0.25 : (substationSpecTier === 1 ? 0.15 : 0));
                const effectiveFuelSave = Math.min(0.6, subFuelSave + modBonus.fuelSaveRatio);
                lotFuelNeed = round2(baseFuelNeed * (1 - effectiveFuelSave));

                if (enforceFuel && lotFuelNeed > 0 && (fuelRequired + lotFuelNeed) > fuelAvailable + 1e-9) {
                    fuelStarved = true;
                } else {
                    fuelRequired = round2(fuelRequired + lotFuelNeed);
                    const subGenBonus = lot.biome === 'substation' ? 1.25 : 1;
                    lotGen = round2((baseGen * durStat.mult * subGenBonus) + modBonus.powerGenKw + (modBonus.solarGenKw * solarMult));
                }

                const adjSave = clamp(Number(adjacencyByLot[lot.id]?.powerSaveRatio) || 0, 0, 0.4);
                lotDraw = round2(Math.max(0, (baseDraw + modBonus.powerDrawKw) * (1 - adjSave)));
            } else {
                // 单地块拉闸断电：不耗电、不耗油，屋顶被动光伏仍可向电网并网
                lotGen = round2(modBonus.solarGenKw * solarMult);
                lotDraw = 0;
            }
            if (lot.biome === 'substation' && substationSpecTier >= 2) {
                lotBat = round2(lotBat * 2);
            } else if (lot.biome === 'substation' && substationSpecTier === 1) {
                lotBat = round2(lotBat * 1.5);
            }
        } else {
            lotBat = 0;
        }

        capacityKw = round2(capacityKw + lotGen);
        loadKw = round2(loadKw + lotDraw);
        batteryCap = round2(batteryCap + Math.max(0, lotBat));

        lotPowerMap[lot.id] = {
            lotId: lot.id,
            buildingId: bId,
            powerEnabled,
            halted: durStat.status === 'halted',
            fuelStarved,
            genKw: lotGen,
            drawKw: lotDraw,
            batteryCap: Math.max(0, lotBat),
            unpoweredFloor: modBonus.unpoweredFloor,
        };
    }

    const prevBattery = clamp(Number(camp?.grid?.batteryStored) || 0, 0, batteryCap);
    const netKw = round2(capacityKw - loadKw);
    let batteryStored = prevBattery;
    let ratio = 1;
    let overloaded = false;
    let discharging = false;

    if (loadKw <= 0) {
        batteryStored = round2(clamp(prevBattery + Math.max(0, netKw), 0, batteryCap));
        ratio = 1;
        overloaded = false;
    } else if (netKw >= 0) {
        batteryStored = round2(clamp(prevBattery + netKw, 0, batteryCap));
        ratio = 1;
        overloaded = false;
    } else {
        const deficit = -netKw;
        if (prevBattery + 1e-9 >= deficit) {
            batteryStored = round2(Math.max(0, prevBattery - deficit));
            ratio = 1;
            overloaded = false;
            discharging = true;
        } else {
            const totalAvailable = capacityKw + prevBattery;
            batteryStored = 0;
            ratio = round2(clamp(totalAvailable / loadKw, 0, 1));
            overloaded = true;
            discharging = prevBattery > 0;
        }
    }

    for (const entry of Object.values(lotPowerMap)) {
        entry.powered = entry.powerEnabled && !entry.halted && (!overloaded || ratio >= 0.5 || entry.unpoweredFloor > 0);
        entry.powerMult = !entry.powerEnabled
            ? 0
            : (entry.halted ? 0 : (entry.drawKw <= 0 ? 1 : Math.max(entry.unpoweredFloor, ratio)));
    }

    return {
        capacityKw,
        loadKw,
        netKw,
        batteryCap,
        batteryStored,
        prevBatteryStored: prevBattery,
        ratio,
        overloaded,
        discharging,
        fuelRequired,
        lotPowerMap,
    };
}

// ---------------------------------------------------------------------------
// 3. 热网覆盖与严寒冻伤风险评估（按分区计算供暖覆盖率、采暖燃料与冻伤风险）
// ---------------------------------------------------------------------------
export function evaluateThermalNetwork(camp, day = 1, defs = null, customRegistry = null, options = {}) {
    const weather = options.weather || getWeatherForDay(day);
    const config = defs && Array.isArray(defs.buildings) ? defs : (Array.isArray(defs) ? { buildings: defs } : null);
    const lots = camp?.lots || {};
    const adjacencyByLot = options.adjacencyByLot || {};
    const gridRatio = Number.isFinite(Number(options.gridRatio)) ? Number(options.gridRatio) : 1;

    const zoneBuckets = new Map();
    for (const lot of Object.values(lots)) {
        if (!lot) continue;
        const zId = lot.zoneId || 'kiln_yard';
        if (!zoneBuckets.has(zId)) {
            zoneBuckets.set(zId, {
                zoneId: zId,
                biome: lot.biome || 'yard',
                heatOutput: 0,
                insulation: 0,
                heatingFuelNeeded: 0,
                activeLots: 0,
            });
        }
        const bucket = zoneBuckets.get(zId);
        if (!lot.building) continue;
        const durStat = getDurabilityStatus(lot.durability);
        if (durStat.status === 'halted') continue;

        bucket.activeLots += 1;
        const bId = lot.building.buildingId;
        const bDef = getBuildingDefV2(bId, config, customRegistry);
        const lvDef = getEffectiveBuildingLevelDef(bId, lot.building.level || 1, lot.building.branch || null, config, customRegistry);
        const modBonus = computeLotModBonuses(lot, customRegistry);
        const powerOn = lot.powerEnabled !== false;
        const needsPower = (Number(lvDef?.powerDrawKw ?? bDef?.powerDrawKw) || 0) > 0;
        const pFactor = !powerOn ? 0 : (needsPower ? Math.max(0.25, gridRatio) : 1);

        const baseHeat = Number(lvDef?.heatOutput ?? bDef?.heatOutput ?? sumCustomAtom(bDef, 'heat_aura', 0)) || 0;
        const baseIns = Number(lvDef?.insulation ?? bDef?.insulation ?? sumCustomAtom(bDef, 'insulation', 0)) || 0;
        const adjHeat = Number(adjacencyByLot[lot.id]?.heatBonus) || 0;

        bucket.heatOutput = round2(bucket.heatOutput + (baseHeat * durStat.mult * pFactor) + modBonus.heatOutput + adjHeat);
        bucket.insulation = round2(bucket.insulation + baseIns + modBonus.insulation);

        // 严寒/酸雨期，供暖设施按需求消耗采暖燃料（核心火塘在极寒期也需 1 份燃料/木材助燃）
        const heaterFuelBase = bId === 'thermal_hub'
            ? (Number(lvDef?.fuelUpkeep ?? bDef?.fuelUpkeep ?? 1) || 0)
            : (bId === 'hearth' && weather.freezeRisk ? 1 : 0);
        if (powerOn && heaterFuelBase > 0 && (weather.heatDemandPerZone >= 8 || bId === 'thermal_hub')) {
            const extraCold = weather.freezeRisk ? 1.5 : 1;
            const saved = clamp(modBonus.fuelSaveRatio, 0, 0.5);
            bucket.heatingFuelNeeded = round2(bucket.heatingFuelNeeded + heaterFuelBase * extraCold * (1 - saved));
        }
    }

    const byZone = {};
    let totalHeatOutput = 0;
    let totalHeatDemand = 0;
    let heatingFuelNeeded = 0;
    let weightedFrostRisk = 0;
    let populatedZoneCount = 0;

    for (const [zId, bucket] of zoneBuckets.entries()) {
        if (bucket.activeLots === 0 && zId !== 'kiln_yard') continue;
        const demand = round2(Math.max(0, weather.heatDemandPerZone - bucket.insulation * 0.35));
        const coverageRatio = demand <= 0 ? 1 : round2(clamp(bucket.heatOutput / demand, 0, 1));
        const effectiveTemp = round2(weather.ambientTemp + bucket.heatOutput * 0.8 + bucket.insulation * 0.25);
        let frostbiteRisk = 0;
        if (weather.freezeRisk && coverageRatio < 0.75) {
            frostbiteRisk = round2(clamp((0.75 - coverageRatio) * 1.1, 0, 0.85));
        }
        byZone[zId] = {
            zoneId: zId,
            biome: bucket.biome,
            heatOutput: bucket.heatOutput,
            insulation: bucket.insulation,
            heatDemand: demand,
            coverageRatio,
            effectiveTemp,
            heatingFuelNeeded: bucket.heatingFuelNeeded,
            frostbiteRisk,
        };
        totalHeatOutput = round2(totalHeatOutput + bucket.heatOutput);
        totalHeatDemand = round2(totalHeatDemand + demand);
        heatingFuelNeeded = round2(heatingFuelNeeded + bucket.heatingFuelNeeded);
        weightedFrostRisk += frostbiteRisk;
        populatedZoneCount += 1;
    }

    const overallCoverage = totalHeatDemand <= 0
        ? 1
        : round2(clamp(totalHeatOutput / totalHeatDemand, 0, 1));
    const frostbiteRisk = populatedZoneCount > 0
        ? round2(weightedFrostRisk / populatedZoneCount)
        : 0;

    return {
        weather,
        overallCoverage,
        totalHeatOutput,
        totalHeatDemand,
        heatingFuelNeeded,
        frostbiteRisk,
        byZone,
    };
}

// ---------------------------------------------------------------------------
// 4. 营地噪音签名与袭击压力评估（evaluateCampNoise）
// ---------------------------------------------------------------------------
export function evaluateCampNoise(camp, defs = null, customRegistry = null, options = {}) {
    const lots = camp?.lots || {};
    const config = defs && Array.isArray(defs.buildings) ? defs : (Array.isArray(defs) ? { buildings: defs } : null);
    const scrapyardSpecTier = Number(options.scrapyardSpecTier) || 0;

    let rawNoise = 0;
    const sources = [];

    for (const lot of Object.values(lots)) {
        if (!lot?.building) continue;
        if (lot.powerEnabled === false) continue;
        const durStat = getDurabilityStatus(lot.durability);
        if (durStat.status === 'halted') continue;

        const bId = lot.building.buildingId;
        const bDef = getBuildingDefV2(bId, config, customRegistry);
        const lvDef = getEffectiveBuildingLevelDef(bId, lot.building.level || 1, lot.building.branch || null, config, customRegistry);
        const modBonus = computeLotModBonuses(lot, customRegistry);

        const baseNoise = Number(lvDef?.noise ?? bDef?.noise ?? sumCustomAtom(bDef, 'noise_delta', 0)) || 0;
        let lotNoise = Math.max(0, Math.round((baseNoise + modBonus.noiseFlat) * modBonus.noiseMult));
        if (lotNoise > 0) {
            rawNoise += lotNoise;
            sources.push({ lotId: lot.id, buildingId: bId, name: bDef?.name || bId, noise: lotNoise });
        }
    }

    if (scrapyardSpecTier >= 2) rawNoise += 8;
    else if (scrapyardSpecTier === 1) rawNoise += 4;

    const noiseLevel = Math.max(0, Math.round(rawNoise));
    let tier = 'quiet';
    let label = '静默隐蔽';
    if (noiseLevel >= 60) {
        tier = 'deafening';
        label = '轰鸣震耳';
    } else if (noiseLevel >= 35) {
        tier = 'loud';
        label = '工业喧嚣';
    } else if (noiseLevel >= 15) {
        tier = 'moderate';
        label = '微有动静';
    }

    const raidPressureBonus = Math.max(0, Math.round((noiseLevel - 20) * 0.25));
    const threatCountdownAccel = noiseLevel >= 55 ? 1 : 0;
    sources.sort((a, b) => b.noise - a.noise);

    return {
        noiseLevel,
        tier,
        label,
        raidPressureBonus,
        threatCountdownAccel,
        topSources: sources.slice(0, 5),
    };
}
