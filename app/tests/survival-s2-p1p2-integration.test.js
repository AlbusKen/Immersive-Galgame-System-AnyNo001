import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { requestBlueprintDraft } from '../src/survival/blueprint-director.js';
import { compileCustomBlueprint } from '../src/survival/blueprint-compiler.js';
import { renderBlueprintArchiveCardHtml } from '../src/visual/survival/camp-kitbash-renderer.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';

const CONFIG_PATH = path.resolve('E:/xiangmu/奶龙王一键制卡/output/末日求生卡/survival_config.json');

function loadConfig() {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function makeTurn(turnId, parentTurnId, ordinal, ops, body = '营地一切如常。', playerText = '') {
    const formatted = formatTurnBlock({ batchId: `b_${turnId}`, ops });
    const block = typeof formatted === 'string' ? formatted : (formatted?.block || '');
    return {
        turnId,
        parentTurnId,
        ordinal,
        input: `${playerText}\n${block}`.trim(),
        playerText,
        body,
    };
}

function createMemoryDraftsStore() {
    const byScope = new Map();
    let seq = 1;
    return {
        async enqueueOp(scope, op) {
            const key = String(scope?.key || 'default');
            if (!byScope.has(key)) byScope.set(key, []);
            const item = { id: `draft_${seq++}`, op };
            byScope.get(key).push(item);
            return { ok: true, id: item.id, item };
        },
        async removeOp(scope, id) {
            const key = String(scope?.key || 'default');
            const list = byScope.get(key) || [];
            byScope.set(key, list.filter((x) => x.id !== id));
        },
        getOps(scope) {
            return (byScope.get(String(scope?.key || 'default')) || []).map((x) => x.op);
        },
        getItems(scope) {
            return (byScope.get(String(scope?.key || 'default')) || []).slice();
        },
    };
}

test('Phase 1B+2B: ops-schema strictly validates all 9 new v2 ops and rejects invalid fields', () => {
    assert.equal(validateOp({ v: 1, op: 'lot-clear', lotId: 'z-gate-3' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'upgrade-branch', lotId: 'lot-1a', branch: 'A' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'upgrade-branch', lotId: 'lot-1a', branch: 'C' }).ok, false);
    assert.equal(validateOp({ v: 1, op: 'mod-install', lotId: 'lot-1a', modId: 'muffler' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'mod-remove', lotId: 'lot-1a', modId: 'muffler' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'bill-set', billId: 'b1', recipeId: 'cook_ration', mode: 'keep_stock', targetAmount: 12 }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'bill-set', billId: 'b1', remove: true }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'power-toggle', lotId: 'lot-1a', enabled: false }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'clock-speed', speed: 2 }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'clock-speed', advanceToMilestone: true }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'clock-speed', speed: 9 }).ok, false);
    assert.equal(validateOp({ v: 1, op: 'custom-blueprint-register', blueprint: { id: 'bp_1', name: '测试设施', atoms: [] } }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'custom-blueprint-remove', blueprintId: 'bp_1' }).ok, true);
    assert.equal(validateOp({ v: 1, op: 'lot-clear', lotId: 'z-gate-3', badExtra: 1 }).reason, 'unknown-field');
});

