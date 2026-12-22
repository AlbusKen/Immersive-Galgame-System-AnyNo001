// 数据库插件版本检测、自动加载仓库最新版、停用旧版本与刷新引导服务（纯逻辑，零 UI 耦合）。

import { buildGithubRepoMirrorUrls } from './cdn-mirrors.js';

export const REQUIRED_DB_PLUGIN_VERSION = '2.2.2';
export const BOUND_DB_PLUGIN_UPSTREAM_URL = 'https://github.com/AlbusKen/shujuku';
export const BOUND_DB_PLUGIN_REPO_URL = 'https://gh-proxy.com/https://github.com/AlbusKen/shujuku';
export const BOUND_DB_PLUGIN_MIRROR_URLS = Object.freeze(buildGithubRepoMirrorUrls(BOUND_DB_PLUGIN_UPSTREAM_URL));
export const BOUND_DB_PLUGIN_FOLDER = 'shujuku';
export const BOUND_DB_PLUGIN_DISPLAY_NAME = '龙血玄黄·数据库';
export const ACU_SETTINGS_NAMESPACE = 'shujuku_v120__userscript_settings_v1';
export const ACU_SETTINGS_KEY = 'shujuku_v120_allSettings_v2';

const DB_FOLDER_MATCH_RE = /(?:^|\/)(?:shujuku(?:[-_].*)?|acu[-_]?star[-_]?database.*|taverndb[-_]?acu.*|auto[-_]?card[-_]?updater.*)$/i;
const DB_DISPLAY_MATCH_RE = /龙血玄黄|奶[·・.\s]*数据库|AutoCardUpdater|ACU[\s_-]*Star[\s_-]*Database/i;

export function parseSemver(raw) {
    const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(raw || ''));
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareSemver(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa && !pb) return 0;
    if (!pa) return -1;
    if (!pb) return 1;
    for (let i = 0; i < 3; i += 1) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

export function isBoundDbExtensionName(name) {
    const clean = String(name || '').trim().toLowerCase();
    return clean === `third-party/${BOUND_DB_PLUGIN_FOLDER}` || clean === BOUND_DB_PLUGIN_FOLDER;
}

export function isDatabaseExtensionCandidate(extName, manifest = null) {
    const cleanName = String(extName || '').trim();
    if (DB_FOLDER_MATCH_RE.test(cleanName)) return true;
    const displayName = String(manifest?.display_name || manifest?.name || '').trim();
    if (displayName && DB_DISPLAY_MATCH_RE.test(displayName)) return true;
    return false;
}

function getStContext(globalObj) {
    try {
        if (typeof globalObj?.SillyTavern?.getContext === 'function') {
            return globalObj.SillyTavern.getContext();
        }
    } catch { /* ignore */ }
    return null;
}

function getDisabledExtensionsList(globalObj, stCtx) {
    const list = stCtx?.extensionSettings?.disabledExtensions
        ?? globalObj?.extension_settings?.disabledExtensions
        ?? [];
    return Array.isArray(list) ? list : [];
}

function resolveRequestHeaders(globalObj, stCtx) {
    try {
        if (typeof stCtx?.getRequestHeaders === 'function') {
            return { 'Content-Type': 'application/json', ...stCtx.getRequestHeaders() };
        }
        if (typeof globalObj?.getRequestHeaders === 'function') {
            return { 'Content-Type': 'application/json', ...globalObj.getRequestHeaders() };
        }
    } catch { /* ignore */ }
    return { 'Content-Type': 'application/json' };
}

async function persistExtensionSettings(globalObj, stCtx) {
    try {
        if (typeof stCtx?.saveSettingsDebounced === 'function') {
            stCtx.saveSettingsDebounced();
        }
    } catch { /* ignore */ }
    try {
        if (typeof globalObj?.saveSettings === 'function') {
            await globalObj.saveSettings();
            return true;
        }
    } catch { /* ignore */ }
    try {
        if (typeof globalObj?.saveSettingsDebounced === 'function') {
            globalObj.saveSettingsDebounced();
            return true;
        }
    } catch { /* ignore */ }
    return false;
}

function hasRequiredRuntimeCapabilities(api) {
    if (!api || typeof api !== 'object') return false;
    return typeof api.submitZeroLayerInput === 'function'
        && typeof api.submitZeroLayerConcurrent === 'function'
        && typeof api.registerZeroLayerPromptInputTransform === 'function';
}

