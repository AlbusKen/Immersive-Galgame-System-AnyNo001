// 生存版 host/tavern-helper-adapter.js 替换包装：
// 当 globalObject 已注册零层生存版运行时：
// 1. getSillyTavernContext(globalObject) 返回只读逻辑代理：.chat 投影自 logicalSource（同 revision 保持引用稳定），
//    并拦截 saveChat / updateMessageBlock / sendMessageAsUser / generate / generateRaw / 写斜杠命令，统一返回 zero-layer-write-forbidden；
// 2. getTavernHelper(globalObject) 返回受保护代理：getChatMessages 读逻辑源，setChatMessages / typeAndSend / generate / generateRaw / 禁令斜杠命令全部受控；
// 3. createTavernHelperAdapter 直接返回 createZeroLayerHostAdapter；
// 4. ensureMessageImagePlaceholders / removeMessageImagePlaceholders 返回 zero-layer-write-forbidden。
// 不修改 window.SillyTavern 或 window.TavernHelper 本体，不影响数据库插件与零层原生管线。

import {
    chatMessageFlags,
    createTavernHelperAdapter as createBaseTavernHelperAdapter,
    getCandidateDocuments,
    getChatFromContext as getBaseChatFromContext,
    getMessageScopedRoots,
    getSillyTavernContext as getBaseSillyTavernContext,
    getTavernHelper as getBaseTavernHelper,
    isReadableTurn,
    isTurnCandidate,
} from '../host/tavern-helper-adapter.js';
import { toLogicalChatList, toLogicalTurnMessages } from './logical-message-view.js';
import { createZeroLayerHostAdapter } from './zero-layer-host-adapter.js';
import {
    getZeroLayerRuntime,
    isForbiddenSlashCommand,
    zeroLayerForbiddenError,
    zeroLayerWriteForbidden,
} from './zero-layer-guard.js';

export {
    chatMessageFlags,
    getCandidateDocuments,
    getMessageScopedRoots,
    isReadableTurn,
    isTurnCandidate,
};

const EMPTY_FROZEN_CHAT = Object.freeze([]);
const CONTEXT_PROXY_CACHE = new WeakMap();
const HELPER_PROXY_CACHE = new WeakMap();

function readStableLogicalChat(runtime) {
    const source = runtime && runtime.logicalSource;
    if (!source || typeof source.getCached !== 'function') return EMPTY_FROZEN_CHAT;
    const snap = source.getCached();
    if (!snap || snap.ok !== true) return EMPTY_FROZEN_CHAT;
    const sig = `${snap.sessionId}|${snap.branchId}|${snap.revision}|${snap.headTurnId ?? ''}|${snap.turns.length}`;
    if (runtime._logicalChatCache && runtime._logicalChatCache.sig === sig) {
        return runtime._logicalChatCache.chat;
    }
    const projected = toLogicalChatList(snap);
    const chat = projected.ok && Array.isArray(projected.chat)
        ? Object.freeze(projected.chat)
        : EMPTY_FROZEN_CHAT;
    runtime._logicalChatCache = { sig, chat };
    return chat;
}

