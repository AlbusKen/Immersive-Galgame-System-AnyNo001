// 生存版副 API 数据库适配器：统一经 AutoCardUpdaterAPI.callAI 发起副请求。
// 约束：
// 1. 预设名必填，缺失时报 secondary-preset-missing，不回退主 API；
// 2. callAI 返回 null/空时归一为 secondary-llm-empty，不自动重发；
// 3. options 严格只保留 presetName 和 max_tokens 白名单字段；
// 4. 发出后不可取消：调用方 signal 中止或 shouldStart 失效时立即拒收迟到结果，
//    原租约保留到 callAI Promise 真正结束，期间同任务重复调用直接拒绝；
// 5. 允许在零层快照 status === 'published' 或 'busy'（如后台探索正文生成期间）按独立 leaseKey 并行发起 callAI；
//    preparing / recovery-required / 未就绪等状态一律拦截（2026-11-25 助手裁决）。

import { secondaryLlmMessages } from './secondary-llm-messages.js';
import { SecondaryLlmError, secondaryLlmText } from './secondary-llm-result.js';

const DEFAULT_LOG_MAX_ENTRIES = 50;

function clip(value, max) {
    const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

function describeRequest(req) {
    if (req && Array.isArray(req.messages)) {
        let chars = 0;
        let first = '';
        for (const item of req.messages) {
            const text = String(item?.content ?? '');
            chars += text.length;
            if (!first && text.trim()) first = text;
        }
        return { purpose: clip(first, 24), chars };
    }
    const sys = String(req?.system ?? '');
    const usr = String(req?.user ?? '');
    return { purpose: clip(sys || usr, 24), chars: sys.length + usr.length };
}

function staleError() {
    return Object.assign(new Error('副 API 请求已过期或被取消，迟到结果已丢弃。'), { reason: 'request-stale' });
}

export function buildCallAiOptions(presetName, llm = {}) {
    const cleanPreset = String(presetName || '').trim();
    if (!cleanPreset) {
        throw new SecondaryLlmError('secondary-preset-missing', '未配置副 API 数据库预设名，请在设置 → 副 API 中填写。');
    }
    const options = { presetName: cleanPreset };
    const rawMaxTokens = llm && typeof llm === 'object' ? llm.max_tokens : undefined;
    if (rawMaxTokens !== undefined && rawMaxTokens !== null && rawMaxTokens !== '') {
        const parsed = Math.floor(Number(rawMaxTokens));
        if (Number.isFinite(parsed) && parsed > 0) {
            options.max_tokens = parsed;
        }
    }
    return options;
}

export function createSecondaryLlmCallLog(options = {}) {
    const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0
        ? options.maxEntries : DEFAULT_LOG_MAX_ENTRIES;
    const entries = [];
    return {
        add(level, message, meta = null) {
            entries.unshift({
                at: Date.now(),
                level: String(level || 'info'),
                message: String(message || ''),
                ...(meta && typeof meta === 'object' ? { meta: { ...meta } } : {}),
            });
            if (entries.length > maxEntries) entries.length = maxEntries;
        },
        list() {
            return entries.map((item) => ({ ...item, ...(item.meta ? { meta: { ...item.meta } } : {}) }));
        },
        clear() {
            entries.length = 0;
            return { ok: true };
        },
        prune() {
            if (entries.length > maxEntries) entries.length = maxEntries;
        },
    };
}

export function createShujukuSecondaryLlm(globalObject = globalThis, deps = {}) {
    const getApi = typeof deps.getApi === 'function'
        ? deps.getApi
        : () => (globalObject && globalObject.AutoCardUpdaterAPI) || null;
    const getPresetName = typeof deps.getPresetName === 'function'
        ? deps.getPresetName
        : () => '';
    const log = deps.log || null;
    const defaultLeaseKey = String(deps.defaultLeaseKey || 'default');
    const activeLeases = new Map();

    function addLog(level, message, meta) {
        if (!log || typeof log.add !== 'function') return;
        try { log.add(level, message, meta); } catch { /* 日志异常不得阻断请求 */ }
    }

    async function assertZeroLayerPublished(api) {
        const zeroLayer = api && api.zeroLayer;
        if (!zeroLayer || typeof zeroLayer.getSnapshot !== 'function') {
            throw new SecondaryLlmError('zero-layer-not-ready', '零层快照接口不可用，拒绝发起副 API 请求。');
        }
        let snap;
        try {
            snap = await zeroLayer.getSnapshot({ version: 1 });
        } catch (error) {
            throw new SecondaryLlmError('zero-layer-not-ready', '读取零层快照异常，拒绝发起副 API 请求。', {
                detail: clip(error?.message || error, 120),
            });
        }
        if (!snap || snap.ok !== true) {
            throw new SecondaryLlmError('zero-layer-not-ready', '零层快照不可读，拒绝发起副 API 请求。', {
                zeroLayerError: snap?.error?.code || 'unknown',
            });
        }
        const status = snap.value && snap.value.status;
        if (status !== 'published' && status !== 'busy') {
            throw new SecondaryLlmError(
                'zero-layer-not-published',
                `零层当前状态为 ${String(status || 'unknown')}，仅在 published 或 busy 期间允许通过数据库渠道并行发起副 API 请求。`,
                { status: String(status || 'unknown') },
            );
        }
        return snap.value;
    }

    async function request(req, llm = {}) {
        const opts = llm && typeof llm === 'object' ? llm : {};
        const shouldStop = () => Boolean(
            opts.signal?.aborted || (typeof opts.shouldStart === 'function' && opts.shouldStart() === false),
        );
        const leaseKey = String(opts.leaseKey || opts.taskKey || defaultLeaseKey);
        const { purpose, chars } = describeRequest(req);
        const startedAt = Date.now();

        if (shouldStop()) {
            throw staleError();
        }

        // 1. 预设名必填（不回退主 API）与 options 白名单构造
        const rawPresetName = Object.prototype.hasOwnProperty.call(opts, 'presetName')
            ? opts.presetName
            : getPresetName();
        let callOptions;
        try {
            callOptions = buildCallAiOptions(rawPresetName, opts);
        } catch (error) {
            addLog('error', `未配置预设 · ${purpose || '副请求'} · 拒绝：${error.reason}`, { reason: error.reason });
            throw error;
        }
        const head = `${callOptions.presetName} · ${purpose || '副请求'}`;

        // 2. 校验消息数组（不追加旧生图附加词）
        const messages = secondaryLlmMessages(req, {});

        // 3. 在途租约检查：同任务在途（含调用方已取消但底层 callAI 尚未结束的租约）一律拒绝重复发起
        if (activeLeases.has(leaseKey)) {
            const busyError = new SecondaryLlmError(
                'secondary-llm-busy',
                `副 API 任务（${leaseKey}）已有请求在途，禁止重复发起。`,
                { leaseKey },
            );
            addLog('warn', `${head} · 拒绝：同任务已有请求在途 (${leaseKey})`, { reason: busyError.reason, leaseKey });
            throw busyError;
        }

        // 4. 校验数据库 API 与零层快照门禁（先占位防并发 await getSnapshot 竞态）
        let releaseLease = () => {};
        const leasePromise = new Promise((resolve) => { releaseLease = resolve; });
        activeLeases.set(leaseKey, leasePromise);

        let released = false;
        const finishLease = () => {
            if (released) return;
            released = true;
            if (activeLeases.get(leaseKey) === leasePromise) activeLeases.delete(leaseKey);
            releaseLease();
        };

        let api;
        try {
            api = getApi();
            if (!api || typeof api.callAI !== 'function') {
                throw new SecondaryLlmError('shujuku-api-unavailable', '数据库插件 AutoCardUpdaterAPI.callAI 不可用。');
            }
            await assertZeroLayerPublished(api);
            if (shouldStop()) throw staleError();
        } catch (error) {
            finishLease();
            const isStale = error?.reason === 'request-stale';
            addLog(isStale ? 'info' : 'error', `${head} · ${isStale ? '已取消' : `门禁拒绝：${error?.reason || error?.message}`}`, {
                reason: error?.reason || 'gate-failed',
            });
            throw error;
        }

        // 5. 发起不可取消的 callAI 请求；租约保留到底层 Promise 真正 settle
        addLog('info', `${head} · 已发出 · 发送${chars}字`, { presetName: callOptions.presetName, chars, leaseKey });

        let rawPromise;
        try {
            rawPromise = Promise.resolve(api.callAI(messages, callOptions));
        } catch (syncError) {
            finishLease();
            const wrapped = new SecondaryLlmError('secondary-llm-call-failed', clip(syncError?.message || syncError, 160) || 'callAI 调用异常。');
            addLog('error', `${head} · ${Date.now() - startedAt}ms · 同步异常：${wrapped.message}`, { reason: wrapped.reason });
            throw wrapped;
        }

        // 无论调用方是否提前中止，底层租约都在 rawPromise 结束后才释放，且不会产生 unhandledRejection
        const settledLease = rawPromise.then(
            (val) => ({ ok: true, value: val }),
            (err) => ({ ok: false, error: err }),
        );
        settledLease.finally(() => finishLease());

        // 监听调用方取消信号与慢请求提示
        let onAbort = null;
        let slowTimer = null;
        const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 0;
        if (timeoutMs > 0 && typeof opts.onSlow === 'function') {
            slowTimer = setTimeout(() => {
                if (!shouldStop()) {
                    try { opts.onSlow(); } catch { /* 慢提示异常不影响请求 */ }
                }
            }, timeoutMs);
            slowTimer?.unref?.();
        }

        let abortedBeforeSettle = false;
        const abortPromise = opts.signal
            ? new Promise((_, reject) => {
                if (opts.signal.aborted) {
                    abortedBeforeSettle = true;
                    reject(staleError());
                    return;
                }
                onAbort = () => {
                    abortedBeforeSettle = true;
                    reject(staleError());
                };
                opts.signal.addEventListener('abort', onAbort, { once: true });
            })
            : null;

        try {
            const outcome = abortPromise
                ? await Promise.race([settledLease, abortPromise])
                : await settledLease;

            if (shouldStop()) {
                addLog('info', `${head} · ${Date.now() - startedAt}ms · 迟到结果已丢弃`, { reason: 'request-stale', leaseKey });
                throw staleError();
            }

            if (!outcome.ok) {
                const cause = outcome.error;
                const wrapped = cause instanceof SecondaryLlmError
                    ? cause
                    : new SecondaryLlmError('secondary-llm-call-failed', clip(cause?.message || cause, 160) || '副 API callAI 调用失败。');
                addLog('error', `${head} · ${Date.now() - startedAt}ms · 失败：${wrapped.message}`, { reason: wrapped.reason, leaseKey });
                throw wrapped;
            }

            const raw = outcome.value;
            if (raw === null || raw === undefined) {
                const emptyError = new SecondaryLlmError('secondary-llm-empty', '副 API callAI 返回空结果（null），未自动补发。');
                addLog('error', `${head} · ${Date.now() - startedAt}ms · 返回空（secondary-llm-empty）`, { reason: emptyError.reason, leaseKey });
                throw emptyError;
            }

            const text = secondaryLlmText(raw);
            if (!String(text || '').trim()) {
                const emptyError = new SecondaryLlmError('secondary-llm-empty', '副 API callAI 返回内容为空，未自动补发。');
                addLog('error', `${head} · ${Date.now() - startedAt}ms · 返回空文本（secondary-llm-empty）`, { reason: emptyError.reason, leaseKey });
                throw emptyError;
            }

            addLog('success', `${head} · ${Date.now() - startedAt}ms · 发送${chars}字 · 返回${text.length}字\n返回：${clip(text, 120)}`, {
                presetName: callOptions.presetName,
                durationMs: Date.now() - startedAt,
                chars,
                replyChars: text.length,
                leaseKey,
            });
            return text;
        } catch (error) {
            if (abortedBeforeSettle && error?.reason === 'request-stale') {
                // 调用方提前取消后，后台仍保留租约到 rawPromise 结束并只记录一次迟到丢弃
                settledLease.then(() => {
                    addLog('info', `${head} · ${Date.now() - startedAt}ms · 底层完成，迟到结果已丢弃`, { reason: 'request-stale', leaseKey });
                });
            }
            throw error;
        } finally {
            if (slowTimer != null) clearTimeout(slowTimer);
            if (opts.signal && onAbort) opts.signal.removeEventListener('abort', onAbort);
        }
    }

    async function fetchModels() {
        return { ok: false, reason: 'feature-disabled', models: [] };
    }

    function hasInFlight(leaseKey = defaultLeaseKey) {
        return activeLeases.has(String(leaseKey || defaultLeaseKey));
    }

    function getActiveLeases() {
        return Array.from(activeLeases.keys());
    }

    return { fetchModels, request, hasInFlight, getActiveLeases };
}
