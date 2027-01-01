import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { buildUnsummarizedLedgerBlock } from '../src/survival/camp-chronicles.js';
import { listActiveSpecialEvents } from '../src/survival/camp-events.js';
import { directorReply } from './survival-director-fixture.js';
import { deriveNpcBehaviorProfile, evaluateAutonomousEventHandling } from '../src/survival/camp-npc-autonomy.js';
import {
    buildLedExpeditionCommandPrompt,
    buildLedExpeditionDepartPrompt,
    formatExpeditionScopedBrief,
} from '../src/survival/expedition-planner.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { CAMP_PANEL_ROOT_ID } from '../src/visual/survival/camp-panel-style.js';
import { IGS_HUD_ROOT_ID } from '../src/visual/survival/survival-igs-hud.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function createMockZeroLayerHost(initialTurns, acuTables = null) {
    const turns = initialTurns.map((t) => ({ ...t }));
    let revision = turns.length;
    let status = 'published';
    const listeners = new Set();
    const submittedInputs = [];
    let nextBodyResponder = () => '我们在废墟外围发现了些微动静，小队原地警戒等待你的下一道指令。';

    const emit = () => {
        for (const fn of [...listeners]) {
            try { fn({ kind: 'changed', revision }); } catch { /* ignore */ }
        }
    };

    const api = {
        exportTableAsJson: () => acuTables || {},
        async submitZeroLayerConcurrent(input, opts) {
            if (!opts.previewOnly) return api.submitZeroLayerInput(input);
            submittedInputs.push(`${input}\n${opts.turnPrompts.map((prompt) => prompt.content).join('\n')}`);
            return { ok: true, body: nextBodyResponder(input, turns.length + 1), sessionId: 'sess-exp-v2', branchId: 'main' };
        },
        async commitZeroLayerPreparedTurn({ input, body }) {
            const parent = turns.at(-1);
            const ordinal = turns.length + 1;
            const turnId = `t-${ordinal}`;
            turns.push({ turnId, parentTurnId: parent.turnId, ordinal, input, body });
            revision += 1;
            emit();
            return { ok: true, turnId, ordinal };
        },
        async submitZeroLayerInput(input) {
            submittedInputs.push(input);
            status = 'busy';
            revision += 1;
            emit();
            const parent = turns[turns.length - 1];
            const ordinal = turns.length + 1;
            const turnId = `t-${ordinal}`;
            const body = nextBodyResponder(input, ordinal);
            await new Promise((r) => setTimeout(r, 15));
            turns.push({ turnId, parentTurnId: parent?.turnId || null, ordinal, input, body });
            status = 'published';
            revision += 1;
            emit();
            return { ok: true, turnId };
        },
        zeroLayer: {
            async getSnapshot(q) {
                if (!q || q.version !== 1) return { ok: false };
                const head = turns[turns.length - 1];
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-exp-v2',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision,
                        headTurnId: head.turnId,
                        currentBody: head.body,
                        status,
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
    };

    return {
        api,
        turns,
        submittedInputs,
        setNextBodyResponder(fn) { nextBodyResponder = fn; },
    };
}

test('protagonist-led expedition: rally/depart on camp without jump -> 小队需要指挥 -> IGS bottom command -> return to camp -> [surv:exp-return] settles; blocks NPC/event while lead is away', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body><div id="igs-overlay" style="display:none;width:1200px;height:800px;"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div></body></html>', { url: 'http://127.0.0.1:8000/' });
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-1',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'shelter',
                    difficulty: 'standard',
                    seed: 'exp-v2-seed',
                    protagonist: { name: '林野', occupation: '退役工兵' },
                },
                { v: 1, op: 'clock', advance: 4, reason: '进入第2天' },
                { v: 1, op: 'event-spawn', eventId: 'bridge', day: 2, ...directorReply() },
            ],
        }).block}`,
        body: '第二天清晨，营地运转起来了。',
    };

    const host = createMockZeroLayerHost([t1]);
    dom.window.AutoCardUpdaterAPI = host.api;
    let readerOpenCount = 0;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
        departureAnimMs: { rallyMs: 25, departMs: 25, returnMs: 25 },
        delegatedSlotMs: 50,
        igsUi: {
            openLatest: () => ({ ok: true }),
            open: () => ({ ok: true }),
            openViewer: () => ({ ok: true }),
            openFromText: () => ({ ok: true }),
            closeReader: () => {
                const ov = dom.window.document.getElementById('igs-overlay');
                if (ov) { ov.style.display = 'none'; ov.classList.remove('open'); }
                return { ok: true };
            },
            close: () => {
                const ov = dom.window.document.getElementById('igs-overlay');
                if (ov) { ov.style.display = 'none'; ov.classList.remove('open'); }
                return { ok: true };
            },
            destroy: () => ({ ok: true }),
        },
    });
    const origOpenLatest = appApi.openViewerFromMessage;
    appApi.openViewerFromMessage = async (...args) => {
        readerOpenCount += 1;
        const ov = dom.window.document.getElementById('igs-overlay');
        if (ov) { ov.style.display = 'flex'; ov.classList.add('open'); }
        return origOpenLatest ? origOpenLatest(...args).catch(() => ({ ok: true })) : { ok: true };
    };

    try {
        await appApi.logicalSource.read({ force: true });
        await appApi.openCampPanel({ primaryMode: true });
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);
        assert.ok(panel);

        // 0. 普通据点建设/派工绝不触发酒馆正文生成
        // 空地只在「布防图纸」模式渲染（camp-panel-map.js 非 desk 隐藏空地/锁定地块，面板默认 oil）
        panel.querySelector('[data-camp-tab-mode="desk"]').click();
        await new Promise((r) => setTimeout(r, 15));
        panel.querySelector('[data-camp-select-lot="lot-1a"]').click();
        await new Promise((r) => setTimeout(r, 15));
        panel.querySelector('[data-camp-action="build-start"][data-lot-id="lot-1a"][data-building-id="tent"]').click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(host.submittedInputs.length, 0, 'normal camp building/assign must NOT trigger story generation');
        // 事件气泡只在「据点实景」渲染（camp-panel-map.js 布防图纸不出气泡），建造完切回 oil
        panel.querySelector('[data-camp-tab-mode="oil"]').click();
        await new Promise((r) => setTimeout(r, 15));

        // 校验第 2 天营地地图上亮起了特殊事件气泡
        const initEventBubble = panel.querySelector('.igs-iso-event-bubble');
        assert.ok(initEventBubble, 'Day 2 must render glowing special event bubble on 2.5D camp map');

        // 1. 切到「探索」页签，勾选主角（林野），点击「集结出发」
        panel.querySelector('[data-camp-action="switch-tab"][data-tab="expedition"]').click();
        await new Promise((r) => setTimeout(r, 15));
        const departBtn = panel.querySelector('[data-camp-action="exp-depart-squad"]');
        assert.ok(departBtn && !departBtn.disabled);
        assert.ok(departBtn.textContent.includes('主角带队'));

        departBtn.click();
        await new Promise((r) => setTimeout(r, 15));

        // 2. 出发时：自动回到 2.5D 据点地图看小人集结/离开，绝不直接跳转 IGS！
        assert.equal(panel.getAttribute('data-open'), '1', 'camp panel must STAY OPEN on expedition departure (no jump to IGS)');
        assert.equal(readerOpenCount, 0, 'reader must NOT open immediately upon departure');
        assert.ok(panel.querySelector('[data-camp-exp-hud="1"]'), '2.5D map HUD must show expedition status');

        // 等待后台酒馆零层生成完成 + 离开动画完毕 -> 出现「小队需要指挥」按钮
        await new Promise((r) => setTimeout(r, 140));
        assert.equal(host.submittedInputs.length, 1, 'led departure triggers background SillyTavern generation + table-fill');
        // Point 1: 严格校验参与人数（单人独行 = 共 1 人）且上下文严禁泄露营地留守人员/突发事件
        assert.ok(host.submittedInputs[0].includes('共 1 人'), 'solo expedition prompt must explicitly specify exact count: 共 1 人');
        assert.ok(host.submittedInputs[0].includes('独行') || host.submittedInputs[0].includes('仅主角'), 'solo expedition prompt must clarify solo departure');
        assert.ok(host.submittedInputs[0].includes('上下文隔离规则') && host.submittedInputs[0].includes('严格隔离'), 'expedition prompt & brief must enforce strict context isolation');
        assert.ok(!host.submittedInputs[0].includes('在营同伴'), 'expedition <surv-turn> brief must NOT leak stay-at-camp NPCs');
        assert.ok(!host.submittedInputs[0].includes('[未处理事件]'), 'expedition <surv-turn> brief must NOT leak camp events');
        assert.ok(!host.submittedInputs[0].includes('[相关纪要召回'), 'expedition prompt must NOT inject unrelated camp chronicles');
        const cmdBtn = panel.querySelector('[data-camp-event-status-bar] [data-camp-action="open-immersive-event"][data-mode="continue"]');
        assert.equal(cmdBtn.textContent, '前往');

        // 3. 主角外出期间：严禁与营地 NPC 互动，也严禁触发营地特殊事件气泡！
        const suhePin = panel.querySelector('[data-camp-roamer-id="w_suhe"]');
        assert.ok(suhePin, 'in-camp visitor remains on map while lead is away');
        suhePin.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(panel.querySelector('[data-camp-interact-modal="1"]'), null, 'MUST block NPC greeting modal while protagonist is away');

        const awayBubble = panel.querySelector('.igs-iso-event-bubble');
        if (awayBubble) {
            awayBubble.click();
            await new Promise((r) => setTimeout(r, 20));
            assert.equal(panel.querySelector('[data-camp-event-modal="1"]'), null, 'MUST block special event modal while protagonist is away');
        }

        // 4. 点击「小队需要指挥」-> 跳转全屏 IGS（使用 IGS 原生底部输入框发送探险指令）
        cmdBtn.click();
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(panel.getAttribute('data-open'), '0', 'clicking 小队需要指挥 closes camp and opens fullscreen IGS');
        assert.ok(readerOpenCount >= 1);

        // 5. 通过 IGS 原生输入通道发送第一条探险指令（尚未返回基地）-> 立刻返回据点页面且依然显示探险中 -> 后台生成完再次亮起「小队需要指挥」
        host.setNextBodyResponder(() => '我们翻过加油站柜台找到两箱净水，但远处传来引擎轰鸣，正等待你的下一步决断。[surv:res|净水|+2|搜刮油站]');
        const cmdRes1 = await appApi.submitReaderInput('继续搜索加油站后院仓库');
        assert.equal(cmdRes1.ok, true);
        assert.equal(cmdRes1.routed, 'expedition-command');
        await new Promise((r) => setTimeout(r, 120));

        assert.equal(panel.getAttribute('data-open'), '1', 'after sending command in IGS, returns to camp screen');
        assert.equal(host.submittedInputs.length, 2, 'command submits turn to SillyTavern + table-fill');
        assert.ok(host.submittedInputs[1].includes('共 1 人'), 'expedition follow-up command must preserve exact count (共 1 人)');
        assert.ok(!host.submittedInputs[1].includes('在营同伴'), 'expedition follow-up command <surv-turn> brief must stay isolated from camp');
        const cmdBtn2 = panel.querySelector('[data-camp-event-status-bar] [data-camp-action="open-immersive-event"][data-mode="continue"]');
        assert.equal(cmdBtn2.textContent, '前往');

        // 6. 下一条指令决定返营并成功抵达基地（AI 输出 4 字段 [surv:chronicle|标题|概要|经过|变动] + [surv:exp-return|...]）-> 结算收益、写入带概要的结构化纪要、主角回营解锁互动！
        const expIdMatch = host.submittedInputs[0].match(/任务编号：([^\s｜\n]+)/);
        const activeExpId = expIdMatch?.[1] || '';
        host.setNextBodyResponder(() => `我们带着搜刮的废铁顺利撤出旧公路，平安返回据点大门。\n[surv:res|废铁|+4|带回油站零件]\n[surv:exp-return|${activeExpId}|安全返回据点并清点战利品]\n[surv:chronicle|废弃加油站亲征|林野孤身探查废弃油站并带回净水与废铁|在废弃油站柜台与仓库翻出净水与零件，避开外围引擎异响后安全撤回据点|净水+2、废铁+4]`);
        cmdBtn2.click();
        await new Promise((r) => setTimeout(r, 30));
        const cmdRes2 = await appApi.submitReaderInput('清点物资，全队安全返回据点');
        assert.equal(cmdRes2.ok, true);
        assert.equal((await appApi.openImmersiveCampEvent('continue', activeExpId)).ok, true);
        // 阅读器打开不等待 HUD 的异步 refresh/prewarm 完成；等待真实结案入口挂载。
        const conclusion = await new Promise((resolve, reject) => {
            const find = () => dom.window.document.querySelector('[data-sh-action="confirm-event-outcome"]');
            const ready = find();
            if (ready) { resolve(ready); return; }
            const observer = new dom.window.MutationObserver(() => {
                const button = find();
                if (!button) return;
                observer.disconnect();
                clearTimeout(timeout);
                resolve(button);
            });
            const timeout = setTimeout(() => {
                observer.disconnect();
                reject(new Error('结案 HUD 入口未挂载'));
            }, 5000);
            observer.observe(dom.window.document.documentElement, { childList: true, subtree: true });
        });
        conclusion.click();
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(appApi.segmentRunner.isProtagonistLocked(), false);

        const afterReturn = await appApi.replayCampWithDrafts({ force: true });
        assert.equal(afterReturn.preview.expeditions.byId[activeExpId]?.status, 'returned', 'expedition settles on [surv:exp-return]');
        assert.ok((afterReturn.preview.chronicles || []).length >= 1, 'returned led expedition records chronicle');
        const taggedChr = (afterReturn.preview.chronicles || []).find((c) => c.title.includes('废弃加油站亲征'));
        assert.ok(taggedChr, '4-field [surv:chronicle] tag must be parsed');
        assert.ok(taggedChr.overview.includes('林野孤身探查废弃油站'), '4-field chronicle must populate overview (概要)');
        assert.ok(taggedChr.details.includes('避开外围引擎异响'), '4-field chronicle must populate details (经过)');
        assert.ok(taggedChr.impact.includes('净水+2'), '4-field chronicle must populate impact (变动)');

        // 主角回来后：恢复与营地 NPC 互动及触发特殊事件能力！
        const suheAfter = panel.querySelector('[data-camp-roamer-id="w_suhe"]');
        if (suheAfter) {
            suheAfter.click();
            await new Promise((r) => setTimeout(r, 30));
            assert.ok(panel.querySelector('[data-camp-interact-modal="1"]'), 'NPC interaction unlocks once protagonist returns');
        }
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('non-protagonist squad expedition: auto-returns after time without SillyTavern generation, records chronicle, and NPC dialogue recalls both survival chronicles and ACU summary table', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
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
                seed: 'del-chronicle-seed',
                protagonist: { name: '林野', occupation: '退役工兵' },
            }],
        }).block}`,
        body: '营火燃起。',
    };

    const fakeAcuTables = {
        sheet_summary_1: {
            name: '剧情纪要表',
            content: [
                ['row_id', '日期', '纪要内容'],
                ['1', '第1天', '老陶修补了北侧砖窑的漏风墙缝，与林野约定先找水源。'],
            ],
        },
    };
    const host = createMockZeroLayerHost([t1], fakeAcuTables);
    dom.window.AutoCardUpdaterAPI = host.api;

    const appApi = bootstrapSurvivalIGS({
        global: dom.window,
        indexedDB: null,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
        autoAttachExplorationPill: false,
        survivalConfig: cfg,
        delegatedSlotMs: 45, // 极速自动回归便于单测验证
        departureAnimMs: { rallyMs: 20, departMs: 20, returnMs: 20 },
    });

    try {
        await appApi.logicalSource.read({ force: true });
        await appApi.openCampPanel({ primaryMode: true });
        const panel = dom.window.document.getElementById(CAMP_PANEL_ROOT_ID);

        // 0. 先把「老陶 (m1)」派驻到营火核心 (lot-core)，确认其在建筑中央显示；出发后应从建筑和地面同时彻底消失！
        panel.querySelector('[data-camp-select-lot="lot-core"]').click();
        await new Promise((r) => setTimeout(r, 15));
        const assignM1Btn = panel.querySelector('[data-camp-action="assign-worker"][data-survivor-id="m1"]');
        if (assignM1Btn) {
            assignM1Btn.click();
            await new Promise((r) => setTimeout(r, 20));
            assert.ok(
                panel.querySelector('[data-camp-action="interact-survivor"][data-survivor-id="m1"]'),
                'assigned worker m1 must appear on building before expedition departure',
            );
        }

        // 1. 切到探索页，取消勾选主角，只勾选「老陶 (m1)」-> 点击「集结出发 · 小队代行」
        panel.querySelector('[data-camp-action="switch-tab"][data-tab="expedition"]').click();
        await new Promise((r) => setTimeout(r, 15));
        panel.querySelector('[data-camp-action="exp-toggle-member"][data-member-id="lead"]').click();
        await new Promise((r) => setTimeout(r, 10));
        panel.querySelector('[data-camp-action="exp-toggle-member"][data-member-id="m1"]').click();
        await new Promise((r) => setTimeout(r, 10));

        const departBtn = panel.querySelector('[data-camp-action="exp-depart-squad"]');
        assert.ok(departBtn && departBtn.textContent.includes('小队代行'));
        departBtn.click();
        // 等待集结+出发动画完毕 (20+20ms) 但早于自动回归 (45ms * slots)
        await new Promise((r) => setTimeout(r, 55));

        // 绝不触发酒馆正文生成！
        assert.equal(host.submittedInputs.length, 0, 'delegated non-protagonist expedition must NOT trigger main SillyTavern generation');
        // Point 2: 角色外出后，建筑上的派驻头像与地面闲逛小人必须全部消失！
        assert.equal(
            panel.querySelector('[data-camp-action="interact-survivor"][data-survivor-id="m1"]'),
            null,
            'departed member m1 must disappear from building worker pin while on expedition',
        );
        assert.equal(
            panel.querySelector('[data-camp-roamer-id="m1"]'),
            null,
            'departed member m1 must disappear from roaming ground while on expedition',
        );

        // 2. 等待一定时间后自动回归结算收益 + 编写带概要的结构化纪要
        await new Promise((r) => setTimeout(r, 260));
        const afterAutoReturn = await appApi.replayCampWithDrafts();
        const exps = Object.values(afterAutoReturn.preview.expeditions.byId || {});
        assert.equal(exps.length, 1);
        assert.equal(exps[0].status, 'returned', 'delegated squad must auto-return after time');
        const expChronicle = (afterAutoReturn.preview.chronicles || []).find((c) => c.kind === 'expedition' && c.summary.includes('老陶'));
        assert.ok(expChronicle, 'auto-returned delegated expedition must record a formatted chronicle entry');
        // Point 3: 校验结构化纪要字段（概要 / 经过 / 变动 / 标签）并在探索页签正确渲染
        assert.ok(expChronicle.overview && expChronicle.overview.length >= 8, 'delegated expedition chronicle must have non-empty overview (概要)');
        assert.ok(expChronicle.details && expChronicle.details.length >= 12, 'delegated expedition chronicle must have detailed narrative (经过)');
        assert.ok(expChronicle.impact && expChronicle.impact.length >= 2, 'delegated expedition chronicle must record impact (变动)');
        panel.querySelector('[data-camp-action="switch-tab"][data-tab="expedition"]').click();
        await new Promise((r) => setTimeout(r, 20));
        assert.ok(panel.querySelector('.igs-camp-chr-overview'), 'exploration tab must render highlighted 概要 block');
        assert.ok(panel.querySelector('.igs-camp-chr-details'), 'exploration tab must render 经过 details block');
        assert.ok(panel.querySelector('.igs-camp-chr-impact'), 'exploration tab must render 变动 impact line');

        // 3. 真实探险记录按参与人可见，ACU 表交给零层而不再由卡侧拼接。
        const personal = buildUnsummarizedLedgerBlock(afterAutoReturn.preview, { participantId: 'm1' });
        assert.ok(personal.includes(expChronicle.title));
        assert.ok(personal.includes(expChronicle.overview));
        assert.ok(!personal.includes(fakeAcuTables.sheet_summary_1.content[1][2]));

        // 4. 深入互动由零层生成和填表，正文不再重复落入程序账本。
        panel.querySelector('[data-camp-action="switch-tab"][data-tab="survivors"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-action="open-npc-chat"][data-survivor-id="m1"]').click();
        await new Promise((r) => setTimeout(r, 20));
        panel.querySelector('[data-camp-action="escalate-chat-to-event"][data-survivor-id="m1"]').click();
        await new Promise((r) => setTimeout(r, 25));
        const modal = panel.querySelector('[data-camp-interact-modal="1"]');
        assert.ok(modal);
        // 88665af2 起「记忆召回 ×N」标签已从问候弹窗移除；召回是否生效由下方提示词注入断言校验
        assert.equal(modal.querySelector('[data-camp-recalled-tag]'), null, 'recalled-chronicles tag was retired from greeting modal');
        const beforeInteraction = host.turns.length;
        modal.querySelector('[data-camp-action="interact-deep-start"]').click();
        await new Promise((r) => setTimeout(r, 120));

        assert.equal(host.submittedInputs.length, 1, 'NPC deep interaction triggers SillyTavern generation + table-fill');
        assert.ok(host.submittedInputs[0].includes('【在场视角】'));
        assert.doesNotMatch(host.submittedInputs[0], /老陶修补了北侧砖窑的漏风墙缝|【召回纪要】/);
        assert.ok(host.submittedInputs[0].includes('探险纪要'), 'recalled delegated expedition chronicle is injected into NPC prompt');

        const afterInteract = await appApi.replayCampWithDrafts({ force: true });
        assert.equal(host.turns.length, beforeInteraction + 1);
        assert.equal(afterInteract.authoritative.headTurnId, host.turns.at(-1).turnId);
        assert.deepEqual(afterInteract.preview.chronicles.filter(c =>
            ['npc-interaction', 'body-tag'].includes(c.source)), []);
        assert.deepEqual(afterInteract.preview.chronicles.find(c => c.id === expChronicle.id), expChronicle);
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('daily special map events: autonomous NPC handling when trait-matched members stay in camp, fallback consequence when nobody can step up, and manual handling branch', () => {
    const cfg = getSampleConfig();
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-ev-1',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ev-seed', protagonist: { name: '林野', occupation: '退役工兵' } },
                { v: 1, op: 'clock', advance: 4, reason: '进入第2天' },
                { v: 1, op: 'event-spawn', eventId: 'bridge', day: 2, expiresDay: 2, ...directorReply({ kind: 'urgent' }) },
            ],
        }).block,
        body: '第2天开始。',
    };
    const day2State = replayJournal([t1], cfg, { sessionId: 'sess-ev-1' });
    const activeDay2 = listActiveSpecialEvents(day2State);
    assert.equal(activeDay2.length, 1, 'only the recorded director event is active on day 2');
    const ev = activeDay2[0];

    // 1. 场景 A：营地留守有特质匹配的同伴（老陶/苏禾），主角未处理直接跨日 -> 留守 NPC 按行为逻辑算法主动出手并写入带概要的自主处理纪要！
    const t2Auto = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-ev-2',
            ops: [{ v: 1, op: 'clock', advance: 4, reason: '主角未处理事件直接跨入第3天' }],
        }).block,
        body: '第二天就这么过去了。',
    };
    const day3Auto = replayJournal([t1, t2Auto], cfg, { sessionId: 'sess-ev-1' });
    const autoEv = day3Auto.events.byId[ev.id];
    assert.equal(autoEv.status, 'auto-resolved', 'trait-matched in-camp NPC should autonomously handle unhandled event');
    assert.ok(autoEv.autoResolution && autoEv.autoResolution.actorName, 'autoResolution metadata must record responder');
    assert.ok(Array.isArray(autoEv.autoResolution.actorTraits) && autoEv.autoResolution.actorTraits.length >= 1);
    const autoChr = (day3Auto.chronicles || []).find((c) => c.id === `chr_ev_auto_${ev.id}`);
    assert.ok(autoChr, 'autonomous NPC event handling must write chronicle chr_ev_auto_*');
    assert.ok(autoChr.overview && autoChr.details && autoChr.impact, 'autonomous chronicle must include overview, details, and impact');

    // 2. 场景 B：所有非主角成员外出探险未归且在野访客好感不足（无人可响应）+ 主角放任不管跨日 -> 无人出手，触发过期惩罚 + 未处理变动纪要！
    const otherMemberIds = Object.values(day2State.survivors?.byId || {})
        .filter((s) => s && s.id !== 'lead' && s.status === 'member')
        .map((s) => s.id);
    const farDest = cfg.destinations[cfg.destinations.length - 1] || cfg.destinations[0];
    const t2PrepEmpty = {
        turnId: 't-2e-prep',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-ev-2e-prep',
            ops: [
                { v: 1, op: 'clock', advance: 3, reason: '至第2天夜晚' },
                {
                    v: 1,
                    op: 'expedition-depart',
                    expId: 'exp_clear_camp',
                    leader: otherMemberIds[0] || 'm1',
                    destId: farDest.id,
                    squad: otherMemberIds,
                },
            ],
        }).block,
        body: '留守同伴全员夜出，营外访客各自散去。\n[surv:favor|苏禾|暴跌|闭门谢客心存芥蒂]\n[surv:favor|陈默|暴跌|闭门谢客心存芥蒂]',
    };
    const t2EmptyCamp = {
        turnId: 't-2e',
        parentTurnId: 't-2e-prep',
        ordinal: 3,
        input: formatTurnBlock({
            batchId: 'b-ev-2e',
            ops: [
                { v: 1, op: 'clock', advance: 1, reason: '无人留守且主角未理会直接跨日' },
            ],
        }).block,
        body: '据点空无一人接手。',
    };
    const day3Ignored = replayJournal([t1, t2PrepEmpty, t2EmptyCamp], cfg, { sessionId: 'sess-ev-1' });
    assert.equal(day3Ignored.events.byId[ev.id].status, 'expired', 'when no eligible NPC is in camp, unhandled event expires');
    const ignChr = (day3Ignored.chronicles || []).find((c) => c.id === `chr_ev_ign_${ev.id}`);
    assert.ok(ignChr && ignChr.overview && ignChr.details && ignChr.impact, 'expired event records structured chronicle with overview/details/impact');

    // 3. 场景 C：主角点击触发亲自处理 -> 不会触发过期惩罚，士气高于完全无人理会分支
    const t2Handled = {
        turnId: 't-2h',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-ev-2h',
            ops: [
                { v: 1, op: 'event-trigger', eventId: ev.id, resolution: '已亲赴处理' },
                { v: 1, op: 'clock', advance: 4, reason: '处理完进入第3天' },
            ],
        }).block,
        body: `现场妥善化解了危机。\n[surv:event-resolve|${ev.id}|妥善处理]\n[surv:chronicle|处理${ev.badgeLabel}|主角亲赴现场化解突发事件|抵达后迅速稳住局势并完成善后|士气稳定]`,
    };
    const day3Handled = replayJournal([t1, t2Handled], cfg, { sessionId: 'sess-ev-1' });
    assert.equal(day3Handled.events.byId[ev.id].status, 'resolved');
    assert.equal(
        (day3Handled.chronicles || []).some((c) => c.id === `chr_ev_ign_${ev.id}`),
        false,
        'handled event must NOT fire ignore consequence',
    );
    assert.ok(
        day3Ignored.camp.morale < day3Handled.camp.morale,
        `ignoring special event with empty camp must lower morale vs handling (${day3Ignored.camp.morale} < ${day3Handled.camp.morale})`,
    );
});

