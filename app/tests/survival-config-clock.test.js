import test from 'node:test';
import assert from 'node:assert/strict';

import {
    SURVIVAL_CONFIG_VERSION,
    buildSampleSurvivalConfig,
    validateSurvivalConfig,
} from '../src/survival/config/schema.js';
import { loadSurvivalConfig } from '../src/survival/config/load.js';
import {
    MAX_BODY_TIME_ADVANCE,
    TIME_SLOTS,
    advanceClock,
    applyBodyTimeTags,
    applyClockOp,
    createInitialClock,
    parseBodyTimeTag,
} from '../src/survival/clock.js';
import {
    DAY_SETTLE_ORDER,
    formatDaySettleBrief,
    settleDay,
} from '../src/survival/day-settle.js';

function clone(v) {
    return JSON.parse(JSON.stringify(v));
}

test('survival_config schema: valid template passes and illegal matrix fails closed', () => {
    const valid = buildSampleSurvivalConfig();
    const okRes = validateSurvivalConfig(valid);
    assert.equal(okRes.ok, true, JSON.stringify(okRes.errors));
    assert.equal(okRes.value.version, SURVIVAL_CONFIG_VERSION);

    // 1. 未知高版本 fail-closed
    const highVer = clone(valid);
    highVer.version = 2;
    const highRes = validateSurvivalConfig(highVer);
    assert.equal(highRes.ok, false);
    assert.equal(highRes.reason, 'unsupported-config-version');

    // 2. 顶层未知字段拒收
    const extraTop = { ...clone(valid), secretHack: true };
    const extraTopRes = validateSurvivalConfig(extraTop);
    assert.equal(extraTopRes.ok, false);
    assert.ok(extraTopRes.errors.some((e) => e.code === 'unknown-field' && e.path === 'secretHack'));

    // 3. 嵌套未知字段拒收（建筑、地块、目的地、时间线、立绘套件）
    const extraNested = clone(valid);
    extraNested.buildings[0].levels[0].bonusHack = 99;
    extraNested.lots[0].mystery = 'x';
    extraNested.destinations[0].dropCheat = true;
    extraNested.spriteKit.extraKey = 'no';
    const extraNestedRes = validateSurvivalConfig(extraNested);
    assert.equal(extraNestedRes.ok, false);
    assert.ok(extraNestedRes.errors.some((e) => e.path === 'buildings[0].levels[0].bonusHack' && e.code === 'unknown-field'));
    assert.ok(extraNestedRes.errors.some((e) => e.path === 'lots[0].mystery' && e.code === 'unknown-field'));
    assert.ok(extraNestedRes.errors.some((e) => e.path === 'destinations[0].dropCheat' && e.code === 'unknown-field'));
    assert.ok(extraNestedRes.errors.some((e) => e.path === 'spriteKit.extraKey' && e.code === 'unknown-field'));

    // 4. 枚举越界（building.category / destination.danger / timeline.kind / spriteKit.fallbackMode）
    const badEnums = clone(valid);
    badEnums.buildings[0].category = 'spaceship';
    badEnums.destinations[0].danger = 'apocalyptic';
    badEnums.timeline[0].kind = 'magic';
    badEnums.spriteKit.fallbackMode = 'live2d';
    const badEnumRes = validateSurvivalConfig(badEnums);
    assert.equal(badEnumRes.ok, false);
    assert.equal(badEnumRes.errors.filter((e) => e.code === 'invalid-enum').length, 4);

    // 5. 跨表引用悬空（未知资源、未知初始建筑、等级不连续、重复 ID）
    const badRefs = clone(valid);
    badRefs.buildings[1].levels[0].cost = { unobtanium: 5 };
    badRefs.lots[1].initialBuilding = { buildingId: 'nonexistent', level: 1 };
    badRefs.buildings[0].levels[1].level = 5;
    badRefs.resources.push({ id: 'food', name: '重复口粮' });
    const badRefsRes = validateSurvivalConfig(badRefs);
    assert.equal(badRefsRes.ok, false);
    assert.ok(badRefsRes.errors.some((e) => e.code === 'unknown-resource'));
    assert.ok(badRefsRes.errors.some((e) => e.code === 'unknown-building'));
    assert.ok(badRefsRes.errors.some((e) => e.code === 'non-sequential-level'));
    assert.ok(badRefsRes.errors.some((e) => e.code === 'duplicate-id'));

    // 6. allowNegative=false 却设置负 min
    const badNeg = clone(valid);
    badNeg.resources[0].allowNegative = false;
    badNeg.resources[0].min = -5;
    const badNegRes = validateSurvivalConfig(badNeg);
    assert.equal(badNegRes.ok, false);
    assert.ok(badNegRes.errors.some((e) => e.code === 'out-of-range' || e.code === 'negative-disallowed'));
});

