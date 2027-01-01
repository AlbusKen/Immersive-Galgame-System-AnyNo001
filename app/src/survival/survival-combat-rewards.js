// 生存版单层翻牌、探险奖励与主角战斗账本。
import { createSeededRng } from './seeded-rng.js';
import { COMBAT_RULES, cardCopyLimit } from '../combat/rules.js';
import { planRewardSlots, REWARD_RANDOM_CARD_SHARE } from '../combat/rewards.js';
import { planRewardMarks, settleRewardOffer } from '../combat/reward-cards.js';
import { localizeCombatCardName, localizeCombatText } from '../visual/igs-ui/combat-terminology.js';
import { solveCardTemplate, templateAllowedFor } from '../combat/card-templates.js';
import { DOMAIN_STITCH_RIDERS } from '../combat/challenge-cards.js';
import { forbiddenCombos } from '../combat/combos.js';
import { normalizeCard } from '../combat/schema.js';
import { SURVIVAL_OCCUPATION_STARTERS } from './survival-starter-deck.js';
import { FIXED_GENERAL_CARDS, fixedClassPool } from '../combat/fixed-cards/index.js';
import { resolveRelic, relicText } from '../combat/relics/draw.js';
import { upgradedCardFace } from '../combat/card-upgrade.js';
import { SURVIVAL_COMBAT_TAG_HASH, upgradableRows } from '../combat/ledger.js';
import { INSCRIPTION_LABELS, inscribable } from '../combat/mechanics/inscription.js';
import { SURVIVAL_POINTS_ECONOMY } from '../combat/points.js';
import { hash32 } from '../combat/random.js';
import { reportIdFor } from '../combat/report.js';
import { getArmoryForgeRecipe, listForgedGear, mergeUnifiedTacticalBag, UNIFIED_TACTICAL_ITEM_DEFS } from './camp-arsenal.js';

const PURGE_KEYWORD_KEYS = Object.freeze(['unplayable', 'innate', 'retain', 'ethereal', 'sly', 'replay', 'radiance', 'temp', 'onDiscard']);

const WASTELAND_GEAR_CATALOG = Object.freeze({
    weapon: [
        { id: 'surv_w_pipe', name: '铆钉撬棍', bonus: { ability: 'str', amount: 1 }, passive: { id: 'p_pipe', name: '破甲重击', trigger: 'battle-start', effects: [{ op: 'status', status: 'strength', stacks: 1, target: 'self' }] }, description: '加固铁管焊成的重手近战武器，开战即添一分狠劲。' },
        { id: 'surv_w_carbine', name: '改装土猎枪', bonus: { ability: 'dex', amount: 2 }, passive: { id: 'p_carbine', name: '先手瞄准', trigger: 'battle-start', effects: [{ op: 'draw', amount: 1 }] }, description: '旧公路巡逻队遗留的短管步枪，开战额外多抓一张手牌。' },
        { id: 'surv_w_sawblade', name: '锯齿战刃', bonus: { ability: 'str', amount: 2 }, passive: { id: 'p_saw', name: '锯刃威慑', trigger: 'battle-start', effects: [{ op: 'status', status: 'vulnerable', stacks: 1, target: 'all-enemies' }] }, description: '废铁厂切割片磨出的宽刃，一出手便令敌军露出破绽。' },
    ],
    armor: [
        { id: 'surv_a_plate', name: '拼接防刺背心', bonus: { ability: 'con', amount: 1 }, passive: { id: 'p_plate', name: '铁片护胸', trigger: 'battle-start', effects: [{ op: 'block', amount: 7, target: 'self' }] }, description: '铆接路牌与帆布制成的护甲，开局稳稳挡下一轮流弹。' },
        { id: 'surv_a_coat', name: '防风硬皮大衣', bonus: { ability: 'con', amount: 2 }, passive: { id: 'p_coat', name: '厚皮减震', trigger: 'turn-end', effects: [{ op: 'block', amount: 3, target: 'self' }] }, description: '内衬海绵与旧轮胎皮的废土长衣，回合末自动补一层掩护。' },
        { id: 'surv_a_riot', name: '旧警用防暴甲', bonus: { ability: 'con', amount: 2 }, passive: { id: 'p_riot', name: '铁壁反刺', trigger: 'battle-start', effects: [{ op: 'block', amount: 9, target: 'self' }, { op: 'status', status: 'thorns', stacks: 2, target: 'self' }] }, description: '难得保存完好的防暴护具，开战构筑反击护盾。' },
    ],
    accessory: [
        { id: 'surv_ac_compass', name: '黄铜行军罗盘', bonus: { ability: 'wis', amount: 1 }, passive: { id: 'p_comp', name: '战局预判', trigger: 'battle-start', effects: [{ op: 'draw', amount: 1 }] }, description: '指针依然精准的旧世罗盘，让你在混战中先人一步看清局势。' },
        { id: 'surv_ac_kit', name: '野战急救腰包', bonus: { ability: 'int', amount: 2 }, passive: { id: 'p_kit', name: '便携包扎', trigger: 'turn-end', effects: [{ op: 'heal', amount: 2, target: 'self' }] }, description: '装满止血棉与消毒安瓿的腰包，每回合末稳步回复生命。' },
        { id: 'surv_ac_radio', name: '高频战术耳机', bonus: { ability: 'dex', amount: 2 }, passive: { id: 'p_radio', name: '战术协同', trigger: 'battle-start', effects: [{ op: 'status', status: 'dexterity', stacks: 1, target: 'self' }] }, description: '能在风沙噪声中捕捉敌方脚步声的旧军用耳机。' },
    ],
});

