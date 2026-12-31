// 生存版 2.0 四大外部 AI 幸存者聚落、4 季动态供需市场、委托合同与外交声望引擎（纯函数，0ms）：
// - 严禁导入 visual / host / core；
// - 4 大差异化聚落：铁锈驿站（商帮）、灰岭农社（保守农耕）、红盾残部（军事秩序）、拾荒游帮（黑市）；
// - 支持 4 季极端气候供需波动（严寒燃料暴涨、酸雨/沙暴净水与药品涨价、瘟疫期医疗品翻倍）与跨聚落套利；
// - 支持商队造访、双向委托合同、互通情报、赠礼、借兵协防、宣战与和解，全部重放严格确定。

import { factionPressure } from './threat-intel-engine.js';

export const BASE_RESOURCE_VALUES = Object.freeze({
    food_raw: 2,
    water: 2,
    wood: 2,
    scrap: 3,
    fuel: 5,
    ration: 5,
    alloy: 7,
    component: 10,
    chemical: 8,
    medkit: 12,
    core_cell: 36,
    scrip: 1,
});

// 2A 战利品杂物在外部聚落行市的废土信用券（scrip）基础收购价（与背包分解换战斗积分 points 分轨）
export const KEEPSAKE_SCRIP_BASE = Object.freeze({
    common: 12,
    uncommon: 24,
    rare: 48,
    epic: 90,
    mythic: 160,
});

export function computeKeepsakeScripPrice(
    keepsake,
    { settlementId = 'rust_caravan', reputation = 0, day = 1 } = {},
) {
    const rarity = String(keepsake?.rarity || 'common').trim().toLowerCase();
    const baseRaw = KEEPSAKE_SCRIP_BASE[rarity] ?? KEEPSAKE_SCRIP_BASE.common;
    const base = keepsake?.junk === true ? Math.max(2, Math.floor(baseRaw * 0.25)) : baseRaw;
    const def = WASTELAND_SETTLEMENTS[String(settlementId || '').trim()] || null;
    const rep = clamp(Number(reputation) || 0, -100, 100);
    const repMult = 1 + clamp(rep / 100, -0.35, 0.5) * 0.4;
    // 商帮枢纽与黑市帮派对旧世杂物收购溢价略高
    const collectorMult = def && (def.id === 'rust_caravan' || def.id === 'scrap_raiders') ? 1.12 : 1.0;
    const dayPhase = 1 + Math.sin((Math.max(1, Number(day) || 1) + hashFnv1a(def?.id || 'ks') % 7) * 0.65) * 0.04;
    return Math.max(2, Math.round(base * repMult * collectorMult * dayPhase));
}

export const WASTELAND_SETTLEMENTS = Object.freeze({
    rust_caravan: Object.freeze({
        id: 'rust_caravan',
        name: '铁锈驿站',
        archetype: '商帮枢纽',
        description: '横跨旧国道的武装商队联盟，货源最全、交易价差最小，偏好精密零件与钢材流通。',
        initialReputation: 10,
        caravanIntervalDays: 4,
        spreadBase: 0.14,
        surplus: Object.freeze(['component', 'alloy', 'scrap']),
        deficit: Object.freeze(['food_raw', 'water', 'ration']),
        specialGoods: Object.freeze(['blueprint_disk', 'vehicle_parts']),
        troopAidDefense: 14,
        troopAidCostScrip: 30,
    }),
    ash_commune: Object.freeze({
        id: 'ash_commune',
        name: '灰岭农社',
        archetype: '保守农耕',
        description: '盘踞河谷梯田的自给农垦公社，盛产廉价生粮、净水与热餐，但长期紧缺钢材、零件与抗生素。',
        initialReputation: 5,
        caravanIntervalDays: 5,
        spreadBase: 0.18,
        surplus: Object.freeze(['food_raw', 'water', 'ration', 'wood']),
        deficit: Object.freeze(['alloy', 'component', 'medkit', 'fuel']),
        specialGoods: Object.freeze(['heirloom_seeds']),
        troopAidDefense: 10,
        troopAidCostScrip: 24,
    }),
    red_shield: Object.freeze({
        id: 'red_shield',
        name: '红盾残部',
        archetype: '军事秩序',
        description: '纪律严明的旧防卫团残部，掌控弹药、钢材与军用急救包，愿以高价收购口粮与燃料，高声望可借兵协防。',
        initialReputation: 0,
        caravanIntervalDays: 6,
        spreadBase: 0.2,
        surplus: Object.freeze(['alloy', 'chemical', 'medkit']),
        deficit: Object.freeze(['food_raw', 'fuel', 'ration']),
        specialGoods: Object.freeze(['tactical_manual', 'turret_kit']),
        troopAidDefense: 26,
        troopAidCostScrip: 40,
    }),
    scrap_raiders: Object.freeze({
        id: 'scrap_raiders',
        name: '拾荒游帮',
        archetype: '废土黑市',
        description: '游走废车场与禁区边缘的黑市帮派，低价兜售废铁、燃料与稀缺残骸，高价抢购医疗品与热餐。',
        initialReputation: -5,
        caravanIntervalDays: 5,
        spreadBase: 0.22,
        surplus: Object.freeze(['scrap', 'fuel', 'core_cell']),
        deficit: Object.freeze(['medkit', 'ration', 'water']),
        specialGoods: Object.freeze(['blackmarket_mod', 'relic_crate']),
        troopAidDefense: 18,
        troopAidCostScrip: 35,
    }),
});

