// AI 营地小人动态台词导演（Camp Chatter Director，纯零层副 API，绝不写物理楼层）：
// - 定期（跨时段 / 跨日 / 营地局势变化 / 定时刷新）通过副 API（secondaryLlm.request）
//   结合当前时间、士气、物资、防务、伤员、活跃调查与（严格遵守迷雾的）逼近威胁异象，
//   为地图上每位在营角色生成鲜活、接地气的单人自语与双人偶遇微对话；
// - 解析失败或离线时自动生成随营地局势实时变化的本地语境台词池，彻底告别一成不变的静态复读；
// - 严禁导入 visual / host / core。

import { extractDirectorJson } from './camp-event-director.js';
import { getWeatherForDay } from './grid-thermal-engine.js';
import { computeGameClock24h } from './realtime-clock-engine.js';
import { getThreatHudView } from './threat-intel-engine.js';
import { readMorale } from './morale.js';

const CHATTER_STORAGE_PREFIX = 'igs_surv_roamer_chatter_v1:';
const MAX_LINE_CHARS = 28;
const MIN_LINE_CHARS = 3;

function cleanLine(text, day = 2) {
    let s = String(text ?? '')
        .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
        .replace(/\[(?:surv|igs)[^\]]*\]/gi, '')
        .replace(/^["'「『（(]+|["'」』）)]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!s || s.length < MIN_LINE_CHARS) return '';
    if (day <= 1 && /昨晚|昨夜|昨天/.test(s)) return '';
    if (s.length > MAX_LINE_CHARS) s = `${s.slice(0, MAX_LINE_CHARS - 1)}…`;
    return s;
}

function getActiveOutIds(state) {
    const out = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp && exp.status === 'active') {
            for (const id of exp.squad || []) out.add(id);
        }
    }
    return out;
}

function listPresentSurvivors(state) {
    const outIds = getActiveOutIds(state);
    return Object.values(state?.survivors?.byId || {}).filter(
        (s) => s && s.id && (s.status === 'member' || s.status === 'wild') && !outIds.has(s.id),
    );
}

function extractChatterV2Context(state) {
    const day = Number(state?.clock?.day) || 1;
    const camp = state?.camp || {};
    const customRegMap = state?.customRegistry?.buildings && typeof state.customRegistry.buildings === 'object'
        ? state.customRegistry.buildings
        : {};
    const builtCustomNames = [];
    for (const lot of Object.values(camp.lots || {})) {
        const b = lot?.building;
        if (!b) continue;
        const reg = customRegMap[b.buildingId] || (b.customBlueprintId ? customRegMap[b.customBlueprintId] : null);
        if (reg || b.isCustom) {
            const name = String(reg?.name || b.name || b.buildingId || '').trim();
            if (name && !builtCustomNames.includes(name)) builtCustomNames.push(name);
        }
    }
    for (const item of Array.isArray(camp.customFacilities) ? camp.customFacilities : []) {
        const name = String(typeof item === 'string' ? item : (item?.name || '')).trim();
        if (name && !builtCustomNames.includes(name)) builtCustomNames.push(name);
    }
    const grid = camp.grid || state?.grid || null;
    const gridBlackout = Boolean(grid && grid.blackout);
    const gridOverloaded = Boolean(grid && (grid.overloaded || gridBlackout));

    const explicitWeather = state?.weather || camp.weather || state?.climate || null;
    const weather = explicitWeather && typeof explicitWeather === 'object'
        ? explicitWeather
        : (typeof explicitWeather === 'string'
            ? { id: explicitWeather, name: explicitWeather }
            : getWeatherForDay(day));
    const seasonId = String(weather?.id || 'ash_mist');

    const rawZeit = state?.tech?.zeitgeist ?? state?.zeitgeist ?? camp.zeitgeist ?? state?.ideology ?? '';
    const zeitgeistId = String(typeof rawZeit === 'object' ? (rawZeit?.id || rawZeit?.name || '') : (rawZeit || '')).trim();

    const rawOutposts = state?.outposts?.byId || state?.regional?.outposts || camp.outposts || state?.outposts || null;
    const outpostList = Array.isArray(rawOutposts)
        ? rawOutposts
        : (rawOutposts && typeof rawOutposts === 'object' ? Object.values(rawOutposts) : []);
    const activeOutposts = outpostList.filter((o) => o && o.status !== 'abandoned');
    const convoyReturning = activeOutposts.some((o) => o.convoyStatus === 'returning' || o.supplyIncoming || o.hasConvoy)
        || Boolean(state?.regional?.convoyReturning || state?.convoy?.returning);

    const hasMaster = listPresentSurvivors(state).some(
        (s) => Boolean(s.masterTitle || s.mastery?.title || s.isMaster || /大师/.test(String(s.roleTitle || ''))),
    ) || Boolean(state?.masters && Object.keys(state.masters).length > 0);

    const mega = state?.megaproject || camp.megaproject || null;
    const megaName = mega && typeof mega === 'object' ? String(mega.name || mega.title || '').trim() : '';

    return {
        builtCustomNames,
        gridBlackout,
        gridOverloaded,
        seasonId,
        seasonName: String(weather?.name || weather?.shortLabel || seasonId),
        zeitgeistId,
        activeOutposts,
        convoyReturning,
        hasMaster,
        megaName,
    };
}

