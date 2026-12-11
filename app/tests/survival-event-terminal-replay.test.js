import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { applyBodyEventResolveTags, applyEventIgnoreOp, applyEventResolveOp, settleExpiredSpecialEvents } from '../src/survival/camp-events.js';
import { createReplayCheckpointCache, parseBodySurvivalTags, replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';

const eventId = 'ev_terminal';
const resolveOp = { v: 1, op: 'event-resolve', eventId, choiceId: 'settle' };
const ignoreOp = { v: 1, op: 'event-ignore', eventId };
const conclusion = `[surv:event-resolve|${eventId}|正文已处理]`;

function config() {
    const result = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(result.ok, true);
    return result.value;
}

function turn(ordinal, ops = [], body = '') {
    const block = formatTurnBlock({ batchId: `batch_${ordinal}`, ops, brief: '' });
    assert.equal(block.ok, true);
    return { turnId: `t${ordinal}`, parentTurnId: ordinal > 1 ? `t${ordinal - 1}` : null,
        ordinal, input: block.block, body };
}

function initial(terminalOps = []) {
    return turn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'terminal',
            protagonist: { name: '林野', occupation: '工兵' } },
        { v: 1, op: 'event-spawn', eventId, kind: 'npc_visit', npcId: 'm1', title: '水箱检查',
            badgeLabel: '检查水箱', summary: '检查接口。', day: 1, expiresDay: 30,
            choices: [{ id: 'settle', label: '修补', cost: { scrap: 1 }, outcomeText: '完成修补。',
                effects: { resources: { water: 2 }, morale: 3, favorDelta: 4, allMemberFavorDelta: 1 } }] },
        ...terminalOps,
    ]);
}

function economic(state) {
    return { camp: state.camp, survivors: state.survivors, threat: state.threat,
        pendingBriefLines: state.pendingBriefLines, chronicles: state.chronicles, events: state.events };
}

for (const status of ['ignored', 'resolved', 'expired', 'auto-resolved']) {
    test(`FX4-E1: ${status} rejects body conclusion and both terminal ops before any settlement`, () => {
        const cfg = config();
        const state = replayJournal([initial()], cfg);
        state.events.byId[eventId].status = status;
        state.events.byId[eventId].resolution = '先到的结果';
        const before = structuredClone(economic(state));
        const outcome = applyBodyEventResolveTags(state, parseBodySurvivalTags(conclusion));
        assert.deepEqual(outcome.resolved, []);
        assert.equal(outcome.diagnostics[0].code, 'event-not-active');
        assert.match(outcome.diagnostics[0].message, new RegExp(status));
        assert.equal(applyEventResolveOp(state, cfg, resolveOp).alreadyHandled, true);
        assert.equal(applyEventIgnoreOp(state, cfg, ignoreOp).alreadyHandled, true);
        assert.deepEqual(economic(state), before, 'no costs, rewards, relationship changes or settlement chronicle');
    });
}

test('FX5: triggered accepts body conclusion or event-resolve once', () => {
    const cfg = config();
    const entries = [initial([{ v: 1, op: 'event-trigger', eventId }])];
    const before = replayJournal(entries, cfg);
    assert.equal(before.events.byId[eventId].status, 'triggered');
    const bodySettled = replayJournal([...entries, turn(2, [], conclusion)], cfg);
    assert.equal(bodySettled.events.byId[eventId].status, 'resolved');
    assert.equal(bodySettled.events.byId[eventId].resolution, '正文已处理');
    assert.deepEqual(bodySettled.camp, before.camp, 'body conclusion does not apply choice rewards');
    const bodySnapshot = structuredClone(economic(bodySettled));
    assert.equal(applyEventResolveOp(bodySettled, cfg, resolveOp).alreadyHandled, true);
    assert.deepEqual(economic(bodySettled), bodySnapshot);

    const opSettled = replayJournal([...entries, turn(2, [resolveOp])], cfg);
    assert.equal(opSettled.events.byId[eventId].status, 'resolved');
    assert.equal(opSettled.events.byId[eventId].chosenId, 'settle');
    assert.equal(opSettled.camp.resources.scrap, before.camp.resources.scrap - 1);
    assert.equal(opSettled.camp.resources.water, before.camp.resources.water + 2);
    assert.equal(opSettled.camp.morale, before.camp.morale + 3);
    assert.equal(opSettled.survivors.byId.m1.dims.好感, before.survivors.byId.m1.dims.好感 + 5);
    const opSnapshot = structuredClone(economic(opSettled));
    assert.equal(applyEventResolveOp(opSettled, cfg, resolveOp).alreadyHandled, true);
    assert.deepEqual(economic(opSettled), opSnapshot, 'duplicate op cannot apply costs or rewards twice');

    const bothSettled = replayJournal([...entries, turn(2, [resolveOp], conclusion)], cfg);
    assert.deepEqual(economic(bothSettled), opSnapshot, 'input op and body conclusion in the same turn settle only once');
    assert.equal(bothSettled.diagnostics.filter((d) => d.code === 'event-not-active' && d.eventId === eventId).length, 1);
});

test('FX5: triggered conclusion rejects duplicate body tag with replay diagnostics', () => {
    const cfg = config();
    const entries = [initial([{ v: 1, op: 'event-trigger', eventId }])];
    const once = replayJournal([...entries, turn(2, [], conclusion)], cfg);
    const repeated = replayJournal([...entries, turn(2, [], conclusion + conclusion)], cfg);
    assert.equal(repeated.events.byId[eventId].status, 'resolved');
    assert.deepEqual(economic(repeated), economic(once));
    const diagnostics = repeated.diagnostics.filter((d) => d.code === 'event-not-active');
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].eventId, eventId);
    assert.equal(diagnostics[0].turnId, 't2');
    assert.equal(diagnostics[0].ordinal, 2);
    assert.equal(diagnostics[0].tag, conclusion);
    assert.match(diagnostics[0].message, /resolved/);
});

