import test from 'node:test';
import assert from 'node:assert/strict';

import { appendChronicleEntry, buildUnsummarizedLedgerBlock, inferChronicleSalience, trimLedgerTimeline } from '../src/survival/camp-chronicles.js';
import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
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

async function chatWithDatabase(state, question, text = '', name = '罗川') {
    const queries = [], calls = [];
    const secondaryLlm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: {
        zeroLayer: { getSnapshot: () => ({ ok: true, value: { status: 'published' } }) },
        recallZeroLayerChronicles(input) {
            queries.push(input);
            return { ok: true, value: { text, rows: text ? [{ indexCode: 'AM0001', participants: [name] }] : [] } };
        },
        callAI(messages) { calls.push(messages); return '知道了。'; },
    } });
    const survivorId = Object.values(state.survivors.byId).find(s => s.name === name).id;
    const result = await createCampNpcInteraction({ secondaryLlm }).send({ state, survivorId, playerText: question });
    assert.equal(result.ok, true, result.message);
    assert.equal(queries.length, 1);
    assert.equal(calls.length, 1);
    assert.deepEqual(queries[0].participants, [name]);
    return { query: queries[0], content: calls[0].at(-1).content };
}

test('1. 口语原句交给数据库；已归档渗漏纪要只从数据库返回一次', async () => {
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

    state.ledgerCursor = { through: 1 };
    const question = '上次修的那个喝水的东西还漏水吗？';
    const answer = state.chronicles[0].overview;
    const { query, content } = await chatWithDatabase(state, question, answer);
    assert.ok(query.query.includes(question));
    assert.equal(content.split(answer).length, 2);
    assert.ok(content.indexOf(answer) < content.indexOf('【未总结程序记录】'));
});

