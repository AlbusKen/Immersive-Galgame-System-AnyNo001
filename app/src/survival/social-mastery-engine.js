// 《末日求生》2.0 人类社会深度模拟纯函数引擎（Phase 4）：
// 1. 6 大工种熟练度（Lv.0–5）与 Lv.4 专家 / Lv.5 大师专属隐藏配方；
// 2. 5 维心智需求阶梯（diet / privacy / medical / work_balance / entertainment），无缝消费自创建筑 need_satisfy 原子；
// 3. 性格特质、心理创伤治愈与同岗人际关系网协同（挚友/恋人 +15%，宿敌 -15% 与摩擦风险）；
// 4. 营地内部思潮（≥4 人激活 3 大派系）与 10 项高张力「营火议事」投票表决。
// 严禁导入 visual / host / core；全部为确定性纯函数，支持 Turn Journal 重放。

import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

function deterministicHash(str) {
    const s = String(str ?? '');
    let h = 2166136261 | 0;
    for (let i = 0; i < s.length; i += 1) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    }
    return h >>> 0;
}

// ============================================================================
// 1. 六大工种熟练度（Lv.0–5）与大师级隐藏配方
// ============================================================================

export const CRAFT_LEVEL_XP_THRESHOLDS = Object.freeze([0, 30, 80, 160, 280, 450]);
export const CRAFT_LEVEL_TITLES = Object.freeze(['见习', '学徒', '熟手', '骨干', '专家', '大师']);
export const CRAFT_LEVEL_EFFICIENCY_BONUS = Object.freeze([0, 0.06, 0.12, 0.18, 0.25, 0.40]);

export const CRAFT_DOMAINS = Object.freeze([
    {
        id: 'construction',
        name: '土木',
        ability: 'str',
        aliases: ['construction', 'build', '土木', '建筑'],
        expertPerk: '拆解设施 100% 无损返料，建造与维修效率 +25%',
        masterPerk: '解锁大师工艺「加固省料维护」，营地维修耗材大幅降低',
    },
    {
        id: 'mechanics',
        name: '机械',
        ability: 'int',
        aliases: ['mechanics', 'mechanical', 'craft', '机械', '工坊'],
        expertPerk: '拆解改装插件无损耗，加工与发电维护效率 +25%',
        masterPerk: '解锁大师工艺「废铁手搓精密零件」，无需精炼钢材直出精密零件',
    },
    {
        id: 'agronomy',
        name: '农牧',
        ability: 'wis',
        aliases: ['agronomy', 'farming', 'farm', '农牧', '种植'],
        expertPerk: '农田抗酸雨/冻害减损 30%，产出效率 +25%',
        masterPerk: '解锁大师工艺「高产军粮配制」，少量生粮直出高份加工军粮',
    },
    {
        id: 'medicine',
        name: '医疗',
        ability: 'wis',
        aliases: ['medicine', 'medical', 'heal', '医疗', '急救'],
        expertPerk: '重伤与心理创伤治疗效率 +25%，节省急救耗材',
        masterPerk: '解锁大师工艺「草药古法急救包」，零化工药剂直出外科急救包',
    },
    {
        id: 'recon',
        name: '侦察',
        ability: 'dex',
        aliases: ['recon', 'scouting', 'scout', '侦察', '探索'],
        expertPerk: '远征避险与情报线索获取 +25%',
        masterPerk: '解锁大师工艺「废土暗线变现」，整理情报直换废土信用券',
    },
    {
        id: 'combat',
        name: '作战',
        ability: 'str',
        aliases: ['combat', 'guard', 'defense', '作战', '防卫'],
        expertPerk: '据点防线值守与反制压制效率 +25%',
        masterPerk: '解锁大师工艺「精密土制军火」，低耗直产高品质战术破片弹',
    },
]);

export const CRAFT_DOMAIN_IDS = Object.freeze(CRAFT_DOMAINS.map((d) => d.id));
export const CRAFT_DOMAINS_BY_ID = Object.freeze(Object.fromEntries(CRAFT_DOMAINS.map((d) => [d.id, d])));

const DOMAIN_ALIAS_MAP = (() => {
    const map = {};
    for (const d of CRAFT_DOMAINS) {
        map[d.id] = d.id;
        for (const a of d.aliases || []) {
            map[String(a).toLowerCase()] = d.id;
        }
    }
    return Object.freeze(map);
})();

export function normalizeCraftDomain(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return DOMAIN_ALIAS_MAP[key] || null;
}

export const MASTER_RECIPES = Object.freeze([
    {
        id: 'master_handcrafted_component',
        domain: 'mechanics',
        requiredLevel: 5,
        name: '废铁手搓精密零件',
        inputs: { scrap: 6 },
        outputs: { component: 1 },
        description: 'Lv.5 机械大师独门手艺：凭手工车削与拆件拼接，无需钢材直接以 6 份废铁手搓 1 套精密零件。',
    },
    {
        id: 'master_zero_chem_medkit',
        domain: 'medicine',
        requiredLevel: 5,
        name: '无化工野战急救包',
        inputs: { water: 2, food: 2 },
        outputs: { medicine: 1 },
        description: 'Lv.5 医疗大师秘方：通过蒸馏消毒与草药敷料，零化工药剂直出 1 盒外科急救包。',
    },
    {
        id: 'master_low_cost_fortify',
        domain: 'construction',
        requiredLevel: 5,
        name: '榫卯省料加固维护',
        inputs: { wood: 2, scrap: 1 },
        outputs: { repairPoints: 45 },
        description: 'Lv.5 土木大师技艺：以极少废铁木材批量修缮营地设施，维护耗材减半。',
    },
    {
        id: 'master_high_yield_ration',
        domain: 'agronomy',
        requiredLevel: 5,
        name: '高产浓缩军粮',
        inputs: { food: 2, water: 1 },
        outputs: { ration: 3 },
        description: 'Lv.5 农牧大师食谱：精细发酵与脱水锁鲜，2 份生粮即可产出 3 份高品质加工军粮。',
    },
    {
        id: 'master_intel_brokerage',
        domain: 'recon',
        requiredLevel: 5,
        name: '暗线情报换券',
        inputs: { wood: 1 },
        outputs: { scrip: 2 },
        description: 'Lv.5 侦察大师人脉：整理废土安全路线图向过境商队变现，稳定换取废土信用券。',
    },
    {
        id: 'master_precision_munitions',
        domain: 'combat',
        requiredLevel: 5,
        name: '精工复装战术弹药',
        inputs: { scrap: 3, fuel: 1 },
        outputs: { alloy: 1, tacticalCharge: 1 },
        description: 'Lv.5 作战大师军工素养：利用废铁与少量燃料精工复装高威弹药与精炼弹壳。',
    },
]);

export function resolveCraftLevelFromXp(xp) {
    const val = Math.max(0, Number(xp) || 0);
    let lv = 0;
    for (let i = CRAFT_LEVEL_XP_THRESHOLDS.length - 1; i >= 0; i -= 1) {
        if (val >= CRAFT_LEVEL_XP_THRESHOLDS[i]) {
            lv = i;
            break;
        }
    }
    return lv;
}