export const SETTLEMENT_IDS = Object.freeze(Object.keys(WASTELAND_SETTLEMENTS));
export const SETTLEMENT_MAP = WASTELAND_SETTLEMENTS;

const WEATHER_PRICE_MULTIPLIERS = Object.freeze({
    normal: Object.freeze({}),
    gray_fog: Object.freeze({ component: 1.05 }),
    acid_rain: Object.freeze({ water: 1.55, medkit: 1.5, chemical: 1.35, food_raw: 1.2 }),
    sandstorm: Object.freeze({ water: 1.65, medkit: 1.35, component: 1.25, fuel: 1.15 }),
    blizzard: Object.freeze({ fuel: 1.9, wood: 1.5, ration: 1.35, food_raw: 1.25, medkit: 1.25 }),
    plague: Object.freeze({ medkit: 2.1, chemical: 1.6, water: 1.3, ration: 1.2 }),
});

function normalizeWeatherKey(weather) {
    const k = String(weather || 'normal').trim().toLowerCase();
    if (k === 'cold' || k === 'freeze' || k === '极寒' || k === '极寒冻潮') return 'blizzard';
    if (k === 'rain' || k === 'acid' || k === '酸雨' || k === '强酸雨季') return 'acid_rain';
    if (k === 'heat' || k === 'drought' || k === '沙暴' || k === '干热沙暴') return 'sandstorm';
    if (k === 'epidemic' || k === '瘟疫') return 'plague';
    if (Object.prototype.hasOwnProperty.call(WEATHER_PRICE_MULTIPLIERS, k)) return k;
    return 'normal';
}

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

function cleanText(text, maxLen = 64) {
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function getRelationshipTier(reputation) {
    const rep = Number(reputation) || 0;
    if (rep >= 60) return 'allied';
    if (rep >= 25) return 'friendly';
    if (rep > -30) return 'neutral';
    if (rep > -60) return 'tense';
    return 'hostile';
}

export function createInitialDiplomacyState() {
    const settlements = {};
    for (const def of Object.values(WASTELAND_SETTLEMENTS)) {
        settlements[def.id] = {
            id: def.id,
            name: def.name,
            reputation: def.initialReputation,
            tier: getRelationshipTier(def.initialReputation),
            hostile: false,
            intelSharedCount: 0,
            lastTradeDay: 0,
        };
    }
    return {
        schemaVersion: 1,
        settlements,
        activeContracts: [],
        completedContractIds: [],
        activeCaravans: [],
        alliedAidActive: [],
        tradeHistory: [],
        hostileEvents: [],
        soldKeepsakeIds: [],
    };
}

function ensureDiplomacyState(target) {
    if (!target || typeof target !== 'object') return null;
    if (Object.prototype.hasOwnProperty.call(target, 'settlements') && Object.prototype.hasOwnProperty.call(target, 'activeContracts')) {
        if (!Array.isArray(target.activeContracts)) target.activeContracts = [];
        if (!Array.isArray(target.completedContractIds)) target.completedContractIds = [];
        if (!Array.isArray(target.activeCaravans)) target.activeCaravans = [];
        if (!Array.isArray(target.alliedAidActive)) target.alliedAidActive = [];
        if (!Array.isArray(target.tradeHistory)) target.tradeHistory = [];
        if (!Array.isArray(target.hostileEvents)) target.hostileEvents = [];
        if (!Array.isArray(target.soldKeepsakeIds)) target.soldKeepsakeIds = [];
        return target;
    }
    if (!target.diplomacy || typeof target.diplomacy !== 'object') {
        target.diplomacy = createInitialDiplomacyState();
    }
    return ensureDiplomacyState(target.diplomacy);
}

function ensureCampResources(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state.camp || typeof state.camp !== 'object') state.camp = { resources: {} };
    if (!state.camp.resources || typeof state.camp.resources !== 'object') state.camp.resources = {};
    return state.camp.resources;
}

