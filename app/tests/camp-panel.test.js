import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { CAMP_LAUNCHER_ID, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeFakeZeroLayerEnv(initialStatus = 'published') {
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-init',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'panel-seed' }],
        }).block}`,
        body: '营火刚刚点燃。',
    };
    const turns = [t1];
    let revision = 1;
    let status = initialStatus;
    const listeners = new Set();

    const api = {
        zeroLayer: {
            async getSnapshot(query) {
                if (!query || query.version !== 1) return { ok: false, error: { code: 'unsupported-version' } };
                const head = turns[turns.length - 1];
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-panel',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision,
                        headTurnId: head.turnId,
                        currentBody: head.body,
                        status,
                        snapshotToken: `tok-${revision}-${status}`,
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
        setStatus(next) {
            status = next;
            revision += 1;
            for (const fn of listeners) fn({ kind: 'changed' });
        },
    };
    return { api, turns };
}

test('camp-panel: ring lots, build/assign/clock drafts apply instantly and match replayJournal roundtrip', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const { api: fakeAcu, turns } = makeFakeZeroLayerEnv('published');
    dom.window.AutoCardUpdaterAPI = fakeAcu;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
    });

    try {
        await appApi.logicalSource.read({ force: true });

        // 悬浮快捷入口应自动挂载
        const launcher = dom.window.document.getElementById(CAMP_LAUNCHER_ID);
        assert.ok(launcher, 'camp launcher button should mount');

        // 打开面板
        const opened = await appApi.openCampPanel({ lotId: 'lot-1a' });
        assert.equal(opened.ok, true);
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(panel);
        assert.equal(panel.getAttribute('data-open'), '1');

        // 打开面板后默认油画实景（仅展示已建成建筑，隐藏空地与锁定废墟位）；切至「布防图纸」进行全环地块建设
        assert.equal(panel.querySelectorAll('.igs-camp-lot-node[data-locked="1"]').length, 0, 'oil mode hides locked build pads');
        assert.equal(panel.querySelectorAll('.igs-camp-lot-node[data-empty="1"]').length, 0, 'oil mode hides empty build pads');
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));

        // 校验环形地块：core、lot-1a..1d 解锁，lot-2a/2b 未解锁；且全部采用正规 WebP 美术素材，零 SVG 简笔画
        const lockedNodes = panel.querySelectorAll('.igs-camp-lot-node[data-locked="1"]');
        assert.equal(lockedNodes.length, 2, 'ring 2 lots should be locked initially');
        assert.equal(panel.querySelectorAll('.igs-camp-lot-node').length, cfg.lots.length);
        assert.equal(panel.querySelectorAll('svg').length, 0, 'camp panel must not contain inline SVG sketches');
        assert.equal(panel.querySelectorAll('img.igs-camp-terrain-bg').length, 1, 'terrain map bitmap should render');
        assert.ok(panel.querySelectorAll('img.igs-camp-art-img').length >= 10, 'game art thumbnails and resource icons should render');

        // 在 lot-1a 点击建造「帆布帐篷」
        const buildTentBtn = panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1a"][data-building-id="tent"]');
        assert.ok(buildTentBtn, 'tent build button should exist on lot-1a');
        assert.equal(buildTentBtn.disabled, false);
        buildTentBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        // 面板立即切换到在建态，写入 1 条待提交草稿，且不渲染右下角撤回抽屉（按产品决策移除）
        assert.equal(panel.querySelector('.igs-camp-pending-drawer'), null, 'bottom-right pending undo drawer must not render');
        assert.equal(panel.querySelector('[data-camp-action="remove-draft"]'), null, 'remove-draft button must not render');
        let midView = await appApi.replayCampWithDrafts();
        assert.equal(midView.pendingItems.length, 1);
        assert.ok(panel.textContent.includes('新建施工中：帆布帐篷'));

        // 指派施工工人下拉菜单展示中文化岗位/闲置状态且不含裸 ID
        const assignSelect = panel.querySelector('select[data-camp-assign-select="build:lot-1a"]');
        assert.ok(assignSelect, 'assign worker dropdown should render');
        assert.ok(!assignSelect.textContent.includes('lot-1a'), 'dropdown must not expose raw lot IDs');
        assert.ok(
            assignSelect.options[0]?.textContent?.includes('·闲') || assignSelect.options[0]?.textContent?.includes('闲置'),
            'idle workers should sort first',
        );

        // 指派施工工人到 build:lot-1a
        const assignBtn = panel.querySelector('[data-camp-action="assign-worker"][data-post="build:lot-1a"]');
        assert.ok(assignBtn, 'assign build worker button should render for active project');
        assignBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        midView = await appApi.replayCampWithDrafts();
        assert.equal(midView.pendingItems.length, 2);

        // 点击「结束今日 (+4)」跨日结算，帆布帐篷（1天工期）应即时竣工
        const endDayBtn = panel.querySelector('[data-camp-action="clock-advance"][data-steps="4"]');
        assert.ok(endDayBtn, 'end-day button should render');
        endDayBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        const afterView = await appApi.replayCampWithDrafts();
        assert.equal(afterView.ok, true);
        assert.equal(afterView.pendingOps.length, 3);
        assert.equal(afterView.preview.clock.day, 2);
        assert.equal(afterView.preview.camp.lots['lot-1a'].building?.buildingId, 'tent');
        assert.equal(afterView.preview.camp.beds, 4, 'tent completion should raise beds to 4');

        // 已竣工的非核心建筑支持「拆除（退还 50%）」按钮，可腾出地块避免内环卡死
        const demolishBtn = panel.querySelector('[data-camp-action="build-demolish"][data-lot-id="lot-1a"]');
        assert.ok(demolishBtn, 'completed non-core building should offer demolish button');

        // 切换到「成员」页：严禁出现任何「调整立绘 / 立绘定制」按钮
        const membersTab = panel.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]');
        assert.ok(membersTab, 'members tab button should exist');
        membersTab.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(panel.querySelector('[data-camp-action="open-sprite-editor"]'), null, 'mid-game sprite editor buttons must be removed');

        // 关键验收：把面板生成的草稿 ops 放入正式第 2 回合，经第 11 步引擎独立重放，与面板预览态 100% 一致
        const t2Simulated = {
            turnId: 't-2',
            parentTurnId: 't-1',
            ordinal: 2,
            input: `提交建设\n${formatTurnBlock({ batchId: 'b-panel', ops: afterView.pendingOps }).block}`,
            body: '营地顺利完成当日部署。',
        };
        const engineRoundtrip = replayJournal([...turns, t2Simulated], cfg, { sessionId: 'sess-panel' });
        assert.deepEqual(engineRoundtrip.camp.resources, afterView.preview.camp.resources);
        assert.deepEqual(engineRoundtrip.camp.lots['lot-1a'].building, afterView.preview.camp.lots['lot-1a'].building);
        assert.equal(engineRoundtrip.camp.beds, afterView.preview.camp.beds);
        assert.equal(engineRoundtrip.clock.day, afterView.preview.clock.day);
        assert.equal(engineRoundtrip.camp.morale, afterView.preview.camp.morale);
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('camp-panel: remains fully interactive during zero-layer busy exploration and supports build-cancel without pending undo drawer', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const { api: fakeAcu } = makeFakeZeroLayerEnv('busy');
    dom.window.AutoCardUpdaterAPI = fakeAcu;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
    });

    try {
        await appApi.logicalSource.read({ force: true });
        await appApi.openCampPanel({ lotId: 'lot-1b' });
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 零层 busy 期展示非阻塞提示，切至布防图纸后依然允许开工与取消施工，且不渲染右下角撤回抽屉
        const exploreBadge = panel.querySelector('.igs-camp-explore-tag');
        assert.equal(exploreBadge?.getAttribute('data-busy'), '1');
        assert.equal(panel.querySelector('.igs-camp-pending-drawer'), null);
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));

        const buildWellBtn = panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1b"][data-building-id="well"]');
        assert.ok(buildWellBtn);
        assert.equal(buildWellBtn.disabled, false);
        buildWellBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        let view = await appApi.replayCampWithDrafts();
        assert.equal(view.preview.camp.lots['lot-1b'].project?.buildingId, 'well');
        assert.equal(view.pendingItems.length, 1);

        // 点击地块详情里的「取消施工」按钮 -> 立刻终止施工并退料
        const cancelBtn = panel.querySelector('[data-camp-action="build-cancel"][data-lot-id="lot-1b"]');
        assert.ok(cancelBtn, 'in-progress lot should offer build-cancel');
        cancelBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        view = await appApi.replayCampWithDrafts();
        assert.equal(view.pendingItems.length, 2);
        assert.equal(view.preview.camp.lots['lot-1b'].project, null);

        // 选中未解锁外环地块 lot-2a -> 展示锁定提示，无建造按钮
        const lot2Btn = panel.querySelector('[data-camp-select-lot="lot-2a"]');
        assert.ok(lot2Btn);
        lot2Btn.click();
        assert.ok(panel.textContent.includes('需升级围墙解锁至第 2 环'));
        assert.equal(panel.querySelector('[data-camp-action="build-start"]'), null);
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});
