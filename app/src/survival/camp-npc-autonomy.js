// 营地 NPC 自主行为逻辑算法（纯函数引擎，零 DOM/host/core 依赖）：
// 1. deriveNpcBehaviorProfile：按角色职业、特质标签、六维能力、好感/信任与伤势，确定性推导行为特质组合；
// 2. evaluateAutonomousEventHandling：当主角不在据点（带队探险）或未能及时处理突发事件时，
//    评估在营全部可用 NPC 的出手意愿（willingness）与协作意愿，择优派出主处理人（+ 协作者）；
// 3. 按主属性检定 + 特质协同 + 协作加成 + 确定性掷骰，产出四档真实结果（出色化解 / 稳妥处置 / 勉强稳住 / 处置失手），
//    并完整结算资源、士气、好感、伤势与结构化纪要（含概要、经过、结果变动）。

import { applyResourceChange, getResourceDefsMap } from './camp-engine.js';
import { applySurvivorWounds, deriveDefaultAbilities } from './survivor-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';

export const NPC_TRAIT_DEFS = Object.freeze({
    dutiful: { id: 'dutiful', label: '热心责任', desc: '主动照看据点杂务与突发险情，愿在营长缺席时扛事' },
    brave: { id: 'brave', label: '胆大果断', desc: '面对外围异响、火情与险境敢于第一时间顶上去' },
    handy: { id: 'handy', label: '巧手匠心', desc: '擅长修补渗漏、调校电台、撬开暗格与应急抢修' },
    compassionate: { id: 'compassionate', label: '仁心医者', desc: '对伤员求救与同伴心事极为敏锐，善于施救与宽慰' },
    sociable: { id: 'sociable', label: '圆滑健谈', desc: '擅长与行商交涉、周旋流民、缓解营地紧张气氛' },
    cautious: { id: 'cautious', label: '谨慎自保', desc: '偏重规避风险，无把握时不轻易涉险出手' },
});

