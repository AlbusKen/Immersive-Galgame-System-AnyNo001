import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';

import { bootstrapSurvivalIGS, buildSurvivalZeroLayerContextSegment, readSurvivalCombatLore, sanitizeSurvivalPromptChat } from '../src/core/bootstrap-survival.js';
import { createZeroLayerMessageHost } from '../src/survival/zero-layer-message-host.js';
import { buildGenerationRequest, deckProfileEntities, withCharacterLore } from '../src/combat/generation.js';
import { createStatsRuntime } from '../src/core/stats-runtime.js';
import { createRecordPanelController } from '../src/visual/igs-ui/record-panel.js';
import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import { createMemoryStorage } from '../src/storage/preset-store.js';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createStatsSheetContext, survivalStatsProfile } from '../src/host/stats-sheet-context.js';
import { createCombatStoryContext } from '../src/host/combat-story-context.js';
import { buildRelationshipModel } from '../src/data/shujuku/record-model.js';
import { applyBodyCompanionTags, isPromptExampleGhostSurvivor } from '../src/survival/survivor-engine.js';
import { WASTELAND_VISITOR_POOL } from '../src/survival/expedition-planner.js';

function createFakeStatsTables() {
    const rows = [];
    let version = 1;
    return () => ({
        ok: true,
        get version() { return version; },
        read() { return { ok: true, stats: rows.slice() }; },
        append(recs) { rows.push(...recs); version += 1; return Promise.resolve({ ok: true }); },
        ensure() { return Promise.resolve({ ok: true }); },
    });
}

function createFakeZeroLayerApi(initialTurns = [], tableJson = {}) {
    const turns = initialTurns.map((t) => ({ ...t }));
    const listeners = new Set();
    const buildSnapshot = () => {
        const head = turns.length ? turns[turns.length - 1] : null;
        return {
            protocolVersion: 1,
            sessionId: 'sess-hero-id',
            branchId: 'main',
            carrierRef: { carrierId: 'c0', swipeId: 0 },
            headTurnId: head ? head.turnId : null,
            revision: 1,
            status: 'published',
            currentBody: head ? head.body : '',
            currentPublicState: { availability: 'unavailable', value: null },
            snapshotToken: 'tok-hero-id-1',
        };
    };
    return {
        exportTableAsJson: () => tableJson,
        zeroLayer: {
            async getSnapshot() { return { ok: true, value: buildSnapshot() }; },
            async readHistory() { return { ok: true, value: { items: turns.map((t) => ({ ...t })), hasMore: false, nextCursor: null } }; },
            subscribe(listener) {
                if (typeof listener === 'function') {
                    listeners.add(listener);
                    listener({ kind: 'snapshot', snapshot: buildSnapshot() });
                    return () => listeners.delete(listener);
                }
                return () => {};
            },
        },
    };
}

