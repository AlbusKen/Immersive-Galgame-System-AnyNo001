import test from 'node:test';
import assert from 'node:assert/strict';

import {
    WASTELAND_CONCEPT_SLOTS,
    recallCampMemories,
    tokenizeMemoryText,
} from '../src/survival/camp-memory-recall.js';
import {
    ALLOWED_DIRECTOR_RESOURCES,
    buildDirectorPromptMessages,
    sanitizeDirectorEvent,
} from '../src/survival/camp-event-director.js';
import {
    buildChatterPromptMessages,
    buildContextualFallbackChatterPool,
    computeChatterStateSignature,
} from '../src/survival/camp-chatter-director.js';

function makeV2CampState({
    day = 18,
    slot = 1,
    customBuildings = true,
    gridOverloaded = true,
    weather = null,
    zeitgeist = 'iron_curtain',
    outposts = true,
    megaproject = true,
    master = true,
} = {}) {
    return {
        clock: { day, slot, slotName: slot < 2 ? '白天' : '夜晚' },
        camp: {
            established: true,
            name: '灰烬窑堡',
            morale: 64,
            defense: 32,
            resources: {
                food: 24,
                water: 22,
                wood: 18,
                scrap: 20,
                medicine: 6,
                power: 8,
                fuel: 10,
                ration: 6,
                alloy: 5,
                component: 7,
                chemical: 4,
                core_cell: 2,
                scrip: 45,
            },
            lots: {
                'lot-core': { id: 'lot-core', building: { buildingId: 'hearth', level: 2 } },
                ...(customBuildings ? {
                    'lot-custom-1': {
                        id: 'lot-custom-1',
                        powerEnabled: true,
                        building: { buildingId: 'custom_ktv_01', level: 1, isCustom: true },
                    },
                } : {}),
            },
            grid: {
                capacityKw: gridOverloaded ? 14 : 28,
                loadKw: gridOverloaded ? 22 : 16,
                overloaded: gridOverloaded,
                blackout: false,
            },
            noise: { noiseLevel: 44, tier: 'loud', label: '工业喧嚣' },
        },
        customRegistry: customBuildings ? {
            buildings: {
                custom_ktv_01: { id: 'custom_ktv_01', name: '废土铁皮KTV', noise: 18, powerDrawKw: 6 },
                custom_bath_02: { id: 'custom_bath_02', name: '余热铁皮澡堂', noise: 4, powerDrawKw: 3 },
            },
        } : { buildings: {} },
        weather: weather || { id: 'acid_rain', name: '强酸雨季', ambientTemp: 10 },
        tech: { era: 2, zeitgeist },
        diplomacy: {
            settlements: {
                rust_station: { id: 'rust_station', name: '铁锈驿站', reputation: 35, tier: '友善' },
                ash_coop: { id: 'ash_coop', name: '灰岭农社', reputation: 18, tier: '中立' },
            },
        },
        outposts: outposts ? {
            byId: {
                op_bridge: { id: 'op_bridge', name: '高架桥前哨', status: 'active', convoyStatus: 'returning' },
            },
        } : { byId: {} },
        megaproject: megaproject ? { id: 'geothermal_dome', name: '地热穹顶', stage: 2, maxStage: 4 } : null,
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', roleTitle: '营长', wounds: [] },
                m1: {
                    id: 'm1',
                    name: '老陶',
                    status: 'member',
                    roleTitle: '泥瓦木工老手',
                    masterTitle: master ? '精密机床大师' : '',
                    dims: { 好感: 42, 信任: 50 },
                    wounds: [],
                },
                m2: {
                    id: 'm2',
                    name: '苏禾',
                    status: 'member',
                    roleTitle: '流浪草药师',
                    dims: { 好感: 38, 信任: 46 },
                    wounds: [],
                },
            },
        },
        expeditions: { byId: {} },
        raids: { byId: {} },
        events: { byId: {} },
        quests: { byId: {} },
        chronicles: [],
    };
}

