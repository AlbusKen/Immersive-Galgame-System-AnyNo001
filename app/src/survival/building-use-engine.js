// 油画实景建筑「现场使用功能」纯函数引擎（与布防图纸的建造/升级/修缮严格解耦）。
// 原则：
// 1. 在油画实景走近任意已建成建筑，只呈现驻守人员与该建筑真实可用的日常/生存互动功能；
// 2. 所有使用功能均通过校验后的 building-use op 重放落盘，具备每日冷却与真实资源/士气/疗伤/情报/热餐收益；
// 3. 绝不在此暴露空地建造、建筑升级、拆除或调岗等指挥桌工程操作。

import { applyResourceChange, deductResources, getBuildingDefsMap, hasEnoughResources } from './camp-engine.js';
import { applyThreatClueOp, ensureLotsDurability } from './threat-intel-engine.js';
import { formatSlotsAndRealTime } from './realtime-clock-engine.js';
import { DEFAULT_REALTIME_DAY_MS } from './world-clock-sync.js';
import { readMorale } from './morale.js';
import { applyClockOp } from './clock.js';
import {
    previewCampSkillCheck,
    resolveProtagonistStatScore,
    resolveProtagonistVitalCheckMod,
    runCampSkillCheck,
} from './camp-skill-check.js';
import { adjustSurvivorVitals, getSurvivorVitalTier } from './survivor-vitals.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { activeSquadIds } from './camp-presence.js';
import { releaseCampDuty } from './camp-intrigue-engine.js';
import { easeInjury, INJURY_CARE, isHeavyWound, isWoundedMember, treatmentTarget } from './injury-care.js';

// 威胁原型 ↔ 设施实地排查对应矩阵（推理排除法：查错方向给排除结论不白送线索，查对方向给真线索！）
const FACILITY_DEDUCTION_MATRIX = Object.freeze({
    test_water: {
        matches: ['acid_rain', 'camp_hazard'],
        hitText: {
            acid_rain: '井水试纸泛起刺眼黄绿，水面飘着刺鼻硫味——高空酸云已开始沉降。',
            camp_hazard: '井底打上来的水浑浊发腥，营内蓄水渠道多半已遭污物渗染。',
        },
        missText: '舀水细验清澈无异味，可以排除酸雨毒水直接侵袭的可能。',
        eliminates: ['acid_rain'],
    },
    inspect_soil: {
        matches: ['acid_rain', 'deep_freeze', 'mutant_beasts'],
        hitText: {
            acid_rain: '菜叶边缘满是焦黄酸蚀斑点，露天泥垄已遭第一波酸雾侵袭。',
            deep_freeze: '土表反常结出暗红硬霜，地温正断崖式下坠。',
            mutant_beasts: '菜垄泥地上印着几枚带黑液的三趾兽爪印，有变异猎手来踩过点。',
        },
        missText: '翻看泥垄并未发现酸斑、霜冻或野兽抓痕，异常不在农田土面。',
        eliminates: [],
    },
    check_bunks: {
        matches: ['deep_freeze', 'camp_hazard'],
        hitText: {
            deep_freeze: '帆布缝隙灌进刺骨冷风，枕边水壶半晌便结了薄冰——强寒潮压境！',
            camp_hazard: '棚角阴潮发霉并带着焦糊气味，营内暗藏失火或疫病隐患。',
        },
        missText: '铺盖干爽暖和、棚架稳固，问题不在寒潮或棚内隐患。',
        eliminates: ['deep_freeze'],
    },
    patrol_wall: {
        matches: ['zombie_horde', 'mutant_beasts', 'raider_ambush'],
        hitText: {
            zombie_horde: '伏在墙垛细听，旧国道方向传来密集拖沓的脚步与喉间嘶鸣。',
            mutant_beasts: '墙根铁丝网挂着一撮灰黑硬鬃与暗红血迹，夜行兽群正绕墙游弋。',
            raider_ambush: '墙外隐蔽处捡到两枚带锈铁暗记的卷烟蒂，有人刚蹲点摸过防线。',
        },
        missText: '围墙外一圈寂静无足迹，暂未发现尸群或掠夺者贴墙踩点。',
        eliminates: ['zombie_horde'],
    },
    tower_lookout: {
        matches: ['zombie_horde', 'mutant_beasts', 'raider_ambush'],
        hitText: {
            zombie_horde: '举镜扫过远方雾线，黑压压的游荡尸群正被营地烟火引来！',
            mutant_beasts: '望远镜捕捉到东侧林缘成双发绿的兽瞳，正借地形包抄农牧区。',
            raider_ambush: '远山坡一闪而过望远镜反光，铁锈帮武装探子正在高处标点。',
        },
        missText: '极目远眺旧国道与林线均无敌踪，逼近的更像是天灾而非武装伏击。',
        eliminates: ['raider_ambush'],
    },
});

