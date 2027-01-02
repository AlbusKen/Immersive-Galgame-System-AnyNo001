// 未知威胁迷雾（动态 1~9 条线索：0/N → N/N）+ 深度见招拆招反制布置 + 实时作业队列 + 设施耐久纯函数引擎（M1 核心）
// 设计原则：
// 1. 察觉前不生成任何预警或可见痕迹；抵达时才揭示无预兆危机。
// 2. 线索总量 maxIntel 按事件/威胁体量由 AI 或规模动态定为 1~9（小型急患 1~2 条、中型 3~5 条、大型尸潮/总攻 6~9 条）；
// 3. 玩家必须通过和专长幸存者闲聊、IGS 剧情追问、外勤物证、或主动侦查（60s 作业）逐步撕开迷雾；
// 4. 10 项针对性反制布置全部走真实作业队列（30s~60s，与现游同步时钟联动，且点「休整/结束今日」完全等价）；
// 5. 严禁导入 visual / host / core，绝不调用 Date.now()，100% 确定性回放兼容。

import { createSeededRng, hashSeed32 } from './seeded-rng.js';
import { resolveCampResourceId } from './camp-resources.js';
import { activeSquadIds } from './camp-presence.js';
import { isUnderTreatment } from './injury-care.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { resolveSurvivorSpecialties } from './specialty-bonuses.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { MINUTES_PER_SLOT, workMinutesLeft } from './clock.js';
import { formatSlotsAndRealTime } from './realtime-clock-engine.js';
import { DEFAULT_REALTIME_DAY_MS } from './world-clock-sync.js';

export const THREAT_ARCHETYPES = Object.freeze({
    acid_rain: Object.freeze({
        id: 'acid_rain',
        categoryLabel: '腐蚀性酸雨 / 毒雾天灾',
        shortCategory: '酸雨毒雾',
        isCombatThreat: false,
        defaultCounters: ['acid_tarps', 'charcoal_filter', 'gasmask_serum'],
        defaultWeakness: '防酸油布封顶可保农田与屋顶，活性炭滤芯可防井水变毒，防毒面具护住户外人员。',
        deskIcon: '雨',
    }),
    deep_freeze: Object.freeze({
        id: 'deep_freeze',
        categoryLabel: '血雾极寒 / 暴风霜冻',
        shortCategory: '极寒霜冻',
        isCombatThreat: false,
        defaultCounters: ['hearth_bellows', 'thermal_curtains'],
        defaultWeakness: '火塘鼓风旺火扩大热圈，宿舍与农牧棚加挂保温棉帘可大幅免除冻损与冻伤。',
        deskIcon: '寒',
    }),
    zombie_horde: Object.freeze({
        id: 'zombie_horde',
        categoryLabel: '丧尸尸潮 / 特殊感染者',
        shortCategory: '丧尸尸潮',
        isCombatThreat: true,
        defaultCounters: ['silent_lockdown', 'flame_barrels', 'gasmask_serum'],
        defaultWeakness: '静默控噪可削减尸群规模，墙外火油桶与铁蒺藜可重创尸群，防毒面具防酸液喷吐。',
        deskIcon: '尸',
    }),
    mutant_beasts: Object.freeze({
        id: 'mutant_beasts',
        categoryLabel: '变异兽群夜袭（腐狼 / 铁甲巨彘 / 毒蝎）',
        shortCategory: '变异兽袭',
        isCombatThreat: true,
        defaultCounters: ['beast_traps_bait', 'spotlight_torches', 'gasmask_serum'],
        defaultWeakness: '强光火把阵能驱散盲区并致盲腐狼，捕兽铁夹与血饵可设伏反杀暴赚兽肉与硬皮。',
        deskIcon: '兽',
    }),
    raider_ambush: Object.freeze({
        id: 'raider_ambush',
        categoryLabel: '铁锈帮掠夺者 / 血雾狂徒',
        shortCategory: '武装掠夺',
        isCombatThreat: true,
        defaultCounters: ['cellar_stash', 'flame_barrels', 'spotlight_torches'],
        defaultWeakness: '地窖暗仓藏货加绊雷警报可破暗算，强光照明消除偷袭先手，墙外火油桶打乱敌阵。',
        deskIcon: '匪',
    }),
    camp_hazard: Object.freeze({
        id: 'camp_hazard',
        categoryLabel: '营地内部灾害（失火 / 腐气瘟疫）',
        shortCategory: '营内急患',
        isCombatThreat: false,
        defaultCounters: ['charcoal_filter', 'gasmask_serum', 'acid_tarps'],
        defaultWeakness: '提前蓄水滤清与隔离消毒可零损压灭苗头，放任不管将连片焚毁设施或引发传染。',
        deskIcon: '灾',
    }),
});

export const SUPPORTED_THREAT_ARCHETYPES = Object.freeze(Object.keys(THREAT_ARCHETYPES));

function zone(key, label, xPct, yPct, maxPreps, allowedPreps, skills) {
    return Object.freeze({ key, label, xPct, yPct, maxPreps, allowedPreps: Object.freeze(allowedPreps), skills });
}

function commandMode(actionLabel, modeTitle, zones, stances) {
    return Object.freeze({ actionLabel, modeTitle, zones: Object.freeze(zones),
        stances: Object.freeze(Object.entries(stances).map(([key, label]) => Object.freeze({ key, label }))) });
}

export const THREAT_COMMAND_MODES = Object.freeze({
    combat: commandMode('布防', '战备布防', [
        zone('frontline', '正面防线', 52, 32, 2, ['flame_barrels', 'spotlight_torches', 'gasmask_serum', 'silent_lockdown'], ['scout', 'fighter', 'engineer']),
        zone('outer_ambush', '外环伏击', 42, 54, 2, ['beast_traps_bait', 'flame_barrels', 'spotlight_torches', 'cellar_stash'], ['scout', 'fighter', 'engineer']),
        zone('inner_keep', '内院退守', 62, 59, 1, ['cellar_stash', 'gasmask_serum', 'silent_lockdown'], ['medic', 'engineer']),
    ], { hold_line: '死守阵地', lure_ambush: '诱敌伏击', silent_evade: '静默避锋' }),
    disaster: commandMode('防灾', '防灾备荒', [
        zone('water_farm', '农田水源', 42, 42, 2, ['acid_tarps', 'charcoal_filter', 'thermal_curtains'], ['farmer', 'engineer']),
        zone('shelter_core', '居所火塘', 60, 36, 2, ['hearth_bellows', 'thermal_curtains', 'gasmask_serum', 'acid_tarps'], ['medic', 'engineer']),
        zone('workshop_yard', '工棚库房', 54, 61, 1, ['acid_tarps', 'thermal_curtains', 'charcoal_filter'], ['engineer', 'farmer']),
    ], { protect_yield: '死保农牧水源', shelter_people: '封棚保人', early_harvest: '提前抢收止损' }),
    hazard: commandMode('抢险', '应急排查', [
        zone('quarantine_ward', '隔离医护', 61, 43, 2, ['gasmask_serum', 'charcoal_filter'], ['medic']),
        zone('power_hearth', '线路火源', 44, 35, 2, ['acid_tarps', 'charcoal_filter', 'hearth_bellows'], ['engineer']),
        zone('storage_yard', '仓储备料', 48, 60, 1, ['charcoal_filter', 'cellar_stash', 'acid_tarps'], ['engineer', 'farmer']),
    ], { strict_quarantine: '严格隔离控损', repair_in_place: '边修边产', public_reassure: '公开安抚稳士气' }),
    unknown: commandMode('应对', '异常应对', [], {}),
});

const allZones = Object.values(THREAT_COMMAND_MODES).flatMap(mode => mode.zones);

function archetypeMode(archetype) {
    if (THREAT_ARCHETYPES[archetype]?.isCombatThreat) return 'combat';
    if (archetype === 'acid_rain' || archetype === 'deep_freeze') return 'disaster';
    return archetype === 'camp_hazard' ? 'hazard' : 'unknown';
}

export function resolveThreatResponseMode(threat) {
    const intel = Number(threat?.intelLevel) || 0;
    if (!threat || threat.status === 'resolved' || (intel <= 0 && threat.status !== 'arrived')) return 'hidden';
    if (threat.status === 'approaching' && intel === 1 && threat.maxIntel >= 5) return 'unknown';
    return archetypeMode(threat.archetype);
}

const skillPatterns = {
    medic: /医|药师|急救|护理|卫生员|medic|triage|heal/i,
    farmer: /农|种植|园艺|菜圃|耕作|畜牧|farm|garden|agricultur/i,
    engineer: /工程|工兵|木工|木匠|机修|维修|电工|检修|机械|焊工|engineer|carpent|repair|construction/i,
    scout: /侦察|侦查|斥候|哨|猎人|老兵|向导|scout|recon|veteran/i,
    fighter: /老兵|安保|警卫|守卫|军人|战士|主力|退役|护卫|veteran|security|guard|combat|soldier/i,
};

const perimeter = { skills: ['scout', 'fighter'], facilities: ['watchtower', 'wall'] };
export const THREAT_EXPERT_SPECIALTIES = Object.freeze({
    acid_rain: { skills: ['medic', 'farmer'], facilities: ['well', 'garden', 'farm', 'water_tower'] },
    deep_freeze: { skills: ['engineer'], facilities: ['hearth', 'core-fire', 'salvage_shed', 'workshop'] },
    zombie_horde: perimeter, mutant_beasts: perimeter, raider_ambush: perimeter,
    camp_hazard: { skills: ['engineer', 'medic'], facilities: ['salvage_shed', 'workshop', 'medical', 'clinic'] },
});

