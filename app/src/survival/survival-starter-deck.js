// 生存版初始职业、20 张废土起始卡组与主角初始六维推导（纯函数）：
// 1. 严格使用 IGS 官方卡牌模板解算（solveCardTemplate / heroSkillFromTemplate / passiveFromTemplate / fixedClassPassive），
//    确保生成的 class / deck-character / attribute 记录 100% 通过 normalizeProfile、validateStarterDeck 与 normalizeAttributeRecord；
// 2. 由已发布的 start op 确定性派生，零额外正文/提示词 token 开销、分支回退天然一致、兼容已有存档，
//    且采用 version: 0，任何后续 LLM 重建/转职/升阶/手动改档（version >= 1）都会自动覆盖生效。

import { COMBAT_RULES, combatSpeedFor } from '../combat/rules.js';
import { fixedClassPassive, CLASS_PASSIVE_VERSION } from '../combat/class-passives.js';
import {
    heroSkillFromTemplate,
    nearestTemplateCost,
    passiveFromTemplate,
    solveCardTemplate,
} from '../combat/card-templates.js';
import { prefsFromScores } from '../combat/abilities.js';
import { getOccupationProfileTemplate } from './protagonist-profile.js';
import {
    ledgerEntryId,
    normalizeAttributeRecord,
    normalizeProfile,
    profileIdFor,
    validateStarterDeck,
} from '../combat/schema.js';

const STARTER_COPIES = Object.freeze([3, 3, 2, 3, 3, 2, 2, 2]);

