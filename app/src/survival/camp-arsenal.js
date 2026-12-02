// 据点后勤反哺战斗纯函数引擎（Phase 2：借《生息演算》&《最后的咒语》）：
// 1. 战前热餐（hot_meal）：消耗口粮+净水，赋予下一场战斗全员最大生命 +14 且首回合能量 +1 的一次性备战增益；
// 2. 便携战术军备（frag_grenade / caltrops / stim_shot / smoke_bomb）：消耗废铁/木材/药品制作，存入 camp.tacticalBag，
//    开战自动装入 IGS 战斗道具栏，战后按 combat-report.used 精确扣减消耗！
// 严禁导入 visual / host / core。

import { resolveCampResourceId } from './survivor-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';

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
    {
        id: 'frag_grenade',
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
]);

export const SUPPORTED_CRAFT_IDS = Object.freeze(CAMP_CRAFT_RECIPES.map((r) => r.id));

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

export function canCraftRecipe(camp, config, recipeId) {
    const recipe = getCraftRecipe(recipeId);
    if (!recipe || !camp) return { ok: false, reason: 'craft-recipe-unknown' };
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
    const check = canCraftRecipe(camp, config, recipeId);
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
        const key = String(item?.resource || item?.itemId || '').trim();
        const amt = Math.max(0, Math.floor(Number(item?.amount) || 0));
        if (!key || amt <= 0) continue;
        const matched = CAMP_CRAFT_RECIPES.find((r) => r.kind === 'item' && (r.id === key || r.itemId === key || `craft:${r.id}` === key));
        if (matched && camp.tacticalBag[matched.id] > 0) {
            camp.tacticalBag[matched.id] = Math.max(0, camp.tacticalBag[matched.id] - amt);
            if (camp.tacticalBag[matched.id] <= 0) delete camp.tacticalBag[matched.id];
        }
    }
}
