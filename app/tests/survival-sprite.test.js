import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { validateSpriteKit } from '../src/survival/sprite/kit-schema.js';
import { rollRecipe, validateRecipeConstraints } from '../src/survival/sprite/recipe.js';
import { composeSprite, resolveComposePlan } from '../src/survival/sprite/composer.js';
import { buildSpriteCacheKey, createSpriteCache } from '../src/survival/sprite/cache.js';
import { createSurvivalSpriteProvider } from '../src/survival/sprite/provider.js';
import { buildTuku1TransitionKit, buildWastelandV1Kit } from '../src/survival/sprite/kits.js';
import { createSpriteEditorPanel } from '../src/visual/survival/sprite-editor-panel.js';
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

test('recipe.js: multi-seed constraint satisfaction, keyword matching, and bounded retry exhaustion leaves layer blank with diagnostic', () => {
    const kit = buildWastelandV1Kit();

    // 1. 关键词匹配：外貌描述“医生 急救”应选中 medic + medkit_strap
    const kwRes = rollRecipe(kit, { seed: 's-kw', appearanceText: '短发战地医生，背着急救包' });
    assert.equal(kwRes.ok, true);
    assert.equal(kwRes.recipe.picks.base, 'medic');
    assert.equal(kwRes.recipe.picks.gear, 'medkit_strap');
    assert.equal(validateRecipeConstraints(kit, kwRes.recipe).ok, true);

    // 2. 多种子（50 个不同种子）下全部无 requires/excludes 冲突
    for (let i = 0; i < 50; i += 1) {
        const res = rollRecipe(kit, { seed: `seed-${i}` });
        assert.equal(res.ok, true);
        const checked = validateRecipeConstraints(kit, res.recipe);
        assert.equal(checked.ok, true, `seed-${i} produced conflict: ${JSON.stringify(checked.conflicts)}`);
        if (res.recipe.picks.base === 'medic') {
            assert.notEqual(res.recipe.picks.gear, 'goggles_brass', 'medic must exclude goggles_brass');
        } else {
            assert.notEqual(res.recipe.picks.gear, 'medkit_strap', 'non-medic must not pick medkit_strap');
        }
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

test('cache.js & provider.js: cache key invalidates on kitVersion bump, and priority enforces manual > composed > silhouette', async () => {
    const cache = createSpriteCache({ indexedDB: null });
    const recipe = { kitId: 'wasteland-v1', kitVersion: '1.0.0', picks: { base: 'medic' } };

    const k1 = buildSpriteCacheKey({ kitId: 'wasteland-v1', kitVersion: '1.0.0', recipe, mood: '平和' });
    const k2 = buildSpriteCacheKey({ kitId: 'wasteland-v1', kitVersion: '1.1.0', recipe, mood: '平和' });
    assert.notEqual(k1, k2, 'cache key must change when kitVersion increments');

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
