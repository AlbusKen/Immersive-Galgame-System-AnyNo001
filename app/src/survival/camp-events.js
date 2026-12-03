// 营地每日概率特殊事件纯函数引擎（地图特殊气泡 + 零等待多选决策卡 / IGS 亲赴剧情 + 忽略变动后果）：
// - Phase 5 升级：18 个废土事件模板，每个事件都内置 2~3 个零等待战术/道德抉择（event-resolve）+「进入剧情亲自处理」；
// - 同伴日常闲聊气泡（npc_visit）忽略/跳过零惩罚，杜绝逼玩家反复等副模型；
// - 严禁导入 visual / host / core。

import { applyResourceChange, getResourceDefsMap } from './camp-engine.js';
import { resolveCampResourceId } from './survivor-engine.js';
import { spawnWastelandVisitor } from './expedition-planner.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { applyAutonomousEventResolution, evaluateAutonomousEventHandling } from './camp-npc-autonomy.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';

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

export function createInitialEventsState() {
    return {
        byId: {},
        spawnedDays: [],
        ops: [],
    };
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
                cost: { scrap: 2 },
                effects: { resources: { water: 2 }, morale: 2 },
            },
            {
                id: 'quick_tie',
                label: '布条紧急绑扎',
                desc: '零消耗 → 勉强止漏，损失净水 -1',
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
                cost: { scrap: 1 },
                effects: { morale: 3, raidWeaken: 3 },
            },
            {
                id: 'silent_watch',
                label: '静默暗哨追踪动向',
                desc: '感知判定 → 摸清外围异动并挖出逼近线索，下次袭击威胁 -2',
                effects: { morale: 1, raidWeaken: 2 },
                check: {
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
                cost: { medicine: 1 },
                effects: { morale: 4, spawnVisitor: { initialFavor: 18, sourceNote: '南门救治伤员' } },
            },
            {
                id: 'give_food',
                label: '递上口粮指明安全路',
                desc: '口粮 -2 → 士气 +2、废铁 +2（对方以零件致谢）',
                cost: { food: 2 },
                effects: { resources: { scrap: 2 }, morale: 2 },
            },
            {
                id: 'turn_away',
                label: '紧闭栅门戒备驱离',
                desc: '零消耗 → 规避隐患，士气 -2',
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
                cost: { water: 2 },
                effects: { morale: 2 },
            },
            {
                id: 'pull_logs',
                label: '抢搬外层干柴隔离',
                desc: '零消耗 → 烧损木材 -2，士气 +1',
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
                effects: { resources: { scrap: 3 }, morale: 4 },
            },
            {
                id: 'bribe_intel',
                label: '周旋套取外围风声',
                desc: '口粮 -3 · 魅力判定 → 摸清进攻路线并套出逼近危机线索',
                cost: { food: 3 },
                effects: { raidWeaken: 5, morale: 1 },
                check: {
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
                cost: { medicine: 1 },
                effects: { resources: { water: 5 }, morale: 3 },
            },
            {
                id: 'boil_wood',
                label: '生火煮沸沉淀过滤',
                desc: '木材 -3 → 净水 +3、士气 +1',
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
                cost: { wood: 3, scrap: 2 },
                effects: { morale: 4, craftItem: 'caltrops' },
            },
            {
                id: 'tarp_cover',
                label: '拉帆布简易防雨',
                desc: '木材 -1 → 平安度过暴雨',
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
                cost: { food: 2, water: 2 },
                effects: { morale: 4, spawnVisitor: { initialFavor: 16, sourceNote: '风沙夜收留旅人' } },
            },
            {
                id: 'trade_shelter',
                label: '以避风换取废墟废料',
                desc: '净水 -1 → 废铁 +4、木材 +3',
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
                effects: { favorDelta: 4, morale: 2 },
            },
            {
                id: 'share_ration',
                label: '顺手分份加餐干粮',
                desc: '口粮 -1 → 对方好感 +7、营地士气 +3',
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
                effects: { resources: { scrap: 3 }, favorDelta: 4 },
            },
            {
                id: 'gift_keep',
                label: '让对方留作纪念',
                desc: '零消耗 → 对方好感 +6、营地士气 +2',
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
                effects: { favorDelta: 5, morale: 3 },
                check: {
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
                effects: { raidWeaken: 4, morale: 2 },
                check: {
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
                cost: { water: 1 },
                effects: { morale: 2, spawnVisitor: { initialFavor: 15, sourceNote: '电台呼号引导' } },
            },
            {
                id: 'strip_radio',
                label: '拆解备用电子元件',
                desc: '零消耗 → 废铁 +4、电力 +1',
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
                cost: { scrap: 4 },
                effects: { resources: { medicine: 2 } },
            },
            {
                id: 'buy_rations',
                label: '以木材换购口粮净水',
                desc: '木材 -4 → 口粮 +4、净水 +3',
                cost: { wood: 4 },
                effects: { resources: { food: 4, water: 3 } },
            },
            {
                id: 'buy_intel',
                label: '老练议价套取荒原情报',
                desc: '口粮 -2 · 魅力判定 → 套出外围逼近线索，下次袭击威胁 -5',
                cost: { food: 2 },
                effects: { raidWeaken: 5, morale: 2 },
                check: {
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
                cost: { food: 2, scrap: 2 },
                effects: { raidWeaken: 6, morale: 3 },
            },
            {
                id: 'trade_stim',
                label: '换购一支军用肾上腺素针',
                desc: '废铁 -3 → 获「肾上腺素针×1」入战术包',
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
                effects: { craftItem: 'frag_grenade', resources: { scrap: 2 } },
            },
            {
                id: 'salvage_all',
                label: '全套拆作营地建材',
                desc: '零消耗 → 废铁 +5、木材 +3',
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
                cost: { scrap: 3 },
                effects: { resources: { power: 2 }, morale: 2, spawnVisitor: { initialFavor: 16, sourceNote: '营火结识技师' } },
            },
            {
                id: 'trade_smoke',
                label: '以口粮换取烟雾遮蔽弹',
                desc: '口粮 -2 → 获「烟雾遮蔽弹×1」入战术包',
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
                cost: { food: 1, water: 1 },
                effects: { allMemberFavorDelta: 4, morale: 5 },
            },
            {
                id: 'patrol_logs',
                label: '顺路巡逻整理外围柴垛',
                desc: '零消耗 → 木材 +2、营地士气 +2',
                effects: { resources: { wood: 2 }, morale: 2 },
            },
        ],
    },
]);

const ALL_TEMPLATES_BY_CODE = Object.freeze(
    Object.fromEntries(
        [...URGENT_TEMPLATES, ...NPC_VISIT_TEMPLATES, ...ANOMALY_TEMPLATES].map((t) => [t.code, t]),
    ),
);

export const SPECIAL_EVENT_TEMPLATE_COUNT = Object.keys(ALL_TEMPLATES_BY_CODE).length;

export function getEventChoices(ev) {
    if (!ev) return [];
    if (Array.isArray(ev.choices) && ev.choices.length) return ev.choices;
    const tpl = ALL_TEMPLATES_BY_CODE[ev.code];
    return Array.isArray(tpl?.choices) ? tpl.choices : [];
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

export function listActiveSpecialEvents(state) {
    return Object.values(state?.events?.byId || {}).filter((ev) => ev && ev.status === 'active');
}

// 每日按确定性概率刷新 0~1 个特殊地图气泡事件
export function rollDailySpecialEvent(state, config, { sessionId = 'default', day = 1, force = false } = {}) {
    if (!state || !state.camp || state.camp.established === false) return null;
    if (!state.events) state.events = createInitialEventsState();
    const targetDay = Math.max(1, Number(day) || state.clock?.day || 1);
    if (state.events.spawnedDays.includes(targetDay)) return null;
    state.events.spawnedDays.push(targetDay);

    // 若当天已有未处理的活跃特殊气泡，不堆叠过多干扰
    const existingActive = listActiveSpecialEvents(state);
    if (existingActive.length >= 2) return null;

    const rand = createPrng(`special-event|${sessionId}|day-${targetDay}`);
    // 每天约 68% 概率触发特殊气泡；第 2 天保底刷出 1 个以便体验鲜活营地
    const roll = rand();
    const shouldSpawn = force || targetDay === 2 || roll < 0.68;
    if (!shouldSpawn) return null;

    const outIds = getActiveExpeditionMemberSet(state);
    const presentNpcs = Object.values(state.survivors?.byId || {}).filter(
        (s) => s && s.id !== 'lead' && (s.status === 'member' || s.status === 'wild') && !outIds.has(s.id),
    );

    const kindRoll = rand();
    let kind = 'urgent';
    if (presentNpcs.length > 0 && kindRoll < 0.28) kind = 'npc_visit';
    else if (kindRoll < 0.66) kind = 'urgent';
    else kind = 'anomaly';

    const eventId = `ev_d${targetDay}_${kind}_${Math.floor(rand() * 9000 + 1000)}`;
    let record;

    if (kind === 'npc_visit' && presentNpcs.length > 0) {
        const npc = presentNpcs[Math.floor(rand() * presentNpcs.length) % presentNpcs.length];
        const tpl = NPC_VISIT_TEMPLATES[Math.floor(rand() * NPC_VISIT_TEMPLATES.length) % NPC_VISIT_TEMPLATES.length];
        const npcName = npc.name || npc.id;
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'npc_visit',
            code: tpl.code,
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
    } else if (kind === 'anomaly') {
        const tpl = ANOMALY_TEMPLATES[Math.floor(rand() * ANOMALY_TEMPLATES.length) % ANOMALY_TEMPLATES.length];
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'anomaly',
            code: tpl.code,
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
        const tpl = URGENT_TEMPLATES[Math.floor(rand() * URGENT_TEMPLATES.length) % URGENT_TEMPLATES.length];
        record = {
            id: eventId,
            day: targetDay,
            expiresDay: targetDay,
            kind: 'urgent',
            code: tpl.code,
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

// Phase 5：零等待多选事件决策结算（event-resolve op）
export function applyEventResolveOp(state, config, op, ctx = {}) {
    if (!state.events) state.events = createInitialEventsState();
    const ev = state.events.byId[op.eventId];
    if (!ev) return { ok: false, reason: 'event-not-found', message: `特殊事件不存在：${op.eventId}` };
    if (ev.status !== 'active') return { ok: true, event: ev, alreadyHandled: true };

    const choices = getEventChoices(ev);
    const choice = choices.find((c) => c.id === op.choiceId) || null;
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
        camp.morale = Math.max(0, Math.min(100, Math.round((Number(camp.morale) || 60) + mDelta)));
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
    if (eff.spawnVisitor) {
        spawnedVisitor = spawnWastelandVisitor(state, config, {
            seed: `ev-vis|${ev.id}|${choice.id}`,
            initialFavor: Number(eff.spawnVisitor.initialFavor) || 15,
            sourceNote: eff.spawnVisitor.sourceNote || ev.title,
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
    const baseOutcomeText = checkFailed
        ? String(choice.check?.failOutcomeText || `尝试「${choice.label}」时未能如愿，只得草草收场。`).trim()
        : String(choice.outcomeText || (clueUnlocked ? clueTextUnlocked : '')).trim();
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
        outcome: checkFailed ? 'check_failed' : 'resolved',
        tags: ['即时决策', ...(checkOutcome ? [checkOutcome.outcomeBadge] : []), ev.kind === 'urgent' ? '突发险情' : (ev.kind === 'npc_visit' ? '同伴往来' : '营地事件')],
        source: ev.aiGenerated ? 'ai-director-event' : 'special-event',
    });

    return { ok: true, event: ev, choice, impactText, outcomeText: ev.outcomeText, spawnedVisitor, checkOutcome };
}

// 注入 AI 静默导演预生成的动态事件（确定性落盘，可无缝替代当日尚未触碰的静态占位事件）
export function applyEventSpawnOp(state, op, ctx = {}) {
    if (!state || !state.camp) return { ok: false, reason: 'camp-unavailable', message: '营地尚未建立' };
    if (!state.events) state.events = createInitialEventsState();
    const targetDay = Math.max(1, Number(op.day) || state.clock?.day || 1);
    if (state.events.byId[op.eventId]) {
        return { ok: true, event: state.events.byId[op.eventId], alreadySpawned: true };
    }

    // 若当日刚刚随出过一条未触碰的静态模板事件，优先由这条贴合前文记忆的 AI 动态事件取代，避免同日气泡堆叠
    for (const [existingId, existingEv] of Object.entries(state.events.byId)) {
        if (existingEv && !existingEv.aiGenerated && existingEv.status === 'active' && Number(existingEv.day) === targetDay) {
            delete state.events.byId[existingId];
        }
    }

    if (!state.events.spawnedDays.includes(targetDay)) {
        state.events.spawnedDays.push(targetDay);
    }

    const record = {
        id: op.eventId,
        day: targetDay,
        expiresDay: targetDay,
        kind: op.kind || 'anomaly',
        code: 'ai_director',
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

function isProtagonistAwayOnExpedition(state) {
    return Object.values(state?.expeditions?.byId || {}).some(
        (exp) => exp && exp.status === 'active' && (exp.mode === 'led' || (Array.isArray(exp.squad) && exp.squad.includes('lead'))),
    );
}

// 主角不在据点（外出探险）期间：留守且符合特质的 NPC 会按自主行为算法主动上前处理突发事件，结果完整落账并记入纪要
export function settleLeadAwayAutonomousEvents(state, config, { sessionId = 'default', getAbilityScore = null } = {}) {
    if (!state?.events?.byId || !isProtagonistAwayOnExpedition(state)) return [];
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
    const settled = [];
    const leadAway = isProtagonistAwayOnExpedition(state);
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
    if (ev.status !== 'active') return { ok: true, event: ev, alreadyHandled: true };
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
        triggerReason: isProtagonistAwayOnExpedition(state) ? 'lead-away' : 'unhandled',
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

export function applyBodyEventResolveTags(state, tags) {
    if (!state?.events?.byId) return { resolved: [] };
    const resolved = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
        if (!tag || tag.kind !== 'event-resolve') continue;
        const [eventId, note = ''] = tag.parts || [];
        const ev = state.events.byId[eventId]
            || Object.values(state.events.byId).find((x) => x.status === 'active' && (x.title === eventId || x.badgeLabel === eventId));
        if (!ev) continue;
        ev.status = 'resolved';
        ev.resolution = note || '正文已处理';
        resolved.push(ev.id);
    }
    return { resolved };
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
        event?.memoryHook ? `关联前文伏笔：${event.memoryHook}` : '',
        `营地士气：${camp?.morale ?? 60}/100`,
        targetNpc ? `关联角色：${targetNpc.name}（${targetNpc.roleTitle || '幸存者'}，好感 ${targetNpc.dims?.好感 ?? 0}${targetNpc.appearance ? `；外貌着装：${targetNpc.appearance}` : ''}）` : '',
        nearbyList.length ? `周围不远处还有其他人在场：${nearbyList.map((s) => `${s.name}（${s.roleTitle || '幸存者'}${s.appearance ? `，${s.appearance.slice(0, 42)}` : ''}）`).join('、')}，若有动静可能自然凑过来搭话或帮忙。` : '',
        recalledChroniclesPrompt || '',
        '请以 IGS 舞台剧本格式展开该特殊事件的交互经过，并在文末附带实际发生的结果标签：[surv:event-resolve|' + (event?.id || 'event') + '|简短结果]、[surv:chronicle|简短纪要标题|一句话核心概要|经过详情（2~3句）|物资与关系变动]，如有数值变动按需附 [surv:favor|角色名|上升/大涨/下降|原因]、[surv:res|资源|±数量|原因]、[surv:morale|±数值|原因]。',
    ].filter(Boolean);

    return lines.join('\n');
}
