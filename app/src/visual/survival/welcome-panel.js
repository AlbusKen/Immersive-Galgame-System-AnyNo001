// 独立游戏质感开局欢迎舞台（参考 The Long Dark / Frostpunk / This War of Mine 主菜单架构）：
// 全幅无边框动态视差场景 + 寒灰飘雪与微光余烬粒子画布 + 象牙白纯字菜单；
// 启动时自动校验酒馆数据库插件版本（不足/缺失时拉取仓库最新版并停用旧版、遮罩提示「正在加载必要数据」与刷新），
// 并内置数据库 API 预设配置引导（打开数据库面板时自动让位 z-index，关闭后无缝返回）。

import { SURVIVAL_BG_ASSETS } from '../../survival/survival-bg-catalog.js';
import {
    BOUND_DB_PLUGIN_REPO_URL,
    REQUIRED_DB_PLUGIN_VERSION,
    ensureLatestDatabasePlugin,
    inspectDatabaseApiPresetStatus,
    openDatabaseApiPresetSettings,
    probeDatabaseApiConnectivity,
} from '../../survival/db-plugin-guard.js';
import {
    getCorePreloadCampAssetUrls,
    getWelcomeHeroUrl,
    shelterCrestImg,
} from './camp-panel-icons.js';
import { preloadSurvivalCoreAssets } from '../../survival/asset-preloader.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';

export const WELCOME_ROOT_ID = 'igs-survival-welcome';
export const WELCOME_STYLE_ID = 'igs-survival-welcome-style';
const API_PRESET_CONFIRMED_KEY = 'igs.survival.welcome.dbApiConfirmed.v1';

const WELCOME_SLIDE_INTERVAL_MS = 6800;
const WELCOME_SLIDES = Object.freeze([
    { url: SURVIVAL_BG_ASSETS.cold_night_shelter || getWelcomeHeroUrl(), pos: '60% 48%' },
    { url: SURVIVAL_BG_ASSETS.brick_kiln_camp || getWelcomeHeroUrl(), pos: '56% center' },
    { url: SURVIVAL_BG_ASSETS.ash_highway || getWelcomeHeroUrl(), pos: '58% center' },
    { url: SURVIVAL_BG_ASSETS.rusted_outpost || getWelcomeHeroUrl(), pos: '54% center' },
    { url: SURVIVAL_BG_ASSETS.forest_ruins || getWelcomeHeroUrl(), pos: '60% center' },
    { url: SURVIVAL_BG_ASSETS.abandoned_clinic || getWelcomeHeroUrl(), pos: '52% center' },
    { url: SURVIVAL_BG_ASSETS.raider_ambush || getWelcomeHeroUrl(), pos: '56% center' },
    { url: SURVIVAL_BG_ASSETS.ruined_supermarket || getWelcomeHeroUrl(), pos: '58% center' },
]);

const DIFFICULTY_META = Object.freeze([
    { id: 'relaxed', label: '休整模式', tip: '产出 1.2× · 消耗 0.85× · 威胁 0.8×' },
    { id: 'standard', label: '标准求生', tip: '产出 1.0× · 消耗 1.0× · 威胁 1.0×' },
    { id: 'hard', label: '焦土硬核', tip: '产出 0.9× · 消耗 1.15× · 威胁 1.2×' },
]);

