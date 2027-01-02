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
    const state = root[LOADER_KEY] = {
        loading: true,
        progress: 6,
        stage: '正在连接数据库仓库…',
        startedAt: Date.now(),
        ref: DEFAULT_REF,
    };
    bootUi.acquire('db', '正在连接数据库仓库…', 6);

    if (window !== root) {
        const cleanupOnLeave = () => {
            if (root[LOADER_KEY] !== state) return;
            delete root[LOADER_KEY];
            bootUi.finish('db');
        };
        if (document.featurePolicy?.allowsFeature('unload') !== false) window.addEventListener('unload', cleanupOnLeave, { once: true });
        window.addEventListener('pagehide', cleanupOnLeave, { once: true });
    }

    void bootstrapLatestShujuku().catch((error) => {
        if (root[LOADER_KEY] !== state) return;
        const msg = String(error?.message || error || 'unknown');
        state.loading = false;
        state.error = msg;
        state.stage = '龙血玄黄·数据库加载失败，请检查网络后刷新重试';
        bootUi.fail('db', state.stage);
        console.error('[ACU Bound Loader] 最新仓库版数据库加载失败：', error);
    });

    function resolveRootWindow() {
        try {
            if (window.parent && window.parent.document) return window.parent;
        } catch { /* ignore */ }
        return window;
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

    function setLoaderProgress(progress, stage) {
        if (root[LOADER_KEY] !== state) return;
        state.progress = Math.max(state.progress, Math.min(100, Math.round(progress)));
        if (stage) state.stage = stage;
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
                const timer = setTimeout(() => {
                    script.remove();
                    URL.revokeObjectURL(blobUrl);
                    reject(new Error('数据库脚本初始化超时'));
                }, 15000);
                script.onload = () => {
                    clearTimeout(timer);
                    URL.revokeObjectURL(blobUrl);
                    resolve();
                };
                script.onerror = (err) => {
                    clearTimeout(timer);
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
            if (root[LOADER_KEY] !== state) return;
            state.ref = ref;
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
            let code;
            try {
                setLoaderProgress(14, i === 0 ? '正在同步数据库核心…' : `正在切换镜像同步数据库（${i + 1}/${candidates.length}）…`);
                code = await fetchTextWithTimeout(url, 25000, (ratio, received) => {
                    const mb = (received / (1024 * 1024)).toFixed(1);
                    setLoaderProgress(14 + ratio * 70, `正在同步数据库核心（${mb} MB）…`);
                });
            } catch (err) {
                if (root[LOADER_KEY] !== state) return;
                lastError = err;
                continue;
            }
            if (root[LOADER_KEY] !== state) return;
            if (root.__ACU_STAR_DB_III_LOADED__ || root.AutoCardUpdaterAPI) {
                root[LOADER_KEY] = { loading: false, progress: 100, skipped: true, url };
                bootUi.finish('db');
                return;
            }
            setLoaderProgress(88, '正在初始化零层数据库…');
            await executeInScriptContext(code);
            // 脚本已执行，不能再从下一个镜像注入第二份，也不能把接口挂载超时算作成功。
            if (root[LOADER_KEY] !== state) return;
            setLoaderProgress(94, '正在挂载数据库接口…');
            if (!await waitForAcuApi(6000)) throw new Error('数据库接口挂载超时');
            if (root[LOADER_KEY] !== state) return;
            root[LOADER_KEY] = { loading: false, loaded: true, progress: 100, stage: '数据库已就绪', url, loadedAt: Date.now() };
            bootUi.finish('db');
            return;
        }
        throw lastError || new Error('all-cdn-sources-failed');
    }
})();
