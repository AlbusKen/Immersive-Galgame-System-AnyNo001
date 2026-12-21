import test from 'node:test';
import assert from 'node:assert/strict';

import { createAttributeStore } from '../src/scene/stats/attribute-store.js';
import { createAttributeIntent } from '../src/storage/attribute-intent.js';
import { stripThinkBlocksForReader } from '../src/survival/logical-message-view.js';
import { extractVisibleStoryExcerpt, parseBodySurvivalTags, parseEventChoicesTag } from '../src/survival/turn-journal/replay.js';
import { formatLedExpeditionChronicle } from '../src/survival/camp-chronicles.js';
import { parsePresetEffectsSpec } from '../src/survival/camp-event-runner.js';
import { collectPendingDraftsForSnapshot, compactPendingDraftOps, composeTurnInput, projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { applySettlementTradeOp } from '../src/survival/faction-diplomacy-engine.js';
import { settleDay } from '../src/survival/day-settle.js';
import { buildRaidCombatEncounter } from '../src/survival/edict-raid-engine.js';
import { rollRecipe } from '../src/survival/sprite/recipe.js';
import { WASTELAND_V2_MANIFEST } from '../src/survival/sprite/wasteland-v2-manifest.js';
import { createWorldClockSync } from '../src/survival/world-clock-sync.js';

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

test('R5-08: companion appearance with 冲锋衣 picks parka instead of engineer and skips unrequested glasses', () => {
    const rolled = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'xuning-r5',
        appearanceText: '前水利站技术员｜二十四岁女性，深褐齐肩发束在脑后，灰蓝旧冲锋衣与防水工装裤，腰挂简易滤水筒与活动管钳',
    });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.recipe.picks.outfit, 'parka');
    assert.equal(rolled.recipe.picks.gear, undefined);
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

test('R6-P2-16: medic in windbreaker with hand bandage picks parka outfit and no forehead bandage', () => {
    const rolled = rollRecipe(WASTELAND_V2_MANIFEST, {
        seed: 'xulan-r6',
        appearanceText: '流浪医护｜二十七岁短发女性，灰蓝防风冲锋衣，背半瘪帆布药箱，左手缠旧绷带',
    });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.recipe.picks.outfit, 'parka');
    assert.equal(rolled.recipe.picks.gear, undefined);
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
