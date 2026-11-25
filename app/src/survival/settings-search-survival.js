// 生存版设置搜索包装器：只保留属于生存版 6 个分页的搜索条目。
import {
    SETTINGS_SEARCH_INDEX as BASE_SETTINGS_SEARCH_INDEX,
    buildSettingsSearchIndex as baseBuildSettingsSearchIndex,
    extractPageEntries,
    findSettingNode,
    renderSettingsSearchResults as baseRenderSettingsSearchResults,
    searchSettings as baseSearchSettings,
    suggestSettings as baseSuggestSettings,
} from '../visual/igs-ui/settings-search.js';
import { isSettingsPage } from './settings-pages.js';

export const SETTINGS_SEARCH_INDEX = Object.freeze(
    BASE_SETTINGS_SEARCH_INDEX.filter((entry) => entry && entry.target && isSettingsPage(entry.target.page)),
);

export function buildSettingsSearchIndex(renderPage, base = SETTINGS_SEARCH_INDEX) {
    return baseBuildSettingsSearchIndex(renderPage, base);
}

export function searchSettings(query, index = SETTINGS_SEARCH_INDEX) {
    return baseSearchSettings(query, index);
}

export function suggestSettings(query, index = SETTINGS_SEARCH_INDEX, limit = 3) {
    return baseSuggestSettings(query, index, limit);
}

export function renderSettingsSearchResults(query, index = SETTINGS_SEARCH_INDEX) {
    return baseRenderSettingsSearchResults(query, index);
}

export { extractPageEntries, findSettingNode };