test('生存版主角身份单点权威：绝不插入酒馆 user 幽灵，正牌主角与其他角色均有六维图、擅长项与正确立绘', async (t) => {
    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;

    const leadRecipe = {
        kitId: 'wasteland-v2',
        kitVersion: '2.0.0',
        picks: { base: 'fem_young', outfit: 'engineer', hair: 'ponytail', gear: 'scarf' },
        palette: { hair: '#1d1c22' },
        body: { height: 'average', build: 'slim', bust: 'medium' },
    };
    const startInput = formatTurnBlock({
        batchId: 'b-hero-identity-1',
        ops: [{
            v: 1,
            op: 'start',
            seed: 'seed-hero-id',
            scenario: 'open_wasteland',
            difficulty: 'standard',
            prologue: true,
            protagonist: {
                name: '林野',
                occupation: '退役工兵',
                trait: '筑墙抢修',
                appearance: '黑发高马尾女性，身着旧工装背心与皮护腕',
                bio: '曾在北线工兵连服役，精通工事抢修与废料拆解。',
                recipe: leadRecipe,
            },
        }],
    }).block;

    const turns = [
        {
            turnId: 't-1',
            parentTurnId: null,
            ordinal: 1,
            input: startInput,
            body: '[igs-scene:旧国道废墟|清晨|灰烬阴天]\n[igs-char:林野|冷静|先清点随身口粮，再往前探路。]\n[surv:companion|陶青山|机械师|五十岁灰发机修技师，戴着护目镜|男]',
        },
    ];

    const tableJson = {
        sheet_people: {
            uid: 'sheet_people',
            name: '重要角色表',
            content: [
                [null, '编号', '姓名', '身份', '外貌特征', '人际关系'],
                // 模拟旧聊天或酒馆模板强行插入的酒馆 user「陈默」行（带真实男性 persona 文案）
                ['0', 'user', '陈默', '酒馆用户', '三十岁短发男性，深色工装夹克，眉骨带旧疤', '林野:旧识'],
                ['1', 'lead', '林野', '退役工兵', '黑发高马尾女性，身着旧工装背心与皮护腕', '陶青山:同伴'],
                ['2', 'comp_tao', '陶青山', '机械师', '五十岁灰发机修技师，戴着护目镜', '林野:同伴'],
                // 仅写入重要角色表、尚未进入 survivors.byId 的新登场角色
                ['3', 'npc_shen', '沈昭', '战地医护', '二十六岁清瘦女护士，肩挎泛白急救药箱', ''],
            ],
        },
    };

    win.AutoCardUpdaterAPI = createFakeZeroLayerApi(turns, tableJson);
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-hero-identity',
            name1: '陈默',
            name2: '末日求生',
            powerUserSettings: {
                persona_description: '三十岁短发男性，深色工装夹克，眉骨带旧疤',
            },
            chat: [],
            eventSource: { on() {}, off() {}, removeListener() {} },
            event_types: {},
        }),
    };
    win.localStorage.setItem('igs_bridge_config', JSON.stringify({
        sceneAssets: {
            enabled: true,
            userCharacter: '陈默',
            characters: {
                陈默: { 默认: 'https://example.org/ghost-chenmo.png' },
            },
        },
        stats: { enabled: true },
    }));

    const igs = bootstrapSurvivalIGS({
        global: win,
        startupDelayMs: 0,
        indexedDB: null,
        autoEnterSurvivalUi: false,
        autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(),
        spriteCache: {
            get: async (key) => ({
                url: key.includes('ponytail') && key.includes('fem_young')
                    ? 'https://example.org/linye-ponytail.png'
                    : 'https://example.org/companion-sprite.png',
                source: 'composed-cache',
            }),
        },
    });
    t.after(async () => {
        await igs.shutdown();
        win.close();
    });

    const view = await igs.replayCampWithDrafts({ force: true });
    assert.equal(view.ok, true);
    const lead = view.authoritative.survivors.byId.lead;
    assert.equal(lead.name, '林野');

    // 预热主角与同伴立绘
    const leadSprite = await igs.spriteProvider.resolveAsync('林野', '平和', { survivor: lead });
    assert.equal(leadSprite.url, 'https://example.org/linye-ponytail.png');
    const tao = Object.values(view.authoritative.survivors.byId).find((s) => s.name === '陶青山');
    assert.ok(tao, '同伴陶青山应已入营');
    const taoSprite = await igs.spriteProvider.resolveAsync('陶青山', '平和', { survivor: tao });
    assert.equal(taoSprite.url, 'https://example.org/companion-sprite.png');

    // 1. chatStore / combatServices 单点权威主角名校验：认「林野」、不认「陈默」
    const { attributeAccess } = igs.chatStore.get();
    const linyeHeroAttr = attributeAccess.readHero('林野');
    assert.equal(linyeHeroAttr.ok, true, `attributeAccess.readHero('林野') 应成功，实际: ${JSON.stringify(linyeHeroAttr)}`);
    assert.equal(linyeHeroAttr.view.protagonist, true);
    assert.equal(linyeHeroAttr.view.permanentScores?.str, 14);
    assert.equal(linyeHeroAttr.view.permanentScores?.con, 14);
    const ghostHeroAttr = attributeAccess.readHero('陈默');
    assert.equal(ghostHeroAttr.ok, false, 'attributeAccess.readHero("陈默") 绝不可将不存在的酒馆 user 当作主角');

    const combatState = await igs.combatServices.getLedger().effectiveState();
    assert.equal(combatState.ok, true, JSON.stringify(combatState));
    const heroChar = combatState.characters.get(combatState.attributes.heroId);
    assert.equal(heroChar?.name, '林野', '战斗账本主角名必须为「林野」');

    // 2. 打开阅读器并进入「人际关系」面板
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true, JSON.stringify(opened));
    const doc = win.document;
    doc.querySelector('[data-act="relationships"]').click();
    const relationships = doc.querySelector('#igs-overlay[data-survival-mode="1"] #igs-record-panel[data-record-category="relationships"]');
    assert.ok(relationships);
    const style = win.getComputedStyle(relationships);
    assert.equal(style.backgroundColor, 'rgb(10, 14, 19)');
    assert.equal(style.getPropertyValue('--igs-rp-text').trim(), '#f0ebe1');
    assert.equal(style.getPropertyValue('--igs-rp-accent').trim(), '#9ec2d8');
    assert.equal(win.getComputedStyle(relationships.querySelector('.igs-rp-back svg')).display, 'none');

    const peopleButtons = Array.from(doc.querySelectorAll('.igs-record-people-list [data-record-act="person"]'));
    const peopleNames = peopleButtons.map((btn) => (btn.querySelector('strong')?.textContent || btn.textContent).trim());
    assert.ok(peopleNames.includes('林野'), `人际关系人物栏应包含林野，实际: ${peopleNames.join(', ')}`);
    assert.ok(peopleNames.includes('陶青山'), `人际关系人物栏应包含陶青山，实际: ${peopleNames.join(', ')}`);
    assert.ok(peopleNames.includes('沈昭'), `人际关系人物栏应包含沈昭，实际: ${peopleNames.join(', ')}`);
    assert.equal(peopleNames.includes('陈默'), false, `绝不可插入不存在的酒馆 user「陈默」，实际: ${peopleNames.join(', ')}`);

    // 默认中心人物必须是正牌主角「林野」
    const currentNode = doc.querySelector('.igs-record-relationship-node.is-current');
    assert.equal(currentNode?.querySelector('.igs-record-node-name')?.textContent?.trim(), '林野');
    const allGraphNames = Array.from(doc.querySelectorAll('.igs-record-relationship-node .igs-record-node-name'))
        .map((el) => el.textContent.trim());
    assert.equal(allGraphNames.includes('陈默'), false, `关系图节点绝不可出现「陈默」，实际: ${allGraphNames.join(', ')}`);

    // 3. 校验正牌主角「林野」右侧卡片：立绘、六维雷达图、擅长项与人设文案
    const detail = () => doc.querySelector('.igs-record-relationship-detail');
    assert.equal(detail().querySelector('h2')?.textContent?.trim(), '林野');
    assert.equal(detail().querySelector('.igs-record-person-portrait img')?.src, 'https://example.org/linye-ponytail.png');
    const linyeRadar = detail().querySelector('.igs-record-person-radar svg.igs-stats-radar');
    assert.ok(linyeRadar, '正牌主角林野必须显示六维雷达图');
    const linyeRadarAria = linyeRadar.getAttribute('aria-label') || '';
    assert.match(linyeRadarAria, /力量 14（\+2）/);
    assert.match(linyeRadarAria, /敏捷 11（\+0）/);
    assert.match(linyeRadarAria, /体质 14（\+2）/);
    assert.match(linyeRadarAria, /智力 12（\+1）/);
    assert.match(linyeRadarAria, /感知 11（\+0）/);
    assert.match(linyeRadarAria, /魅力 10（\+0）/);

    const linyeText = detail().textContent || '';
    assert.match(linyeText, /擅长/, '正牌主角林野必须显示擅长栏');
    assert.match(linyeText, /工程抢修|掩体构筑|拆解回收/, `林野应显示退役工兵擅长项，实际: ${linyeText}`);
    assert.doesNotMatch(linyeText, /未生成/, '林野擅长不应显示未生成');
    assert.doesNotMatch(linyeText, /三十岁短发男性|眉骨带旧疤/, '林野卡片绝不可泄漏酒馆 persona 文案');

    // 4. 切换到同伴「陶青山」：必须有自身立绘、六维雷达图与擅长项
    const taoBtn = peopleButtons.find((btn) => (btn.querySelector('strong')?.textContent || btn.textContent).trim() === '陶青山');
    assert.ok(taoBtn);
    taoBtn.click();
    assert.equal(detail().querySelector('h2')?.textContent?.trim(), '陶青山');
    assert.equal(detail().querySelector('.igs-record-person-portrait img')?.src, 'https://example.org/companion-sprite.png');
    const taoRadar = detail().querySelector('.igs-record-person-radar svg.igs-stats-radar');
    assert.ok(taoRadar, '同伴陶青山必须显示六维雷达图');
    const taoText = detail().textContent || '';
    assert.match(taoText, /资历/);
    assert.match(taoText, /擅长/);
    assert.match(taoText, /工程抢修|掩体构筑|拆解回收/, `机械师陶青山应显示机械/工程相关擅长，实际: ${taoText}`);
    assert.doesNotMatch(taoText, /未生成/);

    // 5. 切换到仅存在于重要角色表的新角色「沈昭」：同样具备六维雷达图与医护擅长项
    const shenBtn = Array.from(doc.querySelectorAll('.igs-record-people-list [data-record-act="person"]'))
        .find((btn) => (btn.querySelector('strong')?.textContent || btn.textContent).trim() === '沈昭');
    assert.ok(shenBtn);
    shenBtn.click();
    assert.equal(detail().querySelector('h2')?.textContent?.trim(), '沈昭');
    const shenRadar = detail().querySelector('.igs-record-person-radar svg.igs-stats-radar');
    assert.ok(shenRadar, '表格角色沈昭也必须显示六维雷达图');
    const shenText = detail().textContent || '';
    assert.match(shenText, /擅长/);
    assert.match(shenText, /战地急救|药剂调配|废土交涉/, `医护角色沈昭应显示医护相关擅长，实际: ${shenText}`);
    assert.doesNotMatch(shenText, /未生成/);
});