function threatSkills(npc) {
    if (!npc) return [];
    const specs = resolveSurvivorSpecialties(npc);
    const text = [npc.roleTitle, npc.occupation, npc.role, npc.specialty, npc.tags,
        ...specs.flatMap(s => [s.id, s.name, s.category, ...s.tags])].join(' ');
    return Object.keys(skillPatterns).filter(key => skillPatterns[key].test(text));
}

function eligibleMember(state, id, away = activeSquadIds(state)) {
    const npc = state?.survivors?.byId?.[id];
    return npc?.status === 'member' && !npc.dead && !npc.away && !npc.detained && !away.has(id)
        && !isUnderTreatment(state.camp, id)
        && !state.camp?.intrigue?.detainedIds?.includes(id) ? npc : null;
}

function postFacility(camp, post) {
    const lot = camp?.lots?.[post];
    return lot && (lot.durability ?? 100) > 0 ? lot.building?.buildingId : null;
}

export function isNpcThreatExpert(npc, archetype, state) {
    const rule = THREAT_EXPERT_SPECIALTIES[archetype];
    if (!npc || !rule) return false;
    const post = state?.camp?.assignments?.[npc.id];
    return rule.facilities.includes(postFacility(state?.camp, post)) || threatSkills(npc).some(k => rule.skills.includes(k));
}

// 10 项深度针对性反制布置（按 8 分钟 = 24 小时统一尺子换算：1 时段 = 6 小时 = 120 秒，1 小时 = 20 秒）
export const COUNTER_PREP_CATALOG = Object.freeze([
    {
        id: 'acid_tarps',
        name: '防酸油布封顶',
        shortTag: '护田护屋 · 克酸雨',
        description: '赶制焦油防酸棚布覆盖菜圃与露天设施，阻断强酸腐蚀与作物绝收。',
        cost: { wood: 4, scrap: 2 },
        durationSlots: 0.5, // 3 小时（现实 1 分 00 秒）
        counters: ['acid_rain', 'camp_hazard'],
        combatBonus: '防腐蚀掩体',
    },
    {
        id: 'charcoal_filter',
        name: '活性炭净水滤芯',
        shortTag: '酸雨 / 急患威胁反制，不直接产水',
        description: '酸雨 / 急患威胁反制，不直接产水；为集水井换装多层木炭与砂石滤芯，用于威胁结算时阻断水源污染。',
        cost: { wood: 3, scrap: 3 },
        durationSlots: 0.5, // 3 小时（现实 1 分 00 秒）
        counters: ['acid_rain', 'camp_hazard'],
        combatBonus: '酸雨 / 急患反制加成',
    },
    {
        id: 'hearth_bellows',
        name: '火塘鼓风过载',
        shortTag: '扩暖圈 · 克极寒霜冻',
        description: '加装手摇铁皮鼓风机并备足硬柴，寒潮夜将热圈推至外环，保住全员体温。',
        cost: { wood: 6, scrap: 2 },
        durationSlots: 0.67, // 4 小时（现实 1 分 20 秒）
        counters: ['deep_freeze'],
        combatBonus: '热浪驱寒',
    },
    {
        id: 'thermal_curtains',
        name: '保温棉帘与草垫',
        shortTag: '护居所农牧 · 克霜冻',
        description: '用厚帆布与干草封堵棚屋缝隙与菜圃温床，大幅减缓极寒冻损与夜间掉士气。',
        cost: { wood: 5, food: 2 },
        durationSlots: 0.58, // 3.5 小时（现实 1 分 10 秒）
        counters: ['deep_freeze'],
        combatBonus: '稳固士气',
    },
    {
        id: 'silent_lockdown',
        name: '静默控噪戒严',
        shortTag: '瞬切降噪 · 削减尸潮波次',
        description: '全营熄灭高噪音重工并改低烟暗火，大幅削弱对尸潮的吸引，来袭敌数直接减少！',
        cost: {},
        durationSlots: 0, // 即时切换指令
        instant: true,
        counters: ['zombie_horde'],
        combatBonus: '削减来袭尸群数量 -1',
    },
    {
        id: 'flame_barrels',
        name: '墙外火油桶与铁蒺藜',
        shortTag: '先手重创 · 赐 0费火油王牌卡',
        description: '在围墙外沿埋设钉板与废油燃烧桶，开战先手炸残敌群并塞入 0 费【引燃火油桶】王牌卡！',
        cost: { scrap: 5, wood: 4 },
        durationSlots: 0.5, // 3 小时（现实 1 分 00 秒）
        counters: ['zombie_horde', 'raider_ambush'],
        combatBonus: '开局全体陷阱伤 + 0费【引燃火油桶】',
    },
    {
        id: 'beast_traps_bait',
        name: '捕兽铁夹与血饵设伏',
        shortTag: '反杀变异兽 · 获 0费血饵王牌卡',
        description: '在农牧外沿布下弹簧铁夹与诱兽血饵，开战削残变异兽，胜后额外割回大批兽肉与硬皮！',
        cost: { scrap: 4, food: 3 },
        durationSlots: 0.5, // 3 小时（现实 1 分 00 秒）
        counters: ['mutant_beasts'],
        combatBonus: '开局陷阱破甲 + 0费【血饵反杀】 + 胜后丰厚猎获',
    },
    {
        id: 'spotlight_torches',
        name: '强光火把防线',
        shortTag: '破夜袭盲区 · 获 0费强光王牌卡',
        description: '沿外环架设反射镜探照灯与浸油火把，彻底驱散【漆黑盲区】诅咒并致盲夜袭敌人！',
        cost: { wood: 5, scrap: 2 },
        durationSlots: 0.33, // 2 小时（现实 40 秒）
        counters: ['mutant_beasts', 'raider_ambush'],
        combatBonus: '免疫漆黑盲区 + 0费【强光致盲】',
    },
    {
        id: 'gasmask_serum',
        name: '防毒面具与抗毒血清',
        shortTag: '免疫毒雾/酸液 · 防感染',
        description: '赶制滤毒面罩并配好草药抗毒血清，完全免疫【腐蚀浓雾】废牌与酸液/毒蝎侵蚀！',
        cost: { medicine: 2, scrap: 3 },
        durationSlots: 0.5, // 3 小时（现实 1 分 00 秒）
        counters: ['acid_rain', 'zombie_horde', 'mutant_beasts', 'camp_hazard'],
        combatBonus: '免疫腐蚀浓雾废牌 + 防化护盾',
    },
    {
        id: 'cellar_stash',
        name: '暗仓藏货与绊雷警报',
        shortTag: '防洗劫 · 获 0费绊雷王牌卡',
        description: '将贵重粮药转入砖窑暗格并在必经之路布设拉弦绊雷，开战重创领头劫匪且保住库存！',
        cost: { wood: 4, scrap: 4 },
        durationSlots: 0.42, // 2.5 小时（现实 50 秒）
        counters: ['raider_ambush'],
        combatBonus: '防掠夺损失 + 0费【绊雷伏击】',
    },
]);

export const SUPPORTED_COUNTER_PREP_IDS = Object.freeze(COUNTER_PREP_CATALOG.map((c) => c.id));

export function getCounterPrepDef(prepId) {
    return COUNTER_PREP_CATALOG.find((c) => c.id === prepId) || null;
}

export function createInitialThreatState() {
    return {
        active: null,
        history: [],
        lastPlannedDay: 0,
        lastResolution: null,
    };
}

export function ensureLotsDurability(camp) {
    if (!camp || typeof camp !== 'object') return;
    camp.defensePlan ??= { stance: null, zones: {} };
    for (const lot of Object.values(camp.lots || {})) {
        if (!lot) continue;
        if (!Number.isFinite(Number(lot.durability))) {
            lot.durability = 100;
        }
    }
    if (!Array.isArray(camp.deployedPreps)) camp.deployedPreps = [];
    if (!Array.isArray(camp.workQueue)) camp.workQueue = [];
}

function zoneState(camp, key) {
    return camp.defensePlan.zones[key] ??= { survivorId: null, preps: [] };
}

// 旧战斗入口仅有 camp，保留指派时匹配的专长；结算和新入口按实时在营名单复核。
export function getThreatCommandState(threat, camp, state) {
    const responseMode = resolveThreatResponseMode(threat);
    const mode = THREAT_COMMAND_MODES[responseMode];
    const plan = camp?.defensePlan;
    const activeStance = mode?.stances.find(s => s.key === plan?.stance)?.key ?? null;
    const zones = (mode?.zones || []).map(def => {
        const entry = plan?.zones?.[def.key];
        let survivorId = entry?.survivorId ?? null;
        let matchedSkills = entry?.matchedSkills || [];
        if (state && survivorId) {
            const member = eligibleMember(state, survivorId);
            if (!member) survivorId = null;
            matchedSkills = threatSkills(member).filter(k => def.skills.includes(k));
        }
        const preps = (entry?.preps || []).filter(id => def.allowedPreps.includes(id) && camp.deployedPreps?.includes(id));
        return { ...def, survivorId, matchedSkills, preps };
    });
    return { responseMode, activeStance, zones };
}

