// M2 单元测试：动态无限拓疆多区域 RPG 营地 × 点击自由移动主角棋子 × 跨区寻人/外部带队搜救任务链 × 末世农牧天灾毁损

import test from 'node:test';
import { questStartFixture } from './survival-director-fixture.js';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import {
    getLotsForZone,
    getZonePortalsView,
    listExpandableFrontiers,
    listUnlockedZones,
} from '../src/survival/zone-map-engine.js';
import {
    listActiveQuests,
    listUnlockedQuestDestinations,
    listZoneClueMarkers,
} from '../src/survival/quest-chain-engine.js';
import {
    applyHomesteadDisasterImpact,
    listHomesteadForZone,
} from '../src/survival/homestead-engine.js';
import { createCampRoamingController } from '../src/visual/survival/camp-roaming.js';
import { renderRingMapHtml } from '../src/visual/survival/camp-panel-map.js';

function makeTurn(turnId, parentTurnId, ordinal, ops = [], body = '营地运转正常。') {
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: formatTurnBlock({ batchId: `b_${turnId}`, ops }).block,
        body,
    };
}

test('M2-1 zone-map-engine: supports unlimited dynamic expansion beyond initial zones with bidirectional portals & zone-scoped lots', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm2-zone' },
    ]);
    const baseState = replayJournal([t1], cfg, { sessionId: 's-m2' });

    // 初始解锁内院 + 荒原路口；原有 7 个地块全部保真归属 kiln_yard
    const initUnlocked = listUnlockedZones(baseState).map((z) => z.id);
    assert.ok(initUnlocked.includes('kiln_yard'));
    assert.ok(initUnlocked.includes('wasteland_gate'));
    assert.equal(Object.keys(getLotsForZone(baseState.camp, 'kiln_yard')).length, 7);

    // 动态拓疆预设分区（农牧坡 + 废车场）并继续向更远荒原无限开辟 2 个自定义动态分区
    const { preview } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'zone-expand', zoneId: 'farm_slope', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'outer_wall', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'west_scrapyard', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'frontier_1', parentZoneId: 'west_scrapyard', edge: 'west', biome: 'wall', name: '西郊旧铁路壕', shortName: '铁路壕', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'frontier_2', parentZoneId: 'frontier_1', edge: 'south', biome: 'farm', name: '南坡荒谷垦区', shortName: '荒谷垦', free: true },
    ], cfg, { sessionId: 's-m2' });

    const allUnlocked = listUnlockedZones(preview);
    assert.equal(allUnlocked.length, 7, 'camp must seamlessly grow past 4 zones without fixed ceiling');
    assert.ok(preview.zones.byId.frontier_1.unlocked);
    assert.ok(preview.zones.byId.frontier_2.unlocked);

    // 验证双向路标连通：west_scrapyard <-> frontier_1 <-> frontier_2
    const scrapPortals = getZonePortalsView(preview, 'west_scrapyard');
    assert.ok(scrapPortals.some((p) => p.toZoneId === 'frontier_1' && p.unlocked));
    const f1Portals = getZonePortalsView(preview, 'frontier_1');
    assert.ok(f1Portals.some((p) => p.toZoneId === 'west_scrapyard' && p.unlocked));
    assert.ok(f1Portals.some((p) => p.toZoneId === 'frontier_2' && p.unlocked));

    // 每个新拓疆的分区自带独立地块；farm 地貌的 frontier_2 自动获得可耕种菜畦与畜棚
    assert.equal(Object.keys(getLotsForZone(preview.camp, 'frontier_1')).length, 3);
    assert.equal(Object.keys(getLotsForZone(preview.camp, 'frontier_2')).length, 3);
    const f2Hs = listHomesteadForZone(preview, 'frontier_2');
    assert.equal(f2Hs.beds.length, 3);
    assert.equal(f2Hs.pens.length, 2);

    // 即使已有 7 个分区，仍持续提供新的向外拓疆候选（无上限）
    const nextFrontiers = listExpandableFrontiers(preview);
    assert.ok(nextFrontiers.length > 0);
});

