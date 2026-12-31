import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createBattle, applyAction, legalActions } from '../src/combat/engine.js';
import { createCombatPanelController } from '../src/visual/igs-ui/combat-panel.js';
import { COMBAT_KO_FALL_STYLE_TEXT, KO_FALL_MOTION_DELAY_MS, KO_DISSOLVE_MS, koFallMs } from '../src/visual/igs-ui/combat-ko-fall.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';
import { playBattleSfx } from '../src/visual/igs-ui/fx-battle-sfx.js';

const noise = new URL('../assets/survival-camp/noise-gray.webp', import.meta.url).href;
const modes = { 正常: {}, 二倍速: { fast: true }, 低画质: { low: true }, 减动: { reduced: true }, 原版: { original: true } };
const foe = '[data-unit="foe0"].igs-combat-unit';
const exit = '.igs-ko-dissolve';
const title = '.igs-combat-result-title';
const finish = '[data-combat-act="finish"]';
const flip = '[data-combat-act="flip"]';

// 战斗数据和落点均由引擎给出，只有战利品和战报接口由宿主夹具提供。
function fixture(t, { fast, low, reduced, original, registered, overkill = false, hits = 1, amount = 90, hp = [60, 500], heroHp = 200 } = {}) {
    const { window } = new JSDOM(`<style>${COMBAT_KO_FALL_STYLE_TEXT}</style><div id="igs-overlay"></div>`, { pretendToBeVisual: true });
    const doc = window.document;
    const get = selector => doc.querySelector(selector);
    const overlay = get('#igs-overlay');
    if (low) overlay.dataset.igsQuality = 'low';
    const attack = { id: 'shot', name: '攻击', type: 'attack', cost: 1, effects: [{ op: 'damage', target: 'all-enemies', amount, hits }] };
    const hero = { id: 'hero', name: '主角', side: 'ally', kind: 'deck', speed: 100, maxHp: heroHp,
        deck: Array(10).fill(attack.id), catalog: { shot: attack } };
    const enemies = hp.map((maxHp, i) => ({ id: `foe${i}`, name: ['腐狼', '机兵', '枪手'][i], side: 'enemy', kind: 'skill', maxHp, speed: 100,
        skills: [{ id: 'hit', name: '重击', intent: 'attack', effects: [{ op: 'damage', amount: 30, target: 'enemy' }] }] }));
    const initial = createBattle({ rulesVersion: 7, controlledId: 'hero', canEscape: true, overkill, units: [hero, ...enemies] }, 11);
    assert.ok(initial.ok, JSON.stringify(initial.error));
    let battle = initial.state;
    const loot = { status: 'ready', set: 1, flips: 1, cards: [0, 1, 2].map(position => ({ position })) };
    const calls = [];
    const session = {
        state: () => ({ status: battle.outcome ? 'ended' : 'battle', battle, legal: legalActions(battle), survivalMode: !original,
            flip: battle.outcome === 'victory' ? loot : null }),
        act(action) {
            const result = applyAction(battle, action);
            if (result.ok) battle = result.state;
            return result;
        },
        autoPlay: () => session.act({ type: 'play', inst: battle.piles.hero.hand[0] }),
        flip(position) { calls.push(position); loot.done = true; return { ok: true }; },
        finish() { calls.push('finish'); return { ok: true }; },
    };
    let now = 0, id = 0;
    const jobs = new Map(), sounds = [];
    const panel = createCombatPanelController(doc, {
        getSession: () => session, reducedMotion: () => !!reduced, isRegisteredCharacter: () => !!registered,
        ...(!original && { survivalFeedback: true, koNoise: noise,
            creatureVoiceOf: name => ({ 腐狼: { size: 'medium', kind: 'growl' }, 机兵: { size: 'small', kind: 'mech' } })[name] }),
        schedule(fn, ms) { jobs.set(++id, { at: now + ms, fn }); return id; },
        clear: key => jobs.delete(key), playSfx: key => sounds.push([now, key]),
    });
    t.after(() => { panel.close(); assert.equal(jobs.size, 0); window.close(); });
    assert.ok(panel.open(overlay).ok);
    if (fast) assert.equal(panel.invoke('speed').speed, 2);
    function advance(ms = Infinity, until) {
        const end = now + ms;
        let count = 0;
        while (jobs.size) {
            assert.ok(++count < 800);
            const [key, job] = [...jobs].sort((a, b) => a[1].at - b[1].at)[0];
            if (job.at > end) break;
            jobs.delete(key);
            now = job.at;
            job.fn();
            if (until?.()) return;
        }
        if (Number.isFinite(end)) now = end;
        if (until) assert.ok(until(), '演出未抵达');
    }
    function play() {
        const inst = battle.piles.hero.hand[0];
        panel.invoke('card', inst);
        const result = panel.invoke('card', inst);
        assert.ok(result.ok, JSON.stringify(result));
        return result;
    }
    return { get, panel, jobs, sounds, advance, play, calls, session, overlay,
        visible: () => window.getComputedStyle(get(foe)).visibility,
        cards: () => doc.querySelectorAll('.igs-combat-loot-card').length };
}

