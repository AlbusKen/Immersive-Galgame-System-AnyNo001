// 营地面板样式：复用 IGS 废土锈铁（wasteland-rust）视觉语言 + 2.5D 等距建筑模型 + 纯 CSS 运转动画 + 派驻头像悬挂 + 闲逛角色 + 点击打招呼/多人互动弹窗（全程零 SVG）。

import { WASTELAND_HAZARD, wastelandRust, wastelandStripes } from '../igs-ui/dialog-theme-wasteland.js';

export const CAMP_PANEL_STYLE_ID = 'igs-survival-camp-panel-style';
export const CAMP_PANEL_ROOT_ID = 'igs-survival-camp-panel';
export const CAMP_LAUNCHER_ID = 'igs-survival-camp-launcher';

const SOOT = '#161411';
const PANEL_BG = '#221f1a';
const CARD_BG = '#2b2721';
const CARD_HOVER = '#353028';
const BORDER = '#4a4236';
const INK = '#ece3cf';
const MUTED = '#b5a88f';
const GOOD = '#67d387';
const WARN = '#e3ae2f';
const BAD = '#df6a54';

export const CAMP_PANEL_CSS = `
/* 营地悬浮快捷入口（位于探索状态胶囊正上方，绝不被探索 busy 阻断） */
#${CAMP_LAUNCHER_ID} {
  position: fixed;
  right: 14px;
  bottom: 124px;
  z-index: 2147482900;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 11px;
  border: 1px solid rgba(186, 134, 62, 0.56);
  border-radius: 3px;
  background: linear-gradient(180deg, rgba(59, 55, 47, 0.96), rgba(34, 31, 26, 0.97));
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 232, 194, 0.1);
  color: ${INK};
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  user-select: none;
}
#${CAMP_LAUNCHER_ID}:hover {
  border-color: ${WASTELAND_HAZARD};
  color: #ffe2a6;
}
#${CAMP_LAUNCHER_ID} .igs-camp-launcher-badge {
  padding: 1px 5px;
  border: 1px solid rgba(227, 174, 47, 0.45);
  border-radius: 2px;
  background: rgba(20, 18, 15, 0.72);
  color: ${WASTELAND_HAZARD};
  font-size: 10.5px;
}
#${CAMP_LAUNCHER_ID} .igs-camp-hud-art {
  width: 18px;
  height: 18px;
  border-radius: 2px;
  object-fit: contain;
  border: 1px solid rgba(227, 174, 47, 0.35);
  background: #171512;
}
@media (max-width: 640px) {
  #${CAMP_LAUNCHER_ID} {
    right: 10px;
    bottom: 108px;
    padding: 5px 9px;
    font-size: 11.5px;
  }
}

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
  background: rgba(11, 10, 8, 0.8);
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: ${INK};
}
#${CAMP_PANEL_ROOT_ID}[data-open="1"] {
  display: flex;
}
#${CAMP_PANEL_ROOT_ID} * {
  box-sizing: border-box;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-art-img {
  display: block;
  object-fit: cover;
  flex: 0 0 auto;
  user-select: none;
  -webkit-user-drag: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud-art {
  width: 19px;
  height: 19px;
  border-radius: 2px;
  border: 1px solid rgba(214, 198, 160, 0.22);
  background: #191713;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-mini-art {
  width: 16px;
  height: 16px;
  border-radius: 2px;
  border: 1px solid rgba(214, 198, 160, 0.2);
  background: #191713;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-head-art {
  width: 26px;
  height: 26px;
  border-radius: 2px;
  border: 1px solid rgba(227, 174, 47, 0.35);
  background: radial-gradient(circle at 50% 60%, #2d261d, #171512);
  object-fit: contain;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-card-art {
  width: 66px;
  height: 66px;
  border-radius: 3px;
  border: 1.5px solid #14120f;
  box-shadow: inset 0 0 0 1px rgba(255, 232, 190, 0.12), 0 2px 6px rgba(0, 0, 0, 0.45);
  background: radial-gradient(circle at 50% 68%, #342c22 0%, #171410 78%);
  object-fit: contain;
  padding: 2px;
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
  position: relative;
  width: min(1240px, 100%);
  height: min(800px, calc(100vh - 24px));
  display: flex;
  flex-direction: column;
  border: 2px solid ${SOOT};
  border-radius: 3px;
  background:
    radial-gradient(ellipse 32% 45% at 100% 100%, ${wastelandRust('.3')}, transparent 70%),
    radial-gradient(ellipse 22% 38% at 0% 0%, ${wastelandRust('.22')}, transparent 70%),
    linear-gradient(180deg, #302c25 0%, ${PANEL_BG} 36%, #1a1814 100%);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 236, 200, 0.08);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-shell::before {
  content: "";
  position: absolute;
  inset: 4px;
  border: 1px dashed rgba(214, 190, 150, 0.13);
  border-radius: 2px;
  pointer-events: none;
  z-index: 3;
}

/* 顶部标题 + 时钟 + 核心状态 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 9px 14px;
  border-bottom: 1px solid ${BORDER};
  background: rgba(18, 16, 13, 0.78);
  position: relative;
  z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title-row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex-wrap: wrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hazard-bar {
  width: 18px;
  height: 10px;
  background: ${wastelandStripes(4)};
  flex: 0 0 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: ${INK};
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-clock-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid rgba(227, 174, 47, 0.45);
  border-radius: 2px;
  background: rgba(227, 174, 47, 0.1);
  color: ${WASTELAND_HAZARD};
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-explore-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border: 1px solid rgba(103, 211, 135, 0.45);
  border-radius: 2px;
  background: rgba(103, 211, 135, 0.1);
  color: ${GOOD};
  font-size: 11px;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex: 0 0 auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-explore-tag[data-busy="1"] {
  border-color: rgba(227, 174, 47, 0.65);
  background: rgba(227, 174, 47, 0.12);
  color: ${WARN};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

/* HUD 指标 + 资源带 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-hud {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 7px 12px;
  padding: 7px 14px;
  border-bottom: 1px solid ${BORDER};
  background: rgba(26, 23, 19, 0.88);
  position: relative;
  z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-metrics,
#${CAMP_PANEL_ROOT_ID} .igs-camp-resources {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px 3px 5px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: ${CARD_BG};
  font-size: 12px;
  line-height: 1.2;
  color: ${INK};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-label {
  color: ${MUTED};
  font-size: 11px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-val {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta {
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: ${MUTED};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta[data-sign="pos"] { color: ${GOOD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-chip .igs-chip-delta[data-sign="neg"] { color: ${BAD}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-bar {
  display: inline-block;
  width: 48px;
  height: 6px;
  background: #14120f;
  border: 1px solid ${SOOT};
  overflow: hidden;
  vertical-align: middle;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-fill {
  display: block;
  height: 100%;
  background: ${GOOD};
  transition: width 0.2s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-fill[data-tier="warn"] { background: ${WARN}; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-morale-fill[data-tier="bad"] { background: ${BAD}; }

/* 主体双栏（左宽 2.5D 等距沙盘 + 右侧详情） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(340px, 0.72fr);
  position: relative;
  z-index: 2;
  overflow: hidden;
}

/* 左侧 2.5D 等距基地地形沙盘容器 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-pane {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 10px 12px 12px;
  border-right: 1px solid ${BORDER};
  background: radial-gradient(circle at 50% 45%, #241d17 0%, #110f0d 80%);
  position: relative;
  min-height: 0;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend {
  position: absolute;
  left: 12px;
  top: 10px;
  right: 12px;
  z-index: 120;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 4px 10px;
  border: 1px solid rgba(74, 66, 54, 0.72);
  border-radius: 2px;
  background: rgba(16, 14, 11, 0.8);
  font-size: 11px;
  color: ${MUTED};
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage.igs-camp-iso-stage {
  position: relative;
  width: 100%;
  max-width: 820px;
  aspect-ratio: 16 / 9;
  max-height: calc(100% - 20px);
  border-radius: 6px;
  border: 1.5px solid rgba(86, 74, 58, 0.72);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72), inset 0 0 42px rgba(0, 0, 0, 0.55);
  overflow: hidden;
  background: #13110e;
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
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-time-phase="morning"] .igs-camp-terrain-bg {
  filter: brightness(0.98) contrast(1.03) saturate(1.02);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-time-phase="noon"] .igs-camp-terrain-bg {
  filter: brightness(1.06) contrast(1.05) saturate(1.06);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-time-phase="dusk"] .igs-camp-terrain-bg {
  filter: brightness(0.9) contrast(1.08) sepia(0.14) saturate(1.12);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-time-phase="night"] .igs-camp-terrain-bg {
  filter: brightness(0.62) contrast(1.12) hue-rotate(-14deg) saturate(0.85);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-atmosphere {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  background: radial-gradient(ellipse 75% 70% at 50% 48%, transparent 55%, rgba(10, 8, 6, 0.52) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-iso-stage[data-time-phase="night"] .igs-iso-atmosphere {
  background:
    radial-gradient(circle 28% at 50% 46%, rgba(255, 168, 72, 0.16), transparent 72%),
    radial-gradient(ellipse 78% 75% at 50% 48%, rgba(12, 20, 40, 0.25) 40%, rgba(6, 10, 20, 0.65) 100%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-band {
  position: absolute;
  right: 10px;
  bottom: 8px;
  z-index: 5;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-tag {
  padding: 2px 8px;
  border: 1px solid rgba(227, 174, 47, 0.45);
  border-radius: 2px;
  background: rgba(18, 16, 13, 0.85);
  color: #d6b877;
  font-size: 10px;
  letter-spacing: 0.06em;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-buildings-layer,
#${CAMP_PANEL_ROOT_ID} .igs-iso-roaming-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

/* 2.5D 等距地块锚点（包含 3D 建筑 + 上方派驻角色挂牌） */
#${CAMP_PANEL_ROOT_ID} .igs-iso-lot-anchor {
  position: absolute;
  transform: translate(-50%, -56%);
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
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
  color: ${INK};
  cursor: pointer;
  text-align: center;
  transition: transform 0.18s ease, filter 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover {
  transform: translateY(-3px) scale(1.035);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-plate {
  border-color: ${WASTELAND_HAZARD};
  box-shadow: 0 0 0 1.5px rgba(227, 174, 47, 0.6), 0 5px 14px rgba(0, 0, 0, 0.8);
  background: rgba(42, 32, 20, 0.94);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-model-img {
  filter: drop-shadow(0 0 10px rgba(227, 174, 47, 0.65)) drop-shadow(0 8px 10px rgba(0, 0, 0, 0.62));
}

#${CAMP_PANEL_ROOT_ID} .igs-iso-model-stage {
  position: relative;
  width: 112px;
  height: 92px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-stage {
  width: 126px;
  height: 102px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-empty="1"] .igs-iso-model-stage {
  width: 96px;
  height: 54px;
  align-items: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-ground-shadow {
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 78%;
  height: 24%;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.62) 0%, rgba(0, 0, 0, 0.18) 58%, transparent 78%);
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-empty="1"] .igs-iso-ground-shadow {
  display: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-model-img {
  position: relative;
  z-index: 2;
  width: auto;
  height: 100%;
  max-width: 124px;
  object-fit: contain;
  filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.56));
  transition: transform 0.2s ease, filter 0.2s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-img {
  max-width: 138px;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-model-img.igs-iso-locked-img {
  height: 82%;
  opacity: 0.88;
  filter: saturate(0.75) drop-shadow(0 4px 6px rgba(0, 0, 0, 0.55));
}

/* 空地等距菱形底座指示器 */
#${CAMP_PANEL_ROOT_ID} .igs-iso-empty-pad {
  width: 68px;
  height: 36px;
  border: 1.5px dashed rgba(227, 174, 47, 0.55);
  border-radius: 8px;
  background: radial-gradient(ellipse at center, rgba(227, 174, 47, 0.16), rgba(18, 15, 11, 0.28));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform: perspective(180px) rotateX(48deg) rotateZ(45deg);
  transition: border-color 0.18s ease, background 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover .igs-iso-empty-pad,
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] .igs-iso-empty-pad {
  border-color: ${WASTELAND_HAZARD};
  background: radial-gradient(ellipse at center, rgba(227, 174, 47, 0.34), rgba(227, 174, 47, 0.08));
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-empty-plus {
  transform: rotateZ(-45deg);
  color: ${WASTELAND_HAZARD};
  font-size: 16px;
  font-weight: 800;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
}

/* 建筑底座铭牌 */
#${CAMP_PANEL_ROOT_ID} .igs-iso-plate {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  min-width: 72px;
  max-width: 112px;
  padding: 2px 7px 3px;
  border: 1px solid rgba(92, 80, 64, 0.85);
  border-radius: 3px;
  background: rgba(20, 17, 13, 0.86);
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.7);
  margin-top: -4px;
  position: relative;
  z-index: 4;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-lv-badge {
  position: absolute;
  right: 4px;
  bottom: 8px;
  z-index: 6;
  padding: 0 5px;
  border-radius: 2px;
  background: rgba(16, 14, 11, 0.92);
  border: 1px solid rgba(227, 174, 47, 0.65);
  color: ${WASTELAND_HAZARD};
  font-size: 9.5px;
  font-weight: 800;
  line-height: 1.35;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-lv-badge[data-lv="2"] {
  background: linear-gradient(180deg, #6b3c14, #2b1808);
  border-color: #ffd778;
  color: #fff3c7;
  box-shadow: 0 0 8px rgba(255, 200, 82, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon {
  position: absolute;
  right: 6px;
  bottom: 8px;
  z-index: 6;
  width: 20px;
  height: 20px;
  border-radius: 2px;
  overflow: hidden;
  border: 1px solid rgba(227, 174, 47, 0.78);
  background: #161411;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon img {
  width: 100%;
  height: 100%;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-name {
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.15;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-meta {
  font-size: 9px;
  color: ${MUTED};
  line-height: 1.1;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-running="1"] .igs-lot-meta {
  color: #96e4ac;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress {
  width: 100%;
  height: 4px;
  margin-top: 2px;
  background: #14120f;
  border: 1px solid ${SOOT};
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress-bar {
  height: 100%;
  background: ${WASTELAND_HAZARD};
}

/* ====== 纯 CSS 建筑运行动画（0 SVG） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-fx {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  overflow: visible;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-fire-glow {
  position: absolute;
  left: 50%;
  bottom: 24%;
  width: 44px;
  height: 30px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 178, 66, 0.65) 0%, rgba(255, 102, 24, 0.28) 52%, transparent 75%);
  animation: igsFxFlicker 1.2s ease-in-out infinite alternate;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember {
  position: absolute;
  bottom: 34%;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #ffd166;
  box-shadow: 0 0 6px #ff7b24;
  animation: igsFxEmberRise 1.9s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e1 { left: 46%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e2 { left: 53%; animation-delay: 0.62s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-ember.e3 { left: 49%; animation-delay: 1.24s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-smoke {
  position: absolute;
  bottom: 58%;
  left: 52%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(220, 215, 206, 0.45), transparent 72%);
  animation: igsFxSmokeRise 2.8s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-smoke.sm2 { left: 58%; animation-delay: 1.4s; }

#${CAMP_PANEL_ROOT_ID} .igs-fx-water-shimmer {
  position: absolute;
  left: 50%;
  bottom: 28%;
  width: 34px;
  height: 14px;
  transform: translateX(-50%);
  border-radius: 50%;
  border: 1.5px solid rgba(110, 212, 255, 0.72);
  box-shadow: 0 0 10px rgba(90, 200, 255, 0.48);
  animation: igsFxRipple 2.2s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop {
  position: absolute;
  top: 26%;
  width: 4px;
  height: 6px;
  border-radius: 50%;
  background: #8ee3ff;
  animation: igsFxDropFall 1.7s ease-in infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop.d1 { left: 47%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-drop.d2 { left: 54%; animation-delay: 0.85s; }

#${CAMP_PANEL_ROOT_ID} .igs-fx-sun-aura {
  position: absolute;
  left: 50%;
  bottom: 24%;
  width: 58px;
  height: 28px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(145, 232, 125, 0.34), rgba(255, 224, 128, 0.16) 55%, transparent 78%);
  animation: igsFxFlicker 2.4s ease-in-out infinite alternate;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf {
  position: absolute;
  bottom: 34%;
  width: 5px;
  height: 5px;
  border-radius: 2px 50%;
  background: #88e684;
  box-shadow: 0 0 5px rgba(130, 240, 120, 0.65);
  animation: igsFxEmberRise 2.6s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l1 { left: 38%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l2 { left: 52%; animation-delay: 0.9s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-leaf.l3 { left: 63%; animation-delay: 1.7s; }

#${CAMP_PANEL_ROOT_ID} .igs-fx-forge-glow {
  position: absolute;
  left: 48%;
  bottom: 26%;
  width: 38px;
  height: 22px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 166, 62, 0.6), transparent 72%);
  animation: igsFxFlicker 0.9s ease-in-out infinite alternate;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark {
  position: absolute;
  bottom: 34%;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #ffe17a;
  box-shadow: 0 0 6px #ff9124;
  animation: igsFxSparkPop 1.3s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark.s1 { left: 44%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-spark.s2 { left: 58%; animation-delay: 0.65s; }

#${CAMP_PANEL_ROOT_ID} .igs-fx-searchlight {
  position: absolute;
  left: 50%;
  top: 22%;
  width: 78px;
  height: 24px;
  transform-origin: 0% 50%;
  background: linear-gradient(90deg, rgba(255, 224, 130, 0.62), rgba(255, 210, 110, 0.04));
  clip-path: polygon(0 42%, 100% 0, 100% 100%, 0 58%);
  animation: igsFxSearchSweep 3.8s ease-in-out infinite alternate;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-beacon {
  position: absolute;
  left: 52%;
  top: 18%;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ffcf56;
  box-shadow: 0 0 10px 3px rgba(255, 200, 74, 0.72);
  animation: igsFxBeaconPulse 1.6s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-med-pulse {
  position: absolute;
  left: 50%;
  top: 38%;
  width: 24px;
  height: 24px;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  border: 2px solid rgba(114, 232, 166, 0.75);
  box-shadow: 0 0 10px rgba(103, 211, 135, 0.55);
  animation: igsFxRipple 2.4s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-lantern-glow {
  position: absolute;
  left: 44%;
  bottom: 36%;
  width: 28px;
  height: 28px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 198, 92, 0.65) 0%, rgba(255, 146, 42, 0.16) 56%, transparent 78%);
  animation: igsFxFlicker 1.8s ease-in-out infinite alternate;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust {
  position: absolute;
  bottom: 22%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(214, 190, 148, 0.55), transparent 72%);
  animation: igsFxSmokeRise 1.6s ease-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust.d1 { left: 38%; animation-delay: 0s; }
#${CAMP_PANEL_ROOT_ID} .igs-fx-dust.d2 { left: 60%; animation-delay: 0.75s; }

/* ====== 建筑物中央派驻角色头像 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-rail {
  position: absolute;
  left: 50%;
  top: 40%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  z-index: 16;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-pin {
  pointer-events: auto;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  transition: transform 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-worker-pin:hover {
  transform: scale(1.1);
  z-index: 20;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-medallion {
  position: relative;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 2px solid ${WASTELAND_HAZARD};
  background: radial-gradient(circle at 50% 30%, #3b3126, #14110e);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.82), 0 0 8px rgba(227, 174, 47, 0.35);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 14%;
  display: block;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-avatar-fallback {
  font-size: 13px;
  font-weight: 800;
  color: #ffe7b2;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-dot {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: ${GOOD};
  border: 1.5px solid #14110e;
  box-shadow: 0 0 5px ${GOOD};
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-dot[data-build="1"] {
  background: ${WARN};
  box-shadow: 0 0 5px ${WARN};
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-pin-name {
  padding: 0 5px;
  border-radius: 2px;
  background: rgba(16, 14, 11, 0.9);
  border: 1px solid rgba(227, 174, 47, 0.55);
  color: #ffebc0;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
}

/* ====== 营地闲逛幸存者小人 + 微气泡 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer {
  position: absolute;
  transform: translate(-50%, -78%);
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  transition: left 0.24s linear, top 0.24s linear;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer:hover {
  z-index: 105 !important;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer:hover .igs-iso-roamer-avatar {
  border-color: #ffe08a;
  transform: scale(1.12);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-bubble {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%) scale(0.92);
  padding: 2px 7px;
  border-radius: 8px;
  border: 1px solid rgba(227, 174, 47, 0.65);
  background: rgba(20, 17, 13, 0.94);
  color: #f6ead1;
  font-size: 10px;
  line-height: 1.35;
  white-space: nowrap;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.65);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease, transform 0.22s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-bubble[data-show="1"] {
  opacity: 1;
  transform: translateX(-50%) scale(1);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-body {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-state="walking"] .igs-iso-roamer-body {
  animation: igsRoamerWalk 0.55s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-state="chatting"] .igs-iso-roamer-body {
  animation: igsPinBob 1.3s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 2px solid #7dd3a0;
  background: radial-gradient(circle at 50% 30%, #3a3228, #15120f);
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.72);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.16s ease, border-color 0.16s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-avatar {
  border-color: ${WASTELAND_HAZARD};
  box-shadow: 0 0 9px rgba(227, 174, 47, 0.5), 0 3px 8px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-shadow {
  width: 24px;
  height: 7px;
  margin-top: -3px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.62), transparent 75%);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-name {
  padding: 0 5px;
  border-radius: 2px;
  background: rgba(15, 13, 10, 0.88);
  border: 1px solid rgba(125, 211, 160, 0.45);
  color: #e9f6ec;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-is-lead="1"] .igs-iso-roamer-name {
  border-color: rgba(227, 174, 47, 0.6);
  color: #ffe8b0;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="rally"] .igs-iso-roamer-avatar {
  border-color: ${WASTELAND_HAZARD};
  box-shadow: 0 0 14px rgba(227, 174, 47, 0.85), 0 3px 8px rgba(0, 0, 0, 0.72);
  transform: scale(1.1);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="depart"] {
  transition: left 0.24s linear, top 0.24s linear, opacity 1.15s ease-in;
  opacity: 0.12;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="return"] .igs-iso-roamer-avatar {
  border-color: ${GOOD};
  box-shadow: 0 0 12px rgba(103, 211, 135, 0.75);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-roamer[data-phase="event-handle"] .igs-iso-roamer-avatar {
  border-color: ${WASTELAND_HAZARD};
  box-shadow: 0 0 14px rgba(227, 174, 47, 0.88), 0 3px 8px rgba(0, 0, 0, 0.72);
  transform: scale(1.08);
}

/* ====== 地图探险浮条（探险中 / 小队需要指挥） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-hud {
  position: absolute;
  top: 10px;
  right: 12px;
  z-index: 95;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px;
  border: 1px solid rgba(227, 174, 47, 0.52);
  border-radius: 3px;
  background: rgba(18, 16, 13, 0.9);
  color: #f0e3c6;
  font-size: 11.5px;
  font-weight: 700;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.55);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${WASTELAND_HAZARD};
  box-shadow: 0 0 8px ${WASTELAND_HAZARD};
  animation: igsFxBeaconPulse 1.4s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-dot[data-delegated="1"] {
  background: #67d387;
  box-shadow: 0 0 8px #67d387;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-mini-bar {
  width: 48px;
  height: 5px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.14);
  overflow: hidden;
  display: inline-block;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-mini-bar > span {
  display: block;
  height: 100%;
  background: #67d387;
  transition: width 0.35s linear;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 13px;
  border: 1.5px solid #ffd56b;
  border-radius: 3px;
  background: linear-gradient(90deg, rgba(168, 86, 26, 0.95), rgba(124, 58, 18, 0.95));
  color: #fff6dc;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 0 18px rgba(227, 174, 47, 0.55), 0 6px 16px rgba(0, 0, 0, 0.65);
  animation: igsCmdGlow 1.7s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-cmd-btn:hover {
  filter: brightness(1.12);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-exp-pulse {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #ffe690;
  box-shadow: 0 0 10px #ffe690;
}
@keyframes igsCmdGlow {
  0%, 100% { box-shadow: 0 0 10px rgba(227, 174, 47, 0.42), 0 6px 16px rgba(0, 0, 0, 0.65); }
  50% { box-shadow: 0 0 22px rgba(255, 212, 92, 0.82), 0 6px 16px rgba(0, 0, 0, 0.65); }
}

/* ====== 2.5D 地图特殊事件气泡（紧急 / NPC来访 / 奇遇） ====== */
#${CAMP_PANEL_ROOT_ID} .igs-iso-events-layer {
  position: absolute;
  inset: 0;
  z-index: 120;
  pointer-events: none;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble {
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -100%);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px 4px 7px;
  border-radius: 14px;
  border: 1.5px solid #ffd56b;
  background: rgba(24, 19, 13, 0.95);
  color: #fff3d2;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 0 14px rgba(227, 174, 47, 0.55), 0 5px 14px rgba(0, 0, 0, 0.72);
  animation: igsPinBob 1.9s ease-in-out infinite;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble:hover {
  transform: translate(-50%, -108%) scale(1.06);
  z-index: 140;
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-event-kind="urgent"] {
  border-color: #ff7c66;
  background: rgba(74, 20, 16, 0.96);
  color: #ffe3dc;
  box-shadow: 0 0 16px rgba(240, 96, 72, 0.7), 0 5px 14px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-bubble[data-event-kind="anomaly"] {
  border-color: #72e0ff;
  background: rgba(16, 36, 44, 0.96);
  color: #def8ff;
  box-shadow: 0 0 15px rgba(96, 214, 255, 0.6), 0 5px 14px rgba(0, 0, 0, 0.72);
}
#${CAMP_PANEL_ROOT_ID} .igs-iso-event-dot {
  font-size: 11px;
  line-height: 1;
}

/* ====== 探索选人编组条 & 特殊事件卡片 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 4px 5px;
  border: 1px solid ${BORDER};
  border-radius: 16px;
  background: #221f1a;
  color: ${MUTED};
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip[data-selected="1"] {
  border-color: ${WASTELAND_HAZARD};
  background: rgba(164, 96, 32, 0.36);
  color: #fff2ce;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-squad-chip img {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  object-position: 50% 15%;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-event-modal {
  width: min(440px, 100%);
  border: 2px solid ${WASTELAND_HAZARD};
  border-radius: 4px;
  background: linear-gradient(180deg, #2d2720 0%, #1b1814 100%);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.85);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

@keyframes igsFxFlicker {
  0% { opacity: 0.65; transform: translateX(-50%) scale(0.92); }
  100% { opacity: 1; transform: translateX(-50%) scale(1.1); }
}
@keyframes igsFxEmberRise {
  0% { opacity: 0; transform: translateY(0) scale(0.7); }
  25% { opacity: 1; }
  100% { opacity: 0; transform: translateY(-30px) translateX(5px) scale(0.4); }
}
@keyframes igsFxSmokeRise {
  0% { opacity: 0; transform: translate(-50%, 0) scale(0.6); }
  30% { opacity: 0.55; }
  100% { opacity: 0; transform: translate(-35%, -34px) scale(1.85); }
}
@keyframes igsFxRipple {
  0% { opacity: 0.88; transform: translate(-50%, -50%) scale(0.6); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1.55); }
}
@keyframes igsFxDropFall {
  0% { opacity: 0; transform: translateY(0); }
  25% { opacity: 0.9; }
  100% { opacity: 0; transform: translateY(20px); }
}
@keyframes igsFxSparkPop {
  0% { opacity: 0; transform: translate(0, 0) scale(0.5); }
  30% { opacity: 1; transform: translate(5px, -10px) scale(1); }
  100% { opacity: 0; transform: translate(11px, -22px) scale(0.3); }
}
@keyframes igsFxSearchSweep {
  0% { transform: rotate(-32deg); opacity: 0.45; }
  50% { opacity: 0.78; }
  100% { transform: rotate(28deg); opacity: 0.45; }
}
@keyframes igsFxBeaconPulse {
  0%, 100% { opacity: 0.45; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.22); }
}
@keyframes igsPinBob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-3px); }
}
@keyframes igsRoamerWalk {
  0%, 100% { transform: translateY(0) rotate(-2deg); }
  50% { transform: translateY(-3px) rotate(2deg); }
}

/* ====== 点击打招呼立绘与多人深入互动弹窗 ====== */
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-backdrop {
  position: absolute;
  inset: 0;
  z-index: 200;
  background: rgba(9, 8, 6, 0.78);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-modal {
  width: min(760px, 100%);
  max-height: min(620px, calc(100% - 16px));
  display: flex;
  flex-direction: column;
  border: 2px solid ${WASTELAND_HAZARD};
  border-radius: 4px;
  background: linear-gradient(180deg, #2d2720 0%, #1c1814 100%);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.85);
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-stage {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 10px;
  min-height: 225px;
  padding: 14px 16px 0;
  background:
    radial-gradient(ellipse 65% 75% at 50% 45%, rgba(227, 174, 47, 0.16), transparent 72%),
    linear-gradient(180deg, #2b221a 0%, #161310 100%);
  border-bottom: 1px solid ${BORDER};
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-figure {
  display: flex;
  flex-direction: column;
  align-items: center;
  position: relative;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-portrait {
  height: 210px;
  width: auto;
  max-width: 195px;
  object-fit: contain;
  object-position: bottom center;
  filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.72));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-figure[data-primary="0"] .igs-camp-interact-portrait {
  height: 185px;
  opacity: 0.94;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-interact-body {
  padding: 12px 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-greet-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-greet-line {
  padding: 8px 11px;
  border-left: 3px solid ${WASTELAND_HAZARD};
  border-radius: 2px;
  background: rgba(14, 12, 10, 0.72);
  font-size: 13px;
  line-height: 1.55;
  color: #f4ebd8;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-greet-line[data-tone="danger"] {
  border-left-color: ${BAD};
  background: rgba(62, 20, 16, 0.45);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-incident-card {
  border: 1.5px solid rgba(223, 106, 84, 0.85);
  border-radius: 2px;
  background: linear-gradient(180deg, rgba(84, 24, 18, 0.52), rgba(34, 14, 12, 0.82));
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

/* 右侧详情与待提交区 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-detail-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section {
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: rgba(24, 21, 17, 0.76);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(74, 66, 54, 0.6);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-section-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 700;
  color: ${INK};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px;
  border: 1px solid rgba(74, 66, 54, 0.65);
  border-radius: 2px;
  background: rgba(18, 16, 13, 0.62);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-feature-info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag {
  padding: 1px 6px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  font-size: 11px;
  color: ${MUTED};
  background: rgba(0, 0, 0, 0.3);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="accent"] {
  border-color: rgba(227, 174, 47, 0.55);
  color: ${WASTELAND_HAZARD};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="bad"] {
  border-color: rgba(223, 106, 84, 0.55);
  color: ${BAD};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tag[data-tone="good"] {
  border-color: rgba(103, 211, 135, 0.55);
  color: ${GOOD};
}

/* 可建建筑卡片 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card {
  display: flex;
  align-items: stretch;
  gap: 9px;
  padding: 7px 8px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: ${CARD_BG};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card[data-disabled="1"] {
  opacity: 0.62;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-card-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-build-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
  color: ${INK};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
  color: ${MUTED};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px 1px 3px;
  border: 1px solid rgba(74, 66, 54, 0.75);
  border-radius: 2px;
  background: rgba(16, 14, 12, 0.62);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-kv-pill[data-lack="1"] {
  border-color: rgba(223, 106, 84, 0.6);
  color: ${BAD};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-reason {
  font-size: 11px;
  color: ${BAD};
}

/* 工人指派行 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid rgba(74, 66, 54, 0.75);
  border-radius: 2px;
  background: ${CARD_BG};
  font-size: 12px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-worker-info {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-assign-bar {
  display: flex;
  gap: 6px;
  align-items: center;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-select {
  flex: 1 1 auto;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: #1a1814;
  color: ${INK};
  font-size: 12px;
}

/* 按钮 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: ${CARD_BG};
  color: ${INK};
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.14s ease, background 0.14s ease, color 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:hover:not(:disabled) {
  border-color: ${WASTELAND_HAZARD};
  background: ${CARD_HOVER};
  color: #ffe2a6;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"] {
  border-color: rgba(227, 174, 47, 0.72);
  background: rgba(150, 72, 30, 0.44);
  color: #ffe8b5;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="primary"]:hover:not(:disabled) {
  background: rgba(176, 86, 36, 0.65);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-variant="danger"] {
  border-color: rgba(223, 106, 84, 0.55);
  color: #f3b2a5;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-btn[data-size="sm"] {
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
}

/* 底部待提交草稿栏 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-drawer {
  border-top: 1px solid ${BORDER};
  background: rgba(19, 17, 14, 0.94);
  padding: 8px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 158px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
  max-height: 98px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-pending-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border: 1px solid rgba(74, 66, 54, 0.65);
  border-radius: 2px;
  background: rgba(44, 40, 34, 0.75);
  font-size: 11.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  padding: 6px 12px;
  border: 1px solid ${WASTELAND_HAZARD};
  border-radius: 2px;
  background: rgba(26, 23, 19, 0.96);
  color: ${INK};
  font-size: 12px;
  z-index: 260;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast[data-show="1"] { opacity: 1; }
#${CAMP_PANEL_ROOT_ID} .igs-camp-toast[data-tone="bad"] {
  border-color: ${BAD};
  color: #f6c9be;
}

/* 竖屏 / 小屏自适配 */
@media (max-width: 820px) {
  #${CAMP_PANEL_ROOT_ID} {
    padding: 0;
    align-items: stretch;
    justify-content: flex-start;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
    width: 100%;
    height: 100%;
    max-height: 100dvh;
    border-radius: 0;
    border: 0;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-body {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-map-pane {
    flex: 0 0 auto;
    border-right: 0;
    border-bottom: 1px solid ${BORDER};
    padding: 36px 8px 12px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-model-stage {
    width: 78px;
    height: 64px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-iso-model-stage {
    width: 88px;
    height: 72px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-iso-pin-medallion,
  #${CAMP_PANEL_ROOT_ID} .igs-iso-roamer-avatar {
    width: 26px;
    height: 26px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-detail-scroll,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-pending-drawer,
  #${CAMP_PANEL_ROOT_ID} .igs-camp-pending-list {
    flex: 0 0 auto;
    max-height: none;
    overflow: visible;
  }
}

/* 据点主界面模式 + 顶栏导航标签 + 系统任务条 + 探索报告 + 幸存者立绘与闲聊 */
#${CAMP_PANEL_ROOT_ID}[data-primary="1"] {
  padding: 0;
  background: #14120f;
}
#${CAMP_PANEL_ROOT_ID}[data-primary="1"] .igs-camp-shell {
  width: 100vw;
  max-width: 100vw;
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  border: 0;
  border-radius: 0;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 14px;
  border-bottom: 1px solid ${BORDER};
  background: rgba(18, 16, 13, 0.92);
  position: relative;
  z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab {
  height: 28px;
  padding: 0 12px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: #24201b;
  color: ${MUTED};
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-tab[data-active="1"] {
  border-color: ${WASTELAND_HAZARD};
  background: rgba(150, 72, 30, 0.44);
  color: #fff2cf;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-quest-strip {
  font-size: 11.5px;
  color: #e7d8b8;
  display: flex;
  align-items: center;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-warn-strip {
  padding: 8px 10px;
  border: 1px solid rgba(227, 174, 47, 0.65);
  border-radius: 2px;
  background: rgba(150, 92, 22, 0.24);
  color: #ffe2a4;
  font-size: 12px;
  line-height: 1.5;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hub-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  position: relative;
  z-index: 2;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-hub-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-card {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 10px;
  padding: 10px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: ${CARD_BG};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-surv-portrait {
  width: 96px;
  height: 120px;
  object-fit: contain;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: radial-gradient(circle at 50% 35%, #302820, #13110e 80%);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-report-card {
  padding: 10px 12px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: ${CARD_BG};
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-box {
  padding: 10px 12px;
  border: 1px solid rgba(227, 174, 47, 0.55);
  border-radius: 2px;
  background: rgba(18, 16, 13, 0.9);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-log {
  max-height: 170px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 1.55;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chat-input {
  flex: 1;
  height: 32px;
  padding: 0 9px;
  border: 1px solid ${BORDER};
  border-radius: 2px;
  background: #14120f;
  color: ${INK};
  font-size: 12.5px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-card {
  gap: 7px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-meta {
  font-size: 11px;
  color: #a69982;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-overview {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 8px;
  border-left: 3px solid ${WASTELAND_HAZARD};
  border-radius: 2px;
  background: rgba(227, 174, 47, 0.08);
  color: #f3e8d2;
  font-size: 12.2px;
  line-height: 1.5;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-label {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 2px;
  background: rgba(227, 174, 47, 0.24);
  color: #ffe3a3;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 1.6;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-details {
  font-size: 11.8px;
  line-height: 1.55;
  color: #cfc3ad;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-sublabel {
  color: #a99c84;
  font-weight: 700;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px dashed rgba(110, 96, 76, 0.45);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-impact {
  font-size: 11.2px;
  color: #e4c786;
  font-weight: 600;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-chr-chip {
  padding: 1px 6px;
  border-radius: 2px;
  border: 1px solid rgba(181, 168, 143, 0.32);
  background: rgba(34, 29, 23, 0.85);
  color: #d8ccb4;
  font-size: 10.5px;
  line-height: 1.45;
}
`.trim();
