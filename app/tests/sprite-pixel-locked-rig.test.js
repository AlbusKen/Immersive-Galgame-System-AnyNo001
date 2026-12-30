import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bootstrapIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig } from '../src/survival/config/schema.js';
import { buildWastelandV2Kit, buildWastelandV3Kit } from '../src/survival/sprite/kits.js';
import { ACTIVE_KIT_STORAGE_KEY, createSpriteKitRegistry } from '../src/survival/sprite/kit-loader.js';
import { createSurvivalSpriteProvider } from '../src/survival/sprite/provider.js';
import { WASTELAND_V3_MANIFEST } from '../src/survival/sprite/wasteland-v3-manifest.js';
import { deriveCompanionRecipeFromText } from '../src/survival/survivor-engine.js';
import { buildWastelandRaiderRecipe } from '../src/visual/survival/survival-combat-host.js';
import { validateSpriteKit } from '../src/survival/sprite/kit-schema.js';
import { buildSpriteCacheKey } from '../src/survival/sprite/cache.js';
import { composeSprite, resolveComposePlan } from '../src/survival/sprite/composer.js';
import {
    DEFAULT_SKIN_PALETTE,
    checkPartConstraints, describeSpriteRecipe, filterPartsForRig, isPartCompatibleWithRig,
    resolvePartRig, rollRecipe, sanitizeRecipeGender, validateRecipeConstraints,
} from '../src/survival/sprite/recipe.js';
import { createProtagonistCreatorPanel } from '../src/visual/survival/protagonist-creator.js';
import { createSpriteEditorPanel } from '../src/visual/survival/sprite-editor-panel.js';

test('旧卡与本地选择只迁移内置 v1/v2，保留外部套件', async t => {
    const { window } = new JSDOM('<!doctype html><body></body>', { url: 'https://test.invalid' });
    t.after(() => window.close());
    const storage = window.localStorage;
    const config = buildSampleSurvivalConfig();
    config.spriteKit.id = 'wasteland-v2';
    storage.setItem(ACTIVE_KIT_STORAGE_KEY, JSON.stringify('wasteland-v2'));
    const api = bootstrapIGS({ global: window, survivalConfig: config, autoEnterSurvivalUi: false, autoAttachMagicWand: false });
    t.after(() => api.shutdown());
    assert.equal(api.loadSurvivalConfig().config.spriteKit.id, 'wasteland-v2');
    assert.equal(api.spriteProvider.getDefaultKitId(), 'wasteland-v3');
    assert.equal(JSON.parse(storage.getItem(ACTIVE_KIT_STORAGE_KEY)), 'wasteland-v3');

    const provider = api.spriteProvider;
    const registry = createSpriteKitRegistry({ spriteProvider: provider, storage });
    provider.registerKit({ ...buildWastelandV2Kit(), kitId: 'external' });
    for (const id of ['wasteland-v2', 'wasteland-v1', 'external']) {
        storage.setItem(ACTIVE_KIT_STORAGE_KEY, id === 'wasteland-v1' ? id : JSON.stringify(id));
        const expected = id === 'external' ? id : 'wasteland-v3';
        assert.equal((await registry.hydratePersisted()).activeKitId, expected);
        assert.equal(JSON.parse(storage.getItem(ACTIVE_KIT_STORAGE_KEY)), expected);
    }
    storage.setItem(ACTIVE_KIT_STORAGE_KEY, JSON.stringify('wasteland-v2'));
    assert.equal((await registry.hydratePersisted()).activeKitId, 'wasteland-v2');
});

