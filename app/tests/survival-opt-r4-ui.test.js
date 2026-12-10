// R4 UI 体验精修定向单测：
// 1) 「结束今日」存在未处置 pending 活跃袭击时防呆拦截 + 自动展开布防面板 + 8 秒内二次确认放行
// 2) 探索页「未探明信号区」磨砂迷雾卡居中紧凑布局（.igs-exp-fog-beacon + 零 margin-top:auto 沉底留白）
// 3) 手动建营弹窗据点名改用空字符串 + placeholder，直接输入不拼接「灰烬避难所XXX」，留空兜底「灰烬避难所」
// 4) 右上预警区「🩹 伤员告急 (N人) · 前往救治」定位最重伤成员 + 「🔨 施工缺人 · 急调人手」优先空闲→富余产线抽调→无可用人手打开地块抽屉
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { createSurvivalIgsHud } from '../src/visual/survival/survival-igs-hud.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { createInitialCampState, recomputeCampDerived } from '../src/survival/camp-engine.js';
import { createInitialRaidsState, registerTimelineRaids } from '../src/survival/edict-raid-engine.js';
import { createInitialRegionsState } from '../src/survival/expedition-planner.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeCampView({
    cfg,
    day = 4,
    slotIndex = 0,
    raids = null,
    survivorsById = null,
    lotsPatch = null,
    assignments = null,
    resourcesPatch = null,
    expeditionsById = null,
} = {}) {
    const camp = createInitialCampState(cfg, { name: '青禾渡口' });
    camp.established = true;
    camp.beds = 6;
    camp.morale = 64;
    camp.resources = {
        ...camp.resources,
        food: 30,
        water: 30,
        wood: 25,
        scrap: 20,
        meds: 5,
        medicine: 5,
        ...(resourcesPatch || {}),
    };
    if (lotsPatch) {
        for (const [lotId, patch] of Object.entries(lotsPatch)) {
            camp.lots[lotId] = { ...camp.lots[lotId], ...patch };
        }
    }
    if (assignments) {
        camp.assignments = { ...assignments };
    }
    const survById = survivorsById || {
        lead: {
            id: 'lead',
            name: '林野',
            status: 'member',
            isProtagonist: true,
            injury: 0,
            stamina: 88,
            energy: 88,
            abilities: { str: 12, dex: 11, con: 12, int: 11, wis: 11, cha: 12 },
        },
        s1: {
            id: 's1',
            name: '苏禾',
            status: 'member',
            injury: 0,
            stamina: 85,
            energy: 85,
            abilities: { str: 14, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
        },
    };
    camp.memberCount = Object.values(survById).filter((s) => s && s.status === 'member').length;
    const preview = {
        clock: { day, slot: slotIndex, slotIndex, slotName: ['清晨', '正午', '黄昏', '夜晚'][slotIndex] || '清晨', totalSlots: day * 4 + slotIndex },
        startConfig: { difficulty: 'standard', seed: 'r4-ui-test' },
        era: 1,
        flags: { onboardingGiftClaimed: true },
        camp,
        survivors: { byId: survById },
        raids: raids || createInitialRaidsState(),
        regions: createInitialRegionsState(cfg, { seed: 'r4-ui-test' }),
        expeditions: { byId: expeditionsById || {} },
        chronicles: [],
        dayReports: [],
        threat: { active: null },
    };
    recomputeCampDerived(preview.camp, cfg, { survivors: preview.survivors, currentDay: day });
    return {
        ok: true,
        scope: { chatId: 'c-r4-ui', headTurnId: 't-r4-ui-1', sessionId: 's-r4-ui' },
        config: cfg,
        snapshot: { status: 'ready', turns: [] },
        preview,
        authoritative: preview,
        pendingItems: [],
        pendingRejected: [],
    };
}

function createMockDraftsStore(enqueuedOps = []) {
    return {
        async enqueueOp(_scope, op) {
            enqueuedOps.push(op);
            return { ok: true, id: `op_${enqueuedOps.length}` };
        },
        async removeOp() { return { ok: true }; },
        subscribe() { return () => {}; },
    };
}

test('R4-UI-1: ending day with pending activeRaids blocks first click, opens build/threat drawer with toast, and confirms on second click within 8s', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
    const cfg = getSampleConfig();
    const view = makeCampView({ cfg, day: 4, slotIndex: 0 });
    registerTimelineRaids(view.preview, cfg, [{
        id: 'raid_r4_ui_d4',
        kind: 'raid',
        day: 4,
        title: '铁锈帮试探袭营',
        brief: '外围出现武装试探小队。',
        raidStrength: 24,
    }], { sessionId: 's-r4-ui' });

    const enqueued = [];
    const panel = createCampPanel({
        global: dom.window,
        draftsStore: createMockDraftsStore(enqueued),
        replayCampWithDrafts: async () => view,
    });

    await panel.open();
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    assert.ok(root, 'camp panel root should mount');

    // 先切到探索标签，确认拦截时会自动切回 build + threat 抽屉
    const expTabBtn = root.querySelector('[data-camp-action="switch-tab"][data-tab="expedition"]');
    assert.ok(expTabBtn);
    expTabBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(panel.getState().activeTab, 'expedition');

    // 首次点击「结束今日」：被拦截，不入队 clock，展开布防面板，弹 Toast 警告
    const endDayBtn1 = root.querySelector('[data-camp-action="clock-advance"][data-reason="结束今日"]');
    assert.ok(endDayBtn1, 'end-day button should exist');
    assert.equal(endDayBtn1.getAttribute('data-pending-raid-warn'), '1');
    endDayBtn1.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(enqueued.length, 0, 'first click with pending raid must not enqueue clock op');
    assert.equal(panel.getState().activeTab, 'build', 'first click should switch back to build tab');
    const sidePane = root.querySelector('.igs-camp-side-pane');
    assert.ok(sidePane, 'side pane should exist');
    assert.equal(sidePane.getAttribute('data-open'), '1', 'threat drawer should open');
    assert.equal(sidePane.getAttribute('data-drawer-tab'), 'threat', 'drawer tab should be threat');

    const toastEl = root.querySelector('.igs-camp-toast');
    assert.ok(toastEl && toastEl.textContent.includes('未处置袭击'), `toast should warn about pending raid, got: ${toastEl?.textContent}`);

    // 按钮文案更新为「确认结束今日」，8 秒内二次点击放行入队 clock op
    const endDayBtn2 = root.querySelector('[data-camp-action="clock-advance"][data-reason="结束今日"]');
    assert.ok(endDayBtn2 && endDayBtn2.textContent.includes('确认结束今日'), `button should prompt confirmation, got: ${endDayBtn2?.textContent}`);
    endDayBtn2.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(enqueued.length, 1, 'second click within 8s should enqueue clock op');
    assert.equal(enqueued[0].op, 'clock');
    assert.equal(enqueued[0].reason, '结束今日');

    panel.destroy();
});