// 兼容营地标准键名（food/medicine）与聚落外交行市键名（food_raw/medkit），避免库存错位导致「medkit 不足」或买入未入库
function resolveCampStorageKey(resources, resId) {
    const key = String(resId || '').trim();
    if (!resources || typeof resources !== 'object') return key;
    if (key === 'medkit') {
        if (Object.prototype.hasOwnProperty.call(resources, 'medicine') || !Object.prototype.hasOwnProperty.call(resources, 'medkit')) {
            return 'medicine';
        }
    }
    if (key === 'food_raw') {
        if (Object.prototype.hasOwnProperty.call(resources, 'food') || !Object.prototype.hasOwnProperty.call(resources, 'food_raw')) {
            return 'food';
        }
    }
    return key;
}

function readCampResourceQty(resources, resId) {
    const storageKey = resolveCampStorageKey(resources, resId);
    const primary = Number(resources?.[storageKey]) || 0;
    if (storageKey !== resId && Object.prototype.hasOwnProperty.call(resources || {}, resId)) {
        return round2(primary + (Number(resources[resId]) || 0));
    }
    return primary;
}

function writeCampResourceQty(resources, resId, nextVal) {
    const storageKey = resolveCampStorageKey(resources, resId);
    resources[storageKey] = round2(Math.max(0, Number(nextVal) || 0));
    if (storageKey !== resId && Object.prototype.hasOwnProperty.call(resources || {}, resId)) {
        resources[resId] = 0;
    }
    return storageKey;
}

// =========================================================================
// 随 4 季极端气候与聚落余缺动态波动的供需市场定价
// =========================================================================

export function computeSettlementMarketPrices(
    settlementId,
    { weather = 'normal', reputation = 0, day = 1 } = {},
) {
    const def = SETTLEMENT_MAP[String(settlementId || '').trim()];
    if (!def) {
        return { ok: false, reason: 'unknown_settlement', prices: {} };
    }

    const weatherKey = normalizeWeatherKey(weather);
    const weatherMults = WEATHER_PRICE_MULTIPLIERS[weatherKey] || {};
    const rep = clamp(Number(reputation) || 0, -100, 100);
    const tier = getRelationshipTier(rep);
    const hostile = tier === 'hostile';

    // 声望越高，买入折扣越高、卖出回收价越高（价差收窄）
    const repFactor = clamp(rep / 100, -0.5, 0.8);
    const effectiveSpread = clamp(def.spreadBase - repFactor * 0.08, 0.06, 0.34);

    // 确定性周期微幅波动（±6%），避免死板静态但严格确定可重放
    const dayPhase = Math.sin((Math.max(1, Number(day) || 1) + hashFnv1a(def.id) % 7) * 0.65);

    const prices = {};
    for (const [resId, baseVal] of Object.entries(BASE_RESOURCE_VALUES)) {
        if (resId === 'scrip') {
            prices.scrip = { base: 1, buyPrice: 1, sellPrice: 1, demandTag: 'currency' };
            continue;
        }
        const isSurplus = def.surplus.includes(resId);
        const isDeficit = def.deficit.includes(resId);
        const specMult = isSurplus ? 0.72 : (isDeficit ? 1.4 : 1.0);
        const wMult = weatherMults[resId] ?? 1.0;
        const cycleMult = 1 + dayPhase * 0.05;

        const mid = Math.max(1, baseVal * specMult * wMult * cycleMult);
        const buyPrice = Math.max(1, round2(mid * (1 + effectiveSpread)));
        const sellPrice = Math.max(0.5, round2(mid * (1 - effectiveSpread)));

        prices[resId] = {
            base: baseVal,
            midPrice: round2(mid),
            buyPrice,
            sellPrice,
            weatherMult: wMult,
            demandTag: isDeficit ? 'high_demand' : (isSurplus ? 'surplus' : 'balanced'),
        };
    }

    return {
        ok: true,
        settlementId: def.id,
        settlementName: def.name,
        weather: weatherKey,
        reputation: rep,
        tier,
        hostile,
        prices,
    };
}

