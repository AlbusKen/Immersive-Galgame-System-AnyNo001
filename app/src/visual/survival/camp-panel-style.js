// 营地面板样式 V2：冰汽时代 × 明日方舟 × 这是我的战争 建筑级末日工业视觉语言（中性炭灰 × 骨白反白 × 氧化锈铜 × 锐角几何 × 全幅无黑边 3D 沙盘 × UE5 立绘检视厅，零圆角 SaaS 表单，零 SVG）。

import {
    getPbrPedestalUrl,
    getUiMetalTexUrl,
    getWelcomeHeroUrl,
} from './camp-panel-icons.js';

export const CAMP_PANEL_STYLE_ID = 'igs-survival-camp-panel-style';
export const CAMP_PANEL_ROOT_ID = 'igs-survival-camp-panel';
export const CAMP_LAUNCHER_ID = 'igs-survival-camp-launcher';

const ASH_0 = '#090908';
const ASH_1 = '#121110';
const ASH_2 = '#191816';
const ASH_3 = '#23211e';
const HAIR = 'rgba(238, 234, 224, 0.16)';
const HAIR_MID = 'rgba(238, 234, 224, 0.30)';
const HAIR_STRONG = 'rgba(238, 234, 224, 0.56)';
const BONE = '#eeeae0';
const BONE_SUB = '#c8c2b6';
const MUTED = '#8e887d';
const COPPER = '#c86336';
const COPPER_LIGHT = '#df8a57';
const GOOD = '#79c793';
const WARN = '#d49a4a';
const BAD = '#d86657';

const FONT_SERIF = '"Source Han Serif CN", "Huiwen Mincho", "Songti SC", Georgia, serif';
const FONT_NUM = '"IGS Oswald", "Source Han Sans CN", -apple-system, sans-serif';
const FONT_SANS = '"Source Han Sans CN", "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';

const METAL_TEX = getUiMetalTexUrl();
const PEDESTAL_BG = getPbrPedestalUrl();
const HERO_BG = getWelcomeHeroUrl();

