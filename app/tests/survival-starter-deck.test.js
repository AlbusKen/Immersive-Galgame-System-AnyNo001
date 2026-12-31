import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    buildSurvivalStarterCombatRecords,
    describeOccupationStarterPreview,
    resolveSurvivalStarterSpec,
} from '../src/survival/survival-starter-deck.js';
import { STARTER_OCCUPATION_IDS, getOccupationProfileTemplate } from '../src/survival/protagonist-profile.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { toLogicalChatList } from '../src/survival/logical-message-view.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnJournalTables } from '../src/survival/turn-journal-tables.js';
import { createSurvivalChatStore } from '../src/survival/survival-chat-store.js';
import { createStatsRuntime } from '../src/core/stats-runtime.js';
import { parseHeroSkillReply } from '../src/scene/stats/stat-sheets.js';
import { createMemoryStorage } from '../src/storage/preset-store.js';
import { createRecordPanelController } from '../src/visual/igs-ui/record-panel.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { computeEffectiveState, createCombatLedger, normalizeSnapshot } from '../src/combat/ledger.js';
import { buildSurvivalCombatSetup, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { combatBattleOn } from '../src/visual/igs-ui/combat-settings.js';
import { createCombatDeckPanelController } from '../src/visual/igs-ui/combat-deck-panel.js';
import { fixedClassPool } from '../src/combat/fixed-cards/index.js';
import { getCombatTerminologyTheme, localizeCombatCardName, localizeCombatText, setCombatTerminologyTheme } from '../src/visual/igs-ui/combat-terminology.js';
import { describeEffects, describeEffectParts, describeKeywordParts, describeTrigger } from '../src/visual/igs-ui/combat-card-art.js';
import { rewardHandView } from '../src/visual/igs-ui/combat-panel-model.js';
import { resourceBarHtml } from '../src/visual/igs-ui/combat-resource-bar.js';
import { markTip, statusTipText } from '../src/visual/igs-ui/combat-status-tips.js';

test('八职业初始牌和固定牌：废土展示不改 ID、不重名，默认经典文案不变', t => {
    const cold = fixedClassPool('mage').find(card => card.name === '寒击');
    assert.equal(getCombatTerminologyTheme(), 'classic');
    assert.match(describeEffects(cold.effects), /凝结 1 颗霜珠/);
    assert.equal(rewardHandView(cold).name, '寒击');
    t.after(() => setCombatTerminologyTheme('classic'));
    setCombatTerminologyTheme('wasteland');
    const fantasy = /霜珠|雷珠|蚀珠|源珠|晶珠|法珠|圣辉|契灵|雷蕴|辉源|神临|乐势|随从|仆从|骷髅|女妖|死灵|诸神|召唤|心境|灾厄|魂牌|锻刃|寒击|噬影/;
    for (const occupation of STARTER_OCCUPATION_IDS) {
        const preview = describeOccupationStarterPreview(occupation);
        const cards = [...preview.cards, ...fixedClassPool(preview.archetype)];
        assert.equal(new Set(cards.map(card => localizeCombatCardName(card))).size, cards.length, occupation);
        for (const card of cards) {
            const view = rewardHandView(card);
            assert.equal(view.id, card.id);
            assert.equal(localizeCombatCardName(view.name), view.name);
            assert.doesNotMatch([view.name, view.text, view.extra, view.fxText, view.keywords, ...view.keywordNames].join(' '), fantasy);
            for (const face of [card, card.upgraded].filter(Boolean)) {
                const parts = describeEffectParts(face.effects);
                assert.equal(parts.map(p => p.text).join(''), describeEffects(face.effects), card.name);
                assert.doesNotMatch(JSON.stringify([...parts, ...describeKeywordParts(face)]), fantasy, card.name);
            }
        }
    }
    assert.equal(localizeCombatText('奇迹工程'), '奇迹工程');
    assert.equal(localizeCombatText('生成 1 张「奇迹」'), '生成 1 张「备用电池」');
    assert.equal(describeTrigger('orb-channel', null, { orb: 'frost' }), '每次充入冷却电容后');
    assert.match(markTip('res:stance:neutral'), /常规：没有态势效果/);
    assert.match(statusTipText({ key:'arc-core', label:'雷蕴', stacks:2 }), /电弧蓄能 2 层：电弧电容伤害/);
    const bar = resourceBarHtml({ orbs:{ list:[{ kind:'frost' }], slots:3 }, focus:1, stance:'neutral', momentum:2,
        radiance:1, forge:2, minion:{ hp:5, maxHp:10 } });
    assert.doesNotMatch(bar, fantasy);
    assert.match(bar, /冷却电容，调谐 1/);
    assert.match(bar, /态势 常规，讯号 2/);
    assert.equal(localizeCombatCardName(cold, 'classic'), '寒击');
    assert.match(describeEffects(cold.effects, 'classic'), /凝结 1 颗霜珠/);
});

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

const heroReply = '{"烹饪":"未学","家务":"未学","学习":"未学","运动":"精通","艺术":"未学","话术":"未学","照顾":"未学","应变":"熟练","侦查":"熟练","聆听":"入门","察言观色":"未学","医术":"入门"}';

async function startHeroStats(t, request) {
    const api = createStartTurnApi();
    const logicalSource = createLogicalChatSource(() => api);
    const snap = await logicalSource.read();
    const storage = createMemoryStorage();
    const ctx = {
        name1: '林野', chat: toLogicalChatList(snap).chat, chatMetadata: {},
        getCurrentChatId: () => snap.sessionId,
        eventTypes: { GENERATION_STARTED: 'gs', GENERATION_ENDED: 'ge', CHAT_CHANGED: 'cc' },
        eventSource: { on() {}, removeListener() {} },
    };
    const store = createSurvivalChatStore({
        logicalSource, draftsStore: createDraftsStore({ indexedDB: null }), storage,
        chatId: ctx.getCurrentChatId, userName: () => ctx.name1, chat: () => ctx.chat,
    });
    // 生存版未手动开启数值时由默认战斗开关接管；未保存 promptsVersion 的设置沿用 CoC 日常档。
    const settings = { enabled: false, bars: { stress: false, money: false } };
    const rt = createStatsRuntime({
        getContext: () => ctx, readSettings: () => settings, combatEnabled: () => true,
        generationIdentity: store.get, statsTables: () => store.get().statsAccess,
        attributeAccess: () => store.get().attributeAccess, currencyEditStorage: storage,
        getBackgroundRequest: () => request,
    });
    t.after(() => { rt.destroy(); store.dispose(); });
    rt.sync();
    await rt.whenSaved();
    return { ctx, rt, store };
}

function openHeroCard(t, { ctx, rt }, assign) {
    const dom = new JSDOM('<div id="overlay"></div>');
    const doc = dom.window.document;
    let assignment;
    const panel = createRecordPanelController(doc, {
        SillyTavern: { getContext: () => ctx },
        AutoCardUpdaterAPI: { exportTableAsJson: () => ({
            sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '姓名', '外貌']] },
        }) },
    }, null, {
        statsProtagonistLookup: () => rt.protagonistLookup(),
        statsAssignHero: () => (assignment = assign()),
    });
    t.after(() => { panel.close(); dom.window.close(); });
    panel.open(doc.querySelector('#overlay'), {}, 'relationships');
    return {
        text: () => doc.querySelector('.igs-record-relationship-detail').textContent,
        generate: async () => {
            doc.querySelector('[data-record-act="stats-hero-skills"]').click();
            const result = await assignment;
            await new Promise(resolve => setImmediate(resolve));
            return result;
        },
    };
}

