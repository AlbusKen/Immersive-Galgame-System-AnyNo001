import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWastelandV1Kit, buildWastelandV2Kit, buildTuku1TransitionKit } from '../src/survival/sprite/kits.js';
import {
    normalizeSpriteGender, resolvePartGender, isPartCompatibleWithGender, filterPartsForGender,
    inferGenderFromText, checkPartConstraints, validateRecipeConstraints, rollRecipe, sanitizeRecipeGender,
} from '../src/survival/sprite/recipe.js';
import { resolveComposePlan } from '../src/survival/sprite/composer.js';
import { createSurvivalSpriteProvider } from '../src/survival/sprite/provider.js';
import { buildSpriteCacheKey, createSpriteCache } from '../src/survival/sprite/cache.js';

const v2 = buildWastelandV2Kit();
const v1 = buildWastelandV1Kit();
const tuku = buildTuku1TransitionKit();
const parts = (kit, id) => kit.layers.find((l) => l.id === id).parts;
const part = (kit, layer, id) => parts(kit, layer).find((p) => p.id === id);

function assertTracks(kit, recipe, gender) {
    assert.equal(recipe.gender, gender);
    for (const layer of ['base', 'outfit', 'hair']) {
        const selected = part(kit, layer, recipe.picks[layer]);
        assert.ok(selected, `${kit.kitId}:${layer} missing, seed=${recipe.seed}`);
        const actual = selected.meta.gender;
        assert.ok(actual === gender || (layer === 'hair' && actual === 'unisex'), `${selected.id} on ${gender}`);
    }
    assert.deepEqual(validateRecipeConstraints(kit, recipe).conflicts, []);
}

test('内置清单：全量素体、服装、前后发、整图显式分轨，推荐表不跨轨', () => {
    const maleOutfits = ['engineer', 'parka', 'hazmat', 'raider_armor', 'trench_coat', 'guard_uniform', 'military_officer', 'priest_robe', 'formal_tattered', 'heavy_exo_vest'];
    const neutralHair = ['short', 'messy', 'wolf_cut', 'older_short', 'wolf_cut_back'];
    for (const kit of [v2, v1]) {
        for (const layer of kit.layers) {
            for (const p of layer.parts) {
                if (layer.id === 'base') {
                    assert.equal(p.meta.gender, p.id.startsWith('fem_') ? 'fem' : 'masc');
                    for (const [slot, ids] of Object.entries(p.meta.recommended || {})) {
                        for (const id of ids) assert.ok(isPartCompatibleWithGender(part(kit, slot, id), p.meta.gender, slot));
                    }
                } else if (layer.id === 'outfit') {
                    assert.equal(p.meta.gender, maleOutfits.includes(p.id) ? 'masc' : 'fem');
                    assert.equal(p.meta.gender, p.meta.baseWidthClass);
                } else if (layer.id === 'hair' || layer.id === 'hair_back') {
                    const expected = neutralHair.includes(p.id) ? 'unisex' : (p.id.startsWith('masc_') ? 'masc' : 'fem');
                    assert.equal(p.meta.gender, expected, p.id);
                    if (expected !== 'unisex') assert.ok(!p.tags.includes('unisex-hair'));
                }
            }
        }
    }
    for (const p of parts(tuku, 'portrait')) assert.equal(p.meta.gender, p.id === 'tuku_medic' ? 'fem' : 'masc');
    assert.ok(!part(tuku, 'portrait', 'tuku_medic').keywords.includes('短发'));
});