function createContextProxy(rawCtx, runtime) {
    const diag = () => runtime.diagnostics || null;
    const forbiddenSaveChat = async () => zeroLayerWriteForbidden('context.saveChat', '零层模式禁止直接调用 saveChat。', diag());
    const forbiddenSaveChatConditional = async () => zeroLayerWriteForbidden('context.saveChatConditional', '零层模式禁止直接调用 saveChatConditional。', diag());
    const forbiddenUpdateMessageBlock = (messageId) => zeroLayerWriteForbidden('context.updateMessageBlock', '零层模式禁止调用 updateMessageBlock 改写物理楼层。', diag(), { messageId: messageId ?? null });
    const forbiddenSendMessageAsUser = async () => zeroLayerWriteForbidden('context.sendMessageAsUser', '零层模式禁止调用 sendMessageAsUser 发送物理用户楼。', diag());
    const forbiddenGenerate = async () => { throw zeroLayerForbiddenError('context.generate', '零层模式禁止调用 context.generate。', diag()); };
    const forbiddenGenerateQuiet = async () => { throw zeroLayerForbiddenError('context.generateQuietPrompt', '零层模式禁止调用 context.generateQuietPrompt；副请求请走 shujuku-secondary-llm。', diag()); };
    const routedGenerateRaw = async (params) => {
        if (runtime.secondaryLlm && typeof runtime.secondaryLlm.request === 'function' && params && typeof params === 'object') {
            if (typeof params.prompt === 'string' || typeof params.systemPrompt === 'string') {
                return runtime.secondaryLlm.request(
                    { system: String(params.systemPrompt || ''), user: String(params.prompt || '') },
                    { leaseKey: 'ctx-generate-raw' },
                );
            }
        }
        throw zeroLayerForbiddenError('context.generateRaw', '零层模式禁止直接调用 context.generateRaw。', diag());
    };
    const guardedSlash = (origName) => async function guardedExecSlash(command, ...rest) {
        if (isForbiddenSlashCommand(command)) {
            const res = zeroLayerWriteForbidden(`context.${origName}`, `零层模式禁止执行物理写入/生成命令：${String(command || '').slice(0, 40)}`, diag());
            return { isError: true, isAborted: true, pipe: '', ...res };
        }
        if (typeof rawCtx[origName] === 'function') {
            return rawCtx[origName].call(rawCtx, command, ...rest);
        }
        return { isError: true, pipe: '' };
    };
    const guardedExec = guardedSlash('executeSlashCommands');
    const guardedExecOpts = guardedSlash('executeSlashCommandsWithOptions');

    return new Proxy(rawCtx, {
        get(target, prop, receiver) {
            if (prop === 'chat') return readStableLogicalChat(runtime);
            if (prop === 'saveChat') return forbiddenSaveChat;
            if (prop === 'saveChatConditional') return forbiddenSaveChatConditional;
            if (prop === 'updateMessageBlock') return forbiddenUpdateMessageBlock;
            if (prop === 'sendMessageAsUser') return forbiddenSendMessageAsUser;
            if (prop === 'generate') return forbiddenGenerate;
            if (prop === 'generateRaw') return routedGenerateRaw;
            if (prop === 'generateQuietPrompt') return forbiddenGenerateQuiet;
            if (prop === 'executeSlashCommands') return guardedExec;
            if (prop === 'executeSlashCommandsWithOptions') return guardedExecOpts;
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}

function createHelperProxy(rawHelper, runtime) {
    const diag = () => runtime.diagnostics || null;
    const forbiddenSetChatMessages = async () => zeroLayerWriteForbidden('TavernHelper.setChatMessages', '零层模式禁止调用 setChatMessages 改写物理楼层。', diag());
    const forbiddenCreateChatMessages = async () => zeroLayerWriteForbidden('TavernHelper.createChatMessages', '零层模式禁止新增物理楼层。', diag());
    const forbiddenDeleteChatMessages = async () => zeroLayerWriteForbidden('TavernHelper.deleteChatMessages', '零层模式禁止删除物理楼层。', diag());
    const forbiddenTypeAndSend = async () => zeroLayerWriteForbidden('TavernHelper.typeAndSend', '零层模式禁止经 TavernHelper.typeAndSend 发送物理用户楼。', diag());
    const forbiddenGenerate = async () => { throw zeroLayerForbiddenError('TavernHelper.generate', '零层模式禁止调用 TavernHelper.generate。', diag()); };
    const routedGenerateRaw = async (params) => {
        if (runtime.secondaryLlm && typeof runtime.secondaryLlm.request === 'function' && params && typeof params === 'object') {
            if (Array.isArray(params.ordered_prompts)) {
                return runtime.secondaryLlm.request({ messages: params.ordered_prompts }, { leaseKey: 'helper-generate-raw' });
            }
            if (typeof params.prompt === 'string' || typeof params.systemPrompt === 'string') {
                return runtime.secondaryLlm.request(
                    { system: String(params.systemPrompt || ''), user: String(params.prompt || '') },
                    { leaseKey: 'helper-generate-raw' },
                );
            }
        }
        throw zeroLayerForbiddenError('TavernHelper.generateRaw', '零层模式禁止直接调用 TavernHelper.generateRaw。', diag());
    };
    const guardedTriggerSlash = async (command, ...rest) => {
        if (isForbiddenSlashCommand(command)) {
            return zeroLayerWriteForbidden('TavernHelper.triggerSlash', `零层模式禁止执行物理写入/生成命令：${String(command || '').slice(0, 40)}`, diag());
        }
        if (typeof rawHelper.triggerSlash === 'function') {
            return rawHelper.triggerSlash.call(rawHelper, command, ...rest);
        }
        return { ok: false, reason: 'missing-trigger-slash' };
    };
    const logicalGetChatMessages = () => {
        const snap = runtime.logicalSource?.getCached?.();
        const projected = toLogicalTurnMessages(snap);
        if (!projected.ok) return [];
        return projected.messages.map((m) => ({
            message_id: m.ordinal,
            turnId: m.turnId,
            role: 'assistant',
            is_user: false,
            is_hidden: false,
            message: m.body,
            mes: m.body,
            input: m.input,
            isLogical: true,
        }));
    };

    return new Proxy(rawHelper, {
        get(target, prop, receiver) {
            if (prop === 'setChatMessages') return forbiddenSetChatMessages;
            if (prop === 'createChatMessages') return forbiddenCreateChatMessages;
            if (prop === 'deleteChatMessages') return forbiddenDeleteChatMessages;
            if (prop === 'typeAndSend') return forbiddenTypeAndSend;
            if (prop === 'generate') return forbiddenGenerate;
            if (prop === 'generateRaw') return routedGenerateRaw;
            if (prop === 'triggerSlash') return guardedTriggerSlash;
            if (prop === 'getChatMessages') return logicalGetChatMessages;
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}

export function getSillyTavernContext(globalObject = globalThis.window || globalThis) {
    const raw = getBaseSillyTavernContext(globalObject);
    if (!raw || typeof raw !== 'object') return raw;
    const runtime = getZeroLayerRuntime(globalObject);
    if (!runtime) return raw;
    let byCtx = CONTEXT_PROXY_CACHE.get(runtime);
    if (!byCtx) {
        byCtx = new WeakMap();
        CONTEXT_PROXY_CACHE.set(runtime, byCtx);
    }
    let proxy = byCtx.get(raw);
    if (!proxy) {
        proxy = createContextProxy(raw, runtime);
        byCtx.set(raw, proxy);
    }
    return proxy;
}

export function getTavernHelper(globalObject = globalThis.window || globalThis) {
    const raw = getBaseTavernHelper(globalObject);
    if (!raw || typeof raw !== 'object') return raw;
    const runtime = getZeroLayerRuntime(globalObject);
    if (!runtime) return raw;
    let byHelper = HELPER_PROXY_CACHE.get(runtime);
    if (!byHelper) {
        byHelper = new WeakMap();
        HELPER_PROXY_CACHE.set(runtime, byHelper);
    }
    let proxy = byHelper.get(raw);
    if (!proxy) {
        proxy = createHelperProxy(raw, runtime);
        byHelper.set(raw, proxy);
    }
    return proxy;
}

export function getChatFromContext(globalObject = globalThis.window || globalThis) {
    const runtime = getZeroLayerRuntime(globalObject);
    if (runtime) return readStableLogicalChat(runtime);
    return getBaseChatFromContext(globalObject);
}

export function createTavernHelperAdapter(globalObject = globalThis.window || globalThis, deps = {}) {
    if (getZeroLayerRuntime(globalObject) || deps.zeroLayer !== false) {
        return createZeroLayerHostAdapter(globalObject, deps);
    }
    return createBaseTavernHelperAdapter(globalObject);
}

export function ensureMessageImagePlaceholders(message) {
    const runtime = getZeroLayerRuntime(globalThis.window || globalThis);
    return zeroLayerWriteForbidden(
        'ensureMessageImagePlaceholders',
        '零层模式禁止改写物理楼层 DOM 插入图片占位符。',
        runtime?.diagnostics || null,
        { messageId: message?.id ?? null },
    );
}

export function removeMessageImagePlaceholders(message) {
    const runtime = getZeroLayerRuntime(globalThis.window || globalThis);
    return zeroLayerWriteForbidden(
        'removeMessageImagePlaceholders',
        '零层模式禁止改写物理楼层 DOM 移除图片占位符。',
        runtime?.diagnostics || null,
        { messageId: message?.id ?? null },
    );
}
