import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { DEFAULT_REALTIME_DAY_MS } from '../src/survival/world-clock-sync.js';
import { computeGameClock24h, computeSyncedRealtimeAdvance } from '../src/survival/realtime-clock-engine.js';
import {
    getReconCluesCap,
    getThreatActionLabels,
    getThreatHudView,
    listZoneThreatTraces,
} from '../src/survival/threat-intel-engine.js';
import { getBuildingUseView } from '../src/survival/building-use-engine.js';
import {
    buildChatterPromptMessages,
    buildContextualFallbackChatterPool,
    createCampChatterDirector,
} from '../src/survival/camp-chatter-director.js';
import {
    getDestinationBgSpec,
    getHomesteadArtUrl,
    getOutcomeIllustrationSpec,
} from '../src/visual/survival/camp-panel-icons.js';
import { CAMP_PANEL_CSS } from '../src/visual/survival/camp-panel-style.js';
import { renderRingMapHtml } from '../src/visual/survival/camp-panel-map.js';
import { createCampRoamingController } from '../src/visual/survival/camp-roaming.js';
import { listHomesteadForZone } from '../src/survival/homestead-engine.js';
import { listUnlockedZones } from '../src/survival/zone-map-engine.js';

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

    // 1. 查错方向：对「丧尸尸潮」去验看水井 → 0 线索，且排除「酸雨毒雾」！
    const { preview: wrongCheck } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'building-use', lotId: 'lot-1b', actionId: 'test_water' },
    ], cfg, { sessionId: 's-clue' });
    assert.equal(wrongCheck.threat.active.intelLevel, 0, 'unrelated facility check must NOT award free clue');
    assert.ok(wrongCheck.threat.active.eliminatedArchetypes.includes('acid_rain'), 'wrong facility check should record elimination deduction');

    // 2. 查对方向：对「丧尸尸潮」登墙巡哨 → 真实获得 1 条对口线索！
    const { preview: rightCheck } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'building-use', lotId: 'lot-1d', actionId: 'patrol_wall' },
    ], cfg, { sessionId: 's-clue' });
    assert.equal(rightCheck.threat.active.intelLevel, 1, 'matching facility check yields real clue');

    // 3. 实景地面异常物证：建成围墙后已解锁外墙带与荒原路口，尸潮痕迹真实落在对应解锁分区，勘查后消失且推进线索！
    const traces = listZoneThreatTraces(rightCheck, 'outer_wall');
    assert.ok(traces.length >= 1, 'active threat spawns inspectable physical ground trace in unlocked outer_wall zone');
    const tr = traces[0];
    const { preview: afterTrace } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'building-use', lotId: 'lot-1d', actionId: 'patrol_wall' },
        { v: 1, op: 'threat-clue', threatId: 'thr_zomb_5', channel: 'field-trace', clueKey: tr.clueKey, sourceName: tr.sourceName, text: tr.clueText },
    ], cfg, { sessionId: 's-clue' });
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
    assert.equal(unknownArrived.primaryLabel, '直面遭遇');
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
    assert.ok(msgs[1].content.includes('远山坡闪过一道反光'));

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

test('Homestead z-index stacking & protagonist facility-use movement lock', () => {
    // 1. CSS 层级：小人漫游层（z-index: 48）必须严格高于农牧种养层（z-index: 16），且悬停农田不得越层遮挡小人
    const roamingZMatch = CAMP_PANEL_CSS.match(/\.igs-iso-roaming-layer\s*\{\s*z-index:\s*(\d+)/);
    const homesteadZMatch = CAMP_PANEL_CSS.match(/\.igs-homestead-layer\s*\{\s*z-index:\s*(\d+)/);
    assert.ok(roamingZMatch && homesteadZMatch, 'explicit z-index must be declared for roaming and homestead layers');
    assert.ok(Number(roamingZMatch[1]) > Number(homesteadZMatch[1]), 'roamers must paint cleanly ABOVE homestead beds/pens');
    assert.equal(CAMP_PANEL_CSS.includes('z-index: 88 !important'), false, 'homestead hover must not leapfrog roamers');

    // 2. 设施使用互斥锁：主角正在帐篷小憩期间，不得并发启动第二项设施使用，且漫游控制器禁止自由移动直到完工释放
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
    const started = replayWithPendingDrafts([t1], [
        { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-1b:draw_water', jobId: 'job_nap_1' },
        { v: 1, op: 'camp-work-start', kind: 'building-use', targetId: 'lot-core:stoke_fire', jobId: 'job_fire_2' },
    ], cfg, { sessionId: 's-lock' });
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
        arriveBubbles: { lead: '▶ 棚内小憩…' },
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
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'acid_rain' }).url.includes('evt-acid-rain.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'zombie_horde' }).url.includes('evt-zombie-defense.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'mutant_beasts' }).url.includes('evt-beast-hunt.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'threat', archetype: 'deep_freeze' }).url.includes('bg-cold-night-shelter.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'raid', title: '铁锈帮夜袭' }).url.includes('bg-raider-ambush.webp'));
    assert.ok(getOutcomeIllustrationSpec({ kind: 'event', title: '旧砖窑篝火晚会' }).url.includes('bg-brick-kiln-camp.webp'));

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
    assert.ok(tower.url.includes('bg-raider-ambush.webp'));
    assert.equal(tower.focalPos, '58% 66%');

    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-dest-media'), 'destination card uses dedicated unobstructed 16:9 media wrapper');
    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-outcome-modal'), 'outcome modal styles included');
});
