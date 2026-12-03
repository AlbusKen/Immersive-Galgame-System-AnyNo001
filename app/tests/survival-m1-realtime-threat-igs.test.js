import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createWorldClockSync,
    DEFAULT_REALTIME_DAY_MS,
} from '../src/survival/world-clock-sync.js';
import {
    computeSunlightLighting,
    computeSyncedRealtimeAdvance,
} from '../src/survival/realtime-clock-engine.js';
import {
    computeIntelStage,
    getThreatHudView,
    buildNpcThreatCluePromptBlock,
} from '../src/survival/threat-intel-engine.js';
import {
    buildCombatTacticalPackage,
    evaluateThreatReadiness,
    rollTacticalCheck,
} from '../src/survival/tactical-check-engine.js';
import { buildSurvivalCombatSetup } from '../src/survival/survival-combat-session.js';
import {
    createCampEventRunner,
    extractOutcomeSettlementLines,
    parseImmersiveEventOpening,
} from '../src/survival/camp-event-runner.js';
import { stripThinkBlocksForReader } from '../src/survival/logical-message-view.js';
import { renderRingMapHtml } from '../src/visual/survival/camp-panel-map.js';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';

function createMemStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
        removeItem: (k) => { map.delete(k); },
    };
}

function makeTurn(turnId, parentTurnId, ordinal, ops = [], body = '正常经过。') {
    const blk = ops.length ? formatTurnBlock({ batchId: `b_${ordinal}`, ops, brief: '' }).block : '';
    return { turnId, parentTurnId, ordinal, input: blk, body };
}

test('M1-1 world-clock-sync: defaults to 10min/day, calibrates UTC with RTT, falls back to host Date, and guards local clock tampering', async () => {
    const storage = createMemStorage();
    let localTime = 1_760_000_000_000;
    let perfTime = 1000;
    const remoteBaseSec = 1_760_000_060; // 远程比本机快 60 秒

    const syncer = createWorldClockSync({
        storage,
        nowLocal: () => localTime,
        perfNow: () => perfTime,
        fetchImpl: async () => {
            perfTime += 40; // 40ms RTT -> +20ms 半程补偿
            return {
                ok: true,
                json: async () => ({ unixTime: remoteBaseSec }),
            };
        },
    });

    assert.equal(syncer.getDayMs(), DEFAULT_REALTIME_DAY_MS);
    assert.equal(syncer.getDayMs(), 10 * 60 * 1000);

    const res = await syncer.sync({ force: true });
    assert.equal(res.ok, true);
    assert.equal(res.source, 'utc-timeapi');
    assert.equal(Math.abs(res.offsetMs - 60020) <= 5, true);

    // 模拟用户恶意把 Windows 系统时钟往后拨快 2 小时（本机跳变 > 15s，但 performance.now 仅过去 5 秒）
    localTime += 2 * 3600 * 1000;
    perfTime += 5000;
    assert.equal(syncer.detectClockTamper(), true);
    const guardedNow = syncer.nowUtcMs();
    assert.ok(guardedNow < remoteBaseSec * 1000 + 10_000, '防改表机制必须阻止本机时间穿越');

    // 测试降级到宿主 HTTP HEAD Date 响应头
    const fallbackSyncer = createWorldClockSync({
        storage: createMemStorage(),
        nowLocal: () => 1_760_000_000_000,
        perfNow: () => 500,
        fetchImpl: async (url, opts) => {
            if (opts?.method === 'GET') throw new Error('network-blocked');
            return {
                ok: true,
                headers: { get: (h) => (h.toLowerCase() === 'date' ? new Date(1_760_000_010_000).toUTCString() : null) },
            };
        },
    });
    const fb = await fallbackSyncer.sync({ force: true });
    assert.equal(fb.ok, true);
    assert.equal(fb.source, 'host-http-date');
});

