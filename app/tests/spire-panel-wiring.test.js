import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { computeExpeditionCarryState } from '../src/survival/spire-map-engine.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createSpirePanel, SPIRE_PANEL_STYLE_ID } from '../src/visual/survival/spire-panel.js';
import { extractPendingStoryCombat } from '../src/visual/survival/survival-igs-hud.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '林野' } };
const depart = { v: 1, op: 'expedition-depart', leader: 'lead', squad: ['lead'], destId: config.destinations[0].id, expId: 'run', spire: true, carriedSupplies: { water: 3 } };
const move = nodeId => ({ v: 1, op: 'spire-move', expId: 'run', nodeId });
const replay = ops => replayWithPendingDrafts([], ops, config, { sessionId: 'spire' }).preview;
const click = (doc, action) => doc.querySelector(`[data-spire-action="${action}"]`).click();
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(fn) {
    for (let n = 0; n < 100; n++) {
        if (await fn()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(`未完成：${fn}`);
}

test('星图、真实行囊、二击选路、急电、撤退和终局', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const doc = dom.window.document;
    const ops = [start, depart];
    let state = replay(ops), encounter, mode, exit;
    state.awayRaidWarning = { enemyName: '铁锈帮游骑', etaSlots: 2, defense: 14 };
    const panel = createSpirePanel({ global: dom.window, replayState: () => state,
        onMoveNode: data => { ops.push(move(data.nodeId)); state = replay(ops); },
        onOpenEncounter: (_, pending) => { encounter = pending; },
        onDiscardLoot: data => { ops.push({ v: 1, op: 'spire-discard', ...data }); state = replay(ops); },
        onExtract: data => { mode = data.mode; }, onLoadGame: () => { exit = 'load'; }, onNewGame: () => { exit = 'new'; },
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const root = doc.querySelector('#igs-survival-spire-panel');
    assert.match(doc.getElementById(SPIRE_PANEL_STYLE_ID).textContent, /@supports not selector\(::-webkit-scrollbar\)/);
    assert.match(root.textContent, /铁锈帮游骑 · 4 层后.*留守防线 14/);
    assert.doesNotMatch(root.querySelector('.alert').textContent, /时段|抵近/);
    assert.match(root.textContent, /负重\s*3 \/ /);
    Object.assign(state.survivors.byId.lead, { hp: 60, maxHp: 80, stamina: 73, injury: 25 });
    await panel.refresh();
    assert.equal(root.querySelector('.health').textContent, '60 / 80');
    assert.match(root.querySelector('.vitals').textContent, /轻伤.*体力73%/s);
    assert.deepEqual([...root.querySelectorAll('.vitals .track i')].map(el => el.style.width), ['75%', '73%']);
    assert.doesNotMatch(root.textContent, /满血|中继剧情|剧情已就绪|终点核心|防穿帮|预生成/);
    assert.equal(root.querySelectorAll('.landmark').length, 2);
    const node = id => root.querySelector(`[data-node-id="${id}"]`);
    assert.ok(parseFloat(node('f1_0').style.top) > parseFloat(node('f10_0').style.top));
    assert.match(root.querySelector('svg path').getAttribute('d'), /C/);
    assert.equal(node('f2_0').disabled, true);
    node('f1_1').click();
    assert.equal(ops.length, 2);
    assert.equal(node('f1_1').getAttribute('aria-pressed'), 'true');
    node('f1_1').click();
    await tick();
    assert.match(root.querySelector('.notice').textContent, /\+\d/);
    click(doc, 'discard');
    click(doc, 'confirm');
    await tick();
    assert.equal(ops.at(-1).op, 'spire-discard');
    click(doc, 'attempt');
    await tick();
    assert.equal(mode, 'attempt');
    state.expeditions.byId.run.pendingAmbush = { enemyName: '拦路者' };
    await panel.refresh();
    assert.match(root.textContent, /正面突围.*丢弃部分行囊脱身/);
    click(doc, 'decoy-drop');
    await tick();
    assert.equal(mode, 'decoy-drop');
    state = replay(ops);
    await panel.refresh();
    click(doc, 'advance');
    await tick();
    assert.equal(encounter.combatId, state.expeditions.byId.run.pendingEncounter.combatId);
    state = { gameOver: { gameOver: true, summary: '第三天，废墟，营长阵亡。' } };
    await panel.refresh();
    assert.match(root.textContent, /求生终结.*第三天/);
    click(doc, 'load');
    await tick();
    assert.equal(exit, 'load');
    await panel.open();
    click(doc, 'new');
    await tick();
    assert.equal(exit, 'new');
});

test('新旧正文遭遇均能解析，保留空友军列，战报去重', () => {
    const view = { snapshot: { currentBody: '[igs-combat:start|夜袭|狼*2||首领]', headTurnId: 'turn1' } };
    const enemy = extractPendingStoryCombat(view, depart);
    assert.equal(enemy.enemies.length, 2);
    assert.equal(enemy.enemyTier, 'boss');
    view.preview = { combatLedger: { reports: [{ combatId: enemy.combatId }] } };
    assert.equal(extractPendingStoryCombat(view, depart), null);
    view.snapshot.currentBody = '[igs-combat-start|突围|哨兵×3|精英]';
    assert.equal(extractPendingStoryCombat(view).enemies.length, 3);
    assert.equal(extractPendingStoryCombat(view).threat, 26);
});

function runtime(t, ops, survivalConfig = config) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const doc = dom.window.document;
    const turns = [{ turnId: 't1', ordinal: 1, parentTurnId: null, input: `开局\n${formatTurnBlock({ batchId: 'test-init', ops }).block}`, body: '灰烬散去。' }];
    const requests = [], encounters = [], outcomes = [], reader = [];
    const scope = { sessionId: 'spire', branchId: 'main' };
    let overlay;
    dom.window.AutoCardUpdaterAPI = {
        async submitZeroLayerConcurrent(input, opts) {
            requests.push({ input, opts });
            const extra = input.includes('打开铁柜') ? '[igs-fx:item|获得|铁牌|残缺|宝物|稀有][surv:companion|阿林|医生|短发]' : '';
            return { ...scope, ok: true, body: `门开了。${extra}[surv:event-choices|木屋|探险|settle::取走::检查::背上包裹。::废铁+2，物品:铜匙|advance::追问::问路::问路]` };
        },
        async commitZeroLayerPreparedTurn({ input, body }) {
            const ordinal = turns.length + 1;
            const turnId = `t${ordinal}`;
            turns.push({ turnId, parentTurnId: turns.at(-1).turnId, ordinal, input, body });
            return { ok: true, turnId, ordinal };
        },
        zeroLayer: {
            async getSnapshot() {
                return { ok: true, value: { protocolVersion: 1, ...scope, carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: turns.length,
                    headTurnId: turns.at(-1).turnId, currentBody: turns.at(-1).body, status: 'published', snapshotToken: `s${turns.length}` } };
            },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: dom.window, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig, autoAttachExplorationPill: false,
        survivalIgsHud: { setEventStageOverlay(value) { overlay = value; }, showOutcomeModal(value) { outcomes.push(value); }, async refresh() {} },
        survivalCombatHost: { open(e) { encounters.push(e); return { ok: true }; } },
    });
    api.openViewerFromMessage = async id => { reader.push(id); return { ok: true }; };
    t.after(async () => { await api.shutdown(); dom.window.close(); });
    return { api, doc, requests, encounters, outcomes, turns, reader, getOverlay: () => overlay };
}

test('亲征零请求；从营地重进并交接卡牌战斗', async t => {
    const { api, doc, requests, encounters } = runtime(t, [start]);
    await api.openExpeditionPanel();
    assert.match(doc.getElementById('igs-survival-expedition-panel').textContent, /带入负重/);
    doc.querySelector('[data-exp-action="depart-led"]').click();
    await until(() => api.spirePanel.isOpen() && doc.querySelector('.star'));
    const view = await api.replayCampWithDrafts();
    const op = view.pendingOps.find(o => o.op === 'expedition-depart');
    assert.equal(op.spire, true);
    assert.equal(op.carriedSupplies.water, 1);
    api.spirePanel.close();
    await api.openExpeditionPanel();
    click(doc, 'advance');
    await until(() => encounters.length);
    assert.match(encounters[0].combatId, /^spire_/);
    assert.equal(requests.length, 0);
});

test('爬塔开局难度经战斗宿主透传，同一首领按档位获得词缀与数值缩放', async t => {
    const sample = buildSampleSurvivalConfig();
    sample.difficulty.relaxed = { ...sample.difficulty.standard, id: 'relaxed', name: '轻松' };
    const survivalConfig = validateSurvivalConfig(sample).value;
    const foes = [];
    for (const difficulty of ['relaxed', 'standard', 'hard']) {
        const { api, doc, encounters } = runtime(t, [{ ...start, difficulty }, depart], survivalConfig);
        assert.ok((await api.openSpireMap()).ok);
        click(doc, 'advance');
        await until(() => encounters.length);
        assert.equal(encounters[0].difficulty, difficulty);
        const host = createSurvivalCombatHost({ global: doc.defaultView });
        try {
            const { session } = await host.open({ ...encounters[0], autoStart: true,
                combatId: 'spire_difficulty', enemyList: [{ name: '荒野猎手', tier: 'boss', threat: 40 }] });
            foes.push(session.state().battle.units.foe_1);
        } finally { host.destroy(); }
    }
    assert.equal(new Set(foes.map(f => f.template.enemyId)).size, 1);
    assert.deepEqual(foes.map(f => f.passives.filter(p => p.source === 'affix').length), [1, 2, 2]);
    for (const stat of ['maxHp', 'damageScale']) {
        assert.ok(foes[0][stat] < foes[1][stat] && foes[1][stat] < foes[2][stat], stat);
    }
});

test('爬塔携行弹药进入战斗库存，NPC 射击后真实战报重放同步减重', async t => {
    const ops = [start, { ...depart, squad: ['lead', 'm1'], carriedSupplies: { ammo: 4 } }];
    const { api, doc, encounters } = runtime(t, ops);
    await api.openSpireMap();
    click(doc, 'advance');
    await until(() => encounters.length);
    const { preview, pendingOps } = await api.replayCampWithDrafts();
    const run = preview.expeditions.byId.run;
    assert.deepEqual(encounters[0].supplies, { ammo: 4 });
    const journal = [];
    const host = createSurvivalCombatHost({
        global: doc.defaultView, getScope: () => ({ sessionId: 'spire', branchId: 'main' }),
        draftsStore: { enqueueOp(_, op) { journal.push(op); return { ok: true }; } },
    });
    t.after(() => host.destroy());
    const { session } = await host.open({ ...encounters[0], autoStart: true });
    assert.equal(session.state().battle.items.list.find(it => it.itemId === 'ammo').count, 4);
    assert.ok(session.act({ type: 'ally-order', order: 'offense' }).ok);
    assert.ok(session.act({ type: 'end-turn' }).ok);
    assert.deepEqual(session.state().battle.consumedSupplies, { ammo: 1 });
    assert.ok(session.act({ type: 'escape' }).ok);
    assert.ok((await session.finish()).ok);
    assert.deepEqual(journal[0].used, [{ itemId: 'ammo', amount: 1 }]);
    assert.deepEqual(journal[0].partyVitals.map(v => v.survivorId), ['lead', 'm1']);
    const after = replay([...ops, ...pendingOps, ...journal]);
    const settled = after.expeditions.byId.run;
    assert.equal(settled.broughtSupplies.ammo, 3);
    assert.deepEqual([computeExpeditionCarryState(preview, run).usedKg, computeExpeditionCarryState(after, settled).usedKg], [1.2, 0.9]);
});

function beforeThirdFloor() {
    const ops = [start, depart, move('f1_1'), move('f2_0')];
    const { combatId } = replay(ops).expeditions.byId.run.pendingEncounter;
    return [...ops, { v: 1, op: 'combat-report', combatId, reportId: 'rep1', outcome: 'victory', spoils: { scrap: 3 } }];
}

const storyId = 'spire_run_f5_0';
async function walkToStory({ api, doc }) {
    assert.ok((await api.openSpireMap()).ok);
    for (const floor of [3, 4, 5]) {
        click(doc, 'advance');
        await until(async () => (await api.replayCampWithDrafts()).preview.expeditions.byId.run.currentFloor === floor);
        await tick();
    }
}

test('第05层预取 scope-changed 只按当前存档重投一次；旧正文提交失败后现场重建', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const host = ctx.doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    const commit = host.commitZeroLayerPreparedTurn;
    const calls = [];
    host.submitZeroLayerConcurrent = async (...args) => ({ ...await submit(...args), branchId: ctx.requests.length === 1 ? 'old' : 'main' });
    host.commitZeroLayerPreparedTurn = async data => {
        calls.push(data);
        if (calls.length === 1) throw Object.assign(new Error('旧预取'), { code: 'scope-changed' });
        if (calls.length === 2) return { ok: false, code: 'commit-prepared-turn-failed' };
        return commit(data);
    };
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    assert.deepEqual(calls.map(c => c.expectedBranchId), ['old', 'main', 'main']);
    assert.equal(calls[1].expectedSessionId, 'spire');
    assert.equal(ctx.requests.length, 2);
    assert.equal(ctx.turns.length, 2);
    assert.equal(ctx.api.spirePanel.isOpen(), false);
});

test('第05层持续提交失败清掉损坏记录，略过不调用模型、不发奖励，立即解锁第06层', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const { api, doc, requests, reader, turns } = ctx;
    doc.defaultView.AutoCardUpdaterAPI.commitZeroLayerPreparedTurn = async () => ({ ok: false, message: '剧情连接超时' });
    await walkToStory(ctx);
    await until(() => doc.querySelector('.notice')?.textContent === '剧情连接超时');
    assert.equal(requests.length, 2);
    assert.equal(api.segmentRunner.getState(storyId), null);
    assert.equal(doc.querySelector('.retreat').disabled, false);
    assert.equal(doc.querySelector('.skip').textContent, '略过剧情继续');
    click(doc, 'skip-story');
    await until(() => doc.querySelector('[data-node-id="f6_0"]')?.disabled === false);
    const after = await api.replayCampWithDrafts();
    assert.equal(after.preview.expeditions.byId.run.pendingStory, null);
    const settled = after.pendingOps.filter(op => op.op === 'spire-story-settle');
    assert.equal(settled.length, 1);
    assert.deepEqual([settled[0].resources, settled[0].items], [{}, []]);
    assert.deepEqual([requests.length, reader.length, turns.length], [2, 0, 1]);
});

