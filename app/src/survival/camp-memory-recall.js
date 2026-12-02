// 营地记忆混合召回纯函数引擎（0ms 零额外 API 延迟）：
// - 架构：动态游戏实体词典 + 无单字噪声中文分词 + 废土语义同义词槽 + BM25F 多字段分权
//         + 真实天数温和衰减 + 显著度（Salience）分级永不淘汰 + 配额制选条 + 近 2 轮指代补全；
// - 同时兼容生存账本（state.chronicles）与数据库 ACU 纪要/总结表（exportTableAsJson）；
// - 严禁导入 visual / host / core。

const BM25F_K1 = 1.4;

const FIELD_SPEC = Object.freeze([
    { key: 'entities', weight: 3.2, b: 0.5 },
    { key: 'title', weight: 2.4, b: 0.6 },
    { key: 'overview', weight: 1.8, b: 0.7 },
    { key: 'details', weight: 1.0, b: 0.75 },
]);

export const SALIENCE_LEVELS = Object.freeze({
    milestone: 3,
    high: 2,
    normal: 1,
    low: 0,
});

// 废土生存高频语义概念槽：弥合口语与书面纪要之间的词汇鸿沟
export const WASTELAND_CONCEPT_SLOTS = Object.freeze([
    {
        id: 'water',
        terms: ['饮水', '净水', '蓄水', '滤水', '滤水塔', '水井', '井水', '漏水', '渗漏', '渗水', '储水', '喝水', '断水', '缺水', '口渴', '雨水', '酸雨', '水源', '水桶', '净水器', '接水', '水管', '水塔', '滴水', '水泵'],
    },
    {
        id: 'food',
        terms: ['口粮', '粮食', '食物', '吃的', '干粮', '罐头', '配给', '热餐', '战前热餐', '菜圃', '种菜', '土豆', '做饭', '煮汤', '断粮', '缺粮', '饿了', '饥饿', '填饱', '补给箱', '粮仓', '伙食', '饭菜'],
    },
    {
        id: 'medical',
        terms: ['药品', '急救', '急救包', '医药', '医疗', '医疗棚', '诊所', '受伤', '伤员', '伤势', '伤口', '伤好', '轻伤', '重伤', '包扎', '绷带', '流血', '止血', '感染', '发烧', '生病', '腹泻', '治伤', '肾上腺素', '治病', '救命', '药箱', '康复'],
    },
    {
        id: 'wood',
        terms: ['木材', '木头', '砍柴', '干柴', '木桩', '木板', '棚屋', '建材', '修缮', '搭建', '扩建', '简陋窝棚', '床位'],
    },
    {
        id: 'scrap',
        terms: ['废铁', '零件', '金属', '钢铁', '铁皮', '铁丝', '工棚', '锻造', '焊接', '拆解', '工具', '军火', '火工品', '紧固件', '铁盒'],
    },
    {
        id: 'power',
        terms: ['电力', '发电', '发电机', '电路', '电池', '蓄电池', '电台', '无线电', '信号', '频段', '呼号', '电流', '照明'],
    },
    {
        id: 'defense',
        terms: ['防御', '防务', '围墙', '铁丝网', '木栅', '岗哨', '瞭望塔', '守夜', '值守', '巡逻', '警戒', '掩体', '防线', '加固', '哨所'],
    },
    {
        id: 'raid',
        terms: ['来袭', '袭击', '劫掠', '铁锈帮', '匪徒', '土匪', '掠夺', '强盗', '探子', '先锋', '围攻', '满月', '大潮', '交火', '伏击', '激战', '击退', '迎战', '敌对', '破围'],
    },
    {
        id: 'conflict',
        terms: ['怨恨', '结仇', '宿敌', '矛盾', '吵架', '争执', '冲突', '叛乱', '哗变', '破坏', '偷窃', '偷走', '背叛', '暗杀', '不满', '扣粮', '没收', '赶走', '翻脸', '裂痕', '敌意', '内讧', '动摇'],
    },
    {
        id: 'bond',
        terms: ['好感', '信任', '挚友', '心事', '约定', '承诺', '安慰', '关心', '谈心', '闲聊', '陪伴', '并肩', '感激', '道谢', '愧疚', '交心', '默契', '感情', '羁绊', '私聊'],
    },
    {
        id: 'recruit',
        terms: ['招募', '入营', '加入', '访客', '幸存者', '陌路人', '旅人', '求救', '收留', '落脚', '结伴', '入队', '新成员', '同伴'],
    },
    {
        id: 'expedition',
        terms: ['探险', '外出', '搜刮', '远征', '废墟', '遗迹', '亲征', '小队', '侦搜', '探索', '归队', '返营', '出发', '坐标', '地图', '搜寻'],
    },
    {
        id: 'trader',
        terms: ['行商', '商队', '交易', '换物', '以物易物', '线人', '情报', '茶摊', '黑市', '铁皮箱', '商人'],
    },
    {
        id: 'fire',
        terms: ['着火', '起火', '失火', '火星', '扑救', '火势', '浓烟', '火塘', '营火', '取暖', '明火'],
    },
    {
        id: 'weather',
        terms: ['沙尘', '黄沙', '狂风', '暴风', '风沙', '酸雨', '寒潮', '酷暑', '浓雾', '避风', '雷雨'],
    },
    {
        id: 'morale',
        terms: ['士气', '崩溃', '绝望', '低迷', '鼓舞', '信心', '压抑', '恐慌', '松懈', '振作', '人心'],
    },
    {
        id: 'quest',
        terms: ['心愿', '愿望', '目标', '指令', '托付', '基石', '废土基石', '里程碑', '终章', '法令'],
    },
    {
        id: 'arsenal',
        terms: ['战备', '破片雷', '手雷', '炸药', '铁蒺藜', '拒马', '烟雾弹', '肾上腺素针', '武器', '装备', '卡组', '卡牌', '遗物', '战术'],
    },
]);

