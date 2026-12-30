// 龙血玄黄·数据库（角色卡绑定最新仓库加载器）
// 默认关闭；当酒馆未安装或未启用满足最低版本要求的数据库插件时，由启动器自动启用本脚本并停用旧版。
// 支持通过 window.ACU_SHUJUKU_URL 指向本地调试地址。
(function () {
    'use strict';

    const REPO_OWNER = 'AlbusKen';
    const REPO_NAME = 'shujuku';
    const DEFAULT_REF = 'main';
    const LOADER_KEY = '__ACU_BOUND_SHUJUKU_LOADER__';
    const BOOT_UI_KEY = '__IGS_SURVIVAL_BOOT_UI__';
    const BOOT_OVERLAY_ID = 'igs-survival-boot-overlay';
    const BOOT_STYLE_ID = 'igs-survival-boot-overlay-style';
    const EXPECTED_BUNDLE_BYTES = 9.5 * 1024 * 1024;

    const root = resolveRootWindow();
    if (root.__ACU_STAR_DB_III_LOADED__ || root.AutoCardUpdaterAPI) {
        return;
    }
    if (root[LOADER_KEY]?.loading) {
        return;
    }

    const bootUi = ensureHostBootOverlay(root);
    root[LOADER_KEY] = {
        loading: true,
        progress: 6,
        stage: '正在连接数据库仓库…',
        startedAt: Date.now(),
        ref: DEFAULT_REF,
    };
    bootUi.acquire('db', '正在连接数据库仓库…', 6);

    if (window !== root) {
        const cleanupOnLeave = () => {
            try {
                if (root[LOADER_KEY]?.loading) {
                    root[LOADER_KEY].loading = false;
                }
                root[BOOT_UI_KEY]?.finish?.('db');
            } catch { /* ignore */ }
        };
        window.addEventListener('unload', cleanupOnLeave, { once: true });
        window.addEventListener('pagehide', cleanupOnLeave, { once: true });
    }

    void bootstrapLatestShujuku().catch((error) => {
        const msg = String(error?.message || error || 'unknown');
        if (root[LOADER_KEY]) {
            root[LOADER_KEY].loading = false;
            root[LOADER_KEY].error = msg;
            root[LOADER_KEY].stage = '数据库加载失败';
        }
        bootUi.fail('db', '龙血玄黄·数据库加载失败，请检查网络后刷新重试');
        console.error('[ACU Bound Loader] 最新仓库版数据库加载失败：', error);
    });

    function resolveRootWindow() {
        try {
            if (window.parent && window.parent.document) return window.parent;
        } catch { /* ignore */ }
        return window;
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

    function setLoaderProgress(progress, stage) {
        if (root[LOADER_KEY]) {
            root[LOADER_KEY].progress = Math.max(root[LOADER_KEY].progress || 0, Math.min(100, Math.round(progress)));
            if (stage) root[LOADER_KEY].stage = stage;
        }
        bootUi.update('db', { progress, stage });
    }

    async function fetchTextWithTimeout(url, timeoutMs, onProgress) {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        try {
            const resp = await fetch(url, {
                cache: 'no-store',
                ...(controller ? { signal: controller.signal } : {}),
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            if (resp.body && typeof resp.body.getReader === 'function' && typeof TextDecoder === 'function') {
                const headerLen = Number(resp.headers?.get?.('content-length') || 0);
                const totalBytes = headerLen > 1024 ? headerLen : EXPECTED_BUNDLE_BYTES;
                const reader = resp.body.getReader();
                const decoder = new TextDecoder('utf-8');
                const chunks = [];
                let received = 0;
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) {
                        received += value.byteLength;
                        chunks.push(decoder.decode(value, { stream: true }));
                        if (typeof onProgress === 'function') {
                            const ratio = Math.min(0.98, received / totalBytes);
                            onProgress(ratio, received);
                        }
                    }
                }
                chunks.push(decoder.decode());
                const text = chunks.join('');
                if (!text || text.length < 1000) throw new Error('empty-script');
                return text;
            }
            const text = await resp.text();
            if (!text || text.length < 1000) throw new Error('empty-script');
            return text;
        } finally {
            if (timer !== null) clearTimeout(timer);
        }
    }

    async function resolveLatestCommitRef() {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
        try {
            const resp = await fetch(
                `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits/${DEFAULT_REF}`,
                {
                    headers: { Accept: 'application/vnd.github+json' },
                    ...(controller ? { signal: controller.signal } : {}),
                },
            );
            if (!resp.ok) return DEFAULT_REF;
            const data = await resp.json();
            const sha = typeof data?.sha === 'string' && /^[0-9a-f]{7,40}$/i.test(data.sha) ? data.sha : '';
            return sha || DEFAULT_REF;
        } catch {
            return DEFAULT_REF;
        } finally {
            if (timer !== null) clearTimeout(timer);
        }
    }

    function executeInScriptContext(code) {
        if (typeof document !== 'undefined' && document.head) {
            const blob = new Blob([code], { type: 'application/javascript; charset=utf-8' });
            const blobUrl = URL.createObjectURL(blob);
            return new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = blobUrl;
                script.async = false;
                script.onload = () => {
                    URL.revokeObjectURL(blobUrl);
                    resolve();
                };
                script.onerror = (err) => {
                    URL.revokeObjectURL(blobUrl);
                    reject(err || new Error('script-exec-error'));
                };
                document.head.appendChild(script);
            });
        }
        (0, eval)(code);
        return Promise.resolve();
    }

    async function waitForAcuApi(timeoutMs) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            if (root.AutoCardUpdaterAPI) return true;
            await new Promise((r) => setTimeout(r, 120));
        }
        return Boolean(root.AutoCardUpdaterAPI);
    }

    async function bootstrapLatestShujuku() {
        const customUrl = typeof root.ACU_SHUJUKU_URL === 'string' ? root.ACU_SHUJUKU_URL.trim() : '';
        const candidates = [];
        if (customUrl) {
            candidates.push(customUrl);
        } else {
            setLoaderProgress(10, '正在核验数据库最新版本…');
            const ref = await resolveLatestCommitRef();
            root[LOADER_KEY].ref = ref;
            candidates.push(
                `https://cdn.jsdmirror.com/gh/${REPO_OWNER}/${REPO_NAME}@${ref}/index.js`,
                `https://ghproxy.vip/https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${ref}/index.js`,
                `https://cdn.jsdelivr.net/gh/${REPO_OWNER}/${REPO_NAME}@${ref}/index.js`,
                `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${ref}/index.js`,
            );
            if (ref !== DEFAULT_REF) {
                candidates.push(
                    `https://cdn.jsdmirror.com/gh/${REPO_OWNER}/${REPO_NAME}@${DEFAULT_REF}/index.js`,
                    `https://ghproxy.vip/https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${DEFAULT_REF}/index.js`,
                );
            }
        }

        let lastError = null;
        for (let i = 0; i < candidates.length; i += 1) {
            const url = candidates[i];
            try {
                setLoaderProgress(14, i === 0 ? '正在同步数据库核心…' : `正在切换镜像同步数据库（${i + 1}/${candidates.length}）…`);
                const code = await fetchTextWithTimeout(url, 25000, (ratio, received) => {
                    const mb = (received / (1024 * 1024)).toFixed(1);
                    setLoaderProgress(14 + ratio * 70, `正在同步数据库核心（${mb} MB）…`);
                });
                if (root.__ACU_STAR_DB_III_LOADED__ || root.AutoCardUpdaterAPI) {
                    root[LOADER_KEY] = { loading: false, progress: 100, skipped: true, url };
                    bootUi.finish('db');
                    return;
                }
                setLoaderProgress(88, '正在初始化零层数据库…');
                await executeInScriptContext(code);
                setLoaderProgress(94, '正在挂载数据库接口…');
                await waitForAcuApi(6000);
                root[LOADER_KEY] = { loading: false, loaded: true, progress: 100, stage: '数据库已就绪', url, loadedAt: Date.now() };
                bootUi.finish('db');
                return;
            } catch (err) {
                lastError = err;
            }
        }
        throw lastError || new Error('all-cdn-sources-failed');
    }
})();
