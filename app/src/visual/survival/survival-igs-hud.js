// 全屏/内嵌 IGS 生存版轻量桥接层：
// 1. 状态栏与输入框完全复用 IGS 原生 #igs-status-hud 与对话框底部 #igs-input（绝不渲染重复顶栏、左侧立绘条或独立输入框）；
// 2. 仅在 IGS 原生工具栏 #igs-ctrl-bar 内按需挂载极简生存动作按钮（解锁后的「据点」、寻伴后的「建立据点」、内嵌页的「全屏」、遇敌时的「战斗」）；
// 3. 保留首回合生成等待过场（prologuePending）、建营解锁瞬间提示条（establishBanner）与手动建营命名弹窗（establishModal）。

import { getCampUnlockStatus, getPrologueHungerStatus } from '../../survival/camp-engine.js';
import { compileInitialCampTerrain } from '../../survival/region-compiler.js';
import { matchSurvivalBackground } from '../../survival/survival-bg-catalog.js';
import { IGS_UI_FONT_SANS, IGS_UI_FONT_SERIF } from '../../styles/ui-material.js';
import { scheduleFontGuard } from '../igs-ui/font-guard.js';
import {
    getOutcomeIllustrationSpec,
    getPbrPedestalUrl,
    getUiMetalTexUrl,
    getUiOilBrushLightUrl,
    getUiOilCanvasDarkUrl,
    getUiOilSurfaceCardUrl,
    getWelcomeHeroUrl,
    shelterCrestImg,
} from './camp-panel-icons.js';

export const IGS_HUD_STYLE_ID = 'igs-survival-igs-hud-style';
export const IGS_HUD_ROOT_ID = 'igs-survival-igs-hud';
export const IGS_TOOLBAR_SLOT_ID = 'igs-survival-toolbar-slot';
export const IGS_EVENT_DOCK_SLOT_ID = 'igs-survival-event-dock-slot';

const HUD_METAL_TEX = getUiMetalTexUrl();
const HUD_OIL_DARK = getUiOilCanvasDarkUrl();
const HUD_OIL_CARD = getUiOilSurfaceCardUrl();
const HUD_OIL_LIGHT = getUiOilBrushLightUrl();
const HUD_PEDESTAL_BG = getPbrPedestalUrl();
const HUD_HERO_BG = getWelcomeHeroUrl();

