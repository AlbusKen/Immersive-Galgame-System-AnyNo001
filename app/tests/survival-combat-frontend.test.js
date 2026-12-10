import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { createSurvivalCombatSession, buildSurvivalCombatSetup } from '../src/survival/survival-combat-session.js';
import { createSurvivalCombatHost, SURVIVAL_COMBAT_HOST_ID } from '../src/visual/survival/survival-combat-host.js';
import { COMBAT_PANEL_ID } from '../src/visual/igs-ui/combat-panel.js';
import { LOCAL_COMBAT_ROOT_ID } from '../src/visual/survival/local-combat-modal.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function createDomEnv() {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    // JSDOM 缺少 matchMedia 时补一份 reducedMotion = true 以便同步结算动画测试
    dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    return dom;
}

function createMockZeroLayerHost(initialTurns) {
    const turns = initialTurns.map((t) => ({ ...t }));
    const listeners = new Set();
    let revision = turns.length;
    return {
        api: {
            exportTableAsJson: () => ({}),
            zeroLayer: {
                async getSnapshot(q) {
                    if (!q || q.version !== 1) return { ok: false };
                    const head = turns[turns.length - 1];
                    return {
                        ok: true,
                        value: {
                            protocolVersion: 1,
                            sessionId: 'combat-fe-session',
                            branchId: 'main',
                            carrierRef: { carrierId: 'c0', swipeId: 0 },
                            revision,
                            headTurnId: head.turnId,
                            currentBody: head.body,
                            status: 'published',
                            snapshotToken: `tok-${revision}`,
                        },
                    };
                },
                async readHistory() {
                    return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
                },
                subscribe(fn) {
                    listeners.add(fn);
                    return () => listeners.delete(fn);
                },
            },
        },
        turns,
    };
}

test('survival-combat-session builds engine-valid setups for all protagonist occupations with allies, defense bonus, and medkits', () => {
    const occupations = ['退役工兵', '战地医护', '荒原斥候', '拾荒木工'];
    for (const occupation of occupations) {
        const sess = createSurvivalCombatSession({
            kind: 'raid',
            combatId: `cbt_${occupation}`,
            enemyName: '铁锈帮掠夺队',
            enemyThreat: 22,
            defenseBonus: 14,
            protagonist: {
                id: 'lead',
                name: '林野',
                occupation,
                abilities: { str: 14, dex: 13, con: 14, int: 12, wis: 12, cha: 10 },
                wounds: [],
            },
            allies: [
                { id: 'm1', name: '老陶', status: 'member', roleTitle: '拾荒木工', abilities: { str: 12, dex: 10, con: 13, int: 11, wis: 11, cha: 9 }, wounds: [] },
                { id: 'm2', name: '苏禾', status: 'member', roleTitle: '急救医师', abilities: { str: 9, dex: 12, con: 10, int: 14, wis: 15, cha: 13 }, wounds: [] },
            ],
            medsAvailable: 2,
        });

        assert.equal(sess.state().status, 'lobby');
        assert.equal(sess.state().lobby.allies.length, 3);
        const started = sess.start();
        assert.equal(started.ok, true, `occupation ${occupation} should start cleanly`);
        const st = sess.state();
        assert.equal(st.status, 'battle');
        assert.equal(st.battle.units.hero.kind, 'deck');
        assert.equal(st.battle.units.hero.name, '林野');
        assert.ok(st.battle.piles.hero.hand.length >= 4, 'protagonist draws an opening hand');
        assert.ok(st.battle.items?.list?.some((i) => i.itemId === 'camp_medkit' && i.count === 2), 'camp medicine loaded into battle items');
        assert.ok(st.battle.units.hero.block > 0, 'camp defense bonus grants opening block');
        assert.ok(st.legal.some((a) => a.type === 'play'), 'playable cards present in legal actions');
    }
});

