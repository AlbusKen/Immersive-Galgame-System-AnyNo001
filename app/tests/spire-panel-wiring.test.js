import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createCampEventDirector } from '../src/survival/camp-event-director.js';
import { directorReply, emptyDirectorContext } from './survival-director-fixture.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { applyExpeditionDepart, applySpireOp } from '../src/survival/expedition-planner.js';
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

test('尖塔转屏按新地图高度定位选中节点，关闭后不再调整滚动位置', async t => {
    const { window } = new JSDOM('<body></body>');
    const panel = createSpirePanel({ global: window, replayState: () => ({ preview: replay([start, depart]), config }) });
    t.after(() => { panel.destroy(); window.close(); });
    await panel.open();
    const map = window.document.querySelector('#igs-survival-spire-panel .map');
    Object.defineProperty(map, 'clientHeight', { value: 500 });
    Object.defineProperty(map.querySelector('.chosen'), 'offsetTop', { value: 800 });
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(map.scrollTop, 470);
    panel.close();
    map.scrollTop = 0;
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(map.scrollTop, 0);
});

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

for (const [label, health, legacy, expected, rowHp = expected] of [
    ['数字伤势', { injury: 30 }, false, max => Math.round(max * 0.7)],
    ['只有伤口', { wounds: [{ label: '轻伤' }] }, false, max => max - 8],
    ['旧档补建成员', { injury: 30, wounds: ['轻伤'] }, true, max => Math.round(max * 0.7)],
    ['旧档战损', { injury: 30, hp: 33, maxHp: 82 }, true, () => 33],
    ['战报回写', { injury: 30, hp: 41, maxHp: 82, wounds: ['轻伤'] }, false, () => 41],
    ['零血回写仍显示倒地，开战按伤势换算', { injury: 30, hp: 0, maxHp: 82 }, false, max => Math.round(max * 0.7), () => 0],
]) {
    test(`带伤出发：${label}（尖塔队员行与开战血量）`, async t => {
        const preview = replay([start]);
        if (legacy) delete preview.survivors.byId.lead;
        const profile = legacy ? preview.protagonist : preview.survivors.byId.lead;
        Object.assign(profile, health);
        // 不携带物资，避免倒地成员的零负重上限干扰生命值测试。
        assert.ok(applyExpeditionDepart(preview, config, { ...depart, carriedSupplies: {} }, { sessionId: 'spire' }).ok);
        const protagonist = preview.survivors.byId.lead;
        const dom = new JSDOM('<!doctype html><body></body>');
        const panel = createSpirePanel({ global: dom.window, replayState: () => ({ preview, config }) });
        t.after(() => { panel.close(); dom.window.close(); });
        await panel.open();
        const max = health.maxHp || 100;
        const row = dom.window.document.querySelector('.member').title;
        const session = createSurvivalCombatSession({ combatId: 'spire_wounded', kind: 'expedition', protagonist });
        assert.ok(session.start().ok);
        const hero = session.state().battle.units.hero;
        assert.deepEqual([row.endsWith(` ${rowHp(max)} / ${max}`), hero.hp], [true, expected(hero.maxHp)], row);
        assert.equal(protagonist.hp, health.hp);
        if (health.wounds) assert.deepEqual(protagonist.wounds, health.wounds);
    });
}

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
            return { ...scope, ok: true, body: `门开了。${extra}[surv:event-choices|木屋|探险|settle::取走::检查::背上包裹。|settle::追问::问路::认出路标。|settle::绕行::绕开木屋::避开了守卫。]` };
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
        // 剧情结案会推进时段。固定来电骰未命中，副请求仍走同一通道，便于检测多余请求。
        campEventDirector: createCampEventDirector({
            ...emptyDirectorContext,
            random: () => 0.9,
            secondaryLlm: { request: (...args) => api.secondaryLlm.request(...args) },
            publish: (op, scope) => api.draftsStore.enqueueOp(scope, op),
        }),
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
const storyEffects = { stamina: 7, hp: 5, points: 15, reward: 'weapon', rarity: 'rare', bagItems: ['smoke_bomb'] };
function storyModels(ctx) {
    const event = directorReply();
    event.choices[0].cost = { scrap: 1 };
    event.choices[0].effects = storyEffects;
    const calls = ctx.calls = [];
    ctx.api.secondaryLlm.request = async (req, opts) => {
        calls.push({ req, key: opts.leaseKey });
        if (opts.leaseKey === 'spire-event-director') return JSON.stringify(event);
        if (opts.leaseKey === 'event-settlement') return JSON.stringify(JSON.parse(req.user).ending
            ? [{ effects: { points: 10 } }]
            : [{ effects: { bagItems: ['smoke_bomb'], points: 12, resources: { scrap: 2 } } }, { effects: { points: 10 } }, { effects: { stamina: 7 } }]);
        throw Error(opts.leaseKey);
    };
}

