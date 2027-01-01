// 营地每日概率特殊事件纯函数引擎（地图特殊气泡 + 零等待多选决策卡 / IGS 亲赴剧情 + 忽略变动后果）：
// - Phase 5 升级：18 个废土事件模板，每个事件都内置 2~3 个零等待战术/道德抉择（event-resolve）+「进入剧情亲自处理」；
// - 同伴日常闲聊气泡（npc_visit）忽略/跳过零惩罚，杜绝逼玩家反复等副模型；
// - 严禁导入 visual / host / core。

import { SURVIVAL_FAVOR_LEVELS } from './format-input-prompt.js';
import { applyResourceChange, getResourceDefsMap } from './camp-engine.js';
import { assignPersonalQuest, evaluateRecruitPersuasionCheck, resolveCampResourceId } from './survivor-engine.js';
import { spawnWastelandVisitor } from './expedition-planner.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { activeSquadIds, isDetained, isProtagonistAway, registerCampRecruits } from './camp-intrigue-engine.js';
import { applyAutonomousEventResolution, evaluateAutonomousEventHandling } from './camp-npc-autonomy.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { createSeededRng } from './seeded-rng.js';
import { SETTLEMENT_IDS, WASTELAND_SETTLEMENTS } from './faction-diplomacy-engine.js';
import { eventCheckId, eventVisitorId } from './turn-journal/ops-schema.js';
import { resolveStoryBlueprintOffer } from './story-blueprints.js';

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

export const DEFAULT_EVENT_COOLDOWN_DAYS = 6;

export function createInitialEventsState() {
    return {
        byId: {},
        spawnedDays: [],
        triggeredHistory: {},
        onceTriggeredIds: [],
        ops: [],
    };
}

export function ensureEventsHistoryState(state) {
    if (!state.events) state.events = createInitialEventsState();
    if (!state.events.triggeredHistory || typeof state.events.triggeredHistory !== 'object') {
        state.events.triggeredHistory = {};
    }
    if (!Array.isArray(state.events.onceTriggeredIds)) {
        state.events.onceTriggeredIds = Array.isArray(state.events.uniqueTriggeredIds)
            ? state.events.uniqueTriggeredIds.slice()
            : [];
    }
    return state.events;
}

export function buildEventDedupeKeys(spec = {}) {
    const keys = [];
    const code = String(spec.code || spec.templateId || '').trim();
    const kind = String(spec.kind || '').trim();
    const npcKey = String(spec.npcId || spec.npcName || '').trim();
    const titleKey = String(spec.title || spec.badgeLabel || '').trim();

    if (code && code !== 'ai_director') {
        keys.push(`tpl:${code}`);
        if (npcKey) keys.push(`tpl:${code}:${npcKey}`);
    }
    if (kind === 'npc_visit' && npcKey) {
        keys.push(`npc_visit:${npcKey}`);
    }
    if ((!code || code === 'ai_director') && titleKey) {
        keys.push(`title:${titleKey}`);
    }
    return Array.from(new Set(keys));
}

export function checkEventCooldown(state, spec = {}, targetDay = 1) {
    const events = ensureEventsHistoryState(state);
    const day = Math.max(1, Number(targetDay) || 1);
    const onceId = String(spec.onceId || spec.uniqueId || spec.code || spec.templateId || spec.eventId || spec.title || '').trim();
    if (spec.onceOnly === true && onceId && events.onceTriggeredIds.includes(onceId)) {
        return { blocked: true, reason: 'event-once-only', onceId };
    }
    const rawCd = Number(spec.cooldownDays);
    const cooldownDays = Number.isFinite(rawCd) && rawCd >= 0 ? rawCd : DEFAULT_EVENT_COOLDOWN_DAYS;
    if (cooldownDays > 0) {
        for (const key of buildEventDedupeKeys(spec)) {
            const lastDay = Number(events.triggeredHistory[key]);
            if (Number.isFinite(lastDay) && (day - lastDay) < cooldownDays) {
                return { blocked: true, reason: 'event-cooldown', key, lastDay, cooldownDays };
            }
        }
    }
    return { blocked: false, reason: null };
}

export function recordEventTriggeredHistory(state, record = {}, targetDay = 1) {
    const events = ensureEventsHistoryState(state);
    const day = Math.max(1, Number(targetDay) || Number(record.day) || 1);
    for (const key of buildEventDedupeKeys(record)) {
        events.triggeredHistory[key] = day;
    }
    if (record.onceOnly === true) {
        const onceId = String(record.onceId || record.uniqueId || record.code || record.templateId || record.id || record.title || '').trim();
        if (onceId && !events.onceTriggeredIds.includes(onceId)) {
            events.onceTriggeredIds.push(onceId);
        }
    }
}

const URGENT_TEMPLATES = Object.freeze([
    {
        code: 'filter_leak',
        badgeLabel: '滤芯渗漏',
        title: '储水桶接口突发渗漏',
        summary: '营地储水装置接头松动漏水，急需检查修补。',
        anchorType: 'lot',
        anchorId: 'lot-1b',
        xPct: 50,
        yPct: 64,
        onIgnore: { resources: { water: -3 }, morale: -4, note: '渗漏未及时处理，损失 3 份净水，营地士气下降。' },
        choices: [
            {
                id: 'weld_patch',
                label: '耗废铁焊接加固',
                desc: '废铁 -2 → 保住水源，净水 +2、士气 +2',
                outcomeText: '你用废铁皮压住裂口、焊死接口，渗水当场止住，还顺手接回了桶底积存的清流，众人悬着的心落了地。',
                cost: { scrap: 2 },
                effects: { resources: { water: 2 }, morale: 2 },
            },
            {
                id: 'quick_tie',
                label: '布条紧急绑扎',
                desc: '零消耗 → 勉强止漏，损失净水 -1',
                outcomeText: '湿布缠紧接口勉强压住了水线，虽白白淌走了一小桶净水，好歹没让整座储水桶报废。',
                effects: { resources: { water: -1 } },
            },
        ],
    },
    {
        code: 'perimeter_noise',
        badgeLabel: '围墙异响',
        title: '营地外围传来可疑脚步声',
        summary: '北侧废墟阴影里有不明动静，疑似踩点或野兽摸近。',
        anchorType: 'lot',
        anchorId: 'lot-1d',
        xPct: 50,
        yPct: 22,
        onIgnore: { resources: { wood: -2, scrap: -2 }, morale: -5, note: '放任外围异响不管，夜里被摸走部分建材，众人不安。' },
        choices: [
            {
                id: 'warning_flare',
                label: '布设绊雷驱逐',
                desc: '废铁 -1 → 士气 +3、下次袭击威胁 -3',
                outcomeText: '铁丝绊响警铃在墙外骤然炸开，几道黑影狼狈窜入碎砖深处，营地防线威慑立竿见影。',
                cost: { scrap: 1 },
                effects: { morale: 3, raidWeaken: 3 },
            },
            {
                id: 'silent_watch',
                label: '静默暗哨追踪动向',
                desc: '感知判定 → 摸清外围异动并挖出逼近线索，下次袭击威胁 -2',
                outcomeText: '你屏息伏在墙影里盯清了外围黑影的往返路线，不仅摸准了来路，还提前敲定了一处反制伏击位。',
                effects: { morale: 1, raidWeaken: 2 },
                check: {
                    tags: ['recon'],
                    stat: 'wis',
                    dc: 12,
                    grantsThreatClue: true,
                    clueText: '伏在墙影中听清了外围异动来路，顺藤摸瓜拼出一条逼近危机的关键线索。',
                    failOutcomeText: '夜风灌耳、废墟影子晃成一片，蹲了半晌只见黑影缩回暗处，没能辨明来者底细。',
                    failEffects: { morale: -1 },
                },
            },
        ],
    },
    {
        code: 'injured_knocker',
        badgeLabel: '伤员求救',
        title: '南门外有负伤流民叩门求救',
        summary: '一名满身尘土的陌路人跌在南路口喊救命，身份不明。',
        anchorType: 'coord',
        anchorId: 'south-gate',
        xPct: 45,
        yPct: 79,
        onIgnore: { morale: -4, note: '无人理会门外求救声，次日人已消失，营地气氛沉闷。' },
        choices: [
            {
                id: 'rescue_in',
                label: '耗药救治并留宿外围',
                desc: '药品 -1 → 士气 +4，接纳 1 名在野访客（高好感可招募）',
                outcomeText: '清创包扎后，伤员总算缓过一口气，感激地留在外围棚下休养，营地众人的心气也暖了起来。',
                cost: { medicine: 1 },
                effects: { morale: 4, spawnVisitor: { initialFavor: 18, sourceNote: '南门救治伤员' } },
            },
            {
                id: 'give_food',
                label: '递上口粮指明安全路',
                desc: '口粮 -2 → 士气 +2、废铁 +2（对方以零件致谢）',
                outcomeText: '你从门缝递出两份干粮并指了条避风路，对方留下包里的两块好零件致谢，拖着伤腿消失在路尽头。',
                cost: { food: 2 },
                effects: { resources: { scrap: 2 }, morale: 2 },
            },
            {
                id: 'turn_away',
                label: '紧闭栅门戒备驱离',
                desc: '零消耗 → 规避隐患，士气 -2',
                outcomeText: '栅门背后的枪栓声逼退了门外哀求，营地虽避开了潜在风险，但院里一整晚都格外沉闷。',
                effects: { morale: -2 },
            },
        ],
    },
    {
        code: 'hearth_spark',
        badgeLabel: '柴堆冒烟',
        title: '工棚旁的干柴堆窜起火星',
        summary: '风向突变把火星卷向建材堆，需要立刻上前扑救。',
        anchorType: 'lot',
        anchorId: 'lot-1a',
        xPct: 74,
        yPct: 42,
        onIgnore: { resources: { wood: -4 }, morale: -4, note: '火星引燃了边缘柴垛，白白烧毁 4 根木材。' },
        choices: [
            {
                id: 'douse_water',
                label: '提水彻底浇灭',
                desc: '净水 -2 → 保住全部木材，士气 +2',
                outcomeText: '两桶冷水当头泼下，浓烟嘶嘶散尽，整垛干柴毫发无损，大伙见火情秒控都松了口气。',
                cost: { water: 2 },
                effects: { morale: 2 },
            },
            {
                id: 'pull_logs',
                label: '抢搬外层干柴隔离',
                desc: '零消耗 → 烧损木材 -2，士气 +1',
                outcomeText: '你带人踩着火星抢扒出防火隔离带，虽烧毁了两根边缘木料，总算没让火势波及工棚。',
                effects: { resources: { wood: -2 }, morale: 1 },
            },
        ],
    },
    {
        code: 'raider_scout_extort',
        badgeLabel: '探子勒索',
        title: '铁锈帮斥候在闸口叫嚣索粮',
        summary: '两名铁锈帮探子堵在铁丝网外敲打铁桶，声称交粮就能“少吃苦头”。',
        anchorType: 'coord',
        anchorId: 'north-gate',
        xPct: 58,
        yPct: 24,
        onIgnore: { resources: { food: -2 }, morale: -5, note: '探子临走前破坏了外围铁网并带走警戒哨的干粮。' },
        choices: [
            {
                id: 'drive_out',
                label: '亮枪强硬驱离并缴械',
                desc: '零消耗 → 废铁 +3、士气 +4（震慑铁锈帮）',
                outcomeText: '枪口抵上铁丝网的刹那，两名斥候顿时泄了气，丢下敲打的铁桶与撬棍抱头鼠窜，营地士气大振。',
                effects: { resources: { scrap: 3 }, morale: 4 },
            },
            {
                id: 'bribe_intel',
                label: '周旋套取外围风声',
                desc: '口粮 -3 · 魅力判定 → 摸清进攻路线并套出逼近危机线索',
                outcomeText: '你扔出几袋干粮稳住对方，几句软硬兼施便套出了铁锈帮近期的踩点路线与外围异动。',
                cost: { food: 3 },
                effects: { raidWeaken: 5, morale: 1 },
                check: {
                    tags: ['social'],
                    stat: 'cha',
                    dc: 12,
                    grantsThreatClue: true,
                    clueText: '几句软硬兼施的话把探子绕得漏了口风，说出了荒原近期异动的要害风声。',
                    failOutcomeText: '探子拎着干粮嬉皮笑脸胡扯了几句空话便溜之大吉，什么实底都没套着。',
                    failEffects: { morale: -2 },
                },
            },
        ],
    },
    {
        code: 'water_taint',
        badgeLabel: '水源浑浊',
        title: '蓄水池底部泛起灰渣异味',
        summary: '酸雨尘灰顺着铁皮檐渗进蓄水桶，直接饮用恐引发腹泻。',
        anchorType: 'lot',
        anchorId: 'lot-1b',
        xPct: 48,
        yPct: 62,
        onIgnore: { resources: { water: -4 }, morale: -4, note: '未及时过滤导致一桶存水报废。' },
        choices: [
            {
                id: 'med_purify',
                label: '投放净水消毒片',
                desc: '药品 -1 → 净水 +5、士气 +3',
                outcomeText: '药片化开后灰渣迅速沉底，整池蓄水重新变得清冽甘甜，大伙终于能放心大口喝水了。',
                cost: { medicine: 1 },
                effects: { resources: { water: 5 }, morale: 3 },
            },
            {
                id: 'boil_wood',
                label: '生火煮沸沉淀过滤',
                desc: '木材 -3 → 净水 +3、士气 +1',
                outcomeText: '大锅连轴烧开再过两层纱布，费了不少柴火，好歹抢救出几大桶可以安全饮用的净水。',
                cost: { wood: 3 },
                effects: { resources: { water: 3 }, morale: 1 },
            },
        ],
    },
    {
        code: 'storm_shoring',
        badgeLabel: '暴雨抢修',
        title: '雷暴逼近·外围掩体需紧急加固',
        summary: '狂风掀松了外围木桩，若趁风头抢修不仅能稳固防线，还能顺手焊出一批铁蒺藜。',
        anchorType: 'lot',
        anchorId: 'lot-1d',
        xPct: 52,
        yPct: 26,
        onIgnore: { resources: { wood: -3 }, morale: -3, note: '暴雨冲垮了一段挡风木栅，损耗 3 根木材。' },
        choices: [
            {
                id: 'weld_caltrops',
                label: '钢筋抢修并焊制铁蒺藜',
                desc: '木材 -3、废铁 -2 → 士气 +4，获「铁蒺藜阵×1」入战术包',
                outcomeText: '暴雨落定前，外围斜撑全部打牢，余下的钢筋还被焊成了一整袋锋利的铁蒺藜收进战备包。',
                cost: { wood: 3, scrap: 2 },
                effects: { morale: 4, craftItem: 'caltrops' },
            },
            {
                id: 'tarp_cover',
                label: '拉帆布简易防雨',
                desc: '木材 -1 → 平安度过暴雨',
                outcomeText: '防雨帆布扯紧压上压石，呼啸的雷雨掠过棚顶，营地有惊无险地扛过了这一夜。',
                cost: { wood: 1 },
                effects: { morale: 1 },
            },
        ],
    },
    {
        code: 'refugee_shelter',
        badgeLabel: '风沙避难',
        title: '沙尘暴前夕有流浪拾荒者求借宿',
        summary: '黄沙遮天蔽日，一名熟悉周边废墟的独行旅人在路口高声请求进棚避风。',
        anchorType: 'coord',
        anchorId: 'east-gate',
        xPct: 76,
        yPct: 56,
        onIgnore: { morale: -2, note: '独行旅人顶着风沙独自离开，营地众人心有不忍。' },
        choices: [
            {
                id: 'host_traveler',
                label: '腾出角落并提供水粮',
                desc: '口粮 -2、净水 -2 → 士气 +4，结识 1 名可招募新访客',
                outcomeText: '旅人捧着热粥在棚角避过沙暴，对据点的规矩与热忱赞不绝口，愿意暂时留在外围帮手。',
                cost: { food: 2, water: 2 },
                effects: { morale: 4, spawnVisitor: { initialFavor: 16, sourceNote: '风沙夜收留旅人' } },
            },
            {
                id: 'trade_shelter',
                label: '以避风换取废墟废料',
                desc: '净水 -1 → 废铁 +4、木材 +3',
                outcomeText: '一笔干脆利落的避风交易：对方喝完一壶净水，风停后照约留下了背篓里的废铁与好木料。',
                cost: { water: 1 },
                effects: { resources: { scrap: 4, wood: 3 }, morale: 1 },
            },
        ],
    },
]);

