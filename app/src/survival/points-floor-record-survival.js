// 生存版积分楼层锚点替代模块（替换 host/points-floor-record.js）：
// 零层模式下绝不向物理楼层写 extra.igs_points_uid 或调用 saveChat()；
// 仅在逻辑聊天源已有合法逻辑回合时只读投影逻辑锚点，否则 fail-closed 返回 zero-layer-write-forbidden。

import { getZeroLayerRuntime, zeroLayerWriteForbidden } from './zero-layer-guard.js';

export function createPointsFloorRecord(host = globalThis, deps = {}) {
    function resolveRuntime() {
        return getZeroLayerRuntime(host);
    }

    async function ensure(messageId) {
        const runtime = resolveRuntime();
        const diagnostics = deps.diagnostics || runtime?.diagnostics || null;
        const source = deps.logicalSource || runtime?.logicalSource || null;
        if (!source || typeof source.getCached !== 'function') {
            return zeroLayerWriteForbidden(
                'points-floor-record.ensure',
                '零层模式禁止写入物理楼层 extra.igs_points_uid，且逻辑聊天源尚未就绪。',
                diagnostics,
            );
        }

        let snap = source.getCached();
        if (!snap && typeof source.read === 'function') {
            const fresh = await source.read();
            if (fresh && fresh.ok === true) snap = fresh;
        }
        if (!snap || snap.ok !== true || !Array.isArray(snap.turns) || !snap.turns.length) {
            return zeroLayerWriteForbidden(
                'points-floor-record.ensure',
                '零层模式禁止写入物理楼层 extra.igs_points_uid，当前无可用逻辑回合锚点。',
                diagnostics,
            );
        }

        const turn = messageId === undefined
            ? snap.turns[snap.turns.length - 1]
            : snap.turns.find((item) => item.turnId === messageId || item.ordinal === Number(messageId));
        if (!turn) {
            return { ok: false, reason: 'points-floor-missing' };
        }
        return {
            ok: true,
            anchor: { floorId: turn.turnId, turnId: turn.turnId, ordinal: turn.ordinal, swipeId: 0 },
            logical: true,
        };
    }

    return { ensure };
}
