import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock, parseTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import {
    abilityEfficiencyMultiplier,
    applyBodyResourceTags,
    applyBuildCancel,
    applyBuildStart,
    applyBuildUpgrade,
    applyCampAssign,
    applyCampUnassign,
    createInitialCampState,
    settleCampDay,
} from '../src/survival/camp-engine.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeTurn(ordinal, turnId, parentTurnId, ops, body = '风平浪静。') {
    const block = ops && ops.length ? formatTurnBlock({ ops, batchId: `b_${turnId}` }).block : '';
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: block ? `行动\n${block}` : '行动',
        body,
    };
}

test('camp-engine: ring unlock via wall, build/upgrade/cancel flow, insufficient funds rejection', () => {
    const cfg = getConfig();
    const camp = createInitialCampState(cfg, { scenarioId: 'shelter', difficultyId: 'standard' });
    let state = { camp, survivors: { byId: { w1: { id: 'w1', status: 'member', injury: 0 } } }, timelineTriggered: [], pendingBriefLines: [] };

    // 1. 初始第 2 环未解锁，在 lot-2a 建造被拒（lot-locked）
    assert.equal(camp.unlockedRing, 1);
    assert.equal(camp.lots['lot-2a'].unlocked, false);
    const lockedRes = applyBuildStart(camp, cfg, { v: 1, op: 'build-start', lotId: 'lot-2a', buildingId: 'tent' }, { state });
    assert.equal(lockedRes.ok, false);
    assert.equal(lockedRes.reason, 'lot-locked');

    // 2. 在内环 lot-1a 建造围墙 Lv.1（消耗 wood:12, scrap:10，工期 2 天）
    const woodBefore = camp.resources.wood;
    const scrapBefore = camp.resources.scrap;
    const startWall = applyBuildStart(camp, cfg, { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'wall' }, { state });
    assert.equal(startWall.ok, true);
    assert.equal(camp.resources.wood, woodBefore - 12);
    assert.equal(camp.resources.scrap, scrapBefore - 10);
    assert.equal(camp.lots['lot-1a'].project.buildDays, 2);

    // 尚未动工（progress=0）取消：100% 退还费用
    const cancelFull = applyBuildCancel(camp, cfg, { v: 1, op: 'build-cancel', lotId: 'lot-1a' });
    assert.equal(cancelFull.ok, true);
    assert.equal(cancelFull.refundRate, 1);
    assert.equal(camp.resources.wood, woodBefore);
    assert.equal(camp.resources.scrap, scrapBefore);

    // 重新开建围墙并派工人 w1 施工 2 天；一级仍锁定外环。
    assert.equal(applyBuildStart(camp, cfg, { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'wall' }, { state }).ok, true);
    assert.equal(applyCampAssign(camp, cfg, { v: 1, op: 'assign', survivorId: 'w1', post: 'build:lot-1a' }).ok, true);

    state = settleCampDay(state, cfg, { sessionId: 's-wall', settledDay: 1, nextDay: 2 }).state;
    assert.equal(state.camp.lots['lot-1a'].building, null, 'after 1 day progress=1 < 2');
    assert.equal(state.camp.lots['lot-1a'].project.progress, 1);

    state = settleCampDay(state, cfg, { sessionId: 's-wall', settledDay: 2, nextDay: 3 }).state;
    assert.equal(state.camp.lots['lot-1a'].building?.buildingId, 'wall');
    assert.equal(state.camp.lots['lot-1a'].building?.level, 1);
    assert.equal(state.camp.wallLevel, 1);
    assert.equal(state.camp.unlockedRing, 1, 'wall Lv.1 must not unlock ring 2');
    assert.equal(state.camp.lots['lot-2a'].unlocked, false);

    // 3. 余额不足拒收（清空木材后尝试建造/升级，余额绝不被扣成负）
    state.camp.resources.wood = 2;
    const noWood = applyBuildStart(state.camp, cfg, { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' }, { state });
    assert.equal(noWood.ok, false);
    assert.equal(noWood.reason, 'insufficient-resources');
    assert.equal(state.camp.resources.wood, 2);

    const noUpgrade = applyBuildUpgrade(state.camp, cfg, { v: 1, op: 'build-upgrade', lotId: 'lot-1a', buildingId: 'wall', level: 2 }, { state });
    assert.equal(noUpgrade.ok, false);
    assert.equal(noUpgrade.reason, 'insufficient-resources');

    // 4. 动工后（progress > 0）取消只退 50%
    state.camp.resources.wood = 50;
    state.camp.resources.scrap = 50;
    const upgrade = { v: 1, op: 'build-upgrade', lotId: 'lot-1a', buildingId: 'wall', level: 2 };
    assert.equal(applyBuildUpgrade(state.camp, cfg, upgrade, { state }).ok, true);
    assert.equal(applyCampAssign(state.camp, cfg, { v: 1, op: 'assign', survivorId: 'w1', post: 'build:lot-1a' }).ok, true);
    state = settleCampDay(state, cfg, { sessionId: 's-wall', settledDay: 3, nextDay: 4 }).state;
    assert.equal(state.camp.lots['lot-1a'].project.progress, 1);
    const woodBeforeHalf = state.camp.resources.wood;
    const cancelHalf = applyBuildCancel(state.camp, cfg, { v: 1, op: 'build-cancel', lotId: 'lot-1a' });
    assert.equal(cancelHalf.ok, true);
    assert.equal(cancelHalf.refundRate, 0.5);
    assert.equal(state.camp.resources.wood, woodBeforeHalf + 10); // cost.wood=20 -> 50% = 10

    // 升到二级才开第二环，并且可以真正开工。
    assert.equal(applyBuildUpgrade(state.camp, cfg, upgrade, { state }).ok, true);
    assert.equal(applyCampAssign(state.camp, cfg, { survivorId: 'w1', post: 'build:lot-1a' }).ok, true);
    for (let day = 4; day <= 7; day++) {
        state = settleCampDay(state, cfg, { sessionId: 's-wall', settledDay: day, nextDay: day + 1 }).state;
    }
    assert.equal(state.camp.unlockedRing, 2);
    assert.equal(state.camp.lots['lot-2a'].unlocked, true);
    const buildOuter = applyBuildStart(state.camp, cfg, { v: 1, op: 'build-start', lotId: 'lot-2a', buildingId: 'tent' }, { state });
    assert.equal(buildOuter.ok, true);
});

test('camp-engine: worker shortage delays build without resetting progress, and 6-ability score scales post efficiency', () => {
    const cfg = getConfig();
    const camp = createInitialCampState(cfg, { scenarioId: 'shelter', difficultyId: 'standard' });
    assert.equal(applyBuildStart(camp, cfg, { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' }, { state: { camp } }).ok, true);
    assert.equal(applyCampAssign(camp, cfg, { v: 1, op: 'assign', survivorId: 'w1', post: 'build:lot-1a' }).ok, true);

    let state = {
        camp,
        survivors: { byId: { w1: { id: 'w1', status: 'member', abilities: { str: 10, con: 10 } } } },
        timelineTriggered: [],
        pendingBriefLines: [],
    };

    // 第 1 天有工人：progress 0 -> 1
    state = settleCampDay(state, cfg, { sessionId: 's-delay', settledDay: 1, nextDay: 2 }).state;
    assert.equal(state.camp.lots['lot-1a'].project.progress, 1);

    // 撤走工人过 2 天：工期顺延但进度不清零（依然为 1）
    assert.equal(applyCampUnassign(state.camp, cfg, { v: 1, op: 'unassign', survivorId: 'w1' }).ok, true);
    const rDelay1 = settleCampDay(state, cfg, { sessionId: 's-delay', settledDay: 2, nextDay: 3 });
    state = rDelay1.state;
    assert.equal(rDelay1.report.build.delayed.length, 1);
    assert.equal(state.camp.lots['lot-1a'].project.progress, 1, 'progress must NOT reset when delayed');
    assert.equal(state.camp.lots['lot-1a'].project.delayedDays, 1);

    const rDelay2 = settleCampDay(state, cfg, { sessionId: 's-delay', settledDay: 3, nextDay: 4 });
    state = rDelay2.state;
    assert.equal(state.camp.lots['lot-1a'].project.progress, 1);
    assert.equal(state.camp.lots['lot-1a'].project.delayedDays, 2);

    // 派回工人次日即竣工
    assert.equal(applyCampAssign(state.camp, cfg, { v: 1, op: 'assign', survivorId: 'w1', post: 'build:lot-1a' }).ok, true);
    state = settleCampDay(state, cfg, { sessionId: 's-delay', settledDay: 4, nextDay: 5 }).state;
    assert.equal(state.camp.lots['lot-1a'].building?.buildingId, 'well');

    // 岗位效率 = 基础 × 六维倍率（集水井关联 con；2 槽位）
    assert.equal(abilityEfficiencyMultiplier(10), 1);
    assert.equal(abilityEfficiencyMultiplier(16), 1.3);
    assert.equal(abilityEfficiencyMultiplier(6), 0.8);

    // 无人上岗 -> 效率 0，净水产出为 0
    const resUnmanned = settleCampDay(state, cfg, { sessionId: 's-eff-0', settledDay: 5, nextDay: 6 });
    assert.equal(resUnmanned.report.produce.produced.water || 0, 0);

    // 对比低属性（con=6）vs 高属性（con=16）上岗产出
    const stateLow = structuredClone(state);
    stateLow.survivors.byId.wLow = { id: 'wLow', status: 'member', abilities: { con: 6 } };
    assert.equal(applyCampAssign(stateLow.camp, cfg, { v: 1, op: 'assign', survivorId: 'wLow', post: 'lot-1a' }, { survivors: stateLow.survivors }).ok, true);
    const outLow = settleCampDay(stateLow, cfg, { sessionId: 's-eff', settledDay: 5, nextDay: 6 }).report.produce.produced.water;

    const stateHigh = structuredClone(state);
    stateHigh.survivors.byId.wHigh = { id: 'wHigh', status: 'member', abilities: { con: 16 } };
    assert.equal(applyCampAssign(stateHigh.camp, cfg, { v: 1, op: 'assign', survivorId: 'wHigh', post: 'lot-1a' }, { survivors: stateHigh.survivors }).ok, true);
    const outHigh = settleCampDay(stateHigh, cfg, { sessionId: 's-eff', settledDay: 5, nextDay: 6 }).report.produce.produced.water;

    assert.ok(outHigh > outLow && outLow > 0, `expected high con (${outHigh}) > low con (${outLow}) > 0`);
    assert.equal(outLow, 2.4);  // 6 * (0.8 / 2)
    assert.equal(outHigh, 3.9); // 6 * (1.3 / 2)
});

test('camp-engine: negative whitelist floor, [surv:res] per-turn cap, and deterministic morale threshold events', () => {
    const cfg = getConfig();
    const camp = createInitialCampState(cfg, { scenarioId: 'shelter', difficultyId: 'standard' });

    // 1. [surv:res] 每回合每种资源上限截断 + 负值白名单（food 不能低于 0，power 允许跌到 -10）
    camp.resources.food = 5;
    camp.resources.power = 0;
    const tagRes = applyBodyResourceTags(camp, cfg, [
        { kind: 'res', raw: '[surv:res|口粮|+99|搜刮]', parts: ['口粮', '+99', '搜刮'] }, // food 上限 15 -> 截断 +15
        { kind: 'res', raw: '[surv:res|food|+5|再加]', parts: ['food', '+5', '再加'] },    // 同回合已达上限 -> 0
        { kind: 'res', raw: '[surv:res|power|-8|过载]', parts: ['power', '-8', '过载'] }, // 白名单允许负值 -> -8
        { kind: 'res', raw: '[surv:res|water|-100|泄漏]', parts: ['water', '-100', '泄漏'] }, // water 上限 15 -> 截断 -15，不低于 0
    ]);
    assert.equal(camp.resources.food, 20);  // 5 + 15
    assert.equal(camp.resources.power, -8); // 0 - 8（在 allowNegative 白名单内）
    assert.equal(camp.resources.water, 9);  // 24 - 15
    assert.ok(tagRes.diagnostics.some((d) => d.code === 'res-tag-clamped' && d.resource === 'food'));
    assert.ok(tagRes.diagnostics.some((d) => d.code === 'res-tag-turn-cap-reached' && d.resource === 'food'));

    // 2. 非白名单资源消耗至 0 停住并报短缺；士气跌破阈值触发确定性事件
    const lowState = {
        startConfig: { difficulty: 'hard' },
        camp: {
            ...createInitialCampState(cfg, { scenarioId: 'shelter', difficultyId: 'hard' }),
            morale: 25,
            resources: { food: 1, water: 1, wood: 10, scrap: 10, meds: 0, power: 0 },
        },
        survivors: { byId: { m1: { id: 'm1', status: 'member', injury: 0 }, m2: { id: 'm2', status: 'member', injury: 0 } } },
        timelineTriggered: [],
        pendingBriefLines: [],
    };
    const r1 = settleCampDay(lowState, cfg, { sessionId: 'morale-seed', settledDay: 1, nextDay: 2, difficultyId: 'hard' });
    const r2 = settleCampDay(lowState, cfg, { sessionId: 'morale-seed', settledDay: 1, nextDay: 2, difficultyId: 'hard' });
    assert.equal(r1.state.camp.resources.food, 0, 'non-whitelisted resource must clamp at 0');
    assert.equal(r1.state.camp.resources.water, 0);
    assert.ok(r1.report.consume.shortages.length >= 2);
    assert.ok(r1.report.morale.triggeredEvents.length >= 1, 'low morale must trigger threshold event');
    assert.equal(r1.report.morale.triggeredEvents[0].id, 'morale-strike');
    assert.deepEqual(r1.state, r2.state, 'morale event settlement must be deterministic');
});

test('replayJournal & replayWithPendingDrafts: end-to-end camp replay, instant pending preview, brief output, and branch rollback', () => {
    const cfg = getConfig();
    const t1 = makeTurn(1, 't-1', null, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'run-1' },
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1a' },
    ], '我们在旧火塘旁扎营，准备搭起第一顶帐篷。[surv:res|木材|+5|拆下旧木板]');

    const t2BranchA = makeTurn(2, 't-2a', 't-1', [
        { v: 1, op: 'clock', advance: 4, reason: '推进一整天竣工' },
    ], '一夜过去，帆布帐篷顺利立起。');

    const t2BranchB = makeTurn(2, 't-2b', 't-1', [
        { v: 1, op: 'build-cancel', lotId: 'lot-1a' },
    ], '我们改变主意，先拆回材料留作他用。');

    // 分支 A：第 2 回合推进 4 段跨日，帐篷竣工，床位增加（2+2=4），输出非空 brief
    const stateA = replayJournal([t1, t2BranchA], cfg, { sessionId: 'sess-camp' });
    assert.equal(stateA.started, true);
    assert.equal(stateA.clock.day, 2);
    assert.equal(stateA.camp.lots['lot-1a'].building?.buildingId, 'tent');
    assert.equal(stateA.camp.beds, 4);
    assert.ok(stateA.brief.includes('第 2 天'));
    assert.ok(stateA.brief.includes('帆布帐篷'));

    // 分支回退至分支 B（与分支 A 分叉于 t-1）：营地状态完整回到分叉点并走取消分支
    const stateB = replayJournal([t1, t2BranchB], cfg, { sessionId: 'sess-camp' });
    assert.equal(stateB.clock.day, 1);
    assert.equal(stateB.camp.lots['lot-1a'].building, null);
    assert.equal(stateB.camp.lots['lot-1a'].project, null);
    assert.equal(stateB.camp.beds, 2);

    // 建设页纯程序即时演算预览（replayWithPendingDrafts）：不改 authoritative，preview 立即扣费开工
    const pendingPreview = replayWithPendingDrafts([t1, t2BranchA], [
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' },
    ], cfg, { sessionId: 'sess-camp' });
    assert.equal(pendingPreview.authoritative.camp.lots['lot-1b'].project, null, 'authoritative must remain unchanged');
    assert.equal(pendingPreview.preview.camp.lots['lot-1b'].project?.buildingId, 'well', 'preview must apply build immediately');
    assert.equal(pendingPreview.pendingAccepted.length, 1);
    assert.equal(pendingPreview.pendingRejected.length, 0);
});

test('bootstrapSurvivalIGS: replayCampWithDrafts overlays local drafts and turnComposer embeds auto camp brief', async () => {
    const cfg = getConfig();
    const t1 = makeTurn(1, 't-1', null, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'run-boot' },
    ], '抵达旧营地。');
    const turns = [t1];
    let revision = 1;
    let submittedInput = '';
    const listeners = new Set();

    const fakeAcu = {
        zeroLayer: {
            async getSnapshot(query) {
                if (!query || query.version !== 1) return { ok: false, error: { code: 'unsupported-version' } };
                const head = turns[turns.length - 1];
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-boot',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision,
                        headTurnId: head.turnId,
                        currentBody: head.body,
                        status: 'published',
                        snapshotToken: `tok-${revision}`,
                    },
                };
            },
            async readHistory() {
                return {
                    ok: true,
                    value: {
                        items: turns.map((t) => ({ ...t })),
                        hasMore: false,
                        nextCursor: null,
                    },
                };
            },
            subscribe(fn) {
                listeners.add(fn);
                return () => listeners.delete(fn);
            },
        },
        async submitZeroLayerInput(input) {
            submittedInput = String(input || '');
            revision += 1;
            turns.push({
                turnId: `t-${revision}`,
                parentTurnId: turns[turns.length - 1].turnId,
                ordinal: turns.length + 1,
                input: submittedInput,
                body: '探索小队带回了不少线索。',
            });
            for (const fn of listeners) fn({ kind: 'published' });
            return { ok: true };
        },
    };

    const fakeGlobal = {
        AutoCardUpdaterAPI: fakeAcu,
        setTimeout,
        clearTimeout,
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
    };

    const api = bootstrapSurvivalIGS({
        global: fakeGlobal,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
    });
    try {
        await api.logicalSource.read({ force: true });
        const scope = { sessionId: 'sess-boot', branchId: 'main', headTurnId: 't-1' };
        const addRes = await api.draftsStore.enqueueOp(scope, {
            v: 1,
            op: 'build-start',
            lotId: 'lot-1a',
            buildingId: 'tent',
        });
        assert.equal(addRes.ok, true);

        const campView = await api.replayCampWithDrafts();
        assert.equal(campView.ok, true);
        assert.equal(campView.authoritative.camp.lots['lot-1a'].project, null);
        assert.equal(campView.preview.camp.lots['lot-1a'].project?.buildingId, 'tent');
        assert.equal(campView.pendingOps.length, 1);

        const submitRes = await api.turnComposer.submitTurn({ playerText: '派人去旧加油站搜寻物资。' });
        assert.equal(submitRes.ok, true);
        const parsed = parseTurnBlock(submittedInput);
        assert.equal(parsed.ok, true);
        assert.equal(parsed.hasBlock, true);
        assert.equal(parsed.ops.length, 1);
        assert.equal(parsed.ops[0].op, 'build-start');
        assert.ok(parsed.brief.includes('第 1 天'), 'auto brief should include clock day');
        assert.ok(parsed.brief.includes('在建：帆布帐篷'), 'auto brief should include pending build preview');
        assert.ok(parsed.brief.length <= 600);
    } finally {
        await api.shutdown();
    }
});
