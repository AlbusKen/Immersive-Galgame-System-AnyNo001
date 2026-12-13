import { namesOf } from '../scene/narration-sprite.js';
import { resolveCharacterKey } from '../scene/scene-directives.js';

// 引号里的句读、名字和「我」都不属于旁白。句末连续标点和换行只算一个句界。
const TOKEN_RE = /「[^「」]*」|“[^“”]*”|"[^"\r\n]*"|<[^<>]*>|[。！？!?；;….\r\n][。！？!?；;….\s]*/g;
const SUBJECT_RE = /(?:^|[，,：:])\s*(?:于是|随后|然后|这时|此时|但|而)?我(?![们的])/;
const FIELD_BREAK_RE = /[|\]\r\n]/;

export function createNoTagSpeakerFallback({ characters, characterAliases = {}, leadName = '' }) {
    // 立绘库与生存档案共用阅读器的主名、别名和简称规则；同名长词优先。
    const cast = { ...characters };
    if (leadName) cast[leadName] = true;
    const names = Object.keys(cast).flatMap(key => namesOf(key, characterAliases[key]));
    const pattern = [...new Set(names)].sort((a, b) => b.length - a.length)
        .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const nameRe = pattern && new RegExp(pattern, 'g');

    return text => {
        const parts = [], mentions = [], quotes = [];
        let from = 0, sentence = 0, firstPerson = false;
        function narration(end) {
            const part = text.slice(from, end);
            parts.push(part);
            if (SUBJECT_RE.test(part)) firstPerson = true;
            if (!nameRe) return;
            for (const match of part.matchAll(nameRe)) {
                const key = resolveCharacterKey(cast, characterAliases, match[0]);
                const start = from + match.index;
                if (key) mentions.push({ key, sentence, start, end: start + match[0].length });
            }
        }
        for (const match of text.matchAll(TOKEN_RE)) {
            narration(match.index);
            const token = match[0];
            from = match.index + token.length;
            if (/^[「“"]/.test(token)) {
                quotes.push({ index: parts.length, next: mentions.length, sentence, start: match.index, end: from });
                // 「白墨说：“走。”小雪说：“好。”」的下一位说话人不属于上一句。
                if (/[。！？!?…]$/u.test(token.slice(1, -1)) && !/^[。！？!?；;….\r\n]/.test(text[from])) sentence++;
            } else if (token[0] !== '<') sentence++;
            parts.push(token);
        }
        narration(text.length);

        for (const { index, next, sentence, start, end } of quotes) {
            const line = parts[index].slice(1, -1);
            const before = parts[index - 1], after = parts[index + 1];
            const own = SUBJECT_RE.test(before) || (!before.trim() && SUBJECT_RE.test(after));
            const nearest = nearestName(mentions[next - 1], mentions[next], sentence, start, end);
            const speaker = own ? leadName : nearest || (firstPerson && leadName);
            // 不拼会破坏三栏标签的字段，无法归属的原句连引号一起保留。
            if (!speaker || !line.trim() || FIELD_BREAK_RE.test(line) || FIELD_BREAK_RE.test(speaker)) continue;
            parts[index] = `[igs-char:${speaker}||${line}]`;
        }
        return parts.join('');
    };
}

function nearestName(before, after, sentence, start, end) {
    // 同句优先，其次前后各一句；同级按到引号边缘的距离取最近者。
    const left = before && sentence - before.sentence <= 1 ? before : null;
    const right = after && after.sentence - sentence <= 1 ? after : null;
    if (!left || !right) return (left || right)?.key;
    if (left.sentence === sentence && right.sentence !== sentence) return left.key;
    if (right.sentence === sentence && left.sentence !== sentence) return right.key;
    return start - left.end <= right.start - end ? left.key : right.key;
}
