import test from 'node:test';
import { questStartFixture } from './survival-director-fixture.js';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    BRIEF_MAX_CHARS,
    formatTurnBlock,
    parseTurnBlock,
    stripSurvTurnTags,
} from '../src/survival/turn-journal/block.js';
import { SUPPORTED_OPS, validateOp, validateOps } from '../src/survival/turn-journal/ops-schema.js';
import { extractJournalLineage } from '../src/survival/turn-journal/lineage.js';
import { parseBodySurvivalTags, replayJournal } from '../src/survival/turn-journal/replay.js';
import {
    createDraftsStore,
    createPendingFloorNoteQueue,
    draftScopeKey,
} from '../src/survival/turn-journal/drafts-store.js';
import { composeTurnInput, createTurnComposer } from '../src/survival/turn-composer.js';
import { createInitialCampState } from '../src/survival/camp-engine.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { withFloorNote } from '../src/survival/floor-note-survival.js';
import { createTurnInputBar } from '../src/visual/survival/turn-input-bar.js';

function createInteractiveZeroLayer(initialTurns = []) {
    let sessionId = 'sess-j1';
    let branchId = 'branch-main';
    let revision = initialTurns.length + 1;
    let status = 'published';
    const branches = new Map([[branchId, initialTurns.map((t) => ({ ...t }))]]);
    const subs = new Set();

    const currentItems = () => branches.get(branchId) || [];
    const emit = (kind = 'changed') => {
        const items = currentItems();
        const change = {
            kind,
            sessionId,
            branchId,
            revision,
            headTurnId: items.length ? items[items.length - 1].turnId : null,
        };
        for (const fn of [...subs]) {
            if (kind === 'scope-invalidated') subs.delete(fn);
            fn(change);
        }
    };

    const api = {
        zeroLayer: {
            async getSnapshot({ version }) {
                assert.equal(version, 1);
                const items = currentItems();
                const head = items.length ? items[items.length - 1] : null;
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId,
                        branchId,
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision,
                        headTurnId: head ? head.turnId : null,
                        currentBody: head ? head.body : 'Opening seed',
                        currentPublicState: { availability: 'unavailable', value: null },
                        status,
                        snapshotToken: `tok-${branchId}-${revision}`,
                    },
                };
            },
            async readHistory() {
                const items = currentItems();
                return {
                    ok: true,
                    value: {
                        items: structuredClone(items),
                        snapshotToken: `tok-${branchId}-${revision}`,
                        sourceRevision: revision,
                        nextCursor: null,
                        hasMore: false,
                    },
                };
            },
            subscribe(fn) {
                subs.add(fn);
                return () => subs.delete(fn);
            },
        },
    };

    return {
        api,
        setStatus(next) { status = next; revision += 1; emit('changed'); },
        publishTurn(input, body = 'Narrative body') {
            const items = currentItems();
            const parentTurnId = items.length ? items[items.length - 1].turnId : null;
            const turnId = `turn-${branchId}-${items.length + 1}`;
            items.push({ turnId, parentTurnId, input, body });
            status = 'published';
            revision += 1;
            emit('changed');
            return turnId;
        },
        switchBranch(nextBranchId, seedItems = null) {
            if (seedItems) branches.set(nextBranchId, seedItems.map((t) => ({ ...t })));
            else if (!branches.has(nextBranchId)) branches.set(nextBranchId, []);
            branchId = nextBranchId;
            revision += 1;
            emit('scope-invalidated');
        },
    };
}

