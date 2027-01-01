// 生存版营地角色互动纯函数模块（零 DOM 依赖）：
// - 点击驻守/闲逛角色时即时给出预设打招呼台词（单人/多人同场）；
// - 闲逛角色相互靠近时的轻量场景冒泡微对话；
// - 评估互动倾向（好感/赠礼/士气增益 vs 逆向恶化 vs 叛乱/暗杀/破坏暗流）；
// - 构建触发酒馆主生成与全屏 IGS 演出的单人/多人深入互动零层提示词。

import { SURVIVAL_FAVOR_LEVELS } from './format-input-prompt.js';
import { pickNextGreeting } from './camp-chatter-director.js';
import { buildSceneParticipantsPerspective } from './npc-perspective.js';
import { revealsPrivateRole } from './camp-intrigue-engine.js';

const GREETING_BANKS = Object.freeze({
    warm: [
        '营长，你可算过来了。刚腾出空，这儿一切都稳着呢。',
        '刚好想找你聊聊，我把省下来的那点顺手好东西留给你了。',
        '看你巡到这边，大伙儿心里都踏实不少。要坐下歇口气吗？',
        '今天风沙小些，活干得也顺手。有空咱们细聊几句？',
    ],
    neutral: [
        '营长，正好碰上。这边暂时没出岔子。',
        '忙完这一茬正打算喘口气呢，你找我有事？',
        '听说外围动静不太消停，咱们得盘算下接下来的活儿。',
        '嗯，刚核完手头的家伙什，有空可以多聊两句。',
    ],
    tense: [
        '……是你啊。直说吧，又打算派我去干什么？',
        '大家伙儿紧巴巴熬着，说话还是省着点力气好。',
        '这阵子气氛怪得很，我劝你别光顾着发号施令。',
        '嗯？没事的话我还有自己的事要做，别挡路。',
    ],
    danger: [
        '（眼神冷冷扫过你的腰间）……营长，你一个人走到这儿来，胆子倒是不小。',
        '哼，账可都记着呢。真要深聊的话，最好先掂量掂量后果。',
        '别装出一副体恤下属的模样了，营地里憋着火的可不止我一个。',
        '（手按在工具柄上，声音压得很低）……你想谈什么，说吧。',
    ],
    working: [
        '（抹了把额头的灰）这处设施正转着呢，营长来视察进度？',
        '手头活计正紧，不过你要是想聊聊，我随时能停下来。',
        '刚调顺了这儿的运作，有你在旁边盯着，效率都能高一截。',
    ],
    roaming: [
        '刚在营地里转了一圈，顺便和大家核对了下情况。',
        '难得没轮上死活，就在空地上透透气，正好撞见你。',
        '这会儿空着身子，营长要是想深入谈点什么，随时奉陪。',
    ],
});

const COMPANION_BANTER = Object.freeze({
    warm: [
        '哈哈，正好我也在旁边，咱们几个凑一块儿商量更热闹！',
        '我也刚和这边聊到你呢，人多好办事，一块儿说说吧。',
        '难得大家都在场，正好把几桩事一并定了。',
    ],
    neutral: [
        '我也顺路在这儿，既然碰上了，就一起听听吧。',
        '刚聊到营地近况，营长来了正好三方对个口径。',
        '我在旁边也插得上嘴，要不大家一块儿谈？',
    ],
    tense: [
        '（交换了一个意味深长的眼神）正好，我们刚才也在议论营里的事。',
        '人都在这儿也好，有些话当着大伙儿的面说清楚。',
        '……我也旁听着，看看营长打算怎么收场。',
    ],
});

const AMBIENT_SOLO = Object.freeze({
    high: [
        '今天空气清爽些。',
        '火塘挺暖和。',
        '营地越来越像样了。',
        '歇完再干一把！',
        '工具擦亮才顺手。',
    ],
    mid: [
        '风沙又起了一点…',
        '口粮得省着点吃。',
        '外围铁丝网该查查了。',
        '不知道明天天气怎样。',
        '转一圈活动下筋骨。',
    ],
    low: [
        '大家脸色都不太好…',
        '这日子什么时候是个头…',
        '总觉得暗处有人盯着。',
        '再紧巴下去怕要出事…',
        '心里发慌，睡不踏实。',
    ],
});

