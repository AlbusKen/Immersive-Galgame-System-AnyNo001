import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { computeExpeditionCarryState } from '../src/survival/spire-map-engine.js';
import { compileDynamicRegion } from '../src/survival/region-compiler.js';
import { SEGMENT_PHASES } from '../src/survival/immersive-segment-runner.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { buildSurvivalFlipContext, spireReward, buildSpireLedgerEntries } from '../src/survival/survival-combat-rewards.js';
import { flipOrder } from '../src/combat/flip.js';
import { createSpirePanel, SPIRE_PANEL_STYLE_ID } from '../src/visual/survival/spire-panel.js';
import { getSpireMapBgUrl } from '../src/visual/survival/camp-panel-icons.js';
import { describeEffects, describeKeywords, describeTrigger } from '../src/visual/igs-ui/combat-card-art.js';
import { extractPendingStoryCombat, renderEventStageDockHtml } from '../src/visual/survival/survival-igs-hud.js';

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

test('动态区域亲征：六群系大地图、伏击区与旧档背景回退', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    let preview;
    const panel = createSpirePanel({ global: dom.window, replayState: () => ({ preview, config }) });
    t.after(() => { panel.destroy(); dom.window.close(); });
    const scene = () => dom.window.document.querySelector('#igs-survival-spire-panel .scene').src;
    for (const biome of ['urban_ruin', 'clinic_ruin', 'industrial', 'highway', 'forest', 'cold_bunker']) {
        const region = compileDynamicRegion({ biome, name: '北部遗址' });
        preview = replay([start, { v: 1, op: 'region-discover', region, free: true }, { ...depart, destId: region.id }]);
        const map = preview.expeditions.byId.run.spireMap;
        assert.equal(map.biome, biome);
        const url = getSpireMapBgUrl(biome);
        assert.ok(url.endsWith(`/survival-bg/spire-map-${biome}.webp`));
        await panel.open();
        assert.equal(scene(), url);
        assert.ok(dom.window.document.querySelector('[data-node-id="f1_0"] .label').textContent.startsWith(map.floors[0][0].title));
        delete map.biome;
        await panel.refresh();
        assert.equal(scene(), url);
        if (biome === 'cold_bunker') {
            map.biome = 'ambush_zone';
            await panel.refresh();
            assert.equal(scene(), getSpireMapBgUrl('highway'));
            map.biome = 'unknown';
            const discovered = preview.regions.discovered.find(d => d.id === region.id);
            delete discovered.biome;
            await panel.refresh();
            assert.match(scene(), /\/survival-bg\/bg-cold-night-shelter\.webp$/);
        }
    }
    assert.equal(getSpireMapBgUrl('unknown'), null);
    assert.equal(getSpireMapBgUrl(), null);
});

test('星图、真实行囊、二击选路、急电、撤退和终局', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const doc = dom.window.document;
    const ops = [start, depart];
    let state = replay(ops), encounter, mode, exit;
    state.awayRaidWarning = { enemyName: '铁锈帮游骑', etaSlots: 2, defense: 14 };
    const panel = createSpirePanel({ global: dom.window, replayState: () => state,
        onMoveNode: data => { ops.push({ ...move(data.nodeId), ...data }); state = replay(ops); },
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
    assert.ok(root.querySelector('.room-art'));
    root.querySelector('[data-choice="take-all"]').click();
    await tick();
    root.querySelector('[data-choice="leave"]').click();
    await tick();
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
    node('f2_1').click();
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

function runtime(t, ops, survivalConfig = config, spireStoryTimeoutMs) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const doc = dom.window.document;
    const turns = [{ turnId: 't1', ordinal: 1, parentTurnId: null, input: `开局\n${formatTurnBlock({ batchId: 'test-init', ops }).block}`, body: '灰烬散去。' }];
    const requests = [], encounters = [], outcomes = [], reader = [];
    const scope = { sessionId: 'spire', branchId: 'main' };
    let overlay;
    dom.window.SillyTavern = { getContext: () => ({ chatId: 'spire', name1: '林野', chat: [] }) };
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
        survivalConfig, spireStoryTimeoutMs, autoAttachExplorationPill: false,
        survivalIgsHud: { setEventStageOverlay(value) { overlay = value; }, showOutcomeModal(value) { outcomes.push(value); }, async refresh() {} },
        survivalCombatHost: {
            open(e) { encounters.push(e); return { ok: true }; },
            getState() { return { open: encounters.length > 0 }; },
        },
    });
    api.openViewerFromMessage = async id => { reader.push(id); return { ok: true }; };
    t.after(async () => { await api.shutdown(); dom.window.close(); });
    return { api, doc, requests, encounters, outcomes, turns, reader, getOverlay: () => overlay };
}

