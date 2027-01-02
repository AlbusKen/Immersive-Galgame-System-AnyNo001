import { survivalGenderLabel } from './survivor-gender.js';
import { buildDirectorMessages, buildEventSpawnOp, extractDirectorJson, sanitizeDirectorEvent } from './camp-event-director.js';
import { settlementRules } from './event-settlement-rules.js';

// 时段调度器传入本队独立的 recall；提示词不展开营地状态。
export async function requestSquadEvent(secondaryLlm, { state, exp, recall, shouldStart, signal, resolveWorldInfo }, presetName) {
    const squad = exp.squad.map(id => state.survivors.byId[id]).filter(Boolean);
    const leader = squad.find(member => member.id === exp.leader);
    if (!leader) return { ok: false, reason: '缺少外派领队' };
    const rules = settlementRules();
    const resources = Object.keys(state.camp.resources);
    const user = JSON.stringify({ place: recall.query, leader: leader.id,
        squad: squad.map(s => ({ id: s.id, name: s.name, gender: survivalGenderLabel(s) || undefined })),
        resources, itemCatalog: rules.craftItems });
    const prompt = await buildDirectorMessages({
        resolveWorldInfo, signal, shouldStart,
        system: `为委派小队写一件目的地附近的野外突发事件，只用本队成员。只输出一个 JSON 对象：title、summary（梗概）、message（队长第一人称无线电来电，请营长决断）、choices。choices 恰好三项，各含 id、label、desc、outcomeText（结果文案1～100字）和结算代码。\n${rules.text}`,
        user, description: [user, recall.query].filter(Boolean).join('\n'),
    });
    if (!prompt.ok) return prompt;
    const req = { recall, messages: prompt.messages };
    const day = state.clock.day;
    let reason = '小队来电缺少梗概、对话或三项完整选项';
    for (let attempt = 0; attempt < 3; attempt++) {
        if (!shouldStart()) return { ok: false, reason: 'request-stale' };
        let reply;
        try {
            reply = await secondaryLlm.request(req, { leaseKey: 'radio-director', presetName, shouldStart });
        } catch (error) {
            reason = error?.reason || error?.message || '小队来电请求失败';
            if (reason === 'request-stale' || reason === 'secondary-llm-busy') break;
            continue;
        }
        const raw = extractDirectorJson(typeof reply === 'string' ? reply : reply?.text);
        if (typeof raw?.message !== 'string' || !raw.message.trim() || raw.message.length > 400) continue;
        // 与据点导演走同一次结构清洗和 validateEventSettlements；队员不是在营前置条件。
        const event = sanitizeDirectorEvent(raw, state, { generatedDay: day, squad, resources });
        if (!event) continue;
        const op = buildEventSpawnOp(event, day);
        return { ok: true, op: { ...op, op: 'radio-spawn', context: 'camp', expId: exp.expId,
            speakerId: leader.id, message: raw.message.trim() } };
    }
    return { ok: false, reason };
}