test('loadSurvivalConfig: loads from card data.extensions.survival_config and disables survival on missing/invalid config', () => {
    const valid = buildSampleSurvivalConfig();

    // 1. 合法卡片对象
    const okCard = loadSurvivalConfig({ data: { extensions: { survival_config: valid } } });
    assert.equal(okCard.ok, true);
    assert.equal(okCard.enabled, true);
    assert.equal(okCard.config.version, 1);

    // 2. SillyTavern 上下文中的 JSON 字符串
    const okCtx = loadSurvivalConfig({
        characterId: 0,
        characters: [{ data: { extensions: { survival_config: JSON.stringify(valid) } } }],
    });
    assert.equal(okCtx.ok, true);
    assert.equal(okCtx.enabled, true);

    // 3. 缺失配置 -> 整卡停用
    const missing = loadSurvivalConfig({ data: { extensions: {} } });
    assert.equal(missing.ok, false);
    assert.equal(missing.enabled, false);
    assert.equal(missing.reason, 'survival-config-missing');

    // 4. 损坏 JSON -> 停用
    const brokenJson = loadSurvivalConfig({ data: { extensions: { survival_config: '{bad-json' } } });
    assert.equal(brokenJson.ok, false);
    assert.equal(brokenJson.enabled, false);
    assert.equal(brokenJson.reason, 'survival-config-parse-error');

    // 5. 高版本/非法配置 -> 停用并带结构化诊断
    const invalidCfg = { ...clone(valid), version: 9 };
    const failed = loadSurvivalConfig({ data: { extensions: { survival_config: invalidCfg } } });
    assert.equal(failed.ok, false);
    assert.equal(failed.enabled, false);
    assert.equal(failed.reason, 'unsupported-config-version');
    assert.ok(failed.errors.length > 0);
});

test('clock & [surv:time] tags: forward-only, max +2 per turn clamp, backward rejection, and day-cross tracking', () => {
    assert.deepEqual(TIME_SLOTS, ['清晨', '白天', '黄昏', '夜晚']);
    const c0 = createInitialClock(1, 2); // 第 1 天 黄昏
    assert.equal(c0.slotName, '黄昏');

    // clock op 前进 3 段 -> 第 2 天 白天，跨过第 1 天
    const opStep = applyClockOp(c0, { v: 1, op: 'clock', advance: 3, reason: '休整过夜' });
    assert.equal(opStep.ok, true);
    assert.equal(opStep.clock.day, 2);
    assert.equal(opStep.clock.slot, 1);
    assert.equal(opStep.clock.slotName, '白天');
    assert.deepEqual(opStep.crossedDays, [1]);

    // 禁止倒退或 0
    assert.equal(advanceClock(c0, -1).ok, false);
    assert.equal(advanceClock(c0, -1).reason, 'clock-backward-forbidden');
    assert.equal(advanceClock(c0, 0).ok, false);
    assert.equal(applyClockOp(c0, { v: 1, op: 'clock', advance: 5 }).ok, false);

    // [surv:time] 标签：单条超上限截断为 2，负数/0/倒退拒收
    const clampedTag = parseBodyTimeTag({ raw: '[surv:time|+5段|长途跋涉]', parts: ['+5段', '长途跋涉'] });
    assert.equal(clampedTag.ok, true);
    assert.equal(clampedTag.delta, MAX_BODY_TIME_ADVANCE);
    assert.equal(clampedTag.clamped, true);

    const backTag = parseBodyTimeTag({ raw: '[surv:time|-2段|时光倒流]', parts: ['-2段', '时光倒流'] });
    assert.equal(backTag.ok, false);
    assert.equal(backTag.reason, 'time-tag-backward-forbidden');

    const zeroTag = parseBodyTimeTag({ raw: '[surv:time|+0段|原地]', parts: ['+0段', '原地'] });
    assert.equal(zeroTag.ok, false);

    // 单回合多条 [surv:time] 合计也封顶 2 段，禁止刷多条绕过
    const batch = applyBodyTimeTags(createInitialClock(1, 3), [
        { kind: 'time', raw: '[surv:time|+1段|巡逻]', parts: ['+1段', '巡逻'] },
        { kind: 'time', raw: '[surv:time|-1段|倒退]', parts: ['-1段', '倒退'] },
        { kind: 'time', raw: '[surv:time|+3段|再逛]', parts: ['+3段', '再逛'] },
        { kind: 'time', raw: '[surv:time|+1段|超出]', parts: ['+1段', '超出'] },
    ]);
    assert.equal(batch.ok, true);
    assert.equal(batch.advanced, 2);
    assert.equal(batch.clock.day, 2);
    assert.equal(batch.clock.slot, 1);
    assert.deepEqual(batch.crossedDays, [1]);
    assert.ok(batch.diagnostics.some((d) => d.code === 'time-tag-backward-forbidden'));
    assert.ok(batch.diagnostics.some((d) => d.code === 'time-tag-clamped'));
    assert.ok(batch.diagnostics.some((d) => d.code === 'time-tag-turn-cap-reached'));
});

