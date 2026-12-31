import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { readdir } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { buildSurvivalCombatSetup, createSurvivalCombatSession, planSurvivalEnemies } from '../src/survival/survival-combat-session.js';
import { hydrateOfferWithLlmCards } from '../src/survival/survival-combat-rewards.js';
import { SURVIVAL_ENEMY_PORTRAIT_IDS, resolveSurvivalEnemyPortrait, survivalEnemyRoster, survivalEnemyPortraitId,
    survivalEnemySpriteOptions, survivalEnemySpriteRecipe } from '../src/survival/survival-enemy-assets.js';
import { createSurvivalCombatHost, requestSurvivalEnemies } from '../src/visual/survival/survival-combat-host.js';
import { createProtagonistCreatorPanel } from '../src/visual/survival/protagonist-creator.js';
import { buildWastelandV3Kit } from '../src/survival/sprite/kits.js';
import { PROTAGONIST_OCCUPATION_PROFILES } from '../src/survival/protagonist-profile.js';

const foes = options => buildSurvivalCombatSetup(options).setup.units.filter(u => u.side === 'enemy');

test('三环覆盖30张独立RGBA专属图，两环腐尸共图', async () => {
    const rings = [1, 2, 3].map(ring => survivalEnemyRoster({ ring, seed: 'test' }));
    assert.deepEqual(rings.map(r => r.length), [8, 14, 9]);
    assert.equal(new Set(rings.flat()).size, 31);
    const ids = rings.flat().map(name => survivalEnemyPortraitId({ name }));
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), ['enemy-acid-ghoul']);
    assert.deepEqual(new Set(ids), new Set(SURVIVAL_ENEMY_PORTRAIT_IDS));
    assert.equal(SURVIVAL_ENEMY_PORTRAIT_IDS.length, 30);
    const files = await readdir(new URL('../assets/survival-enemies/', import.meta.url));
    assert.deepEqual(files.filter(f => f.endsWith('.webp')).sort(), ids.filter((id, i) => ids.indexOf(id) === i).map(id => `${id}.webp`).sort());
    for (const portraitId of SURVIVAL_ENEMY_PORTRAIT_IDS) {
        const url = resolveSurvivalEnemyPortrait({ portraitId });
        assert.ok(url.endsWith(`/${portraitId}.webp`));
        const { format, width, height, hasAlpha, channels } = await sharp(fileURLToPath(url)).metadata();
        assert.deepEqual([format, width, height, hasAlpha, channels], ['webp', 512, 640, true, 4]);
    }
    assert.equal(survivalEnemyPortraitId({ name: '灰狗摸哨', portraitId: '__proto__' }), 'enemy-scav-knife');
});

test('副模型只点选带标签的30张图，非法、同图及旧纸娃娃请求由组队时修正', async () => {
    const plan = planSurvivalEnemies({ kind: 'raid', enemyThreat: 32 });
    let prompt;
    const llmEnemies = await requestSurvivalEnemies({ plan, llm: input => {
        prompt = input;
        return { enemies: [
            { name: '荒漠哨兵', portraitId: 'enemy-raider-crossbow' },
            { name: '荒漠哨兵', portraitId: 'enemy-raider-crossbow' },
            { name: '重型处刑机', portraitId: 'constructor', artMode: 'sprite', sprite: {} },
        ] };
    } });
    const { portraits } = JSON.parse(prompt.user);
    assert.doesNotMatch(prompt.system + prompt.user, /sprite|wasteland-v3/);
    assert.deepEqual(portraits.map(p => p.portraitId), SURVIVAL_ENEMY_PORTRAIT_IDS);
    assert.ok(portraits.every(p => /[一-龥]/.test(p.label)));
    const squad = foes({ enemyPlan: plan, llmEnemies });
    assert.equal(squad[0].portraitId, 'enemy-raider-crossbow');
    assert.equal(squad[2].portraitId, 'enemy-zero-juggernaut');
    assert.equal(new Set(squad.map(u => u.portraitId)).size, 3);
    assert.ok(squad.every(u => u.artMode === 'portrait' && !u.sprite));
});

test('离线、显式同名敌队和劣势追加槽共用同一份去重集合', () => {
    for (const ring of [1, 2, 3]) {
        for (const name of ['废土枪手', '游荡腐尸', '巡逻无人机', '未知守卫']) {
            const squad = foes({ ring, enemyList: Array(3).fill({ name, artMode: 'sprite' }),
                tacticalPackage: { mode: 'disadvantage', enemyCountDelta: 1 } });
            assert.equal(new Set(squad.map(u => u.portraitId)).size, 4);
            assert.ok(squad.every(u => u.artMode === 'portrait' && SURVIVAL_ENEMY_PORTRAIT_IDS.includes(u.portraitId)));
        }
    }
});

