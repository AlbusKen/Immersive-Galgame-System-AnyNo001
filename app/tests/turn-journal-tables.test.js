import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { toLogicalChatList } from '../src/survival/logical-message-view.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';
import { createTurnJournalTables } from '../src/survival/turn-journal-tables.js';
import { createSurvivalChatStore } from '../src/survival/survival-chat-store.js';
import {
    computeEffectiveState,
    createCombatLedger,
    normalizeSnapshot,
    scanGrowthTags,
} from '../src/combat/ledger.js';
import {
    ledgerEntryId,
    normalizeAttributeRecord,
    normalizeLedgerEntry,
    normalizeProfile,
} from '../src/combat/schema.js';
import { combatIdFor, locateCombatStart } from '../src/combat/session.js';
import { challengeCombatIdFor } from '../src/combat/challenge-setup.js';
import { battleRandomKeyFor } from '../src/combat/random-domain.js';
import { floorsSinceCombatStart } from '../src/scene/combat-prompt.js';
import { pointsFloorId } from '../src/scene/points/points-policy.js';
import { foldPointsRecords, pointsRecord } from '../src/scene/points/points-log.js';
import { extractGrowthDirectives } from '../src/scene/combat-directives.js';

function createFakeZeroLayerApi(initialBranches = {}) {
    const branches = new Map();
    for (const [id, turns] of Object.entries(initialBranches)) {
        branches.set(id, turns.map((t) => ({ ...t })));
    }
    let sessionId = 'sess-s08';
    let branchId = Object.keys(initialBranches)[0] || 'main';
    let revision = 1;
    let status = 'published';
    let seq = 0;
    const listeners = new Set();

    const activeTurns = () => branches.get(branchId) || [];
    const buildSnapshot = () => {
        const list = activeTurns();
        const head = list.length ? list[list.length - 1] : null;
        return {
            protocolVersion: 1,
            sessionId,
            branchId,
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            headTurnId: head ? head.turnId : null,
            revision,
            status,
            currentBody: head ? head.body : '废土营地开场白。',
            currentPublicState: { availability: 'unavailable', value: null },
            snapshotToken: `tok-${branchId}-${revision}`,
        };
    };

    const emitChanged = () => {
        const snapshot = buildSnapshot();
        for (const fn of [...listeners]) {
            fn({ kind: 'changed', revision: snapshot.revision, headTurnId: snapshot.headTurnId, snapshot });
        }
    };

    const api = {
        zeroLayer: {
            async getSnapshot({ version }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                return { ok: true, value: buildSnapshot() };
            },
            async readHistory({ version, snapshotToken, limit = 100 }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                const current = buildSnapshot();
                if (snapshotToken && snapshotToken !== current.snapshotToken) {
                    return { ok: false, error: { code: 'snapshot-stale', message: 'stale', retryable: true, recoveryAction: 'reload' } };
                }
                const list = activeTurns();
                return {
                    ok: true,
                    value: {
                        items: list.slice(-limit).map((t) => ({ ...t })),
                        hasMore: false,
                        nextCursor: null,
                    },
                };
            },
            subscribe({ version }, listener) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                listeners.add(listener);
                listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                return {
                    ok: true,
                    value: {
                        unsubscribe: () => listeners.delete(listener),
                    },
                };
            },
        },
        async submitZeroLayerInput(inputText) {
            const list = activeTurns();
            const parentTurnId = list.length ? list[list.length - 1].turnId : null;
            const turnId = `t-${branchId}-${++seq}`;
            const turn = {
                turnId,
                parentTurnId,
                ordinal: list.length + 1,
                input: String(inputText || ''),
                body: `回合 ${list.length + 1} 正文。`,
                createdAt: Date.now() + seq,
            };
            list.push(turn);
            branches.set(branchId, list);
            revision += 1;
            emitChanged();
            return { ok: true, turnId };
        },
        _setStatus(next) {
            status = next;
            revision += 1;
            emitChanged();
        },
        _appendRawTurn(turn) {
            const list = activeTurns();
            const parentTurnId = list.length ? list[list.length - 1].turnId : null;
            const entry = {
                turnId: turn.turnId || `t-${branchId}-${++seq}`,
                parentTurnId,
                ordinal: list.length + 1,
                input: turn.input || '',
                body: turn.body || '',
                createdAt: Date.now() + seq,
            };
            list.push(entry);
            branches.set(branchId, list);
            revision += 1;
            emitChanged();
            return entry;
        },
        _switchBranch(nextBranchId, turnsOverride = null) {
            if (turnsOverride) {
                branches.set(nextBranchId, turnsOverride.map((t) => ({ ...t })));
            } else if (!branches.has(nextBranchId)) {
                branches.set(nextBranchId, []);
            }
            branchId = nextBranchId;
            revision += 1;
            for (const fn of [...listeners]) {
                fn({ kind: 'scope-invalidated', reason: 'branch-changed' });
            }
            listeners.clear();
        },
        _mutateTurnBody(turnId, nextBody) {
            const list = activeTurns();
            const target = list.find((t) => t.turnId === turnId);
            if (!target) throw new Error(`turn not found: ${turnId}`);
            target.body = nextBody;
            revision += 1;
            emitChanged();
        },
        _crudCalls: 0,
        exportTableAsJson() {
            api._crudCalls += 1;
            throw new Error('must-not-call-database-crud');
        },
        insertRow() {
            api._crudCalls += 1;
            throw new Error('must-not-call-database-crud');
        },
        updateRow() {
            api._crudCalls += 1;
            throw new Error('must-not-call-database-crud');
        },
    };
    return api;
}

