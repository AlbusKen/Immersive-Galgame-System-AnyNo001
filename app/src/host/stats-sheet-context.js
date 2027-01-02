import { survivalGenderLabel, npcPromptName } from '../survival/survivor-gender.js';
export { survivalGenderLabel };
import { getSillyTavernContext } from './tavern-helper-adapter.js';
import { collectPromptContext } from './prompt-context.js';
import { sheetHistoryContext } from '../scene/stats/stat-sheets.js';
import { isSurvivalGhostRecord } from '../data/shujuku/record-model.js';

const text = value => String(value ?? '').trim();
const cardText = card => [...new Set(['description', 'personality', 'scenario']
    .map(key => text(card?.[key] || card?.data?.[key])).filter(Boolean))].join('\n');

export function survivalStatsProfile(lead) {
    if (!lead) return '';
    const gender = survivalGenderLabel(lead);
    const specialties = Array.isArray(lead.specialties) ? lead.specialties.map(sp =>
        typeof sp === 'string' ? sp : `${sp.name}${sp.bonusLabel ? `（${sp.bonusLabel}）` : ''}`).join('、') : '';
    return [lead.name && `姓名：${lead.name}`, gender && `性别：${gender}`, (lead.roleTitle || lead.occupation) && `身份：${lead.roleTitle || lead.occupation}`,
        lead.appearance && `外貌：${lead.appearance}`, lead.bio && `背景：${lead.bio}`, lead.profileSummary,
        specialties && `职业擅长：${specialties}`].filter(Boolean).join('\n');
}

export function createStatsSheetContext(host = globalThis, {
    resolveWorldInfo, aliasesOf = name => [name], runtimeMode, getSurvivalProtagonist, getSurvivorByRef, isSurvivalGhostPerson,
} = {}) {
    const survival = runtimeMode === 'survival' || typeof getSurvivalProtagonist === 'function';
    return async function readSheetContext({ names = [], protagonists = [], protagonistCards = [] } = {}) {
        const context = getSillyTavernContext(host);
        if (!context) return { ok: false, reason: 'stats-sheet-context-unavailable' };
        const history = sheetHistoryContext(collectPromptContext(context).history);
        const lead = survival ? getSurvivalProtagonist?.() : null;
        const profile = survivalStatsProfile(lead);
        let cards = Array.isArray(context?.characters) ? context.characters : [];
        const active = context?.characterId != null ? cards[context.characterId] : null;
        if (survival) {
            // 宿主信息只用于排除污染条目，绝不作为主角的名字、别名或描述来源。
            const skip = isSurvivalGhostPerson || (person => isSurvivalGhostRecord(person, {
                leadName: lead?.name || protagonists[0], tavernUserName: context.name1,
                tavernUserBio: context.powerUserSettings?.persona_description,
            }));
            names = names.filter(name => !skip({ name }));
            protagonists = protagonists.filter(name => !skip({ name }));
            cards = cards.filter(card => card && !skip({ name: card.name, description: cardText(card) })
                && card.name !== lead?.name && !protagonists.includes(card.name));
        }
        const people = names.map(name => {
            if (survival && (protagonists.includes(name) || name === lead?.name || name === '主角')) {
                return { name, own: profile, summary: profile };
            }
            const sources = protagonists.includes(name) ? [name, context.name1, ...protagonistCards] : [name];
            const aliases = [...new Set(sources.filter(Boolean).flatMap(aliasesOf))];
            const npc = survival && getSurvivorByRef?.(name);
            const own = [npc && survivalGenderLabel(npc) && npcPromptName(npc),
                ...cards.filter(card => card && aliases.includes(card.name)).map(cardText)].filter(Boolean).join('\n');
            return { name, own, summary: own };
        });
        const group = context?.groupId != null && Array.isArray(context.groups)
            ? context.groups.find(item => item?.id === context.groupId) : null;
        const settings = cards.filter(card => card && (card === active || group?.members?.includes(card.avatar)))
            .map(card => `【${card.name}】\n${cardText(card)}`).filter(Boolean).join('\n\n');
        const userPersona = !survival && protagonists.length ? [
            text(context?.name1) ? `User：${text(context.name1)}` : '',
            text(context?.powerUserSettings?.persona_description),
        ].filter(Boolean).join('\n') : '';
        if (typeof resolveWorldInfo !== 'function') return { ok: false, reason: 'WORLDINFO_UNAVAILABLE' };
        try {
            const resolved = await resolveWorldInfo({ numberedText: history });
            if (resolved?.ok !== true) return { ok: false, reason: resolved?.reason || 'WORLDINFO_RESOLVE_FAILED' };
            if (typeof resolved.text !== 'string') return { ok: false, reason: 'WORLDINFO_INVALID' };
            return { ok: true, people, history, settings, worldInfo: text(resolved.text), userPersona, protagonists };
        } catch {
            return { ok: false, reason: 'WORLDINFO_RESOLVE_THREW' };
        }
    };
}
