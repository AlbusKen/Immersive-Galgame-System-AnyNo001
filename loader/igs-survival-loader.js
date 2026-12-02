// Immersive Galgame System — 生存版独立 Loader（只指向 AlbusKen fork 的 survival/main）
// 禁止覆盖或指向原仓库 Anyno001 的 main/tag；支持本地通过 window.IGS_SURVIVAL_BASE_URL 指向调试地址。
(function () {
    'use strict';

    const REPOSITORY = 'AlbusKen/Immersive-Galgame-System-AnyNo001';
    const DEFAULT_REF = 'survival/main';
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
        if (customBase) return [customBase];
        const ref = typeof root.IGS_SURVIVAL_REF === 'string' && root.IGS_SURVIVAL_REF.trim()
            ? root.IGS_SURVIVAL_REF.trim()
            : DEFAULT_REF;
        const urls = [];
        try {
            const host = String(root.location?.hostname || '');
            if (host === '127.0.0.1' || host === 'localhost') {
                urls.push('http://127.0.0.1:18099');
            }
        } catch { /* ignore */ }
        urls.push(
            `https://cdn.jsdelivr.net/gh/${REPOSITORY}@${ref}/app/dist`,
            `https://fastly.jsdelivr.net/gh/${REPOSITORY}@${ref}/app/dist`,
        );
        return urls;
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

    async function importModuleInRoot(jsUrl) {
        if (root !== window && typeof root.Function === 'function') {
            try {
                const dynamicImport = root.Function('u', 'return import(u);');
                return await dynamicImport(jsUrl);
            } catch { /* fallback to current realm import with explicit { global: root } */ }
        }
        return import(jsUrl);
    }

    async function loadSurvivalRuntime() {
        if (root.IGS && root.IGS.runtimeMode === 'survival') {
            return { ok: true, reused: true };
        }
        const bases = resolveBaseUrls();
        const bundleName = root.IGS_DEBUG === true ? 'igs-survival.bundle.debug.js' : 'igs-survival.bundle.js';
        let lastErr = null;
        for (const base of bases) {
            const cssUrl = `${base}/igs-survival.bundle.css`;
            const jsUrl = `${base}/${bundleName}`;
            try {
                injectCss(cssUrl);
                const prev = doc.getElementById(SCRIPT_ID);
                if (prev) prev.remove();
                const mod = await importModuleInRoot(jsUrl);
                if (!root.IGS && mod && typeof mod.bootstrapSurvivalIGS === 'function') {
                    mod.bootstrapSurvivalIGS({ global: root });
                }
                root[INSTANCE_KEY] = { repository: REPOSITORY, base, loadedAt: Date.now() };
                return { ok: true, base };
            } catch (error) {
                lastErr = error;
                console.warn('[IGS Survival Loader] 尝试地址失败，切换备用源：', base, error);
            }
        }
        throw lastErr || new Error('无法加载 IGS 生存版运行时');
    }
})();
