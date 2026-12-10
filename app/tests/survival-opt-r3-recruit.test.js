// R3-CORE-RECRUIT：废土招募统一接入主角魅力/口才检定单测
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createInitialCampState, recomputeCampDerived } from '../src/survival/camp-engine.js';
import {
    evaluateRecruitPersuasionCheck,
    applySurvivorMeet,
    applySurvivorRecruit,
    applyBodyCompanionTags,
    createInitialSurvivorsState,
} from '../src/survival/survivor-engine.js';
import {
    createInitialEventsState,
    rollDailySpecialEvent,
    applyEventResolveOp,
} from '../src/survival/camp-events.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true, 'sample config should validate');
    return res.value;
}

function makeRecruitTestState(config, overrides = {}) {
    const camp = createInitialCampState(config);
    camp.established = true;
    camp.beds = 6;
    camp.memberCount = 2;
    camp.morale = 60;
    camp.resources.food = 20;
    camp.resources.water = 20;
    camp.resources.medicine = 6;
    const survivors = createInitialSurvivorsState();
    survivors.byId.lead = {
        id: 'lead',
        name: '林野',
        status: 'member',
        roleTitle: '退役工兵',
        abilities: { str: 12, dex: 11, con: 12, int: 11, wis: 11, cha: 10 },
        specialties: [],
        skills: [],
        traits: [],
        dims: { 好感: 50, 信任: 50 },
    };
    survivors.byId.m1 = {
        id: 'm1',
        name: '苏禾',
        status: 'member',
        roleTitle: '拾荒者',
        abilities: { str: 11, dex: 11, con: 11, int: 10, wis: 10, cha: 10 },
        dims: { 好感: 30, 信任: 25 },
    };
    const state = {
        clock: { day: 2, slotIndex: 0, slotName: '清晨' },
        startConfig: { difficulty: 'standard', seed: 'r3-recruit-seed' },
        camp,
        survivors,
        events: createInitialEventsState(),
        chronicles: [],
        pendingBriefLines: [],
        ...overrides,
    };
    recomputeCampDerived(state.camp, config, { day: state.clock.day, survivors: state.survivors });
    state.camp.beds = 6;
    state.camp.memberCount = 2;
    return state;
}

