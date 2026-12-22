// 独立游戏质感开局欢迎舞台（参考 The Long Dark / Frostpunk / This War of Mine 主菜单架构）：
// 全幅无边框动态视差场景 + 60fps 寒灰飘雪与微光余烬粒子画布 + 无描边冷灰雪白质感菜单；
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
    getUiMetalTexUrl,
    getWelcomeHeroUrl,
    shelterCrestImg,
} from './camp-panel-icons.js';
import { preloadSurvivalCoreAssets } from '../../survival/asset-preloader.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';

export const WELCOME_ROOT_ID = 'igs-survival-welcome';
export const WELCOME_STYLE_ID = 'igs-survival-welcome-style';
const API_PRESET_CONFIRMED_KEY = 'igs.survival.welcome.dbApiConfirmed.v1';

const METAL_TEX = getUiMetalTexUrl();

const WELCOME_SLIDE_INTERVAL_MS = 6800;
const WELCOME_SLIDES = Object.freeze([
    { id: 'cold_night_shelter', label: '寒夜避难所', url: SURVIVAL_BG_ASSETS.cold_night_shelter || getWelcomeHeroUrl(), pos: '62% center' },
    { id: 'brick_kiln_camp', label: '旧砖窑避难所', url: SURVIVAL_BG_ASSETS.brick_kiln_camp || getWelcomeHeroUrl(), pos: '56% center' },
    { id: 'ash_highway', label: '旧国道废墟', url: SURVIVAL_BG_ASSETS.ash_highway || getWelcomeHeroUrl(), pos: '58% center' },
    { id: 'rusted_outpost', label: '红砖五金厂', url: SURVIVAL_BG_ASSETS.rusted_outpost || getWelcomeHeroUrl(), pos: '54% center' },
    { id: 'forest_ruins', label: '枯林水井谷', url: SURVIVAL_BG_ASSETS.forest_ruins || getWelcomeHeroUrl(), pos: '60% center' },
    { id: 'abandoned_clinic', label: '废墟社区诊所', url: SURVIVAL_BG_ASSETS.abandoned_clinic || getWelcomeHeroUrl(), pos: '52% center' },
    { id: 'raider_ambush', label: '铁锈帮封锁线', url: SURVIVAL_BG_ASSETS.raider_ambush || getWelcomeHeroUrl(), pos: '56% center' },
    { id: 'ruined_supermarket', label: '废弃超市', url: SURVIVAL_BG_ASSETS.ruined_supermarket || getWelcomeHeroUrl(), pos: '58% center' },
]);

const DIFFICULTY_META = Object.freeze([
    {
        id: 'relaxed',
        label: '休整',
        mult: '1.2×',
        tip: '产出 1.2× · 消耗 0.85× · 威胁 0.8× · 初始士气 70',
    },
    {
        id: 'standard',
        label: '标准',
        mult: '1.0×',
        tip: '产出 1.0× · 消耗 1.0× · 威胁 1.0× · 初始士气 62',
    },
    {
        id: 'hard',
        label: '焦土',
        mult: '0.9×',
        tip: '产出 0.9× · 消耗 1.15× · 威胁 1.2× · 初始士气 56',
    },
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
/* 打开数据库插件 V2 面板（z-index: 9000）时自动让位层级，保持背景舞台可见 */
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] { z-index: 8000; }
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
  inset: -6%;
  background-size: cover;
  background-position: 60% center;
  opacity: 0;
  filter: contrast(1.09) saturate(0.72) brightness(0.86) hue-rotate(-5deg);
  transform: translate3d(calc(var(--px) * -0.5), calc(var(--py) * -0.38), 0) scale(1.06);
  transition: opacity 2.2s cubic-bezier(0.37, 0, 0.63, 1);
  will-change: transform, opacity;
}
#${WELCOME_ROOT_ID} .igs-wlc-bg-layer[data-active="1"] {
  opacity: 1;
  z-index: 1;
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