test('旧档中老年女自动换同骨架服装和头发，移除眼镜；显式 v2 与同步缓存独立', async () => {
    const v3 = buildWastelandV3Kit(), v2 = buildWastelandV2Kit();
    const provider = createSurvivalSpriteProvider({
        kits: new Map([[v3.kitId, v3], [v2.kitId, v2]]), defaultKitId: v3.kitId,
        composer: async (kit, recipe) => ({ url: JSON.stringify([kit.kitId, recipe]) }),
    });
    const picks = { base: 'fem_older', outfit: 'medic', hair: 'bob', gear: 'glasses' };
    const survivor = { recipe: { kitId: v2.kitId, gender: 'fem', picks: { ...picks } } };
    async function resolve(ctx, expected) {
        const result = await provider.resolveAsync('林医生', '平和', ctx);
        assert.equal(result.recipe.kitId, expected);
        const sync = provider.resolveSync('林医生', '平和', ctx);
        assert.equal(sync.source, 'composed-cache');
        assert.deepEqual(JSON.parse(sync.url), [expected, result.recipe]);
        return result.recipe;
    }
    for (const ctx of [{ survivor, kitId: v2.kitId }, { recipe: survivor.recipe }]) {
        const explicit = await resolve(ctx, v2.kitId);
        assert.equal(explicit.picks.gear, 'glasses');
    }
    for (const kitId of [v2.kitId, 'wasteland-v1']) {
        const saved = { ...survivor.recipe, kitId };
        const healed = await resolve({ survivor: { recipe: saved } }, v3.kitId);
        assert.equal(healed.picks.base, 'fem_older');
        assert.ok(!Object.hasOwn(healed.picks, 'gear'));
        for (const layer of ['hair', 'outfit']) {
            const part = v3.layers.find(l => l.id === layer).parts.find(p => p.id === healed.picks[layer]);
            assert.equal(part.meta.rig, 'fem_older');
        }
        assert.deepEqual(saved, { kitId, gender: 'fem', picks });
    }
    provider.setDefaultKitId(v2.kitId);
    await resolve({ survivor }, v2.kitId);
});

test('wasteland-v3：7 骨架、78 脸、63 发型、68 衣装及全部磁盘资源，逐骨架 10 个种子', () => {
    const dir = new URL('../assets/survival-sprite-v3/', import.meta.url);
    const raw = JSON.parse(readFileSync(new URL('sprite-kit.json', dir), 'utf8'));
    assert.deepEqual(raw, WASTELAND_V3_MANIFEST);
    assert.deepEqual(validateSpriteKit(raw).errors, []);
    const kit = buildWastelandV3Kit();
    assert.deepEqual(validateSpriteKit(kit).errors, []);
    assert.equal(buildWastelandV3Kit('override').kitVersion, 'override');
    assert.equal(kit.style.composeMode, 'pixel-locked');
    assert.deepEqual(kit.palettes.skin, DEFAULT_SKIN_PALETTE);
    assert.equal(kit.palettes.hair.length, 10);
    const layers = Object.fromEntries(kit.layers.map(l => [l.id, l.parts]));
    assert.deepEqual(Object.keys(layers), ['hair_back', 'base', 'outfit', 'hair']);
    const urls = new Set([kit.silhouetteUrl, ...Object.values(kit.woundOverlays)]);
    const counts = { fem_std: [24, 18, 18], fem_petite: [6, 6, 6], fem_older: [6, 6, 6],
        masc_std: [24, 16, 18], masc_youth: [6, 6, 6], masc_broad: [6, 6, 8], masc_older: [6, 5, 6] };
    for (const parts of Object.values(layers)) {
        assert.equal(new Set(parts.map(p => p.id)).size, parts.length);
        for (const p of parts) {
            assert.ok(Object.hasOwn(counts, p.meta.rig));
            assert.equal(p.meta.gender, p.meta.rig.split('_')[0]);
            urls.add(p.src);
            for (const src of Object.values(p.moodVariants)) urls.add(src);
        }
    }
    assert.equal(urls.size, 281);
    for (const src of urls) {
        assert.ok(src.startsWith(dir.href) && src.endsWith('.webp'), src);
        assert.ok(statSync(new URL(src)).size > 0, src);
    }
    for (const face of layers.base) {
        const { rig, anchors, recommended } = face.meta;
        assert.equal(anchors.neckY, ({ fem_older: 448, masc_older: 472 })[rig] || 464);
        for (const layer of ['hair', 'outfit']) {
            assert.ok(recommended[layer].length);
            for (const id of recommended[layer]) assert.ok(layers[layer].some(p => p.id === id && p.meta.rig === rig));
        }
    }
    for (const [rig, expected] of Object.entries(counts)) {
        const pool = key => layers[key].filter(p => p.meta.rig === rig);
        assert.deepEqual(['base', 'hair', 'outfit'].map(key => pool(key).length), expected);
        const faces = pool('base');
        for (let i = 0; i < 10; i++) {
            const base = faces[i % faces.length].id;
            const { recipe, diagnostics } = rollRecipe(kit, { seed: `${rig}-${i}`, overrides: { base } });
            assert.deepEqual(diagnostics, []);
            assert.equal(recipe.picks.base, base);
            assert.deepEqual(validateRecipeConstraints(kit, recipe).conflicts, []);
            const plan = resolveComposePlan(kit, recipe);
            assert.deepEqual(plan.diagnostics, []);
            for (const key of ['base', 'hair', 'outfit']) assert.ok(recipe.picks[key]);
            for (const step of plan.steps) {
                assert.equal(step.meta.rig, rig);
                assert.equal(step.meta.gender, recipe.gender);
            }
        }
    }
});

