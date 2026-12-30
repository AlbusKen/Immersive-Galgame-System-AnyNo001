// 角色的事实投影：先按来源与在场资格筛选，再做相关性召回。不能从文本里的姓名推断参加过。
import { getBuildingDefsMap } from './camp-engine.js';
import { activeSquadIds, isDetained, privateCaseDialogue, privateRoleMotive, readCampOrder, revealsPrivateRole } from './camp-intrigue-engine.js';
import { recallCampMemories } from './camp-memory-recall.js';
import { readMorale } from './morale.js';
import { computeGameClock24h } from './realtime-clock-engine.js';
import { classifyCouncilFactions } from './social-mastery-engine.js';
import { normalizeSpriteGender } from './sprite/recipe.js';

const presentIn = (row, s) => Array.isArray(row.participants)
    && (row.participants.includes(s.id) || (s.name && row.participants.includes(s.name)));
const unique = list => [...new Set(list.filter(Boolean))];
const joined = s => Number(s.recruitedDay) || 1;
const today = state => Number(state.clock?.day) || 1;
const relationNames = { friend: '挚友', lover: '恋人', rival: '宿敌', mentor: '师徒' };

export function npcRelationship(a, b) {
    return relationNames[a.relationships?.[b.id]?.type || b.relationships?.[a.id]?.type] || '';
}

function socialPressure(state, s) {
    const since = Math.max(joined(s), today(state) - 3);
    const concerns = [];
    for (const other of Object.values(state.survivors.byId)) {
        const bond = npcRelationship(s, other);
        if (!bond || bond === '师徒') continue;
        const removal = (state.chronicles || []).findLast(c => c.day >= since && c.day <= today(state)
            && c.kind === 'event' && presentIn(c, other) && /逐出|驱逐|流放/.test(c.title));
        const fate = isDetained(state.camp, other.id) ? '被看管'
            : removal ? (/流放/.test(removal.title) ? '被流放' : '被逐出') : '';
        if (fate) concerns.push(`${bond}${other.name || other.id}${fate}，${bond === '宿敌' ? '你松了口气，又怕下一个轮到自己' : '你放心不下，想听营长给个说法'}`);
    }
    return concerns.slice(0, 2).join('；');
}

export function synthesizeNpcMoodAndStance(state, survivor, config) {
    const s = survivor;
    const camp = state.camp || {};
    const res = camp.resources || {};
    const morale = readMorale(camp.morale);
    const order = readCampOrder(camp);
    const trust = Number(s.dims?.信任 ?? s.trust ?? 50);
    const favor = Number(s.dims?.好感 ?? s.favor ?? 0);
    const { factions } = classifyCouncilFactions(state.survivors);
    const faction = Object.values(factions).find(f => f.memberIds.includes(s.id));
    const satisfaction = state.council?.factionSatisfaction?.[faction?.id];
    const strained = [
        morale < 45 && '大伙儿都提不起劲', order < 50 && '排班越来越乱',
        satisfaction < 40 && `${faction.name}那边对安排很不满`,
        satisfaction >= 80 && `${faction.name}那边对现状还算满意`,
        res.food != null && Number(res.food) + Number(res.ration || 0) < 10 && '口粮快不够分',
        res.water < 10 && '净水得省着喝', camp.activeEdict === 'overtime' && '加班令压得人喘不过气',
        (s.wounds?.length || s.injury > 0) && '伤处还在疼', s.stamina <= 30 && '两腿发沉', s.energy <= 30 && '困得很难集中精神',
    ].filter(Boolean);
    const feeling = strained.join('，') || (morale >= 65 && order >= 60 ? '大伙干活有条理，你也踏实了些' : '你只想先把今天的事办完');
    const attitude = isDetained(camp, s.id) ? '正被看管，你想先问清缘由，不愿顺着营长的话认账'
        : s.grudge ? '你对营长还记着仇，不想给好脸色'
            : favor < 0 ? '你不太愿意搭理营长' : favor >= 25 ? '你愿意和营长多说两句' : '你对营长还在观望';
    const openness = trust <= 25 ? '但不信他的保证，只肯说必要的话' : trust >= 60 ? '遇到难处还是信得过他' : '要不要交底得看他怎么问';
    return [feeling, socialPressure(state, s), `${attitude}，${openness}`].filter(Boolean).join('。') + '。';
}

function postName(state, defs, post) {
    if (!post) return '';
    const building = String(post).startsWith('build:');
    const lot = state.camp?.lots?.[building ? post.slice(6) : post];
    const site = building ? lot?.project : lot?.building;
    const name = site?.name || defs.get(site?.buildingId || post)?.name || lot?.name || '';
    return building ? `${name}施工岗` : name;
}

