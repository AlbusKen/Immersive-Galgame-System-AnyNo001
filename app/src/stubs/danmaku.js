// 生存版禁用桩：danmaku-* 与 live-* 弹幕/直播间模块。
import { featureDisabled } from './feature-disabled.js';

const CLOSE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';

export const DANMAKU_STYLE_TEXT = '';
export const LIVE_SKIN_STYLE_TEXT = '';
export const DANMAKU_SETTINGS_NORMALIZERS = Object.freeze({});
export const DANMAKU_WORD_LIST_PATHS = Object.freeze([]);
export const VARIETY_OBSERVER_LINES = Object.freeze([]);
export const VARIETY_OBSERVER_NAMES = Object.freeze([]);
// 战斗面板顶栏关闭按钮复用 close 图标；其余直播图标在生存版为空。
export const LIVE_ICONS = Object.freeze({ close: CLOSE_SVG });

export function applyDanmakuToDom() { return featureDisabled(); }
export function cancelDanmaku() { return featureDisabled(); }
export function enterLivePortraitEdit() { return featureDisabled(); }
export function danmakuGrammarBlocks() { return []; }
export function liveDetailedBlock() { return ''; }
export function resolveDanmakuPromptRule() { return ''; }
export function resolveLiveDigestRule() { return ''; }
export function renderDanmakuFields() { return ''; }
export function normalizeLiveFxSettings() { return { enabled: false }; }
export function withLiveSkin(value) { return value; }