test('预取一直在途时仍能略过；迟到的正文不能重新锁定地图或提交', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const { api, doc, requests, reader, turns } = ctx;
    const host = doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    let release;
    const stalled = new Promise(resolve => { release = resolve; });
    host.submitZeroLayerConcurrent = async (...args) => {
        const result = await submit(...args);
        await stalled;
        return result;
    };
    await walkToStory(ctx);
    await until(() => doc.querySelector('.skip'));
    assert.ok(api.segmentRunner.getState(storyId));
    click(doc, 'skip-story');
    await until(() => !doc.querySelector('.skip'));
    release();
    await tick();
    assert.equal(api.segmentRunner.getState(storyId), null);
    assert.equal((await api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory, null);
    assert.deepEqual([requests.length, reader.length, turns.length], [1, 0, 1]);
});

test('第3/8层预取不落盘，5/10层直接接入阅读器，自定义输入、行囊和结算回切', async t => {
    const { api, doc, requests, turns, reader, outcomes, getOverlay } = runtime(t, beforeThirdFloor());
    assert.equal((await api.openSpireMap()).ok, true);
    const advance = async floor => {
        click(doc, 'advance');
        await until(async () => (await api.replayCampWithDrafts()).preview.expeditions.byId.run.currentFloor === floor);
        await tick();
    };
    await advance(3);
    await until(() => requests.length === 1);
    assert.equal(requests[0].opts.previewOnly, true);
    assert.match(requests[0].opts.turnPrompts.map(p => p.content).join(''), /战损.*scrap/s);
    assert.equal(turns.length, 1);
    await advance(4);
    await advance(5);
    await until(() => reader.length === 1);
    assert.equal(requests.length, 1);
    assert.equal(api.spirePanel.isOpen(), false);
    const custom = await api.submitReaderInput('打开铁柜');
    assert.equal(custom.ok, true, JSON.stringify(custom));
    assert.equal(reader.length, 2);
    const settle = () => getOverlay().onSubmitAction({ kind: 'choice', choiceIdx: 0 });
    assert.equal((await settle()).ok, true);
    const { preview } = await api.replayCampWithDrafts();
    const run = preview.expeditions.byId.run;
    assert.equal(run.pendingStory, null);
    assert.deepEqual(run.bagItems.map(i => i.name), ['铁牌', '铜匙']);
    assert.ok(Object.values(preview.survivors.byId).some(s => s.name === '阿林'));
    assert.equal(api.spirePanel.isOpen(), true);
    assert.equal(outcomes[0].outcomeText, '背上包裹。');
    assert.ok(outcomes[0].chips.some(c => c.label === '废铁 +2'));
    doc.querySelector('[data-node-id="f6_1"]').click();
    await advance(6);
    await advance(7);
    await advance(8);
    await until(() => requests.length === 3);
    assert.equal(turns.length, 3);
    await advance(9);
    await advance(10);
    await until(() => reader.length === 3);
    assert.equal((await settle()).ok, true);
    assert.equal((await api.replayCampWithDrafts()).preview.expeditions.byId.run.status, 'returned');
    assert.equal(api.spirePanel.isOpen(), false);
    assert.equal(outcomes.length, 2);
    assert.equal(requests.length, 3);
});
