// 基地内角色异步互动渠道（2026-11-25 助手裁决 / 计划第 13 节）：
// - 所有营地内与幸存者的 AI 对话一律走数据库 callAI 独立异步通道（secondaryLlm.request），
//   使用每个幸存者独立的 leaseKey（camp-npc:<survivorId>），在酒馆零层探索 busy 期间也可并行发起；
// - 呈现统一非阻塞状态流：idle -> generating（生成中）-> ready-unread（有新回复，点击查看）-> read（已阅）；
// - 不写入任何物理楼层，不占用零层主线正文。

import { dialogueTagToOp, parseBodySurvivalTags } from './turn-journal/replay.js';
import { buildNpcPerspectivePacket, privateCasePrompt } from './npc-perspective.js';
import { resolveDialogueSkillCheck, revealsPrivateRole } from './camp-intrigue-engine.js';
import { evaluateSilentThreatPerception } from './threat-intel-engine.js';
import { stripCotBlocks } from './logical-message-view.js';
import { parseFavorDelta } from './survivor-engine.js';
import { SURVIVAL_FAVOR_LEVELS } from './format-input-prompt.js';

const CHAT_STORAGE_PREFIX = 'igs_surv_npc_chat_v1:';
const MAX_PERSISTED_BYTES = 56000;

// 检定是消息的附注，不是角色说的话；不拼入下一轮模型输入或衔接正文的对话摘录。
function checkAnnotation(m) {
    const { label, detail } = m.systemCheck || {};
    if (m.role !== 'assistant' || typeof label !== 'string' || typeof detail !== 'string'
        || revealsPrivateRole(label + detail) || /surv:/i.test(label + detail)) return {};
    return { systemCheck: { label: label.slice(0, 32), detail: detail.slice(0, 180) } };
}

function dialogueCheck(tags, checks, state, config, targetId, abilityScore, seed) {
    const tag = tags.find(t => t.kind === 'check');
    if (!tag || tag.parts.length !== 4) return null;
    const [stat, dc, nodeId, intent] = tag.parts;
    const candidate = checks.find(c => c.nodeId === nodeId);
    if (!candidate || !intent || dc !== String(candidate.dc)) return null;
    const check = resolveDialogueSkillCheck(state, config, { stat, dc: candidate.dc, nodeId, intent, targetId,
        caseId: candidate.caseId, abilityScore, seed });
    return check.ok ? check : null;
}

