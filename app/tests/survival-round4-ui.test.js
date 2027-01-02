import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { EDICT_VITALS_MODIFIERS } from '../src/survival/day-settle.js';
import {
    buildCampSchedulePreview,
    createCampPanel,
    describeDailyNetAttributions,
    describeDeathCause,
    describeDeepRestRecovery,
    describeGameOverReason,
    formatDailyDelta,
    formatEventWindowRemainText,
    formatStockInteger,
    getMoraleCollapseGraceInfo,
    normalizeDrawerTab,
    shouldTriggerThreatArrivalModal,
} from '../src/visual/survival/camp-panel.js';
import { renderRingMapHtml, resolvePinEdgePlacement } from '../src/visual/survival/camp-panel-map.js';
import { CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makePanelHarness(cfg, {
    initialOps = [],
    mutatePreview = null,
    onStartLocalCombat = null,
    onOpenReader = null,
    sessionId = 'sess-r4-ui',
} = {}) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const draftsStore = createDraftsStore({ indexedDB: null });
    const scope = { sessionId, branchId: 'main', headTurnId: 't-1' };
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-r4-init',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'r4-ui-seed' },
                ...initialOps,
            ],
        }).block,
        body: '营火点亮，据点初成。',
    };

    const replayCampWithDrafts = async () => {
        const draftRes = await draftsStore.load(scope);
        const pendingItems = draftRes?.draft?.items || [];
        const authoritative = replayJournal([t1], cfg, { sessionId });
        const draftTurn = pendingItems.length
            ? {
                turnId: 't-draft',
                parentTurnId: 't-1',
                ordinal: 2,
                input: formatTurnBlock({
                    batchId: 'b-r4-draft',
                    ops: pendingItems.map((it) => it.op),
                }).block,
                body: '',
            }
            : null;
        const preview = draftTurn
            ? replayJournal([t1, draftTurn], cfg, { sessionId })
            : structuredClone(authoritative);
        if (typeof mutatePreview === 'function') {
            mutatePreview(preview, authoritative, pendingItems);
        }
        return {
            ok: true,
            scope,
            config: cfg,
            authoritative,
            preview,
            pendingItems,
            pendingRejected: [],
            snapshot: { status: 'published', headTurnId: 't-1', turns: [t1] },
        };
    };

    const panel = createCampPanel({
        global: dom.window,
        draftsStore,
        replayCampWithDrafts,
        onStartLocalCombat,
        onOpenReader,
    });

    return { dom, draftsStore, scope, panel };
}

test('R4-UI-1: Game Over English enum mapping (describeDeathCause, describeGameOverReason, modal zero English leak)', async () => {
    assert.equal(describeDeathCause('morale-collapse').gameOverTitle, '人心涣散 · 避难所瓦解');
    assert.equal(describeDeathCause('all-dead').gameOverTitle, '全员覆没 · 避难所终结');
    assert.equal(describeDeathCause('all-survivors-dead').gameOverCause, '据点全员覆没，无人生还');
    assert.equal(describeDeathCause('protagonist-dead').gameOverTitle, '营长倒下 · 避难所失守');
    assert.equal(describeDeathCause('raid-destroyed').gameOverTitle, '防线失守 · 避难所沦陷');

    assert.match(describeGameOverReason('morale-collapse'), /士气彻底溃散/);
    assert.match(describeGameOverReason('all-dead'), /全员覆没/);
    assert.match(describeGameOverReason('shortage', 'water'), /断水/);
    assert.equal(describeGameOverReason('营地全员失陷'), '营地全员失陷');
    const unknownFallback = describeGameOverReason('mystery-fatal-enum-404');
    assert.equal(/[a-zA-Z]/.test(unknownFallback), false, 'unknown English enum must never leak');
    assert.ok(unknownFallback.length >= 10);

    const cfg = getConfig();
    for (const rawReason of ['morale-collapse', 'all-dead', 'unknown-internal-code']) {
        const { dom, panel } = makePanelHarness(cfg, {
            mutatePreview: (preview) => {
                preview.camp.gameOver = { day: 6, reason: rawReason };
            },
        });
        try {
            await panel.open();
            const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
            const goModal = root.querySelector('[data-camp-gameover-modal="1"]');
            assert.ok(goModal, `game over modal should render for ${rawReason}`);
            const summaryText = goModal.querySelector('[data-gameover-summary="1"]')?.textContent || '';
            assert.equal(summaryText.includes(rawReason), false, `must not leak raw English enum ${rawReason}`);
            assert.equal(/[a-z]{3,}/i.test(summaryText), false, `summary must be natural Chinese without English tokens: ${summaryText}`);
        } finally {
            panel.destroy();
            dom.window.close();
        }
    }
});

