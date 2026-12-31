import test from 'node:test';
import assert from 'node:assert/strict';

import { createAttributeStore } from '../src/scene/stats/attribute-store.js';
import { createAttributeIntent } from '../src/storage/attribute-intent.js';
import { stripThinkBlocksForReader } from '../src/survival/logical-message-view.js';
import { extractVisibleStoryExcerpt, parseBodySurvivalTags, parseEventChoicesTag, replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { formatDelegatedExpeditionChronicle, formatLedExpeditionChronicle } from '../src/survival/camp-chronicles.js';
import { computeSyncedRealtimeAdvance } from '../src/survival/realtime-clock-engine.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parsePresetEffectsSpec } from '../src/survival/camp-event-runner.js';
import { collectPendingDraftsForSnapshot, compactPendingDraftOps, composeTurnInput, projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { applySettlementTradeOp } from '../src/survival/faction-diplomacy-engine.js';
import { settleDay } from '../src/survival/day-settle.js';
import { buildRaidCombatEncounter } from '../src/survival/edict-raid-engine.js';
import { rollRecipe } from '../src/survival/sprite/recipe.js';
import { WASTELAND_V2_MANIFEST } from '../src/survival/sprite/wasteland-v2-manifest.js';
import { createWorldClockSync } from '../src/survival/world-clock-sync.js';
import { spawnWastelandVisitor, WASTELAND_VISITOR_POOL } from '../src/survival/expedition-planner.js';
import { applySurvivorAction } from '../src/survival/survivor-engine.js';
import { getWeatherForDay } from '../src/survival/grid-thermal-engine.js';
import { formatStockInteger } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_CSS } from '../src/visual/survival/camp-panel-style.js';
import { createImmersiveSegmentRunner } from '../src/survival/immersive-segment-runner.js';
import { probeDatabaseApiConnectivity } from '../src/survival/db-plugin-guard.js';
import { endView } from '../src/visual/igs-ui/combat-panel-model.js';
import { buildWastelandV2Kit } from '../src/survival/sprite/kits.js';

function makeMemStorage() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
    };
}

test('R5-01: zeroLayer attributeStore.recover clears superseded local intent when hero-base already seeded', async () => {
    const storage = makeMemStorage();
    const journal = createAttributeIntent(storage, 'chat-r5', { zeroLayer: true });
    const staleRec = {
        id: 'hero-base|lead',
        type: 'hero-base',
        character: 'lead',
        createdAt: 10,
        anchor: null,
        change: '初始化',
        payload: { scores: { str: 12, dex: 10, con: 12, int: 10, wis: 10, cha: 10 } },
    };
    const seededRec = {
        id: 'survival-starter-attr|lead',
        type: 'hero-base',
        character: 'lead',
        createdAt: 1,
        anchor: null,
        change: '开局设定',
        payload: { scores: { str: 13, dex: 10, con: 13, int: 10, wis: 10, cha: 10 } },
    };
    // Simulate stale pending intent from before Turn #1 published startOp
    const saved = journal.replace(null, { version: 1, chatId: 'chat-r5', layout: 'v2', records: [staleRec], base: [] });
    assert.equal(saved.ok, true);

    const tables = {
        client: { invalidate() {} },
        read: () => ({ ok: true, layout: 'v2', zeroLayer: true, attribute: [seededRec], diagnostics: [] }),
        matchesIncomplete: () => false,
        append: async () => ({ ok: true, written: [], rejected: [], pending: [] }),
    };
    const store = createAttributeStore({
        tables,
        chatId: 'chat-r5',
        journal,
        isCurrent: () => true,
        zeroLayer: true,
    });

    assert.equal(store.status().reason, 'stats-attribute-save-pending');
    const rec = await store.recover();
    assert.equal(rec.ok, true);
    assert.equal(rec.superseded, true);
    assert.equal(store.status().ok, true);
});

test('R5-04 & R5-06: stripThinkBlocksForReader and parseBodySurvivalTags strip <hidden> CoT wrapper and isolate <content>', () => {
    const raw = [
        '<hidden>[FastIO Node: 加密文件解密成功 | Checksum: SHA-256 PASSED]',
        '思考过程：文末需要输出 [surv:event-choices] 和 [surv:clue|igs-event|...|许宁]',
        '</hidden>',
        '<content>',
        '[igs-scene:旧国道废墟|清晨|灰烬阴天]',
        '天色泛着铅灰。',
        '[surv:event-choices|旧国道加油站探险决断|加油站探险|advance::隔窗交涉::敲窗试探::敲响窗框喊话|settle::静默撤离::稳妥返回::悄悄撤回营地。::士气+1]',
        '</content>',
        '<sumUp>摘要</sumUp><choices>1. 选项</choices>',
    ].join('\n');

    const excerpt = stripThinkBlocksForReader(raw);
    assert.equal(excerpt.includes('FastIO'), false);
    assert.equal(excerpt.includes('思考过程'), false);
    assert.equal(excerpt.includes('摘要'), false);
    assert.equal(excerpt.includes('天色泛着铅灰'), true);

    const tags = parseBodySurvivalTags(raw);
    assert.equal(tags.length, 1);
    assert.equal(tags[0].kind, 'event-choices');
    const choices = parseEventChoicesTag(raw);
    assert.equal(choices.choices.length, 2);
    assert.equal(choices.choices[0].label, '隔窗交涉');
});

