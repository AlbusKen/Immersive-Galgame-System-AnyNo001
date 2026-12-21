// 国际标准时间（UTC）校准引擎（M1 底座）：
// 1. 优先对接原生 CORS 国际标准时间源（timeapi.io），附网络往返半程延迟补偿（RTT / 2）；
// 2. 联网受限时降级读取 SillyTavern 宿主 HTTP HEAD Date 响应头；
// 3. 引入 performance.now() 单调时钟防篡改锚点：若检测到本机系统时间被手动拨动 > 15s，自动触发重校且禁止时间倒流；
// 4. 统一管理「现实时间 ↔ 游戏日」换算比例（默认 10 分钟 = 1 游戏日，即 2 分 30 秒 = 1 个时段，支持自由切换）。
// 严禁导入 visual / host / core。

export const REALTIME_DAY_MS_STORAGE_KEY = 'igs_surv_realtime_day_ms_v2';
export const UTC_ANCHOR_STORAGE_KEY = 'igs_surv_utc_sync_anchor_v1';

export const DEFAULT_REALTIME_DAY_MS = 8 * 60 * 1000; // 默认：现实 8 分钟 = 游戏 1 整天（24 小时；120 秒 / 时段；1 秒 = 3 游戏分钟）
export const REALTIME_DAY_MS_PRESETS = Object.freeze([
    { id: 'fast', label: '4 分钟 / 天', dayMs: 4 * 60 * 1000 },
    { id: 'standard', label: '8 分钟 / 天', dayMs: 8 * 60 * 1000 },
    { id: 'relaxed', label: '10 分钟 / 天', dayMs: 10 * 60 * 1000 },
    { id: 'slow', label: '15 分钟 / 天', dayMs: 15 * 60 * 1000 },
]);

const PRIMARY_UTC_ENDPOINT = 'https://timeapi.io/api/Time/current/zone?timeZone=UTC';
const SYNC_TIMEOUT_MS = 3500;
const RESYNC_INTERVAL_MS = 8 * 60 * 1000;
const CLOCK_TAMPER_THRESHOLD_MS = 15 * 1000;

function safeStorageGet(storage, key) {
    try { return storage && typeof storage.getItem === 'function' ? storage.getItem(key) : null; }
    catch { return null; }
}

function safeStorageSet(storage, key, value) {
    try { if (storage && typeof storage.setItem === 'function') storage.setItem(key, value); }
    catch { /* ignore quota */ }
}

export function clampRealtimeDayMs(rawMs) {
    const num = Number(rawMs);
    if (!Number.isFinite(num)) return DEFAULT_REALTIME_DAY_MS;
    return Math.min(60 * 60 * 1000, Math.max(60 * 1000, Math.round(num)));
}

export function readRealtimeDayMs(storage = globalThis?.localStorage) {
    const raw = safeStorageGet(storage, REALTIME_DAY_MS_STORAGE_KEY);
    if (!raw) return DEFAULT_REALTIME_DAY_MS;
    return clampRealtimeDayMs(Number(raw));
}

export function writeRealtimeDayMs(dayMs, storage = globalThis?.localStorage) {
    const clean = clampRealtimeDayMs(dayMs);
    safeStorageSet(storage, REALTIME_DAY_MS_STORAGE_KEY, String(clean));
    return clean;
}