test('statsRuntime 注入 getUserName 时单点权威为主角名，彻底隔离酒馆 name1 幽灵', async (t) => {
    const storage = createMemoryStorage();
    const ctx = {
        chatId: 'chat-survival-stats-hero',
        name1: '陈默',
        name2: '末日求生',
        powerUserSettings: { persona_description: '三十岁短发男性，深色工装夹克' },
        chat: [{ is_user: false, mes: '[igs-scene:废墟|清晨|阴]\n林野站起身。', swipe_id: 0 }],
        chatMetadata: {},
        getCurrentChatId: () => ctx.chatId,
        eventTypes: {
            GENERATION_STARTED: 'gs',
            GENERATION_ENDED: 'ge',
            MESSAGE_SWIPED: 'ms',
            MESSAGE_DELETED: 'md',
            MESSAGE_EDITED: 'me',
            CHAT_CHANGED: 'cc',
        },
        eventSource: { on() {}, removeListener() {} },
    };
    const rt = createStatsRuntime({
        getContext: () => ctx,
        getUserName: () => '林野',
        userCharacter: () => '林野',
        readSettings: () => ({ enabled: true, ruleset: 'dnd5e' }),
        statsTables: createFakeStatsTables(),
        currencyEditStorage: storage,
    });
    t.after(() => { rt.destroy(); });
    rt.sync();

    const heroLookup = rt.protagonistLookup();
    assert.ok(typeof heroLookup === 'function', 'protagonistLookup 应就绪');
    assert.ok(heroLookup('林野'), 'protagonistLookup 必须命中自建主角「林野」');
    assert.equal(heroLookup('陈默'), null, 'protagonistLookup 绝不可命中酒馆 name1「陈默」');
    assert.equal(rt.protagonistBlock()?.name, '林野', '状态栏主角块名必须为「林野」');
});