test('day-settle: enforces exact 7-stage order, writes due timeline nodes to brief, and is deterministic across seeds with worst-group reporting', () => {
    const cfg = validateSurvivalConfig(buildSampleSurvivalConfig()).value;

    // 1. 验证固定结算顺序（工期 -> 产出 -> 消耗 -> 伤病 -> 士气 -> 时间线节点 -> 随机事件）
    const orderObserved = [];
    const baseState = {
        startConfig: { difficulty: 'standard' },
        camp: {
            morale: 60,
            memberCount: 2,
            resources: { food: 10, water: 10, wood: 20, scrap: 10, meds: 3, power: 0 },
            lots: {
                'lot-1a': {
                    building: null,
                    // 差 1 天竣工的集水井：应当先在 build 阶段竣工，紧接着在 produce 阶段立刻产出 6 净水！
                    project: { status: 'building', buildingId: 'well', targetLevel: 1, buildDays: 2, progress: 1, workers: ['w1'], requiredWorkers: 1 },
                },
            },
        },
        survivors: { byId: { w1: { id: 'w1', status: 'member', injury: 0 } } },
        timelineTriggered: [],
        pendingBriefLines: [],
    };

    const resOrder = settleDay(baseState, cfg, {
        sessionId: 'sess-order',
        settledDay: 3,
        nextDay: 4, // 第 4 天触发 tl-acid-rain 时间线节点
    });
    assert.equal(resOrder.ok, true);
    assert.deepEqual(resOrder.report.stagesExecuted, DAY_SETTLE_ORDER);

    // 验证 build 先竣工 -> produce 立刻产出 6 水 -> timeline 命中第 4 天酸雨节点并写入 brief
    assert.equal(resOrder.report.build.completed.length, 1);
    assert.equal(resOrder.report.build.completed[0].buildingId, 'well');
    assert.equal(resOrder.report.produce.produced.water, 6);
    assert.equal(resOrder.report.timeline.dueNodes.length, 1);
    assert.equal(resOrder.report.timeline.dueNodes[0].id, 'tl-acid-rain');
    const brief = formatDaySettleBrief([resOrder.report]);
    assert.ok(brief.includes('集水井'), `brief should mention completed building: ${brief}`);
    assert.ok(brief.includes('酸雨前兆') || brief.includes('酸雨'), `brief should include due timeline node: ${brief}`);

    // 用自定义回调记录实际调用次序，进一步强断言
    settleDay(baseState, cfg, {
        sessionId: 'sess-cb',
        settledDay: 1,
        nextDay: 2,
        callbacks: {
            build: () => { orderObserved.push('build'); return { completed: [], delayed: [] }; },
            produce: () => { orderObserved.push('produce'); return { produced: {} }; },
            consume: () => { orderObserved.push('consume'); return { consumed: {}, shortages: [] }; },
            injury: () => { orderObserved.push('injury'); return { healed: [], worsened: [] }; },
            morale: () => { orderObserved.push('morale'); return { before: 60, after: 60, delta: 0, triggeredEvents: [] }; },
            timeline: () => { orderObserved.push('timeline'); return { dueNodes: [] }; },
            randomEvents: () => { orderObserved.push('random-events'); return { triggered: null }; },
        },
    });
    assert.deepEqual(orderObserved, DAY_SETTLE_ORDER);

    // 2. 同种子 100% 确定性；多种子分组模拟并报告最差分组（计划第 10 节要求）
    const seeds = ['seed-a', 'seed-b', 'seed-c', 'seed-d', 'seed-e', 'seed-f'];
    for (const seed of seeds) {
        const run1 = settleDay(baseState, cfg, { sessionId: seed, settledDay: 3, nextDay: 4 });
        const run2 = settleDay(baseState, cfg, { sessionId: seed, settledDay: 3, nextDay: 4 });
        assert.deepEqual(run1.state, run2.state, `seed ${seed} must be 100% deterministic`);
        assert.deepEqual(run1.report, run2.report);
    }

    const groupResults = [];
    for (const diffId of ['standard', 'hard']) {
        let worstMorale = Infinity;
        let worstWater = Infinity;
        for (const seed of seeds) {
            let st = {
                startConfig: { difficulty: diffId },
                camp: {
                    morale: cfg.difficulty[diffId].startingMorale,
                    memberCount: 2,
                    resources: { food: 24, water: 24, wood: 20, scrap: 10, meds: 4, power: 0 },
                    lots: { 'lot-core': { building: { buildingId: 'core-fire', level: 1 }, project: null } },
                },
                survivors: { byId: { m1: { id: 'm1', status: 'member', injury: 0 }, m2: { id: 'm2', status: 'member', injury: 0 } } },
                timelineTriggered: [],
                pendingBriefLines: [],
            };
            for (let day = 1; day <= 7; day += 1) {
                st = settleDay(st, cfg, { sessionId: seed, settledDay: day, nextDay: day + 1, difficultyId: diffId }).state;
            }
            worstMorale = Math.min(worstMorale, st.camp.morale);
            worstWater = Math.min(worstWater, st.camp.resources.water);
        }
        groupResults.push({ diffId, worstMorale, worstWater });
    }
    const stdWorst = groupResults.find((g) => g.diffId === 'standard');
    const hardWorst = groupResults.find((g) => g.diffId === 'hard');
    assert.ok(hardWorst.worstMorale <= stdWorst.worstMorale, 'hard difficulty worst-group morale should not exceed standard');
    assert.ok(hardWorst.worstWater <= stdWorst.worstWater, 'hard difficulty worst-group water should not exceed standard');
});

