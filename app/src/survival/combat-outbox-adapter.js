// 生存版战斗记录发件箱适配器（替换 host/combat-chat-record.js）：
// 零层模式下禁止往开战楼写 extra.igsCombat 并调用 saveChat()；
// 读写改由战斗发件箱接口承载（第 15 步实现 IndexedDB surv-combat-outbox，本步先注入接口并 fail-closed）。

import { getZeroLayerRuntime, zeroLayerWriteForbidden } from './zero-layer-guard.js';

export const COMBAT_CHAT_RECORD_KEY = 'igsCombat';

export function createCombatChatRecord(host = globalThis, deps = {}) {
    let attachedOutbox = deps.outbox || null;

    function resolveOutbox() {
        if (attachedOutbox) return attachedOutbox;
        const runtime = getZeroLayerRuntime(host);
        return runtime && runtime.combatOutbox ? runtime.combatOutbox : null;
    }

    function resolveDiagnostics() {
        if (deps.diagnostics) return deps.diagnostics;
        return getZeroLayerRuntime(host)?.diagnostics || null;
    }

    function setOutbox(outbox) {
        attachedOutbox = outbox && typeof outbox.read === 'function' && typeof outbox.write === 'function'
            ? outbox
            : null;
    }

    function read(anchor, key) {
        const outbox = resolveOutbox();
        if (!outbox || typeof outbox.read !== 'function') {
            return { ok: true, value: null };
        }
        try {
            return outbox.read(anchor, key);
        } catch (error) {
            return { ok: false, reason: error?.reason || 'combat-outbox-read-failed' };
        }
    }

    async function write(anchor, key, patch, options = {}) {
        const outbox = resolveOutbox();
        if (!outbox || typeof outbox.write !== 'function') {
            return zeroLayerWriteForbidden(
                'combat-chat-record.write',
                '战斗发件箱尚未接入，零层模式禁止写入楼层 extra.igsCombat 或调用 saveChat。',
                resolveDiagnostics(),
                { key: String(key || ''), anchor: anchor ? { messageId: anchor.messageId ?? null, turnId: anchor.turnId ?? null } : null },
            );
        }
        try {
            return await outbox.write(anchor, key, patch, options);
        } catch (error) {
            return { ok: false, reason: error?.reason || 'combat-outbox-write-failed' };
        }
    }

    return { read, write, setOutbox };
}
