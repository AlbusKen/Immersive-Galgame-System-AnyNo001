// 据点后勤反哺战斗纯函数引擎（Phase 2：借《生息演算》&《最后的咒语》）：
// 1. 战前热餐（hot_meal）：消耗口粮+净水，赋予下一场战斗全员最大生命 +14 且首回合能量 +1 的一次性备战增益；
// 2. 便携战术军备：按配方 ID 存入 camp.tacticalBag，按 supplyKey 折算探险补给，
//    开战自动装入 IGS 战斗道具栏，战后按 combat-report.used 精确扣减消耗！
// 严禁导入 visual / host / core。

import { resolveCampResourceId } from './survivor-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';

function tacticalRecipe({ id, name, description, effects, ...spec }) {
    const itemId = `craft_${id}`;
    return {
        id, name, description, kind: 'item', itemId, ...spec,
        combatItem: { itemId, name, description, effects },
    };
}

export const CAMP_CRAFT_RECIPES = Object.freeze([
    {
        id: 'hot_meal',
        name: '战前热餐',
        kind: 'buff',
        shortTag: '全员 HP+14 · 首回合+1费',
        description: '火塘现煮热汤配干粮：下一场战斗全员最大生命 +14、主角首回合能量 +1（战后消耗）。',
        cost: { food: 3, water: 2 },
        maxStack: 1,
        battleBuff: {
            id: 'hot_meal',
            name: '热餐饱腹',
            maxHpBonus: 14,
            startEnergy: 1,
        },
    },
    tacticalRecipe({
        id: 'cloth_bandage', name: '布条绷带', supplyKey: 'bandage',
        shortTag: '回复12生命', description: '用浸药布条包扎伤口，恢复 12 点生命。',
        cost: { wood: 2, medicine: 1 }, maxStack: 5,
        effects: [{ op: 'heal', amount: 12, target: 'self' }],
    }),
    tacticalRecipe({
        id: 'trail_ration', name: '行军干粮', supplyKey: 'ration',
        shortTag: '回复6生命 · 格挡+4', description: '补充体力，恢复 6 点生命并获得 4 点格挡。',
        cost: { food: 2, wood: 1 }, maxStack: 5,
        effects: [{ op: 'heal', amount: 6, target: 'self' }, { op: 'block', amount: 4, target: 'self' }],
    }),
    {
        id: 'frag_grenade',
        requiredTechId: 'mil_blackpowder_incendiary',
        requiredBlueprintId: 'bp_frag_grenade',
        supplyKey: 'grenade',
        name: '废土破片雷',
        kind: 'item',
        itemId: 'craft_frag_grenade',
        shortTag: '全体14伤 · 易伤×2',
        description: '铁管填充钉片与黑火药的土制手雷，投入战场造成全体 14 点伤害并施加 2 层易伤。',
        cost: { scrap: 4, wood: 2 },
        maxStack: 3,
        combatItem: {
            itemId: 'craft_frag_grenade',
            name: '废土破片雷',
            effects: [
                { op: 'damage', amount: 14, target: 'all-enemies' },
                { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' },
            ],
            description: '对全体敌人造成 14 点伤害并施加 2 层易伤。',
        },
    },
    {
        id: 'caltrops',
        supplyKey: 'caltrops',
        name: '铁蒺藜阵',
        kind: 'item',
        itemId: 'craft_caltrops',
        shortTag: '格挡+12 · 荆棘×3',
        description: '弯折钢筋焊制的阻截钉阵，获得 12 点格挡与 3 层荆棘反伤。',
        cost: { scrap: 3, wood: 2 },
        maxStack: 3,
        combatItem: {
            itemId: 'craft_caltrops',
            name: '铁蒺藜阵',
            effects: [
                { op: 'block', amount: 12, target: 'self' },
                { op: 'status', status: 'thorns', stacks: 3, target: 'self' },
            ],
            description: '主角获得 12 点格挡与 3 层荆棘反伤。',
        },
    },
    {
        id: 'stim_shot',
        requiredTechId: 'eco_bio_fermentation',
        requiredBlueprintId: 'bp_stim_shot',
        supplyKey: 'stim',
        name: '肾上腺素针',
        kind: 'item',
        itemId: 'craft_stim_shot',
        shortTag: '抽2牌 · +2费 · 力量+2',
        description: '浓缩战地急救兴奋剂，立刻抽 2 张牌、回复 2 点能量并获得 2 层力量。',
        cost: { medicine: 2 },
        maxStack: 3,
        combatItem: {
            itemId: 'craft_stim_shot',
            name: '肾上腺素针',
            effects: [
                { op: 'energy', amount: 2 },
                { op: 'draw', amount: 2 },
                { op: 'status', status: 'strength', stacks: 2, target: 'self' },
            ],
            description: '立刻获得 2 点能量、抽 2 张牌并赋予 2 层力量。',
        },
    },
    {
        id: 'smoke_bomb',
        supplyKey: 'smoke_bomb',
        name: '烟雾遮蔽弹',
        kind: 'item',
        itemId: 'craft_smoke_bomb',
        shortTag: '格挡+10 · 全体虚弱×2',
        description: '简易硝烟罐，拉环后立刻获得 10 点格挡并令全体敌人虚弱 2 回合。',
        cost: { scrap: 2, wood: 3 },
        maxStack: 3,
        combatItem: {
            itemId: 'craft_smoke_bomb',
            name: '烟雾遮蔽弹',
            effects: [
                { op: 'block', amount: 10, target: 'self' },
                { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' },
            ],
            description: '获得 10 点格挡并令全体敌人陷入 2 层虚弱。',
        },
    },
    tacticalRecipe({
        id: 'ammo_pack', name: '复装弹药', supplyKey: 'ammo', supplyGrant: 3,
        requiredTechId: 'mil_blackpowder_incendiary', requiredBlueprintId: 'bp_ammo_pack',
        shortTag: '探险弹药×3', description: '每包提供 3 发探险弹药，整包用于战斗时造成 11 点伤害。',
        cost: { scrap: 3, chemical: 1 }, maxStack: 6,
        effects: [{ op: 'damage', amount: 11, target: 'enemy' }],
    }),
    tacticalRecipe({
        id: 'flashbang', name: '震撼闪光弹', supplyKey: 'flashbang',
        requiredTechId: 'mil_blackpowder_incendiary', requiredBlueprintId: 'bp_flashbang',
        shortTag: '全体6伤 · 虚弱×2', description: '对全体敌人造成 6 点伤害并施加 2 层虚弱。',
        cost: { scrap: 3, chemical: 1 }, maxStack: 3,
        effects: [
            { op: 'damage', amount: 6, target: 'all-enemies' },
            { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' },
        ],
    }),
]);

export const SUPPORTED_CRAFT_IDS = Object.freeze(CAMP_CRAFT_RECIPES.map((r) => r.id));

// 战斗效果和别名直接从配方生成；探险补给键单独结算，避免把散装 ammo 当作整包。
const tacticalRecipes = CAMP_CRAFT_RECIPES.filter((recipe) => recipe.kind === 'item');
export const TACTICAL_ITEM_ALIASES = Object.freeze({
    ...Object.fromEntries(tacticalRecipes.flatMap(({ id, itemId }) => [[id, itemId], [itemId, itemId]])),
    surv_it_grenade: 'craft_frag_grenade',
    surv_it_smoke: 'craft_smoke_bomb',
    surv_it_adren: 'craft_stim_shot',
    surv_it_medshot: 'surv_it_medshot',
});

export const UNIFIED_TACTICAL_ITEM_DEFS = Object.freeze({
    ...Object.fromEntries(tacticalRecipes.map(({ id, itemId, combatItem }) => [itemId, Object.freeze({
        ...combatItem,
        recipeId: id,
        effects: Object.freeze(combatItem.effects.map((effect) => Object.freeze({ ...effect }))),
    })])),
    surv_it_medshot: Object.freeze({
        itemId: 'surv_it_medshot',
        recipeId: null,
        name: '速效急救针',
        effects: Object.freeze([
            Object.freeze({ op: 'heal', amount: 18, target: 'ally' }),
        ]),
        description: '战地高浓度止血强心剂，立刻恢复 18 点生命。',
    }),
});

export function normalizeTacticalItemId(rawId) {
    const key = String(rawId || '').trim().replace(/^craft:/, '');
    if (!key) return '';
    return TACTICAL_ITEM_ALIASES[key] || key;
}

// 统一合并主角战利品账本道具（ledgerItems）与营地战术制作包（campTacticalBag）：
// 按规范 itemId 合并总数量，并保留来源拆分（ledgerCount / campCount / ledgerRawItems），供战前装填与战后精确扣减。
export function mergeUnifiedTacticalBag(campTacticalBag = null, ledgerItems = []) {
    const byId = new Map();
    const ensure = (canonicalId, fallback = null) => {
        if (!byId.has(canonicalId)) {
            const def = UNIFIED_TACTICAL_ITEM_DEFS[canonicalId] || null;
            byId.set(canonicalId, {
                itemId: canonicalId,
                recipeId: def?.recipeId || fallback?.recipeId || null,
                name: def?.name || fallback?.name || canonicalId,
                effects: JSON.parse(JSON.stringify(def?.effects || fallback?.effects || [])),
                description: def?.description || fallback?.description || '',
                count: 0,
                ledgerCount: 0,
                campCount: 0,
                ledgerRawItems: [],
            });
        }
        return byId.get(canonicalId);
    };

    for (const raw of Array.isArray(ledgerItems) ? ledgerItems : []) {
        if (!raw || typeof raw !== 'object') continue;
        const rawId = String(raw.itemId || raw.id || '').trim();
        const cnt = Math.max(0, Math.floor(Number(raw.count) || 0));
        if (!rawId || cnt <= 0) continue;
        const canonicalId = normalizeTacticalItemId(rawId);
        const entry = ensure(canonicalId, raw);
        entry.ledgerCount += cnt;
        entry.count += cnt;
        const existingRaw = entry.ledgerRawItems.find((x) => x.itemId === rawId);
        if (existingRaw) existingRaw.count += cnt;
        else entry.ledgerRawItems.push({ itemId: rawId, count: cnt });
    }

    for (const campItem of buildTacticalCombatItems(campTacticalBag)) {
        const canonicalId = normalizeTacticalItemId(campItem.itemId || campItem.recipeId);
        const cnt = Math.max(0, Math.floor(Number(campItem.count) || 0));
        if (!canonicalId || cnt <= 0) continue;
        const entry = ensure(canonicalId, campItem);
        entry.campCount += cnt;
        entry.count += cnt;
    }

    return [...byId.values()].filter((it) => it.count > 0 && Array.isArray(it.effects) && it.effects.length > 0);
}

export function getCraftRecipe(recipeId) {
    return CAMP_CRAFT_RECIPES.find((r) => r.id === recipeId) || null;
}

export function resolveRecipeCost(recipe, camp, config) {
    const resolved = {};
    for (const [key, amt] of Object.entries(recipe?.cost || {})) {
        const resId = key === 'medicine'
            ? resolveCampResourceId(camp, config, ['medicine', 'meds'], '药品')
            : key;
        resolved[resId] = Number(amt) || 0;
    }
    return resolved;
}

export function collectUnlockedBlueprintIds(state) {
    const ids = new Set();
    const tech = state?.tech || state;
    for (const list of [state?.tech?.unlockedBlueprints, state?.camp?.unlockedBlueprints, state?.unlockedBlueprints]) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
            const id = typeof entry === 'string' ? entry : entry?.blueprintId || entry?.id;
            if (typeof id === 'string' && id && !entry?.lockedByResearch && !entry?.pendingParent) ids.add(id);
        }
    }
    // 普通残骸不等于图纸；仅接受有明确图纸标记的掉落。
    for (const list of [tech?.relicInventory, state?.protagonist?.bagItems]) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            if (item?.lockedByResearch || item?.pendingParent) continue;
            const id = typeof item === 'string' ? item : item?.id;
            if (item?.blueprintId) ids.add(item.blueprintId);
            else if (typeof id === 'string' && id.startsWith('bp_')) ids.add(id);
            else if (typeof item?.itemId === 'string' && item.itemId.startsWith('bp_')) ids.add(item.itemId);
        }
    }
    const registry = state?.customRegistry;
    for (const [id, bp] of Object.entries(registry?.byId || {})) {
        if (bp && !bp.lockedByResearch && !bp.pendingParent && !registry.removedIds?.includes(id)) ids.add(id);
    }
    return ids;
}