test('Phase 2A+2B E2E: KTV draft -> custom-blueprint-register -> build -> day-settle morale+noise -> soundproof mod silences noise', async () => {
    const cfg = loadConfig();

    // 1. 离线确定性编译「废土铁皮KTV」建筑蓝图与「土法蛋托隔音层」插件蓝图
    const ktvDraftRes = await requestBlueprintDraft({
        proposalText: '把废旧集装箱改装成废土铁皮KTV，接电放歌大幅加士气但噪音很大',
        kind: 'custom_building',
        era: 1,
    });
    assert.equal(ktvDraftRes.ok, true);
    const ktvBp = ktvDraftRes.blueprint;
    assert.equal(ktvBp.kind, 'custom_building');
    assert.ok(ktvBp.atoms.some((a) => a.id === 'morale_daily' && a.amount > 0), 'KTV must have positive morale_daily atom');
    assert.ok(ktvBp.atoms.some((a) => a.id === 'noise_delta' && a.amount > 0), 'KTV must have positive noise_delta atom');

    const modDraftRes = await requestBlueprintDraft({
        proposalText: '用鸡蛋托和旧棉被铺设土法隔音层，装在嘈杂建筑上大幅降噪隔音',
        kind: 'custom_mod',
        era: 1,
        existingIds: [ktvBp.id],
    });
    assert.equal(modDraftRes.ok, true);
    const soundproofMod = modDraftRes.blueprint;
    assert.equal(soundproofMod.kind, 'custom_mod');
    assert.ok(soundproofMod.atoms.some((a) => a.id === 'noise_delta' && a.amount < 0), 'soundproof mod must have negative noise_delta atom');

    // 2. 通过 Turn Journal 注册 KTV 与隔音插件，搭建供电（柴油发电机）与 KTV 并跨日竣工 + 结算
    const t1 = makeTurn('t1', null, 1, [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ktv-e2e-seed', protagonist: { name: '林野', occupation: '退役工兵' } },
        { v: 1, op: 'custom-blueprint-register', kind: 'custom_building', blueprint: ktvBp },
        { v: 1, op: 'custom-blueprint-register', kind: 'custom_mod', blueprint: soundproofMod },
    ], '[surv:res|wood|+30|储备][surv:res|scrap|+30|储备][surv:res|food|+20|储备][surv:res|water|+20|储备][surv:res|fuel|+16|储备]');

    const t2 = makeTurn('t2', 't1', 2, [
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: ktvBp.id },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'biogas_digester' },
        { v: 1, op: 'assign', survivorId: 'm1', post: 'build:lot-1b' },
        { v: 1, op: 'clock', advance: 4, reason: '施工第1日' },
        { v: 1, op: 'clock', advance: 4, reason: '施工第2日' },
        { v: 1, op: 'clock', advance: 4, reason: '施工第3日' },
    ], '[surv:res|food|+15|补给][surv:res|water|+15|补给]');

    const stateAfterBuild = replayJournal([t1, t2], cfg, { sessionId: 'ktv-e2e' });
    assert.ok(stateAfterBuild.customRegistry.byId[ktvBp.id], 'KTV must be registered in customRegistry.byId');
    assert.ok(stateAfterBuild.customRegistry.buildings[ktvBp.id], 'KTV must be projected into customRegistry.buildings');
    assert.ok(stateAfterBuild.customRegistry.mods[soundproofMod.id], 'soundproof mod must be projected into customRegistry.mods');
    assert.equal(stateAfterBuild.camp.lots['lot-1a'].building?.buildingId, ktvBp.id, 'KTV must be built on lot-1a');

    // 3. KTV 运转一日（未装隔音插件）：检验日结产生士气加成与噪音
    const t3 = makeTurn('t3', 't2', 3, [
        { v: 1, op: 'clock', advance: 4, reason: 'KTV营业首日' },
    ], '[surv:res|food|+10|补给][surv:res|water|+10|补给]');

    const stateWithNoise = replayJournal([t1, t2, t3], cfg, { sessionId: 'ktv-e2e' });
    const noisyReport = stateWithNoise.dayReports[stateWithNoise.dayReports.length - 1];
    assert.ok(noisyReport.customBuildings?.items?.length >= 1, 'day report must record custom building daily settlement');
    const ktvNoisyFx = noisyReport.customBuildings.items.find((i) => i.blueprintId === ktvBp.id);
    assert.ok(ktvNoisyFx, 'KTV daily effect entry must exist');
    assert.ok(ktvNoisyFx.morale > 0, `KTV should grant daily morale > 0, got ${ktvNoisyFx.morale}`);
    assert.ok(ktvNoisyFx.noise > 0, `KTV without soundproofing should emit noise > 0, got ${ktvNoisyFx.noise}`);
    assert.ok(
        noisyReport.morale.breakdown.some((b) => b.key === 'custom_buildings' && b.delta > 0),
        'morale breakdown must include positive custom_buildings contribution',
    );
    const noiseBeforeMod = stateWithNoise.camp.noise.noiseLevel;
    assert.ok(noiseBeforeMod > 0, `camp noise before mod should be > 0, got ${noiseBeforeMod}`);

    // 4. 在 lot-1a 安装自创隔音插件，再跨日结算：检验噪音明显下降/消除且士气维持
    const t4 = makeTurn('t4', 't3', 4, [
        { v: 1, op: 'mod-install', lotId: 'lot-1a', modId: soundproofMod.id, free: true },
        { v: 1, op: 'clock', advance: 4, reason: '加装隔音后次日' },
    ], '[surv:res|food|+10|补给][surv:res|water|+10|补给]');

    const stateAfterMod = replayJournal([t1, t2, t3, t4], cfg, { sessionId: 'ktv-e2e' });
    assert.ok(stateAfterMod.camp.lots['lot-1a'].mods.includes(soundproofMod.id), 'soundproof mod must be installed on lot-1a');
    const quietReport = stateAfterMod.dayReports[stateAfterMod.dayReports.length - 1];
    const ktvQuietFx = quietReport.customBuildings.items.find((i) => i.blueprintId === ktvBp.id);
    assert.ok(ktvQuietFx.noise < ktvNoisyFx.noise, `KTV noise should drop after soundproof mod (${ktvNoisyFx.noise} -> ${ktvQuietFx.noise})`);
    assert.ok(stateAfterMod.camp.noise.noiseLevel < noiseBeforeMod, `camp noise should drop after soundproof mod (${noiseBeforeMod} -> ${stateAfterMod.camp.noise.noiseLevel})`);
    assert.ok(ktvQuietFx.morale > 0, 'KTV must retain positive daily morale after soundproofing');
});