test('survival_config schema v2 extensions: optional schemaVersion/eras/megaprojects pass through while keeping v1 compatibility and fail-closed checks', () => {
    const v1 = buildSampleSurvivalConfig();
    const v1Res = validateSurvivalConfig(v1);
    assert.equal(v1Res.ok, true, JSON.stringify(v1Res.errors));
    assert.equal(v1Res.value.schemaVersion, 1, '未传 schemaVersion 时默认兼容为 1');
    assert.equal(v1Res.value.eras, undefined);
    assert.equal(v1Res.value.megaprojects, undefined);

    // 2.0 角色卡配置：携带 schemaVersion: 2 + eras + megaprojects 校验通过并完整透传
    const v2 = {
        ...clone(v1),
        schemaVersion: 2,
        eras: [
            { id: 'era_1', name: '纪元 I · 余烬求生', blueprintSlots: 3 },
            { id: 'era_2', name: '纪元 II · 工业重启', blueprintSlots: 8 },
        ],
        megaprojects: [
            { id: 'mega_radio_tower', name: '跨省复兴电台塔', stages: 4 },
            { id: 'mega_geothermal_dome', name: '深井地热穹顶城邦', stages: 4 },
        ],
    };
    const v2Res = validateSurvivalConfig(v2);
    assert.equal(v2Res.ok, true, JSON.stringify(v2Res.errors));
    assert.equal(v2Res.value.schemaVersion, 2);
    assert.equal(v2Res.value.eras.length, 2);
    assert.equal(v2Res.value.eras[0].id, 'era_1');
    assert.equal(v2Res.value.eras[1].blueprintSlots, 8);
    assert.equal(v2Res.value.megaprojects.length, 2);
    assert.equal(v2Res.value.megaprojects[0].name, '跨省复兴电台塔');
    assert.equal(v2Res.value.megaprojects[1].stages, 4);

    // 非法 schemaVersion（越界/非整数）fail-closed 拒收
    const badSchemaVer99 = { ...clone(v1), schemaVersion: 99 };
    const bad99Res = validateSurvivalConfig(badSchemaVer99);
    assert.equal(bad99Res.ok, false);
    assert.ok(bad99Res.errors.some((e) => e.path === 'schemaVersion' && e.code === 'out-of-range'));

    const badSchemaFloat = { ...clone(v1), schemaVersion: 1.5 };
    const badFloatRes = validateSurvivalConfig(badSchemaFloat);
    assert.equal(badFloatRes.ok, false);
    assert.ok(badFloatRes.errors.some((e) => e.path === 'schemaVersion' && e.code === 'expected-integer'));

    // 非法 eras / megaprojects 与未知顶层键仍 fail-closed 拒收
    const badExt = {
        ...clone(v1),
        schemaVersion: 2,
        eras: [{ id: 'era_1', name: '' }, { id: 'era_1', name: '重复纪元' }],
        megaprojects: [{ id: '', name: '缺ID奇迹' }],
        unknownTopKey: 123,
    };
    const badExtRes = validateSurvivalConfig(badExt);
    assert.equal(badExtRes.ok, false);
    assert.ok(badExtRes.errors.some((e) => e.path === 'eras[0].name' && e.code === 'required-text'));
    assert.ok(badExtRes.errors.some((e) => e.path === 'eras[1].id' && e.code === 'duplicate-id'));
    assert.ok(badExtRes.errors.some((e) => e.path === 'megaprojects[0].id' && e.code === 'required-text'));
    assert.ok(badExtRes.errors.some((e) => e.path === 'unknownTopKey' && e.code === 'unknown-field'));
});