test('R3-Recruit-1: evaluateRecruitPersuasionCheck is deterministic and applies CHA/speech/affinity/offer/morale/DC & nat20/nat1', () => {
    const config = getSampleConfig();
    const state = makeRecruitTestState(config);
    const drifter = { id: 'v_drifter', name: '阿川', roleTitle: '流浪流民', dims: { 好感: 10 } };
    const medic = { id: 'v_medic', name: '陈默', roleTitle: '战地医护', dims: { 好感: 15 } };

    // 1) 同参数严格确定性可重放
    const r1 = evaluateRecruitPersuasionCheck(state, drifter);
    const r2 = evaluateRecruitPersuasionCheck(state, drifter);
    assert.deepEqual(r1, r2);
    assert.ok(r1.roll >= 1 && r1.roll <= 20);
    assert.equal(r1.dc, 11, 'ordinary drifter should use DC 11');
    assert.equal(r1.chaScore, 10);
    assert.equal(r1.chaMod, 0);
    assert.equal(r1.speechBonus, 0);
    assert.equal(r1.affinityBonus, 0);
    assert.equal(r1.offerBonus, 0);
    assert.equal(r1.moraleBonus, 0);

    // 2) 高价值专业幸存者 DC = 13，显式 options.dc 可覆盖
    const rMedic = evaluateRecruitPersuasionCheck(state, medic, { rollOverride: 10 });
    assert.equal(rMedic.dc, 13, 'specialist medic should use DC 13');
    assert.equal(rMedic.affinityBonus, 1, 'affinity 15 -> +1');
    assert.equal(rMedic.total, 11);
    assert.equal(rMedic.ok, false);
    assert.equal(rMedic.margin, -2);
    assert.ok(rMedic.breakdown.includes('1d20(10)') && rMedic.breakdown.includes('DC 13'));
    assert.ok(rMedic.failAdvice.length > 10);

    const rOverrideDc = evaluateRecruitPersuasionCheck(state, medic, { rollOverride: 10, dc: 10 });
    assert.equal(rOverrideDc.dc, 10);
    assert.equal(rOverrideDc.ok, true);

    // 3) 高魅力 + 口才擅长 + 高好感分档 + 筹码 + 高/低士气
    state.survivors.byId.lead.abilities.cha = 16; // +3
    state.survivors.byId.lead.specialties = ['废土交涉与口才']; // +2
    state.camp.morale = 75; // +1

    const tier30 = evaluateRecruitPersuasionCheck(state, { ...medic, dims: { 好感: 30 } }, { rollOverride: 8 });
    assert.equal(tier30.chaMod, 3);
    assert.equal(tier30.speechBonus, 2);
    assert.equal(tier30.affinityBonus, 2);
    assert.equal(tier30.moraleBonus, 1);
    assert.equal(tier30.total, 8 + 3 + 2 + 2 + 0 + 1);
    assert.equal(tier30.ok, true);

    const tier50 = evaluateRecruitPersuasionCheck(state, { ...medic, dims: { 好感: 50 } }, { rollOverride: 5, extraOffer: { food: 2 } });
    assert.equal(tier50.affinityBonus, 4);
    assert.equal(tier50.offerBonus, 2);
    assert.equal(tier50.total, 5 + 3 + 2 + 4 + 2 + 1);
    assert.equal(tier50.ok, true);
    assert.ok(tier50.breakdown.includes('筹码(+2)') && tier50.breakdown.includes('口才(+2)'));

    const tier65 = evaluateRecruitPersuasionCheck(state, { ...medic, dims: { 好感: 65 } }, { rollOverride: 2, extraOffer: { medicine: 1 } });
    assert.equal(tier65.affinityBonus, 6, 'deep trust affinity >= 65 grants +6 breakthrough bonus');
    assert.equal(tier65.offerBonus, 3, 'medicine chip grants +3');
    assert.equal(tier65.ok, true);

    state.camp.morale = 25; // -1
    const lowMorale = evaluateRecruitPersuasionCheck(state, drifter, { rollOverride: 10 });
    assert.equal(lowMorale.moraleBonus, -1);

    // 4) 大成功(20) 必过，大失败(1) 必败
    state.survivors.byId.lead.abilities.cha = 6; // -2
    state.survivors.byId.lead.specialties = [];
    const nat20 = evaluateRecruitPersuasionCheck(state, medic, { rollOverride: 20, dc: 25 });
    assert.equal(nat20.ok, true, 'natural 20 must always succeed');
    assert.equal(nat20.critSuccess, true);

    state.survivors.byId.lead.abilities.cha = 20; // +5
    state.survivors.byId.lead.specialties = ['领袖谈判'];
    const nat1 = evaluateRecruitPersuasionCheck(state, { ...drifter, dims: { 好感: 80 } }, { rollOverride: 1, extraOffer: { medicine: 1 }, dc: 5 });
    assert.equal(nat1.ok, false, 'natural 1 must always fail');
    assert.equal(nat1.critFail, true);
    assert.ok(nat1.failAdvice.includes('大失败'));
});