test('v3 同伴、战斗与建档采用同轨预设，编辑器只显示同性分组', async t => {
    const kit = buildWastelandV3Kit();
    for (const [name, base] of Object.entries({ 老陶: 'masc_older', 阿七: 'youth_slim', 林医生: 'fem_young',
        铁锈帮暴徒: 'masc_raider', 小女孩: 'fem_petite_flat' })) {
        assert.equal(deriveCompanionRecipeFromText({ name }).picks.base, base);
    }
    for (const name of ['纵火犯', '哨兵', '帮主', ...Array.from({ length: 16 }, (_, i) => `暴徒${i}`), '女匪']) {
        const recipe = buildWastelandRaiderRecipe(name, null, kit);
        assert.equal(recipe.kitId, kit.kitId);
        assert.deepEqual(validateRecipeConstraints(kit, recipe).conflicts, []);
    }
    const { window } = new JSDOM('<!doctype html><body></body>');
    const doc = window.document;
    const creator = createProtagonistCreatorPanel({ global: window });
    const editor = createSpriteEditorPanel({ global: window, spriteProvider: { getKit: () => kit, resolveAsync: async () => null } });
    t.after(() => { creator.destroy(); editor.destroy(); window.close(); });
    await creator.open();
    for (const gender of ['masc', 'fem']) {
        doc.querySelector(`[data-gender="${gender}"]`).click();
        for (const button of [...doc.querySelectorAll('[data-occ]')]) {
            doc.querySelector(`[data-occ="${button.dataset.occ}"]`).click();
            assert.deepEqual(validateRecipeConstraints(kit, creator.getState().form.recipe).conflicts, []);
        }
        await editor.open({ recipe: creator.getState().form.recipe });
        const groups = [...doc.querySelectorAll('[data-se-layer-select="base"] optgroup')];
        assert.deepEqual(groups.map(g => g.children.length), gender === 'masc' ? [24, 6, 6, 6] : [24, 6, 6]);
    }
});