test('地貌与种子控制编队，副模型不能改变战斗预算', () => {
    const options = { seedKey: 'lab', ring: 3, biome: 'lab', enemyThreat: 40, kind: 'raid' };
    const squad = foes(options);
    assert.deepEqual(squad, foes(options));
    assert.equal(new Set(squad.map(f => f.name)).size, 3);
    assert.match(squad[0].name, /实验体|收容兵/);
    assert.match(foes({ ...options, biome: 'sewer' })[0].name, /母巢/);
    const models = new Set();
    for (let i = 0; i < 12; i++) {
        const [unit] = foes({ seedKey: String(i) });
        models.add(unit.template.model);
        assert.ok(unit.damageScale >= 0.25 && unit.damageScale <= 1.5 && unit.maxHp >= 24 && unit.maxHp <= 999);
    }
    assert.deepEqual(models, new Set(['original', 'stitched']));
});

test('缝合池按档位编码物化且可用真实引擎开战', async () => {
    for (const enemyThreat of [12, 24, 36]) {
        const plan = planSurvivalEnemies({ enemyThreat, combatId: 'mix' });
        const choice = plan.pools[plan.slots[0].tier].find(item => item.kind === 'stitched');
        const llmEnemies = await requestSurvivalEnemies({ plan, llm: { request({ user }) {
            const input = JSON.parse(user);
            assert.equal(input.portraits.length, 30);
            return JSON.stringify({ enemies: input.slots.map(({ name }) => ({ name, artMode: 'sprite', templateCode: choice.code, hp: 999999 })) });
        } } });
        assert.equal(llmEnemies[0].hp, undefined);
        const session = createSurvivalCombatSession({ combatId: 'mix', enemyPlan: plan, llmEnemies });
        const unit = session.getMeta().setup.units.find(u => u.side === 'enemy');
        assert.equal(unit.template.model, 'stitched');
        assert.equal(unit.template.enemyId, choice.enemyId);
        assert.ok(unit.skills.length >= 2 && unit.skills.length <= 4);
        assert.ok(session.start().ok);
        assert.ok(session.act({ type: 'end-turn' }).ok);
        session.dispose();
    }
});

test('开战预取战术卡，胜利翻牌显示副模型命名和来历，超时沿用本地卡', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let request;
    let timeout = false;
    const session = createSurvivalCombatSession({
        combatId: 'reward_1', enemyThreat: 1, biome: 'lab', encounterTitle: '废站突围',
        heroLedgerView: { kind: 'deck-character', classProfile: { archetype: 'mage' } },
        resolveRewardCards(input) {
            request = input;
            if (timeout) return new Promise(() => {});
            return hydrateOfferWithLlmCards(input.offer, { ...input, llm: { request({ user }) {
                return JSON.stringify({ cards: JSON.parse(user).cards.map(({ key }) => ({
                    key, name: '断轨突袭', origin: '从废站回收',
                })) });
            } } });
        },
    });
    t.after(() => session.dispose());
    for (timeout of [false, true]) {
        assert.ok(session.start().ok);
        await Promise.resolve();
        const { offer, archetype, biome, encounterTitle, signal } = request;
        assert.deepEqual([archetype, biome, encounterTitle, signal.aborted], ['mage', 'lab', '废站突围', false]);
        const local = offer.slots.find(s => s.templateRandom);
        assert.ok(local);
        assert.ok(session.autoPlay().ok);
        assert.equal(session.state().battle.outcome, 'victory');
        assert.equal(session.state().flip.status, 'loading');
        if (timeout) {
            t.mock.timers.tick(1499);
            assert.equal(signal.aborted, false);
            t.mock.timers.tick(1);
        }
        assert.ok((await session.loadFlip()).ok);
        assert.equal(session.state().flip.status, 'ready');
        assert.ok((await session.flip(0)).ok);
        const slot = session.state().flip.cards.find(c => c.slot?.templateRandom).slot;
        if (timeout) {
            assert.equal(signal.aborted, true);
            assert.deepEqual(slot, local);
        } else {
            assert.deepEqual([slot.name, slot.card.name, slot.origin], ['断轨突袭', '断轨突袭', '从废站回收']);
            session.reset();
            assert.equal(signal.aborted, true);
        }
    }
});

test('遭遇请求拒绝非法 JSON、断网、人数错误；硬超时中止且不消费迟到结果', async () => {
    const plan = planSurvivalEnemies({ combatId: 'offline' });
    for (const llm of [() => 'oops', () => '{"enemies":[]}', () => { throw Error('offline'); }]) {
        assert.equal(await requestSurvivalEnemies({ plan, llm }), null);
    }
    let signal;
    const result = await requestSurvivalEnemies({ plan, timeoutMs: 10, llm: (_, opts) => {
        signal = opts.signal;
        return new Promise(() => {});
    } });
    assert.equal(result, null);
    assert.equal(signal.aborted, true);
    assert.deepEqual(foes({ enemyPlan: plan, llmEnemies: result }), foes({ combatId: 'offline' }));
});