test('电台结算仅在营地显示；切换尖塔、战斗或无上下文立即清除旧通知', async t => {
    const { api, doc } = runtime(t, [start, depart]);
    const notice = () => doc.querySelector('#igs-survival-radio-panel .notice');
    const resolveCall = context => {
        const call = { id: 'radio_1', context, expId: 'run', speakerName: '老陶', status: 'pending' };
        const sync = data => api.radioPanel.sync({ radioCalls: { order: [data.id], byId: { [data.id]: data } } }, context);
        sync(call);
        assert.ok(doc.querySelector('[data-radio-alert]'));
        sync({ ...call, status: 'auto-resolved', resolutionText: '热饭端上去了。' });
        assert.equal(doc.querySelector('[data-radio-alert]'), null);
    };
    resolveCall('camp');
    assert.equal(notice().textContent, '老陶：热饭端上去了。');
    api.radioPanel.sync(null, null);
    assert.equal(notice(), null);
    resolveCall('camp');
    assert.ok(notice());
    assert.ok((await api.openSpireMap()).ok);
    assert.equal(notice(), null);
    resolveCall('spire');
    assert.equal(notice(), null);
    api.spirePanel.close();
    await api.openCampMain();
    resolveCall('camp');
    assert.ok(notice());
    assert.ok((await api.openLocalCombat({ kind: 'raid', combatId: 'radio_raid' })).ok);
    assert.equal(notice(), null);
});

const rescueStory = {
    title: '断绳', scene: '有人困在桥下。', action: '结绳', stat: 'dex', stamina: 9,
    success: '那人攀上了桥面。', failure: '绳结松开了。', safe: '记录水位', clue: '水位下降了。', points: 18,
};

for (const embedded of [false, true]) {
    test(`${embedded ? '营地' : '独立'}亲征只在出发前调用一次副模型，奇遇写入草稿并可离线重放`, async t => {
        const { api, doc, requests } = runtime(t, [start]);
        const plan = t.mock.method(api.secondaryLlm, 'request', async (_, opts) =>
            opts?.leaseKey === 'spire-events' ? JSON.stringify([rescueStory]) : '');
        if (embedded) {
            await api.openCampMain();
            doc.querySelector('.igs-camp-orders [data-tab="expedition"]').click();
            await until(() => doc.querySelector('[data-camp-action="exp-depart-squad"]'));
            doc.querySelector('[data-camp-action="exp-depart-squad"]').click();
        } else {
            await api.openExpeditionPanel();
            doc.querySelector('[data-exp-action="depart-led"]').click();
        }
        await until(() => api.spirePanel.isOpen());
        const view = await api.replayCampWithDrafts();
        const op = view.pendingOps.find(o => o.op === 'expedition-depart');
        assert.deepEqual(op.spireStories, [rescueStory]);
        const exp = replay([start, op]).expeditions.byId[op.expId];
        const event = exp.spireMap.floors.flat().find(n => n.kind === 'event');
        assert.deepEqual(event.story, rescueStory);
        const plans = plan.mock.calls.filter(call => call.arguments[1]?.leaseKey === 'spire-events');
        assert.equal(plans.length, 1);
        const [prompt] = plans[0].arguments;
        assert.equal(JSON.parse(prompt.user).地点, exp.destName);
        assert.equal(requests.length, 0);
    });
}

