import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

import { runSurvivalBuild } from '../scripts/build-survival.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildIgsTextPayload } from '../src/scene/message-source.js';
import { createLogicalChatSource } from '../src/survival/logical-chat-source.js';
import { composeSprite } from '../src/survival/sprite/composer.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { createNoTagSpeakerFallback } from '../src/survival/no-tag-speaker-fallback.js';
import {
    stripThinkBlocksForReader,
    toCurrentReaderMessage,
    toLogicalChatList,
    toLogicalMessageView,
} from '../src/survival/logical-message-view.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';
import {
    SLOT_GUARD_STYLE_ID,
    SLOT_HIDDEN_ATTR,
    createZeroLayerSlotGuard,
} from '../src/visual/survival/zero-layer-slot-guard.js';
import {
    EXPLORATION_PILL_ROOT_ID,
    EXPLORATION_PILL_STYLE_ID,
    createExplorationStatusPill,
} from '../src/visual/survival/exploration-status-pill.js';

let buildOutDir = '';
let survivalBundleUrl = '';

before(async () => {
    // 每次测试在临时目录现构当前源码，避免读取仓库里滞后的 app/dist 产物或弄脏工作区。
    buildOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igs-survival-reader-'));
    await runSurvivalBuild({ outDir: buildOutDir });
    survivalBundleUrl = pathToFileURL(path.join(buildOutDir, 'igs-survival.bundle.js')).href;
});

after(() => {
    if (buildOutDir) {
        fs.rmSync(buildOutDir, { recursive: true, force: true });
    }
});

function createFakeZeroLayerApi(initialTurns = []) {
    let turns = initialTurns.map((t) => ({ ...t }));
    let sessionId = 'sess-s09';
    let branchId = 'main';
    let revision = 1;
    let status = 'published';
    let currentBodyOverride = null;
    let failGetSnapshot = null;
    const listeners = new Set();

    const buildSnapshot = () => {
        const head = turns.length ? turns[turns.length - 1] : null;
        return {
            protocolVersion: 1,
            sessionId,
            branchId,
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            headTurnId: head ? head.turnId : null,
            revision,
            status,
            currentBody: currentBodyOverride !== null ? currentBodyOverride : (head ? head.body : '废土营地开场白。'),
            currentPublicState: { availability: 'unavailable', value: null },
            snapshotToken: `tok-${branchId}-${revision}`,
        };
    };

    const emitChanged = () => {
        const snapshot = buildSnapshot();
        for (const fn of [...listeners]) {
            fn({ kind: 'changed', revision: snapshot.revision, headTurnId: snapshot.headTurnId, snapshot });
        }
    };

    return {
        zeroLayer: {
            async getSnapshot({ version }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                if (failGetSnapshot) return { ok: false, error: failGetSnapshot };
                return { ok: true, value: buildSnapshot() };
            },
            async readHistory({ version, snapshotToken, limit = 100 }) {
                if (version !== 1) return { ok: false, error: { code: 'unsupported-version', message: 'v1 only', retryable: false, recoveryAction: '' } };
                const cur = buildSnapshot();
                if (snapshotToken && snapshotToken !== cur.snapshotToken) {
                    return { ok: false, error: { code: 'snapshot-stale', message: 'stale', retryable: true, recoveryAction: 'reload' } };
                }
                return {
                    ok: true,
                    value: {
                        items: turns.slice(-limit).map((t) => ({ ...t })),
                        hasMore: false,
                        nextCursor: null,
                    },
                };
            },
            subscribe(listener) {
                if (typeof listener !== 'function') throw new TypeError('listener required');
                listeners.add(listener);
                listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                return () => listeners.delete(listener);
            },
        },
        _setStatus(nextStatus) {
            status = nextStatus;
            revision += 1;
            emitChanged();
        },
        _setCurrentBody(nextBody) {
            currentBodyOverride = nextBody;
            revision += 1;
            emitChanged();
        },
        _setFail(err) {
            failGetSnapshot = err;
            revision += 1;
            emitChanged();
        },
        _pushTurn(turn) {
            const parentTurnId = turns.length ? turns[turns.length - 1].turnId : null;
            turns.push({
                turnId: turn.turnId,
                parentTurnId,
                ordinal: turns.length + 1,
                input: turn.input || '',
                body: turn.body || '',
            });
            currentBodyOverride = null;
            status = 'published';
            revision += 1;
            emitChanged();
        },
    };
}

test('首个 IGS 标签截断后只去掉前缀未闭合容器的结束标签，保留原始回合及正文', () => {
    const text = '[igs-scene:废土公路|黄昏|阴]\n风穿过车窗。';
    for (const [body, expected] of [
        [`<game>${text}</game>`, text],
        [`<output><story><GAME type="A>B">${text}\n</game></story></output>`, text],
        [`<game>${text}<game>原样</game></game>尾声。`, `${text}<game>原样</game>尾声。`],
        [`<game/><story>前言</story>${text}</game></story>`, `${text}</game></story>`],
        [`<game>${text}</gameplay></game>`, `${text}</gameplay>`],
    ]) {
        const view = toLogicalMessageView({ turnId: 't1', ordinal: 1, body });
        assert.equal(view.visibleText, expected);
        assert.equal(view.body, body);
    }
});

test('正文排除标签清理预填残壳，整楼 IGS 容器不吞正文，也不保留前置示例', () => {
    const text = '[igs-scene:废土公路|黄昏|阴]\n风穿过车窗。';
    const sourceFilter = { enabled: true, textExcludeTags: 'game, status' };
    for (const body of [`${text}</game>`, `<game>${text}`, `<content><game id="1">${text}</game></content>`,
        `<game>${text}</game><status>隐藏状态</status>`,
        `<game>${text}</game>\n[surv:companion|周诚|机械师|灰发]`,
        `<game>[igs-bg:错误示例]</game>${text}<status>状态</status></game>`]) {
        const view = toLogicalMessageView({ turnId: 't1', ordinal: 1, body }, null, null, sourceFilter);
        assert.equal(view.visibleText, text);
        const payload = buildIgsTextPayload(view, { sourceFilter, sceneAssets: { enabled: true } });
        assert.deepEqual(payload.textSegments, ['风穿过车窗。']);
    }
    assert.equal(stripThinkBlocksForReader(`${text}</game>`, sourceFilter), text);
});