function resolveKind(buildingId, category = 'facility') {
    const id = String(buildingId || '').toLowerCase();
    const cat = String(category || 'facility').toLowerCase();
    if (id.includes('hearth') || id.includes('fire') || id.includes('core') || cat === 'core') return 'hearth';
    if (id.includes('well') || id.includes('water') || id.includes('pump')) return 'well';
    if (id.includes('garden') || id.includes('farm') || id.includes('crop') || id.includes('greenhouse')) return 'garden';
    if (id.includes('salvage') || id.includes('lumber') || id.includes('wood') || id.includes('shed')) return 'salvage';
    if (id.includes('med') || id.includes('clinic') || id.includes('infirmary') || id.includes('hospital') || cat === 'medical') return 'medical';
    if (id.includes('wall') || id.includes('fence') || id.includes('barricade') || cat === 'wall') return 'wall';
    if (id.includes('tower') || id.includes('turret') || id.includes('bunker') || id.includes('guard') || cat === 'defense') return 'watchtower';
    if (id.includes('tent') || id.includes('bunk') || id.includes('cabin') || id.includes('dorm') || cat === 'shelter') return 'tent';
    if (id.includes('workshop') || id.includes('craft') || id.includes('forge') || id.includes('bench') || cat === 'facility') return 'workshop';
    return 'workshop';
}