test('原版非生存 IGS 回归保护：未注入生存主角时仍以酒馆 name1 与 persona_description 为主角', async (t) => {
    const storage = createMemoryStorage();
    const ctx = {
        chatId: 'chat-vanilla-hero',
        name1: '陈默',
        name2: '小雪',
        powerUserSettings: { persona_description: '三十岁短发男性，深色工装夹克' },
        chat: [{ is_user: false, mes: '[igs-scene:旅店|夜晚|雨]\n小雪打了个招呼。', swipe_id: 0 }],
        chatMetadata: {},
        getCurrentChatId: () => ctx.chatId,
        eventTypes: {
            GENERATION_STARTED: 'gs',
            GENERATION_ENDED: 'ge',
            MESSAGE_SWIPED: 'ms',
            MESSAGE_DELETED: 'md',
            MESSAGE_EDITED: 'me',
            CHAT_CHANGED: 'cc',
        },
        eventSource: { on() {}, removeListener() {} },
    };
    const rt = createStatsRuntime({
        getContext: () => ctx,
        readSettings: () => ({ enabled: true, ruleset: 'dnd5e' }),
        statsTables: createFakeStatsTables(),
        currencyEditStorage: storage,
    });
    t.after(() => { rt.destroy(); });
    rt.sync();

    // 原版未传 getUserName：主角应仍为酒馆 name1「陈默」
    assert.ok(rt.protagonistLookup()('陈默'), '原版 IGS 主角应仍匹配 ctx.name1');
    assert.equal(rt.protagonistBlock()?.name, '陈默');

    const dom = new JSDOM('<div id="overlay"></div>');
    const doc = dom.window.document;
    const panel = createRecordPanelController(doc, {
        SillyTavern: { getContext: () => ctx },
        AutoCardUpdaterAPI: {
            exportTableAsJson: () => ({
                sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '姓名', '外貌']] },
            }),
        },
    }, null, {
        statsLookup: () => rt.metricsLookup(),
        statsProtagonistLookup: () => rt.protagonistLookup(),
    });
    t.after(() => { panel.close(); dom.window.close(); });
    panel.open(doc.querySelector('#overlay'), {}, 'relationships');

    const text = doc.querySelector('.igs-record-relationship-detail')?.textContent || '';
    assert.match(text, /陈默/, '原版 IGS 人际关系页应正常显示酒馆 user 陈默');
    assert.match(text, /三十岁短发男性/, '原版 IGS 主角简介应仍读取 persona_description');
});

test('同一页面重新打开普通 IGS：保留的生存样式不覆盖原版人际关系和返回按钮', async (t) => {
    const { window } = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    t.after(() => window.close());
    for (const survival of [true, false]) {
        const host = createIgsReaderHost({ global: window, runtimeMode: survival ? 'survival' : '' });
        try {
            assert.ok((await host.openReader({ mode: 'pc', messageId: 1, skipTitle: true, raw: '你好。' })).ok);
            assert.ok(host.openRecord('relationships').ok);
            const panel = window.document.querySelector('#igs-record-panel');
            assert.equal(window.getComputedStyle(panel).backgroundColor === 'rgb(10, 14, 19)', survival);
            assert.equal(window.getComputedStyle(panel.querySelector('.igs-rp-back svg')).display === 'none', survival);
            assert.equal(window.getComputedStyle(panel.querySelector('.igs-rp-font-select')).display === 'none', survival);
            assert.ok(host.openRecord('diary').ok);
            assert.notEqual(window.getComputedStyle(window.document.querySelector('#igs-record-panel')).backgroundColor, 'rgb(10, 14, 19)');
        } finally {
            host.destroy();
        }
    }
});

test('仅拦截抽象占位名，保留真实姓名及访客池旧存档 ID', () => {
    for (const name of ['姓名', '角色名', '角色全名', '同伴姓名', '同伴名']) {
        assert.equal(isPromptExampleGhostSurvivor({ name, roleTitle: '拾荒者' }), true);
    }
    assert.equal(isPromptExampleGhostSurvivor({ name: '陈默', roleTitle: '流浪机械师', appearance: '三十岁短发男性，深色工装夹克，眉骨带旧疤' }), false);

    const renamedVisitor = WASTELAND_VISITOR_POOL.find((v) => v.id === 'w_chenmo');
    assert.ok(renamedVisitor, 'WASTELAND_VISITOR_POOL 必须保留 w_chenmo ID 兼容旧存档');
    assert.equal(renamedVisitor.name, '周诚');
    assert.equal(WASTELAND_VISITOR_POOL.some((v) => v.name === '陈默'), false);
});

const persona = '三十岁短发男性，深色工装夹克，眉骨带旧疤';
const expanded = '三十岁短发男性，深灰色褪色工装夹克，右侧眉骨带一道发白旧疤';
const emptyNames = ['...', '…', '—', '暂无', '--', '·', '/', '无', '未知', '待定', '待补充', 'null', 'undefined', 'N/A'];
const ghostNames = ['{{user}}', ...emptyNames];
const lead = { id: 'lead', isLead: true, name: '林野', bio: '北线工兵', appearance: '高马尾' };
const identity = { leadName: lead.name, tavernUserName: '陈默', tavernUserBio: persona };

test('提示词隔离仅作用于异名预设与元数据，保留已发布同名角色和本次输入', () => {
    const chat = [
        { role: 'system', content: `[Persona: ${persona}]` },
        { role: 'user', content: `User Persona: ${persona}` },
        { role: 'assistant', content: `预设：陈默\n${persona}` },
        { role: 'system', name: '陈默', content: '主角：陈默' },
        { role: 'assistant', content: '同伴陈默走向营门。' },
        { role: 'user', name: '陈默', content: `陈默：${persona}` },
    ];
    const original = structuredClone(chat);
    assert.deepEqual(sanitizeSurvivalPromptChat(chat, identity), [
        { role: 'assistant', content: `预设：${lead.name}` },
        { role: 'system', name: lead.name, content: `主角：${lead.name}` },
        chat[4], { ...chat[5], name: lead.name },
    ]);
    assert.deepEqual(chat, original);
    for (const leadName of ['', '陈默']) assert.equal(sanitizeSurvivalPromptChat(chat, { ...identity, leadName }), chat);
    assert.equal(sanitizeSurvivalPromptChat(chat, { ...identity, tavernUserName: '' }), chat);
    const state = { survivors: { byId: { lead } } };
    assert.ok(buildSurvivalZeroLayerContextSegment(state, identity).content.includes(`【主角身份锁】当前唯一主角为「${lead.name}」`));
    assert.doesNotMatch(buildSurvivalZeroLayerContextSegment(state, { tavernUserName: lead.name }).content, /主角身份锁/);
});

