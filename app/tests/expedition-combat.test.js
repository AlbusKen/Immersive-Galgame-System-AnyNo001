import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createCombatOutbox } from '../src/survival/combat-outbox.js';
import { createCombatChatRecord } from '../src/survival/combat-outbox-adapter.js';
import { computeExpeditionCombatId, planExpedition } from '../src/survival/expedition-planner.js';
import { normalizeProfile } from '../src/combat/schema.js';
import { enemyById, materializeEnemy } from '../src/combat/enemies/index.js';
import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';

test('觉醒仅在首领战和营地大袭击装填，普通与精英远征不初始化也不可操作', () => {
    for (const [kind, tier, enabled] of [
        ['expedition', 'normal', false], ['expedition', 'elite', false],
        ['expedition', 'boss', true], ['raid', 'normal', true],
    ]) {
        const combatId = `awaken_${kind}_${tier}`;
        const session = createSurvivalCombatSession({ kind, combatId, enemyList: [{ name: '荒野猎手', tier }] });
        try {
            assert.ok(session.start().ok);
            const { record: { setup }, battle, legal } = session.state();
            assert.equal(Object.hasOwn(setup, 'awaken'), enabled, combatId);
            assert.equal(legal.some(a => a.type === 'awaken'), enabled, combatId);
            if (enabled) {
                assert.equal(battle.awaken.type, setup.awaken.type);
                assert.ok(session.act({ type: 'awaken' }).ok);
                assert.equal(session.state().battle.awaken.used, true);
            } else {
                assert.equal(setup.awaken, undefined);
                assert.equal(battle.awaken, undefined);
            }
        } finally { session.dispose(); }
    }
});

test('生存普通、精英、首领：正式模板、固有被动、词缀、行动脚本及阶段均由实战引擎执行', () => {
    for (const [tier, threat, count] of [['normal', 14, 0], ['elite', 25, 1], ['boss', 40, 2]]) {
        const session = createSurvivalCombatSession({ combatId: 'test0', enemyList: [{ name: '荒野猎手', tier, threat }] });
        assert.ok(session.start().ok);
        const { lobby, record } = session.state();
        const foe = record.setup.units.find(u => u.side === 'enemy');
        assert.deepEqual(lobby.templated, [foe.name]);
        assert.deepEqual(lobby.enemies.get(foe.name).template, foe.template);
        assert.equal(foe.name, '荒野猎手');
        const entry = enemyById(foe.template.enemyId);
        assert.ok(entry.status === 'release' && !entry.excluded && !entry.encounterOnly && entry.tier === tier);
        const profile = materializeEnemy(entry, 'original');
        assert.deepEqual(foe.skills, profile.skills);
        assert.deepEqual(foe.script, profile.script);
        assert.deepEqual(foe.passives.filter(p => p.source !== 'affix'), profile.passives);
        const affixes = foe.passives.filter(p => p.source === 'affix');
        assert.equal(affixes.length, count);
        for (let i = 0; i < 3; i++) assert.ok(session.act({ type: 'end-turn' }).ok);
        const { events, battle } = session.state();
        const acted = events.filter(e => e.unitId === foe.id);
        assert.ok(battle.units.hero.hp > 0 && battle.units.hero.hp < battle.units.hero.maxHp);
        assert.ok(battle.scripts[foe.id].opened);
        assert.ok(acted.filter(e => e.type === 'skill' && profile.skills.some(s => s.id === e.skillId)).length >= 3);
        const triggered = passive => acted.some(e => e.type === 'passive' && e.passiveId === passive.id);
        assert.ok(profile.passives.some(triggered));
        if (tier === 'elite') assert.ok(battle.units[foe.id].block > 0);
        if (count) {
            assert.ok(affixes.some(triggered));
            assert.ok(foe.phases.length);
            assert.ok(session.autoPlay().ok);
            assert.ok(session.state().events.some(e => e.unitId === foe.id && e.type === 'phase'));
        }
        session.dispose();
    }
});

