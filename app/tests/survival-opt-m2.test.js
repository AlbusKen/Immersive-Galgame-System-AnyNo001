import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
    buildSurvivalCombatSetup,
    normalizeEnemyDisplayName,
} from '../src/survival/survival-combat-session.js';
import { resolveSurvivalEnemyPortrait } from '../src/survival/survival-enemy-assets.js';
import { enemyArtKeyFor } from '../src/combat/enemy-art.js';
import {
    SURVIVAL_COMBAT_HOST_ID,
    buildWastelandRaiderRecipe,
    createSurvivalCombatHost,
    isMonsterEnemyArtKey,
} from '../src/visual/survival/survival-combat-host.js';
import { WASTELAND_V2_MANIFEST } from '../src/survival/sprite/wasteland-v2-manifest.js';
import { validateRecipeConstraints } from '../src/survival/sprite/recipe.js';
import {
    BATTLE_FX_STYLE_TEXT,
    SHIELD_SVG,
    WASTELAND_SHIELD_SVG,
    applyBattleFxToDom,
} from '../src/visual/igs-ui/fx-battle.js';
import { getBattleTheme, getDialogThemeBattleFxStyleText } from '../src/visual/igs-ui/fx-battle-themes.js';
import { DIALOG_SKIN_WASTELAND_RUST, WASTELAND_HAZARD } from '../src/visual/igs-ui/dialog-theme-wasteland.js';
import { COMBAT_PANEL_STYLE_TEXT } from '../src/visual/igs-ui/combat-panel-style.js';
import { COMBAT_HIT_STYLE_TEXT as COMBAT_HIT_FX_STYLE_TEXT } from '../src/visual/igs-ui/combat-hit-fx-style.js';
import { WASTELAND_HOST } from '../src/visual/igs-ui/combat-vfx-themes.js';
import { renderCombatPanelHtml } from '../src/visual/igs-ui/combat-panel-render.js';

function createFxStageDom({ id = 'igs-overlay', combatTheme = '' } = {}) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
    const doc = dom.window.document;
    const root = doc.createElement('div');
    root.id = id;
    if (combatTheme) root.setAttribute('data-combat-theme', combatTheme);
    const motion = doc.createElement('div');
    motion.id = 'igs-stage-motion';
    const stage = doc.createElement('div');
    stage.id = 'igs-stage';
    const front = doc.createElement('div');
    front.id = 'igs-fx-front';
    motion.appendChild(stage);
    motion.appendChild(front);
    root.appendChild(motion);
    doc.body.appendChild(root);
    return { dom, doc, root };
}

