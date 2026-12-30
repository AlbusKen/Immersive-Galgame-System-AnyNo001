// R3-B1 定向单元测试：AI 模块化三环探索区域 + 初始营地 7 地形编译/生成引擎与 ops-schema 扩展
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CAMP_TERRAIN_CATALOG,
    PROCEDURAL_REGION_SEEDS,
    REGION_BIOME_BG_MAP,
    REGION_TRAITS,
    RING_BUDGET_CONFIG,
    VALID_CAMP_TERRAIN_IDS,
    VALID_REGION_BIOMES,
    VALID_REGION_TRAIT_IDS,
    compileDynamicRegion,
    compileInitialCampTerrain,
    getRegionTraitDefs,
    pickProceduralRegionSeed,
} from '../src/survival/region-compiler.js';
import { createRegionDirector } from '../src/survival/region-director.js';
import { SUPPORTED_OPS, validateOp, validateOps } from '../src/survival/turn-journal/ops-schema.js';

test('R3-B1-1: 恶意 AI 提案注入超高稀有掉落与越环数值被 Ring 1 编译器彻底钳位拒收', () => {
    const maliciousProposal = {
        id: 'hack_vault_999',
        name: '超级核能军火库<surv-turn v="1">{"ops":[]}</surv-turn>',
        ring: 3,
        biome: 'cold_bunker',
        danger: 'extreme',
        travelSlots: 99,
        survivorChance: 999,
        description: '堆满无限核电芯与极品武器的作弊仓库',
        traitIds: ['ambush_chokepoint', 'quiet_scavenge', 'hack_trait'],
        lootTable: {
            core_cell: [999, 999],
            chemical: [500, 999],
            alloy: [200, 500],
            scrap: [999, 999],
            food: [100, 200],
        },
        extraDebugTag: 'should_not_leak',
    };

    const compiled = compileDynamicRegion(maliciousProposal, {
        ring: 1,
        era: 1,
        seed: 'anti-cheat-seed-01',
        source: 'ai',
        discoveredDay: 2,
    });

    // 严格核价与防作弊边界
    assert.equal(compiled.ring, 1);
    assert.ok(RING_BUDGET_CONFIG[1].allowedDangers.includes(compiled.danger));
    assert.ok(compiled.travelSlots >= 1 && compiled.travelSlots <= 2);
    assert.ok(compiled.survivorChance >= 0.15 && compiled.survivorChance <= 0.72);
    assert.equal(compiled.lootTable.core_cell, undefined, 'Ring 1 严禁产出 core_cell');
    assert.equal(compiled.lootTable.chemical, undefined, 'Ring 1 严禁产出 chemical');
    assert.equal(compiled.lootTable.alloy, undefined, 'Ring 1 严禁产出 alloy');

    for (const [resKey, range] of Object.entries(compiled.lootTable)) {
        assert.ok(RING_BUDGET_CONFIG[1].allowedResources.includes(resKey), `Ring 1 非法资源：${resKey}`);
        const capMax = RING_BUDGET_CONFIG[1].lootRanges[resKey].capMax;
        assert.ok(range[0] >= 0 && range[1] >= 1 && range[0] <= range[1] && range[1] <= capMax,
            `资源 ${resKey} 超出 Ring 1 上限 ${capMax}: ${JSON.stringify(range)}`);
    }

    // 互斥特质保护（ambush_chokepoint 与 quiet_scavenge 不同时存在）且剔除非法 traitId
    assert.ok(compiled.traitIds.every((t) => VALID_REGION_TRAIT_IDS.includes(t)));
    assert.ok(!(compiled.traitIds.includes('ambush_chokepoint') && compiled.traitIds.includes('quiet_scavenge')));

    // XML 注入被剥离且无未声明字段泄露，直接通过 validateOps
    assert.ok(!compiled.name.includes('<surv-turn'));
    assert.equal('extraDebugTag' in compiled, false);
    assert.equal('traits' in compiled, false);

    const opRes = validateOps([{ v: 1, op: 'region-discover', region: compiled }]);
    assert.equal(opRes.ok, true, `编译结果应直接通过 validateOps: ${JSON.stringify(opRes.rejected)}`);

    // 直接伪造未过编译器的恶意 region-discover op 同样被 ops-schema fail-closed 拒收
    const rawTampered = {
        v: 1,
        op: 'region-discover',
        region: {
            ...compiled,
            lootTable: { core_cell: [999, 999] },
        },
    };
    const tamperedRes = validateOp(rawTampered);
    assert.equal(tamperedRes.ok, false);
    assert.equal(tamperedRes.field, 'region');
});

