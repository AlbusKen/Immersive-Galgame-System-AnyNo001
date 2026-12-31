// 生存版逻辑消息视图：把零层逻辑回合（LogicalTurn）投影成 IGS 阅读器、标签扫描器与聊天列表消费的消息视图。
// 核心标准字段：ordinal（从 1 起）、turnId、input、body；读取失败绝不投影为空列表。

import { findFirstIgsFormatTagIndex, hasAnyIgsFormatTag } from '../scene/directive-tags.js';
import { removeTagBlocks } from '../scene/message-source.js';
import { stripSurvTurnTags } from './turn-journal/block.js';

// 单点权威思维链/隐藏控制块正则：覆盖 <think>/<thinking>/<think_nya>/<think-xxx>/<xxx_think>/<thought>/<reasoning>/<cot>/<scratchpad>/<inner_monologue>/<reflection>/<hidden> 等成对块。
// 使用反向引用 \1 强制起止标签同名，避免跨标签误吞 <content>/<start>/<igs-combat> 等正文容器。
const COT_TAG_NAME_SOURCE = '(?:(?:think(?:ing)?|thoughts?|reasoning|cot|scratchpad|inner_monologue|reflection|hidden)(?:[_-][\\w-]+)?|[\\w-]+[_-](?:think(?:ing)?|thoughts?|cot|reasoning|scratchpad))';
export const COT_BLOCK_RE = new RegExp(`<(${COT_TAG_NAME_SOURCE})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const ORPHAN_COT_CLOSE_RE = new RegExp(`^[\\s\\S]*?<\\/${COT_TAG_NAME_SOURCE}\\s*>`, 'i');
const UNCLOSED_COT_OPEN_RE = new RegExp(`<${COT_TAG_NAME_SOURCE}\\b[^>]*>`, 'i');
const WAVE_BLOCK_RE = /<(wave_[\w-]+)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const WAVE_CLOCK_RE = /^[ \t]*>[^\r\n]*?<!--\s*wave-clock:[^\r\n]*?-->/gim;
const CONTENT_WRAPPER_RE = /<\/?(?:content|start)\b[^>]*>/gi;
const SURV_TAG_DISPLAY_RE = /(?:\[|【)(?:surv:[a-z0-9_-]+|igs-combat-start)(?:\||｜)[^\]】]*(?:\]|】)/gi;
// 若 AI 偶发输出 4 栏 [igs-char:角色|表情|服装|对白] 或 [igs-thought:角色|表情|服装|心里话]，
// 在未启用衣柜时统一规整为 IGS 解析器 100% 识别的 3 栏格式，确保角色大立绘稳定上台且不漏出“服装|”前缀。
const FOUR_COL_CHAR_TAG_RE = /\[igs-(char|thought):([^|\]]+)\|([^|\]]*)\|[^|\]]+\|([^\]]+)\]/gi;
const NON_TEXT_DIRECTIVE_RE = /[\[［【]\s*igs\s*-?\s*(?:scene|bg|fx|combat|challenge|stat|check|dread|forum|reply|anke|sticker|chat-time|chat-end)\s*(?:[:：][^\]］】\n]*)?[\]］】]|<\/?\s*igs-combat\s*>/gi;

export function stripCustomExcludeTags(raw, sourceFilter = null) {
    const source = String(raw ?? '');
    if (!source || !sourceFilter || sourceFilter.enabled === false) return source;
    return removeTagBlocks(source, sourceFilter.textExcludeTags, (block, rest, tag) => {
        // 整楼正文可能被预设包在排除标签中。仅保留唯一的正文容器，不救回思维链或前置示例。
        if (UNCLOSED_COT_OPEN_RE.test(`<${tag}>`) || !hasAnyIgsFormatTag(stripCotBlocks(block))) return false;
        // 其他待排除块、结算和批注都不算正文，不能因排除列表顺序而误判。
        const outside = stripCotBlocks(removeTagBlocks(rest, sourceFilter.textExcludeTags))
            .replace(TAIL_META_BLOCK_RE, '')
            .replace(WAVE_BLOCK_RE, '')
            .replace(WAVE_CLOCK_RE, '')
            .replace(/<!--[\s\S]*?-->/g, '');
        return !stripDisplayTags(stripSurvTurnTags(outside)).replace(/<\/?[^<>]+>/g, '').trim();
    });
}

export function stripCotBlocks(raw) {
    let text = String(raw ?? '').replace(COT_BLOCK_RE, '');
    // 兼容预设 prefill 注入起始思维链标签、AI 只输出推理体 + </think_nya> + 正文的场景。
    const orphanClose = ORPHAN_COT_CLOSE_RE.exec(text);
    if (orphanClose && !/<\/content\s*>/i.test(orphanClose[0])) {
        const after = text.slice(orphanClose[0].length);
        if (after.trim()) text = after;
    }
    return text;
}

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

// 只移除与被截前缀配对的闭标签；正文内同名嵌套、无关标签和自闭合标签保持原样。
function stripPrefixClosers(prefix, body) {
    if (!prefix.includes('<') || !body.includes('</')) return body;
    const xml = /<(\/?)([\p{L}_:][\p{L}\p{N}_.:-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gu;
    const pending = new Map();
    for (const [marker, close, name] of prefix.matchAll(xml)) {
        if (/\/\s*>$/.test(marker)) continue;
        const key = name.toLowerCase();
        const count = (pending.get(key) || 0) + (close ? -1 : 1);
        if (count > 0) pending.set(key, count);
        else pending.delete(key);
    }
    if (!pending.size) return body;
    const nested = new Map();
    return body.replace(xml, (marker, close, name) => {
        const key = name.toLowerCase();
        if (!pending.get(key) || /\/\s*>$/.test(marker)) return marker;
        const depth = nested.get(key) || 0;
        if (close && !depth) {
            pending.set(key, pending.get(key) - 1);
            return '';
        }
        nested.set(key, depth + (close ? -1 : 1));
        return marker;
    }).trimEnd();
}

function sliceFromFirstIgsTag(source) {
    const firstIdx = findFirstIgsFormatTagIndex(source);
    if (firstIdx <= 0) return source;
    const prefix = source.slice(0, firstIdx);
    const sliced = stripPrefixClosers(prefix, source.slice(firstIdx));
    // 兜底保护：若首个有效 IGS 标签之后仅剩无文本标记指令（如末尾孤立 [igs-scene:...]），
    // 且前文是不含 XML/思维链标签的干净叙事，保留前文避免整楼变空屏。
    const visibleAfterTag = sliced.replace(NON_TEXT_DIRECTIVE_RE, '').trim();
    if (!visibleAfterTag && !/<[a-z!/]/i.test(prefix) && prefix.trim()) {
        return source;
    }
    return sliced;
}

const TAIL_META_BLOCK_RE = /<(?:sumUp|pose|choices)\b[^>]*>[\s\S]*?<\/(?:sumUp|pose|choices)\s*>/gi;

// 开场白和营地展示清理整段：提取 <content> 正文并剥离思维链/自定义排除/隐藏/尾部控制块；保留开场白首标签前的干净旁白。
export function stripThinkBlocksForReader(raw, sourceFilter = null) {
    const source = String(raw ?? '');
    const stripped = stripCotBlocks(stripCustomExcludeTags(normalizeLegacyFourColIgsTags(source), sourceFilter))
        .replace(WAVE_BLOCK_RE, '')
        .replace(WAVE_CLOCK_RE, '')
        .replace(TAIL_META_BLOCK_RE, '');
    const contentMatch = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/i.exec(stripped);
    let body = contentMatch ? contentMatch[1] : stripped;
    // 若开场白正文前混入了未闭合思维链开头（如 <think_nya>）且后接有效 IGS 标签，直接从首个有效 IGS 标签起截断。
    const firstIdx = findFirstIgsFormatTagIndex(body);
    if (firstIdx > 0 && UNCLOSED_COT_OPEN_RE.test(body.slice(0, firstIdx))) {
        body = sliceFromFirstIgsTag(body);
    }
    return stripDisplayTags(body) || stripDisplayTags(stripped) || source;
}

function inferUntaggedText(text, inferSpeakers) {
    // 也跳过阅读器能识别的非标准写法（如全角标签）。
    return inferSpeakers && /[「“"]/.test(text) && !hasAnyIgsFormatTag(text) ? inferSpeakers(text) : text;
}

function logicalReaderFields(body, inferSpeakers, sourceFilter = null) {
    // 1) 先剥离用户自定义排除标签、已知思维链（含 <think_nya> 等预设自定义标签）与控制块，避免块内示例标签干扰正文起点判定。
    const source = stripSurvTurnTags(
        stripCotBlocks(stripCustomExcludeTags(body, sourceFilter))
            .replace(WAVE_BLOCK_RE, '')
            .replace(WAVE_CLOCK_RE, '')
            .replace(TAIL_META_BLOCK_RE, '')
            .replace(/<!--[\s\S]*?-->/g, ''),
    );
    // 2) 若带 <content> 正文容器则优先锁定其区间，并丢弃 </content> 之后的后记/残片。
    const [prefix, content] = source.split(/<content\b[^>]*>/i, 2);
    const ranges = (content ?? prefix).split(/<\/content\s*>/i);
    // 旧回合可能缺少开标签，且正文前已有孤立闭标签；跳过无有效 IGS 标签的前言段。
    let range = ranges[0];
    if (content === undefined && ranges.length > 2 && !hasAnyIgsFormatTag(range)) {
        const tagged = ranges.slice(1, -1).find(hasAnyIgsFormatTag);
        if (tagged) range = tagged;
    }
    // 3) 规整四栏标签并剥离展示包装与 [surv:...]，随后若有有效 IGS 标签则从首个有效 IGS 标签起渲染，
    // 彻底截断未知自定义思维链（如 <nya_plan>、未闭合 <think_nya>）及前置杂项；无任何 IGS 标签时保留纯正文。
    const display = sliceFromFirstIgsTag(stripDisplayTags(normalizeLegacyFourColIgsTags(range)));
    const text = inferUntaggedText(display, inferSpeakers);
    // getMessagePrimaryText 先读 rawHtml 再读 html；逻辑回合没有宿主 HTML，只给解析输入补壳。
    return { text, rawHtml: '', html: `<content>${text}</content>`, visibleText: text };
}

// 按楼层读取原本直接返回正文；没有推断出对白时不截掉前言、包装或结算标签。
export function logicalFloorText(body, inferSpeakers, sourceFilter = null) {
    if (!inferSpeakers || !/[「“"]/.test(body)) return body;
    const display = logicalReaderFields(body, null, sourceFilter).text;
    const text = inferUntaggedText(display, inferSpeakers);
    return text === display ? body : text;
}

// 回执仅用于日志重放；用户楼层、输入回显和聊天列表都只看叙事文本。
export function projectLogicalInput(input) {
    const raw = String(input ?? '');
    return raw.includes('"eventCheck"') ? stripSurvTurnTags(raw) : raw;
}

export function toLogicalMessageView(turn, fallbackOrdinal = null, inferSpeakers = null, sourceFilter = null) {
    if (!turn || typeof turn !== 'object' || typeof turn.turnId !== 'string' || !turn.turnId.trim()) {
        return null;
    }
    const rawOrdinal = turn.ordinal == null && Number.isInteger(fallbackOrdinal) ? fallbackOrdinal : turn.ordinal;
    const ordinal = Number(rawOrdinal);
    if (!Number.isInteger(ordinal) || ordinal < 1) return null;
    const input = projectLogicalInput(turn.input);
    const body = String(turn.body ?? '');
    return Object.freeze({
        ordinal,
        turnId: turn.turnId,
        parentTurnId: turn.parentTurnId == null || turn.parentTurnId === '' ? null : String(turn.parentTurnId),
        input,
        body,
        // IGS 阅读器与消息源兼容字段
        id: ordinal,
        ...logicalReaderFields(body, inferSpeakers, sourceFilter),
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
export function toOpeningSeedView(snapshot, inferSpeakers = null, sourceFilter = null) {
    if (!snapshot || snapshot.ok !== true) return null;
    const body = [snapshot.currentBody, snapshot.openingBody, snapshot.seedBody, snapshot.carrierBody]
        .map((v) => String(v ?? ''))
        .find((s) => s.trim().length > 0) || '';
    if (!body) return null;
    const displayBody = inferUntaggedText(stripThinkBlocksForReader(body, sourceFilter), inferSpeakers);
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
export function toLogicalTurnMessages(snapshot, inferSpeakers = null, sourceFilter = null) {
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
        const view = toLogicalMessageView(turn, i + 1, inferSpeakers, sourceFilter);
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
export function toCurrentReaderMessage(snapshot, inferSpeakers = null, sourceFilter = null) {
    const projected = toLogicalTurnMessages(snapshot, inferSpeakers, sourceFilter);
    if (!projected.ok) return projected;
    if (projected.messages.length === 0) {
        const seed = toOpeningSeedView(snapshot, inferSpeakers, sourceFilter);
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
        ? Object.freeze({ ...last, body: currentBody, ...logicalReaderFields(currentBody, inferSpeakers, sourceFilter) })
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
