import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';

const tick = () => new Promise(resolve => setImmediate(resolve));

test('亲征撤回后巡视：等待发布时正文增量不能触发连续自读，发布后解除行动锁', { timeout: 20000 }, async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const { window } = dom;
    const doc = window.document;
    const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
    config.starterMembers = [{ id: 'm1', name: '许棠' }];
    config.destinations[0].name = '废墟社区诊所';
    const ops = [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'patrol', protagonist: { name: '林野' } },
        ...[4, 4, 3].map(advance => ({ v: 1, op: 'clock', advance })),
        { v: 1, op: 'expedition-depart', leader: 'lead', squad: ['lead'], destId: config.destinations[0].id, expId: 'run' },
        { v: 1, op: 'expedition-return', expId: 'run', outcome: 'retreated' },
        { v: 1, op: 'event-spawn', eventId: 'night', day: 3, kind: 'urgent', badgeLabel: '夜谈', title: '夜谈',
            summary: '林野和许棠。', npcId: 'm1', npcName: '许棠', choices: [{ id: 'ask', label: '听', outcomeText: '感知判定失手。' }] },
    ];
    const turns = [{ ordinal: 1, turnId: 't1', parentTurnId: null, input: formatTurnBlock({ batchId: 'test-init', ops }).block,
        body: '[igs-scene:旧砖窑内院|深夜|风沙]\n灰烬散去。' }];
    const scope = { sessionId: 'patrol', branchId: 'main' };
    const listeners = new Set();
    const firstRead = Promise.withResolvers();
    const opened = Promise.withResolvers();
    let submitted, busyReads = 0;
    const body = '夜风吹过旧砖窑内院。'.repeat(600);
    window.SillyTavern = { getContext: () => ({ chatId: 'patrol', name1: '林野', chat: [] }) };
    window.AutoCardUpdaterAPI = {
        // 旧宿主只接受请求，不直接返回已发布的 turnId。
        async submitZeroLayerConcurrent(input) { submitted = input; return { ok: true }; },
        zeroLayer: {
            async getSnapshot() {
                const busy = submitted && turns.length === 1;
                if (busy) firstRead.resolve();
                return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 },
                    revision: turns.length, headTurnId: turns.at(-1).turnId, status: busy ? 'busy' : 'published',
                    currentBody: busy ? body.slice(0, ++busyReads) : turns.at(-1).body, snapshotToken: `s${turns.length}` } };
            },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        },
    };
    const api = bootstrapSurvivalIGS({ global: window, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoAttachExplorationPill: false });
    t.after(async () => { await api.shutdown(); window.close(); });
    api.openLatestAvailable = async mode => { opened.resolve(mode); return { ok: true }; };
    await api.replayCampWithDrafts();
    await tick();
    const { preview } = await api.openCampMain();
    assert.equal(preview.clock.day, 3);
    assert.equal(preview.expeditions.byId.run.outcome, 'retreated');
    assert.equal(preview.events.byId.night.status, 'active');
    doc.querySelector('[data-camp-action="interact-survivor"][data-survivor-id="lead"]').click();
    await tick();
    doc.querySelector('.igs-camp-op-stage [data-camp-action="sync-and-open-reader"]').click();
    await firstRead.promise;
    // 无外部通知，下一次事件循环前只应有首次确认，不能把自己的 read 当作新一次发布。
    await tick();
    assert.equal(busyReads, 1);
    assert.ok(doc.querySelector('[data-turn-pending]').textContent.includes(`林野正在巡视「${preview.camp.name}」`));
    doc.querySelector('.igs-hub-back[data-camp-action="switch-tab"][data-tab="build"]').click();
    doc.querySelector('[data-camp-walk-surface="1"]').click();
    assert.match(doc.querySelector('[data-camp-toast]').textContent, /待处理完毕后方可离开/);
    turns.push({ ordinal: 2, turnId: 't2', parentTurnId: 't1', input: submitted, body });
    for (const notify of listeners) notify({ kind: 'changed', ...scope, revision: 2 });
    assert.equal(await opened.promise, 'web');
    await tick();
    assert.equal(api.campPanel.getProtagonistBusyLock(preview), null);
    assert.equal(api.campPanel.getState().open, false);
});

test('巡视发布确认首次读取抛错，下一次轮询仍可确认新楼层', { timeout: 2000 }, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let submitted = false;
    let checks = 0;
    const snapshot = { ok: true, sessionId: 'patrol', branchId: 'main', headTurnId: 't1',
        status: 'published', turns: [{ turnId: 't1' }] };
    const composer = createTurnComposer({
        logicalSource: {
            async read() {
                if (!submitted) return snapshot;
                if (++checks === 1) throw new Error('快照读取中断');
                return { ...snapshot, headTurnId: 't2', turns: [...snapshot.turns, { turnId: 't2' }] };
            },
        },
        async submitZeroLayerInput() { submitted = true; return { ok: true }; },
        pollIntervalMs: 50,
    });
    const pending = composer.submitTurnQueued({ playerText: '巡视据点', concurrent: true });
    await tick();
    assert.equal(checks, 1);
    t.mock.timers.tick(50);
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(result.headTurnId, 't2');
    assert.equal(checks, 2);
});
