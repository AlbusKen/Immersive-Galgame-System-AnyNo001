import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { validateSpriteKit } from '../src/survival/sprite/kit-schema.js';
import { rollRecipe, validateRecipeConstraints } from '../src/survival/sprite/recipe.js';
import { composeSprite, resolveComposePlan } from '../src/survival/sprite/composer.js';
import { buildSpriteCacheKey, createSpriteCache } from '../src/survival/sprite/cache.js';
import { createSurvivalSpriteProvider } from '../src/survival/sprite/provider.js';
import { createSpriteKitRegistry, resolveKitAssetUrls } from '../src/survival/sprite/kit-loader.js';
import { buildTuku1TransitionKit, buildWastelandV1Kit, buildWastelandV2Kit } from '../src/survival/sprite/kits.js';
import { createSpriteEditorPanel } from '../src/visual/survival/sprite-editor-panel.js';
import { createProtagonistCreatorPanel } from '../src/visual/survival/protagonist-creator.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';

test('kit-schema: validates wasteland-v1 and tuku1-transition, rejects unknown fields and higher versions', () => {
    const wKit = buildWastelandV1Kit();
    assert.equal(wKit.kitId, 'wasteland-v1');
    assert.equal(wKit.mode, 'layered');

    const tKit = buildTuku1TransitionKit();
    assert.equal(tKit.kitId, 'tuku1-transition');
    assert.equal(tKit.mode, 'single-layer');

    const badVer = validateSpriteKit({ version: 2, kitId: 'future', kitVersion: '2.0', name: 'x', layers: [] });
    assert.equal(badVer.ok, false);
    assert.equal(badVer.reason, 'unsupported-version');

    const badField = validateSpriteKit({
        version: 1,
        kitId: 'bad',
        kitVersion: '1.0',
        name: 'Bad Kit',
        unknownProp: 123,
        layers: [{ id: 'base', parts: [{ id: 'p1', src: 'a.webp' }] }],
    });
    assert.equal(badField.ok, false);
    assert.ok(badField.errors.some((e) => e.code === 'unknown-field'));
});

test('recipe.js: multi-seed constraint satisfaction, keyword matching, age/height/build inference, and bounded retry exhaustion', () => {
    const kit = buildWastelandV1Kit();

    // 1. 关键词匹配：外貌描述“女医生 眼镜 急救”应选中 fem_young + medic + glasses
    const kwRes = rollRecipe(kit, { seed: 's-kw', appearanceText: '青年女医生，高马尾，戴着眼镜背急救包，高挑清瘦' });
    assert.equal(kwRes.ok, true);
    assert.equal(kwRes.recipe.picks.base, 'fem_young');
    assert.equal(kwRes.recipe.picks.outfit, 'medic');
    assert.equal(kwRes.recipe.picks.hair, 'ponytail');
    assert.equal(kwRes.recipe.picks.gear, 'glasses');
    assert.equal(kwRes.recipe.body.height, 'tall');
    assert.equal(kwRes.recipe.body.build, 'slim');
    assert.equal(validateRecipeConstraints(kit, kwRes.recipe).ok, true);

    // 1b. 年纪与壮硕体型匹配：老陶（52岁敦实大叔）应匹配 masc_older + stocky + 花白发色
    const olderRes = rollRecipe(kit, { seed: 's-laotao', appearanceText: '老陶，五十多岁敦实壮汉，短发，风镜，机修皮夹克' });
    assert.equal(olderRes.ok, true);
    assert.equal(olderRes.recipe.picks.base, 'masc_older');
    assert.equal(olderRes.recipe.picks.outfit, 'engineer');
    assert.equal(olderRes.recipe.body.build, 'stocky');
    assert.equal(olderRes.recipe.palette.hair, '#7f8389');

    // 1c. v3 多脸型与女性胸型/修身配套匹配：娇小平胸少女 / 丰满圆脸毛衣 / 成熟御姐短款夹克 / 魁梧方颌男
    const petiteRes = rollRecipe(kit, { seed: 's-petite', appearanceText: '十八岁娇小少女，鹅蛋脸，平胸，双麻花辫，身穿修身战术背心' });
    assert.equal(petiteRes.recipe.picks.base, 'fem_petite_flat');
    assert.equal(petiteRes.recipe.picks.hair, 'twin_braid');
    assert.equal(petiteRes.recipe.picks.outfit, 'tactical_vest');
    assert.equal(petiteRes.recipe.body.bust, 'flat');

    const curvyRes = rollRecipe(kit, { seed: 's-curvy', appearanceText: '圆润脸丰满女性，大波浪长发，高领毛衣' });
    assert.equal(curvyRes.recipe.picks.base, 'fem_curvy_round');
    assert.equal(curvyRes.recipe.picks.hair, 'long_wavy');
    assert.equal(curvyRes.recipe.picks.outfit, 'knit_sweater');
    assert.equal(curvyRes.recipe.body.bust, 'full');

    const matureRes = rollRecipe(kit, { seed: 's-mature', appearanceText: '冷艳长脸成熟御姐，短款夹克，高马尾' });
    assert.equal(matureRes.recipe.picks.base, 'fem_mature_full');
    assert.equal(matureRes.recipe.picks.outfit, 'fitted_jacket');
    assert.equal(matureRes.recipe.body.bust, 'full');

    const broadRes = rollRecipe(kit, { seed: 's-broad', appearanceText: '退伍老兵，宽肩方颌魁梧肌肉硬汉' });
    assert.equal(broadRes.recipe.picks.base, 'masc_broad');
    assert.equal(broadRes.recipe.body.build, 'stocky');

    // 2. 多种子（50 个不同种子）下全部无 requires/excludes 冲突
    for (let i = 0; i < 50; i += 1) {
        const res = rollRecipe(kit, { seed: `seed-${i}` });
        assert.equal(res.ok, true);
        const checked = validateRecipeConstraints(kit, res.recipe);
        assert.equal(checked.ok, true, `seed-${i} produced conflict: ${JSON.stringify(checked.conflicts)}`);
    }

    // 3. 构造不可能满足的约束图层 -> 抽满 maxRetries 上限后留空并记诊断，不死循环
    const impossibleKit = validateSpriteKit({
        version: 1,
        kitId: 'impossible',
        kitVersion: '1.0',
        name: 'Impossible',
        layers: [
            { id: 'base', required: true, parts: [{ id: 'a', src: 'a.webp' }] },
            { id: 'hat', required: false, parts: [{ id: 'h1', src: 'h1.webp', excludes: ['base:a'] }] },
        ],
    }).value;
    const exhausted = rollRecipe(impossibleKit, { seed: 'any', maxRetries: 5 });
    assert.equal(exhausted.ok, true);
    assert.equal(exhausted.recipe.picks.base, 'a');
    assert.equal(exhausted.recipe.picks.hat, undefined);
    assert.ok(exhausted.diagnostics.some((d) => d.code === 'layer-roll-exhausted' && d.layerId === 'hat' && d.attempts === 5));
});

