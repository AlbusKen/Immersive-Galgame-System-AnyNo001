// Immersive Galgame System — 生存版独立 Loader（大陆多镜像自动重试切换 + 本地 window.IGS_SURVIVAL_BASE_URL 覆盖 + 单层风格化进度条直达全屏 IGS）。
(function () {
    'use strict';

    const RUNTIME_REPO = 'AlbusKen/igs-survival-runtime';
    const RUNTIME_REF = '72801a2d23c8bfee694f427e87f4c28e457e9518';
    const JSD_MIRROR_HOSTS = [
        'cdn.jsdmirror.com',
        'jsd.onmicrosoft.cn',
        'fastly.jsdelivr.net',
        'gcore.jsdelivr.net',
        'testingcf.jsdelivr.net',
        'quantil.jsdelivr.net',
        'cdn.jsdelivr.net',
    ];
    const RAW_PROXY_PREFIXES = [
        'https://ghproxy.vip/',
        'https://gh.dpik.top/',
        'https://gh.qninq.cn/',
        'https://gh.nxnow.top/',
        'https://gh.catmak.name/',
        'https://gh-proxy.com/',
        'https://edgeone.gh-proxy.com/',
    ];
    const INSTANCE_KEY = '__IGS_SURVIVAL_LOADER__';
    const DB_LOADER_KEY = '__ACU_BOUND_SHUJUKU_LOADER__';
    const BOUND_DB_SCRIPT_ID = 'shujuku-bound-latest-v1';
    const BOOT_UI_KEY = '__IGS_SURVIVAL_BOOT_UI__';
    const BOOT_OVERLAY_ID = 'igs-survival-boot-overlay';
    const BOOT_STYLE_ID = 'igs-survival-boot-overlay-style';
    const MIRROR_CACHE_KEY = 'igs:survival:last-good-mirror';
    const CSS_ID = 'igs-survival-loader-css';
    const SCRIPT_ID = 'igs-survival-loader-js';
    const QR_BUTTON_NAME = '末日求生';
    const ATTEMPT_TIMEOUT_MS = 15000;
    const AUTO_ENABLE_BOUND_DB_AFTER_MS = 3500;

    const root = resolveRootWindow();
    const doc = getRootDocument();
    if (!doc) {
        console.warn('[IGS Survival Loader] 未找到可访问的文档。');
        return;
    }

    let leftPage = false;
    const bootUi = ensureHostBootOverlay(root);
    bindQrButton();
    // 当切离绑定了本脚本的角色卡、酒馆助手销毁脚本 iframe 时，自动卸载生存版悬浮 UI，避免污染其他普通卡。
    if (window !== root) {
        const cleanupOnLeave = () => {
            leftPage = true;
            try {
                root[BOOT_UI_KEY]?.destroy?.();
            } catch { /* ignore */ }
            try {
                if (root.IGS && root.IGS.runtimeMode === 'survival' && typeof root.IGS.destroy === 'function') {
                    root.IGS.destroy();
                }
            } catch { /* ignore */ }
        };
        window.addEventListener('unload', cleanupOnLeave, { once: true });
        window.addEventListener('pagehide', cleanupOnLeave, { once: true });
    }
    Promise.resolve(loadSurvivalRuntime()).catch((error) => {
        if (root[INSTANCE_KEY]) {
            root[INSTANCE_KEY].loading = false;
            root[INSTANCE_KEY].error = String(error?.message || error || 'unknown');
        }
        bootUi.fail('igs', '生存版运行环境加载失败，请检查网络后刷新重试');
        console.error('[IGS Survival Loader] 全部镜像加载失败：', error);
    });

    function resolveRootWindow() {
        try {
            if (window.parent && window.parent.document) return window.parent;
        } catch { /* ignore */ }
        return window;
    }

    function getRootDocument() {
        try { return root.document || document; }
        catch { return document; }
    }

    function ensureHostBootOverlay(win) {
        if (win[BOOT_UI_KEY] && win[BOOT_UI_KEY].version === 2) {
            return win[BOOT_UI_KEY];
        }
        if (win[BOOT_UI_KEY] && typeof win[BOOT_UI_KEY].destroy === 'function') {
            try { win[BOOT_UI_KEY].destroy(); } catch { /* ignore */ }
        }
        const targetDoc = win.document || document;
        const owners = new Set();
        let currentProgress = 0;
        let currentStage = '正在载入运行环境…';
        let failedMessage = '';
        let promptReload = false;
        let fadeTimer = null;

        const CSS_TEXT = `
#${BOOT_OVERLAY_ID} {
  position: fixed;
  inset: 0;
  z-index: 2147483075;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(ellipse 68% 54% at 50% 42%, rgba(20, 28, 39, 0.9) 0%, rgba(7, 10, 15, 0.97) 72%, rgba(5, 7, 11, 0.99) 100%);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: #eef2f6;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei UI", "Noto Sans SC", sans-serif;
  opacity: 1;
  transition: opacity 0.36s cubic-bezier(0.22, 1, 0.36, 1);
  overflow: hidden;
  user-select: none;
}
#${BOOT_OVERLAY_ID}[data-closing="1"] {
  opacity: 0;
  pointer-events: none;
}
#${BOOT_OVERLAY_ID}::before {
  content: "";
  position: absolute;
  inset: -20%;
  background:
    radial-gradient(circle 280px at 28% 36%, rgba(164, 190, 218, 0.08), transparent 70%),
    radial-gradient(circle 240px at 72% 62%, rgba(200, 62, 54, 0.11), transparent 72%);
  animation: igs-boot-drift 9s ease-in-out infinite alternate;
  pointer-events: none;
}
#${BOOT_OVERLAY_ID} .igs-boot-panel {
  position: relative;
  z-index: 1;
  width: min(420px, 84vw);
  display: flex;
  flex-direction: column;
  gap: 16px;
}
#${BOOT_OVERLAY_ID} .igs-boot-head {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}
#${BOOT_OVERLAY_ID} .igs-boot-title {
  margin: 0;
  font-family: "Source Han Serif CN", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 24px;
  font-weight: 600;
  letter-spacing: 0.28em;
  color: #eef2f6;
  text-shadow: 0 4px 24px rgba(0, 0, 0, 0.72);
}
#${BOOT_OVERLAY_ID} .igs-boot-rule {
  width: 28px;
  height: 2px;
  background: #c83e36;
  box-shadow: 0 0 12px rgba(200, 62, 54, 0.6);
}
#${BOOT_OVERLAY_ID} .igs-boot-bar-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${BOOT_OVERLAY_ID} .igs-boot-track {
  position: relative;
  width: 100%;
  height: 3px;
  background: rgba(218, 228, 238, 0.13);
  overflow: hidden;
}
#${BOOT_OVERLAY_ID} .igs-boot-fill {
  position: relative;
  height: 100%;
  width: 6%;
  background: linear-gradient(90deg, rgba(200, 62, 54, 0.92) 0%, #dce7f3 80%, #ffffff 100%);
  box-shadow: 0 0 14px rgba(226, 236, 248, 0.65), 0 0 8px rgba(200, 62, 54, 0.45);
  transition: width 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}
#${BOOT_OVERLAY_ID} .igs-boot-fill::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.55) 50%, transparent 100%);
  transform: translateX(-100%);
  animation: igs-boot-sheen 1.8s ease-in-out infinite;
}
#${BOOT_OVERLAY_ID}[data-error="1"] .igs-boot-fill {
  background: linear-gradient(90deg, #982b25 0%, #d84b43 100%);
  box-shadow: 0 0 14px rgba(216, 75, 67, 0.65);
}
#${BOOT_OVERLAY_ID}[data-error="1"] .igs-boot-fill::after {
  animation: none;
  opacity: 0;
}
#${BOOT_OVERLAY_ID} .igs-boot-ticks {
  height: 4px;
  width: 100%;
  opacity: 0.18;
  background-image: repeating-linear-gradient(90deg, rgba(226, 236, 248, 0.7) 0 1px, transparent 1px 18px);
}
#${BOOT_OVERLAY_ID} .igs-boot-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  letter-spacing: 0.06em;
}
#${BOOT_OVERLAY_ID} .igs-boot-stage {
  color: rgba(218, 228, 238, 0.72);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${BOOT_OVERLAY_ID}[data-error="1"] .igs-boot-stage {
  color: #f0a19c;
  white-space: normal;
}
#${BOOT_OVERLAY_ID} .igs-boot-pct {
  color: #eef2f6;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  flex-shrink: 0;
}
#${BOOT_OVERLAY_ID} .igs-boot-actions {
  display: none;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}
#${BOOT_OVERLAY_ID} .igs-boot-actions[data-show="1"] {
  display: flex;
}
#${BOOT_OVERLAY_ID} .igs-boot-btn {
  appearance: none;
  border: none;
  outline: none;
  padding: 8px 18px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.12em;
  cursor: pointer;
  background: rgba(238, 242, 246, 0.92);
  color: #0b1017;
  transition: background 0.16s ease, transform 0.16s ease;
}
#${BOOT_OVERLAY_ID} .igs-boot-btn:hover {
  background: #ffffff;
  transform: translateY(-1px);
}
@keyframes igs-boot-sheen {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(220%); }
}
@keyframes igs-boot-drift {
  0% { transform: translate3d(-1.5%, -1%, 0); }
  100% { transform: translate3d(1.5%, 1.2%, 0); }
}
@media (prefers-reduced-motion: reduce) {
  #${BOOT_OVERLAY_ID}::before,
  #${BOOT_OVERLAY_ID} .igs-boot-fill::after { animation: none; }
}
`;

        function ensureMounted() {
            if (!targetDoc || (!targetDoc.body && !targetDoc.documentElement)) return null;
            if (fadeTimer) {
                clearTimeout(fadeTimer);
                fadeTimer = null;
            }
            if (!targetDoc.getElementById(BOOT_STYLE_ID)) {
                const style = targetDoc.createElement('style');
                style.id = BOOT_STYLE_ID;
                style.textContent = CSS_TEXT;
                (targetDoc.head || targetDoc.documentElement).appendChild(style);
            }
            let el = targetDoc.getElementById(BOOT_OVERLAY_ID);
            if (!el) {
                el = targetDoc.createElement('div');
                el.id = BOOT_OVERLAY_ID;
                el.setAttribute('role', 'status');
                el.setAttribute('aria-live', 'polite');
                el.innerHTML = `
<div class="igs-boot-panel">
  <div class="igs-boot-head">
    <h2 class="igs-boot-title">灰烬避难所</h2>
    <div class="igs-boot-rule"></div>
  </div>
  <div class="igs-boot-bar-wrap">
    <div class="igs-boot-track"><div class="igs-boot-fill" data-boot-fill></div></div>
    <div class="igs-boot-ticks"></div>
    <div class="igs-boot-meta">
      <span class="igs-boot-stage" data-boot-stage></span>
      <span class="igs-boot-pct" data-boot-pct>0%</span>
    </div>
  </div>
  <div class="igs-boot-actions" data-boot-actions>
    <button type="button" class="igs-boot-btn" data-boot-reload>刷新页面</button>
  </div>
</div>`;
                el.querySelector('[data-boot-reload]')?.addEventListener('click', () => {
                    try { win.location.reload(); } catch { /* ignore */ }
                });
                (targetDoc.body || targetDoc.documentElement).appendChild(el);
            }
            delete el.dataset.closing;
            return el;
        }

        function render() {
            const el = ensureMounted();
            if (!el) return;
            const fill = el.querySelector('[data-boot-fill]');
            const stageEl = el.querySelector('[data-boot-stage]');
            const pctEl = el.querySelector('[data-boot-pct]');
            const actionsEl = el.querySelector('[data-boot-actions]');
            const pct = Math.max(2, Math.min(100, Math.round(currentProgress)));
            if (fill) fill.style.width = `${pct}%`;
            if (pctEl) pctEl.textContent = `${pct}%`;
            if (stageEl) stageEl.textContent = failedMessage || currentStage;
            if (failedMessage) {
                el.dataset.error = '1';
                if (actionsEl) actionsEl.setAttribute('data-show', '1');
            } else {
                delete el.dataset.error;
                if (actionsEl) actionsEl.setAttribute('data-show', promptReload ? '1' : '0');
            }
        }

        const api = {
            version: 2,
            acquire(owner, stage, progress) {
                owners.add(owner);
                failedMessage = '';
                promptReload = false;
                if (typeof stage === 'string' && stage) currentStage = stage;
                if (Number.isFinite(progress)) currentProgress = Math.max(currentProgress, progress);
                render();
            },
            update(owner, { progress, stage, needsReload } = {}) {
                if (owner) owners.add(owner);
                if (failedMessage) return;
                if (typeof stage === 'string' && stage) currentStage = stage;
                if (Number.isFinite(progress)) currentProgress = Math.max(currentProgress, Math.min(99, progress));
                if (typeof needsReload === 'boolean') promptReload = needsReload;
                render();
            },
            fail(owner, message) {
                if (owner) owners.delete(owner);
                failedMessage = message || '加载失败，请刷新重试';
                render();
            },
            finish(owner) {
                if (owner) owners.delete(owner);
                if (owners.size > 0 || failedMessage) return;
                currentProgress = 100;
                currentStage = '正在进入灰烬避难所…';
                promptReload = false;
                render();
                fadeTimer = setTimeout(() => {
                    const el = targetDoc.getElementById(BOOT_OVERLAY_ID);
                    if (el) el.dataset.closing = '1';
                    fadeTimer = setTimeout(() => {
                        api.destroy();
                    }, 360);
                }, 180);
            },
            destroy() {
                owners.clear();
                if (fadeTimer) { clearTimeout(fadeTimer); fadeTimer = null; }
                try { targetDoc.getElementById(BOOT_OVERLAY_ID)?.remove(); } catch { /* ignore */ }
                try { targetDoc.getElementById(BOOT_STYLE_ID)?.remove(); } catch { /* ignore */ }
                if (win[BOOT_UI_KEY] === api) {
                    try { delete win[BOOT_UI_KEY]; } catch { win[BOOT_UI_KEY] = null; }
                }
            },
        };
        win[BOOT_UI_KEY] = api;
        return api;
    }

    function setIgsLoaderProgress(progress, stage, needsReload) {
        if (root[INSTANCE_KEY]) {
            root[INSTANCE_KEY].progress = Math.max(root[INSTANCE_KEY].progress || 0, Math.min(100, Math.round(progress)));
            if (stage) root[INSTANCE_KEY].stage = stage;
        }
        bootUi.update('igs', { progress, stage, ...(typeof needsReload === 'boolean' ? { needsReload } : {}) });
    }

    function bindQrButton() {
        try {
            if (typeof eventOn === 'function' && typeof getButtonEvent === 'function') {
                eventOn(getButtonEvent(QR_BUTTON_NAME), () => {
                    if (root.IGS && typeof root.IGS.toggleCampPanel === 'function') {
                        void root.IGS.toggleCampPanel();
                    } else if (root.IGS && typeof root.IGS.openLatestAvailable === 'function') {
                        void root.IGS.openLatestAvailable();
                    }
                });
            }
        } catch { /* ignore */ }
    }

    function readCachedMirrorHost() {
        try {
            const h = String(root.localStorage?.getItem?.(MIRROR_CACHE_KEY) || '').trim().toLowerCase();
            return JSD_MIRROR_HOSTS.includes(h) ? h : '';
        } catch {
            return '';
        }
    }

    function rememberMirrorHost(host) {
        const clean = String(host || '').trim().toLowerCase();
        if (!clean || !JSD_MIRROR_HOSTS.includes(clean)) return;
        try { root.__IGS_SURVIVAL_MIRROR_HOST__ = clean; } catch { /* ignore */ }
        try { root.localStorage?.setItem?.(MIRROR_CACHE_KEY, clean); } catch { /* ignore */ }
    }

    function buildCandidateSources() {
        const customBase = typeof root.IGS_SURVIVAL_BASE_URL === 'string' && root.IGS_SURVIVAL_BASE_URL.trim()
            ? root.IGS_SURVIVAL_BASE_URL.trim().replace(/\/+$/, '')
            : '';
        if (customBase) {
            return [{ mode: 'direct', host: '', base: customBase }];
        }
        const orderedHosts = [];
        const cached = readCachedMirrorHost();
        if (cached) orderedHosts.push(cached);
        for (const host of JSD_MIRROR_HOSTS) {
            if (!orderedHosts.includes(host)) orderedHosts.push(host);
        }
        const list = orderedHosts.map((host) => ({
            mode: 'direct',
            host,
            base: `https://${host}/gh/${RUNTIME_REPO}@${RUNTIME_REF}`,
        }));
        const rawBase = `https://raw.githubusercontent.com/${RUNTIME_REPO}/${RUNTIME_REF}`;
        for (const prefix of RAW_PROXY_PREFIXES) {
            list.push({
                mode: 'blob',
                host: '',
                base: `${prefix}${rawBase}`,
            });
        }
        return list;
    }

    function injectCssWithFallback(cssUrls) {
        const urls = Array.isArray(cssUrls) ? cssUrls.filter(Boolean) : [cssUrls].filter(Boolean);
        if (!urls.length) return;
        let idx = 0;
        let link = doc.getElementById(CSS_ID);
        if (!link) {
            link = doc.createElement('link');
            link.id = CSS_ID;
            link.rel = 'stylesheet';
            doc.head.appendChild(link);
        }
        link.onerror = () => {
            idx += 1;
            if (idx < urls.length) {
                link.href = urls[idx];
            }
        };
        link.href = urls[0];
    }

    function withTimeout(promise, ms, label) {
        let timer = null;
        return Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`加载超时（${Math.round(ms / 1000)}s）：${label}`)), ms);
            }),
        ]).finally(() => {
            if (timer) clearTimeout(timer);
        });
    }

    function importModuleInRoot(jsUrl) {
        if (root === window) return import(jsUrl);
        const dynamicImport = root.Function('u', 'return import(u);');
        return dynamicImport(jsUrl);
    }

    async function fetchTextWithTimeout(url, timeoutMs) {
        const controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
        let timer = null;
        if (controller) {
            timer = setTimeout(() => controller.abort(), timeoutMs);
        }
        try {
            const resp = await root.fetch(url, {
                mode: 'cors',
                credentials: 'omit',
                ...(controller ? { signal: controller.signal } : {}),
            });
            if (!resp || !resp.ok) {
                throw new Error(`HTTP ${resp ? resp.status : 'network'} @ ${url}`);
            }
            const text = await resp.text();
            if (!text || text.length < 1024) {
                throw new Error(`返回内容过短（${text ? text.length : 0}B）@ ${url}`);
            }
            return text;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async function loadModuleFromCandidate(candidate, bundleName) {
        const jsUrl = `${candidate.base}/${bundleName}`;
        if (candidate.mode === 'blob') {
            const code = await fetchTextWithTimeout(jsUrl, ATTEMPT_TIMEOUT_MS);
            const blob = new root.Blob([code], { type: 'application/javascript; charset=utf-8' });
            const blobUrl = root.URL.createObjectURL(blob);
            try {
                return await withTimeout(importModuleInRoot(blobUrl), ATTEMPT_TIMEOUT_MS, jsUrl);
            } finally {
                setTimeout(() => {
                    try { root.URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
                }, 30000);
            }
        }
        return await withTimeout(importModuleInRoot(jsUrl), ATTEMPT_TIMEOUT_MS, jsUrl);
    }

    async function tryEnableBoundDatabaseScript() {
        const th = root.TavernHelper || (typeof TavernHelper !== 'undefined' ? TavernHelper : null);
        if (!th || typeof th.updateScriptTreesWith !== 'function') return false;
        let enabled = false;
        const walk = (nodes) => {
            if (!Array.isArray(nodes)) return nodes;
            return nodes.map((node) => {
                if (!node || typeof node !== 'object') return node;
                if (node.type === 'folder' && Array.isArray(node.scripts)) {
                    return { ...node, scripts: walk(node.scripts) };
                }
                if (node.type === 'script' && node.id === BOUND_DB_SCRIPT_ID) {
                    if (!node.enabled) enabled = true;
                    return { ...node, enabled: true };
                }
                return node;
            });
        };
        try {
            await th.updateScriptTreesWith(walk, { type: 'character' });
            return enabled;
        } catch {
            return false;
        }
    }

    // 持续等待数据库挂载（未就绪绝不退出进度条暴露 #0 报错；若缺少数据库且存在绑定脚本则自动启用）
    async function waitForDatabaseBeforeBootstrap() {
        if (root.AutoCardUpdaterAPI) return true;
        const startAt = Date.now();
        let attemptedAutoEnable = false;
        let enabledAt = 0;

        while (!leftPage) {
            if (root.AutoCardUpdaterAPI) return true;
            const boundState = root[DB_LOADER_KEY];
            const boundActive = Boolean(boundState && boundState.loading);
            const elapsed = Date.now() - startAt;

            if (boundActive) {
                const dbPct = Number.isFinite(boundState.progress) ? boundState.progress : 35;
                setIgsLoaderProgress(Math.max(66, Math.min(92, dbPct)), boundState.stage || '正在同步数据库核心…', false);
            } else {
                if (!attemptedAutoEnable && elapsed >= AUTO_ENABLE_BOUND_DB_AFTER_MS) {
                    attemptedAutoEnable = true;
                    const activated = await tryEnableBoundDatabaseScript();
                    if (activated) {
                        enabledAt = Date.now();
                        setIgsLoaderProgress(86, '已启用角色卡绑定数据库，正在载入…', false);
                    }
                }
                if (enabledAt && Date.now() - enabledAt > 8000 && !root[DB_LOADER_KEY]?.loading) {
                    setIgsLoaderProgress(90, '已自动启用绑定数据库，请刷新页面生效', true);
                } else {
                    const eased = 1 - Math.exp(-elapsed / 4500);
                    setIgsLoaderProgress(66 + eased * 22, '正在等待龙血玄黄·数据库就绪…', false);
                }
            }
            await new Promise((r) => setTimeout(r, 180));
        }
        return false;
    }

    function isFullscreenIgsVisible() {
        try {
            const wlc = doc.getElementById('igs-survival-welcome');
            if (wlc && wlc.dataset?.open === '1') return true;
            const camp = doc.getElementById('igs-camp-panel');
            if (camp && camp.dataset?.open === '1') return true;
            const creator = doc.getElementById('igs-protagonist-creator');
            if (creator && creator.dataset?.open === '1') return true;
            const ov = doc.getElementById('igs-overlay');
            if (ov && (ov.classList?.contains('open') || (ov.style?.display !== 'none' && ov.offsetWidth > 0))) return true;
        } catch { /* ignore */ }
        return false;
    }

    // 数据库与运行时均就绪后直接进入网页全屏 IGS，避免闪现酒馆 #0 卡片
    async function enterFullscreenIgsDirect() {
        const naturalDeadline = Date.now() + 2400;
        while (!leftPage && Date.now() < naturalDeadline) {
            if (isFullscreenIgsVisible()) return true;
            await new Promise((r) => setTimeout(r, 100));
        }

        const igs = root.IGS;
        if (igs) {
            try {
                const view = typeof igs.replayCampWithDrafts === 'function'
                    ? await igs.replayCampWithDrafts().catch(() => null)
                    : null;
                const started = Boolean(view?.ok && (view.preview?.started || view.preview?.protagonist));
                if (started && typeof igs.openLatestAvailable === 'function') {
                    await igs.openLatestAvailable('web', { skipTitle: true }).catch(() => {});
                } else if (typeof igs.openWelcome === 'function') {
                    await Promise.resolve(igs.openWelcome()).catch(() => {});
                } else if (typeof igs.openLatestAvailable === 'function') {
                    await igs.openLatestAvailable('web', { skipTitle: true }).catch(() => {});
                }
            } catch { /* ignore */ }
        }

        const paintDeadline = Date.now() + 1800;
        while (!leftPage && Date.now() < paintDeadline) {
            if (isFullscreenIgsVisible()) return true;
            await new Promise((r) => setTimeout(r, 100));
        }
        return isFullscreenIgsVisible();
    }

    async function loadSurvivalRuntime() {
        if (root.IGS && root.IGS.runtimeMode === 'survival') {
            return { ok: true, reused: true };
        }
        root[INSTANCE_KEY] = {
            loading: true,
            progress: 12,
            stage: '正在载入运行环境…',
            startedAt: Date.now(),
        };
        bootUi.acquire('igs', root[DB_LOADER_KEY]?.loading ? (root[DB_LOADER_KEY].stage || '正在同步数据库核心…') : '正在载入运行环境…', 12);

        const candidates = buildCandidateSources();
        const bundleName = root.IGS_DEBUG === true ? 'igs-survival.bundle.debug.js' : 'igs-survival.bundle.js';
        const cssCandidates = candidates.filter((c) => c.mode === 'direct').map((c) => `${c.base}/igs-survival.bundle.css`);
        if (cssCandidates.length) {
            injectCssWithFallback(cssCandidates);
        }
        const prev = doc.getElementById(SCRIPT_ID);
        if (prev) prev.remove();

        let lastError = null;
        for (let i = 0; i < candidates.length; i += 1) {
            const candidate = candidates[i];
            try {
                setIgsLoaderProgress(
                    Math.min(52, 18 + i * 5),
                    i === 0 ? '正在载入生存版运行环境…' : `正在切换镜像节点（${i + 1}/${candidates.length}）…`,
                );
                const mod = await loadModuleFromCandidate(candidate, bundleName);
                setIgsLoaderProgress(62, '正在装配界面资源…');
                if (candidate.host) {
                    rememberMirrorHost(candidate.host);
                    const cssFromWinner = `${candidate.base}/igs-survival.bundle.css`;
                    if (candidate.host !== 'cdn.jsdmirror.com') {
                        try {
                            const cssText = await fetchTextWithTimeout(cssFromWinner, ATTEMPT_TIMEOUT_MS);
                            const rewritten = cssText.replace(/https:\/\/cdn\.jsdmirror\.com\/gh\//g, `https://${candidate.host}/gh/`);
                            let styleEl = doc.getElementById(`${CSS_ID}-inline`);
                            if (!styleEl) {
                                styleEl = doc.createElement('style');
                                styleEl.id = `${CSS_ID}-inline`;
                                doc.head.appendChild(styleEl);
                            }
                            styleEl.textContent = rewritten;
                            const oldLink = doc.getElementById(CSS_ID);
                            if (oldLink) oldLink.remove();
                        } catch {
                            injectCssWithFallback([cssFromWinner, ...cssCandidates.filter((u) => u !== cssFromWinner)]);
                        }
                    } else {
                        injectCssWithFallback([cssFromWinner, ...cssCandidates.filter((u) => u !== cssFromWinner)]);
                    }
                }
                const dbReady = await waitForDatabaseBeforeBootstrap();
                if (!dbReady || leftPage) {
                    return { ok: false, reason: 'left-before-db-ready' };
                }
                setIgsLoaderProgress(94, '正在进入网页全屏 IGS…', false);
                if (!root.IGS && mod && typeof mod.bootstrapSurvivalIGS === 'function') {
                    mod.bootstrapSurvivalIGS({ global: root });
                }
                await enterFullscreenIgsDirect();
                root[INSTANCE_KEY] = {
                    loading: false,
                    progress: 100,
                    stage: '就绪',
                    base: candidate.base,
                    host: candidate.host || '',
                    mode: candidate.mode,
                    attemptIndex: i,
                    loadedAt: Date.now(),
                };
                bootUi.finish('igs');
                return { ok: true, base: candidate.base, host: candidate.host };
            } catch (err) {
                lastError = err;
                console.warn(
                    `[IGS Survival Loader] 镜像 ${i + 1}/${candidates.length} 加载失败，自动切换下一镜像：${candidate.base}`,
                    err,
                );
            }
        }
        throw lastError || new Error('全部镜像均不可用');
    }
})();