test('logical-message-view strips <think>/<thinking> for reader while preserving raw body for tag scanning', () => {
    const raw = '<think>内部推理：此处检查资源和敌人状态</think>\n风沙卷过锈铁围墙。\n[igs-char:凛|警惕|东北方有动静。]';
    assert.equal(stripThinkBlocksForReader(raw), '风沙卷过锈铁围墙。\n[igs-char:凛|警惕|东北方有动静。]');
    assert.equal(stripThinkBlocksForReader('<think>只有思考没有正文</think>'), '<think>只有思考没有正文</think>');

    const view = toLogicalMessageView({
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: '观察四周',
        body: raw,
    });
    assert.equal(view.body, raw, 'raw body must remain untouched');
    assert.equal(view.text.includes('<think>'), false, 'reader text must strip think block');
    assert.equal(view.visibleText, '[igs-char:凛|警惕|东北方有动静。]');

    const current = toCurrentReaderMessage({
        ok: true,
        sessionId: 's',
        branchId: 'main',
        revision: 2,
        headTurnId: 't-1',
        status: 'published',
        currentBody: '<thinking>[igs-scene:预览|早晨]预览思考</thinking>\n最新正文抵达营地。</content>后记',
        turns: [{ turnId: 't-1', parentTurnId: null, ordinal: 1, input: '观察', body: raw }],
    });
    assert.equal(current.ok, true);
    assert.equal(current.message.text, '最新正文抵达营地。');
    assert.ok(current.message.body.includes('<thinking>'));
    assert.equal(buildIgsTextPayload(current.message).sourceKind, 'tagged-content');
    assert.equal(current.messages[0].visibleText, view.visibleText);
});

