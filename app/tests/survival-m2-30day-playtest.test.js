// 全功能 30 天新档试玩压测 + 24 小时时计与实景建筑使用功能专项测试（从第 1 天玩至第 30 天）
// 重点检测：8 分钟=24 小时统一换算、实景建筑使用功能与冷却、动态拓疆（突破 4 区）、跨区寻人/追猎任务链、
// 末世农牧种养与天灾毁损、未知威胁情报与反制结算、外派/亲征探险、以及 30 天内是否出现 NaN/死锁/负资源异常。

import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { DEFAULT_REALTIME_DAY_MS } from '../src/survival/world-clock-sync.js';
import { computeGameClock24h, formatSlotsAndRealTime } from '../src/survival/realtime-clock-engine.js';
import { getBuildingUseView } from '../src/survival/building-use-engine.js';
import { listExpandableFrontiers, listUnlockedZones } from '../src/survival/zone-map-engine.js';
import { listActiveQuests, listUnlockedQuestDestinations } from '../src/survival/quest-chain-engine.js';
import { questStartFixture } from './survival-director-fixture.js';
import { listHomesteadForZone } from '../src/survival/homestead-engine.js';

function makeTurn(ordinal, ops = [], body = '新的一天开始了。') {
    return {
        turnId: `t_${ordinal}`,
        parentTurnId: ordinal > 1 ? `t_${ordinal - 1}` : null,
        ordinal,
        input: formatTurnBlock({ batchId: `b_${ordinal}`, ops }).block,
        body,
    };
}

test('24h clock & 8-min unified duration scale: converts slots, hours, and sub-slot progression accurately', () => {
    assert.equal(DEFAULT_REALTIME_DAY_MS, 8 * 60 * 1000, 'default day must be 8 real minutes');

    const dawn = computeGameClock24h({ day: 1, slot: 0 }, 0);
    assert.equal(dawn.hhmm, '06:00');
    assert.equal(dawn.phaseLabel, '清晨');
    assert.equal(dawn.dialDeg, 0);

    // 8 分钟/天 => 1 时段(6h)=120秒；经过 60 秒(subSlotRatio=0.5) 应前进 3 小时 -> 09:00
    const midMorning = computeGameClock24h({ day: 1, slot: 0 }, 0.5);
    assert.equal(midMorning.hhmm, '09:00');
    assert.equal(midMorning.dialDeg, 45);

    const noon = computeGameClock24h({ day: 1, slot: 1 }, 0);
    assert.equal(noon.hhmm, '12:00');
    assert.equal(noon.phaseLabel, '正午');

    const dusk = computeGameClock24h({ day: 1, slot: 2 }, 0.5);
    assert.equal(dusk.hhmm, '21:00');
    assert.equal(dusk.phaseLabel, '深夜');

    const midnight = computeGameClock24h({ day: 1, slot: 3 }, 0);
    assert.equal(midnight.hhmm, '00:00');

    // 统一换算：0.5 时段 = 3小时 = 01:00；2 时段 = 12小时 = 04:00；4 时段 = 1天 = 08:00
    const prep = formatSlotsAndRealTime(0.5, DEFAULT_REALTIME_DAY_MS);
    assert.equal(prep.gameText, '3小时');
    assert.equal(prep.realText, '01:00');

    const exp = formatSlotsAndRealTime(2, DEFAULT_REALTIME_DAY_MS);
    assert.equal(exp.gameText, '12小时');
    assert.equal(exp.realText, '04:00');

    const build1d = formatSlotsAndRealTime(4, DEFAULT_REALTIME_DAY_MS);
    assert.equal(build1d.gameText, '1天');
    assert.equal(build1d.realText, '08:00');
});