const WASTELAND_ITEM_CATALOG = Object.freeze([
    { id: 'surv_it_medshot', name: UNIFIED_TACTICAL_ITEM_DEFS.surv_it_medshot.name, count: 1, effects: UNIFIED_TACTICAL_ITEM_DEFS.surv_it_medshot.effects, description: UNIFIED_TACTICAL_ITEM_DEFS.surv_it_medshot.description },
    { id: 'craft_frag_grenade', name: UNIFIED_TACTICAL_ITEM_DEFS.craft_frag_grenade.name, count: 1, effects: UNIFIED_TACTICAL_ITEM_DEFS.craft_frag_grenade.effects, description: UNIFIED_TACTICAL_ITEM_DEFS.craft_frag_grenade.description },
    { id: 'craft_smoke_bomb', name: UNIFIED_TACTICAL_ITEM_DEFS.craft_smoke_bomb.name, count: 1, effects: UNIFIED_TACTICAL_ITEM_DEFS.craft_smoke_bomb.effects, description: UNIFIED_TACTICAL_ITEM_DEFS.craft_smoke_bomb.description },
    { id: 'craft_stim_shot', name: UNIFIED_TACTICAL_ITEM_DEFS.craft_stim_shot.name, count: 1, effects: UNIFIED_TACTICAL_ITEM_DEFS.craft_stim_shot.effects, description: UNIFIED_TACTICAL_ITEM_DEFS.craft_stim_shot.description },
    { id: 'craft_caltrops', name: UNIFIED_TACTICAL_ITEM_DEFS.craft_caltrops.name, count: 1, effects: UNIFIED_TACTICAL_ITEM_DEFS.craft_caltrops.effects, description: UNIFIED_TACTICAL_ITEM_DEFS.craft_caltrops.description },
]);

const SPOIL_RESOURCE_LABELS = Object.freeze({
    scrap: '废铁',
    food: '口粮',
    water: '净水',
    medicine: '药品',
    component: '精密零件',
    alloy: '精炼钢材',
    fuel: '燃料',
});

export function cardDismantlePointsFor(rarity) {
    return SURVIVAL_POINTS_ECONOMY.cardDismantlePoints[String(rarity || 'common')] ?? SURVIVAL_POINTS_ECONOMY.cardDismantlePoints.common;
}

// 2A 生存版战后战斗积分提档与战术表现加分明细（无伤 +25% / 速胜 +15% / 强敌或高危 +20%）。
export function computeSurvivalBattlePoints({
    tier = 'normal',
    combatId = '',
    hpLost = 0,
    turns = null,
    highDanger = false,
} = {}) {
    const cleanTier = SURVIVAL_POINTS_ECONOMY.battlePointsRange[tier] ? tier : 'normal';
    const [min, max] = SURVIVAL_POINTS_ECONOMY.battlePointsRange[cleanTier];
    const base = min + (hash32(`igs-surv-win:${combatId ?? ''}`) % (max - min + 1));
    const bonuses = [];
    if (Number(hpLost) === 0) {
        bonuses.push({ id: 'flawless', label: '无伤完胜', pct: 25, amount: Math.round(base * 0.25) });
    }
    if (Number.isFinite(Number(turns)) && Number(turns) > 0 && Number(turns) <= 3) {
        bonuses.push({ id: 'fast', label: '速胜突击', pct: 15, amount: Math.round(base * 0.15) });
    }
    if (cleanTier === 'elite' || cleanTier === 'boss' || highDanger === true) {
        bonuses.push({
            id: 'tough',
            label: cleanTier === 'boss' ? '首领强敌' : (cleanTier === 'elite' ? '精英强敌' : '高危区作战'),
            pct: 20,
            amount: Math.round(base * 0.2),
        });
    }
    const total = base + bonuses.reduce((sum, item) => sum + item.amount, 0);
    return { tier: cleanTier, base, bonuses, total };
}

// 1A 战斗胜利必得废土基础物资缴获（按敌人档位与战斗 ID 确定性生成）。
export function computeSurvivalVictorySpoils({ tier = 'normal', combatId = '' } = {}) {
    const cleanTier = SURVIVAL_POINTS_ECONOMY.battlePointsRange[tier] ? tier : 'normal';
    const h = hash32(`igs-surv-spoils:${cleanTier}:${combatId ?? ''}`);
    const resources = {};
    if (cleanTier === 'boss') {
        resources.scrap = 5 + (h % 3);
        resources.food = 3 + ((h >>> 3) % 2);
        resources.water = 3 + ((h >>> 5) % 2);
        resources.medicine = 2;
        resources.component = 2;
        resources.alloy = 2 + ((h >>> 7) % 2);
        resources.fuel = 2;
    } else if (cleanTier === 'elite') {
        resources.scrap = 3 + (h % 3);
        resources.food = 2 + ((h >>> 3) % 2);
        resources.water = 2 + ((h >>> 5) % 2);
        resources.medicine = 1 + ((h >>> 7) % 2);
        resources.component = 1 + ((h >>> 9) % 2);
    } else {
        resources.scrap = 2 + (h % 3);
        resources.food = 2 + ((h >>> 3) % 2);
        resources.water = 2 + ((h >>> 5) % 2);
    }
    const items = Object.entries(resources)
        .filter(([, amt]) => Number(amt) > 0)
        .map(([resource, amount]) => ({
            resource,
            label: SPOIL_RESOURCE_LABELS[resource] || resource,
            amount,
        }));
    return { tier: cleanTier, resources, items };
}

const WASTELAND_KEEPSAKES = Object.freeze([
    { name: '锈蚀铜怀表', origin: '从敌军首领衣袋里翻出的停摆怀表，或许能卖给行商换些积分。' },
    { name: '旧世军用徽章', origin: '磨损严重的金属肩章，见证着荒原上曾经的秩序。' },
    { name: '密封燃油打火机', origin: '刻着模糊公路编号的黄铜打火机，擦拭后依然能点出火苗。' },
    { name: '老式胶片相机', origin: '镜头微裂但机身完好，里面还留着半卷未冲洗的胶片。' },
]);