/* 右下角极克制胶片场景进度条与地名签（点击可手动切图） */
#${WELCOME_ROOT_ID} .igs-wlc-reel {
  position: absolute;
  right: clamp(28px, 5vw, 72px);
  bottom: clamp(28px, 5.4vh, 62px);
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: auto;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-meta {
  display: inline-flex;
  align-items: baseline;
  gap: 10px;
  color: rgba(232, 238, 246, 0.74);
  font-size: 11.5px;
  letter-spacing: 0.14em;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.78);
  transition: opacity 0.45s ease;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-num {
  font-variant-numeric: tabular-nums;
  color: rgba(214, 224, 236, 0.48);
  font-size: 10.5px;
  letter-spacing: 0.18em;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-name {
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 13px;
  color: rgba(238, 243, 249, 0.86);
  letter-spacing: 0.16em;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-bars {
  display: flex;
  align-items: center;
  gap: 5px;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-btn {
  width: 22px;
  height: 12px;
  padding: 5px 0;
  background: transparent;
  display: flex;
  align-items: center;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-track {
  position: relative;
  display: block;
  width: 100%;
  height: 2px;
  background: rgba(226, 234, 244, 0.2);
  overflow: hidden;
  border-radius: 1px;
  transition: background 0.2s ease, transform 0.2s ease;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-btn:hover .igs-wlc-reel-track {
  background: rgba(226, 234, 244, 0.44);
  transform: scaleY(1.4);
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  background: linear-gradient(90deg, rgba(235, 241, 248, 0.72), #ffffff);
  box-shadow: 0 0 8px rgba(232, 240, 250, 0.45);
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-btn[data-active="1"] .igs-wlc-reel-fill {
  animation: igs-wlc-reel-progress ${WELCOME_SLIDE_INTERVAL_MS}ms linear forwards;
}
#${WELCOME_ROOT_ID} .igs-wlc-reel-btn[data-passed="1"] .igs-wlc-reel-fill {
  width: 100%;
  background: rgba(226, 234, 244, 0.48);
  box-shadow: none;
}
@keyframes igs-wlc-reel-progress {
  0% { width: 0%; }
  100% { width: 100%; }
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
    linear-gradient(96deg, rgba(6, 9, 14, 0.92) 0%, rgba(7, 10, 16, 0.72) 32%, rgba(7, 10, 16, 0.18) 62%, rgba(5, 8, 12, 0.42) 100%),
    linear-gradient(180deg, rgba(6, 9, 14, 0.56) 0%, transparent 26%, transparent 66%, rgba(5, 7, 11, 0.9) 100%);
}
#${WELCOME_ROOT_ID} .igs-wlc-grain {
  position: absolute;
  inset: 0;
  opacity: 0.06;
  background: url("${METAL_TEX}") repeat;
  background-size: 240px 240px;
  mix-blend-mode: overlay;
}

/* ====== 同行独立生存游戏主菜单构图：左上角标题，左下角纵向无框主菜单，右侧全幅留给动态场景 ====== */
#${WELCOME_ROOT_ID} .igs-wlc-shell {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  padding: clamp(36px, 6.2vh, 76px) clamp(32px, 6.4vw, 96px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
  pointer-events: none;
}
#${WELCOME_ROOT_ID} .igs-wlc-brand,
#${WELCOME_ROOT_ID} .igs-wlc-menu {
  pointer-events: auto;
  transform: translate3d(calc(var(--px) * 0.12), calc(var(--py) * 0.08), 0);
  transition: transform 0.2s ease-out;
}

/* 左上角游戏主标题（纯冷雪白金属渐层 + 无描边徽章，零副标题/注释字） */
#${WELCOME_ROOT_ID} .igs-wlc-brand {
  display: flex;
  align-items: center;
  gap: 18px;
}
#${WELCOME_ROOT_ID} .igs-wlc-crest {
  flex-shrink: 0;
  filter: saturate(0.76) contrast(1.08) drop-shadow(0 10px 26px rgba(0, 0, 0, 0.88));
}
#${WELCOME_ROOT_ID} h1 {
  margin: 0;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: clamp(38px, 4.9vw, 64px);
  font-weight: 400;
  letter-spacing: 0.22em;
  line-height: 1.06;
  background: linear-gradient(180deg, #ffffff 0%, #e4eaf2 62%, #a8b5c6 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.9));
}

/* 左下角纵向主菜单（零描边、零表单感、纯层次光影与微动效） */
#${WELCOME_ROOT_ID} .igs-wlc-menu {
  width: min(368px, 100%);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

#${WELCOME_ROOT_ID} button {
  appearance: none;
  border: none;
  outline: none;
  font: inherit;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  border-radius: 2px;
  background: transparent;
  color: #e9eef4;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease, color 0.18s ease, box-shadow 0.22s ease, opacity 0.18s ease;
}
#${WELCOME_ROOT_ID} button:active:not(:disabled) {
  transform: translateY(1px);
}
#${WELCOME_ROOT_ID} button:focus-visible {
  box-shadow: 0 0 0 2px rgba(240, 245, 252, 0.72);
}
#${WELCOME_ROOT_ID} button:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