async function customStory(ctx, text = '走近商旅') {
    await until(() => ctx.doc.querySelector('.story-input input'));
    const input = ctx.doc.querySelector('.story-input input');
    input.value = text;
    input.dispatchEvent(new ctx.doc.defaultView.Event('input', { bubbles: true }));
    click(ctx.doc, 'story-custom');
}

async function walkToStory(ctx, custom = true) {
    const { api, doc } = ctx;
    if (!ctx.calls) storyModels(ctx);
    assert.ok((await api.openSpireMap()).ok);
    for (const floor of [3, 4, 5]) {
        if (floor === 5) assert.equal(api.segmentRunner.getState(storyId), null);
        click(doc, 'advance');
        await until(async () => (await api.replayCampWithDrafts()).preview.expeditions.byId.run.currentFloor === floor);
        await tick();
        await leaveRoom(doc);
    }
    if (custom) {
        await customStory(ctx);
        await until(() => ctx.getOverlay()?.mode === 'segment');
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
    assert.deepEqual(ctx.reader, [1, 2, 2]);
    assert.deepEqual(calls.map(c => c.expectedBranchId), ['old', 'main']);
    assert.deepEqual(calls.map(c => Object.hasOwn(c, 'skipTableBackfill')), [false, false]);
    assert.equal(calls[1].expectedSessionId, 'spire');
    assert.equal(ctx.requests.length, 1);
    assert.equal(ctx.turns.length, 2);
    assert.equal(ctx.api.spirePanel.isOpen(), false);
});

test('第05层踏入废土遭遇：导演出题写入 prefetch，事件窗展示同一道题', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    await walkToStory(ctx, false);
    await until(() => ctx.doc.querySelector('.story-choice, [data-spire-action="retry"]'));
    const body = ctx.doc.querySelector('.room-body')?.textContent;
    assert.equal(ctx.doc.querySelector('[data-spire-action="retry"]'), null, body);
    const { prefetch } = (await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run;
    assert.equal(ctx.calls.filter(c => c.key === 'spire-event-director').length, 1);
    assert.deepEqual([...ctx.doc.querySelectorAll('.story-choice span')].map(el => el.textContent),
        prefetch.event.choices.map(choice => choice.label));
});

