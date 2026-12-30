// R3-UI-PROLOGUE-CARD：主角自动建档预览、序章口粮/饥饿 HUD、零层区域联动与角色卡同步测试
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { buildProtagonistProfile, STARTER_OCCUPATION_IDS } from '../src/survival/protagonist-profile.js';
import { createProtagonistCreatorPanel } from '../src/visual/survival/protagonist-creator.js';
import { createSurvivalIgsHud } from '../src/visual/survival/survival-igs-hud.js';
import { buildWastelandV2Kit } from '../src/survival/sprite/kits.js';
import { createSurvivalSpriteProvider } from '../src/survival/sprite/provider.js';
import { createRegionDirector } from '../src/survival/region-director.js';
import { compileDynamicRegion } from '../src/survival/region-compiler.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { advancePrologueHungerTurn } from '../src/survival/camp-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import {
    buildSurvivalZeroLayerContextSegment,
    parseRegionClueBodyTags,
} from '../src/core/bootstrap-survival.js';

function getSampleConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true, 'sample config should validate');
    return res.value;
}

function makeSpriteProvider() {
    const kit = buildWastelandV2Kit();
    return createSurvivalSpriteProvider({
        kits: new Map([[kit.kitId, kit]]),
        defaultKitId: kit.kitId,
    });
}

test('R3-Prologue-1: protagonist-creator renders live auto-profile for all 4 occupations and submits full autoProfiled payload without preset camp binding', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
    const spriteProvider = makeSpriteProvider();
    let confirmedPayload = null;

    const creator = createProtagonistCreatorPanel({
        global: dom.window,
        spriteProvider,
        onConfirmStart: (payload) => { confirmedPayload = payload; },
    });

    // 默认打开不传 scenario，默认开放废土序章（open_wasteland）
    const openRes = await creator.open({ difficulty: 'standard' });
    assert.equal(openRes.ok, true);
    assert.equal(creator.getState().form.scenario, 'open_wasteland');

    const root = dom.window.document.getElementById('igs-survival-protagonist-creator');
    assert.ok(root, 'creator root should mount');
    assert.ok(root.textContent.includes('开放式废土序章'), 'header badge should reflect open_wasteland prologue');

    // 逐一切换 4 个职业，校验 data-protagonist-auto-profile 实时同步六维、擅长项、技能、特质与摘要
    for (const occId of STARTER_OCCUPATION_IDS) {
        const occBtn = root.querySelector(`[data-pc-action="pick-occ"][data-occ="${occId}"]`);
        assert.ok(occBtn, `occupation button should exist for ${occId}`);
        occBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        const expected = buildProtagonistProfile({ occupation: occId });
        const panel = root.querySelector('[data-protagonist-auto-profile="1"]');
        assert.ok(panel, `auto-profile panel should render for ${occId}`);
        assert.equal(panel.getAttribute('data-occ'), occId);

        for (const [abKey, abScore] of Object.entries(expected.abilities)) {
            const statEl = panel.querySelector(`[data-ability="${abKey}"]`);
            assert.ok(statEl, `ability bar ${abKey} should render for ${occId}`);
            assert.ok(statEl.textContent.includes(String(abScore)), `ability ${abKey} should show score ${abScore}`);
        }

        const specBadges = [...panel.querySelectorAll('[data-specialty-id]')];
        assert.ok(specBadges.length >= 2 && specBadges.length <= 3, `${occId} should show 2-3 specialties`);
        for (const sp of expected.specialties) {
            const match = specBadges.find((el) => el.getAttribute('data-specialty-id') === sp.id);
            assert.ok(match, `specialty badge ${sp.id} should render for ${occId}`);
            assert.ok(match.textContent.includes(sp.name) && match.textContent.includes(sp.bonusLabel));
        }

        for (const sk of expected.skills) {
            assert.ok(panel.textContent.includes(sk), `skill ${sk} should render for ${occId}`);
        }
        for (const tr of expected.traits) {
            assert.ok(panel.textContent.includes(tr), `trait ${tr} should render for ${occId}`);
        }
        assert.ok(panel.textContent.includes(`职业档案 · ${occId}`), `header should show 职业档案 · ${occId}`);
        assert.equal(panel.querySelector('.igs-pc-ap-summary'), null, 'redundant .igs-pc-ap-summary footer should be removed');
    }

    // 确认建档（当前选中 拾荒木工）
    const confirmBtn = root.querySelector('[data-pc-action="confirm"]');
    assert.ok(confirmBtn);
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(confirmedPayload, 'onConfirmStart should be invoked');
    assert.equal(confirmedPayload.scenario, 'open_wasteland');
    assert.equal(confirmedPayload.protagonist.autoProfiled, true);
    assert.equal(confirmedPayload.protagonist.occupation, '拾荒木工');
    assert.deepEqual(confirmedPayload.protagonist.abilities, buildProtagonistProfile({ occupation: '拾荒木工' }).abilities);
    assert.ok(Array.isArray(confirmedPayload.protagonist.specialties) && confirmedPayload.protagonist.specialties.length >= 2);
    assert.ok(Array.isArray(confirmedPayload.protagonist.skills) && confirmedPayload.protagonist.skills.length >= 3);
    assert.ok(Array.isArray(confirmedPayload.protagonist.traits) && confirmedPayload.protagonist.traits.length >= 2);
    assert.ok(confirmedPayload.protagonist.profileSummary.length > 10);

    creator.destroy();
});

