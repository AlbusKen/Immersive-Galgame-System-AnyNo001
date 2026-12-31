// 幸存者玩法专精的单一规则源。只读取职业模板，不写入角色或存档。
import { DEFAULT_PROTAGONIST_PROFILE, getOccupationProfileTemplate, STARTER_OCCUPATION_IDS } from './protagonist-profile.js';

const known = new Map();
for (const profile of [...STARTER_OCCUPATION_IDS.map(getOccupationProfileTemplate), DEFAULT_PROTAGONIST_PROFILE]) {
    for (const spec of profile.specialties) {
        known.set(spec.id, spec);
        known.set(spec.name, spec);
    }
}

function normalizeSpecialty(raw) {
    const id = String(raw?.id || '').trim();
    const name = String(typeof raw === 'string' ? raw : raw?.name || '').trim();
    const template = known.get(id) || known.get(name);
    const tags = Array.isArray(raw?.tags) && raw.tags.length ? raw.tags : template?.tags || [];
    return {
        id: id || template?.id || name,
        name: name === template?.id ? template.name : name || template?.name || id,
        category: String(raw?.category || template?.category || '').trim().toLowerCase(),
        tags: tags.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean),
        bonusLabel: String(raw?.bonusLabel || template?.bonusLabel || '').trim(),
    };
}

// 与人际关系面板的职业关键字和优先级一致；未知职业不套用主角保底擅长。
function roleTemplate(s) {
    const role = s.roleTitle || s.occupation || s.role || s.occupationLabel || '';
    const direct = getOccupationProfileTemplate(role);
    if (direct !== DEFAULT_PROTAGONIST_PROFILE) return direct;
    const text = `${role} ${s.bio || ''}`.trim();
    if (/医|药|诊|护|卫生/.test(text)) return getOccupationProfileTemplate('战地医护');
    if (/工兵|机械|机修|修理|电工|焊工|工程|铁匠|兵工|军|警/.test(text)) return getOccupationProfileTemplate('退役工兵');
    if (/斥候|侦察|猎|狙|哨|向导|拾荒客/.test(text)) return getOccupationProfileTemplate('荒原斥候');
    if (/木工|泥瓦|木匠|工匠|建筑|农|厨|后勤/.test(text)) return getOccupationProfileTemplate('拾荒木工');
    return null;
}

export function resolveSurvivorSpecialties(survivor) {
    if (!survivor || typeof survivor !== 'object') return [];
    if (Array.isArray(survivor.specialties) && survivor.specialties.length) {
        const explicit = survivor.specialties.map(normalizeSpecialty).filter((sp) => sp.name);
        if (explicit.length) return explicit;
    }
    const template = roleTemplate(survivor);
    if (template?.specialties) return template.specialties.map(normalizeSpecialty);
    if (!Array.isArray(survivor.skills)) return [];
    return survivor.skills.map((s) => known.get(s?.name || s)).filter(Boolean).map(normalizeSpecialty);
}

function matches(spec, keys) {
    return keys.includes(spec.category) || spec.tags.some((tag) => keys.includes(tag));
}

const construction = { keys: ['build', 'construction', 'repair'], mult: 1.2 };
const medical = { keys: ['medical', 'heal', 'medicine'], mult: 1.25 };
const defense = { keys: ['defense', 'wall'], mult: 1.15 };
const industry = { keys: ['salvage', 'scrap', 'wood', 'engineering', 'maintenance'], mult: 1.2 };

export function getBuildingSpecialtyBonus(survivor, buildingDef, { isConstruction = false } = {}) {
    const effects = buildingDef?.effects || buildingDef?.levels?.[0]?.effects || {};
    const produce = effects.produce || buildingDef?.produce || {};
    let rule;
    if (isConstruction) rule = construction;
    else if (buildingDef?.category === 'medical' || effects.heal > 0 || produce.heal > 0) rule = medical;
    else if (defense.keys.includes(buildingDef?.category)) rule = defense;
    else if (['salvage_shed', 'workshop'].includes(buildingDef?.id) || produce.scrap > 0 || produce.wood > 0) rule = industry;
    const spec = rule && resolveSurvivorSpecialties(survivor).find((sp) => matches(sp, rule.keys));
    if (!spec) return { mult: 1, matchedName: '', bonusLabel: '' };
    return { mult: rule.mult, matchedName: spec.name, bonusLabel: `${spec.name} +${Math.round((rule.mult - 1) * 100)}%` };
}

const checks = [
    { keys: ['social', 'recruit'], checks: ['cha', 'social', 'recruit'] },
    { keys: ['stealth', 'breakout'], checks: ['dex', 'stealth', 'breakout'] },
    { keys: ['exploration', 'recon'], checks: ['wis', 'recon', 'exploration'] },
    { keys: ['engineering', 'salvage', 'construction', 'build'], checks: ['str', 'int', 'repair', 'build'] },
    { keys: medical.keys, checks: ['int', 'wis', 'medical'] },
];