test('Phase 5B: WASTELAND_CONCEPT_SLOTS upgrades from 18 to 22 slots and accurately recalls 2.0 chronicles', () => {
    assert.equal(WASTELAND_CONCEPT_SLOTS.length, 22);
    const ids = new Set(WASTELAND_CONCEPT_SLOTS.map((s) => s.id));
    for (const legacyId of [
        'water', 'food', 'medical', 'wood', 'scrap', 'power', 'defense', 'raid',
        'conflict', 'bond', 'recruit', 'expedition', 'trader', 'fire', 'weather',
        'morale', 'quest', 'arsenal',
    ]) {
        assert.equal(ids.has(legacyId), true, `legacy slot must be preserved: ${legacyId}`);
    }
    for (const newId of ['custom_inventions', 'industry_grid', 'regional_diplomacy', 'council_megaproject']) {
        assert.equal(ids.has(newId), true, `new 2.0 slot must exist: ${newId}`);
    }

    assert.ok(tokenizeMemoryText('昨晚废土ktv隔音棉被刚装好').slots.includes('custom_inventions'));
    assert.ok(tokenizeMemoryText('配电箱电网过载跳闸了').slots.includes('industry_grid'));
    assert.ok(tokenizeMemoryText('铁锈驿站商队签了新合同').slots.includes('regional_diplomacy'));
    assert.ok(tokenizeMemoryText('营火议会表决重工铁幕与地热穹顶奇迹').slots.includes('council_megaproject'));

    const state = makeV2CampState();
    const chronicles = [
        { id: 'c_fill_1', day: 2, title: '日常整理', overview: '清点了仓库杂物并修补篱笆。', salience: 'low' },
        { id: 'c_fill_2', day: 4, title: '例行巡检', overview: '绕外墙巡视一圈，周边并无异动。', salience: 'low' },
        { id: 'c_fill_3', day: 6, title: '清扫院落', overview: '把旧砖窑外围的落灰扫净。', salience: 'low' },
        { id: 'c_fill_4', day: 8, title: '晾晒被褥', overview: '趁午间风小把床铺晒了一遍。', salience: 'low' },
        { id: 'c_fill_5', day: 10, title: '修补屋檐', overview: '钉紧了几块松动的木瓦。', salience: 'low' },
        {
            id: 'c_inv',
            day: 12,
            title: '自创蓝图落地',
            overview: '老陶照着工程蓝图改装出废土铁皮歌厅，棉被隔音板贴满铁墙。',
            salience: 'high',
        },
        {
            id: 'c_grid',
            day: 14,
            title: '工业区跳闸事故',
            overview: '炼钢工单负荷过高导致直流电网过载停电，烧断两根主保险丝。',
            salience: 'high',
        },
        {
            id: 'c_dip',
            day: 15,
            title: '商队补给协议',
            overview: '铁锈驿站派改装车队送来货单，与高架桥前哨签下长期贸易合同。',
            salience: 'high',
        },
        {
            id: 'c_mega',
            day: 16,
            title: '议会推进奇迹',
            overview: '营火议会敲定重工铁幕派思潮，工种大师带队启动地热穹顶二期。',
            salience: 'high',
        },
    ];

    const r1 = recallCampMemories({ mode: 'main', queryText: 'KTV创意发明蓝图怎么样了', state, stateChronicles: chronicles, limit: 2 });
    assert.ok(r1.diagnostics.querySlots.includes('custom_inventions'));
    assert.equal(r1.entries[0]?.id, 'c_inv', 'custom_inventions slot must rank custom blueprint chronicle first');

    const r2 = recallCampMemories({ mode: 'main', queryText: '停电维修和燃料供暖噪音问题', state, stateChronicles: chronicles, limit: 2 });
    assert.ok(r2.diagnostics.querySlots.includes('industry_grid'));
    assert.equal(r2.entries[0]?.id, 'c_grid', 'industry_grid slot must rank grid accident chronicle first');

    const r3 = recallCampMemories({ mode: 'main', queryText: '灰岭农社聚落声望与补给线车队', state, stateChronicles: chronicles, limit: 2 });
    assert.ok(r3.diagnostics.querySlots.includes('regional_diplomacy'));
    assert.equal(r3.entries[0]?.id, 'c_dip', 'regional_diplomacy slot must rank diplomacy chronicle first');

    const r4 = recallCampMemories({ mode: 'main', queryText: '派系奇迹工程电台塔和大师进度', state, stateChronicles: chronicles, limit: 2 });
    assert.ok(r4.diagnostics.querySlots.includes('council_megaproject'));
    assert.equal(r4.entries[0]?.id, 'c_mega', 'council_megaproject slot must rank megaproject chronicle first');
});

