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
    assert.equal(view.visibleText, '风沙卷过锈铁围墙。\n[igs-char:凛|警惕|东北方有动静。]');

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

test('首个 IGS 标签前的叙事保留；控制块、思考、注释和闭标签后的指令不进入阅读投影', () => {
    const body = `<think>[igs-char:白墨||不要显示]</think><wave_plan>开场</wave_plan>
<content><surv-turn v="1" batch="test">{"ops":[]}</surv-turn><!--说明-->
林野推开门。[igs-scene:旧砖窖|清晨|阴]\n你看见陶青山站在门口。</content>[igs-char:白墨||后记]`;
    const view = toLogicalMessageView({ turnId: 't-1', ordinal: 1, body });
    const payload = buildIgsTextPayload(view, { sceneAssets: { enabled: true } });
    assert.equal(view.body, body);
    assert.equal(view.visibleText, '林野推开门。[igs-scene:旧砖窖|清晨|阴]\n你看见陶青山站在门口。');
    assert.deepEqual(payload.textSegments, ['林野推开门。', '你看见陶青山站在门口。']);
    assert.equal(payload.sceneDirectives.length, 1);
    const unwrapped = '林野推开门。</content>[igs-char:白墨||后记]';
    assert.equal(toLogicalMessageView({ turnId: 't-2', ordinal: 2, body: unwrapped }).text, '林野推开门。');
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
        picks: { base: 'masc_young', outfit: 'engineer', hair: 'messy', gear: 'goggles' },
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
            ? 'https://example.org/lead.png' : 'https://example.org/other.png', source: 'composed-cache' }) },
    });
    t.after(async () => {
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        await igs.shutdown();
        win.close();
    });
    const { lead } = (await igs.replayCampWithDrafts({ force: true })).authoritative.survivors.byId;
    const sprite = await igs.spriteProvider.resolveAsync(lead.name, '平和', { survivor: lead });
    assert.deepEqual(sprite.recipe, recipe);
    assert.equal(sprite.url, 'https://example.org/lead.png');
    assert.equal((await igs.hostAdapter.getCurrentMessage()).text, '我说：[igs-char:林野||出发。]');
    for (const [id, expected] of [[1, '林野'], [2, '陶青山'], [3, '林野']]) {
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
    const composed = await composeSprite(kit, { picks: { base: 'masc_young', outfit: 'engineer', hair: 'messy' } }, {
        loadImage: async src => ({ src }),
        createCanvas: () => ({
            getContext: () => ({ clearRect() {}, drawImage() {}, fillRect() {} }),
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
