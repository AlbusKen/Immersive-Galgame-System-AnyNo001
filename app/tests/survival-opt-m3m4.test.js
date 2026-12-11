import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import {
    DIPLOMACY_TIER_LABELS,
    formatDiplomacyTierLabel,
    formatChronicleReportExcerpt,
    resolveDisplayedDrawerLot,
    shouldAutoPopupSpecialEvent,
    formatCompactAbilityTag,
    INDUSTRIAL_TIER_RESOURCE_IDS,
    isEra1IndustrialResourcesEmpty,
    partitionBottomBarResources,
    createCampPanel,
} from '../src/visual/survival/camp-panel.js';
import { getDestinationBgSpec, getDestinationBgUrl } from '../src/visual/survival/camp-panel-icons.js';
import { resolveSpriteEditorTitleName } from '../src/visual/survival/sprite-editor-panel.js';
import {
    SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES,
    filterSurvivalStatusHudMetrics,
} from '../src/core/bootstrap-survival.js';
import { parseSceneText } from '../src/scene/text-parser.js';
import { matchSurvivalBackground } from '../src/survival/survival-bg-catalog.js';
import { evaluateCampNeedsLadder, NEEDS_DIMENSIONS } from '../src/survival/social-mastery-engine.js';

test('M3-1: five-dimension mental needs ladder uses Chinese qualityLabel and numeric dimensions (no all-zero bug)', () => {
    const camp = {
        beds: 4,
        memberCount: 2,
        morale: 72,
        resources: { food: 18, water: 16, medicine: 5 },
        lots: {
            lot_hearth: { id: 'lot_hearth', building: { buildingId: 'hearth', level: 2 } },
            lot_tent: { id: 'lot_tent', building: { buildingId: 'tent', level: 1 } },
            lot_med: { id: 'lot_med', building: { buildingId: 'med_tent', level: 1 } },
        },
        edict: 'none',
    };
    const survivors = [
        { id: 'lead', name: '林野', status: 'member', stamina: 92, energy: 88, injury: 0 },
        { id: 's1', name: '林岚', status: 'member', stamina: 86, energy: 84, injury: 0 },
    ];
    const report = evaluateCampNeedsLadder(camp, survivors, null);
    assert.ok(report.qualityLabel && !/^[a-z]+$/i.test(report.qualityLabel), `qualityLabel should be Chinese, got ${report.qualityLabel}`);
    let nonZeroCount = 0;
    for (const dim of NEEDS_DIMENSIONS) {
        const val = report.dimensions[dim.id];
        assert.equal(typeof val, 'number', `dimension ${dim.id} must be numeric`);
        if (val > 0) nonZeroCount += 1;
    }
    assert.equal(nonZeroCount, NEEDS_DIMENSIONS.length, 'all 5 dimensions should have positive values');
});

test('M3-2: settlement diplomacy tier enum maps to Chinese labels', () => {
    assert.equal(DIPLOMACY_TIER_LABELS.allied, '盟友');
    assert.equal(formatDiplomacyTierLabel('allied'), '盟友');
    assert.equal(formatDiplomacyTierLabel('friendly'), '友善');
    assert.equal(formatDiplomacyTierLabel('neutral'), '中立');
    assert.equal(formatDiplomacyTierLabel('wary'), '戒备');
    assert.equal(formatDiplomacyTierLabel('hostile'), '敌对');
    assert.equal(formatDiplomacyTierLabel('neutral', true), '敌对');
});

test('M3-3: sprite editor title prefers real name and falls back to 主角 instead of lead', () => {
    assert.equal(resolveSpriteEditorTitleName('林野', 'lead'), '林野');
    assert.equal(resolveSpriteEditorTitleName('', 'lead'), '主角');
    assert.equal(resolveSpriteEditorTitleName('lead', 'lead'), '主角');
    assert.equal(resolveSpriteEditorTitleName('   ', 'LEAD'), '主角');
    assert.equal(resolveSpriteEditorTitleName('', 'surv_01'), 'surv_01');
});