test('Phase 5B: camp-event-director supports all v2 resources whitelist, keeps clamping & free choice, and injects 2.0 prompt context only when present', () => {
    for (const resId of [
        'food', 'water', 'wood', 'scrap', 'medicine', 'power',
        'fuel', 'ration', 'alloy', 'component', 'chemical', 'core_cell', 'scrip',
    ]) {
        assert.ok(ALLOWED_DIRECTOR_RESOURCES.includes(resId), `missing v2 resource in whitelist: ${resId}`);
    }

    const state = makeV2CampState();
    const cleaned = sanitizeDirectorEvent({
        kind: 'anomaly',
        title: '废土铁皮KTV烧断保险丝',
        storyLead: '入夜后废土铁皮KTV的高音音响飙到顶峰，老陶刚推上电闸就听见配电箱啪地冒起青烟，整片工坊跟着暗了下来。',
        npcName: '老陶',
        choices: [
            {
                id: 'c1',
                label: '用精密零件抢修稳压',
                desc: '投入零件与燃料稳住电网',
                outcomeText: '老陶焊好稳压桥，KTV 灯光重新亮起，大伙齐声叫好。',
                cost: { component: 99, fuel: 2, forbidden_gold: 5 },
                effects: {
                    resources: { alloy: 15, scrip: 4, core_cell: 1, forbidden_gem: 9 },
                    morale: 20,
                    favorDelta: 30,
                },
            },
            {
                id: 'c2',
                label: '用化学稳压剂和军粮安抚',
                desc: '消耗化学剂并给值守发战备口粮',
                outcomeText: '大伙啃着压缩口粮轮流抢修，很快恢复供电。',
                cost: { chemical: 2, ration: 1 },
                effects: { resources: { chemical: -1, ration: 2 }, morale: 3 },
            },
        ],
    }, state, { generatedDay: 18, index: 0 });

    assert.ok(cleaned, 'v2 event must pass sanitization');
    // 校验 12+ v2 资源被接受且严格钳位，非法键被剔除
    assert.equal(cleaned.choices[0].cost.component, 6, 'cost must be clamped to max 6');
    assert.equal(cleaned.choices[0].cost.fuel, 2);
    assert.equal(cleaned.choices[0].cost.forbidden_gold, undefined, 'non-whitelist resource must be stripped');
    assert.equal(cleaned.choices[0].effects.resources.alloy, 8, 'resource reward must be clamped to max 8');
    assert.equal(cleaned.choices[0].effects.resources.scrip, 4);
    assert.equal(cleaned.choices[0].effects.resources.core_cell, 1);
    assert.equal(cleaned.choices[0].effects.resources.forbidden_gem, undefined);
    assert.equal(cleaned.choices[0].effects.morale, 8, 'morale must be clamped');
    assert.equal(cleaned.choices[0].effects.favorDelta, 12, 'favorDelta must be clamped');
    // 强制保底至少 1 个零消耗选项（c2 原有 cost，被保底置空）
    assert.deepEqual(cleaned.choices[1].cost, {}, 'must enforce at least one zero-cost fallback choice');

    // 完整 2.0 状态应注入自定义设施/电网/气候/噪音/思潮/聚落/前哨/奇迹/大师
    const msgsV2 = buildDirectorPromptMessages({ state, count: 2 });
    const sysText = msgsV2[0].content;
    const userText = msgsV2[1].content;
    assert.ok(sysText.includes('fuel / ration / alloy / component / chemical / core_cell / scrip'));
    assert.ok(userText.includes('废土铁皮KTV'));
    assert.ok(userText.includes('电网过载跳闸风险'));
    assert.ok(userText.includes('强酸雨季'));
    assert.ok(userText.includes('工业喧嚣'));
    assert.ok(userText.includes('重工铁幕派'));
    assert.ok(userText.includes('铁锈驿站'));
    assert.ok(userText.includes('高架桥前哨'));
    assert.ok(userText.includes('地热穹顶'));
    assert.ok(userText.includes('精密机床大师'));

    // 精简 v1 状态应优雅省略 2.0 区块
    const minimalV1 = {
        clock: { day: 3, slot: 0, slotName: '清晨' },
        camp: { established: true, name: '旧砖窑', morale: 60, defense: 5, resources: { food: 20, water: 20 }, lots: {} },
        survivors: { byId: { lead: { id: 'lead', name: '林野', status: 'member' } } },
        expeditions: { byId: {} },
        raids: { byId: {} },
    };
    const msgsV1 = buildDirectorPromptMessages({ state: minimalV1, count: 2 });
    assert.equal(msgsV1[1].content.includes('自定义设施：'), false);
    assert.equal(msgsV1[1].content.includes('能源与环境：'), false);
    assert.equal(msgsV1[1].content.includes('战略格局：'), false);
});

