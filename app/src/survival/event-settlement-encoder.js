import { settlementRules, validateEventSettlements } from './event-settlement-rules.js';

const MAX_ATTEMPTS = 3;
const text = value => typeof value === 'string' ? value.trim() : '';
const ids = entries => entries.map(entry => text(entry?.id ?? entry)).filter(Boolean);

/** 只编码文案，不读写事件或账本。结局返回一份代码；选项按输入顺序一一对应。 */
export async function encodeEventSettlements(secondaryLlm, {
    choices, ending, participants = [], resources, itemCatalog, profile = 'camp', signal, shouldStart,
} = {}) {
    const options = Array.isArray(choices) ? choices.map(choice => ({
        title: text(choice?.title ?? choice?.label),
        outcomeText: text(choice?.outcomeText),
    })) : [];
    const result = text(ending);
    if (!result && (!options.length || options.some(option => !option.title || !option.outcomeText))) {
        return { ok: false, reason: 'event-settlement-input' };
    }
    const rules = settlementRules(profile);
    const lists = { participants: ids(participants), resources: ids(resources ?? rules.resources), itemCatalog: ids(itemCatalog ?? rules.craftItems) };
    const count = result ? 1 : options.length;
    const req = {
        system: `只将结果文案编码为结算代码，不改写文案。按输入顺序输出严格 JSON 数组，共 ${count} 项，不要 Markdown 或解释。\n${rules.text}`,
        user: JSON.stringify({ ...lists, ...(result ? { ending: result } : { choices: options }) }),
    };
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        if (signal?.aborted || shouldStart?.() === false) return { ok: false, reason: 'event-settlement-cancelled' };
        let raw;
        try {
            raw = await secondaryLlm.request(req, { leaseKey: 'event-settlement', signal, shouldStart });
        } catch (error) {
            const reason = error?.reason || 'event-settlement-request';
            if (reason === 'request-stale' || reason === 'secondary-llm-busy' || signal?.aborted
                || shouldStart?.() === false || attempt + 1 === MAX_ATTEMPTS) {
                return { ok: false, reason };
            }
            continue;
        }
        if (signal?.aborted || shouldStart?.() === false) return { ok: false, reason: 'event-settlement-cancelled' };
        if (typeof raw !== 'string') continue;
        let parsed;
        try { parsed = JSON.parse(raw); } catch { continue; }
        if (!Array.isArray(parsed) || parsed.length !== count) continue;
        const codes = validateEventSettlements(parsed, { ...lists, profile, source: 'encoder' });
        if (codes) return { ok: true, codes };
    }
    return { ok: false, reason: 'event-settlement-invalid' };
}
