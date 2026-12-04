import test from 'node:test';
import assert from 'node:assert/strict';
import { createIgsChatStore } from '../src/data/shujuku/igs-chat-store.js';
import { IGS_TABLE_SPECS } from '../src/data/shujuku/igs-table-specs.js';
import { createOriginRuntime } from '../src/core/origin-runtime.js';
import { createPointsFloorRecord } from '../src/host/points-floor-record.js';
import { createCombatChatRecord } from '../src/host/combat-chat-record.js';
import { createCachedTableClient } from '../src/data/shujuku/combat-tables.js';
import { readIgsChatEvidence } from '../src/storage/igs-chat-evidence.js';
import { createMemoryStorage } from '../src/storage/preset-store.js';
import { createLedgerMockHost, userInventorySheet } from './helpers/combat-mock-host-ledger.js';
import { createHarness, blk } from './origin-host.js';

const settle = async (engine) => {
    for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve));
    if (engine) await engine.whenSaved();
};

function createV2OriginFixture(t, { chatId = 'chat-v2-origin', chat = [], chatMetadata = {} } = {}) {
    const db = createLedgerMockHost({ supportCallbacks: true });
    db.sheets.sheet_userbag = userInventorySheet();
    const storage = createMemoryStorage();
    const game = createHarness({ enabled: false });
    game.engine.stop();
    game.ctx.chatId = chatId;
    game.ctx.chat = chat;
    game.ctx.chatMetadata = chatMetadata;
    game.ctx.getCurrentChatId = () => game.ctx.chatId;
    game.ctx.saveMetadata = () => { game.saves += 1; };
    const globalObj = { AutoCardUpdaterAPI: db.api, SillyTavern: { getContext: () => game.ctx } };
    let currentApi = db.api;
    const makeStore = () => createIgsChatStore({
        api: () => currentApi,
        chatId: () => game.ctx.chatId,
        chat: () => game.ctx.chat,
        storage,
        chatMetadata: () => (game.ctx.chatMetadata && typeof game.ctx.chatMetadata === 'object'
            ? { data: game.ctx.chatMetadata, save: () => game.ctx.saveMetadata() } : null),
        evidence: (id) => readIgsChatEvidence({ context: game.ctx, chatId: id, storage }),
    });
    let chatStore = makeStore();
    const makeRuntime = () => createOriginRuntime({
        getContext: () => game.ctx,
        readSettings: () => ({ enabled: true, achieveOn: false }),
        readLlm: () => ({}),
        chatStore,
        storage,
        pointsFloorRecord: createPointsFloorRecord(globalObj),
        notice: (kind, text) => game.notes.push({ kind, text }),
    });
    let runtime = makeRuntime();
    t.after(() => { runtime.destroy(); chatStore.dispose(); });
    return {
        db, storage, game, globalObj,
        get chatStore() { return chatStore; },
        get runtime() { return runtime; },
        setApi(next) { currentApi = next; },
        reloadAll() {
            runtime.destroy();
            chatStore.dispose();
            game.ctx.chatMetadata = JSON.parse(JSON.stringify(game.ctx.chatMetadata || {}));
            chatStore = makeStore();
            runtime = makeRuntime();
            runtime.sync();
            return runtime;
        },
    };
}

test('ACU 切滑页/删楼回退 IGS随身·日志或分叉时自动对齐基线，不报 origin-database-conflict 且不丢数据', async (t) => {
    const f = createV2OriginFixture(t);
    f.runtime.sync();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), null);
    f.game.user('开局');
    f.game.ai('欢迎来到星海纪元。');
    await settle(f.runtime.engine);

    // 连续写入世界观、物品与任务
    assert.equal((await f.runtime.engine.dispatch({ type: 'setWorld', value: '星海纪元' })).ok, true);
    assert.equal((await f.runtime.engine.dispatch({ type: 'addItem', name: '星核钥匙', count: 2 })).ok, true);
    const originUid = IGS_TABLE_SPECS.origin.uid;
    const snapshotAfterItem = JSON.parse(JSON.stringify(f.db.sheets[originUid].content));

    assert.equal((await f.runtime.engine.dispatch({ type: 'addItem', name: '跃迁核心', count: 1 })).ok, true);
    const snapshotBranchA = JSON.parse(JSON.stringify(f.db.sheets[originUid].content));

    // 1) 模拟 ACU 切滑页/删楼回退到早期快照（丢掉了「跃迁核心」那一行）
    f.db.sheets[originUid].content = JSON.parse(JSON.stringify(snapshotAfterItem));
    f.chatStore.get().client.invalidate();

    // 下一次写入必须自动对齐基线，不报 origin-database-conflict，且保留「星核钥匙」「跃迁核心」并追加新物品
    const res = await f.runtime.engine.dispatch({ type: 'addItem', name: '护盾发生器', count: 3 });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(f.runtime.engine.isBlocked(), null);
    const bagNames = Object.fromEntries(f.runtime.engine.getState().bag.map((item) => [item.name, item.count]));
    assert.equal(f.runtime.engine.getState().world, '星海纪元');
    assert.equal(bagNames['星核钥匙'], 2);
    assert.equal(bagNames['跃迁核心'], 1);
    assert.equal(bagNames['护盾发生器'], 3);

    // 2) 模拟切回另一条同父滑页分支（snapshotBranchA 只有 跃迁核心，没有 护盾发生器）
    f.db.sheets[originUid].content = JSON.parse(JSON.stringify(snapshotBranchA));
    f.chatStore.get().client.invalidate();
    const res2 = await f.runtime.engine.dispatch({ type: 'setDirection', value: '探索遗迹' });
    assert.equal(res2.ok, true, JSON.stringify(res2));
    assert.equal(f.runtime.engine.isBlocked(), null);
    assert.equal(f.runtime.engine.getState().direction, '探索遗迹');
    const bagAfterMerge = Object.fromEntries(f.runtime.engine.getState().bag.map((item) => [item.name, item.count]));
    assert.equal(bagAfterMerge['护盾发生器'], 3);
    assert.equal(bagAfterMerge['跃迁核心'], 1);
});