test('R3-Prologue-2: survival-igs-hud renders prologue rations/hunger urgency bar and compiles initial 7-terrain on establish', async () => {
    const cfg = getSampleConfig();
    const t1 = {
        turnId: 't-pro-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-pro-1',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'open_wasteland',
                    difficulty: 'standard',
                    seed: 'hud-pro-seed',
                    prologue: true,
                    protagonist: { name: '林野', occupation: '荒原斥候' },
                },
            ],
        }).block,
        body: '[surv:companion|阿青|荒原向导|灰衣短发]',
    };
    const state = replayJournal([t1], cfg, { sessionId: 'sess-hud-pro' });
    assert.equal(state.camp.established, false);

    const dom = new JSDOM(`<!doctype html><html><head></head><body>
        <div id="igs-overlay" class="open"><div id="igs-ctrl-bar"></div><div id="igs-bg"></div></div>
    </body></html>`);

    let establishedPayload = null;
    const regionDirector = createRegionDirector({
        secondaryLlm: null,
    });

    const hud = createSurvivalIgsHud({
        global: dom.window,
        regionDirector,
        replayCampWithDrafts: async () => ({
            ok: true,
            config: cfg,
            authoritative: state,
            preview: state,
            snapshot: { status: 'published', turns: [t1], currentBody: '我们沿着河岸浅滩与防洪堤搭建临时木棚。' },
        }),
        onEstablishCamp: async (payload) => { establishedPayload = payload; },
    });

    // 1) 初始平稳状态（4/4 口粮）
    await hud.refresh();
    let bar = dom.window.document.querySelector('[data-prologue-hunger-bar="1"]');
    assert.ok(bar, 'prologue hunger bar should render when camp is not established');
    assert.ok(bar.textContent.includes('4/4'), `expected 4/4 rations, got: ${bar.textContent}`);
    assert.ok(bar.textContent.includes('平稳'), `expected 平稳 badge, got: ${bar.textContent}`);

    // 2) 推进 3 个序章回合 -> 口粮降至 1/4（饥肠辘辘）
    advancePrologueHungerTurn(state);
    advancePrologueHungerTurn(state);
    advancePrologueHungerTurn(state);
    await hud.refresh();
    bar = dom.window.document.querySelector('[data-prologue-hunger-bar="1"]');
    assert.ok(bar.textContent.includes('1/4'), `expected 1/4 rations, got: ${bar.textContent}`);
    assert.ok(bar.textContent.includes('饥肠辘辘'), `expected 饥肠辘辘 badge, got: ${bar.textContent}`);

    // 3) 再推进 2 个序章回合 -> 0/4 断粮危急
    advancePrologueHungerTurn(state);
    advancePrologueHungerTurn(state);
    await hud.refresh();
    bar = dom.window.document.querySelector('[data-prologue-hunger-bar="1"]');
    assert.ok(bar.textContent.includes('0/4'), `expected 0/4 rations, got: ${bar.textContent}`);
    assert.ok(bar.textContent.includes('断粮危急'), `expected 断粮危急 badge, got: ${bar.textContent}`);
    assert.equal(bar.getAttribute('data-tone'), 'critical');

    // 4) 末页中心弹出 Galgame 式建立据点提示（按当前地形自动生成，不允许用户自选地形，含「再找其他地方」可收起）
    state.camp.terrainNote = '旧变电站与配电母线机房';
    const openEstBtn = dom.window.document.querySelector('[data-sh-action="open-establish"]');
    assert.ok(openEstBtn, 'open-establish button should render when companion found');
    openEstBtn.click();

    const nameInput = dom.window.document.querySelector('[data-sh-est="name"]');
    const terrainInput = dom.window.document.querySelector('[data-sh-est="terrain"]');
    assert.ok(nameInput, 'establish stage name input should exist');
    assert.equal(terrainInput, null, 'terrain manual input must be removed (auto-compiled from current terrain)');

    // 先验证「再找其他地方」可收起建营提示并恢复常规会话末页
    const dismissEstBtn = dom.window.document.querySelector('[data-sh-action="close-establish"]');
    assert.ok(dismissEstBtn, 'close-establish (再找其他地方) button should exist');
    dismissEstBtn.click();
    assert.equal(dom.window.document.querySelector('[data-sh-establish-stage="1"]'), null, 'clicking 再找其他地方 hides establish stage');

    // 重新点「建立据点」并确认自动识别当前地形 substation + 提交
    dom.window.document.querySelector('[data-sh-action="open-establish"]').click();
    const nameInput2 = dom.window.document.querySelector('[data-sh-est="name"]');
    nameInput2.value = '高压变电避难所';
    nameInput2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));

    const previewEl = dom.window.document.querySelector('[data-sh-est-preview="1"]');
    assert.ok(previewEl, 'auto-compiled terrain preview should render');
    assert.equal(previewEl.getAttribute('data-terrain-id'), 'substation', 'auto preview should match substation terrain');
    assert.ok(previewEl.textContent.includes('变电站'));
    assert.ok(!previewEl.textContent.includes('substation'), 'terrain preview must not expose raw English terrainId');
    assert.ok(!dom.window.document.body.textContent.includes('将自动匹配 7 大 2.5D 初始地形与加成'), 'establish stage must remove parenthetical system note');

    const confirmEstBtn = dom.window.document.querySelector('[data-sh-action="confirm-establish"]');
    assert.ok(confirmEstBtn);
    confirmEstBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(establishedPayload, 'onEstablishCamp should be called');
    assert.equal(establishedPayload.campName, '高压变电避难所');
    assert.equal(establishedPayload.terrainId, 'substation');
    assert.ok(establishedPayload.terrain && establishedPayload.terrain.terrainId === 'substation');

    // 验证提交的 terrain 字段 100% 通过 ops-schema.js 校验
    const estOpCheck = validateOp({
        v: 1,
        op: 'camp-establish',
        campName: establishedPayload.campName,
        terrainNote: establishedPayload.terrainNote,
        terrainId: establishedPayload.terrainId,
        terrain: establishedPayload.terrain,
    });
    assert.equal(estOpCheck.ok, true, `camp-establish op must pass schema validation: ${estOpCheck.message || ''}`);

    hud.destroy();
});