export function ensureSurvivorMastery(surv) {
    if (!surv || typeof surv !== 'object') return null;
    if (!surv.mastery || typeof surv.mastery !== 'object') {
        surv.mastery = {};
    }
    for (const domainId of CRAFT_DOMAIN_IDS) {
        const cur = surv.mastery[domainId];
        if (!cur || typeof cur !== 'object') {
            surv.mastery[domainId] = { xp: 0, level: 0 };
        } else {
            const xp = Math.max(0, round2(Number(cur.xp) || 0));
            const derivedLv = resolveCraftLevelFromXp(xp);
            const explicitLv = Number.isFinite(Number(cur.level)) ? clamp(Math.floor(Number(cur.level)), 0, 5) : 0;
            const level = Math.max(derivedLv, explicitLv);
            const syncedXp = Math.max(xp, CRAFT_LEVEL_XP_THRESHOLDS[level] || 0);
            surv.mastery[domainId] = { xp: syncedXp, level };
        }
    }
    return surv.mastery;
}

export function awardCraftXp(surv, domain, xp, { xpRateBonusPct = 0 } = {}) {
    const normDomain = normalizeCraftDomain(domain);
    if (!surv || typeof surv !== 'object' || !normDomain) {
        return { ok: false, reason: 'invalid-craft-xp-args' };
    }
    const rawXp = Number(xp);
    if (!Number.isFinite(rawXp) || rawXp <= 0) {
        return { ok: false, reason: 'non-positive-xp' };
    }
    const mastery = ensureSurvivorMastery(surv);
    const entry = mastery[normDomain];
    const levelBefore = entry.level;
    const rateMult = 1 + clamp((Number(xpRateBonusPct) || 0) / 100, -0.5, 2.0);
    const xpAdded = round2(rawXp * rateMult);
    entry.xp = round2(entry.xp + xpAdded);
    entry.level = Math.max(levelBefore, resolveCraftLevelFromXp(entry.xp));
    const levelAfter = entry.level;
    const leveledUp = levelAfter > levelBefore;
    const unlockedMasterRecipes = (levelBefore < 5 && levelAfter >= 5)
        ? MASTER_RECIPES.filter((r) => r.domain === normDomain)
        : [];
    return {
        ok: true,
        domain: normDomain,
        xpAdded,
        xp: entry.xp,
        levelBefore,
        levelAfter,
        title: CRAFT_LEVEL_TITLES[levelAfter] || '见习',
        leveledUp,
        isExpert: levelAfter >= 4,
        isMaster: levelAfter >= 5,
        unlockedMasterRecipes,
    };
}

export function getCraftEfficiencyBonus(surv, domain) {
    const normDomain = normalizeCraftDomain(domain);
    if (!surv || !normDomain) {
        return {
            domain: normDomain,
            level: 0,
            title: CRAFT_LEVEL_TITLES[0],
            xp: 0,
            nextLevelXp: CRAFT_LEVEL_XP_THRESHOLDS[1],
            efficiencyBonus: 0,
            efficiencyMult: 1,
            losslessDismantle: false,
            masterUnlocked: false,
        };
    }
    const mastery = ensureSurvivorMastery(surv);
    const entry = mastery[normDomain] || { xp: 0, level: 0 };
    const lv = clamp(Math.floor(Number(entry.level) || 0), 0, 5);
    const bonus = CRAFT_LEVEL_EFFICIENCY_BONUS[lv] ?? 0;
    return {
        domain: normDomain,
        level: lv,
        title: CRAFT_LEVEL_TITLES[lv] || '见习',
        xp: entry.xp,
        nextLevelXp: lv < 5 ? CRAFT_LEVEL_XP_THRESHOLDS[lv + 1] : null,
        efficiencyBonus: bonus,
        efficiencyMult: round2(1 + bonus),
        losslessDismantle: lv >= 4,
        masterUnlocked: lv >= 5,
    };
}

function isLivingSurvivor(s) {
    if (!s || typeof s !== 'object') return false;
    return s.status !== 'dead' && s.status !== 'missing' && s.status !== 'left';
}

function unwrapSurvivorList(survivors) {
    if (Array.isArray(survivors)) return survivors;
    if (!survivors || typeof survivors !== 'object') return [];
    if (survivors.byId && typeof survivors.byId === 'object' && !Array.isArray(survivors.byId)) {
        return Object.values(survivors.byId);
    }
    return Object.values(survivors);
}

export function listUnlockedMasterRecipes(survivors) {
    const list = unwrapSurvivorList(survivors);
    const living = list.filter(isLivingSurvivor);
    const mastersByDomain = {};
    for (const s of living) {
        if (!s.mastery) continue;
        for (const domainId of CRAFT_DOMAIN_IDS) {
            const entry = s.mastery[domainId];
            if (!entry) continue;
            const lv = Math.max(Number(entry.level) || 0, resolveCraftLevelFromXp(entry.xp || 0));
            if (lv >= 5) {
                if (!mastersByDomain[domainId]) mastersByDomain[domainId] = [];
                mastersByDomain[domainId].push(s.id || s.name || 'survivor');
            }
        }
    }
    const unlocked = [];
    for (const recipe of MASTER_RECIPES) {
        const masters = mastersByDomain[recipe.domain];
        if (masters && masters.length > 0) {
            unlocked.push({
                ...recipe,
                unlockedBy: [...masters],
            });
        }
    }
    return unlocked;
}

// ============================================================================
// 2. 五维心智需求阶梯（接入自创建筑 need_satisfy 原子）
// ============================================================================

export const NEEDS_DIMENSIONS = Object.freeze([
    { id: 'diet', name: '温饱品质', weight: 0.24, atomAliases: ['diet', 'food_quality'] },
    { id: 'privacy', name: '居住隐私', weight: 0.18, atomAliases: ['privacy'] },
    { id: 'medical', name: '医疗安全', weight: 0.22, atomAliases: ['medical'] },
    { id: 'work_balance', name: '劳逸平衡', weight: 0.20, atomAliases: ['work_balance', 'comfort'] },
    { id: 'entertainment', name: '精神娱乐', weight: 0.16, atomAliases: ['entertainment', 'recreation'] },
]);

const NEED_ALIAS_TO_DIM = Object.freeze({
    diet: 'diet',
    food_quality: 'diet',
    privacy: 'privacy',
    medical: 'medical',
    work_balance: 'work_balance',
    comfort: 'work_balance',
    entertainment: 'entertainment',
    recreation: 'entertainment',
});

function lookupCustomEntry(customRegistry, id, groupKey = 'buildings') {
    if (!customRegistry || !id) return null;
    if (customRegistry.byId && customRegistry.byId[id]) {
        const removed = Array.isArray(customRegistry.removedIds) && customRegistry.removedIds.includes(id);
        return removed ? null : customRegistry.byId[id];
    }
    if (customRegistry[groupKey] && customRegistry[groupKey][id]) {
        return customRegistry[groupKey][id];
    }
    return null;
}