test('survival-combat-session plays real turns to completion and commits schema-valid combat-report op', async () => {
    const committed = [];
    const sess = createSurvivalCombatSession({
        kind: 'expedition',
        combatId: 'exp_cbt_01',
        enemyName: '变异野犬',
        enemyThreat: 14,
        defenseBonus: 6,
        protagonist: {
            id: 'lead',
            name: '林野',
            occupation: '退役工兵',
            abilities: { str: 15, dex: 13, con: 14, int: 11, wis: 11, cha: 10 },
            wounds: [],
        },
        medsAvailable: 2,
        onCommitReport: async (reportOp) => {
            committed.push(reportOp);
            return { ok: true };
        },
    });

    assert.equal(sess.start().ok, true);
    // 手动打一张攻击牌，再用托管打完
    const playAction = sess.state().legal.find((a) => a.type === 'play');
    assert.ok(playAction, 'at least one playable card');
    assert.equal(sess.act(playAction).ok, true);

    const autoRes = sess.autoPlay();
    assert.equal(autoRes.ok, true);
    assert.equal(sess.state().status, 'ended');
    assert.ok(['victory', 'defeat'].includes(sess.state().battle.outcome));

    const fin = await sess.finish();
    assert.equal(fin.ok, true);
    assert.equal(committed.length, 1);
    const v = validateOp(committed[0]);
    assert.equal(v.ok, true, `combat-report op must pass ops-schema validation: ${JSON.stringify(v)}`);
    assert.equal(committed[0].combatId, 'exp_cbt_01');
    assert.equal(sess.state().status, 'done');
});

test('survival-combat-host mounts real IGS combat frontend (#igs-combat-panel), renders cards & portraits, and settles back to camp', async () => {
    const dom = createDomEnv();
    const enqueued = [];
    const settled = [];
    const draftsStore = {
        async enqueueOp(_scope, op) {
            enqueued.push(op);
            return { ok: true };
        },
    };
    const fakeSprites = {
        resolveSync: (name) => ({ ok: true, url: `https://example.local/sprite/${encodeURIComponent(name)}.png` }),
        resolveAsync: async (name) => ({ ok: true, url: `https://example.local/sprite/${encodeURIComponent(name)}.png` }),
    };

    const host = createSurvivalCombatHost({
        global: dom.window,
        draftsStore,
        getScope: async () => ({ chatId: 'c1', headTurnId: 't1' }),
        spriteProvider: fakeSprites,
        // 旧存档里的已删除皮肤值：宿主应静默回落初始方案
        getCombatSettings: () => ({ skin: 'veil' }),
        onCombatSettled: async (op) => { settled.push(op); },
    });

    const opened = await host.open({
        kind: 'expedition',
        combatId: 'fe_cbt_01',
        enemyName: '荒原拾荒贼',
        enemyThreat: 14,
        playerName: '林野',
        playerSurvivor: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: { str: 15, dex: 13, con: 14, int: 11, wis: 11, cha: 10 }, wounds: [] },
        allies: [{ id: 'm1', name: '老陶', status: 'member', roleTitle: '拾荒木工', abilities: { str: 12, dex: 11, con: 13, int: 10, wis: 10, cha: 10 }, wounds: [] }],
        medsAvailable: 2,
    });
    assert.equal(opened.ok, true);

    const coreStyleEl = dom.window.document.getElementById('igs-survival-combat-core-style');
    assert.ok(coreStyleEl, 'host-scoped core combat CSS must be mounted unconditionally');
    assert.ok(coreStyleEl.textContent.includes(`#${SURVIVAL_COMBAT_HOST_ID} #igs-combat-panel`), 'CSS selectors rewritten from #igs-overlay to #igs-survival-combat-host');

    const hostEl = dom.window.document.getElementById(SURVIVAL_COMBAT_HOST_ID);
    const panelEl = dom.window.document.getElementById(COMBAT_PANEL_ID);
    const oldModal = dom.window.document.getElementById(LOCAL_COMBAT_ROOT_ID);
    assert.ok(hostEl, 'survival combat host mounted');
    assert.equal(hostEl.getAttribute('data-open'), '1');
    assert.ok(panelEl, 'REAL IGS #igs-combat-panel mounted');
    assert.equal(panelEl.getAttribute('data-igs-combat-skin'), 'initial', 'legacy skin value falls back to initial');
    assert.equal(oldModal, null, 'legacy local-combat-modal must NOT be mounted');

    // 大厅阶段显示「开始战斗」按钮
    const startBtn = panelEl.querySelector('[data-combat-act="start"]');
    assert.ok(startBtn, 'lobby renders start combat button');
    startBtn.click();

    // 进入真实卡牌战斗界面（初始方案）：显示手牌、敌人、能量与我方立绘；废土人类匪徒命中多层立绘，野兽/怪物走官方图集
    const cards = panelEl.querySelectorAll('[data-combat-act="card"]');
    assert.ok(cards.length >= 4, `real card hand rendered (${cards.length} cards)`);
    assert.ok(panelEl.innerHTML.includes('林野'), 'protagonist name rendered');
    assert.ok(panelEl.innerHTML.includes('老陶'), 'ally name rendered');
    assert.ok(panelEl.innerHTML.includes('荒原拾荒贼'), 'enemy name rendered');
    const viewSnap = opened.controller.view();
    assert.ok(viewSnap.portraits['林野'], 'protagonist gets stitched portrait');
    assert.ok(viewSnap.portraits['老陶'], 'ally gets stitched portrait');
    assert.ok(viewSnap.portraits['荒原拾荒贼'], 'wasteland human bandit hits spriteProvider multi-layer portrait');

    // 使用托管打完战斗并点击「发送战报」落账关闭
    assert.equal(opened.session.autoPlay().ok, true);
    opened.controller.refresh();
    const finishBtn = panelEl.querySelector('[data-combat-act="finish"]');
    assert.ok(finishBtn, 'result screen renders finish (发送战报) button');
    finishBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(enqueued.length, 1, 'combat-report op enqueued into draftsStore');
    assert.equal(validateOp(enqueued[0]).ok, true);
    assert.equal(settled.length, 1);
    assert.equal(host.getState().open, false, 'combat host closes cleanly after finishing');

    // 野兽/怪物敌人继续走官方图集，不命中人形 spriteProvider 多层立绘
    const beastOpened = await host.open({
        kind: 'raid',
        combatId: 'fe_cbt_beast_01',
        enemyName: '灰皮腐狼王',
        enemyThreat: 18,
        playerName: '林野',
        playerSurvivor: { id: 'lead', name: '林野', occupation: '退役工兵', abilities: { str: 15, dex: 13, con: 14, int: 11, wis: 11, cha: 10 }, wounds: [] },
        allies: [],
        medsAvailable: 1,
    });
    assert.equal(beastOpened.ok, true);
    const beastView = beastOpened.controller.view();
    assert.equal(beastView.portraits['灰皮腐狼王'], '', 'beast/monster enemy skips human spriteProvider and uses official enemy atlas');
    assert.ok(beastView.lobby?.enemies?.some((e) => e.name === '灰皮腐狼王'), 'beast enemy present in lobby');

    host.destroy();
    dom.window.close();
});