test('M1-2 realtime-clock-engine: advances ONLY when active projects exist, auto-pauses on completion or threat arrival, and computes 4-phase sunlight', () => {
    const config = buildSampleSurvivalConfig();
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm1_rt' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑避难所' },
        {
            v: 1,
            op: 'threat-plan',
            threatId: 'thr_rt_1',
            archetype: 'mutant_beasts',
            title: '灰皮腐狼群夜袭',
            omen: '东侧林地飘来腥锈味……',
            severity: 22,
            maxIntel: 5,
            countdownSlots: 6,
            isCombatThreat: true,
        },
    ]);
    const idleState = replayJournal([t1], config, { sessionId: 'm1_rt' });

    // 1. 没有任何进行中项目：即便离线 5 小时也不推进一秒！
    const idleAdv = computeSyncedRealtimeAdvance({
        state: idleState,
        anchorUtcMs: 1_760_000_000_000,
        nowUtcMs: 1_760_000_000_000 + 5 * 3600 * 1000,
        dayMs: DEFAULT_REALTIME_DAY_MS,
    });
    assert.equal(idleAdv.active, false);
    assert.equal(idleAdv.advanceSlots, 0);
    assert.equal(idleAdv.stoppedBy, 'idle');

    // 2. 启动一项 1 天建造（需要 4 时段 = 10 分钟），然后离线 3 小时 → 必须精准截断在 4 时段完工停表！
    const t2 = makeTurn('t2', 't1', 2, [
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
    ]);
    const buildingState = replayJournal([t1, t2], config, { sessionId: 'm1_rt' });
    const offlineBuildAdv = computeSyncedRealtimeAdvance({
        state: buildingState,
        anchorUtcMs: 1_760_000_000_000,
        nowUtcMs: 1_760_000_000_000 + 3 * 3600 * 1000,
        dayMs: DEFAULT_REALTIME_DAY_MS,
    });
    assert.equal(offlineBuildAdv.active, true);
    assert.equal(offlineBuildAdv.advanceSlots, 4);
    assert.equal(offlineBuildAdv.stoppedBy, 'all-complete');

    // 3. 若威胁倒计时（2 时段）早于 2 天工程（8 时段）到达 → 必须精准截断在威胁压境瞬间停表！
    buildingState.threat.active.countdownSlots = 2;
    const threatCapAdv = computeSyncedRealtimeAdvance({
        state: buildingState,
        anchorUtcMs: 1_760_000_000_000,
        nowUtcMs: 1_760_000_000_000 + 2 * 3600 * 1000,
        dayMs: DEFAULT_REALTIME_DAY_MS,
    });
    assert.equal(threatCapAdv.advanceSlots, 2);
    assert.equal(threatCapAdv.stoppedBy, 'threat-due');

    // 4. 四段阳光变化验证
    const phases = [0, 1, 2, 3].map((s) => computeSunlightLighting(s, 0.5).phase);
    assert.deepEqual(phases, ['morning', 'noon', 'dusk', 'night']);
});