test('M2.1 normalizeEnemyDisplayName & buildSurvivalCombatSetup decouple unit names from event titles', () => {
    assert.equal(normalizeEnemyDisplayName('灰皮腐狼群夜袭'), '灰皮腐狼王');
    assert.equal(normalizeEnemyDisplayName('饥饿狼群压境'), '灰皮腐狼王');
    assert.equal(normalizeEnemyDisplayName('荒原野狼突袭'), '灰皮腐狼王');

    assert.equal(normalizeEnemyDisplayName('游荡尸群围城'), '酸液巨尸');
    assert.equal(normalizeEnemyDisplayName('酸液感染者来袭'), '酸液巨尸');
    assert.equal(normalizeEnemyDisplayName('丧尸袭击'), '酸液巨尸');
    assert.equal(normalizeEnemyDisplayName('腐尸潮'), '酸液巨尸');

    // 具体兵种名保留，带事件后缀或纯队名清洗
    assert.equal(normalizeEnemyDisplayName('锈刀掠夺者'), '锈刀掠夺者');
    assert.equal(normalizeEnemyDisplayName('废土暴徒'), '废土暴徒');
    assert.equal(normalizeEnemyDisplayName('铁锈帮哨兵'), '铁锈帮哨兵');
    assert.equal(normalizeEnemyDisplayName('掠夺者夜袭', 'raid'), '锈刀掠夺者头目');
    assert.equal(normalizeEnemyDisplayName('荒原劫匪伏击', 'expedition'), '锈刀掠夺者头目');
    assert.equal(normalizeEnemyDisplayName('铁锈帮袭击', 'raid'), '铁锈帮突击手');
    assert.equal(normalizeEnemyDisplayName('铁锈帮掠夺队', 'raid'), '锈刀掠夺者头目');

    assert.equal(normalizeEnemyDisplayName('变异兽袭击'), '畸变荒原巨犬');
    assert.equal(normalizeEnemyDisplayName('畸变犬群压境'), '畸变荒原巨犬');
    assert.equal(normalizeEnemyDisplayName('荒原猎犬'), '畸变荒原巨犬');

    // 通用事件动词剥离
    assert.equal(normalizeEnemyDisplayName('沙尘游民夜袭'), '沙尘游民');
    assert.equal(normalizeEnemyDisplayName('机甲哨兵压境'), '机甲哨兵');

    // buildSurvivalCombatSetup：事件标题保留，主怪名解耦且群袭仍生成多怪小队
    const wolfSetup = buildSurvivalCombatSetup({
        kind: 'raid',
        encounterTitle: '腐狼群夜袭',
        enemyName: '腐狼群夜袭',
        enemyThreat: 22,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵' },
    });
    assert.equal(wolfSetup.start.encounter, '腐狼群夜袭');
    const wolfEnemies = wolfSetup.setup.units.filter((u) => u.side === 'enemy');
    assert.equal(wolfEnemies[0].name, '灰皮腐狼王');
    assert.equal(wolfEnemies[0].art, 'beast');
    assert.ok(wolfEnemies.length >= 2, 'group wolf title still spawns multi-enemy squad');

    const zombieSetup = buildSurvivalCombatSetup({
        kind: 'raid',
        encounterTitle: '游荡尸群压境',
        enemyName: '游荡尸群压境',
        enemyThreat: 24,
        protagonist: { id: 'lead', name: '林野', occupation: '退役工兵' },
    });
    const zombieEnemies = zombieSetup.setup.units.filter((u) => u.side === 'enemy');
    assert.equal(zombieEnemies[0].name, '酸液巨尸');
    assert.equal(zombieEnemies[0].art, 'undead');
    assert.ok(zombieEnemies.length >= 2, 'group zombie title still spawns multi-enemy squad');
});

test('M2.2 enemyArtKeyFor matches wasteland beasts, undead, and raiders accurately', () => {
    assert.equal(enemyArtKeyFor({ name: '灰皮腐狼王', tier: 'elite' }), 'beast');
    assert.equal(enemyArtKeyFor({ name: '畸变潜伏犬', tier: 'normal' }), 'beast');
    assert.equal(enemyArtKeyFor({ name: '畸变荒原巨犬', tier: 'elite' }), 'beast');
    assert.equal(enemyArtKeyFor({ name: '荒原猎犬头领', tier: 'elite' }), 'beast');
    assert.equal(enemyArtKeyFor({ name: '变异兽首领', tier: 'boss' }), 'beast');
    assert.equal(enemyArtKeyFor({ name: '荒原兽群', tier: 'normal' }), 'beast');
    assert.equal(enemyArtKeyFor({ name: '狼人斥候', tier: 'elite' }), 'werewolf');

    assert.equal(enemyArtKeyFor({ name: '酸液巨尸', tier: 'elite' }), 'undead');
    assert.equal(enemyArtKeyFor({ name: '酸液感染者', tier: 'normal' }), 'undead');
    assert.equal(enemyArtKeyFor({ name: '游荡行尸', tier: 'normal' }), 'undead');
    assert.equal(enemyArtKeyFor({ name: '狂暴丧尸王', tier: 'boss' }), 'undead');

    assert.equal(enemyArtKeyFor({ name: '锈刀掠夺者', tier: 'normal' }), 'grunt-m');
    assert.equal(enemyArtKeyFor({ name: '拾荒匪', tier: 'normal' }), 'grunt-m');
    assert.equal(enemyArtKeyFor({ name: '铁锈帮突击手', tier: 'normal' }), 'grunt-m');
    assert.equal(enemyArtKeyFor({ name: '废土枪手', tier: 'normal' }), 'grunt-m');
    assert.equal(enemyArtKeyFor({ name: '女劫匪', tier: 'normal' }), 'grunt-f');
    assert.equal(enemyArtKeyFor({ name: '锈刀掠夺者头目', tier: 'elite' }), 'chief-m');
});