export const WELCOME_CSS = `
#${WELCOME_ROOT_ID} {
  position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh;
  z-index: 2147483069;
  display: none;
  overflow: hidden;
  overscroll-behavior: contain;
  background: #06080c;
  color: #eef2f6;
  isolation: isolate;
  font-family: ${IGS_UI_FONT_SANS};
  text-shadow: none;
  box-sizing: border-box;
  --px: 0px;
  --py: 0px;
}
#${WELCOME_ROOT_ID}[data-open="1"] { display: flex; }
/* 打开数据库插件 V2 面板（位于 body 内，z-index: 9000）时完全隐藏欢迎舞台与弹窗并透传点击，仅保留顶部返回条 */
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] {
  z-index: 9500;
  background: transparent;
  pointer-events: none;
}
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] .igs-wlc-stage,
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] .igs-wlc-shell,
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] .igs-wlc-mask {
  display: none !important;
}
#${WELCOME_ROOT_ID} * { box-sizing: border-box; }

/* ====== 全幅无边框多背景胶片渐变轮播舞台（冷峻寒灰影调 + 双缓冲无缝溶图） ====== */
#${WELCOME_ROOT_ID} .igs-wlc-stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 0;
}
#${WELCOME_ROOT_ID} .igs-wlc-bg-layer {
  position: absolute;
  inset: -1%;
  background-size: cover;
  background-position: 60% center;
  opacity: 0;
  filter: contrast(1.03) saturate(0.96);
  transform: translate3d(calc(var(--px) * -0.5), calc(var(--py) * -0.38), 0) scale(1.06);
  transition: opacity 2.2s cubic-bezier(0.37, 0, 0.63, 1);
  will-change: transform, opacity;
}
#${WELCOME_ROOT_ID} .igs-wlc-bg-layer[data-active="1"] {
  opacity: 1;
}
#${WELCOME_ROOT_ID} .igs-wlc-bg-layer[data-kb="a"] {
  animation: igs-wlc-kenburns 14s ease-out forwards;
}
#${WELCOME_ROOT_ID} .igs-wlc-bg-layer[data-kb="b"] {
  animation: igs-wlc-kenburns-alt 14s ease-out forwards;
}
@keyframes igs-wlc-kenburns {
  0% { transform: translate3d(calc(var(--px) * -0.5 - 1.4%), calc(var(--py) * -0.38 - 0.6%), 0) scale(1.05); }
  100% { transform: translate3d(calc(var(--px) * -0.5 + 1.4%), calc(var(--py) * -0.38 + 0.6%), 0) scale(1.13); }
}
@keyframes igs-wlc-kenburns-alt {
  0% { transform: translate3d(calc(var(--px) * -0.5 + 1.2%), calc(var(--py) * -0.38 + 0.5%), 0) scale(1.13); }
  100% { transform: translate3d(calc(var(--px) * -0.5 - 1.2%), calc(var(--py) * -0.38 - 0.5%), 0) scale(1.05); }
}

/* 体积冷雾流动 + 极克制远景风雪光晕（无浑浊黄光） */
#${WELCOME_ROOT_ID} .igs-wlc-fog {
  position: absolute;
  inset: -14%;
  opacity: 0.44;
  mix-blend-mode: screen;
  will-change: transform;
}
#${WELCOME_ROOT_ID} .igs-wlc-fog-a {
  background:
    radial-gradient(ellipse 62% 38% at 26% 74%, rgba(164, 188, 214, 0.14), transparent 70%),
    radial-gradient(ellipse 54% 34% at 78% 28%, rgba(132, 160, 192, 0.12), transparent 72%);
  animation: igs-wlc-fog-drift-a 26s ease-in-out infinite alternate;
}
#${WELCOME_ROOT_ID} .igs-wlc-fog-b {
  background:
    radial-gradient(ellipse 48% 30% at 72% 76%, rgba(192, 210, 232, 0.12), transparent 72%),
    radial-gradient(ellipse 44% 30% at 34% 22%, rgba(146, 172, 200, 0.1), transparent 72%);
  animation: igs-wlc-fog-drift-b 20s ease-in-out infinite alternate;
}
@keyframes igs-wlc-fog-drift-a {
  0% { transform: translate3d(-4%, 1.2%, 0) scale(1); }
  100% { transform: translate3d(4.5%, -1.4%, 0) scale(1.05); }
}
@keyframes igs-wlc-fog-drift-b {
  0% { transform: translate3d(3.5%, -1%, 0) scale(1.04); }
  100% { transform: translate3d(-3.8%, 1.6%, 0) scale(0.98); }
}

#${WELCOME_ROOT_ID} .igs-wlc-particles {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

/* 左侧自然深景渐变压暗，确保无描边文字与按钮在全幅动态画面上清晰锐利 */
#${WELCOME_ROOT_ID} .igs-wlc-vignette {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, rgba(9,12,16,.88), rgba(10,13,18,.72) 24%, rgba(11,14,19,.22) 50%, rgba(11,14,19,.06) 76%, rgba(9,12,16,.34)),
    linear-gradient(180deg, rgba(9,12,16,.48), rgba(9,12,16,.04) 26%, rgba(9,12,16,.06) 72%, rgba(8,10,14,.62));
}
#${WELCOME_ROOT_ID} .igs-wlc-shell {
  position: absolute; inset: 0; overflow: auto;
  display: flex; flex-direction: column; align-items: flex-start; justify-content: space-between;
  padding: 8.15vh 0 9.63vh 6.53vw; gap: 32px;
  --mono: "Cascadia Mono", Consolas, monospace;
}
#${WELCOME_ROOT_ID} .igs-wlc-brand .igs-wlc-crest {
  display: block; margin-bottom: 20px; filter: drop-shadow(0 2px 14px rgba(224,155,74,.16));
}
#${WELCOME_ROOT_ID} h1 {
  margin: 0 0 0 -4px; font: 500 clamp(36px, 5.14vw, 86px)/1.05 ${IGS_UI_FONT_SERIF};
  letter-spacing: .26em; color: #ece6da; text-shadow: 0 4px 28px rgba(0,0,0,.65);
}
#${WELCOME_ROOT_ID} .igs-wlc-subtitle {
  margin-top: 24px; display: flex; align-items: center; gap: 18px;
  font: 11.5px var(--mono); letter-spacing: .22em; color: rgba(232,226,214,.56);
}
#${WELCOME_ROOT_ID} .igs-wlc-subtitle::before {
  content: ''; width: min(174px, 12vw); height: 10px; opacity: .68;
  background: linear-gradient(currentColor, currentColor) center / 100% 1px no-repeat,
    repeating-linear-gradient(90deg, currentColor 0 1px, transparent 1px 29px),
    repeating-linear-gradient(90deg, currentColor 0 1px, transparent 1px 5.8px) center / 100% 4px no-repeat;
}
#${WELCOME_ROOT_ID} button {
  appearance: none; cursor: pointer; margin: 0; padding: 0; border: 0; border-radius: 0;
  background: none; box-shadow: none; font: inherit; color: inherit; transition: color .2s, opacity .2s;
}
#${WELCOME_ROOT_ID} button:disabled { opacity: .48; cursor: wait; }
#${WELCOME_ROOT_ID} button:focus-visible { outline: none; color: #fff; text-shadow: 0 0 12px rgba(224,155,74,.55); }
#${WELCOME_ROOT_ID} .igs-wlc-menu {
  margin-left: 24px; display: flex; flex-direction: column; align-items: flex-start;
  width: min(288px, calc(100% - 36px)); gap: 24px;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn {
  position: relative; text-align: left; width: calc(100% + 24px); margin-left: -24px; padding: 0 0 22px 24px;
  color: #ece6da; font: 500 28px/1.35 ${IGS_UI_FONT_SERIF}; letter-spacing: .16em;
  text-shadow: 0 2px 18px rgba(0,0,0,.72);
  background: linear-gradient(90deg, rgba(224,155,74,.72), rgba(236,230,218,.24) 66%, transparent) left bottom / 100% 1px no-repeat;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn::before {
  content: ''; position: absolute; top: .6em; left: 0; width: 5px; height: 5px;
  transform: rotate(45deg); background: #e09b4a; box-shadow: 0 0 8px rgba(224,155,74,.55);
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn:not([data-welcome-start]) {
  color: #eceae4; background: none;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn:not([data-welcome-start])::before { background: #eceae4; box-shadow: none; }
#${WELCOME_ROOT_ID} [data-welcome-error] {
  color: #eceae4; font-size: 14px; overflow-wrap: anywhere;
}
#${WELCOME_ROOT_ID} .igs-wlc-difficulties[hidden], #${WELCOME_ROOT_ID} [data-welcome-error][hidden] { display: none; }
#${WELCOME_ROOT_ID} .igs-wlc-nav-btn {
  color: rgba(236,230,218,.84); font: 400 15.5px/1.5 ${IGS_UI_FONT_SANS};
  letter-spacing: .1em; text-shadow: 0 1px 10px rgba(0,0,0,.75); text-align: left;
}
#${WELCOME_ROOT_ID} .igs-wlc-menu button:is(:hover,:focus-visible):enabled { color: #fff; }
#${WELCOME_ROOT_ID} .igs-wlc-diff-desc {
  margin-top: 7px; color: rgba(158,168,178,.68); font-size: 11.5px; letter-spacing: .06em;
}
#${WELCOME_ROOT_ID} [data-wlc-api-tag][data-ready="0"] { color: #c68172; }
#${WELCOME_ROOT_ID} .igs-wlc-preload {
  position: absolute; top: 5.68vh; right: calc(4.03vw + 44px); font: 11px var(--mono); letter-spacing: .24em;
  color: rgba(232,226,214,.44); text-align: right;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload button { display: block; margin: 8px 0 0 auto; color: #e2b888; }
#${WELCOME_ROOT_ID} .igs-wlc-preload-track {
  position: fixed; inset: auto 0 0; height: 1px; pointer-events: none; background: rgba(236,230,218,.09);
  opacity: 0; transition: opacity .65s .2s;
}
#${WELCOME_ROOT_ID} [data-state="loading"] .igs-wlc-preload-track { opacity: 1; transition-delay: 0s; }
#${WELCOME_ROOT_ID} .igs-wlc-preload-fill {
  height: 100%; width: 0; transition: width .2s; background: linear-gradient(90deg, #e09b4a, #ece6da);
  box-shadow: 0 0 6px rgba(224,155,74,.64);
}

#${WELCOME_ROOT_ID} .igs-wlc-mask {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(5, 8, 13, 0.76);
  backdrop-filter: blur(14px);
}
#${WELCOME_ROOT_ID} .igs-wlc-mask[data-visible="1"] { display: flex; }

#${WELCOME_ROOT_ID} .igs-wlc-dialog {
  width: min(448px, 100%);
  padding: 32px 30px 26px;
  border: none;
  max-height: 100%; overflow: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 16px;
}
#${WELCOME_ROOT_ID} .igs-wlc-spinner-wrap {
  position: relative;
  width: 68px;
  height: 68px;
  display: grid;
  place-items: center;
}
#${WELCOME_ROOT_ID} .igs-wlc-spinner-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 2px solid rgba(226, 234, 244, 0.1);
  border-top-color: #eef3f8;
  border-right-color: rgba(210, 68, 59, 0.55);
  animation: igs-wlc-spin 1.05s linear infinite;
}
#${WELCOME_ROOT_ID} .igs-wlc-spinner-ring[data-state="ready"] {
  border-color: rgba(79, 201, 134, 0.55);
  box-shadow: 0 0 24px rgba(79, 201, 134, 0.25);
  animation: none;
}
#${WELCOME_ROOT_ID} .igs-wlc-spinner-ring[data-state="error"] {
  border-color: rgba(224, 82, 70, 0.62);
  animation: none;
}
@keyframes igs-wlc-spin {
  to { transform: rotate(360deg); }
}
#${WELCOME_ROOT_ID} .igs-wlc-dialog-title {
  margin: 0;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 21px;
  font-weight: 400;
  letter-spacing: 0.16em;
  color: #f4f7fb;
}
#${WELCOME_ROOT_ID} .igs-wlc-dialog-sub {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: #9fabbc;
}
#${WELCOME_ROOT_ID} .igs-wlc-progress-bar {
  width: 100%;
  height: 2px;
  background: rgba(226, 234, 244, 0.1);
  overflow: hidden;
}
#${WELCOME_ROOT_ID} .igs-wlc-progress-fill {
  height: 100%;
  width: 40%;
  background: linear-gradient(90deg, transparent, #d2443b, #f4f7fb, transparent);
  animation: igs-wlc-indeterminate 1.45s ease-in-out infinite;
}
@keyframes igs-wlc-indeterminate {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(260%); }
}
#${WELCOME_ROOT_ID} .igs-wlc-dialog-actions {
  width: 100%;
  display: flex;
  gap: 10px;
  margin-top: 6px;
}
#${WELCOME_ROOT_ID} .igs-wlc-dialog-actions button {
  flex: 1;
  padding: 13px 16px;
  font-size: 13.5px;
  letter-spacing: 0.12em;
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-primary { background: rgba(148,186,212,.16); color: #ece6da; }
#${WELCOME_ROOT_ID} .igs-wlc-btn-crimson { background: rgba(200,112,96,.16); color: #e8b2a6; }
#${WELCOME_ROOT_ID} .igs-wlc-dialog-actions button:hover:enabled { color: #fff; background: rgba(148,186,212,.23); }
#${WELCOME_ROOT_ID} .igs-wlc-btn-slate {
  background: rgba(255, 255, 255, 0.08);
  color: #dce4ee;
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-slate:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-text {
  padding: 6px 12px;
  font-size: 12.5px;
  letter-spacing: 0.08em;
  color: #9aa7b8;
  background: rgba(255, 255, 255, 0.05);
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-text:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.12);
}

/* ====== 数据库 API 预设引导弹层（无描边冷灰层级） ====== */
#${WELCOME_ROOT_ID} .igs-wlc-guide-card {
  width: min(484px, 100%);
  padding: 28px 28px 24px;
  text-align: left;
  align-items: stretch;
  gap: 16px;
}
#${WELCOME_ROOT_ID} .igs-wlc-guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
}
#${WELCOME_ROOT_ID} .igs-wlc-guide-steps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${WELCOME_ROOT_ID} .igs-wlc-step-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.045);
}
#${WELCOME_ROOT_ID} .igs-wlc-step-num {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #d85249;
  font-variant-numeric: tabular-nums;
}
#${WELCOME_ROOT_ID} .igs-wlc-step-text {
  font-size: 13.5px;
  color: #e4eaf2;
  letter-spacing: 0.03em;
}
#${WELCOME_ROOT_ID} .igs-wlc-probe-pill {
  padding: 10px 14px;
  border-radius: 2px;
  font-size: 12.5px;
  background: rgba(255, 255, 255, 0.06);
  color: #ccd5e0;
}
#${WELCOME_ROOT_ID} .igs-wlc-probe-pill[data-tone="good"] {
  background: rgba(42, 118, 76, 0.34);
  color: #9be8bd;
}
#${WELCOME_ROOT_ID} .igs-wlc-probe-pill[data-tone="bad"] {
  background: rgba(146, 42, 36, 0.36);
  color: #f7b2ac;
}

/* ====== 返回提示条（正在操作数据库面板时） ====== */
#${WELCOME_ROOT_ID} .igs-wlc-acu-banner {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483071;
  display: none;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-radius: 2px;
  background: rgba(15, 19, 27, 0.94);
  color: #eef2f6;
  font-size: 12.5px;
  letter-spacing: 0.06em;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.78);
}
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] .igs-wlc-acu-banner {
  display: flex;
  pointer-events: auto;
}

@media (max-height: 540px) {
  #${WELCOME_ROOT_ID} .igs-wlc-shell { padding-block: 20px; gap: 20px; }
  #${WELCOME_ROOT_ID} .igs-wlc-brand .igs-wlc-crest { width: 32px; height: 32px; margin-bottom: 10px; }
  #${WELCOME_ROOT_ID} h1 { font-size: 36px; }
  #${WELCOME_ROOT_ID} .igs-wlc-subtitle { margin-top: 12px; }
  #${WELCOME_ROOT_ID} .igs-wlc-menu { gap: 12px; }
}
@media (max-width: 640px) {
  #${WELCOME_ROOT_ID} .igs-wlc-preload { font-size: 10px; letter-spacing: .12em; }
  #${WELCOME_ROOT_ID} .igs-wlc-dialog-actions { flex-direction: column; }
}
@media (prefers-reduced-motion: reduce) {
  #${WELCOME_ROOT_ID} .igs-wlc-bg-layer,
  #${WELCOME_ROOT_ID} .igs-wlc-fog-a,
  #${WELCOME_ROOT_ID} .igs-wlc-fog-b {
    animation: none !important;
  }
}
`;