// =========================================================================
// 聚落交易（买 / 卖 / 以物易物）
// =========================================================================

export function applySettlementTradeOp(state, op = {}) {
    const dip = ensureDiplomacyState(state);
    const resources = ensureCampResources(state);
    if (!dip || !resources) return { ok: false, reason: 'invalid_state' };

    const settlementId = String(op.settlementId || '').trim();
    const record = dip.settlements[settlementId];
    if (!record) return { ok: false, reason: 'unknown_settlement' };
    if (record.hostile || record.reputation <= -60) {
        return { ok: false, reason: 'settlement_hostile', message: `「${record.name}」与营地处于敌对状态，拒绝交易` };
    }

    const action = String(op.action || 'buy').trim().toLowerCase();
    const day = Math.max(1, Math.round(Number(op.day) || 1));

    // 2A 杂物回收通道 B：将主角战利品杂物卖给聚落行商换取废土信用券（scrip），以 keepsakeId 防重复变现
    if (action === 'sell_keepsake') {
        const keepsakeId = cleanText(op.keepsakeId || op.lootId || '', 120);
        if (!keepsakeId) return { ok: false, reason: 'invalid_keepsake_id', message: '缺少待售杂物 ID' };
        if (dip.soldKeepsakeIds.includes(keepsakeId)) {
            return { ok: false, reason: 'keepsake_already_sold', message: '该战利品杂物已售出，无法重复变现' };
        }
        const totalGain = computeKeepsakeScripPrice(
            { rarity: op.rarity || 'common', junk: op.junk === true },
            { settlementId, reputation: record.reputation, day },
        );
        resources.scrip = round2((Number(resources.scrip) || 0) + totalGain);
        dip.soldKeepsakeIds.push(keepsakeId);
        record.reputation = clamp(record.reputation + Math.min(3, Math.max(1, Math.floor(totalGain / 18))), -100, 100);
        record.tier = getRelationshipTier(record.reputation);
        record.lastTradeDay = day;
        dip.tradeHistory.push({
            day,
            settlementId,
            action: 'sell_keepsake',
            keepsakeId,
            keepsakeName: cleanText(op.keepsakeName || '战利品杂物', 32),
            rarity: String(op.rarity || 'common'),
            totalScrip: totalGain,
        });
        return {
            ok: true,
            action: 'sell_keepsake',
            keepsakeId,
            keepsakeName: cleanText(op.keepsakeName || '战利品杂物', 32),
            totalScrip: totalGain,
            reputation: record.reputation,
        };
    }

    const resId = String(op.resource || '').trim();
    const quantity = Math.max(1, Math.round(Number(op.quantity) || 1));
    if (!Object.prototype.hasOwnProperty.call(BASE_RESOURCE_VALUES, resId) || resId === 'scrip') {
        return { ok: false, reason: 'invalid_resource', message: `不可交易资源 ${resId}` };
    }

    const market = computeSettlementMarketPrices(settlementId, {
        weather: op.weather || 'normal',
        reputation: record.reputation,
        day,
    });
    const quote = market.prices[resId];

    if (action === 'buy') {
        const totalCost = round2(quote.buyPrice * quantity);
        const haveScrip = Number(resources.scrip) || 0;
        if (haveScrip + 1e-6 < totalCost) {
            return {
                ok: false,
                reason: 'insufficient_scrip',
                need: totalCost,
                have: haveScrip,
                message: `信用券不足（需要 ${totalCost}，当前 ${haveScrip}）`,
            };
        }
        resources.scrip = round2(haveScrip - totalCost);
        writeCampResourceQty(resources, resId, readCampResourceQty(resources, resId) + quantity);
        record.reputation = clamp(record.reputation + Math.min(4, Math.max(1, Math.floor(totalCost / 20))), -100, 100);
        record.tier = getRelationshipTier(record.reputation);
        record.lastTradeDay = day;
        dip.tradeHistory.push({ day, settlementId, action: 'buy', resource: resId, quantity, totalScrip: totalCost });
        return { ok: true, action: 'buy', resource: resId, quantity, unitPrice: quote.buyPrice, totalScrip: totalCost, reputation: record.reputation };
    }

    if (action === 'sell') {
        const haveQty = readCampResourceQty(resources, resId);
        if (haveQty + 1e-6 < quantity) {
            return {
                ok: false,
                reason: 'insufficient_resource',
                need: quantity,
                have: haveQty,
                message: `待售物资 ${resId} 不足`,
            };
        }
        const totalGain = round2(quote.sellPrice * quantity);
        writeCampResourceQty(resources, resId, haveQty - quantity);
        resources.scrip = round2((Number(resources.scrip) || 0) + totalGain);
        record.reputation = clamp(record.reputation + Math.min(4, Math.max(1, Math.floor(totalGain / 20))), -100, 100);
        record.tier = getRelationshipTier(record.reputation);
        record.lastTradeDay = day;
        dip.tradeHistory.push({ day, settlementId, action: 'sell', resource: resId, quantity, totalScrip: totalGain });
        return { ok: true, action: 'sell', resource: resId, quantity, unitPrice: quote.sellPrice, totalScrip: totalGain, reputation: record.reputation };
    }

    if (action === 'barter') {
        const payRes = String(op.payResource || '').trim();
        if (!payRes || payRes === resId || !Object.prototype.hasOwnProperty.call(BASE_RESOURCE_VALUES, payRes)) {
            return { ok: false, reason: 'invalid_pay_resource' };
        }
        const payQuote = market.prices[payRes];
        const needValue = quote.buyPrice * quantity;
        const payQty = Math.max(1, Math.ceil(needValue / Math.max(0.5, payQuote.sellPrice)));
        const havePay = readCampResourceQty(resources, payRes);
        if (havePay + 1e-6 < payQty) {
            return { ok: false, reason: 'insufficient_pay_resource', need: payQty, have: havePay };
        }
        writeCampResourceQty(resources, payRes, havePay - payQty);
        writeCampResourceQty(resources, resId, readCampResourceQty(resources, resId) + quantity);
        record.reputation = clamp(record.reputation + 2, -100, 100);
        record.tier = getRelationshipTier(record.reputation);
        record.lastTradeDay = day;
        dip.tradeHistory.push({ day, settlementId, action: 'barter', resource: resId, quantity, payResource: payRes, payQty });
        return { ok: true, action: 'barter', resource: resId, quantity, payResource: payRes, payQty, reputation: record.reputation };
    }

    return { ok: false, reason: 'unknown_trade_action' };
}