test('composer.js: skips missing optional parts, falls back to silhouette on missing required layer, and supports mood/wound/tint', async () => {
    const kit = validateSpriteKit({
        version: 1,
        kitId: 'compose-test',
        kitVersion: '1.0',
        name: 'Compose Test',
        silhouetteUrl: 'silhouette.webp',
        woundOverlays: { minor: 'wound-minor.webp' },
        palettes: { hair: ['#aa4422'] },
        layers: [
            { id: 'body', zIndex: 1, required: true, parts: [{ id: 'b1', src: 'body.webp', moodVariants: { 愤怒: 'body-angry.webp' } }] },
            { id: 'acc', zIndex: 2, required: false, tintable: true, paletteKey: 'hair', parts: [{ id: 'a1', src: 'acc.webp' }, { id: 'broken', src: 'missing.webp' }] },
        ],
    }).value;

    const draws = [];
    const makeFakeCanvas = (w, h) => ({
        width: w,
        height: h,
        getContext() {
            return {
                globalCompositeOperation: 'source-over',
                globalAlpha: 1,
                fillStyle: '',
                clearRect() {},
                fillRect() {},
                drawImage(img) { if (img && img.src) draws.push(img.src); },
            };
        },
        toDataURL() { return `data:image/webp;base64,FAKE_${draws.join('_')}`; },
    });

    const loadImage = async (src) => {
        if (src === 'missing.webp') throw new Error('404');
        return { src };
    };

    // 1. 缺可选部件 -> 跳过该层，继续合成必需层 + mood 替换 + 伤势 overlay
    const res1 = await composeSprite(kit, { kitId: 'compose-test', picks: { body: 'b1', acc: 'broken' } }, {
        mood: '愤怒',
        wounds: ['minor'],
        loadImage,
        createCanvas: makeFakeCanvas,
    });
    assert.equal(res1.fallback, false);
    assert.deepEqual(draws, ['body-angry.webp', 'wound-minor.webp']);
    assert.ok(res1.diagnostics.some((d) => d.code === 'layer-image-load-failed' && d.layerId === 'acc'));

    // 2. 缺必需层 -> 回退剪影
    const planMissingReq = resolveComposePlan(kit, { kitId: 'compose-test', picks: { acc: 'a1' } });
    assert.equal(planMissingReq.fallbackToSilhouette, true);
    assert.equal(planMissingReq.silhouetteUrl, 'silhouette.webp');
});