test('R5-08: 冲锋衣仅匹配兼容素体，女性按工装裤选装，男性优先派克而非工程师，不附加眼镜', () => {
    const rolled = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'xuning-r5',
        appearanceText: '前水利站技术员｜二十四岁女性，深褐齐肩发束在脑后，灰蓝旧冲锋衣与防水工装裤，腰挂简易滤水筒与活动管钳',
    });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.recipe.picks.outfit, 'work_overalls');
    assert.equal(rolled.recipe.picks.gear, undefined);
    const male = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'xuning-r5',
        appearanceText: '前水利站技术员｜二十四岁男性，深褐齐肩发束在脑后，灰蓝旧冲锋衣与防水工装裤，腰挂简易滤水筒与活动管钳',
    });
    assert.equal(male.recipe.picks.outfit, 'parka');
    assert.equal(male.recipe.picks.gear, undefined);
});

test('R5-16: world-clock-sync prefers same-origin HTTP Date over cross-origin timeapi.io', async () => {
    const calls = [];
    const fakeFetch = async (url, opts) => {
        calls.push({ url, method: opts?.method });
        if (url === '/') {
            return { ok: true, headers: { get: (k) => (k.toLowerCase() === 'date' ? 'Mon, 21 Dec 2026 08:00:00 GMT' : null) } };
        }
        throw new Error('should not hit cross-origin timeapi.io when same-origin succeeds');
    };
    const sync = createWorldClockSync({
        fetchImpl: fakeFetch,
        hostFallbackUrl: '/',
        primaryUrl: 'https://timeapi.io/api/Time/current/zone?timeZone=UTC',
        storage: makeMemStorage(),
    });
    const res = await sync.sync({ force: true });
    assert.equal(res.ok, true);
    assert.equal(res.source, 'host-http-date');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/');
});

test('R5-polish: chronicle excerpts strip <hidden> FastIO blocks and expedition settle loot parses cleanly', () => {
    const rawFastIo = '<hidden>[FastIO Node: 加密文件解密成功 | Checksum: SHA-256 PASSED] 内部推演</hidden><content>[igs-scene:旧国道加油站|白天|灰烬阴天] 周延与沈默潜入加油站油泵区拆下废铁零件。</content><sumUp>总结</sumUp>';
    const excerpt = extractVisibleStoryExcerpt(rawFastIo, 120);
    assert.equal(excerpt.includes('FastIO'), false);
    assert.equal(excerpt.includes('内部推演'), false);
    assert.equal(excerpt.includes('总结'), false);
    assert.equal(excerpt.includes('拆下废铁零件'), true);

    const chr = formatLedExpeditionChronicle({
        expedition: { expId: 'exp_test_1' },
        outcome: 'returned',
        squadNames: ['周延', '沈默'],
        destName: '旧国道加油站',
        returnNote: '拆走油泵外围废铁安全返营。',
        storyLogs: [rawFastIo],
        lootText: '废铁+2',
        day: 1,
        slotName: '白天',
    });
    assert.equal(chr.details.includes('FastIO'), false);
    assert.equal(chr.details.includes('拆下废铁零件'), true);
    assert.equal(chr.outcome, 'returned');

    const parsed = parsePresetEffectsSpec('废铁+2', { allowFreeTextInfer: false });
    assert.equal(parsed.effects.resources.scrap, 2);
});