test('R4-UI-2: Deep rest +6h shortcuts in dock, survivors tab, and edicts drawer restore vitals and obey arrived-threat confirmation', async () => {
    const cfg = getConfig();
    const withBed = describeDeepRestRecovery({ memberCount: 2, beds: 3, resources: { food: 10, water: 10 } });
    assert.equal(withBed.staminaGain, 16);
    assert.equal(withBed.energyGain, 14);
    assert.ok(withBed.shortHint.includes('有床位'));

    const noBed = describeDeepRestRecovery({ memberCount: 3, beds: 2, resources: { food: 10, water: 10 } });
    assert.equal(noBed.staminaGain, 10);
    assert.equal(noBed.energyGain, 9);

    const shortageRest = describeDeepRestRecovery({ memberCount: 2, beds: 2, resources: { food: 0, water: 10 } });
    assert.equal(shortageRest.staminaGain, 11);
    assert.equal(shortageRest.energyGain, 10);

    const { dom, draftsStore, scope, panel } = makePanelHarness(cfg, {
        mutatePreview: (preview, _auth, pendingItems) => {
            // 仅在尚未休整前压低主角体精，便于验证实跑 clock 深休整恢复
            if (pendingItems.length === 0 && preview.survivors?.byId?.lead) {
                preview.survivors.byId.lead.stamina = 40;
                preview.survivors.byId.lead.energy = 40;
            }
            preview.camp.beds = Math.max(preview.camp.beds, preview.camp.memberCount);
            preview.camp.resources.food = 20;
            preview.camp.resources.water = 20;
        },
    });
    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 1. 底栏存在深休整 +6h 入口并展示体/精恢复加成
        const dockRestBtn = root.querySelector('[data-deep-rest-btn="dock"]');
        assert.ok(dockRestBtn, 'dock deep rest button renders');
        assert.equal(dockRestBtn.getAttribute('data-camp-action'), 'clock-advance');
        assert.equal(dockRestBtn.getAttribute('data-steps'), '1');
        assert.match(dockRestBtn.getAttribute('data-reason') || '', /休整/);
        assert.ok(dockRestBtn.textContent.includes('体+16/精+14'));

        // 2. 独立法令抽屉及抽屉内冗余深休整卡已移除；成员页签保留深休整 +6h 快捷入口
        assert.equal(root.querySelector('[data-drawer="edicts"]'), null, 'edicts drawer button removed');
        assert.equal(root.querySelector('[data-camp-deep-rest-section="drawer"]'), null, 'redundant drawer deep rest card removed');

        root.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
        await new Promise((r) => setTimeout(r, 15));
        const survRestBtn = root.querySelector('[data-deep-rest-btn="survivors"]');
        assert.ok(survRestBtn, 'survivors tab renders deep rest shortcut');

        // 3. 点击深休整派发 clock op（reason 含「休整」）
        survRestBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        const loaded = await draftsStore.load(scope);
        const clockOp = loaded.draft?.items?.find((it) => it.op?.op === 'clock');
        assert.ok(clockOp, 'deep rest enqueues clock op');
        assert.equal(clockOp.op.advance, 1);
        assert.match(clockOp.op.reason, /休整/);
    } finally {
        panel.destroy();
        dom.window.close();
    }

    // 4. 威胁抵近时底栏深休整复用二次确认保护
    const { dom: domW, draftsStore: dsW, scope: scW, panel: panelW } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.threat = {
                active: {
                    id: 'thr_rest_warn',
                    title: '酸雨压境',
                    omen: '酸云翻涌',
                    severity: 20,
                    intelLevel: 1,
                    maxIntel: 3,
                    countdownSlots: 0,
                    status: 'arrived',
                    isCombatThreat: false,
                    cluesFound: [],
                },
                history: [],
            };
        },
    });
    try {
        await panelW.open();
        const rootW = domW.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        // 先通过左下「暂缓整备」关闭自动弹出的迎战大弹窗
        rootW.querySelector('[data-camp-action="defer-threat-arrival-modal"]')?.click();
        const dockBtn = rootW.querySelector('[data-deep-rest-btn="dock"]');
        assert.ok(dockBtn);
        assert.equal(dockBtn.getAttribute('data-threat-arrived-warn'), '1');
        dockBtn.click();
        await new Promise((r) => setTimeout(r, 15));
        assert.deepEqual((await dsW.load(scW)).draft.items.map(item => item.op),
            [{ v: 1, op: 'clock-mode', mode: 'minute' }], 'first click during arrived threat only arms confirmation');
        assert.ok(rootW.querySelector('[data-deep-rest-btn="dock"]').textContent.includes('确认深休整'));
    } finally {
        panelW.destroy();
        domW.window.close();
    }
});