function collectLotCustomAtoms(lot, customRegistry) {
    if (!lot?.building || !customRegistry) return { atoms: [], activeScale: 0, blueprint: null };
    const bId = lot.building.buildingId;
    const bp = lookupCustomEntry(customRegistry, bId, 'buildings');
    const atoms = [];
    if (bp && Array.isArray(bp.atoms)) {
        atoms.push(...bp.atoms);
    }
    for (const modId of Array.isArray(lot.mods) ? lot.mods : []) {
        const modBp = lookupCustomEntry(customRegistry, modId, 'mods');
        if (modBp && Array.isArray(modBp.atoms)) {
            atoms.push(...modBp.atoms);
        }
    }
    if (!atoms.length) return { atoms: [], activeScale: 0, blueprint: bp };

    const durability = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
    if (durability < 15) return { atoms, activeScale: 0, blueprint: bp };
    const durScale = durability < 40 ? 0.5 : 1;

    const powered = lot.powerEnabled !== false;
    let powerDraw = 0;
    let unpoweredPenaltyPct = 0;
    for (const a of atoms) {
        const aId = a?.id || a?.type || a?.atom;
        if (aId === 'power_draw') powerDraw += Number(a.amount ?? a.value ?? 0) || 0;
        if (aId === 'unpowered_penalty') unpoweredPenaltyPct = Math.max(unpoweredPenaltyPct, Number(a.amount ?? a.value ?? 0) || 0);
    }
    let powerScale = 1;
    if (!powered) {
        if (unpoweredPenaltyPct > 0) powerScale = clamp(1 - unpoweredPenaltyPct / 100, 0, 1);
        else if (powerDraw > 0) powerScale = 0.5;
    }
    return { atoms, activeScale: round2(durScale * powerScale), blueprint: bp };
}

export function evaluateCampNeedsLadder(camp, survivors, customRegistry = null) {
    const list = unwrapSurvivorList(survivors);
    const living = list.filter(isLivingSurvivor);
    const pop = Math.max(1, living.length);
    const res = camp?.resources || {};
    const lots = Object.values(camp?.lots || {});

    // 1. 基础评分计算
    const foodStock = Number(res.food) || 0;
    const rationStock = Number(res.ration) || 0;
    const waterStock = Number(res.water) || 0;
    const medStock = (Number(res.medicine) || 0) + (Number(res.meds) || 0);

    const foodDays = (foodStock + rationStock * 1.4) / (pop * 2);
    const waterDays = waterStock / (pop * 2);
    let diet = clamp(25 + Math.min(35, foodDays * 10) + Math.min(20, waterDays * 8), 0, 100);
    if (rationStock >= pop) diet += 14;
    else if (rationStock > 0) diet += 7;
    if (camp?.battleBuff?.id === 'hot_meal') diet += 6;

    // 居住隐私：床位充裕度 + 住所等级 + 隔热/居住改进
    let beds = 2;
    let privateQuarterScore = 0;
    let clinicScore = 0;
    let entertainmentNative = 0;
    let comfortNative = 0;

    for (const lot of lots) {
        if (!lot?.building) continue;
        const bId = lot.building.buildingId;
        const lv = Number(lot.building.level) || 1;
        const branch = lot.building.branch || null;
        const mods = Array.isArray(lot.mods) ? lot.mods : [];
        const dur = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
        if (dur < 15) continue;

        if (bId === 'hearth' || bId === 'core-fire') {
            beds += lv >= 2 ? 3 : 2;
            entertainmentNative += lv >= 2 ? 12 : 6;
            if (branch === 'B') entertainmentNative += 14; // 聚落议事厅
        } else if (bId === 'tent' || bId === 'shelter' || bId === 'dorm') {
            beds += lv === 1 ? 2 : (lv === 2 ? 4 : 6);
            privateQuarterScore += lv === 1 ? 8 : (lv === 2 ? 22 : (branch === 'B' ? 35 : 26));
        } else if (bId === 'medical' || bId === 'clinic') {
            clinicScore += lv === 1 ? 25 : (lv === 2 ? 40 : 52);
        } else if (bId === 'cookhouse' || bId === 'kitchen') {
            diet += 10 * lv;
        } else if (bId === 'trade_post') {
            entertainmentNative += 8;
        }

        if (mods.includes('vinyl_player')) entertainmentNative += 16;
        if (mods.includes('insulation_liner')) {
            privateQuarterScore += 8;
            comfortNative += 6;
        }
        if (mods.includes('silencer_kit')) comfortNative += 6;
        if (mods.includes('sterile_lamp')) clinicScore += 12;
    }

    const bedRatio = beds / pop;
    let privacy = clamp(20 + Math.min(45, bedRatio * 30) + privateQuarterScore, 0, 100);

    // 医疗安全：医疗设施 + 药品储备 - 当前重伤人数
    const woundedCount = living.filter((s) => (Number(s.wounds) || 0) >= 20).length;
    const medCoverage = Math.min(30, (medStock / Math.max(1, pop * 0.8)) * 18);
    let medical = clamp(25 + clinicScore + medCoverage - woundedCount * 14, 0, 100);

    // 劳逸平衡：全员体力与精力均值 + 法令/作息修正
    let avgStamina = 70;
    let avgEnergy = 70;
    if (living.length > 0) {
        avgStamina = living.reduce((acc, s) => acc + (Number.isFinite(Number(s.stamina)) ? Number(s.stamina) : 70), 0) / living.length;
        avgEnergy = living.reduce((acc, s) => acc + (Number.isFinite(Number(s.energy)) ? Number(s.energy) : 70), 0) / living.length;
    }
    let edictAdj = 0;
    if (camp?.edict === 'overtime') edictAdj = -16;
    else if (camp?.edict === 'rest_ration') edictAdj = 12;
    let workBalance = clamp((avgStamina * 0.5 + avgEnergy * 0.5) + edictAdj + comfortNative, 0, 100);

    // 精神娱乐：火塘 + 黑胶/设施 + 自创建筑（如 KTV / 酒馆）
    let entertainment = clamp(20 + entertainmentNative, 0, 100);

    // 2. 扫描所有已建自创设施/插件的 need_satisfy / morale_daily / trauma_heal 原子
    const customNeedBonus = {
        diet: 0,
        privacy: 0,
        medical: 0,
        work_balance: 0,
        entertainment: 0,
    };
    const customSources = [];
    let customMoraleBonus = 0;
    let customTraumaHeal = 0;

    for (const lot of lots) {
        const { atoms, activeScale, blueprint } = collectLotCustomAtoms(lot, customRegistry);
        if (!atoms.length || activeScale <= 0) continue;
        let contributed = false;
        for (const atom of atoms) {
            const aId = atom?.id || atom?.type || atom?.atom;
            if (aId === 'need_satisfy') {
                const rawNeed = String(atom.need || atom.dimension || 'recreation').trim().toLowerCase();
                const dim = NEED_ALIAS_TO_DIM[rawNeed] || 'entertainment';
                const amt = Number(atom.amount ?? atom.value ?? 4) || 4;
                // 每个 need_satisfy 单位带来 +6 心智需求满足度，使 KTV（如 amount: 6 → +36）立刻显著改善精神娱乐
                const delta = round2(amt * 6 * activeScale);
                customNeedBonus[dim] = round2(customNeedBonus[dim] + delta);
                contributed = true;
            } else if (aId === 'morale_daily') {
                customMoraleBonus = round2(customMoraleBonus + (Number(atom.amount ?? atom.value ?? 0) || 0) * activeScale);
            } else if (aId === 'trauma_heal') {
                customTraumaHeal = round2(customTraumaHeal + (Number(atom.amount ?? atom.value ?? 0) || 0) * activeScale);
            }
        }
        if (contributed && blueprint) {
            customSources.push({
                lotId: lot.id,
                blueprintId: blueprint.id || lot.building?.buildingId,
                name: blueprint.name || lot.building?.buildingId,
                activeScale,
            });
        }
    }

    const dimensions = {
        diet: round2(clamp(diet + customNeedBonus.diet, 0, 100)),
        privacy: round2(clamp(privacy + customNeedBonus.privacy, 0, 100)),
        medical: round2(clamp(medical + customNeedBonus.medical, 0, 100)),
        work_balance: round2(clamp(workBalance + customNeedBonus.work_balance, 0, 100)),
        entertainment: round2(clamp(entertainment + customNeedBonus.entertainment, 0, 100)),
    };

    const overallScore = round2(
        NEEDS_DIMENSIONS.reduce((sum, d) => sum + dimensions[d.id] * d.weight, 0),
    );

    let qualityTier = 'stable';
    let qualityLabel = '勉强维系';
    let baseMoraleDelta = 0;
    if (overallScore >= 80) {
        qualityTier = 'thriving';
        qualityLabel = '生机勃勃';
        baseMoraleDelta = 5;
    } else if (overallScore >= 65) {
        qualityTier = 'comfortable';
        qualityLabel = '安定有序';
        baseMoraleDelta = 3;
    } else if (overallScore >= 48) {
        qualityTier = 'stable';
        qualityLabel = '勉强维系';
        baseMoraleDelta = 0;
    } else if (overallScore >= 32) {
        qualityTier = 'austere';
        qualityLabel = '清苦紧绷';
        baseMoraleDelta = -2;
    } else {
        qualityTier = 'desperate';
        qualityLabel = '煎熬濒危';
        baseMoraleDelta = -5;
    }

    const dailyMoraleDelta = round2(clamp(baseMoraleDelta + customMoraleBonus * 0.5, -6, 8));
    const notes = [];
    for (const d of NEEDS_DIMENSIONS) {
        if (dimensions[d.id] < 35) {
            notes.push(`${d.name}严重不足（${Math.round(dimensions[d.id])}）`);
        } else if (dimensions[d.id] >= 75) {
            notes.push(`${d.name}充裕（${Math.round(dimensions[d.id])}）`);
        }
    }
    if (customSources.length > 0) {
        notes.push(`自创设施提供心智支撑：${customSources.map((s) => s.name).join('、')}`);
    }

    return {
        dimensions,
        overallScore,
        qualityTier,
        qualityLabel,
        dailyMoraleDelta,
        customNeedBonus,
        customEntertainmentBonus: customNeedBonus.entertainment,
        customTraumaHeal,
        customSources,
        notes,
    };
}