test('v3 跨骨架部件、非法发色被替换，同队重复素体确定性补齐', () => {
    const kit = buildWastelandV3Kit();
    const options = survivalEnemySpriteOptions(kit);
    const sprite = { gender: 'masc', base: 'masc_raider', hair: 'wolf_cut', outfit: 'medic', hairColor: '#ffffff' };
    const roll = () => {
        const usedBases = new Set();
        return [0, 1, 2].map(slotIndex => survivalEnemySpriteRecipe({ kit, usedBases, seed: 'a', slotIndex, sprite }));
    };
    const team = roll();
    assert.deepEqual(team, roll());
    assert.equal(team[0].picks.base, sprite.base);
    assert.equal(new Set(team.map(r => r.picks.base)).size, 3);
    for (const { picks, palette } of team) {
        const rig = options.rigs.find(r => r.base.includes(picks.base));
        assert.ok(rig.hair.includes(picks.hair) && rig.outfit.includes(picks.outfit));
        assert.ok(options.hairColor.includes(palette.hair));
    }
});

test('宿主同名外敌只用独立厚涂图，具名叛乱者不调用副模型并复用档案', async t => {
    const { window } = new JSDOM('<body></body>', { url: 'http://localhost/' });
    const calls = [];
    const kit = buildWastelandV3Kit();
    const host = createSurvivalCombatHost({ global: window, spriteProvider: {
        getKit: () => kit,
        async resolveAsync(name, mood, ctx) { calls.push({ name, ctx }); return { url: 'data:image/png;base64,AA==' }; },
    } });
    t.after(() => { host.destroy(); window.close(); });
    let requests = 0;
    const llm = () => {
        requests++;
        return { enemies: Array.from({ length: 3 }, () => ({ name: '封锁线哨兵', artMode: 'sprite',
            sprite: { gender: 'fem', base: 'fem_scarred', outfit: 'tactical_vest', hair: 'wolf_cut', hairColor: '#231f20' } })) };
    };
    const raid = await host.open({ llm, kind: 'raid', enemyThreat: 32, combatId: 'raid',
        survivorsById: { s: { name: '封锁线哨兵' } } });
    assert.ok(raid.ok);
    const squad = raid.session.getMeta().setup.units.filter(u => u.side === 'enemy');
    assert.equal(new Set(squad.map(u => u.name)).size, 3);
    assert.equal(new Set(squad.map(u => u.portraitId)).size, 3);
    assert.ok(squad.every(u => u.artMode === 'portrait' && SURVIVAL_ENEMY_PORTRAIT_IDS.includes(u.portraitId)));
    assert.ok(!calls.some(c => c.ctx.recipe || c.name.startsWith('封锁线哨兵')));
    const survivor = { name: '林野' };
    const rebellion = await host.open({ llm, enemyName: '林野', survivorsById: { s: survivor } });
    assert.ok(rebellion.ok);
    assert.equal(rebellion.session.getMeta().setup.units.find(u => u.side === 'enemy').artMode, 'sprite');
    assert.equal(requests, 1);
    assert.ok(calls.some(c => c.ctx.survivor === survivor));
});

test('职业默认简述使用终稿，原版特性不变', async t => {
    const { window } = new JSDOM('<body></body>', { url: 'http://localhost/' });
    const creator = createProtagonistCreatorPanel({ global: window });
    t.after(() => { creator.destroy(); window.close(); });
    await creator.open();
    const rows = [
        ['退役工兵', '拆弹其实没什么压力，剪错了反正也不用写检讨。', '沉稳老兵', '铁手巧匠'],
        ['战地医护', '我的手术至今零差评，反正没见过不满意的来投诉。', '冷静诊手', '仁心医者'],
        ['荒原斥候', '在荒原迷路其实不可怕，前几任走丢的向导至今都没抱怨过。', '敏锐直觉', '独行老手'],
        ['拾荒木工', '我把邻居的棺材拆了当门板，他到现在也没提过意见。', '巧手木匠', '节俭持家'],
        ['暗巷猎手', '我从不背后动刀，怪只怪他们老爱背对着我走路。', '夜行客', '耳聪目明'],
        ['磁暴电工', '最烦学徒偷懒，刚碰了下高压线就躺地上不肯起来干活。', '心细手稳', '带电作业'],
        ['机犬驯手', '我的铁狗从不咬好人，被它咬过的事后我都补发了通缉令。', '耐力过人', '人犬默契'],
        ['短波联络员', '每晚公频都有人喊救命，我把音量拧到零他们就没事了。', '沉着播音', '过耳不忘'],
    ];
    for (const [name, bio, ...traits] of rows) {
        window.document.querySelector(`[data-occ="${name}"]`).click();
        assert.equal(window.document.querySelector('[data-pc-input="bio"]').value, bio);
        assert.deepEqual(PROTAGONIST_OCCUPATION_PROFILES[name].traits, traits);
    }
});
