import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedgerCompressionRunner } from '../src/survival/camp-ledger-compression-runner.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { buildUnsummarizedLedgerBlock } from '../src/survival/camp-chronicles.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const valid = JSON.stringify({ summary: '老陶交接', chronicleText: '老陶交还钥匙。' });
const failure = code => ({ ok: false, error: { code } });
function makeTurn(n) {
    const ops = [{ v: 1, op: 'chronicle-add', chronicleId: `c${n}`, title: `交接${n}`, summary: '老陶交还钥匙。', participants: ['老陶'] }];
    if (n === 1) ops.unshift({ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ashes', protagonist: { name: '林野', occupation: '工兵' } });
    const { block } = formatTurnBlock({ batchId: `batch_${n}`, ops, brief: `交接${n}` });
    return { turnId: `t${n}`, parentTurnId: n === 1 ? null : `t${n - 1}`, ordinal: n, input: '巡视' + block, body: '' };
}
function fixture(tokens = 10001) {
    const calls = { counts: [], prompts: [], writes: [], saves: [], warnings: [], recoveries: [], views: [] };
    const turns = [makeTurn(1)];
    const head = { sessionId: 'sess', branchId: 'main', headTurnId: 't1', revision: 1, status: 'published' };
    const rows = [['row_id', '编码索引', '概览', '纪要'], [1, 'AM0007', '前文', '昨日报平安']];
    const snapshot = () => ({ ...head, snapshotToken: `snap-${head.revision}` });
    const api = {
        zeroLayer: {
            getSnapshot: async q => { assert.deepEqual(q, { version: 1 }); return { ok: true, value: snapshot() }; },
            readHistory: async () => ({ ok: true, value: { items: turns, hasMore: false } }),
            readTable: async () => ({ ok: true, value: { ...snapshot(), tableData: { sheet: { name: '纪要表', content: rows } } } }),
        },
        appendZeroLayerChronicle: async input => {
            calls.writes.push(structuredClone(input));
            return env.append(input);
        },
    };
    const logicalSource = createLogicalChatSource(api, { includeTable: true });
    const context = {
        chatMetadata: {},
        getTokenCountAsync: async line => { calls.counts.push(line); return env.tokens; },
        saveMetadata: async () => {
            calls.saves.push({ revision: head.revision, data: structuredClone(context.chatMetadata) });
            return env.save();
        },
    };
    const replay = (snap, ledger) => replayJournal(snap.turns, config, { ledger, sessionId: snap.sessionId });
    const env = {
        tokens, calls, context, head, turns, rows, logicalSource,
        save: () => true, reply: () => valid, recover: () => ({ ok: true }),
        append: input => ({ ok: true, value: { revision: ++head.revision, duplicate: false, indexCode: input.row.indexCode } }),
        data: () => context.chatMetadata.igsSurvivalLedger?.sess,
        state: () => replay(logicalSource.getCached(), env.runner.read(head)),
        add() { turns.push(makeTurn(turns.length + 1)); head.headTurnId = turns.at(-1).turnId; head.revision++; },
        async publish() { await env.runner.notify(await logicalSource.read()); },
        restart() {
            env.runner = createLedgerCompressionRunner({ logicalSource, replay,
                getApi: () => api, getContext: () => context,
                secondaryLlm: { request: async ({ messages }, opts) => {
                    calls.prompts.push(messages);
                    assert.equal(opts.leaseKey, 'survival-ledger-compression');
                    return env.reply();
                } },
                recover: async opts => { calls.recoveries.push(opts); return env.recover(); },
                warn: reason => calls.warnings.push(reason), onView: (_, state) => calls.views.push(state.ledgerCursor.through),
            });
        },
    };
    env.restart();
    return env;
}

test('验收1：发布按增量计数，刷新和重启不重算，未达阈值时不读表取编号', async () => {
    const f = fixture(4999.5);
    f.logicalSource.getCachedTable = () => { throw Error('不应读表'); };
    await f.publish();
    f.add();
    await f.publish();
    f.restart();
    await f.publish();
    assert.equal(f.calls.counts.length, 2);
    assert.deepEqual(f.calls.saves.map(s => s.revision), [1, 2]);
    assert.deepEqual(f.state().chronicles.map(c => c.tokenCount), [5000, 5000]);
    assert.match(buildUnsummarizedLedgerBlock(f.state()), /交接1.*\n.*交接2/);
    assert.deepEqual([f.calls.prompts, f.calls.writes, f.calls.warnings], [[], [], []]);
});

test('验收2：重复通知和自身回执只发一次，原稿先保存，确认后清空覆盖计数', async () => {
    const f = fixture(5001);
    f.add();
    const snap = await f.logicalSource.read();
    await Promise.all([f.runner.notify(snap), f.runner.notify(snap), f.runner.notify(snap)]);
    await f.publish();
    assert.deepEqual(f.calls.warnings, []);
    assert.equal(f.calls.prompts.length, 1);
    assert.match(f.calls.prompts[0][1].content, /昨日报平安/);
    assert.equal(f.calls.writes.length, 1);
    const [input] = f.calls.writes;
    assert.deepEqual(input, { expectedSessionId: 'sess', expectedBranchId: 'main', expectedHeadTurnId: 't2', expectedRevision: 2,
        batchId: 'ledger:c1:c2', row: { ...JSON.parse(valid), indexCode: 'AM0008', timeSpan: '2029-01-01 06:00 ~ 2029-01-01 06:00',
            participants: ['老陶'], recallTags: '人物:老陶 | 主题:营地事务 | 重要度:normal | 伏笔:无' } });
    assert.deepEqual(f.calls.saves.map(s => s.revision), [2, 3]);
    assert.deepEqual(f.calls.saves[0].data.igsSurvivalLedger.sess.pending.main.input, input);
    assert.deepEqual(f.data().tokenCounts, {});
    assert.deepEqual(f.data().pending, {});
    assert.equal(f.data().confirmed.length, 1);
    assert.equal(buildUnsummarizedLedgerBlock(f.state()), '');
});

test('验收3：两次生成之间只有最后一条消息变化，第一次无效第二次成功', async () => {
    const f = fixture();
    f.reply = () => f.calls.prompts.length === 1 ? '{' : valid;
    await f.publish();
    assert.equal(f.calls.prompts.length, 2);
    assert.deepEqual(f.calls.prompts[0][0], f.calls.prompts[1][0]);
    assert.equal(f.calls.writes.length, 1);
    assert.equal(f.state().ledgerCursor.through, 1);
});

test('验收4：两次非法时保持全量；下轮带旧条目与增量合并，不重算', async () => {
    const f = fixture();
    f.reply = () => '{}';
    await f.publish();
    assert.equal(f.calls.prompts.length, 2);
    assert.equal(f.calls.writes.length, 0);
    assert.equal(f.state().ledgerCursor.through, 0);
    f.reply = () => valid;
    f.add();
    await f.publish();
    assert.equal(f.calls.counts.length, 2);
    assert.equal(f.calls.writes[0].batchId, 'ledger:c1:c2');
});

test('保存 pending 失败不允许写表；计数暂存后重试不重复调用 tokenizer', async () => {
    const f = fixture();
    f.save = () => false;
    await f.publish();
    assert.equal(f.data(), undefined);
    assert.equal(f.calls.writes.length, 0);
    f.save = () => true;
    f.head.revision++;
    await f.publish();
    assert.equal(f.calls.counts.length, 1);
    assert.equal(f.state().ledgerCursor.through, 1);
});

test('游标保存失败后重启：跨 head 原批原文 duplicate，不生成第二份，新增条目仍保留', async () => {
    const f = fixture();
    f.save = () => f.calls.saves.length !== 2;
    await f.publish();
    assert.equal(f.state().ledgerCursor.through, 0);
    assert.deepEqual(f.data().pending.main.input, f.calls.writes[0]);
    f.context.chatMetadata = structuredClone(f.context.chatMetadata);
    f.restart();
    f.add();
    f.append = input => ({ ok: true, value: { revision: f.head.revision, duplicate: true, indexCode: input.row.indexCode } });
    await f.publish();
    assert.equal(f.calls.prompts.length, 1);
    assert.deepEqual(f.calls.writes[1], f.calls.writes[0]);
    assert.equal(f.state().ledgerCursor.through, 1);
    assert.equal(f.data().confirmed[0].anchorTurnId, 't1');
    assert.match(buildUnsummarizedLedgerBlock(f.state()), /交接2/);
});

for (const outcome of ['已落表', '未落表', '恢复失败']) test(`persist-unknown：${outcome}，恢复前禁止重投`, async () => {
    const f = fixture();
    const order = [];
    f.recover = () => { order.push('recover'); return { ok: outcome !== '恢复失败' }; };
    f.append = input => {
        order.push('append');
        if (f.calls.writes.length === 1) {
            if (outcome === '已落表') f.head.revision++;
            return failure('persist-unknown');
        }
        if (outcome === '未落表') f.head.revision++;
        return { ok: true, value: { revision: f.head.revision, duplicate: outcome === '已落表', indexCode: input.row.indexCode } };
    };
    await f.publish();
    assert.equal(f.calls.prompts.length, 1);
    assert.deepEqual(f.calls.recoveries, [{ abandonUnpublished: false }]);
    assert.deepEqual(order, outcome === '恢复失败' ? ['append', 'recover'] : ['append', 'recover', 'append']);
    assert.equal(f.state().ledgerCursor.through, outcome === '恢复失败' ? 0 : 1);
    if (outcome !== '恢复失败') assert.deepEqual(f.calls.writes[1], f.calls.writes[0]);
});

for (const code of ['pending-turn', 'effects-pending', 'batch-conflict', 'persist-failed', 'scope-changed']) test(`${code} 不忙循环，不丢待确认原文`, async () => {
    const f = fixture();
    f.append = () => failure(code);
    await f.publish();
    assert.deepEqual(f.calls.warnings, [code]);
    assert.equal(f.calls.writes.length, 1);
    assert.equal(f.state().ledgerCursor.through, 0);
    assert.deepEqual(f.data().pending.main.input, f.calls.writes[0]);
    assert.match(buildUnsummarizedLedgerBlock(f.state()), /交接1/);
});

for (const code of ['index-conflict', 'revision-conflict']) test(`${code}：AI 抢号后按分支新快照续号，不改生成内容`, async () => {
    const f = fixture();
    const append = f.append;
    f.append = input => {
        if (f.calls.writes.length > 1) return append(input);
        f.rows.push([2, 'AM0008', '新', '变化']);
        f.head.revision++;
        return failure(code);
    };
    await f.publish();
    assert.equal(f.calls.prompts.length, 1);
    const [before, after] = f.calls.writes;
    assert.deepEqual(after, { ...before, expectedRevision: 2, row: { ...before.row, indexCode: 'AM0009' } });
    assert.equal(f.state().ledgerCursor.through, 1);
});

test('生成期间正常追加：只覆盖原批次，回执合并增量计数，锚点早于实际写入则不剥离', async () => {
    const f = fixture();
    f.reply = () => {
        f.add();
        f.rows.push([2, 'AM0008', '第二回合', '续写']);
        return valid;
    };
    await f.publish();
    assert.equal(f.calls.writes.length, 1);
    const [input] = f.calls.writes;
    assert.deepEqual([input.batchId, input.expectedHeadTurnId, input.row.indexCode], ['ledger:c1:c1', 't2', 'AM0009']);
    assert.deepEqual(f.calls.saves.map(s => s.revision), [2, 3]);
    assert.equal(f.state().ledgerCursor.through, 1);
    assert.deepEqual(f.state().chronicles.map(e => e.tokenCount), [undefined, 10001]);
    assert.equal(f.calls.counts.length, 2);
    const old = replayJournal(f.turns.slice(0, 1), config, { ledger: f.data() });
    assert.equal(old.ledgerCursor.through, 0);
});

test('确认第二批仍从最早的连续边界算起，换分支后共享已确认前缀不读表也不重算', async () => {
    const f = fixture();
    await f.publish();
    f.add();
    f.rows.push([2, 'AM0008', '交接', '第一批']);
    await f.publish();
    assert.deepEqual(f.data().confirmed.map(b => b.batchId), ['ledger:c1:c1', 'ledger:c2:c2']);
    assert.deepEqual(f.data().tokenCounts, {});
    f.head.branchId = 'fork';
    f.head.revision++;
    f.logicalSource.getCachedTable = () => { throw Error('投影不可读取纪要表'); };
    await f.publish();
    assert.deepEqual(f.calls.warnings, []);
    assert.equal(f.state().ledgerCursor.through, 2);
    assert.equal(f.calls.prompts.length, 2);
    assert.equal(f.calls.counts.length, 2);
    assert.equal(f.calls.saves.length, 4);
});

test('迟到回复不可跨分支落表；切换后等待原任务结束再处理新分支', async () => {
    const f = fixture();
    const started = Promise.withResolvers();
    const waiting = Promise.withResolvers();
    f.reply = () => { started.resolve(); return waiting.promise; };
    const before = f.publish();
    await started.promise;
    f.head.branchId = 'fork';
    f.head.revision++;
    const after = f.runner.notify(await f.logicalSource.read());
    assert.equal(f.calls.prompts.length, 1);
    waiting.resolve(valid);
    await Promise.all([before, after]);
    assert.deepEqual(f.calls.writes.map(input => input.expectedBranchId), ['fork']);
});

test('切聊、销毁或取消后迟到的结果不保存', async () => {
    const f = fixture();
    f.reply = () => { f.runner.reset(); return valid; };
    await f.publish();
    assert.deepEqual([f.calls.saves, f.calls.writes], [[], []]);
});

test('忙碌、回填和不可用计数不能触发压缩；网络失败不冒充 JSON 失败', async () => {
    const f = fixture(NaN);
    f.head.status = 'busy';
    await f.publish();
    f.head.status = 'published';
    f.head.pendingTableBackfillCount = 1;
    await f.publish();
    assert.equal(f.calls.counts.length, 0);
    f.head.pendingTableBackfillCount = 0;
    await f.publish();
    assert.equal(f.calls.prompts.length, 0);
    f.tokens = 10001;
    f.head.revision++;
    f.reply = () => { throw Error('network'); };
    await f.publish();
    assert.equal(f.calls.prompts.length, 1);
    assert.deepEqual(f.calls.warnings, ['network']);
    assert.equal(f.state().ledgerCursor.through, 0);
});