test('生存版阅读投影从首条 IGS 指令开始，保留两个场景之间和末尾的正文', () => {
    const body = `<wave_plan>六节写作计划</wave_plan>

<content>
> **🕰 起：2029-01-01 07:00:00 ｜ 旧国道边缘荒原 → 止：2029-01-01 07:46:00 ｜ 旧国道加油站外围** <!--wave-clock:1|1|旧城近郊|常态|常规-->
<wave_weather>
当前天气：多云
气温：低温
风向：西北
能见度：良好
</wave_weather>

[igs-scene:旧国道废墟|早晨|多云]

我在断裂的路肩旁重新清点随身物品。
我沿旧国道继续前行。
[igs-scene:旧国道加油站|早晨|多云]
我抵达加油站外围。[surv:time|+1段|沿旧国道勘察并抵达加油站外围]
</content>后记`;
    const view = toLogicalMessageView({ turnId: 't-1', ordinal: 1, body });
    assert.equal(view.body, body);
    assert.equal(view.rawHtml, '');
    assert.equal(view.text, view.visibleText);
    assert.ok(view.visibleText.startsWith('[igs-scene:旧国道废墟|早晨|多云]'));
    assert.doesNotMatch(view.visibleText, /wave_plan|wave_weather|<!--|<\/?content|起：2029|\[surv:|后记/);
    assert.ok(view.visibleText.endsWith('我抵达加油站外围。'));

    const payload = buildIgsTextPayload(view, { sceneAssets: { enabled: true } });
    assert.equal(payload.sourceKind, 'tagged-content');
    assert.equal(payload.usedFallback, false);
    assert.equal(payload.sceneDirectives.length, 2);
    assert.deepEqual(payload.textSegments, ['我在断裂的路肩旁重新清点随身物品。', '我沿旧国道继续前行。', '我抵达加油站外围。']);
});

test('首个有效 IGS 标签前的杂项/思维链裁切；控制块、思考、注释和闭标签后的指令不进入阅读投影', () => {
    const body = `<think>[igs-char:白墨||不要显示]</think><wave_plan>开场</wave_plan>
<content><surv-turn v="1" batch="test">{"ops":[]}</surv-turn><!--说明-->
林野推开门。[igs-scene:旧砖窖|清晨|阴]\n你看见陶青山站在门口。</content>[igs-char:白墨||后记]`;
    const view = toLogicalMessageView({ turnId: 't-1', ordinal: 1, body });
    const payload = buildIgsTextPayload(view, { sceneAssets: { enabled: true } });
    assert.equal(view.body, body);
    assert.equal(view.visibleText, '[igs-scene:旧砖窖|清晨|阴]\n你看见陶青山站在门口。');
    assert.deepEqual(payload.textSegments, ['你看见陶青山站在门口。']);
    assert.equal(payload.sceneDirectives.length, 1);
    const unwrapped = '林野推开门。</content>[igs-char:白墨||后记]';
    assert.equal(toLogicalMessageView({ turnId: 't-2', ordinal: 2, body: unwrapped }).text, '林野推开门。');
});

test('T9: 彻底剥离 <think_nya> 及各类预设思维链并从首个有效 IGS 标签起渲染（无标签纯正文不误清空）', () => {
    // 1. <think_nya> 内含假 [igs-bg:...] 示例：必须先整体剥离再定位真正的 [igs-bg:废土公路]
    const nyaRaw = '<think_nya> ⚠️\n思维过程含 [igs-bg:假示例]\n计划输出废土场景\n</think_nya>\n[igs-bg:废土公路]\n[igs-char:角色|平和|正文]';
    const nyaView = toLogicalMessageView({ turnId: 't-nya-1', ordinal: 1, body: nyaRaw });
    assert.equal(nyaView.body, nyaRaw, 'raw body must stay intact');
    assert.equal(nyaView.visibleText, '[igs-bg:废土公路]\n[igs-char:角色|平和|正文]');
    assert.equal(nyaView.visibleText.includes('<think_nya>'), false);
    assert.equal(nyaView.visibleText.includes('假示例'), false);
    const nyaPayload = buildIgsTextPayload(nyaView, { sceneAssets: { enabled: true } });
    assert.equal(nyaPayload.sourceKind, 'tagged-content');
    assert.equal(nyaPayload.textSegments.join('\n').includes('think_nya'), false);
    assert.equal(nyaPayload.textSegments.join('\n').includes('假示例'), false);
    assert.ok(nyaPayload.textSegments.some((seg) => seg.includes('正文')));

    // 2. 未知自定义预设思维链（<nya_plan>）与未闭合 <think_nya> 前接 [igs-bg:...]：直接从首个有效 IGS 标签渲染
    const customPlan = '<nya_plan>\n多行自定义规划\n不要出现在对话框\n</nya_plan>\n前言废话\n[igs-bg:废土公路]\n[igs-char:角色|平和|抵达公路。]';
    const customView = toLogicalMessageView({ turnId: 't-nya-2', ordinal: 2, body: customPlan });
    assert.equal(customView.visibleText, '[igs-bg:废土公路]\n[igs-char:角色|平和|抵达公路。]');
    assert.equal(customView.visibleText.includes('nya_plan'), false);

    const unclosedNya = '<think_nya> ⚠️\n推理内容未闭合...\n仍未结束\n[igs-bg:废土公路]\n[igs-char:角色|平和|风沙渐歇。]';
    const unclosedView = toLogicalMessageView({ turnId: 't-nya-3', ordinal: 3, body: unclosedNya });
    assert.equal(unclosedView.visibleText, '[igs-bg:废土公路]\n[igs-char:角色|平和|风沙渐歇。]');
    assert.equal(unclosedView.visibleText.includes('<think_nya>'), false);
    const unclosedPayload = buildIgsTextPayload(unclosedView, { sceneAssets: { enabled: true } });
    assert.equal(unclosedPayload.textSegments.join('\n').includes('think_nya'), false);
    assert.ok(unclosedPayload.textSegments.some((seg) => seg.includes('风沙渐歇')));

    // 3. 预设 prefill 仅带孤立闭标签 </think_nya> 及常见 <thought>/<reasoning>/<cot>/<scratchpad>/<Subtext_think>
    const multiCot = [
        '前置预填推理含 [igs-bg:假前情]\n</think_nya>',
        '<reasoning>\n多行推理\n</reasoning>',
        '<cot>链式思考</cot>',
        '<scratchpad>草稿</scratchpad>',
        '<Subtext_think>潜台词</Subtext_think>',
        '<thought>念头</thought>',
        '【igs-scene：旧国道｜黄昏｜阴】',
        '[igs-char:林岚|冷静|往前看。]',
    ].join('\n');
    const multiCotView = toLogicalMessageView({ turnId: 't-nya-4', ordinal: 4, body: multiCot });
    assert.equal(multiCotView.visibleText, '【igs-scene：旧国道｜黄昏｜阴】\n[igs-char:林岚|冷静|往前看。]');

    // 4. <content>...</content> 包装且内部前有思维链/杂项时正常裁切，并丢弃 </content> 后记
    const wrapped = '<think_nya>外部思维含<content>假内容</content></think_nya>\n<content>\n<nya_plan>内部杂项</nya_plan>\n前言说明\n[igs-scene:红砖诊所|清晨|薄雾]\n门轴发出轻响。\n</content>后记摘要';
    const wrappedView = toLogicalMessageView({ turnId: 't-nya-5', ordinal: 5, body: wrapped });
    assert.equal(wrappedView.visibleText, '[igs-scene:红砖诊所|清晨|薄雾]\n门轴发出轻响。');

    // 5. 无任何 IGS 标签的纯正文：剥离 <think_nya> 后保留纯正文，绝不误清空
    const untagged = '<think_nya>\n内部状态检查\n</think_nya>\n远方沙尘卷过断裂的高架桥，营地里一片寂静。';
    const untaggedView = toLogicalMessageView({ turnId: 't-nya-6', ordinal: 6, body: untagged });
    assert.equal(untaggedView.visibleText, '远方沙尘卷过断裂的高架桥，营地里一片寂静。');
    assert.equal(stripThinkBlocksForReader(untagged), '远方沙尘卷过断裂的高架桥，营地里一片寂静。');

    // 6. 开场白（#0）同样剥离 <think_nya> 及未闭合 <think_nya>
    const seedWithUnclosed = '<think_nya> ⚠️\n开场推理\n[igs-scene:废土营地|黄昏|晴]\n炉火微微跳动。';
    assert.equal(stripThinkBlocksForReader(seedWithUnclosed), '[igs-scene:废土营地|黄昏|晴]\n炉火微微跳动。');

    // 7. 生存版接通原版自定义标签排除（bridge.sourceFilter.textExcludeTags）
    const customFilter = { enabled: true, textExcludeTags: 'my_cot\nstatus_panel\nthink_nya' };
    const withCustomCot = '<my_cot>自定义思考含 [igs-bg:假示例]</my_cot>\n[igs-bg:废土公路]\n<status_panel>HP:80</status_panel>\n[igs-char:角色|平和|状态栏已隐藏。]';
    const customFilteredView = toLogicalMessageView({ turnId: 't-nya-7', ordinal: 7, body: withCustomCot }, null, null, customFilter);
    assert.equal(customFilteredView.visibleText, '[igs-bg:废土公路]\n\n[igs-char:角色|平和|状态栏已隐藏。]');
    assert.equal(customFilteredView.visibleText.includes('my_cot'), false);
    assert.equal(customFilteredView.visibleText.includes('假示例'), false);
    assert.equal(customFilteredView.visibleText.includes('HP:80'), false);
    const customPayload = buildIgsTextPayload(customFilteredView, { sourceFilter: customFilter, sceneAssets: { enabled: true } });
    assert.equal(customPayload.textSegments.join('\n').includes('HP:80'), false);
    assert.ok(customPayload.textSegments.some((seg) => seg.includes('状态栏已隐藏')));

    // 关闭 sourceFilter.enabled 时不应用自定义排除列表
    const disabledFilter = { enabled: false, textExcludeTags: 'status_panel' };
    const disabledView = toLogicalMessageView({ turnId: 't-nya-8', ordinal: 8, body: '<status_panel>保留内容</status_panel>\n纯正文。' }, null, null, disabledFilter);
    assert.ok(disabledView.visibleText.includes('保留内容'));
});

test('T9-UI: 生存版设置页暴露「标签过滤 / 正文排除标签」入口，保存后零层阅读器即时排除自定义标签', async (t) => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const win = dom.window;
    const body = '<my_cot>私有思考含 [igs-bg:假示例]</my_cot>\n[igs-scene:废土公路|黄昏|阴]\n<custom_status>HP:50/100</custom_status>\n[igs-char:林岚|冷静|前面有废弃加油站。]';
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        { turnId: 't-1', ordinal: 1, input: '探路', body },
    ]);
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-custom-exclude', chat: [], name1: '林野' }) };
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const bundle = await import(survivalBundleUrl);
    const igs = bundle.bootstrapIGS({
        global: win,
        indexedDB: null,
        autoEnterSurvivalUi: false,
        autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(),
        spriteCache: { get: async () => ({ url: 'https://example.org/sprite.png', source: 'composed-cache' }) },
    });
    t.after(async () => {
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        win.close();
    });

    await igs.logicalSource.read();
    // 1. 打开设置面板 -> 对话皮肤 / 打字机 -> 标签过滤（parse 子页），确认原版 bridge.sourceFilter.textExcludeTags 控件可见
    const openedSettings = igs.openSettings({ page: 'parse' });
    assert.equal(openedSettings.ok, true);
    const excludeTextarea = win.document.querySelector('textarea[data-path="bridge.sourceFilter.textExcludeTags"]');
    const filterSwitch = win.document.querySelector('button[data-switch="bridge.sourceFilter.enabled"]');
    assert.ok(excludeTextarea, 'survival settings parse page must render bridge.sourceFilter.textExcludeTags textarea');
    assert.ok(filterSwitch, 'survival settings parse page must render bridge.sourceFilter.enabled switch');
    win.document.querySelector('#igs-unified-settings [data-action="close"]')?.click();
    assert.equal(win.document.getElementById('igs-unified-settings'), null);

    // 2. 先打开阅读器（此时未配置 my_cot / custom_status）
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true);
    assert.equal(win.document.getElementById('igs-overlay')?.textContent?.includes('HP:50/100'), true);

    // 3. 配置自定义排除标签（my_cot + custom_status）并保存后，重新打开/读取阅读器彻底排除自定义标签且不漏出假示例
    const cur = igs.getUnifiedSettings({});
    const saved = igs.saveUnifiedSettings({
        bridge: {
            ...cur.bridge,
            sourceFilter: {
                ...(cur.bridge.sourceFilter || {}),
                enabled: true,
                textExcludeTags: `${cur.bridge.sourceFilter?.textExcludeTags || ''}\nmy_cot\ncustom_status`,
            },
        },
    });
    assert.equal(saved.ok, true);
    const msgAfter = await igs.hostAdapter.getCurrentMessage();
    assert.equal(msgAfter.visibleText.includes('my_cot'), false);
    assert.equal(msgAfter.visibleText.includes('假示例'), false);
    assert.equal(msgAfter.visibleText.includes('HP:50/100'), false);
    assert.ok(msgAfter.visibleText.startsWith('[igs-scene:废土公路|黄昏|阴]'));

    const reopened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(reopened.ok, true);
    const overlayText = win.document.getElementById('igs-overlay')?.textContent || '';
    assert.equal(overlayText.includes('HP:50/100'), false, 'custom excluded tag must not render in reader');
    assert.equal(overlayText.includes('假示例'), false, 'fake tag inside excluded custom block must not leak');
    assert.ok(overlayText.includes('前面有废弃加油站'), `expected clean dialogue in reader, got: ${overlayText}`);
});