test('启动/切聊天瞬态等待不报读取失败，且 ACU 重载空表后自动等待并重读', async (t) => {
    const f = createV2OriginFixture(t);
    // 模拟启动瞬间 chatMetadata 尚未就绪（igs-metadata-not-ready）
    const savedMeta = f.game.ctx.chatMetadata;
    f.game.ctx.chatMetadata = null;
    f.runtime.sync();
    await settle(f.runtime.engine);

    assert.equal(f.runtime.engine.recoveryStatus().status, 'waiting', '瞬态等待不得误报 failed');
    assert.equal(f.game.notes.length, 0, '瞬态等待不得弹读取失败警告');

    // chatMetadata 就绪后 ACU 触发更新回调 -> 自动恢复
    f.game.ctx.chatMetadata = savedMeta;
    f.db.fireTableUpdated();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), null);
    assert.equal(f.runtime.engine.recoveryStatus().status, 'ready');

    // 模拟健康态下 ACU 切聊天/重载先广播空表 {}，随后加载完成再广播有效表
    const origExport = f.db.api.exportTableAsJson;
    let cleared = true;
    f.db.api.exportTableAsJson = () => (cleared ? {} : origExport());
    f.db.fireTableUpdated();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.recoveryStatus().status, 'waiting');

    cleared = false;
    f.db.api.exportTableAsJson = origExport;
    f.db.fireTableUpdated();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), null);
    assert.equal(f.runtime.engine.recoveryStatus().status, 'ready');
});

test('其他插件修改非 <origin> 正文不打断保存，保存失败不提前剥离 <origin> 块，prompt 绑定允许新楼追加', async (t) => {
    const f = createV2OriginFixture(t);
    f.runtime.sync();
    await settle(f.runtime.engine);

    // 1) 写库慢期间其他插件修改同楼非 <origin> 正文，不得报 origin-database-path-changed
    const origInsert = f.db.api.insertRow;
    let releaseInsert;
    let blockOnce = true;
    f.db.api.insertRow = async (...args) => {
        if (blockOnce) {
            blockOnce = false;
            await new Promise((resolve) => { releaseInsert = resolve; });
        }
        return origInsert(...args);
    };
    f.game.user('继续前进');
    const floorIdx = f.game.ai('林间微风拂过。' + blk('积分|+10|探索'));
    await new Promise((resolve) => setImmediate(resolve));
    // 保存中插入插图标签到正文，但 <origin> 块不变
    f.game.ctx.chat[floorIdx].mes = '[igs-img:forest]\n' + f.game.ctx.chat[floorIdx].mes;
    releaseInsert?.();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), null);
    assert.equal(f.runtime.engine.getState().points, 10);

    // 2) 保存失败时不提前剥离正文里的 <origin> 块；重试成功后才剥离
    f.db.api.insertRow = () => false;
    f.game.user('开启宝箱');
    const failIdx = f.game.ai('宝箱打开了。' + blk('获得|古老金币|1'));
    await settle(f.runtime.engine);
    assert.ok(f.runtime.engine.isBlocked());
    assert.match(f.game.ctx.chat[failIdx].mes, /<origin>[\s\S]*古老金币[\s\S]*<\/origin>/, '保存失败时正文必须保留 <origin> 块以防刷新丢失');

    f.db.api.insertRow = origInsert;
    assert.equal((await f.runtime.engine.retrySave()).ok, true);
    await settle(f.runtime.engine);
    assert.doesNotMatch(f.game.ctx.chat[failIdx].mes, /<origin>/, '保存确认后正文才剥离 <origin> 块');
    assert.equal(f.runtime.engine.getState().bag.find((item) => item.name === '古老金币')?.count, 1);

    // 3) onPromptReady 绑定手动操作时，立即追加新用户楼不导致 request-stale
    assert.equal((await f.runtime.engine.dispatch({ type: 'addItem', name: '信号弹', count: 1 })).ok, true);
    const ev = { chat: [{ role: 'user', content: '使用信号弹' }], dryRun: false };
    f.game.emit('prompt_ready', ev);
    f.game.user('使用信号弹');
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), null);
});

