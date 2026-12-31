// 营地秩序与暗线。与其他结算器一样只写入调用方持有的重放草稿；所有随机流独立于日结其他阶段。
import { activeSquadIds, isProtagonistAway } from './camp-presence.js';
import { isUnderTreatment } from './injury-care.js';
import { createSeededRng, hashSeed32 } from './seeded-rng.js';
import { applyResourceChange, getBuildingDefsMap } from './camp-resources.js';
import { resolveProtagonistStatScore, runCampSkillCheck } from './camp-skill-check.js';
import { adjustSurvivorVitals } from './survivor-vitals.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { classifyCouncilFactions, createInitialCouncilState } from './social-mastery-engine.js';
import { applySurvivorExpel, applySurvivorWounds } from './survivor-engine.js';
import { tickThreatCountdown } from './threat-intel-engine.js';

export { activeSquadIds, isProtagonistAway };

export const INTRIGUE_ACTIONS = Object.freeze(['audit', 'interrogate', 'detain', 'release', 'expel', 'execute', 'chat-clue']);
const clamp = (n, min = 0) => Math.max(min, Math.min(100, n));
const members = state => Object.values(state?.survivors?.byId || {}).filter(s => s?.status === 'member');
const trust = s => Number(s?.dims?.信任 ?? s?.trust ?? 50);
const favor = s => Number(s?.dims?.好感 ?? s?.favor ?? 0);
const rejected = (reason, message) => ({ ok: false, reason, message });
export function readCampOrder(camp) {
    return readMorale(camp?.order, 78);
}
export function isDetained(camp, id) {
    return Boolean(camp?.intrigue?.detainedIds?.includes(id));
}

// 仅用于本人私密背景及零层 system 导演，绝不拼入公开简报。
export function privateRoleMotive(role) {
    if (role === 'spy') return '外部间谍，需要掩饰行踪，伺机向外传递消息。';
    if (role === 'turncoat') return '内生叛变者，因长期积怨不再认同营长，想摆脱他的控制。';
    return '';
}

export function createCampIntrigue() {
    return { deputyId: null, hiddenRoles: {}, wavering: {}, clues: [], cases: [], detainedIds: [], lastSabotageDay: 0, recentDisobey: [] };
}

function ensureIntrigue(camp) {
    camp.order = readCampOrder(camp);
    const intrigue = camp.intrigue ??= createCampIntrigue();
    intrigue.cases ??= [];
    return intrigue;
}

export function canVolunteerForCamp(state, survivor, away = isProtagonistAway(state)) {
    return !isDetained(state?.camp, survivor.id) && !isUnderTreatment(state?.camp, survivor.id)
        && (!away || (!state.camp?.intrigue?.hiddenRoles?.[survivor.id] && trust(survivor) > 20));
}

function stayingMembers(state, squad = []) {
    const out = activeSquadIds(state);
    for (const id of squad) out.add(id);
    return members(state).filter(s => s.id !== 'lead' && !out.has(s.id) && !isDetained(state.camp, s.id));
}

function orderPressure(state) {
    const { resources = {}, thermal, activeEdict } = state.camp || {};
    const tags = [];
    if (resources.food <= 0 && !(resources.ration > 0)) tags.push('缺粮');
    if (resources.water <= 0) tags.push('缺水');
    if (thermal?.frostbiteRisk >= 0.35) tags.push('供暖不足');
    if (Object.values(state.council?.factionSatisfaction || {}).some(v => v < 40)) tags.push('派系不满');
    if (activeEdict === 'overtime') tags.push('加班令');
    return tags;
}

function awayConditions(state, squad) {
    const staying = stayingMembers(state, squad);
    const deputyId = state.camp?.intrigue?.deputyId ?? null;
    const deputy = state.survivors?.byId?.[deputyId];
    const deputyInCamp = staying.some(s => s.id === deputyId);
    const tags = orderPressure(state);
    const trusted = deputyInCamp && trust(deputy) >= 60;
    const drift = -(3 + Math.min(3, tags.length));
    return { staying, deputyId, deputy, deputyInCamp, tags, trusted, drift };
}

// 预估只依据玩家已知的信任和排班；不能通过反复切换代理来探测隐藏身份。
export function evaluateAwayRisk(state, config, options = {}) {
    const { staying, deputyId, deputy, deputyInCamp, tags, trusted, drift } = awayConditions(state, options.squad || options.squadIds);
    const orderDriftPerSlot = drift * (trusted ? 0.5 : 1);
    if (!staying.length) tags.push('无人留守');
    if (deputyId) tags.push(!deputyInCamp ? '代理不在营' : trusted ? '心腹留守' : '代理信任不足');
    const projected = readCampOrder(state.camp) + 4 * orderDriftPerSlot;
    const riskLevel = !staying.length || projected < 45 ? 'high'
        : projected < 60 || orderDriftPerSlot < -3 || (!trusted && staying.length === 1) ? 'mid' : 'low';
    return { riskLevel, orderDriftPerSlot, stayingCount: staying.length, deputyId,
        deputyName: deputy?.name || '', deputyInCamp, tags };
}

export function computeOrderEfficiencyMult(camp, away = camp?.protagonistAway) {
    const order = readCampOrder(camp);
    return order >= 60 || (!away && order >= 45) ? 1 : 0.65 + 0.35 * order / 60;
}