// =========================================================================
// 双向物资委托合同（承接与交付）
// =========================================================================

export function applySettlementContractAcceptOp(state, op = {}) {
    const dip = ensureDiplomacyState(state);
    if (!dip || !op || typeof op !== 'object') return { ok: false, reason: 'invalid_args' };

    const raw = op.contract && typeof op.contract === 'object' ? op.contract : op;
    const settlementId = String(raw.settlementId || '').trim();
    const record = dip.settlements[settlementId];
    if (!record) return { ok: false, reason: 'unknown_settlement' };
    if (record.hostile) return { ok: false, reason: 'settlement_hostile' };

    const resource = String(raw.resource || '').trim();
    if (!Object.prototype.hasOwnProperty.call(BASE_RESOURCE_VALUES, resource) || resource === 'scrip') {
        return { ok: false, reason: 'invalid_contract_resource' };
    }

    const quantity = clamp(Math.round(Number(raw.quantity) || 5), 1, 80);
    const day = Math.max(1, Math.round(Number(op.day ?? raw.acceptedDay) || 1));
    const deadlineDay = Math.max(day + 1, Math.round(Number(raw.deadlineDay) || (day + 5)));
    const id = cleanText(raw.id || `contract_${settlementId}_d${day}_${dip.activeContracts.length + 1}`, 48);

    if (dip.activeContracts.some((c) => c.id === id)) {
        return { ok: false, reason: 'contract_already_active', contractId: id };
    }

    const defaultReward = Math.max(12, Math.round((BASE_RESOURCE_VALUES[resource] || 3) * quantity * 1.45));
    const contract = {
        id,
        settlementId,
        settlementName: record.name,
        title: cleanText(raw.title || `向${record.name}交付 ${quantity} 份 ${resource}`, 48),
        resource,
        quantity,
        rewardScrip: Math.max(0, Math.round(Number(raw.rewardScrip ?? defaultReward))),
        rewardResources: raw.rewardResources && typeof raw.rewardResources === 'object' ? { ...raw.rewardResources } : {},
        repReward: clamp(Math.round(Number(raw.repReward) || 12), 2, 30),
        acceptedDay: day,
        deadlineDay,
        status: 'active',
    };

    dip.activeContracts.push(contract);
    return { ok: true, contract };
}