const HUD_CSS = `
#${IGS_HUD_ROOT_ID} {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  z-index: 2147483068;
  pointer-events: none;
  display: none;
  font-family: ${IGS_UI_FONT_SANS};
  color: #e1e8f1;
  text-shadow: none;
}
#${IGS_HUD_ROOT_ID}[data-visible="1"] { display: block; }
#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}, #${IGS_HUD_ROOT_ID} *, #${IGS_EVENT_DOCK_SLOT_ID} * { box-sizing: border-box; }
#${IGS_HUD_ROOT_ID} :is(button, input, select, textarea), #${IGS_EVENT_DOCK_SLOT_ID} :is(button, input, select, textarea), #${IGS_TOOLBAR_SLOT_ID} button { border: 0; outline: none; }
#${IGS_HUD_ROOT_ID} :is(button, input, select, textarea):focus-visible, #${IGS_EVENT_DOCK_SLOT_ID} :is(button, input, select, textarea):focus-visible, #${IGS_TOOLBAR_SLOT_ID} button:focus-visible { outline: none; box-shadow: 0 0 12px rgba(206, 224, 248, 0.72); }
#${IGS_EVENT_DOCK_SLOT_ID} {
  position: absolute;
  left: 50%;
  bottom: calc(24px + var(--igs-dialog-h, 188px) + 18px);
  transform: translateX(-50%);
  width: min(560px, calc(100% - 32px));
  max-width: calc(100vw - 24px);
  max-height: calc(100% - 24px - var(--igs-dialog-h, 188px) - 72px);
  overflow-y: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;
  z-index: 60;
  pointer-events: auto;
  display: block;
  font-family: ${IGS_UI_FONT_SANS};
  color: #efe7d8;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  user-select: none;
  -webkit-user-select: none;
}
#${IGS_EVENT_DOCK_SLOT_ID}::-webkit-scrollbar { display: none; }
#igs-overlay.igs-floating #${IGS_EVENT_DOCK_SLOT_ID} {
  bottom: calc(14px + var(--igs-dialog-h, 168px) + 14px);
  max-height: calc(100% - 14px - var(--igs-dialog-h, 168px) - 56px);
}
#${IGS_EVENT_DOCK_SLOT_ID}[data-layout="galgame"] {
  left: 50%;
  right: auto;
  top: auto;
  bottom: calc(24px + var(--igs-dialog-h, 188px) + 20px);
  transform: translateX(-50%);
  width: min(548px, calc(100% - 36px));
  max-width: calc(100vw - 24px);
  max-height: calc(100% - 24px - var(--igs-dialog-h, 188px) - 72px);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  pointer-events: none;
  padding: 0;
  overflow-y: auto;
}
#igs-overlay.igs-floating #${IGS_EVENT_DOCK_SLOT_ID}[data-layout="galgame"] {
  bottom: calc(14px + var(--igs-dialog-h, 168px) + 14px);
  max-height: calc(100% - 14px - var(--igs-dialog-h, 168px) - 56px);
}
#${IGS_EVENT_DOCK_SLOT_ID}[data-layout="galgame"] input,
#${IGS_EVENT_DOCK_SLOT_ID}[data-layout="galgame"] textarea {
  user-select: text;
  -webkit-user-select: text;
}
#${IGS_HUD_ROOT_ID} .igs-sh-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 6px;
  background: rgba(12, 17, 24, 0.88);
  color: #e1e8f1;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  cursor: pointer;
  white-space: nowrap;
}
#${IGS_HUD_ROOT_ID} .igs-sh-btn:hover { background: rgba(225, 232, 241, 0.14); }
#${IGS_HUD_ROOT_ID} .igs-sh-btn[data-primary="1"] {
  background: #e1e8f1;
  color: #0d131a;
  font-weight: 700;
}
#${IGS_HUD_ROOT_ID} .igs-sh-btn[data-warn="1"] {
  background: rgba(96, 28, 22, 0.88);
  color: #d5dce5;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-btn {
  height: 32px;
  padding: 0 14px;
  border: 1px solid rgba(226, 206, 176, 0.22);
  border-radius: 6px;
  background: linear-gradient(180deg, rgba(32, 29, 25, 0.56) 0%, rgba(20, 18, 16, 0.64) 100%);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  color: #efe7d8;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.78);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-btn:hover:not(:disabled) {
  background: linear-gradient(180deg, rgba(48, 42, 35, 0.68) 0%, rgba(30, 26, 22, 0.74) 100%);
  border-color: rgba(232, 188, 126, 0.46);
  color: #fff6e4;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-btn[data-primary="1"] {
  border: 1px solid rgba(232, 180, 112, 0.54);
  background: linear-gradient(180deg, rgba(214, 146, 70, 0.32) 0%, rgba(154, 92, 38, 0.44) 100%);
  color: #fff3dd;
  font-weight: 700;
  box-shadow: inset 0 1px 0 rgba(255, 232, 184, 0.22);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-btn[data-primary="1"]:hover:not(:disabled) {
  border-color: rgba(244, 198, 130, 0.78);
  background: linear-gradient(180deg, rgba(226, 158, 80, 0.44) 0%, rgba(172, 106, 46, 0.56) 100%);
  color: #ffffff;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-btn[data-warn="1"] {
  border: 1px solid rgba(224, 102, 88, 0.46);
  background: linear-gradient(180deg, rgba(164, 50, 40, 0.44) 0%, rgba(108, 28, 24, 0.56) 100%);
  color: #ffe6e2;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-btn[data-warn="1"]:hover:not(:disabled) {
  border-color: rgba(238, 124, 110, 0.72);
  background: linear-gradient(180deg, rgba(188, 58, 46, 0.56) 0%, rgba(128, 34, 28, 0.66) 100%);
  color: #ffffff;
}
#${IGS_HUD_ROOT_ID} .igs-sh-crest { width: 22px; height: 22px; object-fit: contain; flex-shrink: 0; }
#${IGS_HUD_ROOT_ID} .igs-sh-banner {
  pointer-events: auto;
  position: absolute;
  top: 62px;
  left: 50%;
  transform: translateX(-50%);
  min-width: 280px;
  max-width: min(520px, calc(100vw - 32px));
  padding: 10px 14px 10px 15px;
  
  
  border-radius: 6px;
  background: rgba(9, 14, 20, 0.94);
  backdrop-filter: blur(14px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.82);
  overflow: hidden;
}
#${IGS_HUD_ROOT_ID} .igs-sh-banner[data-turn-pending="generating"] {
  
  
}
#${IGS_HUD_ROOT_ID} .igs-sh-banner[data-turn-pending="generating"]::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  width: 38%;
  background: linear-gradient(90deg, transparent, #75a3d9, #e1e8f1, transparent);
  animation: igsShScan 1.6s ease-in-out infinite;
}
#${IGS_HUD_ROOT_ID} .igs-sh-banner[data-turn-pending="error"] {
  
  
  background: rgba(34, 14, 12, 0.96);
}
#${IGS_HUD_ROOT_ID} .igs-sh-activity-lead {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 14px;
  font-weight: 400;
  letter-spacing: 0.1em;
  color: #eef3fa;
}
#${IGS_HUD_ROOT_ID} .igs-sh-activity-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 auto;
  background: #75a3d9;
  box-shadow: 0 0 10px rgba(117, 163, 217, 0.85);
  animation: igsShPulse 1.2s ease-in-out infinite;
}
#${IGS_HUD_ROOT_ID} .igs-sh-banner[data-turn-pending="error"] .igs-sh-activity-dot {
  background: #d86657;
  box-shadow: 0 0 8px rgba(216, 102, 87, 0.8);
  animation: none;
}
#${IGS_HUD_ROOT_ID} .igs-sh-banner-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-dock {
  pointer-events: auto;
  position: relative;
  width: 100%;
  padding: 14px 16px;
  background: rgba(9, 14, 19, 0.88);
  backdrop-filter: blur(12px);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-dock:not([data-sh-galgame="1"]) {
  pointer-events: auto;
  position: relative;
  width: 100%;
  padding: 13px 16px;
  border-radius: 7px;
  border: 1px solid rgba(226, 206, 176, 0.18);
  background: linear-gradient(180deg, rgba(26, 23, 20, 0.56) 0%, rgba(16, 15, 14, 0.64) 100%);
  -webkit-backdrop-filter: blur(12px) saturate(112%);
  backdrop-filter: blur(12px) saturate(112%);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 240, 212, 0.08);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
/* 废土半透明磨砂居中 Galgame 选项浮层（对齐原生 IGS 半透明美学，避免全屏遮挡立绘） */
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-dock[data-sh-galgame="1"],
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-establish-stage {
  pointer-events: none;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 9px;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-choices {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 9px;
  pointer-events: none;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar {
  pointer-events: auto;
  position: relative;
  width: 100%;
  min-height: 50px;
  padding: 11px 20px;
  border: 1px solid rgba(226, 206, 176, 0.20);
  border-radius: 7px;
  outline: none;
  background: linear-gradient(180deg, rgba(26, 23, 20, 0.42) 0%, rgba(16, 15, 14, 0.50) 100%);
  -webkit-backdrop-filter: blur(11px) saturate(112%);
  backdrop-filter: blur(11px) saturate(112%);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 240, 212, 0.08);
  color: #efe7d8;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.88);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 3px;
  transition: background 0.18s ease, border-color 0.18s ease, transform 0.14s ease, box-shadow 0.18s ease, color 0.16s ease;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar:hover:not(:disabled) {
  background: linear-gradient(180deg, rgba(44, 38, 32, 0.56) 0%, rgba(26, 23, 20, 0.64) 100%);
  border-color: rgba(232, 188, 126, 0.46);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.40), inset 0 1px 0 rgba(255, 236, 198, 0.16), 0 0 14px rgba(214, 148, 72, 0.14);
  color: #fff6e4;
  transform: translateY(-1px);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar:active:not(:disabled) {
  transform: translateY(0) scale(0.99);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar[data-primary="1"] {
  background: linear-gradient(90deg, rgba(214, 144, 68, 0.22) 0%, rgba(34, 28, 22, 0.46) 48%, rgba(20, 18, 17, 0.50) 100%);
  border: 1px solid rgba(228, 176, 108, 0.48);
  border-left: 3px solid rgba(234, 174, 86, 0.92);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 228, 176, 0.16), inset 0 0 18px rgba(214, 144, 68, 0.08);
  color: #fff4df;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar[data-primary="1"]:hover:not(:disabled) {
  background: linear-gradient(90deg, rgba(226, 156, 78, 0.32) 0%, rgba(46, 36, 27, 0.58) 52%, rgba(28, 24, 20, 0.62) 100%);
  border-color: rgba(242, 194, 126, 0.74);
  border-left-color: #f2be6a;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 236, 196, 0.22), 0 0 18px rgba(228, 162, 78, 0.20);
  color: #ffffff;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar[data-primary="1"] .igs-sh-choice-label {
  color: #ffe9be;
  font-weight: 600;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar[data-primary="1"] .igs-sh-choice-desc {
  color: rgba(242, 232, 214, 0.86);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar[data-adv="1"] {
  border-color: rgba(224, 176, 112, 0.42);
  border-left: 3px solid rgba(226, 172, 92, 0.86);
  background: linear-gradient(90deg, rgba(196, 134, 64, 0.18) 0%, rgba(26, 24, 21, 0.46) 55%, rgba(18, 17, 16, 0.50) 100%);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar[data-adv="1"]:hover:not(:disabled) {
  border-color: rgba(238, 190, 122, 0.66);
  background: linear-gradient(90deg, rgba(212, 146, 72, 0.28) 0%, rgba(40, 34, 28, 0.58) 55%, rgba(26, 23, 20, 0.62) 100%);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar:disabled {
  opacity: 0.46;
  cursor: not-allowed;
  transform: none;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar .igs-sh-choice-label {
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: 0.10em;
  color: #f2eadb;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.86);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  flex-wrap: wrap;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar .igs-sh-choice-desc {
  max-width: 100%;
  font-size: 12px;
  line-height: 1.48;
  color: rgba(226, 218, 202, 0.80);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.82);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-meta-strip {
  pointer-events: auto;
  width: 100%;
  padding: 10px 16px 12px;
  border-radius: 7px;
  border: 1px solid rgba(226, 206, 176, 0.18);
  background: linear-gradient(180deg, rgba(24, 21, 19, 0.40) 0%, rgba(15, 14, 14, 0.48) 100%);
  -webkit-backdrop-filter: blur(11px) saturate(112%);
  backdrop-filter: blur(11px) saturate(112%);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 240, 212, 0.08);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-terrain-line {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  letter-spacing: 0.06em;
  color: rgba(238, 228, 210, 0.92);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.82);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-terrain-name {
  font-weight: 600;
  color: #f4e6ca;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-tp-trait {
  padding: 1px 7px;
  border-radius: 4px;
  background: rgba(214, 152, 78, 0.18);
  border: 1px solid rgba(228, 178, 114, 0.28);
  color: #f0d7ae;
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.72);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-name-input {
  width: 100%;
  max-width: 420px;
  height: 34px;
  padding: 0 14px;
  border-radius: 5px;
  border: 1px solid rgba(226, 206, 176, 0.24);
  background: rgba(10, 11, 13, 0.34);
  color: #f4ecdc;
  font-size: 13px;
  text-align: center;
  letter-spacing: 0.05em;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.72);
  outline: none;
  transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-name-input::placeholder {
  color: rgba(222, 210, 190, 0.56);
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-name-input:focus {
  background: rgba(14, 15, 18, 0.56);
  border-color: rgba(232, 178, 104, 0.62);
  box-shadow: 0 0 0 2px rgba(218, 154, 72, 0.18);
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-head, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  
  padding-bottom: 7px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-title, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-title {
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 15px;
  font-weight: 400;
  letter-spacing: 0.1em;
  color: #eef3fa;
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-hint, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-hint {
  font-size: 11px;
  color: #9faab9;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choices, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 8px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-btn, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-btn:not(.igs-sh-galgame-bar) {
  text-align: left;
  padding: 9px 12px;
  border-radius: 6px;
  border: 1px solid rgba(226, 206, 176, 0.18);
  background: linear-gradient(180deg, rgba(30, 27, 24, 0.50) 0%, rgba(18, 17, 16, 0.58) 100%);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  color: #efe7d8;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background 0.16s ease, border-color 0.16s ease, transform 0.14s ease;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-btn:hover:not(:disabled), #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-btn:not(.igs-sh-galgame-bar):hover:not(:disabled) {
  background: linear-gradient(180deg, rgba(46, 40, 34, 0.62) 0%, rgba(28, 24, 20, 0.70) 100%);
  border-color: rgba(232, 188, 126, 0.44);
  transform: translateY(-1px);
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-btn[data-adv="1"], #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-btn:not(.igs-sh-galgame-bar)[data-adv="1"] {
  border-color: rgba(224, 176, 112, 0.40);
  border-left: 3px solid rgba(226, 172, 92, 0.86);
  background: linear-gradient(90deg, rgba(196, 134, 64, 0.18) 0%, rgba(28, 26, 23, 0.52) 55%, rgba(20, 19, 18, 0.58) 100%);
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-label, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-label {
  font-size: 12.5px;
  font-weight: 600;
  color: #f2eadb;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-adv-tag, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-adv-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(222, 166, 86, 0.22);
  border: 1px solid rgba(234, 186, 112, 0.36);
  color: #f6d89e;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-desc, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-desc {
  font-size: 11px;
  line-height: 1.4;
  color: rgba(222, 214, 198, 0.78);
}
#${IGS_HUD_ROOT_ID} .igs-sh-custom-row, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-custom-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-custom-input, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-custom-input {
  flex: 1 1 auto;
  height: 34px;
  padding: 0 11px;
  
  background: rgba(6, 10, 15, 0.92);
  color: #e1e8f1;
  font-size: 12px;
  outline: none; box-shadow: 0 0 12px rgba(206, 224, 248, 0.72);
}
#${IGS_HUD_ROOT_ID} .igs-sh-custom-input:focus, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-custom-input:focus {
  
}
#${IGS_HUD_ROOT_ID} .igs-sh-settle-list, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-settle-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-settle-chip {
  padding: 3px 9px;
  font-size: 11.5px;
  font-weight: 600;
  background: rgba(20, 28, 37, 0.92);
  color: #e1e8f1;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-settle-chip {
  padding: 3px 9px;
  border-radius: 5px;
  border: 1px solid rgba(226, 206, 176, 0.16);
  background: rgba(26, 24, 21, 0.52);
  color: #efe7d8;
  font-size: 11.5px;
  font-weight: 600;
}
#${IGS_HUD_ROOT_ID} .igs-sh-settle-chip[data-kind="clue"], #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-settle-chip[data-kind="clue"] {
  color: #f3d7a8;
  border-color: rgba(232, 182, 114, 0.30);
}
@keyframes igsShPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(0.8); } }
@keyframes igsShScan { 0% { transform: translateX(-110%); } 100% { transform: translateX(320%); } }
#${IGS_HUD_ROOT_ID} .igs-sh-choice-btn:disabled, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
  transform: none;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-cost-tag, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-cost-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(226, 212, 190, 0.12);
  border: 1px solid rgba(226, 206, 176, 0.20);
  color: #e4d9c6;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-cost-tag[data-lack="1"], #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-cost-tag[data-lack="1"] {
  background: rgba(168, 46, 38, 0.38);
  border-color: rgba(228, 102, 92, 0.44);
  color: #ffd0ca;
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-type-tag, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-type-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 0 5px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  background: rgba(84, 134, 198, 0.24);
  color: #bdd8f7;
  border: 1px solid rgba(144, 186, 236, 0.32);
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-type-tag[data-choice-type="settle"], #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-type-tag[data-choice-type="settle"] {
  background: rgba(68, 140, 102, 0.24);
  color: #b4e8c9;
  border-color: rgba(120, 200, 152, 0.34);
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-seg-badge, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-seg-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  background: rgba(225, 232, 241, 0.08);
  color: #b8cae0;
  border: 1px solid rgba(225, 232, 241, 0.16);
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-diag, #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-diag {
  padding: 7px 10px;
  font-size: 12px;
  line-height: 1.55;
  color: #f3d7b0;
  background: rgba(128, 76, 24, 0.28);
  border-left: 3px solid #d49642;
}
#${IGS_HUD_ROOT_ID} .igs-sh-event-diag[data-tone="bad"], #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-diag[data-tone="bad"] {
  color: #f6c8c3;
  background: rgba(138, 36, 28, 0.3);
  border-left-color: #df6657;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-modal {
  width: min(540px, 94vw);
  
  background: linear-gradient(180deg, rgba(15, 21, 29, 0.98), rgba(9, 14, 19, 0.99));
  box-shadow: 0 32px 84px rgba(0, 0, 0, 0.94);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-hero {
  position: relative;
  height: 176px;
  overflow: hidden;
  background: #0e141c;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-hero img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-vignette {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(7, 12, 17, 0.28) 0%, rgba(7, 12, 17, 0.88) 100%);
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-bar {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-badge {
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  
  background: rgba(16, 36, 24, 0.88);
  color: #a4e2b8;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-badge[data-tone="bad"] {
  
  background: rgba(54, 18, 14, 0.9);
  color: #c3d8f1;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-badge[data-tone="accent"] {
  
  background: rgba(27, 35, 46, 0.9);
  color: #c4d9f1;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-title {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 10px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-title h3 {
  margin: 0;
  font-family: ${IGS_UI_FONT_SERIF};
  font-size: 18px;
  font-weight: 400;
  letter-spacing: 0.08em;
  color: #eef3fa;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-sub {
  margin-top: 3px;
  font-size: 11.5px;
  color: #bdc3cb;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-body {
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-text {
  font-size: 13px;
  line-height: 1.65;
  color: #d9dfe8;
  white-space: pre-wrap;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-notes {
  padding: 8px 10px;
  
  background: rgba(225, 232, 241, 0.05);
  font-size: 12px;
  line-height: 1.5;
  color: #c1c7cf;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
  
}
#${IGS_HUD_ROOT_ID} .igs-sh-settle-chip[data-tone="good"] {
  
  color: #9de0b2;
}
#${IGS_HUD_ROOT_ID} .igs-sh-settle-chip[data-tone="bad"] {
  
  color: #c3d8f1;
}
#${IGS_HUD_ROOT_ID} .igs-sh-settle-chip[data-tone="accent"] {
  
  color: #c7dbf2;
}
#${IGS_HUD_ROOT_ID} .igs-sh-modal-backdrop {
  pointer-events: auto;
  position: absolute;
  inset: 0;
  background: rgba(5, 9, 13, 0.84);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-modal {
  width: min(440px, 100%);
  
  border-radius: 6px;
  background: #0d131a;
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.9);
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-modal h3 { margin: 0; font-family: ${IGS_UI_FONT_SERIF}; font-size: 18px; font-weight: 400; color: #eef3fa; letter-spacing: 0.12em; }
#${IGS_HUD_ROOT_ID} .igs-sh-modal label { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; font-weight: 600; color: #7f8793; }
#${IGS_HUD_ROOT_ID} .igs-sh-modal input {
  height: 36px;
  padding: 0 11px;
  
  border-radius: 6px;
  background: #070b10;
  color: #e1e8f1;
  font-size: 13px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-modal input:focus { outline: none; box-shadow: 0 0 12px rgba(206, 224, 248, 0.72);  }
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger {
  pointer-events: none;
  position: absolute;
  top: 176px;
  left: 14px;
  width: min(304px, calc(100vw - 28px));
  min-width: 220px;
  padding: 7px 11px;
  border-radius: 3px;
  border-left: 3px solid #c86336;
  background: rgba(20, 17, 15, 0.84);
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.56);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="warn"] {
  border-left-color: #d68a42;
  background: rgba(28, 21, 14, 0.88);
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="critical"] {
  border-left-color: #d85a4f;
  background: rgba(40, 15, 14, 0.92);
  box-shadow: 0 12px 32px rgba(145, 32, 24, 0.42);
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: #ede6da;
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-badge {
  padding: 1px 6px;
  border-radius: 2px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(200, 99, 54, 0.22);
  color: #e6c2aa;
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="warn"] .igs-sh-ph-badge {
  background: rgba(226, 164, 75, 0.24);
  color: #f7d294;
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="critical"] .igs-sh-ph-badge {
  background: rgba(224, 90, 79, 0.28);
  color: #ffcac4;
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-meter {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #b5c0d2;
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-pct {
  font-family: "IGS Oswald", ${IGS_UI_FONT_SANS};
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-track {
  flex: 1 1 auto;
  height: 5px;
  border-radius: 3px;
  background: rgba(225, 232, 241, 0.14);
  overflow: hidden;
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-fill {
  height: 100%;
  background: linear-gradient(90deg, #6fa3d6, #a8ccef);
  transition: width 0.25s ease;
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="warn"] .igs-sh-ph-fill {
  background: linear-gradient(90deg, #c97f2d, #f0be67);
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="critical"] .igs-sh-ph-fill {
  background: linear-gradient(90deg, #c63b30, #ff7a6b);
}
#${IGS_HUD_ROOT_ID} .igs-sh-ph-warn {
  font-size: 11px;
  line-height: 1.4;
  color: #c2ccd9;
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger[data-tone="critical"] .igs-sh-ph-warn {
  color: #ffd3ce;
  font-weight: 600;
}
#${IGS_HUD_ROOT_ID} .igs-sh-terrain-preview {
  padding: 9px 11px;
  border-radius: 5px;
  border: 1px solid rgba(206, 224, 248, 0.18);
  border-left: 3px solid #7ea8d6;
  background: rgba(7, 11, 16, 0.85);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-tp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: #e6edf7;
}
#${IGS_HUD_ROOT_ID} .igs-sh-tp-traits { display: flex; flex-wrap: wrap; gap: 5px; }
#${IGS_HUD_ROOT_ID} .igs-sh-tp-trait {
  padding: 1px 7px;
  border-radius: 3px;
  background: rgba(126, 168, 214, 0.18);
  color: #cbe0f6;
  font-size: 10.5px;
  font-weight: 600;
}
#${IGS_HUD_ROOT_ID} .igs-sh-tp-summary { font-size: 11.5px; line-height: 1.45; color: #a7b4c6; }
#${IGS_HUD_ROOT_ID} .igs-sh-tp-hints { display: flex; flex-wrap: wrap; gap: 5px; }
#${IGS_HUD_ROOT_ID} .igs-sh-tp-hint-chip {
  height: 24px;
  padding: 0 8px;
  border-radius: 4px;
  background: rgba(225, 232, 241, 0.08);
  color: #c7d2e0;
  font-size: 11px;
  cursor: pointer;
}
#${IGS_HUD_ROOT_ID} .igs-sh-tp-hint-chip:hover { background: rgba(225, 232, 241, 0.18); color: #fff; }
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-wait {
  pointer-events: auto;
  position: absolute;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: #070b10;
  overflow: hidden;
}
#${IGS_HUD_ROOT_ID} .igs-sh-pw-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.42;
  filter: contrast(1.06) saturate(0.85);
}
#${IGS_HUD_ROOT_ID} .igs-sh-pw-card {
  position: relative;
  z-index: 2;
  width: min(760px, 100%);
  display: grid;
  grid-template-columns: minmax(210px, 250px) minmax(0, 1fr);
  gap: 24px;
  align-items: center;
  padding: 22px 26px;
  
  
  border-radius: 6px;
  background: rgba(9, 14, 20, 0.92);
  backdrop-filter: blur(14px);
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.9);
}
#${IGS_HUD_ROOT_ID} .igs-sh-pw-portrait {
  aspect-ratio: 3 / 4;
  
  border-radius: 6px;
  background:
    radial-gradient(ellipse 65% 32% at 50% 88%, rgba(117, 163, 217, 0.24), transparent 72%),
    url("${HUD_PEDESTAL_BG}") center bottom / cover no-repeat;
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
#${IGS_HUD_ROOT_ID} .igs-sh-pw-portrait img { width: 96%; height: 92%; margin-bottom: 8px; object-fit: contain; object-position: center bottom; filter: drop-shadow(0 12px 20px rgba(0,0,0,0.82)); }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-info { display: flex; flex-direction: column; gap: 13px; min-width: 0; }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-eyebrow { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: #89b5e6; letter-spacing: 0.14em; }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-title { margin: 0; font-family: ${IGS_UI_FONT_SERIF}; font-size: 25px; font-weight: 400; color: #eef3fa; letter-spacing: 0.1em; }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-meta { font-size: 13px; color: #8c95a3; line-height: 1.65; }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-track { position: relative; height: 3px; background: rgba(225, 232, 241, 0.14); overflow: hidden; }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-bar { position: absolute; inset: 0 auto 0 0; width: 42%; background: linear-gradient(90deg, transparent, #e1e8f1, #75a3d9, transparent); animation: igsShPrologueSlide 1.5s ease-in-out infinite; }
@keyframes igsShPrologueSlide { 0% { transform: translateX(-110%); } 100% { transform: translateX(260%); } }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-status { font-size: 12.5px; color: #b5c0d2; letter-spacing: 0.06em; }
#${IGS_HUD_ROOT_ID} .igs-sh-pw-error { padding: 10px 12px;  background: rgba(76, 22, 18, 0.55); color: #d5dce5; font-size: 12.5px; line-height: 1.5; }
#${IGS_TOOLBAR_SLOT_ID} { display: inline-flex; align-items: center; gap: 2px; margin-right: 2px; pointer-events: auto; }
#${IGS_TOOLBAR_SLOT_ID}[hidden] { display: none !important; }
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  min-width: 28px;
  padding: 0 8px;
  margin: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  box-shadow: none;
  color: inherit;
  opacity: 0.5;
  font-family: ${IGS_UI_FONT_SANS};
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.04em;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
  transition: opacity 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn svg { width: 13px; height: 13px; flex: none; }
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn:hover,
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn:focus-visible { opacity: 0.95; background: rgba(255, 255, 255, 0.1); }
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn[data-primary="1"] { opacity: 0.85; font-weight: 600; background: rgba(255, 255, 255, 0.08); }
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn[data-primary="1"]:hover,
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn[data-primary="1"]:focus-visible { opacity: 1; background: rgba(255, 255, 255, 0.16); }
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn[data-warn="1"] { opacity: 0.9; font-weight: 600; color: #f6c8c3; background: rgba(180, 56, 44, 0.28); }
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn[data-warn="1"]:hover,
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn[data-warn="1"]:focus-visible { opacity: 1; background: rgba(180, 56, 44, 0.44); }
@media (max-width: 720px) {
  #${IGS_HUD_ROOT_ID} .igs-sh-pw-card { grid-template-columns: 1fr; padding: 16px; }
  #${IGS_HUD_ROOT_ID} .igs-sh-pw-portrait { max-width: 220px; margin: 0 auto; }
}
@media (max-width: 640px) {
  #${IGS_EVENT_DOCK_SLOT_ID},
  #${IGS_EVENT_DOCK_SLOT_ID}[data-layout="galgame"] {
    width: calc(100% - 24px);
    bottom: calc(18px + var(--igs-dialog-h, 168px) + 12px);
    max-height: calc(100% - 18px - var(--igs-dialog-h, 168px) - 56px);
  }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-establish-stage,
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-dock[data-sh-galgame="1"],
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-choices {
    gap: 7px;
  }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar {
    min-height: 46px;
    padding: 9px 14px;
  }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar .igs-sh-choice-label {
    font-size: 14.5px;
    letter-spacing: 0.08em;
  }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-bar .igs-sh-choice-desc {
    font-size: 11.5px;
  }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-meta-strip {
    padding: 9px 12px 10px;
    gap: 7px;
  }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-name-input {
    height: 32px;
    font-size: 12.5px;
  }
}

/* V4 冷灰厚涂油画质感层（仅用于全屏模态弹窗/横幅，不覆盖 #${IGS_EVENT_DOCK_SLOT_ID} 的半透明磨砂选项浮层） */
#${IGS_HUD_ROOT_ID} .igs-sh-banner,
#${IGS_HUD_ROOT_ID} .igs-sh-event-dock,
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-modal,
#${IGS_HUD_ROOT_ID} .igs-sh-modal,
#${IGS_HUD_ROOT_ID} .igs-sh-pw-card {
  border-radius: 4px;
  background:
    linear-gradient(170deg, rgba(13, 18, 26, 0.54) 0%, rgba(7, 10, 16, 0.70) 100%),
    url("${HUD_OIL_DARK}") center / cover no-repeat;
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.84);
  text-shadow: 0 1px 2px rgba(4, 7, 12, 0.82);
}
#${IGS_HUD_ROOT_ID} .igs-sh-choice-btn,
#${IGS_HUD_ROOT_ID} .igs-sh-btn,
#${IGS_HUD_ROOT_ID} .igs-sh-settle-chip {
  border-radius: 3px;
  background:
    linear-gradient(164deg, rgba(24, 33, 46, 0.52) 0%, rgba(11, 16, 25, 0.68) 100%),
    url("${HUD_OIL_CARD}") center / cover no-repeat;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
}
#${IGS_HUD_ROOT_ID} .igs-sh-btn[data-primary="1"] {
  background:
    linear-gradient(168deg, rgba(240, 245, 252, 0.36) 0%, rgba(190, 204, 224, 0.48) 100%),
    url("${HUD_OIL_LIGHT}") center / cover no-repeat;
  color: #0d131d;
  text-shadow: none;
}
#${IGS_HUD_ROOT_ID} .igs-sh-btn[data-warn="1"] {
  background:
    linear-gradient(165deg, rgba(132, 34, 46, 0.62) 0%, rgba(68, 16, 24, 0.74) 100%),
    url("${HUD_OIL_CARD}") center / cover no-repeat;
  color: #f6e4e7;
}
#${IGS_HUD_ROOT_ID} {
  --igs-portrait-grade: saturate(0.70) contrast(1.06) brightness(0.91) hue-rotate(-5deg);
}
#${IGS_HUD_ROOT_ID} .igs-sh-pw-portrait img {
  filter: var(--igs-portrait-grade) drop-shadow(0 12px 20px rgba(0, 0, 0, 0.82));
}

/* 生存版补齐 IGS 原生 #igs-status-hud 网格排版、P0-6 冷暗石板毛玻璃底衬与透明资料箭头样式 */
#igs-status-hud:not([hidden]):not(.igs-hud-collapsed){padding:calc(7px * var(--igs-hud-scale,1)) calc(11px * var(--igs-hud-scale,1));border-radius:8px;background:rgba(14, 18, 24, 0.72);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255, 255, 255, 0.12);box-shadow:0 8px 24px rgba(0, 0, 0, 0.38);color:#eef3f9;text-shadow:0 1px 2px rgba(0, 0, 0, 0.75);}
#igs-status-hud:not([hidden]):not(.igs-hud-collapsed) .igs-hud-emotion,
#igs-status-hud:not([hidden]):not(.igs-hud-collapsed) .igs-hud-location-label,
#igs-status-hud:not([hidden]):not(.igs-hud-collapsed) .igs-hud-metric-label,
#igs-status-hud:not([hidden]):not(.igs-hud-collapsed) .igs-hud-metric-value{color:#eef3f9;text-shadow:0 1px 2px rgba(0, 0, 0, 0.75);}
#igs-status-hud.igs-hud-collapsed:not([hidden]) .igs-hud-toggle{background:rgba(14, 18, 24, 0.72);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255, 255, 255, 0.12);color:#eef3f9;text-shadow:0 1px 2px rgba(0, 0, 0, 0.75);}
#igs-status-hud .igs-hud-toggle{z-index:0;}
#igs-status-hud .igs-hud-identity{display:contents;}
#igs-status-hud .igs-hud-avatar-frame{position:relative;grid-column:1;grid-row:1;align-self:center;width:calc(46px * var(--igs-hud-scale,1));height:calc(46px * var(--igs-hud-scale,1));}
#igs-status-hud .igs-hud-entry-anchor{position:relative;top:1.2px;z-index:1;grid-column:2;grid-row:1;align-self:center;justify-self:start;display:flex;align-items:center;gap:calc(4px * var(--igs-hud-scale,1));max-width:100%;min-width:0;pointer-events:none;}
#igs-status-hud.igs-hud-no-avatar .igs-hud-entry-anchor{grid-column:1 / 3;}
#igs-status-hud .igs-hud-emotion{flex:none;font-family:${IGS_UI_FONT_SANS};font-size:calc(11.5px * var(--igs-hud-scale,1));font-weight:500;letter-spacing:0.06em;color:#f6f9fc;text-shadow:0 1px 2px rgba(0,0,0,0.85);}
#igs-status-hud .igs-hud-metric-label{font-size:calc(12px * var(--igs-hud-scale,1));font-weight:500;}
#igs-status-hud .igs-hud-metrics{grid-column:1 / 3;grid-row:2;display:grid;grid-template-columns:max-content minmax(0,1fr) auto;align-items:center;justify-content:normal;align-self:auto;gap:calc(4px * var(--igs-hud-scale,1)) calc(6px * var(--igs-hud-scale,1));margin-top:calc(7px * var(--igs-hud-scale,1));}
#igs-status-hud .igs-hud-hero + .igs-hud-metrics{grid-row:3;}
#igs-status-hud .igs-hud-metric{display:contents;}
#igs-status-hud.igs-hud-no-metrics .igs-hud-metrics{display:none;}
#igs-status-hud .igs-hud-avatar-empty{box-sizing:border-box;padding:calc(9px * var(--igs-hud-scale,1));background:rgba(255,255,255,.16);color:rgba(255,255,255,.62);}
#igs-status-hud .igs-hud-overflow{grid-column:3;grid-row:2;}
#igs-status-hud .igs-hud-entry-arrow{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;min-width:28px;margin:0;padding:0;border:0 !important;border-radius:7px;appearance:none;-webkit-appearance:none;background:transparent !important;box-shadow:none !important;color:inherit;opacity:.5;text-shadow:none;cursor:pointer;pointer-events:auto;outline:none;transition:opacity .15s ease,background-color .15s ease;}
#igs-status-hud .igs-hud-entry-arrow:hover,#igs-status-hud .igs-hud-entry-arrow:focus-visible{opacity:.95;background:transparent !important;}
#igs-status-hud .igs-hud-entry-arrow::after{content:"";position:absolute;inset:-4px;}
#igs-status-hud .igs-hud-entry-arrow svg{width:13px;height:13px;flex:none;transition:transform .15s ease;}
#igs-status-hud .igs-hud-entry-arrow[aria-expanded="true"] svg{transform:rotate(-90deg);}
#igs-status-hud .igs-hud-location-icon{display:flex;flex:0 0 auto;width:calc(14px * var(--igs-hud-scale,1));height:calc(14px * var(--igs-hud-scale,1));color:rgba(235, 241, 248, .88);pointer-events:none;}
#igs-status-hud .igs-hud-location-icon svg{display:block;width:100%;height:100%;}
#igs-status-hud .igs-hud-entry-menu{position:relative;z-index:3;display:flex;flex-direction:row;align-items:center;gap:0;margin-left:0;padding-left:0;pointer-events:none;}
#igs-status-hud .igs-hud-entry-menu[hidden]{display:none;}
#igs-status-hud .igs-hud-entry-item{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;min-width:28px;margin:0;padding:0;border:0 !important;border-radius:7px;appearance:none;-webkit-appearance:none;background:transparent !important;box-shadow:none !important;color:inherit;opacity:.5;text-shadow:none;font-size:13px;white-space:nowrap;cursor:pointer;pointer-events:auto;outline:none;transition:opacity .15s ease,background-color .15s ease;}
#igs-status-hud .igs-hud-entry-item:hover,#igs-status-hud .igs-hud-entry-item:focus-visible{opacity:.95;background:transparent !important;}
#igs-status-hud .igs-hud-entry-item svg{width:13px;height:13px;flex:none;}
#igs-status-hud.igs-hud-suppressed .igs-hud-toggle,#igs-status-hud.igs-hud-suppressed .igs-hud-entry-anchor{pointer-events:none;visibility:hidden;}
`.trim();

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function getSurvivalHudCss() {
    return HUD_CSS;
}