const NPC_VISIT_TEMPLATES = Object.freeze([
    {
        code: 'npc_hangout',
        badgeSuffix: '找你聊聊',
        titleTpl: '{npc}端着热茶找你歇脚',
        summaryTpl: '{npc}难得偷闲，在火塘边朝你招手想一起坐会儿闲聊。',
        // Phase 5：日常气泡跳过零惩罚！
        onIgnore: { favorDelta: 0, morale: 0, noteTpl: '{npc}见你正忙于营地调度，笑着摆摆手改日再聊。' },
        choices: [
            {
                id: 'tea_break',
                label: '坐下喝口热茶聊聊',
                desc: '零消耗 → 对方好感 +4、营地士气 +2',
                outcomeText: '火塘火星噼啪作响，你们捧着热茶聊起灾变前的旧日见闻，紧绷的神经舒缓了不少。',
                effects: { favorDelta: 4, morale: 2 },
            },
            {
                id: 'share_ration',
                label: '顺手分份加餐干粮',
                desc: '口粮 -1 → 对方好感 +7、营地士气 +3',
                outcomeText: '你把烤热的一份干粮掰成两半递过去，对方眉眼舒展开来，话匣子一下打开，彼此更显亲近。',
                cost: { food: 1 },
                effects: { favorDelta: 7, morale: 3 },
            },
        ],
    },
    {
        code: 'npc_find',
        badgeSuffix: '有新发现',
        titleTpl: '{npc}拉你去看刚翻出的旧物件',
        summaryTpl: '{npc}在废墟砖缝里摸出样稀罕东西，兴冲冲想先拿给你瞧瞧。',
        onIgnore: { favorDelta: 0, morale: 0, noteTpl: '{npc}把翻出的零件顺手放进了公用工具箱。' },
        choices: [
            {
                id: 'salvage_parts',
                label: '一起拆解整理入库',
                desc: '零消耗 → 废铁 +3、对方好感 +4',
                outcomeText: '两人蹲在工作台前齐手拆开旧机壳，挑出几枚锃亮的金属零件归入库房，默契又添一分。',
                effects: { resources: { scrap: 3 }, favorDelta: 4 },
            },
            {
                id: 'gift_keep',
                label: '让对方留作纪念',
                desc: '零消耗 → 对方好感 +6、营地士气 +2',
                outcomeText: '对方小心地把旧物件擦净收进衣袋，笑着说在这片灰土里难得还能留住一点念想。',
                effects: { favorDelta: 6, morale: 2 },
            },
        ],
    },
    {
        code: 'npc_confide',
        badgeSuffix: '想谈心事',
        titleTpl: '{npc}神色犹豫，想私下跟你说几句话',
        summaryTpl: '{npc}站在角落张望了半天，似乎有关于营地或过往的心事。',
        onIgnore: { favorDelta: 0, morale: 0, noteTpl: '{npc}见你事务缠身，点点头先回岗位忙活了。' },
        choices: [
            {
                id: 'listen_warm',
                label: '察言观色顺藤追问',
                desc: '感知判定 → 稳住情绪、好感 +5，并听出对方察觉到的营外异常线索',
                outcomeText: '你没有急着打断，顺着话尾轻声宽慰，对方终于敞开心扉，还道出了近日巡逻时察觉的隐秘动静。',
                effects: { favorDelta: 5, morale: 3 },
                check: {
                    tags: ['social'],
                    stat: 'wis',
                    dc: 12,
                    grantsThreatClue: true,
                    clueText: '顺着对方欲言又止的细节细细追问，果然听出了外围逼近危机的蛛丝马迹。',
                    failOutcomeText: '对方只是长叹了口气，把心事又咽回肚里，只道最近风头不对，没说出具体眉目。',
                    failEffects: { favorDelta: 2, morale: 1 },
                },
            },
            {
                id: 'toast_water',
                label: '递杯净水许下承诺',
                desc: '净水 -1 → 对方好感 +8、营地士气 +3',
                outcomeText: '一杯清水落肚，你郑重许下守住据点的承诺，对方眼中阴霾尽散，对你的信任愈发笃定。',
                cost: { water: 1 },
                effects: { favorDelta: 8, morale: 3 },
            },
        ],
    },
]);