export function applyCampDefensePlanOp(state, op) {
    const camp = state?.camp;
    const active = state?.threat?.active;
    if (!camp || active?.status !== 'approaching') return { ok: false, reason: 'no-approaching-threat' };
    const mode = THREAT_COMMAND_MODES[resolveThreatResponseMode(active)];
    if (!mode?.zones.length) return { ok: false, reason: 'threat-unidentified' };
    ensureLotsDurability(camp);
    const plan = camp.defensePlan;
    if (op.action === 'set-stance') {
        if (!mode.stances.some(s => s.key === op.stance)) return { ok: false, reason: 'invalid-stance' };
        plan.stance = op.stance;
        // 只登记一次，统一在该威胁结算时按资源上限入账。
        if (op.stance === 'early_harvest') active.earlyHarvest = true;
        return { ok: true, stance: plan.stance };
    }
    const zone = mode.zones.find(z => z.key === op.zoneKey);
    if (!zone) return { ok: false, reason: 'invalid-zone' };
    const assign = op.action === 'assign-zone';
    if (!assign && op.action !== 'unassign-zone') return { ok: false, reason: 'invalid-action' };
    const npc = assign && eligibleMember(state, op.survivorId);
    if (assign && !npc) return { ok: false, reason: 'survivor-unavailable' };
    if (assign) {
        for (const entry of Object.values(plan.zones)) {
            if (entry.survivorId === op.survivorId) {
                entry.survivorId = null;
                delete entry.matchedSkills;
            }
        }
    }
    const entry = zoneState(camp, zone.key);
    entry.survivorId = assign ? op.survivorId : null;
    if (assign) entry.matchedSkills = threatSkills(npc).filter(k => zone.skills.includes(k));
    else delete entry.matchedSkills;
    return { ok: true, zoneKey: zone.key, survivorId: entry.survivorId };
}

function selectPrepZone(state, targetId, zoneKey) {
    const { camp } = state;
    const active = state.threat?.active;
    const mode = THREAT_COMMAND_MODES[resolveThreatResponseMode(active)];
    // 无防区的旧指令可以预置其他大类工事，不因当前危机隐藏或缺席而失效。
    const candidates = zoneKey !== undefined ? (active?.status === 'approaching' ? mode?.zones || [] : [])
        : THREAT_COMMAND_MODES[archetypeMode(active?.archetype)].zones;
    let compatible = candidates.filter(z => (zoneKey === undefined || z.key === zoneKey) && z.allowedPreps.includes(targetId));
    if (!compatible.length && zoneKey === undefined) compatible = allZones.filter(z => z.allowedPreps.includes(targetId));
    if (!compatible.length) return { ok: false, reason: 'incompatible-zone' };
    for (const z of compatible) {
        const used = camp.defensePlan.zones[z.key]?.preps?.length || 0;
        const queued = camp.workQueue.filter(j => j?.status === 'running' && j.kind === 'prep' && j.zoneKey === z.key).length;
        if (used + queued < z.maxPreps) return { ok: true, zoneKey: z.key };
    }
    return { ok: false, reason: 'zone-full', message: '该区工事槽位已满' };
}

function deployPrep(camp, id, zoneKey) {
    if (!camp.deployedPreps.includes(id)) camp.deployedPreps.push(id);
    if (zoneKey) {
        const entry = zoneState(camp, zoneKey);
        if (!entry.preps.includes(id)) entry.preps.push(id);
    }
}

function resolvePrepCost(costObj, camp, config) {
    const out = {};
    for (const [k, v] of Object.entries(costObj || {})) {
        const resId = k === 'medicine'
            ? resolveCampResourceId(camp, config, ['medicine', 'meds'], '药品')
            : k;
        out[resId] = Number(v) || 0;
    }
    return out;
}

// 确定性兜底未知威胁生成器（当离线或尚未收到 AI 世界导演计划时自动无缝兜底；AI 上线后可随时写入自定义压境威胁）
const FALLBACK_THREAT_SEEDS = Object.freeze([
    {
        archetype: 'mutant_beasts',
        title: '灰皮腐狼群夜袭',
        omen: '林间飞鸟绝迹，入夜后东侧荒地隐约飘来腥锈味与低沉喘息……',
        targetLabel: '外环菜圃与棚屋边缘',
        severity: 22,
        weaknessText: '腐狼畏惧强光照明与血饵铁夹陷阱；若在漆黑中盲目接战极易遭扑咬重伤。',
        clueBank: [
            { channel: 'npc-chat', specialty: 'scout', text: '巡逻踩到一串带黑绿腐液的三趾兽印，看步距是一群饿红眼的灰皮腐狼正绕着营地踩点。' },
            { channel: 'recon', specialty: 'watch', text: '外环铁丝网挂着成撮灰黑鬃毛，它们显然盯上了气味最浓的菜圃与东侧外环。' },
            { channel: 'igs-event', specialty: 'any', text: '仔细比对痕迹确认：这群腐狼专趁黑夜扑袭，但极怕强光火把阵，且会被血饵引上捕兽铁夹！' },
        ],
    },
    {
        archetype: 'acid_rain',
        title: '黄绿强酸腐蚀暴雨',
        omen: '天际堆积着发绿的铁灰云团，集水井打上来的井水隐约带着发涩的金属焦味……',
        targetLabel: '菜圃、集水井与露天屋顶',
        severity: 24,
        weaknessText: '防酸油布可护住菜圃与屋顶，活性炭滤芯能防止水井中毒并反蓄净水，防毒面具防酸雾灼肺。',
        clueBank: [
            { channel: 'npc-chat', specialty: 'medic', text: '试过井边积水，酸得发舌——北边飘来的不是普通暴雨，是能啃穿铁皮与菜苗的腐蚀酸雨！' },
            { channel: 'recon', specialty: 'watch', text: '高处望去，酸云正压向砖窑，露天菜圃、集水井和拆柴棚屋顶都将首当其冲。' },
            { channel: 'igs-event', specialty: 'any', text: '老手提醒：若不提前盖油布、换炭芯、备面罩，这场酸雨能让户外设施耐久暴跌、井水彻底变毒！' },
        ],
    },
    {
        archetype: 'zombie_horde',
        title: '游荡尸群与酸液感染者压境',
        omen: '旧国道方向传来断续拖沓的脚步与金属刮擦声，营地里的狗毛全炸了起来……',
        targetLabel: '锈铁围墙正面与外环阵地',
        severity: 26,
        weaknessText: '静默控噪可甩开近半尸群；墙外火油桶铁蒺藜能烧残先头腐尸；防毒面具防酸液喷吐。',
        clueBank: [
            { channel: 'npc-chat', specialty: 'engineer', text: '这动静不是野兽，是旧高速那边游荡过来的腐尸群，听着还混着吐酸水的畸变感染者！' },
            { channel: 'recon', specialty: 'watch', text: '望远镜看清了：黑压压的尸群正被营地烟火与敲打声吸引，直扑围墙正面。' },
            { channel: 'igs-event', specialty: 'any', text: '老兵指出破局点：立刻开启静默控噪少引尸群，在墙外埋火油桶铁蒺藜，守卫务必配防毒面具！' },
        ],
    },
    {
        archetype: 'deep_freeze',
        title: '血雾极寒霜冻寒潮',
        omen: '气温正反常骤降，砖窑外墙结出一层暗红霜花，哈气瞬间成冰……',
        targetLabel: '外环农田与帐篷居所',
        severity: 23,
        weaknessText: '火塘加装鼓风机切旺火过载，配合宿舍/农田保温棉帘，才能扛住极寒不冻毁庄稼与伤员。',
        clueBank: [
            { channel: 'npc-chat', specialty: 'engineer', text: '老砖窑烟囱倒灌冷风，气压骤降得吓人——一场要命的血雾极寒霜冻马上砸下来！' },
            { channel: 'recon', specialty: 'watch', text: '北坡林线已经全白，这股寒潮专冻火塘热圈以外的菜圃与单薄帆布帐篷。' },
            { channel: 'igs-event', specialty: 'any', text: '必须提前装鼓风机猛烧旺火并挂满保温棉帘，否则明早外环庄稼冻绝、半数人冻伤瘫痪！' },
        ],
    },
    {
        archetype: 'raider_ambush',
        title: '铁锈帮摸黑踩点掠夺',
        omen: '黄昏时分远山坡闪过两下望远镜反光，随后林间多了几枚带锈铁印记的烟头……',
        targetLabel: '物资库房与外环防线',
        severity: 25,
        weaknessText: '把稀缺药粮转入暗仓并埋设绊雷警报，再架起强光火把破除偷袭先手，即可反制劫匪。',
        clueBank: [
            { channel: 'npc-chat', specialty: 'scout', text: '那些烟头是用废报纸卷的劣质旱烟——铁锈帮的探子已经摸到砖窑外围踩点，准备趁夜下手！' },
            { channel: 'recon', specialty: 'watch', text: '他们人手不多但心黑手辣，显然冲着咱们的粮仓、药箱和拆柴场工具来的。' },
            { channel: 'igs-event', specialty: 'any', text: '截获的消息坐实：劫匪习惯摸黑突袭，提前暗仓藏货+墙外绊雷+强光火把阵能把他们炸个措手不及！' },
        ],
    },
]);

export function clampMaxIntel(raw, severity = 22) {
    const n = Math.round(Number(raw));
    if (Number.isInteger(n) && n >= 1 && n <= 9) return n;
    const sev = Number(severity) || 22;
    if (sev <= 16) return 1;
    if (sev <= 20) return 2;
    if (sev <= 25) return 3;
    if (sev <= 31) return 5;
    if (sev <= 38) return 7;
    return 9;
}

