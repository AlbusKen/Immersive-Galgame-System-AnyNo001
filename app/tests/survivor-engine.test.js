import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import {
    applyBodyFavorTags,
    applySurvivorAttack,
    applySurvivorExpel,
    applySurvivorMeet,
    applySurvivorRecruit,
    applySurvivorWounds,
    buildSurvivorSkillCharacter,
    joinSurvivorNarrativeTable,
} from '../src/survival/survivor-engine.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
import { normalizeProfile } from '../src/combat/schema.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(ordinal, turnId, parentTurnId, ops, body = '风沙掠过营地。') {
    const block = ops && ops.length ? formatTurnBlock({ ops, batchId: `b_${turnId}` }).block : '';
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: block ? `行动\n${block}` : '行动',
        body,
    };
}

test('survivor-engine: state transition matrix, recruit rejection reasons, expel favor drop, grudge threshold, and assign gate', () => {
    const cfg = getConfig();
    const t1 = makeTurn(1, 't-1', null, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'surv-1' },
        { v: 1, op: 'survivor-meet', survivorId: 's_lin', name: '林晚', recipe: { kitId: 'wasteland-v1', picks: { hair: 'short' } } },
    ], '我们在加油站遇见了流浪医护林晚。');

    const state = replayJournal([t1], cfg, { sessionId: 'sess-s13' });
    const lin = state.survivors.byId.s_lin;
    assert.equal(lin.status, 'wild');
    assert.equal(lin.dims.好感, 0);

    // 1) 未达好感条件 -> recruit-favor-too-low
    const rejFavor = applySurvivorRecruit(state, cfg, { v: 1, op: 'recruit', survivorId: 's_lin' });
    assert.equal(rejFavor.ok, false);
    assert.equal(rejFavor.reason, 'recruit-favor-too-low');

    // 2) 提升好感但士气太低 -> recruit-morale-too-low
    lin.dims.好感 = 25;
    state.camp.morale = 15;
    const rejMorale = applySurvivorRecruit(state, cfg, { v: 1, op: 'recruit', survivorId: 's_lin' });
    assert.equal(rejMorale.ok, false);
    assert.equal(rejMorale.reason, 'recruit-morale-too-low');

    // 3) 恢复士气但床位已满 (2/2) -> recruit-no-beds
    state.camp.morale = 60;
    const rejBeds = applySurvivorRecruit(state, cfg, { v: 1, op: 'recruit', survivorId: 's_lin' });
    assert.equal(rejBeds.ok, false);
    assert.equal(rejBeds.reason, 'recruit-no-beds');

    // 4) 增加床位后成功招募，并可派工；wild/hostile/dead 不可派工
    state.camp.beds = 4;
    const okRecruit = applySurvivorRecruit(state, cfg, { v: 1, op: 'recruit', survivorId: 's_lin' });
    assert.equal(okRecruit.ok, true);
    assert.equal(lin.status, 'member');
    assert.equal(state.camp.memberCount, 3);
    state.camp.assignments.s_lin = 'lot-1a';

    // 5) 驱逐成员 -> 好感暴跌 (-35: 25 -> -10)，回到 wild 且自动释放岗位与 memberCount
    const expelRes = applySurvivorExpel(state, cfg, { v: 1, op: 'expel', survivorId: 's_lin' });
    assert.equal(expelRes.ok, true);
    assert.equal(expelRes.favorAfter, -10);
    assert.equal(expelRes.becameHostile, false);
    assert.equal(lin.status, 'wild');
    assert.equal(state.camp.assignments.s_lin, undefined);
    assert.equal(state.camp.memberCount, 2);

    // 6) 再遇另一名低好感成员，驱逐跌破结仇阈值 (<= -30) 直接转为 hostile
    applySurvivorMeet(state, cfg, { v: 1, op: 'survivor-meet', survivorId: 's_zhou', name: '周野', recipe: { kitId: 'wasteland-v1', picks: {} } });
    state.survivors.byId.s_zhou.dims.好感 = 20;
    state.camp.beds = 5;
    applySurvivorRecruit(state, cfg, { v: 1, op: 'recruit', survivorId: 's_zhou' });
    state.survivors.byId.s_zhou.dims.好感 = 0; // 低好感时被驱逐 -> -35 <= -30
    const expelGrudge = applySurvivorExpel(state, cfg, { v: 1, op: 'expel', survivorId: 's_zhou' });
    assert.equal(expelGrudge.ok, true);
    assert.equal(expelGrudge.becameHostile, true);
    assert.equal(state.survivors.byId.s_zhou.status, 'hostile');

    // 7) 对敌对角色不可招募
    const rejHostile = applySurvivorRecruit(state, cfg, { v: 1, op: 'recruit', survivorId: 's_zhou' });
    assert.equal(rejHostile.ok, false);
    assert.equal(rejHostile.reason, 'survivor-hostile');

    // 8) 攻击在野角色 -> 立刻结仇；阵亡后不可再遇见或攻击
    const atkRes = applySurvivorAttack(state, cfg, { v: 1, op: 'attack', survivorId: 's_lin' });
    assert.equal(atkRes.ok, true);
    assert.equal(lin.status, 'hostile');
    assert.ok(lin.dims.好感 <= cfg.rules.grudgeThreshold);

    applySurvivorWounds(state, 's_lin', ['致命枪伤'], { dead: true });
    assert.equal(lin.status, 'dead');
    assert.equal(applySurvivorMeet(state, cfg, { v: 1, op: 'survivor-meet', survivorId: 's_lin', name: '林晚', recipe: { kitId: 'wasteland-v1', picks: {} } }).reason, 'survivor-dead');
    assert.equal(applySurvivorAttack(state, cfg, { v: 1, op: 'attack', survivorId: 's_lin' }).reason, 'survivor-dead');
});

