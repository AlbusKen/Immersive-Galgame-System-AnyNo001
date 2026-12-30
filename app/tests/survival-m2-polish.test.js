import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { JSDOM } from 'jsdom';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { getCampUnlockStatus } from '../src/survival/camp-engine.js';
import { createSurvivalIgsHud } from '../src/visual/survival/survival-igs-hud.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { parseEventChoicesTag, replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { DEFAULT_REALTIME_DAY_MS } from '../src/survival/world-clock-sync.js';
import { computeGameClock24h, computeSyncedRealtimeAdvance } from '../src/survival/realtime-clock-engine.js';
import {
    applyThreatClueOp,
    getReconCluesCap,
    getThreatActionLabels,
    getThreatHudView,
    listZoneThreatTraces,
} from '../src/survival/threat-intel-engine.js';
import { getBuildingUseView } from '../src/survival/building-use-engine.js';
import { createDraftsStore, draftScopeKey } from '../src/survival/turn-journal/drafts-store.js';
import { compactPendingDraftOps, createTurnComposer } from '../src/survival/turn-composer.js';
import {
    buildImmersiveEventOpeningPrompt,
    extractOutcomeNarrativeExcerpt,
    resolvePresetChoicePayload,
} from '../src/survival/camp-event-runner.js';
import { createImmersiveSegmentRunner } from '../src/survival/immersive-segment-runner.js';
import { applyEventResolveOp, rollDailySpecialEvent } from '../src/survival/camp-events.js';
import { createCampPanel, resolveDestinationBgSpec } from '../src/visual/survival/camp-panel.js';
import { createCampEventDirector } from '../src/survival/camp-event-director.js';
import { previewCampSkillCheck } from '../src/survival/camp-skill-check.js';
import {
    buildChatterPromptMessages,
    buildContextualFallbackChatterPool,
    createCampChatterDirector,
} from '../src/survival/camp-chatter-director.js';
import {
    getDestinationBgSpec,
    getHomesteadArtUrl,
    getOutcomeIllustrationSpec,
    getZoneTerrainUrl,
} from '../src/visual/survival/camp-panel-icons.js';
import { CAMP_PANEL_CSS } from '../src/visual/survival/camp-panel-style.js';
import { renderRingMapHtml } from '../src/visual/survival/camp-panel-map.js';
import { createCampRoamingController } from '../src/visual/survival/camp-roaming.js';
import { listHomesteadForZone } from '../src/survival/homestead-engine.js';
import { listUnlockedZones } from '../src/survival/zone-map-engine.js';
import {
    buildLedExpeditionCommandPrompt,
    buildLedExpeditionDepartPrompt,
    formatExpeditionScopedBrief,
} from '../src/survival/expedition-planner.js';
import { listUnlockedQuestDestinations } from '../src/survival/quest-chain-engine.js';
import { isBuildingAllowedInBiome } from '../src/survival/zone-biome-rules.js';
import { SURVIVAL_BG_MANIFEST } from '../src/survival/survival-bg-manifest.js';
import { SURVIVAL_BG_ASSETS, matchSurvivalBackground } from '../src/survival/survival-bg-catalog.js';
import { SURVIVAL_BG_ASSETS_DIR } from '../scripts/gen-survival-bg-manifest.mjs';

function makeTurn(ordinal, ops = [], body = '营地一切如常。') {
    return {
        turnId: `t_${ordinal}`,
        parentTurnId: ordinal > 1 ? `t_${ordinal - 1}` : null,
        ordinal,
        input: formatTurnBlock({ batchId: `b_${ordinal}`, ops }).block,
        body,
    };
}

test('Homestead art assets: maps all crop/livestock states to dedicated Oil cutouts and Desk charcoal sketches with zero SVG', () => {
    assert.ok(getHomesteadArtUrl('bed', { cropId: null, tarpCovered: false }, 'oil').includes('hs-crop-empty.webp'));
    assert.ok(getHomesteadArtUrl('bed', { cropId: 'gray_potato', tarpCovered: false }, 'oil').includes('hs-crop-growing.webp'));
    assert.ok(getHomesteadArtUrl('bed', { cropId: 'gray_potato', tarpCovered: true }, 'oil').includes('hs-crop-tarp.webp'));
    assert.ok(getHomesteadArtUrl('pen', { speciesId: null, count: 0 }, 'oil').includes('hs-pen-empty.webp'));
    assert.ok(getHomesteadArtUrl('pen', { speciesId: 'coop_chicken', count: 2 }, 'oil').includes('hs-pen-chicken.webp'));
    assert.ok(getHomesteadArtUrl('pen', { speciesId: 'ash_rabbit', count: 2 }, 'oil').includes('hs-pen-rabbit.webp'));
    assert.ok(getHomesteadArtUrl('pen', { speciesId: 'wasteland_goat', count: 1 }, 'oil').includes('hs-pen-goat.webp'));
    assert.ok(getHomesteadArtUrl('bed', { cropId: 'gray_potato' }, 'desk').includes('desk-sketch-garden.webp'));
    assert.ok(getHomesteadArtUrl('pen', { speciesId: 'coop_chicken', count: 2 }, 'desk').includes('desk-sketch-pen.webp'));

    const cfg = buildSampleSurvivalConfig();
    const st = replayJournal([
        makeTurn(1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'hs-art' },
            { v: 1, op: 'zone-expand', zoneId: 'farm_slope', free: true },
        ]),
    ], cfg, { sessionId: 's-hs-art' });

    const html = renderRingMapHtml({
        camp: st.camp,
        config: cfg,
        survivors: st.survivors,
        clock: st.clock,
        viewMode: 'oil',
        activeZone: st.zones.byId.farm_slope,
        unlockedZones: listUnlockedZones(st),
        homesteadData: listHomesteadForZone(st, 'farm_slope'),
    });
    assert.ok(html.includes('igs-hs-sprite'), 'renders dedicated isometric sprite image');
    assert.ok(html.includes('hs-crop-growing.webp'));
    assert.ok(html.includes('hs-pen-chicken.webp'));
    assert.equal(html.includes('<svg'), false, 'must stay zero inline SVG');
});

test('Timed building-use & real-time clock continuity: consumes real time, ticks 24h clock proportionally, and NEVER snaps clock backwards on completion', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'timed-use' },
        { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-core:simmer_soup', jobId: 'job_soup_1' },
    ]);
    const runningState = replayJournal([t1], cfg, { sessionId: 's-timed' });

    // 熬一锅热汤：0.25 时段 = 1.5 小时 = 30 秒（8 分钟 = 24 小时体系）
    const view = getBuildingUseView(runningState, cfg, 'lot-core', { dayMs: DEFAULT_REALTIME_DAY_MS });
    const soupAct = view.actions.find((a) => a.id === 'simmer_soup');
    assert.equal(soupAct.running, true);
    assert.equal(soupAct.timing.gameText, '1.5小时');
    assert.equal(soupAct.timing.realText, '00:30');

    // 经过 30 秒完工瞬间：completedQueueJobs 命中，且 nextSubSlotMs 必须保留 30000ms（07:30），绝不倒跳回 06:00！
    const advDone = computeSyncedRealtimeAdvance({
        state: runningState,
        anchorUtcMs: 1_760_000_000_000,
        nowUtcMs: 1_760_000_030_000,
        dayMs: DEFAULT_REALTIME_DAY_MS,
        carriedSubSlotMs: 0,
    });
    assert.equal(advDone.active, true);
    assert.deepEqual(advDone.completedQueueJobs, ['job_soup_1']);
    assert.equal(advDone.advanceSlots, 0);
    assert.equal(advDone.nextSubSlotMs, 30_000, 'completed short job must preserve elapsed sub-slot minutes');
    assert.equal(computeGameClock24h(runningState.clock, advDone.subSlotRatio).hhmm, '07:30');

    // 执行 camp-work-complete 后热餐 buff 与士气生效，且当日标记已用
    const { preview: afterDone } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'camp-work-complete', jobId: 'job_soup_1' },
    ], cfg, { sessionId: 's-timed' });
    assert.equal(afterDone.camp.battleBuff?.id, 'hot_meal');
    assert.equal(afterDone.camp.workQueue.length, 0);
    const viewAfter = getBuildingUseView(afterDone, cfg, 'lot-core', { dayMs: DEFAULT_REALTIME_DAY_MS });
    assert.equal(viewAfter.actions.find((a) => a.id === 'simmer_soup').exhausted, true);
});

test('Earned threat clues: archetype-matched facility deduction, elimination hints, ground traces, and passive recon cap', () => {
    const cfg = buildSampleSurvivalConfig();
    const baseOps = [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'clue-depth' },
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1b' },
        { v: 1, op: 'build-start', lotId: 'lot-1d', buildingId: 'wall' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1d' },
        { v: 1, op: 'clock', advance: 4, reason: '日1' },
        { v: 1, op: 'clock', advance: 4, reason: '日2完工' },
        {
            v: 1,
            op: 'threat-plan',
            threatId: 'thr_zomb_5',
            archetype: 'zombie_horde',
            title: '游荡尸群压境',
            omen: '旧国道方向传来断续拖沓声……',
            severity: 28,
            maxIntel: 5,
            countdownSlots: 10,
            isCombatThreat: true,
        },
    ];
    const t1 = makeTurn(1, baseOps);

    // 1. 查错方向：对「丧尸尸潮」去验看水井（高智力通过检定）→ 0 线索，且排除「酸雨毒雾」！
    const { preview: wrongCheck } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'building-use', lotId: 'lot-1b', actionId: 'test_water' },
    ], cfg, { sessionId: 's-clue-2', getAbilityScore: () => 18 });
    assert.equal(wrongCheck.threat.active.intelLevel, 0, 'unrelated facility check must NOT award free clue');
    assert.ok(wrongCheck.threat.active.eliminatedArchetypes.includes('acid_rain'), 'wrong facility check should record elimination deduction');

    // 2. 查对方向：对「丧尸尸潮」登墙巡哨（高感知通过检定）→ 真实获得 1 条对口线索！
    const { preview: rightCheck } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'building-use', lotId: 'lot-1d', actionId: 'patrol_wall' },
    ], cfg, { sessionId: 's-clue-2', getAbilityScore: () => 18 });
    assert.equal(rightCheck.threat.active.intelLevel, 1, 'matching facility check yields real clue');

    // 3. 实景地面异常物证：建成围墙后已解锁外墙带与荒原路口，尸潮痕迹真实落在对应解锁分区，勘查后消失且推进线索！
    const traces = listZoneThreatTraces(rightCheck, 'outer_wall');
    assert.ok(traces.length >= 1, 'active threat spawns inspectable physical ground trace in unlocked outer_wall zone');
    const tr = traces[0];
    const { preview: afterTrace } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'building-use', lotId: 'lot-1d', actionId: 'patrol_wall' },
        { v: 1, op: 'threat-clue', threatId: 'thr_zomb_5', channel: 'field-trace', clueKey: tr.clueKey, sourceName: tr.sourceName, text: tr.clueText },
    ], cfg, { sessionId: 's-clue-2', getAbilityScore: () => 18 });
    assert.equal(afterTrace.threat.active.intelLevel, 2);
    assert.equal(listZoneThreatTraces(afterTrace, 'outer_wall').some((x) => x.clueKey === tr.clueKey), false, 'inspected ground trace disappears');

    // 4. 被动外围侦查上限（maxIntel=5 -> reconCap=2）：第 3 次外围侦查必须被拒收！
    assert.equal(getReconCluesCap(5), 2);
    const reconSpam = replayWithPendingDrafts([t1], [
        { v: 1, op: 'camp-work-start', kind: 'recon', targetId: 'thr_zomb_5', jobId: 'r1' },
        { v: 1, op: 'camp-work-complete', jobId: 'r1' },
        { v: 1, op: 'camp-work-start', kind: 'recon', targetId: 'thr_zomb_5', jobId: 'r2' },
        { v: 1, op: 'camp-work-complete', jobId: 'r2' },
        { v: 1, op: 'camp-work-start', kind: 'recon', targetId: 'thr_zomb_5', jobId: 'r3' },
    ], cfg, { sessionId: 's-clue' });
    assert.equal(reconSpam.preview.threat.active.intelLevel, 2);
    assert.ok(reconSpam.pendingRejected.some((r) => r.reason === 'recon-cap-reached'), 'cannot spam recon past cap');
});