export const CAMP_PANEL_CSS = `
/* ====== 营地悬浮快捷入口（锐角锻钢标牌） ====== */
#${CAMP_LAUNCHER_ID} {
  position: fixed;
  right: 16px;
  bottom: 126px;
  z-index: 2147482900;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px 7px 10px;
  border: 1px solid ${HAIR_MID};
  border-left: 3px solid ${COPPER};
  border-radius: 0;
  background: linear-gradient(180deg, rgba(24, 23, 21, 0.94), rgba(12, 12, 11, 0.97));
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
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
#${CAMP_LAUNCHER_ID}:hover {
  background: ${BONE};
  border-color: ${BONE};
  color: #11110f;
}
#${CAMP_LAUNCHER_ID} .igs-camp-launcher-badge {
  padding: 1px 6px;
  border: 1px solid ${COPPER};
  background: rgba(200, 99, 54, 0.22);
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
  #${CAMP_LAUNCHER_ID} { right: 10px; bottom: 108px; padding: 6px 10px; font-size: 11.5px; }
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
  background: rgba(6, 6, 5, 0.88);
  backdrop-filter: blur(8px);
  box-sizing: border-box;
  font-family: ${FONT_SANS};
  color: ${BONE};
  text-shadow: none;
  -webkit-font-smoothing: antialiased;
}
#${CAMP_PANEL_ROOT_ID}[data-open="1"] { display: flex; }
#${CAMP_PANEL_ROOT_ID} * { box-sizing: border-box; }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar { width: 5px; height: 5px; }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar-track { background: rgba(9, 9, 8, 0.5); }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar-thumb { background: rgba(238, 234, 224, 0.22); }
#${CAMP_PANEL_ROOT_ID} ::-webkit-scrollbar-thumb:hover { background: ${COPPER}; }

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
  object-fit: contain;
  filter: drop-shadow(0 3px 8px rgba(0, 0, 0, 0.8));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab-art {
  width: 16px;
  height: 16px;
  object-fit: contain;
  opacity: 0.88;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud-art {
  width: 19px;
  height: 19px;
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
  border: 1px solid ${HAIR};
  background: radial-gradient(circle at 50% 68%, rgba(200, 99, 54, 0.14), rgba(10, 10, 9, 0.92) 78%);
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
  border: 1px solid ${HAIR_MID};
  border-radius: 0;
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
  border: 0;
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
  border-bottom: 1px solid ${HAIR};
  background:
    linear-gradient(180deg, rgba(16, 15, 14, 0.86) 0%, rgba(10, 10, 9, 0.92) 100%),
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
  font-weight: 700;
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
  border-left: 2px solid ${COPPER};
  background: rgba(238, 234, 224, 0.06);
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
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: ${MUTED};
  font-family: ${FONT_SERIF};
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.1em;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab:hover {
  color: ${BONE};
  background: rgba(238, 234, 224, 0.05);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] {
  color: ${BONE};
  border-bottom-color: ${BONE};
  background: linear-gradient(180deg, transparent 35%, rgba(238, 234, 224, 0.08) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"]::after {
  content: "";
  position: absolute;
  left: 0; right: 0; bottom: -2px;
  height: 2px;
  background: linear-gradient(90deg, ${COPPER}, ${BONE} 50%, ${COPPER});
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
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 8px;
  min-height: 40px;
  padding: 4px 10px;
  border-top: 1px solid ${HAIR};
  background: rgba(11, 11, 10, 0.94);
  backdrop-filter: blur(14px);
  position: relative;
  z-index: 38;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-metrics,
#${CAMP_PANEL_ROOT_ID} .igs-camp-resources {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px 2px 5px;
  border-right: 1px solid ${HAIR};
  background: transparent;
  font-size: 11px;
  line-height: 1.2;
  color: ${BONE};
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip:last-child { border-right: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-label {
  color: ${MUTED};
  font-size: 10.5px;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-val {
  font-family: ${FONT_NUM};
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta {
  font-family: ${FONT_NUM};
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${MUTED};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta[data-sign="pos"] { color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta[data-sign="neg"] { color: ${BAD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-bar {
  display: inline-block;
  width: 36px;
  height: 5px;
  background: rgba(238, 234, 224, 0.12);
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

/* 沙盘左上角冰汽风悬浮任务与状态丝带（零封闭圆角盒，向右自然羽化！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-hud-top {
  position: absolute;
  left: 16px;
  top: 14px;
  z-index: 120;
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
  padding: 6px 18px 6px 12px;
  border-left: 2px solid ${BONE};
  background: linear-gradient(90deg, rgba(12, 12, 11, 0.86) 0%, rgba(12, 12, 11, 0.65) 75%, transparent 100%);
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
  width: 1px;
  height: 11px;
  background: ${HAIR_MID};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cam-pill {
  padding: 1px 8px;
  border: 1px solid ${HAIR_MID};
  border-radius: 0;
  background: rgba(238, 234, 224, 0.1);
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
  border-color: ${HAIR};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cam-pill:hover {
  background: ${BONE};
  color: #11110f;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-switch {
  display: inline-flex;
  align-items: center;
  border: 1px solid ${HAIR_MID};
  background: rgba(12, 11, 10, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill {
  padding: 2px 9px;
  border: 0;
  background: transparent;
  color: ${MUTED};
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: all 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill:hover {
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-active="1"] {
  background: ${BONE};
  color: #11110f;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-mode="desk"][data-active="1"] {
  background: #d8c39b;
  color: #21150a;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-quest-strip {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 6px 26px 6px 12px;
  border-left: 3px solid ${COPPER};
  background: linear-gradient(90deg, rgba(14, 13, 12, 0.9) 0%, rgba(14, 13, 12, 0.65) 78%, transparent 100%);
  backdrop-filter: blur(8px);
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: ${BONE};
}

/* 16:9 完整包含自适应等距据点舞台（彻底杜绝 720p/800p 上下左右画面与路标按钮裁切！） */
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
  border: 0;
  border-radius: 0;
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
  filter: brightness(0.96) contrast(1.06) sepia(0.1) saturate(1.12);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="night"] .igs-camp-terrain-bg {
  filter: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 94% 92% at 50% 50%, transparent 62%, rgba(6, 6, 5, 0.34) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-zone-id="kiln_yard"] .igs-painterly-atmosphere {
  background:
    radial-gradient(circle 22% at 50% 50%, rgba(255, 166, 78, 0.08), transparent 72%),
    radial-gradient(ellipse 94% 92% at 50% 50%, transparent 60%, rgba(6, 6, 5, 0.38) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-time-phase="night"] .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 92% 90% at 50% 50%, transparent 56%, rgba(4, 6, 12, 0.34) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-zone-id="kiln_yard"][data-time-phase="night"] .igs-painterly-atmosphere {
  background:
    radial-gradient(circle 28% at 50% 50%, rgba(255, 146, 52, 0.18), transparent 70%),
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
  background: radial-gradient(ellipse at center, rgba(10, 7, 5, 0.56) 0%, rgba(10, 7, 5, 0.24) 52%, transparent 78%);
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
  filter: brightness(0.96) contrast(1.12) saturate(1.14) drop-shadow(0 0 18px rgba(255, 136, 44, 0.32));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node:hover .igs-iso-model-img {
  filter: brightness(1.1) drop-shadow(0 0 12px rgba(238, 234, 224, 0.3));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-painterly-lot-node[data-selected="1"] .igs-iso-model-img {
  filter: brightness(1.12) drop-shadow(0 0 16px rgba(223, 138, 87, 0.62));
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
  border: 1.5px solid rgba(238, 234, 224, 0.85);
  background: rgba(16, 15, 13, 0.72);
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.9);
  position: relative;
  z-index: 6;
  transition: transform 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="run"] {
  border-color: #f4c67a;
  background: rgba(235, 148, 56, 0.92);
  box-shadow: 0 0 10px rgba(245, 162, 68, 0.78), 0 0 0 3px rgba(245, 162, 68, 0.16);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="build"] {
  border-color: #f6b26b;
  background: ${COPPER};
  box-shadow: 0 0 12px rgba(223, 138, 87, 0.86);
  animation: igsFxBeaconPulse 1.5s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-oil-pip[data-status="idle"] {
  border-color: rgba(238, 234, 224, 0.56);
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
  border: 0;
  border-left: 2px solid ${COPPER_LIGHT};
  background: linear-gradient(90deg, rgba(12, 11, 10, 0.92) 0%, rgba(12, 11, 10, 0.8) 80%, rgba(12, 11, 10, 0.3) 100%);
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
  border: 1px dashed rgba(238, 234, 224, 0.48);
  background: radial-gradient(ellipse at center, rgba(223, 138, 87, 0.14), rgba(10, 10, 9, 0.16));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage .igs-iso-pin-medallion {
  width: 28px;
  height: 28px;
  border-width: 1.5px;
  border-color: rgba(228, 206, 174, 0.88);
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
  border-width: 1.5px;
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
  background: #140f0a;
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-camp-terrain-bg {
  filter: none !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-atmosphere {
  background: radial-gradient(ellipse 92% 92% at 50% 50%, transparent 66%, rgba(8, 5, 3, 0.45) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-anchor {
  transform: translate(-50%, -52%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-sketch-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0.92;
  filter: drop-shadow(0 1px 0 rgba(255, 240, 210, 0.16));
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
  border: 1.5px dashed rgba(154, 44, 34, 0.62);
  background: rgba(154, 44, 34, 0.05);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(146, 38, 28, 0.85);
  font-family: ${FONT_SERIF};
  font-size: 16px;
  font-weight: 700;
  transition: all 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-desk-empty-mark,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-desk-empty-mark {
  border-color: #9e2318;
  background: rgba(158, 35, 24, 0.14);
  transform: scale(1.1);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-desk-locked-mark {
  width: 44px;
  height: 44px;
  border: 1px solid rgba(112, 54, 40, 0.42);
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
  border: 0;
  border-bottom: 1px solid rgba(140, 44, 32, 0.36);
  background: radial-gradient(ellipse 98% 92% at 50% 50%, rgba(235, 214, 174, 0.88) 45%, rgba(235, 214, 174, 0.45) 78%, transparent 100%);
  backdrop-filter: none;
  box-shadow: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node:hover .igs-painterly-plate,
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-painterly-lot-node[data-selected="1"] .igs-painterly-plate {
  opacity: 1;
  transform: none;
  border-bottom: 2px solid #9c251b;
  background: rgba(242, 224, 188, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-lot-name {
  color: #26180d;
  text-shadow: none;
  font-size: 10.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-lot-meta {
  color: #6b4228;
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
  border: 2px solid #7d5630;
  box-shadow: 0 3px 8px rgba(32, 18, 8, 0.65);
  filter: sepia(0.28) contrast(1.06);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-painterly-stage[data-view-mode="desk"] .igs-iso-roamer-name {
  background: rgba(235, 217, 182, 0.88);
  border: 1px solid rgba(92, 60, 32, 0.52);
  color: #26170b;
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
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="dusk"] .igs-camp-terrain-bg { filter: brightness(0.88) contrast(1.1) sepia(0.14) saturate(1.12); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="night"] .igs-camp-terrain-bg { filter: brightness(0.56) contrast(1.15) hue-rotate(-14deg) saturate(0.82); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-atmosphere:not(.igs-painterly-atmosphere) {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  background:
    radial-gradient(circle 26% at 50% 45%, rgba(235, 160, 74, 0.12), transparent 70%),
    radial-gradient(ellipse 88% 84% at 50% 48%, transparent 55%, rgba(8, 8, 7, 0.62) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage:not(.igs-camp-painterly-stage)[data-time-phase="night"] .igs-iso-atmosphere {
  background:
    radial-gradient(circle 30% at 50% 46%, rgba(255, 162, 68, 0.25), transparent 72%),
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
  border: 1px solid ${HAIR_MID};
  border-left: 2px solid ${COPPER};
  background: rgba(11, 11, 10, 0.86);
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
  border: 0;
  background: transparent;
  color: ${BONE};
  cursor: pointer;
  text-align: center;
  transform-style: preserve-3d;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover { transform: translateY(-4px) scale(1.04); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-plate {
  border-color: ${BONE};
  border-left: 3px solid ${COPPER};
  background: rgba(20, 19, 17, 0.96);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-model-img {
  filter: drop-shadow(0 0 12px rgba(238, 234, 224, 0.45)) drop-shadow(0 10px 14px rgba(0, 0, 0, 0.72));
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
  border: 1.5px solid rgba(238, 234, 224, 0.45);
  background: radial-gradient(ellipse at center, rgba(238, 234, 224, 0.16), rgba(10, 10, 9, 0.28));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform: perspective(180px) rotateX(48deg) rotateZ(45deg);
  transition: all 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover .igs-iso-empty-pad,
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-empty-pad {
  border-color: ${BONE};
  background: radial-gradient(ellipse at center, rgba(238, 234, 224, 0.34), rgba(200, 99, 54, 0.16));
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
  border: 1px solid ${HAIR_MID};
  border-radius: 0;
  background: rgba(12, 12, 11, 0.88);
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
  background: rgba(12, 12, 11, 0.94);
  border: 1px solid ${HAIR_STRONG};
  color: ${BONE};
  font-family: ${FONT_NUM};
  font-size: 10px;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-lv-badge[data-lv="2"] {
  background: ${BONE};
  border-color: ${BONE};
  color: #11110f;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon {
  position: absolute;
  right: 6px; bottom: 8px; z-index: 6;
  width: 21px; height: 21px;
  border: 1px solid ${COPPER};
  background: ${ASH_1};
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon img { width: 100%; height: 100%; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-name {
  font-family: ${FONT_SERIF};
  font-size: 11.5px;
  font-weight: 700;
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
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress { width: 100%; height: 3px; margin-top: 2px; background: rgba(238,234,224,0.14); overflow: hidden; }
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress-bar { height: 100%; background: ${COPPER}; }

/* ====== 纯 CSS 建筑运行动画（0 SVG） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-fx { position: absolute; inset: 0; z-index: 5; pointer-events: none; overflow: visible; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-fire-glow { position: absolute; left: 50%; bottom: 24%; width: 52px; height: 34px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(255, 178, 66, 0.72) 0%, rgba(255, 102, 24, 0.3) 52%, transparent 75%); animation: igsFxFlicker 1.2s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember { position: absolute; bottom: 34%; width: 4px; height: 4px; border-radius: 50%; background: #fde047; box-shadow: 0 0 8px #f97316; animation: igsFxEmberRise 1.9s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e1 { left: 46%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e2 { left: 53%; animation-delay: 0.62s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e3 { left: 49%; animation-delay: 1.24s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-smoke { position: absolute; bottom: 58%; left: 52%; width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle, rgba(220, 215, 206, 0.42), transparent 72%); animation: igsFxSmokeRise 2.8s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-smoke.sm2 { left: 58%; animation-delay: 1.4s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-water-shimmer { position: absolute; left: 50%; bottom: 28%; width: 34px; height: 14px; transform: translateX(-50%); border-radius: 50%; border: 1.5px solid rgba(154, 212, 232, 0.78); animation: igsFxRipple 2.2s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop { position: absolute; top: 26%; width: 4px; height: 6px; border-radius: 50%; background: #a8d8ea; animation: igsFxDropFall 1.7s ease-in infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop.d1 { left: 47%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop.d2 { left: 54%; animation-delay: 0.85s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-sun-aura { position: absolute; left: 50%; bottom: 24%; width: 58px; height: 28px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(121, 199, 147, 0.34), transparent 76%); animation: igsFxFlicker 2.4s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf { position: absolute; bottom: 34%; width: 5px; height: 5px; border-radius: 2px 50%; background: #8ed6a4; animation: igsFxEmberRise 2.6s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l1 { left: 38%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l2 { left: 52%; animation-delay: 0.9s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l3 { left: 63%; animation-delay: 1.7s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-forge-glow { position: absolute; left: 48%; bottom: 26%; width: 38px; height: 22px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(223, 138, 87, 0.62), transparent 72%); animation: igsFxFlicker 0.9s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark { position: absolute; bottom: 34%; width: 4px; height: 4px; border-radius: 50%; background: #ffe4a1; box-shadow: 0 0 6px #d97736; animation: igsFxSparkPop 1.3s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark.s1 { left: 44%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark.s2 { left: 58%; animation-delay: 0.65s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-searchlight { position: absolute; left: 50%; top: 22%; width: 82px; height: 26px; transform-origin: 0% 50%; background: linear-gradient(90deg, rgba(238, 234, 224, 0.56), rgba(238, 234, 224, 0.02)); clip-path: polygon(0 42%, 100% 0, 100% 100%, 0 58%); animation: igsFxSearchSweep 3.8s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-beacon { position: absolute; left: 52%; top: 18%; width: 7px; height: 7px; border-radius: 50%; background: ${BONE}; box-shadow: 0 0 12px 3px rgba(238, 234, 224, 0.68); animation: igsFxBeaconPulse 1.6s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-med-pulse { position: absolute; left: 50%; top: 38%; width: 24px; height: 24px; transform: translate(-50%, -50%); border-radius: 50%; border: 1.5px solid rgba(121, 199, 147, 0.78); animation: igsFxRipple 2.4s ease-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-lantern-glow { position: absolute; left: 44%; bottom: 36%; width: 28px; height: 28px; transform: translateX(-50%); border-radius: 50%; background: radial-gradient(circle, rgba(235, 178, 92, 0.62) 0%, transparent 78%); animation: igsFxFlicker 1.8s ease-in-out infinite alternate; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust { position: absolute; bottom: 22%; width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle, rgba(214, 206, 194, 0.5), transparent 72%); animation: igsFxSmokeRise 1.6s ease-out infinite; }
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
  padding: 0; border: 0; background: transparent; cursor: pointer; transition: transform 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-pin:hover { transform: scale(1.12); z-index: 20; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-medallion {
  position: relative; width: 38px; height: 38px; border-radius: 50%;
  border: 2px solid ${BONE};
  background: ${ASH_2};
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.85);
  overflow: hidden; display: flex; align-items: center; justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-avatar-img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 14%; display: block; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-avatar-fallback { font-size: 13px; font-weight: 800; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-dot { position: absolute; right: 0; bottom: 0; width: 9px; height: 9px; border-radius: 50%; background: ${GOOD}; border: 1.5px solid ${ASH_0}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-dot[data-build="1"] { background: ${COPPER_LIGHT}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-name { padding: 1px 6px; background: rgba(11, 11, 10, 0.92); border: 1px solid ${HAIR_MID}; color: ${BONE}; font-size: 9.5px; font-weight: 700; white-space: nowrap; }

#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer {
  position: absolute; transform: translate(-50%, -78%) translateZ(34px); pointer-events: auto;
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 0; border: 0; background: transparent; cursor: pointer;
  transition: left 0.24s linear, top 0.24s linear;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer:hover { z-index: 105 !important; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer:hover .igs-iso-roamer-avatar { border-color: ${BONE}; transform: scale(1.12); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-bubble {
  position: absolute; bottom: calc(100% + 5px); left: 50%; transform: translateX(-50%) scale(0.92);
  padding: 3px 9px; border: 1px solid ${HAIR_MID}; border-left: 2px solid ${COPPER};
  background: rgba(12, 12, 11, 0.94); color: ${BONE};
  font-size: 10.5px; line-height: 1.35; white-space: nowrap; max-width: 170px; overflow: hidden; text-overflow: ellipsis;
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.76); opacity: 0; pointer-events: none; transition: opacity 0.22s ease, transform 0.22s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-bubble[data-show="1"] { opacity: 1; transform: translateX(-50%) scale(1); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-body { position: relative; display: flex; flex-direction: column; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-state="walking"] .igs-iso-roamer-body { animation: igsRoamerWalk 0.55s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-state="chatting"] .igs-iso-roamer-body { animation: igsPinBob 1.3s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-avatar {
  width: 36px; height: 36px; border-radius: 50%;
  border: 2px solid ${GOOD};
  background: ${ASH_2}; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.8);
  overflow: hidden; display: flex; align-items: center; justify-content: center;
  transition: transform 0.16s ease, border-color 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-avatar { border-color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-shadow { width: 24px; height: 7px; margin-top: -3px; border-radius: 50%; background: radial-gradient(ellipse at center, rgba(0,0,0,0.68), transparent 75%); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-name { padding: 1px 6px; background: rgba(11, 11, 10, 0.9); border: 1px solid ${HAIR_MID}; color: ${BONE}; font-size: 9.5px; font-weight: 700; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-name { border-color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="rally"] .igs-iso-roamer-avatar { border-color: ${COPPER_LIGHT}; transform: scale(1.1); }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="depart"] { transition: left 0.24s linear, top 0.24s linear, opacity 1.15s ease-in; opacity: 0.12; pointer-events: none; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="return"] .igs-iso-roamer-avatar { border-color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="event-handle"] .igs-iso-roamer-avatar,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="interacting"] .igs-iso-roamer-avatar,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="patrol"] .igs-iso-roamer-avatar {
  border-color: ${COPPER_LIGHT};
  box-shadow: 0 0 0 3px rgba(200, 99, 54, 0.34), 0 6px 16px rgba(0, 0, 0, 0.85);
  transform: scale(1.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="event-handle"] .igs-iso-bubble,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="interacting"] .igs-iso-bubble,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="patrol"] .igs-iso-bubble {
  border-color: ${COPPER_LIGHT};
  border-left: 3px solid ${COPPER};
  background: rgba(12, 12, 11, 0.96);
  color: ${BONE};
  font-weight: 700;
}

/* 地图探险与紧急警报浮标（默认贴右上角，右抽屉滑出时自动左移避让） */
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud { position: absolute; top: 14px; right: 16px; z-index: 120; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; pointer-events: none; transition: right 0.24s cubic-bezier(0.22, 1, 0.36, 1); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-iso-exp-hud { right: 382px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; padding: 7px 13px;
  border: 1px solid ${BAD}; border-left: 3px solid ${BAD};
  background: rgba(58, 16, 14, 0.94); backdrop-filter: blur(10px);
  color: #ffe2dc; font-size: 11.5px; font-weight: 800; cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-urgent-pill[data-tone="warn"] {
  border-color: ${COPPER_LIGHT}; border-left-color: ${COPPER};
  background: rgba(44, 28, 12, 0.92); color: #f8dfb4;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pill {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px;
  border: 1px solid ${HAIR_MID}; border-left: 3px solid ${COPPER};
  background: rgba(12, 12, 11, 0.9); backdrop-filter: blur(10px);
  color: ${BONE}; font-size: 11.5px; font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-dot { width: 7px; height: 7px; background: ${COPPER_LIGHT}; animation: igsFxBeaconPulse 1.4s ease-in-out infinite; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-dot[data-delegated="1"] { background: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-mini-bar { width: 50px; height: 4px; background: rgba(238,234,224,0.16); overflow: hidden; display: inline-block; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-mini-bar > span { display: block; height: 100%; background: ${GOOD}; transition: width 0.35s linear; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; padding: 8px 14px;
  border: 1px solid ${BONE}; background: ${BONE}; color: #11110f;
  font-size: 12px; font-weight: 800; cursor: pointer;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.72);
  animation: igsCmdGlow 1.7s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pulse { width: 8px; height: 8px; background: ${COPPER}; }
@keyframes igsCmdGlow { 0%, 100% { box-shadow: 0 0 10px rgba(238,234,224,0.35), 0 8px 20px rgba(0,0,0,0.7); } 50% { box-shadow: 0 0 22px rgba(238,234,224,0.75), 0 8px 20px rgba(0,0,0,0.7); } }

#${CAMP_PANEL_ROOT_ID} .igs-iso-events-layer { position: absolute; inset: 0; z-index: 120; pointer-events: none; }
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble {
  pointer-events: auto; position: absolute; transform: translate(-50%, -100%);
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px 5px 9px;
  border: 1px solid ${BONE}; border-left: 3px solid ${COPPER};
  background: rgba(14, 13, 12, 0.94); color: ${BONE};
  font-family: ${FONT_SERIF}; font-size: 11.5px; font-weight: 700; letter-spacing: 0.04em;
  white-space: nowrap; cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.8);
  animation: igsPinBob 1.9s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-event-kind="urgent"] {
  border-color: ${BAD}; border-left-color: ${BAD};
  background: rgba(54, 16, 14, 0.96); color: #fde8e6;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-pregen-ready="1"] {
  border-color: rgba(244, 198, 108, 0.92); border-left-color: #f4c66c;
  background: linear-gradient(135deg, rgba(46, 33, 18, 0.96), rgba(18, 15, 12, 0.96)); color: #fff0cb;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.82), 0 0 14px rgba(244, 198, 108, 0.32);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-pregen-ready="1"] .igs-iso-event-dot {
  background: #f4c66c; color: #161006;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-handling="1"] {
  border-color: ${COPPER_LIGHT}; border-left-color: ${COPPER};
  background: rgba(16, 15, 13, 0.95); color: ${BONE};
  animation: igsCmdGlow 1.7s ease-in-out infinite;
  cursor: default;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-dot {
  display: inline-flex; align-items: center; justify-content: center;
  width: 15px; height: 15px; flex: 0 0 auto;
  background: ${COPPER}; color: #11110f;
  font-family: ${FONT_NUM}; font-size: 10px; font-weight: 800; line-height: 1;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-event-kind="urgent"] .igs-iso-event-dot {
  background: ${BAD}; color: #120807;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-handling="1"] .igs-iso-event-dot {
  background: ${BONE}; color: #11110f;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble:hover:not(:disabled) { transform: translate(-50%, -108%) scale(1.06); z-index: 140; }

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
  border: 1px solid ${HAIR_MID};
  border-left: 2px solid ${COPPER};
  background:
    linear-gradient(180deg, rgba(16, 15, 14, 0.88) 0%, rgba(10, 10, 9, 0.93) 100%),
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
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid ${HAIR};
  background: rgba(10, 10, 9, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab {
  padding: 4px 9px;
  border: 1px solid transparent;
  background: transparent;
  color: ${MUTED};
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab:hover { color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab[data-active="1"] {
  border-color: ${HAIR_MID};
  border-bottom-color: ${COPPER};
  background: rgba(238, 234, 224, 0.08);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-pane[data-active="0"] {
  display: none;
}
/* 底部冰汽风功能坞（指令 / 法令 / 战备） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  flex-shrink: 0;
  gap: 5px;
  margin-left: auto;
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
  border: 1px solid ${HAIR_MID};
  background: rgba(24, 22, 19, 0.9);
  color: ${BONE_SUB};
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn:hover {
  border-color: ${BONE};
  color: ${BONE};
  background: rgba(40, 35, 28, 0.95);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-active="1"] {
  border-color: ${COPPER_LIGHT};
  border-bottom: 2px solid ${COPPER_LIGHT};
  background: rgba(58, 42, 24, 0.95);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  background: rgba(238, 234, 224, 0.14);
  color: ${BONE};
  font-family: ${FONT_NUM};
  font-size: 10px;
  font-weight: 800;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-badge[data-tone="accent"] {
  background: ${COPPER};
  color: #11110f;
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
  border: 1px solid ${HAIR};
  border-radius: 0;
  background: rgba(18, 17, 15, 0.72);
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
  border-bottom: 1px solid ${HAIR};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: ${FONT_SERIF};
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-banner {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 8px;
  border: 1px solid ${HAIR};
  background: rgba(10, 10, 9, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-info { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border: 1px solid ${HAIR};
  border-radius: 0;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: ${BONE_SUB};
  background: rgba(10, 10, 9, 0.6);
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="accent"] { border-color: rgba(200, 99, 54, 0.6); color: ${COPPER_LIGHT}; background: rgba(200, 99, 54, 0.12); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="bad"] { border-color: rgba(216, 102, 87, 0.6); color: #f1a196; background: rgba(216, 102, 87, 0.14); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="good"] { border-color: rgba(121, 199, 147, 0.5); color: ${GOOD}; background: rgba(121, 199, 147, 0.12); }

/* 建筑列表行（克制建筑感，告别 6 个亮橙色大按钮！） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-list { display: flex; flex-direction: column; gap: 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 10px;
  padding: 9px;
  border: 1px solid ${HAIR};
  border-left: 2px solid ${HAIR_MID};
  background:
    radial-gradient(circle 160px at var(--igs-mx, 50%) var(--igs-my, 0%), rgba(238, 234, 224, 0.07), transparent 72%),
    rgba(22, 21, 19, 0.8);
  transition: border-color 0.15s ease, background 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card:hover:not([data-disabled="1"]) {
  border-color: ${HAIR_MID};
  border-left-color: ${COPPER};
  background: rgba(30, 28, 25, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card[data-disabled="1"] { opacity: 0.55; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-name { display: inline-flex; align-items: center; gap: 6px; font-family: ${FONT_SERIF}; font-size: 13.5px; font-weight: 700; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-row { display: flex; flex-wrap: wrap; gap: 5px; font-size: 11px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-pill {
  display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px 1px 3px;
  border: 1px solid ${HAIR}; background: rgba(10, 10, 9, 0.72); color: ${BONE_SUB};
  font-family: ${FONT_NUM}; font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-pill[data-lack="1"] { border-color: rgba(216, 102, 87, 0.55); color: #f1a196; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-reason { font-size: 11.5px; line-height: 1.45; color: #f1a196; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-muted-note { font-size: 11.5px; line-height: 1.45; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-report-excerpt { font-size: 12px; line-height: 1.65; color: ${BONE_SUB}; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-list { display: flex; flex-direction: column; gap: 6px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px; border: 1px solid ${HAIR}; background: rgba(24, 23, 20, 0.78); font-size: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-info { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-assign-bar { display: flex; gap: 6px; align-items: center; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-select {
  flex: 1 1 auto; min-width: 0; height: 30px; padding: 0 9px;
  border: 1px solid ${HAIR_MID}; border-radius: 0;
  background: ${ASH_0}; color: ${BONE}; font-size: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-select:focus { outline: none; border-color: ${BONE}; }

/* ====== 硬核建筑反白按钮体系（零圆角、零亮橙渐变） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid ${HAIR_MID};
  border-radius: 0;
  background: rgba(238, 234, 224, 0.04);
  color: ${BONE};
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:hover:not(:disabled) {
  border-color: ${BONE};
  background: rgba(238, 234, 224, 0.14);
  color: #ffffff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:disabled { opacity: 0.36; cursor: not-allowed; }

/* 主操作：冷静的骨白硬边框；悬停/顶栏重点按钮呈高对比骨白实心反白 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"] {
  border-color: ${HAIR_STRONG};
  border-left: 2px solid ${COPPER};
  background: rgba(238, 234, 224, 0.1);
  color: ${BONE};
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  border-color: ${BONE};
  background: ${BONE};
  color: #11110f;
}
/* 顶栏主时间推进按钮 & 成员检视台主按钮采用骨白实心高对比 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-body .igs-camp-btn[data-variant="primary"] {
  border-color: ${BONE};
  background: ${BONE};
  color: #11110f;
  font-weight: 800;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-body .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  background: #ffffff;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"] {
  border-color: rgba(216, 102, 87, 0.6);
  background: rgba(96, 28, 22, 0.55);
  color: #f8d4ce;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"]:hover:not(:disabled) {
  background: ${BAD};
  color: #120807;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-size="sm"] { height: 26px; padding: 0 9px; font-size: 11px; }

/* 待归档抽屉 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-drawer {
  border-top: 1px solid ${HAIR};
  background: rgba(9, 9, 8, 0.94);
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
  padding: 5px 9px; border: 1px solid ${HAIR}; background: rgba(22, 21, 19, 0.78);
  font-size: 11.5px; color: ${BONE_SUB};
}

/* ====== 探索页：全幅实景摄影战术侦察台 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-hub-scroll {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 18px 22px;
  display: flex; flex-direction: column; gap: 16px; position: relative; z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hub-backdrop {
  background:
    linear-gradient(180deg, rgba(10, 10, 9, 0.84) 0%, rgba(10, 10, 9, 0.94) 55%, rgba(9, 9, 8, 0.98) 100%),
    url("${HERO_BG}") center top / cover no-repeat fixed;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-warroom { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); gap: 16px; align-items: start; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-warroom-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(268px, 1fr)); gap: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-stack-list { display: flex; flex-direction: column; gap: 10px; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-bar { display: flex; flex-wrap: wrap; gap: 7px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip {
  display: inline-flex; align-items: center; gap: 7px; padding: 4px 12px 4px 5px;
  border: 1px solid ${HAIR_MID}; border-radius: 0;
  background: rgba(14, 13, 12, 0.88); color: ${BONE_SUB};
  font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip:hover:not(:disabled) { border-color: ${BONE}; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip[data-selected="1"] {
  border-color: ${BONE}; background: ${BONE}; color: #11110f; font-weight: 800;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip:disabled { opacity: 0.4; cursor: not-allowed; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip img { width: 22px; height: 22px; object-fit: cover; object-position: 50% 15%; border: 1px solid ${HAIR}; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-report-card {
  padding: 12px 13px; border: 1px solid ${HAIR}; background: rgba(18, 17, 15, 0.85);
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
  border: 1px solid ${HAIR_MID};
  border-left: 3px solid ${COPPER};
  background: linear-gradient(180deg, rgba(22, 19, 16, 0.96), rgba(14, 13, 11, 0.99));
  overflow: hidden;
  transition: border-color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card[data-danger="low"] { border-left-color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card[data-danger="high"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card[data-danger="extreme"] { border-left-color: ${BAD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-card:hover {
  border-color: ${BONE};
  transform: translateY(-2px);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dest-media {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: #0d0c0b;
  border-bottom: 1px solid rgba(206, 168, 114, 0.24);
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
    linear-gradient(180deg, rgba(10, 10, 9, 0.42) 0%, transparent 32%, transparent 74%, rgba(10, 10, 9, 0.46) 100%);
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
  background: rgba(12, 11, 10, 0.86);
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
  font-family: ${FONT_SERIF}; font-size: 15.5px; font-weight: 700; letter-spacing: 0.06em;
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
  border-right: 1px solid ${HAIR_MID};
  background:
    radial-gradient(ellipse 68% 36% at 50% 88%, rgba(200, 99, 54, 0.24), transparent 72%),
    linear-gradient(180deg, rgba(10, 10, 9, 0.16) 0%, rgba(10, 10, 9, 0.24) 60%, rgba(10, 10, 9, 0.94) 100%),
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
  font-weight: 900;
  letter-spacing: 0.14em;
  color: rgba(238, 234, 224, 0.085);
  text-shadow: none;
  line-height: 1;
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-figure-wrap {
  position: absolute;
  inset: 14px 16px 116px;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  pointer-events: none;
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
  z-index: 4;
  padding: 18px 24px 20px;
  background: linear-gradient(180deg, transparent 0%, rgba(10, 10, 9, 0.88) 38%, rgba(10, 10, 9, 0.98) 100%);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-id { display: flex; flex-direction: column; gap: 2px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-role { font-size: 12px; font-weight: 600; letter-spacing: 0.12em; color: ${COPPER_LIGHT}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-name {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 32px;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: ${BONE};
  line-height: 1.15;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-appearance {
  font-size: 12px;
  line-height: 1.55;
  color: ${BONE_SUB};
  border-left: 2px solid ${HAIR_MID};
  padding-left: 9px;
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
    linear-gradient(180deg, rgba(16, 15, 14, 0.88), rgba(10, 10, 9, 0.94)),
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
  border: 1px solid ${HAIR};
  border-left: 3px solid ${HAIR_MID};
  background: rgba(18, 17, 15, 0.82);
  transition: border-color 0.15s ease, background 0.15s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card[data-selected="1"] {
  border-color: ${HAIR_STRONG};
  border-left-color: ${COPPER};
  background: rgba(28, 26, 23, 0.94);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card:hover { border-color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-select-hit,
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name-btn {
  padding: 0; border: 0; background: transparent; text-align: left; cursor: pointer; color: inherit;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name-btn { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait-wrap {
  position: relative; width: 112px; height: 142px;
  border: 1px solid ${HAIR};
  background: url("${PEDESTAL_BG}") center bottom / cover no-repeat;
  overflow: hidden; display: flex; align-items: flex-end; justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait { width: 100%; height: 95%; object-fit: contain; object-position: center bottom; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-duty-pill {
  position: absolute; left: 0; right: 0; bottom: 0;
  padding: 2px 6px; background: rgba(10, 10, 9, 0.86); border-top: 1px solid ${HAIR};
  color: ${BONE_SUB}; font-size: 10px; font-weight: 600; text-align: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-name { font-family: ${FONT_SERIF}; font-size: 16px; font-weight: 700; color: ${BONE}; letter-spacing: 0.06em; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-role { font-size: 11.5px; color: ${COPPER_LIGHT}; font-weight: 600; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-badges { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }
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
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-row { display: flex; align-items: center; gap: 8px; padding: 4px 8px; background: rgba(10, 10, 9, 0.65); border: 1px solid ${HAIR}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-label { font-size: 11px; color: ${MUTED}; white-space: nowrap; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-bar { flex: 1; height: 4px; background: rgba(238,234,224,0.14); overflow: hidden; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-fill { display: block; height: 100%; background: ${COPPER}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-favor-val { font-family: ${FONT_NUM}; font-size: 12px; font-weight: 700; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-actions { margin-top: auto; padding-top: 6px; border-top: 1px solid ${HAIR}; gap: 6px; }

/* 私聊盒与纪要 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-box { padding: 12px 14px; border: 1px solid ${HAIR_MID}; border-left: 3px solid ${COPPER}; background: rgba(14, 13, 12, 0.94); display: flex; flex-direction: column; gap: 9px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-log { max-height: 170px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; line-height: 1.6; color: ${BONE_SUB}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-msg { padding: 6px 10px; background: rgba(24, 23, 20, 0.78); border-left: 2px solid ${HAIR_MID}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-msg[data-role="npc"] { border-left-color: ${COPPER}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-input { flex: 1; height: 34px; padding: 0 10px; border: 1px solid ${HAIR_MID}; border-radius: 0; background: ${ASH_0}; color: ${BONE}; font-size: 12.5px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-input:focus { outline: none; border-color: ${BONE}; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-card { gap: 7px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-meta { font-size: 11px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-overview { display: flex; align-items: flex-start; gap: 7px; padding: 7px 10px; border-left: 2px solid ${COPPER}; background: rgba(238, 234, 224, 0.05); color: ${BONE}; font-size: 12.5px; line-height: 1.55; font-weight: 600; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-label { flex-shrink: 0; padding: 1px 6px; border: 1px solid rgba(200, 99, 54, 0.5); color: ${COPPER_LIGHT}; font-size: 10px; font-weight: 700; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-details { font-size: 12px; line-height: 1.58; color: ${BONE_SUB}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-sublabel { color: ${MUTED}; font-weight: 700; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; padding-top: 6px; border-top: 1px solid ${HAIR}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-impact { font-size: 11.5px; color: ${COPPER_LIGHT}; font-weight: 600; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-tags { display: flex; flex-wrap: wrap; gap: 5px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-chip { padding: 1px 7px; border: 1px solid ${HAIR}; background: rgba(12, 12, 11, 0.84); color: ${BONE_SUB}; font-size: 10.5px; font-weight: 600; }

#${CAMP_PANEL_ROOT_ID} .igs-camp-warn-strip { padding: 8px 11px; border: 1px solid rgba(212, 154, 74, 0.5); border-left: 3px solid ${WARN}; background: rgba(66, 44, 18, 0.35); color: ${BONE}; font-size: 12px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-incident-card { border: 1px solid rgba(216, 102, 87, 0.65); border-left: 3px solid ${BAD}; background: rgba(58, 18, 16, 0.55); padding: 10px 11px; display: flex; flex-direction: column; gap: 8px; }

/* ====== 互动与事件弹窗（UE5 3D 检视台 + 锐角建筑框） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-backdrop {
  position: absolute; inset: 0; z-index: 200;
  background: rgba(6, 6, 5, 0.82); backdrop-filter: blur(8px);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-modal {
  width: min(760px, 100%); max-height: min(640px, calc(100% - 16px));
  display: flex; flex-direction: column;
  border: 1px solid ${HAIR_STRONG}; border-radius: 0;
  background: ${ASH_1};
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.92); overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-modal {
  width: min(460px, 100%);
  border: 1px solid ${HAIR_STRONG}; border-radius: 0;
  background: ${ASH_1};
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.92);
  overflow: hidden; display: flex; flex-direction: column;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-modal-head { padding: 11px 16px; background: ${ASH_0}; border-bottom: 1px solid ${HAIR}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-stage {
  position: relative; display: flex; align-items: flex-end; justify-content: center; gap: 12px;
  min-height: 254px; padding: 14px 16px 0;
  background:
    radial-gradient(ellipse 55% 65% at 50% 85%, rgba(200, 99, 54, 0.2), transparent 72%),
    linear-gradient(180deg, rgba(10, 10, 9, 0.18) 0%, rgba(10, 10, 9, 0.62) 100%),
    url("${PEDESTAL_BG}") center 72% / cover no-repeat;
  border-bottom: 1px solid ${HAIR}; overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-figure { display: flex; flex-direction: column; align-items: center; position: relative; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-portrait { height: 234px; width: auto; max-width: 224px; object-fit: contain; object-position: bottom center; filter: drop-shadow(0 12px 22px rgba(0,0,0,0.82)); }
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-figure[data-primary="0"] .igs-camp-interact-portrait { height: 196px; opacity: 0.94; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-body { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 11px; overflow-y: auto; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-greet-list { display: flex; flex-direction: column; gap: 8px; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-greet-line { padding: 10px 13px; border-left: 3px solid ${COPPER}; background: rgba(10, 10, 9, 0.78); font-size: 13.5px; line-height: 1.6; color: ${BONE}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-greet-line[data-tone="danger"] { border-left-color: ${BAD}; background: rgba(58, 18, 16, 0.55); }

#${CAMP_PANEL_ROOT_ID} .igs-camp-toast {
  position: absolute; left: 50%; bottom: 58px; transform: translateX(-50%);
  padding: 8px 16px; border: 1px solid ${BONE}; border-left: 3px solid ${COPPER};
  background: rgba(12, 12, 11, 0.96); box-shadow: 0 12px 28px rgba(0, 0, 0, 0.76);
  color: ${BONE}; font-size: 12.5px; font-weight: 600; z-index: 260; pointer-events: none; opacity: 0; transition: opacity 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast[data-show="1"] { opacity: 1; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast[data-tone="bad"] { border-color: ${BAD}; border-left-color: ${BAD}; color: #f8d4ce; }

/* ====== A+B 成员多选项互动菜单与羁绊亮点 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn-bond {
  background: linear-gradient(135deg, #c87b36 0%, #e0a653 100%) !important;
  border-color: #f0c27b !important;
  color: #12100d !important;
  font-weight: 800;
  box-shadow: 0 0 18px rgba(224, 166, 83, 0.35);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn-dot {
  display: inline-block; width: 6px; height: 6px; margin-left: 5px; vertical-align: middle;
  background: ${COPPER_LIGHT}; box-shadow: 0 0 6px ${COPPER};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-menu {
  margin-top: 8px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 6px;
  padding: 8px;
  border: 1px solid ${HAIR_MID};
  border-left: 2px solid ${COPPER};
  background: rgba(14, 13, 11, 0.94);
  backdrop-filter: blur(12px);
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-opt {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 7px 9px;
  text-align: left;
  border: 1px solid ${HAIR};
  border-radius: 0;
  background: rgba(26, 24, 21, 0.85);
  color: ${BONE};
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.12s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-opt:hover:not(:disabled) {
  border-color: ${COPPER_LIGHT};
  background: rgba(42, 34, 27, 0.92);
  transform: translateY(-1px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-opt[data-tone="warn"] {
  border-left: 2px solid ${BAD};
  background: rgba(56, 22, 18, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-opt[data-tone="good"] {
  border-left: 2px solid ${GOOD};
  background: rgba(24, 48, 34, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-opt:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-title {
  font-size: 12.5px;
  font-weight: 700;
  color: ${BONE};
  line-height: 1.3;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-act-meta {
  font-size: 11px;
  color: ${MUTED};
  line-height: 1.35;
}

/* ====== V3 阶段指令 / 废土基石 / 战备制作 / 零等待事件卡 / 满月里程碑（0 SVG） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row {
  display: flex; flex-direction: column; gap: 5px;
  padding: 8px 9px;
  border: 1px solid ${HAIR};
  border-left: 2px solid ${HAIR_STRONG};
  background: rgba(12, 12, 10, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row[data-done="1"] {
  border-color: rgba(224, 166, 83, 0.55);
  border-left: 3px solid #e0a653;
  background: rgba(44, 32, 18, 0.58);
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
  height: 3px; background: rgba(238, 234, 224, 0.12); overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-bar > span {
  display: block; height: 100%; background: ${COPPER}; transition: width 0.25s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-order-row[data-done="1"] .igs-camp-order-bar > span {
  background: #e0a653;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-strip {
  display: flex; flex-wrap: wrap; gap: 5px; padding-top: 2px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-chip {
  padding: 2px 7px; font-size: 10.5px; font-weight: 700;
  border: 1px solid rgba(224, 166, 83, 0.45);
  background: rgba(48, 34, 16, 0.65); color: #f3d299;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-modal {
  width: min(740px, 94vw);
  border: 1px solid ${HAIR_STRONG}; border-top: 3px solid #e0a653;
  background: #12110f; box-shadow: 0 28px 80px rgba(0, 0, 0, 0.92);
  display: flex; flex-direction: column;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-grid {
  padding: 16px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
  padding: 14px 13px; text-align: left;
  border: 1px solid ${HAIR_MID}; border-radius: 0;
  background: linear-gradient(180deg, rgba(28, 25, 21, 0.94), rgba(16, 15, 13, 0.96));
  color: ${BONE}; cursor: pointer;
  transition: border-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-card:hover {
  border-color: #e0a653; transform: translateY(-2px);
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.7), 0 0 18px rgba(224, 166, 83, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-name {
  font-family: ${FONT_SERIF}; font-size: 15.5px; color: #f6ddb0; letter-spacing: 0.04em;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-desc {
  font-size: 12px; line-height: 1.55; color: ${BONE_SUB}; flex: 1 1 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-cs-cta {
  width: 100%; text-align: center; padding: 6px 8px;
  border: 1px solid rgba(224, 166, 83, 0.55); background: rgba(224, 166, 83, 0.14);
  color: #f3d299; font-size: 12px; font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-list {
  display: flex; flex-direction: column; gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 7px 9px; border: 1px solid ${HAIR};
  background: rgba(11, 11, 10, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-row[data-can-craft="0"] { opacity: 0.72; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-info {
  flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  font-size: 12.5px; color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-craft-tag {
  font-size: 11px; color: ${COPPER_LIGHT};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-choices {
  display: flex; flex-direction: column; gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-choice-btn {
  display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
  padding: 10px 12px; text-align: left;
  border: 1px solid ${HAIR_MID}; border-left: 3px solid ${COPPER}; border-radius: 0;
  background: rgba(24, 22, 19, 0.92); color: ${BONE}; cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.12s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-choice-btn:hover:not(:disabled) {
  border-color: ${BONE}; border-left-color: #e0a653;
  background: rgba(42, 34, 24, 0.95); transform: translateY(-1px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-choice-btn:disabled { opacity: 0.45; cursor: not-allowed; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-choice-title {
  font-size: 13px; font-weight: 700; color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-choice-desc {
  font-size: 11.5px; color: ${MUTED}; line-height: 1.4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-story {
  font-size: 13.5px; line-height: 1.72; color: #ece7dc;
  padding: 12px 13px;
  border: 1px solid ${HAIR_MID};
  border-left: 3px solid ${COPPER};
  background: rgba(20, 18, 15, 0.82);
  white-space: pre-wrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-outcome-card {
  padding: 14px; display: flex; flex-direction: column; gap: 10px;
  border: 1px solid rgba(121, 199, 147, 0.45);
  border-left: 3px solid ${GOOD};
  background: rgba(18, 28, 22, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal {
  width: min(540px, 94vw);
  border: 1px solid rgba(214, 174, 114, 0.55);
  background: linear-gradient(180deg, rgba(22, 19, 16, 0.98), rgba(12, 11, 10, 0.99));
  box-shadow: 0 32px 84px rgba(0, 0, 0, 0.94), inset 0 1px 0 rgba(255, 228, 178, 0.16);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal[data-tone="good"] {
  border-color: rgba(132, 196, 152, 0.58);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-modal[data-tone="bad"] {
  border-color: rgba(218, 96, 78, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 8.2;
  max-height: 230px;
  overflow: hidden;
  background: #0b0a09;
  border-bottom: 1px solid rgba(206, 168, 114, 0.34);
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
    linear-gradient(180deg, rgba(10, 9, 8, 0.48) 0%, transparent 34%, rgba(10, 9, 8, 0.25) 68%, rgba(12, 11, 10, 0.92) 100%);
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
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #f8eedb;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-hero-sub {
  font-size: 11.5px;
  color: #d9cbb2;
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
  color: #efe7d8;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-outcome-notes {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 11px;
  border-left: 2px solid rgba(214, 168, 98, 0.62);
  background: rgba(238, 234, 224, 0.04);
  font-size: 12px;
  line-height: 1.5;
  color: #cfc4b0;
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
  border-top: 1px solid rgba(206, 168, 114, 0.16);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pq-line {
  font-size: 11px; color: ${BONE_SUB}; padding: 3px 7px;
  border-left: 2px solid ${COPPER}; background: rgba(16, 15, 13, 0.7);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pq-line[data-done="1"] {
  border-left-color: ${GOOD}; color: ${GOOD};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fullmoon-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 9px 11px;
  border: 1px solid rgba(121, 199, 147, 0.55); border-left: 3px solid ${GOOD};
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
  border: 1px solid ${HAIR}; background: rgba(10, 10, 9, 0.72); text-align: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-fm-stat span { font-size: 10.5px; color: ${MUTED}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-fm-stat strong { font-family: ${FONT_NUM}; font-size: 15px; color: #f3d299; }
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
  color: #f3c474;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 310px;
  max-width: min(520px, calc(100vw - 44px));
  padding: 7px 12px 7px 11px;
  border-left: 3px solid ${COPPER};
  background: linear-gradient(90deg, rgba(14, 13, 12, 0.94) 0%, rgba(14, 13, 12, 0.78) 84%, rgba(14, 13, 12, 0.25) 100%);
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="warn"] {
  border-left-color: #e69d46;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="critical"],
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="arrived"] {
  border-left-color: #df5849;
  background: linear-gradient(90deg, rgba(46, 16, 13, 0.94) 0%, rgba(24, 12, 11, 0.84) 85%, rgba(14, 10, 10, 0.32) 100%);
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
  font-weight: 800;
  letter-spacing: 0.06em;
  background: rgba(200, 99, 54, 0.24);
  border: 1px solid rgba(223, 138, 87, 0.55);
  color: #f4c890;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip[data-urgency="arrived"] .igs-threat-badge {
  background: rgba(223, 88, 73, 0.35);
  border-color: #ef7465;
  color: #ffe2dc;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-title {
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-countdown {
  font-family: ${FONT_NUM};
  font-size: 11.5px;
  font-weight: 700;
  color: #f3c474;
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
  border: 1px solid ${HAIR_MID};
  background: rgba(238, 234, 224, 0.08);
  color: ${BONE_SUB};
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-strip-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-omen {
  font-size: 11px;
  color: #bdb3a3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 340px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn {
  flex: 0 0 auto;
  padding: 2px 9px;
  border: 1px solid rgba(238, 234, 224, 0.36);
  background: rgba(238, 234, 224, 0.12);
  color: ${BONE};
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-action-btn:hover {
  background: ${BONE};
  color: #11110f;
}
#${CAMP_PANEL_ROOT_ID} .igs-im-event-pin[data-im-phase="outcome-ready"],
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-im-phase="outcome-ready"] {
  border-color: rgba(244, 198, 108, 0.92);
  background: linear-gradient(135deg, rgba(96, 62, 16, 0.96), rgba(38, 24, 10, 0.96));
  color: #fff2cf;
  box-shadow: 0 0 18px rgba(244, 198, 108, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-im-event-pin[data-im-phase="error"],
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-im-phase="error"] {
  border-color: rgba(223, 88, 73, 0.9);
  background: rgba(68, 18, 14, 0.95);
  color: #ffdad4;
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
  border: 1.5px dashed rgba(158, 36, 26, 0.78);
  background: rgba(236, 214, 174, 0.88);
  color: #5b1810;
  cursor: pointer;
  transform: rotate(-3deg);
  box-shadow: 0 4px 12px rgba(32, 16, 8, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-threat-stamp:hover {
  transform: rotate(-1deg) scale(1.04);
  border-style: solid;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-mark {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1.5px solid #9c251b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: ${FONT_SERIF};
  font-size: 13px;
  font-weight: 800;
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
  color: #46120c;
}
#${CAMP_PANEL_ROOT_ID} .igs-desk-stamp-copy em {
  font-style: normal;
  font-size: 9.5px;
  color: #7c3826;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card {
  padding: 10px 11px;
  border: 1px solid ${HAIR_MID};
  border-left: 3px solid ${COPPER};
  background: rgba(16, 15, 14, 0.82);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="advantage"] {
  border-left-color: ${GOOD};
  background: rgba(16, 30, 22, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="disadvantage"] {
  border-left-color: ${BAD};
  background: rgba(36, 16, 14, 0.88);
}
#${CAMP_PANEL_ROOT_ID} .igs-work-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 9px;
  border: 1px solid ${HAIR};
  background: rgba(12, 12, 11, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-work-bar-track {
  width: 100%;
  height: 5px;
  background: rgba(238, 234, 224, 0.12);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-work-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, ${COPPER}, #f3c474);
  transition: width 0.35s linear;
}
#${CAMP_PANEL_ROOT_ID} .igs-offline-banner {
  position: absolute;
  left: 50%;
  top: 14px;
  transform: translateX(-50%);
  z-index: 135;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 14px;
  border: 1px solid rgba(243, 196, 116, 0.55);
  border-left: 3px solid #f3c474;
  background: rgba(14, 13, 12, 0.95);
  color: ${BONE};
  font-size: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.8);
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
  border-left: 2px solid #df9b52;
  background: rgba(14, 13, 12, 0.82);
  backdrop-filter: blur(8px);
  max-width: min(560px, calc(100vw - 40px));
}
#${CAMP_PANEL_ROOT_ID} .igs-biome-label {
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 700;
  color: #f3d8a8;
  letter-spacing: 0.06em;
}
#${CAMP_PANEL_ROOT_ID} .igs-biome-badge {
  padding: 1px 6px;
  border: 1px solid rgba(232, 174, 88, 0.34);
  background: rgba(232, 174, 88, 0.1);
  color: #e6d7b8;
  font-size: 10.5px;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: ${FONT_SERIF};
  font-size: 13.5px;
  font-weight: 700;
  color: ${BONE};
  letter-spacing: 0.06em;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-backdrop {
  position: fixed;
  inset: 0;
  z-index: 260;
  background: rgba(6, 6, 5, 0.78);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-archive-modal {
  width: min(680px, 100%);
  max-height: min(82dvh, 660px);
  display: flex;
  flex-direction: column;
  border: 1px solid rgba(212, 170, 108, 0.44);
  border-top: 2px solid ${COPPER};
  background: linear-gradient(180deg, rgba(22, 19, 16, 0.98), rgba(12, 11, 10, 0.99));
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
  border-bottom: 1px solid ${HAIR};
  background: rgba(14, 13, 12, 0.9);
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
  border: 1px solid rgba(238, 234, 224, 0.16);
  border-left: 3px solid rgba(206, 152, 92, 0.55);
  background: rgba(24, 22, 19, 0.88);
  color: ${BONE};
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-item:hover {
  border-color: rgba(242, 190, 112, 0.72);
  border-left-color: #df8a57;
  background: rgba(42, 34, 26, 0.94);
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
  font-weight: 700;
  color: #f4ebd8;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #b7aa94;
  flex-shrink: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-story-chapter-excerpt {
  font-size: 12px;
  line-height: 1.5;
  color: #c2b8a8;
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
  border: 1px solid rgba(238, 234, 224, 0.24);
  background: rgba(14, 13, 12, 0.84);
  color: ${BONE_SUB};
  font-family: ${FONT_SERIF};
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-tab-pill:hover {
  border-color: rgba(243, 196, 116, 0.72);
  color: ${BONE};
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-tab-pill[data-active="1"] {
  border-color: rgba(243, 196, 116, 0.92);
  background: linear-gradient(135deg, rgba(164, 96, 42, 0.92), rgba(74, 42, 20, 0.94));
  color: #fff6e3;
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-expand-pill {
  border-style: dashed;
  border-color: rgba(212, 162, 86, 0.55);
  color: #e8c78a;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-clue-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f5b947;
  box-shadow: 0 0 8px rgba(245, 185, 71, 0.95);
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
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border: 1px solid rgba(212, 166, 102, 0.62);
  background: linear-gradient(180deg, rgba(44, 31, 20, 0.94), rgba(22, 16, 11, 0.94));
  color: #f3e4c9;
  font-family: ${FONT_SERIF};
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.68);
  transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign:hover {
  transform: translate(-50%, -54%) scale(1.05);
  border-color: #f5c97a;
  box-shadow: 0 8px 22px rgba(200, 128, 52, 0.45);
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-is-external="1"] {
  border-color: rgba(236, 130, 82, 0.85);
  background: linear-gradient(180deg, rgba(84, 34, 22, 0.95), rgba(36, 16, 12, 0.95));
  color: #ffe8d6;
}
#${CAMP_PANEL_ROOT_ID} .igs-zone-portal-sign[data-has-clue="1"] {
  border-color: #f5c056;
  box-shadow: 0 0 18px rgba(245, 192, 86, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-portal-arrow {
  color: #f0bc68;
  font-weight: 800;
}
#${CAMP_PANEL_ROOT_ID} .igs-portal-cue {
  color: #ffd06b;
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
  border: 0;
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
  background: rgba(255, 248, 224, 0.96);
  box-shadow: 0 0 6px rgba(255, 232, 168, 0.85), 0 0 11px rgba(255, 214, 130, 0.35);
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
  background: linear-gradient(90deg, transparent 0%, rgba(255, 246, 214, 0.92) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-sparkle-ray-v {
  width: 1.5px;
  height: 14px;
  background: linear-gradient(180deg, transparent 0%, rgba(255, 246, 214, 0.92) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-trace-pin .igs-sparkle-core {
  background: rgba(255, 234, 198, 0.94);
  box-shadow: 0 0 6px rgba(242, 186, 118, 0.78), 0 0 10px rgba(226, 134, 86, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-trace-pin .igs-sparkle-ray-h {
  background: linear-gradient(90deg, transparent 0%, rgba(255, 226, 178, 0.88) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-trace-pin .igs-sparkle-ray-v {
  background: linear-gradient(180deg, transparent 0%, rgba(255, 226, 178, 0.88) 50%, transparent 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-sparkle:hover .igs-sparkle-star {
  opacity: 1;
  transform: scale(1.28) rotate(15deg);
  filter: drop-shadow(0 0 6px rgba(255, 232, 168, 0.9));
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
  border: 0;
  background: transparent;
  color: #efe5d2;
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
  filter: drop-shadow(0 8px 10px rgba(8, 6, 4, 0.68));
  transition: filter 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node:hover .igs-hs-sprite {
  filter: drop-shadow(0 10px 14px rgba(0, 0, 0, 0.78)) brightness(1.08);
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-ripe="1"] .igs-hs-sprite {
  filter: drop-shadow(0 0 14px rgba(244, 198, 96, 0.72)) drop-shadow(0 8px 10px rgba(8, 6, 4, 0.65));
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-warn="1"] .igs-hs-sprite {
  filter: drop-shadow(0 0 12px rgba(226, 98, 76, 0.65)) drop-shadow(0 8px 10px rgba(8, 6, 4, 0.65));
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
  border: 1px solid rgba(196, 162, 102, 0.42);
  background: linear-gradient(180deg, rgba(22, 17, 12, 0.84), rgba(12, 10, 8, 0.88));
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.56);
  opacity: 0.86;
  transition: opacity 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node:hover .igs-hs-plate,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-ripe="1"] .igs-hs-plate,
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-warn="1"] .igs-hs-plate {
  opacity: 1;
  border-color: rgba(236, 192, 114, 0.82);
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-ripe="1"] .igs-hs-plate {
  border-color: #f3c464;
  background: linear-gradient(180deg, rgba(78, 56, 18, 0.94), rgba(34, 24, 10, 0.94));
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-warn="1"] .igs-hs-plate {
  border-color: rgba(226, 98, 76, 0.86);
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] {
  width: 11.4%;
  max-width: 144px;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] .igs-hs-sprite {
  mix-blend-mode: multiply;
  filter: contrast(1.08) sepia(0.18);
  opacity: 0.92;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"] .igs-hs-plate {
  margin-top: -12%;
  border: 1px dashed rgba(94, 58, 32, 0.72);
  background: rgba(235, 217, 182, 0.90);
  color: #3a2314;
  box-shadow: 0 2px 8px rgba(32, 18, 8, 0.22);
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-view-mode="desk"][data-warn="1"] .igs-hs-plate {
  border-color: rgba(166, 36, 26, 0.88);
  color: #6b1810;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-title {
  font-family: ${FONT_SERIF};
  font-size: 11px;
  font-weight: 700;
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
  background: rgba(238, 234, 224, 0.16);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-hs-bar > span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #b88a44, #e9c46a);
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-strip {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(480px, calc(100vw - 44px));
  padding: 5px 10px;
  border-left: 3px solid #e6b45c;
  background: linear-gradient(90deg, rgba(24, 19, 13, 0.92), rgba(14, 13, 12, 0.72));
  backdrop-filter: blur(8px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-strip[data-rescue-ready="1"] {
  border-left-color: #df5849;
  background: linear-gradient(90deg, rgba(52, 18, 14, 0.94), rgba(22, 12, 10, 0.78));
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-main {
  border: 0;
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
  color: #f3c474;
  font-weight: 800;
  font-size: 10.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-title {
  font-family: ${FONT_SERIF};
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-meta {
  color: #bdb3a3;
  font-size: 11px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-case-go {
  padding: 2px 8px;
  border: 1px solid rgba(243, 196, 116, 0.75);
  background: rgba(204, 86, 56, 0.32);
  color: #ffe8d6;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-avatar {
  box-shadow: 0 0 0 2px rgba(243, 196, 116, 0.92), 0 0 14px rgba(243, 196, 116, 0.52);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"][data-phase="building-use"] .igs-iso-roamer-avatar {
  box-shadow: 0 0 0 2px rgba(240, 152, 72, 0.98), 0 0 18px rgba(240, 152, 72, 0.78);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-name {
  color: #ffe9b8;
}
#${CAMP_PANEL_ROOT_ID} .igs-walk-ripple {
  position: absolute;
  width: 28px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid rgba(243, 196, 116, 0.92);
  box-shadow: 0 0 12px rgba(243, 196, 116, 0.55);
  transform: translate(-50%, -50%);
  animation: igsFxRipple 0.62s ease-out forwards;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-clues-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 4px;
  border-top: 1px dashed ${HAIR};
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-clue-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: #bfb5a5;
  line-height: 1.45;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-clue-row strong {
  color: #f0c372;
  font-size: 11.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-next-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  background: rgba(238, 234, 224, 0.05);
  border-left: 2px solid #e6b45c;
  font-size: 11px;
  color: #e4dac8;
}
#${CAMP_PANEL_ROOT_ID} .igs-quest-next-box[data-urgent="1"] {
  border-left-color: #df5849;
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
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tabs::-webkit-scrollbar {
  display: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab {
  white-space: nowrap;
  flex: 0 0 auto;
  padding: 5px 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-card {
  width: min(440px, 92%);
  padding: 16px 18px;
  border: 1px solid rgba(243, 196, 116, 0.62);
  background: rgba(16, 15, 13, 0.96);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-body {
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.65;
  color: #ebe3d5;
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-hint {
  margin-top: 9px;
  padding: 6px 9px;
  border-left: 2px solid #e6b45c;
  background: rgba(238, 234, 224, 0.05);
  font-size: 11.5px;
  color: #d4c6ae;
}
#${CAMP_PANEL_ROOT_ID} .igs-clue-modal-unlock {
  margin-top: 10px;
  padding: 7px 10px;
  border-left: 3px solid #df5849;
  background: rgba(164, 42, 32, 0.28);
  font-size: 12px;
  color: #ffe2da;
}

/* ====== V3 同行标杆级视觉重构：冰汽时代铸铁黄铜 × 极乐迪斯科案卷 × 暗黑地牢压凹槽（布局不变、零 SVG） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
  border: 1px solid rgba(204, 164, 108, 0.34);
  box-shadow:
    0 32px 84px rgba(0, 0, 0, 0.94),
    inset 0 0 0 1px rgba(255, 228, 176, 0.08),
    inset 0 1px 0 rgba(242, 202, 134, 0.24);
  background:
    linear-gradient(180deg, rgba(16, 15, 13, 0.97), rgba(10, 10, 9, 0.99)),
    url('${METAL_TEX}') center / 360px 360px repeat;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-header {
  background:
    linear-gradient(180deg, rgba(31, 27, 23, 0.96) 0%, rgba(18, 16, 14, 0.98) 100%),
    url('${METAL_TEX}') center / 320px 320px repeat;
  border-bottom: 1px solid rgba(206, 164, 104, 0.34);
  box-shadow:
    inset 0 1px 0 rgba(255, 228, 176, 0.14),
    inset 0 -2px 0 rgba(0, 0, 0, 0.65),
    0 6px 20px rgba(0, 0, 0, 0.52);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title {
  font-family: ${FONT_SERIF};
  letter-spacing: 0.1em;
  color: #f4ead6;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.78);
}

/* 冰汽时代风 24 小时黄铜机械时计 */
#${CAMP_PANEL_ROOT_ID} .igs-clock-chronometer {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 9px 2px 4px;
  border: 1px solid rgba(206, 164, 104, 0.38);
  background: linear-gradient(180deg, rgba(24, 20, 16, 0.95), rgba(12, 11, 10, 0.96));
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.75), 0 1px 0 rgba(255, 224, 168, 0.1);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-chronometer[data-running="1"] {
  border-color: rgba(240, 186, 94, 0.72);
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.7), 0 0 12px rgba(226, 152, 62, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-dial {
  position: relative;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.5px solid rgba(214, 172, 106, 0.8);
  background: conic-gradient(
    from 0deg,
    rgba(232, 172, 86, 0.52) 0deg 90deg,
    rgba(210, 222, 232, 0.38) 90deg 180deg,
    rgba(218, 108, 52, 0.56) 180deg 270deg,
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
  background: #f5cf84;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 4px rgba(245, 207, 132, 0.9);
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-dial-hand {
  position: absolute;
  left: 50%;
  top: 2px;
  width: 1.5px;
  height: 9px;
  background: #fff2cf;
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
  font-weight: 700;
  color: #d7ccb8;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-hhmm {
  font-family: ${FONT_NUM};
  font-style: normal;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #f6d58f;
  font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-clock-phase {
  font-size: 10.5px;
  color: #a99e8d;
}

/* 锻铁与古铜按钮系统：彻底淘汰惨白网页方块 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn {
  border: 1px solid rgba(206, 168, 114, 0.28);
  background: linear-gradient(180deg, rgba(36, 32, 27, 0.94) 0%, rgba(20, 18, 16, 0.96) 100%);
  color: #ece3d2;
  box-shadow: inset 0 1px 0 rgba(255, 228, 180, 0.1), 0 2px 6px rgba(0, 0, 0, 0.48);
  letter-spacing: 0.05em;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.08s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:hover:not(:disabled) {
  border-color: rgba(236, 188, 112, 0.72);
  background: linear-gradient(180deg, rgba(54, 46, 36, 0.96) 0%, rgba(28, 24, 20, 0.98) 100%);
  color: #fff6e4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:active:not(:disabled) {
  transform: translateY(1px);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"],
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-body .igs-camp-btn[data-variant="primary"] {
  border: 1px solid rgba(244, 198, 124, 0.74);
  background: linear-gradient(180deg, #b85e31 0%, #7d3618 100%);
  color: #fff6e6;
  font-weight: 700;
  box-shadow:
    inset 0 1px 0 rgba(255, 228, 178, 0.36),
    inset 0 -1px 0 rgba(48, 16, 6, 0.65),
    0 4px 14px rgba(0, 0, 0, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-header .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-op-actions .igs-camp-btn[data-variant="primary"]:hover:not(:disabled),
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-body .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  border-color: #f9d594;
  background: linear-gradient(180deg, #cf6c39 0%, #92411e 100%);
  color: #fffaf0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"] {
  border-color: rgba(218, 102, 87, 0.62);
  background: linear-gradient(180deg, rgba(114, 34, 26, 0.92), rgba(62, 18, 15, 0.95));
  color: #ffe3dc;
}

/* 顶栏铭牌页签 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab {
  font-family: ${FONT_SERIF};
  letter-spacing: 0.08em;
  border-bottom: 2px solid transparent;
  color: #a99f8f;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] {
  color: #f9ebd0;
  border-bottom-color: #df9a4f;
  background: linear-gradient(180deg, rgba(206, 126, 58, 0.14), rgba(206, 126, 58, 0.03));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-switch {
  border: 1px solid rgba(206, 164, 104, 0.38);
  background: rgba(12, 11, 10, 0.88);
  padding: 2px;
  gap: 2px;
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill {
  font-family: ${FONT_SERIF};
  letter-spacing: 0.07em;
  color: #b5ab9a;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mode-pill[data-active="1"] {
  background: linear-gradient(180deg, #b56534, #7c3d1b);
  color: #fff6e5;
  box-shadow: inset 0 1px 0 rgba(255, 224, 168, 0.34);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend {
  border: 1px solid rgba(206, 164, 104, 0.28);
  background: linear-gradient(90deg, rgba(18, 16, 14, 0.94), rgba(14, 13, 12, 0.82));
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 224, 172, 0.1);
}

/* 右侧战地手札抽屉与压凹铁木卡片 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane {
  border: 1px solid rgba(206, 164, 104, 0.34);
  border-left: 2px solid rgba(212, 154, 82, 0.62);
  background:
    linear-gradient(180deg, rgba(22, 19, 16, 0.97) 0%, rgba(13, 12, 11, 0.98) 100%),
    url('${METAL_TEX}') center / 340px 340px repeat;
  box-shadow:
    -20px 0 56px rgba(0, 0, 0, 0.88),
    inset 1px 0 0 rgba(255, 226, 174, 0.14);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-bar {
  background: linear-gradient(180deg, rgba(32, 27, 22, 0.96), rgba(18, 16, 14, 0.98));
  border-bottom: 1px solid rgba(206, 164, 104, 0.28);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab {
  font-family: ${FONT_SERIF};
  border: 1px solid transparent;
  color: #a89d8c;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-drawer-tab[data-active="1"] {
  border-color: rgba(218, 162, 92, 0.56);
  background: linear-gradient(180deg, rgba(168, 92, 42, 0.32), rgba(74, 40, 18, 0.24));
  color: #fae9c8;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-title {
  font-family: ${FONT_SERIF};
  font-size: 12.5px;
  letter-spacing: 0.08em;
  color: #e6cfa2;
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card,
#${CAMP_PANEL_ROOT_ID} .igs-camp-report-card {
  border: 1px solid rgba(206, 168, 114, 0.22);
  border-left: 3px solid rgba(204, 124, 62, 0.72);
  background: linear-gradient(180deg, rgba(25, 22, 19, 0.92), rgba(15, 14, 12, 0.94));
  box-shadow: inset 0 1px 0 rgba(255, 226, 176, 0.07), 0 4px 12px rgba(0, 0, 0, 0.42);
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="advantage"] {
  border-left-color: #7eb88c;
  background: linear-gradient(180deg, rgba(22, 34, 26, 0.92), rgba(14, 22, 17, 0.94));
}
#${CAMP_PANEL_ROOT_ID} .igs-threat-card[data-adv="disadvantage"] {
  border-left-color: #d65b4c;
  background: linear-gradient(180deg, rgba(44, 19, 16, 0.92), rgba(24, 12, 11, 0.94));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-banner {
  border: 1px solid rgba(206, 164, 104, 0.28);
  background: linear-gradient(135deg, rgba(34, 28, 22, 0.92), rgba(16, 14, 12, 0.95));
  box-shadow: inset 0 1px 0 rgba(255, 226, 174, 0.1);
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
  padding: 7px 10px;
  border: 1px solid rgba(206, 164, 104, 0.28);
  background: linear-gradient(90deg, rgba(32, 27, 21, 0.94), rgba(18, 16, 14, 0.92));
  color: #f0e5d2;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.14s ease, background 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-card:hover {
  border-color: rgba(244, 198, 120, 0.78);
  background: linear-gradient(90deg, rgba(50, 39, 27, 0.96), rgba(24, 20, 16, 0.95));
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1.5px solid rgba(226, 180, 108, 0.76);
  overflow: hidden;
  background: #1a1714;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.65);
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
  font-weight: 700;
  color: #e6caa0;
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
  color: #f6ebd8;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-meta span {
  font-size: 10.5px;
  color: #a99e8d;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-talk {
  font-size: 11px;
  font-weight: 700;
  color: #e4b46b;
}
#${CAMP_PANEL_ROOT_ID} .igs-oil-crew-empty {
  padding: 9px 11px;
  border: 1px dashed rgba(206, 168, 114, 0.22);
  background: rgba(14, 13, 12, 0.62);
  font-size: 11.5px;
  color: #938a7c;
  text-align: center;
}

/* 底栏铸铁物理分栏与压凹资源槽 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud {
  background:
    linear-gradient(180deg, rgba(22, 19, 16, 0.98) 0%, rgba(11, 10, 9, 0.99) 100%),
    url('${METAL_TEX}') center / 340px 340px repeat;
  border-top: 1px solid rgba(206, 164, 104, 0.36);
  box-shadow:
    inset 0 1px 0 rgba(255, 228, 176, 0.14),
    0 -8px 26px rgba(0, 0, 0, 0.68);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-metrics {
  padding-right: 8px;
  border-right: 1px solid rgba(206, 164, 104, 0.24);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip {
  padding: 3px 6px;
  border: 1px solid rgba(206, 168, 114, 0.18);
  background: linear-gradient(180deg, rgba(10, 9, 8, 0.82), rgba(20, 18, 15, 0.72));
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn {
  border: 1px solid rgba(206, 164, 104, 0.34);
  background: linear-gradient(180deg, rgba(35, 30, 24, 0.95), rgba(18, 16, 14, 0.97));
  color: #ede2ce;
  font-family: ${FONT_SERIF};
  letter-spacing: 0.06em;
  box-shadow: inset 0 1px 0 rgba(255, 226, 174, 0.12), 0 2px 6px rgba(0, 0, 0, 0.52);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn:hover,
#${CAMP_PANEL_ROOT_ID} .igs-camp-dock-btn[data-active="1"] {
  border-color: rgba(242, 192, 112, 0.82);
  background: linear-gradient(180deg, rgba(128, 68, 30, 0.86), rgba(56, 30, 14, 0.94));
  color: #fff5e3;
}

#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-plate-pos="top"] {
  flex-direction: column-reverse;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-plate-pos="top"] .igs-hs-plate {
  margin-top: 0;
  margin-bottom: -14%;
}
#${CAMP_PANEL_ROOT_ID} .igs-homestead-node[data-hs-kind="bed"][data-stage="seed"] .igs-hs-sprite {
  filter: sepia(0.36) saturate(0.62) brightness(0.88) drop-shadow(0 6px 8px rgba(8, 6, 4, 0.62));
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
  color: #bfb5a4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-label {
  flex: none;
  color: #a99f8e;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-vital-bar {
  flex: 1;
  height: 4px;
  background: rgba(238, 234, 224, 0.14);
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
  color: #dfd6c6;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip[data-camp-metric="lead-vitals"][data-tone="bad"] {
  border-color: rgba(226, 98, 76, 0.72);
  color: #ffb2a4;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip[data-camp-metric="lead-vitals"][data-tone="accent"] {
  border-color: rgba(234, 178, 86, 0.56);
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-backdrop {
  z-index: 950;
  background: rgba(8, 5, 5, 0.86);
  backdrop-filter: blur(6px);
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-modal {
  max-width: 480px;
  border: 1px solid rgba(214, 82, 62, 0.7);
  background: linear-gradient(180deg, rgba(28, 13, 12, 0.98), rgba(12, 10, 10, 0.99));
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-head {
  padding: 20px 22px 12px;
  border-bottom: 1px solid rgba(214, 82, 62, 0.28);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-head h2 {
  margin: 0;
  font-family: ${FONT_SERIF};
  font-size: 20px;
  letter-spacing: 0.12em;
  color: #f6e4dc;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-sub {
  font-size: 12px;
  color: #c5aba0;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-body {
  padding: 16px 22px 20px;
  color: #e4d8cf;
  font-size: 13px;
  line-height: 1.7;
}
#${CAMP_PANEL_ROOT_ID} .igs-gameover-body p {
  margin: 0 0 12px;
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
  aspect-ratio: 16 / 8;
  overflow: hidden;
  background: radial-gradient(circle at 50% 35%, rgba(56, 66, 82, 0.36), rgba(13, 16, 22, 0.94));
  display: flex;
  align-items: center;
  justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-emotion-art-slot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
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
@keyframes igsSparkleTwinkle {
  0%, 100% { opacity: 0.14; transform: scale(0.58) rotate(0deg); }
  22% { opacity: 0.86; transform: scale(1.02) rotate(0deg); }
  38% { opacity: 0.24; transform: scale(0.72) rotate(12deg); }
  58% { opacity: 0.94; transform: scale(1.08) rotate(0deg); }
  76% { opacity: 0.18; transform: scale(0.62) rotate(-8deg); }
}
@keyframes igsRoamerWalk { 0%, 100% { transform: translateY(0) rotate(-2deg); } 50% { transform: translateY(-3px) rotate(2deg); } }

/* ====== 响应式 ====== */
@media (max-width: 1080px) {
  #${CAMP_PANEL_ROOT_ID} .igs-camp-header { display: flex; flex-wrap: wrap; justify-content: space-between; padding: 6px 14px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-tabs { height: 38px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-warroom { grid-template-columns: 1fr; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-hall { grid-template-columns: 1fr; overflow-y: auto; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-op-stage { min-height: 360px; border-right: 0; border-bottom: 1px solid ${HAIR_MID}; }
}
@media (max-width: 820px) {
  #${CAMP_PANEL_ROOT_ID} { padding: 0; align-items: stretch; justify-content: flex-start; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell { width: 100%; height: 100dvh; max-height: 100dvh; border: 0; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane { width: min(356px, calc(100vw - 20px)); top: 10px; right: 10px; bottom: 10px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-body[data-drawer-open="1"] .igs-iso-exp-hud { right: 12px; }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud { right: 12px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-band { right: 12px; }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-model-stage { width: 78px; height: 64px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-stage { width: 88px; height: 72px; }
}
`.trim();