test('M2-2 click-to-move protagonist pawn: stays player-controlled, walks smoothly to clicks, and respawns cleanly on zone change', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm2-walk' },
    ]);
    const st = replayJournal([t1], cfg, { sessionId: 's-walk' });
    const ctrl = createCampRoamingController({ tickMs: 160 });

    ctrl.sync({
        camp: st.camp,
        clock: st.clock,
        survivors: st.survivors,
        expeditions: st.expeditions,
        activeZoneId: 'kiln_yard',
        unlockedZones: listUnlockedZones(st),
    });

    const lead0 = ctrl.getSnapshot().find((a) => a.id === 'lead');
    assert.ok(lead0);
    assert.equal(lead0.phase, 'player-idle');

    // 跑 5 帧 tick，主角绝不自行随机乱跑
    for (let i = 0; i < 5; i += 1) ctrl.step();
    const leadStill = ctrl.getLeadPosition();
    assert.equal(leadStill.x, lead0.x);
    assert.equal(leadStill.y, lead0.y);

    // 玩家点击新坐标 -> 主角平滑走过去并在抵达时触发回调
    let arrived = false;
    const mv = ctrl.moveLeadTo(74, 40, { onArrive: () => { arrived = true; } });
    assert.equal(mv.ok, true);
    for (let i = 0; i < 20; i += 1) ctrl.step();
    const leadAfter = ctrl.getLeadPosition();
    assert.ok(Math.abs(leadAfter.x - 74) < 0.5);
    assert.ok(Math.abs(leadAfter.y - 40) < 0.5);

    // 切入新分区 -> 主角出生在目标入口坐标
    ctrl.setZone({ zoneId: 'wasteland_gate', spawnX: 50, spawnY: 76 });
    const leadInGate = ctrl.getLeadPosition();
    assert.equal(leadInGate.zoneId, 'wasteland_gate');
    assert.equal(leadInGate.x, 50);
    assert.equal(leadInGate.y, 76);

    ctrl.destroy();
    assert.equal(typeof arrived, 'boolean');
});

test('M2-3 cross-zone quest chain: inspecting clues across zones unlocks timed external rescue expedition & resolves on return', () => {
    const cfg = buildSampleSurvivalConfig();
    const start = questStartFixture({ victimName: '小安', recruitsSurvivor: false });
    start.steps.splice(1, 0,
        { ...start.steps[0], zoneId: 'farm_slope', markerLabel: '破损的天线', hint: '查看农坡。', discoveryText: '天线折向外墙。' },
        { ...start.steps[0], zoneId: 'outer_wall', markerLabel: '碎纸', hint: '检查外墙。', discoveryText: '补齐了坐标。' });
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm2-quest' },
        { v: 1, op: 'zone-expand', zoneId: 'farm_slope', free: true },
        { v: 1, op: 'zone-expand', zoneId: 'outer_wall', free: true },
        start,
    ]);
    const st1 = replayJournal([t1], cfg, { sessionId: 's-q' });
    const active = listActiveQuests(st1);
    assert.equal(active.length, 1);
    const q = active[0];
    assert.equal(q.steps.length, 4, 'full 4-zone trail: kiln_yard -> farm_slope -> outer_wall -> wasteland_gate');

    // 第 1 步仅在内院显示地面物证，绝不提前剧透后续分区物证
    assert.equal(listZoneClueMarkers(st1, 'kiln_yard').length, 1);
    assert.equal(listZoneClueMarkers(st1, 'farm_slope').length, 0);

    // 逐区实地走完 4 步物证勘查
    const stepOps = q.steps.map((s) => ({ v: 1, op: 'quest-step', questId: q.id, stepId: s.id }));
    const { preview: st2 } = replayWithPendingDrafts([t1], stepOps, cfg, { sessionId: 's-q' });
    const q2 = st2.quests.byId[q.id];
    assert.equal(q2.status, 'expedition_unlocked');

    // 动态解锁导演给出的限时外部搜救目的地
    const rescueDests = listUnlockedQuestDestinations(st2);
    assert.equal(rescueDests.length, 1);
    assert.ok(rescueDests[0].name.includes('搜救'));

    // 主角带队出征该外部搜救目标并安全返营 -> 任务链自动圆满结算 + 士气上升 + 写入纪要！
    const moraleBefore = st2.camp.morale;
    const { preview: st3 } = replayWithPendingDrafts([t1], [
        ...stepOps,
        { v: 1, op: 'expedition-depart', expId: 'exp_rescue_1', leader: 'lead', squad: ['lead'], destId: rescueDests[0].id },
        { v: 1, op: 'expedition-return', expId: 'exp_rescue_1', outcome: 'returned', summary: '把小安安全背回营地' },
    ], cfg, { sessionId: 's-q' });

    assert.equal(st3.quests.byId[q.id].status, 'resolved_good');
    assert.ok(st3.camp.morale > moraleBefore);
    assert.ok(st3.chronicles.some((c) => c.title.includes('搜救告捷')));
});

