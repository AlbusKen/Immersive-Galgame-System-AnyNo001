#!/usr/bin/env node
// 30 天多分组平衡模拟脚本（计划第 19 节 P5）：
// 严格走生产装配链：读取实际卡面 survival_config.json -> loadSurvivalConfig -> formatTurnBlock -> replayJournal
// （涵盖时钟、营地引擎、7 阶段跨日结算、法令二选一、时间线节点、袭击结算、探索规划）。
// 按 难度(3) × 开局(3) = 9 组 × 多种子统计粮水缺口日、最低士气、死亡数、袭击守住率，并显式报告最差组。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadSurvivalConfig } from '../src/survival/config/load.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { applyBuildStart, applyBuildUpgrade } from '../src/survival/camp-engine.js';
import { createSeededRng } from '../src/survival/day-settle.js';
import { listPendingRaids } from '../src/survival/edict-raid-engine.js';
import { listActiveSpecialEvents } from '../src/survival/camp-events.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_CONFIG_PATH = path.resolve(
    'e:/xiangmu/奶龙王一键制卡/output/末日求生卡/survival_config.json',
);

export const DEFAULT_SEEDS = Object.freeze([
    's01', 's02', 's03', 's04', 's05',
    's06', 's07', 's08', 's09', 's10',
]);

function clone(v) {
    return JSON.parse(JSON.stringify(v));
}

function findEmptyLotForRing(camp, targetRing) {
    for (const lot of Object.values(camp.lots || {})) {
        if (!lot.unlocked || lot.building || lot.project) continue;
        if (targetRing == null) {
            if (lot.ring >= 1) return lot;
        } else if (lot.ring === targetRing) {
            return lot;
        }
    }
    return null;
}

function countBuilding(camp, bId) {
    let n = 0;
    for (const lot of Object.values(camp.lots || {})) {
        if (lot.building?.buildingId === bId || lot.project?.buildingId === bId) n += 1;
    }
    return n;
}

function findUpgradeCandidate(context, config, buildingId) {
    const { camp } = context.state;
    const bDef = (config.buildings || []).find((b) => b.id === buildingId);
    if (!bDef) return null;
    for (const lot of Object.values(camp.lots || {})) {
        if (lot.building?.buildingId !== buildingId || lot.project) continue;
        const nextLevel = lot.building.level + 1;
        if (nextLevel > bDef.levels.length) continue;
        const probe = applyBuildUpgrade(
            clone(camp),
            config,
            { v: 1, op: 'build-upgrade', lotId: lot.id, buildingId, level: nextLevel },
            context,
        );
        if (probe.ok) return { lotId: lot.id, buildingId, level: nextLevel };
    }
    return null;
}

function pickNextBuildOp(context, config, difficultyId) {
    const { camp } = context.state;
    // 优先核心循环建筑：净水 -> 菜圃 -> 围墙(迎战 Day 14) -> 外环哨塔(迎战 Day 28) -> 工坊 -> 医疗 -> 帐篷
    const buildOrder = [
        { id: 'well', ring: 1, max: 1 },
        { id: 'garden', ring: 1, max: 1 },
        { id: 'wall', ring: 1, max: 1 },
        { id: 'watchtower', ring: 2, max: 1 },
        { id: 'workshop', ring: 2, max: 1 },
        { id: 'medical', ring: 1, max: 1 },
    ];

    for (const plan of buildOrder) {
        if (countBuilding(camp, plan.id) >= plan.max) continue;
        const lot = findEmptyLotForRing(camp, plan.ring);
        if (!lot) continue;
        const probe = applyBuildStart(
            clone(camp),
            config,
            { v: 1, op: 'build-start', lotId: lot.id, buildingId: plan.id },
            context,
        );
        if (probe.ok) {
            return { v: 1, op: 'build-start', lotId: lot.id, buildingId: plan.id };
        }
        // 在前 14 天为了尽早建出井/菜圃/围墙，暂不把紧缺木铁花在次要升级上
        if (['well', 'garden', 'wall'].includes(plan.id)) return null;
    }

    // 围墙与哨塔落成后，根据困难度适时升级围墙 Lv.2 / 井 Lv.2 / 菜圃 Lv.2
    const upgradeOrder = difficultyId === 'hard'
        ? ['wall', 'well', 'garden', 'hearth']
        : ['well', 'garden', 'wall', 'hearth'];
    for (const bId of upgradeOrder) {
        const cand = findUpgradeCandidate(context, config, bId);
        if (cand) {
            return { v: 1, op: 'build-upgrade', lotId: cand.lotId, buildingId: cand.buildingId, level: cand.level };
        }
    }
    return null;
}

