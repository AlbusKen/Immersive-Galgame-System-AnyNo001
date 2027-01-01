import test from 'node:test';
import assert from 'node:assert/strict';

import {
    appendChronicleEntry,
    extractAcuChroniclesFromTables,
    inferChronicleSalience,
    trimLedgerTimeline,
    recallCampMemories,
    recallChroniclesForNpc,
} from '../src/survival/camp-chronicles.js';
import {
    CORPUS_CACHE_MAX,
    RRF_K,
    buildWeightedQuery,
    clearRecallCorpusCache,
    computeGraphSourceHubDamp,
    getRecallCorpusCacheSize,
} from '../src/survival/camp-memory-recall.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';

function makeMockState(day = 18) {
    return {
        clock: { day, slotName: '黄昏' },
        camp: { name: '灰烬避难所' },
        survivors: {
            byId: {
                lead: { id: 'lead', name: '沈青禾', roleTitle: '营长', status: 'member' },
                luo: { id: 'luo', name: '罗川', roleTitle: '机械师', status: 'member' },
                aming: { id: 'aming', name: '阿明', roleTitle: '拾荒者', status: 'member' },
                suqing: { id: 'suqing', name: '苏晴', roleTitle: '医护', status: 'member' },
            },
        },
        chronicles: [],
    };
}

const MOCK_CONFIG = {
    buildings: [
        { id: 'hearth', name: '营地火塘' },
        { id: 'well', name: '滤水塔' },
        { id: 'clinic', name: '医疗棚' },
        { id: 'wall', name: '加固围墙' },
    ],
    destinations: [
        { id: 'old_clinic', name: '旧诊所' },
        { id: 'highway', name: '旧国道' },
        { id: 'gas_station', name: '废弃加油站' },
    ],
    resources: [
        { id: 'wood', name: '木材' },
        { id: 'food', name: '口粮' },
        { id: 'scrap', name: '废铁' },
        { id: 'medicine', name: '药品' },
    ],
};

test('1. 同义词槽与 BM25F：口语问“喝水的东西还漏水吗”能精准命中“储水装置渗漏”纪要', () => {
    const state = makeMockState(14);
    appendChronicleEntry(state, {
        id: 'chr_water',
        kind: 'event',
        day: 3,
        title: '第3天·蓄水装置接头渗漏',
        overview: '滤水塔旁储水装置接头松动渗漏，罗川连夜焊补水泵才保住饮用水。',
        details: '罗川用废铁与防潮垫封住渗水接口，避免了营地断水危机。',
        impact: '废铁 -2｜保住滤水塔水源',
        participants: ['罗川'],
        location: '滤水塔',
        tags: ['突发抉择'],
    });
    for (let d = 4; d <= 13; d += 1) {
        appendChronicleEntry(state, {
            id: `chr_daily_${d}`,
            kind: 'interaction',
            day: d,
            title: `第${d}天·与罗川整理建材`,
            overview: `罗川在工棚清点木材与废铁库存，顺手加固了几块棚顶铁皮。`,
            details: '例行检修与清理通道，没有特别状况。',
            participants: ['罗川'],
            location: '工棚',
        });
    }

    const res = recallChroniclesForNpc({
        mode: 'npc',
        queryText: '上次修的那个喝水的东西还漏水吗？',
        target: state.survivors.byId.luo,
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });

    assert.ok(res.entries.length > 0);
    assert.ok(res.entries.slice(0, 2).some((e) => e.id === 'chr_water'), '储水装置渗漏应进入前 2 召回');
    assert.ok(res.diagnostics.querySlots.includes('water'), '应识别 water 语义槽');
});

test('2. 显著度保底槽：25 条日常搬砖刷屏后，第 3 天的宿怨/冲突依然保底召回', () => {
    const state = makeMockState(19);
    appendChronicleEntry(state, {
        id: 'chr_grudge',
        kind: 'event',
        day: 3,
        title: '第3天·强行扣粮引发冲突',
        overview: '为救重伤员强行没收阿明的备用口粮，阿明当场翻脸心怀怨恨。',
        details: '阿明摔掉饭盒撂下狠话，虽未当场离队但从此对营长心存结仇裂痕。',
        impact: '阿明好感暴跌｜结仇隐患',
        participants: ['阿明'],
        location: '灰烬避难所',
        tags: ['宿敌', '冲突'],
    });
    for (let d = 4; d <= 18; d += 1) {
        appendChronicleEntry(state, {
            id: `chr_chore_${d}_a`,
            kind: 'interaction',
            day: d,
            title: `第${d}天·阿明巡逻守夜`,
            overview: `阿明在围墙边正常守夜巡逻，风平浪静。`,
            details: '换岗交接一切正常，无异常动静。',
            participants: ['阿明'],
            location: '加固围墙',
        });
        appendChronicleEntry(state, {
            id: `chr_chore_${d}_b`,
            kind: 'note',
            day: d,
            title: `第${d}天·阿明搬运木头`,
            overview: `阿明帮忙把木材码放在棚屋南侧。`,
            participants: ['阿明'],
            location: '灰烬避难所',
            source: 'camp-craft',
        });
    }

    const res = recallChroniclesForNpc({
        mode: 'npc',
        queryText: '阿明，今晚你去北墙独自守夜吧。',
        target: state.survivors.byId.aming,
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });

    const hit = res.entries.find((e) => e.id === 'chr_grudge');
    assert.ok(hit, '第 3 天的扣粮结仇必须保底召回，不可被 30 条日常刷掉');
    assert.equal(hit._recallMeta.slot, 'anchor', '应由 anchor 保底槽召回');
    assert.equal(hit.salience, 'milestone');
});