const inferSpeakers = createNoTagSpeakerFallback({
    characters: { 白墨: {}, 小雪: {}, 苏青禾: {} },
    characterAliases: { 白墨: ['老白'] },
    leadName: '林野',
});

test('无标签只投影引号内对白：就近点名、前后相邻句、别名与第一人称', () => {
    for (const [body, expected] of [
        ['白墨看向小雪：「别动！」', '白墨看向小雪：[igs-char:小雪||别动！]'],
        ['“我找小雪。”老白低声说。', '[igs-char:白墨||我找小雪。]老白低声说。'],
        ['白墨点头。\n"知道了。"', '白墨点头。\n[igs-char:白墨||知道了。]'],
        ['「起风了。」\n小雪抬头。', '[igs-char:小雪||起风了。]\n小雪抬头。'],
        ['青禾说：“别跑。”', '青禾说：[igs-char:苏青禾||别跑。]'],
        ['我对白墨说：“走吧。”', '我对白墨说：[igs-char:林野||走吧。]'],
        ['「等等。」我喊住了小雪。', '[igs-char:林野||等等。]我喊住了小雪。'],
        ['我守在门口。风停了。"走。"', '我守在门口。风停了。[igs-char:林野||走。]'],
        ['我先走了。小雪对我说：“再见。”', '我先走了。小雪对我说：[igs-char:小雪||再见。]'],
        ['白墨点头。天黑了。风停了。「我去找小雪。」', '白墨点头。天黑了。风停了。「我去找小雪。」'],
        ['白墨说：“先走。”\n小雪摇头：「不。」', '白墨说：[igs-char:白墨||先走。]\n小雪摇头：[igs-char:小雪||不。]'],
        ['白墨说：“走。”小雪说：“好。”', '白墨说：[igs-char:白墨||走。]小雪说：[igs-char:小雪||好。]'],
        ['白墨低声说：“A|B”', '白墨低声说：“A|B”'],
        ['路牌上写着“营地”。', '路牌上写着“营地”。'],
    ]) {
        const turn = { turnId: 't-1', ordinal: 1, body };
        const view = toLogicalMessageView(turn, null, inferSpeakers);
        assert.equal(view.text, expected, body);
        assert.equal(view.visibleText, expected);
        assert.equal(view.html, `<content>${expected}</content>`);
        assert.equal(view.rawHtml, '');
        assert.equal(view.body, body);
        assert.equal(turn.body, body);
    }
});

test('已有 IGS 指令不猜对白；当前正文覆盖只影响当前显示，历史和原文不含推断标签', () => {
    for (const tag of ['[igs-scene:营地|清晨|阴]', '[igs-fx:风]', '[igs-char:白墨||好的。]', '【igs-thought：小雪｜平和｜嗯】']) {
        const turn = { turnId: 't-1', ordinal: 1, body: `${tag}\n白墨说：“走吧。”` };
        assert.deepEqual(toLogicalMessageView(turn, null, inferSpeakers), toLogicalMessageView(turn));
    }
    const body = '<think>[igs-scene:计划|白天|晴]</think><content>我说：「走。」[surv:time|+1段|出发]</content>';
    const legacy = '[igs-char:白墨|平和|常服|你好。]';
    const legacyView = toLogicalMessageView({ turnId: 't-1', ordinal: 1, body: legacy }, null, inferSpeakers);
    assert.equal(legacyView.body, legacy);
    assert.equal(legacyView.text, '[igs-char:白墨|平和|你好。]');
    const currentBody = '小雪说：“等等。”';
    const snap = { ok: true, turns: [{ turnId: 't-1', ordinal: 1, body }], currentBody };
    const { message, messages } = toCurrentReaderMessage(snap, inferSpeakers);
    assert.equal(message.text, '小雪说：[igs-char:小雪||等等。]');
    assert.equal(message.body, currentBody);
    assert.equal(messages[0].text, '我说：[igs-char:林野||走。]');
    assert.equal(messages[0].body, body);
    assert.equal(toLogicalChatList(snap).chat.at(-1).mes, body);
    const seed = toCurrentReaderMessage({ ok: true, turns: [], currentBody }, inferSpeakers).message;
    assert.equal(seed.rawHtml, message.text);
    assert.equal(seed.body, currentBody);
});

