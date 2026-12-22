// 中国大陆优先多镜像池与自动重试切换工具（供生存版运行时、背景缓存、数据库守卫及资源错误兜底共用）。

export const MAINLAND_JSD_MIRROR_HOSTS = Object.freeze([
    'cdn.jsdmirror.com',
    'jsd.onmicrosoft.cn',
    'fastly.jsdelivr.net',
    'gcore.jsdelivr.net',
    'testingcf.jsdelivr.net',
    'quantil.jsdelivr.net',
    'cdn.jsdelivr.net',
]);

export const MAINLAND_GH_PROXY_PREFIXES = Object.freeze([
    'https://ghproxy.vip/',
    'https://gh.dpik.top/',
    'https://gh.qninq.cn/',
    'https://gh.nxnow.top/',
    'https://gh.catmak.name/',
    'https://gh-proxy.com/',
    'https://edgeone.gh-proxy.com/',
]);

export const MIRROR_CACHE_KEY = 'igs:survival:last-good-mirror';
const JSD_HOST_SET = new Set(MAINLAND_JSD_MIRROR_HOSTS);

export function getPreferredMirrorHost(globalObj = globalThis) {
    try {
        const mem = String(globalObj?.__IGS_SURVIVAL_MIRROR_HOST__ || '').trim().toLowerCase();
        if (mem && JSD_HOST_SET.has(mem)) return mem;
    } catch { /* ignore */ }
    try {
        const stored = String(globalObj?.localStorage?.getItem?.(MIRROR_CACHE_KEY) || '').trim().toLowerCase();
        if (stored && JSD_HOST_SET.has(stored)) return stored;
    } catch { /* ignore */ }
    return MAINLAND_JSD_MIRROR_HOSTS[0];
}

export function rememberWorkingMirrorHost(urlOrHost, globalObj = globalThis) {
    let host = String(urlOrHost || '').trim().toLowerCase();
    if (!host) return '';
    if (host.includes('://')) {
        try {
            host = new URL(host).hostname.toLowerCase();
        } catch {
            return '';
        }
    }
    if (!JSD_HOST_SET.has(host)) return '';
    try {
        if (globalObj && typeof globalObj === 'object') {
            globalObj.__IGS_SURVIVAL_MIRROR_HOST__ = host;
        }
    } catch { /* ignore */ }
    try {
        globalObj?.localStorage?.setItem?.(MIRROR_CACHE_KEY, host);
    } catch { /* ignore */ }
    return host;
}

export function buildJsDelivrMirrorUrls(rawUrl, { preferredHost = '' } = {}) {
    const clean = String(rawUrl || '').trim();
    if (!clean) return [];
    let parsed;
    try {
        parsed = new URL(clean);
    } catch {
        return [clean];
    }
    const curHost = parsed.hostname.toLowerCase();
    if (!JSD_HOST_SET.has(curHost)) return [clean];

    const orderedHosts = [];
    const pref = String(preferredHost || '').trim().toLowerCase();
    if (pref && JSD_HOST_SET.has(pref)) orderedHosts.push(pref);
    if (!orderedHosts.includes(curHost)) orderedHosts.push(curHost);
    for (const host of MAINLAND_JSD_MIRROR_HOSTS) {
        if (!orderedHosts.includes(host)) orderedHosts.push(host);
    }
    return orderedHosts.map((host) => {
        const next = new URL(parsed.href);
        next.hostname = host;
        return next.href;
    });
}

export function stripGithubProxyPrefix(url) {
    const clean = String(url || '').trim();
    if (!clean) return '';
    for (const prefix of MAINLAND_GH_PROXY_PREFIXES) {
        if (clean.startsWith(prefix)) {
            return clean.slice(prefix.length);
        }
    }
    return clean;
}

export function buildGithubRepoMirrorUrls(repoUrl) {
    const clean = String(repoUrl || '').trim();
    if (!clean) return [];
    const upstream = stripGithubProxyPrefix(clean);
    const urls = [];
    const pushUnique = (u) => {
        if (u && !urls.includes(u)) urls.push(u);
    };
    if (/^https:\/\/github\.com\//i.test(upstream)) {
        if (clean !== upstream) pushUnique(clean);
        for (const prefix of MAINLAND_GH_PROXY_PREFIXES) {
            pushUnique(`${prefix}${upstream}`);
        }
        pushUnique(upstream);
        return urls;
    }
    pushUnique(clean);
    return urls;
}

export function installRuntimeAssetMirrorFallback(doc, globalObj = globalThis) {
    if (!doc || typeof doc.addEventListener !== 'function') return () => {};
    const onError = (event) => {
        const target = event?.target;
        if (!target || typeof target.getAttribute !== 'function') return;
        const tag = String(target.tagName || '').toUpperCase();
        const attr = tag === 'IMG' ? 'src' : (tag === 'LINK' ? 'href' : '');
        if (!attr) return;
        const curUrl = target.getAttribute(attr) || target[attr] || '';
        if (!curUrl || curUrl.startsWith('data:') || curUrl.startsWith('blob:')) return;

        const origUrl = target.getAttribute('data-igs-mirror-orig') || curUrl;
        const candidates = buildJsDelivrMirrorUrls(origUrl, { preferredHost: getPreferredMirrorHost(globalObj) });
        if (candidates.length <= 1) return;

        if (!target.getAttribute('data-igs-mirror-orig')) {
            target.setAttribute('data-igs-mirror-orig', origUrl);
        }
        const curIdx = candidates.indexOf(curUrl);
        const triedIdx = Number(target.getAttribute('data-igs-mirror-idx'));
        const nextIdx = Math.max(curIdx + 1, Number.isFinite(triedIdx) ? triedIdx + 1 : 1);
        if (nextIdx >= candidates.length) return;

        target.setAttribute('data-igs-mirror-idx', String(nextIdx));
        target.setAttribute(attr, candidates[nextIdx]);
    };
    doc.addEventListener('error', onError, true);
    return () => {
        try { doc.removeEventListener('error', onError, true); } catch { /* ignore */ }
    };
}
