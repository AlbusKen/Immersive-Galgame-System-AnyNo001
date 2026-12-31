// 营地记忆混合召回纯函数引擎（0ms 零额外 API 延迟）：
// - 架构：动态游戏实体词典 + 无单字噪声中文分词 + 废土语义同义词槽 + BM25F 多字段分权
//         + 1-hop 正向 PMI 共现图谱扩散与 Hub 抑制 + 多路 RRF(k=24) 融合
//         + 0ms 时间回溯线索识别与平滑指数半衰期衰减 + 纯闲聊门控
//         + 显著度（Salience）分级永不淘汰 + 配额制选条与 MMR 多样性惩罚 + 语料指纹 LRU 缓存；
// - 同时兼容生存账本（state.chronicles）与数据库 ACU 纪要/总结表（exportTableAsJson）；
// - 严禁导入 visual / host / core。

const BM25F_K1 = 1.4;

export const CORPUS_CACHE_MAX = 8;
export const RRF_K = 24;
export const DEFAULT_MMR_JACCARD_THRESHOLD = 0.55;
export const DEFAULT_MMR_PENALTY = 0.78;

const TOP_COOCCURRENCE_EDGES_PER_ENTITY = 8;
const TOP_COOCCURRENCE_EDGES_PER_CONCEPT = 12;
const MIN_COOCCURRENCE_COUNT = 2;
const GRAPH_SATURATION_TAU = 0.42;
const RECENCY_HALF_LIFE_DAYS = 7;
const RETROSPECTIVE_HALF_LIFE_DAYS = 45;

const RRF_CHANNEL_WEIGHTS = Object.freeze({
    entity: 0.35,
    lexical: 0.30,
    concept: 0.20,
    graph: 0.15,
});

// 0ms 通用时间回溯 / 前后演变与因果线索正则
export const TEMPORAL_RETROSPECTIVE_CUE_REGEX =
    /(最早|当初|最初|一开始|第一次|起初|起先|从前|以前|早先|从头|昔日|当年|怎么来的|来龙去脉|始末|回顾|前后|对比|变化|演变|一路走来|一路以来|之前发生|那次|那回|那场|当初那|变化多大|前后对比|最早一次|源头|起因)/;

// 显式早期源头/演变回溯线索（用于在存在相关性时温和抵消新近偏置）
const EXPLICIT_ORIGIN_CUE_REGEX =
    /(最早|当初|最初|一开始|第一次|起初|起先|从前|以前|早先|从头|昔日|当年|怎么来的|来龙去脉|始末|源头|起因|最早一次)/;

// 明确中文指代/承接追问线索（触发近 2 轮上下文全权补全）
const EXPLICIT_COREFERENCE_CUE_REGEX =
    /(那件|那个|那些|那位|那家伙|那件事|那笔账|那份|那人|上次|之前|早先|后来|之后|当初|那时|那时候|刚才|那次|那回|那场|那批|这事|那事|还记得|回想起|怎么样|好了没|好点没|出岔子|结果呢|下落|解决了吗|找到没|找着没|谈妥没)/;

// 人称代词弱指代线索
const PRONOUN_FOLLOWUP_REGEX = /(?:他|她|它|他们|她们|这人|那人|这家伙)/;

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
    // Phase 5B 2.0 新增 4 个核心语义概念槽（18 -> 22）
    {
        id: 'custom_inventions',
        label: '#自创设施与发明',
        terms: ['蓝图', '自创', '自创设施', '自研', '改装', '歌厅', 'KTV', 'ktv', '隔音', '酒坊', '酒馆', '澡堂', '浴室', '创意', '发明', '插件', '改造', '工程图', '试制'],
    },
    {
        id: 'industry_grid',
        label: '#电网与工业事故',
        terms: ['电网', '停电', '过载', '跳闸', '工单', '炼钢', '精炼钢', '零件', '精密零件', '燃料', '柴油', '供暖', '热网', '极寒', '酸雨', '噪音', '维修', '保险丝', '配电'],
    },
    {
        id: 'regional_diplomacy',
        label: '#聚落外交与商队',
        terms: ['前哨', '前哨站', '补给线', '车队', '载具', '聚落', '商队', '铁锈驿站', '灰岭农社', '红盾', '红盾堡', '游帮', '贸易', '声望', '合同', '外交', '信用票'],
    },
    {
        id: 'council_megaproject',
        label: '#派系议会与奇迹进度',
        terms: ['议会', '营火', '营火议会', '派系', '思潮', '铁幕', '重工铁幕', '绿洲', '绿洲共生', '战团', '流浪战团', '大师', '工种大师', '奇迹', '奇迹工程', '电台塔', '地热穹顶', '远征列车'],
    },
]);

const WASTELAND_SLOT_IDS = WASTELAND_CONCEPT_SLOTS.map((slot) => slot.id);
const WASTELAND_SLOT_TOKENS = WASTELAND_SLOT_IDS.map((id) => `__slot:${id}`);
const WASTELAND_SLOT_PREFIX_INDEX = new Map();
let WASTELAND_SLOT_KW_COUNT = 0;
for (let slotIdx = 0; slotIdx < WASTELAND_CONCEPT_SLOTS.length; slotIdx += 1) {
    const seenKw = new Set();
    for (const rawKw of WASTELAND_CONCEPT_SLOTS[slotIdx].terms) {
        const kw = String(rawKw || '').toLowerCase();
        if (kw.length < 2 || seenKw.has(kw)) continue;
        seenKw.add(kw);
        const prefixKey = (kw.charCodeAt(0) << 16) | kw.charCodeAt(1);
        let bucket = WASTELAND_SLOT_PREFIX_INDEX.get(prefixKey);
        if (!bucket) {
            bucket = [];
            WASTELAND_SLOT_PREFIX_INDEX.set(prefixKey, bucket);
        }
        bucket.push({ slotIdx, kw, kwId: WASTELAND_SLOT_KW_COUNT });
        WASTELAND_SLOT_KW_COUNT += 1;
    }
}

const _slotHitsBuf = new Uint8Array(WASTELAND_SLOT_IDS.length);
const _slotKwEpochBuf = new Uint32Array(Math.max(1, WASTELAND_SLOT_KW_COUNT));
let _slotScanEpoch = 0;
const TOKEN_SEGMENT_RE = /[a-z0-9_-]{2,}|[\u3400-\u9fff]+/g;