test('R4-UI-3: Morale collapse grace countdown alert auto-clears at >=10, and daily settle shows collapseWarning, transitionNote, overworkWarnings', async () => {
    const cfg = getConfig();
    assert.ok(getMoraleCollapseGraceInfo({ collapseGraceDay: 4, morale: 5 }));
    assert.equal(getMoraleCollapseGraceInfo({ collapseGraceDay: 4, morale: 10 }), null, 'morale >= 10 clears grace alert');

    let currentMorale = 0;
    const { dom, panel } = makePanelHarness(cfg, {
        initialOps: [{ v: 1, op: 'clock', advance: 3, reason: '至夜晚' }],
        mutatePreview: (preview) => {
            preview.camp.morale = currentMorale;
            preview.camp.collapseGraceDay = currentMorale < 10 ? 2 : null;
            if (preview.clock.day === 2 && Array.isArray(preview.dayReports) && preview.dayReports.length > 0) {
                const rep = preview.dayReports[preview.dayReports.length - 1];
                rep.morale = {
                    ...(rep.morale || {}),
                    before: 8,
                    after: 0,
                    delta: -8,
                    collapseWarning: '士气归零 · 濒临瓦解，明日结算前拉回至 ≥10 可稳住局势',
                };
                rep.build = {
                    completed: [{
                        lotId: 'lot-1a',
                        buildingId: 'well',
                        level: 1,
                        transitionNote: '【集水井 Lv.1】已竣工，林野已自动转入值守。',
                    }],
                };
                rep.injury = {
                    ...(rep.injury || {}),
                    overworkWarnings: [{ survivorId: 'lead', name: '林野', stamina: 0, energy: 0 }],
                    exhaustedNames: ['林野'],
                    deaths: [],
                    worsened: [],
                    byMember: [],
                    healed: [],
                };
            }
        },
    });
    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(root.querySelector('[data-camp-collapse-alert="1"]'), 'urgent alert shows collapse grace countdown');
        assert.equal(root.querySelector('[data-camp-metric="morale"]')?.getAttribute('data-collapse-grace'), '1');
        assert.ok(root.querySelector('[data-camp-morale-grace-tag="1"]'), 'HUD morale chip shows grace tag');

        // 将士气拉回至 10 以上 -> 警示自动消除
        currentMorale = 12;
        await panel.refresh();
        assert.equal(root.querySelector('[data-camp-collapse-alert="1"]'), null, 'collapse alert clears once morale >= 10');
        assert.equal(root.querySelector('[data-camp-morale-grace-tag="1"]'), null);

        // 跨日触发黎明简报 -> 展示 collapseWarning、transitionNote、overworkWarnings
        currentMorale = 0;
        root.querySelector('.igs-camp-header-actions [data-camp-action="clock-advance"][data-steps="1"]').click();
        await new Promise((r) => setTimeout(r, 25));
        const dailyModal = root.querySelector('[data-camp-daily-report-modal="1"]');
        assert.ok(dailyModal, 'daily settle modal renders on day crossover');
        assert.ok(dailyModal.querySelector('[data-daily-collapse-warning="1"]'), 'daily modal shows collapseWarning');
        assert.ok(dailyModal.textContent.includes('【集水井 Lv.1】已竣工，林野已自动转入值守。'), 'daily modal shows transitionNote');
        assert.ok(dailyModal.querySelector('[data-daily-overwork-warning="1"]'), 'daily modal shows overworkWarnings');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('R4-UI-4: Morning event auto-popup deduplicates per eventId+day, obeys priority, and both oil & desk maps render cold-pulse bubbles with 2-day window', async () => {
    const cfg = getConfig();
    assert.equal(formatEventWindowRemainText({ expiresDay: 3 }, 2).label, '剩余 2 天');
    assert.equal(formatEventWindowRemainText({ expiresDay: 2 }, 2).label, '今日截止');

    // 1. 油画实景与布防图纸双视角均渲染事件气泡与 2 天窗口标识 + 冷灰微光脉冲
    const sampleState = replayJournal([{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-map',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'map-ev' }],
        }).block,
        body: '',
    }], cfg, { sessionId: 'sess-map-ev' });
    const ev = {
        id: 'ev_morning_1',
        title: '雾中拾荒客',
        badgeLabel: '拾荒客来访',
        summary: '清晨雾里走来一名背着油布包的拾荒客。',
        kind: 'npc_visit',
        autoPopup: true,
        status: 'active',
        day: 1,
        expiresDay: 2,
        xPct: 48,
        yPct: 42,
    };
    const oilHtml = renderRingMapHtml({
        camp: sampleState.camp,
        config: cfg,
        survivors: sampleState.survivors,
        clock: { day: 1, slotIndex: 0 },
        specialEvents: [ev],
        viewMode: 'oil',
    });
    const deskHtml = renderRingMapHtml({
        camp: sampleState.camp,
        config: cfg,
        survivors: sampleState.survivors,
        clock: { day: 1, slotIndex: 0 },
        specialEvents: [ev],
        viewMode: 'desk',
    });
    assert.match(oilHtml, /igs-iso-event-bubble[\s\S]*data-cold-pulse="1"/, 'oil view renders cold-pulse event bubble');
    assert.match(deskHtml, /igs-iso-event-bubble[\s\S]*data-cold-pulse="1"/, 'desk view ALSO renders cold-pulse event bubble');
    assert.ok(oilHtml.includes('剩余 2 天') && deskHtml.includes('剩余 2 天'), 'both views display 2-day window countdown');
    assert.ok(CAMP_PANEL_CSS.includes('@keyframes igsEventColdPulse'), 'CSS defines restrained cold-pulse animation');
    assert.ok(CAMP_PANEL_CSS.includes('border: 0; outline: none;'), 'CSS enforces borderless rule');

    // 2. 清晨自动弹出 + 同日关闭后不再反复打扰
    const { dom, panel } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.events = { byId: { [ev.id]: { ...ev } } };
        },
    });
    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const evModal = root.querySelector('[data-camp-event-modal="1"]');
        assert.ok(evModal, 'opening camp with pending special event auto-pops modal');
        assert.equal(evModal.querySelector('[data-event-window-tag="1"]')?.textContent, '剩余 2 天');
        assert.equal(/(?:AI|秒进|推演|预选项|弹窗)/.test(evModal.textContent || ''), false, 'modal stays diegetic');

        // 手动关闭后，同日 refresh 不再反复自动弹出
        root.querySelector('[data-camp-action="close-special-event"]').click();
        assert.equal(root.querySelector('[data-camp-event-modal="1"]'), null);
        await panel.refresh();
        assert.equal(root.querySelector('[data-camp-event-modal="1"]'), null, 'dismissed event does not re-pop on same day');
    } finally {
        panel.destroy();
        dom.window.close();
    }

    // 3. 优先级：威胁迎战大弹窗 > 清晨事件自动弹窗
    const { dom: domP, panel: panelP } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.events = { byId: { [ev.id]: { ...ev } } };
            preview.threat = {
                active: {
                    id: 'thr_prio_1',
                    title: '铁锈帮突袭队',
                    omen: '引擎轰鸣逼近围墙',
                    severity: 26,
                    intelLevel: 2,
                    maxIntel: 3,
                    countdownSlots: 0,
                    status: 'arrived',
                    isCombatThreat: true,
                    cluesFound: [{ sourceName: '斥候', text: '敌方携燃烧瓶' }],
                },
                history: [],
            };
        },
    });
    try {
        await panelP.open();
        const rootP = domP.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(rootP.querySelector('[data-camp-threat-arrival-modal="1"]'), 'threat arrival modal takes priority over morning event');
        assert.equal(rootP.querySelector('[data-camp-event-modal="1"]'), null, 'morning event waits behind threat arrival modal');
    } finally {
        panelP.destroy();
        domP.window.close();
    }
});