/* 开局基础地图与角色素材优先预载进度条（未就绪前锁定「开始求生」，避免进捏人缺素材） */
#${WELCOME_ROOT_ID} .igs-wlc-preload {
  width: 100%;
  margin-bottom: 10px;
  padding: 10px 13px 11px;
  border-radius: 2px;
  background: rgba(11, 15, 22, 0.72);
  backdrop-filter: blur(12px);
  box-shadow: inset 3px 0 0 #c83e36, 0 12px 28px rgba(0, 0, 0, 0.48);
  transition: box-shadow 0.35s ease, opacity 0.35s ease;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="ready"] {
  box-shadow: inset 3px 0 0 #62c598, 0 10px 24px rgba(0, 0, 0, 0.42);
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="partial"] {
  box-shadow: inset 3px 0 0 #d8a354, 0 10px 24px rgba(0, 0, 0, 0.42);
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 7px;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 12px;
  letter-spacing: 0.06em;
  color: rgba(232, 238, 246, 0.88);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #e05a47;
  box-shadow: 0 0 8px rgba(224, 90, 71, 0.85);
  animation: igs-wlc-pulse 1.3s ease-in-out infinite;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="ready"] .igs-wlc-preload-dot {
  background: #62c598;
  box-shadow: 0 0 8px rgba(98, 197, 152, 0.72);
  animation: none;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="partial"] .igs-wlc-preload-dot {
  background: #d8a354;
  box-shadow: 0 0 8px rgba(216, 163, 84, 0.72);
  animation: none;
}
@keyframes igs-wlc-pulse {
  0%, 100% { opacity: 0.45; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.15); }
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-stat {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.08em;
  color: rgba(214, 224, 238, 0.74);
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-retry {
  padding: 1px 6px;
  border-radius: 2px;
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: #f3d7a3;
  background: rgba(216, 163, 84, 0.16);
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-retry:hover {
  background: rgba(216, 163, 84, 0.3);
  color: #fff;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-track {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: 1px;
  background: rgba(225, 233, 244, 0.12);
  overflow: hidden;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload-fill {
  position: relative;
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #b83730 0%, #e06346 58%, #f3d5bd 100%);
  box-shadow: 0 0 12px rgba(224, 99, 70, 0.55);
  transition: width 0.28s cubic-bezier(0.22, 1, 0.36, 1), background 0.35s ease;
  overflow: hidden;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="loading"] .igs-wlc-preload-fill::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(105deg, transparent 20%, rgba(255, 255, 255, 0.52) 50%, transparent 80%);
  animation: igs-wlc-bar-sheen 1.4s linear infinite;
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="ready"] .igs-wlc-preload-fill {
  background: linear-gradient(90deg, #3c9c74 0%, #62c598 65%, #b8f0d6 100%);
  box-shadow: 0 0 10px rgba(98, 197, 152, 0.45);
}
#${WELCOME_ROOT_ID} .igs-wlc-preload[data-state="partial"] .igs-wlc-preload-fill {
  background: linear-gradient(90deg, #a87b34 0%, #d8a354 65%, #f5deb0 100%);
  box-shadow: 0 0 10px rgba(216, 163, 84, 0.45);
}
@keyframes igs-wlc-bar-sheen {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn[data-preload-locked="1"] {
  background: linear-gradient(135deg, rgba(164, 174, 188, 0.32) 0%, rgba(114, 126, 144, 0.28) 100%);
  color: rgba(232, 238, 246, 0.72);
  font-size: 16px;
  letter-spacing: 0.14em;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 10px 26px rgba(0, 0, 0, 0.48);
  opacity: 0.92;
}

/* 主入口：开始求生（无描边高质感实色冰白/深绯微光板 + 扫光） */
#${WELCOME_ROOT_ID} .igs-wlc-start-btn {
  width: 100%;
  padding: 17px 24px;
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 21px;
  font-weight: 400;
  letter-spacing: 0.24em;
  color: #0b0e14;
  background: linear-gradient(135deg, #f5f7fa 0%, #dde4ee 58%, #c7d1df 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    0 16px 40px rgba(0, 0, 0, 0.68),
    0 2px 12px rgba(208, 222, 240, 0.16);
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  background: #c83e36;
  transition: width 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn::after {
  content: "";
  position: absolute;
  top: -20%;
  left: -45%;
  width: 36%;
  height: 140%;
  background: linear-gradient(105deg, transparent 0%, rgba(255, 255, 255, 0.62) 50%, transparent 100%);
  transform: skewX(-18deg);
  transition: left 0.58s cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn:hover:not(:disabled) {
  transform: translateX(4px);
  background: linear-gradient(135deg, #ffffff 0%, #e9eef6 60%, #d6dfe9 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 20px 48px rgba(0, 0, 0, 0.76),
    0 0 28px rgba(226, 236, 248, 0.24);
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn:hover:not(:disabled)::before {
  width: 6px;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn:hover:not(:disabled)::after {
  left: 118%;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-arrow {
  font-family: ${IGS_UI_FONT_SANS};
  font-size: 16px;
  letter-spacing: 0;
  color: #c83e36;
  transition: transform 0.2s ease;
}
#${WELCOME_ROOT_ID} .igs-wlc-start-btn:hover:not(:disabled) .igs-wlc-start-arrow {
  transform: translateX(4px);
}

/* 难度行：经典 PC 游戏无边框分段选档 */
#${WELCOME_ROOT_ID} .igs-wlc-difficulties {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  padding: 5px;
  margin-bottom: 4px;
  border-radius: 2px;
  background: rgba(14, 18, 26, 0.62);
  backdrop-filter: blur(12px);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.44);
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-desc {
  margin: 0 0 8px;
  padding: 4px 8px;
  font-size: 11.5px;
  line-height: 1.45;
  letter-spacing: 0.03em;
  color: rgba(218, 228, 240, 0.78);
  text-align: center;
  background: rgba(12, 16, 24, 0.48);
  border-radius: 2px;
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-btn {
  padding: 11px 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  color: rgba(214, 222, 232, 0.54);
  background: transparent;
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-name {
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 15px;
  letter-spacing: 0.14em;
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-mult {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-btn:hover {
  color: #eef3f8;
  background: rgba(255, 255, 255, 0.06);
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-btn[aria-pressed="true"] {
  color: #ffffff;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.06) 100%);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.38);
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-btn[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  left: 22%;
  right: 22%;
  bottom: 0;
  height: 2px;
  background: #d2443b;
  box-shadow: 0 0 10px rgba(210, 68, 59, 0.75);
}
#${WELCOME_ROOT_ID} .igs-wlc-diff-btn[aria-pressed="true"] .igs-wlc-diff-mult {
  opacity: 1;
  color: #cfd9e6;
}

/* 纵向次级菜单项（数据库 API 预设 / 返回酒馆）：无边框、左侧滑入亮条 + 渐隐雾底 */
#${WELCOME_ROOT_ID} .igs-wlc-nav-btn {
  width: 100%;
  padding: 13px 16px 13px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 14.5px;
  letter-spacing: 0.14em;
  color: rgba(226, 233, 242, 0.78);
  background: linear-gradient(90deg, rgba(16, 21, 30, 0.52) 0%, rgba(16, 21, 30, 0.14) 78%, transparent 100%);
  backdrop-filter: blur(8px);
}
#${WELCOME_ROOT_ID} .igs-wlc-nav-btn::before {
  content: "";
  position: absolute;
  left: 0;
  top: 22%;
  bottom: 22%;
  width: 2px;
  background: rgba(236, 242, 248, 0.22);
  transition: all 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}
#${WELCOME_ROOT_ID} .igs-wlc-nav-btn:hover {
  color: #ffffff;
  transform: translateX(5px);
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.13) 0%, rgba(255, 255, 255, 0.03) 76%, transparent 100%);
}
#${WELCOME_ROOT_ID} .igs-wlc-nav-btn:hover::before {
  top: 12%;
  bottom: 12%;
  width: 3px;
  background: #d2443b;
  box-shadow: 0 0 10px rgba(210, 68, 59, 0.75);
}
#${WELCOME_ROOT_ID} .igs-wlc-nav-btn--quiet {
  color: rgba(196, 206, 220, 0.62);
  background: linear-gradient(90deg, rgba(14, 18, 26, 0.34) 0%, transparent 80%);
}
#${WELCOME_ROOT_ID} .igs-wlc-api-btn-left {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
#${WELCOME_ROOT_ID} .igs-wlc-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #e05246;
  box-shadow: 0 0 10px rgba(224, 82, 70, 0.85);
}
#${WELCOME_ROOT_ID} .igs-wlc-status-dot[data-ready="1"] {
  background: #4fc986;
  box-shadow: 0 0 10px rgba(79, 201, 134, 0.82);
}
#${WELCOME_ROOT_ID} .igs-wlc-api-tag {
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: #ea8880;
}
#${WELCOME_ROOT_ID} .igs-wlc-api-tag[data-ready="1"] {
  color: #7ee0aa;
}

/* ====== 无描边深雾磨砂遮罩层（加载必要数据 / 提示刷新 / API 预设引导） ====== */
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
  border-radius: 3px;
  background: linear-gradient(180deg, rgba(19, 24, 33, 0.94) 0%, rgba(11, 14, 20, 0.97) 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 34px 90px rgba(0, 0, 0, 0.88);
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
#${WELCOME_ROOT_ID} .igs-wlc-btn-primary {
  background: linear-gradient(135deg, #f3f6fa 0%, #d8e1ec 100%);
  color: #0b0e14;
  font-weight: 600;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.52);
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, #ffffff 0%, #e7eef6 100%);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.64);
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-crimson {
  background: linear-gradient(135deg, #d1433a 0%, #a52d26 100%);
  color: #ffffff;
  font-weight: 600;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.52);
}
#${WELCOME_ROOT_ID} .igs-wlc-btn-crimson:hover:not(:disabled) {
  background: linear-gradient(135deg, #e04d44 0%, #b8332b 100%);
}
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
#${WELCOME_ROOT_ID}[data-acu-configuring="1"] .igs-wlc-acu-banner { display: flex; }

@media (max-width: 760px) {
  #${WELCOME_ROOT_ID} .igs-wlc-reel { display: none; }
}
@media (max-width: 640px) {
  #${WELCOME_ROOT_ID} .igs-wlc-shell { padding: 28px 22px; }
  #${WELCOME_ROOT_ID} .igs-wlc-brand { gap: 12px; }
  #${WELCOME_ROOT_ID} .igs-wlc-crest { width: 52px !important; height: 52px !important; }
  #${WELCOME_ROOT_ID} .igs-wlc-menu { width: 100%; }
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
    let difficulty = 'standard';
    let particles = null;
    let acuObserver = null;
    let slideIndex = 0;
    let activeSlot = 0;
    let slideTimer = null;
    let preloadTimer = null;
    let dbCheckStarted = false;
    let assetPreloadStarted = false;
    let assetPreloadRunId = 0;
    let apiGuideAutoPrompted = false;
    let apiGuideDismissed = false;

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
        // 'idle' | 'loading' | 'ready' | 'partial'
        preloadState: 'idle',
        preloadLabel: '准备预载基础地图与角色素材',
        preloadDone: 0,
        preloadTotal: 0,
        preloadFailed: 0,
        preloadPct: 0,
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
            if (autoPrompt && !apiGuideAutoPrompted && !apiGuideDismissed && uiState.dbMaskMode === 'idle') {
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
            return Boolean(el.querySelector?.('.acu-v2-shell, .acu-v2-backdrop, [data-acu-shell-open="1"]') || el.offsetParent !== null);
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
            btn.setAttribute('aria-pressed', String(btn.dataset.difficulty === difficulty));
        });
        const diffDescEl = root.querySelector('[data-wlc-diff-desc]');
        if (diffDescEl) {
            const meta = DIFFICULTY_META.find((d) => d.id === difficulty) || DIFFICULTY_META[1];
            diffDescEl.textContent = meta?.tip || '';
        }

        const preloadBox = root.querySelector('[data-wlc-preload-box]');
        if (preloadBox) {
            const showPreload = uiState.preloadState !== 'idle';
            preloadBox.style.display = showPreload ? '' : 'none';
            preloadBox.dataset.state = uiState.preloadState;
            const labelEl = preloadBox.querySelector('[data-wlc-preload-label]');
            const statEl = preloadBox.querySelector('[data-wlc-preload-stat]');
            const fillEl = preloadBox.querySelector('[data-wlc-preload-fill]');
            const retryBtn = preloadBox.querySelector('[data-wlc-preload-retry]');
            if (labelEl) labelEl.textContent = uiState.preloadLabel || '';
            if (statEl) {
                statEl.textContent = uiState.preloadTotal > 0
                    ? `${uiState.preloadDone}/${uiState.preloadTotal} · ${uiState.preloadPct}%`
                    : `${uiState.preloadPct}%`;
            }
            if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, Number(uiState.preloadPct) || 0))}%`;
            if (retryBtn) retryBtn.style.display = uiState.preloadState === 'partial' ? '' : 'none';
        }

        const startBtn = root.querySelector('[data-welcome-start]');
        if (startBtn) {
            const lockedByPreload = uiState.preloadState === 'loading';
            startBtn.disabled = lockedByPreload;
            startBtn.dataset.preloadLocked = lockedByPreload ? '1' : '0';
            const textEl = startBtn.querySelector('[data-welcome-start-text]');
            const arrowEl = startBtn.querySelector('.igs-wlc-start-arrow');
            if (textEl) {
                textEl.textContent = lockedByPreload
                    ? `正在准备基础素材… ${uiState.preloadPct}%`
                    : '开始求生';
            }
            if (arrowEl) {
                arrowEl.textContent = lockedByPreload ? '···' : '→';
            }
        }

        const dot = root.querySelector('[data-wlc-api-dot]');
        const tag = root.querySelector('[data-wlc-api-tag]');
        if (dot) dot.dataset.ready = uiState.apiConfirmed ? '1' : '0';
        if (tag) {
            tag.dataset.ready = uiState.apiConfirmed ? '1' : '0';
            tag.textContent = uiState.apiConfirmed
                ? (uiState.apiPresetLabel || '已配置')
                : '待配置';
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
              <button type="button" class="igs-wlc-btn-primary" data-welcome-open-acu-api>前往配置 API →</button>
              <button type="button" class="igs-wlc-btn-slate" data-welcome-probe-api ${uiState.apiProbeState === 'testing' ? 'disabled' : ''}>${uiState.apiProbeState === 'testing' ? '检测中…' : '测试连通'}</button>
            </div>
            <div class="igs-wlc-dialog-actions" style="margin-top:-2px;">
              <button type="button" class="igs-wlc-btn-slate" data-welcome-confirm-api>${uiState.apiGuideFromStart ? '已配置，直接启程' : '标记为已配置'}</button>
              ${uiState.apiGuideFromStart ? '<button type="button" class="igs-wlc-btn-text" style="flex:1;" data-welcome-skip-start>暂不配置，继续开始</button>' : ''}
            </div>
          </div>
        `;
    }

    async function runDatabaseGuard({ force = false } = {}) {
        if (destroyed || (skipAutoDbCheck && !force)) return { ok: true, skipped: true };
        if (dbCheckStarted && !force) return { ok: true, reused: true };
        dbCheckStarted = true;
        uiState.dbMaskMode = 'loading';
        uiState.dbProgressText = '正在校验数据库组件版本';
        uiState.dbErrorText = '';
        syncDynamicDom();

        try {
            const res = await checkDatabasePlugin(global, {
                requiredVersion: requiredDbVersion,
                repoUrl: BOUND_DB_PLUGIN_REPO_URL,
                onProgress: ({ detail }) => {
                    if (destroyed) return;
                    if (detail) {
                        uiState.dbProgressText = detail;
                        syncDynamicDom();
                    }
                },
            });
            if (destroyed) return res;
            if (res?.ok && !res.needsReload) {
                uiState.dbMaskMode = 'idle';
                refreshApiPresetStatus({ autoPrompt: true });
                syncDynamicDom();
                return res;
            }
            if (res?.ok && res.needsReload) {
                const disabledNote = Array.isArray(res.disabledOldNames) && res.disabledOldNames.length
                    ? `，已停用旧版（${res.disabledOldNames.join('、')}）`
                    : '';
                uiState.dbMaskMode = 'needs-reload';
                uiState.dbResultText = `已加载最新数据库插件 v${res.installedVersion || requiredDbVersion}${disabledNote}，请刷新页面生效。`;
                syncDynamicDom();
                return res;
            }
            if (res?.reason === 'host-api-unavailable') {
                uiState.dbMaskMode = 'idle';
                refreshApiPresetStatus({ autoPrompt: true });
                syncDynamicDom();
                return { ok: true, needsReload: false, skipped: true };
            }
            uiState.dbMaskMode = 'error';
            uiState.dbErrorText = res?.message || `需安装或更新最新数据库插件（v${requiredDbVersion}+）。`;
            syncDynamicDom();
            return res;
        } catch (err) {
            if (destroyed) return { ok: false };
            uiState.dbMaskMode = 'error';
            uiState.dbErrorText = String(err?.message || err || '加载必要数据时出现异常');
            syncDynamicDom();
            return { ok: false, error: err };
        }
    }

    async function runCoreAssetPreload({ force = false } = {}) {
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
                onProgress: (info) => {
                    if (destroyed || myRunId !== assetPreloadRunId || !info) return;
                    if (info.state) uiState.preloadState = info.state;
                    if (typeof info.label === 'string') uiState.preloadLabel = info.label;
                    if (Number.isFinite(Number(info.done))) uiState.preloadDone = Number(info.done);
                    if (Number.isFinite(Number(info.total))) uiState.preloadTotal = Number(info.total);
                    if (Number.isFinite(Number(info.failed))) uiState.preloadFailed = Number(info.failed);
                    if (Number.isFinite(Number(info.pct))) uiState.preloadPct = Number(info.pct);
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

    function launchCreator() {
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

    function updateSlideReelDom() {
        if (!root) return;
        const slide = WELCOME_SLIDES[slideIndex] || WELCOME_SLIDES[0];
        const numEl = root.querySelector('[data-wlc-reel-num]');
        const nameEl = root.querySelector('[data-wlc-reel-name]');
        if (numEl) {
            numEl.textContent = `${String(slideIndex + 1).padStart(2, '0')} / ${String(WELCOME_SLIDES.length).padStart(2, '0')}`;
        }
        if (nameEl) {
            nameEl.textContent = slide?.label || '';
        }
        root.querySelectorAll('[data-wlc-slide-idx]').forEach((btn) => {
            const idx = Number(btn.dataset.wlcSlideIdx);
            const isAct = idx === slideIndex;
            btn.dataset.active = isAct ? '1' : '0';
            btn.dataset.passed = idx < slideIndex ? '1' : '0';
            btn.setAttribute('aria-current', isAct ? 'true' : 'false');
            // 重新触发当前条的平滑填充进度动画
            if (isAct) {
                const fill = btn.querySelector('.igs-wlc-reel-fill');
                if (fill) {
                    fill.style.animation = 'none';
                    void fill.offsetWidth;
                    fill.style.animation = '';
                }
            }
        });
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
        updateSlideReelDom();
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
        if (target.closest('[data-wlc-preload-retry]')) {
            void runCoreAssetPreload({ force: true });
            return;
        }
        const slideBtn = target.closest('[data-wlc-slide-idx]');
        if (slideBtn) {
            const idx = Number(slideBtn.dataset.wlcSlideIdx);
            if (Number.isInteger(idx) && idx !== slideIndex) {
                goToSlide(idx);
            }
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
            difficulty = choice.dataset.difficulty || 'standard';
            syncDynamicDom();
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
            <div class="igs-wlc-grain"></div>
          </div>
          <div class="igs-wlc-shell">
            <header class="igs-wlc-brand">
              ${shelterCrestImg(68, 'igs-wlc-crest')}
              <h1 id="igs-welcome-title">灰烬避难所</h1>
            </header>
            <nav class="igs-wlc-menu" aria-label="主菜单">
              <div class="igs-wlc-preload" data-wlc-preload-box data-state="idle" style="display:none;" role="status" aria-live="polite">
                <div class="igs-wlc-preload-head">
                  <span class="igs-wlc-preload-label">
                    <span class="igs-wlc-preload-dot" aria-hidden="true"></span>
                    <span data-wlc-preload-label>准备预载基础地图与角色素材</span>
                  </span>
                  <span class="igs-wlc-preload-stat">
                    <span data-wlc-preload-stat>0%</span>
                    <button type="button" class="igs-wlc-preload-retry" data-wlc-preload-retry style="display:none;">重试补载</button>
                  </span>
                </div>
                <div class="igs-wlc-preload-track" aria-hidden="true">
                  <div class="igs-wlc-preload-fill" data-wlc-preload-fill></div>
                </div>
              </div>
              <button type="button" class="igs-wlc-start-btn" data-welcome-start>
                <span data-welcome-start-text>开始求生</span>
                <span class="igs-wlc-start-arrow" aria-hidden="true">→</span>
              </button>
              <div class="igs-wlc-difficulties" role="group" aria-label="求生难度">
                ${DIFFICULTY_META.map((item) => `
                  <button type="button" class="igs-wlc-diff-btn" data-difficulty="${item.id}" aria-pressed="${item.id === difficulty ? 'true' : 'false'}" title="${escapeHtml(item.tip)}">
                    <span class="igs-wlc-diff-name">${escapeHtml(item.label)}</span>
                    <span class="igs-wlc-diff-mult">${escapeHtml(item.mult)}</span>
                  </button>
                `).join('')}
              </div>
              <div class="igs-wlc-diff-desc" data-wlc-diff-desc>${escapeHtml((DIFFICULTY_META.find((d) => d.id === difficulty) || DIFFICULTY_META[1]).tip)}</div>
              <button type="button" class="igs-wlc-nav-btn" data-welcome-open-guide>
                <span class="igs-wlc-api-btn-left">
                  <span class="igs-wlc-status-dot" data-wlc-api-dot data-ready="${uiState.apiConfirmed ? '1' : '0'}" aria-hidden="true"></span>
                  <span>数据库 API 预设</span>
                </span>
                <span class="igs-wlc-api-tag" data-wlc-api-tag data-ready="${uiState.apiConfirmed ? '1' : '0'}">${uiState.apiConfirmed ? '已配置' : '待配置'}</span>
              </button>
              <button type="button" class="igs-wlc-nav-btn igs-wlc-nav-btn--quiet" data-welcome-close>
                <span>返回酒馆</span>
              </button>
            </nav>
            <div class="igs-wlc-reel" aria-label="背景场景切换">
              <div class="igs-wlc-reel-meta">
                <span class="igs-wlc-reel-num" data-wlc-reel-num>01 / ${String(WELCOME_SLIDES.length).padStart(2, '0')}</span>
                <span class="igs-wlc-reel-name" data-wlc-reel-name>${escapeHtml(WELCOME_SLIDES[0]?.label || '')}</span>
              </div>
              <div class="igs-wlc-reel-bars" role="group" aria-label="选择背景场景">
                ${WELCOME_SLIDES.map((s, idx) => `
                  <button type="button" class="igs-wlc-reel-btn" data-wlc-slide-idx="${idx}" data-active="${idx === 0 ? '1' : '0'}" data-passed="0" aria-label="${escapeHtml(s.label)}" title="${escapeHtml(s.label)}">
                    <span class="igs-wlc-reel-track"><span class="igs-wlc-reel-fill"></span></span>
                  </button>
                `).join('')}
              </div>
            </div>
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

    function open() {
        if (destroyed) return { ok: false, reason: 'destroyed' };
        if (!doc?.body) return { ok: false, reason: 'dom-unavailable' };
        ensureMounted();
        root.dataset.open = '1';
        root.inert = false;
        root.removeAttribute('inert');
        root.removeAttribute('aria-hidden');
        const willRunDbGuard = !skipAutoDbCheck && typeof global?.fetch === 'function';
        refreshApiPresetStatus({ autoPrompt: !willRunDbGuard });
        syncDynamicDom();
        updateSlideReelDom();
        scheduleNextSlide();
        particles?.start?.();
        root.querySelector(`[data-difficulty="${difficulty}"]`)?.focus?.();
        if (willRunDbGuard) {
            void runDatabaseGuard({ force: false });
        }
        void runCoreAssetPreload({ force: false });
        return { ok: true };
    }

    function autoOpen(view, pending = false) {
        if (autoOpened || pending || !view?.ok || view.preview.started || view.preview.protagonist) return;
        autoOpened = true;
        open();
    }

    function setUiStateForPreview(patch = {}) {
        Object.assign(uiState, patch);
        syncDynamicDom();
    }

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
        dbCheckStarted = false;
        assetPreloadStarted = false;
        assetPreloadRunId += 1;
        apiGuideAutoPrompted = false;
        apiGuideDismissed = false;
        difficulty = 'standard';
    }

    function destroy() {
        destroyed = true;
        unmount();
    }

    return {
        open,
        close,
        autoOpen,
        unmount,
        destroy,
        runDatabaseGuard,
        setUiStateForPreview,
        getState: () => ({
            open: root?.dataset.open === '1',
            difficulty,
            ...uiState,
        }),
    };
}
