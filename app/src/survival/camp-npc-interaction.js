// 基地内角色异步互动渠道（2026-11-25 助手裁决 / 计划第 13 节）：
// - 所有营地内与幸存者的 AI 对话一律走数据库 callAI 独立异步通道（secondaryLlm.request），
//   使用每个幸存者独立的 leaseKey（camp-npc:<survivorId>），在酒馆零层探索 busy 期间也可并行发起；
// - 呈现统一非阻塞状态流：idle -> generating（生成中）-> ready-unread（有新回复，点击查看）-> read（已阅）；
// - 不写入任何物理楼层，不占用零层主线正文。

import { parseBodySurvivalTags } from './turn-journal/replay.js';

export function createCampNpcInteraction({
    secondaryLlm = null,
    getPresetName = () => '',
    getCampSummary = () => '',
    maxHistoryPerNpc = 12,
} = {}) {
    const threads = new Map(); // survivorId -> thread state
    const listeners = new Set();

    function notify(survivorId) {
        const snap = getThread(survivorId);
        for (const fn of [...listeners]) {
            try { fn(snap); } catch { /* ignore */ }
        }
    }

    function ensureThread(survivorId, survivorName = '') {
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
        return [...threads.keys()].map((id) => getThread(id));
    }

    function markRead(survivorId) {
        const t = threads.get(String(survivorId || '').trim());
        if (!t) return getThread(survivorId);
        t.unreadCount = 0;
        if (t.phase === 'ready-unread') t.phase = 'read';
        notify(t.survivorId);
        return getThread(t.survivorId);
    }

    function buildPrompt(thread, { playerText, survivorProfile = {}, narrativeFields = null, recalledChroniclesPrompt = '' } = {}) {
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
        thread.phase = 'generating';
        thread.lastError = null;
        notify(id);

        const prompt = buildPrompt(thread, { playerText: text, survivorProfile, narrativeFields, recalledChroniclesPrompt });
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
        const cleanReply = replyText
            .replace(/\[surv:[a-z0-9_-]+\|[^\]]*\]/gi, '')
            .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '')
            .replace(/\s{2,}/g, ' ')
            .trim();

        thread.messages.push({ role: 'assistant', text: cleanReply || replyText, at: Date.now() });
        if (thread.messages.length > maxHistoryPerNpc * 2) {
            thread.messages = thread.messages.slice(-maxHistoryPerNpc * 2);
        }
        if (extractedFavor.length) {
            thread.pendingFavorTags.push(...extractedFavor);
        }
        thread.unreadCount += 1;
        thread.phase = 'ready-unread';
        thread.lastError = null;
        notify(id);

        if (typeof onChronicleRecorded === 'function') {
            try {
                await onChronicleRecorded({
                    survivorId: id,
                    survivorName: thread.survivorName,
                    playerText: text,
                    reply: cleanReply || replyText,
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
    }

    return {
        send,
        getThread,
        listThreads,
        markRead,
        subscribe,
        reset,
    };
}