function planWorkerAssignments(camp, config) {
    const ops = [];
    const workers = ['lead', 'm2'];
    const current = { ...(camp.assignments || {}) };
    const bDefs = new Map((config.buildings || []).map((b) => [b.id, b]));
    const activeProjectLots = Object.values(camp.lots || {}).filter((l) => l.project?.status === 'building');
    const prodLots = Object.values(camp.lots || {})
        .filter((l) => l.building && (bDefs.get(l.building.buildingId)?.levels?.[l.building.level - 1]?.workerSlots || 0) > 0);

    const desiredPosts = [];
    // 若有在建项目，至少保证 1 名工人推进工期
    if (activeProjectLots.length > 0) {
        desiredPosts.push(`build:${activeProjectLots[0].id}`);
    }

    // 其余工人优先分配到最紧缺资源（净水 vs 口粮）对应的产出建筑，其次工坊/医疗
    const food = Number(camp.resources?.food) || 0;
    const water = Number(camp.resources?.water) || 0;
    const priorityIds = water <= food
        ? ['well', 'garden', 'workshop', 'medical', 'hearth']
        : ['garden', 'well', 'workshop', 'medical', 'hearth'];

    for (const bId of priorityIds) {
        const lot = prodLots.find((l) => l.building.buildingId === bId);
        if (!lot) continue;
        const slots = bDefs.get(bId)?.levels?.[lot.building.level - 1]?.workerSlots || 0;
        for (let i = 0; i < slots && desiredPosts.length < workers.length; i += 1) {
            desiredPosts.push(lot.id);
        }
    }

    // 若只有 1 个目标岗位且有在建项目，第二个工人也可协助施工加快工期
    if (desiredPosts.length < workers.length && activeProjectLots.length > 0) {
        desiredPosts.push(`build:${activeProjectLots[0].id}`);
    }

    const moves = [];
    for (let i = 0; i < workers.length; i += 1) {
        const wId = workers[i];
        const target = desiredPosts[i] || null;
        if (target && current[wId] !== target) {
            moves.push({ wId, target });
        }
    }
    if (moves.length > 0) {
        // 先撤回需要换岗的工人，避免 1 工位建筑互相换岗时瞬时触发 post-capacity-full
        for (const m of moves) {
            if (current[m.wId]) {
                ops.push({ v: 1, op: 'unassign', survivorId: m.wId });
            }
        }
        for (const m of moves) {
            ops.push({ v: 1, op: 'assign', survivorId: m.wId, post: m.target });
        }
    }
    return ops;
}

function pickAdaptiveEdict(camp, day) {
    const morale = Number(camp.morale) || 60;
    const hasUrgentBuild = Object.values(camp.lots || {}).some((l) => l.project?.status === 'building');
    const cur = camp.activeEdict || 'none';
    let want = 'none';
    if (morale < 42) {
        want = 'rest_ration';
    } else if (hasUrgentBuild && morale >= 52 && day <= 26) {
        want = 'overtime';
    } else if (morale < 56 && !hasUrgentBuild) {
        want = 'rest_ration';
    } else {
        want = 'none';
    }
    return want !== cur ? { v: 1, op: 'edict', edictId: want } : null;
}