test('3. 分层淘汰：165 条未总结纪要全保留，全部归档后保留 140 条且早期 milestone 一条不丢', () => {
    const state = makeMockState(45);
    const milestoneIds = [];
    for (let i = 1; i <= 5; i += 1) {
        const id = `chr_ms_${i}`;
        milestoneIds.push(id);
        appendChronicleEntry(state, {
            id,
            kind: i === 5 ? 'raid' : 'event',
            day: i,
            title: `第${i}天·重要里程碑事件${i}`,
            overview: i === 1 ? '正式建营灰烬避难所，点亮第一座火塘。' : `第${i}天完成关键招募与满月破围筹备。`,
            tags: ['里程碑'],
        });
    }
    for (let i = 6; i <= 165; i += 1) {
        appendChronicleEntry(state, {
            id: `chr_fill_${i}`,
            kind: 'note',
            day: Math.min(45, Math.ceil(i / 4)),
            title: `第${i}次日常战备整理`,
            overview: `整理营地物资批次 #${i}。`,
            source: 'camp-craft',
        });
    }

    trimLedgerTimeline(state);
    assert.equal(state.chronicles.length, 165);
    assert.deepEqual(state.chronicles.map(c => c.id),
        [...milestoneIds, ...Array.from({ length: 160 }, (_, i) => `chr_fill_${i + 6}`)]);
    state.ledgerCursor = { through: 165 };
    trimLedgerTimeline(state);
    assert.equal(state.chronicles.length, 140);
    for (const id of milestoneIds) {
        assert.ok(state.chronicles.some((c) => c.id === id), `早期里程碑 ${id} 绝不能被淘汰`);
    }
    assert.equal(inferChronicleSalience(state.chronicles.find((c) => c.id === 'chr_ms_1')), 'milestone');
});

test('4. 近 2 轮上下文指代补全：本轮只问“那件事她好点了吗”也能拉出上轮提及的旧诊所伤员', () => {
    const state = makeMockState(16);
    appendChronicleEntry(state, {
        id: 'chr_clinic_rescue',
        kind: 'expedition',
        day: 5,
        title: '第5天·旧诊所救出重伤员苏晴',
        overview: '沈青禾在旧诊所废墟里救出腿部重伤的医护苏晴，并用绷带止血背回营地。',
        details: '途中遭遇游荡者拦截，靠医疗棚急救包稳住伤势，苏晴正式入营。',
        impact: '苏晴正式入营｜药品 -2',
        participants: ['沈青禾', '苏晴'],
        location: '旧诊所',
        tags: ['主角亲征', '入营'],
    });
    appendChronicleEntry(state, {
        id: 'chr_scrap_run',
        kind: 'expedition',
        day: 15,
        title: '第15天·旧国道搜刮废铁',
        overview: '罗川在旧国道拆解废弃卡车带回大量废铁。',
        participants: ['罗川'],
        location: '旧国道',
    });

    const res = recallChroniclesForNpc({
        mode: 'main',
        queryText: '那件事后来怎么样了？她伤好点了吗？',
        recentTurns: [
            '沈青禾：我们前阵子在旧诊所救回来的苏晴，最近一直在医疗棚休息。',
        ],
        state,
        config: MOCK_CONFIG,
        limit: 4,
    });

    assert.ok(res.entries.some((e) => e.id === 'chr_clinic_rescue'), '借助近轮指代补全应召回旧诊所救治苏晴纪要');
});

test('5. 跨源融合 + ACU 天数解析 + 去重：老 ACU 第 2 天行不会白嫖满分新近度且重复项去重', () => {
    const state = makeMockState(20);
    appendChronicleEntry(state, {
        id: 'chr_day18',
        kind: 'expedition',
        day: 18,
        title: '第18天·废弃加油站搜刮',
        overview: '罗川带队搜查废弃加油站，带回蓄电池与柴油。',
        details: '在加油站仓库找到完好的蓄电池与零件箱，安全返营。',
        participants: ['罗川'],
        location: '废弃加油站',
    });
    const acuTables = {
        sheet_summary: {
            name: '纪要表',
            content: [
                ['row_id', '时间', '概要', '经过详情', '编码索引'],
                ['1', '第2天', '第2天整理旧砖窑', '初建据点时清理旧砖窑碎砖。', 'AM0001'],
                ['2', '第18天', '罗川带队搜查废弃加油站，带回蓄电池与柴油。', '在加油站仓库找到完好的蓄电池与零件箱，安全返营。', 'AM0002'],
            ],
        },
    };

    const parsedAcu = extractAcuChroniclesFromTables(acuTables);
    assert.equal(parsedAcu[0].day, 2, 'ACU 表应解析出真实天数第 2 天');
    assert.equal(parsedAcu[1].day, 18, 'ACU 表应解析出真实天数第 18 天');

    const res = recallChroniclesForNpc({
        mode: 'npc',
        queryText: '加油站带回的电池怎么样了？',
        target: state.survivors.byId.luo,
        state,
        config: MOCK_CONFIG,
        acuTableData: acuTables,
        limit: 5,
    });

    const gasHits = res.entries.filter((e) => `${e.overview}${e.details}`.includes('废弃加油站'));
    assert.equal(gasHits.length, 1, '生存账本与 ACU 表中高度重复的加油站纪要应去重为 1 条');
    assert.equal(res.entries[0].id, 'chr_day18', '应优先保留信息完整且最新的记录');
});