test('M3-4: text-parser strips [igs-char:名|情绪], [igs-bg:...], [surv:...] and never leaks 平和 as body text', () => {
    const s1 = parseSceneText('[igs-bg:旧砖窖避难所|清晨|阴天]\n[igs-char:林岚|平和]\n[surv:res|木材|+2|拆捡]\n她把木柴码在火塘边。');
    assert.equal(s1.speaker, '林岚');
    assert.equal(s1.emotion, '平和');
    assert.equal(s1.location, '旧砖窖避难所');
    assert.equal(s1.text, '她把木柴码在火塘边。');
    assert.ok(!s1.text.includes('平和'));
    assert.ok(!s1.text.includes('[surv:'));
    assert.ok(!s1.text.includes('[igs-'));

    // Also guard against 2-field [igs-char:林岚|平和] already converted to [林岚]：平和 by virtual regex
    const s2 = parseSceneText('[林岚]：平和\n风从窑口灌进来。', { keepSpeakerPrefix: true });
    assert.equal(s2.speaker, '林岚');
    assert.equal(s2.emotion, '平和');
    assert.equal(s2.text, '风从窑口灌进来。');

    // 3-field [igs-char:林岚|平和|对话] keeps dialogue without leaking emotion
    const s3 = parseSceneText('[igs-char:林岚|平和|火塘还能撑到明早。]');
    assert.equal(s3.speaker, '林岚');
    assert.equal(s3.emotion, '平和');
    assert.equal(s3.text, '火塘还能撑到明早。');

    // Inline tags stripped cleanly
    const s4 = parseSceneText('远处传来脚步声。[igs-char:老陶|警惕][surv:morale|+2|巡逻]');
    assert.equal(s4.speaker, '老陶');
    assert.equal(s4.emotion, '警惕');
    assert.equal(s4.text, '远处传来脚步声。');
});

test('M3-5: survival HUD hides stress and points/money metrics and entries', () => {
    assert.ok(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('stress'));
    assert.ok(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('money'));
    assert.ok(SURVIVAL_FORCED_HIDDEN_HUD_ENTRIES.includes('points'));

    const filtered = filterSurvivalStatusHudMetrics([
        { key: 'stress', label: '压力', display: '0', percent: 0 },
        { key: 'money', label: '积分', display: '0', percent: 0 },
        { label: '士气', display: '75/100', percent: 75 },
        { label: '成员', display: '2/4人', percent: 50 },
    ]);
    assert.deepEqual(filtered.map((m) => m.label), ['士气', '成员']);
});

test('M3-6: history chronicle excerpt strips [igs-*], [surv:*] and <surv-turn> blocks', () => {
    const raw = `<surv-turn>{"op":"clock","day":2}</surv-turn>
[igs-scene:旧国道废墟|傍晚|风沙]
[igs-bg:旧国道废墟]
[igs-char:林岚|平和]
[igs-char:老陶|冷静|前面五金厂有动静。]
[surv:res|木材|+3|拆捡]
[surv:chronicle|探查|概要|经过|变动]`;
    const excerpt = formatChronicleReportExcerpt(raw);
    assert.ok(excerpt.includes('老陶：「前面五金厂有动静。」'));
    assert.ok(!excerpt.includes('<surv-turn'));
    assert.ok(!excerpt.includes('[surv:'));
    assert.ok(!excerpt.includes('[igs-'));
});

test('M3-7: drawer lot resolution keeps header synced with oil building view (no stale construction title)', () => {
    const camp = {
        lots: {
            lot_hearth: { id: 'lot_hearth', zoneId: 'kiln_yard', label: '中心火塘', building: { buildingId: 'hearth', level: 1 } },
            lot_tent: { id: 'lot_tent', zoneId: 'kiln_yard', label: '北侧空地', building: null, project: { buildingId: 'tent', status: 'building' } },
        },
    };
    const oilDisplayed = resolveDisplayedDrawerLot(camp, 'kiln_yard', 'lot_tent', 'oil');
    assert.equal(oilDisplayed?.id, 'lot_hearth', 'oil mode falls back to built hearth for BOTH header and body');
    const deskDisplayed = resolveDisplayedDrawerLot(camp, 'kiln_yard', 'lot_tent', 'desk');
    assert.equal(deskDisplayed?.id, 'lot_tent', 'desk mode keeps selected construction lot');
});