export function renderEventStageDockHtml(eventStageOverlay, { campResources = null } = {}) {
    if (!eventStageOverlay || typeof eventStageOverlay !== 'object') return '';
    const mode = String(eventStageOverlay.mode || '');
    const maxSeg = Number.isInteger(eventStageOverlay.maxSegments) ? eventStageOverlay.maxSegments : null;

    const hasCampRes = Boolean(campResources && typeof campResources === 'object');
    const campRes = hasCampRes ? campResources : {};
    const RES_LABELS = { wood: '木材', food: '口粮', water: '净水', scrap: '废铁', medicine: '药品', meds: '药品', power: '电力' };

    const renderChoicesHtml = (choices = [], { galgame = false } = {}) => (Array.isArray(choices) ? choices : []).map((c, idx) => {
        const choiceType = c?.type === 'advance' ? 'advance' : 'settle';
        let canAfford = true;
        const costBits = [];
        for (const [rk, rawNeed] of Object.entries(c?.cost || {})) {
            const need = Number(rawNeed) || 0;
            if (need <= 0) continue;
            const have = Number(campRes[rk] ?? (rk === 'medicine' ? campRes.meds : (rk === 'meds' ? campRes.medicine : 0))) || 0;
            costBits.push(`${RES_LABELS[rk] || rk}${need}`);
            if (hasCampRes && have + 1e-9 < need) canAfford = false;
        }
        const costTagHtml = costBits.length
            ? `<span class="igs-sh-choice-cost-tag" data-lack="${canAfford ? '0' : '1'}">耗 ${escapeHtml(costBits.join('·'))}</span>`
            : '';
        const btnClass = galgame ? 'igs-sh-galgame-bar igs-sh-choice-btn' : 'igs-sh-choice-btn';
        return `
                  <button type="button" class="${btnClass}" data-sh-action="pick-event-choice" data-choice-idx="${idx}" data-choice-type="${choiceType}" data-adv="${c.intelAdvantage ? '1' : '0'}" ${canAfford ? '' : 'disabled'}>
                    <div class="igs-sh-choice-label">${escapeHtml(c.label || `方案 ${idx + 1}`)}${canAfford ? '' : ' · 物资不足'}${c.intelAdvantage ? '<span class="igs-sh-choice-adv-tag">优势</span>' : ''}${costTagHtml}</div>
                    ${c.desc ? `<div class="igs-sh-choice-desc">${escapeHtml(c.desc)}</div>` : ''}
                  </button>
                `;
    }).join('');

    if (mode === 'opening' || mode === 'segment') {
        const choicesHtml = renderChoicesHtml(eventStageOverlay.choices, { galgame: true });
        return `
            <div class="igs-sh-event-dock" data-sh-event-dock="${escapeHtml(mode)}" data-sh-galgame="1">
              <div class="igs-sh-galgame-choices">
                ${choicesHtml}
              </div>
            </div>
        `;
    }

    if (mode === 'conclusion' || mode === 'outcome') {
        return `
            <div class="igs-sh-event-dock" data-sh-event-dock="${escapeHtml(mode)}">
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title">★ ${escapeHtml(eventStageOverlay.title || '事态落定')}</div>
              </div>
              <div class="igs-sh-settle-list">
                ${(Array.isArray(eventStageOverlay.settlementLines) && eventStageOverlay.settlementLines.length
                    ? eventStageOverlay.settlementLines.map((ln) => `<span class="igs-sh-settle-chip" data-kind="${escapeHtml(ln.kind || 'note')}">${escapeHtml(ln.text || '')}</span>`).join('')
                    : '<span class="igs-sh-settle-chip">事态已尘埃落定</span>')}
              </div>
              <div class="igs-sh-custom-row" style="justify-content:flex-end;">
                <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="confirm-event-outcome">结束</button>
              </div>
            </div>
        `;
    }

    if (mode === 'force-resolve-pending') {
        const settleChoices = (Array.isArray(eventStageOverlay.choices) ? eventStageOverlay.choices : []).filter((c) => c && c.type !== 'advance');
        const diagMsg = eventStageOverlay.diagnostic?.message
            || `本事件已达上限（${maxSeg || 6}段）仍未检出结案标记，请强制结案，或放弃（后果等同于「不管了」）以解除主角锁定。`;
        return `
            <div class="igs-sh-event-dock" data-sh-event-dock="force-resolve-pending">
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title">⚠ ${escapeHtml(eventStageOverlay.title || '营地事件')} · 待结案</div>
              </div>
              <div class="igs-sh-event-diag" data-tone="warn">${escapeHtml(diagMsg)}</div>
              ${settleChoices.length ? `<div class="igs-sh-choices">${renderChoicesHtml(settleChoices)}</div>` : ''}
              <div class="igs-sh-custom-row" style="justify-content:flex-end;">
                <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="force-resolve-event">强制结案</button>
                <button type="button" class="igs-sh-btn" data-warn="1" data-sh-action="abandon-event" title="放弃本事件，后果等同于「不管了」并解锁主角">放弃</button>
              </div>
            </div>
        `;
    }

    if (mode === 'failed') {
        const errMsg = eventStageOverlay.error?.message || eventStageOverlay.error || '本段生成中断，未自动重发。';
        return `
            <div class="igs-sh-event-dock" data-sh-event-dock="failed">
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title">! ${escapeHtml(eventStageOverlay.title || '营地事件')} · 生成中断</div>
              </div>
              <div class="igs-sh-event-diag" data-tone="bad">${escapeHtml(errMsg)}</div>
              <div class="igs-sh-custom-row" style="justify-content:flex-end;">
                <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="retry-event-segment">重试</button>
                <button type="button" class="igs-sh-btn" data-sh-action="force-resolve-event">强制结案</button>
                <button type="button" class="igs-sh-btn" data-warn="1" data-sh-action="abandon-event" title="放弃本事件，后果等同于「不管了」并解锁主角">放弃</button>
              </div>
            </div>
        `;
    }

    return '';
}