const EVENT_BEHAVIOR_SPECS = Object.freeze({
    filter_leak: {
        primaryTraits: ['handy', 'dutiful'],
        secondaryTraits: ['brave'],
        abilities: ['int', 'dex'],
        dc: 13,
        actionDesc: '抄起扳手、麻绳和防水布赶到储水装置旁抢修渗漏接口',
        greatDesc: '不仅彻底拧紧更换了老化垫圈，还顺手清理了滤芯残渣，多截留了一批洁净蓄水',
        successDesc: '麻利地用防水布与铁箍重新封紧接口，止住了漏水并稳住了供水压力',
        partialDesc: '虽勉强堵住了主裂缝，但换件过程中仍洒漏了少量净水',
        mishapDesc: '拧紧阀口时用力过猛崩松了旧管接头，好不容易才用木塞勉强堵住',
        greatReward: { resources: { water: 2 }, morale: 4 },
        successReward: { morale: 2 },
        riskWound: '',
        bubbleCallout: '水桶接口漏了，我先去修！',
    },
    hearth_spark: {
        primaryTraits: ['brave', 'dutiful'],
        secondaryTraits: ['handy'],
        abilities: ['str', 'con', 'dex'],
        dc: 14,
        actionDesc: '第一时间提起沙桶和湿麻袋冲向冒烟的干柴堆扑救火星',
        greatDesc: '果断隔开引燃木料并压灭暗火，保住了全部建材还顺手重整了防火隔离带',
        successDesc: '迅速用湿沙盖灭窜起的火星，及时遏制了火势蔓延',
        partialDesc: '虽扑灭了明火，但外侧几根干柴还是被熏焦报废',
        mishapDesc: '风向突变把烟尘火星卷了个正着，手忙脚乱扑灭时胳膊被火星烫伤',
        greatReward: { resources: { wood: 1 }, morale: 5 },
        successReward: { morale: 3 },
        riskWound: '扑火烫伤',
        bubbleCallout: '柴堆起火了，快拿沙土！',
    },
    perimeter_noise: {
        primaryTraits: ['brave', 'dutiful'],
        secondaryTraits: ['handy', 'sociable'],
        abilities: ['str', 'wis', 'dex'],
        dc: 15,
        actionDesc: '拎起铁棍与手电沿北侧围墙暗影巡查异响来源',
        greatDesc: '机警地摸清动静并喝退了企图撬墙踩点的流窜拾荒者，还捡回对方慌乱丢下的零散铁件',
        successDesc: '顺着脚步声敲击铁皮示警并巡查一圈，顺利惊走了外围窥探的黑影',
        partialDesc: '把黑影赶出围墙外，但墙角堆放的少量杂料已被顺走了一点',
        mishapDesc: '追出暗影踩滑了碎砖扭伤脚踝，外围建材也被趁乱摸走大半',
        greatReward: { resources: { scrap: 2 }, morale: 5 },
        successReward: { morale: 3 },
        riskWound: '巡查扭伤',
        bubbleCallout: '外围有动静，我去看看！',
    },
    injured_knocker: {
        primaryTraits: ['compassionate', 'dutiful'],
        secondaryTraits: ['sociable', 'brave'],
        abilities: ['wis', 'cha', 'int'],
        dc: 13,
        actionDesc: '保持戒备的同时提着止血布来到南门外核查伤员情况',
        greatDesc: '确认对方并无恶意后妥善清创包扎并安顿休息，流民感激之下留下了随身携带的口粮与零件作为谢礼',
        successDesc: '谨慎验明安全后为其处理了外伤并指引去处，营地众人看在眼里安心不少',
        partialDesc: '隔着门缝递出清水与布条简单帮衬，对方止血后便匆匆离去',
        mishapDesc: '门外人情绪失控拉扯了一番才安抚下来，忙活半天反倒弄得众人有些紧张',
        greatReward: { resources: { food: 2, scrap: 2 }, morale: 5 },
        successReward: { morale: 3 },
        riskWound: '',
        bubbleCallout: '南门有伤员，我去照看下！',
    },
    radio_signal: {
        primaryTraits: ['handy', 'sociable'],
        secondaryTraits: ['dutiful'],
        abilities: ['int', 'wis'],
        dc: 14,
        actionDesc: '立刻守到旧收音机旁微调频率并拉高临时铜线天线',
        greatDesc: '精准锁定频段抄录下完整呼号与周边补给点线索，还修好了松动的电池触点',
        successDesc: '在杂音彻底断线前记下了关键波段信息，为营地留存了宝贵情报',
        partialDesc: '只捕捉到几句断断续续的地形提示，信号很快淹没在电流噪声里',
        mishapDesc: '调频旋钮打滑错过波段窗口，折腾半天只剩一片沙沙白噪',
        greatReward: { resources: { power: 1, scrap: 2 }, morale: 4 },
        successReward: { morale: 2 },
        riskWound: '',
        bubbleCallout: '电台有信号，我来调频！',
    },
    wandering_trader: {
        primaryTraits: ['sociable', 'handy'],
        secondaryTraits: ['dutiful'],
        abilities: ['cha', 'int'],
        dc: 14,
        actionDesc: '主动迎到西口与独行拾荒行商攀谈周旋',
        greatDesc: '凭着三寸不烂之舌套出不少荒原近况，还用营地废料换回了一批紧俏补给',
        successDesc: '和气地与行商互通了路况消息，约好了日后再来据点做买卖',
        partialDesc: '客套寒暄了几句探到些零碎传闻，但没能谈成实质交易',
        mishapDesc: '没拿捏好分寸让行商起疑，对方收拾铁皮箱匆匆离开',
        greatReward: { resources: { food: 3, scrap: 2 }, morale: 4 },
        successReward: { resources: { food: 1 }, morale: 2 },
        riskWound: '',
        bubbleCallout: '西口来行商了，我去聊聊！',
    },
    cellar_crack: {
        primaryTraits: ['brave', 'handy'],
        secondaryTraits: ['dutiful'],
        abilities: ['dex', 'str', 'int'],
        dc: 14,
        actionDesc: '打着手电靠近砖窖塌开的暗格，拿撬棍细心排查机关与铁盒',
        greatDesc: '稳妥加固了松动砖墙并无损撬开锈蚀铁盒，清点出藏在里面的旧日零件与急救药',
        successDesc: '小心掏出了暗格里的铁盒，回收了一批还能用的废铁件',
        partialDesc: '刚把铁盒拖出来残砖就滑落了不少，只抢出一点零碎废铁',
        mishapDesc: '撬盒时震塌了半块松砖，手背被碎铁皮划出一道口子',
        greatReward: { resources: { scrap: 3, medicine: 1 }, morale: 4 },
        successReward: { resources: { scrap: 2 }, morale: 2 },
        riskWound: '暗格划伤',
        bubbleCallout: '砖窖暗格塌开了，我来看看！',
    },
    ammo_crate: {
        primaryTraits: ['handy', 'brave'],
        secondaryTraits: ['dutiful'],
        abilities: ['dex', 'str', 'int'],
        dc: 13,
        actionDesc: '带上撬棍与湿布小心靠近沟渠里的锈蚀铁箱，先排查引信受潮隐患再逐扣拆封',
        greatDesc: '稳妥排除锈死卡扣隐患，清点出完好火工品零件与紧固件并悉数入库',
        successDesc: '顺利撬开铁箱抢救出一批还能用的废铁件与工具',
        partialDesc: '箱扣脆裂撒落了些碎渣，只抢收出几件勉强可用的零件',
        mishapDesc: '锈铁边角突然弹开划伤了指节，折腾半天没能保住里面受潮的物件',
        greatReward: { resources: { scrap: 4 }, morale: 3 },
        successReward: { resources: { scrap: 2 }, morale: 1 },
        riskWound: '锈铁划伤',
        bubbleCallout: '沟里有个军绿铁箱，我去拆拆看！',
    },
    ai_director_anomaly: {
        primaryTraits: ['handy', 'sociable', 'dutiful'],
        secondaryTraits: ['brave', 'compassionate'],
        abilities: ['wis', 'int', 'cha'],
        dc: 13,
        actionDesc: '趁营长抽不开身，主动上前稳妥排查现场动静并按据点规矩妥善周旋',
        greatDesc: '沉着拆解了眼前的意外局面，既保住营地脸面又顺手攒下一点紧缺补给',
        successDesc: '把眼前这桩意外稳稳压了下来，没有给据点留下后患',
        partialDesc: '先按权宜之计把现场安抚过去，留待营长回过神来再细细复盘',
        mishapDesc: '现场变故比预想棘手，勉强收住局势却耗了不少精力',
        greatReward: { resources: { scrap: 2 }, morale: 3 },
        successReward: { morale: 2 },
        riskWound: '',
        bubbleCallout: '那边出动静了，我先去搭把手！',
    },
    ai_director_urgent: {
        primaryTraits: ['brave', 'dutiful'],
        secondaryTraits: ['handy'],
        abilities: ['str', 'con', 'wis'],
        dc: 14,
        actionDesc: '眼看营地突发急况，抓起家伙立刻顶到前面先护住设施与物资',
        greatDesc: '果断处置化险为夷，保住了营地物资还顺手加固了受损处',
        successDesc: '顶着压力稳住局面，把营地损失压到了最低',
        partialDesc: '勉强挡住了第一波险情，但还是略微折损了一点精力',
        mishapDesc: '仓促迎上急况受了点擦碰，好在没酿成更大祸患',
        greatReward: { morale: 4 },
        successReward: { morale: 2 },
        riskWound: '抢险擦伤',
        bubbleCallout: '情况紧急，我先顶上！',
    },
    npc_visit: {
        primaryTraits: ['sociable', 'compassionate'],
        secondaryTraits: ['dutiful'],
        abilities: ['cha', 'wis'],
        dc: 12,
        actionDesc: '看出同伴久等营长有些落寞，便主动凑过去端杯热水陪着聊了会儿',
        greatDesc: '一番贴心开解不仅冲淡了失落感，还把营地里的气氛烘得暖和起来',
        successDesc: '陪着聊了一阵日常琐事，总算安抚住了对方起伏的情绪',
        partialDesc: '简短寒暄了几句替营长打圆场，对方虽仍有些遗憾但情绪缓和了不少',
        mishapDesc: '劝慰的话没说到点子上，对方只勉强笑笑便各自散开了',
        greatReward: { morale: 3, npcFavorRestore: 3 },
        successReward: { morale: 2, npcFavorRestore: 1 },
        riskWound: '',
        bubbleCallout: '营长不在，我陪你坐会儿吧！',
    },
});

