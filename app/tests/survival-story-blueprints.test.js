import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { composeTurnInput } from '../src/survival/turn-composer.js';
import { replayJournal, replayWithPendingDrafts, parseEventChoiceSegment } from '../src/survival/turn-journal/replay.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { resolveStoryBlueprintOffer, storyBlueprintChoices, applyStoryBlueprintPick } from '../src/survival/story-blueprints.js';
import { RECIPES, V2_BUILDING_CATALOG, isBuildingUnlocked, isRecipeUnlocked } from '../src/survival/industry-engine.js';
import { BACKBONE_TECH_TREE, createInitialTechState, injectResearchProgress } from '../src/survival/tech-zeitgeist-engine.js';
import { importCustomLibraryPayload } from '../src/survival/blueprint-compiler.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'story' };
const spawn = { v: 1, op: 'event-spawn', eventId: 'gate', day: 1, kind: 'anomaly', title: '旧机床',
    badgeLabel: '机床', summary: '检修旧机床。', choices: [{ id: 'finish', label: '回收' }] };
const marker = { v: 1, op: 'event-afterword', eventId: 'gate' };
const settle = { v: 1, op: 'event-resolve', eventId: 'gate', choiceId: 'finish', remember: true };
const pick = { v: 1, op: 'event-blueprint-pick', eventId: 'gate', candidateId: 'tech:eng_manual_salvage' };
const body = '齿轮重新转动。[surv:event-resolve|gate|从机柜中取出图纸|蓝图:科技]';
function turn(ordinal, ops, text = '') {
    const result = composeTurnInput({ playerText: '检查机床。', ops });
    assert.equal(result.ok, true);
    return { ordinal, turnId: `t${ordinal}`, parentTurnId: ordinal === 1 ? null : `t${ordinal - 1}`, input: result.input, body: text };
}
const initial = turn(1, [start, spawn]);
const offer = state => state.events.byId.gate.blueprintOffer;
const resolve = proposal => replayJournal([initial, turn(2, [marker], `[surv:event-resolve|gate|结案|${proposal}]`)], config);

test('只认结案提议，不接受正文关键词、自由标签、伪造数值或非本事件回执', () => {
    for (const [ops, text] of [[[], body], [[marker], '获得蓝图:科技[surv:blueprint|科技]'],
        [[marker], '[surv:event-resolve|gate|发现蓝图:科技]'], [[{ ...marker, eventId: 'other' }], body],
        [[marker, { v: 1, op: 'event-ignore', eventId: 'gate' }], body],
        [[marker, { v: 1, op: 'combat-report', combatId: 'fight', reportId: 'report', outcome: 'victory' }], body],
        [[marker, { v: 1, op: 'chronicle-add', kind: 'event', title: '失手', summary: '失手', chronicleId: 'check_1_gate',
            eventCheck: { eventId: 'gate', segmentIndex: 1, stat: 'int', dc: 12, roll: 1, modifier: 0, passed: false } }], body]]) {
        assert.equal(offer(replayJournal([initial, turn(2, ops, text)], config)), undefined, text);
    }
    for (const bad of ['图纸', '蓝图|999', '奖励蓝图', '蓝图:科技|eng_automated_lines', '蓝图:科技<99>']) assert.equal(offer(resolve(bad)), undefined);
    const fallback = offer(resolve('蓝图'));
    assert.deepEqual(offer(resolve('蓝图:不存在')), fallback);
    assert.deepEqual(offer(resolve('蓝图:科技+999')), fallback);
    assert.deepEqual(fallback.candidates.map(c => c.kind), ['tech', 'recipe', 'building']);
    assert.equal(fallback.candidates[0].id, pick.candidateId);
    assert.equal(validateOp({ ...pick, boostPoints: 900 }).reason, 'unknown-field');
});

test('预制末栏与正文同价，先到的结案获胜；草稿、正式回放完全相同，只能领取一次', () => {
    const { presetEffectsSpec } = parseEventChoiceSegment('settle::回收::检查::取得图纸::蓝图:科技');
    const op = { ...settle, presetEffectsSpec };
    const history = [initial, turn(2, [op, marker], body.replace('科技', '建筑'))];
    const state = replayJournal(history, config);
    assert.deepEqual(offer(state), offer(resolve('蓝图:科技')));
    const draft = replayWithPendingDrafts(history, [pick], config);
    assert.deepEqual(draft.pendingRejected, []);
    const committed = replayJournal([...history, turn(3, [pick])], config);
    assert.deepEqual(offer(draft.preview), offer(committed));
    assert.deepEqual(draft.preview.tech, committed.tech);
    assert.equal(committed.tech.progressById.eng_manual_salvage, 12);
    const replay = replayWithPendingDrafts(history, [{ ...pick, candidateId: 'tech:eng_automated_lines' }, pick, pick], config);
    assert.deepEqual(replay.pendingRejected.map(r => r.reason), ['invalid-blueprint-choice', 'no-blueprint-offer']);
    assert.equal(replay.preview.tech.progressById.eng_manual_salvage, 12);
    assert.deepEqual(replay.authoritative.tech.progressById, {});
});