function manifest() {
    const parts = (layer, label, meta = {}) => ['fem_std', 'fem_alt', 'masc_std'].map(rig => ({
        id: `${layer}_${rig}`, src: `${layer}_${rig}`, label,
        meta: { gender: rig.split('_')[0], rig, ...meta },
    }));
    const hair = parts('hair', '短发');
    for (const part of hair) part.meta.linkedPart = { hair_back: `back_${part.meta.rig}` };
    return {
        version: 1, kitId: 'locked', kitVersion: '1', name: '同骨架', width: 64, height: 64,
        style: { composeMode: 'pixel-locked', shadowOpacity: 0, hairSourceMidtone: 0.5 },
        palettes: { hair: ['#ff0000'], outfit: ['#00ff00'] }, woundOverlays: { minor: 'wound' },
        layers: [
            { id: 'hair_back', hiddenInUi: true, tintable: true, paletteKey: 'hair', parts: parts('back', '后发') },
            { id: 'base', required: true, parts: parts('face', '圆脸', {
                faceShape: '圆脸', anchors: { eyeY: 14, shoulderY: 36, foreheadW: 36, shoulderW: 50 },
            }) },
            { id: 'outfit', required: true, tintable: false, parts: parts('coat', '夹克', { clipMode: 'standard', bustResponsive: true }) },
            { id: 'hair', required: true, tintable: true, parts: hair },
        ],
    };
}

const picks = rig => ({ base: `face_${rig}`, hair: `hair_${rig}`, outfit: `coat_${rig}` });

test('schema v1 接受像素锁定和 rig，缺省沿用 legacy，拒绝非法模式与过长骨架名', () => {
    const raw = manifest();
    const { value, errors } = validateSpriteKit(raw);
    assert.deepEqual(errors, []);
    assert.equal(value.version, 1);
    assert.equal(value.style.composeMode, 'pixel-locked');
    assert.equal(value.layers[1].parts[0].meta.rig, 'fem_std');
    delete raw.style.composeMode;
    assert.equal(validateSpriteKit(raw).value.style.composeMode, 'legacy');
    raw.style.composeMode = 'stretch';
    raw.layers[1].parts[0].meta.rig = 'x'.repeat(33);
    assert.deepEqual(validateSpriteKit(raw).errors.map(e => e.code), ['invalid-enum', 'string-too-long']);
});

test('套件与部件的 neckY 均限于 1..4096，不收紧其他部件锚点', () => {
    const raw = manifest();
    raw.style.referenceAnchors = { neckY: 4097 };
    raw.layers[1].parts[0].meta.anchors = { neckY: 0, crownY: 0 };
    assert.deepEqual(validateSpriteKit(raw).errors.map(e => [e.path.split('.').at(-1), e.code]),
        [['neckY', 'out-of-range'], ['neckY', 'out-of-range']]);
});

test('同性交叉 rig：重抽、强制选择、修复旧档和联动后发均受素体骨架约束', () => {
    const kit = manifest();
    const layers = new Map(kit.layers.map(l => [l.id, l]));
    const [hair, other] = layers.get('hair').parts;
    const legacy = { id: 'legacy' };
    assert.equal(resolvePartRig({ meta: { rig: ' fem_std ' } }), 'fem_std');
    assert.equal(isPartCompatibleWithRig(null, ''), true);
    assert.equal(isPartCompatibleWithRig(null, 'fem_std'), false);
    assert.deepEqual(filterPartsForRig([hair, other, legacy], 'fem_std'), [hair, legacy]);
    assert.deepEqual(checkPartConstraints('hair', other, picks('fem_std'), layers), {
        ok: false, reason: 'rig-mismatch', ref: 'rig:fem_std',
    });
    const stale = { ...picks('fem_alt'), base: 'face_fem_std', hair_back: 'back_fem_alt', gear: 'old' };
    const { recipe } = rollRecipe(kit, { overrides: stale, maxRetries: 1 });
    assert.deepEqual(recipe.picks, { ...picks('fem_std'), hair_back: 'back_fem_std' });
    assert.match(buildSpriteCacheKey({ recipe }), /\|cv=6\|/);
    assert.equal(describeSpriteRecipe(kit, recipe, { includeBody: false }), '圆脸，短发，身穿夹克');
    const fixed = sanitizeRecipeGender(kit, { picks: stale });
    assert.deepEqual(fixed.picks, picks('fem_std'));
    assert.equal(stale.gear, 'old');
    assert.deepEqual(sanitizeRecipeGender(kit, fixed, 'masc').picks, picks('masc_std'));
    hair.meta.linkedPart.hair_back = 'back_fem_alt';
    const plan = resolveComposePlan(kit, fixed);
    assert.ok(!plan.steps.some(s => s.layerId === 'hair_back'));
    assert.equal(plan.diagnostics[0].code, 'rig-mismatch');
    kit.layers.push({ id: 'gear', parts: [] });
    assert.deepEqual(rollRecipe(kit, { overrides: { gear: 'old' } }).diagnostics, []);
    assert.deepEqual(sanitizeRecipeGender(kit, { picks: stale }).picks, picks('fem_std'));
});