test('自建林野：回放拒绝完整人设与占位标签；正常机械师仍有立绘、属性和技能', async (t) => {
    const cfg = buildSampleSurvivalConfig();
    const startInput = formatTurnBlock({
        batchId: 'b-companion-zhou-1',
        ops: [
            {
                v: 1,
                op: 'start',
                seed: 'seed-companion-zhou',
                scenario: 'open_wasteland',
                difficulty: 'standard',
                prologue: true,
                protagonist: {
                    name: '林野',
                    occupation: '退役工兵',
                    appearance: '黑发高马尾女性',
                    recipe: {
                        kitId: 'wasteland-v2', kitVersion: '2.0.0',
                        picks: { base: 'fem_young', outfit: 'engineer', hair: 'ponytail', gear: 'scarf' },
                    },
                },
            },
            {
                v: 1,
                op: 'companion-join',
                id: 'comp_placeholder',
                name: '角色全名',
                role: '流浪机械师',
                appearance: '三十岁短发男性，深色工装夹克，眉骨带旧疤',
            },
        ],
    }).block;

    const turns = [
        {
            turnId: 't-1',
            parentTurnId: null,
            ordinal: 1,
            input: startInput,
            body: [
                '[igs-scene:旧国道废墟|清晨|灰烬阴天]',
                '[igs-char:周诚|平和|我来修车。]',
                `[surv:companion|陈默|流浪机械师|${expanded}]`,
                `[surv:companion|陈默|流浪机械师|${persona}]`,
                `[surv:companion|借名者|流浪机械师|外貌：${persona}]`,
                ...emptyNames.map(name => `[surv:companion|${name}|拾荒者|戴着护目镜]`),
                '[surv:companion|周诚|流浪机械师|戴着护目镜|男]',
                '[surv:companion|林野|退役工兵|与主角同名标签应拦截]',
                '[surv:companion|姓名|机械师|戴着护目镜]',
            ].join('\n'),
        },
    ];

    const dom = new JSDOM('<div id="chat"></div>', { url: 'http://127.0.0.1:8000/' });
    const win = dom.window;
    const table = {
        sheet_people: {
            uid: 'sheet_people',
            name: '重要角色表',
            content: [
                [null, '编号', '姓名', '身份', '外貌特征', '人际关系'],
                ['0', 'comp_zhou', '周诚', '流浪机械师', '戴着护目镜', '林野:同行;陈默:陌生人;…:失联'],
                ['2', 'user', '陈默', '机械师', persona, '林野:同行'],
                ['1', 'comp_placeholder', '角色全名', '机械师', '戴着护目镜', '林野:同伴'],
            ],
        },
    };
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi(turns, table);
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-companion-zhou',
            name1: '陈默',
            powerUserSettings: { persona_description: persona },
            name2: '末日求生',
            chat: [],
            eventSource: { on() {}, off() {}, removeListener() {} },
            event_types: {},
        }),
    };
    const igs = bootstrapSurvivalIGS({
        global: win,
        startupDelayMs: 0,
        indexedDB: null,
        autoEnterSurvivalUi: false,
        autoAttachMagicWand: false,
        survivalConfig: cfg,
        spriteCache: {
            get: async key => ({
                url: key.includes('fem_young') ? 'https://example.org/linye.png' : 'https://example.org/zhou.png',
                source: 'composed-cache',
            }),
        },
    });
    t.after(async () => {
        await igs.shutdown();
        win.close();
    });

    const { authoritative, preview } = await igs.replayCampWithDrafts({ force: true });
    const survivors = Object.values(authoritative.survivors.byId);
    assert.deepEqual(survivors.map(s => s.name).sort(), ['周诚', '林野']);
    const zhou = survivors.find(s => s.name === '周诚');
    assert.equal(zhou.status, 'member');
    assert.equal(authoritative.camp.memberCount, 2);
    assert.ok(zhou.recipe?.picks?.base);
    assert.ok(authoritative.chronicles.some(c => c.title.includes('周诚')));
    assert.ok(!authoritative.chronicles.some(c => c.title.includes('陈默')));
    const lead = authoritative.survivors.byId.lead;
    const leadSprite = await igs.spriteProvider.resolveAsync(lead.name, '平和', { survivor: lead });
    const zhouSprite = await igs.spriteProvider.resolveAsync(zhou.name, '平和', { survivor: zhou });
    assert.equal(leadSprite.url, 'https://example.org/linye.png');
    assert.equal(zhouSprite.url, 'https://example.org/zhou.png');
    // 模拟旧存档已有明确标记为 user 的污染记录。
    preview.survivors.byId.user = { ...zhou, id: 'user', name: '陈默' };
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true, JSON.stringify(opened));
    const { content } = igs.getState().igsUi.activeReader.snapshot;
    assert.equal(content.userChar.key, '林野');
    assert.equal(content.spriteMatch?.character, '周诚');
    assert.equal(content.statusHud.metrics.find(m => m.label === '同伴')?.display, '1/1');
    const doc = win.document;
    doc.querySelector('[data-act="relationships"]').click();

    const buttons = Array.from(doc.querySelectorAll('.igs-record-people-list [data-record-act="person"]'));
    const names = buttons.map(btn => (btn.querySelector('strong')?.textContent || btn.textContent).trim());
    assert.deepEqual(names, ['林野', '周诚']);
    const centerName = doc.querySelector('.igs-record-relationship-node.is-current .igs-record-node-name')?.textContent?.trim();
    assert.equal(centerName, '林野', '打开人际关系页默认关系图中心必须优先定位到正牌主角林野');
    const detail = () => doc.querySelector('.igs-record-relationship-detail');
    assert.equal(detail().querySelector('.igs-record-person-portrait img')?.src, leadSprite.url);
    buttons[names.indexOf('周诚')].click();
    assert.equal(detail().querySelector('h2')?.textContent?.trim(), '周诚');
    assert.equal(detail().querySelector('.igs-record-person-portrait img')?.src, zhouSprite.url);
    const radar = detail().querySelector('.igs-record-person-radar svg.igs-stats-radar');
    assert.match(radar?.getAttribute('aria-label'), /力量 \d+.*敏捷 \d+.*体质 \d+.*智力 \d+.*感知 \d+.*魅力 \d+/);
    assert.match(detail().textContent, /擅长/);
    assert.match(detail().textContent, /工程抢修|掩体构筑|拆解回收/);
    assert.doesNotMatch(detail().textContent, /未生成/);
});