test('R3-Recruit-2: applySurvivorRecruit gates recruitment with persuasion check, retains wild visitor on failure, and allows strategy breakthrough', () => {
    const config = getSampleConfig();
    const state = makeRecruitTestState(config);
    state.survivors.byId.lead.abilities.cha = 8; // -1
    state.camp.morale = 50;

    applySurvivorMeet(state, config, {
        v: 1,
        op: 'survivor-meet',
        survivorId: 's_chen',
        name: '陈默',
        recipe: { kitId: 'wasteland-v2', picks: {} },
    });
    const chen = state.survivors.byId.s_chen;
    chen.roleTitle = '战地医护'; // DC 13
    chen.dims.好感 = 20; // 达到 minFavor 20，affinityBonus = +1

    // 1) 低魅力 + 低掷点失败：绝不删除 NPC，保留在野访客、好感 +2、写入 lastPersuasionCheck 与 failAdvice
    const failRes = applySurvivorRecruit(state, config, {
        v: 1,
        op: 'recruit',
        survivorId: 's_chen',
        rollOverride: 5,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.reason, 'recruit-persuasion-failed');
    assert.ok(state.survivors.byId.s_chen, 'failed recruit must NEVER delete NPC');
    assert.equal(chen.status, 'wild', 'failed recruit must retain wild visitor status');
    assert.equal(chen.dims.好感, 22, 'failed recruit should nudge favor +2');
    assert.equal(chen.recruitAttempts, 1);
    assert.ok(chen.lastPersuasionCheck && chen.lastPersuasionCheck.ok === false);
    assert.ok(failRes.failAdvice && failRes.failAdvice.includes('好感'));
    assert.equal(state.camp.memberCount, 2, 'camp memberCount must not increase on failure');

    // 2) 策略破局：拉高好感至 65 (+6) 并附带药品筹码 (+3) 后，即便普通掷点也能成功入队并扣除筹码
    const medBefore = state.camp.resources.medicine;
    chen.dims.好感 = 65;
    const passRes = applySurvivorRecruit(state, config, {
        v: 1,
        op: 'recruit',
        survivorId: 's_chen',
        extraOffer: { medicine: 1 },
        rollOverride: 6,
    });
    assert.equal(passRes.ok, true);
    assert.equal(chen.status, 'member');
    assert.equal(chen.recruitAttempts, 2);
    assert.equal(chen.lastPersuasionCheck.ok, true);
    assert.equal(chen.lastPersuasionCheck.affinityBonus, 6);
    assert.equal(chen.lastPersuasionCheck.offerBonus, 3);
    assert.equal(state.camp.resources.medicine, medBefore - 1, 'extraOffer medicine should be consumed on successful join');
    assert.equal(state.camp.memberCount, 3);
    assert.ok(passRes.message.includes('【口才交涉成功】') && passRes.message.includes('1d20(6)'));

    // 3) 剧本强制结识：op.bypassPersuasion === true 可跳过检定
    applySurvivorMeet(state, config, {
        v: 1,
        op: 'survivor-meet',
        survivorId: 's_story',
        name: '老周',
        recipe: { kitId: 'wasteland-v2', picks: {} },
    });
    state.survivors.byId.s_story.dims.好感 = 20;
    const bypassRes = applySurvivorRecruit(state, config, {
        v: 1,
        op: 'recruit',
        survivorId: 's_story',
        bypassPersuasion: true,
        rollOverride: 1,
    });
    assert.equal(bypassRes.ok, true);
    assert.equal(state.survivors.byId.s_story.status, 'member');
    assert.equal(bypassRes.persuasionCheck, null);
});

test('R3-Recruit-3: applyBodyCompanionTags allows 1st prologue companion only, and gates post-establishment companions with persuasion check', () => {
    const config = getSampleConfig();

    // 1) 序章尚未建营且仅主角 1 人：第 1 名同伴允许破冰直招；同阶段第 2 名新面孔必须走魅力检定
    const prologueState = makeRecruitTestState(config);
    prologueState.camp.established = false;
    delete prologueState.survivors.byId.m1;
    prologueState.camp.memberCount = 1;
    prologueState.survivors.byId.lead.abilities.cha = 8; // -1

    const proRes = applyBodyCompanionTags(
        prologueState,
        config,
        [
            { kind: 'companion', raw: '[surv:companion|阿青|荒原向导|灰衣短发]', parts: ['阿青', '荒原向导', '灰衣短发'] },
            { kind: 'companion', raw: '[surv:companion|韩铁|前军警|断眉硬汉]', parts: ['韩铁', '前军警', '断眉硬汉'] },
        ],
        { turnId: 't-pro-1', rollOverride: 4 },
    );

    assert.equal(proRes.joined.length, 1, 'only first prologue companion should bypass persuasion');
    assert.equal(proRes.joined[0].name, '阿青');
    assert.equal(proRes.joined[0].status, 'member');

    assert.equal(proRes.met.length, 1, 'second companion after reaching 2 members should fall back to wild visitor on failed check');
    assert.equal(proRes.met[0].name, '韩铁');
    assert.equal(proRes.met[0].status, 'wild');
    assert.ok(proRes.met[0].lastPersuasionCheck && proRes.met[0].lastPersuasionCheck.ok === false);
    assert.ok(proRes.diagnostics.some((d) => d.code === 'companion-persuasion-failed' && d.name === '韩铁'));

    // 2) 建营后：新面孔不再一拉即入队；低检定落入在野访客，高检定才正式入队
    const estState = makeRecruitTestState(config);
    estState.camp.established = true;
    estState.survivors.byId.lead.abilities.cha = 8;

    const failTagRes = applyBodyCompanionTags(
        estState,
        config,
        [{ kind: 'companion', raw: '[surv:companion|陆燃|流浪技师|油污工装]', parts: ['陆燃', '流浪技师', '油污工装'] }],
        { turnId: 't-est-1', rollOverride: 5 },
    );
    assert.equal(failTagRes.joined.length, 0);
    assert.equal(failTagRes.met.length, 1);
    assert.equal(failTagRes.met[0].status, 'wild');
    assert.equal(failTagRes.met[0].lastPersuasionCheck.ok, false);
    assert.equal(estState.camp.memberCount, 2);

    // 高魅力 + 掷点通过 -> 正式入队
    estState.survivors.byId.lead.abilities.cha = 16;
    estState.survivors.byId.lead.specialties = ['口才交涉'];
    const passTagRes = applyBodyCompanionTags(
        estState,
        config,
        [{ kind: 'companion', raw: '[surv:companion|白露|流浪拾荒者|背着帆布包]', parts: ['白露', '流浪拾荒者', '背着帆布包'] }],
        { turnId: 't-est-2', rollOverride: 14 },
    );
    assert.equal(passTagRes.joined.length, 1);
    assert.equal(passTagRes.joined[0].name, '白露');
    assert.equal(passTagRes.joined[0].status, 'member');
    assert.equal(passTagRes.joined[0].lastPersuasionCheck.ok, true);
    assert.equal(estState.camp.memberCount, 3);
});

test('R3-Recruit-4: EARLY_RECRUIT_TEMPLATE uses persuasion check on accept choices, joining with breakdown on pass and keeping wild visitor on fail', () => {
    const config = getSampleConfig();

    // A) 检定通过场景：口粮诚意选项附带 offerBonus +2，通过后正式入队并在 notes/summary 写明骰点明细
    const passState = makeRecruitTestState(config);
    passState.clock.day = 2;
    passState.survivors.byId.lead.abilities.cha = 14; // +2
    const evPass = rollDailySpecialEvent(passState, config, { sessionId: 'r3-ev-pass', day: 2 });
    assert.ok(evPass && evPass.code === 'early_direct_recruit');

    const resPass = applyEventResolveOp(passState, config, {
        v: 1,
        op: 'event-resolve',
        eventId: evPass.id,
        choiceId: 'welcome_recruit',
        rollOverride: 14,
    });
    assert.equal(resPass.ok, true);
    assert.ok(resPass.persuasionCheck && resPass.persuasionCheck.ok === true);
    assert.equal(resPass.persuasionCheck.offerBonus, 2, 'welcome_recruit should grant +2 offer bonus for food');
    assert.ok(resPass.recruitedMember && resPass.recruitedMember.status === 'member');
    assert.equal(passState.camp.memberCount, 3);
    assert.ok(resPass.notes.includes('魅力/口才交涉通过') && resPass.notes.includes('1d20(14)'));
    assert.ok(resPass.outcomeText.includes('正式加入营地'));

    // B) 检定失败场景：绝不白嫖入队也不赶走，保留在野访客并写明骰点与再招引导
    const failState = makeRecruitTestState(config);
    failState.clock.day = 2;
    failState.survivors.byId.lead.abilities.cha = 8; // -1
    const evFail = rollDailySpecialEvent(failState, config, { sessionId: 'r3-ev-fail', day: 2 });
    assert.ok(evFail && evFail.code === 'early_direct_recruit');

    const resFail = applyEventResolveOp(failState, config, {
        v: 1,
        op: 'event-resolve',
        eventId: evFail.id,
        choiceId: 'welcome_shelter',
        rollOverride: 3,
    });
    assert.equal(resFail.ok, true);
    assert.ok(resFail.persuasionCheck && resFail.persuasionCheck.ok === false);
    assert.equal(resFail.persuasionCheck.offerBonus, 0, 'welcome_shelter has no supply offer');
    assert.equal(resFail.recruitedMember, null, 'failed persuasion must NOT recruit directly into formal roster');
    assert.ok(resFail.spawnedVisitor, 'failed persuasion must still retain NPC as wild visitor');
    assert.equal(resFail.spawnedVisitor.status, 'wild');
    assert.equal(failState.survivors.byId[resFail.spawnedVisitor.id]?.status, 'wild');
    assert.equal(failState.camp.memberCount, 2, 'memberCount stays 2 when persuasion fails');
    assert.ok(resFail.notes.includes('魅力/口才交涉未过') && resFail.notes.includes('1d20(3)'));
    assert.ok(resFail.notes.includes('留在外围观察') && resFail.notes.includes('再次游说招募'));
    assert.ok(!resFail.outcomeText.includes('立刻加入营地值守'), 'failed outcomeText must not falsely claim immediate join');
});