const ANOMALY_TEMPLATES = Object.freeze([
    {
        code: 'radio_signal',
        badgeLabel: '电台信号',
        title: '破旧收音机突然传出断续人声',
        summary: '电流杂音里夹着一串坐标与求救呼号，信号随时会断。',
        anchorType: 'lot',
        anchorId: 'lot-core',
        xPct: 50,
        yPct: 41,
        onIgnore: { morale: -1, note: '没来得及调频记录，电台信号彻底沉寂。' },
        choices: [
            {
                id: 'decode_raider',
                label: '精细调频破译信号',
                desc: '智力判定 → 破译杂音中的方位与警讯，挖出逼近线索',
                outcomeText: '指尖微调旋钮稳住波段，一段夹杂方位代号的告警从滋啦电流里清晰浮现，给防务赢得了宝贵先手。',
                effects: { raidWeaken: 4, morale: 2 },
                check: {
                    tags: ['recon'],
                    stat: 'int',
                    dc: 12,
                    grantsThreatClue: true,
                    clueText: '反复校准电容旋钮后，从电流爆音里截获了一段指向营地周边的清晰告警线索。',
                    failOutcomeText: '旋钮刚转过半格，老旧电容便滋啦烧断一截，电台只剩尖锐白噪，没能译出内容。',
                    failEffects: { morale: -1 },
                },
            },
            {
                id: 'broadcast_beacon',
                label: '回发营地坐标引导游民',
                desc: '净水 -1 → 吸引 1 名在野访客前来投靠（好感 15）',
                outcomeText: '短波呼号传出不久，荒原尽头便走来一名寻声而至的流浪幸存者，在外围放下行囊请求落脚。',
                cost: { water: 1 },
                effects: { morale: 2, spawnVisitor: { initialFavor: 15, sourceNote: '电台呼号引导' } },
            },
            {
                id: 'strip_radio',
                label: '拆解备用电子元件',
                desc: '零消耗 → 废铁 +4、电力 +1',
                outcomeText: '你果断拧开旧收音机外壳，拆出完好的铜线圈与蓄电电容，为工坊添了一批紧缺零件。',
                effects: { resources: { scrap: 4, power: 1 } },
            },
        ],
    },
    {
        code: 'wandering_trader',
        badgeLabel: '行商招手',
        title: '独行拾荒行商在西口停下脚步',
        summary: '一名背着铁皮箱的行商冲营地挥手，愿意以物易物或出售情报。',
        anchorType: 'coord',
        anchorId: 'west-gate',
        xPct: 24,
        yPct: 60,
        onIgnore: { morale: -1, note: '无人出面交涉，行商摇摇头转身消失在风沙里。' },
        choices: [
            {
                id: 'buy_meds',
                label: '以废铁换购野战药品',
                desc: '废铁 -4 → 药品 +2',
                outcomeText: '行商掂了掂废铁成色，爽快拆开铁皮箱递来两盒封口完好的野战抗菌药，双方两讫。',
                cost: { scrap: 4 },
                effects: { resources: { medicine: 2 } },
            },
            {
                id: 'buy_rations',
                label: '以木材换购口粮净水',
                desc: '木材 -4 → 口粮 +4、净水 +3',
                outcomeText: '整捆干木换回满满一袋压缩口粮与三壶净水，据点储粮压力顿时轻了不少。',
                cost: { wood: 4 },
                effects: { resources: { food: 4, water: 3 } },
            },
            {
                id: 'buy_intel',
                label: '老练议价套取荒原情报',
                desc: '口粮 -2 · 魅力判定 → 套出外围逼近线索，下次袭击威胁 -5',
                outcomeText: '几句行话一搭，行商见你是内行，收下口粮后低声把沿途见到的险情与匪帮落脚点全盘托出。',
                cost: { food: 2 },
                effects: { raidWeaken: 5, morale: 2 },
                check: {
                    tags: ['social'],
                    stat: 'cha',
                    dc: 12,
                    grantsThreatClue: true,
                    clueText: '行商见你懂行，压低嗓门把沿途见到的异象与动向一五一十透给了你。',
                    failOutcomeText: '行商收了口粮只含糊嘟囔了几句路况，转身背起箱子走了，没换到多少真情报。',
                    failEffects: { raidWeaken: 1 },
                },
            },
        ],
    },
    {
        code: 'cellar_crack',
        badgeLabel: '旧窖暗格',
        title: '砖窖墙脚塌开一道暗格缝隙',
        summary: '碎砖滑落后露出一截带锁铁盒，不知里面封着补给还是军火零件。',
        anchorType: 'lot',
        anchorId: 'lot-1c',
        xPct: 26,
        yPct: 42,
        onIgnore: { morale: -1, note: '夜风灌塌了残墙，暗格再次被碎石掩埋。' },
        choices: [
            {
                id: 'pry_supplies',
                label: '巧手撬锁取出整箱补给',
                desc: '敏捷判定 → 无损撬出废铁 +4、口粮 +3',
                outcomeText: '细铁丝轻挑弹子，锈锁咔哒弹开，暗格里尘封的完好罐头与厚铁件被整箱请了出来。',
                effects: { resources: { scrap: 4, food: 3 } },
                check: {
                    stat: 'dex',
                    dc: 11,
                    failOutcomeText: '撬棍一滑震落了半块碎砖，好几罐旧罐头被砸瘪漏气，只抢出一点废铁。',
                    failEffects: { resources: { scrap: 2 } },
                },
            },
            {
                id: 'salvage_grenade',
                label: '组装盒内黑火药雷管',
                desc: '废铁 -1 → 获「废土破片雷×1」入战术包',
                outcomeText: '盒内防潮纸包着干燥雷管，你顺手焊上铁壳，稳妥制出一枚废土破片雷收入战术包。',
                cost: { scrap: 1 },
                effects: { craftItem: 'frag_grenade', morale: 2 },
            },
        ],
    },
    {
        code: 'black_market_intel',
        badgeLabel: '黑市情报',
        title: '拾荒线人送来一封密信',
        summary: '旧国道茶摊的线人留下一份手绘地图，标出了铁锈帮先锋队的补给盲点。',
        anchorType: 'coord',
        anchorId: 'south-gate',
        xPct: 38,
        yPct: 74,
        onIgnore: { morale: -1, note: '线人久等不至，收起信封自行离去。' },
        choices: [
            {
                id: 'pay_map',
                label: '付酬买下完整布防图',
                desc: '口粮 -2、废铁 -2 → 下次袭击威胁 -6、士气 +3',
                outcomeText: '展开手绘布防图，对方先锋的集结点与暗哨盲区一目了然，据点防务瞬间占据先手。',
                cost: { food: 2, scrap: 2 },
                effects: { raidWeaken: 6, morale: 3 },
            },
            {
                id: 'trade_stim',
                label: '换购一支军用肾上腺素针',
                desc: '废铁 -3 → 获「肾上腺素针×1」入战术包',
                outcomeText: '线人掀开大衣内袋取出一支封存完好的军用强心针交到你手上，危急时刻足以救命。',
                cost: { scrap: 3 },
                effects: { craftItem: 'stim_shot' },
            },
        ],
    },
    {
        code: 'ammo_crate',
        badgeLabel: '锈蚀军火箱',
        title: '塌方沟渠冲出一口军绿铁箱',
        summary: '箱角虽已锈烂，内部防潮垫里仍躺着完好的火工品与紧固件。',
        anchorType: 'lot',
        anchorId: 'lot-1a',
        xPct: 70,
        yPct: 48,
        onIgnore: { morale: -1, note: '泥浆很快把铁箱重新淹没。' },
        choices: [
            {
                id: 'pack_frag',
                label: '改制废土破片雷入包',
                desc: '零消耗 → 获「废土破片雷×1」入战术包、废铁 +2',
                outcomeText: '铁箱里的火工引信仍旧干爽，你挑出最稳妥的一组改制成破片雷，连同厚箱皮一并收回。',
                effects: { craftItem: 'frag_grenade', resources: { scrap: 2 } },
            },
            {
                id: 'salvage_all',
                label: '全套拆作营地建材',
                desc: '零消耗 → 废铁 +5、木材 +3',
                outcomeText: '整口军绿箱连同衬木被利落拆解入库，沉甸甸的优质钢板和干木料让工棚收获颇丰。',
                effects: { resources: { scrap: 5, wood: 3 } },
            },
        ],
    },
    {
        code: 'drifter_tech',
        badgeLabel: '流浪技师',
        title: '背着焊枪的流浪技师路过营火',
        summary: '他打量着你的围墙与工棚，提议帮营地调校电路，或交换一批战术烟雾弹。',
        anchorType: 'coord',
        anchorId: 'west-gate',
        xPct: 28,
        yPct: 54,
        onIgnore: { morale: -1, note: '技师喝完自带的冷水便背起焊枪继续赶路。' },
        choices: [
            {
                id: 'invite_tech',
                label: '资助零件邀其暂留营地',
                desc: '废铁 -3 → 电力 +2，结识 1 名可招募新访客',
                outcomeText: '技师接过零件三两下就理顺了接线盒，蓄电效率立涨，也欣然答应在营地外围暂住几日。',
                cost: { scrap: 3 },
                effects: { resources: { power: 2 }, morale: 2, spawnVisitor: { initialFavor: 16, sourceNote: '营火结识技师', roleHint: '技师|电工' } },
            },
            {
                id: 'trade_smoke',
                label: '以口粮换取烟雾遮蔽弹',
                desc: '口粮 -2 → 获「烟雾遮蔽弹×1」入战术包',
                outcomeText: '两份口粮换来一枚沉甸甸的烟雾遮蔽弹，技师还顺口教了你拉环延时的小窍门。',
                cost: { food: 2 },
                effects: { craftItem: 'smoke_bomb' },
            },
        ],
    },
    {
        code: 'night_watch_bond',
        badgeLabel: '火塘夜话',
        title: '入夜火塘边众人围坐闲谈',
        summary: '难得风平浪静，留守的伙伴们把最后几块干柴架上火塘，聊起灾变前的旧事。',
        anchorType: 'lot',
        anchorId: 'lot-core',
        xPct: 50,
        yPct: 45,
        onIgnore: { morale: -1, note: '夜深后大家各自歇息，错过了难得的围炉夜话。' },
        choices: [
            {
                id: 'warm_broth',
                label: '煮一锅热汤犒劳全员',
                desc: '口粮 -1、净水 -1 → 全员好感 +4、营地士气 +5',
                outcomeText: '一锅热气腾腾的杂菜汤顺着火光分到每个人手里，夜风虽冷，火塘边却久违地响起了笑声。',
                cost: { food: 1, water: 1 },
                effects: { allMemberFavorDelta: 4, morale: 5 },
            },
            {
                id: 'patrol_logs',
                label: '顺路巡逻整理外围柴垛',
                desc: '零消耗 → 木材 +2、营地士气 +2',
                outcomeText: '大伙趁着火光把外围散落的旧木料归拢成垛，既添了存柴，也让巡夜防务更显踏实。',
                effects: { resources: { wood: 2 }, morale: 2 },
            },
        ],
    },
]);

export function shouldEventAutoPopup(kind) {
    return kind === 'urgent' || kind === 'crisis';
}

const EARLY_RECRUIT_TEMPLATE = Object.freeze({
    code: 'early_direct_recruit',
    onceOnly: true,
    kind: 'urgent',
    badgeLabel: '流民求助',
    title: '铁门外有逃难幸存者叩门求助',
    summary: '一名精疲力竭的流浪幸存者避开尸群逃到营地外围，恳求一顿口粮与落脚处，但神色间仍带着几分戒备。',
    anchorType: 'coord',
    anchorId: 'south-gate',
    xPct: 46,
    yPct: 78,
    onIgnore: { morale: -2, note: '门外的逃难者等了许久只得另寻去处，营地错失了一名帮手。' },
    choices: [
        {
            id: 'welcome_recruit',
            label: '开门分粮并诚意游说入营',
            desc: '口粮 -1 → 魅力/口才检定（口粮诚意 +2），通过正式入队，未过转在野访客留待再招，士气 +4',
            outcomeText: '你拉开门闩递上热汤干粮，诚恳说明据点规矩与前景，对方卸下戒心郑重拍了拍胸口，整理行囊成为营地正式一员。',
            cost: { food: 1 },
            effects: {
                morale: 4,
                persuasionRecruit: {
                    initialFavor: 24,
                    offerBonus: 2,
                    extraOffer: { food: 1 },
                    sourceNote: '早期叩门救助游说',
                },
            },
        },
        {
            id: 'welcome_shelter',
            label: '敞开营门倾诚游说收留',
            desc: '零消耗 → 魅力/口才检定，通过正式入队，未过转在野访客留待再招，士气 +2',
            outcomeText: '哪怕仓里并不宽裕，你还是敞开营门诚恳相邀。对方被你的气度打动，红着眼眶道谢并立刻加入营地值守。',
            cost: {},
            effects: {
                morale: 2,
                persuasionRecruit: {
                    initialFavor: 18,
                    offerBonus: 0,
                    sourceNote: '早期敞门游说收留',
                },
            },
        },
        {
            id: 'turn_away',
            label: '物资吃紧暂拒入营',
            desc: '零消耗 → 维持当前编制，士气 -2',
            outcomeText: '你隔着铁门委婉回绝，对方沉默片刻后转身没入废墟暮色之中。',
            cost: {},
            effects: { morale: -2 },
        },
    ],
});

const ALL_TEMPLATES_BY_CODE = Object.freeze(
    Object.fromEntries(
        [EARLY_RECRUIT_TEMPLATE, ...URGENT_TEMPLATES, ...NPC_VISIT_TEMPLATES, ...ANOMALY_TEMPLATES].map((t) => [t.code, t]),
    ),
);

export const SPECIAL_EVENT_TEMPLATE_COUNT = Object.keys(ALL_TEMPLATES_BY_CODE).length;

export function getEventChoices(ev) {
    if (!ev) return [];
    if (Array.isArray(ev.choices) && ev.choices.length) return ev.choices;
    const tpl = ALL_TEMPLATES_BY_CODE[ev.code];
    return Array.isArray(tpl?.choices) ? tpl.choices : [];
}

export function listActiveSpecialEvents(state) {
    return Object.values(state?.events?.byId || {}).filter((ev) => ev && ev.status === 'active');
}

// 仅处理成功结案的新楼层。旧日志没有结案回执，绝不根据已有纪要补造往事。
const MEMORY_DAYS = 20;
const MEMORY_LIMIT = 64;

function dispositionOf(text) {
    if (/放走|放过|放行|释放|饶命|饶过|网开一面|不杀|^放$/.test(text)) return '放';
    if (/处决|击杀|斩杀|杀死|杀掉|枪毙|灭口|^杀$/.test(text)) return '杀';
    if (/羞辱|示众|侮辱|游街|掌掴/.test(text)) return '羞辱';
    if (/收编|招降|收留|投诚|招募|正式入营/.test(text)) return '收编';
    if (/驱离|赶走|逐出|缴械|击退/.test(text)) return '驱离';
    if (/救助|救治|施救|救下|援助|赠粮/.test(text)) return '救助';
    return '';
}

function eventFaction(state, ev, visitors) {
    if (ev.visitorName) return '';
    const source = ev.factionId || ev.settlementId || visitors.find(s => s.hostileSource)?.hostileSource;
    if (SETTLEMENT_IDS.includes(source)) return source;
    if (ev.code === 'raider_scout_extort' || source === 'raider_scout_extort' || source === 'raider_ambush'
        || (ev.threatId && state.threat?.active?.id === ev.threatId && state.threat.active.archetype === 'raider_ambush')) return 'raider_ambush';
    const text = `${ev.title} ${ev.summary}`;
    if (text.includes('铁锈帮')) return 'raider_ambush';
    return SETTLEMENT_IDS.find(id => text.includes(WASTELAND_SETTLEMENTS[id].name)) || '';
}

