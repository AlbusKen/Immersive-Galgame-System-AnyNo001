// 数据库插件版本检测、自动加载仓库最新版、停用旧版本与刷新引导服务（纯逻辑，零 UI 耦合）。

import { buildGithubRepoMirrorUrls } from './cdn-mirrors.js';

export const REQUIRED_DB_PLUGIN_VERSION = '3.1.2';
export const BOUND_DB_PLUGIN_UPSTREAM_URL = 'https://github.com/AlbusKen/shujuku';
export const BOUND_DB_PLUGIN_REPO_URL = 'https://ghproxy.vip/https://github.com/AlbusKen/shujuku';
export const BOUND_DB_PLUGIN_MIRROR_URLS = Object.freeze(buildGithubRepoMirrorUrls(BOUND_DB_PLUGIN_UPSTREAM_URL));
export const BOUND_DB_PLUGIN_FOLDER = 'shujuku';
export const BOUND_DB_PLUGIN_DISPLAY_NAME = '龙血玄黄·数据库';
export const BOUND_DB_SCRIPT_ID = 'shujuku-bound-latest-v1';
export const BOUND_DB_SCRIPT_NAME = '龙血玄黄·数据库（绑定最新仓库版）';
export const ACU_SETTINGS_NAMESPACE = 'shujuku_v120__userscript_settings_v1';
export const ACU_SETTINGS_KEY = 'shujuku_v120_allSettings_v2';

const DB_FOLDER_MATCH_RE = /(?:^|\/)(?:shujuku(?:[-_].*)?|acu[-_]?star[-_]?database.*|taverndb[-_]?acu.*|auto[-_]?card[-_]?updater.*)$/i;
const DB_DISPLAY_MATCH_RE = /龙血玄黄|奶[·・.\s]*数据库|AutoCardUpdater|ACU[\s_-]*Star[\s_-]*Database/i;

export function parseSemver(raw) {
    const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(raw || ''));
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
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

function getTavernHelper(globalObj) {
    try {
        if (globalObj?.TavernHelper && typeof globalObj.TavernHelper.getScriptTrees === 'function') {
            return globalObj.TavernHelper;
        }
    } catch { /* ignore */ }
    return null;
}

function isDatabaseHelperScript(node) {
    if (!node || node.type !== 'script') return false;
    const id = String(node.id || '').trim();
    if (id === BOUND_DB_SCRIPT_ID) return true;
    const name = String(node.name || '').trim();
    return DB_DISPLAY_MATCH_RE.test(name) || /shujuku/i.test(name);
}

function walkScriptTrees(trees, visitor) {
    if (!Array.isArray(trees)) return;
    for (const node of trees) {
        if (!node || typeof node !== 'object') continue;
        if (node.type === 'script') {
            visitor(node);
        } else if (node.type === 'folder' && Array.isArray(node.scripts)) {
            for (const child of node.scripts) {
                if (child && child.type === 'script') visitor(child);
            }
        }
    }
}

// 先选中唯一目标，避免排在绑定脚本前的旧版被一并启用。
function selectBoundDbScript(trees) {
    const scripts = [];
    walkScriptTrees(trees, script => {
        if (isDatabaseHelperScript(script)) scripts.push(script);
    });
    return scripts.find(s => s.id === BOUND_DB_SCRIPT_ID)
        || scripts.find(s => s.name === BOUND_DB_SCRIPT_NAME) || scripts[0];
}

function inspectBoundCharacterDbScript(globalObj) {
    const th = getTavernHelper(globalObj);
    if (!th) return { supported: false, found: false, enabled: false, id: '' };
    try {
        const trees = th.getScriptTrees({ type: 'character' }) || [];
        const matched = selectBoundDbScript(trees);
        return {
            supported: true,
            found: Boolean(matched),
            enabled: Boolean(matched?.enabled),
            id: String(matched?.id || ''),
            name: String(matched?.name || ''),
        };
    } catch {
        return { supported: false, found: false, enabled: false, id: '' };
    }
}

async function enableBoundCharacterDbScript(globalObj) {
    const th = getTavernHelper(globalObj);
    if (!th || typeof th.updateScriptTreesWith !== 'function') {
        return { ok: false, reason: 'tavern-helper-unavailable' };
    }
    let enabledName = '';
    let found = false;
    try {
        await Promise.resolve(th.updateScriptTreesWith((trees) => {
            const target = selectBoundDbScript(trees);
            walkScriptTrees(trees, (script) => {
                if (script === target) {
                    found = true;
                    script.enabled = true;
                    enabledName = String(script.name || BOUND_DB_SCRIPT_NAME);
                } else if (isDatabaseHelperScript(script) && script.enabled) {
                    script.enabled = false;
                }
            });
            return trees;
        }, { type: 'character' }));
        return found ? { ok: true, name: enabledName } : { ok: false, reason: 'bound-script-missing' };
    } catch (err) {
        return { ok: false, reason: 'enable-script-failed', message: String(err?.message || err) };
    }
}