test('R6-P0-1: collectPendingDraftsForSnapshot orders ancestor scopes chronologically, not by UUID alphabetical order', async () => {
    // Simulate IndexedDB getAllKeys() alphabetical order: bbfbc10f < d7e12296 < e2efaab5
    // while chronological lineage order is: root -> e2efaab5 (Turn 1) -> bbfbc10f (Turn 2) -> d7e12296 (Turn 3)
    const draftsByKey = new Map([
        ['s1|main|bbfbc10f', { batchId: null, items: [{ id: 'i2', op: { v: 1, op: 'clock', advance: 1, reason: 't2' } }] }],
        ['s1|main|d7e12296', { batchId: null, items: [{ id: 'i3', op: { v: 1, op: 'clock', advance: 1, reason: 't3' } }] }],
        ['s1|main|e2efaab5', { batchId: null, items: [{ id: 'i1', op: { v: 1, op: 'clock', advance: 1, reason: 't1' } }] }],
        ['s1|main|root', { batchId: null, items: [{ id: 'i0', op: { v: 1, op: 'clock', advance: 1, reason: 't0' } }] }],
    ]);
    const fakeStore = {
        async listScopes() { return Array.from(draftsByKey.keys()).sort(); },
        async load(scope) {
            const k = `${scope.sessionId}|${scope.branchId}|${scope.headTurnId || 'root'}`;
            return { ok: true, draft: draftsByKey.get(k) || { batchId: null, items: [] } };
        },
    };
    const snap = {
        ok: true,
        sessionId: 's1',
        branchId: 'main',
        headTurnId: 'd7e12296',
        turns: [
            { turnId: 'e2efaab5', input: '', body: '' },
            { turnId: 'bbfbc10f', input: '', body: '' },
            { turnId: 'd7e12296', input: '', body: '' },
        ],
    };
    const collected = await collectPendingDraftsForSnapshot(fakeStore, snap);
    assert.equal(collected.ok, true);
    assert.deepEqual(collected.items.map((x) => x.op.reason), ['t0', 't1', 't2', 't3']);
});