test('所有有科技门槛的目录项均有图纸；只代替基础科技，不代替等级科技', () => {
    for (const [kind, catalog] of [['building', V2_BUILDING_CATALOG], ['recipe', RECIPES]]) {
        for (const row of catalog.filter(x => x.requiredTechId)) {
            assert.equal(row.requiredBlueprintId, `bp_${kind === 'building' ? 'building_' : ''}${row.id}`);
        }
        const state = resolve(kind === 'building' ? '蓝图:建筑' : '蓝图:配方');
        const chosen = offer(state).candidates[0];
        assert.equal(chosen.kind, kind);
        const def = catalog.find(d => d.id === chosen.targetId);
        const unlocked = kind === 'building' ? isBuildingUnlocked : isRecipeUnlocked;
        assert.equal(unlocked(def, state), false);
        assert.ok(applyStoryBlueprintPick(state, { ...pick, candidateId: chosen.id }).ok);
        assert.equal(unlocked(def, state), true);
        assert.deepEqual(state.tech.unlockedIds, []);
        assert.deepEqual(state.tech.unlockedBlueprints, [def.requiredBlueprintId]);
    }
    const gen = V2_BUILDING_CATALOG.find(row => row.levels[1]?.requires?.techId === 'eng_biogas_wind');
    const state = { tech: { unlockedBlueprints: [gen.requiredBlueprintId], unlockedIds: [] } };
    assert.equal(isBuildingUnlocked(gen, state), true);
    assert.equal(isBuildingUnlocked(gen, state, gen.levels[1]), false);
});

test('四个纪元窗口有上下界，已取图纸排除；池剩 2、1、0 张时不越级补发', () => {
    for (const era of [1, 2, 3, 4]) {
        const state = resolve('蓝图');
        state.tech.era = era;
        for (const proposal of ['蓝图:科技', '蓝图:建筑', '蓝图:配方', '蓝图:战术卡']) {
            const ev = {};
            resolveStoryBlueprintOffer(state, ev, { proposal });
            const rows = ev.blueprintOffer.candidates;
            assert.equal(rows.length, 3);
            assert.equal(new Set(rows.map(r => r.id)).size, 3);
            assert.ok(rows.every(c => c.era >= era && c.era <= Math.min(era + 1, 4)));
        }
    }
    const state = resolve('蓝图');
    state.tech.unlockedIds = BACKBONE_TECH_TREE.map(n => n.id).filter(id => id !== 'eng_automated_lines');
    state.tech.unlockedBlueprints = ['bp_assemble_core_cell'];
    const event = {};
    resolveStoryBlueprintOffer(state, event, { proposal: '蓝图' });
    assert.deepEqual(event.blueprintOffer.candidates.map(c => c.kind), ['tech', 'card']);
    state.tech.unlockedIds.push('eng_automated_lines');
    for (const remaining of [1, 0]) {
        assert.equal(storyBlueprintChoices(state, event).length, remaining);
        const empty = {};
        resolveStoryBlueprintOffer(state, empty, { proposal: '蓝图' });
        assert.equal(empty.blueprintOffer, undefined);
        state.customRegistry.cards.bp_card_bash_4 = { id: 'bp_card_bash_4' };
    }
});

test('过期项拒领保留余项，不补发；全部失效关闭', () => {
    const state = resolve('蓝图');
    const event = state.events.byId.gate;
    const original = structuredClone(offer(state));
    state.tech.unlockedIds.push('eng_manual_salvage');
    assert.equal(applyStoryBlueprintPick(state, pick).reason, 'invalid-blueprint-choice');
    assert.deepEqual(offer(state), original);
    const left = storyBlueprintChoices(state, event);
    assert.ok(left.length && left.length < 3);
    const alternative = structuredClone(state);
    assert.ok(applyStoryBlueprintPick(alternative, { ...pick, candidateId: left[0].id }).ok);
    state.tech.unlockedBlueprints.push(...left.map(row => row.blueprintId));
    assert.deepEqual(storyBlueprintChoices(state, event), []);
    assert.deepEqual(offer(state), original);
});

test('研究注入按成本精算，完成移出队列、不溢出、不替换无关在研项目', () => {
    const tech = createInitialTechState();
    tech.activeTechId = 'eco_rain_filter';
    for (const [id, amount] of [['eng_manual_salvage', 12], ['eng_dc_microgrid', 18], ['eng_biogas_wind', 30]]) {
        assert.equal(injectResearchProgress(tech, id).boostPoints, amount);
        tech.unlockedIds.push(id);
    }
    tech.progressById.eng_precision_machining = 75;
    tech.queue = ['eng_precision_machining', 'mil_melee_forging'];
    const result = injectResearchProgress(tech, 'eng_precision_machining');
    assert.equal(result.boostPoints, 15);
    assert.equal(tech.progressById.eng_precision_machining, 90);
    assert.equal(tech.activeTechId, 'eco_rain_filter');
    assert.deepEqual(tech.queue, ['mil_melee_forging']);
    assert.equal(injectResearchProgress(tech, 'eng_precision_machining').reason, 'already_unlocked');
    assert.equal(injectResearchProgress(tech, 'unknown').reason, 'unknown_tech');
});