test('副模型不可用时亲征不请求正文；从营地重进并交接卡牌战斗', async t => {
    const { api, doc, requests, encounters } = runtime(t, [start]);
    await api.openExpeditionPanel();
    assert.match(doc.getElementById('igs-survival-expedition-panel').textContent, /带入负重/);
    doc.querySelector('[data-exp-action="depart-led"]').click();
    await until(() => api.spirePanel.isOpen() && doc.querySelector('.star'));
    const view = await api.replayCampWithDrafts();
    const op = view.pendingOps.find(o => o.op === 'expedition-depart');
    assert.equal(op.spire, true);
    assert.equal(op.spireStories, undefined);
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
    const ops = [start, depart, move('f1_0')];
    const { combatId } = replay(ops).expeditions.byId.run.pendingEncounter;
    return [...ops, { v: 1, op: 'combat-report', combatId, reportId: 'rep1', outcome: 'victory', spoils: { scrap: 3 } },
        move('f2_0'), { ...move('f2_0'), optionId: 'avoid' }, { ...move('f2_0'), optionId: 'continue' }];
}

async function leaveRoom(doc) {
    for (const choice of ['rest', 'mark', 'avoid', 'continue', 'leave']) {
        const button = doc.querySelector(`[data-choice="${choice}"]`);
        if (button) { button.click(); await tick(); }
    }
}
const storyId = 'spire_run_f5_0';
async function walkToStory({ api, doc }, phase = SEGMENT_PHASES.SEGMENT_READY) {
    assert.ok((await api.openSpireMap()).ok);
    for (const floor of [3, 4, 5]) {
        if (floor === 5) assert.equal(api.segmentRunner.getState(storyId)?.phase, phase);
        click(doc, 'advance');
        await until(async () => (await api.replayCampWithDrafts()).preview.expeditions.byId.run.currentFloor === floor);
        await tick();
        await leaveRoom(doc);
    }
}

test('第05层预取 scope-changed 只按当前存档重投已生成的正文，重进 VIEWING 不重复提交', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const host = ctx.doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    const commit = host.commitZeroLayerPreparedTurn;
    const calls = [];
    host.submitZeroLayerConcurrent = async (...args) => ({ ...await submit(...args), branchId: ctx.requests.length === 1 ? 'old' : 'main' });
    host.commitZeroLayerPreparedTurn = async data => {
        calls.push(data);
        if (calls.length === 1) throw Object.assign(new Error('旧预取'), { code: 'scope-changed' });
        return commit(data);
    };
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    assert.equal(ctx.api.segmentRunner.getState(storyId).phase, SEGMENT_PHASES.VIEWING);
    await ctx.api.openSpireMap();
    assert.deepEqual(ctx.reader, [2, 2]);
    assert.deepEqual(calls.map(c => c.expectedBranchId), ['old', 'main']);
    assert.equal(calls[1].expectedSessionId, 'spire');
    assert.equal(ctx.requests.length, 1);
    assert.equal(ctx.turns.length, 2);
    assert.equal(ctx.api.spirePanel.isOpen(), false);
});

test('第05层失败不放行，重试或主动改走奇遇', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const host = ctx.doc.defaultView.AutoCardUpdaterAPI;
    host.submitZeroLayerConcurrent = async () => ({ok:false,message:'连接失败'});
    await walkToStory(ctx, SEGMENT_PHASES.FAILED);
    await until(() => ctx.doc.querySelector('[data-choice="emergency"]'));
    assert.ok((await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory);
    click(ctx.doc, 'retry');
    await until(() => ctx.doc.querySelector('[data-choice="emergency"]'));
    ctx.doc.querySelector('[data-choice="emergency"]').click();
    await until(() => ctx.doc.querySelector('[data-choice="avoid"]'));
    await leaveRoom(ctx.doc);
    assert.equal((await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory, null);
});

test('第05层等待在途生成，完成后进入阅读器', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const host = ctx.doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    let release;
    const stalled = new Promise(resolve => { release = resolve; });
    host.submitZeroLayerConcurrent = async (...args) => {
        const result = await submit(...args);
        await stalled;
        return result;
    };
    await walkToStory(ctx, SEGMENT_PHASES.GENERATING);
    assert.match(ctx.doc.documentElement.textContent, /正在展开废土遭遇/);
    release();
    await until(() => ctx.reader.length === 1);
    assert.equal(ctx.requests.length, 1);
});