test('FX5: triggered ignores neither explicitly nor on expiry, matching pre-FX4 behavior', () => {
    const cfg = config();
    const state = replayJournal([initial([{ v: 1, op: 'event-trigger', eventId }])], cfg);
    assert.equal(state.events.byId[eventId].status, 'triggered');
    const before = structuredClone(economic(state));
    assert.equal(applyEventIgnoreOp(state, cfg, ignoreOp).alreadyHandled, true);
    assert.deepEqual(economic(state), before, 'ignore cannot apply consequences or autonomy');
    assert.deepEqual(settleExpiredSpecialEvents(state, cfg, { currentDay: 31 }), []);
    assert.deepEqual(economic(state), before, 'expiry cannot apply consequences or autonomy');
});

test('FX4-E1: ignored journal event preserves terminal, rewards and diagnostics on late conclusion', () => {
    const cfg = config();
    const entries = [initial([ignoreOp])];
    const before = replayJournal(entries, cfg);
    const after = replayJournal([...entries, turn(2, [], conclusion)], cfg);
    assert.equal(after.events.byId[eventId].status, 'ignored');
    assert.deepEqual(economic(after), economic(before));
    const diagnostic = after.diagnostics.find((d) => d.code === 'event-not-active');
    assert.equal(diagnostic.eventId, eventId);
    assert.equal(diagnostic.turnId, 't2');
    assert.equal(diagnostic.ordinal, 2);
    assert.equal(diagnostic.tag, conclusion);
});

test('FX4-E1: resolved journal event and duplicate tags preserve original settlement exactly once', () => {
    const cfg = config();
    const entries = [initial([resolveOp])];
    const before = replayJournal(entries, cfg);
    const after = replayJournal([...entries, turn(2, [], conclusion + conclusion)], cfg);
    assert.equal(before.events.byId[eventId].chosenId, 'settle');
    assert.deepEqual(economic(after), economic(before));
    assert.equal(after.diagnostics.filter((d) => d.code === 'event-not-active').length, 2);
});

test('FX4-E1: active conclusion accepts once; independent body rewards still settle normally', () => {
    const cfg = config();
    const before = replayJournal([initial()], cfg);
    const after = replayJournal([initial(), turn(2, [],
        `[surv:res|water|+2|修补][surv:morale|+3|修补][surv:favor|m1|+4|修补]${conclusion}${conclusion}`)], cfg);
    assert.equal(after.events.byId[eventId].status, 'resolved');
    assert.equal(after.events.byId[eventId].resolution, '正文已处理');
    assert.equal(after.camp.resources.water, before.camp.resources.water + 2);
    assert.equal(after.camp.morale, before.camp.morale + 3);
    assert.equal(after.survivors.byId.m1.dims.好感, before.survivors.byId.m1.dims.好感 + 4);
    assert.equal(after.chronicles.filter((c) => c.id === 'chr_turn_t2').length, 1);
    assert.equal(after.diagnostics.filter((d) => d.code === 'event-not-active').length, 1);
});

test('FX4-E1: checkpoint-assisted live replay equals fresh full replay for both terminal orders', () => {
    for (const first of [ignoreOp, resolveOp]) {
        const cfg = config();
        cfg.scenarios.shelter.startingDay = 10;
        const cache = createReplayCheckpointCache();
        const entries = [initial([first])];
        replayJournal(entries, cfg, { checkpointCache: cache });
        entries.push(turn(2, [], conclusion));
        const live = replayJournal(entries, cfg, { checkpointCache: cache });
        const fresh = replayJournal(entries, cfg);
        assert.equal(live._replayedFromCheckpointDay, 10, 'live path must actually hit checkpoint');
        delete live._replayedFromCheckpointDay;
        assert.deepEqual(live, fresh);
    }
});

test('FX4-E1: journal conclusion precedes pending ignore regardless of prior draft preview', () => {
    const cfg = config();
    const entries = [initial()];
    const prior = replayWithPendingDrafts(entries, [ignoreOp], cfg);
    assert.equal(prior.authoritative.events.byId[eventId].status, 'active');
    assert.equal(prior.preview.events.byId[eventId].status, 'ignored');
    entries.push(turn(2, [], conclusion));
    const live = replayWithPendingDrafts(entries, [ignoreOp], cfg);
    const fresh = replayWithPendingDrafts(structuredClone(entries), [ignoreOp], cfg);
    assert.deepEqual(live, fresh);
    assert.equal(live.authoritative.events.byId[eventId].status, 'resolved');
    assert.equal(live.preview.events.byId[eventId].status, 'resolved');
    assert.deepEqual(economic(live.preview), economic(live.authoritative));
    assert.equal(live.pendingRejected.length, 0, 'terminal op retains existing idempotent acceptance');
    const committed = replayJournal([...entries, turn(3, [ignoreOp])], cfg);
    assert.deepEqual(economic(committed), economic(live.preview));
});

test('FX4-E1: historical independent rewards survive ignored-to-resolved correction without rollback', () => {
    const cfg = config();
    const first = initial([ignoreOp]);
    const rewards = '[surv:res|water|+2|旧档已记录收益][surv:morale|+3|旧档收益][surv:favor|m1|+4|旧档收益]';
    const baseline = replayJournal([first, turn(2, [], rewards)], cfg);
    const corrected = replayJournal([first, turn(2, [], rewards + conclusion)], cfg);
    assert.equal(corrected.events.byId[eventId].status, 'ignored');
    assert.deepEqual(economic(corrected), economic(baseline), 'rejecting conclusion does not revoke independent persisted rewards');
});