test('性别归一化、强属性优先于旁白代词、元数据优先于模板与标签', () => {
    for (const raw of ['masc', 'male', 'm', '男', '男性', ' M ']) assert.equal(normalizeSpriteGender(raw), 'masc');
    for (const raw of ['fem', 'female', 'f', '女', '女性', ' FEMALE ']) assert.equal(normalizeSpriteGender(raw), 'fem');
    for (const raw of [null, '', 'unisex', 'neutral', '未知']) assert.equal(normalizeSpriteGender(raw), null);
    for (const role of ['男医生', '男性', '汉子', '大叔', '胡茬', '寸头']) assert.equal(inferGenderFromText(`${role}，和她说话`), 'masc');
    for (const role of ['女性', '姑娘', '少女', '护士']) assert.equal(inferGenderFromText(`${role}，和他说话`), 'fem');
    assert.equal(resolvePartGender({ id: 'engineer', tags: ['fem'] }, 'outfit'), 'masc');
    assert.equal(resolvePartGender({ id: 'fem_young' }), 'fem');
    assert.equal(resolvePartGender({ tags: ['fem-hair', 'unisex-hair'] }, 'hair'), 'fem');
    assert.equal(resolvePartGender({ id: 'engineer', meta: { gender: 'unisex' } }, 'outfit'), 'unisex');
    assert.ok(isPartCompatibleWithGender({ meta: { gender: 'unisex' } }, 'm', 'outfit'));
    assert.ok(!isPartCompatibleWithGender({ meta: { gender: 'unisex' } }, 'm', 'base'));
    assert.ok(!isPartCompatibleWithGender({ meta: { gender: 'fem' } }, 'male', 'gear'));
    assert.ok(isPartCompatibleWithGender({}, 'female', 'gear'));
    assert.deepEqual(filterPartsForGender([{}, { tags: ['fem'] }], 'masc', 'outfit'), []);
    assert.equal(filterPartsForGender([{}], null, 'base').length, 1);
});

test('显式性别优先于反向覆盖、关键词与权重；仅指定素体时优先于旁白', () => {
    for (const kit of [v1, v2]) {
        for (let i = 0; i < 50; i++) {
            const seed = `gender-${i}`;
            const male = rollRecipe(kit, { seed, gender: 'masc', appearanceText: '男医生，穿白大褂，短发，和她说话',
                overrides: { base: 'fem_young', outfit: 'medic', hair: 'ponytail' } });
            const female = rollRecipe(kit, { seed, gender: 'fem', appearanceText: '工程师，寸头，派克大衣，和他说话',
                overrides: { base: 'masc_young', outfit: 'engineer', hair: 'masc_spiky' } });
            assertTracks(kit, male.recipe, 'masc');
            assertTracks(kit, female.recipe, 'fem');
        }
        assertTracks(kit, rollRecipe(kit, { overrides: { base: 'masc_young' }, appearanceText: '女性护士' }).recipe, 'masc');
        assertTracks(kit, rollRecipe(kit, { overrides: { base: 'invalid' }, appearanceText: '汉子，和她说话' }).recipe, 'masc');
    }
});

test('无文本 200 个种子：先等概率定轨，同种子可重放且部件自洽', () => {
    let males = 0;
    for (let i = 0; i < 200; i++) {
        const seed = `neutral-${i}`;
        const { recipe } = rollRecipe(v2, { seed });
        assertTracks(v2, recipe, recipe.gender);
        assert.deepEqual(rollRecipe(v2, { seed }).recipe, recipe);
        if (recipe.gender === 'masc') males++;
    }
    assert.ok(males >= 80 && males <= 120, `masc=${males}/200`);
});

test('硬门禁：部件、配方、合成计划双向拒绝异性并保留合法部件', () => {
    const layerMap = new Map(v2.layers.map((l) => [l.id, l]));
    for (const [base, layer, bad] of [['masc_young', 'outfit', 'medic'], ['masc_young', 'hair', 'twintails'],
        ['fem_young', 'outfit', 'engineer'], ['fem_young', 'hair', 'masc_spiky']]) {
        const gender = part(v2, 'base', base).meta.gender;
        const recipe = { picks: { base, outfit: gender === 'masc' ? 'engineer' : 'medic', hair: 'short', [layer]: bad } };
        const check = checkPartConstraints(layer, part(v2, layer, bad), { base }, layerMap);
        assert.equal(check.reason, 'gender-mismatch');
        assert.equal(validateRecipeConstraints(v2, recipe).conflicts[0].reason, 'gender-mismatch');
        const plan = resolveComposePlan(v2, recipe);
        assert.ok(plan.diagnostics.some((d) => d.code === 'gender-mismatch' && d.partId === bad));
        assert.equal(plan.steps.find((s) => s.layerId === layer).partId, filterPartsForGender(parts(v2, layer), gender, layer)[0].id);
        assert.equal(plan.steps.find((s) => s.layerId === 'base').partId, base);
    }
    const plan = resolveComposePlan(v2, { picks: { base: 'masc_young', outfit: 'nurse_field', hair: 'long_wavy', hair_back: 'long_wavy_back' } });
    assert.deepEqual(plan.steps.map((s) => s.partId), ['masc_young', 'engineer', 'short']);
    const child = resolveComposePlan(v2, { picks: { base: 'fem_petite_flat', outfit: 'engineer', hair: 'short' } });
    assert.equal(child.steps.find((s) => s.layerId === 'outfit').partId, 'fitted_jacket');
});