test('在途超时仍停在剧情层，原地重试后迟到的首轮正文不得覆盖或重复提交', async t => {
    const ctx = runtime(t, beforeThirdFloor(), config, 100);
    const host = ctx.doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    const stalled = Promise.withResolvers();
    t.after(stalled.resolve);
    host.submitZeroLayerConcurrent = async (...args) => {
        const res = await submit(...args);
        if (ctx.requests.length === 1) await stalled.promise;
        return res;
    };
    await walkToStory(ctx, SEGMENT_PHASES.GENERATING);
    await until(() => ctx.doc.querySelector('[data-spire-action="retry"]'));
    assert.match(ctx.doc.querySelector('.room-body').textContent, /生成超时/);
    assert.ok((await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory);
    assert.equal(ctx.turns.length, 1);
    click(ctx.doc, 'retry');
    await until(() => ctx.reader.length === 1);
    stalled.resolve();
    await tick();
    assert.equal(ctx.requests.length, 2);
    assert.equal(ctx.turns.length, 2);
    assert.equal(ctx.api.segmentRunner.getState(storyId).phase, SEGMENT_PHASES.VIEWING);
});

test('搜刮、侦察、奇遇均弹出场景并提供独立交互，不发起生成', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const state = replay([start, depart, move('f1_1')]);
    const exp = state.expeditions.byId.run;
    const panel = createSpirePanel({ global: dom.window, replayState: () => state });
    t.after(() => { panel.destroy(); dom.window.close(); });
    for (const [kind, choices] of [['scavenge', ['take:0', 'take-all', 'leave']],
        ['scout', ['mark', 'cache']], ['event', ['event:0', 'event:1', 'avoid']]]) {
        exp.nodes.at(-1).kind = kind;
        Object.assign(exp.pendingRoom, { kind, eventId: kind === 'event' ? 0 : undefined });
        await panel.open();
        const room = dom.window.document.querySelector('.room[role="dialog"]');
        assert.ok(room.querySelector('img').src.endsWith(`/survival-bg/spire-room-${kind}.webp`));
        const preview = id => room.querySelector(`[data-choice="${id}"]`).textContent;
        if (kind === 'event') {
            assert.match(preview('event:0'), /体力 −7[\s\S]*智力[\s\S]*药品 \+4/);
            assert.match(room.querySelector('[data-choice="event:0"] .is-cost').textContent, /体力 −7/);
            assert.match(room.querySelector('[data-choice="event:0"] .is-gain').textContent, /药品 \+4/);
            assert.match(preview('event:1'), /生存积分 \+24/);
            assert.doesNotMatch(room.textContent, /熔丝烧断|冷链尚未中断/);
            exp.pendingRoom.story = rescueStory;
            await panel.open();
            const dynamic = dom.window.document.querySelector('.room[role="dialog"]');
            assert.match(dynamic.textContent, /断绳[\s\S]*有人困在桥下/);
            assert.match(dynamic.querySelector('[data-choice="event:0"]').textContent, /结绳[\s\S]*体力 −9[\s\S]*敏捷[\s\S]*营救幸存者/);
            assert.doesNotMatch(dynamic.textContent, /那人攀上了桥面|绳结松开了|有空位|可招募/);
            exp.pendingRoom.story = { ...rescueStory, kind: 'survey', action: '观察高地' };
            await panel.open();
            const survey = dom.window.document.querySelector('[data-choice="event:0"]').textContent;
            assert.match(survey, /观察高地[\s\S]*卡牌 × 1/);
            assert.doesNotMatch(survey, /营救幸存者/);
        } else if (kind === 'scout') {
            assert.match(preview('mark'), /−6%.*下战先手/);
            assert.match(preview('cache'), /口粮 \+1.*积分 \+18/);
        } else assert.match(preview('take:0'), /kg/);
        for (const choice of choices) {
            const btn = room.querySelector(`[data-choice="${choice}"]`);
            assert.ok(btn && !btn.disabled, choice);
        }
    }
});

test('第3/8层预取不落盘，5/10层直接接入阅读器，自定义输入、行囊和结算回切', async t => {
    const { api, doc, requests, turns, reader, outcomes, getOverlay } = runtime(t, beforeThirdFloor());
    assert.equal((await api.openSpireMap()).ok, true);
    const advance = async floor => {
        click(doc, 'advance');
        await tick();
        assert.equal(doc.querySelector('#igs-survival-spire-panel .notice')?.textContent || '', '', `第${floor}层：${doc.querySelector('#igs-survival-spire-panel .notice')?.textContent}`);
        await until(async () => (await api.replayCampWithDrafts()).preview.expeditions.byId.run.currentFloor === floor);
        await tick();
        await leaveRoom(doc);
    };
    await advance(3);
    await until(() => requests.length === 1);
    assert.equal(requests[0].opts.previewOnly, true);
    assert.match(requests[0].opts.turnPrompts.map(p => p.content).join(''), /战损.*scrap/s);
    assert.equal(turns.length, 1);
    await advance(4);
    assert.equal(api.segmentRunner.getState(storyId).phase, SEGMENT_PHASES.SEGMENT_READY);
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
    const ledger = await api.combatServices.getLedger().effectiveState({ raw: true, includePendingRewards: true });
    assert.ok(ledger.ok && ledger.characters.size, JSON.stringify({ reason: ledger.reason, diagnostics: ledger.diagnostics, count: ledger.characters?.size }));
    doc.querySelector('[data-node-id="f6_1"]').click();
    await advance(6);
    await advance(7);
    await advance(8);
    await until(() => requests.length === 3);
    assert.equal(turns.length, 3);
    await advance(9);
    assert.equal(api.segmentRunner.getState('spire_run_f10_0').phase, SEGMENT_PHASES.SEGMENT_READY);
    await advance(10);
    await until(() => reader.length === 3);
    assert.equal((await settle()).ok, true);
    assert.equal((await api.replayCampWithDrafts()).preview.expeditions.byId.run.status, 'returned');
    assert.equal(api.spirePanel.isOpen(), false);
    assert.equal(outcomes.length, 2);
    assert.equal(requests.length, 3);
});

