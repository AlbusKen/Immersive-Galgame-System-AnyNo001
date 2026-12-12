// Immersive Galgame System — 生存版独立 Loader，支持通过 window.IGS_SURVIVAL_BASE_URL 指向本地调试地址。
(function () {
    'use strict';

    const RUNTIME_BASE = 'https://cdn.jsdmirror.com/gh/AlbusKen/igs-survival-runtime@450fca1d7c9b2416340c7136a0e7fcf8701cce99';
    const INSTANCE_KEY = '__IGS_SURVIVAL_LOADER__';
    const CSS_ID = 'igs-survival-loader-css';
    const SCRIPT_ID = 'igs-survival-loader-js';
    const QR_BUTTON_NAME = '末日求生';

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
        console.error('[IGS Survival Loader] 启动失败：', error);
        root.toastr.error('IGS 生存版加载失败，请检查网络后刷新页面');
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

    function resolveBaseUrls() {
        const customBase = typeof root.IGS_SURVIVAL_BASE_URL === 'string' && root.IGS_SURVIVAL_BASE_URL.trim()
            ? root.IGS_SURVIVAL_BASE_URL.trim().replace(/\/+$/, '')
            : '';
        return customBase || RUNTIME_BASE;
    }

    function injectCss(url) {
        let link = doc.getElementById(CSS_ID);
        if (!link) {
            link = doc.createElement('link');
            link.id = CSS_ID;
            link.rel = 'stylesheet';
            doc.head.appendChild(link);
        }
        link.href = url;
    }

    function importModuleInRoot(jsUrl) {
        if (root === window) return import(jsUrl);
        const dynamicImport = root.Function('u', 'return import(u);');
        return dynamicImport(jsUrl);
    }

    async function loadSurvivalRuntime() {
        if (root.IGS && root.IGS.runtimeMode === 'survival') {
            return { ok: true, reused: true };
        }
        const base = resolveBaseUrls();
        const bundleName = root.IGS_DEBUG === true ? 'igs-survival.bundle.debug.js' : 'igs-survival.bundle.js';
        const cssUrl = `${base}/igs-survival.bundle.css`;
        const jsUrl = `${base}/${bundleName}`;
        injectCss(cssUrl);
        const prev = doc.getElementById(SCRIPT_ID);
        if (prev) prev.remove();
        const mod = await importModuleInRoot(jsUrl);
        if (!root.IGS && mod && typeof mod.bootstrapSurvivalIGS === 'function') {
            mod.bootstrapSurvivalIGS({ global: root });
        }
        root[INSTANCE_KEY] = { base, loadedAt: Date.now() };
        return { ok: true, base };
    }
})();
