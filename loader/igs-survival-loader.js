// Immersive Galgame System — 生存版独立 Loader（大陆多镜像自动重试切换 + 本地 window.IGS_SURVIVAL_BASE_URL 覆盖 + 单层风格化进度条直达全屏 IGS）。
(function () {
    'use strict';

    const RUNTIME_REPO = 'AlbusKen/igs-survival-runtime';
    const RUNTIME_REF = '0997cab19020b51f618a42f4ba2987fdd2f21b1a';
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
            if (leftPage) return;
            leftPage = true;
            delete root[INSTANCE_KEY];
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
        if (leftPage) return;
        if (root[INSTANCE_KEY]) {
            root[INSTANCE_KEY].loading = false;
            root[INSTANCE_KEY].error = String(error?.message || error || 'unknown');
        }
        bootUi.fail('igs', '生存版运行环境加载失败，请检查网络后刷新重试');
        console.error('[IGS Survival Loader] 运行环境加载失败：', error);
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
        if (win[BOOT_UI_KEY] && win[BOOT_UI_KEY].version >= 3) {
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
  position: fixed; inset: 0; z-index: 2147483647; overflow: auto;
  background: radial-gradient(ellipse 66% 82% at 78% 49%, #1c2631, transparent 95%), #090c10;
  color: #ece6da; font-family: 'PingFang SC', 'Microsoft YaHei UI', sans-serif;
  --mono: 'Cascadia Mono', Consolas, monospace; transition: opacity .36s ease;
}
#${BOOT_OVERLAY_ID}[data-closing="1"] { opacity: 0; pointer-events: none; }
#${BOOT_OVERLAY_ID} .igs-boot-panel {
  display: flex; flex-direction: column; box-sizing: border-box; min-height: 100%;
  padding: 8.15vh 6.53vw 9.63vh; gap: 24px; text-align: left;
}
#${BOOT_OVERLAY_ID} .igs-boot-head { margin-bottom: auto; }
#${BOOT_OVERLAY_ID} .igs-boot-crest { display: block; margin-bottom: 20px; filter: drop-shadow(0 2px 14px rgba(224,155,74,.16)); }
#${BOOT_OVERLAY_ID} .igs-boot-title {
  margin: 0 0 0 -4px; color: #ece6da; letter-spacing: .26em;
  font: 500 clamp(36px,5.14vw,86px)/1.05 'Source Han Serif CN','Noto Serif CJK SC','Noto Serif SC','Songti SC',serif;
}
#${BOOT_OVERLAY_ID} .igs-boot-subtitle {
  margin-top: 24px; display: flex; align-items: center; gap: 18px;
  font: 11.5px var(--mono); letter-spacing: .22em; color: rgba(232,226,214,.56);
}
#${BOOT_OVERLAY_ID} .igs-boot-subtitle::before {
  content: ''; width: min(174px,12vw); height: 10px; opacity: .68;
  background: linear-gradient(currentColor,currentColor) center / 100% 1px no-repeat,
    repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 29px),
    repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 5.8px) center / 100% 4px no-repeat;
}
#${BOOT_OVERLAY_ID} .igs-boot-track { height: 1px; background: rgba(236,230,218,.13); }
#${BOOT_OVERLAY_ID} .igs-boot-fill {
  height: 100%; background: linear-gradient(90deg,#e09b4a,#ece6da);
  box-shadow: 0 0 8px rgba(224,155,74,.65); transition: width .18s ease-out;
}
#${BOOT_OVERLAY_ID} .igs-boot-meta {
  display: flex; justify-content: space-between; align-items: baseline; gap: 16px; margin-top: 16px;
  font-size: 13px; letter-spacing: .1em; color: rgba(236,230,218,.72); overflow-wrap: anywhere;
}
#${BOOT_OVERLAY_ID} .igs-boot-pct { color: #ece6da; font: 14px var(--mono); letter-spacing: .12em; }
#${BOOT_OVERLAY_ID} .igs-boot-actions:not([data-show="1"]) { display: none; }
#${BOOT_OVERLAY_ID} .igs-boot-btn {
  appearance: none; border: 0; padding: 6px 0; border-bottom: 1px solid #e09b4a;
  background: transparent; color: #ece6da; font: 16px serif; letter-spacing: .14em; cursor: pointer;
}
#${BOOT_OVERLAY_ID} .igs-boot-btn:hover { color: #e09b4a; }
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
    <svg xmlns="http://www.w3.org/2000/svg" class="igs-boot-crest" width="52" height="52" viewBox="0 0 36 36" aria-hidden="true" focusable="false" fill="none">
  <defs><linearGradient id="igs-boot-ember" x1="0" y1="1" x2="0" y2="0">
    <stop stop-color="#e4a957"/><stop offset="1" stop-color="#f7e8cc"/>
  </linearGradient></defs>
  <g stroke="rgba(232,226,214,0.72)" stroke-width="1.25">
    <path d="M3 16 16 3M20 3 33 16M33 20 20 33M16 33 3 20"/>
    <path d="M18 0v5M36 18h-5M18 36v-5M0 18h5"/>
  </g>
  <path fill="url(#igs-boot-ember)" d="M18 7 11 20 17 27 15 20Z M18 7 25 20 19 27 21 20Z"/>