function pickFrom(list, seed) {
    if (!Array.isArray(list) || !list.length) return null;
    return list[hash32(seed) % list.length];
}

function cloneCardForSlot(card) {
    if (!card) return null;
    return JSON.parse(JSON.stringify(card));
}

// 这里只选废土适配的战术和称谓。职业权限、费用、升级和数值仍由原版模板与预算裁定。
const TACTICS = {
    warrior: ['铆锤', 'rampage', 'heavy-blade', 'momentum'],
    guardian: ['盾墙', 'hunker', 'bodyguard', 'bramble'],
    ranger: ['哨线', 'quarry-mark', 'snare', 'nock'],
    assassin: ['暗巷', 'gut', 'venom', 'garrote'],
    mage: ['脉冲', 'zap', 'chill', 'flare'],
    priest: ['野战', 'consecrate', 'aftercare', 'mend'],
    summoner: ['机犬', 'bone-call', 'doom-mark', 'spikes'],
    bard: ['短波', 'tempo', 'foretell', 'serene'],
};
const TACTIC_NAMES = {
    strike: '突击', guard: '掩护', quick: '快打', bash: '反制', cripple: '压制', rend: '破甲',
    rampage: '追打', 'heavy-blade': '重砸', momentum: '连击', hunker: '固守', bodyguard: '护送', bramble: '反刺',
    'quarry-mark': '校射', snare: '绊索', nock: '集火', gut: '补刀', venom: '毒刃', garrote: '绞索',
    zap: '放电', chill: '冷却', flare: '调谐', consecrate: '补给', aftercare: '护理', mend: '包扎',
    'bone-call': '增援', 'doom-mark': '追踪', spikes: '刺甲', tempo: '中继', foretell: '侦听', serene: '静默',
};

function tacticKeys(archetype) {
    if (!Object.hasOwn(TACTICS, archetype)) return [];
    return [...TACTICS[archetype].slice(1), 'strike', 'guard', 'quick', 'bash', 'cripple', 'rend']
        .filter(key => templateAllowedFor(key, archetype));
}

function wastelandText(raw, isName = false) {
    if (typeof raw !== 'string') return '';
    const text = localizeCombatText(raw.trim().replace(/\s+/g, ''), 'wasteland');
    if (/霜珠|法珠|圣辉|骷髅|魔法|魔力|法术|法师|牧师|咒语|法杖|魔杖|圣光|神圣|亡灵|死灵|精灵|妖精|恶魔|召唤|巫师|巫术|符文|神谕|龙息|仙术|奥术|灵魂|[<>\[\]{}]/u.test(text)) return '';
    if (isName) return /^[\p{Script=Han}]{2,10}$/u.test(text) ? text : '';
    return text.slice(0, 24);
}

function validTactic(card) {
    return !forbiddenCombos(card).length && !forbiddenCombos(upgradedCardFace(card)).length && normalizeCard(card).ok;
}

// 只缝合八职业共有的轻组件。同步从两张牌面扣减主效果，保留原升级增量；
// 自定义形状不能再宣称与原模板逐字段一致，改由 normalizeCard 校验两面预算。
const RIDERS = [...DOMAIN_STITCH_RIDERS.话术, DOMAIN_STITCH_RIDERS.应变.find(e => e.op === 'block')];
function mixTactic(base, seed) {
    const index = base.effects.findIndex(e => ['damage', 'block'].includes(e.op) && e.amount > 1);
    if (index < 0 || !base.upgraded.effects || base.effects.length >= 4) return base;
    const start = hash32(`${seed}|rider`) % RIDERS.length;
    for (let i = 0; i < RIDERS.length; i++) {
        const rider = RIDERS[(start + i) % RIDERS.length];
        if (base.effects.some(e => e.op === rider.op && e.status === rider.status)) continue;
        const main = base.effects[index];
        for (const ratio of [0.15, 0.25, 0.35]) {
            const cut = Math.max(1, Math.round(main.amount * ratio));
            const append = effects => [...effects.map((e, j) => j === index ? { ...e, amount: e.amount - cut } : e), { ...rider }];
            const candidate = { ...base, effects: append(base.effects), upgraded: { ...base.upgraded, effects: append(base.upgraded.effects) } };
            delete candidate.upgradeModel;
            if (validTactic(candidate)) return candidate;
        }
    }
    return base;
}

function resolveTactic({ archetype, rarity = 'common', cost = 1, seed = '', templateKey, name }) {
    const keys = tacticKeys(archetype);
    if (!keys.length) return null;
    const start = hash32(`${seed}|tactic`) % keys.length;
    const mix = ['rare', 'epic', 'mythic'].includes(rarity);
    let fallback = null;
    for (let i = 0; i < keys.length; i++) {
        const key = keys[(start + i) % keys.length];
        if (templateKey && templateKey !== key) continue;
        const solved = solveCardTemplate(key, cost, rarity);
        if (!solved?.upgraded) continue;
        const id = `surv_tpl_${archetype}_${hash32(`${seed}|${cost}|${rarity}`).toString(36)}`;
        const title = wastelandText(name, true) || TACTICS[archetype][0] + TACTIC_NAMES[key];
        const base = { id, name: title, archetype, rarity, cost, ...solved };
        if (!validTactic(base)) continue;
        const card = mix ? mixTactic(base, id) : base;
        const result = { card, templateKey: key };
        if (!mix || card !== base) return result;
        fallback ??= result;
    }
    return fallback;
}

export function buildSurvivalTemplateCard(options = {}) {
    return resolveTactic(options)?.card ?? null;
}

