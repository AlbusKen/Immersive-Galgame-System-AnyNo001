import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { loadSurvivalConfig } from '../src/survival/config/load.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import {
    CAMP_EDICTS,
    listPendingRaids,
} from '../src/survival/edict-raid-engine.js';
import {
    DEFAULT_CONFIG_PATH,
    DEFAULT_SEEDS,
    formatBalanceReport,
    runBalanceSimulation,
} from '../scripts/simulate-balance-30d.mjs';

function loadRealCardConfig() {
    const raw = JSON.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, 'utf8'));
    const loaded = loadSurvivalConfig({ data: { extensions: { survival_config: raw } } });
    assert.equal(loaded.ok, true, `survival_config 应合法: ${JSON.stringify(loaded.errors)}`);
    return loaded.config;
}

function makeTurn(turnId, parentTurnId, ops, body = '') {
    const block = formatTurnBlock({ batchId: `b_${turnId}`, ops });
    assert.equal(block.ok, true, `turn block 构建失败: ${JSON.stringify(block)}`);
    return { turnId, parentTurnId, input: block.block, body };
}

test('s19 edicts: overtime boosts efficiency & buildPower at daily morale cost; rest_ration restores morale at efficiency cost', () => {
    const cfg = loadRealCardConfig();

    const baseTurns = [
        makeTurn('t1', null, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ed-1' },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        ]),
    ];
    const baseState = replayJournal(baseTurns, cfg, { sessionId: 'ed-test' });
    const baseBuildPower = baseState.camp.lots['lot-1a'].project.buildPower;

    const overtimeTurns = [
        ...baseTurns,
        makeTurn('t2', 't1', [
            { v: 1, op: 'edict', edictId: 'overtime' },
            { v: 1, op: 'clock', advance: 4, reason: 'day-1-overtime' },
        ]),
    ];
    const overtimeState = replayJournal(overtimeTurns, cfg, { sessionId: 'ed-test' });
    assert.equal(overtimeState.camp.activeEdict, 'overtime');
    // 战时加班令：建造力 +0.35/人（1.0 -> 1.35）
    assert.ok(overtimeState.camp.lots['lot-1a'].project.progress > baseBuildPower, '加班令应提升单日施工进度');
    assert.equal(overtimeState.camp.lots['lot-1a'].project.progress, 1.35);

    const restTurns = [
        ...baseTurns,
        makeTurn('t2', 't1', [
            { v: 1, op: 'edict', edictId: 'rest_ration' },
            { v: 1, op: 'clock', advance: 4, reason: 'day-1-rest' },
        ]),
    ];
    const restState = replayJournal(restTurns, cfg, { sessionId: 'ed-test' });
    assert.equal(restState.camp.activeEdict, 'rest_ration');
    assert.equal(restState.camp.lots['lot-1a'].project.progress, 1);
    // 同一天、同一种子下：休整令士气净差 = +3 - (-3) = +6
    assert.equal(restState.camp.morale - overtimeState.camp.morale, 6);
    assert.match(overtimeState.brief, /战时加班令/);
    assert.match(restState.brief, /休整配给令/);

    // 非法法令在 ops-schema 阶段被拒收
    const badOp = validateOp({ v: 1, op: 'edict', edictId: 'martial_law' });
    assert.equal(badOp.ok, false);
    assert.equal(badOp.reason, 'invalid-field-value');
});

test('s19 raids: Day 14 timeline raid supports fight-in-person (ally skill-character + combat-report) and auto-defense', () => {
    const cfg = loadRealCardConfig();
    const turns = [
        makeTurn('t1', null, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'raid-1' },
            { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
            { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            { v: 1, op: 'survivor-meet', survivorId: 's_med', name: '林医生', recipe: { kitId: 'wasteland-v1', picks: { base: 'medic' } } },
            { v: 1, op: 'clock', advance: 4, reason: 'd1' },
        ], '[surv:favor|林医生|大涨|救治伤员][surv:favor|林医生|明显上升|协作警戒]'),
    ];

    // 推进至第 14 天清晨（共跨 13 日，触发 tl_first_raid；前 3 回合累计好感达 20 后招募林医生）
    let prev = 't1';
    for (let d = 2; d <= 13; d += 1) {
        const ops = [];
        if (d === 4) {
            // 帐篷已竣工且累计好感达标 (>= 20)，招募林医生入营以便参战助战
            ops.push({ v: 1, op: 'recruit', survivorId: 's_med' });
        }
        ops.push({ v: 1, op: 'clock', advance: 4, reason: `d${d}` });
        const id = `t${d}`;
        const favorTag = d <= 3 ? '[surv:favor|林医生|大涨|分粮护航][surv:favor|林医生|明显上升|同守夜班]' : '';
        turns.push(makeTurn(id, prev, ops, `${favorTag}[surv:res|food|+4|补给][surv:res|water|+4|补给]`));
        prev = id;
    }

    const day14State = replayJournal(turns, cfg, { sessionId: 'raid-test' });
    assert.equal(day14State.clock.day, 14);
    const pending = listPendingRaids(day14State);
    assert.equal(pending.length, 1);
    const raid = pending[0];
    assert.equal(raid.id, 'tl_first_raid');
    assert.equal(raid.effectiveStrength, 22);
    assert.ok(raid.combatId.startsWith('raid_'));
    assert.match(day14State.brief, /待应对袭击/);

    // 分支 A：亲自迎战 -> 挂载助战成员 -> 提交胜利 combat-report
    const fightTurns = [
        ...turns,
        makeTurn('t15_fight', prev, [
            { v: 1, op: 'raid-respond', raidId: 'tl_first_raid', mode: 'fight-in-person', combatId: raid.combatId },
        ]),
    ];
    const inCombatState = replayJournal(fightTurns, cfg, { sessionId: 'raid-test' });
    const activeRaid = inCombatState.raids.byId.tl_first_raid;
    assert.equal(activeRaid.status, 'in-combat');
    assert.equal(activeRaid.encounter.combatId, raid.combatId);
    assert.ok(activeRaid.encounter.allies.length >= 1);
    assert.ok(activeRaid.encounter.allies.some((a) => a.survivorId === 's_med'));

    const winTurns = [
        ...fightTurns,
        makeTurn('t16_win', 't15_fight', [
            {
                v: 1,
                op: 'combat-report',
                combatId: raid.combatId,
                reportId: 'rep_raid_1',
                outcome: 'victory',
                used: [],
                wounds: [{ survivorId: 's_med', amount: 15 }],
                growth: {},
            },
        ]),
    ];
    const winState = replayJournal(winTurns, cfg, { sessionId: 'raid-test' });
    assert.equal(winState.raids.byId.tl_first_raid.status, 'resolved');
    assert.equal(winState.raids.byId.tl_first_raid.outcome, 'repelled');
    assert.equal(winState.survivors.byId.s_med.injury, 15);
    assert.equal(listPendingRaids(winState).length, 0);

    // 分支 B：不回应而直接推进至第 15 天 -> 逾期自动按防线结算，不卡死
    const overdueTurns = [
        ...turns,
        makeTurn('t15_skip', prev, [{ v: 1, op: 'clock', advance: 4, reason: 'skip-raid' }]),
    ];
    const overdueState = replayJournal(overdueTurns, cfg, { sessionId: 'raid-test' });
    assert.equal(overdueState.raids.byId.tl_first_raid.status, 'resolved');
    assert.equal(overdueState.raids.byId.tl_first_raid.outcome, 'breached');
    assert.equal(overdueState.raids.history.length, 1);
});

test('s19 camp-panel UI: renders edict switcher & active raid fight-in-person banner with zero SVGs', async () => {
    const cfg = loadRealCardConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const draftsStore = createDraftsStore({ indexedDB: null });
    const scope = { sessionId: 'ui-s19', branchId: 'main', headTurnId: 't14' };
    const startedCombats = [];

    // 构造一个已推进到第 14 天且存在挂起袭击的血统
    const turns = [
        makeTurn('t1', null, [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ui-1' }]),
    ];
    let prev = 't1';
    for (let d = 2; d <= 14; d += 1) {
        const id = `t${d}`;
        turns.push(makeTurn(id, prev, [{ v: 1, op: 'clock', advance: 4, reason: `d${d}` }], '[surv:res|food|+4|补给][surv:res|water|+4|补给]'));
        prev = id;
    }

    const panel = createCampPanel({
        global: dom.window,
        draftsStore,
        replayCampWithDrafts: async () => {
            const loaded = await draftsStore.load(scope);
            const items = loaded.ok ? loaded.draft.items : [];
            const authoritative = replayJournal(turns, cfg, { sessionId: scope.sessionId });
            // 叠加本地草稿
            const allTurns = items.length
                ? [...turns, makeTurn('draft_preview', prev, items.map((x) => x.op))]
                : turns;
            const preview = replayJournal(allTurns, cfg, { sessionId: scope.sessionId });
            return {
                ok: true,
                config: cfg,
                scope,
                snapshot: { ok: true, status: 'idle' },
                pendingItems: items,
                pendingOps: items.map((x) => x.op),
                authoritative,
                preview,
                pendingAccepted: [],
                pendingRejected: [],
            };
        },
        onStartRaidCombat: async (payload) => { startedCombats.push(payload); },
    });

    await panel.open();
    const root = dom.window.document.getElementById('igs-survival-camp-panel');
    assert.ok(root);
    assert.equal(root.querySelectorAll('svg').length, 0, '营地面板严禁出现任何内联 SVG');
    assert.equal(root.querySelector('[data-drawer="edicts"]'), null, '独立法令抽屉入口应已移除');
    assert.equal(root.querySelector('[data-drawer-pane="edicts"]'), null, '独立法令抽屉面板应已移除');
    const threatPane = root.querySelector('[data-drawer-pane="threat"]');
    assert.ok(threatPane?.querySelector('[data-camp-raid-id="tl_first_raid"]'), '第 14 天袭击警报应归位至布防抽屉');

    // 点击「亲自迎战」按钮（位于布防抽屉顶部）
    threatPane.querySelector('[data-camp-action="raid-fight"][data-raid-id="tl_first_raid"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(startedCombats.length, 1);
    assert.equal(startedCombats[0].raidId, 'tl_first_raid');
    assert.ok(startedCombats[0].combatId.startsWith('raid_'));

    // 切至「成员」页签操作 3 档营地作息排班并点击「战时加班」
    root.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(root.querySelector('[data-camp-schedule-bar="1"]'), '成员页顶部应渲染营地作息排班条');
    assert.ok(root.querySelector('[data-camp-edict-section="1"]'), '作息排班条保留 data-camp-edict-section 兼容属性');
    root.querySelector('[data-camp-action="set-edict"][data-edict-id="overtime"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(root.querySelector('[data-camp-schedule-bar="1"]').getAttribute('data-active-edict'), 'overtime');

    panel.destroy();
    assert.equal(Object.keys(CAMP_EDICTS).length, 3);
});

test('s19 30-day multi-group balance simulation: deterministic across 9 groups × 10 seeds and worst group stays within healthy bounds', () => {
    const cfg = loadRealCardConfig();
    const report1 = runBalanceSimulation({ config: cfg, days: 30, seeds: DEFAULT_SEEDS });
    const report2 = runBalanceSimulation({ config: cfg, days: 30, seeds: DEFAULT_SEEDS });

    // 1. 严格确定性：同配置、同种子两次运行结果完全一致
    assert.deepEqual(report1, report2);
    assert.equal(report1.groups.length, 9);
    assert.equal(report1.totalRuns, 90);
    assert.ok(report1.worstGroup, '必须显式输出最差分组');

    const text = formatBalanceReport(report1);
    assert.match(text, /\[最差分组\]/);

    // 2. 分难度与最差组目标区间验收（不仅看平均值）
    for (const g of report1.groups) {
        assert.equal(g.maxRejectedOps, 0, `${g.groupId} 不应产生非法被拒 op`);
        if (g.difficultyId === 'relaxed') {
            assert.equal(g.maxFoodDeficitDays, 0, `${g.groupId} 休整模式不应断粮`);
            assert.equal(g.maxWaterDeficitDays, 0, `${g.groupId} 休整模式不应断水`);
            assert.ok(g.minMorale >= 55, `${g.groupId} 休整模式最低士气应 >= 55，实测 ${g.minMorale}`);
            assert.equal(g.maxDeaths, 0, `${g.groupId} 休整模式不应减员`);
            assert.equal(g.raidHoldRate, 100);
        } else if (g.difficultyId === 'standard') {
            assert.ok(g.maxFoodDeficitDays <= 2, `${g.groupId} 标准模式粮缺日最差应 <= 2，实测 ${g.maxFoodDeficitDays}`);
            assert.ok(g.maxWaterDeficitDays <= 2, `${g.groupId} 标准模式水缺日最差应 <= 2，实测 ${g.maxWaterDeficitDays}`);
            assert.ok(g.minMorale >= 40, `${g.groupId} 标准模式最低士气应 >= 40，实测 ${g.minMorale}`);
            assert.equal(g.maxDeaths, 0, `${g.groupId} 标准模式积极建设不应减员`);
            assert.equal(g.raidHoldRate, 100);
        } else if (g.difficultyId === 'hard') {
            assert.ok(g.maxFoodDeficitDays <= 4, `${g.groupId} 硬核模式粮缺日最差应 <= 4，实测 ${g.maxFoodDeficitDays}`);
            assert.ok(g.maxWaterDeficitDays <= 4, `${g.groupId} 硬核模式水缺日最差应 <= 4，实测 ${g.maxWaterDeficitDays}`);
            assert.ok(g.minMorale >= 30, `${g.groupId} 硬核模式最低士气应 >= 30，实测 ${g.minMorale}`);
            assert.ok(g.maxDeaths <= 1, `${g.groupId} 硬核模式积极建设最大减员应 <= 1，实测 ${g.maxDeaths}`);
            assert.ok(g.raidHoldRate >= 85, `${g.groupId} 硬核模式袭击守住率应 >= 85%，实测 ${g.raidHoldRate}%`);
        }
    }

    // 3. 反向压力验证：若玩家 30 天全程躺平不建不采，必然触发缺粮缺水与防线被破（证明有真实生存压力）
    const passiveTurns = [
        makeTurn('p1', null, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'afk-1' },
            { v: 1, op: 'clock', advance: 4, reason: 'afk' },
        ]),
    ];
    for (let d = 2; d <= 30; d += 1) {
        passiveTurns.push(makeTurn(`p${d}`, `p${d - 1}`, [{ v: 1, op: 'clock', advance: 4, reason: 'afk' }]));
    }
    const afkState = replayJournal(passiveTurns, cfg, { sessionId: 'afk-check' });
    const afkShortageDays = afkState.dayReports.filter((r) => (r.consume?.shortages?.length || 0) > 0).length;
    assert.ok(
        afkShortageDays >= 8 || (afkShortageDays >= 5 && ((afkState.camp?.deaths || 0) >= 1 || Boolean(afkState.camp?.gameOver))),
        `躺平不建应产生显著资源缺口、减员或瓦解（实测缺口 ${afkShortageDays} 天，死亡 ${afkState.camp?.deaths || 0} 人，gameOver=${afkState.camp?.gameOver?.reason || 'none'}）`,
    );
    assert.equal(afkState.raids.byId.tl_first_raid?.outcome, 'breached', '不建围墙时第 14 天袭击应被破防');
});