function maybeScavengeBodyTags(camp, config, day, rng) {
    // 模拟玩家每 3 天进行一次常规废土外出搜刮（通过 [surv:res] 标签反馈当回合探索收获）
    // 严格遵守单回合标签上限，并随难度/随机性产生波动。
    if (day % 3 !== 2) return '';
    const wood = Number(camp.resources?.wood) || 0;
    const scrap = Number(camp.resources?.scrap) || 0;
    const food = Number(camp.resources?.food) || 0;
    const water = Number(camp.resources?.water) || 0;

    const tags = [];
    if (wood < 22 || scrap < 20) {
        const wGain = rng.int(4, 8);
        const sGain = rng.int(4, 7);
        tags.push(`[surv:res|wood|+${wGain}|外出拆解建材]`, `[surv:res|scrap|+${sGain}|外出回收废铁]`);
    } else if (food < 16 || water < 16) {
        const fGain = rng.int(3, 6);
        const waGain = rng.int(3, 6);
        tags.push(`[surv:res|food|+${fGain}|外出搜寻补给]`, `[surv:res|water|+${waGain}|外出收集净水]`);
    } else {
        const sGain = rng.int(3, 6);
        const fGain = rng.int(2, 4);
        tags.push(`[surv:res|scrap|+${sGain}|日常巡逻搜刮]`, `[surv:res|food|+${fGain}|日常巡逻搜刮]`);
    }
    return tags.join(' ');
}

