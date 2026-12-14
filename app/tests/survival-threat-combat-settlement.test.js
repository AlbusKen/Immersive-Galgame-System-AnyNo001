import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { resolveThreatArrivalOp } from '../src/survival/tactical-check-engine.js';
import { applyIncidentResolveOp } from '../src/survival/camp-engine.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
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
    dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    return dom;
}

function makeThreatState({ threatId = 'thr_01', archetype = 'zombie_horde', intelLevel = 3, maxIntel = 3, deployedPreps = ['flame_barrels'], resources = null } = {}) {
    return {
        clock: { day: 4, slotIndex: 3, slotName: '夜晚', totalSlots: 15 },
        camp: {
            name: '旧砖窑避难所',
            established: true,
            morale: 55,
            defense: 12,
            deployedPreps: [...deployedPreps],
            resources: resources ? { ...resources } : { food: 20, water: 20, wood: 20, scrap: 20, medicine: 2 },
            lots: {
                'lot-1a': { id: 'lot-1a', ring: 1, label: '东侧外环', building: { buildingId: 'wall', level: 1 }, durability: 100 },
            },
        },
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', injury: 0, wounds: [] },
                m1: { id: 'm1', name: '老陶', status: 'member', injury: 0, wounds: [] },
            },
        },
        threat: {
            active: {
                id: threatId,
                archetype,
                title: '东路游荡尸潮',
                status: 'arrived',
                intelLevel,
                maxIntel,
                severity: 22,
                counterIds: ['silent_lockdown', 'flame_barrels', 'gasmask_serum'],
                targetLots: ['lot-1a'],
                isCombatThreat: true,
                cluesFound: [],
            },
            history: [],
            lastResolution: null,
        },
        chronicles: [],
    };
}