// 高频虚词/泛化词过滤（不参与 BM25 2-gram 匹配，避免假阳性）
const STOP_WORDS = new Set([
    '我们', '你们', '他们', '她们', '自己', '大家', '这里', '那里', '这个', '那个', '这些', '那些',
    '什么', '怎么', '怎样', '为什么', '如何', '哪里', '哪个', '多少', '是不是', '有没有',
    '今天', '昨天', '明天', '现在', '刚才', '之前', '以后', '之后', '最近', '上次', '这次', '下次', '一起', '一下',
    '可以', '应该', '需要', '必须', '可能', '已经', '还是', '或者', '但是', '不过', '因为', '所以', '如果', '虽然', '而且', '然后', '于是',
    '觉得', '感觉', '以为', '知道', '明白', '看看', '聊聊', '说说', '问问', '想想', '起来', '出来', '进去', '过来', '过去', '回来', '下去', '下来',
    '没有', '不是', '不会', '不能', '不要', '不用', '有点', '一些', '一点', '很多', '非常', '比较', '其实', '真的', '确实', '大概', '似乎', '好像',
    '事情', '情况', '东西', '地方', '时候', '问题', '方面', '结果', '经过', '概要', '变动', '状态', '纪要', '营地', '据点', '避难所', '营长', '主角',
    '当前', '本次', '本轮', '所有', '其他', '继续', '开始', '完成', '进行', '处理', '前往', '围绕', '交换', '看法', '近况', '档案', '召回', '记录',
    '顺利', '安全', '平安', '无明显', '回应', '展开', '一段', '一次', '一条', '一份',
]);

function cleanText(text, maxLen = 400) {
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function uniqueStrings(list) {
    return Array.from(new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').trim()).filter(Boolean)));
}

// 统一推导纪要显著度（兼容无 salience 字段的旧存档）
export function inferChronicleSalience(entry) {
    const explicit = String(entry?.salience || '').trim().toLowerCase();
    if (explicit && Object.prototype.hasOwnProperty.call(SALIENCE_LEVELS, explicit)) {
        return explicit;
    }
    const kind = String(entry?.kind || '').toLowerCase();
    const source = String(entry?.source || '').toLowerCase();
    const outcome = String(entry?.outcome || '').toLowerCase();
    const tagsText = Array.isArray(entry?.tags) ? entry.tags.join(' ') : '';
    const text = `${entry?.title || ''} ${entry?.overview || ''} ${entry?.impact || ''} ${tagsText}`;

    // 1. 里程碑级：绝不因上限被日常刷掉
    if (
        kind === 'raid'
        || kind === 'milestone'
        || kind === 'incident'
        || /里程碑|满月破围|满月|正式建营|建立据点|正式入营|招募|宿敌|结仇|叛乱|哗变|暗杀|破坏|心愿.*达成|重伤|阵亡|死亡|离队|逐出|驱逐/.test(text)
    ) {
        return 'milestone';
    }

    // 2. 高显著度：亲征、遇险/有伤亡、正文标签、废土基石、突发事件抉择、同伴自主处置、明显关系变动
    if (
        source === 'led-expedition'
        || source === 'body-tag'
        || outcome === 'rough'
        || outcome === 'defeat'
        || outcome === 'incident'
        || /主角亲征|遇险突围|有伤亡|废土基石|突发抉择|同伴自主处置|击退|伏击|重创|怨恨|好感\+|好感-|大涨|暴跌|信任/.test(text)
    ) {
        return 'high';
    }

    // 3. 低显著度：常规战备制作 / 例行琐事
    if (
        source === 'camp-craft'
        || (kind === 'note' && /战备制作|补给整理|例行/.test(text))
    ) {
        return 'low';
    }

    return 'normal';
}

// 分层保底淘汰：日常低显著度优先淘汰，里程碑与高显著度受保护
export function pruneChroniclesBySalience(list, { maxTotal = 140, maxProtected = 64 } = {}) {
    const arr = Array.isArray(list) ? list : [];
    if (arr.length <= maxTotal) return arr;

    const indexed = arr.map((item, idx) => ({
        item,
        idx,
        salience: inferChronicleSalience(item),
    }));

    const milestones = indexed.filter((x) => x.salience === 'milestone');
    const highs = indexed.filter((x) => x.salience === 'high');
    const normals = indexed.filter((x) => x.salience === 'normal');
    const lows = indexed.filter((x) => x.salience === 'low');

    // 先保留全部 milestone（若 milestone 自身超过 maxProtected 才裁最早）
    const keptProtected = milestones.length >= maxProtected
        ? milestones.slice(-maxProtected)
        : [...milestones, ...highs.slice(-(maxProtected - milestones.length))];

    const remainingSlots = Math.max(0, maxTotal - keptProtected.length);
    // 其余配额优先给近期 normal，若还有空再给近期 low
    const keptNormals = normals.slice(-remainingSlots);
    const leftForLow = Math.max(0, remainingSlots - keptNormals.length);
    const keptLows = leftForLow > 0 ? lows.slice(-leftForLow) : [];

    return [...keptProtected, ...keptNormals, ...keptLows]
        .sort((a, b) => a.idx - b.idx)
        .map((x) => x.item);
}

// 从当前存档与配置动态提取实体词典（角色名、地点名、设施名、资源/战备/基石/法令名）
export function extractGameEntityTerms({ state = null, config = null, extraNames = [], chronicles = [] } = {}) {
    const raw = [];
    const add = (val) => {
        const s = cleanText(val, 32);
        if (s && s.length >= 2) raw.push(s);
    };

    if (state?.camp?.name) add(state.camp.name);
    for (const surv of Object.values(state?.survivors?.byId || {})) {
        if (!surv) continue;
        add(surv.name);
        if (surv.roleTitle && surv.roleTitle.length >= 2) add(surv.roleTitle);
    }
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp?.destName) add(exp.destName);
    }
    for (const ev of Array.isArray(state?.events?.active) ? state.events.active : []) {
        if (ev?.title) add(ev.title);
    }
    for (const raid of Array.isArray(state?.raids?.queue) ? state.raids.queue : []) {
        if (raid?.title) add(raid.title);
    }
    for (const item of Array.isArray(chronicles) ? chronicles : []) {
        for (const p of Array.isArray(item?.participants) ? item.participants : []) add(p);
        if (item?.location) add(item.location);
    }

    for (const b of Array.isArray(config?.buildings) ? config.buildings : []) add(b?.name);
    for (const d of Array.isArray(config?.destinations) ? config.destinations : []) add(d?.name);
    for (const r of Array.isArray(config?.resources) ? config.resources : []) add(r?.name);
    for (const name of Array.isArray(extraNames) ? extraNames : []) add(name);

    // 常见关键废土专名兜底（即使老配置里没配也精准成词）
    for (const builtin of ['铁锈帮', '旧诊所', '旧国道', '旧砖窑', '滤水塔', '医疗棚', '瞭望塔', '战前热餐', '破片雷', '铁蒺藜', '烟雾弹', '肾上腺素针', '满月破围']) {
        add(builtin);
    }

    // 过滤泛化词，并按词长降序排列（最长实体优先匹配）
    return uniqueStrings(raw)
        .filter((term) => !STOP_WORDS.has(term))
        .sort((a, b) => b.length - a.length);
}