function makeSkillHeroProfile(id = 'hero-alice', name = '爱丽丝') {
    const normalized = normalizeProfile({
        kind: 'skill-character',
        v: 1,
        id,
        name,
        aliases: ['主角', '我'],
        className: '拾荒者',
        base: { hp: 80, speed: 100 },
        skills: [
            { id: 'sk-1', name: '挥击', intent: 'attack', effects: [{ op: 'damage', amount: 8, target: 'enemy' }] },
            { id: 'sk-2', name: '架盾', intent: 'defend', effects: [{ op: 'block', amount: 8, target: 'self' }] },
            { id: 'sk-3', name: '包扎', intent: 'heal', effects: [{ op: 'heal', amount: 6, target: 'self' }] },
        ],
        passives: [
            { id: 'ps-1', name: '坚韧', trigger: 'battle-start', effects: [{ op: 'block', amount: 4, target: 'self' }] },
        ],
    });
    assert.equal(normalized.ok, true, `profile should normalize: ${JSON.stringify(normalized.errors)}`);
    return {
        id: normalized.value.id,
        kind: normalized.value.kind,
        version: 1,
        createdAt: 1000,
        definition: normalized.value,
    };
}

test('turn-journal-tables: ensure ok without DB CRUD, fails closed when source unready, separates pending drafts from published settlement', async () => {
    let apiRef = null;
    const source = createLogicalChatSource(() => apiRef);
    const drafts = createDraftsStore({ indexedDB: null });
    const tables = createTurnJournalTables(source, drafts);

    // 1. 逻辑源未就绪时，read() 返回失败，绝不当作空表
    const unreadyRead = tables.read();
    assert.equal(unreadyRead.ok, false);
    assert.equal(unreadyRead.status, 'waiting');

    // ensure() 恒为 ok，不触发数据库 CRUD
    const ensured = await tables.ensure();
    assert.equal(ensured.ok, true);

    // 2. 接入正常零层 API 并加载初始回合（含一条 EXP 标签）
    const expText = '废土搜索后获得历练。[igs-combat:exp|爱丽丝|60|废土探险]';
    const api = createFakeZeroLayerApi({
        main: [
            { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: expText, createdAt: 1000 },
        ],
    });
    apiRef = api;
    const initialSnap = await source.read();
    assert.equal(initialSnap.ok, true);

    // 3. 构造档案、EXP 日志与属性基线，经 tables.append() 写入本地草稿（未提交）
    const profile = makeSkillHeroProfile('hero-alice', '爱丽丝');
    const parsedExp = extractGrowthDirectives(expText).directives.find((d) => d.kind === 'exp');
    assert.ok(parsedExp, 'exp directive should parse');
    const zeroAnchor = { turnId: 't-1', tagHash: parsedExp.tagHash, occurrence: parsedExp.occurrence };
    const expEntry = normalizeLedgerEntry({
        id: ledgerEntryId('exp', 'hero-alice', zeroAnchor),
        type: 'exp',
        character: 'hero-alice',
        anchor: zeroAnchor,
        payload: { amount: 60, reason: '废土探险', added: true },
        createdAt: 1001,
    }, { zeroLayer: true });
    assert.equal(expEntry.ok, true, JSON.stringify(expEntry.errors));

    const attrInit = normalizeAttributeRecord({
        id: 'hero-base|hero-alice',
        type: 'hero-base',
        character: 'hero-alice',
        anchor: null,
        createdAt: 1002,
        change: '初始化',
        payload: { scores: { str: 12, dex: 11, con: 10, int: 10, wis: 10, cha: 10 } },
    }, { zeroLayer: true });
    assert.equal(attrInit.ok, true, JSON.stringify(attrInit.errors));

    const chatId = 'chat-s08';
    const ptRec = pointsRecord({
        kind: 'credit',
        sourceId: 'combat-win:t-1',
        domain: 'combat',
        chatId,
        anchor: { floorId: 't-1', swipeId: 0 },
        parent: null,
        amount: 25,
        meta: null,
    }, 1003);

    assert.equal((await tables.append('profile', [profile])).ok, true);
    assert.equal((await tables.append('ledger', [expEntry.value])).ok, true);
    assert.equal((await tables.append('attribute', [attrInit.value])).ok, true);
    assert.equal((await tables.append('points', [ptRec])).ok, true);
    assert.equal(api._crudCalls, 0, 'must never touch database table CRUD');

    // 4. 提交前：tables.read() 展示 pending: true，但已生效结算（战斗、属性、积分）不计入草稿！
    const pendingRead = tables.read();
    assert.equal(pendingRead.ok, true);
    assert.equal(pendingRead.zeroLayer, true);
    assert.equal(pendingRead.profile.length, 1);
    assert.equal(pendingRead.profile[0].pending, true);
    assert.equal(pendingRead.ledger.length, 1);
    assert.equal(pendingRead.ledger[0].pending, true);
    assert.equal(pendingRead.attribute.length, 1);
    assert.equal(pendingRead.attribute[0].pending, true);
    assert.equal(pendingRead.points.length, 1);
    assert.equal(pendingRead.points[0].pending, true);
    assert.equal(pendingRead.published.ledger.length, 0);
    assert.equal(pendingRead.pending.ledger.length, 1);

    const floorsBefore = toLogicalChatList(source.getCached()).chat;
    const snapBefore = normalizeSnapshot(pendingRead, { zeroLayer: true });
    assert.equal(snapBefore.ok, true);
    assert.equal(snapBefore.entries.length, 0, 'pending ledger drafts must NOT enter authoritative snapshot');
    assert.equal(snapBefore.attributes.length, 0, 'pending attribute drafts must NOT enter authoritative snapshot');
    assert.equal(snapBefore.profiles.size, 0, 'pending profile drafts must NOT enter authoritative snapshot');

    const pointsBefore = foldPointsRecords(pendingRead.points, floorsBefore, chatId);
    assert.equal(pointsBefore.ok, true);
    assert.equal(pointsBefore.balance, 0, 'pending points drafts must NOT count in authoritative balance');

    // 5. 经 turnComposer 提交回合：发布 <surv-turn> 进逻辑血统并清空草稿，随后重放生效！
    const composer = createTurnComposer({
        logicalSource: source,
        draftsStore: drafts,
        submitZeroLayerInput: (input) => api.submitZeroLayerInput(input),
    });
    const submitted = await composer.submitTurn({ playerText: '整理战利品与状态' });
    assert.equal(submitted.ok, true, JSON.stringify(submitted));
    assert.equal(submitted.clearedDraft, true);

    await source.read();
    const publishedRead = tables.read();
    assert.equal(publishedRead.ok, true);
    assert.equal(publishedRead.published.profile.length, 1);
    assert.equal(publishedRead.published.ledger.length, 1);
    assert.equal(publishedRead.published.attribute.length, 1);
    assert.equal(publishedRead.published.points.length, 1);
    assert.equal(publishedRead.pending.ledger.length, 0);
    assert.equal(publishedRead.ledger[0].pending, undefined);

    const floorsAfter = toLogicalChatList(source.getCached()).chat;
    const effective = computeEffectiveState(
        normalizeSnapshot(publishedRead, { zeroLayer: true }),
        floorsAfter,
        { userName: '爱丽丝', chatId, zeroLayer: true },
    );
    assert.equal(effective.ok, true);
    const hero = effective.characters.get('hero-alice');
    assert.ok(hero, 'hero profile should be active after publish');
    assert.equal(hero.exp, 60, 'published exp entry anchored to t-1 should apply');
    assert.equal(hero.attributes.scores.str, 12, 'published attribute init should apply');

    const pointsAfter = foldPointsRecords(publishedRead.points, floorsAfter, chatId);
    assert.equal(pointsAfter.ok, true);
    assert.equal(pointsAfter.balance, 25, 'published points anchored to turnId t-1 should settle');

    tables.dispose();
    source.destroy();
});