test('同骨架也必须匹配性别，修复素体后以新骨架为准，缺件不回流异轨', () => {
    const kit = manifest();
    const [, bases, outfits, hair] = kit.layers;
    const stale = { gender: 'fem', picks: { ...picks('fem_alt'), base: 'face_masc_std' } };
    assert.deepEqual(sanitizeRecipeGender(kit, stale, null, { firstSafe: true }).picks, picks('fem_std'));
    outfits.parts[2].meta.rig = 'fem_std';
    hair.parts[2].meta.rig = 'fem_std';
    const overrides = { ...picks('masc_std'), base: bases.parts[0].id };
    assert.deepEqual(rollRecipe(kit, { gender: 'fem', overrides }).recipe.picks, picks('fem_std'));
    hair.parts.shift();
    assert.equal(rollRecipe(kit, { overrides }).recipe.picks.hair, undefined);
    assert.equal(resolveComposePlan(kit, { picks: overrides }).fallbackToSilhouette, true);
});

test('无性别标注的套件仍按 rig 修复', () => {
    const kit = manifest();
    for (const layer of kit.layers) for (const p of layer.parts) delete p.meta.gender;
    const stale = { picks: { ...picks('fem_alt'), base: 'face_fem_std' } };
    assert.deepEqual(sanitizeRecipeGender(kit, stale).picks, picks('fem_std'));
});

test('肤色仅取明示覆盖或外貌关键词，不改变同种子的部件与发色', () => {
    const kit = manifest();
    kit.palettes.hair.push('#231f20', '#8c694a');
    const original = rollRecipe(kit).recipe;
    assert.ok(!('skin' in original.palette));
    for (const [text, color, label] of [
        ['白皙', '#fff3ea', '冷白'], ['自然暖肤色', '#f5dbc8', '自然暖'],
        ['小麦', '#e6bd9d', '小麦'], ['晒黑', '#cc966e', '荒原晒棕'], ['黝黑', '#a36e4c', '深古铜'],
    ]) {
        const { recipe } = rollRecipe(kit, { appearanceText: text });
        assert.deepEqual(recipe.picks, original.picks);
        assert.deepEqual(recipe.palette, { ...original.palette, skin: color });
        assert.ok(describeSpriteRecipe(kit, recipe).includes(`${label}肤色`));
        assert.notEqual(buildSpriteCacheKey({ recipe }), buildSpriteCacheKey({ recipe: original }));
    }
    const roll = skin => rollRecipe(kit, { appearanceText: '古铜', overrides: { skin } }).recipe;
    assert.equal(roll('#ffeecc').palette.skin, '#ffeecc');
    assert.deepEqual(roll(''), original);
});

// 只实现本测试使用的 1:1 source-over；任何位移、拉伸或逐行变形均使绘制失败。
function canvas(width, height) {
    const data = new Uint8ClampedArray(width * height * 4);
    const ctx = {
        clearRect: () => data.fill(0),
        getImageData: () => ({ data: data.slice() }),
        putImageData: image => data.set(image.data),
        drawImage(image, ...rect) {
            assert.deepEqual(rect, [0, 0, width, height]);
            const src = image.data;
            for (let i = 0; i < data.length; i += 4) {
                const a = src[i + 3] / 255;
                if (!a) continue;
                const b = (1 - a) * data[i + 3] / 255;
                for (let c = i; c < i + 3; c++) data[c] = (src[c] * a + data[c] * b) / (a + b);
                data[i + 3] = (a + b) * 255;
            }
        },
    };
    return { width, height, data, getContext: () => ctx, toDataURL: () => 'pixels' };
}