test('6. 主线降噪与探险严格隔离：主线无意义短句不塞垃圾，亲征不泄漏无关留守人员私聊', () => {
    const state = makeMockState(12);
    appendChronicleEntry(state, {
        id: 'chr_suqing_secret',
        kind: 'interaction',
        day: 11,
        title: '第11天·与苏晴火塘私聊',
        overview: '苏晴在营地火塘边聊起灾变前在医院当值夜班的回忆。',
        details: '苏晴说自己一直留着一枚旧怀表作为念想。',
        participants: ['苏晴'],
        location: '营地火塘',
    });
    appendChronicleEntry(state, {
        id: 'chr_old_clinic_ambush',
        kind: 'expedition',
        day: 6,
        title: '第6天·旧诊所遭遇伏击',
        overview: '沈青禾与罗川在旧诊所二楼拐角差点中铁锈帮伏击，靠破片雷突围。',
        details: '二楼药房暗门后藏着铁锈帮探子，罗川掩护撤离。',
        participants: ['沈青禾', '罗川'],
        location: '旧诊所',
        tags: ['遇险突围'],
    });

    // 探险模式：仅沈青禾 + 罗川前往旧诊所 -> 召回旧诊所伏击，绝不召回留守苏晴的私聊
    const expRes = recallChroniclesForNpc({
        mode: 'expedition',
        queryText: '我们摸进旧诊所二楼药房看看',
        locationHint: '旧诊所',
        state,
        config: MOCK_CONFIG,
        allowedEntityNames: ['沈青禾', '罗川', '旧诊所'],
        limit: 4,
    });
    assert.ok(expRes.entries.some((e) => e.id === 'chr_old_clinic_ambush'));
    assert.ok(!expRes.entries.some((e) => e.id === 'chr_suqing_secret'), '探险隔离绝不能混入留守成员苏晴的无关私聊');

    // 主线模式：仅纯虚词问句，且近期无 3 天内高显著度事件时不应硬塞无关旧事
    const quietState = makeMockState(20);
    appendChronicleEntry(quietState, {
        id: 'chr_old_craft',
        kind: 'note',
        day: 2,
        title: '第2天·战备制作',
        overview: '制作了两份烟雾弹。',
        source: 'camp-craft',
    });
    const mainQuiet = recallChroniclesForNpc({
        mode: 'main',
        queryText: '嗯，继续吧。',
        state: quietState,
        config: MOCK_CONFIG,
        limit: 5,
    });
    assert.equal(mainQuiet.entries.length, 0, '主线无命中且无近期大事时不硬塞低相关噪音');
});

test('7. NPC 私聊持久化、作用域隔离与近 2 轮对话摘要提取', async () => {
    const storeMap = new Map();
    const mockStorage = {
        getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
        setItem: (k, v) => storeMap.set(k, String(v)),
    };
    let currentScope = 'sess_A|main';
    const mockLlm = {
        request: async ({ messages }) => {
            const last = messages[messages.length - 1]?.content || '';
            return { ok: true, text: `收到：${last.slice(0, 12)}，放心吧。` };
        },
    };

    const chat1 = createCampNpcInteraction({
        secondaryLlm: mockLlm,
        storage: mockStorage,
        getScopeKey: () => currentScope,
    });
    const r1 = await chat1.send({ survivorId: 'luo', survivorName: '罗川', playerText: '滤水塔接头还稳吗？' });
    assert.equal(r1.ok, true);

    // 模拟刷新页面：重新实例化，应从 localStorage 自动恢复同作用域历史
    const chat2 = createCampNpcInteraction({
        secondaryLlm: mockLlm,
        storage: mockStorage,
        getScopeKey: () => currentScope,
    });
    const restored = chat2.getThread('luo');
    assert.equal(restored.messages.length, 2, '刷新后应恢复 2 条私聊记录');
    assert.equal(restored.phase, 'read');
    const snippets = chat2.getRecentDialogueSnippets('luo', 2);
    assert.equal(snippets.length, 1);
    assert.ok(snippets[0].includes('滤水塔接头'));

    // 切换新会话/分支 -> 自动隔离，不串档
    currentScope = 'sess_B|branch_2';
    assert.equal(chat2.getThread('luo').messages.length, 0, '切换会话/分支后私聊应严格隔离');
});

test('8. turnComposer onBeforeSubmit / onAfterSubmit 钩子在提交前后准确触发且不污染 playerText', async () => {
    const events = [];
    let head = 't_1';
    const logicalSource = {
        read: async () => ({
            ok: true,
            status: 'published',
            sessionId: 's1',
            branchId: 'main',
            headTurnId: head,
            revision: 1,
            turns: [{ turnId: 't_1', input: '上一轮', body: '上一轮正文' }],
        }),
        getCached: () => ({
            ok: true,
            status: 'published',
            sessionId: 's1',
            branchId: 'main',
            headTurnId: head,
            revision: 1,
            turns: [{ turnId: 't_1', input: '上一轮', body: '上一轮正文' }],
        }),
    };
    const draftsStore = {
        listScopes: async () => [],
        load: async () => ({ ok: true, draft: { items: [], batchId: null } }),
        clear: async () => ({ ok: true }),
    };

    const composer = createTurnComposer({
        logicalSource,
        draftsStore,
        onBeforeSubmit: ({ playerText }) => events.push(`before:${playerText}`),
        onAfterSubmit: () => events.push('after'),
        submitZeroLayerInput: async (input) => {
            events.push(`submit:${input}`);
            head = 't_2';
            return { ok: true };
        },
        pollIntervalMs: 5,
    });

    const res = await composer.submitTurn({ playerText: '问问罗川滤水塔的情况' });
    assert.equal(res.ok, true);
    assert.deepEqual(events, [
        'before:问问罗川滤水塔的情况',
        'submit:问问罗川滤水塔的情况',
        'after',
    ]);
});