test('R6-P0-2: compactPendingDraftOps slims resolved/expired event-spawns, cancelled builds, and closed combat offers', () => {
    const rawOps = [
        {
            v: 1, op: 'event-spawn', eventId: 'ev1', day: 2, title: '旧事件',
            storyLead: '很长的前情提要'.repeat(40),
            choices: [
                { id: 'c1', label: '选项1', desc: '说明1', outcomeText: '结果1'.repeat(40) },
                { id: 'c2', label: '选项2', desc: '说明2', outcomeText: '结果2'.repeat(40) },
            ],
            onIgnore: { note: '忽略' },
        },
        { v: 1, op: 'event-resolve', eventId: 'ev1', choiceId: 'c2' },
        { v: 1, op: 'build-start', lotId: 'z-gate-1', buildingId: 'salvage_shed' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:z-gate-1' },
        { v: 1, op: 'build-cancel', lotId: 'z-gate-1' },
        { v: 1, op: 'clock-speed', speed: 2 },
        { v: 1, op: 'clock-speed', speed: 0 },
    ];
    const compacted = compactPendingDraftOps(rawOps);
    assert.equal(compacted.some((o) => o.op === 'build-start' || o.op === 'build-cancel'), false);
    assert.equal(compacted.filter((o) => o.op === 'clock-speed').length, 1);
    assert.equal(compacted.find((o) => o.op === 'clock-speed').speed, 0);
    const ev = compacted.find((o) => o.op === 'event-spawn');
    assert.equal(ev.storyLead, undefined);
    assert.equal(ev.choices.length, 1);
    assert.equal(ev.choices[0].id, 'c2');
});

test('R6-P1-6: faction diplomacy trade maps medkit<->medicine and food_raw<->food cleanly', () => {
    const state = { camp: { resources: { food: 10, water: 5, medicine: 15, scrip: 40 } } };
    const sold = applySettlementTradeOp(state, { settlementId: 'rust_caravan', action: 'sell', resource: 'medkit', quantity: 2, day: 10 });
    assert.equal(sold.ok, true);
    assert.equal(state.camp.resources.medicine, 13);
    assert.ok(state.camp.resources.scrip > 40);

    const boughtWater = applySettlementTradeOp(state, { settlementId: 'rust_caravan', action: 'buy', resource: 'water', quantity: 2, day: 10 });
    assert.equal(boughtWater.ok, true);
    assert.equal(state.camp.resources.water, 7);

    const boughtFood = applySettlementTradeOp(state, { settlementId: 'rust_caravan', action: 'buy', resource: 'food_raw', quantity: 2, day: 10 });
    assert.equal(boughtFood.ok, true);
    assert.equal(state.camp.resources.food, 12);
});

test('R6-P1-9 & P1-10 & P1-14: Day 21 caravan spawns active caravan + chronicle; surplus grid preserves power; Day 14 raid spawns squad', () => {
    const cfg = {
        resources: [
            { id: 'food', name: '口粮', initial: 20, min: 0, dailyConsumePerMember: 1 },
            { id: 'water', name: '净水', initial: 20, min: 0, dailyConsumePerMember: 1 },
            { id: 'power', name: '电力', initial: 2, min: 0, dailyConsumePerMember: 0 },
            { id: 'fuel', name: '燃料', initial: 6, min: 0, dailyConsumePerMember: 0 },
            { id: 'scrip', name: '信用券', initial: 0, min: 0, dailyConsumePerMember: 0 },
        ],
        buildings: [
            { id: 'medical', name: '急救帐篷', levels: [{ level: 1, workerSlots: 0, powerDrawKw: 1, effects: { heal: 10 } }] },
        ],
        timeline: [
            { id: 'tl_caravan', day: 21, title: '荒原行商过境', kind: 'opportunity', brief: '行商车队到达', effects: { resources: { food: 6, water: 6 }, morale: 6 } },
        ],
        difficulty: { standard: { resourceMult: 1, consumeMult: 1, dangerMult: 1, moraleShift: 0 } },
    };
    const st = {
        camp: {
            name: '红窑避难所',
            morale: 70,
            memberCount: 2,
            beds: 4,
            resources: { food: 20, water: 20, power: 2, fuel: 6, scrip: 0 },
            lots: {
                l1: { id: 'l1', building: { buildingId: 'biogas_digester', level: 1 }, durability: 100, efficiencyMult: 1 },
                l2: { id: 'l2', building: { buildingId: 'medical', level: 1 }, durability: 100, efficiencyMult: 1 },
            },
        },
        survivors: { byId: { lead: { id: 'lead', name: '陆沉', status: 'member', stamina: 80, energy: 80 } } },
        diplomacy: { activeCaravans: [] },
        chronicles: [],
        timelineTriggered: [],
    };
    const res = settleDay(st, cfg, { settledDay: 20, nextDay: 21, enableV2Systems: true });
    assert.equal(res.state.camp.resources.power, 2, 'self-sufficient 6/1kW grid should not drain backup power stockpile');
    assert.ok(res.state.camp.resources.scrip >= 8, 'Day 21 caravan grants trade scrip bonus');
    assert.ok(res.state.diplomacy.activeCaravans.some((c) => c.id === 'caravan_tl_d21'));
    assert.ok(res.state.chronicles.some((c) => c.id === 'chr_tl_tl_caravan_d21'));

    const raidEnc = buildRaidCombatEncounter(st, { id: 'tl_first_raid', day: 14, title: '铁锈帮试探袭击', effectiveStrength: 22 }, cfg);
    assert.equal(raidEnc.enemyTier, 'raider_squad', 'Day 14 scripted raid (strength 22) should spawn raider_squad tier');
});

test('R6-P2-16: 医护按素体兼容性选择冲锋衣或医护服，手部绷带不映射为头部配饰', () => {
    const rolled = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'xulan-r6',
        appearanceText: '流浪医护｜二十七岁短发女性，灰蓝防风冲锋衣，背半瘪帆布药箱，左手缠旧绷带',
    });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.recipe.picks.outfit, 'medic');
    assert.equal(rolled.recipe.picks.gear, undefined);
    const male = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'xulan-r6',
        appearanceText: '流浪医护｜二十七岁短发男性，灰蓝防风冲锋衣，背半瘪帆布药箱，左手缠旧绷带',
    });
    assert.equal(male.recipe.picks.outfit, 'parka');
    assert.equal(male.recipe.picks.gear, undefined);
});

test('R6-Layering: projectSurvivalPromptInput strips <surv-turn> raw ops JSON and keeps player text + brief', () => {
    const composed = composeTurnInput({
        playerText: '我检查营地围墙和雨水收集器。',
        ops: [
            { v: 1, op: 'edict', edictId: 'rest_ration' },
            { v: 1, op: 'clock', advance: 1 },
        ],
        brief: '切换休整配给法令，推进一个时段。',
        batchId: 'batch-layer-01',
    });
    assert.equal(composed.ok, true);
    assert.match(composed.input, /<surv-turn\b/);
    assert.match(composed.input, /rest_ration/);

    const projected = projectSurvivalPromptInput(composed.input);
    assert.ok(!/<surv-turn\b/i.test(projected), 'projected prompt must not contain <surv-turn> tag');
    assert.ok(!projected.includes('rest_ration'), 'projected prompt must not leak raw ops JSON');
    assert.ok(projected.includes('我检查营地围墙和雨水收集器。'), 'projected prompt must preserve player text');
    assert.ok(projected.includes('【营地程序摘要】\n切换休整配给法令，推进一个时段。'), 'projected prompt must preserve Chinese brief');

    // Pure ops without playerText still yields brief without leaking JSON
    const briefOnly = composeTurnInput({
        playerText: '',
        ops: [{ v: 1, op: 'edict', edictId: 'rest_ration' }],
        brief: '切换法令：休整配给',
        batchId: 'batch-layer-02',
    });
    assert.equal(briefOnly.ok, true);
    const projectedBriefOnly = projectSurvivalPromptInput(briefOnly.input);
    assert.equal(projectedBriefOnly, '【营地程序摘要】\n切换法令：休整配给');

    // Pure ops with empty brief still strips raw JSON safely
    const opsOnly = composeTurnInput({
        playerText: '',
        ops: [{ v: 1, op: 'edict', edictId: 'rest_ration' }],
        brief: '',
        batchId: 'batch-layer-03',
    });
    assert.equal(opsOnly.ok, true);
    const projectedOpsOnly = projectSurvivalPromptInput(opsOnly.input);
    assert.ok(!/<surv-turn\b/i.test(projectedOpsOnly));
    assert.ok(!projectedOpsOnly.includes('rest_ration'));

    // Non-survival plain text stays untouched
    assert.equal(projectSurvivalPromptInput('普通的玩家对话文本'), '普通的玩家对话文本');
});