export function npcPostName(state, id, config) {
    return postName(state, getBuildingDefsMap(config, state.customRegistry), state.camp?.assignments?.[id]);
}

// 公开面只取可观察事实，不复述证词、嫌疑名单或核查结论。旧档未分离观察与证词时只概述现象。
function visibleDisturbance(c) {
    if (c.publicSummary && !revealsPrivateRole(c.publicSummary)) return c.publicSummary;
    if (c.kind === 'omen') return '巡夜簿上的换岗时间对不上。';
    if (c.kind === 'sabotage') return '营里出了破坏的动静，缘由还不清楚。';
    return '';
}

function personalHistory(state, s, { config, queryText, recentThreads, acuTableData, locationLabel }) {
    const day = today(state);
    // 普通 ACU 摘要表没有结构化参与人，不可用关键词反推权限。仅接受附带明确时间和参与人的结构化记录。
    const rows = [...(state.chronicles || []), ...(Array.isArray(acuTableData?.chronicles) ? acuTableData.chronicles : [])];
    const known = [];
    const missed = [];
    let returned = false;
    for (const c of rows) {
        if (!(c.day >= joined(s) && c.day <= day) || c.source === 'chat-clue') continue;
        const trip = c.kind === 'expedition' && state.expeditions?.byId?.[String(c.id || '').replace(/^chr_exp_/, '')];
        const attended = trip && Array.isArray(trip.squad) ? trip.squad.includes(s.id) || trip.leader === s.id : presentIn(c, s);
        if (c.kind === 'expedition' && !attended) {
            missed.push(c.location && !revealsPrivateRole(c.location) ? c.location : '营外');
            continue;
        }
        if (!attended) continue;
        if (c.kind === 'expedition' && c.day >= day - 1 && c.outcome !== 'active') returned = true;
        const text = unique([c.title, c.overview, c.details, !c.overview && c.summary]).join('；');
        if (text && !revealsPrivateRole(text)) known.push({ ...c, overview: c.overview || c.summary || text, text });
    }
    const selected = known.length <= 6 ? known : recallCampMemories({
        mode: 'npc', state: { clock: state.clock }, config, target: { name: s.name, id: s.id },
        queryText, recentTurns: recentThreads, locationHint: locationLabel, stateChronicles: known, limit: 6, bypassCache: true,
    }).entries;
    return { returned, missed: unique(missed), memories: selected.map(c => `第${c.day}天：${c.text.slice(0, 240)}`) };
}