test('9. 性能与规模压测：140 条纪要 + 20 条 ACU 混合检索在 30ms 内完成', () => {
    const state = makeMockState(40);
    for (let i = 1; i <= 140; i += 1) {
        appendChronicleEntry(state, {
            id: `chr_perf_${i}`,
            kind: i % 5 === 0 ? 'expedition' : 'interaction',
            day: Math.max(1, Math.ceil(i / 3)),
            title: `第${Math.ceil(i / 3)}天·营地记录${i}`,
            overview: i === 17 ? '罗川在旧诊所抢修蓄水泵并带回稀缺抗生素。' : `日常巡逻与废铁木材清点记录 #${i}。`,
            details: i === 17 ? '途中遭遇铁锈帮埋伏，罗川用破片雷解围。' : `例行检查围墙与菜圃状况，无异常。`,
            participants: [i % 2 === 0 ? '阿明' : '罗川'],
            location: i === 17 ? '旧诊所' : '灰烬避难所',
        });
    }
    const acuRows = [['row_id', '时间', '概要', '经过']];
    for (let r = 1; r <= 20; r += 1) {
        acuRows.push([String(r), `第${r}天`, `数据库纪要第${r}条记录`, `第${r}天的废土经历细节描述`]);
    }

    const t0 = performance.now();
    const res = recallCampMemories({
        mode: 'main',
        queryText: '罗川上次去旧诊所抢修水泵带回的药还有吗？',
        recentTurns: ['沈青禾：我们药箱快空了'],
        state,
        config: MOCK_CONFIG,
        acuRecords: extractAcuChroniclesFromTables({ sheet_1: { name: '纪要表', content: acuRows } }),
        limit: 5,
    });
    const elapsed = performance.now() - t0;

    assert.equal(res.entries[0]?.id, 'chr_perf_17', '160 条混池中应精准第 1 名命中目标纪要');
    assert.ok(elapsed < 35, `检索应足够快（<35ms），实际 ${elapsed.toFixed(2)}ms`);
});

test('10. 跨天同模板探险不误去重：第 3 天与第 7 天同地点遇险（后者老陶负伤）两条均完整保留并优先召回', () => {
    const state = makeMockState(15);
    const sameOverview = '老陶、阿九（共2人小队）前往「旧诊所」搜寻物资途中遭遇险情，边撤边抢收部分补给后勉强脱身。';
    appendChronicleEntry(state, {
        id: 'chr_exp_day3',
        kind: 'expedition',
        day: 3,
        title: '第3天·旧诊所小队探险纪要',
        overview: sameOverview,
        details: '中途与流窜暴徒短兵相接，全员平安撤离。',
        impact: '收获：净水+4｜人员：全员无伤',
        participants: ['老陶', '阿九'],
        location: '旧诊所',
        outcome: 'rough',
    });
    appendChronicleEntry(state, {
        id: 'chr_exp_day7',
        kind: 'expedition',
        day: 7,
        title: '第7天·旧诊所小队探险纪要',
        overview: sameOverview,
        details: '中途在二楼遭暴徒偷袭，老陶断后负伤带回药品。',
        impact: '收获：药品+1｜人员：老陶负伤',
        participants: ['老陶', '阿九'],
        location: '旧诊所',
        outcome: 'rough',
        tags: ['有伤亡'],
    });

    const res = recallChroniclesForNpc({
        mode: 'expedition',
        queryText: '顺着前几次来找药的记忆往旧诊所摸过去',
        locationHint: '旧诊所',
        state,
        config: MOCK_CONFIG,
        allowedEntityNames: ['沈青禾', '老陶', '旧诊所'],
        limit: 4,
    });

    assert.ok(res.entries.some((e) => e.id === 'chr_exp_day7'), '第 7 天老陶负伤的旧诊所纪要绝不能被第 3 天同模板概要去重吃掉');
    assert.ok(res.entries.some((e) => e.id === 'chr_exp_day3'), '第 3 天旧诊所纪要也应保留');
});

test('11. 主线极简无实体过渡句不因上轮长上下文过度穿透', () => {
    const state = makeMockState(15);
    appendChronicleEntry(state, {
        id: 'chr_d3',
        kind: 'event',
        day: 3,
        title: '第3天·电台求救信号',
        overview: '破旧收音机传出七三零三七二呼号。',
        participants: ['罗川'],
        location: '灰烬避难所',
    });
    appendChronicleEntry(state, {
        id: 'chr_d6',
        kind: 'event',
        day: 6,
        title: '第6天·围墙异响埋绊雷',
        overview: '北侧废墟影子踩点，埋设绊雷驱逐铁锈帮探子。',
        participants: ['罗川'],
        location: '加固围墙',
    });

    const res = recallChroniclesForNpc({
        mode: 'main',
        queryText: '我点点头，起身去门口吹了会儿风。',
        recentTurns: [
            '沈青禾：我们复盘一下北侧废墟埋绊雷吓跑铁锈帮探子，以及第3天电台七三零三七二的事。罗川点头附和。',
        ],
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });

    assert.ok(res.entries.length <= 1, `无实体无指代过渡句应保持克制（<=1条），实际召回 ${res.entries.length} 条`);
});

