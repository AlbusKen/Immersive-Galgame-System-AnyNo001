import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileFunction } from 'node:vm';
import { JSDOM } from 'jsdom';

import { FEATURE_DISABLED_REASON, featureDisabled } from '../src/stubs/feature-disabled.js';
import * as generatedImagesStub from '../src/stubs/generated-images.js';
import * as mediaDisabledStub from '../src/stubs/media-disabled.js';
import * as live2dStub from '../src/stubs/live2d.js';
import * as cgGalleryStub from '../src/stubs/cg-gallery.js';
import * as mapPanelStub from '../src/stubs/map-panel.js';
import * as phoneStub from '../src/stubs/phone.js';
import * as feedStub from '../src/stubs/feed.js';
import * as danmakuStub from '../src/stubs/danmaku.js';
import * as romanceStub from '../src/stubs/romance.js';
import * as waitStageStub from '../src/stubs/wait-stage.js';
import * as originStub from '../src/stubs/origin.js';
import * as forumStub from '../src/stubs/forum.js';
import * as dlcModsStub from '../src/stubs/dlc-mods.js';

import { SETTINGS_CATEGORIES, SETTINGS_PAGES, DEFAULT_SETTINGS_PAGE, resolveSettingsPage } from '../src/survival/settings-pages.js';
import { ORIGINAL_READER_TOOLBAR_BUTTONS, SURVIVAL_REMOVED_TOOLBAR_IDS, getOriginalReaderHtml } from '../src/survival/original-reader-source-survival.js';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { runSurvivalBuild } from '../scripts/build-survival.js';

let buildOutDir = '';
let survivalBundlePath = '';
let survivalDebugBundlePath = '';
let survivalCssPath = '';

before(async () => {
    // 每次测试在临时目录现构当前源码，避免读取仓库里滞后的 app/dist 产物或弄脏工作区。
    buildOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igs-survival-build-'));
    await runSurvivalBuild({ outDir: buildOutDir });
    survivalBundlePath = path.join(buildOutDir, 'igs-survival.bundle.js');
    survivalDebugBundlePath = path.join(buildOutDir, 'igs-survival.bundle.debug.js');
    survivalCssPath = path.join(buildOutDir, 'igs-survival.bundle.css');
});

after(() => {
    if (buildOutDir) {
        fs.rmSync(buildOutDir, { recursive: true, force: true });
    }
});