// 同一白名单、一次副模型请求；未选中、超时、取消或坏 JSON 都不触碰本地牌。
async function requestCardNames(entries, { state, archetype, biome, title, llm, signal, timeoutMs }) {
    if (!entries.length || !llm?.request || signal?.aborted) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    let timer;
    try {
        const occupation = Object.values(SURVIVAL_OCCUPATION_STARTERS).find(spec => spec.archetype === archetype)?.id;
        if (!occupation) return null;
        const cards = entries.map(({ key, slot: { card } }) => ({
            key, cost: card.cost, rarity: card.rarity,
            templates: tacticKeys(archetype).filter(k => solveCardTemplate(k, card.cost, card.rarity)?.upgraded),
        }));
        const prompt = {
            recall: { state, entities: [title, biome, occupation], query: [title, biome, occupation].filter(Boolean).join(' ') },
            system: '按废土地标与遭遇命名战术牌，禁止玄幻。仅JSON：{"cards":[{"key":"原key","name":"2-6字中文卡名","template":"可省略，仅选该牌templates","origin":"24字内废土来历"}]}',
            user: JSON.stringify({ occupation, biome, title, cards }),
        };
        signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(abort, timeoutMs);
        const raw = await Promise.race([
            new Promise(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true })),
            llm.request(prompt, { signal: controller.signal, leaseKey: 'survival-card-names', max_tokens: 120 + cards.length * 100 }),
        ]);
        if (controller.signal.aborted || typeof raw !== 'string' || raw.length > 8000) return null;
        const reply = JSON.parse(raw);
        if (!Array.isArray(reply?.cards)) return null;
        const named = {};
        for (const item of reply.cards) {
            const entry = cards.find(c => c.key === item?.key);
            if (!entry || named[entry.key]) continue;
            const name = wastelandText(item.name, true);
            if (!name) continue;
            const template = entry.templates.includes(item.template) ? item.template : null;
            named[entry.key] = { name, template, origin: wastelandText(item.origin) };
        }
        return Object.keys(named).length ? named : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}

// 名称映射也可能来自重放；永不接纳模型传入的数值、职业、ID 或卡面。
export function namedTemplateSlot(slot, data) {
    if (!slot?.templateRandom || !slot.card || !data) return slot;
    const name = wastelandText(data.name, true);
    if (!name) return slot;
    const { id, archetype, cost, rarity } = slot.card;
    const replacement = data.template && data.template !== slot.templateKey
        ? buildSurvivalTemplateCard({ archetype, cost, rarity, seed: id, templateKey: data.template, name }) : null;
    const mark = slot.marks?.[0]?.inscription;
    const change = replacement && (!mark || (inscribable(replacement, mark) && inscribable(upgradedCardFace(replacement), mark)));
    const card = { ...(change ? replacement : slot.card), id, name };
    const origin = wastelandText(data.origin) || slot.origin;
    if (!change && slot.name === name && slot.origin === origin) return slot;
    return { ...slot, card, name, origin, choices: [card], templateKey: change ? data.template : slot.templateKey };
}

export async function hydrateOfferWithLlmCards(offer, { state, archetype, biome, encounterTitle, llm, signal, timeoutMs = 5500 } = {}) {
    const entries = [];
    for (const [set, slots] of [['main', offer?.slots], ['reserve', offer?.reserve]]) {
        slots?.forEach((slot, i) => {
            if (slot?.templateRandom && slot.card?.archetype === archetype) entries.push({ key: `${set}:${i}`, slot });
        });
    }
    const named = await requestCardNames(entries, { state, archetype, biome, title: encounterTitle, llm, signal, timeoutMs });
    if (!named || signal?.aborted) return offer;
    const update = (slots, set) => slots.map((slot, i) => namedTemplateSlot(slot, named[`${set}:${i}`]));
    return { ...offer, slots: update(offer.slots, 'main'), ...(offer.reserve ? { reserve: update(offer.reserve, 'reserve') } : {}) };
}

export async function planSpireLlmCardNames({ state, archetype, biome, destName, spireMap, llm, signal, timeoutMs = 5500 } = {}) {
    const entries = [];
    for (const node of spireMap?.floors?.flat() || []) {
        if (node.kind !== 'merchant') continue;
        for (const { slot, sold } of node.stock.goods) {
            if (!sold && slot.templateRandom && slot.card.archetype === archetype) entries.push({ key: slot.card.id, slot });
        }
    }
    return requestCardNames(entries, { state, archetype, biome, title: `${destName}的游商车队`, llm, signal, timeoutMs });
}

// 1A 单层明牌卡牌槽：每槽仅直出 1 张确定明牌（彻底取消二层 3 选 1 展开），附带可分解积分 dismantlePoints。
function materializeCardSlot(slot, seed, heroView) {
    const archetype = slot.archetype || heroView?.classProfile?.archetype || 'warrior';
    const classPool = fixedClassPool(archetype);
    // 原版候选可能含中立牌；单槽按顺序取本职业候选，缺额仍从同一池补齐。
    const pool = classPool.length ? classPool : FIXED_GENERAL_CARDS;
    const lootRarities = new Set(['common', 'uncommon', 'rare']);

    const fixedIds = Array.isArray(slot.fixedIds) ? slot.fixedIds : [];
    const random = !fixedIds.length && (slot.randomAt !== undefined || ['epic', 'mythic'].includes(slot.rarity))
        ? resolveTactic({ archetype, rarity: slot.rarity, cost: slot.cost, seed: `${seed}|card|${slot.index}` }) : null;
    let primary = random?.card;
    for (const id of fixedIds) {
        const c = pool.find(card => card.id === id);
        if (c && lootRarities.has(c.rarity)) {
            primary = cloneCardForSlot(c);
            break;
        }
    }

    if (!primary) {
        const fallbackPool = pool.filter((c) => lootRarities.has(c.rarity));
        const rarityFirst = fallbackPool.filter((c) => c.rarity === slot.rarity);
        const candidates = rarityFirst.length ? rarityFirst : fallbackPool;
        if (candidates.length) {
            primary = cloneCardForSlot(candidates[hash32(`${seed}|card-single|${slot.index}`) % candidates.length]);
        }
    }

    if (!primary) return null;
    if (!random) primary.name = localizeCombatCardName(primary, 'wasteland');
    const choices = [primary];
    const resolvedRarity = primary.rarity;
    const count = slot.inscribe ?? slot.inscribeCount;
    const marks = count > 0 ? planRewardMarks(choices, `${seed}|${slot.index}`, count) : undefined;
    const dismantlePoints = cardDismantlePointsFor(resolvedRarity);
    return {
        index: slot.index,
        kind: 'card',
        rarity: resolvedRarity,
        name: String(primary.name || '战术卡牌').slice(0, 20),
        origin: '战后实战感悟与战术手册'.slice(0, 30),
        card: primary,
        choices,
        ...(random ? { templateRandom: true, templateKey: random.templateKey } : {}),
        dismantlePoints,
        ...(marks ? { marks } : {}),
        ...(slot.upgradeNoDamage === true ? { upgradeNoDamage: true } : {}),
    };
}