export function applySettlementContractFulfillOp(state, op = {}) {
    const dip = ensureDiplomacyState(state);
    const resources = ensureCampResources(state);
    if (!dip || !resources) return { ok: false, reason: 'invalid_state' };

    const contractId = String(op.contractId || op.id || '').trim();
    const idx = dip.activeContracts.findIndex((c) => c.id === contractId);
    if (idx < 0) {
        return { ok: false, reason: 'contract_not_found', contractId };
    }

    const contract = dip.activeContracts[idx];
    const day = Math.max(1, Math.round(Number(op.day) || contract.acceptedDay));
    if (day > contract.deadlineDay) {
        return { ok: false, reason: 'contract_expired', contractId, deadlineDay: contract.deadlineDay };
    }

    const have = readCampResourceQty(resources, contract.resource);
    if (have + 1e-6 < contract.quantity) {
        return {
            ok: false,
            reason: 'insufficient_contract_goods',
            resource: contract.resource,
            need: contract.quantity,
            have,
        };
    }

    // 扣除委托物资并结算报酬与声望
    writeCampResourceQty(resources, contract.resource, have - contract.quantity);
    if (contract.rewardScrip > 0) {
        resources.scrip = round2((Number(resources.scrip) || 0) + contract.rewardScrip);
    }
    for (const [rId, amt] of Object.entries(contract.rewardResources || {})) {
        const gain = Number(amt) || 0;
        if (gain > 0) {
            writeCampResourceQty(resources, rId, readCampResourceQty(resources, rId) + gain);
        }
    }

    const record = dip.settlements[contract.settlementId];
    if (record) {
        record.reputation = clamp(record.reputation + contract.repReward, -100, 100);
        record.tier = getRelationshipTier(record.reputation);
    }

    dip.activeContracts.splice(idx, 1);
    dip.completedContractIds.push(contract.id);

    return {
        ok: true,
        contractId: contract.id,
        rewardScrip: contract.rewardScrip,
        rewardResources: contract.rewardResources,
        repGain: contract.repReward,
        reputation: record?.reputation ?? 0,
    };
}

// =========================================================================
// 外交行动（互通情报 / 赠礼 / 借兵协防 / 宣战 / 和解）
// =========================================================================