test('12. 1-hop 正向 PMI 共现图谱间接因果召回与高频 Hub 抑制', () => {
    clearRecallCorpusCache();
    const state = makeMockState(16);
    state.survivors.byId.laochen = { id: 'laochen', name: '老陈', roleTitle: '管网技师', status: 'member' };
    state.survivors.byId.ahu = { id: 'ahu', name: '阿虎', roleTitle: '哨兵', status: 'member' };

    // 老陈与 water 概念槽共现 2 次（第 3 天、第 6 天）
    appendChronicleEntry(state, {
        id: 'chr_chen_water_1',
        kind: 'event',
        day: 3,
        title: '第3天·老陈抢修滤水塔滤芯',
        overview: '滤水塔净水滤芯堵塞导致断水，老陈拆装水泵恢复饮水供应。',
        participants: ['老陈', '沈青禾'],
        location: '滤水塔',
    });
    appendChronicleEntry(state, {
        id: 'chr_chen_water_2',
        kind: 'event',
        day: 6,
        title: '第6天·老陈封堵蓄水接口渗漏',
        overview: '储水装置渗水缺水，老陈连夜焊补水泵接口保住营地水源。',
        participants: ['老陈', '沈青禾'],
        location: '滤水塔',
    });
    // 间接因果记忆：第 1 天仅提及老陈与地下旧管隐患，刻意不含任何 water 概念槽词
    appendChronicleEntry(state, {
        id: 'chr_chen_indirect',
        kind: 'event',
        day: 1,
        title: '第1天·老陈查出地下旧管裂纹',
        overview: '老陈检修地基下的锈蚀铁管时发现焊缝隐患，并在石柱旁刻下铜牌标记。',
        details: '老陈提醒今后若压力骤升可能爆裂，需留存备件。',
        participants: ['老陈'],
        location: '工棚',
        tags: ['突发抉择'],
    });
    // 构造高频 Hub 主角“沈青禾”在 8/11 条纪要中出现，并与阿虎共现 2 次，阿虎另有独立秘密纪要
    appendChronicleEntry(state, {
        id: 'chr_hub_ahu_1',
        kind: 'interaction',
        day: 7,
        title: '第7天·沈青禾与阿虎巡视东门',
        overview: '沈青禾带阿虎清点东门木桩与铁丝网。',
        participants: ['沈青禾', '阿虎'],
        location: '加固围墙',
    });
    appendChronicleEntry(state, {
        id: 'chr_hub_ahu_2',
        kind: 'interaction',
        day: 8,
        title: '第8天·沈青禾与阿虎整理口粮',
        overview: '沈青禾与阿虎盘点粮仓罐头与干粮配给。',
        participants: ['沈青禾', '阿虎'],
        location: '灰烬避难所',
    });
    appendChronicleEntry(state, {
        id: 'chr_ahu_secret',
        kind: 'interaction',
        day: 2,
        title: '第2天·阿虎夜半擦拭旧怀表',
        overview: '阿虎独自坐在柴垛旁对着旧怀表发呆，低声念叨昔日故乡。',
        participants: ['阿虎'],
        location: '工棚',
    });
    // 补充 5 条含主角沈青禾的无关日常，拉高沈青禾 DF 形成 Hub
    for (let d = 9; d <= 13; d += 1) {
        appendChronicleEntry(state, {
            id: `chr_hub_daily_${d}`,
            kind: 'interaction',
            day: d,
            title: `第${d}天·沈青禾例行盘点物资`,
            overview: `沈青禾与苏晴清点医疗棚绷带并核对菜圃土豆长势。`,
            participants: ['沈青禾', '苏晴'],
            location: '灰烬避难所',
        });
    }

    // 1) 间接因果召回：仅问“水源短缺”，未提“老陈”，通过 1-hop PMI (__slot:water -> ent:老陈) 拉出第 1 天暗管隐患
    const waterRes = recallCampMemories({
        mode: 'main',
        queryText: '营地最近水源短缺怎么处理？',
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });
    const indirectHit = waterRes.entries.find((e) => e.id === 'chr_chen_indirect');
    assert.ok(indirectHit, '仅问水源短缺应通过 1-hop PMI 图谱扩散召回老陈第 1 天地下旧管隐患');
    assert.ok(indirectHit._recallMeta.graphScore > 0, '间接召回条目应具有正向 graphScore');
    assert.ok(
        indirectHit._recallMeta.matchedGraphEdges.some((e) => e.sourceId === '__slot:water' && e.targetId === 'ent:老陈'),
        '应记录 __slot:water -> ent:老陈 的 1-hop 共现边',
    );
    assert.ok(waterRes.diagnostics.graphDiffusedCount > 0, 'diagnostics.graphDiffusedCount 应大于 0');

    // 2) Hub 抑制验证：高频实体 DF 衰减显著低于低频专属实体，且提主角不会把阿虎无关私事拖入召回
    assert.equal(computeGraphSourceHubDamp(2, 11, false), 1.0, '低频实体应保持全权扩散');
    assert.ok(computeGraphSourceHubDamp(8, 11, false) < 0.08, '极高频 Hub 实体扩散权应被强烈压制');

    const hubRes = recallCampMemories({
        mode: 'main',
        queryText: '沈青禾刚才去了哪里？',
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });
    assert.ok(
        !hubRes.entries.some((e) => e.id === 'chr_ahu_secret'),
        '提及高频主角沈青禾时，Hub 抑制应避免经由共现图把阿虎无关私事拖入召回',
    );
});