test('Context-aware threat action labels: fog-of-war uses 遭遇 without spoiling, combat/disaster types use tailored verbs', () => {
    const unknownArrived = getThreatActionLabels({ arrived: true, intelStage: 0, archetype: 'acid_rain', isCombatThreat: false });
    assert.equal(unknownArrived.stripLabel, '遭遇');
    assert.equal(unknownArrived.primaryLabel, '直面遭遇（未侦明 · 可能直接判定）');
    assert.equal(unknownArrived.isUnknown, true);

    const acidRevealed = getThreatActionLabels({ arrived: true, intelStage: 2, archetype: 'acid_rain', isCombatThreat: false });
    assert.equal(acidRevealed.stripLabel, '抗灾');
    assert.equal(acidRevealed.primaryLabel, '硬抗酸雨');
    assert.equal(acidRevealed.canDirectCombat, false);

    const freezeRevealed = getThreatActionLabels({ arrived: true, intelStage: 1, archetype: 'deep_freeze', isCombatThreat: false });
    assert.equal(freezeRevealed.stripLabel, '御寒');
    assert.equal(freezeRevealed.primaryLabel, '挺过寒潮');

    const beastsRevealed = getThreatActionLabels({ arrived: true, intelStage: 2, archetype: 'mutant_beasts', isCombatThreat: true });
    assert.equal(beastsRevealed.stripLabel, '驱猎');
    assert.equal(beastsRevealed.primaryLabel, '⚔ 亲赴驱猎');

    const raidersRevealed = getThreatActionLabels({ arrived: true, intelStage: 2, archetype: 'raider_ambush', isCombatThreat: true });
    assert.equal(raidersRevealed.stripLabel, '交锋');
    assert.equal(raidersRevealed.primaryLabel, '⚔ 亲自交锋');

    const hordeRevealed = getThreatActionLabels({ arrived: true, intelStage: 2, archetype: 'zombie_horde', isCombatThreat: true });
    assert.equal(hordeRevealed.stripLabel, '迎战');
    assert.equal(hordeRevealed.primaryLabel, '⚔ 亲率迎战');
});

test('AI-driven roamer chatter director: generates fog-safe dynamic lines via secondary LLM and injects into camp-roaming controller', async () => {
    const cfg = buildSampleSurvivalConfig();
    const st = replayJournal([
        makeTurn(1, [
            {
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'chatter-ai',
                protagonist: { name: '林野', occupation: '退役工兵' },
            },
            {
                v: 1,
                op: 'threat-plan',
                threatId: 'thr_hidden',
                archetype: 'raider_ambush',
                title: '铁锈帮秘密摸点',
                omen: '远山坡闪过一道反光……',
                severity: 22,
                maxIntel: 3,
                countdownSlots: 8,
            },
        ]),
    ], cfg, { sessionId: 's-chatter' });

    // 验证 0/3 迷雾时发给 AI 的提示词绝对不剧透真实威胁名「铁锈帮秘密摸点」
    const msgs = buildChatterPromptMessages({ state: st, config: cfg });
    assert.equal(msgs[1].content.includes('铁锈帮秘密摸点'), false, 'chatter prompt must respect 0/N fog of war');
    assert.equal(st.threat.active.intelLevel, 0);
    assert.doesNotMatch(msgs[1].content, /远山坡闪过一道反光/);
    assert.match(msgs[1].content, /目前防线暂静/);
    assert.equal(applyThreatClueOp(st, { channel: 'igs-event', threatId: 'thr_hidden' }).intelLevel, 1);
    const detected = buildChatterPromptMessages({ state: st, config: cfg });
    assert.ok(detected[1].content.includes(getThreatHudView(st).displayTitle));

    const memStore = new Map();
    const storage = {
        getItem: (k) => memStore.get(k) ?? null,
        setItem: (k, v) => memStore.set(k, String(v)),
    };
    let llmCalls = 0;
    const director = createCampChatterDirector({
        storage,
        getScopeKey: () => 'sess|main',
        secondaryLlm: {
            async request() {
                llmCalls += 1;
                return {
                    ok: true,
                    text: JSON.stringify({
                        solo: {
                            m1: ['昨晚没睡好', '砖窑梁木得再加两根撑子。', '山坡那道反光叫人心里发毛。'],
                            w_suhe: ['刚晾好几把止血苦艾。', '这风向吹得人眼皮直跳。'],
                        },
                        pairs: [
                            { a: 'm1', b: 'w_suhe', lineA: '药包里的绷带还够用吗？', lineB: '省着点缠，够应付一阵子。' },
                        ],
                    }),
                };
            },
        },
    });

    const res = await director.maybeRefresh({ state: st, config: cfg });
    assert.equal(res.ok, true);
    assert.equal(res.source, 'ai');
    assert.equal(llmCalls, 1);
    // 第 1 天自动过滤「昨晚没睡好」避免时空穿帮
    assert.equal(res.pool.solo.m1.includes('昨晚没睡好'), false);
    assert.ok(res.pool.solo.m1.includes('砖窑梁木得再加两根撑子。'));

    // 注入漫步控制器后，小人气泡直接采用 AI 动态台词
    const ctrl = createCampRoamingController({ tickMs: 200 });
    ctrl.setChatterPool(res.pool);
    ctrl.sync({
        camp: st.camp,
        clock: st.clock,
        survivors: st.survivors,
        expeditions: st.expeditions,
        activeZoneId: 'kiln_yard',
        unlockedZones: listUnlockedZones(st),
    });
    const m1Actor = ctrl.getSnapshot().find((a) => a.id === 'm1');
    assert.ok(res.pool.solo.m1.includes(m1Actor.bubble), `expected AI line, got: ${m1Actor.bubble}`);
    ctrl.destroy();

    // 离线兜底台词随营地状态变化
    const fb = buildContextualFallbackChatterPool(st);
    assert.ok(fb.solo.m1.length >= 3);
});

test('主角施工、值守锚定地块，取消途中回调，撤岗后恢复移动', () => {
    const ctrl = createCampRoamingController();
    const camp = { assignments: {}, lots: { a: { id: 'a' } } };
    const sync = () => ctrl.sync({ camp, lotCoords: new Map([['a', { xPct: 26, yPct: 40 }]]) });
    const arrived = () => assert.fail('派驻后不应执行走近回调');
    sync();
    ctrl.moveLeadTo(85, 82, { onArrive: arrived });
    camp.assignments.lead = 'build:a';
    camp.lots.a.project = { buildingId: 'well', status: 'building', workers: ['lead'] };
    const check = () => {
        sync();
        assert.equal(ctrl.getSnapshot().some(actor => actor.id === 'lead'), false);
        assert.deepEqual(ctrl.getActorPosition('lead'), { x: 26, y: 40, source: 'station' });
        assert.deepEqual(ctrl.moveLeadTo(12, 30, { onArrive: arrived }), { ok: false, reason: 'busy' });
    };
    check();
    delete camp.assignments.lead;
    check();
    delete camp.lots.a.project;
    camp.lots.a.building = { buildingId: 'well', level: 1 };
    camp.assignments.lead = 'a';
    check();
    delete camp.assignments.lead;
    sync();
    assert.equal(ctrl.moveLeadTo(30, 50).ok, true);
    ctrl.destroy();
});

test('Homestead z-index stacking & protagonist facility-use movement lock', () => {
    // 1. CSS 层级：小人漫游层（z-index: 48）必须严格高于农牧种养层（z-index: 16），且悬停农田不得越层遮挡小人
    const roamingZMatch = CAMP_PANEL_CSS.match(/\.igs-iso-roaming-layer\s*\{\s*z-index:\s*(\d+)/);
    const homesteadZMatch = CAMP_PANEL_CSS.match(/\.igs-homestead-layer\s*\{\s*z-index:\s*(\d+)/);
    assert.ok(roamingZMatch && homesteadZMatch, 'explicit z-index must be declared for roaming and homestead layers');
    assert.ok(Number(roamingZMatch[1]) > Number(homesteadZMatch[1]), 'roamers must paint cleanly ABOVE homestead beds/pens');
    assert.equal(CAMP_PANEL_CSS.includes('z-index: 88 !important'), false, 'homestead hover must not leapfrog roamers');

    // 2. 主角在井边打水期间，不得并发启动第二项设施使用，且禁止移动直到完工。
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn(1, [
        {
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'lead-lock',
            protagonist: { name: '林野', occupation: '退役工兵' },
        },
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '日1' },
        { v: 1, op: 'clock', advance: 4, reason: '落成水井' },
    ]);
    const assigned = replayJournal([t1], cfg, { sessionId: 's-lock' });
    assert.equal(assigned.camp.assignments.lead, 'lot-1b', '竣工自动转值守');
    const started = replayWithPendingDrafts([t1], [
        { v: 1, op: 'unassign', survivorId: 'lead' },
        { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-1b:draw_water', jobId: 'job_nap_1' },
        { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-core:stoke_fire', jobId: 'job_fire_2' },
    ], cfg, { sessionId: 's-lock' });
    assert.equal(started.preview.camp.assignments.lead, undefined);
    assert.ok(started.pendingRejected.some((r) => r.reason === 'protagonist-busy-building-use'), 'concurrent building-use rejected');

    const hearthView = getBuildingUseView(started.preview, cfg, 'lot-core', { dayMs: DEFAULT_REALTIME_DAY_MS });
    const stoke = hearthView.actions.find((a) => a.id === 'stoke_fire');
    assert.equal(stoke.blockedByLeadBusy, true);
    assert.equal(stoke.disabled, true);
    assert.equal(stoke.disabledReason, '主角忙碌中');

    // 漫游控制器在 building-use 阶段锁定主角棋子，禁止 moveLeadTo 自由移动；任务释放后恢复可控
    const ctrl = createCampRoamingController({ tickMs: 200 });
    ctrl.sync({
        camp: started.preview.camp,
        clock: started.preview.clock,
        survivors: started.preview.survivors,
        expeditions: started.preview.expeditions,
        activeZoneId: 'kiln_yard',
        unlockedZones: listUnlockedZones(started.preview),
    });
    ctrl.dispatchToTask({
        taskId: 'job_nap_1',
        actorIds: ['lead'],
        survivorsById: started.preview.survivors.byId,
        targetX: 38,
        targetY: 54,
        phase: 'building-use',
        arriveBubbles: { lead: '井边打水' },
    });
    const blockedMove = ctrl.moveLeadTo(70, 62);
    assert.equal(blockedMove.ok, false);
    assert.equal(blockedMove.reason, 'busy');

    ctrl.releaseTask('job_nap_1');
    const freeMove = ctrl.moveLeadTo(70, 62);
    assert.equal(freeMove.ok, true);
    ctrl.destroy();
});

test('Outcome modal artwork specs & expedition destination card focal framing', () => {
    // 1. 危机/袭击/事件结算插图按题材精准分流
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'acid_rain' }).url.includes('outcome-acid-rain.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'zombie_horde' }).url.includes('outcome-horde-defense.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'mutant_beasts' }).url.includes('outcome-beast-night-raid.webp'));
    const coldSpec = getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'deep_freeze' });
    assert.ok(coldSpec.url.includes('outcome-cold-snap.webp'));
    assert.equal(coldSpec.focalPos, '50% 75%', 'cold snap shifts upward to keep dark lower band behind white title');
    assert.ok(getOutcomeIllustrationSpec({ kind: 'raid', title: '铁锈帮夜袭' }).url.includes('outcome-raid-clash.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '伤病救治' }).url.includes('outcome-medical-care.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '蓄水池滤芯渗漏' }).url.includes('outcome-water-farm.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '储藏室物资失窃' }).url.includes('outcome-supply-theft.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '工坊棚架坍塌抢险' }).url.includes('outcome-workshop-collapse.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'camp_hazard', title: '工棚失火' }).url.includes('outcome-workshop-collapse.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'incident', title: '营地骚动' }).url.includes('outcome-camp-dispute.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '营内分配争吵冲突' }).url.includes('outcome-camp-dispute.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'visitor', title: '过路行商' }).url.includes('outcome-stranger-visitor.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '东门陌生来访者叩门' }).url.includes('outcome-stranger-visitor.webp'));
    // 通用兜底从 bg-brick-kiln-camp.webp 切换为 outcome-camp-general.webp
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '旧砖窑篝火晚会' }).url.includes('outcome-camp-general.webp'));
    assert.ok(getOutcomeIllustrationSpec({}).url.includes('outcome-camp-general.webp'));
    // 1b. 探险结果 5 类映射（含中性废墟搜刮兜底）
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', archetype: 'haul' }).url.includes('outcome-expedition-haul.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', title: '满载返营' }).url.includes('outcome-expedition-haul.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', archetype: 'retreat' }).url.includes('outcome-expedition-retreat.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', title: '负伤撤回' }).url.includes('outcome-expedition-retreat.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', archetype: 'combat' }).url.includes('outcome-expedition-combat.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', title: '遇敌交火战斗' }).url.includes('outcome-expedition-combat.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', archetype: 'recruit' }).url.includes('outcome-expedition-recruit.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', title: '废墟遇见幸存者招募' }).url.includes('outcome-expedition-recruit.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', archetype: 'scavenge' }).url.includes('outcome-expedition-scavenge.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'expedition', title: '废墟遗迹勘察' }).url.includes('outcome-expedition-scavenge.webp'));

    // 1c. 17 张新配图全部落盘并登记进 survival-bg-manifest，且 bg-brick-kiln-camp 与阅读器背景映射未受影响
    const expectedOutcomeFiles = [
        'outcome-camp-general.webp',
        'outcome-stranger-visitor.webp',
        'outcome-acid-rain.webp',
        'outcome-horde-defense.webp',
        'outcome-beast-night-raid.webp',
        'outcome-cold-snap.webp',
        'outcome-raid-clash.webp',
        'outcome-medical-care.webp',
        'outcome-water-farm.webp',
        'outcome-supply-theft.webp',
        'outcome-workshop-collapse.webp',
        'outcome-camp-dispute.webp',
        'outcome-expedition-haul.webp',
        'outcome-expedition-retreat.webp',
        'outcome-expedition-combat.webp',
        'outcome-expedition-recruit.webp',
        'outcome-expedition-scavenge.webp',
    ];
    const manifestFiles = new Set(SURVIVAL_BG_MANIFEST.map((item) => item.file));
    assert.equal(SURVIVAL_BG_MANIFEST.length, 31, 'manifest should contain 14 existing + 17 outcome assets');
    for (const file of expectedOutcomeFiles) {
        const absPath = path.join(SURVIVAL_BG_ASSETS_DIR, file);
        assert.ok(fs.existsSync(absPath) && fs.statSync(absPath).size > 0, `missing or empty outcome asset: ${file}`);
        assert.ok(manifestFiles.has(file), `outcome asset must be registered in SURVIVAL_BG_MANIFEST: ${file}`);
    }
    const brickKilnPath = path.join(SURVIVAL_BG_ASSETS_DIR, 'bg-brick-kiln-camp.webp');
    assert.ok(fs.existsSync(brickKilnPath) && fs.statSync(brickKilnPath).size > 0, 'bg-brick-kiln-camp.webp must remain intact');
    assert.ok(SURVIVAL_BG_ASSETS.brick_kiln_camp.includes('bg-brick-kiln-camp.webp'), 'reader catalog brick_kiln_camp URL unchanged');
    assert.ok(matchSurvivalBackground({ scene: '旧砖窖避难所' }).url.includes('bg-brick-kiln-camp.webp'), 'reader scene matcher keeps brick kiln camp bg');
    assert.ok(matchSurvivalBackground({ scene: '未知据点' }, { campEstablished: true }).url.includes('bg-brick-kiln-camp.webp'));

    // 2. 探险目的地卡片聚焦点按实景原画主体定制，且 16:9 独立画幅无遮挡
    const clinic = getDestinationBgSpec('dest_clinic', '废墟社区诊所');
    assert.ok(clinic.url.includes('bg-abandoned-clinic.webp'));
    assert.equal(clinic.focalPos, '52% 62%');

    const highway = getDestinationBgSpec('dest_gas', '旧国道加油站');
    assert.ok(highway.url.includes('bg-ash-highway.webp'));
    assert.equal(highway.focalPos, '54% 56%');

    const market = getDestinationBgSpec('dest_market', '废弃超市');
    assert.ok(market.url.includes('bg-ruined-supermarket.webp'));
    assert.equal(market.focalPos, '46% 62%');

    const tower = getDestinationBgSpec('dest_tower', '北坡信号铁塔');
    // f3266924 将高架下货运站(depot)分配给 bg-raider-ambush，北坡信号铁塔(tower)改为 bg-forest-ruins (50% 58%) 以实现五处探索点互不撞图
    assert.ok(tower.url.includes('bg-forest-ruins.webp'));
    assert.equal(tower.focalPos, '50% 58%');

    // bgColdNight 探索目的地卡保持旧场景图 bg-cold-night-shelter.webp（56% 54%），不与寒潮事件结果弹窗的 outcome-cold-snap 串用
    const coldBunkerDest = resolveDestinationBgSpec({ id: 'reg_r2_cold', name: '雪夜冻土避难所', bgKey: 'bgColdNight' });
    assert.ok(coldBunkerDest.url.includes('bg-cold-night-shelter.webp'));
    assert.equal(coldBunkerDest.focalPos, '56% 54%');
    const coldBunkerById = getDestinationBgSpec('cold_bunker', '');
    assert.ok(coldBunkerById.url.includes('bg-cold-night-shelter.webp'));
    assert.equal(coldBunkerById.focalPos, '56% 54%');

    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-dest-media'), 'destination card uses dedicated unobstructed 16:9 media wrapper');
    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-outcome-modal'), 'outcome modal styles included');
});

