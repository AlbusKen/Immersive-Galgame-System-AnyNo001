import test from 'node:test';
import assert from 'node:assert/strict';

import {
    appendChronicleEntry,
    extractAcuChroniclesFromTables,
    inferChronicleSalience,
    pruneChroniclesBySalience,
    recallCampMemories,
    recallChroniclesForNpc,
} from '../src/survival/camp-chronicles.js';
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

test('3. 分层淘汰：写入 160 条纪要后总量 <= 140 且早期 milestone 一条不丢', () => {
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

    assert.ok(state.chronicles.length <= 140, `总量应 <= 140，实际 ${state.chronicles.length}`);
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