export function advanceCampOrderBySlots(state, slots) {
    const camp = state?.camp;
    if (!camp || camp.established === false || !Number.isInteger(slots) || slots <= 0) return;
    const intrigue = ensureIntrigue(camp);
    let drift = 2;
    if (isProtagonistAway(state)) {
        const risk = awayConditions(state);
        drift = risk.drift * (risk.trusted && !intrigue.hiddenRoles[risk.deputyId] ? 0.5 : 1);
    }
    camp.order = clamp(camp.order + slots * drift);
    return camp.order;
}

// 入营序号随幸存者保留：初始成员为 0，离队再招不重抽，同轮多人按实际入队顺序检定。
export function registerCampRecruits(state, joined) {
    if (!joined?.length || !state.camp) return;
    const all = Object.values(state.survivors.byId);
    let ordinal = all.reduce((max, s) => Math.max(max, s?.campAdmission || 0), 0);
    let count = members(state).length - joined.length;
    const intrigue = ensureIntrigue(state.camp);
    for (const s of joined) {
        if (!s || s.status !== 'member') continue;
        count++;
        if (s.id === 'lead' || s.campAdmission != null) continue;
        s.campAdmission = ++ordinal;
        if (ordinal <= 2 || count < 4 || state.camp.established === false || intrigue.hiddenRoles[s.id]) continue;
        if (members(state).some(m => intrigue.hiddenRoles[m.id] === 'spy')) continue;
        const rng = createSeededRng(`${state.startConfig?.seed || 'default'}|spy|${s.id}|${ordinal}`);
        if (rng.next() < 0.14) intrigue.hiddenRoles[s.id] = 'spy';
    }
}

export function checkAwayDisobedience(state, targetId, actionKind, seed) {
    const obey = { disobeyed: false };
    if (!isProtagonistAway(state) || !state?.camp || state.camp.established === false) return obey;
    const staying = stayingMembers(state);
    const target = targetId ? staying.find(s => s.id === targetId) : staying.sort((a, b) => trust(a) - trust(b))[0];
    if (!target) return obey;
    const order = readCampOrder(state.camp);
    if (order >= 55 && trust(target) >= 30) return obey;
    const chance = Math.min(0.8, 0.1 + Math.max(0, 55 - order) / 100 + Math.max(0, 30 - trust(target)) / 120);
    if (createSeededRng(`${seed}|refuse|${target.id}|${actionKind}`).next() >= chance) return obey;
    const survivorName = target.name || target.id;
    const reason = `${survivorName}拒绝执行远程${actionKind === 'assign' ? '派工' : '加班令'}。`;
    const log = ensureIntrigue(state.camp).recentDisobey;
    log.push({ day: state.clock?.day || 1, targetId: target.id, actionKind, survivorName, reason });
    if (log.length > 6) log.shift();
    return { disobeyed: true, reason, survivorName };
}

export function releaseCampDuty(state, s) {
    const camp = state.camp;
    if (camp.assignments) delete camp.assignments[s.id];
    delete s.autoRestReturnPost;
    delete s.autoRestUntilDay;
    if (camp.intrigue?.deputyId === s.id) camp.intrigue.deputyId = null;
    for (const lot of Object.values(camp.lots || {})) {
        for (const holder of [lot, lot?.project]) {
            if (!holder?.workers?.includes(s.id)) continue;
            const before = holder.workers.length;
            holder.workers = holder.workers.filter(id => id !== s.id);
            const field = holder === lot ? 'efficiencyMult' : 'buildPower';
            if (Number.isFinite(holder[field])) holder[field] *= holder.workers.length / before;
            else if (!holder.workers.length) holder[field] = 0;
        }
    }
}

export function clearMemberIntrigue(state, s) {
    const intrigue = state.camp?.intrigue;
    if (!intrigue || !s) return;
    releaseCampDuty(state, s);
    delete intrigue.hiddenRoles[s.id];
    delete intrigue.wavering[s.id];
    for (const item of intrigue.cases || []) {
        if (item.hiddenTruth.actorId === s.id) item.status = 'resolved';
    }
    intrigue.detainedIds = intrigue.detainedIds.filter(id => id !== s.id);
    intrigue.clues = intrigue.clues.filter(c => !s.intrigueClueIds?.includes(c.id)
        && !(c.severity === 'proof' && c.suspectIds.includes(s.id)));
    delete s.intrigueClueIds;
}

// 线索不携带主谋字段，编号也不嵌入主谋 ID；归属仅保存在内部成员记录，防止多个暗线互相串证。
function addClue(state, s, day, severity, kind, summary, rng) {
    const { clues } = state.camp.intrigue;
    const others = stayingMembers(state).filter(m => m.id !== s.id);
    const suspectIds = [];
    if (severity !== 'proof') {
        while (others.length && suspectIds.length < 2) suspectIds.push(others.splice(rng.int(0, others.length - 1), 1)[0].id);
        if (!suspectIds.length) return null;
    }
    suspectIds.splice(rng.int(0, suspectIds.length), 0, s.id);
    let seq = clues.length;
    while (clues.some(c => c.id === `cl_${day}_${seq}`)) seq++;
    const clue = { id: `cl_${day}_${seq}`, day, kind, severity, summary, suspectIds };
    clues.push(clue);
    (s.intrigueClueIds ??= []).push(clue.id);
    return clue;
}