test('survival stubs: all disabled features fail-closed with feature-disabled without host probing', async () => {
    assert.deepEqual(featureDisabled(), { ok: false, reason: FEATURE_DISABLED_REASON });

    assert.deepEqual(await generatedImagesStub.createNaiOfficialClient().generate(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(await generatedImagesStub.createImageBackend().generateForReader(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(await generatedImagesStub.createReaderImageService().generate(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(await generatedImagesStub.createGenerationQueue().enqueue(), { ok: false, reason: 'feature-disabled' });

    assert.deepEqual(await mediaDisabledStub.createIndexedDbCgIndexStore().get('k'), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(await mediaDisabledStub.createIndexedDbIllustrationStore().put('k', {}), { ok: false, reason: 'feature-disabled' });
    assert.equal(mediaDisabledStub.isMatteUnlocked(), false);

    assert.deepEqual(live2dStub.syncLive2dStage(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(await live2dStub.openLive2dPanel(), { ok: false, reason: 'feature-disabled' });
    assert.equal(live2dStub.resolveCharacterLive2dBinding(), null);

    assert.deepEqual(cgGalleryStub.createCgGalleryPanel().open(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(mapPanelStub.createMapPanelController().open(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(phoneStub.applyPhoneLook(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(feedStub.createFeedsApi().parse(), { ok: false, reason: 'feature-disabled', posts: [] });
    assert.equal(feedStub.parseFeedBody('test'), undefined);
    assert.deepEqual(danmakuStub.applyDanmakuToDom(), { ok: false, reason: 'feature-disabled' });
    assert.ok(danmakuStub.LIVE_ICONS.close.includes('<svg'));
    assert.deepEqual(romanceStub.applyRomanceToDom(), { ok: false, reason: 'feature-disabled' });
    assert.equal(waitStageStub.getWaitStageGamePack(), null);
    assert.deepEqual(waitStageStub.createWaitGamesApi().open(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(originStub.createOriginRuntime().open(), { ok: false, reason: 'feature-disabled' });
    assert.equal(originStub.resolveOriginBinding(), null);
    assert.equal(originStub.isOriginRecord({ type: 'origin' }), false);
    assert.deepEqual(forumStub.syncForumReader(), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(dlcModsStub.createUiSkinsApi().register({ id: 'x' }), { ok: false, reason: 'feature-disabled' });
    assert.deepEqual(dlcModsStub.loadMods(), { ok: false, reason: 'feature-disabled', mods: [] });
});

test('survival settings pages: only keeps the 6 approved categories', () => {
    const ids = SETTINGS_CATEGORIES.map(([id]) => id);
    assert.deepEqual(ids, ['style', 'stats', 'combat', 'camp', 'sprite', 'secondary-api']);
    assert.equal(DEFAULT_SETTINGS_PAGE, 'style');
    assert.equal(resolveSettingsPage({ tab: 'origin' }), 'style');
    assert.equal(resolveSettingsPage({ tab: 'source' }), 'style');
    assert.equal(resolveSettingsPage({ tab: 'llm' }), 'secondary-api');
    assert.equal(resolveSettingsPage({ tab: 'camp' }), 'camp');
    assert.equal(resolveSettingsPage({ tab: 'sprite' }), 'sprite');
    assert.ok(SETTINGS_PAGES.every(([, , cat]) => ids.includes(cat)));
});

test('survival toolbar: strips disabled feature buttons from both list and HTML', () => {
    const keptIds = new Set(ORIGINAL_READER_TOOLBAR_BUTTONS.map((b) => b.id));
    for (const removed of SURVIVAL_REMOVED_TOOLBAR_IDS) {
        assert.equal(keptIds.has(removed), false, `toolbar button should be removed: ${removed}`);
    }
    const html = getOriginalReaderHtml();
    for (const removed of SURVIVAL_REMOVED_TOOLBAR_IDS) {
        assert.equal(html.includes(`id="igs-btn-${removed}"`), false, `HTML button should be removed: ${removed}`);
    }
    assert.equal(keptIds.has('combat-status'), true);
    assert.equal(keptIds.has('settings'), true);
});

test('survival bundle artifacts exist and contain no forbidden stubbed feature signatures', () => {
    assert.ok(fs.existsSync(survivalBundlePath), 'igs-survival.bundle.js missing');
    assert.ok(fs.existsSync(survivalCssPath), 'igs-survival.bundle.css missing');
    const code = fs.readFileSync(survivalBundlePath, 'utf8');
    assert.ok(code.includes('bootstrapSurvivalIGS'));
    assert.equal(/(?:\.\/|assets\/)(?:bgm|backgrounds)\//.test(code), false, 'survival bundle contains built-in BGM or background URLs');
    assert.equal([...code.matchAll(/\.\/voice\/[\w.-]+\.mp3/g)].length, 1860, 'survival bundle should keep all built-in voice URLs');
    const forbidden = [
        'nai-official-client',
        'igs-cg-index',
        'live2d-model-store',
        'wait-stage-mahjong',
        'scmj/xzdd-factory',
        'forum-reader-layer',
        'origin-economy',
        'map-panel-style',
        'my-phone-fields',
        'cg-gallery-panel',
        'danmaku-audience',
        'romance-intimate-runtime',
    ];
    for (const sig of forbidden) {
        assert.equal(code.includes(sig), false, `forbidden signature found in survival bundle: ${sig}`);
    }

    // 只排除清单和包专用模块；保留 fx-pack-registry、fx-pack-fields 及日常演出共用的模型和效果。
    const packModules = [
        'fx-pack-transform', 'fx-transform', 'fx-transform-model', 'fx-transform-sfx', 'fx-transform-style',
        'fx-pack-beats', 'fx-beats-model', 'fx-beats-build', 'fx-beats-sfx', 'fx-beats-style',
        'fx-pack-festival', 'fx-festival-build', 'fx-festival-sfx', 'fx-festival-style',
        'fx-pack-variety', 'fx-variety', 'fx-variety-ambience', 'fx-variety-model', 'fx-variety-sfx', 'fx-variety-style',
        'fx-pack-harem', 'fx-harem', 'fx-harem-ambience', 'fx-harem-model', 'fx-harem-sfx', 'fx-harem-style',
        'fx-pack-abo', 'fx-abo-model', 'fx-abo-build', 'fx-abo-sfx', 'fx-abo-style',
        'fx-pack-myth', 'fx-myth', 'fx-myth-ambience', 'fx-myth-model', 'fx-myth-sfx', 'fx-myth-style',
        'fx-pack-wuxia', 'fx-wuxia', 'fx-wuxia-model', 'fx-wuxia-sfx', 'fx-wuxia-style',
        'fx-pack-nsfw', 'fx-nsfw-model', 'fx-nsfw-build', 'fx-nsfw-sfx', 'fx-nsfw-style',
        'fx-pack-coc', 'fx-pack-coc-ambience', 'fx-pack-coc-build', 'fx-pack-coc-model', 'fx-pack-coc-sfx',
        'fx-pack-coc-style', 'fx-pack-coc-css-base', 'fx-pack-coc-css-a', 'fx-pack-coc-css-b', 'fx-pack-coc-css-c',
        'fx-pack-places', 'fx-places-model', 'fx-places-render', 'fx-places-sfx', 'fx-places-style', 'fx-places-voices',
        'fx-pack-idol', 'fx-idol', 'fx-idol-ambience', 'fx-idol-model', 'fx-idol-sfx', 'fx-idol-style',
        'fx-pack-camera', 'fx-camera', 'fx-camera-parts', 'fx-camera-sfx', 'fx-camera-style', 'camera-steps-audio',
        'ancient-panel-layout',
    ];
    for (const name of packModules) {
        const modulePath = `src/visual/igs-ui/${name}.js`;
        assert.equal(code.includes(modulePath), false, `unexpected FX pack module: ${modulePath}`);
    }
});

function loadSurvivalBundle() {
    // 只运行调试包的模块注册段，取构建实际绑定的消费方，不启动宿主或改动公开导出。
    const debug = pathToFileURL(survivalDebugBundlePath);
    const [modules] = fs.readFileSync(debug, 'utf8').split('const __igsEntry =');
    return compileFunction(`${modules.replaceAll('import.meta.url', 'bundleUrl')}\nreturn __igsRequire;`, ['bundleUrl'])(debug.href);
}

test('survival bundle: 废土遭遇导演能召回亲历账本并过滤隐秘身份', () => {
    const fromBundle = loadSurvivalBundle();
    // 按正式入口的顺序初始化，不能先加载账本，否则会掩盖循环依赖的解构时机。
    fromBundle('src/index-survival.js');
    const { expeditionMemory } = fromBundle('src/survival/camp-event-director.js');
    const seen = { day: 1, title: '街区警务站', participants: ['lead'] };
    const state = {
        clock: { day: 1 },
        survivors: { byId: { lead: { name: '林野' } } },
        chronicles: [seen, { ...seen, title: '发现内鬼' }],
    };
    assert.deepEqual(expeditionMemory(state, ['lead']).state.chronicles, [seen]);
});

test('survival bundle: 分钟走表在施工满 1440 分钟时完工，时钟与源码回放一致', async () => {
    const fromBundle = loadSurvivalBundle();
    fromBundle('src/index-survival.js');
    const { replayJournal } = fromBundle('src/survival/turn-journal/replay.js');
    const { formatTurnBlock } = fromBundle('src/survival/turn-journal/block.js');
    const { buildSampleSurvivalConfig } = fromBundle('src/survival/config/schema.js');
    const { replayJournal: replaySource } = await import('../src/survival/turn-journal/replay.js');
    const ops = [
        { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'mc3' },
        { v: 1, op: 'camp-establish', campName: '旧砖窑避难所' },
        { v: 1, op: 'clock', advance: 1 }, // 正午开工，避免把跨日结算误判为按分钟完工。
        { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'tent' },
        { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
        { v: 1, op: 'clock-mode', mode: 'minute' },
    ];
    for (const minutes of [1439, 1440]) {
        const block = formatTurnBlock({ batchId: 'b_mc3', ops: [...ops, { v: 1, op: 'clock-tick', minutes }] });
        assert.equal(block.ok, true);
        const turns = [{ turnId: 't1', parentTurnId: null, ordinal: 1, input: block.block, body: '' }];
        const state = replayJournal(turns, buildSampleSurvivalConfig(), { sessionId: 'mc3' });
        const source = replaySource(turns, buildSampleSurvivalConfig(), { sessionId: 'mc3' });
        assert.deepEqual(state.rejectedOps, []);
        assert.deepEqual(source.rejectedOps, []);
        assert.equal(state.clock.minute, source.clock.minute);
        const lot = state.camp.lots['lot-1a'];
        if (minutes === 1439) assert.equal(lot.project.progress, 1439 / 1440);
        else {
            assert.equal(lot.project, null);
            assert.equal(lot.building.buildingId, 'tent');
        }
    }
});

test('survival DLC stub: syncDlcFx returns an array', () => {
    assert.ok(Array.isArray(dlcModsStub.syncDlcFx()));
});

test('survival bundle: applyFxToDom returns a played array with fxTags enabled', (t) => {
    const fromBundle = loadSurvivalBundle();
    const { applyFxToDom } = fromBundle('src/visual/igs-ui/fx-runtime.js');
    const dom = new JSDOM('<div id="igs-stage-motion"></div>');
    t.after(() => dom.window.close());
    const root = dom.window.document.body;
    const snapshot = {
        messageId: 1,
        content: { currentIndex: 0 },
        readerSettings: { fxTags: { enabled: true } },
    };
    let result;
    assert.doesNotThrow(() => { result = applyFxToDom(root, snapshot); });
    assert.ok(root.querySelector('#igs-fx-stage'));
    assert.ok(Array.isArray(result.played));
});

test('survival bundle: empty BGM and background packs keep user tracks and scenes', () => {
    const fromBundle = loadSurvivalBundle();
    const { mergeDefaultBgm } = fromBundle('src/bgm/merge-default-bgm.js');
    const { pickBgmTrack, applySceneAudio } = fromBundle('src/visual/igs-ui/scene-audio.js');
    const bgm = { enabled: true, tracks: mergeDefaultBgm([]).tracks };
    assert.deepEqual(bgm.tracks, []);
    assert.equal(pickBgmTrack(bgm.tracks), null);
    assert.equal(applySceneAudio(null, { bgm }).track, null);
    const track = { id: 'mine', url: 'https://example.org/music.ogg', keywords: [] };
    assert.equal(pickBgmTrack(mergeDefaultBgm([track]).tracks).url, track.url);
    const { mergeDefaultBackgrounds } = fromBundle('src/backgrounds/merge-default-backgrounds.js');
    const scenes = { camp: { url: 'https://example.org/camp.webp' } };
    assert.deepEqual(mergeDefaultBackgrounds(scenes), { scenes, added: [], skipped: [] });
});

test('bootstrapSurvivalIGS boots cleanly in jsdom, disables image generation, and shuts down', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="extensionsMenu"></div><div id="extensions_settings2"></div></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const win = dom.window;
    const api = bootstrapSurvivalIGS({
        global: win,
        startupDelayMs: 0,
        autoAttachMagicWand: false,
    });
    try {
        assert.equal(api.runtimeMode, 'survival');
        assert.equal(api.getState().runtimeMode, 'survival');
        const gen = await api.generateImage('test');
        assert.deepEqual(gen, { ok: false, reason: 'feature-disabled' });
    } finally {
        const res = await api.shutdown();
        assert.equal(res.ok, true);
        dom.window.close();
    }
});

test('bundled igs-survival.bundle.js runs end-to-end in jsdom with exactly 6 settings tabs', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="extensionsMenu"></div><div id="extensions_settings2"></div></body></html>', {
        url: 'http://127.0.0.1:8000/',
    });
    const prevAuto = globalThis.IGS_AUTO_BOOTSTRAP;
    globalThis.IGS_AUTO_BOOTSTRAP = false;
    let api = null;
    try {
        const mod = await import(`${pathToFileURL(survivalBundlePath).href}?t=${Date.now()}`);
        const storage = dom.window.localStorage;
        const tracks = [
            { id: 'mine', name: '营地', url: 'https://example.org/music.ogg', keywords: ['营地'] },
            {
                id: 'maou-acoustic27', name: 'アコースティック27', url: 'https://example.org/bgm/maoudamashii-bgm_acoustic27.mp3',
                keywords: [], credit: '魔王魂', source: 'https://maou.audio/bgm_acoustic27/',
                packs: ['modern'], moods: ['daily'], scenes: ['school', 'street'],
            },
        ];
        const scenes = {
            双人卧室: {
                url: 'https://example.org/backgrounds/r-2228bfbe0d4a.webp', words: ['卧室', '主卧', '卧房', '寝室', '家中主卧'],
                times: { 白天: { url: 'https://example.org/backgrounds/r-4260310d62cb.webp', weathers: {} } },
            },
        };
        storage.setItem('igs-reader-settings-v9-default', JSON.stringify({ bgm: { enabled: true, tracks } }));
        storage.setItem('igs_bridge_config', JSON.stringify({
            sceneAssets: { characterVoices: { Iris: { pack: 'amitaro' } }, scenes },
        }));
        api = mod.bootstrapIGS({
            global: dom.window,
            startupDelayMs: 0,
            autoAttachMagicWand: false,
        });
        assert.equal(api.runtimeMode, 'survival');
        const initial = api.getUnifiedSettings();
        assert.equal(initial.bridge.sceneAssets.characterVoices.Iris.pack, 'amitaro');
        assert.deepEqual(initial.readerSettings.bgm.tracks, tracks);
        assert.deepEqual(initial.bridge.sceneAssets.scenes, scenes);
        const opened = api.openSettings({});
        assert.equal(opened.ok, true, 'openSettings should succeed');
        assert.ok(opened.snapshot && opened.snapshot.tabs, 'openSettings should return snapshot with tabs');
        assert.deepEqual(
            opened.snapshot.tabs.map((t) => t.id),
            ['style', 'stats', 'combat', 'camp', 'sprite', 'secondary-api'],
        );
        const navIds = Array.from(dom.window.document.querySelectorAll('.igs-settings-nav-item')).map((el) => el.getAttribute('data-cat'));
        assert.deepEqual(navIds, ['style', 'stats', 'combat', 'camp', 'sprite', 'secondary-api']);
        for (const tabId of ['style', 'stats', 'combat', 'camp', 'sprite', 'secondary-api']) {
            const pageRes = api.openSettings({ tab: tabId });
            assert.equal(pageRes.ok, true, `switching to tab ${tabId} should succeed`);
            assert.equal(pageRes.snapshot.category, tabId, `switching to tab ${tabId} should stay on ${tabId}`);
            assert.ok(pageRes.snapshot.html.includes('igs-settings-shell'));
        }
        const closeBtn = dom.window.document.querySelector('#igs-unified-settings [data-action="close"]');
        assert.ok(closeBtn, 'close button should exist');
        closeBtn.click();
        assert.equal(dom.window.document.getElementById('igs-unified-settings'), null, 'settings panel should close on click');
        const saved = JSON.parse(storage.getItem('igs_bridge_config'));
        const reader = JSON.parse(storage.getItem('igs-reader-settings-v9-default'));
        assert.deepEqual(reader.bgm.tracks, tracks, 'closing survival settings must preserve user and previously merged default tracks');
        assert.deepEqual(saved.sceneAssets.scenes, scenes, 'closing survival settings must preserve previously merged default backgrounds');
        assert.equal(saved.sceneAssets.characterVoices.Iris?.pack, 'amitaro', 'closing survival settings must preserve the full-version voice binding');

        const reopened = api.openSettings({ tab: 'combat' });
        assert.equal(reopened.ok, true);
        const settingsEl = dom.window.document.getElementById('igs-unified-settings');
        assert.ok(settingsEl, 'settings panel should be mounted');
        settingsEl.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        assert.equal(dom.window.document.getElementById('igs-unified-settings'), null, 'settings panel should close on Escape');
    } finally {
        if (api) {
            const shut = await api.shutdown();
            assert.equal(shut.ok, true);
            assert.equal(dom.window.document.getElementById('igs-unified-settings'), null);
            assert.equal(dom.window.document.getElementById('igs-overlay'), null);
        }
        if (prevAuto === undefined) delete globalThis.IGS_AUTO_BOOTSTRAP;
        else globalThis.IGS_AUTO_BOOTSTRAP = prevAuto;
        dom.window.close();
    }
});