const AMBIENT_PAIR = Object.freeze({
    high: [
        ['昨晚值夜辛苦了。', '小事，热汤喝完暖多了！'],
        ['这批木料挺扎实。', '明天再多攒点！'],
        ['营长布置得挺稳。', '嗯，大伙儿都有盼头。'],
    ],
    mid: [
        ['水井滤网刚紧过。', '省着点用，够撑几天。'],
        ['刚才外头有动静？', '多半是风刮铁皮。'],
        ['下一班你替我？', '行，到点叫我一声。'],
    ],
    low: [
        ['口粮又缩水了…', '嘘，别让人听见。'],
        ['大伙儿怨气不小啊。', '再这么熬迟早翻脸…'],
        ['你觉不觉得不对劲？', '晚上睡觉留个心眼。'],
    ],
});

function pickBySeed(list, seed) {
    if (!Array.isArray(list) || !list.length) return '';
    const idx = Math.abs(Math.floor(Number(seed) || 0)) % list.length;
    return list[idx];
}

function getFavor(surv) {
    return Number(surv?.dims?.好感 ?? 0);
}

function getTrust(surv) {
    return Number(surv?.dims?.信任 ?? 0);
}

// 评估当前单人/多人互动的潜在收益与暗流风险
export function assessInteractionOutlook({ participants = [], camp = {} } = {}) {
    const list = (Array.isArray(participants) ? participants : []).filter(Boolean);
    const morale = Number.isFinite(Number(camp?.morale)) ? Number(camp.morale) : 60;
    const avgFavor = list.length
        ? list.reduce((acc, s) => acc + getFavor(s), 0) / list.length
        : 0;
    const minFavor = list.length
        ? Math.min(...list.map((s) => getFavor(s)))
        : 0;
    const hasGrudge = list.some((s) => Boolean(s.grudge) || s.status === 'hostile');

    let tone = 'neutral';
    if (hasGrudge || minFavor <= -20 || morale < 25) {
        tone = 'danger';
    } else if (minFavor < 0 || morale < 42) {
        tone = 'tense';
    } else if (avgFavor >= 20 && morale >= 55) {
        tone = 'warm';
    }

    const badges = [];
    if (tone === 'warm') {
        badges.push({ tone: 'good', label: '氛围融洽' });
    } else if (tone === 'neutral') {
        badges.push({ tone: 'accent', label: '关系平稳' });
    } else if (tone === 'tense') {
        badges.push({ tone: 'accent', label: '情绪紧绷' });
    } else {
        badges.push({ tone: 'bad', label: '⚠ 暗流风险：叛乱/暗杀' });
    }

    const riskHint = '';

    return {
        tone,
        morale,
        avgFavor: Math.round(avgFavor),
        minFavor: Math.round(minFavor),
        hasGrudge,
        allowRebellionOrAssassination: tone === 'danger' || tone === 'tense' || morale < 45,
        badges,
        riskHint,
    };
}