test('立绘预热：未合成时只给剪影，同配方重绘复用成图，持久缓存回读也通知一次', async () => {
    const kit = buildWastelandV2Kit();
    const cache = createSpriteCache({ indexedDB: null });
    const recipe = { kitId: kit.kitId, picks: { base: 'masc_young', outfit: 'engineer', hair: 'messy' } };
    const url = 'data:image/webp;base64,Y29tcG9zZWQ=';
    let compositions = 0;
    const composer = async () => { compositions++; return { url, source: 'composed' }; };
    for (const cold of [true, false]) {
        const updates = [];
        const provider = createSurvivalSpriteProvider({
            kits: { [kit.kitId]: kit }, cache, composer,
            onComposed: () => updates.push(provider.resolveSync('林野', '平和', { recipe })),
        });
        const preview = provider.resolveSync('林野', '平和', { recipe });
        assert.equal(preview.source, 'silhouette');
        assert.equal(preview.url, kit.silhouetteUrl);
        provider.resolveSync('林野', '平和', { recipe });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(updates.length, 1, cold ? '首次合成' : '持久缓存命中');
        assert.equal(updates[0].url, url);
        assert.equal(compositions, 1);
        if (!cold) {
            assert.equal(provider.resolveSync('林野', '高兴', { recipe }).url, url);
            await new Promise(resolve => setImmediate(resolve));
        }
    }
});

test('立绘预热异常上报原始失败原因', async t => {
    const warn = t.mock.method(console, 'warn', () => {});
    const error = new Error('canvas-export-failed');
    const provider = createSurvivalSpriteProvider({ kits: { v2: buildWastelandV2Kit() }, composer: async () => { throw error; } });
    assert.equal(provider.resolveSync('林野').source, 'silhouette');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(warn.mock.calls[0].arguments.at(-1), error);
});

test('cache.js & provider.js: cache key invalidates on kitVersion bump, and priority enforces manual > composed > silhouette', async () => {
    const cache = createSpriteCache({ indexedDB: null });
    const recipe = { kitId: 'wasteland-v1', kitVersion: '1.0.0', picks: { base: 'medic' } };

    const k1 = buildSpriteCacheKey({ kitId: 'wasteland-v1', kitVersion: '1.0.0', recipe, mood: '平和' });
    const k2 = buildSpriteCacheKey({ kitId: 'wasteland-v1', kitVersion: '1.1.0', recipe, mood: '平和' });
    assert.notEqual(k1, k2, 'cache key must change when kitVersion increments');

    const kbFlat = buildSpriteCacheKey({ kitId: 'wasteland-v1', kitVersion: '4.0.0', recipe: { ...recipe, body: { height: 'average', build: 'slim', bust: 'flat' } }, mood: '平和' });
    const kbFull = buildSpriteCacheKey({ kitId: 'wasteland-v1', kitVersion: '4.0.0', recipe: { ...recipe, body: { height: 'average', build: 'slim', bust: 'full' } }, mood: '平和' });
    assert.notEqual(kbFlat, kbFull, 'cache key must change when female bust tier changes');

    await cache.set(k1, { url: 'cached-v1.webp', kitId: 'wasteland-v1', kitVersion: '1.0.0' });
    assert.equal((await cache.get(k1))?.url, 'cached-v1.webp');
    assert.equal(await cache.get(k2), null);

    await cache.pruneKitVersions('wasteland-v1', '1.1.0');
    assert.equal(await cache.get(k1), null, 'old kit version cache must be pruned');

    // 优先级链：手动 > 拼装 > 剪影
    const kits = new Map([
        ['wasteland-v1', buildWastelandV1Kit('1.0.0')],
        ['tuku1-transition', buildTuku1TransitionKit()],
    ]);
    let manualHit = { url: 'manual-override.png' };
    const provider = createSurvivalSpriteProvider({
        kits,
        cache,
        resolveManualSprite: () => manualHit,
    });

    const pManual = await provider.resolveAsync('林晚', '平和');
    assert.equal(pManual.source, 'manual');
    assert.equal(pManual.url, 'manual-override.png');

    manualHit = null;
    const pComposed = await provider.resolveAsync('林晚', '平和', { appearanceText: '战地医护' });
    assert.ok(pComposed.url && pComposed.source !== 'silhouette');

    const pSilhouette = await provider.resolveAsync('无名者', '平和', {
        kitId: 'wasteland-v1',
        recipe: { kitId: 'wasteland-v1', picks: {} }, // 缺失必需层 base
    });
    assert.equal(pSilhouette.source, 'silhouette');
    assert.ok(pSilhouette.url.includes('portrait-silhouette.webp'));

    // 显式传入 ctx.recipe（如立绘编辑器修改已有幸存者）必须优先于旧 surv.recipe，不可被存档冻结
    const editProvider = createSurvivalSpriteProvider({
        kits,
        cache: createSpriteCache({ indexedDB: null }),
        getSurvivorByRef: () => ({
            id: 'lead',
            name: '林野',
            recipe: { kitId: 'wasteland-v1', kitVersion: '3.0.0', picks: { base: 'fem_young', outfit: 'medic', hair: 'ponytail' } },
        }),
    });
    const edited = await editProvider.resolveAsync('林野', '平和', {
        kitId: 'wasteland-v1',
        recipe: { kitId: 'wasteland-v1', kitVersion: '3.0.0', picks: { base: 'fem_curvy_round', outfit: 'knit_sweater', hair: 'long_wavy' }, body: { height: 'average', build: 'average', bust: 'full' } },
        ignoreManual: true,
    });
    assert.equal(edited.recipe.picks.base, 'fem_curvy_round');
    assert.equal(edited.recipe.picks.outfit, 'knit_sweater');
    assert.equal(edited.recipe.body.bust, 'full');
});