test('Outcome semantics: every explicit kind/archetype beats misleading narrative keywords', async (t) => {
    const categories = [
        [['acid_rain'], 'acid-rain', '尸潮感染来袭'],
        [['zombie_horde'], 'horde-defense', '酸雨侵袭'],
        [['mutant_beasts', 'mutant_beast'], 'beast-night-raid', '酸雨侵袭'],
        [['deep_freeze'], 'cold-snap', '酸雨侵袭'],
        [['raider_ambush', 'raid'], 'raid-clash', '寒潮中净水仓库遇袭、守卫冻伤'],
        [['medical_care'], 'medical-care', '伤员感染求救，尸群远去'],
        [['water_farm'], 'water-farm', '酸雨侵袭'],
        [['supply_theft'], 'supply-theft', '水井旁的仓库'],
        [['workshop_collapse', 'camp_hazard'], 'workshop-collapse', '水井旁的仓库'],
        [['camp_dispute', 'incident'], 'camp-dispute', '酸雨侵袭'],
        [['stranger_visitor', 'visitor', 'stranger'], 'stranger-visitor', '陌生访客求水，伤员感染'],
        [['camp_general'], 'camp-general', '寒潮酸雨尸潮来袭'],
        [['expedition_retreat'], 'expedition-retreat', '满载返营'],
        [['expedition_combat'], 'expedition-combat', '负伤撤回'],
        [['expedition_recruit'], 'expedition-recruit', '遇敌战斗，负伤撤回'],
        [['expedition_haul'], 'expedition-haul', '负伤撤回，遇敌战斗'],
        [['expedition_scavenge'], 'expedition-scavenge', '负伤撤回，满载返营'],
    ];
    for (const [aliases, image, title] of categories) {
        for (const category of aliases) {
            for (const field of ['kind', 'archetype']) {
                await t.test(`${field}=${category}`, () => {
                    const input = { kind: 'unknown', archetype: 'unknown', title, [field]: category };
                    const spec = getOutcomeIllustrationSpec(input);
                    assert.equal(path.basename(new URL(spec.url).pathname), `outcome-${image}.webp`);
                    assert.equal(spec.focalPos, image === 'cold-snap' ? '50% 75%' : '50% 60%');
                });
            }
        }
    }
    const expeditionAliases = [
        [['retreat', 'retreated', 'failed'], 'retreat', '满载返营'],
        [['combat', 'battle', 'ambush'], 'combat', '负伤撤回'],
        [['recruit', 'survivor'], 'recruit', '负伤撤回，遇敌战斗'],
        [['haul', 'returned', 'success'], 'haul', '负伤撤回，遇敌战斗'],
        [['scavenge'], 'scavenge', '负伤撤回，满载返营'],
    ];
    for (const [aliases, image, title] of expeditionAliases) {
        for (const category of aliases) {
            await t.test(`expedition archetype=${category}`, () => {
                const spec = getOutcomeIllustrationSpec({ kind: 'expedition', archetype: category, title });
                assert.equal(path.basename(new URL(spec.url).pathname), `outcome-expedition-${image}.webp`);
                assert.equal(spec.focalPos, '50% 60%');
            });
        }
    }
    await t.test('specific archetype takes precedence over a conflicting kind', () => {
        const spec = getOutcomeIllustrationSpec({ kind: 'raid', archetype: 'medical_care', title: '寒潮来袭' });
        assert.ok(spec.url.endsWith('/outcome-medical-care.webp'));
    });
});

test('Outcome semantics: companion categories never become strangers, even with conflicting archetypes', async (t) => {
    const cases = [
        { kind: 'visit' },
        { kind: 'npc_visit' },
        { kind: 'companion' },
        { kind: 'companion_visit' },
        { kind: 'visit', archetype: 'stranger_visitor' },
        { kind: 'stranger', archetype: 'companion' },
    ];
    for (const input of cases) {
        await t.test(JSON.stringify(input), () => {
            const spec = getOutcomeIllustrationSpec({ ...input, title: '陌生访客敲门求水，寒潮中伤员感染求救' });
            assert.ok(spec.url.endsWith('/outcome-camp-general.webp'));
            assert.equal(spec.focalPos, '50% 60%');
            assert.deepEqual(Object.keys(spec).sort(), ['focalPos', 'url']);
        });
    }
});

test('Outcome semantics: unknown categories use narrative fallback and snow requires cold-wave phrases', async (t) => {
    const cases = [
        [{ kind: 'unknown', title: '酸雨侵袭' }, 'acid-rain'],
        [{ kind: 'unknown', title: '丧尸围城' }, 'horde-defense'],
        [{ kind: 'unknown', title: '变异兽夜袭' }, 'beast-night-raid'],
        ...['寒潮', '暴雪', '极寒', '严寒', '风雪'].map((title) => [{ kind: 'unknown', title }, 'cold-snap']),
        [{ kind: 'unknown', title: '铁锈帮突袭' }, 'raid-clash'],
        [{ kind: 'unknown', title: '医疗救治' }, 'medical-care'],
        [{ kind: 'unknown', title: '水井修复' }, 'water-farm'],
        [{ kind: 'unknown', title: '物资失窃' }, 'supply-theft'],
        [{ kind: 'unknown', title: '工棚坍塌' }, 'workshop-collapse'],
        [{ kind: 'unknown', title: '争吵纠纷' }, 'camp-dispute'],
        [{ kind: 'unknown', title: '陌生访客叩门' }, 'stranger-visitor'],
        [{ kind: 'unknown', title: '守卫冻伤' }, 'medical-care'],
        ...['冻', '冷', '冰', '冷风吹过营门', '冰霜色的铁牌'].map((title) => [{ kind: 'unknown', title }, 'camp-general']),
        [{ kind: 'unknown', archetype: 'unknown', title: '篝火晚会' }, 'camp-general'],
        [{ kind: 'event', archetype: '未知寒潮类别', title: '篝火晚会' }, 'camp-general'],
        [{ archetype: 'unknown', title: '医疗救治' }, 'medical-care'],
        [{ kind: '', archetype: '', title: '水井修复' }, 'water-farm'],
        [{ kind: 'expedition', archetype: 'unknown', title: '负伤撤回' }, 'expedition-retreat'],
        [{ kind: 'expedition', archetype: 'unknown', title: '遇敌交火' }, 'expedition-combat'],
        [{ kind: 'expedition', archetype: 'unknown', title: '救出幸存者' }, 'expedition-recruit'],
        [{ kind: 'expedition', archetype: 'unknown', title: '满载返营' }, 'expedition-haul'],
        [{ kind: 'expedition', archetype: 'unknown', title: '废墟勘察' }, 'expedition-scavenge'],
        [{}, 'camp-general'],
        [undefined, 'camp-general'],
    ];
    for (const [input, image] of cases) {
        await t.test(JSON.stringify(input) || 'no input', () => {
            const spec = getOutcomeIllustrationSpec(input);
            assert.equal(path.basename(new URL(spec.url).pathname), `outcome-${image}.webp`);
            assert.equal(spec.focalPos, image === 'cold-snap' ? '50% 75%' : '50% 60%');
        });
    }
});


test('RPG Maker twinkling star sparkle clues: Oil map renders subtle sparkles without loud text pills and zero SVG', () => {
    const cfg = buildSampleSurvivalConfig();
    const st = replayJournal([
        makeTurn(1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'sparkle-clue' },
            { v: 1, op: 'build-start', lotId: 'lot-1d', buildingId: 'wall' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1d' },
            { v: 1, op: 'clock', advance: 4, reason: '日1' },
            { v: 1, op: 'clock', advance: 4, reason: '完工' },
            {
                v: 1,
                op: 'threat-plan',
                threatId: 'thr_sparkle',
                archetype: 'zombie_horde',
                title: '游荡尸群压境',
                omen: '旧国道方向传来断续拖沓声……',
                severity: 26,
                maxIntel: 5,
                countdownSlots: 8,
                isCombatThreat: true,
            },
        ]),
    ], cfg, { sessionId: 's-sparkle' });

    assert.deepEqual(listZoneThreatTraces(st, 'outer_wall'), [], '情报为零时不暴露地面痕迹');
    assert.equal(applyThreatClueOp(st, { channel: 'igs-event', threatId: 'thr_sparkle' }).intelLevel, 1);
    const traces = listZoneThreatTraces(st, 'outer_wall');
    assert.ok(traces.length >= 1, 'outer_wall should have at least one threat trace');

    const map = {
        camp: st.camp,
        config: cfg,
        survivors: st.survivors,
        clock: st.clock,
        activeZone: st.zones.byId.outer_wall,
        unlockedZones: listUnlockedZones(st),
        threatHud: getThreatHudView(st),
        threatTraces: traces,
    };
    const oilHtml = renderRingMapHtml({ ...map, viewMode: 'oil' });
    assert.ok(oilHtml.includes('igs-threat-trace-pin'));
    assert.ok(oilHtml.includes('igs-zone-clue-pin') && oilHtml.includes('igs-clue-sparkle'), 'oil map renders subtle RPG Maker sparkle clue pin');
    assert.ok(oilHtml.includes('igs-sparkle-star'), 'sparkle pin contains 4-point star glimmer element');
    assert.equal(oilHtml.includes('igs-clue-label'), false, 'loud bordered clue text pill must be removed');
    assert.equal(oilHtml.includes('<svg'), false, 'sparkle clue must use zero inline SVG');
    assert.ok(CAMP_PANEL_CSS.includes('@keyframes igsSparkleTwinkle'), 'CSS includes organic star twinkle animation');

    const deskHtml = renderRingMapHtml({ ...map, viewMode: 'desk' });
    assert.equal(deskHtml.includes('igs-clue-sparkle'), false, 'desk mode must not render ground sparkles');
});

