// 生存版设置器分类与页面表：只保留计划规定的 6 个分页：
// 对话皮肤 / 打字机、数值、战斗、营地、立绘、副 API。

export const SETTINGS_CATEGORIES = Object.freeze([
    Object.freeze(['style', '对话皮肤 / 打字机']),
    Object.freeze(['stats', '数值']),
    Object.freeze(['combat', '战斗']),
    Object.freeze(['camp', '营地']),
    Object.freeze(['sprite', '立绘']),
    Object.freeze(['secondary-api', '副 API']),
]);

export const SETTINGS_NAV_GROUPS = Object.freeze({
    style: '阅读与表现',
    stats: '系统与玩法',
    'secondary-api': '接口',
});

// [页面 id, 子页名, 所属分类]
export const SETTINGS_PAGES = Object.freeze([
    Object.freeze(['style', '对话皮肤 / 打字机', 'style']),
    Object.freeze(['text', '文字排版', 'style']),
    Object.freeze(['parse', '标签过滤', 'style']),
    Object.freeze(['stats', '我的角色', 'stats']),
    Object.freeze(['stats-npc', '其他角色', 'stats']),
    Object.freeze(['stats-codex', '特质图鉴', 'stats']),
    Object.freeze(['stats-set', '设置', 'stats']),
    Object.freeze(['combat', '战斗', 'combat']),
    Object.freeze(['camp', '营地', 'camp']),
    Object.freeze(['sprite', '立绘', 'sprite']),
    Object.freeze(['secondary-api', '副 API', 'secondary-api']),
]);

export const DEFAULT_SETTINGS_PAGE = 'style';

const PAGE_ALIASES = Object.freeze({
    dash: 'style',
    dialog: 'style',
    llm: 'secondary-api',
    ai: 'secondary-api',
    chars: 'sprite',
});

const canon = (page) => {
    const id = String(page || '').trim();
    return PAGE_ALIASES[id] || id;
};

const PAGE_BY_ID = new Map(SETTINGS_PAGES.map((page) => [page[0], page]));
const CATEGORY_IDS = new Set(SETTINGS_CATEGORIES.map(([id]) => id));
const CATEGORY_LABELS = new Map(SETTINGS_CATEGORIES);

const CATEGORY_DEFAULT_PAGE = Object.freeze({
    style: 'style',
    stats: 'stats',
    combat: 'combat',
    camp: 'camp',
    sprite: 'sprite',
    'secondary-api': 'secondary-api',
});

export const PERFORMANCE_GROUP_PAGES = Object.freeze({
    text: 'style',
});
export const PAGE_PERFORMANCE_GROUPS = Object.freeze({});

export function isSettingsPage(page) {
    return PAGE_BY_ID.has(canon(page));
}

export function isSettingsCategory(category) {
    return CATEGORY_IDS.has(String(category || '').trim());
}

export function normalizeSettingsPage(page) {
    const id = canon(page);
    return PAGE_BY_ID.has(id) ? id : DEFAULT_SETTINGS_PAGE;
}

export function categoryOfPage(page) {
    const found = PAGE_BY_ID.get(canon(page));
    return found ? found[2] : 'style';
}

export function categoryLabel(category) {
    return CATEGORY_LABELS.get(category) || '';
}

export function pageLabel(page) {
    const found = PAGE_BY_ID.get(canon(page));
    return found ? found[1] : '';
}

export function pagesOfCategory(category) {
    return SETTINGS_PAGES.filter((page) => page[2] === category);
}

export function defaultPageOfCategory(category) {
    const id = String(category || '').trim();
    return CATEGORY_DEFAULT_PAGE[id] || (PAGE_BY_ID.has(canon(id)) ? canon(id) : DEFAULT_SETTINGS_PAGE);
}

export function pageLocation(page) {
    const id = normalizeSettingsPage(page);
    const category = categoryOfPage(id);
    const pages = pagesOfCategory(category);
    return pages.length > 1 ? `${categoryLabel(category)} › ${pageLabel(id)}` : categoryLabel(category);
}

function openList(open) {
    return Array.isArray(open) ? open.map(String) : [];
}

export function resolveSettingsPage(spec = {}) {
    const src = spec && typeof spec === 'object' ? spec : {};
    if (src.page != null && src.page !== '' && isSettingsPage(src.page)) return canon(src.page);
    const tab = String(src.tab || '').trim();
    if (!tab) return DEFAULT_SETTINGS_PAGE;
    if (tab === 'reader') return src.readerSubTab === 'text' ? 'text' : 'style';
    if (tab === 'textfmt' || tab === 'parse') return 'parse';
    if (tab === 'image' || tab === 'ai' || tab === 'llm') return 'secondary-api';
    if (tab === 'scene' || tab === 'chars') return 'sprite';
    if (CATEGORY_IDS.has(tab) || PAGE_BY_ID.has(canon(tab))) return defaultPageOfCategory(tab);
    return DEFAULT_SETTINGS_PAGE;
}

export function resolveSettingsTarget(target = {}) {
    const src = target && typeof target === 'object' ? target : {};
    const open = openList(src.open);
    const page = resolveSettingsPage({ ...src, open });
    const keys = open.filter((key) => !/^perf-group-\w+$/.test(key));
    return { page, open: keys, path: typeof src.path === 'string' ? src.path : '' };
}

export function normalizeSettingsTab(tab) {
    const raw = String(tab || '').trim();
    if (CATEGORY_IDS.has(raw)) return raw;
    return categoryOfPage(resolveSettingsPage({ tab: raw }));
}

export function currentSettingsPage(settingsState) {
    const state = settingsState || {};
    const asyncState = state.asyncState || {};
    if (isSettingsPage(asyncState.page)) return canon(asyncState.page);
    return resolveSettingsPage({
        tab: state.tab,
        readerSubTab: asyncState.readerSubTab,
        sceneSubTab: asyncState.sceneSubTab,
        imageSubTab: asyncState.imageSubTab,
        open: Object.keys(asyncState.advancedOpen || {}).filter((key) => asyncState.advancedOpen[key]),
    });
}

export function openSettingsPage(settingsState, page) {
    if (!settingsState) return DEFAULT_SETTINGS_PAGE;
    const id = isSettingsPage(page) ? canon(page) : resolveSettingsPage({ tab: page });
    settingsState.asyncState = settingsState.asyncState || {};
    settingsState.asyncState.page = id;
    settingsState.tab = categoryOfPage(id);
    settingsState.asyncState.pageByCategory = { ...(settingsState.asyncState.pageByCategory || {}), [settingsState.tab]: id };
    return id;
}
