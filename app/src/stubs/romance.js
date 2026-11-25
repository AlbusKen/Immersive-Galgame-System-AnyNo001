// 生存版禁用桩：romance-* 全部恋爱/亲密演出模块。
import { featureDisabled } from './feature-disabled.js';

export const ROMANCE_STYLE_TEXT = '';
export const INTIMATE_STYLE_TEXT = '';
export const SENSES_STYLE_TEXT = '';
export const DREAM_STYLE_TEXT = '';
export const ROMANCE_ACTIONS_MAX = 0;

export function applyRomanceToDom() { return featureDisabled(); }
export function closeRomanceFx() { return featureDisabled(); }
export function setRomanceSeenSink() { return featureDisabled(); }
export function setStatsRivalProvider() { return featureDisabled(); }
export function normalizeRomanceFxSettings() { return { enabled: false, level: 0, actions: [] }; }
export function resolveRomanceLevel() { return 0; }
export function resolveRomanceRivalTarget() { return null; }
export function resolveRomanceFxPromptRule() { return ''; }
export function renderRomanceFxFields() { return ''; }
export function createIntimateVoice() {
    return {
        play: () => featureDisabled(),
        stop: () => featureDisabled(),
        dispose: () => featureDisabled(),
    };
}
export function resolveIntimatePhase() { return null; }
