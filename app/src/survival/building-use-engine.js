// 油画实景建筑「现场使用功能」纯函数引擎（与布防图纸的建造/升级/修缮严格解耦）。
// 原则：
// 1. 在油画实景走近任意已建成建筑，只呈现驻守人员与该建筑真实可用的日常/生存互动功能；
// 2. 所有使用功能均通过校验后的 building-use op 重放落盘，具备每日冷却与真实资源/士气/疗伤/情报/热餐收益；
// 3. 绝不在此暴露空地建造、建筑升级、拆除或调岗等指挥桌工程操作。

import { applyResourceChange, deductResources, getBuildingDefsMap, hasEnoughResources } from './camp-engine.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { applyClockOp } from './clock.js';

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
            dailyLimit: 1,
            desc: '往火塘里再压一把干柴，驱散夜寒、安抚人心。',
        },
        {
            id: 'simmer_soup',
            label: '熬一锅热汤',
            effectTag: '下战热餐增益',
            cost: { food: 2, water: 1 },
            dailyLimit: 1,
            desc: '趁炉火正旺炖一锅浓汤，全员下场迎击时更扛揍。',
        },
        {
            id: 'gather_kindling',
            label: '院边拆捡柴铁',
            effectTag: '木材 +3 · 废铁 +2',
            cost: {},
            dailyLimit: 1,
            desc: '趁空档绕着旧砖窑外沿拆几块旧木板与锈铁片救急。',
        },
    ]),
    tent: Object.freeze([
        {
            id: 'short_nap',
            label: '棚内小憩',
            effectTag: '休整 6 小时 · 士气 +2',
            cost: {},
            dailyLimit: 2,
            desc: '钻进帆布棚合眼歇一阵，缓一口紧绷的神经。',
        },
        {
            id: 'check_bunks',
            label: '查验铺盖防潮',
            effectTag: '察觉寒潮/异象',
            cost: {},
            dailyLimit: 1,
            desc: '摸摸被褥潮气与风缝，顺手留意营地里的动静。',
        },
    ]),
    well: Object.freeze([
        {
            id: 'draw_water',
            label: '亲手摇水',
            effectTag: '净水 +2',
            cost: {},
            dailyLimit: 1,
            desc: '摇动铁辘轳多打两桶清水补进水缸。',
        },
        {
            id: 'test_water',
            label: '验看水质',
            effectTag: '查探酸雨/污染线索',
            cost: {},
            dailyLimit: 1,
            desc: '舀一瓢井水闻味验色，及早防备酸雨与水源污染。',
        },
    ]),
    garden: Object.freeze([
        {
            id: 'tend_garden',
            label: '翻土采摘',
            effectTag: '口粮 +3',
            cost: { water: 1 },
            dailyLimit: 1,
            desc: '给菜畦浇水除草，顺手摘回一筐能下锅的鲜菜。',
        },
        {
            id: 'inspect_soil',
            label: '细查泥垄',
            effectTag: '查探异兽/天灾痕迹',
            cost: {},
            dailyLimit: 1,
            desc: '蹲下察看土面抓痕与酸斑，摸清外围风向。',
        },
    ]),
    salvage: Object.freeze([
        {
            id: 'salvage_sort',
            label: '亲手拆拣',
            effectTag: '木材 +2 · 废铁 +2',
            cost: {},
            dailyLimit: 1,
            desc: '翻拣角落堆着的残木与锈铁件，剔出趁手好料。',
        },
        {
            id: 'sharpen_tools',
            label: '打磨工具',
            effectTag: '士气 +2',
            cost: {},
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
            dailyLimit: 1,
            desc: '把工坊台面散落的螺母铁片重新归类入库。',
        },
        {
            id: 'sharpen_tools',
            label: '校修器械',
            effectTag: '士气 +2',
            cost: {},
            dailyLimit: 1,
            desc: '顺手紧固工坊虎钳与器具，整备战备台。',
        },
    ]),
    medical: Object.freeze([
        {
            id: 'treat_wounded',
            label: '清创包扎',
            effectTag: '治愈 1 名伤员 · 士气 +3',
            cost: { meds: 1 },
            dailyLimit: 2,
            requiresWounded: true,
            desc: '用干净敷料替负伤同伴重新清创上药。',
        },
        {
            id: 'audit_meds',
            label: '盘点药柜',
            effectTag: '士气 +2',
            cost: {},
            dailyLimit: 1,
            desc: '核对绷带与抗生素余量，安稳伤员情绪。',
        },
    ]),
    wall: Object.freeze([
        {
            id: 'patrol_wall',
            label: '登墙巡哨',
            effectTag: '侦获外围线索',
            cost: {},
            dailyLimit: 1,
            desc: '顺着墙垛走一圈，竖耳细听围墙外的荒原动静。',
        },
        {
            id: 'reinforce_latch',
            label: '巡检门闩',
            effectTag: '士气 +2',
            cost: {},
            dailyLimit: 1,
            desc: '把铁栅与门闩逐一敲紧，让守夜人心里有底。',
        },
    ]),
    watchtower: Object.freeze([
        {
            id: 'tower_lookout',
            label: '登塔远眺',
            effectTag: '侦获威胁线索',
            cost: {},
            dailyLimit: 1,
            desc: '爬上瞭望台举起望远镜，扫视远方旧国道与雾线。',
        },
        {
            id: 'sweep_light',
            label: '校准探照灯',
            effectTag: '士气 +3',
            cost: { scrap: 1 },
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

export function getBuildingUseView(state, config, lotId) {
    const camp = state?.camp;
    const lot = camp?.lots?.[lotId];
    if (!lot || !lot.building) return null;
    const bDefs = getBuildingDefsMap(config);
    const bDef = bDefs.get(lot.building.buildingId);
    const kind = resolveKind(lot.building.buildingId, bDef?.category);
    const actionsRaw = BUILDING_USE_CATALOG[kind] || BUILDING_USE_CATALOG.workshop;
    const curDay = Number(state?.clock?.day) || 1;
    const log = camp?.buildingUseLog || {};
    const woundedMembers = Object.values(state?.survivors?.byId || {}).filter(
        (s) => s && s.status === 'member' && Array.isArray(s.wounds) && s.wounds.length > 0,
    );

    const actions = actionsRaw.map((a) => {
        const key = `${lotId}:${a.id}`;
        const rec = log[key];
        const usedToday = rec && rec.day === curDay ? (Number(rec.count) || 0) : 0;
        const limit = Number(a.dailyLimit) || 1;
        const exhausted = usedToday >= limit;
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
        return {
            ...a,
            cost: resolvedCost,
            usedToday,
            limit,
            exhausted,
            canAfford: afford.ok,
            blockedByNoWounded,
            disabled: exhausted || !afford.ok || blockedByNoWounded,
            disabledReason: exhausted
                ? '今日已用'
                : (blockedByNoWounded ? '全员无伤' : (!afford.ok ? '物资不足' : '')),
        };
    });

    return {
        lot,
        bDef,
        kind,
        level: lot.building.level || 1,
        durability: Number.isFinite(Number(lot.durability)) ? Math.round(Number(lot.durability)) : 100,
        stationedIds: Array.isArray(lot.workers) ? lot.workers.slice() : [],
        actions,
        supportsCraft: kind === 'workshop' || kind === 'salvage',
        woundedCount: woundedMembers.length,
    };
}

export function applyBuildingUseOp(state, config, op = {}) {
    const camp = state?.camp;
    if (!camp) return { ok: false, reason: 'no-camp' };
    const lotId = String(op.lotId || '').trim();
    const actionId = String(op.actionId || '').trim();
    const view = getBuildingUseView(state, config, lotId);
    if (!view) return { ok: false, reason: 'lot-not-built', message: '该处尚无可用设施。' };

    const act = view.actions.find((a) => a.id === actionId);
    if (!act) return { ok: false, reason: 'unknown-building-action', message: '未找到该设施的使用功能。' };
    if (act.exhausted) return { ok: false, reason: 'daily-limit-reached', message: '今日已操作过该项功能。' };
    if (act.blockedByNoWounded) return { ok: false, reason: 'no-wounded', message: '营地眼下无人负伤。' };
    if (!act.canAfford) return { ok: false, reason: 'insufficient-resources', message: '所需物资不足。' };

    deductResources(camp, act.cost);
    const curDay = Number(state?.clock?.day) || 1;
    const log = ensureBuildingUseLog(camp);
    const key = `${lotId}:${actionId}`;
    const prev = log[key];
    log[key] = { day: curDay, count: (prev && prev.day === curDay ? prev.count : 0) + 1 };

    let message = `${act.label}完成。`;

    if (actionId === 'stoke_fire') {
        camp.morale = Math.min(100, (Number(camp.morale) || 60) + 4);
        message = '炉火重新旺了起来，大伙的士气回暖（士气 +4）。';
    } else if (actionId === 'simmer_soup') {
        camp.battleBuff = { id: 'hot_meal', name: '热汤补给', hpBonus: 12, shieldBonus: 6, source: 'hearth' };
        camp.morale = Math.min(100, (Number(camp.morale) || 60) + 2);
        message = '热汤分到每个人手里，下场迎击全员获得热餐增益。';
    } else if (actionId === 'gather_kindling') {
        applyResourceChange(camp, config, 'wood', 3);
        applyResourceChange(camp, config, 'scrap', 2);
        message = '绕着旧砖窑边角拆捡了一捆干木与废铁（木材 +3、废铁 +2）。';
    } else if (actionId === 'short_nap') {
        camp.morale = Math.min(100, (Number(camp.morale) || 60) + 2);
        const step = applyClockOp(state.clock, { v: 1, op: 'clock', advance: 1, reason: '棚内小憩' });
        if (step.ok) state.clock = step.clock;
        message = '在帐篷里合眼歇了一阵，精神稍缓（士气 +2，过去 6 小时）。';
    } else if (actionId === 'draw_water') {
        applyResourceChange(camp, config, 'water', 2);
        message = '手摇井辘轳多提了两桶清水（净水 +2）。';
    } else if (actionId === 'tend_garden') {
        applyResourceChange(camp, config, 'food', 3);
        message = '亲手翻土采摘了一筐鲜菜（口粮 +3）。';
    } else if (actionId === 'salvage_sort') {
        if (view.kind === 'salvage') {
            applyResourceChange(camp, config, 'wood', 2);
            applyResourceChange(camp, config, 'scrap', 2);
            message = '拆拣出还能用的好料（木材 +2、废铁 +2）。';
        } else {
            applyResourceChange(camp, config, 'scrap', 2);
            message = '清点工坊料架补回一批铁件（废铁 +2）。';
        }
    } else if (actionId === 'sharpen_tools' || actionId === 'audit_meds' || actionId === 'reinforce_latch') {
        camp.morale = Math.min(100, (Number(camp.morale) || 60) + 2);
        message = `${act.label}完毕，大伙安心不少（士气 +2）。`;
    } else if (actionId === 'sweep_light') {
        camp.morale = Math.min(100, (Number(camp.morale) || 60) + 3);
        message = '探照灯死角已校准，夜防更有把握（士气 +3）。';
    } else if (actionId === 'treat_wounded') {
        const members = Object.values(state?.survivors?.byId || {});
        const patient = (op.targetSurvivorId && state.survivors?.byId?.[op.targetSurvivorId])
            || members.find((s) => s && s.status === 'member' && Array.isArray(s.wounds) && s.wounds.length > 0);
        if (patient && Array.isArray(patient.wounds) && patient.wounds.length > 0) {
            patient.wounds = patient.wounds.slice(1);
            camp.morale = Math.min(100, (Number(camp.morale) || 60) + 3);
            message = `已替「${patient.name || patient.id}」清创包扎，伤势明显好转（士气 +3）。`;
        }
    } else if (['test_water', 'inspect_soil', 'check_bunks', 'patrol_wall', 'tower_lookout'].includes(actionId)) {
        const clueTextMap = {
            test_water: '井水泛起细微酸涩浮沫，空气里飘着刺鼻硫味。',
            inspect_soil: '菜垄边沿泥土留着深陷的杂乱痕印与焦黄叶斑。',
            check_bunks: '半夜风从木缝钻进来冷得反常，营里的狗一直朝外低吠。',
            patrol_wall: '墙垛外荒草起伏，远处暗影里有成群移动的轮廓。',
            tower_lookout: '顺着望远镜扫过旧国道，清晰捕捉到了迫近目标的动向。',
        };
        if (state.threat?.active && state.threat.active.intelLevel < state.threat.active.maxIntel) {
            const cRes = applyThreatClueOp(state, {
                v: 1,
                op: 'threat-clue',
                channel: 'recon',
                sourceName: view.bDef?.name || '营地巡查',
                text: clueTextMap[actionId] || '在设施现场发现了逼近威胁的痕迹。',
            });
            if (cRes.ok) {
                message = `查获新线索（${state.threat.active.intelLevel}/${state.threat.active.maxIntel}）：${clueTextMap[actionId]}`;
            } else {
                message = '仔细查探了一圈，眼下暂无新的异样。';
            }
        } else {
            camp.morale = Math.min(100, (Number(camp.morale) || 60) + 1);
            message = '四周仔细巡查了一遍，情况都在掌握之中（士气 +1）。';
        }
    }

    return { ok: true, message, actionId, lotId };
}