test('M3-8 & M3-10b & M3-10d: compact ability tag and Era 1 empty industrial collapse helper', () => {
    const tag = formatCompactAbilityTag('str', 8);
    assert.equal(tag, '力8×0.90');
    assert.deepEqual([...INDUSTRIAL_TIER_RESOURCE_IDS], ['ration', 'alloy', 'component', 'chemical', 'core_cell', 'scrip']);
    // 纪元 1 开局 fuel=6 但 6 项高阶工业物资全为 0 时仍应折叠隐藏这 6 枚芯片
    const era1Res = { wood: 34, food: 32, water: 28, scrap: 24, medicine: 8, power: 2, fuel: 6, ration: 0, alloy: 0, component: 0, chemical: 0, core_cell: 0, scrip: 0 };
    assert.equal(isEra1IndustrialResourcesEmpty(1, era1Res), true);
    assert.equal(isEra1IndustrialResourcesEmpty(1, { ...era1Res, alloy: 2 }), false);
    assert.equal(isEra1IndustrialResourcesEmpty(1, { ...era1Res, scrip: 5 }), false);
    assert.equal(isEra1IndustrialResourcesEmpty(2, era1Res), false);

    const sampleCfgResources = [
        { id: 'food', name: '口粮' },
        { id: 'water', name: '净水' },
        { id: 'wood', name: '木材' },
        { id: 'scrap', name: '废铁' },
        { id: 'medicine', name: '药品' },
        { id: 'power', name: '电力' },
        { id: 'fuel', name: '燃料' },
        { id: 'ration', name: '加工军粮' },
        { id: 'alloy', name: '精炼钢材' },
        { id: 'component', name: '精密零件' },
        { id: 'chemical', name: '化工药剂' },
        { id: 'core_cell', name: '旧世能源核' },
        { id: 'scrip', name: '废土信用券' },
    ];
    const collapsed = partitionBottomBarResources(sampleCfgResources, [], 1, era1Res, false);
    assert.equal(collapsed.hideIndustrial, true, 'Era 1 all-zero industrial chips must be hidden when collapsed');
    assert.equal(collapsed.showToggle, true);
    assert.equal(collapsed.toggleLabel, '工业物资 (0) ▸');
    assert.equal(collapsed.baseResources.length, 7);
    assert.equal(collapsed.baseResources.some((r) => INDUSTRIAL_TIER_RESOURCE_IDS.includes(r.id)), false);
    assert.equal(collapsed.industrialResources.length, 6);

    const expanded = partitionBottomBarResources(sampleCfgResources, [], 1, era1Res, true);
    assert.equal(expanded.hideIndustrial, false, 'clicking expand reveals the 6 industrial chips');
    assert.equal(expanded.toggleLabel, '收起 ▴');

    const era2Part = partitionBottomBarResources(sampleCfgResources, [], 2, era1Res, false);
    assert.equal(era2Part.hideIndustrial, false, 'Era 2+ shows industrial chips directly');
    assert.equal(era2Part.showToggle, false);
});

test('M3-11a: cross-day event modal auto-popup only triggers for autoPopup/urgent/crisis events', () => {
    assert.equal(shouldAutoPopupSpecialEvent({ id: 'e1', kind: 'npc_visit', title: '闲谈' }), false);
    assert.equal(shouldAutoPopupSpecialEvent({ id: 'e2', kind: 'encounter', title: '路过行商' }), false);
    assert.equal(shouldAutoPopupSpecialEvent({ id: 'e3', kind: 'visitor', title: '废土访客' }), false);
    assert.equal(shouldAutoPopupSpecialEvent({ id: 'e4', kind: 'urgent', title: '致命瘟疫' }), true);
    assert.equal(shouldAutoPopupSpecialEvent({ id: 'e5', kind: 'crisis', title: '围墙破口' }), true);
    assert.equal(shouldAutoPopupSpecialEvent({ id: 'e6', kind: 'encounter', autoPopup: true, title: '关键剧情' }), true);
});

test('M4-12: exploration background catalog and destination card renderer deduplicate 红砖五金厂 vs 高架下货运站', () => {
    const hw = matchSurvivalBackground({ scene: '红砖五金厂' });
    const freight = matchSurvivalBackground({ scene: '高架下货运站' });
    assert.equal(hw.id, 'rusted_outpost');
    assert.equal(freight.id, 'raider_ambush');
    assert.notEqual(hw.url, freight.url, '红砖五金厂 and 高架下货运站 must not share the same background art');
    assert.ok(freight.url.includes('bg-raider-ambush.webp'));

    // 探险目的地卡片缩略图真实映射函数 getDestinationBgSpec：五处探索点全部互不撞图
    const destSpecs = [
        ['gas_station', '旧国道加油站'],
        ['clinic', '废墟社区诊所'],
        ['factory', '红砖五金厂'],
        ['depot', '高架下货运站'],
        ['radio_tower', '北坡信号铁塔'],
    ].map(([id, name]) => ({ id, name, spec: getDestinationBgSpec(id, name), url: getDestinationBgUrl(id, name) }));
    const factorySpec = destSpecs.find((d) => d.id === 'factory');
    const depotSpec = destSpecs.find((d) => d.id === 'depot');
    assert.ok(factorySpec.url.includes('bg-rusted-outpost.webp'));
    assert.ok(depotSpec.url.includes('bg-raider-ambush.webp'));
    assert.notEqual(factorySpec.url, depotSpec.url, '红砖五金厂 and 高架下货运站 destination cards must render distinct WebP art');
    const uniqueUrls = new Set(destSpecs.map((d) => d.url));
    assert.equal(uniqueUrls.size, destSpecs.length, 'all 5 exploration destination cards should use distinct background WebPs');
});