test('2. 显著度推断不变，早期宿怨不被三十条未总结日常顶掉', async () => {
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

    const { content } = await chatWithDatabase(state, '阿明，今晚你去北墙独自守夜吧。', '', '阿明');
    const hit = state.chronicles.find(e => e.id === 'chr_grudge');
    assert.equal(hit.salience, 'milestone');
    assert.ok(content.includes(hit.overview));
    assert.equal(content.match(/搬运木头/g).length, 15);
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

test('4. 指代补全只传两轮窗口，不把历史重抄进查询', async () => {
    const state = makeMockState();
    state.turns = [{ body: '上回提到旧诊所伤员' }];
    const { query, content } = await chatWithDatabase(state, '那件事她好点了吗？', '旧诊所伤员已脱险');
    assert.equal(query.recentTurns, 2);
    assert.doesNotMatch(query.query, /旧诊所/);
    assert.match(content, /旧诊所伤员已脱险/);
});

test('5. 归档游标与 ACU 一源一份；不靠天数解析或本地重排', async () => {
    const state = makeMockState();
    appendChronicleEntry(state, { title: '旧事', overview: '砖窑修好', day: 2, participants: ['luo'] });
    appendChronicleEntry(state, { title: '新事', overview: '仓库补漏', day: 4, participants: ['luo'] });
    state.ledgerCursor = { through: 1 };
    const { content } = await chatWithDatabase(state, '后来呢', 'AM0033 第2天砖窑修好');
    assert.equal(content.split('砖窑修好').length, 2);
    assert.equal(content.split('仓库补漏').length, 2);
    assert.doesNotMatch(content, /旧事/);
});

test('6. 无命中不塞兜底；陌生人的私聊和未参与的探险绝不进入私聊账本', async () => {
    const state = makeMockState();
    state.chronicles.push({ day: 1, participants: ['阿明'], title: '罗川私话' },
        { kind: 'expedition', id: 'chr_exp_1', day: 1, participants: ['罗川'], title: '密室暗号' });
    state.expeditions = { byId: { 1: { squad: ['aming'] } } };
    const { content } = await chatWithDatabase(state, '嗯');
    assert.doesNotMatch(content, /密室暗号|罗川私话|【召回纪要】|【未总结程序记录】/);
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

test('9. 140 条程序记录与 20 行数据库原文只走一次请求，不截断首尾', async () => {
    const state = makeMockState();
    for (let i = 0; i < 140; i++) appendChronicleEntry(state, { title: `巡逻${i}`, overview: `登记${i}`, participants: ['luo'] });
    const db = Array.from({ length: 20 }, (_, i) => `摘要${i}`).join('\n');
    const { content } = await chatWithDatabase(state, '巡逻情况？', db);
    assert.equal(content.match(/登记\d+/g).length, 140);
    assert.ok(content.includes(db));
});

test('10. 跨天同模板探险不误去重，参与者同时保留两次经历', () => {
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

    state.survivors.byId.tao = { name: '老陶' };
    const personal = buildUnsummarizedLedgerBlock(state, { participantId: 'tao' });
    assert.equal(personal.split(sameOverview).length, 3);
    assert.match(personal, /第3天.*全员平安撤离.*第7天.*老陶断后负伤/s);
});

test('11. 极简过渡句不受全局简报或其他历史影响', async () => {
    const state = makeMockState();
    state.brief = '私密往事'.repeat(150);
    const { query, content } = await chatWithDatabase(state, '继续');
    assert.doesNotMatch(JSON.stringify(query) + content, /私密往事/);
});

test('12. 关联同伴不能扩大参与人过滤', async () => {
    const state = makeMockState();
    state.survivors.byId.luo.relationships = { aming: { type: 'friend' } };
    const { query } = await chatWithDatabase(state, '阿明记得吗');
    assert.deepEqual(query.participants, ['罗川']);
    assert.deepEqual(query.entities, ['罗川']);
});

test('13. 同质记录不在卡侧做多样性降权', async () => {
    const text = '巡查前哨，发现脚印\n巡查前哨，发现血迹\n巡查前哨，发现车辙';
    const { content } = await chatWithDatabase(makeMockState(), '前哨', text);
    assert.ok(content.includes(text));
});

test('14. 不在卡侧多路融合，数据库排序和原文完整保留', async () => {
    const text = '| AM0009 | 饮水 |\n| AM0002 | 修井 |';
    const { content } = await chatWithDatabase(makeMockState(), '修井', text);
    assert.ok(content.startsWith(`【召回纪要】\n${text}\n\n`));
});

test('15. 回溯提问交给数据库，实体和窗口不随时态改变', async () => {
    const { query, content } = await chatWithDatabase(makeMockState(), '当初为什么？', '第2天的旧事');
    assert.match(query.query, /当初为什么？/);
    assert.equal(query.count, 30);
    assert.match(content, /第2天的旧事/);
});

test('16. 闲聊也查询且空命中不虚构回忆', async () => {
    const { query, content } = await chatWithDatabase(makeMockState(), '你好');
    assert.equal(query.recentTurns, 2);
    assert.doesNotMatch(content, /【召回纪要】|暂无历史纪要/);
});

test('17. 同问题不缓存旧回答，原始账本不可变', async () => {
    const state = makeMockState();
    const original = structuredClone(state);
    let n = 0;
    const seen = [];
    const secondaryLlm = createShujukuSecondaryLlm({ AutoCardUpdaterAPI: {
        zeroLayer: { getSnapshot: () => ({ ok: true, value: { status: 'busy' } }) },
        recallZeroLayerChronicles: () => ({ ok: true, value: {
            text: `修订${++n}`, rows: [{ indexCode: 'AM0001', participants: ['罗川'] }],
        } }),
        callAI(messages) { seen.push(messages.at(-1).content); return '好。'; },
    } });
    const chat = createCampNpcInteraction({ secondaryLlm });
    for (let i = 0; i < 2; i++) await chat.send({ state, survivorId: 'luo', playerText: '情形如何？' });
    assert.equal(n, 2);
    assert.match(seen[0], /修订1/);
    assert.match(seen[1], /修订2/);
    assert.doesNotMatch(seen[1], /修订1/);
    assert.deepEqual(state, original);
});

test('18. 地点、姓名命中不穿透实际出队名单，亲历保留', async () => {
    const state = makeMockState();
    state.expeditions = { byId: { a: { squad: ['aming'] }, b: { squad: ['luo'] } } };
    state.chronicles = ['a', 'b'].map(id => ({ id: `chr_exp_${id}`, kind: 'expedition', day: 2,
        participants: ['罗川'], title: '罗川和旧诊所', details: `口令${id}` }));
    const { content } = await chatWithDatabase(state, '旧诊所？');
    assert.match(content, /口令b/);
    assert.doesNotMatch(content, /口令a/);
});
