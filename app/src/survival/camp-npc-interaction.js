// 基地内角色异步互动渠道（2026-11-25 助手裁决 / 计划第 13 节）：
// - 所有营地内与幸存者的 AI 对话一律走数据库 callAI 独立异步通道（secondaryLlm.request），
//   使用每个幸存者独立的 leaseKey（camp-npc:<survivorId>），在酒馆零层探索 busy 期间也可并行发起；
// - 呈现统一非阻塞状态流：idle -> generating（生成中）-> ready-unread（有新回复，点击查看）-> read（已阅）；
// - 不写入任何物理楼层，不占用零层主线正文。

import { parseBodySurvivalTags } from './turn-journal/replay.js';

const CHAT_STORAGE_PREFIX = 'igs_surv_npc_chat_v1:';
const MAX_PERSISTED_BYTES = 56000;

export function createCampNpcInteraction({
    secondaryLlm = null,
    getPresetName = () => '',
    getCampSummary = () => '',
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
            messages: t.messages.map((m) => ({ ...m })),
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

    function buildPrompt(thread, { playerText, survivorProfile = {}, narrativeFields = null, recalledChroniclesPrompt = '', threatCluePrompt = '' } = {}) {
        const campBrief = typeof getCampSummary === 'function' ? String(getCampSummary() || '').trim() : '';
        const historyLines = thread.messages.slice(-6).map((m) => `${m.role === 'user' ? '营长' : thread.survivorName}：${m.text}`).join('\n');
        const narrativeText = narrativeFields && typeof narrativeFields === 'object'
            ? Object.entries(narrativeFields).map(([k, v]) => `${k}: ${v}`).join('；')
            : '';

        const appearanceLine = String(survivorProfile.appearance || survivorProfile.spriteDesc || '').trim();
        const systemLines = [
            `你是末日避难所中的幸存者「${thread.survivorName}」，正在营地内与营长进行日常短对话。`,
            survivorProfile.roleTitle ? `身份：${survivorProfile.roleTitle}` : '',
            appearanceLine ? `外貌与着装：${appearanceLine}` : '',
            Number.isFinite(survivorProfile.favor) ? `当前对营长好感：${survivorProfile.favor}` : '',
            narrativeText ? `人物档案：${narrativeText}` : '',
            campBrief ? `营地近况：${campBrief}` : '',
            String(recalledChroniclesPrompt || '').trim(),
            String(threatCluePrompt || '').trim(),
            '要求：保持末日废土氛围，用自然简洁的中文回复（120-260字），只扮演该角色，不要推进主线探索或越权更改资源；严禁输出任何 XML 闭合标签。若情绪有明显波动，可在末尾附带一条 [surv:favor|姓名|微涨/上升/微降|简短原因]。',
        ].filter(Boolean).join('\n');

        return [
            { role: 'system', content: systemLines },
            ...(historyLines ? [{ role: 'user', content: `近期营地对话：\n${historyLines}` }] : []),
            { role: 'user', content: String(playerText || '').trim() },
        ];
    }

    async function send({
        survivorId,
        survivorName = '',
        playerText = '',
        survivorProfile = {},
        narrativeFields = null,
        recalledChroniclesPrompt = '',
        threatCluePrompt = '',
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

        const thread = ensureThread(id, survivorName || survivorProfile?.name || id);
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

        const prompt = buildPrompt(thread, { playerText: text, survivorProfile, narrativeFields, recalledChroniclesPrompt, threatCluePrompt });
        const presetName = typeof getPresetName === 'function' ? String(getPresetName() || '').trim() : '';

        let res;
        try {
            res = await secondaryLlm.request({ messages: prompt }, {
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

        if (res && typeof res === 'object' && res.ok === false) {
            thread.phase = 'error';
            thread.lastError = res?.message || res?.reason || '副 API 未返回回复';
            notify(id);
            return { ok: false, reason: res?.reason || 'npc-call-failed', message: thread.lastError };
        }

        const replyText = String(typeof res === 'string' ? res : (res?.text || res?.content || '')).trim();
        if (!replyText) {
            thread.phase = 'error';
            thread.lastError = '模型返回空回复';
            notify(id);
            return { ok: false, reason: 'npc-reply-empty', message: thread.lastError };
        }

        const extractedFavor = parseBodySurvivalTags(replyText).filter((t) => t.kind === 'favor');
        const clueTagMatched = /\[clue:unlock\]/i.test(replyText);
        const cleanReply = replyText
            .replace(/\[clue:unlock\]/gi, '')
            .replace(/(?:\[|【)surv:[a-z0-9_-]+(?:\||｜)[^\]】]*(?:\]|】)/gi, '')
            .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
            .replace(/<\/?br\s*\/?>/gi, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();

        thread.messages.push({ role: 'assistant', text: cleanReply || replyText, at: Date.now() });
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

        if (clueTagMatched && typeof onThreatClueUnlocked === 'function') {
            try {
                await onThreatClueUnlocked({
                    survivorId: id,
                    survivorName: thread.survivorName,
                    reply: cleanReply || replyText,
                });
            } catch { /* ignore */ }
        }

        if (typeof onChronicleRecorded === 'function') {
            try {
                await onChronicleRecorded({
                    survivorId: id,
                    survivorName: thread.survivorName,
                    playerText: text,
                    reply: cleanReply || replyText,
                    favorTags: extractedFavor,
                });
            } catch { /* ignore */ }
        }

        return {
            ok: true,
            survivorId: id,
            reply: cleanReply || replyText,
            favorTags: extractedFavor,
            thread: getThread(id),
        };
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
