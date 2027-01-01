import test from 'node:test';
import assert from 'node:assert/strict';
import { appendChronicleEntry, buildUnsummarizedLedgerBlock, enrichReturnedExpedition } from '../src/survival/camp-chronicles.js';
import {
    buildLedgerRow, ledgerBatchBoundary, ledgerItems, ledgerMessages, parseLedgerSummary,
    readChronicleContext, resolveLedgerCursor, selectLedgerBatch,
} from '../src/survival/camp-ledger-compression.js';
import { projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createReplayCheckpointCache, replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ashes', protagonist: { name: '林野', occupation: '工兵' } };
const op = id => ({ v: 1, op: 'chronicle-add', chronicleId: id, title: '交接', summary: `交接${id}` });
function floor(ordinal, ops, text = '') {
    const { block } = formatTurnBlock({ batchId: `batch_${ordinal}`, ops, brief: `已办理${ordinal}` });
    return { turnId: `t${ordinal}`, ordinal, input: text + block, body: '' };
}
const turns = [floor(1, [start, op('一')], '巡视'), floor(2, []), floor(3, [op('二')]), floor(4, [op('三')])];
const full = replayJournal(turns, config);
const first = { ...ledgerBatchBoundary(full.chronicles.slice(0, 2), 't3'), anchorTurnId: 't3' };
const second = { ...ledgerBatchBoundary(full.chronicles.slice(2), 't4'), anchorTurnId: 't4' };

test('连续确认；缺批、首尾或序号不符不得越过失效边界', () => {
    assert.equal(resolveLedgerCursor(full, [first, second]).through, 3);
    assert.equal(resolveLedgerCursor(full, [second]).through, 0);
    for (const mismatch of [{ firstId: '假' }, { lastId: '假' }, { lastSeq: 1 }, { firstSeq: 2 }]) {
        assert.equal(resolveLedgerCursor(full, [{ ...first, ...mismatch }, second]).through, 0);
    }
});

test('分叉继承共享前缀；写表锚点与覆盖终点分别验证，重生成同号楼层不能沿用旧游标', () => {
    const fork = replayJournal(turns.slice(0, 3), config);
    assert.equal(resolveLedgerCursor(fork, [first, second]).through, 2);
    assert.equal(resolveLedgerCursor(fork, [{ ...first, anchorTurnId: 't4' }]).through, 0);
    const reroll = replayJournal([...turns.slice(0, 2), { ...turns[2], turnId: 'other' }], config);
    assert.equal(resolveLedgerCursor(reroll, [first]).through, 0);
    assert.equal(resolveLedgerCursor(full, [first, second]).through, 3);
});

test('验收6、7：历史投影严格匹配作用域和楼层批次，双路径同时剥离，草稿保留', () => {
    const { authoritative, preview } = replayWithPendingDrafts(turns, [op('草稿')], config, { ledger: { confirmed: [first] } });
    const scope = { sessionId: 's', branchId: 'b' };
    const project = (i, meta = {}) => projectSurvivalPromptInput(turns[i].input,
        { ...scope, phase: 'history', turnId: turns[i].turnId, ...meta }, { ...scope, cursor: authoritative.ledgerCursor });
    for (let i = 0; i < 10; i++) {
        assert.equal(project(0), '巡视');
        assert.equal(project(1), '（已同步）');
        assert.equal(project(2), '（已同步）');
        assert.equal(project(3), '【营地程序摘要】\n已办理4');
    }
    for (const meta of [{ sessionId: 's2' }, { branchId: 'x' }, { turnId: 't2' }, { phase: 'current' }]) {
        assert.equal(project(0, meta), '巡视\n\n【营地程序摘要】\n已办理1');
    }
    assert.equal(buildUnsummarizedLedgerBlock(authoritative), '【未总结程序记录】\n第1天｜交接：交接三');
    assert.equal(buildUnsummarizedLedgerBlock(preview), '【未总结程序记录】\n第1天｜交接：交接三\n第1天｜交接：交接草稿');
    assert.equal(buildUnsummarizedLedgerBlock(replayJournal(turns, config, { ledger: { confirmed: [first, second] } })), '');
    assert.match(turns[0].input, /<surv-turn/);
});

test('跨层同业务 ID 的新事实不得覆盖已确认记录；独立正文不入账', () => {
    const change = floor(4, [{ ...op('一'), summary: '重新交接' }], '[营地深入互动]');
    change.body = '[surv:chronicle|探险|正文不得补写]';
    const state = replayJournal([...turns.slice(0, 3), change], config, { ledger: { confirmed: [first] } });
    assert.equal(state.chronicles[0].summary, '交接一');
    assert.equal(buildUnsummarizedLedgerBlock(state), '【未总结程序记录】\n第1天｜交接：重新交接');
    assert.equal(state.chronicles.length, 3);
});

test('亲征标签只能补充已有的实际返营记录，保留参与人、序号且只有一条', () => {
    const state = { chronicles: [] };
    const tags = [{ parts: ['旧站亲征', '找到油罐', '安全返回', '净水+2'] }];
    enrichReturnedExpedition(state, { id: 'trip' }, tags);
    assert.deepEqual(state.chronicles, []);
    const rec = appendChronicleEntry(state, { id: 'trip', kind: 'expedition', source: 'led-expedition', title: '返营', participants: ['林野'] });
    enrichReturnedExpedition(state, rec, tags);
    assert.equal(state.chronicles.length, 1);
    assert.deepEqual([rec.title, rec.overview, rec.details, rec.impact, rec.writeSeq, rec.participants], [...tags[0].parts, 1, ['林野']]);
});

test('验收1、2：只累计已发布的未总结条目，未知和正好一万不触发', () => {
    const { preview } = replayWithPendingDrafts(turns, [op('未发布')], config, { ledger: { confirmed: [first] } });
    const items = ledgerItems(preview);
    assert.deepEqual(items.map(i => i.entry.id), ['三']);
    assert.equal(selectLedgerBatch(preview, items), null);
    items[0].entry.tokenCount = 10000;
    assert.equal(selectLedgerBatch(preview, items), null);
    items[0].entry.tokenCount++;
    const batch = selectLedgerBatch(preview, items);
    assert.equal(batch.boundary.batchId, 'ledger:%E4%B8%89:%E4%B8%89');
    assert.equal(batch.boundary.turnId, 't4');
});

test('验收3：只允许两个非空字符串，Unicode 字数严格为 30 / 420 以内，不截断过长回复', () => {
    const valid = { summary: '甲'.repeat(30), chronicleText: '🚧'.repeat(420) };
    assert.deepEqual(parseLedgerSummary(JSON.stringify(valid)), valid);
    for (const invalid of [null, [], 1, { ...valid, participants: [] }, { summary: '缺正文' }, { ...valid, summary: 1 },
        { ...valid, summary: '  ' }, { ...valid, summary: '甲'.repeat(31) }, { ...valid, chronicleText: '乙'.repeat(421) },
        { ...valid, summary: '[surv:res|食物|+3]' }, { ...valid, chronicleText: '<surv-turn>' }]) {
        assert.equal(parseLedgerSummary(JSON.stringify(invalid)), null);
    }
    assert.equal(parseLedgerSummary('不是 JSON'), null);
});

const ledgerReply = { summary: '交接', chronicleText: '老陶交还钥匙。' };
const ledgerJson = JSON.stringify(ledgerReply);

test('整段 JSON 围栏或无语言围栏中的合法纪要可以解析', () => {
    assert.deepEqual(parseLedgerSummary('```json\n' + ledgerJson + '\n```'), ledgerReply);
    assert.deepEqual(parseLedgerSummary('```\n' + ledgerJson + '\n```'), ledgerReply);
});

test('纪要 JSON 首尾有空行时可以解析', () => {
    assert.deepEqual(parseLedgerSummary(`\n\n${ledgerJson}\r\n\r\n`), ledgerReply);
});

test('围栏内含额外字段的纪要仍然拒绝', () => {
    const extra = JSON.stringify({ ...ledgerReply, participants: ['老陶'] });
    assert.equal(parseLedgerSummary('```json\n' + extra + '\n```'), null);
});

test('验收5：按本批最高显著度、全名去重、未结公开事实生成四字段标签及灰烬历时间跨度', () => {
    const state = { clock: { day: 32 }, survivors: { byId: { lead: { name: '林野' }, m1: { name: '老陶' } } },
        threat: { active: { title: '北门异响', status: 'approaching', weaknessText: '不得透露' } },
        eventCallbacks: [{ chronicleId: 'r1', title: '堵门', type: '报复', count: 1 },
            { chronicleId: 'r1', title: '已了结', count: 2 }, { chronicleId: 'r1', title: '过期', count: 0, expiresDay: 30 }] };
    appendChronicleEntry(state, { id: 'r1', title: '袭营', kind: 'raid', day: 1, slotIndex: 0, participants: ['lead', 'm1'] });
    appendChronicleEntry(state, { id: 'r2', title: '修好大门', tags: ['建设'], day: 32, slotIndex: 3, participants: ['老陶'] });
    const summary = { summary: '北门受袭后修复', chronicleText: '老陶修好北门。' };
    const row = buildLedgerRow(state, state.chronicles, 'AM0021', summary);
    assert.deepEqual(row, { indexCode: 'AM0021', ...summary, timeSpan: '2029-01-01 06:00 ~ 2029-02-01 22:00',
        participants: ['林野', '老陶'], recallTags: '人物:林野,老陶 | 主题:袭营,建设 | 重要度:milestone | 伏笔:堵门,北门异响' });
    state.threat.active.status = 'resolved';
    assert.equal(buildLedgerRow(state, state.chronicles.slice(1), 'AM0022', summary).recallTags,
        '人物:老陶 | 主题:建设 | 重要度:normal | 伏笔:无');
});

test('编号按最大值续号，最近三行只放末条消息，禁止程序身份进入发模内容', () => {
    const table = readChronicleContext({ a: { name: '纪要表', content: [['row_id', '概览', '纪要', '编码索引'],
        [1, '远', '略', 'AM0020'], ...[1, 4, 8].map(n => [n + 1, '近', `记${n}`, `AM000${n}`])] } });
    assert.deepEqual(table, { indexCode: 'AM0021', recent: ['近：记1', '近：记4', '近：记8'] });
    const messages = ledgerMessages(full, full.chronicles, table.recent);
    assert.deepEqual(messages, ledgerMessages(full, full.chronicles, table.recent));
    assert.equal(messages[0].content, ledgerMessages(full, [], [], '重试')[0].content);
    assert.doesNotMatch(messages[0].content, /交接|记1/);
    assert.match(messages[1].content, /近：记8/);
    assert.doesNotMatch(messages[1].content, /batch_|t[1-4]|AM0020|row_id|writeSeq/);
});

test('验收8：混合账本按剩余容量保留，零余量也不漏裁；草稿和已发布事实不互相影响', () => {
    const ops = Array.from({ length: 180 }, (_, i) => ({ ...op(`r${i}`), title: i < 65 ? '里程碑' : '交接' }));
    for (const n of [30, 40, 100, 180]) {
        const history = [floor(1, [start, ...ops.slice(0, n)]), floor(2, ops.slice(n))];
        const raw = replayJournal(history, config);
        assert.equal(raw.chronicles.length, 180);
        const boundary = { ...ledgerBatchBoundary(raw.chronicles.slice(0, n), 't1'), anchorTurnId: 't1' };
        const ledger = { confirmed: [boundary] };
        const { authoritative, preview } = replayWithPendingDrafts(history, [op('draft')], config, { ledger });
        assert.equal(authoritative.chronicles.length, Math.max(140, 180 - n));
        assert.equal(preview.chronicles.length, Math.max(140, 181 - n));
        assert.deepEqual(ledgerItems(authoritative).map(i => i.entry.id), ops.slice(n).map(item => item.chronicleId));
        assert.equal(preview.chronicles.at(-1).writeSeq, 181);
        assert.deepEqual(authoritative.orders, raw.orders);
        assert.deepEqual(authoritative.camp, raw.camp);
    }
});

test('检查点不持有游标或计数；同一血统全量重放与命中缓存结果完全一致', () => {
    const cfg = structuredClone(config);
    cfg.scenarios.shelter.startingDay = 10;
    const checkpointCache = createReplayCheckpointCache();
    replayJournal(turns.slice(0, 1), cfg, { checkpointCache });
    const ledger = { confirmed: [first], tokenCounts: { [ledgerItems(full)[2].key]: 123 } };
    const hit = replayJournal(turns, cfg, { checkpointCache, ledger });
    assert.equal(hit._replayedFromCheckpointDay, 10);
    delete hit._replayedFromCheckpointDay;
    assert.equal(hit.chronicles.at(-1).tokenCount, 123);
    assert.deepEqual(hit, replayJournal(turns, cfg, { ledger }));
    assert.equal(replayJournal(turns, cfg, { checkpointCache }).ledgerCursor.through, 0);
});

test('无业务编号的入账序号不能随时间线裁剪回退', () => {
    const state = { chronicles: [], _chronicleWriteSeq: 165 };
    const entry = appendChronicleEntry(state, { day: 7, title: '竣工' });
    assert.deepEqual([entry.id, entry.writeSeq], ['chr_7_166', 166]);
});