test('sprite-editor-panel: edits layers/colors and writes recipe-edit op to draftsStore', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const draftsStore = createDraftsStore({ indexedDB: null });
    const scope = { sessionId: 's-se', branchId: 'main', headTurnId: 't-1' };
    const provider = createSurvivalSpriteProvider({
        kits: new Map([['wasteland-v1', buildWastelandV1Kit()]]),
        cache: createSpriteCache({ indexedDB: null }),
    });
    const editor = createSpriteEditorPanel({
        global: dom.window,
        spriteProvider: provider,
        draftsStore,
        getScope: async () => scope,
    });

    try {
        const opened = await editor.open({ survivorId: 's_lin', survivorName: '林晚', kitId: 'wasteland-v1' });
        assert.equal(opened.ok, true);
        const saveBtn = dom.window.document.querySelector('[data-se-action="save"]');
        assert.ok(saveBtn);
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        const loaded = await draftsStore.load(scope);
        assert.equal(loaded.ok, true);
        assert.equal(loaded.draft.items.length, 1);
        assert.equal(loaded.draft.items[0].op.op, 'recipe-edit');
        assert.equal(loaded.draft.items[0].op.survivorId, 's_lin');
    } finally {
        editor.destroy();
        dom.window.close();
    }
});

test('kit-loader & linkedPart: loads external NAI/GPT manifest URL, resolves relative assets, expands hair_back linkedPart, and persists active kit', async () => {
    const cache = createSpriteCache({ indexedDB: null });
    const provider = createSurvivalSpriteProvider({
        kits: new Map([
            ['wasteland-v1', buildWastelandV1Kit()],
            ['tuku1-transition', buildTuku1TransitionKit()],
        ]),
        cache,
    });
    const memStore = new Map();
    const fakeStorage = {
        getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
        setItem: (k, v) => { memStore.set(k, String(v)); },
    };

    const rawExternalManifest = {
        version: 1,
        kitId: 'nai-anime-hq',
        kitVersion: '1.0.0',
        name: 'NAI 精致二次元测试包',
        width: 768,
        height: 960,
        silhouetteUrl: './silhouette.webp',
        style: {
            artStyle: 'nai-cel',
            generator: 'NovelAI v4.5',
            tintMode: 'ink-preserving',
            inkLumThreshold: 0.12,
            hairSourceMidtone: 0.56,
            shadowColor: [30, 22, 34],
            shadowOpacity: 0.28,
            shadowBlur: 3.0,
        },
        palettes: { hair: ['#231f20', '#a9b0ba'] },
        layers: [
            {
                id: 'hair_back',
                label: '后发',
                zIndex: 5,
                required: false,
                tintable: true,
                paletteKey: 'hair',
                hiddenInUi: true,
                parts: [{ id: 'wavy_back', label: '波浪后发', src: './hair_back/wavy_back.webp' }],
            },
            {
                id: 'base',
                label: '素体',
                zIndex: 10,
                required: true,
                parts: [{
                    id: 'fem_v',
                    label: '少女素体',
                    src: './bases/fem_v.webp',
                    meta: {
                        gender: 'fem',
                        defaultBust: 'full',
                        anchors: { crownY: 138, foreheadW: 216, earW: 225, eyeY: 306, neckW: 96, shoulderY: 507, shoulderW: 450 },
                        recommended: { hair: ['wavy_front'] },
                    },
                }],
            },
            {
                id: 'hair',
                label: '前发',
                zIndex: 30,
                required: true,
                tintable: true,
                paletteKey: 'hair',
                parts: [{
                    id: 'wavy_front',
                    label: '波浪前发',
                    src: './hair/wavy_front.webp',
                    meta: { linkedPart: { hair_back: 'wavy_back' } },
                }],
            },
        ],
    };

    const fakeFetch = async (url) => ({
        ok: true,
        status: 200,
        async json() { return rawExternalManifest; },
        url,
    });

    const registry = createSpriteKitRegistry({
        spriteProvider: provider,
        cache,
        storage: fakeStorage,
        fetchImpl: fakeFetch,
    });

    const loaded = await registry.loadFromUrl('http://127.0.0.1:18099/kits/nai-anime-hq/sprite-kit.json', {
        setActive: true,
        persist: true,
    });
    assert.equal(loaded.ok, true);
    assert.equal(loaded.kit.kitId, 'nai-anime-hq');
    assert.equal(registry.getActiveKitId(), 'nai-anime-hq');
    assert.equal(
        loaded.kit.layers.find((l) => l.id === 'base').parts[0].src,
        'http://127.0.0.1:18099/kits/nai-anime-hq/bases/fem_v.webp',
    );

    // linkedPart 自动展开：只选 hair:wavy_front，合成计划自动在 zIndex=5 插入 hair_back:wavy_back 并共享发色！
    const rolled = rollRecipe(loaded.kit, { seed: 'nai-seed-1' });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.recipe.picks.hair_back, undefined, 'hiddenInUi layer should not be rolled independently');
    assert.equal(rolled.recipe.body.bust, 'full');

    const plan = resolveComposePlan(loaded.kit, {
        kitId: 'nai-anime-hq',
        picks: { base: 'fem_v', hair: 'wavy_front' },
        palette: { hair: '#a9b0ba' },
    });
    assert.equal(plan.fallbackToSilhouette, false);
    assert.deepEqual(plan.steps.map((s) => s.layerId), ['hair_back', 'base', 'hair']);
    assert.equal(plan.steps[0].partId, 'wavy_back');
    assert.equal(plan.steps[0].tint, '#a9b0ba');

    // 刷新重启后 hydratePersisted 自动恢复外部套件与激活画风
    const provider2 = createSurvivalSpriteProvider({
        kits: new Map([['wasteland-v1', buildWastelandV1Kit()]]),
        cache: createSpriteCache({ indexedDB: null }),
    });
    const registry2 = createSpriteKitRegistry({
        spriteProvider: provider2,
        storage: fakeStorage,
        fetchImpl: fakeFetch,
    });
    const hydrated = await registry2.hydratePersisted();
    assert.equal(hydrated.ok, true);
    assert.equal(hydrated.activeKitId, 'nai-anime-hq');
    assert.equal(registry2.list().some((k) => k.kitId === 'nai-anime-hq' && k.active && !k.isBuiltin), true);

    // resolveKitAssetUrls 保持 data:/https:// 绝对路径不变
    const absCheck = resolveKitAssetUrls({ silhouetteUrl: 'data:image/webp;base64,AAA', layers: [] }, 'http://example.com/a/sprite-kit.json');
    assert.equal(absCheck.silhouetteUrl, 'data:image/webp;base64,AAA');
});