test('第05层导演失败不放行，原地重试仍由导演出题，不改走模板奇遇', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    storyModels(ctx);
    const request = ctx.api.secondaryLlm.request;
    const failed = t.mock.method(ctx.api.secondaryLlm, 'request', async () => '');
    await walkToStory(ctx, false);
    await until(() => ctx.doc.querySelector('[data-spire-action="retry"]'));
    assert.deepEqual(failed.mock.calls.map(c => c.arguments[1].leaseKey), ['camp-chatter-director', ...Array(3).fill('spire-event-director')]);
    assert.equal(ctx.doc.querySelector('[data-choice="emergency"]'), null);
    assert.ok((await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory);
    ctx.api.secondaryLlm.request = request;
    click(ctx.doc, 'retry');
    await until(() => ctx.doc.querySelector('.story-choice'));
    assert.equal(ctx.calls[0].key, 'spire-event-director');
    assert.equal(ctx.requests.length, 0);
    click(ctx.doc, 'story-choice');
    await until(() => ctx.doc.querySelector('.story-next'));
    assert.equal((await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory, null);
});

function delayDirector(ctx) {
    storyModels(ctx);
    const request = ctx.api.secondaryLlm.request;
    const stalled = Promise.withResolvers();
    ctx.api.secondaryLlm.request = async (...args) => {
        const result = await request(...args);
        await stalled.promise;
        return result;
    };
    return stalled.resolve;
}

test('第05层等待在途导演，完成后展示预取的三项而非打开阅读器', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const release = delayDirector(ctx);
    await walkToStory(ctx, false);
    assert.match(ctx.doc.documentElement.textContent, /正在展开废土遭遇/);
    release();
    await until(() => ctx.doc.querySelector('.story-choice'));
    assert.equal(ctx.doc.querySelectorAll('.story-choice').length, 3);
    assert.deepEqual(ctx.calls.map(c => c.key), ['camp-chatter-director', 'spire-event-director']);
    assert.equal(ctx.requests.length, 0);
    assert.equal(ctx.reader.length, 0);
});