test('科技草案、图鉴、非原子直写和遗物衍生协议均不能注册节点', () => {
    const blueprint = { kind: 'custom_tech', id: 'old', name: '伪造科技' };
    assert.deepEqual(importCustomLibraryPayload([blueprint]).blueprints, []);
    const op = { v: 1, op: 'custom-blueprint-register', blueprint };
    const result = replayWithPendingDrafts([initial], [op, { ...op, kind: 'tech' },
        { v: 1, op: 'relic-reverse', mode: 'derived_tech' }, { v: 1, op: 'relic-reverse', customTechBlueprint: blueprint }], config);
    assert.equal(result.pendingRejected.length, 4);
    assert.deepEqual(result.preview.customRegistry.byId, {});
    assert.equal(Object.hasOwn(result.preview.tech, 'derivedNodes'), false);
});

test('遗物草稿即使指定了合法研究目标，也必须拒收衍生模式和已删除字段', () => {
    const op = { v: 1, op: 'relic-reverse', targetTechId: 'eng_manual_salvage' };
    const result = replayWithPendingDrafts([initial], [
        { ...op, mode: 'derived_tech' }, { ...op, customTechBlueprint: { id: 'old' } },
    ], config);
    assert.deepEqual(result.pendingRejected.map(r => r.reason), ['invalid-field-value', 'unknown-field']);
    assert.deepEqual(result.pendingAccepted, []);
    assert.deepEqual(result.preview.tech, result.authoritative.tech);
    const valid = replayWithPendingDrafts([initial], [op], config);
    assert.deepEqual(valid.pendingRejected, []);
    assert.equal(valid.preview.tech.progressById.eng_manual_salvage, 12);
});

test('事件派发仍在草稿中结案：真实段落提交带入派发，候选不丢不重复', async t => {
    const { window: win } = new JSDOM('<!doctype html><div id="chat"></div>', { url: 'http://localhost/' });
    const scope = { sessionId: 'gate', branchId: 'main' };
    const turns = [turn(1, [start], '营火点燃。')];
    win.SillyTavern = { getContext: () => ({ chatId: 'gate', name1: '林野', chat: [] }) };
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    win.scrollTo = () => {};
    win.AutoCardUpdaterAPI = {
        async submitZeroLayerConcurrent() { return { ok: true, ...scope, body }; },
        async commitZeroLayerPreparedTurn({ input, body }) {
            const ordinal = turns.length + 1, turnId = `t${ordinal}`;
            turns.push({ turnId, ordinal, body, input, parentTurnId: turns.at(-1).turnId });
            return { ok: true, turnId, ordinal };
        },
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: { protocolVersion: 1, ...scope,
                carrierRef: { carrierId: 'c0', swipeId: 0 }, revision: turns.length,
                headTurnId: turns.at(-1).turnId, currentBody: turns.at(-1).body, status: 'published', snapshotToken: `s${turns.length}` } }; },
            async readHistory() { return { ok: true, value: { items: [...turns], hasMore: false, nextCursor: null } }; },
            subscribe() { return () => {}; },
        },
    };
    const api = bootstrapSurvivalIGS({ global: win, indexedDB: null, startupDelayMs: 0, autoAttachMagicWand: false,
        survivalConfig: config, autoEnterSurvivalUi: false, autoAttachExplorationPill: false });
    t.after(async () => { await api.shutdown(); win.close(); });
    const view = await api.replayCampWithDrafts();
    assert.ok((await api.draftsStore.enqueueOp(view.scope, spawn)).ok);
    assert.equal(view.authoritative.events.byId.gate, undefined);
    await api.segmentRunner.start('camp-event', 'gate', { title: spawn.title, playerText: '检查机床。', meta: { linkedEventId: 'gate' } });
    const opened = await api.openImmersiveCampEvent('opening', 'gate');
    assert.ok(opened.ok, opened.reason);
    const after = await api.replayCampWithDrafts({ force: true });
    assert.equal(offer(after.authoritative).candidates.length, 3);
    assert.deepEqual(offer(after.preview), offer(after.authoritative));
    assert.equal(after.pendingOps.filter(o => o.op === 'event-spawn').length, 0);
    const repeated = replayJournal([...turns, turn(turns.length + 1, [marker], body.replace('科技', '建筑'))], config);
    assert.deepEqual(offer(repeated), offer(after.authoritative));
    assert.equal(repeated.eventCallbacks.length, 1);
});
