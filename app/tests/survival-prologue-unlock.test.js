import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { getCampUnlockStatus } from '../src/survival/camp-engine.js';
import { stripThinkBlocksForReader } from '../src/survival/logical-message-view.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { CAMP_LAUNCHER_ID } from '../src/visual/survival/camp-panel-style.js';
import { IGS_HUD_ROOT_ID, IGS_TOOLBAR_SLOT_ID } from '../src/visual/survival/survival-igs-hud.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

function makeStartTurn(protagonist = { name: '林野', occupation: '荒原斥候', appearance: '二十六岁青年男性' }) {
    return {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({
            batchId: 'b-start',
            ops: [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                seed: 'solo-seed-1',
                prologue: true,
                protagonist,
            }],
        }).block}`,
        body: '[igs-scene:旧国道废墟|清晨|灰烬阴天]\n[igs-char:林野|冷静|四周空无一人，得先找到同伴和落脚处。]\n[surv:meet|路人甲|拾荒者|满脸灰尘的独行拾荒者]',
    };
}

function makeFakeZeroLayerEnv(initialTurns = []) {
    const turns = initialTurns.map((t) => ({ ...t }));
    let revision = Math.max(1, turns.length);
    const listeners = new Set();

    const api = {
        async insertRow() { return 1; },
        async setZeroLayerEnabled(enabled) { return { enabled }; },
        zeroLayer: {
            async getSnapshot(query) {
                if (!query || query.version !== 1) return { ok: false, error: { code: 'unsupported-version' } };
                const head = turns.length ? turns[turns.length - 1] : null;
                return {
                    ok: true,
                    value: {
                        protocolVersion: 1,
                        sessionId: 'sess-prologue-test',
                        branchId: 'main',
                        carrierRef: { carrierId: 'c0', swipeId: 0 },
                        revision,
                        headTurnId: head ? head.turnId : null,
                        currentBody: head ? head.body : '',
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
        pushTurn(turn) {
            turns.push(turn);
            revision += 1;
            for (const fn of listeners) fn({ kind: 'changed' });
        },
    };
    return { api, turns };
}

function waitTicks(ms = 60) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function setupPrologueCreator(t, characterRows = []) {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const { api } = makeFakeZeroLayerEnv();
    api.exportTableAsJson = () => ({
        sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '姓名', '编号'], ...characterRows] },
    });
    const ctx = {
        chatId: 'chat-creator', name1: '陈默', chat: [], chatMetadata: {},
        powerUserSettings: { persona_description: '酒馆旧人设' },
        eventTypes: { GENERATION_STARTED: 'gs', GENERATION_ENDED: 'ge', CHAT_CHANGED: 'cc' },
        eventSource: { on() {}, removeListener() {} },
    };
    dom.window.AutoCardUpdaterAPI = api;
    dom.window.SillyTavern = { getContext: () => ctx };
    const requests = [];
    const igs = bootstrapSurvivalIGS({
        global: dom.window, indexedDB: null, startupDelayMs: 0, autoEnterSurvivalUi: false,
        survivalConfig: getSampleConfig(),
        secondaryLlm: { request: async prompt => { requests.push(prompt); return '{"运动":"未学"}'; } },
    });
    t.after(async () => { await igs.shutdown(); dom.window.close(); });
    await igs.logicalSource.read();
    igs.openLatestAvailable = async () => ({ ok: true });
    const confirm = async () => {
        await igs.openProtagonistCreator();
        dom.window.document.querySelector('[data-pc-action="confirm"]').click();
        await new Promise(resolve => setImmediate(resolve));
    };
    const retry = async () => {
        dom.window.document.querySelector('[data-sh-action="retry-prologue"]').click();
        await new Promise(resolve => setImmediate(resolve));
    };
    return { dom, api, ctx, igs, requests, confirm, retry };
}

test('生存版捏脸：同名角色编号不是 lead 时先写入主角，再刷新零层并提交序章', async t => {
    const { api, igs, confirm } = await setupPrologueCreator(t, [['0', '林野', 'npc']]);
    const inserted = Promise.withResolvers();
    const refreshed = Promise.withResolvers();
    const insert = t.mock.method(api, 'insertRow', () => inserted.promise);
    const enable = t.mock.method(api, 'setZeroLayerEnabled', () => refreshed.promise);
    const submit = t.mock.method(igs.turnComposer, 'submitTurn', async () => ({ ok: false, reason: 'not-published' }));

    await confirm();
    assert.equal(insert.mock.callCount(), 1);
    assert.equal(enable.mock.callCount(), 0);
    assert.equal(submit.mock.callCount(), 0);
    inserted.resolve(1);
    await waitTicks(0);
    assert.deepEqual(enable.mock.calls[0].arguments, [true]);
    assert.equal(submit.mock.callCount(), 0);
    refreshed.resolve({ enabled: true });
    await waitTicks(0);
    const [start] = submit.mock.calls[0].arguments[0].extraOps;
    assert.equal(start.op, 'start');
    assert.match(start.protagonist.appearance, /身穿/);
    assert.deepEqual(insert.mock.calls[0].arguments, ['重要角色表', {
        编号: 'lead', 姓名: '林野', 一句话介绍: '退役工兵', 外貌特征: start.protagonist.appearance,
        当前状态: '主角（在场）', 近期记忆与备注: '拆弹其实没什么压力，剪错了反正也不用写检讨。',
    }]);
    assert.equal(enable.mock.callCount(), 1);
    assert.equal(submit.mock.callCount(), 1);
});

test('生存版捏脸：零回合重新确认时表里已有 lead，跳过插入，刷新零层后再提交序章', async t => {
    const { api, igs, confirm } = await setupPrologueCreator(t, [['0', '陈默', 'npc'], ['1', '林野', 'lead']]);
    const refreshed = Promise.withResolvers();
    const insert = t.mock.method(api, 'insertRow');
    const enable = t.mock.method(api, 'setZeroLayerEnabled', () => refreshed.promise);
    const submit = t.mock.method(igs.turnComposer, 'submitTurn', async () => ({ ok: false, reason: 'not-published' }));

    await confirm();
    assert.equal(insert.mock.callCount(), 0);
    assert.deepEqual(enable.mock.calls[0].arguments, [true]);
    assert.equal(submit.mock.callCount(), 0);
    refreshed.resolve({ enabled: true });
    await waitTicks(0);
    assert.equal(enable.mock.callCount(), 1);
    assert.equal(submit.mock.callCount(), 1);
});

test('生存版捏脸：主角插入失败不提交，重试补写后零层刷新失败仍走序章错误提示', async t => {
    const { api, igs, confirm, retry } = await setupPrologueCreator(t);
    const insert = t.mock.method(api, 'insertRow');
    insert.mock.mockImplementationOnce(async () => -1);
    const enable = t.mock.method(api, 'setZeroLayerEnabled', async () => ({ ok: false }));
    const submit = t.mock.method(igs.turnComposer, 'submitTurn');
    const pending = t.mock.method(igs.survivalIgsHud, 'setProloguePending');
    await confirm();
    assert.equal(insert.mock.callCount(), 1);
    assert.equal(enable.mock.callCount(), 0);
    assert.equal(submit.mock.callCount(), 0);
    assert.equal(pending.mock.calls.at(-1).arguments[0].status, 'error');
    assert.equal(pending.mock.calls.at(-1).arguments[0].error, '主角档案写入重要角色表失败');
    await retry();
    assert.equal(insert.mock.callCount(), 2);
    assert.equal(enable.mock.callCount(), 1);
    assert.equal(submit.mock.callCount(), 0);
    assert.equal(pending.mock.calls.at(-1).arguments[0].status, 'error');
});

test('生存版捏脸：只在序章建档发布后分配擅长，同一聊天自动请求失败后不重复触发', async t => {
    const { dom, api, ctx, igs, requests, confirm } = await setupPrologueCreator(t);
    igs.turnComposer.submitTurn = async () => ({ ok: false, reason: 'not-published' });
    await confirm();
    assert.equal(requests.length, 0);
    const turn = makeStartTurn({ name: '林野', occupation: '退役工兵', appearance: '身穿做旧机修工装皮夹克', bio: '曾修复旧国道' });
    ctx.chat = [{ is_user: false, mes: turn.body }];
    const replay = igs.replayCampWithDrafts;
    const gate = Promise.withResolvers();
    igs.replayCampWithDrafts = async opts => { await gate.promise; return replay(opts); };
    igs.turnComposer.submitTurn = async () => ({ ok: true, headTurnId: turn.turnId });
    await confirm();
    assert.equal(igs.survivalIgsHud.getState().prologuePending, true);
    assert.equal(requests.length, 0);
    const sync = t.mock.method(igs.spriteProvider, 'resolveSync');
    dom.window.__IGS_SURVIVAL_SPRITE_RESOLVE__('陈默', '平和', {});
    assert.equal(sync.mock.calls.at(-1).arguments[2].survivor, null, '未发布时也不可将酒馆用户名当成主角');
    dom.window.__IGS_SURVIVAL_SPRITE_RESOLVE__('林野', '平和', {});
    const [, , pending] = sync.mock.calls.at(-1).arguments;
    assert.equal(pending.survivor.id, 'lead');
    assert.equal(pending.survivor.name, '林野');
    assert.ok(pending.recipe.picks);
    api.pushTurn(turn);
    gate.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(igs.survivalIgsHud.getState().prologuePending, false);
    assert.equal(requests.length, 1);
    assert.match(requests[0].user, /可分配技能：/);
    assert.match(requests[0].user, /姓名：林野[\s\S]*身份：退役工兵[\s\S]*外貌：身穿做旧机修工装皮夹克[\s\S]*背景：曾修复旧国道[\s\S]*工程抢修.*掩体构筑.*拆解回收/);
    assert.doesNotMatch(requests[0].user, /酒馆旧人设/);
    const access = igs.chatStore.get().attributeAccess;
    assert.equal(access.readHero('陈默').ok, false, '酒馆默认 userName 绝不可冒充生存版自建主角');
    const hero = access.readHero('林野');
    assert.equal(hero.ok, true, hero.reason);
    assert.deepEqual(hero.view.scores, { str: 14, dex: 11, con: 14, int: 12, wis: 11, cha: 10 });
    const scores = { ...hero.view.scores, str: 16, con: 12 };
    const input = formatTurnBlock({ batchId: 'b-edited', ops: [{
        v: 1, op: 'combat-panel', kind: 'table-append', table: 'attribute', entries: [{
            id: `hero-base|${hero.view.key}`, type: 'hero-base', character: hero.view.key,
            createdAt: 2, anchor: null, change: '初始化', payload: { scores },
        }],
    }] }).block;
    api.pushTurn({ turnId: 't-2', parentTurnId: turn.turnId, ordinal: 2, input, body: '天色暗了。' });
    const init = t.mock.method(access, 'initHero');
    await confirm();
    assert.equal(requests.length, 1);
    assert.equal(init.mock.callCount(), 0);
    assert.deepEqual(access.readHero('林野').view.scores, scores);
});

test('solo prologue: spawns ONLY lead (1 person), requires BOTH companion and base to unlock camp', () => {
    const cfg = getSampleConfig();
    const t1 = makeStartTurn();
    const s1 = replayJournal([t1], cfg, { sessionId: 'solo-test' });

    const allSurvs = Object.values(s1.survivors.byId);
    const members = allSurvs.filter((s) => s.status === 'member');
    assert.equal(members.length, 1, 'prologue start must have ONLY 1 member (lead); wild [surv:meet] does not count as companion');
    assert.equal(members[0].id, 'lead');
    assert.equal(members[0].name, '林野');
    assert.equal(s1.camp.memberCount, 1);
    assert.equal(s1.camp.established, false);
    assert.equal(s1.camp.baseFound, false);
    const u1 = getCampUnlockStatus(s1);
    assert.equal(u1.unlocked, false);
    assert.equal(u1.hasCompanion, false);
    assert.equal(u1.hasBase, false);
    assert.ok(s1.brief.includes('仅主角 1 人独行'), 'brief must warn AI protagonist is alone');
    assert.ok(s1.brief.includes('[surv:companion|'), 'brief must instruct companion tag');

    // Turn 2: 找到根据地但还没找到同伴 -> 仍未解锁据点！
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '勘察废旧砖窑',
        body: '砖窑墙体完好，可以作为根据地。\n[surv:camp-establish|旧砖窖避难所|背靠废弃砖窑与浅井|残存木材]',
    };
    const s2 = replayJournal([t1, t2], cfg, { sessionId: 'solo-test' });
    const u2 = getCampUnlockStatus(s2);
    assert.equal(u2.hasBase, true, 'baseFound should be recorded');
    assert.equal(u2.hasCompanion, false, 'still 0 companions');
    assert.equal(u2.unlocked, false, 'camp MUST stay locked without a companion');
    assert.equal(s2.camp.established, false);
    assert.equal(s2.camp.name, '旧砖窖避难所');

    // Turn 3: 找到第 1 名同伴 -> 双条件齐备，立即自动解锁据点建设！
    const t3 = {
        turnId: 't-3',
        parentTurnId: 't-2',
        ordinal: 3,
        input: '救下废墟中的拾荒机械师并邀其同行',
        body: '顾明点头同意和你一起立足。\n[surv:companion|顾明|机械师|三十岁短发男性，深色工装夹克]',
    };
    const s3 = replayJournal([t1, t2, t3], cfg, { sessionId: 'solo-test' });
    const u3 = getCampUnlockStatus(s3);
    assert.equal(u3.hasCompanion, true);
    assert.equal(u3.companionCount, 1);
    assert.equal(u3.hasBase, true);
    assert.equal(u3.unlocked, true, 'camp MUST auto-unlock once companion joins and base was already found');
    assert.equal(s3.camp.established, true);
    assert.equal(s3.camp.memberCount, 2);

    const guming = Object.values(s3.survivors.byId).find((s) => s.name === '顾明');
    assert.ok(guming && guming.status === 'member', 'companion should be a camp member');
    assert.equal(cfg.spriteKit.id, 'wasteland-v3');
    assert.equal(guming.recipe.kitId, cfg.spriteKit.id, 'companion gets auto-derived sprite recipe');
    assert.equal(guming.recipe.gender, 'masc');
    assert.ok(s3.chronicles.some((c) => c.title.includes('顾明')), 'companion join recorded in chronicles');

    // Verify display text strips [surv:companion|...] cleanly
    const stripped = stripThinkBlocksForReader(t3.body);
    assert.ok(!stripped.includes('[surv:companion|'), 'companion tag must be hidden in reader view');
});

test('solo prologue reverse order: companion first stays locked until base is established', () => {
    const cfg = getSampleConfig();
    const t1 = makeStartTurn();
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '在诊所遇见医护同行',
        body: '沈青决定与你结伴同行。\n[surv:companion|沈青|战地医护|二十六岁高马尾女性，白大褂]',
    };
    const s2 = replayJournal([t1, t2], cfg, { sessionId: 'solo-rev' });
    const u2 = getCampUnlockStatus(s2);
    assert.equal(u2.hasCompanion, true);
    assert.equal(u2.hasBase, false);
    assert.equal(u2.unlocked, false, 'companion alone without base must NOT unlock camp');

    const t3 = {
        turnId: 't-3',
        parentTurnId: 't-2',
        ordinal: 3,
        input: '在红砖诊所扎营',
        body: '你们清理了二楼大门，决定在此建立根据地。\n[surv:camp-establish|红砖诊所据点|二层砖混结构易守难攻|残余急救药箱]',
    };
    const s3 = replayJournal([t1, t2, t3], cfg, { sessionId: 'solo-rev' });
    const u3 = getCampUnlockStatus(s3);
    assert.equal(u3.unlocked, true, 'both companion and base satisfied -> unlocked');
    assert.equal(s3.camp.name, '红砖诊所据点');
});

// 只测舞台和入口流转，跳过 jsdom 对整套皮肤的 CSS 计算。
function skipSkinLayout(win) {
    const create = win.document.createElement.bind(win.document);
    win.document.createElement = (tag, ...args) => {
        const el = create(tag, ...args);
        if (tag === 'style') el.type = 'text/plain';
        return el;
    };
    win.scrollTo = () => {};
}

test('UI flow: prologue auto-opens fullscreen IGS, closes to welcome and embeds only on explicit request', async () => {
    const cfg = getSampleConfig();
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="chat">
        <div class="mes" mesid="0" is_user="false">
          <div class="mes_block">
            <div class="mes_text"><div class="opening-card">旧开场白卡片</div></div>
            <div class="acu-zero-layer-body"></div>
          </div>
        </div>
      </div>
    </body></html>`, { url: 'http://127.0.0.1:8000/' });

    const { api: fakeAcu } = makeFakeZeroLayerEnv([makeStartTurn()]);
    skipSkinLayout(dom.window);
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
        await waitTicks(80);

        // 1. 序章聊天加载后自动直接进入全屏 IGS（web 模式），绝不显示据点悬浮按钮！
        const ov = dom.window.document.getElementById('igs-overlay');
        assert.ok(ov, 'fullscreen IGS overlay should auto-open on prologue load');
        assert.equal(ov.classList.contains('igs-mode-embedded'), false, 'prologue auto-entry must be fullscreen IGS');

        assert.equal(dom.window.document.getElementById(CAMP_LAUNCHER_ID), null);

        // 2. 尝试打开据点主界面应被拦截返回 camp-locked
        const blocked = await appApi.openCampMain({ redirectToReader: false });
        assert.equal(blocked.ok, false);
        assert.equal(blocked.reason, 'camp-locked');

        // 3. 使用 IGS 原生状态栏（#igs-status-hud）与原生底部输入框（#igs-input），绝无多余的独立顶栏/立绘条/输入框！
        await appApi.survivalIgsHud.refresh();
        const nativeHud = ov.querySelector('#igs-status-hud');
        assert.ok(nativeHud && !nativeHud.hasAttribute('hidden'), 'native IGS #igs-status-hud must be visible');
        assert.ok(nativeHud.textContent.includes('同伴') && nativeHud.textContent.includes('0/1') && nativeHud.textContent.includes('根据地'), 'native status HUD displays prologue companion/base metrics');
        const nativeInput = ov.querySelector('#igs-input');
        assert.ok(nativeInput, 'native IGS #igs-input exists for player action');
        const legacyHudEl = dom.window.document.getElementById(IGS_HUD_ROOT_ID);
        assert.equal(legacyHudEl?.querySelector('.igs-sh-top') ?? null, null, 'must NOT render duplicate survival top bar');
        assert.equal(legacyHudEl?.querySelector('.igs-sh-cast-strip') ?? null, null, 'must NOT render duplicate left portrait strip');
        assert.equal(legacyHudEl?.querySelector('.igs-sh-composer') ?? null, null, 'must NOT render duplicate composer box');
        assert.equal(ov.querySelector('[data-sh-action="go-camp"]'), null, 'go-camp button must NOT exist in prologue');
        assert.equal(ov.querySelector('[data-sh-action="open-establish"]'), null, 'open-establish button hidden while 0 companions');

        // jsdom 没有布局，给全屏舞台设置可见宽度，发布新回合仍要直达正文。
        Object.defineProperty(ov, 'offsetWidth', { value: 1280 });
        fakeAcu.pushTurn({ turnId: 't-2', parentTurnId: 't-1', ordinal: 2, input: '继续前行', body: '前方有一座木桥。' });
        await waitTicks(100);
        assert.equal(appApi.getState().igsUi.activeReader.snapshot.messageId, 2);
        assert.equal(dom.window.document.querySelector('#igs-survival-welcome[data-open="1"]'), null);

        // 4. 退出不播放正文。只有主动点继续后才能重进序章。
        const closeBtn = dom.window.document.querySelector('#igs-overlay [data-act="close"]');
        assert.ok(closeBtn, 'fullscreen IGS close button should exist');
        closeBtn.click();
        await waitTicks(100);
        const doc = dom.window.document;
        assert.equal(doc.querySelector('#chat [data-igs-embedded-host]'), null);
        assert.equal(appApi.getState().igsUi.activeReader, null);
        doc.querySelector('#igs-survival-welcome[data-open="1"] [data-welcome-continue]').click();
        await waitTicks();
        assert.equal(appApi.getState().igsUi.activeReader.snapshot.messageId, 2);
        assert.equal(appApi.getState().igsUi.activeReader.mode, 'web');

        // 5. 显式内嵌仍替换静态开场白，不破坏零层槽位。
        assert.equal((await appApi.openEmbeddedFloor()).ok, true);
        const mes0 = dom.window.document.querySelector('#chat .mes[mesid="0"]');
        const mesBlock = mes0.querySelector('.mes_block');
        const mesText = mes0.querySelector('.mes_text');
        const zlSlot = mes0.querySelector('.acu-zero-layer-body');
        const embeddedHost = mes0.querySelector('[data-igs-embedded-host="1"]');
        const embeddedOv = embeddedHost?.querySelector('#igs-overlay.igs-mode-embedded');

        assert.ok(embeddedHost, 'embedded IGS host should mount inside .mes[mesid="0"]');
        assert.ok(embeddedOv, 'embedded IGS overlay should be mounted inside floor 0');
        assert.equal(mesText.style.display, 'none', 'static opening .mes_text must be hidden when IGS floor page is mounted');
        assert.equal(zlSlot.parentElement, mesBlock, '.acu-zero-layer-body must stay untouched under .mes_block');
        assert.equal(zlSlot.childElementCount, 0, '.acu-zero-layer-body must remain an empty leaf slot');

        await appApi.survivalIgsHud.refresh();
        assert.equal(embeddedHost.querySelector('#igs-survival-embedded-bar'), null, 'must NOT render duplicate embedded top bar');
        const embeddedNativeHud = embeddedOv.querySelector('#igs-status-hud');
        assert.ok(embeddedNativeHud && !embeddedNativeHud.hasAttribute('hidden'), 'embedded IGS uses native #igs-status-hud');
        const toolbarSlot = embeddedOv.querySelector(`#${IGS_TOOLBAR_SLOT_ID}`);
        assert.ok(toolbarSlot, 'embedded IGS mounts compact action slot inside native #igs-ctrl-bar');
        assert.equal(toolbarSlot.querySelector('[data-sh-action="go-camp"]'), null, 'toolbar slot hides camp button before unlock');
        assert.ok(toolbarSlot.querySelector('[data-sh-action="enter-fullscreen"]'), 'toolbar slot has fullscreen expand button');
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('UI flow: already-unlocked started chat enters camp without playing the latest story on floor 0', async () => {
    const cfg = getSampleConfig();
    const t1 = makeStartTurn();
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: '找到同伴并建立据点',
        body: '[igs-scene:旧砖窖避难所|下午|晴]\n[igs-char:陈默|平和|这处砖窑很结实，咱们安顿下来吧。]\n[surv:companion|陈默|机械师|三十岁短发男]\n[surv:camp-establish|旧砖窖避难所|背风砖窑|木材]',
    };
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="chat">
        <div class="mes" mesid="0" is_user="false">
          <div class="mes_block">
            <div class="mes_text"><div class="opening-card">旧开场白</div></div>
            <div class="acu-zero-layer-body"></div>
          </div>
        </div>
      </div>
    </body></html>`, { url: 'http://127.0.0.1:8000/' });

    const { api: fakeAcu } = makeFakeZeroLayerEnv([t1, t2]);
    skipSkinLayout(dom.window);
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
        await waitTicks(100);

        const mes0 = dom.window.document.querySelector('#chat .mes[mesid="0"]');
        assert.equal(appApi.campPanel.getState().open, true);
        assert.equal(mes0.querySelector('[data-igs-embedded-host]'), null);
        appApi.campPanel.close();
        assert.equal((await appApi.openEmbeddedFloor()).ok, true);
        const mesText = mes0.querySelector('.mes_text');
        const embeddedHost = mes0.querySelector('[data-igs-embedded-host="1"]');
        const embeddedOv = embeddedHost?.querySelector('#igs-overlay.igs-mode-embedded');
        assert.ok(embeddedHost && embeddedOv, 'explicit embedded reader still mounts on floor 0');
        assert.equal(mesText.style.display, 'none', 'opening card must be replaced by embedded IGS floor page');

        assert.ok(dom.window.document.getElementById(CAMP_LAUNCHER_ID), '已建营保留独立回营入口');

        await appApi.survivalIgsHud.refresh();
        const toolbarSlot = embeddedOv.querySelector(`#${IGS_TOOLBAR_SLOT_ID}`);
        assert.ok(toolbarSlot?.querySelector('[data-sh-action="go-camp"]'), 'native toolbar slot shows camp button once unlocked');
        assert.ok(toolbarSlot?.querySelector('[data-sh-action="enter-fullscreen"]'), 'native toolbar slot shows fullscreen button');

        // 据点主界面可以正常打开
        const opened = await appApi.openCampMain();
        assert.equal(opened.ok, true);
        assert.equal(appApi.campPanel.getState().open, true);
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});