export function isRecipeUnlocked(recipe, state) {
    if (!recipe) return false;
    const { requiredTechId, requiredBlueprintId } = recipe;
    if (!requiredTechId && !requiredBlueprintId) return true;
    const unlocked = (state?.tech || state)?.unlockedIds;
    if (requiredTechId && Array.isArray(unlocked) && unlocked.includes(requiredTechId)) return true;
    return Boolean(requiredBlueprintId && collectUnlockedBlueprintIds(state).has(requiredBlueprintId));
}

export function listUnlockedCraftRecipes(state) {
    return CAMP_CRAFT_RECIPES.filter((recipe) => isRecipeUnlocked(recipe, state));
}

export function listUnlockedArmoryRecipes(state) {
    return ARMORY_FORGE_RECIPES.filter((recipe) => isRecipeUnlocked(recipe, state));
}

export function canCraftRecipe(camp, config, recipeId, state = null) {
    const recipe = getCraftRecipe(recipeId);
    if (!recipe || !camp) return { ok: false, reason: 'craft-recipe-unknown' };
    if (state != null && !isRecipeUnlocked(recipe, state)) return { ok: false, reason: 'recipe-locked' };
    if (recipe.kind === 'buff' && camp.battleBuff?.id === recipe.id) {
        return { ok: false, reason: 'craft-buff-already-active', message: '已备好战前热餐（下场战斗生效）' };
    }
    if (recipe.kind === 'item') {
        const bag = camp.tacticalBag || {};
        const cur = Number(bag[recipe.id]) || 0;
        if (cur >= (recipe.maxStack || 3)) {
            return { ok: false, reason: 'craft-bag-full', message: `${recipe.name} 已达随身携带上限（${recipe.maxStack}）` };
        }
    }
    const cost = resolveRecipeCost(recipe, camp, config);
    const res = camp.resources || {};
    for (const [resId, need] of Object.entries(cost)) {
        if ((Number(res[resId]) || 0) + 1e-9 < need) {
            return { ok: false, reason: 'insufficient-resources', missing: resId, need };
        }
    }
    return { ok: true, recipe, cost };
}