export function getSkillCheckSpecialtyBonus(survivorOrParty, { stat, tags = [], context = '' } = {}) {
    const party = Array.isArray(survivorOrParty) ? survivorOrParty : [survivorOrParty];
    const inputs = [stat, context, ...(Array.isArray(tags) ? tags : [])].map((v) => String(v || '').trim().toLowerCase());
    const rules = checks.filter((rule) => rule.checks.some((key) => inputs.includes(key)));
    let best = { bonus: 0, matchedName: '', actorName: '' };
    for (const survivor of party) {
        for (const spec of resolveSurvivorSpecialties(survivor)) {
            const actorName = survivor.name || survivor.id || '';
            if (rules.some((rule) => matches(spec, rule.keys))) return { bonus: 2, matchedName: spec.name, actorName };
            if (!best.bonus && spec.id === 'spec_wasteland_grit') best = { bonus: 1, matchedName: spec.name, actorName };
        }
    }
    return best;
}

export function getExpeditionPartySpecialtyBonuses(partySurvivors = []) {
    const specs = partySurvivors.flatMap(resolveSurvivorSpecialties);
    const scout = specs.find((sp) => matches(sp, ['recon']));
    const salvager = specs.find((sp) => matches(sp, ['salvage', 'scrap']));
    const medic = specs.find((sp) => matches(sp, ['triage']));
    return {
        survivorChanceMult: scout ? 1.2 : 1,
        clueProgressMult: scout ? 1.2 : 1,
        scavengeResMults: { scrap: salvager ? 1.2 : 1, wood: salvager ? 1.15 : 1, medicine: 1, food: 1 },
        medicalTriageLevel: medic ? 1 : 0,
        labels: [
            scout && `${scout.name}（遇人与线索 +20%）`,
            salvager && `${salvager.name}（废铁 +20%、木材 +15%）`,
            medic && `${medic.name}（伤势减轻）`,
        ].filter(Boolean),
    };
}

export function specialtySurvivorChance(base, bonuses) {
    return bonuses.survivorChanceMult > 1 ? Math.min(0.85, base * bonuses.survivorChanceMult) : base;
}

export function specialtyScavengeAmount(amount, resource, bonuses) {
    const mult = bonuses.scavengeResMults[resource];
    return amount > 0 && mult > 1 ? Math.ceil(amount * mult) : amount;
}

export function specialtyInjuryAmount(amount, bonuses) {
    return bonuses.medicalTriageLevel ? Math.ceil(amount / 2) : amount;
}

// 每次遭遇只处理一处新伤；不动既有伤势或阵亡结论。
export function triageExpeditionWound(wound) {
    if (wound?.severity === 'heavy' || /重伤|重创|重度/.test(wound?.label || wound)) {
        return { label: '轻度负伤（已急救）', severity: 'light' };
    }
    return null;
}

// 只让头号擅长触发原有战场效果；同类训练不叠乘。六维以 10 为基准，感知用 WIS。
export function allyTacticalPassives(survivor, abilities = survivor?.abilities || {}, specialties = resolveSurvivorSpecialties(survivor)) {
    const trained = (...keys) => specialties.some((spec) => matches(spec, keys));
    const text = [survivor?.roleTitle, survivor?.occupation, ...specialties.map((s) => s.name)].join(' ');
    const medic = trained('medical', 'heal', 'medicine') || /医|急救|护理/.test(text);
    const gunner = trained('firearm', 'firearms', 'shooting', 'military') || /工兵|军|枪|射击|狙击|警察/.test(text);
    const bomber = trained('throw', 'explosives', 'demolition') || /爆破|投掷|工兵/.test(text);
    const defender = trained('engineering', 'defense', 'construction', 'maintenance') || /护卫|守卫|防御/.test(text);
    const fighter = trained('melee', 'survival', 'combat') || /格斗|近战/.test(text);
    const bonus = (key) => Math.max(0, Math.min(10, (Number(abilities[key]) || 10) - 10));
    const { str, dex, con, int, wis, cha } = Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((key) => [key, bonus(key)]));
    const mult = (percent) => 1 + Math.min(50, percent) / 100;
    return {
        basicAttackMult: mult(2 * str + dex + (fighter ? 10 : 0)),
        defendMult: mult(2 * con + dex + cha + (defender ? 15 : 0)),
        firearmMult: mult(2 * dex + wis + (gunner ? 12 : 0)),
        throwMult: mult(str + 2 * dex + (bomber ? 18 : 0)),
        healMult: mult(2 * wis + int + (medic ? 35 : 0)),
        ammoSaveChance: gunner ? Math.min(40, 25 + dex + wis) / 100 : 0,
    };
}

export function buildAllySpecialtyCombatPassive(survivor, tacticalPassives = allyTacticalPassives(survivor)) {
    const [first] = resolveSurvivorSpecialties(survivor);
    if (!first) return null;
    const passive = { id: 'ally_specialty', name: first.name, trigger: 'battle-start', tacticalPassives };
    if (matches(first, ['engineering', 'defense', 'construction', 'maintenance'])) {
        return { ...passive, effects: [{ op: 'block', amount: 5, target: 'all-allies' }] };
    }
    if (matches(first, ['medical', 'craft'])) {
        return { ...passive, trigger: 'turn-end', effects: [{ op: 'heal', amount: 4, target: 'ally' }] };
    }
    if (matches(first, ['exploration', 'stealth'])) {
        return { ...passive, effects: [{ op: 'status', status: 'vulnerable', stacks: 1, target: 'all-enemies' }] };
    }
    if (matches(first, ['scavenge', 'salvage', 'social', 'survival'])) {
        return { ...passive, effects: [{ op: 'status', status: 'strength', stacks: 1, target: 'self' }] };
    }
    return { ...passive, effects: [] };
}