function escapeHtml(raw) {
    return String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function createAtmosphereParticleEngine(canvas, globalObj) {
    if (!canvas || typeof canvas.getContext !== 'function') {
        return { start() {}, stop() {} };
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return { start() {}, stop() {} };

    let rafId = 0;
    let running = false;
    let width = 0;
    let height = 0;
    let flakes = [];
    let sparks = [];

    const reducedMotion = () => {
        try {
            return Boolean(globalObj?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
        } catch {
            return false;
        }
    };

    function resize() {
        const dpr = Math.min(2, Number(globalObj?.devicePixelRatio) || 1);
        width = Math.max(320, Math.floor(canvas.clientWidth || globalObj?.innerWidth || 1280));
        height = Math.max(240, Math.floor(canvas.clientHeight || globalObj?.innerHeight || 720));
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function spawnFlake(initial = false) {
        const depth = 0.4 + Math.random() * 0.9;
        return {
            x: initial ? Math.random() * width : width + Math.random() * 120,
            y: initial ? Math.random() * height : Math.random() * height * 0.72 - 40,
            r: (0.8 + Math.random() * 2.0) * depth,
            vx: -(0.55 + Math.random() * 1.15) * depth,
            vy: (0.28 + Math.random() * 0.75) * depth,
            phase: Math.random() * Math.PI * 2,
            alpha: (0.14 + Math.random() * 0.34) * depth,
        };
    }

    function spawnSpark(initial = false) {
        return {
            x: width * (0.48 + Math.random() * 0.52),
            y: initial ? Math.random() * height : height + 12 + Math.random() * 48,
            r: 0.9 + Math.random() * 1.6,
            vy: -(0.35 + Math.random() * 0.85),
            vx: -(0.22 + Math.random() * 0.48),
            phase: Math.random() * Math.PI * 2,
            alpha: 0.25 + Math.random() * 0.45,
        };
    }

    function initParticles() {
        resize();
        flakes = Array.from({ length: 72 }, () => spawnFlake(true));
        sparks = Array.from({ length: 18 }, () => spawnSpark(true));
    }

    function step(ts) {
        if (!running) return;
        const t = (ts || 0) * 0.001;
        ctx.clearRect(0, 0, width, height);

        // 寒风斜吹的细雪与灰烬粒子（冷银白）
        for (let i = 0; i < flakes.length; i += 1) {
            const f = flakes[i];
            f.x += f.vx + Math.sin(t * 0.85 + f.phase) * 0.22;
            f.y += f.vy;
            if (f.x < -18 || f.y > height + 18) {
                flakes[i] = spawnFlake(false);
                continue;
            }
            ctx.fillStyle = `rgba(222, 232, 244, ${f.alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(f.x, f.y, f.r * 1.4, f.r * 0.72, -0.35 + Math.sin(t + f.phase) * 0.2, 0, Math.PI * 2);
            ctx.fill();
        }

        // 稀疏克制的绯红微光余烬（右侧远景升起，绝不发黄发浑）
        for (let i = 0; i < sparks.length; i += 1) {
            const s = sparks[i];
            s.x += s.vx + Math.sin(t * 1.6 + s.phase) * 0.32;
            s.y += s.vy;
            if (s.y < -18 || s.x < width * 0.2) {
                sparks[i] = spawnSpark(false);
                continue;
            }
            const flicker = 0.62 + 0.38 * Math.sin(t * 5.8 + s.phase * 2.5);
            const fade = Math.min(1, Math.max(0, s.y / (height * 0.32)));
            const alpha = s.alpha * flicker * fade;
            const glowR = s.r * 3.4;
            const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glowR);
            grad.addColorStop(0, `rgba(255, 224, 218, ${alpha.toFixed(3)})`);
            grad.addColorStop(0.38, `rgba(220, 74, 62, ${(alpha * 0.72).toFixed(3)})`);
            grad.addColorStop(1, 'rgba(180, 42, 36, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(s.x, s.y, glowR, 0, Math.PI * 2);
            ctx.fill();
        }

        rafId = globalObj.requestAnimationFrame(step);
    }

    function onResize() {
        if (running) resize();
    }

    return {
        start() {
            if (running || reducedMotion() || typeof globalObj?.requestAnimationFrame !== 'function') return;
            running = true;
            initParticles();
            globalObj.addEventListener?.('resize', onResize, { passive: true });
            rafId = globalObj.requestAnimationFrame(step);
        },
        stop() {
            if (!running) return;
            running = false;
            if (rafId) {
                globalObj.cancelAnimationFrame?.(rafId);
                rafId = 0;
            }
            globalObj.removeEventListener?.('resize', onResize);
        },
    };
}

export function createSurvivalWelcomePanel({
    global,
    protagonistCreator,
    onContinue = null,
    survivalBgCache,
    spriteProvider = null,
    checkDatabasePlugin = ensureLatestDatabasePlugin,
    inspectApiPreset = inspectDatabaseApiPresetStatus,
    openApiSettings = openDatabaseApiPresetSettings,
    probeApiConnectivity = probeDatabaseApiConnectivity,
    preloadAssets = null,
    requiredDbVersion = REQUIRED_DB_PLUGIN_VERSION,
    skipAutoDbCheck = false,
    skipAssetPreload = false,
} = {}) {
    const doc = global.document;
    let root = null;
    let destroyed = false;
    let autoOpened = false;
    let entry = 'start';
    let difficulty = 'standard';
    let particles = null;
    let acuObserver = null;
    let slideIndex = 0;
    let activeSlot = 0;
    let slideTimer = null;
    let preloadTimer = null;
    let bootPreparation = null;
    let dbCheckStarted = false;
    let assetPreloadStarted = false;
    let assetPreloadRunId = 0;
    let apiGuideAutoPrompted = false;
    let apiGuideDismissed = false;

    const initialPreloadState = {
        // 'idle' | 'loading' | 'ready' | 'partial'
        preloadState: 'idle',
        preloadLabel: '准备预载基础地图与角色素材',
        preloadDone: 0,
        preloadTotal: 0,
        preloadFailed: 0,
        preloadPct: 0,
    };

    const uiState = {
        // 'idle' | 'loading' | 'needs-reload' | 'error'
        dbMaskMode: 'idle',
        dbProgressText: '正在校验数据库组件版本',
        dbResultText: '',
        dbErrorText: '',
        apiGuideOpen: false,
        apiGuideFromStart: false,
        apiConfirmed: readApiConfirmedFlag(),
        apiDetectedKnown: false,
        apiPresetLabel: '',
        apiProbeState: 'idle', // 'idle' | 'testing' | 'ok' | 'bad'
        apiProbeMessage: '',
        acuConfiguring: false,
        ...initialPreloadState,
    };

    function readApiConfirmedFlag() {
        try {
            return global?.localStorage?.getItem?.(API_PRESET_CONFIRMED_KEY) === '1';
        } catch {
            return false;
        }
    }

    function writeApiConfirmedFlag(val) {
        uiState.apiConfirmed = Boolean(val);
        try {
            if (val) global?.localStorage?.setItem?.(API_PRESET_CONFIRMED_KEY, '1');
            else global?.localStorage?.removeItem?.(API_PRESET_CONFIRMED_KEY);
        } catch { /* ignore */ }
    }

    function refreshApiPresetStatus({ autoPrompt = false } = {}) {
        let inspected = null;
        try {
            inspected = inspectApiPreset(global);
        } catch {
            inspected = null;
        }
        const known = Boolean(inspected?.known);
        const configured = Boolean(inspected?.configured);
        uiState.apiDetectedKnown = known;
        uiState.apiPresetLabel = configured ? String(inspected?.label || '').trim().slice(0, 14) : '';

        if (configured) {
            uiState.apiConfirmed = true;
            uiState.apiGuideOpen = false;
            uiState.apiGuideFromStart = false;
        } else if (known) {
            // 数据库已明确读取到当前无有效 API 预设：不沿用过期的手动确认标记
            uiState.apiConfirmed = false;
            if (entry === 'start' && autoPrompt && !apiGuideAutoPrompted && !apiGuideDismissed && uiState.dbMaskMode === 'idle') {
                apiGuideAutoPrompted = true;
                uiState.apiGuideOpen = true;
                uiState.apiGuideFromStart = false;
            }
        }
        return { known, configured, label: uiState.apiPresetLabel };
    }

    function stopAcuObserver() {
        if (acuObserver) {
            try { acuObserver.disconnect(); } catch { /* ignore */ }
            acuObserver = null;
        }
    }

    function setAcuConfiguring(active) {
        uiState.acuConfiguring = Boolean(active);
        if (root) {
            root.dataset.acuConfiguring = uiState.acuConfiguring ? '1' : '0';
        }
        if (!uiState.acuConfiguring) {
            stopAcuObserver();
        }
    }

    function watchAcuSettingsClose() {
        stopAcuObserver();
        if (!doc || typeof MutationObserver !== 'function') return;
        const isAcuVisible = () => {
            const el = doc.getElementById('acu-app-v2');
            if (!el) return false;
            if (el.style.display === 'none') return false;
            return Boolean(el.querySelector?.('.acu-v2-app__shell, .acu-v2-shell, .acu-v2-backdrop, [data-acu-shell-open="1"]') || el.offsetParent !== null);
        };
        let sawOpen = isAcuVisible();
        acuObserver = new MutationObserver(() => {
            const visible = isAcuVisible();
            if (visible) {
                sawOpen = true;
            } else if (sawOpen && !visible) {
                setAcuConfiguring(false);
                refreshApiPresetStatus({ autoPrompt: false });
                syncDynamicDom();
            }
        });
        const target = doc.getElementById('acu-app-v2') || doc.body;
        if (target) {
            acuObserver.observe(target, { attributes: true, childList: true, subtree: true, attributeFilter: ['style', 'class'] });
        }
    }

    function syncDynamicDom() {
        if (!root) return;
        root.dataset.acuConfiguring = uiState.acuConfiguring ? '1' : '0';

        root.querySelectorAll('[data-difficulty]').forEach((btn) => {
            btn.hidden = btn.dataset.difficulty !== difficulty;
            btn.setAttribute('aria-pressed', String(!btn.hidden));
        });
        root.querySelector('[data-wlc-diff-desc]').textContent = DIFFICULTY_META.find((d) => d.id === difficulty).tip;

        const preloadBox = root.querySelector('[data-wlc-preload-box]');
        if (preloadBox) {
            preloadBox.dataset.state = uiState.preloadState;
            const labelEl = preloadBox.querySelector('[data-wlc-preload-label]');
            const statEl = preloadBox.querySelector('[data-wlc-preload-stat]');
            const fillEl = preloadBox.querySelector('[data-wlc-preload-fill]');
            const retryBtn = preloadBox.querySelector('[data-wlc-preload-retry]');
            if (labelEl) {
                labelEl.textContent = isBootPreloadReady() ? 'ARCHIVE // READY' : 'ARCHIVE // ';
                labelEl.title = uiState.preloadLabel;
            }
            if (statEl) {
                statEl.textContent = isBootPreloadReady() ? '' : `${uiState.preloadPct}%`;
                statEl.title = `${uiState.preloadDone}/${uiState.preloadTotal} · ${uiState.preloadLabel}`;
            }
            if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, Number(uiState.preloadPct) || 0))}%`;
            if (retryBtn) retryBtn.style.display = uiState.preloadState === 'partial' ? '' : 'none';
        }

        const startBtn = root.querySelector('[data-welcome-start]');
        if (startBtn) {
            const lockedByPreload = uiState.preloadState === 'loading';
            startBtn.disabled = lockedByPreload;
            startBtn.dataset.preloadLocked = lockedByPreload ? '1' : '0';
        }

        const tag = root.querySelector('[data-wlc-api-tag]');
        if (tag) {
            tag.dataset.ready = uiState.apiConfirmed ? '1' : '0';
            tag.textContent = uiState.apiConfirmed ? '已就绪' : '未配置';
            tag.title = uiState.apiPresetLabel;
        }

        const dbMask = root.querySelector('[data-wlc-db-mask]');
        if (dbMask) {
            const visible = uiState.dbMaskMode !== 'idle';
            dbMask.dataset.visible = visible ? '1' : '0';
            if (visible) {
                dbMask.innerHTML = renderDbMaskInnerHtml();
            } else if (dbMask.innerHTML) {
                dbMask.innerHTML = '';
            }
        }

        const apiMask = root.querySelector('[data-wlc-api-mask]');
        if (apiMask) {
            const visible = uiState.apiGuideOpen && uiState.dbMaskMode === 'idle';
            apiMask.dataset.visible = visible ? '1' : '0';
            if (visible) {
                apiMask.innerHTML = renderApiGuideInnerHtml();
            } else if (apiMask.innerHTML) {
                apiMask.innerHTML = '';
            }
        }
    }

    function renderDbMaskInnerHtml() {
        if (uiState.dbMaskMode === 'loading') {
            return `
              <div class="igs-wlc-dialog" role="status" aria-live="polite" data-db-mask-state="loading">
                <div class="igs-wlc-spinner-wrap">
                  <span class="igs-wlc-spinner-ring" data-state="loading" aria-hidden="true"></span>
                  ${shelterCrestImg(36, 'igs-wlc-crest')}
                </div>
                <h2 class="igs-wlc-dialog-title">正在加载必要数据</h2>
                <p class="igs-wlc-dialog-sub">${escapeHtml(uiState.dbProgressText || '正在同步最新数据库组件…')}</p>
                <div class="igs-wlc-progress-bar" aria-hidden="true"><div class="igs-wlc-progress-fill"></div></div>
              </div>
            `;
        }
        if (uiState.dbMaskMode === 'needs-reload') {
            return `
              <div class="igs-wlc-dialog" role="alertdialog" aria-label="请刷新页面生效" data-db-mask-state="needs-reload">
                <div class="igs-wlc-spinner-wrap">
                  <span class="igs-wlc-spinner-ring" data-state="ready" aria-hidden="true"></span>
                  ${shelterCrestImg(36, 'igs-wlc-crest')}
                </div>
                <h2 class="igs-wlc-dialog-title">必要数据已就绪</h2>
                <p class="igs-wlc-dialog-sub">${escapeHtml(uiState.dbResultText || '已启用最新数据库插件并停用旧版，请刷新页面生效。')}</p>
                <div class="igs-wlc-dialog-actions">
                  <button type="button" class="igs-wlc-btn-primary" data-welcome-reload>立即刷新页面</button>
                </div>
              </div>
            `;
        }
        return `
          <div class="igs-wlc-dialog" role="alertdialog" aria-label="数据库组件加载受阻" data-db-mask-state="error">
            <div class="igs-wlc-spinner-wrap">
              <span class="igs-wlc-spinner-ring" data-state="error" aria-hidden="true"></span>
              ${shelterCrestImg(36, 'igs-wlc-crest')}
            </div>
            <h2 class="igs-wlc-dialog-title">数据库组件未就绪</h2>
            <p class="igs-wlc-dialog-sub">${escapeHtml(uiState.dbErrorText || `需要启用最新版数据库插件（v${requiredDbVersion}+）。`)}</p>
            <div class="igs-wlc-dialog-actions">
              <button type="button" class="igs-wlc-btn-crimson" data-welcome-retry-db>重试加载</button>
              <button type="button" class="igs-wlc-btn-slate" data-welcome-dismiss-db>稍后处理</button>
            </div>
          </div>
        `;
    }

    function renderApiGuideInnerHtml() {
        const probeTone = uiState.apiProbeState === 'ok' ? 'good' : (uiState.apiProbeState === 'bad' ? 'bad' : '');
        return `
          <div class="igs-wlc-dialog igs-wlc-guide-card" role="dialog" aria-label="配置数据库 API 预设" data-api-guide-dialog="1">
            <div class="igs-wlc-guide-head">
              <h2 class="igs-wlc-dialog-title">数据库 API 预设</h2>
              <button type="button" class="igs-wlc-btn-text" data-welcome-close-guide>关闭</button>
            </div>
            <div class="igs-wlc-guide-steps">
              <div class="igs-wlc-step-row">
                <span class="igs-wlc-step-num">01</span>
                <span class="igs-wlc-step-text">打开数据库设置面板并切换至「API」页</span>
              </div>
              <div class="igs-wlc-step-row">
                <span class="igs-wlc-step-num">02</span>
                <span class="igs-wlc-step-text">新建或选用填表/副 API 预设并保存配置</span>
              </div>
              <div class="igs-wlc-step-row">
                <span class="igs-wlc-step-num">03</span>
                <span class="igs-wlc-step-text">关闭面板返回本页，点击测试连通即可启程</span>
              </div>
            </div>
            ${uiState.apiProbeMessage ? `<div class="igs-wlc-probe-pill" data-tone="${probeTone}">${escapeHtml(uiState.apiProbeMessage)}</div>` : ''}
            <div class="igs-wlc-dialog-actions">
              <button type="button" class="igs-wlc-btn-primary" data-welcome-open-acu-api>前往配置 API</button>
              <button type="button" class="igs-wlc-btn-slate" data-welcome-probe-api ${uiState.apiProbeState === 'testing' ? 'disabled' : ''}>${uiState.apiProbeState === 'testing' ? '检测中…' : '测试连通'}</button>
            </div>
            <div class="igs-wlc-dialog-actions" style="margin-top:-2px;">
              <button type="button" class="igs-wlc-btn-slate" data-welcome-confirm-api>${uiState.apiGuideFromStart ? '已配置，直接启程' : '标记为已配置'}</button>
              ${uiState.apiGuideFromStart ? '<button type="button" class="igs-wlc-btn-text" style="flex:1;" data-welcome-skip-start>暂不配置，继续开始</button>' : ''}
            </div>
          </div>
        `;
    }

    async function runDatabaseGuard({ force = false, silentOverlay = false, onProgress } = {}) {
        if (destroyed || (skipAutoDbCheck && !force)) return { ok: true, skipped: true };
        if (dbCheckStarted && !force) return { ok: true, reused: true };
        dbCheckStarted = true;
        uiState.dbMaskMode = silentOverlay ? 'idle' : 'loading';
        uiState.dbProgressText = '正在校验数据库组件版本';
        uiState.dbErrorText = '';
        syncDynamicDom();

        try {
            const res = await checkDatabasePlugin(global, {
                requiredVersion: requiredDbVersion,
                repoUrl: BOUND_DB_PLUGIN_REPO_URL,
                onProgress: ({ phase, detail }) => {
                    if (destroyed) return;
                    if (detail) {
                        uiState.dbProgressText = detail;
                        const pct = { checking: 0, 'disabling-old': 5, 'enabling-bound': 10, updating: 10, saving: 15, ready: 20, 'needs-reload': 20 }[phase];
                        onProgress?.({ pct: pct ?? 10, stage: detail });
                        syncDynamicDom();
                    }
                },
            });
            if (destroyed) return res;
            if (res?.ok && !res.needsReload) {
                uiState.dbMaskMode = 'idle';
                refreshApiPresetStatus({ autoPrompt: !silentOverlay });
                syncDynamicDom();
                return res;
            }
            if (res?.ok && res.needsReload) {
                const note = (names, label) => Array.isArray(names) && names.length ? `，已停用${label}（${names.join('、')}）` : '';
                const disabledNote = note(res.disabledOldNames, '旧版')
                    + note(res.disabledIncompatibleNames, '不兼容版本（缺少零层支持）')
                    + note(res.disabledDuplicateNames, '重复项');
                const result = res.mode === 'deduplicated'
                    ? `已保留数据库扩展${res.installedVersion ? ` v${res.installedVersion}` : ''}`
                    : `已启用数据库插件 v${res.installedVersion || requiredDbVersion}`;
                uiState.dbMaskMode = silentOverlay ? 'idle' : 'needs-reload';
                uiState.dbResultText = `${result}${disabledNote}，请刷新页面生效。`;
                syncDynamicDom();
                return res;
            }
            if (res?.reason === 'host-api-unavailable') {
                uiState.dbMaskMode = 'idle';
                refreshApiPresetStatus({ autoPrompt: !silentOverlay });
                syncDynamicDom();
                return { ok: true, needsReload: false, skipped: true };
            }
            uiState.dbMaskMode = silentOverlay ? 'idle' : 'error';
            uiState.dbErrorText = res?.message || `需安装或更新最新数据库插件（v${requiredDbVersion}+）。`;
            syncDynamicDom();
            return res;
        } catch (err) {
            if (destroyed) return { ok: false };
            uiState.dbMaskMode = silentOverlay ? 'idle' : 'error';
            uiState.dbErrorText = String(err?.message || err || '加载必要数据时出现异常');
            syncDynamicDom();
            return { ok: false, error: err };
        }
    }

    async function runCoreAssetPreload({ force = false, maxDurationMs, onProgress } = {}) {
        const canRun = !skipAssetPreload && (typeof preloadAssets === 'function' || typeof global?.fetch === 'function');
        if (destroyed || !canRun) {
            uiState.preloadState = 'ready';
            uiState.preloadLabel = '基础地图与角色素材已就绪';
            uiState.preloadPct = 100;
            syncDynamicDom();
            return { ok: true, skipped: true };
        }
        if (assetPreloadStarted && !force && (uiState.preloadState === 'loading' || uiState.preloadState === 'ready')) {
            return { ok: true, reused: true };
        }
        assetPreloadStarted = true;
        assetPreloadRunId += 1;
        const myRunId = assetPreloadRunId;
        uiState.preloadState = 'loading';
        uiState.preloadLabel = '正在拉取基础地图与角色素材';
        uiState.preloadDone = 0;
        uiState.preloadFailed = 0;
        uiState.preloadPct = 0;
        syncDynamicDom();

        const runner = typeof preloadAssets === 'function'
            ? preloadAssets
            : (opts) => preloadSurvivalCoreAssets({
                globalObj: global,
                spriteProvider,
                survivalBgCache,
                extraMapItems: getCorePreloadCampAssetUrls(),
                ...opts,
            });

        try {
            const res = await runner({
                maxDurationMs,
                onProgress: (info) => {
                    if (destroyed || myRunId !== assetPreloadRunId || !info) return;
                    if (info.state) uiState.preloadState = info.state;
                    if (typeof info.label === 'string') uiState.preloadLabel = info.label;
                    if (Number.isFinite(Number(info.done))) uiState.preloadDone = Number(info.done);
                    if (Number.isFinite(Number(info.total))) uiState.preloadTotal = Number(info.total);
                    if (Number.isFinite(Number(info.failed))) uiState.preloadFailed = Number(info.failed);
                    if (Number.isFinite(Number(info.pct))) uiState.preloadPct = Number(info.pct);
                    if (uiState.preloadPct < 100) onProgress?.({ pct: 20 + uiState.preloadPct * 0.8, stage: uiState.preloadLabel });
                    syncDynamicDom();
                },
                isCancelled: () => destroyed || myRunId !== assetPreloadRunId,
            });
            if (destroyed || myRunId !== assetPreloadRunId) return { ok: false, cancelled: true };
            const finalState = res?.state === 'partial' || (Number(res?.failed) || 0) > 0 ? 'partial' : 'ready';
            uiState.preloadState = finalState;
            uiState.preloadPct = 100;
            if (Number.isFinite(Number(res?.total))) {
                uiState.preloadTotal = Number(res.total);
                uiState.preloadDone = Number(res.total);
            }
            uiState.preloadFailed = Number(res?.failed) || 0;
            uiState.preloadLabel = finalState === 'ready'
                ? '基础地图与角色素材已就绪'
                : `核心素材已就绪（${uiState.preloadFailed} 项将在后台补载）`;
            syncDynamicDom();
            return res || { ok: true, state: finalState };
        } catch {
            if (destroyed || myRunId !== assetPreloadRunId) return { ok: false, cancelled: true };
            uiState.preloadState = 'partial';
            uiState.preloadPct = 100;
            uiState.preloadLabel = '基础素材将在后台按需补载，现可启程';
            syncDynamicDom();
            return { ok: true, state: 'partial' };
        }
    }

    function isBootPreloadReady() {
        return !destroyed && (uiState.preloadState === 'ready' || uiState.preloadState === 'partial');
    }

    function prepareBeforeOpen({ onProgress, maxDurationMs } = {}) {
        if (bootPreparation) return bootPreparation;
        const task = Promise.resolve().then(async () => {
            if (destroyed || bootPreparation !== task) return { ok: false, cancelled: true };
            const db = await runDatabaseGuard({ force: false, silentOverlay: true, onProgress });
            if (destroyed || bootPreparation !== task) return { ok: false, cancelled: true };
            if (db?.needsReload) return { ok: true, needsReload: true, message: uiState.dbResultText };
            if (!db?.ok) return { ok: false, message: uiState.dbErrorText };
            const assets = await runCoreAssetPreload({ force: false, maxDurationMs, onProgress });
            if (assets.cancelled) return assets;
            onProgress?.({ pct: 100, stage: uiState.preloadLabel });
            return { ok: true, state: uiState.preloadState };
        });
        bootPreparation = task;
        return task;
    }

    function launchCreator() {
        if (entry !== 'start') return;
        uiState.apiGuideOpen = false;
        uiState.apiGuideFromStart = false;
        close();
        void protagonistCreator?.open?.({ scenario: 'open_wasteland', difficulty });
    }

    function applySlideToElement(el, slide) {
        if (!el || !slide?.url) return;
        el.style.backgroundPosition = slide.pos || '60% center';
        if (survivalBgCache && typeof survivalBgCache.applyBackground === 'function') {
            void survivalBgCache.applyBackground(el, slide.url);
        } else {
            el.style.backgroundImage = `url("${slide.url}")`;
        }
    }

    function stopSlideshow() {
        if (slideTimer) {
            clearTimeout(slideTimer);
            slideTimer = null;
        }
        if (preloadTimer) {
            clearTimeout(preloadTimer);
            preloadTimer = null;
        }
    }

    function scheduleNextSlide() {
        stopSlideshow();
        if (destroyed || !root || root.dataset.open !== '1' || WELCOME_SLIDES.length <= 1) return;
        const nextIdx = (slideIndex + 1) % WELCOME_SLIDES.length;
        const standbySlot = activeSlot === 0 ? 1 : 0;
        preloadTimer = setTimeout(() => {
            preloadTimer = null;
            if (destroyed || !root || root.dataset.open !== '1') return;
            const standbyEl = root.querySelector(`[data-wlc-bg-slot="${standbySlot}"]`);
            applySlideToElement(standbyEl, WELCOME_SLIDES[nextIdx]);
        }, Math.max(1200, WELCOME_SLIDE_INTERVAL_MS - 1800));

        slideTimer = setTimeout(() => {
            slideTimer = null;
            if (destroyed || !root || root.dataset.open !== '1') return;
            if (doc?.hidden) {
                scheduleNextSlide();
                return;
            }
            goToSlide(nextIdx);
        }, WELCOME_SLIDE_INTERVAL_MS);
    }

    function goToSlide(targetIdx) {
        if (!root || !WELCOME_SLIDES.length) return;
        const nextIdx = ((Number(targetIdx) || 0) % WELCOME_SLIDES.length + WELCOME_SLIDES.length) % WELCOME_SLIDES.length;
        const nextSlot = activeSlot === 0 ? 1 : 0;
        const curEl = root.querySelector(`[data-wlc-bg-slot="${activeSlot}"]`);
        const nextEl = root.querySelector(`[data-wlc-bg-slot="${nextSlot}"]`);
        const nextSlide = WELCOME_SLIDES[nextIdx];

        if (nextEl) {
            applySlideToElement(nextEl, nextSlide);
            // 复位 Ken Burns 慢推镜方向并交替运动轨迹
            nextEl.removeAttribute('data-kb');
            void nextEl.offsetWidth;
            nextEl.setAttribute('data-kb', nextIdx % 2 === 0 ? 'a' : 'b');
            nextEl.setAttribute('data-active', '1');
        }
        if (curEl) {
            curEl.setAttribute('data-active', '0');
        }
        activeSlot = nextSlot;
        slideIndex = nextIdx;
        scheduleNextSlide();
    }

    function close() {
        stopSlideshow();
        particles?.stop?.();
        setAcuConfiguring(false);
        if (root) {
            root.dataset.open = '0';
            root.inert = true;
            root.setAttribute('inert', '');
            root.setAttribute('aria-hidden', 'true');
        }
        return { ok: true };
    }

    function handlePointerMove(event) {
        if (!root || root.dataset.open !== '1' || uiState.dbMaskMode !== 'idle') return;
        const w = global?.innerWidth || 1280;
        const h = global?.innerHeight || 720;
        const nx = (event.clientX / w - 0.5) * 2;
        const ny = (event.clientY / h - 0.5) * 2;
        root.style.setProperty('--px', `${(nx * 14).toFixed(1)}px`);
        root.style.setProperty('--py', `${(ny * 9).toFixed(1)}px`);
    }

    async function handleClick(event) {
        const target = event.target;
        if (target.closest('[data-welcome-continue], [data-welcome-retry]')) {
            const button = target.closest('button');
            button.disabled = true;
            try {
                const result = await onContinue?.(entry === 'retry');
                if (root?.contains(button) && result?.ok) close();
            } catch (error) {
                if (root?.contains(button)) setEntry({ ok: false, reason: error?.message });
            } finally {
                // 重试成功可能已切换为开局按钮，不能绕过素材预载锁。
                if (entry === 'retry' || entry === 'continue') button.disabled = false;
            }
            return;
        }
        if (target.closest('[data-wlc-preload-retry]')) {
            void runCoreAssetPreload({ force: true });
            return;
        }
        if (target.closest('[data-welcome-close]')) {
            close();
            return;
        }
        if (target.closest('[data-welcome-reload]')) {
            try { global?.location?.reload?.(); } catch { /* ignore */ }
            return;
        }
        if (target.closest('[data-welcome-retry-db]')) {
            void runDatabaseGuard({ force: true });
            return;
        }
        if (target.closest('[data-welcome-dismiss-db]')) {
            uiState.dbMaskMode = 'idle';
            syncDynamicDom();
            return;
        }
        if (target.closest('[data-welcome-return-from-acu]')) {
            setAcuConfiguring(false);
            refreshApiPresetStatus({ autoPrompt: false });
            syncDynamicDom();
            return;
        }
        if (target.closest('[data-welcome-open-guide]')) {
            uiState.apiGuideOpen = true;
            uiState.apiGuideFromStart = false;
            syncDynamicDom();
            return;
        }
        if (target.closest('[data-welcome-close-guide]')) {
            apiGuideDismissed = true;
            uiState.apiGuideOpen = false;
            uiState.apiGuideFromStart = false;
            syncDynamicDom();
            return;
        }
        if (target.closest('[data-welcome-open-acu-api]')) {
            setAcuConfiguring(true);
            watchAcuSettingsClose();
            const res = await openApiSettings(global);
            if (!res?.ok) {
                setAcuConfiguring(false);
                uiState.apiProbeState = 'bad';
                uiState.apiProbeMessage = '未检测到数据库设置面板，请先确认数据库插件已启用';
                syncDynamicDom();
            }
            return;
        }
        if (target.closest('[data-welcome-probe-api]')) {
            uiState.apiProbeState = 'testing';
            uiState.apiProbeMessage = '正在检测数据库 API 连通性…';
            syncDynamicDom();
            const res = await probeApiConnectivity(global);
            if (destroyed) return;
            if (res?.ok) {
                writeApiConfirmedFlag(true);
                uiState.apiProbeState = 'ok';
                uiState.apiProbeMessage = res.message || '数据库 API 连通正常';
            } else {
                uiState.apiProbeState = 'bad';
                uiState.apiProbeMessage = res?.message || '未连通，请前往数据库「API」页保存可用预设';
            }
            syncDynamicDom();
            return;
        }
        if (target.closest('[data-welcome-confirm-api]')) {
            writeApiConfirmedFlag(true);
            const fromStart = uiState.apiGuideFromStart;
            uiState.apiGuideOpen = false;
            uiState.apiGuideFromStart = false;
            syncDynamicDom();
            if (fromStart) launchCreator();
            return;
        }
        if (target.closest('[data-welcome-skip-start]')) {
            launchCreator();
            return;
        }
        const choice = target.closest('[data-difficulty]');
        if (choice) {
            const index = DIFFICULTY_META.findIndex((item) => item.id === choice.dataset.difficulty);
            difficulty = choice.hidden ? choice.dataset.difficulty : DIFFICULTY_META[(index + 1) % DIFFICULTY_META.length].id;
            syncDynamicDom();
            if (event.detail === 0) root.querySelector(`[data-difficulty="${difficulty}"]`).focus();
            return;
        }
        if (target.closest('[data-welcome-start]')) {
            if (uiState.dbMaskMode === 'loading' || uiState.dbMaskMode === 'needs-reload') return;
            if (uiState.preloadState === 'loading') return;
            const status = refreshApiPresetStatus({ autoPrompt: false });
            if (status.known && !status.configured && !uiState.apiConfirmed && !apiGuideDismissed) {
                uiState.apiGuideOpen = true;
                uiState.apiGuideFromStart = true;
                syncDynamicDom();
                return;
            }
            launchCreator();
        }
    }

    function handleKeydown(event) {
        if (event.key !== 'Escape' || root?.dataset.open !== '1') return;
        if (uiState.acuConfiguring) {
            setAcuConfiguring(false);
            syncDynamicDom();
            return;
        }
        if (uiState.apiGuideOpen) {
            uiState.apiGuideOpen = false;
            uiState.apiGuideFromStart = false;
            syncDynamicDom();
            return;
        }
        if (uiState.dbMaskMode === 'idle') {
            close();
        }
    }

    function ensureMounted() {
        if (root) return root;
        if (!doc.getElementById(WELCOME_STYLE_ID)) {
            const style = doc.createElement('style');
            style.id = WELCOME_STYLE_ID;
            style.textContent = WELCOME_CSS;
            doc.head.appendChild(style);
        }
        root = doc.createElement('div');
        root.id = WELCOME_ROOT_ID;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-labelledby', 'igs-welcome-title');
        root.innerHTML = `
          <div class="igs-wlc-stage" aria-hidden="true">
            <div class="igs-wlc-bg-layer igs-wlc-bg-primary igs-welcome-bg" data-wlc-bg="primary" data-wlc-bg-slot="0" data-active="1" data-kb="a"></div>
            <div class="igs-wlc-bg-layer igs-wlc-bg-alt" data-wlc-bg="alt" data-wlc-bg-slot="1" data-active="0"></div>
            <div class="igs-wlc-fog igs-wlc-fog-a"></div>
            <div class="igs-wlc-fog igs-wlc-fog-b"></div>
            <canvas class="igs-wlc-particles" data-wlc-particles></canvas>
            <div class="igs-wlc-vignette"></div>
          </div>
          <div class="igs-wlc-shell">
            <header class="igs-wlc-brand">
              ${shelterCrestImg(52, 'igs-wlc-crest')}
              <h1 id="igs-welcome-title">灰烬纪元</h1>
              <div class="igs-wlc-subtitle">ASHEN ERA // YEAR 03</div>
            </header>
            <div class="igs-wlc-preload" data-wlc-preload-box data-state="idle" role="status" aria-live="polite">
              <span data-wlc-preload-label></span><span data-wlc-preload-stat></span>
              <button type="button" data-wlc-preload-retry>重试补载</button>
              <div class="igs-wlc-preload-track" aria-hidden="true"><div class="igs-wlc-preload-fill" data-wlc-preload-fill></div></div>
            </div>
            <nav class="igs-wlc-menu" aria-label="主菜单">
              <button type="button" class="igs-wlc-start-btn" data-welcome-start><span data-welcome-start-text>开始求生</span></button>
              <span role="alert" data-welcome-error hidden></span>
              <div class="igs-wlc-difficulties" role="group" aria-label="求生难度">
                ${DIFFICULTY_META.map((item) => `
                  <button type="button" class="igs-wlc-nav-btn igs-wlc-diff-btn" data-difficulty="${item.id}" title="点击切换难度">难度 · ${escapeHtml(item.label)}</button>
                `).join('')}
                <div class="igs-wlc-diff-desc" data-wlc-diff-desc></div>
              </div>
              <button type="button" class="igs-wlc-nav-btn" data-welcome-open-guide>API配置 · <span data-wlc-api-dot data-wlc-api-tag></span></button>
              <button type="button" class="igs-wlc-nav-btn" data-welcome-close>返回酒馆</button>
            </nav>
          </div>
          <div class="igs-wlc-mask" data-wlc-db-mask data-visible="0"></div>
          <div class="igs-wlc-mask" data-wlc-api-mask data-visible="0"></div>
          <div class="igs-wlc-acu-banner" role="status">
            <span>配置完成后关闭数据库面板即可返回</span>
            <button type="button" class="igs-wlc-btn-text" data-welcome-return-from-acu>返回开局页</button>
          </div>
        `;
        root.addEventListener('click', handleClick);
        root.addEventListener('pointermove', handlePointerMove, { passive: true });
        doc.addEventListener('keydown', handleKeydown);
        (doc.documentElement || doc.body).appendChild(root);

        slideIndex = 0;
        activeSlot = 0;
        const primaryBg = root.querySelector('[data-wlc-bg-slot="0"]');
        const altBg = root.querySelector('[data-wlc-bg-slot="1"]');
        applySlideToElement(primaryBg, WELCOME_SLIDES[0]);
        if (WELCOME_SLIDES[1]) applySlideToElement(altBg, WELCOME_SLIDES[1]);
        particles = createAtmosphereParticleEngine(root.querySelector('[data-wlc-particles]'), global);
        return root;
    }

    function setEntry(view) {
        if (!root) return;
        const btn = root.querySelector('.igs-wlc-start-btn');
        const error = root.querySelector('[data-welcome-error]');
        btn.removeAttribute(`data-welcome-${entry}`);
        const canContinue = view?.ok && (view.campUnlocked || view.preview?.started || view.preview?.protagonist);
        entry = view === null ? 'loading' : view?.ok === false ? 'retry' : canContinue ? 'continue' : 'start';
        btn.setAttribute(`data-welcome-${entry}`, '');
        btn.disabled = entry === 'loading';
        btn.querySelector('span').textContent = { loading: '读取中', retry: '重试', continue: '继续', start: '开始求生' }[entry];
        error.hidden = entry !== 'retry';
        error.textContent = error.hidden ? '' : `存档读取失败：${view.reason || 'replay-failed'}`;
        root.querySelector('.igs-wlc-difficulties').hidden = entry !== 'start';
        if (entry !== 'start') uiState.apiGuideOpen = uiState.apiGuideFromStart = false;
        syncDynamicDom();
    }

    function open({ difficulty: selected } = {}, view = undefined) {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (!doc?.body) return { ok: false, reason: 'dom-unavailable' };
        if (DIFFICULTY_META.some(item => item.id === selected)) difficulty = selected;
        if (bootPreparation && !isBootPreloadReady()) {
            return bootPreparation.then(result => isBootPreloadReady() ? open({}, view) : result);
        }
        ensureMounted();
        setEntry(view);
        root.dataset.open = '1';
        root.inert = false;
        root.removeAttribute('inert');
        root.removeAttribute('aria-hidden');
        const willRunDbGuard = !skipAutoDbCheck && typeof global?.fetch === 'function';
        refreshApiPresetStatus({ autoPrompt: !bootPreparation && !willRunDbGuard });
        syncDynamicDom();
        scheduleNextSlide();
        particles?.start?.();
        if (!bootPreparation) {
            if (willRunDbGuard) void runDatabaseGuard({ force: false });
            void runCoreAssetPreload({ force: false });
        }
        return { ok: true };
    }

    function autoOpen(view, pending = false) {
        if (global.__IGS_SURVIVAL_BOOT_UI__?.isDismissed?.()) return;
        if (autoOpened || pending || !view?.ok || view.campUnlocked || view.preview.started || view.preview.protagonist) return;
        autoOpened = true;
        open();
    }

    function setUiStateForPreview(patch = {}) {
        Object.assign(uiState, patch);
        syncDynamicDom();
    }

    // CHAT_CHANGED 只卸载当前聊天的界面，数据库校验和素材预载由整个运行时共享。
    function unmount() {
        stopSlideshow();
        particles?.stop?.();
        particles = null;
        stopAcuObserver();
        doc?.removeEventListener('keydown', handleKeydown);
        if (root) {
            root.removeEventListener('click', handleClick);
            root.removeEventListener('pointermove', handlePointerMove);
            root.remove();
            root = null;
        }
        doc?.getElementById(WELCOME_STYLE_ID)?.remove();
        autoOpened = false;
        entry = 'start';
        apiGuideAutoPrompted = false;
        apiGuideDismissed = false;
        difficulty = 'standard';
    }

    function destroy() {
        destroyed = true;
        bootPreparation = null;
        dbCheckStarted = false;
        assetPreloadStarted = false;
        assetPreloadRunId += 1;
        Object.assign(uiState, initialPreloadState);
        unmount();
    }

    return {
        open,
        close,
        autoOpen,
        setEntry,
        unmount,
        destroy,
        runDatabaseGuard,
        prepareBeforeOpen,
        isBootPreloadReady,
        setUiStateForPreview,
        getState: () => ({
            open: root?.dataset.open === '1',
            difficulty,
            ...uiState,
        }),
    };
}
