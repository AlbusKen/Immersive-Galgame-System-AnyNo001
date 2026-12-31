import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { applyAction, createBattle, legalActions } from '../src/combat/engine.js';
import { createCombatPanelController } from '../src/visual/igs-ui/combat-panel.js';
import { COMBAT_PANEL_STYLE_TEXT as css } from '../src/visual/igs-ui/combat-panel-style.js';
import { createSurvivalCombatHost } from '../src/visual/survival/survival-combat-host.js';

const modes = { 正常: {}, 二倍速: { fast: true }, 低画质: { low: true }, 减动: { reduced: true }, 原版: { original: true } };
const lunge = 'data-igs-lunge';
const back = 'data-igs-return';
const push = 'data-igs-combat-push';
const shake = 'data-igs-combat-shake';
const breathe = 'data-igs-combat-breathe';
const vignette = 'data-igs-combat-vignette';

function fixture(t, { original, low, reduced, fast, name = '重拳', amount = 32, hits = 1, hp = [500],
    enemySkill = '挥砍', breathing = () => true, foeMotionOf = () => 'beast' } = {}) {
    const { window } = new JSDOM('<div id="igs-overlay"></div>', { pretendToBeVisual: true });
    const doc = window.document;
    const get = selector => doc.querySelector(selector);
    const unit = id => get(`.igs-combat-unit[data-unit="${id}"]`);
    const overlay = get('#igs-overlay');
    if (low) overlay.dataset.igsQuality = 'low';
    const attack = { id: 'strike', name, type: 'attack', cost: 1, effects: [{ op: 'damage', target: hp.length > 1 ? 'all-enemies' : 'enemy', amount, hits }] };
    const hero = { id: 'hero', name: '主角', side: 'ally', kind: 'deck', speed: 100, maxHp: 500, deck: Array(10).fill(attack.id), catalog: { strike: attack } };
    const foes = hp.map((maxHp, i) => ({ id: `foe${i}`, name: `敌人${i}`, side: 'enemy', kind: 'skill', maxHp, speed: 100,
        skills: [{ id: 'hit', name: enemySkill, intent: 'attack', effects: [{ op: 'damage', amount: 30, target: 'enemy' }] }] }));
    const initial = createBattle({ rulesVersion: 7, controlledId: 'hero', units: [hero, ...foes] }, 11);
    assert.ok(initial.ok, JSON.stringify(initial.error));
    let battle = initial.state;
    const session = {
        state: () => ({ battle, status: battle.outcome ? 'ended' : 'battle', legal: legalActions(battle), survivalMode: !original }),
        act(action) {
            const r = applyAction(battle, action);
            if (r.ok) battle = r.state;
            return r;
        },
    };
    let now = 0, id = 0;
    const jobs = new Map(), sounds = [], attrs = [];
    const panel = createCombatPanelController(doc, {
        getSession: () => session, survivalFeedback: !original, reducedMotion: () => !!reduced, breathing, foeMotionOf,
        schedule(fn, ms) { jobs.set(++id, { at: now + ms, fn }); return id; },
        clear: key => jobs.delete(key), playSfx: key => sounds.push([now, key]),
    });
    t.after(() => { panel.close(); assert.equal(jobs.size, 0); window.close(); });
    assert.ok(panel.open(overlay).ok);
    const root = get('#igs-combat-panel');
    if (fast) assert.equal(panel.invoke('speed').speed, 2);
    const set = window.Element.prototype.setAttribute;
    window.Element.prototype.setAttribute = function (key, value) {
        if ([lunge, push, shake, vignette].includes(key)) attrs.push({ key, value, at: now, id: this.dataset.unit });
        return set.call(this, key, value);
    };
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
        panel.invoke('card', battle.piles.hero.hand[0]);
        const result = panel.invoke('target', 'foe0');
        assert.ok(result.ok, result.reason);
        return result;
    }
    return { window, root, get, unit, panel, jobs, sounds, play, advance, now: () => now, writes: key => attrs.filter(a => a.key === key) };
}

