// 生存版零层宿主适配器：
// 1. 全部聊天/楼层读取改走逻辑聊天源（logical-chat-source + logical-message-view），绝不读取物理 SillyTavern.chat 或楼层 DOM；
// 2. 全部物理写入与物理发送路径（用户楼发送、/send、sendMessageAsUser、resumeReply、updateMessageBlock、editFloor、
//    setChatMessages、saveChat、楼层 DOM 占位符改写）在零层下统一返回 zero-layer-write-forbidden 并记录诊断；
// 3. 副请求（generate / generateRaw 携带副请求提示词）路由到 s04 的 shujuku-secondary-llm 适配器，不碰宿主 generateRaw。

import { appendInputDraft } from '../host/input-channel.js';
import {
    findLogicalTurnById,
    findLogicalTurnByOrdinal,
    getAdjacentLogicalMessage,
    toCurrentReaderMessage,
    toLogicalTurnMessages,
    toOpeningSeedView,
} from './logical-message-view.js';
import {
    getZeroLayerRuntime,
    isForbiddenSlashCommand,
    zeroLayerWriteForbidden,
} from './zero-layer-guard.js';

function safeCandidateDocs(globalObject) {
    const docs = [];
    const add = (doc) => { if (doc && typeof doc.querySelector === 'function' && !docs.includes(doc)) docs.push(doc); };
    try { add(globalObject && globalObject.document); } catch { /* ignore */ }
    try { add(globalObject && globalObject.top && globalObject.top.document); } catch { /* ignore */ }
    if (typeof document !== 'undefined') add(document);
    return docs;
}

function setTextareaValue(globalObject, text, onlyIfEmpty = false, focus = true) {
    const value = String(text == null ? '' : text);
    for (const doc of safeCandidateDocs(globalObject)) {
        let textarea = null;
        try { textarea = doc.querySelector('#send_textarea'); } catch { textarea = null; }
        if (!textarea) continue;
        try {
            if (onlyIfEmpty && String(textarea.value ?? '') !== '') return { ok: false, reason: 'draft-not-empty' };
            const view = doc.defaultView || globalThis.window || globalThis;
            const proto = view && view.HTMLTextAreaElement && view.HTMLTextAreaElement.prototype;
            const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && typeof desc.set === 'function') desc.set.call(textarea, value);
            else textarea.value = value;
            if (typeof textarea.dispatchEvent === 'function' && typeof view?.Event === 'function') {
                textarea.dispatchEvent(new view.Event('input', { bubbles: true }));
                textarea.dispatchEvent(new view.Event('change', { bubbles: true }));
            }
            if (focus && typeof textarea.focus === 'function') textarea.focus();
            return { ok: true, reason: 'host-dom-fill' };
        } catch {
            return { ok: false, reason: 'host-dom-fill-failed' };
        }
    }
    return { ok: false, reason: 'missing-host-input' };
}

function toSecondaryPrompt(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (Array.isArray(raw.ordered_prompts)) {
        const messages = raw.ordered_prompts
            .filter((item) => item && typeof item === 'object' && typeof item.role === 'string' && typeof item.content === 'string')
            .map((item) => ({ role: item.role, content: item.content }));
        return messages.length ? { messages } : null;
    }
    if (Array.isArray(raw.messages)) {
        return { messages: raw.messages };
    }
    if (typeof raw.systemPrompt === 'string' || typeof raw.prompt === 'string') {
        return { system: String(raw.systemPrompt || ''), user: String(raw.prompt || '') };
    }
    if (typeof raw.system === 'string' || typeof raw.user === 'string') {
        return { system: String(raw.system || ''), user: String(raw.user || '') };
    }
    return null;
}