function trail(state, s) {
    return state.camp.intrigue.clues.filter(c => s.intrigueClueIds?.includes(c.id)
        || (c.severity === 'proof' && c.suspectIds.includes(s.id)));
}

function incident(state, day, kind, summary, s = null) {
    const incidents = state.camp.incidents ??= [];
    const [title, threat] = { sabotage: ['营地破坏', 18], assassination: ['暗杀突袭', 24], rebellion: ['营地叛乱', 26] }[kind];
    const record = { id: `inc_shadow_${day}_${incidents.length}`, day, kind, title, threat, summary,
        actorId: s?.id || null, actorName: s?.name || '身份不明', status: 'active' };
    incidents.push(record);
    return record;
}

function cornered(state, s) {
    return state.camp.order < 25 || trail(state, s).filter(c => c.severity === 'strong').length >= 2;
}

function confront(state, s, day) {
    const existing = state.camp.incidents?.find(i => i.status === 'active' && i.actorId === s.id);
    if (existing) return existing;
    releaseCampDuty(state, s);
    const kind = !isProtagonistAway(state) && state.camp.intrigue.hiddenRoles[s.id] === 'spy' ? 'assassination' : 'rebellion';
    return incident(state, day, kind, '对质变成了武装冲突，警戒哨发出警报。', s);
}

function sabotage(state, rng, leak) {
    const { resources = {}, lots = {} } = state.camp;
    const targets = Object.values(lots).filter(l => l?.building && (l.durability ?? 100) > 0);
    const goods = ['scrap', 'food', 'water', 'fuel'].filter(k => resources[k] > 0);
    const canLeak = state.threat?.active?.status === 'approaching';
    const choices = [];
    if (targets.length) choices.push('damage');
    if (goods.length) choices.push('theft');
    if (resources.power > 0) choices.push('power');
    if (canLeak) choices.push('intel');
    const kind = leak && canLeak ? 'intel' : choices[rng.int(0, choices.length - 1)];
    switch (kind) {
        case 'damage': {
            const lot = targets[rng.int(0, targets.length - 1)];
            lot.durability = Math.max(0, (lot.durability ?? 100) - 18);
            return '设施的固定螺栓被人拧松了。';
        }
        case 'theft': {
            const key = goods[rng.int(0, goods.length - 1)];
            resources[key] = Math.max(0, resources[key] - 3);
            return '库房的存量与出入账对不上。';
        }
        case 'power':
            resources.power = Math.max(0, resources.power - 2);
            return '配电箱有撬痕，蓄电被短时放空。';
        case 'intel':
            tickThreatCountdown(state, leak ? 4 : 2);
            return '夜里有一段陌生电讯，外围动静比预计更近。';
        default: return null;
    }
}

export function settleCampOrderAndIntrigue(state, config, { settledDay = state.clock?.day || 1, sessionId = 'default' } = {}) {
    const camp = state.camp;
    if (!camp || camp.established === false || camp.gameOver) return;
    const intrigue = ensureIntrigue(camp);
    const away = isProtagonistAway(state);
    const staying = stayingMembers(state);

    const strained = readMorale(camp.morale) < 45 || camp.order < 45;
    if (!away) camp.order = clamp(camp.order + 6);
    for (const s of Object.values(state.survivors?.byId || {})) {
        if (!s || s.id === 'lead') continue;
        if (s.status !== 'member') {
            if (intrigue.hiddenRoles[s.id] || intrigue.wavering[s.id] || isDetained(camp, s.id) || s.id === intrigue.deputyId
                || intrigue.cases.some(c => openCase(c) && c.hiddenTruth.actorId === s.id)) clearMemberIntrigue(state, s);
            continue;
        }
        if (isDetained(camp, s.id)) {
            if (!intrigue.hiddenRoles[s.id]) camp.morale = clamp(readMorale(camp.morale) - 3);
            continue;
        }
        if (intrigue.hiddenRoles[s.id]) continue;
        const wavering = strained && (trust(s) <= 20 || favor(s) <= -15);
        const progress = clamp((intrigue.wavering[s.id] || 0) + (wavering ? (away ? 25 : 10) : -25));
        if (progress > 0 && progress < 100) intrigue.wavering[s.id] = progress;
        else delete intrigue.wavering[s.id];
        if (progress === 100) intrigue.hiddenRoles[s.id] = 'turncoat';
    }
    seedCampCaseChain(state, config, { day: settledDay, sessionId });
    // 代理可能在当夜动摇到达阈值，须按转变后的身份处理。
    const deputy = staying.find(s => s.id === intrigue.deputyId);
    const loyal = deputy && !intrigue.hiddenRoles[deputy.id] && trust(deputy) >= 60;
    // 每夜至多推进一条暗线；离营行动机会为在营的 2.5 倍。看管、出征和已摊牌者不行动。
    for (const s of staying) {
        if (!intrigue.hiddenRoles[s.id] || camp.incidents?.some(i => i.actorId === s.id && i.status === 'active')) continue;
        const rng = createSeededRng(`${state.startConfig?.seed || sessionId}|intrigue|${settledDay}|${s.id}`);
        const leak = away && s === deputy;
        if (rng.next() >= 0.18 * (away ? 2.5 : 1) * (leak ? 2 : 1)) continue;
        const clues = trail(state, s);
        if (!clues.length) {
            if (addClue(state, s, settledDay, 'hint', 'omen', '巡夜簿被重新誊过，换岗时间差了一刻钟。', rng)) break;
            continue;
        }
        if (clues.some(c => c.kind === 'sabotage') && cornered(state, s)) {
            confront(state, s, settledDay);
            break;
        }
        if (settledDay <= intrigue.lastSabotageDay || staying.length < 2) continue;
        const summary = sabotage(state, rng, leak);
        if (!summary) continue;
        intrigue.lastSabotageDay = settledDay;
        const caught = rng.next() < (loyal ? 0.65 : 0.1);
        const clue = addClue(state, s, settledDay, caught ? 'strong' : 'hint', 'sabotage',
            summary + (caught ? '值哨人撞见一道身影，口供与换岗记录矛盾。' : ''), rng);
        // 只保存可观察的损害，不把目击、核查或对质结果混入当事人的记忆。
        if (clue) clue.publicSummary = summary;
        incident(state, settledDay, 'sabotage', summary);
        break;
    }
}