test('单人读档在第5层无预取时现场生成，提交失败可重试，不重复提交已读正文', async t => {
    const ops = [...beforeThirdFloor(), move('f3_0'), { ...move('f3_0'), optionId: 'leave' },
        move('f4_0'), { ...move('f4_0'), optionId: 'rest' }, move('f5_0')];
    const { api, doc, reader, requests, turns } = runtime(t, ops);
    const host = doc.defaultView.AutoCardUpdaterAPI;
    const commit = host.commitZeroLayerPreparedTurn;
    host.commitZeroLayerPreparedTurn = async () => ({ ok: false, message: '连接超时' });
    await api.openSpireMap();
    assert.equal(requests.length, 1);
    assert.ok(doc.querySelector('[data-spire-action="retry"]'));
    assert.equal(turns.length, 1);
    host.commitZeroLayerPreparedTurn = commit;
    click(doc, 'retry');
    await until(() => reader.length === 1);
    assert.equal(turns.length, 2);
});

test('异步合成立绘替换剪影，旧渲染结果不覆盖新头像，临界禁用推进', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const state = replay([start, { ...depart, squad: ['lead', 'm1'] }]);
    const run = state.expeditions.byId.run;
    run.bagLoot.water = computeExpeditionCarryState(state, run).capacityKg - 3;
    dom.window.__IGS_SURVIVAL_SPRITE_RESOLVE__ = () => ({ source: 'silhouette', url: '/shadow' });
    const pending = [];
    const panel = createSpirePanel({ global: dom.window, replayState: () => state,
        resolvePortrait: member => new Promise(resolve => pending.push(url => resolve({ url: `/${member.id}-${url}` }))) });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const doc = dom.window.document;
    assert.ok(doc.querySelector('[data-spire-action="advance"]').disabled);
    assert.match(doc.documentElement.textContent, /负重已达临界上限/);
    run.bagLoot.water--;
    await panel.refresh();
    assert.equal(doc.querySelector('[data-spire-action="advance"]').disabled, false);
    assert.equal(pending.length, 4);
    pending[2]('new'); pending[3]('new'); await tick();
    pending[0]('old'); pending[1]('old'); await tick();
    const urls = () => [...doc.querySelectorAll('img[data-spire-portrait]')].map(el => el.getAttribute('src'));
    assert.deepEqual(urls(), ['/lead-new', '/m1-new']);
    await panel.refresh();
    assert.deepEqual(urls(), ['/lead-new', '/m1-new']);
    assert.equal(pending.length, 4);
});

async function heroOf(api) {
    const state = await api.combatServices.getLedger().effectiveState({ raw: true, includePendingRewards: true });
    assert.ok(state.ok, state.reason);
    return [...state.characters.values()].find(hero => hero.kind === 'deck-character');
}

test('独立游商面板兼容旧存档卡名并按废土术语显示电容效果', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const ops = beforeThirdFloor();
    ops[0] = { ...start, protagonist: { ...start.protagonist, occupation: '磁暴电工' } };
    const state = replay([...ops, move('f3_0')]);
    const { goods } = state.expeditions.byId.run.pendingRoom.stock;
    assert.equal(goods[0].slot.name, '冷媒冲击');
    assert.equal(goods[2].slot.name, '自动放电');
    goods[0].slot.name = goods[0].slot.card.name = '寒击';
    const panel = createSpirePanel({ global:dom.window, replayState:() => state,
        readDeck:() => ({ points:0, removals:[] }) });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const text = i => dom.window.document.querySelector(`[data-choice="buy:${i}"]`).textContent;
    assert.match(text(0), /冷媒冲击/);
    assert.match(text(0), /充入 1 枚冷却电容/);
    assert.match(text(2), /自动放电/);
    assert.match(text(2), /释放最前一枚电容/);
    assert.doesNotMatch(text(0) + text(2), /法师|寒击|噬影|霜珠|法珠/);
    assert.equal(goods[0].slot.card.name, '寒击');
});

test('游商购买前直接显示真实商品效果；售罄、缺积分、超重均保留预览，不提交交易', async t => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const state = replay([...beforeThirdFloor(), move('f3_0')]);
    const exp = state.expeditions.byId.run;
    const { goods } = exp.pendingRoom.stock;
    let points = 0, submitted = 0;
    const panel = createSpirePanel({ global:dom.window, replayState:() => state,
        readDeck:() => ({ points, removals:[] }), onMoveNode:() => { submitted++; } });
    t.after(() => { panel.destroy(); dom.window.close(); });
    const buy = i => dom.window.document.querySelector(`[data-choice="buy:${i}"]`);
    await panel.open();
    for (const [i, { slot, price }] of goods.entries()) {
        const { card, gear, item } = slot;
        const btn = buy(i);
        assert.ok(btn.disabled && btn.textContent.includes(`${price} 积分`) && btn.textContent.includes('积分不足'));
        const effects = describeEffects(card?.effects || gear?.passive.effects || item?.effects);
        assert.ok(effects && btn.textContent.includes(effects), slot.name);
        if (card) {
            assert.ok(btn.textContent.includes(`${card.cost} 费`) && btn.textContent.includes(describeKeywords(card)));
            assert.ok(btn.querySelector('.room-card img + svg[aria-hidden="true"]'));
        }
        if (gear) assert.ok(btn.textContent.includes(gear.passive.name) && btn.textContent.includes(describeTrigger(gear.passive.trigger)));
        btn.click();
    }
    points = 200;
    goods[0].sold = true;
    exp.bagLoot.scrap = 100;
    await panel.refresh();
    assert.ok(buy(0).disabled && buy(0).textContent.includes('售罄'));
    assert.ok(!buy(1).disabled);
    assert.ok(buy(3).disabled && buy(3).textContent.includes('超重'));
    buy(0).click(); buy(3).click();
    assert.equal(submitted, 0);
});