export function applySettlementDiplomacyActionOp(state, op = {}) {
    const dip = ensureDiplomacyState(state);
    const resources = ensureCampResources(state);
    if (!dip || !resources) return { ok: false, reason: 'invalid_state' };

    const settlementId = String(op.settlementId || '').trim();
    const record = dip.settlements[settlementId];
    const def = SETTLEMENT_MAP[settlementId];
    if (!record || !def) return { ok: false, reason: 'unknown_settlement' };

    const action = String(op.action || '').trim().toLowerCase();
    const day = Math.max(1, Math.round(Number(op.day) || 1));

    if (action === 'intel_exchange') {
        if (record.hostile || record.reputation < -10) {
            return { ok: false, reason: 'reputation_too_low', reputation: record.reputation };
        }
        const costScrip = record.reputation >= 25 ? 0 : 8;
        const haveScrip = Number(resources.scrip) || 0;
        if (costScrip > 0 && haveScrip < costScrip) {
            return { ok: false, reason: 'insufficient_scrip', need: costScrip, have: haveScrip };
        }
        if (costScrip > 0) resources.scrip = round2(haveScrip - costScrip);
        record.intelSharedCount += 1;
        record.reputation = clamp(record.reputation + 4, -100, 100);
        record.tier = getRelationshipTier(record.reputation);
        return {
            ok: true,
            action: 'intel_exchange',
            settlementId,
            costScrip,
            intelCluesGained: 2,
            reputation: record.reputation,
        };
    }

    if (action === 'gift') {
        const giftRes = String(op.giftResource || 'ration').trim();
        const giftAmt = clamp(Math.round(Number(op.giftAmount) || 3), 1, 30);
        const have = Number(resources[giftRes]) || 0;
        if (have + 1e-6 < giftAmt) {
            return { ok: false, reason: 'insufficient_gift_resource', resource: giftRes, need: giftAmt, have };
        }
        resources[giftRes] = round2(have - giftAmt);
        const valWeight = BASE_RESOURCE_VALUES[giftRes] || 3;
        const demandBonus = def.deficit.includes(giftRes) ? 1.45 : 1.0;
        const repGain = clamp(Math.round((giftAmt * valWeight * demandBonus) / 3), 3, 25);
        record.reputation = clamp(record.reputation + repGain, -100, 100);
        if (record.reputation > -45) record.hostile = false;
        record.tier = getRelationshipTier(record.reputation);
        return {
            ok: true,
            action: 'gift',
            settlementId,
            giftResource: giftRes,
            giftAmount: giftAmt,
            repGain,
            reputation: record.reputation,
            tier: record.tier,
        };
    }

    if (action === 'borrow_troops') {
        if (record.hostile || record.reputation < 25) {
            return {
                ok: false,
                reason: 'reputation_too_low',
                message: `需与「${record.name}」达到友好声望（≥25）方可借兵协防`,
                reputation: record.reputation,
            };
        }
        const costScrip = Math.round(def.troopAidCostScrip * (record.reputation >= 60 ? 0.7 : 1.0));
        const haveScrip = Number(resources.scrip) || 0;
        if (haveScrip + 1e-6 < costScrip) {
            return { ok: false, reason: 'insufficient_scrip', need: costScrip, have: haveScrip };
        }
        resources.scrip = round2(haveScrip - costScrip);
        const durationDays = clamp(Math.round(Number(op.durationDays) || 4), 2, 7);
        const aid = {
            id: `aid_${settlementId}_d${day}`,
            settlementId,
            settlementName: record.name,
            defenseBonus: def.troopAidDefense,
            startDay: day,
            expiresDay: day + durationDays,
        };
        dip.alliedAidActive.push(aid);
        return { ok: true, action: 'borrow_troops', aid, costScrip, reputation: record.reputation };
    }

    if (action === 'declare_war') {
        record.reputation = -80;
        record.hostile = true;
        record.tier = 'hostile';
        // 宣战同步取消该聚落现存合同与协防
        dip.activeContracts = dip.activeContracts.filter((c) => c.settlementId !== settlementId);
        dip.alliedAidActive = dip.alliedAidActive.filter((a) => a.settlementId !== settlementId);
        return {
            ok: true,
            action: 'declare_war',
            settlementId,
            reputation: record.reputation,
            tier: record.tier,
        };
    }

    if (action === 'make_peace') {
        if (!record.hostile && record.reputation > -30) {
            return { ok: false, reason: 'not_hostile' };
        }
        const reparationsScrip = Math.max(20, Math.round(Number(op.reparationsScrip) || 35));
        const haveScrip = Number(resources.scrip) || 0;
        if (haveScrip + 1e-6 < reparationsScrip) {
            return { ok: false, reason: 'insufficient_scrip', need: reparationsScrip, have: haveScrip };
        }
        resources.scrip = round2(haveScrip - reparationsScrip);
        record.hostile = false;
        record.reputation = -15;
        record.tier = getRelationshipTier(record.reputation);
        return {
            ok: true,
            action: 'make_peace',
            settlementId,
            reparationsScrip,
            reputation: record.reputation,
            tier: record.tier,
        };
    }

    return { ok: false, reason: 'unknown_diplomacy_action' };
}

// =========================================================================
// 每日外交与商队结算（商队定期来访、动态气候合同刷新、过期违约罚声望、敌对冲突预警）
// =========================================================================