test('多楼层缺 igs_points_uid 批量单次 saveChat 打标，且 swipe_info 含 null/空串不报 points-floor-conflict', async (t) => {
    const preExisting = [];
    for (let i = 0; i < 6; i += 1) {
        preExisting.push({ name: 'User', is_user: true, is_system: false, mes: `用户${i}`, swipe_id: 0, swipes: [`用户${i}`], extra: {} });
        preExisting.push({
            name: 'Bot', is_user: false, is_system: false, mes: `回复${i}`, swipe_id: 0,
            swipes: [`回复${i}`, `备选${i}`],
            swipe_info: [{ extra: { igs_points_uid: i === 2 ? null : undefined } }, { extra: { igs_points_uid: i === 2 ? '' : undefined } }],
            extra: {},
        });
    }
    const f = createV2OriginFixture(t, { chat: preExisting });
    f.runtime.sync();
    await settle(f.runtime.engine);

    const savesBefore = f.game.ctx.saveChatCalls;
    const res = await f.runtime.engine.dispatch({ type: 'addItem', name: '批量锚点测试', count: 1 });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(f.game.ctx.saveChatCalls - savesBefore, 1, '6 个缺锚点 AI 楼必须合并为单次 saveChat');
    const aiFloors = f.game.ctx.chat.filter((m) => !m.is_user);
    assert.equal(aiFloors.every((m) => typeof m.extra?.igs_points_uid === 'string' && m.extra.igs_points_uid.length > 0), true);
});

test('数据库存在损坏记录时仍严格 fail-closed，不用元数据备份掩盖损坏', async (t) => {
    const f = createV2OriginFixture(t);
    f.runtime.sync();
    await settle(f.runtime.engine);
    assert.equal((await f.runtime.engine.dispatch({ type: 'setWorld', value: '正常世界' })).ok, true);
    assert.ok(f.game.ctx.chatMetadata.igsOriginBackup?.raw);

    // 篡改表内一条记录载荷，破坏哈希校验
    const originUid = IGS_TABLE_SPECS.origin.uid;
    const rows = f.db.sheets[originUid].content;
    const jsonCol = rows[0].indexOf('载荷JSON');
    rows[rows.length - 1][jsonCol] = '{"parent":null,"set":[],"drop":[]}';

    f.reloadAll();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), 'origin-database-invalid');
});

test('损坏的本地积分待写意图自动丢弃，不永久锁死随身系统与共享积分', async (t) => {
    const f = createV2OriginFixture(t);
    f.runtime.sync();
    await settle(f.runtime.engine);
    f.game.user('开局');
    f.game.ai('初始奖励' + blk('积分|+20|启动'));
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.getState().points, 20);

    // 模拟浏览器异常导致 localStorage 中的积分意图截断损坏
    const pendingKey = `igs:points:pending:v1:${encodeURIComponent(f.game.ctx.chatId)}`;
    f.storage.setItem(pendingKey, '{"broken":true');

    f.reloadAll();
    await settle(f.runtime.engine);
    assert.equal(f.runtime.engine.isBlocked(), null);
    assert.equal(f.runtime.engine.getState().points, 20);
    assert.equal(f.storage.getItem(pendingKey), null, '损坏的本地积分意图应已自动清除');
});

test('ACU insertRow/updateCell 抛异常时作废缓存并返回结构化失败，combat-chat-record 在 saveChat 返回 false 时回滚', async () => {
    let calls = 0;
    const api = {
        exportTableAsJson: () => ({ sheet_a: { uid: 'sheet_a', name: '测试表', content: [['row_id', '名'], ['1', `v${++calls}`]] } }),
        insertRow: async () => { throw new Error('sqlite-busy'); },
        updateCell: async () => { throw new Error('sqlite-busy'); },
    };
    const client = createCachedTableClient({ api });
    assert.equal(client.readTables().ok, true);
    const verBefore = client.version();
    const ins = await client.insertRow('测试表', { 名: '新行' });
    assert.deepEqual(ins, { ok: false, reason: 'insert-failed' });
    assert.ok(client.version() > verBefore, '抛异常后必须作废缓存');
    const verMid = client.version();
    const upd = await client.updateCell('测试表', 1, '名', '改名');
    assert.deepEqual(upd, { ok: false, reason: 'update-failed' });
    assert.ok(client.version() > verMid, 'updateCell 抛异常后必须作废缓存');
    client.dispose();

    const msg = { is_user: false, mes: '开战', swipe_id: 0, swipes: ['开战'], swipe_info: [{ extra: {} }], extra: {} };
    const chat = [msg];
    const host = {
        SillyTavern: { getContext: () => ({ chat, saveChat: async () => false }) },
    };
    const rec = createCombatChatRecord(host);
    const written = await rec.write({ messageId: 0, swipeId: 0 }, 'c-1', { status: 'lobby' });
    assert.deepEqual(written, { ok: false, reason: 'combat-record-save-failed' });
    assert.equal(msg.extra?.igsCombat, undefined, 'saveChat 返回 false 时必须回滚 extra.igsCombat');
});
