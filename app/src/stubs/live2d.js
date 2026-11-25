// 生存版禁用桩：live2d-* 全部模块（不含 live2d 模型仓库与渲染器）。
import { featureDisabled, featureDisabledAsync } from './feature-disabled.js';

export function readLive2dConfig() { return { enabled: false, bindings: {} }; }
export function readLive2dConfigShared() { return { enabled: false, bindings: {} }; }
export function resolveCharacterLive2dBinding() { return null; }
export function syncLive2dStage() { return featureDisabled(); }
export function disposeLive2dStage() { return featureDisabled(); }
export function openLive2dPanel() { return featureDisabledAsync(); }
export function renderLive2dLibrary() { return ''; }