export function buildNpcPerspectivePacket(state, survivorId, {
    config, queryText = '', recentThreads = [], acuTableData, locationLabel = '', ambient = false,
} = {}) {
    const s = state?.survivors?.byId?.[survivorId];
    if (!s) return null;
    const camp = state.camp || {};
    const intrigue = camp.intrigue || {};
    const day = today(state);
    const recent = row => row.day >= Math.max(joined(s), day - 3) && row.day <= day;
    const defs = getBuildingDefsMap(config, state.customRegistry);
    const sites = unique(Object.entries(camp.lots || {}).filter(([, lot]) => lot?.building).map(([id]) => postName(state, defs, id)));
    const outposts = Object.values(state.strategic?.outpostsById || state.outposts?.byId || {}).filter(o => o.status !== 'abandoned').map(o => o.name);
    const { memories, missed, returned } = ambient ? { memories: [], missed: [], returned: false }
        : personalHistory(state, s, { config, queryText, recentThreads, acuTableData, locationLabel });
    const away = activeSquadIds(state);
    const post = postName(state, defs, camp.assignments?.[s.id]);
    const previous = (state.survivors.ops || []).findLast(op => op.op === 'assign' && op.survivorId === s.id && op.post !== camp.assignments?.[s.id] && recent(op));
    const priorPost = postName(state, defs, s.autoRestReturnPost || previous?.post);
    const clues = (intrigue.clues || []).filter(recent);
    const disturbances = unique(clues.map(visibleDisturbance));
    const refusals = (intrigue.recentDisobey || []).filter(recent).map(r => r.reason).filter(r => r && !revealsPrivateRole(r));
    const lead = state.survivors.byId.lead;
    const gender = normalizeSpriteGender(lead?.gender) || normalizeSpriteGender(state.protagonist?.gender) || normalizeSpriteGender(lead?.recipe?.gender);
    const publicFacts = [
        `第${day}天${state.clock?.slotName || computeGameClock24h(state.clock || {}).phaseLabel}，${camp.name || '营地'}${locationLabel ? `·${locationLabel}` : ''}`,
        gender && `营长性别：${gender === 'fem' ? '女' : '男'}`,
        sites.length && `已建成：${sites.join('、')}`, outposts.length && `现有据点：${outposts.join('、')}`,
        missed.length && `只听说有人去过${missed.join('、')}。`, ...disturbances, ...refusals,
    ].filter(Boolean);
    const whereabouts = [
        isDetained(camp, s.id) ? '你正被看管，不能当班或出营' : away.has(s.id) ? '你正在外出队伍中'
            : post ? `你现在的岗位是${post}` : '你在营地，没有排班',
        priorPost && priorPost !== post && `近期曾在${priorPost}当班`,
        returned && !away.has(s.id) && '你刚随队归来',
    ].filter(Boolean);
    if (intrigue.deputyId === s.id && !away.has(s.id)) {
        const attendance = Object.values(state.survivors.byId).filter(m => m.status === 'member' && !away.has(m.id) && !isDetained(camp, m.id))
            .map(m => `${m.name || m.id}：${postName(state, defs, camp.assignments?.[m.id]) || '未排班'}`);
        whereabouts.push(`留守代理可核对的公开出勤：${attendance.join('、')}；异常动静：${[...disturbances, ...refusals].join('；') || '暂无公开记录'}`);
    }
    const privateCases = ambient ? null : privateCaseDialogue(state, s.id);
    const motive = privateRoleMotive(intrigue.hiddenRoles?.[s.id]);
    const acts = clues.filter(c => c.kind === 'sabotage' && s.intrigueClueIds?.includes(c.id))
        .map(c => `第${c.day}天你亲手造成的破坏：${visibleDisturbance(c)}`);
    const secretSelf = motive ? [`你是${motive}`, ...acts, '你不知道营长目前到底掌握了哪些线索或证据。'].join('') : '';
    const blindSpots = [
        joined(s) > 1 && `你第${joined(s)}天才入营，不知道此前的旧事。`,
        missed.length && `你没参加过${missed.join('、')}的探险，不知道沿途细节。`,
        '你不知道营长与其他同伴的私下谈话。',
        motive ? '你不知道营长手里握有哪些证据，也不清楚他人的私事。'
            : '你只知道自己亲眼见过和入营后听闻的日常事实；若营长问起你不了解的异常或他人的私事，自然表示不清楚、没在场或反问，绝不凭空编造细节或主动揣测阴谋。',
    ].filter(Boolean);
    return {
        survivorId: s.id, name: s.name || s.id, roleTitle: s.roleTitle || '幸存者', appearance: s.appearance || s.spriteDesc || '',
        mood: synthesizeNpcMoodAndStance(state, s, config), whereabouts, memories, publicFacts, blindSpots,
        ...(secretSelf ? { secretSelf } : {}),
        ...(privateCases?.facts.length ? { privateCases } : {}),
    };
}

// 只给私聊 system，绝不进入场景、闲聊池或历史对白。
export function privateCasePrompt({ facts, checks } = {}) {
    if (!facts?.length) return '';
    return [
        '仅供把握反应，不主动说出细节：', ...facts,
        ...(checks.length ? [
            '平时正常自然聊天。只有当营长本句确实触及以下关键点（套话、安抚、察言观色、拿证据对质）才在末尾静默附一条对应标记。wis/cha/int 三选一，照抄难度与编号，意图不超过80字。',
            '只写松口前的反应，不自行揭晓见闻、苦衷或结果，不同时报口供矛盾。由程序检定决定是否撬开关键点。不要在对白中提及规则和编号。',
            ...checks.map(c => `${c.topic} [surv:check|wis/cha/int|${c.dc}|${c.nodeId}|简短意图]`),
        ] : []),
    ].join('\n');
}

// 此段会进入 playerText。不可序列化 secretSelf 或 privateCases。
export function buildSceneParticipantsPerspective(state, participantIds, config) {
    return unique(participantIds).map(id => buildNpcPerspectivePacket(state, id, { config })).filter(Boolean).map(p => [
        `【${p.name}个人视角】${p.mood}`, ...p.whereabouts, ...p.publicFacts,
        ...p.memories.map(text => `仅本人记得：${text}`), ...p.blindSpots.slice(0, -1), '未亲历的异常和他人的私事一概不知，不知营长掌握哪些证据。',
    ].join('\n')).join('\n');
}