function extractPendingStoryCombat(view, activeLedExp = null) {
    const body = String(view?.snapshot?.currentBody || '');
    const reports = view?.preview?.combatLedger?.reports || view?.authoritative?.combatLedger?.reports || [];
    const settledIds = new Set(reports.map((r) => String(r?.combatId || '')));
    const turnId = String(view?.snapshot?.headTurnId || view?.snapshot?.turns?.slice(-1)?.[0]?.turnId || 'latest');

    // 1. 优先识别本轮 IGS 剧情正文明确输出的 [igs-combat-start|...] 遭遇标签
    if (body) {
        const mStart = /\[igs-combat-start\|([^\]]+)\]/.exec(body);
        if (mStart) {
            const parts = mStart[1].split('|').map((s) => s.trim()).filter(Boolean);
            const title = parts[0] || '荒原遇敌';
            const enemyRaw = parts[1] || '废土暴徒';
            const tierRaw = parts[2] || 'normal';
            const combatId = `story_${turnId}_${title.slice(0, 16)}`;
            if (!settledIds.has(combatId)) {
                const threat = /boss|首领/i.test(tierRaw) ? 38 : (/elite|精英/i.test(tierRaw) ? 26 : 18);
                const enemyList = enemyRaw.split(/[、,，+]/).map((seg) => seg.trim()).filter(Boolean).flatMap((seg) => {
                    const mc = /^(.+?)[×xX*]\s*(\d+)$/.exec(seg);
                    const name = (mc ? mc[1] : seg).trim();
                    const count = mc ? Math.min(3, Math.max(1, Number(mc[2]) || 1)) : 1;
                    return Array.from({ length: count }, () => ({ name, threat }));
                });
                return {
                    kind: 'expedition',
                    combatId,
                    encounterTitle: title,
                    enemyName: enemyList[0]?.name || enemyRaw,
                    enemies: enemyList.length ? enemyList : null,
                    threat,
                    expId: activeLedExp?.expId || null,
                    squad: activeLedExp?.squad || ['lead'],
                    destName: activeLedExp?.destName || '',
                };
            }
        }
    }

    // 2. 规划遭遇战节点仅在已展开至少 1 轮 IGS 探险剧情后才允许在 IGS 剧情页弹窗触发（绝不在据点抢跑！）
    if (
        activeLedExp?.pendingEncounter
        && (Number(activeLedExp.storyTurns) || 0) >= 1
        && !settledIds.has(String(activeLedExp.pendingEncounter.combatId || ''))
    ) {
        return {
            ...activeLedExp.pendingEncounter,
            kind: 'expedition',
            expId: activeLedExp.expId,
            squad: Array.isArray(activeLedExp.squad) ? activeLedExp.squad : ['lead'],
            destName: activeLedExp.destName || '',
        };
    }
    return null;
}

export function deriveActiveSystemQuest(state) {
    const unlock = getCampUnlockStatus(state);
    if (!unlock.started) {
        return { id: 'q_start', tag: '任务', title: '建立主角档案' };
    }
    if (!unlock.unlocked) {
        if (!unlock.hasCompanion && !unlock.hasBase) {
            return { id: 'q_prologue_both', tag: '序章', title: '寻找同伴 (0/1) · 寻找根据地' };
        }
        if (!unlock.hasCompanion && unlock.hasBase) {
            return { id: 'q_prologue_companion', tag: '寻伴', title: `${state.camp?.name || '候选据点'} · 寻找同伴 (0/1)` };
        }
        return { id: 'q_prologue_base', tag: '寻址', title: `同伴 (${unlock.companionCount}) · 寻找根据地` };
    }
    const lots = Object.values(state.camp?.lots || {});
    const hasWell = lots.some((l) => l.building?.buildingId === 'well' || l.project?.buildingId === 'well');
    const hasGarden = lots.some((l) => l.building?.buildingId === 'garden' || l.project?.buildingId === 'garden');
    const hasWall = lots.some((l) => l.building?.buildingId === 'wall' || l.project?.buildingId === 'wall');
    const activeRaids = Object.values(state.raids?.byId || {}).filter(
        (r) => r && (r.status === 'pending' || r.status === 'in-combat' || r.status === 'active'),
    );
    if (activeRaids.length) {
        return { id: 'q_raid', tag: '警报', title: `迎击「${activeRaids[0].title}」（威胁 ${activeRaids[0].effectiveStrength}）` };
    }
    if (state.milestones?.fullMoonCleared) {
        const day = Number(state.clock?.day) || 28;
        const nextWaveDay = day < 42 ? 42 : (28 + Math.ceil((day - 27) / 14) * 14);
        return { id: 'q_act2_endless', tag: '第二幕', title: `满月已破围 · 备战第 ${nextWaveDay} 天大潮` };
    }
    if (!hasWell || !hasGarden) {
        return { id: 'q_water_food', tag: '目标', title: '修建集水井与菜圃' };
    }
    if (!hasWall) {
        return { id: 'q_wall', tag: '目标', title: '修建围墙解锁外环' };
    }
    if ((state.clock?.day || 1) < 14) {
        return { id: 'q_prep_raid', tag: '备战', title: '备战第 14 天袭击' };
    }
    return { id: 'q_survive', tag: '目标', title: '扩建据点 · 迎战第 28 天总攻' };
}