test('M2.2 legacy wasteland-v2 recipes remain deterministic; host renders painted raiders and beasts', async () => {
    const names = ['锈刀掠夺者头目', '铁锈帮突击手', '铁锈帮哨兵', '废土纵火手', '女劫匪'];
    for (const name of names) {
        const r1 = buildWastelandRaiderRecipe(name, { tier: name.includes('头目') ? 'boss' : 'normal' });
        const r2 = buildWastelandRaiderRecipe(name, { tier: name.includes('头目') ? 'boss' : 'normal' });
        assert.deepEqual(r1, r2, `recipe for ${name} must be deterministic`);
        assert.equal(r1.kitId, 'wasteland-v2');
        const check = validateRecipeConstraints(WASTELAND_V2_MANIFEST, r1);
        assert.equal(check.ok, true, `recipe for ${name} must satisfy wasteland-v2 manifest constraints: ${JSON.stringify(check.conflicts)}`);
        assert.ok(r1.picks.base && r1.picks.outfit && r1.picks.hair && r1.picks.gear);
    }

    assert.equal(isMonsterEnemyArtKey('beast'), true);
    assert.equal(isMonsterEnemyArtKey('undead'), true);
    assert.equal(isMonsterEnemyArtKey('grunt-m'), false);
    assert.equal(isMonsterEnemyArtKey('chief-m'), false);

    // 验证废土主题下人类匪徒和野兽都不使用纸娃娃。
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
    const calls = [];
    const fakeSpriteProvider = {
        async resolveAsync(name, mood, ctx) {
            calls.push({ name, mood, ctx });
            return {
                ok: true,
                url: `data:image/png;base64,FAKE_${encodeURIComponent(name)}`,
            };
        },
        resolveSync() {
            return null;
        },
    };

    const host = createSurvivalCombatHost({
        global: dom.window,
        spriteProvider: fakeSpriteProvider,
    });

    try {
        // 1) 人类匪徒遭遇：面板应显示会话分配的专属 WebP。
        const raiderRes = await host.open({
            kind: 'raid',
            combatId: 'm2_raider_test',
            encounterTitle: '铁锈帮夜袭',
            enemyName: '铁锈帮夜袭',
            enemyThreat: 26,
            playerName: '林野',
            playerSurvivor: { id: 'lead', name: '林野', occupation: '退役工兵' },
        });
        assert.equal(raiderRes.ok, true);

        const hostEl = dom.window.document.getElementById(SURVIVAL_COMBAT_HOST_ID);
        assert.equal(hostEl.getAttribute('data-combat-theme'), 'wasteland');

        const raider = raiderRes.session.getMeta().setup.units.find(u => u.name === '铁锈帮突击手');
        assert.equal(raider.artMode, 'portrait');
        assert.equal(calls.some(c => c.name === raider.name), false);

        // Node 下素材为 file，面板安全策略只放行线上协议；此处验证会话与图库绑定。
        assert.ok(resolveSurvivalEnemyPortrait(raider).endsWith(`/survival-enemies/${raider.portraitId}.webp`));

        // 2) 野兽/怪物遭遇：不应为怪物调用人形 spriteProvider.resolveAsync
        calls.length = 0;
        const wolfRes = await host.open({
            kind: 'raid',
            combatId: 'm2_wolf_test',
            encounterTitle: '腐狼群夜袭',
            enemyName: '腐狼群夜袭',
            enemyThreat: 26,
            playerName: '林野',
            playerSurvivor: { id: 'lead', name: '林野', occupation: '退役工兵' },
        });
        assert.equal(wolfRes.ok, true);
        assert.equal(calls.some((c) => c.name === '灰皮腐狼王'), false, 'beast enemy must NOT stitch human sprite');
        assert.equal(calls.some((c) => c.name === '畸变潜伏犬'), false, 'flank beast must NOT stitch human sprite');
    } finally {
        host.destroy();
        dom.window.close();
    }
});