test('P0 regression: survival-igs-hud does NOT infinite-loop MutationObserver on Turn 0 fullscreen prologue wait, and resolves NPC gender from narrative clues', async t => {
    const cfg = getSampleConfig();
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="igs-overlay"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`, { url: 'http://127.0.0.1:8000/' });

    const t1 = {
        turnId: 't-gender-1',
        parentTurnId: null,
        ordinal: 1,
        input: '向前打招呼',
        body: '[igs-scene:旧砖窖废墟|清晨|阴]\n[igs-char:陶青山|警惕|一个满脸胡茬的中年汉子陶青山握紧铁棍站起身，低声打量着你。]',
    };
    const { api: fakeAcu } = makeFakeZeroLayerEnv([t1]);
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
        // 1. 触发 Turn 0 序章等待遮罩（此时按钮数为 0，不会挂载 toolbar slot）
        let mutationCount = 0;
        const probe = new dom.window.MutationObserver(() => { mutationCount += 1; });
        probe.observe(dom.window.document.documentElement, { childList: true, subtree: true });

        appApi.survivalIgsHud.setProloguePending({
            status: 'generating',
            scenario: 'shelter',
            difficulty: 'standard',
            protagonist: { name: '林野', occupation: '荒原斥候' },
        });
        await waitTicks(120);
        probe.disconnect();

        assert.ok(mutationCount < 10, `prologue waiting overlay must NOT trigger infinite MutationObserver loop (got ${mutationCount} mutations)`);
        assert.ok(dom.window.document.querySelector('.igs-sh-prologue-wait'), 'prologue wait card rendered cleanly');

        appApi.survivalIgsHud.setProloguePending(null);

        // 2. 首次登场的男性 NPC 陶青山应按正文线索匹配男性素体而非随机成女性
        await appApi.logicalSource.read({ force: true });
        const sync = t.mock.method(appApi.spriteProvider, 'resolveSync');
        const preview = dom.window.__IGS_SURVIVAL_SPRITE_RESOLVE__('陶青山', '警惕', {});
        assert.equal(preview.source, 'silhouette');
        // 同一组正文线索应生成男性配方；Node 无画布时首层不能冒充合成图回填。
        const args = sync.mock.calls[0].arguments;
        const resolved = await appApi.spriteProvider.resolveAsync(...args);
        const kit = appApi.spriteProvider.getKit(resolved.recipe.kitId);
        const base = kit.layers.find(l => l.id === 'base').parts.find(p => p.id === resolved.recipe.picks.base);
        assert.equal(resolved.recipe.gender, 'masc');
        assert.equal(base.meta.gender, 'masc');
        assert.match(base.meta.rig, /^masc_/);
        assert.equal(appApi.spriteProvider.resolveSync(...args).source, 'silhouette');
    } finally {
        await appApi.shutdown();
        dom.window.close();
    }
});