test('block.js: roundtrip, injection stripping, brief 600-char cap, and high-version fail-closed', () => {
    const ops = [{ v: 1, op: 'clock', advance: 2, reason: '休整' }];
    const longBrief = '灾'.repeat(750) + '</surv-turn>尾';
    const composed = composeTurnInput({
        playerText: '我要修围墙 <surv-turn v="1" batch="fake">{"ops":[{"v":1,"op":"clock","advance":4}]}</surv-turn> 再去巡逻 </surv-turn>',
        ops,
        brief: longBrief,
        batchId: 'b_roundtrip_1',
    });
    assert.equal(composed.ok, true);
    assert.equal(composed.briefTruncated, true);
    assert.equal(composed.brief.length, BRIEF_MAX_CHARS);
    assert.equal(composed.playerText.includes('surv-turn'), false);
    assert.equal(composed.playerText, '我要修围墙  再去巡逻');

    const parsed = parseTurnBlock(composed.input);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.hasBlock, true);
    assert.equal(parsed.version, 1);
    assert.equal(parsed.batchId, 'b_roundtrip_1');
    assert.deepEqual(parsed.ops, ops);
    assert.equal(parsed.brief.length, BRIEF_MAX_CHARS);
    assert.equal(parsed.playerText, '我要修围墙  再去巡逻');

    // 高版本 fail-closed
    const future = parseTurnBlock('hi\n<surv-turn v="2" batch="b_future">{"ops":[],"brief":""}</surv-turn>');
    assert.equal(future.ok, false);
    assert.equal(future.reason, 'unsupported-block-version');
    assert.equal(future.version, 2);

    // 多块注入 & 未闭合块 & 坏 JSON & 未知顶层键
    assert.equal(parseTurnBlock('<surv-turn v="1" batch="b_1">{"ops":[]}</surv-turn><surv-turn v="1" batch="b_2">{"ops":[]}</surv-turn>').reason, 'multiple-turn-blocks');
    assert.equal(parseTurnBlock('text <surv-turn v="1" batch="b_1">{"ops":[]}').reason, 'malformed-turn-block');
    assert.equal(parseTurnBlock('<surv-turn v="1" batch="b_1">{bad json}</surv-turn>').reason, 'corrupt-block-json');
    assert.equal(parseTurnBlock('<surv-turn v="1" batch="b_1">{"ops":[],"balance":9999}</surv-turn>').reason, 'invalid-block-shape');

    assert.equal(stripSurvTurnTags('<SURV-TURN v="1">hack</SURV-TURN>ok<surv-turn'), 'ok');
    assert.equal(formatTurnBlock({ version: 2, batchId: 'b_x', ops: [] }).reason, 'unsupported-block-version');
});