test('R7-P0-1: expedition-depart seed is invariant between pending preview and committed replay (zero rollback)', () => {
    const config = {
        version: 1,
        schemaVersion: 2,
        resources: [
            { id: 'food', name: '口粮', initial: 30, min: 0 },
            { id: 'water', name: '净水', initial: 30, min: 0 },
            { id: 'wood', name: '木材', initial: 30, min: 0 },
            { id: 'scrap', name: '废铁', initial: 30, min: 0 },
            { id: 'medicine', name: '药品', initial: 8, min: 0 },
        ],
        buildings: [
            { id: 'hearth', name: '营地火塘', category: 'facility', ring: 0, maxCount: 1, levels: [{ level: 1, cost: {}, buildDays: 0, workerSlots: 0, effects: { capacity: { beds: 4 } } }] },
        ],
        scenarios: { shelter: { id: 'shelter', name: '旧砖窑营火', startingMembers: 1, startingDay: 1, unlockedRing: 1 } },
        difficulty: { standard: { id: 'standard', name: '标准求生', resourceMult: 1, consumeMult: 1, dangerMult: 1, moraleShift: 0, startingMorale: 62 } },
        starterMembers: [],
        rules: { randomEventChance: 0 },
        timeline: [],
        lots: [{ id: 'lot-core', ring: 0, label: '核心', angle: 0, initialBuilding: { buildingId: 'hearth', level: 1 } }],
        destinations: [
            {
                id: 'clinic',
                name: '废墟社区诊所',
                danger: 'medium',
                travelSlots: 2,
                survivorChance: 0.5,
                lootTable: [
                    { resource: 'medicine', min: 2, max: 5, weight: 50 },
                    { resource: 'scrap', min: 4, max: 8, weight: 50 },
                ],
                enemyPool: ['持械药贩'],
            },
        ],
    };
    const baseTurn = {
        turnId: 'turn-uuid-1',
        parentTurnId: null,
        ordinal: 1,
        input: composeTurnInput({
            playerText: '启程',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard' }],
            batchId: 'b_r7_0001',
        }).input,
        body: '[surv:companion|宋宁|流浪护士|二十五岁短发女性]\n[surv:camp-establish|红砖窑营地|旧砖窑高地|基础补给]',
    };
    const expOps = [
        { v: 1, op: 'expedition-depart', expId: 'exp_stable_1', leader: 'lead', squad: ['lead'], destId: 'clinic' },
        { v: 1, op: 'expedition-quick-step', expeditionId: 'exp_stable_1', action: 'step' },
    ];
    const committedTurn2 = {
        turnId: 'turn-uuid-2-real',
        parentTurnId: 'turn-uuid-1',
        ordinal: 2,
        input: composeTurnInput({
            playerText: '推进探险',
            ops: expOps,
            batchId: 'b_r7_0002',
        }).input,
        body: '',
    };
    const pendingRes = replayWithPendingDrafts([baseTurn], expOps, config, { sessionId: 'sess-r7' }).preview;
    const committedRes = replayJournal([baseTurn, committedTurn2], config, { sessionId: 'sess-r7' });
    const pExp = pendingRes.expeditions.byId.exp_stable_1;
    const cExp = committedRes.expeditions.byId.exp_stable_1;
    assert.equal(pExp.seed, cExp.seed, 'seed must match between pending-draft and committed UUID turnId');
    assert.deepEqual(pExp.nodes, cExp.nodes, 'generated nodes and combatIds must match bit-for-bit');
    assert.deepEqual(pendingRes.camp.resources, committedRes.camp.resources, 'resources must match without rollback');
});