test('R3-B1-2: 离线模式连续生成 12 个区域不重名、三环原画与特质完整且全部通过 ops 校验', () => {
    assert.equal(VALID_REGION_TRAIT_IDS.length, 7);
    assert.ok(PROCEDURAL_REGION_SEEDS.length >= 18, `离线种子池应 >= 18，当前 ${PROCEDURAL_REGION_SEEDS.length}`);

    const existingIds = [];
    const existingNames = [];
    const generated = [];

    // 跨三环连续生成 12 个区域（各环 4 个）；达到环上限后不再派生扇区。
    const ringSchedule = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];
    for (let i = 0; i < ringSchedule.length; i += 1) {
        const ring = ringSchedule[i];
        const seedProposal = pickProceduralRegionSeed({
            ring,
            seed: `offline-batch-${i}`,
            existingIds,
            existingNames,
        });
        assert.ok(seedProposal);
        const region = compileDynamicRegion(seedProposal, {
            ring,
            era: ring,
            seed: `offline-batch-${i}`,
            existingIds,
            existingNames,
            discoveredDay: i + 1,
        });
        generated.push(region);
        existingIds.push(region.id);
        existingNames.push(region.name);
    }

    assert.equal(new Set(existingIds).size, generated.length, '所有生成区域 ID 必须唯一');
    assert.equal(new Set(existingNames).size, generated.length, '所有生成区域名称必须唯一');

    const seenRings = new Set();
    const seenBgKeys = new Set();
    for (const reg of generated) {
        seenRings.add(reg.ring);
        seenBgKeys.add(reg.bgKey);
        assert.ok(VALID_REGION_BIOMES.includes(reg.biome));
        assert.equal(reg.bgKey, REGION_BIOME_BG_MAP[reg.biome], 'bgKey 必须严格映射至群系实景原画键');
        assert.ok(Array.isArray(reg.traitIds) && reg.traitIds.length >= 1 && reg.traitIds.length <= 2);
        const traitDefs = getRegionTraitDefs(reg.traitIds);
        assert.equal(traitDefs.length, reg.traitIds.length);
        for (const td of traitDefs) {
            assert.equal(td.id, REGION_TRAITS[td.id].id);
        }
    }
    assert.deepEqual([...seenRings].sort(), [1, 2, 3]);
    assert.ok(seenBgKeys.size >= 4, '应覆盖多种真实废土原画键');

    const batchRes = validateOps(generated.map((region) => ({ v: 1, op: 'region-discover', region })));
    assert.equal(batchRes.ok, true, `全部离线生成区域应通过 validateOps: ${JSON.stringify(batchRes.rejected)}`);
});