test('Unified skill checks: facility use, companion clue probing, and special-event choices evaluate deterministically with diegetic copy', () => {
    const cfg = buildSampleSurvivalConfig();
    const baseTurn = makeTurn(1, [
        {
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'skill-check-all',
            protagonist: { name: '林野', occupation: '退役工兵' },
        },
        { v: 1, op: 'build-start', lotId: 'lot-1d', buildingId: 'wall' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1d' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1d' },
        { v: 1, op: 'clock', advance: 4, reason: '日1' },
        { v: 1, op: 'clock', advance: 4, reason: '落成围墙' },
        {
            v: 1,
            op: 'threat-plan',
            threatId: 'thr_check_1',
            archetype: 'raider_ambush',
            title: '铁锈帮摸点',
            omen: '山坡树影间闪过望远镜反光……',
            severity: 25,
            maxIntel: 4,
            countdownSlots: 8,
            isCombatThreat: true,
        },
        {
            v: 1,
            op: 'event-spawn',
            eventId: 'ev_check_scout',
            day: 3,
            kind: 'urgent',
            badgeLabel: '可疑足迹',
            title: '围墙外的可疑脚印',
            summary: '土坡边留着两排崭新的军靴压痕，似乎有人在暗处记下换班时刻。',
            anchorId: 'lot-1d',
            choices: [
                {
                    id: 'track_boots',
                    label: '细辨足迹与烟蒂来路',
                    outcomeText: '你顺着鞋底花纹摸清了对方人数与潜伏方位，拼出关键预警线索！',
                    effects: { morale: 3 },
                    check: {
                        stat: 'wis',
                        dc: 12,
                        grantsThreatClue: true,
                        clueText: '围墙外发现军靴压痕与铁锈帮常用的劣质烟蒂。',
                        failOutcomeText: '风沙已经吹散大半印痕，未能辨明来历，反倒惊动了外围暗哨。',
                        failEffects: { morale: -2 },
                    },
                },
            ],
        },
    ]);

    const baseState = replayJournal([baseTurn], cfg, { sessionId: 's-chk' });

    // 1. 检定预览严格去元叙事化（不得暴露 DC / 2d20 / 掷骰等桌面术语）
    const pv = previewCampSkillCheck({ stat: 'wis', dc: 12, getAbilityScore: () => 16 });
    assert.ok(pv.badgeText.includes('感知判定'));
    assert.equal(/DC|2d20|d20|掷骰/i.test(pv.badgeText), false, 'check badge must stay strictly diegetic');

    const wallView = getBuildingUseView(baseState, cfg, 'lot-1d', {
        dayMs: DEFAULT_REALTIME_DAY_MS,
        getAbilityScore: () => 16,
    });
    const patrol = wallView.actions.find((a) => a.id === 'patrol_wall');
    assert.ok(patrol.checkPreview, 'skilled facility action exposes diegetic checkPreview');
    assert.ok(patrol.checkPreview.badgeText.includes('感知判定'));

    // 2. 设施使用判定：极低属性检定失败时不得白送线索；高属性通过时获得真实线索
    // 注：竣工自动转岗使围墙默认带 +1 值守加值，选用中段掷点（roll=13）的 sessionId 验证极低/高属性单调区分
    const lowWall = replayWithPendingDrafts([baseTurn], [
        { v: 1, op: 'building-use', lotId: 'lot-1d', actionId: 'patrol_wall' },
    ], cfg, { sessionId: 's-chk-wall', getAbilityScore: () => 1 });
    assert.equal(lowWall.preview.camp.lastBuildingUseOutcome.check.passed, false);
    assert.equal(lowWall.preview.threat.active.intelLevel, 0, 'failed patrol check must NOT grant threat clue');

    const highWall = replayWithPendingDrafts([baseTurn], [
        { v: 1, op: 'building-use', lotId: 'lot-1d', actionId: 'patrol_wall' },
    ], cfg, { sessionId: 's-chk-wall', getAbilityScore: () => 24 });
    assert.equal(highWall.preview.camp.lastBuildingUseOutcome.check.passed, true);
    assert.equal(highWall.preview.threat.active.intelLevel, 1, 'passed patrol check grants real threat clue');

    // 3. 同伴打探异动判定（probe-clue）：高魅力/感知通过 -> 解锁真实线索，且同日重复打探被拒；低属性失败 -> 不给线索
    const lowProbe = replayWithPendingDrafts([baseTurn], [
        { v: 1, op: 'survivor-action', survivorId: 'm1', action: 'probe-clue' },
    ], cfg, { sessionId: 's-chk', getAbilityScore: () => 1 });
    assert.equal(lowProbe.preview.camp.lastSkillCheckOutcome.passed, false);
    assert.equal(lowProbe.preview.threat.active.intelLevel, 0);

    const highProbe = replayWithPendingDrafts([baseTurn], [
        { v: 1, op: 'survivor-action', survivorId: 'm1', action: 'probe-clue' },
        { v: 1, op: 'survivor-action', survivorId: 'm1', action: 'probe-clue' },
    ], cfg, { sessionId: 's-chk', getAbilityScore: () => 24 });
    assert.equal(highProbe.preview.camp.lastSkillCheckOutcome.passed, true);
    assert.equal(highProbe.preview.threat.active.intelLevel, 1, 'successful companion probe unlocks real threat clue');
    assert.ok(highProbe.pendingRejected.some((r) => r.reason === 'already-probed-today'), 'cannot spam probe-clue same day');

    // 4. 特殊事件检定选项：高感知通过获得奖励+线索；低感知失败走 failOutcomeText 与 failEffects
    const highEv = replayWithPendingDrafts([baseTurn], [
        { v: 1, op: 'event-resolve', eventId: 'ev_check_scout', choiceId: 'track_boots' },
    ], cfg, { sessionId: 's-chk-ev', getAbilityScore: () => 24 });
    assert.equal(highEv.preview.events.byId.ev_check_scout.checkOutcome.passed, true);
    assert.equal(highEv.preview.threat.active.intelLevel, 1, 'passed event check grants threat clue');

    const lowEv = replayWithPendingDrafts([baseTurn], [
        { v: 1, op: 'event-resolve', eventId: 'ev_check_scout', choiceId: 'track_boots' },
    ], cfg, { sessionId: 's-chk-ev', getAbilityScore: () => 1 });
    assert.equal(lowEv.preview.events.byId.ev_check_scout.checkOutcome.passed, false);
    assert.equal(lowEv.preview.threat.active.intelLevel, 0, 'failed event check grants zero clue');
    assert.ok(lowEv.preview.events.byId.ev_check_scout.outcomeText.includes('风沙已经吹散'));
});

test('Serialized DB concurrency: atomic drafts-store locking + priority turn-composer queue prevents overlapping zero-layer writes', async () => {
    // 1. drafts-store 并发入队不丢数据 + reconcilePublished 原子迁移生成期间并发新增草稿
    const drafts = createDraftsStore({ indexedDB: null });
    const scopeA = { sessionId: 'sess_conc', branchId: 'main', headTurnId: 't1' };
    const scopeB = { sessionId: 'sess_conc', branchId: 'main', headTurnId: 't2' };

    const enqResults = await Promise.all([
        drafts.enqueueOp(scopeA, { v: 1, op: 'clock', advance: 1, reason: 'op1' }),
        drafts.enqueueOp(scopeA, { v: 1, op: 'clock', advance: 1, reason: 'op2' }),
        drafts.enqueueOp(scopeA, { v: 1, op: 'clock', advance: 1, reason: 'op3' }),
    ]);
    assert.ok(enqResults.every((r) => r.ok));
    const loadedA = await drafts.load(scopeA);
    assert.equal(loadedA.draft.items.length, 3, 'concurrent enqueueOp calls must never overwrite each other');

    // 假设 op1+op2 已随回合提交，op3 是提交期间用户新点的操作：reconcilePublished 必须只删 op1/op2，并把 op3 迁移到 t2！
    const committedIds = [loadedA.draft.items[0].id, loadedA.draft.items[1].id];
    const submittedIdMap = new Map([[draftScopeKey(scopeA), new Set(committedIds)]]);
    const rec = await drafts.reconcilePublished({
        scopes: [scopeA],
        submittedIdMap,
        nextScope: scopeB,
        fromHeadTurnId: 't1',
    });
    assert.equal(rec.ok, true);
    assert.equal(rec.carriedCount, 1);
    assert.equal((await drafts.load(scopeA)).draft.items.length, 0);
    const loadedB = await drafts.load(scopeB);
    assert.equal(loadedB.draft.items.length, 1);
    assert.equal(loadedB.draft.items[0].op.reason, 'op3');

    // 2. turn-composer 优先级串行队列：并发提交绝不重叠、前台插队优先于后台预生成、失效任务 pre-flight 取消、busy 自动排队等 published
    let currentHead = 't1';
    let currentStatus = 'published';
    let inFlightSubmits = 0;
    let maxConcurrentSubmits = 0;
    const executedOrder = [];
    const subListeners = new Set();

    const makeSnap = () => ({
        ok: true,
        status: currentStatus,
        sessionId: 'sess_q',
        branchId: 'main',
        headTurnId: currentHead,
        turns: [{ turnId: currentHead, ordinal: 1, input: '', body: '' }],
    });

    const logicalSource = {
        getCached: () => makeSnap(),
        async read() { return makeSnap(); },
        subscribe(fn) {
            subListeners.add(fn);
            return () => subListeners.delete(fn);
        },
        _emit() {
            const s = makeSnap();
            for (const fn of [...subListeners]) fn(s);
        },
    };

    const submitResolvers = [];
    const composer = createTurnComposer({
        logicalSource,
        draftsStore: drafts,
        submitZeroLayerInput(text) {
            inFlightSubmits += 1;
            maxConcurrentSubmits = Math.max(maxConcurrentSubmits, inFlightSubmits);
            const tag = text.includes('JOB_1') ? 'JOB_1'
                : text.includes('FG_URGENT') ? 'FG_URGENT'
                    : text.includes('BG_VALID') ? 'BG_VALID' : 'OTHER';
            executedOrder.push(tag);
            return new Promise((resolve) => {
                submitResolvers.push(() => {
                    inFlightSubmits -= 1;
                    currentHead = `t_${executedOrder.length + 1}`;
                    currentStatus = 'published';
                    logicalSource._emit();
                    resolve({ ok: true, turnId: currentHead });
                });
            });
        },
    });

    // 启动 1 号任务占住唯一执行槽位，随后依次压入：后台已过时任务、后台有效任务、前台紧急任务
    const p1 = composer.submitTurnQueued({ playerText: 'JOB_1', priority: 'background' });
    await new Promise((r) => setTimeout(r, 15));
    const pBgStale = composer.submitTurnQueued({ playerText: 'BG_STALE', priority: 'background', shouldProceed: () => false });
    const pBgValid = composer.submitTurnQueued({ playerText: 'BG_VALID', priority: 'background' });
    const pFg = composer.submitTurnQueued({ playerText: 'FG_URGENT', priority: 'foreground' });

    // 放行 JOB_1 -> 下一个必须优先执行 FG_URGENT（前台插队！），随后 BG_STALE 被预检取消，最后才轮到 BG_VALID
    while (submitResolvers.length === 0) await new Promise((r) => setTimeout(r, 5));
    submitResolvers.shift()();
    await p1;

    while (submitResolvers.length === 0) await new Promise((r) => setTimeout(r, 5));
    submitResolvers.shift()();
    const resFg = await pFg;
    const resStale = await pBgStale;

    while (submitResolvers.length === 0) await new Promise((r) => setTimeout(r, 5));
    submitResolvers.shift()();
    const resBg = await pBgValid;

    assert.equal(maxConcurrentSubmits, 1, 'serialized queue must never allow concurrent zero-layer DB writes');
    assert.deepEqual(executedOrder, ['JOB_1', 'FG_URGENT', 'BG_VALID'], 'foreground preempts background and stale job cancels cleanly');
    assert.equal(resFg.ok, true);
    assert.equal(resStale.ok, false);
    assert.equal(resStale.reason, 'cancelled-before-submit');
    assert.equal(resBg.ok, true);

    // 验证 busy -> published 响应式排队等待（不报错直接等零层空闲后落盘）
    currentStatus = 'busy';
    const pWaitBusy = composer.submitTurnQueued({ playerText: 'BG_VALID', priority: 'background', idleWaitMs: 2000 });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(submitResolvers.length, 0, 'must wait while zero-layer status is busy');
    currentStatus = 'published';
    logicalSource._emit();
    while (submitResolvers.length === 0) await new Promise((r) => setTimeout(r, 5));
    submitResolvers.shift()();
    const resBusy = await pWaitBusy;
    assert.equal(resBusy.ok, true, 'queued submit resumes automatically once zero-layer returns to published');
});