export function simulateSingleRun(config, {
    difficultyId = 'standard',
    scenarioId = 'shelter',
    seed = 's01',
    days = 30,
} = {}) {
    const sessionId = `sim_${difficultyId}_${scenarioId}_${seed}`;
    const scavengeRng = createSeededRng(`${sessionId}|scavenge`);
    const turns = [];

    // 增量运行，但每个回合都真实拼装 <surv-turn> 块并通过 replayJournal 验证
    let state = replayJournal([], config, { sessionId });

    let foodDeficitDays = 0;
    let waterDeficitDays = 0;
    let minMorale = 100;
    let maxMorale = 0;
    let raidsTotal = 0;
    let raidsRepelled = 0;
    let raidsContested = 0;
    let raidsBreached = 0;

    for (let day = 1; day <= days; day += 1) {
        const ops = [];
        if (day === 1) {
            ops.push({ v: 1, op: 'start', scenario: scenarioId, difficulty: difficultyId, seed });
        }

        // 先对当前已重放态决策当日营地指令
        const camp = state.camp;
        if (day > 1) {
            // 优先回应当日到期的袭击事件（依托防线迎击以客观测试防线数值平衡）；有袭击回应时本回合暂不并发新开工以免战损扣费冲突
            const pendingRaids = listPendingRaids(state);
            for (const raid of pendingRaids) {
                ops.push({ v: 1, op: 'raid-respond', raidId: raid.id, mode: 'defend-auto' });
            }
            for (const ev of listActiveSpecialEvents(state)) {
                ops.push({ v: 1, op: 'event-trigger', eventId: ev.id, resolution: 'handled' });
            }
            const context = { day, state, customRegistry: state.customRegistry };
            const buildOp = pendingRaids.length === 0 ? pickNextBuildOp(context, config, difficultyId) : null;
            if (buildOp) ops.push(buildOp);

            // 若本回合刚开工，先在试算副本中预览项目以便同回合派工
            const previewCamp = clone(camp);
            if (buildOp?.op === 'build-start') {
                applyBuildStart(previewCamp, config, buildOp, context);
            } else if (buildOp?.op === 'build-upgrade') {
                applyBuildUpgrade(previewCamp, config, buildOp, context);
            }
            ops.push(...planWorkerAssignments(previewCamp, config));

            const edictOp = pickAdaptiveEdict(previewCamp, day);
            if (edictOp) ops.push(edictOp);
        } else {
            // 第 1 天立即按起手资源动工并派工
            const startState = replayJournal([{
                turnId: 'probe_0',
                parentTurnId: null,
                input: formatTurnBlock({ batchId: 'b_probe', ops: [{ v: 1, op: 'start', scenario: scenarioId, difficulty: difficultyId, seed }] }).block,
                body: '',
            }], config, { sessionId });
            const context = { day, state: startState, customRegistry: startState.customRegistry };
            const buildOp = pickNextBuildOp(context, config, difficultyId);
            if (buildOp) {
                ops.push(buildOp);
                applyBuildStart(startState.camp, config, buildOp, context);
            }
            for (const ev of listActiveSpecialEvents(startState)) {
                ops.push({ v: 1, op: 'event-trigger', eventId: ev.id, resolution: 'handled' });
            }
            ops.push(...planWorkerAssignments(startState.camp, config));
        }

        // 推进一整天（4 时段），触发 7 阶段跨日结算
        ops.push({ v: 1, op: 'clock', advance: 4, reason: `sim-day-${day}` });

        const turnId = `t_${day}`;
        const parentTurnId = day === 1 ? null : `t_${day - 1}`;
        const blockRes = formatTurnBlock({ batchId: `b_${day}`, ops });
        const body = maybeScavengeBodyTags(state.camp, config, day, scavengeRng);
        turns.push({
            turnId,
            parentTurnId,
            input: blockRes.block,
            body,
        });

        state = replayJournal(turns, config, { sessionId });
        const lastReport = state.dayReports[state.dayReports.length - 1];
        if (lastReport) {
            const shortages = lastReport.consume?.shortages || [];
            if (shortages.some((s) => s.resource === 'food')) foodDeficitDays += 1;
            if (shortages.some((s) => s.resource === 'water')) waterDeficitDays += 1;
        }
        const m = Number(state.camp?.morale ?? 60);
        if (m < minMorale) minMorale = m;
        if (m > maxMorale) maxMorale = m;
    }

    // 结算第 30 天末尚未回应的任何挂起袭击（如第 28 天已在第 29 天自动或手动回应）
    const finalPending = listPendingRaids(state);
    if (finalPending.length > 0) {
        const ops = finalPending.map((r) => ({ v: 1, op: 'raid-respond', raidId: r.id, mode: 'defend-auto' }));
        turns.push({
            turnId: `t_${days + 1}`,
            parentTurnId: `t_${days}`,
            input: formatTurnBlock({ batchId: `b_${days + 1}`, ops }).block,
            body: '',
        });
        state = replayJournal(turns, config, { sessionId });
    }

    for (const h of state.raids?.history || []) {
        raidsTotal += 1;
        if (h.outcome === 'repelled') raidsRepelled += 1;
        else if (h.outcome === 'contested') raidsContested += 1;
        else raidsBreached += 1;
    }

    const finalMorale = Number(state.camp?.morale ?? 60);
    if (finalMorale < minMorale) minMorale = finalMorale;

    return {
        difficultyId,
        scenarioId,
        seed,
        days,
        foodDeficitDays,
        waterDeficitDays,
        totalDeficitDays: foodDeficitDays + waterDeficitDays,
        minMorale,
        finalMorale,
        deaths: Number(state.camp?.deaths) || 0,
        finalDefense: Number(state.camp?.defense) || 0,
        wallLevel: Number(state.camp?.wallLevel) || 0,
        finalResources: { ...state.camp.resources },
        raidsTotal,
        raidsRepelled,
        raidsContested,
        raidsBreached,
        rejectedOpsCount: state.rejectedOps.length,
    };
}