test('同伴标签：仅拒绝明确的 user 身份、完整宿主简介或占位符，保留同名 NPC', () => {
    const state = { survivors: { byId: { lead: { ...lead } }, ops: [] } };
    for (const kind of ['companion', 'meet', 'recruit']) {
        const tags = [...ghostNames.map(name => ({ kind, parts: [name, '机械师', '普通外貌'] })),
            { kind, parts: ['冒名者', '医师', '普通外貌', `简介：${persona}`] }];
        const result = applyBodyCompanionTags(state, {}, tags, identity);
        assert.equal(result.diagnostics.length, tags.length);
        assert.deepEqual(Object.keys(state.survivors.byId), ['lead']);
    }
    for (const fields of [{ id: 'user' }, { uid: 'user' }, { cells: [{ label: '编号', value: 'user' }] }, { bio: persona }]) {
        assert.equal(isPromptExampleGhostSurvivor({ name: '陈默', ...fields }, identity), true);
    }
    assert.equal(isPromptExampleGhostSurvivor({ name: '陈默', id: 'npc' }, identity), false);
    assert.equal(isPromptExampleGhostSurvivor({ name: '陈默' }, { ...identity, leadName: '陈默' }), false);
    assert.equal(isPromptExampleGhostSurvivor({ name: 'A-17' }, identity), false);
});

function dirtyTables() {
    return { sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [
        [null, '姓名', '外貌', '人际关系', '人物A', '人物B', '关系'],
        ['0', '林野', '高马尾', ['周诚:同伴', ...ghostNames.map(name => `${name}:旧识`)].join(';')],
        ['1', '借名者', `外貌：${persona}`, '林野:旧识'],
        ['2', '陈默', persona, '林野:旧识'],
        ...ghostNames.flatMap((name, i) => [
            [`p${i}`, name, '普通外貌', '林野:旧识'],
            [`a${i}`, '', '', '', name, '林野', '同行'],
            [`b${i}`, '', '', '', '林野', name, '同行'],
        ]),
    ] } };
}

test('关系模型：人物行、成对边和人际关系文本端点都拒绝占位和宿主人设，普通模式不改表', () => {
    const read = { ok: true, data: dirtyTables() };
    const model = buildRelationshipModel(read, { runtimeMode: 'survival', ...identity });
    assert.deepEqual(model.people.map(p => p.name), ['林野', '周诚']);
    assert.deepEqual(model.edges.map(e => [e.from, e.to]), [['林野', '周诚']]);
    assert.ok(buildRelationshipModel(read).people.some(p => p.name === '陈默'));
});

test('关系面板：旧成员快照、数据库和 live stats 各自都不能复活幽灵', t => {
    const { window } = new JSDOM('<div id="overlay"></div>');
    t.after(() => window.close());
    const doc = window.document;
    const dirty = [...ghostNames.map(name => ({ name, status: 'member' })), { id: 'user', name: '陈默' }];
    for (const source of ['survivors', 'live', 'both']) {
        const panel = createRecordPanelController(doc, {
            SillyTavern: { getContext: () => ({ name1: '陈默', powerUserSettings: { persona_description: persona } }) },
            AutoCardUpdaterAPI: { exportTableAsJson: () => source === 'both' ? dirtyTables() : {} },
        }, null, {
            getSurvivalPeople: () => [lead, { name: '周诚' }, ...(source === 'live' ? [] : [...dirty, { name: '伪装者', appearance: persona }])],
            statsFavorOverview: () => ({ people: [{ name: '沈昭' }, ...(source === 'survivors' ? [] : [...dirty,
                { name: '复制者', bio: `背景：${persona}` }, ...(source === 'both' ? [{ name: '借名者' }] : [])])] }),
        });
        try {
            panel.open(doc.querySelector('#overlay'), {}, 'relationships');
            const names = [...doc.querySelectorAll('.igs-record-people-list strong')].map(el => el.textContent);
            assert.deepEqual(names, ['林野', '周诚', '沈昭'], source);
            assert.doesNotMatch(doc.querySelector('#igs-record-panel').textContent, /陈默|眉骨带旧疤|伪装者|借名者|复制者/);
            for (const el of doc.querySelectorAll('.igs-record-node-name')) assert.ok(names.includes(el.textContent));
        } finally { panel.close(); }
    }
});