export const BUILDING_USE_CATALOG = Object.freeze({
    hearth: Object.freeze([
        {
            id: 'stoke_fire',
            label: '添柴围炉',
            effectTag: '士气 +4',
            cost: { wood: 1 },
            durationSlots: 0.083, // 30 分钟（现实 10 秒）
            dailyLimit: 1,
            desc: '往火塘里再压一把干柴，驱散夜寒、安抚人心。',
        },
        {
            id: 'simmer_soup',
            label: '熬一锅热汤',
            effectTag: '下战热餐增益',
            cost: { food: 2, water: 1 },
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            dailyLimit: 1,
            check: { stat: 'wis', dc: 11 },
            desc: '趁炉火正旺炖一锅浓汤，火候到位可让全员下场作战更扛揍。',
        },
        {
            id: 'gather_kindling',
            label: '院边拆捡柴铁',
            effectTag: '木材 +3 · 废铁 +2',
            cost: {},
            durationSlots: 0.333, // 2 小时（现实 40 秒）
            dailyLimit: 1,
            desc: '趁空档绕着旧砖窑外沿拆几块旧木板与锈铁片救急。',
        },
    ]),
    tent: Object.freeze([
        {
            id: 'short_nap',
            label: '棚内小憩',
            effectTag: '休整 3 小时 · 士气 +3',
            cost: {},
            durationSlots: 0.5, // 3 小时（现实 60 秒）
            dailyLimit: 2,
            desc: '钻进帆布棚合眼歇一阵，缓一口紧绷的神经。',
        },
        {
            id: 'check_bunks',
            label: '查验铺盖防潮',
            effectTag: '排查寒潮/棚内隐患',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            check: { stat: 'wis', dc: 11 },
            desc: '细摸被褥潮气与风缝，凭眼力判断营内是否有霜寒或隐患。',
        },
    ]),
    well: Object.freeze([
        {
            id: 'draw_water',
            label: '亲手摇水',
            effectTag: '净水 +2',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            desc: '摇动铁辘轳多打两桶清水补进水缸。',
        },
        {
            id: 'test_water',
            label: '验看水质',
            effectTag: '排查酸雨/水源异常',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            check: { stat: 'int', dc: 11 },
            desc: '舀一瓢井水闻味验色，化验排查酸雨沉降与水源污染。',
        },
    ]),
    garden: Object.freeze([
        {
            id: 'tend_garden',
            label: '翻土采摘',
            effectTag: '口粮 +3',
            cost: { water: 1 },
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            dailyLimit: 1,
            desc: '给菜畦浇水除草，顺手摘回一筐能下锅的鲜菜。',
        },
        {
            id: 'inspect_soil',
            label: '细查泥垄',
            effectTag: '排查酸斑/霜冻/兽印',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            check: { stat: 'wis', dc: 11 },
            desc: '蹲下察看土面抓痕、酸斑与霜迹，判断逼近危机类型。',
        },
    ]),
    salvage: Object.freeze([
        {
            id: 'salvage_sort',
            label: '亲手拆拣',
            effectTag: '木材 +2 · 废铁 +2',
            cost: {},
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            dailyLimit: 1,
            check: { stat: 'dex', dc: 11, tags: ['repair'] },
            desc: '翻拣角落堆着的残木与锈铁件，手稳便能剔出整块好料。',
        },
        {
            id: 'sharpen_tools',
            label: '打磨工具',
            effectTag: '士气 +2',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            desc: '把钝掉的斧锯重新开刃，大伙干活都顺手些。',
        },
    ]),
    workshop: Object.freeze([
        {
            id: 'salvage_sort',
            label: '清点料架',
            effectTag: '废铁 +2',
            cost: {},
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            dailyLimit: 1,
            check: { stat: 'int', dc: 11, tags: ['repair'] },
            desc: '把工坊台面散落的螺母铁片重新归类入库。',
        },
        {
            id: 'sharpen_tools',
            label: '校修器械',
            effectTag: '士气 +2',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            desc: '顺手紧固工坊虎钳与器具，整备战备台。',
        },
    ]),
    medical: Object.freeze([
        {
            id: 'treat_wounded',
            label: '清创包扎',
            effectTag: '减轻伤势 · 士气 +1～3',
            cost: { meds: 1 },
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            dailyLimit: 2,
            requiresWounded: true,
            check: { stat: 'int', dc: 12, tags: ['medical'] },
            desc: '清洗创口、上药换绷带。伤势较重时需要多次处理。',
        },
        {
            id: 'audit_meds',
            label: '盘点药柜',
            effectTag: '士气 +2',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            desc: '核对绷带与抗生素余量，安稳伤员情绪。',
        },
    ]),
    wall: Object.freeze([
        {
            id: 'patrol_wall',
            label: '登墙巡哨',
            effectTag: '排查墙外敌踪/兽痕',
            cost: {},
            durationSlots: 0.333, // 2 小时（现实 40 秒）
            dailyLimit: 1,
            check: { stat: 'wis', dc: 11, tags: ['recon'] },
            desc: '顺着墙垛走一圈，竖耳细听围墙外的荒原动静。',
        },
        {
            id: 'reinforce_latch',
            label: '巡检门闩',
            effectTag: '士气 +2',
            cost: {},
            durationSlots: 0.167, // 1 小时（现实 20 秒）
            dailyLimit: 1,
            desc: '把铁栅与门闩逐一敲紧，让守夜人心里有底。',
        },
    ]),
    watchtower: Object.freeze([
        {
            id: 'tower_lookout',
            label: '登塔远眺',
            effectTag: '排查远方尸群/探子',
            cost: {},
            durationSlots: 0.333, // 2 小时（现实 40 秒）
            dailyLimit: 1,
            check: { stat: 'wis', dc: 11, tags: ['recon'] },
            desc: '爬上瞭望台举起望远镜，扫视远方旧国道与雾线。',
        },
        {
            id: 'sweep_light',
            label: '校准探照灯',
            effectTag: '士气 +3',
            cost: { scrap: 1 },
            durationSlots: 0.25, // 1.5 小时（现实 30 秒）
            dailyLimit: 1,
            desc: '清理灯罩灰垢并校准照射死角，提前震慑夜行者。',
        },
    ]),
});

export function ensureBuildingUseLog(camp) {
    if (!camp || typeof camp !== 'object') return {};
    if (!camp.buildingUseLog || typeof camp.buildingUseLog !== 'object') {
        camp.buildingUseLog = {};
    }
    return camp.buildingUseLog;
}

// 成员卡已指定伤员；选择一处今日仍能接诊的医疗设施，原有扣费和检定不另做一套。
export function startMemberTreatment(state, config, targetSurvivorId) {
    const defs = getBuildingDefsMap(config);
    let result;
    for (const lot of Object.values(state.camp.lots || {})) {
        const id = lot.building?.buildingId;
        if (!id || resolveKind(id, defs.get(id)?.category) !== 'medical') continue;
        result = applyBuildingUseWorkStart(state, config, {
            targetId: `${lot.id}:treat_wounded`, targetSurvivorId,
        });
        if (result.reason !== 'daily-limit-reached') return result;
    }
    return result || { ok: false, reason: 'medical-work-required', message: '请先在据点建造医疗设施。' };
}