export const SURVIVAL_OCCUPATION_STARTERS = Object.freeze({
    退役工兵: Object.freeze({
        id: '退役工兵',
        archetype: 'guardian',
        hp: 88,
        abilities: Object.freeze({ str: 13, dex: 10, con: 13, int: 10, wis: 10, cha: 10 }),
        personalPassive: Object.freeze({ name: '老兵戒备', template: 'opening-strength' }),
        heroSkill: Object.freeze({ name: '火力校准', template: 'rend' }),
        awaken: Object.freeze({ type: 'rage', line: '火力全开——一个也别想冲过防线！' }),
        cards: Object.freeze([
            Object.freeze({ name: '精准点射', template: 'strike', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '枪托撞击', template: 'bash', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '压制连射', template: 'twin', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '掩体躲避', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '战术换弹', template: 'brace', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '沙袋工事', template: 'rally', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '铁丝拒马', template: 'spikes', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '破片手雷', template: 'rend', cost: 2, rarity: 'personal' }),
        ]),
    }),
    战地医护: Object.freeze({
        id: '战地医护',
        archetype: 'priest',
        hp: 66,
        abilities: Object.freeze({ str: 10, dex: 10, con: 10, int: 13, wis: 13, cha: 10 }),
        personalPassive: Object.freeze({ name: '冷静分诊', template: 'turn-mend' }),
        heroSkill: Object.freeze({ name: '应急急救', template: 'mend' }),
        awaken: Object.freeze({ type: 'guard', line: '只要我还站着，谁也别想倒在这里！' }),
        cards: Object.freeze([
            Object.freeze({ name: '防身点射', template: 'strike', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '麻醉飞针', template: 'cripple', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '消毒火雾', template: 'reap', cost: 2, rarity: 'uncommon' }),
            Object.freeze({ name: '救护掩体', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '药箱清点', template: 'brace', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '战地止血', template: 'mend', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '长效镇痛', template: 'regrow', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '致盲药剂', template: 'hex', cost: 1, rarity: 'personal' }),
        ]),
    }),
    荒原斥候: Object.freeze({
        id: '荒原斥候',
        archetype: 'ranger',
        hp: 70,
        abilities: Object.freeze({ str: 10, dex: 13, con: 10, int: 10, wis: 12, cha: 10 }),
        personalPassive: Object.freeze({ name: '荒原警觉', template: 'opening-dexterity' }),
        heroSkill: Object.freeze({ name: '破绽追射', template: 'quick' }),
        awaken: Object.freeze({ type: 'limit', line: '破绽已经暴露——一击终结！' }),
        cards: Object.freeze([
            Object.freeze({ name: '短弩点射', template: 'strike', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '快手补刀', template: 'quick', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '弱点狙击', template: 'rend', cost: 2, rarity: 'uncommon' }),
            Object.freeze({ name: '废墟翻滚', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '轻装换弹', template: 'brace', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '地形侦察', template: 'sift', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '荒原步法', template: 'footwork', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '信号震爆', template: 'thunder', cost: 2, rarity: 'personal' }),
        ]),
    }),
    拾荒木工: Object.freeze({
        id: '拾荒木工',
        archetype: 'warrior',
        hp: 82,
        abilities: Object.freeze({ str: 12, dex: 10, con: 12, int: 10, wis: 12, cha: 10 }),
        personalPassive: Object.freeze({ name: '废土韧性', template: 'opening-guard' }),
        heroSkill: Object.freeze({ name: '撬棍反击', template: 'bash' }),
        awaken: Object.freeze({ type: 'resolve', line: '绝境求生——绝不倒在这里！' }),
        cards: Object.freeze([
            Object.freeze({ name: '撬棍劈击', template: 'strike', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '钉枪连发', template: 'twin', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '简易燃烧瓶', template: 'sweep', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '木盾架挡', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '顺手拾材', template: 'brace', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '铁板加固', template: 'counter', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '悍勇工匠', template: 'might', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '重锤破甲', template: 'shatter', cost: 2, rarity: 'personal' }),
        ]),
    }),
    暗巷猎手: Object.freeze({
        id: '暗巷猎手',
        archetype: 'assassin',
        hp: 68,
        abilities: getOccupationProfileTemplate('暗巷猎手').abilities,
        personalPassive: Object.freeze({ name: '伏巷待机', template: 'opening-ambush' }),
        heroSkill: Object.freeze({ name: '袖中藏刃', template: 'shiv' }),
        awaken: Object.freeze({ type: 'limit', line: '灯灭了，轮到我了。' }),
        cards: Object.freeze([
            Object.freeze({ name: '反手割击', template: 'quick', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '刀柄重击', template: 'bash', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '双刃交错', template: 'twin', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '贴墙闪身', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '拆板削刃', template: 'shiv', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '钢索绊线', template: 'garrote', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '碎刃风暴', template: 'bladestorm', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '暗巷绝袭', template: 'execute', cost: 2, rarity: 'personal' }),
        ]),
    }),
    磁暴电工: Object.freeze({
        id: '磁暴电工',
        archetype: 'mage',
        hp: 62,
        abilities: getOccupationProfileTemplate('磁暴电工').abilities,
        personalPassive: Object.freeze({ name: '绝缘衬层', template: 'opening-buffer' }),
        heroSkill: Object.freeze({ name: '电弧引燃', template: 'zap' }),
        awaken: Object.freeze({ type: 'rage', line: '拉闸，接入备用电网！' }),
        cards: Object.freeze([
            Object.freeze({ name: '线圈放电', template: 'zap', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '导电标记', template: 'lock-on', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '电网横扫', template: 'sweep', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '绝缘挡板', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '旁路切换', template: 'brace', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '双路放电', template: 'dualcast', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '并联电容', template: 'capacitor', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '磁暴脉冲', template: 'thunder', cost: 2, rarity: 'personal' }),
        ]),
    }),
    机犬驯手: Object.freeze({
        id: '机犬驯手',
        archetype: 'summoner',
        hp: 70,
        abilities: getOccupationProfileTemplate('机犬驯手').abilities,
        personalPassive: Object.freeze({ name: '轮班警戒', template: 'turn-guard' }),
        heroSkill: Object.freeze({ name: '集群唤醒', template: 'bone-call' }),
        awaken: Object.freeze({ type: 'guard', line: '全队归位，守住这道门！' }),
        cards: Object.freeze([
            Object.freeze({ name: '短棍挥击', template: 'strike', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '机犬扑咬', template: 'bone-poke', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '两翼夹击', template: 'twin', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '护臂格挡', template: 'guard', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '哨音召回', template: 'bone-call', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '犬群护卫', template: 'bone-wall', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '钢牙改装', template: 'bone-armor', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '群犬围猎', template: 'bone-sweep', cost: 2, rarity: 'personal' }),
        ]),
    }),
    短波联络员: Object.freeze({
        id: '短波联络员',
        archetype: 'bard',
        hp: 66,
        abilities: getOccupationProfileTemplate('短波联络员').abilities,
        personalPassive: Object.freeze({ name: '敌频干扰', template: 'opening-weaken' }),
        heroSkill: Object.freeze({ name: '全频呼援', template: 'rally-draw' }),
        awaken: Object.freeze({ type: 'resolve', line: '这里是最后的中继站，收到请回答！' }),
        cards: Object.freeze([
            Object.freeze({ name: '信号枪击', template: 'strike', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '杂波压制', template: 'cripple', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '强攻口令', template: 'fury', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '无线静默', template: 'serene', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '频段复位', template: 'compose', cost: 1, rarity: 'common' }),
            Object.freeze({ name: '增益调谐', template: 'crescendo', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '循环广播', template: 'chant', cost: 1, rarity: 'uncommon' }),
            Object.freeze({ name: '全线协防', template: 'rally-draw', cost: 2, rarity: 'personal' }),
        ]),
    }),
});

