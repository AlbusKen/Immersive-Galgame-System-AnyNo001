import { applyResourceChange } from './camp-engine.js';
import { createSeededRng } from './day-settle.js';
import { applySurvivorWounds } from './survivor-engine.js';

const choice = (id, text, outcome, resources = {}, morale = 0, risk = 0) =>
    ({ id, text, outcome, resources, morale, risk });

const CAMP_EVENTS = [
    {
        voice: '北墙铁丝网外来了四个逃难的，两个伤得不轻。他们肯拿一箱旧零件换吃的和药。人都快站不住了，开门吗？',
        choices: [
            choice('admit', '开侧门救人，收下零件', '人抬进来了，零件也清点过了。', { food: -4, medicine: -2, scrap: 4 }, 3),
            choice('trade', '隔墙换半份口粮，不放人进门', '东西用绳子吊上来了。他们往南走了。', { food: -2, scrap: 2 }, 1),
            choice('refuse', '守住门，叫他们离开', '门没开。孩子哭了好一阵才走。', {}, -2),
        ],
    },
    {
        voice: '夜岗那几个人说今天少领了一顿，端着空碗堵在灶台前。管粮的咬死说账没错……眼看就要动手了。',
        choices: [
            choice('feed', '先给夜岗补饭，天亮再对账', '热饭端上去，总算没人拍桌子了。', { food: -3 }, 3),
            choice('audit', '把账本摊开，当着大伙的面重算', '查到了，有一笔记了两遍。大伙都散了。', {}, 1),
            choice('close', '封库，等我回来再分', '库门锁上了。夜岗的人空着肚子上墙了。', {}, -2),
        ],
    },
    {
        voice: '西边废沟里有几个人在量咱们的围墙，背的都是拾荒袋。刚朝他们喊了一声，手就往腰上摸……要不要把人赶远点？',
        choices: [
            choice('block', '把废沟封死，墙头留人盯着', '挡板钉好了，那几个人没再露头。', { wood: -3 }, 2),
            choice('barter', '拿水换消息，别让他们靠近', '水送过去了。他们说下游的桥塌了，还留了点铁料。', { water: -2, scrap: 2 }, 1),
            choice('watch', '熄火，别暴露哨位', '人是走了，今晚得多排一班岗。', {}, -1),
        ],
    },
];

const FIELD_EVENTS = [
    {
        voice: '路沟里翻了辆军用补给车，车门卡死了。附近十几只游荡者……强拆肯定惊动它们。拆还是撤？',
        choices: [
            choice('breach', '掩护强拆车厢，抢出军用物资', '撬开了！两箱药，还有半袋干粮。', { medicine: 2, food: 4 }, 0, 40),
            choice('cab', '只摸驾驶室，拿到东西就撤', '座位底下有袋干粮，已经装好了。', { food: 2 }, 0, 10),
            choice('bypass', '放弃补给车，绕开尸群', '绕过去了。没人跟上来。'),
        ],
    },
    {
        voice: '有个拾荒的被压在广告牌底下，一直喊救命。旁边那堵墙也在晃……他说只要拉他一把，包里的药全给咱。',
        choices: [
            choice('lift', '合力抬起铁架，把人救出来', '人救出来了。他硬塞给我一包药。', { medicine: 3 }, 2, 35),
            choice('rope', '扔绳子过去，隔着墙拉他', '他抓住绳子爬出来了，给了咱一瓶药。', { medicine: 1 }, 1, 12),
            choice('leave', '别靠近危墙，沿原路走', '走远了……还能听见他在喊。', {}, -1),
        ],
    },
    {
        voice: '砖堆底下藏着个地窖，铁梯子锈透了。往下照了一眼，全是封好的罐头……得有人下去接应。',
        choices: [
            choice('descend', '绑好安全绳，下去搬整箱罐头', '绳子撑住了，罐头都没坏。', { food: 6 }, 0, 32),
            choice('hook', '用钩子够门边的罐头', '勾上来两罐，赶路够吃了。', { food: 2 }, 0, 8),
            choice('mark', '记下位置，先别下去', '记在图上了，回头带梯子再来。'),
        ],
    },
];

export function listPendingRadioCalls(state, context = null) {
    const calls = state?.radioCalls;
    return (calls?.order || []).map(id => calls.byId[id])
        .filter(c => c?.status === 'pending' && (!context || c.context === context));
}

function createCall(state, exp, context, speaker, seedKey) {
    const calls = state.radioCalls ??= { byId: {}, order: [], seq: 0 };
    const spire = context === 'spire';
    const floor = spire ? exp.currentFloor : 0;
    const prior = calls.order.map(id => calls.byId[id]).filter(c => c.expId === exp.expId);
    if (prior.some(c => c.floor === floor)) return;
    const rng = createSeededRng(`${seedKey}|radio|${context}|${exp.expId}|${floor}`);
    const events = spire ? CAMP_EVENTS : FIELD_EVENTS;
    const candidates = events.filter(e => !prior.some(c => c.message.startsWith(e.voice)));
    const event = candidates[rng.int(0, candidates.length - 1)];
    const id = `radio_${++calls.seq}`;
    const call = {
        id, context, expId: exp.expId, floor, status: 'pending', speakerId: speaker.id, speakerName: speaker.name,
        source: spire ? state.camp.name || '营地' : exp.destName || '荒野',
        ...(spire ? { channel: 'CH-04', freq: '142.85 MHz', signal: 3, remainingSteps: 3 }
            : { channel: 'CH-07', freq: '146.20 MHz', signal: 1, remainingSlots: 2 }),
        message: event.voice + (spire ? '……我再拖一会儿，收不到回音就自己拿主意了。' : '……等不了太久，听不到你回话我就自己定了。'),
        choices: event.choices.map(c => {
            const resources = { ...c.resources };
            if (resources.medicine && !Object.hasOwn(state.camp.resources, 'medicine') && Object.hasOwn(state.camp.resources, 'meds')) {
                resources.meds = resources.medicine;
                delete resources.medicine;
            }
            return { ...c, resources };
        }),
        roll: rng.int(1, 100), autoIndex: rng.int(0, spire ? 2 : 1),
    };
    calls.byId[id] = call;
    calls.order.push(id);
    return call;
}