test('composer.js: wearing any crown hat suppresses hair_back and clips hair to front bangs region only', async () => {
    const kit = validateSpriteKit({
        version: 1,
        kitId: 'hat-clip-test',
        kitVersion: '1.0.0',
        name: 'Hat Clip Test',
        width: 768,
        height: 960,
        silhouetteUrl: 'sil.webp',
        layers: [
            { id: 'hair_back', zIndex: 5, required: false, hiddenInUi: true, parts: [{ id: 'wavy_back', src: 'wavy_back.webp' }] },
            {
                id: 'base',
                zIndex: 10,
                required: true,
                parts: [{
                    id: 'fem_young',
                    src: 'base.webp',
                    meta: { gender: 'fem', anchors: { crownY: 128, foreheadW: 216, earW: 225, eyeY: 315, neckW: 96, shoulderY: 507, shoulderW: 423 } },
                }],
            },
            {
                id: 'hair',
                zIndex: 30,
                required: true,
                parts: [{ id: 'long_wavy', src: 'hair.webp', meta: { linkedPart: { hair_back: 'wavy_back' } } }],
            },
            {
                id: 'gear',
                zIndex: 40,
                required: false,
                parts: [
                    { id: 'beanie', src: 'beanie.webp', meta: { gearAnchor: 'crown' } },
                    { id: 'glasses', src: 'glasses.webp', meta: { gearAnchor: 'eyes' } },
                ],
            },
        ],
    }).value;

    // 1. 戴非帽子配饰（glasses）时保留 hair_back 且不裁切头发
    const planGlasses = resolveComposePlan(kit, {
        kitId: 'hat-clip-test',
        picks: { base: 'fem_young', hair: 'long_wavy', gear: 'glasses' },
    });
    assert.deepEqual(planGlasses.steps.map((s) => s.layerId), ['hair_back', 'base', 'hair', 'gear']);

    // 2. 戴任意帽子（gearAnchor === 'crown'）时抑制 hair_back（即使显式传入 picks.hair_back 也被隐藏）
    const planHat = resolveComposePlan(kit, {
        kitId: 'hat-clip-test',
        picks: { base: 'fem_young', hair: 'long_wavy', hair_back: 'wavy_back', gear: 'beanie' },
    });
    assert.deepEqual(planHat.steps.map((s) => s.layerId), ['base', 'hair', 'gear']);

    // 3. 合成阶段对 hair 层触发 destination-in 前端刘海蒙版裁切，且绝不绘制 hair_back
    const ops = [];
    const makeTrackCanvas = (w, h) => {
        const id = ops.length;
        const c = {
            id,
            width: w,
            height: h,
            getContext() {
                const ctx = {
                    _comp: 'source-over',
                    get globalCompositeOperation() { return this._comp; },
                    set globalCompositeOperation(v) {
                        this._comp = v;
                        ops.push({ type: 'comp', value: v });
                    },
                    globalAlpha: 1,
                    fillStyle: '',
                    filter: 'none',
                    save() {},
                    restore() {},
                    clearRect() {},
                    fillRect() {},
                    beginPath() { ops.push({ type: 'path-start' }); },
                    moveTo() {},
                    quadraticCurveTo() {},
                    lineTo() {},
                    closePath() {},
                    fill() { ops.push({ type: 'path-fill' }); },
                    drawImage(img) { if (img && img.src) ops.push({ type: 'draw', src: img.src }); },
                };
                return ctx;
            },
            toDataURL() { return 'data:image/webp;base64,HATCLIP'; },
        };
        return c;
    };

    const loadImage = async (src) => ({ src });

    const resHat = await composeSprite(kit, {
        kitId: 'hat-clip-test',
        picks: { base: 'fem_young', hair: 'long_wavy', gear: 'beanie' },
    }, { loadImage, createCanvas: makeTrackCanvas });
    assert.equal(resHat.fallback, false);
    assert.deepEqual(resHat.drawnLayers, ['base', 'hair', 'gear']);
    assert.equal(ops.some((o) => o.type === 'draw' && o.src === 'wavy_back.webp'), false);
    assert.equal(ops.some((o) => o.type === 'path-fill'), true, 'hat-clip bangs mask path should be rendered');
    assert.equal(ops.some((o) => o.type === 'comp' && o.value === 'destination-in'), true, 'hair layer should be clipped with destination-in');

    // 对照：换回 glasses 时不触发帽子刘海路径裁切
    ops.length = 0;
    const resGlasses = await composeSprite(kit, {
        kitId: 'hat-clip-test',
        picks: { base: 'fem_young', hair: 'long_wavy', gear: 'glasses' },
    }, { loadImage, createCanvas: makeTrackCanvas });
    assert.deepEqual(resGlasses.drawnLayers, ['hair_back', 'base', 'hair', 'gear']);
    assert.equal(ops.some((o) => o.type === 'path-fill'), false, 'non-hat gear should not clip hair');
});