test('Pre-generated event instant IGS entry & unified protagonist event-handle movement lock', async () => {
    const mem = new Map();
    const storage = {
        getItem: (k) => mem.get(k) ?? null,
        setItem: (k, v) => mem.set(k, String(v)),
    };
    let resolveOpening = null;
    let resolveOutcome = null;
    const runner = createImmersiveSegmentRunner({
        storage,
        getScopeKey: () => 'sess_ev|main',
        submitSegment: async ({ segmentIndex }) => {
            if (segmentIndex === 1) {
                return new Promise((resolve) => { resolveOpening = resolve; });
            }
            return new Promise((resolve) => { resolveOutcome = resolve; });
        },
        commitSegment: async ({ segmentIndex }) => ({
            ok: true,
            turnId: segmentIndex === 1 ? 't_open_9' : 't_out_10',
            ordinal: segmentIndex === 1 ? 9 : 10,
        }),
    });

    // 1. 后台预生成开篇完成后，通过 getState 查询到 segment-ready（未锁定主角），openSegment 即时接入 IGS 并锁定主角
    const pregenP = runner.start('camp-event', 'ev_raider_01', {
        pregenerate: true,
        title: '铁锈帮侦察兵试探',
        badgeLabel: '铁锈帮试探',
        playerText: '查看铁锈帮侦察兵试探',
        meta: { linkedEventId: 'ev_raider_01', day: 5, xPct: 68, yPct: 44 },
    });
    assert.equal(runner.getState('ev_raider_01').phase, 'generating');
    assert.equal(runner.isProtagonistLocked(), false, 'background pregen must not lock protagonist');

    resolveOpening({
        ok: true,
        body: '[igs-scene:旧砖窖营火|黄昏|风沙]\n[surv:event-choices|铁锈帮侦察兵试探|铁锈帮试探|advance::拆穿对方虚张声势::当面质问斥候::我拆穿对方虚张声势|settle::鸣枪示警::逼退探子::探子被鸣枪惊退。::士气+1]',
        sessionId: 'sess_ev',
        branchId: 'main',
    });
    await pregenP;
    const ready = runner.getState('ev_raider_01');
    assert.equal(ready.phase, 'segment-ready');
    assert.equal(runner.isProtagonistLocked(), false);

    const opened = await runner.openSegment('ev_raider_01');
    assert.equal(opened.ok, true);
    assert.equal(opened.ordinal, 9);
    assert.equal(runner.isProtagonistLocked(), true, 'protagonist must be locked once engaged in camp event');

    // 2. 提交自定义推进后继续保持主角锁定，同时漫游控制器在 event-handle 阶段锁死主角移动
    const advP = runner.submitCustomAction('ev_raider_01', '拆穿对方虚张声势');
    assert.equal(runner.isProtagonistLocked(), true, 'protagonist must remain locked while event outcome is generating');

    const cfg = buildSampleSurvivalConfig();
    const st = replayJournal([
        makeTurn(1, [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ev-lock' }]),
    ], cfg, { sessionId: 's-ev-lock' });
    const ctrl = createCampRoamingController({ tickMs: 200 });
    ctrl.sync({
        camp: st.camp,
        clock: st.clock,
        survivors: st.survivors,
        expeditions: st.expeditions,
        activeZoneId: 'kiln_yard',
        unlockedZones: listUnlockedZones(st),
    });
    ctrl.dispatchToTask({
        taskId: 'im_proc_ev1',
        actorIds: ['lead'],
        survivorsById: st.survivors.byId,
        targetX: 68,
        targetY: 48,
        phase: 'event-handle',
        arriveBubbles: { lead: '▶ 处理「铁锈帮试探」…' },
    });
    assert.equal(ctrl.moveLeadTo(25, 65).ok, false, 'protagonist cannot wander while handling event');
    assert.equal(ctrl.moveLeadTo(25, 65).reason, 'busy');

    // 3. 终段结案确认并释放任务后，主角解除锁定
    resolveOutcome({
        ok: true,
        body: '侦察兵被你当场震慑退走。[surv:event-resolve|ev_raider_01|侦察兵退走]',
        sessionId: 'sess_ev',
        branchId: 'main',
    });
    await advP;
    assert.equal(runner.isProtagonistLocked(), true, 'protagonist stays locked until conclusion is viewed and confirmed');
    await runner.openSegment('ev_raider_01');
    runner.confirmResolution('ev_raider_01');
    assert.equal(runner.isProtagonistLocked(), false);
    ctrl.releaseTask('im_proc_ev1');
    assert.equal(ctrl.moveLeadTo(25, 65).ok, true, 'protagonist regains movement control once event completes');
    ctrl.destroy();
});

test('Quest rescue expedition carries full objective & clues in all prompts, locks camp realtime clock, and advances base time from story turns', () => {
    const cfg = buildSampleSurvivalConfig();
    // 1. 营地已有至少 2 名在册同伴（含真实同伴「小安」）时，开启「失踪的小安」跨区任务并查完所有步骤解锁外部搜救点
    const t0 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'quest-exp-time', protagonist: { name: '林野', occupation: '退役工兵' } },
    ], '我们在荒原收留了新的年轻斥候。[surv:companion|小安|荒原斥候|短发，瘦小灵活]');
    const t1 = makeTurn(2, [
        { v: 1, op: 'quest-start', archetypeId: 'missing_child' },
    ]);
    const s1 = replayJournal([t0, t1], cfg, { sessionId: 's-qexp' });
    const q = Object.values(s1.quests.byId)[0];
    assert.ok(q && q.steps.length >= 2);
    const stepOps = q.steps.map((st) => ({ v: 1, op: 'quest-step', questId: q.id, stepId: st.id }));
    const t2 = makeTurn(3, stepOps);
    const s2 = replayJournal([t0, t1, t2], cfg, { sessionId: 's-qexp' });
    const questDests = listUnlockedQuestDestinations(s2);
    assert.equal(questDests.length, 1);
    const rescueDest = questDests[0];
    assert.ok(rescueDest.questTitle.includes('失踪'));
    assert.ok(rescueDest.cluesLog.length >= 1, 'unlocked quest destination exposes discovered camp clues');

    // 2. 带队出发执行搜救任务
    const t3 = makeTurn(4, [
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1a' },
        { v: 1, op: 'expedition-depart', expId: 'exp_rescue_1', leader: 'lead', squad: ['lead'], destId: rescueDest.id },
    ]);
    const s3 = replayJournal([t0, t1, t2, t3], cfg, { sessionId: 's-qexp' });
    const exp = s3.expeditions.byId.exp_rescue_1;
    assert.ok(exp && exp.questTitle.includes('失踪'));
    assert.ok(exp.questClues.length >= 1, 'expedition persists discovered quest clues');

    // 3. 出发提示词、后续指挥提示词、以及隔离简报都必须完整携带任务名、失踪目标与线索（绝不忘掉来干嘛！）
    const brief = formatExpeditionScopedBrief(s3, exp, cfg);
    const departPrompt = buildLedExpeditionDepartPrompt({
        expedition: exp,
        squadMembers: [s3.survivors.byId.lead],
        dest: rescueDest,
        camp: s3.camp,
        clock: s3.clock,
        state: s3,
    });
    const cmdPrompt = buildLedExpeditionCommandPrompt({
        expedition: exp,
        squadMembers: [s3.survivors.byId.lead],
        commandText: '先贴着加油站墙根绕过去听动静',
        camp: s3.camp,
        clock: s3.clock,
        state: s3,
        dest: rescueDest,
    });
    assert.ok(brief.includes(exp.questTitle), 'scoped brief includes quest title');
    assert.ok(departPrompt.includes(exp.questTitle) && departPrompt.includes('小安'), 'depart prompt enforces rescue mission & victim');
    assert.ok(departPrompt.includes('前置线索'), 'depart prompt includes camp clues');
    assert.equal(cmdPrompt.playerText, '先贴着加油站墙根绕过去听动静', 'follow-up command playerText only contains player action');
    const cmdGuide = cmdPrompt.turnPrompts.find((p) => p.position === 'system');
    assert.ok(cmdGuide && cmdGuide.content.includes(exp.questTitle) && cmdGuide.content.includes('小安'), 'follow-up command prompt retains rescue mission & victim in system turnPrompt');

    // 4. 主角带队外出期间：基地实时同步时钟必须彻底停表锁定！
    const rtLocked = computeSyncedRealtimeAdvance({
        state: s3,
        anchorUtcMs: 1_760_000_000_000,
        nowUtcMs: 1_760_000_600_000, // 哪怕过了 10 分钟
        dayMs: DEFAULT_REALTIME_DAY_MS,
    });
    assert.equal(rtLocked.active, false);
    assert.equal(rtLocked.pausedByLeadExpedition, true);
    assert.equal(rtLocked.advanceSlots, 0, 'camp realtime clock must NEVER advance while lead is away');

    // 5. 每轮探险剧情推进（即便引导文本已拆到 turnPrompts、playerText 不含 [主角带队探险 且 AI 漏写 [surv:time]）自动同步推进基地时间 +1 时段并累计离营耗时
    const slotBefore = s3.clock.totalSlots;
    const t4Block = formatTurnBlock({
        batchId: 'b_qexp_cmd_5',
        ops: [],
        brief,
    });
    assert.equal(t4Block.ok, true);
    const t4 = {
        turnId: 't_5',
        parentTurnId: 't_4',
        ordinal: 5,
        input: `${cmdPrompt.playerText}\n${t4Block.block}`,
        body: '[igs-scene:旧公路加油站|下午|阴] 我们摸到加油站后墙，听见铁皮棚里传来微弱的哭声。',
    };
    const s4 = replayJournal([t0, t1, t2, t3, t4], cfg, { sessionId: 's-qexp' });
    assert.equal(s4.clock.totalSlots, slotBefore + 1, 'led expedition story turn advances base clock by 1 slot');
    assert.equal(s4.expeditions.byId.exp_rescue_1.elapsedSlots, 1);
    assert.equal(s4.expeditions.byId.exp_rescue_1.storyTurns, 1);

    // 6. 据点地图 HUD 绝不直接渲染 exp-combat 按钮（即使存在 pendingEncounter 也一律走 command-expedition 先看 IGS 剧情）
    const mapHtml = renderRingMapHtml({
        camp: s4.camp,
        config: cfg,
        survivors: s4.survivors,
        clock: s4.clock,
        viewMode: 'oil',
        activeZone: s4.zones.byId.kiln_yard,
        unlockedZones: listUnlockedZones(s4),
        activeExpeditions: [{ ...s4.expeditions.byId.exp_rescue_1, pendingEncounter: { combatId: 'c1', enemyName: '腐犬', threat: 20 } }],
    });
    assert.equal(mapHtml.includes('data-camp-action="exp-combat"'), false, 'camp map must NEVER trigger expedition combat directly');
    assert.ok(mapHtml.includes('data-camp-action="command-expedition"'), 'camp map routes expedition encounter into IGS story first');
});

