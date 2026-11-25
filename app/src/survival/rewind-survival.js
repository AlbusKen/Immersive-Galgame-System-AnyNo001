// 生存版存档重来替代模块（替换 visual/igs-ui/rewind.js）：
// 零层模式下禁止执行 /branch-create 或 branchChat 物理分支命令，回退通过数据库零层分支面板完成。

import { getZeroLayerRuntime, zeroLayerWriteForbidden } from './zero-layer-guard.js';

export const REWIND_PENDING_KEY = 'igs-rewind-pending';
export const REWIND_PENDING_TTL_MS = 10 * 60 * 1000;
export const REWIND_NOTICE = '零层模式下请在数据库面板切换或分叉逻辑分支';

export const REWIND_FAIL_TEXT = {
    'zero-layer-write-forbidden': '零层模式下禁止物理建分支，请在数据库零层面板切换或分叉分支。',
};

export function createRewindController(options = {}) {
    return {
        async rewind(pos) {
            const diagnostics = options.diagnostics || getZeroLayerRuntime(options.global)?.diagnostics || null;
            return {
                ...zeroLayerWriteForbidden('rewind.branch-create', '零层模式禁止 /branch-create 物理分支写入。', diagnostics, { pos: pos ?? null }),
                text: REWIND_FAIL_TEXT['zero-layer-write-forbidden'],
            };
        },
        consumePending() {
            return null;
        },
    };
}