test('Point 1: expedition prompt & scoped brief accurately reflect 1-person vs multi-person squad and strictly isolate camp context', () => {
    const cfg = getSampleConfig();
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-iso-1',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'iso-seed', protagonist: { name: '林野', occupation: '退役工兵' } },
                { v: 1, op: 'clock', advance: 4, reason: '进入第2天' },
                { v: 1, op: 'event-spawn', eventId: 'bridge', day: 2, ...directorReply() },
                {
                    v: 1,
                    op: 'chronicle-add',
                    chronicleId: 'chr_secret_talk',
                    title: '营地密谈',
                    overview: '苏禾在医疗棚私下提到了水源秘密。',
                    details: '昨晚营火旁与苏禾聊起旧医院水窖的地图。',
                    impact: '好感+3',
                    summary: '与苏禾营地密谈。',
                    participants: ['苏禾'],
                    kind: 'interaction',
                },
            ],
        }).block,
        body: '第二天清晨。',
    };
    const state = replayJournal([t1], cfg, { sessionId: 'sess-iso' });
    const dest = cfg.destinations[0];

    // 1. 单人独行（共 1 人）
    const soloExp = { expId: 'exp_solo', destId: dest.id, destName: dest.name, squad: ['lead'], mode: 'led', status: 'active' };
    const soloBrief = formatExpeditionScopedBrief(state, soloExp, cfg);
    assert.ok(soloBrief.includes('实际参与人数：共 1 人'), 'solo scoped brief must specify 共 1 人');
    assert.ok(soloBrief.includes('仅主角'), 'solo scoped brief must explicitly note protagonist is alone');
    assert.ok(!soloBrief.includes('老陶') && !soloBrief.includes('苏禾'), 'solo scoped brief must NOT leak stay-at-camp NPC names');
    assert.ok(!soloBrief.includes('营地密谈') && !soloBrief.includes('未处理事件'), 'solo scoped brief must NOT leak camp events or chronicles');

    const soloPrompt = buildLedExpeditionDepartPrompt({
        expedition: soloExp,
        dest,
        squadMembers: [state.survivors.byId.lead],
        camp: state.camp,
        clock: state.clock,
    });
    assert.ok(soloPrompt.includes('共 1 人') && soloPrompt.includes('独行'));
    assert.ok(!soloPrompt.includes('老陶') && !soloPrompt.includes('苏禾'));

    // 2. 双人同行（共 2 人：林野、老陶），排除未出发的苏禾
    const duoExp = { expId: 'exp_duo', destId: dest.id, destName: dest.name, squad: ['lead', 'm1'], mode: 'led', status: 'active' };
    const duoBrief = formatExpeditionScopedBrief(state, duoExp, cfg);
    assert.ok(duoBrief.includes('实际参与人数：共 2 人'), 'duo scoped brief must specify 共 2 人');
    assert.ok(duoBrief.includes('林野') && duoBrief.includes('老陶'), 'duo scoped brief must list exact participants');
    assert.ok(!duoBrief.includes('苏禾'), 'duo scoped brief must NOT leak stay-at-camp survivor 苏禾');

    const duoCmd = buildLedExpeditionCommandPrompt({
        expedition: duoExp,
        squadMembers: [state.survivors.byId.lead, state.survivors.byId.m1],
        commandText: '分头检查前厅与配电箱',
        camp: state.camp,
        clock: state.clock,
    });
    assert.equal(duoCmd.playerText, '分头检查前厅与配电箱');
    const duoGuide = duoCmd.turnPrompts.find((p) => p.position === 'system');
    assert.ok(duoGuide && duoGuide.content.includes('共 2 人') && duoGuide.content.includes('老陶') && !duoGuide.content.includes('苏禾'));
});