test('P12 & P13 (R1/R2/H1/H2): hair_back follows hair tint and failed hat image restores full hair', async () => {
    const kit = validateSpriteKit({
        version: 1,
        kitId: 'p12-p13-test',
        kitVersion: '1.0.0',
        name: 'P12/P13 Test',
        width: 768,
        height: 960,
        silhouetteUrl: 'sil.webp',
        palettes: { hair: ['#231f20', '#4a3528', '#8c694a', '#d8c39e', '#8f3a36'] },
        layers: [
            {
                id: 'hair_back',
                zIndex: 5,
                required: false,
                tintable: true,
                paletteKey: 'hair',
                hiddenInUi: true,
                parts: [{ id: 'long_wavy_back', src: 'long_wavy_back.webp' }],
            },
            {
                id: 'base',
                zIndex: 10,
                required: true,
                parts: [{ id: 'fem_young', src: 'fem_young.webp' }],
            },
            {
                id: 'hair',
                zIndex: 30,
                required: true,
                tintable: true,
                paletteKey: 'hair',
                parts: [{ id: 'long_wavy', src: 'long_wavy.webp', meta: { linkedPart: { hair_back: 'long_wavy_back' } } }],
            },
            {
                id: 'gear',
                zIndex: 40,
                required: false,
                parts: [{ id: 'beanie', src: 'beanie.webp', meta: { gearAnchor: 'crown' } }],
            },
        ],
    }).value;

    // R1: 后发颜色跟随前发（rollRecipe 不单独给 hiddenInUi 层抽色）
    for (let index = 0; index < 50; index += 1) {
        const seed = `s${index}`;
        const { recipe } = rollRecipe(kit, { seed, overrides: { hair: 'long_wavy', gear: '' } });
        assert.equal(recipe.palette?.hair_back, undefined, seed);
        const { steps } = resolveComposePlan(kit, recipe);
        const back = steps.find((step) => step.layerId === 'hair_back');
        const front = steps.find((step) => step.layerId === 'hair');
        assert.ok(back, seed);
        assert.equal(back.tint, front.tint, seed);
    }

    // R2: 显式指定后发颜色仍然有效
    const explicit = rollRecipe(kit, {
        seed: 'x',
        overrides: { hair: 'long_wavy', gear: '' },
        paletteOverrides: { hair_back: '#123456' },
    });
    assert.equal(explicit.recipe.palette.hair_back, '#123456');

    const hatRecipe = {
        kitId: 'p12-p13-test',
        kitVersion: '1.0.0',
        seed: 'h',
        picks: { base: 'fem_young', hair: 'long_wavy', gear: 'beanie' },
    };

    // H1: 帽子图加载失败时恢复完整发型（含 hair_back，去掉失败的 gear 并记诊断）
    const resFail = await composeSprite(kit, hatRecipe, {
        loadImage: async (src) => {
            if (src.includes('beanie')) throw new Error('fail');
            return { src };
        },
        createCanvas: () => null,
    });
    assert.ok(resFail.drawnLayers.includes('hair_back'), 'H1: hair_back should be restored when hat fails to load');
    assert.equal(resFail.drawnLayers.includes('gear'), false, 'H1: failed hat gear should not be in drawnLayers');
    assert.ok(resFail.diagnostics.some((item) => item.code === 'layer-image-load-failed' && item.layerId === 'gear'));

    // H2: 帽子图正常时保持戴帽并隐藏 hair_back
    const resOk = await composeSprite(kit, hatRecipe, {
        loadImage: async (src) => ({ src }),
        createCanvas: () => null,
    });
    assert.ok(resOk.drawnLayers.includes('gear'), 'H2: hat gear should remain drawn');
    assert.equal(resOk.drawnLayers.includes('hair_back'), false, 'H2: hair_back should stay suppressed');
});