test('R4-UI-5: Day 14 / arrived threat strong engagement big modal shows forecast, combat launch, and defer to prep drawer', async () => {
    const cfg = getConfig();
    const combatCalls = [];
    const { dom, panel } = makePanelHarness(cfg, {
        onStartLocalCombat: async (payload) => { combatCalls.push(payload); },
        mutatePreview: (preview) => {
            preview.clock.day = 14;
            preview.camp.defense = 18;
            preview.threat = {
                active: {
                    id: 'thr_day14',
                    archetype: 'raider_wave',
                    title: '第14天·铁锈帮主力潮汐',
                    omen: '远方地平线尘烟滚滚，主力车队压境。',
                    severity: 32,
                    intelLevel: 2,
                    maxIntel: 5,
                    countdownSlots: 2,
                    totalSlots: 8,
                    status: 'approaching',
                    isCombatThreat: true,
                    cluesFound: [{ sourceName: '瞭望塔', text: '重装车队正逼近北门' }],
                },
                history: [],
            };
        },
    });
    try {
        assert.ok(
            shouldTriggerThreatArrivalModal(
                { clock: { day: 14 }, threat: { active: { id: 'thr_day14', title: '铁锈帮主力潮汐', countdownSlots: 2, status: 'approaching' } } },
                { arrived: false },
                new Set(),
                's1',
            )?.isDay14Major,
            'Day 14 major threat triggers modal even before countdown hits 0',
        );

        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const modal = root.querySelector('[data-camp-threat-arrival-modal="1"]');
        assert.ok(modal, 'Day 14 threat arrival big modal auto-opens');
        assert.equal(modal.getAttribute('data-day14-major'), '1');
        assert.ok(modal.querySelector('.igs-camp-outcome-modal.igs-report-frosted.igs-threat-arrival-modal'), 'threat modal uses frosted hero dossier layout');
        assert.ok(modal.querySelector('.igs-camp-outcome-hero-img'), 'threat modal renders atmospheric battle hero image');
        assert.ok(modal.textContent.includes('ALERT // DAY-14'), 'threat modal renders ALERT // DAY-XX watermark');
        assert.ok(modal.textContent.includes('⚡ 大潮压境'), 'Day 14 threat shows 大潮压境 red badge');
        assert.equal(modal.querySelector('[data-threat-modal-forecast="1"]'), null, 'threat modal removes cluttered red forecast box');
        assert.equal(modal.querySelector('[data-camp-action="dismiss-threat-arrival-modal"]'), null, 'threat modal removes redundant top-right close button');
        assert.ok(modal.textContent.includes('防线 18'));
        assert.ok(modal.textContent.includes('强度 32'));
        assert.equal(modal.querySelector('[data-camp-action="defer-threat-arrival-modal"]')?.textContent?.trim(), '暂缓整备');
        assert.equal(modal.querySelector('[data-camp-action="resolve-threat-check"]')?.textContent?.trim(), '策略周旋');

        // 点击「⚔️ 迎战」走 onStartLocalCombat 并关闭弹窗
        const combatBtn = modal.querySelector('[data-camp-action="fight-threat-combat"]');
        assert.ok(combatBtn, 'modal offers direct card combat button');
        assert.equal(combatBtn.textContent.trim(), '⚔️ 迎战');
        combatBtn.click();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(combatCalls.length, 1, 'combat button invokes onStartLocalCombat');
        assert.equal(combatCalls[0].threatId, 'thr_day14');
    } finally {
        panel.destroy();
        dom.window.close();
    }

    // 验证「暂缓整备（进入备战抽屉）」关闭大弹窗且切至布防抽屉、同日不再重弹
    const { dom: domD, panel: panelD } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.threat = {
                active: {
                    id: 'thr_defer_1',
                    title: '游荡尸潮',
                    omen: '低吼逼近外围铁丝网',
                    severity: 22,
                    intelLevel: 1,
                    maxIntel: 3,
                    countdownSlots: 0,
                    status: 'arrived',
                    isCombatThreat: true,
                    cluesFound: [],
                },
                history: [],
            };
        },
    });
    try {
        await panelD.open();
        const rootD = domD.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(rootD.querySelector('[data-camp-threat-arrival-modal="1"]'));
        rootD.querySelector('[data-camp-action="defer-threat-arrival-modal"]').click();
        assert.equal(rootD.querySelector('[data-camp-threat-arrival-modal="1"]'), null, 'defer dismisses arrival modal');
        assert.equal(rootD.querySelector('.igs-camp-side-pane')?.getAttribute('data-drawer-tab'), 'threat', 'defer opens threat prep drawer');
        await panelD.refresh();
        assert.equal(rootD.querySelector('[data-camp-threat-arrival-modal="1"]'), null, 'dismissed modal does not re-pop on same day');
    } finally {
        panelD.destroy();
        domD.window.close();
    }
});