test('M1-3 threat-intel-engine: dynamic 1-9 clue scale, strict 0/N fog-of-war masking, multi-channel clue unlock, and work-queue equivalence on manual clock', () => {
    const config = buildSampleSurvivalConfig();
    assert.equal(computeIntelStage(0, 9).stage, 0);
    assert.equal(computeIntelStage(2, 9).stage, 1);
    assert.equal(computeIntelStage(5, 9).stage, 2);
    assert.equal(computeIntelStage(9, 9).stage, 3);
    assert.equal(computeIntelStage(1, 1).stage, 3);

    const planOp = {
        v: 1,
        op: 'threat-plan',
        threatId: 'thr_grand_7',
        archetype: 'zombie_horde',
        title: '满月尸潮与酸液感染者总攻',
        omen: '旧国道方向不断传来金属刮擦声与恶臭……',
        targetLabel: '锈铁围墙正面',
        severity: 38,
        maxIntel: 7,
        countdownSlots: 10,
        counterIds: ['silent_lockdown', 'flame_barrels', 'gasmask_serum'],
        weaknessText: '静默控噪削减敌群，火油桶先手重创，防毒面具免疫酸雾。',
        isCombatThreat: true,
    };
    assert.equal(validateOp(planOp).ok, true);

    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm1_fog' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑避难所' },
        planOp,
    ]);
    const state0 = replayJournal([t1], config, { sessionId: 'm1_fog' });
    const hud0 = getThreatHudView(state0);
    assert.equal(hud0.intelLevel, 0);
    assert.equal(hud0.maxIntel, 7);
    assert.equal(hud0.displayTitle, '未知威胁迫近');
    assert.equal(hud0.revealedTitle, null);
    assert.equal(hud0.recommendedPreps.length, 0);
    assert.ok(buildNpcThreatCluePromptBlock(state0, { name: '老陶' }).includes('[clue:unlock]'));

    // 发起 60s 侦查 + 60s 火油桶布防 + 静默控噪，随后手动推进 1 时段（完全等价 150s 现实经过！）
    const t2 = makeTurn('t2', 't1', 2, [
        { v: 1, op: 'camp-work-start', kind: 'prep', targetId: 'silent_lockdown' },
        { v: 1, op: 'camp-work-start', kind: 'prep', targetId: 'flame_barrels', jobId: 'job_barrels' },
        { v: 1, op: 'camp-work-start', kind: 'recon', targetId: 'thr_grand_7', jobId: 'job_recon', actorName: '老陶' },
        { v: 1, op: 'clock', advance: 1, reason: '等价推进' },
    ], '经现场追问发现了尸潮端倪。[surv:clue|igs-event|尸群正被火塘与工棚的敲击噪音引来|现场调查]');
    const state1 = replayJournal([t1, t2], config, { sessionId: 'm1_fog' });
    assert.ok(state1.camp.deployedPreps.includes('silent_lockdown'));
    assert.ok(state1.camp.deployedPreps.includes('flame_barrels'));
    assert.equal(state1.threat.active.intelLevel, 2); // recon(+1) + [surv:clue](+1)
    assert.equal(state1.threat.active.countdownSlots, 9);
    const hud1 = getThreatHudView(state1);
    assert.equal(hud1.intelStage, 1);
    assert.ok(hud1.recommendedPreps.length >= 2);
});