function materializeGearSlot(slot, seed, encounterTitle = '') {
    const gSlot = slot.gearSlot || 'weapon';
    if (gSlot === 'treasure' && slot.relic?.relicId) {
        const resolved = resolveRelic(slot.relic.relicId, slot.relic.model);
        const desc = String(relicText(slot.relic) || resolved?.description || '荒原深处发掘的奇异遗物。').slice(0, 80);
        const gearName = String(resolved?.name || '荒原遗物').slice(0, 20);
        return {
            index: slot.index,
            kind: 'gear',
            rarity: slot.rarity || 'rare',
            name: gearName,
            origin: (encounterTitle ? `于「${encounterTitle}」缴获` : '战后废墟缴获').slice(0, 30),
            gear: {
                gearId: `rel_${slot.relic.relicId}_${slot.relic.model}_${hash32(`${seed}|${slot.index}`) % 9999}`,
                name: gearName,
                slot: 'treasure',
                description: desc,
                rarity: slot.rarity || 'rare',
                relic: { relicId: slot.relic.relicId, model: slot.relic.model },
            },
        };
    }

    const pool = WASTELAND_GEAR_CATALOG[gSlot] || WASTELAND_GEAR_CATALOG.weapon;
    const tpl = pickFrom(pool, `${seed}|gear|${slot.index}`) || pool[0];
    const suffix = hash32(`${seed}|gid|${slot.index}`).toString(36).slice(0, 5);
    return {
        index: slot.index,
        kind: 'gear',
        rarity: slot.rarity || 'common',
        name: tpl.name.slice(0, 20),
        origin: (encounterTitle ? `于「${encounterTitle}」缴获` : '战后废墟缴获').slice(0, 30),
        gear: {
            gearId: `${tpl.id}_${suffix}`,
            name: tpl.name.slice(0, 20),
            slot: gSlot === 'treasure' ? 'accessory' : gSlot,
            passive: JSON.parse(JSON.stringify(tpl.passive)),
            description: tpl.description.slice(0, 80),
            rarity: slot.rarity || 'common',
            bonus: { ...tpl.bonus },
        },
    };
}

function materializeItemSlot(slot, seed, encounterTitle = '') {
    const tpl = slot.template || pickFrom(WASTELAND_ITEM_CATALOG, `${seed}|item|${slot.index}`) || WASTELAND_ITEM_CATALOG[0];
    return {
        index: slot.index,
        kind: 'item',
        rarity: slot.rarity || 'common',
        name: tpl.name.slice(0, 20),
        origin: (encounterTitle ? `于「${encounterTitle}」回收` : '战后回收补给').slice(0, 30),
        item: {
            itemId: tpl.id,
            name: tpl.name.slice(0, 20),
            count: tpl.count || 1,
            effects: JSON.parse(JSON.stringify(tpl.effects)),
            description: tpl.description.slice(0, 80),
        },
    };
}

function materializeKeepsakeSlot(slot, seed, encounterTitle = '') {
    const tpl = pickFrom(WASTELAND_KEEPSAKES, `${seed}|ks|${slot.index}`) || WASTELAND_KEEPSAKES[0];
    return {
        index: slot.index,
        kind: 'keepsake',
        rarity: slot.rarity || 'common',
        name: tpl.name.slice(0, 20),
        origin: tpl.origin.slice(0, 30),
        ...(slot.junk === true ? { junk: true } : {}),
    };
}

function materializeSlot(slot, seed, heroView, encounterTitle = '') {
    if (slot.kind === 'card') {
        const cardSlot = materializeCardSlot(slot, seed, heroView);
        if (cardSlot) return cardSlot;
        return materializeItemSlot({ ...slot, kind: 'item' }, seed, encounterTitle);
    }
    if (slot.kind === 'inscribe' && slot.cardId && slot.copyId && slot.inscription) {
        const cardName = String(localizeCombatCardName(slot.cardName, 'wasteland') || slot.cardId).slice(0, 20);
        return {
            index: slot.index,
            kind: 'inscribe',
            rarity: slot.rarity || 'uncommon',
            name: INSCRIPTION_LABELS[slot.inscription].slice(0, 20),
            origin: `为「${cardName}」铭刻强化`.slice(0, 30),
            inscription: slot.inscription,
            cardId: slot.cardId,
            copyId: slot.copyId,
            cardName,
        };
    }
    if (slot.kind === 'gear') return materializeGearSlot(slot, seed, encounterTitle);
    if (slot.kind === 'item') return materializeItemSlot(slot, seed, encounterTitle);
    return materializeKeepsakeSlot(slot, seed, encounterTitle);
}