function conflictDirection(state, factionId, disposition, failed, prior, rng) {
    const settlement = state.diplomacy?.settlements?.[factionId];
    const hostile = factionId === 'raider_ambush' || settlement?.hostile || settlement?.tier === 'hostile';
    if (!factionId || (!hostile && !['杀', '羞辱', '驱离'].includes(disposition))) return '';
    // 聚落可出借的兵力作为战力基准；流寇参考同源危机规模。只回看有界的近期冲突。
    const power = WASTELAND_SETTLEMENTS[factionId]?.troopAidDefense
        ?? (state.threat?.active?.archetype === factionId ? state.threat.active.severity : 20);
    const conflicts = prior.filter(h => h.factionId === factionId && h.direction).length
        + (state.threat?.history || []).slice(-8).filter(h => h.archetype === factionId).length
        + (state.diplomacy?.hostileEvents || []).slice(-8).filter(h => h.settlementId === factionId).length;
    const pressure = Math.min(0.2, conflicts * 0.05) + ((Number(power) || 20) - 18) / 100;
    const defense = Math.min(0.22, (Number(state.camp.defense) || 0) / 180)
        + Math.min(0.14, (Number(state.camp.memberCount) || 1) * 0.015);
    const bias = { 杀: 0.28, 羞辱: 0.32, 放: -0.27, 收编: -0.22, 救助: -0.28, 驱离: 0.06 }[disposition] || 0;
    const anger = 0.49 + bias + pressure - defense + (failed ? 0.1 : 0);
    return rng.next() < Math.min(0.94, Math.max(0.06, anger)) ? '激怒' : '震慑';
}

function rememberEnding(state, ev, { choice, visitor, failed, chronicleId, proposal, combatReport } = {}) {
    const day = Number(state.clock?.day || ev.day) || 1;
    const prior = (state.eventCallbacks || []).filter(h => day - h.day <= MEMORY_DAYS);
    const visitors = visitor ? [visitor] : [];
    // 通常六段内结束，按段号直取检定及对应的两位访客，不扫描幸存者或纪要。
    let check;
    if (state.eventChecks) {
        for (let i = 1; i <= 6; i++) {
            const key = eventCheckId(ev.id, i);
            if (state.eventChecks[key]?.eventId !== ev.id) continue;
            check = state.eventChecks[key];
            for (const slot of [1, 2]) {
                const person = state.survivors?.byId?.[eventVisitorId(key, slot)];
                if (person?.eventCheck === key) visitors.push(person);
            }
        }
    }
    const factionId = eventFaction(state, ev, visitors);
    const participants = [...new Set([ev.npcName || state.survivors?.byId?.[ev.npcId]?.name, ...visitors.map(v => v.name)].filter(Boolean))];
    const summary = String(ev.outcomeText || ev.resolution || ev.summary || ev.title).slice(0, 80);
    const missed = failed || (!ev.checkOutcome && check?.passed === false);
    resolveStoryBlueprintOffer(state, ev, { proposal, failed: missed, combatReport });
    const disposition = visitors.some(v => v.status === 'member') ? '收编'
        : missed ? '失手' : dispositionOf(choice?.label || '') || dispositionOf(summary);
    const rng = createSeededRng(`${state.startConfig?.seed || 'default'}|${day}|${ev.id}|ending`);
    const direction = conflictDirection(state, factionId, disposition, missed, prior, rng);
    const type = direction === '激怒' ? '报复' : direction === '震慑' ? '震慑'
        : ['救助', '放'].includes(disposition) ? '报恩' : participants.length && !missed ? '再遇' : '后果';
    const factionName = WASTELAND_SETTLEMENTS[factionId]?.name || (factionId ? '铁锈帮' : '');
    const serial = (prior.at(-1)?.serial || 0) + 1;
    const record = {
        id: `echo:${day}:${serial}`,
        serial, day, eventId: ev.id, title: ev.title,
        participants, summary, type, factionId, factionName, disposition, direction,
        expiresDay: direction ? day + rng.int(7, 14) : null, count: 0,
        chronicleId: chronicleId?.slice(0, 96),
        visitorIds: visitors.filter(v => v.eventCheck).map(v => v.id),
    };
    state.eventCallbacks = [...prior, record].slice(-MEMORY_LIMIT);
    if (direction === '震慑') {
        (state.pendingBriefLines ??= []).push(`哨兵捎来口信：${factionName}的探子收起了旗子，绕开咱们的围墙走了。`);
    }
}

// 预取、投放和重放共用此处；只读预览，不消费次数。已经投放的静态占位允许同日原位润色。
export function planEventCallback(state, day = state?.clock?.day || 1, { refine = false } = {}) {
    const all = state?.eventCallbacks;
    if (!all?.length) return null;
    if (state.lastCallbackDay === day) {
        if (!refine) return null;
        const existing = state.events?.byId?.[`ev_echo_d${day}`];
        if (existing?.status !== 'active' || existing.aiGenerated) return null;
        const source = all.find(h => h.id === existing.memoryHook);
        return source ? { ...source, dayDue: day, type: existing.continuationType,
            direction: existing.visitorName ? '' : source.direction,
            visitorName: existing.visitorName, replace: true } : null;
    }
    const rng = createSeededRng(`${state.startConfig?.seed || 'default'}|${day}|callback`);
    if (rng.next() >= 0.30) return null;
    const eligible = all.filter(h => h.type !== '震慑' && h.count < 2 && day - h.day >= 3 && day - h.day <= MEMORY_DAYS);
    const picked = rng.pickWeighted(eligible, h =>
        (h.type === '报复' ? 8 : h.type === '报恩' ? 3 : 1) / (1 + h.count));
    // 入营可能晚于结案。仅借仍在营且未被识破的访客写出一点异状，不替玩家调查。
    if (rng.next() < 0.09) {
        let away;
        for (const h of eligible) {
            if (!h.visitorIds?.length) continue;
            const id = h.visitorIds.find(key => state.survivors?.byId?.[key]?.isMole
                && state.survivors.byId[key].status === 'member' && state.camp?.intrigue?.hiddenRoles?.[key] === 'spy'
                && !isDetained(state.camp, key) && !(away ??= activeSquadIds(state)).has(key));
            if (id) return { ...h, direction: '', type: '后果', visitorName: state.survivors.byId[id].name, dayDue: day };
        }
    }
    return picked ? { ...picked, dayDue: day } : null;
}

function redeemCallback(state, plan, event) {
    const source = state.eventCallbacks.find(h => h.id === plan.id);
    if (!plan.replace) source.count++;
    state.lastCallbackDay = source.lastDay = event.day;
    event.memoryHook = source.id;
    event.continuationType = plan.type;
    if (plan.visitorName) event.visitorName = plan.visitorName;
    // 访客的口供疑点并非与其原势力再次交手。
    if (source.factionId && !plan.visitorName) event.factionId = source.factionId;
}

export function buildCallbackEvent(plan) {
    const enemy = plan.type === '报复';
    const kind = enemy ? 'urgent' : 'anomaly';
    const [title, lead] = {
        报复: ['铁网外的旧账', `${plan.factionName}的人堵住了取水的小路，扬言要讨回旧账。`],
        报恩: ['门槛上的谢礼', '门外搁着一个包袱，来人说是特地来还人情的。'],
        再遇: ['旧识的口信', '有人从路口带来了老相识的口信，约咱们去门外说话。'],
        后果: ['夜里的异响', '旧事又有了动静。巡夜的人在墙根发现了新鲜的脚印。'],
    }[plan.type];
    const detail = plan.visitorName ? `${plan.visitorName}换岗时留下了一张涂改过的路条。` : lead;
    const summary = `那回「${plan.title}」之后，${detail}`.slice(0, 180);
    return {
        memoryHook: plan.id, continuationType: plan.type,
        id: `ev_echo_d${plan.dayDue}`, day: plan.dayDue, expiresDay: plan.dayDue,
        kind, autoPopup: shouldEventAutoPopup(kind), code: 'echo', badgeLabel: title, title, summary,
        anchorType: 'map', anchorId: null, xPct: 58, yPct: 24, status: 'active',
        choices: [
            { id: 'watch', label: '守住门口，先看动静', cost: {}, effects: {}, outcomeText: '大伙守在门内，直到外头重新安静下来。' },
            { id: 'talk', label: '带上口粮出门交涉', cost: { food: 1 }, effects: { morale: 2 }, outcomeText: '一袋口粮换来几句实话，值守的人终于松了口气。' },
        ],
        onIgnore: { morale: enemy ? -2 : 0, note: '脚步声渐渐远去。' },
    };
}

