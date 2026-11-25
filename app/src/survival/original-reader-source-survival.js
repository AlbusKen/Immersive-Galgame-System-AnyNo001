// 生存版阅读器外壳与工具栏包装器：剔除被裁剪功能的工具栏按钮与资料入口。
import {
    ORIGINAL_READER_ICONS,
    ORIGINAL_READER_REQUIRED_SELECTORS,
    ORIGINAL_READER_STYLE_CONTRACT,
    ORIGINAL_READER_TOOLBAR_BUTTONS as BASE_TOOLBAR_BUTTONS,
    getOriginalReaderHtml as baseGetOriginalReaderHtml,
    getOriginalReaderStyleText as baseGetOriginalReaderStyleText,
} from '../visual/igs-ui/original-reader-source.js';

export const SURVIVAL_REMOVED_TOOLBAR_IDS = Object.freeze(new Set([
    'regen',
    'reroll-cg',
    'consistency-cg',
    'clear-cg',
    'clear-floor-cg',
    'generate-assets',
    'fill-item-images',
    'cg-gallery',
    'save',
    'chat-mode',
    'forum-mode',
    'live2d-settings',
    'mini-games',
]));

export const ORIGINAL_READER_TOOLBAR_BUTTONS = Object.freeze(
    BASE_TOOLBAR_BUTTONS.filter((button) => button && !SURVIVAL_REMOVED_TOOLBAR_IDS.has(button.id)),
);

const REMOVED_BUTTON_RE = new RegExp(
    `<button[^>]*id="igs-btn-(?:${Array.from(SURVIVAL_REMOVED_TOOLBAR_IDS).join('|')})"[^>]*>[\\s\\S]*?<\\/button>`,
    'g',
);

const SURVIVAL_CHROME_HIDE_CSS = [
    '#igs-hud-record-menu [data-act="map"],',
    '#igs-hud-record-menu [data-act="origin"],',
    '#igs-hud-record-menu [data-act="inventory"] { display: none !important; }',
].join('');

const FILTERED_READER_HTML = baseGetOriginalReaderHtml().replace(REMOVED_BUTTON_RE, '');
const SURVIVAL_STYLE_TEXT = `${baseGetOriginalReaderStyleText()}\n${SURVIVAL_CHROME_HIDE_CSS}`;

export { ORIGINAL_READER_ICONS, ORIGINAL_READER_REQUIRED_SELECTORS, ORIGINAL_READER_STYLE_CONTRACT };

export function getOriginalReaderStyleText() {
    return SURVIVAL_STYLE_TEXT;
}

export function getOriginalReaderHtml() {
    return FILTERED_READER_HTML;
}

export function getOriginalReaderSource(version = '0.41.41-survival') {
    return {
        version,
        styleText: SURVIVAL_STYLE_TEXT,
        html: FILTERED_READER_HTML,
        selectors: Array.from(ORIGINAL_READER_REQUIRED_SELECTORS),
        styleContract: { ...ORIGINAL_READER_STYLE_CONTRACT },
    };
}