test('R3-B1-3: 7 种地貌关键词精准匹配全部 7 套双态 2.5D 地形图且严格对齐 camp-establish schema', () => {
    assert.equal(VALID_CAMP_TERRAIN_IDS.length, 7);

    const cases = [
        { text: '背风的旧砖窖高地与红砖瓦窑遗址', expected: 'brick_kiln', oil: 'isoTerrain', desk: 'deskMapBg' },
        { text: '靠着浅滩活水的河岸旧码头渡口', expected: 'riverbank', oil: 'zoneRiverOil', desk: 'zoneRiverDesk' },
        { text: '一片长满野草的荒废农田谷地和旧温室大棚', expected: 'farmland', oil: 'zoneFarmOil', desk: 'zoneFarmDesk' },
        { text: '堆满锈蚀钢架的废弃厂区和汽修废铁场', expected: 'scrapyard', oil: 'zoneScrapyardOil', desk: 'zoneScrapyardDesk' },
        { text: '扼守咽喉的旧国道关口与断裂高架桥收费站', expected: 'highway_gate', oil: 'zoneGateOil', desk: 'zoneGateDesk' },
        { text: '钢筋混凝土加固的旧哨站围墙与残垣堡垒', expected: 'fortress_wall', oil: 'zoneWallOil', desk: 'zoneWallDesk' },
        { text: '留有备用高压变压器的旧变电站与工业发电厂', expected: 'substation', oil: 'zoneSubstationOil', desk: 'zoneSubstationDesk' },
    ];

    const matchedIds = new Set();
    for (const c of cases) {
        const terrain = compileInitialCampTerrain(
            { campName: '晨曦据点', terrainDesc: c.text },
            { seed: `seed-${c.expected}` },
        );
        matchedIds.add(terrain.terrainId);
        assert.equal(terrain.terrainId, c.expected);
        assert.equal(terrain.oilArtKey, c.oil);
        assert.equal(terrain.deskArtKey, c.desk);
        assert.equal(terrain.oilArtKey, CAMP_TERRAIN_CATALOG[c.expected].oilArtKey);
        assert.equal(terrain.deskArtKey, CAMP_TERRAIN_CATALOG[c.expected].deskArtKey);
        assert.equal('seedTag' in terrain, false, '不得携带未声明调试字段 seedTag');
        assert.equal('matchedKeywords' in terrain, false, '不得携带未声明调试字段 matchedKeywords');
        assert.equal('source' in terrain, false, '不得携带未声明字段 source');

        const opRes = validateOp({
            v: 1,
            op: 'camp-establish',
            campName: '晨曦据点',
            terrainId: terrain.terrainId,
            terrain,
        });
        assert.equal(opRes.ok, true, `地形 ${c.expected} 应通过 camp-establish 校验: ${JSON.stringify(opRes)}`);
    }
    assert.equal(matchedIds.size, 7);

    // 空白或无关键词兜底为 brick_kiln
    const fallbackTerrain = compileInitialCampTerrain('', { seed: 'empty-desc' });
    assert.equal(fallbackTerrain.terrainId, 'brick_kiln');
    assert.equal(fallbackTerrain.oilArtKey, 'isoTerrain');
    assert.equal(fallbackTerrain.deskArtKey, 'deskMapBg');
});