// 表象有意复用，地点、难度和编号也不由真相决定。只有成功发现的节点可投影到玩家端。
const missedWatch = '昨夜的巡查簿空了一格。';
const missingFood = '交班时少了一包干粮。';
const nightNoise = '熄灯后还有人在附近停留。';
const caseStories = {
    better_plan: {
        surface: missedWatch, secret: '你发现排水沟堵了，怕积水淹了菜畦，没等换班就先去疏通。',
        physical: '沟边有一摊刚挖出的湿泥，水已经退了。', witness: '我看见那人拿着短锹，裤脚湿到膝盖。',
        confront: '说是去疏通排水沟，领锹的时间和沟边的泥印对得上。',
    },
    unwell: {
        surface: missedWatch, secret: '你半夜发低烧，头晕得站不住，怕被撤岗一直没敢声张。',
        physical: '墙边压着条湿毛巾，旁边有散落的退热药纸。', witness: '我听见一阵干呕，那人扶着墙缓了好一会儿。',
        confront: '承认昨晚发热没走完全程，手背摸上去还在发烫。',
    },
    hungry_pilfer: {
        surface: missingFood, secret: '你半夜饿醒，顺手藏了一包公粮，不好意思开口讨吃的。',
        physical: '垫板下露出一角带着配给戳的油纸。', witness: '那人问我还剩不剩饼渣，说晚饭没吃上。',
        confront: '从衣襟里掏出没拆的干粮，低声说夜里实在饿得慌。',
    },
    personal_friction: {
        surface: nightNoise, secret: '你和同伴为换班拌嘴，熄灯后才去赔不是，怕被人笑话。',
        physical: '两串脚印在避风处相对停下，又各自折回。', witness: '我只听清一句“下回我替你值”，声音压得很低。',
        confront: '说起换班的口角，两人已私下赔过不是。',
    },
    turncoat_sabotage: {
        surface: missedWatch, secret: '你因积怨故意在换岗时卸下了固定销。',
        physical: '固定销不见了，孔沿有刚撬过的白痕。', witness: '我听到金属碰响，那人把什么塞进了袖口。',
        confront: '坚持没碰过支架，袖口却掉出一枚带新撬痕的固定销。',
    },
    spy_infiltration: {
        surface: nightNoise, secret: '你趁夜藏下写有换岗时刻的纸条，等墙外的人来取。',
        physical: '松砖里夹着半张纸，几行数字恰好是换岗时刻。', witness: '我看见那人在砖缝旁蹲了一阵，远处的灯闪了两下。',
        confront: '说从没去过墙边，随身的半张纸却能拼上砖缝里的断口。',
    },
};
export const ORDINARY_CASE_KINDS = Object.freeze(['better_plan', 'unwell', 'hungry_pilfer', 'personal_friction']);
export const CASE_RESOLUTIONS = Object.freeze(['adopt_plan', 'care_rest', 'gentle_reprimand', 'strict_discipline', 'expose_confront']);
const openCase = item => item.status === 'active' || item.status === 'ready';