// 每日按确定性概率刷新 0~1 个特殊地图气泡事件（共享跨日冷却与 onceOnly 去重校验）
export function rollDailySpecialEvent(state, config, { sessionId = 'default', day = 1, force = false } = {}) {
    if (!state || !state.camp || state.camp.established === false) return null;
    ensureEventsHistoryState(state);
    const targetDay = Math.max(1, Number(day) || state.clock?.day || 1);
    if (state.events.spawnedDays.includes(targetDay)) return null;
    state.events.spawnedDays.push(targetDay);

    // 若当天已有未处理的活跃特殊气泡，不堆叠过多干扰
    const existingActive = listActiveSpecialEvents(state);
    if (existingActive.length >= 2) return null;

    const rand = createPrng(`special-event|${sessionId}|day-${targetDay}`);
    // 前 2–4 天若正式成员 <=2 且尚未触发早期增员事件，优先刷出 1 次低门槛直接入营求助事件
    const formalMemberCount = Object.values(state.survivors?.byId || {}).filter(
        (s) => s && s.status === 'member',
    ).length;
    const earlyRecruitTriggered = Boolean(
        state.events.earlyRecruitTriggered
        || state.events.onceTriggeredIds.includes(EARLY_RECRUIT_TEMPLATE.code),
    );
    const earlyRecruitEligible = targetDay >= 2 && targetDay <= 4 && formalMemberCount <= 2 && !earlyRecruitTriggered;

    // 常规每天 50% 概率触发特殊气泡；前 2–4 天人手不足时优先触发早期直招事件
    const roll = rand();
    const shouldSpawn = force || earlyRecruitEligible || roll < 0.50;
    if (!shouldSpawn) return null;

    if (earlyRecruitEligible) {
        const tpl = EARLY_RECRUIT_TEMPLATE;
        const eventId = `ev_d${targetDay}_urgent_${Math.floor(rand() * 9000 + 1000)}`;
        const record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'urgent',
            autoPopup: shouldEventAutoPopup('urgent'),
            code: tpl.code,
            onceOnly: true,
            badgeLabel: tpl.badgeLabel,
            title: tpl.title,
            summary: tpl.summary,
            anchorType: tpl.anchorType,
            anchorId: tpl.anchorId,
            npcId: null,
            npcName: '',
            xPct: tpl.xPct,
            yPct: tpl.yPct,
            status: 'active',
            choices: tpl.choices.map((c) => structuredClone(c)),
            onIgnore: {
                morale: tpl.onIgnore.morale ?? -2,
                resources: null,
                note: tpl.onIgnore.note,
            },
        };
        state.events.earlyRecruitTriggered = true;
        state.events.byId[eventId] = record;
        recordEventTriggeredHistory(state, record, targetDay);
        return record;
    }

    const plan = planEventCallback(state, targetDay);
    if (plan) {
        const record = buildCallbackEvent(plan);
        state.events.byId[record.id] = record;
        redeemCallback(state, plan, record);
        recordEventTriggeredHistory(state, record, targetDay);
        return record;
    }

    const hasNonUrgentToday = Object.values(state.events.byId || {}).some(
        (ev) => ev && Number(ev.day) === targetDay && !shouldEventAutoPopup(ev.kind),
    );

    const outIds = activeSquadIds(state);
    const presentNpcs = Object.values(state.survivors?.byId || {}).filter(
        (s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild') && !outIds.has(s.id) && !isDetained(state.camp, s.id),
    );
    const eligibleNpcPairs = hasNonUrgentToday ? [] : [];
    if (!hasNonUrgentToday) {
        for (const npc of presentNpcs) {
            for (const tpl of NPC_VISIT_TEMPLATES) {
                const cd = checkEventCooldown(state, { kind: 'npc_visit', code: tpl.code, npcId: npc.id, npcName: npc.name, onceOnly: tpl.onceOnly, cooldownDays: tpl.cooldownDays }, targetDay);
                if (!cd.blocked) eligibleNpcPairs.push({ npc, tpl });
            }
        }
    }
    const eligibleUrgent = URGENT_TEMPLATES.filter((tpl) => !checkEventCooldown(state, { kind: 'urgent', code: tpl.code, onceOnly: tpl.onceOnly, cooldownDays: tpl.cooldownDays }, targetDay).blocked);
    const eligibleAnomaly = hasNonUrgentToday
        ? []
        : ANOMALY_TEMPLATES.filter((tpl) => !checkEventCooldown(state, { kind: 'anomaly', code: tpl.code, onceOnly: tpl.onceOnly, cooldownDays: tpl.cooldownDays }, targetDay).blocked);

    const kindRoll = rand();
    let kind = 'urgent';
    if (eligibleNpcPairs.length > 0 && kindRoll < 0.28) kind = 'npc_visit';
    else if (kindRoll < 0.66 && eligibleUrgent.length > 0) kind = 'urgent';
    else if (eligibleAnomaly.length > 0) kind = 'anomaly';
    else if (eligibleUrgent.length > 0) kind = 'urgent';
    else if (eligibleNpcPairs.length > 0) kind = 'npc_visit';
    else return null;

    const eventId = `ev_d${targetDay}_${kind}_${Math.floor(rand() * 9000 + 1000)}`;
    let record;

    if (kind === 'npc_visit' && eligibleNpcPairs.length > 0) {
        const pickedPair = eligibleNpcPairs[Math.floor(rand() * eligibleNpcPairs.length) % eligibleNpcPairs.length];
        const { npc, tpl } = pickedPair;
        const npcName = npc.name || npc.id;
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'npc_visit',
            autoPopup: shouldEventAutoPopup('npc_visit'),
            code: tpl.code,
            onceOnly: Boolean(tpl.onceOnly),
            badgeLabel: `${npcName}${tpl.badgeSuffix}`,
            title: tpl.titleTpl.replace(/\{npc\}/g, npcName),
            summary: tpl.summaryTpl.replace(/\{npc\}/g, npcName),
            anchorType: 'npc',
            anchorId: npc.id,
            npcId: npc.id,
            npcName,
            xPct: 50,
            yPct: 45,
            status: 'active',
            choices: tpl.choices.map((c) => structuredClone(c)),
            onIgnore: {
                favorDelta: tpl.onIgnore.favorDelta ?? 0,
                morale: tpl.onIgnore.morale ?? 0,
                resources: null,
                note: tpl.onIgnore.noteTpl.replace(/\{npc\}/g, npcName),
            },
        };
    } else if (kind === 'anomaly' && eligibleAnomaly.length > 0) {
        const tpl = eligibleAnomaly[Math.floor(rand() * eligibleAnomaly.length) % eligibleAnomaly.length];
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'anomaly',
            autoPopup: shouldEventAutoPopup('anomaly'),
            code: tpl.code,
            onceOnly: Boolean(tpl.onceOnly),
            badgeLabel: tpl.badgeLabel,
            title: tpl.title,
            summary: tpl.summary,
            anchorType: tpl.anchorType,
            anchorId: tpl.anchorId,
            npcId: null,
            npcName: '',
            xPct: tpl.xPct,
            yPct: tpl.yPct,
            status: 'active',
            choices: tpl.choices.map((c) => structuredClone(c)),
            onIgnore: { ...tpl.onIgnore },
        };
    } else {
        const pool = eligibleUrgent.length > 0 ? eligibleUrgent : URGENT_TEMPLATES;
        const tpl = pool[Math.floor(rand() * pool.length) % pool.length];
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'urgent',
            autoPopup: shouldEventAutoPopup('urgent'),
            code: tpl.code,
            onceOnly: Boolean(tpl.onceOnly),
            badgeLabel: tpl.badgeLabel,
            title: tpl.title,
            summary: tpl.summary,
            anchorType: tpl.anchorType,
            anchorId: tpl.anchorId,
            npcId: null,
            npcName: '',
            xPct: tpl.xPct,
            yPct: tpl.yPct,
            status: 'active',
            choices: tpl.choices.map((c) => structuredClone(c)),
            onIgnore: {
                morale: tpl.onIgnore.morale ?? -4,
                resources: tpl.onIgnore.resources ? { ...tpl.onIgnore.resources } : null,
                note: tpl.onIgnore.note,
            },
        };
    }

    state.events.byId[eventId] = record;
    recordEventTriggeredHistory(state, record, targetDay);
    return record;
}

function resolveEventResKey(camp, config, rawKey) {
    if (rawKey === 'medicine' || rawKey === 'meds') {
        return resolveCampResourceId(camp, config, ['medicine', 'meds'], '药品');
    }
    return rawKey;
}

const CRAFT_ITEM_LABEL_MAP = Object.freeze({
    frag_grenade: '废土破片雷',
    caltrops: '铁蒺藜阵',
    stim_shot: '肾上腺素针',
    smoke_bomb: '烟雾遮蔽弹',
});

const PRESET_ALLOWED_RESOURCES = new Set(['wood', 'food', 'water', 'scrap', 'medicine', 'meds', 'power']);
const PRESET_ALLOWED_CRAFT_ITEMS = new Set(['frag_grenade', 'caltrops', 'stim_shot', 'smoke_bomb']);

