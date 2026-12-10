// 生存版 2.0 确定性点数预算天平 + 防作弊自动核价编译器 + 自定义蓝图 Registry 状态机（纯函数，0ms）：
// - 严禁导入 visual / host / core；
// - 支持一鱼五吃编译：custom_building / custom_mod / custom_recipe / custom_tech / custom_tactical_card；
// - 防作弊铁律：完全忽略 AI/用户输入中的伪造低价，按 netScore 与资源域确定性核价、钳位、强制补齐现实制约并校验纪元强度帽；
// - 输出纯 JSON 可冻结写入 Turn Journal，并提供 camp-engine.js 兼容的 toBuildingDef() 适配器与日结评估器。

import {
    RESOURCE_TIER_MULTIPLIER,
    VALID_VISUAL_PROP_SET,
    VALID_VISUAL_SHELL_SET,
    computeAtomScore,
    describeAtomEntry,
    getAtomDef,
    normalizeResourceId,
    sanitizeAtomEntry,
    toV1CompatibleResourceId,
} from './generative-atoms.js';

export const VALID_BLUEPRINT_KINDS = Object.freeze([
    'custom_building',
    'custom_mod',
    'custom_recipe',
    'custom_tech',
    'custom_tactical_card',
]);

export const VALID_BLUEPRINT_KIND_SET = new Set(VALID_BLUEPRINT_KINDS);

export const ERA_SCORE_CAPS = Object.freeze({
    1: 25,
    2: 45,
    3: 70,
    4: 100,
});

export const ERA_SLOT_LIMITS = Object.freeze({
    1: 3,
    2: 8,
    3: 15,
    4: 99,
});

const KIND_ID_PREFIX = Object.freeze({
    custom_building: 'cb',
    custom_mod: 'cm',
    custom_recipe: 'cr',
    custom_tech: 'ct',
    custom_tactical_card: 'cc',
});