for (const [label, mode] of Object.entries(modes)) {
    const speed = mode.fast ? 2 : 1;
    const full = !mode.low && !mode.reduced;
    test(`${label}：近战对齐首击，回弹后清理，减动留声`, t => {
        const { unit, root, play, now, advance, sounds, writes } = fixture(t, mode);
        assert.equal(root.hasAttribute(breathe), full);
        play();
        if (!mode.reduced) {
            if (mode.low) advance(60);
            const hero = unit('hero');
            assert.equal(hero.getAttribute(lunge), mode.low ? 'short' : 'melee');
            assert.equal(hero.style.getPropertyValue('--igs-step-y'), '-0.80');
            const ms = parseFloat(hero.style.getPropertyValue('--igs-step-ms'));
            assert.equal(ms, mode.low ? 80 : 140);
            advance(ms / speed - 1);
            assert.equal(hero.hasAttribute(back), false);
            assert.equal(sounds.some(([, key]) => key === 'battle-hit'), false);
            advance(1);
            assert.equal(now(), 140 / speed);
            assert.ok(hero.hasAttribute(back));
            assert.ok(sounds.some(([at, key]) => at === now() && key === 'battle-hit'));
            advance((mode.low ? 90 : 210) / speed - 1);
            assert.ok(hero.hasAttribute(back));
            advance(1);
            assert.equal(hero.hasAttribute(lunge), false);
            assert.equal(hero.style.getPropertyValue('--igs-step-x'), '');
        }
        advance();
        for (const kind of ['battle-card', 'battle-hit', 'battle-impact-epic']) assert.ok(sounds.some(([, key]) => key === kind), kind);
        assert.equal(writes(lunge).length, mode.reduced ? 0 : 1);
        assert.equal(writes(push).length, full ? 1 : 0);
        assert.equal(writes(shake).length, full ? 1 : 0);
    });

    test(`${label}：群攻连打每段只推镜一次，与同波震屏一起释放`, t => {
        const { root, play, advance, writes, sounds } = fixture(t, { ...mode, hp: [500, 500], hits: 2 });
        const result = play();
        assert.deepEqual(result.events.filter(e => e.type === 'damage').map(e => e.strike), [1, 1, 2, 2]);
        advance();
        const impacts = sounds.filter(([, key]) => key === 'battle-impact-epic');
        assert.equal(impacts.length, 2);
        const times = key => writes(key).map(w => w.at);
        assert.deepEqual(times(shake), full ? impacts.map(([at]) => at) : []);
        assert.deepEqual(times(push), full ? [times(shake)[0]] : []);
        assert.equal(writes(vignette).length, full ? 2 : 0);
        assert.equal(root.hasAttribute(push), false);
        assert.equal(writes(lunge).length, mode.reduced ? 0 : 1);
    });

    test(`${label}：远程原地射击，沿用弹道和枪声`, t => {
        const { play, get, advance, writes, sounds } = fixture(t, { ...mode, name: '手枪射击', amount: 3 });
        play();
        assert.equal(!!get('.igs-combat-windup.is-shot'), full);
        advance();
        assert.ok(sounds.some(([, key]) => key === 'battle-gun'));
        assert.equal(writes(lunge).length, 0);
        assert.equal(writes(push).length, 0);
    });

    test(`${label}：敌人模板仅用于生存正常画质，自动行动命中前冲出`, t => {
        const calls = [];
        const { panel, advance, writes, sounds } = fixture(t, { ...mode, hp: [500, 500, 500],
            foeMotionOf(name) { calls.push(name); return { 敌人0: 'human', 敌人1: 'beast', 敌人2: 'mech' }[name]; } });
        assert.ok(panel.invoke('end-turn').ok);
        advance();
        assert.equal(calls.length, full && !mode.original ? 3 : 0);
        const hits = sounds.filter(([, key]) => key === 'battle-hit');
        assert.equal(hits.length, 3);
        if (mode.reduced) return assert.equal(writes(lunge).length, 0);
        const steps = writes(lunge);
        assert.equal(steps.length, 3);
        for (const [i, [at]] of hits.entries()) {
            const { id, value, at: start } = steps[i];
            assert.equal(value, mode.low ? 'short' : mode.original ? 'melee' : { foe0: 'human', foe1: 'beast', foe2: 'mech' }[id]);
            assert.equal(at - start, (mode.low ? 80 : 140) / speed);
        }
    });
}