test('生存版：零层建档后，副 API 的五项擅长写入数值日志并回显到主角卡', async t => {
    const { ctx, rt, store } = await startHeroStats(t, async () => heroReply);
    const card = openHeroCard(t, { ctx, rt }, () => rt.heroOp('assign', '', { overwrite: false }));
    const result = await card.generate();
    const rows = store.get().statsAccess.read().stats;
    const base = rows.filter(row => row.payload?.key?.startsWith('base:'));
    assert.equal(base.length, 5);
    assert.ok(base.every(row => row.pending));
    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.assigned, ['运动 精通', '应变 熟练', '侦查 熟练', '聆听 入门', '医术 入门']);
    const levels = rt.getCatalog().protagonistBase;
    assert.equal(Object.keys(levels).length, 5);
    const strong = rt.protagonistLookup()('林野').sheet.strong;
    assert.deepEqual([...strong].sort(), Object.entries(levels).map(([skill, value]) => `${skill} ${value}`).sort());
    assert.ok(card.text().includes(strong.join('、')));
    assert.equal(await rt.autoAssignHeroSkills(), undefined, '已分配者不再启动生成任务');
});

test('生存版：手动设置即使尚未达到入门也不被建档自动分配覆盖', async t => {
    let calls = 0;
    const { rt } = await startHeroStats(t, async () => { calls++; return heroReply; });
    assert.equal(rt.heroOp('set', '运动', { value: 10 }).ok, true);
    await rt.whenSaved();
    assert.equal(rt.getCatalog().heroSkillsManual, true);
    assert.equal(rt.archive().needsPick, true);
    await rt.autoAssignHeroSkills();
    assert.equal(calls, 0);
    assert.equal(rt.getCatalog().protagonistEdit.运动.value, 10);
});

test('生存版：建档自动分配成功后可直接读取，未配置模型时不生成', async t => {
    const noModel = await startHeroStats(t, null);
    assert.equal(await noModel.rt.autoAssignHeroSkills(), undefined);
    assert.equal(noModel.rt.getCatalog().heroAssigned, false);
    const { rt } = await startHeroStats(t, async () => heroReply);
    const result = await rt.autoAssignHeroSkills();
    assert.equal(result.ok, true, result.reason);
    assert.equal(rt.protagonistLookup()('林野').sheet.strong.length, 5);
});