test('R4-UI-6: Expedition dual buttons (quick-step / immersive), inline result, combat encounter branch, breakout, and auto-return completion', async () => {
    const cfg = getConfig();
    const destId = cfg.destinations[0].id;
    const combatCalls = [];
    const readerCalls = [];
    const { dom, panel } = makePanelHarness(cfg, {
        initialOps: [
            { v: 1, op: 'expedition-depart', expId: 'exp_r4_1', leader: 'lead', squad: ['lead'], destId },
        ],
        mutatePreview: (preview) => {
            preview.flags = { ...(preview.flags || {}), onboardingGiftClaimed: true };
        },
        onStartLocalCombat: async (payload) => { combatCalls.push(payload); },
        onOpenReader: async (payload) => { readerCalls.push(payload); },
    });
    try {
        await panel.open({ tab: 'expedition' });
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const initExp = panel.getState().lastView?.preview?.expeditions?.byId?.exp_r4_1;
        assert.ok(initExp && Array.isArray(initExp.nodes) && initExp.nodes.length >= 2, 'real expedition generates multi-node route');

        // 1. 双入口：「⚡ 快速检定推进」与「📖 沉浸探索」
        const quickBtn = root.querySelector('[data-camp-action="exp-quick-step"][data-exp-id="exp_r4_1"]');
        const immersiveBtn = root.querySelector('[data-camp-action="command-expedition"][data-exp-id="exp_r4_1"]');
        assert.ok(quickBtn && quickBtn.textContent.includes('快速检定推进'), 'quick-step button renders');
        assert.ok(immersiveBtn && immersiveBtn.textContent.includes('沉浸探索'), 'immersive exploration button renders');

        // 2. 逐步快速检定推进，验证单步结果卡片、遇敌双分支（进卡牌战 + 强行突围）及终点自动归队复岗
        let sawNormalStepResult = false;
        let sawCombatBranch = false;
        let safetySteps = 0;
        while (safetySteps < 12) {
            safetySteps += 1;
            const doneNow = root.querySelector('[data-exp-quick-completed="1"]');
            if (doneNow) break;

            const combatBranch = root.querySelector('[data-exp-combat-branch="1"]');
            if (combatBranch) {
                sawCombatBranch = true;
                const combatBtn = combatBranch.querySelector('[data-camp-action="exp-quick-combat"]');
                const breakoutBtn = combatBranch.querySelector('[data-camp-action="exp-quick-breakout"]');
                assert.ok(combatBtn && breakoutBtn, 'combat encounter exposes both card-combat and breakout buttons');

                // 点击「⚔️ 进入卡牌战」验证 onStartLocalCombat 携带 encounter 上下文
                combatBtn.click();
                await new Promise((r) => setTimeout(r, 15));
                assert.ok(combatCalls.length >= 1, 'exp-quick-combat invokes onStartLocalCombat');
                assert.ok(combatCalls[combatCalls.length - 1].encounter?.combatId, 'onStartLocalCombat receives encounter context');

                // 点击「💨 强行突围」派发 breakout 继续推进
                breakoutBtn.click();
                await new Promise((r) => setTimeout(r, 25));
                continue;
            }

            const stepBtn = root.querySelector('[data-camp-action="exp-quick-step"][data-exp-id="exp_r4_1"]');
            if (!stepBtn) break;
            stepBtn.click();
            await new Promise((r) => setTimeout(r, 25));

            const resBox = root.querySelector('[data-exp-quick-result="exp_r4_1"]');
            if (resBox) {
                sawNormalStepResult = true;
                assert.ok(resBox.querySelector('[data-exp-check-badge="1"]'), 'inline result renders skill check outcomeBadge');
            }
        }

        assert.equal(sawNormalStepResult, true, 'at least one inline quick-step result rendered');
        assert.equal(sawCombatBranch, true, 'combat encounter branch rendered and tested');
        const doneBanner = root.querySelector('[data-exp-quick-completed="1"]');
        assert.ok(doneBanner, 'completing final node renders auto-return completion banner');
        assert.ok(doneBanner.textContent.includes('已自动复岗'));
        assert.equal(readerCalls.length, 0, 'quick-step flow never forces LLM reader open');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('R4-UI-7: Stock integer & daily delta clean formatting eliminates messy decimals and -0', async () => {
    // 1. 纯函数边界测试
    assert.equal(formatStockInteger(27.8), '28');
    assert.equal(formatStockInteger(12.34000001), '12');
    assert.equal(formatStockInteger(-0), '0');
    assert.equal(formatStockInteger(0.0001), '0');

    assert.equal(formatDailyDelta(6.2, { withUnit: true }), '+6/日');
    assert.equal(formatDailyDelta(-3.7, { withUnit: true }), '-4/日');
    assert.equal(formatDailyDelta(1.3, { withUnit: true }), '+1/日');
    assert.equal(formatDailyDelta(-2.7, { withUnit: true }), '-3/日');
    assert.equal(formatDailyDelta(0.3333, { withUnit: true }), '+0.5/日');
    assert.equal(formatDailyDelta(-0.4, { withUnit: true }), '-0.5/日');
    assert.equal(formatDailyDelta(0.8, { withUnit: true }), '+1/日');
    assert.equal(formatDailyDelta(-0.85, { withUnit: true }), '-1/日');
    assert.equal(formatDailyDelta(-0, { withUnit: true }), '0/日');
    assert.equal(formatDailyDelta(1e-9, { withUnit: true }), '0/日');

    // 2. HUD 实渲染校验：带碎小数的库存和日净变化渲染干净，零碎小数
    const cfg = getConfig();
    const { dom, panel } = makePanelHarness(cfg, {
        mutatePreview: (preview) => {
            preview.camp.resources.food = 27.8;
            preview.camp.resources.water = 12.34000001;
            preview.camp.resources.wood = -0;
            preview.camp.defense = 14.6;
            // 造出带碎小数日产的设施（如 0.3333 效率）验证 /日 格式化
            preview.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
            preview.camp.lots['lot-1a'].efficiencyMult = 0.67;
            preview.camp.lots['lot-1a'].workers = ['lead'];
        },
    });
    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.equal(root.querySelector('[data-camp-res="food"] .igs-chip-val')?.textContent, '28');
        assert.equal(root.querySelector('[data-camp-res="water"] .igs-chip-val')?.textContent, '12');
        assert.equal(root.querySelector('[data-camp-res="wood"] .igs-chip-val')?.textContent, '0');
        assert.equal(root.querySelector('[data-camp-metric="defense"] .igs-chip-val')?.textContent, '15');

        for (const deltaEl of root.querySelectorAll('.igs-chip-delta')) {
            const txt = (deltaEl.textContent || '').trim();
            assert.match(txt, /^[+-](?:\d+|0\.5)\/日$/, `delta text must be clean integer or ±0.5/日, got: ${txt}`);
        }
    } finally {
        panel.destroy();
        dom.window.close();
    }
});

test('T-HUD-FIX: top map HUD row prevents drawer overlap and event bubbles clamp & align safely at all 4 edges', () => {
    const cfg = getConfig();
    const state = replayJournal([{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-hud-fix',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'hud-fix-seed' }],
        }).block,
        body: '',
    }], cfg, { sessionId: 'sess-hud-fix' });

    // 1. 边缘对齐纯函数覆盖四边越界钳位
    const rightEdge = resolvePinEdgePlacement(99, 50);
    assert.equal(rightEdge.x, 95);
    assert.equal(rightEdge.edgeAlign, 'right');
    assert.equal(rightEdge.edgeValign, 'bottom');

    const leftEdge = resolvePinEdgePlacement(-8, 10);
    assert.equal(leftEdge.x, 5);
    assert.equal(leftEdge.y, 12);
    assert.equal(leftEdge.edgeAlign, 'left');
    assert.equal(leftEdge.edgeValign, 'top');

    const bottomEdge = resolvePinEdgePlacement(50, 120);
    assert.equal(bottomEdge.y, 92);
    assert.equal(bottomEdge.edgeAlign, 'center');
    assert.equal(bottomEdge.edgeValign, 'bottom');

    // 2. 地图渲染：顶行 .igs-camp-map-hud-row 同时包裹 .igs-camp-map-hud-top 与 .igs-iso-exp-hud；四边密集气泡均钳位且带 data-edge-align / data-edge-valign
    const mapHtml = renderRingMapHtml({
        camp: state.camp,
        config: cfg,
        survivors: state.survivors,
        clock: { day: 3, slotIndex: 0 },
        urgentAlertHtml: '<button type="button" class="igs-camp-urgent-pill">! 口粮已断供 · 成员将持续加重伤势</button>',
        specialEvents: [
            { id: 'ev_r1', status: 'active', kind: 'urgent', title: '手背脓口', badgeLabel: '手背脓口', expiresDay: 3, xPct: 98, yPct: 44 },
            { id: 'ev_r2', status: 'active', kind: 'anomaly', title: '网下铜哨', badgeLabel: '网下铜哨', expiresDay: 4, xPct: 86, yPct: 44 },
            { id: 'ev_l1', status: 'active', kind: 'anomaly', title: '西门脚印', badgeLabel: '西门脚印', expiresDay: 3, xPct: 2, yPct: 8 },
            { id: 'ev_b1', status: 'active', kind: 'anomaly', title: '南坡暗渠', badgeLabel: '南坡暗渠', expiresDay: 4, xPct: 52, yPct: 99 },
        ],
        portals: [
            { toZoneId: 'east_gate', edge: 'east', x: 96, y: 50, unlocked: true, displayLabel: '东门废道' },
            { toZoneId: 'west_gate', edge: 'west', x: 4, y: 50, unlocked: true, displayLabel: '西墙缺口' },
        ],
        viewMode: 'oil',
    });

    const dom = new JSDOM(`<!doctype html><html><body>${mapHtml}</body></html>`);
    const doc = dom.window.document;
    const hudRow = doc.querySelector('.igs-camp-map-hud-row[data-camp-map-hud-row="1"]');
    assert.ok(hudRow, 'top HUD row wrapper renders');
    assert.ok(hudRow.querySelector('.igs-camp-map-hud-top'), 'top-left HUD sits inside .igs-camp-map-hud-row');
    assert.ok(hudRow.querySelector('.igs-iso-exp-hud[data-camp-exp-hud="1"]'), 'top-right HUD sits inside .igs-camp-map-hud-row');

    const bubbles = [...doc.querySelectorAll('.igs-iso-event-bubble')];
    assert.equal(bubbles.length, 4);
    for (const b of bubbles) {
        const left = parseFloat(b.style.left);
        const top = parseFloat(b.style.top);
        assert.ok(left >= 5 && left <= 95, `bubble ${b.dataset.eventId} left=${left}% must stay clamped in [5,95]`);
        assert.ok(top >= 12 && top <= 92, `bubble ${b.dataset.eventId} top=${top}% must stay clamped in [12,92]`);
        assert.ok(['left', 'center', 'right'].includes(b.getAttribute('data-edge-align')));
        assert.ok(['top', 'bottom'].includes(b.getAttribute('data-edge-valign')));
    }
    const rightBubble = doc.querySelector('[data-event-id="ev_r1"]');
    assert.equal(rightBubble.getAttribute('data-edge-align'), 'right', 'far-right bubble aligns right to expand inward');
    const neighborRight = doc.querySelector('[data-event-id="ev_r2"]');
    assert.notEqual(
        `${rightBubble.style.left},${rightBubble.style.top}`,
        `${neighborRight.style.left},${neighborRight.style.top}`,
        'adjacent right-edge bubbles stagger cleanly without stacking',
    );
    const leftTopBubble = doc.querySelector('[data-event-id="ev_l1"]');
    assert.equal(leftTopBubble.getAttribute('data-edge-align'), 'left');
    assert.equal(leftTopBubble.getAttribute('data-edge-valign'), 'top');

    const eastPortal = doc.querySelector('.igs-zone-portal-sign[data-to-zone="east_gate"]');
    const westPortal = doc.querySelector('.igs-zone-portal-sign[data-to-zone="west_gate"]');
    assert.equal(eastPortal?.getAttribute('data-edge-align'), 'right');
    assert.equal(westPortal?.getAttribute('data-edge-align'), 'left');

    // 3. CSS 关键防重叠与防裁切规则校验
    assert.ok(CAMP_PANEL_CSS.includes('.igs-camp-map-hud-row'), 'CSS defines .igs-camp-map-hud-row');
    assert.ok(CAMP_PANEL_CSS.includes('@container (max-width: 680px)'), 'CSS defines medium-narrow container query');
    assert.ok(CAMP_PANEL_CSS.includes('@container (max-width: 460px)'), 'CSS defines ultra-narrow container query');
    assert.equal(CAMP_PANEL_CSS.includes('right: 382px;'), false, 'stale right: 382px drawer override removed');
    assert.equal(CAMP_PANEL_CSS.includes('min-width: 310px;'), false, 'fixed min-width: 310px on threat strip removed');
    assert.ok(CAMP_PANEL_CSS.includes('@keyframes igsEventBubbleBob'), 'dedicated bubble bob animation preserves --igs-pin-tx');
    assert.ok(CAMP_PANEL_CSS.includes('translate(var(--igs-pin-tx, -50%)'), 'bubble animation respects edge alignment');
    dom.window.close();
});

