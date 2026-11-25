// 回合日志块解析与生成：<surv-turn v="1" batch="b_xxx">{"ops":[...],"brief":"…"}</surv-turn>
// 约束：
// 1. 玩家文本中的任何 <surv-turn / </surv-turn 字样一律清除，防伪造注入；
// 2. 遇到未知高版本（v > 1）、多块注入、未闭合块或 JSON 损坏一律 fail-closed；
// 3. brief 上限 600 字；块体 JSON 仅允许 ops 与 brief 两个顶层键。

export const SURV_TURN_BLOCK_VERSION = 1;
export const BRIEF_MAX_CHARS = 600;

const BATCH_ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const FULL_BLOCK_RE = /<surv-turn\b([^>]*)>([\s\S]*?)<\/surv-turn\s*>/gi;
const ANY_TAG_OPEN_RE = /<surv-turn\b[^>]*>?/gi;
const ANY_TAG_CLOSE_RE = /<\/surv-turn\s*>/gi;
const ATTR_RE = /\b([a-zA-Z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// 彻底剥离玩家输入里的任何 <surv-turn> 完整块、半截开标签或闭标签
export function stripSurvTurnTags(text) {
    let cleaned = String(text ?? '');
    // 先剥完整成对块，再剥残留开/闭标签与零散 <surv-turn 字样
    cleaned = cleaned.replace(FULL_BLOCK_RE, '');
    cleaned = cleaned.replace(ANY_TAG_OPEN_RE, '');
    cleaned = cleaned.replace(ANY_TAG_CLOSE_RE, '');
    cleaned = cleaned.replace(/<\/?\s*surv-turn\b/gi, '');
    return cleaned.replace(/\n{3,}/g, '\n\n').trim();
}

export function clampBrief(brief, maxChars = BRIEF_MAX_CHARS) {
    const clean = stripSurvTurnTags(String(brief ?? '')).replace(/\r\n?/g, '\n').trim();
    if (clean.length <= maxChars) return { text: clean, truncated: false };
    return { text: clean.slice(0, maxChars), truncated: true };
}

export function generateBatchId(now = Date.now(), rand = Math.random) {
    const ts = Math.max(0, Math.floor(Number(now) || Date.now())).toString(36);
    const r = Math.floor((typeof rand === 'function' ? rand() : Math.random()) * 0xffffffff)
        .toString(36)
        .padStart(6, '0');
    return `b_${ts}_${r}`;
}

export function formatTurnBlock({ version = SURV_TURN_BLOCK_VERSION, batchId, ops = [], brief = '' } = {}) {
    if (!Number.isInteger(version) || version !== SURV_TURN_BLOCK_VERSION) {
        return {
            ok: false,
            reason: version > SURV_TURN_BLOCK_VERSION ? 'unsupported-block-version' : 'invalid-block-version',
            version,
        };
    }
    const cleanBatch = String(batchId || '').trim();
    if (!BATCH_ID_RE.test(cleanBatch)) {
        return { ok: false, reason: 'invalid-batch-id', batchId: cleanBatch };
    }
    if (!Array.isArray(ops)) {
        return { ok: false, reason: 'invalid-ops-list' };
    }
    const briefRes = clampBrief(brief);
    const payload = { ops, brief: briefRes.text };
    // 防闭合标签注入：将 JSON 字符串内的 "</" 转义为 "<\/"（完全符合 RFC 8259 JSON）
    const json = JSON.stringify(payload).replace(/<\//g, '<\\/');
    return {
        ok: true,
        version: SURV_TURN_BLOCK_VERSION,
        batchId: cleanBatch,
        briefTruncated: briefRes.truncated,
        brief: briefRes.text,
        block: `<surv-turn v="${SURV_TURN_BLOCK_VERSION}" batch="${cleanBatch}">${json}</surv-turn>`,
    };
}

function parseAttributes(attrText) {
    const attrs = {};
    let match;
    ATTR_RE.lastIndex = 0;
    while ((match = ATTR_RE.exec(String(attrText || '')))) {
        const key = match[1].toLowerCase();
        attrs[key] = match[2] ?? match[3] ?? match[4] ?? '';
    }
    return attrs;
}

export function parseTurnBlock(input) {
    const source = String(input ?? '');
    FULL_BLOCK_RE.lastIndex = 0;
    const matches = [...source.matchAll(FULL_BLOCK_RE)];

    if (matches.length === 0) {
        if (/<\/?\s*surv-turn\b/i.test(source)) {
            return {
                ok: false,
                reason: 'malformed-turn-block',
                message: '发现未闭合或格式损坏的 <surv-turn> 块。',
                playerText: stripSurvTurnTags(source),
            };
        }
        return {
            ok: true,
            hasBlock: false,
            version: null,
            batchId: null,
            ops: [],
            brief: '',
            playerText: source.trim(),
            rawBlock: '',
        };
    }

    if (matches.length > 1) {
        return {
            ok: false,
            reason: 'multiple-turn-blocks',
            message: `单回合输入中出现 ${matches.length} 个 <surv-turn> 块，已拒收。`,
            playerText: stripSurvTurnTags(source),
        };
    }

    const match = matches[0];
    const rawBlock = match[0];
    const attrs = parseAttributes(match[1]);
    const bodyText = String(match[2] || '').trim();
    const withoutBlock = `${source.slice(0, match.index)}${source.slice(match.index + rawBlock.length)}`;

    // 移除唯一合法块后，如果还残留任何 <surv-turn 标签碎片，属于损坏/注入，fail-closed
    if (/<\/?\s*surv-turn\b/i.test(withoutBlock)) {
        return {
            ok: false,
            reason: 'malformed-turn-block',
            message: '输入中存在多余或未闭合的 <surv-turn> 标签碎片。',
            playerText: stripSurvTurnTags(withoutBlock),
        };
    }

    const rawVersion = attrs.v;
    const version = rawVersion != null && /^\d+$/.test(rawVersion) ? Number(rawVersion) : NaN;
    if (!Number.isInteger(version) || version < 1) {
        return {
            ok: false,
            reason: 'invalid-block-version',
            message: `无效的程序块版本：${String(rawVersion ?? '')}`,
            playerText: withoutBlock.trim(),
        };
    }
    if (version > SURV_TURN_BLOCK_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-block-version',
            version,
            message: `遇到未知高版本程序块 v="${version}"（仅支持 v="${SURV_TURN_BLOCK_VERSION}"），已停写。`,
            playerText: withoutBlock.trim(),
        };
    }

    const batchId = String(attrs.batch || '').trim();
    if (!BATCH_ID_RE.test(batchId)) {
        return {
            ok: false,
            reason: 'invalid-batch-id',
            message: '程序块缺少有效 batch 属性。',
            playerText: withoutBlock.trim(),
        };
    }

    let parsed;
    try {
        parsed = JSON.parse(bodyText);
    } catch {
        return {
            ok: false,
            reason: 'corrupt-block-json',
            message: '程序块 JSON 解析失败。',
            batchId,
            playerText: withoutBlock.trim(),
        };
    }

    if (!isPlainObject(parsed)) {
        return {
            ok: false,
            reason: 'invalid-block-shape',
            message: '程序块内容必须为 JSON 对象。',
            batchId,
            playerText: withoutBlock.trim(),
        };
    }

    const allowedTopKeys = new Set(['ops', 'brief']);
    for (const key of Object.keys(parsed)) {
        if (!allowedTopKeys.has(key)) {
            return {
                ok: false,
                reason: 'invalid-block-shape',
                field: key,
                message: `程序块包含未知顶层字段：${key}`,
                batchId,
                playerText: withoutBlock.trim(),
            };
        }
    }

    if (!Array.isArray(parsed.ops)) {
        return {
            ok: false,
            reason: 'invalid-block-shape',
            field: 'ops',
            message: '程序块 ops 必须为数组。',
            batchId,
            playerText: withoutBlock.trim(),
        };
    }
    if (parsed.brief !== undefined && typeof parsed.brief !== 'string') {
        return {
            ok: false,
            reason: 'invalid-block-shape',
            field: 'brief',
            message: '程序块 brief 必须为字符串。',
            batchId,
            playerText: withoutBlock.trim(),
        };
    }

    return {
        ok: true,
        hasBlock: true,
        version,
        batchId,
        ops: parsed.ops,
        brief: String(parsed.brief ?? ''),
        playerText: withoutBlock.trim(),
        rawBlock,
    };
}