test('游商交易与打磨接真实零层账本，按副本删升，积分即时结算', async t => {
    const { doc, api } = runtime(t, beforeThirdFloor());
    await api.openSpireMap();
    const hero = await heroOf(api);
    const ledger = api.combatServices.getLedger();
    const award = await ledger.append([{ type: 'battle-points', id: 'battle1', character: hero.id,
        anchor: { turnId: 't1', tagHash: 'surv-combat', occurrence: 1 }, createdAt: 1,
        payload: { combatId: 'battle1', reportId: 'report1', tier: 'normal', amount: 200 } }]);
    assert.ok(award.ok, JSON.stringify(award));
    const option = async id => {
        const btn = doc.querySelector(`[data-choice="${id}"]`);
        assert.ok(btn && !btn.disabled, id);
        btn.click();
        await tick();
        assert.equal(doc.querySelector('#igs-survival-spire-panel .notice').textContent, '');
    };
    click(doc, 'advance'); await tick();
    assert.match(doc.querySelector('.room-body').textContent, /生存积分 200/);
    for (const [i, kind] of [[0, '卡牌'], [3, '装备'], [5, '道具']]) {
        assert.ok(doc.querySelector(`[data-choice="buy:${i}"]`).textContent.includes(kind));
    }
    assert.match(doc.querySelector('[data-menu="purge"]').textContent, /限 1 次/);
    await option('buy:0'); await option('buy:3'); await option('buy:5');
    const bought = await heroOf(api);
    assert.equal(bought.points, 126);
    assert.equal(bought.deck.length, hero.deck.length + 1);
    assert.equal(bought.gear.bag.length, hero.gear.bag.length);
    assert.equal(bought.items.length, hero.items.length);
    const run = (await api.replayCampWithDrafts()).preview.expeditions.byId.run;
    assert.equal(run.bagItems.length, 2);
    const target = bought.deckEntries.find(row => bought.catalog.get(row.cardId)?.rarity !== 'signature');
    doc.querySelector('[data-menu="purge"]').click();
    await option('purge:0');
    const after = await heroOf(api);
    assert.equal(after.points, 86);
    assert.equal(after.deck.length, hero.deck.length);
    assert.ok(!after.deckEntries.some(row => row.copyId === target.copyId));
    assert.ok(doc.querySelector('[data-menu="purge"]').disabled);
    await option('leave');
    click(doc, 'advance'); await tick();
    assert.match(doc.querySelector('[data-choice="rest"]').textContent, /生命 \+30%.*体力 \+20.*精力 \+15/);
    doc.querySelector('[data-menu="upgrade"]').click();
    const upgrade = doc.querySelector('[data-choice="upgrade:0"]');
    assert.ok(upgrade.querySelector('.room-card img + svg'));
    assert.match(upgrade.querySelector('.room-effect.is-gain').textContent, /打磨后 · .+/);
    const eligible = after.deckEntries.filter(row => !row.upgraded && after.catalog.get(row.cardId)?.upgraded && after.catalog.get(row.cardId).rarity !== 'signature');
    const i = eligible.findIndex((row, index) => eligible.some((other,j) => j !== index && other.cardId === row.cardId));
    assert.ok(i >= 0);
    await option(`upgrade:${i}`);
    const upgraded = await heroOf(api);
    assert.deepEqual(upgraded.deckEntries.filter(row => row.upgraded).map(row => row.copyId), [eligible[i].copyId]);
    assert.equal(upgraded.points, 86);
});