test('主角卡：解析失败同时报告丢弃键和可重试原因，跳过、待确认与重试成功各自回显', async t => {
    const warn = t.mock.method(console, 'warn', () => {});
    let reply = '{"无此技能":"精通","运动":"精通９０","医术":"未学"}';
    const env = await startHeroStats(t, async () => reply);
    const results = [null, { ok: true, skipped: 'manual-protected' }, { ok: false, reason: 'needs-confirm' }];
    const card = openHeroCard(t, env, () => results.shift() || env.rt.heroOp('assign'));
    await card.generate();
    assert.match(card.text(), /擅长生成失败（stats-hero-skills-empty），可重试/);
    const { discarded } = env.rt.getDiagnostics().find(item => item.code === 'stats-hero-skills-empty');
    assert.deepEqual(discarded.outside, ['无此技能']);
    assert.deepEqual(discarded.numeric, ['运动']);
    assert.deepEqual(discarded.unlearned, ['医术']);
    assert.ok(warn.mock.calls.some(call => call.arguments[2]?.discarded === discarded));
    await card.generate();
    assert.match(card.text(), /已跳过，保留手动设置/);
    await card.generate();
    assert.match(card.text(), /需在数值设置中确认覆盖/);
    reply = heroReply;
    await card.generate();
    assert.match(card.text(), /擅长运动/);
    assert.doesNotMatch(card.text(), /生成失败|已跳过|确认覆盖/);
});

test('主角擅长：入门名额已满后，降到未学的原键可追溯', () => {
    const skills = ['烹饪', '家务', '学习', '运动', '艺术', '话术', '照顾', '应变', '侦查'];
    const result = parseHeroSkillReply(JSON.stringify(Object.fromEntries(skills.map(skill => [skill, '入门']))), { skills });
    assert.equal(result.ok, true);
    assert.equal(result.demoted, 1);
    assert.deepEqual(result.discarded.demoted, ['侦查']);
});

test('生存版：零层仍拒绝同 ID 不同技能值的草稿，不把真实冲突当作 pending 标记', async t => {
    const { rt, store } = await startHeroStats(t, async () => heroReply);
    const access = store.get().statsAccess;
    const append = access.append;
    access.append = (records, options) => append(records.map(record => record.payload.key === 'base:运动'
        ? { ...record, payload: { ...record.payload, value: 1 } } : record), options);
    const result = await rt.heroOp('assign');
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'stats-generation-record-conflict');
    assert.deepEqual(rt.protagonistLookup()('林野').sheet.strong, []);
});

test('survival-starter-deck: all 8 occupations + custom occupation produce valid 20-card starter deck, class & attributes', () => {
    const expected = {
        退役工兵: ['guardian', '坚守'], 战地医护: ['priest', '辉源'], 荒原斥候: ['ranger', '追猎'], 拾荒木工: ['warrior', '战意'],
        暗巷猎手: ['assassin', '先觉'], 磁暴电工: ['mage', '雷蕴'], 机犬驯手: ['summoner', '契灵'], 短波联络员: ['bard', '灵感'],
    };
    assert.deepEqual(STARTER_OCCUPATION_IDS, Object.keys(expected));
    for (const occ of [...STARTER_OCCUPATION_IDS, '流浪机械师']) {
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
        const [archetype, passive] = expected[occ] || expected.拾荒木工;
        const cls = res.profiles[0].definition;
        assert.equal(cls.archetype, archetype);
        assert.equal(cls.classPassive.name, passive);
        assert.deepEqual(res.attributes[0].payload.scores, getOccupationProfileTemplate(occ).abilities);
        assert.ok(res.profiles[1].definition.heroSkill.effects.length);
        assert.ok(res.profiles[1].definition.personalPassive.effects.length);
        assert.equal(res.profiles[1].kind, 'deck-character');
        assert.equal(res.profiles[1].definition.starterDeck.length, 20);
        assert.equal(res.profiles[1].definition.personalPool.length, 8);
        assert.ok(res.profiles[1].definition.aliases.includes('User'));
        assert.ok(res.profiles[1].definition.aliases.includes('主角'));

        const preview = describeOccupationStarterPreview(occ);
        assert.equal(preview.hp, res.profiles[1].definition.base.hp);
        assert.equal(preview.deckSize, 20);
        assert.equal(preview.cards.length, 8);
        assert.ok(preview.heroSkillName.length > 0);
        assert.equal(preview.classPassiveName, passive);
        assert.ok(preview.cards.every(c => c.effects.length));
    }
    for (const [roleTitle, archetype] of [['老城刺客', 'assassin'], ['磁暴技师', 'mage'], ['机犬教官', 'summoner'], ['短波哨兵', 'bard'], ['荒野猎人', 'ranger']]) {
        assert.equal(resolveSurvivalStarterSpec({ roleTitle }).archetype, archetype);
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
    assert.deepEqual(hero.attributes.scores, { str: 14, dex: 11, con: 14, int: 12, wis: 11, cha: 10 });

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