// 设施面板以动作编号回传选择，每名在营伤员一项；队列与每日次数仍共用原动作编号。
function patientActionId(id) {
    return `treat_wounded:${id}`;
}

export function getBuildingUseView(state, config, lotId, { dayMs = DEFAULT_REALTIME_DAY_MS, getAbilityScore = null } = {}) {
    const camp = state?.camp;
    const lot = camp?.lots?.[lotId];
    if (!lot || !lot.building) return null;
    const bDefs = getBuildingDefsMap(config);
    const bDef = bDefs.get(lot.building.buildingId);
    const kind = resolveKind(lot.building.buildingId, bDef?.category);
    const actionsRaw = BUILDING_USE_CATALOG[kind] || BUILDING_USE_CATALOG.workshop;
    const curDay = Number(state?.clock?.day) || 1;
    const log = camp?.buildingUseLog || {};
    const runningQueue = Array.isArray(camp?.workQueue) ? camp.workQueue.filter((j) => j && j.status === 'running') : [];
    const activeLeadBuildingUseJob = runningQueue.find((j) => j.kind === 'building-use') || null;
    const stationedBonus = Array.isArray(lot.workers) && lot.workers.length > 0 ? 1 : 0;
    const levelBonus = (Number(lot.building.level) || 1) >= 2 ? 1 : 0;
    const care = camp.injuryCare && kind === 'medical';
    const away = care ? activeSquadIds(state) : null;
    const woundedMembers = Object.values(state?.survivors?.byId || {}).filter(s =>
        isWoundedMember(s) && (!care || !away.has(s.id)));
    const leadSurv = state?.survivors?.byId?.lead || null;
    const leadVitals = leadSurv ? getSurvivorVitalTier(leadSurv) : { stamina: 100, energy: 100, checkMod: 0 };
    const vitalBonus = resolveProtagonistVitalCheckMod(state);
    const REST_ACTIONS = new Set(['stoke_fire', 'short_nap', 'simmer_soup']);

    const actions = actionsRaw.map((a) => {
        const key = `${lotId}:${a.id}`;
        const rec = log[key];
        const usedToday = rec && rec.day === curDay ? (Number(rec.count) || 0) : 0;
        const limit = Number(a.dailyLimit) || 1;
        const exhausted = usedToday >= limit;
        const runningJob = runningQueue.find((j) => j.kind === 'building-use' && j.targetId === key) || null;
        const blockedByLeadBusy = Boolean(activeLeadBuildingUseJob && !runningJob);
        const blockedByExhaustedVitals = Boolean(!REST_ACTIONS.has(a.id) && leadVitals.stamina < 10);
        // 兼容 meds / medicine 资源键名
        const resolvedCost = {};
        for (const [resId, amt] of Object.entries(a.cost || {})) {
            if (resId === 'meds' && !Object.prototype.hasOwnProperty.call(camp.resources || {}, 'meds')
                && Object.prototype.hasOwnProperty.call(camp.resources || {}, 'medicine')) {
                resolvedCost.medicine = amt;
            } else {
                resolvedCost[resId] = amt;
            }
        }
        const afford = hasEnoughResources(camp.resources, resolvedCost);
        const blockedByNoWounded = Boolean(a.requiresWounded && woundedMembers.length === 0);
        const timing = formatSlotsAndRealTime(Number(a.durationSlots) || 0.167, dayMs);
        const checkPreview = a.check
            ? previewCampSkillCheck({
                state,
                tags: a.check.tags,
                stat: a.check.stat,
                dc: a.check.dc,
                score: resolveProtagonistStatScore(state, a.check.stat, getAbilityScore),
                bonus: stationedBonus + levelBonus + vitalBonus,
            })
            : null;
        return {
            ...a,
            cost: resolvedCost,
            timing,
            checkPreview,
            usedToday,
            limit,
            exhausted,
            running: Boolean(runningJob),
            runningJobId: runningJob?.id || null,
            blockedByLeadBusy,
            blockedByExhaustedVitals,
            canAfford: afford.ok,
            blockedByNoWounded,
            disabled: exhausted || !afford.ok || blockedByNoWounded || Boolean(runningJob) || blockedByLeadBusy || blockedByExhaustedVitals,
            disabledReason: runningJob
                ? '进行中…'
                : (blockedByLeadBusy
                    ? '主角忙碌中'
                    : (blockedByExhaustedVitals
                        ? '体力透支，请先回帐篷或火塘休整'
                        : (exhausted
                            ? '今日已用'
                            : (blockedByNoWounded ? '全员无伤' : (!afford.ok ? '物资不足' : ''))))),
        };
    });

    return {
        lot,
        bDef,
        kind,
        level: lot.building.level || 1,
        durability: Number.isFinite(Number(lot.durability)) ? Math.round(Number(lot.durability)) : 100,
        stationedIds: Array.isArray(lot.workers) ? lot.workers.slice() : [],
        actions: care ? actions.flatMap(a => {
            if (!a.requiresWounded || !woundedMembers.length) return a;
            const target = treatmentTarget(camp);
            return woundedMembers.map(s => ({
                ...a,
                id: patientActionId(s.id),
                targetSurvivorId: s.id,
                label: `${s.name || s.id} · ${target === s.id ? '疗伤中' : a.label}`,
                running: a.running && target === s.id,
                disabledReason: a.running && target !== s.id ? '主角忙碌中' : a.disabledReason,
            }));
        }) : actions,
        ...(care ? { treatment: actions.find(a => a.requiresWounded), leadAway: away.has('lead') } : {}),
        supportsCraft: kind === 'workshop' || kind === 'salvage',
        woundedCount: woundedMembers.length,
    };
}