function clampInt(val, min, max, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeInlinePresetChoice(rawChoice, fallbackId = 'preset_1') {
    if (!rawChoice || typeof rawChoice !== 'object') return null;
    const label = String(rawChoice.label || '').trim().slice(0, 64);
    if (!label) return null;
    const cost = {};
    for (const [k, v] of Object.entries(rawChoice.cost || {})) {
        const key = String(k || '').trim().toLowerCase();
        if (!PRESET_ALLOWED_RESOURCES.has(key)) continue;
        const amt = clampInt(v, 0, 6, 0);
        if (amt > 0) cost[key] = amt;
    }
    const rawEff = rawChoice.effects && typeof rawChoice.effects === 'object' ? rawChoice.effects : {};
    const resources = {};
    for (const [k, v] of Object.entries(rawEff.resources || {})) {
        const key = String(k || '').trim().toLowerCase();
        if (!PRESET_ALLOWED_RESOURCES.has(key)) continue;
        const delta = clampInt(v, -5, 8, 0);
        if (delta !== 0) resources[key] = delta;
    }
    const effects = {};
    if (Object.keys(resources).length) effects.resources = resources;
    const morale = clampInt(rawEff.morale, -6, 8, 0);
    if (morale !== 0) effects.morale = morale;
    const favorDelta = clampInt(rawEff.favorDelta, -10, 12, 0);
    if (favorDelta !== 0) effects.favorDelta = favorDelta;
    const allMemberFavorDelta = clampInt(rawEff.allMemberFavorDelta, -4, 6, 0);
    if (allMemberFavorDelta !== 0) effects.allMemberFavorDelta = allMemberFavorDelta;
    const raidWeaken = clampInt(rawEff.raidWeaken, 0, 6, 0);
    if (raidWeaken > 0) effects.raidWeaken = raidWeaken;
    const rawCraft = String(rawEff.craftItem || '').trim().toLowerCase();
    if (PRESET_ALLOWED_CRAFT_ITEMS.has(rawCraft)) effects.craftItem = rawCraft;

    let check = null;
    if (rawChoice.check && typeof rawChoice.check === 'object') {
        const stat = ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(String(rawChoice.check.stat || '').toLowerCase())
            ? String(rawChoice.check.stat).toLowerCase()
            : 'wis';
        check = {
            stat,
            dc: clampInt(rawChoice.check.dc, 10, 15, 12),
            grantsThreatClue: Boolean(rawChoice.check.grantsThreatClue),
            ...(rawChoice.check.clueText ? { clueText: String(rawChoice.check.clueText).trim().slice(0, 120) } : {}),
            failOutcomeText: String(rawChoice.check.failOutcomeText || '一时没能拿捏准火候，这次试探无功而返。').trim().slice(0, 180),
            failEffects: rawChoice.check.failEffects && typeof rawChoice.check.failEffects === 'object'
                ? { morale: clampInt(rawChoice.check.failEffects.morale, -4, 2, -1) }
                : { morale: -1 },
        };
    }

    return {
        id: String(rawChoice.id || fallbackId).trim().slice(0, 64) || fallbackId,
        label,
        desc: String(rawChoice.desc || '').trim().slice(0, 200),
        outcomeText: String(rawChoice.outcomeText || '').trim().slice(0, 320),
        cost,
        effects,
        ...(check ? { check } : {}),
    };
}

// 终态按重放顺序先到先得；triggered 是主角处理中，仅允许继续结案。
// 忽略仍只接受 active，避免已介入的事件重新触发忽略后果。
// 判定必须先于任何消耗、奖励或忽略后果。
function canApplyEventTerminalTransition(event, targetStatus) {
    return event.status === 'active' || (targetStatus === 'resolved' && event.status === 'triggered');
}

// Phase 5：零等待多选事件决策结算（event-resolve op；同时支持 IGS 沉浸事件预选项的预制结果内联结算）
export function applyEventResolveOp(state, config, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (!canApplyEventTerminalTransition(ev, 'resolved')) return { ok: true, event: ev, alreadyHandled: true };

    const choices = getEventChoices(ev);
    let choice = choices.find((c) => c.id === op.choiceId) || null;
    if (!choice && op.presetChoice && typeof op.presetChoice === 'object') {
        choice = sanitizeInlinePresetChoice(op.presetChoice, op.choiceId);
    }
    if (!choice) {
        return { ok: false, reason: 'event-choice-not-found', message: `未找到事件选项：${op.choiceId}` };
    }

    const camp = state.camp;
    const resDefs = getResourceDefsMap(config);

    // 1. 校验并扣除消耗
    const resolvedCosts = {};
    for (const [rawKey, rawNeed] of Object.entries(choice.cost || {})) {
        const need = Number(rawNeed) || 0;
        if (need <= 0) continue;
        const resKey = resolveEventResKey(camp, config, rawKey);
        const have = Number(camp?.resources?.[resKey]) || 0;
        if (have + 1e-9 < need) {
            return {
                ok: false,
                reason: 'insufficient-resources',
                missing: resKey,
                message: `${resDefs.get(resKey)?.name || resKey}不足（需要 ${need}，当前 ${Math.floor(have)}）`,
            };
        }
        resolvedCosts[resKey] = need;
    }

    const impactBits = [];
    for (const [resKey, need] of Object.entries(resolvedCosts)) {
        applyResourceChange(camp, config, resKey, -need);
        impactBits.push(`${resDefs.get(resKey)?.name || resKey}-${need}`);
    }

    // 2. 属性过判定（若该选项需要过属性判定：通过拿完整收益+潜在线索，失手走受挫后果）
    let checkOutcome = null;
    let clueUnlocked = false;
    let clueTextUnlocked = '';
    if (choice.check && typeof choice.check === 'object') {
        const day = Number(state.clock?.day) || ev.day || 1;
        const score = resolveProtagonistStatScore(state, choice.check.stat, ctx?.getAbilityScore || null);
        const npcBonus = (ev.npcId && choice.check.stat === 'cha')
            ? ((Number(state.survivors?.byId?.[ev.npcId]?.dims?.好感) || 0) >= 35 ? 2 : 0)
            : 0;
        const resCheck = runCampSkillCheck({
            state,
            tags: choice.check.tags,
            stat: choice.check.stat,
            dc: Number(choice.check.dc) || 12,
            score,
            bonus: npcBonus,
            seed: `${ctx?.sessionId || state.startConfig?.seed || 'default'}|evchk|${day}|${ev.id}|${choice.id}`,
        });
        checkOutcome = {
            passed: resCheck.passed,
            tier: resCheck.tier,
            stat: resCheck.stat,
            statLabel: resCheck.statLabel,
            outcomeBadge: resCheck.outcomeBadge,
            clueUnlocked: false,
            clueText: '',
        };
    }

    // 3. 结算收益与后果（过判定失手则采用 failEffects）
    const checkFailed = Boolean(checkOutcome && !checkOutcome.passed);
    const eff = checkFailed
        ? (choice.check?.failEffects && typeof choice.check.failEffects === 'object' ? choice.check.failEffects : { morale: -1 })
        : (choice.effects || {});
    for (const [rawKey, rawDelta] of Object.entries(eff.resources || {})) {
        const delta = Number(rawDelta) || 0;
        if (delta === 0) continue;
        const resKey = resolveEventResKey(camp, config, rawKey);
        if (Object.prototype.hasOwnProperty.call(camp?.resources || {}, resKey)) {
            applyResourceChange(camp, config, resKey, delta);
            impactBits.push(`${resDefs.get(resKey)?.name || resKey}${delta > 0 ? `+${delta}` : delta}`);
        }
    }
    if (Number.isFinite(Number(eff.morale)) && Number(eff.morale) !== 0 && camp) {
        const mDelta = Math.round(Number(eff.morale));
        camp.morale = Math.max(0, Math.min(100, Math.round(readMorale(camp.morale) + mDelta)));
        impactBits.push(`士气${mDelta > 0 ? `+${mDelta}` : mDelta}`);
    }
    if (ev.npcId && Number.isFinite(Number(eff.favorDelta)) && Number(eff.favorDelta) !== 0) {
        const surv = state.survivors?.byId?.[ev.npcId];
        if (surv && surv.dims) {
            const fDelta = Math.round(Number(eff.favorDelta));
            surv.dims.好感 = Math.max(-100, Math.min(100, (Number(surv.dims.好感) || 0) + fDelta));
            surv.dims.信任 = Math.max(-100, Math.min(100, (Number(surv.dims.信任) || 0) + Math.max(1, Math.round(fDelta * 0.5))));
            impactBits.push(`${surv.name}好感${fDelta > 0 ? `+${fDelta}` : fDelta}`);
        }
    }
    if (Number.isFinite(Number(eff.allMemberFavorDelta)) && Number(eff.allMemberFavorDelta) !== 0) {
        const fDelta = Math.round(Number(eff.allMemberFavorDelta));
        let affected = 0;
        for (const s of Object.values(state.survivors?.byId || {})) {
            if (s && s.id !== 'lead' && s.status === 'member' && s.dims) {
                s.dims.好感 = Math.max(-100, Math.min(100, (Number(s.dims.好感) || 0) + fDelta));
                affected += 1;
            }
        }
        if (affected > 0) impactBits.push(`全员好感${fDelta > 0 ? `+${fDelta}` : fDelta}`);
    }
    if (Number.isFinite(Number(eff.raidWeaken)) && Number(eff.raidWeaken) > 0 && camp) {
        const w = Math.round(Number(eff.raidWeaken));
        camp.nextRaidWeaken = Math.min(15, (Number(camp.nextRaidWeaken) || 0) + w);
        impactBits.push(`下次袭击威胁-${w}`);
    }
    if (eff.craftItem && camp) {
        if (!camp.tacticalBag || typeof camp.tacticalBag !== 'object') camp.tacticalBag = {};
        camp.tacticalBag[eff.craftItem] = Math.min(3, (Number(camp.tacticalBag[eff.craftItem]) || 0) + 1);
        impactBits.push(`战术包+${CRAFT_ITEM_LABEL_MAP[eff.craftItem] || eff.craftItem}`);
    }
    let spawnedVisitor = null;
    let recruitedMember = null;
    let persuasionCheck = null;
    let recruitNote = '';
    const recruitCfg = eff.persuasionRecruit || eff.directRecruit || null;
    if (recruitCfg) {
        const spawned = spawnWastelandVisitor(state, config, {
            seed: `ev-rec|${ev.id}|${choice.id}`,
            initialFavor: Number(recruitCfg.initialFavor) || 20,
            sourceNote: recruitCfg.sourceNote || ev.title,
        });
        if (spawned) {
            const eventDay = state.clock?.day || ev.day || 1;
            const resolvedOfferBonus = Number.isFinite(Number(recruitCfg.offerBonus))
                ? Number(recruitCfg.offerBonus)
                : (Object.keys(resolvedCosts).length > 0 ? 2 : 0);
            persuasionCheck = evaluateRecruitPersuasionCheck(state, spawned, {
                offerBonus: resolvedOfferBonus,
                extraOffer: recruitCfg.extraOffer,
                dc: recruitCfg.dc,
                seed: op?.persuasionSeed || `${ctx?.sessionId || state.startConfig?.seed || 'default'}|ev-recruit|${ev.id}|${choice.id}|${spawned.id}`,
                rollOverride: op?.rollOverride,
                day: eventDay,
                attempt: spawned.recruitAttempts || 0,
                getAbilityScore: ctx?.getAbilityScore || null,
            });
            spawned.lastPersuasionCheck = persuasionCheck;
            spawned.recruitAttempts = (Number(spawned.recruitAttempts) || 0) + 1;

            if (persuasionCheck.ok) {
                spawned.status = 'member';
                spawned.recruitedDay = eventDay;
                assignPersonalQuest(spawned, state.startConfig?.seed || 'default');
                if (camp) {
                    const memberCountNow = Object.values(state.survivors?.byId || {}).filter(
                        (s) => s && s.status === 'member',
                    ).length;
                    camp.memberCount = Math.max(Number(camp.memberCount) || 1, memberCountNow);
                }
                recruitedMember = spawned;
                registerCampRecruits(state, [spawned]);
                spawnedVisitor = spawned;
                recruitNote = `魅力/口才交涉通过（${persuasionCheck.breakdown}），${spawned.name}正式加入营地！`;
                impactBits.push(`魅力/口才交涉通过（${persuasionCheck.breakdown}），新成员「${spawned.name}」正式入营`);
            } else {
                // 检定未通过：不白嫖入队也不赶走，转为暂留营地外围的在野访客
                spawned.status = 'wild';
                if (!spawned.dims || typeof spawned.dims !== 'object') spawned.dims = { 好感: 0, 信任: 0, 愧疚: 0 };
                spawned.dims.好感 = Math.min(100, (Number(spawned.dims.好感) || 0) + 2);
                recruitedMember = null;
                spawnedVisitor = spawned;
                recruitNote = `魅力/口才交涉未过（${persuasionCheck.breakdown}），${spawned.name}暂时心存戒备，留在外围观察（转为在野访客，好感+2），可在成员页通过互动提升好感或补给筹码再次游说招募。`;
                impactBits.push(`魅力/口才交涉未过（${persuasionCheck.breakdown}），「${spawned.name}」转为在野访客暂留外围`);
            }

            if (!checkOutcome) {
                checkOutcome = {
                    passed: persuasionCheck.ok,
                    tier: persuasionCheck.critSuccess ? 'crit_pass' : (persuasionCheck.critFail ? 'crit_fail' : (persuasionCheck.ok ? 'pass' : 'fail')),
                    stat: 'cha',
                    statLabel: '魅力/口才',
                    outcomeBadge: persuasionCheck.ok
                        ? (persuasionCheck.critSuccess ? '口才大成' : '魅力/口才交涉通过')
                        : '魅力/口才交涉未过',
                    breakdown: persuasionCheck.breakdown,
                    failAdvice: persuasionCheck.failAdvice,
                    persuasionCheck,
                    clueUnlocked: false,
                    clueText: '',
                };
            }
            if (camp) {
                camp.lastSkillCheckOutcome = {
                    kind: 'event-recruit-persuasion',
                    day: eventDay,
                    survivorId: spawned.id,
                    survivorName: spawned.name,
                    passed: persuasionCheck.ok,
                    stat: 'cha',
                    statLabel: '魅力/口才',
                    outcomeBadge: checkOutcome.outcomeBadge,
                    breakdown: persuasionCheck.breakdown,
                    failAdvice: persuasionCheck.failAdvice,
                    persuasionCheck,
                    message: recruitNote,
                };
            }
        } else if (camp) {
            applyResourceChange(camp, config, 'food', 3);
            applyResourceChange(camp, config, 'scrap', 3);
            impactBits.push('旅人赠礼：口粮+3、废铁+3');
        }
    } else if (eff.spawnVisitor) {
        spawnedVisitor = spawnWastelandVisitor(state, config, {
            seed: `ev-vis|${ev.id}|${choice.id}`,
            initialFavor: Number(eff.spawnVisitor.initialFavor) || 15,
            sourceNote: eff.spawnVisitor.sourceNote || ev.title,
            roleHint: eff.spawnVisitor.roleHint || '',
        });
        if (spawnedVisitor) {
            impactBits.push(`新访客「${spawnedVisitor.name}」抵达营地外围`);
        } else if (camp) {
            // 营地人手已满时的慷慨回礼
            applyResourceChange(camp, config, 'scrap', 4);
            applyResourceChange(camp, config, 'food', 3);
            impactBits.push('旅人赠礼：废铁+4、口粮+3');
        }
    }

    // 4. 过判定成功且该选项可挖出压境线索时，自动入账 1 条真实威胁线索
    if (!checkFailed && choice.check?.grantsThreatClue) {
        const activeThreat = state.threat?.active;
        if (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < activeThreat.maxIntel) {
            const nextBank = activeThreat.clueBank?.[activeThreat.intelLevel];
            const clueText = String(nextBank?.text || choice.check.clueText || '在事件现场顺藤摸瓜挖出一条压境威胁线索。').trim();
            const cRes = applyThreatClueOp(state, {
                v: 1,
                op: 'threat-clue',
                threatId: activeThreat.id,
                channel: 'event-check',
                clueKey: `ev_chk:${activeThreat.id}:${ev.id}:${choice.id}`,
                sourceName: ev.badgeLabel || ev.title || '事件探查',
                text: clueText,
            });
            if (cRes.ok && !cRes.duplicate) {
                clueUnlocked = true;
                clueTextUnlocked = clueText;
                if (checkOutcome) {
                    checkOutcome.clueUnlocked = true;
                    checkOutcome.clueText = clueText;
                }
                impactBits.push(`查获威胁线索 (${activeThreat.intelLevel}/${activeThreat.maxIntel})`);
            }
        }
    }

    ev.status = 'resolved';
    ev.resolution = choice.label;
    ev.chosenId = choice.id;
    ev.checkOutcome = checkOutcome;
    ev.persuasionCheck = persuasionCheck;
    const overrideOutcome = String(op.outcomeTextOverride || '').trim().slice(0, 320);
    let baseOutcomeText = checkFailed
        ? String(choice.check?.failOutcomeText || `尝试「${choice.label}」时未能如愿，只得草草收场。`).trim()
        : String(overrideOutcome || choice.outcomeText || (clueUnlocked ? clueTextUnlocked : '')).trim();
    if (persuasionCheck && recruitNote) {
        baseOutcomeText = persuasionCheck.ok
            ? `${recruitNote}${baseOutcomeText ? ` ${baseOutcomeText}` : ''}`
            : recruitNote;
        ev.notes = recruitNote;
    }
    ev.outcomeText = baseOutcomeText;
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });

    const impactText = impactBits.join('、') || (checkFailed ? '无功而返' : '稳妥处置');
    const day = state.clock?.day || ev.day || 1;
    const checkSummaryTag = checkOutcome ? `[${checkOutcome.outcomeBadge}] ` : '';
    const summaryLine = `[事件决策] ${checkSummaryTag}${ev.title} → 「${choice.label}」（${impactText}）`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    state.pendingBriefLines.push(summaryLine);

    const detailBody = baseOutcomeText
        ? `${baseOutcomeText} 决策变动：${impactText}。`
        : `${ev.summary || ev.title} 决策结果：${impactText}。`;

    const isCheckFailOutcome = checkFailed || Boolean(persuasionCheck && !persuasionCheck.ok);
    appendChronicleEntry(state, {
        id: `chr_ev_res_${ev.id}_${choice.id}`,
        kind: 'event',
        day,
        slotName: state.clock?.slotName || '',
        title: `第${day}天·处置「${ev.badgeLabel || ev.title}」`,
        overview: `面对「${ev.title}」，营长当机立断选择「${choice.label}」${checkOutcome ? `（${checkOutcome.outcomeBadge}）` : ''}。`,
        details: detailBody,
        impact: impactText,
        participants: [ev.npcName, spawnedVisitor?.name].filter(Boolean),
        location: camp?.name || '据点',
        outcome: isCheckFailOutcome ? 'check_failed' : 'resolved',
        tags: ['即时决策', ...(checkOutcome ? [checkOutcome.outcomeBadge] : []), ev.kind === 'urgent' ? '突发险情' : (ev.kind === 'npc_visit' ? '同伴往来' : '营地事件')],
        source: ev.aiGenerated ? 'ai-director-event' : 'special-event',
    });
    if (op.remember === true) rememberEnding(state, ev, {
        proposal: op.presetEffectsSpec,
        choice, visitor: spawnedVisitor, failed: isCheckFailOutcome, chronicleId: `chr_ev_res_${ev.id}_${choice.id}`,
    });

    return {
        ok: true,
        event: ev,
        choice,
        impactText,
        outcomeText: ev.outcomeText,
        notes: ev.notes || '',
        summary: summaryLine,
        spawnedVisitor,
        recruitedMember,
        checkOutcome,
        persuasionCheck,
    };
}