// 按情报完成占比动态划分 4 阶揭盲阶段（适配任意 1~9 条线索总量）：
// stage 0: 完全未知 (0%)；stage 1: 疑似大类 (>0%)；stage 2: 锁定真名与靶心 (>=55% 或仅差1条)；stage 3: 完全识破 (100%)
export function computeIntelStage(intelLevel, maxIntel = 3) {
    const maxN = clampMaxIntel(maxIntel, 22);
    const cur = Math.max(0, Math.min(maxN, Math.round(Number(intelLevel) || 0)));
    if (cur <= 0) return { stage: 0, intelLevel: 0, maxIntel: maxN, ratio: 0 };
    if (cur >= maxN) return { stage: 3, intelLevel: maxN, maxIntel: maxN, ratio: 1 };
    const ratio = cur / maxN;
    const stage = (ratio >= 0.55 || (maxN >= 2 && cur >= maxN - 1)) ? 2 : 1;
    return { stage, intelLevel: cur, maxIntel: maxN, ratio: Number(ratio.toFixed(3)) };
}

// 只在排期时读取最新一条仍有效的同源冲突，不叠乘，也不追溯改动已生成的敌情。
export function factionPressure(state, factionId, day = state?.clock?.day || 1) {
    if (!factionId || !state?.eventCallbacks?.length) return null;
    const conflict = state.eventCallbacks.findLast(h => h.factionId === factionId && h.direction
        && day >= h.day && day < h.expiresDay);
    if (!conflict) return null;
    return conflict.direction === '激怒'
        ? { likelihood: 1.6, strength: 1.2 }
        : { likelihood: 0.5, strength: 0.8 };
}

function adjustThreatSeverity(base, pressure) {
    return pressure ? Math.max(10, Math.min(60, Math.round(base * pressure.strength))) : base;
}

export function generateFallbackThreatPlan(state, { sessionId = 'default' } = {}) {
    const day = Math.max(1, Number(state?.clock?.day) || 1);
    const completedCount = Array.isArray(state?.threat?.history) ? state.threat.history.length : 0;
    const rng = createSeededRng(hashSeed32(`${sessionId}|threat_seed|d${day}|c${completedCount}`));
    const lastArchetype = state?.threat?.history?.[completedCount - 1]?.archetype || '';
    const candidates = FALLBACK_THREAT_SEEDS.filter((t) => t.archetype !== lastArchetype);
    const pressure = factionPressure(state, 'raider_ambush', day);
    // 没有修正沿用原来的取样与随机序列，仍排除刚结束的同类危机。
    const pick = pressure
        ? rng.pickWeighted(candidates, t => t.archetype === 'raider_ambush' ? pressure.likelihood : 1)
        : candidates[Math.floor(rng.next() * candidates.length)] || FALLBACK_THREAT_SEEDS[0];
    const arch = THREAT_ARCHETYPES[pick.archetype] || THREAT_ARCHETYPES.mutant_beasts;
    const base = Math.min(54, Math.round(pick.severity + Math.max(0, day - 4) * 0.85 + Math.floor(rng.next() * 7) - 3));
    const severity = adjustThreatSeverity(base, arch.id === 'raider_ambush' ? pressure : null);
    const maxIntel = clampMaxIntel(null, severity);
    const countdownSlots = Math.max(4, Math.min(16, 4 + maxIntel + Math.floor(rng.next() * 3)));
    const builtLotIds = Object.values(state?.camp?.lots || {})
        .filter((l) => l && l.building && l.ring > 0)
        .map((l) => l.id);
    const targetLots = builtLotIds.slice(0, Math.min(2, builtLotIds.length));

    return {
        id: `thr_d${day}_${completedCount + 1}_${hashSeed32(`${sessionId}|${day}|${pick.archetype}`).toString(36).slice(0, 4)}`,
        archetype: arch.id,
        title: pick.title,
        omen: pick.omen,
        targetLabel: pick.targetLabel,
        targetLots,
        severity,
        maxIntel,
        countdownSlots,
        totalSlots: countdownSlots,
        counterIds: [...arch.defaultCounters],
        weaknessText: pick.weaknessText,
        isCombatThreat: arch.isCombatThreat,
        clueBank: pick.clueBank.map((c) => ({ ...c })),
        aiGenerated: false,
        spawnedDay: day,
    };
}

export function getReconCluesCap(maxIntel = 3) {
    const maxN = clampMaxIntel(maxIntel, 22);
    return Math.min(2, Math.max(1, Math.floor(maxN / 2)));
}

// 按压境威胁揭盲阶段与真实类型返回贴合情境的操作按钮文案（0/N 迷雾绝不剧透是否开战，天灾绝不显示「迎击」）
export function getThreatActionLabels(threatHud = null) {
    if (!threatHud) {
        return {
            stripLabel: '布防',
            primaryLabel: '应对',
            secondaryLabel: '',
            showSecondary: false,
            canDirectCombat: false,
            isUnknown: true,
        };
    }
    if (!threatHud.arrived) {
        return {
            stripLabel: null,
            primaryLabel: threatHud.modeTitle || '筹备布防',
            secondaryLabel: '',
            showSecondary: false,
            canDirectCombat: false,
            isUnknown: threatHud.responseMode === 'unknown' || (Number(threatHud.intelStage) || 0) === 0,
        };
    }
    const stage = Number(threatHud.intelStage) || 0;
    if (stage === 0) {
        return {
            stripLabel: '遭遇',
            primaryLabel: '直面遭遇（未侦明 · 可能直接判定）',
            secondaryLabel: '凭现有防线硬扛',
            showSecondary: true,
            canDirectCombat: Boolean(threatHud.isCombatThreat),
            isUnknown: true,
        };
    }
    const arch = String(threatHud.archetype || '');
    if (threatHud.isCombatThreat) {
        if (arch === 'mutant_beasts') {
            return {
                stripLabel: '驱猎',
                primaryLabel: '⚔ 亲赴驱猎',
                secondaryLabel: '依托陷阱驱离',
                showSecondary: true,
                canDirectCombat: true,
                isUnknown: false,
            };
        }
        if (arch === 'raider_ambush') {
            return {
                stripLabel: '交锋',
                primaryLabel: '⚔ 亲自交锋',
                secondaryLabel: '依托工事周旋',
                showSecondary: true,
                canDirectCombat: true,
                isUnknown: false,
            };
        }
        return {
            stripLabel: '迎战',
            primaryLabel: '⚔ 亲率迎战',
            secondaryLabel: '依托防线阻击',
            showSecondary: true,
            canDirectCombat: true,
            isUnknown: false,
        };
    }
    if (arch === 'acid_rain') {
        return {
            stripLabel: '抗灾',
            primaryLabel: '硬抗酸雨',
            secondaryLabel: '',
            showSecondary: false,
            canDirectCombat: false,
            isUnknown: false,
        };
    }
    if (arch === 'deep_freeze') {
        return {
            stripLabel: '御寒',
            primaryLabel: '挺过寒潮',
            secondaryLabel: '',
            showSecondary: false,
            canDirectCombat: false,
            isUnknown: false,
        };
    }
    return {
        stripLabel: '抢险',
        primaryLabel: '紧急抢险',
        secondaryLabel: '',
        showSecondary: false,
        canDirectCombat: false,
        isUnknown: false,
    };
}

