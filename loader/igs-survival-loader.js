// Immersive Galgame System — 生存版独立 Loader（大陆多镜像自动重试切换 + 本地 window.IGS_SURVIVAL_BASE_URL 覆盖 + 单层风格化进度条直达全屏 IGS）。
(function () {
    'use strict';

    const RUNTIME_REPO = 'AlbusKen/igs-survival-runtime';
    const RUNTIME_REF = '67ec3b0bb969abebbb234b96e89157abd3610fa5';
    const RUNTIME_VERSION = '0.47.0';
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
    const ADOPTED_RUNTIME_KEY = 'igs:survival:adopted-runtime';
    const UPDATE_CARD_ID = 'igs-survival-runtime-update';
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
    let updateController;
    const bootUi = ensureHostBootOverlay(root);
    bindQrButton();
    // 当切离绑定了本脚本的角色卡、酒馆助手销毁脚本 iframe 时，自动卸载生存版悬浮 UI，避免污染其他普通卡。
    if (window !== root) {
        const cleanupOnLeave = () => {
            if (leftPage) return;
            leftPage = true;
            updateController?.abort();
            doc.getElementById(UPDATE_CARD_ID)?.remove();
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
        if (document.featurePolicy?.allowsFeature('unload') !== false) window.addEventListener('unload', cleanupOnLeave, { once: true });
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
        if (win[BOOT_UI_KEY] && win[BOOT_UI_KEY].version >= 5) {
            return win[BOOT_UI_KEY];
        }
        if (win[BOOT_UI_KEY] && typeof win[BOOT_UI_KEY].destroy === 'function') {
            try { win[BOOT_UI_KEY].destroy(); } catch { /* ignore */ }
        }
        const targetDoc = win.document || document;
        const owners = new Set();
        let dismissed = false;
        let currentProgress = 0;
        let currentStage = '正在载入运行环境…';
        let failedMessage = '';
        let promptReload = false;
        let fadeTimer = null;
        let noteTimer = null;
        let frame = null;
        const notes = [
            '随身口粮有限。找到一名同伴，选好扎营地，就能建起据点。',
            '工坊和岗哨需要不同的本领。驻岗前，先看看同伴的擅长项。',
            '别漏掉探索路上的线索。攒够进度，地图上就会出现新的去处。',
            '寒流过境前，备足木材，也别忘了加固围墙。',
            '立绘面板里，七套骨架、五官和六档肤色都能随时调整。',
            '狭路相逢，先试试交涉。就算开战，战后抽卡也有机会收编对方。',
        ];

        const CSS_TEXT = `
#${BOOT_OVERLAY_ID} {
  position: fixed; inset: 0; z-index: 2147483647; overflow: auto; outline: 0;
  background: #090d12;
  color: #ece6da; font-family: 'PingFang SC', 'Microsoft YaHei UI', sans-serif;
  --mono: 'Cascadia Mono', Consolas, monospace; transition: opacity .36s ease;
}
#${BOOT_OVERLAY_ID}[data-closing="1"] { opacity: 0; pointer-events: none; }
#${BOOT_OVERLAY_ID} .igs-boot-sky {
  position: absolute; inset: 0; overflow: hidden; pointer-events: none;
  background: radial-gradient(ellipse 43% 14% at 86% 65%, #d1874759, transparent),
    radial-gradient(ellipse 62% 57% at 74% 43%, #354756, #18232e 54%, transparent 99%);
}
#${BOOT_OVERLAY_ID} .igs-boot-sky::before, #${BOOT_OVERLAY_ID} .igs-boot-sky::after {
  content: ''; position: absolute; inset: -12%;
  background: radial-gradient(ellipse 40% 14% at 65% 55%, #b7d7eb30, transparent),
    radial-gradient(ellipse 28% 19% at 92% 43%, #95b7ce2e, transparent),
    radial-gradient(ellipse 46% 8% at 38% 63%, #819eb926, transparent);
  animation: igs-boot-mist 23s ease-in-out infinite alternate;
}
#${BOOT_OVERLAY_ID} .igs-boot-sky::after {
  background: radial-gradient(ellipse 49% 7% at 78% 66%, #9cc6e322, transparent),
    radial-gradient(ellipse 36% 11% at 32% 60%, #8ba5c322, transparent);
  animation: igs-boot-mist 16s ease-in-out infinite alternate-reverse;
}
@keyframes igs-boot-mist { from { transform: translate(-5%,2%) rotate(-5deg); } to { transform: translate(6%,-2%); } }
#${BOOT_OVERLAY_ID} .igs-boot-sky canvas, #${BOOT_OVERLAY_ID} .igs-boot-ridge { position: absolute; inset: 0; width: 100%; height: 100%; }
#${BOOT_OVERLAY_ID} .igs-boot-dial {
  position: absolute; left: 74%; top: 43%; width: min(48vw,66vh); height: auto;
  transform: translate(-50%,-50%); opacity: .16; color: #e3edf2; font: 13px var(--mono); letter-spacing: .14em;
}
#${BOOT_OVERLAY_ID} .igs-boot-orbit { transform-origin: 0 0; animation: igs-boot-orbit 60s linear infinite; }
@keyframes igs-boot-orbit { to { transform: rotate(360deg); } }
#${BOOT_OVERLAY_ID} .igs-boot-sector {
  position: absolute; right: 6.53vw; top: max(64px,8.15vh); color: #c8d5df99; font: 11px var(--mono); letter-spacing: .16em;
}
#${BOOT_OVERLAY_ID} [data-boot-close] {
  position: absolute; z-index: 1; right: 6.53vw; top: max(8px,8.15vh - 56px);
  display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0; margin: 0;
  appearance: none; border: none; outline: 0; box-shadow: none; background: transparent;
  color: rgba(236,230,218,0.68); font: 13px/1.4 'PingFang SC','Microsoft YaHei UI',sans-serif; letter-spacing: .1em; cursor: pointer;
}
#${BOOT_OVERLAY_ID} [data-boot-close]:is(:hover,:focus-visible) {
  color: #ece6da; filter: drop-shadow(0 0 5px rgba(236,230,218,.24));
}
#${BOOT_OVERLAY_ID} .igs-boot-panel {
  position: relative; display: flex; flex-direction: column; box-sizing: border-box; min-height: 100%;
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
#${BOOT_OVERLAY_ID} .igs-boot-note { display: grid; margin-bottom: 24px; color: #d3d6d6; font-size: 14px; line-height: 1.8; letter-spacing: .07em; }
#${BOOT_OVERLAY_ID} .igs-boot-note span { grid-area: 2 / 1; visibility: hidden; }
#${BOOT_OVERLAY_ID} .igs-boot-note span[data-current] { visibility: visible; }
@media (prefers-reduced-motion: no-preference) {
  #${BOOT_OVERLAY_ID} .igs-boot-note span[data-current]:not([data-first]) { animation: igs-boot-note .65s ease-out; }
}
@keyframes igs-boot-note { from { opacity: 0; } to { opacity: 1; } }
#${BOOT_OVERLAY_ID} .igs-boot-note::before {
  content: 'FIELD NOTE'; display: block; margin-bottom: 10px; color: rgba(236,230,218,.68);
  font: 11px var(--mono); letter-spacing: .24em;
  background: linear-gradient(90deg,rgba(236,230,218,.38),transparent) 102px center / 92px 1px no-repeat;
}
@media (max-width: 660px) {
  #${BOOT_OVERLAY_ID} .igs-boot-dial { left: 62%; top: 46%; width: min(80vw,45vh); }
  #${BOOT_OVERLAY_ID} .igs-boot-sector { font-size: 9px; letter-spacing: .08em; }
  #${BOOT_OVERLAY_ID} .igs-boot-note { font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  #${BOOT_OVERLAY_ID} .igs-boot-sky::before, #${BOOT_OVERLAY_ID} .igs-boot-sky::after, #${BOOT_OVERLAY_ID} .igs-boot-orbit { animation: none; }
}
#${BOOT_OVERLAY_ID} .igs-boot-track { height: 1px; background: rgba(236,230,218,.13); }
#${BOOT_OVERLAY_ID} .igs-boot-fill {
  height: 100%; background: linear-gradient(90deg,rgba(236,230,218,.56),#ece6da);
  box-shadow: 0 0 8px rgba(236,230,218,.38); transition: width .18s ease-out;
}
#${BOOT_OVERLAY_ID} .igs-boot-meta {
  display: flex; justify-content: space-between; align-items: baseline; gap: 16px; margin-top: 16px;
  font-size: 13px; letter-spacing: .1em; color: rgba(236,230,218,.72); overflow-wrap: anywhere;
}
#${BOOT_OVERLAY_ID} .igs-boot-pct { color: #ece6da; font: 14px var(--mono); letter-spacing: .12em; }
#${BOOT_OVERLAY_ID} .igs-boot-actions:not([data-show="1"]) { display: none; }
#${BOOT_OVERLAY_ID} .igs-boot-btn {
  appearance: none; border: none; padding: 6px 0; outline: none; box-shadow: none;
  background: transparent; color: rgba(236,230,218,.8); font: 16px serif; letter-spacing: .14em; cursor: pointer;
}
#${BOOT_OVERLAY_ID} .igs-boot-btn:is(:hover,:focus-visible) { color: #ece6da; text-shadow: 0 0 6px rgba(236,230,218,.38); }
`;

        function stopAtmosphere() {
            if (frame !== null) win.cancelAnimationFrame(frame);
            if (noteTimer !== null) win.clearInterval(noteTimer);
            frame = noteTimer = null;
        }

        function startAtmosphere(el) {
            stopAtmosphere();
            const lines = el.querySelectorAll('.igs-boot-note span');
            let index = 0;
            noteTimer = win.setInterval(() => {
                lines[index].removeAttribute('data-current');
                lines[index].removeAttribute('data-first');
                index = (index + 1) % lines.length;
                lines[index].setAttribute('data-current', '');
            }, 3600);

            const canvas = el.querySelector('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            const still = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            const motes = Array.from({ length: 178 }, (_, i) => ({
                ember: i < 23, x: Math.random(), y: Math.random(), size: .6 + Math.random() ** 2 * 1.55,
            }));
            let last = 0;
            function draw(now) {
                const dt = Math.min(60, now - last) / 1000;
                last = now;
                const w = win.innerWidth, h = win.innerHeight;
                const scale = Math.min(win.devicePixelRatio || 1, 2);
                if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
                    canvas.width = Math.round(w * scale);
                    canvas.height = Math.round(h * scale);
                }
                ctx.setTransform(scale, 0, 0, scale, 0, 0);
                ctx.clearRect(0, 0, w, h);
                for (const p of motes) {
                    const speed = p.size * dt;
                    p.x = (p.x + 1 - speed * (14 + 7 * Math.sin(now / 1700 + p.y * 8)) / w) % 1;
                    p.y = (p.y + 1 + speed * (p.ember ? -36 : 24) / h) % 1;
                    ctx.fillStyle = p.ember ? '#ffad58' : '#d6ecff';
                    ctx.globalAlpha = (.42 + .14 * Math.sin(now / 670 + p.x * 130) + (p.ember ? .38 : 0)) * Math.sin(Math.PI * p.y);
                    const x = p.x * w, y = (p.ember ? .43 + .52 * p.y : p.y) * h;
                    ctx.beginPath();
                    ctx.ellipse(x, y, p.size * .78, p.size * (p.ember ? 1.6 : 1), -.65, 0, Math.PI * 2);
                    ctx.fill();
                    if (p.ember) {
                        ctx.globalAlpha *= .11;
                        ctx.beginPath();
                        ctx.arc(x, y, p.size * 4, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                if (!still) frame = win.requestAnimationFrame(draw);
            }
            draw(0);
        }

        function onKeydown(event) {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            api.dismiss();
        }

        function reloadPage() {
            try { win.location.reload(); } catch { /* ignore */ }
        }

        function ensureMounted() {
            if (!targetDoc || (!targetDoc.body && !targetDoc.documentElement)) return null;
            if (fadeTimer !== null) {
                win.clearTimeout(fadeTimer);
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
                el.tabIndex = -1;
                el.setAttribute('role', 'status');
                el.setAttribute('aria-live', 'polite');
                el.innerHTML = `
<div class="igs-boot-sky" aria-hidden="true">
  <svg class="igs-boot-dial" viewBox="-300 -300 600 600" fill="none" stroke="currentColor" focusable="false">
    <g class="igs-boot-orbit">
      <circle r="258" pathLength="360" stroke-dasharray="66 3 12 9"/>
      <circle r="250" pathLength="360" stroke-dasharray=".23 1.77" stroke-width="6"/>
      <circle r="246" pathLength="360" stroke-dasharray=".36 9.64" stroke-width="14"/>
      <circle r="267" pathLength="360" stroke-dasharray="23 157" stroke-width="3"/>
    </g>
    <circle r="217" pathLength="360" stroke-dasharray="76 14" stroke-dashoffset="-7"/>
    <circle r="149" stroke-dasharray="2 6"/>
    <circle r="66" pathLength="360" stroke-dasharray="65 25" stroke-dashoffset="-12.5"/>
    <path d="M-275 0H-24M24 0H275M0-275V-24M0 24V275M-155-155L155 155M155-155L-155 155" opacity=".62"/>
    <path d="M-225 0h34M225 0h-34M0-225v34M0 225v-34" stroke-width="2"/>
    <g transform="rotate(23)">
      <path d="M0-186 18 0 0 134-18 0Z M-108 0 0-13 108 0 0 13Z"/>
      <path d="M0-186 18 0 0-13ZM0 134-18 0 0 13Z" fill="currentColor"/>
    </g>
    <circle r="5" fill="currentColor"/>
    <g stroke="none" fill="currentColor" text-anchor="middle">
      <text y="-282">N</text><text x="288" y="5">E</text><text y="293">S</text><text x="-288" y="5">W</text>
      <text x="12" y="-187" text-anchor="start">000°</text><text x="190" y="-12">090°</text>
      <text x="-12" y="197" text-anchor="end">180°</text><text x="-190" y="-12">270°</text>
      <path d="M0-253 6-227H-6Z"/>
    </g>
  </svg>
  <svg class="igs-boot-ridge" viewBox="0 0 1440 810" preserveAspectRatio="none" focusable="false">
    <path fill="#0b131d" opacity=".3" d="M0 432 254 492 355 479 494 536 640 498 666 505 751 484 829 501 850 497 949 532 981 527 1057 549 1214 516 1243 520 1354 482 1440 466V810H0Z"/>
    <path fill="#0a1119" opacity=".52" d="M0 457 287 505 327 503 519 560 583 545 726 521 770 528 851 524 1020 566 1130 552 1220 556 1262 538 1293 544 1440 506V810H0Z"/>
    <g stroke="#10171f" stroke-width="2" fill="none" opacity=".78">
      <path d="M1226 579 1235 474 1244 579M1218 503H1252M1225 490H1245M1230 510 1241 540 1227 568M1240 510 1229 540 1243 568M1360 556 1367 515M1352 523 1378 528"/>
      <path stroke-width="1" d="M1218 503Q1300 547 1352 523M1252 503Q1312 544 1378 528Q1411 539 1440 532M1225 490 1198 579M1245 490 1270 575"/>
    </g>
    <path fill="#090d12" opacity=".82" d="M0 488 199 507 232 505 377 552 455 548 572 573 714 568 754 585 891 572 993 595 1079 584 1107 585 1227 568 1288 570 1370 541 1399 546 1440 529V810H0Z"/>
  </svg>
  <canvas></canvas>
  <div class="igs-boot-sector">SECTOR 07 // 41.8°N · COLD NIGHT</div>
</div>
<div class="igs-boot-panel">
  <button type="button" data-boot-close aria-label="退出遮罩，返回酒馆" title="退出遮罩，返回酒馆 (Esc)">
    返回酒馆
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 4L16 16M16 4L4 16"/></svg>
  </button>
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
    <div class="igs-boot-note" aria-live="off">
      ${notes.map((line, i) => `<span${i ? '' : ' data-current data-first'}>${line}</span>`).join('')}
    </div>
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
                const close = el.querySelector('[data-boot-close]');
                close.addEventListener('click', api.dismiss);
                el.querySelector('[data-boot-reload]').addEventListener('click', reloadPage);
                win.addEventListener('keydown', onKeydown, true);
                (targetDoc.body || targetDoc.documentElement).appendChild(el);
                el.focus({ preventScroll: true });
                startAtmosphere(el);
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

        function unmount() {
            owners.clear();
            stopAtmosphere();
            if (fadeTimer !== null) { win.clearTimeout(fadeTimer); fadeTimer = null; }
            win.removeEventListener('keydown', onKeydown, true);
            if (win[BOOT_UI_KEY] !== api) return;
            const el = targetDoc.getElementById(BOOT_OVERLAY_ID);
            el?.querySelector('[data-boot-close]')?.removeEventListener('click', api.dismiss);
            el?.querySelector('[data-boot-reload]')?.removeEventListener('click', reloadPage);
            el?.remove();
            targetDoc.getElementById(BOOT_STYLE_ID)?.remove();
        }

        const api = {
            version: 5,
            isDismissed: () => dismissed,
            dismiss() {
                if (dismissed) return;
                dismissed = true;
                unmount();
                win.dispatchEvent(new win.Event('igs-survival-boot-dismiss'));
            },
            acquire(owner, stage, progress) {
                if (dismissed) return;
                api.update(owner, { progress, stage });
            },
            update(owner, { progress, stage, needsReload } = {}) {
                if (dismissed) return;
                if (owner) owners.add(owner);
                // IGS 在场独占进度与刷新指引，数据库和 #0 只持有各自的挂载权。
                if (failedMessage || (owners.has('igs') && owner !== 'igs')) return;
                if (typeof stage === 'string' && stage) currentStage = stage;
                if (Number.isFinite(progress)) currentProgress = Math.max(currentProgress, Math.min(100, progress));
                if (typeof needsReload === 'boolean') promptReload = needsReload;
                render();
            },
            fail(owner, message) {
                if (dismissed) return;
                if (owner) owners.delete(owner);
                failedMessage = message || '加载失败，请刷新重试';
                render();
            },
            finish(owner) {
                if (dismissed) return;
                if (owner) owners.delete(owner);
                if (owners.size > 0 || failedMessage || promptReload) return;
                currentProgress = 100;
                currentStage = '正在进入灰烬纪元…';
                promptReload = false;
                render();
                fadeTimer = win.setTimeout(() => {
                    const el = targetDoc.getElementById(BOOT_OVERLAY_ID);
                    if (el) el.dataset.closing = '1';
                    fadeTimer = win.setTimeout(() => {
                        api.destroy();
                    }, 360);
                }, 180);
            },
            destroy() {
                dismissed = true;
                unmount();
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
            if (Number.isFinite(progress)) {
                root[INSTANCE_KEY].progress = Math.max(root[INSTANCE_KEY].progress || 0, Math.min(100, Math.round(progress)));
            }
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

    function isRuntimePointer(value, source) {
        return typeof value?.version === 'string' && /^\d+\.\d+\.\d+$/.test(value.version)
            && typeof value.ref === 'string' && /^[a-f0-9]{40}$/.test(value.ref)
            && (source === 'storage'
                ? Object.keys(value).length === 2
                : typeof value.notes === 'string' && [...value.notes].length <= 120 && typeof value.reimport === 'boolean');
    }

    function isNewerVersion(version, current) {
        const next = version.split('.').map(BigInt);
        const prev = current.split('.').map(BigInt);
        for (let i = 0; i < next.length; i++) {
            if (next[i] !== prev[i]) return next[i] > prev[i];
        }
        return false;
    }

    function saveRuntime({ version, ref }) {
        try {
            root.localStorage.setItem(ADOPTED_RUNTIME_KEY, JSON.stringify({ version, ref }));
            return true;
        } catch {
            return false;
        }
    }

    function selectRuntime() {
        try {
            const saved = JSON.parse(root.localStorage.getItem(ADOPTED_RUNTIME_KEY));
            if (isRuntimePointer(saved, 'storage') && isNewerVersion(saved.version, RUNTIME_VERSION)) return saved;
        } catch { /* 存储不可用或记录损坏，不影响卡内版本启动。 */ }
        const bundled = { version: RUNTIME_VERSION, ref: RUNTIME_REF };
        saveRuntime(bundled);
        return bundled;
    }

    async function checkRuntimeUpdate(currentVersion) {
        const path = `latest.json?t=${Date.now()}`;
        const urls = [
            `${RAW_PROXY_PREFIXES[0]}https://raw.githubusercontent.com/${RUNTIME_REPO}/main/${path}`,
            `https://cdn.jsdelivr.net/gh/${RUNTIME_REPO}@main/${path}`,
        ];
        try {
            updateController = new root.AbortController();
            const { signal } = updateController;
            const requests = urls.map(async url => {
                const response = await root.fetch(url, { credentials: 'omit', signal });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const pointer = await response.json();
                if (!isRuntimePointer(pointer, 'latest')) throw new Error('无效的版本指针');
                return pointer;
            });
            const latest = await withTimeout(Promise.any(requests), 3000, 'latest.json');
            if (!leftPage && isNewerVersion(latest.version, currentVersion)) showRuntimeUpdate(latest);
        } catch { /* 后台检查失败时静默，不改变本次启动版本。 */ }
        finally { updateController?.abort(); }
    }

    function showRuntimeUpdate(latest) {
        if (doc.getElementById(UPDATE_CARD_ID)) return;
        const card = doc.createElement('aside');
        card.id = UPDATE_CARD_ID;
        card.setAttribute('aria-live', 'polite');
        card.innerHTML = `<style>
#${UPDATE_CARD_ID} {
  position: fixed; z-index: 2147483646; right: max(16px, 3vw); top: max(84px, 10vh);
  box-sizing: border-box; width: min(320px, 100vw - 32px); padding: 16px 18px 6px;
  border: none; border-radius: 6px; background: rgba(12,13,16,.72); backdrop-filter: blur(18px);
  box-shadow: 0 8px 28px rgba(0,0,0,.18); color: #eceae4; pointer-events: none;
  font: 14px/1.65 'PingFang SC','Microsoft YaHei UI',sans-serif; letter-spacing: .04em;
  overflow-wrap: anywhere; text-wrap: balance; text-align: left;
}
#${UPDATE_CARD_ID} div { display: flex; justify-content: flex-end; gap: 16px; margin-top: 4px; }
#${UPDATE_CARD_ID} button {
  appearance: none; background: transparent; border: none; box-shadow: none; outline: 0;
  padding: 0; min-width: 44px; min-height: 44px; color: inherit; font: inherit; letter-spacing: .1em;
  cursor: pointer; pointer-events: auto;
}
#${UPDATE_CARD_ID} button + button { color: rgba(236,234,228,.64); }
#${UPDATE_CARD_ID} button:is(:hover,:focus-visible) { color: #eceae4; text-shadow: 0 0 6px rgba(236,234,228,.38); }
@media (max-width: 640px) {
  #${UPDATE_CARD_ID} {
    top: auto; bottom: max(16px, env(safe-area-inset-bottom)); width: min(216px, 46vw);
    padding: 12px 14px 4px; font-size: 13px;
  }
}
</style><span></span><div></div>`;
        const message = card.querySelector('span');
        message.textContent = latest.reimport
            ? `${latest.version} 改动了角色卡内容，请重新导入角色卡`
            : `发现新版本 ${latest.version} · ${latest.notes}`;
        function addButton(label, onClick) {
            const button = doc.createElement('button');
            button.type = 'button';
            button.textContent = label;
            button.addEventListener('click', onClick);
            card.querySelector('div').appendChild(button);
        }
        if (!latest.reimport) {
            addButton('更新', () => {
                if (saveRuntime(latest)) root.location.reload();
                else message.textContent = '无法保存版本，请允许本地存储后重试';
            });
        }
        addButton(latest.reimport ? '知道了' : '稍后', () => card.remove());
        doc.body.appendChild(card);
    }

    function buildCandidateSources(ref, customBase) {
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
            base: `https://${host}/gh/${RUNTIME_REPO}@${ref}`,
        }));
        const rawBase = `https://raw.githubusercontent.com/${RUNTIME_REPO}/${ref}`;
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

    // 独立卡脚本不能 import app；与 db-plugin-guard.js 的 isDatabaseHelperScript 保持一致。
    function databaseScripts(trees) {
        return (trees || []).flatMap(node => node?.type === 'folder' ? node.scripts : [node])
            .filter(s => s?.type === 'script' && (String(s.id || '').trim() === BOUND_DB_SCRIPT_ID
                || /龙血玄黄|奶[·・.\s]*数据库|AutoCardUpdater|ACU[\s_-]*Star[\s_-]*Database|shujuku/i.test(s.name)));
    }

    async function tryEnableBoundDatabaseScript() {
        const th = root.TavernHelper || (typeof TavernHelper !== 'undefined' ? TavernHelper : null);
        if (typeof th?.updateScriptTreesWith !== 'function') throw new Error('酒馆助手不可用');
        const select = scripts => scripts.find(s => s.id === BOUND_DB_SCRIPT_ID)
            || scripts.find(s => s.name === '龙血玄黄·数据库（绑定最新仓库版）') || scripts[0];
        const update = (type, change) => withTimeout(th.updateScriptTreesWith(trees => {
            change(databaseScripts(trees));
            return trees;
        }, { type }), 8000, '更新数据库脚本');

        if (typeof th.getScriptTrees === 'function') {
            const target = select(databaseScripts(th.getScriptTrees({ type: 'character' })));
            if (!target) throw new Error('未找到随卡数据库脚本');
            const isOld = s => s.enabled && s.id !== target.id;
            for (const type of ['global', 'preset']) {
                if (!databaseScripts(th.getScriptTrees({ type })).some(isOld)) continue;
                await update(type, scripts => {
                    for (const s of scripts) if (isOld(s)) s.enabled = false;
                });
                if (leftPage || root.AutoCardUpdaterAPI || root[DB_LOADER_KEY]?.loading) return;
            }
        }

        // 酒馆助手按启用列表挂载 iframe；重复写 true 不会重建已启用但未运行的脚本。
        let restartId;
        await update('character', scripts => {
            const target = select(scripts);
            if (!target) throw new Error('未找到随卡数据库脚本');
            if (target.enabled && !root.__ACU_STAR_DB_III_LOADED__) restartId = target.id;
            for (const s of scripts) s.enabled = s === target && !restartId;
        });
        if (restartId && !leftPage) await update('character', scripts => {
            const target = scripts.find(s => s.id === restartId);
            if (!target) throw new Error('未找到随卡数据库脚本');
            target.enabled = true;
        });
    }

    function stopDatabaseWait(message) {
        if (!leftPage) {
            root[INSTANCE_KEY].loading = false;
            setIgsLoaderProgress(57, message, true);
        }
        return false;
    }

    async function waitForDatabaseBeforeBootstrap() {
        if (root.AutoCardUpdaterAPI) return true;
        const startAt = Date.now();
        let enabledAt = null;
        let lastStage;
        let lastProgressAt = startAt;

        while (!leftPage) {
            if (root.AutoCardUpdaterAPI) return true;
            const boundState = root[DB_LOADER_KEY];
            const elapsed = Date.now() - startAt;
            if (boundState?.error) return stopDatabaseWait('龙血玄黄·数据库加载失败，请检查网络后刷新重试');
            if (boundState?.loading) {
                if (lastStage !== boundState.stage) {
                    lastStage = boundState.stage;
                    lastProgressAt = Date.now();
                }
                // 单镜像下载限时 25s，最多六个镜像；残留 loading 或挂载无响应也要退出。
                if (Date.now() - lastProgressAt >= 30000 || elapsed >= 195000) {
                    return stopDatabaseWait('随卡数据库加载超时，请检查网络后刷新页面');
                }
                const dbPct = Number.isFinite(boundState.progress) ? boundState.progress : 35;
                setIgsLoaderProgress(42 + 0.16 * dbPct, boundState.stage || '正在同步数据库核心…', false);
            } else if (enabledAt !== null) {
                if (Date.now() - enabledAt >= 8000) return stopDatabaseWait('已启用随卡数据库，请刷新页面');
            } else if (elapsed >= AUTO_ENABLE_BOUND_DB_AFTER_MS) {
                try {
                    await tryEnableBoundDatabaseScript();
                } catch (error) {
                    if (root.AutoCardUpdaterAPI) return true;
                    return stopDatabaseWait(`启用随卡数据库失败：${error?.message || error}，请刷新页面`);
                }
                enabledAt = Date.now();
                setIgsLoaderProgress(52, '已启用随卡数据库，正在载入…', false);
                continue;
            } else {
                const eased = 1 - Math.exp(-elapsed / 4500);
                setIgsLoaderProgress(42 + eased * 15, '正在等待龙血玄黄·数据库就绪…', false);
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
        if (leftPage || bootUi.isDismissed?.()) return false;
        const started = view?.ok && (view.preview?.started || view.preview?.protagonist || view.campUnlocked);
        if (!started && igs.openWelcome) {
            await igs.openWelcome();
        } else {
            await igs.openLatestAvailable(view?.campUnlocked ? 'embedded' : 'web', { skipTitle: true });
            if (!leftPage && !bootUi.isDismissed?.() && view?.campUnlocked) await igs.openCampMain();
        }

        const paintDeadline = Date.now() + 1800;
        while (!leftPage && !bootUi.isDismissed?.() && Date.now() < paintDeadline) {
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

        const customBase = typeof root.IGS_SURVIVAL_BASE_URL === 'string'
            ? root.IGS_SURVIVAL_BASE_URL.trim().replace(/\/+$/, '') : '';
        const selected = customBase ? null : selectRuntime();
        const candidates = buildCandidateSources(selected?.ref, customBase);
        const bundleName = root.IGS_DEBUG === true ? 'igs-survival.bundle.debug.js' : 'igs-survival.bundle.js';
        const cssCandidates = candidates.filter((c) => c.mode === 'direct').map((c) => `${c.base}/igs-survival.bundle.css`);
        // 生产 bundle 默认在 import 时自启动；宿主接管时须等零层挂载后再显式启动。
        const previousAutoBoot = root.IGS_AUTO_BOOTSTRAP;
        root.IGS_AUTO_BOOTSTRAP = false;
        let runtime;
        try {
            const loading = Promise.all([loadRuntimeModule(candidates, bundleName), loadRuntimeCss(cssCandidates)]);
            if (selected) void checkRuntimeUpdate(selected.version);
            [runtime] = await loading;
        } finally {
            if (previousAutoBoot === undefined) delete root.IGS_AUTO_BOOTSTRAP;
            else root.IGS_AUTO_BOOTSTRAP = previousAutoBoot;
        }
        if (leftPage) return;
        const { mod, candidate, attemptIndex } = runtime;
        setIgsLoaderProgress(42, '正在等待零层数据库就绪…');
        if (!await waitForDatabaseBeforeBootstrap() || leftPage) return;
        setIgsLoaderProgress(58, '正在校验数据库组件版本', false);
        if (!root.IGS) mod.bootstrapSurvivalIGS({
            global: root,
            // 切聊后的延迟快照也不能在玩家退出遮罩后自动打开读档界面。
            get autoEnterSurvivalUi() { return !root[BOOT_UI_KEY]?.isDismissed?.(); },
        });
        const prepare = () => root.IGS.prepareBootReadiness({
            maxDurationMs: 15000,
            onProgress: ({ pct, stage }) => setIgsLoaderProgress(58 + pct * 0.37, stage),
        });
        let res = await prepare();
        if (res?.cancelled && !leftPage && root.IGS && !root.IGS.getState?.()?.destroyed) {
            res = await prepare();
        }
        if (leftPage) return;
        if (res?.cancelled) {
            bootUi.dismiss();
            root[INSTANCE_KEY].loading = false;
            return res;
        }
        if (res?.needsReload) {
            setIgsLoaderProgress(100, res.message, true);
            return res;
        }
        if (!res?.ok) {
            setIgsLoaderProgress(undefined, res?.message || '启动准备未完成，请刷新页面重试', true);
            return res;
        }
        if (!bootUi.isDismissed?.()) {
            setIgsLoaderProgress(95, '正在进入灰烬纪元…');
            const visible = await enterFullscreenIgsDirect();
            if (leftPage) return;
            if (!visible && !bootUi.isDismissed?.()) throw new Error('未能打开求生舞台');
        }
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