export async function inspectDatabasePlugin(globalObj, {
    fetchImpl = null,
    requiredVersion = REQUIRED_DB_PLUGIN_VERSION,
} = {}) {
    const fetchFn = fetchImpl || (typeof globalObj?.fetch === 'function' ? globalObj.fetch.bind(globalObj) : null);
    const stCtx = getStContext(globalObj);
    const api = globalObj?.AutoCardUpdaterAPI || null;
    const runtimeVersion = String(
        globalObj?.__ACU_MANIFEST_VERSION__
        || globalObj?.__ACU_BUILD_VERSION__
        || api?.version
        || '',
    ).trim();
    const hasApi = Boolean(api);
    const hasCapabilities = hasRequiredRuntimeCapabilities(api);
    const disabledList = getDisabledExtensionsList(globalObj, stCtx);
    const disabledSet = new Set(disabledList.map((s) => String(s || '').trim()));

    const discovered = [];
    let discoverySupported = false;

    if (fetchFn) {
        try {
            const resp = await fetchFn('/api/extensions/discover');
            if (resp && resp.ok) {
                const rawList = await resp.json();
                if (Array.isArray(rawList)) {
                    discoverySupported = true;
                    const candidates = rawList.filter((item) => item && typeof item.name === 'string');
                    await Promise.all(candidates.map(async (item) => {
                        const extName = String(item.name || '').trim();
                        const folderMatch = DB_FOLDER_MATCH_RE.test(extName);
                        let manifest = null;
                        if (folderMatch || extName.startsWith('third-party/')) {
                            try {
                                const mResp = await fetchFn(`/scripts/extensions/${extName}/manifest.json`);
                                if (mResp && mResp.ok) {
                                    manifest = await mResp.json();
                                }
                            } catch { /* ignore */ }
                        }
                        if (!isDatabaseExtensionCandidate(extName, manifest)) return;
                        const folderName = extName.replace(/^third-party\//i, '');
                        discovered.push({
                            name: extName,
                            folderName,
                            type: item.type === 'global' ? 'global' : 'local',
                            version: String(manifest?.version || '').trim(),
                            displayName: String(manifest?.display_name || folderName).trim(),
                            disabled: disabledSet.has(extName),
                            isBound: isBoundDbExtensionName(extName),
                        });
                    }));
                }
            }
        } catch { /* ignore non-ST / preview environments */ }
    }

    const boundExt = discovered.find((d) => d.isBound) || null;
    const enabledDbExts = discovered.filter((d) => !d.disabled);
    const bestEnabledExt = enabledDbExts.reduce((best, cur) => {
        if (!best) return cur;
        return compareSemver(cur.version, best.version) > 0 ? cur : best;
    }, null);

    const detectedVersion = runtimeVersion || bestEnabledExt?.version || boundExt?.version || '';
    const versionMeets = detectedVersion
        ? compareSemver(detectedVersion, requiredVersion) >= 0
        : hasCapabilities;

    const oldEnabledExtensions = enabledDbExts.filter((ext) => {
        if (ext.isBound) return false;
        return !ext.version || compareSemver(ext.version, requiredVersion) < 0 || Boolean(boundExt);
    });

    let status = 'ok';
    if (!hasApi && !bestEnabledExt) {
        status = boundExt ? (boundExt.disabled ? 'disabled' : 'missing') : 'missing';
    } else if (!versionMeets || !hasCapabilities) {
        status = 'outdated';
    } else if (oldEnabledExtensions.length > 0) {
        status = 'conflict';
    }

    return {
        status,
        ok: status === 'ok',
        requiredVersion,
        detectedVersion,
        hasApi,
        hasCapabilities,
        discoverySupported,
        boundExt,
        discovered,
        oldEnabledExtensions,
    };
}

export async function ensureLatestDatabasePlugin(globalObj, {
    fetchImpl = null,
    requiredVersion = REQUIRED_DB_PLUGIN_VERSION,
    repoUrl = BOUND_DB_PLUGIN_REPO_URL,
    onProgress = null,
} = {}) {
    const emit = (phase, detail = '') => {
        try { onProgress?.({ phase, detail }); } catch { /* ignore */ }
    };

    const fetchFn = fetchImpl || (typeof globalObj?.fetch === 'function' ? globalObj.fetch.bind(globalObj) : null);
    const stCtx = getStContext(globalObj);

    emit('checking', '正在校验数据库组件版本');
    const info = await inspectDatabasePlugin(globalObj, { fetchImpl: fetchFn, requiredVersion });
    if (info.ok) {
        emit('ready', `v${info.detectedVersion || requiredVersion}`);
        return { ok: true, needsReload: false, info, actions: [] };
    }

    if (!fetchFn || !info.discoverySupported) {
        return {
            ok: false,
            needsReload: false,
            reason: 'host-api-unavailable',
            message: '未能连接酒馆扩展接口，请手动安装或更新最新数据库插件',
            repoUrl,
            info,
            actions: [],
        };
    }

    const headers = resolveRequestHeaders(globalObj, stCtx);
    const actions = [];
    const disabledListRef = stCtx?.extensionSettings?.disabledExtensions
        ?? globalObj?.extension_settings?.disabledExtensions
        ?? null;

    // 1. 停用所有旧版/冲突数据库扩展，避免刷新后多版本争抢全局 API
    const toDisable = info.discovered.filter((ext) => !ext.isBound && !ext.disabled);
    if (toDisable.length > 0) {
        emit('disabling-old', `正在停用旧版数据库插件（${toDisable.length} 项）`);
        if (Array.isArray(disabledListRef)) {
            for (const oldExt of toDisable) {
                if (!disabledListRef.includes(oldExt.name)) {
                    disabledListRef.push(oldExt.name);
                }
                actions.push({ type: 'disabled-old', name: oldExt.name, version: oldExt.version });
            }
        }
    }

    // 2. 安装或更新仓库最新版绑定数据库插件（多大陆镜像自动重试切换）
    let boundVersion = info.boundExt?.version || '';
    if (!info.boundExt) {
        const candidateRepoUrls = buildGithubRepoMirrorUrls(repoUrl);
        const totalMirrors = candidateRepoUrls.length;
        let installedOk = false;
        let lastFailure = null;
        for (let i = 0; i < totalMirrors; i += 1) {
            const tryUrl = candidateRepoUrls[i];
            emit(
                'installing',
                totalMirrors > 1
                    ? (i === 0 ? `正在通过大陆镜像拉取最新数据库插件（1/${totalMirrors}）` : `正在切换备用镜像重试（${i + 1}/${totalMirrors}）`)
                    : '正在从仓库拉取最新数据库插件',
            );
            try {
                const installResp = await fetchFn('/api/extensions/install', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ url: tryUrl, global: false, branch: '' }),
                });
                if (!installResp.ok) {
                    const errText = await installResp.text().catch(() => '');
                    // 若目录已存在（409），自动回退执行 update 拉取最新
                    if (installResp.status === 409) {
                        const updResp = await fetchFn('/api/extensions/update', {
                            method: 'POST',
                            headers,
                            body: JSON.stringify({ extensionName: BOUND_DB_PLUGIN_FOLDER, global: false }),
                        });
                        if (!updResp.ok) {
                            const updErr = await updResp.text().catch(() => '');
                            return {
                                ok: false,
                                needsReload: false,
                                reason: 'update-failed',
                                message: updErr || `数据库插件更新失败（HTTP ${updResp.status}）`,
                                repoUrl: tryUrl,
                                info,
                                actions,
                            };
                        }
                        actions.push({ type: 'updated', name: `third-party/${BOUND_DB_PLUGIN_FOLDER}` });
                        installedOk = true;
                        break;
                    }
                    lastFailure = {
                        reason: 'install-failed',
                        message: errText || `数据库插件安装失败（HTTP ${installResp.status}）`,
                        repoUrl: tryUrl,
                    };
                    continue;
                }
                const payload = await installResp.json().catch(() => ({}));
                boundVersion = String(payload?.version || requiredVersion);
                actions.push({ type: 'installed', name: `third-party/${BOUND_DB_PLUGIN_FOLDER}`, version: boundVersion, mirrorUrl: tryUrl });
                installedOk = true;
                break;
            } catch (err) {
                lastFailure = {
                    reason: 'network-error',
                    message: String(err?.message || err || '网络异常，无法拉取数据库插件'),
                    repoUrl: tryUrl,
                };
            }
        }
        if (!installedOk) {
            return {
                ok: false,
                needsReload: false,
                reason: lastFailure?.reason || 'install-failed',
                message: lastFailure?.message || '所有大陆镜像均拉取失败，请检查网络连接后重试',
                repoUrl: lastFailure?.repoUrl || repoUrl,
                info,
                actions,
            };
        }
    } else if (!info.boundExt.version || compareSemver(info.boundExt.version, requiredVersion) < 0) {
        emit('updating', '正在同步仓库最新版数据库插件');
        try {
            const updResp = await fetchFn('/api/extensions/update', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    extensionName: info.boundExt.folderName || BOUND_DB_PLUGIN_FOLDER,
                    global: info.boundExt.type === 'global',
                }),
            });
            if (!updResp.ok) {
                const errText = await updResp.text().catch(() => '');
                return {
                    ok: false,
                    needsReload: false,
                    reason: 'update-failed',
                    message: errText || `数据库插件更新失败（HTTP ${updResp.status}）`,
                    repoUrl,
                    info,
                    actions,
                };
            }
            actions.push({ type: 'updated', name: info.boundExt.name });
        } catch (err) {
            return {
                ok: false,
                needsReload: false,
                reason: 'network-error',
                message: String(err?.message || err || '网络异常，无法更新数据库插件'),
                repoUrl,
                info,
                actions,
            };
        }
    }

    // 3. 确保绑定最新版处于启用状态并落盘扩展设置
    if (Array.isArray(disabledListRef)) {
        const boundName = info.boundExt?.name || `third-party/${BOUND_DB_PLUGIN_FOLDER}`;
        const idx = disabledListRef.indexOf(boundName);
        if (idx >= 0) {
            disabledListRef.splice(idx, 1);
            actions.push({ type: 'enabled', name: boundName });
        }
    }
    emit('saving', '正在写入扩展配置');
    await persistExtensionSettings(globalObj, stCtx);

    emit('needs-reload', boundVersion ? `v${boundVersion}` : `v${requiredVersion}+`);
    return {
        ok: true,
        needsReload: true,
        installedVersion: boundVersion || requiredVersion,
        disabledOldNames: toDisable.map((e) => e.displayName || e.name),
        info,
        actions,
    };
}

