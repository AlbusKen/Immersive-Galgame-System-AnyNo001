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
        if (win[BOOT_UI_KEY] && win[BOOT_UI_KEY].version === 2) {
            return win[BOOT_UI_KEY];
        }
        if (win[BOOT_UI_KEY] && typeof win[BOOT_UI_KEY].destroy === 'function') {
            try { win[BOOT_UI_KEY].destroy(); } catch { /* ignore */ }
        }
        const doc = win.document || document;
        const owners = new Set();
        let currentProgress = 0;
        let currentStage = '正在载入必要数据…';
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
            if (!doc || (!doc.body && !doc.documentElement)) return null;
            if (fadeTimer) {
                clearTimeout(fadeTimer);
                fadeTimer = null;
            }
            if (!doc.getElementById(BOOT_STYLE_ID)) {
                const style = doc.createElement('style');
                style.id = BOOT_STYLE_ID;
                style.textContent = CSS_TEXT;
                (doc.head || doc.documentElement).appendChild(style);
            }
            let el = doc.getElementById(BOOT_OVERLAY_ID);
            if (!el) {
                el = doc.createElement('div');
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
                (doc.body || doc.documentElement).appendChild(el);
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
                    const el = doc.getElementById(BOOT_OVERLAY_ID);
                    if (el) el.dataset.closing = '1';
                    fadeTimer = setTimeout(() => {
                        api.destroy();
                    }, 360);
                }, 180);
            },
            destroy() {
                owners.clear();
                if (fadeTimer) { clearTimeout(fadeTimer); fadeTimer = null; }
                try { doc.getElementById(BOOT_OVERLAY_ID)?.remove(); } catch { /* ignore */ }
                try { doc.getElementById(BOOT_STYLE_ID)?.remove(); } catch { /* ignore */ }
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
