// 生存版禁用桩：forum-* 全部论坛体与安科/安价模块。
import { featureDisabled } from './feature-disabled.js';

export const FORUM_READER_STYLE_TEXT = '';
export const FORUM_USER_KEY = '';
export const FORUM_FX_GROUPS = Object.freeze([]);
export const FORUM_PALETTES = Object.freeze([]);
export const FORUM_PER_POST_MAX = 0;
export const FORUM_PER_POST_MIN = 0;

export function normalizeForumReaderSettings() { return { on: false, enabled: false }; }
export function applyForumFxBlock(settings) { return settings; }
export function normalizeForum() { return null; }
export function createForumRegistry() {
    return {
        read: () => null,
        stage: () => false,
        commit: () => false,
        flush: () => false,
        get: () => null,
        set: () => featureDisabled(),
        list: () => [],
        clear: () => featureDisabled(),
    };
}
export function createAnkeStore() {
    return {
        get: () => null,
        put: () => featureDisabled(),
        read: () => null,
        write: () => featureDisabled(),
        clear: () => featureDisabled(),
    };
}
export function finishForumReveal() { return featureDisabled(); }
export function syncForumReader() { return featureDisabled(); }
export function syncForumStagePause() { return featureDisabled(); }
export function ankeQuotedFloors() { return []; }
export function ankeVisibleVotes() { return []; }
export function ankeVoteOf() { return null; }
export function shotGroupsOf() { return []; }
export function renderForumRegistryFields() { return ''; }
export function forumAnkePromptText() { return ''; }
export function forumDefaultPromptText() { return ''; }
export function forumPrevPromptText() { return ''; }
export function forumPromptFor() { return ''; }
export function forumRegistered() { return false; }

export function applyFloorTags(text) { return String(text ?? ''); }
export function ensureAliases() { return {}; }
export function floorMarks() { return []; }
export function forumBoardOf() { return ''; }
export function forumChainTail() { return null; }
export function forumTailCount() { return 0; }
export function forumTailOf() { return null; }
export function forumWithTail(value) { return value; }
export function threadAt() { return null; }
export function forumFallbackTitle() { return ''; }
export function forumKeyResolver() { return () => ''; }
export function forumImagesOf() { return []; }
export function forumFixedOf() { return []; }
export function forumNamePairs() { return []; }
export function replaceNames(text) { return String(text ?? ''); }
export function forumPairOf() { return null; }
export function forumPlan() { return null; }
export function forumNo() { return ''; }
export function forumPoId() { return ''; }
export function forumPoFromText() { return ''; }
export function forumPrevRepliesOf() { return []; }
export function forumRepliesOf() { return []; }
export function forumRepliesNamed() { return []; }
export function forumAnkeOf() { return null; }
export function forumAnkeLockKey() { return ''; }
export function forumMinutesAfter() { return 0; }
export function forumPasserId() { return ''; }
export function forumNameMap() { return new Map(); }
export function forumRowsOf() { return []; }
export function forumSettingsOf() { return { on: false, enabled: false }; }
export function forumTagsOf() { return []; }
export function forumThreadById() { return null; }
export function replaceForumThread(value) { return value; }
export function resolvePoster() { return null; }
export function titleAt() { return ''; }