async function disableOldTavernHelperDbScripts(globalObj, keepScriptId = BOUND_DB_SCRIPT_ID) {
    const th = getTavernHelper(globalObj);
    if (!th || typeof th.updateScriptTreesWith !== 'function') return [];
    const disabledNames = [];
    for (const scopeType of ['global', 'preset']) {
        try {
            const existing = th.getScriptTrees({ type: scopeType }) || [];
            let hasTarget = false;
            walkScriptTrees(existing, (script) => {
                if (script.enabled && isDatabaseHelperScript(script) && script.id !== keepScriptId) {
                    hasTarget = true;
                }
            });
            if (!hasTarget) continue;
            await Promise.resolve(th.updateScriptTreesWith((trees) => {
                walkScriptTrees(trees, (script) => {
                    if (script.enabled && isDatabaseHelperScript(script) && script.id !== keepScriptId) {
                        script.enabled = false;
                        disabledNames.push(String(script.name || script.id));
                    }
                });
                return trees;
            }, { type: scopeType }));
        } catch { /* ignore */ }
    }
    return disabledNames;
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
        && typeof api.recallZeroLayerChronicles === 'function'
        && typeof api.appendZeroLayerChronicle === 'function'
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
                        const displayName = String(manifest?.display_name || manifest?.name || folderName).trim();
                        const version = String(manifest?.version || '').trim();
                        discovered.push({
                            name: extName,
                            folderName,
                            type: item.type === 'global' ? 'global' : 'local',
                            version: version || parseSemver(displayName)?.join('.') || '',
                            displayName,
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
        const order = compareSemver(cur.version, best.version);
        return order > 0 || (order === 0 && cur.isBound && !best.isBound) ? cur : best;
    }, null);

    // 禁用目录不是运行中的 API 来源，尤其不能覆盖无版本号的全局脚本。
    const detectedVersion = runtimeVersion || bestEnabledExt?.version || '';
    const versionMeets = detectedVersion
        ? compareSemver(detectedVersion, requiredVersion) >= 0
        : hasCapabilities;

    const oldEnabledExtensions = enabledDbExts.length > 1
        ? enabledDbExts.filter((ext) => ext !== bestEnabledExt)
        : [];

    const boundScript = inspectBoundCharacterDbScript(globalObj);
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
        bestEnabledExt,
        boundScript,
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

    const actions = [];
    const disabledOldNames = [];
    const disabledIncompatibleNames = [];
    const disabledDuplicateNames = [];
    const disabledListRef = stCtx?.extensionSettings?.disabledExtensions
        ?? globalObj?.extension_settings?.disabledExtensions
        ?? null;

    const isOld = (version) => Boolean(parseSemver(version)) && compareSemver(version, requiredVersion) < 0;
    const disableExtensions = (exts, type) => {
        if (!Array.isArray(disabledListRef) || !exts.length) return;
        emit('disabling-old', `正在停用冲突或不兼容的数据库插件（${exts.length} 项）`);
        for (const ext of exts) {
            if (disabledListRef.includes(ext.name)) continue;
            disabledListRef.push(ext.name);
            const names = isOld(ext.version) ? disabledOldNames
                : info.oldEnabledExtensions.includes(ext) ? disabledDuplicateNames : disabledIncompatibleNames;
            names.push(ext.displayName || ext.name);
            actions.push({ type, name: ext.name, version: ext.version });
        }
    };

    // 旧扩展可能抢占了全局 API。先只清理重复项，刷新后再检查保留版本的能力。
    const best = info.bestEnabledExt;
    if (info.oldEnabledExtensions.length && (info.status === 'conflict' || compareSemver(best.version, requiredVersion) >= 0)) {
        if (!Array.isArray(disabledListRef)) {
            return { ok: false, needsReload: false, reason: 'settings-unavailable', message: '请手动停用重复的数据库扩展。', info, actions };
        }
        disableExtensions(info.oldEnabledExtensions, 'disabled-old-extension');
        emit('saving', '正在保存扩展配置');
        await persistExtensionSettings(globalObj, stCtx);
        emit('needs-reload', '已清理重复数据库扩展');
        return {
            ok: true, needsReload: true, mode: 'deduplicated', installedVersion: best.version,
            disabledOldNames, disabledDuplicateNames, info, actions,
        };
    }

    const oldExts = info.discovered.filter((ext) => !ext.disabled && (
        isOld(ext.version) || !info.hasCapabilities || info.oldEnabledExtensions.includes(ext)
    ));

    // 路径 A：启用卡内绑定脚本，替换旧版或缺少零层能力的数据库。
    if (info.boundScript?.found) {
        disableExtensions(oldExts, 'disabled-old-extension');
        const disabledHelperScripts = await disableOldTavernHelperDbScripts(globalObj, info.boundScript.id || BOUND_DB_SCRIPT_ID);
        for (const sName of disabledHelperScripts) {
            const version = parseSemver(sName) ? sName : info.detectedVersion;
            if (isOld(version)) disabledOldNames.push(sName);
            else if (!info.hasCapabilities) disabledIncompatibleNames.push(sName);
            else disabledDuplicateNames.push(sName);
            actions.push({ type: 'disabled-old-script', name: sName });
        }
        emit('enabling-bound', '正在启用角色卡绑定的最新仓库版数据库');
        const enableRes = await enableBoundCharacterDbScript(globalObj);
        if (enableRes.ok) {
            actions.push({ type: 'enabled-bound-script', id: info.boundScript.id || BOUND_DB_SCRIPT_ID, name: enableRes.name });
            if (oldExts.length > 0) {
                emit('saving', '正在保存扩展配置');
                await persistExtensionSettings(globalObj, stCtx);
            }
            emit('needs-reload', `最新仓库版（>= v${requiredVersion}）`);
            return {
                ok: true,
                needsReload: true,
                mode: 'bound-script',
                installedVersion: `${requiredVersion}+`,
                disabledOldNames,
                disabledIncompatibleNames,
                disabledDuplicateNames,
                info,
                actions,
            };
        }
    }

    // 路径 B（兜底）：若未检测到卡内绑定脚本，则通过酒馆扩展 API 拉取/更新仓库最新版并停用旧版扩展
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

    // 1. 绑定目录原位更新，其余扩展沿用路径 A 的停用条件。
    disableExtensions(oldExts.filter((ext) => !ext.isBound), 'disabled-old');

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
        disabledOldNames,
        disabledIncompatibleNames,
        disabledDuplicateNames,
        info,
        actions,
    };
}

