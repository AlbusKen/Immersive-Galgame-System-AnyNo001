import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    buildSurvivalStarterCombatRecords,
    describeOccupationStarterPreview,
} from '../src/survival/survival-starter-deck.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { toLogicalChatList } from '../src/survival/logical-message-view.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnJournalTables } from '../src/survival/turn-journal-tables.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { computeEffectiveState, createCombatLedger, normalizeSnapshot } from '../src/combat/ledger.js';
import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { combatBattleOn } from '../src/visual/igs-ui/combat-settings.js';
import { createCombatDeckPanelController } from '../src/visual/igs-ui/combat-deck-panel.js';

function createStartTurnApi({ occupation = '退役工兵', heroName = '林野' } = {}) {
    const startBlock = formatTurnBlock({
        batchId: 'b_start_deck_1',
        ops: [{
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 'seed_deck_1',
            prologue: true,
            protagonist: {
                name: heroName,
                occupation,
                trait: '筑墙抢修',
                appearance: '风尘仆仆的退役工兵',
            },
        }],
        brief: '第1天清晨，孤身踏上废土。',
    });
    assert.equal(startBlock.ok, true);
    const turns = [{
        turnId: 't-start-1',
        parentTurnId: null,
        ordinal: 1,
        input: `出发求生\n${startBlock.block}`,
        body: `[igs-scene:废土旧国道|清晨|灰烬阴天]\n[igs-char:${heroName}|冷静|先清点随身装备，再找能立足的地方。]\n荒原上冷风卷起铁锈碎屑。`,
        createdAt: 1000,
    }];
    let crudCalls = 0;
    return {
        _getCrudCalls: () => crudCalls,
        exportTableAsJson() { crudCalls += 1; throw new Error('must-not-call-db-crud'); },
        insertRow() { crudCalls += 1; throw new Error('must-not-call-db-crud'); },
        updateRow() { crudCalls += 1; throw new Error('must-not-call-db-crud'); },
        zeroLayer: {
            async getSnapshot() {
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-deck-1',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        headTurnId: 't-start-1',
                        revision: 1,
                        status: 'published',
                        currentBody: turns[0].body,
                        currentPublicState: { availability: 'unavailable', value: null },
                        snapshotToken: 'tok-deck-1',
                    },
                };
            },
            async readHistory() {
                return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
            },
            subscribe(_req, listener) {
                listener({
                    kind: 'snapshot',
                    snapshot: {
                        protocolVersion: 1,
                        sessionId: 'sess-deck-1',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        headTurnId: 't-start-1',
                        revision: 1,
                        status: 'published',
                        currentBody: turns[0].body,
                        currentPublicState: { availability: 'unavailable', value: null },
                        snapshotToken: 'tok-deck-1',
                    },
                });
                return { ok: true, value: { unsubscribe() {} } };
            },
        },
    };
}

test('survival-starter-deck: all 4 preset occupations + custom occupation produce valid 20-card starter deck, class & attributes', () => {
    for (const occ of ['退役工兵', '战地医护', '荒原斥候', '拾荒木工', '流浪机械师']) {
        const res = buildSurvivalStarterCombatRecords({
            v: 1,
            op: 'start',
            scenario: 'shelter',
            difficulty: 'standard',
            seed: 's1',
            prologue: true,
            protagonist: { name: '林野', occupation: occ },
        }, { userName: 'User' });
        assert.equal(res.ok, true, `${occ} should succeed: ${JSON.stringify(res)}`);
        assert.equal(res.profiles.length, 2);
        assert.equal(res.attributes.length, 1);
        assert.equal(res.profiles[0].kind, 'class');
        assert.equal(res.profiles[1].kind, 'deck-character');
        assert.equal(res.profiles[1].definition.starterDeck.length, 20);
        assert.equal(res.profiles[1].definition.personalPool.length, 8);
        assert.ok(res.profiles[1].definition.aliases.includes('User'));
        assert.ok(res.profiles[1].definition.aliases.includes('主角'));

        const preview = describeOccupationStarterPreview(occ);
        assert.equal(preview.deckSize, 20);
        assert.equal(preview.cards.length, 8);
        assert.ok(preview.heroSkillName.length > 0);
        assert.ok(preview.classPassiveName.length > 0);
    }
});