test('翻牌超重不锁选择，装备和杂物入行囊，丢弃后仅返营留存实物入账一次', async t => {
    const { api } = runtime(t, [start, depart]);
    await api.openSpireMap();
    const hero = await heroOf(api);
    const ledger = api.combatServices.getLedger();
    const ops = [start, depart, move('f1_0')];
    const exp = replay(ops).expeditions.byId.run;
    const { combatId } = exp.pendingEncounter;
    const fight = (status, usedKg) => {
        const session = createSurvivalCombatSession({ combatId, protagonist: { id: 'lead', name: '林野' },
            enemyThreat: 6, defenseBonus: 30, heroLedgerView: hero, combatLedger: ledger,
            tacticalPackage: { spire: { status, usedKg, capacityKg: 25 } }, getAnchorTurnId: () => 't1' });
        assert.ok(session.start().ok);
        return session;
    };
    const strained = fight('strained', 24.9);
    const heavy = fight('heavy', 18);
    assert.equal(heavy.state().battle.units.hero.statuses.frail, 1);
    assert.equal(strained.state().battle.units.hero.statuses.frail, 2);
    assert.equal(strained.state().battle.units.hero.statuses.weak, 2);
    const { tier, enemyTiers } = strained.getMeta();
    const { offer } = buildSurvivalFlipContext({ combatId, heroView: hero, tier, enemyTiers });
    const index = offer.slots.findIndex(slot => ['item', 'gear', 'keepsake'].includes(slot.kind));
    assert.ok(index >= 0);
    const position = flipOrder(offer, 'main').indexOf(index);
    assert.ok(strained.autoPlay().ok);
    const blocked = await strained.flip(position);
    assert.equal(blocked.ok, false);
    assert.ok(blocked.excessKg > 0);
    assert.equal(strained.state().flip.done, false);
    const session = fight('light', 3);
    assert.ok(session.autoPlay().ok);
    assert.ok((await session.flip(position)).ok);
    const { reportOp, ledgerOk } = await session.finish();
    assert.equal(ledgerOk, true);
    assert.ok(reportOp.growth.some(x => x.spireLoot));
    const afterBattle = await heroOf(api);
    assert.ok(afterBattle.points > hero.points);
    assert.deepEqual(afterBattle.items, hero.items);
    assert.deepEqual(afterBattle.gear, hero.gear);
    assert.deepEqual(afterBattle.collection, hero.collection);
    const withFlip = replay([...ops, reportOp]);
    assert.equal(withFlip.expeditions.byId.run.bagItems.length, 1);
    const gear = spireReward('weapon', 'gear');
    const keepsake = spireReward('keepsake', 'junk');
    const route = [...ops, { ...reportOp, growth: [{ spireLoot: { slot: gear } }], spoils: undefined },
        move('f2_0'), { ...move('f2_0'), optionId: 'avoid' }, { ...move('f2_0'), optionId: 'continue' }, move('f3_1')];
    const second = replay(route).expeditions.byId.run.pendingEncounter;
    assert.ok(second);
    route.push({ ...reportOp, combatId: second.combatId, reportId: 'second', spoils: undefined, growth: [{ spireLoot: { slot: keepsake } }] });
    const packed = replay(route);
    const run = packed.expeditions.byId.run;
    assert.equal(computeExpeditionCarryState(packed, run).lootKg, 2.7);
    route.push({ op: 'spire-discard', v: 1, expId: 'run', itemIds: [run.bagItems[0].id] });
    route.push({ op: 'spire-extract', v: 1, expId: 'run', mode: 'attempt' });
    if (replay(route).expeditions.byId.run.pendingAmbush) {
        route.push({ op: 'spire-extract', v: 1, expId: 'run', mode: 'fight-ambush' });
        const enemy = replay(route).expeditions.byId.run.pendingEncounter;
        route.push({ ...reportOp, combatId: enemy.combatId, reportId: 'third', growth: [] });
    }
    const returned = replay(route).expeditions.byId.run;
    assert.equal(returned.status, 'retreated');
    assert.equal(returned.bagItems.length, 0);
    const plan = buildSpireLedgerEntries(afterBattle, 'run', returned.spireRewards, 't1');
    assert.deepEqual(plan.entries.map(e => e.payload.slot.name), [keepsake.name]);
    assert.ok((await ledger.append(plan.entries)).ok);
    assert.ok((await ledger.append(plan.entries)).ok);
    const final = await heroOf(api);
    assert.equal(final.collection.length, hero.collection.length + 1);
    assert.deepEqual(final.gear, hero.gear);
});