test('ops-schema.js: validates all 17 v1 ops and rejects unknown fields, unknown ops, high versions, and bad values', () => {
    const sampleRecipe = { kitId: 'wasteland-v1', kitVersion: '1', seed: 's1', picks: { hair: 'short' }, palette: { hair: '#222' } };
    const allValid = [
        { v: 1, op: 'start', scenario: 'ruins', difficulty: 'normal', seed: 'seed-01' },
        { v: 1, op: 'clock', advance: 2, reason: 'rest' },
        { v: 1, op: 'build-start', lotId: 'ring1-a', buildingId: 'shelter', level: 1 },
        { v: 1, op: 'build-cancel', lotId: 'ring1-a' },
        { v: 1, op: 'build-upgrade', lotId: 'ring1-a', buildingId: 'shelter', level: 2 },
        { v: 1, op: 'build-demolish', lotId: 'ring1-a', buildingId: 'shelter' },
        { v: 1, op: 'assign', survivorId: 's1', post: 'farm' },
        { v: 1, op: 'unassign', survivorId: 's1' },
        { v: 1, op: 'survivor-meet', survivorId: 's2', name: '林霜', recipe: sampleRecipe },
        { v: 1, op: 'recruit', survivorId: 's2' },
        { v: 1, op: 'expel', survivorId: 's2' },
        { v: 1, op: 'attack', survivorId: 's2' },
        { v: 1, op: 'expedition-depart', expId: 'exp-1', leader: 'hero', squad: ['s1'], destId: 'hospital' },
        { v: 1, op: 'expedition-choice', expId: 'exp-1', index: 0, choice: 'sneak' },
        { v: 1, op: 'expedition-return', expId: 'exp-1', outcome: 'returned', summary: '安全返营' },
        { v: 1, op: 'expedition-quick-step', expeditionId: 'exp-1' },
        { v: 1, op: 'chronicle-add', chronicleId: 'chr_1', kind: 'expedition', title: '废墟纪要', summary: '带回木材' },
        { v: 1, op: 'event-trigger', eventId: 'ev_d2_urgent_1001', resolution: 'handled' },
        { v: 1, op: 'event-ignore', eventId: 'ev_d2_urgent_1002' },
        { v: 1, op: 'event-resolve', eventId: 'ev_d2_urgent_1003', choiceId: 'weld_patch' },
        {
            v: 1,
            op: 'event-spawn',
            eventId: 'ev_ai_d3_1',
            day: 3,
            kind: 'anomaly',
            badgeLabel: '短波杂音',
            title: '短波机再闪杂音',
            summary: '旧短波机突然亮起微弱信号灯。',
            storyLead: '阿九拿着螺丝刀跑来，说那台旧短波机刚刚又闪了两下。',
            memoryHook: '第3天收音机呼号',
            anchorType: 'map',
            xPct: 52,
            yPct: 38,
            aiGenerated: true,
            choices: [
                { id: 'c1', label: '接电监听', desc: '耗电力+1换情报', outcomeText: '抄下新坐标', cost: { power: 1 }, effects: { raidWeaken: 2 } },
                { id: 'c2', label: '静默记录', desc: '无消耗稳妥观察', outcomeText: '记下频段变动', cost: {}, effects: { morale: 1 } },
            ],
            onIgnore: { morale: -1, favorDelta: 0, resources: null, note: '信号很快淡去。' },
        },
        { v: 1, op: 'camp-craft', recipeId: 'hot_meal' },
        { v: 1, op: 'cornerstone-pick', orderId: 'ord_first_infra', cornerstoneId: 'cs_fortified_draw' },
        { v: 1, op: 'combat-report', combatId: 'c1', reportId: 'r1', outcome: 'victory', used: [], wounds: [], growth: {} },
        { v: 1, op: 'combat-panel', kind: 'floor-note', note: '使用了绷带', messageId: 3 },
        { v: 1, op: 'recipe-edit', survivorId: 's2', recipe: sampleRecipe },
        { v: 1, op: 'survivor-action', survivorId: 's2', action: 'gift', resource: 'food' },
        { v: 1, op: 'trade', give: { food: 2 }, take: { water: 3 }, partner: 's2' },
        { v: 1, op: 'edict', edictId: 'overtime' },
        { v: 1, op: 'raid-respond', raidId: 'tl_first_raid', mode: 'fight-in-person', combatId: 'raid_1' },
        { v: 1, op: 'incident-resolve', incidentId: 'inc_2_1_rebellion', resolution: 'combat-victory' },
        { v: 1, op: 'camp-establish', campName: '旧砖窖避难所', terrainNote: '背靠浅井遗迹' },
        { v: 1, op: 'threat-plan', threatId: 'thr_1', archetype: 'acid_rain', title: '灰黄酸雨云', countdownSlots: 8, maxIntel: 5 },
        { v: 1, op: 'threat-clue', channel: 'npc-chat', text: '旧水道泛起酸雾', sourceName: '老陶' },
        { v: 1, op: 'threat-resolve', threatId: 'thr_1', mode: 'check' },
        { v: 1, op: 'camp-work-start', kind: 'prep', targetId: 'acid_tarps', jobId: 'job_1' },
        { v: 1, op: 'camp-work-complete', jobId: 'job_1' },
        { v: 1, op: 'zone-expand', zoneId: 'west_scrapyard', parentZoneId: 'kiln_yard', edge: 'west', biome: 'wall' },
        questStartFixture({ questId: 'qc_1', victimName: '小安', deadlineDays: 2, recruitsSurvivor: false }),
        { v: 1, op: 'quest-step', questId: 'qc_1', stepId: 's1' },
        { v: 1, op: 'quest-resolve', questId: 'qc_1', outcome: 'good' },
        { v: 1, op: 'homestead-action', action: 'water', targetId: 'bed_1' },
        { v: 1, op: 'building-use', lotId: 'lot-core', actionId: 'stoke_fire' },
        { v: 1, op: 'lot-clear', lotId: 'z-gate-3' },
        { v: 1, op: 'upgrade-branch', lotId: 'lot-1a', branch: 'A' },
        { v: 1, op: 'mod-install', lotId: 'lot-core', modId: 'thermal_lining' },
        { v: 1, op: 'mod-remove', lotId: 'lot-core', modId: 'thermal_lining' },
        { v: 1, op: 'bill-set', billId: 'b_fuel', recipeId: 'charcoal_fuel', mode: 'keep_stock', targetAmount: 10 },
        { v: 1, op: 'power-toggle', lotId: 'lot-1a', enabled: false },
        { v: 1, op: 'clock-speed', speed: 2 },
        { v: 1, op: 'custom-blueprint-register', kind: 'custom_building', blueprint: { id: 'custom_ktv', name: '废土KTV', atoms: [{ id: 'morale_daily', amount: 4 }, { id: 'noise_delta', amount: 6 }] } },
        { v: 1, op: 'custom-blueprint-remove', blueprintId: 'custom_ktv' },
        { v: 1, op: 'tech-start', techId: 'eng_basic_smelting' },
        { v: 1, op: 'zeitgeist-pick', routeId: 'iron_curtain' },
        { v: 1, op: 'relic-reverse', relicId: 'relic_1', mode: 'research_boost', targetTechId: 'eng_basic_smelting' },
        { v: 1, op: 'vehicle-repair', condition: 100 },
        { v: 1, op: 'vehicle-mod-install', modId: 'cargo_bed' },
        { v: 1, op: 'outpost-establish', nodeId: 'node_quarry', kind: 'mining' },
        { v: 1, op: 'outpost-convoy', outpostId: 'outpost_quarry', enabled: true, intervalDays: 3, escortLevel: 1 },
        { v: 1, op: 'settlement-trade', settlementId: 'rust_caravan', action: 'buy', resource: 'alloy', quantity: 2 },
        { v: 1, op: 'settlement-contract-accept', settlementId: 'rust_caravan', resource: 'food_raw', quantity: 5 },
        { v: 1, op: 'settlement-contract-fulfill', contractId: 'contract_1' },
        { v: 1, op: 'settlement-diplomacy', settlementId: 'rust_caravan', action: 'intel_exchange' },
        { v: 1, op: 'council-vote', issueId: 'ration_priority_debate', choiceId: 'compromise' },
        { v: 1, op: 'megaproject-select', megaprojectId: 'trans_province_radio' },
        { v: 1, op: 'megaproject-contribute', megaprojectId: 'trans_province_radio', stageIndex: 0 },
        { v: 1, op: 'megaproject-crisis-resolve', crisisId: 'radio_siege_wave_1', outcome: 'victory' },
        { v: 1, op: 'endless-toggle', enabled: true },
        { v: 1, op: 'armory-forge', gearId: 'serrated_machete' },
        {
            v: 1,
            op: 'region-discover',
            region: {
                id: 'reg_r1_metro_transfer',
                name: '锈蚀地铁二号换乘站',
                ring: 1,
                biome: 'urban_ruin',
                bgKey: 'bgSupermarket',
                danger: 'low',
                travelSlots: 1,
                description: '半塌的地下换乘大厅积着浅水，报停售票机后仍有零散补给。',
                rumor: '西侧通道夜间偶有人声回响。',
                landmarks: ['半淹售票厅', '二号闸机'],
                factionPresence: '零散拾荒者',
                traitIds: ['quiet_scavenge', 'scrap_vein'],
                lootTable: { scrap: [2, 5], food: [1, 3], water: [1, 3] },
                survivorChance: 0.36,
                source: 'procedural',
                discoveredDay: 2,
            },
        },
        { v: 1, op: 'region-progress', destId: 'ruined-gas', delta: 50, exploreCountDelta: 1, clueText: '发现旧国道北段坐标' },
        { v: 1, op: 'radio-respond', callId: 'radio_1', choiceId: 'trade' },
        { v: 1, op: 'spire-move', expId: 'run', nodeId: 'f1_1' },
        { v: 1, op: 'spire-story-settle', expId: 'run', nodeId: 'f5_0', outcomeText: '带走了药箱。', items: ['药箱'] },
        { v: 1, op: 'spire-extract', expId: 'run', mode: 'attempt' },
        { v: 1, op: 'spire-discard', expId: 'run', resources: { scrap: 1 } },
        { v: 1, op: 'onboarding-gift', resources: { food: 3, water: 3, wood: 4 } },
    ];
    assert.equal(allValid.length, SUPPORTED_OPS.length);
    const batchRes = validateOps(allValid);
    assert.equal(batchRes.ok, true);
    assert.equal(batchRes.valid.length, SUPPORTED_OPS.length);

    // 未知字段一律拒收
    const extraField = validateOp({ v: 1, op: 'recruit', survivorId: 's2', cheatGold: 9999 });
    assert.equal(extraField.ok, false);
    assert.equal(extraField.reason, 'unknown-field');
    assert.equal(extraField.field, 'cheatGold');

    // 未知 op & 高版本 & 越界值
    assert.equal(validateOp({ v: 1, op: 'teleport' }).reason, 'unknown-op');
    assert.equal(validateOp({ v: 2, op: 'recruit', survivorId: 's2' }).reason, 'unsupported-op-version');
    assert.equal(validateOp({ v: 1, op: 'clock', advance: 5 }).reason, 'invalid-field-value');
    assert.equal(validateOp({ v: 1, op: 'trade', give: { food: -1 }, take: { water: 1 }, partner: 's2' }).reason, 'invalid-field-value');
});