test('turn-journal-tables + combat ledger: published start op auto-hydrates protagonist starter deck, attributes & native deck panel', async () => {
    const api = createStartTurnApi({ occupation: '退役工兵', heroName: '林野' });
    const source = createLogicalChatSource(() => api);
    const drafts = createDraftsStore({ indexedDB: null });
    const tables = createTurnJournalTables(source, drafts, { userName: () => 'User' });

    const snap = await source.read();
    assert.equal(snap.ok, true);
    const read = tables.read();
    assert.equal(read.ok, true);
    assert.equal(read.published.profile.length, 2);
    assert.equal(read.published.attribute.length, 1);
    assert.equal(api._getCrudCalls(), 0);

    const floors = toLogicalChatList(snap).chat;
    const ledgerSnap = normalizeSnapshot(read, { zeroLayer: true });
    assert.equal(ledgerSnap.ok, true);
    const effective = computeEffectiveState(ledgerSnap, floors, { userName: 'User', chatId: 'chat-deck-1', zeroLayer: true });
    assert.equal(effective.ok, true);
    assert.ok(effective.attributes.heroId, 'protagonist heroId should resolve via User alias');

    const hero = effective.characters.get(effective.attributes.heroId);
    assert.ok(hero, 'hero character view should exist');
    assert.equal(hero.name, '林野');
    assert.equal(hero.kind, 'deck-character');
    assert.equal(hero.className, '退役工兵');
    assert.equal(hero.deck.length, 20);
    assert.equal(hero.deckErrors.length, 0);
    assert.equal(hero.attributes.protagonist, true);
    assert.equal(hero.attributes.initialized, true);
    assert.equal(hero.attributes.scores.str, 13);
    assert.equal(hero.attributes.scores.con, 13);

    // 验证战斗会话优先使用账本真实 20 张卡组与职业/个人被动
    const battleSetup = buildSurvivalCombatSetup({
        kind: 'expedition',
        combatId: 'cbt_starter_sync',
        enemyName: '废土暴徒',
        enemyThreat: 18,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: hero.attributes.scores },
        heroLedgerView: hero,
    });
    const heroUnit = battleSetup.setup.units.find((u) => u.id === 'hero');
    assert.ok(heroUnit);
    assert.equal(heroUnit.deck.length, 20, 'real combat should use the 20-card deck from ledger');
    assert.equal(heroUnit.heroSkill?.name, '火力校准');
    assert.ok(heroUnit.passives.some((p) => p.name === '坚守'));
    assert.ok(heroUnit.passives.some((p) => p.name === '老兵戒备'));

    const session = createSurvivalCombatSession({
        kind: 'expedition',
        combatId: 'cbt_starter_sync_run',
        enemyName: '废土暴徒',
        enemyThreat: 18,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: hero.attributes.scores },
        heroLedgerView: hero,
    });
    const started = session.start();
    assert.equal(started.ok, true, `battle with ledger deck should start cleanly: ${JSON.stringify(started)}`);
    const battleState = session.state().battle;
    const heroPiles = battleState?.piles?.hero;
    assert.ok(heroPiles, 'hero battle piles should exist');
    const totalCards = (heroPiles.hand?.length || 0) + (heroPiles.draw?.length || 0) + (heroPiles.discard?.length || 0);
    assert.equal(totalCards, 20, 'hero battle deck should contain all 20 starter cards from ledger');
    assert.ok((heroPiles.hand?.length || 0) >= 5, 'hero should draw at least 5 cards into opening hand');
    session.dispose();

    // 验证原生 IGS 人物状态/卡组面板直接渲染主角属性与 20 张初始卡组
    const dom = new JSDOM('<!doctype html><html><body><div id="igs-overlay"></div></body></html>');
    const ledger = createCombatLedger({
        tables,
        chat: () => floors,
        chatId: () => 'chat-deck-1',
        userName: () => 'User',
        zeroLayer: true,
    });
    const panel = createCombatDeckPanelController(dom.window.document, {
        getLedger: () => ledger,
        getUserName: () => 'User',
    });
    const overlay = dom.window.document.getElementById('igs-overlay');
    const opened = panel.open(overlay);
    assert.equal(opened.ok, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.match(overlay.textContent, /林野/);
    assert.match(overlay.textContent, /退役工兵/);
    assert.match(overlay.textContent, /坚守/);
    assert.match(overlay.textContent, /火力校准/);

    // 切换到「卡组」页，验证 20 张卡与废土卡名全部呈现
    const deckTab = overlay.querySelector('[data-deck-act="page"][data-deck-id="deck"]');
    assert.ok(deckTab, 'deck tab button should exist');
    deckTab.click();
    assert.match(overlay.textContent, /20 张/);
    assert.match(overlay.textContent, /精准点射/);
    assert.match(overlay.textContent, /破片手雷/);
    assert.match(overlay.textContent, /沙袋工事/);

    panel.dispose();
    tables.dispose();
});

