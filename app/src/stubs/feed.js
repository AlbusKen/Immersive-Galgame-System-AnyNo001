// 生存版禁用桩：feed-* 与 api/feed-api 全部社区与动态模块。
import { featureDisabled } from './feature-disabled.js';

export const FEED_STYLE_TEXT = '';
export const FEED_VIEW_MAX = 0;

export function createFeedsApi() {
    return {
        parse: () => featureDisabled({ posts: [] }),
        list: () => [],
        get: () => null,
    };
}

export function createLiveApi() {
    return {
        parse: () => featureDisabled({ lines: [] }),
        list: () => [],
        get: () => null,
    };
}

export function foldFeedDirectives() { return null; }
export function foldStormDirectives() { return null; }
// fx-directives.js 以 !== undefined 判定是否命中 feed 语法，未命中须返回 undefined。
export function parseFeedBody() { return undefined; }
export function feedPlatformById() { return null; }
export function collectFeedPosts() { return []; }
export function isOwnPhone() { return false; }
export function hasFeedPeekHint() { return false; }
export function mentionedFeedPlatforms() { return []; }
export function feedMarksForSnapshot() { return []; }
export function feedGrammarBlocks() { return []; }
export function resolveFeedPromptRule() { return ''; }
export function renderFeedFields() { return ''; }
export function normalizeFeedFxSettings() { return { enabled: false, platforms: [] }; }
export function isFeedPlatformId() { return false; }