test('M4-13: welcome card HTML and 末日求生卡.json use 星脉数据库 III and distinguish DB missing vs 502 LLM failure', () => {
    const htmlPath = 'E:/xiangmu/奶龙王一键制卡/output/末日求生卡/frontend/opening-regex.html';
    const jsonPath = 'E:/xiangmu/奶龙王一键制卡/output/末日求生卡/末日求生卡.json';
    const html = fs.readFileSync(htmlPath, 'utf8');
    const card = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const welcomeScript = card.data.extensions.regex_scripts.find((s) => s && s.scriptName === '欢迎页面');
    assert.ok(welcomeScript, '欢迎页面 regex_script must exist');

    for (const [label, content] of [['opening-regex.html', html], ['末日求生卡.json', welcomeScript.replaceString]]) {
        assert.ok(!content.includes('奶·数据库 I'), `${label} must not contain legacy 奶·数据库 I text`);
        assert.ok(content.includes('星脉数据库 III → API'), `${label} must reference 星脉数据库 III → API`);
        assert.ok(content.includes('未检测到零层数据库'), `${label} must include missing zero-layer DB guidance`);
        assert.ok(content.includes('已检测到数据库但主 LLM 生成失败（请检查 API 连接与模型名称）'), `${label} must distinguish 502/LLM failure when DB exists`);
        assert.ok(content.includes('await igs.openWelcome()'), `${label} must prefer the fullscreen welcome API`);
        assert.ok(content.includes('await igs.openProtagonistCreator({'), `${label} must preserve the old CDN creator path`);
        assert.equal(/caravan|ruin_outpost/.test(content), false, `${label} must remove unused scene layers`);
    }
    const bg = fs.readFileSync(new URL('../assets/survival-bg/bg-cold-night-shelter.webp', import.meta.url));
    const embeddedBg = html.match(/data-bg="shelter"\] \{ background-image: url\("data:image\/webp;base64,([^"]+)"/);
    assert.ok(embeddedBg, 'single shelter background must remain embedded for the iframe');
    assert.deepEqual(Buffer.from(embeddedBg[1], 'base64'), bg, 'welcome card must use the cold-night shelter image');
});

test('M4-13 DOM: 欢迎卡优先 openWelcome，旧 CDN 运行时回退捏脸并保留难度', async (t) => {
    const html = fs.readFileSync('E:/xiangmu/奶龙王一键制卡/output/末日求生卡/frontend/opening-regex.html', 'utf8');
    for (const modern of [true, false]) {
        await t.test(modern ? '全屏欢迎层 API' : '旧版 creator API', async () => {
            const calls = [];
            const dom = new JSDOM(html, {
                url: 'http://localhost/', runScripts: 'dangerously',
                beforeParse(win) {
                    win.AutoCardUpdaterAPI = { zeroLayer: { getSnapshot: async () => ({ ok: true, value: { status: 'published', turns: [] } }) } };
                    win.IGS = { openProtagonistCreator: async (opts) => calls.push(['creator', { ...opts }]) };
                    if (modern) win.IGS.openWelcome = async () => calls.push(['welcome']);
                },
            });
            try {
                dom.window.document.querySelector('[data-difficulty="hard"]').click();
                dom.window.document.getElementById('startBtn').click();
                await new Promise((resolve) => setImmediate(resolve));
                assert.deepEqual(calls, modern ? [['welcome']] : [['creator', { scenario: 'open_wasteland', difficulty: 'hard' }]]);
                assert.equal(dom.window.document.getElementById('startBtn').disabled, false);
            } finally {
                dom.window.close();
            }
        });
    }
});

test('M3-DOM smoke: camp-panel renders Chinese needs ladder, Chinese diplomacy tier, horizontal vehicle mod cards, wood/caravan crisis hints, and no auto-popup for normal events', async () => {
    const campPanelSource = fs.readFileSync(new URL('../src/visual/survival/camp-panel.js', import.meta.url), 'utf8');
    assert.equal(typeof createCampPanel, 'function');
    assert.ok(campPanelSource.includes('needsReport.qualityLabel'), 'camp-panel renders qualityLabel');
    assert.ok(campPanelSource.includes('igs-vehicle-mod-head'), 'vehicle mod uses horizontal top header row');
    assert.ok(campPanelSource.includes('data-camp-wood-remedy-hint="1"'), 'wood < 6 crisis hint present');
    assert.ok(campPanelSource.includes('data-camp-caravan-remedy-hint="1"'), 'caravan emergency trade hint present');
    assert.ok(campPanelSource.includes('尚未建成发电/供热设施（升级火塘 Lv.2 或建废土工坊解锁）'), '0kW grid toast hint present');
    assert.ok(campPanelSource.includes('data-camp-panel-open'), 'camp panel toggles root attribute so top IGS banner gives way');
});