export async function openDatabaseApiPresetSettings(globalObj) {
    const api = globalObj?.AutoCardUpdaterAPI;
    const doc = globalObj?.document || null;
    if (!api || typeof api.openSettings !== 'function') {
        return { ok: false, reason: 'db-api-unavailable' };
    }
    try {
        await api.openSettings('api');
    } catch {
        return { ok: false, reason: 'open-settings-failed' };
    }
    // 兼容未透传 pageId 的旧签名：挂载后主动定位至「API」侧栏页签
    if (doc) {
        const trySwitchToApiTab = () => {
            const root = doc.getElementById('acu-app-v2');
            if (!root) return false;
            const navBtns = root.querySelectorAll('button, [role="tab"], [data-page-id], .acu-v2-nav-item');
            for (const btn of navBtns) {
                const pid = btn.getAttribute?.('data-page-id') || btn.getAttribute?.('data-page') || '';
                const text = String(btn.textContent || '').trim();
                if (pid === 'api' || text === 'API' || text === 'API 配置') {
                    btn.click?.();
                    return true;
                }
            }
            return false;
        };
        if (!trySwitchToApiTab()) {
            setTimeout(trySwitchToApiTab, 90);
            setTimeout(trySwitchToApiTab, 240);
        }
    }
    return { ok: true };
}