test('R3-Prologue-3: parseRegionClueBodyTags produces schema-valid region-progress ops and zero-layer context injects regions & prologue hunger', () => {
    const cfg = getSampleConfig();
    const t1 = {
        turnId: 't-ctx-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-ctx-1',
            ops: [
                {
                    v: 1,
                    op: 'start',
                    scenario: 'open_wasteland',
                    difficulty: 'standard',
                    seed: 'ctx-seed',
                    prologue: true,
                    protagonist: { name: '林野', occupation: '退役工兵' },
                },
            ],
        }).block,
        body: '第1天清晨踏入废土。',
    };
    const prologueState = replayJournal([t1], cfg, { sessionId: 'sess-ctx' });
    advancePrologueHungerTurn(prologueState);

    // 1) 零层上下文段：序章包含随身口粮、饥饿度与已解锁起点区域
    const segPrologue = buildSurvivalZeroLayerContextSegment(prologueState, cfg);
    assert.ok(segPrologue && segPrologue.content.includes('随身口粮'));
    assert.ok(segPrologue.content.includes('3/4'));
    assert.ok(segPrologue.content.includes('[surv:camp-establish|'));
    assert.ok(segPrologue.content.includes('[surv:region-clue|'));

    // 2) 动态区域发现后：零层上下文注入新区域的 landmarks 与特质摘要
    const dynRegion = compileDynamicRegion({
        name: '锈蚀地铁二号换乘站',
        biome: 'urban_ruin',
        landmarks: ['半淹售票厅', '二号换乘闸机'],
        traitIds: ['quiet_scavenge', 'scrap_vein'],
    }, { ring: 1, seed: 'dyn-ctx-1' });
    prologueState.regions.discovered.push(dynRegion);
    const segWithDyn = buildSurvivalZeroLayerContextSegment(prologueState, cfg);
    assert.ok(segWithDyn.content.includes('锈蚀地铁二号换乘站'));
    assert.ok(segWithDyn.content.includes('半淹售票厅'));
    assert.ok(segWithDyn.content.includes('隐蔽拾荒路线'));

    // 3) 正文 [surv:region-clue|...] 标签解析（含单栏线索、双栏 destId+线索、屏蔽 <think> 内误触发）
    const sampleBody = [
        '<think>内心思考不要触发 [surv:region-clue|思考伪标签]</think>',
        '你在便利店后仓翻出一张油污手绘路线图，标记着旧铁桥后的地下货站。',
        '[surv:region-clue|后仓手绘路线图指向断桥东侧冷库]',
        '[surv:region-clue|clinic|二楼病历夹中藏着近郊卫生所冷链药库坐标]',
    ].join('\n');

    const ops = parseRegionClueBodyTags(sampleBody, { state: prologueState, config: cfg });
    assert.equal(ops.length, 2, 'should parse exactly 2 region-clue tags and ignore <think>');

    for (const op of ops) {
        const checked = validateOp(op);
        assert.equal(checked.ok, true, `region-progress op must pass validateOp: ${checked.message || ''}`);
        assert.equal(op.op, 'region-progress');
        assert.equal(op.delta, 35);
    }
    assert.equal(ops[0].clueText, '后仓手绘路线图指向断桥东侧冷库');
    assert.equal(ops[1].destId, 'clinic');
    assert.equal(ops[1].clueText, '二楼病历夹中藏着近郊卫生所冷链药库坐标');

    // 4) 验证产出的 region-progress op 投入 replayJournal 可推进探索度并触发 50% 新区域线索里程碑
    const t2 = {
        turnId: 't-ctx-2',
        parentTurnId: 't-ctx-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-ctx-2',
            ops: [
                ops[1],
                { v: 1, op: 'region-progress', destId: 'clinic', delta: 35, exploreCountDelta: 0, clueText: '补查二楼档案柜确认冷链门禁密码' },
            ],
        }).block,
        body: '记录完两条探索线索。',
    };
    const replayed = replayJournal([t1, t2], cfg, { sessionId: 'sess-ctx' });
    assert.equal(replayed.regions.progressById.clinic.progress, 70);
    assert.ok(replayed.regions.pendingClues >= 1, 'crossing 50% progress must grant pendingClues');
});

