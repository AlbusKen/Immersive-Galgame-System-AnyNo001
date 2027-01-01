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
    SUPPORTED_THREAT_ARCHETYPES,
    applyThreatClueOp,
    applyThreatPlanOp,
    computeIntelStage,
    getThreatHudView,
    listZoneThreatTraces,
    buildNpcThreatCluePromptBlock,
} from '../src/survival/threat-intel-engine.js';
import {
    buildCombatTacticalPackage,
    evaluateThreatReadiness,
    rollTacticalCheck,
} from '../src/survival/tactical-check-engine.js';
import { buildSurvivalCombatSetup } from '../src/survival/survival-combat-session.js';
import {
    extractOutcomeSettlementLines,
} from '../src/survival/camp-event-runner.js';
import {
    createImmersiveSegmentRunner,
    parseSegmentOutcome,
} from '../src/survival/immersive-segment-runner.js';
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
    assert.equal(syncer.getDayMs(), 8 * 60 * 1000);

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
    assert.equal(hud0, null);
    assert.equal(state0.threat.active.maxIntel, 7);
    assert.equal(buildNpcThreatCluePromptBlock(state0, { name: '老陶' }), '');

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
    assert.equal(hud1.revealedTitle, null);
    assert.ok(hud1.recommendedPreps.length >= 2);
});

test('尸潮计划与自定义线索分别按位置回退，保留合规文本，重放后警报一致', () => {
    const scouting = '坡口停过两辆摩托，方齿胎纹，油味还新；车头朝北绕去，多半是在记咱们的哨。';
    const valid = '墙外拖痕密布，成群的腐尸循声靠近。';
    const plan = { v: 1, op: 'threat-plan', threatId: 'horde', archetype: 'zombie_horde', title: '尸潮', maxIntel: 6 };
    const templates = applyThreatPlanOp({}, plan).threat.clueBank;
    const turns = [makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'clue' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑' },
        { ...plan, clueBank: [{ text: scouting }, { text: valid }] },
        { v: 1, op: 'threat-clue', channel: 'recon' },
        { v: 1, op: 'threat-clue', channel: 'igs-event', text: scouting },
    ])];
    const config = buildSampleSurvivalConfig();
    const replay = () => replayJournal(turns, config, { sessionId: 'clue' });
    const state = replay();
    const { active } = state.threat;
    assert.deepEqual(active.clueBank.map(c => c.text), [templates[0].text, valid]);
    assert.deepEqual(active.cluesFound.map(c => c.text), templates.slice(0, 2).map(c => c.text));
    assert.equal(getThreatHudView(state).displayTitle, '疑似：丧尸尸潮');
    assert.equal(getThreatHudView(state).displaySubtitle, templates[1].text);
    assert.deepEqual(replay().threat.active, active);
});

test('各类型地面痕迹原文入账，已有记录不回写', () => {
    for (const archetype of SUPPORTED_THREAT_ARCHETYPES) {
        const state = {};
        const { threat } = applyThreatPlanOp(state, { archetype, maxIntel: 5 });
        const traces = listZoneThreatTraces(state, 'kiln_yard', { includeHidden: true });
        assert.equal(traces.length, 2, archetype);
        if (archetype === 'camp_hazard') assert.equal(threat.clueBank[0].text, traces[0].clueText);
        const oldText = archetype === 'raider_ambush' ? '腐臭的尸群' : '摩托车辙';
        threat.cluesFound.push({ level: 1, text: oldText });
        threat.intelLevel = 1;
        for (const trace of traces) {
            applyThreatClueOp(state, { channel: 'field-trace', clueKey: trace.clueKey, text: trace.clueText });
        }
        assert.deepEqual(threat.cluesFound.map(c => c.text), [oldText, ...traces.map(t => t.clueText)], archetype);
        applyThreatClueOp(state, { channel: 'recon', text: oldText });
        assert.equal(threat.cluesFound.at(-1).text, threat.clueBank[3 % threat.clueBank.length].text, archetype);
    }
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
        // 主角与初始同伴同在营，覆盖普通溃防；零守军现为据点沦陷。
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm1_dmg', protagonist: { name: '林野' } },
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
    // R2-3 (f3266924)：纪元 1 非硬核模式溃防扣损 34（下限 15），100 -> 66；纪元 2 与硬核维持 -52
    assert.equal(dmgState.camp.lots['lot-1a'].durability, 66, '纪元1标准难度溃防必须真实扣损建筑耐久 34（100→66）');
    assert.equal(dmgState.threat.lastResolution?.damagedLots?.[0]?.loss, 34);
});