test('生存主生成原地去除独立/合并人设，仅改宿主系统提示，不改同名 NPC 和历史', async t => {
    const { window } = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const eventSource = new EventEmitter();
    const ctx = { name1: '陈默', chatId: 'prompt-identity', chat: [], eventSource,
        eventTypes: { CHAT_COMPLETION_PROMPT_READY: 'ready' }, powerUserSettings: { persona_description: persona },
        characters: [{ name: '陈默', description: '独立机械师档案' }] };
    window.SillyTavern = { getContext: () => ctx };
    const input = formatTurnBlock({ batchId: 'prompt-identity', ops: [{ v: 1, op: 'start', seed: 'prompt',
        scenario: 'open_wasteland', difficulty: 'standard', prologue: true,
        protagonist: { name: '苏晚', gender: 'fem', occupation: '医生', appearance: '白大褂' } }] }).block;
    window.AutoCardUpdaterAPI = createFakeZeroLayerApi([{ turnId: 't-1', ordinal: 1, input, body: '旧国道。' }]);
    const igs = bootstrapSurvivalIGS({ global: window, indexedDB: null, autoEnterSurvivalUi: false, autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(), startupDelayMs: 0 });
    t.after(async () => {
        await igs.shutdown();
        window.close();
        assert.equal(eventSource.listenerCount('ready'), 0);
    });
    const view = await igs.replayCampWithDrafts({ force: true });
    assert.equal(view.authoritative.survivors.byId.lead.name, '苏晚');
    const history = [{ role: 'user', content: '陈默说过这句话。' }, { role: 'assistant', content: '陈默走了过来。' },
        ...['【序章随身口粮', '【当前已解锁废土探索区域', '【召回纪要】', '【未总结程序记录】', '纪要表', '重要角色表', '[surv:', '[igs-']
            .map(marker => ({ role: 'system', content: `${marker} 陈默` }))];
    const chat = [ ...['system', 'assistant', 'user'].map(role => ({ role, content: ` ${persona} ` })),
        { role: 'system', content: `Write between NPC and 陈默.\n${persona}\n保留。` },
        { role: 'system', content: `${persona}\n${persona}` }, ...structuredClone(history) ];
    const data = { chat };
    eventSource.emit('ready', data);
    assert.equal(data.chat, chat);
    assert.deepEqual(chat, [{ role: 'system', content: 'Write between NPC and 苏晚.\n保留。' }, ...history]);
    const host = createZeroLayerMessageHost(window);
    const entities = await withCharacterLore(deckProfileEntities({ name: '陈默' }), names => readSurvivalCombatLore(host, names));
    const context = await createCombatStoryContext(window, { runtimeMode: 'survival',
        getUserPersona: () => survivalStatsProfile(view.authoritative.survivors.byId.lead) })({ persona: true });
    const request = JSON.parse(buildGenerationRequest(entities, { context }).user);
    assert.match(request.context.userPersona, /姓名：苏晚.*医生/s);
    assert.ok(request.entities.some(e => e.input.lore === '角色卡：独立机械师档案'));
    assert.ok(!JSON.stringify(request).includes(persona));
    ctx.characters = [];
    assert.deepEqual(await readSurvivalCombatLore(host, ['陈默']), []);
});

test('战斗上下文：生存模式不读宿主人设，普通版保留原行为', async () => {
    let reads = 0;
    const host = { SillyTavern: { getContext: () => ({ chat: [], powerUserSettings: {
        get persona_description() { reads++; return persona; },
    } }) } };
    const read = opts => createCombatStoryContext(host, opts)({ persona: true });
    assert.deepEqual(await read({ runtimeMode: 'survival' }), {});
    const story = await read({ runtimeMode: 'survival', getUserPersona: () => survivalStatsProfile(lead) });
    assert.match(story.userPersona, /林野.*北线工兵/s);
    assert.equal(reads, 0);
    assert.equal((await read({})).userPersona, persona);
});

test('stats sheet 上下文：只用自建档案，切回普通 IGS 恢复 User 和 Persona', async () => {
    const ctx = { name1: '陈默', powerUserSettings: { persona_description: persona }, chat: [],
        characters: [{ name: '陈默', description: persona }, { name: '林野', description: '同名酒馆卡' }], characterId: 0 };
    const host = { SillyTavern: { getContext: () => ctx } };
    const opts = { resolveWorldInfo: async () => ({ ok: true, text: '' }) };
    const args = { names: ['主角', ...ghostNames], protagonists: ['主角'], protagonistCards: ['陈默'] };
    const sheet = await createStatsSheetContext(host, { ...opts, getSurvivalProtagonist: () => lead })(args);
    assert.equal(sheet.ok, true);
    assert.deepEqual(sheet.people.map(p => p.name), ['主角']);
    assert.match(sheet.people[0].own, /林野.*北线工兵/s);
    assert.doesNotMatch(JSON.stringify(sheet), /陈默|眉骨带旧疤|同名酒馆卡/);
    const classic = await createStatsSheetContext(host, opts)(args);
    assert.equal(classic.userPersona, `User：陈默\n${persona}`);
    assert.equal(classic.people[0].own, persona);
});

test('stats runtime：实际建档请求拦截宿主身份及污染的补充信息，普通模式保留原生回退', async () => {
    for (const mode of ['survival', 'injected', 'classic']) {
        const ctx = { chatId: `sheet-${mode}`, name1: '陈默', chat: [], chatMetadata: {},
            powerUserSettings: { persona_description: persona }, getCurrentChatId: () => ctx.chatId };
        let sent;
        const rt = createStatsRuntime({
            getContext: () => ctx, readSettings: () => ({ enabled: true, ruleset: 'dnd5e' }),
            statsTables: createFakeStatsTables(), currencyEditStorage: createMemoryStorage(),
            getBackgroundRequest: () => async prompt => { sent = prompt.user; return ''; },
            ...(mode === 'classic' ? {} : { runtimeMode: 'survival', getSurvivalProtagonist: () => lead }),
            ...(mode === 'injected' ? { readSheetContext: async ({ names }) => ({ ok: true, userPersona: persona,
                people: names.map(name => ({ name, own: `陈默：${persona}` })) }) } : {}),
        });
        try {
            rt.sync();
            await rt.enableForChat();
            const result = await rt.generateSheets(mode === 'classic' ? ['主角'] : ['主角', ...ghostNames]);
            assert.ok(sent, JSON.stringify(result));
            if (mode === 'classic') assert.ok(sent.includes(persona));
            else {
                assert.match(sent, /林野.*北线工兵/s);
                assert.doesNotMatch(sent, /陈默|眉骨带旧疤|【暂无】|【…】|【—】|【\.\.\.】/);
            }
        } finally { rt.destroy(); }
    }
});