for (const [label, mode] of Object.entries(modes)) {
    const speed = mode.fast ? 2 : 1;
    test(`${label}：先倒下再退场，重绘不重启，不残留`, t => {
        const { get, panel, advance, play, visible, sounds } = fixture(t, mode);
        assert.equal(get('#igs-ko-noise')?.getAttribute('href') || '', mode.low || mode.reduced || mode.original ? '' : noise);
        play();
        if (!mode.reduced && !mode.original) {
            advance(Infinity, () => get('[data-igs-ko-tone]'));
            assert.equal(visible(), 'visible');
            panel.refresh();
            advance(KO_FALL_MOTION_DELAY_MS / speed);
            assert.equal(get(foe).dataset.igsKoMove, 'tremble');
            advance(koFallMs('tremble') / speed - 1);
            assert.equal(get(exit), null);
            advance(1);
            const node = get(exit);
            assert.ok(node);
            assert.equal(get('[data-igs-ko-move]'), null);
            assert.equal(node.classList.contains('is-fade'), !!mode.low);
            assert.equal(node.dataset.step, mode.low ? undefined : '0');
            advance(160 / speed);
            panel.refresh();
            assert.equal(get(exit), node);
            assert.equal(node.dataset.step, mode.low ? undefined : '2');
            advance((KO_DISSOLVE_MS - 160) / speed - 1);
            assert.equal(get(exit), node);
            assert.equal(node.dataset.step, mode.low ? undefined : '5');
            advance(1);
        } else {
            advance(Infinity, () => sounds.some(([, k]) => k === 'battle-ko-tremble'));
            assert.equal(!!get('[data-igs-ko-tone]'), !!mode.original);
            assert.equal(get(exit), null);
            advance(1600);
            assert.equal(get(exit), null);
        }
        advance();
        assert.equal(sounds.filter(([, k]) => k === 'battle-ko-tremble').length, 1);
        assert.equal(get(exit), null);
        panel.refresh();
        assert.equal(visible(), mode.original ? 'visible' : 'hidden');
    });

    test(`${label}：群攻连击逐单位节流，人类不叠加`, t => {
        const { play, sounds, advance } = fixture(t, { ...mode, amount: 10, hits: 3, hp: [500, 500, 500] });
        const cries = () => sounds.map(([, k]) => k).filter(k => k.startsWith('creature-')).sort();
        assert.equal(play().events.filter(e => e.type === 'damage').length, 9);
        advance();
        const expected = mode.original ? [] : ['creature-hurt-medium', 'creature-hurt-small-mech'];
        assert.deepEqual(cries(), expected);
        play();
        advance();
        assert.deepEqual(cries(), [...expected, ...expected].sort());
    });

    test(`${label}：结算标题、逐张显牌、交互和发送`, async t => {
        const { panel, get, play, cards, advance, calls, jobs, sounds } = fixture(t, { ...mode, hp: [60] });
        play();
        if (!get(title)) advance(Infinity, () => get(title));
        assert.ok(get(title));
        if (!mode.reduced && !mode.original) {
            advance(600 / speed - 1);
            panel.refresh();
            assert.equal(get('.igs-combat-result-team,.igs-combat-loot'), null);
            assert.equal(panel.invoke('finish').reason, 'combat-busy');
            advance(1);
            for (const count of [1, 2]) {
                assert.equal(cards(), count);
                assert.equal(get(finish), null);
                assert.equal(get(flip), null);
                assert.equal(panel.invoke('flip', '0').reason, 'combat-busy');
                advance(100 / speed);
            }
        }
        assert.deepEqual(calls, []);
        assert.equal(cards(), 3);
        assert.ok(get(flip));
        advance();
        assert.equal(sounds.filter(([, k]) => k === 'battle-win').length, 1);
        assert.ok((await panel.invoke('flip', '0')).ok);
        assert.ok(get(finish));
        assert.ok((await panel.invoke('finish')).ok);
        assert.deepEqual(calls, [0, 'finish']);
        assert.equal(jobs.size, 0);
    });
}