test('lineage.js & replay.js: batchId dedup, input-before-body order, start-only-first-turn, and high-version haltsWrite', () => {
    const b1 = formatTurnBlock({
        batchId: 'b_turn_1',
        ops: [
            { v: 1, op: 'start', scenario: 'ruins', difficulty: 'hard', seed: 'abc' },
            { v: 1, op: 'build-start', lotId: 'lot-1', buildingId: 'tent' },
            { v: 1, op: 'recruit', survivorId: 's1', extraBad: true }, // 非法字段 -> 拒收但不影响其他合法 op
        ],
        brief: '开局',
    }).block;
    // 回合 2 故意重复同 batchId -> 整批跳过
    const bDup = formatTurnBlock({
        batchId: 'b_turn_1',
        ops: [{ v: 1, op: 'clock', advance: 1 }],
    }).block;
    // 回合 3 尝试再次 start -> 拒收，但同批合法 clock 照常执行
    const b3 = formatTurnBlock({
        batchId: 'b_turn_3',
        ops: [
            { v: 1, op: 'start', scenario: 'cheat', difficulty: 'easy', seed: 'xyz' },
            { v: 1, op: 'clock', advance: 1, reason: '巡逻' },
        ],
    }).block;

    const turns = [
        { turnId: 't1', parentTurnId: null, ordinal: 1, input: `出发\n${b1}`, body: '找到补给 [surv:res|food|+2|搜刮] [surv:time|+1段|赶路]' },
        { turnId: 't2', parentTurnId: 't1', ordinal: 2, input: `重发\n${bDup}`, body: '平静的一天' },
        { turnId: 't3', parentTurnId: 't2', ordinal: 3, input: `继续\n${b3}`, body: '遇见幸存者 [surv:favor|林霜|+5|救援]' },
    ];

    const trace = [];
    const replayed = replayJournal(turns, {}, {
        onOp(_state, op, ctx) { trace.push(`t${ctx.ordinal}:op:${op.op}`); },
        onBodyTag(_state, tag, ctx) { trace.push(`t${ctx.ordinal}:tag:${tag.kind}`); },
    });

    assert.equal(replayed.started, true);
    assert.deepEqual(replayed.startConfig, { scenario: 'ruins', difficulty: 'hard', seed: 'abc' });
    assert.equal(replayed.haltsWrite, false);
    // 验证每回合先执行 input ops，再执行 body 标签，且重复 batch 被跳过、非法 start 被拒收
    assert.deepEqual(trace, [
        't1:op:start',
        't1:op:build-start',
        't1:tag:res',
        't1:tag:time',
        't3:op:clock',
        't3:tag:favor',
    ]);
    assert.ok(replayed.diagnostics.some((d) => d.code === 'duplicate-batch-skipped' && d.batchId === 'b_turn_1'));
    assert.ok(replayed.diagnostics.some((d) => d.code === 'unknown-field' && d.field === 'extraBad'));
    assert.ok(replayed.diagnostics.some((d) => d.code === 'start-already-executed'));
    assert.equal(parseBodySurvivalTags('[surv:time|+2段|搜索]').length, 1);

    // 未知高版本 -> haltsWrite === true
    const futureReplay = replayJournal([
        { turnId: 't1', parentTurnId: null, ordinal: 1, input: '<surv-turn v="9" batch="b_9">{"ops":[]}</surv-turn>', body: '' },
    ]);
    assert.equal(futureReplay.haltsWrite, true);
    assert.equal(extractJournalLineage([
        { turnId: 't1', parentTurnId: null, ordinal: 1, input: '<surv-turn v="9" batch="b_9">{"ops":[]}</surv-turn>', body: '' },
    ]).hasUnsupportedVersion, true);
});