// ============================================================================
// 3. 特质、心理创伤与人际关系网协同
// ============================================================================

export const SURVIVOR_TRAITS = Object.freeze([
    { id: 'optimist', name: '乐观', faction: 'mutual_healers', moraleMod: 2, workMod: 0.03, description: '逆境中鼓舞同伴，抗压能力强。' },
    { id: 'engineer_soul', name: '工程师之魂', faction: 'pragmatic_crafters', moraleMod: 0, workMod: 0.08, craftDomain: 'mechanics', description: '痴迷结构与机械，工坊与电力岗效率显著提升。' },
    { id: 'night_owl', name: '夜猫子', faction: 'iron_guards', moraleMod: 0, workMod: 0.05, nightBonus: 0.12, description: '夜间值守与巡逻几乎不受疲劳拖累。' },
    { id: 'neat_freak', name: '洁癖', faction: 'mutual_healers', moraleMod: -1, workMod: 0.04, privacySensitive: true, description: '对医疗与居住整洁要求更高，医务与后勤精细度出众。' },
    { id: 'veteran', name: '老兵', faction: 'iron_guards', moraleMod: 1, workMod: 0.06, craftDomain: 'combat', description: '久经战火，抗心理创伤，防线与作战能力可靠。' },
    { id: 'paranoid', name: '多疑', faction: 'iron_guards', moraleMod: -2, workMod: 0.04, reconBonus: 0.1, description: '对外来者高度警惕，侦察警觉性极高但易与人起摩擦。' },
    { id: 'healer_heart', name: '仁心', faction: 'mutual_healers', moraleMod: 2, workMod: 0.05, craftDomain: 'medicine', description: '优先照料伤员与难民，医疗与安抚效果更好。' },
    { id: 'tinkerer', name: '巧手', faction: 'pragmatic_crafters', moraleMod: 0, workMod: 0.06, craftDomain: 'construction', description: '擅长废物利用，施工与维修表现稳定。' },
    { id: 'stoic', name: '沉稳', faction: 'pragmatic_crafters', moraleMod: 1, workMod: 0.04, traumaResist: 0.4, description: '处变不惊，不易在断供或袭击中崩溃。' },
    { id: 'socialite', name: '热心肠', faction: 'mutual_healers', moraleMod: 2, workMod: 0.02, bondBonus: 0.25, description: '善于缓和团队矛盾，加速同伴建立羁绊。' },
]);

export const SURVIVOR_TRAITS_BY_ID = Object.freeze(Object.fromEntries(SURVIVOR_TRAITS.map((t) => [t.id, t])));
export const RELATIONSHIP_TYPES = Object.freeze(['friend', 'lover', 'rival', 'mentor']);

export function ensureSurvivorSocialProfile(surv) {
    if (!surv || typeof surv !== 'object') return null;
    if (!Array.isArray(surv.traits)) surv.traits = [];
    if (!surv.relationships || typeof surv.relationships !== 'object') surv.relationships = {};
    if (!Array.isArray(surv.traumas)) surv.traumas = [];
    ensureSurvivorMastery(surv);
    return surv;
}