export function createCampNpcInteraction({
    secondaryLlm = null,
    getPresetName = () => '',

    storage = null,
    getScopeKey = null,
    maxHistoryPerNpc = 12,
} = {}) {
    const threads = new Map(); // survivorId -> thread state
    const listeners = new Set();
    let loadedScopeKey = null;

    function resolveScopeKey() {
        if (typeof getScopeKey !== 'function') return '';
        try {
            return String(getScopeKey() || '').trim();
        } catch {
            return '';
        }
    }

    function persistScope(scopeKey) {
        if (!storage || !scopeKey || typeof storage.setItem !== 'function') return;
        try {
            const payload = {};
            for (const [id, t] of threads.entries()) {
                if (!t || !Array.isArray(t.messages) || !t.messages.length) continue;
                payload[id] = {
                    survivorName: t.survivorName || id,
                    messages: t.messages.slice(-maxHistoryPerNpc * 2).map((m) => ({
                        role: m.role === 'user' ? 'user' : 'assistant',
                        text: String(m.text || '').slice(0, 480),
                        ...checkAnnotation(m),
                        at: Number(m.at) || 0,
                    })),
                };
            }
            let raw = JSON.stringify({ v: 1, threads: payload });
            if (raw.length > MAX_PERSISTED_BYTES) {
                for (const id of Object.keys(payload)) {
                    payload[id].messages = payload[id].messages.slice(-8);
                }
                raw = JSON.stringify({ v: 1, threads: payload });
            }
            if (raw.length <= MAX_PERSISTED_BYTES) {
                storage.setItem(`${CHAT_STORAGE_PREFIX}${scopeKey}`, raw);
            }
        } catch { /* ignore storage quota or restricted context */ }
    }

    function ensureScopeLoaded() {
        const scopeKey = resolveScopeKey();
        if (!scopeKey || scopeKey === loadedScopeKey) return;
        loadedScopeKey = scopeKey;
        threads.clear();
        if (!storage || typeof storage.getItem !== 'function') return;
        try {
            const raw = storage.getItem(`${CHAT_STORAGE_PREFIX}${scopeKey}`);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            const savedThreads = parsed && typeof parsed.threads === 'object' ? parsed.threads : null;
            if (!savedThreads) return;
            for (const [id, item] of Object.entries(savedThreads)) {
                if (!id || !item || !Array.isArray(item.messages)) continue;
                threads.set(id, {
                    survivorId: id,
                    survivorName: String(item.survivorName || id),
                    phase: item.messages.length ? 'read' : 'idle',
                    unreadCount: 0,
                    lastError: null,
                    messages: item.messages
                        .filter((m) => m && typeof m.text === 'string' && m.text.trim())
                        .slice(-maxHistoryPerNpc * 2)
                        .map((m) => ({
                            role: m.role === 'user' ? 'user' : 'assistant',
                            text: String(m.text).slice(0, 480),
                            ...checkAnnotation(m),
                            at: Number(m.at) || 0,
                        })),
                    pendingFavorTags: [],
                });
            }
        } catch { /* ignore corrupt cache */ }
    }

    function notify(survivorId) {
        const snap = getThread(survivorId);
        for (const fn of [...listeners]) {
            try { fn(snap); } catch { /* ignore */ }
        }
    }

    function ensureThread(survivorId, survivorName = '') {
        ensureScopeLoaded();
        const id = String(survivorId || '').trim();
        if (!threads.has(id)) {
            threads.set(id, {
                survivorId: id,
                survivorName: survivorName || id,
                phase: 'idle', // 'idle' | 'generating' | 'ready-unread' | 'read' | 'error'
                unreadCount: 0,
                lastError: null,
                messages: [],
                pendingFavorTags: [],
            });
        } else if (survivorName) {
            threads.get(id).survivorName = survivorName;
        }
        return threads.get(id);
    }

    function getThread(survivorId) {
        ensureScopeLoaded();
        const t = threads.get(String(survivorId || '').trim());
        if (!t) {
            return {
                survivorId: String(survivorId || '').trim(),
                survivorName: String(survivorId || '').trim(),
                phase: 'idle',
                unreadCount: 0,
                lastError: null,
                messages: [],
                pendingFavorTags: [],
            };
        }
        return {
            ...t,
            messages: t.messages.map((m) => ({ ...m, ...checkAnnotation(m) })),
            pendingFavorTags: t.pendingFavorTags.map((tag) => ({ ...tag })),
        };
    }

    function listThreads() {
        ensureScopeLoaded();
        return [...threads.keys()].map((id) => getThread(id));
    }

    function getRecentDialogueSnippets(survivorId, maxTurns = 2) {
        ensureScopeLoaded();
        const t = threads.get(String(survivorId || '').trim());
        if (!t || !Array.isArray(t.messages) || !t.messages.length) return [];
        const slice = t.messages.slice(-Math.max(1, maxTurns * 2));
        const snippets = [];
        for (let i = 0; i < slice.length; i += 2) {
            const pair = slice.slice(i, i + 2)
                .map((m) => `${m.role === 'user' ? '营长' : t.survivorName}：${m.text}`)
                .join(' ');
            if (pair.trim()) snippets.push(pair.trim());
        }
        return snippets.slice(-maxTurns);
    }

    function markRead(survivorId) {
        ensureScopeLoaded();
        const t = threads.get(String(survivorId || '').trim());
        if (!t) return getThread(survivorId);
        t.unreadCount = 0;
        if (t.phase === 'ready-unread') t.phase = 'read';
        notify(t.survivorId);
        return getThread(t.survivorId);
    }

    function buildPrompt(thread, { playerText, state, config, locationLabel, threatCluePrompt }) {
        // 当前输入已压入线程；旧调用方传来的全营简报、自由档案和预召回块都没有在场证明。
        const previous = thread.messages.slice(-7, -1);
        const p = buildNpcPerspectivePacket(state, thread.survivorId, { config, locationLabel });
        const content = [
            '被问到时可以说不清楚、没在场，或反问一句。别把营长的猜测当作事实，严禁编造。',
            '【活人感演绎与静默事件协议】',
            '冷峻写实，直白生活化口语。让情感驱动回应，别背职业说明书。平淡克制，把情绪藏在停顿、语速或一个具体小动作里。',
            '禁用「眼里闪过一丝不易察觉的……」「语气带着不容置疑的……」「空气仿佛凝固」等套话。',
            '不讨好玩家。你有自己的立场、顾虑和脾气，信任低、挨累或受冤时可以敷衍、冷淡、反呛。',
            '只写自己的话与动作，约60–180字。不抢话，绝不代写玩家的任何一句话、动作或解说玩家内心。不推进探索、不改资源，不输出 XML。',
            '仅在实际发生时于末尾静默附相应标记，每类最多一条，只能填自己的姓名，不解释规则，也不点明任何幕后身份。',
            `情绪变化 [surv:favor|姓名|${SURVIVAL_FAVOR_LEVELS}|原因]；是否信得过对方发生变化 [surv:trust|姓名|微涨/上升/大涨/微降/下降/骤降|原因]。`,
            '只有当场戳穿实质矛盾才附 [surv:intrigue-clue|strong/proof|姓名|破绽摘要]，只记可核实细节，确有实证才能用 proof。',
            '只有彻底撕破脸或被逼入绝境并实际爆发危机才附 [surv:incident|rebellion/assassination/sabotage|主谋名|简述]。',
        ].join('\n');
        const current = [
            '【你是谁与当下心境】',
            `你是末日避难所的${p.promptName}，${p.roleTitle}。正在和营长单独交谈。`, p.appearance, p.mood,
            '【你确实知道的事】', ...p.whereabouts, ...p.publicFacts,
            p.secretSelf && `仅供你自己把握，绝不能直接说出口：${p.secretSelf}`,
            p.secretSelf && '绝不无故自爆，不演眼神慌乱。冷静圆谎、转移话题或反问试探；只有营长精准戳中实质矛盾并步步紧逼时才露出言辞破绽或情绪裂隙。',
            '【你绝不知道的事】', ...p.blindSpots,
            threatCluePrompt && '只有自然谈及并透露了下面的具体征兆才附 [clue:unlock]。', threatCluePrompt,
            privateCasePrompt(p.privateCases),
            `【营长本句】${playerText}`,
        ].filter(Boolean).join('\n');
        const messages = [{ role: 'system', content }, ...previous.map(m => ({ role: m.role, content: m.text })), { role: 'user', content: current }];
        return { messages, checks: p.privateCases?.checks || [] };
    }

    async function send({
        survivorId,
        survivorName = '',
        playerText = '',
        survivorProfile = {},
        state = null,
        config = null,
        locationLabel = '',

        onTrustChanged = null,
        onDialogueCheckTriggered = null,
        abilityScore = null,
        seed,
        onIntrigueClueUpgraded = null,
        onIncidentTriggered = null,
        onThreatClueUnlocked = null,
        onChronicleRecorded = null,
        max_tokens = 2048,
    } = {}) {
        const id = String(survivorId || '').trim();
        const text = String(playerText || '').trim();
        if (!id) return { ok: false, reason: 'invalid-survivor-id' };
        if (!text) return { ok: false, reason: 'empty-player-text' };
        if (!secondaryLlm || typeof secondaryLlm.request !== 'function') {
            return { ok: false, reason: 'secondary-llm-unavailable' };
        }

        const profile = state?.survivors?.byId?.[id];
        if (state && !profile) return { ok: false, reason: 'survivor-not-found' };
        const name = profile?.name || survivorName || survivorProfile?.name || id;
        const view = state || { survivors: { byId: { [id]: { ...survivorProfile, name, id } } } };
        const thread = ensureThread(id, name);
        if (thread.phase === 'generating') {
            return { ok: false, reason: 'npc-interaction-in-flight', survivorId: id };
        }

        thread.messages.push({ role: 'user', text, at: Date.now() });
        if (thread.messages.length > maxHistoryPerNpc * 2) {
            thread.messages = thread.messages.slice(-maxHistoryPerNpc * 2);
        }
        persistScope(resolveScopeKey());
        thread.phase = 'generating';
        thread.lastError = null;
        notify(id);

        const perception = evaluateSilentThreatPerception(state, { mode: 'npc-chat', npc: profile, abilityScore, sessionId: seed });
        const active = state?.threat?.active;
        const clue = perception.detected && (active.clueBank?.[active.intelLevel]?.text || active.omen);
        const hint = clue && !revealsPrivateRole(clue) ? clue : '';
        const scope = resolveScopeKey();
        const presetName = typeof getPresetName === 'function' ? String(getPresetName() || '').trim() : '';

        let res, prompt;
        try {
            prompt = buildPrompt(thread, { playerText: text, state: view, config, locationLabel,
                threatCluePrompt: hint ? `你留意到：${hint}` : '' });
            const recall = { state: view, participantId: id, participants: [name], entities: [name, locationLabel],
                query: [name, locationLabel, text].filter(Boolean).join(' ') };
            res = await secondaryLlm.request({ messages: prompt.messages, recall }, {
                presetName,
                leaseKey: `camp-npc:${id}`,
                max_tokens,
            });
        } catch (error) {
            thread.phase = 'error';
            thread.lastError = String(error?.message || error || 'callAI 异常');
            notify(id);
            return { ok: false, reason: error?.reason || 'npc-call-threw', message: thread.lastError };
        }

        if (resolveScopeKey() !== scope || threads.get(id) !== thread) return { ok: false, reason: 'scope-changed' };
        if (res && typeof res === 'object' && res.ok === false) {
            thread.phase = 'error';
            thread.lastError = res?.message || res?.reason || '副 API 未返回回复';
            notify(id);
            return { ok: false, reason: res?.reason || 'npc-call-failed', message: thread.lastError };
        }

        const replyText = stripCotBlocks(String(typeof res === 'string' ? res : (res?.text || res?.content || ''))).trim();
        if (!replyText) {
            thread.phase = 'error';
            thread.lastError = '模型返回空回复';
            notify(id);
            return { ok: false, reason: 'npc-reply-empty', message: thread.lastError };
        }

        const tags = parseBodySurvivalTags(replyText);
        const extractedFavor = tags.filter(t => t.kind === 'favor' && [id, name].includes(t.parts[0])
            && parseFavorDelta(t.parts[1]) !== null && !revealsPrivateRole(t.raw));
        const trust = tags.find(t => t.kind === 'trust' && dialogueTagToOp(t, id, name));
        const contradiction = tags.some(t => t.kind === 'check') ? null
            : tags.find(t => t.kind === 'intrigue-clue' && dialogueTagToOp(t, id, name));
        const incident = tags.find(t => t.kind === 'incident' && ['rebellion', 'assassination', 'sabotage'].includes(t.parts[0])
            && [id, name].includes(t.parts[1]) && t.parts[2] && !revealsPrivateRole(t.raw));
        const clueTagMatched = Boolean(hint) && /[\[【]clue:unlock[\]】]/i.test(replyText);
        const cleanReply = replyText
            .replace(/[\[【](?:clue:unlock|surv:)[^\]】]*(?:[\]】]|$)/gi, '')
            .replace(/<\/?content\b[^>]*>/gi, '')
            .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
            .replace(/<\/?br\s*\/?>/gi, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();

        if (!cleanReply || revealsPrivateRole(cleanReply) || prompt.checks.some(c => cleanReply.includes(c.nodeId))) {
            thread.phase = 'error';
            thread.lastError = '没有收到有效对白';
            notify(id);
            return { ok: false, reason: 'npc-reply-invalid', message: thread.lastError };
        }
        const check = dialogueCheck(tags, prompt.checks, view, config, id, abilityScore, seed);
        const message = { role: 'assistant', text: cleanReply, at: Date.now() };
        if (check) message.systemCheck = {
            label: `${check.statLabel}检定 · ${check.passed ? '成功' : '未通过'}`,
            detail: check.revealText || '没能问出更多。',
        };
        thread.messages.push(message);
        if (thread.messages.length > maxHistoryPerNpc * 2) {
            thread.messages = thread.messages.slice(-maxHistoryPerNpc * 2);
        }
        persistScope(resolveScopeKey());
        if (extractedFavor.length) {
            thread.pendingFavorTags.push(...extractedFavor);
        }
        thread.unreadCount += 1;
        thread.phase = 'ready-unread';
        thread.lastError = null;
        notify(id);

        const result = {
            survivorId: id, survivorName: name, reply: cleanReply, favorTags: extractedFavor,
            ...(check ? { dialogueCheck: check } : {}),
            trustTags: trust ? [trust] : [], threatClueUnlocked: clueTagMatched,
            intrigueClueTags: contradiction ? [contradiction] : [], incidentTags: incident ? [incident] : [],
        };
        const trustOp = trust && dialogueTagToOp(trust, id, name);
        const clueOp = contradiction && dialogueTagToOp(contradiction, id, name);
        const callbacks = [
            [check && onDialogueCheckTriggered, check],
            [clueTagMatched && onThreatClueUnlocked, { op: perception.clueOp }],
            [trust && onTrustChanged, { op: trustOp, trustDelta: trustOp?.trustDelta, reason: trust?.parts[2] }],
            [contradiction && onIntrigueClueUpgraded, { op: clueOp, severity: clueOp?.severity, summary: clueOp?.summary }],
            [incident && onIncidentTriggered, { kind: incident?.parts[0], actorName: name, summary: incident?.parts[2] }],
            [onChronicleRecorded, { playerText: text }],
        ];
        for (const [fn, payload] of callbacks) {
            if (resolveScopeKey() !== scope) return { ok: false, reason: 'scope-changed' };
            if (typeof fn === 'function') {
                try { await fn({ ...result, ...payload }); } catch { /* 消费失败不丢失返回的事件 */ }
            }
        }
        return { ok: true, ...result, thread: getThread(id) };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function reset() {
        threads.clear();
        loadedScopeKey = null;
    }

    return {
        send,
        getThread,
        listThreads,
        getRecentDialogueSnippets,
        markRead,
        subscribe,
        reset,
    };
}