test('zero-layer turnId anchor validation: validates body tag, detects tag-missing, and naturally invalidates on branch rollback', async () => {
    const expText = '清理废墟获得经验。[igs-combat:exp|爱丽丝|80|清理废墟][igs-combat:stat|爱丽丝|str|1|苦练]';
    const api = createFakeZeroLayerApi({
        main: [
            { turnId: 't-root', parentTurnId: null, ordinal: 1, input: '开局', body: '安全抵达营地。', createdAt: 1000 },
            { turnId: 't-branch-a', parentTurnId: 't-root', ordinal: 2, input: '探索A区', body: expText, createdAt: 2000 },
        ],
    });
    const source = createLogicalChatSource(() => api);
    const drafts = createDraftsStore({ indexedDB: null });
    const composer = createTurnComposer({
        logicalSource: source,
        draftsStore: drafts,
        submitZeroLayerInput: (input) => api.submitZeroLayerInput(input),
    });
    const memStorage = (() => {
        const map = new Map();
        return {
            getItem: (k) => (map.has(k) ? map.get(k) : null),
            setItem: (k, v) => { map.set(k, String(v)); },
            removeItem: (k) => { map.delete(k); },
        };
    })();
    const chatId = 'chat-branch';
    const store = createSurvivalChatStore({
        logicalSource: source,
        draftsStore: drafts,
        storage: memStorage,
        api: () => api,
        chatId: () => chatId,
        chat: () => toLogicalChatList(source.getCached()).chat || [],
        userName: () => '爱丽丝',
    });
    await source.read();

    try {
        const owner = store.get();
        assert.equal(owner.zeroLayer, true);
        assert.equal(owner.inventory, null, 'survival chat store must not inject inventory');

        const ledger = createCombatLedger({
            tables: owner.raw,
            attributeStore: owner.attributeStore,
            chat: () => toLogicalChatList(source.getCached()).chat || [],
            chatId: () => chatId,
            userName: () => '爱丽丝',
            inventory: owner.inventory,
            zeroLayer: true,
        });

        // 先写入主角档案与属性基线并发布
        const profile = makeSkillHeroProfile('hero-alice', '爱丽丝');
        await owner.journalTables.append('profile', [profile]);
        await owner.attributeStore.append([{
            id: 'hero-base|hero-alice',
            type: 'hero-base',
            character: 'hero-alice',
            anchor: null,
            createdAt: 1001,
            change: '初始化',
            payload: { scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } },
        }]);
        assert.equal((await composer.submitTurn({ playerText: '建档' })).ok, true);
        await source.read();

        // 扫描 t-branch-a 中的成长与属性标签 -> 生成 turnId 锚点
        const scanned = await ledger.scan();
        assert.equal(scanned.ok, true, JSON.stringify(scanned));
        assert.equal(scanned.entries.length, 1);
        assert.equal(scanned.entries[0].anchor.turnId, 't-branch-a');
        assert.equal('messageId' in scanned.entries[0].anchor, false);
        assert.equal(scanned.attributes.length, 1);
        assert.equal(scanned.attributes[0].anchor.turnId, 't-branch-a');

        // 同时写一条锚定在 t-branch-a 上的积分收入
        const ptRec = pointsRecord({
            kind: 'credit',
            sourceId: 'combat-win:t-branch-a',
            domain: 'combat',
            chatId,
            anchor: { floorId: 't-branch-a', swipeId: 0 },
            parent: null,
            amount: 40,
            meta: null,
        }, 2005);
        assert.equal((await owner.points.commit(ptRec)).ok, true);

        // 发布草稿并检查三方状态全部生效
        assert.equal((await composer.submitTurn({ playerText: '提交扫描与积分' })).ok, true);
        await source.read();

        const stateActive = await ledger.effectiveState();
        assert.equal(stateActive.ok, true);
        assert.equal(stateActive.characters.get('hero-alice').exp, 50);
        assert.equal(stateActive.characters.get('hero-alice').attributes.scores.str, 11);
        assert.equal(owner.points.read().balance, 40);

        // 情形 A：正文标签从 t-branch-a 被删掉 -> 校验报 tag-missing，经验与属性失效
        api._mutateTurnBody('t-branch-a', '空无一物的废墟。');
        await source.read({ force: true });
        const stateTagMissing = await ledger.effectiveState();
        assert.equal(stateTagMissing.ok, true);
        assert.equal(stateTagMissing.characters.get('hero-alice').exp, 0);
        assert.equal(stateTagMissing.characters.get('hero-alice').attributes.scores.str, 10);
        assert.ok(stateTagMissing.inactive.some((item) => item.reason === 'tag-missing'));

        // 恢复 t-branch-a 正文后重新生效，再切换分支到 branch-b（仅保留 t-root 及其后续，不含 t-branch-a）
        api._mutateTurnBody('t-branch-a', expText);
        await source.read({ force: true });
        const turnWithPublishedOps = source.getCached().turns.find((t) => t.input.includes('<surv-turn'));
        const turnWithScanOps = source.getCached().turns.filter((t) => t.input.includes('<surv-turn'))[1];

        // 构造一个带相同档案/账本/积分 op（模拟误跨分支引用 t-branch-a）的新分支：t-branch-a 不在血统上
        api._switchBranch('branch-b', [
            { turnId: 't-root', parentTurnId: null, ordinal: 1, input: '开局', body: '安全抵达营地。', createdAt: 1000 },
            { turnId: 't-b-2', parentTurnId: 't-root', ordinal: 2, input: turnWithPublishedOps.input, body: '另一条分支建档。', createdAt: 3000 },
            { turnId: 't-b-3', parentTurnId: 't-b-2', ordinal: 3, input: turnWithScanOps.input, body: '另一条分支。', createdAt: 3100 },
        ]);
        await source.read({ force: true });

        const stateOtherBranch = await ledger.effectiveState();
        assert.equal(stateOtherBranch.ok, true);
        assert.equal(stateOtherBranch.characters.get('hero-alice').exp, 0, 'exp anchored to old branch turnId must be invalidated');
        assert.equal(stateOtherBranch.characters.get('hero-alice').attributes.scores.str, 10, 'story stat anchored to old branch turnId must be invalidated');
        assert.ok(
            stateOtherBranch.inactive.some((item) => item.reason === 'turn-not-in-lineage'),
            `expected turn-not-in-lineage, got: ${JSON.stringify(stateOtherBranch.inactive)}`,
        );
        assert.equal(owner.points.read().balance, 0, 'points anchored to old branch turnId must naturally invalidate');
    } finally {
        store.dispose();
        source.destroy();
    }
});