// 活跃威胁在营地各实景分区地面留下的实体异常物证（主角必须走近勘查，才能攒齐深层线索）
const THREAT_GROUND_TRACES = Object.freeze({
    acid_rain: Object.freeze([
        {
            key: 'acid_puddle',
            preferredZone: 'kiln_yard',
            xPct: 37,
            yPct: 56,
            label: '泛绿水洼',
            sourceName: '现场水渍勘查',
            clueText: '院角铁皮接到的浅水泛出刺眼黄绿，蘸指微灼——高空正压来腐蚀性酸雨云！',
        },
        {
            key: 'acid_leaf',
            preferredZone: 'farm_slope',
            xPct: 42,
            yPct: 64,
            label: '焦斑菜叶',
            sourceName: '农坡叶片验看',
            clueText: '露天菜叶与杂草边缘布满细密焦蚀孔洞，不提前盖防酸棚布必然整片绝收。',
        },
    ]),
    deep_freeze: Object.freeze([
        {
            key: 'red_frost',
            preferredZone: 'kiln_yard',
            xPct: 62,
            yPct: 54,
            label: '暗红壁霜',
            sourceName: '砖墙凝霜验看',
            clueText: '砖窑背阴处反常结出带血锈色的脆霜，呼气即成冰渣——极寒寒潮正在迫近！',
        },
        {
            key: 'frozen_trench',
            preferredZone: 'farm_slope',
            xPct: 58,
            yPct: 62,
            label: '冻裂泥沟',
            sourceName: '农坡地温勘查',
            clueText: '灌溉浅沟已冻成硬冰，热圈外的菜畦与单薄帆布棚将在寒潮中首当其冲。',
        },
    ]),
    mutant_beasts: Object.freeze([
        {
            key: 'claw_prints',
            preferredZone: 'farm_slope',
            xPct: 38,
            yPct: 48,
            label: '三趾血爪印',
            sourceName: '地面兽痕勘查',
            clueText: '湿泥里深陷一串带黑绿腐液的三趾爪印，步距紧促——变异猎手群盯上了营地！',
        },
        {
            key: 'wire_fur',
            preferredZone: 'outer_wall',
            xPct: 54,
            yPct: 58,
            label: '铁网硬鬃',
            sourceName: '外围铁网查验',
            clueText: '锈铁丝网上刮着几撮腥臭灰黑硬毛，它们专挑暗处盲区摸进来扑咬。',
        },
    ]),
    zombie_horde: Object.freeze([
        {
            key: 'drag_marks',
            preferredZone: 'outer_wall',
            xPct: 48,
            yPct: 60,
            label: '墙外拖拽痕',
            sourceName: '墙根痕迹勘查',
            clueText: '墙外灰土留着杂乱沉重的拖沓脚印与腐血渣，旧国道游荡尸群正被烟火声吸引过来！',
        },
        {
            key: 'acid_scorch',
            preferredZone: 'wasteland_gate',
            xPct: 52,
            yPct: 58,
            label: '酸液腐蚀斑',
            sourceName: '荒原路口勘查',
            clueText: '路口石墩溅着冒白烟的暗绿酸斑——来袭尸群里混有吐酸的特殊感染者！',
        },
    ]),
    raider_ambush: Object.freeze([
        {
            key: 'rust_cigarette',
            preferredZone: 'kiln_yard',
            xPct: 60,
            yPct: 64,
            label: '废报烟蒂',
            sourceName: '营边烟蒂勘查',
            clueText: '墙角暗影里躺着两枚旧报纸卷的劣质旱烟蒂，还带着余温——有掠夺者探子刚摸过点！',
        },
        {
            key: 'rust_mark',
            preferredZone: 'wasteland_gate',
            xPct: 44,
            yPct: 60,
            label: '锈铁刻痕',
            sourceName: '路口暗记勘查',
            clueText: '木桩背面新刻着铁锈帮惯用的三道斜杠踩点记号，他们准备摸黑从薄弱处下手！',
        },
    ]),
    camp_hazard: Object.freeze([
        {
            key: 'charred_wire',
            preferredZone: 'kiln_yard',
            xPct: 43,
            yPct: 58,
            label: '焦糊线渣',
            sourceName: '线路隐患排查',
            clueText: '棚架走线处散着发黑的焦糊绝缘皮与霉味，不及时排查清理很快会引发连片事故。',
        },
        {
            key: 'tainted_straw',
            preferredZone: 'farm_slope',
            xPct: 50,
            yPct: 50,
            label: '腥臭潮草',
            sourceName: '堆料异味排查',
            clueText: '背阴草垛渗出浑浊酸腐污水，正顺着地势往储水与生活区蔓延。',
        },
    ]),
});

export function listZoneThreatTraces(state, zoneId = 'kiln_yard', { includeHidden = false } = {}) {
    const active = state?.threat?.active;
    if (!active || active.status === 'resolved' || (!includeHidden && !(Number(active.intelLevel) >= 1))) return [];
    const maxIntel = clampMaxIntel(active.maxIntel, active.severity);
    if ((Number(active.intelLevel) || 0) >= maxIntel) return [];
    const templates = THREAT_GROUND_TRACES[active.archetype] || THREAT_GROUND_TRACES.mutant_beasts;
    const foundKeys = new Set((active.cluesFound || []).map((c) => c?.clueKey).filter(Boolean));
    const zonesById = state?.zones?.byId || {};
    const out = [];
    for (let i = 0; i < templates.length; i += 1) {
        const tpl = templates[i];
        const clueKey = `trace:${active.id}:${tpl.key}`.slice(-64);
        if (foundKeys.has(clueKey)) continue;
        // 优先落在预设分区；若该分区尚未解锁则自动回落到已解锁的 kiln_yard（第一条）或 wasteland_gate（第二条）
        let targetZone = tpl.preferredZone;
        if (!zonesById[targetZone]?.unlocked) {
            targetZone = i === 0 ? 'kiln_yard' : (zonesById.wasteland_gate?.unlocked ? 'wasteland_gate' : 'kiln_yard');
        }
        if (targetZone !== zoneId) continue;
        // 若回落到内院，微调坐标防止两条重叠
        const xPct = targetZone === tpl.preferredZone ? tpl.xPct : (i === 0 ? 37 : 61);
        const yPct = targetZone === tpl.preferredZone ? tpl.yPct : (i === 0 ? 57 : 61);
        out.push({
            traceId: tpl.key,
            clueKey,
            threatId: active.id,
            zoneId: targetZone,
            label: tpl.label,
            sourceName: tpl.sourceName,
            clueText: tpl.clueText,
            xPct,
            yPct,
        });
    }
    return out;
}

// 失败既不入账也不消耗随机流。线索键只在当前危机内去重，种子另含会话及危机 ID。
export function evaluateSilentThreatPerception(state, options = {}) {
    const { mode, zoneId, xPct, yPct, npc, abilityScore, sessionId = state?.startConfig?.seed ?? 'default' } = options;
    const active = state?.threat?.active;
    const camp = state?.camp;
    const day = state?.clock?.day || 1;
    const slot = state?.clock?.slot ?? state?.clock?.slotIndex ?? 0;
    let dedupeKey = '';
    const miss = reason => ({ detected: false, reason, dedupeKey });
    if (!camp || active?.status !== 'approaching') return miss('no-approaching-threat');
    const intel = Number(active.intelLevel) || 0;
    const maxIntel = clampMaxIntel(active.maxIntel, active.severity);
    if (intel >= maxIntel) return miss('intel-full');
    const rule = THREAT_EXPERT_SPECIALTIES[active.archetype];
    const clues = active.cluesFound || [];
    const getScore = typeof abilityScore === 'function' ? abilityScore : () => abilityScore;
    const leadScore = stat => resolveProtagonistStatScore(state, stat, getScore);
    const attempt = (key, channel, sourceName, score, bonus, trace) => {
        const watch = mode === 'watch';
        const stamp = `${key}|${day}${watch ? '' : `|${slot}`}`;
        dedupeKey = `${active.id}|${stamp}`;
        const clueKey = trace?.clueKey || (stamp.length <= 64 ? stamp : `${mode}:${hashSeed32(stamp)}`);
        if (clues.some(c => c.clueKey === clueKey || (channel === 'npc-chat' && maxIntel <= 3
            && c.channel === channel && c.sourceName === sourceName))) return miss('duplicate');
        const dc = watch ? 13 : intel ? 12 : 11;
        if (!runCampSkillCheck({ seed: `${sessionId}|${dedupeKey}`, stat: 'wis', score, bonus, dc }).passed) return miss('miss');
        const clueOp = { v: 1, op: 'threat-clue', threatId: active.id, channel, sourceName, clueKey };
        if (trace) clueOp.text = trace.clueText;
        return { detected: true, reason: 'detected', clueOp, dedupeKey,
            ...(trace ? { whisper: `等等……这处${trace.label}，昨天还没见过。` } : {}) };
    };
    if (mode === 'patrol') {
        if (!Number.isFinite(xPct) || !Number.isFinite(yPct)) return miss('out-of-range');
        const trace = listZoneThreatTraces(state, zoneId, { includeHidden: true })
            .find(t => Math.hypot(xPct - t.xPct, yPct - t.yPct) <= 14);
        if (!trace) return miss('out-of-range');
        const lead = state.survivors?.byId?.lead;
        const skilled = [lead, state.startConfig?.protagonist].some(person => threatSkills(person)
            .some(k => k === 'scout' || rule?.skills.includes(k)));
        let tower = 0;
        for (const lot of Object.values(camp.lots || {})) {
            if (lot?.building?.buildingId === 'watchtower' && (lot.durability ?? 100) > 0) tower = Math.max(tower, Number(lot.building.level) || 1);
        }
        return attempt(trace.traceId, 'field-trace', trace.sourceName, leadScore('wis'), tower + (skilled ? 2 : 0), trace);
    }
    if (mode === 'npc-chat') {
        if (!isNpcThreatExpert(npc, active.archetype, state)) return miss('not-expert');
        const favor = Number(npc.dims?.好感 ?? npc.favor ?? 0);
        const trust = Number(npc.dims?.信任 ?? npc.trust ?? 50);
        const duty = rule.facilities.includes(postFacility(camp, camp.assignments?.[npc.id]));
        const bonus = 2 + Number(duty) + (favor >= 25 ? 2 : favor >= 10 ? 1 : favor < 0 ? -1 : 0)
            + (trust >= 60 ? 1 : trust <= 20 ? -1 : 0);
        return attempt(`chat:${npc.id || npc.name}`, 'npc-chat', String(npc.name || npc.id).slice(0, 40),
            Math.max(leadScore('wis'), leadScore('cha')), bonus);
    }
    if (mode !== 'watch') return miss('invalid-mode');
    let away;
    let result;
    const seen = new Set();
    for (const [id, post] of Object.entries(camp.assignments || {})) {
        if (id === 'lead' || seen.has(post)) continue;
        const facility = postFacility(camp, post);
        if (!perimeter.facilities.includes(facility) && !rule?.facilities.includes(facility)) continue;
        const guard = eligibleMember(state, id, away ??= activeSquadIds(state));
        if (!guard || guard.sleeping || guard.asleep || (guard.energy ?? 100) <= 0 || (guard.stamina ?? 100) <= 0) continue;
        seen.add(post);
        const score = Number(guard.abilities?.wis ?? guard.attributes?.wis ?? guard.stats?.wis) || 11;
        const trained = threatSkills(guard).some(k => k === 'scout' || rule?.skills.includes(k));
        result = attempt(`watch:${post}`, 'recon', String(guard.name || id).slice(0, 40), score, trained ? 2 : 0);
        if (result.detected) return result;
    }
    return result || miss('no-watch');
}