test('Multi-terrain maps, biome-exclusive building placement, differentiated daily yields, and viewport-fit proportions', () => {
    // 1. 7 大地形全部拥有专属油画 + 炭笔图纸 WebP（不再互相混用）
    const biomes = ['yard', 'farm', 'gate', 'wall', 'scrapyard', 'river', 'substation'];
    const oilUrls = new Set();
    const deskUrls = new Set();
    for (const biome of biomes) {
        const oil = getZoneTerrainUrl({ biome }, 'oil', 'noon');
        const desk = getZoneTerrainUrl({ biome }, 'desk', 'noon');
        assert.ok(oil.endsWith('.webp'), `${biome} oil url is webp`);
        assert.ok(desk.endsWith('.webp'), `${biome} desk url is webp`);
        oilUrls.add(oil);
        deskUrls.add(desk);
    }
    assert.equal(oilUrls.size, 7, 'all 7 biomes must have distinct dedicated Oil terrain artwork');
    assert.equal(deskUrls.size, 7, 'all 7 biomes must have distinct dedicated Desk blueprint artwork');

    // 2. 地形建筑准入规则校验
    const cfg = buildSampleSurvivalConfig();
    const wallDef = cfg.buildings.find((b) => b.id === 'wall');
    const farmDef = cfg.buildings.find((b) => b.id === 'farm');
    const wellDef = cfg.buildings.find((b) => b.id === 'well');
    const tentDef = cfg.buildings.find((b) => b.id === 'tent');

    assert.equal(isBuildingAllowedInBiome('farm', farmDef).ok, true);
    assert.equal(isBuildingAllowedInBiome('farm', wallDef).ok, false, 'cannot build heavy wall on soft farm slope');
    assert.equal(isBuildingAllowedInBiome('wall', wallDef).ok, true);
    assert.equal(isBuildingAllowedInBiome('wall', farmDef).ok, false, 'cannot build farm on rocky wall defense ridge');
    assert.equal(isBuildingAllowedInBiome('scrapyard', tentDef).ok, false, 'cannot build sleeping tent in toxic scrapyard');
    assert.equal(isBuildingAllowedInBiome('river', wellDef).ok, true);
    assert.equal(isBuildingAllowedInBiome('river', wallDef).ok, false, 'cannot build heavy wall on muddy riverbank');
    assert.equal(isBuildingAllowedInBiome('substation', farmDef).ok, false, 'cannot farm on solid concrete substation');

    // 3. 引擎端真实拦截禁建 + 跨日结算地形差异化产出（农牧坡菜圃口粮 +40%、干河滩水井净水 +50%）
    const baseSetup = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'biome-yield', protagonist: { name: '林野', occupation: '退役工兵' } },
        { v: 1, op: 'zone-expand', zoneId: 'farm_slope', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'river_bank', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'outer_wall', free: true },
    ]);
    const badBuild = replayWithPendingDrafts([baseSetup], [
        { v: 1, op: 'build-start', lotId: 'z-farm-1', buildingId: 'wall' },
    ], cfg, { sessionId: 's-biome' });
    assert.ok(badBuild.pendingRejected.some((r) => r.reason === 'building-biome-disallowed'), 'engine rejects wall on farm_slope');

    // 同等条件下对比：在 kiln_yard 建水井 vs 在 river_bank 建水井（河滩 +50% 净水产出！）
    const tYardWell = makeTurn(2, [
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1b' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '施工1' },
        { v: 1, op: 'clock', advance: 4, reason: '完工' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'lot-1b' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '结算产出' },
    ]);
    const tRiverWell = makeTurn(2, [
        { v: 1, op: 'build-start', lotId: 'z-river-1', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:z-river-1' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:z-river-1' },
        { v: 1, op: 'clock', advance: 4, reason: '施工1' },
        { v: 1, op: 'clock', advance: 4, reason: '完工' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'z-river-1' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'z-river-1' },
        { v: 1, op: 'clock', advance: 4, reason: '结算产出' },
    ]);
    const stYard = replayJournal([baseSetup, tYardWell], cfg, { sessionId: 's-by1', getAbilityScore: () => 10 });
    const stRiver = replayJournal([baseSetup, tRiverWell], cfg, { sessionId: 's-by1', getAbilityScore: () => 10 });
    const yardWaterProduced = stYard.dayReports.at(-1)?.produce?.produced?.water || 0;
    const riverWaterProduced = stRiver.dayReports.at(-1)?.produce?.produced?.water || 0;
    assert.ok(riverWaterProduced > yardWaterProduced * 1.4, `river_bank well (${riverWaterProduced}) must outproduce yard well (${yardWaterProduced}) by +50%`);

    // 4. 完整视口自适应 CSS 与防误触建筑比例检查
    assert.ok(CAMP_PANEL_CSS.includes('width: min(100cqw, calc(100cqh * 16 / 9))'), 'stage uses full-contain fit to prevent 720p/800p cropping');
    assert.equal(CAMP_PANEL_CSS.includes('width: max(100cqw'), false, 'legacy cover-cropping width must be removed');
    assert.ok(CAMP_PANEL_CSS.includes('z-index: 160;'), 'facility drawer paints cleanly above map HUD bubbles');
});

test('Quest chain never fabricates fake 小安 with <2 companions and faint_radio_sos recruits a real survivor on rescue', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'no-fake-xiaoan', protagonist: { name: '陈屿', occupation: '战地医护' } },
        // 哪怕外部误传 missing_child，在仅有 1 名同伴时也绝不凭空虚构「小安」
        { v: 1, op: 'quest-start', archetypeId: 'missing_child' },
    ]);
    const s1 = replayJournal([t1], cfg, { sessionId: 's-no-xiaoan' });
    const q = Object.values(s1.quests.byId)[0];
    assert.ok(q, 'should start a real fallback quest');
    assert.equal(q.archetypeId, 'faint_radio_sos', 'must fall back to faint_radio_sos instead of fake missing_child');
    assert.equal(q.title.includes('小安'), false, 'quest title must never contain fabricated 小安');
    assert.equal(q.summary.includes('小安'), false, 'quest summary must never contain fabricated 小安');

    const stepOps = q.steps.map((st) => ({ v: 1, op: 'quest-step', questId: q.id, stepId: st.id }));
    const t2 = makeTurn(2, stepOps);
    const s2 = replayJournal([t1, t2], cfg, { sessionId: 's-no-xiaoan' });
    const dest = listUnlockedQuestDestinations(s2)[0];
    assert.ok(dest, 'radio SOS quest unlocks rescue destination');

    const memberCountBefore = Object.values(s2.survivors.byId).filter((s) => s.status === 'member').length;
    const t3 = makeTurn(3, [
        { v: 1, op: 'expedition-depart', expId: 'exp_sos_1', leader: 'lead', squad: ['lead'], destId: dest.id },
        { v: 1, op: 'expedition-return', expId: 'exp_sos_1', outcome: 'returned' },
    ]);
    const s3 = replayJournal([t1, t2, t3], cfg, { sessionId: 's-no-xiaoan' });
    const memberCountAfter = Object.values(s3.survivors.byId).filter((s) => s.status === 'member').length;
    assert.equal(memberCountAfter, memberCountBefore + 1, 'completing faint_radio_sos recruits a real new survivor into camp');
    assert.equal(s3.quests.byId[q.id].status, 'resolved_good');
});

test('Survivor stamina & energy vitals drain under overtime, recover via rest action, and prolonged burnout causes death & Game Over', () => {
    const cfg = buildSampleSurvivalConfig();
    // 1. 常规作息与加班耗体 + 安排休整恢复（派到真实带工位的工地/水井，确保 isWorking=true！）
    const t1 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'vitals-test', protagonist: { name: '周凛', occupation: '退役工兵' } },
        { v: 1, op: 'edict', edictId: 'overtime' },
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '加班日1' },
        { v: 1, op: 'clock', advance: 4, reason: '加班日2' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '加班日3' },
    ]);
    const s1 = replayJournal([t1], cfg, { sessionId: 's-vitals' });
    const m1Tired = s1.survivors.byId.m1;
    assert.ok(m1Tired.stamina < 80 && m1Tired.energy < 80, `overtime worker vitals should drop, got stamina=${m1Tired.stamina} energy=${m1Tired.energy}`);

    const tRest = makeTurn(2, [
        { v: 1, op: 'survivor-action', survivorId: 'm1', action: 'rest' },
    ]);
    const sRest = replayJournal([t1, tRest], cfg, { sessionId: 's-vitals' });
    assert.ok(sRest.survivors.byId.m1.stamina > m1Tired.stamina, 'rest action recovers stamina');
    assert.ok(sRest.survivors.byId.m1.energy > m1Tired.energy, 'rest action recovers energy');
    assert.equal(sRest.camp.assignments.m1, undefined, 'rest action frees worker from current post');

    // 2. 极端缺水断粮 + 长期加班透支 -> 体力精力归零、伤病累积、最终主角倒下触发正式 Game Over
    const burnOps = [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'hard', seed: 'burnout-gameover', protagonist: { name: '孤狼', occupation: '荒原斥候' } },
        { v: 1, op: 'edict', edictId: 'overtime' },
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '透支建井1' },
        { v: 1, op: 'clock', advance: 4, reason: '透支建井2' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'lot-1b' },
    ];
    for (let d = 0; d < 16; d += 1) {
        burnOps.push({ v: 1, op: 'clock', advance: 4, reason: `透支第${d + 3}天` });
    }
    const sBurn = replayJournal([makeTurn(1, burnOps)], cfg, { sessionId: 's-burn' });
    assert.equal(sBurn.survivors.byId.lead.status, 'dead', 'prolonged exhaustion & starvation kills protagonist');
    assert.ok(sBurn.camp.gameOver && sBurn.camp.gameOver.day >= 2, 'protagonist death formally triggers state.camp.gameOver');
});

test('All 7 biomes (scrapyard/river/substation) pass zone-expand validation and emergency expedition retreat unlocks camp', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'biomes-retreat', protagonist: { name: '陆沉', occupation: '前电力检修工' } },
        { v: 1, op: 'zone-expand', zoneId: 'outer_wall', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'scrap_yard', parentZoneId: 'kiln_yard', edge: 'west', biome: 'scrapyard', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'river_bank', parentZoneId: 'kiln_yard', edge: 'east', biome: 'river', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'substation', parentZoneId: 'outer_wall', edge: 'west', biome: 'substation', free: true },
        { v: 1, op: 'expedition-depart', expId: 'exp_stuck', leader: 'lead', squad: ['lead'], destId: cfg.destinations[0].id },
    ]);
    const s1 = replayJournal([t1], cfg, { sessionId: 's-bio-ret' });
    const zoneIds = listUnlockedZones(s1).map((z) => z.id);
    assert.ok(zoneIds.includes('scrap_yard') && zoneIds.includes('river_bank') && zoneIds.includes('substation'), 'all 3 expanded biomes unlock cleanly without schema rejection');
    assert.equal(s1.expeditions.byId.exp_stuck.status, 'active');

    const t2 = makeTurn(2, [
        { v: 1, op: 'expedition-return', expId: 'exp_stuck', outcome: 'retreated', summary: '紧急撤回营地' },
    ]);
    const s2 = replayJournal([t1, t2], cfg, { sessionId: 's-bio-ret' });
    assert.equal(s2.expeditions.byId.exp_stuck.status, 'retreated');
    assert.equal(s2.expeditions.byId.exp_stuck.outcome, 'retreated');
});

test('compactPendingDraftOps collapses redundant ops and submitTurnQueued({ concurrent: true }) routes via submitZeroLayerConcurrent', async () => {
    const compacted = compactPendingDraftOps([
        { v: 1, op: 'assign', survivorId: 'm1', post: 'lot-0' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'lot-1a' },
        { v: 1, op: 'clock', advance: 1, reason: 'r1' },
        { v: 1, op: 'clock', advance: 1, reason: 'r2' },
        { v: 1, op: 'clock', advance: 2, reason: 'r3' },
        { v: 1, op: 'edict', edictId: 'ration' },
        { v: 1, op: 'edict', edictId: 'standard' },
    ]);
    assert.equal(compacted.filter((o) => o.op === 'assign').length, 1);
    assert.equal(compacted.find((o) => o.op === 'assign').post, 'lot-1a');
    assert.equal(compacted.filter((o) => o.op === 'clock').length, 1);
    assert.equal(compacted.find((o) => o.op === 'clock').advance, 4);
    assert.equal(compacted.filter((o) => o.op === 'edict').length, 1);
    assert.equal(compacted.find((o) => o.op === 'edict').edictId, 'standard');

    // 验证并发模式在零层已有其他在途任务（busy）时依然可通过 submitZeroLayerConcurrent 并发起飞
    const concurrentCalls = [];
    const scope = { chatId: 'c-conc', sessionId: 'sess-conc', branchId: 'br-1', headTurnId: 't-1' };
    const drafts = createDraftsStore({ storage: new Map() });
    const logicalSource = {
        read: async () => ({
            ok: true,
            status: 'busy',
            chatId: scope.chatId,
            sessionId: scope.sessionId,
            branchId: scope.branchId,
            headTurnId: scope.headTurnId,
            turns: [],
        }),
    };
    const composer = createTurnComposer({
        logicalSource,
        draftsStore: drafts,
        submitZeroLayerInput: async () => ({ ok: false, reason: 'should-not-hit-serial-when-concurrent' }),
        submitZeroLayerConcurrent: async (text, opts) => {
            concurrentCalls.push({ text, opts });
            return { ok: true, turnId: 't-conc-2', headTurnId: 't-conc-2' };
        },
    });
    const res = await composer.submitTurnQueued({
        playerText: '同时后台预生成营地事件',
        concurrent: true,
        markerId: 'ev_conc_1',
    });
    assert.equal(res.ok, true);
    assert.equal(res.concurrent, true);
    assert.equal(concurrentCalls.length, 1);
    assert.equal(concurrentCalls[0].opts.markerId, 'ev_conc_1');
});