export function computeChatterStateSignature(state) {
    const day = Number(state?.clock?.day) || 1;
    const slot = Number.isInteger(state?.clock?.slot) ? state.clock.slot : (Number(state?.clock?.slotIndex) || 0);
    const period = slot < 2 ? 'day' : 'night';
    const moraleVal = readMorale(state?.camp?.morale);
    const moraleTier = moraleVal >= 58 ? 'hi' : (moraleVal >= 35 ? 'mid' : 'lo');
    const res = state?.camp?.resources || {};
    const tight = [
        (Number(res.food) || 0) < 10 ? 'f' : '',
        (Number(res.water) || 0) < 10 ? 'w' : '',
        (Number(res.wood) || 0) < 8 ? 't' : '',
    ].filter(Boolean).join('');
    const th = state?.threat?.active;
    const thKey = th ? `${th.id}:${th.status}:${th.intelLevel || 0}` : 'none';
    const members = listPresentSurvivors(state).map((s) => `${s.id}:${(s.wounds?.length || 0) > 0 ? 1 : 0}`).sort().join(',');
    const activeQ = Object.values(state?.quests?.byId || {}).filter((q) => q && (q.status === 'active' || q.status === 'expedition_unlocked')).map((q) => q.id).join(',');
    const v2 = extractChatterV2Context(state);
    const customKey = `${v2.builtCustomNames.length}:${v2.builtCustomNames[0] || ''}`;
    const gridKey = v2.gridBlackout ? 'blk' : (v2.gridOverloaded ? 'ovl' : 'ok');
    const zeitKey = v2.zeitgeistId || 'none';
    return `d${day}|${period}|m${moraleTier}|r${tight}|th${thKey}|q${activeQ}|u${members}|cf${customKey}|g${gridKey}|wx${v2.seasonId}|z${zeitKey}`;
}