test('静默戒严与避锋叠加削减两名来敌，至少保留一名', () => {
    const remaining = (n, enemyCountDelta) => buildSurvivalCombatSetup({
        kind: 'raid', enemyList: Array.from({ length: n }, () => ({ name: '尸群', tier: 'normal', threat: 24 })),
        tacticalPackage: { mode: 'advantage', enemyCountDelta },
    }).setup.units.filter(u => u.side === 'enemy').length;
    assert.deepEqual([remaining(3, 0), remaining(3, -1), remaining(3, -2), remaining(2, -2)], [3, 2, 1, 1]);
});

test('同场同名模板去重、同种子复现、难度映射与轻松档精英词缀保底', () => {
    const squad = (seedKey, tier, difficulty) => buildSurvivalCombatSetup({
        seedKey, difficulty, enemyList: Array.from({ length: 3 }, () => ({ name: '腐狼群', tier, threat: 24 })),
    }).setup.units.filter(u => u.side === 'enemy');
    const group = squad('a', 'normal', 'standard');
    assert.deepEqual(group, squad('a', 'normal', 'normal'));
    assert.ok(group.every(f => f.name === '灰皮腐狼王' && f.art));
    assert.equal(new Set(group.map(f => f.template.enemyId)).size, 3);
    assert.notDeepEqual(group.map(f => f.template), squad('b', 'normal', 'standard').map(f => f.template));
    assert.deepEqual(squad('a', 'elite', 'relaxed'), squad('a', 'elite', 'easy'));
    assert.ok(squad('a', 'elite', 'relaxed').every(f => f.passives.some(p => p.source === 'affix')));
    assert.ok(squad('a', 'normal', 'hard')[0].damageScale > group[0].damageScale);
});

test('战报完整保留队伍残血，下一场不重扣旧伤；旧日志仍可用，拒绝非法生命值', async () => {
    let report;
    const config = { combatId: 'spire_vitals', protagonist: { id: 'lead', hp: 84 }, allies: [{ id: 'm1', name: '同伴', hp: 30 }],
        onCommitReport: op => { report = op; return { ok: true }; } };
    const session = createSurvivalCombatSession(config);
    assert.ok(session.start().ok);
    assert.ok(session.act({ type: 'end-turn' }).ok);
    assert.ok(session.act({ type: 'escape' }).ok);
    const { units } = session.state().battle;
    assert.ok((await session.finish()).ok);
    assert.ok(validateOp(report).ok);
    const { partyVitals, ...legacy } = report;
    assert.ok(validateOp(legacy).ok);
    assert.deepEqual(partyVitals, [units.hero, units.surv_m1].map(({ hp, maxHp }, i) => ({ survivorId: ['lead', 'm1'][i], hp, maxHp })));
    for (const row of [{ hp: -1 }, { hp: 1.5 }, { hp: 1000 }, { maxHp: 0 }, { survivorId: '' }]) {
        assert.equal(validateOp({ ...report, partyVitals: [{ ...partyVitals[0], ...row }] }).field, 'partyVitals');
    }
    const next = buildSurvivalCombatSetup({ ...config, combatId: 'spire_next',
        protagonist: { ...config.protagonist, ...partyVitals[0] }, allies: [{ ...config.allies[0], ...partyVitals[1], wounds: ['轻伤'] }],
    });
    assert.deepEqual(Object.values(next.lobby.vitals).map(v => v.hp), partyVitals.map(v => v.hp));
    session.dispose();
});

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(ordinal, turnId, parentTurnId, ops, body = '风沙漫卷荒原。') {
    const block = ops && ops.length ? formatTurnBlock({ ops, batchId: `b_${turnId}` }).block : '';
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: block ? `行动\n${block}` : '行动',
        body,
    };
}

