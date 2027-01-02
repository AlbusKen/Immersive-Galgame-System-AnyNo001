// 营地面板样式 V4：冷灰厚涂油画画布 × 骨白石膏笔触 × 无描边明度分层（去黄褐、去描边、去侧边色条，与油画沙盘/卡面风格统一）。

import {
    getPbrPedestalUrl,
    getUiMetalTexUrl,
    getUiOilBrushLightUrl,
    getUiOilCanvasDarkUrl,
    getUiOilSurfaceCardUrl,
    getWelcomeHeroUrl,
} from './camp-panel-icons.js';
import {
    IGS_UI_FONT_SANS,
    IGS_UI_FONT_SERIF,
} from '../../styles/ui-material.js';

export const CAMP_PANEL_STYLE_ID = 'igs-survival-camp-panel-style';
export const CAMP_PANEL_ROOT_ID = 'igs-survival-camp-panel';
export const CAMP_LAUNCHER_ID = 'igs-survival-camp-launcher';

const ASH_0 = '#090c11';
const ASH_1 = '#10151d';
const ASH_2 = '#171e29';
const ASH_3 = '#202938';
const BONE = '#e8edf5';
const BONE_SUB = '#b8c4d6';
const MUTED = '#7d8a9e';
const COPPER = 'rgba(232, 232, 232, 0.78)';
const COPPER_LIGHT = '#eceae4';
const GOOD = '#6fd19c';
const WARN = '#9aaef0';
const BAD = '#e06666';

const FONT_SERIF = IGS_UI_FONT_SERIF;
const FONT_NUM = IGS_UI_FONT_SANS;
const FONT_SANS = IGS_UI_FONT_SANS;

const METAL_TEX = getUiMetalTexUrl();
const OIL_DARK = getUiOilCanvasDarkUrl();
const OIL_CARD = getUiOilSurfaceCardUrl();
const OIL_LIGHT = getUiOilBrushLightUrl();
const PEDESTAL_BG = getPbrPedestalUrl();
const HERO_BG = getWelcomeHeroUrl();