export function seedCampCaseChain(state, config, { day = state.clock?.day || 1, seed, sessionId = 'default' } = {}) {
    const camp = state.camp;
    if (!camp || camp.established === false || camp.gameOver) return null;
    const { cases, hiddenRoles, wavering } = ensureIntrigue(camp);
    if (cases.filter(openCase).length >= 2 || cases.some(c => c.day === day)) return null;
    const roster = stayingMembers(state).filter(s => !camp.incidents?.some(i => i.status === 'active' && i.actorId === s.id));
    if (!roster.length) return null;
    const key = `${seed ?? state.startConfig?.seed ?? sessionId}|case|${day}`;
    const rng = createSeededRng(key);
    const pick = list => list[rng.int(0, list.length - 1)];
    const risks = roster.filter(s => hiddenRoles[s.id] === 'spy' || hiddenRoles[s.id] === 'turncoat'
        || wavering[s.id] > 0 || trust(s) <= 20);
    const dangerous = risks.length && rng.next() < 0.3;
    const actor = pick(dangerous ? risks : roster);
    const truthKind = dangerous ? (hiddenRoles[actor.id] === 'spy' ? 'spy_infiltration' : 'turncoat_sabotage') : pick(ORDINARY_CASE_KINDS);
    const others = roster.filter(s => s.id !== actor.id);
    const witness = others.length ? pick(others) : null;
    const sites = Object.entries(camp.lots || {}).filter(([, l]) => l && l.unlocked !== false && !l.needsClear);
    const built = sites.filter(([, l]) => l.building);
    const [lotId, lot] = pick(built.length ? built : sites) || [null, null];
    const buildingId = lot?.building?.buildingId ?? null;
    const place = lot?.building?.name || getBuildingDefsMap(config, state.customRegistry).get(buildingId)?.name || lot?.label;
    const story = caseStories[truthKind];
    const actorName = actor.name && !revealsPrivateRole(actor.name) ? actor.name : '';
    const id = `case_${day}_${hashSeed32(key).toString(36)}`;
    const node = (kind, index, targetId = null) => ({ id: `${id}_${index}`, kind, lotId, buildingId, targetId,
        dc: kind === 'confront' ? 14 : 12, discovered: false,
        revealText: kind === 'witness' && actorName ? `我认得${actorName}。${story[kind]}` : story[kind] });
    const keyNodes = [node('physical', 1)];
    if (witness) keyNodes.push(node('witness', 2, witness.id));
    keyNodes.push(node('confront', 3, actor.id));
    const item = { id, day, status: 'active', surfaceSummary: `${place && !revealsPrivateRole(place) ? place : '营地'}：${story.surface}`,
        hiddenTruth: { truthKind, actorId: actor.id, witnessIds: witness ? [witness.id] : [], secretNarrative: story.secret },
        keyNodes, checkedSlots: {} };
    cases.push(item);
    return item;
}

// UI 必须用白名单投影，不直接传案件、未解锁节点或候选人列表。
export function listCampCaseViews(state) {
    return (state.camp?.intrigue?.cases || []).filter(openCase).map(({ id, day, status, surfaceSummary, keyNodes }) => ({
        id, day, status, surfaceSummary, keyNodes: keyNodes.filter(n => n.discovered).map(({ id, kind, revealText }) => ({ id, kind, revealText })),
    }));
}

function caseAccessError(state) {
    if (!state.camp || state.camp.established === false || state.camp.gameOver) return rejected('camp-locked', '当前无法调查。');
    if (isProtagonistAway(state)) return rejected('protagonist-away', '回营后才能调查。');
    return null;
}

function discoverableNode(state, item, nodeId, channel) {
    if (!item || !openCase(item) || item.day > (state.clock?.day || 1)) return null;
    const node = item.keyNodes.find(n => n.id === nodeId && !n.discovered);
    if (!node) return null;
    if (channel === 'proximity') return node.kind === 'physical' ? node : null;
    if (channel !== 'dialogue' || !['witness', 'confront'].includes(node.kind)) return null;
    const target = state.survivors?.byId?.[node.targetId];
    if (targetError(state, target) || (target.recruitedDay || 1) > item.day) return null;
    const related = node.kind === 'witness' ? item.hiddenTruth.witnessIds.includes(node.targetId) : item.hiddenTruth.actorId === node.targetId;
    return related ? node : null;
}

// 唯一授权入口：提示中列出的节点与实际允许检定的集合一致。只把目标本人有权知道的事实送进私聊。
export function privateCaseDialogue(state, targetId) {
    const facts = [], checks = [];
    if (!caseAccessError(state)) {
        const target = state.survivors?.byId?.[targetId];
        for (const item of state.camp.intrigue?.cases || []) {
            if (!openCase(item) || !target || item.day > (state.clock?.day || 1) || item.day < (target.recruitedDay || 1)) continue;
            const { actorId, truthKind, witnessIds, secretNarrative } = item.hiddenTruth;
            if (actorId === targetId) {
                facts.push(ORDINARY_CASE_KINDS.includes(truthKind)
                    ? `${secretNarrative}被冤枉会委屈顶嘴；被关心、问到点子上时才愿松口。`
                    : '此事守口如瓶，只作日常辩解。你不知道营长掌握了哪些证据。');
            } else if (witnessIds.includes(targetId)) {
                const seen = item.keyNodes.find(n => n.kind === 'witness' && n.targetId === targetId);
                if (seen) facts.push(`你只记得这点见闻：${seen.revealText}不知其缘由。`);
            }
            for (const node of item.keyNodes) {
                if (node.targetId === targetId && discoverableNode(state, item, node.id, 'dialogue')) {
                    checks.push({ caseId: item.id, nodeId: node.id, dc: node.dc, topic: item.surfaceSummary });
                }
            }
        }
    }
    return { facts, checks };
}

function readyAfter(item, node) {
    return node.kind === 'confront' || item.keyNodes.some(n => n.id !== node.id && n.discovered);
}

const caseSlot = (state, slotKey) => `${state.clock?.day || 1}|${slotKey ?? state.clock?.slotIndex ?? state.clock?.slot ?? 0}`;

