// 生存版 1A + 2A + 3A + 4 战利品/积分经济/主角随身背包/兵工厂战经桥接闭环回归测试
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    ASCEND_TIERS,
    BATTLE_POINTS_RANGE,
    CARD_DRAW_COST,
    PURGE_BASE_COST,
    PURGE_MAX_COST,
    PURGE_STEP_COST,
    REBUILD_COST,
    REROLL_COST,
    RESPEC_COST,
    SURVIVAL_POINTS_ECONOMY,
    TRAIT_DRAW_COST,
    purgeCostFor,
} from '../src/combat/points.js';
import { applyAction, createBattle, seedFor } from '../src/combat/engine.js';
import { chooseCard, emptyPick, flipCard, flipOrder, flipView, hasCardChoices, lootOf, pickCardChoice } from '../src/combat/flip.js';
import { createCombatLedger } from '../src/combat/ledger.js';
import { fixedCard, fixedCardGroup } from '../src/combat/fixed-cards/index.js';
import { cardArchetypeOf } from '../src/combat/card-origin.js';
import { solveCardTemplate, templateAllowedFor } from '../src/combat/card-templates.js';
import { upgradedCardFace } from '../src/combat/card-upgrade.js';
import { normalizeCard } from '../src/combat/schema.js';
import { forbiddenCombos } from '../src/combat/combos.js';
import { describeEffects } from '../src/visual/igs-ui/combat-card-art.js';
import { SURVIVAL_OCCUPATION_STARTERS } from '../src/survival/survival-starter-deck.js';
import { localizeCombatCardName } from '../src/visual/igs-ui/combat-terminology.js';
import {
    buildSurvivalTemplateCard,
    hydrateOfferWithLlmCards,
    buildSurvivalCombatLedgerEntries,
    buildSurvivalFlipContext,
    buildSurvivalHeroInventoryView,
    cardDismantlePointsFor,
    computeSurvivalBattlePoints,
    computeSurvivalVictorySpoils,
} from '../src/survival/survival-combat-rewards.js';
import {
    buildCombatBridgePayload,
    consumeCampCombatPrep,
    mergeUnifiedTacticalBag,
    normalizeTacticalItemId,
} from '../src/survival/camp-arsenal.js';
import {
    buildSurvivalCombatSetup,
    createSurvivalCombatSession,
} from '../src/survival/survival-combat-session.js';
import {
    applySettlementTradeOp,
    computeKeepsakeScripPrice,
    createInitialDiplomacyState,
} from '../src/survival/faction-diplomacy-engine.js';
import { createTurnJournalTables } from '../src/survival/turn-journal-tables.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { COMBAT_CUTIN_MS } from '../src/visual/igs-ui/combat-cutin.js';
import { renderCombatPanelHtml } from '../src/visual/igs-ui/combat-panel-render.js';
import { renderCombatDeckPanelHtml } from '../src/visual/igs-ui/combat-deck-panel-render.js';
import { createRecordPanelController } from '../src/visual/igs-ui/record-panel.js';
import { CAMP_RESOURCE_LABELS, createCampPanel } from '../src/visual/survival/camp-panel.js';
import { createSurvivalIgsHud } from '../src/visual/survival/survival-igs-hud.js';
import { createSurvivalCombatHost, SURVIVAL_COMBAT_HOST_STYLE_ID } from '../src/visual/survival/survival-combat-host.js';
import { getBagItemArtUrl } from '../src/visual/survival/camp-panel-icons.js';
import {
    bootstrapSurvivalIGS,
    filterSurvivalStatusHudMetrics,
    SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES,
} from '../src/core/bootstrap-survival.js';
import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import {
    ORIGINAL_READER_TOOLBAR_BUTTONS as SURVIVAL_TOOLBAR_BUTTONS,
    getOriginalReaderStyleText as getSurvivalReaderStyleText,
} from '../src/survival/original-reader-source-survival.js';

function buildSeededSource(turns) {
    const snap = {
        ok: true,
        state: 'ready',
        sessionId: 'overhaul-session',
        branchId: 'main',
        headTurnId: turns[turns.length - 1]?.turnId || 'root',
        revision: turns.length,
        turns,
    };
    return {
        getCached: () => snap,
        read: async () => snap,
        subscribe: () => () => {},
    };
}