function hashFnv1a(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function createPrng(seedText) {
    let a = hashFnv1a(seedText) || 0x9e3779b9;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function getActiveExpeditionMemberSet(state) {
    const out = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp && exp.status === 'active') {
            for (const id of exp.squad || []) out.add(id);
        }
    }
    return out;
}

// 1. 确定性推导幸存者的自主行为特质画像（可直接用于 UI 展示与算法评分）
export function deriveNpcBehaviorProfile(survivor, state = null) {
    if (!survivor) return null;
    const ab = survivor.abilities || deriveDefaultAbilities(survivor.id, state?.startConfig?.seed || 'default');
    const roleText = `${survivor.roleTitle || ''} ${survivor.occupation || ''} ${survivor.trait || ''} ${survivor.bio || ''}`;
    const favor = Number(survivor.dims?.好感) || 0;
    const trust = Number(survivor.dims?.信任) || 0;
    const wounds = Array.isArray(survivor.wounds) ? survivor.wounds.length : 0;

    // 计算各行为特质的亲和分
    const scores = {
        dutiful: (Number(ab.wis) || 10) * 1.1 + (favor >= 10 ? 8 : 0) + (trust >= 10 ? 6 : 0),
        brave: (Number(ab.str) || 10) * 1.2 + (Number(ab.con) || 10) * 0.7,
        handy: (Number(ab.int) || 10) * 1.0 + (Number(ab.dex) || 10) * 1.0,
        compassionate: (Number(ab.wis) || 10) * 1.2 + (Number(ab.cha) || 10) * 0.6,
        sociable: (Number(ab.cha) || 10) * 1.4 + (favor >= 5 ? 4 : 0),
        cautious: Math.max(0, 22 - (Number(ab.con) || 10)) + (favor < 0 ? 18 : 0),
    };

    // 显式特质或职业关键词强加权
    if (/木工|工匠|维修|修理|机械|电工|工程|农|拾荒|技师|巧手/.test(roleText)) scores.handy += 18;
    if (/医|护|药|诊|急救|治疗|仁心|善良/.test(roleText)) scores.compassionate += 20;
    if (/工兵|军人|兵|警|保镖|护卫|猎|斥候|勇|悍|胆大|果断/.test(roleText)) scores.brave += 18;
    if (/商|贩|谈|交际|厨|管|健谈|开朗|热络/.test(roleText)) scores.sociable += 16;
    if (/负责|热心|可靠|老实|稳重|营长|队长|老/.test(roleText)) scores.dutiful += 14;
    if (/胆小|多疑|谨慎|孤僻|冷漠|自私|防备/.test(roleText)) scores.cautious += 22;

    // 确定性微扰避免同分死锁
    const h = hashFnv1a(`trait|${survivor.id}|${survivor.name || ''}`);
    const traitKeys = Object.keys(scores);
    traitKeys.forEach((k, idx) => {
        scores[k] += ((h >> (idx * 3)) & 3) * 0.4;
    });

    const ranked = traitKeys
        .map((id) => ({ id, label: NPC_TRAIT_DEFS[id].label, score: Math.round(scores[id] * 10) / 10 }))
        .sort((a, b) => b.score - a.score);

    // 若明显偏向谨慎自保（如负好感、重伤或明确胆小/多疑关键词），保留 cautious 在首位；否则取前 2 项主导特质
    const selected = [];
    if (scores.cautious >= 32 || (favor <= -10 && wounds > 0)) {
        selected.push(ranked.find((r) => r.id === 'cautious'));
        const nextPositive = ranked.find((r) => r.id !== 'cautious');
        if (nextPositive) selected.push(nextPositive);
    } else {
        for (const item of ranked) {
            if (item.id === 'cautious' && item.score < 28) continue;
            selected.push(item);
            if (selected.length >= 2) break;
        }
    }

    const traits = selected.filter(Boolean);
    const isBusy = Boolean(state?.camp?.assignments?.[survivor.id]);
    const isCautious = traits.some((t) => t.id === 'cautious');

    return {
        survivorId: survivor.id,
        name: survivor.name || survivor.id,
        roleTitle: survivor.roleTitle || '营地成员',
        traits,
        traitIds: traits.map((t) => t.id),
        traitLabels: traits.map((t) => t.label),
        abilities: ab,
        favor,
        trust,
        wounds,
        isBusy,
        isCautious,
    };
}