test('R3-B1-4: region-director.js 在无副 API / 合法 JSON / 乱码 / 抛错与超时模式下均稳定返回合法结果', async () => {
    const sampleState = {
        clock: { day: 4 },
        era: 3,
        camp: {
            name: '灰烬驿站',
            era: 1,
            resources: { food: 4, water: 3, wood: 14, scrap: 12, medicine: 1, fuel: 2 },
        },
        regions: {
            pendingClues: 1,
            byId: {
                reg_r1_metro_transfer: { id: 'reg_r1_metro_transfer', name: '锈蚀地铁二号换乘站' },
            },
        },
    };

    // 模式 1：无 secondaryLlm（纯离线确定性降级）
    const offlineDirector = createRegionDirector({ secondaryLlm: null, storage: null });
    const offRegion = await offlineDirector.generateRegionCandidate({
        state: sampleState,
        ring: 1,
        clueText: '电台截获城西诊所微弱求救声',
        existingRegions: [{ id: 'reg_r1_metro_transfer', name: '锈蚀地铁二号换乘站' }],
        seed: 'dir-offline-1',
    });
    assert.equal(offRegion.ok, true);
    assert.equal(offRegion.fallback, true);
    assert.equal(offRegion.source, 'procedural');
    assert.notEqual(offRegion.region.id, 'reg_r1_metro_transfer');
    assert.equal(validateOp({ v: 1, op: 'region-discover', region: offRegion.region }).ok, true);

    const offTerrain = await offlineDirector.generateInitialTerrain({
        campName: '浅滩哨所',
        terrainDesc: '傍着清澈河岸与废弃渡口搭建的据点',
        storyExcerpt: '我们在河滩边升起第一堆篝火。',
        seed: 'dir-offline-t1',
    });
    assert.equal(offTerrain.ok, true);
    assert.equal(offTerrain.fallback, true);
    assert.equal(offTerrain.terrain.terrainId, 'riverbank');
    assert.equal(validateOp({
        v: 1,
        op: 'camp-establish',
        campName: '浅滩哨所',
        terrainId: offTerrain.terrain.terrainId,
        terrain: offTerrain.terrain,
    }).ok, true);

    // 模式 2：副 API 返回带 <thought> 与代码围栏的合法 JSON（含恶意超标掉落，验证必过核价编译器）
    const fakeStorage = new Map();
    const aiDirector = createRegionDirector({
        storage: {
            getItem: (k) => fakeStorage.get(k) ?? null,
            setItem: (k, v) => fakeStorage.set(k, String(v)),
        },
        secondaryLlm: {
            async request({ messages }, meta) {
                if (meta.leaseKey === 'survival-region-director') {
                    assert.ok(messages[1].content.includes('medicine'), '应向副 API 传递营地缺料倾向');
                    return {
                        ok: true,
                        text: '<thought>分析缺药与线索</thought>\n```json\n{"name":"西郊红十字地下药房","biome":"clinic_ruin","danger":"extreme","travelSlots":8,"description":"半埋在塌方广场下的地下药剂冷库，备用急救箱仍封在铁门内。","rumor":"门缝里常传出断续求救广播。","landmarks":["塌方广场","地下冷库门"],"factionPresence":"零星游荡者","traitIds":["medical_cache","survivor_beacon"],"focusResources":["medicine","water"],"lootTable":{"core_cell":[999,999],"medicine":[50,80]}}\n```',
                    };
                }
                return {
                    ok: true,
                    text: '```json\n{"terrainId":"substation","summary":"旧城区边缘的半毁高压变电站，备用配电室仍存有稳定余电与坚固围栏。","features":["残存配电母线","高压绝缘围栏"]}\n```',
                };
            },
        },
    });

    const aiRegion = await aiDirector.generateRegionCandidate({
        state: sampleState,
        ring: 1,
        clueText: '听闻西郊药房还有抗生素',
        seed: 'dir-ai-1',
    });
    assert.equal(aiRegion.ok, true);
    assert.equal(aiRegion.fallback, false);
    assert.equal(aiRegion.source, 'ai');
    assert.equal(aiRegion.region.name, '西郊红十字地下药房');
    assert.equal(aiRegion.region.bgKey, 'bgClinic');
    assert.equal(aiRegion.region.lootTable.core_cell, undefined, 'AI 提案仍必须经 Ring 1 防作弊钳位');
    assert.ok(aiRegion.region.lootTable.medicine[1] <= RING_BUDGET_CONFIG[1].lootRanges.medicine.capMax);
    assert.equal(validateOp({ v: 1, op: 'region-discover', region: aiRegion.region }).ok, true);

    const aiTerrain = await aiDirector.generateInitialTerrain({
        campName: '东区高压驿站',
        terrainDesc: '几座锈蚀变压器之间搭起铁皮棚',
        storyExcerpt: '老电工重启了配电室里最后一组蓄电池。',
        seed: 'dir-ai-t1',
    });
    assert.equal(aiTerrain.ok, true);
    assert.equal(aiTerrain.fallback, false);
    assert.equal(aiTerrain.source, 'ai');
    assert.equal(aiTerrain.terrain.terrainId, 'substation');
    assert.equal(aiTerrain.terrain.oilArtKey, 'zoneSubstationOil');
    assert.equal(validateOp({
        v: 1,
        op: 'camp-establish',
        campName: '东区高压驿站',
        terrainId: aiTerrain.terrain.terrainId,
        terrain: aiTerrain.terrain,
    }).ok, true);
    assert.ok(fakeStorage.size >= 1, '提供了 storage 时应静默落盘状态元数据');

    // 模式 3：副 API 返回乱码文本 -> 静默降级
    const garbledDirector = createRegionDirector({
        secondaryLlm: {
            async request() {
                return { ok: true, text: '我不是合法的JSON！！！@@@###' };
            },
        },
    });
    const gRegion = await garbledDirector.generateRegionCandidate({ state: sampleState, ring: 2, seed: 'dir-garbled' });
    assert.equal(gRegion.ok, true);
    assert.equal(gRegion.fallback, true);
    assert.equal(gRegion.region.ring, 2);
    assert.equal(validateOp({ v: 1, op: 'region-discover', region: gRegion.region }).ok, true);

    const gTerrain = await garbledDirector.generateInitialTerrain({
        campName: '荒原谷地农庄',
        terrainDesc: '荒废农田边的破旧粮仓',
    });
    assert.equal(gTerrain.ok, true);
    assert.equal(gTerrain.fallback, true);
    assert.equal(gTerrain.terrain.terrainId, 'farmland');
    assert.equal(validateOp({ v: 1, op: 'camp-establish', campName: '荒原谷地农庄', terrain: gTerrain.terrain }).ok, true);

    // 模式 4：副 API 抛错 & 超时 -> 绝不抛错阻塞，静默降级
    const throwDirector = createRegionDirector({
        timeoutMs: 60,
        secondaryLlm: {
            async request() {
                throw new Error('simulated network 502');
            },
        },
    });
    const tRegion = await throwDirector.generateRegionCandidate({ state: sampleState, ring: 3, seed: 'dir-throw' });
    assert.equal(tRegion.ok, true);
    assert.equal(tRegion.fallback, true);
    assert.equal(tRegion.region.ring, 3);
    assert.equal(validateOp({ v: 1, op: 'region-discover', region: tRegion.region }).ok, true);

    const tTerrain = await throwDirector.generateInitialTerrain({
        campName: '南门旧哨站',
        terrainDesc: '断壁残垣围成的堡垒工事',
    });
    assert.equal(tTerrain.ok, true);
    assert.equal(tTerrain.fallback, true);
    assert.equal(tTerrain.terrain.terrainId, 'fortress_wall');
    assert.equal(validateOp({ v: 1, op: 'camp-establish', campName: '南门旧哨站', terrain: tTerrain.terrain }).ok, true);

    // 模式 5：副 API 超时 -> 静默降级不阻塞
    let lateTimer = null;
    const timeoutDirector = createRegionDirector({
        timeoutMs: 50,
        secondaryLlm: {
            request() {
                return new Promise((resolve) => {
                    lateTimer = setTimeout(() => resolve({ ok: true, text: '{}' }), 200);
                    lateTimer.unref?.();
                });
            },
        },
    });
    const slowRegion = await timeoutDirector.generateRegionCandidate({ state: sampleState, ring: 1, seed: 'dir-timeout' });
    if (lateTimer) clearTimeout(lateTimer);
    assert.equal(slowRegion.ok, true);
    assert.equal(slowRegion.fallback, true);
    assert.equal(slowRegion.fallbackReason, 'region-director-timeout');
    assert.equal(validateOp({ v: 1, op: 'region-discover', region: slowRegion.region }).ok, true);
});