function buildBaseCampState(cfg, sessionId = 'sess-threat-ui') {
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-init',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'threat-ui-seed', protagonist: { name: '林野', occupation: '退役工兵' } }],
        }).block}`,
        body: '避难所火塘燃起。',
    };
    const state = replayJournal([t1], cfg, { sessionId });
    return { t1, state };
}

function driveSessionToOutcome(session, wantedOutcome) {
    assert.equal(session.start().ok, true);
    if (wantedOutcome === 'flee') {
        const esc = session.act({ type: 'escape' });
        assert.equal(esc.ok, true, 'escape action must succeed');
        assert.equal(session.state().status, 'ended');
        assert.equal(session.state().battle.outcome, 'escape');
        return;
    }
    if (wantedOutcome === 'defeat') {
        for (let i = 0; i < 60 && session.state().status === 'battle'; i += 1) {
            const r = session.act({ type: 'end-turn' });
            if (!r.ok) break;
        }
        assert.equal(session.state().status, 'ended', 'repeated end-turn against lethal enemy must end battle');
        assert.equal(session.state().battle.outcome, 'defeat', 'battle outcome must be defeat');
        return;
    }
    const autoRes = session.autoPlay();
    assert.equal(autoRes.ok, true, `autoPlay should finish battle cleanly: ${JSON.stringify(autoRes)}`);
    assert.equal(session.state().status, 'ended');
    assert.equal(session.state().battle.outcome, 'victory', 'overwhelming protagonist setup must achieve victory');
}

function makeCombatOpenOpts(wantedOutcome, extra = {}) {
    if (wantedOutcome === 'defeat') {
        return {
            kind: 'raid',
            combatId: `cbt_defeat_${Math.random().toString(36).slice(2, 7)}`,
            enemyName: '铁甲尸王重兵',
            enemyThreat: 120,
            enemyList: [
                { name: '重装狂徒甲', hp: 500, atk: 85 },
                { name: '重装狂徒乙', hp: 500, atk: 85 },
            ],
            defenseBonus: 0,
            playerName: '林野',
            playerSurvivor: {
                id: 'lead',
                name: '林野',
                occupation: '退役工兵',
                abilities: { str: 6, dex: 6, con: 6, int: 6, wis: 6, cha: 6 },
                wounds: [{ severity: 45 }],
            },
            medsAvailable: 0,
            canEscape: true,
            ...extra,
        };
    }
    return {
        kind: 'raid',
        combatId: `cbt_${wantedOutcome}_${Math.random().toString(36).slice(2, 7)}`,
        enemyName: '残损游荡者',
        enemyThreat: 4,
        enemyList: [{ name: '虚弱拾荒者', hp: 6, atk: 2 }],
        defenseBonus: 40,
        playerName: '林野',
        playerSurvivor: {
            id: 'lead',
            name: '林野',
            occupation: '退役工兵',
            abilities: { str: 20, dex: 18, con: 20, int: 14, wis: 14, cha: 12 },
            wounds: [],
        },
        medsAvailable: 1,
        canEscape: true,
        ...extra,
    };
}

// ---------------------------------------------------------------------------
// 1. resolveThreatArrivalOp: threatId 校验、缺省兼容、mode 落盘、meds 资源键兼容
// ---------------------------------------------------------------------------
test('resolveThreatArrivalOp validates op.threatId, stays backward-compatible when omitted, records mode, and resolves meds resource key on perfect_counter', () => {
    const baseCfg = getSampleConfig();

    // 1a. threatId 不匹配：拒绝且不误结当前活跃威胁
    const mismatchState = makeThreatState({ threatId: 'thr_active_99' });
    const mismatchRes = resolveThreatArrivalOp(
        mismatchState,
        baseCfg,
        { threatId: 'thr_stale_01', mode: 'combat-victory' },
        { sessionId: 'sess-mismatch' },
    );
    assert.equal(mismatchRes.ok, false);
    assert.equal(mismatchRes.reason, 'threat-id-mismatch');
    assert.equal(mismatchState.threat.active?.id, 'thr_active_99', 'active threat must remain untouched on mismatch');
    assert.equal(mismatchState.threat.active?.status, 'arrived');
    assert.equal(mismatchState.threat.history.length, 0);

    // 1b. 省略 op.threatId 仍兼容通过，并正确记录 mode = 'check'
    const omittedState = makeThreatState({ threatId: 'thr_omit_01' });
    const omittedRes = resolveThreatArrivalOp(omittedState, baseCfg, {}, { sessionId: 'sess-omit' });
    assert.equal(omittedRes.ok, true);
    assert.equal(omittedRes.record.id, 'thr_omit_01');
    assert.equal(omittedRes.record.mode, 'check');
    assert.equal(omittedState.threat.lastResolution.mode, 'check');
    assert.equal(omittedState.threat.active, null);

    // 1c. combat-defeat 正确落盘 mode = 'combat-defeat'
    const defeatState = makeThreatState({ threatId: 'thr_defeat_01' });
    const defeatRes = resolveThreatArrivalOp(
        defeatState,
        baseCfg,
        { threatId: 'thr_defeat_01', mode: 'combat-defeat' },
        { sessionId: 'sess-defeat' },
    );
    assert.equal(defeatRes.ok, true);
    assert.equal(defeatRes.record.mode, 'combat-defeat');
    assert.equal(defeatRes.record.checkResult.tier, 'catastrophic_collapse');

    // 1d. 配置使用 meds 键（无 medicine 键）时，perfect_counter 正确发放药品到 meds 并记入 resourceDeltas.meds
    const medsCfg = structuredClone(baseCfg);
    medsCfg.resources = (medsCfg.resources || []).map((r) => (
        r.id === 'medicine' || r.id === 'meds' ? { ...r, id: 'meds', name: '药品' } : r
    ));
    if (!medsCfg.resources.some((r) => r.id === 'meds')) {
        medsCfg.resources.push({ id: 'meds', name: '药品', initial: 2, min: 0, max: 99 });
    }
    const medsState = makeThreatState({
        threatId: 'thr_meds_01',
        archetype: 'zombie_horde',
        intelLevel: 3,
        maxIntel: 3,
        deployedPreps: ['flame_barrels'],
        resources: { food: 20, water: 20, wood: 20, scrap: 20, meds: 3 },
    });
    const medsRes = resolveThreatArrivalOp(
        medsState,
        medsCfg,
        { threatId: 'thr_meds_01', mode: 'combat-victory' },
        { sessionId: 'sess-meds' },
    );
    assert.equal(medsRes.ok, true);
    assert.equal(medsRes.record.mode, 'combat-victory');
    assert.equal(medsRes.record.checkResult.tier, 'perfect_counter');
    assert.equal(medsState.camp.resources.meds, 4, 'meds resource must increment by 1');
    assert.equal(medsRes.record.resourceDeltas.meds, 1, 'resourceDeltas.meds must record +1');
    assert.equal(medsRes.record.resourceDeltas.medicine, undefined);
});

// ---------------------------------------------------------------------------
// 2. survival-combat-host 携 threatId：胜/负/逃与失败回滚防半提交
// ---------------------------------------------------------------------------
test('survival-combat-host with threatId: victory/defeat enqueue matching threat-resolve, flee leaves threat pending, failure rolls back combat-report and enters send-failed', async () => {
    const scope = { sessionId: 'sess-threat-host', branchId: 'main', headTurnId: 't-1' };

    // 2a. victory -> combat-report + threat-resolve(combat-victory)
    {
        const dom = createDomEnv();
        const store = createDraftsStore({ indexedDB: null });
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: store, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('victory', { threatId: 'thr_win_1' }));
        assert.equal(opened.ok, true);
        driveSessionToOutcome(opened.session, 'victory');
        const fin = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(fin.ok, true);
        assert.equal(opened.session.state().status, 'done');
        const loaded = await store.load(scope);
        const ops = loaded.draft.items.map((it) => it.op);
        assert.equal(ops.length, 2);
        assert.equal(ops[0].op, 'combat-report');
        assert.equal(ops[0].outcome, 'victory');
        assert.deepEqual(ops[1], { v: 1, op: 'threat-resolve', threatId: 'thr_win_1', mode: 'combat-victory' });
        host.destroy();
        dom.window.close();
    }

    // 2b. defeat -> combat-report + threat-resolve(combat-defeat)
    {
        const dom = createDomEnv();
        const store = createDraftsStore({ indexedDB: null });
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: store, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('defeat', { threatId: 'thr_loss_1' }));
        assert.equal(opened.ok, true);
        driveSessionToOutcome(opened.session, 'defeat');
        const fin = await opened.session.finish();
        assert.equal(fin.ok, true);
        assert.equal(opened.session.state().status, 'done');
        const loaded = await store.load(scope);
        const ops = loaded.draft.items.map((it) => it.op);
        assert.equal(ops.length, 2);
        assert.equal(ops[0].op, 'combat-report');
        assert.equal(ops[0].outcome, 'defeat');
        assert.deepEqual(ops[1], { v: 1, op: 'threat-resolve', threatId: 'thr_loss_1', mode: 'combat-defeat' });
        host.destroy();
        dom.window.close();
    }

    // 2c. flee -> 仅入队 combat-report，绝不入队 threat-resolve，威胁保持待处置
    {
        const dom = createDomEnv();
        const store = createDraftsStore({ indexedDB: null });
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: store, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('flee', { threatId: 'thr_flee_1' }));
        assert.equal(opened.ok, true);
        driveSessionToOutcome(opened.session, 'flee');
        const fin = await opened.session.finish();
        assert.equal(fin.ok, true);
        const loaded = await store.load(scope);
        const ops = loaded.draft.items.map((it) => it.op);
        assert.equal(ops.length, 1, 'flee must only enqueue combat-report');
        assert.equal(ops[0].op, 'combat-report');
        assert.equal(ops[0].outcome, 'flee');
        host.destroy();
        dom.window.close();
    }

    // 2d. threat-resolve 入队返回 ok:false -> 回滚 combat-report、进入 send-failed，且重试不重复记账
    {
        const dom = createDomEnv();
        const baseStore = createDraftsStore({ indexedDB: null });
        let failThreatOnce = true;
        const wrappedStore = {
            enqueueOp: async (sc, op, meta) => {
                if (op?.op === 'threat-resolve' && failThreatOnce) {
                    failThreatOnce = false;
                    return { ok: false, reason: 'draft-write-failed', message: 'disk-full' };
                }
                return baseStore.enqueueOp(sc, op, meta);
            },
            removeOp: (sc, id) => baseStore.removeOp(sc, id),
            load: (sc) => baseStore.load(sc),
        };
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: wrappedStore, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('victory', { threatId: 'thr_rollback_1' }));
        driveSessionToOutcome(opened.session, 'victory');

        const fin1 = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(fin1.ok, false);
        assert.equal(fin1.reason, 'draft-write-failed');
        assert.equal(opened.session.state().status, 'send-failed', 'session must enter send-failed when threat-resolve returns ok:false');
        const afterFail = await baseStore.load(scope);
        assert.equal(afterFail.draft.items.length, 0, 'combat-report must be rolled back with zero half-committed draft left');

        // 恢复后重试 finish()：两条 op 完整入队且无重复
        const fin2 = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(fin2.ok, true);
        assert.equal(opened.session.state().status, 'done');
        const afterRetry = await baseStore.load(scope);
        assert.deepEqual(
            afterRetry.draft.items.map((it) => it.op.op),
            ['combat-report', 'threat-resolve'],
            'retry after rollback must enqueue exactly one combat-report and one threat-resolve',
        );
        host.destroy();
        dom.window.close();
    }

    // 2e. threat-resolve 抛异常 -> 同样回滚 combat-report 并进入 send-failed
    {
        const dom = createDomEnv();
        const baseStore = createDraftsStore({ indexedDB: null });
        const throwingStore = {
            enqueueOp: async (sc, op, meta) => {
                if (op?.op === 'threat-resolve') {
                    throw new Error('idb-transaction-aborted');
                }
                return baseStore.enqueueOp(sc, op, meta);
            },
            removeOp: (sc, id) => baseStore.removeOp(sc, id),
        };
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: throwingStore, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('victory', { threatId: 'thr_throw_1' }));
        driveSessionToOutcome(opened.session, 'victory');

        const fin = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(fin.ok, false);
        assert.equal(opened.session.state().status, 'send-failed', 'session must enter send-failed when threat-resolve throws');
        const loaded = await baseStore.load(scope);
        assert.equal(loaded.draft.items.length, 0, 'combat-report must be rolled back when threat-resolve throws');
        host.destroy();
        dom.window.close();
    }
});

// ---------------------------------------------------------------------------
// 3. survival-combat-host 携 incidentId：仅胜平息，败/逃严禁 suppressed 倒涨士气
// ---------------------------------------------------------------------------
test('survival-combat-host with incidentId: only victory enqueues incident-resolve(combat-victory); defeat and flee keep incident active without +5 morale', async () => {
    const cfg = getSampleConfig();
    const scope = { sessionId: 'sess-inc-host', branchId: 'main', headTurnId: 't-1' };

    // 3a. victory -> combat-report + incident-resolve(combat-victory)
    {
        const dom = createDomEnv();
        const store = createDraftsStore({ indexedDB: null });
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: store, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('victory', { kind: 'incident', incidentId: 'inc_revolt_1' }));
        driveSessionToOutcome(opened.session, 'victory');
        const fin = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(fin.ok, true);
        const ops = (await store.load(scope)).draft.items.map((it) => it.op);
        assert.equal(ops.length, 2);
        assert.equal(ops[0].op, 'combat-report');
        assert.deepEqual(ops[1], { v: 1, op: 'incident-resolve', incidentId: 'inc_revolt_1', resolution: 'combat-victory' });

        const incState = { camp: { morale: 40, incidents: [{ id: 'inc_revolt_1', status: 'active' }] } };
        const applied = applyIncidentResolveOp(incState, cfg, ops[1]);
        assert.equal(applied.ok, true);
        assert.equal(incState.camp.incidents[0].status, 'resolved');
        assert.equal(incState.camp.morale, 48, 'combat-victory grants +8 morale');
        host.destroy();
        dom.window.close();
    }

    // 3b. defeat & flee -> 严禁入队 incident-resolve，危机保持 active 且士气不变
    for (const outcome of ['defeat', 'flee']) {
        const dom = createDomEnv();
        const store = createDraftsStore({ indexedDB: null });
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: store, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts(outcome, { kind: 'incident', incidentId: `inc_${outcome}_1` }));
        driveSessionToOutcome(opened.session, outcome);
        const fin = await opened.session.finish();
        assert.equal(fin.ok, true);
        const ops = (await store.load(scope)).draft.items.map((it) => it.op);
        assert.equal(ops.length, 1, `incident ${outcome} must NOT enqueue incident-resolve`);
        assert.equal(ops[0].op, 'combat-report');
        assert.equal(ops[0].outcome, outcome);
        host.destroy();
        dom.window.close();
    }

    // 3c. incident-resolve 入队失败 -> 回滚 combat-report 并进入 send-failed
    {
        const dom = createDomEnv();
        const baseStore = createDraftsStore({ indexedDB: null });
        const failingStore = {
            enqueueOp: async (sc, op, meta) => {
                if (op?.op === 'incident-resolve') {
                    return { ok: false, reason: 'incident-write-failed', message: 'write-err' };
                }
                return baseStore.enqueueOp(sc, op, meta);
            },
            removeOp: (sc, id) => baseStore.removeOp(sc, id),
        };
        const host = createSurvivalCombatHost({ global: dom.window, draftsStore: failingStore, getScope: async () => scope });
        const opened = await host.open(makeCombatOpenOpts('victory', { kind: 'incident', incidentId: 'inc_fail_1' }));
        driveSessionToOutcome(opened.session, 'victory');
        const fin = await opened.session.finish({ allowIncompleteFlip: true });
        assert.equal(fin.ok, false);
        assert.equal(opened.session.state().status, 'send-failed');
        assert.equal((await baseStore.load(scope)).draft.items.length, 0, 'combat-report must be rolled back on incident-resolve failure');
        host.destroy();
        dom.window.close();
    }
});

// ---------------------------------------------------------------------------
// 4. createCampPanel 真实联动：战斗威胁战报弹层、防重/不回放/check过滤、弹层队列与 GAME OVER 串行、跨聊天清理、fight-threat-combat 物化
// ---------------------------------------------------------------------------
test('createCampPanel: combat threat outcome modal, dedup/no-replay/check-filter, modal queue before GAME OVER, cross-chat cleanup, and fight-threat-combat materialization', async () => {
    const cfg = getSampleConfig();

    // 4a. 首次加载已有已结算战斗威胁时不回放；后续新战斗胜/负弹战报；二次 refresh 不重复弹；mode:'check' 不重复弹
    {
        const dom = createDomEnv();
        const { t1, state } = buildBaseCampState(cfg, 'sess-panel-a');
        state.threat.lastResolution = {
            id: 'thr_hist_0',
            archetype: 'zombie_horde',
            title: '历史旧尸潮',
            mode: 'combat-victory',
            resolvedDay: 1,
            intelLevel: 3,
            advantageMode: 'advantage',
            checkResult: { tier: 'perfect_counter', tierLabel: '设伏全歼（大成功）' },
            damagedLots: [],
            homesteadNotes: [],
            resourceDeltas: { scrap: 6 },
            moraleDelta: 6,
            wounds: [],
        };
        let currentState = structuredClone(state);
        let currentScope = { sessionId: 'sess-panel-a', branchId: 'main', headTurnId: 't-1' };

        const panel = createCampPanel({
            global: dom.window,
            reportStampTiming: { closeDelayMs: 10, finishDelayMs: 25 },
            replayCampWithDrafts: async () => ({
                ok: true,
                config: cfg,
                authoritative: currentState,
                preview: currentState,
                scope: currentScope,
                snapshot: { status: 'published', turns: [t1] },
                pendingItems: [],
            }),
        });

        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.equal(
            root.querySelector('[data-camp-event-outcome-modal="1"]'),
            null,
            'initial open with pre-existing combat lastResolution must NOT replay old modal',
        );

        // 新战斗型威胁胜利结算 -> refresh() 弹出 buildThreatOutcomeModal（含「本场结算：」和「亲率迎战」）
        currentState = structuredClone(currentState);
        currentState.threat.lastResolution = {
            id: 'thr_combat_win_1',
            archetype: 'zombie_horde',
            title: '东路游荡尸潮',
            mode: 'combat-victory',
            resolvedDay: 2,
            intelLevel: 3,
            advantageMode: 'advantage',
            checkResult: { tier: 'perfect_counter', tierLabel: '设伏全歼（大成功）' },
            damagedLots: [],
            homesteadNotes: [],
            resourceDeltas: { scrap: 6, wood: 4 },
            moraleDelta: 6,
            wounds: [],
        };
        await panel.refresh();
        let modal = root.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(modal, 'combat-victory refresh must show threat outcome modal');
        assert.ok(modal.textContent.includes('东路游荡尸潮'));
        assert.ok(modal.textContent.includes('亲率迎战'));
        assert.ok(modal.textContent.includes('本场结算：'), 'outcome modal must include ledger line 本场结算：');

        // 关闭后二次 refresh() 不重复弹（f3266924 起战报按钮采用异步盖章动效关闭）
        const closeWinBtn = root.querySelector('[data-camp-action="close-event-outcome"]');
        closeWinBtn.click();
        assert.equal(closeWinBtn.classList.contains('is-stamping'), true, 'clicking outcome stamp button must trigger stamp animation');
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(root.querySelector('[data-camp-event-outcome-modal="1"]'), null);
        await panel.refresh();
        assert.equal(root.querySelector('[data-camp-event-outcome-modal="1"]'), null, 'second refresh with same lastResolution must not re-open modal');

        // 新战斗型威胁失利结算 -> 弹出「迎战失利」战报
        currentState = structuredClone(currentState);
        currentState.threat.lastResolution = {
            id: 'thr_combat_loss_2',
            archetype: 'raider_ambush',
            title: '铁锈帮夜袭队',
            mode: 'combat-defeat',
            resolvedDay: 3,
            intelLevel: 1,
            advantageMode: 'disadvantage',
            checkResult: { tier: 'catastrophic_collapse', tierLabel: '战败溃防（大失败）' },
            damagedLots: [{ lotId: 'lot-1a', label: '东侧外环', loss: 52, durability: 48 }],
            homesteadNotes: [],
            resourceDeltas: { food: -7, scrap: -5 },
            moraleDelta: -14,
            wounds: [],
        };
        await panel.refresh();
        modal = root.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(modal, 'combat-defeat refresh must show threat outcome modal');
        assert.ok(modal.textContent.includes('铁锈帮夜袭队'));
        assert.ok(modal.textContent.includes('迎战失利'));
        assert.ok(modal.textContent.includes('本场结算：'));
        const closeLossBtn = root.querySelector('[data-camp-action="close-event-outcome"]');
        closeLossBtn.click();
        assert.equal(closeLossBtn.classList.contains('is-stamping'), true);
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(root.querySelector('[data-camp-event-outcome-modal="1"]'), null);

        // mode: 'check' 的威胁结算不应在 refresh() 中重复弹
        currentState = structuredClone(currentState);
        currentState.threat.lastResolution = {
            id: 'thr_check_3',
            archetype: 'acid_rain',
            title: '腐蚀酸雨',
            mode: 'check',
            resolvedDay: 4,
            intelLevel: 2,
            advantageMode: 'normal',
            checkResult: { tier: 'clean_hold', tierLabel: '稳妥化解（成功）' },
            damagedLots: [],
            homesteadNotes: [],
            resourceDeltas: {},
            moraleDelta: 2,
            wounds: [],
        };
        await panel.refresh();
        assert.equal(root.querySelector('[data-camp-event-outcome-modal="1"]'), null, 'mode:check resolution must not auto-pop via refresh()');

        panel.destroy();
        dom.window.close();
    }

    // 4b. 结果弹层队列 + GAME OVER 串行（所有排队战报关闭后才出 GAME OVER）+ 面板关闭后换聊天清理不串台
    {
        const dom = createDomEnv();
        const { t1, state } = buildBaseCampState(cfg, 'sess-queue-1');
        state.raids = {
            byId: {
                raid_1: {
                    id: 'raid_1',
                    title: '外墙掠夺袭击',
                    status: 'in-combat',
                    mode: 'fight-in-person',
                },
            },
            history: [],
            ops: [],
        };
        let currentState = structuredClone(state);
        let currentScope = { sessionId: 'sess-queue-1', branchId: 'main', headTurnId: 't-1' };

        const panel = createCampPanel({
            global: dom.window,
            reportStampTiming: { closeDelayMs: 10, finishDelayMs: 25 },
            replayCampWithDrafts: async () => ({
                ok: true,
                config: cfg,
                authoritative: currentState,
                preview: currentState,
                scope: currentScope,
                snapshot: { status: 'published', turns: [t1] },
                pendingItems: [],
            }),
        });

        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 先展示一条前置结果弹层
        panel.showEventOutcomeModal({
            kind: 'event',
            title: '前置处置战报',
            badgeLabel: '处置落定',
            badgeTone: 'good',
            outcomeText: '第一条结果正在阅读中。',
            detailLines: ['前置明细'],
        });
        assert.ok(root.querySelector('[data-camp-event-outcome-modal="1"]')?.textContent.includes('前置处置战报'));

        // 同时结算亲自迎战袭击 + 战斗威胁 + 触发 GAME OVER -> 两条新战报都进入队列，且 GAME OVER 被延后
        currentState = structuredClone(currentState);
        currentState.raids.byId.raid_1 = {
            id: 'raid_1',
            title: '外墙掠夺袭击',
            status: 'resolved',
            mode: 'fight-in-person',
            outcome: 'repelled',
            resourceDeltas: { scrap: 5 },
            moraleDelta: 4,
            wounds: [],
            deaths: [],
        };
        currentState.threat.lastResolution = {
            id: 'thr_queue_2',
            archetype: 'mutant_beasts',
            title: '腐狼夜袭',
            mode: 'combat-defeat',
            resolvedDay: 2,
            intelLevel: 0,
            advantageMode: 'disadvantage',
            checkResult: { tier: 'catastrophic_collapse', tierLabel: '战败溃防（大失败）' },
            damagedLots: [],
            homesteadNotes: [],
            resourceDeltas: { food: -7 },
            moraleDelta: -14,
            wounds: [],
        };
        currentState.camp.gameOver = {
            day: 2,
            reason: '营地全员失陷',
            cause: 'collapse',
        };
        await panel.refresh();

        // 第 1 层：仍显示前置处置战报，GAME OVER 尚未出现
        assert.ok(root.querySelector('[data-camp-event-outcome-modal="1"]')?.textContent.includes('前置处置战报'));
        assert.equal(root.querySelector('[data-camp-gameover-modal="1"]'), null, 'GAME OVER must wait behind first outcome modal');

        // 关闭第 1 层 -> 自动弹出队列中的袭击亲自迎战战报（不降级 toast），GAME OVER 仍被阻塞
        const closeFirstBtn = root.querySelector('[data-camp-action="close-event-outcome"]');
        closeFirstBtn.click();
        assert.equal(closeFirstBtn.classList.contains('is-stamping'), true);
        await new Promise((r) => setTimeout(r, 40));
        assert.ok(root.querySelector('[data-camp-event-outcome-modal="1"]')?.textContent.includes('外墙掠夺袭击'));
        assert.equal(root.querySelector('[data-camp-gameover-modal="1"]'), null, 'GAME OVER must wait behind queued raid outcome modal');

        // 关闭第 2 层（点遮罩） -> 自动弹出队列中的战斗威胁战报，GAME OVER 仍被阻塞
        root.querySelector('[data-camp-event-outcome-modal="1"]').click();
        const thirdModal = root.querySelector('[data-camp-event-outcome-modal="1"]');
        assert.ok(thirdModal && thirdModal.textContent.includes('腐狼夜袭'));
        assert.ok(thirdModal.textContent.includes('本场结算：'));
        assert.equal(root.querySelector('[data-camp-gameover-modal="1"]'), null, 'GAME OVER must wait behind queued threat outcome modal');

        // 关闭最后一条结果弹层 -> 队列清空，GAME OVER 此时才出现
        const closeLastBtn = root.querySelector('[data-camp-action="close-event-outcome"]');
        closeLastBtn.click();
        assert.equal(closeLastBtn.classList.contains('is-stamping'), true);
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(root.querySelector('[data-camp-event-outcome-modal="1"]'), null);
        assert.ok(root.querySelector('[data-camp-gameover-modal="1"]'), 'GAME OVER must appear after all queued outcome modals are dismissed');

        // 验证面板关闭后换聊天（sessionId 变化）refresh() 清空上一个聊天的残留战报与队列，不串台
        currentState.camp.gameOver = null;
        panel.showEventOutcomeModal({
            kind: 'event',
            title: '旧聊天残留战报A',
            badgeLabel: '旧战报',
            badgeTone: 'accent',
            outcomeText: '属于聊天1',
        });
        // 再制造一条排队的旧战报（模拟未关闭时又有战报入队）
        currentState = structuredClone(currentState);
        currentState.threat.lastResolution = {
            id: 'thr_old_chat_queued',
            archetype: 'zombie_horde',
            title: '旧聊天排队战报B',
            mode: 'combat-victory',
            resolvedDay: 3,
            intelLevel: 2,
            advantageMode: 'normal',
            checkResult: { tier: 'clean_hold', tierLabel: '击退强敌（胜利）' },
            damagedLots: [],
            homesteadNotes: [],
            resourceDeltas: {},
            moraleDelta: 2,
            wounds: [],
        };
        await panel.refresh();
        panel.close();

        // 切到新聊天 sessionId 并 refresh()
        const { state: chat2State } = buildBaseCampState(cfg, 'sess-queue-2');
        currentState = structuredClone(chat2State);
        currentScope = { sessionId: 'sess-queue-2', branchId: 'main', headTurnId: 't-1' };
        await panel.refresh();

        // 重新打开新聊天面板：严禁残留旧聊天的战报 A 或排队战报 B
        await panel.open({ primaryMode: true });
        assert.equal(
            root.querySelector('[data-camp-event-outcome-modal="1"]'),
            null,
            'switching chat session while panel is closed must clear stale outcome modals and queue',
        );

        panel.destroy();
        dom.window.close();
    }

    // 4c. fight-threat-combat：当 threat.active 尚未物化时自动调用 threat-plan 物化并启动本地战斗
    {
        const dom = createDomEnv();
        const { t1, state } = buildBaseCampState(cfg, 'sess-materialize');
        state.threat.active = null;
        const enqueuedOps = [];
        let startedCombatPayload = null;
        let currentState = structuredClone(state);
        const scope = { sessionId: 'sess-materialize', branchId: 'main', headTurnId: 't-1' };

        const draftsStore = {
            async enqueueOp(_sc, op) {
                enqueuedOps.push(op);
                if (op?.op === 'threat-plan') {
                    currentState = structuredClone(currentState);
                    currentState.threat.active = {
                        id: op.threatId,
                        archetype: op.archetype,
                        title: op.title,
                        status: 'arrived',
                        intelLevel: 1,
                        maxIntel: op.maxIntel || 3,
                        countdownSlots: 0,
                        totalSlots: op.countdownSlots || 4,
                        severity: op.severity || 22,
                        counterIds: op.counterIds || [],
                        targetLots: op.targetLots || [],
                        isCombatThreat: true,
                        cluesFound: [],
                    };
                }
                return { ok: true, id: `d_${enqueuedOps.length}` };
            },
        };

        const panel = createCampPanel({
            global: dom.window,
            draftsStore,
            replayCampWithDrafts: async () => ({
                ok: true,
                config: cfg,
                authoritative: currentState,
                preview: currentState,
                scope,
                snapshot: { status: 'published', turns: [t1] },
                pendingItems: [],
            }),
            onStartLocalCombat: async (payload) => {
                startedCombatPayload = payload;
                return { ok: true };
            },
        });

        await panel.open({ primaryMode: true });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        // 注入一个触发 fight-threat-combat 的按钮（模拟威胁抽屉或顶条按钮点击时预览态尚未物化 threat.active）
        const triggerBtn = dom.window.document.createElement('button');
        triggerBtn.setAttribute('data-camp-action', 'fight-threat-combat');
        root.appendChild(triggerBtn);
        triggerBtn.click();
        await new Promise((r) => setTimeout(r, 25));

        assert.ok(
            enqueuedOps.some((op) => op.op === 'threat-plan'),
            'fight-threat-combat must materialize missing threat plan via threat-plan op',
        );
        assert.ok(startedCombatPayload, 'fight-threat-combat must launch local combat after materializing active threat');
        assert.equal(startedCombatPayload.threatId, currentState.threat.active.id);

        panel.destroy();
        dom.window.close();
    }
});