test('生存版宿主按 lead 档案、幸存者和阅读器别名推断说话人，楼层和当前视图一致', async t => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const win = dom.window;
    const input = formatTurnBlock({ batchId: 'b-speakers', ops: [{
        v: 1, op: 'start', seed: 'speaker', scenario: 'shelter', difficulty: 'standard',
        prologue: true, protagonist: { name: '林野', occupation: '退役工兵' },
    }] }).block;
    const tagged = '前言。\n[igs-scene:营地|清晨|阴]\n我说：“你好。”\n[surv:companion|陈默|机械师|灰发]';
    const body = '「出发。」我说。\n陈默说：“好。”\n老白说："等等。"';
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        { turnId: 't-1', ordinal: 1, input, body: tagged },
        { turnId: 't-2', parentTurnId: 't-1', ordinal: 2, input: '出发', body },
    ]);
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-speakers', chat: [], name1: '酒馆用户名' }) };
    win.localStorage.setItem('igs_bridge_config', JSON.stringify({ sceneAssets: {
        characters: { 白墨: { 平和: 'https://example.org/b.png' } }, characterAliases: { 白墨: ['老白'] },
    } }));
    const prevResolver = globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__;
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const bundle = await import(survivalBundleUrl);
    const igs = bundle.bootstrapIGS({
        global: win, indexedDB: null, autoEnterSurvivalUi: false, autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(),
        spriteCache: { get: async () => ({ url: 'https://example.org/composed.png', source: 'composed-cache' }) },
    });
    globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ = win.__IGS_SURVIVAL_SPRITE_RESOLVE__;
    t.after(async () => {
        if (prevResolver === undefined) delete globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__;
        else globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ = prevResolver;
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        win.close();
    });
    await igs.logicalSource.read();
    const current = await igs.hostAdapter.getCurrentMessage();
    assert.equal(current.body, body);
    assert.equal(current.text, '[igs-char:林野||出发。]我说。\n陈默说：[igs-char:陈默||好。]\n老白说：[igs-char:白墨||等等。]');
    assert.equal((await igs.hostAdapter.getMessageById(2)).text, current.text);
    assert.equal(igs.messageHost.readFloor(1).text, tagged);
    assert.equal(igs.messageHost.readFloor(2).text, current.text);
    assert.equal(igs.logicalSource.getCached().turns[1].body, body);
    assert.deepEqual(igs.messageHost.readPreviousAiTexts(3), [tagged, body]);
    const lead = (await igs.replayCampWithDrafts()).preview.survivors.byId.lead;
    const sprite = await igs.spriteProvider.resolveAsync('林野', '平和');
    assert.deepEqual(sprite.recipe.picks, lead.recipe.picks);
    assert.equal((await igs.openViewerFromMessage(2, 'pc', { skipTitle: true })).ok, true);
    const { content } = igs.getState().igsUi.activeReader.snapshot;
    assert.equal(content.speakerKey, '林野');
    assert.equal(content.spriteCharacter, '林野');
    assert.equal(content.spriteImage, sprite.url);
});

test('生存版种子主角、酒馆陈默、回放林野：档案及舞台只用捏脸配方，旁白点名当前存档', async t => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const win = dom.window;
    const recipe = {
        kitId: 'wasteland-v2', kitVersion: '1.1.0',
        picks: { base: 'masc_young', outfit: 'engineer', hair: 'short', gear: 'goggles' },
        palette: { hair: '#231f20' },
    };
    const input = formatTurnBlock({ batchId: 'b-identity', ops: [{
        v: 1, op: 'start', seed: 'identity', scenario: 'shelter', difficulty: 'standard', prologue: true,
        protagonist: { name: '林野', occupation: '退役工兵', appearance: '身穿机修工装，佩戴额头黄铜风镜', recipe },
    }] }).block;
    const turns = [
        { turnId: 't-1', ordinal: 1, input, body: '林野推开门。\n[igs-scene:旧砖窖|清晨|阴]\n[surv:companion|陶青山|机械师|灰发]' },
        { turnId: 't-2', ordinal: 2, parentTurnId: 't-1', input: '观察', body: '你看见陶青山站在门口。' },
        { turnId: 't-3', ordinal: 3, parentTurnId: 't-2', input: '继续', body: '陈默点了点头。' },
        { turnId: 't-4', ordinal: 4, parentTurnId: 't-3', input: '回话', body: '我说：“出发。”' },
    ];
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi(turns);
    win.AutoCardUpdaterAPI.exportTableAsJson = () => ({
        sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '编号', '姓名', '外貌特征'], ['0', 'lead', '主角', '默认行装']] },
    });
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-identity', chat: [], name1: '陈默' }) };
    win.localStorage.setItem('igs_bridge_config', JSON.stringify({ sceneAssets: {
        enabled: true, userCharacter: '旧角色', characterAliases: { 旧角色: ['林野'] },
        characters: { 陈默: { 默认: 'https://example.org/chen.png' }, 旧角色: { 默认: 'https://example.org/old.png' } },
    } }));
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const bundle = await import(survivalBundleUrl);
    const igs = bundle.bootstrapIGS({
        global: win, indexedDB: null, autoEnterSurvivalUi: false, autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(),
        spriteCache: { get: async key => ({ url: key.includes('goggles') && key.includes('#231f20')
            ? 'https://example.org/legacy.png'
            : key.includes('wasteland-v3') && key.includes('masc_young') && key.includes('#231f20')
                ? 'https://example.org/lead.png' : 'https://example.org/other.png', source: 'composed-cache' }) },
    });
    t.after(async () => {
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        win.close();
    });
    const { lead } = (await igs.replayCampWithDrafts({ force: true })).authoritative.survivors.byId;
    const legacy = await igs.spriteProvider.resolveAsync(lead.name, '平和', { survivor: lead, kitId: recipe.kitId });
    assert.deepEqual(legacy.recipe, { ...recipe, gender: 'masc' });
    assert.equal(legacy.url, 'https://example.org/legacy.png');
    const sprite = await igs.spriteProvider.resolveAsync(lead.name, '平和', { survivor: lead });
    assert.deepEqual(lead.recipe, legacy.recipe);
    assert.deepEqual(sprite.recipe, {
        kitId: 'wasteland-v3', kitVersion: igs.spriteProvider.getKit('wasteland-v3').kitVersion,
        gender: 'masc', palette: recipe.palette, picks: { base: 'masc_young', outfit: 'engineer', hair: 'short' },
    });
    assert.equal(sprite.url, 'https://example.org/lead.png');
    assert.equal((await igs.hostAdapter.getCurrentMessage()).text, '我说：[igs-char:林野||出发。]');
    for (const [id, expected] of [[1, '林野'], [2, '陶青山'], [3, '陈默']]) {
        assert.equal((await igs.openViewerFromMessage(id, 'pc', { skipTitle: true })).ok, true);
        const { content } = igs.getState().igsUi.activeReader.snapshot;
        assert.equal(content.userChar.key, '林野');
        assert.equal(content.spriteCharacter, expected, `第 ${id} 楼`);
        if (expected === '林野') assert.equal(content.spriteImage, sprite.url);
    }
    win.document.querySelector('[data-act="relationships"]').click();
    assert.equal(win.document.querySelector('.igs-record-person-portrait img').src, sprite.url);
    assert.equal(igs.getUnifiedSettings({}).bridge.sceneAssets.characters.陶青山, undefined);
});