// 注入 AI 静默导演预生成的动态事件（确定性落盘，可无缝替代当日尚未触碰的静态占位事件，并共享跨日冷却与 onceOnly 去重）
export function applyEventSpawnOp(state, op, ctx = {}) {
    if (!state || !state.camp) return { ok: false, reason: 'camp-unavailable', message: '营地尚未建立' };
    ensureEventsHistoryState(state);
    const targetDay = Math.max(1, Number(op.day) || state.clock?.day || 1);
    if (state.events.byId[op.eventId]) {
        return { ok: true, event: state.events.byId[op.eventId], alreadySpawned: true };
    }

    const plan = op.continuation === true ? planEventCallback(state, targetDay, { refine: true }) : null;
    if (op.continuation === true && (targetDay !== state.clock?.day || !plan || plan.id !== op.memoryHook
        || op.kind !== (plan.type === '报复' ? 'urgent' : 'anomaly') || op.aiGenerated === false)) {
        return { ok: false, reason: 'event-stale', message: '局势已有变化。' };
    }

    // 若当日刚刚随出过一条未触碰的静态模板事件，先回撤其同日占位记录，再执行跨日冷却去重校验
    const replacedStaticIds = [];
    for (const [existingId, existingEv] of Object.entries(state.events.byId)) {
        if (existingEv && !existingEv.aiGenerated && existingEv.status === 'active' && Number(existingEv.day) === targetDay) {
            if (existingEv.continuationType && !plan?.replace) return { ok: false, reason: 'event-stale', message: '已有要事待办。' };
            replacedStaticIds.push({ id: existingId, ev: existingEv });
        }
    }
    const backupHistory = { ...state.events.triggeredHistory };
    for (const item of replacedStaticIds) {
        for (const k of buildEventDedupeKeys(item.ev)) {
            if (state.events.triggeredHistory[k] === targetDay) {
                delete state.events.triggeredHistory[k];
            }
        }
    }

    if (op.bypassCooldown !== true) {
        const cdCheck = checkEventCooldown(state, {
            eventId: op.eventId,
            code: op.code || op.templateId || 'ai_director',
            kind: op.kind || 'anomaly',
            npcId: op.npcId ?? null,
            npcName: op.npcName || '',
            title: op.title,
            badgeLabel: op.badgeLabel,
            onceOnly: Boolean(op.onceOnly),
            onceId: op.onceId || op.uniqueId || '',
            cooldownDays: op.cooldownDays,
        }, targetDay);
        if (cdCheck.blocked) {
            state.events.triggeredHistory = backupHistory;
            return {
                ok: false,
                reason: cdCheck.reason,
                message: cdCheck.reason === 'event-once-only'
                    ? `一次性事件「${op.title || op.eventId}」已触发过，已跳过重复投放。`
                    : `事件「${op.title || op.eventId}」仍处于跨日冷却中（上次触发：第 ${cdCheck.lastDay} 天，冷却 ${cdCheck.cooldownDays} 天）。`,
            };
        }
    }

    for (const item of replacedStaticIds) {
        delete state.events.byId[item.id];
    }

    if (!state.events.spawnedDays.includes(targetDay)) {
        state.events.spawnedDays.push(targetDay);
    }

    const explicitExpiresDay = Number.isInteger(op.expiresDay) && op.expiresDay >= targetDay
        ? op.expiresDay
        : null;
    const eventKind = op.kind || 'anomaly';
    const record = {
        id: op.eventId,
        day: targetDay,
        expiresDay: explicitExpiresDay ?? (targetDay + 1),
        kind: eventKind,
        autoPopup: typeof op.autoPopup === 'boolean' ? op.autoPopup : shouldEventAutoPopup(eventKind),
        code: op.code || op.templateId || 'ai_director',
        onceOnly: Boolean(op.onceOnly),
        ...(op.onceId || op.uniqueId ? { onceId: String(op.onceId || op.uniqueId) } : {}),
        aiGenerated: op.aiGenerated !== false,
        badgeLabel: op.badgeLabel || op.title,
        title: op.title,
        summary: op.summary,
        storyLead: op.storyLead || op.summary,
        memoryHook: op.memoryHook || '',
        anchorType: op.anchorType || 'map',
        anchorId: op.anchorId ?? null,
        npcId: op.npcId ?? null,
        npcName: op.npcName || '',
        xPct: Number.isFinite(Number(op.xPct)) ? Number(op.xPct) : 50,
        yPct: Number.isFinite(Number(op.yPct)) ? Number(op.yPct) : 44,
        status: 'active',
        choices: Array.isArray(op.choices) ? op.choices.map((c) => structuredClone(c)) : [],
        onIgnore: op.onIgnore
            ? structuredClone(op.onIgnore)
            : { favorDelta: 0, morale: op.kind === 'urgent' ? -3 : (op.kind === 'anomaly' ? -1 : 0), resources: null, note: `暂未处置「${op.title}」。` },
    };

    state.events.byId[op.eventId] = record;
    if (plan) redeemCallback(state, plan, record);
    recordEventTriggeredHistory(state, record, targetDay);
    state.events.ops.push({ v: 1, op: 'event-spawn', eventId: op.eventId, day: targetDay, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: record };
}

function applyIgnoreConsequence(state, config, ev, reasonNote = '') {
    const pen = ev?.onIgnore || {};
    const effects = [];
    const resDefs = getResourceDefsMap(config);
    if (pen.resources && state.camp) {
        for (const [resId, delta] of Object.entries(pen.resources)) {
            if (!Number.isFinite(Number(delta)) || Number(delta) === 0) continue;
            if (Object.prototype.hasOwnProperty.call(state.camp.resources || {}, resId)) {
                applyResourceChange(state.camp, config, resId, Number(delta));
                effects.push(`${resDefs.get(resId)?.name || resId}${delta > 0 ? '+' : ''}${delta}`);
            }
        }
    }
    if (Number.isFinite(Number(pen.morale)) && Number(pen.morale) !== 0 && state.camp) {
        state.camp.morale = Math.max(0, Math.min(100, Math.round((Number(state.camp.morale) || 0) + Number(pen.morale))));
        effects.push(`士气${pen.morale > 0 ? '+' : ''}${pen.morale}`);
    }
    if (ev.npcId && Number.isFinite(Number(pen.favorDelta)) && Number(pen.favorDelta) !== 0) {
        const surv = state.survivors?.byId?.[ev.npcId];
        if (surv && surv.dims) {
            surv.dims.好感 = Math.max(-100, Math.min(100, (Number(surv.dims.好感) || 0) + Number(pen.favorDelta)));
            effects.push(`${surv.name}好感${pen.favorDelta > 0 ? '+' : ''}${pen.favorDelta}`);
        }
    }

    const note = pen.note || `未处理「${ev.title}」，引发了连锁变动。`;
    const isZeroPenalty = effects.length === 0 && ev.kind !== 'urgent';
    const impactText = effects.length ? effects.join('、') : (isZeroPenalty ? '无损耗（改日再叙）' : '营地士气受挫');
    const effectStr = effects.length ? `（${impactText}）` : '';
    const line = `[未处理事件] ${ev.title}：${note}${effectStr}`;
    if (!state.pendingBriefLines) state.pendingBriefLines = [];
    if (!isZeroPenalty) state.pendingBriefLines.push(line);

    const overview = isZeroPenalty
        ? `「${ev.title}」暂且搁置，未产生负面损耗。`
        : `「${ev.title}」未能及时处置，最终引发据点变动。`;
    const details = `${ev.summary || ev.title}${reasonNote ? ` ${reasonNote}` : ''} ${note}`.trim();

    appendChronicleEntry(state, {
        id: `chr_ev_ign_${ev.id}`,
        kind: 'event',
        day: state.clock?.day || ev.day || 1,
        slotName: state.clock?.slotName || '',
        title: `第${ev.day}天·${isZeroPenalty ? '略过' : '未处理'}「${ev.badgeLabel || ev.title}」`,
        overview,
        details,
        impact: impactText,
        summary: `【第${ev.day}天｜营地变动纪要】${overview}${note}${effectStr}`,
        participants: ev.npcName ? [ev.npcName] : [],
        location: state.camp?.name || '据点',
        outcome: 'ignored',
        tags: [isZeroPenalty ? '暂缓' : '未处理', ev.kind === 'urgent' ? '突发险情' : '营地事件'],
        source: 'special-event',
    });
    return { line, effects };
}

// 主角不在据点（外出探险）期间：留守且符合特质的 NPC 会按自主行为算法主动上前处理突发事件，结果完整落账并记入纪要
export function settleLeadAwayAutonomousEvents(state, config, { sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId || !isProtagonistAway(state)) return [];
    const resolved = [];
    for (const ev of Object.values(state.events.byId)) {
        if (!ev || ev.status !== 'active') continue;
        const decision = evaluateAutonomousEventHandling(state, ev, {
            sessionId,
            triggerReason: 'lead-away',
            getAbilityScore,
        });
        if (!decision.intervened) continue;
        const applied = applyAutonomousEventResolution(state, config, ev, decision);
        if (applied) {
            resolved.push({
                eventId: ev.id,
                title: ev.title,
                autoHandled: true,
                actorId: decision.actor.id,
                actorName: decision.actor.name,
                helperId: decision.helper?.id || null,
                tier: decision.tier,
                outcomeLabel: decision.outcomeLabel,
                effects: applied.effects,
                chronicle: applied.chronicle,
            });
        }
    }
    return resolved;
}

// 跨日结算：未理会的过期特殊事件先经 NPC 自主行为算法判定（特质匹配的留守同伴可能主动出手），若无人出手再结算过期变动后果
export function settleExpiredSpecialEvents(state, config, { currentDay = 1, sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId) return [];
    if (state.eventCallbacks?.length && currentDay - state.eventCallbacks[0].day > MEMORY_DAYS) {
        state.eventCallbacks = state.eventCallbacks.filter(h => currentDay - h.day <= MEMORY_DAYS);
    }
    const settled = [];
    const leadAway = isProtagonistAway(state);
    for (const ev of Object.values(state.events.byId)) {
        if (!ev || ev.status !== 'active') continue;
        if (currentDay <= (ev.expiresDay || ev.day || 1)) continue;
        const decision = evaluateAutonomousEventHandling(state, ev, {
            sessionId,
            triggerReason: leadAway ? 'lead-away' : 'unhandled',
            getAbilityScore,
        });
        if (decision.intervened) {
            const applied = applyAutonomousEventResolution(state, config, ev, decision);
            if (applied) {
                settled.push({
                    eventId: ev.id,
                    title: ev.title,
                    autoHandled: true,
                    actorName: decision.actor.name,
                    tier: decision.tier,
                    outcomeLabel: decision.outcomeLabel,
                    effects: applied.effects,
                });
                continue;
            }
        }
        ev.status = 'expired';
        const res = applyIgnoreConsequence(state, config, ev, decision.reasonText || '');
        settled.push({ eventId: ev.id, title: ev.title, autoHandled: false, ...res });
    }
    return settled;
}

export function applyEventTriggerOp(state, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (ev.status !== 'active') return { ok: true, event: ev, alreadyHandled: true };
    ev.status = 'triggered';
    ev.resolution = op.resolution || 'handled';
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: ev };
}