// 启动耗时的油画实景设施使用作业（进入 camp.workQueue 并按 8 分钟 = 24 小时同步驱动顶栏时计！）
export function applyBuildingUseWorkStart(state, config, op = {}) {
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'no-camp' };
    ensureLotsDurability(camp);
    const raw = String(op.targetId || '').trim();
    const sep = raw.indexOf(':');
    const lotId = sep > 0 ? raw.slice(0, sep) : '';
    const choice = sep > 0 ? raw.slice(sep + 1) : '';
    const actionId = camp.injuryCare && choice.startsWith('treat_wounded:') ? 'treat_wounded' : choice;
    const targetId = `${lotId}:${actionId}`;
    if (!lotId || !actionId) return { ok: false, reason: 'invalid-building-use-target', message: '设施使用目标格式无效' };

    const view = getBuildingUseView(state, config, lotId);
    if (!view) return { ok: false, reason: 'lot-not-built', message: '该处尚无可用设施。' };
    const treating = camp.injuryCare && actionId === 'treat_wounded';
    const act = treating ? view.treatment : view.actions.find((a) => a.id === actionId);
    const patientId = choice === actionId ? op.targetSurvivorId : choice.slice(actionId.length + 1);
    if (!act) return { ok: false, reason: 'unknown-building-action', message: '未找到该设施的使用功能。' };
    if (act.running) return { ok: false, reason: 'work-already-running', message: `正在进行「${act.label}」` };
    const existingLeadJob = (camp.workQueue || []).find((j) => j && j.status === 'running' && j.kind === 'building-use');
    if (existingLeadJob) {
        return {
            ok: false,
            reason: 'protagonist-busy-building-use',
            message: `主角正在进行「${existingLeadJob.label || '设施事务'}」，待完成后再操作`,
        };
    }
    if (act.exhausted) return { ok: false, reason: 'daily-limit-reached', message: '今日已操作过该项功能。' };
    if (act.blockedByNoWounded) return { ok: false, reason: 'no-wounded', message: '营地眼下无人负伤。' };
    if (!act.canAfford) return { ok: false, reason: 'insufficient-resources', message: '所需物资不足。' };
    if (treating) {
        if (camp.established === false || view.leadAway) {
            return { ok: false, reason: 'camp-unavailable', message: '请回到据点后再疗伤。' };
        }
        if (act.blockedByExhaustedVitals) return { ok: false, reason: 'lead-exhausted', message: '请先休整恢复体力。' };
        if (!view.actions.some(a => a.targetSurvivorId === patientId && a.requiresWounded)) {
            return { ok: false, reason: 'invalid-patient', message: '请选择一名在营伤员。' };
        }
        releaseCampDuty(state, state.survivors.byId[patientId]);
    }

    deductResources(camp, act.cost);
    const day = Number(state.clock?.day) || 1;
    const jobId = String(op.jobId || `job_use_${lotId}_${actionId}_${day}_${camp.workQueue.length + 1}`).slice(0, 80);
    const bName = view.bDef?.name || lotId;
    const job = {
        id: jobId,
        kind: 'building-use',
        targetId,
        lotId,
        actionId,
        targetSurvivorId: patientId || null,
        label: treating ? `${bName}·${state.survivors.byId[patientId].name || patientId}疗伤中` : `${bName}·${act.label}`,
        durationSlots: Math.max(0.05, Number(act.durationSlots) || 0.167),
        progressSlots: 0,
        status: 'running',
        startedDay: day,
    };
    camp.workQueue.push(job);
    return { ok: true, job, action: act, bName };
}