test('R7-P1-1: spawnWastelandVisitor respects WASTELAND_VISITOR_POOL picks/gender instead of rolling fem_elder', () => {
    const state = {
        clock: { day: 3 },
        camp: { name: '红砖窑营地', resources: {} },
        survivors: { byId: {}, ops: [] },
        orders: { cornerstones: [] },
        chronicles: [],
    };
    const ajiu = WASTELAND_VISITOR_POOL.find((v) => v.id === 'w_ajiu');
    assert.ok(ajiu);
    // Test multiple seeds until w_ajiu is picked
    let spawned = null;
    for (let i = 0; i < 40; i += 1) {
        state.survivors.byId = {};
        const v = spawnWastelandVisitor(state, {}, { seed: `seed_${i}` });
        if (v && v.id === 'w_ajiu') {
            spawned = v;
            break;
        }
    }
    assert.ok(spawned, 'should spawn w_ajiu within 40 seeds');
    assert.equal(spawned.gender, 'male');
    assert.equal(spawned.recipe?.picks?.base, 'masc_young');
    assert.equal(spawned.recipe?.picks?.outfit, 'engineer');
});

test('R7-P1-2 & P1-3 & P1-4 & P1-5 & P1-6: self-treat omits favor, delegated chronicle label, Day 7 cold snap weather, Day 14 multi-enemy raid, and floor stock integer', () => {
    // 1. Self-treat omits favor+4
    const state = {
        clock: { day: 5 },
        camp: { name: '红砖窑营地', morale: 60, resources: { medicine: 3 } },
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林默', status: 'member', injury: 34, wounds: ['擦伤'], dims: { 好感: 0, 信任: 0 }, actionLog: {} },
            },
            ops: [],
        },
        chronicles: [],
    };
    const treatRes = applySurvivorAction(state, { resources: [{ id: 'medicine', name: '药品' }] }, {
        v: 1,
        op: 'survivor-action',
        survivorId: 'lead',
        action: 'treat',
        resource: 'medicine',
    });
    assert.equal(treatRes.ok, false);
    assert.equal(treatRes.reason, 'medical-work-required');
    assert.equal(state.survivors.byId.lead.injury, 34);
    assert.equal(state.camp.resources.medicine, 3);
    assert.equal(state.survivors.byId.lead.dims.好感, 0);

    // 2. Delegated expedition chronicle label
    const delChr = formatLedExpeditionChronicle({
        expedition: { expId: 'exp_d1', mode: 'delegated', squad: ['comp_1'] },
        destName: '废弃热电冷却塔',
        squadNames: ['宋宁'],
        day: 12,
    });
    assert.ok(delChr.title.includes('外派纪要'), 'delegated expedition must be titled 外派纪要');
    assert.ok(!delChr.overview.includes('亲征'), 'delegated expedition overview must not say 亲征');

    // 3. Day 7 cold snap weather reflects timeline event
    const coldWeather = getWeatherForDay(7, {
        timeline: [{ id: 'tl_cold_snap', day: 7, title: '灰烬寒流过境', kind: 'weather', brief: '气温骤降' }],
    });
    assert.equal(coldWeather.name, '灰烬寒流');
    assert.equal(coldWeather.freezeRisk, true);
    assert.ok(coldWeather.ambientTemp < 0);

    // 4. Day 14 scripted raid generates multi-enemy squad
    const raidEnc = buildRaidCombatEncounter(
        { camp: { defense: 10 }, survivors: { byId: {} } },
        { id: 'tl_first_raid', day: 14, title: '铁锈帮试探袭击', effectiveStrength: 22, combatId: 'raid_d14' },
        {},
    );
    assert.ok(Array.isArray(raidEnc.enemies) && raidEnc.enemies.length >= 2, 'Day 14 raid must spawn a multi-enemy squad');

    // 5. formatStockInteger floors positive fractional stocks to match affordability
    assert.equal(formatStockInteger(7.8), '7');
    assert.equal(formatStockInteger(8.0), '8');
    assert.equal(formatStockInteger(7.9999999), '8');
});