test('合并 system：预设与召回逐段隔离，同名机械师的表格、纪要和台词不改名', () => {
    const history = '重要角色表\n|npc|陈默|机械师|\n【召回纪要】\n1. 陈默修好了机车。\n[igs-char:陈默|微笑|别担心]';
    for (const intro of ['', `[Persona: ${persona}]\n`]) {
        const clean = sanitizeSurvivalPromptChat([{ role: 'system', content: `主角：陈默\n${intro}${history}\n玩家：陈默` }], identity);
        assert.equal(clean[0].content, `主角：林野\n${history}\n玩家：林野`);
    }
    assert.equal(isPromptExampleGhostSurvivor({ name: '陈默', appearance: '修理工，穿着深色工装夹克' }, identity), false);
    assert.equal(isPromptExampleGhostSurvivor({ name: '周诚', appearance: expanded }, identity), false);
});

test('宿主切聊立刻隔离旧快照、召回和在途提交；空开局不得读取全局纪要', async t => {
    const { window } = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
    const eventSource = new EventEmitter();
    const ctx = { chatId: 'old', name1: '陈默', chat: [], eventSource,
        eventTypes: { CHAT_CHANGED: 'switch', CHAT_COMPLETION_PROMPT_READY: 'ready' }, powerUserSettings: { persona_description: persona } };
    window.SillyTavern = { getContext: () => ctx };
    const input = formatTurnBlock({ batchId: 'b-isolation', ops: [{ v: 1, op: 'start', seed: 'isolation',
        scenario: 'open_wasteland', difficulty: 'standard', prologue: true,
        protagonist: { name: '林野', gender: 'fem', occupation: '医生', appearance: '白大褂' } },
        { v: 1, op: 'chronicle-add', chronicleId: 'chr_isolation', title: '检修', summary: '南侧泵站已加固。' }] }).block;
    const api = createFakeZeroLayerApi([{ turnId: 't-1', ordinal: 1, input,
        body: `[surv:companion|陈默|流浪机械师|${expanded}]\n[surv:chronicle|陈默加入|陈默，${expanded}]` }]);
    window.AutoCardUpdaterAPI = api;
    const table = rows => ({ sheet_log: { name: '纪要表', content: [[null, '纪要'], ...rows.map((r,i) => [i, r])] } });
    const submissions = [];
    api.exportTableAsJson = () => table(['净水井串台的全局纪要']);
    api.zeroLayer.readTable = async ({ snapshotToken }) => ({ ok: true, value: { ...(await api.zeroLayer.getSnapshot()).value,
        tableData: table([`陈默，${expanded}`, '净水井滤网曾在北门修好']) } });
    api.submitZeroLayerInput = async (text, opts) => { submissions.push(opts); return { ok: true, body: '好' }; };
    const igs = bootstrapSurvivalIGS({ global: window, indexedDB: null, autoEnterSurvivalUi: false, autoAttachMagicWand: false,
        survivalConfig: buildSampleSurvivalConfig(), startupDelayMs: 0 });
    t.after(async () => { await igs.shutdown(); window.close(); });
    const send = () => igs.turnComposer.submitTurn({ playerText: '上次净水井滤网和陈默的情况？', previewOnly: true });
    await igs.logicalSource.read();
    await send();
    // 数据库持有本分支纪要，主回合不再自行拼接表行或记录召回快照。
    assert.match(JSON.stringify(igs.logicalSource.getCachedTable()), /北门修好/);
    assert.equal('getLastMemoryRecall' in igs, false);
    assert.equal(submissions[0].dbAssist.hybridRecall, true);
    const ledger = submissions[0].turnPrompts.filter(p => p.id === 'igs-survival-unsummarized-ledger');
    assert.deepEqual(ledger.map(p => p.content), ['【未总结程序记录】\n第1天｜检修：南侧泵站已加固。']);
    assert.doesNotMatch(JSON.stringify(ledger), /串台|陈默|北门修好/);
    assert.doesNotMatch(JSON.stringify(submissions[0].turnPrompts), /串台|北门修好|陈默加入/);
    const wait = Promise.withResolvers();
    const started = Promise.withResolvers();
    const old = api.zeroLayer.getSnapshot;
    api.zeroLayer.getSnapshot = async () => { started.resolve(); await wait.promise; return old(); };
    const late = send();
    await started.promise;
    ctx.chatId = 'new';
    const fresh = createFakeZeroLayerApi([]);
    fresh.exportTableAsJson = api.exportTableAsJson;
    fresh.submitZeroLayerInput = api.submitZeroLayerInput;
    window.AutoCardUpdaterAPI = fresh;
    eventSource.emit('switch');
    assert.equal(igs.logicalSource.getCached(), null);
    assert.equal('getLastMemoryRecall' in igs, false);
    const chat = [{ role: 'system', content: '主角：陈默' }];
    eventSource.emit('ready', { chat });
    assert.equal(chat[0].content, '主角：陈默');
    await igs.logicalSource.read();
    wait.resolve();
    assert.equal((await late).ok, false);
    assert.equal(submissions.length, 1);
    await send();
    assert.equal(submissions.length, 2);
    assert.doesNotMatch(JSON.stringify(submissions[1].turnPrompts), /串台|北门修好|流浪机械师/);
    assert.equal(submissions[1].turnPrompts.some(p => p.id === 'igs-survival-unsummarized-ledger'), false);
});