test('临时代理只随合法亲征就任，拒绝随行、在途、看管与非成员；最后一支亲征归营自动卸任', () => {
    const cfg = getConfig();
    cfg.starterMembers = [{ id: 'guard', name: '柯林' }, { id: 'medic', name: '林晚' }];
    const input = [makeTurn(1, 't1', null, [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'out' }])];
    const depart = { v: 1, op: 'expedition-depart', expId: 'road', destId: cfg.destinations[0].id, leader: 'lead', squad: [] };
    const led = { ...depart, deputyId: 'guard' };
    const home = expId => ({ v: 1, op: 'expedition-return', expId });
    const delegated = { ...depart, expId: 'side', leader: 'medic', squad: ['medic'] };
    assert.ok(validateOp({ ...depart, deputyId: null }).ok);
    assert.ok(!validateOp({ ...depart, deputyId: 1 }).ok);
    assert.ok(!validateOp({ ...delegated, deputyId: 'guard' }).ok);
    const rejected = [
        [{ ...led, squad: ['guard'] }], [{ ...led, deputyId: 'lead' }], [{ ...led, deputyId: 'missing' }],
        [{ v: 1, op: 'camp-intrigue-action', action: 'detain', targetId: 'guard' }, led],
        [delegated, { ...led, deputyId: 'medic' }],
    ];
    for (const ops of rejected) {
        const { preview, pendingRejected } = replayWithPendingDrafts(input, ops, cfg);
        assert.equal(pendingRejected.length, 1);
        assert.equal(preview.camp.intrigue.deputyId, null);
        assert.equal(preview.expeditions.byId.road, undefined);
    }
    function check(ops, expected) {
        const { preview, pendingRejected } = replayWithPendingDrafts(input, ops, cfg);
        const persisted = replayJournal([...input, makeTurn(2, 't2', 't1', ops)], cfg);
        assert.deepEqual(pendingRejected, []);
        assert.deepEqual(persisted.rejectedOps, []);
        assert.equal(preview.camp.intrigue.deputyId, expected);
        assert.equal(persisted.camp.intrigue.deputyId, expected);
    }
    check([led], 'guard');
    check([led, delegated, home('side')], 'guard');
    check([led, { ...depart, expId: 'road2' }, home('road')], 'guard');
    check([led, home('road')], null);
    check([led, { ...home('road'), outcome: 'retreated' }], null);
    check([led, { ...depart, expId: 'road2' }, home('road'), home('road2')], null);
    check([{ v: 1, op: 'camp-deputy', survivorId: 'guard' }, { ...depart, deputyId: null }], null);
});

test('expedition-planner: planExpedition is deterministic across seeds and computes stable combatId', () => {
    const cfg = getConfig();
    const dest = cfg.destinations.find((d) => d.danger >= 2) || cfg.destinations[0];

    const p1 = planExpedition(dest, ['lead', 's_lin'], { day: 1, slotIndex: 1 }, 't-5|exp_01');
    const p2 = planExpedition(dest, ['lead', 's_lin'], { day: 1, slotIndex: 1 }, 't-5|exp_01');
    assert.equal(p1.ok, true);
    assert.deepEqual(p1, p2, 'identical seed must yield identical node plan');

    const pDiff = planExpedition(dest, ['lead', 's_lin'], { day: 1, slotIndex: 1 }, 't-5|exp_02');
    assert.notDeepEqual(p1.nodes, pDiff.nodes);

    // 验证 enemy 节点的 combatId 等于 hash(turnId|expId|index)
    for (const node of p1.nodes) {
        if (node.kind === 'enemy') {
            assert.equal(node.combatId, computeExpeditionCombatId('t-5', 'exp_01', node.index));
        }
    }
});