export function resolveSurvivalStarterSpec(protagonist = null) {
    const rawOcc = String(protagonist?.occupation || protagonist?.roleTitle || '').trim();
    if (rawOcc && Object.hasOwn(SURVIVAL_OCCUPATION_STARTERS, rawOcc)) {
        return SURVIVAL_OCCUPATION_STARTERS[rawOcc];
    }
    const text = `${rawOcc} ${protagonist?.trait || ''}`;
    if (/暗巷|刺客|assassin/i.test(text)) return SURVIVAL_OCCUPATION_STARTERS['暗巷猎手'];
    if (/磁暴|法师|\bmage\b/i.test(text)) return SURVIVAL_OCCUPATION_STARTERS['磁暴电工'];
    if (/机犬|驯手|召唤|summoner/i.test(text)) return SURVIVAL_OCCUPATION_STARTERS['机犬驯手'];
    if (/短波|联络员|吟游|乐师|\bbard\b/i.test(text)) return SURVIVAL_OCCUPATION_STARTERS['短波联络员'];
    if (/工兵|军人|兵|护卫|警|武/.test(text)) return SURVIVAL_OCCUPATION_STARTERS['退役工兵'];
    if (/医|护|药|诊/.test(text)) return SURVIVAL_OCCUPATION_STARTERS['战地医护'];
    if (/斥候|猎|侦|狙|盗|刺/.test(text)) return SURVIVAL_OCCUPATION_STARTERS['荒原斥候'];
    return SURVIVAL_OCCUPATION_STARTERS['拾荒木工'];
}

function solveStarterCard(cardSpec, id, archetype) {
    const rarity = cardSpec.rarity || 'common';
    const cost = nearestTemplateCost(cardSpec.template, cardSpec.cost ?? 1, rarity);
    if (cost === null) return null;
    const solved = solveCardTemplate(cardSpec.template, cost, rarity);
    if (!solved) return null;
    const { type, effects, upgraded, ...rest } = solved;
    return {
        id,
        name: String(cardSpec.name || cardSpec.template).slice(0, 20),
        type,
        cost,
        rarity,
        ...rest,
        archetype,
        effects,
        ...(upgraded ? { upgraded } : {}),
    };
}

