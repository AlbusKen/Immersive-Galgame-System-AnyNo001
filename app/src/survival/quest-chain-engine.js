// 跨区调查与外部带队搜救任务链引擎（纯函数，无宿主/UI 依赖）。
// 核心玩法闭环：
// 1. 案件由 AI 世界导演结合当前营地真实人员与已解锁分区动态编排（支持断网/首日精编兜底模板）；
// 2. 主角棋子在「油画实景」跨区自由走动，实地靠近地面物证（鞋印、破布、血渍、电波纸条）点击勘查，
//    或走近目击同伴攀谈追问，逐步推进调查链；
// 3. 营内线索汇合后，动态在「探索」页解锁限时高危外部搜救/追猎目标（如「[搜救] 旧公路加油站」）；
// 4. 带队出征并在时限内拿下遭遇战/搜救任务 → 触发主AI IGS 结局演出，人安然归来、士气大振并解锁大威胁线索；
//    若拖延过期或弱队硬闯失利 → 酿成险情恶化/减员伤亡的残酷后果！

import { applyResourceChange } from './camp-engine.js';
import { applyThreatClueOp } from './threat-intel-engine.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { listUnlockedZones } from './zone-map-engine.js';
import { readMorale } from './morale.js';
import { ensureSurvivorRecord, assignPersonalQuest } from './survivor-engine.js';

function resolveQuestResourceKey(camp, resId) {
    if (resId === 'meds' && camp?.resources
        && !Object.prototype.hasOwnProperty.call(camp.resources, 'meds')
        && Object.prototype.hasOwnProperty.call(camp.resources, 'medicine')) {
        return 'medicine';
    }
    return resId;
}

