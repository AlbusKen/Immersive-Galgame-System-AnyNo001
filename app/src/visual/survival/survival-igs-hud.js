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
    getWelcomeHeroUrl,
    shelterCrestImg,
} from './camp-panel-icons.js';

export const IGS_HUD_STYLE_ID = 'igs-survival-igs-hud-style';
export const IGS_HUD_ROOT_ID = 'igs-survival-igs-hud';
export const IGS_TOOLBAR_SLOT_ID = 'igs-survival-toolbar-slot';
export const IGS_EVENT_DOCK_SLOT_ID = 'igs-survival-event-dock-slot';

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
/* 原生读屏：只替换生存版默认锈铁皮肤，用户另选的皮肤仍由 IGS 管理。 */
html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"] {
  --gutter: clamp(20px, 7.5%, 144px);
  left: 0; right: 0; bottom: 0; width: auto; transform: none;
  min-height: min(210px, 65%); max-height: min(300px, 85%); height: min(244px, 70%);
  padding: 30px var(--gutter) 24px; border: 0; border-radius: 0; box-shadow: none;
  background: linear-gradient(to top, rgba(6,9,13,0.94), rgba(6,9,13,0.72) 62%, transparent);
  backdrop-filter: none; -webkit-backdrop-filter: none;
}
html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"][data-igs-auto-h] { height: auto; }
html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"]::before,
html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"]::after,
html.igs-survival-active #igs-overlay[data-igs-dialog-skin="wasteland-rust"] .igs-option-bubble::before,
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-avatar-frame::after { content: none; }
html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"] #igs-speaker {
  position: static; width: max-content; max-width: 100%; height: auto; line-height: 1.1;
  font-family: ${IGS_UI_FONT_SERIF} !important; font-size: clamp(24px, 2.5vw, 38px); font-weight: 500;
  letter-spacing: .26em; color: #f0ebe1 !important; text-shadow: 0 3px 22px rgba(0,0,0,.9);
  padding: 0 0 13px; margin: 0 0 14px; min-width: min(148px, 100%);
  background: linear-gradient(90deg, rgba(224,168,96,.72), rgba(236,230,218,.22) 64%, transparent) left bottom / 148px 1px no-repeat;
}
html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"] #igs-text {
  line-height: 1.75 !important; color: #e2e5e7 !important; letter-spacing: .04em;
  text-shadow: 0 2px 14px rgba(4,7,11,.94), 0 1px 3px rgba(0,0,0,.88) !important;
}
html.igs-survival-active #igs-overlay #igs-input {
  background: linear-gradient(90deg, rgba(184,210,232,.3), transparent) left bottom / 100% 1px no-repeat;
  color: #e2e5e7; border-radius: 0;
}
html.igs-survival-active #igs-overlay #igs-send-btn { background: none; color: #e2dcd0; letter-spacing: .16em; }
html.igs-survival-active #igs-overlay #igs-send-btn:hover { color: #fff; }

/* 工具栏保留 IGS 的显隐、分组、固定及快捷键，使用按钮自身的动态提示作标签。 */
html.igs-survival-active #igs-overlay.igs-toolbar-top #igs-toolbar-layer { top: 3.8%; right: 3.75%; max-width: 92%; }
html.igs-survival-active #igs-overlay #igs-ctrl-bar,
html.igs-survival-active #igs-overlay #igs-dialog-bar { background: none; border: 0; box-shadow: none; }
html.igs-survival-active #igs-overlay #igs-ctrl-bar::before,
html.igs-survival-active #igs-overlay #igs-ctrl-bar .igs-icon-btn[aria-pressed="true"]::before { content: none; }
html.igs-survival-active #igs-overlay #igs-ctrl-bar :is(#igs-bar-btns, #igs-bar-pinned),
html.igs-survival-active #igs-overlay #igs-dialog-bar {
  min-width: 0; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; justify-content: safe flex-end;
}
html.igs-survival-active #igs-overlay #igs-ctrl-bar #igs-bar-pinned { flex-shrink: 1; }
html.igs-survival-active #igs-overlay :is(#igs-ctrl-bar, #igs-dialog-bar) .igs-icon-btn,
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn {
  appearance: none; cursor: pointer; border: 0; box-shadow: none; background: none;
  color: rgba(232,226,214,.68); font: 400 13px/1.4 ${IGS_UI_FONT_SANS}; letter-spacing: .14em;
  width: auto; min-width: 0; height: 30px; padding: 0 clamp(5px, .75vw, 14px);
  text-shadow: 0 2px 12px rgba(0,0,0,.9); white-space: nowrap; transition: color .18s;
}
html.igs-survival-active #igs-overlay :is(#igs-ctrl-bar, #igs-dialog-bar) .igs-icon-btn:enabled { opacity: 1; }
html.igs-survival-active #igs-overlay :is(#igs-ctrl-bar, #igs-dialog-bar) .igs-icon-btn svg,
html.igs-survival-active #igs-overlay #igs-status-hud button svg,
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-location-icon { display: none; }
html.igs-survival-active #igs-overlay :is(#igs-ctrl-bar, #igs-dialog-bar) .igs-icon-btn::after {
  content: attr(title); position: static; height: auto; transform: none;
  max-width: 6em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