test('Oil building-use engine: bespoke actions work with daily cooldowns, buffs, healing, and threat clues', () => {
    const cfg = buildSampleSurvivalConfig();
    const turns = [
        makeTurn(1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'use-test' },
            { v: 1, op: 'threat-plan', threatId: 'thr_use', archetype: 'acid_rain', title: '酸雨云团', countdownSlots: 8, maxIntel: 4 },
            { v: 1, op: 'building-use', lotId: 'lot-core', actionId: 'stoke_fire' },
            { v: 1, op: 'building-use', lotId: 'lot-core', actionId: 'simmer_soup' },
        ]),
    ];
    const st = replayJournal(turns, cfg, { sessionId: 's-use' });
    assert.equal(st.camp.battleBuff?.id, 'hot_meal', 'hearth simmer_soup grants hot_meal battle buff');
    assert.ok(st.camp.morale >= 66, 'hearth stoke_fire + simmer_soup raise morale');

    // 同日重复添柴应被每日冷却拦截
    const view = getBuildingUseView(st, cfg, 'lot-core');
    const stoke = view.actions.find((a) => a.id === 'stoke_fire');
    assert.equal(stoke.exhausted, true);
    assert.equal(stoke.disabled, true);
});

test('30-Day Fresh-Save Full-Feature Playtest (Day 1 -> Day 30): zero crashes, zero NaN, healthy economy, zones, quests, homestead, and threats', () => {
    const cfg = buildSampleSurvivalConfig();
    const turns = [
        makeTurn(1, [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'fresh-30d-playtest' },
        ]),
    ];

    let ord = 1;
    let totalQuestsResolved = 0;
    let totalThreatsResolved = 0;
    let totalHarvests = 0;
    let totalBuildingUses = 0;
    let totalExpLaunched = 0;
    const issues = [];

    for (let targetDay = 1; targetDay <= 30; targetDay += 1) {
        let state = replayJournal(turns, cfg, { sessionId: 'playtest-30d' });
        const dayOps = [];

        // 1. 完整性硬校验（每天检查资源无 NaN、非允许负值不跌破 0、士气 0..100、时钟合法）
        for (const [resId, val] of Object.entries(state.camp.resources || {})) {
            if (!Number.isFinite(val)) issues.push(`Day ${targetDay}: resource ${resId} is NaN`);
            if (resId !== 'power' && val < -1e-6) issues.push(`Day ${targetDay}: resource ${resId} negative (${val})`);
        }
        if (!Number.isFinite(state.camp.morale) || state.camp.morale < 0 || state.camp.morale > 100) {
            issues.push(`Day ${targetDay}: invalid morale ${state.camp.morale}`);
        }
        const clock24 = computeGameClock24h(state.clock, 0);
        if (!/^\d{2}:\d{2}$/.test(clock24.hhmm)) issues.push(`Day ${targetDay}: invalid 24h clock ${clock24.hhmm}`);

        // 2. 分阶段建设（模拟真实玩家在布防图纸上建帐篷 -> 水井 -> 菜圃 -> 围墙 -> 诊所 -> 升级）
        if (targetDay === 1 && !state.camp.lots['lot-1a'].building && !state.camp.lots['lot-1a'].project) {
            dayOps.push({ v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' });
            dayOps.push({ v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1a' });
        } else if (targetDay === 2 && !state.camp.lots['lot-1b'].building && !state.camp.lots['lot-1b'].project) {
            dayOps.push({ v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'well' });
            dayOps.push({ v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1b' });
        } else if (targetDay === 4 && !state.camp.lots['lot-1c'].building && !state.camp.lots['lot-1c'].project) {
            dayOps.push({ v: 1, op: 'build-start', lotId: 'lot-1c', buildingId: 'farm' });
            dayOps.push({ v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1c' });
        } else if (targetDay === 6 && !state.camp.lots['lot-1d'].building && !state.camp.lots['lot-1d'].project && state.camp.resources.wood >= 12 && state.camp.resources.scrap >= 10) {
            dayOps.push({ v: 1, op: 'build-start', lotId: 'lot-1d', buildingId: 'wall' });
            dayOps.push({ v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1d' });
        } else if (targetDay === 10 && !state.camp.lots['lot-2a'].building && !state.camp.lots['lot-2a'].project && state.camp.lots['lot-2a'].unlocked && state.camp.resources.wood >= 10 && state.camp.resources.meds >= 2) {
            dayOps.push({ v: 1, op: 'build-start', lotId: 'lot-2a', buildingId: 'clinic' });
        }

        // 3. 动态无线拓疆（突破 4 个分区：农牧坡 -> 外墙带 -> 废车场 -> 干河滩 -> 动态第 7 区）
        if ([5, 9, 14, 20, 25].includes(targetDay)) {
            const frontiers = listExpandableFrontiers(state);
            const affordable = frontiers.find((f) =>
                Object.entries(f.cost || {}).every(([r, n]) => (state.camp.resources[r] || 0) >= n + 4),
            );
            if (affordable) {
                dayOps.push({
                    v: 1,
                    op: 'zone-expand',
                    zoneId: affordable.zoneId,
                    parentZoneId: affordable.parentZoneId,
                    edge: affordable.edge,
                    biome: affordable.biome,
                    name: affordable.name,
                    shortName: affordable.shortName,
                });
            }
        }

        // 4. 招募已结识访客扩编人口（有空闲床位时）
        if (state.camp.memberCount < state.camp.beds) {
            const wild = Object.values(state.survivors?.byId || {}).find((s) => s && s.status === 'wild');
            if (wild) {
                dayOps.push({ v: 1, op: 'recruit', survivorId: wild.id });
            }
        }

        // 5. 油画实景建筑使用功能（缺柴铁优先院边拆捡，其余轮流烤火/摇水/巡哨/疗伤）
        if ((state.camp.resources.wood || 0) < 16 || (state.camp.resources.scrap || 0) < 12) {
            dayOps.push({ v: 1, op: 'building-use', lotId: 'lot-core', actionId: 'gather_kindling' });
            totalBuildingUses += 1;
        }
        const builtLots = Object.values(state.camp.lots || {}).filter((l) => l && l.building);
        for (const bl of builtLots) {
            const uv = getBuildingUseView(state, cfg, bl.id);
            if (!uv) continue;
            const pick = uv.actions.find((a) => !a.disabled && a.id !== 'short_nap' && a.id !== 'simmer_soup' && a.id !== 'gather_kindling');
            if (pick && targetDay % 2 === 1) {
                dayOps.push({ v: 1, op: 'building-use', lotId: bl.id, actionId: pick.id });
                totalBuildingUses += 1;
                break;
            }
        }
        // 给竣工的生产建筑派驻闲置工人（水井 / 菜圃）
        const idleMember = Object.values(state.survivors?.byId || {}).find(
            (s) => s && s.id !== 'lead' && s.status === 'member' && !state.camp.assignments?.[s.id],
        );
        if (idleMember) {
            const needLot = ['lot-1b', 'lot-1c', 'lot-1d'].map((id) => state.camp.lots?.[id]).find(
                (l) => l && l.building && (!l.workers || l.workers.length === 0),
            );
            if (needLot) {
                dayOps.push({ v: 1, op: 'assign', survivorId: idleMember.id, post: needLot.id });
            }
        }

        // 6. 农牧坡种养与清粪循环（解锁农牧坡后）
        if (state.zones?.byId?.farm_slope?.unlocked) {
            const hs = listHomesteadForZone(state, 'farm_slope');
            for (const bed of hs.beds) {
                if (bed.cropId && bed.progressSlots >= 8) {
                    dayOps.push({ v: 1, op: 'homestead-action', action: 'harvest-crop', targetId: bed.id });
                    totalHarvests += 1;
                } else if (!bed.cropId && state.camp.resources.water >= 6) {
                    dayOps.push({ v: 1, op: 'homestead-action', action: 'plant', targetId: bed.id, itemId: 'gray_potato' });
                } else if (bed.cropId && bed.moisture < 45 && state.camp.resources.water >= 4) {
                    dayOps.push({ v: 1, op: 'homestead-action', action: 'water', targetId: bed.id });
                }
            }
            for (const pen of hs.pens) {
                if (pen.speciesId && pen.count > 0) {
                    if (pen.readyHarvest) {
                        dayOps.push({ v: 1, op: 'homestead-action', action: 'harvest-pen', targetId: pen.id });
                        totalHarvests += 1;
                    }
                    if (pen.hygiene < 50 || pen.sick) {
                        dayOps.push({ v: 1, op: 'homestead-action', action: 'clean-pen', targetId: pen.id });
                    }
                    if (!pen.fed && state.camp.resources.food >= 6) {
                        dayOps.push({ v: 1, op: 'homestead-action', action: 'feed-pen', targetId: pen.id });
                    }
                }
            }
        }

        // 7. 跨区调查任务链 + 外部搜救出征闭环（第 3 / 11 / 19 天发起 3 条不同案件）
        const activeQuests = listActiveQuests(state);
        if (activeQuests.length === 0 && [3, 11, 19].includes(targetDay)) {
            dayOps.push(questStartFixture({ title: `断桥搜救·第${targetDay}日`, recruitsSurvivor: targetDay === 3 }));
        } else if (activeQuests.length > 0) {
            const q = activeQuests[0];
            if (q.status === 'active') {
                for (const step of q.steps.filter((s) => !s.completed)) {
                    dayOps.push({ v: 1, op: 'quest-step', questId: q.id, stepId: step.id });
                }
            } else if (q.status === 'expedition_unlocked') {
                const rescueDests = listUnlockedQuestDestinations(state);
                const alreadyRunning = Object.values(state.expeditions?.byId || {}).some((e) => e && e.status === 'active' && e.squad.includes('lead'));
                if (rescueDests[0] && !alreadyRunning) {
                    const expId = `exp_rescue_d${targetDay}`;
                    dayOps.push({ v: 1, op: 'expedition-depart', expId, leader: 'lead', squad: ['lead'], destId: rescueDests[0].id });
                    dayOps.push({ v: 1, op: 'expedition-return', expId, outcome: 'returned', summary: '搜救成功返营' });
                    totalExpLaunched += 1;
                    totalQuestsResolved += 1;
                }
            }
        }

        // 8. 常规外出搜刮补充物资（每 4 天派主角或队员出去一次）
        const activeExps = Object.values(state.expeditions?.byId || {}).filter((e) => e && e.status === 'active');
        if (activeExps.length === 0 && targetDay % 4 === 2 && cfg.destinations[0]) {
            const expId = `exp_scav_d${targetDay}`;
            dayOps.push({ v: 1, op: 'expedition-depart', expId, leader: 'lead', squad: ['lead'], destId: cfg.destinations[0].id });
            dayOps.push({ v: 1, op: 'expedition-return', expId, outcome: 'returned', summary: '满载补给归营' });
            totalExpLaunched += 1;
        }

        // 9. 左上角未知威胁情报排查与到期迎击结算
        const th = state.threat?.active;
        if (th && th.status === 'approaching') {
            if (th.intelLevel < th.maxIntel && state.camp.resources.food >= 5 && state.camp.resources.water >= 5) {
                dayOps.push({ v: 1, op: 'threat-clue', channel: 'npc-chat', sourceName: '老陶', text: '巡逻探到异象。' });
            }
        } else if (th && th.status === 'arrived') {
            dayOps.push({ v: 1, op: 'threat-resolve', threatId: th.id, mode: 'check' });
            totalThreatsResolved += 1;
        }

        // 10. 结束今日推进 4 时段（24 小时）
        dayOps.push({ v: 1, op: 'clock', advance: 4, reason: `第 ${targetDay} 天结束` });
        ord += 1;
        turns.push(makeTurn(ord, dayOps, `第 ${targetDay} 天在紧张布置中度过。`));
    }

    const finalState = replayJournal(turns, cfg, { sessionId: 'playtest-30d' });
    const unlockedZones = listUnlockedZones(finalState);

    assert.deepEqual(issues, [], `30-day playtest found anomalies: ${issues.join('; ')}`);
    assert.equal(finalState.clock.day, 31, 'completed full 30 survival days cleanly');
    assert.ok(unlockedZones.length >= 4, `camp expanded dynamically to ${unlockedZones.length} connected zones`);
    assert.ok(totalBuildingUses >= 10, `exercised Oil building-use functions ${totalBuildingUses} times`);
    assert.ok(totalThreatsResolved >= 5, `survived and resolved ${totalThreatsResolved} dynamic unknown threats`);
    assert.ok(totalQuestsResolved >= 2, `completed ${totalQuestsResolved} cross-zone investigation & rescue chains`);
    assert.ok(totalExpLaunched >= 6, `ran ${totalExpLaunched} expeditions`);
    assert.ok(totalHarvests >= 3, `harvested wasteland crops/livestock ${totalHarvests} times`);
    assert.equal(finalState.haltsWrite, false);
});