test('13. 选条阶段 MMR 多样性惩罚：防止跨天同质日常扎堆挤占全部槽位', () => {
    clearRecallCorpusCache();
    const state = makeMockState(15);

    // 5 条跨天同模板日常（不同天数所以跨源去重全部保留，且均强命中罗川+废铁）
    for (let d = 10; d <= 14; d += 1) {
        appendChronicleEntry(state, {
            id: `chr_same_scrap_${d}`,
            kind: 'interaction',
            day: d,
            title: `第${d}天·罗川清点废铁零件`,
            overview: '罗川在工棚清点废铁与零件库存，顺手焊接加固了几块棚顶铁皮。',
            details: '例行整理废铁架与零件箱，确认库存数量。',
            participants: ['罗川'],
            location: '工棚',
        });
    }
    // 3 条各具特色的罗川废铁/修理经历（略早于第 10~14 天）
    appendChronicleEntry(state, {
        id: 'chr_luo_generator',
        kind: 'event',
        day: 7,
        title: '第7天·罗川抢修发电机电路',
        overview: '罗川用废铁与铜线修复老旧发电机蓄电池电路，营地重新通电照明。',
        participants: ['罗川'],
        location: '工棚',
    });
    appendChronicleEntry(state, {
        id: 'chr_luo_defense',
        kind: 'event',
        day: 6,
        title: '第6天·罗川锻造北墙铁蒺藜',
        overview: '罗川拆解废弃车架锻造铁蒺藜与拒马，加固加固围墙防线。',
        participants: ['罗川'],
        location: '加固围墙',
    });
    appendChronicleEntry(state, {
        id: 'chr_luo_filter',
        kind: 'event',
        day: 5,
        title: '第5天·罗川焊制净水滤芯支架',
        overview: '罗川用废铁焊制滤水塔净水支架，避免水泵震动松脱。',
        participants: ['罗川'],
        location: '滤水塔',
    });

    const withMmr = recallCampMemories({
        mode: 'npc',
        queryText: '罗川最近工棚废铁和修理进展怎么样？',
        target: state.survivors.byId.luo,
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });
    const withoutMmr = recallCampMemories({
        mode: 'npc',
        queryText: '罗川最近工棚废铁和修理进展怎么样？',
        target: state.survivors.byId.luo,
        state,
        config: MOCK_CONFIG,
        limit: 5,
        mmrPenalty: 1.0,
    });

    const mmrSameCount = withMmr.entries.filter((e) => e.id.startsWith('chr_same_scrap_')).length;
    const noMmrSameCount = withoutMmr.entries.filter((e) => e.id.startsWith('chr_same_scrap_')).length;
    const mmrDistinctCount = withMmr.entries.filter((e) => !e.id.startsWith('chr_same_scrap_')).length;

    assert.ok(withMmr.diagnostics.mmrPenalizedCount > 0, 'MMR 应检测到并惩罚跨天同质候选');
    assert.ok(mmrDistinctCount >= 2, `启用 MMR 后应至少保留 2 条不同主题的罗川经历，实际 ${mmrDistinctCount}`);
    assert.ok(
        mmrSameCount < noMmrSameCount,
        `MMR 应减少同质模板占槽（MMR=${mmrSameCount} 应小于 无MMR=${noMmrSameCount}）`,
    );
});

test('14. 多路 RRF（k=24）融合：多通道共振候选项稳定胜出单一通道候选', () => {
    clearRecallCorpusCache();
    assert.equal(RRF_K, 24, 'RRF_K 应与 ACU 一致设为 24');

    const state = makeMockState(14);
    // 候选 A：实体（苏晴、旧诊所）+ 概念槽（medical）+ 词法三路共振
    appendChronicleEntry(state, {
        id: 'chr_rrf_multi',
        kind: 'expedition',
        day: 8,
        title: '第8天·苏晴在旧诊所抢救伤员',
        overview: '苏晴在旧诊所药房找到绷带与急救药品，紧急止血稳住伤势。',
        participants: ['苏晴'],
        location: '旧诊所',
    });
    // 候选 B：仅重复堆砌泛词（无苏晴、无旧诊所实体）
    appendChronicleEntry(state, {
        id: 'chr_rrf_single',
        kind: 'note',
        day: 13,
        title: '第13天·药箱盘点记录',
        overview: '清点医疗棚药箱里的药品与绷带，重新贴了药品清单标签。',
        participants: ['阿明'],
        location: '灰烬避难所',
    });

    const res = recallCampMemories({
        mode: 'main',
        queryText: '苏晴在旧诊所找急救药品止血那次情况如何？',
        state,
        config: MOCK_CONFIG,
        limit: 4,
    });

    assert.equal(res.entries[0]?.id, 'chr_rrf_multi', '多路共振候选应排在第 1 位');
    const multiMeta = res.entries.find((e) => e.id === 'chr_rrf_multi')?._recallMeta;
    const singleMeta = res.entries.find((e) => e.id === 'chr_rrf_single')?._recallMeta;
    assert.ok(multiMeta && multiMeta.rrfScore > 0.7, `多路共振 rrfScore 应显著高于 0.7，实际 ${multiMeta?.rrfScore}`);
    if (singleMeta) {
        assert.ok(multiMeta.rrfScore > singleMeta.rrfScore, '多路共振候选的 rrfScore 应高于单通道候选');
    }
});