test('M1-4 tactical-check & combat depth: prepared advantage injects 0-cost trump cards & trap damage vs blind disadvantage shuffles curse hazards & ambush debuffs', () => {
    const config = buildSampleSurvivalConfig();
    const baseThreat = {
        id: 'thr_cbt_1',
        archetype: 'zombie_horde',
        title: '尸潮夜袭',
        severity: 26,
        maxIntel: 4,
        intelLevel: 0,
        counterIds: ['silent_lockdown', 'flame_barrels', 'gasmask_serum'],
        isCombatThreat: true,
    };

    // 1. 一无所知大劣势（0/4 + 零布置）
    const blindCamp = { deployedPreps: [], defense: 10 };
    const blindReadiness = evaluateThreatReadiness(baseThreat, blindCamp);
    assert.equal(blindReadiness.advantageMode, 'disadvantage');
    assert.equal(blindReadiness.prepBonus, -4);
    const blindPkg = buildCombatTacticalPackage(baseThreat, blindCamp);
    assert.equal(blindPkg.mode, 'disadvantage');
    assert.equal(blindPkg.hazardCurseCards.length, 2);
    const blindSetup = buildSurvivalCombatSetup({
        kind: 'raid',
        enemyName: '尸潮先锋',
        enemyThreat: 26,
        tacticalPackage: blindPkg,
    });
    const blindHero = blindSetup.setup.units.find((u) => u.id === 'hero');
    assert.ok(blindHero.deck.includes('haz_acid_fog'), '一无所知应向牌库塞入【腐蚀浓雾】干扰废牌');
    assert.equal(blindHero.energy, 2, '一无所知首回合应受伏击减费惩罚');
    assert.ok(blindSetup.start.encounter.includes('伏击大劣势'));

    // 2. 完全识破 + 核心反制齐全（4/4 + 静默控噪 + 火油桶 + 防毒面具）
    const advThreat = { ...baseThreat, intelLevel: 4 };
    const advCamp = { deployedPreps: ['silent_lockdown', 'flame_barrels', 'gasmask_serum'], defense: 25 };
    const advReadiness = evaluateThreatReadiness(advThreat, advCamp);
    assert.equal(advReadiness.advantageMode, 'advantage');
    const advPkg = buildCombatTacticalPackage(advThreat, advCamp);
    assert.equal(advPkg.mode, 'advantage');
    assert.equal(advPkg.enemyCountDelta, -1);
    const advSetup = buildSurvivalCombatSetup({
        kind: 'raid',
        enemyName: '尸潮先锋',
        enemyThreat: 26,
        tacticalPackage: advPkg,
    });
    const advHero = advSetup.setup.units.find((u) => u.id === 'hero');
    const advFoes = advSetup.setup.units.filter((u) => u.side === 'enemy');
    assert.ok(advHero.deck.includes('tact_ignite_barrels'), '备齐火油桶应注入 0 费【引燃火油桶】王牌卡');
    assert.ok(advFoes.every((f) => f.hp < f.maxHp), '先手陷阱应对敌方造成开局扣血');
    assert.ok(advSetup.start.encounter.includes('优势开局'));

    // 3. 2d20 优劣势掷骰一致性校验
    const advRoll = rollTacticalCheck({ seed: 'roll_x', advantageMode: 'advantage', prepBonus: 8, dc: 16 });
    assert.equal(advRoll.dice.length, 2);
    assert.equal(advRoll.picked, Math.max(advRoll.dice[0], advRoll.dice[1]));
    const disRoll = rollTacticalCheck({ seed: 'roll_x', advantageMode: 'disadvantage', prepBonus: -4, dc: 16 });
    assert.equal(disRoll.picked, Math.min(disRoll.dice[0], disRoll.dice[1]));
    assert.ok(advRoll.total > disRoll.total);

    // 4. 危机结算 op 真实损伤设施耐久
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm1_dmg' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑' },
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { v: 1, op: 'clock', advance: 4, reason: '建成帐篷' },
        {
            v: 1,
            op: 'threat-plan',
            threatId: 'thr_acid',
            archetype: 'acid_rain',
            title: '强酸暴雨',
            targetLots: ['lot-1a'],
            severity: 35,
            maxIntel: 3,
            countdownSlots: 1,
        },
        { v: 1, op: 'threat-resolve', threatId: 'thr_acid', mode: 'combat-defeat' },
    ]);
    const dmgState = replayJournal([t1], config, { sessionId: 'm1_dmg' });
    assert.ok(dmgState.camp.lots['lot-1a'].durability < 60, '溃防必须真实扣损建筑耐久');
});