export function buildSurvivalStarterCombatRecords(startOp, { userName = '', createdAt = 1 } = {}) {
    if (!startOp || startOp.op !== 'start') return { ok: false, profiles: [], attributes: [] };
    const prot = startOp.protagonist && typeof startOp.protagonist === 'object' ? startOp.protagonist : null;
    const spec = resolveSurvivalStarterSpec(prot);
    const cleanUser = String(userName || '').trim();
    const heroName = String(prot?.name || cleanUser || '主角').trim().slice(0, 20) || '主角';
    const customOcc = String(prot?.occupation || prot?.roleTitle || '').trim().slice(0, 12);
    const className = customOcc || spec.id;
    const archetype = spec.archetype;

    const classId = profileIdFor('class', className);
    const heroId = profileIdFor('deck-character', heroName);

    const classPassive = fixedClassPassive(archetype, 1, `${classId}-p1`);
    const rawClassProfile = {
        kind: 'class',
        v: 1,
        id: classId,
        className,
        archetype,
        classPassive,
        classPassiveVersion: CLASS_PASSIVE_VERSION,
        classPool: [],
    };
    const normClass = normalizeProfile(rawClassProfile);
    if (!normClass.ok) {
        return { ok: false, reason: 'starter-class-invalid', errors: normClass.errors, profiles: [], attributes: [] };
    }

    const personalPool = [];
    const starterDeck = [];
    for (let i = 0; i < spec.cards.length; i += 1) {
        const cardSpec = spec.cards[i];
        const cardId = `${heroId}-s${i + 1}`;
        const solved = solveStarterCard(cardSpec, cardId, archetype);
        if (!solved) {
            return { ok: false, reason: 'starter-card-unsolvable', template: cardSpec.template, profiles: [], attributes: [] };
        }
        personalPool.push(solved);
        const copies = STARTER_COPIES[i] ?? 2;
        for (let c = 0; c < copies; c += 1) starterDeck.push(cardId);
    }

    const passiveDef = passiveFromTemplate(spec.personalPassive.template);
    const personalPassive = {
        id: `${heroId}-pp1`,
        name: spec.personalPassive.name,
        ...passiveDef,
    };
    const heroSkill = heroSkillFromTemplate(spec.heroSkill.template, {
        id: `${heroId}-hs1`,
        name: spec.heroSkill.name,
    });

    const aliasCandidates = ['主角', '我', ...(cleanUser ? [cleanUser] : [])]
        .map((n) => String(n || '').trim().slice(0, 20))
        .filter((n) => n && n !== heroName);
    const aliases = Array.from(new Set(aliasCandidates)).slice(0, 5);

    const rawDeckProfile = {
        kind: 'deck-character',
        v: 1,
        id: heroId,
        name: heroName,
        aliases,
        classRef: classId,
        base: {
            hp: spec.hp,
            energy: COMBAT_RULES.energyPerTurn,
            draw: COMBAT_RULES.drawPerTurn,
            speed: combatSpeedFor(archetype),
        },
        growth: { hpPerLevel: 4 },
        personalPassive,
        ...(heroSkill ? { heroSkill } : {}),
        personalPool,
        starterDeck,
    };
    const normDeck = normalizeProfile(rawDeckProfile);
    if (!normDeck.ok) {
        return { ok: false, reason: 'starter-deck-invalid', errors: normDeck.errors, profiles: [], attributes: [] };
    }
    const deckCheck = validateStarterDeck(normDeck.value, normClass.value);
    if (!deckCheck.ok) {
        return { ok: false, reason: 'starter-shape-invalid', errors: deckCheck.errors, profiles: [], attributes: [] };
    }

    // start 已有捏脸档案时，派生的 init 与回放使用同一职业模板，不抢先填入卡组旧六维。
    const scores = prot ? getOccupationProfileTemplate(prot.occupation || prot.roleTitle).abilities : spec.abilities;
    const prefs = prefsFromScores(scores);
    const rawAttr = {
        id: ledgerEntryId(heroId, 'init'),
        type: 'init',
        character: heroId,
        anchor: null,
        payload: {
            className,
            role: archetype,
            major: prefs.major,
            minor: prefs.minor,
            weak: prefs.weak,
            scores,
        },
        createdAt: Math.max(1, Number(createdAt) || 1),
        change: '初始化',
    };
    const normAttr = normalizeAttributeRecord(rawAttr, { zeroLayer: true });
    if (!normAttr.ok) {
        return { ok: false, reason: 'starter-attr-invalid', errors: normAttr.errors, profiles: [], attributes: [] };
    }

    const baseTime = Math.max(1, Number(createdAt) || 1);
    const profiles = [
        {
            id: normClass.value.id,
            kind: 'class',
            className: normClass.value.className,
            version: 0,
            createdAt: baseTime,
            definition: normClass.value,
        },
        {
            id: normDeck.value.id,
            kind: 'deck-character',
            className: normClass.value.className,
            version: 0,
            createdAt: baseTime + 1,
            definition: normDeck.value,
        },
    ];

    return {
        ok: true,
        heroId,
        classId,
        archetype,
        awaken: spec.awaken,
        profiles,
        attributes: [normAttr.value],
    };
}

export function describeOccupationStarterPreview(occupationId) {
    const spec = resolveSurvivalStarterSpec({ occupation: occupationId });
    const archetypeLabel = COMBAT_RULES.archetypes[spec.archetype]?.label || spec.archetype;
    const classPassive = fixedClassPassive(spec.archetype, 1, `preview-${spec.archetype}`);
    const heroSkill = heroSkillFromTemplate(spec.heroSkill.template, { id: 'preview-hs', name: spec.heroSkill.name });
    const cards = spec.cards.map((c, idx) => {
        const solved = solveStarterCard(c, `prev-${idx}`, spec.archetype);
        return {
            name: c.name,
            cost: solved?.cost ?? c.cost ?? 1,
            type: solved?.type || 'attack',
            copies: STARTER_COPIES[idx] ?? 2,
            effects: solved?.effects || [],
        };
    });
    return {
        occupation: spec.id,
        archetype: spec.archetype,
        archetypeLabel,
        hp: spec.hp,
        deckSize: STARTER_COPIES.reduce((s, n) => s + n, 0),
        classPassiveName: classPassive?.name || '',
        classPassiveDesc: classPassive?.description || '',
        personalPassiveName: spec.personalPassive.name,
        heroSkillName: spec.heroSkill.name,
        heroSkillEffects: heroSkill?.effects || [],
        cards,
    };
}