export function applyCampCraft(state, config, op, ctx = {}) {
    const camp = state?.camp;
    const recipeId = String(op?.recipeId || '').trim();
    const check = canCraftRecipe(camp, config, recipeId, state);
    if (!check.ok) return check;
    const { recipe, cost } = check;
    for (const [resId, need] of Object.entries(cost)) {
        camp.resources[resId] = Math.max(0, Math.round(((Number(camp.resources[resId]) || 0) - need) * 100) / 100);
    }
    if (recipe.kind === 'buff') {
        camp.battleBuff = { ...recipe.battleBuff, preparedDay: state.clock?.day || 1 };
    } else {
        if (!camp.tacticalBag || typeof camp.tacticalBag !== 'object') camp.tacticalBag = {};
        camp.tacticalBag[recipe.id] = (Number(camp.tacticalBag[recipe.id]) || 0) + 1;
    }
    const day = state.clock?.day || 1;
    appendChronicleEntry(state, {
        id: `chr_craft_${recipe.id}_d${day}_${ctx.ordinal || 0}_${Object.values(camp.tacticalBag || {}).reduce((a, b) => a + b, 0)}`,
        kind: 'note',
        day,
        title: `第${day}天·战备制作「${recipe.name}」`,
        overview: `在据点备好了「${recipe.name}」（${recipe.shortTag}）。`,
        details: recipe.description,
        impact: recipe.kind === 'buff' ? `下场战斗生效：${recipe.shortTag}` : `${recipe.name} +1（已入随身战术包）`,
        participants: [],
        location: camp.name || '据点',
        outcome: 'crafted',
        tags: ['战备制作'],
    });
    return { ok: true, recipe, cost };
}