test('bootstrap-survival: enables combatExpansion by default even when legacy storage had enabled:false, exposing native status/deck panel', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div></body></html>', { url: 'http://localhost/' });
    const legacyStore = new Map([
        ['igs-reader-settings-v9-default', JSON.stringify({
            statusHud: { enabled: false },
            combatExpansion: { enabled: false, kind: 'combat' },
        })],
        ['igs-vn-bridge-v1', JSON.stringify({
            stats: { enabled: true },
        })],
        ['igs:stats-generation:pending:v1:chat-boot-deck', JSON.stringify({ version: 1, id: 'sg-old', chatId: 'chat-boot-deck', records: [{ id: 'r1', type: 'x', payload: {} }], bases: [], result: {} })],
        ['igs:hero-init:pending:v1:chat-boot-deck', JSON.stringify({ version: 1 })],
    ]);
    const storage = {
        get length() { return legacyStore.size; },
        key: (i) => Array.from(legacyStore.keys())[i] ?? null,
        getItem: (k) => (legacyStore.has(k) ? legacyStore.get(k) : null),
        setItem: (k, v) => { legacyStore.set(k, String(v)); },
        removeItem: (k) => { legacyStore.delete(k); },
    };
    const api = createStartTurnApi({ occupation: '荒原斥候', heroName: '顾沉' });
    dom.window.AutoCardUpdaterAPI = api;
    let currentChatId = '';
    dom.window.SillyTavern = {
        getContext: () => ({
            chatId: currentChatId,
            name1: 'User',
            chat: [{ is_user: false, mes: '<start>开场白</start>' }],
            characters: [{ name: '末日求生卡', data: { extensions: {} } }],
            characterId: 0,
        }),
    };

    const instance = bootstrapIGS({
        global: dom.window,
        storage,
        indexedDB: null,
        startupDelayMs: 0,
        autoEnterSurvivalUi: false,
    });
    try {
        const unified = instance.getUnifiedSettings();
        assert.equal(unified.readerSettings.combatExpansion.enabled, true, 'survival mode should default combatExpansion.enabled to true');
        assert.equal(combatBattleOn(unified.readerSettings.combatExpansion), true, 'combatBattleOn should be true by default');
        assert.notEqual(unified.bridge?.stats?.enabled, true, 'must ignore legacy localStorage bridge.stats.enabled without _survivalManual');
        assert.equal(legacyStore.has('igs:stats-generation:pending:v1:chat-boot-deck'), false, 'stale stats-generation pending intent must be purged on survival boot');
        assert.equal(legacyStore.has('igs:hero-init:pending:v1:chat-boot-deck'), false, 'stale hero-init pending intent must be purged on survival boot');

        // 模拟真实酒馆：先在空 chatId 触发一次 getLedger，再切换进入真实聊天触发 retireBundle，绝不能抛出 client.stats.exports 异常
        assert.ok(instance.combatServices.getLedger(), 'ledger before chat switch');
        currentChatId = 'chat-boot-deck';
        await instance.logicalSource.read();
        const combatLedger = instance.combatServices.getLedger();
        assert.ok(combatLedger, 'combat ledger should survive chat switch / retireBundle cleanly');
        const st = await combatLedger.effectiveState();
        assert.equal(st.ok, true);
        const hero = st.characters.get(st.attributes.heroId);
        assert.ok(hero);
        assert.equal(hero.name, '顾沉');
        assert.equal(hero.className, '荒原斥候');
        assert.equal(hero.deck.length, 20);

        // 若用户在生存版显式关闭 combatExpansion，应尊重用户选择
        const saved = instance.saveUnifiedSettings({
            readerSettings: {
                ...unified.readerSettings,
                combatExpansion: { ...unified.readerSettings.combatExpansion, enabled: false },
            },
        });
        assert.equal(saved.ok, true);
        assert.equal(instance.getUnifiedSettings().readerSettings.combatExpansion.enabled, false);
    } finally {
        await instance.shutdown();
    }
});
