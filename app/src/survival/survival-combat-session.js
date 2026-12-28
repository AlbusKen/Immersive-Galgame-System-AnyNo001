// 生存版真实 IGS 卡牌战斗引擎会话适配器：
// 把主角参与的远征遇敌 / 营地迎战 / 危机平息直接接入 IGS 真实卡牌战斗引擎（combat/engine.js）
// 与真实 AAA 战斗前端（visual/igs-ui/combat-panel.js），战后仅生成标准 v1 combat-report op 落入 draftsStore（严禁物理写楼）。

import { applyAction, createBattle, legalActions, seedFor } from '../combat/engine.js';
import { enemyArtKeyFor } from '../combat/enemy-art.js';
import { chooseAllyPlay, pickCards } from '../combat/policy.js';
import { injuryLevel, reportIdFor } from '../combat/report.js';
import { COMBAT_RULES } from '../combat/rules.js';
import { createAttributePolicy } from '../combat/attribute-policy.js';
import { characterCombatStats, deckCardLoadout } from '../combat/session.js';
import { keptInnateKinds } from '../combat/traits.js';
import { equippedGear } from '../combat/gear-slots.js';
import { chooseCard, emptyPick, flipCard, flipView, hasCardChoices, lootOf, pickCardChoice, pickPurgeChoice, pickUpgradeChoice, rerollPick } from '../combat/flip.js';
import { SURVIVAL_COMBAT_TAG_HASH } from '../combat/ledger.js';
import { SURVIVAL_POINTS_ECONOMY } from '../combat/points.js';
import { hash32 } from '../combat/random.js';
import { STATUSES } from '../combat/schema.js';
import { buildSurvivalCombatLedgerEntries, buildSurvivalFlipContext, computeSurvivalVictorySpoils } from './survival-combat-rewards.js';
import { mergeUnifiedTacticalBag } from './camp-arsenal.js';
import { buildAllyBondPassive, buildSurvivorSkillCharacter, deriveDefaultAbilities } from './survivor-engine.js';
import { buildAllySpecialtyCombatPassive } from './specialty-bonuses.js';

const AUTO_STEP_LIMIT = 400;
const SKIP_AUTO_STEP_LIMIT = 800;

const VALID_ENGINE_STATUSES = new Set(STATUSES);
const BRIDGE_STATUS_ALIAS = Object.freeze({
    bleed: 'poison',
    burn: 'poison',
    shock: 'vulnerable',
    stun: 'weak',
});
const VALID_BRIDGE_CARD_TYPES = new Set(['attack', 'skill', 'power']);
const VALID_OFFENSE_TARGETS = new Set(['enemy', 'all-enemies', 'random-enemy']);
const VALID_SUPPORT_TARGETS = new Set(['self', 'ally', 'all-allies']);

function normalizeBridgeEffect(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const op = String(raw.op || '').trim();
    if (op === 'damage') {
        const amount = Math.max(1, Math.min(99, Math.round(Number(raw.amount) || 0)));
        if (!(amount > 0)) return null;
        const target = VALID_OFFENSE_TARGETS.has(raw.target) ? raw.target : 'enemy';
        const hits = Number.isInteger(Number(raw.hits)) && Number(raw.hits) > 1 ? Math.min(5, Number(raw.hits)) : undefined;
        return { op: 'damage', amount, target, ...(hits ? { hits } : {}) };
    }
    if (op === 'block' || op === 'heal') {
        const cap = op === 'heal' ? 60 : 99;
        const amount = Math.max(1, Math.min(cap, Math.round(Number(raw.amount) || 0)));
        if (!(amount > 0)) return null;
        const target = VALID_SUPPORT_TARGETS.has(raw.target) ? raw.target : 'self';
        return { op, amount, target };
    }
    if (op === 'draw') {
        const amount = Math.max(1, Math.min(5, Math.round(Number(raw.amount) || 0)));
        return amount > 0 ? { op: 'draw', amount } : null;
    }
    if (op === 'energy') {
        const amount = Math.max(1, Math.min(3, Math.round(Number(raw.amount) || 0)));
        return amount > 0 ? { op: 'energy', amount } : null;
    }
    if (op === 'status') {
        const rawStatus = String(raw.status || '').trim().toLowerCase();
        const status = VALID_ENGINE_STATUSES.has(rawStatus) ? rawStatus : BRIDGE_STATUS_ALIAS[rawStatus];
        if (!status) return null;
        const stacks = Math.max(1, Math.min(10, Math.round(Number(raw.stacks) || 1)));
        const target = (VALID_OFFENSE_TARGETS.has(raw.target) || VALID_SUPPORT_TARGETS.has(raw.target))
            ? raw.target
            : (['strength', 'dexterity', 'regen', 'thorns', 'intangible', 'artifact', 'endure'].includes(status) ? 'self' : 'enemy');
        return { op: 'status', status, stacks, target };
    }
    return null;
}

function normalizeBridgeCard(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    const rawId = String(raw.id || raw.cardId || '').trim();
    if (!rawId) return null;
    const id = rawId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
    if (!id) return null;
    const name = String(raw.name || raw.cardName || id).trim().slice(0, 20) || `战术牌${idx + 1}`;
    const type = VALID_BRIDGE_CARD_TYPES.has(raw.type) ? raw.type : 'skill';
    const costNum = Number(raw.cost);
    const cost = Number.isInteger(costNum) && costNum >= 0 && costNum <= 3 ? costNum : 1;
    const rarity = ['basic', 'common', 'uncommon', 'rare', 'epic', 'mythic'].includes(raw.rarity) ? raw.rarity : 'uncommon';
    const rawEffects = Array.isArray(raw.effects) ? raw.effects : [];
    const normalizedEffects = rawEffects.map(normalizeBridgeEffect).filter(Boolean);
    // 空效果占位卡：若无合法效果则跳过，避免无意义死牌进入战斗引擎
    if (!normalizedEffects.length) return null;
    const copies = Math.max(1, Math.min(3, Math.floor(Number(raw.copies) || 1)));
    return {
        card: {
            id,
            name,
            type,
            cost,
            rarity,
            effects: normalizedEffects,
        },
        copies,
    };
}

function resolveAutoPendingChoice(battle) {
    const pending = battle?.pending;
    if (!pending) return null;
    const options = Array.isArray(pending.options) ? pending.options : [];
    const count = Number.isInteger(pending.count) && pending.count > 0 ? pending.count : 1;
    if (options.length >= count) {
        const mode = pending.kind === 'discard' || pending.kind === 'exhaust' ? 'discard' : 'keep';
        let picked = null;
        try {
            const autoPicked = pickCards(battle, options, count, mode);
            if (
                Array.isArray(autoPicked)
                && autoPicked.length === count
                && new Set(autoPicked).size === count
                && autoPicked.every((inst) => options.includes(inst))
            ) {
                picked = autoPicked;
            }
        } catch {
            picked = null;
        }
        return { type: 'choose', insts: picked || options.slice(0, count) };
    }
    return legalActions(battle).find((action) => action?.type === 'choose') || null;
}

function chooseAutoSupportAction(battle) {
    const legal = legalActions(battle);
    const awakenAct = legal.find((a) => a?.type === 'awaken');
    if (awakenAct) return awakenAct;
    const skillActs = legal.filter((a) => a?.type === 'hero-skill');
    if (!skillActs.length) return null;
    if (skillActs.length === 1 || !skillActs[0].targetId) return skillActs[0];
    const units = battle?.units || {};
    const firstTarget = units[skillActs[0].targetId];
    if (firstTarget?.side === 'enemy') {
        return skillActs.slice().sort((a, b) => {
            const ua = units[a.targetId];
            const ub = units[b.targetId];
            return ((Number(ua?.hp) || 0) + (Number(ua?.block) || 0)) - ((Number(ub?.hp) || 0) + (Number(ub?.block) || 0));
        })[0];
    }
    if (firstTarget?.side === 'ally') {
        return skillActs.slice().sort((a, b) => {
            const ua = units[a.targetId];
            const ub = units[b.targetId];
            const ra = (Number(ua?.hp) || 0) / Math.max(1, Number(ua?.maxHp) || 1);
            const rb = (Number(ub?.hp) || 0) / Math.max(1, Number(ub?.maxHp) || 1);
            return ra - rb;
        })[0];
    }
    return skillActs[0];
}