export function applyEventIgnoreOp(state, config, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (!canApplyEventTerminalTransition(ev, 'ignored')) return { ok: true, event: ev, alreadyHandled: true };
    // 日常闲聊跳过直接温和收尾（零惩罚，无需自治介入）
    if (ev.kind === 'npc_visit') {
        ev.status = 'ignored';
        const res = applyIgnoreConsequence(state, config, ev, '');
        state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
        return { ok: true, event: ev, autoHandled: false, consequence: res };
    }
    // 玩家选择不管突发事件时，评估场上符合特质的留守同伴是否会主动接手处理
    const decision = evaluateAutonomousEventHandling(state, ev, {
        sessionId: ctx?.sessionId || state.startConfig?.seed || 'default',
        triggerReason: isProtagonistAway(state) ? 'lead-away' : 'unhandled',
        getAbilityScore: ctx?.getAbilityScore || null,
    });
    if (decision.intervened) {
        const applied = applyAutonomousEventResolution(state, config, ev, decision);
        state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal, autoHandledBy: decision.actor.id });
        return { ok: true, event: ev, autoHandled: true, resolution: applied?.resolution || null };
    }
    ev.status = 'ignored';
    const res = applyIgnoreConsequence(state, config, ev, decision.reasonText || '');
    state.events.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return { ok: true, event: ev, autoHandled: false, consequence: res };
}

const ignoreSettlementByStore = new WeakMap();

function getIgnoreSettlementFlightMap(store) {
    if (!store || typeof store !== 'object') return null;
    let map = ignoreSettlementByStore.get(store);
    if (!map) {
        map = new Map();
        ignoreSettlementByStore.set(store, map);
    }
    return map;
}

export function buildEventIgnoreOp(eventId) {
    const id = String(eventId || '').trim();
    if (!id) return null;
    return { v: 1, op: 'event-ignore', eventId: id };
}

// 「不管了」与「放弃」共用的事件忽略持久化结算入口：
// 1. 同一 draftsStore + scope + eventId 并发单飞去重（防连点双入队）；
// 2. 预检 preview 状态与草稿队列，已结案/已忽略/已在草稿中的事件直接幂等返回；
// 3. 入队标准 { v: 1, op: 'event-ignore', eventId } 并触发重放（复用 applyEventIgnoreOp），拒收时回滚草稿。
export async function settleCampEventIgnore({
    eventId,
    draftsStore = null,
    scope = null,
    getScope = null,
    replay = null,
    preview = null,
    pendingRejected = null,
    source = 'event-ignore',
} = {}) {
    const id = String(eventId || '').trim();
    if (!id) {
        return { ok: false, reason: 'missing-event-id', message: '缺少事件 ID' };
    }
    if (!draftsStore || typeof draftsStore.enqueueOp !== 'function') {
        return { ok: false, eventId: id, reason: 'drafts-store-unavailable', message: '草稿存储不可用' };
    }

    let resolvedScope = scope || null;
    let currentView = null;
    let currentPreview = preview || null;
    let prevRejectedCount = Array.isArray(pendingRejected) ? pendingRejected.length : null;

    if ((!resolvedScope || !currentPreview) && typeof replay === 'function') {
        currentView = await Promise.resolve(replay({ force: true })).catch(() => null);
        if (currentView && currentView.ok !== false) {
            if (!resolvedScope && currentView.scope) resolvedScope = currentView.scope;
            if (!currentPreview && currentView.preview) currentPreview = currentView.preview;
            if (prevRejectedCount === null && Array.isArray(currentView.pendingRejected)) {
                prevRejectedCount = currentView.pendingRejected.length;
            }
        }
    }
    if (!resolvedScope && typeof getScope === 'function') {
        resolvedScope = await Promise.resolve(getScope()).catch(() => null);
    }
    if (!resolvedScope) {
        return { ok: false, eventId: id, reason: 'camp-view-not-ready', message: '营地快照尚未就绪' };
    }

    const scopeKey = `${String(resolvedScope.sessionId || '').trim()}|${String(resolvedScope.branchId || '').trim()}|${String(resolvedScope.headTurnId || 'root').trim()}`;
    const flightKey = `${scopeKey}::${id}`;
    const flightMap = getIgnoreSettlementFlightMap(draftsStore);
    if (flightMap?.has(flightKey)) {
        const shared = await flightMap.get(flightKey);
        return { ...shared, duplicate: true };
    }

    const run = (async () => {
        const evBefore = currentPreview?.events?.byId?.[id] || null;
        if (evBefore && evBefore.status !== 'active') {
            return {
                ok: true,
                eventId: id,
                enqueued: false,
                alreadySettled: true,
                status: evBefore.status,
                event: evBefore,
                eventBefore: evBefore,
                view: currentView,
            };
        }

        if (typeof draftsStore.load === 'function') {
            const loaded = await draftsStore.load(resolvedScope).catch(() => null);
            const items = loaded?.ok && Array.isArray(loaded.draft?.items) ? loaded.draft.items : [];
            const alreadyInDraft = items.some((item) => (
                item?.op
                && item.op.eventId === id
                && (item.op.op === 'event-ignore' || item.op.op === 'event-resolve')
            ));
            if (alreadyInDraft) {
                const afterView = typeof replay === 'function'
                    ? await Promise.resolve(replay({ force: true })).catch(() => null)
                    : currentView;
                const updatedEv = afterView?.preview?.events?.byId?.[id] || evBefore || null;
                return {
                    ok: true,
                    eventId: id,
                    enqueued: false,
                    alreadySettled: true,
                    status: updatedEv?.status || 'ignored',
                    event: updatedEv,
                    eventBefore: evBefore,
                    view: afterView,
                };
            }
        }

        if (currentPreview && currentPreview.events?.byId && !evBefore) {
            return {
                ok: true,
                eventId: id,
                skipped: true,
                enqueued: false,
                alreadySettled: false,
                reason: 'event-not-found',
                status: null,
                event: null,
                eventBefore: null,
                view: currentView,
            };
        }

        const op = buildEventIgnoreOp(id);
        const enq = await draftsStore.enqueueOp(resolvedScope, op, { source });
        if (!enq || enq.ok === false) {
            return {
                ok: false,
                eventId: id,
                reason: enq?.reason || 'enqueue-failed',
                message: enq?.message || enq?.reason || '操作入队失败',
            };
        }

        const afterView = typeof replay === 'function'
            ? await Promise.resolve(replay({ force: true })).catch(() => null)
            : null;

        const baseRejCount = prevRejectedCount ?? 0;
        const nextRejList = Array.isArray(afterView?.pendingRejected) ? afterView.pendingRejected : [];
        if (nextRejList.length > baseRejCount) {
            const addedRejs = nextRejList.slice(baseRejCount);
            const matchedRej = [...addedRejs].reverse().find((r) => r && r.op?.op === 'event-ignore' && r.op?.eventId === id)
                || [...addedRejs].reverse().find((r) => r && r.op?.op === 'event-ignore')
                || null;
            if (matchedRej) {
                if (enq.id && typeof draftsStore.removeOp === 'function') {
                    await draftsStore.removeOp(resolvedScope, enq.id).catch(() => {});
                }
                if (typeof replay === 'function') {
                    await Promise.resolve(replay({ force: true })).catch(() => null);
                }
                return {
                    ok: false,
                    eventId: id,
                    reason: matchedRej.reason || 'event-ignore-rejected',
                    message: matchedRej.message || matchedRej.reason || '操作被规则拒收',
                };
            }
        }

        const updatedEv = afterView?.preview?.events?.byId?.[id] || null;
        return {
            ok: true,
            eventId: id,
            id: enq.id,
            enqueued: true,
            alreadySettled: false,
            status: updatedEv?.status || null,
            event: updatedEv,
            eventBefore: evBefore,
            view: afterView,
        };
    })();

    flightMap?.set(flightKey, run);
    try {
        return await run;
    } finally {
        if (flightMap?.get(flightKey) === run) {
            flightMap.delete(flightKey);
        }
    }
}

export function applyBodyEventResolveTags(state, tags, { afterwords, chronicleId, combatReport } = {}) {
    if (!state?.events?.byId) return { resolved: [], diagnostics: [] };
    const resolved = [];
    const diagnostics = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'event-resolve') continue;
        const [eventId, note = ''] = tag.parts || [];
        const ev = state.events.byId[eventId]
            || Object.values(state.events.byId).find((x) => x.status === 'active' && (x.title === eventId || x.badgeLabel === eventId));
        if (!ev || !canApplyEventTerminalTransition(ev, 'resolved')) {
            diagnostics.push({
                code: ev ? 'event-not-active' : 'event-not-found',
                eventId: ev?.id || eventId,
                turnId: tag.turnId,
                ordinal: tag.ordinal,
                tag: tag.raw,
                message: ev
                    ? `正文结案标签未生效：事件 ${ev.id} 已是 ${ev.status}，保留先到达的终态。`
                    : `正文结案标签未生效：特殊事件不存在：${eventId}`,
            });
            continue;
        }
        ev.status = 'resolved';
        ev.resolution = note || '正文已处理';
        if (afterwords?.has(eventId)) rememberEnding(state, ev, {
            chronicleId, combatReport, proposal: tag.parts.slice(2).join('|'),
        });
        resolved.push(ev.id);
    }
    return { resolved, diagnostics };
}

export function buildSpecialEventPrompt({
    event,
    camp = {},
    clock = {},
    targetNpc = null,
    nearbyNpcs = [],
    recalledChroniclesPrompt = '',
} = {}) {
    const campName = camp?.name || '据点';
    const day = clock?.day || 1;
    const slotName = clock?.slotName || '白天';
    const kindName = { urgent: '营地紧急事件', npc_visit: '同伴主动来访', anomaly: '营地突发奇遇' }[event?.kind] || '营地特殊事件';
    const nearbyList = (Array.isArray(nearbyNpcs) ? nearbyNpcs : []).filter((s) => s && s.id !== targetNpc?.id && s.id !== 'lead');

    const lines = [
        `我在「${campName}」注意到一处突发状况——${event?.title || '营地事件'}，立刻走上前查看并处理。`,
        '',
        `[营地特殊事件 · 第 ${day} 天 ${slotName} · ${kindName}]`,
        `事件编号：${event?.id || ''}`,
        `事件摘要：${event?.summary || event?.title || ''}`,
        event?.storyLead && event.storyLead !== event.summary ? `现场起势（承接展开）：${event.storyLead}` : '',
        event?.memoryHook && !event.continuationType ? `关联前文：${event.memoryHook}` : '',
        `营地士气：${camp?.morale ?? 60}/100`,
        targetNpc ? `关联角色：${targetNpc.name}（${targetNpc.roleTitle || '幸存者'}，好感 ${targetNpc.dims?.好感 ?? 0}${targetNpc.appearance ? `；外貌着装：${targetNpc.appearance}` : ''}）` : '',
        nearbyList.length ? `周围不远处还有其他人在场：${nearbyList.map((s) => `${s.name}（${s.roleTitle || '幸存者'}${s.appearance ? `，${s.appearance.slice(0, 42)}` : ''}）`).join('、')}，若有动静可能自然凑过来搭话或帮忙。` : '',
        recalledChroniclesPrompt || '',
        `请以 IGS 舞台剧本格式展开该特殊事件的交互经过，并在文末附带实际发生的结果标签：[surv:event-resolve|${event?.id || 'event'}|简短结果]、[surv:chronicle|简短纪要标题|一句话核心概要|经过详情（2~3句）|物资与关系变动]，如有数值变动按需附 [surv:favor|角色名|${SURVIVAL_FAVOR_LEVELS}|原因]、[surv:res|资源|±数量|原因]、[surv:morale|±数值|原因]。`,
    ].filter(Boolean);

    return lines.join('\n');
}