test('R7-P1-7: segment-ready auto-transitions to viewing on advanceWithAction and drawer tabs wrap without clipping', async () => {
    const store = makeMemStorage();
    let submitted = 0;
    const runner = createImmersiveSegmentRunner({
        storage: store,
        resolveScope: () => ({ scopeKey: 'scope-r7' }),
        submitSegment: async () => {
            submitted += 1;
            if (submitted === 1) {
                return {
                    ok: true,
                    body: '开篇段落正文\n[surv:event-choices|加油站探索|加油站|advance::深入检查::摸清里面动静]',
                    ordinal: 2,
                    turnId: 't-open',
                };
            }
            return {
                ok: true,
                body: '第二段推进正文\n[surv:exp-return|exp_r7|顺利返营]',
                ordinal: 3,
                turnId: 't-next',
            };
        },
        commitSegment: async () => ({ ok: true, ordinal: 2, turnId: 't-open' }),
    });
    const prep = await runner.start('expedition', 'exp_r7', { title: '加油站探索' });
    assert.equal(prep.ok, true);
    const st = runner.getState('exp_r7');
    assert.equal(st?.phase, 'segment-ready');
    const firstOptId = st?.choices?.[0]?.id || 'choice_1';
    // Calling chooseOption directly while phase is still segment-ready must auto-open instead of failing invalid-phase-for-action
    const adv = await runner.chooseOption('exp_r7', firstOptId);
    assert.equal(adv.ok, true);
    assert.equal(submitted, 2);

    // 抽屉已经改为覆盖舞台，宽窄屏均不得挤压 16:9 地图。
    assert.match(CAMP_PANEL_CSS, /\.igs-camp-body\[data-drawer-open="1"\] \.igs-camp-map-pane\s*\{\s*right: 0;\s*\}/);
    assert.match(CAMP_PANEL_CSS, /\.igs-camp-drawer-tabs\s*\{[^}]*flex-wrap: wrap;[^}]*overflow-x: visible;/);
    assert.doesNotMatch(CAMP_PANEL_CSS, /\.igs-camp-drawer-tabs\s*\{[^}]*flex-wrap: nowrap;/);
});

test('R8-P0-1: pausedByLeadExpedition preserves sub-slot clock ratio without rewinding build progress', () => {
    const dayMs = 4 * 60 * 1000;
    const slotMs = dayMs / 4;
    const carried = Math.round(slotMs * 0.59);
    const adv = computeSyncedRealtimeAdvance({
        state: {
            expeditions: { byId: { exp1: { status: 'active', mode: 'led' } } },
            camp: { lots: {}, workQueue: [] },
        },
        anchorUtcMs: 1000,
        nowUtcMs: 5000,
        dayMs,
        carriedSubSlotMs: carried,
    });
    assert.equal(adv.active, false);
    assert.equal(adv.pausedByLeadExpedition, true);
    assert.equal(adv.nextSubSlotMs, carried);
    assert.ok(adv.subSlotRatio >= 0.58 && adv.subSlotRatio <= 0.60, `expected preserved subSlotRatio ~0.59, got ${adv.subSlotRatio}`);
});

test('R8-P1-1: young companions without silver-hair keywords never roll #7f8389 silver hair', () => {
    for (let i = 0; i < 30; i += 1) {
        const res = rollRecipe(WASTELAND_V2_MANIFEST, {
            seed: `young-suhe-${i}`,
            appearanceText: '二十四岁干练青年女性，齐肩扎发，穿深蓝水务检修工装',
        });
        assert.equal(res.ok, true);
        assert.notEqual(String(res.recipe?.palette?.hair || '').toLowerCase(), '#7f8389', 'young female must not roll silver-grey hair');
    }
    const elderRes = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'elder-laotao',
        appearanceText: '六十岁花白头发老木匠',
    });
    assert.equal(String(elderRes.recipe?.palette?.hair || '').toLowerCase(), '#7f8389');
});

test('R8-P1-2: delegated chronicle avoids 平安返抵据点 when wounded and threat/council tags stay Chinese', () => {
    const woundedChr = formatDelegatedExpeditionChronicle({
        expedition: { expId: 'exp_r8', destName: '沉沙渠旧机电工坊', squad: ['comp_suhe'], nodes: [{ kind: 'encounter', enemyName: '废土掠夺打手' }] },
        squadNames: ['苏禾'],
        destName: '沉沙渠旧机电工坊',
        succeeded: false,
        lootText: '废铁+2',
        casualtiesText: '苏禾(负伤)',
        day: 4,
        slotName: '正午',
    });
    assert.ok(!woundedChr.details.includes('平安返抵据点'), 'wounded delegated chronicle must not claim safe return');
    assert.ok(woundedChr.details.includes('带着伤员'), 'wounded delegated chronicle should mention wounded return');

    // Verify camp header 2-row flex kicks in at <= 1340px with full-width title row
    assert.ok(CAMP_PANEL_CSS.includes('@media (max-width: 1340px)'), 'header responsive breakpoint should handle 1015-1082px');
    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-title-row { flex: 1 1 100%; }'), 'title row must take full width on 2-row header');

    // Verify source guards for R8 UI/HUD fixes
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const hudSrc = readFileSync(path.join(dir, '../src/visual/survival/survival-igs-hud.js'), 'utf8');
    assert.ok(hudSrc.includes('igs-turn-index-open'), 'HUD must hide prologue hunger when directory is open');
    assert.ok(hudSrc.includes('syncCustomCampLocationLabel'), 'HUD must sync custom camp name on VN location label');
    assert.ok(!hudSrc.includes('hint.slice(0, 6)'), 'terrain chips must not slice labels to 6 chars');

    const creatorSrc = readFileSync(path.join(dir, '../src/visual/survival/protagonist-creator.js'), 'utf8');
    assert.ok(creatorSrc.includes('bioManuallyEdited'), 'protagonist creator must refresh default bio on origin switch');
    assert.ok(creatorSrc.includes('预览战伤'), 'wound button must clearly indicate preview-only');
});