export function setSurvivorRelationship(survA, survB, type, affinity = null) {
    if (!survA?.id || !survB?.id || survA.id === survB.id) {
        return { ok: false, reason: 'invalid-relationship-targets' };
    }
    if (!RELATIONSHIP_TYPES.includes(type)) {
        return { ok: false, reason: 'invalid-relationship-type' };
    }
    ensureSurvivorSocialProfile(survA);
    ensureSurvivorSocialProfile(survB);
    const defaultAffinity = type === 'lover' ? 90 : (type === 'friend' ? 75 : (type === 'mentor' ? 70 : -60));
    const score = Number.isFinite(Number(affinity)) ? clamp(Number(affinity), -100, 100) : defaultAffinity;
    survA.relationships[survB.id] = { type, affinity: score };
    survB.relationships[survA.id] = { type, affinity: score };
    return { ok: true, pair: [survA.id, survB.id], type, affinity: score };
}

export function addSurvivorTrauma(surv, { id = 'battle_shock', name = '战后应激', severity = 40, day = 1 } = {}) {
    if (!surv || typeof surv !== 'object') return { ok: false, reason: 'invalid-survivor' };
    ensureSurvivorSocialProfile(surv);
    const traitIds = new Set(surv.traits);
    const resist = traitIds.has('stoic') || traitIds.has('veteran') ? 0.65 : 1.0;
    const adjusted = clamp(Math.round((Number(severity) || 30) * resist), 10, 100);
    const existing = surv.traumas.find((t) => t.id === id);
    if (existing) {
        existing.severity = clamp(existing.severity + Math.round(adjusted * 0.5), 0, 100);
    } else {
        surv.traumas.push({ id, name, severity: adjusted, acquiredDay: day });
    }
    return { ok: true, traumas: surv.traumas };
}

export function tryHealSurvivorTrauma(surv, { medicalScore = 50, entertainmentScore = 50, customTraumaHeal = 0 } = {}) {
    if (!surv || typeof surv !== 'object') return { ok: false, healedIds: [], remaining: [] };
    ensureSurvivorSocialProfile(surv);
    if (!surv.traumas.length) return { ok: true, healedIds: [], remaining: [], healPower: 0 };

    // 医疗安全 + 精神娱乐 + 自创建筑 trauma_heal 共同驱动心理创伤抚平
    const medPart = Math.max(0, (Number(medicalScore) - 35) * 0.14);
    const entPart = Math.max(0, (Number(entertainmentScore) - 35) * 0.18);
    const customPart = Math.max(0, Number(customTraumaHeal) || 0) * 3.5;
    const optimistPart = (surv.traits || []).includes('optimist') ? 4 : 0;
    const healPower = round2(medPart + entPart + customPart + optimistPart);

    const healedIds = [];
    const remaining = [];
    for (const tr of surv.traumas) {
        const nextSev = round2((Number(tr.severity) || 0) - healPower);
        if (nextSev <= 0) {
            healedIds.push(tr.id);
        } else {
            remaining.push({ ...tr, severity: nextSev });
        }
    }
    surv.traumas = remaining;
    return { ok: true, healPower, healedIds, remaining };
}

export function evaluatePairSynergy(survivors, lotWorkers) {
    const list = Array.isArray(survivors) ? survivors : Object.values(survivors || {});
    const byId = new Map(list.filter(Boolean).map((s) => [s.id, s]));
    const workers = (Array.isArray(lotWorkers) ? lotWorkers : [])
        .map((w) => (typeof w === 'string' ? byId.get(w) : w))
        .filter((s) => s && isLivingSurvivor(s));

    let efficiencyDelta = 0;
    let extraEnergyRecovery = 0;
    let bonusXpRate = 0;
    let frictionRisk = 0;
    const positivePairs = [];
    const frictionPairs = [];
    const notes = [];

    for (let i = 0; i < workers.length; i += 1) {
        for (let j = i + 1; j < workers.length; j += 1) {
            const a = workers[i];
            const b = workers[j];
            const relA = a.relationships?.[b.id];
            const relB = b.relationships?.[a.id];
            const relType = relA?.type || relB?.type || null;
            if (!relType) continue;

            const nameA = a.name || a.id;
            const nameB = b.name || b.id;

            if (relType === 'friend' || relType === 'lover') {
                efficiencyDelta += 0.15;
                const rec = relType === 'lover' ? 6 : 4;
                extraEnergyRecovery += rec;
                positivePairs.push({ ids: [a.id, b.id], type: relType, efficiencyDelta: 0.15, extraEnergyRecovery: rec });
                notes.push(`${nameA}与${nameB}（${relType === 'lover' ? '恋人' : '挚友'}）同岗协作：效率 +15%，额外回精 +${rec}`);
            } else if (relType === 'mentor') {
                efficiencyDelta += 0.10;
                bonusXpRate += 25;
                positivePairs.push({ ids: [a.id, b.id], type: 'mentor', efficiencyDelta: 0.10, bonusXpRate: 25 });
                notes.push(`${nameA}与${nameB}（师徒）同岗传帮带：效率 +10%，熟练度获取 +25%`);
            } else if (relType === 'rival') {
                efficiencyDelta -= 0.15;
                frictionRisk = round2(Math.min(0.85, frictionRisk + 0.25));
                frictionPairs.push({ ids: [a.id, b.id], type: 'rival', efficiencyDelta: -0.15, risk: 0.25 });
                notes.push(`${nameA}与${nameB}（宿敌）同岗冲突：效率 -15%，存在摩擦风险`);
            }
        }
    }

    const clampedDelta = round2(clamp(efficiencyDelta, -0.35, 0.40));
    return {
        workerIds: workers.map((w) => w.id),
        efficiencyDelta: clampedDelta,
        efficiencyMult: round2(1 + clampedDelta),
        extraEnergyRecovery: round2(extraEnergyRecovery),
        bonusXpRate: round2(bonusXpRate),
        hasFrictionRisk: frictionPairs.length > 0,
        frictionRisk,
        positivePairs,
        frictionPairs,
        notes,
    };
}

// ============================================================================
// 4. 营地内部思潮与「营火议事（Camp Council）」
// ============================================================================

export const CAMP_COUNCIL_MIN_MEMBERS = 4;

export const CAMP_COUNCIL_FACTIONS = Object.freeze([
    {
        id: 'pragmatic_crafters',
        name: '务实工匠',
        description: '看重产线效率、电力基建与长期技术投入，反对无节制消耗稀缺零件。',
    },
    {
        id: 'mutual_healers',
        name: '互助医疗',
        description: '看重难民救助、医疗保障、劳逸平衡与精神慰藉，反对冷酷压榨与抛弃弱者。',
    },
    {
        id: 'iron_guards',
        name: '强硬防卫',
        description: '看重围墙炮台、战备军工与严密警戒，反对在威胁逼近时放松戒备。',
    },
]);