test('wasteland-v2 child-outfit exclusion (K0-K5 + protagonist-creator + sprite-editor)', async () => {
    const EXPOSED = ['medic', 'tactical_vest'];
    const v2 = buildWastelandV2Kit();
    assert.equal(v2.kitId, 'wasteland-v2');

    // K0: 数据标记
    const outfits = v2.layers.find((l) => l.id === 'outfit').parts;
    const bases = v2.layers.find((l) => l.id === 'base').parts;
    assert.deepEqual(outfits.filter((p) => p.tags.includes('exposure')).map((p) => p.id).sort(), EXPOSED);
    assert.deepEqual(bases.filter((p) => p.tags.includes('child')).map((p) => p.id), ['fem_petite_flat']);

    // K1: 随机抽取（200 种子）
    for (let i = 0; i < 200; i += 1) {
        const { recipe } = rollRecipe(v2, { seed: `c${i}`, overrides: { base: 'fem_petite_flat' } });
        assert.equal(EXPOSED.includes(recipe.picks.outfit), false, `seed=c${i}`);
    }

    // K2: 显式指定被拦截并重抽
    for (const id of EXPOSED) {
        const { recipe, diagnostics } = rollRecipe(v2, { seed: 'k', overrides: { base: 'fem_petite_flat', outfit: id } });
        assert.notEqual(recipe.picks.outfit, id);
        assert.ok(diagnostics.some((d) => d.code === 'override-constraint-conflict' && d.layerId === 'outfit'));
    }

    // K3: 关键词匹配也被约束拦截
    const kw = rollRecipe(v2, { seed: 'k3', appearanceText: '小女孩，穿着白大褂', overrides: { base: 'fem_petite_flat' } });
    assert.notEqual(kw.recipe.picks.outfit, 'medic');

    // K4 & K5: 配方校验 + 成年素体不受限
    for (const id of EXPOSED) {
        assert.equal(validateRecipeConstraints(v2, { picks: { base: 'fem_petite_flat', outfit: id } }).ok, false);
    }
    assert.equal(validateRecipeConstraints(v2, { picks: { base: 'fem_petite_flat', outfit: 'scout' } }).ok, true);
    assert.equal(rollRecipe(v2, { seed: 'k5', overrides: { base: 'fem_young', outfit: 'medic' } }).recipe.picks.outfit, 'medic');
    assert.equal(validateRecipeConstraints(v2, { picks: { base: 'fem_young', outfit: 'tactical_vest' } }).ok, true);

    // 路径 3 & 4：捏脸面板与立绘编辑器均禁用冲突服装，切至儿童素体时自动替换冲突服装
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8000/' });
    const provider = createSurvivalSpriteProvider({
        kits: new Map([['wasteland-v2', v2]]),
        defaultKitId: 'wasteland-v2',
        cache: createSpriteCache({ indexedDB: null }),
    });
    const creator = createProtagonistCreatorPanel({ global: dom.window, spriteProvider: provider });
    const editor = createSpriteEditorPanel({ global: dom.window, spriteProvider: provider });
    try {
        await creator.open({});
        const root = dom.window.document.getElementById('igs-survival-protagonist-creator');
        // 先选成年女 + medic，再切到儿童素体 fem_petite_flat -> 自动替掉 medic 且禁用 medic/tactical_vest 按钮
        root.querySelector('[data-pc-action="pick-part"][data-layer="base"][data-part="fem_young"]').click();
        await new Promise((r) => setTimeout(r, 15));
        root.querySelector('[data-pc-action="pick-part"][data-layer="outfit"][data-part="medic"]').click();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(creator.getState().form.recipe.picks.outfit, 'medic');

        root.querySelector('[data-pc-action="pick-part"][data-layer="base"][data-part="fem_petite_flat"]').click();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(EXPOSED.includes(creator.getState().form.recipe.picks.outfit), false, 'creator must auto-replace excluded outfit on child base');
        assert.equal(root.querySelector('[data-pc-action="pick-part"][data-layer="outfit"][data-part="medic"]').disabled, true);
        assert.equal(root.querySelector('[data-pc-action="pick-part"][data-layer="outfit"][data-part="tactical_vest"]').disabled, true);

        await editor.open({ survivorId: 's_child', survivorName: '小女孩', kitId: 'wasteland-v2', recipe: { kitId: 'wasteland-v2', picks: { base: 'fem_young', outfit: 'tactical_vest', hair: 'bob' } } });
        const edRoot = dom.window.document.getElementById('igs-survival-sprite-editor');
        const baseSel = edRoot.querySelector('[data-se-layer-select="base"]');
        baseSel.value = 'fem_petite_flat';
        baseSel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(EXPOSED.includes(editor.getRecipe().picks.outfit), false, 'editor must auto-replace excluded outfit on child base');
        assert.equal(edRoot.querySelector('[data-se-layer-select="outfit"] option[value="medic"]').disabled, true);
        assert.equal(edRoot.querySelector('[data-se-layer-select="outfit"] option[value="tactical_vest"]').disabled, true);
    } finally {
        creator.destroy();
        editor.destroy();
        dom.window.close();
    }
});