export function canAffordRadioChoice(camp, option) {
    return Object.entries(option.resources || {}).every(([key, delta]) => delta >= 0 || Number(camp.resources[key]) >= -delta);
}

function resolve(state, config, call, option, automatic) {
    const speaker = state.survivors.byId[call.speakerId];
    const exp = state.expeditions?.byId?.[call.expId];
    const risk = option.risk || 0;
    if (risk && call.roll <= risk && speaker?.status === 'member') {
        speaker.injury = Math.max(Number(speaker.injury) || 0, 22);
        speaker.wounds ??= [];
        applySurvivorWounds(state, speaker.id, [{ label: '轻伤', severity: 'light', reason: '搜寻时被碎铁划伤' }]);
        option = { outcome: '没来得及拿东西……我胳膊划了道口子，已经包上了。' };
    }
    for (const [key, delta] of Object.entries(option.resources || {})) {
        const change = applyResourceChange(state.camp, config, key, delta);
        // 与委派归队一致：入库一次，collectedLoot 只作归队清单，不再派发。
        if (call.context === 'camp' && exp && change.delta > 0) {
            exp.collectedLoot ??= {};
            exp.collectedLoot[key] = (exp.collectedLoot[key] || 0) + change.delta;
        }
    }
    if (option.morale) state.camp.morale = Math.max(0, Math.min(100, (Number(state.camp.morale) || 0) + option.morale));
    call.status = automatic ? 'auto-resolved' : 'resolved';
    call.resolutionText = option.outcome;
    (state.pendingBriefLines ??= []).push(`${call.speakerName}：${automatic ? '没听到回音，我自己定了。' : ''}${call.resolutionText}`);
    return { ok: true, call };
}

function autoResolve(state, config, call) {
    const option = call.choices[call.autoIndex];
    return resolve(state, config, call, canAffordRadioChoice(state.camp, option) ? option : call.choices.at(-1), true);
}

// 返营（包括提前撤离或实时归队）会终止本次通信，不能把未接来电带进下一趟。
export function finishExpeditionRadio(state, config, exp) {
    if (!exp || exp.status === 'active') return;
    for (const call of listPendingRadioCalls(state)) {
        if (call.expId === exp.expId) autoResolve(state, config, call);
    }
}

export function tickSpireRadioCalls(state, config, exp, { seedKey = '' } = {}) {
    for (const call of listPendingRadioCalls(state, 'spire')) {
        if (--call.remainingSteps <= 0) autoResolve(state, config, call);
    }
    if (!state.camp.established || ![2, 6].includes(exp.currentFloor) || listPendingRadioCalls(state, 'spire').length) return;
    const away = new Set(exp.squad);
    for (const other of Object.values(state.expeditions?.byId || {})) {
        if (other.status === 'active') for (const id of other.squad || []) away.add(id);
    }
    const members = Object.values(state.survivors.byId).filter(s => s.status === 'member' && !s.dead && !away.has(s.id));
    const speaker = members.find(s => s.id !== 'lead') || members[0];
    if (speaker) return createCall(state, exp, 'spire', speaker, seedKey);
}

export function tickCampRadioCalls(state, config, slots, { seedKey = '' } = {}) {
    if (!(slots > 0) || Object.values(state.expeditions.byId).some(exp => exp.spire && exp.status === 'active')) return;
    for (const call of listPendingRadioCalls(state, 'camp')) {
        call.remainingSlots = Math.max(0, call.remainingSlots - slots);
        if (!call.remainingSlots) autoResolve(state, config, call);
    }
    if (listPendingRadioCalls(state, 'camp').length) return;
    for (const exp of Object.values(state.expeditions.byId)) {
        if (exp.status !== 'active' || exp.mode !== 'delegated' || exp.etaSlot <= state.clock?.totalSlots) continue;
        const leader = state.survivors.byId[exp.leader];
        if (leader?.status !== 'member' || leader.dead) continue;
        const call = createCall(state, exp, 'camp', leader, seedKey);
        if (call) return call;
    }
}

export function applyRadioRespondOp(state, config, op) {
    const call = state.radioCalls?.byId[op.callId];
    if (call?.status !== 'pending') return { ok: false, reason: 'radio-not-pending' };
    let option;
    if (op.choiceId) {
        option = call.choices.find(c => c.id === op.choiceId);
        if (!option || op.customReply) return { ok: false, reason: 'radio-invalid-choice' };
    } else if (op.customReply?.trim()) {
        option = {
            outcome: op.outcomeText?.trim() || (call.context === 'spire' ? '听见了。我先把人稳住，等你回来。' : '明白。我们先撤到背风处，再找路过去。'),
            resources: op.resources, morale: op.morale,
        };
    } else return { ok: false, reason: 'radio-empty-reply' };
    if (Object.entries(option.resources || {}).some(([key, delta]) => !Object.hasOwn(state.camp.resources, key) || !Number.isFinite(delta))) {
        return { ok: false, reason: 'radio-invalid-resource' };
    }
    if (!canAffordRadioChoice(state.camp, option)) return { ok: false, reason: 'radio-insufficient-resources' };
    if (op.choiceId) call.choiceId = op.choiceId;
    else call.customReply = op.customReply.trim();
    return resolve(state, config, call, option, false);
}
