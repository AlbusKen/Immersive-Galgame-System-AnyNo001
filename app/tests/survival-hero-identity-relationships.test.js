import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { createStatsRuntime } from '../src/core/stats-runtime.js';
import { createRecordPanelController } from '../src/visual/igs-ui/record-panel.js';
import { createIgsReaderHost } from '../src/visual/igs-ui/reader-host.js';
import { createMemoryStorage } from '../src/storage/preset-store.js';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { isPromptExampleGhostSurvivor } from '../src/survival/survivor-engine.js';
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
            body: '[igs-scene:旧国道废墟|清晨|灰烬阴天]\n[igs-char:林野|冷静|先清点随身口粮，再往前探路。]\n[surv:companion|陶青山|机械师|五十岁灰发机修技师，戴着护目镜]',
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

test('酒馆同名的剧情同伴陈默正常入队、站台并显示独立立绘和完整档案', async (t) => {
    const cfg = buildSampleSurvivalConfig();
    const startInput = formatTurnBlock({
        batchId: 'b-companion-chenmo-1',
        ops: [
            {
                v: 1,
                op: 'start',
                seed: 'seed-companion-chenmo',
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
                '[igs-char:陈默|平和|我来修车。]',
                '[surv:companion|陈默|流浪机械师|三十岁短发男性，深色工装夹克，眉骨带旧疤]',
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
                ['0', 'comp_chen', '陈默', '流浪机械师', '三十岁短发男性，深色工装夹克，眉骨带旧疤', '林野:同行'],
                ['1', 'comp_placeholder', '角色全名', '机械师', '戴着护目镜', '林野:同伴'],
            ],
        },
    };
    win.AutoCardUpdaterAPI = createFakeZeroLayerApi(turns, table);
    win.SillyTavern = {
        getContext: () => ({
            chatId: 'chat-companion-chenmo',
            name1: '陈默',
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
                url: key.includes('fem_young') ? 'https://example.org/linye.png' : 'https://example.org/chenmo.png',
                source: 'composed-cache',
            }),
        },
    });
    t.after(async () => {
        await igs.shutdown();
        win.close();
    });

    const { authoritative } = await igs.replayCampWithDrafts({ force: true });
    const survivors = Object.values(authoritative.survivors.byId);
    assert.deepEqual(survivors.map(s => s.name).sort(), ['林野', '陈默']);
    const chen = survivors.find(s => s.name === '陈默');
    assert.equal(chen.status, 'member');
    assert.equal(authoritative.camp.memberCount, 2);
    assert.ok(chen.recipe?.picks?.base);
    assert.ok(authoritative.chronicles.some(c => c.title.includes('陈默')));
    const lead = authoritative.survivors.byId.lead;
    const leadSprite = await igs.spriteProvider.resolveAsync(lead.name, '平和', { survivor: lead });
    const chenSprite = await igs.spriteProvider.resolveAsync(chen.name, '平和', { survivor: chen });
    assert.equal(leadSprite.url, 'https://example.org/linye.png');
    assert.equal(chenSprite.url, 'https://example.org/chenmo.png');
    const opened = await igs.openViewerFromMessage(1, 'pc', { skipTitle: true });
    assert.equal(opened.ok, true, JSON.stringify(opened));
    const { content } = igs.getState().igsUi.activeReader.snapshot;
    assert.equal(content.userChar.key, '林野');
    assert.equal(content.spriteMatch?.character, '陈默');
    assert.equal(content.statusHud.metrics.find(m => m.label === '同伴')?.display, '1/1');
    const doc = win.document;
    doc.querySelector('[data-act="relationships"]').click();

    const buttons = Array.from(doc.querySelectorAll('.igs-record-people-list [data-record-act="person"]'));
    const names = buttons.map(btn => (btn.querySelector('strong')?.textContent || btn.textContent).trim());
    assert.equal(names.includes('角色全名'), false);
    assert.equal(names.filter(name => name === '陈默').length, 1);
    const centerName = doc.querySelector('.igs-record-relationship-node.is-current .igs-record-node-name')?.textContent?.trim();
    assert.equal(centerName, '林野', '打开人际关系页默认关系图中心必须优先定位到正牌主角林野');
    const detail = () => doc.querySelector('.igs-record-relationship-detail');
    assert.equal(detail().querySelector('.igs-record-person-portrait img')?.src, leadSprite.url);
    buttons[names.indexOf('陈默')].click();
    assert.equal(detail().querySelector('h2')?.textContent?.trim(), '陈默');
    assert.equal(detail().querySelector('.igs-record-person-portrait img')?.src, chenSprite.url);
    const radar = detail().querySelector('.igs-record-person-radar svg.igs-stats-radar');
    assert.match(radar?.getAttribute('aria-label'), /力量 \d+.*敏捷 \d+.*体质 \d+.*智力 \d+.*感知 \d+.*魅力 \d+/);
    assert.match(detail().textContent, /擅长/);
    assert.match(detail().textContent, /工程抢修|掩体构筑|拆解回收/);
    assert.doesNotMatch(detail().textContent, /未生成/);
});