export function getEventBehaviorSpec(ev) {
    if (!ev) return EVENT_BEHAVIOR_SPECS.filter_leak;
    if (ev.code && EVENT_BEHAVIOR_SPECS[ev.code]) return EVENT_BEHAVIOR_SPECS[ev.code];
    if (ev.aiGenerated || ev.code === 'ai_director') {
        if (ev.kind === 'npc_visit') return EVENT_BEHAVIOR_SPECS.npc_visit;
        if (ev.kind === 'urgent') return EVENT_BEHAVIOR_SPECS.ai_director_urgent;
        return EVENT_BEHAVIOR_SPECS.ai_director_anomaly;
    }
    if (ev.kind === 'npc_visit') return EVENT_BEHAVIOR_SPECS.npc_visit;
    if (ev.kind === 'anomaly') return EVENT_BEHAVIOR_SPECS.ai_director_anomaly;
    return EVENT_BEHAVIOR_SPECS.ai_director_urgent;
}

// 2. 完整自主决策 + 能力检定算法：计算每位留守 NPC 的出手意愿、筛选主处理人/协作者、掷定四档结果
export function evaluateAutonomousEventHandling(state, ev, {
    sessionId = 'default',
    triggerReason = 'unhandled', // 'lead-away' | 'unhandled'
    getAbilityScore = null,
} = {}) {
    if (!state || !ev) return { intervened: false, reason: 'invalid-input', candidates: [] };
    const spec = getEventBehaviorSpec(ev);
    const outIds = getActiveExpeditionMemberSet(state);
    const campMorale = readMorale(state.camp?.morale);
    const rand = createPrng(`npc-autonomy|${sessionId}|${ev.id}|${state.clock?.day || 1}|${triggerReason}`);
    const isDeadMember = (s) => !s || s.status === 'dead' || (Number(s.injury) || 0) >= 100;

    if (ev.kind === 'npc_visit' && ev.npcId && isDeadMember(state.survivors?.byId?.[ev.npcId])) {
        return {
            intervened: false,
            reason: 'event-npc-dead',
            reasonText: '相关同伴已阵亡，事件自动终止。',
            candidates: [],
        };
    }

    const eligible = Object.values(state.survivors?.byId || {}).filter((s) => (
        s
        && !isDeadMember(s)
        && s.id !== 'lead'
        && !outIds.has(s.id)
        && s.id !== ev.npcId
        && (
            s.status === 'member'
            || (s.status === 'wild' && (Number(s.dims?.好感) || 0) >= 10 && ev.kind !== 'npc_visit')
        )
    ));

    if (!eligible.length) {
        return {
            intervened: false,
            reason: 'no-eligible-npc',
            reasonText: '当时据点内没有可抽身处置的留守成员。',
            candidates: [],
        };
    }

    const baseByKind = ev.kind === 'urgent' ? 40 : (ev.kind === 'anomaly' ? 30 : 24);
    const leadAwayBonus = triggerReason === 'lead-away' && ev.kind === 'urgent' ? 8 : 0;
    const threshold = triggerReason === 'lead-away' && ev.kind === 'urgent' ? 44 : 48;

    const scored = eligible.map((surv) => {
        const profile = deriveNpcBehaviorProfile(surv, state);
        const isWildGuest = surv.status === 'wild';
        let willingness = baseByKind + leadAwayBonus;
        const matchedTraits = [];
        let hasPrimaryMatch = false;

        for (const t of profile.traits) {
            if (spec.primaryTraits.includes(t.id)) {
                willingness += 24;
                matchedTraits.push(t.label);
                hasPrimaryMatch = true;
            } else if (spec.secondaryTraits.includes(t.id)) {
                willingness += 12;
                matchedTraits.push(t.label);
            }
        }
        // 暂居访客（如苏禾）平时不越界插手营地常规琐事，仅在事件正中其核心特质（如仁心医者遇伤员求救）时主动援手
        if (isWildGuest) {
            willingness += hasPrimaryMatch ? -10 : -30;
        }
        if (profile.isCautious) {
            willingness -= ev.kind === 'urgent' ? 18 : 26;
        }
        if (profile.favor >= 20) willingness += 12;
        else if (profile.favor >= 0) willingness += 4;
        else willingness -= 18;

        if (campMorale >= 60) willingness += 6;
        else if (campMorale < 30) willingness -= 12;

        willingness -= Math.min(20, profile.wounds * 8);
        if (profile.isBusy) willingness -= 6;

        // 确定性波动 [-3, +3]
        willingness += Math.round((rand() - 0.5) * 6);
        willingness = Math.max(0, Math.min(100, Math.round(willingness)));

        return {
            survivor: surv,
            profile,
            willingness,
            matchedTraits,
        };
    });

    scored.sort((a, b) => b.willingness - a.willingness || String(a.survivor.id).localeCompare(String(b.survivor.id)));
    const primary = scored[0];

    if (!primary || primary.willingness < threshold) {
        return {
            intervened: false,
            reason: 'willingness-below-threshold',
            reasonText: `留守成员（${scored.map((c) => `${c.profile.name}[${c.profile.traitLabels.join('/')}]`).join('、')}）因特质谨慎、负伤或无暇分身，未能主动上前处置。`,
            candidates: scored.map((c) => ({
                id: c.survivor.id,
                name: c.profile.name,
                traits: c.profile.traitLabels,
                willingness: c.willingness,
            })),
        };
    }

    const helper = scored.length > 1 && scored[1].willingness >= Math.max(threshold + 8, 56) ? scored[1] : null;

    // 能力检定：取事件要求主属性均值 + 特质协同 + 协作者加成 - 伤势减值 + 确定性 d20 掷骰
    const readAbility = (surv, key) => {
        const external = typeof getAbilityScore === 'function' ? getAbilityScore(surv.id, key) : null;
        if (Number.isFinite(Number(external)) && Number(external) > 0) return Number(external);
        return Number(surv.abilities?.[key]) || 10;
    };
    const abAvg = spec.abilities.reduce((sum, k) => sum + readAbility(primary.survivor, k), 0) / Math.max(1, spec.abilities.length);
    const abilityMod = Math.round((abAvg - 10) * 0.7);
    const traitBonus = primary.matchedTraits.length >= 2 ? 4 : (primary.matchedTraits.length === 1 ? 2 : 0);
    const helperBonus = helper ? 3 : 0;
    const woundPenalty = primary.profile.wounds * 2;
    const d20 = 1 + Math.floor(rand() * 20);
    const checkTotal = d20 + abilityMod + traitBonus + helperBonus - woundPenalty;
    const margin = checkTotal - spec.dc;

    let tier = 'success';
    let outcomeLabel = '稳妥处置';
    if (margin >= 5) {
        tier = 'great_success';
        outcomeLabel = '出色化解';
    } else if (margin >= 0) {
        tier = 'success';
        outcomeLabel = '稳妥处置';
    } else if (margin >= -4) {
        tier = 'partial';
        outcomeLabel = '勉强稳住';
    } else {
        tier = 'mishap';
        outcomeLabel = '处置失手';
    }

    // 计算资源、士气、好感、伤势变动
    const resourceDeltas = {};
    let moraleDelta = 0;
    let actorFavorDelta = 0;
    let targetNpcFavorDelta = 0;
    let woundLabel = '';

    const ignorePen = ev.onIgnore || {};
    if (tier === 'great_success') {
        Object.assign(resourceDeltas, spec.greatReward?.resources || {});
        moraleDelta = Number(spec.greatReward?.morale) || 4;
        actorFavorDelta = 4;
        targetNpcFavorDelta = Number(spec.greatReward?.npcFavorRestore) || 0;
    } else if (tier === 'success') {
        Object.assign(resourceDeltas, spec.successReward?.resources || {});
        moraleDelta = Number(spec.successReward?.morale) || 2;
        actorFavorDelta = 2;
        targetNpcFavorDelta = Number(spec.successReward?.npcFavorRestore) || 0;
    } else if (tier === 'partial') {
        // 减轻一半损失
        for (const [k, v] of Object.entries(ignorePen.resources || {})) {
            const half = Math.ceil(Number(v) * 0.5);
            if (half !== 0) resourceDeltas[k] = half;
        }
        moraleDelta = Math.ceil((Number(ignorePen.morale) || 0) * 0.35);
        actorFavorDelta = 1;
        if (ev.npcId && Number(ignorePen.favorDelta)) {
            targetNpcFavorDelta = Math.ceil(Number(ignorePen.favorDelta) * 0.4);
        }
    } else {
        // 处置失手：承受约 75% 原惩罚 + 高风险事件可能轻伤
        for (const [k, v] of Object.entries(ignorePen.resources || {})) {
            const reduced = Math.round(Number(v) * 0.75);
            if (reduced !== 0) resourceDeltas[k] = reduced;
        }
        moraleDelta = Math.round((Number(ignorePen.morale) || -3) * 0.75);
        if (ev.npcId && Number(ignorePen.favorDelta)) {
            targetNpcFavorDelta = Math.round(Number(ignorePen.favorDelta) * 0.75);
        }
        if (spec.riskWound) {
            woundLabel = spec.riskWound;
        }
    }

    const resultDesc = tier === 'great_success'
        ? spec.greatDesc
        : (tier === 'success' ? spec.successDesc : (tier === 'partial' ? spec.partialDesc : spec.mishapDesc));

    return {
        intervened: true,
        triggerReason,
        actor: {
            id: primary.survivor.id,
            name: primary.profile.name,
            traits: primary.profile.traitLabels,
            matchedTraits: primary.matchedTraits,
            willingness: primary.willingness,
        },
        helper: helper
            ? {
                id: helper.survivor.id,
                name: helper.profile.name,
                traits: helper.profile.traitLabels,
                willingness: helper.willingness,
            }
            : null,
        tier,
        outcomeLabel,
        dc: spec.dc,
        checkRoll: d20,
        checkTotal,
        actionDesc: spec.actionDesc,
        resultDesc,
        bubbleCallout: spec.bubbleCallout,
        resourceDeltas,
        moraleDelta,
        actorFavorDelta,
        targetNpcFavorDelta,
        woundLabel,
        candidates: scored.map((c) => ({
            id: c.survivor.id,
            name: c.profile.name,
            traits: c.profile.traitLabels,
            willingness: c.willingness,
        })),
    };
}