test('在途超时仍停在剧情层，原地重试接收迟到的导演题目，不重复提交', async t => {
    const ctx = runtime(t, beforeThirdFloor(), config, 100);
    const release = delayDirector(ctx);
    await walkToStory(ctx, false);
    await until(() => ctx.doc.querySelector('[data-spire-action="retry"]'));
    assert.match(ctx.doc.querySelector('.room-body').textContent, /生成超时/);
    assert.ok((await ctx.api.replayCampWithDrafts()).preview.expeditions.byId.run.pendingStory);
    assert.equal(ctx.turns.length, 1);
    click(ctx.doc, 'retry');
    release();
    await customStory(ctx);
    await until(() => ctx.reader.length === 2);
    assert.equal(ctx.calls.filter(call => call.key === 'spire-event-director').length, 1);
    assert.equal(ctx.requests.length, 1);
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

test('第3/8层只预取题目，5/10层自定义后接入阅读器、行囊和结算回切', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    storyModels(ctx);
    const { api, doc, requests, turns, reader, outcomes, getOverlay } = ctx;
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
    assert.equal(ctx.calls.filter(c => c.key === 'spire-event-director').length, 1);
    assert.equal(requests.length, 0);
    assert.equal(turns.length, 1);
    await advance(4);
    assert.equal(api.segmentRunner.getState(storyId), null);
    await advance(5);
    await customStory(ctx);
    await until(() => reader.length === 2);
    assert.equal(requests[0].opts.previewOnly, true);
    assert.match(requests[0].opts.turnPrompts.map(p => p.content).join(''), /战损.*scrap/s);
    assert.equal(requests.length, 1);
    assert.equal(api.spirePanel.isOpen(), false);
    const custom = await api.submitReaderInput('打开铁柜');
    assert.equal(custom.ok, true, JSON.stringify(custom));
    assert.deepEqual(reader, [1, 2, 3]);
    assert.deepEqual((await api.replayCampWithDrafts()).preview.expeditions.byId.run.bagItems.map(i => i.name), ['铁牌']);
    const settle = () => getOverlay().onSubmitAction({ kind: 'choice', choiceIdx: 0 });
    assert.equal((await settle()).ok, true);
    const { preview } = await api.replayCampWithDrafts();
    const run = preview.expeditions.byId.run;
    assert.equal(run.pendingStory, null);
    assert.deepEqual(run.bagItems.map(i => i.name), ['铁牌', '烟雾遮蔽弹']);
    assert.ok(Object.values(preview.survivors.byId).some(s => s.name === '阿林'));
    assert.equal(api.spirePanel.isOpen(), true);
    assert.equal(outcomes[0].outcomeText, '背上包裹。');
    assert.ok(outcomes[0].chips.some(c => c.label === '生存积分 +12'));
    assert.ok(outcomes[0].chips.some(c => c.label === '废铁 +2'));
    const ledger = await api.combatServices.getLedger().effectiveState({ raw: true, includePendingRewards: true });
    assert.ok(ledger.ok && ledger.characters.size, JSON.stringify({ reason: ledger.reason, diagnostics: ledger.diagnostics, count: ledger.characters?.size }));
    doc.querySelector('[data-node-id="f6_1"]').click();
    await advance(6);
    await advance(7);
    await advance(8);
    await until(() => ctx.calls.filter(call => call.key === 'spire-event-director').length === 2);
    assert.equal(requests.length, 2);
    assert.equal(turns.length, 3);
    await advance(9);
    assert.equal(api.segmentRunner.getState('spire_run_f10_0'), null);
    await advance(10);
    await customStory(ctx);
    await until(() => reader.length === 5);
    assert.equal((await settle()).ok, true);
    assert.equal((await api.replayCampWithDrafts()).preview.expeditions.byId.run.status, 'returned');
    assert.equal(api.spirePanel.isOpen(), false);
    assert.equal(outcomes.length, 2);
    assert.equal(requests.length, 3);
});

test('单人读档在第5层无预取时重试导演，提交失败可重试，不重复提交正文', async t => {
    const ops = [...beforeThirdFloor(), move('f3_0'), { ...move('f3_0'), optionId: 'leave' },
        move('f4_0'), { ...move('f4_0'), optionId: 'rest' }, move('f5_0')];
    const ctx = runtime(t, ops);
    storyModels(ctx);
    const { api, doc, reader, requests, turns } = ctx;
    const host = doc.defaultView.AutoCardUpdaterAPI;
    const commit = host.commitZeroLayerPreparedTurn;
    host.commitZeroLayerPreparedTurn = async () => ({ ok: false, message: '连接超时' });
    await api.openSpireMap();
    assert.equal(requests.length, 0);
    assert.ok(doc.querySelector('[data-spire-action="retry"]'));
    click(doc, 'retry');
    await customStory(ctx);
    await until(() => ctx.getOverlay()?.mode === 'failed');
    assert.equal(turns.length, 1);
    host.commitZeroLayerPreparedTurn = commit;
    await ctx.getOverlay().onRetry();
    assert.deepEqual(reader, [1, 2]);
    assert.equal(requests.length, 1);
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

test('尖塔剧情房从开篇起仅后台引导节奏，超出四段仍可继续行动', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    const { segmentPacingGuide } = await import('../src/survival/camp-event-runner.js');
    const fixed = segmentPacingGuide('spire', 1).match(/预设选项全部为当场结案.*\n只有自定义输入.*开篇段禁止输出结案标签.*本段写完结局并输出当前目标的结案标签.*$/m)[0];
    for (let k = 1; k <= 5; k++) {
        if (k > 1) assert.equal((await ctx.api.submitReaderInput('继续探路')).ok, true);
        const { input, opts } = ctx.requests[k - 1];
        const prompt = opts.turnPrompts.find(p => p.id === 'igs-survival-spire');
        assert.equal(prompt.position, 'system');
        assert.ok(prompt.content.includes(k === 1 ? '本事件预计约 4 段内收束（当前第 1 段）。本段就把矛盾推到需要营长表态的节点，不要只写铺垫' : k < 4 ? '已接近预期篇幅' : '已超出预期篇幅'));
        const guide = prompt.content;
        assert.ok(guide.includes(fixed));
        assert.doesNotMatch(guide, /advance::/);
        assert.match(guide, /固定给出 3 个 settle::.*预写结果不超过 100 字.*其中一项可替换为 combat::/);
        const example = guide.match(/\[surv:event-choices\|[^\]]+\]/)[0];
        assert.equal(example.match(/\|settle::/g).length, 3);
        assert.doesNotMatch(guide, /50~100/);
        if (k > 1) assert.match(guide, /正文照常写出完整结局.*供结局弹窗使用的 60–120 字结局叙述/);
        if (k === 1) assert.doesNotMatch(guide, /\[surv:(event-resolve|exp-return)\|/);
        assert.doesNotMatch(input + ctx.turns.at(-1).body + renderEventStageDockHtml(ctx.getOverlay()) + ctx.getOverlay().title, /本事件预计|预期篇幅|推荐|建议|最佳/);
    }
});

test('自动结案：尖塔自然结案，末页停留后回地图并呈现结果栏的房间结局', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const { doc, api, getOverlay, outcomes } = ctx;
    await walkToStory(ctx);
    await until(() => ctx.reader.length);
    const host = doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    host.submitZeroLayerConcurrent = async (...args) => ({ ...await submit(...args),
        body: `木门在风中合拢。[surv:res|scrap|+1][igs-fx:item|获得|烟雾遮蔽弹|铁罐|道具|稀有][surv:exp-return|${storyId}|离开木屋]` });
    const request = t.mock.method(api.secondaryLlm, 'request', async () =>
        JSON.stringify([{ effects: { points: 10, resources: { scrap: 1 }, bagItems: ['smoke_bomb'] } }]));
    assert.doesNotMatch(renderEventStageDockHtml(getOverlay()), /收束|conclude-event|返回探险/);
    await api.submitReaderInput('离开木屋');
    assert.equal(request.mock.callCount(), 1);
    assert.equal(JSON.parse(request.mock.calls[0].arguments[0].user).ending, '离开木屋');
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
    assert.equal(outcomes[0].outcomeText, '离开木屋');
    assert.equal(request.mock.callCount(), 1);
    assert.equal(ctx.requests.length, 2);
    assert.equal(ctx.turns.length, 3);
    assert.ok(ctx.requests[1].opts.turnPrompts.find(p => p.id === 'igs-survival-spire').content.includes(`[surv:exp-return|${storyId}|`));
    assert.equal(getOverlay(), null);
    assert.equal(api.spirePanel.isOpen(), true);
    const view = await api.replayCampWithDrafts();
    assert.equal(view.preview.expeditions.byId.run.status, 'active');
    assert.equal(view.preview.expeditions.byId.run.pendingStory, null);
    assert.equal(view.pendingOps.some(op => op.op === 'expedition-return'), false);
    assert.equal(view.pendingOps.filter(op => op.op === 'spire-story-settle').length, 1);
    assert.equal(view.preview.expeditions.byId.run.spireRewards.at(-1).points, 10);
    const effects = view.pendingOps.find(op => op.op === 'spire-story-settle').settlement.effects;
    assert.deepEqual(effects.bagItems, []);
    assert.deepEqual(effects.resources, {});
    assert.deepEqual(view.preview.expeditions.byId.run.bagItems.map(item => item.name), ['烟雾遮蔽弹']);
    assert.doesNotMatch(ctx.turns.at(-1).input, /event-resolve/);
});

test('剧情房关闭能重入；预设在地图零请求结算体力、生命、行囊、奖励与积分，重放一致', async t => {
    const ctx = runtime(t, beforeThirdFloor());
    const { api, doc, turns, reader, requests } = ctx;
    await walkToStory(ctx, false);
    const before = (await api.replayCampWithDrafts()).preview;
    const event = before.expeditions.byId.run.prefetch.event;
    const lead = before.survivors.byId.lead;
    assert.equal(doc.querySelector('.story-sheet p').textContent, event.summary);
    assert.deepEqual([...doc.querySelectorAll('.story-choice span')].map(el => el.textContent), event.choices.map(c => c.label));
    assert.match(doc.querySelector('.story-choice').textContent, /体力 −7 · 生命 −5% · 废铁 −1/);
    assert.doesNotMatch(doc.querySelector('.story-choice').textContent, /积分|烟雾遮蔽弹|武器/);
    const requestCount = ctx.calls.length;
    click(doc, 'story-close');
    assert.equal(doc.querySelector('.story-sheet'), null);
    click(doc, 'advance');
    await until(() => doc.querySelector('.story-choice'));
    click(doc, 'story-choice');
    await until(() => doc.querySelector('.story-next'));
    assert.match(doc.querySelector('.story-sheet p').textContent, /商旅.*生存积分 \+15/);
    click(doc, 'story-next');
    await until(() => !doc.querySelector('.story-sheet'));
    assert.equal(api.spirePanel.isOpen(), true);
    assert.equal(ctx.calls.length, requestCount);
    assert.deepEqual([reader.length, requests.length, turns.length], [0, 0, 1]);
    const view = await api.replayCampWithDrafts();
    const run = view.preview.expeditions.byId.run;
    assert.equal(run.pendingStory, null);
    assert.deepEqual(view.pendingOps.filter(o => o.op === 'spire-story-settle').map(o => o.settlement.effects), [storyEffects]);
    const after = view.preview.survivors.byId.lead;
    assert.equal(after.stamina, lead.stamina - 7);
    assert.equal(after.hp, Math.round((lead.hp ?? 100) - after.maxHp * .05));
    assert.equal(run.spireRewards.at(-1).points, 15);
    assert.equal(run.bagItems.length, 2);
    assert.equal(run.bagItems[0].recipeId, 'smoke_bomb');
    assert.deepEqual(run.bagItems[1].reward, spireReward('weapon', `${run.seed}|f5_0`, 0, 'rare'));
    const replayed = replay([...beforeThirdFloor(), ...view.pendingOps]);
    assert.deepEqual(replayed.expeditions.byId.run.bagItems, run.bagItems);
    assert.deepEqual(replayed.expeditions.byId.run.spireRewards, run.spireRewards);
    assert.deepEqual([replayed.survivors.byId.lead.stamina, replayed.survivors.byId.lead.hp], [after.stamina, after.hp]);
});

test('旧剧情结算仍能重放；打包一次，体力或生命不足不扣账不推进，拒绝错误结构', () => {
    const route = [...beforeThirdFloor(), move('f3_0'), { ...move('f3_0'), optionId: 'leave' },
        move('f4_0'), { ...move('f4_0'), optionId: 'rest' }, move('f5_0')];
    const old = { op: 'spire-story-settle', v: 1, expId: 'run', nodeId: 'f5_0', items: ['铜匙'], resources: { scrap: 1 }, outcomeText: '旧日志' };
    assert.ok(validateOp(old).ok);
    const original = replay([...route, old]).expeditions.byId.run;
    assert.equal(original.pendingStory, null);
    assert.equal(original.storyLogs.at(-1), '旧日志');
    assert.deepEqual(original.bagItems.map(i => i.name), ['铜匙']);
    const op = { ...old, settlement: { cost: {}, effects: storyEffects } };
    assert.ok(validateOp(op).ok);
    assert.equal(validateOp({ ...old, settlement: { effects: { bagItems: [1] } } }).ok, false);
    const current = replay([...route, op]).expeditions.byId.run;
    assert.equal(current.bagLoot.scrap, original.bagLoot.scrap);
    assert.equal(current.bagItems.length, 3);
    for (const vitals of [{ stamina: 6 }, { injury: 95 }]) {
        const state = replay(route);
        Object.assign(state.survivors.byId.lead, vitals);
        const previous = structuredClone(state);
        assert.deepEqual(applySpireOp(state, config, op, () => assert.fail('不应推进')),
            { ok: false, reason: 'spire-exhausted', message: '体力或生命不足' });
        assert.deepEqual(state, previous);
    }
});

test('尖塔正文与导演只带小队经历，编码只带文案；连续自定义保留阅读器，遮罩三态与重试', async t => {
    const note = (chronicleId, title, who) => ({ v: 1, op: 'chronicle-add', chronicleId, title, summary: `${title}记录`, participants: [who] });
    const ctx = runtime(t, [...beforeThirdFloor(), note('route', '小队航线', 'lead'), note('base', '留守秘闻', 'm1'),
        note('spy', '营地暗线', 'lead')]);
    const { api, doc, requests, turns, getOverlay, reader } = ctx;
    await walkToStory(ctx, false);
    const director = ctx.calls.find(c => c.key === 'spire-event-director').req;
    assert.deepEqual(director.recall.participants, ['林野']);
    assert.doesNotMatch(JSON.stringify(director), /留守秘闻|暗线/);
    const host = doc.defaultView.AutoCardUpdaterAPI;
    const submit = host.submitZeroLayerConcurrent;
    const bodyGate = Promise.withResolvers(), codeGate = Promise.withResolvers();
    host.submitZeroLayerConcurrent = async (...args) => { await bodyGate.promise; return submit(...args); };
    const request = api.secondaryLlm.request;
    api.secondaryLlm.request = async (...args) => { await codeGate.promise; return request(...args); };
    await customStory(ctx);
    await until(() => getOverlay()?.phase === 'generating');
    assert.deepEqual(reader, [1]);
    assert.equal(api.spirePanel.isOpen(), false);
    bodyGate.resolve();
    await until(() => getOverlay()?.phase === 'encoding');
    assert.equal(turns.length, 1);
    const opts = requests[0].opts;
    const prompts = opts.turnPrompts.map(p => p.content).join('\n');
    assert.match(prompts, /实际参与人数：共 1 人（仅主角「林野」独行/);
    assert.match(prompts, /小队航线/);
    assert.doesNotMatch(prompts, /留守秘闻|暗线|内鬼|hiddenRoles/);
    assert.equal(opts.dbAssist.hybridRecall, false);
    assert.equal(Object.hasOwn(opts, 'skipTableBackfill'), false);
    codeGate.resolve();
    await until(() => getOverlay()?.mode === 'segment');
    assert.deepEqual(reader, [1, 2]);
    const encoded = ctx.calls.find(c => c.key === 'event-settlement').req;
    assert.match(encoded.system, /effects.stamina/);
    assert.deepEqual(JSON.parse(encoded.user).participants, ['lead']);
    assert.doesNotMatch(JSON.stringify(encoded), /门开了|小队航线|recall|留守秘闻/);
    const prev = (await api.replayCampWithDrafts()).preview.expeditions.byId.run;
    const invalid = t.mock.method(api.secondaryLlm, 'request', async () => '[]');
    const failed = await api.submitReaderInput('打开铁柜');
    assert.equal(failed.ok, false);
    assert.equal(invalid.mock.callCount(), 3);
    assert.equal(getOverlay().mode, 'failed');
    assert.ok(getOverlay().spire && getOverlay().onAbandon);
    assert.deepEqual(reader, [1, 2]);
    assert.equal(api.spirePanel.isOpen(), false);
    assert.equal(turns.length, 2);
    const view = await api.replayCampWithDrafts();
    assert.deepEqual(view.preview.expeditions.byId.run, prev);
    assert.ok(!view.pendingOps.some(o => o.op === 'spire-story-settle'));
    invalid.mock.restore();
    await getOverlay().onRetry();
    assert.equal(getOverlay().mode, 'segment');
    assert.deepEqual(reader, [1, 2, 3]);
    assert.deepEqual((await api.replayCampWithDrafts()).preview.expeditions.byId.run.bagItems.map(i => i.name), ['铁牌']);
});

test('尖塔遮罩在非末页也展示波形，编码失败原位重试或放弃，重试后退场', async t => {
    const { createSurvivalIgsHud } = await import('../src/visual/survival/survival-igs-hud.js');
    const dom = new JSDOM('<!doctype html><body><div id="igs-overlay" class="igs-mode-web"></div></body>');
    const hud = createSurvivalIgsHud({ global: dom.window });
    t.after(() => { hud.destroy(); dom.window.close(); });
    const doc = dom.window.document;
    const stage = { spire: true, eventId: storyId, mode: 'waiting' };
    hud.setEventStageOverlay(stage);
    hud.setReaderLastPage(false);
    const veil = doc.querySelector('.igs-spire-wait');
    assert.ok(veil.querySelector('.wave .primary'));
    assert.match(veil.textContent, /小队正在行动/);
    hud.setEventStageOverlay({ ...stage, phase: SEGMENT_PHASES.ENCODING });
    assert.match(veil.textContent, /编码中/);
    const failure = { ...stage, mode: 'failed', error: '结算编码未完成', onRetry: () => hud.setEventStageOverlay(stage),
        onAbandon: () => hud.setEventStageOverlay(null) };
    hud.setEventStageOverlay(failure);
    assert.deepEqual([...veil.querySelectorAll('button')].map(el => el.textContent), ['重试', '放弃']);
    veil.querySelector('button').click();
    await tick();
    assert.equal(veil.dataset.phase, 'generating');
    hud.setEventStageOverlay({ mode: 'segment', choices: [] });
    assert.equal(veil.isConnected, false);
    hud.setEventStageOverlay(failure);
    doc.querySelector('[data-sh-action="abandon-event"]').click();
    await tick();
    assert.equal(doc.querySelector('.igs-spire-wait'), null);
});

test('尖塔导演与正文共享主角和同队记忆；正文按场景召回纪要，召回失败仍可续写', async t => {
    const ops = beforeThirdFloor();
    ops[1] = { ...depart, squad: ['lead', 'm1'] };
    const note = (chronicleId, title, who) => ({ v: 1, op: 'chronicle-add', chronicleId, title, summary: title, participants: [who] });
    const ctx = runtime(t, [...ops, note('hero', '主角约定', 'lead'), note('partner', '队友见闻', 'm1'),
        note('base', '留守秘闻', 'm2'), note('hidden', '营地暗线', 'm1')]);
    const { api, doc, requests } = ctx;
    await walkToStory(ctx, false);
    const director = ctx.calls.find(c => c.key === 'spire-event-director').req;
    const names = ['林野', '老陶'];
    assert.deepEqual(director.recall.participants, names);
    assert.deepEqual(director.recall.entities.slice(0, 2), names);
    assert.match(JSON.stringify(director.recall.state.chronicles), /主角约定/);
    assert.match(JSON.stringify(director.recall.state.chronicles), /队友见闻/);
    assert.doesNotMatch(JSON.stringify(director), /留守秘闻|暗线|hiddenRoles/);
    const exp = (await api.replayCampWithDrafts()).preview.expeditions.byId.run;
    const node = exp.spireMap.floors.flat().find(n => n.id === 'f5_0');
    const entities = [...names, exp.destName, `第${node.floor}层`, node.title, exp.prefetch.event.title];
    const recall = t.mock.fn(async () => ({
        ok: true, value: { text: '两人曾走过石桥。', rows: [{ indexCode: 'bridge', participants: names }] },
    }));
    doc.defaultView.AutoCardUpdaterAPI.recallZeroLayerChronicles = recall;
    await customStory(ctx);
    await until(() => ctx.getOverlay()?.mode === 'segment');
    assert.equal(recall.mock.callCount(), 1);
    assert.deepEqual(recall.mock.calls[0].arguments[0], { query: entities.join(' '), entities,
        participants: names, count: 30, recentTurns: 2 });
    const { turnPrompts, dbAssist } = requests[0].opts;
    assert.equal(dbAssist.hybridRecall, false);
    assert.deepEqual(turnPrompts.filter(p => p.id === 'igs-survival-spire-chronicles'), [{
        id: 'igs-survival-spire-chronicles', position: 'system', role: 'system', content: '【召回纪要】\n两人曾走过石桥。',
    }]);
    assert.match(JSON.stringify(turnPrompts), /主角约定/);
    assert.match(JSON.stringify(turnPrompts), /队友见闻/);
    assert.doesNotMatch(JSON.stringify(turnPrompts), /留守秘闻|暗线|hiddenRoles/);
    recall.mock.mockImplementation(async () => { throw Error('召回失败'); });
    await api.submitReaderInput('打开铁柜');
    assert.equal(recall.mock.callCount(), 2);
    assert.equal(requests[1].opts.dbAssist.hybridRecall, false);
    assert.doesNotMatch(JSON.stringify(requests[1].opts.turnPrompts), /召回纪要|石桥|留守秘闻|暗线/);
    assert.equal(ctx.getOverlay().mode, 'segment');
});
