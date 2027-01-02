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
    assert.match(key(fixed), /\|cv=6\|g=masc\|/);
    assert.notEqual(key(fixed), key({ ...fixed, gender: 'fem' }));
    await cache.set(key(old), { url: 'female' });
    await cache.set(key(fixed).replace('|cv=6|', '|cv=5|'), { url: 'stale' });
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

﻿import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { spawnWastelandVisitor, WASTELAND_VISITOR_POOL } from '../src/survival/expedition-planner.js';
import { applyBodyCompanionTags, applySurvivorMeet, applySurvivorRecipeEdit, createInitialSurvivorsState, ensureSurvivorRecord } from '../src/survival/survivor-engine.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { parseBodySurvivalTags, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { createProtagonistCreatorPanel } from '../src/visual/survival/protagonist-creator.js';
import { createSpriteEditorPanel } from '../src/visual/survival/sprite-editor-panel.js';
import { buildWastelandRaiderRecipe } from '../src/visual/survival/survival-combat-host.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
config.spriteKit.id = v2.kitId;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'gender-replay', protagonist: { name: '林野', gender: '男' } };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('访客池：所有 override 均合法且原样落盘，不依赖异性重抽纠错', () => {
    const state = { survivors: createInitialSurvivorsState() };
    for (const visitor of WASTELAND_VISITOR_POOL) {
        const { diagnostics, recipe } = rollRecipe(v2, { overrides: visitor.picks, gender: visitor.gender, appearanceText: visitor.appearance });
        assert.deepEqual(diagnostics, [], visitor.id);
        const spawned = spawnWastelandVisitor(state, config, { roleHint: visitor.roleTitle });
        assert.equal(spawned.id, visitor.id);
        assert.equal(spawned.gender, visitor.gender);
        assert.deepEqual(spawned.recipe.picks, visitor.picks);
        for (const r of [recipe, spawned.recipe]) assertTracks(v2, r, normalizeSpriteGender(visitor.gender));
    }
});

test('战斗：覆盖五套男匪、三类特殊男匪和两套女匪，原始配方没有异性部件', () => {
    const outfits = new Set();
    const female = new Set();
    for (let i = 0; i < 60; i++) {
        const male = buildWastelandRaiderRecipe(`暴徒${i}`);
        const f = buildWastelandRaiderRecipe(`女匪${i}`);
        assertTracks(v2, male, 'masc');
        assertTracks(v2, f, 'fem');
        outfits.add(male.picks.outfit);
        female.add(f.picks.base);
    }
    assert.equal(outfits.size, 5);
    assert.equal(female.size, 2);
    for (const name of ['纵火犯', '哨兵', '匪帮首领']) assertTracks(v2, buildWastelandRaiderRecipe(name), 'masc');
});

test('协议与回放：性别别名、旧档、手动改轨、主角和初始同伴，禁止污染输入日志', () => {
    const recipe = rollRecipe(v2, { gender: 'fem', overrides: { base: 'fem_young', outfit: 'medic', hair: 'bob' } }).recipe;
    const meet = { v: 1, op: 'survivor-meet', survivorId: 'doc', name: '顾平', gender: '男', recipe };
    const edit = { v: 1, op: 'recipe-edit', survivorId: 'doc', recipe };
    for (const gender of ['masc', 'fem', 'male', 'female', '男', '女']) {
        assert.ok(validateOp({ ...meet, gender }).ok);
        assert.ok(validateOp({ ...edit, recipe: { ...recipe, gender } }).ok);
        assert.ok(validateOp({ ...start, protagonist: { gender, recipe } }).ok);
    }
    for (const gender of [false, 2, {}, 'invalid', 'x'.repeat(40)]) {
        assert.equal(validateOp({ ...meet, gender }).ok, false);
        assert.equal(validateOp({ ...edit, recipe: { ...recipe, gender } }).ok, false);
    }
    const { preview, pendingRejected } = replayWithPendingDrafts([], [start, meet], config);
    assert.deepEqual(pendingRejected, []);
    const { lead, m1, w_suhe, doc } = preview.survivors.byId;
    for (const [person, kit, gender] of [[lead, v2, 'masc'], [m1, v1, 'masc'], [w_suhe, v1, 'fem'], [doc, v2, 'masc']]) {
        assert.equal(person.gender, gender);
        assertTracks(kit, person.recipe, gender);
    }
    assertTracks(v2, preview.protagonist.recipe, 'masc');
    assertTracks(v2, recipe, 'fem');
    assertTracks(v2, applySurvivorRecipeEdit(preview, edit).survivor.recipe, 'fem');
    assert.equal(doc.gender, 'fem');
    const legacy = { kitId: v2.kitId, picks: { base: 'masc_young', outfit: 'medic', hair: 'bob' } };
    assertTracks(v2, applySurvivorRecipeEdit(preview, { ...edit, recipe: legacy }).survivor.recipe, 'masc');
    assert.equal(doc.gender, 'masc');
    assertTracks(v2, applySurvivorMeet(preview, config, { ...meet, gender: undefined }).survivor.recipe, 'fem');
    delete doc.gender;
    assert.equal(ensureSurvivorRecord(preview, 'doc').gender, 'fem');
    const dirtyStart = { ...start, protagonist: { ...start.protagonist, recipe } };
    const starterMembers = [{ id: 'repair', name: '江秋', gender: '女', roleTitle: '电工' }];
    const again = replayWithPendingDrafts([], [dirtyStart], { ...config, starterMembers }).preview;
    assertTracks(v2, again.survivors.byId.lead.recipe, 'masc');
    assertTracks(v2, again.survivors.byId.repair.recipe, 'fem');
});