// 供战斗开局装入战术背包（将 camp.tacticalBag 转换为 IGS combat engine 合法的 items 列表）
export function buildTacticalCombatItems(tacticalBag = null) {
    if (!tacticalBag || typeof tacticalBag !== 'object') return [];
    const out = [];
    for (const recipe of CAMP_CRAFT_RECIPES) {
        if (recipe.kind !== 'item' || !recipe.combatItem) continue;
        const count = Math.min(recipe.maxStack || 3, Math.max(0, Math.floor(Number(tacticalBag[recipe.id]) || 0)));
        if (count <= 0) continue;
        out.push({
            ...JSON.parse(JSON.stringify(recipe.combatItem)),
            count,
            recipeId: recipe.id,
        });
    }
    return out;
}

// 战后结算：消耗一次性热餐 Buff，并按 combat-report.used 扣减已用的战术道具
export function consumeCampCombatPrep(camp, usedList = []) {
    if (!camp) return;
    if (camp.battleBuff) {
        camp.battleBuff = null;
    }
    if (!camp.tacticalBag || typeof camp.tacticalBag !== 'object') return;
    for (const item of Array.isArray(usedList) ? usedList : []) {
        const rawKey = String(item?.resource || item?.itemId || '').trim();
        const key = normalizeTacticalItemId(rawKey);
        const amt = Math.max(0, Math.floor(Number(item?.amount) || 0));
        if (!rawKey || amt <= 0) continue;
        const matched = tacticalRecipes.find((r) => r.itemId === key || r.supplyKey === rawKey);
        if (!matched) continue;
        const available = Math.max(0, Math.floor(Number(camp.tacticalBag[matched.id]) || 0));
        const isSupply = rawKey === matched.supplyKey;
        const grant = isSupply ? matched.supplyGrant || 1 : 1;
        const spent = Math.min(available, Math.ceil(amt / grant));
        if (spent > 0) {
            if (spent === available) delete camp.tacticalBag[matched.id];
            else camp.tacticalBag[matched.id] = available - spent;
        }
        // 探险按散件结算：优先拆包，余弹入库，包内不足的部分再扣散装库存。
        const delta = spent * grant - amt;
        if (isSupply && delta !== 0 && (delta > 0 || camp.resources?.[rawKey] > 0)) {
            camp.resources ??= {};
            camp.resources[rawKey] = Math.max(0, (Number(camp.resources[rawKey]) || 0) + delta);
        }
    }
}

// ============================================================================
// Phase 4：兵工厂精良军械锻造、自动炮台支援与战经闭环载荷聚合
// ============================================================================

function round2(v) {
    return Math.round(v * 100) / 100;
}