function makeStartTurn(ops = [], occupation = '退役工兵') {
    return {
        turnId: 'turn-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-overhaul-1',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed: 'overhaul-seed-1',
                    protagonist: { name: '林野', occupation },
                },
                ...ops,
            ],
        }).block}`,
        body: '开局正文',
    };
}

async function createZeroLayerHeroEnv(extraOps = [], { pricing = SURVIVAL_POINTS_ECONOMY.pricing, occupation } = {}) {
    const turn = makeStartTurn(extraOps, occupation);
    const tables = createTurnJournalTables(buildSeededSource([turn]), null, { userName: () => '林野' });
    const floors = [
        { mes: '', swipe_id: 0, turnId: 'root', isLogical: true },
        { mes: turn.body, swipe_id: 0, turnId: 'turn-1', ordinal: 1, isLogical: true },
    ];
    const ledger = createCombatLedger({
        tables: tables.subset(['profile', 'ledger', 'attribute']),
        chat: () => floors,
        userName: () => '林野',
        zeroLayer: true,
        inventory: null,
        pricing,
    });
    const state = await ledger.effectiveState({ raw: true });
    assert.equal(state.ok, true);
    const heroView = [...state.characters.values()][0];
    assert.ok(heroView);
    return { ledger, state, heroView, turn, floors };
}

const fantasy = /霜珠|法珠|圣辉|骷髅|魔法|法术|亡灵|死灵|圣光|召唤师/;

test('八职业零层翻牌：首轮与重抽约 1/3 模板卡，剩余固定卡，均为本职废土卡', async () => {
    for (const { id: occupation, archetype } of Object.values(SURVIVAL_OCCUPATION_STARTERS)) {
        const { heroView } = await createZeroLayerHeroEnv([], { occupation });
        assert.equal(heroView.classProfile.archetype, archetype);
        let random = 0, total = 0;
        for (let i = 0; i < 128; i++) {
            const { offer } = buildSurvivalFlipContext({ heroView, combatId: `test${i}` });
            for (const group of [offer.slots, offer.reserve]) {
                const cards = group.filter(slot => slot.kind === 'card');
                assert.ok(cards.length);
                for (const { card, choices, name, templateKey, templateRandom } of cards) {
                    total++;
                    assert.equal(cardArchetypeOf(card), archetype);
                    if (templateRandom) {
                        random++;
                        assert.ok(templateAllowedFor(templateKey, archetype));
                        assert.ok(normalizeCard(card).ok);
                        assert.ok(card.id.startsWith(`surv_tpl_${archetype}_`));
                    } else {
                        assert.equal(fixedCardGroup(card.id), archetype);
                        assert.equal(name, localizeCombatCardName(fixedCard(card.id), 'wasteland'));
                    }
                    assert.doesNotMatch(name, fantasy);
                    assert.equal(card.name, name);
                    assert.equal(choices[0].name, name);
                }
            }
        }
        assert.ok(Math.abs(random / total - 1 / 3) < 0.07);
    }
});

test('稀有至神话按种子缝合一条副效果，升级两面预算合法，不接受跨职业键', () => {
    for (const { archetype } of Object.values(SURVIVAL_OCCUPATION_STARTERS)) {
        const foreign = archetype === 'mage' ? 'bone-call' : 'zap';
        assert.equal(buildSurvivalTemplateCard({ archetype, templateKey: foreign }), null);
        for (const rarity of ['rare', 'epic', 'mythic']) for (const cost of [0, 1, 2, 3]) {
            const options = { archetype, seed: 'spill', rarity, cost, templateKey: 'strike', name: '骷髅魔法' };
            const card = buildSurvivalTemplateCard(options);
            assert.deepEqual(card, buildSurvivalTemplateCard(options));
            assert.equal(card.effects.length, solveCardTemplate('strike', cost, rarity).effects.length + 1);
            assert.ok(normalizeCard(card).ok);
            const upgraded = upgradedCardFace(card);
            assert.deepEqual(upgraded.effects.at(-1), card.effects.at(-1));
            assert.ok(upgraded.effects[0].amount > card.effects[0].amount);
            for (const face of [card, upgraded]) {
                assert.deepEqual(forbiddenCombos(face), []);
                assert.doesNotMatch(face.name + describeEffects(face.effects, 'wasteland'), fantasy);
            }
        }
    }
});

test('副模型仅改随机牌：主备同批、合法换模、非法仅换名、超时和取消静默回退', async () => {
    const archetype = 'mage';
    const { heroView } = await createZeroLayerHeroEnv([], { occupation: '磁暴电工' });
    const ctx = Array.from({ length: 24 }, (_, i) => buildSurvivalFlipContext({ heroView, combatId: `electric_${i}`, tier: 'boss' }))
        .find(({ offer }) => [offer.slots, offer.reserve].every(group => group.some(s => s.templateRandom)));
    const { offer } = ctx;
    const snapshot = structuredClone(offer);
    const main = offer.slots.find(s => s.templateRandom);
    const backup = offer.reserve.find(s => s.templateRandom);
    const template = main.templateKey === 'strike' ? 'guard' : 'strike';
    let requests = 0;
    const llm = { request: async prompt => {
        requests++;
        const data = JSON.parse(prompt.user);
        assert.equal(data.occupation, '磁暴电工');
        assert.ok(data.cards.every(c => c.templates.every(k => templateAllowedFor(k, archetype))));
        return JSON.stringify({ cards: [
            { key: `main:${main.index}`, name: '断轨突袭', origin: '从霜珠巷找回', template, cost: 99 },
            { key: `reserve:${backup.index}`, name: '废站守则', origin: '骷髅魔法', template: 'bone-call' },
        ] });
    } };
    const clean = { slots: offer.slots.filter(s => !s.templateRandom) };
    assert.equal(await hydrateOfferWithLlmCards(clean, { archetype, llm }), clean);
    const named = await hydrateOfferWithLlmCards(offer, { archetype, llm });
    assert.equal(requests, 1);
    assert.deepEqual(offer, snapshot);
    const updated = named.slots[main.index];
    assert.equal(updated.templateKey, template);
    assert.equal(updated.name, '断轨突袭');
    assert.equal(updated.card.id, main.card.id);
    assert.equal(updated.card.cost, main.card.cost);
    assert.equal(updated.choices[0], updated.card);
    assert.equal(updated.origin, '从冷却电容巷找回');
    assert.ok(normalizeCard(updated.card).ok);
    const kept = named.reserve[backup.index];
    assert.deepEqual(kept.card, { ...backup.card, name: '废站守则' });
    assert.doesNotMatch(kept.origin, fantasy);
    const entries = buildSurvivalCombatLedgerEntries({ flipContext: { ...ctx, offer: named }, loot: { set: 'main', slot: updated, pick: 0 } });
    assert.doesNotMatch(JSON.stringify(entries), /templateRandom|templateKey/);
    assert.deepEqual(entries.find(e => e.type === 'loot').payload.slot.card, updated.card);
    for (const request of [async () => 'broken', async () => { throw Error(); }, () => new Promise(() => {})]) {
        assert.equal(await hydrateOfferWithLlmCards(offer, { archetype, llm: { request }, timeoutMs: 10 }), offer);
    }
    const controller = new AbortController();
    const pending = hydrateOfferWithLlmCards(offer, { archetype, llm: { request: () => new Promise(() => {}) }, signal: controller.signal });
    controller.abort();
    assert.equal(await pending, offer);
});

test('1A: single-layer card slot has exactly 1 card, dismantle credits points without adding card, and victory grants spoils', async () => {
    const { heroView } = await createZeroLayerHeroEnv();

    const ctx = buildSurvivalFlipContext({
        combatId: 'cbt_1a_single',
        tier: 'elite',
        enemyTiers: ['elite'],
        encounterTitle: '铁锈公路遭遇战',
        heroView,
        hpLost: 0,
        turns: 2,
        seedKey: 'seed-1a-single',
    });
    assert.ok(ctx);

    const cardSlots = (ctx.offer.slots || []).filter((s) => s.kind === 'card');
    assert.ok(cardSlots.length >= 1, 'guaranteed at least 1 card slot');
    for (const slot of cardSlots) {
        assert.equal(slot.choices.length, 1, '1A must never expand to 3-card choice row');
        assert.equal(slot.choices[0].id, slot.card.id);
        assert.equal(slot.dismantlePoints, cardDismantlePointsFor(slot.rarity));
        assert.ok(slot.dismantlePoints > 0);
    }

    // 校验渲染层：生存版单卡显示「收进卡组」与「分解 +X 积分」及顶部收益摘要，不渲染第二排 3 选 1
    const cardSlot = cardSlots[0];
    const displayPos = flipOrder(ctx.offer, 'main').indexOf(cardSlot.index);
    const flipped = flipCard(ctx.offer, emptyPick(), displayPos);
    const pick = (flipped.ok ? flipped : chooseCard(ctx.offer, emptyPick(), displayPos)).pick;
    const fView = {
        ...flipView(ctx.offer, pick, { points: ctx.points, payer: true, rerollCost: ctx.rerollCost }),
        survivalSummary: ctx.victorySummary,
    };
    const html = renderCombatPanelHtml({
        status: 'ended',
        encounter: '铁锈公路遭遇战',
        battle: { allies: [], enemies: [], hand: [], track: [], order: [], items: [] },
        end: { outcome: 'victory', label: '胜利', turn: 2, allies: [{ name: '林野', injury: '无伤' }] },
        flip: fView,
    });
    assert.match(html, /收进卡组/);
    assert.match(html, new RegExp(`分解 \\+${cardSlot.dismantlePoints} 积分`));
    assert.doesNotMatch(html, /igs-combat-loot-choices/);
    assert.match(html, /data-survival-victory-summary="1"/);
    assert.match(html, /无伤完胜/);
    assert.match(html, /速胜突击/);
    assert.match(html, /废土缴获/);

    // 校验原版非生存单卡（无 dismantlePoints 与 survivalSummary）仍保留「接受 / 放弃」
    const vanillaOffer = JSON.parse(JSON.stringify(ctx.offer));
    for (const s of vanillaOffer.slots) delete s.dismantlePoints;
    const vanillaHtml = renderCombatPanelHtml({
        status: 'ended',
        encounter: '普通战斗',
        battle: { allies: [], enemies: [], hand: [], track: [], order: [], items: [] },
        end: { outcome: 'victory', label: '胜利', turn: 2, allies: [{ name: '林野', injury: '无伤' }] },
        flip: flipView(vanillaOffer, pick, { points: 50, payer: true }),
    });
    assert.match(vanillaHtml, />接受</);
    assert.match(vanillaHtml, />放弃</);
    assert.doesNotMatch(vanillaHtml, /data-survival-victory-summary="1"/);

    // 选择分解（skip）：不加卡组，且战后账本积分增加 winPoints + dismantlePoints
    const skipped = pickCardChoice(ctx.offer, pick, 'skip');
    assert.equal(skipped.ok, true);
    const resolvedLoot = lootOf(ctx.offer, skipped.pick);
    const entries = buildSurvivalCombatLedgerEntries({
        flipContext: ctx,
        loot: resolvedLoot,
        turnId: 'turn-1',
        now: 1700000100000,
    });
    const replayed = await createZeroLayerHeroEnv([{
        v: 1,
        op: 'combat-panel',
        kind: 'table-append',
        table: 'ledger',
        entries,
    }]);
    assert.equal(replayed.state.diagnostics.length, 0, `unexpected diagnostics: ${JSON.stringify(replayed.state.diagnostics)}`);
    assert.equal(replayed.heroView.deck.length, heroView.deck.length, 'dismantled card must not enter deck');
    assert.equal(
        replayed.heroView.points,
        (heroView.points || 0) + ctx.winPoints + cardSlot.dismantlePoints,
        'dismantlePoints must be credited to hero points',
    );

    // 校验胜利废土基础物资 op 校验与 replayJournal 落账
    const spoils = computeSurvivalVictorySpoils({ tier: 'elite', combatId: 'cbt_1a_single' });
    assert.ok(spoils.resources.scrap >= 3);
    assert.ok(spoils.resources.medicine >= 1);
    assert.ok(spoils.resources.component >= 1);
    const reportOp = {
        v: 1,
        op: 'combat-report',
        combatId: 'cbt_1a_single',
        reportId: 'r_1a_single',
        outcome: 'victory',
        used: [],
        wounds: [],
        growth: [],
        spoils: spoils.resources,
    };
    assert.equal(validateOp(reportOp).ok, true);
    const cfgRes = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(cfgRes.ok, true);
    const config = cfgRes.value;
    const baseState = replayJournal([makeStartTurn()], config);
    const afterState = replayJournal([makeStartTurn([reportOp])], config);
    assert.equal(
        afterState.camp.resources.scrap,
        (baseState.camp.resources.scrap || 0) + spoils.resources.scrap,
    );
});

test('生存宿主：开战过场中自动胜利，结算后不再挂载开战演出', async (t) => {
    const { heroView } = await createZeroLayerHeroEnv();
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    const host = createSurvivalCombatHost({ global: window });
    t.after(() => { host.destroy(); window.close(); });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { controller, session } = await host.open({
        combatId: 'cbt_1a_single', playerName: '林野', enemyThreat: 1, heroLedgerView: heroView, autoStart: true,
    });
    const panel = window.document.querySelector('#igs-survival-combat-host #igs-combat-panel');
    assert.ok(panel.querySelector('.igs-combat-opening'));
    assert.equal(session.autoPlay().ok, true);
    controller.refresh();
    assert.ok(panel.querySelector('.igs-combat-result[data-outcome="victory"]'));
    assert.equal(panel.querySelector('.igs-combat-opening'), null);
    t.mock.timers.tick(COMBAT_CUTIN_MS.opening + 50);
    assert.equal(panel.querySelector('.igs-fx-battle-vignette, .igs-fx-battle-encounter, .igs-fx-battle-plate, .igs-combat-opening'), null);
});

test('生存宿主：战斗中只隐藏常驻暗角，保留受击红闪，结算时清理已挂载的演出', async (t) => {
    const { heroView } = await createZeroLayerHeroEnv();
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    const host = createSurvivalCombatHost({ global: window });
    t.after(() => { host.destroy(); window.close(); });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { controller, session } = await host.open({
        combatId: 'cbt_1a_single', playerName: '林野', enemyThreat: 1, heroLedgerView: heroView, autoStart: true,
    });
    t.mock.timers.tick(COMBAT_CUTIN_MS.opening + 50);
    const panel = window.document.querySelector('#igs-survival-combat-host #igs-combat-panel');
    const vignette = panel.querySelector('.igs-fx-battle-vignette');
    assert.ok(vignette);
    const rules = [...window.document.getElementById(SURVIVAL_COMBAT_HOST_STYLE_ID).sheet.cssRules];
    const hidden = rules.filter(rule => rule.style?.display === 'none').map(rule => rule.selectorText);
    assert.ok(hidden.includes('#igs-survival-combat-host #igs-combat-panel .igs-fx-battle-vignette'));
    assert.doesNotMatch(hidden.join(' '), /igs-fx-battle-hurt|data-igs-combat-vignette|igs-fx-battle-result/);
    assert.equal(window.getComputedStyle(vignette).display, 'none');
    assert.equal(session.autoPlay().ok, true);
    controller.refresh();
    assert.equal(panel.querySelector('.igs-fx-battle-vignette, .igs-fx-battle-encounter, .igs-fx-battle-plate'), null);
});

test('生存胜利选定战利品后隐藏重抽，拒绝过期点击，确认时只结算原选项', async t => {
    const { heroView } = await createZeroLayerHeroEnv();
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    const entries = [];
    const host = createSurvivalCombatHost({ global: window,
        combatLedger: { append(batch) { entries.push(...batch); return { ok: true }; } } });
    t.after(() => { host.destroy(); window.close(); });
    const { controller, session } = await host.open({
        combatId: 'cbt_1a_single', playerName: '林野', enemyThreat: 1,
        heroLedgerView: { ...heroView, points: 100 }, autoStart: true,
    });
    assert.ok(session.autoPlay().ok);
    await session.loadFlip();
    controller.refresh();
    const button = () => window.document.querySelector('[data-combat-act="reroll"]');
    const canReroll = Boolean(button() && !button().disabled);
    assert.ok((await session.flip(0)).ok);
    controller.refresh();
    const selected = session.state().flip;
    assert.ok(selected.cards[0].chosen);
    assert.deepEqual(await session.reroll(), { ok: false, reason: 'combat-flip-locked' });
    assert.equal(session.state().flip, selected);
    assert.equal(entries.length, 0);
    assert.equal(canReroll, true);
    assert.equal(button(), null);
    if (selected.needCard) assert.ok((await session.pickCard(0)).ok);
    assert.ok((await session.finish()).ok);
    assert.deepEqual(entries.filter(e => e.type === 'loot').map(e => [e.payload.set, e.payload.cost]), [['main', 0]]);
});

test('生存宿主结算：翻开后只有一层牌面，原奖励按钮、效果与丝线样式在宿主内生效', async (t) => {
    const { heroView } = await createZeroLayerHeroEnv();
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    const host = createSurvivalCombatHost({ global: window });
    t.after(() => { host.destroy(); window.close(); });
    const { controller, session } = await host.open({
        combatId: 'cbt_1a_single', playerName: '林野', enemyThreat: 1, heroLedgerView: heroView, autoStart: true,
    });
    assert.equal(session.autoPlay().ok, true);
    controller.refresh();
    const panel = window.document.querySelector('#igs-survival-combat-host #igs-combat-panel');
    assert.ok(panel.querySelector('.igs-combat-result[data-outcome="victory"]'));
    await session.loadFlip();
    controller.refresh();
    assert.equal(window.getComputedStyle(panel.querySelector('.igs-combat-loot-tools')).justifyContent, 'flex-end');
    assert.equal((await session.flip(0)).ok, true);
    controller.refresh();
    await new Promise(resolve => setImmediate(resolve));
    const cards = panel.querySelectorAll('.igs-combat-loot-row .igs-combat-loot-card');
    assert.equal(cards.length, session.state().flip.cards.length);
    assert.equal(panel.querySelectorAll('.igs-combat-loot-row').length, 1);
    assert.ok(panel.querySelector('.igs-combat-loot-card .igs-combat-loot-effect')?.textContent);
    assert.match(panel.querySelector('[data-combat-act="finish"]').textContent, /确认返回|收入背包/);
    const css = window.document.getElementById(SURVIVAL_COMBAT_HOST_STYLE_ID).sheet.cssRules;
    const thread = [...css].find(rule => rule.selectorText?.includes('.igs-combat-loot-card::before'));
    assert.equal(thread.style.height, '1px');
    assert.equal(thread.style.color, 'var(--rar)');
    assert.match(thread.style.backgroundImage, /linear-gradient/);
    const computed = selector => window.getComputedStyle(panel.querySelector(selector));
    assert.equal(computed('.igs-combat-result-team').justifyContent, 'flex-start');
    assert.equal(computed('.igs-combat-result-team').alignSelf, 'stretch');
    assert.match(computed('.igs-combat-loot-card').backgroundImage, /linear-gradient/);
    assert.equal(panel.querySelector('[data-combat-act="reroll"]'), null);
    for (const rule of css) {
        if (rule.selectorText) assert.ok(rule.selectorText.startsWith('#igs-survival-combat-host'), rule.selectorText);
    }
});

test('随身背包：六件战备按 ID 或名字显示 48px WebP，搜索和选取重绘后保持，无匹配不生成图片', async (t) => {
    const { window } = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const items = [
        ['ration', '行军食品'], ['bandage', '医用绷带'], ['antibiotic', '广谱抗生素'],
        ['flashbang', '震撼闪光弹'], ['stim', '军用止痛针'], ['unknown', '净水胶囊'], ['custom', '密封信封'],
    ].map(([itemId, name]) => ({ itemId, name, count: 2 }));
    const host = createIgsReaderHost({
        global: window, zeroLayerMode: true,
        getCombatHeroInventory: async () => ({ ok: true, zeroLayer: true, items }),
    });
    t.after(() => { host.destroy(); window.close(); });
    assert.ok((await host.openReader({ mode: 'pc', messageId: 1, skipTitle: true, raw: '清点物品。' })).ok);
    assert.ok(host.openRecord('inventory').ok);
    await new Promise(resolve => setImmediate(resolve));
    const panel = window.document.querySelector('#igs-overlay[data-survival-mode="1"] #igs-record-panel');
    assert.equal(window.getComputedStyle(panel).backgroundColor, 'rgb(11, 15, 20)');
    assert.equal(window.getComputedStyle(panel.querySelector('.igs-rp-font-select')).display, 'none');
    assert.equal(window.getComputedStyle(panel.querySelector('.igs-rp-search')).borderBottomWidth, '1px');
    assert.equal(window.getComputedStyle(panel.querySelector('.igs-record-slot-unsellable')).display, 'block');
    const images = () => [...panel.querySelectorAll('.igs-record-slots img')];
    assert.equal(images().length, 6);
    for (const key of ['ration', 'bandage', 'antibiotic', 'flashbang', 'stim', 'purifier']) {
        const image = images().find(img => img.src === getBagItemArtUrl(key));
        assert.ok(image?.src.endsWith(`/bag-${key}.webp`), key);
        assert.deepEqual([image.width, image.height], [48, 48]);
    }
    assert.equal(panel.querySelector('[data-record-id="hero-it:custom"] img'), null);
    const query = panel.querySelector('[data-record-input="query"]');
    query.value = '绷带';
    query.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(images().map(img => img.src), [getBagItemArtUrl('bandage')]);
    images()[0].closest('button').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(panel.querySelector('.igs-record-item-detail-icon img')?.src, getBagItemArtUrl('bandage'));
    assert.ok(panel.querySelector('[data-record-act="use"]'));
    assert.equal(window.getComputedStyle(panel.querySelector('.igs-record-item-actions')).alignItems, 'center');
});

test('2A: original points.js defaults untouched, survival points boosted & discounted, and keepsake dual-track anti-dupe works', async () => {
    // 1. 原版 IGS points.js 基准常量零改动
    assert.equal(REROLL_COST, 30);
    assert.equal(REBUILD_COST, 200);
    assert.equal(RESPEC_COST, 150);
    assert.equal(ASCEND_TIERS[2].cost, 300);
    assert.equal(ASCEND_TIERS[3].cost, 600);
    assert.equal(TRAIT_DRAW_COST, 100);
    assert.equal(CARD_DRAW_COST, 150);
    assert.equal(PURGE_BASE_COST, 75);
    assert.equal(PURGE_STEP_COST, 50);
    assert.equal(PURGE_MAX_COST, 500);
    assert.deepEqual(BATTLE_POINTS_RANGE.normal, [10, 15]);
    assert.deepEqual(BATTLE_POINTS_RANGE.elite, [16, 22]);
    assert.deepEqual(BATTLE_POINTS_RANGE.boss, [23, 30]);

    // 2. 生存版积分提档 + 战术加分明细 + 降价表
    const normalPts = computeSurvivalBattlePoints({ tier: 'normal', combatId: 'c_n1', hpLost: 5, turns: 5 });
    assert.ok(normalPts.base >= 28 && normalPts.base <= 38);
    assert.equal(normalPts.bonuses.length, 0);
    assert.equal(normalPts.total, normalPts.base);

    const bossPerfect = computeSurvivalBattlePoints({ tier: 'boss', combatId: 'c_b1', hpLost: 0, turns: 3 });
    assert.ok(bossPerfect.base >= 80 && bossPerfect.base <= 105);
    assert.equal(bossPerfect.bonuses.length, 3);
    assert.equal(
        bossPerfect.total,
        bossPerfect.base + Math.round(bossPerfect.base * 0.25) + Math.round(bossPerfect.base * 0.15) + Math.round(bossPerfect.base * 0.2),
    );
    assert.equal(purgeCostFor(0, 1, SURVIVAL_POINTS_ECONOMY.pricing), 40);
    assert.equal(purgeCostFor(1, 1, SURVIVAL_POINTS_ECONOMY.pricing), 70);
    assert.equal(purgeCostFor(10, 1, SURVIVAL_POINTS_ECONOMY.pricing), 220);

    // 3. 构筑面板展示价与注入 pricing 严格一致
    const fakeDeckView = (pricing) => renderCombatDeckPanelHtml({
        status: 'ready',
        page: 'deck',
        readonly: false,
        pricing,
        roster: [{ id: 'hero', kind: 'deck-character', kindLabel: '卡组', name: '林野', level: 5, into: 0, next: 100 }],
        selectedId: 'hero',
        classes: [],
        canRebuild: true,
        canRespec: true,
        canAscend: true,
        canDrawCard: true,
        detail: {
            id: 'hero',
            kind: 'deck-character',
            name: '林野',
            level: 5,
            expLevel: 5,
            classTier: 1,
            points: 500,
            canSell: true,
            owned: [],
            signature: [],
            freeDraws: [],
            freeUpgrades: [],
            check: { ok: true, size: 12, min: 10, errors: [] },
        },
    });
    const survDeckHtml = fakeDeckView(SURVIVAL_POINTS_ECONOMY.pricing);
    assert.match(survDeckHtml, /抽卡（消耗80积分）/);
    assert.match(survDeckHtml, /重新生成基础卡组（消耗100积分）/);
    assert.match(survDeckHtml, /转职（消耗80积分）/);
    assert.match(survDeckHtml, /职业升阶（需 Lv5 · 消耗150积分）/);

    const vanillaDeckHtml = fakeDeckView(null);
    assert.match(vanillaDeckHtml, /抽卡（消耗150积分）/);
    assert.match(vanillaDeckHtml, /重新生成基础卡组（消耗200积分）/);

    // 4. 统一命名：scrip -> 废土信用券
    assert.equal(CAMP_RESOURCE_LABELS.scrip, '废土信用券');

    // 5. 杂物双通道回收与防二次刷钱
    const { heroView } = await createZeroLayerHeroEnv();
    const ksEntry = {
        id: 'ks_entry_1',
        type: 'keepsake',
        character: heroView.id,
        anchor: { turnId: 'turn-1', tagHash: 'surv-combat', occurrence: 50 },
        payload: { itemId: 'ks_watch', name: '锈蚀铜怀表', origin: '战利品', rarity: 'rare' },
        createdAt: 1700000200000,
    };
    const withKs = await createZeroLayerHeroEnv([{
        v: 1,
        op: 'combat-panel',
        kind: 'table-append',
        table: 'ledger',
        entries: [ksEntry],
    }]);
    assert.equal(withKs.heroView.collection.length, 1);
    const lootId = withKs.heroView.collection[0].lootId;

    // 通道 B：卖给聚落行商换废土信用券（ledger 核销但不加 points；使用真实 SELL_TAG_HASH = 'sell'）
    const sellForScripEntry = {
        id: 'sell_scrip_1',
        type: 'sell',
        character: heroView.id,
        anchor: { turnId: 'turn-1', tagHash: 'sell', occurrence: 51 },
        payload: { lootId, payout: 'scrip' },
        createdAt: 1700000200100,
    };
    const afterScripSell = await createZeroLayerHeroEnv([{
        v: 1,
        op: 'combat-panel',
        kind: 'table-append',
        table: 'ledger',
        entries: [ksEntry, sellForScripEntry],
    }]);
    assert.equal(afterScripSell.state.diagnostics.length, 0);
    assert.equal(afterScripSell.heroView.collection.length, 0, 'keepsake must be removed from hero bag after scrip sale');
    assert.equal(afterScripSell.heroView.points, withKs.heroView.points, 'selling keepsake for scrip must NOT grant combat points');

    // 再试图在背包分解同一件杂物换 points -> 必须拒收（combat-keepsake-missing）
    const dupeSellPoints = {
        id: 'sell_pts_dupe',
        type: 'sell',
        character: heroView.id,
        anchor: { turnId: 'turn-1', tagHash: 'sell', occurrence: 52 },
        payload: { lootId },
        createdAt: 1700000200200,
    };
    const afterDupe = await createZeroLayerHeroEnv([{
        v: 1,
        op: 'combat-panel',
        kind: 'table-append',
        table: 'ledger',
        entries: [ksEntry, sellForScripEntry, dupeSellPoints],
    }]);
    assert.ok(afterDupe.state.diagnostics.some((d) => d.code === 'combat-keepsake-missing'));

    // 聚落行市入账 scrip，且重复提交同一 keepsakeId 被拒绝
    const campState = { camp: { resources: { scrip: 10 } }, diplomacy: createInitialDiplomacyState() };
    const quote = computeKeepsakeScripPrice({ rarity: 'rare' }, { settlementId: 'rust_caravan', reputation: 10, day: 1 });
    assert.ok(quote >= 40);
    const tradeRes1 = applySettlementTradeOp(campState, {
        settlementId: 'rust_caravan',
        action: 'sell_keepsake',
        keepsakeId: lootId,
        keepsakeName: '锈蚀铜怀表',
        rarity: 'rare',
        day: 1,
    });
    assert.equal(tradeRes1.ok, true);
    assert.equal(campState.camp.resources.scrip, 10 + tradeRes1.totalScrip);
    const tradeRes2 = applySettlementTradeOp(campState, {
        settlementId: 'rust_caravan',
        action: 'sell_keepsake',
        keepsakeId: lootId,
        keepsakeName: '锈蚀铜怀表',
        rarity: 'rare',
        day: 1,
    });
    assert.equal(tradeRes2.ok, false);
    assert.equal(tradeRes2.reason, 'keepsake_already_sold');
});

test('3A: HUD unhides inventory while hiding exposed points, hero bag excludes camp resources, and combat splits consumption accurately', async () => {
    // 1. HUD 强隐藏：放开资料菜单 inventory，收起主画面外露 points / stress / money
    assert.equal(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('inventory'), false);
    assert.equal(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('points'), true);
    assert.equal(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('stress'), true);
    assert.equal(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('money'), true);

    const keptMetrics = filterSurvivalStatusHudMetrics([
        { key: 'hp', label: '生命', value: 80 },
        { key: 'points', label: '积分', value: 120 },
        { key: 'stress', label: '压力', value: 30 },
        { key: 'money', label: '金钱', value: 50 },
    ]);
    assert.deepEqual(keptMetrics.map((m) => m.key), ['hp']);

    // 2. 别名归一与统一战备袋合并（含老存档 surv_it_grenade）
    assert.equal(normalizeTacticalItemId('surv_it_grenade'), 'craft_frag_grenade');
    assert.equal(normalizeTacticalItemId('surv_it_smoke'), 'craft_smoke_bomb');
    assert.equal(normalizeTacticalItemId('surv_it_adren'), 'craft_stim_shot');

    const merged = mergeUnifiedTacticalBag(
        { frag_grenade: 2 },
        [
            { itemId: 'surv_it_grenade', name: '废土破片雷', count: 1, effects: [{ op: 'damage', amount: 14, target: 'all-enemies' }] },
            { itemId: 'surv_it_medshot', name: '速效急救针', count: 1, effects: [{ op: 'heal', amount: 18, target: 'ally' }] },
        ],
    );
    const grenade = merged.find((it) => it.itemId === 'craft_frag_grenade');
    assert.ok(grenade);
    assert.equal(grenade.count, 3, '1 legacy ledger grenade + 2 camp grenades = 3 unified');
    assert.equal(grenade.ledgerCount, 1);
    assert.equal(grenade.campCount, 2);
    assert.equal(merged.find((it) => it.itemId === 'surv_it_medshot')?.count, 1);

    // 3. buildSurvivalHeroInventoryView 融合锻造件 + 统一战备袋 + 战利品杂物；绝不混入 camp.resources 基地物资（无论序章还是建营后）
    const { heroView } = await createZeroLayerHeroEnv();
    const fakeHero = {
        ...heroView,
        points: 185,
        items: [{ itemId: 'surv_it_grenade', name: '废土破片雷', count: 1, effects: [{ op: 'damage', amount: 14, target: 'all-enemies' }] }],
        collection: [{ itemId: 'ks_watch', lootId: 'ks_watch', name: '锈蚀铜怀表', rarity: 'rare', origin: '战利品' }],
    };
    const allCampResources = { food: 12, water: 9, wood: 24, scrap: 18, medicine: 5, fuel: 7, alloy: 3 };
    for (const established of [false, true]) {
        const inv = buildSurvivalHeroInventoryView(fakeHero, {
            camp: {
                established,
                resources: allCampResources,
                tacticalBag: { frag_grenade: 2 },
                forgedGear: [{ gearId: 'serrated_machete', name: '锯齿砍刀', slot: 'weapon' }],
            },
        });
        assert.equal(inv.ok, true);
        assert.equal(inv.points, 185);
        assert.equal(inv.pointsLabel, '战斗积分');
        assert.equal(inv.items.find((i) => i.itemId === 'craft_frag_grenade')?.count, 3);
        assert.ok(inv.gear.bag.some((g) => g.forged === true && g.name === '锯齿砍刀'));
        assert.ok(inv.collection.some((k) => k.name === '锈蚀铜怀表'));
        assert.deepEqual(inv.others, [], `camp.resources must never enter hero bag others (established=${established})`);
        const allNames = [
            ...(inv.gear.bag || []).map((x) => x.name),
            ...(inv.items || []).map((x) => x.name),
            ...(inv.collection || []).map((x) => x.name),
            ...(inv.others || []).map((x) => x.name),
        ].join('|');
        for (const forbidden of ['口粮', '净水', '木柴', '木材', '废铁', '废料', '药品', '急救药', '燃料']) {
            assert.equal(allNames.includes(forbidden), false, `base supply "${forbidden}" must never appear in hero bag`);
        }
    }

    // 4. 战中消耗 2 颗统一破片雷（1 颗来自老存档 ledger，2 颗来自 camp.tacticalBag）：
    //    战后 ledger 写入 consume 1 颗 surv_it_grenade，combat-report.used 只扣 camp 1 颗 craft_frag_grenade！
    let capturedLedgerEntries = [];
    let capturedReportOp = null;
    const sess = createSurvivalCombatSession({
        kind: 'expedition',
        combatId: 'cbt_3a_split',
        enemyName: '荒原匪徒',
        enemyThreat: 10,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: { str: 16, dex: 14, con: 16, int: 12, wis: 12, cha: 10 } },
        heroLedgerView: fakeHero,
        tacticalBag: { frag_grenade: 2 },
        combatLedger: {
            append: async (entries) => {
                capturedLedgerEntries.push(...entries);
                return { ok: true, written: entries.map((e) => e.id), rejected: [] };
            },
        },
        getAnchorTurnId: async () => 'turn-1',
        onCommitReport: async (reportOp) => {
            capturedReportOp = reportOp;
            return { ok: true };
        },
    });
    assert.equal(sess.start().ok, true);
    assert.equal(sess.state().battle.items.list.find((it) => it.itemId === 'craft_frag_grenade')?.count, 3);

    // 连续投掷 2 颗统一破片雷
    assert.equal(sess.act({ type: 'item', itemId: 'craft_frag_grenade' }).ok, true);
    if (sess.state().status === 'battle') {
        assert.equal(sess.act({ type: 'item', itemId: 'craft_frag_grenade' }).ok, true);
    }
    const usedInBattle = 3 - (sess.state().battle.items.list.find((it) => it.itemId === 'craft_frag_grenade')?.count ?? 0);
    assert.ok(usedInBattle >= 1);
    const fin = await sess.finish({ allowIncompleteFlip: true });
    assert.equal(fin.ok, true);

    const consumeEntries = capturedLedgerEntries.filter((e) => e.type === 'consume');
    assert.equal(consumeEntries.length, 1);
    assert.equal(consumeEntries[0].payload.itemId, 'surv_it_grenade');
    assert.equal(consumeEntries[0].payload.count, 1);

    const campUsedEntry = (capturedReportOp?.used || []).find((u) => u.resource === 'craft_frag_grenade');
    if (usedInBattle === 2) {
        assert.equal(campUsedEntry?.amount, 1, 'only overflow (2 - 1 = 1) deducted from camp.tacticalBag');
        const campMock = { tacticalBag: { frag_grenade: 2 } };
        consumeCampCombatPrep(campMock, capturedReportOp.used);
        assert.equal(campMock.tacticalBag.frag_grenade, 1);
    } else {
        assert.equal(campUsedEntry, undefined, 'when only 1 used, camp bag untouched');
    }
});

test('4: buildCombatBridgePayload injects statBonuses without double stacking, normalizes cards, and fires base-defense turretSalvos', () => {
    const camp = {
        battleBuff: { id: 'hot_meal', name: '热餐饱腹', maxHpBonus: 14, startEnergy: 1 },
        tacticalBag: {},
        forgedGear: [
            { gearId: 'serrated_machete' },
            { gearId: 'reinforced_plate' },
            { gearId: 'field_med_kit' },
        ],
        lots: {
            lot_t1: { id: 'lot_t1', durability: 100, powerEnabled: true, building: { buildingId: 'auto_turret', level: 2 } },
        },
        grid: { overloaded: false },
    };

    const bridge = buildCombatBridgePayload(camp, {
        isBaseDefense: true,
        vehicleBonuses: { mountedWeaponDamage: 9, vehicleName: '改装铁皮车' },
        deployedPreps: [{ id: 'fire_trap', name: '焦油火沟' }],
    });

    // 基线（不带 bridge、只带 battleBuff）vs 带 bridge：确认 battleBuff.maxHpBonus (+14) 与 field_med_kit (+8) 只叠加一次（+22，不是 +36！）
    const baseOpts = {
        kind: 'raid',
        combatId: 'cbt_4_bridge',
        enemyName: '铁锈帮突击手',
        enemyThreat: 16,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 } },
        battleBuff: camp.battleBuff,
    };
    const withoutBridge = buildSurvivalCombatSetup(baseOpts);
    const withBridge = buildSurvivalCombatSetup({ ...baseOpts, combatBridge: bridge });

    const heroNoBridge = withoutBridge.setup.units.find((u) => u.id === 'hero');
    const heroWithBridge = withBridge.setup.units.find((u) => u.id === 'hero');
    assert.equal(heroWithBridge.maxHp - heroNoBridge.maxHp, 8, 'field_med_kit +8 added once without double-counting hot_meal +14');

    // statBonuses -> battle-start passive (shield +4, atk/strength +2, def/dexterity +3)
    const statPassive = heroWithBridge.passives.find((p) => p.id === 'armory_combat_bridge_stats');
    assert.ok(statPassive);
    assert.equal(statPassive.trigger, 'battle-start');
    assert.ok(statPassive.effects.some((e) => e.op === 'block' && e.amount === 4));
    assert.ok(statPassive.effects.some((e) => e.op === 'status' && e.status === 'strength' && e.stacks === 2));
    assert.ok(statPassive.effects.some((e) => e.op === 'status' && e.status === 'dexterity' && e.stacks === 3));

    // allInjectedCards 全部归一化 cardId -> id 并注入 catalog & deck
    for (const expectedId of ['armory_serrated_slash', 'armory_ballistic_brace', 'armory_field_triage', 'vehicle_mounted_salvo', 'prep_counter_fire_trap']) {
        assert.ok(heroWithBridge.catalog[expectedId], `catalog must contain ${expectedId}`);
        assert.equal(heroWithBridge.catalog[expectedId].id, expectedId);
        assert.ok(heroWithBridge.deck.includes(expectedId), `deck must include ${expectedId}`);
    }

    // turretSalvos 转为 turn-end 被动；野外非基地防卫战（isBaseDefense: false）不注入炮台
    const turretPassives = heroWithBridge.passives.filter((p) => p.trigger === 'turn-end' && p.id.startsWith('turret_salvo_'));
    assert.equal(turretPassives.length, 1);

    const fieldBridge = buildCombatBridgePayload(camp, { isBaseDefense: false });
    const fieldSetup = buildSurvivalCombatSetup({ ...baseOpts, kind: 'expedition', combatBridge: fieldBridge });
    const fieldHero = fieldSetup.setup.units.find((u) => u.id === 'hero');
    assert.equal(fieldHero.passives.filter((p) => p.id.startsWith('turret_salvo_')).length, 0);

    // 真实跑入 combat/engine.js createBattle + 结束第一回合，确认炮台齐射实际造成伤害且整套注入卡完全合规！
    const created = createBattle(withBridge.setup, seedFor('cbt_4_bridge'));
    assert.equal(created.ok, true, `createBattle failed: ${JSON.stringify(created.error)}`);
    const enemyBefore = Object.values(created.state.units).filter((u) => u.side === 'enemy').reduce((sum, u) => sum + u.hp, 0);
    const endedTurn = applyAction(created.state, { type: 'end-turn' });
    assert.equal(endedTurn.ok, true);
    const enemyAfter = Object.values(endedTurn.state.units).filter((u) => u.side === 'enemy').reduce((sum, u) => sum + u.hp, 0);
    assert.ok(enemyAfter < enemyBefore, `base-defense turret salvo must deal damage on turn-end (before=${enemyBefore}, after=${enemyAfter})`);
});

test('T20: HUD toolbar omits bag/points button, camp bar uses plain text, and zero-layer record-panel never leaks DB base supplies', async (t) => {
    const dom = new JSDOM(`
      <div id="igs-overlay">
        <div id="igs-ctrl-bar">
          <button type="button" data-act="toggle-bar">收起</button>
        </div>
        <div id="igs-db-layer"></div>
      </div>
    `);
    const win = dom.window;
    const doc = win.document;
    t.after(() => dom.window.close());

    // 1. survival-igs-hud 右上角工具栏绝不渲染 🎒 / 背包 / X分
    const cfgRes = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(cfgRes.ok, true);
    const config = cfgRes.value;
    const establishedTurn = makeStartTurn([
        { v: 1, op: 'companion-join', id: 'comp_1', name: '陶青山', role: '机械师' },
        { v: 1, op: 'camp-establish', name: '灰烬营地', terrain: '旧砖窑' },
    ]);
    const preview = replayJournal([establishedTurn], config);
    const hud = createSurvivalIgsHud({
        global: win,
        logicalSource: buildSeededSource([establishedTurn]),
        replayCampWithDrafts: async () => ({
            ok: true,
            snapshot: { status: 'published', turns: [establishedTurn], currentBody: establishedTurn.body },
            authoritative: preview,
            preview,
        }),
        onOpenCampMain: () => {},
        onOpenHeroBag: () => {},
        getHeroPoints: () => 260,
    });
    t.after(() => hud.destroy());
    await hud.refresh();
    const ctrlBarHtml = doc.getElementById('igs-ctrl-bar').innerHTML;
    assert.match(ctrlBarHtml, /据点/);
    assert.doesNotMatch(ctrlBarHtml, /🎒/);
    assert.doesNotMatch(ctrlBarHtml, /open-hero-bag/);
    assert.doesNotMatch(ctrlBarHtml, /背包/);
    assert.doesNotMatch(ctrlBarHtml, /260分/);

    // 2. camp-panel 顶栏按钮为纯文字「背包」（无 🎒 emoji）
    const campPanel = createCampPanel({
        global: win,
        replayCampWithDrafts: async () => ({
            ok: true,
            config,
            snapshot: { status: 'published', turns: [establishedTurn], currentBody: establishedTurn.body },
            authoritative: preview,
            preview,
            pending: [],
        }),
        onOpenHeroBag: () => {},
        onOpenHeroDeck: () => {},
    });
    t.after(() => campPanel.destroy());
    await campPanel.open({ primaryMode: true });
    const campBagBtn = doc.querySelector('[data-camp-action="open-hero-bag"]');
    assert.ok(campBagBtn, 'camp panel must retain hero bag entry');
    assert.equal(campBagBtn.textContent.trim(), '背包');
    assert.equal(campBagBtn.textContent.includes('🎒'), false);
    campPanel.close();

    // 3. zeroLayerInventory: true 时，即使数据库存在「营地物资仓库」表且 heroInv 异步加载，首帧与加载后均绝不闪现/混入任何基地物资
    const dbBaseSuppliesApi = {
        exportTableAsJson: () => ({
            sheet_supplies: {
                uid: 'sheet_supplies',
                name: '营地物资仓库',
                content: [
                    [null, '物品名', '数量', '分类', '说明'],
                    [null, '口粮', '30', '基地物资', '营地库存口粮'],
                    [null, '净水', '25', '基地物资', '营地库存净水'],
                    [null, '木材', '40', '基地物资', '营地库存木材'],
                    [null, '废铁', '22', '基地物资', '营地库存废铁'],
                    [null, '药品', '8', '基地物资', '营地库存药品'],
                    [null, '燃料', '10', '基地物资', '营地库存燃料'],
                ],
            },
        }),
    };
    const { heroView } = await createZeroLayerHeroEnv();
    const heroInvPayload = buildSurvivalHeroInventoryView(
        {
            ...heroView,
            points: 185,
            items: [{ itemId: 'craft_frag_grenade', name: '破片手雷', count: 2, effects: [{ op: 'damage', amount: 14, target: 'all-enemies' }] }],
            collection: [{ itemId: 'ks_watch', lootId: 'ks_watch', name: '锈蚀铜怀表', rarity: 'rare', origin: '战利品' }],
        },
        {
            camp: {
                established: true,
                resources: { food: 30, water: 25, wood: 40, scrap: 22, medicine: 8, fuel: 10 },
                tacticalBag: { frag_grenade: 1 },
                forgedGear: [{ gearId: 'serrated_machete', name: '锯齿砍刀', slot: 'weapon' }],
            },
        },
    );

    let resolveHeroInv;
    const heroInvPromise = new Promise((resolve) => { resolveHeroInv = resolve; });
    const zeroPanel = createRecordPanelController(
        doc,
        { AutoCardUpdaterAPI: dbBaseSuppliesApi },
        null,
        {
            zeroLayerInventory: true,
            getHeroInventory: () => heroInvPromise,
        },
    );
    const overlay = doc.getElementById('igs-overlay');
    zeroPanel.open(overlay, {}, 'inventory');
    // 首帧异步加载期：只显示加载中，绝不闪现数据库里的基地物资
    const loadingText = doc.getElementById('igs-record-panel').textContent;
    assert.match(loadingText, /正在读取主角随身背包/);
    for (const supply of ['口粮', '净水', '木材', '废铁', '药品', '燃料']) {
        assert.equal(loadingText.includes(supply), false, `loading frame must never flash DB base supply "${supply}"`);
    }

    // 加载完成：只展示个人装备/战术道具/杂物与面板内战斗积分，绝不含任何基地物资
    resolveHeroInv(heroInvPayload);
    await new Promise((resolve) => setImmediate(resolve));
    const loadedText = doc.getElementById('igs-record-panel').textContent;
    assert.match(loadedText, /战斗积分 185/);
    assert.match(loadedText, /锯齿砍刀/);
    assert.match(loadedText, /废土破片雷/);
    assert.match(loadedText, /锈蚀铜怀表/);
    for (const supply of ['口粮', '净水', '木材', '废铁', '药品', '燃料']) {
        assert.equal(loadedText.includes(supply), false, `zero-layer hero bag must never render base supply "${supply}"`);
    }
    zeroPanel.close();

    // 4. 原版非生存 IGS（未设 zeroLayerInventory）：数据库物品表读取保持 100% 兼容
    const vanillaPanel = createRecordPanelController(
        doc,
        {
            AutoCardUpdaterAPI: {
                exportTableAsJson: () => ({
                    sheet_items: {
                        uid: 'sheet_items',
                        name: '随身物品表',
                        content: [
                            [null, '物品名', '数量', '说明'],
                            [null, '校园学生证', '1', '普通日常道具'],
                        ],
                    },
                }),
            },
        },
        null,
        {},
    );
    vanillaPanel.open(overlay, {}, 'inventory');
    const vanillaText = doc.getElementById('igs-record-panel').textContent;
    assert.match(vanillaText, /校园学生证/);
    vanillaPanel.close();
});

test('T23: heals legacy localStorage hidden inventory, restores native monochrome SVG inventory button in toolbar, and preserves vanilla IGS', async (t) => {
    // 1. 生存版外壳样式不再强制隐藏 #igs-hud-record-menu [data-act="inventory"]，工具栏按钮保留 inventory 且紧邻 combat-status
    const survStyle = getSurvivalReaderStyleText();
    assert.equal(survStyle.includes('#igs-hud-record-menu [data-act="inventory"]'), false, 'survival CSS must not hide HUD inventory entry');
    const ids = SURVIVAL_TOOLBAR_BUTTONS.map((b) => b.id);
    const combatIdx = ids.indexOf('combat-status');
    const invIdx = ids.indexOf('inventory');
    assert.ok(combatIdx >= 0 && invIdx === combatIdx + 1, `inventory toolbar button must sit immediately after combat-status (ids=${ids.join(',')})`);

    // 2. 模拟老用户 localStorage 残留 statusHud.hiddenEntries: ['inventory', 'map']
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    win.localStorage.setItem('igs_reader_settings', JSON.stringify({
        statusHud: {
            enabled: true,
            hiddenEntries: ['inventory', 'map'],
            _survivalManual: true,
        },
    }));

    const cfg = buildSampleSurvivalConfig();
    const startTurn = makeStartTurn();
    const turns = [startTurn];
    const buildSnapshot = () => ({
        protocolVersion: 1,
        sessionId: 'sess-t23-bag',
        branchId: 'main',
        carrierRef: { carrierId: 'c0', swipeId: 0 },
        headTurnId: startTurn.turnId,
        revision: 1,
        status: 'published',
        currentBody: startTurn.body,
        currentPublicState: { availability: 'unavailable', value: null },
        snapshotToken: 'tok-t23-bag-1',
    });
    win.AutoCardUpdaterAPI = {
        exportTableAsJson: () => ({}),
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: buildSnapshot() }; },
            async readHistory() { return { ok: true, value: { items: turns.slice(), hasMore: false, nextCursor: null } }; },
            subscribe(listener) {
                if (typeof listener === 'function') listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                return () => {};
            },
        },
    };
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-t23-bag',
            name1: '旅人',
            name2: '末日求生',
            chat: [],
            eventSource: { on() {}, off() {}, removeListener() {} },
            event_types: {},
        }),
    };

    const igs = bootstrapSurvivalIGS({
        global: win,
        startupDelayMs: 0,
        indexedDB: null,
        autoEnterSurvivalUi: false,
        autoAttachMagicWand: false,
        survivalConfig: cfg,
    });
    t.after(async () => {
        await igs.shutdown();
        win.close();
    });

    await igs.replayCampWithDrafts({ force: true });
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true, JSON.stringify(opened));

    const doc = win.document;
    // 老用户残留的 'inventory' 隐藏已被自动剔除；'map' 与 'points' 仍受强隐藏保护
    const hudMenuInv = doc.querySelector('#igs-hud-record-menu [data-act="inventory"]');
    assert.ok(hudMenuInv, 'HUD record menu must restore inventory entry for legacy localStorage users');
    assert.equal(hudMenuInv.getAttribute('title'), '背包');
    assert.equal(hudMenuInv.getAttribute('aria-label'), '背包');
    assert.equal(doc.querySelector('#igs-hud-record-menu [data-act="map"]'), null, 'map must remain hidden');

    // 原生工具栏紧邻 combat-status 渲染单色线性 SVG 背包按钮（零 emoji、零外露积分）
    const toolbarInvBtn = doc.querySelector('#igs-ctrl-bar #igs-btn-inventory');
    const toolbarCombatBtn = doc.querySelector('#igs-ctrl-bar #igs-btn-combat-status');
    assert.ok(toolbarInvBtn, 'native toolbar must render #igs-btn-inventory');
    assert.ok(toolbarCombatBtn, 'native toolbar must render #igs-btn-combat-status');
    assert.equal(toolbarInvBtn.getAttribute('data-act'), 'inventory');
    assert.equal(toolbarInvBtn.classList.contains('igs-icon-btn'), true);
    assert.notEqual(toolbarInvBtn.style.display, 'none', 'toolbar inventory button must be visible in survival mode');
    assert.equal(toolbarCombatBtn.nextElementSibling, toolbarInvBtn, '#igs-btn-inventory must sit immediately after #igs-btn-combat-status');
    assert.ok(toolbarInvBtn.querySelector('svg[stroke="currentColor"]'), 'toolbar inventory button must use monochrome linear SVG');
    assert.equal(toolbarInvBtn.textContent.includes('🎒'), false);
    assert.doesNotMatch(toolbarInvBtn.textContent, /\d+\s*分/);

    // 展开工具栏（此时 toolbarCollapsed === false）并点击原生工具栏背包按钮 -> 直接打开主角背包面板（不受 HUD 折叠态限制）
    doc.querySelector('#igs-ctrl-bar [data-act="toggle-bar"]').click();
    toolbarInvBtn.click();
    await new Promise((resolve) => setImmediate(resolve));
    const recordPanel = doc.getElementById('igs-record-panel');
    assert.ok(recordPanel, 'clicking native toolbar inventory button must open record panel directly');
    assert.equal(recordPanel.getAttribute('data-record-category'), 'inventory');

    // 3. 原版非生存 IGS（未传 zeroLayerMode）：默认隐藏工具栏 #igs-btn-inventory，资料菜单保持「物品」
    const vanillaDom = new JSDOM('<div id="chat"></div>', { url: 'http://127.0.0.1:8000/' });
    const vanillaWin = vanillaDom.window;
    const vanillaHost = createIgsReaderHost({
        global: vanillaWin,
        isStatsEnabled: () => true,
        getCombatHeroInventory: () => ({ ok: true, items: [{ itemId: 'bandage', name: '绷带', count: 1 }] }),
        getUnifiedSettings: () => ({
            bridge: {},
            readerMode: 'pc',
            readerSettings: {
                titleScreen: false,
                statusHud: { enabled: true, hiddenEntries: [] },
                combatExpansion: { enabled: true, kind: 'combat' },
            },
        }),
    });
    t.after(() => {
        vanillaHost.destroy();
        vanillaWin.close();
    });
    const vanillaOpened = await vanillaHost.openReader({
        mode: 'pc',
        messageId: 1,
        skipTitle: true,
        raw: '[igs-scene:教室|上午|晴]\n[igs-char:林小雨|平和|校服|早安。]',
    });
    assert.equal(vanillaOpened.ok, true);
    const vanillaInvToolbarBtn = vanillaWin.document.querySelector('#igs-ctrl-bar #igs-btn-inventory');
    assert.equal(vanillaInvToolbarBtn?.style.display, 'none', 'vanilla non-survival IGS must hide toolbar #igs-btn-inventory');
    const vanillaHudInv = vanillaWin.document.querySelector('#igs-hud-record-menu [data-act="inventory"]');
    assert.ok(vanillaHudInv, 'vanilla HUD record menu still renders inventory');
    assert.equal(vanillaHudInv.getAttribute('title'), '物品', 'vanilla HUD record menu keeps label 物品');
    assert.ok(vanillaHost.openRecord('inventory').ok);
    assert.equal(vanillaWin.document.querySelector('#igs-overlay[data-survival-mode]'), null);
    assert.equal(vanillaWin.document.getElementById('igs-survival-record-style'), null);
    assert.ok(vanillaWin.document.querySelector('.igs-record-slot-icon svg'));
    assert.equal(vanillaWin.document.querySelector('.igs-record-slot-icon img'), null);
});