export const CAMP_COUNCIL_ISSUES = Object.freeze([
    {
        id: 'refugee_intake',
        title: '营门外的染病难民',
        summary: '三名携带轻度辐射病的流浪者在营地南闸口求助，医疗派主张立刻收容，防卫派担心耗光药品并引来追兵。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '隔离观察后再定去留',
                description: '在闸口搭设临时隔离棚提供清水与半份口粮，三天无传染风险再接纳。',
                cost: { food: 2, water: 2 },
                moraleDelta: 2,
                factionDelta: { mutual_healers: 4, iron_guards: 2, pragmatic_crafters: 1 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '动用急救包全员收容并换取劳力',
                description: '消耗药品施救并分派基础清理任务，既稳住医疗派又给工匠派添了帮手。',
                cost: { medicine: 2, food: 3 },
                moraleDelta: 5,
                factionDelta: { mutual_healers: 10, pragmatic_crafters: 4, iron_guards: -2 },
                resourceDelta: { scrap: 6 },
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '严令驱离以保营地安全',
                description: '强硬拍板封锁闸口，零资源损耗但引发部分成员心寒。',
                cost: {},
                moraleDelta: -4,
                factionDelta: { iron_guards: 10, mutual_healers: -12, pragmatic_crafters: 2 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'wartime_ration_tilt',
        title: '战时配给倾斜争论',
        summary: '防卫派要求给巡逻与炮台值守增加肉食热餐配额，工匠派与医疗派质疑厚此薄彼。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '按岗位轮班发放加餐券',
                description: '重体力与夜哨轮值统一享受额外口粮，公开透明减少怨言。',
                cost: { food: 2 },
                moraleDelta: 2,
                factionDelta: { iron_guards: 4, pragmatic_crafters: 3, mutual_healers: 2 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '全员加餐一顿稳住人心',
                description: '开仓加煮大锅热汤，用口粮与净水换取三派一致叫好。',
                cost: { food: 5, water: 3 },
                moraleDelta: 6,
                factionDelta: { iron_guards: 6, pragmatic_crafters: 6, mutual_healers: 8 },
                resourceDelta: {},
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '战时优先保障武装防卫岗',
                description: '强硬执行防卫优先配给，提升战备士气但挫伤后勤积极性。',
                cost: {},
                moraleDelta: -3,
                factionDelta: { iron_guards: 11, pragmatic_crafters: -7, mutual_healers: -6 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'power_entertainment_vs_armory',
        title: '电力负荷归属：娱乐还是军工',
        summary: '夜间电网余量有限，互助医疗派呼吁点亮休息区娱乐设施，强硬防卫派坚持把电全留给兵工厂与炮台。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '分时段错峰供电',
                description: '白昼全力军工锻造，黄昏两小时切换至生活娱乐区。',
                cost: { fuel: 1 },
                moraleDelta: 2,
                factionDelta: { pragmatic_crafters: 5, mutual_healers: 3, iron_guards: 3 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '追加柴油应急发电双线全开',
                description: '烧掉一笔燃料储备同时满足娱乐与军工负荷。',
                cost: { fuel: 4 },
                moraleDelta: 5,
                factionDelta: { mutual_healers: 8, iron_guards: 8, pragmatic_crafters: 4 },
                resourceDelta: {},
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '一律优先军工与外围防线',
                description: '关停非必要照明，确保防御电力冗余。',
                cost: {},
                moraleDelta: -3,
                factionDelta: { iron_guards: 10, pragmatic_crafters: 5, mutual_healers: -10 },
                resourceDelta: { alloy: 1 },
            },
        ],
    },
    {
        id: 'settlement_trade_dispute',
        title: '过境商队压价风波',
        summary: '南闸口商队试图以低价收购营地精炼钢材，工匠派觉得吃亏，防卫派怀疑对方在踩点侦察。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '坚持公允易货只换紧缺品',
                description: '不占便宜也不吃亏，小额互换换取信用券。',
                cost: { wood: 4 },
                moraleDelta: 1,
                factionDelta: { pragmatic_crafters: 5, mutual_healers: 2, iron_guards: 2 },
                resourceDelta: { scrip: 3 },
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '设宴款待换取长期商路协议',
                description: '拿出热食与净水笼络商队头领，收获额外药品与信用券。',
                cost: { food: 4, water: 2 },
                moraleDelta: 4,
                factionDelta: { mutual_healers: 6, pragmatic_crafters: 7, iron_guards: 0 },
                resourceDelta: { scrip: 5, medicine: 1 },
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '荷枪实弹逐出闸口立威',
                description: '拒绝一切盘剥，震慑周边掠夺者但断了短期商路。',
                cost: {},
                moraleDelta: -1,
                factionDelta: { iron_guards: 9, pragmatic_crafters: -5, mutual_healers: -4 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'night_curfew_policy',
        title: '夜间宵禁与巡逻轮班',
        summary: '外围异动频发，防卫派提议午夜全面宵禁并加密巡逻，医疗派警告成员已经出现睡眠透支。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '仅外围防线实行宵禁',
                description: '内院保留自由活动，外围哨塔实行双人短班轮换。',
                cost: {},
                moraleDelta: 1,
                factionDelta: { iron_guards: 4, mutual_healers: 4, pragmatic_crafters: 2 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '增设自动警报线替代人力夜哨',
                description: '耗费废铁与木材布设绊索铃铛，减轻巡逻压力。',
                cost: { scrap: 5, wood: 4 },
                moraleDelta: 4,
                factionDelta: { pragmatic_crafters: 8, mutual_healers: 7, iron_guards: 6 },
                resourceDelta: {},
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '全营强硬宵禁违者扣粮',
                description: '防线滴水不漏，但营地气氛压抑。',
                cost: {},
                moraleDelta: -4,
                factionDelta: { iron_guards: 10, mutual_healers: -9, pragmatic_crafters: -3 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'heavy_industry_noise',
        title: '重工车间噪音抗议',
        summary: '炼钢炉与冲压机床昼夜轰鸣，宿区成员投诉失眠，工匠派则担心停机耽误钢材交付。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '午夜至凌晨降负荷运转',
                description: '略微放缓加工节奏，换取宿区基本安宁。',
                cost: {},
                moraleDelta: 2,
                factionDelta: { mutual_healers: 5, pragmatic_crafters: -1, iron_guards: 2 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '拨料加装隔音棉与减震垫',
                description: '花木材与废铁改造车间墙壁，两全其美。',
                cost: { wood: 6, scrap: 4 },
                moraleDelta: 5,
                factionDelta: { pragmatic_crafters: 8, mutual_healers: 8, iron_guards: 3 },
                resourceDelta: {},
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '全速赶工绝不停机',
                description: '强行推进工业指标，额外挤出钢材但消耗人心。',
                cost: {},
                moraleDelta: -4,
                factionDelta: { pragmatic_crafters: 9, iron_guards: 4, mutual_healers: -11 },
                resourceDelta: { alloy: 2 },
            },
        ],
    },
    {
        id: 'triage_medicine_priority',
        title: '紧缺药品分诊规则',
        summary: '急救包库存紧张，营火议会需要明确战伤前线与慢性病伤员谁优先用药。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '按伤势危重程度客观分诊',
                description: '由主治医师独立评估，不看岗位只看生死缓急。',
                cost: {},
                moraleDelta: 2,
                factionDelta: { mutual_healers: 6, pragmatic_crafters: 3, iron_guards: 1 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '紧急配制一批代用消毒敷料',
                description: '消耗净水与燃料煮沸绷带，缓解全员用药焦虑。',
                cost: { water: 4, fuel: 2 },
                moraleDelta: 4,
                factionDelta: { mutual_healers: 8, iron_guards: 5, pragmatic_crafters: 4 },
                resourceDelta: { medicine: 1 },
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '优先保证核心战斗与技师战力',
                description: '功利主义优先保产能与防线，引发伦理震荡。',
                cost: {},
                moraleDelta: -4,
                factionDelta: { iron_guards: 8, pragmatic_crafters: 6, mutual_healers: -12 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'expedition_rescue_vote',
        title: '失联拾荒者的求救信号',
        summary: '电台截获三公里外一支友善拾荒小队的断续求救信号，出兵救援可能落入陷阱。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '空投标记信号弹指引撤离路线',
                description: '不冒主力涉险，利用电台与信号烟引导对方自行突围。',
                cost: { scrap: 2 },
                moraleDelta: 2,
                factionDelta: { mutual_healers: 4, iron_guards: 4, pragmatic_crafters: 2 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '配备充足补给派出快速搜救组',
                description: '带上口粮与药品安全接应，对方事后慷慨回赠零件。',
                cost: { food: 3, medicine: 1 },
                moraleDelta: 6,
                factionDelta: { mutual_healers: 10, iron_guards: 4, pragmatic_crafters: 5 },
                resourceDelta: { component: 1, scrap: 5 },
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '保持无线电静默切勿暴露坐标',
                description: '绝对谨慎避免引火烧身，但挫伤理想主义者的热忱。',
                cost: {},
                moraleDelta: -3,
                factionDelta: { iron_guards: 10, pragmatic_crafters: 3, mutual_healers: -9 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'guard_conscription_debate',
        title: '工匠轮值防线抽调争议',
        summary: '袭营预警升温，防卫派要求抽调工坊技师参与外围战壕修筑与持枪轮守。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '工匠只负责加固工事不站夜哨',
                description: '专业对口分担防务压力，各方都能接受。',
                cost: { wood: 3 },
                moraleDelta: 2,
                factionDelta: { pragmatic_crafters: 4, iron_guards: 5, mutual_healers: 3 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '发放津贴并配发简易护具',
                description: '拨出少量信用券与废铁打造护臂，全员踊跃参与联防。',
                cost: { scrap: 4, food: 2 },
                moraleDelta: 5,
                factionDelta: { iron_guards: 8, pragmatic_crafters: 6, mutual_healers: 6 },
                resourceDelta: {},
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '全体强征入伍实行军管',
                description: '迅速拉满防卫人力，但工匠与医疗派严重不满。',
                cost: {},
                moraleDelta: -4,
                factionDelta: { iron_guards: 12, pragmatic_crafters: -9, mutual_healers: -8 },
                resourceDelta: {},
            },
        ],
    },
    {
        id: 'blueprint_budget_allocation',
        title: '稀缺零件研发预算归属',
        summary: '营地仅余几套精密零件，工匠派想先扩建工坊，医疗派想修缮净水消毒仪，防卫派想升级自动炮台。',
        choices: [
            {
                id: 'compromise',
                archetype: 'compromise',
                label: '拆解旧设备凑齐通用备件平摊',
                description: '三方各得一小份维护额度，维持营地均衡推进。',
                cost: { scrap: 4 },
                moraleDelta: 2,
                factionDelta: { pragmatic_crafters: 4, mutual_healers: 4, iron_guards: 4 },
                resourceDelta: {},
            },
            {
                id: 'appease',
                archetype: 'appease',
                label: '重金向商队补购零件全额批复',
                description: '花掉木材与口粮置换材料，三派项目同步立项。',
                cost: { wood: 6, food: 3 },
                moraleDelta: 5,
                factionDelta: { pragmatic_crafters: 7, mutual_healers: 7, iron_guards: 7 },
                resourceDelta: { component: 1 },
            },
            {
                id: 'decree',
                archetype: 'decree',
                label: '集中投入核心基建与产线',
                description: '强硬拍板保核心工业，换取更高产出回报。',
                cost: {},
                moraleDelta: -2,
                factionDelta: { pragmatic_crafters: 11, iron_guards: -4, mutual_healers: -6 },
                resourceDelta: { alloy: 1 },
            },
        ],
    },
]);

export function createInitialCouncilState() {
    return {
        factionSatisfaction: {
            pragmatic_crafters: 60,
            mutual_healers: 60,
            iron_guards: 60,
        },
        activeIssue: null,
        resolvedHistory: [],
        lastIssueDay: 0,
    };
}

function ensureCouncilState(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state.council || typeof state.council !== 'object') {
        state.council = createInitialCouncilState();
    }
    if (!state.council.factionSatisfaction || typeof state.council.factionSatisfaction !== 'object') {
        state.council.factionSatisfaction = {
            pragmatic_crafters: 60,
            mutual_healers: 60,
            iron_guards: 60,
        };
    }
    if (!Array.isArray(state.council.resolvedHistory)) {
        state.council.resolvedHistory = [];
    }
    return state.council;
}

export function classifyCouncilFactions(survivors) {
    const list = unwrapSurvivorList(survivors);
    const living = list.filter(isLivingSurvivor);
    const groups = {
        pragmatic_crafters: [],
        mutual_healers: [],
        iron_guards: [],
    };

    for (const s of living) {
        let assigned = null;
        for (const tId of Array.isArray(s.traits) ? s.traits : []) {
            const tDef = SURVIVOR_TRAITS_BY_ID[tId];
            if (tDef?.faction && groups[tDef.faction]) {
                assigned = tDef.faction;
                break;
            }
        }
        if (!assigned && s.mastery) {
            const best = CRAFT_DOMAIN_IDS
                .map((d) => ({ d, xp: Number(s.mastery[d]?.xp) || 0 }))
                .sort((a, b) => b.xp - a.xp)[0];
            if (best && best.xp > 0) {
                if (best.d === 'mechanics' || best.d === 'construction') assigned = 'pragmatic_crafters';
                else if (best.d === 'medicine' || best.d === 'agronomy') assigned = 'mutual_healers';
                else assigned = 'iron_guards';
            }
        }
        if (!assigned) {
            const ab = s.abilities || {};
            const intScore = Number(ab.int) || 10;
            const wisScore = (Number(ab.wis) || 10) + (Number(ab.cha) || 10) * 0.5;
            const strScore = (Number(ab.str) || 10) + (Number(ab.dex) || 10) * 0.5;
            if (intScore >= strScore * 0.72 && intScore >= wisScore * 0.72) assigned = 'pragmatic_crafters';
            else if (wisScore >= strScore) assigned = 'mutual_healers';
            else assigned = 'iron_guards';
        }
        groups[assigned].push(s.id || s.name || 'survivor');
    }

    return {
        active: living.length >= CAMP_COUNCIL_MIN_MEMBERS,
        memberCount: living.length,
        minMembersRequired: CAMP_COUNCIL_MIN_MEMBERS,
        factions: {
            pragmatic_crafters: { ...CAMP_COUNCIL_FACTIONS[0], memberIds: groups.pragmatic_crafters, count: groups.pragmatic_crafters.length },
            mutual_healers: { ...CAMP_COUNCIL_FACTIONS[1], memberIds: groups.mutual_healers, count: groups.mutual_healers.length },
            iron_guards: { ...CAMP_COUNCIL_FACTIONS[2], memberIds: groups.iron_guards, count: groups.iron_guards.length },
        },
    };
}

export function rollCouncilIssue(state, rng = null, { force = false } = {}) {
    if (!state || typeof state !== 'object') {
        return { ok: false, reason: 'invalid-state' };
    }
    const council = ensureCouncilState(state);
    const factions = classifyCouncilFactions(state.survivors);
    if (!force && !factions.active) {
        return {
            ok: false,
            reason: 'council-not-active',
            message: `在营成员达到 ${CAMP_COUNCIL_MIN_MEMBERS} 人后解锁营火议事（当前 ${factions.memberCount} 人）`,
            factions,
        };
    }

    const recentIds = new Set(council.resolvedHistory.slice(-5).map((h) => h.issueId));
    let pool = CAMP_COUNCIL_ISSUES.filter((i) => !recentIds.has(i.id));
    if (!pool.length) pool = [...CAMP_COUNCIL_ISSUES];

    const day = Number(state.clock?.day) || 1;
    let randVal;
    if (typeof rng === 'function') {
        randVal = Number(rng());
        if (!Number.isFinite(randVal)) randVal = 0;
    } else {
        const seed = `${state.seed || 'council'}:${day}:${council.resolvedHistory.length}`;
        randVal = (deterministicHash(seed) % 10000) / 10000;
    }
    const idx = Math.floor(clamp(randVal, 0, 0.999999) * pool.length);
    const picked = pool[idx] || pool[0];

    council.activeIssue = {
        issueId: picked.id,
        day,
        title: picked.title,
        summary: picked.summary,
        choices: picked.choices.map((c) => ({ ...c, cost: { ...c.cost }, factionDelta: { ...c.factionDelta }, resourceDelta: { ...c.resourceDelta } })),
    };
    council.lastIssueDay = day;

    return {
        ok: true,
        issue: council.activeIssue,
        factions,
    };
}

function resolveResourceKey(camp, key) {
    if (key === 'medicine') {
        if (camp?.resources && Object.prototype.hasOwnProperty.call(camp.resources, 'medicine')) return 'medicine';
        if (camp?.resources && Object.prototype.hasOwnProperty.call(camp.resources, 'meds')) return 'meds';
    }
    return key;
}

export function applyCouncilVoteOp(state, op) {
    if (!state?.camp || !op || typeof op !== 'object') {
        return { ok: false, reason: 'invalid-council-vote-args' };
    }
    const council = ensureCouncilState(state);
    const issueId = String(op.issueId || council.activeIssue?.issueId || '').trim();
    const choiceId = String(op.choiceId || '').trim();
    if (!issueId || !choiceId) {
        return { ok: false, reason: 'missing-issue-or-choice' };
    }

    const issue = (council.activeIssue?.issueId === issueId ? council.activeIssue : null)
        || CAMP_COUNCIL_ISSUES.find((i) => i.id === issueId);
    if (!issue) {
        return { ok: false, reason: 'council-issue-unknown', issueId };
    }
    const choice = (issue.choices || []).find((c) => c.id === choiceId || c.archetype === choiceId);
    if (!choice) {
        return { ok: false, reason: 'council-choice-unknown', choiceId };
    }

    const camp = state.camp;
    if (!camp.resources || typeof camp.resources !== 'object') camp.resources = {};

    // 校验资源安抚/折中选项所需消耗
    const costPaid = {};
    for (const [rawKey, rawAmt] of Object.entries(choice.cost || {})) {
        const need = Math.max(0, Number(rawAmt) || 0);
        if (need <= 0) continue;
        const resKey = resolveResourceKey(camp, rawKey);
        const have = Number(camp.resources[resKey]) || 0;
        if (have + 1e-9 < need) {
            return {
                ok: false,
                reason: 'insufficient-resources',
                missing: resKey,
                need,
                have,
            };
        }
        costPaid[resKey] = need;
    }

    for (const [resKey, need] of Object.entries(costPaid)) {
        camp.resources[resKey] = Math.max(0, round2((Number(camp.resources[resKey]) || 0) - need));
    }

    const rewardGained = {};
    for (const [rawKey, rawAmt] of Object.entries(choice.resourceDelta || {})) {
        const delta = Number(rawAmt) || 0;
        if (!delta) continue;
        const resKey = resolveResourceKey(camp, rawKey);
        camp.resources[resKey] = Math.max(0, round2((Number(camp.resources[resKey]) || 0) + delta));
        rewardGained[resKey] = delta;
    }

    // 调整三大派系满意度
    for (const [factionId, delta] of Object.entries(choice.factionDelta || {})) {
        const cur = Number.isFinite(Number(council.factionSatisfaction[factionId]))
            ? Number(council.factionSatisfaction[factionId])
            : 60;
        council.factionSatisfaction[factionId] = clamp(round2(cur + (Number(delta) || 0)), 0, 100);
    }

    // 调整营地士气
    const moraleBefore = readMorale(camp.morale, 60);
    const moraleAfter = clamp(round2(moraleBefore + (Number(choice.moraleDelta) || 0)), 0, 100);
    camp.morale = moraleAfter;

    const day = Number(state.clock?.day) || 1;
    const record = {
        day,
        issueId: issue.id || issue.issueId,
        issueTitle: issue.title,
        choiceId: choice.id,
        archetype: choice.archetype,
        choiceLabel: choice.label,
        moraleDelta: Number(choice.moraleDelta) || 0,
        factionDelta: { ...(choice.factionDelta || {}) },
        costPaid,
        rewardGained,
    };
    council.resolvedHistory.push(record);
    if (council.activeIssue?.issueId === record.issueId) {
        council.activeIssue = null;
    }

    const COUNCIL_ARCHETYPE_LABEL = {
        compromise: '折中调和',
        appease: '安抚让步',
        decree: '强硬裁定',
    };
    appendChronicleEntry(state, {
        id: `chr_council_${record.issueId}_d${day}_${council.resolvedHistory.length}`,
        kind: 'event',
        day,
        title: `第${day}天·营火议事「${issue.title}」`,
        overview: `营火议会表决通过「${choice.label}」。`,
        details: choice.description || issue.summary,
        impact: `士气 ${moraleBefore}→${moraleAfter}`,
        participants: [],
        location: camp.name || '据点',
        outcome: choice.archetype,
        tags: ['营火议事', COUNCIL_ARCHETYPE_LABEL[choice.archetype] || choice.archetype],
    });

    return {
        ok: true,
        ...record,
        moraleBefore,
        moraleAfter,
        factionSatisfaction: { ...council.factionSatisfaction },
    };
}