test('M4b：尖塔第五层收束仅结算剧情房间，远征保持 active 并返回地图', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    const { api, requests, turns, outcomes, getOverlay } = ctx;
    const host = ctx.doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    host.submitZeroLayerConcurrent = async (...args) => ({ ...await submit(...args),
        body: `屋门合上了。[surv:exp-return|${storyId}|小队离开木屋]` });
    const request = t.mock.method(api.secondaryLlm, 'request', async () => '');
    assert.match(renderEventStageDockHtml(getOverlay()), /返回探险/);
    assert.equal((await getOverlay().onConclude()).ok, true);
    assert.equal(requests.length, 2);
    assert.equal(turns.length, 3);
    const prompt = requests[1].opts.turnPrompts.find(p => p.id === 'igs-survival-spire').content;
    assert.ok(prompt.includes(`[surv:exp-return|${storyId}|`));
    assert.doesNotMatch(prompt, /必须完成返营|event-choices/);
    assert.match(prompt, /快进.*120–220 字.*数值结算标签.*不给选项、不发起检定/);
    assert.equal(getOverlay(), null);
    assert.equal(request.mock.callCount(), 0);
    assert.deepEqual(ctx.reader, [2]);
    const view = await api.replayCampWithDrafts();
    const exp = view.preview.expeditions.byId.run;
    assert.equal(exp.pendingStory, null);
    assert.equal(exp.status, 'active');
    assert.equal(view.pendingOps.filter(op => op.op === 'spire-story-settle').length, 1);
    assert.equal(view.pendingOps.some(op => op.op === 'expedition-return'), false);
    assert.equal(api.spirePanel.isOpen(), true);
    assert.equal(outcomes.length, 1);
    assert.equal(outcomes[0].outcomeText, '屋门合上了。');
    assert.equal(outcomes[0].storyOutcomeOrdinal, 3);
    await outcomes[0].onOpenStory();
    assert.deepEqual(ctx.reader, [2, 3]);
});

test('尖塔剧情房从开篇起仅后台引导节奏，超出四段仍可继续行动', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    const { buildImmersiveEventOpeningPrompt: opening } = await import('../src/survival/camp-event-runner.js');
    const fixed = opening().match(/预设选项全部为当场结案.*\n只有自定义输入.*开篇段禁止输出结案标签.*本段写完结局并输出当前目标的结案标签.*$/m)[0];
    for (let k = 1; k <= 5; k++) {
        if (k > 1) assert.equal((await ctx.api.submitReaderInput('继续探路')).ok, true);
        const { input, opts } = ctx.requests[k - 1];
        const prompt = opts.turnPrompts.find(p => p.id === 'igs-survival-spire');
        assert.equal(prompt.position, 'system');
        assert.ok(prompt.content.includes(k === 1 ? '本事件预计约 4 段内收束（当前第 1 段）。本段就把矛盾推到需要营长表态的节点，不要只写铺垫' : k < 4 ? '已接近预期篇幅' : '已超出预期篇幅'));
        const guide = prompt.content;
        assert.ok(guide.includes(fixed));
        assert.doesNotMatch(guide, /advance::/);
        assert.match(guide, /\[surv:event-choices\|[^\n]+\|settle::.*\|settle::/);
        if (k === 1) assert.doesNotMatch(guide, /\[surv:(event-resolve|exp-return)\|/);
        assert.doesNotMatch(input + ctx.turns.at(-1).body + renderEventStageDockHtml(ctx.getOverlay()) + ctx.getOverlay().title, /本事件预计|预期篇幅|推荐|建议|最佳/);
    }
});

test('自动结案：尖塔自然结案，末页停留后回地图并呈现预生成的房间结果', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const { doc, api, getOverlay, outcomes } = ctx;
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    const host = doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    host.submitZeroLayerConcurrent = async (...args) => ({ ...await submit(...args),
        body: `木门在风中合拢。[surv:exp-return|${storyId}|离开木屋]` });
    const request = t.mock.method(api.secondaryLlm, 'request', async () => JSON.stringify({ narrative: '门后的脚步渐渐远了。', impacts: ['消除了疑虑', '队伍重整'] }));
    await api.submitReaderInput('查看脚印');
    assert.equal(request.mock.callCount(), 1);
    const { createSurvivalIgsHud } = await import('../src/visual/survival/survival-igs-hud.js');
    const hud = createSurvivalIgsHud({ global: doc.defaultView });
    t.after(() => hud.destroy());
    doc.body.insertAdjacentHTML('beforeend', '<div id="igs-overlay" class="igs-floating"><div id="igs-text">木门在风中合拢。</div></div>');
    hud.setEventStageOverlay(getOverlay());
    hud.setReaderLastPage(true, { messageId: 3 });
    assert.match(doc.querySelector('[data-sh-event-dock="conclusion"]').textContent, /返回探险/);
    await new Promise(resolve => setTimeout(resolve, 3100));
    await until(() => outcomes.length);
    assert.equal(outcomes.length, 1);
    assert.equal(outcomes[0].outcomeText, '门后的脚步渐渐远了。');
    assert.deepEqual(outcomes[0].detailLines, ['消除了疑虑', '队伍重整']);
    assert.equal(api.spirePanel.isOpen(), true);
    const view = await api.replayCampWithDrafts();
    assert.equal(view.preview.expeditions.byId.run.status, 'active');
    assert.equal(view.pendingOps.filter(op => op.op === 'spire-story-settle').length, 1);
});