test('同伴标签：第四段性别与旧简介共存，仅解析自己的职业和外貌', () => {
    const state = { survivors: createInitialSurvivorsState() };
    const tags = parseBodySurvivalTags('她看着他。[surv:meet|岑松|护士|长发|男|野战医院出身]她走近了。[surv:meet|程远|男医生|寸头|她的同事][surv:meet|何青|女技师|短发]');
    applyBodyCompanionTags(state, config, tags);
    const byName = Object.fromEntries(Object.values(state.survivors.byId).map(s => [s.name, s]));
    assert.equal(byName.岑松.bio, '野战医院出身');
    assert.equal(byName.程远.bio, '她的同事');
    for (const person of Object.values(byName)) {
        assert.equal(person.gender, person.name === '何青' ? 'fem' : 'masc');
        assert.equal(person.recipe.kitVersion, v2.kitVersion);
        assertTracks(v2, person.recipe, person.gender);
    }
    applyBodyCompanionTags(state, config, ['[surv:meet|何青|电工|短发|男]']);
    assertTracks(v2, byName.何青.recipe, 'fem');
});

function panelEnv(t) {
    const { window } = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const spriteProvider = createSurvivalSpriteProvider({
        kits: { [v2.kitId]: v2, [v1.kitId]: v1, [tuku.kitId]: tuku }, defaultKitId: v2.kitId,
        composer: async (kit, recipe) => ({ url: `${recipe.gender}.webp` }),
    });
    t.after(() => window.close());
    return { global: window, spriteProvider };
}

function expectedOptions(kit, layer, gender) {
    return filterPartsForGender(parts(kit, layer), gender, layer).map(p => p.id);
}

test('捏人 DOM：性别切换立即清理冲突，随机十次、职业及推荐搭配均不翻轨', async t => {
    const env = panelEnv(t);
    const creator = createProtagonistCreatorPanel(env);
    t.after(() => creator.destroy());
    await creator.open();
    const doc = env.global.document;
    const click = selector => doc.querySelector(selector).click();
    const recipe = () => creator.getState().form.recipe;
    const check = gender => {
        assertTracks(v2, recipe(), gender);
        for (const layer of ['base', 'outfit', 'hair']) {
            const ids = [...doc.querySelectorAll(`[data-pc-action="pick-part"][data-layer="${layer}"]`)].map(b => b.dataset.part).filter(Boolean);
            assert.deepEqual(ids, expectedOptions(v2, layer, gender));
        }
    };
    assert.equal(recipe().kitVersion, v2.kitVersion);
    click('[data-gender="fem"]');
    click('[data-part="fem_young"]');
    click('[data-part="ponytail"]');
    click('[data-part="medic"]');
    check('fem');
    click('[data-gender="masc"]');
    check('masc');
    assert.equal(recipe().body.bust, undefined);
    assert.equal(recipe().picks.outfit, 'engineer');
    assert.equal(recipe().picks.hair, 'short');
    for (let i = 0; i < 10; i++) {
        click('[data-pc-action="reroll"]');
        check('masc');
    }
    for (const selector of ['[data-occ="战地医护"]', '[data-pc-action="apply-face-pairing"]', '[data-part="masc_spiky"]']) {
        click(selector);
        check('masc');
    }
    click('[data-gender="fem"]');
    check('fem');
    await tick();
    assert.match(doc.querySelector('[data-pc-preview-img]').src, /fem.webp$/);
});