export async function openDatabaseApiPresetSettings(globalObj) {
    const api = globalObj?.AutoCardUpdaterAPI;
    const v2Api = globalObj?.AutoCardUpdaterV2API;
    const doc = globalObj?.document || null;

    let opened = false;
    if (api && typeof api.openSettings === 'function') {
        try {
            const r = await api.openSettings('api');
            opened = r !== false;
        } catch {
            opened = false;
        }
    }
    if (!opened && v2Api && typeof v2Api.open === 'function') {
        try {
            const r = await v2Api.open();
            opened = r !== false;
        } catch {
            opened = false;
        }
    }
    if (!opened && doc) {
        const menuItem = doc.getElementById('acu-v2-menu-item');
        if (menuItem && typeof menuItem.click === 'function') {
            try {
                menuItem.click();
                opened = true;
            } catch {
                opened = false;
            }
        }
    }
    if (!opened) {
        return { ok: false, reason: api ? 'open-settings-failed' : 'db-api-unavailable' };
    }

    // 兼容未透传 pageId 的旧签名：挂载后确保面板可见并主动切换至「API」侧栏页签
    if (doc) {
        const trySwitchToApiTab = () => {
            const root = doc.getElementById('acu-app-v2');
            if (!root) return false;
            if (root.style.display === 'none') {
                root.style.display = '';
            }
            const exact = root.querySelector('[data-page-id="api"], [data-page="api"]');
            if (exact) {
                if (exact.getAttribute?.('aria-current') !== 'page') {
                    exact.click?.();
                }
                return true;
            }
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
            setTimeout(trySwitchToApiTab, 80);
            setTimeout(trySwitchToApiTab, 220);
            setTimeout(trySwitchToApiTab, 500);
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

function resolveActiveProfileSettingsKeys(ns, globalObj) {
    const prefix = 'shujuku_v120';
    const metaKey = `${prefix}_globalMeta_v1`;
    let meta = null;
    if (ns && typeof ns === 'object') {
        meta = parseMaybeJsonObject(ns[metaKey]);
    }
    if (!meta) {
        try {
            meta = parseMaybeJsonObject(globalObj?.localStorage?.getItem?.(metaKey));
        } catch { /* ignore */ }
    }
    const rawCode = typeof meta?.activeIsolationCode === 'string' ? meta.activeIsolationCode.trim() : '';
    const activeSlot = rawCode ? encodeURIComponent(rawCode) : '__default__';
    const keys = [`${prefix}_profile_v1__${activeSlot}__settings`];
    if (activeSlot !== '__default__') {
        keys.push(`${prefix}_profile_v1____default____settings`);
    }
    keys.push(ACU_SETTINGS_KEY);
    return keys;
}

function readAcuAllSettingsRaw(globalObj) {
    const stCtx = getStContext(globalObj);
    const extSettings = stCtx?.extensionSettings || globalObj?.extension_settings || null;
    const ns = extSettings?.__userscripts?.[ACU_SETTINGS_NAMESPACE];
    const candidateKeys = resolveActiveProfileSettingsKeys(ns, globalObj);

    if (ns && typeof ns === 'object') {
        for (const key of candidateKeys) {
            const obj = parseMaybeJsonObject(ns[key]);
            if (obj) return obj;
        }
        // 兜底：若存在其他隔离槽设置键，优先匹配任意 *_profile_v1__*__settings
        for (const [k, v] of Object.entries(ns)) {
            if (k.startsWith('shujuku_v120_profile_v1__') && k.endsWith('__settings')) {
                const obj = parseMaybeJsonObject(v);
                if (obj) return obj;
            }
        }
    }
    try {
        for (const key of candidateKeys) {
            const lsVal = globalObj?.localStorage?.getItem?.(key);
            const obj = parseMaybeJsonObject(lsVal);
            if (obj) return obj;
        }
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