test('ordinary-mode anchor regression gate: rejects turnId anchors without zeroLayer flag and preserves messageId+swipeId semantics', () => {
    // 1. 普通模式（未传 zeroLayer: true）必须拒绝 turnId 锚点
    const zeroAnchor = { turnId: 't-1', tagHash: 'abc123', occurrence: 0 };
    const rejectedLedger = normalizeLedgerEntry({
        id: 'exp|hero|t-1|abc123|0',
        type: 'exp',
        character: 'hero',
        anchor: zeroAnchor,
        payload: { amount: 20, reason: '测试' },
        createdAt: 100,
    });
    assert.equal(rejectedLedger.ok, false, 'ordinary mode must reject turnId ledger anchor');

    const rejectedAttr = normalizeAttributeRecord({
        id: 'story|hero|t-1|abc123|0',
        type: 'story',
        character: 'hero',
        anchor: zeroAnchor,
        payload: { ability: 'str', amount: 1, reason: '测试' },
        createdAt: 100,
        change: '力量+1',
    });
    assert.equal(rejectedAttr.ok, false, 'ordinary mode must reject turnId attribute anchor');

    // 2. 普通模式保留原有 messageId + swipeId 锚点校验（swipe-changed / message-missing）
    const body = '获得历练。[igs-combat:exp|爱丽丝|50|日常训练]';
    const d = extractGrowthDirectives(body).directives[0];
    const normalAnchor = { messageId: 1, swipeId: 0, tagHash: d.tagHash, occurrence: d.occurrence };
    const profile = makeSkillHeroProfile('hero-alice', '爱丽丝');
    const exp = normalizeLedgerEntry({
        id: ledgerEntryId('exp', 'hero-alice', normalAnchor),
        type: 'exp',
        character: 'hero-alice',
        anchor: normalAnchor,
        payload: { amount: 50, reason: '日常训练' },
        createdAt: 100,
    });
    assert.equal(exp.ok, true);

    const snapshot = normalizeSnapshot({
        ok: true,
        profile: [profile],
        ledger: [exp.value],
        attribute: [],
        missing: [],
    });
    assert.equal(snapshot.ok, true);

    const chatMatch = [{ is_user: true, mes: 'hi' }, { is_user: false, swipe_id: 0, mes: body }];
    const okState = computeEffectiveState(snapshot, chatMatch, { userName: '爱丽丝' });
    assert.equal(okState.characters.get('hero-alice').exp, 50);

    const chatSwiped = [{ is_user: true, mes: 'hi' }, { is_user: false, swipe_id: 1, mes: body }];
    const swipedState = computeEffectiveState(snapshot, chatSwiped, { userName: '爱丽丝' });
    assert.equal(swipedState.characters.get('hero-alice').exp, 0);
    assert.equal(swipedState.inactive[0].reason, 'swipe-changed');

    // 3. 普通模式 floorsSinceCombatStart 保持按数组索引计距
    const physicalChat = [
        { is_user: true, mes: '1' },
        { is_user: false, mes: 'fight' },
        { is_user: true, mes: '2' },
        { is_user: false, mes: 'calm' },
    ];
    assert.equal(floorsSinceCombatStart(physicalChat, 5, (m) => m.mes === 'fight'), 3);
});