test('T-DECREE-SIMPLIFY: edicts drawer removed, raids/incidents merged into threat drawer, survivors schedule bar shows real engine preview, and legacy activeEdict stays compatible', async () => {
    const cfg = getConfig();

    // 1. 抽屉路由归一化与排班归因文案
    assert.equal(normalizeDrawerTab('edicts'), 'threat');
    assert.equal(normalizeDrawerTab('threat'), 'threat');
    assert.equal(normalizeDrawerTab(''), null);
    assert.ok(describeDailyNetAttributions({ activeEdict: 'rest_ration', lots: {} }, cfg, 'water').includes('休整排班工效 -10%'));
    assert.ok(describeDailyNetAttributions({ activeEdict: 'overtime', lots: {} }, cfg, 'water').includes('战时加班工效 +25%'));
    assert.equal(EDICT_VITALS_MODIFIERS.overtime.workingStamina, -12);
    assert.equal(EDICT_VITALS_MODIFIERS.rest_ration.idleStamina, 14);

    // 2. 构建带运转产出设施、活跃袭击、营地危机与士气濒临瓦解的营地状态
    const { dom, draftsStore, scope, panel } = makePanelHarness(cfg, {
        initialOps: [
            { v: 1, op: 'edict', edictId: 'rest_ration' }, // 验证旧存档 activeEdict 字段完全兼容
        ],
        mutatePreview: (preview) => {
            preview.camp.morale = 4;
            preview.camp.collapseGraceDay = 2;
            preview.camp.lots['lot-1a'].building = { buildingId: 'well', level: 1 };
            preview.camp.lots['lot-1a'].workers = ['lead'];
            preview.camp.lots['lot-1a'].durability = 100;
            preview.camp.assignments = { lead: 'lot-1a' };
            preview.camp.incidents = [{
                id: 'inc_mutiny_1',
                status: 'active',
                title: '粮仓争执',
                actorName: '失控流民',
                summary: '有人企图强抢口粮储备。',
                threat: 22,
            }];
            preview.raids = {
                byId: {
                    raid_t14: {
                        id: 'raid_t14',
                        day: 14,
                        title: '铁锈帮突袭',
                        status: 'pending',
                        effectiveStrength: 24,
                        combatId: 'raid_cmb_14',
                        brief: '外围铁丝网遭试探。',
                    },
                },
                history: [],
                ops: [],
            };
        },
    });
    try {
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 底栏与抽屉彻底移除「法令」，无冗余抽屉深休整卡
        assert.equal(root.querySelector('[data-camp-dock="1"] [data-drawer="edicts"]'), null, 'bottom dock has no edicts button');
        assert.equal(root.querySelector('.igs-camp-drawer-tabs [data-drawer="edicts"]'), null, 'drawer tabs have no edicts tab');
        assert.equal(root.querySelector('[data-drawer-pane="edicts"]'), null, 'no edicts drawer pane');
        assert.equal(root.querySelector('[data-camp-deep-rest-section="drawer"]'), null, 'no duplicate drawer deep rest card');

        // 袭击与危机归位至「布防 (threat)」抽屉顶部，且角标纳入计数（1 袭击 + 1 危机 = !2）
        const threatPane = root.querySelector('[data-drawer-pane="threat"]');
        assert.ok(threatPane?.querySelector('[data-camp-raid-id="raid_t14"]'), 'active raid renders inside threat drawer');
        assert.ok(threatPane?.querySelector('[data-camp-incident-id="inc_mutiny_1"]'), 'active incident renders inside threat drawer');
        const dockThreatBadge = root.querySelector('[data-camp-dock="1"] [data-camp-action="open-desk-threat"] .igs-camp-dock-badge, [data-camp-dock="1"] [data-drawer="threat"] .igs-camp-dock-badge');
        assert.equal(dockThreatBadge?.textContent?.trim(), '!2', 'dock threat badge reflects active raids + incidents count');

        // 预警胶囊路由：袭击警报跳 threat，士气濒临瓦解跳 survivors
        const raidAlertBtn = [...root.querySelectorAll('.igs-camp-urgent-pill')].find((el) => el.textContent.includes('袭击警报'));
        assert.equal(raidAlertBtn?.getAttribute('data-drawer'), 'threat');
        const collapseBtn = root.querySelector('[data-camp-collapse-alert="1"]');
        assert.equal(collapseBtn?.getAttribute('data-camp-action'), 'switch-tab');
        assert.equal(collapseBtn?.getAttribute('data-tab'), 'survivors');

        // 模拟遗留 caller 传入 data-drawer="edicts" -> 安全回退至 threat 抽屉而非空白
        const legacyTrigger = dom.window.document.createElement('button');
        legacyTrigger.setAttribute('data-camp-action', 'open-drawer');
        legacyTrigger.setAttribute('data-drawer', 'edicts');
        root.appendChild(legacyTrigger);
        legacyTrigger.click();
        assert.equal(root.querySelector('.igs-camp-side-pane')?.getAttribute('data-drawer-tab'), 'threat', 'legacy edicts drawer request safely falls back to threat');

        // 切至「成员」页签 -> 校验 3 档营地作息排班条与基于引擎的真实数值对比预览
        root.querySelector('[data-camp-collapse-alert="1"]').click();
        await new Promise((r) => setTimeout(r, 20));
        const schedBar = root.querySelector('[data-camp-schedule-bar="1"]');
        assert.ok(schedBar, 'survivors tab renders 3-tier camp schedule bar');
        assert.equal(schedBar.getAttribute('data-active-edict'), 'rest_ration', 'legacy activeEdict=rest_ration is active on load');
        assert.equal(schedBar.querySelectorAll('[data-camp-action="set-edict"]').length, 3, 'renders all 3 schedule tiers');

        const schedPreview = buildCampSchedulePreview(panel.getState().lastView.preview, cfg);
        assert.equal(schedPreview.activeId, 'rest_ration');
        const overtimeOpt = schedPreview.options.find((o) => o.id === 'overtime');
        assert.equal(overtimeOpt.workEffPct, 25);
        assert.equal(overtimeOpt.dailyMoraleDelta, -3);
        assert.ok(overtimeOpt.vitalsSummary.includes('体-12/精-10'), 'vitals preview pulls directly from EDICT_VITALS_MODIFIERS');
        assert.ok(overtimeOpt.netDiffs.some((d) => d.resId === 'water' && d.diff > 0), 'engine preview computes positive water net gain when switching rest_ration -> overtime');
        assert.ok(schedBar.querySelector('[data-schedule-diff="overtime"]')?.textContent.includes('净水'), 'UI renders engine-calculated resource diff preview');

        // 点击「战时加班」-> 入队 op: 'edict' 并实时刷新激活态
        schedBar.querySelector('[data-camp-action="set-edict"][data-edict-id="overtime"]').click();
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(root.querySelector('[data-camp-schedule-bar="1"]')?.getAttribute('data-active-edict'), 'overtime');
        const loaded = await draftsStore.load(scope);
        assert.ok(loaded.draft?.items?.some((it) => it.op?.op === 'edict' && it.op?.edictId === 'overtime'), 'switching schedule dispatches compatible edict op');
    } finally {
        panel.destroy();
        dom.window.close();
    }
});
