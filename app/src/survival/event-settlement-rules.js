import { parseEventRecruitParts } from './turn-journal/ops-schema.js';
import { SETTLEMENT_IDS } from './faction-diplomacy-engine.js';
import { DESTINATION_DANGERS } from './config/schema.js';
import { survivalEnemyRoster } from './survival-enemy-assets.js';

// 导演、结算编码和正文已发生的变动共用同一套字段；本模块不接触游戏状态。
const RESOURCES = Object.freeze([
    'food', 'water', 'wood', 'scrap', 'medicine', 'power',
    'fuel', 'ration', 'alloy', 'component', 'chemical', 'core_cell', 'scrip',
]);
const CRAFT_ITEMS = Object.freeze(['frag_grenade', 'caltrops', 'stim_shot', 'smoke_bomb']);
const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const INJURIES = ['轻伤', '重伤'];
const RESOURCE = [-5, 8, 3];
const COST = [0, 6, 2];
const FAIL_RESOURCE = [-4, 2, 2];
const FAIL_MORALE = [-4, 2];
const DC = [10, 15];
const CLUE_LENGTH = 96;
const FAILURE_LENGTH = 160;
const CAMP = {
    morale: { label: '营地士气变化', range: [-6, 8], example: 2 },
    favorDelta: { label: '参与角色好感变化', range: [-10, 12], example: 3 },
    allMemberFavorDelta: { label: '全员好感变化', range: [-4, 6], example: -1 },
    raidWeaken: { label: '削弱来袭强度', range: [0, 5], example: 1 },
};
const SPIRE = {
    stamina: { label: '体力代价', range: [6, 14], example: 7 },
    points: { label: '情报积分', range: [10, 25], example: 15 },
};
// spire-events 的故事校验只限定 stamina/points；生命代价、奖励槽取自现有房间，
// 奖励品质沿用 expedition-planner 的剧情房 spireReward 调用，不允许指定具体卡或装备。
const HP_COSTS = [5, 6, 8, 9];
const REWARDS = ['card', 'weapon', 'armor', 'accessory'];
const RARITY = 'rare';

const rangeText = ([min, max]) => `整数 ${min}～${max}`;
const mapText = range => `最多 ${range[2]} 种，每种${rangeText(range)}`;
const numericRules = fields => Object.entries(fields).map(([key, { label, range, example }]) =>
    `effects.${key}：${label}，${rangeText(range)}。例：${example}`);
const commonRules = [
    '每项为 {"cost":{},"effects":{}}，可另带 check。只写实际发生的字段，零变化省略。多个选项至少一项零消耗。',
    `资源键限可用资源与以下名单的交集：${RESOURCES.join('/')}。`,
    `cost：支付资源，${mapText(COST)}，无消耗用 {}。例：{"wood":2}`,
    `effects.resources：资源增减，${mapText(RESOURCE)}。例：{"food":2,"water":-1}`,
    ...numericRules(CAMP),
    'effects.favorTarget：好感对象，只能填参与角色 ID，仅一人时可省略。例："m1"',
    `effects.craftItem：战术道具一件，限物品目录内的 ${CRAFT_ITEMS.join('/')}。例："smoke_bomb"`,
    'effects.item：获得道具一件，只能填物品目录中的 ID。例："bandage"',
    `effects.injury：受伤，target 为参与角色 ID，level 限 ${INJURIES.join('/')}。例：{"target":"m1","level":"轻伤"}`,
    `check：属性检定，stat 限 ${STATS.join('/')}，dc 为难度${rangeText(DC)}。例：{"stat":"wis","dc":12}`,
    'check.grantsThreatClue：成功是否获得来袭线索，布尔值。例：true',
    `check.clueText：线索文案，最多 ${CLUE_LENGTH} 字。例："北边有车辙"`,
    `check.failOutcomeText：失败结果文案，最多 ${FAILURE_LENGTH} 字。例："线索中断"`,
    `check.failEffects.resources：失败资源变化，${mapText(FAIL_RESOURCE)}。例：{"wood":-1}`,
    `check.failEffects.morale：失败士气变化，${rangeText(FAIL_MORALE)}。例：-1`,
];
const spireRules = [
    ...numericRules(SPIRE),
    `effects.hp：生命代价百分比，限 ${HP_COSTS.join('/')}。例：5`,
    'effects.bagItems：收入行囊的物品 ID 数组，每件限物品目录。例：["bandage"]',
    `effects.reward：卡牌或装备奖励槽，限 ${REWARDS.join('/')}。例："card"`,
    `effects.rarity：卡牌或装备奖励档位，仅随 reward，限 ${RARITY}。例："rare"`,
];