test('M1-5 camp-event-runner: full two-phase IGS event lifecycle, choice/settlement parsing, tag stripping, and reload retry preservation', () => {
    const storage = createMemStorage();
    const runner = createCampEventRunner({ storage, getScopeKey: () => 's1|main' });

    const openingBody = [
        '[igs-scene:旧砖窑药棚|夜晚|微雨]',
        '[igs-char:老陶|愤怒|这盒抗生素是我冒死从高速服务区背回来的！]',
        '[igs-char:许蘅|冷静|可伤员已经高烧三十九度了，再不给药明天就没命了。]',
        '[surv:event-choices|药箱前的争执|药箱争执|按伤势优先分药::先救重伤员并给老陶补记功劳|平分并封存暗格::各自留一半，由营长统一看管]',
    ].join('\n');

    // 阅读器展示文本必须剥离 [surv:event-choices] 与 [surv:clue] 标签，绝不裸露给玩家
    const displayOpening = stripThinkBlocksForReader(openingBody);
    assert.equal(displayOpening.includes('[surv:event-choices'), false);
    assert.ok(displayOpening.includes('这盒抗生素'));

    const parsed = parseImmersiveEventOpening(openingBody);
    assert.equal(parsed.title, '药箱前的争执');
    assert.equal(parsed.badgeLabel, '药箱争执');
    assert.equal(parsed.choices.length, 2);

    // 阶段 0 -> 1 -> 3 -> 页面刷新恢复错误重试 -> 4 -> 5
    const s0 = runner.beginPregenerate({ eventId: 'ev_1', day: 18, npcName: '老陶' });
    assert.equal(s0.phase, 'pregenerating');
    assert.equal(runner.isProtagonistBusy(), false);

    const s1 = runner.markOpeningReady({ eventId: 'ev_1', turnId: 'turn_18', ordinal: 18, bodyText: openingBody });
    assert.equal(s1.phase, 'opening-ready');
    assert.equal(s1.openingOrdinal, 18);
    assert.equal(s1.choices.length, 2);

    const s3 = runner.beginProcessingOutcome({
        eventId: 'ev_1',
        action: { kind: 'custom', text: '把抗生素锁进砖窑暗格，由我当面配发两剂先救人' },
    });
    assert.equal(s3.phase, 'processing');
    assert.equal(runner.isProtagonistBusy(), true);

    // 模拟刷新页面后重新加载状态机：processing 自动变为 error 且保留玩家自定义输入以便一键重试
    const reloaded = createCampEventRunner({ storage, getScopeKey: () => 's1|main' });
    assert.equal(reloaded.getState().phase, 'error');
    assert.ok(reloaded.getState().chosenAction.text.includes('砖窑暗格'));

    const outcomeBody = '经你果断拍板，两人总算平息下来。[surv:favor|许蘅|上升|公正救人][surv:morale|+3|稳住秩序][surv:clue|igs-event|老陶顺口提起高速口有尸群聚拢|老陶]';
    const settleLines = extractOutcomeSettlementLines(outcomeBody);
    assert.equal(settleLines.length, 3);
    assert.ok(settleLines.some((l) => l.kind === 'clue'));

    const s4 = reloaded.markOutcomeReady({ eventId: 'ev_1', turnId: 'turn_19', ordinal: 19, bodyText: outcomeBody });
    assert.equal(s4.phase, 'outcome-ready');
    assert.equal(s4.outcomeOrdinal, 19);

    reloaded.completeEvent('ev_1');
    assert.equal(reloaded.getState(), null);
});

test('M1-6 Oil vs Desk strict functional separation & parallax removal: Desk hides roamers/events, Oil shows them, zero micro-parallax button', () => {
    const config = buildSampleSurvivalConfig();
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm1_sep' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑避难所' },
    ]);
    const st = replayJournal([t1], config, { sessionId: 'm1_sep' });
    const threatHud = getThreatHudView(st, { sessionId: 'm1_sep' });
    const mockRoamers = [{ id: 'm1', name: '老陶', x: 45, y: 55, state: 'idle' }];
    const mockEvents = [{ id: 'ev_x', kind: 'urgent', title: '药箱前的争执', badgeLabel: '药箱争执', xPct: 50, yPct: 42 }];

    const oilHtml = renderRingMapHtml({
        camp: st.camp,
        config,
        survivors: st.survivors,
        clock: st.clock,
        roamers: mockRoamers,
        specialEvents: mockEvents,
        threatHud,
        viewMode: 'oil',
    });
    assert.equal(oilHtml.includes('toggle-cam-3d'), false, '微视差按钮必须彻底移除');
    assert.equal(oilHtml.includes('微视差'), false, '微视差文案必须彻底移除');
    assert.ok(oilHtml.includes('data-camp-roamer-id="m1"'), '油画实景应展示漫步小人');
    assert.ok(oilHtml.includes('药箱争执'), '油画实景应展示事件标');
    assert.ok(oilHtml.includes('未知威胁迫近'), '左上角应显示未知威胁迷雾倒计时');

    const deskHtml = renderRingMapHtml({
        camp: st.camp,
        config,
        survivors: st.survivors,
        clock: st.clock,
        roamers: mockRoamers,
        specialEvents: mockEvents,
        threatHud,
        viewMode: 'desk',
    });
    assert.equal(deskHtml.includes('toggle-cam-3d'), false, '布防图纸亦不得出现微视差按钮');
    assert.equal(deskHtml.includes('data-camp-roamer-id'), false, '布防图纸严禁显示漫步小人');
    assert.equal(deskHtml.includes('igs-iso-events-layer'), false, '布防图纸严禁显示事件气泡');
    assert.ok(deskHtml.includes('igs-desk-threat-stamp'), '布防图纸应显示红铅笔威胁批注印章');
});