test('废土战斗使用骨白细线，非战斗界面借用的锈铁主题仍保留警示色', t => {
    const { dom, doc, root } = createFxStageDom();
    t.after(() => dom.window.close());
    const css = getDialogThemeBattleFxStyleText(DIALOG_SKIN_WASTELAND_RUST);
    assert.equal(getBattleTheme(DIALOG_SKIN_WASTELAND_RUST).accent, WASTELAND_HAZARD);
    assert.doesNotMatch(css, /#e3ae2f|repeating-linear-gradient|mask:/i);
    doc.head.appendChild(doc.createElement('style')).textContent = BATTLE_FX_STYLE_TEXT + css;
    applyBattleFxToDom(root, {
        identity: { messageId: 1, swipeId: 0, page: 0 },
        events: [{ type: 'encounter', at: 0, life: 1200, foe: '荒原拾荒贼' }],
    }, { worldview: 'apocalypse', schedule: fn => fn, clear: () => {} });
    const encounter = root.querySelector('.igs-fx-battle-encounter.is-apocalypse');
    const accent = () => dom.window.getComputedStyle(encounter).getPropertyValue('--igs-battle-accent');
    root.dataset.igsDialogSkin = DIALOG_SKIN_WASTELAND_RUST;
    assert.equal(accent(), '#eceae4');
    delete root.dataset.igsDialogSkin;
    assert.notEqual(accent(), '#eceae4');
});

test('M2.3 wasteland guard VFX uses dark-iron riveted riot shield while standard fantasy IGS keeps original shield', () => {
    const plan = {
        identity: { messageId: 1, swipeId: 0, page: 0 },
        totalMs: 1200,
        events: [
            { type: 'hit', at: 0, life: 900, result: 'guard', label: '格挡', attacker: '铁锈帮突击手', target: '林野', targetKind: 'player' },
        ],
    };

    // 生存废土容器：命中暗铁铆钉防爆盾
    const waste = createFxStageDom({ id: SURVIVAL_COMBAT_HOST_ID, combatTheme: 'wasteland' });
    try {
        const res = applyBattleFxToDom(waste.root, plan, {
            schedule: (fn) => fn,
            clear: () => {},
        });
        assert.equal(res.played, true);
        const shield = waste.root.querySelector('.igs-fx-battle-shield');
        assert.ok(shield, 'wasteland guard should render shield node');
        assert.ok(shield.classList.contains('is-wasteland'));
        assert.equal(shield.getAttribute('data-combat-theme'), 'wasteland');
        assert.ok(shield.innerHTML.includes('data-shield-theme="wasteland"'), 'wasteland shield must render riveted riot shield SVG');
        assert.equal(shield.innerHTML.includes('<polygon'), false, 'wasteland shield must not use hexagonal fantasy polygon');
    } finally {
        waste.dom.window.close();
    }

    // 普通奇幻 IGS 容器：完整保留原护盾 SVG 与类名
    const normal = createFxStageDom({ id: 'igs-overlay' });
    try {
        const res = applyBattleFxToDom(normal.root, plan, {
            schedule: (fn) => fn,
            clear: () => {},
        });
        assert.equal(res.played, true);
        const shield = normal.root.querySelector('.igs-fx-battle-shield');
        assert.ok(shield, 'standard guard should render shield node');
        assert.equal(shield.classList.contains('is-wasteland'), false);
        assert.ok(shield.innerHTML.includes('<polygon'), 'standard IGS guard must preserve original shield SVG');
        assert.equal(SHIELD_SVG.includes('<polygon'), true);
        assert.equal(WASTELAND_SHIELD_SVG.includes('data-shield-theme="wasteland"'), true);
    } finally {
        normal.dom.window.close();
    }

    assert.ok(BATTLE_FX_STYLE_TEXT.includes('.igs-fx-battle-shield.is-wasteland'));
    assert.equal(WASTELAND_HOST, '[data-combat-theme="wasteland"]');
    assert.ok(COMBAT_HIT_FX_STYLE_TEXT.includes(`${WASTELAND_HOST} #igs-combat-panel .igs-impact-burst.is-guard.waste-fx::before{animation:waste-parry`));
});

test('M2.4 hand fan spacing, escapeArmed inline dual buttons, and high-contrast lobby tier badge', () => {
    // 1) 手牌扇形间距：宽屏 <=5 张不再强制 -30px 重叠
    assert.equal(COMBAT_PANEL_STYLE_TEXT.includes('margin-left:min(-30px,'), false, 'must remove forced -30px wide-screen overlap');
    assert.ok(
        COMBAT_PANEL_STYLE_TEXT.includes('margin-left:min(10px,calc((100% - var(--fan-n,1) * var(--igs-card-w)) / max(1,var(--fan-n,2) - 1)))'),
        'hand fan margin-left should allow up to +10px spacing when cards fit',
    );
    assert.ok(
        COMBAT_PANEL_STYLE_TEXT.includes('.igs-combat-hand{--igs-card-w:clamp(108px,min(14.4cqh,8.8cqw),142px);padding:20px 12px 2px;}'),
        'wide-screen hand card width and horizontal padding should keep 5 cards cleanly separated at 1280px',
    );

    // 2) VS 难度徽章高对比度：深炭半透明底衬 + 暖金边框 + 亮米白粗字
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('#igs-combat-panel .igs-combat-lobby-tier{padding:2px 12px'));
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('rgba(16,19,25,.88)'));
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('rgba(218,176,104,.82)'));
    assert.ok(COMBAT_PANEL_STYLE_TEXT.includes('color:#f7f1e3'));

    // 3) escapeArmed 渲染内联「确认撤退」(.is-escape-armed) 与「继续战斗」(.is-escape-cancel) 双按钮
    const baseBattleView = {
        status: 'battle',
        encounter: '铁锈帮夜袭',
        battle: {
            turn: 1,
            heroId: 'hero',
            energy: 3,
            energyPerTurn: 3,
            canEndTurn: true,
            canEscape: true,
            piles: { draw: 5, discard: 0 },
            hand: [],
            allies: [{ id: 'hero', name: '林野', side: 'ally', alive: true, controlled: true, hp: 50, maxHp: 50, block: 0, statuses: [] }],
            enemies: [{ id: 'foe_1', name: '铁锈帮突击手', side: 'enemy', alive: true, hp: 40, maxHp: 40, block: 0, statuses: [] }],
            track: [],
            order: [],
        },
    };

    const unarmedHtml = renderCombatPanelHtml({ ...baseBattleView, escapeArmed: false });
    assert.ok(unarmedHtml.includes('data-combat-act="escape"'));
    assert.equal(unarmedHtml.includes('is-escape-armed'), false);
    assert.equal(unarmedHtml.includes('data-combat-act="escape-cancel"'), false);

    const armedHtml = renderCombatPanelHtml({ ...baseBattleView, escapeArmed: true });
    assert.ok(armedHtml.includes('class="igs-combat-btn is-icon is-escape-btn is-escape-armed"'), 'armed escape button must have .is-escape-armed');
    assert.ok(armedHtml.includes('data-combat-act="escape"'));
    assert.ok(armedHtml.includes('确认撤退'));
    assert.ok(armedHtml.includes('class="igs-combat-btn is-escape-cancel"'), 'armed state must render .is-escape-cancel button');
    assert.ok(armedHtml.includes('data-combat-act="escape-cancel"'));
    assert.ok(armedHtml.includes('继续战斗'));
});