const revisitTypes = ['报复', '报恩', '再遇', '后果'];
const callbackRules = [
    `本次续写：原事件摘要、势力、回访类型（${revisitTypes.join('/')}）仅限所给旧事，未列势力时不指定势力。只写新梗概和选项，不得改写旧事或改向。`,
];
const recruitRules = [
    '本次为早期招募：来访者请求入营，至少一项可游说。游说选项写 effects.persuasionRecruit.visitor，其他选项省略。',
    `访客 name 为新姓名（至多32字），gender 为 masc/fem，description 为外貌描述（至多160字），可选 factionId 限 ${SETTLEMENT_IDS.join('/')}。`,
    '例：{"persuasionRecruit":{"visitor":{"name":"陈舟","gender":"masc","description":"穿旧棉袄的修理工"}}}。入营由程序交涉检定决定，不指定骰点、身份或结果。',
];

function collectRecruit(raw, input, code, { existingNames }) {
    const visitor = input.persuasionRecruit?.visitor;
    if (!record(visitor) || existingNames.includes(visitor.name)) return;
    const parts = [visitor.name, visitor.gender, visitor.description];
    if (visitor.factionId !== undefined) parts.push(visitor.factionId);
    if (parts.some(value => typeof value !== 'string')) return;
    const parsed = parseEventRecruitParts(parts);
    if (parsed) code.effects.persuasionRecruit = { visitor: parsed };
}

// 搜救沿用原调查链与目的地配置的行程、掉落区间；敌名取生存战斗的三环目录。
const QUEST_STEPS = ['zone_clue', 'npc_ask', 'expedition_rescue'];
const QUEST_TRAVEL = [2, 3, 4];
const QUEST_LOOT = { food: [2, 12], water: [2, 8], medicine: [2, 7], scrap: [3, 12] };
const QUEST_WEIGHT = [1, 1000];
const QUEST_DEADLINE = [1, 4];
const QUEST_ENEMIES = [1, 2, 3].flatMap(ring => survivalEnemyRoster({ ring }));
const questRules = [
    '本次只输出一条调查任务链 JSON，不写普通事件和 choices。title 标题、summary 梗概、shortLabel 简称，可另写 victimName 表明搜救对象。资源名单中 meds 即 medicine。',
    `steps 为 2～4 步，依次写 kind（${QUEST_STEPS.join('/')}）、已解锁区 zoneId、markerLabel 标记名、hint 提示、discoveryText 发现文案，可写 xPct/yPct（0～100）。`,
    'npc_ask 必填在营成员 npcId；expedition_rescue 表示出发前在分区确认线索，调查结束才解锁远征。',
    `expeditionDest 写 name、description、danger（${DESTINATION_DANGERS.join('/')}）、travelSlots（${QUEST_TRAVEL.join('/')}）、enemyPool（敌名数组，限 ${QUEST_ENEMIES.join('/')}）、lootTable（掉落数组）。`,
    `掉落例 {"resource":"food","min":2,"max":4,"weight":40}，min≤max，限可用资源：${Object.entries(QUEST_LOOT).map(([id, range]) => id + rangeText(range)).join('、')}，weight ${rangeText(QUEST_WEIGHT)}。`,
    `deadlineDays 期限天数${rangeText(QUEST_DEADLINE)}；recruitsSurvivor 成功是否收编（布尔值）；threatClueOnResolve 归来时的威胁线索（至多${CLUE_LENGTH}字）。`,
    'rewardResources 成功奖励、penaltyResources 失败惩罚，分别按上文 effects.resources 的规则写资源映射，可另含 effects.morale 同范围的 morale。例：{"food":2,"morale":3}、{"water":-1}。',
];

