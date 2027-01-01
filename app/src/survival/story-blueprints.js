import { solveCardTemplate } from '../combat/card-templates.js';
import { BACKBONE_TECH_TREE, BACKBONE_TECH_MAP, canStartTech, computeCurrentEra,
    injectResearchProgress, researchBoostPoints } from './tech-zeitgeist-engine.js';
import { RECIPES, V2_BUILDING_CATALOG, collectUnlockedBlueprintIds } from './industry-engine.js';

// 每份战术图纸只装一张一费牌。数值取战斗模板的预算解，不解释模型给的效果文本。
const TACTICS = [
    { era: 1, template: 'strike', rarity: 'common', name: '残火突击' },
    { era: 2, template: 'guard', rarity: 'uncommon', name: '钢板掩护' },
    { era: 3, template: 'bash', rarity: 'rare', name: '联防反制' },
    { era: 4, template: 'bash', rarity: 'epic', name: '重盾突进' },
];
const KINDS = { 科技: 'tech', 配方: 'recipe', 建筑: 'building', 战术卡: 'card' };

function cardCandidate({ era, template, rarity, name }) {
    const card = solveCardTemplate(template, 1, rarity);
    if (!card) return null;
    const damage = card.effects.find(e => e.op === 'damage')?.amount || 0;
    const shield = card.effects.find(e => e.op === 'block')?.amount || 0;
    const effect = [damage && `伤害 ${damage}`, shield && `格挡 ${shield}`].filter(Boolean).join(' · ');
    return { id: `card:${template}_${era}`, kind: 'card', era, name, detail: `开战装入一张 · 1 费 · ${effect}`,
        blueprintId: `bp_card_${template}_${era}`, cardSpec: { name, energyCost: 1, copies: 1, rarity, damage, shield } };
}

function available(state, candidate, ids) {
    const { kind, targetId, blueprintId, techId } = candidate;
    if (kind === 'tech') return !state.tech.unlockedIds.includes(targetId);
    if (ids.has(blueprintId)) return false;
    const registry = state.customRegistry;
    if (kind === 'card') return !registry?.cards?.[blueprintId] && !registry?.byId?.[blueprintId] && !registry?.removedIds?.includes(blueprintId);
    return !state.tech.unlockedIds.includes(techId) && !registry?.byId?.[targetId]
        && !registry?.[kind === 'building' ? 'buildings' : 'recipes']?.[targetId];
}

// 仅在事件第一次成功结案后调用。末栏只表示倾向，非法类别退回目录模板顺序。
export function resolveStoryBlueprintOffer(state, event, { proposal, failed, combatReport }) {
    if (failed || combatReport || typeof proposal !== 'string') return;
    const match = /^蓝图(?:[:：]([^|｜\r\n<>\[\]【】]{1,24}))?$/u.exec(proposal);
    if (!match) return;
    const preferred = Object.hasOwn(KINDS, match[1]) ? KINDS[match[1]] : 'tech';
    const current = computeCurrentEra(state);
    const ids = collectUnlockedBlueprintIds(state);
    const pool = [];
    const add = candidate => {
        if (candidate && available(state, candidate, ids)) pool.push(candidate);
    };
    for (let era = current; era <= Math.min(4, current + 1); era++) {
        for (const node of BACKBONE_TECH_TREE) {
            if (node.era !== era || !canStartTech(state.tech, node.id).ok) continue;
            pool.push({ id: `tech:${node.id}`, kind: 'tech', era, name: node.name, targetId: node.id,
                detail: `注入最多 ${researchBoostPoints(node)} 点研究进度` });
        }
        for (const [kind, catalog] of [['recipe', RECIPES], ['building', V2_BUILDING_CATALOG]]) {
            for (const def of catalog) {
                if (!def.requiredBlueprintId || BACKBONE_TECH_MAP[def.requiredTechId]?.era !== era) continue;
                add({ id: `${kind}:${def.id}`, kind, era, name: def.name, targetId: def.id,
                    blueprintId: def.requiredBlueprintId, techId: def.requiredTechId,
                    detail: kind === 'recipe' ? '解锁配方，仍需设施和材料' : '解锁建造，仍需满足开工条件' });
            }
        }
        add(cardCandidate(TACTICS[era - 1]));
    }
    if (pool.length < 2) return;
    const candidates = [];
    for (const kind of new Set([preferred, ...Object.values(KINDS)])) {
        const first = pool.find(row => row.kind === kind);
        if (first) candidates.push(first);
        if (candidates.length === 3) break;
    }
    for (const row of pool) {
        if (candidates.length === 3) break;
        if (!candidates.includes(row)) candidates.push(row);
    }
    event.blueprintOffer = { candidates };
}

// 候选固定在结案时；状态变化只会使其中某项失效，不重抽或补发。
export function storyBlueprintChoices(state, event, ids = collectUnlockedBlueprintIds(state)) {
    const offer = event?.blueprintOffer;
    if (!offer || offer.pickedId) return [];
    return offer.candidates.filter(row => available(state, row, ids));
}

export function applyStoryBlueprintPick(state, { eventId, candidateId }) {
    const event = state.events?.byId?.[eventId];
    const offer = event?.blueprintOffer;
    if (!offer || offer.pickedId) return { ok: false, reason: 'no-blueprint-offer', message: '没有待领取的蓝图' };
    const chosen = storyBlueprintChoices(state, event).find(row => row.id === candidateId);
    if (!chosen) return { ok: false, reason: 'invalid-blueprint-choice', message: '该蓝图不在候选中或已失效' };
    if (chosen.kind === 'tech') {
        const result = injectResearchProgress(state.tech, chosen.targetId);
        if (!result.ok) return result;
        offer.boostPoints = result.boostPoints;
    } else if (chosen.kind === 'card') {
        const id = chosen.blueprintId;
        state.customRegistry.cards[id] = { id, kind: 'custom_tactical_card', name: chosen.name, cardSpec: chosen.cardSpec };
    } else {
        state.tech.unlockedBlueprints.push(chosen.blueprintId);
    }
    offer.pickedId = chosen.id;
    return { ok: true };
}