test('Phase 5B: camp-chatter-director signature & contextual fallback pool dynamically reflect custom facilities, grid overload, seasons, masters, convoys, and zeitgeist', () => {
    const base = makeV2CampState({
        day: 18,
        customBuildings: false,
        gridOverloaded: false,
        weather: { id: 'ash_mist', name: '常温灰雾' },
        zeitgeist: '',
        outposts: false,
        megaproject: false,
        master: false,
    });
    const sigBase = computeChatterStateSignature(base);

    const withKtv = makeV2CampState({
        day: 18,
        customBuildings: true,
        gridOverloaded: true,
        weather: { id: 'deep_freeze', name: '极寒冻潮', ambientTemp: -18 },
        zeitgeist: 'oasis_symbiosis',
        outposts: true,
        megaproject: true,
        master: true,
    });
    const sigKtv = computeChatterStateSignature(withKtv);
    assert.notEqual(sigBase, sigKtv, 'chatter signature must change when 2.0 camp state changes');
    assert.ok(sigKtv.includes('|cf1:废土铁皮KTV|'));
    assert.ok(sigKtv.includes('|govl|'));
    assert.ok(sigKtv.includes('|wxdeep_freeze|'));
    assert.ok(sigKtv.includes('|zoasis_symbiosis'));

    const pool = buildContextualFallbackChatterPool(withKtv);
    const leadLines = pool.solo.lead || [];
    const allSoloText = leadLines.join('\n');
    assert.ok(allSoloText.includes('废土铁皮KTV') && /抢麦|跑调|吼两嗓子/.test(allSoloText), `expected KTV chatter in: ${allSoloText}`);
    assert.ok(allSoloText.includes('电网又过载跳闸'), `expected grid overload chatter in: ${allSoloText}`);
    assert.ok(allSoloText.includes('极寒季'), `expected deep_freeze chatter in: ${allSoloText}`);
    assert.ok(allSoloText.includes('工坊大师'), `expected workshop master chatter in: ${allSoloText}`);
    assert.ok(allSoloText.includes('前哨补给车队'), `expected convoy chatter in: ${allSoloText}`);
    assert.ok(pool.pairs.some((p) => p.lineA.includes('废土铁皮KTV') || p.lineB.includes('跑调') || p.lineA.includes('抢麦')));
    assert.ok(pool.pairs.some((p) => p.lineA.includes('跳闸')));

    // 酸雨季切换校验
    const acidState = makeV2CampState({
        day: 20,
        customBuildings: false,
        gridOverloaded: false,
        weather: { id: 'acid_rain', name: '强酸雨季' },
        zeitgeist: 'iron_curtain',
        outposts: false,
        megaproject: false,
        master: false,
    });
    const acidPool = buildContextualFallbackChatterPool(acidState);
    assert.ok((acidPool.solo.lead || []).some((l) => l.includes('酸雨')), 'expected acid_rain chatter');

    // 副 API 提示词注入基地生态摘要
    const chatterMsgs = buildChatterPromptMessages({ state: withKtv });
    assert.ok(chatterMsgs[1].content.includes('废土铁皮KTV'));
    assert.ok(chatterMsgs[1].content.includes('电网:过载跳闸'));
    assert.ok(chatterMsgs[1].content.includes('极寒冻潮'));
});