test('Ahead-of-time pool previewOnly staging, preferReady deployment, and deduplicated single map event bubble', async () => {
    const cfg = buildSampleSurvivalConfig();
    const state = replayJournal([
        makeTurn(1, [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'pregen-pool' }]),
    ], cfg, { sessionId: 's-pregen-pool' });

    // 1. 导演池生成 2 条待派发事件：peekReadyEvents 不破坏池内容
    const dirMem = new Map();
    const dirStorage = {
        getItem: (k) => dirMem.get(k) ?? null,
        setItem: (k, v) => dirMem.set(k, String(v)),
        removeItem: (k) => dirMem.delete(k),
    };
    const director = createCampEventDirector({
        storage: dirStorage,
        getScopeKey: () => 'sess_pool|main',
        secondaryLlm: {
            request: async () => ({
                ok: true,
                text: JSON.stringify({
                    events: [
                        {
                            kind: 'anomaly',
                            badgeLabel: '渗水铁管',
                            title: '南墙渗水的旧铁管',
                            summary: '南墙根下的铁管开始渗出浑浊暗水，积成一片锈迹水洼。',
                            storyLead: '南墙根下埋着的旧铁管裂了一道缝，浑浊暗水顺着砖缝往外冒细泡，地上很快积起一滩腥涩的锈水。',
                            npcName: '',
                            anchorHint: 'water',
                            validDays: 5,
                            choices: [
                                { id: 'c1', label: '先堵漏', desc: '用碎布临时封堵裂缝', outcomeText: '水势暂时止住了，省下不少麻烦。', cost: {}, effects: { morale: 1 } },
                                { id: 'c2', label: '彻底换管', desc: '消耗废铁彻底重接管段', outcomeText: '重新焊好的管口再不渗水，净水效率稳住了。', cost: { scrap: 1 }, effects: { resources: { water: 2 }, morale: 2 } },
                            ],
                        },
                        {
                            kind: 'urgent',
                            badgeLabel: '帆布血印',
                            title: '门框外的血手印',
                            summary: '铁皮门外沿留下一道尚温的暗红手印，来人已消失在灰雾中。',
                            storyLead: '一阵干风掀起门口帆布帘，铁皮门框外沿赫然按着一道尚未干透的暗红血手印，沙地上还有半串拖沓的浅脚印。',
                            npcName: '',
                            anchorHint: 'perimeter',
                            validDays: 5,
                            choices: [
                                { id: 'c1', label: '循迹查探', desc: '顺着血迹查探外围动向', outcomeText: '你顺着泥沙印记摸清了对方的撤离方向。', cost: {}, effects: { morale: 2 } },
                                { id: 'c2', label: '加固门栓', desc: '立刻加固外门并收紧哨位', outcomeText: '外门插销重新夯实，众人心里踏实了不少。', cost: {}, effects: { morale: 1 } },
                            ],
                        },
                    ],
                }),
            }),
        },
    });
    const prefRes = await director.maybePrefetch({ state, config: cfg, force: true });
    assert.equal(prefRes.ok, true);
    const peeked = director.peekReadyEvents(state, 2);
    assert.equal(peeked.length, 2, 'peekReadyEvents returns both upcoming pool events');
    assert.equal(director.getStatus(state).poolCount, 2, 'peekReadyEvents must not consume pool');

    // 2. 用 immersive-segment-runner 的 pregenerate: true 提前缓存第 2 条事件的完整 IGS 开篇：绝不锁定主角，刷新持久化后仍就绪
    const runnerMem = new Map();
    const runnerStorage = {
        getItem: (k) => runnerMem.get(k) ?? null,
        setItem: (k, v) => runnerMem.set(k, String(v)),
        removeItem: (k) => runnerMem.delete(k),
    };
    const makePoolRunner = () => createImmersiveSegmentRunner({
        storage: runnerStorage,
        getScopeKey: () => 'sess_pool|main',
        submitSegment: async () => ({
            ok: true,
            body: '[igs-scene:旧砖窖|黄昏|风沙]\n门框上的血印还未干透。\n[surv:event-choices|门框外的血手印|帆布血印|advance::持械追查::带武器顺迹查探::我带武器顺迹查探|settle::加固门栓::先守稳内院防线::外门插销重新夯实。::士气+1]',
            sessionId: 'sess_pool',
            branchId: 'main',
        }),
        commitSegment: async () => ({ ok: true, turnId: 'turn_7', ordinal: 7 }),
    });
    const runner = makePoolRunner();
    const targetEv = peeked[1];
    const startRes = await runner.start('camp-event', targetEv.id, {
        pregenerate: true,
        title: targetEv.title,
        badgeLabel: targetEv.badgeLabel,
        playerText: '[营地沉浸事件·开篇预生成]',
        meta: { linkedEventId: targetEv.id, day: 1 },
    });
    assert.equal(startRes.ok, true);
    assert.equal(runner.isProtagonistLocked(), false, 'pregenerated opening stays unengaged until player opens it');
    assert.equal(runner.getState(targetEv.id)?.phase, 'segment-ready');

    // 模拟刷新页面重建 runner，验证 segment-ready 缓存跨刷新留存
    const reloadedRunner = makePoolRunner();
    const stagedState = reloadedRunner.getState(targetEv.id);
    assert.equal(stagedState?.phase, 'segment-ready', 'pregenerated opening survives reload');
    assert.equal(stagedState.segments[0]?.committed, false);
    assert.equal(stagedState.choices.length, 2);

    // 3. consumeReadyEvent 传入 preferFn 时优先投放已完成预生成的事件（实现出现即秒进！）
    const deployed = director.consumeReadyEvent(state, (ev) => reloadedRunner.getState(ev.id)?.phase === 'segment-ready');
    assert.equal(deployed.id, targetEv.id, 'consumeReadyEvent prioritizes already-pregenerated pool event');

    // 4. 地图渲染去重：同一事件即使同时挂在 specialEvents 和 immersiveEvent，也只渲染 1 个气泡且显示「⚡ ...」
    const activeEv = { ...deployed, status: 'active', xPct: 50, yPct: 44 };
    const mapHtml = renderRingMapHtml({
        camp: state.camp,
        config: cfg,
        survivors: state.survivors,
        clock: state.clock,
        specialEvents: [activeEv],
        immersiveEvent: stagedState,
        eventStatesById: { [targetEv.id]: stagedState },
        viewMode: 'oil',
    });
    const bubbleCount = (mapHtml.match(/class="igs-iso-event-bubble/g) || []).length;
    assert.equal(bubbleCount, 1, 'linked event must render exactly ONE map bubble with zero duplication');
    assert.match(mapHtml, /data-pregen-ready="1"/, 'pregen-ready bubble exposes ready attribute');
    assert.match(mapHtml, /⚡[\s\S]*?帆布血印/, 'pregen-ready bubble displays clean diegetic ready cue without meta jargon');
    assert.equal(mapHtml.includes('秒进'), false, 'camp map must stay free of meta jargon like 秒进');
    assert.equal(mapHtml.includes('<svg'), false, 'zero inline SVG in camp map');

    // 5. 玩家点击秒进回写入链后 openSegment 标记已接入并锁定真实 ordinal
    const opened = await reloadedRunner.openSegment(targetEv.id);
    assert.equal(opened.ok, true);
    assert.equal(opened.phase, 'viewing');
    assert.equal(opened.segment.committed, true);
    assert.equal(opened.ordinal, 7);
    assert.equal(reloadedRunner.getState(targetEv.id)?.phase, 'viewing');
});

test('Established prologue camp never re-locks if sole companion dies, and IGS event choice dock renders on embedded->web transition', async () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'stay-unlocked', prologue: true, protagonist: { name: '陈默', occupation: '医生' } },
    ], '陈默遇见了同伴许七，并选定旧哨站扎营。[surv:companion|许七|斥候|短发][surv:camp-establish|旧哨站避难所|废弃公路哨所|wood=4]');
    const s1 = replayJournal([t1], cfg, { sessionId: 's-stay-unlocked' });
    assert.equal(s1.camp.established, true);
    assert.equal(getCampUnlockStatus(s1).unlocked, true);

    // 模拟唯一同伴许七在第 12 天过劳/断供身亡（companionCount 跌回 0）
    const comp = Object.values(s1.survivors.byId).find((x) => x && x.id !== 'lead');
    assert.ok(comp, 'sole companion exists before death');
    comp.status = 'dead';
    const unlockAfterDeath = getCampUnlockStatus(s1);
    assert.equal(unlockAfterDeath.companionCount, 0);
    assert.equal(unlockAfterDeath.established, true);
    assert.equal(unlockAfterDeath.unlocked, true, 'established camp must NEVER re-lock back into prologue when companions die');

    // 验证 #igs-overlay 从 embedded 切到全屏 web 且单页 isLastPage=true 时，.igs-sh-event-dock 必然正常渲染全部选项按钮
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="igs-overlay" class="igs-mode-embedded open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`);
    const hud = createSurvivalIgsHud({
        global: dom.window,
        replayCampWithDrafts: async () => ({ ok: true, authoritative: s1, preview: s1, snapshot: { status: 'published', turns: [t1] } }),
    });
    hud.setEventStageOverlay({
        mode: 'opening',
        eventId: 'imev_7',
        title: '袖口的药片',
        targetOrdinal: 7,
        choices: [
            { id: 'c1', label: '追问药片来源', desc: '当面查清这批过期药的去向', intelAdvantage: true },
            { id: 'c2', label: '先按兵不动', desc: '暗中记下批次号留待日后对质', intelAdvantage: false },
        ],
    });
    // 切换全屏 web 模式并通知单页末页（即使 readerIsLastPage 已为 true，也必须重绘）
    dom.window.document.getElementById('igs-overlay').classList.remove('igs-mode-embedded');
    hud.setReaderLastPage(false, { messageId: 7 });
    assert.equal(dom.window.document.querySelector('[data-sh-event-skip-cue], [data-sh-action="jump-event-choices"], .igs-sh-choice-btn'), null);
    hud.setReaderLastPage(true, { messageId: 7 });
    const btns = dom.window.document.querySelectorAll('#igs-overlay #igs-survival-event-dock-slot .igs-sh-galgame-bar.igs-sh-choice-btn');
    assert.equal(btns.length, 2, 'event choice dock must render full-width Galgame choice buttons inside #igs-overlay after embedded->web transition');
    assert.equal(dom.window.document.querySelector('#igs-overlay #igs-survival-event-dock-slot .igs-sh-custom-input'), null, 'event choice dock removes duplicate custom input (uses native bottom input)');
    hud.destroy();

    // 验证同锚点双事件气泡自动错开坐标，绝不叠死遮挡
    const overlapHtml = renderRingMapHtml({
        camp: s1.camp,
        config: cfg,
        survivors: s1.survivors,
        clock: s1.clock,
        specialEvents: [
            { id: 'ev_a', status: 'active', kind: 'urgent', title: '事件甲', badgeLabel: '事件甲', xPct: 62, yPct: 35 },
            { id: 'ev_b', status: 'active', kind: 'urgent', title: '事件乙', badgeLabel: '事件乙', xPct: 62, yPct: 35 },
        ],
        viewMode: 'oil',
    });
    const coords = [...overlapHtml.matchAll(/class="igs-iso-event-bubble"[\s\S]*?style="left:([\d.]+)%;top:([\d.]+)%;/g)]
        .map((m) => `${m[1]},${m[2]}`);
    assert.equal(coords.length, 2);
    assert.notEqual(coords[0], coords[1], 'same-anchor event bubbles must stagger so lower bubble is never occluded');
});

