// 生存版逻辑消息视图：把零层逻辑回合（LogicalTurn）投影成 IGS 阅读器、标签扫描器与聊天列表消费的消息视图。
// 核心标准字段：ordinal（从 1 起）、turnId、input、body；读取失败绝不投影为空列表。

import { hasAnyIgsFormatTag } from '../scene/directive-tags.js';
import { stripSurvTurnTags } from './turn-journal/block.js';

const THINK_BLOCK_RE = /<(?:think|thinking)\b[^>]*>[\s\S]*?<\/(?:think|thinking)\s*>/gi;
const WAVE_BLOCK_RE = /<(wave_[\w-]+)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const WAVE_CLOCK_RE = /^[ \t]*>[^\r\n]*?<!--\s*wave-clock:[^\r\n]*?-->/gim;
const CONTENT_WRAPPER_RE = /<\/?(?:content|start)\b[^>]*>/gi;
const SURV_TAG_DISPLAY_RE = /(?:\[|【)(?:surv:[a-z0-9_-]+|igs-combat-start)(?:\||｜)[^\]】]*(?:\]|】)/gi;
// 若 AI 偶发输出 4 栏 [igs-char:角色|表情|服装|对白] 或 [igs-thought:角色|表情|服装|心里话]，
// 在未启用衣柜时统一规整为 IGS 解析器 100% 识别的 3 栏格式，确保角色大立绘稳定上台且不漏出“服装|”前缀。
const FOUR_COL_CHAR_TAG_RE = /\[igs-(char|thought):([^|\]]+)\|([^|\]]*)\|[^|\]]+\|([^\]]+)\]/gi;

export function normalizeLegacyFourColIgsTags(raw) {
    return String(raw ?? '').replace(FOUR_COL_CHAR_TAG_RE, '[igs-$1:$2|$3|$4]');
}