export function createSurvivalIgsHud({
    global = globalThis.window || globalThis,
    logicalSource = null,
    replayCampWithDrafts = null,
    spriteProvider = null,
    regionDirector = null,
    survivalBgCache = null,
    resolveActiveEventStageOverlay = null,
    onOpenCampMain = null,
    onOpenHeroBag = null,
    getHeroPoints = null,
    onEnterFullscreen = null,
    onCloseReader = null,
    onRecoverZeroLayer = null,
    onEstablishCamp = null,
    onRetryPrologue = null,
    onReopenCreator = null,
    onStartCombat = null,
    onStateSynced = null,
} = {}) {
    let root = null;
    let toolbarSlot = null;
    let eventDockSlot = null;
    let destroyed = false;
    let overlayTracked = false;
    let overlayEmbeddedTracked = false;
    let wantToolbarSlot = false;
    let wantEventDockSlot = false;
    let isRendering = false;
    let establishModalOpen = false;
    let establishing = false;
    let establishDraft = { campName: '', terrainNote: '' };
    let lastView = null;
    let wasEstablished = null;
    let establishBanner = null;
    let prologuePending = null;
    let turnPending = null;
    let eventStageOverlay = null;
    let outcomeModal = null;
    let readerIsLastPage = true;
    let currentReaderMessageId = null;
    let dismissedEstablishTurnKey = '';
    const dismissedCombatIds = new Set();
    let autoJumpTimer = null;
    let observer = null;
    let offSource = null;

    function bgImgSrcAttrs(url) {
        const raw = String(url || '').trim();
        if (!raw) return 'src=""';
        const firstSrc = survivalBgCache?.firstFrameSrc?.(raw) || raw;
        const managedAttr = survivalBgCache?.isManagedUrl?.(raw)
            ? ` data-survival-bg-src="${escapeHtml(raw)}"`
            : '';
        return `src="${escapeHtml(firstSrc)}"${managedAttr} fetchpriority="high"`;
    }

    function doc() {
        try { return global && global.document ? global.document : null; }
        catch { return null; }
    }

    function getActiveOverlay() {
        const d = doc();
        if (!d) return null;
        const ov = d.getElementById('igs-overlay');
        if (!ov || !ov.isConnected) return null;
        if (ov.style?.display === 'none' || ov.style?.visibility === 'hidden') return null;
        return ov;
    }

    function isEmbeddedOverlay(ov) {
        return Boolean(ov && (ov.classList.contains('igs-mode-embedded') || ov.classList.contains('igs-embedded-overlay')));
    }

    function ensureStyle() {
        const d = doc();
        if (!d || !d.head || d.getElementById(IGS_HUD_STYLE_ID)) return;
        const st = d.createElement('style');
        st.id = IGS_HUD_STYLE_ID;
        st.textContent = HUD_CSS;
        d.head.appendChild(st);
    }

    function ensureModalRoot() {
        if (destroyed) return null;
        const d = doc();
        if (!d || !d.body) return null;
        ensureStyle();
        if (!root) {
            root = d.createElement('div');
            root.id = IGS_HUD_ROOT_ID;
            root.setAttribute('data-visible', '0');
            root.addEventListener('click', handleActionClick);
            root.addEventListener('input', handleRootInput);
            (d.documentElement || d.body).appendChild(root);
            scheduleFontGuard(root);
        }
        return root;
    }

    function resolvePrologueHungerBadge(hungerStatus) {
        if (!hungerStatus) return { label: '平稳', tone: 'calm' };
        if (hungerStatus.rations <= 0 || hungerStatus.tier === 'critical' || hungerStatus.tier === 'starving') {
            return { label: '断粮危急', tone: 'critical' };
        }
        if (hungerStatus.tier === 'hungry' || hungerStatus.hunger >= 35 || hungerStatus.rations <= 1) {
            return { label: '饥肠辘辘', tone: 'warn' };
        }
        return { label: '平稳', tone: 'calm' };
    }

    function renderTerrainPreviewInnerHtml(terrain) {
        const t = terrain || compileInitialCampTerrain('');
        const traits = Array.isArray(t.traits) ? t.traits : [];
        return `
          <div class="igs-sh-tp-head">
            <span>匹配初始地形 · ${escapeHtml(t.name || '旧砖窑营地')}</span>
          </div>
          <div class="igs-sh-tp-traits">
            ${traits.map((tr) => `<span class="igs-sh-tp-trait">${escapeHtml(tr)}</span>`).join('')}
          </div>
          <div class="igs-sh-tp-summary">${escapeHtml(t.summary || '')}</div>
        `;
    }

    function updateEstablishTerrainPreview() {
        const previewEl = eventDockSlot?.querySelector?.('[data-sh-est-preview="1"]')
            || root?.querySelector?.('[data-sh-est-preview="1"]');
        if (!previewEl) return;
        const compiled = compileInitialCampTerrain({
            campName: establishDraft.campName,
            terrainDesc: resolveCurrentTerrainHint(),
            storyExcerpt: String(lastView?.snapshot?.currentBody || '').slice(0, 240),
        });
        previewEl.setAttribute('data-terrain-id', compiled.terrainId);
        if (previewEl.classList?.contains?.('igs-sh-est-terrain-line')) {
            const traits = Array.isArray(compiled.traits) ? compiled.traits : [];
            previewEl.innerHTML = `<span class="igs-sh-est-terrain-name">当前地形 · ${escapeHtml(compiled.name || '旧砖窑营地')}</span>${traits.map((tr) => `<span class="igs-sh-tp-trait">${escapeHtml(tr)}</span>`).join('')}`;
        } else {
            previewEl.innerHTML = renderTerrainPreviewInnerHtml(compiled);
        }
    }

    function resolveCurrentTerrainHint() {
        const auth = lastView?.preview || lastView?.authoritative || null;
        const fromCamp = String(establishDraft.terrainNote || auth?.camp?.terrainNote || '').trim();
        if (fromCamp) return fromCamp;
        const ov = getActiveOverlay();
        const locLabel = String(ov?.querySelector?.('#igs-status-hud .igs-hud-location-label')?.textContent || '').trim();
        return locLabel;
    }

    function handleRootInput(ev) {
        const input = ev.target?.closest?.('[data-sh-est]');
        if (!input) return;
        const field = input.getAttribute('data-sh-est');
        if (field === 'name') {
            establishDraft.campName = String(input.value || '').slice(0, 40);
            updateEstablishTerrainPreview();
        } else if (field === 'terrain') {
            establishDraft.terrainNote = String(input.value || '').slice(0, 120);
            updateEstablishTerrainPreview();
        }
    }

    function applyFallbackStageBackground(auth, established, slotName) {
        try {
            const d = doc();
            const bgEl = d?.getElementById?.('igs-bg');
            if (bgEl && (!bgEl.style.backgroundImage || bgEl.style.backgroundImage === 'none')) {
                const bodyText = String(lastView?.snapshot?.currentBody || '').slice(0, 500);
                const fallbackBg = matchSurvivalBackground(
                    { scene: '', time: slotName, weather: '' },
                    { campEstablished: established, fallbackText: bodyText },
                );
                if (fallbackBg?.url) {
                    if (survivalBgCache && typeof survivalBgCache.applyBackground === 'function') {
                        void survivalBgCache.applyBackground(bgEl, fallbackBg.url);
                    } else {
                        bgEl.style.backgroundImage = `url("${fallbackBg.url.replace(/"/g, '%22')}")`;
                    }
                    bgEl.setAttribute('data-igs-has-image', '1');
                }
            }
        } catch { /* ignore */ }
    }

    function removeToolbarSlot() {
        if (toolbarSlot) {
            toolbarSlot.removeEventListener('click', handleActionClick);
            toolbarSlot.remove();
            toolbarSlot = null;
        }
    }

    function stopDockPropagation(ev) {
        ev.stopPropagation();
    }

    function handleDockKeydown(ev) {
        ev.stopPropagation();
        if (ev.key === 'Enter' && ev.target?.matches?.('[data-sh-event-custom="1"]')) {
            ev.preventDefault();
            const submitBtn = eventDockSlot?.querySelector?.('[data-sh-action="submit-event-custom"]');
            if (submitBtn) submitBtn.click();
        }
    }

    function removeEventDockSlot() {
        if (eventDockSlot) {
            eventDockSlot.removeEventListener('click', handleActionClick);
            eventDockSlot.removeEventListener('input', handleRootInput);
            eventDockSlot.removeEventListener('pointerdown', stopDockPropagation);
            eventDockSlot.removeEventListener('keydown', handleDockKeydown);
            eventDockSlot.remove();
            eventDockSlot = null;
        }
    }

    function syncNativeEventDockSlot(ov, dockHtml, { layout = 'dock' } = {}) {
        const html = String(dockHtml || '').trim();
        wantEventDockSlot = Boolean(ov && html);
        if (destroyed || !ov || !html) {
            removeEventDockSlot();
            return;
        }
        ensureStyle();
        const d = ov.ownerDocument || doc();
        if (!eventDockSlot) {
            eventDockSlot = d.createElement('div');
            eventDockSlot.id = IGS_EVENT_DOCK_SLOT_ID;
            eventDockSlot.setAttribute('data-survival-event-dock-slot', '1');
            eventDockSlot.addEventListener('click', handleActionClick);
            eventDockSlot.addEventListener('input', handleRootInput);
            eventDockSlot.addEventListener('pointerdown', stopDockPropagation);
            eventDockSlot.addEventListener('keydown', handleDockKeydown);
        }
        eventDockSlot.setAttribute('data-layout', layout);
        if (eventDockSlot.parentNode !== ov) {
            ov.appendChild(eventDockSlot);
        }
        eventDockSlot.removeAttribute('hidden');
        if (eventDockSlot.innerHTML !== html) {
            eventDockSlot.innerHTML = html;
        }
    }

    function syncNativeToolbarSlot(ov) {
        if (destroyed || !ov) {
            wantToolbarSlot = false;
            removeToolbarSlot();
            return;
        }
        const ctrlBar = ov.querySelector?.('#igs-ctrl-bar');
        if (!ctrlBar) {
            wantToolbarSlot = false;
            removeToolbarSlot();
            return;
        }
        ensureStyle();
        const embedded = isEmbeddedOverlay(ov);
        const auth = lastView?.preview || lastView?.authoritative || null;
        const unlock = getCampUnlockStatus(auth);
        const unlocked = unlock.unlocked;
        const turnCount = lastView?.snapshot?.turns?.length || 0;
        const zlStatus = lastView?.snapshot?.status || 'published';
        const isRecovery = zlStatus === 'recovery-required';
        const activeLedExp = Object.values(auth?.expeditions?.byId || {}).find((e) => e && e.status === 'active' && e.mode === 'led') || null;
        const pendingStoryCombat = extractPendingStoryCombat(lastView, activeLedExp);

        const buttons = [];
        if (pendingStoryCombat && typeof onStartCombat === 'function') {
            buttons.push(`<button type="button" class="igs-st-btn" data-warn="1" data-sh-action="start-story-combat">⚔ 战斗</button>`);
        }
        if (isRecovery && !(turnPending && turnPending.status !== 'error')) {
            buttons.push(`<button type="button" class="igs-st-btn" data-warn="1" data-sh-action="recover">恢复</button>`);
        }
        if (!unlocked && turnCount >= 1 && unlock.hasCompanion) {
            buttons.push(`<button type="button" class="igs-st-btn" data-primary="1" data-sh-action="open-establish">建立据点</button>`);
        }
        if (unlocked) {
            buttons.push(`<button type="button" class="igs-st-btn" data-primary="1" data-sh-action="go-camp" title="返回据点主界面">据点</button>`);
        }
        if (typeof onOpenHeroBag === 'function') {
            let ptsNum = null;
            try {
                const rawPts = typeof getHeroPoints === 'function' ? getHeroPoints() : null;
                if (Number.isFinite(Number(rawPts))) ptsNum = Math.max(0, Math.floor(Number(rawPts)));
            } catch { ptsNum = null; }
            const ptsSuffix = ptsNum !== null ? ` · ${ptsNum}分` : '';
            buttons.push(`<button type="button" class="igs-st-btn" data-sh-action="open-hero-bag" title="查看主角随身背包、统一战备袋与战斗积分">🎒 背包${ptsSuffix}</button>`);
        }
        if (embedded) {
            buttons.push(`<button type="button" class="igs-st-btn" data-sh-action="enter-fullscreen" title="切换至全屏 IGS">全屏</button>`);
        }

        wantToolbarSlot = buttons.length > 0;
        if (!buttons.length) {
            removeToolbarSlot();
            return;
        }

        const d = ov.ownerDocument || doc();
        if (!toolbarSlot) {
            toolbarSlot = d.createElement('div');
            toolbarSlot.id = IGS_TOOLBAR_SLOT_ID;
            toolbarSlot.setAttribute('data-survival-toolbar-slot', '1');
            toolbarSlot.addEventListener('click', handleActionClick);
        }
        const toggleBtn = ctrlBar.querySelector('[data-act="toggle-bar"]') || ctrlBar.querySelector('[data-act="close"]');
        if (toolbarSlot.parentNode !== ctrlBar) {
            if (toggleBtn && toggleBtn.parentNode === ctrlBar) ctrlBar.insertBefore(toolbarSlot, toggleBtn);
            else ctrlBar.appendChild(toolbarSlot);
        }
        toolbarSlot.removeAttribute('hidden');
        const html = buttons.join('');
        if (toolbarSlot.innerHTML !== html) toolbarSlot.innerHTML = html;
    }

    function syncCustomCampLocationLabel(ov, auth, unlocked) {
        if (!ov) return;
        const labelEl = ov.querySelector?.('#igs-status-hud .igs-hud-location-label');
        if (!labelEl) return;
        const curText = String(labelEl.textContent || '');
        if (!curText) return;
        let nextText = curText.replace(/旧砖窖/g, '旧砖窑');
        const customCampName = unlocked ? String(auth?.camp?.name || '').trim() : '';
        if (customCampName) {
            nextText = nextText.replace(/旧砖窑(?:避难所|营地|高地)?|灰烬避难所/g, customCampName);
        }
        if (nextText !== curText) {
            labelEl.textContent = nextText;
        }
    }

    function render() {
        if (destroyed || isRendering) return;
        isRendering = true;
        try {
            ensureStyle();
            const ov = getActiveOverlay();
            const auth = lastView?.preview || lastView?.authoritative || null;
            const unlock = getCampUnlockStatus(auth);
            const slotName = auth?.clock?.slotName || '清晨';

            if (ov) {
                applyFallbackStageBackground(auth, unlock.unlocked, slotName);
                syncNativeToolbarSlot(ov);
                syncCustomCampLocationLabel(ov, auth, unlock.unlocked);
            } else {
                wantToolbarSlot = false;
                removeToolbarSlot();
            }

            const activeLedExp = Object.values(auth?.expeditions?.byId || {}).find((e) => e && e.status === 'active' && e.mode === 'led') || null;
            const pendingStoryCombat = extractPendingStoryCombat(lastView, activeLedExp);
            // 若玩家经内嵌阅读器切全屏或刷新后重进且当前无活跃浮层，自动从 segmentRunner 恢复活跃事件/亲征选项停靠栏，杜绝输入框禁用但无选项的软锁
            if (ov && !isEmbeddedOverlay(ov) && typeof resolveActiveEventStageOverlay === 'function') {
                const liveOverlay = resolveActiveEventStageOverlay();
                if (liveOverlay && !eventStageOverlay) {
                    eventStageOverlay = liveOverlay;
                } else if (!liveOverlay && eventStageOverlay && eventStageOverlay.mode !== 'conclusion' && eventStageOverlay.mode !== 'failed') {
                    eventStageOverlay = null;
                }
            }
            const readerSubModalOpen = Boolean(
                doc()?.getElementById?.('igs-record-panel')
                || doc()?.getElementById?.('igs-combat-deck-panel')
                || doc()?.getElementById?.('igs-toc-panel')
                || ov?.classList?.contains?.('igs-turn-index-open')
                || ov?.classList?.contains?.('igs-record-screen-open')
                || doc()?.querySelector?.('.igs-turn-index-open, .igs-record-screen-open'),
            );
            const subModalOpen = Boolean(
                readerSubModalOpen
                || doc()?.querySelector?.('[data-igs-camp-panel="1"][data-open="1"]'),
            );
            const eventOrdinalOk = eventStageOverlay?.targetOrdinal == null
                || currentReaderMessageId == null
                || Number(currentReaderMessageId) >= Number(eventStageOverlay.targetOrdinal);
            const showEventDock = Boolean(!readerSubModalOpen && !(eventStageOverlay?.kind === 'expedition' && pendingStoryCombat) && eventStageOverlay && ov && !isEmbeddedOverlay(ov) && readerIsLastPage && eventOrdinalOk);
            const showCombatPrompt = Boolean(
                !readerSubModalOpen
                && pendingStoryCombat
                && typeof onStartCombat === 'function'
                && ov
                && !isEmbeddedOverlay(ov)
                && readerIsLastPage
                && !showEventDock
                && !dismissedCombatIds.has(String(pendingStoryCombat.combatId || '')),
            );
            // 将事件选项浮层、建营居中抉择与遭遇战提示直接挂入 #igs-overlay 内部（自动继承 --igs-dialog-h）
            let dockHtml = '';
            let dockLayout = 'dock';
            const turnCountNow = lastView?.snapshot?.turns?.length || 0;
            const curTurnKey = String(lastView?.snapshot?.headTurnId || currentReaderMessageId || turnCountNow || '');
            const autoShowEstablish = Boolean(
                !unlock.unlocked
                && turnCountNow >= 1
                && unlock.hasCompanion
                && dismissedEstablishTurnKey !== curTurnKey,
            );
            const showEstablishStage = Boolean(
                !readerSubModalOpen
                && !prologuePending
                && !turnPending
                && ov
                && !isEmbeddedOverlay(ov)
                && readerIsLastPage
                && !showEventDock
                && !showCombatPrompt
                && !unlock.unlocked
                && unlock.hasCompanion
                && (establishModalOpen || autoShowEstablish),
            );
            const showEventSkipCue = Boolean(
                !readerSubModalOpen
                && !(eventStageOverlay?.kind === 'expedition' && pendingStoryCombat)
                && eventStageOverlay
                && ov
                && !isEmbeddedOverlay(ov)
                && !readerIsLastPage
                && eventOrdinalOk
            );
            if (showEventDock && eventStageOverlay) {
                dockHtml = renderEventStageDockHtml(eventStageOverlay, {
                    campResources: auth?.camp?.resources && typeof auth.camp.resources === 'object' ? auth.camp.resources : null,
                });
                if (eventStageOverlay.mode === 'opening' || eventStageOverlay.mode === 'segment') {
                    dockLayout = 'galgame';
                }
            } else if (showEstablishStage) {
                const inputCampName = String(establishDraft.campName || '');
                const previewCampName = inputCampName.trim() || '灰烬避难所';
                const currentTerrainHint = resolveCurrentTerrainHint();
                const compiledPreview = compileInitialCampTerrain({
                    campName: previewCampName,
                    terrainDesc: currentTerrainHint,
                    storyExcerpt: String(lastView?.snapshot?.currentBody || '').slice(0, 240),
                });
                const traits = Array.isArray(compiledPreview.traits) ? compiledPreview.traits : [];
                dockLayout = 'galgame';
                dockHtml = `
            <div class="igs-sh-establish-stage" data-sh-establish-stage="1">
              <div class="igs-sh-est-meta-strip">
                <div class="igs-sh-est-terrain-line" data-sh-est-preview="1" data-terrain-id="${escapeHtml(compiledPreview.terrainId)}">
                  <span class="igs-sh-est-terrain-name">当前地形 · ${escapeHtml(compiledPreview.name || '旧砖窑营地')}</span>
                  ${traits.map((tr) => `<span class="igs-sh-tp-trait">${escapeHtml(tr)}</span>`).join('')}
                </div>
                <input type="text" class="igs-sh-est-name-input" data-sh-est="name" value="${escapeHtml(inputCampName)}" maxlength="40" placeholder="据点名称，如：青禾渡口（留空默认灰烬避难所）" />
              </div>
              <div class="igs-sh-galgame-choices">
                <button type="button" class="igs-sh-galgame-bar" data-primary="1" data-sh-action="confirm-establish" ${establishing ? 'disabled' : ''}>
                  <div class="igs-sh-choice-label">${establishing ? '正在建立据点…' : '在此建立据点'}</div>
                  <div class="igs-sh-choice-desc">依当前「${escapeHtml(compiledPreview.name || '旧砖窑营地')}」地貌直接扎营${compiledPreview.summary ? ` · ${escapeHtml(compiledPreview.summary)}` : ''}</div>
                </button>
                <button type="button" class="igs-sh-galgame-bar" data-sh-action="close-establish" ${establishing ? 'disabled' : ''}>
                  <div class="igs-sh-choice-label">再找其他地方</div>
                  <div class="igs-sh-choice-desc">暂不扎营，返回对话继续探索废土</div>
                </button>
              </div>
            </div>
                `;
            } else if (showEventSkipCue && eventStageOverlay) {
                dockHtml = `
            <div class="igs-sh-event-dock" data-sh-event-skip-cue="1" style="padding:8px 14px;flex-direction:row;align-items:center;justify-content:space-between;gap:10px;">
              <span class="igs-sh-event-hint" style="color:#d6dde8;font-size:12px;">「${escapeHtml(eventStageOverlay.title || '现场决断')}」含本段决断选项，阅读至末页即可展开</span>
              <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="jump-event-choices" style="height:28px;padding:0 12px;font-size:11.5px;">跳至末页做决断 →</button>
            </div>
                `;
            } else if (showCombatPrompt && pendingStoryCombat) {
                dockHtml = `
            <div class="igs-sh-event-dock" data-sh-combat-prompt="1" style="border-left-color:#d86657;">
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title" style="color:#f8d4ce;">⚔ 遭遇敌情 · ${escapeHtml(pendingStoryCombat.encounterTitle || '荒原遇敌')}</div>
                <span class="igs-sh-event-hint">${escapeHtml(pendingStoryCombat.destName || '探险现场')}</span>
              </div>
              <div style="font-size:12.5px;line-height:1.6;color:#ded7c8;">
                前方出现敌对目标：<strong style="color:#f5d8b2;">${escapeHtml(
                    Array.isArray(pendingStoryCombat.enemies) && pendingStoryCombat.enemies.length
                        ? pendingStoryCombat.enemies.map((e) => e.name).join('、')
                        : (pendingStoryCombat.enemyName || '废土敌对目标'),
                )}</strong>。剧情已推进至交战节点，是否立即进入战斗？
              </div>
              <div class="igs-sh-custom-row" style="justify-content:flex-end;">
                <button type="button" class="igs-sh-btn" data-sh-action="dismiss-combat-prompt" data-combat-id="${escapeHtml(pendingStoryCombat.combatId || '')}">暂缓，留在剧情</button>
                <button type="button" class="igs-sh-btn" data-warn="1" data-sh-action="start-story-combat">⚔ 立即迎战 →</button>
              </div>
            </div>
                `;
            }
            syncNativeEventDockSlot(ov, dockHtml, { layout: dockLayout });

            const hungerStatus = auth ? getPrologueHungerStatus(auth) : null;
            const showPrologueHunger = Boolean(
                ov
                && !isEmbeddedOverlay(ov)
                && !subModalOpen
                && auth
                && !unlock.unlocked
                && (auth.started || auth.camp?.established === false)
                && hungerStatus?.active
                && !prologuePending,
            );
            const hasTransientOverlay = Boolean(showPrologueHunger || prologuePending || turnPending || establishBanner || outcomeModal);
            const el = hasTransientOverlay ? ensureModalRoot() : root;
            if (!el) return;
            const nextVisible = hasTransientOverlay ? '1' : '0';
            if (el.getAttribute('data-visible') !== nextVisible) {
                el.setAttribute('data-visible', nextVisible);
            }
            if (!hasTransientOverlay) {
                if (el.innerHTML) el.innerHTML = '';
                return;
            }

            let nextHtml = '';
            if (prologuePending) {
                const p = prologuePending.protagonist || {};
                const scenNames = { open_wasteland: '开放式废土序章', shelter: '旧砖窑营火', caravan: '翻覆商队残部', ruin_outpost: '旧哨站废墟' };
                const diffNames = { relaxed: '休整模式', standard: '标准求生', hard: '焦土硬核' };
                const isErr = prologuePending.status === 'error';
                const waitBgUrl = HUD_HERO_BG || matchSurvivalBackground({ scene: '旧国道废墟', time: '清晨', weather: '灰烬阴天' }, { campEstablished: false })?.url || '';
                nextHtml = `
              <div class="igs-sh-prologue-wait" data-prologue-status="${isErr ? 'error' : 'generating'}">
                ${waitBgUrl ? `<img class="igs-sh-pw-bg" ${bgImgSrcAttrs(waitBgUrl)} alt="" decoding="async" />` : ''}
                <div class="igs-sh-pw-card">
                  <div class="igs-sh-pw-portrait">
                    ${prologuePending.portraitUrl ? `<img src="${escapeHtml(prologuePending.portraitUrl)}" alt="${escapeHtml(p.name || '主角')}" />` : ''}
                  </div>
                  <div class="igs-sh-pw-info">
                    <div class="igs-sh-pw-eyebrow">
                      ${shelterCrestImg(22, 'igs-sh-crest')}
                      <span>灰烬纪元 · 第 1 天</span>
                    </div>
                    <h2 class="igs-sh-pw-title">${escapeHtml(p.name || '林野')} · ${escapeHtml(p.occupation || '幸存者')}</h2>
                    <div class="igs-sh-pw-meta">
                      <div>${escapeHtml(scenNames[prologuePending.scenario] || prologuePending.scenario || '开放式废土序章')} · ${escapeHtml(diffNames[prologuePending.difficulty] || prologuePending.difficulty || '标准求生')}</div>
                      ${p.trait ? `<div>${escapeHtml(p.trait)}</div>` : ''}
                    </div>
                    ${isErr ? `
                      <div class="igs-sh-pw-error">${escapeHtml(prologuePending.error || '未能启程')}</div>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="retry-prologue">重试</button>
                        <button type="button" class="igs-sh-btn" data-sh-action="reopen-creator">返回档案</button>
                      </div>
                    ` : `
                      <div class="igs-sh-pw-track"><div class="igs-sh-pw-bar"></div></div>
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                        <span class="igs-sh-pw-status">${escapeHtml(p.name || '林野')}正踏入废土…</span>
                        <button type="button" class="igs-sh-btn" style="height:26px;font-size:11px;opacity:0.75;" data-sh-action="reopen-creator">返回档案</button>
                      </div>
                    `}
                  </div>
                </div>
              </div>
            `;
            } else {
                const inputCampName = String(establishDraft.campName || '');
                const previewCampName = inputCampName.trim() || '灰烬避难所';
                const defaultTerrainNote = establishDraft.terrainNote !== ''
                    ? establishDraft.terrainNote
                    : (auth?.camp?.terrainNote || '');
                const previewTerrain = establishModalOpen
                    ? compileInitialCampTerrain({
                        campName: previewCampName,
                        terrainDesc: defaultTerrainNote,
                        storyExcerpt: String(lastView?.snapshot?.currentBody || '').slice(0, 240),
                    })
                    : null;
                const hungerBadge = showPrologueHunger ? resolvePrologueHungerBadge(hungerStatus) : null;
                const hungerWarnText = showPrologueHunger
                    ? (hungerStatus.urgentWarning
                        || (hungerStatus.rations <= 0 || hungerStatus.starving
                            ? '随身口粮告急！饥饿感正持续上升，必须尽快找到同伴并选定根据地扎营！'
                            : (hungerStatus.rations <= 1
                                ? '随身口粮仅剩最后 1 份，务必尽快寻找同伴并确立根据地！'
                                : '废土流亡序章：口粮随回合消耗，请尽快寻得同伴并选定地貌扎营。')))
                    : '';
                const pendingLeadText = turnPending
                    ? (turnPending.status === 'error'
                        ? `未能进入「${turnPending.title || '现场'}」· ${turnPending.error || '请重试'}`
                        : (turnPending.activityText
                            || (turnPending.actorName
                                ? `${turnPending.actorName}正在处理「${turnPending.title || '营地事务'}」`
                                : `正在处理「${turnPending.title || '营地事务'}」`)))
                    : '';
                nextHtml = `
          ${showPrologueHunger ? `
            <div class="igs-sh-prologue-hunger" data-prologue-hunger-bar="1" data-tone="${escapeHtml(hungerBadge.tone)}" data-rations="${hungerStatus.rations}" data-hunger="${hungerStatus.hunger}">
              <div class="igs-sh-ph-top">
                <span class="igs-sh-ph-rations">随身口粮 ${hungerStatus.rations}/${hungerStatus.maxRations}</span>
                <span class="igs-sh-ph-badge" data-hunger-badge="${escapeHtml(hungerBadge.tone)}">${escapeHtml(hungerBadge.label)}</span>
              </div>
              <div class="igs-sh-ph-meter">
                <span>饥饿度</span>
                <div class="igs-sh-ph-track"><div class="igs-sh-ph-fill" style="width:${Math.max(0, Math.min(100, hungerStatus.hunger))}%"></div></div>
                <span class="igs-sh-ph-pct">${hungerStatus.hunger}%</span>
              </div>
              <div class="igs-sh-ph-warn">${escapeHtml(hungerWarnText)}</div>
            </div>
          ` : ''}

          ${turnPending ? `
            <div class="igs-sh-banner" data-turn-pending="${escapeHtml(turnPending.status || 'generating')}">
              <span class="igs-sh-activity-lead">
                <span class="igs-sh-activity-dot" aria-hidden="true"></span>
                <span>${escapeHtml(pendingLeadText)}</span>
              </span>
              <span class="igs-sh-banner-actions">
                ${turnPending.status === 'error' && typeof turnPending.onRetry === 'function'
                    ? '<button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="retry-turn-pending">重试</button>'
                    : ''}
                ${turnPending.status === 'error'
                    ? '<button type="button" class="igs-sh-btn" data-sh-action="dismiss-turn-pending">关闭</button>'
                    : '<button type="button" class="igs-sh-btn" style="height:26px;padding:0 9px;font-size:11px;opacity:0.72;" data-sh-action="dismiss-turn-pending" title="收起提示">×</button>'}
              </span>
            </div>
          ` : ''}

          ${establishBanner ? `
            <div class="igs-sh-banner">
              <span>据点「${escapeHtml(establishBanner.campName)}」已解锁建设</span>
              <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="go-camp">进入据点</button>
              <button type="button" class="igs-sh-btn" data-sh-action="dismiss-banner">留下</button>
            </div>
          ` : ''}

          ${outcomeModal ? (() => {
              const out = outcomeModal;
              const tone = out.badgeTone || 'good';
              const artFallback = getOutcomeIllustrationSpec({ kind: out.kind || 'event', title: out.title });
              const heroUrl = out.imageUrl || artFallback.url;
              const heroPos = out.imagePosition || artFallback.focalPos || '50% 54%';
              const detailLines = Array.isArray(out.detailLines) ? out.detailLines.filter(Boolean) : [];
              const chips = Array.isArray(out.chips) ? out.chips.filter(Boolean) : [];
              return `
            <div class="igs-sh-modal-backdrop" data-sh-outcome-modal="1">
              <div class="igs-sh-outcome-modal" data-tone="${escapeHtml(tone)}">
                <div class="igs-sh-outcome-hero">
                  <img ${bgImgSrcAttrs(heroUrl)} alt="${escapeHtml(out.title || '事件结果')}" style="object-position:${escapeHtml(heroPos)};" decoding="async" draggable="false" />
                  <div class="igs-sh-outcome-vignette" aria-hidden="true"></div>
                  <div class="igs-sh-outcome-bar">
                    <span class="igs-sh-outcome-badge" data-tone="${escapeHtml(tone)}">${escapeHtml(out.badgeLabel || '处置落定')}</span>
                    <button type="button" class="igs-sh-btn" data-sh-action="close-outcome-modal">× 关闭</button>
                  </div>
                  <div class="igs-sh-outcome-title">
                    <h3>${escapeHtml(out.title || '营地战报')}</h3>
                    ${out.subtitle ? `<div class="igs-sh-outcome-sub">${escapeHtml(out.subtitle)}</div>` : ''}
                  </div>
                </div>
                <div class="igs-sh-outcome-body">
                  <div class="igs-sh-outcome-text">${escapeHtml(out.outcomeText || '')}</div>
                  ${detailLines.length ? `
                    <div class="igs-sh-outcome-notes">
                      ${detailLines.map((line) => `<div>• ${escapeHtml(line)}</div>`).join('')}
                    </div>
                  ` : ''}
                  ${chips.length ? `
                    <div class="igs-sh-settle-list">
                      ${chips.map((c) => `<span class="igs-sh-settle-chip" data-tone="${escapeHtml(c.tone || 'accent')}">${escapeHtml(c.label || '')}</span>`).join('')}
                    </div>
                  ` : ''}
                  <div class="igs-sh-outcome-foot">
                    ${Number.isInteger(out.storyOutcomeOrdinal) && out.storyOutcomeOrdinal >= 1
                        ? '<button type="button" class="igs-sh-btn" data-sh-action="open-outcome-story">查看完整剧情 →</button>'
                        : ''}
                    <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="close-outcome-modal">收下报告</button>
                  </div>
                </div>
              </div>
            </div>
              `;
          })() : ''}
        `;
            }
            if (el.innerHTML !== nextHtml) {
                el.innerHTML = nextHtml;
                if (survivalBgCache) {
                    survivalBgCache.hydrateContainer(el);
                }
            }
        } finally {
            isRendering = false;
        }
    }

    async function handleActionClick(ev) {
        const btn = ev.target?.closest?.('[data-sh-action]');
        if (!btn) {
            if (ev.target?.hasAttribute?.('data-sh-outcome-modal') && outcomeModal) {
                const prev = outcomeModal;
                outcomeModal = null;
                render();
                if (typeof prev.onClose === 'function') await prev.onClose();
            }
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        const action = btn.getAttribute('data-sh-action');

        if (action === 'enter-fullscreen') {
            if (typeof onEnterFullscreen === 'function') await onEnterFullscreen();
            return;
        }
        if (action === 'open-hero-bag') {
            if (typeof onOpenHeroBag === 'function') await onOpenHeroBag();
            return;
        }
        if (action === 'dismiss-combat-prompt') {
            const cId = String(btn.getAttribute('data-combat-id') || '').trim();
            if (cId) dismissedCombatIds.add(cId);
            render();
            return;
        }
        if (action === 'start-story-combat') {
            const auth = lastView?.preview || lastView?.authoritative || null;
            const activeLedExp = Object.values(auth?.expeditions?.byId || {}).find((e) => e && e.status === 'active' && e.mode === 'led') || null;
            const encounter = extractPendingStoryCombat(lastView, activeLedExp);
            if (encounter?.combatId) dismissedCombatIds.add(String(encounter.combatId));
            render();
            if (encounter && typeof onStartCombat === 'function') {
                await onStartCombat(encounter);
            }
            return;
        }
        if (action === 'dismiss-banner') {
            if (autoJumpTimer != null) { clearTimeout(autoJumpTimer); autoJumpTimer = null; }
            establishBanner = null;
            render();
            return;
        }
        if (action === 'go-camp') {
            if (autoJumpTimer != null) { clearTimeout(autoJumpTimer); autoJumpTimer = null; }
            establishBanner = null;
            eventStageOverlay = null;
            if (typeof onOpenCampMain === 'function') await onOpenCampMain({ primaryMode: true });
            const ov = getActiveOverlay();
            if (ov && !isEmbeddedOverlay(ov) && typeof onCloseReader === 'function') {
                await onCloseReader();
            }
            render();
            return;
        }
        if (action === 'recover') {
            if (typeof onRecoverZeroLayer === 'function') await onRecoverZeroLayer();
            await refresh();
            return;
        }
        if (action === 'open-establish') {
            const auth = lastView?.preview || lastView?.authoritative || null;
            const unlock = getCampUnlockStatus(auth);
            if (unlock.isPrologueFlow && !unlock.hasCompanion) {
                try { global?.toastr?.info?.('须先找到至少 1 名同伴，再确定根据地解锁据点建设', '尚无同伴'); } catch { /* ignore */ }
                return;
            }
            establishDraft = {
                campName: '',
                terrainNote: String(auth?.camp?.terrainNote || '').trim(),
            };
            dismissedEstablishTurnKey = '';
            establishing = false;
            establishModalOpen = true;
            readerIsLastPage = true;
            render();
            return;
        }
        if (action === 'close-establish') {
            if (establishing) return;
            establishModalOpen = false;
            const turnCountNow = lastView?.snapshot?.turns?.length || 0;
            dismissedEstablishTurnKey = String(lastView?.snapshot?.headTurnId || currentReaderMessageId || turnCountNow || '');
            render();
            return;
        }
        if (action === 'confirm-establish') {
            if (establishing) return;
            const auth = lastView?.preview || lastView?.authoritative || null;
            const unlock = getCampUnlockStatus(auth);
            if (unlock.isPrologueFlow && !unlock.hasCompanion) {
                establishModalOpen = false;
                try { global?.toastr?.info?.('须先找到至少 1 名同伴，才可正式建立并解锁据点', '据点建设未解锁'); } catch { /* ignore */ }
                render();
                return;
            }
            const nameEl = eventDockSlot?.querySelector?.('[data-sh-est="name"]') || root?.querySelector?.('[data-sh-est="name"]');
            const campName = String(nameEl?.value || establishDraft.campName || '灰烬避难所').trim() || '灰烬避难所';
            const terrainNote = resolveCurrentTerrainHint();
            const storyExcerpt = String(lastView?.snapshot?.currentBody || '').slice(0, 320);
            establishing = true;
            render();
            let compiledTerrain = null;
            try {
                if (regionDirector && typeof regionDirector.generateInitialTerrain === 'function') {
                    const gen = await regionDirector.generateInitialTerrain({
                        campName,
                        terrainDesc: terrainNote,
                        storyExcerpt,
                        seed: auth?.startConfig?.seed || campName,
                    });
                    if (gen && gen.ok && gen.terrain && gen.terrain.terrainId) {
                        compiledTerrain = gen.terrain;
                    }
                }
            } catch { /* fallback to deterministic compiler */ }
            if (!compiledTerrain) {
                compiledTerrain = compileInitialCampTerrain(
                    { campName, terrainDesc: terrainNote, storyExcerpt },
                    { seed: auth?.startConfig?.seed || campName },
                );
            }
            establishing = false;
            establishModalOpen = false;
            if (typeof onEstablishCamp === 'function') {
                await onEstablishCamp({
                    campName,
                    terrainNote,
                    terrainId: compiledTerrain.terrainId,
                    terrain: compiledTerrain,
                });
            }
            if (typeof onOpenCampMain === 'function') await onOpenCampMain({ primaryMode: true });
            if (typeof onCloseReader === 'function') await onCloseReader();
            render();
            return;
        }
        if (action === 'pick-event-choice') {
            const idx = Number(btn.getAttribute('data-choice-idx'));
            const prevOverlay = eventStageOverlay;
            const choice = prevOverlay?.choices?.[idx] || null;
            const fn = prevOverlay?.onSubmitAction;
            if (choice && typeof fn === 'function') {
                eventStageOverlay = null;
                render();
                const res = await fn({
                    kind: 'choice',
                    type: choice.type === 'advance' ? 'advance' : 'settle',
                    choiceIdx: idx,
                    choiceId: choice.id,
                    linkedChoiceId: choice.linkedChoiceId || null,
                    label: choice.label,
                    desc: choice.desc || '',
                    actionText: choice.actionText || '',
                    presetOutcome: choice.presetOutcome || '',
                    presetEffectsSpec: choice.presetEffectsSpec || '',
                    cost: choice.cost || null,
                    effects: choice.effects || null,
                    check: choice.check || null,
                    intelAdvantage: Boolean(choice.intelAdvantage),
                    text: choice.actionText || choice.label,
                });
                if (res && res.ok === false && !eventStageOverlay) {
                    eventStageOverlay = prevOverlay;
                    render();
                }
            }
            return;
        }
        if (action === 'close-outcome-modal') {
            const prev = outcomeModal;
            outcomeModal = null;
            render();
            if (prev && typeof prev.onClose === 'function') await prev.onClose();
            return;
        }
        if (action === 'open-outcome-story') {
            const prev = outcomeModal;
            outcomeModal = null;
            render();
            if (prev && typeof prev.onOpenStory === 'function') await prev.onOpenStory(prev);
            return;
        }
        if (action === 'submit-event-custom') {
            const inputEl = eventDockSlot?.querySelector?.('[data-sh-event-custom="1"]')
                || root?.querySelector?.('[data-sh-event-custom="1"]');
            const customText = String(inputEl?.value || '').trim();
            if (!customText) {
                try { inputEl?.focus?.(); } catch { /* ignore */ }
                return;
            }
            const fn = eventStageOverlay?.onSubmitAction;
            if (typeof fn === 'function') {
                eventStageOverlay = null;
                render();
                await fn({ kind: 'custom', choiceId: 'custom', label: customText.slice(0, 24), desc: '', text: customText });
            }
            return;
        }
        if (action === 'confirm-event-outcome') {
            const fn = eventStageOverlay?.onConfirmOutcome;
            eventStageOverlay = null;
            render();
            if (typeof fn === 'function') await fn();
            return;
        }
        if (action === 'retry-event-segment') {
            const fn = eventStageOverlay?.onRetry;
            eventStageOverlay = null;
            render();
            if (typeof fn === 'function') await fn();
            return;
        }
        if (action === 'force-resolve-event') {
            const fn = eventStageOverlay?.onForceResolve;
            eventStageOverlay = null;
            render();
            if (typeof fn === 'function') await fn();
            return;
        }
        if (action === 'abandon-event') {
            const prevOverlay = eventStageOverlay;
            const fn = prevOverlay?.onAbandon;
            eventStageOverlay = null;
            render();
            if (typeof fn === 'function') {
                const res = await fn();
                if (res && res.ok === false) {
                    if (!eventStageOverlay && prevOverlay) {
                        eventStageOverlay = prevOverlay;
                        render();
                    }
                    try { global?.toastr?.error?.(res.message || '放弃结算失败，请重试', '放弃失败'); } catch { /* ignore */ }
                }
            }
            return;
        }
        if (action === 'retry-prologue') {
            if (typeof onRetryPrologue === 'function') void Promise.resolve(onRetryPrologue()).catch(() => {});
            return;
        }
        if (action === 'jump-event-choices') {
            const ov = getActiveOverlay();
            const skipBtn = ov?.querySelector?.('#igs-btn-skip-end');
            if (skipBtn && typeof skipBtn.click === 'function') {
                skipBtn.click();
            } else {
                readerIsLastPage = true;
                render();
            }
            return;
        }
        if (action === 'dismiss-turn-pending') {
            const onDismiss = turnPending && typeof turnPending.onDismiss === 'function' ? turnPending.onDismiss : null;
            turnPending = null;
            if (onDismiss) { try { onDismiss(); } catch { /* ignore */ } }
            render();
            return;
        }
        if (action === 'retry-turn-pending') {
            const retryFn = turnPending && typeof turnPending.onRetry === 'function' ? turnPending.onRetry : null;
            if (retryFn) void Promise.resolve(retryFn()).catch(() => {});
            return;
        }
        if (action === 'reopen-creator') {
            const prev = prologuePending;
            prologuePending = null;
            if (typeof onCloseReader === 'function') await onCloseReader({ silent: true });
            render();
            if (typeof onReopenCreator === 'function') {
                await onReopenCreator({
                    scenario: prev?.scenario || 'open_wasteland',
                    difficulty: prev?.difficulty || 'standard',
                });
            }
        }
    }

    async function prewarmMemberSprites(state) {
        if (!spriteProvider || !state?.survivors?.byId) return;
        const list = Object.values(state.survivors.byId).filter((s) => s && (s.status === 'member' || s.status === 'wild')).slice(0, 4);
        for (const s of list) {
            try { await spriteProvider.resolveAsync(s.name || s.id, '平和', { survivor: s }); } catch { /* ignore */ }
        }
    }

    async function refresh() {
        if (destroyed || typeof replayCampWithDrafts !== 'function') return;
        const view = await replayCampWithDrafts();
        if (destroyed || !view || view.ok !== true) return;
        lastView = view;
        const authUnlock = getCampUnlockStatus(view.authoritative);
        const prevUnlock = getCampUnlockStatus(view.preview);
        const nowEst = authUnlock.unlocked || prevUnlock.unlocked;

        await prewarmMemberSprites(view.preview || view.authoritative);

        const ov = getActiveOverlay();
        if (wasEstablished === false && nowEst === true && ov && !isEmbeddedOverlay(ov)) {
            const campName = view.preview?.camp?.name || view.authoritative?.camp?.name || '灰烬避难所';
            establishBanner = { campName };
            if (autoJumpTimer != null) clearTimeout(autoJumpTimer);
            autoJumpTimer = setTimeout(async () => {
                autoJumpTimer = null;
                if (destroyed || !establishBanner) return;
                establishBanner = null;
                if (typeof onCloseReader === 'function') await onCloseReader();
                if (typeof onOpenCampMain === 'function') await onOpenCampMain({ primaryMode: true });
                render();
            }, 2200);
            autoJumpTimer?.unref?.();
        }
        wasEstablished = nowEst;
        render();
        if (typeof onStateSynced === 'function') {
            try { onStateSynced(view); } catch { /* ignore */ }
        }
    }

    function isOwnNode(node) {
        if (!node) return false;
        if (root && (node === root || (typeof root.contains === 'function' && root.contains(node)))) return true;
        if (toolbarSlot && (node === toolbarSlot || (typeof toolbarSlot.contains === 'function' && toolbarSlot.contains(node)))) return true;
        if (eventDockSlot && (node === eventDockSlot || (typeof eventDockSlot.contains === 'function' && eventDockSlot.contains(node)))) return true;
        return false;
    }

    let subModalTracked = false;
    function startObserving() {
        const d = doc();
        if (!d || typeof MutationObserver !== 'function') return;
        observer = new MutationObserver((records) => {
            if (destroyed || isRendering) return;
            if (Array.isArray(records) && records.length > 0 && records.every((r) => isOwnNode(r.target))) {
                return;
            }
            const activeOv = getActiveOverlay();
            const nowOv = Boolean(activeOv);
            const nowEmbedded = isEmbeddedOverlay(activeOv);
            const nowSubModal = Boolean(
                d.getElementById('igs-record-panel')
                || d.getElementById('igs-combat-deck-panel')
                || d.getElementById('igs-toc-panel')
                || activeOv?.classList?.contains?.('igs-turn-index-open')
                || activeOv?.classList?.contains?.('igs-record-screen-open')
                || d.querySelector?.('.igs-turn-index-open, .igs-record-screen-open'),
            );
            const locLabelText = activeOv?.querySelector?.('#igs-status-hud .igs-hud-location-label')?.textContent || '';
            const authForLoc = lastView?.preview || lastView?.authoritative || null;
            const unlockedForLoc = Boolean(authForLoc && getCampUnlockStatus(authForLoc).unlocked);
            const customCampForLoc = unlockedForLoc ? String(authForLoc?.camp?.name || '').trim() : '';
            const needsLocRewrite = Boolean(
                locLabelText && (
                    /旧砖窖/.test(locLabelText)
                    || (customCampForLoc && /(?:旧砖窑(?:避难所|营地|高地)?|灰烬避难所)/.test(locLabelText))
                ),
            );
            if (nowOv !== overlayTracked || nowEmbedded !== overlayEmbeddedTracked) {
                overlayTracked = nowOv;
                overlayEmbeddedTracked = nowEmbedded;
                subModalTracked = nowSubModal;
                if (nowOv) void refresh();
                else render();
            } else if (nowSubModal !== subModalTracked || needsLocRewrite) {
                subModalTracked = nowSubModal;
                render();
            } else if (
                nowOv
                && (
                    (wantToolbarSlot && !d.getElementById(IGS_TOOLBAR_SLOT_ID))
                    || (wantEventDockSlot && !d.getElementById(IGS_EVENT_DOCK_SLOT_ID))
                )
            ) {
                render();
            }
        });
        observer.observe(d.documentElement || d.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    }

    if (logicalSource && typeof logicalSource.subscribe === 'function') {
        offSource = logicalSource.subscribe(() => { void refresh(); });
    }
    startObserving();

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        if (autoJumpTimer != null) { clearTimeout(autoJumpTimer); autoJumpTimer = null; }
        if (observer) { try { observer.disconnect(); } catch { /* ignore */ } observer = null; }
        if (typeof offSource === 'function') { try { offSource(); } catch { /* ignore */ } offSource = null; }
        removeToolbarSlot();
        removeEventDockSlot();
        if (root) {
            root.removeEventListener('click', handleActionClick);
            root.removeEventListener('input', handleRootInput);
            root.remove();
            root = null;
        }
    }

    function setProloguePending(next) {
        prologuePending = next && typeof next === 'object' ? { ...next } : null;
        render();
        return { ok: true, pending: Boolean(prologuePending) };
    }

    function setTurnPending(next) {
        turnPending = next && typeof next === 'object' ? { ...next } : null;
        render();
        return { ok: true, pending: Boolean(turnPending) };
    }

    function setEventStageOverlay(next) {
        eventStageOverlay = next && typeof next === 'object' ? { ...next } : null;
        if (eventStageOverlay) {
            readerIsLastPage = true;
            if (eventStageOverlay.targetOrdinal != null) {
                currentReaderMessageId = Number(eventStageOverlay.targetOrdinal);
            }
        }
        render();
        return { ok: true, active: Boolean(eventStageOverlay) };
    }

    function setReaderLastPage(flag, meta = null) {
        const nextVal = Boolean(flag);
        const nextMsgId = meta && meta.messageId != null ? Number(meta.messageId) : currentReaderMessageId;
        const changed = readerIsLastPage !== nextVal || currentReaderMessageId !== nextMsgId;
        readerIsLastPage = nextVal;
        if (Number.isFinite(nextMsgId)) currentReaderMessageId = nextMsgId;
        // 若事件选项浮层或战斗提示处于激活态，即使 isLastPage 数值未变（如从内嵌切到全屏单页）也必须重绘
        if (eventStageOverlay || changed) render();
    }

    function showOutcomeModal(next) {
        outcomeModal = next && typeof next === 'object' ? { ...next } : null;
        render();
        return { ok: true, visible: Boolean(outcomeModal) };
    }

    function dismissOutcomeModal() {
        outcomeModal = null;
        render();
        return { ok: true };
    }

    return {
        refresh,
        setProloguePending,
        setTurnPending,
        setEventStageOverlay,
        showOutcomeModal,
        dismissOutcomeModal,
        setReaderLastPage,
        getEventStageOverlay: () => eventStageOverlay,
        destroy,
        getState: () => ({
            visible: Boolean(prologuePending || turnPending || establishBanner || establishModalOpen || eventStageOverlay || outcomeModal),
            established: wasEstablished,
            prologuePending: Boolean(prologuePending),
            turnPending: Boolean(turnPending),
            eventStageActive: Boolean(eventStageOverlay),
            outcomeModalActive: Boolean(outcomeModal),
        }),
    };
}