function hashStr(text) {
    let h = 2166136261 >>> 0;
    const str = String(text ?? '');
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

export const QUEST_CHAIN_ARCHETYPES = Object.freeze([
    {
        id: 'missing_child',
        kind: 'missing_person',
        titleTemplate: '失踪的{victim}',
        shortLabel: '寻人',
        summaryTemplate: '{victim}傍晚起没回火塘边，枕边少了一袋干粮，得趁天彻底黑透前顺着营里留下的痕迹找出来。',
        deadlineDays: 2,
        expeditionDest: {
            id: 'quest-rescue-gas-station',
            name: '[搜救] 旧公路加油站',
            danger: 'high',
            travelSlots: 2,
            survivorChance: 0,
            description: '足迹一路拖向北边三里外的塌顶加油站，废油罐后传来游荡感染者的嘶哑低吼。',
            lootTable: [
                { resource: 'food', min: 4, max: 8, weight: 40 },
                { resource: 'medicine', min: 2, max: 4, weight: 35 },
                { resource: 'scrap', min: 5, max: 10, weight: 25 },
            ],
            enemyPool: ['游荡感染者', '废墟潜行尸', '变异腐犬'],
            isQuestRescue: true,
        },
        rewardResources: { morale: 10, food: 4 },
        penaltyResources: { morale: -14 },
        threatClueOnResolve: '搜救归途在旧公路旁发现了成群变异体迁徙留下的拖拽痕，确认了近期逼近威胁的动向。',
    },
    {
        id: 'stolen_antibiotics',
        kind: 'theft',
        titleTemplate: '失窃的抗生素',
        shortLabel: '追赃',
        summaryTemplate: '医务药箱锁扣被撬开，半盒救命抗生素不翼而飞，泥地上留着几滴匆忙洒下的碘伏。',
        deadlineDays: 2,
        expeditionDest: {
            id: 'quest-pursuit-crossroad',
            name: '[截停] 荒原黑市岔口',
            danger: 'high',
            travelSlots: 2,
            survivorChance: 0,
            description: '线索指向旧铁路桥洞下的黑商接头点，盗药者正打算拿营地的救命药换取弹药逃亡。',
            lootTable: [
                { resource: 'medicine', min: 4, max: 7, weight: 65 },
                { resource: 'scrap', min: 4, max: 8, weight: 35 },
            ],
            enemyPool: ['黑市武装贩子', '荒原掠夺者'],
            isQuestRescue: true,
        },
        rewardResources: { medicine: 5, morale: 8 },
        penaltyResources: { medicine: -3, morale: -10 },
        threatClueOnResolve: '从黑商怀里搜出了一份画着避难所外墙弱点的手绘草图，揭露了外部敌对势力。',
    },
    {
        id: 'predator_blood_trail',
        kind: 'predator_trail',
        titleTemplate: '渗血的抓痕',
        shortLabel: '追猎',
        summaryTemplate: '昨夜营地外沿传来撕咬声，篱笆旁撒着带血的毛皮与深抠进木板的爪印，那畜生还会再来。',
        deadlineDays: 3,
        expeditionDest: {
            id: 'quest-hunt-wolf-den',
            name: '[追猎] 腐狼岩洞巢穴',
            danger: 'high',
            travelSlots: 2,
            survivorChance: 0,
            description: '沿血迹翻过北坡干沟即可堵住变异腐狼的藏身处，趁白天端掉巢穴能换来数日安宁。',
            lootTable: [
                { resource: 'food', min: 6, max: 12, weight: 60 },
                { resource: 'scrap', min: 3, max: 6, weight: 40 },
            ],
            enemyPool: ['变异腐狼头领', '畸变荒原狼'],
            isQuestRescue: true,
        },
        rewardResources: { food: 8, morale: 9 },
        penaltyResources: { food: -5, morale: -10 },
        threatClueOnResolve: '狼巢外围满是被更大股迁徙兽群驱赶逃难的脚印，预警了真正的荒原兽潮！',
    },
    {
        id: 'faint_radio_sos',
        kind: 'distress_signal',
        titleTemplate: '断续求救电波',
        shortLabel: '电波',
        summaryTemplate: '短波频道里断断续续传来旧防线频率的摩尔斯呼救，似乎有幸存者被困在附近废墟里。',
        deadlineDays: 3,
        recruitsSurvivor: true,
        expeditionDest: {
            id: 'quest-rescue-clinic-basement',
            name: '[营救] 隔离诊所地下室',
            danger: 'high',
            travelSlots: 3,
            survivorChance: 0.95,
            description: '破译出的坐标指向旧城区半塌诊所的防空门后，困守的幸存者弹尽粮绝，外围已被变异体围死。',
            lootTable: [
                { resource: 'medicine', min: 3, max: 6, weight: 50 },
                { resource: 'water', min: 4, max: 8, weight: 50 },
            ],
            enemyPool: ['医院暴徒', '重甲感染者'],
            isQuestRescue: true,
        },
        rewardResources: { medicine: 4, water: 5, morale: 12 },
        penaltyResources: { morale: -8 },
        threatClueOnResolve: '获救的旧防线信号员交出了附近武装团伙与尸潮的无线电监听记录。',
    },
]);

export function createInitialQuestsState() {
    return {
        byId: {},
        order: [],
        completed: [],
        ops: [],
    };
}

export function ensureQuestsState(state) {
    if (!state || typeof state !== 'object') return createInitialQuestsState();
    if (!state.quests || !state.quests.byId) {
        state.quests = createInitialQuestsState();
    }
    return state.quests;
}

function listRealNonLeadMembers(state) {
    return Object.values(state?.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && s.status === 'member');
}

function pickSurvivorNameForQuest(state, seed) {
    const members = listRealNonLeadMembers(state);
    if (!members.length) {
        return { witnessId: null, witnessName: '值夜哨位', victimId: null, victimName: '' };
    }
    const witness = members[hashStr(`witness|${seed}`) % members.length];
    const others = members.filter((m) => m.id !== witness.id);
    if (!others.length) {
        return {
            witnessId: witness.id,
            witnessName: witness.name || witness.id,
            victimId: null,
            victimName: '',
        };
    }
    const victim = others[hashStr(`victim|${seed}`) % others.length];
    return {
        witnessId: witness.id,
        witnessName: witness.name || witness.id,
        victimId: victim.id,
        victimName: victim.name || victim.id,
    };
}

// 为一条任务链根据当前已解锁分区动态铺设跨区实地物证与目击者步骤
export function buildInvestigationChain({
    state,
    archetypeId = '',
    customSpec = null,
    day = 1,
    seed = 'q1',
} = {}) {
    const unlocked = listUnlockedZones(state);
    const unlockedIds = new Set(unlocked.map((z) => z.id));
    const hasFarm = unlockedIds.has('farm_slope');
    const hasWall = unlockedIds.has('outer_wall');
    const hasGate = unlockedIds.has('wasteland_gate');
    const campName = state?.camp?.name || '避难所';

    const cast = pickSurvivorNameForQuest(state, `${seed}|${day}`);
    const hasExplicitVictim = Boolean(String(customSpec?.victimName || '').trim());
    let resolvedArchId = String(archetypeId || '').trim();
    // 绝不凭空编造营地里不存在的“小安”：若未显式指定目标且当前营地非主角成员不足 2 人，自动改派真实荒原任务链
    if (!resolvedArchId || resolvedArchId === 'auto' || (resolvedArchId === 'missing_child' && !hasExplicitVictim && !cast.victimName)) {
        resolvedArchId = pickRecommendedQuestArchetype(state);
    }
    const arch = QUEST_CHAIN_ARCHETYPES.find((a) => a.id === resolvedArchId) || QUEST_CHAIN_ARCHETYPES[3];
    const victim = String(customSpec?.victimName || cast.victimName || '');
    const title = String(customSpec?.title || (victim ? arch.titleTemplate.replace('{victim}', victim) : arch.titleTemplate.replace('{victim}', '失联同伴')));
    const summary = String(customSpec?.summary || arch.summaryTemplate.replace('{victim}', victim || '失联同伴'));
    const questId = String(customSpec?.id || `qc_${arch.id}_d${day}_${(hashStr(`${seed}|${title}`) % 900) + 100}`);

    let steps = [];
    if (Array.isArray(customSpec?.steps) && customSpec.steps.length >= 2) {
        steps = customSpec.steps.map((s, idx) => ({
            id: String(s.id || `s${idx + 1}`),
            order: idx,
            kind: s.kind === 'npc_ask' ? 'npc_ask' : (s.kind === 'expedition_rescue' ? 'expedition_rescue' : 'zone_clue'),
            zoneId: unlockedIds.has(s.zoneId) ? s.zoneId : 'kiln_yard',
            xPct: Number.isFinite(Number(s.xPct)) ? Number(s.xPct) : 52,
            yPct: Number.isFinite(Number(s.yPct)) ? Number(s.yPct) : 55,
            markerLabel: String(s.markerLabel || '异常痕迹').slice(0, 16),
            npcId: s.npcId || null,
            hint: String(s.hint || '').slice(0, 120),
            discoveryText: String(s.discoveryText || '发现一条关键线索。').slice(0, 220),
            completed: false,
            completedDay: null,
        }));
    } else if (arch.id === 'missing_child') {
        steps = [
            {
                id: 's1_bedroll',
                order: 0,
                kind: 'zone_clue',
                zoneId: 'kiln_yard',
                xPct: 62,
                yPct: 58,
                markerLabel: '翻乱的铺盖',
                hint: `先在「${campName}」内院查查${victim || '同伴'}的落脚处。`,
                discoveryText: `${victim || '失联同伴'}的铺盖还带着余温，枕头下少了一小袋干粮，泥地上有一串朝${hasFarm ? '东侧农牧坡' : '北门荒原路口'}延伸的急促泥鞋印。`,
                completed: false,
                completedDay: null,
            },
            ...(hasFarm ? [{
                id: 's2_farm_prints',
                order: 1,
                kind: 'zone_clue',
                zoneId: 'farm_slope',
                xPct: 44,
                yPct: 62,
                markerLabel: '菜垄小鞋印',
                hint: '顺着泥鞋印去东侧农牧坡找找。',
                discoveryText: `湿泥菜垄间留着歪斜的小脚印和一只沾满泥巴的布偶耳朵，足迹穿过坡地直奔${hasWall ? '南侧外墙带' : '北门荒原路口'}！`,
                completed: false,
                completedDay: null,
            }] : []),
            ...(hasWall ? [{
                id: 's3_wall_cloth',
                order: 2,
                kind: 'zone_clue',
                zoneId: 'outer_wall',
                xPct: 58,
                yPct: 54,
                markerLabel: '铁丝网红布条',
                hint: '去南侧外墙带检查围栏缺口。',
                discoveryText: `外墙铁丝网下方的狗洞被扒开过，刺铁丝上挂着一小片${victim}外套扯破的红布条——人钻出围墙绕向北边旧公路了！`,
                completed: false,
                completedDay: null,
            }] : []),
            {
                id: 's4_gate_tracks',
                order: 3,
                kind: 'zone_clue',
                zoneId: hasGate ? 'wasteland_gate' : 'kiln_yard',
                xPct: 52,
                yPct: 38,
                markerLabel: '旧公路足迹',
                hint: '赶往荒原路口追踪出营足迹。',
                discoveryText: `北门外旧公路路碑下，细小脚印旁叠着几道拖拽拖沓的感染者爪痕，一路通向三里外的「旧公路加油站」！必须立刻带队出营搜救！`,
                completed: false,
                completedDay: null,
            },
        ];
    } else if (arch.id === 'stolen_antibiotics') {
        steps = [
            {
                id: 's1_iodine',
                order: 0,
                kind: 'zone_clue',
                zoneId: 'kiln_yard',
                xPct: 40,
                yPct: 48,
                markerLabel: '撒落的碘伏渍',
                hint: '在内院医务处附近查看药箱撬痕。',
                discoveryText: `药箱铁扣是被短撬棍硬拧开的，棕黄色碘伏一路滴向${hasWall ? '南侧外墙带' : '北门荒原路口'}。`,
                completed: false,
                completedDay: null,
            },
            ...(hasWall ? [{
                id: 's2_wall_crowbar',
                order: 1,
                kind: 'zone_clue',
                zoneId: 'outer_wall',
                xPct: 42,
                yPct: 58,
                markerLabel: '半截火柴盒',
                hint: '去南侧外墙带追查偷运缺口。',
                discoveryText: '暗沟排水口卡着半截黑市常用的红磷火柴盒，里头折着一张写着「北岔口桥洞·入夜交货」的烟纸。',
                completed: false,
                completedDay: null,
            }] : []),
            {
                id: 's3_gate_tire',
                order: 2,
                kind: 'zone_clue',
                zoneId: hasGate ? 'wasteland_gate' : 'kiln_yard',
                xPct: 62,
                yPct: 42,
                markerLabel: '新鲜车辙印',
                hint: '前往荒原路口核对出营车辙。',
                discoveryText: '路口泥坑里印着新鲜的三轮货斗胎痕，直指「荒原黑市岔口」——立刻点齐人手出营截停！',
                completed: false,
                completedDay: null,
            },
        ];
    } else if (arch.id === 'predator_blood_trail') {
        steps = [
            {
                id: 's1_blood_fur',
                order: 0,
                kind: 'zone_clue',
                zoneId: hasFarm ? 'farm_slope' : 'kiln_yard',
                xPct: 58,
                yPct: 48,
                markerLabel: '带血灰狼毛',
                hint: `去${hasFarm ? '东侧农牧坡' : '内院'}察看昨夜遭袭现场。`,
                discoveryText: '木栅栏上抠着五道深爪痕，铁钉钩住一撮发臭的灰黑变异狼毛，血点滴向南侧外围。',
                completed: false,
                completedDay: null,
            },
            ...(hasWall ? [{
                id: 's2_wall_gap',
                order: 1,
                kind: 'zone_clue',
                zoneId: 'outer_wall',
                xPct: 66,
                yPct: 50,
                markerLabel: '外墙刨洞',
                hint: '检查南侧外墙带下方土层。',
                discoveryText: '外墙底座被利爪硬刨出半人宽的浅坑，混着腐肉臭气的足印折向北坡荒原。',
                completed: false,
                completedDay: null,
            }] : []),
            {
                id: 's3_gate_trail',
                order: 2,
                kind: 'zone_clue',
                zoneId: hasGate ? 'wasteland_gate' : 'kiln_yard',
                xPct: 38,
                yPct: 36,
                markerLabel: '兽群拖痕',
                hint: '在荒原路口确认巢穴方位。',
                discoveryText: '北坡碎石沟口堆着啃剩的骨渣，血迹一路通进「腐狼岩洞巢穴」——可以带队清剿端窝！',
                completed: false,
                completedDay: null,
            },
        ];
    } else {
        steps = [
            {
                id: 's1_cipher_note',
                order: 0,
                kind: 'zone_clue',
                zoneId: hasWall ? 'outer_wall' : 'kiln_yard',
                xPct: 48,
                yPct: 46,
                markerLabel: '电台抄码纸',
                hint: `去${hasWall ? '南侧外墙带' : '内院'}核对电台收到的残缺密电。`,
                discoveryText: '纸片记下了一段旧防线四位坐标残码，需去荒原路口对照旧公路里程碑才能定出准确方位。',
                completed: false,
                completedDay: null,
            },
            {
                id: 's2_milestone',
                order: 1,
                kind: 'zone_clue',
                zoneId: hasGate ? 'wasteland_gate' : 'kiln_yard',
                xPct: 50,
                yPct: 40,
                markerLabel: '旧路里程碑',
                hint: '前往荒原路口比对里程碑坐标。',
                discoveryText: '刮掉青苔后核对出完整方位——呼救来自「隔离诊所地下室」，立刻整队出发营救！',
                completed: false,
                completedDay: null,
            },
        ];
    }

    // 统一编号
    steps.forEach((s, idx) => { s.order = idx; });

    const destTemplate = customSpec?.expeditionDest || arch.expeditionDest;
    const destId = `${destTemplate.id}_${questId.slice(-4)}`;

    return {
        id: questId,
        archetypeId: arch.id,
        kind: arch.kind,
        title,
        shortLabel: arch.shortLabel,
        summary,
        victimName: victim,
        witnessId: cast.witnessId,
        witnessName: cast.witnessName,
        startedDay: Number(day) || 1,
        deadlineDay: (Number(day) || 1) + (Number(customSpec?.deadlineDays) || arch.deadlineDays || 2),
        status: 'active', // 'active' | 'expedition_unlocked' | 'resolved_good' | 'resolved_grim' | 'expired'
        steps,
        currentStepIndex: 0,
        cluesLog: [],
        expeditionDest: {
            ...destTemplate,
            id: destId,
            questId,
            isQuestRescue: true,
        },
        rewardResources: { ...(arch.rewardResources || {}) },
        penaltyResources: { ...(arch.penaltyResources || {}) },
        threatClueOnResolve: arch.threatClueOnResolve || '',
        resolvedDay: null,
        resolutionNote: '',
        igsClimaxPending: false,
    };
}

// 开启一条跨区调查链（避免同一天或同类型重复堆叠，最多同时激活 2 条）
export function applyQuestStartOp(state, op = {}) {
    const quests = ensureQuestsState(state);
    const activeList = Object.values(quests.byId).filter((q) => q && (q.status === 'active' || q.status === 'expedition_unlocked'));
    if (activeList.length >= 2) {
        return { ok: false, reason: 'too-many-active-quests', message: '已有进行中的跨区调查任务。' };
    }
    const day = Number(state?.clock?.day) || 1;
    const requestedArch = String(op.archetypeId || '').trim();
    const archetypeId = (!requestedArch || requestedArch === 'auto')
        ? pickRecommendedQuestArchetype(state)
        : requestedArch;
    if (activeList.some((q) => q.archetypeId === archetypeId)) {
        return { ok: false, reason: 'duplicate-quest-archetype', message: '该类型调查正在进行中。' };
    }

    const chain = buildInvestigationChain({
        state,
        archetypeId,
        customSpec: (op.title || op.victimName) ? {
            id: op.questId,
            title: op.title,
            summary: op.summary,
            victimName: op.victimName,
            deadlineDays: op.deadlineDays,
        } : null,
        day,
        seed: `${state?.startConfig?.seed || 's'}|${day}|${quests.order.length}`,
    });

    quests.byId[chain.id] = chain;
    quests.order.push(chain.id);
    quests.ops.push({ ...op, questId: chain.id });
    return { ok: true, quest: chain };
}

// 当营地运转且没有任何进行中的跨区调查链时，按真实营地人数与已完成记录智能派发（绝不凭空编造不存在的人）
export function pickRecommendedQuestArchetype(state) {
    const quests = ensureQuestsState(state);
    const doneKinds = new Set([
        ...quests.completed.map((c) => c.archetypeId),
        ...Object.values(quests.byId).map((q) => q.archetypeId),
    ]);
    const realMembers = listRealNonLeadMembers(state);
    const canMissingMember = realMembers.length >= 2;
    const hasMedicine = (Number(state?.camp?.resources?.medicine ?? state?.camp?.resources?.meds) || 0) >= 2;
    // 优先派发贴合小营地现实的外部电波营救（还能招新同伴！）、追猎与追赃；仅当营地真有 >=2 名同伴时才允许“同伴失联”
    const orderedIds = ['faint_radio_sos', 'predator_blood_trail', 'stolen_antibiotics', 'missing_child'];
    const candidates = orderedIds.filter((id) => {
        if (id === 'missing_child' && !canMissingMember) return false;
        if (id === 'stolen_antibiotics' && !hasMedicine) return false;
        return true;
    });
    for (const id of candidates) {
        if (!doneKinds.has(id)) return id;
    }
    const day = Number(state?.clock?.day) || 1;
    const pool = candidates.length ? candidates : ['faint_radio_sos', 'predator_blood_trail'];
    return pool[(day + quests.completed.length) % pool.length];
}

// 实地勘查某个分区地面物证 / 完成某步调查线索
export function applyQuestStepOp(state, op = {}) {
    const quests = ensureQuestsState(state);
    const quest = quests.byId[op.questId];
    if (!quest || quest.status !== 'active') {
        return { ok: false, reason: 'quest-not-active', message: '该调查任务已结束或不存在。' };
    }
    const step = (quest.steps || []).find((s) => s.id === op.stepId)
        || quest.steps?.[quest.currentStepIndex];
    if (!step) {
        return { ok: false, reason: 'step-not-found', message: '未找到对应线索点。' };
    }
    if (step.completed) {
        return { ok: true, alreadyDone: true, quest, step };
    }
    const day = Number(state?.clock?.day) || 1;
    step.completed = true;
    step.completedDay = day;
    quest.cluesLog.push({
        stepId: step.id,
        zoneId: step.zoneId,
        markerLabel: step.markerLabel,
        text: step.discoveryText,
        day,
    });

    const nextIdx = quest.steps.findIndex((s) => !s.completed);
    if (nextIdx === -1) {
        quest.currentStepIndex = quest.steps.length;
        quest.status = 'expedition_unlocked';
    } else {
        quest.currentStepIndex = nextIdx;
    }
    quests.ops.push({ ...op, stepId: step.id, statusAfter: quest.status });
    return {
        ok: true,
        quest,
        step,
        unlockedExpedition: quest.status === 'expedition_unlocked' ? quest.expeditionDest : null,
    };
}

// 结算跨区任务链（外部搜救归来胜利、失败撤退或超时过期）
export function applyQuestResolveOp(state, config, op = {}) {
    const quests = ensureQuestsState(state);
    const quest = quests.byId[op.questId];
    if (!quest || (quest.status !== 'active' && quest.status !== 'expedition_unlocked')) {
        return { ok: false, reason: 'quest-already-closed' };
    }
    const day = Number(state?.clock?.day) || 1;
    const outcome = op.outcome === 'grim' || op.outcome === 'expired' ? op.outcome : 'good';

    if (outcome === 'good') {
        quest.status = 'resolved_good';
        quest.resolvedDay = day;
        quest.igsClimaxPending = true;
        quest.resolutionNote = op.note || `搜救小队冲破险阻，顺利完成了「${quest.title}」，全员带回目标与关键情报。`;
        for (const [rawResId, amt] of Object.entries(quest.rewardResources || {})) {
            if (rawResId === 'morale') {
                state.camp.morale = Math.min(100, Math.max(0, readMorale(state.camp.morale) + Number(amt)));
            } else {
                const resId = resolveQuestResourceKey(state.camp, rawResId);
                if (state?.camp?.resources && Object.prototype.hasOwnProperty.call(state.camp.resources, resId)) {
                    applyResourceChange(state.camp, config, resId, Number(amt));
                }
            }
        }
        // 电波营救等外部救人任务告捷后，真实吸收一名幸存者入队（缓解前期长期缺人痛点）
        const archDef = QUEST_CHAIN_ARCHETYPES.find((a) => a.id === quest.archetypeId);
        if (archDef?.recruitsSurvivor) {
            const existingNames = new Set(Object.values(state.survivors?.byId || {}).map((s) => s?.name).filter(Boolean));
            const rescueRoster = [
                { name: '沈明', gender: 'male', roleTitle: '旧防线信号员', bio: '熟稔短波电台与电路抢修的冷静话务员。', abilities: { str: 10, dex: 12, con: 11, int: 14, wis: 13, cha: 11 } },
                { name: '周宁', gender: 'female', roleTitle: '荒原斥候', bio: '擅长废墟潜行、辨识兽迹与外勤开路。', abilities: { str: 11, dex: 15, con: 12, int: 11, wis: 14, cha: 10 } },
                { name: '韩铁', gender: 'male', roleTitle: '拾荒木工', bio: '一手锯斧与焊枪活计利落，能扛重活。', abilities: { str: 15, dex: 11, con: 14, int: 10, wis: 11, cha: 9 } },
            ];
            const pick = rescueRoster.find((r) => !existingNames.has(r.name));
            if (pick) {
                const newId = `qresc_${quest.id.slice(-6)}`;
                const surv = ensureSurvivorRecord(state, newId, {
                    name: pick.name,
                    gender: pick.gender,
                    status: 'member',
                    roleTitle: pick.roleTitle,
                    bio: pick.bio,
                    favor: 36,
                    trust: 32,
                    abilities: pick.abilities,
                });
                surv.status = 'member';
                surv.recruitedDay = day;
                assignPersonalQuest(surv, state.startConfig?.seed || 'default');
                if (state.camp) state.camp.memberCount = Math.max(1, (Number(state.camp.memberCount) || 1) + 1);
                quest.resolutionNote = `${quest.resolutionNote} 获救的「${pick.name}」（${pick.roleTitle}）已正式加入避难所！`;
            }
        }
        // 联动威胁情报系统：带回关键外部线索！
        if (quest.threatClueOnResolve && state.threat?.active) {
            applyThreatClueOp(state, {
                v: 1,
                op: 'threat-clue',
                channel: 'expedition',
                sourceName: quest.title,
                text: quest.threatClueOnResolve,
            });
        }
        appendChronicleEntry(state, {
            id: `chr_qc_${quest.id}`,
            kind: 'event',
            day,
            slotName: state?.clock?.slotName || '白天',
            title: `第${day}天·搜救告捷「${quest.title}」`,
            overview: quest.resolutionNote,
            details: quest.cluesLog.map((c) => `${c.markerLabel}：${c.text}`).join(' → '),
            impact: '搜救成功 · 营地士气提升',
            summary: `【第${day}天｜跨区搜救】${quest.title}圆满解决。`,
            tags: ['跨区调查', '搜救成功'],
            source: 'quest-chain',
        });
    } else {
        quest.status = outcome === 'expired' ? 'expired' : 'resolved_grim';
        quest.resolvedDay = day;
        quest.resolutionNote = op.note || (outcome === 'expired'
            ? `拖延过久，等再赶到外围时只剩凌乱血痕，「${quest.title}」错失了最佳时机。`
            : `搜救小队在外部高危区受挫折返，「${quest.title}」留下惨痛代价。`);
        for (const [rawResId, amt] of Object.entries(quest.penaltyResources || {})) {
            if (rawResId === 'morale') {
                state.camp.morale = Math.min(100, Math.max(0, readMorale(state.camp.morale) + Number(amt)));
            } else {
                const resId = resolveQuestResourceKey(state.camp, rawResId);
                if (state?.camp?.resources && Object.prototype.hasOwnProperty.call(state.camp.resources, resId)) {
                    applyResourceChange(state.camp, config, resId, Number(amt));
                }
            }
        }
        appendChronicleEntry(state, {
            id: `chr_qc_${quest.id}`,
            kind: 'event',
            day,
            slotName: state?.clock?.slotName || '白天',
            title: `第${day}天·搜救失利「${quest.title}」`,
            overview: quest.resolutionNote,
            details: quest.resolutionNote,
            impact: '搜救受挫 · 士气受创',
            summary: `【第${day}天｜跨区搜救】${quest.title}未能挽回。`,
            tags: ['跨区调查', '险情恶化'],
            source: 'quest-chain',
        });
    }

    quests.completed.push({
        id: quest.id,
        archetypeId: quest.archetypeId,
        title: quest.title,
        status: quest.status,
        resolvedDay: day,
        resolutionNote: quest.resolutionNote,
    });
    quests.ops.push({ ...op, questId: quest.id, outcome });
    return { ok: true, quest };
}

// 检查过日时是否有超时未救出的任务链
export function settleExpiredQuests(state, config, currentDay) {
    const quests = ensureQuestsState(state);
    const expired = [];
    for (const q of Object.values(quests.byId)) {
        if (!q || (q.status !== 'active' && q.status !== 'expedition_unlocked')) continue;
        // 如果正在出征搜救该目标则宽限不判超时
        const activeExp = Object.values(state?.expeditions?.byId || {}).some(
            (e) => e && e.status === 'active' && e.destId === q.expeditionDest?.id,
        );
        if (activeExp) continue;
        if (Number(currentDay) > Number(q.deadlineDay)) {
            applyQuestResolveOp(state, config, { questId: q.id, outcome: 'expired' });
            expired.push(q);
        }
    }
    return expired;
}

// 供「探索」面板合并动态解锁的限时搜救外部目的地
export function listUnlockedQuestDestinations(state) {
    const quests = ensureQuestsState(state);
    const out = [];
    const curDay = Number(state?.clock?.day) || 1;
    for (const id of quests.order) {
        const q = quests.byId[id];
        if (!q || q.status !== 'expedition_unlocked' || !q.expeditionDest) continue;
        const remainDays = Math.max(0, (Number(q.deadlineDay) || curDay) - curDay);
        const completedSteps = (Array.isArray(q.steps) ? q.steps : [])
            .filter((s) => s && s.completed)
            .map((s) => String(s.discoveryText || '').trim())
            .filter(Boolean);
        out.push({
            ...q.expeditionDest,
            questId: q.id,
            questTitle: q.title,
            questKind: q.kind || 'missing_person',
            questShortLabel: q.shortLabel || '搜救',
            victimName: q.victimName || '',
            questSummary: q.summary || '',
            cluesLog: Array.isArray(q.cluesLog) && q.cluesLog.length ? q.cluesLog.slice() : completedSteps,
            remainDays,
            urgent: remainDays <= 1,
        });
    }
    return out;
}

// 当任意外出探险（带队或外派）返营时，自动匹配是否完成了某个搜救任务链！
export function tryResolveQuestByExpedition(state, config, exp, { victory = true } = {}) {
    if (!exp || !exp.destId) return null;
    const quests = ensureQuestsState(state);
    const match = Object.values(quests.byId).find(
        (q) => q && q.status === 'expedition_unlocked' && q.expeditionDest?.id === exp.destId,
    );
    if (!match) return null;
    const res = applyQuestResolveOp(state, config, {
        questId: match.id,
        outcome: victory ? 'good' : 'grim',
    });
    return res.ok ? res.quest : null;
}

// 获取指定分区当前应该在地面上显示的「可调查物证」光点列表（仅当前激活步，不提前剧透后续步！）
export function listZoneClueMarkers(state, zoneId) {
    const quests = ensureQuestsState(state);
    const markers = [];
    for (const id of quests.order) {
        const q = quests.byId[id];
        if (!q || q.status !== 'active') continue;
        const step = q.steps?.[q.currentStepIndex];
        if (!step || step.completed || step.kind !== 'zone_clue') continue;
        if (step.zoneId !== zoneId) continue;
        markers.push({
            questId: q.id,
            questTitle: q.title,
            shortLabel: q.shortLabel,
            stepId: step.id,
            stepIndex: q.currentStepIndex,
            totalSteps: q.steps.length,
            zoneId: step.zoneId,
            xPct: step.xPct,
            yPct: step.yPct,
            markerLabel: step.markerLabel,
            hint: step.hint,
        });
    }
    return markers;
}

// 获取当前激活中的跨区调查链（供 HUD 极简纸条与路标提示方向用）
export function listActiveQuests(state) {
    const quests = ensureQuestsState(state);
    const curDay = Number(state?.clock?.day) || 1;
    const out = [];
    for (const id of quests.order) {
        const q = quests.byId[id];
        if (!q || (q.status !== 'active' && q.status !== 'expedition_unlocked')) continue;
        const step = q.status === 'active' ? q.steps?.[q.currentStepIndex] : null;
        const doneCount = (q.steps || []).filter((s) => s.completed).length;
        out.push({
            ...q,
            doneCount,
            totalSteps: (q.steps || []).length,
            nextStep: step || null,
            targetZoneId: q.status === 'expedition_unlocked' ? 'wasteland_gate' : (step?.zoneId || 'kiln_yard'),
            remainDays: Math.max(0, (Number(q.deadlineDay) || curDay) - curDay),
        });
    }
    return out;
}