const MAX_ATOMS_PER_BLUEPRINT = 8;
const MAX_VISUAL_PROPS = 4;
const DRAWBACK_CREDIT_CAP_RATIO = 0.55;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function round2(v) {
    return Math.round(v * 100) / 100;
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function cleanText(text, maxLen = 160) {
    return String(text ?? '')
        .replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function fnv1aShortHash(input) {
    const str = String(input ?? '');
    let h = 2166136261 | 0;
    for (let i = 0; i < str.length; i += 1) {
        h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    }
    return (h >>> 0).toString(36).slice(0, 7).padStart(5, '0');
}

function normalizeEra(era) {
    const n = Math.round(Number(era));
    if (!Number.isFinite(n)) return 1;
    return clamp(n, 1, 4);
}

function findRequiredEra(netScore, benefitScore) {
    for (let e = 1; e <= 4; e += 1) {
        const cap = ERA_SCORE_CAPS[e];
        if (netScore <= cap && benefitScore <= cap * 1.45) return e;
    }
    return 4;
}

function buildAtomDedupeKey(atom) {
    if (atom.id === 'produce_daily' || atom.id === 'upkeep_daily') {
        return `${atom.id}:${atom.resource}`;
    }
    if (atom.id === 'recipe_convert') {
        return `${atom.id}:${atom.inputResource}->${atom.outputResource}`;
    }
    if (atom.id === 'need_satisfy') {
        return `${atom.id}:${atom.need}`;
    }
    if (atom.id === 'combat_stat_buff') {
        return `${atom.id}:${atom.stat}`;
    }
    if (atom.id === 'require_skill') {
        return `${atom.id}:${atom.skill}`;
    }
    if (atom.id === 'battle_card_inject') {
        return `${atom.id}:${atom.cardName}`;
    }
    return atom.id;
}

function scoreAtomsList(atoms) {
    let benefitScore = 0;
    let rawDrawbackCredit = 0;
    const breakdown = [];

    for (const atom of atoms) {
        const { polarity, score } = computeAtomScore(atom);
        if (polarity === 'benefit') benefitScore += score;
        else rawDrawbackCredit += score;
        breakdown.push({
            id: atom.id,
            polarity,
            score,
            description: describeAtomEntry(atom),
        });
    }

    const cappedDrawbackCredit = benefitScore > 0
        ? Math.min(rawDrawbackCredit, benefitScore * DRAWBACK_CREDIT_CAP_RATIO)
        : 0;
    const netScore = benefitScore > 0
        ? Math.max(2, round2(benefitScore - cappedDrawbackCredit))
        : 0;

    return {
        benefitScore: round2(benefitScore),
        drawbackCredit: round2(rawDrawbackCredit),
        effectiveDrawbackCredit: round2(cappedDrawbackCredit),
        netScore,
        breakdown,
    };
}

function inferPrimaryDomain(atoms, kind) {
    const counts = { economy: 0, grid_env: 0, social: 0, defense: 0, medical: 0 };
    for (const atom of atoms) {
        const def = getAtomDef(atom.id);
        if (!def) continue;
        if (def.resourceScope === 'medical') counts.medical += 2;
        if (Object.prototype.hasOwnProperty.call(counts, def.category)) {
            counts[def.category] += 1;
        }
    }
    if (kind === 'custom_tactical_card') return 'defense';
    if (kind === 'custom_recipe') return 'economy';
    let best = 'economy';
    let bestVal = -1;
    for (const [k, v] of Object.entries(counts)) {
        if (v > bestVal) {
            best = k;
            bestVal = v;
        }
    }
    return best;
}

// 当 benefitScore >= 20 的自创建筑（或高强度插件）未给足副作用时，自动补齐至少 1 条贴合类别的现实制约
function ensureRealisticDrawbacks(atoms, kind, scoreSummary) {
    const autoAddedDrawbacks = [];
    const needsConstraint = (kind === 'custom_building' || kind === 'custom_mod')
        && scoreSummary.benefitScore >= 20
        && scoreSummary.drawbackCredit < Math.min(5.5, scoreSummary.benefitScore * 0.14);

    if (!needsConstraint) return autoAddedDrawbacks;

    const existingIds = new Set(atoms.map((a) => a.id));
    const hasSocial = atoms.some((a) => a.id === 'morale_daily' || a.id === 'need_satisfy' || a.id === 'bond_rate');
    const hasDefense = atoms.some((a) => a.id === 'turret_salvo' || a.id === 'camp_defense' || a.id === 'combat_stat_buff');
    const hasPowerGen = atoms.some((a) => a.id === 'power_gen');
    const produceAtom = atoms.find((a) => a.id === 'produce_daily');

    let added = null;
    if (kind === 'custom_mod') {
        if (!existingIds.has('upkeep_daily')) {
            added = { id: 'upkeep_daily', resource: 'scrap', amount: 1 };
        } else if (!existingIds.has('power_draw')) {
            added = { id: 'power_draw', amount: 2 };
        }
    } else if (hasSocial) {
        if (!existingIds.has('power_draw')) {
            added = { id: 'power_draw', amount: clamp(Math.round(scoreSummary.benefitScore / 7), 2, 6) };
        } else if (!existingIds.has('noise_delta')) {
            added = { id: 'noise_delta', amount: 6 };
        } else {
            added = { id: 'upkeep_daily', resource: 'scrap', amount: 2 };
        }
    } else if (hasDefense) {
        if (!existingIds.has('power_draw')) {
            added = { id: 'power_draw', amount: clamp(Math.round(scoreSummary.benefitScore / 6), 3, 7) };
        } else if (!existingIds.has('upkeep_daily')) {
            added = { id: 'upkeep_daily', resource: 'scrap', amount: 2 };
        } else {
            added = { id: 'noise_delta', amount: 6 };
        }
    } else if (hasPowerGen) {
        if (!existingIds.has('upkeep_daily')) {
            added = { id: 'upkeep_daily', resource: 'fuel', amount: 2 };
        } else if (!existingIds.has('noise_delta')) {
            added = { id: 'noise_delta', amount: 8 };
        } else {
            added = { id: 'pollution_delta', amount: 6 };
        }
    } else if (produceAtom) {
        const upkeepRes = produceAtom.resource === 'food_raw'
            ? 'water'
            : (produceAtom.resource === 'water' ? 'scrap' : 'scrap');
        if (!existingIds.has('upkeep_daily')) {
            added = { id: 'upkeep_daily', resource: upkeepRes, amount: 2 };
        } else if (!existingIds.has('power_draw')) {
            added = { id: 'power_draw', amount: 3 };
        } else {
            added = { id: 'noise_delta', amount: 5 };
        }
    } else if (!existingIds.has('upkeep_daily')) {
        added = { id: 'upkeep_daily', resource: 'scrap', amount: 2 };
    } else {
        added = { id: 'noise_delta', amount: 5 };
    }

    if (added) {
        atoms.push(added);
        autoAddedDrawbacks.push({
            ...added,
            description: describeAtomEntry(added),
            reason: '点数天平强制现实代价：高收益设施必须承担合理功耗、维护或噪音制约',
        });
    }

    return autoAddedDrawbacks;
}

// 若调用方要求 clamp 策略而非研究锁，按比例温柔压低增益原子数值直到满足纪元强度帽
function clampBenefitAtomsToCap(atoms, eraCap) {
    let summary = scoreAtomsList(atoms);
    let guard = 0;
    while ((summary.netScore > eraCap || summary.benefitScore > eraCap * 1.45) && guard < 16) {
        guard += 1;
        let reducedAny = false;
        for (const atom of atoms) {
            const { polarity } = computeAtomScore(atom);
            if (polarity !== 'benefit') continue;
            const def = getAtomDef(atom.id);
            if (!def) continue;

            if (atom.id === 'recipe_convert' && atom.outputAmount > def.min) {
                atom.outputAmount = Math.max(def.min, Math.floor(atom.outputAmount * 0.8));
                reducedAny = true;
            } else if (atom.id === 'battle_card_inject' && atom.copies > def.min) {
                atom.copies = Math.max(def.min, atom.copies - 1);
                reducedAny = true;
            } else if ((atom.id === 'noise_delta' || atom.id === 'pollution_delta') && atom.amount < -1) {
                atom.amount = Math.min(-1, Math.ceil(atom.amount * 0.8));
                reducedAny = true;
            } else if (Number.isFinite(atom.amount) && atom.amount > def.min) {
                atom.amount = Math.max(def.min, Math.floor(atom.amount * 0.8));
                reducedAny = true;
            }
        }
        if (!reducedAny) break;
        summary = scoreAtomsList(atoms);
    }
    return summary;
}

// 确定性视觉拼装规范化（校验 15 外壳 / 28 挂件白名单，最多 4 挂件，绝不为空）
function normalizeVisualSpec(rawVisual, atoms, kind) {
    const raw = rawVisual && typeof rawVisual === 'object' ? rawVisual : {};
    const domain = inferPrimaryDomain(atoms, kind);

    const fallbackShellByDomain = {
        social: 'iron_container',
        defense: 'watch_tower',
        grid_env: 'kiln_furnace',
        medical: 'brick_house',
        economy: kind === 'custom_recipe' ? 'kiln_furnace' : 'wood_shack',
    };

    const rawShell = String(raw.shell || '').trim();
    const shell = VALID_VISUAL_SHELL_SET.has(rawShell)
        ? rawShell
        : (fallbackShellByDomain[domain] || 'iron_container');

    const rawProps = Array.isArray(raw.props) ? raw.props : [];
    const props = [];
    for (const p of rawProps) {
        const cleanProp = String(p || '').trim();
        if (VALID_VISUAL_PROP_SET.has(cleanProp) && !props.includes(cleanProp)) {
            props.push(cleanProp);
            if (props.length >= MAX_VISUAL_PROPS) break;
        }
    }

    if (!props.length) {
        if (atoms.some((a) => a.id === 'noise_delta' && a.amount < 0)) props.push('soundproof_pads');
        if (atoms.some((a) => a.id === 'morale_daily' || a.id === 'need_satisfy')) props.push('neon_tubes', 'warm_doorlight');
        if (atoms.some((a) => a.id === 'turret_salvo' || a.id === 'camp_defense')) props.push('sandbag_turret', 'spotlight_rig');
        if (atoms.some((a) => a.id === 'power_gen')) props.push('solar_panels', 'generator_box');
        if (atoms.some((a) => a.id === 'heat_aura')) props.push('chimney_pipe', 'stove_flue');
        if (atoms.some((a) => a.id === 'trauma_heal')) props.push('red_cross_flag', 'medical_lamp');
        if (atoms.some((a) => a.id === 'produce_daily' && a.resource === 'food_raw')) props.push('vines_planter');
        if (atoms.some((a) => a.id === 'produce_daily' && a.resource === 'water')) props.push('water_tank');
        if (!props.length) props.push('warm_doorlight');
    }

    const dedupProps = Array.from(new Set(props)).slice(0, MAX_VISUAL_PROPS);

    const rawTint = String(raw.tint || '').trim();
    const tint = HEX_COLOR_RE.test(rawTint)
        ? rawTint
        : (domain === 'social' ? '#d9a46c' : (domain === 'defense' ? '#8c969e' : '#c89b6e'));

    const rawGlow = String(raw.glowColor || '').trim();
    const defaultGlow = domain === 'social'
        ? '#f5a623'
        : (domain === 'medical' ? '#7ec8a0' : (domain === 'defense' ? '#e06c53' : '#d8b46c'));
    const glowColor = rawGlow === 'none' || HEX_COLOR_RE.test(rawGlow) ? rawGlow : defaultGlow;

    return {
        shell,
        props: dedupProps,
        tint,
        glowColor,
    };
}

// 引擎强制确定性定价公式（彻底忽略 AI/用户输入中的伪造低价）
function computeDeterministicPricing(atoms, kind, era, scoreSummary) {
    const net = Math.max(4, scoreSummary.netScore);
    const benefit = Math.max(4, scoreSummary.benefitScore);
    const domain = inferPrimaryDomain(atoms, kind);

    const hasPowerAtom = atoms.some((a) => a.id === 'power_gen' || a.id === 'power_draw' || a.id === 'turret_salvo');
    const hasMedicalAtom = atoms.some((a) => a.id === 'trauma_heal' || (a.id === 'produce_daily' && (a.resource === 'medkit' || a.resource === 'chemical')));
    const hasHighTierResource = atoms.some(
        (a) => (a.id === 'produce_daily' && (RESOURCE_TIER_MULTIPLIER[a.resource] || 1) >= 1.7)
            || (a.id === 'recipe_convert' && (RESOURCE_TIER_MULTIPLIER[a.outputResource] || 1) >= 1.7),
    );
    const hasNoiseReduction = atoms.some((a) => a.id === 'noise_delta' && a.amount < 0);

    const kindScale = {
        custom_building: 1.0,
        custom_mod: 0.52,
        custom_recipe: 0.42,
        custom_tech: 0.55,
        custom_tactical_card: 0.48,
    }[kind] ?? 1.0;

    const scaledNet = Math.max(4, net * kindScale);
    const buildCost = {};

    const woodAmt = Math.max(kind === 'custom_building' ? 6 : 3, Math.round(scaledNet * (hasNoiseReduction ? 0.85 : 0.72)));
    const scrapAmt = Math.max(kind === 'custom_building' ? 5 : 3, Math.round(scaledNet * (domain === 'defense' ? 0.85 : 0.6)));
    buildCost.wood = woodAmt;
    buildCost.scrap = scrapAmt;

    if (era >= 2 || net >= 22 || hasHighTierResource || domain === 'defense') {
        const alloyAmt = Math.max(2, Math.round(scaledNet * 0.28));
        buildCost.alloy = alloyAmt;
    }
    if (hasPowerAtom && (net >= 12 || era >= 2)) {
        buildCost.component = Math.max(1, Math.round(scaledNet * 0.22));
    }
    if (hasMedicalAtom) {
        buildCost.chemical = Math.max(1, Math.round(scaledNet * 0.2));
    }
    if (net >= 65 || atoms.some((a) => a.id === 'produce_daily' && a.resource === 'core_cell')) {
        buildCost.core_cell = Math.max(1, Math.floor(net / 55));
    }

    const maintenanceCost = {};
    for (const atom of atoms) {
        if (atom.id === 'upkeep_daily') {
            maintenanceCost[atom.resource] = (maintenanceCost[atom.resource] || 0) + atom.amount;
        }
    }
    if (kind === 'custom_building' && benefit >= 18 && Object.keys(maintenanceCost).length === 0) {
        maintenanceCost.scrap = Math.max(1, Math.round(benefit / 22));
    }

    let powerDrawKw = 0;
    let powerGenKw = 0;
    for (const atom of atoms) {
        if (atom.id === 'power_draw') powerDrawKw += atom.amount;
        if (atom.id === 'power_gen') powerGenKw += atom.amount;
    }

    const requiresActiveWorker = atoms.some((a) => (
        a.id === 'produce_daily'
        || a.id === 'recipe_convert'
        || a.id === 'trauma_heal'
        || a.id === 'morale_daily'
        || a.id === 'craft_speed_bonus'
        || a.id === 'require_skill'
    ));
    const workSlots = kind === 'custom_mod' || kind === 'custom_tactical_card' || kind === 'custom_tech'
        ? 0
        : (kind === 'custom_recipe'
            ? 1
            : (requiresActiveWorker ? clamp(Math.ceil(benefit / 22), 1, 3) : (benefit >= 24 ? 1 : 0)));

    const buildDays = kind === 'custom_building'
        ? clamp(Math.ceil(net / 14), 1, 5)
        : (kind === 'custom_mod' || kind === 'custom_recipe' || kind === 'custom_tactical_card' ? 1 : 0);

    return {
        buildCost,
        maintenanceCost,
        workSlots,
        buildDays,
        powerDrawKw,
        powerGenKw,
    };
}

function buildKindSpecificPayload(kind, rawDraft, atoms, pricing, scoreSummary, era) {
    if (kind === 'custom_mod') {
        const rawTargets = Array.isArray(rawDraft.targetCategories)
            ? rawDraft.targetCategories.map((c) => cleanText(c, 24)).filter(Boolean)
            : [];
        return {
            modSpec: {
                installSlot: 'mod',
                targetCategories: rawTargets.length ? rawTargets : ['any'],
                removable: true,
            },
        };
    }

    if (kind === 'custom_recipe') {
        const conv = atoms.find((a) => a.id === 'recipe_convert');
        const prod = atoms.find((a) => a.id === 'produce_daily');
        const upk = atoms.find((a) => a.id === 'upkeep_daily');
        const inputs = conv
            ? { [conv.inputResource]: conv.inputAmount }
            : (upk ? { [upk.resource]: upk.amount } : { scrap: 2 });
        const outputs = conv
            ? { [conv.outputResource]: conv.outputAmount }
            : (prod ? { [prod.resource]: prod.amount } : { ration: 2 });
        return {
            recipeSpec: {
                stationCategory: cleanText(rawDraft.stationCategory || 'workshop', 24) || 'workshop',
                inputs,
                outputs,
                workDays: 1,
            },
        };
    }

    if (kind === 'custom_tech') {
        const researchPoints = Math.max(30, Math.round(scoreSummary.netScore * 4 + era * 20));
        return {
            techSpec: {
                parentTechId: cleanText(rawDraft.parentTechId || 'core_engineering', 40) || 'core_engineering',
                era,
                researchPoints,
                passiveEffects: atoms.map((a) => describeAtomEntry(a)).filter(Boolean),
            },
        };
    }

    if (kind === 'custom_tactical_card') {
        const cardAtom = atoms.find((a) => a.id === 'battle_card_inject');
        const statAtom = atoms.find((a) => a.id === 'combat_stat_buff');
        const salvoAtom = atoms.find((a) => a.id === 'turret_salvo');
        const energyCost = clamp(Math.ceil(scoreSummary.netScore / 14), 1, 3);
        const rarity = scoreSummary.netScore >= 36 ? 'rare' : (scoreSummary.netScore >= 18 ? 'uncommon' : 'common');
        const cardName = cleanText(cardAtom?.cardName || rawDraft.name || '废土自制战术牌', 24);
        return {
            cardSpec: {
                cardId: cardAtom?.cardId || `card_${fnv1aShortHash(cardName)}`,
                name: cardName,
                copies: cardAtom?.copies || 1,
                energyCost,
                rarity,
                damage: salvoAtom ? salvoAtom.amount * 3 : (statAtom?.stat === 'atk' ? statAtom.amount * 4 : 6),
                shield: statAtom?.stat === 'shield' || statAtom?.stat === 'def' ? statAtom.amount * 4 : 0,
                effectText: cleanText(
                    cardAtom?.effectText || rawDraft.description || atoms.map((a) => describeAtomEntry(a)).join('；'),
                    120,
                ),
            },
        };
    }

    return {};
}

// 将编译后的自定义蓝图适配为 camp-engine.js 兼容的建筑定义（可直接用于建造/派工/结算）
export function blueprintToBuildingDef(blueprint) {
    if (!blueprint || typeof blueprint !== 'object') return null;
    const atoms = Array.isArray(blueprint.atoms) ? blueprint.atoms : [];
    const domain = inferPrimaryDomain(atoms, blueprint.kind);
    const categoryMap = {
        defense: 'defense',
        medical: 'medical',
        social: 'facility',
        grid_env: 'facility',
        economy: 'production',
    };
    const abilityMap = {
        defense: 'dex',
        medical: 'int',
        social: 'cha',
        grid_env: 'int',
        economy: 'str',
    };

    const produce = {};
    const upkeep = {};
    let morale = 0;
    let defense = 0;
    let heal = 0;

    for (const atom of atoms) {
        if (atom.id === 'produce_daily') {
            const v1Key = toV1CompatibleResourceId(atom.resource);
            produce[v1Key] = (produce[v1Key] || 0) + atom.amount;
        } else if (atom.id === 'power_gen') {
            produce.power = (produce.power || 0) + Math.max(1, Math.round(atom.amount / 2));
        } else if (atom.id === 'morale_daily') {
            morale += atom.amount;
        } else if (atom.id === 'camp_defense') {
            defense += atom.amount;
        } else if (atom.id === 'trauma_heal') {
            heal += atom.amount * 5;
        } else if (atom.id === 'upkeep_daily') {
            const v1Key = toV1CompatibleResourceId(atom.resource);
            upkeep[v1Key] = (upkeep[v1Key] || 0) + atom.amount;
        }
    }

    // 兼容 v1 资源表的建造成本汇总（保留原 v2 buildCost 于 v2Cost 供 2.0 引擎使用）
    const v1Cost = {};
    for (const [resId, amt] of Object.entries(blueprint.buildCost || {})) {
        const v1Key = toV1CompatibleResourceId(resId);
        v1Cost[v1Key] = (v1Cost[v1Key] || 0) + amt;
    }

    const effects = {};
    if (Object.keys(produce).length) effects.produce = produce;
    if (morale > 0) effects.morale = morale;
    if (defense > 0) effects.defense = defense;
    if (heal > 0) effects.heal = heal;

    return {
        id: blueprint.id,
        name: blueprint.name,
        category: categoryMap[domain] || 'facility',
        ability: abilityMap[domain] || 'int',
        ring: blueprint.requiredEra >= 2 ? 2 : 1,
        maxCount: 2,
        description: blueprint.description,
        isCustom: true,
        customKind: blueprint.kind,
        customBlueprintId: blueprint.id,
        lockedByResearch: Boolean(blueprint.lockedByResearch),
        visualSpec: blueprint.visualSpec ? { ...blueprint.visualSpec, props: [...(blueprint.visualSpec.props || [])] } : null,
        v2Cost: { ...(blueprint.buildCost || {}) },
        levels: [
            {
                level: 1,
                cost: v1Cost,
                buildDays: blueprint.buildDays || 1,
                workerSlots: blueprint.workSlots || 0,
                effects,
                ...(Object.keys(upkeep).length ? { upkeep } : {}),
            },
        ],
    };
}

function attachNonEnumerableAdapter(blueprint) {
    Object.defineProperty(blueprint, 'toBuildingDef', {
        enumerable: false,
        configurable: true,
        writable: false,
        value: () => blueprintToBuildingDef(blueprint),
    });
    return blueprint;
}

// 统一确定性蓝图编译器
export function compileCustomBlueprint(
    rawDraft,
    { era = 1, existingIds = [], capStrategy = 'lock' } = {},
) {
    if (!rawDraft || typeof rawDraft !== 'object' || Array.isArray(rawDraft)) {
        return {
            ok: false,
            error: 'invalid_draft',
            blueprint: null,
            balanceReport: null,
            warnings: ['draft_must_be_object'],
        };
    }

    const warnings = [];
    const resolvedEra = normalizeEra(era);
    const rawKind = String(rawDraft.kind || 'custom_building').trim().toLowerCase();
    const kind = VALID_BLUEPRINT_KIND_SET.has(rawKind) ? rawKind : 'custom_building';
    if (rawDraft.kind && !VALID_BLUEPRINT_KIND_SET.has(rawKind)) {
        warnings.push(`invalid_kind_fallback:${rawKind}->custom_building`);
    }

    const name = cleanText(rawDraft.name || rawDraft.title || '未命名废土设施', 24) || '未命名废土设施';
    const description = cleanText(rawDraft.description || rawDraft.summary || `${name}（工程组自研设计方案）`, 180);
    const proposerName = cleanText(rawDraft.proposerName || rawDraft.author || '营地工程组', 24) || '营地工程组';
    const originReason = cleanText(rawDraft.originReason || rawDraft.proposalText || '', 120);
    const createdDay = Math.max(1, Math.round(Number(rawDraft.createdDay) || 1));

    // 防作弊铁律：检测并完全无视草稿中的伪造低价字段
    const ignoredCostFields = [];
    for (const costField of ['cost', 'buildCost', 'maintenanceCost', 'workSlots', 'buildDays']) {
        if (rawDraft[costField] !== undefined && rawDraft[costField] !== null) {
            ignoredCostFields.push(costField);
        }
    }
    if (ignoredCostFields.length) {
        warnings.push(`ignored_draft_cost:${ignoredCostFields.join(',')}`);
    }

    // 1. 原子白名单过滤、参数钳位与去重
    const rawAtoms = Array.isArray(rawDraft.atoms) ? rawDraft.atoms : [];
    const atoms = [];
    const seenAtomKeys = new Set();
    let clampedCount = 0;

    for (const rawAtom of rawAtoms) {
        if (atoms.length >= MAX_ATOMS_PER_BLUEPRINT) {
            warnings.push('max_atoms_truncated');
            break;
        }
        const { atom, clamped, warnings: atomWarnings } = sanitizeAtomEntry(rawAtom);
        if (atomWarnings.length) warnings.push(...atomWarnings);
        if (clamped) clampedCount += 1;
        if (!atom) continue;

        const dedupeKey = buildAtomDedupeKey(atom);
        if (seenAtomKeys.has(dedupeKey)) {
            warnings.push(`duplicate_atom_skipped:${dedupeKey}`);
            continue;
        }
        seenAtomKeys.add(dedupeKey);
        atoms.push(atom);
    }

    // 若草稿原子全部非法或为空，按对象类型注入最小安全基线原子，绝不产出空壳蓝图
    if (!atoms.length) {
        warnings.push('empty_atoms_default_injected');
        if (kind === 'custom_mod') {
            atoms.push({ id: 'insulation', amount: 10 });
        } else if (kind === 'custom_recipe') {
            atoms.push({ id: 'recipe_convert', inputResource: 'food_raw', inputAmount: 2, outputResource: 'ration', outputAmount: 2 });
        } else if (kind === 'custom_tech') {
            atoms.push({ id: 'craft_speed_bonus', amount: 10 });
        } else if (kind === 'custom_tactical_card') {
            atoms.push({ id: 'battle_card_inject', copies: 1, cardName: name, effectText: description.slice(0, 50) });
        } else {
            atoms.push({ id: 'morale_daily', amount: 2 });
        }
    }

    // 2. 初算点数天平 + 强制现实代价补齐
    let scoreSummary = scoreAtomsList(atoms);
    const autoAddedDrawbacks = ensureRealisticDrawbacks(atoms, kind, scoreSummary);
    if (autoAddedDrawbacks.length) {
        warnings.push(`auto_added_drawbacks:${autoAddedDrawbacks.map((d) => d.id).join(',')}`);
        scoreSummary = scoreAtomsList(atoms);
    }

    // 3. 纪元强度帽校验（Era 1 <= 25, Era 2 <= 45, Era 3 <= 70, Era 4 <= 100）
    const eraCap = ERA_SCORE_CAPS[resolvedEra];
    let clampedToEraCap = false;
    let lockedByResearch = false;
    let requiredResearchPoints = 0;
    let capReason = '';

    const exceedsCap = scoreSummary.netScore > eraCap || scoreSummary.benefitScore > eraCap * 1.45;
    if (exceedsCap) {
        if (capStrategy === 'clamp') {
            scoreSummary = clampBenefitAtomsToCap(atoms, eraCap);
            clampedToEraCap = true;
            capReason = `方案净强度超出纪元 ${resolvedEra} 上限（${eraCap}），已按点数天平自动降档压缩`;
            warnings.push(`clamped_to_era_cap:era${resolvedEra}`);
        } else {
            lockedByResearch = true;
            const excess = Math.max(scoreSummary.netScore - eraCap, scoreSummary.benefitScore - eraCap * 1.45);
            requiredResearchPoints = Math.max(25, Math.ceil(excess * 3.5 + resolvedEra * 25));
            capReason = `方案强度（净分 ${scoreSummary.netScore} / 收益 ${scoreSummary.benefitScore}）超出纪元 ${resolvedEra} 上限（${eraCap}），已自动锁定为待科研蓝图（需 ${requiredResearchPoints} 科研点解锁）`;
            warnings.push(`locked_by_era_cap:era${resolvedEra}:net${scoreSummary.netScore}>${eraCap}`);
        }
    }

    const requiredEra = findRequiredEra(scoreSummary.netScore, scoreSummary.benefitScore);

    // 4. 引擎确定性自动定价与视觉拼装校验
    const pricing = computeDeterministicPricing(atoms, kind, resolvedEra, scoreSummary);
    const visualSpec = normalizeVisualSpec(rawDraft.visualSpec || rawDraft.visual, atoms, kind);
    const kindPayload = buildKindSpecificPayload(kind, rawDraft, atoms, pricing, scoreSummary, resolvedEra);

    // 5. 生成确定性唯一 ID
    const existingSet = new Set(Array.isArray(existingIds) ? existingIds : []);
    const prefix = KIND_ID_PREFIX[kind] || 'cb';
    const rawId = cleanText(rawDraft.id || '', 40).replace(/[^a-zA-Z0-9_-]/g, '');
    const signature = `${kind}|${name}|${atoms.map((a) => buildAtomDedupeKey(a)).join(',')}`;
    let id = rawId && rawId.length >= 3 ? rawId : `${prefix}_${fnv1aShortHash(signature)}`;
    if (existingSet.has(id)) {
        let seq = 2;
        while (existingSet.has(`${id}_${seq}`)) seq += 1;
        id = `${id}_${seq}`;
    }

    const blueprint = {
        schemaVersion: 1,
        id,
        kind,
        name,
        description,
        proposerName,
        originReason,
        createdDay,
        compiledEra: resolvedEra,
        requiredEra,
        lockedByResearch,
        requiredResearchPoints,
        atoms: atoms.map((a) => ({ ...a })),
        atomDescriptions: atoms.map((a) => describeAtomEntry(a)),
        buildCost: pricing.buildCost,
        maintenanceCost: pricing.maintenanceCost,
        workSlots: pricing.workSlots,
        buildDays: pricing.buildDays,
        powerDrawKw: pricing.powerDrawKw,
        powerGenKw: pricing.powerGenKw,
        visualSpec,
        ...kindPayload,
        balance: {
            benefitScore: scoreSummary.benefitScore,
            drawbackCredit: scoreSummary.drawbackCredit,
            effectiveDrawbackCredit: scoreSummary.effectiveDrawbackCredit,
            netScore: scoreSummary.netScore,
            eraCap,
        },
    };

    attachNonEnumerableAdapter(blueprint);

    const balanceReport = {
        era: resolvedEra,
        eraCap,
        benefitScore: scoreSummary.benefitScore,
        drawbackCredit: scoreSummary.drawbackCredit,
        effectiveDrawbackCredit: scoreSummary.effectiveDrawbackCredit,
        netScore: scoreSummary.netScore,
        requiredEra,
        lockedByResearch,
        requiredResearchPoints,
        clampedToEraCap,
        clampedAtomCount: clampedCount,
        ignoredDraftCostFields: ignoredCostFields,
        autoAddedDrawbacks,
        capReason,
        breakdown: scoreSummary.breakdown,
    };

    return {
        ok: true,
        blueprint,
        balanceReport,
        warnings,
    };
}

// =========================================================================
// Registry 确定性状态机（供 Turn Journal 重放消费）
// =========================================================================

export function createInitialCustomRegistryState() {
    return {
        schemaVersion: 1,
        byId: {},
        order: [],
        removedIds: [],
    };
}

function ensureRegistry(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state.customRegistry || typeof state.customRegistry !== 'object') {
        state.customRegistry = createInitialCustomRegistryState();
    }
    if (!state.customRegistry.byId || typeof state.customRegistry.byId !== 'object') {
        state.customRegistry.byId = {};
    }
    if (!Array.isArray(state.customRegistry.order)) {
        state.customRegistry.order = Object.keys(state.customRegistry.byId);
    }
    if (!Array.isArray(state.customRegistry.removedIds)) {
        state.customRegistry.removedIds = [];
    }
    return state.customRegistry;
}

export function getBlueprintSlotLimit(state) {
    const rawEra = Number(state?.era ?? state?.tech?.era ?? state?.camp?.era ?? 1);
    const era = normalizeEra(rawEra);
    const studioLv = Math.round(Number(state?.camp?.designStudioLevel ?? state?.designStudioLevel ?? 0)) || 0;
    const effectiveTier = clamp(Math.max(era, studioLv), 1, 4);
    return ERA_SLOT_LIMITS[effectiveTier] ?? 3;
}

export function applyCustomBlueprintRegisterOp(state, op) {
    const registry = ensureRegistry(state);
    if (!registry || !op || typeof op !== 'object') {
        return { ok: false, reason: 'invalid_args', message: '缺少状态或蓝图注册操作对象' };
    }

    const era = normalizeEra(op.era ?? state?.era ?? state?.tech?.era ?? state?.camp?.era ?? 1);
    let bp = op.blueprint && typeof op.blueprint === 'object' ? op.blueprint : null;

    // 无论是原始草案还是外部传入蓝图，统一经点数天平复核（若已含合法 id 则保留 id 保证重放确定性）
    const existingIds = registry.order.filter((existingId) => existingId !== bp?.id);
    const sourceDraft = bp || op.draft;
    const compiled = compileCustomBlueprint(sourceDraft, {
        era,
        existingIds,
        capStrategy: op.capStrategy || 'lock',
    });
    if (!compiled.ok || !compiled.blueprint) {
        return { ok: false, reason: 'compile_failed', message: compiled.error || '蓝图编译失败' };
    }
    bp = compiled.blueprint;

    const isUpdate = Boolean(registry.byId[bp.id]);
    const slotLimit = getBlueprintSlotLimit(state);
    if (!isUpdate && !op.bypassSlotLimit && registry.order.length >= slotLimit) {
        return {
            ok: false,
            reason: 'slot_limit_reached',
            message: `当前纪元自定义蓝图名额已满（${registry.order.length}/${slotLimit}），请升级设计室或移除旧蓝图`,
            slotLimit,
            registryCount: registry.order.length,
        };
    }

    // 冻结纯 JSON 副本入库，保证重放确定性与零可变引用共享
    const frozenClone = attachNonEnumerableAdapter(JSON.parse(JSON.stringify(bp)));
    registry.byId[frozenClone.id] = frozenClone;
    if (!registry.order.includes(frozenClone.id)) {
        registry.order.push(frozenClone.id);
    }
    registry.removedIds = registry.removedIds.filter((rid) => rid !== frozenClone.id);

    return {
        ok: true,
        blueprint: frozenClone,
        balanceReport: compiled.balanceReport,
        registryCount: registry.order.length,
        slotLimit,
    };
}

export function applyCustomBlueprintRemoveOp(state, op) {
    const registry = ensureRegistry(state);
    const targetId = cleanText(op?.blueprintId || op?.id || '', 64);
    if (!registry || !targetId) {
        return { ok: false, reason: 'invalid_id', message: '缺少待移除蓝图 ID' };
    }
    if (!registry.byId[targetId]) {
        return { ok: false, reason: 'not_found', message: `未找到自定义蓝图 ${targetId}` };
    }

    delete registry.byId[targetId];
    registry.order = registry.order.filter((id) => id !== targetId);
    if (!registry.removedIds.includes(targetId)) {
        registry.removedIds.push(targetId);
    }

    return {
        ok: true,
        removedId: targetId,
        registryCount: registry.order.length,
    };
}

export function listCustomBlueprints(state, kind = null) {
    const registry = state?.customRegistry;
    if (!registry || !registry.byId) return [];
    const order = Array.isArray(registry.order) ? registry.order : Object.keys(registry.byId);
    const out = [];
    for (const id of order) {
        const bp = registry.byId[id];
        if (!bp) continue;
        if (kind && bp.kind !== kind) continue;
        out.push(bp);
    }
    return out;
}

// =========================================================================
// 自定义建筑日结效应评估器（支持断电惩罚、岗位效率与已安装自定义插件叠加）
// =========================================================================

export function evaluateCustomBuildingDailyEffects(
    blueprint,
    { powered = true, workersEff = 1, installedMods = [] } = {},
) {
    const baseAtoms = Array.isArray(blueprint?.atoms) ? blueprint.atoms : [];
    const modAtoms = [];
    for (const mod of Array.isArray(installedMods) ? installedMods : []) {
        if (mod && Array.isArray(mod.atoms)) {
            modAtoms.push(...mod.atoms);
        }
    }
    const allAtoms = [...baseAtoms, ...modAtoms];

    const eff = clamp(Number.isFinite(Number(workersEff)) ? Number(workersEff) : 1, 0, 2.5);

    // 计算断电惩罚系数
    let unpoweredPenaltyPct = 0;
    let totalPowerDraw = 0;
    for (const atom of allAtoms) {
        if (atom.id === 'power_draw') totalPowerDraw += atom.amount;
        if (atom.id === 'unpowered_penalty') {
            unpoweredPenaltyPct = Math.max(unpoweredPenaltyPct, atom.amount);
        }
    }
    if (!powered && totalPowerDraw > 0 && unpoweredPenaltyPct === 0) {
        unpoweredPenaltyPct = 50;
    }
    const powerScale = powered ? 1 : clamp(1 - unpoweredPenaltyPct / 100, 0, 1);
    const activeScale = eff * powerScale;

    let upkeepReducePct = 0;
    for (const atom of allAtoms) {
        if (atom.id === 'upkeep_reduce') upkeepReducePct = Math.min(50, upkeepReducePct + atom.amount);
    }
    const upkeepScale = 1 - upkeepReducePct / 100;

    const resources = {};
    const upkeep = {};
    const needsSatisfied = {};
    const battleCards = [];
    const combatBuffs = {};

    let morale = 0;
    let stamina = 0;
    let energy = 0;
    let noise = 0;
    let pollution = 0;
    let powerKw = 0;
    let heat = 0;
    let insulation = 0;
    let defense = 0;
    let threatDelta = 0;
    let bondRate = 0;
    let traumaHeal = 0;
    let skillXpRate = 0;
    let craftSpeedBonus = 0;
    let storageCap = 0;
    let intelClueRate = 0;
    let raidDelay = 0;
    let turretSalvo = 0;
    let workHazardChance = 0;

    const addResource = (resId, delta) => {
        if (!delta) return;
        const next = round2((resources[resId] || 0) + delta);
        if (Math.abs(next) < 1e-6) delete resources[resId];
        else resources[resId] = next;
    };

    for (const atom of allAtoms) {
        switch (atom.id) {
            case 'produce_daily':
                addResource(atom.resource, round2(atom.amount * activeScale));
                break;
            case 'recipe_convert':
                if (activeScale > 0) {
                    addResource(atom.inputResource, -round2(atom.inputAmount * activeScale));
                    addResource(atom.outputResource, round2(atom.outputAmount * activeScale));
                }
                break;
            case 'storage_cap':
                storageCap += atom.amount;
                break;
            case 'craft_speed_bonus':
                craftSpeedBonus += round2(atom.amount * powerScale);
                break;
            case 'power_gen':
                powerKw += round2(atom.amount * eff);
                break;
            case 'power_draw':
                powerKw -= atom.amount;
                break;
            case 'heat_aura':
                heat += round2(atom.amount * powerScale);
                break;
            case 'insulation':
                insulation += atom.amount;
                break;
            case 'noise_delta':
                // 降噪插件（负值）始终生效；正噪音在停电停机时随 powerScale 衰减
                noise += atom.amount < 0 ? atom.amount : round2(atom.amount * powerScale);
                break;
            case 'pollution_delta':
                pollution += atom.amount < 0 ? atom.amount : round2(atom.amount * powerScale);
                break;
            case 'morale_daily':
                morale += round2(atom.amount * activeScale);
                break;
            case 'stamina_rec':
                stamina += round2(atom.amount * activeScale);
                break;
            case 'energy_rec':
                energy += round2(atom.amount * activeScale);
                break;
            case 'need_satisfy':
                needsSatisfied[atom.need] = round2((needsSatisfied[atom.need] || 0) + atom.amount * activeScale);
                break;
            case 'bond_rate':
                bondRate += round2(atom.amount * activeScale);
                break;
            case 'trauma_heal':
                traumaHeal += round2(atom.amount * activeScale);
                break;
            case 'skill_xp_rate':
                skillXpRate += round2(atom.amount * powerScale);
                break;
            case 'camp_defense':
                defense += round2(atom.amount * (totalPowerDraw > 0 ? powerScale : 1));
                break;
            case 'intel_clue_rate':
                intelClueRate += round2(atom.amount * powerScale);
                break;
            case 'raid_delay':
                raidDelay += atom.amount;
                break;
            case 'turret_salvo':
                turretSalvo += round2(atom.amount * powerScale);
                break;
            case 'battle_card_inject':
                battleCards.push({
                    cardId: atom.cardId || `card_${fnv1aShortHash(atom.cardName)}`,
                    cardName: atom.cardName,
                    copies: atom.copies || 1,
                    effectText: atom.effectText || '',
                });
                break;
            case 'combat_stat_buff':
                combatBuffs[atom.stat] = (combatBuffs[atom.stat] || 0) + atom.amount;
                break;
            case 'upkeep_daily': {
                const costAmt = round2(atom.amount * upkeepScale);
                upkeep[atom.resource] = round2((upkeep[atom.resource] || 0) + costAmt);
                addResource(atom.resource, -costAmt);
                break;
            }
            case 'attract_threat':
                threatDelta += round2(atom.amount * powerScale);
                break;
            case 'work_hazard_chance':
                workHazardChance += atom.amount;
                break;
            default:
                break;
        }
    }

    // 正噪音超过 0 时同步转化为外界威胁增量（隔音插件压到 <= 0 则消除噪音威胁）
    const effectiveNoise = round2(noise);
    if (effectiveNoise > 0) {
        threatDelta = round2(threatDelta + effectiveNoise * 0.25);
    }

    return {
        powered: Boolean(powered),
        powerScale: round2(powerScale),
        workersEff: round2(eff),
        resources,
        upkeep,
        morale: round2(morale),
        stamina: round2(stamina),
        energy: round2(energy),
        noise: effectiveNoise,
        pollution: round2(pollution),
        powerKw: round2(powerKw),
        heat: round2(heat),
        insulation: round2(insulation),
        defense: round2(defense),
        threatDelta: round2(threatDelta),
        needsSatisfied,
        bondRate: round2(bondRate),
        traumaHeal: round2(traumaHeal),
        skillXpRate: round2(skillXpRate),
        craftSpeedBonus: round2(craftSpeedBonus),
        storageCap: round2(storageCap),
        intelClueRate: round2(intelClueRate),
        raidDelay: round2(raidDelay),
        turretSalvo: round2(turretSalvo),
        battleCards,
        combatBuffs,
        workHazardChance: clamp(round2(workHazardChance), 0, 50),
    };
}

// =========================================================================
// 跨局个人废土图鉴库导入导出（导入时一律强制重过点数天平防篡改）
// =========================================================================

export function serializeCustomLibraryExport(blueprints) {
    const list = (Array.isArray(blueprints) ? blueprints : [])
        .filter((bp) => bp && typeof bp === 'object' && bp.id && bp.name)
        .map((bp) => JSON.parse(JSON.stringify(bp)));

    return JSON.stringify({
        format: 'igs-survival-custom-library',
        version: 1,
        count: list.length,
        blueprints: list,
    }, null, 2);
}

export function importCustomLibraryPayload(json, { era = 4, capStrategy = 'lock' } = {}) {
    let parsed = null;
    if (typeof json === 'string') {
        try {
            parsed = JSON.parse(json);
        } catch {
            return { ok: false, error: 'invalid_json', blueprints: [], rejected: [], warnings: ['json_parse_failed'] };
        }
    } else if (json && typeof json === 'object') {
        parsed = json;
    }

    if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'invalid_payload', blueprints: [], rejected: [], warnings: ['payload_must_be_object'] };
    }

    const rawList = Array.isArray(parsed.blueprints)
        ? parsed.blueprints
        : (Array.isArray(parsed) ? parsed : null);
    if (!rawList) {
        return { ok: false, error: 'missing_blueprints_array', blueprints: [], rejected: [], warnings: ['missing_blueprints_array'] };
    }

    const blueprints = [];
    const rejected = [];
    const warnings = [];
    const existingIds = [];

    for (let i = 0; i < rawList.length; i += 1) {
        const item = rawList[i];
        const res = compileCustomBlueprint(item, { era, existingIds, capStrategy });
        if (res.ok && res.blueprint) {
            blueprints.push(res.blueprint);
            existingIds.push(res.blueprint.id);
            if (res.warnings.length) {
                warnings.push(...res.warnings.map((w) => `${res.blueprint.id}:${w}`));
            }
        } else {
            rejected.push({ index: i, error: res.error || 'compile_failed' });
        }
    }

    return {
        ok: true,
        blueprints,
        rejected,
        warnings,
    };
}