// 随营地实时局势变化的本地语境台词池（离线 / AI 响应前兜底，绝不死板复读同一组话）
export function buildContextualFallbackChatterPool(state) {
    const day = Number(state?.clock?.day) || 1;
    const clock24 = computeGameClock24h(state?.clock || {}, 0);
    const camp = state?.camp || {};
    const res = camp.resources || {};
    const morale = Number.isFinite(Number(camp.morale)) ? Number(camp.morale) : 60;
    const present = listPresentSurvivors(state);
    const threatHud = getThreatHudView(state);
    const activeQuests = Object.values(state?.quests?.byId || {}).filter(
        (q) => q && (q.status === 'active' || q.status === 'expedition_unlocked'),
    );
    const hasFarm = Boolean(state?.zones?.byId?.farm_slope?.unlocked);
    const v2 = extractChatterV2Context(state);

    const v2Solo = [];
    const customRep = v2.builtCustomNames[0] || '';
    const shortCustom = customRep.slice(0, 8);
    if (customRep) {
        if (/ktv|歌厅|唱|影院|舞台|音乐/i.test(customRep)) {
            v2Solo.push(
                `谁在「${shortCustom}」抢麦跑调，震得铁皮直响！`,
                `收工去「${shortCustom}」吼两嗓子解解闷。`,
            );
        } else if (/酒馆|酒坊|酒吧|茶馆/i.test(customRep)) {
            v2Solo.push(
                `「${shortCustom}」那桶土酿，闻着就叫人走不动道。`,
                `歇班去「${shortCustom}」蹭半杯暖暖胃。`,
            );
        } else if (/澡堂|浴室|温泉/i.test(customRep)) {
            v2Solo.push(`「${shortCustom}」烧上热水了，冲净灰土最痛快！`);
        } else {
            v2Solo.push(`营长画的「${shortCustom}」居然真跑起来了！`);
        }
    }
    if (v2.gridBlackout) {
        v2Solo.push('全网停电了，快去抢修配电箱和保险丝！');
    } else if (v2.gridOverloaded) {
        v2Solo.push('电网又过载跳闸了，先把大功率机器拉闸！');
    }
    if (v2.seasonId === 'deep_freeze') {
        v2Solo.push('这极寒季哈气成霜，供暖燃料可别断档。');
    } else if (v2.seasonId === 'acid_rain') {
        v2Solo.push('酸雨浇得铁皮滋滋响，防酸棚顶得压严实。');
    } else if (v2.seasonId === 'dust_storm') {
        v2Solo.push('沙暴糊了一嘴灰，机器轴承又得清沙了。');
    }
    if (v2.hasMaster) {
        v2Solo.push('工坊大师调过的家伙就是顺手，省料又耐造。');
    }
    if (v2.convoyReturning || v2.activeOutposts.length > 0) {
        v2Solo.push(
            v2.convoyReturning
                ? '前哨补给车队返程了，快去大门口帮忙卸货！'
                : '前哨站补给线稳住了，营地心里踏实不少。',
        );
    }
    if (v2.megaName) {
        v2Solo.push(`「${v2.megaName.slice(0, 8)}」进度又推了一截，大伙有奔头了。`);
    }
    if (v2.zeitgeistId === 'iron_curtain') {
        v2Solo.push('铁幕路线规矩虽硬，防线看着像铁桶一样。');
    } else if (v2.zeitgeistId === 'oasis_symbiosis') {
        v2Solo.push('绿洲共生这套活法，倒让废土有了点人味。');
    } else if (v2.zeitgeistId === 'nomad_warband') {
        v2Solo.push('战团引擎一响，荒原上谁敢小瞧咱们！');
    }

    const sharedSolo = [...v2Solo];
    if (clock24.phaseKey === 'morning') {
        sharedSolo.push('晨雾还没散透，先清点家伙什。', '天刚亮，趁凉快把活儿理顺。');
    } else if (clock24.phaseKey === 'noon') {
        sharedSolo.push('日头正毒，喝口清水歇半刻。', '午间风小了些，正好查查围墙。');
    } else if (clock24.phaseKey === 'dusk') {
        sharedSolo.push('天快擦黑了，火塘柴禾备齐没？', '傍晚起风了，外头动静得盯紧。');
    } else {
        sharedSolo.push('夜深露重，守夜的可别打盹。', '灯火别太亮，免得招来外头东西。');
    }

    if ((Number(res.food) || 0) < 12) sharedSolo.push('粮仓快见底了，得想办法找吃食…');
    if ((Number(res.water) || 0) < 12) sharedSolo.push('水缸见浅了，省着点喝。');
    if ((Number(res.wood) || 0) < 10) sharedSolo.push('柴火不够宽裕，抽空拆点旧木板。');
    if (hasFarm) sharedSolo.push('东坡那几畦菜苗今天看着还精神。', '禽畜棚该清清粪了，顺手积点肥。');
    if (activeQuests.length) sharedSolo.push(`心里惦记着「${String(activeQuests[0].shortLabel || '失踪的事').slice(0, 8)}」…`);

    if (threatHud) {
        if (threatHud.arrived) {
            sharedSolo.push(
                threatHud.intelStage === 0
                    ? '外头那东西已经逼近防线了！'
                    : `硬仗要来了，盯紧「${String(threatHud.displayTitle).replace(/^[^：]+：/, '').slice(0, 10)}」！`,
            );
        } else if (threatHud.intelStage === 0) {
            sharedSolo.push('这阵子外围动静怪得很，心里发毛…', '总觉得有啥东西在朝砖窑靠近。');
        } else if (threatHud.archetype === 'acid_rain') {
            sharedSolo.push('天色发绿得渗人，油布棚可得压实。');
        } else if (threatHud.archetype === 'deep_freeze') {
            sharedSolo.push('冷得邪门，得把火塘烧旺些。');
        } else {
            sharedSolo.push('外围有硬茬子摸近，夜防别松懈。');
        }
    }

    if (morale >= 60) sharedSolo.push(`第${day}天了，大伙儿总算越熬越稳。`);
    else if (morale < 38) sharedSolo.push('大伙儿弦绷得太紧，怕是要出岔子…');

    const solo = {};
    for (const s of present) {
        const lines = [...sharedSolo];
        const role = String(s.roleTitle || '');
        if ((Array.isArray(s.wounds) && s.wounds.length > 0) || (Number(s.injury) || 0) > 0) {
            lines.unshift('伤处一变天就隐隐发疼…');
        }
        if (/工|木|匠|修/.test(role)) lines.unshift('梁柱卯口得再楔紧两分。', '顺手的铁料真是不经用。');
        else if (/医|药|护/.test(role)) lines.unshift('草药晾得差不多了，得收进干匣。', '大伙儿别硬扛小伤，早点包扎。');
        else if (/斥|猎|哨|兵/.test(role)) lines.unshift('刚在墙外转了一圈，风向有变。', '靴带系紧，随时能拔腿出外勤。');
        else if (s.status === 'wild') lines.unshift('借贵地火塘歇口气，多谢照应。');
        solo[s.id] = Array.from(new Set(lines.map((l) => cleanLine(l, day)).filter(Boolean))).slice(0, 8);
    }

    const pairs = [];
    const npcs = present.filter((s) => s.id !== 'lead');
    if (npcs.length >= 2) {
        const a = npcs[0];
        const b = npcs[1];
        if (customRep && /ktv|歌厅|唱|酒馆|酒坊|酒吧/i.test(customRep)) {
            pairs.push({
                a: a.id,
                b: b.id,
                lineA: /酒/i.test(customRep) ? `下工去「${shortCustom}」碰一杯？` : `「${shortCustom}」今晚别再抢麦跑调啦！`,
                lineB: /酒/i.test(customRep) ? '走着，留点力气别喝趴下就行。' : '少废话，今儿我非把那首老歌唱顺不可！',
            });
        }
        if (v2.gridOverloaded) {
            pairs.push({ a: a.id, b: b.id, lineA: '刚又跳闸了，电网负荷撑不住了。', lineB: '我去把冗余设备拉闸，免得烧保险丝。' });
        }
        if (v2.hasMaster) {
            pairs.push({ a: a.id, b: b.id, lineA: '工坊大师刚打的那批零件真扎实。', lineB: '多跟着偷师两招，咱手艺也能涨一截。' });
        }
        if (v2.convoyReturning || v2.activeOutposts.length > 0) {
            pairs.push({ a: a.id, b: b.id, lineA: '前哨补给车队这趟带回不少好货吧？', lineB: '快去大门口帮着清点入库。' });
        }
        if (threatHud && threatHud.intelStage === 0) {
            pairs.push({ a: a.id, b: b.id, lineA: '听见外头那股怪响了吗？', lineB: '听见了，得赶紧查清是什么路数。' });
        } else if (threatHud && threatHud.archetype === 'acid_rain') {
            pairs.push({ a: a.id, b: b.id, lineA: '井口滤网和油布都压稳没？', lineB: '压实了，就等这阵毒雨过去。' });
        }
        if ((Number(res.food) || 0) < 12) {
            pairs.push({ a: a.id, b: b.id, lineA: '明天的口粮怕是要省着分了。', lineB: '东坡菜畦要是能早点收就好了。' });
        } else {
            pairs.push({ a: a.id, b: b.id, lineA: `${clock24.phaseLabel}这会儿风挺大。`, lineB: '嗯，手头活儿利索点早收工。' });
        }
        if (day > 1) {
            pairs.push({ a: a.id, b: b.id, lineA: '营长刚巡过防线了。', lineB: '有他在，大伙心里倒踏实些。' });
        }
    }

    return {
        source: 'contextual-fallback',
        signature: computeChatterStateSignature(state),
        generatedAt: Date.now(),
        day,
        solo,
        pairs,
    };
}