export const CAMP_PANEL_CSS = `
/* ====== 营地悬浮快捷入口（锐角锻钢标牌） ====== */
/* R17：酒馆 style.css 给 html 加了 translateZ(0)，阅读器打开时 body 被固定、html 高度塌成 0，
   fixed 元素改以 html 为包含块，bottom 定位会被推到屏幕外；改用 top + 视口单位定位，两种包含块下位置一致。 */
#${CAMP_LAUNCHER_ID} {
  position: fixed;
  right: 16px;
  top: calc(100vh - 126px);
  top: calc(100dvh - 126px);
  transform: translateY(-100%);
  z-index: 2147482900;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px 7px 10px;
  
  
  border-radius: 6px;
  background: linear-gradient(180deg, rgba(18, 25, 33, 0.94), rgba(9, 14, 20, 0.97));
  backdrop-filter: blur(12px);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
  color: ${BONE};
  font-family: ${FONT_SANS};
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.3;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s ease, color 0.15s ease;
}
#${CAMP_LAUNCHER_ID}:hover {
  background: ${BONE};
  
  color: #0d131a;
}
#${CAMP_LAUNCHER_ID} .igs-camp-launcher-badge {
  padding: 1px 6px;
  
  background: rgba(117, 163, 217, 0.22);
  color: ${COPPER_LIGHT};
  font-family: ${FONT_NUM};
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
#${CAMP_LAUNCHER_ID} .igs-camp-hud-art {
  width: 22px;
  height: 22px;
  object-fit: contain;
}
@media (max-width: 640px) {
  #${CAMP_LAUNCHER_ID} { right: 10px; top: calc(100vh - 108px); top: calc(100dvh - 108px); padding: 6px 10px; font-size: 11.5px; }
}

/* ====== 面板根容器 ====== */
#${CAMP_PANEL_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483060;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background: rgba(5, 9, 13, 0.88);
  backdrop-filter: blur(8px);
  box-sizing: border-box;
  font-family: ${FONT_SANS};
  color: ${BONE};
  text-shadow: none;
  -webkit-font-smoothing: antialiased;
  user-select: none;
  -webkit-user-select: none;
}
#${CAMP_PANEL_ROOT_ID}[data-open="1"] { display: flex; }
#${CAMP_PANEL_ROOT_ID} * { box-sizing: border-box; }
#${CAMP_PANEL_ROOT_ID} :is(input, textarea, [contenteditable="true"], [contenteditable=""]) {
  user-select: text;
  -webkit-user-select: text;
}
#${CAMP_PANEL_ROOT_ID} :is(button, input, select, textarea), #${CAMP_LAUNCHER_ID} { border: 0; outline: none; }
#${CAMP_PANEL_ROOT_ID} :is(button, input, select, textarea, [tabindex]):focus-visible, #${CAMP_LAUNCHER_ID}:focus-visible { outline: none; box-shadow: 0 0 12px rgba(206, 224, 248, 0.72); }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar { width: 4px; height: 4px; }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar-track { background: transparent; }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar-thumb { background: rgba(180,200,220,.18); }
@supports not selector(::-webkit-scrollbar) {
  #${CAMP_PANEL_ROOT_ID} * { scrollbar-width: thin; scrollbar-color: rgba(180,200,220,.2) transparent; }
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-art-img {
  display: block;
  object-fit: contain;
  flex: 0 0 auto;
  user-select: none;
  -webkit-user-drag: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-crest {
  width: 34px;
  height: 34px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab-art {
  width: 16px;
  height: 16px;
  object-fit: contain;
  opacity: 0.88;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud-art {
  width: 17px;
  height: 17px;
  object-fit: contain;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.7));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mini-art {
  width: 15px;
  height: 15px;
  object-fit: contain;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-head-art {
  width: 22px;
  height: 22px;
  object-fit: contain;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-card-art {
  width: 64px;
  height: 64px;
  
  background: radial-gradient(circle at 50% 68%, rgba(117, 163, 217, 0.14), rgba(8, 12, 18, 0.92) 78%);
  object-fit: contain;
  padding: 4px;
}

/* ====== 主外壳（中性炭黑 + 可见 PBR 金属底纹） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
  position: relative;
  width: min(1400px, 100%);
  height: min(880px, calc(100vh - 24px));
  display: flex;
  flex-direction: column;
  
  border-radius: 6px;
  background: ${ASH_0};
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.9);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID}[data-primary="1"] {
  padding: 0;
  background: ${ASH_0};
  backdrop-filter: none;
}
#${CAMP_PANEL_ROOT_ID}[data-primary="1"] .igs-camp-shell {
  width: 100vw;
  max-width: 100vw;
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  
}

/* ====== 顶部冰汽建筑感指挥条（去圆角、去蓝黑、宋体标题 + 工业数字） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-header {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 12px;
  
  background:
    linear-gradient(180deg, rgba(12, 17, 24, 0.86) 0%, rgba(8, 12, 18, 0.92) 100%),
    url("${METAL_TEX}") repeat;
  background-blend-mode: multiply;
  background-size: auto, 280px 280px;
  position: relative;
  z-index: 40;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title-row {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 17px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: ${BONE};
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title-badges {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-clock-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  
  background: rgba(225, 232, 241, 0.06);
  color: ${BONE};
  font-family: ${FONT_NUM};
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-explore-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  color: ${GOOD};
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-status-dot {
  width: 6px;
  height: 6px;
  background: currentColor;
  box-shadow: 0 0 8px currentColor;
  flex: 0 0 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-explore-tag[data-busy="1"] {
  color: ${WARN};
}

/* 中央锐角下划线导航（彻底告别圆角胶囊！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-tabs {
  display: inline-flex;
  align-items: stretch;
  height: 54px;
  gap: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 0 18px;
  
  
  background: transparent;
  color: ${MUTED};
  font-family: ${FONT_SERIF};
  font-size: 14px;
  font-weight: 400;
  letter-spacing: 0.1em;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s ease, background 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab:hover {
  color: ${BONE};
  background: rgba(225, 232, 241, 0.05);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] {
  color: ${BONE};
  background: linear-gradient(180deg, rgba(196, 212, 232, 0.06) 0%, rgba(164, 186, 214, 0.18) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-tab-count {
  font-style: normal;
  font-family: ${FONT_NUM};
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${MUTED};
  padding-left: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] .igs-tab-count {
  color: ${COPPER_LIGHT};
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  flex-wrap: nowrap;
  min-width: 0;
}

/* ====== 底部冰汽风资源与维生条（单行紧贴底边，720p/800p 绝不换行挤占或裁切画面与按钮！） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  min-height: 40px;
  padding: 5px 10px;
  background:
    linear-gradient(180deg, rgba(11, 15, 22, 0.56) 0%, rgba(6, 9, 15, 0.70) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
  position: relative;
  z-index: 38;
  overflow: visible;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-metrics,
#${CAMP_PANEL_ROOT_ID} .igs-camp-resources {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 4px;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-resources {
  flex: 1 1 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px 2px 5px;
  background: transparent;
  font-size: 11.5px;
  line-height: 1.25;
  color: ${BONE};
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip:last-child {  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-label {
  color: #c6d2e2;
  font-size: 11.5px;
  font-weight: 500;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-val {
  font-family: ${FONT_NUM};
  font-weight: 600;
  font-size: 13px;
  letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
  color: #f2f6fc;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta {
  font-family: ${FONT_NUM};
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #9fb0c6;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta[data-sign="pos"] { color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta[data-sign="neg"] { color: ${BAD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-bar {
  display: inline-block;
  width: 36px;
  height: 5px;
  background: rgba(225, 232, 241, 0.12);
  overflow: hidden;
  vertical-align: middle;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-fill {
  display: block;
  height: 100%;
  background: ${GOOD};
  transition: width 0.25s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-fill[data-tier="warn"] { background: ${WARN}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-fill[data-tier="bad"] { background: ${BAD}; }

/* ====== 主体全幅 3D 沙盘视口 + 右侧悬浮磨砂建筑抽屉（彻底消除上下黑边空洞！） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-body {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  z-index: 2;
  overflow: hidden;
  background: ${ASH_0};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-pane {
  position: absolute;
  inset: 0;
  padding: 0;
  background: ${ASH_0};
  overflow: hidden;
  container-type: size;
  perspective: 1450px;
  perspective-origin: 38% 48%;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-backdrop {
  position: absolute;
  inset: -24px;
  background-size: cover;
  background-position: 36% center;
  filter: blur(18px) brightness(0.48) saturate(0.86);
  pointer-events: none;
  z-index: 0;
}

/* 沙盘顶部左右双列 HUD 容器（统一 flex 防重叠，绝不在抽屉收窄或中窄屏下互压） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-row {
  position: absolute;
  top: 14px;
  left: 16px;
  right: 16px;
  z-index: 120;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  pointer-events: none;
}
/* 沙盘左上角冰汽风悬浮任务与状态丝带（零封闭圆角盒，向右自然羽化！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top {
  position: static;
  flex: 1 1 240px;
  min-width: 0;
  max-width: min(440px, 54%);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  max-width: 100%;
  padding: 6px 18px 6px 12px;
  
  background: linear-gradient(90deg, rgba(9, 14, 20, 0.86) 0%, rgba(9, 14, 20, 0.65) 75%, transparent 100%);
  backdrop-filter: blur(8px);
  font-size: 11.5px;
  color: ${BONE_SUB};
}
#${CAMP_PANEL_ROOT_ID} .igs-legend-item strong {
  color: ${BONE};
  font-family: ${FONT_NUM};
  font-weight: 700;
  letter-spacing: 0.04em;
}
#${CAMP_PANEL_ROOT_ID} .igs-legend-sep {
  display: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cam-pill {
  padding: 1px 8px;
  
  border-radius: 6px;
  background: rgba(225, 232, 241, 0.1);
  color: ${BONE};
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cam-pill[data-active="0"] {
  background: transparent;
  color: ${MUTED};
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cam-pill:hover {
  background: ${BONE};
  color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-switch {
  display: inline-flex;
  align-items: center;
  
  background: rgba(9, 14, 19, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill {
  padding: 2px 9px;
  
  background: transparent;
  color: ${MUTED};
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 400;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: all 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill:hover {
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-active="1"] {
  background: ${BONE};
  color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-mode="desk"][data-active="1"] {
  background: #c1d7f0;
  color: #121922;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-quest-strip {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
  min-width: 0;
  max-width: 100%;
  padding: 6px 26px 6px 12px;
  
  background: linear-gradient(90deg, rgba(10, 15, 22, 0.9) 0%, rgba(10, 15, 22, 0.65) 78%, transparent 100%);
  backdrop-filter: blur(8px);
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: ${BONE};
}

/* 16:9 完整包含自适应等距据点舞台（桌面完整呈现，窄屏/竖屏纵向撑满全幅可左右平滑拖拽，彻底消灭上下空黑边！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-scroller {
  position: absolute;
  inset: 0;
  z-index: 2;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-iso-stage {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 2;
  width: min(100cqw, calc(100cqh * 16 / 9));
  max-width: 100%;
  max-height: 100%;
  min-width: 0;
  height: auto;
  aspect-ratio: 16 / 9;
  
  border-radius: 6px;
  overflow: hidden;
  background: ${ASH_0};
  transform: translate(-50%, -50%);
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-iso-stage[data-cam-3d="0"] {
  transform: translate(-50%, -50%);
}
/* 45° 电影级厚涂融地建筑与无框轻质标签 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-camp-terrain-bg {
  filter: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="morning"] .igs-camp-terrain-bg {
  filter: brightness(1.03) contrast(1.02) saturate(0.96);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="noon"] .igs-camp-terrain-bg {
  filter: brightness(1.08) contrast(1.04) saturate(1.02);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="dusk"] .igs-camp-terrain-bg {
  filter: brightness(0.96) contrast(1.06) saturate(1.12);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="night"] .igs-camp-terrain-bg {
  filter: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 94% 92% at 50% 50%, transparent 62%, rgba(5, 9, 13, 0.34) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-zone-id="kiln_yard"] .igs-painterly-atmosphere {
  background:
    radial-gradient(circle 22% at 50% 50%, rgba(152, 194, 239, 0.08), transparent 72%),
    radial-gradient(ellipse 94% 92% at 50% 50%, transparent 60%, rgba(5, 9, 13, 0.38) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="night"] .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 92% 90% at 50% 50%, transparent 56%, rgba(4, 6, 12, 0.34) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-zone-id="kiln_yard"][data-time-phase="night"] .igs-painterly-atmosphere {
  background:
    radial-gradient(circle 28% at 50% 50%, rgba(143, 186, 234, 0.18), transparent 70%),
    radial-gradient(ellipse 92% 90% at 50% 50%, transparent 54%, rgba(4, 6, 12, 0.36) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-anchor {
  transform: translate(-50%, -56%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node {
  width: 100%;
  gap: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node:hover {
  transform: translateY(-2px) scale(1.025);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-model-stage {
  width: 100% !important;
  height: auto !important;
  aspect-ratio: 1 / 1;
  align-items: center;
  justify-content: center;
  position: relative;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="oil"] .igs-painterly-lot-node[data-empty="0"][data-locked="0"] .igs-painterly-model-stage::before {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 9%;
  width: 78%;
  height: 24%;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(6, 10, 15, 0.56) 0%, rgba(6, 10, 15, 0.24) 52%, transparent 78%);
  pointer-events: none;
  z-index: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-empty="1"] .igs-painterly-model-stage {
  aspect-ratio: 1.9 / 1;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-model-img {
  width: 100%;
  height: 100%;
  max-width: none !important;
  object-fit: contain;
  position: relative;
  z-index: 1;
  filter: none;
  transition: transform 0.22s ease, filter 0.24s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-cam-3d="1"] .igs-iso-model-img {
  transform: translateZ(12px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="night"] .igs-iso-model-img {
  filter: brightness(0.68) contrast(1.1) saturate(0.88) hue-rotate(-8deg);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="night"] .igs-painterly-lot-node[data-building-kind="hearth"] .igs-iso-model-img {
  filter: brightness(0.96) contrast(1.12) saturate(1.14) drop-shadow(0 0 18px rgba(139, 182, 231, 0.32));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node:hover .igs-iso-model-img {
  filter: brightness(1.1) drop-shadow(0 0 12px rgba(225, 232, 241, 0.3));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-selected="1"] .igs-iso-model-img {
  filter: brightness(1.12) drop-shadow(0 0 16px rgba(137, 181, 230, 0.62));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-model-img.igs-iso-locked-img {
  height: 100%;
  opacity: 0.92;
  filter: none;
}
/* 极简无框《极乐迪斯科》微光圆点 + 悬停优雅浮现宋体引注（默认零常驻黑框与角标，95% 纯粹欣赏油画！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-top: -12%;
  border-radius: 50%;
  
  background: rgba(12, 17, 24, 0.72);
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.9);
  position: relative;
  z-index: 6;
  transition: transform 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="run"] {
  
  background: rgba(141, 184, 232, 0.92);
  box-shadow: 0 0 10px rgba(148, 190, 237, 0.78), 0 0 14px rgba(148, 190, 237, 0.16);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="build"] {
  
  background: ${COPPER};
  box-shadow: 0 0 12px rgba(137, 181, 230, 0.86);
  animation: igsFxBeaconPulse 1.5s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="idle"] {
  
  background: rgba(120, 128, 136, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="empty"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="locked"] {
  opacity: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node:hover .igs-oil-pip,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-selected="1"] .igs-oil-pip {
  transform: scale(1.25);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-plate {
  position: absolute;
  left: 50%;
  bottom: 4%;
  min-width: 0;
  max-width: 168px;
  margin-top: 0;
  padding: 3px 10px 4px;
  
  
  background: linear-gradient(90deg, rgba(9, 14, 19, 0.92) 0%, rgba(9, 14, 19, 0.8) 80%, rgba(9, 14, 19, 0.3) 100%);
  backdrop-filter: blur(6px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.78);
  opacity: 0;
  transform: translate(-50%, 4px);
  pointer-events: none;
  z-index: 12;
  transition: opacity 0.18s ease, transform 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-empty="1"] .igs-painterly-plate {
  bottom: -22px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node:hover .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-selected="1"] .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-building-project="1"] .igs-painterly-plate {
  opacity: 1;
  transform: translate(-50%, 0);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-lot-name {
  font-size: 11.5px;
  letter-spacing: 0.06em;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.96);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-lot-meta {
  font-size: 9.5px;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.96);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-empty-pad.igs-oil-survey-mark {
  width: 44px;
  height: 24px;
  
  background: radial-gradient(ellipse at center, rgba(137, 181, 230, 0.14), rgba(8, 12, 18, 0.16));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-pin-medallion {
  width: 28px;
  height: 28px;
  
  
  opacity: 0.9;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-pin-name {
  opacity: 0;
  transition: opacity 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-worker-pin:hover .igs-iso-pin-name {
  opacity: 1;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-roamer-avatar {
  width: 28px;
  height: 28px;
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-roamer-name {
  opacity: 0.85;
  font-size: 9px;
}

/* ====== 方案 3 融合态：营长指挥桌手绘牛皮纸布防图（multiply 正片叠底吃进纸纹 + 红铅笔勘测标） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-backdrop[data-view-mode="desk"] {
  filter: blur(22px) brightness(0.32) saturate(0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] {
  width: min(100cqw, calc(100cqh * 16 / 9));
  max-width: 100%;
  max-height: 100%;
  background: #0c1219;
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-camp-terrain-bg {
  filter: none !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 92% 92% at 50% 50%, transparent 66%, rgba(4, 8, 13, 0.45) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-anchor {
  transform: translate(-50%, -52%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-sketch-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0.92;
  filter: drop-shadow(0 1px 0 rgba(231, 239, 248, 0.16));
  transition: transform 0.2s ease, opacity 0.2s ease, filter 0.2s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-desk-sketch-img,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-desk-sketch-img {
  opacity: 1;
  transform: scale(1.06);
  filter: contrast(1.22) drop-shadow(0 0 6px rgba(158, 36, 24, 0.34));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-empty-mark {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  
  background: rgba(154, 44, 34, 0.05);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(146, 38, 28, 0.85);
  font-family: ${FONT_SERIF};
  font-size: 16px;
  font-weight: 400;
  transition: all 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-desk-empty-mark,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-desk-empty-mark {
  
  background: rgba(158, 35, 24, 0.14);
  transform: scale(1.1);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-locked-mark {
  width: 44px;
  height: 44px;
  
  background: repeating-linear-gradient(
    -45deg,
    transparent 0 6px,
    rgba(130, 42, 32, 0.22) 6px 8px
  );
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(120, 38, 28, 0.78);
  font-size: 16px;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-oil-pip {
  display: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-plate {
  position: relative;
  left: auto;
  bottom: auto;
  opacity: 0.94;
  transform: none;
  margin-top: -6%;
  padding: 1px 8px 2px;
  
  
  background: radial-gradient(ellipse 98% 92% at 50% 50%, rgba(207, 214, 222, 0.88) 45%, rgba(207, 214, 222, 0.45) 78%, transparent 100%);
  backdrop-filter: none;
  box-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-painterly-plate {
  opacity: 1;
  transform: none;
  
  background: rgba(216, 223, 232, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-lot-name {
  color: #151c26;
  text-shadow: none;
  font-size: 10.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-lot-meta {
  color: #223669;
  text-shadow: none;
  font-size: 9px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-running="1"] .igs-lot-meta {
  color: #8c281c;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-iso-pin-medallion,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-iso-roamer-avatar {
  width: 24px;
  height: 24px;
  
  box-shadow: 0 3px 8px rgba(16, 23, 31, 0.65);
  filter: contrast(1.06);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-iso-roamer-name {
  background: rgba(210, 216, 225, 0.88);
  
  color: #141c25;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-terrain-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  user-select: none;
  transition: filter 0.35s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="morning"] .igs-camp-terrain-bg { filter: brightness(0.96) contrast(1.06) saturate(0.98); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="noon"] .igs-camp-terrain-bg { filter: brightness(1.04) contrast(1.06) saturate(1.04); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="dusk"] .igs-camp-terrain-bg { filter: brightness(0.88) contrast(1.1) saturate(1.12); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="night"] .igs-camp-terrain-bg { filter: brightness(0.56) contrast(1.15) hue-rotate(-14deg) saturate(0.82); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-atmosphere:not(.igs-painterly-atmosphere) {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  background:
    radial-gradient(circle 26% at 50% 45%, rgba(146, 188, 236, 0.12), transparent 70%),
    radial-gradient(ellipse 88% 84% at 50% 48%, transparent 55%, rgba(6, 10, 15, 0.62) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="night"] .igs-iso-atmosphere {
  background:
    radial-gradient(circle 30% at 50% 46%, rgba(150, 192, 238, 0.25), transparent 72%),
    radial-gradient(ellipse 82% 80% at 50% 48%, rgba(10, 14, 24, 0.3) 38%, rgba(5, 6, 9, 0.76) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-painterly-atmosphere {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-fx-canvas {
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 65;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-band {
  position: absolute;
  right: 380px;
  bottom: 14px;
  z-index: 10;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-tag {
  padding: 3px 10px;
  
  
  background: rgba(8, 13, 19, 0.86);
  color: ${BONE_SUB};
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-buildings-layer,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roaming-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  transform-style: preserve-3d;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-buildings-layer { z-index: 24; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roaming-layer { z-index: 48; }

/* ====== 3D 地块节点与建筑 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-lot-anchor {
  position: absolute;
  transform: translate(-50%, -56%);
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
  transform-style: preserve-3d;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node {
  position: relative;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0;
  
  background: transparent;
  color: ${BONE};
  cursor: pointer;
  text-align: center;
  transform-style: preserve-3d;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover { transform: translateY(-4px) scale(1.04); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-plate {
  
  
  background: rgba(15, 21, 29, 0.96);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-model-img {
  filter: drop-shadow(0 0 12px rgba(225, 232, 241, 0.45)) drop-shadow(0 10px 14px rgba(0, 0, 0, 0.72));
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-model-stage {
  position: relative;
  width: 128px;
  height: 104px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transform-style: preserve-3d;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-stage { width: 148px; height: 120px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-empty="1"] .igs-iso-model-stage { width: 104px; height: 58px; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-ground-shadow {
  position: absolute;
  bottom: 4px; left: 50%;
  width: 82%; height: 24%;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.68) 0%, rgba(0, 0, 0, 0.2) 58%, transparent 78%);
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-empty="1"] .igs-iso-ground-shadow { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-model-img {
  position: relative;
  z-index: 2;
  width: auto;
  height: 100%;
  max-width: 142px;
  object-fit: contain;
  filter: drop-shadow(0 8px 12px rgba(0, 0, 0, 0.65));
  transition: transform 0.2s ease, filter 0.2s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-cam-3d="1"] .igs-iso-model-img { transform: translateZ(18px); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-img { max-width: 162px; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-model-img.igs-iso-locked-img { height: 82%; opacity: 0.85; filter: saturate(0.65) drop-shadow(0 5px 8px rgba(0,0,0,0.6)); }

/* 空地菱形标线 */
#${CAMP_PANEL_ROOT_ID} .igs-iso-empty-pad {
  width: 74px; height: 38px;
  
  background: radial-gradient(ellipse at center, rgba(225, 232, 241, 0.16), rgba(8, 12, 18, 0.28));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform: perspective(180px) rotateX(48deg) rotateZ(45deg);
  transition: all 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover .igs-iso-empty-pad,
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-empty-pad {
  
  background: radial-gradient(ellipse at center, rgba(225, 232, 241, 0.34), rgba(117, 163, 217, 0.16));
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-empty-plus {
  transform: rotateZ(-45deg);
  color: ${BONE};
  font-size: 18px;
  font-weight: 700;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9);
}

/* 锐角建筑底座铭牌 */
#${CAMP_PANEL_ROOT_ID} .igs-iso-plate {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  min-width: 78px;
  max-width: 122px;
  padding: 3px 10px 4px;
  
  border-radius: 6px;
  background: rgba(9, 14, 20, 0.88);
  backdrop-filter: blur(8px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.78);
  margin-top: -4px;
  position: relative;
  z-index: 4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-cam-3d="1"] .igs-iso-plate { transform: translateZ(28px); }
#${CAMP_PANEL_ROOT_ID} .igs-lot-lv-badge {
  position: absolute;
  right: 4px; bottom: 8px; z-index: 6;
  padding: 1px 6px;
  background: rgba(9, 14, 20, 0.94);
  
  color: ${BONE};
  font-family: ${FONT_NUM};
  font-size: 10px;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-lv-badge[data-lv="2"] {
  background: ${BONE};
  
  color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon {
  position: absolute;
  right: 6px; bottom: 8px; z-index: 6;
  width: 21px; height: 21px;
  
  background: ${ASH_1};
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon img { width: 100%; height: 100%; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-name {
  font-family: ${FONT_SERIF};
  font-size: 11.5px;
  font-weight: 400;
  letter-spacing: 0.04em;
  color: ${BONE};
  line-height: 1.2;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-meta { font-size: 9.5px; color: ${MUTED}; line-height: 1.15; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-running="1"] .igs-lot-meta { color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress { width: 100%; height: 2px; margin-top: 2px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress-bar { height: 100%; background: ${COPPER}; }

/* ====== 纯 CSS 建筑运行动画（0 SVG） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-fx { position: absolute; inset: 0; z-index: 5; pointer-events: none; overflow: visible; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-fire-glow { position: absolute; left: 50%; bottom: 24%; width: 52px; height: 34px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(156, 197, 241, 0.72) 0%, rgba(126, 171, 223, 0.3) 52%, transparent 75%); animation: igsFxFlicker 1.2s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember { position: absolute; bottom: 34%; width: 4px; height: 4px; border-radius: 50%; background: #cfe0f5; box-shadow: 0 0 8px #81aee1; animation: igsFxEmberRise 1.9s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e1 { left: 46%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e2 { left: 53%; animation-delay: 0.62s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e3 { left: 49%; animation-delay: 1.24s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-smoke { position: absolute; bottom: 58%; left: 52%; width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle, rgba(207, 213, 222, 0.42), transparent 72%); animation: igsFxSmokeRise 2.8s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-smoke.sm2 { left: 58%; animation-delay: 1.4s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-water-shimmer { position: absolute; left: 50%; bottom: 28%; width: 34px; height: 14px; transform: translateX(-50%); border-radius: 50%;  animation: igsFxRipple 2.2s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop { position: absolute; top: 26%; width: 4px; height: 6px; border-radius: 50%; background: #a8d8ea; animation: igsFxDropFall 1.7s ease-in infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop.d1 { left: 47%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop.d2 { left: 54%; animation-delay: 0.85s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-sun-aura { position: absolute; left: 50%; bottom: 24%; width: 58px; height: 28px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(121, 199, 147, 0.34), transparent 76%); animation: igsFxFlicker 2.4s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf { position: absolute; bottom: 34%; width: 5px; height: 5px; border-radius: 2px 50%; background: #8ed6a4; animation: igsFxEmberRise 2.6s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l1 { left: 38%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l2 { left: 52%; animation-delay: 0.9s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l3 { left: 63%; animation-delay: 1.7s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-forge-glow { position: absolute; left: 48%; bottom: 26%; width: 38px; height: 22px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(137, 181, 230, 0.62), transparent 72%); animation: igsFxFlicker 0.9s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark { position: absolute; bottom: 34%; width: 4px; height: 4px; border-radius: 50%; background: #d9e7f8; box-shadow: 0 0 6px #7face0; animation: igsFxSparkPop 1.3s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark.s1 { left: 44%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark.s2 { left: 58%; animation-delay: 0.65s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-searchlight { position: absolute; left: 50%; top: 22%; width: 82px; height: 26px; transform-origin: 0% 50%; background: linear-gradient(90deg, rgba(225, 232, 241, 0.56), rgba(225, 232, 241, 0.02)); clip-path: polygon(0 42%, 100% 0, 100% 100%, 0 58%); animation: igsFxSearchSweep 3.8s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-beacon { position: absolute; left: 52%; top: 18%; width: 7px; height: 7px; border-radius: 50%; background: ${BONE}; box-shadow: 0 0 12px 3px rgba(225, 232, 241, 0.68); animation: igsFxBeaconPulse 1.6s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-med-pulse { position: absolute; left: 50%; top: 38%; width: 24px; height: 24px; transform: translate(-50%, -50%); border-radius: 50%;  animation: igsFxRipple 2.4s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-lantern-glow { position: absolute; left: 44%; bottom: 36%; width: 28px; height: 28px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(154, 195, 240, 0.62) 0%, transparent 78%); animation: igsFxFlicker 1.8s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust { position: absolute; bottom: 22%; width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle, rgba(199, 205, 213, 0.5), transparent 72%); animation: igsFxSmokeRise 1.6s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust.d1 { left: 38%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust.d2 { left: 60%; animation-delay: 0.75s; }

/* ====== 派驻与闲逛幸存者 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-rail {
  position: absolute; left: 50%; top: 40%;
  transform: translate(-50%, -50%) translateZ(34px);
  display: flex; align-items: center; justify-content: center; gap: 5px;
  z-index: 16; pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-pin {
  pointer-events: auto; position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 0;  background: transparent; cursor: pointer; transition: transform 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-pin:hover { transform: scale(1.12); z-index: 20; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-medallion {
  position: relative; width: 38px; height: 38px; border-radius: 50%;
  
  background: ${ASH_2};
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.85);
  overflow: hidden; display: flex; align-items: center; justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-avatar-img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 14%; display: block; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-avatar-fallback { font-size: 13px; font-weight: 700; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-dot { position: absolute; right: 0; bottom: 0; width: 9px; height: 9px; border-radius: 50%; background: ${GOOD};  }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-dot[data-build="1"] { background: ${COPPER_LIGHT}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-name { padding: 1px 6px; background: rgba(8, 13, 19, 0.92);  color: ${BONE}; font-size: 9.5px; font-weight: 700; white-space: nowrap; }

#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer {
  position: absolute; transform: translate(-50%, -78%) translateZ(34px); pointer-events: auto;
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 0;  background: transparent; cursor: pointer;
  transition: left 0.24s linear, top 0.24s linear;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer:hover { z-index: 105 !important; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer:hover .igs-iso-roamer-avatar {  transform: scale(1.12); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-bubble {
  position: absolute; bottom: calc(100% + 5px); left: 50%; transform: translateX(-50%) scale(0.92);
  padding: 3px 9px;  
  background: rgba(9, 14, 20, 0.94); color: ${BONE};
  font-size: 10.5px; line-height: 1.35; white-space: nowrap; max-width: 170px; overflow: hidden; text-overflow: ellipsis;
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.76); opacity: 0; pointer-events: none; transition: opacity 0.22s ease, transform 0.22s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-bubble[data-show="1"] { opacity: 1; transform: translateX(-50%) scale(1); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-body { position: relative; display: flex; flex-direction: column; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-state="walking"] .igs-iso-roamer-body { animation: igsRoamerWalk 0.55s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-state="chatting"] .igs-iso-roamer-body { animation: igsPinBob 1.3s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-avatar {
  width: 36px; height: 36px; border-radius: 50%;
  
  background: ${ASH_2}; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.8);
  overflow: hidden; display: flex; align-items: center; justify-content: center;
  transition: transform 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-avatar {  }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-shadow { width: 24px; height: 7px; margin-top: -3px; border-radius: 50%; background: radial-gradient(ellipse at center, rgba(0,0,0,0.68), transparent 75%); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-name { padding: 1px 6px; background: rgba(8, 13, 19, 0.9);  color: ${BONE}; font-size: 9.5px; font-weight: 700; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-name {  }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="rally"] .igs-iso-roamer-avatar {  transform: scale(1.1); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="depart"] { transition: left 0.24s linear, top 0.24s linear, opacity 1.15s ease-in; opacity: 0.12; pointer-events: none; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="return"] .igs-iso-roamer-avatar {  }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="event-handle"] .igs-iso-roamer-avatar,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="interacting"] .igs-iso-roamer-avatar,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="patrol"] .igs-iso-roamer-avatar {
  
  box-shadow: 0 0 14px rgba(117, 163, 217, 0.34), 0 6px 16px rgba(0, 0, 0, 0.85);
  transform: scale(1.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="event-handle"] .igs-iso-bubble,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="interacting"] .igs-iso-bubble,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="patrol"] .igs-iso-bubble {
  
  
  background: rgba(9, 14, 20, 0.96);
  color: ${BONE};
  font-weight: 700;
}

/* 地图探险与紧急警报浮标（与左上 HUD 共享顶行 flex，抽屉展开自动限宽换行零重叠） */
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud {
  position: static;
  flex: 0 1 360px;
  min-width: 0;
  max-width: min(380px, 46%);
  margin-left: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; padding: 7px 13px;
  max-width: 100%; white-space: normal; text-align: left; line-height: 1.35; overflow-wrap: anywhere; word-break: break-word;
  background: rgba(58, 16, 14, 0.94); backdrop-filter: blur(10px);
  color: #e1e8f1; font-size: 11.5px; font-weight: 700; cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill[data-tone="warn"] {
   
  background: rgba(24, 32, 43, 0.92); color: #d9dfe8;
}
/* R21：告急补救建议浮层（挂在右上警报列下方，按配置推导出的派工 / 可建 / 缺料出路） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-panel {
  pointer-events: auto; display: flex; flex-direction: column; gap: 4px;
  width: min(340px, 100%); max-width: 100%; max-height: 46cqh; overflow-y: auto;
  padding: 9px 10px 10px; border-radius: 6px;
  background: rgba(12, 17, 24, 0.95); backdrop-filter: blur(12px);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.66);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-title { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; color: #9fb4cc; padding: 0 2px 3px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-item {
  display: flex; align-items: flex-start; gap: 7px; width: 100%; text-align: left;
  padding: 6px 8px; border: 0; border-radius: 4px; background: rgba(28, 38, 52, 0.72);
  color: #dfe7f1; font: inherit; font-size: 11.5px; line-height: 1.45;
}
#${CAMP_PANEL_ROOT_ID} button.igs-camp-remedy-item { cursor: pointer; }
#${CAMP_PANEL_ROOT_ID} button.igs-camp-remedy-item:hover { background: rgba(44, 62, 86, 0.9); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-item[data-depth="1"] { margin-left: 14px; width: calc(100% - 14px); background: rgba(22, 30, 42, 0.72); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-kind {
  flex: 0 0 auto; padding: 0 6px; border-radius: 3px; font-size: 10.5px; font-weight: 700;
  background: rgba(70, 110, 160, 0.42); color: #cfe2f7;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-kind[data-kind="staff"] { background: rgba(60, 140, 110, 0.42); color: #c9f0dd; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-kind[data-kind="gap"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-kind[data-kind="none"] { background: rgba(150, 52, 62, 0.42); color: #ffd3d6; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-remedy-text { min-width: 0; }
/* 抽屉覆盖在舞台上，开合不改变 16:9 地图与地块坐标。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-camp-map-pane { right: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pill {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px;
  max-width: 100%; white-space: normal; text-align: left; line-height: 1.35; overflow-wrap: anywhere;
  background: rgba(9, 14, 20, 0.9); backdrop-filter: blur(10px);
  color: ${BONE}; font-size: 11.5px; font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-dot { width: 7px; height: 7px; background: ${COPPER_LIGHT}; animation: igsFxBeaconPulse 1.4s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-dot[data-delegated="1"] { background: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-mini-bar { width: 50px; height: 4px; background: rgba(225, 232, 241, 0.16); overflow: hidden; display: inline-block; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-mini-bar > span { display: block; height: 100%; background: ${GOOD}; transition: width 0.35s linear; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; padding: 8px 14px;
  max-width: 100%; white-space: normal; text-align: left; line-height: 1.35; overflow-wrap: anywhere;
  background: ${BONE}; color: #0d131a;
  font-size: 12px; font-weight: 400; cursor: pointer;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.72);
  animation: igsCmdGlow 1.7s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pulse { width: 8px; height: 8px; background: ${COPPER}; }
@keyframes igsCmdGlow { 0%, 100% { box-shadow: 0 0 10px rgba(225, 232, 241, 0.35), 0 8px 20px rgba(0,0,0,0.7); } 50% { box-shadow: 0 0 22px rgba(225, 232, 241, 0.75), 0 8px 20px rgba(0,0,0,0.7); } }

/* 多段沉浸事件实时状态与恢复出口条（processing / segment-ready / failed / force-resolve-pending） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-status-bar {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: min(360px, 100%);
  padding: 9px 12px;
  background: rgba(11, 17, 24, 0.94);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(196, 214, 236, 0.24);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.76);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-status-bar[data-camp-event-status-bar="segment-ready"] {
  border-color: rgba(111, 209, 156, 0.42);
  background: linear-gradient(135deg, rgba(16, 30, 26, 0.95), rgba(11, 17, 24, 0.96));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-status-bar[data-camp-event-status-bar="failed"] {
  border-color: rgba(220, 108, 96, 0.46);
  background: linear-gradient(135deg, rgba(44, 16, 16, 0.95), rgba(14, 17, 24, 0.96));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-status-bar[data-camp-event-status-bar="force-resolve-pending"] {
  border-color: rgba(217, 155, 66, 0.44);
  background: linear-gradient(135deg, rgba(42, 28, 12, 0.95), rgba(14, 17, 24, 0.96));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-evbar-dot {
  position: absolute;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: ${COPPER_LIGHT};
  display: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-evbar-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-evbar-copy strong {
  font-size: 12px;
  font-weight: 700;
  color: ${BONE};
  line-height: 1.35;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-evbar-copy em {
  font-style: normal;
  font-size: 11px;
  color: ${BONE_SUB};
  line-height: 1.45;
  overflow-wrap: anywhere;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-evbar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-recovery-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(54, 18, 16, 0.42);
  border: 1px solid rgba(220, 108, 96, 0.36);
  color: #f4d3ce;
  font-size: 12px;
  line-height: 1.5;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-recovery-box[data-tone="warn"] {
  background: rgba(62, 42, 16, 0.42);
  border-color: rgba(217, 155, 66, 0.4);
  color: #f4dec0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-recovery-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  justify-content: flex-end;
}

#${CAMP_PANEL_ROOT_ID} .igs-iso-events-layer { position: absolute; inset: 0; z-index: 120; pointer-events: none; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble {
  --igs-pin-tx: -50%;
  --igs-pin-ty: -100%;
  pointer-events: auto; position: absolute; transform: translate(var(--igs-pin-tx), var(--igs-pin-ty));
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px 5px 9px;
  max-width: min(260px, calc(100% - 16px));
  background: rgba(10, 15, 22, 0.94); color: ${BONE};
  font-family: ${FONT_SERIF}; font-size: 11.5px; font-weight: 400; letter-spacing: 0.04em;
  white-space: nowrap; cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.8);
  animation: igsEventBubbleBob 1.9s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-edge-align="left"] { --igs-pin-tx: 0%; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-edge-align="center"] { --igs-pin-tx: -50%; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-edge-align="right"] { --igs-pin-tx: -100%; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-edge-valign="top"] { --igs-pin-ty: 0%; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-edge-valign="bottom"] { --igs-pin-ty: -100%; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-event-kind="urgent"] {
   
  background: rgba(54, 16, 14, 0.96); color: #e5ecf5;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-pregen-ready="1"] {
   
  background: linear-gradient(135deg, rgba(27, 36, 48, 0.96), rgba(12, 18, 24, 0.96)); color: #e7eef7;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.82), 0 0 14px rgba(197, 217, 242, 0.32);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-pregen-ready="1"] .igs-iso-event-dot {
  background: #c5d9f2; color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-handling="1"] {
   
  background: rgba(12, 17, 24, 0.95); color: ${BONE};
  animation: igsCmdGlow 1.7s ease-in-out infinite;
  cursor: default;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-dot {
  display: inline-flex; align-items: center; justify-content: center;
  width: 15px; height: 15px; flex: 0 0 auto;
  background: ${COPPER}; color: #0d131a;
  font-family: ${FONT_NUM}; font-size: 10px; font-weight: 700; line-height: 1;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-event-kind="urgent"] .igs-iso-event-dot {
  background: ${BAD}; color: #120807;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-handling="1"] .igs-iso-event-dot {
  background: ${BONE}; color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble:hover:not(:disabled) { transform: translate(var(--igs-pin-tx, -50%), calc(var(--igs-pin-ty, -100%) - 4px)) scale(1.04); z-index: 140; }

/* ====== 右侧冰汽风按需滑出毛玻璃抽屉（默认收起，点建筑或底部功能坞才滑出，彻底解放 100% 满屏营地！） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane {
  position: absolute;
  top: 10px;
  right: 10px;
  bottom: 10px;
  width: min(360px, calc(100% - 20px));
  z-index: 160;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  
  
  background:
    linear-gradient(180deg, rgba(12, 17, 24, 0.88) 0%, rgba(8, 12, 18, 0.93) 100%),
    url("${METAL_TEX}") repeat;
  background-blend-mode: overlay;
  background-size: auto, 240px 240px;
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: -14px 10px 40px rgba(0, 0, 0, 0.72);
  transform: translateX(0);
  opacity: 1;
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane[data-open="0"] {
  transform: translateX(calc(100% + 28px));
  opacity: 0;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 9px;
  background: rgba(8, 12, 18, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-bar > .igs-camp-btn {
  flex-shrink: 0;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  flex: 1 1 auto;
  min-width: 0;
  gap: 3px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab {
  border: 0;
  outline: none;
  border-radius: 3px;
  padding: 3px 6px;
  background: transparent;
  color: ${MUTED};
  font-size: 11px;
  font-weight: 400;
  line-height: 1.3;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab:hover { color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab[data-active="1"] {
  background: rgba(225, 232, 241, 0.08);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-pane[data-active="0"] {
  display: none;
}
/* 底部冰汽风功能坞（指令 / 法令 / 战备） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  flex: 0 0 auto;
  justify-content: flex-end;
  gap: 4px;
  margin-left: auto;
  max-width: 100%;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  flex-shrink: 0;
  white-space: nowrap;
  gap: 4px;
  padding: 4px 8px;
  
  background: rgba(17, 24, 32, 0.9);
  color: ${BONE_SUB};
  font-size: 11.5px;
  font-weight: 400;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn:hover {
  
  color: ${BONE};
  background: rgba(28, 37, 48, 0.95);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-active="1"] {
  
  
  background: rgba(35, 45, 59, 0.95);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  background: rgba(225, 232, 241, 0.14);
  color: ${BONE};
  font-family: ${FONT_NUM};
  font-size: 10px;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-badge[data-tone="accent"] {
  background: ${COPPER};
  color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-badge[data-tone="bad"] {
  background: ${BAD};
  color: #fff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-detail-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section {
  
  border-radius: 6px;
  background: rgba(13, 19, 26, 0.72);
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 7px;
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: ${FONT_SERIF};
  font-size: 14px;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-banner {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 8px;
  
  background: rgba(8, 12, 18, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-info { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: ${BONE_SUB};
  background: rgba(8, 12, 18, 0.6);
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="accent"] {  color: ${COPPER_LIGHT}; background: rgba(117, 163, 217, 0.12); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="bad"] {  color: #f1a196; background: rgba(216, 102, 87, 0.14); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="good"] {  color: ${GOOD}; background: rgba(121, 199, 147, 0.12); }

/* 建筑列表行（克制建筑感，告别 6 个亮橙色大按钮！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-list { display: flex; flex-direction: column; gap: 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 10px;
  padding: 9px;
  
  
  background:
    radial-gradient(circle 160px at var(--igs-mx, 50%) var(--igs-my, 0%), rgba(225, 232, 241, 0.07), transparent 72%),
    rgba(16, 23, 31, 0.8);
  transition: background 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card:hover:not([data-disabled="1"]) {
  
  
  background: rgba(22, 30, 39, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card[data-disabled="1"] { opacity: 0.55; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-name { display: inline-flex; align-items: center; gap: 6px; font-family: ${FONT_SERIF}; font-size: 13.5px; font-weight: 400; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-row { display: flex; flex-wrap: wrap; gap: 5px; font-size: 11px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-pill {
  display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px 1px 3px;
   background: rgba(8, 12, 18, 0.72); color: ${BONE_SUB};
  font-family: ${FONT_NUM}; font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-pill[data-lack="1"] {  color: #f1a196; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-reason { font-size: 11.5px; line-height: 1.45; color: #f1a196; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-muted-note { font-size: 11.5px; line-height: 1.45; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-report-excerpt { font-size: 12px; line-height: 1.65; color: ${BONE_SUB}; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-list { display: flex; flex-direction: column; gap: 6px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px;  background: rgba(18, 25, 33, 0.78); font-size: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-info { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-assign-bar { display: flex; gap: 6px; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-select {
  flex: 1 1 auto; min-width: 0; height: 30px; padding: 0 9px;
   border-radius: 6px;
  background: ${ASH_0}; color: ${BONE}; font-size: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-select:focus { outline: none; box-shadow: 0 0 12px rgba(206, 224, 248, 0.72);  }

/* ====== 硬核建筑反白按钮体系（零圆角、零亮橙渐变） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  
  border-radius: 6px;
  background: rgba(225, 232, 241, 0.04);
  color: ${BONE};
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0.06em;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, color 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:hover:not(:disabled) {
  
  background: rgba(225, 232, 241, 0.14);
  color: #ffffff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:disabled { opacity: 0.36; cursor: not-allowed; }

/* 主操作：冷静的骨白硬边框；悬停/顶栏重点按钮呈高对比骨白实心反白 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"] {
  
  
  background: rgba(225, 232, 241, 0.1);
  color: ${BONE};
  font-weight: 400;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  
  background: ${BONE};
  color: #0d131a;
}
/* 顶栏主时间推进按钮 & 成员检视台主按钮采用骨白实心高对比 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"] {
  
  background: ${BONE};
  color: #0d131a;
  font-weight: 400;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  background: #ffffff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"] {
  
  background: rgba(96, 28, 22, 0.55);
  color: #d5dce5;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"]:hover:not(:disabled) {
  background: ${BAD};
  color: #120807;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-size="sm"] { height: 26px; padding: 0 9px; font-size: 11px; }

/* 待归档抽屉 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-drawer {
  
  background: rgba(7, 11, 16, 0.94);
  padding: 9px 14px 10px;
  display: flex; flex-direction: column; gap: 6px; max-height: 168px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 700; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-list { display: flex; flex-direction: column; gap: 5px; overflow-y: auto; max-height: 112px; padding-bottom: 2px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-edict-bar {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-edict-bar .igs-camp-btn {
  width: 100%;
  padding: 0 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 9px;  background: rgba(16, 23, 31, 0.78);
  font-size: 11.5px; color: ${BONE_SUB};
}

/* ====== 探索页：全幅实景摄影战术侦察台 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-hub-scroll {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 18px 22px;
  display: flex; flex-direction: column; gap: 16px; position: relative; z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hub-backdrop {
  background:
    linear-gradient(180deg, rgba(8, 12, 18, 0.84) 0%, rgba(8, 12, 18, 0.94) 55%, rgba(7, 11, 16, 0.98) 100%),
    url("${HERO_BG}") center top / cover no-repeat fixed;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-warroom { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); gap: 16px; align-items: start; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-warroom-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(268px, 1fr)); gap: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-stack-list { display: flex; flex-direction: column; gap: 10px; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-bar { display: flex; flex-wrap: wrap; gap: 7px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip {
  display: inline-flex; align-items: center; gap: 7px; padding: 4px 12px 4px 5px;
   border-radius: 6px;
  background: rgba(10, 15, 22, 0.88); color: ${BONE_SUB};
  font-size: 12px; font-weight: 400; cursor: pointer; transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip:hover:not(:disabled) {  color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip[data-selected="1"] {
   background: ${BONE}; color: #0d131a; font-weight: 400;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip:disabled { opacity: 0.4; cursor: not-allowed; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip img { width: 22px; height: 22px; object-fit: cover; object-position: 50% 15%;  }

#${CAMP_PANEL_ROOT_ID} .igs-camp-report-card {
  padding: 12px 13px;  background: rgba(13, 19, 26, 0.85);
  display: flex; flex-direction: column; gap: 8px;
}

/* 实景原画目的地侦察卡（顶部 16:9 完整无遮挡聚焦画幅 + 底部铸铁信息条，杜绝焦段裁偏与黑幕压图） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card {
  position: relative;
  padding: 0;
  gap: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  
  
  background: linear-gradient(180deg, rgba(15, 21, 29, 0.96), rgba(10, 15, 21, 0.99));
  overflow: hidden;
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card[data-danger="low"] {  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card[data-danger="high"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card[data-danger="extreme"] {  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card:hover {
  
  transform: translateY(-2px);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-media {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: #0a0e14;
  
  flex-shrink: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), filter 0.22s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card:hover .igs-camp-dest-img {
  transform: scale(1.045);
  filter: brightness(1.06);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-scrim {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background:
    linear-gradient(180deg, rgba(8, 12, 18, 0.42) 0%, transparent 32%, transparent 74%, rgba(8, 12, 18, 0.46) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-top {
  position: absolute;
  top: 7px;
  right: 8px;
  left: 8px;
  z-index: 2;
  display: flex;
  justify-content: flex-end;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-top .igs-camp-tag {
  background: rgba(9, 14, 19, 0.86);
  backdrop-filter: blur(4px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-bottom {
  position: relative;
  z-index: 1;
  padding: 10px 12px 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 auto;
  justify-content: space-between;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-name {
  font-family: ${FONT_SERIF}; font-size: 15.5px; font-weight: 400; letter-spacing: 0.06em;
  color: ${BONE}; text-shadow: 0 1px 4px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-sub {
  font-size: 11.5px; color: ${BONE_SUB}; margin-top: 1px; line-height: 1.45;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}

/* ====== 成员页：明日方舟 × UE5 3D 检视厅（左 46% 整高立绘大舞台 + 右 54% 编队档案，彻底消灭大黑空洞！） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-hall {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(380px, 46%) minmax(0, 54%);
  overflow: hidden;
  background: ${ASH_0};
  position: relative;
  z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-stage {
  position: relative;
  min-height: 0;
  
  background:
    radial-gradient(ellipse 68% 36% at 50% 88%, rgba(117, 163, 217, 0.24), transparent 72%),
    linear-gradient(180deg, rgba(8, 12, 18, 0.16) 0%, rgba(8, 12, 18, 0.24) 60%, rgba(8, 12, 18, 0.94) 100%),
    url("${PEDESTAL_BG}") center bottom / cover no-repeat;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-watermark {
  position: absolute;
  top: 24px;
  left: 24px;
  z-index: 1;
  font-family: ${FONT_SERIF};
  font-size: 88px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: rgba(225, 232, 241, 0.085);
  text-shadow: none;
  line-height: 1;
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-figure-wrap {
  position: relative;
  flex: 1 1 0;
  min-height: 220px;
  width: 100%;
  padding: 12px 16px 0;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  pointer-events: none;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-figure {
  height: 100%;
  width: auto;
  max-width: 100%;
  object-fit: contain;
  object-position: center bottom;
  filter: drop-shadow(0 18px 34px rgba(0, 0, 0, 0.85));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-overlay {
  position: relative;
  flex: 0 0 auto;
  z-index: 4;
  padding: 12px 22px 16px;
  background:
    linear-gradient(180deg, rgba(11, 16, 24, 0.78) 0%, rgba(7, 10, 16, 0.94) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
  box-shadow: 0 -12px 28px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-id { display: flex; flex-direction: column; gap: 2px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-role { font-size: 12px; font-weight: 600; letter-spacing: 0.12em; color: ${COPPER_LIGHT}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-name {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 28px;
  font-weight: 400;
  letter-spacing: 0.12em;
  color: ${BONE};
  line-height: 1.15;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-appearance {
  font-size: 12px;
  line-height: 1.5;
  color: ${BONE_SUB};
  padding-left: 2px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-op-roster-col {
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  background:
    linear-gradient(180deg, rgba(12, 17, 24, 0.88), rgba(8, 12, 18, 0.94)),
    url("${METAL_TEX}") repeat;
  background-blend-mode: overlay;
  background-size: auto, 260px 260px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card {
  position: relative;
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  gap: 14px;
  padding: 11px;
  
  
  background: rgba(13, 19, 26, 0.82);
  transition: background 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card[data-selected="1"] {
  
  
  background: rgba(20, 28, 37, 0.94);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card:hover {  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-select-hit,
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name-btn {
  padding: 0;  background: transparent; text-align: left; cursor: pointer; color: inherit;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name-btn { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait-wrap {
  position: relative; width: 112px; height: 142px;
  
  background: url("${PEDESTAL_BG}") center bottom / cover no-repeat;
  overflow: hidden; display: flex; align-items: flex-end; justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait { width: 100%; height: 95%; object-fit: contain; object-position: center bottom; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-duty-pill {
  position: absolute; left: 0; right: 0; bottom: 0;
  padding: 2px 6px; background: rgba(8, 12, 18, 0.86); 
  color: ${BONE_SUB}; font-size: 10px; font-weight: 600; text-align: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 4px 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name { font-family: ${FONT_SERIF}; font-size: 16px; font-weight: 400; color: ${BONE}; letter-spacing: 0.06em; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-role { font-size: 11.5px; color: ${COPPER_LIGHT}; font-weight: 600; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-badges { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 5px; flex-shrink: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-meta { font-size: 11.5px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-appearance {
  font-size: 11.5px;
  line-height: 1.48;
  color: ${BONE_SUB};
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-row { display: flex; align-items: center; gap: 8px; padding: 4px 8px; background: rgba(8, 12, 18, 0.65);  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-label { font-size: 11px; color: ${MUTED}; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-bar { flex: 1; height: 4px; background: rgba(225, 232, 241, 0.14); overflow: hidden; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-fill { display: block; height: 100%; background: ${COPPER}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-val { font-family: ${FONT_NUM}; font-size: 12px; font-weight: 700; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-actions { margin-top: auto; padding-top: 6px;  gap: 6px; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-card { gap: 7px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-meta { font-size: 11px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-overview { display: flex; align-items: flex-start; gap: 7px; padding: 7px 10px;  background: rgba(225, 232, 241, 0.05); color: ${BONE}; font-size: 12.5px; line-height: 1.55; font-weight: 600; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-label { flex-shrink: 0; padding: 1px 6px;  color: ${COPPER_LIGHT}; font-size: 10px; font-weight: 700; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-details { font-size: 12px; line-height: 1.58; color: ${BONE_SUB}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-sublabel { color: ${MUTED}; font-weight: 700; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; padding-top: 6px;  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-impact { font-size: 11.5px; color: ${COPPER_LIGHT}; font-weight: 600; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-tags { display: flex; flex-wrap: wrap; gap: 5px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-chip { padding: 1px 7px;  background: rgba(9, 14, 20, 0.84); color: ${BONE_SUB}; font-size: 10.5px; font-weight: 600; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-warn-strip { padding: 8px 11px;   background: rgba(37, 48, 62, 0.35); color: ${BONE}; font-size: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-incident-card {   background: rgba(58, 18, 16, 0.55); padding: 10px 11px; display: flex; flex-direction: column; gap: 8px; }

/* ====== 互动与事件弹窗（UE5 3D 检视台 + 锐角建筑框） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-backdrop {
  position: absolute; inset: 0; z-index: 200;
  background: rgba(5, 9, 13, 0.82); backdrop-filter: blur(8px);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-modal {
  width: min(460px, 100%);
   border-radius: 6px;
  background: ${ASH_1};
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.92);
  overflow: hidden; display: flex; flex-direction: column;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-modal-head { padding: 11px 16px; background: ${ASH_0};  }
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast {
  position: absolute; left: 50%; bottom: 58px; transform: translateX(-50%);
  padding: 8px 16px;  
  background: rgba(9, 14, 20, 0.96); box-shadow: 0 12px 28px rgba(0, 0, 0, 0.76);
  color: ${BONE}; font-size: 12.5px; font-weight: 600; z-index: 260; pointer-events: none; opacity: 0; transition: opacity 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast[data-show="1"] { opacity: 1; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast[data-tone="bad"] {   color: #d5dce5; }

/* ====== V3 阶段指令 / 废土基石 / 战备制作 / 零等待事件卡 / 满月里程碑（0 SVG） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row {
  display: flex; flex-direction: column; gap: 5px;
  padding: 8px 9px;
  
  
  background: rgba(9, 14, 20, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row[data-done="1"] {
  
  
  background: rgba(27, 35, 46, 0.58);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-top {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-title {
  display: flex; align-items: baseline; gap: 7px; font-size: 12.5px; color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-prog {
  font-family: ${FONT_NUM}; font-size: 11px; color: ${COPPER_LIGHT}; font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-desc {
  font-size: 11px; color: ${MUTED}; line-height: 1.4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-bar {
  height: 3px; background: rgba(225, 232, 241, 0.12); overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-bar > span {
  display: block; height: 100%; background: ${COPPER}; transition: width 0.25s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row[data-done="1"] .igs-camp-order-bar > span {
  background: #93bdec;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-strip {
  display: flex; flex-wrap: wrap; gap: 5px; padding-top: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-chip {
  padding: 2px 7px; font-size: 10.5px; font-weight: 700;
  
  background: rgba(28, 37, 49, 0.65); color: #cddff4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-modal {
  width: min(740px, 94vw);
   
  background: #0d131a; box-shadow: 0 28px 80px rgba(0, 0, 0, 0.92);
  display: flex; flex-direction: column;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-grid {
  padding: 16px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
  padding: 14px 13px; text-align: left;
   border-radius: 6px;
  background: linear-gradient(180deg, rgba(20, 27, 36, 0.94), rgba(12, 17, 24, 0.96));
  color: ${BONE}; cursor: pointer;
  transition: transform 0.14s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card:hover {
   transform: translateY(-2px);
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.7), 0 0 18px rgba(147, 189, 236, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-name {
  font-family: ${FONT_SERIF}; font-size: 15.5px; color: #d5e4f7; letter-spacing: 0.04em;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-desc {
  font-size: 12px; line-height: 1.55; color: ${BONE_SUB}; flex: 1 1 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-cta {
  width: 100%; text-align: center; padding: 6px 8px;
   background: rgba(147, 189, 236, 0.14);
  color: #cddff4; font-size: 12px; font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-list {
  display: flex; flex-direction: column; gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 7px 9px; 
  background: rgba(8, 13, 19, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-row[data-can-craft="0"] { opacity: 0.72; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-info {
  flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-head {
  display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-start; gap: 5px 7px;
  font-size: 12.5px; color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-head strong {
  white-space: nowrap; flex-shrink: 0; font-size: 13px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-tag {
  font-size: 11px; color: ${COPPER_LIGHT};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-story {
  font-size: 13.5px; line-height: 1.72; color: #dee5ee;
  padding: 12px 13px;
  
  
  background: rgba(14, 20, 28, 0.82);
  white-space: pre-wrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal {
  width: min(540px, 94vw);
  
  background: linear-gradient(180deg, rgba(15, 21, 29, 0.98), rgba(9, 14, 19, 0.99));
  box-shadow: 0 32px 84px rgba(0, 0, 0, 0.94);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal[data-tone="good"] {
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal[data-tone="bad"] {
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 8.2;
  max-height: 230px;
  overflow: hidden;
  background: #080d12;
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(180deg, rgba(7, 12, 17, 0.48) 0%, transparent 34%, rgba(7, 12, 17, 0.25) 68%, rgba(9, 14, 19, 0.92) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-bar {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-title {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 11px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-title h3 {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 18px;
  font-weight: 400;
  letter-spacing: 0.08em;
  color: #e5ecf6;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-sub {
  font-size: 11.5px;
  color: #c4cad2;
  letter-spacing: 0.04em;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.88);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-body {
  padding: 15px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-text {
  font-size: 13.5px;
  line-height: 1.72;
  color: #dee5ef;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-notes {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 11px;
  
  background: rgba(225, 232, 241, 0.04);
  font-size: 12px;
  line-height: 1.5;
  color: #bdc3cb;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-foot {
  display: flex;
  justify-content: flex-end;
  padding-top: 6px;
  
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pq-line {
  font-size: 11px; color: ${BONE_SUB}; padding: 3px 7px;
   background: rgba(12, 17, 24, 0.7);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pq-line[data-done="1"] {
   color: ${GOOD};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fullmoon-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 9px 11px;
   
  background: linear-gradient(90deg, rgba(24, 52, 36, 0.85), rgba(16, 22, 19, 0.9));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fullmoon-copy {
  display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fullmoon-stats {
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fm-stat {
  display: flex; flex-direction: column; gap: 3px; padding: 8px;
   background: rgba(8, 12, 18, 0.72); text-align: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fm-stat span { font-size: 10.5px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-fm-stat strong { font-family: ${FONT_NUM}; font-size: 15px; color: #cddff4; }
@media (max-width: 720px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-cs-grid { grid-template-columns: 1fr; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-fullmoon-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

/* ====== M1：左上角未知威胁迷雾倒计时 × 现游同步状态 × 双阶段 IGS 沉浸标 × 布防图纸批注 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-rt-pill {
  font-family: ${FONT_NUM};
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: ${MUTED};
}
#${CAMP_PANEL_ROOT_ID} .igs-rt-pill[data-running="1"] {
  color: #c4d9f1;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  width: min(380px, 100%);
  max-width: 100%;
  padding: 7px 12px 7px 11px;
  
  background: linear-gradient(90deg, rgba(10, 15, 22, 0.94) 0%, rgba(10, 15, 22, 0.78) 84%, rgba(10, 15, 22, 0.25) 100%);
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="warn"] {
  
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="critical"],
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="arrived"] {
  
  background: linear-gradient(90deg, rgba(46, 16, 13, 0.94) 0%, rgba(24, 12, 11, 0.84) 85%, rgba(9, 14, 19, 0.32) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  font-size: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-badge {
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  background: rgba(117, 163, 217, 0.24);
  
  color: #c9dcf3;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="arrived"] .igs-threat-badge {
  background: rgba(223, 88, 73, 0.35);
  
  color: #e1e8f1;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-title {
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-countdown {
  font-family: ${FONT_NUM};
  font-size: 11.5px;
  font-weight: 700;
  color: #c4d9f1;
  font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="arrived"] .igs-threat-countdown {
  color: #ff9c90;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-intel-pill {
  padding: 1px 6px;
  font-family: ${FONT_NUM};
  font-size: 10.5px;
  font-weight: 700;
  
  background: rgba(225, 232, 241, 0.08);
  color: ${BONE_SUB};
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-omen {
  flex: 1 1 0;
  min-width: 0;
  font-size: 11px;
  color: #a8b2c3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn {
  flex: 0 0 auto;
  padding: 2px 9px;
  
  background: rgba(225, 232, 241, 0.12);
  color: ${BONE};
  font-size: 10.5px;
  font-weight: 400;
  letter-spacing: 0.05em;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn:hover {
  background: ${BONE};
  color: #0d131a;
}
#${CAMP_PANEL_ROOT_ID} .igs-im-event-pin[data-im-phase="outcome-ready"],
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-im-phase="outcome-ready"] {
  
  background: linear-gradient(135deg, rgba(30, 48, 95, 0.96), rgba(21, 28, 37, 0.96));
  color: #e8eff9;
  box-shadow: 0 0 18px rgba(197, 217, 242, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-im-event-pin[data-im-phase="error"],
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-im-phase="error"] {
  
  background: rgba(68, 18, 14, 0.95);
  color: #dbe2eb;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-threat-stamp {
  position: absolute;
  right: 17%;
  top: 19%;
  z-index: 64;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px;
  
  background: rgba(207, 214, 222, 0.88);
  color: #5b1810;
  cursor: pointer;
  transform: rotate(-3deg);
  box-shadow: 0 4px 12px rgba(16, 22, 29, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-threat-stamp:hover {
  transform: rotate(-1deg) scale(1.04);
  
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-mark {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  color: #9c251b;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-copy {
  display: flex;
  flex-direction: column;
  text-align: left;
  line-height: 1.2;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-copy strong {
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 400;
  color: #46120c;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-copy em {
  font-style: normal;
  font-size: 9.5px;
  color: #7c3826;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card {
  padding: 10px 11px;
  
  
  background: rgba(12, 17, 24, 0.82);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="advantage"] {
  
  background: rgba(16, 30, 22, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="disadvantage"] {
  
  background: rgba(36, 16, 14, 0.88);
}
#${CAMP_PANEL_ROOT_ID} .igs-work-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 9px;
  
  background: rgba(9, 14, 20, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-work-bar-track {
  width: 100%;
  height: 2px;
  background: rgba(255, 255, 255, 0.14);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-work-bar-fill {
  height: 100%;
  background: ${COPPER};
  transition: width 0.35s linear;
}

/* ====== M2：RPG 动态连通分区 × 点击自由移动主角棋子 × 跨区地面物证 × 末世农牧 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-camp-walk-surface="1"] {
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-biome-strip {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  padding: 3px 9px;
  
  background: rgba(10, 15, 22, 0.82);
  backdrop-filter: blur(8px);
  max-width: min(560px, calc(100vw - 40px));
}
#${CAMP_PANEL_ROOT_ID} .igs-biome-label {
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 400;
  color: #d1e2f6;
  letter-spacing: 0.06em;
}
#${CAMP_PANEL_ROOT_ID} .igs-biome-badge {
  padding: 1px 6px;
  
  background: rgba(152, 193, 239, 0.1);
  color: #cfd6de;
  font-size: 10.5px;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: ${FONT_SERIF};
  font-size: 13.5px;
  font-weight: 400;
  color: ${BONE};
  letter-spacing: 0.06em;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-backdrop {
  position: absolute;
  inset: 0;
  z-index: 260;
  background: rgba(5, 9, 13, 0.78);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  overflow-y: auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-modal {
  width: min(680px, 100%);
  max-height: min(80dvh, calc(100% - 24px), 640px);
  margin: auto;
  display: flex;
  flex-direction: column;
  
  
  background: linear-gradient(180deg, rgba(15, 21, 29, 0.98), rgba(9, 14, 19, 0.99));
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.92);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  
  background: rgba(10, 15, 22, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-item {
  width: 100%;
  text-align: left;
  padding: 10px 13px;
  
  
  background: rgba(17, 24, 32, 0.88);
  color: ${BONE};
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: background 0.14s ease, transform 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-item:hover {
  
  
  background: rgba(28, 36, 48, 0.94);
  transform: translateX(2px);
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-title {
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  color: #e2e9f3;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #9faab9;
  flex-shrink: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-excerpt {
  font-size: 12px;
  line-height: 1.5;
  color: #acb7c8;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-switcher {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  max-width: min(560px, calc(100vw - 40px));
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-tab-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  
  background: rgba(10, 15, 22, 0.84);
  color: ${BONE_SUB};
  font-family: ${FONT_SERIF};
  font-size: 11.5px;
  font-weight: 400;
  letter-spacing: 0.06em;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: background 0.16s ease, color 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-tab-pill:hover {
  
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-tab-pill[data-active="1"] {
  
  background: linear-gradient(135deg, rgba(108, 156, 212, 0.92), rgba(22, 35, 74, 0.94));
  color: #edf4fe;
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-expand-pill {
  
  
  color: #c5d9f2;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-clue-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #9dc5f2;
  box-shadow: 0 0 8px rgba(157, 197, 242, 0.95);
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portals-layer,
#${CAMP_PANEL_ROOT_ID} .igs-zone-clues-layer,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-layer,
#${CAMP_PANEL_ROOT_ID} .igs-walk-ripple-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portals-layer { z-index: 62; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-clues-layer { z-index: 66; }
#${CAMP_PANEL_ROOT_ID} .igs-homestead-layer { z-index: 16; }
#${CAMP_PANEL_ROOT_ID} .igs-walk-ripple-layer { z-index: 12; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign {
  --igs-portal-tx: -50%;
  --igs-portal-ty: -50%;
  pointer-events: auto;
  position: absolute;
  transform: translate(var(--igs-portal-tx), var(--igs-portal-ty));
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: min(210px, calc(100% - 16px));
  padding: 5px 11px;
  
  background: linear-gradient(180deg, rgba(26, 35, 46, 0.94), rgba(13, 19, 26, 0.94));
  color: #dce3ec;
  font-family: ${FONT_SERIF};
  font-size: 11.5px;
  font-weight: 400;
  letter-spacing: 0.06em;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.68);
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-edge-align="left"] { --igs-portal-tx: 0%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-edge-align="center"] { --igs-portal-tx: -50%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-edge-align="right"] { --igs-portal-tx: -100%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-edge-valign="top"] { --igs-portal-ty: 0%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-edge-valign="middle"] { --igs-portal-ty: -50%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-edge-valign="bottom"] { --igs-portal-ty: -100%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign:hover {
  transform: translate(var(--igs-portal-tx), calc(var(--igs-portal-ty) - 3px)) scale(1.05);
  
  box-shadow: 0 8px 22px rgba(127, 172, 224, 0.45);
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-is-external="1"] {
  
  background: linear-gradient(180deg, rgba(84, 34, 22, 0.95), rgba(36, 16, 12, 0.95));
  color: #e3eaf4;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-has-clue="1"] {
  
  box-shadow: 0 0 18px rgba(193, 214, 240, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-portal-arrow {
  color: #9fc7f4;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-portal-cue {
  color: #cbdef4;
  font-size: 11px;
  animation: igsFxBeaconPulse 1.6s ease-in-out infinite;
}
/* RPG Maker 风格不起眼微光星点线索（零文字横幅、零 SVG，纯 CSS 四角星芒轻柔闪烁） */
#${CAMP_PANEL_ROOT_ID} .igs-zone-clue-pin,
#${CAMP_PANEL_ROOT_ID} .igs-clue-sparkle {
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -50%);
  width: 26px;
  height: 26px;
  padding: 0;
  
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-sparkle-star {
  position: relative;
  width: 15px;
  height: 15px;
  display: block;
  opacity: 0.42;
  animation: igsSparkleTwinkle 3.1s ease-in-out var(--igs-sparkle-delay, 0s) infinite;
  transition: transform 0.18s ease, opacity 0.18s ease, filter 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-sparkle-core {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 3.5px;
  height: 3.5px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: rgba(237, 245, 255, 0.96);
  box-shadow: 0 0 6px rgba(219, 232, 249, 0.85), 0 0 11px rgba(208, 225, 245, 0.35);
}
#${CAMP_PANEL_ROOT_ID} .igs-sparkle-ray {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-sparkle-ray-h {
  width: 14px;
  height: 1.5px;
  background: linear-gradient(90deg, transparent 0%, rgba(235, 243, 252, 0.92) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-sparkle-ray-v {
  width: 1.5px;
  height: 14px;
  background: linear-gradient(180deg, transparent 0%, rgba(235, 243, 252, 0.92) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-trace-pin .igs-sparkle-core {
  background: rgba(227, 234, 243, 0.94);
  box-shadow: 0 0 6px rgba(160, 200, 244, 0.78), 0 0 10px rgba(136, 180, 229, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-trace-pin .igs-sparkle-ray-h {
  background: linear-gradient(90deg, transparent 0%, rgba(217, 231, 248, 0.88) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-trace-pin .igs-sparkle-ray-v {
  background: linear-gradient(180deg, transparent 0%, rgba(217, 231, 248, 0.88) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-sparkle:hover .igs-sparkle-star {
  opacity: 1;
  transform: scale(1.28) rotate(15deg);
  filter: drop-shadow(0 0 6px rgba(219, 232, 249, 0.9));
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node {
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -56%);
  width: 15.2%;
  min-width: 112px;
  max-width: 186px;
  padding: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  
  background: transparent;
  color: #dde4ed;
  cursor: pointer;
  transition: transform 0.18s ease, filter 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-hs-kind="pen"] {
  width: 16.8%;
  max-width: 204px;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node:hover {
  transform: translate(-50%, -59%) scale(1.045);
  z-index: 20;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-sprite-wrap {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1 / 1;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-sprite {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  filter: drop-shadow(0 8px 10px rgba(5, 9, 14, 0.68));
  transition: filter 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node:hover .igs-hs-sprite {
  filter: drop-shadow(0 10px 14px rgba(0, 0, 0, 0.78)) brightness(1.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-ripe="1"] .igs-hs-sprite {
  filter: drop-shadow(0 0 14px rgba(196, 217, 241, 0.72)) drop-shadow(0 8px 10px rgba(5, 9, 14, 0.65));
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-warn="1"] .igs-hs-sprite {
  filter: drop-shadow(0 0 12px rgba(226, 98, 76, 0.65)) drop-shadow(0 8px 10px rgba(5, 9, 14, 0.65));
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-pip {
  position: absolute;
  right: 12%;
  top: 14%;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-plate {
  margin-top: -18%;
  position: relative;
  z-index: 2;
  min-width: 82px;
  padding: 3px 8px 4px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  
  background: linear-gradient(180deg, rgba(14, 20, 27, 0.84), rgba(8, 13, 18, 0.88));
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.56);
  opacity: 0.86;
  transition: opacity 0.16s ease, transform 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node:hover .igs-hs-plate,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-ripe="1"] .igs-hs-plate,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-warn="1"] .igs-hs-plate {
  opacity: 1;
  
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-ripe="1"] .igs-hs-plate {
  
  background: linear-gradient(180deg, rgba(26, 42, 85, 0.94), rgba(20, 27, 36, 0.94));
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-warn="1"] .igs-hs-plate {
  
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] {
  width: 11.4%;
  max-width: 144px;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] .igs-hs-sprite {
  mix-blend-mode: multiply;
  filter: contrast(1.08) ;
  opacity: 0.92;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] .igs-hs-plate {
  margin-top: -12%;
  
  background: rgba(210, 216, 225, 0.90);
  color: #1f2935;
  box-shadow: 0 2px 8px rgba(16, 23, 31, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"][data-warn="1"] .igs-hs-plate {
  
  color: #6b1810;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-title {
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 400;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-meta {
  font-size: 9.5px;
  opacity: 0.86;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-bar {
  width: 100%;
  height: 3px;
  margin-top: 2px;
  background: rgba(225, 232, 241, 0.16);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-bar > span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #81ade1, #c1d7f0);
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-strip {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  padding: 5px 10px;
  
  background: linear-gradient(90deg, rgba(15, 22, 29, 0.92), rgba(10, 15, 22, 0.72));
  backdrop-filter: blur(8px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-strip[data-rescue-ready="1"] {
  
  background: linear-gradient(90deg, rgba(52, 18, 14, 0.94), rgba(22, 12, 10, 0.78));
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-main {
  
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: ${BONE};
  cursor: pointer;
  font-size: 11.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-badge {
  color: #c4d9f1;
  font-weight: 700;
  font-size: 10.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-title {
  font-family: ${FONT_SERIF};
  font-weight: 400;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-meta {
  color: #a8b2c3;
  font-size: 11px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-go {
  padding: 2px 8px;
  
  background: rgba(204, 86, 56, 0.32);
  color: #e3eaf4;
  font-size: 10.5px;
  font-weight: 400;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-avatar {
  box-shadow: 0 0 14px rgba(196, 217, 241, 0.92), 0 0 14px rgba(196, 217, 241, 0.52);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"][data-phase="building-use"] .igs-iso-roamer-avatar {
  box-shadow: 0 0 14px rgba(144, 187, 234, 0.98), 0 0 18px rgba(144, 187, 234, 0.78);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-name {
  color: #e1e8f1;
}
#${CAMP_PANEL_ROOT_ID} .igs-walk-ripple {
  position: absolute;
  width: 28px;
  height: 16px;
  border-radius: 50%;
  
  box-shadow: 0 0 12px rgba(196, 217, 241, 0.55);
  transform: translate(-50%, -50%);
  animation: igsFxRipple 0.62s ease-out forwards;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-clues-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 4px;
  
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-clue-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: #a9b4c5;
  line-height: 1.45;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-clue-row strong {
  color: #c3d8f1;
  font-size: 11.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-next-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  background: rgba(225, 232, 241, 0.05);
  
  font-size: 11px;
  color: #d2d9e2;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-next-box[data-urgent="1"] {
  
  background: rgba(164, 42, 32, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 155;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(6, 5, 5, 0.58);
  backdrop-filter: blur(4px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tabs {
  flex-wrap: wrap;
  overflow-x: visible;
  row-gap: 4px;
  scrollbar-width: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tabs::-webkit-scrollbar {
  display: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab {
  white-space: nowrap;
  flex: 0 0 auto;
  padding: 4px 7px;
  font-size: 11.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-card {
  width: min(440px, 92%);
  padding: 16px 18px;
  
  background: rgba(12, 17, 24, 0.96);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-body {
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.65;
  color: #dbe2eb;
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-hint {
  margin-top: 9px;
  padding: 6px 9px;
  
  background: rgba(225, 232, 241, 0.05);
  font-size: 11.5px;
  color: #bfc5cd;
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-unlock {
  margin-top: 10px;
  padding: 7px 10px;
  
  background: rgba(164, 42, 32, 0.28);
  font-size: 12px;
  color: #e0e7f1;
}

/* ====== V3 冷灰霜夜无描边重构：明度分层 × 通透玻璃底 × 柔和投影与间距分区 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
  box-shadow: 0 32px 84px rgba(0, 0, 0, 0.94);
  background:
    linear-gradient(180deg, rgba(12, 16, 23, 0.97), rgba(8, 11, 17, 0.99)),
    url('${METAL_TEX}') center / 360px 360px repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-header {
  background:
    linear-gradient(180deg, rgba(20, 27, 37, 0.94) 0%, rgba(12, 17, 24, 0.96) 100%),
    url('${METAL_TEX}') center / 320px 320px repeat;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.52);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title {
  font-family: ${FONT_SERIF};
  letter-spacing: 0.1em;
  color: #edf2f8;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.78);
}

/* 24 小时冷钢霜夜时计 */
#${CAMP_PANEL_ROOT_ID} .igs-clock-chronometer {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 3px 10px 3px 5px;
  border-radius: 6px;
  background: rgba(10, 15, 22, 0.86);
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.65), 0 4px 12px rgba(0, 0, 0, 0.34);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-chronometer[data-running="1"] {
  background: rgba(20, 30, 44, 0.92);
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.58), 0 0 14px rgba(132, 180, 232, 0.32);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-dial {
  position: relative;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: conic-gradient(
    from 0deg,
    rgba(151, 192, 238, 0.52) 0deg 90deg,
    rgba(210, 222, 232, 0.38) 90deg 180deg,
    rgba(123, 169, 221, 0.56) 180deg 270deg,
    rgba(36, 58, 92, 0.68) 270deg 360deg
  );
  box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.82);
  flex: 0 0 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-dial::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #d8e6f8;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 5px rgba(216, 230, 248, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-dial-hand {
  position: absolute;
  left: 50%;
  top: 2px;
  width: 1.5px;
  height: 9px;
  background: #edf4fc;
  transform-origin: 50% 9px;
  transform: translateX(-50%) rotate(var(--igs-dial-deg, 0deg));
  transition: transform 0.6s linear;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-readout {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  line-height: 1.1;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-day {
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 400;
  color: #c5d0de;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-hhmm {
  font-family: ${FONT_NUM};
  font-style: normal;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #e6eef8;
  font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-phase {
  font-size: 10.5px;
  color: #8f9eb2;
}

/* 冷灰雾面与骨白高反差按钮系统（零描边） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn {
  border-radius: 6px;
  background: rgba(214, 228, 246, 0.1);
  color: #dce5f2;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.34);
  letter-spacing: 0.05em;
  transition: background 0.14s ease, color 0.14s ease, transform 0.08s ease, box-shadow 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:hover:not(:disabled) {
  background: rgba(214, 228, 246, 0.18);
  color: #f4f8ff;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:active:not(:disabled) {
  transform: translateY(1px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"] {
  background: linear-gradient(180deg, #edf2f9 0%, #ccd7e6 100%);
  color: #101620;
  font-weight: 400;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.46);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  background: linear-gradient(180deg, #f6f9fe 0%, #dce5f2 100%);
  color: #0b1018;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.52), 0 0 14px rgba(214, 228, 246, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"] {
  background: linear-gradient(180deg, rgba(164, 46, 54, 0.88), rgba(108, 28, 36, 0.94));
  color: #ffe8ea;
}

/* 顶栏无描边明度页签 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab {
  font-family: ${FONT_SERIF};
  letter-spacing: 0.08em;
  border-radius: 6px;
  color: #8f9eb2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] {
  color: #f0f5fc;
  background: rgba(160, 198, 238, 0.16);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-switch {
  border-radius: 7px;
  background: rgba(10, 15, 22, 0.84);
  padding: 3px;
  gap: 3px;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.62);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill {
  font-family: ${FONT_SERIF};
  border-radius: 5px;
  letter-spacing: 0.07em;
  color: #9ba8ba;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-active="1"] {
  background: linear-gradient(180deg, #e8eff8, #c4d2e4);
  color: #101620;
  font-weight: 400;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend {
  border-radius: 8px;
  background: linear-gradient(90deg, rgba(14, 20, 29, 0.86), rgba(11, 16, 24, 0.74));
  backdrop-filter: blur(12px);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.54);
}

/* 右侧霜夜通透玻璃抽屉与明度分层卡片 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane {
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(17, 23, 32, 0.92) 0%, rgba(11, 15, 22, 0.95) 100%);
  backdrop-filter: blur(18px);
  box-shadow: -18px 0 54px rgba(0, 0, 0, 0.76), 0 14px 36px rgba(0, 0, 0, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-bar {
  background: rgba(255, 255, 255, 0.035);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab {
  font-family: ${FONT_SERIF};
  border-radius: 6px;
  color: #8f9eb2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab[data-active="1"] {
  background: rgba(154, 196, 238, 0.2);
  color: #eef4fc;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-title {
  font-family: ${FONT_SERIF};
  font-size: 12.5px;
  letter-spacing: 0.08em;
  color: #dce6f4;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-report-card {
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.045);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.34);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="advantage"] {
  background: rgba(58, 128, 92, 0.16);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="disadvantage"] {
  background: rgba(168, 52, 60, 0.18);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-banner {
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.055);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.34);
}

/* 油画实景建筑「现场使用 & 驻守人员」专属内景样式 */
#${CAMP_PANEL_ROOT_ID} .igs-oil-use-crew {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 11px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  color: #eceae4;
  text-align: left;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  overflow: hidden;
  background: #141c28;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 18%;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-avatar em {
  font-style: normal;
  font-family: ${FONT_SERIF};
  font-size: 14px;
  font-weight: 400;
  color: #d6e4f6;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1 1 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-meta strong {
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  color: #eceae4;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-meta span {
  font-size: 10.5px;
  color: rgba(236, 234, 228, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-empty {
  padding: 9px 11px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  font-size: 11.5px;
  color: #8290a4;
  text-align: center;
}

/* 底栏无描边通透维生条与柔和凹槽资源项 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud {
  background: linear-gradient(180deg, rgba(16, 22, 31, 0.94) 0%, rgba(10, 14, 21, 0.97) 100%);
  backdrop-filter: blur(16px);
  box-shadow: 0 -10px 28px rgba(0, 0, 0, 0.58);
  gap: 3px 5px;
  padding: 4px 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-metrics {
  padding-right: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud-art {
  width: 15px;
  height: 15px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip {
  padding: 2px 4px;
  gap: 3px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.05);
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock {
  gap: 3px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn {
  padding: 0 6px;
  border-radius: 6px;
  background: rgba(214, 228, 246, 0.1);
  color: #dce6f4;
  font-family: ${FONT_SERIF};
  font-size: 11px;
  letter-spacing: 0.03em;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn:hover,
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-active="1"] {
  background: linear-gradient(180deg, #e8eff8, #c4d2e4);
  color: #101620;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.48), 0 0 14px rgba(214, 228, 246, 0.24);
}

#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-plate-pos="top"] {
  flex-direction: column-reverse;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-plate-pos="top"] .igs-hs-plate {
  margin-top: 0;
  margin-bottom: -14%;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-hs-kind="bed"][data-stage="seed"] .igs-hs-sprite {
  filter: saturate(0.62) brightness(0.88) drop-shadow(0 6px 8px rgba(5, 9, 14, 0.62));
  transform: scale(0.84);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vitals-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 10px;
  margin: 2px 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-row {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: #a9b4c5;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-label {
  flex: none;
  color: #959ead;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-bar {
  flex: 1;
  height: 4px;
  background: rgba(225, 232, 241, 0.14);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-fill {
  display: block;
  height: 100%;
  transition: width 0.25s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-fill[data-kind="stamina"] {
  background: linear-gradient(90deg, #5da86e, #8ee09c);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-fill[data-kind="energy"] {
  background: linear-gradient(90deg, #4b8ec8, #8cc8f4);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-fill[data-low="1"] {
  background: linear-gradient(90deg, #c64b3b, #ef7e66);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-val {
  flex: none;
  min-width: 22px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #ced5dd;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip[data-camp-metric="lead-vitals"][data-tone="bad"] {
  
  color: #ffb2a4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip[data-camp-metric="lead-vitals"][data-tone="accent"] {
  
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-backdrop {
  z-index: 950;
  background: rgba(8, 5, 5, 0.86);
  backdrop-filter: blur(6px);
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-modal {
  max-width: 480px;
  
  background: linear-gradient(180deg, rgba(28, 13, 12, 0.98), rgba(12, 10, 10, 0.99));
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-head {
  padding: 16px 22px 10px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-head h2 {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 20px;
  font-weight: 400;
  letter-spacing: 0.12em;
  color: #dfe6ef;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-sub {
  font-size: 12px;
  color: #a5b0c0;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-body {
  padding: 16px 22px 20px;
  color: #d2d8e1;
  font-size: 13px;
  line-height: 1.7;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-body p {
  margin: 0 0 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-body [data-gameover-review] {
  margin: 0 0 14px;
}

/* ====== 跨日汇总、告急与死亡告别（无描边冷灰层级） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip[data-critical="1"] {
  background: rgba(168, 48, 56, 0.28);
  box-shadow: 0 0 14px rgba(214, 72, 82, 0.32);
}
#${CAMP_PANEL_ROOT_ID} .igs-chip-alert {
  font-size: 10px;
  font-weight: 700;
  color: #ffb8be;
  background: rgba(186, 46, 58, 0.42);
  padding: 1px 6px;
  border-radius: 3px;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-death-countdown {
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: 4px;
  font-size: 11px;
  line-height: 1.5;
  color: #ffd3d6;
  background: rgba(162, 44, 54, 0.24);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-death-countdown[data-urgent="1"] {
  background: rgba(190, 48, 58, 0.38);
  color: #ffe6e8;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-backdrop {
  z-index: 930;
  background: rgba(9, 11, 15, 0.78);
  backdrop-filter: blur(8px);
}
#${CAMP_PANEL_ROOT_ID} .igs-death-backdrop {
  z-index: 940;
  background: rgba(7, 9, 13, 0.86);
  backdrop-filter: blur(8px);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal {
  max-width: 600px;
  width: min(600px, calc(100vw - 28px));
  max-height: min(84vh, 720px);
  display: flex;
  flex-direction: column;
  background: linear-gradient(180deg, rgba(25, 29, 36, 0.97), rgba(15, 18, 24, 0.98));
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.62);
}
#${CAMP_PANEL_ROOT_ID} .igs-death-modal {
  max-width: 500px;
  width: min(500px, calc(100vw - 28px));
  background: linear-gradient(180deg, rgba(27, 22, 26, 0.98), rgba(14, 15, 20, 0.99));
  box-shadow: 0 26px 70px rgba(0, 0, 0, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-slot {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: radial-gradient(circle at 50% 35%, rgba(56, 66, 82, 0.36), rgba(13, 16, 22, 0.94));
  display: flex;
  align-items: center;
  justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-slot img,
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(8, 12, 18, 0.08) 0%, rgba(8, 12, 18, 0.24) 55%, rgba(7, 10, 16, 0.88) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-caption {
  position: absolute;
  left: 18px;
  right: 18px;
  bottom: 12px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 2px;
  pointer-events: none;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-caption span {
  font-size: 11px;
  letter-spacing: 0.12em;
  color: rgba(212, 222, 236, 0.78);
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-caption strong {
  font-family: ${FONT_SERIF};
  font-size: 19px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: #edf2fa;
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: rgba(212, 220, 232, 0.68);
  font-size: 12px;
  letter-spacing: 0.1em;
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-placeholder strong {
  font-family: ${FONT_SERIF};
  font-size: 18px;
  font-weight: 400;
  color: rgba(235, 240, 248, 0.88);
  letter-spacing: 0.16em;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-head {
  padding: 18px 22px 12px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  background: rgba(255, 255, 255, 0.03);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-head h2 {
  margin: 6px 0 0;
  font-family: ${FONT_SERIF};
  font-size: 19px;
  font-weight: 400;
  letter-spacing: 0.1em;
  color: #edf1f7;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-tabs {
  padding: 8px 22px 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-body {
  padding: 14px 22px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-pinned {
  padding: 12px 14px;
  border-radius: 6px;
  background: rgba(168, 48, 56, 0.24);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-pinned-title {
  font-size: 13px;
  font-weight: 700;
  color: #ffd8dc;
  margin-bottom: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-pinned-desc {
  font-size: 12px;
  color: #e4d6d8;
  line-height: 1.6;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-sec {
  padding: 11px 14px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.035);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-sec h4 {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #c2ccd9;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-sub-alert {
  margin-bottom: 8px;
  padding: 6px 10px;
  border-radius: 4px;
  font-size: 12px;
  color: #ffcdd2;
  background: rgba(176, 52, 62, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #d6dde8;
  line-height: 1.6;
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-list li[data-tone="bad"] { color: #ffcfd4; }
#${CAMP_PANEL_ROOT_ID} .igs-daily-list li[data-tone="good"] { color: #b7e4c7; }
#${CAMP_PANEL_ROOT_ID} .igs-daily-list li[data-tone="warn"] { color: #d8e2ef; }
#${CAMP_PANEL_ROOT_ID} .igs-daily-muted {
  font-size: 12px;
  color: rgba(196, 206, 220, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-foot {
  padding: 12px 22px 16px;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  background: rgba(255, 255, 255, 0.025);
}

/* ====== 动画关键帧 ====== */
@keyframes igsFxFlicker { 0% { opacity: 0.65; transform: translateX(-50%) scale(0.92); } 100% { opacity: 1; transform: translateX(-50%) scale(1.1); } }
@keyframes igsFxEmberRise { 0% { opacity: 0; transform: translateY(0) scale(0.7); } 25% { opacity: 1; } 100% { opacity: 0; transform: translateY(-30px) translateX(5px) scale(0.4); } }
@keyframes igsFxSmokeRise { 0% { opacity: 0; transform: translate(-50%, 0) scale(0.6); } 30% { opacity: 0.55; } 100% { opacity: 0; transform: translate(-35%, -34px) scale(1.85); } }
@keyframes igsFxRipple { 0% { opacity: 0.88; transform: translate(-50%, -50%) scale(0.6); } 100% { opacity: 0; transform: translate(-50%, -50%) scale(1.55); } }
@keyframes igsFxDropFall { 0% { opacity: 0; transform: translateY(0); } 25% { opacity: 0.9; } 100% { opacity: 0; transform: translateY(20px); } }
@keyframes igsFxSparkPop { 0% { opacity: 0; transform: translate(0, 0) scale(0.5); } 30% { opacity: 1; transform: translate(5px, -10px) scale(1); } 100% { opacity: 0; transform: translate(11px, -22px) scale(0.3); } }
@keyframes igsFxSearchSweep { 0% { transform: rotate(-32deg); opacity: 0.45; } 50% { opacity: 0.78; } 100% { transform: rotate(28deg); opacity: 0.45; } }
@keyframes igsFxBeaconPulse { 0%, 100% { opacity: 0.45; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.22); } }
@keyframes igsPinBob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
@keyframes igsEventBubbleBob {
  0%, 100% { transform: translate(var(--igs-pin-tx, -50%), var(--igs-pin-ty, -100%)); }
  50% { transform: translate(var(--igs-pin-tx, -50%), calc(var(--igs-pin-ty, -100%) - 3px)); }
}
@keyframes igsSparkleTwinkle {
  0%, 100% { opacity: 0.14; transform: scale(0.58) rotate(0deg); }
  22% { opacity: 0.86; transform: scale(1.02) rotate(0deg); }
  38% { opacity: 0.24; transform: scale(0.72) rotate(12deg); }
  58% { opacity: 0.94; transform: scale(1.08) rotate(0deg); }
  76% { opacity: 0.18; transform: scale(0.62) rotate(-8deg); }
}
@keyframes igsRoamerWalk { 0%, 100% { transform: translateY(0) rotate(-2deg); } 50% { transform: translateY(-3px) rotate(2deg); } }


/* ====== V4 冷灰厚涂油画画布质感层（无描边、零黄褐、明显可见画布与刮刀厚涂笔触） ====== */
#${CAMP_LAUNCHER_ID} {
  border-radius: 4px;
  font-family: ${FONT_SERIF};
  font-weight: 400;
  background:
    linear-gradient(164deg, rgba(18, 25, 36, 0.52) 0%, rgba(9, 13, 20, 0.68) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.72);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.85);
}
#${CAMP_LAUNCHER_ID}:hover {
  background:
    linear-gradient(168deg, rgba(238, 244, 252, 0.36) 0%, rgba(188, 202, 222, 0.48) 100%),
    url("${OIL_LIGHT}") center / cover no-repeat;
  color: #0d131d;
  text-shadow: none;
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
  border-radius: 4px;
  background:
    linear-gradient(180deg, rgba(9, 13, 19, 0.58) 0%, rgba(6, 9, 15, 0.72) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
}

/* 顶部指挥条、底部停靠与悬浮地图控件：深冷灰油画底布 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-header {
  background:
    linear-gradient(180deg, rgba(12, 17, 25, 0.54) 0%, rgba(7, 10, 16, 0.68) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
  background-blend-mode: normal;
  background-size: auto, cover;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.58);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.85);
}
/* 导航在实景和图纸模式下都用固定宽度细框标示层级，切换时不改变布局。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab {
  margin: 4px 2px;
  padding: 0 13px;
}
#${CAMP_PANEL_ROOT_ID} :is(.igs-camp-tab, .igs-camp-drawer-tab, .igs-zone-tab-pill, .igs-camp-mode-pill, .igs-camp-cam-pill, .igs-camp-dock-btn) {
  border: 1px solid rgba(236, 240, 246, 0.14);
  border-radius: 3px;
  background: rgba(24, 32, 44, 0.68);
  color: #cdd9e8;
  font-weight: 400;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.24);
  transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} :is(.igs-camp-tab, .igs-camp-drawer-tab, .igs-zone-tab-pill, .igs-camp-mode-pill, .igs-camp-cam-pill, .igs-camp-dock-btn):hover {
  background: rgba(46, 60, 78, 0.78);
  border-color: rgba(236, 240, 246, 0.32);
  color: #f4f8ff;
}
#${CAMP_PANEL_ROOT_ID} :is(.igs-camp-tab, .igs-camp-drawer-tab, .igs-zone-tab-pill, .igs-camp-mode-pill, .igs-camp-cam-pill, .igs-camp-dock-btn)[data-active="1"] {
  border-color: rgba(192, 214, 242, 0.52);
  background: rgba(74, 93, 116, 0.76);
  color: #f7faff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] .igs-tab-count {
  background: rgba(232, 240, 250, 0.22);
  color: #f7faff;
}
#${CAMP_PANEL_ROOT_ID} .igs-legend-item {
  opacity: 0.78;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud {
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill {
  padding: 5px 11px;
  border-radius: 3px;
  font-size: 11px;
  background: rgba(74, 18, 22, 0.88);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.58);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #c63e38;
  box-shadow: 0 0 8px rgba(198, 62, 56, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-badge[data-tone="accent"] {
  background: rgba(202, 220, 242, 0.90);
  color: #0e141e;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-clock-badge,
#${CAMP_PANEL_ROOT_ID} .igs-clock-chronometer,
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend,
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-band,
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast {
  border-radius: 4px;
  background:
    linear-gradient(166deg, rgba(14, 20, 29, 0.54) 0%, rgba(7, 11, 17, 0.70) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.64);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-hs-plate {
  border-radius: 3px;
  background:
    linear-gradient(164deg, rgba(22, 30, 42, 0.52) 0%, rgba(10, 15, 23, 0.68) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.56);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pill {
  border-radius: 3px;
  background:
    linear-gradient(164deg, rgba(26, 35, 48, 0.68) 0%, rgba(12, 18, 27, 0.82) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.56);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-active="1"] .igs-camp-dock-badge:not([data-tone="accent"]):not([data-tone="bad"]) {
  background: rgba(232, 240, 250, 0.24);
  color: #f7faff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn {
  padding: 5px 10px;
}

/* 右侧抽屉、幸存者检视厅、作战室分栏与所有弹窗：厚涂暗画布外壳 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane,
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-drawer,
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-hall,
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-roster-col,
#${CAMP_PANEL_ROOT_ID} .igs-camp-warroom-col,
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal,
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-modal,
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-modal,
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-modal,
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-card,
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal,
#${CAMP_PANEL_ROOT_ID} .igs-death-modal,
#${CAMP_PANEL_ROOT_ID} .igs-gameover-modal {
  border-radius: 4px;
  background:
    linear-gradient(170deg, rgba(13, 18, 26, 0.52) 0%, rgba(7, 10, 16, 0.68) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
  box-shadow: 0 22px 58px rgba(0, 0, 0, 0.78);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.8);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-stage {
  background:
    radial-gradient(ellipse 68% 58% at 50% 42%, rgba(72, 92, 118, 0.24), transparent 72%),
    linear-gradient(175deg, rgba(14, 19, 28, 0.44) 0%, rgba(7, 10, 16, 0.68) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tabs,
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-bar,
#${CAMP_PANEL_ROOT_ID} .igs-daily-head,
#${CAMP_PANEL_ROOT_ID} .igs-daily-foot {
  background:
    linear-gradient(180deg, rgba(20, 28, 40, 0.44) 0%, rgba(10, 14, 22, 0.56) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
}

/* 抽屉内卡牌、命令条、幸存者名片、建筑/威胁/探索/日报卡片：中暗厚涂刮刀肌理 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-section,
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row,
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-report-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-incident-card,
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-card,
#${CAMP_PANEL_ROOT_ID} .igs-threat-card,
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip,
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-strip,
#${CAMP_PANEL_ROOT_ID} .igs-quest-clues-box,
#${CAMP_PANEL_ROOT_ID} .igs-quest-next-box,
#${CAMP_PANEL_ROOT_ID} .igs-camp-quest-strip,
#${CAMP_PANEL_ROOT_ID} .igs-daily-sec {
  border-radius: 4px;
  background:
    linear-gradient(164deg, rgba(24, 33, 46, 0.48) 0%, rgba(11, 16, 25, 0.64) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card[data-selected="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card:hover,
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card:hover,
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card:hover,
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row:hover {
  background:
    linear-gradient(164deg, rgba(44, 58, 78, 0.46) 0%, rgba(18, 26, 38, 0.62) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 14px 30px rgba(0, 0, 0, 0.64);
}
/* 按钮体系：克制哑光厚涂四档层级（仅核心主行动用暖象牙石膏白；常规交互键用顺滑冷岩厚涂，去掉生硬顶部塑料反光条） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn,
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn,
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-go,
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip {
  border: 1px solid rgba(236, 240, 246, 0.14);
  border-radius: 3px;
  font-family: ${FONT_SERIF};
  letter-spacing: 0.05em;
  background:
    linear-gradient(172deg, rgba(68, 88, 114, 0.66) 0%, rgba(44, 60, 82, 0.78) 54%, rgba(30, 42, 60, 0.86) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  color: #eef4fc;
  font-weight: 400;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.46);
  text-shadow: 0 1px 2px rgba(4, 8, 16, 0.82);
  transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease, color 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-go:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip:hover:not(:disabled) {
  border-color: rgba(236, 240, 246, 0.32);
  transform: translateY(-1px);
  background:
    linear-gradient(172deg, rgba(92, 116, 148, 0.76) 0%, rgba(60, 78, 106, 0.84) 56%, rgba(42, 56, 78, 0.90) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  color: #ffffff;
  box-shadow: 0 7px 18px rgba(0, 0, 0, 0.56), 0 0 12px rgba(176, 206, 242, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:active:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn:active:not(:disabled) {
  transform: translateY(0.5px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-primary="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip[data-selected="1"],
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn,
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn[data-primary="1"] {
  border: 1px solid rgba(236, 240, 246, 0.44);
  border-radius: 3px;
  font-family: ${FONT_SERIF};
  letter-spacing: 0.05em;
  background:
    linear-gradient(172deg, rgba(232, 237, 244, 0.74) 0%, rgba(198, 208, 222, 0.80) 100%),
    url("${OIL_LIGHT}") center / cover no-repeat;
  color: #10151e;
  font-weight: 400;
  text-shadow: none;
  box-shadow: 0 7px 18px rgba(0, 0, 0, 0.52);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-primary="1"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn:hover {
  transform: translateY(-1px);
  background:
    linear-gradient(172deg, rgba(244, 248, 254, 0.84) 0%, rgba(214, 224, 236, 0.86) 100%),
    url("${OIL_LIGHT}") center / cover no-repeat;
  color: #080c14;
  box-shadow: 0 9px 22px rgba(0, 0, 0, 0.58), 0 0 14px rgba(216, 230, 248, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:disabled,
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn-bond:disabled {
  opacity: 0.52;
  transform: none;
  background:
    linear-gradient(165deg, rgba(24, 31, 42, 0.64) 0%, rgba(12, 16, 24, 0.76) 100%),
    url("${OIL_CARD}") center / cover no-repeat !important;
  color: #a8b7ca !important;
  text-shadow: none;
  box-shadow: none;
  cursor: not-allowed;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-warn="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"] {
  background:
    linear-gradient(172deg, rgba(154, 42, 52, 0.82) 0%, rgba(96, 24, 32, 0.90) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  color: #fff2f4;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.50);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-warn="1"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"]:hover:not(:disabled) {
  transform: translateY(-1px);
  background:
    linear-gradient(172deg, rgba(178, 52, 62, 0.88) 0%, rgba(116, 30, 40, 0.94) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 7px 16px rgba(0, 0, 0, 0.56), 0 0 12px rgba(210, 66, 78, 0.28);
}

/* 地图可交互入口（分区路牌 / 突发事件气泡）：克制而清晰的哑光冷岩交互牌 */
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign {
  border-radius: 3px;
  background:
    linear-gradient(172deg, rgba(58, 76, 102, 0.80) 0%, rgba(28, 39, 56, 0.90) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  color: #eef4fc;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.64);
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign:hover {
  transform: translate(var(--igs-portal-tx, -50%), calc(var(--igs-portal-ty, -50%) - 2px)) scale(1.05);
  background:
    linear-gradient(172deg, rgba(84, 108, 140, 0.88) 0%, rgba(44, 60, 84, 0.94) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.72), 0 0 12px rgba(182, 212, 246, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble {
  border-radius: 3px;
  background:
    linear-gradient(172deg, rgba(56, 74, 100, 0.86) 0%, rgba(26, 36, 52, 0.94) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  color: #f4f8ff;
  box-shadow: 0 7px 20px rgba(0, 0, 0, 0.72), 0 0 12px rgba(176, 206, 242, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble:hover {
  background:
    linear-gradient(172deg, rgba(82, 104, 136, 0.92) 0%, rgba(42, 56, 78, 0.96) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 9px 24px rgba(0, 0, 0, 0.78), 0 0 16px rgba(196, 222, 252, 0.34);
}

/* ====== 布防图纸（Desk 手绘建筑蓝图态）完整保留 + 整体色温调和 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-mode="desk"][data-active="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-zone-tab-pill[data-active="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-tab[data-active="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-dock-btn[data-active="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-drawer-tab[data-active="1"] {
  border-color: rgba(238, 234, 226, 0.54);
  background: rgba(94, 91, 86, 0.72);
  color: #faf8f4;
  font-weight: 400;
  text-shadow: 0 1px 2px rgba(10, 10, 12, 0.8);
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.48);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-dock-btn[data-active="1"] .igs-camp-dock-badge:not([data-tone="accent"]):not([data-tone="bad"]),
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-tab[data-active="1"] .igs-tab-count {
  background: rgba(238, 234, 226, 0.24);
  color: #faf8f4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-camp-map-hud-row {
  top: 10px;
  left: 12px;
  right: 12px;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-camp-map-hud-top {
  flex: 1 1 0;
  max-width: 52%;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-iso-exp-hud {
  flex: 0 1 46%;
  max-width: 46%;
  gap: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-iso-exp-cmd-btn {
  max-width: 100%;
  white-space: normal;
  text-align: left;
  line-height: 1.3;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-threat-strip {
  width: 100%;
  max-width: 100%;
}
/* 基于 .igs-camp-map-pane 实际宽度的容器查询，窄屏纵向顺排。 */
@container (max-width: 680px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-row {
    top: 10px;
    left: 10px;
    right: 10px;
    gap: 8px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top {
    flex: 1 1 0;
    max-width: 52%;
    gap: 6px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud {
    flex: 0 1 46%;
    max-width: 46%;
    gap: 4px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend {
    padding: 4px 10px 4px 8px;
    gap: 6px;
    font-size: 10.5px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-threat-strip {
    width: 100%;
    padding: 5px 9px;
    gap: 3px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill,
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pill,
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn {
    padding: 4px 8px;
    font-size: 10.5px;
    line-height: 1.32;
  }
}
@container (max-width: 460px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-row {
    top: 8px;
    left: 8px;
    right: 8px;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top,
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud {
    flex: 0 0 auto;
    max-width: 100%;
    width: 100%;
    margin-left: 0;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: flex-start;
  }
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] {
  background:
    linear-gradient(180deg, rgba(20, 21, 24, 0.72) 0%, rgba(12, 13, 16, 0.84) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-header,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-hud,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-side-pane,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-map-legend {
  background:
    linear-gradient(180deg, rgba(26, 27, 30, 0.76) 0%, rgba(15, 16, 19, 0.88) 100%),
    url("${OIL_DARK}") center / cover no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-section,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-build-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-threat-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-threat-strip {
  background:
    linear-gradient(164deg, rgba(34, 36, 40, 0.68) 0%, rgba(19, 21, 25, 0.80) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-btn:not([data-variant="primary"]):not([data-primary="1"]):not([data-variant="danger"]):not([data-warn="1"]):not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-threat-action-btn,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-dock-btn:not([data-active="1"]) {
  background:
    linear-gradient(172deg, rgba(78, 80, 84, 0.66) 0%, rgba(48, 50, 54, 0.82) 100%),
    url("${OIL_CARD}") center / cover no-repeat;
  color: #f2f0ec;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.46);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-drawer-tab:not([data-active="1"]),
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-mode-pill:not([data-active="1"]),
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-zone-tab-pill:not([data-active="1"]),
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-tab:not([data-active="1"]) {
  background: rgba(32, 34, 38, 0.68);
  color: #d6d4ce;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.36);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-camp-btn[data-primary="1"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="desk"] .igs-iso-exp-cmd-btn {
  background:
    linear-gradient(172deg, rgba(238, 235, 230, 0.80) 0%, rgba(206, 202, 196, 0.84) 100%),
    url("${OIL_LIGHT}") center / cover no-repeat;
  color: #141518;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] {
  background: #181716;
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.88);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-camp-terrain-bg {
  /* 完整保留手绘墨线与纸纹，适度去黄调和成中性亚麻素描纸色温，与炭灰指挥界面浑然一体 */
  filter: grayscale(1) brightness(.96) contrast(1.06) !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 92% 92% at 50% 50%, transparent 66%, rgba(16, 15, 14, 0.42) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-sketch-img {
  mix-blend-mode: multiply;
  opacity: 0.94;
  filter: grayscale(1) contrast(1.18);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-empty-mark {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background:
    radial-gradient(circle, #eceae478 30%, #181b2177 62%, transparent 70%);
  color: #181b21;
  box-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-desk-empty-mark,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-desk-empty-mark {
  background: radial-gradient(circle, #eceae4cb 42%, #181b21a6 62%, transparent 70%);
  color: #111317;
  transform: scale(1.12);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-locked-mark {
  width: 44px;
  height: 44px;
  border-radius: 4px;
  background:
    repeating-linear-gradient(-45deg, #181b210f 0 5px, #181b214d 5px 7px);
  color: #22262e;
  box-shadow: 0 2px 8px rgba(24, 18, 16, 0.18);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] .igs-hs-plate {
  border-radius: 3px;
  border: none;
  background:
    radial-gradient(ellipse 98% 92% at 50% 50%, rgba(238, 235, 230, 0.94) 55%, rgba(234, 230, 224, 0.72) 86%, transparent 100%);
  color: #1c1e22;
  text-shadow: none;
  box-shadow: 0 4px 12px rgba(18, 17, 16, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"]:hover .igs-hs-plate {
  background: #eceae4de;
  box-shadow: 0 6px 16px #1113174d;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-lot-name {
  color: #181a1e;
  font-weight: 400;
  text-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-lot-meta {
  color: #4a4e54;
  font-weight: 600;
  text-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-running="1"] .igs-lot-meta {
  color: #22262e;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-threat-stamp {
  left: 39%;
  right: auto;
  top: 26%;
  border-radius: 4px;
  background: rgba(238, 235, 230, 0.95);
  color: #6b1a14;
  box-shadow: 0 6px 18px rgba(18, 17, 16, 0.34), 0 0 10px rgba(156, 37, 27, 0.16);
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-mark {
  background:
    radial-gradient(circle, rgba(156, 37, 27, 0.08) 56%, rgba(156, 37, 27, 0.74) 58%, rgba(156, 37, 27, 0.74) 68%, transparent 72%);
  color: #9c251b;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-copy strong {
  color: #52140e;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-copy em {
  color: #7c3028;
}

/* 衬线标题统一强化画廊厚涂质感 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-title,
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-title,
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-title,
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name,
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-name,
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-name,
#${CAMP_PANEL_ROOT_ID} .igs-threat-title {
  font-family: ${FONT_SERIF};
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-op-figure {
  filter: drop-shadow(0 16px 28px rgba(0, 0, 0, 0.72));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait,
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-avatar img,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-avatar img {
  filter: none;
}

/* ====== 响应式 ====== */
@media (max-width: 1480px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-hud { flex-wrap: wrap; align-items: center; gap: 5px 10px; padding: 6px 12px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-resources { flex: 1 1 auto; flex-wrap: wrap; gap: 3px 6px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-dock { margin-left: auto; }
}
@media (max-width: 1160px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-hall { grid-template-columns: minmax(290px, 0.86fr) minmax(0, 1.14fr); }
}
@media (max-width: 1340px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; padding: 6px 14px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-title-row { flex: 1 1 100%; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-tabs { height: 38px; }
}
@media (max-width: 1080px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-warroom { grid-template-columns: 1fr; }
}
@media (max-width: 860px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-hall { grid-template-columns: 1fr; overflow-y: auto; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-stage { min-height: 340px; }
}
@media (max-width: 820px) {
  #${CAMP_PANEL_ROOT_ID} { padding: 0; align-items: stretch; justify-content: flex-start; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell { width: 100%; height: 100dvh; max-height: 100dvh; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane { width: min(356px, calc(100vw - 20px)); top: 10px; right: 10px; bottom: 10px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-band { right: 12px; }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-model-stage { width: 78px; height: 64px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-stage { width: 88px; height: 72px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-hud { flex-wrap: wrap; align-items: stretch; gap: 4px 6px; padding: 5px 8px; overflow: visible; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-metrics,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-resources { flex: 1 1 100%; flex-wrap: wrap; gap: 2px 4px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-chip { padding: 1px 4px; font-size: 10px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-val { font-size: 11.5px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-hud-art { width: 14px; height: 14px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-dock { flex: 1 1 100%; width: 100%; margin-left: 0; justify-content: space-between; gap: 4px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn { flex: 1 1 0; justify-content: center; padding: 5px 4px; font-size: 11px; }
}
@media (max-width: 720px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-header { padding: 5px 10px; gap: 4px 8px; min-height: 36px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-crest { width: 24px; height: 24px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-title { font-size: 14px; letter-spacing: 0.08em; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-tabs { height: 32px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-tab { padding: 0 10px; font-size: 12.5px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-row { top: 8px; left: 8px; right: 8px; gap: 6px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top { gap: 5px; }
  #${CAMP_PANEL_ROOT_ID} .igs-threat-strip { max-width: 100%; width: 100%; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill,
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pill { padding: 4px 8px; font-size: 10.5px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-stage { min-height: 280px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-figure-wrap { min-height: 150px; max-height: 192px; padding: 8px 10px 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-overlay { padding: 10px 14px 12px; gap: 5px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-name { font-size: 22px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-roster-col { overflow: visible; padding: 10px 10px 14px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card { grid-template-columns: 74px minmax(0, 1fr); gap: 10px; padding: 9px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait-wrap { width: 74px; height: 96px; }
}
@media (max-width: 520px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-row {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top,
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-camp-map-hud-top,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-iso-exp-hud {
    flex: 0 0 auto;
    max-width: 100%;
    width: 100%;
    margin-left: 0;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-iso-exp-hud {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 5px;
  }
}
/* 窄屏与竖屏全幅放大铺满沙盘（零上下空黑边，保持 16:9 精准坐标并支持左右平滑拖拽/滑屏平移） */
@media (max-width: 720px), (max-aspect-ratio: 6/5) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-scroller {
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    touch-action: pan-x;
    cursor: grab;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-scroller::-webkit-scrollbar { display: none; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-scroller[data-dragging="1"] { cursor: grabbing; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-iso-stage,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-iso-stage[data-cam-3d="0"] {
    position: relative;
    top: auto;
    left: auto;
    transform: none;
    height: 100%;
    width: max(100%, calc(100cqh * 16 / 9));
    max-width: none;
    max-height: none;
    border-radius: 0;
    box-shadow: none;
  }
}
/* T05：营地面板打开时彻底禁用并隐藏右下角悬浮入口，防止拦截面板内点击 */
body:has(#${CAMP_PANEL_ROOT_ID}[data-open="1"]) #${CAMP_LAUNCHER_ID},
#${CAMP_PANEL_ROOT_ID}[data-open="1"] ~ #${CAMP_LAUNCHER_ID},
#${CAMP_LAUNCHER_ID}[data-panel-open="1"] {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

/* T06：威胁抽屉战备态势非交互状态徽标（与下方主行动按钮拉开视觉区分，冷灰无描边） */
#${CAMP_PANEL_ROOT_ID} .igs-threat-readiness-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(146, 166, 194, 0.14);
  color: #c2d0e2;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  pointer-events: none;
  user-select: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-readiness-pill[data-adv="advantage"] {
  background: rgba(86, 184, 134, 0.18);
  color: #8de0a8;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-readiness-pill[data-adv="disadvantage"] {
  background: rgba(214, 82, 92, 0.22);
  color: #ff9c9e;
}

/* T20 / R35：压境遭遇抽屉战前硬扛量化预测块（冷灰厚涂无描边） */
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 4px;
  background: rgba(15, 22, 32, 0.86);
  box-shadow: inset 0 1px 0 rgba(216, 228, 244, 0.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-box[data-tone="good"] {
  background: rgba(16, 36, 28, 0.88);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-box[data-tone="warn"] {
  background: rgba(26, 34, 52, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-box[data-tone="bad"] {
  background: rgba(46, 18, 22, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: #e8edf5;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 10.5px;
  color: #a8bdd6;
  font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-forecast-text {
  font-size: 11px;
  line-height: 1.45;
  color: #d0dbe8;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-row {
  margin-top: 2px;
}

/* T24：补救建议定位后的推荐建筑卡片高亮 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card[data-highlighted="1"] {
  background: rgba(34, 56, 84, 0.88);
  box-shadow: 0 0 18px rgba(122, 174, 224, 0.34), inset 0 1px 0 rgba(214, 232, 252, 0.24);
}

/* T21：待处理未过期营地事件红点与时限微标 */
#${CAMP_PANEL_ROOT_ID} .igs-tab-event-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #e85a64;
  box-shadow: 0 0 8px rgba(232, 90, 100, 0.85);
  margin-left: 4px;
  flex: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-tab-event-badge {
  background: rgba(186, 46, 58, 0.42);
  color: #ffd6d9;
}

/* T22：压境态顶栏时间推进警示按钮 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-threat-arrived-warn="1"] {
  background: rgba(154, 38, 48, 0.78);
  color: #fff2f3;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-threat-arrived-warn="1"]:hover {
  background: rgba(182, 46, 58, 0.92);
}

/* ====== Wave 2：双视角事件冷灰微光脉冲气泡（纯 box-shadow 呼吸光晕，零描边） ====== */
@keyframes igsEventColdPulse {
  0%, 100% {
    box-shadow: 0 7px 18px rgba(0, 0, 0, 0.68), 0 0 8px rgba(122, 174, 224, 0.24), 0 0 0 0 rgba(154, 174, 240, 0.22);
  }
  50% {
    box-shadow: 0 9px 22px rgba(0, 0, 0, 0.76), 0 0 18px rgba(154, 174, 240, 0.44), 0 0 26px rgba(122, 174, 224, 0.22);
  }
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-cold-pulse="1"] {
  border: 0;
  outline: none;
  animation: igsEventBubbleBob 2.2s ease-in-out infinite, igsEventColdPulse 2.6s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-view-mode="desk"] {
  background: linear-gradient(172deg, rgba(23, 30, 41, 0.94) 0%, rgba(16, 21, 29, 0.97) 100%);
  color: ${BONE};
  box-shadow: 0 6px 18px rgba(9, 12, 17, 0.56), 0 0 14px rgba(122, 174, 224, 0.30);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-window {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(122, 174, 224, 0.22);
  color: ${COPPER_LIGHT};
  font-family: ${FONT_SANS};
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-window[data-urgent="1"] {
  background: rgba(224, 102, 102, 0.26);
  color: #f6c2c2;
}

/* ====== Wave 2：士气濒临瓦解缓冲窗冷灰低饱和警示条 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-collapse-alert {
  border: 1px solid rgba(224, 102, 102, 0.28);
  outline: none;
  background: linear-gradient(180deg, rgba(44, 24, 28, 0.94), rgba(24, 16, 20, 0.96));
  color: #f4d6d6;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.62);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-collapse-alert:hover {
  background: linear-gradient(180deg, rgba(58, 28, 34, 0.96), rgba(32, 18, 24, 0.98));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip[data-collapse-grace="1"] {
  background: rgba(44, 24, 28, 0.88);
  box-shadow: 0 0 12px rgba(224, 102, 102, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-chip-collapse-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(224, 102, 102, 0.24);
  color: #f5bcbc;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

/* ====== Wave 2：深休整 +6h 快捷条（冷灰明度分层） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-deep-rest-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border-radius: 5px;
  background: ${ASH_2};
  border: 1px solid rgba(232, 237, 245, 0.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-deep-rest-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-deep-rest-title {
  font-size: 12px;
  font-weight: 700;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-deep-rest-meta {
  font-size: 11px;
  color: ${BONE_SUB};
}
/* ====== 方案 A：成员页顶部 3 档「营地作息排班」开关与引擎实时对比预览（冷灰细框） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 5px;
  background: ${ASH_2};
  border: 1px solid rgba(232, 237, 245, 0.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 220px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 8px 9px;
  border: 1px solid rgba(236, 240, 246, 0.14);
  outline: none;
  border-radius: 4px;
  background: ${ASH_1};
  color: ${BONE};
  text-align: left;
  cursor: pointer;
  transition: background 0.14s ease, box-shadow 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt:hover {
  background: ${ASH_3};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt[data-active="1"] {
  background: linear-gradient(180deg, rgba(44, 58, 78, 0.92), rgba(26, 36, 50, 0.96));
  border-color: rgba(122, 174, 224, 0.52);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt[data-active="1"][data-tone="good"] {
  border-color: rgba(111, 209, 156, 0.54);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt[data-active="1"][data-tone="warn"] {
  border-color: rgba(154, 174, 240, 0.54);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  font-size: 12px;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt-eff {
  font-size: 11px;
  color: ${COPPER_LIGHT};
  line-height: 1.35;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt-vitals {
  font-size: 10.5px;
  color: ${BONE_SUB};
  line-height: 1.35;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt-diff {
  font-size: 10.5px;
  color: ${MUTED};
  line-height: 1.35;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-opt[data-active="1"] .igs-camp-schedule-opt-diff {
  color: ${GOOD};
}
@media (max-width: 720px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-schedule-grid {
    grid-template-columns: 1fr;
  }
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-deep-rest-btn] {
  background: rgba(32, 41, 56, 0.92);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-deep-rest-btn]:hover:not(:disabled) {
  background: rgba(44, 58, 78, 0.96);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-deep-rest-btn][data-threat-arrived-warn="1"] {
  background: rgba(74, 28, 34, 0.92);
  color: #ffe6e8;
}

/* ====== Wave 2：Day 14 / 抵近威胁迎战大弹窗（磨砂暗岩玻璃 + 战事氛围头图） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-threat-arrival-modal {
  width: min(560px, calc(100vw - 28px));
  max-height: calc(100dvh - 36px);
  overflow-y: auto;
  color: ${BONE};
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.86), 0 0 28px rgba(196, 62, 62, 0.20);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-arrival-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-arrival-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

/* ====== Wave 2：探索快速检定推进结果与遇敌分支卡片 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-result {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding: 9px 11px;
  border-radius: 5px;
  background: ${ASH_1};
  border: 1px solid rgba(232, 237, 245, 0.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-result[data-encounter="combat"] {
  background: rgba(40, 22, 26, 0.92);
  box-shadow: 0 0 16px rgba(224, 102, 102, 0.18);
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-summary {
  font-size: 12px;
  line-height: 1.5;
  color: ${BONE_SUB};
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-combat-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-quick-completed {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 5px;
  background: linear-gradient(180deg, rgba(24, 42, 36, 0.92), rgba(16, 26, 24, 0.95));
  color: ${BONE};
}

/* ====== Phase 1B + 2B：营地 2.0 流速控条、热力层、工业工单与牛皮纸蓝图工作室（冷灰无描边） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-clock-speed-bar {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 4px;
  border-radius: 4px;
  background: rgba(16, 22, 30, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-speed-btn {
  border: 1px solid rgba(236, 240, 246, 0.14);
  outline: none;
  padding: 2px 6px;
  border-radius: 3px;
  background: transparent;
  color: ${MUTED};
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-speed-btn:hover {
  background: rgba(122, 174, 224, 0.18);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-speed-btn[data-active="1"] {
  border-color: rgba(192, 214, 242, 0.48);
  background: rgba(122, 174, 224, 0.28);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-milestone-btn {
  color: ${COPPER};
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-heatmap-switch {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-heatmap-pill {
  border: 1px solid rgba(236, 240, 246, 0.14);
  outline: none;
  padding: 2px 7px;
  border-radius: 3px;
  background: rgba(20, 27, 36, 0.72);
  color: ${BONE_SUB};
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-heatmap-pill[data-active="1"] {
  border-color: rgba(192, 214, 242, 0.48);
  background: rgba(122, 174, 224, 0.28);
  color: ${BONE};
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-heatmap-badge {
  position: absolute;
  top: -8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  padding: 2px 7px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
  background: rgba(15, 21, 29, 0.92);
  color: ${BONE};
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-heatmap-badge[data-tone="good"] { color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-heatmap-badge[data-tone="warn"] { color: ${WARN}; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-heatmap-badge[data-tone="bad"] { color: ${BAD}; }

#${CAMP_PANEL_ROOT_ID} .igs-lot-clear-btn {
  margin-top: 4px;
  border: 1px solid rgba(236, 240, 246, 0.14);
  outline: none;
  padding: 3px 9px;
  border-radius: 4px;
  background: rgba(122, 174, 224, 0.28);
  color: ${BONE};
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-clear-btn:hover {
  background: rgba(122, 174, 224, 0.44);
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-debris-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(42, 49, 58, 0.85);
  color: ${BONE};
  font-size: 18px;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-spec-pill[data-zone-spec-tier="1"],
#${CAMP_PANEL_ROOT_ID} .igs-zone-spec-pill[data-zone-spec-tier="2"] {
  background: rgba(111, 209, 156, 0.2);
  color: ${GOOD};
  font-weight: 700;
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-metric-btn,
#${CAMP_PANEL_ROOT_ID} .igs-camp-t2-toggle {
  border: 0;
  outline: none;
  cursor: pointer;
  font-family: inherit;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-metric-btn[data-tone="bad"] .igs-chip-val { color: ${BAD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-metric-btn[data-tone="good"] .igs-chip-val { color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-metric-btn[data-tone="warn"] .igs-chip-val { color: ${WARN}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-t2-chip {
  background: rgba(24, 33, 44, 0.9);
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-power-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 5px;
  background: ${ASH_1};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-subtitle {
  font-size: 11.5px;
  font-weight: 700;
  color: ${BONE_SUB};
  margin-bottom: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-branch-group,
#${CAMP_PANEL_ROOT_ID} .igs-camp-mod-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 5px;
  background: rgba(18, 24, 32, 0.78);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mod-row,
#${CAMP_PANEL_ROOT_ID} .igs-camp-mod-opt,
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-row,
#${CAMP_PANEL_ROOT_ID} .igs-bp-list-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 4px;
  background: ${ASH_2};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mod-copy,
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-copy,
#${CAMP_PANEL_ROOT_ID} .igs-bp-list-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: 11.5px;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mod-copy span,
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-copy span,
#${CAMP_PANEL_ROOT_ID} .igs-bp-list-copy span {
  font-size: 10.5px;
  color: ${MUTED};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mod-catalog,
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-list,
#${CAMP_PANEL_ROOT_ID} .igs-bp-list,
#${CAMP_PANEL_ROOT_ID} .igs-ind-drawer,
#${CAMP_PANEL_ROOT_ID} .igs-bp-drawer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-actions,
#${CAMP_PANEL_ROOT_ID} .igs-bp-list-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-ind-bill-form-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-ind-target-input {
  width: 68px;
  padding: 5px 7px;
  border: 0;
  outline: none;
  border-radius: 4px;
  background: ${ASH_0};
  color: ${BONE};
  font-size: 12px;
}

#${CAMP_PANEL_ROOT_ID} .igs-bp-kind-row,
#${CAMP_PANEL_ROOT_ID} .igs-bp-presets-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-bp-kind-pill {
  border: 1px solid rgba(236, 240, 246, 0.14);
  outline: none;
  padding: 4px 9px;
  border-radius: 4px;
  background: ${ASH_2};
  color: ${BONE_SUB};
  font-size: 11.5px;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-bp-kind-pill[data-active="1"] {
  border-color: rgba(192, 214, 242, 0.48);
  background: rgba(122, 174, 224, 0.28);
  color: ${BONE};
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-bp-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 0;
  outline: none;
  border-radius: 5px;
  background: ${ASH_0};
  color: ${BONE};
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
}
#${CAMP_PANEL_ROOT_ID} .igs-bp-approval-wrap,
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-bp-archive {
  margin-top: 4px;
}

/* ==================== Phase 3-4：纪元、科技树、战略外交、需求阶梯与兵工厂 ==================== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-era-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 0;
  border-radius: 3px;
  background: rgba(225, 232, 241, 0.1);
  color: ${BONE};
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-era-pill[data-camp-era="3"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-era-pill[data-camp-era="4"] {
  background: rgba(122, 174, 224, 0.22);
}

#${CAMP_PANEL_ROOT_ID} .igs-tech-drawer,
#${CAMP_PANEL_ROOT_ID} .igs-strat-drawer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-tech-active-box,
#${CAMP_PANEL_ROOT_ID} .igs-strat-settlement-box,
#${CAMP_PANEL_ROOT_ID} .igs-mega-victory-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border: 0;
  border-radius: 5px;
  background: ${ASH_0};
}
#${CAMP_PANEL_ROOT_ID} .igs-tech-list,
#${CAMP_PANEL_ROOT_ID} .igs-zeitgeist-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-tech-node-card,
#${CAMP_PANEL_ROOT_ID} .igs-zeitgeist-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border: 0;
  border-radius: 5px;
  background: ${ASH_0};
}
#${CAMP_PANEL_ROOT_ID} .igs-tech-node-card[data-state="done"],
#${CAMP_PANEL_ROOT_ID} .igs-zeitgeist-card[data-picked="1"] {
  background: rgba(102, 168, 128, 0.14);
}
#${CAMP_PANEL_ROOT_ID} .igs-tech-node-card[data-state="active"] {
  background: rgba(122, 174, 224, 0.14);
}
#${CAMP_PANEL_ROOT_ID} .igs-tech-node-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-zeitgeist-card {
  flex-direction: column;
  align-items: stretch;
}
#${CAMP_PANEL_ROOT_ID} .igs-era-roadmap {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
  margin: 6px 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-era-step {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 7px;
  border: 0;
  border-radius: 4px;
  background: ${ASH_0};
  color: ${MUTED};
  font-size: 10.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-era-step strong {
  font-size: 11px;
  color: ${BONE_SUB};
}
#${CAMP_PANEL_ROOT_ID} .igs-era-step[data-current="1"] {
  background: rgba(122, 174, 224, 0.2);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-era-step[data-current="1"] strong {
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-era-step[data-done="1"] {
  background: rgba(102, 168, 128, 0.16);
}

#${CAMP_PANEL_ROOT_ID} .igs-needs-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 6px 10px;
  margin-top: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-needs-row {
  display: grid;
  grid-template-columns: 56px 1fr 24px;
  align-items: center;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-needs-label {
  font-size: 11px;
  color: ${BONE_SUB};
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-needs-bar {
  position: relative;
  display: block;
  width: 100%;
  height: 6px;
  border-radius: 3px;
  background: rgba(225, 232, 241, 0.1);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-needs-fill {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: ${BONE_SUB};
}
#${CAMP_PANEL_ROOT_ID} .igs-needs-fill[data-tone="good"] { background: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-needs-fill[data-tone="warn"] { background: ${WARN}; }
#${CAMP_PANEL_ROOT_ID} .igs-needs-fill[data-tone="accent"] { background: ${COPPER}; }
#${CAMP_PANEL_ROOT_ID} .igs-needs-val {
  font-family: ${FONT_NUM};
  font-size: 11px;
  color: ${BONE};
  text-align: right;
}
#${CAMP_PANEL_ROOT_ID} .igs-surv-mastery-row,
#${CAMP_PANEL_ROOT_ID} .igs-master-recipes-strip,
#${CAMP_PANEL_ROOT_ID} .igs-council-factions,
#${CAMP_PANEL_ROOT_ID} .igs-armory-odds {
  display: flex; flex-wrap: wrap; gap: 4px 8px; justify-content: space-between;
  font-size: 12px; font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-armory-odds span { white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-forge-count { font: 12px ${FONT_NUM}; color: #eceae4; }
#${CAMP_PANEL_ROOT_ID} .igs-depot:not([hidden]) {
  position: absolute; inset: 0; z-index: 30; overflow: hidden;
  background: rgba(14,16,20,.74); backdrop-filter: blur(28px) saturate(140%);
  color: #eceae6; font: 13px/1.5 ${FONT_SANS}; font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-window {
  box-sizing: border-box; width: min(1040px,92vw); max-height: 100%; margin: 0 auto;
  display: flex; flex-direction: column; gap: clamp(18px,4.2vh,36px);
  padding: clamp(22px,4.2vh,42px) clamp(18px,3vw,36px) 32px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-depot button,.igs-depot-link) {
  appearance: none; background: transparent; color: rgba(236,234,230,.64); box-shadow: none;
  border: 0; text-shadow: none; font: 13px/1.5 ${FONT_SANS}; cursor: pointer; padding: 4px 0;
  transition: background .18s ease, color .18s ease, transform .12s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-head {
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot-head [data-camp-action="close-depot"] {
  width: 40px; height: 40px; display: grid; place-items: center; border-radius: 9px; padding: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-head svg { width: 24px; height: 24px; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-head [role="tablist"] {
  display: flex; gap: 4px; padding: 4px; border-radius: 13px; background: rgba(255,255,255,.048);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot-head [role="tab"] {
  min-width: 96px; height: 34px; font-size: 14px; font-weight: 500; letter-spacing: .08em; border-radius: 9px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot-head [aria-selected="true"] {
  color: #eceae6; background: rgba(255,255,255,.10);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-head small { font-size: 11px; opacity: .6; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-bays {
  justify-self: end; display: flex; align-items: center; gap: 9px; white-space: nowrap;
  /* 音频浮控右距 108px + 按钮 30px + 留白 56px，扣除容器边距与内衬。 */
  margin-right: max(0px,194px + env(safe-area-inset-right) - max(4vw,50vw - 520px) - clamp(18px,3vw,36px));
  font-size: 12px; color: rgba(236,234,230,.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-bays span { font-size: 10px; letter-spacing: .28em; max-width: 12em; overflow: hidden; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-page { overflow-y: auto; overscroll-behavior: contain; scrollbar-color: #ffffff33 transparent; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-body {
  display: grid; grid-template-columns: minmax(0,1fr) minmax(300px,34%); align-items: start; gap: clamp(20px,3.5vw,50px);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-main:only-child { grid-column: 1/-1; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-grid {
  display: grid; grid-template-columns: repeat(auto-fill,minmax(108px,1fr)); gap: 12px; align-content: start;
  max-height: 66dvh; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-empty {
  grid-column: 1/-1; display: grid; justify-items: center; gap: 14px; margin: 18vh 0;
  color: rgba(236,234,230,.48); letter-spacing: .08em;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-empty svg { width: 32px; height: 32px; opacity: .72; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot button.igs-depot-cell {
  position: relative; display: grid; place-items: center; width: 100%; min-width: 0; aspect-ratio: 1/1;
  box-sizing: border-box; padding: 0 10px 12px; border-radius: 12px; background: rgba(255,255,255,.055);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot button.igs-depot-cell:hover { background: rgba(255,255,255,.095); }
#${CAMP_PANEL_ROOT_ID} .igs-depot-cell:active { transform: scale(.97); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot button.igs-depot-cell[aria-current="true"] {
  background: rgba(255,255,255,.13); box-shadow: inset 0 1px 0 rgba(255,255,255,.16); color: #eceae6;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-icon { display: grid; width: 44%; aspect-ratio: 1/1; place-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-icon :is(svg,img) { width: 100%; height: 100%; object-fit: contain; }
#${CAMP_PANEL_ROOT_ID} .igs-depot :is(.igs-depot-icon,.igs-depot-stand) img { mix-blend-mode: screen; filter: contrast(1.2) brightness(.94); }
#${CAMP_PANEL_ROOT_ID} .igs-depot-cell[aria-current="true"] .igs-depot-icon { color: var(--gear,#eceae6); }
#${CAMP_PANEL_ROOT_ID} .igs-depot-corners, #${CAMP_PANEL_ROOT_ID} .igs-depot-caption {
  position: absolute; left: 10px; right: 10px; display: flex; justify-content: space-between; gap: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-corners { top: 8px; font-size: 10px; line-height: 16px; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-corners span { background: rgba(255,255,255,.09); padding: 0 5px; border-radius: 5px; }
#${CAMP_PANEL_ROOT_ID} :is(.igs-depot-corners,.igs-gear-summary) b { color: var(--gear); font-weight: 500; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-caption { inset: auto 8px 10px; gap: 3px; align-items: end; color: #eceae6; line-height: 1.2; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-caption strong {
  font-size: 12px; font-weight: 500; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  text-align: left; overflow: hidden; white-space: normal; overflow-wrap: anywhere; text-wrap: balance;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-caption span { flex: none; font-size: 11px; opacity: .66; font-variant-numeric: tabular-nums; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-detail {
  padding: 26px 26px 24px; border-radius: 14px; background: rgba(255,255,255,.048);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.09); border: 0; color: #eceae6; overflow-wrap: anywhere;
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-item-head { display: flex; align-items: center; gap: 18px; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-stand {
  display: grid; place-items: center; flex: none; width: 64px; height: 64px; border-radius: 12px;
  background: rgba(255,255,255,.065); color: var(--gear,#eceae6);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-stand svg { width: 34px; height: 34px; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-stand img { width: 48px; height: 48px; object-fit: contain; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-copy { min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-gear-summary { font-size: 11px; letter-spacing: .16em; color: rgba(236,234,230,.6); }
#${CAMP_PANEL_ROOT_ID} .igs-depot-detail h3 { margin: 3px 0 6px; color: #eceae6; font: 600 20px/1.35 ${FONT_SANS}; letter-spacing: .04em; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-tags { display: flex; flex-wrap: wrap; gap: 5px; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-tags span {
  padding: 2px 9px; background: rgba(255,255,255,.075); border-radius: 6px; font-size: 11px; color: rgba(236,234,230,.78);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-description {
  margin-top: 20px; padding-top: 18px; border-top: 1px solid rgba(255,255,255,.07);
  font-size: 14px; line-height: 1.75; color: rgba(236,234,230,.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-description > span { float: right; }
#${CAMP_PANEL_ROOT_ID} .igs-armory-condition { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 12px; margin-top: 18px; }
#${CAMP_PANEL_ROOT_ID} .igs-armory-track { display: block; width: 100%; height: 3px; border-radius: 99px; background: rgba(255,255,255,.06); }
#${CAMP_PANEL_ROOT_ID} .igs-depot-cell .igs-armory-track { position: absolute; left: 10px; bottom: 4px; width: calc(100% - 20px); height: 2px; }
#${CAMP_PANEL_ROOT_ID} .igs-armory-track i { display: block; height: 100%; border-radius: inherit; background: rgba(255,255,255,.18); }
#${CAMP_PANEL_ROOT_ID} .igs-armory-track i i { background: var(--gear); }
#${CAMP_PANEL_ROOT_ID} .igs-gear-actions { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 24px; }
#${CAMP_PANEL_ROOT_ID} .igs-gear-actions small { flex-basis: 100%; font-size: 11px; color: rgba(236,234,230,.52); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-gear-actions button {
  height: 38px; padding: 0 20px; border-radius: 9px; background: rgba(255,255,255,.05); color: rgba(236,234,230,.74);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-gear-actions [data-camp-action="armory-repair"] {
  flex: 1; background: rgba(255,255,255,.11); color: #eceae6;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-gear-actions button:enabled:hover { background: rgba(255,255,255,.17); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot button:disabled { color: rgba(236,234,230,.4); cursor: default; }
#${CAMP_PANEL_ROOT_ID} .igs-depot-metrics {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  margin-top: 18px; padding: 10px 16px; border-radius: 12px; background: rgba(255,255,255,.048);
}
#${CAMP_PANEL_ROOT_ID} .igs-depot-metrics .igs-camp-chip { display: flex; align-items: center; gap: 8px; background: transparent; padding: 4px 0; border: 0; box-shadow: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-depot .igs-chip-label { color: rgba(236,234,230,.64); font-size: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-depot .igs-camp-chip .igs-chip-val { color: #eceae6; font-size: 14px; }
@media (max-width: 960px) {
  #${CAMP_PANEL_ROOT_ID} .igs-depot-head { grid-template-columns: 40px 1fr 40px; gap: 6px; }
  #${CAMP_PANEL_ROOT_ID} .igs-depot-head [role="tablist"] { justify-self: center; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-depot-head [role="tab"] { min-width: 68px; }
  #${CAMP_PANEL_ROOT_ID} .igs-depot-bays { grid-column: 1/-1; justify-self: center; margin: 0; }
}
@media (max-width: 740px) {
  #${CAMP_PANEL_ROOT_ID} .igs-depot-body { grid-template-columns: minmax(0,1fr); gap: 18px; }
  #${CAMP_PANEL_ROOT_ID} .igs-depot-grid { max-height: 36dvh; }
  #${CAMP_PANEL_ROOT_ID} .igs-depot-detail { padding: 18px; }
}
@media (max-width: 520px) {
  #${CAMP_PANEL_ROOT_ID} .igs-depot-window { padding-top: calc(48px + env(safe-area-inset-top)); }
}
#${CAMP_PANEL_ROOT_ID} .igs-armory-bridge-cards {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-council-issue {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
  padding: 8px 10px;
  border: 0;
  border-radius: 5px;
  background: ${ASH_0};
}
#${CAMP_PANEL_ROOT_ID} .igs-council-issue-title {
  font-size: 12.5px;
  font-weight: 700;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-council-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

/* ==================== R3-A1：磨砂玻璃军情档案基底、五色公章落印、探索迷雾与聚光灯引导 ==================== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-backdrop {
  background: rgba(6, 9, 13, 0.62);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  transition: opacity 0.22s ease;
}

#${CAMP_PANEL_ROOT_ID} .igs-report-frosted,
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal,
#${CAMP_PANEL_ROOT_ID} .igs-threat-arrival-modal,
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal,
#${CAMP_PANEL_ROOT_ID} .igs-death-modal,
#${CAMP_PANEL_ROOT_ID} .igs-gameover-modal,
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-modal,
#${CAMP_PANEL_ROOT_ID} .igs-camp-fullmoon-modal,
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-modal,
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-modal {
  position: relative;
  border-radius: 8px;
  background: linear-gradient(160deg, rgba(22, 27, 34, 0.82) 0%, rgba(12, 15, 20, 0.88) 100%);
  backdrop-filter: blur(18px) saturate(118%);
  -webkit-backdrop-filter: blur(18px) saturate(118%);
  border: 1px solid rgba(232, 214, 184, 0.16);
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 245, 224, 0.12);
  transition: transform 0.22s ease, opacity 0.22s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal.igs-camp-event-modal {
  width: min(540px, 94vw);
  max-height: calc(100dvh - 36px);
  overflow-y: auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal.igs-camp-cs-modal {
  width: min(740px, 94vw);
  max-height: calc(100dvh - 36px);
  overflow-y: auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal.igs-gameover-modal {
  width: min(520px, 94vw);
  max-width: 520px;
  max-height: calc(100dvh - 36px);
  overflow-y: auto;
  box-shadow: 0 28px 76px rgba(0, 0, 0, 0.78), 0 0 32px rgba(168, 44, 48, 0.18), inset 0 1px 0 rgba(255, 232, 220, 0.10);
}
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal .igs-daily-head,
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal .igs-daily-foot,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-daily-head,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-daily-foot,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-camp-modal-head,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-story-archive-head,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-story-archive-foot {
  background: linear-gradient(180deg, rgba(255, 248, 234, 0.045) 0%, rgba(12, 16, 22, 0.18) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-daily-head,
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal .igs-daily-head,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-camp-modal-head,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-story-archive-head {
  border-bottom: 1px solid rgba(232, 214, 184, 0.10);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-daily-foot,
#${CAMP_PANEL_ROOT_ID} .igs-daily-report-modal .igs-daily-foot,
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-story-archive-foot {
  border-top: 1px solid rgba(232, 214, 184, 0.10);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-frosted .igs-daily-sec {
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(232, 214, 184, 0.10);
  border-radius: 6px;
  box-shadow: none;
}
/* 报告顶部军情档案编号条（独立文档流，避免与大图右上角徽章重叠） */
#${CAMP_PANEL_ROOT_ID} .igs-report-file-code {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 7px 14px 5px;
  z-index: 4;
  font-family: "JetBrains Mono", "Cascadia Mono", Consolas, "SFMono-Regular", Menlo, monospace;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.16em;
  line-height: 1.25;
  color: rgba(232, 214, 184, 0.56);
  background: rgba(10, 14, 20, 0.42);
  border-bottom: 1px solid rgba(232, 214, 184, 0.08);
  text-transform: uppercase;
  pointer-events: none;
  user-select: none;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-card .igs-report-file-code {
  padding: 0 0 6px;
  margin-bottom: 6px;
  background: transparent;
}

/* 顶部大图区底部平滑羽化融入磨砂正文 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero {
  position: relative;
  min-height: 156px;
  max-height: 224px;
  background: transparent;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 54%;
  pointer-events: none;
  z-index: 1;
  background: linear-gradient(
    180deg,
    rgba(16, 20, 26, 0) 0%,
    rgba(16, 20, 26, 0.46) 52%,
    rgba(15, 19, 25, 0.90) 86%,
    rgba(15, 19, 25, 0.98) 100%
  );
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-vignette {
  background:
    linear-gradient(180deg, rgba(7, 11, 16, 0.44) 0%, rgba(7, 11, 16, 0.04) 36%, rgba(13, 17, 23, 0.42) 72%, rgba(15, 19, 25, 0.94) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-bar,
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-title {
  z-index: 3;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-title h2,
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-title h3 {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 19px;
  font-weight: 400;
  letter-spacing: 0.08em;
  color: #edf2f9;
  text-shadow: 0 2px 12px rgba(0, 0, 0, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero[data-has-portrait="1"] .igs-camp-outcome-hero-title {
  padding-right: 122px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-hero-portrait {
  position: absolute;
  right: 12px;
  bottom: 0;
  height: 94%;
  width: 118px;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  pointer-events: none;
  -webkit-mask-image: linear-gradient(180deg, #000 0%, #000 72%, transparent 100%);
  mask-image: linear-gradient(180deg, #000 0%, #000 72%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-hero-portrait img {
  height: 100%;
  width: auto;
  max-width: 100%;
  object-fit: contain;
  object-position: bottom center;
  filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.78));
  opacity: 0.94;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-body {
  position: relative;
  z-index: 2;
  margin-top: -10px;
  padding-top: 16px;
}

#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint {
  color: #eceae4;
  background: #292a2b;
  border: 1px solid rgba(236,234,228,.35);
  border-radius: 8px;
  margin: 10px 0;
  padding: 10px 12px;
  line-height: 1.5;
  font-size: 14px;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint summary {
  cursor: pointer;
  padding: 6px 0;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(142px, 100%), 1fr));
  gap: 8px;
  margin-top: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint-list button {
  display: grid;
  align-content: start;
  text-align: left;
  gap: 3px;
  padding: 10px;
  border-radius: 6px;
  background: #202122;
  color: #eceae4;
  border: 1px solid rgba(236,234,228,.42);
  font: inherit;
  cursor: pointer;
  overflow-wrap: anywhere;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint-list button:is(:hover,:focus-visible) {
  background: #38393a;
  border-color: #eceae4;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint :focus-visible { outline: 1px solid #eceae4; }
#${CAMP_PANEL_ROOT_ID} .igs-story-blueprint-list :is(small,span) { font-size: 12px; opacity: .85; }
@media (max-width: 480px) {
  #${CAMP_PANEL_ROOT_ID} .igs-story-blueprint-list { grid-template-columns: 1fr; }
}

/* ====== 特殊事件弹窗：剧情导语与行动底栏 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-body {
  gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-story {
  font-size: 13.5px;
  line-height: 1.72;
  color: #e4ebf4;
  padding: 11px 13px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(232, 214, 184, 0.10);
  white-space: pre-wrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 10px;
  margin-top: 2px;
  border-top: 1px solid rgba(232, 214, 184, 0.10);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-foot-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ====== 废土基石三选一弹窗：磨砂玻璃三联选项卡片 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-body {
  gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-grid {
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 9px;
  padding: 13px 12px;
  text-align: left;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(232, 214, 184, 0.15);
  color: ${BONE};
  cursor: pointer;
  transition: transform 0.15s ease, background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card:hover {
  transform: translateY(-2px);
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(232, 214, 184, 0.44);
  box-shadow:
    0 12px 26px rgba(0, 0, 0, 0.48),
    0 0 16px rgba(232, 214, 184, 0.14);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-cta {
  width: 100%;
  text-align: center;
  padding: 6px 8px;
  border-radius: 4px;
  background: rgba(232, 214, 184, 0.11);
  border: 1px solid rgba(232, 214, 184, 0.20);
  color: #ece1cb;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card:hover .igs-camp-cs-cta {
  background: rgba(232, 214, 184, 0.20);
  border-color: rgba(232, 214, 184, 0.42);
  color: #fff8ea;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-foot {
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
  border-top: 1px solid rgba(232, 214, 184, 0.10);
}
@media (max-width: 680px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-cs-grid {
    grid-template-columns: 1fr;
  }
}

/* ====== 过往剧情目录弹窗：磨砂玻璃底板与细边框章节卡片 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-backdrop {
  background: rgba(6, 9, 13, 0.62);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-modal.igs-report-frosted .igs-story-chapter-item {
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(232, 214, 184, 0.12);
  transition: background 0.15s ease, border-color 0.15s ease, transform 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-modal.igs-report-frosted .igs-story-chapter-item:hover {
  background: rgba(255, 255, 255, 0.085);
  border-color: rgba(232, 214, 184, 0.36);
  transform: translateX(2px);
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
}

/* ====== 阵亡讣告与 Game Over 终局头图羽化统一 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-death-modal .igs-emotion-art-slot {
  position: relative;
}
#${CAMP_PANEL_ROOT_ID} .igs-death-modal .igs-emotion-art-slot::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 48%;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(15, 19, 25, 0) 0%, rgba(14, 18, 24, 0.94) 100%);
}

/* ====== 公章盖章签收按钮（五色系 + 落印动效 + 墨迹涟漪 + 微震收起） ====== */
@keyframes igsStampSlam {
  0% {
    transform: scale(1.9) rotate(-22deg);
    opacity: 0.25;
  }
  62% {
    transform: scale(0.94) rotate(-10deg);
    opacity: 1;
  }
  100% {
    transform: scale(1) rotate(-10deg);
    opacity: 1;
  }
}
@keyframes igsStampInkRing {
  0% {
    transform: scale(0.84);
    opacity: 0.72;
  }
  100% {
    transform: scale(1.42);
    opacity: 0;
  }
}
@keyframes igsStampModalShake {
  0% { transform: translate3d(0, 0, 0); }
  25% { transform: translate3d(1.5px, 1.5px, 0); }
  55% { transform: translate3d(-1.5px, 0.5px, 0); }
  80% { transform: translate3d(0.75px, -0.75px, 0); }
  100% { transform: translate3d(0, 0, 0); }
}
@keyframes igsReportCloseOut {
  0% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  100% {
    opacity: 0;
    transform: translateY(8px) scale(0.975);
  }
}

#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn {
  --igs-stamp-ink: #e05a54;
  --igs-stamp-ink-strong: #f37b74;
  --igs-stamp-border: rgba(224, 90, 84, 0.62);
  --igs-stamp-inner: rgba(224, 90, 84, 0.34);
  --igs-stamp-bg: rgba(186, 46, 48, 0.08);
  --igs-stamp-bg-hover: rgba(196, 52, 54, 0.17);
  --igs-stamp-glow: rgba(224, 90, 84, 0.36);

  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 124px;
  padding: 7px 18px 6px;
  margin-left: auto;
  border-radius: 5px;
  border: 1.5px dashed var(--igs-stamp-border);
  outline: none;
  background: var(--igs-stamp-bg);
  color: var(--igs-stamp-ink-strong);
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.14em;
  line-height: 1.25;
  text-align: center;
  cursor: pointer;
  user-select: none;
  transform: rotate(-8deg);
  transform-origin: center center;
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.04),
    0 4px 14px rgba(0, 0, 0, 0.34);
  transition:
    transform 0.18s cubic-bezier(0.22, 0.85, 0.36, 1),
    background 0.18s ease,
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    color 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn::before {
  content: "";
  position: absolute;
  inset: 3px;
  border-radius: 3px;
  border: 1px solid var(--igs-stamp-inner);
  pointer-events: none;
  transition: border-color 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn::after {
  content: "";
  position: absolute;
  inset: -4px;
  border-radius: 7px;
  border: 2px solid var(--igs-stamp-ink);
  opacity: 0;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn .igs-stamp-main {
  display: block;
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: inherit;
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn .igs-stamp-sub,
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn small {
  display: block;
  font-family: ${FONT_SANS};
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.16em;
  color: var(--igs-stamp-ink);
  opacity: 0.82;
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn:hover:not(:disabled) {
  transform: rotate(-8deg) scale(1.06);
  background: var(--igs-stamp-bg-hover);
  border-style: solid;
  border-color: var(--igs-stamp-ink);
  box-shadow:
    0 0 20px var(--igs-stamp-glow),
    0 8px 20px rgba(0, 0, 0, 0.42),
    inset 0 0 12px var(--igs-stamp-bg-hover);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn:hover:not(:disabled)::before {
  border-color: var(--igs-stamp-border);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
  transform: rotate(-8deg);
}

/* 五种印章色系 */
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn[data-stamp-tone="crimson"] {
  --igs-stamp-ink: #e05a54;
  --igs-stamp-ink-strong: #f58680;
  --igs-stamp-border: rgba(224, 90, 84, 0.66);
  --igs-stamp-inner: rgba(224, 90, 84, 0.36);
  --igs-stamp-bg: rgba(186, 46, 48, 0.09);
  --igs-stamp-bg-hover: rgba(196, 52, 54, 0.19);
  --igs-stamp-glow: rgba(224, 90, 84, 0.40);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn[data-stamp-tone="amber"] {
  --igs-stamp-ink: #e4a64e;
  --igs-stamp-ink-strong: #f6c97f;
  --igs-stamp-border: rgba(228, 166, 78, 0.66);
  --igs-stamp-inner: rgba(228, 166, 78, 0.36);
  --igs-stamp-bg: rgba(198, 132, 38, 0.09);
  --igs-stamp-bg-hover: rgba(214, 146, 44, 0.18);
  --igs-stamp-glow: rgba(228, 166, 78, 0.38);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn[data-stamp-tone="ash"] {
  --igs-stamp-ink: #9aa7b8;
  --igs-stamp-ink-strong: #cad4e0;
  --igs-stamp-border: rgba(154, 167, 184, 0.56);
  --igs-stamp-inner: rgba(154, 167, 184, 0.30);
  --igs-stamp-bg: rgba(132, 144, 160, 0.08);
  --igs-stamp-bg-hover: rgba(148, 162, 180, 0.16);
  --igs-stamp-glow: rgba(154, 167, 184, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn[data-stamp-tone="gold"] {
  --igs-stamp-ink: #e3c068;
  --igs-stamp-ink-strong: #f8de96;
  --igs-stamp-border: rgba(227, 192, 104, 0.68);
  --igs-stamp-inner: rgba(227, 192, 104, 0.38);
  --igs-stamp-bg: rgba(204, 164, 58, 0.10);
  --igs-stamp-bg-hover: rgba(218, 178, 70, 0.20);
  --igs-stamp-glow: rgba(227, 192, 104, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn[data-stamp-tone="indigo"] {
  --igs-stamp-ink: #7caee8;
  --igs-stamp-ink-strong: #b0d2fa;
  --igs-stamp-border: rgba(124, 174, 232, 0.66);
  --igs-stamp-inner: rgba(124, 174, 232, 0.36);
  --igs-stamp-bg: rgba(74, 128, 198, 0.09);
  --igs-stamp-bg-hover: rgba(88, 146, 218, 0.19);
  --igs-stamp-glow: rgba(124, 174, 232, 0.38);
}

/* 落印态 */
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn.is-stamping {
  border-style: solid;
  border-color: var(--igs-stamp-ink);
  background: var(--igs-stamp-bg-hover);
  box-shadow:
    0 0 24px var(--igs-stamp-glow),
    inset 0 0 14px var(--igs-stamp-bg-hover);
  animation: igsStampSlam 260ms cubic-bezier(0.22, 0.9, 0.3, 1) forwards;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn.is-stamping::before {
  border-color: var(--igs-stamp-ink);
}
#${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn.is-stamping::after {
  animation: igsStampInkRing 360ms ease-out forwards;
}

/* 弹窗瞬时微震（素灰讣告与减少动效时保持肃穆禁用） */
#${CAMP_PANEL_ROOT_ID} .is-stamp-shaking {
  animation: igsStampModalShake 180ms cubic-bezier(0.36, 0.07, 0.19, 0.97);
}
#${CAMP_PANEL_ROOT_ID} .is-stamp-shaking[data-stamp-tone="ash"],
#${CAMP_PANEL_ROOT_ID} .is-stamp-shaking:has(.igs-report-stamp-btn[data-stamp-tone="ash"]) {
  animation: none;
}

/* 报告平滑收起淡出 */
#${CAMP_PANEL_ROOT_ID} .igs-report-closing {
  pointer-events: none;
  animation: igsReportCloseOut 220ms ease-in forwards;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-backdrop.igs-report-closing {
  animation: none;
  opacity: 0;
  transition: opacity 220ms ease-in;
}

/* ====== 探索特质、探索度与信号区 ====== */

#${CAMP_PANEL_ROOT_ID} .igs-exp-trait-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(22, 30, 42, 0.72);
  border: 1px solid rgba(232, 214, 184, 0.16);
  color: #d6e2f2;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  line-height: 1.35;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-trait-chip[data-tone="good"] {
  background: rgba(34, 82, 62, 0.38);
  border-color: rgba(111, 209, 156, 0.32);
  color: #a6ebc4;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-trait-chip[data-tone="warn"] {
  background: rgba(118, 82, 30, 0.36);
  border-color: rgba(228, 166, 78, 0.34);
  color: #f6cf90;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-trait-chip[data-tone="danger"] {
  background: rgba(114, 34, 42, 0.42);
  border-color: rgba(224, 90, 84, 0.36);
  color: #fbb4b4;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-trait-chip[data-tone="rare"] {
  background: rgba(58, 82, 134, 0.38);
  border-color: rgba(142, 188, 246, 0.36);
  color: #c2dfff;
}

#${CAMP_PANEL_ROOT_ID} .igs-exp-progress-bar {
  position: relative;
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: rgba(10, 14, 20, 0.72);
  border: 1px solid rgba(232, 214, 184, 0.12);
  overflow: hidden;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-progress-bar > span,
#${CAMP_PANEL_ROOT_ID} .igs-exp-progress-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: ${COPPER};
  transition: width 0.28s ease;
}

#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-fog-card {
  display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 36px; color: var(--mist);
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-fog-badge { font-size: 11px; }
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-fog-cta { min-height: 36px; font: 500 13px/1.5 var(--song); color: var(--paper); }

/* ====== 二次元手游式聚光灯新手引导 ====== */
@keyframes igsGuideSpotlightPulse {
  0%, 100% {
    box-shadow:
      0 0 0 9999px rgba(6, 8, 12, 0.72),
      0 0 0 2px rgba(232, 214, 184, 0.72),
      0 0 20px rgba(138, 186, 240, 0.36);
  }
  50% {
    box-shadow:
      0 0 0 9999px rgba(6, 8, 12, 0.72),
      0 0 0 3px rgba(246, 224, 176, 0.96),
      0 0 30px rgba(154, 202, 252, 0.62);
  }
}
@keyframes igsGuideDialogIn {
  0% {
    opacity: 0;
    transform: translateY(10px) scale(0.98);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

#${CAMP_PANEL_ROOT_ID} .igs-guide-root {
  position: absolute;
  inset: 0;
  z-index: 980;
  isolation: isolate;
  overflow: hidden;
  pointer-events: auto;
  font-family: ${FONT_SANS};
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-root[data-fallback="1"]::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  background: rgba(6, 8, 12, 0.72);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-spotlight {
  position: absolute;
  z-index: 1;
  border-radius: 8px;
  pointer-events: none;
  box-shadow:
    0 0 0 9999px rgba(6, 8, 12, 0.72),
    0 0 0 2px rgba(232, 214, 184, 0.78),
    0 0 24px rgba(138, 186, 240, 0.42);
  animation: igsGuideSpotlightPulse 2.1s ease-in-out infinite;
  transition:
    top 0.24s cubic-bezier(0.22, 0.85, 0.36, 1),
    left 0.24s cubic-bezier(0.22, 0.85, 0.36, 1),
    width 0.24s cubic-bezier(0.22, 0.85, 0.36, 1),
    height 0.24s cubic-bezier(0.22, 0.85, 0.36, 1);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-spotlight[data-fallback="1"] {
  display: none;
}

#${CAMP_PANEL_ROOT_ID} .igs-guide-dialog {
  position: absolute;
  z-index: 20;
  isolation: isolate;
  opacity: 1;
  width: min(580px, calc(100% - 28px));
  display: grid;
  grid-template-columns: 122px minmax(0, 1fr);
  gap: 16px;
  padding: 15px 18px 14px;
  border-radius: 10px;
  background: linear-gradient(158deg, rgba(24, 31, 42, 0.96) 0%, rgba(13, 18, 26, 0.98) 100%);
  backdrop-filter: blur(18px) saturate(122%);
  -webkit-backdrop-filter: blur(18px) saturate(122%);
  border: 1px solid rgba(232, 214, 184, 0.34);
  box-shadow:
    0 26px 68px rgba(0, 0, 0, 0.76),
    inset 0 1px 0 rgba(255, 245, 224, 0.18);
  color: #f4efe6;
  animation: igsGuideDialogIn 0.22s ease-out;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-dialog[data-centered="1"] {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  animation: none;
}

#${CAMP_PANEL_ROOT_ID} .igs-guide-portrait {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-height: 156px;
  border-radius: 7px;
  overflow: hidden;
  background:
    radial-gradient(ellipse 72% 64% at 50% 82%, rgba(138, 186, 240, 0.28), transparent 72%),
    linear-gradient(180deg, rgba(32, 42, 58, 0.74) 0%, rgba(14, 19, 28, 0.92) 100%);
  border: 1px solid rgba(232, 214, 184, 0.16);
  box-shadow:
    0 8px 22px rgba(0, 0, 0, 0.45),
    inset 0 -16px 24px rgba(122, 174, 224, 0.14);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-portrait img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
  display: block;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-portrait-fallback {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: ${FONT_SERIF};
  font-size: 38px;
  font-weight: 400;
  color: rgba(232, 214, 184, 0.54);
  letter-spacing: 0.06em;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-nameplate {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  background: linear-gradient(180deg, rgba(10, 14, 20, 0) 0%, rgba(10, 14, 20, 0.88) 46%, rgba(8, 11, 16, 0.96) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-nameplate strong {
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.08em;
  color: #f4efe4;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-nameplate span {
  font-size: 10px;
  color: ${COPPER_LIGHT};
  letter-spacing: 0.06em;
}

#${CAMP_PANEL_ROOT_ID} .igs-guide-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-step-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(122, 174, 224, 0.16);
  border: 1px solid rgba(168, 206, 242, 0.24);
  color: ${COPPER_LIGHT};
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-skip-btn {
  border: 1px solid rgba(236, 240, 246, 0.14);
  outline: none;
  padding: 3px 8px;
  border-radius: 4px;
  background: transparent;
  color: ${MUTED};
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-skip-btn:hover {
  color: ${BONE};
  background: rgba(255, 255, 255, 0.06);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-title {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 16px;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: #f4efe6;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.66;
  color: #e8eef7;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-tip {
  padding: 6px 9px;
  border-radius: 5px;
  background: rgba(232, 214, 184, 0.07);
  border: 1px solid rgba(227, 192, 104, 0.24);
  font-size: 11px;
  line-height: 1.48;
  color: #e6d8bd;
}

#${CAMP_PANEL_ROOT_ID} .igs-guide-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 6px;
  border-top: 1px solid rgba(232, 214, 184, 0.10);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-progress {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: rgba(200, 214, 232, 0.24);
  transition: width 0.18s ease, background 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-dot[data-done="1"] {
  background: rgba(122, 174, 224, 0.62);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-dot[data-active="1"] {
  width: 18px;
  background: #e6c678;
  box-shadow: 0 0 8px rgba(230, 198, 120, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-guide-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

@media (max-width: 620px) {
  #${CAMP_PANEL_ROOT_ID} .igs-guide-dialog {
    grid-template-columns: 84px minmax(0, 1fr);
    gap: 11px;
    padding: 12px 13px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-guide-portrait {
    min-height: 118px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-guide-footer {
    flex-wrap: wrap;
  }
}

@media (prefers-reduced-motion: reduce) {
  #${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn.is-stamping,
  #${CAMP_PANEL_ROOT_ID} .igs-report-stamp-btn.is-stamping::after,
  #${CAMP_PANEL_ROOT_ID} .is-stamp-shaking,
  #${CAMP_PANEL_ROOT_ID} .igs-report-closing,
  #${CAMP_PANEL_ROOT_ID} .igs-guide-spotlight,
  #${CAMP_PANEL_ROOT_ID} .igs-guide-dialog {
    animation: none !important;
    transition: none !important;
  }
}
/* 全景模式：地图仍按含容布局计算地块坐标，指令与总账不参与地图尺寸计算。 */
#${CAMP_PANEL_ROOT_ID} { padding: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] {
  --song: "Noto Serif SC","Songti SC","SimSun",${FONT_SERIF};
  --paper: #eceae4; --mist: #96a2ae; --ice: #eceae4; --rust: #d45855;
  --margin: clamp(14px,2.22vw,32px); --ledger-height: 54px;
  width: 100%; height: 100%; max-height: 100dvh; border-radius: 0; background: #080b0f; color: var(--paper);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page="expedition"] { overflow-y: auto; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-exp-plan { flex: none; }
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-landscape img[hidden] { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-landscape img:not([hidden]) { display: block; position: static; width: 100%; height: 100%; object-fit: cover; filter: saturate(.20) contrast(1.16) brightness(.76); }
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan :is(.igs-camp-report-card,.igs-exp-quick-result,.igs-exp-quick-completed) {
  background: none; box-shadow: none; border: none; backdrop-filter: none; padding: 4px 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-progress-bar { width: 100px; height: 2px; border: 0; box-shadow: none; background: #ffffff1a; }
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-progress-fill { background: #eceae4ad; box-shadow: none; }
#${CAMP_PANEL_ROOT_ID} .igs-exp-plan .igs-exp-trait-chip { font: inherit; color: var(--ice); background: none; border: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-body .igs-camp-map-pane::after {
  content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 3;
  background: linear-gradient(180deg,#070a0ed1,#080b1057 10%,transparent 20%),
    linear-gradient(90deg,#06090de0,#070a0f94 14%,transparent 28%),
    linear-gradient(0deg,#070a0ef0,#080b109e 12%,transparent 25%),
    radial-gradient(ellipse 30% 32% at 6% 94%,#06090de0,#070a0f85 56%,transparent),
    radial-gradient(ellipse 28% 34% at 96% 94%,#06090deb,#070a0f9e 52%,transparent);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-painterly-stage[data-view-mode="oil"] .igs-camp-terrain-bg { filter: saturate(.60) contrast(1.07) brightness(.84); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-painterly-stage[data-time-phase="night"][data-view-mode="oil"] .igs-camp-terrain-bg { filter: saturate(.55) contrast(1.07) brightness(.62); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-ledger,.igs-camp-orders,.igs-zone-roster,.igs-command-desk,.igs-camp-tools,.igs-camp-objectives) button,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-hub-back,.igs-camp-plot,.igs-zone-tab-pill,.igs-camp-heatmap-pill,.igs-zone-portal-sign,.igs-camp-drawer-tab) {
  appearance: none; border: none; border-radius: 0; background: none; box-shadow: none; backdrop-filter: none;
  color: inherit; cursor: pointer; padding: 0; height: auto; min-height: 0; text-shadow: 0 2px 14px #000; font: inherit;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-camp-tools,.igs-facility-management) summary { list-style: none; cursor: pointer; }
#${CAMP_PANEL_ROOT_ID} summary::-webkit-details-marker { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(button,summary):hover:not(:disabled) { color: var(--paper); text-shadow: 0 0 12px #eceae499; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger {
  position: absolute; z-index: 10; top: 0; left: 50%; transform: translateX(-50%); height: var(--ledger-height);
  width: min(1080px,calc(100% - 120px)); display: flex; align-items: center; justify-content: center; gap: min(1.8vw,26px);
  background: linear-gradient(90deg,transparent,#070a0fe0 12%,#070a0feb 50%,#070a0fe0 88%,transparent);
}
#${CAMP_PANEL_ROOT_ID} :is(.igs-ledger,.igs-camp-orders)::after {
  content: ''; position: absolute; left: 6%; right: 6%; bottom: 0; height: 1px;
  background: linear-gradient(90deg,transparent,#eceae438 22%,#eceae438 78%,transparent);
}
#${CAMP_PANEL_ROOT_ID} :is(.igs-core-stock,.igs-core-stats) { display: flex; gap: min(1.65vw,24px); align-items: baseline; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger-item { display: inline-flex; align-items: baseline; gap: 5px; white-space: nowrap; position: relative; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger-item .igs-chip-label { color: #c0cad28f; font: 11px ${FONT_SANS}; letter-spacing: .14em; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger-item .igs-chip-val { font: 500 18px Bahnschrift,sans-serif; color: var(--paper); font-variant-numeric: tabular-nums; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger-item .igs-chip-delta { color: var(--ice); font: 11px Bahnschrift,sans-serif; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger-item[data-critical="1"] .igs-chip-val,
#${CAMP_PANEL_ROOT_ID} .igs-ledger-item .igs-chip-delta[data-sign="neg"] { color: var(--rust); }
#${CAMP_PANEL_ROOT_ID} .igs-ledger-sep { width: 1px; height: 18px; background: linear-gradient(transparent,#eceae485,transparent); }
#${CAMP_PANEL_ROOT_ID} .igs-core-stats { color: #eceae4ad; font: 11.5px ${FONT_SANS}; letter-spacing: .18em; }
#${CAMP_PANEL_ROOT_ID} .igs-core-stats .igs-chip-val { font-size: 16px; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger [data-camp-metric="order"][data-critical="1"] .igs-chip-val { color: #d96b6b; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger [data-camp-metric="order"]:hover .igs-chip-label { color: #eceae4; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger .igs-camp-morale-bar { position: absolute; bottom: -3px; left: 0; width: 100%; height: 1.5px; background: #eceae424; }
#${CAMP_PANEL_ROOT_ID} .igs-ledger .igs-camp-morale-fill { background: linear-gradient(90deg,#eceae488,#eceae4); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools-body {
  position: absolute; z-index: 12; padding: 20px 24px; background: #090d14ec; backdrop-filter: blur(18px);
  max-height: calc(100dvh - 80px); overflow-y: auto; font: 13px/1.6 ${FONT_SANS}; color: #ced6de;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools { position: absolute; top: 15px; right: var(--margin); z-index: 14; color: #eceae4ac; font-size: 12px; letter-spacing: .16em; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools summary { padding: 4px; text-align: right; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools-body { right: 0; width: min(380px,94vw); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools-body > div { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 14px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-tools-body .igs-clock-speed-btn { min-width: 36px; min-height: 34px; padding: 0 6px; font-variant-numeric: tabular-nums; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools-body .igs-clock-speed-btn[data-active="1"] { color: var(--ice); text-decoration: underline; text-underline-offset: 5px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tools-body .igs-clock-milestone-btn { width: auto; }
#${CAMP_PANEL_ROOT_ID} [data-live-clock-hhmm] { font-variant-numeric: tabular-nums; letter-spacing: .04em; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-hub-back { align-self: start; margin: 16px var(--margin); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-orders {
  position: absolute; z-index: 6; bottom: 28px; left: 50%; transform: translateX(-50%); display: flex; justify-content: center;
  padding-bottom: 10px; gap: min(2vw,30px); width: min(46vw,510px); color: #eceae4c7; white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-orders button { font: 400 15.5px var(--song); letter-spacing: .18em; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-orders button[data-active="1"] { color: var(--paper); font-weight: 500; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-command-desk {
  position: absolute; z-index: 6; right: clamp(16px,2.64vw,38px); bottom: 26px; display: flex; flex-direction: column; align-items: end; gap: 0; text-shadow: 0 2px 16px #000;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell:has(.igs-camp-body[data-drawer-open="1"]) .igs-command-desk { display: none; }
/* 当居中指令栏与 360px 抽屉无法并排时，避免指令浮在抽屉内容上。 */
@media (max-width: 1260px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell:has(.igs-camp-body[data-drawer-open="1"]) .igs-camp-orders { display: none; }
}
#${CAMP_PANEL_ROOT_ID} .igs-command-time { white-space: nowrap; text-align: right; font: 500 24px/1 Bahnschrift,sans-serif; letter-spacing: .08em; }
#${CAMP_PANEL_ROOT_ID} .igs-command-time span { font: 500 23px/1 var(--song); letter-spacing: .16em; margin-right: -.16em; }
#${CAMP_PANEL_ROOT_ID} .igs-phase-track { width: 172px; margin-top: 9px; display: grid; grid-template-columns: repeat(4,1fr); gap: 8px; font: 9.5px ${FONT_SANS}; text-align: center; color: #d2d8de66; }
#${CAMP_PANEL_ROOT_ID} .igs-phase-track span::before { content: ''; display: block; height: 1.5px; margin-bottom: 4px; background: #eceae424; }
#${CAMP_PANEL_ROOT_ID} .igs-phase-track [data-phase="past"]::before { background: #eceae485; }
#${CAMP_PANEL_ROOT_ID} .igs-phase-track [data-phase="current"] { color: var(--paper); }
#${CAMP_PANEL_ROOT_ID} .igs-phase-track [data-phase="current"]::before { height: 2px; background: linear-gradient(90deg,#eceae4eb,#eceae4e0); box-shadow: 0 0 8px #eceae47a; }
#${CAMP_PANEL_ROOT_ID} .igs-next-crisis { font-size: 11.5px; letter-spacing: .12em; margin-top: 8px; color: #d6dce2a3; max-width: 23vw; }
#${CAMP_PANEL_ROOT_ID} .igs-next-crisis span { color: var(--rust); }
#${CAMP_PANEL_ROOT_ID} .igs-next-crisis::after { content: ''; display: block; width: 148px; max-width: 100%; height: 1px; background: linear-gradient(270deg,#eceae433,transparent); margin: 12px 0 11px auto; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-desk button.igs-advance { text-align: right; font: 500 18.5px/1.08 var(--song); letter-spacing: .14em; margin-right: -.14em; }
#${CAMP_PANEL_ROOT_ID} .igs-advance::after { content: ''; display: block; width: 102px; height: 1px; margin: 7px 0 0 auto; background: linear-gradient(270deg,#eceae4ef,#eceae457 64%,transparent); box-shadow: 0 0 8px #eceae438; }
#${CAMP_PANEL_ROOT_ID} .igs-advance small { font-size: 11px; margin-left: 8px; color: var(--ice); }
#${CAMP_PANEL_ROOT_ID} .igs-zone-roster {
  position: absolute; z-index: 6; top: calc(var(--ledger-height) + 28px); left: var(--margin); width: min(208px,20%);
  max-height: calc(100% - var(--ledger-height) - min(30vh,240px) - 74px); display: flex; flex-direction: column;
  color: #cad2daaa; text-shadow: 0 1px 10px #000; font-size: 11px; letter-spacing: .12em;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-roster > div { display: flex; justify-content: space-between; padding-bottom: 9px; border-bottom: 1px solid #ece6da24; margin-bottom: 14px; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-roster section { display: flex; flex-direction: column; gap: 15px; overflow: auto; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-zone-roster .igs-zone-person { display: flex; gap: 13px; align-items: center; text-align: left; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-avatar { width: 44px; height: 44px; flex: none; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: radial-gradient(#242e3adb,#0a0e14f5); }
#${CAMP_PANEL_ROOT_ID} .igs-zone-avatar img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 12%; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-person strong { display: block; font: 500 14px/1.15 var(--song); letter-spacing: .14em; color: var(--paper); margin-bottom: 3px; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-person small { font: 11.5px ${FONT_SANS}; letter-spacing: .06em; color: #c4ccd4b8; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-person em { color: var(--ice); font-style: normal; }
#${CAMP_PANEL_ROOT_ID} .igs-zone-person b { color: var(--rust); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-map-hud-row { inset: calc(var(--ledger-height) + 6px) var(--margin) 28px; flex-direction: row; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-map-hud-top { position: absolute; left: 50%; transform: translateX(-50%); max-width: 55%; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-iso-exp-hud { max-width: min(30%,330px); max-height: 30%; overflow: auto; pointer-events: auto; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-objectives {
  position: absolute; left: 0; bottom: 0; width: min(300px,26%); max-height: min(30vh,240px); overflow: auto;
  display: grid; gap: 14px; pointer-events: auto; text-shadow: 0 1px 10px #000;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-objectives :is(.igs-phase-goal,.igs-threat-strip,.igs-quest-case-strip,.igs-camp-quest-strip) {
  position: static; padding: 0; background: none; border: none; box-shadow: none; backdrop-filter: none; text-align: left; width: 100%; max-width: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-objectives .igs-phase-goal strong { font: 500 14px var(--song); letter-spacing: .12em; }
#${CAMP_PANEL_ROOT_ID} .igs-phase-goal span { margin-left: 14px; font: 11px ${FONT_SANS}; color: var(--rust); }
#${CAMP_PANEL_ROOT_ID} .igs-phase-goal small { display: block; margin-top: 4px; font: 11.5px/1.45 ${FONT_SANS}; color: #cad2daad; letter-spacing: .05em; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-objectives :is(.igs-threat-strip,.igs-quest-case-strip,.igs-camp-quest-strip)::before { content: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-objectives .igs-threat-strip :is(.igs-threat-badge,.igs-threat-intel-pill) { padding: 0; background: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-objectives .igs-threat-strip-sub { gap: 18px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-objectives .igs-threat-action-btn { color: var(--ice); font: 12px/1.5 var(--song); white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top .igs-zone-switcher { gap: 12px; color: #bec9d4; font: 12px var(--song); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-zone-switcher .igs-zone-tab-pill[data-active="1"] { color: var(--paper); }
/* 行走地图的空地不再截获点击或键盘焦点；手绘视图由独立地块节点负责建设。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-view-mode="oil"] .igs-camp-plot { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-view-mode="oil"] .igs-camp-lot-node .igs-oil-pip { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-view-mode="oil"] .igs-camp-lot-node .igs-painterly-plate {
  opacity: 1; bottom: 90%; min-width: max-content; max-width: none; padding: 3px 18px 4px; gap: 6px; flex-flow: row wrap;
  background: linear-gradient(90deg,transparent,#070a0fc7 20%,#070a0fc7 80%,transparent); transform: translateX(-50%); box-shadow: none; backdrop-filter: none; border: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-ring-stage[data-view-mode="oil"] .igs-zone-portal-sign {
  font-family: var(--song); font-size: 11.5px; line-height: 1.5; color: #ced7dfaa; padding: 3px 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-view-mode="oil"] .igs-camp-lot-node[data-ring="0"] .igs-painterly-plate { bottom: calc(-6% - 36px); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-view-mode="oil"] .igs-painterly-plate .igs-lot-name { font: 500 12px var(--song); letter-spacing: .14em; color: #f2ede4ef; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-view-mode="oil"] .igs-painterly-plate .igs-lot-meta { font: 10.5px Bahnschrift,sans-serif; color: ${COPPER_LIGHT}; font-variant-numeric: tabular-nums; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage[data-view-mode="oil"] .igs-painterly-plate::after { content: ''; position: absolute; bottom: 0; left: 14%; width: 72%; height: 1px; background: linear-gradient(90deg,transparent,#ece6da47,transparent); }
/* 全景右抽屉：暖暗墨幕布，页签与目录只用发丝线区分层次。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-body .igs-camp-side-pane {
  top: var(--ledger-height); right: 0; bottom: 0; width: min(392px, calc(100% - 16px));
  border: none; border-radius: 0; color: #efe8dc; text-shadow: none;
  background: linear-gradient(90deg, rgba(8, 9, 12, 0.78) 0%, rgba(10, 11, 14, 0.93) 14%, rgba(9, 10, 13, 0.97) 100%);
  -webkit-backdrop-filter: blur(22px) saturate(0.75); backdrop-filter: blur(22px) saturate(0.75);
  box-shadow: inset 1px 0 0 rgba(226, 206, 174, 0.12), -20px 0 48px rgba(0, 0, 0, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane[data-open="0"] { visibility: hidden; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-side-pane[data-open="1"] { animation: igsMistIn .24s ease-out; }
@keyframes igsMistIn { from { opacity: 0; transform: translateX(28px); } }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-drawer-bar,.igs-camp-drawer-tabs,.igs-camp-drawer-tab,.igs-bp-kind-pill,.igs-camp-section,.igs-camp-feature-banner,.igs-camp-detail-scroll,.igs-threat-card,.igs-camp-card-art) {
  border: none; box-shadow: none; border-radius: 0; background: none; backdrop-filter: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-bar {
  padding: 14px 18px 12px; gap: 12px; align-items: flex-start;
  background: linear-gradient(90deg, transparent, rgba(224, 188, 138, 0.24) 10%, rgba(224, 188, 138, 0.24) 90%, transparent) bottom / 100% 1px no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-title { font: 500 18px var(--song); color: #f2ece1; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-tabs { gap: 8px 15px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-tab {
  font: 400 13.5px/1.35 var(--song); letter-spacing: 0.1em; padding: 2px 0 5px; color: #9b9488; text-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-bp-kind-row {
  gap: 14px; padding-bottom: 8px;
  background: linear-gradient(90deg, rgba(226, 206, 174, 0.14), transparent 90%) bottom / 100% 1px no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-bp-kind-pill {
  padding: 3px 0 6px; font: 400 13px/1.3 var(--song); letter-spacing: 0.08em; color: #9a9285;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-drawer-tab,.igs-bp-kind-pill):hover {
  color: #ede6da; text-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-tab[data-active="1"] {
  color: #f4eee3; background: linear-gradient(90deg, transparent, #dfa75c 18%, #dfa75c 82%, transparent) bottom / 100% 1px no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-bp-kind-pill[data-active="1"] {
  color: #f4eee3; background: linear-gradient(90deg, transparent, #dfa75c 12%, #dfa75c 88%, transparent) bottom / 100% 1px no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-bar > .igs-camp-btn {
  font: 400 12.5px/1.4 var(--song); color: #9e978a !important; padding: 2px 0 5px; height: auto; border-radius: 0; text-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-drawer-bar > .igs-camp-btn:hover {
  color: #f4eee3 !important; text-shadow: none; transform: none;
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll { padding: 16px 20px 26px; gap: 20px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll::-webkit-scrollbar { width: 4px; height: 4px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll::-webkit-scrollbar-thumb { background: rgba(184, 175, 160, 0.32); }
@supports not selector(::-webkit-scrollbar) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll { scrollbar-width: thin; scrollbar-color: rgba(184, 175, 160, 0.32) transparent; }
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-drawer-pane[data-active="1"],.igs-tech-drawer,.igs-strat-drawer,.igs-ind-drawer,.igs-bp-drawer) {
  display: flex; flex-direction: column; gap: 20px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-section { padding: 0; gap: 10px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-section-head {
  flex-wrap: wrap; padding-bottom: 8px;
  background: linear-gradient(90deg, rgba(226, 206, 174, 0.22), rgba(226, 206, 174, 0.08) 72%, transparent) bottom / 100% 1px no-repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-section-title {
  font: 500 15.5px/1.3 var(--song); letter-spacing: 0.12em; color: #f2ece1;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-head-art,.igs-camp-kv-pill img) { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-craft-list,.igs-tech-list,.igs-camp-build-list,.igs-ind-bill-list,.igs-bp-list,.igs-zeitgeist-list,.igs-camp-worker-list,.igs-camp-mod-catalog) { gap: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(
  .igs-camp-craft-row,.igs-tech-node-card,.igs-zeitgeist-card,.igs-camp-build-card,.igs-camp-order-row,.igs-ind-bill-row,.igs-bp-list-row,
  .igs-camp-mod-row,.igs-camp-mod-opt,.igs-camp-worker-row,.igs-camp-power-row,.igs-tech-active-box,.igs-strat-settlement-box,.igs-mega-victory-box,
  .igs-camp-branch-group,.igs-camp-mod-section,.igs-threat-forecast-box,.igs-camp-report-card,.igs-camp-incident-card
) {
  border: none; border-radius: 0; box-shadow: none; padding: 11px 2px 12px;
  background: linear-gradient(90deg, rgba(226, 206, 174, 0.13), rgba(226, 206, 174, 0.05) 78%, transparent) bottom / 100% 1px no-repeat;
  &:last-child { background: none; }
  &:hover { background-color: rgba(240, 234, 222, 0.035); }
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-tech-node-card[data-state="done"],.igs-tech-node-card[data-done="1"],.igs-zeitgeist-card[data-picked="1"],.igs-camp-order-row[data-done="1"]) {
  background-color: rgba(142, 196, 162, 0.045);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-tech-node-card[data-state="active"] { background-color: rgba(223, 167, 92, 0.055); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(
  .igs-camp-craft-head strong,.igs-tech-node-main strong,.igs-camp-build-name,.igs-camp-order-title,.igs-camp-order-title strong,
  .igs-ind-bill-copy strong,.igs-bp-list-copy strong,.igs-camp-mod-copy strong,.igs-camp-section-subtitle,.igs-camp-section-head > strong,.igs-facility-management summary
) { font: 500 14.5px/1.35 var(--song); letter-spacing: 0.07em; color: #f2ece1; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(
  .igs-camp-craft-tag,.igs-camp-order-desc,.igs-camp-muted-note,.igs-camp-report-excerpt,.igs-camp-mod-copy span,.igs-ind-bill-copy span,.igs-bp-list-copy span
) { color: #b8afa0; font: 12px/1.6 ${FONT_SANS}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-order-bar,.igs-tech-active-box .igs-needs-bar) {
  height: 2px; border-radius: 0; background: rgba(226, 206, 174, 0.13);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-order-bar > span,.igs-tech-active-box .igs-needs-fill) {
  border-radius: 0; background: linear-gradient(90deg, #b88444, #e4b876);
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-tag,.igs-camp-cs-chip) {
  background: none; border: none; border-radius: 0; padding: 0; font-size: 11.5px; font-weight: 500; letter-spacing: 0.06em;
  color: #9e9688; white-space: normal; overflow-wrap: anywhere;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-tag[data-tone="accent"],.igs-camp-order-prog) { color: #dfa75c; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-tag[data-tone="good"] { color: #8ec4a2; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-tag[data-tone="bad"],.igs-camp-kv-pill[data-lack="1"],.igs-camp-reason) { color: #dc7872; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-tag[data-tone="warn"] { color: #e0b068; }
/* 建造、战略与军械预览的材料行带有旧版内联样式。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-kv-row {
  gap: 4px 12px !important; margin-top: 2px !important; background: none !important; padding: 0 !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-kv-pill {
  background: none; border: none; padding: 0; color: #cfc6b6; font: 12px/1.4 Bahnschrift, ${FONT_SANS}; font-variant-numeric: tabular-nums;
}

/* 仅内容区操作带底线；覆盖通用主按钮伪元素、基石领取与禁用态的强制配色。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll .igs-camp-btn {
  font: 500 13.5px/1.2 var(--song); letter-spacing: 0.14em; padding: 4px 2px 6px; height: auto; min-height: 30px;
  color: #efe8dc !important; border-radius: 0; text-shadow: none; transform: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll .igs-camp-btn::after { content: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll .igs-camp-btn:not(:disabled) {
  background: linear-gradient(90deg, transparent, rgba(223, 167, 92, 0.68) 18%, rgba(223, 167, 92, 0.68) 82%, transparent) bottom / 100% 1px no-repeat !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll .igs-camp-btn:hover:not(:disabled) {
  color: #f7e2be !important; text-shadow: 0 0 12px rgba(223, 167, 92, 0.5);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll .igs-camp-btn[data-variant="danger"]:not(:disabled) {
  color: #de7b75 !important; text-shadow: none;
  background: linear-gradient(90deg, transparent, rgba(187, 85, 78, 0.68) 18%, rgba(187, 85, 78, 0.68) 82%, transparent) bottom / 100% 1px no-repeat !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-detail-scroll .igs-camp-btn:disabled { opacity: 0.34; color: #8c857a !important; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-btn,.igs-camp-drawer-tab,.igs-bp-kind-pill):focus-visible {
  outline: 1px solid #dfa75c; outline-offset: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-select,.igs-ind-target-input,.igs-bp-textarea) {
  background: rgba(8, 9, 12, 0.72); border: none; border-bottom: 1px solid rgba(184, 175, 160, 0.45); border-radius: 0;
  color: #f2ece1; color-scheme: dark; box-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane :is(.igs-camp-select,.igs-ind-target-input,.igs-bp-textarea):focus { border-bottom-color: #dfa75c; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-body .igs-camp-side-pane:is([data-drawer-tab="arsenal"],[data-drawer-tab="quests"]) {
  background: rgba(12,14,18,.9); backdrop-filter: blur(18px); box-shadow: -12px 0 32px rgba(0,0,0,.42); color: #eceae4;
  & :is(.igs-camp-drawer-bar,.igs-camp-section-head,.igs-camp-craft-row) { background: none; }
  & .igs-camp-craft-row + .igs-camp-craft-row { border-top: 1px solid rgba(255,255,255,.06); }
  & :is(.igs-camp-section-title,.igs-camp-craft-head strong) { color: #eceae4; }
  & :is(.igs-camp-drawer-tab,.igs-camp-tag,.igs-camp-craft-tag,.igs-camp-kv-pill) { color: rgba(236,234,228,.64); }
  & .igs-camp-drawer-tab[data-active="1"] { background: none; color: #eceae4; }
  & .igs-camp-btn { color: rgba(236,234,228,.64) !important; }
  & .igs-camp-detail-scroll .igs-camp-btn:not(:disabled) {
    background: transparent !important; color: #eceae4 !important; padding: 5px 8px; text-shadow: none;
  }
  & .igs-camp-detail-scroll .igs-camp-btn:disabled { opacity: 1; color: rgba(236,234,228,.38) !important; }
  & .igs-camp-detail-scroll .igs-camp-btn:hover:not(:disabled) { color: #fff !important; text-shadow: none; }
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-depot,[data-drawer-tab="arsenal"],[data-drawer-tab="quests"],.igs-ledger) button:focus { outline: none; box-shadow: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-depot,[data-drawer-tab="arsenal"],[data-drawer-tab="quests"],.igs-ledger) button:focus-visible { filter: drop-shadow(0 0 4px #eceae477); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-depot,[data-drawer-tab="arsenal"],[data-drawer-tab="quests"],.igs-ledger) button:hover:not(:disabled) { color: #fff; text-shadow: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane[data-drawer-tab="quests"] {
  & .igs-camp-drawer-tabs { gap: 6px 10px; }
  & .igs-camp-drawer-tab { font-size: 13px; letter-spacing: .04em; }
  & .igs-camp-detail-scroll { padding-top: 12px; padding-bottom: 14px; }
  & :is(.igs-quest-clues-box,.igs-quest-next-box,.igs-threat-card) { border: 0; background: none; box-shadow: none; color: #eceae4; }
  & .igs-quest-clue-row strong { color: #eceae4; }
  & .igs-camp-detail-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,.18); }
}
#${CAMP_PANEL_ROOT_ID} .igs-security {
  --soft: rgba(236,234,228,.64); --glass: rgba(255,255,255,.045);
  color: #eceae4; font: 13px/1.55 ${FONT_SANS}; font-variant-numeric: tabular-nums;
  min-width: 0; overflow-wrap: anywhere; padding: 4px 0 14px; box-shadow: inset 0 -1px rgba(255,255,255,.06);
  & .igs-security-case { display: grid; gap: 7px; padding: 14px 0; color: var(--soft); line-height: 1.7; }
  & .igs-security-case + .igs-security-case { box-shadow: inset 0 1px rgba(255,255,255,.06); }
  & .igs-security-case strong { color: #eceae4; font-size: 14px; font-weight: 500; }
  & .igs-case-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  & .igs-case-actions button { flex: 1 0 auto; background: rgba(255,255,255,.06); padding: 6px; }
  & h3 { margin: 0 0 12px; font: 500 19px/1.4 var(--song); letter-spacing: .12em; color: inherit; }
  & h4 { margin: 14px 0 4px; font: 500 11px/1.6 ${FONT_SANS}; letter-spacing: .16em; color: var(--soft); }
  & :is(.igs-security-meta,.igs-security-names) {
    display: flex; align-items: center; flex-wrap: wrap; gap: 6px 9px;
  }
  & .igs-security-meta { justify-content: space-between; padding: 10px 12px; border-radius: 8px; background: var(--glass); font-size: 12px; }
  & .igs-security-clue { display: grid; align-items: baseline; grid-template-columns: auto minmax(0,1fr) auto; gap: 10px; padding: 5px 0; }
  & .igs-security-names { margin-top: 7px; }
  & .igs-security-meta button { padding: 1px 2px; color: #eceae4; }
  & :is(.igs-security-names button,.igs-security-mark) { font-size: 12px; border-radius: 6px; padding: 4px 9px; background: rgba(255,255,255,.065); }
  & .igs-security-mark { color: #eceae4; background: rgba(255,255,255,.08); }
  & .igs-security-fact { font-size: 12px; line-height: 1.85; }

  & button {
    padding: 5px 9px; border: 0; border-radius: 6px; color: rgba(236,234,228,.8); background: transparent;
    font: 12px/1.4 ${FONT_SANS}; cursor: pointer; transition: background .16s, color .16s;
  }
  & button:disabled { cursor: default; color: rgba(236,234,228,.3); }
  & button:enabled:hover { background: rgba(255,255,255,.12); color: #eceae4; }
}
#${CAMP_PANEL_ROOT_ID} [data-camp-interact-modal] {
  background: rgba(12,13,16,.4); backdrop-filter: blur(6px); padding: 18px 16px;
}
#${CAMP_PANEL_ROOT_ID} .igs-member-sheet {
  --soft: rgba(236,234,228,.64); --fine: rgba(255,255,255,.06);
  position: relative; width: min(580px,calc(100vw - 32px)); height: min(610px,calc(100vh - 36px));
  max-width: 100%; max-height: 100%; padding: 0 24px; display: grid;
  grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(90px,auto) minmax(0,1fr) 41px 69px;
  color: #eceae4; font: 14px/1.5 ${FONT_SANS}; font-variant-numeric: tabular-nums; letter-spacing: normal;
  background: rgba(15,17,21,.78); backdrop-filter: blur(26px); border-radius: 14px;
  box-shadow: inset 0 1px var(--fine),0 24px 80px #0006,0 6px 20px #0002;
  & :is(input,button,summary) { margin: 0; padding: 0; border: none; outline: none; background: transparent; color: inherit; box-shadow: none; font: inherit; letter-spacing: inherit; }
  & :is(button,summary) { display: flex; align-items: center; justify-content: center; gap: 7px; cursor: pointer; white-space: nowrap; transition: background .18s,color .18s; }
  & :is(button,summary,input):focus-visible { box-shadow: inset 0 0 10px rgba(236,234,228,.16); }
  & :is(button,input):disabled { color: rgba(236,234,228,.35); cursor: default; }
  & svg { opacity: .85; }
  & .igs-member-head { padding: 17px 0 12px; box-shadow: inset 0 -1px var(--fine); color: var(--soft); font-size: 13px; }
  & .igs-member-identity { display: flex; align-items: center; gap: 11px; line-height: 26px; }
  & .igs-member-identity :is(h3,span) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  & h3 { font: 500 18px/26px ${FONT_SANS}; letter-spacing: 1.5px; color: #eceae4; margin: 0; }
  & .igs-member-stats { display: flex; align-items: center; flex: none; gap: 8px; word-spacing: 2px; }
  & .igs-member-stats::before { content: ''; width: 1px; height: 12px; background: #ffffff20; margin: 0 6px 0 3px; }
  & [data-camp-action="interact-close"] { margin-left: auto; width: 20px; font: 22px/1 ${FONT_SANS}; }
  & [data-camp-action="interact-close"]:hover { color: #eceae4; }
  & .igs-member-traits { display: flex; gap: 7px; flex-wrap: wrap; margin-top: 8px; }
  & .igs-exp-passive-chip { background: var(--fine); border-radius: 5px; padding: 0 8px; font: 12px/21px ${FONT_SANS}; color: var(--soft); max-width: 100%; white-space: normal; }
  & .igs-exp-passive-chip:is(:hover,[data-passive-open]) { background: rgba(255,255,255,.13); color: #eceae4; }
  & .igs-camp-chat-log { display: flex; flex-direction: column; justify-content: space-between; gap: 14px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.16) transparent; padding: 24px 0 27px; }
  & .igs-chat-row { display: flex; flex: none; align-items: flex-start; gap: 12px; }
  & .igs-chat-row > div { min-width: 0; }
  & .igs-chat-bust { display: grid; place-items: center; flex: none; width: 48px; height: 62px; border-radius: 8px; color: var(--soft); background: rgba(255,255,255,.05); filter: none; object-fit: cover; object-position: 50% 8%; }
  & [data-camp-nearby-tag] { display: block; font-size: 12px; line-height: 16px; color: var(--soft); margin: 0 0 4px 2px; }
  & .igs-chat-row p { font: 15px/24px ${FONT_SANS}; letter-spacing: .16px; margin: 0; padding: 10px 14px; max-width: 385px; color: rgba(236,234,228,.94); background: #ffffff11; border-radius: 3px 10px 10px 10px; white-space: pre-wrap; overflow-wrap: anywhere; text-wrap: pretty; }
  & .igs-chat-row[data-self="true"] { flex-direction: row-reverse; }
  & .igs-chat-row[data-self="true"] p { background: #ffffff1f; border-radius: 10px 3px 10px 10px; color: #eceae4; }
  & :is([role="status"],.igs-chat-check) { align-self: center; color: rgba(236,234,228,.49); letter-spacing: .7px; font-size: 12px; line-height: 18px; }
  & .igs-member-input { display: flex; justify-content: center; gap: 9px; }
  & .igs-member-input :is(input,button) { height: 41px; padding: 0 14px; border-radius: 8px; background: var(--fine); }
  & .igs-member-input input { flex: auto; min-width: 0; padding: 0 15px; caret-color: #eceae4; }
  & input::placeholder { color: rgba(236,234,228,.38); }
  & [data-camp-action="send-npc-chat"]:enabled { background: #ffffff24; width: 67px; }
  & .igs-member-actions { display: flex; justify-content: center; align-items: center; gap: 40px; margin-top: 15px; box-shadow: inset 0 1px var(--fine); color: var(--soft); font-size: 13px; }
  & details { position: relative; }
  & summary { list-style: none; height: 36px; }
  & summary svg:last-child { margin-left: -4px; }
  & details[open] summary svg:last-child { transform: rotate(180deg); }
  & .igs-member-menu { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); padding: 6px; border-radius: 8px; background: rgba(12,13,16,.92); backdrop-filter: blur(18px); box-shadow: 0 10px 32px #0005; }
  & .igs-member-menu button { width: 100%; min-width: 94px; padding: 7px; border-radius: 5px; }
  & :is(.igs-member-actions,.igs-member-input) :is(button:enabled:hover,button[data-confirm]) { background: rgba(255,255,255,.16); color: #eceae4; }
  & summary:hover { color: #eceae4; }
}
#${CAMP_PANEL_ROOT_ID} [data-camp-interact-modal] ~ .igs-camp-toast {
  bottom: 16px !important; background: rgba(12,13,16,.72); backdrop-filter: blur(18px); color: #eceae4; font-weight: 400; box-shadow: none;
}
@media (max-width: 480px) {
  #${CAMP_PANEL_ROOT_ID} .igs-member-sheet {
    padding-inline: 14px;
    & .igs-member-identity, & .igs-member-input { gap: 6px; }
    & .igs-member-stats { font-size: 12px; word-spacing: normal; gap: 4px; }
    & .igs-member-input :is(input,button) { padding-inline: 7px; width: auto; }
    & .igs-member-input input { width: 0; }
    & .igs-member-input svg { display: none; }
  }
}
@media (max-height: 420px) {
  #${CAMP_PANEL_ROOT_ID} .igs-member-sheet { grid-template-rows: auto minmax(72px,1fr) 41px 55px; overflow-y: auto; }
  #${CAMP_PANEL_ROOT_ID} .igs-member-head { padding-block: 6px; }
}
#${CAMP_PANEL_ROOT_ID} :is(.igs-governance,.igs-security,.igs-member-sheet,.igs-exp-plan,.igs-camp-op-overlay,.igs-camp-surv-body) :is(button,summary,[tabindex]):focus-visible {
  outline: none; box-shadow: inset 0 0 10px rgba(236,234,228,.18);
}
#${CAMP_PANEL_ROOT_ID} .igs-facility-management summary { padding: 8px 12px; color: var(--ice); font: 15px var(--song); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-camp-btn,.igs-iso-exp-cmd-btn,.igs-iso-exp-pill,.igs-camp-urgent-pill,.igs-iso-event-bubble,.igs-clock-speed-btn) {
  background: none !important; border: none !important; box-shadow: none !important; color: #d8dfe6; text-shadow: 0 1px 8px #000; backdrop-filter: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-bp-hint > button {
  color: #eceae4; background: transparent; border: none; box-shadow: none; font: inherit; padding: 0; cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-bp-hint > button[data-camp-action="bp-dismiss-story-hint"] {
  flex: 0 0 24px; height: 24px; font: 18px/1 sans-serif; opacity: .7;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-bp-hint > button[data-camp-action="bp-dismiss-story-hint"]:hover { opacity: 1; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] button.igs-camp-btn:is([data-variant="primary"],[data-primary="1"]) {
  color: var(--paper); font-family: var(--song); letter-spacing: .1em; position: relative;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-btn:is([data-variant="primary"],[data-primary="1"])::after {
  content: ''; position: absolute; bottom: 0; left: 0; width: 100%; height: 1px; background: linear-gradient(270deg,#eceae4a6,#eceae43d 64%,transparent);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-iso-event-dot,.igs-portal-arrow,.igs-portal-cue,.igs-iso-exp-pulse,.igs-iso-exp-dot,.igs-tab-event-dot) { display: none; }
@media (min-width: 861px) and (max-width: 1240px) {
  #${CAMP_PANEL_ROOT_ID} .igs-ledger { left: calc(50% - 62px); width: calc(100% - 178px); gap: 10px; }
  #${CAMP_PANEL_ROOT_ID} :is(.igs-core-stock,.igs-core-stats) { gap: 10px; }
  #${CAMP_PANEL_ROOT_ID} .igs-core-stock { min-width: 0; overflow-x: auto; scrollbar-width: none; }
}
@media (max-width: 1040px) {
  #${CAMP_PANEL_ROOT_ID} :is(.igs-core-stock,.igs-core-stats) { gap: 10px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-orders button { font-size: 14px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-objectives { width: 26%; }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-roster { width: 23%; font-size: 10px; letter-spacing: 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-avatar { width: 34px; height: 34px; }
}
@media (max-width: 860px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] { --ledger-height: 72px; }
  #${CAMP_PANEL_ROOT_ID} .igs-ledger { flex-direction: column; gap: 3px; align-items: center; width: 100%; }
  #${CAMP_PANEL_ROOT_ID} .igs-ledger-sep { display: none; }
  #${CAMP_PANEL_ROOT_ID} .igs-ledger-item { gap: 3px; }
  #${CAMP_PANEL_ROOT_ID} .igs-ledger-item .igs-chip-val { font-size: 14px; }
  #${CAMP_PANEL_ROOT_ID} .igs-ledger-item .igs-chip-label { letter-spacing: 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-core-stats, #${CAMP_PANEL_ROOT_ID} .igs-core-stats button { align-items: center; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-tools { top: calc(var(--ledger-height) - 36px); }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page="survivors"] .igs-camp-tools { top: 10px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-orders { bottom: 12px; width: 96%; justify-content: space-evenly; gap: 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-orders button { letter-spacing: .04em; margin: 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-core-stats,.igs-camp-orders,.igs-command-desk,.igs-zone-roster) button,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-side-pane .igs-camp-btn:is([data-camp-action="close-drawer"],[data-camp-action="building-use"]) {
    min-width: 40px; min-height: 40px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-phase-track { font-size: 11px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-command-desk { bottom: 68px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-map-hud-row { bottom: 68px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-objectives { width: 42%; font-size: 11px; }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-roster { width: 38%; top: calc(var(--ledger-height) + 44px); max-height: calc(70% - var(--ledger-height) - 120px); }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-roster section { gap: 7px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-iso-exp-hud { pointer-events: none; }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud button { pointer-events: auto; }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-person { flex: none; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell .igs-camp-body .igs-camp-map-hud-top { max-width: 100%; }
  #${CAMP_PANEL_ROOT_ID} .igs-core-stock { max-width: 100%; flex-wrap: wrap; row-gap: 2px; }
  #${CAMP_PANEL_ROOT_ID} .igs-next-crisis { max-width: 43vw; }
}
@media (max-width: 740px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] { --ledger-height: 88px; }
  #${CAMP_PANEL_ROOT_ID} .igs-ledger { padding-inline: 12px; align-items: flex-start; }
  #${CAMP_PANEL_ROOT_ID} :is(.igs-core-stock,.igs-core-stats) { column-gap: 6px; }
  #${CAMP_PANEL_ROOT_ID} .igs-core-stats { max-width: calc(100% - 48px); overflow-x: auto; scrollbar-width: none; }
}
@media (max-width: 860px) and (max-height: 510px) {
  #${CAMP_PANEL_ROOT_ID} .igs-zone-roster { width: 55%; max-height: none; }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-roster > div { margin-bottom: 6px; padding-bottom: 4px; }
  #${CAMP_PANEL_ROOT_ID} .igs-zone-roster section { flex-direction: row; gap: 16px; }
}

/* 营长桌：点位与底图在同一坐标系；指挥卡和方针留在可视区。 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell:has(.igs-command-policy) :is(.igs-camp-orders,.igs-command-desk) { display: none; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-objectives .igs-threat-action-btn {
  color: #eceae4; letter-spacing: .14em; padding: 3px 0; font-size: 14px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-command-title,.igs-command-card,.igs-command-policy,.igs-command-pin) {
  position: absolute; z-index: 5; color: #eceae4; font: 14px/1.5 var(--song); text-align: left;
  box-sizing: border-box; letter-spacing: .06em; pointer-events: auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-command-title,.igs-command-card,.igs-command-policy,.igs-command-unknown) button,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] button.igs-command-pin {
  appearance: none; border: none; box-shadow: none; outline: none; margin: 0; min-height: 0; height: auto;
  padding: 0; background: transparent; color: #eceae4; font: inherit; letter-spacing: inherit; cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-command-title,.igs-command-card,.igs-command-policy,.igs-command-unknown) button:focus-visible,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] button.igs-command-pin:focus-visible { box-shadow: 0 0 12px #eceae47a; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-ring-stage .igs-command-pin {
  display: grid; width: clamp(100px,10.8vw,158px); gap: 2px; transform: translate(-50%,-50%);
  background: rgba(12,13,16,.72); backdrop-filter: blur(12px); padding: 9px 13px; border-radius: 3px;
  box-shadow: 0 6px 22px #0002; font: 14px/1.45 var(--song); letter-spacing: .07em;
}
#${CAMP_PANEL_ROOT_ID} .igs-command-pin strong { font-weight: 500; display: flex; align-items: baseline; justify-content: space-between; }
#${CAMP_PANEL_ROOT_ID} .igs-command-pin strong span { font: 12px Bahnschrift,sans-serif; color: #eceae4c9; }
#${CAMP_PANEL_ROOT_ID} .igs-command-pin small { color: #eceae4c9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-ring-stage .igs-command-pin:has(small:nth-of-type(3)) { gap: 0; padding-block: 6px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-ring-stage button.igs-command-pin:is(:hover,[aria-expanded="true"]) {
  background: rgba(12,14,18,.9); box-shadow: 0 8px 30px #0004; text-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-title {
  bottom: 18%; left: var(--margin); max-width: 26%; text-shadow: 0 1px 8px #000,0 1px 24px #000; line-height: 1.8;
}
#${CAMP_PANEL_ROOT_ID} .igs-command-title h2 { font: 500 clamp(22px,2.3vw,36px)/1.5 var(--song); letter-spacing: .25em; margin: 4px 0 14px; color: inherit; }
#${CAMP_PANEL_ROOT_ID} .igs-command-title small { letter-spacing: .2em; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-title button { margin-top: 20px; padding: 5px 0; text-shadow: inherit; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-policy {
  bottom: 4%; left: 50%; transform: translateX(-50%); display: flex; align-items: baseline; gap: clamp(14px,2.6vw,42px);
  max-width: 96%; font-size: 16px; letter-spacing: .12em; white-space: nowrap; text-shadow: 0 2px 12px #000;
}
#${CAMP_PANEL_ROOT_ID} .igs-command-policy span { font-size: 13px; color: #eceae4ad; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-policy button { padding: 9px 0; text-shadow: inherit; color: #eceae4bd; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-policy button[aria-pressed="true"] { color: #eceae4; box-shadow: inset 0 -1px #eceae4c9; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-card {
  top: 49%; transform: translateY(-50%); right: var(--margin); width: min(322px,26%); max-height: 68%; overflow: auto;
  padding: 20px 24px 22px; background: rgba(12,13,16,.72); backdrop-filter: blur(18px); border-radius: 4px;
  box-shadow: 0 14px 44px #0003; scrollbar-width: thin; scrollbar-color: #eceae440 transparent;
}
#${CAMP_PANEL_ROOT_ID} .igs-command-card header,
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-card button { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
#${CAMP_PANEL_ROOT_ID} .igs-command-card header { margin-bottom: 10px; font-size: 21px; letter-spacing: .14em; }
#${CAMP_PANEL_ROOT_ID} .igs-command-card header strong { font-weight: 500; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-card > button {
  padding: 10px 0; width: 100%; text-align: left; box-shadow: inset 0 1px #ffffff10;
}
#${CAMP_PANEL_ROOT_ID} .igs-command-card > button span:last-child { font-size: 12px; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-command-card h4 { font: 13px var(--song); letter-spacing: .16em; color: #eceae4ba; margin: 22px 0 10px; }
#${CAMP_PANEL_ROOT_ID} .igs-command-card small { display: block; font-size: 11px; color: #eceae4b0; margin-top: 4px; }
#${CAMP_PANEL_ROOT_ID} .igs-command-card em { font: 11px var(--song); color: #eceae4ba; margin-left: 10px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] :is(.igs-command-card,.igs-command-title,.igs-command-unknown) button:disabled { opacity: .62; cursor: default; }
@media (max-width: 880px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-policy { gap: 12px; font-size: 13px; flex-wrap: wrap; width: 94%; justify-content: center; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-card { width: min(310px,92%); padding: 16px; z-index: 7; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-command-title { top: 13%; bottom: auto; font-size: 11px; }
  #${CAMP_PANEL_ROOT_ID} .igs-command-title h2 { font-size: 16px; margin: 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell[data-page] .igs-camp-ring-stage .igs-command-pin { font-size: 12px; padding: 6px; }
}
`.trim();