function materializeSlotGroup(plannedSlots, seed, heroView, encounterTitle = '') {
    const list = (Array.isArray(plannedSlots) ? plannedSlots : []).map((slot) => materializeSlot(slot, seed, heroView, encounterTitle));
    // 生存版保底机制：每组翻牌至少含 1 个单卡明牌槽位，让玩家每场战斗都有稳定肉鸽构筑（收卡或分解换积分）正反馈
    if (list.length > 0 && !list.some((s) => s.kind === 'card')) {
        const replaceIdx = list.findIndex((s) => s.kind === 'keepsake');
        const idx = replaceIdx >= 0 ? replaceIdx : 0;
        const cardSlot = materializeCardSlot({
            index: idx,
            kind: 'card',
            rarity: list[idx]?.rarity || 'common',
            randomAt: randomCardAt(seed, idx),
            archetype: heroView?.classProfile?.archetype || 'warrior',
        }, `${seed}|guaranteed-card`, heroView);
        if (cardSlot) list[idx] = cardSlot;
    }
    return list.map((slot, idx) => ({ ...slot, index: idx }));
}

export function buildPurgeCardRows(deckEntries, catalog) {
    return (deckEntries || []).filter((row) => row.copyId).map((row) => {
        const definition = catalog?.get?.(row.cardId) || {};
        const card = row.upgraded ? upgradedCardFace(definition) : definition;
        const keywords = Object.fromEntries(PURGE_KEYWORD_KEYS.filter((k) => card[k] !== undefined && card[k] !== false).map((k) => [k, card[k]]));
        return {
            copyId: row.copyId,
            cardId: row.cardId,
            name: localizeCombatCardName(card, 'wasteland') || row.cardId,
            type: card.type || '',
            cost: card.cost ?? '',
            rarity: card.rarity || '',
            effects: card.effects || [],
            ...(row.upgraded ? { upgraded: true } : {}),
            ...(row.bonus ? { bonus: row.bonus } : {}),
            ...(row.inscription ? { inscription: row.inscription } : {}),
            ...(Object.keys(keywords).length ? { keywords } : {}),
        };
    });
}

export function buildUpgradeCardRows(rows, catalog) {
    return (rows || []).map((row) => {
        const card = catalog?.get?.(row.cardId) || {};
        const after = upgradedCardFace(card);
        const keywords = Object.fromEntries(PURGE_KEYWORD_KEYS.filter((k) => card[k] !== undefined && card[k] !== false).map((k) => [k, card[k]]));
        const upKeywords = Object.fromEntries(PURGE_KEYWORD_KEYS.filter((k) => after[k] !== undefined && after[k] !== false).map((k) => [k, after[k]]));
        return {
            copyId: row.copyId,
            cardId: row.cardId,
            name: localizeCombatCardName(card, 'wasteland') || row.cardId,
            type: card.type || '',
            rarity: card.rarity || '',
            cost: card.cost ?? '',
            effects: card.effects || [],
            upCost: after.cost ?? '',
            upEffects: after.effects || [],
            upKeywords,
            ...(row.bonus ? { bonus: row.bonus } : {}),
            ...(row.inscription ? { inscription: row.inscription } : {}),
            ...(Object.keys(keywords).length ? { keywords } : {}),
        };
    });
}

// 规划一场生存胜利的完整翻牌奖励上下文（含 1A 单层明牌/废土物资缴获、2A 积分提档加分明细）
export function buildSurvivalFlipContext({
    combatId,
    reportId = reportIdFor(String(combatId || '')),
    tier = 'normal',
    enemyTiers = ['normal'],
    encounterTitle = '',
    heroView = null,
    heroName = '主角',
    hpLost = 0,
    turns = null,
    highDanger = false,
    seedKey = '',
} = {}) {
    if (!heroView || heroView.kind !== 'deck-character') return null;
    const effectiveSeed = seedKey || String(combatId || 'surv-combat');
    const planned = planRewardSlots({
        combatId: String(combatId),
        randomKey: effectiveSeed,
        tier,
        enemyTiers: Array.isArray(enemyTiers) && enemyTiers.length ? enemyTiers : [tier],
        character: heroView,
        inscribe: true,
        candidates: true,
    });
    const offerRaw = {
        combatId: String(combatId),
        randomKey: effectiveSeed,
        tier: planned.tier,
        exp: planned.exp,
        reveal: planned.links?.reveal || 0,
        slots: materializeSlotGroup(planned.slots, `${effectiveSeed}|main`, heroView, encounterTitle),
        reserve: materializeSlotGroup(planned.reserve, `${effectiveSeed}|reserve`, heroView, encounterTitle),
        ...(planned.flipRelics?.length ? { flipRelics: planned.flipRelics } : {}),
        ...(planned.traitBias ? { traitBias: planned.traitBias } : {}),
        ...(planned.traitFlip ? { traitFlip: planned.traitFlip } : {}),
        ...(planned.traitHeld?.length ? { traitHeld: planned.traitHeld } : {}),
    };
    const offer = settleRewardOffer(offerRaw, hpLost);
    const resolvedTier = offer.tier || 'normal';
    const pointsBreakdown = computeSurvivalBattlePoints({
        tier: resolvedTier,
        combatId: String(combatId),
        hpLost,
        turns,
        highDanger,
    });
    const winPoints = pointsBreakdown.total;
    const spoils = computeSurvivalVictorySpoils({ tier: resolvedTier, combatId: String(combatId) });
    const currentPoints = (Number(heroView.points) || 0) + winPoints;
    const survivalPricing = SURVIVAL_POINTS_ECONOMY.pricing;

    const victorySummary = {
        exp: Math.max(10, Number(offer.exp) || 25),
        pointsBreakdown,
        spoils,
    };

    return {
        combatId: String(combatId),
        reportId,
        offer,
        winPoints,
        pointsBreakdown,
        spoils,
        victorySummary,
        rerollCost: survivalPricing.reroll,
        points: currentPoints,
        payer: true,
        characterId: heroView.id,
        character: heroView.name || heroName,
        heroName: heroView.name || heroName,
        hpLost,
        purge: null,
        upgrade: null,
        freeReroll: false,
    };
}