export const ARMORY_FORGE_RECIPES = Object.freeze([
    {
        id: 'wooden_club', name: '削尖木棒', slot: 'weapon',
        shortTag: '木棒敲击 · 攻击+1', description: '削尖硬木，制成随手可用的近战武器。',
        cost: { wood: 4 }, statBonus: { atk: 1 },
        card: {
            cardId: 'armory_club_strike', name: '木棒敲击', cost: 1, type: 'attack', copies: 1, source: 'armory_forge',
            effects: [{ op: 'damage', amount: 7, target: 'enemy' }], description: '造成 7 点伤害。',
        },
    },
    {
        id: 'spiked_mace', name: '铁钉狼牙棒', slot: 'weapon',
        shortTag: '钉棒重击 · 攻击+2', description: '用废铁制钉，钉入木棒加强打击力。',
        cost: { wood: 5, scrap: 4 }, statBonus: { atk: 2 },
        card: {
            cardId: 'armory_mace_smash', name: '钉棒重击', cost: 1, type: 'attack', copies: 1, source: 'armory_forge',
            effects: [{ op: 'damage', amount: 9, target: 'enemy' }], description: '造成 9 点伤害。',
        },
    },
    {
        id: 'makeshift_vest', name: '简易护具', slot: 'armor',
        shortTag: '简易护身 · 防御+2 护盾+2', description: '木板内衬废铁片，护住胸腹。',
        cost: { wood: 3, scrap: 4 }, statBonus: { def: 2, shield: 2 },
        card: {
            cardId: 'armory_vest_guard', name: '简易护身', cost: 1, type: 'skill', copies: 1, source: 'armory_forge',
            effects: [{ op: 'block', amount: 8, target: 'self' }], description: '获得 8 点格挡。',
        },
    },
    {
        id: 'scrap_firearm', name: '土制栓动步枪', slot: 'weapon',
        requiredTechId: 'mil_blackpowder_incendiary', requiredBlueprintId: 'bp_scrap_firearm',
        shortTag: '抵近射击 · 攻击+3 暴击+1', description: '旧枪管配手工枪栓，适合近距离精准射击。',
        cost: { alloy: 4, scrap: 6, component: 1 }, statBonus: { atk: 3, crit: 1 },
        card: {
            cardId: 'armory_close_shot', name: '抵近射击', cost: 1, type: 'attack', copies: 1, source: 'armory_forge',
            effects: [{ op: 'damage', amount: 13, target: 'enemy' }], description: '造成 13 点伤害。',
        },
    },
    {
        id: 'serrated_machete',
        requiredTechId: 'mil_melee_forging',
        requiredBlueprintId: 'bp_serrated_machete',
        name: '锯齿砍刀',
        slot: 'weapon',
        shortTag: '永久注入「锯齿劈斩」· 攻击+2',
        description: '精炼钢材淬火开刃的锯齿砍刀，永久向卡组注入「锯齿劈斩」并提升基础攻击力。',
        cost: { alloy: 4, scrap: 6 },
        statBonus: { atk: 2 },
        card: {
            cardId: 'armory_serrated_slash',
            name: '锯齿劈斩',
            cost: 1,
            type: 'attack',
            copies: 1,
            source: 'armory_forge',
            effects: [
                { op: 'damage', amount: 11, target: 'enemy' },
                { op: 'status', status: 'bleed', stacks: 2, target: 'enemy' },
            ],
            description: '造成 11 点伤害并施加 2 层流血。',
        },
    },
    {
        id: 'reinforced_plate',
        requiredTechId: 'mil_armor_welding',
        requiredBlueprintId: 'bp_reinforced_plate',
        name: '加固防弹板',
        slot: 'armor',
        shortTag: '永久注入「防弹架势」· 防御+3 护盾+4',
        description: '双层钢板配精密铆钉的胸挂护甲，永久注入「防弹架势」并提供开场护盾。',
        cost: { alloy: 5, component: 2 },
        statBonus: { def: 3, shield: 4 },
        card: {
            cardId: 'armory_ballistic_brace',
            name: '防弹架势',
            cost: 1,
            type: 'skill',
            copies: 1,
            source: 'armory_forge',
            effects: [
                { op: 'block', amount: 12, target: 'self' },
                { op: 'status', status: 'thorns', stacks: 2, target: 'self' },
            ],
            description: '获得 12 点格挡并获得 2 层反伤荆棘。',
        },
    },
    {
        id: 'incendiary_shells',
        requiredTechId: 'mil_blackpowder_incendiary',
        requiredBlueprintId: 'bp_incendiary_shells',
        name: '燃烧霰弹',
        slot: 'ammo',
        shortTag: '永久注入「铝热齐射」· 攻击+2',
        description: '填装化工铝热剂与燃油的霰弹弹鼓，永久向卡组注入全体灼烧牌「铝热齐射」。',
        cost: { alloy: 3, chemical: 3, fuel: 2 },
        statBonus: { atk: 2 },
        card: {
            cardId: 'armory_incendiary_blast',
            name: '铝热齐射',
            cost: 2,
            type: 'attack',
            copies: 1,
            source: 'armory_forge',
            effects: [
                { op: 'damage', amount: 12, target: 'all-enemies' },
                { op: 'status', status: 'burn', stacks: 3, target: 'all-enemies' },
            ],
            description: '对全体敌人造成 12 点伤害并施加 3 层灼烧。',
        },
    },
    {
        id: 'emp_grenade',
        requiredTechId: 'eng_precision_machining',
        requiredBlueprintId: 'bp_emp_grenade',
        name: '电磁脉冲雷',
        slot: 'gadget',
        shortTag: '永久注入「电磁脉冲」· 暴击+1',
        description: '精密电容绕制的脉冲干扰雷，永久注入破盾控场牌「电磁脉冲」。',
        cost: { component: 4, chemical: 2 },
        statBonus: { crit: 1 },
        card: {
            cardId: 'armory_emp_disrupt',
            name: '电磁脉冲',
            cost: 1,
            type: 'skill',
            copies: 1,
            source: 'armory_forge',
            effects: [
                { op: 'damage', amount: 8, target: 'all-enemies' },
                { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' },
            ],
            description: '对全体敌人造成 8 点穿透伤害并施加 2 层虚弱。',
        },
    },
    {
        id: 'tactical_scope',
        requiredTechId: 'eng_precision_machining',
        requiredBlueprintId: 'bp_tactical_scope',
        name: '高倍瞄具',
        slot: 'optic',
        shortTag: '永久注入「弱点锁定」· 暴击+3',
        description: '旧世光学棱镜校准的战术瞄具，永久注入 0 费过牌易伤卡「弱点锁定」。',
        cost: { component: 4, alloy: 2 },
        statBonus: { crit: 3 },
        card: {
            cardId: 'armory_precision_mark',
            name: '弱点锁定',
            cost: 0,
            type: 'skill',
            copies: 1,
            source: 'armory_forge',
            effects: [
                { op: 'draw', amount: 1 },
                { op: 'status', status: 'vulnerable', stacks: 2, target: 'enemy' },
            ],
            description: '抽 1 张牌并令目标陷入 2 层易伤。',
        },
    },
    {
        id: 'field_med_kit',
        requiredTechId: 'eco_bio_fermentation',
        requiredBlueprintId: 'bp_field_med_kit',
        name: '野战急救组',
        slot: 'support',
        shortTag: '永久注入「战地止血」· 生命+8',
        description: '外科急救包配自动止血注射器，永久注入「战地止血」并提高作战最大生命。',
        cost: { medicine: 3, chemical: 2, component: 1 },
        statBonus: { maxHp: 8 },
        card: {
            cardId: 'armory_field_triage',
            name: '战地止血',
            cost: 1,
            type: 'skill',
            copies: 1,
            source: 'armory_forge',
            effects: [
                { op: 'heal', amount: 10, target: 'self' },
                { op: 'block', amount: 5, target: 'self' },
            ],
            description: '回复 10 点生命并获得 5 点格挡。',
        },
    },
]);

export const SUPPORTED_FORGE_IDS = Object.freeze(ARMORY_FORGE_RECIPES.map((r) => r.id));

export function getArmoryForgeRecipe(gearId) {
    const key = String(gearId || '').trim();
    return ARMORY_FORGE_RECIPES.find((r) => r.id === key) || null;
}

export function canForgeArmoryGear(camp, config, gearId, { allowDuplicate = false, state = null } = {}) {
    const recipe = getArmoryForgeRecipe(gearId);
    if (!recipe || !camp) return { ok: false, reason: 'armory-forge-unknown' };
    if (state != null && !isRecipeUnlocked(recipe, state)) return { ok: false, reason: 'recipe-locked' };
    const existing = Array.isArray(camp.forgedGear) ? camp.forgedGear : [];
    if (!allowDuplicate && existing.some((g) => g?.gearId === recipe.id || g?.id === recipe.id)) {
        return { ok: false, reason: 'armory-gear-already-forged', message: `「${recipe.name}」已锻造装备` };
    }
    const cost = resolveRecipeCost(recipe, camp, config);
    const res = camp.resources || {};
    for (const [resId, need] of Object.entries(cost)) {
        if ((Number(res[resId]) || 0) + 1e-9 < need) {
            return { ok: false, reason: 'insufficient-resources', missing: resId, need };
        }
    }
    return { ok: true, recipe, cost };
}

export function applyArmoryForgeOp(state, config, op = {}, ctx = {}) {
    const camp = state?.camp;
    const gearId = String(op?.gearId || op?.recipeId || '').trim();
    const check = canForgeArmoryGear(camp, config, gearId, { allowDuplicate: Boolean(op?.allowDuplicate), state });
    if (!check.ok) return check;

    const { recipe, cost } = check;
    for (const [resId, need] of Object.entries(cost)) {
        camp.resources[resId] = Math.max(0, round2((Number(camp.resources[resId]) || 0) - need));
    }
    if (!Array.isArray(camp.forgedGear)) camp.forgedGear = [];
    const day = Number(state.clock?.day) || 1;
    const gearEntry = {
        gearId: recipe.id,
        name: recipe.name,
        slot: recipe.slot,
        forgedDay: day,
        statBonus: { ...(recipe.statBonus || {}) },
        card: JSON.parse(JSON.stringify(recipe.card)),
    };
    camp.forgedGear.push(gearEntry);

    appendChronicleEntry(state, {
        id: `chr_forge_${recipe.id}_d${day}_${ctx.ordinal || camp.forgedGear.length}`,
        kind: 'note',
        day,
        title: `第${day}天·兵工厂锻造「${recipe.name}」`,
        overview: `在据点成功制成军械「${recipe.name}」（${recipe.shortTag}）。`,
        details: recipe.description,
        impact: `已装备「${recipe.name}」，战斗卡组永久加入「${recipe.card.name}」`,
        participants: [],
        location: camp.name || '据点',
        outcome: 'forged',
        tags: ['兵工厂', '军械'],
    });

    return { ok: true, gear: gearEntry, recipe, cost };
}

function lookupCustomBlueprint(customRegistry, id, groupKey = 'buildings') {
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

function collectCustomTacticalCardsFromRegistry(customRegistry) {
    if (!customRegistry || typeof customRegistry !== 'object') return [];
    const cards = [];
    const removedSet = new Set(Array.isArray(customRegistry.removedIds) ? customRegistry.removedIds : []);

    // 1. blueprint-compiler.js 格式：customRegistry.byId[id] with kind === 'custom_tactical_card'
    if (customRegistry.byId && typeof customRegistry.byId === 'object') {
        const order = Array.isArray(customRegistry.order) ? customRegistry.order : Object.keys(customRegistry.byId);
        for (const id of order) {
            if (removedSet.has(id)) continue;
            const bp = customRegistry.byId[id];
            if (!bp || bp.kind !== 'custom_tactical_card') continue;
            if (bp.lockedByResearch === true) continue;
            const injectAtom = (Array.isArray(bp.atoms) ? bp.atoms : []).find((a) => (a?.id || a?.type) === 'battle_card_inject');
            cards.push({
                cardId: bp.id,
                name: injectAtom?.cardName || bp.name || '自制战术王牌',
                cost: Number.isFinite(Number(bp.energyCost)) ? Number(bp.energyCost) : 1,
                type: bp.cardType || 'skill',
                copies: Math.max(1, Math.min(3, Math.floor(Number(injectAtom?.copies ?? bp.copies) || 1))),
                source: 'custom_tactical_card',
                blueprintId: bp.id,
                effects: Array.isArray(bp.effects) ? JSON.parse(JSON.stringify(bp.effects)) : [],
                description: injectAtom?.effectText || bp.description || `${bp.name}（AI 自定义王牌卡）`,
            });
        }
    }

    // 2. 兼容分组字典格式：customRegistry.cards（对象或数组）
    const directCards = customRegistry.cards;
    if (directCards) {
        const list = Array.isArray(directCards) ? directCards : Object.values(directCards);
        for (const c of list) {
            if (!c || typeof c !== 'object' || c.lockedByResearch) continue;
            const cid = c.cardId || c.id;
            if (removedSet.has(cid) || customRegistry.byId?.[cid]?.lockedByResearch) continue;
            if (cid && cards.some((x) => x.cardId === cid)) continue;
            cards.push({
                cardId: cid || `custom_card_${cards.length + 1}`,
                name: c.name || c.cardName || '自制战术王牌',
                cost: Number.isFinite(Number(c.cost)) ? Number(c.cost) : 1,
                type: c.type || 'skill',
                copies: Math.max(1, Math.min(3, Math.floor(Number(c.copies) || 1))),
                source: 'custom_tactical_card',
                blueprintId: c.blueprintId || cid || null,
                effects: Array.isArray(c.effects) ? JSON.parse(JSON.stringify(c.effects)) : [],
                description: c.description || c.effectText || 'AI 自定义王牌卡',
            });
        }
    }

    return cards;
}

/**
 * 战经深度闭环统一战斗载荷构造器：
 * 汇总战前热餐 Buff、随身战术道具、兵工厂永久锻造装备牌、防线自动炮台/高压铁幕/自创炮台每回合齐射支援、
 * 载具野外支援牌、反制布置 0 费王牌卡，以及 AI 自创 custom_tactical_card 王牌卡！
 */
export function buildCombatBridgePayload(
    camp,
    {
        customRegistry = null,
        vehicleBonuses = null,
        isBaseDefense = true,
        deployedPreps = null,
        gridReport = null,
    } = {},
) {
    const safeCamp = camp && typeof camp === 'object' ? camp : {};
    const battleBuff = safeCamp.battleBuff ? { ...safeCamp.battleBuff } : null;
    const tacticalItems = buildTacticalCombatItems(safeCamp.tacticalBag);

    const statBonuses = {
        atk: 0,
        def: 0,
        shield: 0,
        crit: 0,
        maxHp: Number(battleBuff?.maxHpBonus) || 0,
        startEnergy: Number(battleBuff?.startEnergy) || 0,
    };

    // 1. 兵工厂永久锻造军械与注入卡
    const forgedGear = [];
    const forgedCards = [];
    for (const rawGear of Array.isArray(safeCamp.forgedGear) ? safeCamp.forgedGear : []) {
        const gearId = typeof rawGear === 'string' ? rawGear : (rawGear?.gearId || rawGear?.id);
        const recipe = getArmoryForgeRecipe(gearId);
        const gearObj = typeof rawGear === 'object' && rawGear !== null ? rawGear : null;
        const name = gearObj?.name || recipe?.name || gearId;
        const sb = gearObj?.statBonus || recipe?.statBonus || {};
        const card = gearObj?.card || recipe?.card || null;
        if (!gearId) continue;

        for (const k of ['atk', 'def', 'shield', 'crit', 'maxHp', 'startEnergy']) {
            if (Number.isFinite(Number(sb[k]))) statBonuses[k] += Number(sb[k]);
        }
        forgedGear.push({ gearId, name, slot: gearObj?.slot || recipe?.slot || 'gear' });
        if (card) {
            forgedCards.push({
                ...JSON.parse(JSON.stringify(card)),
                gearId,
                source: 'armory_forge',
            });
        }
    }

    // 2. 防线自动炮台 / 高压通电铁幕 / 探照灯 / 自创建筑炮台齐射 & 战备原子
    const turretSalvos = [];
    const customFacilityCards = [];
    const gridOverloaded = gridReport?.overloaded === true || safeCamp.grid?.overloaded === true;

    for (const lot of Object.values(safeCamp.lots || {})) {
        if (!lot?.building) continue;
        const bId = lot.building.buildingId;
        const lv = Number(lot.building.level) || 1;
        const branch = lot.building.branch || null;
        const mods = Array.isArray(lot.mods) ? lot.mods : [];
        const dur = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
        if (dur < 15) continue;
        const durMult = dur < 40 ? 0.5 : 1;
        const powered = lot.powerEnabled !== false && !gridOverloaded;

        if (isBaseDefense !== false) {
            if (bId === 'auto_turret' && powered) {
                let dmg = lv === 1 ? 6 : (lv === 2 ? 10 : (branch === 'A' ? 16 : 14));
                const effects = [{ op: 'damage', amount: round2(dmg * durMult), target: 'random-enemy' }];
                let label = `自动哨戒塔 Lv.${lv}`;
                if (lv >= 3 && branch === 'A') {
                    label = '重型机炮阵列 Lv.3A';
                    effects.push({ op: 'status', status: 'vulnerable', stacks: 1, target: 'random-enemy' });
                } else if (lv >= 3 && branch === 'B') {
                    label = '高能激光防空阵 Lv.3B';
                    effects.push({ op: 'status', status: 'weak', stacks: 1, target: 'all-enemies' });
                }
                turretSalvos.push({
                    lotId: lot.id,
                    source: bId,
                    name: label,
                    damagePerTurn: round2(dmg * durMult),
                    effects,
                });
            }

            if (bId === 'wall' && lv >= 3 && branch === 'A' && powered) {
                const dmg = round2(5 * durMult);
                turretSalvos.push({
                    lotId: lot.id,
                    source: 'wall_hv_curtain',
                    name: '高压通电铁幕 Lv.3A',
                    damagePerTurn: dmg,
                    effects: [
                        { op: 'damage', amount: dmg, target: 'all-enemies' },
                        { op: 'status', status: 'weak', stacks: 1, target: 'all-enemies' },
                    ],
                });
            }

            if (mods.includes('hv_fence') && powered) {
                const dmg = round2(4 * durMult);
                turretSalvos.push({
                    lotId: lot.id,
                    source: 'mod_hv_fence',
                    name: '高压电网围栏',
                    damagePerTurn: dmg,
                    effects: [{ op: 'damage', amount: dmg, target: 'random-enemy' }],
                });
            }

            if ((bId === 'watchtower' && lv >= 3) || mods.includes('searchlight')) {
                const dmg = round2((bId === 'watchtower' && lv >= 3 ? 4 : 2) * durMult);
                turretSalvos.push({
                    lotId: lot.id,
                    source: mods.includes('searchlight') ? 'mod_searchlight' : 'watchtower_sniper',
                    name: mods.includes('searchlight') ? '探照灯火力标定' : '狙击哨塔压制',
                    damagePerTurn: dmg,
                    effects: [
                        { op: 'damage', amount: dmg, target: 'random-enemy' },
                        { op: 'status', status: 'vulnerable', stacks: 1, target: 'random-enemy' },
                    ],
                });
            }
        }

        // 自创建筑/插件中的 turret_salvo / battle_card_inject / combat_stat_buff 原子
        if (customRegistry) {
            const bp = lookupCustomBlueprint(customRegistry, bId, 'buildings');
            const atoms = [];
            if (bp && Array.isArray(bp.atoms)) atoms.push(...bp.atoms);
            for (const mId of mods) {
                const mbp = lookupCustomBlueprint(customRegistry, mId, 'mods');
                if (mbp && Array.isArray(mbp.atoms)) atoms.push(...mbp.atoms);
            }
            for (const atom of atoms) {
                const aId = atom?.id || atom?.type || atom?.atom;
                if (aId === 'turret_salvo' && isBaseDefense !== false && powered) {
                    const dmg = round2((Number(atom.amount ?? atom.value ?? 2) || 2) * durMult);
                    turretSalvos.push({
                        lotId: lot.id,
                        source: bp?.id || bId,
                        name: `${bp?.name || bId}·齐射支援`,
                        damagePerTurn: dmg,
                        effects: [{ op: 'damage', amount: dmg, target: 'random-enemy' }],
                    });
                } else if (aId === 'battle_card_inject') {
                    customFacilityCards.push({
                        cardId: atom.cardId || `custom_bcard_${bp?.id || bId}`,
                        name: atom.cardName || `${bp?.name || bId}战术卡`,
                        cost: 1,
                        type: 'skill',
                        copies: Math.max(1, Math.min(3, Math.floor(Number(atom.copies ?? atom.amount) || 1))),
                        source: 'custom_building_atom',
                        blueprintId: bp?.id || bId,
                        effects: [],
                        description: atom.effectText || `${bp?.name || bId} 提供的战斗战术支援卡`,
                    });
                } else if (aId === 'combat_stat_buff') {
                    const stat = String(atom.stat || 'atk').trim();
                    const amt = Number(atom.amount ?? atom.value ?? 0) || 0;
                    if (Object.prototype.hasOwnProperty.call(statBonuses, stat)) {
                        statBonuses[stat] += amt;
                    }
                }
            }
        }
    }

    // 3. 载具野外支援牌与属性加成
    const vehicleSupportCards = [];
    if (vehicleBonuses && typeof vehicleBonuses === 'object') {
        for (const k of ['atk', 'def', 'shield', 'crit', 'maxHp', 'startEnergy']) {
            if (Number.isFinite(Number(vehicleBonuses[k]))) statBonuses[k] += Number(vehicleBonuses[k]);
        }
        if (Number(vehicleBonuses.armorBonus) > 0) {
            statBonuses.shield += Number(vehicleBonuses.armorBonus);
        }
        if (Array.isArray(vehicleBonuses.cards)) {
            for (const vc of vehicleBonuses.cards) {
                if (!vc) continue;
                vehicleSupportCards.push({
                    ...JSON.parse(JSON.stringify(vc)),
                    source: 'vehicle_support',
                });
            }
        } else if (Number(vehicleBonuses.mountedWeaponDamage) > 0) {
            const dmg = Number(vehicleBonuses.mountedWeaponDamage);
            vehicleSupportCards.push({
                cardId: 'vehicle_mounted_salvo',
                name: vehicleBonuses.vehicleName ? `${vehicleBonuses.vehicleName}·车载机枪` : '车载机枪扫射',
                cost: 1,
                type: 'attack',
                copies: 1,
                source: 'vehicle_support',
                effects: [{ op: 'damage', amount: dmg, target: 'all-enemies' }],
                description: `载具火力支援：对全体敌人造成 ${dmg} 点伤害。`,
            });
        }
    }

    // 4. AI 自定义战术王牌卡（Registry + 自创建筑注入）
    const customTacticalCards = [
        ...collectCustomTacticalCardsFromRegistry(customRegistry),
        ...customFacilityCards,
    ];

    // 5. 反制布置 0 费反制王牌卡
    const prepCounterCards = [];
    for (const prep of Array.isArray(deployedPreps) ? deployedPreps : []) {
        if (!prep) continue;
        const prepId = typeof prep === 'string' ? prep : (prep.id || prep.prepId);
        if (!prepId) continue;
        prepCounterCards.push({
            cardId: `prep_counter_${prepId}`,
            name: (typeof prep === 'object' && prep.cardName) || (typeof prep === 'object' && prep.name ? `反制·${prep.name}` : `战备反制·${prepId}`),
            cost: 0,
            type: 'skill',
            copies: 1,
            source: 'counter_prep',
            prepId,
            effects: Array.isArray(prep.effects) ? JSON.parse(JSON.stringify(prep.effects)) : [
                { op: 'block', amount: 8, target: 'self' },
                { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' },
            ],
            description: (typeof prep === 'object' && prep.description) || '提前布置的针对性反制手段（0 费王牌卡）。',
        });
    }

    const totalTurretDamagePerTurn = round2(
        turretSalvos.reduce((sum, s) => sum + (Number(s.damagePerTurn) || 0), 0),
    );

    const allInjectedCards = [
        ...forgedCards,
        ...vehicleSupportCards,
        ...customTacticalCards,
        ...prepCounterCards,
    ];

    return {
        isBaseDefense: isBaseDefense !== false,
        battleBuff,
        tacticalItems,
        forgedGear,
        forgedCards,
        turretSalvos,
        totalTurretDamagePerTurn,
        vehicleSupportCards,
        customTacticalCards,
        prepCounterCards,
        allInjectedCards,
        statBonuses,
    };
}
