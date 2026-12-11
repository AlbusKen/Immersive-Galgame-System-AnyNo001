import test from 'node:test';
import assert from 'node:assert/strict';
import { createImmersiveSegmentRunner, SEGMENT_RUNNER_STORAGE_PREFIX } from '../src/survival/immersive-segment-runner.js';

const scope = 'upgrade|main';
const oldKey = `igs_surv_immersive_event_runner_v1:${scope}`;
const newKey = SEGMENT_RUNNER_STORAGE_PREFIX + scope;
function fixture(event = null, readyByEventId = {}) { return JSON.stringify({ v: 2, event, readyByEventId }); }
function memory(raw, next = null) {
    const map = new Map([[oldKey, raw]]);
    if (next !== null) map.set(newKey, next);
    return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) };
}
function runner(storage, options = {}) {
    return createImmersiveSegmentRunner({ storage, sessionId: 'upgrade', branchId: 'main', ...options });
}

test('FX1-B2: staged opening-ready migrates body and choices; readback precedes source marker; opens without regeneration', async () => {
    const old = { eventId: 'imev_gate', linkedEventId: 'gate', phase: 'opening-ready', staged: true, stageOnly: true,
        openingInput: '前往门口', openingBody: '旧版正文。[surv:event-choices|门口|门口|查看::观察::安全::士气+1]',
        expectedSessionId: 'upgrade', expectedBranchId: 'main', title: '门口', badgeLabel: '门口',
        choices: [{ id: 'old_choice', label: '查看', presetOutcome: '安全', effects: { morale: 1 } }] };
    const raw = fixture(null, { gate: old });
    const storage = memory(raw);
    const operations = [];
    const get = storage.getItem;
    const set = storage.setItem;
    storage.getItem = (key) => { operations.push(`get:${key}`); return get(key); };
    storage.setItem = (key, value) => { operations.push(`set:${key}`); set(key, value); };
    let submits = 0;
    let commits = 0;
    const instance = runner(storage, {
        submitSegment: async () => { submits++; return { ok: true, body: '不该生成' }; },
        commitSegment: async (req) => {
            commits++;
            assert.equal(req.body, old.openingBody);
            assert.equal(req.expectedSessionId, 'upgrade');
            return { ok: true, turnId: 't2', ordinal: 2 };
        },
    });
    assert.equal(instance.load().ok, true);
    const rec = instance.getState('gate');
    assert.equal(rec.phase, 'segment-ready');
    assert.equal(rec.engaged, false);
    assert.equal(rec.segments[0].body, old.openingBody);
    assert.deepEqual(rec.meta.legacyRecord, old);
    assert.equal(rec.choices[0].type, 'settle');
    assert.deepEqual(rec.choices[0].effects, { morale: 1 });
    const writeIndex = operations.indexOf(`set:${newKey}`);
    const readback = operations.indexOf(`get:${newKey}`, writeIndex);
    assert.ok(readback > writeIndex);
    assert.ok(operations.indexOf(`set:${oldKey}`) > readback);
    assert.equal(JSON.parse(get(oldKey)).segmentRunnerMigration.storageKey, newKey);
    assert.equal(JSON.parse(get(newKey)).migration.sourceRaw, raw);
    assert.equal((await instance.openSegment('gate')).ok, true);
    assert.equal(commits, 1);
    assert.equal(submits, 0);
    assert.equal(instance.isProtagonistLocked(), true);
    assert.equal(runner(storage).getState('gate').phase, 'viewing');
});

test('FX1-B2: committed opening-ready and outcome-ready retain history references without cached body', () => {
    for (const phase of ['opening-ready', 'outcome-ready']) {
        const old = { eventId: 'old', linkedEventId: 'event', phase, openingTurnId: 't2', openingOrdinal: 2,
            openingBody: '', choices: [{ id: 'c1', label: '收尾', effects: { morale: 3 } }],
            outcomeTurnId: 't3', outcomeOrdinal: 3, outcomeNarrative: '已平息', settlementLines: [{ kind: 'morale', text: '士气 +3' }] };
        const instance = runner(memory(fixture(old)));
        const rec = instance.getState('event');
        assert.equal(rec.phase, 'viewing');
        assert.equal(rec.segments[0].ordinal, 2);
        assert.equal(rec.segments[0].turnId, 't2');
        assert.equal(rec.segments[0].committed, true);
        assert.equal(instance.isProtagonistLocked(), true);
        if (phase === 'outcome-ready') {
            assert.equal(rec.segments[1].ordinal, 3);
            assert.equal(rec.pendingResolution.summary, '已平息');
            assert.deepEqual(rec.meta.legacySettlementLines, old.settlementLines);
            assert.equal(instance.confirmResolution('event').ok, true);
        }
    }
});