test('seed domain migration to turnId and logical-turn cooldown counting', () => {
    const startTag = '荒野遇敌！[igs-combat:start|荒野伏击|荒原掠夺者]';
    const logicalChat = [
        { is_user: true, isLogical: true, turnId: 'turn-alpha', ordinal: 1, mes: '巡逻' },
        { is_user: false, isLogical: true, turnId: 'turn-alpha', ordinal: 1, mes: startTag },
        { is_user: true, isLogical: true, turnId: 'turn-beta', ordinal: 2, mes: '休整' },
        { is_user: false, isLogical: true, turnId: 'turn-beta', ordinal: 2, mes: '风平浪静。' },
    ];

    // 1. locateCombatStart 在 zeroLayer: true 下产出 turnId 锚点与 turnId 战斗 ID
    const located = locateCombatStart(logicalChat, 1, undefined, { combat: true, zeroLayer: true });
    assert.equal(located.ok, true);
    assert.equal(located.anchor.turnId, 'turn-alpha');
    assert.equal('messageId' in located.anchor, false);
    assert.ok(located.combatId.startsWith('cb|turn-alpha|'));

    // 即使消息在数组中的位置变化（比如前面插入一轮或裁剪），同 turnId 的随机种子域保持一致，不同 turnId 不同
    const shiftedChat = [
        { is_user: true, isLogical: true, turnId: 'turn-zero', ordinal: 0, mes: '前置' },
        ...logicalChat,
    ];
    const locatedShifted = locateCombatStart(shiftedChat, 2, undefined, { combat: true, zeroLayer: true });
    assert.equal(locatedShifted.combatId, located.combatId);
    assert.equal(
        battleRandomKeyFor('chat-1', located.combatId),
        battleRandomKeyFor('chat-1', locatedShifted.combatId),
    );
    assert.notEqual(
        battleRandomKeyFor('chat-1', combatIdFor({ turnId: 'turn-alpha', tagHash: 'h', occurrence: 0 })),
        battleRandomKeyFor('chat-1', combatIdFor({ turnId: 'turn-beta', tagHash: 'h', occurrence: 0 })),
    );
    assert.equal(challengeCombatIdFor({ turnId: 'turn-alpha', tagHash: 'h', occurrence: 0 }), 'ch|turn-alpha|h|0');

    // 普通模式 locateCombatStart（未传 zeroLayer: true）仍产出 messageId + swipeId
    const locatedOrdinary = locateCombatStart(logicalChat, 1, undefined, { combat: true });
    assert.equal(locatedOrdinary.ok, true);
    assert.equal(locatedOrdinary.anchor.messageId, 1);
    assert.equal('turnId' in locatedOrdinary.anchor, false);

    // 2. 逻辑回合冷却按 ordinal 计数（2 个逻辑回合含 4 条展开消息，距离为 2 而非 3）
    const dist = floorsSinceCombatStart(logicalChat, 5, (m) => m.mes.includes('[igs-combat:start'));
    assert.equal(dist, 2, 'cooldown distance must count logical turns (ordinal), not user+assistant array length');

    // 最新回合刚开战（maxOrdinal=1, battleOrdinal=1）-> 距离为 1
    const distImmediate = floorsSinceCombatStart(logicalChat.slice(0, 2), 5, (m) => m.mes.includes('[igs-combat:start'));
    assert.equal(distImmediate, 1);

    // 超过冷却窗口返回 null
    const distOutside = floorsSinceCombatStart(logicalChat, 1, (m) => m.mes.includes('[igs-combat:start'));
    assert.equal(distOutside, null);

    // 3. pointsFloorId 在逻辑消息上直接返回 turnId，无物理 extra 依赖
    assert.equal(pointsFloorId(logicalChat[1]), 'turn-alpha');
});

