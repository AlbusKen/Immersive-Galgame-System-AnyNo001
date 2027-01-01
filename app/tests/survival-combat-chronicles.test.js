import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildUnsummarizedLedgerBlock } from '../src/survival/camp-chronicles.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '林野' } };
const depart = { v: 1, op: 'expedition-depart', expId: 'run', destId: config.destinations[0].id, leader: 'lead', squad: [] };
const report = (combatId, outcome = 'victory') => ({ v: 1, op: 'combat-report', combatId, reportId: `r_${combatId}`, outcome });
const preview = (ops, sessionId = 'spire') => {
    const view = replayWithPendingDrafts([], [start, ...ops], config, { sessionId });
    assert.deepEqual(view.pendingRejected, []);
    return view.preview;
};
function turn(ops, n = 1) {
    const block = formatTurnBlock({ ops, batchId: `b_combat_${n}` });
    assert.ok(block.ok, block.reason);
    return { turnId: `turn-${n}`, parentTurnId: n > 1 ? `turn-${n - 1}` : null, ordinal: n, input: block.block, body: '' };
}

test('亲征剧情战后紧急撤回：草稿与发布的程序记录一致，战果不被返营纪要取代', () => {
    const fight = { ...report('story_t_1'), partyVitals: [{ survivorId: 'lead', hp: 45, maxHp: 80 }],
        wounds: [{ survivorId: 'lead', label: '轻度负伤' }], spoils: { scrap: 3 }, used: [{ resource: 'medicine', amount: 1 }] };
    const ops = [depart, fight, { v: 1, op: 'expedition-return', expId: 'run', outcome: 'retreated' }];
    const draft = preview(ops);
    const block = buildUnsummarizedLedgerBlock(draft);
    assert.match(block, /战斗.*胜利.*林野.*轻度负伤.*废铁\+3.*药品[×-]1/);
    assert.match(block, /亲征纪要.*紧急撤回/);
    assert.match(buildUnsummarizedLedgerBlock(draft, { participantId: 'lead' }), /战斗.*胜利/);
    const published = turn([start, ...ops]);
    const replay = turns => replayJournal(turns, config, { sessionId: 'spire' });
    const state = replay([published]);
    assert.deepEqual(state.rejectedOps, []);
    assert.equal(buildUnsummarizedLedgerBlock(state), block);
    assert.deepEqual(replay([published]).chronicles, state.chronicles);
    const repeated = replay([published, turn([fight], 2)]);
    assert.deepEqual(repeated.chronicles, state.chronicles);
    assert.deepEqual(repeated.combatLedger.reports, state.combatLedger.reports);
    assert.deepEqual(repeated.camp.resources, state.camp.resources);
    assert.deepEqual(repeated.survivors.byId.lead.wounds, state.survivors.byId.lead.wounds);
});

test('普通遇敌胜利、撤离各有战果，战败沿用探索受挫纪要，不重复写', () => {
    const run = ops => preview([depart, ...ops], 'combat0');
    const { combatId, enemyName } = run([]).expeditions.byId.run.pendingEncounter;
    for (const [outcome, text] of [['victory', /胜利/], ['flee', /撤离/], ['defeat', /不敌/]]) {
        const state = run([report(combatId, outcome)]);
        assert.equal(state.chronicles.length, 1);
        const block = buildUnsummarizedLedgerBlock(state);
        assert.ok(block.includes(enemyName));
        assert.match(block, text);
    }
});

test('尖塔胜利后物资尚在行囊；倒地团灭按实际阵亡记录；无效战报不写', () => {
    const ops = [{ ...depart, spire: true }, { v: 1, op: 'spire-move', expId: 'run', nodeId: 'f1_0' }];
    const { combatId } = preview(ops).expeditions.byId.run.pendingEncounter;
    const won = preview([...ops, { ...report(combatId), spoils: { water: 100 },
        growth: [{ spireLoot: { slot: { kind: 'item', name: '绳索', weight: 0.5 } } }] }]);
    const carried = won.expeditions.byId.run.bagLoot.water;
    assert.ok(carried > 0 && carried < 100);
    assert.match(buildUnsummarizedLedgerBlock(won), /战斗.*胜利/);
    assert.ok(buildUnsummarizedLedgerBlock(won).includes(`净水+${carried}、绳索`));
    const lost = preview([...ops, { ...report(combatId, 'defeat'), wounds: [{ survivorId: 'lead', label: '重伤倒地', dead: false }] }]);
    assert.equal(lost.survivors.byId.lead.status, 'dead');
    assert.match(buildUnsummarizedLedgerBlock(lost), /战斗.*战败.*林野.*阵亡/);
    const stale = replayWithPendingDrafts([], [start, report(combatId)], config);
    assert.equal(stale.pendingRejected[0].reason, 'spire-combat-mismatch');
    assert.equal(stale.preview.chronicles.length, 0);
});

test('据点事件、平息危机、威胁撤离独立记录；同场重投不重扣', () => {
    const first = { ...report('event_t_1', 'defeat'), wounds: { lead: ['擦伤'] }, used: [{ itemId: 'ammo', amount: 2 }] };
    const state = preview([first, first, report('inc_1'), report('threat_t_abcd', 'flee')]);
    const block = buildUnsummarizedLedgerBlock(state);
    assert.match(block, /战斗.*战败.*林野.*擦伤.*弹药[×-]2/);
    assert.match(block, /战斗.*胜利/);
    assert.match(block, /战斗.*撤离/);
    assert.equal(state.chronicles.length, 3);
    assert.equal(state.survivors.byId.lead.wounds.length, 1);
});

test('亲自迎击袭营、威胁战后跟随 threat-resolve，沿用原有两条专属纪要', () => {
    const ops = Array.from({ length: 6 }, () => ({ v: 1, op: 'clock', advance: 4 }));
    const before = preview(ops);
    const [raid] = Object.values(before.raids.byId);
    const threatId = before.threat.active.id;
    const state = preview([...ops, { v: 1, op: 'raid-respond', mode: 'fight-in-person', raidId: raid.id },
        report(raid.combatId), report(`threat_${threatId}_abcd`), { v: 1, op: 'threat-resolve', threatId, mode: 'combat-victory' }]);
    const added = state.chronicles.slice(before.chronicles.length);
    assert.deepEqual(added.map(c => c.id), [`chr_raid_${raid.id}`, `chr_threat_${threatId}_d${state.clock.day}`]);
});