test('Phase 1B+2B UI: camp-panel 2.0 header speed bar, HUD pills, heatmap, industry & blueprints drawers, approval card, story hint, zero SVG', async () => {
    const cfg = loadConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
    const win = dom.window;
    const draftsStore = createMemoryDraftsStore();
    const scope = { key: 's2-ui-test', sessionId: 's2-ui-test' };

    const turns = [
        makeTurn(
            't1',
            null,
            1,
            [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ui2-seed', protagonist: { name: '林野', occupation: '退役工兵', appearance: '留着寸头的坚毅青年，穿着旧工装外套' } }],
            '老陶拍了拍集装箱铁皮说：“不如咱们在院子角落改造一座废土铁皮KTV，晚上放歌给大伙提提神！”[surv:res|wood|+30|补给][surv:res|scrap|+30|补给]',
            '我想造个废土KTV给大家解闷',
        ),
    ];

    const panel = createCampPanel({
        global: win,
        draftsStore,
        replayCampWithDrafts: async () => {
            const pendingItems = draftsStore.getItems(scope);
            const pendingOps = draftsStore.getOps(scope);
            const replayed = replayWithPendingDrafts(turns, pendingOps, cfg, { sessionId: scope.sessionId });
            return {
                ok: true,
                scope,
                config: cfg,
                snapshot: { status: 'idle', headTurnId: 't1', turns },
                pendingItems,
                ...replayed,
            };
        },
    });

    await panel.open();
    const root = win.document.getElementById('igs-survival-camp-panel');
    assert.ok(root, 'camp panel root must mount');
    assert.equal(root.querySelectorAll('svg').length, 0, 'camp panel must have zero inline SVG');

    // 1. 顶栏统一时钟 + 流速控条 + 剧情创意提示胶囊
    assert.ok(root.querySelector('[data-camp-speed-bar="1"]'), 'speed bar must render');
    assert.ok(root.querySelector('[data-story-bp-hint="1"]'), 'story proposal hint pill must render');

    // 2. 底栏电网 / 气候热网 / 噪音胶囊 + T2/T3 工业物资默认收起可展开
    assert.ok(root.querySelector('[data-camp-metric="power-grid"]'), 'power grid metric pill must render');
    assert.ok(root.querySelector('[data-camp-metric="thermal"]'), 'thermal metric pill must render');
    assert.ok(root.querySelector('[data-camp-metric="noise"]'), 'noise metric pill must render');
    assert.equal(root.querySelectorAll('.igs-camp-t2-chip').length, 0, 'T2/T3 chips should be collapsed by default');
    root.querySelector('[data-camp-action="toggle-t2-resources"]').click();
    assert.ok(root.querySelectorAll('.igs-camp-t2-chip').length >= 6, 'T2/T3 chips should expand on click');

    // 3. 切入布防图纸（desk 模式）验证地图热力层切换 + 7 分区特化徽标
    root.querySelector('[data-camp-tab-mode="desk"]').click();
    assert.ok(root.querySelector('[data-camp-heatmap-bar="1"]'), 'heatmap switch bar must render');
    root.querySelector('[data-camp-action="switch-heatmap"][data-heatmap="power"]').click();
    assert.equal(root.querySelector('[data-camp-action="switch-heatmap"][data-heatmap="power"]').getAttribute('data-active'), '1');

    // 4. 切换到「工单（industry）」抽屉：验证热网显示中文分区名（旧砖窑内院而非 kiln_yard）并添加自动化工单
    root.querySelector('[data-camp-action="toggle-drawer"][data-drawer="industry"]').click();
    const industryDrawer = root.querySelector('[data-camp-industry-drawer="1"]');
    assert.ok(industryDrawer, 'industry drawer must render');
    assert.ok(industryDrawer.textContent.includes('旧砖窑内院'), 'thermal zone tag must display Chinese zone name');
    assert.ok(!industryDrawer.textContent.includes('kiln_yard'), 'thermal zone tag must not leak raw kiln_yard ID');
    root.querySelector('[data-camp-action="bill-add"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(draftsStore.getOps(scope).some((o) => o.op === 'bill-set'), 'clicking add bill must enqueue bill-set op');

    // 4b. 营地打开态下在 window capture 阶段拦截 ArrowRight/ArrowLeft，防止穿透触发酒馆 swipe；聚焦 textarea 时放行
    let leakedArrowCount = 0;
    const hostSwipeListener = () => { leakedArrowCount += 1; };
    win.addEventListener('keydown', hostSwipeListener);
    const arrowEvt = new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    win.document.body.dispatchEvent(arrowEvt);
    assert.equal(leakedArrowCount, 0, 'ArrowRight while camp panel is open must not leak to host window listeners');
    assert.equal(arrowEvt.defaultPrevented, true, 'ArrowRight while camp panel is open must call preventDefault()');

    // 5. 切换到「蓝图（blueprints）」抽屉，点击「废土铁皮KTV」示例 → 起草蓝图 → 审批批准立项
    root.querySelector('[data-camp-action="open-drawer"][data-drawer="blueprints"]').click();
    assert.ok(root.querySelector('[data-camp-blueprints-drawer="1"]'), 'blueprints drawer must render');
    const bpTextarea = root.querySelector('[data-bp-proposal-input="1"]');
    bpTextarea.focus();
    const textareaArrowEvt = new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    bpTextarea.dispatchEvent(textareaArrowEvt);
    assert.equal(leakedArrowCount, 1, 'ArrowLeft inside blueprint textarea must remain editable and not be blocked');
    win.removeEventListener('keydown', hostSwipeListener);
    const presetBtn = Array.from(root.querySelectorAll('[data-camp-action="bp-apply-preset"]')).find((b) => b.textContent.includes('废土铁皮KTV'));
    assert.ok(presetBtn, 'KTV quick preset button must exist');
    presetBtn.click();
    root.querySelector('[data-camp-action="bp-request-draft"]').click();
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(root.querySelector('[data-bp-approval-wrap="1"]'), 'kraft engineering blueprint approval card must render');
    const approveBtn = root.querySelector('[data-bp-action="approve"]');
    assert.ok(approveBtn, 'approval card must expose approve button');
    approveBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
        draftsStore.getOps(scope).some((o) => o.op === 'custom-blueprint-register'),
        'approving blueprint draft must enqueue custom-blueprint-register op',
    );

    // 6. 在布防图纸查看空地块 lot-1a：建造目录应包含已批准的「废土铁皮KTV」自创建筑并带「自创」徽标 + 0ms kitbash 缩略图
    const deskTabBtn = root.querySelector('[data-camp-tab-mode="desk"]');
    if (deskTabBtn && deskTabBtn.getAttribute('data-active') !== '1') deskTabBtn.click();
    const lot1aBtn = root.querySelector('[data-camp-select-lot="lot-1a"]');
    assert.ok(lot1aBtn, 'lot-1a must be selectable in desk mode');
    lot1aBtn.click();
    const customBuildCard = root.querySelector('[data-custom-building="1"]');
    assert.ok(customBuildCard, 'approved custom building must appear in lot build catalog');
    assert.ok(customBuildCard.querySelector('[data-kitbash-lot-img]'), 'custom building must render 0ms kitbash image tag');

    // 7. 验证成员页外貌使用 narrativeAppearance（不拼接程序立绘前缀）且全流程零 SVG
    root.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
    await new Promise((r) => setTimeout(r, 20));
    const leadSelectBtn = root.querySelector('[data-camp-action="select-survivor"][data-survivor-id="lead"]');
    if (leadSelectBtn) leadSelectBtn.click();
    const appTexts = Array.from(root.querySelectorAll('.igs-camp-op-appearance')).map((el) => el.textContent || '');
    const appText = appTexts.find((txt) => txt.includes('留着寸头的坚毅青年')) || appTexts.join(' | ');
    assert.ok(appText.includes('留着寸头的坚毅青年'), `expected clean narrative appearance, got: ${appText}`);
    assert.equal(root.querySelectorAll('svg').length, 0, 'camp panel must remain zero inline SVG');

    panel.destroy();
    dom.window.close();
});

test('T-S2-M1-POLISH: compileCustomBlueprint KTV -> renderBlueprintArchiveCardHtml renders benefit atoms, noise/power drawbacks, v2 Chinese cost labels, and non-zero hours', () => {
    const compiled = compileCustomBlueprint({
        kind: 'custom_building',
        name: '废土铁皮KTV',
        proposerName: '老陶',
        description: '集装箱改装点歌房，大幅提振士气但耗电且嘈杂。',
        atoms: [
            { id: 'morale_daily', amount: 3 },
            { id: 'need_satisfy', need: 'recreation', amount: 4 },
            { id: 'power_draw', amount: 4 },
            { id: 'noise_delta', amount: 8 },
        ],
        visualSpec: { shell: 'iron_container', tint: 'rust', props: ['neon_sign', 'speaker_stack'] },
    }, { era: 1 });
    assert.equal(compiled.ok, true);

    const html = renderBlueprintArchiveCardHtml(compiled.blueprint, {
        showApprovalActions: true,
        balanceReport: compiled.balanceReport,
    });
    assert.ok(!html.includes('暂无额外正收益记录'), 'KTV archive card must list benefit atoms instead of empty placeholder');
    assert.ok(!html.includes('无显著副作用'), 'KTV archive card must list noise/power drawback atoms instead of empty placeholder');
    assert.ok(!html.includes('0 工时'), 'KTV archive card must never show 0 工时');
    assert.ok(html.includes('士气'), 'KTV archive card must render morale benefit atom');
    assert.ok(html.includes('耗电') || html.includes('kW'), 'KTV archive card must render power draw drawback');
    assert.ok(html.includes('噪音'), 'KTV archive card must render noise drawback');
    assert.ok(html.includes('老陶'), 'KTV archive card must render proposerName');
    assert.ok(!/\b(?:alloy|component|fuel|ration|chemical|core_cell|scrip)\b/.test(html), 'cost bar must translate v2 resource IDs into Chinese names');
});