test('FX1-B2: pregenerating, processing and error retain retry snapshots without auto-submit', async () => {
    for (const [phase, retryStage] of [['pregenerating', ''], ['processing', ''], ['error', 'outcome'], ['error', 'pregenerate']]) {
        const old = { eventId: 'old', linkedEventId: 'event', phase, retryStage, lastError: '旧错误',
            openingInput: '前往现场', openingOrdinal: phase === 'processing' || retryStage === 'outcome' ? 2 : null,
            chosenAction: { kind: 'custom', label: '检查阀门', text: '我拆阀检查' } };
        let submissions = 0;
        const instance = runner(memory(fixture(old)), {
            submitSegment: async (req) => { submissions++; return { ok: true, body: `恢复。[surv:event-resolve|${req.id}|已完成]` }; },
        });
        const rec = instance.getState('event');
        const outcome = phase === 'processing' || retryStage === 'outcome';
        assert.equal(rec.phase, 'failed');
        assert.equal(rec.engaged, outcome);
        assert.equal(rec.segmentIndex, outcome ? 2 : 1);
        assert.match(rec.lastError.message, /旧错误/);
        assert.deepEqual(rec.pendingAction, old.chosenAction);
        assert.equal(rec.retrySnapshot.playerText, outcome ? '我拆阀检查' : '前往现场');
        assert.equal(submissions, 0);
        assert.equal((await instance.retry('event')).ok, true);
        assert.equal(submissions, 1);
    }
});

test('FX1-B2: unknown phase and corrupt JSON retain source and expose explicit recovery', async () => {
    for (const raw of [fixture({ eventId: 'broken', phase: 'unknown-future', secret: { retained: true } }), '{broken-json']) {
        const storage = memory(raw);
        const instance = runner(storage, { submitSegment: async () => ({ ok: true, body: '显式恢复正文。' }) });
        assert.equal(instance.load().ok, true);
        const rec = instance.listActive()[0];
        assert.equal(rec.phase, 'failed');
        assert.equal(rec.lastError.code, 'legacy-state-requires-recovery');
        assert.equal(JSON.parse(storage.getItem(newKey)).migration.sourceRaw, raw);
        assert.ok(JSON.parse(storage.getItem(oldKey)).segmentRunnerMigration);
        assert.equal((await instance.retry(rec.id)).ok, true);
        assert.equal(instance.clearRecord(rec.id).ok, true);
        assert.equal(instance.isProtagonistLocked(), false);
        assert.ok(storage.getItem(oldKey), 'original data remains after recovery and clear');
    }
});

test('FX1-B2: new key wins coexistence without modifying legacy source', () => {
    const raw = fixture({ eventId: 'old', phase: 'processing' });
    const storage = memory(raw, JSON.stringify({ v: 1, records: {} }));
    const instance = runner(storage);
    assert.equal(instance.load().ok, true);
    assert.deepEqual(instance.listAll(), []);
    assert.equal(storage.getItem(oldKey), raw);
    assert.equal(instance.getSnapshot().migrationDiagnostic.code, 'legacy-and-new-storage-coexist');
});

test('FX1-B2: write, readback and source-marker failures preserve source and diagnose failure', () => {
    for (const mode of ['write', 'readback', 'marker']) {
        const raw = fixture({ eventId: 'event', phase: 'processing' });
        const storage = memory(raw);
        const get = storage.getItem;
        const set = storage.setItem;
        let newWritten = false;
        storage.setItem = (key, value) => {
            if ((mode === 'write' && key === newKey) || (mode === 'marker' && key === oldKey)) throw new Error('injected disk failure');
            set(key, value);
            if (key === newKey) newWritten = true;
        };
        storage.getItem = (key) => mode === 'readback' && key === newKey && newWritten ? null : get(key);
        const instance = runner(storage);
        const result = instance.load();
        assert.equal(result.ok, false);
        assert.equal(result.error.code, 'legacy-migration-failed');
        assert.match(result.error.message, /legacy-migration-failed/);
        assert.equal(get(oldKey), raw);
        storage.getItem = get;
        storage.setItem = set;
        assert.equal(instance.load().ok, true);
        assert.equal(instance.getState('event').phase, 'failed');
        assert.equal(instance.isProtagonistLocked(), true);
    }
});

test('FX1-B2: current overrides stale ready copy; terminal and empty envelopes stay unlocked; scope stays isolated', () => {
    const storage = memory(fixture({ eventId: 'old', linkedEventId: 'event', phase: 'processing',
        chosenAction: { kind: 'custom', text: '保留当前行动' } },
    { event: { eventId: 'old', linkedEventId: 'event', phase: 'opening-ready', staged: true, openingBody: '过时开篇' } }));
    const instance = runner(storage);
    assert.equal(instance.getState('event').phase, 'failed');
    assert.equal(instance.getState('event').pendingAction.text, '保留当前行动');
    instance.setScope('upgrade|other');
    assert.equal(instance.getState('event'), null);
    assert.equal(instance.isProtagonistLocked(), false);
    for (const phase of ['idle', 'completed']) {
        const terminal = runner(memory(fixture({ eventId: 'terminal', phase })));
        assert.equal(terminal.getState('terminal').phase, phase === 'completed' ? 'resolved' : 'idle');
        assert.equal(terminal.isProtagonistLocked(), false);
    }
    assert.deepEqual(runner(memory(fixture())).listAll(), []);
});

test('FX1-B2: legacy read failure cannot block authoritative new key', () => {
    const storage = memory('old data', JSON.stringify({ v: 1, records: {} }));
    const get = storage.getItem;
    storage.getItem = (key) => { if (key === oldKey) throw new Error('legacy unreadable'); return get(key); };
    const instance = runner(storage);
    assert.equal(instance.load().ok, true);
    assert.deepEqual(instance.listAll(), []);
    assert.equal(instance.getSnapshot().migrationDiagnostic.code, 'legacy-storage-read-failed');
});
