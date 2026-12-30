// 营地秩序与暗线。与其他结算器一样只写入调用方持有的重放草稿；所有随机流独立于日结其他阶段。
import { createSeededRng } from './day-settle.js';
import { readMorale } from './morale.js';
import { classifyCouncilFactions, createInitialCouncilState } from './social-mastery-engine.js';
import { applySurvivorExpel, applySurvivorWounds } from './survivor-engine.js';
import { tickThreatCountdown } from './threat-intel-engine.js';

export const INTRIGUE_ACTIONS = Object.freeze(['audit', 'interrogate', 'detain', 'release', 'expel', 'execute']);
const clamp = (n, min = 0) => Math.max(min, Math.min(100, n));
const members = state => Object.values(state?.survivors?.byId || {}).filter(s => s?.status === 'member');
const trust = s => Number(s?.dims?.信任 ?? s?.trust ?? 50);
const favor = s => Number(s?.dims?.好感 ?? s?.favor ?? 0);
const rejected = (reason, message) => ({ ok: false, reason, message });
export const readCampOrder = camp => readMorale(camp?.order, 78);
export const isDetained = (camp, id) => Boolean(camp?.intrigue?.detainedIds?.includes(id));

export function createCampIntrigue() {
    return { deputyId: null, hiddenRoles: {}, wavering: {}, clues: [], detainedIds: [], lastSabotageDay: 0, recentDisobey: [] };
}

function ensureIntrigue(camp) {
    camp.order = readCampOrder(camp);
    return camp.intrigue ??= createCampIntrigue();
}

export function activeSquadIds(state) {
    const out = new Set();
    for (const exp of Object.values(state?.expeditions?.byId || {})) {
        if (exp?.status !== 'active') continue;
        if (exp.spire || exp.mode === 'led') out.add('lead');
        if (exp.leader) out.add(exp.leader);
        for (const id of exp.squad || []) out.add(id);
    }
    return out;
}

export function isProtagonistAway(state) {
    return activeSquadIds(state).has('lead');
}

export function canVolunteerForCamp(state, survivor, away = isProtagonistAway(state)) {
    return !isDetained(state?.camp, survivor.id)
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
    if (camp.intrigue.deputyId === s.id) camp.intrigue.deputyId = null;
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
            if (intrigue.hiddenRoles[s.id] || intrigue.wavering[s.id] || isDetained(camp, s.id) || s.id === intrigue.deputyId) clearMemberIntrigue(state, s);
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
        addClue(state, s, settledDay, caught ? 'strong' : 'hint', 'sabotage',
            summary + (caught ? '值哨人撞见一道身影，口供与换岗记录矛盾。' : ''), rng);
        incident(state, settledDay, 'sabotage', summary);
        break;
    }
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

export function applyCampIntrigueActionOp(state, config, op, ctx = {}) {
    if (isProtagonistAway(state)) return rejected('protagonist-away', '主角回营后才能调查或处置。');
    const { camp } = state;
    if (!camp || camp.established === false) return rejected('camp-locked', '尚未建营。');
    if (!INTRIGUE_ACTIONS.includes(op.action)) return rejected('invalid-action', '未知调查行动。');
    if (op.action === 'audit') return audit(state, op);
    const s = state.survivors?.byId?.[op.targetId];
    const err = targetError(state, s);
    if (err) return err;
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
        `${s.name || s.id}（${intrigue.hiddenRoles[s.id] === 'spy' ? '间谍' : '内生叛变者'}${isDetained(state.camp, s.id) ? '，看管中' : ''}）`);
    if (!roles.length) return '';
    const clues = intrigue.clues.slice(-3).map(c => c.summary).join('；');
    return `【仅供幕后·营地暗线】${roles.join('、')}。近期异常：${clues || '尚无公开征兆'}。只通过言行破绽、不在场矛盾与细节伏笔自然演绎，严禁替玩家直接揭底剧透；不得在旁白、标题、选项、纪要或标签中泄露身份、代替调查或自行触发破坏与摊牌。`;
}