// 生成标记只服务于后台命名，不属于原版 offer / loot 的严格存档字段。
function ledgerSlot(slot) {
    if (!slot.templateRandom) return slot;
    const { templateRandom, templateKey, ...stored } = slot;
    return stored;
}

// 将本场生存胜利的经验/胜场、积分（含单卡分解换积分）、翻牌战利品编码为标准零层 IGS ledger 条目
export function buildSurvivalCombatLedgerEntries({
    flipContext,
    loot = null,
    turnId = 'root',
    now = Date.now(),
} = {}) {
    if (!flipContext || !flipContext.characterId) return [];
    const { combatId, reportId, offer, characterId, winPoints } = flipContext;
    const baseOcc = (hash32(`surv-occ|${combatId}|${reportId}`) % 9000) + 10;
    const mkAnchor = (offset) => ({
        turnId: String(turnId || 'root'),
        tagHash: SURVIVAL_COMBAT_TAG_HASH,
        occurrence: baseOcc + offset,
    });
    const safePrefix = String(reportId || combatId).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32);
    const entries = [];

    // 1. 奖励单 offer
    entries.push({
        id: `soffer_${safePrefix}`,
        type: 'offer',
        character: characterId,
        anchor: mkAnchor(1),
        payload: { ...offer, slots: offer.slots.map(ledgerSlot), ...(offer.reserve ? { reserve: offer.reserve.map(ledgerSlot) } : {}) },
        createdAt: now,
    });

    // 2. 战斗胜利经验与胜场计数
    entries.push({
        id: `sexp_${safePrefix}`,
        type: 'exp',
        character: characterId,
        anchor: mkAnchor(2),
        payload: {
            amount: Math.max(10, Number(offer.exp) || 25),
            reason: `战斗:${reportId}`,
        },
        createdAt: now + 1,
    });

    // 3. 战斗胜利积分（含 1A 单卡分解换取的积分，避免拆分成多条冲突或漏记）
    const isCardDismantled = Boolean(loot?.slot?.kind === 'card' && loot?.pick === 'skip');
    const dismantleGain = isCardDismantled
        ? Math.max(0, Math.floor(Number(loot.slot.dismantlePoints) || cardDismantlePointsFor(loot.slot.rarity)))
        : 0;
    const totalPointsGain = Math.max(0, (Number(winPoints) || 0) + dismantleGain);
    if (totalPointsGain > 0) {
        entries.push({
            id: `spts_${safePrefix}`,
            type: 'battle-points',
            character: characterId,
            anchor: mkAnchor(3),
            payload: {
                amount: totalPointsGain,
                tier: offer.tier || 'normal',
                combatId: String(combatId),
                reportId,
            },
            createdAt: now + 2,
        });
    }

    // 4. 翻牌选中战利品（单卡收进卡组或分解 / 装备 / 遗物 / 刻印 / 统一道具 / 杂物）
    if (loot && loot.slot) {
        const reserved = loot.set === 'reserve';
        const rerollUnitCost = Number.isFinite(Number(flipContext.rerollCost))
            ? Number(flipContext.rerollCost)
            : SURVIVAL_POINTS_ECONOMY.pricing.reroll;
        const cost = reserved ? (flipContext.freeReroll ? 0 : rerollUnitCost) : 0;
        entries.push({
            id: `sloot_${safePrefix}`,
            type: 'loot',
            character: characterId,
            anchor: mkAnchor(4),
            payload: {
                combatId,
                reportId,
                set: loot.set,
                slot: ledgerSlot(loot.slot),
                cost,
                ...(loot.pick !== undefined ? { pick: loot.pick } : {}),
                ...(loot.slot.kind === 'card' && loot.pick !== 'skip' ? { added: true } : {}),
            },
            createdAt: now + 3,
        });
    }

    return entries;
}

function randomCardAt(seed, index) {
    return hash32(`${seed}|spire-card|${index}`) / 2 ** 32 < REWARD_RANDOM_CARD_SHARE ? 0 : undefined;
}

// 商店与奇遇使用同一批可在战斗账本重放的真实卡牌、装备和战术道具。
export function spireReward(kind, seed, index = 0, rarity = 'rare', archetype = 'warrior') {
    if (kind === 'card') return materializeCardSlot({ index, rarity, archetype, randomAt: randomCardAt(seed, index) }, seed);
    if (kind === 'keepsake') return materializeKeepsakeSlot({ index, rarity, junk: true }, seed);
    return materializeGearSlot({ index, gearSlot: kind, rarity }, seed, '荒野');
}

export function createMerchantStock(seed, archetype = 'warrior') {
    const rng = createSeededRng(seed);
    const randomIndex = createSeededRng(`${seed}|merchant-card`).int(0, 2);
    const cards = ['common', 'uncommon', 'rare'].map((rarity, index) =>
        materializeCardSlot({ index, rarity, archetype, randomAt: index === randomIndex ? 0 : undefined }, seed));
    const gear = ['weapon', 'armor', 'accessory'];
    gear.splice(rng.int(0, 2), 1);
    const equipment = gear.map((kind, i) => spireReward(kind, seed, i, 'uncommon'));
    const pool = [...WASTELAND_ITEM_CATALOG];
    const supplies = Array.from({ length: 3 }, (_, index) => {
        const [template] = pool.splice(rng.int(0, pool.length - 1), 1);
        return materializeItemSlot({ index, template }, seed);
    });
    return { cards, equipment, supplies, purgePrice: SURVIVAL_POINTS_ECONOMY.pricing.purgeBase, purgeUsed: false };
}