function parseUtcIso(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    // timeapi.io 有时返回不含尾部 Z 的 UTC dateTime（如 "2026-12-03T01:30:12.123456"）
    const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`;
    const parsed = Date.parse(normalized);
    return Number.isFinite(parsed) && parsed > 1_600_000_000_000 ? parsed : null;
}

async function fetchWithTimeout(fetchImpl, url, opts = {}, timeoutMs = SYNC_TIMEOUT_MS) {
    if (typeof fetchImpl !== 'function') throw new Error('fetch-unavailable');
    const hasAbort = typeof AbortController === 'function';
    const ctrl = hasAbort ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch { /* ignore */ } }, timeoutMs) : null;
    try {
        return await fetchImpl(url, {
            ...opts,
            cache: 'no-store',
            ...(ctrl ? { signal: ctrl.signal } : {}),
        });
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export function createWorldClockSync({
    fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
    storage = globalThis?.localStorage || null,
    nowLocal = () => Date.now(),
    perfNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0),
    primaryUrl = PRIMARY_UTC_ENDPOINT,
    hostFallbackUrl = '/',
    timeoutMs = SYNC_TIMEOUT_MS,
} = {}) {
    let offsetMs = 0;
    let source = 'local-unverified';
    let lastSyncedPerfMs = perfNow();
    let lastSyncedLocalMs = nowLocal();
    let lastSyncedUtcMs = lastSyncedLocalMs;
    let maxObservedUtcMs = lastSyncedLocalMs;
    let syncPromise = null;
    let dayMs = readRealtimeDayMs(storage);

    // 恢复上次已持久化的国际校准锚点（用于离线重启瞬间保持偏移与防倒退下界）
    try {
        const saved = safeStorageGet(storage, UTC_ANCHOR_STORAGE_KEY);
        if (saved) {
            const parsed = JSON.parse(saved);
            if (Number.isFinite(Number(parsed?.offsetMs)) && Math.abs(Number(parsed.offsetMs)) < 365 * 86400 * 1000) {
                offsetMs = Number(parsed.offsetMs);
            }
            if (Number.isFinite(Number(parsed?.maxObservedUtcMs))) {
                maxObservedUtcMs = Math.max(maxObservedUtcMs, Number(parsed.maxObservedUtcMs));
            }
            if (typeof parsed?.source === 'string' && parsed.source) {
                source = `${parsed.source}:cached`;
            }
        }
    } catch { /* ignore malformed cache */ }

    function persistAnchor() {
        safeStorageSet(storage, UTC_ANCHOR_STORAGE_KEY, JSON.stringify({
            offsetMs,
            maxObservedUtcMs,
            source: source.replace(/:cached$/, ''),
            updatedAt: nowLocal(),
        }));
    }

    function applyRemoteSample(remoteUtcMs, sampleSource) {
        const localNow = nowLocal();
        const perf = perfNow();
        offsetMs = Math.round(remoteUtcMs - localNow);
        source = sampleSource;
        lastSyncedPerfMs = perf;
        lastSyncedLocalMs = localNow;
        lastSyncedUtcMs = Math.round(remoteUtcMs);
        maxObservedUtcMs = Math.max(maxObservedUtcMs, lastSyncedUtcMs);
        persistAnchor();
        return {
            ok: true,
            utcMs: lastSyncedUtcMs,
            offsetMs,
            source,
        };
    }

    async function sync({ force = false } = {}) {
        const perf = perfNow();
        if (!force && source && !source.startsWith('local') && !source.endsWith(':cached')
            && (perf - lastSyncedPerfMs) < RESYNC_INTERVAL_MS) {
            return { ok: true, utcMs: nowUtcMs(), offsetMs, source, cached: true };
        }
        if (syncPromise) return syncPromise;

        syncPromise = (async () => {
            // Tier 1: 优先使用 SillyTavern 同源服务器 HTTP Date 头（无跨域 CORS 报错，离线/本地宿主即时生效）
            if (fetchImpl && hostFallbackUrl) {
                try {
                    const t0 = perfNow();
                    const res = await fetchWithTimeout(fetchImpl, hostFallbackUrl, { method: 'HEAD' }, Math.min(2500, timeoutMs));
                    const t1 = perfNow();
                    const dateHdr = res?.headers?.get?.('date') || res?.headers?.get?.('Date');
                    const parsed = dateHdr ? Date.parse(dateHdr) : NaN;
                    if (Number.isFinite(parsed) && parsed > 1_600_000_000_000) {
                        const rttHalf = Math.max(0, Math.min(2000, Math.round((t1 - t0) / 2)));
                        return applyRemoteSample(parsed + rttHalf, 'host-http-date');
                    }
                } catch { /* fall through to Tier 2 */ }
            }

            // Tier 2: 国际标准时间源 timeapi.io（仅在同源 Date 头不可用时回退尝试）
            if (fetchImpl && primaryUrl) {
                try {
                    const t0 = perfNow();
                    const res = await fetchWithTimeout(fetchImpl, primaryUrl, { method: 'GET' }, timeoutMs);
                    const t1 = perfNow();
                    if (res && res.ok) {
                        const data = await res.json();
                        const rawMs = Number.isFinite(Number(data?.unixTime))
                            ? Number(data.unixTime) * 1000
                            : parseUtcIso(data?.dateTime);
                        if (rawMs) {
                            const rttHalf = Math.max(0, Math.min(2000, Math.round((t1 - t0) / 2)));
                            return applyRemoteSample(rawMs + rttHalf, 'utc-timeapi');
                        }
                    }
                } catch { /* fall through to Tier 3 */ }
            }

            // Tier 3: 单调保护的本地降级（不阻断离线游玩）
            const fallbackUtc = nowUtcMs();
            return {
                ok: false,
                utcMs: fallbackUtc,
                offsetMs,
                source,
                reason: 'utc-network-unavailable',
            };
        })().finally(() => {
            syncPromise = null;
        });

        return syncPromise;
    }

    function detectClockTamper() {
        const perfDelta = Math.max(0, perfNow() - lastSyncedPerfMs);
        const localDelta = nowLocal() - lastSyncedLocalMs;
        return Math.abs(localDelta - perfDelta) > CLOCK_TAMPER_THRESHOLD_MS;
    }

    function nowUtcMs() {
        const localNow = nowLocal();
        const perfDelta = Math.max(0, perfNow() - lastSyncedPerfMs);
        const localDelta = localNow - lastSyncedLocalMs;
        let candidate;
        // 若本机时间相对 performance.now() 异常跳变（用户改系统时间或休眠唤醒），优先以单调增量推算并后台触发重校
        if (Math.abs(localDelta - perfDelta) > CLOCK_TAMPER_THRESHOLD_MS) {
            candidate = Math.round(lastSyncedUtcMs + perfDelta);
            if (!syncPromise && fetchImpl) {
                void sync({ force: true }).catch(() => {});
            }
        } else {
            candidate = Math.round(localNow + offsetMs);
        }
        // 严格单调不倒退
        if (candidate < maxObservedUtcMs) {
            candidate = maxObservedUtcMs;
        } else {
            maxObservedUtcMs = candidate;
        }
        return candidate;
    }

    function getDayMs() {
        return dayMs;
    }

    function setDayMs(nextMs) {
        dayMs = writeRealtimeDayMs(nextMs, storage);
        return dayMs;
    }

    function getStatus() {
        return {
            utcMs: nowUtcMs(),
            offsetMs,
            source,
            verified: source === 'utc-timeapi' || source === 'host-http-date',
            tamperDetected: detectClockTamper(),
            dayMs,
            slotMs: Math.round(dayMs / 4),
        };
    }

    return {
        sync,
        nowUtcMs,
        getDayMs,
        setDayMs,
        getStatus,
        detectClockTamper,
    };
}