function caseCheck(state, node, { stat, abilityScore, seed, slotKey, bonus = 0 }) {
    const score = resolveProtagonistStatScore(state, stat, typeof abilityScore === 'function' ? abilityScore : () => abilityScore);
    const slot = caseSlot(state, slotKey);
    return runCampSkillCheck({ state, stat, score, bonus, dc: node.dc,
        seed: `${seed ?? state.startConfig?.seed ?? 'default'}|${node.id}|${slot}` });
}

// 失败没有日志 op；以本次快照为作用域，避免把帧轮询写回权威状态或跨存档污染。
const proximitySlots = new WeakMap();
export function tryProximityCaseDiscovery(state, config, { lotId, buildingId, abilityScore, slotKey, seed } = {}) {
    const silent = { discovered: false, silent: true };
    if ((!lotId && !buildingId) || caseAccessError(state)) return silent;
    const slot = caseSlot(state, slotKey);
    for (const item of state.camp.intrigue?.cases || []) {
        if (!openCase(item) || item.day > (state.clock?.day || 1)) continue;
        for (const node of item.keyNodes) {
            if (node.kind !== 'physical' || node.discovered) continue;
            if (lotId ? node.lotId !== lotId : node.buildingId !== buildingId) continue;
            if (buildingId && node.buildingId && buildingId !== node.buildingId) continue;
            const checked = proximitySlots.get(node) || new Set();
            if (checked.has(slot)) continue;
            checked.add(slot);
            proximitySlots.set(node, checked);
            if (!caseCheck(state, node, { stat: 'wis', abilityScore, seed, slotKey }).passed) continue;
            const op = { v: 1, op: 'camp-case-discover', caseId: item.id, nodeId: node.id, channel: 'proximity' };
            return { discovered: true, caseId: item.id, nodeId: node.id, revealText: node.revealText, op };
        }
    }
    return silent;
}

export function resolveDialogueSkillCheck(state, config, { stat, dc, caseId, nodeId, targetId, intent, abilityScore, seed } = {}) {
    const error = caseAccessError(state);
    if (error) return error;
    const item = state.camp.intrigue?.cases?.find(c => c.id === caseId);
    const node = discoverableNode(state, item, nodeId, 'dialogue');
    if (!node || node.targetId !== targetId || !['wis', 'cha', 'int'].includes(stat) || dc !== node.dc
        || (intent != null && (typeof intent !== 'string' || intent.length > 80 || revealsPrivateRole(intent)))) {
        return rejected('invalid-dialogue-check', '当前无法核实。');
    }
    const s = state.survivors.byId[targetId];
    const bonus = (favor(s) >= 25 ? 2 : favor(s) >= 10 ? 1 : favor(s) < 0 ? -1 : 0)
        + (trust(s) >= 60 ? 1 : trust(s) <= 20 ? -1 : 0);
    const { passed, statLabel, total } = caseCheck(state, node, { stat, abilityScore, seed, bonus });
    return { ok: true, passed, stat, statLabel, total, dc, caseId, nodeId, revealText: passed ? node.revealText : '',
        caseReady: item.status === 'ready' || (passed && readyAfter(item, node)),
        op: passed ? { v: 1, op: 'camp-case-discover', caseId, nodeId, channel: 'dialogue', passed: true } : null };
}

export function applyCaseDiscoverOp(state, config, op) {
    const error = caseAccessError(state);
    if (error) return error;
    const item = state.camp.intrigue?.cases?.find(c => c.id === op.caseId);
    const node = discoverableNode(state, item, op.nodeId, op.channel);
    if (!node || (op.channel === 'dialogue' ? op.passed !== true : op.passed !== undefined)) {
        return rejected('invalid-case-node', '没有相符的新发现。');
    }
    node.discovered = true;
    if (readyAfter(item, node)) item.status = 'ready';
    return { ok: true, caseId: item.id, nodeId: node.id, revealText: node.revealText, caseReady: item.status === 'ready' };
}