export function buildChatterPromptMessages({ state, config = null } = {}) {
    const day = Number(state?.clock?.day) || 1;
    const clock24 = computeGameClock24h(state?.clock || {}, 0);
    const camp = state?.camp || {};
    const res = camp.resources || {};
    const present = listPresentSurvivors(state);
    const threatHud = getThreatHudView(state);
    const recentChrs = Array.isArray(state?.chronicles) ? state.chronicles.slice(-2) : [];
    const activeQuests = Object.values(state?.quests?.byId || {}).filter(
        (q) => q && (q.status === 'active' || q.status === 'expedition_unlocked'),
    );

    const rosterLines = present.map((s) => {
        const wounded = (Array.isArray(s.wounds) && s.wounds.length > 0) ? '，带伤' : '';
        const post = camp.assignments?.[s.id] ? '，有值守任务' : '，营地走动中';
        return `- id="${s.id}" 姓名:${s.name}（${s.roleTitle || '幸存者'}，${s.status === 'wild' ? '暂居访客' : '成员'}${wounded}${post}）`;
    }).join('\n');

    const threatDesc = !threatHud
        ? '目前防线暂静。'
        : (threatHud.intelStage === 0
            ? `【严格保密迷雾】营地只察觉到模糊征兆：「${threatHud.omen}」，绝对禁止说出具体敌人或天灾真名！`
            : `已察觉危机：「${threatHud.displayTitle}」（${threatHud.arrived ? '已压境' : `距抵达约 ${threatHud.timing.gameText}`}）。`);

    const chrLines = recentChrs.length
        ? recentChrs.map((c) => `- ${c.title}：${c.overview || c.summary || ''}`).join('\n')
        : '暂无特别大事。';

    const questLines = activeQuests.length
        ? activeQuests.map((q) => `- ${q.title}（${q.summary || ''}）`).join('\n')
        : '无。';

    const resSummary = (config?.resources || [])
        .map((r) => `${r.name}:${Math.round(Number(res[r.id]) || 0)}`)
        .join('、') || `口粮:${res.food ?? 0}、净水:${res.water ?? 0}、木材:${res.wood ?? 0}`;
    const v2 = extractChatterV2Context(state);
    const v2BriefParts = [];
    if (v2.builtCustomNames.length) v2BriefParts.push(`自创设施:${v2.builtCustomNames.slice(0, 4).join('、')}`);
    if (v2.gridOverloaded) v2BriefParts.push(v2.gridBlackout ? '电网:停电' : '电网:过载跳闸');
    if (v2.seasonId !== 'ash_mist') v2BriefParts.push(`气候:${v2.seasonName}`);
    if (v2.zeitgeistId) v2BriefParts.push(`思潮:${v2.zeitgeistId}`);
    if (v2.activeOutposts.length) v2BriefParts.push(`前哨站:${v2.activeOutposts.length}座`);
    if (v2.megaName) v2BriefParts.push(`奇迹工程:${v2.megaName}`);
    const v2BriefLine = v2BriefParts.length ? `基地生态：${v2BriefParts.join('｜')}` : '';

    const systemPrompt = [
        '你是末世废土生存据点的实时环境台词导演，负责为营地地图上闲逛的幸存者小人撰写简短鲜活的头顶气泡台词。',
        '严格要求：',
        '1. 只输出一个合法 JSON 对象，禁止任何多余解释或 Markdown 以外的文字；',
        '2. 每句台词必须简短自然、口语化、有废土生活感（6~22个汉字），绝对不要游戏系统术语；',
        '3. 若第 1 天，严禁提「昨晚/昨天」；若威胁处于保密迷雾阶段，绝对不可剧透真实敌人或灾害名；',
        '4. JSON 结构：{"solo":{"角色id":["自语1","自语2","自语3"]},"pairs":[{"a":"角色id1","b":"角色id2","lineA":"前句","lineB":"回句"}]}。',
    ].join('\n');

    const userPrompt = [
        `据点：「${camp.name || '旧砖窑避难所'}」｜第 ${day} 天 ${clock24.hhmm}（${clock24.phaseLabel}）｜士气 ${camp.morale ?? 60}/100`,
        `物资：${resSummary}`,
        v2BriefLine,
        `局势：${threatDesc}`,
        `活跃调查：${questLines}`,
        `近期纪要：\n${chrLines}`,
        `当前在营人员：\n${rosterLines || '- id="lead" 姓名:营长'}`,
        '请为以上每位人员生成 3~4 条贴合此刻时间与营地近况的简短自语，并为在营同伴之间生成 2~3 组双人碰面微对话（纯 JSON）。',
    ].filter(Boolean).join('\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

export function sanitizeChatterPayload(parsed, state) {
    if (!parsed || typeof parsed !== 'object') return null;
    const day = Number(state?.clock?.day) || 1;
    const present = listPresentSurvivors(state);
    const validIds = new Set(present.map((s) => s.id));
    const nameToId = new Map(present.map((s) => [s.name, s.id]));

    const resolveId = (rawKey) => {
        const k = String(rawKey || '').trim();
        if (validIds.has(k)) return k;
        if (nameToId.has(k)) return nameToId.get(k);
        return '';
    };

    const solo = {};
    let totalSolo = 0;
    if (parsed.solo && typeof parsed.solo === 'object') {
        for (const [k, list] of Object.entries(parsed.solo)) {
            const id = resolveId(k);
            if (!id || !Array.isArray(list)) continue;
            const cleaned = Array.from(new Set(list.map((line) => cleanLine(line, day)).filter(Boolean))).slice(0, 6);
            if (cleaned.length) {
                solo[id] = cleaned;
                totalSolo += cleaned.length;
            }
        }
    }

    const pairs = [];
    if (Array.isArray(parsed.pairs)) {
        for (const p of parsed.pairs.slice(0, 8)) {
            if (!p || typeof p !== 'object') continue;
            const a = resolveId(p.a);
            const b = resolveId(p.b);
            const lineA = cleanLine(p.lineA, day);
            const lineB = cleanLine(p.lineB, day);
            if (!a || !b || a === b || !lineA || !lineB) continue;
            pairs.push({ a, b, lineA, lineB });
        }
    }

    if (totalSolo === 0 && pairs.length === 0) return null;
    return {
        source: 'ai',
        signature: computeChatterStateSignature(state),
        generatedAt: Date.now(),
        day,
        solo,
        pairs,
    };
}

export function createCampChatterDirector({
    secondaryLlm = null,
    getPresetName = null,
    storage = null,
    getScopeKey = null,
    minRefreshMs = 120000,
    minCooldownMs = 45000,
} = {}) {
    let loadedScopeKey = '';
    let cachedPool = null;
    let inFlight = false;
    let lastAttemptAt = 0;
    let lastError = '';
    const listeners = new Set();

    function resolveScopeKey() {
        try {
            return typeof getScopeKey === 'function' ? String(getScopeKey() || 'default') : 'default';
        } catch {
            return 'default';
        }
    }

    function ensureScopeLoaded() {
        const sk = resolveScopeKey();
        if (sk === loadedScopeKey) return sk;
        loadedScopeKey = sk;
        cachedPool = null;
        lastError = '';
        if (!storage || typeof storage.getItem !== 'function') return sk;
        try {
            const raw = storage.getItem(`${CHATTER_STORAGE_PREFIX}${sk}`);
            if (!raw) return sk;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && parsed.solo) {
                cachedPool = parsed;
            }
        } catch { /* ignore */ }
        return sk;
    }

    function persist(sk) {
        if (!storage || typeof storage.setItem !== 'function' || !sk || !cachedPool) return;
        try {
            storage.setItem(`${CHATTER_STORAGE_PREFIX}${sk}`, JSON.stringify(cachedPool));
        } catch { /* ignore */ }
    }

    function notify(pool) {
        for (const fn of [...listeners]) {
            try { fn(pool); } catch { /* ignore */ }
        }
    }

    function getActivePool(state) {
        ensureScopeLoaded();
        const fallback = buildContextualFallbackChatterPool(state);
        if (!cachedPool || cachedPool.source !== 'ai') return fallback;
        // 合并 AI 台词与实时本地兜底，确保新入队角色也有词可说
        const mergedSolo = { ...fallback.solo };
        for (const [id, lines] of Object.entries(cachedPool.solo || {})) {
            if (Array.isArray(lines) && lines.length) {
                mergedSolo[id] = lines;
            }
        }
        return {
            ...cachedPool,
            solo: mergedSolo,
            pairs: Array.isArray(cachedPool.pairs) && cachedPool.pairs.length ? cachedPool.pairs : fallback.pairs,
        };
    }

    async function maybeRefresh({ state, config = null, force = false } = {}) {
        const sk = ensureScopeLoaded();
        if (!state?.camp || state.camp.established === false) {
            return { ok: false, skipped: true, reason: 'camp-not-established' };
        }
        const sig = computeChatterStateSignature(state);
        const now = Date.now();
        const isStaleBySig = !cachedPool || cachedPool.signature !== sig;
        const isStaleByTime = !cachedPool || (now - (Number(cachedPool.generatedAt) || 0)) >= minRefreshMs;

        if (!secondaryLlm || typeof secondaryLlm.request !== 'function') {
            const fb = buildContextualFallbackChatterPool(state);
            notify(fb);
            return { ok: true, source: 'contextual-fallback', pool: fb };
        }
        if (inFlight) return { ok: false, skipped: true, reason: 'in-flight' };
        if (!force) {
            if (!isStaleBySig && !isStaleByTime) {
                return { ok: false, skipped: true, reason: 'fresh', pool: getActivePool(state) };
            }
            if (lastAttemptAt > 0 && (now - lastAttemptAt) < minCooldownMs) {
                return { ok: false, skipped: true, reason: 'cooldown', pool: getActivePool(state) };
            }
        }

        const messages = buildChatterPromptMessages({ state, config });
        const presetName = typeof getPresetName === 'function' ? String(getPresetName() || '').trim() : '';
        inFlight = true;
        lastAttemptAt = now;
        lastError = '';
        try {
            const res = await secondaryLlm.request({ messages }, {
                presetName,
                leaseKey: 'camp-chatter-director',
            });
            if (sk && resolveScopeKey() !== sk) {
                return { ok: false, reason: 'scope-changed' };
            }
            if (res && typeof res === 'object' && res.ok === false) {
                lastError = String(res.message || res.reason || 'llm-failed');
                return { ok: false, reason: res.reason || 'llm-failed', message: lastError };
            }
            const rawText = String(typeof res === 'string' ? res : (res?.text || res?.content || '')).trim();
            const parsed = extractDirectorJson(rawText);
            const cleanPool = sanitizeChatterPayload(parsed, state);
            if (!cleanPool) {
                lastError = 'chatter-parse-empty';
                return { ok: false, reason: 'parse-empty' };
            }
            cachedPool = cleanPool;
            persist(sk);
            const merged = getActivePool(state);
            notify(merged);
            return { ok: true, source: 'ai', pool: merged };
        } catch (err) {
            lastError = String(err?.message || err || 'chatter-threw');
            return { ok: false, reason: 'chatter-threw', message: lastError };
        } finally {
            inFlight = false;
        }
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    return {
        getActivePool,
        maybeRefresh,
        subscribe,
        getStatus: () => ({
            inFlight,
            source: cachedPool?.source || 'contextual-fallback',
            generatedAt: cachedPool?.generatedAt || 0,
            lastError,
        }),
    };
}