test('R3-Prologue-4: opening-regex.html 极简开场保持开放式废土、零层模板与世界书约定', () => {
    const htmlPath = 'E:/xiangmu/奶龙王一键制卡/output/末日求生卡/frontend/opening-regex.html';
    const jsonPath = 'E:/xiangmu/奶龙王一键制卡/output/末日求生卡/末日求生卡.json';

    const html = fs.readFileSync(htmlPath, 'utf8');
    const card = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

    assert.equal(card.data.extensions.zero_layer, true, '本卡必须保持零层模式');
    assert.equal(card.data.extensions.regex_scripts.length, 1, '只打包欢迎页面正则');
    // 1) opening-regex.html 已移除 #scenarioGrid 与 3 张固定营地选择卡，改为开放式废土序章
    assert.equal(html.includes('id="scenarioGrid"'), false, 'opening-regex.html must not contain #scenarioGrid');
    assert.equal(/data-scenario\s*=\s*"(?:shelter|caravan|ruin_outpost)"/.test(html), false, 'opening-regex.html must remove the 3 camp preset cards');
    assert.doesNotMatch(html, /openWastelandIntro|#c83e36|灰烬避难所|<img class="surv-crest"/);
    assert.match(html, /<h1 id="cardTitle">灰烬纪元<\/h1>/);
    assert.match(html, /<svg [^>]*class="surv-crest"/);
    assert.equal(html.match(/data:image\/webp;base64,/g)?.length, 1);
    assert.ok(html.includes('ASHEN ERA // YEAR 03'));
    assert.equal(html.includes('surv-prologue-pills'), false, 'opening-regex.html must remove .surv-prologue-pills manual badges');
    assert.equal(html.includes('无预设固定营地'), false, 'opening-regex.html must remove 无预设固定营地 manual tag');
    assert.ok(html.includes('id="difficultyGrid"'), 'difficulty selector must remain');
    assert.ok(html.includes('id="startBtn"'), 'start button must remain');
    assert.ok(html.includes("scenario: 'open_wasteland'"), 'legacy CDN fallback must launch openProtagonistCreator with open_wasteland');

    // 2) 模板继续内嵌；剧情预设由用户配置，卡片不得捆绑或替换其占位符。
    const replaceStr = card?.data?.extensions?.regex_scripts?.[0]?.replaceString || '';
    assert.ok(replaceStr.startsWith('```html\n') && replaceStr.endsWith('\n```'), 'replaceString must keep ```html wrapper');

    const tplMatch = replaceStr.match(/const EMBEDDED_TEMPLATE_BASE64 = "([^"]+)";/);
    const presetMatch = replaceStr.match(/const EMBEDDED_PRESET_BASE64 = "([^"]+)";/);
    assert.ok(tplMatch && tplMatch[1].length > 1000 && tplMatch[1] !== '{{TEMPLATE_BASE64}}', 'EMBEDDED_TEMPLATE_BASE64 must be preserved intact');
    assert.equal(presetMatch?.[1], '{{PRESET_BASE64}}', '剧情预设必须保持未捆绑占位符');
    assert.equal(Object.hasOwn(card.data.extensions, 'plotPreset'), false);

    const innerHtml = replaceStr.replace(/^```html\n/, '').replace(/\n```$/, '');
    const normalizedJsonHtml = innerHtml
        .replace(tplMatch[1], '{{TEMPLATE_BASE64}}')
        .replace(presetMatch[1], '{{PRESET_BASE64}}');
    // 发布前保留旧版卡包不动，跨版本验证模板/预设接口；同版卡包仍须逐字一致。
    const overlayVersion = source => source.match(/function ensureHostBootOverlay\(win\)[\s\S]*?version: (\d+),/)?.[1];
    assert.equal(overlayVersion(html), '5');
    assert.match(html, /data-boot-close aria-label="退出遮罩，返回酒馆" title="退出遮罩，返回酒馆 \(Esc\)"/);
    assert.doesNotMatch(html, /01 运行环境|02 叙事数据库|03 核心素材/);
    if (['2', '3', '4'].includes(overlayVersion(normalizedJsonHtml))) {
        const embeds = /const EMBEDDED_(?:TEMPLATE|PRESET).*;/g;
        assert.equal(html.match(embeds)?.length, 4);
        assert.deepEqual(normalizedJsonHtml.match(embeds), html.match(embeds));
    } else {
        assert.equal(normalizedJsonHtml, html, '同版开场 HTML 与卡内正则必须逐字一致');
    }

    // 3) 世界书条目 4（及联动条目）包含新规则说明
    const entries = card?.data?.character_book?.entries || [];
    const entry4 = entries.find((e) => e.id === 4);
    assert.ok(entry4, 'worldbook entry 4 must exist');
    assert.ok(entry4.content.includes('2 处近郊起点'), 'entry 4 must mention 2 starter destinations');
    assert.ok(entry4.content.includes('[surv:region-clue|'), 'entry 4 must document [surv:region-clue|...]');
    assert.ok(entry4.content.includes('[surv:camp-establish|'), 'entry 4 must document [surv:camp-establish|...]');
    assert.ok(entry4.content.includes('随身口粮') && entry4.content.includes('饥饿'), 'entry 4 must explain prologue rations/hunger urgency');
    assert.ok(entry4.content.includes('2.5D 初始地形'), 'entry 4 must explain 2.5D initial terrain generation');
    assert.ok(entry4.content.includes('魅力/口才交涉'), 'entry 4 must explain post-establishment persuasion check recruitment');
});
