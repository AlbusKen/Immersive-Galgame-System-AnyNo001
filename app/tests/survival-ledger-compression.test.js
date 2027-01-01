import test from 'node:test';
import assert from 'node:assert/strict';
import { appendChronicleEntry, buildUnsummarizedLedgerBlock, enrichReturnedExpedition } from '../src/survival/camp-chronicles.js';
import { ledgerBatchBoundary, resolveLedgerCursor } from '../src/survival/camp-ledger-compression.js';
import { projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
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