test('survivor-engine: [surv:favor] obeys stat-favor floor cap, triggers grudge on drop, and rolls back across branches', () => {
    const cfg = getConfig();
    const t1 = makeTurn(1, 't-1', null, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'surv-branch' },
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { v: 1, op: 'survivor-meet', survivorId: 's_mei', name: '梅姐', recipe: { kitId: 'wasteland-v1', picks: {} } },
    ], '梅姐帮我们搬运了木材。[surv:favor|梅姐|+5|共享干粮][surv:favor|梅姐|+10|超额应被截断]');

    // 单回合 normal(rev=1) 正向上限为 +8：+5 后再 +10 只加 3，总计 +8
    const s1 = replayJournal([t1], cfg, { sessionId: 'sess-favor' });
    assert.equal(s1.survivors.byId.s_mei.dims.好感, 8);
    assert.ok(s1.diagnostics.some((d) => d.code === 'favor-floor-cap-clamped'));

    // 未招募前尝试给 s_mei 派工应被拒收
    const t2BadAssign = makeTurn(2, 't-2bad', 't-1', [
        { v: 1, op: 'assign', survivorId: 's_mei', post: 'lot-1b' },
    ], '尝试指派未入队幸存者。');
    const sBad = replayJournal([t1, t2BadAssign], cfg, { sessionId: 'sess-favor' });
    assert.ok(sBad.rejectedOps.some((r) => r.reason === 'assign-non-member'));

    // 分支 A：连续跨日积累好感并招募入队；分支 B：攻击结仇 -> 两者严格隔离
    const t2A = makeTurn(2, 't-2a', 't-1', [{ v: 1, op: 'clock', advance: 4, reason: '建好帐篷' }], '[surv:favor|梅姐|+8|照料伤员]');
    const t3A = makeTurn(3, 't-3a', 't-2a', [{ v: 1, op: 'clock', advance: 4, reason: '次日' }], '[surv:favor|梅姐|+8|一同守夜]');
    const t4A = makeTurn(4, 't-4a', 't-3a', [{ v: 1, op: 'recruit', survivorId: 's_mei' }], '梅姐正式加入营地。');
    const stateA = replayJournal([t1, t2A, t3A, t4A], cfg, { sessionId: 'sess-favor' });
    assert.equal(stateA.survivors.byId.s_mei.status, 'member');
    assert.equal(stateA.camp.memberCount, 3);

    const t2B = makeTurn(2, 't-2b', 't-1', [{ v: 1, op: 'attack', survivorId: 's_mei' }], '双方发生冲突。');
    const stateB = replayJournal([t1, t2B], cfg, { sessionId: 'sess-favor' });
    assert.equal(stateB.survivors.byId.s_mei.status, 'hostile');
    assert.equal(stateB.camp.memberCount, 2);

    // 验证 buildSurvivorSkillCharacter 产出通过 IGS combat/schema.js 真实校验
    const skillRes = buildSurvivorSkillCharacter(stateA.survivors.byId.s_mei);
    assert.equal(skillRes.ok, true);
    const validated = normalizeProfile(skillRes.profile);
    assert.equal(validated.ok, true, `skill-character must pass combat schema: ${JSON.stringify(validated.issues || validated.errors)}`);
});