test('自建苏晚：酒馆同名 NPC 陈默独立入册，舞台和资料页均解析其自己的合成图', async t => {
    const { window } = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const input = formatTurnBlock({ batchId: 'npc-same-name', ops: [{ v: 1, op: 'start', seed: 'npc',
        scenario: 'open_wasteland', difficulty: 'standard', prologue: true,
        protagonist: { name: '苏晚', gender: 'fem', occupation: '医生', appearance: '白大褂',
            recipe: { kitId: 'wasteland-v3', gender: 'fem', picks: { base: 'fem_young', outfit: 'medic', hair: 'bob' } } } }] }).block;
    window.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        { turnId: 't-1', ordinal: 1, input, body: '[surv:companion|陈默|机械师|灰发|男]' },
        { turnId: 't-2', ordinal: 2, parentTurnId: 't-1', input: '继续', body: '[igs-scene:旧国道废墟|清晨|灰烬阴天]\n[igs-char:陈默|平静|我一个人不敢贸然钻进去住。]' },
    ]);
    window.AutoCardUpdaterAPI.exportTableAsJson = () => ({
        sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [
            [null, '编号', '姓名', '身份', '外貌特征', '人际关系'],
            ['0', 'npc_chen', '陈默', '机械师', '灰发', '苏晚:同行'],
        ] },
    });
    window.SillyTavern = { getContext: () => ({ chatId: 'npc-same-name', chat: [], name1: '陈默' }) };
    window.localStorage.setItem('igs_bridge_config', JSON.stringify({ sceneAssets: { enabled: true, userCharacter: '陈默' } }));
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const bundle = await import(survivalBundleUrl);
    const igs = bundle.bootstrapIGS({ global: window, autoEnterSurvivalUi: false, indexedDB: null, autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(), spriteCache: { get: async key => ({ source: 'composed-cache',
            url: key.includes('fem_young') ? 'https://example.org/suwan.png' : 'https://example.org/chenmo.png' }) } });
    t.after(async () => {
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        window.close();
    });
    const { authoritative } = await igs.replayCampWithDrafts({ force: true });
    const people = authoritative.survivors.byId;
    const npc = Object.values(people).find(p => p.name === '陈默');
    assert.equal(npc?.status, 'member');
    const hero = await igs.spriteProvider.resolveAsync('苏晚', '平和', { survivor: people.lead });
    const sprite = await igs.spriteProvider.resolveAsync('陈默', '平静', { survivor: npc });
    assert.equal(sprite.url, 'https://example.org/chenmo.png');
    assert.notEqual(sprite.url, hero.url);
    assert.equal((await igs.openViewerFromMessage(2, 'pc', { skipTitle: true })).ok, true);
    const { content } = igs.getState().igsUi.activeReader.snapshot;
    assert.equal(content.userChar.key, '苏晚');
    assert.equal(content.spriteCharacter, '陈默');
    assert.equal(content.spriteImage, sprite.url);
    const doc = window.document;
    doc.querySelector('[data-act="relationships"]').click();
    const button = [...doc.querySelectorAll('.igs-record-people-list [data-record-act="person"]')]
        .find(el => el.querySelector('strong')?.textContent.trim() === '陈默');
    assert.ok(button, doc.querySelector('#igs-record-panel')?.textContent);
    button.click();
    assert.equal(doc.querySelector('.igs-record-person-portrait img')?.src, sprite.url);
});

test('逻辑回合忽略起点前的闭标签，#0 开场仍保留指令前旁白', () => {
    const scene = '[igs-scene:营地|早晨|多云]';
    const view = toLogicalMessageView({ turnId: 't-1', ordinal: 1, body: `前言</content>[igs-unknown:无效]${scene}正文</content>后记</content>` });
    assert.equal(view.visibleText, `${scene}正文`);

    const seed = toCurrentReaderMessage({ ok: true, turns: [], currentBody: `<start>开场白。${scene}正文</start>` });
    assert.equal(seed.message.text, `开场白。${scene}正文`);
    assert.equal(seed.message.rawHtml, seed.message.text);
});