export function runBalanceSimulation({
    config,
    days = 30,
    seeds = DEFAULT_SEEDS,
} = {}) {
    const difficulties = Object.keys(config.difficulty || {});
    const scenarios = Object.keys(config.scenarios || {});
    const groups = [];

    for (const difficultyId of difficulties) {
        for (const scenarioId of scenarios) {
            const runs = seeds.map((seed) => simulateSingleRun(config, { difficultyId, scenarioId, seed, days }));
            const avg = (fn) => Math.round((runs.reduce((acc, r) => acc + fn(r), 0) / Math.max(1, runs.length)) * 100) / 100;
            const max = (fn) => Math.max(...runs.map(fn));
            const min = (fn) => Math.min(...runs.map(fn));
            const totalRaids = runs.reduce((acc, r) => acc + r.raidsTotal, 0);
            const totalDefended = runs.reduce((acc, r) => acc + r.raidsRepelled + r.raidsContested, 0);
            const totalRepelled = runs.reduce((acc, r) => acc + r.raidsRepelled, 0);

            groups.push({
                groupId: `${difficultyId}/${scenarioId}`,
                difficultyId,
                scenarioId,
                runsCount: runs.length,
                avgFoodDeficitDays: avg((r) => r.foodDeficitDays),
                maxFoodDeficitDays: max((r) => r.foodDeficitDays),
                avgWaterDeficitDays: avg((r) => r.waterDeficitDays),
                maxWaterDeficitDays: max((r) => r.waterDeficitDays),
                minMorale: min((r) => r.minMorale),
                avgMinMorale: avg((r) => r.minMorale),
                maxDeaths: max((r) => r.deaths),
                avgDeaths: avg((r) => r.deaths),
                avgFinalDefense: avg((r) => r.finalDefense),
                raidHoldRate: totalRaids > 0 ? Math.round((totalDefended / totalRaids) * 1000) / 10 : 100,
                raidRepelRate: totalRaids > 0 ? Math.round((totalRepelled / totalRaids) * 1000) / 10 : 100,
                maxRejectedOps: max((r) => r.rejectedOpsCount),
                runs,
            });
        }
    }

    // 显式计算最差组（按死亡数优先，其次缺口日数，其次最低士气）
    const worstGroup = groups.slice().sort((a, b) => {
        if (b.maxDeaths !== a.maxDeaths) return b.maxDeaths - a.maxDeaths;
        const defB = b.maxFoodDeficitDays + b.maxWaterDeficitDays;
        const defA = a.maxFoodDeficitDays + a.maxWaterDeficitDays;
        if (defB !== defA) return defB - defA;
        return a.minMorale - b.minMorale;
    })[0] || null;

    return {
        days,
        seeds: [...seeds],
        totalRuns: groups.reduce((acc, g) => acc + g.runsCount, 0),
        groups,
        worstGroup,
    };
}

export function formatBalanceReport(report) {
    const lines = [];
    lines.push(`=== 末日求生卡 30 天多分组平衡模拟（共 ${report.groups.length} 组 × ${report.seeds.length} 种子 = ${report.totalRuns} 局）===`);
    lines.push('分组                      | 粮缺日(均/最) | 水缺日(均/最) | 士气最低(最/均) | 死亡(最/均) | 终局防御 | 袭击守住/全退');
    lines.push('--------------------------+---------------+---------------+-----------------+-------------+----------+--------------');
    for (const g of report.groups) {
        const name = g.groupId.padEnd(25, ' ');
        const food = `${g.avgFoodDeficitDays}/${g.maxFoodDeficitDays}`.padEnd(13, ' ');
        const water = `${g.avgWaterDeficitDays}/${g.maxWaterDeficitDays}`.padEnd(13, ' ');
        const morale = `${g.minMorale}/${g.avgMinMorale}`.padEnd(15, ' ');
        const deaths = `${g.maxDeaths}/${g.avgDeaths}`.padEnd(11, ' ');
        const def = `${g.avgFinalDefense}`.padEnd(8, ' ');
        const raid = `${g.raidHoldRate}% / ${g.raidRepelRate}%`;
        lines.push(`${name} | ${food} | ${water} | ${morale} | ${deaths} | ${def} | ${raid}`);
    }
    if (report.worstGroup) {
        const w = report.worstGroup;
        lines.push('');
        lines.push(`[最差分组] ${w.groupId}：粮缺日最差 ${w.maxFoodDeficitDays} 天，水缺日最差 ${w.maxWaterDeficitDays} 天，最低士气 ${w.minMorale}，最大死亡数 ${w.maxDeaths}，袭击守住率 ${w.raidHoldRate}%`);
    }
    return lines.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
    const configPath = process.argv[2] || DEFAULT_CONFIG_PATH;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const loaded = loadSurvivalConfig({ data: { extensions: { survival_config: raw } } });
    if (!loaded.ok) {
        console.error('survival_config 校验失败：', loaded.errors);
        process.exit(1);
    }
    const report = runBalanceSimulation({ config: loaded.config, days: 30, seeds: DEFAULT_SEEDS });
    console.log(formatBalanceReport(report));
}