export async function probeDatabaseApiConnectivity(globalObj, { timeoutMs = 12000 } = {}) {
    const api = globalObj?.AutoCardUpdaterAPI;
    if (!api || typeof api.callAI !== 'function') {
        return { ok: false, reason: 'db-api-unavailable', message: '未检测到数据库插件接口' };
    }
    const safeTimeout = Math.max(1000, Number(timeoutMs) || 12000);
    let timer = null;
    try {
        const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => {
                const err = new Error(`连接超时（${Math.round(safeTimeout / 1000)}秒无响应），请前往数据库「API」页核对接口地址、模型或代理状态`);
                err.code = 'probe-timeout';
                reject(err);
            }, safeTimeout);
        });
        const reply = await Promise.race([
            api.callAI(
                [{ role: 'user', content: '请仅回复 OK' }],
                { max_tokens: 12 },
            ),
            timeoutPromise,
        ]);
        if (typeof reply === 'string' && reply.trim().length > 0) {
            return { ok: true, message: '数据库 API 连通正常' };
        }
        return { ok: false, reason: 'empty-response', message: '未收到有效响应，请检查 API 预设配置' };
    } catch (err) {
        const isTimeout = err?.code === 'probe-timeout';
        return {
            ok: false,
            reason: isTimeout ? 'timeout' : 'call-failed',
            message: String(err?.message || err || 'API 连通测试失败'),
        };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function parseMaybeJsonObject(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.trim()) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch { /* ignore */ }
    }
    return null;
}

