import test from 'node:test';
import assert from 'node:assert/strict';
import {
    applyRegionDiscoverOp, applySpireCombatReport, applySpireOp, createInitialRegionsState,
    getAvailableDestinations, getRegionDiscoveryQuota,
} from '../src/survival/expedition-planner.js';
import { pickProceduralRegionSeed, PROCEDURAL_REGION_SEEDS, RING_BUDGET_CONFIG } from '../src/survival/region-compiler.js';
import { createRegionDirector } from '../src/survival/region-director.js';

const config = { destinations: [{ id: 'gas', name: '加油站' }, { id: 'clinic', name: '诊所' }] };
const region = (id, ring = 1) => ({ id, name: `旧址${id}`, ring });

test('探查须有线索且已解锁，副 API 前拦截，任务赠送不消耗线索', async () => {
    const state = { regions: createInitialRegionsState() };
    let requests = 0;
    const director = createRegionDirector({ secondaryLlm: { request() { requests++; } } });
    const op = { region: region('a') };
    const refused = { ok: false, reason: 'region-clue-required' };
    assert.deepEqual(applyRegionDiscoverOp(state, op, { config }), refused);
    assert.deepEqual(await director.generateRegionCandidate({ state, config }), refused);
    assert.equal(applyRegionDiscoverOp(state, { ...op, source: 'quest' }, { config }).ok, true);
    state.regions.pendingClues = 1;
    assert.equal(applyRegionDiscoverOp(state, { region: region('b', 2) }, { config }).reason, 'region-ring-locked');
    assert.equal((await director.generateRegionCandidate({ state, config, ring: 2, free: true })).reason, 'region-ring-locked');
    assert.equal(requests, 0);
    assert.equal(applyRegionDiscoverOp(state, { region: region('c'), free: true }, { config }).ok, true);
    assert.equal(state.regions.pendingClues, 1);
    assert.equal(applyRegionDiscoverOp(state, { region: region('d') }, { config }).ok, true);
    assert.equal(state.regions.pendingClues, 0);
    assert.equal(applyRegionDiscoverOp(state, op, { config }).duplicate, true);
});

test('环级上限含初始地点，拒绝额外探查与赠送；种子耗尽不派生重复扇区', async () => {
    const state = { era: 3, regions: { ...createInitialRegionsState(), pendingClues: 20 } };
    let requests = 0;
    const director = createRegionDirector({ secondaryLlm: { request() { requests++; } } });
    for (const ring of [1, 2, 3]) {
        const existingIds = [];
        const max = RING_BUDGET_CONFIG[ring].maxRegions;
        const start = getRegionDiscoveryQuota(state, config, ring);
        assert.equal(start.discoveredCount, ring === 1 ? 2 : 0);
        for (let i = 0; i < max; i++) {
            const seed = pickProceduralRegionSeed({ ring, existingIds });
            assert.ok(seed);
            existingIds.push(seed.id);
            if (i < start.remainingSlots) assert.equal(applyRegionDiscoverOp(state, { region: seed }, { config }).ok, true);
        }
        assert.equal(pickProceduralRegionSeed({ ring, existingIds }), null);
        assert.equal(pickProceduralRegionSeed({ ring, existingNames: PROCEDURAL_REGION_SEEDS.map(s => s.name) }), null);
        const refused = { ok: false, reason: 'region-ring-cap-reached' };
        assert.deepEqual(applyRegionDiscoverOp(state, { region: region(`x${ring}`, ring), free: true }, { config }), refused);
        assert.deepEqual(await director.generateRegionCandidate({ state, config, ring }), refused);
    }
    assert.equal(requests, 0);
    assert.equal(state.regions.pendingClues, 5);
});

test('旧存档坐标在三环内稳定分配，追加发现不挤走旧标点或修改原始配置', () => {
    const state = { era: 3, regions: { ...createInitialRegionsState(), pendingClues: 1 } };
    for (const ring of [1, 2, 3]) {
        for (let i = 0; i < [0, 4, 6, 4][ring]; i++) state.regions.discovered.push(region(`${ring}-${i}`, ring));
    }
    const before = getAvailableDestinations(state, config);
    assert.equal(before.length, 16);
    assert.equal(state.regions.discovered[0].mapX, undefined);
    assert.equal(config.destinations[0].mapX, undefined);
    const added = applyRegionDiscoverOp(state, { region: region('last', 3) }, { config });
    const after = getAvailableDestinations(structuredClone(state), config);
    assert.deepEqual(before, after.slice(0, -1));
    assert.equal(added.region.mapX, after.at(-1).mapX);
    assert.equal(added.region.mapY, after.at(-1).mapY);
    after.forEach(({ mapX, mapY, ring }, i) => {
        assert.ok([mapX, mapY].every(v => v >= 8 && v <= 92));
        assert.ok(Math.abs(Math.hypot(mapX - 50, mapY - 50) - [0, 20, 33, 44][ring]) <= 2);
        for (const other of after.slice(0, i)) assert.ok(Math.hypot(mapX - other.mapX, mapY - other.mapY) > 15);
    });
});

function spireFixture() {
    const lead = { id: 'lead', name: '队长', status: 'member', stamina: 100, energy: 100, wounds: [] };
    const exp = { expId: 'run', spire: true, status: 'active', squad: ['lead'], seed: 'test', currentFloor: 0,
        nodes: [], bagLoot: {}, bagItems: [], spireMap: { floors: [
            [{ id: 'a', floor: 1, kind: 'combat', threat: 1 }],
            [{ id: 'b', floor: 2, kind: 'scout', prevIds: ['a'] }],
            [{ id: 'c', floor: 3, kind: 'rest', prevIds: ['b'] }],
        ] } };
    const state = { camp: {}, survivors: { byId: { lead } }, expeditions: { byId: { run: exp } } };
    const move = (nodeId, optionId) => assert.equal(applySpireOp(state, config, { expId: 'run', op: 'spire-move', nodeId, optionId }, () => {}).ok, true);
    move('a');
    return { state, exp, lead, move };
}

test('尖塔移动和战斗消耗体力精力，战报生命值优先于伤口，休整按最大生命比例恢复', () => {
    const { state, exp, lead, move } = spireFixture();
    assert.deepEqual([lead.stamina, lead.energy], [90, 94]);
    assert.equal(applySpireCombatReport(state, config, exp, {
        outcome: 'victory', wounds: [{ survivorId: 'lead', label: '轻伤' }],
        partyVitals: [{ survivorId: 'lead', hp: 60, maxHp: 120 }],
    }).ok, true);
    assert.deepEqual([lead.hp, lead.maxHp, lead.injury, lead.stamina, lead.energy], [60, 120, 50, 84, 90]);
    move('b');
    assert.deepEqual([lead.stamina, lead.energy], [77, 86]);
    move('b', 'mark');
    move('b', 'continue');
    move('c');
    assert.equal(lead.hp, 60);
    move('c', 'rest');
    assert.deepEqual([lead.hp, lead.maxHp, lead.injury, lead.stamina, lead.energy], [96, 120, 20, 97, 100]);
});

test('旧尖塔战报无生命快照时仅按本次伤势回写生命值', () => {
    for (const [label, injury] of [['轻伤', 22], ['重伤', 45]]) {
        const { state, exp, lead } = spireFixture();
        lead.wounds.push({ label: '旧伤', severity: 'heavy' });
        applySpireCombatReport(state, config, exp, { outcome: 'victory', wounds: [{ survivorId: 'lead', label }] });
        assert.deepEqual([lead.hp, lead.maxHp, lead.injury], [100 - injury, 100, injury]);
    }
});
