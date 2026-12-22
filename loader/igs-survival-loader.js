// Immersive Galgame System — 生存版独立 Loader（大陆多镜像自动重试切换 + 本地 window.IGS_SURVIVAL_BASE_URL 覆盖）。
(function () {
    'use strict';

    const RUNTIME_REPO = 'AlbusKen/igs-survival-runtime';
    const RUNTIME_REF = '6f8056ee291b625e7d2dbafa52958ef6b5397ab1';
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
    const MIRROR_CACHE_KEY = 'igs:survival:last-good-mirror';
    const CSS_ID = 'igs-survival-loader-css';
    const SCRIPT_ID = 'igs-survival-loader-js';
    const QR_BUTTON_NAME = '末日求生';
    const ATTEMPT_TIMEOUT_MS = 15000;

    const root = resolveRootWindow();
    const doc = getRootDocument();
    if (!doc) {
        console.warn('[IGS Survival Loader] 未找到可访问的文档。');
        return;
    }

    bindQrButton();
    // 当切离绑定了本脚本的角色卡、酒馆助手销毁脚本 iframe 时，自动卸载生存版悬浮 UI，避免污染其他普通卡。
    if (window !== root) {
        const cleanupOnLeave = () => {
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
        console.error('[IGS Survival Loader] 全部镜像加载失败：', error);
        try {
            root.toastr?.error?.('IGS 生存版所有大陆镜像均加载失败，请检查网络后刷新页面');
        } catch { /* ignore */ }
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

    async function loadSurvivalRuntime() {
        if (root.IGS && root.IGS.runtimeMode === 'survival') {
            return { ok: true, reused: true };
        }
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
                const mod = await loadModuleFromCandidate(candidate, bundleName);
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
                if (!root.IGS && mod && typeof mod.bootstrapSurvivalIGS === 'function') {
                    mod.bootstrapSurvivalIGS({ global: root });
                }
                root[INSTANCE_KEY] = {
                    base: candidate.base,
                    host: candidate.host || '',
                    mode: candidate.mode,
                    attemptIndex: i,
                    loadedAt: Date.now(),
                };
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