test('15. 0ms 时间回溯线索识别 + 平滑指数半衰期：回溯提问精准召回第 2 天早期源头事件', () => {
    clearRecallCorpusCache();
    const state = makeMockState(26);

    appendChronicleEntry(state, {
        id: 'chr_origin_day2',
        kind: 'milestone',
        day: 2,
        title: '第2天·首次搭建滤水塔',
        overview: '罗川利用废弃水泵与废铁首次搭建起营地滤水塔，解决了最初的断水危机。',
        details: '当时缺少标准密封圈，只能用旧胶垫勉强封住接头。',
        participants: ['罗川'],
        location: '滤水塔',
        tags: ['里程碑'],
    });
    for (let d = 20; d <= 25; d += 1) {
        appendChronicleEntry(state, {
            id: `chr_recent_check_${d}`,
            kind: 'interaction',
            day: d,
            title: `第${d}天·滤水塔例行巡检`,
            overview: `例行巡检滤水塔供水状态，滤水塔蓄水正常无异常。`,
            participants: ['罗川'],
            location: '滤水塔',
        });
    }

    const retroRes = recallCampMemories({
        mode: 'main',
        queryText: '滤水塔最早当初是怎么建起来的？来龙去脉是什么？',
        state,
        config: MOCK_CONFIG,
        limit: 4,
    });
    assert.equal(retroRes.diagnostics.retrospectiveCue, true, '应通过 0ms 正则识别时间回溯线索');
    assert.equal(retroRes.entries[0]?.id, 'chr_origin_day2', '时间回溯提问应将第 2 天早期搭建源头排在第 1 位');

    const normalRes = recallCampMemories({
        mode: 'main',
        queryText: '滤水塔今天供水正常吗？',
        state,
        config: MOCK_CONFIG,
        limit: 4,
    });
    assert.equal(normalRes.diagnostics.retrospectiveCue, false, '非回溯日常提问不应误触发时间回溯线索');
});

test('16. 纯闲聊门控（Chitchat Gating）：无实体/概念/指代时近 2 轮权重降为 0.2 且不串味穿透', () => {
    clearRecallCorpusCache();
    const state = makeMockState(15);
    appendChronicleEntry(state, {
        id: 'chr_raid_gate',
        kind: 'event',
        day: 5,
        title: '第5天·旧诊所击退铁锈帮',
        overview: '罗川与沈青禾在旧诊所二楼用破片雷击退铁锈帮探子。',
        participants: ['罗川', '沈青禾'],
        location: '旧诊所',
    });

    const recentTurns = [
        '沈青禾：我们复盘一下罗川在旧诊所二楼用破片雷击退铁锈帮探子的事。',
    ];
    const entityTerms = ['沈青禾', '罗川', '旧诊所', '铁锈帮', '破片雷'];

    const gatedQuery = buildWeightedQuery({
        queryText: '嗯嗯，我伸个懒腰吹吹风。',
        recentTurns,
        entityTerms,
    });
    assert.equal(gatedQuery.chitchatGated, true, '纯闲聊应触发 chitchatGated');
    assert.equal(gatedQuery.recentScale, 0.2, '纯闲聊门控应将近轮权重降为 0.2');

    const chitchatRes = recallCampMemories({
        mode: 'main',
        queryText: '嗯嗯，我伸个懒腰吹吹风。',
        recentTurns,
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });
    assert.equal(chitchatRes.diagnostics.chitchatGated, true);
    assert.equal(chitchatRes.diagnostics.recentScale, 0.2);
    assert.equal(chitchatRes.diagnostics.graphDiffusedCount, 0, '纯闲聊门控下禁止上轮话题经图谱扩散串味');
    assert.equal(chitchatRes.entries.length, 0, '纯闲聊在主线模式绝不应被上轮实体/话题穿透');

    // 对照：包含中文指代词时恢复全权补全并准确召回上轮提及的事件
    const corefRes = recallCampMemories({
        mode: 'main',
        queryText: '那件事后来怎么样了？',
        recentTurns,
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });
    assert.equal(corefRes.diagnostics.chitchatGated, false);
    assert.equal(corefRes.diagnostics.recentScale, 1.0);
    assert.ok(corefRes.entries.some((e) => e.id === 'chr_raid_gate'), '有指代词时应正常承接近轮话题召回');
});

test('17. 语料与共现图谱指纹 LRU 缓存（容量 8）：命中、内容变更失效、可变引用隔离与容量淘汰', () => {
    clearRecallCorpusCache();
    assert.equal(getRecallCorpusCacheSize(), 0);

    const state = makeMockState(12);
    appendChronicleEntry(state, {
        id: 'chr_cache_1',
        kind: 'event',
        day: 4,
        title: '第4天·滤水塔滤芯更换',
        overview: '罗川在滤水塔更换了净水滤芯。',
        participants: ['罗川'],
        location: '滤水塔',
        tags: ['维护'],
    });

    const r1 = recallCampMemories({
        mode: 'main',
        queryText: '滤水塔滤芯换好了吗？',
        state,
        config: MOCK_CONFIG,
    });
    assert.equal(r1.diagnostics.cacheHit, false, '首次查询应未命中缓存');
    assert.equal(getRecallCorpusCacheSize(), 1);

    // 模拟外部误改返回结果的可变字段，验证不会污染 LRU 缓存
    r1.entries[0].title = '被外部污染的标题';
    r1.entries[0].participants.push('幽灵人物');
    r1.entries[0].tags.push('污染标签');

    const r2 = recallCampMemories({
        mode: 'main',
        queryText: '罗川修滤水塔怎么样了？',
        state,
        config: MOCK_CONFIG,
    });
    assert.equal(r2.diagnostics.cacheHit, true, '相同语料再次调用应命中 LRU 缓存');
    assert.equal(r2.diagnostics.corpusFingerprint, r1.diagnostics.corpusFingerprint);
    assert.equal(r2.entries[0].title, '第4天·滤水塔滤芯更换', '缓存条目绝不能受外部可变引用污染');
    assert.ok(!r2.entries[0].participants.includes('幽灵人物'));
    assert.ok(!r2.entries[0].tags.includes('污染标签'));

    // 语料新增记录后指纹必须变化并重新建索引
    appendChronicleEntry(state, {
        id: 'chr_cache_2',
        kind: 'event',
        day: 9,
        title: '第9天·旧诊所带回药品',
        overview: '苏晴从旧诊所带回一批急救药品。',
        participants: ['苏晴'],
        location: '旧诊所',
    });
    const r3 = recallCampMemories({
        mode: 'main',
        queryText: '旧诊所带回的药品在哪？',
        state,
        config: MOCK_CONFIG,
    });
    assert.equal(r3.diagnostics.cacheHit, false, '语料变更后指纹变化应失效重建');
    assert.notEqual(r3.diagnostics.corpusFingerprint, r1.diagnostics.corpusFingerprint);
    assert.equal(getRecallCorpusCacheSize(), 2);

    // 切换 10 个不同分支语料，验证 LRU 严格有界 <= CORPUS_CACHE_MAX (8)
    for (let b = 0; b < 10; b += 1) {
        const branchState = makeMockState(10 + b);
        appendChronicleEntry(branchState, {
            id: `chr_branch_${b}`,
            kind: 'event',
            day: b + 1,
            title: `第${b + 1}天·分支${b}独立事件`,
            overview: `分支 ${b} 的专属物资搜寻记录。`,
            participants: ['罗川'],
            location: '旧国道',
        });
        recallCampMemories({
            mode: 'main',
            queryText: '旧国道物资搜寻',
            state: branchState,
            config: MOCK_CONFIG,
        });
    }
    assert.equal(CORPUS_CACHE_MAX, 8);
    assert.equal(getRecallCorpusCacheSize(), CORPUS_CACHE_MAX, 'LRU 缓存容量必须严格封顶为 8');
});