test('鞭尸延后：登记敌人跪落，最后一张纹理退完才换结算', t => {
    const { get, play, advance, sounds, session } = fixture(t, { overkill: true, hp: [60], registered: true });
    play();
    assert.equal(session.state().status, 'battle');
    advance(Infinity, () => get('[data-igs-ko-tone="yield"]'));
    advance(KO_FALL_MOTION_DELAY_MS + koFallMs('yield'));
    assert.ok(get(exit));
    advance(KO_DISSOLVE_MS - 1);
    assert.equal(get(title), null);
    advance();
    assert.ok(get(title));
    assert.equal(sounds.filter(([, k]) => k === 'battle-ko-yield').length, 1);
});

test('三敌同倒共用两张纹理；关闭清掉溶解与标题时钟，重开不吃上一场计时', t => {
    const { panel, play, get, advance, jobs, overlay } = fixture(t, { hp: [60, 60, 60] });
    play();
    advance(Infinity, () => get(exit));
    advance(1);
    assert.equal(get('#igs-combat-panel').querySelectorAll(exit).length, 2);
    panel.close();
    assert.equal(jobs.size, 0);
    assert.ok(panel.open(overlay).ok);
    assert.equal(get(exit), null);
    assert.ok(get(title));
    advance(500);
    panel.close();
    assert.equal(jobs.size, 0);
    panel.open(overlay);
    advance(599);
    assert.equal(get(flip), null);
    advance(201);
    assert.ok(get(flip));
});

test('快速结算与败北、撤退无奖励路径：不提前发送也不锁死', async t => {
    for (const [action, outcome] of [['auto', 'victory'], ['end-turn', 'defeat'], ['escape', 'escape']]) {
        const { panel, get, advance, session } = fixture(t, { hp: [60], heroHp: 10 });
        if (action === 'escape') panel.invoke('escape');
        const result = await panel.invoke(action);
        assert.ok(result.ok, `${action}: ${result.reason}`);
        assert.equal(session.state().battle.outcome, outcome);
        if (!get(title)) advance(Infinity, () => get(title));
        assert.equal(get(finish), null);
        advance();
        assert.ok(get(finish));
    }
});

test('生存宿主：按实际分配的立绘选择合成配方，减动保留叫声', async t => {
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    const sounds = [];
    const host = createSurvivalCombatHost({ global: window, playSfx: key => sounds.push(key) });
    t.after(() => { host.destroy(); window.close(); });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { controller } = await host.open({ autoStart: true, combatId: 'p2Monster',
        enemyList: ['enemy-acid-ghoul', 'enemy-rogue-drone', 'enemy-scav-knife'].map((portraitId, i) => ({ name: `敌兵${i}`, portraitId })),
        combatBridge: { allInjectedCards: Array.from({ length: 4 }, (_, i) => ({ id: `gun${i}`, name: '手枪', type: 'attack', copies: 3,
            cost: 0, effects: [{ op: 'damage', amount: 50, target: 'all-enemies' }] })) } });
    const card = [...window.document.querySelectorAll('[data-combat-act=card]')].find(n => n.textContent.includes('手枪'));
    assert.ok(card);
    controller.invoke('card', card.dataset.combatId);
    assert.ok(controller.invoke('target', 'foe_1').ok);
    for (let i = 0; i < 120; i++) t.mock.timers.tick(50);
    const cries = sounds.filter(k => k.startsWith('creature-')).sort();
    assert.deepEqual(cries, ['creature-hurt-medium-groan', 'creature-hurt-medium-mech']);
    for (const key of cries) {
        const sound = playBattleSfx(key, { enabled: true, volume: .4 }, { audioScheduler: config => config });
        assert.ok(sound.partials.length);
        assert.equal(sound.volume, .4);
    }
});