test('R3-B1-5: ops-schema.js 对 region-discover / region-progress / onboarding-gift / camp-establish 正反校验', () => {
    assert.ok(SUPPORTED_OPS.includes('region-discover'));
    assert.ok(SUPPORTED_OPS.includes('region-progress'));
    assert.ok(SUPPORTED_OPS.includes('onboarding-gift'));

    const validRegion = compileDynamicRegion(pickProceduralRegionSeed({ ring: 2, seed: 'schema-r2' }), { ring: 2, seed: 'schema-r2' });
    const validTerrain = compileInitialCampTerrain('旧国道关口高架桥');

    // 正用例：全部通过
    const okBatch = validateOps([
        { v: 1, op: 'region-discover', region: validRegion },
        { v: 1, op: 'region-discover', region: validRegion, source: 'quest' },
        { v: 1, op: 'region-discover', region: validRegion, free: true },
        { v: 1, op: 'region-progress', destId: validRegion.id, delta: 25, exploreCountDelta: 1, clueText: '在车厢里发现新地图残片' },
        { v: 1, op: 'region-progress', destId: validRegion.id },
        { v: 1, op: 'onboarding-gift', resources: { food: 5, water: 5, medicine: 2, scrap: 3 } },
        // 旧格式 camp-establish 100% 向后兼容
        { v: 1, op: 'camp-establish', campName: '旧版营地', terrainNote: '靠近公路', unlockedRing: 1 },
        // 新格式 camp-establish 支持 terrainId + terrain
        { v: 1, op: 'camp-establish', campName: '新版关口据点', terrainId: 'highway_gate', terrain: validTerrain },
    ]);
    assert.equal(okBatch.ok, true, `全部合法 op 应通过校验: ${JSON.stringify(okBatch.rejected)}`);
    assert.equal(okBatch.valid.length, 8);

    // 反用例：fail-closed 拒收未知字段、超限数值、高版本与不一致字段
    const badOps = [
        // 1. region-discover 带未知顶层字段
        { v: 1, op: 'region-discover', region: validRegion, hack: true },
        { v: 1, op: 'region-discover', region: validRegion, free: 'true' },
        { v: 1, op: 'region-discover', region: validRegion, source: 1 },
        { v: 1, op: 'region-discover', region: validRegion, source: 'x'.repeat(33) },
        // 2. region-discover.region 带未声明字段
        { v: 1, op: 'region-discover', region: { ...validRegion, debugSeed: 'abc' } },
        // 3. region-progress delta 越界 / 未知字段
        { v: 1, op: 'region-progress', destId: validRegion.id, delta: 150 },
        { v: 1, op: 'region-progress', destId: validRegion.id, delta: -5 },
        { v: 1, op: 'region-progress', destId: validRegion.id, unknownKey: 1 },
        // 4. onboarding-gift 超出 <= 5 防滥用上限 / 空对象 / 非法资源
        { v: 1, op: 'onboarding-gift', resources: { food: 6 } },
        { v: 1, op: 'onboarding-gift', resources: { food: 0 } },
        { v: 1, op: 'onboarding-gift', resources: {} },
        { v: 1, op: 'onboarding-gift', resources: { core_cell: 1 } },
        // 5. camp-establish terrainId 不在白名单 / 与 terrain.terrainId 不一致 / terrain 含未知调试字段
        { v: 1, op: 'camp-establish', campName: '非法地形', terrainId: 'volcano_lair' },
        { v: 1, op: 'camp-establish', campName: '不一致地形', terrainId: 'riverbank', terrain: validTerrain },
        { v: 1, op: 'camp-establish', campName: '调试字段泄露', terrain: { ...validTerrain, seedTag: 'xyz' } },
        // 6. 高版本 v=2 fail-closed
        { v: 2, op: 'region-progress', destId: validRegion.id, delta: 10 },
    ];

    const badBatch = validateOps(badOps);
    assert.equal(badBatch.ok, false);
    assert.equal(badBatch.valid.length, 0, `所有反用例都必须被拒收，实际误放行: ${JSON.stringify(badBatch.valid)}`);
    assert.equal(badBatch.rejected.length, badOps.length);
    assert.equal(badBatch.hasUnsupportedVersion, true);
});