html.igs-survival-active #igs-overlay #igs-ctrl-bar [data-act="toggle-bar"]::after { content: '菜单'; }
html.igs-survival-active #igs-overlay :is(#igs-ctrl-bar, #igs-dialog-bar) [data-act="first-turn"]::after { content: '目录'; }
html.igs-survival-active #igs-overlay #igs-dialog-bar [data-act="skip-end"]::after { content: '跳至末句'; }
html.igs-survival-active #igs-overlay :is(#igs-ctrl-bar, #igs-dialog-bar) .igs-icon-btn:is(:hover,:focus-visible,[aria-pressed="true"]),
#${IGS_TOOLBAR_SLOT_ID} .igs-st-btn:is(:hover,:focus-visible) { background: none; color: #fff; }
#${IGS_TOOLBAR_SLOT_ID} { display: inline-flex; flex: none; align-items: center; pointer-events: auto; }
#${IGS_TOOLBAR_SLOT_ID}[hidden] { display: none; }

/* 原生状态栏，保留位置、折叠、资料菜单和指标数据。 */
html.igs-survival-active #igs-overlay #igs-status-hud:not([hidden]) {
  width: min(370px, 92%); min-width: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none;
  background: radial-gradient(ellipse at 35% 40%, rgba(6,9,13,.62), transparent 75%);
  color: #e2dcd0; text-shadow: 0 2px 12px #04070a; gap: 6px 14px;
}
html.igs-survival-active #igs-overlay #igs-status-hud.igs-hud-collapsed:not([hidden]) { width: 42px; }
html.igs-survival-active #igs-overlay #igs-status-hud.igs-hud-collapsed .igs-hud-toggle::after { content: '状态'; white-space: nowrap; }
html.igs-survival-active #igs-overlay #igs-status-hud:not(.igs-hud-collapsed) .igs-hud-identity { display: contents; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-avatar-frame { grid-column: 1; grid-row: 1/3; position: relative; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-avatar { border-radius: 50% !important; filter: saturate(.76); }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-entry-anchor {
  position: relative; z-index: 1; display: flex; align-items: center; gap: 10px; grid-column: 2/-1; min-width: 0;
}
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-location-label {
  font: 500 calc(17px * var(--igs-hud-scale,1))/1.4 ${IGS_UI_FONT_SERIF}; letter-spacing: .16em;
  color: #f0ebe1; text-shadow: 0 2px 12px #04070a;
}
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-emotion {
  padding: 0; border: 0; background: none; color: #9ec2d8; text-shadow: inherit;
}
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-entry-menu:not([hidden]) {
  display: flex; flex-wrap: wrap; gap: 8px; position: absolute; top: 100%; right: 0; padding: 6px;
  background: rgba(9,13,18,.94); pointer-events: auto;
}
html.igs-survival-active #igs-overlay #igs-status-hud :is(.igs-hud-entry-item, .igs-hud-entry-arrow) {
  color: #acbcc9; font-size: 12px; cursor: pointer; pointer-events: auto; padding: 4px; white-space: nowrap;
  box-shadow: none; background: none; border: 0;
}
html.igs-survival-active #igs-overlay #igs-status-hud.igs-hud-suppressed :is(.igs-hud-entry-anchor, .igs-hud-toggle) { visibility: hidden; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-entry-arrow::after { content: '资料'; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-entry-item::after { content: attr(aria-label); }
html.igs-survival-active #igs-overlay #igs-status-hud:not(.igs-hud-collapsed) .igs-hud-metrics:not(:empty) {
  display: flex; flex-direction: row; flex-wrap: wrap; grid-column: 2/-1; gap: 10px; align-items: end;
}
html.igs-survival-active #igs-overlay #igs-status-hud.igs-hud-no-avatar :is(.igs-hud-entry-anchor, .igs-hud-metrics) { grid-column: 1/-1; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-metric {
  display: grid; grid-template-columns: auto auto; flex: 1 1 72px; gap: 3px; align-items: baseline;
}
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-metric-label { color: #a2adb8; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-metric-value {
  min-width: 0; color: #e2dcd0; font-size: calc(12px * var(--igs-hud-scale,1)); font-weight: 500; text-align: right;
}
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-track {
  grid-column: 1/-1; grid-row: 2; height: 2px; border: 0; background: rgba(236,230,218,.12);
}
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-fill { background: #84adc5 !important; }
html.igs-survival-active #igs-overlay #igs-status-hud .igs-hud-metric:first-child .igs-hud-fill { background: #e2dcd0 !important; }

/* 末页选项不截获横带以外的翻页手势，始终为原生输入区保留空间。 */
#${IGS_EVENT_DOCK_SLOT_ID} {
  position: absolute; z-index: 60; left: 50%; transform: translateX(-50%);
  --dock-bottom: calc(var(--igs-dialog-h, 188px) + 44px);
  bottom: var(--dock-bottom); max-height: max(86px, calc(100% - var(--dock-bottom) - 98px));
  width: min(696px, calc(100% - 24px)); overflow-y: auto; scrollbar-width: thin;
  font-family: ${IGS_UI_FONT_SANS}; color: #e2dcd0; text-shadow: 0 2px 12px #04070a; user-select: none;
}
#${IGS_EVENT_DOCK_SLOT_ID}[data-layout="galgame"] { pointer-events: none; }
#${IGS_EVENT_DOCK_SLOT_ID} :is(button,input) { pointer-events: auto; }
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-choices { display: grid; gap: 14px; }
@media (min-width: 1120px) and (min-height: 660px) {
  #${IGS_EVENT_DOCK_SLOT_ID}:has([data-sh-galgame="1"]) { left: 36.4%; bottom: calc(var(--dock-bottom) + 8vh); max-height: calc(92% - var(--dock-bottom) - 110px); }
  #${IGS_EVENT_DOCK_SLOT_ID} [data-sh-galgame="1"] .igs-sh-choice-btn { text-align: left; }
  html.igs-survival-active #igs-overlay.igs-toolbar-top #igs-toolbar-layer { max-width: 29%; }
  html.igs-survival-active #igs-overlay #igs-status-hud:not([data-igs-hud-pos]) { top: 4%; left: 3.3%; }
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-event-hint { color: #b0c1cf; font-size: 12px; }
#${IGS_EVENT_DOCK_SLOT_ID} [data-sh-event-skip-cue] { display: flex; justify-content: center; align-items: center; gap: 16px; }
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-btn {
  color: #bfccd6; font: 400 13px/1.5 ${IGS_UI_FONT_SANS}; letter-spacing: .12em; padding: 6px 12px;
  cursor: pointer; border: 0; box-shadow: none; background: none; white-space: nowrap;
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-btn:hover { color: #fff; }

/* VN 与重大决断共用同一套两端羽化的雾面、上下发丝及聚焦态。 */
html.igs-survival-active #igs-overlay[data-igs-dialog-skin="wasteland-rust"] .igs-option-bubble,
#${IGS_EVENT_DOCK_SLOT_ID} :is(.igs-sh-galgame-bar, .igs-sh-choice-btn),
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-decisions .igs-sh-btn {
  --mist: linear-gradient(90deg, transparent, rgba(12,16,22,.56) 16%, rgba(12,16,22,.62) 82%, transparent);
  --hair: linear-gradient(90deg, transparent, rgba(236,230,218,.18) 26% 74%, transparent);
  border: 0; border-radius: 0; box-shadow: none; cursor: pointer; min-height: 54px;
  background: var(--hair) center top / 96% 1px no-repeat, var(--hair) center bottom / 96% 1px no-repeat, var(--mist);
  mask-image: linear-gradient(90deg, transparent, black 12% 88%, transparent);
  backdrop-filter: none; -webkit-backdrop-filter: none; padding: 12px 11%;
  color: rgba(232,226,214,.7); text-align: center; white-space: normal; letter-spacing: .08em;
  font: 400 15px/1.5 ${IGS_UI_FONT_SANS}; text-shadow: 0 2px 12px rgba(0,0,0,.9);
}
html.igs-survival-active #igs-overlay[data-igs-dialog-skin="wasteland-rust"] .igs-option-bubble:is(:hover,:focus-visible),
#${IGS_EVENT_DOCK_SLOT_ID} :is(.igs-sh-galgame-bar, .igs-sh-choice-btn):enabled:is([data-primary="1"],[data-adv="1"],:hover,:focus-visible),
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-choices:not(:has([data-adv="1"]:enabled)) .igs-sh-choice-btn:first-child:enabled,
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-decisions .igs-sh-btn:is([data-primary="1"],:hover,:focus-visible) {
  --mist: linear-gradient(90deg, transparent, rgba(32,41,52,.78) 15%, rgba(26,34,44,.76) 84%, transparent);
  --hair: linear-gradient(90deg, transparent, rgba(236,230,218,.26) 18%, rgba(224,168,96,.72) 50%, rgba(236,230,218,.22) 82%, transparent);
  color: #f0ebe1; font-family: ${IGS_UI_FONT_SERIF}; font-weight: 500;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-btn:disabled { opacity: .48; cursor: not-allowed; }
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-label { font-size: 17px; letter-spacing: .1em; }
#${IGS_EVENT_DOCK_SLOT_ID} :is(.igs-sh-choice-desc, .igs-sh-choice-adv-tag, .igs-sh-choice-cost-tag) {
  color: #9aabba; font: 12.5px/1.55 ${IGS_UI_FONT_SANS}; letter-spacing: .04em;
}
#${IGS_EVENT_DOCK_SLOT_ID} :is(.igs-sh-choice-adv-tag, .igs-sh-choice-cost-tag) { margin-left: 12px; color: #b1cee0; }
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-choice-cost-tag[data-lack="1"] { color: #dc9385; }

/* 序章与任务是一条字幕，正文不另起面板。 */
#${IGS_HUD_ROOT_ID} .igs-sh-caption, #${IGS_HUD_ROOT_ID} .igs-sh-banner {
  display: flex; align-items: center; justify-content: center; gap: 14px;
  position: absolute; left: 50%; transform: translateX(-50%); top: 4.7%; width: max-content; max-width: 42%;
  font-size: 12.5px; letter-spacing: .1em; text-shadow: 0 2px 14px #000, 0 1px 4px #000;
  color: rgba(232,226,214,.82); background: radial-gradient(ellipse, rgba(6,9,13,.52), transparent 72%);
}
#${IGS_HUD_ROOT_ID} .igs-sh-caption[hidden] { display: none; }
#${IGS_HUD_ROOT_ID} .igs-sh-caption::before, #${IGS_HUD_ROOT_ID} .igs-sh-caption::after {
  content: ''; width: 54px; height: 1px; background: linear-gradient(90deg, transparent, rgba(236,230,218,.28));
}
#${IGS_HUD_ROOT_ID} .igs-sh-caption::after { transform: rotate(180deg); }
#${IGS_HUD_ROOT_ID} .igs-sh-caption span { white-space: nowrap; }
#${IGS_HUD_ROOT_ID} .igs-sh-quest { min-width: 0; text-overflow: ellipsis; overflow: hidden; }
#${IGS_HUD_ROOT_ID} .igs-sh-quest b { color: #9ec2d8; margin-right: 10px; font-weight: 400; }
#${IGS_HUD_ROOT_ID} :is(.igs-sh-prologue-hunger, .igs-sh-banner-actions) { display: flex; gap: 10px; align-items: center; }
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger { pointer-events: auto; font-size: 12px; }
#${IGS_HUD_ROOT_ID} .igs-sh-ph-warn {
  position: absolute; top: 100%; left: 0; width: 100%; text-align: center; padding: 8px;
  background: radial-gradient(ellipse, rgba(6,9,13,.88), transparent); visibility: hidden;
}
#${IGS_HUD_ROOT_ID} .igs-sh-prologue-hunger:is(:hover,:focus) .igs-sh-ph-warn { visibility: visible; }
#${IGS_HUD_ROOT_ID} [data-tone="warn"] { color: #e2b47e; }
#${IGS_HUD_ROOT_ID} [data-tone="critical"], #${IGS_HUD_ROOT_ID} [data-tone="bad"],
#${IGS_HUD_ROOT_ID} .igs-sh-banner[data-turn-pending="error"] { color: #df988b; }
#${IGS_HUD_ROOT_ID} .igs-sh-banner { top: 12%; pointer-events: auto; }

/* 建营、遭遇、结案与战报共用全屏暗幕。背景图固定，长文本和决策随内容滚动。 */
#${IGS_EVENT_DOCK_SLOT_ID}:has(.igs-sh-cinema), #${IGS_HUD_ROOT_ID} .igs-sh-modal-backdrop {
  position: absolute; inset: 0; width: 100%; max-height: none; transform: none; pointer-events: auto;
  overflow: auto; isolation: isolate; backdrop-filter: blur(14px) saturate(.24) brightness(.4);
  background: radial-gradient(ellipse 68% 60% at 50% 52%, rgba(14,20,28,.08), rgba(8,11,15,.78) 64%, rgba(7,10,14,.97)),
    linear-gradient(180deg, rgba(8,11,15,.94), rgba(9,13,18,.34) 28%, rgba(9,13,18,.18) 62%, rgba(8,11,15,.97));
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema {
  display: flex; flex-direction: column; align-items: center; text-align: center;
  min-height: 100%; padding: 5.7vh 5vw 7.9vh; gap: 14px; overflow-wrap: anywhere;
  color: #d4cfc4; font: 15.5px/1.92 ${IGS_UI_FONT_SANS}; letter-spacing: .06em;
  text-shadow: 0 2px 14px #04070a, 0 1px 4px #000;
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema > img {
  position: absolute; z-index: -2; left: 5%; top: 18%; width: 90%; height: 75%; object-fit: cover;
  object-position: 50% 62%; pointer-events: none; filter: saturate(.5) contrast(1.14) brightness(.9);
  mask-image: radial-gradient(ellipse 52% 48%, rgba(0,0,0,.98) 28%, rgba(0,0,0,.72) 56%, rgba(0,0,0,.16) 78%, transparent 95%);
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema::before {
  content: ''; position: absolute; z-index: -1; inset: 0 10% 56%; pointer-events: none;
  background: radial-gradient(ellipse, rgba(8,11,15,.84), rgba(8,11,15,.44) 56%, transparent 86%);
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-event-title {
  margin: 0; font: 500 clamp(30px, 3.48vw, 52px)/1.15 ${IGS_UI_FONT_SERIF}; letter-spacing: .14em; color: #f0ebe1;
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-event-title::after {
  content: ''; display: block; height: 1px; width: min(240px, 56vw); margin: 20px auto 8px;
  background: linear-gradient(90deg, transparent, rgba(236,230,218,.24) 20%, rgba(224,168,96,.72), rgba(236,230,218,.24) 80%, transparent);
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) :is(.igs-sh-outcome-badge, .igs-sh-kicker) { font-size: 12.5px; letter-spacing: .38em; }
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) :is(.igs-sh-event-diag, .igs-sh-outcome-text, .igs-sh-outcome-notes) { max-width: 670px; }
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-notes { font-size: 13px; color: #aabcc9; }
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-close { position: absolute; top: 12px; right: 2%; }
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) :is(.igs-sh-settle-list, .igs-sh-est-terrain-line) {
  display: flex; gap: 8px 20px; flex-wrap: wrap; justify-content: center; color: #9ec2d8; font-size: 13px;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-name-input {
  user-select: text; width: min(480px, 100%); height: auto; color: #f0ebe1; text-align: center; padding: 12px;
  border: 0; border-radius: 0; box-shadow: none; font: 18px/1.6 ${IGS_UI_FONT_SERIF}; letter-spacing: .1em;
  background: linear-gradient(90deg, transparent, rgba(236,230,218,.45), transparent) center bottom / 100% 1px no-repeat;
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-est-name-input::placeholder { color: #b8c3cd; font: 13px ${IGS_UI_FONT_SANS}; }
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema .igs-sh-decisions {
  display: flex; gap: 3vw; justify-content: center; width: min(1188px, 100%); margin-top: auto; padding-top: 18px;
}
:is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema .igs-sh-decisions button {
  flex: 1; max-width: 572px; min-height: 90px; padding: 16px 5%; font-size: 19px; font-family: ${IGS_UI_FONT_SERIF};
}
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-cinema .igs-sh-choices + .igs-sh-decisions { margin-top: 0; }
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-cinema .igs-sh-choice-label { font-size: inherit; }
#${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-cinema .igs-sh-choice-desc { margin-top: 8px; }
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-modal { pointer-events: none; }
#${IGS_HUD_ROOT_ID} .igs-sh-outcome-modal > :not(img) { pointer-events: auto; }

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
  padding: 22px 26px;
}
#${IGS_HUD_ROOT_ID} .igs-sh-pw-portrait {
  aspect-ratio: 3 / 4;
  mask-image: linear-gradient(black 60%, transparent);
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
@media (max-width: 1100px) {
  #${IGS_HUD_ROOT_ID} .igs-sh-caption { top: 116px; max-width: 90%; }
  #${IGS_HUD_ROOT_ID} .igs-sh-banner { top: 144px; max-width: 92%; }
}
@media (max-width: 720px), (max-height: 520px) {
  html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"] {
    height: min(198px, 56%); min-height: min(132px, 50%); padding: 14px 18px;
  }
  html.igs-survival-active #igs-overlay #igs-dialog[data-igs-dialog-skin="wasteland-rust"] #igs-speaker { padding-bottom: 6px; margin-bottom: 7px; }
  html.igs-survival-active #igs-overlay #igs-status-hud:not(.igs-hud-collapsed) { top: 52px; width: calc(100% - 32px); }
  html.igs-survival-active #igs-overlay.igs-toolbar-top #igs-toolbar-layer { top: 8px; }
  #${IGS_HUD_ROOT_ID} .igs-sh-caption { top: 148px; gap: 6px; font-size: 11px; }
  #${IGS_HUD_ROOT_ID} .igs-sh-caption::before, #${IGS_HUD_ROOT_ID} .igs-sh-caption::after { display: none; }
  #${IGS_HUD_ROOT_ID} .igs-sh-banner { top: 174px; }
  #${IGS_HUD_ROOT_ID} .igs-sh-pw-card { display: flex; flex-direction: column; padding: 0; max-height: 100%; overflow: auto; }
  #${IGS_HUD_ROOT_ID} .igs-sh-pw-portrait { height: 30vh; }
  #${IGS_EVENT_DOCK_SLOT_ID} { max-height: max(92px, calc(100% - var(--dock-bottom) - 176px)); }
  #${IGS_EVENT_DOCK_SLOT_ID} .igs-sh-galgame-choices { gap: 8px; }
  :is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema .igs-sh-decisions { flex-direction: column; align-items: center; gap: 10px; }
  :is(#${IGS_HUD_ROOT_ID}, #${IGS_EVENT_DOCK_SLOT_ID}) .igs-sh-cinema .igs-sh-decisions button { width: 100%; min-height: 56px; padding: 12px 10%; font-size: 16px; }
}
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

    const art = getOutcomeIllustrationSpec({ kind: eventStageOverlay.kind, title: eventStageOverlay.title });
    const illustration = `<img src="${escapeHtml(art.url)}" alt="" decoding="async" style="object-position:${escapeHtml(art.focalPos)}">`;
    if (mode === 'conclusion' || mode === 'outcome') {
        return `
            <div class="igs-sh-event-dock igs-sh-cinema" data-sh-event-dock="${escapeHtml(mode)}">
              ${illustration}
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title">${escapeHtml(eventStageOverlay.title || '事态落定')}</div>
              </div>
              <div class="igs-sh-settle-list">
                ${(Array.isArray(eventStageOverlay.settlementLines) && eventStageOverlay.settlementLines.length
                    ? eventStageOverlay.settlementLines.map((ln) => `<span class="igs-sh-settle-chip" data-kind="${escapeHtml(ln.kind || 'note')}">${escapeHtml(ln.text || '')}</span>`).join('')
                    : '<span class="igs-sh-settle-chip">事态已尘埃落定</span>')}
              </div>
              <div class="igs-sh-custom-row igs-sh-decisions">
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
            <div class="igs-sh-event-dock igs-sh-cinema" data-sh-event-dock="force-resolve-pending">
              ${illustration}
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title">${escapeHtml(eventStageOverlay.title || '营地事件')} · 待结案</div>
              </div>
              <div class="igs-sh-event-diag" data-tone="warn">${escapeHtml(diagMsg)}</div>
            ${settleChoices.length ? `<div class="igs-sh-choices igs-sh-decisions">${renderChoicesHtml(settleChoices)}</div>` : ''}
              <div class="igs-sh-custom-row igs-sh-decisions">
                <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="force-resolve-event">强制结案</button>
                <button type="button" class="igs-sh-btn" data-warn="1" data-sh-action="abandon-event" title="放弃本事件，后果等同于「不管了」并解锁主角">放弃</button>
              </div>
            </div>
        `;
    }

    if (mode === 'failed') {
        const errMsg = eventStageOverlay.error?.message || eventStageOverlay.error || '本段生成中断，未自动重发。';
        return `
            <div class="igs-sh-event-dock igs-sh-cinema" data-sh-event-dock="failed">
              ${illustration}
              <div class="igs-sh-event-head">
                <div class="igs-sh-event-title">${escapeHtml(eventStageOverlay.title || '营地事件')} · 生成中断</div>
              </div>
              <div class="igs-sh-event-diag" data-tone="bad">${escapeHtml(errMsg)}</div>
              <div class="igs-sh-custom-row igs-sh-decisions">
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
            survivalBgCache?.hydrateContainer?.(eventDockSlot);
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
            buttons.push(`<button type="button" class="igs-st-btn" data-warn="1" data-sh-action="start-story-combat">战斗</button>`);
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
            <div class="igs-sh-establish-stage igs-sh-cinema" data-sh-establish-stage="1" role="dialog" aria-label="建立据点">
              <img ${bgImgSrcAttrs(HUD_HERO_BG)} alt="" decoding="async" />
              <div class="igs-sh-kicker">序章 · 营地命名</div>
              <h2 class="igs-sh-event-title">建立据点</h2>
              <div class="igs-sh-est-meta-strip">
                <div class="igs-sh-est-terrain-line" data-sh-est-preview="1" data-terrain-id="${escapeHtml(compiledPreview.terrainId)}">
                  <span class="igs-sh-est-terrain-name">当前地形 · ${escapeHtml(compiledPreview.name || '旧砖窑营地')}</span>
                  ${traits.map((tr) => `<span class="igs-sh-tp-trait">${escapeHtml(tr)}</span>`).join('')}
                </div>
                <input type="text" class="igs-sh-est-name-input" data-sh-est="name" aria-label="据点名称" value="${escapeHtml(inputCampName)}" maxlength="40" placeholder="据点名称，如：青禾渡口（留空默认灰烬避难所）" />
              </div>
              <div class="igs-sh-galgame-choices igs-sh-decisions">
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
            <div class="igs-sh-event-dock" data-sh-event-skip-cue="1">
              <span class="igs-sh-event-hint">「${escapeHtml(eventStageOverlay.title || '现场决断')}」含本段决断选项，阅读至末页即可展开</span>
              <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="jump-event-choices">跳至末页做决断</button>
            </div>
                `;
            } else if (showCombatPrompt && pendingStoryCombat) {
                dockHtml = `
            <div class="igs-sh-event-dock igs-sh-cinema" data-sh-combat-prompt="1">
              <img ${bgImgSrcAttrs(getOutcomeIllustrationSpec({ kind: 'raid' }).url)} alt="" decoding="async" />
              <div class="igs-sh-kicker">遭遇敌情 · ${escapeHtml(pendingStoryCombat.destName || '探险现场')}</div>
              <h2 class="igs-sh-event-title">${escapeHtml(pendingStoryCombat.encounterTitle || '荒原遇敌')}</h2>
              <div class="igs-sh-event-diag">
                前方出现敌对目标：<strong>${escapeHtml(
                    Array.isArray(pendingStoryCombat.enemies) && pendingStoryCombat.enemies.length
                        ? pendingStoryCombat.enemies.map((e) => e.name).join('、')
                        : (pendingStoryCombat.enemyName || '废土敌对目标'),
                )}</strong>。剧情已推进至交战节点，是否立即进入战斗？
              </div>
              <div class="igs-sh-custom-row igs-sh-decisions">
                <button type="button" class="igs-sh-btn" data-sh-action="dismiss-combat-prompt" data-combat-id="${escapeHtml(pendingStoryCombat.combatId || '')}">暂缓，留在剧情</button>
                <button type="button" class="igs-sh-btn" data-warn="1" data-primary="1" data-sh-action="start-story-combat">立即迎战</button>
              </div>
            </div>
                `;
            }
            syncNativeEventDockSlot(ov, dockHtml, { layout: dockLayout });

            const showCaption = ov && !isEmbeddedOverlay(ov) && !subModalOpen && (auth?.started || auth?.camp?.established === false)
                && !prologuePending && !outcomeModal && !showCombatPrompt && (!showEventDock || dockLayout === 'galgame');
            const quest = showCaption ? deriveActiveSystemQuest(auth) : null;
            const hungerStatus = showCaption && !unlock.unlocked ? getPrologueHungerStatus(auth) : null;
            const showPrologueHunger = hungerStatus?.active;
            const hasTransientOverlay = Boolean(quest || prologuePending || turnPending || establishBanner || outcomeModal);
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
            ${quest ? `
            <div class="igs-sh-caption" ${showEstablishStage ? 'hidden' : ''}>
              <span class="igs-sh-quest"><b>${escapeHtml(quest.tag)}</b>${escapeHtml(quest.title)}</span>
              ${showPrologueHunger ? `
              <div class="igs-sh-prologue-hunger" tabindex="0" data-prologue-hunger-bar="1" data-tone="${escapeHtml(hungerBadge.tone)}" data-rations="${hungerStatus.rations}" data-hunger="${hungerStatus.hunger}">
                <span class="igs-sh-ph-rations">口粮 ${hungerStatus.rations}/${hungerStatus.maxRations}</span>
                <span class="igs-sh-ph-badge" data-hunger-badge="${escapeHtml(hungerBadge.tone)}">${escapeHtml(hungerBadge.label)}</span>
                <div class="igs-sh-ph-warn">饥饿度 ${hungerStatus.hunger}% · ${escapeHtml(hungerWarnText)}</div>
              </div>` : ''}
            </div>` : ''}

          ${turnPending ? `
            <div class="igs-sh-banner" data-turn-pending="${escapeHtml(turnPending.status || 'generating')}">
              <span class="igs-sh-activity-lead">
                <span>${escapeHtml(pendingLeadText)}</span>
              </span>
              <span class="igs-sh-banner-actions">
                ${turnPending.status === 'error' && typeof turnPending.onRetry === 'function'
                    ? '<button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="retry-turn-pending">重试</button>'
                    : ''}
                ${turnPending.status === 'error'
                    ? '<button type="button" class="igs-sh-btn" data-sh-action="dismiss-turn-pending">关闭</button>'
                  : '<button type="button" class="igs-sh-btn" data-sh-action="dismiss-turn-pending" title="收起提示">收起</button>'}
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
              <div class="igs-sh-outcome-modal igs-sh-cinema" data-tone="${escapeHtml(tone)}" role="dialog" aria-label="事件结果">
                <img ${bgImgSrcAttrs(heroUrl)} alt="${escapeHtml(out.title || '事件结果')}" style="object-position:${escapeHtml(heroPos)};" decoding="async" draggable="false" />
                <span class="igs-sh-outcome-badge" data-tone="${escapeHtml(tone)}">${escapeHtml(out.badgeLabel || '处置落定')}</span>
                <button type="button" class="igs-sh-btn igs-sh-outcome-close" data-sh-action="close-outcome-modal">关闭</button>
                <h3 class="igs-sh-event-title">${escapeHtml(out.title || '营地战报')}</h3>
                ${out.subtitle ? `<div class="igs-sh-outcome-sub">${escapeHtml(out.subtitle)}</div>` : ''}
                  <div class="igs-sh-outcome-text">${escapeHtml(out.outcomeText || '')}</div>
                  ${detailLines.length ? `
                    <div class="igs-sh-outcome-notes">
                      ${detailLines.map((line) => `<div>${escapeHtml(line)}</div>`).join('')}
                    </div>
                  ` : ''}
                  ${chips.length ? `
                    <div class="igs-sh-settle-list">
                      ${chips.map((c) => `<span class="igs-sh-settle-chip" data-tone="${escapeHtml(c.tone || 'accent')}">${escapeHtml(c.label || '')}</span>`).join('')}
                    </div>
                  ` : ''}
                <div class="igs-sh-outcome-foot igs-sh-decisions">
                    ${Number.isInteger(out.storyOutcomeOrdinal) && out.storyOutcomeOrdinal >= 1
                        ? '<button type="button" class="igs-sh-btn" data-sh-action="open-outcome-story">查看完整剧情</button>'
                        : ''}
                    <button type="button" class="igs-sh-btn" data-primary="1" data-sh-action="close-outcome-modal">收下报告</button>
                  </div>
              </div>
            </div>
              `;
          })() : ''}
        `;
            }
            if (el.innerHTML !== nextHtml) {
                el.innerHTML = nextHtml;
                survivalBgCache?.hydrateContainer?.(el);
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