// 3. 将自主处置结果正式落账到 state（资源、士气、好感、伤势、事件状态、结构化纪要）
export function applyAutonomousEventResolution(state, config, ev, resolution) {
    if (!state || !ev || !resolution || !resolution.intervened) return null;
    const resDefs = getResourceDefsMap(config);
    const effects = [];

    for (const [resId, delta] of Object.entries(resolution.resourceDeltas || {})) {
        const num = Number(delta);
        if (!Number.isFinite(num) || num === 0) continue;
        if (Object.prototype.hasOwnProperty.call(state.camp?.resources || {}, resId)) {
            applyResourceChange(state.camp, config, resId, num);
            effects.push(`${resDefs.get(resId)?.name || resId}${num > 0 ? '+' : ''}${num}`);
        }
    }

    if (Number.isFinite(resolution.moraleDelta) && resolution.moraleDelta !== 0 && state.camp) {
        state.camp.morale = Math.max(0, Math.min(100, Math.round((Number(state.camp.morale) || 0) + resolution.moraleDelta)));
        effects.push(`士气${resolution.moraleDelta > 0 ? '+' : ''}${resolution.moraleDelta}`);
    }

    const actorSurv = state.survivors?.byId?.[resolution.actor.id];
    if (actorSurv && actorSurv.dims && resolution.actorFavorDelta) {
        actorSurv.dims.信任 = Math.max(-100, Math.min(100, (Number(actorSurv.dims.信任) || 0) + resolution.actorFavorDelta));
        effects.push(`${actorSurv.name}信任+${resolution.actorFavorDelta}`);
    }
    if (actorSurv && resolution.woundLabel) {
        applySurvivorWounds(state, actorSurv.id, [{ id: `auto_w_${ev.id}`, label: resolution.woundLabel, severity: 'light', day: state.clock?.day || 1 }], { dead: false });
        effects.push(`${actorSurv.name}负伤(${resolution.woundLabel})`);
    }
    if (ev.npcId && resolution.targetNpcFavorDelta) {
        const targetSurv = state.survivors?.byId?.[ev.npcId];
        if (targetSurv && targetSurv.dims) {
            targetSurv.dims.好感 = Math.max(-100, Math.min(100, (Number(targetSurv.dims.好感) || 0) + resolution.targetNpcFavorDelta));
            effects.push(`${targetSurv.name}好感${resolution.targetNpcFavorDelta > 0 ? '+' : ''}${resolution.targetNpcFavorDelta}`);
        }
    }

    const day = state.clock?.day || ev.day || 1;
    const slotName = state.clock?.slotName || '白天';
    const whoText = resolution.helper
        ? `${resolution.actor.name}（${resolution.actor.traits.join('·')}）在${resolution.helper.name}协助下`
        : `${resolution.actor.name}（${resolution.actor.traits.join('·')}）`;
    const contextPrefix = resolution.triggerReason === 'lead-away' ? '营长外出探险期间，' : '见营长无暇顾及，';
    const overview = `${contextPrefix}${whoText}主动处置了「${ev.title}」，最终【${resolution.outcomeLabel}】。`;
    const details = `${whoText}${resolution.actionDesc}（判定 ${resolution.checkTotal}/${resolution.dc}）；${resolution.resultDesc}。`;
    const impact = effects.length ? effects.join('、') : '据点平稳无损';

    ev.status = 'auto-resolved';
    ev.autoResolution = {
        actorId: resolution.actor.id,
        actorName: resolution.actor.name,
        actorTraits: resolution.actor.traits,
        helperId: resolution.helper?.id || null,
        helperName: resolution.helper?.name || '',
        tier: resolution.tier,
        outcomeLabel: resolution.outcomeLabel,
        checkTotal: resolution.checkTotal,
        dc: resolution.dc,
        triggerReason: resolution.triggerReason,
        effects,
        overview,
        details,
        impact,
        day,
        slotName,
    };

    const briefLine = `[同伴自主处置] ${overview}${effects.length ? `（${impact}）` : ''}`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    state.pendingBriefLines.push(briefLine);

    const deadNames = new Set(
        Object.values(state.survivors?.byId || {})
            .filter((s) => s && (s.status === 'dead' || (Number(s.injury) || 0) >= 100))
            .map((s) => String(s.name || '').trim())
            .filter(Boolean),
    );
    const isAliveParticipant = (id, name) => {
        if (!name) return false;
        if (id && state.survivors?.byId?.[id]) {
            const s = state.survivors.byId[id];
            if (s.status === 'dead' || (Number(s.injury) || 0) >= 100) return false;
        }
        return !deadNames.has(String(name).trim());
    };
    const participants = [
        isAliveParticipant(resolution.actor?.id, resolution.actor?.name) ? resolution.actor.name : '',
        isAliveParticipant(resolution.helper?.id, resolution.helper?.name) ? resolution.helper.name : '',
        isAliveParticipant(ev.npcId, ev.npcName) ? ev.npcName : '',
    ].filter(Boolean);
    const chronicle = appendChronicleEntry(state, {
        id: `chr_ev_auto_${ev.id}`,
        kind: 'event',
        day,
        slotName,
        title: `第${day}天·${resolution.actor.name}自主处置「${ev.badgeLabel || ev.title}」`,
        overview,
        details,
        impact,
        summary: `【第${day}天 ${slotName}｜同伴自主处置】${overview}${details}结果变动：${impact}。`,
        participants,
        location: state.camp?.name || '据点',
        outcome: resolution.tier,
        tags: ['自主处置', resolution.outcomeLabel, ...(resolution.actor.matchedTraits.length ? resolution.actor.matchedTraits : resolution.actor.traits.slice(0, 1))],
        source: 'npc-autonomy',
    });

    return { ev, resolution: ev.autoResolution, effects, briefLine, chronicle };
}