test('18. 回归守卫：1-hop 图谱扩散绝不穿透 expedition 白名单，且 npc 锚点保底不受 MMR 退化', () => {
    clearRecallCorpusCache();
    const state = makeMockState(18);
    // 制造罗川（随行队员）与苏晴（留守成员）强共现 2 次，企图诱发 1-hop 边 ent:罗川 -> ent:苏晴
    appendChronicleEntry(state, {
        id: 'chr_cooc_1',
        kind: 'event',
        day: 4,
        title: '第4天·罗川与苏晴检修医疗棚',
        overview: '罗川帮苏晴加固医疗棚照明电路并整理药箱。',
        participants: ['罗川', '苏晴'],
        location: '医疗棚',
    });
    appendChronicleEntry(state, {
        id: 'chr_cooc_2',
        kind: 'event',
        day: 6,
        title: '第6天·罗川与苏晴盘点急救包',
        overview: '罗川与苏晴核对医疗棚急救药品与绷带存量。',
        participants: ['罗川', '苏晴'],
        location: '医疗棚',
    });
    // 仅属于留守成员苏晴的营地私聊（不含罗川、不含旧诊所）
    appendChronicleEntry(state, {
        id: 'chr_suqing_camp_only',
        kind: 'interaction',
        day: 10,
        title: '第10天·苏晴火塘独白',
        overview: '苏晴在营地火塘边轻声哼唱旧歌，回忆灾变前的家人。',
        participants: ['苏晴'],
        location: '营地火塘',
    });
    // 旧诊所探险纪要
    appendChronicleEntry(state, {
        id: 'chr_clinic_exp',
        kind: 'expedition',
        day: 8,
        title: '第8天·旧诊所二楼侦搜',
        overview: '沈青禾与罗川潜入旧诊所二楼，摸清了铁锈帮暗哨布防。',
        participants: ['沈青禾', '罗川'],
        location: '旧诊所',
    });
    // 额外背景行确保 PMI > 0
    for (let d = 11; d <= 15; d += 1) {
        appendChronicleEntry(state, {
            id: `chr_bg_${d}`,
            kind: 'note',
            day: d,
            title: `第${d}天·阿明巡逻`,
            overview: `阿明在旧国道外围巡视并清点木材。`,
            participants: ['阿明'],
            location: '旧国道',
        });
    }

    const expRes = recallCampMemories({
        mode: 'expedition',
        queryText: '罗川，我们继续摸进旧诊所二楼看看。',
        locationHint: '旧诊所',
        state,
        config: MOCK_CONFIG,
        allowedEntityNames: ['沈青禾', '罗川', '旧诊所'],
        limit: 4,
    });
    assert.ok(expRes.entries.some((e) => e.id === 'chr_clinic_exp'), '应召回旧诊所探险纪要');
    assert.ok(
        !expRes.entries.some((e) => e.id === 'chr_suqing_camp_only'),
        '即便存在罗川<->苏晴共现边，expedition 白名单硬约束绝不可泄漏留守苏晴的私聊纪要',
    );

    // npc 锚点保底回归：阿明第 2 天宿怨 milestone 在同类巡逻刷屏下仍必保第 1 槽 anchor
    appendChronicleEntry(state, {
        id: 'chr_aming_milestone',
        kind: 'event',
        day: 2,
        title: '第2天·阿明重伤结仇',
        overview: '阿明在旧国道遇险重伤，因救援迟缓对营地心生怨恨结仇。',
        participants: ['阿明'],
        location: '旧国道',
        tags: ['宿敌'],
    });
    const npcRes = recallCampMemories({
        mode: 'npc',
        queryText: '阿明，今天旧国道外围巡逻顺吗？',
        target: state.survivors.byId.aming,
        state,
        config: MOCK_CONFIG,
        limit: 5,
    });
    assert.equal(npcRes.entries[0]?.id, 'chr_aming_milestone', 'npc 模式最高显著度宿怨应保底第 1 槽');
    assert.equal(npcRes.entries[0]?._recallMeta?.slot, 'anchor');
});