test('turn-composer & drafts-store: status gates, 4 draft lifecycles (publish/cancel/fail/branch), host-Enter preservation, and floor-note queue', async () => {
    const zl = createInteractiveZeroLayer([{ turnId: 't0', parentTurnId: null, input: 'init', body: 'day 1' }]);
    const logicalSource = createLogicalChatSource(zl.api);
    const draftsStore = createDraftsStore({ indexedDB: null });
    const submittedInputs = [];
    let submitMode = 'publish';

    const composer = createTurnComposer({
        logicalSource,
        draftsStore,
        pollIntervalMs: 10,
        defaultTimeoutMs: 400,
        submitZeroLayerInput: async (input) => {
            submittedInputs.push(input);
            if (submitMode === 'throw') throw new Error('network failed');
            if (submitMode === 'cancel') {
                zl.setStatus('busy');
                setTimeout(() => zl.setStatus('published'), 20);
                return { ok: true };
            }
            if (submitMode === 'branch-switch') {
                zl.setStatus('busy');
                setTimeout(() => zl.switchBranch('branch-b', [{ turnId: 't0', parentTurnId: null, input: 'init', body: 'day 1' }]), 20);
                return { ok: true };
            }
            // publish
            zl.setStatus('busy');
            setTimeout(() => zl.publishTurn(input, 'AI response'), 20);
            return { ok: true };
        },
    });

    const initialSnap = await logicalSource.read();
    const scope = { sessionId: initialSnap.sessionId, branchId: initialSnap.branchId, headTurnId: initialSnap.headTurnId };
    assert.equal(draftScopeKey(scope), 'sess-j1|branch-main|t0');

    // 落地 s06 待提交队列接口：通过 withFloorNote 入队 1 条 op
    const floorNoteQueue = createPendingFloorNoteQueue(draftsStore, async () => scope);
    const noteRes = await withFloorNote({
        messageId: 1,
        note: '使用急救包',
        pendingQueue: floorNoteQueue,
        action: async () => ({ ok: true }),
    });
    assert.equal(noteRes.ok, true);

    // 再入队 1 条营地 op -> 共 2 项待提交
    const enq2 = await draftsStore.enqueueOp(scope, { v: 1, op: 'build-start', lotId: 'lot-1', buildingId: 'well' });
    assert.equal(enq2.ok, true);
    assert.equal((await composer.getPendingSummary()).count, 2);

    // 1. 三种状态门禁：preparing / busy / recovery-required 全部禁止提交且保留草稿
    for (const blockedStatus of ['preparing', 'busy', 'recovery-required']) {
        zl.setStatus(blockedStatus);
        const res = await composer.submitTurn({ playerText: 'try submit' });
        assert.equal(res.ok, false);
        assert.equal(res.reason, `zero-layer-${blockedStatus}`);
        assert.equal(res.draftPreserved, true);
        assert.ok(res.guidance.length > 0);
    }
    zl.setStatus('published');
    assert.equal(submittedInputs.length, 0);
    assert.equal((await composer.getPendingSummary()).count, 2);

    // 2. 失败生命周期：submitZeroLayerInput 抛错 -> 保留草稿
    submitMode = 'throw';
    const failRes = await composer.submitTurn({ playerText: 'fail once' });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.draftPreserved, true);
    assert.equal((await composer.getPendingSummary()).count, 2);

    // 3. 取消生命周期：进入 busy 后回到 published 但 head 未推进 -> 保留草稿且保留同一 batchId
    submitMode = 'cancel';
    const cancelRes = await composer.submitTurn({ playerText: 'cancelled turn' });
    assert.equal(cancelRes.ok, false);
    assert.equal(cancelRes.reason, 'turn-cancelled-or-failed');
    assert.equal(cancelRes.draftPreserved, true);
    const summaryAfterCancel = await composer.getPendingSummary();
    assert.equal(summaryAfterCancel.count, 2);
    const preservedBatchId = summaryAfterCancel.batchId;
    assert.ok(preservedBatchId, 'batchId should be persisted across retries');

    // 4. 宿主 Enter 发送（不带 <surv-turn>）推进了 headTurnId -> 同分支草稿不丢失！
    zl.publishTurn('宿主直接按 Enter 发送的普通消息', '宿主响应');
    await logicalSource.read({ force: true });
    const afterHostEnter = await composer.getPendingSummary();
    assert.equal(afterHostEnter.count, 2, 'drafts must survive host Enter turn on same branch');

    // 5. 切分支隔离：切到 branch-b 看不到 branch-main 的草稿；切回 branch-main 仍在
    zl.switchBranch('branch-b', [{ turnId: 't0', parentTurnId: null, input: 'init', body: 'day 1' }]);
    await logicalSource.read({ force: true });
    assert.equal((await composer.getPendingSummary()).count, 0, 'drafts must not leak across branches');

    zl.switchBranch('branch-main');
    await logicalSource.read({ force: true });
    assert.equal((await composer.getPendingSummary()).count, 2, 'drafts restored when returning to original branch');

    // 6. 成功提交生命周期：新 head 的 input 中出现同一 batchId -> 清除草稿！
    submitMode = 'publish';
    const okRes = await composer.submitTurn({ playerText: '正式建造水井' });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.batchId, preservedBatchId);
    assert.equal(okRes.opsCount, 2);
    assert.equal(okRes.clearedDraft, true);
    assert.equal((await composer.getPendingSummary()).count, 0);

    // 校验已发布回合的 input 确实包含原始 ops 与 batchId
    const latestSnap = await logicalSource.read({ force: true });
    const latestTurn = latestSnap.turns[latestSnap.turns.length - 1];
    const parsedHead = parseTurnBlock(latestTurn.input);
    assert.equal(parsedHead.ok, true);
    assert.equal(parsedHead.batchId, preservedBatchId);
    assert.equal(parsedHead.ops.length, 2);
    assert.equal(parsedHead.ops[0].op, 'combat-panel');
    assert.equal(parsedHead.ops[1].op, 'build-start');

    // 7. 提交中途切分支生命周期：草稿保留不清除
    const scopeAfter = { sessionId: latestSnap.sessionId, branchId: latestSnap.branchId, headTurnId: latestSnap.headTurnId };
    await draftsStore.enqueueOp(scopeAfter, { v: 1, op: 'clock', advance: 1 });
    submitMode = 'branch-switch';
    const swRes = await composer.submitTurn({ playerText: 'switching mid-flight' });
    assert.equal(swRes.ok, false);
    assert.equal(swRes.draftPreserved, true);
    // 切回原分支验证草稿未被误删
    zl.switchBranch('branch-main');
    await logicalSource.read({ force: true });
    assert.equal((await composer.getPendingSummary()).count, 1);
});