function compileEntityIndex(entityTerms) {
    const entries = [];
    const prefixMap = new Map();
    if (Array.isArray(entityTerms)) {
        for (let i = 0; i < entityTerms.length; i += 1) {
            const term = entityTerms[i];
            if (!term || term.length < 2) continue;
            const key = term.toLowerCase();
            const entryIdx = entries.length;
            entries.push({ term, key, entToken: `ent:${key}` });
            const prefixKey = (key.charCodeAt(0) << 16) | key.charCodeAt(1);
            let bucket = prefixMap.get(prefixKey);
            if (!bucket) {
                bucket = [];
                prefixMap.set(prefixKey, bucket);
            }
            bucket.push(entryIdx);
        }
    }
    return {
        entries,
        prefixMap,
        seenEpochBuf: new Uint32Array(Math.max(1, entries.length)),
        epoch: 0,
    };
}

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
    for (const cb of Object.values(state?.customRegistry?.buildings || {})) add(cb?.name);
    for (const st of Object.values(state?.diplomacy?.settlements || state?.settlements?.byId || {})) add(st?.name);
    if (state?.megaproject?.name) add(state.megaproject.name);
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
export function tokenizeMemoryText(text, entityTerms = [], compiledEntityIndex = null) {
    const raw = String(text || '').trim();
    if (!raw) return { tokens: [], entities: [], slots: [] };

    const lower = raw.toLowerCase();
    const len = lower.length;
    const tokens = [];
    const matchedEntities = [];
    const matchedSlots = [];

    // 1 + 2. 单次 O(L) 2-char 整型前缀扫描，同时完成动态实体匹配（若提供预编译索引）与 22 语义概念槽匹配
    _slotScanEpoch += 1;
    if (_slotScanEpoch >= 0x7fffffff) {
        _slotKwEpochBuf.fill(0);
        _slotScanEpoch = 1;
    }
    const slotEpoch = _slotScanEpoch;
    _slotHitsBuf.fill(0);

    const useEntityIndex = compiledEntityIndex && compiledEntityIndex.entries.length > 0;
    let entMatchedIndices = null;
    let entEpoch = 0;
    if (useEntityIndex) {
        compiledEntityIndex.epoch += 1;
        if (compiledEntityIndex.epoch >= 0x7fffffff) {
            compiledEntityIndex.seenEpochBuf.fill(0);
            compiledEntityIndex.epoch = 1;
        }
        entEpoch = compiledEntityIndex.epoch;
    }

    if (len >= 2) {
        const entPrefixMap = useEntityIndex ? compiledEntityIndex.prefixMap : null;
        const entEntries = useEntityIndex ? compiledEntityIndex.entries : null;
        const entEpochBuf = useEntityIndex ? compiledEntityIndex.seenEpochBuf : null;

        for (let i = 0; i <= len - 2; i += 1) {
            const pairKey = (lower.charCodeAt(i) << 16) | lower.charCodeAt(i + 1);

            if (entPrefixMap) {
                const eBucket = entPrefixMap.get(pairKey);
                if (eBucket) {
                    for (let eb = 0; eb < eBucket.length; eb += 1) {
                        const entryIdx = eBucket[eb];
                        if (entEpochBuf[entryIdx] === entEpoch) continue;
                        const kw = entEntries[entryIdx].key;
                        if (kw.length === 2 || lower.startsWith(kw, i)) {
                            entEpochBuf[entryIdx] = entEpoch;
                            if (!entMatchedIndices) entMatchedIndices = [entryIdx];
                            else entMatchedIndices.push(entryIdx);
                        }
                    }
                }
            }

            const sBucket = WASTELAND_SLOT_PREFIX_INDEX.get(pairKey);
            if (sBucket) {
                for (let b = 0; b < sBucket.length; b += 1) {
                    const item = sBucket[b];
                    if (_slotHitsBuf[item.slotIdx] >= 2) continue;
                    if (_slotKwEpochBuf[item.kwId] === slotEpoch) continue;
                    if (item.kw.length === 2 || lower.startsWith(item.kw, i)) {
                        _slotKwEpochBuf[item.kwId] = slotEpoch;
                        _slotHitsBuf[item.slotIdx] += 1;
                    }
                }
            }
        }
    }

    if (useEntityIndex) {
        if (entMatchedIndices) {
            if (entMatchedIndices.length > 1) entMatchedIndices.sort((a, b) => a - b);
            const seenEnt = entMatchedIndices.length > 1 ? new Set() : null;
            for (let m = 0; m < entMatchedIndices.length; m += 1) {
                const entry = compiledEntityIndex.entries[entMatchedIndices[m]];
                if (!seenEnt || !seenEnt.has(entry.key)) {
                    if (seenEnt) seenEnt.add(entry.key);
                    matchedEntities.push(entry.term);
                }
                tokens.push(entry.entToken);
                tokens.push(entry.key);
            }
        }
    } else if (Array.isArray(entityTerms) && entityTerms.length > 0) {
        const seenEnt = new Set();
        for (let i = 0; i < entityTerms.length; i += 1) {
            const term = entityTerms[i];
            if (!term || term.length < 2) continue;
            const key = term.toLowerCase();
            if (lower.includes(key)) {
                if (!seenEnt.has(key)) {
                    seenEnt.add(key);
                    matchedEntities.push(term);
                }
                tokens.push(`ent:${key}`);
                tokens.push(key);
            }
        }
    }

    for (let slotIdx = 0; slotIdx < _slotHitsBuf.length; slotIdx += 1) {
        const hitCount = _slotHitsBuf[slotIdx];
        if (hitCount > 0) {
            matchedSlots.push(WASTELAND_SLOT_IDS[slotIdx]);
            const slotTok = WASTELAND_SLOT_TOKENS[slotIdx];
            tokens.push(slotTok);
            if (hitCount >= 2) tokens.push(slotTok);
        }
    }

    // 3. 词法切分：中文片段仅产 2-gram（核心）与 3-gram（长词补充），严禁产生单字噪声；英文数字保留
    TOKEN_SEGMENT_RE.lastIndex = 0;
    let m;
    while ((m = TOKEN_SEGMENT_RE.exec(lower)) !== null) {
        const seg = m[0];
        const segLen = seg.length;
        if (segLen < 2) continue;
        const firstCode = seg.charCodeAt(0);
        if (firstCode >= 0x3400 && firstCode <= 0x9fff) {
            if (segLen === 2) {
                if (!STOP_WORDS.has(seg)) tokens.push(seg);
                continue;
            }
            for (let i = 0; i <= segLen - 2; i += 1) {
                const bi = seg.slice(i, i + 2);
                if (!STOP_WORDS.has(bi)) tokens.push(bi);
            }
            // 对较短的 3-4 字核心短语补 3-gram 提升专名区分度
            if (segLen <= 12) {
                for (let i = 0; i <= segLen - 3; i += 1) {
                    const tri = seg.slice(i, i + 3);
                    if (!STOP_WORDS.has(tri)) tokens.push(tri);
                }
            }
        } else if (!STOP_WORDS.has(seg)) {
            tokens.push(seg);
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

function clamp01(value) {
    if (!Number.isFinite(value) || value <= 0) return 0;
    if (value >= 1) return 1;
    return value;
}

function stripDayPrefix(text) {
    return String(text || '').replace(/^第\s*\d{1,4}\s*天\s*[·:：\-\s]*/u, '').trim();
}

// 计算两条纪要的 2-gram Jaccard 相似度用于跨源去重与 MMR 多样性惩罚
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

// 轻量双 32 位 FNV-1a 内容指纹（覆盖全部规范化记录字段与动态实体词典，杜绝切分支/增删改串台）
export function computeCorpusFingerprint(records, entityTerms = []) {
    const list = Array.isArray(records) ? records : [];
    const terms = Array.isArray(entityTerms) ? entityTerms : [];
    if (!list.length) return `empty:0:${terms.length}`;

    let h1 = 2166136261 | 0;
    let h2 = 33554467 | 0;

    const mixString = (str) => {
        const s = String(str ?? '');
        const len = s.length;
        let cellHash = 2166136261 | 0;
        for (let i = 0; i < len; i += 1) {
            cellHash = Math.imul(cellHash ^ s.charCodeAt(i), 16777619);
        }
        h1 = Math.imul(h1 ^ cellHash ^ len, 16777619);
        h2 = Math.imul(h2 ^ ((cellHash >>> 16) ^ (cellHash & 0xffff) ^ len), 2246822519);
    };

    const mixSep = (code) => {
        h1 = Math.imul(h1 ^ code, 16777619);
        h2 = Math.imul(h2 ^ code, 2246822519);
    };

    for (let i = 0; i < list.length; i += 1) {
        const r = list[i];
        mixString(r.id || '');
        mixString(r.source || '');
        mixString(r.kind || '');
        mixString(r.day || 0);
        mixString(r._estimatedDay ? '1' : '0');
        mixString(r.salience || '');
        mixString(r.outcome || '');
        mixString(r.title || '');
        mixString(r.overview || '');
        mixString(r.summary || '');
        mixString(r.details || '');
        mixString(r.impact || '');
        mixString(r.location || '');
        if (Array.isArray(r.participants)) {
            for (let p = 0; p < r.participants.length; p += 1) mixString(r.participants[p]);
        }
        mixSep(29);
        if (Array.isArray(r.tags)) {
            for (let t = 0; t < r.tags.length; t += 1) mixString(r.tags[t]);
        }
        mixSep(30);
    }

    mixSep(31);
    for (let i = 0; i < terms.length; i += 1) {
        mixString(terms[i]);
    }

    return `camp_${list.length}_${terms.length}_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

// 有界 LRU 缓存（容量 8）：按语料与实体词典内容指纹索引，零可变引用泄漏
const corpusLruCache = new Map();

export function clearRecallCorpusCache() {
    corpusLruCache.clear();
}

export function getRecallCorpusCacheSize() {
    return corpusLruCache.size;
}

function detectCoreferenceCue(queryText, mainTokenCount) {
    const raw = String(queryText || '').trim();
    if (!raw) return false;
    if (EXPLICIT_COREFERENCE_CUE_REGEX.test(raw)) return true;
    if (PRONOUN_FOLLOWUP_REGEX.test(raw) && (mainTokenCount >= 2 || /[？?吗呢没]/.test(raw))) {
        return true;
    }
    return false;
}

// 构造加权查询向量（本轮输入主权 + 近 2 轮对话实体/槽位补全指代 + 闲聊门控 + 时间回溯线索 + 地点提示）
export function buildWeightedQuery({
    queryText = '',
    recentTurns = [],
    locationHint = '',
    entityTerms = [],
    extraKeywords = [],
} = {}) {
    const rawQueryText = String(queryText || '');
    const weights = new Map(); // token -> weight
    const queryEntities = new Set();
    const querySlots = new Set();
    const directEntityKeys = new Set();
    const directSlotKeys = new Set();

    const addWeight = (tok, w) => {
        if (!tok || !(w > 0)) return;
        weights.set(tok, Math.max(weights.get(tok) || 0, w));
    };

    // 1. 本轮玩家输入（最高权重）
    const mainTok = tokenizeMemoryText(rawQueryText, entityTerms);
    for (const e of mainTok.entities) {
        queryEntities.add(e);
        directEntityKeys.add(`ent:${e.toLowerCase()}`);
    }
    for (const s of mainTok.slots) {
        querySlots.add(s);
        directSlotKeys.add(`__slot:${s}`);
    }
    for (const tok of mainTok.tokens) {
        if (tok.startsWith('ent:')) addWeight(tok, 1.9);
        else if (tok.startsWith('__slot:')) addWeight(tok, 0.9);
        else addWeight(tok, 1.0);
    }

    // 2. 0ms 纯闲聊门控 & 时间回溯线索判定（严格基于本轮 queryText，不被 locationHint/extraKeywords 污染）
    const hasCorefCue = detectCoreferenceCue(rawQueryText, mainTok.tokens.length);
    const hasRetrospectiveCue = TEMPORAL_RETROSPECTIVE_CUE_REGEX.test(rawQueryText);
    const hasExplicitOriginCue = EXPLICIT_ORIGIN_CUE_REGEX.test(rawQueryText);
    const hasMainDirectSignal = mainTok.entities.length > 0 || mainTok.slots.length > 0 || hasCorefCue;
    const chitchatGated = !hasMainDirectSignal;
    const recentScale = chitchatGated ? 0.2 : 1.0;

    // 3. 地点提示
    if (locationHint) {
        const locTok = tokenizeMemoryText(locationHint, entityTerms);
        for (const e of locTok.entities) {
            queryEntities.add(e);
            directEntityKeys.add(`ent:${e.toLowerCase()}`);
        }
        for (const s of locTok.slots) {
            querySlots.add(s);
            directSlotKeys.add(`__slot:${s}`);
        }
        for (const tok of locTok.tokens) {
            if (tok.startsWith('ent:')) addWeight(tok, 1.35);
            else if (tok.startsWith('__slot:')) addWeight(tok, 0.55);
            else addWeight(tok, 0.6);
        }
    }

    // 4. 额外关键词
    for (const kw of Array.isArray(extraKeywords) ? extraKeywords : []) {
        const kwTok = tokenizeMemoryText(kw, entityTerms);
        for (const e of kwTok.entities) {
            queryEntities.add(e);
            directEntityKeys.add(`ent:${e.toLowerCase()}`);
        }
        for (const s of kwTok.slots) {
            querySlots.add(s);
            directSlotKeys.add(`__slot:${s}`);
        }
        for (const tok of kwTok.tokens) {
            if (tok.startsWith('ent:')) addWeight(tok, 1.2);
            else if (tok.startsWith('__slot:')) addWeight(tok, 0.5);
            else addWeight(tok, 0.55);
        }
    }

    // 5. 近 2 轮上下文指代补全（受纯闲聊门控保护：无实体/概念/指代时降为 0.2，且长文本做长度衰减）
    const turns = (Array.isArray(recentTurns) ? recentTurns : [])
        .map((t) => cleanText(t, 360))
        .filter(Boolean)
        .slice(-2);

    turns.forEach((turnText, idx) => {
        const decay = (idx === turns.length - 1 ? 1.0 : 0.72) * recentScale;
        const lengthDamp = chitchatGated ? Math.min(1, 80 / Math.max(80, turnText.length)) : 1.0;
        const rt = tokenizeMemoryText(turnText, entityTerms);
        if (recentScale >= 0.5) {
            for (const e of rt.entities) {
                queryEntities.add(e);
                directEntityKeys.add(`ent:${e.toLowerCase()}`);
            }
            for (const s of rt.slots) {
                querySlots.add(s);
                directSlotKeys.add(`__slot:${s}`);
            }
        }
        for (const tok of rt.tokens) {
            if (tok.startsWith('ent:')) addWeight(tok, 0.85 * decay);
            else if (tok.startsWith('__slot:')) addWeight(tok, 0.45 * decay);
            else if (tok.length >= 2) addWeight(tok, 0.25 * decay * lengthDamp);
        }
    });

    return {
        weights,
        queryEntities: [...queryEntities],
        querySlots: [...querySlots],
        directEntityKeys: [...directEntityKeys],
        directSlotKeys: [...directSlotKeys],
        hasMainQuery: mainTok.tokens.length > 0,
        hasCorefCue,
        hasRetrospectiveCue,
        hasExplicitOriginCue,
        chitchatGated,
        recentScale,
    };
}

// 1-hop 共现图谱源节点 Hub 抑制因子（纯统计 DF 比例平滑衰减）：
// 低频专属实体/概念保持全权扩散；极高频主角/营地全勤实体大幅压低扩散权，防拖出大量无关日常。
export function computeGraphSourceHubDamp(df, totalDocs, isConcept = false) {
    if (totalDocs < 5 || df <= 0) return 1.0;
    const dfRatio = df / totalDocs;
    if (!isConcept) {
        if (dfRatio <= 0.22) return 1.0;
        if (dfRatio <= 0.45) {
            return 1.0 - 0.72 * ((dfRatio - 0.22) / 0.23);
        }
        return Math.max(0.03, 0.28 * Math.exp(-7.5 * (dfRatio - 0.45)));
    }
    if (dfRatio <= 0.3) return 1.0;
    if (dfRatio <= 0.55) {
        return 1.0 - 0.65 * ((dfRatio - 0.3) / 0.25);
    }
    return Math.max(0.08, 0.35 * Math.exp(-5.0 * (dfRatio - 0.55)));
}

function getDocDedupBigrams(doc) {
    if (!doc._dedupBigrams) {
        const summaryBody = String(doc.rec.overview || doc.rec.summary || '');
        doc._dedupBigrams = textBigramSet(`${doc.rec.title || ''} ${summaryBody}`);
    }
    return doc._dedupBigrams;
}

function getDocMmrBigrams(doc) {
    if (!doc._mmrBigrams) {
        const normTitle = stripDayPrefix(doc.rec.title || '');
        const summaryBody = String(doc.rec.overview || doc.rec.summary || '');
        doc._mmrBigrams = textBigramSet(`${normTitle} ${summaryBody}`);
    }
    return doc._mmrBigrams;
}

// BM25F 多字段建索引
function buildBm25fCorpus(records, entityTerms, compiledEntityIndex = null) {
    const entIndex = compiledEntityIndex || compileEntityIndex(entityTerms);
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
        const entityKeys = new Set();
        const slotKeys = new Set();

        for (const spec of FIELD_SPEC) {
            const parsed = tokenizeMemoryText(fieldTexts[spec.key], entityTerms, entIndex);
            const tf = new Map();
            for (const tok of parsed.tokens) {
                tf.set(tok, (tf.get(tok) || 0) + 1);
                docUnique.add(tok);
            }
            for (const e of parsed.entities) {
                docEntities.add(e);
                entityKeys.add(`ent:${e.toLowerCase()}`);
            }
            for (const s of parsed.slots) {
                docSlots.add(s);
                slotKeys.add(`__slot:${s}`);
            }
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
            entityKeys,
            slotKeys,
            _dedupBigrams: null,
            _mmrBigrams: null,
        };
    });

    const N = Math.max(1, docs.length);
    const avgLen = Object.fromEntries(
        FIELD_SPEC.map((f) => [f.key, Math.max(1, fieldTotals[f.key] / N)]),
    );

    return { docs, df, N, avgLen };
}

// 跨源去重（精确前缀 + 高 Jaccard 相似度）：
// 同一天（|dayA - dayB| <= 1）或跨源（survival vs acu-table）才判为同一事件重复；
// 不同天数的独立探险/事件（如第 3 天与第 7 天两次去同一诊所）绝不互吃！
function deduplicateCorpusDocs(docs) {
    const dedupDocs = [];
    const dedupMeta = [];
    const byDay = new Map(); // day -> number[] (indices into dedupDocs)
    const seenExactKey = new Set();

    const addDayBucket = (day, idx) => {
        const list = byDay.get(day);
        if (list) list.push(idx);
        else byDay.set(day, [idx]);
    };

    const isDupMatch = (existing, existingMeta, doc, isAcu, dayB, prefix) => {
        const crossSource = isAcu !== existingMeta.isAcu;
        const dayA = existingMeta.day;
        const sameWindow = dayA === 0 || dayB === 0 || Math.abs(dayA - dayB) <= 1;
        if (!sameWindow) return false;
        if (!crossSource && existing.rec.id && doc.rec.id && existing.rec.id !== doc.rec.id && dayA !== dayB) {
            return false;
        }
        if (existingMeta.prefix === prefix) return true;
        return jaccardSimilarity(getDocDedupBigrams(existing), getDocDedupBigrams(doc)) >= 0.74;
    };

    for (const doc of docs) {
        const prefix = cleanText(doc.rec.overview || doc.rec.summary || doc.rec.title || '', 72);
        if (!prefix) continue;
        const isAcu = doc.rec.source === 'acu-table';
        const dayB = Number(doc.rec.day) || 0;
        const bucketB = dayB === 0 ? 0 : Math.floor(dayB);
        const exactKey = `${isAcu ? 'acu' : 'surv'}|${dayB}|${prefix}`;
        if (seenExactKey.has(exactKey)) continue;

        let dupIdx = -1;
        if (dayB === 0) {
            for (let i = 0; i < dedupDocs.length; i += 1) {
                if (isDupMatch(dedupDocs[i], dedupMeta[i], doc, isAcu, dayB, prefix)) {
                    dupIdx = i;
                    break;
                }
            }
        } else {
            // |dayA - dayB| <= 1 蕴含 |floor(dayA) - floor(dayB)| <= 1（兼容非整数 day），外加 dayA === 0 桶
            const candidateBuckets = bucketB >= -1 && bucketB <= 1
                ? [...new Set([0, bucketB - 1, bucketB, bucketB + 1])]
                : [0, bucketB - 1, bucketB, bucketB + 1];
            for (let c = 0; c < candidateBuckets.length; c += 1) {
                const bucket = byDay.get(candidateBuckets[c]);
                if (!bucket) continue;
                for (let b = 0; b < bucket.length; b += 1) {
                    const idx = bucket[b];
                    if (dupIdx >= 0 && idx >= dupIdx) break;
                    if (isDupMatch(dedupDocs[idx], dedupMeta[idx], doc, isAcu, dayB, prefix)) {
                        dupIdx = idx;
                        break;
                    }
                }
            }
        }

        const curRich = String(doc.rec.details || '').length
            + (doc.rec._estimatedDay ? 0 : 40)
            + (isAcu ? 0 : 80);

        if (dupIdx >= 0) {
            // 优先保留结构更完整的生存纪要（带显式地点/参与者/类型），其次比较详情长度
            const prevMeta = dedupMeta[dupIdx];
            if (curRich > prevMeta.rich) {
                const prevBucketKey = prevMeta.bucket;
                dedupDocs[dupIdx] = doc;
                dedupMeta[dupIdx] = { prefix, isAcu, day: dayB, bucket: bucketB, rich: curRich };
                if (prevBucketKey !== bucketB) {
                    const prevBucket = byDay.get(prevBucketKey);
                    if (prevBucket) {
                        const pos = prevBucket.indexOf(dupIdx);
                        if (pos >= 0) prevBucket.splice(pos, 1);
                    }
                    const nextBucket = byDay.get(bucketB);
                    if (!nextBucket) {
                        byDay.set(bucketB, [dupIdx]);
                    } else {
                        nextBucket.push(dupIdx);
                        nextBucket.sort((a, b) => a - b);
                    }
                }
            }
            continue;
        }
        seenExactKey.add(exactKey);
        const newIdx = dedupDocs.length;
        dedupDocs.push(doc);
        dedupMeta.push({ prefix, isAcu, day: dayB, bucket: bucketB, rich: curRich });
        addDayBucket(bucketB, newIdx);
    }
    return dedupDocs;
}

// 基于去重后语料构建 1-hop 正向 PMI 共现图谱（ent:* 与 __slot:* 双向共现）
export function buildCooccurrenceGraph(dedupDocs) {
    const totalDocs = Array.isArray(dedupDocs) ? dedupDocs.length : 0;
    const nodeDf = new Map();
    const edgesBySource = new Map();

    if (totalDocs < 3) {
        return { totalDocs, nodeDf, edgesBySource };
    }

    for (let i = 0; i < totalDocs; i += 1) {
        const doc = dedupDocs[i];
        for (const eKey of doc.entityKeys) {
            nodeDf.set(eKey, (nodeDf.get(eKey) || 0) + 1);
        }
        for (const sKey of doc.slotKeys) {
            nodeDf.set(sKey, (nodeDf.get(sKey) || 0) + 1);
        }
    }

    // 过滤极高覆盖率的“主角/全勤通用节点”，避免共现图被泛化污染
    const maxEntityDfForGraph = Math.max(2, Math.floor(totalDocs * 0.75));
    const maxConceptDfForGraph = Math.max(2, Math.floor(totalDocs * 0.65));

    const pairCounts = new Map();
    const eeKey = (a, b) => (a < b ? `EE\u0000${a}\u0000${b}` : `EE\u0000${b}\u0000${a}`);
    const ecKey = (e, c) => `EC\u0000${e}\u0000${c}`;
    const ccKey = (a, b) => (a < b ? `CC\u0000${a}\u0000${b}` : `CC\u0000${b}\u0000${a}`);

    for (let d = 0; d < totalDocs; d += 1) {
        const doc = dedupDocs[d];
        const ents = [];
        for (const eKey of doc.entityKeys) {
            const df = nodeDf.get(eKey) || 0;
            if (df >= MIN_COOCCURRENCE_COUNT && df <= maxEntityDfForGraph) {
                ents.push(eKey);
            }
        }
        const cons = [];
        for (const sKey of doc.slotKeys) {
            const df = nodeDf.get(sKey) || 0;
            if (df >= MIN_COOCCURRENCE_COUNT && df <= maxConceptDfForGraph) {
                cons.push(sKey);
            }
        }

        for (let i = 0; i < ents.length; i += 1) {
            for (let j = i + 1; j < ents.length; j += 1) {
                const k = eeKey(ents[i], ents[j]);
                pairCounts.set(k, (pairCounts.get(k) || 0) + 1);
            }
        }
        for (let i = 0; i < ents.length; i += 1) {
            for (let j = 0; j < cons.length; j += 1) {
                const k = ecKey(ents[i], cons[j]);
                pairCounts.set(k, (pairCounts.get(k) || 0) + 1);
            }
        }
        for (let i = 0; i < cons.length; i += 1) {
            for (let j = i + 1; j < cons.length; j += 1) {
                const k = ccKey(cons[i], cons[j]);
                pairCounts.set(k, (pairCounts.get(k) || 0) + 1);
            }
        }
    }

    const pushEdge = (edge) => {
        const list = edgesBySource.get(edge.sourceId);
        if (list) list.push(edge);
        else edgesBySource.set(edge.sourceId, [edge]);
    };

    for (const [key, cooc] of pairCounts.entries()) {
        if (cooc < MIN_COOCCURRENCE_COUNT) continue;
        const [kind, firstId, secondId] = key.split('\u0000');
        const dfA = nodeDf.get(firstId) || 0;
        const dfB = nodeDf.get(secondId) || 0;
        if (dfA <= 0 || dfB <= 0) continue;

        const pmi = Math.log((cooc * totalDocs) / (dfA * dfB));
        if (pmi <= 0) continue;

        const freqFactor = Math.min(1, Math.log2(1 + cooc) / 3);
        const typeScale = kind === 'EE' ? 1.0 : (kind === 'EC' ? 0.85 : 0.8);
        const weight = Number((typeScale * (pmi / (pmi + 1.5)) * (0.55 + 0.45 * freqFactor)).toFixed(4));
        const roundedPmi = Number(pmi.toFixed(4));

        pushEdge({
            sourceId: firstId,
            targetId: secondId,
            targetKind: kind === 'EE' ? 'entity' : 'concept',
            cooccurrenceCount: cooc,
            pmi: roundedPmi,
            weight,
        });
        pushEdge({
            sourceId: secondId,
            targetId: firstId,
            targetKind: kind === 'CC' ? 'concept' : 'entity',
            cooccurrenceCount: cooc,
            pmi: roundedPmi,
            weight,
        });
    }

    for (const [sourceId, edges] of edgesBySource.entries()) {
        edges.sort(
            (a, b) => b.weight - a.weight
                || b.cooccurrenceCount - a.cooccurrenceCount
                || b.pmi - a.pmi
                || a.targetId.localeCompare(b.targetId),
        );
        const maxEdges = sourceId.startsWith('__slot:')
            ? TOP_COOCCURRENCE_EDGES_PER_CONCEPT
            : TOP_COOCCURRENCE_EDGES_PER_ENTITY;
        if (edges.length > maxEdges) {
            edgesBySource.set(sourceId, edges.slice(0, maxEdges));
        }
    }

    return { totalDocs, nodeDf, edgesBySource };
}

function getOrBuildIndexedCorpus(enriched, entityTerms, { bypassCache = false } = {}) {
    const fingerprint = computeCorpusFingerprint(enriched, entityTerms);

    if (!bypassCache) {
        const cached = corpusLruCache.get(fingerprint);
        if (cached) {
            corpusLruCache.delete(fingerprint);
            corpusLruCache.set(fingerprint, cached);
            return { ...cached, cacheHit: true };
        }
    }

    const corpus = buildBm25fCorpus(enriched, entityTerms);
    const dedupDocs = deduplicateCorpusDocs(corpus.docs);
    const cooccurrenceGraph = buildCooccurrenceGraph(dedupDocs);
    const entry = { fingerprint, corpus, dedupDocs, cooccurrenceGraph };

    if (!bypassCache) {
        corpusLruCache.set(fingerprint, entry);
        if (corpusLruCache.size > CORPUS_CACHE_MAX) {
            const oldestKey = corpusLruCache.keys().next().value;
            if (oldestKey !== undefined) {
                corpusLruCache.delete(oldestKey);
            }
        }
    }

    return { ...entry, cacheHit: false };
}

// 计算 1-hop 正向 PMI 共现扩散目标权重（严格单跳，排除查询已直接命中项，且纯闲聊门控下禁扩散）
function computeGraphDiffusionTargets(query, cooccurrenceGraph) {
    const targetWeights = new Map();
    const edgesByTarget = new Map();

    if (query.chitchatGated || !cooccurrenceGraph || cooccurrenceGraph.totalDocs < 3) {
        return { targetWeights, edgesByTarget };
    }

    const directEntitySet = new Set(query.directEntityKeys || []);
    const directSlotSet = new Set(query.directSlotKeys || []);
    const isZeroEntityQuery = directEntitySet.size === 0;
    const maxGraphTargetWeight = 1.2;

    const propagate = (sourceId, qNorm, hopDecay) => {
        const outgoing = cooccurrenceGraph.edgesBySource.get(sourceId);
        if (!outgoing || !outgoing.length) return;

        for (let i = 0; i < outgoing.length; i += 1) {
            const edge = outgoing[i];
            if (directEntitySet.has(edge.targetId) || directSlotSet.has(edge.targetId)) continue;
            const propagated = qNorm * edge.weight * hopDecay;
            if (propagated <= 0.001) continue;

            const prev = targetWeights.get(edge.targetId) || 0;
            targetWeights.set(edge.targetId, Math.min(maxGraphTargetWeight, prev + propagated));

            const info = {
                sourceId: edge.sourceId,
                targetId: edge.targetId,
                weight: Number(propagated.toFixed(4)),
            };
            const list = edgesByTarget.get(edge.targetId);
            if (list) list.push(info);
            else edgesByTarget.set(edge.targetId, [info]);
        }
    };

    for (const sourceId of directEntitySet) {
        const rawW = query.weights.get(sourceId) || 0;
        if (rawW <= 0) continue;
        const qNorm = Math.min(1.0, rawW / 1.9);
        const df = cooccurrenceGraph.nodeDf.get(sourceId) || 0;
        const hubDamp = computeGraphSourceHubDamp(df, cooccurrenceGraph.totalDocs, false);
        propagate(sourceId, qNorm, hubDamp);
    }

    for (const sourceId of directSlotSet) {
        const rawW = query.weights.get(sourceId) || 0;
        if (rawW <= 0) continue;
        const qNorm = Math.min(1.0, rawW / 0.9);
        const df = cooccurrenceGraph.nodeDf.get(sourceId) || 0;
        const hubDamp = isZeroEntityQuery
            ? 1.0
            : computeGraphSourceHubDamp(df, cooccurrenceGraph.totalDocs, true);
        propagate(sourceId, qNorm, 0.72 * hubDamp);
    }

    return { targetWeights, edgesByTarget };
}

function scoreDocBm25f(doc, queryWeights, corpus) {
    if (!queryWeights.size || corpus.N === 0) {
        return {
            bm25: 0,
            lexicalBm25: 0,
            entityScore: 0,
            conceptScore: 0,
            matchedTerms: [],
            matchedSlots: [],
            matchedEntities: [],
        };
    }

    let score = 0;
    let lexicalBm25 = 0;
    let entityScore = 0;
    let conceptScore = 0;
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
            entityScore += termScore;
            matchedEntities.push(tok.slice(4));
        } else if (tok.startsWith('__slot:')) {
            conceptScore += termScore;
            matchedSlots.push(tok.slice(7));
        } else {
            lexicalBm25 += termScore;
            if (matchedTerms.length < 6) {
                matchedTerms.push(tok);
            }
        }
    }

    return {
        bm25: score,
        lexicalBm25,
        entityScore,
        conceptScore,
        matchedTerms,
        matchedSlots: uniqueStrings(matchedSlots),
        matchedEntities: uniqueStrings(matchedEntities),
    };
}

function scoreDocGraph(doc, graphDiffusion, cooccurrenceGraph) {
    const { targetWeights, edgesByTarget } = graphDiffusion;
    if (!targetWeights.size || !cooccurrenceGraph || cooccurrenceGraph.totalDocs < 3) {
        return { graphScore: 0, matchedGraphEdges: [] };
    }

    let rawGraph = 0;
    let maxMatchedWg = 0;
    const matchedGraphEdges = [];
    const totalDocs = cooccurrenceGraph.totalDocs;

    for (const [targetId, wg] of targetWeights.entries()) {
        const hasNode = targetId.startsWith('__slot:')
            ? doc.slotKeys.has(targetId)
            : doc.entityKeys.has(targetId);
        if (!hasNode) continue;

        const targetDf = cooccurrenceGraph.nodeDf.get(targetId) || 1;
        const idf = Math.min(2.2, Math.log(1 + (totalDocs - targetDf + 0.5) / (targetDf + 0.5)));
        const inPrimary = (doc.fields.entities.tf.get(targetId) || 0) > 0
            || (doc.fields.title.tf.get(targetId) || 0) > 0;
        const strength = inPrimary ? 1.0 : 0.85;

        rawGraph += wg * idf * strength;
        if (wg > maxMatchedWg) maxMatchedWg = wg;

        const edges = edgesByTarget.get(targetId);
        if (edges && edges.length) {
            for (let i = 0; i < edges.length && matchedGraphEdges.length < 6; i += 1) {
                matchedGraphEdges.push(edges[i]);
            }
        }
    }

    if (rawGraph <= 0) {
        return { graphScore: 0, matchedGraphEdges: [] };
    }

    const attenuation = Math.min(1, maxMatchedWg * 3.0);
    const graphScore = clamp01(attenuation * (rawGraph / (rawGraph + GRAPH_SATURATION_TAU)));
    return { graphScore, matchedGraphEdges };
}

// 平滑指数半衰期时效增益：常规半衰期 7 天；检测到时间回溯/演变线索时放宽至 45 天避免压制早期里程碑/因果事件
function computeRecencyBoost(rec, currentDay, { retrospectiveCue = false } = {}) {
    const day = Number(rec?.day) || 0;
    if (day <= 0) return 0.15;
    const age = Math.max(0, currentDay - day);
    const halfLife = retrospectiveCue ? RETROSPECTIVE_HALF_LIFE_DAYS : RECENCY_HALF_LIFE_DAYS;
    const base = 1.6 * Math.pow(0.5, age / halfLife);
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

// 多路 RRF（Reciprocal Rank Fusion, k = 24）融合：
// 将实体命中、BM25F 词法、废土概念槽、1-hop PMI 图谱扩散四路异构信号按排名平滑融合，消除量纲差异。
function applyMultiChannelRrf(scored) {
    const n = scored.length;
    if (!n) return;

    const channelKeys = ['entity', 'lexical', 'concept', 'graph'];
    const ranks = {
        entity: new Int32Array(n),
        lexical: new Int32Array(n),
        concept: new Int32Array(n),
        graph: new Int32Array(n),
    };

    let activeWeightSum = 0;
    for (const ch of channelKeys) {
        const activeIndices = [];
        for (let i = 0; i < n; i += 1) {
            if (scored[i].channelScores[ch] > 0) {
                activeIndices.push(i);
            }
        }
        if (!activeIndices.length) continue;

        activeWeightSum += RRF_CHANNEL_WEIGHTS[ch];
        activeIndices.sort(
            (a, b) => scored[b].channelScores[ch] - scored[a].channelScores[ch]
                || scored[b].bm25 - scored[a].bm25
                || (SALIENCE_LEVELS[scored[b].rec.salience] || 0) - (SALIENCE_LEVELS[scored[a].rec.salience] || 0)
                || (scored[b].rec.day || 0) - (scored[a].rec.day || 0),
        );
        for (let r = 0; r < activeIndices.length; r += 1) {
            ranks[ch][activeIndices[r]] = r + 1;
        }
    }

    const rrfMax = activeWeightSum > 0 ? activeWeightSum / (RRF_K + 1) : 0;
    for (let i = 0; i < n; i += 1) {
        if (rrfMax <= 0) {
            scored[i].rrfScore = 0;
            continue;
        }
        let rrfRaw = 0;
        for (const ch of channelKeys) {
            const rank = ranks[ch][i];
            if (rank > 0) {
                rrfRaw += RRF_CHANNEL_WEIGHTS[ch] / (RRF_K + rank);
            }
        }
        scored[i].rrfScore = clamp01(rrfRaw / rrfMax);
    }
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
    sourceChronicleId = null,
    minMainScore = 1.65,
    mmrPenalty = DEFAULT_MMR_PENALTY,
    mmrJaccardThreshold = DEFAULT_MMR_JACCARD_THRESHOLD,
    bypassCache = false,
} = {}) {
    const resolvedLimit = Number.isInteger(limit) && limit > 0
        ? limit
        : (mode === 'main' ? 5 : (mode === 'expedition' ? 4 : 6));

    const currentDay = Number(state?.clock?.day) || 1;
    const rawStateChrs = Array.isArray(stateChronicles)
        ? stateChronicles
        : (Array.isArray(state?.chronicles) ? state.chronicles : []);
    const rawAcuChrs = Array.isArray(acuRecords) ? acuRecords : [];

    const emptyDiagnostics = {
        mode,
        totalCandidates: 0,
        selectedCount: 0,
        queryEntities: [],
        querySlots: [],
        slotsUsed: [],
        cacheHit: false,
        corpusFingerprint: '',
        retrospectiveCue: false,
        chitchatGated: false,
        recentScale: 1,
        graphDiffusedCount: 0,
        mmrPenalizedCount: 0,
    };

    if (!rawStateChrs.length && !rawAcuChrs.length) {
        return {
            entries: [],
            promptBlock: '',
            diagnostics: emptyDiagnostics,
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
            diagnostics: emptyDiagnostics,
        };
    }

    // 探险模式隔离：只保留与目的地或随行小队成员或本轮指令直接相关的记录，绝不混入留守琐事
    const allowSet = Array.isArray(allowedEntityNames) && allowedEntityNames.length
        ? new Set(allowedEntityNames.map((n) => cleanText(n, 40)).filter(Boolean))
        : null;

    // 语料索引 + 去重 + 1-hop 正向 PMI 共现图谱（按指纹走容量 8 LRU 缓存）
    const {
        fingerprint,
        corpus,
        dedupDocs,
        cooccurrenceGraph,
        cacheHit,
    } = getOrBuildIndexedCorpus(enriched, entityTerms, { bypassCache });

    // 构造加权查询（含纯闲聊门控与 0ms 时间回溯线索检测）
    const query = buildWeightedQuery({
        queryText,
        recentTurns,
        locationHint,
        entityTerms,
        extraKeywords: mode === 'event' ? [targetName, ...nearbyNames] : [],
    });

    // 1-hop 正向 PMI 图谱扩散（带 Hub 抑制与纯闲聊保护）
    const graphDiffusion = computeGraphDiffusionTargets(query, cooccurrenceGraph);

    // 为每条去重后的候选计算各通道原始得分
    const scored = [];
    let graphDiffusedCount = 0;
    for (const doc of dedupDocs) {
        const bm = scoreDocBm25f(doc, query.weights, corpus);
        const gr = scoreDocGraph(doc, graphDiffusion, cooccurrenceGraph);
        const hitsTarget = targetName ? involvesPerson(doc, targetName) : false;
        let hitsNearbyCount = 0;
        for (const n of nearbyNames) {
            if (involvesPerson(doc, n)) hitsNearbyCount += 1;
        }
        const hitsLocation = Boolean(
            locationHint
            && (doc.rec.location === locationHint || doc.entities.has(locationHint) || `${doc.rec.title} ${doc.rec.overview}`.includes(locationHint)),
        );

        // 探险模式隔离硬约束：既没命中目的地、也没命中白名单队员、且非强查询命中，跳过（图谱扩散绝不穿透白名单）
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

        if (gr.graphScore > 0) graphDiffusedCount += 1;

        const recency = computeRecencyBoost(doc.rec, currentDay, {
            retrospectiveCue: query.hasRetrospectiveCue,
        });
        const salienceBoost = computeSalienceBoost(doc.rec.salience);
        const typeBonus = doc.rec.kind === 'raid'
            ? 1.1
            : (doc.rec.kind === 'expedition' || doc.rec.kind === 'event' ? 0.65 : (doc.rec.kind === 'interaction' ? 0.45 : 0));

        const targetBonus = hitsTarget ? 2.8 : 0;
        const nearbyBonus = Math.min(2, hitsNearbyCount) * 1.1;
        const locationBonus = hitsLocation ? 1.5 : 0;
        const ageDays = doc.rec.day > 0 ? Math.max(0, currentDay - doc.rec.day) : 99;

        scored.push({
            doc,
            rec: doc.rec,
            bm25: bm.bm25,
            lexicalBm25: bm.lexicalBm25,
            entityScore: bm.entityScore,
            conceptScore: bm.conceptScore,
            graphScore: gr.graphScore,
            matchedGraphEdges: gr.matchedGraphEdges,
            channelScores: {
                entity: bm.entityScore,
                lexical: bm.lexicalBm25,
                concept: bm.conceptScore,
                graph: gr.graphScore,
            },
            rrfScore: 0,
            matchedTerms: bm.matchedTerms,
            matchedSlots: bm.matchedSlots,
            matchedEntities: bm.matchedEntities,
            hitsTarget,
            hitsNearbyCount,
            hitsLocation,
            ageDays,
            recency,
            salienceBoost,
            typeBonus,
            targetBonus,
            nearbyBonus,
            locationBonus,
            anchorScore: 0,
            queryScore: 0,
            recentEventScore: 0,
            totalScore: 0,
            mmrFactor: 1.0,
        });
    }

    // 多路 RRF（k = 24）融合后再计算各槽位组合分
    applyMultiChannelRrf(scored);

    const recencyQueryWeight = query.hasRetrospectiveCue ? 0.2 : 0.7;
    const recencyAnchorWeight = query.hasRetrospectiveCue ? 0.2 : 0.65;
    for (const c of scored) {
        const hasSignal = c.bm25 >= 0.45 || c.graphScore >= 0.10;
        const retroOriginBonus = query.hasExplicitOriginCue && hasSignal && c.rec.day > 0
            ? 0.55 * (1 - Math.exp(-c.ageDays / 10))
            : 0;

        // 锚点分（专用于保底角色核心转折/宿怨/心愿记忆，不受无关日常刷屏影响）
        c.anchorScore = (c.hitsTarget ? 8 : 0)
            + (SALIENCE_LEVELS[c.rec.salience] || 0) * 3.8
            + c.bm25 * 0.55
            + c.rrfScore * 1.4
            + c.recency * recencyAnchorWeight
            + c.typeBonus;

        // 查询相关分（多路 RRF + BM25F 幅度保真 + 1-hop 图谱扩散 + 显著度/时效先验）
        c.queryScore = c.bm25 * 1.45
            + c.rrfScore * 5.2
            + c.graphScore * 4.2
            + (c.hitsTarget ? 1.6 : 0)
            + c.nearbyBonus * 0.7
            + c.locationBonus
            + c.salienceBoost * 0.6
            + c.recency * recencyQueryWeight
            + retroOriginBonus;

        // 近期营地大事分
        c.recentEventScore = (c.ageDays <= 4 ? 3.5 : (c.ageDays <= 8 ? 1.5 : 0))
            + (SALIENCE_LEVELS[c.rec.salience] || 0) * 2.6
            + c.typeBonus
            + c.recency;

        c.totalScore = c.queryScore + c.targetBonus * 0.5 + c.salienceBoost * 0.4 + c.typeBonus * 0.5;
    }

    // MMR 多样性软惩罚：每选中 1 条，对剩余高 2-gram Jaccard 相似度的同质候选按 mmrPenalty 降权
    const effectiveMmrPenalty = Number.isFinite(mmrPenalty) && mmrPenalty > 0 && mmrPenalty <= 1
        ? mmrPenalty
        : DEFAULT_MMR_PENALTY;
    const effectiveMmrThresh = Number.isFinite(mmrJaccardThreshold) && mmrJaccardThreshold > 0 && mmrJaccardThreshold <= 1
        ? mmrJaccardThreshold
        : DEFAULT_MMR_JACCARD_THRESHOLD;

    const picked = [];
    const pickedIds = new Set();
    const mmrPenalizedIds = new Set();

    const applyMmrFromPicked = (pickedDoc) => {
        if (effectiveMmrPenalty >= 1.0) return;
        const pickedBigrams = pickedDoc ? getDocMmrBigrams(pickedDoc) : null;
        if (!pickedBigrams || !pickedBigrams.size) return;
        const pSize = pickedBigrams.size;

        for (let i = 0; i < scored.length; i += 1) {
            const other = scored[i];
            const otherId = other.rec.id || `${other.doc.idx}`;
            if (pickedIds.has(otherId)) continue;
            const otherBigrams = getDocMmrBigrams(other.doc);
            if (!otherBigrams || !otherBigrams.size) continue;
            const oSize = otherBigrams.size;
            // 精确数学上界剪枝：Jaccard <= min(|A|,|B|) / max(|A|,|B|)
            if (pSize <= oSize ? pSize < oSize * effectiveMmrThresh : oSize < pSize * effectiveMmrThresh) {
                continue;
            }
            if (jaccardSimilarity(pickedBigrams, otherBigrams) >= effectiveMmrThresh) {
                other.mmrFactor = Number((other.mmrFactor * effectiveMmrPenalty).toFixed(4));
                mmrPenalizedIds.add(otherId);
            }
        }
    };

    const take = (candidate, slotName) => {
        if (!candidate || picked.length >= resolvedLimit) return false;
        const id = candidate.rec.id || `${candidate.doc.idx}`;
        if (pickedIds.has(id)) return false;
        pickedIds.add(id);

        // 防御性拷贝，避免调用方修改返回条目污染 LRU 缓存
        const clonedRec = {
            ...candidate.rec,
            ...(Array.isArray(candidate.rec.participants) ? { participants: [...candidate.rec.participants] } : {}),
            ...(Array.isArray(candidate.rec.tags) ? { tags: [...candidate.rec.tags] } : {}),
        };

        picked.push({
            ...clonedRec,
            _recallMeta: {
                slot: slotName,
                slotLabel: formatSlotLabel(slotName),
                score: Number((candidate.totalScore * candidate.mmrFactor).toFixed(2)),
                bm25: Number(candidate.bm25.toFixed(2)),
                graphScore: Number(candidate.graphScore.toFixed(4)),
                rrfScore: Number(candidate.rrfScore.toFixed(4)),
                mmrFactor: Number(candidate.mmrFactor.toFixed(4)),
                salience: candidate.rec.salience,
                matchedEntities: [...candidate.matchedEntities],
                matchedSlots: [...candidate.matchedSlots],
                matchedTerms: [...candidate.matchedTerms],
                matchedGraphEdges: candidate.matchedGraphEdges.map((e) => ({ ...e })),
            },
        });
        applyMmrFromPicked(candidate.doc);
        return true;
    };

    // 贪心 MMR 选条器：每轮按当前 mmrFactor 动态重算有效分，选出最优项后即时对剩余同质候选降权
    const pickGreedyMmr = (pool, maxTake, scoreFn, slotFn, tieBreakFn = null) => {
        let taken = 0;
        const remaining = pool.filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`));
        while (taken < maxTake && picked.length < resolvedLimit && remaining.length > 0) {
            let bestIdx = 0;
            let bestScore = scoreFn(remaining[0]) * remaining[0].mmrFactor;
            for (let i = 1; i < remaining.length; i += 1) {
                const cand = remaining[i];
                const candScore = scoreFn(cand) * cand.mmrFactor;
                if (
                    candScore > bestScore + 1e-9
                    || (Math.abs(candScore - bestScore) <= 1e-9
                        && (tieBreakFn
                            ? tieBreakFn(cand, remaining[bestIdx]) > 0
                            : (cand.bm25 - remaining[bestIdx].bm25 || (cand.rec.day || 0) - (remaining[bestIdx].rec.day || 0)) > 0))
                ) {
                    bestIdx = i;
                    bestScore = candScore;
                }
            }
            const chosen = remaining.splice(bestIdx, 1)[0];
            const slotName = typeof slotFn === 'function' ? slotFn(chosen) : slotFn;
            if (take(chosen, slotName)) taken += 1;
        }
        return taken;
    };

    // 指定往事在现有六条配额内优先，仍经同一去重、保密与多样性链路。
    if (mode === 'event' && sourceChronicleId) {
        take(scored.find(c => c.rec.id === sourceChronicleId), 'anchor');
    }

    if (mode === 'npc' || mode === 'event') {
        // 配额 1：针对 target 的高显著度/关键经历保底槽（最多 2 槽，防宿怨/救命/心愿被日常聊水淹没）
        const anchorQuota = targetName ? Math.min(2, Math.max(1, Math.floor(resolvedLimit / 3))) : 0;
        if (anchorQuota > 0) {
            const targetAnchors = scored.filter((c) => c.hitsTarget);
            let taken = 0;
            while (taken < anchorQuota && picked.length < resolvedLimit) {
                const available = targetAnchors
                    .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`))
                    .sort((a, b) => {
                        const salDiff = (SALIENCE_LEVELS[b.rec.salience] || 0) - (SALIENCE_LEVELS[a.rec.salience] || 0);
                        if (salDiff !== 0) return salDiff;
                        const scoreDiff = (b.anchorScore * b.mmrFactor) - (a.anchorScore * a.mmrFactor);
                        if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
                        return (b.rec.day || 0) - (a.rec.day || 0);
                    });
                if (!available.length) break;
                const next = available[0];
                // 第 1 槽必保最高显著度；第 2 槽优先保 high/milestone，否则留给查询槽
                if (taken === 1 && (SALIENCE_LEVELS[next.rec.salience] || 0) < SALIENCE_LEVELS.high && query.hasMainQuery) {
                    break;
                }
                if (take(next, 'anchor')) taken += 1;
                else break;
            }
        }

        // 配额 2：BM25F + 同义词槽 + 1-hop PMI 图谱扩散 + RRF 查询相关性槽（最多 3 槽，经 MMR 选条）
        const queryQuota = Math.min(3, Math.max(1, resolvedLimit - picked.length - 1));
        if ((query.weights.size > 0 || graphDiffusion.targetWeights.size > 0) && queryQuota > 0) {
            const queryPool = scored.filter(
                (c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`)
                    && (c.bm25 >= 0.45 || (!query.chitchatGated && c.graphScore >= 0.10) || c.hitsLocation),
            );
            pickGreedyMmr(queryPool, queryQuota, (c) => c.queryScore, 'query');
        }

        // 配额 3：近期高显著度营地大事槽（1 槽，经 MMR 选条）
        if (picked.length < resolvedLimit) {
            const recentPool = scored.filter(
                (c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`)
                    && c.ageDays <= 6
                    && (SALIENCE_LEVELS[c.rec.salience] || 0) >= SALIENCE_LEVELS.normal,
            );
            pickGreedyMmr(
                recentPool,
                1,
                (c) => c.recentEventScore,
                'recent',
                (a, b) => (a.rec.day || 0) - (b.rec.day || 0),
            );
        }

        // 兜底补齐：按综合分经 MMR 补足剩余槽位，防止跨天同质日常刷屏占满槽位
        if (picked.length < resolvedLimit) {
            const restPool = scored.filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`));
            pickGreedyMmr(
                restPool,
                resolvedLimit - picked.length,
                (c) => c.totalScore,
                (c) => (c.hitsTarget ? 'anchor' : ((c.bm25 > 0.35 || c.graphScore >= 0.10) ? 'query' : 'recent')),
                (a, b) => (a.rec.day || 0) - (b.rec.day || 0),
            );
        }
    } else if (mode === 'expedition') {
        // 探险模式：保留白名单硬约束，优先目的地与随行队员强相关历史，经 MMR 选条避免同质探险霸屏
        const expPool = scored.filter(
            (c) => c.hitsLocation || c.bm25 >= 0.6 || (allowSet && [...allowSet].some((n) => involvesPerson(c.doc, n))),
        );
        pickGreedyMmr(
            expPool,
            resolvedLimit,
            (c) => c.queryScore,
            (c) => (c.bm25 >= 0.8 ? 'query' : 'entity'),
            (a, b) => a.anchorScore - b.anchorScore,
        );
    } else {
        // main 主线自由输入模式：精准命中与 1-hop 因果扩散优先 + 提及实体显著度保底 + 近期重要营地大事
        // 1) 查询相关性强命中（最多 3 槽，纯闲聊门控下禁止弱实体/图谱穿透）
        const strongQueryPool = scored.filter(
            (c) => c.bm25 >= minMainScore
                || (!query.chitchatGated && c.matchedEntities.length > 0 && c.bm25 >= 0.7)
                || (!query.chitchatGated && c.graphScore >= 0.14 && c.rrfScore >= 0.12),
        );
        pickGreedyMmr(strongQueryPool, Math.min(3, resolvedLimit), (c) => c.queryScore, 'query');

        // 2) 若本轮输入或近 2 轮（非纯闲聊门控）提到了具体实体，保底 1 条该实体最高显著度转折/宿怨/里程碑
        if (picked.length < resolvedLimit && query.queryEntities.length > 0) {
            const entSet = new Set(query.queryEntities);
            const entityMilestones = scored
                .filter((c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`)
                    && [...entSet].some((e) => involvesPerson(c.doc, e) || c.doc.entities.has(e)))
                .sort((a, b) => {
                    const salDiff = (SALIENCE_LEVELS[b.rec.salience] || 0) - (SALIENCE_LEVELS[a.rec.salience] || 0);
                    if (salDiff !== 0) return salDiff;
                    const scoreDiff = (b.totalScore * b.mmrFactor) - (a.totalScore * a.mmrFactor);
                    if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
                    return (b.rec.day || 0) - (a.rec.day || 0);
                });
            if (entityMilestones.length) {
                take(entityMilestones[0], 'entity');
            }
        }

        // 3) 近期重要营地大事/私聊/自主处置（仅当最近 3 天内存在 milestone/high 纪要，且最多补 1 槽）
        if (picked.length < resolvedLimit) {
            const recentHighlights = scored.filter(
                (c) => !pickedIds.has(c.rec.id || `${c.doc.idx}`)
                    && c.ageDays <= 3
                    && ((SALIENCE_LEVELS[c.rec.salience] || 0) >= SALIENCE_LEVELS.high
                        || c.rec.source === 'delegated-expedition'
                        || c.rec.source === 'npc-autonomy'
                        || c.rec.source === 'op'),
            );
            pickGreedyMmr(
                recentHighlights,
                1,
                (c) => c.recentEventScore,
                'recent',
                (a, b) => (a.rec.day || 0) - (b.rec.day || 0),
            );
        }
    }

    // 格式化注入块（保持槽位优先，让最高相关/最关键记忆排最前面，模型注意力最强）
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
            cacheHit,
            corpusFingerprint: fingerprint,
            retrospectiveCue: query.hasRetrospectiveCue,
            chitchatGated: query.chitchatGated,
            recentScale: query.recentScale,
            graphDiffusedCount,
            mmrPenalizedCount: mmrPenalizedIds.size,
        },
    };
}