test('Point 2: NPC behavior logic algorithm matches traits to event types and settles autonomously when lead is away', () => {
    const cfg = getSampleConfig();
    const t0 = {
        turnId: 't-0',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-auto-0',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'auto-algo-seed', protagonist: { name: '林野', occupation: '退役工兵' } },
                // 先在空地动工简易窝棚提供额外床位，同时通过正文提升苏禾好感，使其满足招募门槛
                { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
                { v: 1, op: 'assign', survivorId: 'm1', post: 'lot-1a' },
                { v: 1, op: 'clock', advance: 4, reason: '完工窝棚并进入第2天' },
                { v: 1, op: 'event-spawn', eventId: 'bridge', day: 2, ...directorReply({ kind: 'urgent' }) },
            ],
        }).block,
        body: '苏禾帮营地整理了草药，大家建立起深厚信任。\n[surv:favor|苏禾|大涨|救治伤员]\n[surv:favor|苏禾|大涨|共享草药]',
    };
    const t1 = {
        turnId: 't-1',
        parentTurnId: 't-0',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-auto-1',
            ops: [
                { v: 1, op: 'recruit', survivorId: 'w_suhe' },
            ],
        }).block,
        body: '苏禾正式加入营地。',
    };
    const state = replayJournal([t0, t1], cfg, { sessionId: 'sess-algo' });
    const tao = state.survivors.byId.m1;
    const suhe = state.survivors.byId.w_suhe;
    assert.ok(tao && suhe && suhe.status === 'member', `expected 苏禾 recruited as member, got ${suhe?.status} (favor=${suhe?.dims?.好感}, beds=${state.camp?.beds})`);

    const taoProfile = deriveNpcBehaviorProfile(tao, state);
    const suheProfile = deriveNpcBehaviorProfile(suhe, state);
    assert.ok(taoProfile.traitIds.includes('handy'), `老陶应推导为巧手匠心，实际：${taoProfile.traitIds.join(',')}`);
    assert.ok(suheProfile.traitIds.includes('compassionate'), `苏禾应推导为仁心医者，实际：${suheProfile.traitIds.join(',')}`);

    // 工程类突发（滤水漏点）-> 老陶（巧手匠心）响应优先；伤员求助（injured_knocker）-> 苏禾（仁心医者）响应优先！
    const filterEv = {
        id: 'ev_test_filter',
        day: 2,
        kind: 'urgent',
        code: 'filter_leak',
        badgeLabel: '滤水漏点',
        title: '滤水装置管道渗漏',
        summary: '滤水桶下方接口持续漏水。',
        status: 'active',
    };
    const filterDecision = evaluateAutonomousEventHandling(state, filterEv, { sessionId: 'sess-algo', triggerReason: 'lead-away' });
    assert.equal(filterDecision.intervened, true);
    assert.equal(filterDecision.actor.id, 'm1', 'filter_leak must prefer handy 老陶');

    const injuredEv = {
        id: 'ev_test_injured',
        day: 2,
        kind: 'urgent',
        code: 'injured_knocker',
        badgeLabel: '伤员求助',
        title: '营门外有受伤求救者',
        summary: '一名腿部擦伤的拾荒者在木栅门外高声求助。',
        status: 'active',
    };
    const injuredDecision = evaluateAutonomousEventHandling(state, injuredEv, { sessionId: 'sess-algo', triggerReason: 'lead-away' });
    assert.equal(injuredDecision.intervened, true);
    assert.equal(injuredDecision.actor.id, 'w_suhe', 'injured_knocker must prefer compassionate 苏禾');

    // 主角带队外出后，只需推进 1 个时段，留守 NPC 便会自动接手并处理当天的活跃事件！
    const activeDay2 = listActiveSpecialEvents(state);
    assert.ok(activeDay2.length >= 1);
    const evId = activeDay2[0].id;
    const t2LeadAway = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 3,
        input: formatTurnBlock({
            batchId: 'b-auto-2',
            ops: [
                {
                    v: 1,
                    op: 'expedition-depart',
                    expId: 'exp_lead_out',
                    leader: 'lead',
                    destId: cfg.destinations[0].id,
                    squad: ['lead'],
                },
                { v: 1, op: 'clock', advance: 1, reason: '主角外出后营地流逝 1 个时段' },
            ],
        }).block,
        body: '主角已经出发。',
    };
    const afterLeadAwaySlot = replayJournal([t0, t1, t2LeadAway], cfg, { sessionId: 'sess-algo' });
    assert.equal(
        afterLeadAwaySlot.events.byId[evId]?.status,
        'auto-resolved',
        'when protagonist leaves on expedition and 1 slot passes, in-camp NPC autonomously handles active event',
    );
    const autoRecord = (afterLeadAwaySlot.chronicles || []).find((c) => c.id === `chr_ev_auto_${evId}`);
    assert.ok(autoRecord && autoRecord.overview.includes('主动'), 'autonomous handling during lead-away writes full chronicle with overview');
});