// 文本分词：精确动态实体 + 去停用词中文 2/3-gram（无单字噪声）+ 英文数字 + 废土语义槽
export function tokenizeMemoryText(text, entityTerms = []) {
    const raw = String(text || '').trim();
    if (!raw) return { tokens: [], entities: [], slots: [] };

    const lower = raw.toLowerCase();
    const tokens = [];
    const matchedEntities = [];
    const matchedSlots = [];

    // 1. 动态游戏实体精确匹配（产出高权 ent:xxx 及原词）
    const seenEnt = new Set();
    for (const term of entityTerms) {
        if (!term || term.length < 2) continue;
        if (raw.includes(term) || lower.includes(term.toLowerCase())) {
            const key = term.toLowerCase();
            if (!seenEnt.has(key)) {
                seenEnt.add(key);
                matchedEntities.push(term);
            }
            tokens.push(`ent:${key}`);
            tokens.push(key);
        }
    }

    // 2. 废土语义概念槽映射（对称展开，消除同义词鸿沟）
    const seenSlot = new Set();
    for (const slot of WASTELAND_CONCEPT_SLOTS) {
        let hitCount = 0;
        for (const kw of slot.terms) {
            if (raw.includes(kw)) {
                hitCount += 1;
                if (hitCount >= 2) break;
            }
        }
        if (hitCount > 0) {
            if (!seenSlot.has(slot.id)) {
                seenSlot.add(slot.id);
                matchedSlots.push(slot.id);
            }
            tokens.push(`__slot:${slot.id}`);
            if (hitCount >= 2) tokens.push(`__slot:${slot.id}`);
        }
    }

    // 3. 词法切分：中文片段仅产 2-gram（核心）与 3-gram（长词补充），严禁产生单字噪声；英文数字保留
    const segmentRe = /[a-z0-9_-]{2,}|[\u3400-\u9fff]+/gi;
    let m;
    while ((m = segmentRe.exec(lower)) !== null) {
        const seg = m[0];
        if (!seg) continue;
        if (/^[\u3400-\u9fff]+$/u.test(seg)) {
            if (seg.length === 1) {
                // 仅当整段是极少见的独立单字且为专名时不丢，否则一律跳过防单字串台
                continue;
            }
            if (seg.length === 2) {
                if (!STOP_WORDS.has(seg)) tokens.push(seg);
                continue;
            }
            for (let i = 0; i <= seg.length - 2; i += 1) {
                const bi = seg.slice(i, i + 2);
                if (!STOP_WORDS.has(bi)) tokens.push(bi);
            }
            // 对较短的 3-4 字核心短语补 3-gram 提升专名区分度
            if (seg.length >= 3 && seg.length <= 12) {
                for (let i = 0; i <= seg.length - 3; i += 1) {
                    const tri = seg.slice(i, i + 3);
                    if (!STOP_WORDS.has(tri)) tokens.push(tri);
                }
            }
        } else {
            if (seg.length >= 2 && !STOP_WORDS.has(seg)) {
                tokens.push(seg);
            }
        }
    }

    return {
        tokens,
        entities: matchedEntities,
        slots: matchedSlots,
    };
}