function readAcuAllSettingsRaw(globalObj) {
    const stCtx = getStContext(globalObj);
    const extSettings = stCtx?.extensionSettings || globalObj?.extension_settings || null;
    const ns = extSettings?.__userscripts?.[ACU_SETTINGS_NAMESPACE];
    if (ns && typeof ns === 'object') {
        const obj = parseMaybeJsonObject(ns[ACU_SETTINGS_KEY]);
        if (obj) return obj;
    }
    try {
        const lsVal = globalObj?.localStorage?.getItem?.(ACU_SETTINGS_KEY);
        const obj = parseMaybeJsonObject(lsVal);
        if (obj) return obj;
    } catch { /* ignore */ }
    return null;
}

function isApiConfigReady(entry) {
    if (!entry || typeof entry !== 'object') return { ready: false, label: '' };
    const apiMode = entry.apiMode === 'tavern' ? 'tavern' : 'custom';
    const tavernProfile = String(entry.tavernProfile || '').trim();
    const cfg = entry.apiConfig && typeof entry.apiConfig === 'object' ? entry.apiConfig : {};
    if (apiMode === 'tavern') {
        return tavernProfile ? { ready: true, label: tavernProfile } : { ready: false, label: '' };
    }
    if (cfg.useMainApi === true) {
        return { ready: true, label: '酒馆主 API' };
    }
    const url = String(cfg.url || '').trim();
    const model = String(cfg.model || '').trim();
    if (url && model) {
        return { ready: true, label: model };
    }
    return { ready: false, label: '' };
}

/**
 * 只读检查数据库插件当前是否已存在可用的 API 预设或配置（绝不读取/暴露 apiKey 等敏感字段）。
 */
export function inspectDatabaseApiPresetStatus(globalObj) {
    const hasApi = Boolean(globalObj?.AutoCardUpdaterAPI);
    const allSettings = readAcuAllSettingsRaw(globalObj);
    if (!allSettings) {
        return {
            known: false,
            configured: false,
            presetName: '',
            label: '',
            hasApi,
        };
    }

    const stCtx = getStContext(globalObj);
    const chatKey = String(stCtx?.chatId || '').trim();
    const presets = Array.isArray(allSettings.apiPresets)
        ? allSettings.apiPresets.filter((p) => p && typeof p === 'object' && String(p.name || '').trim())
        : [];
    const findPreset = (name) => {
        const target = String(name || '').trim();
        if (!target) return null;
        return presets.find((p) => String(p.name || '').trim() === target) || null;
    };

    const chatBoundName = chatKey
        ? String(allSettings.apiPresetBindingsByChat?.[chatKey]?.presetName || '').trim()
        : '';
    const candidatePresets = [
        findPreset(chatBoundName),
        findPreset(allSettings.tableApiPreset),
        findPreset(allSettings.defaultApiPresetName),
    ].filter(Boolean);

    for (const preset of candidatePresets) {
        const status = isApiConfigReady(preset);
        if (status.ready) {
            const presetName = String(preset.name || '').trim();
            return {
                known: true,
                configured: true,
                presetName,
                label: presetName || status.label,
                hasApi,
            };
        }
    }

    const currentStatus = isApiConfigReady({
        apiMode: allSettings.apiMode,
        apiConfig: allSettings.apiConfig,
        tavernProfile: allSettings.tavernProfile,
    });
    if (currentStatus.ready) {
        return {
            known: true,
            configured: true,
            presetName: '',
            label: currentStatus.label,
            hasApi,
        };
    }

    return {
        known: true,
        configured: false,
        presetName: '',
        label: '',
        hasApi,
    };
}