// 只拦截明确指向其他类型的证据；「踩点」也用于腐狼绕营，不能单独判冲突。
const RAIDER_SIGNS = /摩托|车辙|胎纹|油味|记(?:咱们的)?哨|弹壳|烟头|烟蒂|铁锈帮|掠夺者/;
const HORDE_SIGNS = /尸群|尸潮|丧尸|腐尸|特殊感染者/;
const BEAST_SIGNS = /兽群|兽印|腐狼|鬃毛|三趾爪印/;
const CLUE_CONFLICTS = Object.freeze({
    acid_rain: [RAIDER_SIGNS, HORDE_SIGNS, BEAST_SIGNS, /寒潮|霜冻/],
    deep_freeze: [RAIDER_SIGNS, HORDE_SIGNS, BEAST_SIGNS, /酸雨|酸云/],
    zombie_horde: [RAIDER_SIGNS, BEAST_SIGNS],
    mutant_beasts: [RAIDER_SIGNS, HORDE_SIGNS],
    raider_ambush: [HORDE_SIGNS, BEAST_SIGNS, /腐臭|孢子/],
    camp_hazard: [RAIDER_SIGNS, HORDE_SIGNS, BEAST_SIGNS, /酸雨|寒潮/],
});

function fallbackThreatClues(archetype) {
    // 营内急患没有独立种子，复用同类型地面痕迹，不借用兽群线索。
    return FALLBACK_THREAT_SEEDS.find(s => s.archetype === archetype)?.clueBank
        ?? THREAT_GROUND_TRACES[archetype].map(t => ({ channel: 'recon', specialty: 'any', text: t.clueText }));
}

function threatClueText(archetype, raw, index) {
    const text = String(raw || '').trim().slice(0, 180);
    if (!CLUE_CONFLICTS[archetype]?.some(pattern => pattern.test(text))) return text;
    const bank = fallbackThreatClues(archetype);
    return bank[index % bank.length].text;
}

export function applyThreatPlanOp(state, op, { fromFallback = false } = {}) {
    if (!state || typeof state !== 'object') return { ok: false, reason: 'state-missing' };
    if (!state.threat || typeof state.threat !== 'object') state.threat = createInitialThreatState();
    const arch = THREAT_ARCHETYPES[op?.archetype] || THREAT_ARCHETYPES.mutant_beasts;
    const base = Math.max(10, Math.min(60, Math.round(Number(op?.severity) || 22)));
    const severity = adjustThreatSeverity(base, !fromFallback && arch.id === 'raider_ambush'
        ? factionPressure(state, arch.id) : null);
    const maxIntel = clampMaxIntel(op?.maxIntel, severity);
    const totalSlots = Math.max(2, Math.min(20, Math.round(Number(op?.countdownSlots) || (4 + maxIntel))));
    const counterIds = (Array.isArray(op?.counterIds) ? op.counterIds : arch.defaultCounters)
        .filter((id) => SUPPORTED_COUNTER_PREP_IDS.includes(id));
    const finalCounters = counterIds.length ? counterIds.slice(0, 4) : [...arch.defaultCounters];
    const clueBank = Array.isArray(op?.clueBank) && op.clueBank.length
        ? op.clueBank.slice(0, 9).map((c, idx) => ({
            channel: ['npc-chat', 'recon', 'igs-event', 'expedition'].includes(c?.channel) ? c.channel : (['npc-chat', 'recon', 'igs-event', 'expedition'][idx % 4] || 'recon'),
            specialty: String(c?.specialty || 'any').slice(0, 24),
            text: threatClueText(arch.id, c?.text, idx),
        })).filter((c) => c.text)
        : fallbackThreatClues(arch.id).map((c) => ({ ...c }));

    state.threat.active = {
        id: String(op?.threatId || `thr_d${state.clock?.day || 1}_op`).slice(0, 64),
        archetype: arch.id,
        title: String(op?.title || arch.categoryLabel).trim().slice(0, 48),
        omen: String(op?.omen || '林间异象频发，似乎有什么东西正在向旧砖窑逼近……').trim().slice(0, 160),
        targetLabel: String(op?.targetLabel || '营地外环与关键设施').trim().slice(0, 64),
        targetLots: Array.isArray(op?.targetLots) ? op.targetLots.slice(0, 4).map(String) : [],
        severity,
        maxIntel,
        countdownSlots: totalSlots,
        totalSlots,
        intelLevel: 0,
        cluesFound: [],
        eliminatedArchetypes: [],
        clueBank,
        counterIds: finalCounters,
        weaknessText: String(op?.weaknessText || arch.defaultWeakness).trim().slice(0, 180),
        isCombatThreat: Boolean(op?.isCombatThreat !== undefined ? op.isCombatThreat : arch.isCombatThreat),
        aiGenerated: Boolean(op?.aiGenerated),
        spawnedDay: Number(state.clock?.day) || 1,
        status: 'approaching', // 'approaching' | 'arrived' | 'resolved'
    };
    state.threat.lastPlannedDay = Number(state.clock?.day) || 1;
    return { ok: true, threat: state.threat.active };
}

export function ensureActiveThreat(state, { sessionId = 'default' } = {}) {
    if (!state || typeof state !== 'object') return null;
    if (!state.threat || typeof state.threat !== 'object') state.threat = createInitialThreatState();
    if (state.threat.active && state.threat.active.status !== 'resolved') return state.threat.active;
    const plan = generateFallbackThreatPlan(state, { sessionId });
    applyThreatPlanOp(state, {
        threatId: plan.id,
        archetype: plan.archetype,
        title: plan.title,
        omen: plan.omen,
        targetLabel: plan.targetLabel,
        targetLots: plan.targetLots,
        severity: plan.severity,
        maxIntel: plan.maxIntel,
        countdownSlots: plan.countdownSlots,
        counterIds: plan.counterIds,
        weaknessText: plan.weaknessText,
        isCombatThreat: plan.isCombatThreat,
        clueBank: plan.clueBank,
        aiGenerated: false,
    }, { fromFallback: true });
    return state.threat.active;
}

// 推进威胁倒计时（每次 clock 推进 deltaSlots 时调用；归零后转为 'arrived' 压境态等待处置）
export function tickThreatCountdown(state, deltaSlots = 1) {
    const active = state?.threat?.active;
    if (!active || active.status !== 'approaching') return { arrived: false, threat: active || null };
    const step = Math.max(0, Number(deltaSlots) || 0);
    active.countdownSlots = Math.max(0, Math.round((Number(active.countdownSlots) - step) * 100) / 100);
    if (active.countdownSlots <= 0) {
        active.countdownSlots = 0;
        active.status = 'arrived';
        return { arrived: true, threat: active };
    }
    return { arrived: false, threat: active };
}

// 解锁 1 条迷雾线索（支持动态 maxIntel 1~9；来自 NPC 闲聊 / IGS 事件 / 外勤物证 / 主动侦查）
export function applyThreatClueOp(state, op) {
    const active = state?.threat?.active;
    if (!active || active.status === 'resolved') {
        return { ok: false, reason: 'no-active-threat', message: '当前暂无迫近的未知威胁' };
    }
    if (op?.threatId && op.threatId !== active.id) {
        return { ok: false, reason: 'threat-id-mismatch' };
    }
    const maxIntel = clampMaxIntel(active.maxIntel, active.severity);
    active.maxIntel = maxIntel;
    const channel = String(op?.channel || 'recon').trim();
    const sourceName = String(op?.sourceName || '侦查线索').trim().slice(0, 40);
    const clueKey = String(op?.clueKey || '').trim().slice(0, 64);
    if (clueKey && active.cluesFound.some((c) => c.clueKey === clueKey)) {
        return { ok: true, duplicate: true, intelLevel: active.intelLevel, maxIntel, threat: active };
    }
    const alreadySameSource = active.cluesFound.some((c) => c.channel === channel && c.sourceName === sourceName && channel === 'npc-chat' && maxIntel <= 3);
    if (alreadySameSource) {
        return { ok: true, duplicate: true, intelLevel: active.intelLevel, maxIntel, threat: active };
    }
    if (active.intelLevel >= maxIntel) {
        return { ok: true, maxed: true, intelLevel: maxIntel, maxIntel, threat: active };
    }
    const nextIdx = active.intelLevel;
    const bank = Array.isArray(active.clueBank) ? active.clueBank : [];
    const bankItem = bank[nextIdx]
        || bank[nextIdx % Math.max(1, bank.length)]
        || null;
    const stageInfoNext = computeIntelStage(active.intelLevel + 1, maxIntel);
    let fallbackText = `经由${sourceName}进一步核实了迫近威胁的动向（线索 ${active.intelLevel + 1}/${maxIntel}）。`;
    if (bankItem && !active.cluesFound.some((c) => c.text === bankItem.text)) {
        fallbackText = bankItem.text;
    } else if (stageInfoNext.stage >= 3) {
        fallbackText = `拼合全部线索彻底看穿破绽：${active.weaknessText}`;
    } else if (stageInfoNext.stage >= 2) {
        fallbackText = `${sourceName}确认目标直指「${active.targetLabel}」，必须抓紧针对布防！`;
    }
    const clueText = threatClueText(active.archetype, op?.text || fallbackText, nextIdx);
    active.intelLevel = Math.min(maxIntel, active.intelLevel + 1);
    const clueEntry = {
        level: active.intelLevel,
        maxIntel,
        channel,
        sourceName,
        ...(clueKey ? { clueKey } : {}),
        text: clueText,
        day: Number(state.clock?.day) || 1,
        slotName: state.clock?.slotName || '白天',
    };
    active.cluesFound.push(clueEntry);

    appendChronicleEntry(state, {
        id: `chr_clue_${active.id}_l${active.intelLevel}`,
        kind: 'event',
        day: clueEntry.day,
        slotName: clueEntry.slotName,
        title: `第${clueEntry.day}天·撕开威胁迷雾 [${active.intelLevel}/${maxIntel}]`,
        overview: `${sourceName}带回关键线索：${clueText}`,
        details: clueText,
        impact: active.intelLevel >= maxIntel
            ? `已完全识破「${active.title}」弱点，解锁全部针对反制！`
            : `威胁情报推进至 ${active.intelLevel}/${maxIntel}`,
        participants: sourceName ? [sourceName] : [],
        location: state.camp?.name || '据点',
        outcome: `intel-${active.intelLevel}-of-${maxIntel}`,
        tags: ['情报线索', '威胁迷雾'],
    });
    return { ok: true, intelLevel: active.intelLevel, maxIntel, clue: clueEntry, threat: active };
}