export function applyCaseResolveOp(state, config, { caseId, resolution }) {
    const error = caseAccessError(state);
    if (error) return error;
    const { camp } = state;
    const item = camp.intrigue?.cases?.find(c => c.id === caseId);
    if (item?.status !== 'ready' || !CASE_RESOLUTIONS.includes(resolution)) return rejected('case-not-ready', '暂时不能结案。');
    const { actorId, truthKind } = item.hiddenTruth;
    const actor = state.survivors?.byId?.[actorId];
    const invalid = targetError(state, actor);
    if (invalid) return invalid;
    const adjustTrust = delta => { (actor.dims ??= {}).信任 = clamp(trust(actor) + delta, -100); };
    const morale = delta => { camp.morale = clamp(readMorale(camp.morale) + delta); };
    let clue;
    if (truthKind === 'better_plan' && resolution === 'adopt_plan') {
        applyResourceChange(camp, config, 'wood', 3);
        applyResourceChange(camp, config, 'scrap', 3);
        morale(4);
        adjustTrust(8);
    } else if (truthKind === 'better_plan' && resolution === 'strict_discipline') {
        adjustTrust(-15);
        morale(-5);
    } else if (truthKind === 'unwell' && resolution === 'care_rest') {
        if (!camp.injuryCare) {
            actor.wounds?.shift();
            actor.injury = Math.max(0, (actor.injury || 0) - 10);
        }
        adjustSurvivorVitals(actor, { staminaDelta: 15, energyDelta: 15 });
        adjustTrust(8);
        actor.dims.好感 = clamp(favor(actor) + 10, -100);
    } else if (truthKind === 'hungry_pilfer' && resolution === 'gentle_reprimand') {
        applyResourceChange(camp, config, 'food', 2);
    } else if (truthKind === 'hungry_pilfer' && resolution === 'strict_discipline') {
        camp.order = clamp(readCampOrder(camp) + 5);
        adjustTrust(-10);
    } else if (truthKind === 'personal_friction' && ['gentle_reprimand', 'care_rest'].includes(resolution)) {
        morale(4);
    } else if (['turncoat_sabotage', 'spy_infiltration'].includes(truthKind) && resolution === 'expose_confront') {
        // 积怨者可能尚未达到日结转变阈值；实证成立后沿用既有处置归属，不能被当作无辜者。
        if (truthKind === 'turncoat_sabotage') {
            camp.intrigue.hiddenRoles[actorId] ??= 'turncoat';
            delete camp.intrigue.wavering[actorId];
        }
        clue = addClue(state, actor, state.clock?.day || 1, 'proof', 'case', caseStories[truthKind].confront, createSeededRng(caseId));
        camp.order = clamp(readCampOrder(camp) + 6);
    }
    item.status = 'resolved';
    return { ok: true, caseId, resolution, ...(clue ? { clue } : {}) };
}

function targetError(state, s) {
    if (!s || s.id === 'lead' || s.status !== 'member') return rejected('invalid-member', '目标须为正式同伴。');
    if (activeSquadIds(state).has(s.id)) return rejected('member-away', '目标不在营。');
    return null;
}

export function applyCampDeputyOp(state, config, op) {
    if (!state.camp || state.camp.established === false) return rejected('camp-locked', '尚未建营。');
    const id = op.survivorId;
    if (id !== null) {
        const err = targetError(state, state.survivors?.byId?.[id]);
        if (err) return err;
        if (isDetained(state.camp, id)) return rejected('member-detained', '看管中不能代理。');
        if (isUnderTreatment(state.camp, id)) return rejected('under-treatment', '疗伤中，暂时无法代理。');
    }
    ensureIntrigue(state.camp).deputyId = id;
    return { ok: true, deputyId: id };
}

function penalizeFaction(state, s, amount) {
    const { factions } = classifyCouncilFactions(state.survivors);
    const id = Object.keys(factions).find(key => factions[key].memberIds.includes(s.id));
    if (!id) return;
    const council = state.council ??= createInitialCouncilState();
    const scores = council.factionSatisfaction ??= {};
    scores[id] = clamp((scores[id] ?? 60) - amount);
}

function audit(state, op) {
    const clues = state.camp.intrigue?.clues || [];
    const clue = op.clueId ? clues.find(c => c.id === op.clueId)
        : clues.find(c => c.severity === 'hint' && (!op.targetId || c.suspectIds.includes(op.targetId)));
    if (!clue || clue.severity === 'proof') return rejected('invalid-clue', '无可核查的线索。');
    const ids = clue.suspectIds;
    if (op.targetId && !ids.includes(op.targetId)) return rejected('not-suspect', '目标与该线索无关。');
    const owner = members(state).find(s => s.intrigueClueIds?.includes(clue.id));
    const eliminate = ids.find(id => (!op.targetId || id === op.targetId)
        && (owner ? id !== owner.id : !state.camp.intrigue.hiddenRoles[id]));
    if (eliminate && ids.length > 2) clue.suspectIds = ids.filter(id => id !== eliminate);
    else if (ids.length === 2 || !op.targetId || owner?.id === op.targetId || (!owner && state.camp.intrigue.hiddenRoles[op.targetId])) {
        clue.severity = 'strong';
        clue.summary = '复核发现两份不在场证明互相矛盾。';
    }
    return { ok: true, clue };
}

// 只允许记录具体矛盾；公开的证据、纪要与危机简述不能直接宣告幕后身份。
export function revealsPrivateRole(text) {
    return /间谍|内鬼|暗线|叛变|潜伏者|叛徒|hiddenRoles|wavering|hiddenTruth|truthKind|secretNarrative|spy_infiltration|turncoat_sabotage|better_plan|unwell|hungry_pilfer|personal_friction|case_\d+_[a-z0-9]+|\b(?:spy|turncoat)\b/i.test(text);
}

export function validChatClue(severity, summary) {
    return ['strong', 'proof'].includes(severity) && typeof summary === 'string'
        && Boolean(summary.trim()) && summary.length <= 180 && !revealsPrivateRole(summary);
}

