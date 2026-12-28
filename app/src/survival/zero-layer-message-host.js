// 生存版零层消息宿主（包装 host/illustration-message-host.js）：
// 1. 保留只读元数据方法（getChatId、getUserName、readCharacterLore、readCardWorldbook、on）；
// 2. readFloor / readPreviousAiTexts 全部迁至逻辑聊天源，不再读取物理 SillyTavern.chat；
// 3. writeFloor 硬禁止，返回 zero-layer-write-forbidden 并记录诊断（不调用 setChatMessages / updateMessageBlock / saveChat）；
// 4. onImageFloorReady 改为订阅 logicalSource，在新逻辑回合发布时触发。

import { createIllustrationMessageHost } from '../host/illustration-message-host.js';
import { getZeroLayerRuntime, zeroLayerWriteForbidden } from './zero-layer-guard.js';
import { logicalFloorText, toOpeningSeedView } from './logical-message-view.js';

export function createZeroLayerMessageHost(globalObject = globalThis, options = {}) {
    const base = createIllustrationMessageHost(globalObject, options);

    const getRuntime = () => getZeroLayerRuntime(globalObject);
    const getLogicalSource = () => options.logicalSource || getRuntime()?.logicalSource || null;
    const getDiagnostics = () => options.diagnostics || getRuntime()?.diagnostics || null;

    function readFloor(messageId) {
        const source = getLogicalSource();
        const snap = source && typeof source.getCached === 'function' ? source.getCached() : null;
        if (!snap || snap.ok !== true) return null;

        const inferSpeakers = (options.createSpeakerFallback || getRuntime()?.createSpeakerFallback)?.(snap);
        const sourceFilter = (options.getSourceFilter || getRuntime()?.getSourceFilter)?.() || null;
        const chatId = base.getChatId();
        const turns = Array.isArray(snap.turns) ? snap.turns : [];
        if (turns.length === 0) {
            const seed = toOpeningSeedView(snap, null, sourceFilter);
            if (!seed) return null;
            if (messageId != null && Number(messageId) !== 0) return null;
            return {
                chatId,
                messageId: 0,
                turnId: null,
                ordinal: 0,
                swipeId: 0,
                isAi: true,
                isLatest: true,
                isLogical: true,
                text: logicalFloorText(seed.body, inferSpeakers, sourceFilter),
            };
        }

        const matched = typeof messageId === 'string' && !/^\d+$/.test(messageId.trim())
            ? turns.find((t) => t.turnId === messageId)
            : turns.find((t) => t.ordinal === Number(messageId));
        if (!matched) return null;
        const latest = turns[turns.length - 1];
        return {
            chatId,
            messageId: matched.ordinal,
            turnId: matched.turnId,
            ordinal: matched.ordinal,
            swipeId: 0,
            isAi: true,
            isLatest: matched.turnId === latest.turnId,
            isLogical: true,
            text: logicalFloorText(matched.body, inferSpeakers, sourceFilter),
        };
    }

    function readPreviousAiTexts(messageId, count = 3) {
        const source = getLogicalSource();
        const snap = source && typeof source.getCached === 'function' ? source.getCached() : null;
        if (!snap || snap.ok !== true || !Array.isArray(snap.turns) || !snap.turns.length) return [];
        const limit = Math.max(0, Number(count) || 0);
        if (!limit) return [];
        const targetOrdinal = typeof messageId === 'string' && !/^\d+$/.test(messageId.trim())
            ? (snap.turns.find((t) => t.turnId === messageId)?.ordinal ?? snap.turns.length + 1)
            : Number(messageId);
        return snap.turns
            .filter((t) => t.ordinal < targetOrdinal)
            .slice(-limit)
            .map((t) => t.body);
    }

    async function writeFloor(messageId) {
        return zeroLayerWriteForbidden(
            'messageHost.writeFloor',
            '零层模式禁止通过 writeFloor 改写物理楼层（setChatMessages/updateMessageBlock/saveChat）。',
            getDiagnostics(),
            { messageId: messageId ?? null },
        );
    }

    function onImageFloorReady(handler) {
        if (typeof handler !== 'function') return () => {};
        const source = getLogicalSource();
        if (!source || typeof source.subscribe !== 'function') return () => {};
        let lastHeadTurnId = source.getCached()?.headTurnId ?? null;
        return source.subscribe((event) => {
            if (!event || event.ok !== true) return;
            if (event.status && event.status !== 'published') return;
            if (event.headTurnId && event.headTurnId !== lastHeadTurnId) {
                lastHeadTurnId = event.headTurnId;
                const headOrdinal = Array.isArray(event.turns) ? event.turns.length : 0;
                if (headOrdinal > 0) {
                    try { handler(headOrdinal); } catch { /* ignore */ }
                }
            }
        });
    }

    return {
        ...base,
        readFloor,
        readPreviousAiTexts,
        writeFloor,
        onImageFloorReady,
        attachPromptStrip: () => () => {},
        ensureMarkerRegexes: async () => ({ ok: true, skipped: 'zero-layer' }),
    };
}

export { createZeroLayerMessageHost as createIllustrationMessageHost };