test('R4-UI-2: exploration fog card uses centered compact layout with signal beacon and zero margin-top:auto dead space', async () => {
    // 1) 验证样式表具备垂直水平居中与信号圆环样式
    const fogCssMatch = CAMP_PANEL_CSS.match(/\.igs-exp-fog-card\s*\{[\s\S]*?\}/);
    assert.ok(fogCssMatch, '.igs-exp-fog-card CSS block must exist');
    assert.match(fogCssMatch[0], /justify-content:\s*center/);
    assert.match(fogCssMatch[0], /align-items:\s*center/);
    assert.match(fogCssMatch[0], /text-align:\s*center/);
    assert.match(CAMP_PANEL_CSS, /\.igs-exp-fog-beacon\s*\{/);
    assert.match(CAMP_PANEL_CSS, /\.igs-exp-fog-cta\s*\{/);

    // 2) 验证实际渲染的探索页迷雾卡结构
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
    const cfg = getSampleConfig();
    const view = makeCampView({ cfg, day: 2, slotIndex: 0 });
    view.preview.regions.pendingClues = 2;

    const panel = createCampPanel({
        global: dom.window,
        draftsStore: createMockDraftsStore([]),
        replayCampWithDrafts: async () => view,
    });

    await panel.open();
    const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
    const expTabBtn = root.querySelector('[data-camp-action="switch-tab"][data-tab="expedition"]');
    expTabBtn.click();
    await new Promise((r) => setTimeout(r, 15));

    const fogCard = root.querySelector('.igs-exp-fog-card[data-exp-fog-card="1"]');
    assert.ok(fogCard, 'fog card should render in expedition tab');
    assert.ok(fogCard.querySelector('.igs-exp-fog-beacon'), 'signal ring beacon should render');
    assert.ok(fogCard.querySelector('.igs-exp-fog-title')?.textContent.includes('未探明信号区'));
    assert.ok(fogCard.querySelector('.igs-exp-fog-badge')?.textContent.includes('线索 2'));
    const ctaBtn = fogCard.querySelector('button.igs-exp-fog-cta[data-camp-action="discover-new-region"]');
    assert.ok(ctaBtn, 'high-contrast discover CTA button should render');
    assert.equal(ctaBtn.textContent.trim(), '破译新区域');
    assert.equal(fogCard.innerHTML.includes('margin-top:auto'), false, 'fog card must not push button to bottom with margin-top:auto');

    panel.destroy();
});

test('R4-UI-3: manual establish camp modal uses empty value + placeholder, avoids name concatenation, and defaults to 灰烬避难所 only when blank', async () => {
    const dom = new JSDOM(`<!doctype html><html><head></head><body>
        <div id="igs-overlay" class="open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`);
    const cfg = getSampleConfig();
    const state = {
        clock: { day: 1, slot: 1, slotIndex: 1, slotName: '正午', totalSlots: 1 },
        startConfig: { difficulty: 'standard', scenario: 'open_wasteland', seed: 'r4-est-test' },
        camp: {
            ...createInitialCampState(cfg, { name: '未建营地' }),
            established: false,
            prologueHunger: { rations: 3, maxRations: 4, hunger: 10 },
        },
        survivors: {
            byId: {
                lead: { id: 'lead', name: '林野', status: 'member', isProtagonist: true },
                c1: { id: 'c1', name: '苏禾', status: 'member' },
            },
        },
    };
    const establishedPayloads = [];
    const hud = createSurvivalIgsHud({
        global: dom.window,
        replayCampWithDrafts: async () => ({
            ok: true,
            scope: { chatId: 'c-est', sessionId: 's-est' },
            config: cfg,
            preview: state,
            authoritative: state,
            pendingItems: [],
            snapshot: { status: 'published', turns: [{ turnId: 't1', ordinal: 1 }], currentBody: '我们沿着河岸浅滩寻找落脚点。' },
        }),
        onEstablishCamp: async (payload) => { establishedPayloads.push(payload); },
    });

    await hud.refresh();

    // 场景 A：打开建营弹窗 -> 输入框 value 必须为空，placeholder 清晰提示；直接输入「青禾渡口」绝不拼接「灰烬避难所青禾渡口」
    const openBtn1 = dom.window.document.querySelector('[data-sh-action="open-establish"]');
    assert.ok(openBtn1, 'open-establish button should render');
    openBtn1.click();

    const nameInput1 = dom.window.document.querySelector('[data-sh-est="name"]');
    assert.ok(nameInput1, 'camp name input should render');
    assert.equal(nameInput1.value, '', 'camp name input must start empty instead of pre-filling 灰烬避难所');
    assert.ok(
        nameInput1.getAttribute('placeholder')?.includes('青禾渡口')
        && nameInput1.getAttribute('placeholder')?.includes('灰烬避难所'),
        `placeholder should guide user with example & default, got: ${nameInput1.getAttribute('placeholder')}`,
    );

    nameInput1.value += '青禾渡口';
    nameInput1.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    dom.window.document.querySelector('[data-sh-action="confirm-establish"]').click();
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(establishedPayloads.length, 1);
    assert.equal(establishedPayloads[0].campName, '青禾渡口', 'typing directly into input must yield 青禾渡口 without prefix concatenation');

    // 场景 B：再次打开弹窗留空直接提交 -> 兜底为「灰烬避难所」
    const openBtn2 = dom.window.document.querySelector('[data-sh-action="open-establish"]');
    openBtn2.click();
    const nameInput2 = dom.window.document.querySelector('[data-sh-est="name"]');
    assert.equal(nameInput2.value, '');
    dom.window.document.querySelector('[data-sh-action="confirm-establish"]').click();
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(establishedPayloads.length, 2);
    assert.equal(establishedPayloads[1].campName, '灰烬避难所', 'blank submission must default to 灰烬避难所');

    hud.destroy();
});

test('R4-UI-4: top-right alerts render wounded quick-focus and smart quick-assign-builder (idle -> surplus prod -> fallback drawer)', async () => {
    const cfg = getSampleConfig();

    // --- 4A: 伤员告急 · 前往救治 ---
    {
        const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
        const view = makeCampView({
            cfg,
            survivorsById: {
                lead: { id: 'lead', name: '林野', status: 'member', isProtagonist: true, injury: 12, stamina: 85, energy: 85 },
                s1: { id: 's1', name: '苏禾', status: 'member', injury: 52, stamina: 70, energy: 70 },
                s2: { id: 's2', name: '陈木', status: 'member', injury: 78, stamina: 60, energy: 60 },
            },
        });
        const panel = createCampPanel({
            global: dom.window,
            draftsStore: createMockDraftsStore([]),
            replayCampWithDrafts: async () => view,
        });
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const woundedBtn = root.querySelector('[data-camp-action="focus-wounded-member"]');
        assert.ok(woundedBtn, 'wounded alert button should render when members have injury >= 45');
        assert.ok(woundedBtn.textContent.includes('伤员告急 (2人) · 前往救治'), `unexpected text: ${woundedBtn.textContent}`);
        assert.equal(woundedBtn.getAttribute('data-survivor-id'), 's2', 'should target most severely wounded member');

        woundedBtn.click();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(panel.getState().activeTab, 'survivors', 'clicking wounded alert should switch to survivors tab');
        assert.ok(root.textContent.includes('陈木'), 'most wounded survivor should be focused in detail view');
        const activeCard = root.querySelector('.igs-camp-surv-card[data-selected="1"], [data-survivor-detail="s2"], [data-camp-action="treat"][data-survivor-id="s2"]');
        assert.ok(activeCard || root.innerHTML.includes('data-survivor-id="s2"'), 's2 should be selected for treatment');
        panel.destroy();
    }

    // --- 4B: 施工缺人 · 急调人手（优先派空闲成员） ---
    {
        const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
        const enqueued = [];
        const view = makeCampView({
            cfg,
            lotsPatch: {
                'lot-1a': {
                    building: null,
                    project: { buildingId: 'wall', targetLevel: 1, totalDays: 2, progressDays: 0, status: 'building', workers: [] },
                },
            },
            survivorsById: {
                lead: { id: 'lead', name: '林野', status: 'member', isProtagonist: true, injury: 0, stamina: 90, energy: 90, abilities: { str: 11 } },
                s1: { id: 's1', name: '苏禾', status: 'member', injury: 0, stamina: 90, energy: 90, abilities: { str: 15 } },
            },
            assignments: { lead: 'lot-core' },
        });
        const panel = createCampPanel({
            global: dom.window,
            draftsStore: createMockDraftsStore(enqueued),
            replayCampWithDrafts: async () => view,
        });
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const buildBtn = root.querySelector('[data-camp-action="quick-assign-builder"]');
        assert.ok(buildBtn, 'quick-assign-builder button should render for unassigned project');
        assert.ok(buildBtn.textContent.includes('施工缺人 · 急调人手'));
        assert.equal(buildBtn.getAttribute('data-lot-id'), 'lot-1a');

        buildBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(enqueued.length, 1);
        assert.deepEqual(enqueued[0], { v: 1, op: 'assign', survivorId: 's1', post: 'build:lot-1a' });
        panel.destroy();
    }

    // --- 4C: 施工缺人 · 急调人手（无空闲成员，从富余非断供产线抽调，跳过低库存口粮产线） ---
    {
        const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
        const enqueued = [];
        const view = makeCampView({
            cfg,
            resourcesPatch: { food: 4, water: 30, wood: 40, scrap: 30 },
            lotsPatch: {
                'lot-1a': { building: { buildingId: 'farm', level: 1 }, durability: 100 },
                'lot-1b': { building: { buildingId: 'salvage_shed', level: 1 }, durability: 100 },
                'lot-1c': {
                    building: null,
                    project: { buildingId: 'wall', targetLevel: 1, totalDays: 2, progressDays: 0, status: 'building', workers: [] },
                },
            },
            survivorsById: {
                lead: { id: 'lead', name: '林野', status: 'member', isProtagonist: true, injury: 0, stamina: 90, energy: 90, abilities: { str: 13 } },
                s1: { id: 's1', name: '苏禾', status: 'member', injury: 0, stamina: 90, energy: 90, abilities: { str: 14 } },
            },
            assignments: {
                lead: 'lot-1a', // 菜圃（口粮紧缺仅 4，不应被抽走）
                s1: 'lot-1b',   // 拆柴工棚（木材宽裕 40，应从此抽调）
            },
        });
        const panel = createCampPanel({
            global: dom.window,
            draftsStore: createMockDraftsStore(enqueued),
            replayCampWithDrafts: async () => view,
        });
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const buildBtn = root.querySelector('[data-camp-action="quick-assign-builder"]');
        assert.ok(buildBtn);
        buildBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(enqueued.length, 1);
        assert.deepEqual(enqueued[0], { v: 1, op: 'assign', survivorId: 's1', post: 'build:lot-1c' });
        const toastEl = root.querySelector('.igs-camp-toast');
        assert.ok(toastEl && toastEl.textContent.includes('急调'), `toast should report reassignment, got: ${toastEl?.textContent}`);
        panel.destroy();
    }

    // --- 4D: 施工缺人 · 急调人手（全员重伤无法调配 -> 打开该地块抽屉兜底） ---
    {
        const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
        const enqueued = [];
        const view = makeCampView({
            cfg,
            lotsPatch: {
                'lot-1d': {
                    building: null,
                    project: { buildingId: 'wall', targetLevel: 1, totalDays: 2, progressDays: 0, status: 'building', workers: [] },
                },
            },
            survivorsById: {
                lead: { id: 'lead', name: '林野', status: 'member', isProtagonist: true, injury: 80, stamina: 20, energy: 20 },
            },
        });
        const panel = createCampPanel({
            global: dom.window,
            draftsStore: createMockDraftsStore(enqueued),
            replayCampWithDrafts: async () => view,
        });
        await panel.open();
        const root = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        const buildBtn = root.querySelector('[data-camp-action="quick-assign-builder"]');
        assert.ok(buildBtn);
        buildBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(enqueued.length, 0, 'should not assign severely injured member');
        assert.equal(panel.getState().selectedLotId, 'lot-1d');
        const sidePane = root.querySelector('.igs-camp-side-pane');
        assert.equal(sidePane.getAttribute('data-open'), '1');
        assert.equal(sidePane.getAttribute('data-drawer-tab'), 'lot');
        panel.destroy();
    }
});