export function completeTimedBuildingUseJob(state, config, job, { getAbilityScore = null, sessionId = 'default' } = {}) {
    if (!job || !job.lotId || !job.actionId) return { ok: false, reason: 'invalid-job' };
    return applyBuildingUseOp(state, config, {
        lotId: job.lotId,
        actionId: job.actionId,
        targetSurvivorId: job.targetSurvivorId || undefined,
    }, { skipCostDeduction: true, fromTimedWork: true, getAbilityScore, sessionId });
}

export function applyBuildingUseOp(
    state,
    config,
    op = {},
    { skipCostDeduction = false, fromTimedWork = false, getAbilityScore = null, sessionId = 'default' } = {},
) {
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'no-camp' };
    const lotId = String(op.lotId || '').trim();
    const actionId = String(op.actionId || '').trim();
    const view = getBuildingUseView(state, config, lotId, { getAbilityScore });
    if (!view) return { ok: false, reason: 'lot-not-built', message: '该处尚无可用设施。' };

    const treating = camp.injuryCare && actionId === 'treat_wounded';
    if (camp.injuryCare && !fromTimedWork && (treating || actionId.startsWith('treat_wounded:'))) {
        return { ok: false, reason: 'medical-work-required', message: '请先安排清创包扎。' };
    }
    const act = treating ? view.treatment : view.actions.find((a) => a.id === actionId);
    if (treating && op.targetSurvivorId && !isWoundedMember(state.survivors.byId[op.targetSurvivorId])) {
        return { ok: false, reason: 'invalid-patient', message: '该伤员已无需处理。' };
    }
    if (!act) return { ok: false, reason: 'unknown-building-action', message: '未找到该设施的使用功能。' };
    if (act.exhausted) return { ok: false, reason: 'daily-limit-reached', message: '今日已操作过该项功能。' };
    if (act.blockedByNoWounded) return { ok: false, reason: 'no-wounded', message: '营地眼下无人负伤。' };
    if (act.blockedByExhaustedVitals) return { ok: false, reason: 'lead-exhausted', message: '体力已近透支，先烤火、喝碗热汤或小憩恢复体力。' };
    if (!skipCostDeduction && !act.canAfford) return { ok: false, reason: 'insufficient-resources', message: '所需物资不足。' };

    if (!skipCostDeduction) {
        deductResources(camp, act.cost);
    }
    const curDay = Number(state?.clock?.day) || 1;
    const log = ensureBuildingUseLog(camp);
    const key = `${lotId}:${actionId}`;
    const prev = log[key];
    log[key] = { day: curDay, count: (prev && prev.day === curDay ? prev.count : 0) + 1 };

    const stationedBonus = view.stationedIds.length > 0 ? 1 : 0;
    const levelBonus = view.level >= 2 ? 1 : 0;
    const vitalBonus = resolveProtagonistVitalCheckMod(state);
    const checkResult = act.check
        ? runCampSkillCheck({
            state,
            tags: act.check.tags,
            stat: act.check.stat,
            dc: act.check.dc,
            score: resolveProtagonistStatScore(state, act.check.stat, getAbilityScore),
            bonus: stationedBonus + levelBonus + vitalBonus,
            seed: `${sessionId}|buse|${curDay}|${lotId}|${actionId}|${log[key].count}`,
        })
        : null;
    const checkPassed = !checkResult || checkResult.passed;

    let message = `${act.label}完成。`;
    let clueFound = false;

    const leadSurv = state?.survivors?.byId?.lead || null;
    const campName = camp.name || '避难所';
    if (actionId === 'stoke_fire') {
        camp.morale = Math.min(100, readMorale(camp.morale) + 4);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: 14, energyDelta: 20 });
        message = '炉火重新旺了起来，围炉歇息片刻精神回暖（士气 +4、主角体力 +14、精力 +20）。';
    } else if (actionId === 'simmer_soup') {
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: 16, energyDelta: 16 });
        if (checkPassed) {
            camp.battleBuff = { id: 'hot_meal', name: '热汤补给', maxHpBonus: 12, startEnergy: 1, shieldBonus: 6, source: 'hearth' };
            camp.morale = Math.min(100, readMorale(camp.morale) + 2);
            message = '火候拿捏得恰到好处，浓香热汤分到每个人手里，下场作战获得强效热餐增益（生命上限+12、首回合能量+1、士气+2、体精+16）。';
        } else {
            camp.battleBuff = { id: 'hot_meal', name: '清汤热饮', maxHpBonus: 6, startEnergy: 0, shieldBonus: 3, source: 'hearth' };
            camp.morale = Math.min(100, readMorale(camp.morale) + 1);
            message = '火候稍欠、汤熬得偏淡，但热乎下肚仍稳了些神，下场作战获得轻度热饮增益（生命上限+6、士气+1、体精+16）。';
        }
    } else if (actionId === 'gather_kindling') {
        applyResourceChange(camp, config, 'wood', 3);
        applyResourceChange(camp, config, 'scrap', 2);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -10, energyDelta: -6 });
        message = `绕着「${campName}」外沿拆捡了一捆干木与废铁（木材 +3、废铁 +2、主角体力 -10）。`;
    } else if (actionId === 'short_nap') {
        camp.morale = Math.min(100, readMorale(camp.morale) + 3);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: 34, energyDelta: 32 });
        if (!fromTimedWork) {
            const step = applyClockOp(state.clock, { v: 1, op: 'clock', advance: 1, reason: '棚内小憩' });
            if (step.ok) state.clock = step.clock;
        }
        message = fromTimedWork
            ? '在帐篷里合眼歇满 3 小时，体力与精力大幅回充（士气 +3、体力 +34、精力 +32）。'
            : '在帐篷里合眼歇了一阵，体力精力大幅回充（士气 +3、体力 +34、精力 +32，过去 6 小时）。';
    } else if (actionId === 'draw_water') {
        applyResourceChange(camp, config, 'water', 2);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -8, energyDelta: -4 });
        message = '手摇井辘轳多提了两桶清水（净水 +2、主角体力 -8）。';
    } else if (actionId === 'tend_garden') {
        applyResourceChange(camp, config, 'food', 3);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -9, energyDelta: -5 });
        message = '亲手翻土采摘了一筐鲜菜（口粮 +3、主角体力 -9）。';
    } else if (actionId === 'salvage_sort') {
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -10, energyDelta: -6 });
        if (view.kind === 'salvage') {
            if (checkPassed) {
                applyResourceChange(camp, config, 'wood', 2);
                applyResourceChange(camp, config, 'scrap', 2);
                message = '手法利落，拆拣出完整可用的好料（木材 +2、废铁 +2）。';
            } else {
                applyResourceChange(camp, config, 'wood', 1);
                message = '锈死榫头掰断了几处，折腾半天只拆下些零碎木料（木材 +1）。';
            }
        } else if (checkPassed) {
            applyResourceChange(camp, config, 'scrap', 2);
            message = '条理清晰，清点工坊料架补回一批趁手铁件（废铁 +2）。';
        } else {
            applyResourceChange(camp, config, 'scrap', 1);
            message = '料架杂乱锈蚀，只翻出少量勉强能用的废铁（废铁 +1）。';
        }
    } else if (actionId === 'sharpen_tools' || actionId === 'audit_meds' || actionId === 'reinforce_latch') {
        camp.morale = Math.min(100, readMorale(camp.morale) + 2);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -6, energyDelta: -5 });
        message = `${act.label}完毕，大伙安心不少（士气 +2）。`;
    } else if (actionId === 'sweep_light') {
        camp.morale = Math.min(100, readMorale(camp.morale) + 3);
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -5, energyDelta: -8 });
        message = '探照灯死角已校准，夜防更有把握（士气 +3）。';
    } else if (actionId === 'treat_wounded') {
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -6, energyDelta: -8 });
        // 标记前开工的旧作业可能没有目标，保留其原本的选人方式。
        const target = op.targetSurvivorId && state.survivors?.byId?.[op.targetSurvivorId];
        const patient = isWoundedMember(target) ? target : Object.values(state.survivors?.byId || {}).find(isWoundedMember);
        if (patient) {
            if (treating) easeInjury(patient, checkPassed ? INJURY_CARE.success : INJURY_CARE.failure);
            if (checkPassed) {
                const first = patient.wounds?.[0];
                // 普通战报可能只记录伤口而没有伤势值；单次不能让重伤直接痊愈。
                if (treating && !patient.injury && isHeavyWound(first)) {
                    patient.wounds[0] = { label: '包扎后的轻伤', severity: 'light' };
                } else if (Array.isArray(patient.wounds) && patient.wounds.length > 0) patient.wounds = patient.wounds.slice(1);
                if (!treating && (Number(patient.injury) || 0) > 0) patient.injury = Math.max(0, Number(patient.injury) - 35);
                adjustSurvivorVitals(patient, { staminaDelta: 12, energyDelta: 12 });
                camp.morale = Math.min(100, readMorale(camp.morale) + 3);
                message = `清创手法稳妥，已替「${patient.name || patient.id}」妥善处理创口与内伤（伤势显著好转、士气 +3）。`;
            } else {
                if (!treating && (Number(patient.injury) || 0) > 0) patient.injury = Math.max(0, Number(patient.injury) - 12);
                camp.morale = Math.min(100, readMorale(camp.morale) + 1);
                message = `替「${patient.name || patient.id}」止了血并稳住伤情，但创面较深仍需后续再理（士气 +1）。`;
            }
        }
    } else if (FACILITY_DEDUCTION_MATRIX[actionId]) {
        if (leadSurv) adjustSurvivorVitals(leadSurv, { staminaDelta: -7, energyDelta: -8 });
        const spec = FACILITY_DEDUCTION_MATRIX[actionId];
        const activeThreat = state.threat?.active;
        if (activeThreat && activeThreat.status !== 'resolved' && activeThreat.intelLevel < activeThreat.maxIntel) {
            if (!checkPassed) {
                const failFlavor = {
                    test_water: '井水浑浊难辨，这次化验没能揪出确切异样。',
                    inspect_soil: '风沙把土面痕迹抹得七零八落，没能辨出有效线索。',
                    check_bunks: '棚里杂物太多，粗略翻了一遍未能看出端倪。',
                    patrol_wall: '墙外灰雾低垂、风声呼啸，巡了一圈没听真切动静。',
                    tower_lookout: '远方沙雾翻涌遮住视线，望远镜里只见一片模糊。',
                }[actionId] || '细查了一阵却被环境干扰，这次没能发现确切线索。';
                message = failFlavor;
            } else {
                const matched = spec.matches.includes(activeThreat.archetype);
                if (matched) {
                    const text = spec.hitText[activeThreat.archetype] || '在设施现场捕捉到了逼近危机的关键异常。';
                    const cRes = applyThreatClueOp(state, {
                        v: 1,
                        op: 'threat-clue',
                        threatId: activeThreat.id,
                        channel: 'facility-check',
                        clueKey: `fac:${activeThreat.id}:${actionId}`,
                        sourceName: view.bDef?.name || '设施排查',
                        text,
                    });
                    if (cRes.ok && !cRes.duplicate) {
                        clueFound = true;
                        message = `查获对口线索（${activeThreat.intelLevel}/${activeThreat.maxIntel}）：${text}`;
                    } else {
                        message = '这处异常先前已经核实过了，需换个方向继续排查。';
                    }
                } else {
                    if (!Array.isArray(activeThreat.eliminatedArchetypes)) activeThreat.eliminatedArchetypes = [];
                    for (const elim of spec.eliminates || []) {
                        if (elim !== activeThreat.archetype && !activeThreat.eliminatedArchetypes.includes(elim)) {
                            activeThreat.eliminatedArchetypes.push(elim);
                        }
                    }
                    camp.morale = Math.min(100, readMorale(camp.morale) + 1);
                    message = `${spec.missText}（未得新线索，已收窄排查方向）`;
                }
            }
        } else {
            camp.morale = Math.min(100, readMorale(camp.morale) + 1);
            message = '四周仔细巡查了一遍，情况都在掌握之中（士气 +1）。';
        }
    }

    camp.lastBuildingUseOutcome = {
        day: curDay,
        lotId,
        actionId,
        label: act.label,
        buildingName: view.bDef?.name || lotId,
        message,
        clueFound,
        check: checkResult ? {
            passed: checkResult.passed,
            tier: checkResult.tier,
            stat: checkResult.stat,
            statLabel: checkResult.statLabel,
            outcomeBadge: checkResult.outcomeBadge,
        } : null,
    };
    return { ok: true, message, actionId, lotId, clueFound, check: camp.lastBuildingUseOutcome.check };
}