// 点击角色时即时生成预设打招呼台词（无需请求 AI，零延迟弹出立绘）
export function buildQuickGreeting({
    target = null,
    companions = [],
    camp = {},
    locationLabel = '营地空地',
    assignedPost = '',
    chatterPool = null,
    greetingCursor = 0,
    seed = 0,
} = {}) {
    if (!target) {
        return {
            mood: '平和',
            tone: 'neutral',
            speakerLines: [],
            outlook: assessInteractionOutlook({ participants: [], camp }),
            nextSeed: seed + 1,
        };
    }

    const activeCompanions = (Array.isArray(companions) ? companions : []).filter((c) => c && c.id !== target.id);
    const participants = [target, ...activeCompanions];
    const outlook = assessInteractionOutlook({ participants, camp });

    let primaryPool;
    if (outlook.tone === 'danger') {
        primaryPool = GREETING_BANKS.danger;
    } else if (outlook.tone === 'tense') {
        primaryPool = GREETING_BANKS.tense;
    } else if (outlook.tone === 'warm') {
        primaryPool = assignedPost
            ? [...GREETING_BANKS.warm, ...GREETING_BANKS.working]
            : [...GREETING_BANKS.warm, ...GREETING_BANKS.roaming];
    } else {
        primaryPool = assignedPost
            ? [...GREETING_BANKS.working, ...GREETING_BANKS.neutral]
            : [...GREETING_BANKS.roaming, ...GREETING_BANKS.neutral];
    }

    const moodByTone = {
        warm: '喜悦',
        neutral: '平和',
        tense: '警惕',
        danger: '愤怒',
    };

    const speakerLines = [
        {
            id: target.id,
            name: target.name || target.id,
            roleTitle: target.roleTitle || '幸存者',
            mood: moodByTone[outlook.tone] || '平和',
            text: pickNextGreeting(chatterPool, target.id, greetingCursor) || pickBySeed(primaryPool, seed),
        },
    ];

    const banterKey = outlook.tone === 'warm' ? 'warm' : (outlook.tone === 'neutral' ? 'neutral' : 'tense');
    activeCompanions.slice(0, 3).forEach((comp, idx) => {
        speakerLines.push({
            id: comp.id,
            name: comp.name || comp.id,
            roleTitle: comp.roleTitle || '营地同伴',
            mood: moodByTone[outlook.tone] || '平和',
            text: pickBySeed(COMPANION_BANTER[banterKey], seed + idx + 1),
        });
    });

    return {
        mood: moodByTone[outlook.tone] || '平和',
        tone: outlook.tone,
        locationLabel: locationLabel || (assignedPost ? '值守岗位' : '营地空地'),
        speakerLines,
        outlook,
        nextSeed: (Number(seed) || 0) + 1,
    };
}

// 场景里闲逛/相遇时的轻量微气泡对话
export function buildAmbientChatter({ speaker, listener = null, camp = {}, clock = null, seed = 0 } = {}) {
    const morale = Number.isFinite(Number(camp?.morale)) ? Number(camp.morale) : 60;
    const tier = morale >= 55 ? 'high' : (morale >= 35 ? 'mid' : 'low');
    const currentDay = Number(clock?.day ?? camp?.day ?? 2) || 2;
    if (listener && listener.id !== speaker?.id) {
        let pool = AMBIENT_PAIR[tier] || [];
        // 第 1 天尚未过夜，过滤「昨晚…」台词避免时空穿帮
        if (currentDay <= 1) {
            const filtered = pool.filter((p) => !/昨晚|昨夜/.test(String(p?.[0] || '') + String(p?.[1] || '')));
            if (filtered.length) pool = filtered;
        }
        const pair = pickBySeed(pool, seed);
        return {
            speakerText: pair[0] || '还好吗？',
            listenerText: pair[1] || '还撑得住。',
        };
    }
    return {
        speakerText: pickBySeed(AMBIENT_SOLO[tier], seed),
        listenerText: '',
    };
}