// 发起实时作业队列任务（反制准备 prep / 设施抢修 repair / 主动侦查 recon）
export function applyCampWorkStartOp(state, config, op) {
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'camp-missing' };
    ensureLotsDurability(camp);

    const kind = String(op?.kind || '').trim();
    const targetId = String(op?.targetId || '').trim();
    const day = Number(state.clock?.day) || 1;
    const jobId = String(op?.jobId || `job_${kind}_${targetId}_${day}_${camp.workQueue.length + 1}`).slice(0, 80);

    if (camp.workQueue.some((j) => j && j.status === 'running' && j.kind === kind && j.targetId === targetId)) {
        return { ok: false, reason: 'work-already-running', message: '该项作业已在进行中' };
    }

    if (kind === 'prep') {
        const def = getCounterPrepDef(targetId);
        if (!def) return { ok: false, reason: 'unknown-counter-prep', message: `未知反制布置：${targetId}` };
        if (camp.deployedPreps.includes(def.id)) {
            if (def.instant) {
                // 即时指令（如静默控噪）支持再次点击关闭
                camp.deployedPreps = camp.deployedPreps.filter((id) => id !== def.id);
                for (const entry of Object.values(camp.defensePlan.zones)) entry.preps = entry.preps.filter(id => id !== def.id);
                return { ok: true, toggledOff: true, prepId: def.id };
            }
            return { ok: false, reason: 'prep-already-deployed', message: `「${def.name}」已布置就绪` };
        }
        const placement = selectPrepZone(state, targetId, op.zoneKey);
        if (!placement.ok) return placement;
        const cost = resolvePrepCost(def.cost, camp, config);
        for (const [resId, need] of Object.entries(cost)) {
            if ((Number(camp.resources?.[resId]) || 0) + 1e-9 < need) {
                return { ok: false, reason: 'insufficient-resources', missing: resId, need, message: `资源不足（缺少 ${resId}）` };
            }
        }
        for (const [resId, need] of Object.entries(cost)) {
            camp.resources[resId] = Math.max(0, Math.round(((Number(camp.resources[resId]) || 0) - need) * 100) / 100);
        }
        if (def.instant || def.durationSlots <= 0) {
            deployPrep(camp, def.id, placement.zoneKey);
            return { ok: true, instant: true, prepId: def.id, zoneKey: placement.zoneKey, def };
        }
        const job = {
            id: jobId,
            kind: 'prep',
            targetId: def.id,
            zoneKey: placement.zoneKey,
            label: `筹备·${def.name}`,
            durationSlots: def.durationSlots,
            progressSlots: 0,
            status: 'running',
            startedDay: day,
        };
        camp.workQueue.push(job);
        return { ok: true, job, def };
    }

    if (kind === 'repair') {
        const lot = camp.lots?.[targetId];
        if (!lot || !lot.building) return { ok: false, reason: 'lot-no-building', message: '该地块暂无可检修建筑' };
        const curDur = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
        if (curDur >= 98) return { ok: false, reason: 'already-intact', message: '该设施状态完好，无需检修' };
        const isCivilianFacility = ['tent', 'well', 'garden', 'farm', 'salvage_shed', 'medical', 'clinic', 'hearth'].includes(lot.building.buildingId);
        const standardCost = resolvePrepCost(
            isCivilianFacility ? { wood: 2, scrap: 1 } : { wood: 3, scrap: 2 },
            camp,
            config,
        );
        const hasEnough = (costMap) => {
            for (const [resId, need] of Object.entries(costMap)) {
                if ((Number(camp.resources?.[resId]) || 0) + 1e-9 < need) {
                    return { ok: false, missing: resId, need };
                }
            }
            return { ok: true };
        };

        let cost = standardCost;
        let emergencyWood = false;
        let repairAmount = 45;
        const stdCheck = hasEnough(standardCost);
        if (!stdCheck.ok) {
            const haveScrap = Number(camp.resources?.scrap) || 0;
            const emergencyCost = resolvePrepCost({ wood: 4 }, camp, config);
            if (isCivilianFacility && haveScrap + 1e-9 < 1 && hasEnough(emergencyCost).ok) {
                cost = emergencyCost;
                emergencyWood = true;
                repairAmount = 35;
            } else {
                const msg = isCivilianFacility
                    ? '民生设施抢修需要木材 2、废铁 1（无废铁时可用木材 4 进行应急木修）'
                    : '抢修需要木材 3、废铁 2';
                return { ok: false, reason: 'insufficient-resources', missing: stdCheck.missing, need: stdCheck.need, message: msg };
            }
        }
        for (const [resId, need] of Object.entries(cost)) {
            camp.resources[resId] = Math.max(0, Math.round(((Number(camp.resources[resId]) || 0) - need) * 100) / 100);
        }
        const job = {
            id: jobId,
            kind: 'repair',
            targetId,
            label: `${emergencyWood ? '应急木修' : '抢修'}·${lot.label || targetId}`,
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            progressSlots: 0,
            status: 'running',
            startedDay: day,
            repairAmount,
            emergencyWood,
            cost,
        };
        camp.workQueue.push(job);
        return { ok: true, job, emergencyWood, repairAmount, cost };
    }

    if (kind === 'recon') {
        const active = state?.threat?.active;
        if (!active || active.status === 'resolved') return { ok: false, reason: 'no-active-threat', message: '当前无未知威胁需侦查' };
        const maxIntel = clampMaxIntel(active.maxIntel, active.severity);
        if (active.intelLevel >= maxIntel) return { ok: false, reason: 'intel-already-full', message: '已完全识破当前威胁，无需继续侦查' };
        const reconCap = getReconCluesCap(maxIntel);
        const reconCount = (active.cluesFound || []).filter((c) => c && c.channel === 'recon').length;
        if (reconCount >= reconCap) {
            return {
                ok: false,
                reason: 'recon-cap-reached',
                message: '外围浅层踪迹已摸排殆尽，需结合营内实景痕迹、对口设施验看或同伴交谈拼合深层线索',
            };
        }
        const cost = resolvePrepCost({ food: 1, water: 1 }, camp, config);
        for (const [resId, need] of Object.entries(cost)) {
            if ((Number(camp.resources?.[resId]) || 0) + 1e-9 < need) {
                return { ok: false, reason: 'insufficient-resources', missing: resId, need, message: '轻装侦查需要携带口粮 1、净水 1' };
            }
        }
        for (const [resId, need] of Object.entries(cost)) {
            camp.resources[resId] = Math.max(0, Math.round(((Number(camp.resources[resId]) || 0) - need) * 100) / 100);
        }
        const job = {
            id: jobId,
            kind: 'recon',
            targetId: active.id,
            label: '外围侦查·摸排异象',
            durationSlots: 0.5, // 3 小时（现实 1 分 00 秒）
            progressSlots: 0,
            status: 'running',
            startedDay: day,
            actorName: String(op?.actorName || '营地斥候').slice(0, 32),
        };
        camp.workQueue.push(job);
        return { ok: true, job };
    }

    return { ok: false, reason: 'unsupported-work-kind', message: `不支持的作业类型：${kind}` };
}