function upgradeChatClue(state, s, { clueId, severity, summary }, ctx) {
    const intrigue = state.camp.intrigue;
    if (!validChatClue(severity, summary)) return rejected('invalid-chat-clue', '请记录具体的口供矛盾。');
    // 同在疑点名单不能证明归属。只有既有的本人线索可升级，不能新建、降级或串证。
    const clue = intrigue?.clues.findLast(c => (!clueId || c.id === clueId)
        && s.intrigueClueIds?.includes(c.id) && c.suspectIds.includes(s.id)
        && (c.severity === 'hint' || (severity === 'proof' && c.severity === 'strong')));
    if (!clue || !privateRoleMotive(intrigue.hiddenRoles[s.id])) return rejected('invalid-clue', '没有相符的新发现。');
    clue.severity = severity;
    clue.summary = summary.trim();
    if (severity === 'proof') clue.suspectIds = [s.id];
    appendChronicleEntry(state, {
        id: `chr_chat_${clue.id}_${severity}`, kind: 'interaction', source: 'chat-clue',
        title: `与${s.name || s.id}核对口供`, overview: clue.summary,
        impact: severity === 'proof' ? '确证' : '疑点', participants: ['lead', s.id],
        turnId: ctx.turnId, ordinal: ctx.ordinal,
    });
    return { ok: true, clue };
}

export function applyCampIntrigueActionOp(state, config, op, ctx = {}) {
    if (isProtagonistAway(state)) return rejected('protagonist-away', '主角回营后才能调查或处置。');
    const { camp } = state;
    if (!camp || camp.established === false) return rejected('camp-locked', '尚未建营。');
    if (!INTRIGUE_ACTIONS.includes(op.action)) return rejected('invalid-action', '未知调查行动。');
    if (op.action === 'audit') return audit(state, op);
    const s = state.survivors?.byId?.[op.targetId];
    const err = targetError(state, s);
    if (err) return err;
    if (op.action === 'chat-clue') return upgradeChatClue(state, s, op, ctx);
    const detained = isDetained(camp, s.id);
    if (op.action === 'detain' && detained) return rejected('member-detained', '已经看管。');
    if (op.action === 'release' && !detained) return rejected('not-detained', '目标未被看管。');
    const intrigue = ensureIntrigue(camp);
    const guilty = Boolean(intrigue.hiddenRoles[s.id]);
    const day = state.clock?.day || 1;
    if (op.action === 'detain') {
        releaseCampDuty(state, s);
        intrigue.detainedIds.push(s.id);
    } else if (op.action === 'release') {
        intrigue.detainedIds = intrigue.detainedIds.filter(id => id !== s.id);
    } else if (op.action === 'interrogate') {
        if (guilty) {
            const proof = trail(state, s).find(c => c.severity === 'proof') || addClue(state, s, day, 'proof', 'interrogation',
                '口供与实物相互印证，证据确凿。', createSeededRng(`${day}|proof`));
            if (!detained && cornered(state, s)) confront(state, s, day);
            return { ok: true, clue: proof };
        }
        s.dims ??= {};
        s.dims.信任 = clamp(trust(s) - 18, -100);
        s.dims.好感 = clamp(favor(s) - 12, -100);
        for (const friend of members(state)) {
            const rel = s.relationships?.[friend.id] || friend.relationships?.[s.id];
            if (!['friend', 'lover'].includes(rel?.type)) continue;
            friend.dims ??= {};
            friend.dims.信任 = clamp(trust(friend) - 10, -100);
        }
        penalizeFaction(state, s, 10);
    } else {
        const proved = guilty && trail(state, s).some(c => c.severity === 'proof' && c.suspectIds.length === 1);
        const execute = op.action === 'execute';
        if (!proved) penalizeFaction(state, s, 20);
        if (execute) {
            applySurvivorWounds(state, s.id, [], { dead: true });
            camp.deaths = (camp.deaths || 0) + 1;
        } else {
            state.survivors.ops ??= [];
            s.dims ??= {};
            s.dims.好感 ??= favor(s);
            s.dims.信任 ??= trust(s);
            applySurvivorExpel(state, config, { v: 1, op: 'expel', survivorId: s.id }, ctx);
        }
        clearMemberIntrigue(state, s);
        for (const inc of camp.incidents || []) {
            if (inc.actorId === s.id && inc.status === 'active') {
                inc.status = 'resolved';
                inc.resolution = op.action;
            }
        }
        camp.morale = clamp(readMorale(camp.morale) + (proved ? 4 : execute ? -18 : -10));
        camp.order = clamp(camp.order + (proved ? 12 : -10));
    }
    return { ok: true, action: op.action, targetId: s.id };
}

export function formatPrivateIntrigue(state) {
    const intrigue = state?.camp?.intrigue;
    if (!intrigue || state.camp.established === false) return '';
    const roles = members(state).filter(s => intrigue.hiddenRoles[s.id]).map(s =>
        `${s.name || s.id}（${intrigue.hiddenRoles[s.id] === 'spy' ? '间谍' : '内生叛变者'}${isDetained(state.camp, s.id) ? '，看管中' : ''}）${privateRoleMotive(intrigue.hiddenRoles[s.id])}`);
    if (!roles.length) return '';
    const clues = intrigue.clues.slice(-3).map(c => c.summary).join('；');
    return `【仅供幕后·营地暗线】${roles.join('')}近期异常：${clues || '尚无公开征兆'}。只通过言行破绽、不在场矛盾与细节伏笔自然演绎，严禁替玩家直接揭底剧透；每个人只知本人的动机和行为，不知营长掌握的证据；不得在旁白、标题、选项、纪要或标签中泄露身份、代替调查或自行触发破坏与摊牌。`;
}