test('combat-outbox: persists state across reload, resends report idempotently, and cleans up after lineage ack', async () => {
    // 使用持久化共享内存对象模拟 IndexedDB 重启恢复（同时测试 combat-chat-record 适配器）
    const draftsStore = createDraftsStore({ indexedDB: null });
    const scope = { sessionId: 'sess-cbt', branchId: 'main', headTurnId: 't-2' };
    const outbox = createCombatOutbox({ indexedDB: null, draftsStore });
    const chatRecord = createCombatChatRecord({}, { outbox });

    // 1. 写入进行中战斗状态（不碰物理楼层）
    const wr = await chatRecord.write({ turnId: 't-2', combatId: 'surv_cbt_001' }, 'igsCombat', {
        combatId: 'surv_cbt_001',
        round: 3,
        hp: 42,
    });
    assert.equal(wr.ok, true);
    const rd = chatRecord.read({ turnId: 't-2', combatId: 'surv_cbt_001' }, 'igsCombat');
    assert.equal(rd.ok, true);
    assert.equal(rd.value.round, 3);

    // 2. 战报入队并重复发送（幂等：draftsStore 内不得重复产生同 reportId）
    const e1 = await outbox.enqueueCombatReport({
        combatId: 'surv_cbt_001',
        reportId: 'rep_001',
        outcome: 'victory',
        wounds: [{ survivorId: 's_lin', label: '臂部划伤', dead: false }],
        scope,
    });
    assert.equal(e1.ok, true);
    assert.equal(e1.deliveredToDrafts, true);

    const resent = await outbox.resendPendingReports(scope);
    assert.equal(resent.ok, true);
    assert.equal(resent.count, 1);
    assert.equal(resent.results[0].skippedDuplicate, true);

    const draftAfter = await draftsStore.load(scope);
    assert.equal(draftAfter.draft.items.length, 1, 'resend must remain idempotent in draftsStore');

    // 3. 模拟新回合血统已发布该 combat-report -> 发件箱自动清理该战报与对应进行中战斗状态
    const publishedTurn = makeTurn(3, 't-3', 't-2', [e1.op], '战斗胜利收尾。');
    const ack = await outbox.acknowledgePublishedReports([publishedTurn]);
    assert.equal(ack.ok, true);
    assert.deepEqual(ack.cleaned, ['rep_001']);
    assert.equal(ack.remaining, 0);
    assert.equal(chatRecord.read({ turnId: 't-2', combatId: 'surv_cbt_001' }, 'igsCombat').value, null);
});