test('bundled igs-survival.bundle.js wires createSurvivalChatStore (inventory=null, zeroLayer=true) and settles ledger via turn-journal', async () => {
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const win = dom.window;
    const expText = '搜索补给。[igs-combat:exp|爱丽丝|45|拾荒]';
    const api = createFakeZeroLayerApi({
        main: [
            { turnId: 't-bundle-1', parentTurnId: null, ordinal: 1, input: '出发', body: expText, createdAt: 1000 },
        ],
    });
    win.AutoCardUpdaterAPI = api;
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-bundle-s08',
            name1: '爱丽丝',
            name2: '废土',
            chat: [{ is_user: false, mes: '物理楼层（不可读写）' }],
            eventSource: { on() {}, off() {}, removeListener() {} },
            event_types: {},
        }),
    };

    const bundle = await import('../dist/igs-survival.bundle.js');
    const igs = bundle.bootstrapIGS({
        global: win,
        startupDelayMs: 0,
        indexedDB: null,
        autoAttachMagicWand: false,
    });
    try {
        await igs.logicalSource.read();
        const owner = igs.chatStore.get();
        assert.equal(owner.zeroLayer, true);
        assert.equal(owner.inventory, null);

        // attributeAccess 在 inventory === null 下工作正常不抛错
        const attrSource = owner.attributeAccess.source();
        assert.equal(attrSource.ready, true);

        const profile = makeSkillHeroProfile('hero-alice', '爱丽丝');
        const jt = igs.journalTables();
        assert.equal((await jt.ensure()).ok, true);
        assert.equal((await jt.append('profile', [profile])).ok, true);

        const d = extractGrowthDirectives(expText).directives[0];
        const anchor = { turnId: 't-bundle-1', tagHash: d.tagHash, occurrence: d.occurrence };
        const exp = normalizeLedgerEntry({
            id: ledgerEntryId('exp', 'hero-alice', anchor),
            type: 'exp',
            character: 'hero-alice',
            anchor,
            payload: { amount: 45, reason: '拾荒', added: true },
            createdAt: 1005,
        }, { zeroLayer: true });
        assert.equal(exp.ok, true);
        assert.equal((await jt.append('ledger', [exp.value])).ok, true);

        // 发布回合后读回已生效状态
        const submit = await igs.turnComposer.submitTurn({ playerText: '记录收获' });
        assert.equal(submit.ok, true);
        await igs.logicalSource.read();

        const read = jt.read();
        assert.equal(read.ok, true);
        assert.equal(read.published.profile.length, 1);
        assert.equal(read.published.ledger.length, 1);
        assert.equal(read.pending.ledger.length, 0);

        const effective = computeEffectiveState(
            normalizeSnapshot(read, { zeroLayer: true }),
            toLogicalChatList(igs.logicalSource.getCached()).chat,
            { userName: '爱丽丝', chatId: 'chat-bundle-s08', zeroLayer: true },
        );
        assert.equal(effective.ok, true);
        assert.equal(effective.characters.get('hero-alice').exp, 45);
        assert.equal(api._crudCalls, 0);
    } finally {
        await igs.shutdown();
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        dom.window.close();
    }
});