test('Preset choices resolve immediately with pre-authored outcomes + modal, and custom actions render AI dynamic outcome modal', async () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn(1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'preset-modal-test', protagonist: { name: '林野', occupation: '医生' } },
    ], '旧砖窖生起火塘。');
    const state = replayJournal([t1], cfg, { sessionId: 'sess-preset-modal' });
    const ev = rollDailySpecialEvent(state, cfg, { sessionId: 'sess-preset-modal', day: 2, force: true });
    assert.ok(ev && Array.isArray(ev.choices) && ev.choices.length >= 2, 'rolled static event has preset choices');
    for (const ch of ev.choices) {
        assert.ok(String(ch.outcomeText || '').trim().length >= 16, `static template choice ${ch.id} must have rich pre-authored outcomeText`);
    }

    // 1. 开篇预生提示词携带既有预选项，parseEventChoicesTag 完整解析 4 段预制结果且不截断 >96 字说明
    const openingPrompt = buildImmersiveEventOpeningPrompt({ state, config: cfg, linkedEvent: ev });
    assert.match(openingPrompt, /本事件既有预选项/, 'opening prompt forwards linkedEvent preset choices');
    const longDesc = '凭已确认的踩点情报，断掉旧铁丝网的锈口做反打工工事，把废铁磨成尖桩埋进网外枯草（耗废铁3），趁对方站在闸口注意力全在谈判时先废掉他们的观察位，再回头谈价；这是唯一能真正削弱这趟踩点的机会，绝不能半途而废。';
    assert.ok(longDesc.length > 100, 'fixture itself exceeds old 96-char limit');
    const parsed = parseEventChoicesTag(
        `[igs-scene:北侧闸口|黄昏|阴天]\n铁桶敲响。\n[surv:event-choices|${ev.title}|${ev.badgeLabel}|settle::${ev.choices[0].label}::${longDesc}::你当场拍板压住阵脚，对方见势不妙狼狈撤退，营地防线士气大振。::废铁+3,士气+4|settle::情报反制伏击::借情报先手设伏::尖桩瞬间刺穿潜伏斥候退路，对方仓皇逃窜并丢下补给箱。::废铁-2,士气+3,威胁-4]`,
    );
    assert.equal(parsed.choices.length, 2);
    assert.ok(parsed.choices[0].desc.length > 100, 'desc > 96 chars is no longer prematurely clipped');
    assert.match(parsed.choices[0].presetOutcome, /当场拍板压住阵脚/, 'parses pre-authored presetOutcome');
    assert.equal(parsed.choices[1].intelAdvantage, true, 'detects intel advantage option');

    // 2. 匹配关联预选项与内联 IGS 预选项（含旧缓存无 presetOutcome 选项）均可 0ms 确定性走 event-resolve 结算
    const resolvedLinked = resolvePresetChoicePayload({
        event: { title: ev.title, linkedEventId: ev.id },
        action: parsed.choices[0],
        linkedEvent: ev,
        campResources: state.camp.resources,
    });
    assert.equal(resolvedLinked.matchedLinkedChoiceId, ev.choices[0].id);
    assert.match(resolvedLinked.outcomeText, /当场拍板压住阵脚/);
    const resolvedAdvantage = resolvePresetChoicePayload({
        event: { title: ev.title, linkedEventId: ev.id },
        action: parsed.choices[1],
        linkedEvent: ev,
        campResources: state.camp.resources,
    });
    assert.equal(resolvedAdvantage.effects?.raidWeaken, 4, 'parses presetEffectsSpec raidWeaken');

    const legacyCachedAction = {
        kind: 'choice',
        choiceId: 'imc_3',
        label: '先钉住那三十米外的眼睛',
        desc: '凭已确认的情报先手反制观察位（耗废铁2），削弱对方踩点',
        intelAdvantage: true,
    };
    const resolvedInline = resolvePresetChoicePayload({
        event: { title: ev.title, linkedEventId: ev.id },
        action: legacyCachedAction,
        linkedEvent: ev,
        campResources: state.camp.resources,
    });
    assert.equal(resolvedInline.matchedLinkedChoiceId, null);
    assert.ok(resolvedInline.presetChoice && resolvedInline.outcomeText.length >= 16);
    const applyRes = applyEventResolveOp(state, cfg, {
        v: 1,
        op: 'event-resolve',
        eventId: ev.id,
        choiceId: resolvedInline.choiceId,
        presetChoice: resolvedInline.presetChoice,
    }, { sessionId: 'sess-preset-modal', turnId: 't_1', ordinal: 1 });
    assert.equal(applyRes.ok, true, 'event-resolve accepts clamped inline presetChoice');
    assert.equal(state.events.byId[ev.id].status, 'resolved');
    assert.ok(state.camp.nextRaidWeaken > 0 || state.camp.morale !== 60, 'inline preset choice applies real game-state settlement');

    // 3. extractOutcomeNarrativeExcerpt 干净剥离思考与标签供 AI 动态推演结果弹窗展示
    const excerpt = extractOutcomeNarrativeExcerpt(
        '<think>先想想怎么写</think>[igs-scene:北闸口|黄昏|阴天]\n[igs-char:老陶|警觉|他们退了！]\n两名探子见埋伏暴露，丢下铁桶缩回枯草深处。[surv:res|废铁|+2][surv:morale|+3][surv:event-resolve|ev_1|击退]',
    );
    assert.equal(excerpt.includes('<think>'), false);
    assert.equal(excerpt.includes('[igs-'), false);
    assert.equal(excerpt.includes('[surv:'), false);
    assert.match(excerpt, /老陶：「他们退了！」/);
    assert.match(excerpt, /丢下铁桶缩回枯草深处/);

    // 4. CampPanel 与 SurvivalIgsHud 均支持插图结果弹窗（含预选结果与自定义 AI 动态推演结果 + 查看完整剧情按钮）
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="igs-overlay" class="open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`);
    let capturedCustomAction = null;
    let openedStoryOrdinal = null;
    const stateForPanel = replayJournal([t1], cfg, { sessionId: 'sess-panel-modal' });
    const activeEv = rollDailySpecialEvent(stateForPanel, cfg, { sessionId: 'sess-panel-modal', day: 2, force: true });
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => ({
            ok: true,
            config: cfg,
            authoritative: stateForPanel,
            preview: stateForPanel,
            scope: { sessionId: 'sess-panel-modal', branchId: 'main', headTurnId: 't_1' },
            snapshot: { status: 'published', turns: [t1] },
            pendingItems: [],
        }),
        onOpenReader: ({ ordinal }) => { openedStoryOrdinal = ordinal; },
    });
    await panel.open({
        primaryMode: true,
        outcomeModal: {
            kind: 'urgent',
            title: activeEv.title,
            badgeLabel: '先手破局',
            badgeTone: 'good',
            subtitle: '预选决断 · 亮枪驱离',
            outcomeText: '枪口抵上铁丝网，两名斥候丢下铁桶抱头鼠窜。',
            chips: [{ label: '废铁 +3', tone: 'good' }, { label: '士气 +4', tone: 'good' }],
        },
    });
    const presetModal = dom.window.document.querySelector('[data-camp-event-outcome-modal="1"]');
    assert.ok(presetModal, 'campPanel.open({ outcomeModal }) immediately displays illustrated preset outcome modal');
    assert.match(presetModal.textContent, /枪口抵上铁丝网/);
    assert.equal(presetModal.innerHTML.includes('<svg'), false, 'zero inline SVG in outcome modal');

    // 显示 AI 动态推演结果弹窗（带「查看完整剧情 →」按钮）
    panel.showEventOutcomeModal({
        kind: 'urgent',
        title: activeEv.title,
        badgeLabel: '动态推演落定',
        badgeTone: 'good',
        subtitle: '自定义行动 · 设空城计惊退斥候',
        outcomeText: excerpt,
        chips: [{ label: '废铁 +2', tone: 'good' }],
        storyOutcomeOrdinal: 9,
    });
    const storyBtn = dom.window.document.querySelector('[data-camp-action="open-outcome-story"]');
    assert.ok(storyBtn, 'AI dynamic outcome modal shows button to open full IGS story');
    storyBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(openedStoryOrdinal, 9, 'clicking open-outcome-story opens the generated AI outcome turn');

    // 在据点事件弹窗仅展示事件简介与「前往」/「准备中」，不渲染选项与自定义输入（P6 新契约）
    dom.window.document.querySelector('[data-camp-action="close-event-outcome"]')?.click();
    const bubbleBtn = dom.window.document.querySelector(`[data-camp-action="open-special-event"][data-event-id="${activeEv.id}"]`);
    assert.ok(bubbleBtn, 'active special event bubble exists on camp map');
    bubbleBtn.click();
    const evModalEl = dom.window.document.querySelector('[data-camp-event-modal="1"]');
    assert.ok(evModalEl, 'camp special event modal opens cleanly');
    assert.equal(/(?:AI|秒进|推演|预选项|弹窗)/.test(evModalEl.textContent || ''), false, 'camp special event modal stays free of meta/explanatory copy');
    assert.equal(dom.window.document.querySelector('[data-camp-event-choices="1"]'), null, 'camp special event modal no longer renders choice list');
    assert.equal(dom.window.document.querySelector('[data-camp-event-custom-input="1"]'), null, 'camp special event modal no longer renders custom action input');
    const goBtn = dom.window.document.querySelector('[data-camp-action="trigger-special-event"]');
    assert.ok(goBtn, 'camp special event modal renders 前往/准备中 button');
    assert.equal(goBtn.disabled, true, 'button is disabled while segment 1 is not ready');
    assert.equal(goBtn.textContent.trim(), '准备中');
    panel.destroy();

    // SurvivalIgsHud 也支持在玩家切离据点时直接弹出 AI 动态结果插图弹窗
    let hudSubmittedChoice = null;
    const hud = createSurvivalIgsHud({
        global: dom.window,
        replayCampWithDrafts: async () => ({ ok: true, authoritative: stateForPanel, preview: stateForPanel, snapshot: { status: 'published', turns: [t1] } }),
    });
    hud.setEventStageOverlay({
        mode: 'opening',
        eventId: 'imev_preset',
        title: activeEv.title,
        targetOrdinal: 1,
        choices: parsed.choices,
        onSubmitAction: async (act) => { hudSubmittedChoice = act; return { ok: true }; },
    });
    hud.setReaderLastPage(true, { messageId: 1 });
    const dockEl = dom.window.document.querySelector('#igs-overlay #igs-survival-event-dock-slot');
    assert.equal(/(?:AI|秒进|推演|预选项|弹窗)/.test(dockEl?.innerHTML || ''), false, 'IGS event dock stays free of meta/explanatory copy');
    dom.window.document.querySelector('#igs-overlay #igs-survival-event-dock-slot [data-sh-action="pick-event-choice"]')?.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(hudSubmittedChoice?.kind, 'choice');
    assert.equal(hudSubmittedChoice?.label, ev.choices[0].label);
    assert.equal(
        resolvePresetChoicePayload({
            event: { title: activeEv.title, linkedEventId: activeEv.id },
            action: hudSubmittedChoice,
            linkedEvent: ev,
            campResources: state.camp.resources,
        }).matchedLinkedChoiceId,
        ev.choices[0].id,
    );
    assert.match(hudSubmittedChoice?.presetOutcome || '', /当场拍板压住阵脚/);

    hud.showOutcomeModal({
        title: activeEv.title,
        badgeLabel: '动态推演落定',
        subtitle: '自定义行动 · 虚晃一枪',
        outcomeText: excerpt,
        chips: [{ label: '士气 +3', tone: 'good' }],
        storyOutcomeOrdinal: 10,
    });
    const hudModal = dom.window.document.querySelector('[data-sh-outcome-modal="1"]');
    assert.ok(hudModal, 'survivalIgsHud.showOutcomeModal displays illustrated modal when camp panel is closed');
    assert.match(hudModal.textContent, /动态推演落定/);
    hud.destroy();

    // 5. 多事件状态隔离（多条营地事件并发/切换状态互不串台）
    const memMap = new Map();
    const isoStorage = { getItem: (k) => (memMap.has(k) ? memMap.get(k) : null), setItem: (k, v) => memMap.set(k, String(v)), removeItem: (k) => memMap.delete(k) };
    let resolveEv2 = null;
    const isoRunner = createImmersiveSegmentRunner({
        storage: isoStorage,
        getScopeKey: () => 'iso|main',
        submitSegment: async ({ id }) => {
            if (id === 'ev_1') {
                return {
                    ok: true,
                    body: '[igs-scene:门口]\n来了。[surv:event-choices|板车来客|板车来客|settle::迎接::说明::结果::士气+1]',
                    sessionId: 'iso',
                    branchId: 'main',
                };
            }
            return new Promise((resolve) => { resolveEv2 = resolve; });
        },
        commitSegment: async () => ({ ok: true, turnId: 't_iso', ordinal: 2 }),
    });
    await isoRunner.start('camp-event', 'ev_1', { pregenerate: true, title: '板车来客', playerText: '板车来客' });
    const ev2P = isoRunner.start('camp-event', 'ev_2', { title: '粉笔未干', playerText: '粉笔未干' });
    assert.equal(isoRunner.getState('ev_1')?.phase, 'segment-ready', 'starting ev_2 must NOT contaminate ev_1 segment-ready state');
    assert.equal(isoRunner.getState('ev_2')?.phase, 'generating');
    resolveEv2({ ok: false, code: 'interrupted', message: '中断' });
    await ev2P;
    assert.equal(isoRunner.getState('ev_1')?.phase, 'segment-ready', 'ev_2 failure must NOT contaminate ev_1');
    assert.equal(isoRunner.getState('ev_2')?.phase, 'failed');
});