function finalizeWorkJob(state, job, hooks = {}) {
    const camp = state?.camp;
    if (!camp || !job || job.status === 'done') return null;
    job.status = 'done';
    job.progressSlots = job.durationSlots;

    if (job.kind === 'prep') {
        deployPrep(camp, job.targetId, job.zoneKey);
        const def = getCounterPrepDef(job.targetId);
        appendChronicleEntry(state, {
            id: `chr_prep_${job.id}`,
            kind: 'note',
            day: Number(state.clock?.day) || 1,
            title: `筹备就绪：「${def?.name || job.targetId}」`,
            overview: `已在据点完成针对性布置「${def?.name || job.targetId}」（${def?.shortTag || ''}）。`,
            details: def?.description || '',
            impact: def?.combatBonus || '反制布置已生效',
            participants: [],
            location: camp.name || '据点',
            outcome: 'prep-ready',
            tags: ['反制布防'],
        });
        return { kind: 'prep', targetId: job.targetId, label: def?.name || job.label };
    }

    if (job.kind === 'repair') {
        const lot = camp.lots?.[job.targetId];
        const repairAmount = Number.isFinite(Number(job.repairAmount))
            ? Number(job.repairAmount)
            : (job.emergencyWood ? 35 : 45);
        if (lot) {
            lot.durability = Math.min(100, (Number(lot.durability) || 0) + repairAmount);
        }
        return {
            kind: 'repair',
            targetId: job.targetId,
            label: job.label,
            durability: lot?.durability ?? 100,
            repairAmount,
            emergencyWood: Boolean(job.emergencyWood),
        };
    }

    if (job.kind === 'recon') {
        const clueRes = applyThreatClueOp(state, {
            threatId: job.targetId,
            channel: 'recon',
            sourceName: job.actorName || '外围哨探',
        });
        return { kind: 'recon', targetId: job.targetId, label: job.label, clueRes };
    }

    if (job.kind === 'gear-repair') {
        const repairRes = hooks.onGearRepairComplete?.(state, job);
        return { kind: job.kind, targetId: job.targetId, label: job.label, repairRes };
    }

    if (job.kind === 'building-use' && typeof hooks.onBuildingUseComplete === 'function') {
        const useRes = hooks.onBuildingUseComplete(state, job);
        return { kind: 'building-use', targetId: job.targetId, label: job.label, useRes };
    }

    return null;
}

// 显式完工一条作业（供实时进度条到点结算触发确定性 op）
export function applyCampWorkCompleteOp(state, op, hooks = {}) {
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'camp-missing' };
    ensureLotsDurability(camp);
    const jobId = String(op?.jobId || '').trim();
    const job = camp.workQueue.find((j) => j && j.id === jobId && j.status === 'running');
    if (!job) return { ok: false, reason: 'work-job-not-found' };
    const cancelled = op.op === 'camp-work-cancel';
    if (cancelled && (job.actionId !== 'treat_wounded' || !isUnderTreatment(camp, job.targetSurvivorId))) {
        return { ok: false, reason: 'not-treatment-job' };
    }
    if (cancelled) job.status = 'cancelled';
    const result = cancelled ? null : finalizeWorkJob(state, job, hooks);
    camp.workQueue = camp.workQueue.filter((j) => j && j.status === 'running');
    return { ok: true, result };
}

// 随手动/实时推进 N 个游戏时段同步推进全部作业队列（确保点「休整 +1」或「结束今日」与现实经过完全等价！）
export function advanceWorkQueueBySlots(state, deltaSlots = 1, hooks = {}) {
    const camp = state?.camp;
    if (!camp || !Array.isArray(camp.workQueue) || !camp.workQueue.length) return [];
    const step = Math.max(0, Number(deltaSlots) || 0);
    if (step <= 0) return [];
    const completed = [];
    for (const job of camp.workQueue) {
        if (!job || job.status !== 'running') continue;
        job.progressSlots = state.clock?.mode === 'minute'
            ? (Math.round(job.progressSlots * MINUTES_PER_SLOT) + Math.round(step * MINUTES_PER_SLOT)) / MINUTES_PER_SLOT
            : Math.round(((Number(job.progressSlots) || 0) + step) * 1000) / 1000;
        const finished = state.clock?.mode === 'minute'
            ? workMinutesLeft(job) <= 0
            : job.progressSlots + 1e-6 >= (Number(job.durationSlots) || 0.2);
        if (finished) {
            const res = finalizeWorkJob(state, job, hooks);
            if (res) completed.push(res);
        }
    }
    camp.workQueue = camp.workQueue.filter((j) => j && j.status === 'running');
    return completed;
}

// 迷雾裁剪后的左上角威胁视图（严格保证 0/N 时绝不剧透威胁真名与弱点！按 1~9 动态线索总量比例揭盲）
export function getThreatHudView(state, { dayMs = DEFAULT_REALTIME_DAY_MS } = {}) {
    const active = state?.threat?.active;
    if (!active || active.status === 'resolved' || (active.status !== 'arrived' && !(Number(active.intelLevel) >= 1))) return null;
    const command = getThreatCommandState(active, state.camp, state);
    const mode = THREAT_COMMAND_MODES[command.responseMode];
    const unknown = command.responseMode === 'unknown';

    const arch = THREAT_ARCHETYPES[active.archetype] || THREAT_ARCHETYPES.mutant_beasts;
    const { stage, intelLevel, maxIntel, ratio: intelRatio } = computeIntelStage(active.intelLevel, active.maxIntel || 3);
    const exactRemainingSlots = active.status === 'arrived'
        ? 0
        : Math.max(0, (Number(active.countdownSlots) || 0) - (state.clock?.minute ?? 0) / MINUTES_PER_SLOT);
    const timing = formatSlotsAndRealTime(exactRemainingSlots, dayMs);

    const deployed = Array.isArray(state?.camp?.deployedPreps) ? state.camp.deployedPreps : [];
    const recommendedIds = !unknown && Array.isArray(active.counterIds) ? active.counterIds : [];
    const matchedIds = recommendedIds.filter((id) => deployed.includes(id));

    let displayTitle = '未知威胁迫近';
    let displaySubtitle = active.omen || '异象频现，尚未查明来者何物……';
    let urgencyTier = 'normal';
    if (active.status === 'arrived') urgencyTier = 'arrived';
    else if (exactRemainingSlots <= 2) urgencyTier = 'critical';
    else if (exactRemainingSlots <= 4) urgencyTier = 'warn';

    if (unknown) {
        displayTitle = '异常动静';
        displaySubtitle = '营地周边有些不对劲，还需要更多线索确认。';
    } else if (stage === 0) {
        displayTitle = `突发：${arch.shortCategory}`;
        displaySubtitle = '事发突然，来不及提前准备。';
    } else if (stage === 1) {
        displayTitle = `疑似：${arch.shortCategory}`;
        displaySubtitle = active.cluesFound?.[active.cluesFound.length - 1]?.text || active.omen;
    } else if (stage === 2) {
        displayTitle = `确认：${active.title}`;
        displaySubtitle = `目标锁定：${active.targetLabel}`;
    } else if (stage >= 3) {
        displayTitle = `已识破：${active.title}`;
        displaySubtitle = active.weaknessText || `目标：${active.targetLabel}`;
    }

    const reconCap = getReconCluesCap(maxIntel);
    const reconUsed = (active.cluesFound || []).filter((c) => c && c.channel === 'recon').length;
    const eliminatedLabels = Array.isArray(active.eliminatedArchetypes)
        ? active.eliminatedArchetypes.map((id) => THREAT_ARCHETYPES[id]?.shortCategory).filter(Boolean)
        : [];
    const hudView = {
        ...command,
        unprepared: intelLevel === 0,
        actionLabel: mode.actionLabel,
        modeTitle: mode.modeTitle,
        stances: mode.stances,
        id: active.id,
        status: active.status,
        arrived: active.status === 'arrived',
        intelStage: stage,
        intelLevel,
        maxIntel,
        intelRatio,
        displayTitle,
        displaySubtitle,
        omen: unknown ? displaySubtitle : active.omen,
        urgencyTier,
        timing,
        // 仅在对应情报比例解锁后才向 UI 暴露对应字段
        revealedCategory: !unknown && stage >= 1 ? arch.categoryLabel : null,
        revealedTitle: stage >= 2 ? active.title : null,
        revealedTarget: stage >= 2 ? active.targetLabel : null,
        revealedTargetLots: stage >= 2 ? (active.targetLots || []) : [],
        revealedWeakness: stage >= 3 ? active.weaknessText : null,
        recommendedPreps: stage >= 1
            ? recommendedIds.map((id) => {
                const def = getCounterPrepDef(id);
                return def ? {
                    ...def,
                    deployed: deployed.includes(id),
                    running: (state?.camp?.workQueue || []).some((j) => j && j.status === 'running' && j.kind === 'prep' && j.targetId === id),
                } : null;
            }).filter(Boolean)
            : [],
        matchedCount: matchedIds.length,
        recommendedCount: recommendedIds.length,
        deployedPreps: [...deployed],
        cluesFound: unknown ? [] : [...(active.cluesFound || [])],
        eliminatedLabels,
        reconUsed,
        reconCap,
        reconRemaining: Math.max(0, reconCap - reconUsed),
        isCombatThreat: !unknown && Boolean(active.isCombatThreat ?? arch.isCombatThreat),
        deskMarkerLabel: unknown ? '?' : (stage === 1 ? `${arch.deskIcon}?` : arch.deskIcon),
        archetype: unknown ? null : active.archetype,
    };
    hudView.actionLabels = getThreatActionLabels(hudView);
    return hudView;
}

// 为 NPC「聊一聊」构造暗藏线索提示词：只有当聊到异常/防务/外界动静时自然吐露并输出 [clue:unlock]
export function buildNpcThreatCluePromptBlock(state, survivor, options = {}) {
    const perception = evaluateSilentThreatPerception(state, { ...options, mode: 'npc-chat', npc: survivor });
    if (!perception.detected) return '';
    const active = state?.threat?.active;
    const clueHint = active.clueBank?.[active.intelLevel]?.text || active.omen;
    return [
        `你隐约察觉到的关键线索内容：${clueHint}`,
        `规则：若你在本轮回复中自然向营长透露了上述关键征兆/线索，请在回复最末尾附加隐藏标记 [clue:unlock]（玩家不可见，系统将自动记入威胁情报板）；若只是普通闲聊未谈及安全/异常则不要输出该标记。`,
    ].join('\n');
}