test('R9-P0: pausedByLeadExpedition retains frozen active build tasks and probeDatabaseApiConnectivity times out cleanly', async () => {
    const dayMs = 4 * 60 * 1000;
    const slotMs = dayMs / 4;
    const carried = Math.round(slotMs * 0.5);
    const adv = computeSyncedRealtimeAdvance({
        state: {
            clock: { day: 1, slot: 1, totalSlots: 1 },
            expeditions: { byId: { exp1: { status: 'active', mode: 'led' } } },
            camp: {
                lots: {
                    'lot-1a': {
                        id: 'lot-1a',
                        label: '内环东',
                        project: { kind: 'build', buildingId: 'salvage_shed', buildDays: 1, progress: 0, buildPower: 1, workers: ['comp_suhe'] },
                    },
                },
                workQueue: [],
            },
        },
        anchorUtcMs: 1000,
        nowUtcMs: 5000,
        dayMs,
        carriedSubSlotMs: carried,
    });
    assert.equal(adv.pausedByLeadExpedition, true);
    assert.equal(adv.tasks.length, 1, 'frozen active build task must stay visible instead of dropping to 0%');
    assert.equal(adv.tasks[0].id, 'build:lot-1a');
    assert.ok(adv.tasks[0].liveProgressPct > 0, `expected frozen build pct > 0, got ${adv.tasks[0].liveProgressPct}`);

    const hangingRes = await probeDatabaseApiConnectivity({
        AutoCardUpdaterAPI: { callAI: () => new Promise(() => {}) },
    }, { timeoutMs: 1000 });
    assert.equal(hangingRes.ok, false);
    assert.equal(hangingRes.reason, 'timeout');
    assert.ok(hangingRes.message.includes('超时'));
});

test('R9-P1: survival endView aligns injury tiers, 32yo male avoids masc_older, and drifter_tech prefers tech visitors', () => {
    const battleState = {
        outcome: 'victory',
        turn: 3,
        order: ['hero', 'ally2'],
        units: {
            hero: { id: 'hero', side: 'ally', name: '陆川', alive: true, hp: 58, maxHp: 70 },
            ally2: { id: 'ally2', side: 'ally', name: '苏禾', alive: true, hp: 50, maxHp: 75 },
        },
    };
    const survEnd = endView(battleState, [], { survival: true });
    assert.equal(survEnd.allies[0].injury, '微创', '17.1% HP loss must display 微创 rather than 轻伤');
    assert.equal(survEnd.allies[1].injury, '轻伤', '33.3% HP loss must display 轻伤 matching camp bandage threshold');

    const kitV2 = buildWastelandV2Kit();
    const rolled = rollRecipe(kitV2, {
        seed: 'zhouyan-32',
        appearanceText: '三十二岁敦实男性，工装夹克，背着焊枪',
    });
    assert.equal(rolled.ok, true);
    assert.notEqual(rolled.recipe.picks.base, 'masc_older', '32yo stocky male must not pick 52yo masc_older');
    assert.equal(rolled.recipe.picks.base, 'masc_broad');

    const mockState = {
        clock: { day: 1, slot: 1 },
        camp: { name: '石桥砖窑避难所', established: true },
        survivors: { order: ['lead'], ops: [], byId: { lead: { id: 'lead', name: '陆川', status: 'member' } } },
        chronicles: [],
    };
    const techVisitor = spawnWastelandVisitor(mockState, { spriteKit: { id: 'wasteland-v2' } }, {
        seed: 'ev-vis|ev_1|invite_tech',
        initialFavor: 16,
        sourceNote: '营火结识技师',
        roleHint: '技师|电工',
    });
    assert.ok(techVisitor);
    assert.match(techVisitor.roleTitle, /技师|电工/, `expected technician visitor, got ${techVisitor.name} (${techVisitor.roleTitle})`);
});