test('M1-5 immersive-segment-runner: multi-segment IGS event lifecycle, choice/settlement parsing, tag stripping, and reload retry preservation', async () => {
    const storage = createMemStorage();
    const openingBody = [
        '[igs-scene:旧砖窑药棚|夜晚|微雨]',
        '[igs-char:老陶|愤怒|这盒抗生素是我冒死从高速服务区背回来的！]',
        '[igs-char:许蘅|冷静|可伤员已经高烧三十九度了，再不给药明天就没命了。]',
        '[surv:event-choices|药箱前的争执|药箱争执|advance::按伤势优先分药::先救重伤员并给老陶补记功劳::我先救重伤员再补记功劳|settle::平分并封存暗格::各自留一半，由营长统一看管::两人各退一步，药箱封存暗格。::士气+1]',
    ].join('\n');

    // 阅读器展示文本必须剥离 [surv:event-choices] 与 [surv:clue] 标签，绝不裸露给玩家
    const displayOpening = stripThinkBlocksForReader(openingBody);
    assert.equal(displayOpening.includes('[surv:event-choices'), false);
    assert.ok(displayOpening.includes('这盒抗生素'));

    const parsed = parseSegmentOutcome(openingBody, { kind: 'camp-event', id: 'ev_1' });
    assert.equal(parsed.concluded, false);
    assert.equal(parsed.title, '药箱前的争执');
    assert.equal(parsed.badgeLabel, '药箱争执');
    assert.equal(parsed.choices.length, 2);

    let submitCount = 0;
    let holdSecondSegment = null;
    const outcomeBody = '经你果断拍板，两人总算平息下来。[surv:favor|许蘅|上升|公正救人][surv:morale|+3|稳住秩序][surv:clue|igs-event|老陶顺口提起高速口有尸群聚拢|老陶][surv:event-resolve|ev_1|药箱风波平息]';
    const settleLines = extractOutcomeSettlementLines(outcomeBody);
    assert.equal(settleLines.length, 3);
    assert.ok(settleLines.some((l) => l.kind === 'clue'));

    const makeRunner = () => createImmersiveSegmentRunner({
        storage,
        getScopeKey: () => 's1|main',
        submitSegment: async ({ segmentIndex }) => {
            submitCount += 1;
            if (segmentIndex === 1) {
                return { ok: true, body: openingBody, sessionId: 's1', branchId: 'main' };
            }
            if (submitCount === 2) {
                return new Promise((resolve) => { holdSecondSegment = resolve; });
            }
            return { ok: true, body: outcomeBody, sessionId: 's1', branchId: 'main' };
        },
        commitSegment: async ({ segmentIndex }) => ({
            ok: true,
            turnId: `turn_${17 + segmentIndex}`,
            ordinal: 17 + segmentIndex,
        }),
    });

    const runner = makeRunner();
    const s1 = await runner.start('camp-event', 'ev_1', {
        pregenerate: true,
        playerText: '查看药棚争执',
        meta: { day: 18, npcName: '老陶' },
    });
    assert.equal(s1.ok, true);
    assert.equal(s1.phase, 'segment-ready');
    assert.equal(runner.isProtagonistLocked(), false);
    assert.equal(s1.choices.length, 2);

    const opened = await runner.openSegment('ev_1');
    assert.equal(opened.ok, true);
    assert.equal(opened.phase, 'viewing');
    assert.equal(opened.ordinal, 18);
    assert.equal(runner.isProtagonistLocked(), true);

    // 发起自定义推进并在途中断，模拟刷新页面后重新加载状态机：自动转为 failed 且保留玩家自定义输入以便显式重试
    const pendingCustom = runner.submitCustomAction('ev_1', '把抗生素锁进砖窑暗格，由我当面配发两剂先救人');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(runner.getState('ev_1').phase, 'generating');
    assert.equal(runner.isProtagonistLocked(), true);

    const reloaded = makeRunner();
    assert.equal(reloaded.getState('ev_1').phase, 'failed');
    assert.ok(reloaded.getState('ev_1').retrySnapshot.action.text.includes('砖窑暗格'));
    assert.equal(reloaded.isProtagonistLocked(), true);

    const retried = await reloaded.retry('ev_1');
    assert.equal(retried.ok, true);
    assert.equal(retried.phase, 'segment-ready');
    assert.equal(retried.isConclusionSegment, true);

    const openedOutcome = await reloaded.openSegment('ev_1');
    assert.equal(openedOutcome.ok, true);
    assert.equal(openedOutcome.ordinal, 19);

    const done = reloaded.confirmResolution('ev_1');
    assert.equal(done.ok, true);
    assert.equal(reloaded.getState('ev_1').phase, 'resolved');
    assert.equal(reloaded.isProtagonistLocked(), false);

    // 释放挂起的旧 Promise 防止未决句柄残留
    if (holdSecondSegment) holdSecondSegment({ ok: false, code: 'aborted' });
    await pendingCustom;
});

test('M1-6 Oil vs Desk strict functional separation & parallax removal: Desk hides roamers and shows desk-mode events/threat stamp, Oil shows roamers/events, zero micro-parallax button', () => {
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
    assert.equal(threatHud, null);
    assert.ok(!oilHtml.includes('未知威胁迫近'), '未察觉前不显示预警');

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
    assert.ok(deskHtml.includes('data-camp-events-layer data-view-mode="desk"'), '布防图纸应以 desk 视图模式展示事件气泡层（3b45b5a1 双视角冷光脉冲气泡）');
    assert.ok(deskHtml.includes('药箱争执'), '布防图纸应展示事件气泡入口');
    assert.ok(!deskHtml.includes('igs-desk-threat-stamp'), '未察觉前图纸不盖印章');
    const t2 = makeTurn('t2', 't1', 2, [
        { v: 1, op: 'threat-plan', threatId: 'detected', archetype: 'acid_rain', title: '酸雨', maxIntel: 3 },
        { v: 1, op: 'threat-clue', channel: 'field-trace' },
    ]);
    const spotted = replayJournal([t1, t2], config, { sessionId: 'm1_sep' });
    const map = { camp: spotted.camp, config, survivors: spotted.survivors, clock: spotted.clock, threatHud: getThreatHudView(spotted) };
    assert.ok(renderRingMapHtml({ ...map, viewMode: 'desk' }).includes('igs-desk-threat-stamp'));
    assert.ok(renderRingMapHtml({ ...map, viewMode: 'oil' }).includes(map.threatHud.displayTitle));
});