test('turn-composer: a published head with the same 24-character prefix but another batch must preserve drafts', async () => {
    const zl = createInteractiveZeroLayer();
    const logicalSource = createLogicalChatSource(zl.api);
    const draftsStore = createDraftsStore({ indexedDB: null });
    const op = { v: 1, op: 'clock', advance: 1 };
    await draftsStore.enqueueOp(await logicalSource.read(), op);
    const prefix = '巡'.repeat(24);
    const composer = createTurnComposer({
        logicalSource, draftsStore,
        submitZeroLayerInput: async () => {
            const other = composeTurnInput({ playerText: prefix + '东', ops: [op], batchId: 'other_batch' });
            zl.publishTurn(other.input);
            return { ok: true };
        },
    });
    const res = await composer.submitTurn({ playerText: prefix + '西' });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'turn-not-published');
    assert.equal((await composer.getPendingSummary()).count, 1);
});

test('camp-engine: unknown opening scenario uses the first configured starting resources', () => {
    const camp = createInitialCampState({
        resources: [{ id: 'water', initial: 0 }],
        scenarios: { shelter: { startingResources: { water: 12 } } },
    }, { scenarioId: 'open_wasteland' });
    assert.equal(camp.resources.water, 12);
});

test('turn-input-bar renders pending op count, disables on recovery-required, and clears after publish', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="host"></div></body></html>');
    const zl = createInteractiveZeroLayer([{ turnId: 't0', parentTurnId: null, input: 'init', body: 'day 1' }]);
    const logicalSource = createLogicalChatSource(zl.api);
    const draftsStore = createDraftsStore({ indexedDB: null });
    const composer = createTurnComposer({
        logicalSource,
        draftsStore,
        pollIntervalMs: 10,
        submitZeroLayerInput: async (input) => {
            zl.setStatus('busy');
            setTimeout(() => zl.publishTurn(input, 'ok'), 15);
            return { ok: true };
        },
    });
    const snap = await logicalSource.read();
    await draftsStore.enqueueOp({ sessionId: snap.sessionId, branchId: snap.branchId, headTurnId: snap.headTurnId }, {
        v: 1, op: 'clock', advance: 1,
    });

    const bar = createTurnInputBar({ global: dom.window, turnComposer: composer, logicalSource, draftsStore });
    try {
        bar.mount(dom.window.document.getElementById('host'));
        await bar.refresh();
        const badge = dom.window.document.querySelector('[data-survival-pending-badge]');
        const btn = dom.window.document.querySelector('[data-survival-turn-submit]');
        const textarea = dom.window.document.querySelector('[data-survival-turn-input]');
        assert.equal(badge.textContent, '1 项待提交');
        assert.equal(btn.disabled, false);

        // recovery-required 禁用提交并显示引导
        zl.setStatus('recovery-required');
        await logicalSource.read({ force: true });
        await bar.refresh();
        assert.equal(btn.disabled, true);
        assert.ok(dom.window.document.querySelector('[data-survival-status-note]').textContent.includes('确认放弃未保存回合'));

        // 恢复 published 后提交并清空
        zl.setStatus('published');
        await logicalSource.read({ force: true });
        await bar.refresh();
        assert.equal(btn.disabled, false);
        textarea.value = '继续行动';
        const res = await bar.submit();
        assert.equal(res.ok, true);
        assert.equal(textarea.value, '');
        assert.equal(badge.textContent, '0 项待提交');
    } finally {
        bar.destroy();
        dom.window.close();
    }
});