test('呼吸只有一套且幅度在 1–2%，开关、倒地与溶解均生效', t => {
    let enabled = false;
    const { root, window, unit, panel, play, advance, get } = fixture(t, { hp: [15, 500], breathing: () => enabled });
    const style = window.document.createElement('style');
    style.textContent = css;
    window.document.head.append(style);
    const anim = id => window.getComputedStyle(unit(id).querySelector('.igs-combat-portrait :is(img,svg,.igs-combat-art)')).animation;
    assert.equal(root.hasAttribute(breathe), false);
    enabled = true;
    panel.refresh();
    assert.match(anim('foe0'), /igs-combat-breathe/);
    assert.equal(css.match(/@keyframes igs-combat-breathe/g).length, 1);
    const peak = css.match(/@keyframes igs-combat-breathe.*50%\{scale:([\d.]+) ([\d.]+)/);
    assert.ok(peak.slice(1).every(n => +n >= 1.01 && +n <= 1.02));
    assert.match(css, /@keyframes igs-combat-push.*scale:1\.03;/);
    play();
    advance(Infinity, () => unit('foe0').classList.contains('is-down'));
    assert.doesNotMatch(anim('foe0'), /igs-combat-breathe/);
    assert.match(anim('foe1'), /igs-combat-breathe/);
    advance(Infinity, () => get('.igs-ko-dissolve'));
    assert.doesNotMatch(anim('foe0'), /igs-combat-breathe/);
    assert.equal(unit('foe0').hasAttribute(lunge), false);
});

test('未知分类不按名字猜；远程敌人不触发扑咬', t => {
    for (const enemySkill of ['挥砍', '开火']) {
        const { panel, advance, writes } = fixture(t, { enemySkill, foeMotionOf: () => enemySkill === '开火' ? 'beast' : undefined });
        assert.ok(panel.invoke('end-turn').ok);
        advance();
        assert.deepEqual(writes(lunge).map(w => w.value), enemySkill === '开火' ? [] : ['melee']);
    }
});

test('重绘按进度续播呼吸、冲刺与回弹，关闭未落地的动作清掉全部计时', t => {
    const { window, panel, play, advance, unit, jobs } = fixture(t);
    // JSDOM 不执行样式动画，用逐节点的动画对象模拟浏览器换节点后进度归零。
    const animations = new WeakMap();
    window.Element.prototype.getAnimations = function () {
        if (!this.matches('.igs-combat-unit[data-unit="hero"]')) return [];
        if (!animations.has(this)) animations.set(this, new Map());
        const map = animations.get(this);
        const names = ['igs-combat-breathe'];
        if (this.hasAttribute(lunge)) names.push(this.hasAttribute(back) ? 'igs-step-back' : 'igs-step-in');
        return names.map(animationName => {
            if (!map.has(animationName)) map.set(animationName, { animationName, currentTime: 0, effect: { target: this } });
            return map.get(animationName);
        });
    };
    const hero = () => unit('hero');
    hero().getAnimations()[0].currentTime = 1240;
    play();
    assert.equal(hero().getAnimations()[0].currentTime, 1240);
    for (const isBack of [false, true]) {
        advance(50);
        const old = hero();
        old.getAnimations()[1].currentTime = 50;
        panel.refresh();
        assert.notEqual(hero(), old);
        assert.equal(hero().hasAttribute(back), isBack);
        assert.deepEqual(hero().getAnimations().map(a => a.currentTime), [1240, 50]);
        advance(isBack ? 160 : 90);
    }
    panel.refresh();
    assert.equal(hero().hasAttribute(lunge), false);
    assert.equal(hero().getAnimations().length, 1);
    advance();
    play();
    assert.ok(jobs.size && hero().hasAttribute(lunge));
    panel.close();
    assert.equal(jobs.size, 0);
});

test('重挂的同名特效不能认领单位动画的续播时间', t => {
    const { window, panel, play, advance, unit } = fixture(t);
    play();
    advance(140);
    const old = unit('foe0');
    const child = old.querySelector('.igs-combat-float');
    assert.ok(child);
    const animation = (target, currentTime) => ({ animationName: 'igs-battle-pulse', currentTime, effect: { target } });
    const own = animation(old, 37), fx = animation(child, 89);
    const next = animation(null, 0);
    child.getAnimations = () => [fx];
    // 先返回重挂的子节点，验证接回不依赖浏览器返回顺序。
    window.Element.prototype.getAnimations = function () {
        if (this === old) return [own, fx];
        if (!this.matches('.igs-combat-unit[data-unit="foe0"]')) return [];
        next.effect.target = this;
        return this.contains(child) ? [fx, next] : [next];
    };
    panel.refresh();
    assert.equal(child.parentNode, unit('foe0'));
    assert.equal(fx.currentTime, 89);
    assert.equal(next.currentTime, 37);
});

test('真实双击重绘：上一击的移除回调不会提前结束下一击同名后仰', t => {
    const { panel, play, advance, unit, sounds } = fixture(t, { hits: 2 });
    play();
    const react = () => unit('foe0').getAttributeNode('data-igs-combat-react');
    advance(140);
    panel.refresh();
    const first = react();
    assert.equal(first.value, 'heavy');
    advance(280);
    const second = react();
    assert.notEqual(second, first);
    assert.equal(second.value, first.value);
    assert.equal(sounds.filter(([, kind]) => kind === 'battle-hit').length, 2);
    advance(140);
    assert.equal(react(), second);
    advance();
    assert.equal(react(), null);
});

test('二倍速带动呼吸、冲刺和推镜，其他循环动画仍为原速', t => {
    const { root, panel } = fixture(t);
    const animations = ['igs-combat-breathe', 'igs-step-in', 'igs-combat-push', 'stripe'].map((animationName, i) => ({
        animationName, playbackRate: 1, effect: { getTiming: () => ({ iterations: i === 0 || i === 3 ? Infinity : 1 }) },
    }));
    root.getAnimations = () => animations;
    panel.invoke('speed');
    assert.deepEqual(animations.map(a => a.playbackRate), [2, 2, 2, 1]);
    panel.invoke('speed');
    assert.ok(animations.every(a => a.playbackRate === 1));
});

test('生存宿主按分配的变异体立绘归入扑咬，不按敌方名称猜', async t => {
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    const host = createSurvivalCombatHost({ global: window });
    t.after(() => { host.destroy(); window.close(); });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { controller } = await host.open({ autoStart: true, combatId: 'p3Monster',
        enemyList: ['enemy-acid-ghoul', 'enemy-rogue-drone', 'enemy-scav-knife'].map((portraitId, i) => ({ name: `foe${i}`, portraitId })) });
    assert.ok(controller.invoke('end-turn').ok);
    const foe = () => window.document.querySelector('.igs-combat-unit[data-unit="foe_1"]');
    for (let i = 0; i < 500 && !foe().hasAttribute(lunge); i++) t.mock.timers.tick(20);
    assert.equal(foe().getAttribute(lunge), 'beast');
});
