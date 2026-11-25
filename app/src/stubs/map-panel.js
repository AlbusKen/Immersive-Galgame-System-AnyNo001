// 生存版禁用桩：map-panel、map-gen/** 及地图相关样式模块。
import { disabledController, featureDisabled } from './feature-disabled.js';

export const MAP_PANEL_STYLE_TEXT = '';
export const MAP_LIGHT_LAYER_STYLE_TEXT = '';

export function createMapPanelController() {
    return {
        ...disabledController(),
        reload: () => featureDisabled(),
    };
}