test('缺失同轨部件时不回流异性池，必需层不可用时显示剪影', () => {
    const single = buildWastelandV2Kit();
    const base = single.layers.find((l) => l.id === 'base');
    base.parts = base.parts.filter((p) => p.meta.gender === 'fem');
    const { recipe } = rollRecipe(single, { gender: 'masc', overrides: { base: 'fem_young' } });
    assert.equal(recipe.picks.base, undefined);
    assert.equal(resolveComposePlan(single, recipe).fallbackToSilhouette, true);
    assert.equal(resolveComposePlan(single, { gender: 'masc', picks: { base: 'fem_young', hair: 'short' } }).fallbackToSilhouette, true);
});

test('Provider 同步、异步在读缓存前修复旧档，保留原种子、调色和自定义体格', async () => {
    const old = { kitId: v2.kitId, seed: 'legacy', gender: 'fem', picks: { base: 'fem_young', outfit: 'nurse_field', hair: 'twintails', gear: 'glasses' },
        palette: { hair: '#231f20' }, body: { height: 'tall', build: 'slim', bust: 'full' } };
    const survivor = { id: 'doctor', gender: '男', recipe: old };
    const fixed = sanitizeRecipeGender(v2, old, 'masc');
    assertTracks(v2, fixed, 'masc');
    assert.deepEqual(sanitizeRecipeGender(v2, fixed), fixed);
    assert.equal(old.picks.base, 'fem_young');
    assert.equal(fixed.picks.gear, 'glasses');
    assert.deepEqual(fixed.palette, old.palette);
    assert.deepEqual(fixed.body, { height: 'tall', build: 'slim' });
    const cache = createSpriteCache();
    const key = (recipe) => buildSpriteCacheKey({ kitId: v2.kitId, kitVersion: v2.kitVersion, recipe });
    assert.match(key(fixed), /\|cv=5\|g=masc\|/);
    assert.notEqual(key(fixed), key({ ...fixed, gender: 'fem' }));
    await cache.set(key(old), { url: 'female' });
    await cache.set(key(fixed).replace('|cv=5|', '|cv=4|'), { url: 'stale' });
    const provider = createSurvivalSpriteProvider({ kits: { [v2.kitId]: v2 }, cache,
        composer: async (kit, recipe) => {
            assertTracks(kit, recipe, 'masc');
            assert.equal(resolveComposePlan(kit, recipe).fallbackToSilhouette, false);
            return { url: 'male' };
        } });
    const result = await provider.resolveAsync('医生', '平和', { survivor });
    assert.deepEqual(result.recipe, fixed);
    assert.equal(result.url, 'male');
    assert.equal(result.cacheKey, key(fixed));
    assert.equal(provider.resolveSync('医生', '平和', { survivor }).url, 'male');
    const ctx = { gender: 'male', appearanceText: '护士，女性' };
    assert.equal(provider.resolveSync('新角色', '平和', ctx).source, 'silhouette');
    await new Promise((r) => setImmediate(r));
    assert.equal(provider.resolveSync('新角色', '平和', ctx).url, 'male');
    assertTracks(v2, (await provider.resolveAsync('新角色', '平和', ctx)).recipe, 'masc');
});

test('tuku1-transition 整图：医护、短发、强制女图均不得覆盖男性', () => {
    for (let seed = 0; seed < 50; seed++) {
        const { recipe } = rollRecipe(tuku, { seed, gender: 'masc', appearanceText: '医护，短发', overrides: { portrait: 'tuku_medic' } });
        assert.ok(['tuku_mechanic', 'tuku_scout'].includes(recipe.picks.portrait));
    }
    const plan = resolveComposePlan(tuku, { gender: 'masc', picks: { portrait: 'tuku_medic' } });
    assert.equal(plan.steps[0].partId, 'tuku_mechanic');
});