// 构建深入互动零层发送正文（告知正文 AI 对话对象、周围不远处自然在场的角色，以及预先召回的相关纪要）
export function buildDeepInteractionPrompt({
    target = null,
    participants = [],
    nearby = [],
    locationLabel = '营地核心广场',
    state = null,
    config = null,
    camp = state?.camp || {},
    clock = state?.clock || {},
    customTopic = '',
    outlook = null,
    recentPrivateChat = '',
    participantsPerspective = '',
} = {}) {
    const rawList = (Array.isArray(participants) ? participants : []).filter(Boolean);
    const primary = target || rawList[0] || null;
    const rawNearby = (Array.isArray(nearby) && nearby.length ? nearby : rawList).filter(
        (s) => s && s.id !== primary?.id && s.id !== 'lead',
    );
    const allPresent = [primary, ...rawNearby].filter(Boolean);
    const resolvedOutlook = outlook || assessInteractionOutlook({ participants: allPresent, camp });
    const day = clock?.day || 1;
    const slotName = clock?.slotName || '白天';
    const campName = camp?.name || '据点';
    const targetName = primary?.name || primary?.id || '营地同伴';
    const perspective = participantsPerspective || buildSceneParticipantsPerspective(state || {
        camp, clock, survivors: { byId: Object.fromEntries(allPresent.map(p => [p.id, p])) },
    }, allPresent.map(p => p.id), config);
    const chat = Array.isArray(recentPrivateChat) ? recentPrivateChat.slice(-6).map(m => typeof m === 'string' ? m
        : `${m.role === 'user' ? '营长' : targetName}：${m.text}`).join('\n') : recentPrivateChat;

    const formatPerson = (s) => {
        const fav = getFavor(s);
        const trust = getTrust(s);
        const role = s.roleTitle || '幸存者';
        const statusTag = s.grudge ? '心怀怨恨' : (s.status === 'wild' ? '在野往来' : '营地成员');
        const where = s._nearbyNote ? `，${s._nearbyNote}` : '';
        const look = String(s.appearance || s.spriteDesc || '').trim();
        const lookPart = look ? `；外貌着装：${look}` : '';
        return `- ${s.name || s.id}（${role}，${statusTag}，好感 ${fav}，信任 ${trust}${where}${lookPart}）`;
    };

    const topicText = String(customTopic || '').trim();
    const playerOpening = topicText
        ? `我在「${campName} · ${locationLabel}」走向${targetName}，准备深入聊聊：${topicText}`
        : `我在「${campName} · ${locationLabel}」停下脚步，与${targetName}展开深入交谈。`;

    const nearbyBlock = rawNearby.length
        ? [
            `周围不远处还有其他人在场：\n${rawNearby.map(formatPerson).join('\n')}`,
            '若对话声传过去、话题牵涉到他们或气氛起波澜，附近的角色可能会自然凑过来搭话或一起加入对话。',
        ].join('\n')
        : `周围暂时没有其他营地成员，现场只有你与${targetName}两人。`;

    const riskRule = resolvedOutlook.tone === 'danger'
        ? '当前气氛极度危险（存在怨恨或极低士气）：应对不当可能爆发叛乱、破坏或暗杀，必要时在文末附 [surv:incident|rebellion/assassination/sabotage|主谋名|简述]。'
        : (resolvedOutlook.tone === 'tense'
            ? '当前营地暗流涌动：安抚得当可挽回士气与好感，失当可能恶化甚至诱发破坏/哗变前兆。'
            : '互动结果依性格与应对自然走向：可能获得好感、赠礼、士气提升，也可能反向波动或产生摩擦。');

    return [
        playerOpening,
        '',
        `[营地深入互动 · 第 ${day} 天 ${slotName}]`,
        `地点：${campName} · ${locationLabel}｜营地士气：${camp?.morale ?? 60}/100`,
        primary ? `主要对话对象：\n${formatPerson(primary)}` : '',
        nearbyBlock,
        '[营地记忆召回·在场视角] 每人只按自己的亲历和公开所见说话。不得串用他人记忆，不在旁白、选项或纪要中解释幕后动机。',
        perspective && !revealsPrivateRole(perspective) ? perspective : '',
        chat && !revealsPrivateRole(chat) ? `刚才仅营长和${targetName}知道的私聊，旁人没有听见，承接话头而非复述：\n${chat}` : '',
        '若幕后另有个人隐情，照常说话，不无故自曝或故作慌乱。只有反复追问击中实际矛盾才留一句破绽，其他人不得因此全知。',
        riskRule,
        `文末附一条本次互动纪要 [surv:chronicle|简短标题|一句话核心概要|经过详情（2~3句）|关系或物资变动]，仅附实际发生的标签：[surv:favor|姓名|${SURVIVAL_FAVOR_LEVELS}|原因]、[surv:trust|姓名|微涨/上升/大涨/微降/下降/骤降|原因]、[surv:res|资源|±数量|原因]、[surv:morale|±数值|原因]、[surv:incident|rebellion/assassination/sabotage|主谋名|简述]。`,
        '确有既有疑点且当面对质戳中矛盾才附 [surv:intrigue-clue|strong/proof|姓名|破绽摘要]，仅写可核实的矛盾，实证才用 proof。',
    ].filter(Boolean).join('\n');
}