test('camp-panel expedition encounter (开战) launches real IGS combat frontend instead of legacy modal', async () => {
    const config = getSampleConfig();
    const dom = createDomEnv();
    const dest = config.destinations[0];
    const startInput = `出发探险。\n${formatTurnBlock({
        batchId: 'b-combat-1',
        ops: [
            { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'fe-camp-1', protagonist: { name: '林野', occupation: '退役工兵' } },
            { v: 1, op: 'camp-establish', campName: '旧砖窖营地' },
            { v: 1, op: 'survivor-meet', survivorId: 'm1', name: '老陶' },
            { v: 1, op: 'expedition-depart', expId: 'exp_1', destId: dest.id, leader: 'lead', squad: ['lead'] },
        ],
    }).block}`;
    const mockHost = createMockZeroLayerHost([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: startInput, body: '前方公路废墟里钻出一伙荒原拾荒贼！' },
    ]);
    dom.window.AutoCardUpdaterAPI = mockHost.api;

    const api = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: config,
    });

    try {
        // 确保预置遭遇存在（通过 exp_1 构造遇敌）
        const view = await api.replayCampWithDrafts({ config });
        assert.equal(view.ok, true);
        const exp = view.preview.expeditions.byId.exp_1;
        assert.ok(exp, 'active led expedition exists');

        // 直接调用 openLocalCombat（与 campPanel exp-combat / raid-fight / incident-combat 共用同一入口）
        const openRes = await api.openLocalCombat({
            kind: 'expedition',
            combatId: 'exp_live_cbt',
            expId: 'exp_1',
            squad: ['lead', 'm1'],
            destName: exp.destName,
            enemyName: '铁锈帮先锋',
            threat: 18,
        });
        assert.equal(openRes.ok, true);

        const panelEl = dom.window.document.getElementById(COMBAT_PANEL_ID);
        const oldModal = dom.window.document.getElementById(LOCAL_COMBAT_ROOT_ID);
        assert.ok(panelEl, 'bootstrap openLocalCombat mounts real #igs-combat-panel');
        assert.equal(oldModal, null, 'legacy local-combat-modal is never created');

        // 点击开始并自动打完结算
        openRes.controller.invoke('start');
        assert.equal(openRes.session.state().status, 'battle');
        assert.equal(openRes.session.state().battle.units.hero.name, '林野');
        assert.equal(openRes.session.autoPlay().ok, true);
        await openRes.session.finish();
        api.survivalCombatHost.close();

        const after = await api.replayCampWithDrafts({ config, force: true });
        assert.ok(after.preview.combatLedger.reports.some((r) => r.combatId === 'exp_live_cbt'), 'combat-report recorded in journal preview');
    } finally {
        api.destroy();
        dom.window.close();
    }
});