function isAllyClearlyDisadvantaged(battle) {
    const units = Object.values(battle?.units || {});
    const allies = units.filter((u) => u && u.side === 'ally');
    const enemies = units.filter((u) => u && u.side === 'enemy');
    const livingAllies = allies.filter((u) => u.alive && (Number(u.hp) || 0) > 0);
    const livingEnemies = enemies.filter((u) => u.alive && (Number(u.hp) || 0) > 0);
    if (!livingEnemies.length) return false;
    if (!livingAllies.length) return true;
    const hero = battle?.units?.[battle.controlledId];
    if (hero && !hero.alive) return true;
    const allyHp = livingAllies.reduce((sum, u) => sum + Math.max(0, Number(u.hp) || 0), 0);
    const allyMaxHp = Math.max(1, allies.reduce((sum, u) => sum + Math.max(1, Number(u.maxHp) || 1), 0));
    const enemyHp = livingEnemies.reduce((sum, u) => sum + Math.max(0, Number(u.hp) || 0), 0);
    const enemyMaxHp = Math.max(1, enemies.reduce((sum, u) => sum + Math.max(1, Number(u.maxHp) || 1), 0));
    const allyRatio = allyHp / allyMaxHp;
    const enemyRatio = enemyHp / enemyMaxHp;
    return allyRatio < 0.35 && allyRatio + 0.2 < enemyRatio;
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function safeUnitId(raw, fallback = 'unit') {
    const cleaned = String(raw || '').replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
    return (cleaned || fallback).slice(0, 48);
}

// 按主角出身/职业构筑废土风味起始卡组 + 英雄技 + 觉醒（全部严格符合 combat/engine.js 规则）
function buildProtagonistKit(protagonist = null, abilities = {}) {
    const occText = `${protagonist?.occupation || ''} ${protagonist?.roleTitle || ''} ${protagonist?.trait || ''}`;
    const str = Number(abilities.str) || 10;
    const dex = Number(abilities.dex) || 10;
    const con = Number(abilities.con) || 10;
    const int = Number(abilities.int) || 10;
    const wis = Number(abilities.wis) || 10;

    const strBonus = Math.max(0, Math.round((str - 10) * 0.5));
    const dexBonus = Math.max(0, Math.round((dex - 10) * 0.5));
    const conBonus = Math.max(0, Math.round((con - 10) * 0.5));
    const intBonus = Math.max(0, Math.round((int - 10) * 0.5));
    const wisBonus = Math.max(0, Math.round((wis - 10) * 0.5));

    const commonCards = {
        surv_strike: {
            id: 'surv_strike',
            name: '精准点射',
            type: 'attack',
            cost: 1,
            rarity: 'basic',
            effects: [{ op: 'damage', amount: 7 + strBonus, target: 'enemy' }],
        },
        surv_guard: {
            id: 'surv_guard',
            name: '掩体躲避',
            type: 'skill',
            cost: 1,
            rarity: 'basic',
            effects: [{ op: 'block', amount: 6 + conBonus, target: 'self' }],
        },
        surv_brace: {
            id: 'surv_brace',
            name: '战术换弹',
            type: 'skill',
            cost: 1,
            rarity: 'common',
            effects: [
                { op: 'block', amount: 5 + dexBonus, target: 'self' },
                { op: 'draw', amount: 1 },
            ],
        },
    };

    if (/工兵|军人|兵|护卫|警|武/.test(occText)) {
        const catalog = {
            ...commonCards,
            surv_burst: {
                id: 'surv_burst',
                name: '压制连射',
                type: 'attack',
                cost: 1,
                rarity: 'common',
                effects: [{ op: 'damage', amount: 4 + Math.floor(strBonus / 2), hits: 2, target: 'enemy' }],
            },
            surv_frag: {
                id: 'surv_frag',
                name: '破片手雷',
                type: 'attack',
                cost: 2,
                rarity: 'uncommon',
                effects: [
                    { op: 'damage', amount: 10 + strBonus, target: 'all-enemies' },
                    { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' },
                ],
            },
            surv_fortify: {
                id: 'surv_fortify',
                name: '沙袋工事',
                type: 'skill',
                cost: 1,
                rarity: 'uncommon',
                effects: [
                    { op: 'block', amount: 9 + conBonus, target: 'self' },
                    { op: 'status', status: 'thorns', stacks: 2, target: 'self' },
                ],
            },
            surv_adrenaline: {
                id: 'surv_adrenaline',
                name: '肾上腺素',
                type: 'power',
                cost: 1,
                rarity: 'rare',
                effects: [
                    { op: 'status', status: 'strength', stacks: 2, target: 'self' },
                    { op: 'draw', amount: 1 },
                ],
            },
        };
        return {
            primaryAbility: 'str',
            className: protagonist?.occupation || '退役工兵',
            catalog,
            deck: [
                'surv_strike', 'surv_strike', 'surv_strike',
                'surv_guard', 'surv_guard', 'surv_guard',
                'surv_burst', 'surv_burst', 'surv_brace',
                'surv_frag', 'surv_fortify', 'surv_adrenaline',
            ],
            heroSkill: {
                id: 'hero_fire_calib',
                name: '火力校准',
                effects: [
                    { op: 'damage', amount: 5 + strBonus, target: 'enemy' },
                    { op: 'status', status: 'vulnerable', stacks: 1, target: 'enemy' },
                ],
            },
            passives: [
                {
                    id: 'occ_sapper_grit',
                    name: '老兵戒备',
                    trigger: 'battle-start',
                    effects: [{ op: 'status', status: 'strength', stacks: 1, target: 'self' }],
                },
            ],
            awaken: { type: 'rage', line: '火力全开——一个也别想冲过防线！' },
        };
    }

    if (/医|护|药|诊/.test(occText)) {
        const catalog = {
            ...commonCards,
            surv_sedative: {
                id: 'surv_sedative',
                name: '麻醉飞针',
                type: 'attack',
                cost: 1,
                rarity: 'common',
                effects: [
                    { op: 'damage', amount: 6 + intBonus, target: 'enemy' },
                    { op: 'status', status: 'weak', stacks: 2, target: 'enemy' },
                ],
            },
            surv_toxin: {
                id: 'surv_toxin',
                name: '腐蚀药剂',
                type: 'attack',
                cost: 1,
                rarity: 'uncommon',
                effects: [
                    { op: 'damage', amount: 5, target: 'all-enemies' },
                    { op: 'status', status: 'poison', stacks: 4 + intBonus, target: 'all-enemies' },
                ],
            },
            surv_triage: {
                id: 'surv_triage',
                name: '战地止血',
                type: 'skill',
                cost: 1,
                rarity: 'uncommon',
                effects: [
                    { op: 'heal', amount: 8 + wisBonus, target: 'ally' },
                    { op: 'block', amount: 6 + wisBonus, target: 'ally' },
                ],
            },
            surv_stim: {
                id: 'surv_stim',
                name: '强心注射',
                type: 'skill',
                cost: 0,
                rarity: 'rare',
                effects: [
                    { op: 'energy', amount: 1 },
                    { op: 'draw', amount: 2 },
                    { op: 'exhaust-self' },
                ],
            },
        };
        return {
            primaryAbility: 'wis',
            className: protagonist?.occupation || '战地医护',
            catalog,
            deck: [
                'surv_strike', 'surv_strike', 'surv_strike',
                'surv_guard', 'surv_guard', 'surv_guard',
                'surv_sedative', 'surv_sedative', 'surv_brace',
                'surv_toxin', 'surv_triage', 'surv_stim',
            ],
            heroSkill: {
                id: 'hero_field_mend',
                name: '应急急救',
                effects: [
                    { op: 'heal', amount: 6 + wisBonus, target: 'ally' },
                    { op: 'block', amount: 4, target: 'ally' },
                ],
            },
            passives: [
                {
                    id: 'occ_medic_calm',
                    name: '冷静分诊',
                    trigger: 'turn-end',
                    effects: [{ op: 'heal', amount: 2, target: 'self' }],
                },
            ],
            awaken: { type: 'guard', line: '只要我还站着，谁也别想倒在这里！' },
        };
    }

    if (/斥候|猎|侦|狙|盗|刺/.test(occText)) {
        const catalog = {
            ...commonCards,
            surv_quick: {
                id: 'surv_quick',
                name: '快手补刀',
                type: 'attack',
                cost: 0,
                rarity: 'common',
                effects: [{ op: 'damage', amount: 5 + dexBonus, target: 'enemy' }],
            },
            surv_snipe: {
                id: 'surv_snipe',
                name: '弱点狙击',
                type: 'attack',
                cost: 2,
                rarity: 'uncommon',
                effects: [
                    { op: 'damage', amount: 15 + dexBonus, target: 'enemy' },
                    { op: 'status', status: 'vulnerable', stacks: 2, target: 'enemy' },
                ],
            },
            surv_dart: {
                id: 'surv_dart',
                name: '淬毒短弩',
                type: 'attack',
                cost: 1,
                rarity: 'common',
                effects: [
                    { op: 'damage', amount: 5, target: 'enemy' },
                    { op: 'status', status: 'poison', stacks: 4 + dexBonus, target: 'enemy' },
                ],
            },
            surv_smoke: {
                id: 'surv_smoke',
                name: '烟雾撤步',
                type: 'skill',
                cost: 1,
                rarity: 'rare',
                effects: [
                    { op: 'block', amount: 8 + dexBonus, target: 'self' },
                    { op: 'draw', amount: 2 },
                ],
            },
        };
        return {
            primaryAbility: 'dex',
            className: protagonist?.occupation || '荒原斥候',
            catalog,
            deck: [
                'surv_strike', 'surv_strike', 'surv_strike',
                'surv_guard', 'surv_guard', 'surv_guard',
                'surv_quick', 'surv_quick', 'surv_dart',
                'surv_brace', 'surv_snipe', 'surv_smoke',
            ],
            heroSkill: {
                id: 'hero_eagle_mark',
                name: '破绽标记',
                effects: [
                    { op: 'status', status: 'vulnerable', stacks: 2, target: 'enemy' },
                    { op: 'draw', amount: 1 },
                ],
            },
            passives: [
                {
                    id: 'occ_scout_reflex',
                    name: '荒原警觉',
                    trigger: 'battle-start',
                    effects: [{ op: 'status', status: 'dexterity', stacks: 1, target: 'self' }],
                },
            ],
            awaken: { type: 'limit', line: '破绽已经暴露——一击终结！' },
        };
    }

    // 默认（拾荒木工 / 通用求生者）：均衡攻守 + 燃烧瓶 + 撬棍重击
    const catalog = {
        ...commonCards,
        surv_crowbar: {
            id: 'surv_crowbar',
            name: '撬棍破甲',
            type: 'attack',
            cost: 2,
            rarity: 'common',
            effects: [
                { op: 'damage', amount: 13 + strBonus, target: 'enemy' },
                { op: 'status', status: 'vulnerable', stacks: 2, target: 'enemy' },
            ],
        },
        surv_nailgun: {
            id: 'surv_nailgun',
            name: '钉枪连发',
            type: 'attack',
            cost: 1,
            rarity: 'common',
            effects: [{ op: 'damage', amount: 4 + Math.floor(dexBonus / 2), hits: 2, target: 'enemy' }],
        },
        surv_molotov: {
            id: 'surv_molotov',
            name: '简易燃烧瓶',
            type: 'attack',
            cost: 1,
            rarity: 'uncommon',
            effects: [
                { op: 'damage', amount: 6 + intBonus, target: 'all-enemies' },
                { op: 'status', status: 'poison', stacks: 3, target: 'all-enemies' },
            ],
        },
        surv_barricade: {
            id: 'surv_barricade',
            name: '铁板加固',
            type: 'skill',
            cost: 1,
            rarity: 'uncommon',
            effects: [
                { op: 'block', amount: 9 + conBonus, target: 'self' },
                { op: 'status', status: 'dexterity', stacks: 1, target: 'self' },
            ],
        },
    };
    return {
        primaryAbility: 'con',
        className: protagonist?.occupation || '废土求生者',
        catalog,
        deck: [
            'surv_strike', 'surv_strike', 'surv_strike',
            'surv_guard', 'surv_guard', 'surv_guard',
            'surv_nailgun', 'surv_brace', 'surv_crowbar',
            'surv_molotov', 'surv_barricade', 'surv_nailgun',
        ],
        heroSkill: {
            id: 'hero_jury_rig',
            name: '临机应变',
            effects: [
                { op: 'block', amount: 5 + conBonus, target: 'self' },
                { op: 'draw', amount: 1 },
            ],
        },
        passives: [
            {
                id: 'occ_survivor_grit',
                name: '废土韧性',
                trigger: 'battle-start',
                effects: [{ op: 'block', amount: 6 + conBonus, target: 'self' }],
            },
        ],
        awaken: { type: 'resolve', line: '绝境求生——绝不倒在这里！' },
    };
}

function buildAllySkillUnit(survivor, index, defenseBonus = 0, kind = 'expedition', maxHpBonus = 0) {
    const built = buildSurvivorSkillCharacter({ ...survivor, status: 'member' });
    const profile = built.ok ? built.profile : null;
    const id = safeUnitId(profile?.id || `ally_${index + 1}`, `ally_${index + 1}`);
    const baseMaxHp = clamp(Number(profile?.base?.hp) || 58, 36, 130);
    const maxHp = clamp(baseMaxHp + Math.max(0, Math.round(Number(maxHpBonus) || 0)), 36, 180);
    const woundPenalty = Math.min(Math.round(maxHp * 0.35), (survivor?.wounds?.length || 0) * 8);
    const hp = Math.max(Math.round(maxHp * 0.45), maxHp - woundPenalty);
    const passives = Array.isArray(profile?.passives) ? profile.passives.map((p) => ({ ...p })) : [];
    const specialty = buildAllySpecialtyCombatPassive(survivor);
    if (specialty) passives.push(specialty);
    if (kind === 'raid' && defenseBonus > 0) {
        passives.push({
            id: `${id}_raid_cover`,
            name: '营地防线掩护',
            trigger: 'battle-start',
            effects: [{ op: 'block', amount: clamp(Math.round(defenseBonus * 0.5), 4, 16), target: 'self' }],
        });
    }
    return {
        survivorId: survivor.id,
        className: profile?.className || survivor.roleTitle || '营地协战者',
        unit: {
            id,
            name: String(survivor.name || survivor.id).slice(0, 20),
            side: 'ally',
            kind: 'skill',
            maxHp,
            hp,
            speed: clamp(Number(profile?.base?.speed) || 95, 55, 160),
            actions: 2,
            skills: profile?.skills?.length
                ? profile.skills
                : [
                    { id: `${id}_atk`, name: '废土突击', intent: 'attack', effects: [{ op: 'damage', amount: 10, target: 'enemy' }] },
                    { id: `${id}_blk`, name: '掩护协防', intent: 'defend', effects: [{ op: 'block', amount: 9, target: 'ally' }] },
                ],
            passives,
        },
    };
}

function buildSingleEnemyUnit({ id, name, hp, baseDmg, speed, tier, isBeast, isBoss }) {
    const atk1 = clamp(Math.round(baseDmg), 4, 32);
    const heavy = clamp(Math.round(baseDmg * 1.45), 6, 44);
    const blk = clamp(Math.round(baseDmg * 0.9), 4, 24);
    const multi = clamp(Math.round(baseDmg * 0.55), 3, 18);

    const skills = isBeast
        ? [
            { id: `${id}_bite`, name: '凶猛撕咬', intent: 'attack', weight: 3, effects: [{ op: 'damage', amount: atk1, target: 'enemy' }] },
            {
                id: `${id}_pounce`,
                name: '疯扑连袭',
                intent: 'attack',
                weight: 2,
                cooldown: 2,
                effects: [
                    { op: 'damage', amount: multi, hits: 2, target: 'enemy' },
                    { op: 'status', status: 'vulnerable', stacks: 1, target: 'enemy' },
                ],
            },
            {
                id: `${id}_venom`,
                name: '腐毒喷吐',
                intent: 'debuff',
                weight: 1,
                cooldown: 2,
                effects: [
                    { op: 'damage', amount: Math.max(3, Math.round(atk1 * 0.6)), target: 'enemy' },
                    { op: 'status', status: 'poison', stacks: 3, target: 'enemy' },
                ],
            },
        ]
        : [
            { id: `${id}_shot`, name: '荒原袭射', intent: 'attack', weight: 3, effects: [{ op: 'damage', amount: atk1, target: 'enemy' }] },
            {
                id: `${id}_heavy`,
                name: isBoss ? '狂暴扫射' : '凶狠重击',
                intent: 'attack',
                weight: 2,
                cooldown: 2,
                effects: isBoss
                    ? [{ op: 'damage', amount: Math.max(5, Math.round(atk1 * 0.85)), target: 'all-enemies' }, { op: 'status', status: 'weak', stacks: 1, target: 'all-enemies' }]
                    : [{ op: 'damage', amount: heavy, target: 'enemy' }],
            },
            {
                id: `${id}_cover`,
                name: '依托掩体',
                intent: 'defend',
                weight: 1,
                cooldown: 1,
                effects: [
                    { op: 'block', amount: blk, target: 'self' },
                    { op: 'status', status: 'strength', stacks: 1, target: 'self' },
                ],
            },
        ];

    return {
        id,
        name: String(name || '废土暴徒').slice(0, 24),
        side: 'enemy',
        kind: 'skill',
        maxHp: clamp(Math.round(hp), 24, 999),
        speed: clamp(Math.round(speed), 50, 150),
        skills,
        passives: isBoss
            ? [{ id: `${id}_boss_guard`, name: '顽固悍匪', trigger: 'battle-start', effects: [{ op: 'block', amount: Math.round(blk * 0.8), target: 'self' }] }]
            : [],
        art: enemyArtKeyFor({ name, tier }),
        ...(tier === 'elite' || tier === 'boss' ? { tier } : {}),
    };
}

const ENEMY_EVENT_SUFFIX_RE = /(?:夜袭|压境|来袭|突袭|围攻|围城|伏击|袭击|劫掠|侵袭|掠夺)+$/g;
const ENEMY_EVENT_VERB_RE = /袭击|夜袭|压境|围攻|突袭|伏击|来袭|围城|劫掠|掠夺(?![者兵手头首匪帮队团客])/;
const ENEMY_RAIDER_GROUP_SUFFIX_RE = /(?:掠夺队|突袭队|夜袭队|武装队|匪队|团伙|帮众|队伍|群|队|伙)$/;

export function normalizeEnemyDisplayName(rawName, threatKind = '') {
    const text = String(rawName || '').trim();
    if (!text) return '废土暴徒';

    if (/腐狼|狼群|野狼/.test(text)) {
        return '灰皮腐狼王';
    }
    if (/尸群|酸液感染者|丧尸|腐尸/.test(text)) {
        return '酸液巨尸';
    }
    const stripped = text.replace(ENEMY_EVENT_SUFFIX_RE, '').trim();
    if (/铁锈帮|掠夺|劫匪|暴徒|匪徒/.test(stripped) || /铁锈帮/.test(text)) {
        const hasEventVerb = ENEMY_EVENT_VERB_RE.test(text);
        const isGroupTitle = ENEMY_RAIDER_GROUP_SUFFIX_RE.test(stripped);
        if (hasEventVerb || isGroupTitle) {
            if (/铁锈帮/.test(text)) {
                if (!/掠夺/.test(text)) {
                    return threatKind === 'boss' ? '锈刀掠夺者头目' : '铁锈帮突击手';
                }
                if (!isGroupTitle) {
                    return '铁锈帮掠夺头目';
                }
            }
            return '锈刀掠夺者头目';
        }
        return text;
    }
    if (/变异兽|畸变犬|猎犬/.test(text)) {
        return '畸变荒原巨犬';
    }
    const cleaned = text.replace(ENEMY_EVENT_SUFFIX_RE, '').trim();
    return cleaned || '废土暴徒';
}

function buildEnemySquad({ enemyName, enemyThreat, kind, allyCount, enemyList }) {
    const threat = clamp(Number(enemyThreat) || 18, 10, 80);
    const partyScale = 1 + Math.min(2, allyCount) * 0.24;
    const rawName = String(enemyName || '废土暴徒').trim() || '废土暴徒';
    const cleanName = normalizeEnemyDisplayName(rawName, kind);
    const isBeast = /犬|狼|鼠|虫|蛛|蛇|兽|尸|怪|变异|丧尸/.test(cleanName) || /犬|狼|鼠|虫|蛛|蛇|兽|尸|怪|变异|丧尸/.test(rawName);
    const tier = threat >= 36 ? 'boss' : (threat >= 24 ? 'elite' : 'normal');

    if (Array.isArray(enemyList) && enemyList.length > 0) {
        return enemyList.slice(0, 3).map((item, idx) => {
            const t = clamp(Number(item?.threat) || threat, 10, 80);
            const itemName = normalizeEnemyDisplayName(item?.name || rawName, kind);
            const itemTier = item?.tier || (t >= 36 ? 'boss' : (t >= 24 ? 'elite' : 'normal'));
            return buildSingleEnemyUnit({
                id: `foe_${idx + 1}`,
                name: itemName,
                hp: Math.round((28 + t * 1.15) * partyScale),
                baseDmg: 5 + t * 0.26,
                speed: 82 + (idx % 2) * 12,
                tier: itemTier,
                isBeast: /犬|狼|鼠|虫|蛛|蛇|兽|尸|怪|变异|丧尸/.test(itemName),
                isBoss: itemTier === 'boss',
            });
        });
    }

    const looksLikeGroup = /队|群|伙|贼|匪|掠夺队|劫掠|武装队/.test(rawName);
    const multiEnemy = (kind === 'raid' && threat >= 25) || looksLikeGroup || threat >= 25;

    if (!multiEnemy) {
        return [
            buildSingleEnemyUnit({
                id: 'foe_1',
                name: cleanName,
                hp: Math.round((34 + threat * 1.45) * partyScale),
                baseDmg: 6 + threat * 0.28,
                speed: 88,
                tier,
                isBeast,
                isBoss: tier === 'boss',
            }),
        ];
    }

    const flankName = isBeast
        ? (/尸|丧尸/.test(cleanName) ? '游荡腐尸' : '畸变潜伏犬')
        : (kind === 'raid' ? '铁锈帮哨兵' : '废土掠夺打手');
    const leaderHp = Math.round((30 + threat * 1.05) * partyScale);
    const flankHp = Math.round((22 + threat * 0.78) * partyScale);

    const foes = [
        buildSingleEnemyUnit({
            id: 'foe_1',
            name: cleanName,
            hp: leaderHp,
            baseDmg: 6 + threat * 0.25,
            speed: 90,
            tier: tier === 'normal' ? 'elite' : tier,
            isBeast,
            isBoss: tier === 'boss',
        }),
        buildSingleEnemyUnit({
            id: 'foe_2',
            name: flankName,
            hp: flankHp,
            baseDmg: 5 + threat * 0.2,
            speed: 102,
            tier: 'normal',
            isBeast,
            isBoss: false,
        }),
    ];

    if (kind === 'raid' && threat >= 32) {
        foes.push(buildSingleEnemyUnit({
            id: 'foe_3',
            name: '废土纵火手',
            hp: Math.round(flankHp * 0.85),
            baseDmg: 5 + threat * 0.18,
            speed: 96,
            tier: 'normal',
            isBeast: false,
            isBoss: false,
        }));
    }

    return foes;
}

export function buildSurvivalCombatSetup({
    kind = 'expedition',
    combatId = `cbt_${Date.now()}`,
    encounterTitle = '',
    enemyName = '废土暴徒',
    enemyThreat = 18,
    enemyList = null,
    defenseBonus = 0,
    campDefense = null,
    battleBuff = null,
    tacticalBag = null,
    tacticalPackage = null,
    combatBridge = null,
    highDanger = false,
    cornerstones = [],
    protagonist = null,
    heroLedgerView = null,
    allies = [],
    medsAvailable = 0,
    canEscape = true,
} = {}) {
    const heroName = String(protagonist?.name || heroLedgerView?.name || '主角').trim() || '主角';
    const abilities = heroLedgerView?.attributes?.scores || protagonist?.abilities || deriveDefaultAbilities(protagonist?.id || 'lead');
    const con = Number(abilities.con) || 10;
    const dex = Number(abilities.dex) || 10;

    const kit = buildProtagonistKit(protagonist, abilities);
    const useLedgerHero = Boolean(
        heroLedgerView
        && heroLedgerView.kind === 'deck-character'
        && Array.isArray(heroLedgerView.deckEntries)
        && heroLedgerView.deckEntries.length > 0,
    );

    // 4. 兵工厂战经载荷单点汇总属性加成（buildCombatBridgePayload.statBonuses 已含 battleBuff 与 forgedGear，严禁双倍叠加）
    const bridgeStats = combatBridge && typeof combatBridge === 'object' && combatBridge.statBonuses && typeof combatBridge.statBonuses === 'object'
        ? combatBridge.statBonuses
        : null;
    const buffHpBonus = Math.max(0, Math.round(Number(battleBuff?.maxHpBonus) || 0));
    const totalHeroHpBonus = bridgeStats
        ? Math.max(0, Math.round(Number(bridgeStats.maxHp) || 0))
        : buffHpBonus;
    const ledgerStats = useLedgerHero ? characterCombatStats(heroLedgerView) : null;
    const baseHeroMaxHp = useLedgerHero
        ? clamp(Math.round(Number(ledgerStats?.hp) || 80), 40, 240)
        : clamp(Math.round(62 + con * 2.4), 60, 120);
    const maxHp = clamp(baseHeroMaxHp + totalHeroHpBonus, 40, 280);
    const woundPenalty = Math.min(Math.round(maxHp * 0.35), (protagonist?.wounds?.length || 0) * 8);
    const hp = Math.max(Math.round(maxHp * 0.45), maxHp - woundPenalty);
    const speed = useLedgerHero
        ? clamp(Math.round(Number(ledgerStats?.speed) || 100), 50, 200)
        : clamp(Math.round(88 + dex * 2.2), 80, 150);

    let heroDeck = kit.deck;
    let heroCatalog = kit.catalog;
    let heroSkill = kit.heroSkill;
    let heroPassives = [...kit.passives];
    let heroAttributePolicy = null;
    let heroEnergy = 3;
    let heroDraw = 5;
    let heroClassName = kit.className;
    let heroLevel = 1;

    if (useLedgerHero) {
        const loadout = deckCardLoadout(heroLedgerView);
        heroDeck = loadout.deck;
        heroCatalog = loadout.catalog;
        const kept = keptInnateKinds(heroLedgerView);
        heroSkill = kept.includes('active') ? (heroLedgerView.profile?.heroSkill || kit.heroSkill) : null;
        heroEnergy = Number(heroLedgerView.profile?.base?.energy) || COMBAT_RULES.energyPerTurn;
        heroDraw = Number(heroLedgerView.profile?.base?.draw) || COMBAT_RULES.drawPerTurn;
        heroClassName = heroLedgerView.className || heroLedgerView.attributes?.className || kit.className;
        heroLevel = Number(heroLedgerView.level) || 1;
        heroAttributePolicy = createAttributePolicy(heroLedgerView);
        const tagSource = (source) => (p) => (p ? { ...p, source } : null);
        const gearPassives = equippedGear(heroLedgerView.gear?.slots || {})
            .map((g) => g?.passive)
            .filter(Boolean)
            .map(tagSource('gear'));
        const traitPassives = (heroLedgerView.traits || [])
            .map((t) => t?.passive)
            .filter(Boolean)
            .map(tagSource('trait'));
        heroPassives = [
            tagSource('class')(heroLedgerView.classProfile?.classPassive),
            tagSource('personal')(kept.includes('passive') ? heroLedgerView.profile?.personalPassive : null),
            ...gearPassives,
            ...traitPassives,
        ].filter(Boolean);
    }

    const cleanDefense = Math.max(0, Number(defenseBonus) || 0);
    const effCampDefense = Math.max(0, Number(campDefense ?? cleanDefense) || 0);
    if (cleanDefense > 0) {
        const bonusBlock = clamp(Math.round(cleanDefense * (kind === 'raid' ? 0.75 : 0.45)), 4, 24);
        heroPassives.push({
            id: 'camp_defense_cover',
            name: kind === 'raid' ? '营地防御工事' : '据点战术护甲',
            trigger: 'battle-start',
            effects: [{ op: 'block', amount: bonusBlock, target: 'self' }],
        });
    }

    // Phase 2 & 4：战前热餐 / 兵工厂首回合能量增益（bridgeStats.startEnergy 已汇总热餐与锻造，不重复叠加）
    const startEnergyBonus = bridgeStats
        ? Math.max(0, Math.round(Number(bridgeStats.startEnergy) || 0))
        : Math.max(0, Math.round(Number(battleBuff?.startEnergy) || 0));
    if (startEnergyBonus > 0) {
        heroPassives.push({
            id: 'camp_hot_meal_energy',
            name: battleBuff?.name || '战备能量补给',
            trigger: 'battle-start',
            effects: [{ op: 'energy', amount: Math.min(3, startEnergyBonus) }],
        });
    }

    // 4. 兵工厂 statBonuses（开场护盾 / 力量 / 敏捷）转 battle-start 被动
    if (bridgeStats) {
        const bridgeStartEffects = [];
        const shieldAmt = Math.max(0, Math.round(Number(bridgeStats.shield) || 0));
        const atkAmt = Math.max(0, Math.round(Number(bridgeStats.atk) || 0));
        const defAmt = Math.max(0, Math.round(Number(bridgeStats.def) || 0));
        if (shieldAmt > 0) bridgeStartEffects.push({ op: 'block', amount: Math.min(99, shieldAmt), target: 'self' });
        if (atkAmt > 0) bridgeStartEffects.push({ op: 'status', status: 'strength', stacks: Math.min(10, atkAmt), target: 'self' });
        if (defAmt > 0) bridgeStartEffects.push({ op: 'status', status: 'dexterity', stacks: Math.min(10, defAmt), target: 'self' });
        if (bridgeStartEffects.length) {
            heroPassives.push({
                id: 'armory_combat_bridge_stats',
                name: '兵工厂军械强化',
                trigger: 'battle-start',
                effects: bridgeStartEffects,
            });
        }
    }

    // 4. 基地防卫自动炮台 / 高压铁幕 / 探照灯齐射（仅 isBaseDefense !== false 时生效，回合末触发）
    if (combatBridge && combatBridge.isBaseDefense !== false && Array.isArray(combatBridge.turretSalvos)) {
        combatBridge.turretSalvos.forEach((salvo, idx) => {
            if (!salvo || typeof salvo !== 'object') return;
            const effects = (Array.isArray(salvo.effects) ? salvo.effects : [])
                .map(normalizeBridgeEffect)
                .filter(Boolean);
            if (!effects.length) return;
            heroPassives.push({
                id: safeUnitId(`turret_salvo_${idx}_${salvo.lotId || salvo.source || 'def'}`, `turret_salvo_${idx}`),
                name: String(salvo.name || '防线炮台齐射').slice(0, 20),
                trigger: 'turn-end',
                effects,
            });
        });
    }

    // Phase 3：废土基石战斗被动
    const csSet = new Set(Array.isArray(cornerstones) ? cornerstones : []);
    if (csSet.has('cs_fortified_draw')) {
        const extraDraw = Math.min(2, Math.floor(effCampDefense / 15));
        if (extraDraw > 0) {
            heroPassives.push({
                id: 'cs_fortified_draw',
                name: '基石·战备工事',
                trigger: 'battle-start',
                effects: [{ op: 'draw', amount: extraDraw }],
            });
        }
    }
    if (csSet.has('cs_veteran_might')) {
        heroPassives.push({
            id: 'cs_veteran_might',
            name: '基石·百战余威',
            trigger: 'battle-start',
            effects: [{ op: 'status', status: 'strength', stacks: 1, target: 'self' }],
        });
    }
    if (csSet.has('cs_field_suture')) {
        heroPassives.push({
            id: 'cs_field_suture',
            name: '基石·战地包扎',
            trigger: 'turn-end',
            effects: [{ op: 'heal', amount: 2, target: 'self' }],
        });
    }
    if (csSet.has('cs_iron_bulwark')) {
        heroPassives.push({
            id: 'cs_iron_bulwark',
            name: '基石·铁壁掩体',
            trigger: 'battle-start',
            effects: [{ op: 'block', amount: 8, target: 'self' }],
        });
    }

    const allyBindings = [];
    const uniqueAllies = (Array.isArray(allies) ? allies : [])
        .filter((s) => s && s.id !== 'lead' && s.status !== 'dead' && s.status !== 'hostile')
        .slice(0, 2);
    for (let i = 0; i < uniqueAllies.length; i += 1) {
        allyBindings.push(buildAllySkillUnit(uniqueAllies[i], i, cleanDefense, kind, buffHpBonus));
        // Phase 6：信任 ≥ 30 同伴为主角提供专属羁绊被动
        const bondPassive = buildAllyBondPassive(uniqueAllies[i]);
        if (bondPassive) heroPassives.push(bondPassive);
    }

    const heroUnit = {
        id: 'hero',
        name: heroName,
        side: 'ally',
        kind: 'deck',
        maxHp,
        hp,
        energy: heroEnergy,
        draw: heroDraw,
        speed,
        deck: [...heroDeck],
        catalog: { ...heroCatalog },
        ...(heroAttributePolicy ? { attributePolicy: heroAttributePolicy } : {}),
        ...(heroSkill ? { heroSkill } : {}),
        passives: [...heroPassives],
    };

    // 4. 兵工厂 / 载具 / 自创战术牌 / 0费反制牌统一归一化（cardId -> id）并注入主角卡组
    if (combatBridge && Array.isArray(combatBridge.allInjectedCards)) {
        combatBridge.allInjectedCards.forEach((rawCard, idx) => {
            const norm = normalizeBridgeCard(rawCard, idx);
            if (!norm) return;
            if (!heroUnit.catalog[norm.card.id]) {
                heroUnit.catalog[norm.card.id] = norm.card;
            }
            for (let c = 0; c < norm.copies; c += 1) {
                heroUnit.deck.push(norm.card.id);
            }
        });
    }

    const foeUnits = buildEnemySquad({
        enemyName,
        enemyThreat,
        kind,
        allyCount: allyBindings.length,
        enemyList,
    });

    // M1 深度战斗筹码接入（备战情报优势 vs 一无所知伏击大劣势）
    if (tacticalPackage && typeof tacticalPackage === 'object') {
        if (tacticalPackage.mode === 'advantage') {
            for (const card of Array.isArray(tacticalPackage.bonusTrumpCards) ? tacticalPackage.bonusTrumpCards : []) {
                if (!card?.id) continue;
                heroUnit.catalog[card.id] = { ...card };
                heroUnit.deck.unshift(card.id);
            }
            for (const p of Array.isArray(tacticalPackage.playerStartPassives) ? tacticalPackage.playerStartPassives : []) {
                if (p) heroUnit.passives.push({ ...p });
            }
            const pStatusEffects = [];
            for (const [st, stacks] of Object.entries(tacticalPackage.playerStartStatuses || {})) {
                if (Number(stacks) > 0) pStatusEffects.push({ op: 'status', status: st, stacks: Number(stacks), target: 'self' });
            }
            for (const [st, stacks] of Object.entries(tacticalPackage.enemyStartStatuses || {})) {
                if (Number(stacks) > 0) pStatusEffects.push({ op: 'status', status: st, stacks: Number(stacks), target: 'all-enemies' });
            }
            if (pStatusEffects.length) {
                heroUnit.passives.push({
                    id: 'tact_prep_opening_advantage',
                    name: '天罗地网·战前布置',
                    trigger: 'battle-start',
                    effects: pStatusEffects,
                });
            }
            if (Number(tacticalPackage.enemyCountDelta) < 0 && foeUnits.length > 1) {
                foeUnits.pop();
            }
            const hpPctLoss = Math.max(0, Math.min(0.35, Number(tacticalPackage.enemyStartHpPctLoss) || 0));
            if (hpPctLoss > 0) {
                for (const foe of foeUnits) {
                    const dmg = Math.round((Number(foe.maxHp) || 30) * hpPctLoss);
                    foe.hp = Math.max(8, (Number(foe.hp) || foe.maxHp) - dmg);
                }
            }
        } else if (tacticalPackage.mode === 'disadvantage') {
            // 一无所知大劣势：首回合减费、开局易伤、牌库塞入干扰废牌、敌方伏击狂暴！
            for (const card of Array.isArray(tacticalPackage.hazardCurseCards) ? tacticalPackage.hazardCurseCards : []) {
                if (!card?.id) continue;
                heroUnit.catalog[card.id] = { ...card };
                heroUnit.deck.push(card.id);
            }
            const ambushHeroEffects = [];
            for (const [st, stacks] of Object.entries(tacticalPackage.playerStartStatuses || {})) {
                if (Number(stacks) > 0) ambushHeroEffects.push({ op: 'status', status: st, stacks: Number(stacks), target: 'self' });
            }
            if (Number(tacticalPackage.startEnergyDelta) < 0) {
                heroUnit.energy = Math.max(2, (Number(heroUnit.energy) || 3) + Number(tacticalPackage.startEnergyDelta));
            }
            if (ambushHeroEffects.length) {
                heroUnit.passives.push({
                    id: 'tact_blind_ambush_shock',
                    name: '措手不及·伏击劣势',
                    trigger: 'battle-start',
                    effects: ambushHeroEffects,
                });
            }
            const foeAmbushEffects = [];
            if (Number(tacticalPackage.enemyStartStatuses?.strength) > 0) {
                foeAmbushEffects.push({ op: 'status', status: 'strength', stacks: Number(tacticalPackage.enemyStartStatuses.strength), target: 'self' });
            }
            if (Number(tacticalPackage.enemyStartStatuses?.block) > 0) {
                foeAmbushEffects.push({ op: 'block', amount: Number(tacticalPackage.enemyStartStatuses.block), target: 'self' });
            }
            if (foeAmbushEffects.length) {
                for (const foe of foeUnits) {
                    foe.passives = [...(foe.passives || []), {
                        id: 'foe_ambush_surge',
                        name: '突袭先手',
                        trigger: 'battle-start',
                        effects: foeAmbushEffects,
                    }];
                }
            }
            if (Number(tacticalPackage.enemyCountDelta) > 0 && foeUnits.length < 4) {
                foeUnits.push(buildSingleEnemyUnit({
                    id: `foe_${foeUnits.length + 1}`,
                    name: '闻声扑来的游荡腐尸',
                    hp: Math.round(22 + (Number(enemyThreat) || 18) * 0.7),
                    baseDmg: 5 + (Number(enemyThreat) || 18) * 0.18,
                    speed: 92,
                    tier: 'normal',
                    isBeast: true,
                    isBoss: false,
                }));
            }
        }
    }

    const usableMeds = Math.min(3, Math.max(0, Math.floor(Number(medsAvailable) || 0)));
    // 3A 统一随身战备袋：合并 camp.tacticalBag 与 heroLedgerView.items（含老存档 surv_it_* 别名归一）
    const unifiedTactical = mergeUnifiedTacticalBag(tacticalBag, heroLedgerView?.items || []);
    const initialTacticalCounts = Object.fromEntries(unifiedTactical.map((it) => [it.itemId, it.count]));
    const initialTacticalSplit = Object.fromEntries(unifiedTactical.map((it) => [it.itemId, {
        total: it.count,
        ledgerCount: it.ledgerCount,
        campCount: it.campCount,
        ledgerRawItems: it.ledgerRawItems.map((raw) => ({ ...raw })),
    }]));
    const tacticalItems = unifiedTactical.map((it) => ({
        itemId: it.itemId,
        name: it.name,
        count: it.count,
        effects: JSON.parse(JSON.stringify(it.effects)),
        description: it.description,
    }));
    const items = [
        ...(usableMeds > 0
            ? [{
                itemId: 'camp_medkit',
                name: '营地急救包',
                count: usableMeds,
                effects: [
                    { op: 'heal', amount: 24, target: 'ally' },
                    { op: 'block', amount: 6, target: 'ally' },
                ],
            }]
            : []),
        ...tacticalItems,
    ];

    const title = encounterTitle
        || (kind === 'raid'
            ? `营地迎战 · ${enemyName}`
            : (kind === 'incident' ? `营地平息 · ${enemyName}` : `荒原遭遇 · ${enemyName}`));
    const topTier = foeUnits.some((f) => f.tier === 'boss')
        ? 'boss'
        : (foeUnits.some((f) => f.tier === 'elite') ? 'elite' : 'normal');

    const setup = {
        rulesVersion: COMBAT_RULES.version,
        controlledId: 'hero',
        canEscape: canEscape !== false,
        overkill: true,
        wipe: false,
        openingCharged: true,
        units: [heroUnit, ...allyBindings.map((a) => a.unit), ...foeUnits],
        awaken: kit.awaken,
        ...(items.length ? { items } : {}),
    };

    const survivorIdByUnitId = { hero: protagonist?.id || 'lead' };
    for (const a of allyBindings) survivorIdByUnitId[a.unit.id] = a.survivorId;

    const lobbyEnemiesMap = new Map();
    const startEnemies = [];
    for (const f of foeUnits) {
        const prev = startEnemies.find((e) => e.name === f.name);
        if (prev) prev.count += 1;
        else startEnemies.push({ name: f.name, count: 1 });
        lobbyEnemiesMap.set(f.name, { tier: f.tier || 'normal', art: f.art || null });
    }

    const vitals = {};
    for (const u of [heroUnit, ...allyBindings.map((a) => a.unit)]) {
        vitals[u.id] = { hp: u.hp ?? u.maxHp, maxHp: u.maxHp };
    }

    const lobby = {
        heroId: 'hero',
        allies: [
            { id: 'hero', name: heroName, level: heroLevel, kind: 'deck', className: heroClassName },
            ...allyBindings.map((a) => ({
                id: a.unit.id,
                name: a.unit.name,
                level: 1,
                kind: 'skill',
                className: a.className,
            })),
        ],
        controllable: ['hero'],
        enemies: lobbyEnemiesMap,
        templated: [],
        absent: [],
        downed: [],
        vitals,
    };

    const openingLine = tacticalPackage?.bannerTitle
        ? `${tacticalPackage.bannerTitle}：${tacticalPackage.bannerDetail || ''}`
        : (kind === 'raid' ? '守住据点，一个也别放进来！' : '保持警戒，准备迎敌！');

    const start = {
        encounter: tacticalPackage?.bannerTitle ? `${tacticalPackage.bannerTitle}` : title,
        tier: topTier,
        allies: allyBindings.map((a) => a.unit.name),
        enemies: startEnemies,
        lines: [
            { character: heroName, phase: 'open', text: openingLine },
            { character: foeUnits[0]?.name || enemyName, phase: 'open', text: '把物资交出来，不然别想活着离开！' },
        ],
    };

    return {
        combatId: String(combatId),
        reportId: reportIdFor(String(combatId)),
        kind,
        title,
        tier: topTier,
        enemyTiers: foeUnits.map((u) => u.tier || 'normal'),
        heroName,
        primaryAbility: kit.primaryAbility,
        highDanger: highDanger === true,
        initialMedkits: usableMeds,
        initialTacticalCounts,
        initialTacticalSplit,
        survivorIdByUnitId,
        setup,
        lobby,
        start,
    };
}

export function createSurvivalCombatSession(config = {}) {
    const built = buildSurvivalCombatSetup(config);
    const onCommitReport = typeof config.onCommitReport === 'function' ? config.onCommitReport : null;
    const combatLedger = config.combatLedger || null;
    const getAnchorTurnId = typeof config.getAnchorTurnId === 'function' ? config.getAnchorTurnId : null;
    const heroLedgerView = config.heroLedgerView || null;
    const listeners = new Set();

    let disposed = false;
    let committed = false;
    let finishingPromise = null;
    let restarts = 0;
    let flipContext = null;

    let current = {
        status: 'lobby',
        kind: 'combat',
        survivalMode: true,
        theme: 'urban',
        combatId: built.combatId,
        reportId: built.reportId,
        start: built.start,
        lobby: built.lobby,
        record: null,
        battle: null,
        legal: [],
        events: [],
        flip: { status: 'none' },
        report: null,
        final: null,
        reason: '',
    };

    function notify() {
        const snap = state();
        for (const fn of [...listeners]) {
            try { fn(snap); } catch { /* ignore */ }
        }
    }

    function viewOfFlip(ctx) {
        if (!ctx) return { status: 'none' };
        const rerollCost = Number.isFinite(Number(ctx.rerollCost))
            ? Number(ctx.rerollCost)
            : SURVIVAL_POINTS_ECONOMY.pricing.reroll;
        const view = flipView(
            ctx.offer,
            ctx.pick,
            { points: ctx.points, payer: ctx.payer, locked: committed, free: ctx.freeReroll === true, rerollCost },
            ctx.purge,
            ctx.upgrade,
        );
        return ctx.victorySummary ? { ...view, survivalSummary: ctx.victorySummary } : view;
    }

    function ensureVictoryFlipContext(battleState) {
        if (flipContext) return flipContext;
        if (!battleState || battleState.outcome !== 'victory') return null;
        if (!heroLedgerView || heroLedgerView.kind !== 'deck-character') return null;
        const heroUnit = battleState.units?.hero;
        const hpLost = heroUnit ? Math.max(0, (Number(heroUnit.maxHp) || 0) - Math.max(0, Number(heroUnit.hp) || 0)) : 0;
        const ctx = buildSurvivalFlipContext({
            combatId: built.combatId,
            reportId: built.reportId,
            tier: built.tier || 'normal',
            enemyTiers: built.enemyTiers,
            encounterTitle: built.title,
            heroView: heroLedgerView,
            heroName: built.heroName,
            hpLost,
            turns: Number(battleState.turn) || null,
            highDanger: built.highDanger === true,
            seedKey: config.seedKey || built.combatId,
        });
        if (!ctx) return null;
        flipContext = { ...ctx, pick: emptyPick() };
        return flipContext;
    }

    async function loadFlip() {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.battle?.outcome !== 'victory') {
            current = { ...current, flip: { status: 'none' } };
            notify();
            return { ok: true };
        }
        const ctx = ensureVictoryFlipContext(current.battle);
        current = { ...current, flip: ctx ? viewOfFlip(ctx) : { status: 'none' } };
        notify();
        return { ok: true };
    }

    async function updateFlip(compute) {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (committed) return { ok: false, reason: 'combat-flip-locked' };
        if (!flipContext) {
            await loadFlip();
            if (!flipContext) return { ok: false, reason: 'combat-flip-unavailable' };
        }
        const next = compute(flipContext);
        if (!next.ok) return { ok: false, reason: next.reason };
        flipContext = { ...flipContext, pick: next.pick };
        current = { ...current, flip: viewOfFlip(flipContext) };
        notify();
        return { ok: true };
    }

    const flip = (index) => updateFlip((ctx) => flipCard(ctx.offer, ctx.pick, index));
    const choose = (index) => updateFlip((ctx) => chooseCard(ctx.offer, ctx.pick, index));
    const pickCard = (value) => updateFlip((ctx) => pickCardChoice(ctx.offer, ctx.pick, value));
    const reroll = () => updateFlip((ctx) => rerollPick(ctx.offer, ctx.pick, {
        points: ctx.points,
        payer: ctx.payer,
        free: ctx.freeReroll === true,
        rerollCost: Number.isFinite(Number(ctx.rerollCost)) ? Number(ctx.rerollCost) : SURVIVAL_POINTS_ECONOMY.pricing.reroll,
    }));
    const pickPurge = (value) => updateFlip((ctx) => pickPurgeChoice(ctx.purge, ctx.pick, value));
    const pickUpgrade = (value) => updateFlip((ctx) => pickUpgradeChoice(ctx.upgrade, ctx.pick, value));

    function state() {
        return {
            ...current,
            legal: current.status === 'battle' && current.battle ? legalActions(current.battle) : [],
        };
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => { listeners.delete(fn); };
    }

    // 拆分统一战备袋的战后消耗：优先扣减主角账本道具（写入 ledger consume），超出部分再交由 combat-report.used 扣减 camp.tacticalBag
    function splitTacticalConsumption(battleState) {
        const itemList = battleState?.items?.list || [];
        const campUsed = [];
        const ledgerUsed = [];
        for (const [itemId, split] of Object.entries(built.initialTacticalSplit || {})) {
            const rem = itemList.find((it) => it.itemId === itemId)?.count ?? 0;
            const consumed = Math.max(0, Number(split.total) - Number(rem));
            if (consumed <= 0) continue;
            let remain = consumed;
            for (const raw of split.ledgerRawItems || []) {
                if (remain <= 0) break;
                const take = Math.min(raw.count, remain);
                if (take > 0) {
                    ledgerUsed.push({ itemId: raw.itemId, count: take });
                    remain -= take;
                }
            }
            if (remain > 0 && split.campCount > 0) {
                campUsed.push({ resource: itemId, amount: Math.min(split.campCount, remain) });
            }
        }
        return { campUsed, ledgerUsed };
    }

    function buildCombatReportOp(battleState) {
        const rawOutcome = battleState?.outcome || 'escape';
        const outcome = rawOutcome === 'victory' ? 'victory' : (rawOutcome === 'defeat' ? 'defeat' : 'flee');

        const itemList = battleState?.items?.list || [];
        const remainingMeds = itemList.find((it) => it.itemId === 'camp_medkit')?.count ?? built.initialMedkits;
        const medkitsUsed = Math.max(0, built.initialMedkits - remainingMeds);
        const used = medkitsUsed > 0 ? [{ resource: 'medicine', amount: medkitsUsed }] : [];
        const { campUsed } = splitTacticalConsumption(battleState);
        for (const item of campUsed) used.push(item);

        const wounds = [];
        for (const [unitId, survId] of Object.entries(built.survivorIdByUnitId)) {
            const unit = battleState?.units?.[unitId];
            if (!unit) continue;
            const lostRatio = unit.maxHp > 0 ? (unit.maxHp - Math.max(0, unit.hp)) / unit.maxHp : 0;
            if (!unit.alive || lostRatio >= 0.25) {
                wounds.push({
                    survivorId: survId,
                    label: !unit.alive ? '重伤倒地' : (lostRatio >= 0.65 ? '重度战伤' : '轻度负伤'),
                    severity: !unit.alive || lostRatio >= 0.65 ? 'heavy' : 'light',
                    dead: false,
                });
            }
        }

        const growth = outcome === 'victory'
            ? [{ ability: built.primaryAbility || 'str', delta: 1 }]
            : [];
        const spoils = outcome === 'victory'
            ? (flipContext?.spoils?.resources || computeSurvivalVictorySpoils({ tier: built.tier || 'normal', combatId: built.combatId }).resources)
            : undefined;

        return {
            v: 1,
            op: 'combat-report',
            combatId: built.combatId,
            reportId: built.reportId,
            outcome,
            used,
            wounds,
            growth,
            ...(spoils && Object.keys(spoils).length ? { spoils } : {}),
        };
    }

    function start({ controlledId } = {}) {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.status === 'battle' && current.battle) {
            return { ok: true, events: current.events };
        }
        const seedKey = config.seedKey || `${built.combatId}#${restarts}`;
        const seed = seedFor(seedKey);
        const setup = controlledId && built.setup.units.some((u) => u.id === controlledId && u.kind === 'deck')
            ? { ...built.setup, controlledId }
            : built.setup;
        const created = createBattle(setup, seed);
        if (!created.ok) {
            current = { ...current, status: 'blocked', reason: created.error?.reason || 'combat-setup-invalid' };
            notify();
            return { ok: false, reason: current.reason, error: created.error };
        }
        current = {
            ...current,
            status: 'battle',
            reason: '',
            record: {
                v: 1,
                combatId: built.combatId,
                seed,
                setup,
                actions: [],
                encounter: built.title,
            },
            battle: created.state,
            events: created.events,
            flip: { status: 'none' },
            report: null,
            final: null,
        };
        notify();
        return { ok: true, events: created.events };
    }

    function act(action) {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.status !== 'battle' || !current.battle) {
            return { ok: false, reason: 'combat-session-not-in-battle' };
        }
        const applied = applyAction(current.battle, action);
        if (!applied.ok) {
            return { ok: false, reason: applied.error?.reason || 'invalid-action', error: applied.error };
        }
        const actions = [...(current.record?.actions || []), action];
        const ended = Boolean(applied.state.outcome);
        const reportOp = ended ? buildCombatReportOp(applied.state) : null;
        const nextFlipCtx = ended && applied.state.outcome === 'victory'
            ? ensureVictoryFlipContext(applied.state)
            : null;
        current = {
            ...current,
            status: ended ? 'ended' : 'battle',
            record: { ...current.record, actions },
            battle: applied.state,
            events: [...current.events, ...applied.events],
            flip: nextFlipCtx ? viewOfFlip(nextFlipCtx) : current.flip,
            final: reportOp ? { ...reportOp, result: reportOp.outcome === 'victory' ? 'win' : (reportOp.outcome === 'defeat' ? 'lose' : 'escape') } : null,
        };
        notify();
        return { ok: true, events: applied.events };
    }

    function autoPlay({ stepLimit = AUTO_STEP_LIMIT } = {}) {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.status === 'lobby') {
            const started = start();
            if (!started.ok) return started;
        }
        const limit = Math.max(1, Math.floor(Number(stepLimit) || AUTO_STEP_LIMIT));
        for (let step = 0; step < limit && current.status === 'battle'; step += 1) {
            if (current.battle?.pending) {
                const choiceAction = resolveAutoPendingChoice(current.battle);
                let choiceRes = choiceAction ? act(choiceAction) : null;
                if (!choiceRes?.ok && current.battle?.pending) {
                    const fallbackChoice = legalActions(current.battle).find((a) => a?.type === 'choose');
                    if (fallbackChoice) choiceRes = act(fallbackChoice);
                }
                if (!choiceRes?.ok) return choiceRes || { ok: false, reason: 'choice-pending' };
                continue;
            }
            const pick = chooseAllyPlay(current.battle, current.battle.controlledId);
            let res = pick ? act({ type: 'play', ...pick }) : null;
            if (!res?.ok) {
                const supportAct = chooseAutoSupportAction(current.battle);
                if (supportAct) res = act(supportAct);
            }
            if (!res?.ok) res = act({ type: 'end-turn' });
            if (!res.ok) return res;
        }
        return current.status === 'ended' ? { ok: true } : { ok: false, reason: 'combat-auto-stalled' };
    }

    async function finish({ allowIncompleteFlip = false } = {}) {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (committed && current.status === 'done') return { ok: true, reportOp: current.report };
        if (finishingPromise) return finishingPromise;
        if (!current.battle) {
            return { ok: false, reason: 'combat-nothing-to-send' };
        }
        if (!current.battle.outcome) {
            const escRes = act({ type: 'escape' });
            if (!escRes.ok) return escRes;
        }

        // 胜利时校验翻牌奖励与每 5 胜删卡/升级选择（玩家点右上角关闭 allowIncompleteFlip 时不卡死结算）
        let resolvedLoot = null;
        let resolvedPurgeCard = null;
        let resolvedUpgradeCard = null;
        if (current.battle.outcome === 'victory') {
            const ctx = ensureVictoryFlipContext(current.battle);
            if (ctx) {
                resolvedLoot = lootOf(ctx.offer, ctx.pick);
                if (!allowIncompleteFlip) {
                    if (!resolvedLoot) return { ok: false, reason: 'combat-flip-required' };
                    if (hasCardChoices(resolvedLoot.slot) && resolvedLoot.pick === undefined) {
                        return { ok: false, reason: 'combat-flip-card-required' };
                    }
                    if (ctx.purge?.available && ctx.pick.purge === undefined) {
                        return { ok: false, reason: 'combat-purge-required' };
                    }
                    if (ctx.upgrade?.available && ctx.pick.upgrade === undefined) {
                        return { ok: false, reason: 'combat-card-upgrade-required' };
                    }
                }
                if (ctx.purge?.available && ctx.pick.purge && ctx.pick.purge !== 'skip') {
                    resolvedPurgeCard = (ctx.purge.cards || []).find((c) => c.copyId === ctx.pick.purge) || null;
                }
                if (ctx.upgrade?.available && ctx.pick.upgrade && ctx.pick.upgrade !== 'skip') {
                    resolvedUpgradeCard = (ctx.upgrade.cards || []).find((c) => c.copyId === ctx.pick.upgrade) || null;
                }
                if (resolvedLoot && hasCardChoices(resolvedLoot.slot) && resolvedLoot.pick === undefined) {
                    resolvedLoot = null;
                }
            }
        }

        const run = async () => {
            const reportOp = buildCombatReportOp(current.battle);
            const summary = {
                kind: built.kind,
                encounterTitle: built.title,
                outcome: reportOp.outcome,
                turn: current.battle.turn,
                allies: Object.values(current.battle.units)
                    .filter((u) => u.side === 'ally')
                    .map((u) => {
                        const lostRatio = u.maxHp > 0 ? (u.maxHp - Math.max(0, u.hp)) / u.maxHp : 0;
                        const alignedInjury = !u.alive
                            ? '倒下'
                            : (lostRatio >= 0.65 ? '重创' : (lostRatio >= 0.25 ? '轻伤' : (lostRatio > 0 ? '微创' : '无伤')));
                        return { name: u.name, hp: u.hp, maxHp: u.maxHp, injury: alignedInjury };
                    }),
                loot: resolvedLoot,
                purgedCard: resolvedPurgeCard,
                upgradedCard: resolvedUpgradeCard,
            };
            // 先把本场胜利经验、积分、翻牌新卡/装备/遗物/刻印、满 5 胜删卡/升级以及战中消耗的主角账本道具写入零层战斗账本（零物理写楼）
            let ledgerFailure = '';
            const { ledgerUsed } = splitTacticalConsumption(current.battle);
            const needLedgerWrite = (current.battle.outcome === 'victory' && Boolean(flipContext))
                || (ledgerUsed.length > 0 && Boolean(heroLedgerView?.id));
            if (needLedgerWrite && combatLedger && typeof combatLedger.append === 'function') {
                try {
                    const turnId = getAnchorTurnId ? (await getAnchorTurnId()) : 'root';
                    const ledgerEntries = current.battle.outcome === 'victory' && flipContext
                        ? buildSurvivalCombatLedgerEntries({
                            flipContext,
                            loot: resolvedLoot,
                            purgeCard: resolvedPurgeCard,
                            upgradeCard: resolvedUpgradeCard,
                            turnId: turnId || 'root',
                        })
                        : [];
                    if (ledgerUsed.length > 0 && heroLedgerView?.id) {
                        const baseOcc = (hash32(`surv-occ|${built.combatId}|${built.reportId}`) % 9000) + 20;
                        const safePrefix = String(built.reportId || built.combatId).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32);
                        const nowTs = Date.now();
                        ledgerUsed.forEach((u, idx) => {
                            ledgerEntries.push({
                                id: `scons_${safePrefix}_${idx}`,
                                type: 'consume',
                                character: heroLedgerView.id,
                                anchor: {
                                    turnId: String(turnId || 'root'),
                                    tagHash: SURVIVAL_COMBAT_TAG_HASH,
                                    occurrence: baseOcc + idx,
                                },
                                payload: {
                                    itemId: u.itemId,
                                    count: u.count,
                                    reportId: built.reportId,
                                },
                                createdAt: nowTs + 10 + idx,
                            });
                        });
                    }
                    if (ledgerEntries.length > 0) {
                        const appendRes = await combatLedger.append(ledgerEntries);
                        const rejected = Array.isArray(appendRes?.rejected) ? appendRes.rejected : [];
                        if (appendRes?.ok === false || rejected.length > 0) {
                            const detail = rejected.length > 0
                                ? rejected.map((item) => `${item?.id || 'entry'}:${item?.reason || 'rejected'}`).join('、')
                                : String(appendRes?.reason || 'combat-ledger-insert-failed');
                            ledgerFailure = `战利品入账失败（${detail}）`;
                            console.warn('[survival-combat-session] combatLedger.append rejected:', detail, appendRes);
                        }
                    }
                } catch (err) {
                    const detail = String(err?.message || err || 'combat-ledger-insert-failed');
                    ledgerFailure = `战利品入账异常（${detail}）`;
                    console.warn('[survival-combat-session] combatLedger.append threw:', err);
                }
            }
            if (ledgerFailure) {
                summary.ledgerError = ledgerFailure;
            }
            if (onCommitReport) {
                try {
                    const res = await onCommitReport(reportOp, summary);
                    if (res && res.ok === false) {
                        current = { ...current, status: 'send-failed', report: reportOp, settlementError: res.reason || ledgerFailure || 'commit-failed', ...(ledgerFailure ? { ledgerError: ledgerFailure } : {}) };
                        notify();
                        return { ok: false, reason: res.reason || 'combat-settlement-failed', ...(ledgerFailure ? { ledgerError: ledgerFailure } : {}) };
                    }
                } catch (err) {
                    current = { ...current, status: 'send-failed', report: reportOp, settlementError: String(err?.message || err || ledgerFailure || 'commit-error'), ...(ledgerFailure ? { ledgerError: ledgerFailure } : {}) };
                    notify();
                    return { ok: false, reason: 'combat-settlement-failed', ...(ledgerFailure ? { ledgerError: ledgerFailure } : {}) };
                }
            }
            committed = true;
            current = {
                ...current,
                status: 'done',
                flip: flipContext ? viewOfFlip(flipContext) : current.flip,
                report: { ...reportOp, result: reportOp.outcome === 'victory' ? 'win' : (reportOp.outcome === 'defeat' ? 'lose' : 'escape') },
                ...(ledgerFailure ? { ledgerError: ledgerFailure, settlementError: ledgerFailure } : {}),
            };
            notify();
            return { ok: true, reportOp, ...(ledgerFailure ? { ledgerOk: false, ledgerError: ledgerFailure } : { ledgerOk: true }) };
        };
        finishingPromise = run().finally(() => { finishingPromise = null; });
        return finishingPromise;
    }

    async function skip() {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.status === 'lobby' || current.status === 'battle') {
            const autoRes = autoPlay({ stepLimit: SKIP_AUTO_STEP_LIMIT });
            if (autoRes.ok || current.status === 'ended') {
                return { ok: true };
            }
            if (current.status === 'battle' && current.battle) {
                if (isAllyClearlyDisadvantaged(current.battle)) {
                    const esc = act({ type: 'escape' });
                    if (esc.ok) return { ok: true };
                }
                return { ok: false, reason: autoRes.reason || 'combat-auto-stalled' };
            }
            return autoRes;
        }
        return { ok: true };
    }

    async function abandon() {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.status === 'lobby') {
            const started = start();
            if (!started.ok) return started;
        }
        if (current.status === 'battle') {
            const esc = act({ type: 'escape' });
            if (!esc.ok) return esc;
        }
        return finish();
    }

    async function restart() {
        if (disposed) return { ok: false, reason: 'request-stale' };
        if (current.status === 'ended' && current.battle?.outcome === 'victory') {
            return { ok: false, reason: 'combat-restart-unavailable' };
        }
        committed = false;
        restarts += 1;
        current = { ...current, status: 'lobby', battle: null, events: [], report: null, final: null };
        return start();
    }

    return {
        state,
        subscribe,
        prepare: async () => ({ ok: true, session: state() }),
        start,
        act,
        autoPlay,
        finish,
        retrySend: finish,
        skip,
        abandon,
        restart,
        loadFlip,
        flip,
        choose,
        pickCard,
        pickPurge,
        pickUpgrade,
        reroll,
        dropSuperseded: () => false,
        reset: () => {
            committed = false;
            flipContext = null;
            current = { ...current, status: 'lobby', battle: null, events: [], flip: { status: 'none' }, report: null, final: null };
            notify();
            return { ok: true };
        },
        dispose: () => {
            disposed = true;
            listeners.clear();
        },
        // 生存版元数据查询
        getMeta: () => ({ ...built }),
    };
}