test('zero-layer-slot-guard hides .acu-zero-layer-body only when snapshot is readable and auto-restores on read failure, fault, or destroy', async () => {
    const dom = new JSDOM(
        '<!doctype html><html><head></head><body><div id="chat"><div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">开场白</div><div class="acu-zero-layer-body">零层正文文本槽</div></div></div></div></body></html>',
        { url: 'http://127.0.0.1:8000/' },
    );
    const api = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '探索', body: '废墟尽头的风声。' },
    ]);
    const source = createLogicalChatSource(() => api);
    const guard = createZeroLayerSlotGuard({ global: dom.window, logicalSource: source });

    try {
        const slotEl = dom.window.document.querySelector('.acu-zero-layer-body');
        // 1. 尚未读到快照前，绝不隐藏
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);

        // 2. 快照读取成功后，通过条件 CSS 属性隐藏，且不触碰 .acu-zero-layer-body 节点本身
        await source.read();
        assert.equal(guard.getState().hidden, true);
        assert.equal(dom.window.document.documentElement.getAttribute(SLOT_HIDDEN_ATTR), '1');
        assert.ok(dom.window.document.getElementById(SLOT_GUARD_STYLE_ID));
        assert.equal(slotEl.textContent, '零层正文文本槽', 'must never mutate .acu-zero-layer-body DOM');

        // 3. 模拟运行时异常 -> 立即恢复显示
        guard.markFault('reader-render-crash');
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);

        // 恢复故障后重新隐藏
        guard.clearFault();
        assert.equal(guard.getState().hidden, true);

        // 4. 模拟零层进入 recovery-required -> 自动恢复文本槽显示
        api._setStatus('recovery-required');
        await source.read({ force: true });
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);

        // 恢复 published 后重新隐藏
        api._setStatus('published');
        await source.read({ force: true });
        assert.equal(guard.getState().hidden, true);

        // 5. 模拟快照读取失败（storage-read-failed）-> 自动恢复文本槽显示
        api._setFail({ code: 'storage-read-failed', message: 'disk error', retryable: true, recoveryAction: '' });
        await source.read({ force: true });
        assert.equal(guard.getState().hidden, false);
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
    } finally {
        guard.destroy();
        source.destroy();
        assert.equal(dom.window.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
        assert.equal(dom.window.document.getElementById(SLOT_GUARD_STYLE_ID), null);
        dom.window.close();
    }
});

test('exploration-status-pill transitions idle -> exploring -> ready-unread -> click opens reader and marks read', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const api = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '第一回合废土正文。' },
    ]);
    const source = createLogicalChatSource(() => api);
    const drafts = createDraftsStore({ indexedDB: null });
    const composer = createTurnComposer({
        logicalSource: source,
        draftsStore: drafts,
        submitZeroLayerInput: async () => ({ ok: true }),
    });
    let openedCount = 0;
    const pill = createExplorationStatusPill({
        global: dom.window,
        logicalSource: source,
        turnComposer: composer,
        draftsStore: drafts,
        onOpenReader: async () => {
            openedCount += 1;
            return { ok: true };
        },
    });

    try {
        pill.mount();
        await source.read();

        const el = dom.window.document.getElementById(EXPLORATION_PILL_ROOT_ID);
        assert.ok(el);
        assert.equal(pill.getState().phase, 'idle');
        assert.equal(pill.getState().label, '阅读正文 · #1');

        // 1. 零层进入 busy（酒馆生成探索正文期间）-> 显示「正在探索…」
        api._setStatus('busy');
        await source.read({ force: true });
        assert.equal(pill.getState().phase, 'exploring');
        assert.equal(pill.getState().label, '正在探索…');
        assert.equal(el.getAttribute('data-explore-phase'), 'exploring');

        // 生成期间玩家在建设页写入 1 条草稿，不阻塞且胶囊附带待同步计数
        await drafts.enqueueOp(
            { sessionId: 'sess-s09', branchId: 'main', headTurnId: 't-1' },
            { v: 1, op: 'build-start', lotId: 'lot-1', buildingId: 'tent' },
        );
        await pill.refresh();
        assert.equal(pill.getState().pendingCount, 1);

        // 2. 酒馆生成完毕，新回合 t-2 发布 -> 切换为「探索完成 · 点击调阅」
        api._pushTurn({ turnId: 't-2', input: '探索废弃加油站', body: '在生锈油罐后找到一箱罐头。' });
        await source.read({ force: true });
        assert.equal(pill.getState().phase, 'ready-unread');
        assert.equal(pill.getState().unread, true);
        assert.equal(pill.getState().label, '探索完成 · 点击调阅');
        assert.equal(el.getAttribute('data-explore-unread'), '1');

        // 3. 点击胶囊 -> 调阅阅读器并清掉未读标记
        const clicked = await pill.click();
        assert.equal(clicked.ok, true);
        assert.equal(openedCount, 1);
        assert.equal(pill.getState().phase, 'idle');
        assert.equal(pill.getState().unread, false);
        assert.equal(pill.getState().label, '阅读正文 · #2');
    } finally {
        pill.destroy();
        source.destroy();
        assert.equal(dom.window.document.getElementById(EXPLORATION_PILL_ROOT_ID), null);
        assert.equal(dom.window.document.getElementById(EXPLORATION_PILL_STYLE_ID), null);
        dom.window.close();
    }
});

test('生存版开启物品演出时可打开首回合，跳过账本事件与物品提及', async (t) => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '营地里还有滤芯。' },
    ]);
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-item-fx', chat: [] }) };
    const igs = bootstrapSurvivalIGS({ global: win, indexedDB: null, autoAttachMagicWand: false, autoEnterSurvivalUi: false });
    t.after(async () => { await igs.shutdown(); win.close(); });
    await igs.logicalSource.read();
    const { readerSettings } = igs.getUnifiedSettings();
    igs.saveUnifiedSettings({ readerSettings: { ...readerSettings, itemFx: { enabled: true, mention: true } } });
    assert.equal(igs.getUnifiedSettings().readerSettings.itemFx.enabled, true);

    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true);
    const { content } = igs.getState().igsUi.activeReader.snapshot;
    assert.match(content.displayText, /滤芯/);
    assert.deepEqual(content.fx.items, []);
    assert.equal(content.fx.itemMentions, undefined);
});