export function spireBagItem(slot) {
    if (!['gear', 'item', 'keepsake'].includes(slot?.kind)) return null;
    const detail = slot.gear || slot.item || {};
    return { name: slot.name, kind: slot.kind, slot: detail.slot, weight: detail.weight ?? slot.weight,
        count: detail.count || 1, reward: slot };
}

export function spireDeckChoices(hero) {
    return {
        points: hero?.points || 0,
        upgrades: buildUpgradeCardRows(upgradableRows(hero), hero?.catalog),
        removals: hero?.deckEntries?.length > COMBAT_RULES.deckMin
            ? buildPurgeCardRows(hero.deckEntries, hero.catalog).filter(row => row.rarity !== 'signature') : [],
    };
}

// 每个节点服务一个稳定条目。复用原生账本载荷的 reportId 标明服务来源，battle 记录所在层。
export function buildSpireLedgerEntries(hero, expId, transactions, turnId, now = Date.now()) {
    const entries = [];
    let balance = hero.points || 0;
    for (const tx of transactions) {
        const combatId = `spire-room:${expId}:${tx.id}`;
        const reportId = reportIdFor(combatId);
        const add = (type, payload) => entries.push({ id: `${combatId}:${type}`, type, character: hero.id,
            anchor: { turnId, tagHash: SURVIVAL_COMBAT_TAG_HASH, occurrence: entries.length + 1 },
            createdAt: now + entries.length, payload });
        if (tx.points > 0) {
            add('battle-points', { amount: tx.points, tier: 'normal', combatId, reportId });
            balance += tx.points;
        }
        if (tx.cost > balance) return { ok: false, reason: 'combat-points-insufficient', message: '生存积分不足' };
        balance -= tx.cost || 0;
        if (tx.action) {
            const upgrade = tx.action === 'upgrade';
            const row = spireDeckChoices(hero)[upgrade ? 'upgrades' : 'removals'][tx.index];
            if (!row) return { ok: false, reason: 'spire-card-missing', message: '卡牌不可用' };
            const { cardId, copyId } = row;
            if (upgrade) add('card-upgrade', { cardId, copyId, battle: tx.floor, reportId: 'spire-rest' });
            else add('purge', { copyId, cost: tx.cost, battle: tx.floor, reportId: 'spire-merchant' });
        } else if (tx.slot) {
            const slot = ledgerSlot(tx.slot);
            const card = slot.kind === 'card';
            if (card && (hero.owned?.get(slot.card.id) || 0) >= cardCopyLimit(slot.rarity)) {
                return { ok: false, reason: 'combat-loot-copy-limit', message: '同名卡已满' };
            }
            add('loot', { combatId, reportId, set: 'main', slot, cost: tx.cost || 0,
                ...(card ? { pick: 0, added: true } : tx.cost ? { pick: 'skip' } : {}) });
        }
    }
    return { ok: true, entries };
}

// 3A 主角随身背包投影（严格只含个人装备/遗物与兵工厂锻造装、统一战术战备袋、战利品杂物；绝不混入 camp.resources 基地大宗物资）
export function buildSurvivalHeroInventoryView(heroView, preview = null) {
    if (!heroView || heroView.kind !== 'deck-character') return null;
    const camp = preview?.camp || null;
    const slots = heroView.gear?.slots || {};
    const clonedSlots = {
        weapon: slots.weapon ? { ...slots.weapon } : null,
        armor: slots.armor ? { ...slots.armor } : null,
        accessory: slots.accessory ? { ...slots.accessory } : null,
        treasure: Array.isArray(slots.treasure) ? slots.treasure.map((g) => (g ? { ...g } : g)) : [],
    };
    const bagGear = (heroView.gear?.bag || []).map((g) => ({
        ...g,
        count: Number.isSafeInteger(g.count) ? g.count : 1,
    }));

    // 背包只读；维修、拆解均由营地账本处理。
    for (const gear of listForgedGear(camp)) {
        const recipe = getArmoryForgeRecipe(gear.gearId);
        bagGear.push({
            ...gear,
            gearId: `forged_${gear.gearId}`,
            rarity: gear.quality,
            description: [gear.qualityLabel, `耐久 ${gear.durability}/${gear.maxDurability}`,
                gear.broken ? '已损毁' : recipe?.description].filter(Boolean).join(' · '),
            count: 1,
            forged: true,
            unsellable: true,
        });
    }

    const unifiedItems = mergeUnifiedTacticalBag(camp?.tacticalBag || null, heroView.items || []).map((it) => ({
        itemId: it.itemId,
        name: it.name,
        count: it.count,
        ledgerCount: it.ledgerCount,
        campCount: it.campCount,
        effects: it.effects,
        description: it.description,
        sourceLabel: it.campCount > 0 && it.ledgerCount > 0
            ? `战备袋（营地${it.campCount}+随身${it.ledgerCount}）`
            : (it.campCount > 0 ? '营地战备袋' : '随身战备袋'),
    }));

    const soldIds = new Set(Array.isArray(preview?.diplomacy?.soldKeepsakeIds) ? preview.diplomacy.soldKeepsakeIds : []);
    const collection = (heroView.collection || [])
        .filter((k) => k && !soldIds.has(k.lootId || k.itemId))
        .map((k) => ({
            ...k,
            itemId: k.itemId || k.lootId || '',
            lootId: k.lootId || k.itemId || '',
            count: Number.isSafeInteger(k.count) ? k.count : 1,
        }));

    return {
        ok: true,
        zeroLayer: true,
        pointsLabel: '战斗积分',
        gear: { slots: clonedSlots, bag: bagGear },
        items: unifiedItems,
        collection,
        others: [],
        points: Number(heroView.points) || 0,
    };
}