test('end-to-end expedition -> enemy encounter (ally skill-character) -> combat-report wounds/loot -> next brief + delegated squad auto-settle', () => {
    const cfg = getConfig();
    const sessionId = 'sess-e2e';
    // 找一个确定会在节点 0 出现 enemy 的种子（利用高危目的地）
    const highDangerDest = cfg.destinations.find((d) => d.danger >= 2) || cfg.destinations[0];
    let enemyExpId = 'exp_e2e_0';
    let enemyNode = null;
    for (let i = 0; i < 40; i += 1) {
        const candidateId = `exp_e2e_${i}`;
        const p = planExpedition(highDangerDest, ['lead', 's_lin'], { day: 1, slotIndex: 0 }, `${sessionId}|${candidateId}`, cfg.spriteKit.id);
        if (p.nodes[0]?.kind === 'enemy') {
            enemyExpId = candidateId;
            enemyNode = p.nodes[0];
            break;
        }
    }
    assert.ok(enemyNode, 'should find a deterministic seed with enemy at node 0');

    // 固定开局种子使第 4 回合的招募口才检定成功，不绕过实际招募规则。
    const t1 = makeTurn(1, 't-1', null, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'e2e-exp-1' },
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { v: 1, op: 'clock', advance: 4, reason: '建成帐篷' },
        { v: 1, op: 'survivor-meet', survivorId: 's_lin', name: '林晚', recipe: { kitId: 'wasteland-v1', picks: { base: 'medic' } } },
    ], '[surv:favor|林晚|+8|初见信任]');

    const t1b = makeTurn(2, 't-1b', 't-1', [{ v: 1, op: 'clock', advance: 4, reason: '增进好感' }], '[surv:favor|林晚|+8|协助处理伤员]');
    const t1c = makeTurn(3, 't-1c', 't-1b', [{ v: 1, op: 'clock', advance: 4, reason: '再次增进' }], '[surv:favor|林晚|+8|守望相助]');
    const t1d = makeTurn(4, 't-1d', 't-1c', [{ v: 1, op: 'recruit', survivorId: 's_lin' }], '林晚入队。');

    // 第 5 回合：回放按 sessionId|expId 规划，主角带林晚出发，进入 enemy 节点。
    const t2 = makeTurn(5, 't-2', 't-1d', [
        { v: 1, op: 'expedition-depart', expId: enemyExpId, leader: 'lead', squad: ['lead', 's_lin'], destId: highDangerDest.id },
    ], '深入废墟探索。');

    const sBeforeCombat = replayJournal([t1, t1b, t1c, t1d, t2], cfg, { sessionId });
    assert.deepEqual(sBeforeCombat.rejectedOps, []);
    assert.equal(sBeforeCombat.survivors.byId.s_lin.status, 'member');
    const activeExp = sBeforeCombat.expeditions.byId[enemyExpId];
    assert.equal(activeExp.status, 'active');
    assert.ok(activeExp.pendingEncounter, 'enemy node must create pendingEncounter');
    assert.equal(activeExp.pendingEncounter.combatId, enemyNode.combatId);
    assert.equal(activeExp.pendingEncounter.allies.length, 1, 'member s_lin must join as ally skill-character');
    assert.equal(normalizeProfile(activeExp.pendingEncounter.allies[0]).ok, true);

    // 第 6 回合：提交本地战斗战报（胜利 + 林晚负伤）-> 回写伤势、推进探索节点、写入下一回合 brief
    const t3 = makeTurn(6, 't-3', 't-2', [
        {
            v: 1,
            op: 'combat-report',
            combatId: enemyNode.combatId,
            reportId: 'rep_e2e_1',
            outcome: 'victory',
            wounds: [{ survivorId: 's_lin', label: '肩部弹片伤', dead: false }],
        },
    ], '击退敌袭后包扎伤口。');

    const sAfterCombat = replayJournal([t1, t1b, t1c, t1d, t2, t3], cfg, { sessionId });
    assert.equal(sAfterCombat.survivors.byId.s_lin.wounds.length, 1);
    assert.equal(sAfterCombat.survivors.byId.s_lin.wounds[0].label, '肩部弹片伤');
    assert.equal(sAfterCombat.expeditions.byId[enemyExpId].nodes[0].resolved, true);
    assert.equal(sAfterCombat.expeditions.byId[enemyExpId].currentNodeIndex, 1);
    assert.ok(sAfterCombat.brief.includes('击败') || sAfterCombat.pendingBriefLines.some((l) => l.includes('rep_e2e_1')));

    // 小队代行：派出非主角小队，推进至 eta 后自动按战力分 × 危险度确定性结算，并把归队报告写入 brief
    const t4 = makeTurn(7, 't-4', 't-3', [
        { v: 1, op: 'expedition-depart', expId: 'exp_del_1', leader: 'm2', squad: ['m2'], destId: cfg.destinations[0].id },
        { v: 1, op: 'clock', advance: Math.min(4, Math.max(2, cfg.destinations[0].travelSlots)), reason: '等待外派小队归来' },
    ], '营地等待小队消息。');
    const sDelA = replayJournal([t1, t1b, t1c, t1d, t2, t3, t4], cfg, { sessionId });
    const sDelB = replayJournal([t1, t1b, t1c, t1d, t2, t3, t4], cfg, { sessionId });
    assert.equal(sDelA.expeditions.byId.exp_del_1.status, 'returned');
    assert.ok(sDelA.expeditions.byId.exp_del_1.summary.includes('外派小队'));
    assert.deepEqual(sDelA.expeditions.byId.exp_del_1, sDelB.expeditions.byId.exp_del_1, 'delegated settle must be deterministic');
});