test('wasteland-v2 shoulder-clip & collar-alignment regression: clips broad male shoulders strictly below ears and above shoulder flare', async () => {
    const v2 = buildWastelandV2Kit();
    assert.equal(v2.kitVersion, '1.1.1');
    const outfitLayer = v2.layers.find((l) => l.id === 'outfit');
    const scout = outfitLayer?.parts?.find((p) => p.id === 'scout');
    assert.equal(scout?.meta?.clipMode, 'rolled_sleeves');
    assert.equal(scout?.meta?.offsetY, -10);

    const clearRectCalls = [];
    const makeTrackCanvas = (w, h) => ({
        width: w,
        height: h,
        getContext() {
            return {
                clearRect(x, y, cw, ch) {
                    clearRectCalls.push({ w, h, x, y, cw, ch });
                },
                drawImage() {},
                save() {},
                restore() {},
                translate() {},
                scale() {},
                beginPath() {},
                moveTo() {},
                lineTo() {},
                closePath() {},
                clip() {},
            };
        },
        toDataURL: () => 'data:image/webp;base64,ok',
    });

    const recipe = {
        kitId: 'wasteland-v2',
        kitVersion: v2.kitVersion,
        seed: 'shoulder-clip-check',
        picks: { base: 'masc_elder_sage', outfit: 'engineer', hair: 'older_short' },
        palette: { hair: '#b8bdc2' },
    };
    const res = await composeSprite(v2, recipe, {
        loadImage: async () => ({ width: 768, height: 960 }),
        createCanvas: makeTrackCanvas,
    });
    assert.equal(res.ok, true);
    // On masc_elder_sage (eyeY=303, earBotY=373, shoulder flare=447, shoulderY=541 on 768x960):
    // shoulder clearRect must start strictly below ears (>380) and strictly above shoulder flare (<=445)
    const shoulderCuts = clearRectCalls.filter((c) => c.x === 0 && c.y > 380 && c.y <= 445 && c.cw > 100 && c.ch > 200);
    assert.ok(shoulderCuts.length >= 1, `expected shoulder cutY in (380, 445] for masc_elder_sage, got calls: ${JSON.stringify(clearRectCalls)}`);
});