// 解析 ACU 文本中的天数（如 "第12天" / "Day 12"），避免所有 ACU 行都变成 day=0
export function parseDayFromText(text) {
    const str = String(text || '');
    const cn = str.match(/第\s*(\d{1,4})\s*天/);
    if (cn) {
        const n = Number(cn[1]);
        if (Number.isFinite(n) && n >= 1) return n;
    }
    const en = str.match(/\bday\s*[-:#]?\s*(\d{1,4})\b/i);
    if (en) {
        const n = Number(en[1]);
        if (Number.isFinite(n) && n >= 1) return n;
    }
    return 0;
}

// 标准化 ACU 纪要表条目：补齐推断天数、参与者实体与显著度，消除旧实现 day=0 尾部偏置
export function enrichChronicleRecord(item, { entityTerms = [], survivorNames = [], currentDay = 1, acuRowRatio = null } = {}) {
    const rawDay = Number(item?.day) || 0;
    const textForParse = `${item?.title || ''} ${item?.overview || ''} ${item?.details || ''} ${item?.summary || ''}`;
    let day = rawDay > 0 ? rawDay : parseDayFromText(textForParse);
    let estimatedDay = false;
    if (day <= 0 && acuRowRatio != null) {
        // 按行号在 [1, currentDay] 间平滑估算，且标记为估算避免覆盖真实记录新近度
        day = Math.max(1, Math.round(1 + Math.max(0, currentDay - 1) * acuRowRatio));
        estimatedDay = true;
    }

    const existingParticipants = uniqueStrings(item?.participants || []);
    const inferredParticipants = [...existingParticipants];
    for (const name of survivorNames) {
        if (name && name.length >= 2 && textForParse.includes(name) && !inferredParticipants.includes(name)) {
            inferredParticipants.push(name);
        }
    }

    const salience = inferChronicleSalience(item);
    return {
        ...item,
        day,
        _estimatedDay: estimatedDay,
        participants: inferredParticipants,
        salience,
    };
}

// 计算两条纪要的 2-gram Jaccard 相似度用于跨源去重（避免生存账本与 ACU 纪要表重复占槽）
function textBigramSet(text) {
    const s = String(text || '').replace(/[^\u3400-\u9fffa-z0-9]/gi, '').toLowerCase();
    const out = new Set();
    if (s.length < 2) {
        if (s) out.add(s);
        return out;
    }
    for (let i = 0; i < s.length - 1; i += 1) {
        out.add(s.slice(i, i + 2));
    }
    return out;
}

function jaccardSimilarity(setA, setB) {
    if (!setA.size || !setB.size) return 0;
    let inter = 0;
    const [small, large] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
    for (const x of small) {
        if (large.has(x)) inter += 1;
    }
    const union = setA.size + setB.size - inter;
    return union > 0 ? inter / union : 0;
}

// 构造加权查询向量（本轮输入主权 + 近 2 轮对话实体/槽位补全指代 + 地点提示）
export function buildWeightedQuery({
    queryText = '',
    recentTurns = [],
    locationHint = '',
    entityTerms = [],
    extraKeywords = [],
} = {}) {
    const weights = new Map(); // token -> weight
    const queryEntities = new Set();
    const querySlots = new Set();

    const addWeight = (tok, w) => {
        if (!tok || !(w > 0)) return;
        weights.set(tok, Math.max(weights.get(tok) || 0, w));
    };

    // 1. 本轮玩家输入（最高权重）
    const mainTok = tokenizeMemoryText(queryText, entityTerms);
    for (const e of mainTok.entities) queryEntities.add(e);
    for (const s of mainTok.slots) querySlots.add(s);
    for (const tok of mainTok.tokens) {
        if (tok.startsWith('ent:')) addWeight(tok, 1.9);
        else if (tok.startsWith('__slot:')) addWeight(tok, 0.9);
        else addWeight(tok, 1.0);
    }

    // 2. 地点提示
    if (locationHint) {
        const locTok = tokenizeMemoryText(locationHint, entityTerms);
        for (const e of locTok.entities) queryEntities.add(e);
        for (const s of locTok.slots) querySlots.add(s);
        for (const tok of locTok.tokens) {
            if (tok.startsWith('ent:')) addWeight(tok, 1.35);
            else if (tok.startsWith('__slot:')) addWeight(tok, 0.55);
            else addWeight(tok, 0.6);
        }
    }

    // 3. 额外关键词
    for (const kw of Array.isArray(extraKeywords) ? extraKeywords : []) {
        const kwTok = tokenizeMemoryText(kw, entityTerms);
        for (const e of kwTok.entities) queryEntities.add(e);
        for (const s of kwTok.slots) querySlots.add(s);
        for (const tok of kwTok.tokens) {
            if (tok.startsWith('ent:')) addWeight(tok, 1.2);
            else if (tok.startsWith('__slot:')) addWeight(tok, 0.5);
            else addWeight(tok, 0.55);
        }
    }

    // 4. 近 2 轮上下文指代补全（仅提实体、语义槽和低权 2-gram，防止上轮废话反客为主）
    // 若本轮输入既无实体/语义槽、也不含指代承接词（如“点点头吹会儿风”），大幅压低近轮权重避免噪音穿透
    const hasCorefCue = /那件|那个|那些|上次|之前|早先|后来|怎么样|好了没|出岔子|他|她|它|这事|那事|刚才|那次|那批/.test(String(queryText || ''));
    const recentScale = (queryEntities.size > 0 || querySlots.size > 0 || hasCorefCue) ? 1.0 : 0.2;
    const turns = (Array.isArray(recentTurns) ? recentTurns : [])
        .map((t) => cleanText(t, 360))
        .filter(Boolean)
        .slice(-2);

    turns.forEach((turnText, idx) => {
        // 越近的一轮权重略高
        const decay = (idx === turns.length - 1 ? 1.0 : 0.72) * recentScale;
        const rt = tokenizeMemoryText(turnText, entityTerms);
        if (recentScale >= 0.5) {
            for (const e of rt.entities) queryEntities.add(e);
            for (const s of rt.slots) querySlots.add(s);
        }
        for (const tok of rt.tokens) {
            if (tok.startsWith('ent:')) addWeight(tok, 0.85 * decay);
            else if (tok.startsWith('__slot:')) addWeight(tok, 0.45 * decay);
            else if (tok.length >= 2) addWeight(tok, 0.25 * decay);
        }
    });

    return {
        weights,
        queryEntities: [...queryEntities],
        querySlots: [...querySlots],
        hasMainQuery: mainTok.tokens.length > 0,
    };
}

// BM25F 多字段建索引与打分
function buildBm25fCorpus(records, entityTerms) {
    const df = new Map();
    const fieldTotals = Object.fromEntries(FIELD_SPEC.map((f) => [f.key, 0]));
    const docs = records.map((rec, idx) => {
        const entityText = [
            ...(Array.isArray(rec.participants) ? rec.participants : []),
            rec.location || '',
            ...(Array.isArray(rec.tags) ? rec.tags : []),
        ].join(' ');
        const fieldTexts = {
            entities: entityText,
            title: String(rec.title || ''),
            overview: String(rec.overview || rec.summary || ''),
            details: `${rec.details || ''} ${rec.impact || ''}`.trim(),
        };

        const fields = {};
        const docUnique = new Set();
        const docEntities = new Set();
        const docSlots = new Set();

        for (const spec of FIELD_SPEC) {
            const parsed = tokenizeMemoryText(fieldTexts[spec.key], entityTerms);
            const tf = new Map();
            for (const tok of parsed.tokens) {
                tf.set(tok, (tf.get(tok) || 0) + 1);
                docUnique.add(tok);
            }
            for (const e of parsed.entities) docEntities.add(e);
            for (const s of parsed.slots) docSlots.add(s);
            fields[spec.key] = { tf, length: parsed.tokens.length };
            fieldTotals[spec.key] += parsed.tokens.length;
        }

        for (const tok of docUnique) {
            df.set(tok, (df.get(tok) || 0) + 1);
        }

        return {
            rec,
            idx,
            fields,
            entities: docEntities,
            slots: docSlots,
            dedupBigrams: textBigramSet(`${rec.title || ''} ${rec.overview || rec.summary || ''}`),
        };
    });

    const N = Math.max(1, docs.length);
    const avgLen = Object.fromEntries(
        FIELD_SPEC.map((f) => [f.key, Math.max(1, fieldTotals[f.key] / N)]),
    );

    return { docs, df, N, avgLen };
}

function scoreDocBm25f(doc, queryWeights, corpus) {
    if (!queryWeights.size || corpus.N === 0) {
        return { bm25: 0, matchedTerms: [], matchedSlots: [], matchedEntities: [] };
    }

    let score = 0;
    const matchedTerms = [];
    const matchedSlots = [];
    const matchedEntities = [];

    for (const [tok, qWeight] of queryWeights.entries()) {
        let pseudoTf = 0;
        for (const spec of FIELD_SPEC) {
            const f = doc.fields[spec.key];
            const rawTf = f.tf.get(tok) || 0;
            if (rawTf <= 0) continue;
            const norm = 1 - spec.b + spec.b * (f.length / corpus.avgLen[spec.key]);
            pseudoTf += (spec.weight * rawTf) / Math.max(0.25, norm);
        }
        if (pseudoTf <= 0) continue;

        const docFreq = corpus.df.get(tok) || 0;
        const idf = Math.log(1 + (corpus.N - docFreq + 0.5) / (docFreq + 0.5));
        const termScore = qWeight * idf * (pseudoTf / (BM25F_K1 + pseudoTf));
        score += termScore;

        if (tok.startsWith('ent:')) {
            matchedEntities.push(tok.slice(4));
        } else if (tok.startsWith('__slot:')) {
            matchedSlots.push(tok.slice(7));
        } else if (matchedTerms.length < 6) {
            matchedTerms.push(tok);
        }
    }

    return {
        bm25: score,
        matchedTerms,
        matchedSlots: uniqueStrings(matchedSlots),
        matchedEntities: uniqueStrings(matchedEntities),
    };
}

function computeRecencyBoost(rec, currentDay) {
    const day = Number(rec?.day) || 0;
    if (day <= 0) return 0.15;
    const age = Math.max(0, currentDay - day);
    const base = 1.6 / (1 + age / 7);
    // 估算日期（无显式天数的 ACU 行）权重减半，避免压过有明确天数的最新记录
    return rec._estimatedDay ? base * 0.5 : base;
}

function computeSalienceBoost(salience) {
    if (salience === 'milestone') return 2.4;
    if (salience === 'high') return 1.25;
    if (salience === 'low') return -0.35;
    return 0.2;
}

function involvesPerson(doc, name) {
    if (!name) return false;
    const clean = String(name).trim();
    if (!clean) return false;
    if (doc.entities.has(clean)) return true;
    if (Array.isArray(doc.rec.participants) && doc.rec.participants.includes(clean)) return true;
    const hay = `${doc.rec.title || ''} ${doc.rec.overview || ''} ${doc.rec.details || ''} ${doc.rec.summary || ''}`;
    return hay.includes(clean);
}

function formatSlotLabel(slot) {
    if (slot === 'anchor') return '关键经历';
    if (slot === 'query') return '话题相关';
    if (slot === 'entity') return '人物/地点';
    if (slot === 'recent') return '近期大事';
    return '过往纪要';
}

// 统一混合记忆召回入口（支持 npc / event / main / expedition 四种模式）
export function recallCampMemories({
    mode = 'npc',
    queryText = '',
    recentTurns = [],
    target = null,
    nearby = [],
    locationHint = '',
    state = null,
    config = null,
    stateChronicles = null,
    acuRecords = [],
    allowedEntityNames = null,
    limit = null,
    minMainScore = 1.65,
} = {}) {
    const resolvedLimit = Number.isInteger(limit) && limit > 0
        ? limit
        : (mode === 'main' ? 5 : (mode === 'expedition' ? 4 : 6));

    const currentDay = Number(state?.clock?.day) || 1;
    const rawStateChrs = Array.isArray(stateChronicles)
        ? stateChronicles
        : (Array.isArray(state?.chronicles) ? state.chronicles : []);
    const rawAcuChrs = Array.isArray(acuRecords) ? acuRecords : [];

    if (!rawStateChrs.length && !rawAcuChrs.length) {
        return {
            entries: [],
            promptBlock: '',
            diagnostics: { mode, totalCandidates: 0, selectedCount: 0, queryEntities: [], querySlots: [] },
        };
    }

    const targetName = cleanText(target?.name || target?.id || '', 40);
    const nearbyNames = uniqueStrings((Array.isArray(nearby) ? nearby : []).map((s) => s?.name || s?.id || ''));
    const survivorNames = uniqueStrings([
        ...Object.values(state?.survivors?.byId || {}).map((s) => s?.name),
        targetName,
        ...nearbyNames,
    ]);

    const entityTerms = extractGameEntityTerms({
        state,
        config,
        extraNames: [targetName, ...nearbyNames, locationHint, ...(Array.isArray(allowedEntityNames) ? allowedEntityNames : [])],
        chronicles: rawStateChrs,
    });

    // 合并候选并补齐天数/参与者/显著度
    const enriched = [];
    for (const item of rawStateChrs) {
        if (!item) continue;
        const summary = cleanText(item.overview || item.summary || item.title || '', 260);
        if (!summary) continue;
        enriched.push(enrichChronicleRecord(item, { entityTerms, survivorNames, currentDay }));
    }
    for (let i = 0; i < rawAcuChrs.length; i += 1) {
        const item = rawAcuChrs[i];
        if (!item) continue;
        const summary = cleanText(item.overview || item.summary || item.title || '', 260);
        if (!summary) continue;
        const ratio = rawAcuChrs.length > 1 ? i / (rawAcuChrs.length - 1) : 0.5;
        enriched.push(enrichChronicleRecord(item, { entityTerms, survivorNames, currentDay, acuRowRatio: ratio }));
    }

    if (!enriched.length) {
        return {
            entries: [],
            promptBlock: '',
            diagnostics: { mode, totalCandidates: 0, selectedCount: 0, queryEntities: [], querySlots: [] },
        };
    }

    // 探险模式隔离：只保留与目的地或随行小队成员或本轮指令直接相关的记录，绝不混入留守琐事
    const allowSet = Array.isArray(allowedEntityNames) && allowedEntityNames.length
        ? new Set(allowedEntityNames.map((n) => cleanText(n, 40)).filter(Boolean))
        : null;

    const corpus = buildBm25fCorpus(enriched, entityTerms);

    // 跨源去重（精确前缀 + 高 Jaccard 相似度）：
    // 同一天（|dayA - dayB| <= 1）或跨源（survival vs acu-table）才判为同一事件重复；
    // 不同天数的独立探险/事件（如第 3 天与第 7 天两次去同一诊所）绝不互吃！
    const dedupDocs = [];
    const seenExactKey = new Set();
    for (const doc of corpus.docs) {
        const prefix = cleanText(doc.rec.overview || doc.rec.summary || doc.rec.title || '', 72);
        if (!prefix) continue;
        const isAcu = doc.rec.source === 'acu-table';
        const exactKey = `${isAcu ? 'acu' : 'surv'}|${doc.rec.day || 0}|${prefix}`;
        if (seenExactKey.has(exactKey)) continue;

        const dupIdx = dedupDocs.findIndex((existing) => {
            const existingAcu = existing.rec.source === 'acu-table';
            const crossSource = isAcu !== existingAcu;
            const dayA = Number(existing.rec.day) || 0;
            const dayB = Number(doc.rec.day) || 0;
            const sameWindow = dayA === 0 || dayB === 0 || Math.abs(dayA - dayB) <= 1;
            if (!sameWindow) return false;
            if (!crossSource && existing.rec.id && doc.rec.id && existing.rec.id !== doc.rec.id && dayA !== dayB) {
                return false;
            }
            const existingPrefix = cleanText(existing.rec.overview || existing.rec.summary || existing.rec.title || '', 72);
            if (existingPrefix === prefix) return true;
            return jaccardSimilarity(existing.dedupBigrams, doc.dedupBigrams) >= 0.74;
        });
        if (dupIdx >= 0) {
            // 优先保留结构更完整的生存纪要（带显式地点/参与者/类型），其次比较详情长度
            const prev = dedupDocs[dupIdx];
            const prevRich = String(prev.rec.details || '').length
                + (prev.rec._estimatedDay ? 0 : 40)
                + (prev.rec.source === 'acu-table' ? 0 : 80);
            const curRich = String(doc.rec.details || '').length
                + (doc.rec._estimatedDay ? 0 : 40)
                + (doc.rec.source === 'acu-table' ? 0 : 80);
            if (curRich > prevRich) dedupDocs[dupIdx] = doc;
            continue;
        }
        seenExactKey.add(exactKey);
        dedupDocs.push(doc);
    }

    // 构造加权查询
    const query = buildWeightedQuery({
        queryText,
        recentTurns,
        locationHint,
        entityTerms,
        extraKeywords: mode === 'event' ? [targetName, ...nearbyNames] : [],
    });

    // 为每条去重后的候选计算分项得分
    const scored = [];
    for (const doc of dedupDocs) {
        const bm = scoreDocBm25f(doc, query.weights, corpus);
        const hitsTarget = targetName ? involvesPerson(doc, targetName) : false;
        let hitsNearbyCount = 0;
        for (const n of nearbyNames) {
            if (involvesPerson(doc, n)) hitsNearbyCount += 1;
        }
        const hitsLocation = Boolean(
            locationHint
            && (doc.rec.location === locationHint || doc.entities.has(locationHint) || `${doc.rec.title} ${doc.rec.overview}`.includes(locationHint)),
        );

        // 探险模式隔离过滤：既没命中目的地、也没命中白名单队员、且非强查询命中，跳过
        if (mode === 'expedition' && allowSet) {
            let hitsAllow = hitsLocation;
            if (!hitsAllow) {
                for (const name of allowSet) {
                    if (involvesPerson(doc, name)) {
                        hitsAllow = true;
                        break;
                    }
                }
            }
            if (!hitsAllow && bm.bm25 < minMainScore * 1.4) continue;
        }

        const recency = computeRecencyBoost(doc.rec, currentDay);
        const salienceBoost = computeSalienceBoost(doc.rec.salience);
        const typeBonus = doc.rec.kind === 'raid'
            ? 1.1
            : (doc.rec.kind === 'expedition' || doc.rec.kind === 'event' ? 0.65 : (doc.rec.kind === 'interaction' ? 0.45 : 0));

        const targetBonus = hitsTarget ? 2.8 : 0;
        const nearbyBonus = Math.min(2, hitsNearbyCount) * 1.1;
        const locationBonus = hitsLocation ? 1.5 : 0;

        // 锚点分（专用于保底角色核心转折/宿怨/心愿记忆，不受无关日常刷屏影响）
        const anchorScore = (hitsTarget ? 8 : 0)
            + (SALIENCE_LEVELS[doc.rec.salience] || 0) * 3.8
            + bm.bm25 * 0.55
            + recency * 0.65
            + typeBonus;

        // 查询相关分（专用于切题召回）
        const queryScore = bm.bm25 * 2.25
            + (hitsTarget ? 1.6 : 0)
            + nearbyBonus * 0.7
            + locationBonus
            + salienceBoost * 0.6
            + recency * 0.7;

        // 近期营地大事分
        const ageDays = doc.rec.day > 0 ? Math.max(0, currentDay - doc.rec.day) : 99;
        const recentEventScore = (ageDays <= 4 ? 3.5 : (ageDays <= 8 ? 1.5 : 0))
            + (SALIENCE_LEVELS[doc.rec.salience] || 0) * 2.6
            + typeBonus
            + recency;

        const totalScore = queryScore + targetBonus * 0.5 + salienceBoost * 0.4 + typeBonus * 0.5;

        scored.push({
            doc,
            rec: doc.rec,
            bm25: bm.bm25,
            matchedTerms: bm.matchedTerms,
            matchedSlots: bm.matchedSlots,
            matchedEntities: bm.matchedEntities,
            hitsTarget,
            hitsNearbyCount,
            hitsLocation,
            ageDays,
            recency,
            salienceBoost,
            anchorScore,
            queryScore,
            recentEventScore,
            totalScore,
        });
    }

    const picked = [];
    const pickedIds = new Set();
    const take = (candidate, slotName) => {
        if (!candidate || picked.length >= resolvedLimit) return false;
        const id = candidate.rec.id || `${candidate.doc.idx}`;
        if (pickedIds.has(id)) return false;
        pickedIds.add(id);
        picked.push({
            ...candidate.rec,
            _recallMeta: {
                slot: slotName,
                slotLabel: formatSlotLabel(slotName),
                score: Number(candidate.totalScore.toFixed(2)),
                bm25: Number(candidate.bm25.toFixed(2)),
                salience: candidate.rec.salience,
                matchedEntities: candidate.matchedEntities,
                matchedSlots: candidate.matchedSlots,
                matchedTerms: candidate.matchedTerms,
            },
        });
        return true;
    };

    if (mode === 'npc' || mode === 'event') {
        // 配额 1：针对 target 的高显著度/关键经历保底槽（最多 2 槽，防宿怨/救命/心愿被日常聊水淹没）
        const anchorQuota = targetName ? Math.min(2, Math.max(1, Math.floor(resolvedLimit / 3))) : 0;
        if (anchorQuota > 0) {
            const targetAnchors = scored
                .filter((c) => c.hitsTarget)
                .sort((a, b) => {
                    const salDiff = (SALIENCE_LEVELS[b.rec.salience] || 0) - (SALIENCE_LEVELS[a.rec.salience] || 0);
                    if (salDiff !== 0) return salDiff;
                    return b.anchorScore - a.anchorScore || (b.rec.day || 0) - (a.rec.day || 0);
                });
            let taken = 0;
            for (const c of targetAnchors) {
                if (taken >= anchorQuota) break;
                // 第 1 槽必保最高显著度；第 2 槽优先保 high/milestone，否则留给 BM25 查询槽
                if (taken === 1 && (SALIENCE_LEVELS[c.rec.salience] || 0) < SALIENCE_LEVELS.high && query.hasMainQuery) {
                    break;
                }
                if (take(c, 'anchor')) taken += 1;
            }
        }

        // 配额 2：BM25F + 同义词槽 + 近 2 轮指代 查询相关性槽（最多 3 槽，支持跨人/跨地点切题召回）
        const queryQuota = Math.min(3, Math.max(1, resolvedLimit - picked.length - 1));
        if (query.weights.size > 0 && queryQuota > 0) {
            const queryRanked = scored
                .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`) && (c.bm25 >= 0.45 || c.hitsLocation))
                .sort((a, b) => b.queryScore - a.queryScore || b.bm25 - a.bm25);
            let taken = 0;
            for (const c of queryRanked) {
                if (taken >= queryQuota) break;
                if (take(c, 'query')) taken += 1;
            }
        }

        // 配额 3：近期高显著度营地大事槽（1 槽）
        if (picked.length < resolvedLimit) {
            const recentPool = scored
                .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`) && c.ageDays <= 6 && (SALIENCE_LEVELS[c.rec.salience] || 0) >= SALIENCE_LEVELS.normal)
                .sort((a, b) => b.recentEventScore - a.recentEventScore || (b.rec.day || 0) - (a.rec.day || 0));
            if (recentPool.length) {
                take(recentPool[0], 'recent');
            }
        }

        // 兜底补齐：按综合分补足剩余槽位（仅在候选具备相关性、同场或显著度时补齐）
        if (picked.length < resolvedLimit) {
            const rest = scored
                .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`))
                .sort((a, b) => b.totalScore - a.totalScore || (b.rec.day || 0) - (a.rec.day || 0));
            for (const c of rest) {
                if (picked.length >= resolvedLimit) break;
                take(c, c.hitsTarget ? 'anchor' : (c.bm25 > 0.35 ? 'query' : 'recent'));
            }
        }
    } else if (mode === 'expedition') {
        // 探险模式：优先目的地与随行队员强相关历史
        const ranked = scored
            .filter((c) => c.hitsLocation || c.bm25 >= 0.6 || (allowSet && [...allowSet].some((n) => involvesPerson(c.doc, n))))
            .sort((a, b) => b.queryScore - a.queryScore || b.anchorScore - a.anchorScore);
        for (const c of ranked) {
            if (picked.length >= resolvedLimit) break;
            take(c, c.bm25 >= 0.8 ? 'query' : 'entity');
        }
    } else {
        // main 主线自由输入模式：精准命中优先 + 提及实体显著度保底 + 近期重要营地大事
        // 1) 查询相关性强命中（最多 3 槽）
        const strongQuery = scored
            .filter((c) => c.bm25 >= minMainScore || (c.matchedEntities.length > 0 && c.bm25 >= 0.7))
            .sort((a, b) => b.queryScore - a.queryScore || b.bm25 - a.bm25);
        let qTaken = 0;
        for (const c of strongQuery) {
            if (qTaken >= Math.min(3, resolvedLimit)) break;
            if (take(c, 'query')) qTaken += 1;
        }

        // 2) 若本轮输入或近 2 轮提到了具体实体（人名/地名），保底 1 条该实体最高显著度转折/宿怨/里程碑
        if (picked.length < resolvedLimit && query.queryEntities.length > 0) {
            const entSet = new Set(query.queryEntities);
            const entityMilestones = scored
                .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`)
                    && [...entSet].some((e) => involvesPerson(c.doc, e) || c.doc.entities.has(e)))
                .sort((a, b) => {
                    const salDiff = (SALIENCE_LEVELS[b.rec.salience] || 0) - (SALIENCE_LEVELS[a.rec.salience] || 0);
                    if (salDiff !== 0) return salDiff;
                    return b.totalScore - a.totalScore || (b.rec.day || 0) - (a.rec.day || 0);
                });
            if (entityMilestones.length) {
                take(entityMilestones[0], 'entity');
            }
        }

        // 3) 近期重要营地大事/私聊/自主处置（仅当最近 3 天内存在 milestone/high 纪要，且最多补 1 槽）
        if (picked.length < resolvedLimit) {
            const recentHighlights = scored
                .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`)
                    && c.ageDays <= 3
                    && ((SALIENCE_LEVELS[c.rec.salience] || 0) >= SALIENCE_LEVELS.high
                        || c.rec.source === 'delegated-expedition'
                        || c.rec.source === 'npc-autonomy'
                        || c.rec.source === 'op'))
                .sort((a, b) => b.recentEventScore - a.recentEventScore || (b.rec.day || 0) - (a.rec.day || 0));
            if (recentHighlights.length) {
                take(recentHighlights[0], 'recent');
            }
        }
    }

    // 格式化注入块（按天数升序或保持重要度排序？保持槽位优先，让最高相关/最关键记忆排最前面，模型注意力最强）
    const header = mode === 'main'
        ? '[营地记忆召回（按当前对话话题、提及人物与近期大事自动检索，叙事与对白可自然承接，无需生硬复述）]'
        : (mode === 'expedition'
            ? '[探险相关过往记忆（仅限当前目的地与随行队员的既往经历，供现场呼应）]'
            : '[相关纪要召回（按当前话题、人物关键经历与近期大事自动检索，对话时可自然提及，无需生硬复述）]');

    const promptBlock = picked.length
        ? [
            header,
            ...picked.map((e, i) => {
                const dayTag = e.day > 0 ? `第${e.day}天·` : '';
                const slotTag = e._recallMeta?.slotLabel || '过往纪要';
                const ov = cleanText(e.overview || e.summary || e.title, 145);
                const dt = e.details && e.details !== ov ? ` 经过：${cleanText(e.details, 145)}` : '';
                const imp = e.impact ? `（${cleanText(e.impact, 84)}）` : '';
                return `${i + 1}. [${dayTag}${slotTag}] 【${cleanText(e.title || '纪要', 42)}】概要：${ov}${dt}${imp}`;
            }),
        ].join('\n')
        : '';

    return {
        entries: picked,
        promptBlock,
        diagnostics: {
            mode,
            totalCandidates: dedupDocs.length,
            selectedCount: picked.length,
            queryEntities: query.queryEntities,
            querySlots: query.querySlots,
            slotsUsed: picked.map((e) => e._recallMeta?.slot),
        },
    };
}