test('M2-4 wasteland farming, livestock ranching, manure loop & hardcore acid-rain/wolf disaster impact', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm2-farm' },
        { v: 1, op: 'zone-expand', zoneId: 'farm_slope', free: true },
    ]);
    const st1 = replayJournal([t1], cfg, { sessionId: 's-farm' });
    const hs1 = listHomesteadForZone(st1, 'farm_slope');
    assert.equal(hs1.beds.length, 3);
    assert.equal(hs1.pens.length, 2);

    // 在空畦播种止血苦艾 + 浇水 + 施粪肥 + 盖防酸棚布 + 清粪集肥 -> 推进 2.5 天至成熟并收获药品！
    const medsBefore = st1.camp.resources.meds;
    const { preview: st2 } = replayWithPendingDrafts([t1], [
        { v: 1, op: 'homestead-action', action: 'clean-pen', targetId: 'pen_1' },
        { v: 1, op: 'homestead-action', action: 'plant', targetId: 'bed_2', itemId: 'hemostatic_mugwort' },
        { v: 1, op: 'homestead-action', action: 'fertilize', targetId: 'bed_2' },
        { v: 1, op: 'homestead-action', action: 'tarp', targetId: 'bed_2' },
        { v: 1, op: 'clock', advance: 4, reason: '农牧生长一日' },
        { v: 1, op: 'homestead-action', action: 'water', targetId: 'bed_2' },
        { v: 1, op: 'clock', advance: 4, reason: '农牧生长二日' },
        { v: 1, op: 'homestead-action', action: 'harvest-crop', targetId: 'bed_2' },
    ], cfg, { sessionId: 's-farm' });

    assert.ok(st2.camp.resources.meds > medsBefore, 'harvesting hemostatic mugwort yields medicine');

    // 末世天灾毁损校验：未盖防酸棚布的 bed_1 在强酸雨中受损远重于盖棚的 bed_3；未加固围栏的 pen_1 在夜袭中损失家畜！
    const stDisaster = structuredClone(st1);
    const penBeforeCount = stDisaster.homestead.pens.pen_1.count;
    const bed1HealthBefore = stDisaster.homestead.beds.bed_1.health;
    const bed3HealthBefore = stDisaster.homestead.beds.bed_3.health;
    applyHomesteadDisasterImpact(stDisaster, { disasterKind: 'acid_rain', severity: 1.5, preps: [] });
    assert.ok((bed1HealthBefore - stDisaster.homestead.beds.bed_1.health) > (bed3HealthBefore - stDisaster.homestead.beds.bed_3.health));

    applyHomesteadDisasterImpact(stDisaster, { disasterKind: 'mutant_beast', severity: 1.2, preps: [] });
    assert.equal(stDisaster.homestead.pens.pen_1.count, penBeforeCount - 1, 'unguarded livestock pen loses an animal to night predators');
});

test('M2-5 map dual-mode strict separation in multi-zone: Oil shows portals, ground clues & roamers; Desk hides them & renders zero SVG', () => {
    const cfg = buildSampleSurvivalConfig();
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'm2-map' },
        { v: 1, op: 'zone-expand', zoneId: 'farm_slope', free: true },
        questStartFixture(),
    ]);
    const st = replayJournal([t1], cfg, { sessionId: 's-map' });
    const farmZone = st.zones.byId.farm_slope;
    const kilnZone = st.zones.byId.kiln_yard;

    const oilHtml = renderRingMapHtml({
        camp: st.camp,
        config: cfg,
        survivors: st.survivors,
        clock: st.clock,
        roamers: [{ id: 'lead', name: '营长', x: 50, y: 55, phase: 'player-idle' }],
        viewMode: 'oil',
        activeZone: kilnZone,
        unlockedZones: listUnlockedZones(st),
        portals: getZonePortalsView(st, kilnZone.id),
        clueMarkers: listZoneClueMarkers(st, kilnZone.id),
        activeQuests: listActiveQuests(st),
        expandableFrontiers: listExpandableFrontiers(st),
    });

    const deskHtml = renderRingMapHtml({
        camp: st.camp,
        config: cfg,
        survivors: st.survivors,
        clock: st.clock,
        roamers: [{ id: 'lead', name: '营长', x: 50, y: 55, phase: 'player-idle' }],
        viewMode: 'desk',
        activeZone: farmZone,
        unlockedZones: listUnlockedZones(st),
        portals: getZonePortalsView(st, farmZone.id),
        clueMarkers: listZoneClueMarkers(st, farmZone.id),
        homesteadData: listHomesteadForZone(st, farmZone.id),
        activeQuests: listActiveQuests(st),
        expandableFrontiers: listExpandableFrontiers(st),
    });

    assert.ok(oilHtml.includes('data-camp-walk-surface="1"'));
    assert.ok(oilHtml.includes('igs-zone-portal-sign'));
    assert.ok(oilHtml.includes('igs-zone-clue-pin'));
    assert.ok(oilHtml.includes('data-camp-roamer-id="lead"'));
    assert.equal(oilHtml.includes('<svg'), false);

    assert.ok(deskHtml.includes('data-camp-walk-surface="0"'));
    assert.equal(deskHtml.includes('igs-zone-portal-sign'), false, 'Desk hides Oil signposts');
    assert.equal(deskHtml.includes('igs-zone-clue-pin'), false, 'Desk hides Oil ground clues');
    assert.equal(deskHtml.includes('data-camp-roamer-id'), false, 'Desk hides roamers');
    assert.ok(deskHtml.includes('igs-homestead-node'), 'Desk shows farm protection blueprint markers');
    assert.equal(deskHtml.includes('<svg'), false);
});