test('turn-composer auto-recovers stale recovery-required turn when recoverZeroLayer API is available', async () => {
    const zl = createInteractiveZeroLayer([{ turnId: 't0', parentTurnId: null, input: 'init', body: 'day 1' }]);
    zl.setStatus('recovery-required');
    const logicalSource = createLogicalChatSource(zl.api);
    const draftsStore = createDraftsStore({ indexedDB: null });
    let recoverCalls = 0;

    const composer = createTurnComposer({
        logicalSource,
        draftsStore,
        pollIntervalMs: 10,
        recoverZeroLayer: async (opts) => {
            recoverCalls += 1;
            assert.equal(opts?.abandonUnpublished, true);
            zl.setStatus('published');
            return { ok: true, action: 'abandoned' };
        },
        submitZeroLayerInput: async (input) => {
            zl.setStatus('busy');
            setTimeout(() => zl.publishTurn(input, '自动恢复后成功生成正文'), 15);
            return { ok: true };
        },
    });

    const res = await composer.submitTurn({ playerText: '前往查看苏禾的新发现' });
    assert.equal(recoverCalls, 1, 'must invoke recoverZeroLayer once to clear stale recovery-required state');
    assert.equal(res.ok, true, 'submitTurn must succeed seamlessly after automatic recovery');
});
