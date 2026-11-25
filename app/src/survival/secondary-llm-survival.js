// 生存版副 LLM 兜底包装（替换 host/secondary-llm.js）：
// 防止任何遗留路径引入原 secondary-llm.js 去调用 TavernHelper.generateRaw / ctx.generateRaw。

import { createShujukuSecondaryLlm } from '../host/shujuku-secondary-llm.js';
import { getZeroLayerRuntime } from './zero-layer-guard.js';

export const DEFAULT_SECONDARY_LLM_RETRIES = 0;
export const DEFAULT_SECONDARY_LLM_RETRY_DELAY_MS = 0;

export function isRetryableSecondaryLlmError() {
    return false;
}

export function readSseContent() {
    return '';
}

export function createSecondaryLlm(globalObject = globalThis, deps = {}) {
    const runtime = getZeroLayerRuntime(globalObject);
    if (runtime && runtime.secondaryLlm) return runtime.secondaryLlm;
    return createShujukuSecondaryLlm(globalObject, deps);
}