export function createZeroLayerHostAdapter(globalObject = globalThis.window || globalThis, deps = {}) {
    let lastReadResult = null;
    let submitTurnHandler = typeof deps.submitTurnHandler === 'function' ? deps.submitTurnHandler : null;

    const getRuntime = () => getZeroLayerRuntime(globalObject);
    const getLogicalSource = () => deps.logicalSource || getRuntime()?.logicalSource || null;
    const getSecondaryLlm = () => deps.secondaryLlm || getRuntime()?.secondaryLlm || null;
    const getDiagnostics = () => deps.diagnostics || getRuntime()?.diagnostics || null;
    const getSubmitHandler = () => submitTurnHandler || getRuntime()?.submitTurnHandler || null;
    const speakerFallback = snap => (deps.createSpeakerFallback || getRuntime()?.createSpeakerFallback)?.(snap);
    const currentSourceFilter = () => (typeof deps.getSourceFilter === 'function' ? deps.getSourceFilter() : getRuntime()?.getSourceFilter?.()) || null;

    async function readSnapshot({ force = false } = {}) {
        const source = getLogicalSource();
        if (!source || typeof source.read !== 'function') {
            lastReadResult = {
                ok: false,
                state: 'waiting',
                reason: 'not-ready',
                message: '逻辑聊天源尚未就绪。',
                turns: null,
            };
            return lastReadResult;
        }
        let result = await source.read(force ? { force: true } : undefined);
        // 并发 UI 刷新导致的 request-stale 不应让阅读器误报 no-message：优先回退最新缓存，否则强制重读一次
        if (!result || result.ok !== true) {
            if (result?.reason === 'request-stale') {
                const cached = typeof source.getCached === 'function' ? source.getCached() : null;
                if (cached && cached.ok === true) {
                    result = cached;
                } else {
                    result = await source.read({ force: true });
                }
            } else if (!force && result?.state === 'waiting') {
                const cached = typeof source.getCached === 'function' ? source.getCached() : null;
                if (cached && cached.ok === true) {
                    result = cached;
                }
            }
        }
        lastReadResult = result;
        return result;
    }

    async function readProjectedViews() {
        const snap = await readSnapshot();
        const inferSpeakers = speakerFallback(snap);
        const sourceFilter = currentSourceFilter();
        const projected = toLogicalTurnMessages(snap, inferSpeakers, sourceFilter);
        if (!projected.ok) return { ok: false, snapshot: snap, projected, views: [] };
        if (projected.messages.length > 0) {
            return { ok: true, snapshot: snap, projected, views: projected.messages };
        }
        const seed = toOpeningSeedView(snap, inferSpeakers, sourceFilter);
        return { ok: true, snapshot: snap, projected, views: seed ? [seed] : [] };
    }

    function setSubmitTurnHandler(handler) {
        submitTurnHandler = typeof handler === 'function' ? handler : null;
    }

    return {
        isZeroLayerMode: true,
        setSubmitTurnHandler,
        getLastReadState() {
            return lastReadResult ? { ...lastReadResult } : null;
        },

        async getLastMessageId() {
            const { ok, views } = await readProjectedViews();
            if (!ok || !views.length) return null;
            return views[views.length - 1].ordinal;
        },

        async getCurrentMessage() {
            const snap = await readSnapshot();
            const sourceFilter = currentSourceFilter();
            const current = toCurrentReaderMessage(snap, speakerFallback(snap), sourceFilter);
            if (current.ok && current.message) return current.message;
            // 若当前读取失败或开场白暂未同步，强制重读一次并按投影列表回退最新逻辑楼层，避免误报 no-message
            const refreshed = await readSnapshot({ force: true });
            const inferSpeakers = speakerFallback(refreshed);
            const retryCurrent = toCurrentReaderMessage(refreshed, inferSpeakers, sourceFilter);
            if (retryCurrent.ok && retryCurrent.message) return retryCurrent.message;
            const projected = toLogicalTurnMessages(refreshed, inferSpeakers, sourceFilter);
            if (projected.ok) {
                if (projected.messages.length > 0) {
                    return projected.messages[projected.messages.length - 1];
                }
                return toOpeningSeedView(refreshed, inferSpeakers, sourceFilter);
            }
            return null;
        },

        async getMessageById(messageId) {
            if (messageId == null) return null;
            const lookup = (views) => {
                if (!views.length) return null;
                if (typeof messageId === 'string' && !/^\d+$/.test(messageId.trim())) {
                    return findLogicalTurnById(views, messageId);
                }
                const num = Number(messageId);
                if (!Number.isInteger(num) || num < 0) return null;
                return findLogicalTurnByOrdinal(views, num);
            };
            const first = await readProjectedViews();
            const hit = first.ok ? lookup(first.views) : null;
            if (hit) return hit;
            // 若缓存未含最新回合，强制重读一次再查，避免剧情目录「阅览 →」找不到新回合或落到旧缓存
            const snap = await readSnapshot({ force: true });
            const inferSpeakers = speakerFallback(snap);
            const sourceFilter = currentSourceFilter();
            const projected = toLogicalTurnMessages(snap, inferSpeakers, sourceFilter);
            if (!projected.ok) return null;
            const views = projected.messages.length > 0
                ? projected.messages
                : (toOpeningSeedView(snap, inferSpeakers, sourceFilter) ? [toOpeningSeedView(snap, inferSpeakers, sourceFilter)] : []);
            return lookup(views);
        },

        async listMessages() {
            const { ok, views } = await readProjectedViews();
            return ok ? views.slice() : [];
        },

        async listTurns() {
            const { ok, views } = await readProjectedViews();
            return ok ? views.slice() : [];
        },

        async getAdjacentMessage(messageId, delta = 1) {
            if (messageId == null) return null;
            const { ok, views } = await readProjectedViews();
            if (!ok || !views.length) return null;
            return getAdjacentLogicalMessage(views, messageId, delta);
        },

        isUserFloor() {
            // 逻辑回合消息视图代表完整逻辑回合正文，不含独立物理用户楼
            return false;
        },

        async jumpToMessage(messageId) {
            const found = await this.getMessageById(messageId);
            if (!found) return { ok: false, reason: 'message-not-found', messageId };
            return { ok: true, logical: true, messageId: found.ordinal, turnId: found.turnId };
        },

        async findRegenerateButton() {
            return null;
        },

        // ---- 以下全部为物理写入 / 物理发送 / 物理生成禁令路径 ----

        async resumeReply() {
            return zeroLayerWriteForbidden(
                'resumeReply',
                '零层模式不支持 continue/regenerate/trigger，请通过回合编排器提交下一回合。',
                getDiagnostics(),
            );
        },

        async typeAndSend(text, sendOptions = {}) {
            const submit = getSubmitHandler();
            if (typeof submit === 'function') {
                return submit(text, sendOptions);
            }
            return zeroLayerWriteForbidden(
                'typeAndSend',
                '零层模式禁止直接发送物理用户楼；回合编排器接入前拒绝物理发送。',
                getDiagnostics(),
                { chars: String(text ?? '').length },
            );
        },

        async sendMessageAsUser(text) {
            return zeroLayerWriteForbidden(
                'sendMessageAsUser',
                '零层模式禁止调用 sendMessageAsUser 新增物理用户楼。',
                getDiagnostics(),
                { chars: String(text ?? '').length },
            );
        },

        async triggerSlash(command) {
            const cmd = String(command ?? '').trim();
            if (isForbiddenSlashCommand(cmd)) {
                return zeroLayerWriteForbidden(
                    'triggerSlash',
                    `零层模式禁止执行物理写入/生成斜杠命令：${cmd.slice(0, 40)}`,
                    getDiagnostics(),
                    { command: cmd.slice(0, 80) },
                );
            }
            return zeroLayerWriteForbidden(
                'triggerSlash',
                `零层宿主适配器不执行未授权斜杠命令：${cmd.slice(0, 40)}`,
                getDiagnostics(),
                { command: cmd.slice(0, 80) },
            );
        },

        async generate(request, llmOptions = {}) {
            return zeroLayerWriteForbidden(
                'generate',
                '零层模式禁止调用宿主 TavernHelper.generate / context.generate；副请求请走 shujuku-secondary-llm。',
                getDiagnostics(),
                { hasRequest: Boolean(request), leaseKey: llmOptions?.leaseKey || null },
            );
        },

        async generateRaw(request, llmOptions = {}) {
            const secondaryLlm = getSecondaryLlm();
            const prompt = toSecondaryPrompt(request);
            if (secondaryLlm && typeof secondaryLlm.request === 'function' && prompt) {
                return secondaryLlm.request(prompt, {
                    ...(llmOptions && typeof llmOptions === 'object' ? llmOptions : {}),
                    leaseKey: (llmOptions && llmOptions.leaseKey) || 'host-generate-raw',
                });
            }
            return zeroLayerWriteForbidden(
                'generateRaw',
                '零层模式禁止调用宿主 generateRaw；请通过 shujuku-secondary-llm（AutoCardUpdaterAPI.callAI）发起副请求。',
                getDiagnostics(),
            );
        },

        async updateMessageBlock(messageId) {
            return zeroLayerWriteForbidden(
                'updateMessageBlock',
                '零层模式禁止调用 updateMessageBlock 改写物理楼层。',
                getDiagnostics(),
                { messageId: messageId ?? null },
            );
        },

        async editFloor(messageId) {
            return zeroLayerWriteForbidden(
                'editFloor',
                '零层模式禁止编辑物理楼层。',
                getDiagnostics(),
                { messageId: messageId ?? null },
            );
        },

        async setChatMessages() {
            return zeroLayerWriteForbidden(
                'setChatMessages',
                '零层模式禁止调用 setChatMessages 改写物理聊天楼层。',
                getDiagnostics(),
            );
        },

        async saveChat() {
            return zeroLayerWriteForbidden(
                'saveChat',
                '零层模式禁止生存版直接调用 saveChat 与零层载体并发落盘。',
                getDiagnostics(),
            );
        },

        async ensureMessageImagePlaceholders(messageId) {
            return zeroLayerWriteForbidden(
                'ensureMessageImagePlaceholders',
                '零层模式禁止向物理楼层 DOM 注入占位符。',
                getDiagnostics(),
                { messageId: messageId ?? null },
            );
        },

        async removeMessageImagePlaceholders(messageId) {
            return zeroLayerWriteForbidden(
                'removeMessageImagePlaceholders',
                '零层模式禁止修改物理楼层 DOM 占位符。',
                getDiagnostics(),
                { messageId: messageId ?? null },
            );
        },

        // Z3 保留宿主输入框草稿填充（只写草稿不发送）
        async setInputText(text) {
            return setTextareaValue(globalObject, text, false, true);
        },

        async fillEmptyInputText(text, { append = false, replace = '', focus = true } = {}) {
            for (const doc of safeCandidateDocs(globalObject)) {
                const input = doc.querySelector('#send_textarea');
                if (!input) continue;
                if (append) {
                    return setTextareaValue(globalObject, appendInputDraft(input.value, text, replace), false, focus);
                }
                if (String(input.value ?? '') !== '') return { ok: false, reason: 'draft-not-empty' };
                return setTextareaValue(globalObject, text, true, focus);
            }
            return { ok: false, reason: 'missing-readable-input' };
        },
    };
}
