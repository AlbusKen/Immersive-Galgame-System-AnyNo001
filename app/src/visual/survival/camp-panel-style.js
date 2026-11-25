// 营地面板样式：复用 IGS 废土锈铁（wasteland-rust）视觉语言，搭配正规 WebP 游戏厚涂素材，兼容横屏与竖屏。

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
  object-fit: cover;
  border: 1px solid rgba(227, 174, 47, 0.35);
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
  z-index: 2147482950;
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
  width: 24px;
  height: 24px;
  border-radius: 2px;
  border: 1px solid rgba(227, 174, 47, 0.35);
  background: #171512;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-card-art {
  width: 60px;
  height: 60px;
  border-radius: 2px;
  border: 1.5px solid #14120f;
  box-shadow: inset 0 0 0 1px rgba(255, 232, 190, 0.12), 0 2px 6px rgba(0, 0, 0, 0.45);
  background: #171512;
}

#${CAMP_PANEL_ROOT_ID} .igs-camp-shell {
  position: relative;
  width: min(1160px, 100%);
  height: min(770px, calc(100vh - 28px));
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
  padding: 10px 14px;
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
  padding: 8px 14px;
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

/* 主体双栏（横屏左图右详情；竖屏上下） */
#${CAMP_PANEL_ROOT_ID} .igs-camp-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(350px, 0.88fr);
  position: relative;
  z-index: 2;
  overflow: hidden;
}

/* 左侧环形基地地形图容器 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-pane {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px;
  border-right: 1px solid ${BORDER};
  background: #161411;
  position: relative;
  min-height: 0;
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-map-legend {
  position: absolute;
  left: 12px;
  top: 10px;
  z-index: 6;
  display: flex;
  gap: 8px;
  padding: 2px 8px;
  border: 1px solid rgba(74, 66, 54, 0.72);
  border-radius: 2px;
  background: rgba(18, 16, 13, 0.78);
  font-size: 11px;
  color: ${MUTED};
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage {
  position: relative;
  width: min(510px, 100%, calc(100vh - 210px));
  aspect-ratio: 1 / 1;
  max-height: 100%;
  border-radius: 50%;
  overflow: visible;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-terrain-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 50%;
  border: 2px solid rgba(74, 66, 54, 0.55);
  box-shadow: inset 0 0 36px rgba(0, 0, 0, 0.65), 0 0 28px rgba(0, 0, 0, 0.55);
  pointer-events: none;
  user-select: none;
  filter: brightness(0.92) contrast(1.04);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-band {
  position: absolute;
  inset: 2.5%;
  border-radius: 50%;
  border: 1.5px dashed rgba(227, 174, 47, 0.28);
  pointer-events: none;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 6px;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-ring-lock-tag {
  padding: 1px 7px;
  border: 1px solid rgba(74, 66, 54, 0.78);
  border-radius: 2px;
  background: rgba(18, 16, 13, 0.86);
  color: #a89b84;
  font-size: 10px;
  letter-spacing: 0.08em;
}

/* 环形地块厚涂立牌节点 */
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 82px;
  padding: 4px 4px 5px;
  border: 1.5px solid #53493b;
  border-radius: 3px;
  background: linear-gradient(180deg, rgba(44, 39, 32, 0.94), rgba(24, 21, 17, 0.96));
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 232, 190, 0.12);
  color: ${INK};
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  cursor: pointer;
  text-align: center;
  z-index: 3;
  transition: border-color 0.14s ease, transform 0.14s ease, box-shadow 0.14s ease;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node:hover {
  border-color: rgba(227, 174, 47, 0.9);
  transform: translate(-50%, -52%);
  z-index: 6;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-selected="1"] {
  border-color: ${WASTELAND_HAZARD};
  box-shadow: 0 0 0 2px rgba(227, 174, 47, 0.55), 0 8px 18px rgba(0, 0, 0, 0.8);
  z-index: 7;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] {
  width: 90px;
  border-color: rgba(227, 174, 47, 0.72);
  background: linear-gradient(180deg, rgba(64, 48, 32, 0.95), rgba(28, 22, 17, 0.97));
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-locked="1"] {
  border-style: dashed;
  border-color: rgba(104, 94, 78, 0.72);
  background: rgba(22, 20, 17, 0.88);
  color: #9e917d;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-locked="1"] .igs-lot-thumb-img {
  filter: saturate(0.65) brightness(0.82);
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-building-project="1"] {
  border-color: rgba(227, 174, 47, 0.82);
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-art-frame {
  position: relative;
  width: 48px;
  height: 48px;
  border-radius: 2px;
  overflow: hidden;
  border: 1px solid rgba(18, 16, 13, 0.95);
  box-shadow: inset 0 0 0 1px rgba(255, 232, 190, 0.14);
  background: #171512;
}
#${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-lot-art-frame {
  width: 54px;
  height: 54px;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-lv-badge {
  position: absolute;
  right: 1px;
  bottom: 1px;
  padding: 0 3px;
  border-radius: 1px;
  background: rgba(16, 14, 11, 0.88);
  border: 1px solid rgba(227, 174, 47, 0.55);
  color: ${WASTELAND_HAZARD};
  font-size: 9px;
  font-weight: 700;
  line-height: 1.3;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon {
  position: absolute;
  right: 1px;
  bottom: 1px;
  width: 18px;
  height: 18px;
  border-radius: 2px;
  overflow: hidden;
  border: 1px solid rgba(227, 174, 47, 0.72);
  background: #161411;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-badge-icon img {
  width: 100%;
  height: 100%;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-name {
  font-size: 11px;
  font-weight: 700;
  line-height: 1.15;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-meta {
  font-size: 9.5px;
  color: ${MUTED};
  line-height: 1.1;
  white-space: nowrap;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress {
  width: 100%;
  height: 4px;
  margin-top: 1px;
  background: #14120f;
  border: 1px solid ${SOOT};
  overflow: hidden;
}
#${CAMP_PANEL_ROOT_ID} .igs-lot-progress-bar {
  height: 100%;
  background: ${WASTELAND_HAZARD};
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

/* 可建建筑卡片（左原画缩略图 + 右参数与建造按钮） */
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
  z-index: 20;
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
@media (max-width: 780px) {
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
  #${CAMP_PANEL_ROOT_ID} .igs-camp-header {
    padding: 8px 10px;
    flex: 0 0 auto;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-hud {
    padding: 6px 10px;
    gap: 5px;
    flex: 0 0 auto;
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
    padding: 34px 8px 14px;
    overflow: visible;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-ring-stage {
    width: min(338px, calc(100vw - 24px));
    max-height: none;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node {
    width: 68px;
    padding: 3px 3px 4px;
    gap: 2px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] {
    width: 76px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-lot-art-frame {
    width: 38px;
    height: 38px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-lot-node[data-ring="0"] .igs-lot-art-frame {
    width: 44px;
    height: 44px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-lot-name { font-size: 9.5px; }
  #${CAMP_PANEL_ROOT_ID} .igs-lot-meta { font-size: 9px; }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-card-art {
    width: 52px;
    height: 52px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-side-pane {
    flex: 0 0 auto;
    overflow: visible;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-detail-scroll {
    flex: 0 0 auto;
    overflow: visible;
    padding: 10px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-pending-drawer {
    flex: 0 0 auto;
    max-height: none;
    padding: 8px 10px 14px;
  }
  #${CAMP_PANEL_ROOT_ID} .igs-camp-pending-list {
    max-height: none;
    overflow: visible;
  }
}
`.trim();