// 新类型在这里登记文本、字段提取和消耗字段；组合和整批校验无需按类型分叉。
const sections = [
    { lines: commonRules, collect: collectBase },
    { profile: 'spire', lines: spireRules, collect: collectSpire, costs: ['stamina', 'hp'] },
    { profile: 'callback', lines: callbackRules,
        // 旧事只读，模型不能指定新的势力或方向。
        accepts: (_, { plan }) => !plan || (revisitTypes.includes(plan.type) && typeof plan.summary === 'string') },
    { profile: 'recruit', lines: recruitRules, collect: collectRecruit,
        accepts: (codes, { director }) => !director || codes.some(c => c.effects.persuasionRecruit) },
    { profile: 'quest', lines: questRules },
];
const enabledSections = profile => sections.filter(section => !section.profile || section.profile === profile);

export function settlementRules(profile = 'camp') {
    return { text: enabledSections(profile).flatMap(section => section.lines).join('\n'), resources: RESOURCES, craftItems: CRAFT_ITEMS };
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const resourceKey = key => key === 'meds' ? 'medicine' : key;

// 旧导演对数值明确要求硬钳位；新编码的非法字段则丢弃，不猜数值。
function amount(value, [min, max], source) {
    // 正文已发生的变动由原标签落账逻辑按单回合、单楼及每日额度处理。
    if (source === 'story') return value;
    if (source === 'director' && (typeof value === 'number' || typeof value === 'string' && value.trim())) {
        const n = Number(value);
        if (Number.isFinite(n)) return Math.min(max, Math.max(min, Math.round(n)));
    }
    return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

function sanitizeResourceMap(raw, range, context) {
    const out = {};
    if (!record(raw)) return out;
    let count = 0;
    for (const [key, value] of Object.entries(raw)) {
        const id = resourceKey(context.director ? key.trim().toLowerCase() : key);
        if (!RESOURCES.includes(id) || !context.resources.includes(id)) continue;

        const n = amount(value, range, context.source);
        if (!n) continue;
        out[id] = n;
        if (++count === range[2]) break;
    }
    return out;
}

function checkText(value, max, director) {
    if (typeof value !== 'string') return '';
    const text = value.replace(/<surv-turn\b[^>]*>[\s\S]*?<\/surv-turn\s*>/gi, '')
        .replace(/<\/?surv(?::[a-z0-9_-]+)?[^>]*>/gi, '').replace(/\s+/g, ' ').trim();
    return director ? text.slice(0, max) : text.length <= max ? text : '';
}

// 两种结局各是一笔独立的基础结算，不是检定或可免代价的选项。
function questResources(raw, resources) {
    const code = { effects: { resources: raw, morale: raw?.morale } };
    const result = validateEventSettlements([code], { profile: 'quest', source: 'director', resources });
    if (!result) return null;
    const { effects } = result[0];
    const changes = { ...effects.resources };
    if (effects.morale) changes.morale = effects.morale;
    // 保留存档使用的资源键（样例配置为 meds）。
    if (changes.medicine && resources.includes('meds') && !resources.includes('medicine')) {
        changes.meds = changes.medicine;
        delete changes.medicine;
    }
    return changes;
}

// 任务结构仅在出题时清洗。重放直接使用已写入操作的内容，不重新取名单。
export function sanitizeQuestSpec(raw, { zones, members, resources = RESOURCES }) {
    if (!record(raw) || !Array.isArray(raw.steps) || !record(raw.expeditionDest)) return null;
    const title = checkText(raw.title, 60, true);
    const summary = checkText(raw.summary, 220, true);
    const threatClueOnResolve = checkText(raw.threatClueOnResolve, CLUE_LENGTH, true);
    const deadlineDays = amount(raw.deadlineDays, QUEST_DEADLINE);
    if (!title || !summary || !threatClueOnResolve || !deadlineDays || typeof raw.recruitsSurvivor !== 'boolean') return null;

    const steps = [];
    for (const step of raw.steps) {
        if (!QUEST_STEPS.includes(step?.kind) || !zones.some(z => z.id === step.zoneId)) continue;
        const npc = step.kind === 'npc_ask' && members.find(s => s.id === step.npcId);
        if (step.kind === 'npc_ask' && !npc) continue;
        const markerLabel = checkText(step.markerLabel, 16, true);
        const hint = checkText(step.hint, 120, true);
        const discoveryText = checkText(step.discoveryText, 220, true);
        if (!markerLabel || !hint || !discoveryText) continue;
        steps.push({ kind: step.kind, zoneId: step.zoneId, markerLabel, hint, discoveryText,
            xPct: amount(step.xPct, [0, 100]) ?? 52, yPct: amount(step.yPct, [0, 100]) ?? 55,
            npcId: npc?.id ?? null, npcName: npc?.name || '' });
    }
    if (steps.length < 2 || steps.length > 4) return null;

    const dest = raw.expeditionDest;
    const name = checkText(dest.name, 40, true);
    const description = checkText(dest.description, 240, true);
    if (!name || !description || !DESTINATION_DANGERS.includes(dest.danger) || !QUEST_TRAVEL.includes(dest.travelSlots)
        || !Array.isArray(dest.enemyPool) || !Array.isArray(dest.lootTable)) return null;
    const enemyPool = [...new Set(dest.enemyPool.filter(enemy => QUEST_ENEMIES.includes(enemy)))];
    const available = resources.map(resourceKey);
    const lootTable = [];
    for (const row of dest.lootTable) {
        const resource = resourceKey(row?.resource);
        if (!available.includes(resource) || !Object.hasOwn(QUEST_LOOT, resource)) continue;
        const min = amount(row.min, QUEST_LOOT[resource]);
        const max = amount(row.max, QUEST_LOOT[resource]);
        const weight = amount(row.weight, QUEST_WEIGHT);
        if (min && max && min <= max && weight) lootTable.push({ resource, min, max, weight });
    }
    if (!enemyPool.length || !lootTable.length) return null;
    const rewardResources = questResources(raw.rewardResources, resources);
    const penaltyResources = questResources(raw.penaltyResources, resources);
    if (!rewardResources || !penaltyResources) return null;
    return {
        title, summary, shortLabel: checkText(raw.shortLabel, 16, true) || title.slice(0, 16),
        victimName: checkText(raw.victimName, 32, true), steps, deadlineDays,
        expeditionDest: { name, description, danger: dest.danger, travelSlots: dest.travelSlots, enemyPool, lootTable },
        rewardResources, penaltyResources, recruitsSurvivor: raw.recruitsSurvivor, threatClueOnResolve,
    };
}

function sanitizeCheck(raw, context) {
    if (!record(raw)) return null;
    const { director } = context;
    const stat = director && typeof raw.stat === 'string' ? raw.stat.trim().toLowerCase() : raw.stat;
    const dc = amount(raw.dc ?? (director ? 12 : undefined), DC, context.source);
    if (!STATS.includes(stat) || !dc) return null;
    const resources = sanitizeResourceMap(raw.failEffects?.resources, FAIL_RESOURCE, context);
    const morale = amount(raw.failEffects?.morale ?? (director ? -1 : undefined), FAIL_MORALE, context.source);
    const failEffects = {};
    if (Object.keys(resources).length) failEffects.resources = resources;
    if (morale) failEffects.morale = morale;
    const check = { stat, dc, failEffects };
    if (director || typeof raw.grantsThreatClue === 'boolean') check.grantsThreatClue = raw.grantsThreatClue === true;
    const clue = checkText(raw.clueText, CLUE_LENGTH, director);
    const failure = checkText(raw.failOutcomeText, FAILURE_LENGTH, director);
    if (clue) check.clueText = clue;
    if (failure || director) check.failOutcomeText = failure || '一时没能拿捏准火候，这次试探无功而返。';
    return check;
}

function collectBase(raw, input, code, context) {
    const { director, participants, itemCatalog } = context;
    const { effects } = code;
    code.cost = sanitizeResourceMap(raw.cost, COST, context);
    const resources = sanitizeResourceMap(input.resources, RESOURCE, context);
    if (Object.keys(resources).length) effects.resources = resources;
    for (const [key, { range }] of Object.entries(CAMP)) {
        const delta = amount(input[key], range, context.source);
        if (!delta) continue;
        if (key === 'favorDelta') {
            const target = input.favorTarget === undefined && participants.length === 1 ? participants[0] : input.favorTarget;
            if (!participants.includes(target)) continue;
            effects.favorTarget = target;
        }
        effects[key] = delta;
    }
    const craft = director && typeof input.craftItem === 'string' ? input.craftItem.trim().toLowerCase() : input.craftItem;
    if (CRAFT_ITEMS.includes(craft) && itemCatalog.includes(craft)) effects.craftItem = craft;
    if (itemCatalog.includes(input.item)) effects.item = input.item;
    const injury = input.injury;
    if (record(injury) && participants.includes(injury.target) && INJURIES.includes(injury.level)) {
        effects.injury = { target: injury.target, level: injury.level };
    }
    const check = sanitizeCheck(raw.check, context);
    if (check) code.check = check;
}

function collectSpire(raw, input, { effects }, { itemCatalog }) {
    for (const [key, { range }] of Object.entries(SPIRE)) {
        const value = amount(input[key], range);
        if (value) effects[key] = value;
    }
    if (HP_COSTS.includes(input.hp)) effects.hp = input.hp;
    if (Array.isArray(input.bagItems)) {
        const items = input.bagItems.filter(id => itemCatalog.includes(id));
        if (items.length) effects.bagItems = items;
    }
    if (REWARDS.includes(input.reward)) {
        effects.reward = input.reward;
        if (input.rarity === RARITY) effects.rarity = input.rarity;
    }
}

/** 输入顺序即选项顺序；任一项无法编码则整批失败，不返回部分结果。 */
export function validateEventSettlements(codes, {
    profile = 'camp', source, participants = [], resources = RESOURCES, itemCatalog = CRAFT_ITEMS, plan, existingNames = [],
} = {}) {
    if (!Array.isArray(codes) || !codes.length) return null;
    const enabled = enabledSections(profile);
    const context = { source, director: source === 'director', participants, resources: resources.map(resourceKey), itemCatalog, plan, existingNames };
    const results = [];
    for (const raw of codes) {
        if (!record(raw)) return null;
        const code = { cost: {}, effects: {} };
        const input = record(raw.effects) ? raw.effects : {};
        for (const section of enabled) section.collect?.(raw, input, code, context);
        // 导演的纯叙事选项仍可选；编码整项无合法数据时不能用空对象伪装成功。
        const narrative = context.director && raw.label;
        if (!narrative && !Object.keys(code.cost).length && !Object.keys(code.effects).length && !code.check) return null;
        results.push(code);
    }
    if (enabled.some(section => section.accepts?.(results, context) === false)) return null;
    // 单独的结局结果栏和正文所得不是可选分支，不能替它们免掉代价。
    if (results.length === 1) return results;
    const costs = enabled.flatMap(section => section.costs || []);
    if (results.every(({ cost, effects }) => Object.keys(cost).length || costs.some(key => effects[key]))) {
        const last = results.at(-1);
        last.cost = {};
        for (const key of costs) delete last.effects[key];
    }
    return results;
}