test('合成画布逐像素保留颈部、前发透明度和原色服装，联动后发染色，保留表情与伤痕', async () => {
    const kit = validateSpriteKit(manifest()).value;
    kit.layers[1].parts[0].moodVariants = { 警惕: 'alert' };
    const recipe = { picks: picks('fem_std'), body: { height: 'tall', build: 'stocky', bust: 'full' },
        palette: { hair: '#ff0000', outfit: '#00ff00' } };
    const images = { alert: canvas(64, 64), back_fem_std: canvas(64, 64), hair_fem_std: canvas(64, 64),
        coat_fem_std: canvas(64, 64), wound: canvas(64, 64) };
    const put = (img, x, y, rgba) => img.data.set(rgba, (64 * y + x) * 4);
    for (let y = 10; y < 46; y++) {
        for (let x = 20; x <= 44; x++) put(images.alert, x, y, [240, 180, 120, 255]);
    }
    put(images.coat_fem_std, 39, 30, [15, 40, 85, 255]);
    put(images.back_fem_std, 15, 17, [128, 128, 128, 255]);
    put(images.hair_fem_std, 32, 16, [128, 128, 128, 170]);
    put(images.hair_fem_std, 18, 18, [128, 128, 128, 130]);
    put(images.wound, 25, 28, [100, 0, 0, 255]);
    const expected = images.alert.data.slice();
    const pixel = (x, y, rgba) => expected.set(rgba, (64 * y + x) * 4);
    pixel(39, 30, [15, 40, 85, 255]);
    pixel(15, 17, [255, 0, 0, 255]);
    pixel(32, 16, [250, 60, 40, 255]);
    pixel(18, 18, [255, 0, 0, 130]);
    pixel(25, 28, [100, 0, 0, 255]);
    for (const gearAnchor of ['none', 'crown']) {
        kit.layers[2].parts[0].meta.gearAnchor = gearAnchor;
        let output;
        const result = await composeSprite(kit, recipe, {
            mood: '警惕', wounds: ['minor'], loadImage: src => images[src],
            createCanvas(w, h) {
                const layer = canvas(w, h);
                output ??= layer;
                return layer;
            },
        });
        assert.deepEqual(result.diagnostics, []);
        assert.deepEqual(result.drawnLayers, ['hair_back', 'base', 'outfit', 'hair', 'minor']);
        assert.deepEqual(output.data, expected);
    }
});

test('深古铜同步面部和衣层裸臂，保留阴影、眼白、瞳色、线稿与衣料', async () => {
    const kit = validateSpriteKit(manifest()).value;
    const recipe = { picks: picks('fem_std'), palette: { skin: '#a36e4c' } };
    const face = canvas(64, 64);
    const coat = canvas(64, 64);
    const blank = canvas(64, 64);
    const skin = [244, 222, 206, 255];
    const bronze = [163, 110, 76, 255];
    const eye = [250, 250, 250, 255];
    const ink = [20, 18, 18, 255];
    const iris = [90, 150, 180, 255];
    // 饱和度 0.09 位于低饱和度过渡带正中，肤色权重为 0.5。
    const edge = [200, 190, 182, 255];
    const fabrics = [[82, 56, 38, 255], [242, 242, 244, 255], [104, 119, 66, 255], [70, 70, 70, 255]];
    const faceRow = [skin, [195, 178, 165, 192], edge, eye, ink, iris];
    const tintedFace = [bronze, [130, 88, 61, 192], [167, 142, 125, 255], eye, ink, iris];
    const coatRow = [skin, ...fabrics];
    face.data.set(faceRow.flat());
    coat.data.set(coatRow.flat(), 64 * 4);
    for (const mode of ['ink-preserving', 'none']) {
        kit.style.tintMode = mode;
        let output;
        const result = await composeSprite(kit, recipe, {
            loadImage(src) {
                if (src === recipe.picks.base) return face;
                if (src === recipe.picks.outfit) return coat;
                return blank;
            },
            createCanvas(w, h) {
                const layer = canvas(w, h);
                output ??= layer;
                return layer;
            },
        });
        assert.deepEqual(result.diagnostics, []);
        const expected = canvas(64, 64);
        expected.data.set((mode === 'none' ? faceRow : tintedFace).flat());
        expected.data.set((mode === 'none' ? coatRow : [bronze, ...fabrics]).flat(), 64 * 4);
        assert.deepEqual(output.data, expected.data);
    }
});