</svg>
    <h2 class="igs-boot-title">灰烬纪元</h2>
    <div class="igs-boot-subtitle">ASHEN ERA // YEAR 03</div>
  </div>
  <div class="igs-boot-bar-wrap">
    <div class="igs-boot-track"><div class="igs-boot-fill" data-boot-fill></div></div>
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
            version: 3,
            acquire(owner, stage, progress) {
                api.update(owner, { progress, stage });
            },
            update(owner, { progress, stage, needsReload } = {}) {
                if (owner) owners.add(owner);
                // IGS 在场独占进度与刷新指引，数据库和 #0 只持有各自的挂载权。
                if (failedMessage || (owners.has('igs') && owner !== 'igs')) return;
                if (typeof stage === 'string' && stage) currentStage = stage;
                if (Number.isFinite(progress)) currentProgress = Math.max(currentProgress, Math.min(100, progress));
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
                if (owners.size > 0 || failedMessage || promptReload) return;
                currentProgress = 100;
                currentStage = '正在进入灰烬纪元…';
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
        if (leftPage) return;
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

    async function loadRuntimeCss(urls) {
        const link = doc.createElement('link');
        link.id = CSS_ID;
        link.rel = 'stylesheet';
        doc.getElementById(CSS_ID)?.remove();
        doc.head.appendChild(link);
        for (const url of urls) {
            if (leftPage) return;
            try {
                await withTimeout(new Promise((resolve, reject) => {
                    link.onload = resolve;
                    link.onerror = reject;
                    link.href = url;
                }), ATTEMPT_TIMEOUT_MS, url);
                return;
            } catch {
                // 可选的 @import 字体不可达也会触发 link.onerror，主样式表已挂载时不重试。
                if (link.sheet) return;
            }
        }
        throw new Error('运行时样式加载失败');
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
                setIgsLoaderProgress(42 + 0.16 * dbPct, boundState.stage || '正在同步数据库核心…', false);
            } else {
                if (!attemptedAutoEnable && elapsed >= AUTO_ENABLE_BOUND_DB_AFTER_MS) {
                    attemptedAutoEnable = true;
                    const activated = await tryEnableBoundDatabaseScript();
                    if (activated) {
                        enabledAt = Date.now();
                        setIgsLoaderProgress(52, '已启用角色卡绑定数据库，正在载入…', false);
                    }
                }
                if (enabledAt && Date.now() - enabledAt > 8000 && !root[DB_LOADER_KEY]?.loading) {
                    setIgsLoaderProgress(57, '已自动启用绑定数据库，请刷新页面生效', true);
                } else {
                    const eased = 1 - Math.exp(-elapsed / 4500);
                    setIgsLoaderProgress(42 + eased * 15, '正在等待龙血玄黄·数据库就绪…', false);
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
            const camp = doc.getElementById('igs-survival-camp-panel');
            if (camp && camp.dataset?.open === '1') return true;
            const creator = doc.getElementById('igs-survival-protagonist-creator');
            if (creator && creator.dataset?.open === '1') return true;
            const ov = doc.getElementById('igs-overlay');
            if (ov && (ov.classList?.contains('open') || (ov.style?.display !== 'none' && ov.offsetWidth > 0))) return true;
        } catch { /* ignore */ }
        return false;
    }

    // 数据库与运行时均就绪后直接进入网页全屏 IGS，避免闪现酒馆 #0 卡片
    async function enterFullscreenIgsDirect() {
        if (isFullscreenIgsVisible()) return true;
        const igs = root.IGS;
        const view = await igs.replayCampWithDrafts?.().catch(() => null);
        if (leftPage) return false;
        const started = view?.ok && (view.preview?.started || view.preview?.protagonist || view.campUnlocked);
        if (!started && igs.openWelcome) {
            await igs.openWelcome();
        } else {
            await igs.openLatestAvailable(view?.campUnlocked ? 'embedded' : 'web', { skipTitle: true });
            if (!leftPage && view?.campUnlocked) await igs.openCampMain();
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
        // 生产 bundle 默认在 import 时自启动；宿主接管时须等零层挂载后再显式启动。
        const previousAutoBoot = root.IGS_AUTO_BOOTSTRAP;
        root.IGS_AUTO_BOOTSTRAP = false;
        let runtime;
        try {
            [runtime] = await Promise.all([loadRuntimeModule(candidates, bundleName), loadRuntimeCss(cssCandidates)]);
        } finally {
            if (previousAutoBoot === undefined) delete root.IGS_AUTO_BOOTSTRAP;
            else root.IGS_AUTO_BOOTSTRAP = previousAutoBoot;
        }
        if (leftPage) return;
        const { mod, candidate, attemptIndex } = runtime;
        setIgsLoaderProgress(42, '正在等待零层数据库就绪…');
        if (!await waitForDatabaseBeforeBootstrap() || leftPage) return;
        setIgsLoaderProgress(58, '正在校验数据库组件版本', false);
        if (!root.IGS) mod.bootstrapSurvivalIGS({ global: root });
        const res = await root.IGS.prepareBootReadiness({
            maxDurationMs: 15000,
            onProgress: ({ pct, stage }) => setIgsLoaderProgress(58 + pct * 0.37, stage),
        });
        if (leftPage) return;
        if (res.needsReload || !res.ok) {
            setIgsLoaderProgress(100, res.message || '数据库未就绪，请刷新页面重试', true);
            return res;
        }
        setIgsLoaderProgress(95, '正在进入灰烬纪元…');
        const visible = await enterFullscreenIgsDirect();
        if (leftPage) return;
        if (!visible) throw new Error('未能打开求生舞台');
        Object.assign(root[INSTANCE_KEY], {
            loading: false, progress: 100, stage: '就绪',
            base: candidate.base, host: candidate.host, mode: candidate.mode, attemptIndex, loadedAt: Date.now(),
        });
        bootUi.finish('igs');
        return { ok: true, base: candidate.base, host: candidate.host };
    }

    async function loadRuntimeModule(candidates, bundleName) {
        const prev = doc.getElementById(SCRIPT_ID);
        if (prev) prev.remove();

        let lastError = null;
        for (let i = 0; i < candidates.length; i += 1) {
            if (leftPage) return;
            const candidate = candidates[i];
            try {
                setIgsLoaderProgress(
                    Math.min(36, 16 + i * 4),
                    i === 0 ? '正在载入生存版运行环境…' : `正在切换镜像节点（${i + 1}/${candidates.length}）…`,
                );
                const mod = await loadModuleFromCandidate(candidate, bundleName);
                if (leftPage) return;
                setIgsLoaderProgress(40, '正在装配界面资源…');
                if (candidate.host) rememberMirrorHost(candidate.host);
                return { mod, candidate, attemptIndex: i };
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