test('joinSurvivorNarrativeTable: distinguishes read-error from no-data and matches by survivorId/name', async () => {
    const survivorsState = {
        byId: {
            s_lin: { id: 's_lin', name: '林晚', status: 'member' },
            s_ghost: { id: 's_ghost', name: '无名客', status: 'wild' },
        },
    };

    // 1. 读取失败（抛错 / ok:false）返回 read-error，不混同 no-data
    const errRes1 = await joinSurvivorNarrativeTable(survivorsState, async () => { throw new Error('idb offline'); });
    assert.equal(errRes1.ok, false);
    assert.equal(errRes1.status, 'read-error');

    const errRes2 = await joinSurvivorNarrativeTable(survivorsState, async () => ({ ok: false, error: { code: 'storage-read-failed' } }));
    assert.equal(errRes2.ok, false);
    assert.equal(errRes2.status, 'read-error');

    // 2. 空表返回 no-data
    const noDataRes = await joinSurvivorNarrativeTable(survivorsState, async () => ({
        ok: true,
        value: { sheet_1: { name: '幸存者名录', content: [['编号', '姓名', '背景']] } },
    }));
    assert.equal(noDataRes.ok, true);
    assert.equal(noDataRes.status, 'no-data');

    // 3. 命中关联返回 ok，精确区分 matched 与 unmatchedIds
    const okRes = await joinSurvivorNarrativeTable(survivorsState, async () => ({
        ok: true,
        value: {
            sheet_1: {
                name: '幸存者名录',
                content: [
                    ['编号', '姓名', '背景', '外貌'],
                    ['s_lin', '林晚', '前战地急救护士', '短发、旧冲锋衣'],
                ],
            },
        },
    }));
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 'ok');
    assert.equal(okRes.records.s_lin.fields['背景'], '前战地急救护士');
    assert.deepEqual(okRes.unmatchedIds, ['s_ghost']);
});

test('camp-npc-interaction: runs asynchronously via callAI during zero-layer busy without blocking main line', async () => {
    const callLog = [];
    const recalls = [];
    const fakeGlobal = {
        AutoCardUpdaterAPI: {
            zeroLayer: {
                getSnapshot() {
                    return { ok: true, value: { status: 'busy', sessionId: 's1', branchId: 'main' } };
                },
            },
            async recallZeroLayerChronicles(input) {
                recalls.push(input);
                return { ok: true, value: { text: '', rows: [] } };
            },
            async callAI(messages, options) {
                callLog.push({ messages, options });
                await new Promise((r) => setTimeout(r, 15));
                return '火堆还算暖和，放心去探索吧，营地这边我盯着。[surv:favor|林晚|微涨|信任托付]';
            },
        },
    };
    const secondaryLlm = createShujukuSecondaryLlm(fakeGlobal, { getPresetName: () => 'Minimax-直连' });
    const npcChat = createCampNpcInteraction({
        secondaryLlm,
        getPresetName: () => 'Minimax-直连',
        getCampSummary: () => '第 2 天·白天，士气 65',
    });

    const phases = [];
    npcChat.subscribe((t) => phases.push(t.phase));

    // 零层处于 busy（探索生成中），仍允许发起基地 NPC 互动
    const res = await npcChat.send({
        survivorId: 's_lin',
        survivorName: '林晚',
        playerText: '今晚我带队出去，营地交给你了。',
        survivorProfile: { name: '林晚', roleTitle: '急救医护', favor: 25 },
    });

    assert.equal(res.ok, true);
    assert.equal(recalls.length, 1);
    assert.deepEqual(recalls[0].participants, ['林晚']);
    assert.equal(callLog.length, 1);
    assert.equal(callLog[0].options.presetName, 'Minimax-直连');
    assert.ok(res.reply.includes('火堆还算暖和'));
    assert.equal(res.favorTags.length, 1);
    assert.deepEqual(phases, ['generating', 'ready-unread']);
    assert.equal(npcChat.getThread('s_lin').unreadCount, 1);

    npcChat.markRead('s_lin');
    assert.equal(npcChat.getThread('s_lin').phase, 'read');
    assert.equal(npcChat.getThread('s_lin').unreadCount, 0);
});
