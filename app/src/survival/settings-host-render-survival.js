// 生存版设置器渲染包装器：复用原 settings-host-render.js，并接管营地、立绘、副 API 三个生存版专属页。
import { createSettingsRenderer as createBaseSettingsRenderer } from '../visual/igs-ui/settings-host-render.js';
import { getSettingsShellTemplate, renderSettingsNav } from '../visual/igs-ui/settings-shell.js';
import { SETTINGS_CATEGORIES, categoryLabel, categoryOfPage, currentSettingsPage } from './settings-pages.js';
import { getPageTemplate } from './settings-tabs.js';
import { normalizeSettingsTheme, renderSettingsThemeSwitch } from '../visual/igs-ui/settings-theme.js';
import { SETTINGS_PANEL_REQUIRED_SELECTORS, SETTINGS_PANEL_TAB_CONTRACT } from '../visual/igs-ui/reader-host-constants.js';
import { field, numberInput, renderTemplate, textInput } from '../visual/igs-ui/settings-fields.js';
import { SPRITE_DISPLAY_SCALE_MIN, normalizeSpriteDefaultScale, normalizeSpriteDisplayScale } from '../visual/igs-ui/settings-normalize.js';
import { esc } from '../visual/igs-ui/reader-value-utils.js';

const SURVIVAL_CUSTOM_PAGES = new Set(['camp', 'sprite', 'secondary-api']);

export function createSettingsRenderer(deps) {
    const base = createBaseSettingsRenderer(deps);
    const { normalizeUnifiedSettings, options, settingsShellHtml } = deps;

    function renderSurvivalPageBody(page, draft) {
        const bridge = (draft && draft.bridge) || {};
        const reader = (draft && draft.readerSettings) || {};
        const survival = (bridge && bridge.survival && typeof bridge.survival === 'object') ? bridge.survival : {};
        if (page === 'camp') {
            return renderTemplate(getPageTemplate('camp'), {
                campStatusNote: '营地状态由零层回合日志重放驱动；营地面板接入后将在此展示营地显示与提醒项。',
            });
        }
        if (page === 'sprite') {
            const defaultScale = normalizeSpriteDefaultScale(reader.spriteDefaultScale);
            const displayScale = normalizeSpriteDisplayScale(reader.spriteDisplayScale);
            return renderTemplate(getPageTemplate('sprite'), {
                spriteDefaultScaleField: field('readerSettings.spriteDefaultScale', '默认立绘缩放 %', numberInput('readerSettings.spriteDefaultScale', defaultScale, SPRITE_DISPLAY_SCALE_MIN)),
                spriteDisplayScaleField: field('readerSettings.spriteDisplayScale', '全局立绘显示比例 %', numberInput('readerSettings.spriteDisplayScale', displayScale, SPRITE_DISPLAY_SCALE_MIN)),
                spriteKitNote: '生存版使用分层拼装立绘与占位套件，已移除自动生图与 Live2D。',
            });
        }
        if (page === 'secondary-api') {
            const presetName = typeof survival.secondaryPresetName === 'string' ? survival.secondaryPresetName : '';
            const logs = options && options.llmCallLog && typeof options.llmCallLog.list === 'function'
                ? options.llmCallLog.list() : [];
            const logHtml = logs.length
                ? logs.map((e) => {
                    const t = new Date(e.at || Date.now());
                    const hh = String(t.getHours()).padStart(2, '0');
                    const mm = String(t.getMinutes()).padStart(2, '0');
                    const ss = String(t.getSeconds()).padStart(2, '0');
                    return `<div class="igs-image-log-item is-${esc(e.level)}"><span class="igs-image-log-time">${hh}:${mm}:${ss}</span><span class="igs-image-log-msg">${esc(e.message)}</span></div>`;
                }).join('')
                : '<div class="igs-image-log-empty">暂无副 API 请求记录。</div>';
            return renderTemplate(getPageTemplate('secondary-api'), {
                survivalSecondaryPresetField: field(
                    'bridge.survival.secondaryPresetName',
                    '数据库副 API 预设名',
                    textInput('bridge.survival.secondaryPresetName', presetName, '留空则使用数据库当前 API 预设'),
                    '留空时使用星脉数据库当前选中的 API 预设；如需单独指定，填写数据库 API 页已配置的预设名。用于数值与战斗等副请求（不读取或存储密钥）',
                ),
                survivalApiNote: '副请求统一经 AutoCardUpdaterAPI.callAI 调用，仅在零层快照 published 时放行。',
                survivalLlmLogList: logHtml,
            });
        }
        return '';
    }

    function buildSettingsSnapshot(settingsState) {
        const page = currentSettingsPage(settingsState);
        if (!SURVIVAL_CUSTOM_PAGES.has(page)) {
            return base.buildSettingsSnapshot(settingsState);
        }
        const tab = categoryOfPage(page);
        settingsState.tab = tab;
        settingsState.asyncState = settingsState.asyncState || {};
        settingsState.asyncState.page = page;
        const draft = normalizeUnifiedSettings(settingsState.draft, undefined, { mutableSource: true });
        const settingsTheme = normalizeSettingsTheme(draft.bridge && draft.bridge.settingsTheme);
        const body = renderSurvivalPageBody(page, draft);
        const shellHtml = renderTemplate(getSettingsShellTemplate(), {
            version: esc(options.version || '0.41.41-survival'),
            title: esc(categoryLabel(tab)),
            nav: renderSettingsNav(SETTINGS_CATEGORIES, tab, esc),
            body,
            settingsThemeSwitch: renderSettingsThemeSwitch(settingsTheme),
        });
        const snapshot = {
            tab,
            category: tab,
            page,
            settingsTheme,
            settingsThemeSwitch: renderSettingsThemeSwitch(settingsTheme),
            selectors: Array.from(SETTINGS_PANEL_REQUIRED_SELECTORS),
            tabs: SETTINGS_CATEGORIES.map(([id, label]) => ({
                id,
                label,
                active: id === tab,
                requiredPaths: Array.from((SETTINGS_PANEL_TAB_CONTRACT[id] || {}).requiredPaths || []),
                requiredActions: Array.from((SETTINGS_PANEL_TAB_CONTRACT[id] || {}).requiredActions || []),
            })),
            activeContract: SETTINGS_PANEL_TAB_CONTRACT[tab] || { label: categoryLabel(tab), requiredPaths: [], requiredActions: [] },
            html: `<div id="igs-unified-settings" data-igs-igs-ui="true" data-igs-settings-theme="${settingsTheme}">${shellHtml}</div>`,
            resultText: {},
            draft,
            imagePrompt: null,
        };
        settingsShellHtml.set(snapshot, { theme: settingsTheme, html: shellHtml });
        return snapshot;
    }

    function renderSettingsBody(page, draft, asyncState, mode = {}) {
        if (SURVIVAL_CUSTOM_PAGES.has(page)) return renderSurvivalPageBody(page, draft);
        return base.renderSettingsBody(page, draft, asyncState, mode);
    }

    function renderPageForIndex(settingsState, page, draft = normalizeUnifiedSettings(settingsState.draft, undefined, { mutableSource: true })) {
        if (SURVIVAL_CUSTOM_PAGES.has(page)) return renderSurvivalPageBody(page, draft);
        return base.renderPageForIndex(settingsState, page, draft);
    }

    return {
        ...base,
        buildSettingsSnapshot,
        renderSettingsBody,
        renderPageForIndex,
    };
}