test('生存版阅读器：打开的档案收到合成通知后，剪影自动换为多层立绘和头像', async t => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const win = dom.window;
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '[igs-scene:荒原|清晨|阴]\n起风了。' },
    ]);
    win.AutoCardUpdaterAPI.exportTableAsJson = () => ({
        sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '姓名', '年龄', '外貌', '人际关系'], ['0', '林野', '26', '青年', '']] },
    });
    win.SillyTavern = { getContext: () => ({ chatId: 'chat-portrait', chat: [], name1: '林野' }) };
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    const prevResolver = globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const bundle = await import(survivalBundleUrl);
    const { promise, resolve } = Promise.withResolvers();
    const igs = bundle.bootstrapIGS({
        global: win, autoEnterSurvivalUi: false, indexedDB: null, autoAttachMagicWand: false,
        spriteCache: { get: () => promise },
    });
    // 在浏览器里 globalThis 就是阅读器所在的窗口。
    globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ = win.__IGS_SURVIVAL_SPRITE_RESOLVE__;
    t.after(async () => {
        if (prevResolver === undefined) delete globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__;
        else globalThis.__IGS_SURVIVAL_SPRITE_RESOLVE__ = prevResolver;
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        win.close();
    });
    const kit = igs.spriteProvider.getKit(igs.spriteProvider.getDefaultKitId());
    kit.silhouetteUrl = 'https://example.org/silhouette.png';
    await igs.logicalSource.read();
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true);
    const doc = win.document;
    doc.querySelector('[data-act="relationships"]').click();
    const portrait = () => doc.querySelector('.igs-record-person-portrait img')?.src;
    assert.equal(portrait(), kit.silhouetteUrl);
    const sprite = doc.getElementById('igs-sprite');
    sprite.style.display = 'block';
    sprite.style.backgroundImage = `url("${kit.silhouetteUrl}")`;
    doc.body.insertAdjacentHTML('afterbegin', '<div id="igs-name">林野</div>');
    const composed = await composeSprite(kit, { picks: { base: 'masc_young', outfit: 'engineer', hair: 'short' } }, {
        loadImage: async src => ({ src }),
        createCanvas: (width, height) => ({
            width, height,
            getContext: () => ({
                clearRect() {}, drawImage() {}, fillRect() {},
                getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }),
                putImageData() {},
            }),
            toDataURL: () => 'data:image/webp;base64,YmFzZStvdXRmaXQraGFpcg==',
        }),
    });
    assert.deepEqual(composed.drawnLayers, ['base', 'outfit', 'hair']);
    resolve({ url: composed.url, source: composed.source });
    await new Promise(done => setImmediate(done));
    assert.equal(portrait(), composed.url);
    assert.equal(doc.querySelector('.igs-record-avatar-img').src, composed.url);
    assert.ok(sprite.style.backgroundImage.includes(composed.url));
});

test('bundled igs-survival.bundle.js defaults to wasteland-rust skin, reads logical turns into reader, hides slot and restores on fault', async () => {
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    const dom = new JSDOM(
        '<!doctype html><html><head></head><body><div id="chat"><div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">物理开场白</div><div class="acu-zero-layer-body">零层自有文本槽内容</div></div></div></div></body></html>',
        { url: 'http://127.0.0.1:8000/' },
    );
    const win = dom.window;
    const api = createFakeZeroLayerApi([
        { turnId: 't-1', parentTurnId: null, ordinal: 1, input: '出发', body: '黄昏下的废弃高速路尘土飞扬。' },
        { turnId: 't-2', parentTurnId: 't-1', ordinal: 2, input: '搜索服务区', body: '<think>推理片段不应进对话框</think>\n[igs-char:苏菲|平静|这里还能找到干净的滤芯。]\n冷风吹过破损的玻璃窗。' },
    ]);
    win.AutoCardUpdaterAPI = api;
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-s09-bundle',
            name1: '拓荒者',
            name2: '废土',
            chat: [{ is_user: false, mes: '物理开场白' }],
            eventSource: { on() {}, off() {}, removeListener() {} },
            event_types: {},
        }),
    };

    const bundle = await import(survivalBundleUrl);
    const igs = bundle.bootstrapIGS({
        global: win,
        startupDelayMs: 0,
        indexedDB: null,
        autoAttachMagicWand: false,
    });
    try {
        await igs.logicalSource.read();
        assert.equal(win.document.getElementById(EXPLORATION_PILL_ROOT_ID), null);

        // 1. 默认对话皮肤为 wasteland-rust
        const settings = igs.getUnifiedSettings({});
        assert.equal(settings.readerSettings.dialogSkin, 'wasteland-rust');

        // 2. 快照可读时，条件隐藏零层文本槽
        assert.equal(igs.slotGuard.getState().hidden, true);
        assert.equal(win.document.documentElement.getAttribute(SLOT_HIDDEN_ATTR), '1');

        // 3. 打开最新回合阅读器：渲染废土锈铁皮肤 + 剥离 <think> 后的第 2 回合正文
        const opened = await igs.openLatestAvailable('pc');
        assert.equal(opened.ok, true, JSON.stringify(opened));
        const overlay = win.document.getElementById('igs-overlay');
        assert.ok(overlay, 'reader overlay should mount');
        assert.equal(overlay.getAttribute('data-igs-dialog-skin'), 'wasteland-rust');
        const dialogText = overlay.textContent || '';
        assert.equal(dialogText.includes('推理片段不应进对话框'), false, 'think block must not appear in reader');
        assert.ok(dialogText.includes('滤芯') || dialogText.includes('破损的玻璃窗'), `expected turn 2 text in overlay, got: ${dialogText.slice(0, 200)}`);

        // 4. 回看历史第 1 回合（纯旁白），不得残留第 2 回合的说话人（苏菲）
        const turn1 = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
        assert.equal(turn1.ok, true);
        const turn1Text = win.document.getElementById('igs-overlay')?.textContent || '';
        assert.ok(turn1Text.includes('废弃高速路'));
        assert.equal(turn1Text.includes('苏菲'), false, 'switching turns must not leak previous turn speaker into pure narration');

        // 5. 模拟运行时故障 -> 零层自有文本槽立刻恢复显示
        igs.reportRuntimeFault('simulated-crash');
        assert.equal(igs.slotGuard.getState().hidden, false);
        assert.equal(win.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
    } finally {
        await igs.shutdown();
        assert.equal(win.document.documentElement.hasAttribute(SLOT_HIDDEN_ATTR), false);
        assert.equal(win.document.getElementById(SLOT_GUARD_STYLE_ID), null);
        assert.equal(win.document.getElementById(EXPLORATION_PILL_ROOT_ID), null);
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        dom.window.close();
    }
});
