import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import {
    assessInteractionOutlook,
    buildAmbientChatter,
    buildDeepInteractionPrompt,
    buildQuickGreeting,
} from '../src/survival/camp-interaction.js';
import { getBuildingIsoArtUrl, resolveBuildingKind } from '../src/visual/survival/camp-panel-icons.js';
import { buildWastelandV1Kit } from '../src/survival/sprite/kits.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { CAMP_PANEL_CSS, CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

test('default-off illustration & CG: survival unified settings force autoIllustration & CG off and hide CG toolbar buttons', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
    });

    try {
        const snap = appApi.getUnifiedSettings();
        assert.equal(snap.bridge.autoIllustration.enabled, false);
        assert.equal(snap.bridge.autoIllustration.cgEnabled, false);
        assert.equal(snap.bridge.autoIllustration.interludeEnabled, false);
        assert.equal(snap.bridge.autoIllustration.nsfwEnabled, false);
        assert.equal(snap.bridge.autoIllustration.backfillOldFloors, false);
        assert.ok(snap.readerSettings.hiddenBtns.includes('cg-gallery'), 'cg-gallery toolbar button hidden by default');
        assert.ok(snap.readerSettings.hiddenBtns.includes('regen'), 'regen CG toolbar button hidden by default');
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('3D isometric building icons: Lv.1 and Lv.2 upgraded models map distinctly for all 9 building types', () => {
    const ids = ['hearth', 'tent', 'well', 'garden', 'salvage_shed', 'medical', 'wall', 'watchtower', 'workshop'];
    for (const id of ids) {
        const lv1 = getBuildingIsoArtUrl(id, 1);
        const lv2 = getBuildingIsoArtUrl(id, 2);
        assert.ok(lv1.includes('iso-') && lv1.includes('-lv1.webp'), `${id} lv1 should map to iso-*-lv1.webp, got ${lv1}`);
        assert.ok(lv2.includes('iso-') && lv2.includes('-lv2.webp'), `${id} lv2 should map to iso-*-lv2.webp, got ${lv2}`);
        assert.notEqual(lv1, lv2, `${id} lv1 and lv2 must have distinct 3D upgraded art`);
    }
    assert.equal(resolveBuildingKind('salvage_shed', 'production'), 'salvage');
    assert.equal(resolveBuildingKind('watchtower', 'defense'), 'watchtower');
});

test('camp-interaction: greetings, multi-character prompt, and morale + rebellion/assassination replay settlement', () => {
    const cfg = getSampleConfig();
    const lead = { id: 'lead', name: '林野', status: 'member', roleTitle: '营长', dims: { 好感: 0, 信任: 0 } };
    const laotao = { id: 'm1', name: '老陶', status: 'member', roleTitle: '泥瓦木工老手', dims: { 好感: 32, 信任: 20 } };
    const suhe = { id: 'w_suhe', name: '苏禾', status: 'wild', roleTitle: '流浪草药师', dims: { 好感: 15, 信任: 10 } };
    const resentful = { id: 'm2', name: '刀疤', status: 'member', roleTitle: '暴躁打手', grudge: true, dims: { 好感: -35, 信任: -20 } };

    // 1. 融洽多人打招呼
    const warmGreet = buildQuickGreeting({
        target: laotao,
        companions: [suhe],
        camp: { morale: 68 },
        locationLabel: '集水井（内环东）',
        assignedPost: 'lot-1a',
        seed: 2,
    });
    assert.equal(warmGreet.speakerLines.length, 2);
    assert.equal(warmGreet.speakerLines[0].name, '老陶');
    assert.equal(warmGreet.speakerLines[1].name, '苏禾');
    assert.equal(warmGreet.outlook.tone, 'warm');

    // 2. 高危暗流（叛乱/暗杀提示）
    const dangerOutlook = assessInteractionOutlook({ participants: [resentful], camp: { morale: 22 } });
    assert.equal(dangerOutlook.tone, 'danger');
    assert.equal(dangerOutlook.allowRebellionOrAssassination, true);
    assert.ok(dangerOutlook.badges.some((b) => b.label.includes('叛乱') || b.label.includes('暗杀')));

    // 3. 深入互动提示词自动告知正文 AI 主要对话对象及周围不远处自然在场的角色
    const prompt = buildDeepInteractionPrompt({
        target: laotao,
        nearby: [suhe],
        locationLabel: '营地火塘',
        camp: { name: '旧砖窖营火', morale: 65 },
        clock: { day: 2, slotName: '傍晚' },
        customTopic: '商量扩建集水井',
    });
    assert.ok(prompt.includes('主要对话对象') && prompt.includes('老陶'));
    assert.ok(prompt.includes('周围不远处还有其他人在场') && prompt.includes('苏禾'));
    assert.ok(prompt.includes('[surv:favor|'));
    assert.ok(prompt.includes('[surv:morale|'));
    assert.ok(prompt.includes('[surv:incident|'));
    assert.ok(prompt.includes('商量扩建集水井'));

    // 4. 闲逛场景微气泡
    const chat = buildAmbientChatter({ speaker: laotao, listener: suhe, camp: { morale: 60 }, seed: 1 });
    assert.ok(chat.speakerText.length > 0 && chat.listenerText.length > 0);

    // 5. 回合日志重放：[surv:morale|...] + [surv:incident|rebellion/assassination|...] + incident-resolve
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-1',
            ops: [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'interact-seed',
                protagonist: { name: '林野', occupation: '退役工兵' },
            }],
        }).block}`,
        body: '营地火塘初燃，大伙士气振奋。\n[surv:morale|+8|火塘燃起鼓舞人心]\n[surv:res|食物|+3|老陶分享干粮]',
    };
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '深夜巡查发生冲突',
        body: '苏禾情绪失控暗中发动偷袭！\n[surv:morale|-10|突发冲突动摇军心]\n[surv:incident|assassination|苏禾|趁夜在火塘旁拔刀行刺]',
    };
    const afterT2 = replayJournal([t1, t2], cfg, { sessionId: 'sess-inc' });
    // 验证默认暂居角色「苏禾」立绘配方全部命中 wasteland-v1 套件有效部件（绝不退化为剪影）
    const kit = buildWastelandV1Kit();
    const suhePicks = afterT2.survivors.byId.w_suhe.recipe.picks;
    for (const [layerId, partId] of Object.entries(suhePicks)) {
        const layer = kit.layers.find((l) => l.id === layerId);
        assert.ok(layer && layer.parts.some((p) => p.id === partId), `Suhe pick ${layerId}=${partId} must exist in wasteland-v1 kit`);
    }
    assert.equal(afterT2.camp.incidents.length, 1);
    const inc = afterT2.camp.incidents[0];
    assert.equal(inc.kind, 'assassination');
    assert.equal(inc.status, 'active');
    assert.equal(inc.actorName, '苏禾');
    assert.equal(afterT2.survivors.byId.w_suhe.status, 'hostile');
    assert.equal(afterT2.survivors.byId.w_suhe.grudge, true);
    assert.ok(afterT2.survivors.byId.lead.wounds.length >= 1, 'assassination records light wound on lead');
    assert.ok(afterT2.brief.includes('营地危机'), 'camp brief includes active crisis');

    // 平息危机 op 重放恢复士气
    const moraleBeforeResolve = afterT2.camp.morale;
    const t3 = {
        turnId: 't-3',
        parentTurnId: 't-2',
        ordinal: 3,
        input: `镇压危机\n${formatTurnBlock({
            batchId: 'b-3',
            ops: [{ v: 1, op: 'incident-resolve', incidentId: inc.id, resolution: 'combat-victory' }],
        }).block}`,
        body: '成功制服行刺者，营地重归秩序。',
    };
    const afterT3 = replayJournal([t1, t2, t3], cfg, { sessionId: 'sess-inc' });
    assert.equal(afterT3.camp.incidents[0].status, 'resolved');
    assert.equal(afterT3.camp.morale, moraleBeforeResolve + 8);
});

test('2.5D camp panel UI: steady non-shaking buildings, centered worker avatar, passive proximity detection (no manual companion checkboxes)', async () => {
    // 0. 校验建筑无施工/运行抖动动画，且派驻头像居中在建筑中央
    assert.equal(CAMP_PANEL_CSS.includes('igsIsoHammerBounce'), false, 'construction building must not shake/bounce');
    assert.equal(CAMP_PANEL_CSS.includes('igsIsoBreathe'), false, 'running building must not wobble/breathe');
    assert.ok(
        CAMP_PANEL_CSS.includes('.igs-iso-worker-rail') && CAMP_PANEL_CSS.includes('top: 40%') && CAMP_PANEL_CSS.includes('translate(-50%, -50%)'),
        'assigned worker medallion rail must be centered over the building',
    );

    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const submitted = [];
    let readerOpened = 0;

    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-1',
            ops: [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'iso-ui-seed-4',
                protagonist: { name: '林野', occupation: '退役工兵' },
            }],
        }).block}`,
        body: '营火点燃，老陶和苏禾都在营地附近。\n[surv:favor|苏禾|大涨|一同搭手清点药草]',
    };
    const turns = [t1];
    let rev = 1;
    const listeners = new Set();
    const buildSnap = () => {
        const head = turns[turns.length - 1];
        return {
            protocolVersion: 1,
            sessionId: 'sess-iso',
            branchId: 'main',
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            revision: rev,
            headTurnId: head.turnId,
            currentBody: head.body,
            status: 'published',
            snapshotToken: `tok-iso-${rev}`,
        };
    };
    const fakeAcu = {
        async submitZeroLayerInput(text) {
            submitted.push(text);
            const nextTurn = {
                turnId: `t-${turns.length + 1}`,
                parentTurnId: turns[turns.length - 1].turnId,
                ordinal: turns.length + 1,
                input: String(text || ''),
                body: '[igs-scene:旧砖窖营火|上午|阴天]\n[igs-char:老陶|平和|咱俩边修水井边聊。]',
            };
            turns.push(nextTurn);
            rev += 1;
            const snap = buildSnap();
            for (const fn of [...listeners]) {
                fn({ kind: 'changed', revision: snap.revision, headTurnId: snap.headTurnId, snapshot: snap });
            }
            return { ok: true, turnId: nextTurn.turnId };
        },
        zeroLayer: {
            async getSnapshot(q) {
                if (!q || q.version !== 1) return { ok: false };
                return { ok: true, value: buildSnap() };
            },
            async readHistory() {
                return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } };
            },
            subscribe(_q, listener) {
                if (typeof listener === 'function') listeners.add(listener);
                return { ok: true, value: { unsubscribe: () => listeners.delete(listener) } };
            },
        },
    };
    dom.window.AutoCardUpdaterAPI = fakeAcu;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
        igsUi: {
            openLatest: () => { readerOpened += 1; return { ok: true }; },
            open: () => { readerOpened += 1; return { ok: true }; },
            close: () => ({ ok: true }),
            destroy: () => ({ ok: true }),
        },
    });

    // 验证并发 UI 触发 request-stale 时 turnComposer 自动恢复读取且不中断深入互动提交
    let readCalls = 0;
    const origRead = appApi.logicalSource.read.bind(appApi.logicalSource);
    appApi.logicalSource.read = async (opts) => {
        readCalls += 1;
        if (readCalls === 1) return { ok: false, reason: 'request-stale' };
        return origRead(opts);
    };

    try {
        await origRead({ force: true });
        await appApi.openCampPanel({ lotId: 'lot-1a', primaryMode: true });
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(panel);

        // 只检查沙盘原画层；浮层控件与仓库使用原生矢量图标。
        const stage = panel.querySelector('.igs-camp-iso-stage');
        assert.ok(stage?.querySelector('.igs-iso-buildings-layer'));
        assert.equal(stage.querySelectorAll(':scope > svg, .igs-iso-atmosphere svg, .igs-iso-buildings-layer svg').length, 0);
        assert.equal(stage.querySelector('.igs-camp-terrain-bg')?.tagName, 'IMG');
        assert.ok(panel.querySelector('.igs-iso-fx-hearth'), 'running hearth animation renders');
        const roamers = panel.querySelectorAll('[data-camp-roamer-id]');
        assert.ok(roamers.length >= 2, `unassigned survivors & visitors roam on map, got ${roamers.length}`);

        // 2. 切至布防图纸在 lot-1b 建帆布帐篷并派驻老陶施工 -> 切回油画实景后建筑中央出现老陶头像，且老陶停止闲逛
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));
        panel.querySelector('[data-camp-select-lot="lot-1b"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1b"][data-building-id="tent"]').click();
        await new Promise((r) => setTimeout(r, 25));
        const selectEl = panel.querySelector('[data-camp-assign-select="build:lot-1b"]');
        assert.ok(selectEl);
        selectEl.value = 'm1';
        panel.querySelector('[data-camp-action="assign-worker"][data-post="build:lot-1b"]').click();
        await new Promise((r) => setTimeout(r, 25));
        panel.querySelector('[data-camp-tab-mode="oil"]').click();
        await new Promise((r) => setTimeout(r, 15));

        const workerPin = panel.querySelector('.igs-iso-worker-pin[data-survivor-id="m1"]');
        assert.ok(workerPin, 'assigned worker portrait pin should render centered on building');
        assert.equal(panel.querySelector('[data-camp-roamer-id="m1"]'), null, 'assigned worker should stop roaming');
        assert.ok(panel.querySelector('[data-camp-roamer-id="w_suhe"]'), 'unassigned visitor continues roaming');

        // 2b. 跨日竣工帐篷扩容床位 -> 招募苏禾 -> 切至布防图纸将老陶派驻 lot-1a、苏禾派驻相邻 lot-1d
        panel.querySelector('[data-camp-action="clock-advance"][data-steps="4"]').click();
        await new Promise((r) => setTimeout(r, 25));
        panel.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-action="recruit-survivor"][data-survivor-id="w_suhe"]').click();
        await new Promise((r) => setTimeout(r, 25));
        panel.querySelector('[data-camp-action="switch-tab"][data-tab="build"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));

        panel.querySelector('[data-camp-select-lot="lot-1a"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1a"][data-building-id="well"]').click();
        await new Promise((r) => setTimeout(r, 25));
        const selectA = panel.querySelector('[data-camp-assign-select="build:lot-1a"]');
        assert.ok(selectA);
        selectA.value = 'm1';
        panel.querySelector('[data-camp-action="assign-worker"][data-post="build:lot-1a"]').click();
        await new Promise((r) => setTimeout(r, 25));

        panel.querySelector('[data-camp-select-lot="lot-1d"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1d"][data-building-id="farm"]').click();
        await new Promise((r) => setTimeout(r, 25));
        const selectD = panel.querySelector('[data-camp-assign-select="build:lot-1d"]');
        assert.ok(selectD);
        selectD.value = 'w_suhe';
        panel.querySelector('[data-camp-action="assign-worker"][data-post="build:lot-1d"]').click();
        await new Promise((r) => setTimeout(r, 25));
        panel.querySelector('[data-camp-tab-mode="oil"]').click();
        await new Promise((r) => setTimeout(r, 15));

        // 3. 点击建筑中央的老陶头像 -> 弹出立绘 + 打招呼，绝无手动勾选同行人按钮，自动感知附近角色「苏禾」
        const pinLaotao = panel.querySelector('.igs-iso-worker-pin[data-survivor-id="m1"]');
        assert.ok(pinLaotao);
        pinLaotao.click();
        await new Promise((r) => setTimeout(r, 25));
        const modal = panel.querySelector('[data-camp-interact-modal="1"]');
        assert.ok(modal, 'clicking worker pin opens greeting modal');
        assert.ok(modal.textContent.includes('老陶'));
        assert.equal(
            modal.querySelector('[data-camp-action="interact-toggle-companion"]'),
            null,
            'must NOT render manual companion checkboxes',
        );
        const nearbyTag = modal.querySelector('[data-camp-nearby-tag]');
        assert.ok(nearbyTag && nearbyTag.textContent.includes('苏禾'), 'passively shows nearby survivor 苏禾');
        const initialGreet = modal.querySelector('.igs-camp-greet-line')?.textContent || '';
        assert.ok(initialGreet.length > 4);

        // 4. 点击深入互动 -> 关闭面板并自动把「老陶」与「周围不远处还有：苏禾」发给正文 AI
        const deepBtn = modal.querySelector('[data-camp-action="interact-deep-start"]');
        assert.equal(deepBtn?.textContent, '剧情事件');
        assert.equal(modal.querySelector('[data-camp-action="interact-cycle-greeting"]'), null);
        assert.doesNotMatch(modal.textContent, /换一句|盘问|处决/);
        deepBtn.click();
        await new Promise((r) => setTimeout(r, 40));

        assert.equal(panel.getAttribute('data-open'), '0', 'camp panel closes when entering IGS deep interaction');
        assert.ok(submitted.length >= 1, 'deep interaction submits turn to SillyTavern zero-layer composer');
        const sentText = String(submitted[0]?.playerText || submitted[0]?.text || JSON.stringify(submitted[0]));
        assert.ok(sentText.includes('老陶') && sentText.includes('周围不远处还有其他人在场') && sentText.includes('苏禾'), 'submitted prompt automatically tells story AI about nearby 苏禾');
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});