function stripDisplayTags(source) {
    return source
        .replace(CONTENT_WRAPPER_RE, '')
        .replace(SURV_TAG_DISPLAY_RE, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const HIDDEN_BLOCK_RE = /<hidden\b[^>]*>[\s\S]*?<\/hidden\s*>/gi;
const TAIL_META_BLOCK_RE = /<(?:sumUp|pose|choices)\b[^>]*>[\s\S]*?<\/(?:sumUp|pose|choices)\s*>/gi;

// 开场白和营地展示仍清理整段，提取 <content> 正文并剥离 <think>/<hidden>/<sumUp>/<pose>/<choices> 控制块，避免前言/解密前缀泄漏到剧情目录。
export function stripThinkBlocksForReader(raw) {
    const source = String(raw ?? '');
    const stripped = normalizeLegacyFourColIgsTags(source)
        .replace(THINK_BLOCK_RE, '')
        .replace(HIDDEN_BLOCK_RE, '')
        .replace(TAIL_META_BLOCK_RE, '');
    const contentMatch = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/i.exec(stripped);
    const body = contentMatch ? contentMatch[1] : stripped;
    return stripDisplayTags(body) || stripDisplayTags(stripped) || source;
}

function inferUntaggedText(text, inferSpeakers) {
    // 也跳过阅读器能识别的非标准写法（如全角标签）。
    return inferSpeakers && /[「“"]/.test(text) && !hasAnyIgsFormatTag(text) ? inferSpeakers(text) : text;
}

function logicalReaderFields(body, inferSpeakers) {
    // 正文以 content 为界，场景/对白指令不是正文起点。先去掉可能也含指令和包装的控制块。
    const source = stripSurvTurnTags(body.replace(THINK_BLOCK_RE, '').replace(WAVE_BLOCK_RE, '')
        .replace(WAVE_CLOCK_RE, '').replace(/<!--[\s\S]*?-->/g, ''));
    const [prefix, content] = source.split(/<content\b[^>]*>/i, 2);
    const ranges = (content ?? prefix).split(/<\/content\s*>/i);
    // 旧回合可能缺少开标签，且正文前已有孤立闭标签；只跳过这种前言和起首的无效指令。
    let range = ranges[0];
    if (content === undefined && ranges.length > 2 && !hasAnyIgsFormatTag(range)) {
        const tagged = ranges.slice(1, -1).find(hasAnyIgsFormatTag);
        if (tagged) range = tagged.replace(/^\s*\[igs-[\w-]+:[^\]\n]*\]/i, tag => hasAnyIgsFormatTag(tag) ? tag : '');
    }
    const display = stripDisplayTags(normalizeLegacyFourColIgsTags(range));
    const text = inferUntaggedText(display, inferSpeakers);
    // getMessagePrimaryText 先读 rawHtml 再读 html；逻辑回合没有宿主 HTML，只给解析输入补壳。
    return { text, rawHtml: '', html: `<content>${text}</content>`, visibleText: text };
}

// 按楼层读取原本直接返回正文；没有推断出对白时不截掉前言、包装或结算标签。
export function logicalFloorText(body, inferSpeakers) {
    if (!inferSpeakers || !/[「“"]/.test(body)) return body;
    const display = logicalReaderFields(body).text;
    const text = inferUntaggedText(display, inferSpeakers);
    return text === display ? body : text;
}

export function toLogicalMessageView(turn, fallbackOrdinal = null, inferSpeakers = null) {
    if (!turn || typeof turn !== 'object' || typeof turn.turnId !== 'string' || !turn.turnId.trim()) {
        return null;
    }
    const rawOrdinal = turn.ordinal == null && Number.isInteger(fallbackOrdinal) ? fallbackOrdinal : turn.ordinal;
    const ordinal = Number(rawOrdinal);
    if (!Number.isInteger(ordinal) || ordinal < 1) return null;
    const input = String(turn.input ?? '');
    const body = String(turn.body ?? '');
    return Object.freeze({
        ordinal,
        turnId: turn.turnId,
        parentTurnId: turn.parentTurnId == null || turn.parentTurnId === '' ? null : String(turn.parentTurnId),
        input,
        body,
        // IGS 阅读器与消息源兼容字段
        id: ordinal,
        ...logicalReaderFields(body, inferSpeakers),
        isUser: false,
        isSystem: false,
        isHidden: false,
        isLogical: true,
        swipeId: 0,
        publicState: turn.publicState && typeof turn.publicState === 'object'
            ? turn.publicState
            : Object.freeze({ availability: 'unavailable', value: null }),
        settlement: Array.isArray(turn.settlement) ? turn.settlement.map((s) => ({ ...s })) : [],
    });
}

// 零层刚启用、0 个已发布回合时的开场白视图（ordinal = 0，turnId = null）
export function toOpeningSeedView(snapshot, inferSpeakers = null) {
    if (!snapshot || snapshot.ok !== true) return null;
    const body = [snapshot.currentBody, snapshot.openingBody, snapshot.seedBody, snapshot.carrierBody]
        .map((v) => String(v ?? ''))
        .find((s) => s.trim().length > 0) || '';
    if (!body) return null;
    const displayBody = inferUntaggedText(stripThinkBlocksForReader(body), inferSpeakers);
    return Object.freeze({
        ordinal: 0,
        turnId: null,
        parentTurnId: null,
        input: '',
        body,
        id: 0,
        text: displayBody,
        rawHtml: displayBody,
        visibleText: displayBody,
        isUser: false,
        isSystem: false,
        isHidden: false,
        isLogical: true,
        isOpeningSeed: true,
        swipeId: 0,
        publicState: snapshot.currentPublicState && typeof snapshot.currentPublicState === 'object'
            ? snapshot.currentPublicState
            : Object.freeze({ availability: 'unavailable', value: null }),
        settlement: Object.freeze([]),
    });
}

// 把逻辑聊天源的 read() 结果投影成有序消息视图列表；失败态透传错误，绝不返回空数组。
export function toLogicalTurnMessages(snapshot, inferSpeakers = null) {
    if (!snapshot || snapshot.ok !== true || !Array.isArray(snapshot.turns)) {
        return {
            ok: false,
            state: (snapshot && snapshot.state) || 'read-failed',
            reason: (snapshot && snapshot.reason) || 'logical-source-unavailable',
            message: (snapshot && snapshot.message) || '逻辑聊天源不可用。',
            messages: null,
        };
    }
    const messages = [];
    for (let i = 0; i < snapshot.turns.length; i += 1) {
        const turn = snapshot.turns[i];
        const view = toLogicalMessageView(turn, i + 1, inferSpeakers);
        if (!view) {
            return {
                ok: false,
                state: 'read-failed',
                reason: 'corrupt-data',
                message: '逻辑回合投影失败：存在无效 turnId 或 ordinal。',
                messages: null,
            };
        }
        messages.push(view);
    }
    return {
        ok: true,
        state: 'ready',
        sessionId: snapshot.sessionId,
        branchId: snapshot.branchId,
        revision: snapshot.revision,
        headTurnId: snapshot.headTurnId,
        status: snapshot.status,
        currentBody: String(snapshot.currentBody ?? ''),
        messages,
    };
}

// 阅读器当前显示回合视图：有已发布回合时以 currentBody 渲染末回合，0 回合时渲染开场白 seedBody。
export function toCurrentReaderMessage(snapshot, inferSpeakers = null) {
    const projected = toLogicalTurnMessages(snapshot, inferSpeakers);
    if (!projected.ok) return projected;
    if (projected.messages.length === 0) {
        const seed = toOpeningSeedView(snapshot, inferSpeakers);
        return {
            ok: true,
            state: 'ready',
            message: seed,
            messages: seed ? [seed] : [],
        };
    }
    const last = (projected.headTurnId && findLogicalTurnById(projected.messages, projected.headTurnId))
        || projected.messages[projected.messages.length - 1];
    const currentBody = projected.currentBody;
    const isPublished = !projected.status || projected.status === 'published';
    const message = isPublished && currentBody && currentBody !== last.body
        ? Object.freeze({ ...last, body: currentBody, ...logicalReaderFields(currentBody, inferSpeakers) })
        : last;
    return {
        ok: true,
        state: 'ready',
        message,
        messages: projected.messages,
    };
}

// 投影为类 SillyTavern.chat 交错列表（每回合展开为 [user(input), assistant(body)]），供标签扫描与上下文提取消费。
export function toLogicalChatList(snapshot) {
    const projected = toLogicalTurnMessages(snapshot);
    if (!projected.ok) {
        return {
            ok: false,
            state: projected.state,
            reason: projected.reason,
            message: projected.message,
            chat: null,
        };
    }
    const chat = [];
    if (projected.messages.length === 0) {
        const seed = toOpeningSeedView(snapshot);
        if (seed) {
            chat.push(Object.freeze({
                ordinal: 0,
                turnId: null,
                is_user: false,
                is_system: false,
                isUser: false,
                isSystem: false,
                isHidden: false,
                isLogical: true,
                isOpeningSeed: true,
                swipe_id: 0,
                mes: seed.body,
                input: '',
                body: seed.body,
            }));
        }
    } else {
        for (const msg of projected.messages) {
            chat.push(Object.freeze({
                ordinal: msg.ordinal,
                turnId: msg.turnId,
                is_user: true,
                is_system: false,
                isUser: true,
                isSystem: false,
                isHidden: false,
                isLogical: true,
                swipe_id: 0,
                mes: msg.input,
                input: msg.input,
                body: msg.body,
            }));
            chat.push(Object.freeze({
                ordinal: msg.ordinal,
                turnId: msg.turnId,
                is_user: false,
                is_system: false,
                isUser: false,
                isSystem: false,
                isHidden: false,
                isLogical: true,
                swipe_id: 0,
                mes: msg.body,
                input: msg.input,
                body: msg.body,
            }));
        }
    }
    return {
        ok: true,
        state: 'ready',
        sessionId: projected.sessionId,
        branchId: projected.branchId,
        revision: projected.revision,
        headTurnId: projected.headTurnId,
        status: projected.status,
        chat,
    };
}

export function findLogicalTurnById(views, turnId) {
    if (!Array.isArray(views) || typeof turnId !== 'string' || !turnId.trim()) return null;
    return views.find((item) => item && item.turnId === turnId) || null;
}

export function findLogicalTurnByOrdinal(views, ordinal) {
    const target = Number(ordinal);
    if (!Array.isArray(views) || !Number.isInteger(target)) return null;
    return views.find((item) => item && item.ordinal === target) || null;
}

export function getAdjacentLogicalMessage(views, currentIdOrTurnId, delta = 1) {
    if (!Array.isArray(views) || !views.length) return null;
    const step = Number(delta) < 0 ? -1 : 1;
    let index = -1;
    if (typeof currentIdOrTurnId === 'string') {
        index = views.findIndex((item) => item && item.turnId === currentIdOrTurnId);
    }
    if (index < 0) {
        const numeric = Number(currentIdOrTurnId);
        if (Number.isInteger(numeric)) {
            index = views.findIndex((item) => item && item.ordinal === numeric);
        }
    }
    if (index < 0) return null;
    return views[index + step] || null;
}