test('像素锁定仅在服装就绪时从颈线渐隐素体，袖外不残留手臂', async () => {
    const raw = manifest();
    raw.style.referenceAnchors = { neckY: 30 };
    raw.layers[1].parts[0].meta.anchors = { neckY: 20 };
    const { value: kit, errors } = validateSpriteKit(raw);
    assert.deepEqual(errors, []);
    const base = canvas(64, 64);
    const coat = canvas(64, 64);
    const blank = canvas(64, 64);
    const sleeve = [15, 40, 85, 255];
    const sleeveIndex = (64 * 48 + 32) * 4;
    coat.data.set(sleeve, sleeveIndex);
    for (let i = 0; i < base.data.length; i += 4) base.data.set([240, 180, 120, 196], i);

    for (const [rig, outfit, neckY] of [
        ['fem_std', 'ready', 20],
        ['fem_alt', 'ready', 30],
        ['fem_std', null, null],
        ['fem_std', 'failed', null],
    ]) {
        const selected = picks(rig);
        if (!outfit) delete selected.outfit;
        let output;
        const result = await composeSprite(kit, { picks: selected }, {
            loadImage(src) {
                if (src === selected.outfit) return outfit === 'failed' ? null : coat;
                return src === selected.base ? base : blank;
            },
            createCanvas(w, h) {
                const layer = canvas(w, h);
                output ??= layer;
                return layer;
            },
        });
        assert.equal(result.fallback, false);
        assert.deepEqual(result.diagnostics.map(d => d.code), outfit === 'failed' ? ['layer-image-load-failed'] : []);
        const expected = base.data.slice();
        if (neckY) {
            expected.fill(0, (neckY + 14) * 64 * 4);
            // 初始 alpha 为 196，14 行内每行递减 14。
            for (let y = neckY; y < neckY + 14; y++) {
                for (let x = 0; x < 64; x++) expected[(y * 64 + x) * 4 + 3] -= 14 * (y - neckY);
            }
            expected.set(sleeve, sleeveIndex);
        }
        assert.deepEqual(output.data, expected);
    }
});

test('建档和编辑器可选肤色、恢复原色并刷新预览，换脸和单层重抽不清除肤色', async t => {
    const { window } = new JSDOM('<!doctype html><body></body>');
    const kit = manifest();
    const env = { global: window, spriteProvider: {
        getKit: () => kit, getDefaultKitId: () => kit.kitId,
        resolveAsync: async (_, mood, { recipe }) => ({ url: recipe.palette?.skin || 'original' }),
    } };
    const creator = createProtagonistCreatorPanel(env);
    const editor = createSpriteEditorPanel(env);
    t.after(() => { creator.destroy(); editor.destroy(); window.close(); });
    const doc = window.document;
    await creator.open();
    await editor.open({ recipe: { picks: picks('fem_std') } });
    for (const [selector, preview, getRecipe] of [
        ['#igs-pc-body [data-layer="skin"]', '[data-pc-preview-img]', () => creator.getState().form.recipe],
        ['.igs-se-layer-row [data-layer-id="skin"]', '.igs-se-preview-img', () => editor.getRecipe()],
    ]) {
        const swatches = doc.querySelectorAll(selector);
        assert.deepEqual([...swatches].map(b => b.dataset.color), ['', ...DEFAULT_SKIN_PALETTE]);
        swatches[5].click();
        await Promise.resolve();
        assert.equal(getRecipe().palette.skin, '#a36e4c');
        assert.equal(doc.querySelector(preview).getAttribute('src'), '#a36e4c');
        if (selector.startsWith('#igs-pc')) {
            doc.querySelector('[data-gender="fem"]').click();
            doc.querySelector('[data-part="face_fem_alt"]').click();
            await Promise.resolve();
            assert.equal(getRecipe().palette.skin, '#a36e4c');
        } else {
            for (const id of ['base', 'hair', 'outfit']) {
                doc.querySelector(`[data-se-action="reroll-layer"][data-layer-id="${id}"]`).click();
                await Promise.resolve();
                assert.equal(getRecipe().palette.skin, '#a36e4c');
            }
        }
        doc.querySelector(`${selector}[data-color=""]`).click();
        await Promise.resolve();
        assert.ok(!('skin' in getRecipe().palette));
        assert.equal(doc.querySelector(preview).getAttribute('src'), 'original');
    }
});