export function settleDiplomacyDaily(state, { day = 1, weather = 'normal', rng = null } = {}) {
    const dip = ensureDiplomacyState(state);
    if (!dip) {
        return { ok: false, arrivingCaravans: [], offeredContracts: [], expiredContracts: [], hostileAlerts: [] };
    }

    const weatherKey = normalizeWeatherKey(weather);
    const rand = typeof rng === 'function' ? rng : createPrng(`diplomacy|d${day}|w${weatherKey}`);

    // 1. 清理过期协防与违约过期合同
    dip.alliedAidActive = dip.alliedAidActive.filter((aid) => (Number(aid.expiresDay) || 0) >= day);

    const expiredContracts = [];
    const remainingContracts = [];
    for (const contract of dip.activeContracts) {
        if (day > contract.deadlineDay) {
            expiredContracts.push(contract);
            const rec = dip.settlements[contract.settlementId];
            if (rec) {
                rec.reputation = clamp(rec.reputation - 6, -100, 100);
                rec.tier = getRelationshipTier(rec.reputation);
                if (rec.reputation <= -60) rec.hostile = true;
            }
        } else {
            remainingContracts.push(contract);
        }
    }
    dip.activeContracts = remainingContracts;

    // 2. 清理过期商队并生成今日到访商队与动态气候委托
    dip.activeCaravans = dip.activeCaravans.filter((c) => (Number(c.leavesDay) || 0) >= day);
    const arrivingCaravans = [];
    const offeredContracts = [];
    const hostileAlerts = [];

    for (const def of Object.values(WASTELAND_SETTLEMENTS)) {
        const rec = dip.settlements[def.id];
        if (!rec) continue;

        if (rec.hostile) {
            const modifier = factionPressure(state, def.id, day);
            if (rand() < 0.35 * (modifier?.likelihood ?? 1)) {
                const alert = {
                    id: `hostile_${def.id}_d${day}`,
                    settlementId: def.id,
                    settlementName: def.name,
                    day,
                    threatDelta: Math.round(8 * (modifier?.strength ?? 1)),
                    message: `敌对势力「${def.name}」的游骑兵在营地外围频繁活动，需严防报复袭击！`,
                };
                hostileAlerts.push(alert);
                dip.hostileEvents.push(alert);
            }
            continue;
        }

        const phaseOffset = hashFnv1a(def.id) % def.caravanIntervalDays;
        const shouldVisit = ((day + phaseOffset) % def.caravanIntervalDays) === 0;
        if (shouldVisit && !dip.activeCaravans.some((c) => c.settlementId === def.id)) {
            const market = computeSettlementMarketPrices(def.id, {
                weather: weatherKey,
                reputation: rec.reputation,
                day,
            });
            const caravan = {
                id: `caravan_${def.id}_d${day}`,
                settlementId: def.id,
                settlementName: def.name,
                arrivedDay: day,
                leavesDay: day + 2,
                weather: weatherKey,
                specialGoods: [...def.specialGoods],
                featuredSurplus: [...def.surplus],
                featuredDeficit: [...def.deficit],
                prices: market.prices,
            };
            dip.activeCaravans.push(caravan);
            arrivingCaravans.push(caravan);

            // 随当前气候与聚落缺口生成 1 份推荐委托合同
            const priorityRes = weatherKey === 'blizzard'
                ? 'fuel'
                : (weatherKey === 'plague'
                    ? 'medkit'
                    : (weatherKey === 'acid_rain' || weatherKey === 'sandstorm' ? 'water' : def.deficit[0] || 'food_raw'));
            const qty = priorityRes === 'medkit' || priorityRes === 'component' ? 3 : 6;
            const unitQuote = market.prices[priorityRes]?.buyPrice || BASE_RESOURCE_VALUES[priorityRes] || 4;
            offeredContracts.push({
                id: `offer_${def.id}_d${day}_${priorityRes}`,
                settlementId: def.id,
                settlementName: def.name,
                title: `${def.name}紧急求购 ${qty} 份 ${priorityRes}`,
                resource: priorityRes,
                quantity: qty,
                rewardScrip: Math.max(15, Math.round(unitQuote * qty * 1.25)),
                rewardResources: { [def.surplus[0] || 'scrap']: 3 },
                repReward: 12,
                deadlineDay: day + 5,
            });
        }
    }

    return {
        ok: true,
        day,
        weather: weatherKey,
        arrivingCaravans,
        offeredContracts,
        expiredContracts,
        hostileAlerts,
    };
}