test('立绘编辑器 DOM：素体分组，整套/逐层重抽、换包、预览和保存均保持手动选轨', async t => {
    const env = panelEnv(t);
    const saved = [];
    const editor = createSpriteEditorPanel({ ...env, getScope: () => ({}), draftsStore: {
        enqueueOp: (_scope, op) => { saved.push(op); return validateOp(op); },
    } });
    t.after(() => editor.destroy());
    const doc = env.global.document;
    const select = async (selector, id) => {
        const el = doc.querySelector(selector);
        el.value = id;
        el.dispatchEvent(new env.global.Event('change', { bubbles: true }));
        await tick();
    };
    const check = (kit, gender) => {
        assertTracks(kit, editor.getRecipe(), gender);
        for (const layer of ['outfit', 'hair']) {
            const ids = [...doc.querySelectorAll(`[data-se-layer-select="${layer}"] option`)].map(p => p.value).filter(Boolean);
            assert.deepEqual(ids, expectedOptions(kit, layer, gender));
        }
    };
    await editor.open({ survivorId: 'doc', recipe: rollRecipe(v2, { gender: 'fem', overrides: { hair: 'bob' } }).recipe });
    const groups = [...doc.querySelectorAll('[data-se-layer-select="base"] optgroup')];
    assert.deepEqual(groups.map(g => g.label), ['男性素体', '女性素体']);
    groups.forEach((g, i) => assert.deepEqual([...g.children].map(p => p.value), expectedOptions(v2, 'base', i ? 'fem' : 'masc')));
    await select('[data-se-layer-select="base"]', 'masc_young');
    check(v2, 'masc');
    assert.equal(editor.getRecipe().body.bust, undefined);
    for (const layer of ['', 'base', 'outfit', 'hair']) {
        for (let i = 0; i < 4; i++) {
            doc.querySelector(layer ? `[data-se-action="reroll-layer"][data-layer-id="${layer}"]` : '[data-se-action="reroll-all"]').click();
            await tick();
            check(v2, 'masc');
        }
    }
    await select('[data-se-kit-select]', v1.kitId);
    check(v1, 'masc');
    await select('[data-se-kit-select]', tuku.kitId);
    assert.equal(editor.getRecipe().gender, 'masc');
    assert.notEqual(editor.getRecipe().picks.portrait, 'tuku_medic');
    await select('[data-se-kit-select]', v2.kitId);
    check(v2, 'masc');
    await select('[data-se-layer-select="hair"]', 'masc_spiky');
    await select('[data-se-layer-select="base"]', 'fem_young');
    check(v2, 'fem');
    assert.ok((await editor.saveRecipeOp()).ok);
    assertTracks(v2, saved[0].recipe, 'fem');
});

test('Bootstrap：存档性别优先于 ACU 同名行、短名不误绑；同步缓存和异步合成都不读多人旁白', async t => {
    const { global, spriteProvider } = panelEnv(t);
    const rows = [['姓名', '性别', '身份', '外貌特征'], ['禾', '女', '护士', '长发'], ['苏禾', '男', '医生', '长发'], ['程舟', '', '男医生', '寸头']];
    global.AutoCardUpdaterAPI = { exportTableAsJson: () => ({ sheet: { name: '重要角色表', content: rows } }) };
    const body = '苏禾看着她，她是长发女孩。程舟喊住她。[surv:meet|陆远|护士|长发|男]';
    const turns = [{ turnId: 't1', parentTurnId: null, ordinal: 1, input: formatTurnBlock({ batchId: 'init', ops: [start] }).block, body }];
    const snap = { ok: true, turns, currentBody: body, sessionId: 'gender', branchId: 'main', headTurnId: 't1' };
    const logicalSource = { getCached: () => snap, getCachedTable: global.AutoCardUpdaterAPI.exportTableAsJson, read: async () => snap, subscribe: () => () => {} };
    const calls = [];
    const sync = spriteProvider.resolveSync;
    spriteProvider.resolveSync = (name, mood, ctx, outfit) => {
        calls.push(ctx);
        return sync(name, mood, ctx, outfit);
    };
    const api = bootstrapSurvivalIGS({ global, spriteProvider, logicalSource, survivalConfig: config, indexedDB: null,
        autoAttachMagicWand: false, autoAttachExplorationPill: false });
    t.after(() => api.shutdown());
    const resolve = global.__IGS_SURVIVAL_SPRITE_RESOLVE__;
    for (const name of ['苏禾', '程舟', '陆远']) {
        const expected = name === '苏禾' ? 'fem' : 'masc';
        const ctx = name === '苏禾' ? { gender: '男', appearanceText: '她是女护士' } : {};
        resolve(name, '平和', ctx);
        const request = calls.at(-1);
        assert.equal(request.gender, expected);
        assert.doesNotMatch(request.appearanceText, /她/);
        if (name === '苏禾') assert.equal(request.survivor.id, 'w_suhe');
        const result = await spriteProvider.resolveAsync(name, '平和', request);
        assertTracks(spriteProvider.getKit(result.recipe.kitId), result.recipe, expected);
        assert.equal(resolve(name, '平和', ctx).url, `${expected}.webp`);
    }
    resolve('小苏禾', '平和');
    assert.equal(calls.at(-1).survivor, null);
    assert.equal(calls.at(-1).gender, null);
});