test('建档和编辑器只显示三维选项，同性换脸后重选同骨架发衣并刷新预览', async t => {
    const { window } = new JSDOM('<!doctype html><body></body>');
    const kit = manifest();
    const env = { global: window, spriteProvider: {
        getKit: () => kit, getDefaultKitId: () => kit.kitId,
        resolveAsync: async (_, mood, { recipe }) => ({ url: `${recipe.picks.hair}.png` }),
    } };
    const creator = createProtagonistCreatorPanel(env);
    const editor = createSpriteEditorPanel(env);
    t.after(() => { creator.destroy(); editor.destroy(); window.close(); });
    const doc = window.document;
    kit.layers[0].hiddenInUi = false;
    await creator.open();
    doc.querySelector('[data-gender="fem"]').click();
    doc.querySelector('[data-occ="战地医护"]').click();
    for (const rig of ['fem_std', 'fem_alt']) {
        doc.querySelector(`[data-part="face_${rig}"]`).click();
        await Promise.resolve();
        assert.deepEqual(creator.getState().form.recipe.picks, picks(rig));
        assert.equal(doc.querySelector('[data-pc-preview-img]').getAttribute('src'), `hair_${rig}.png`);
        for (const layer of ['hair', 'outfit']) {
            const buttons = doc.querySelectorAll(`[data-pc-action="pick-part"][data-layer="${layer}"]`);
            assert.deepEqual([...buttons].map(b => b.dataset.part), [picks(rig)[layer]]);
        }
    }
    assert.equal(doc.querySelector('#igs-pc-gear, [data-layer="hair_back"], .igs-pc-body-options, [data-pc-action="pick-color"][data-layer="outfit"]'), null);
    assert.ok(doc.querySelector('[data-pc-action="pick-color"][data-layer="hair"]'));
    kit.layers.push({ id: 'gear', parts: [{ id: 'old', src: 'old' }] });
    await editor.open({ recipe: { picks: { ...picks('fem_std'), gear: 'old' } } });
    const select = doc.querySelector('[data-se-layer-select="base"]');
    select.value = 'face_fem_alt';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await Promise.resolve();
    assert.deepEqual(editor.getRecipe().picks, picks('fem_alt'));
    assert.equal(doc.querySelector('.igs-se-preview-img').getAttribute('src'), 'hair_fem_alt.png');
    assert.deepEqual([...doc.querySelectorAll('[data-se-layer-select]')].map(s => s.dataset.seLayerSelect), ['base', 'hair', 'outfit']);
    assert.equal(doc.querySelector('[data-se-body-select], [data-se-action="pick-color"][data-layer-id="outfit"]'), null);
    assert.ok(doc.querySelector('[data-se-action="pick-color"][data-layer-id="hair"]'));
    for (const layer of ['hair', 'outfit']) {
        const options = doc.querySelectorAll(`[data-se-layer-select="${layer}"] option`);
        assert.deepEqual([...options].map(o => o.value), [picks('fem_alt')[layer]]);
    }
});
