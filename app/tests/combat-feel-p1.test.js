import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { applyAction, createBattle, legalActions } from '../src/combat/engine.js';
import { buildSurvivalCombatSetup } from '../src/survival/survival-combat-session.js';
import { createCombatPanelController } from '../src/visual/igs-ui/combat-panel.js';

const effects = [
    { op: 'damage', amount: 28, target: 'enemy' }, { op: 'radiance', amount: 2 },
    { op: 'status', status: 'weak', stacks: 2, target: 'enemy' },
];
function setup(ops, foes) {
    const card = { id: 'strike', name: '重击', type: 'attack', cost: 1, rarity: 'rare', effects: ops };
    const hero = { id: 'hero', name: '主角', side: 'ally', kind: 'deck', maxHp: 200, speed: 100,
        deck: Array(10).fill(card.id), catalog: { strike: card } };
    const enemies = Array.from({ length: foes }, (_, i) => ({
        id: `foe${i}`, name: `敌人${i}`, side: 'enemy', kind: 'skill', maxHp: 500, speed: 100,
        skills: ['手刀', '重锤'].map((name, n) => ({ id: `hit${n}`, name, intent: 'attack', effects: [{ op: 'damage', amount: 10 + n * 10, target: 'enemy' }] })),
        passives: [{ id: 'shield', name: '护甲', trigger: 'battle-start', effects: [{ op: 'block', amount: 6 }] }],
    }));
    return { rulesVersion: 7, controlledId: hero.id, units: [hero, ...enemies] };
}

// 仅替换计时器和布局度量。牌、意图、费用与落点事件全部来自引擎。
function fixture(t, { fast, reduced, low, original, ops = effects, foes = 1, input } = {}) {
    const dom = new JSDOM('<div id="igs-overlay"></div>', { pretendToBeVisual: true });
    const doc = dom.window.document;
    const get = selector => doc.querySelector(selector);
    const overlay = get('#igs-overlay');
    if (low) overlay.dataset.igsQuality = 'low';
    const initial = createBattle(input || setup(ops, foes), 11);
    assert.ok(initial.ok, JSON.stringify(initial.error));
    let battle = initial.state;
    const session = {
        state: () => ({ status: 'battle', survivalMode: !original, battle, legal: legalActions(battle) }),
        act(action) {
            const r = applyAction(battle, action);
            if (r.ok) battle = r.state;
            return r;
        },
    };
    const jobs = new Map();
    const sounds = [];
    const shakes = [];
    const holds = [];
    let now = 0;
    let id = 0;
    const panel = createCombatPanelController(doc, {
        getSession: () => session, reducedMotion: () => !!reduced,
        ...(!original && { survivalFeedback: true }),
        schedule(fn, ms) { jobs.set(++id, { at: now + ms, fn }); return id; },
        clear: key => jobs.delete(key), playSfx: key => sounds.push([now, key]),
    });
    t.after(() => { panel.close(); dom.window.close(); });
    assert.ok(panel.open(overlay).ok);
    if (fast) assert.equal(panel.invoke('speed').speed, 2);
    const root = get('#igs-combat-panel');
    const set = root.setAttribute.bind(root);
    root.setAttribute = (key, value) => {
        if (key === 'data-igs-combat-shake') shakes.push(now);
        if (key === 'data-igs-combat-hold') holds.push(now);
        set(key, value);
    };
    function advance(ms = Infinity, until = null) {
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
        if (until) assert.ok(until(), '等待的演出没有到达');
    }
    function play() {
        const inst = battle.piles[battle.controlledId].hand[0];
        panel.invoke('card', inst);
        const result = panel.invoke('card', inst);
        assert.ok(result.ok, JSON.stringify(result.error || result.reason));
        return result;
    }
    const energy = () => Number(get('.igs-combat-energy-orb b').textContent);
    const intent = () => get('.igs-combat-intent-name').textContent;
    const damage = () => get('.igs-combat-intent-value').textContent;
    const banner = () => get('.igs-combat-turn-banner');
    return { panel, session, root, get, jobs, doc, overlay, play, sounds, holds, shakes, advance, energy, intent, damage, banner };
}

for (const mode of [{}, { fast: true }, { low: true }, { reduced: true }, { original: true }]) {
    const label = mode.original ? '原版' : mode.low ? '低画质' : mode.reduced ? '减动' : mode.fast ? '二倍速' : '正常';
    const duration = mode.fast ? 340 : 680;
    test(`${label}：回合交接、意图和能量逐段落笔`, t => {
        const { panel, session, get, play, advance, energy, intent, damage, banner } = fixture(t, { ...mode, foes: 2,
            ops: [{ op: 'damage', amount: 8, target: 'all-enemies' }] });
        const initial = energy();
        play();
        assert.equal(energy(), initial);
        advance();
        assert.equal(energy(), initial - 1);
        const old = intent();
        const r = panel.invoke('end-turn');
        assert.ok(r.ok);
        const state = session.state().battle;
        const next = state.units.foe0.skills.find(x => x.id === state.intents.foe0.skillId).name;
        assert.notEqual(old, next);
        assert.equal(intent(), old);
        assert.equal(energy(), initial - 1);
        assert.equal(get('.igs-combat-field').dataset.turn, '1');
        if (mode.original) assert.equal(banner(), null);
        else {
            assert.equal(banner().textContent, '敌方行动');
            assert.equal(banner().classList.contains('is-slide'), !mode.reduced && !mode.low);
            assert.equal(banner().classList.contains('is-fade'), !!mode.reduced);
        }
        advance(100);
        assert.equal(intent(), old);
        advance(Infinity, () => intent() !== old);
        assert.equal(intent(), next);
        assert.equal(damage(), '20');
        assert.equal(energy(), initial - 1);
        assert.equal(get('.igs-combat-field').dataset.turn, '1');
        advance(Infinity, () => get('.igs-combat-field').dataset.turn === '2');
        assert.equal(get('.igs-combat-round').textContent, '第 2 回合');
        assert.equal(energy(), state.units.hero.energy);
        if (!mode.original) {
            assert.equal(banner().textContent, '第 2 回合');
            advance(duration - 1);
            assert.ok(banner());
            advance(1);
        }
        assert.equal(banner(), null);
        advance();
    });

    test(`${label}：连打保持破盾与状态节点，快照不越过队列，关闭不留旧值`, t => {
        const { panel, session, get, overlay, jobs, play, advance, energy, damage } = fixture(t, mode);
        const initial = energy();
        const old = damage();
        const result = play();
        assert.ok(result.events.some(e => e.type === 'damage' && e.blocked === 6));
        assert.equal(energy(), initial);
        assert.equal(damage(), old);
        assert.equal(get('[data-res="radiance"]'), null);
        advance(Infinity, () => energy() === initial - 1);
        assert.notEqual(damage(), old);
        assert.equal(get('[data-res="radiance"] b').textContent, '2');
        const shield = get('.igs-shield-break');
        const status = get('.igs-status-fx');
        if (mode.original || mode.reduced) assert.equal(get('.igs-combat-pulse'), null);
        else assert.ok(get('.igs-combat-pulse.is-status'));
        if (!mode.reduced) assert.ok(shield && status);
        play();
        play();
        assert.equal(get('.igs-shield-break'), shield);
        assert.equal(get('.igs-status-fx'), status);
        assert.equal(energy(), initial - 1);
        assert.equal(get('[data-res="radiance"] b').textContent, '2');
        advance(Infinity, () => energy() === initial - 2);
        assert.equal(get('[data-res="radiance"] b').textContent, '4');
        advance();
        const hero = session.state().battle.units.hero;
        assert.equal(hero.energy, initial - 3);
        assert.equal(energy(), hero.energy);
        assert.equal(get('[data-res="radiance"] b').textContent, String(hero.res.radiance));
        assert.equal(get('.igs-combat-pulse,.igs-shield-break,.igs-status-fx'), null);
        assert.ok(panel.invoke('end-turn').ok);
        panel.close();
        assert.equal(jobs.size, 0);
        panel.open(overlay);
        assert.equal(energy(), session.state().battle.units.hero.energy);
        assert.equal(get('.igs-combat-field').dataset.turn, '2');
    });

    test(`${label}：双目标双段每波只落一次主冲击`, t => {
        const { play, sounds, holds, shakes, advance } = fixture(t, { ...mode, foes: 2,
            ops: [{ op: 'damage', amount: 32, hits: 2, target: 'all-enemies' }] });
        const result = play();
        assert.deepEqual(result.events.filter(e => e.type === 'damage').map(e => e.strike), [1, 1, 2, 2]);
        advance();
        const hits = sounds.filter(([, key]) => key === 'battle-hit');
        assert.equal(hits.length, 2);
        assert.equal(hits[1][0] - hits[0][0], mode.fast ? 140 : 280);
        const impacts = sounds.filter(([, key]) => key.startsWith('battle-impact-'));
        assert.deepEqual(impacts.map(([, key]) => key), ['battle-impact-epic', 'battle-impact-epic']);
        assert.equal(shakes.length, mode.low || mode.reduced ? 0 : 2);
        assert.deepEqual(holds, mode.reduced ? [] : hits.map(([time]) => time));
    });

    test(`${label}：触屏与鼠标拖牌弧线、取消清理`, t => {
        const { doc, get, root, panel } = fixture(t, mode);
        const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
        get('.igs-combat-fx').getBoundingClientRect = () => rect(0, 0, 900, 600);
        doc.elementFromPoint = () => get('[data-unit="foe0"].igs-combat-unit');
        for (const pointerType of ['mouse', 'touch']) {
            const card = get('[data-combat-act="card"]');
            card.getBoundingClientRect = () => rect(360, 420, 110, 160);
            const pointer = (el, type, x, y) => el.dispatchEvent(new doc.defaultView.PointerEvent(type,
                { pointerType, pointerId: 7, isPrimary: true, bubbles: true, clientX: x, clientY: y }));
            pointer(card, 'pointerdown', 400, 480);
            pointer(root, 'pointermove', 520, 120);
            const arc = get('.igs-combat-aim');
            const ghost = get('.is-flying.is-held');
            assert.ok(ghost);
            if (mode.original) assert.equal(arc, null);
            else {
                assert.match(arc.querySelector('path').getAttribute('d'), /Q.*520,120$/);
                assert.equal(arc.classList.contains('is-flowing'), !mode.low && !mode.reduced);
                assert.notEqual(ghost.style.translate, '120px -360px');
                const checkArc = (x, y, rightEdge) => {
                    const [tx, ty] = ghost.style.translate.split(' ').map(parseFloat);
                    const [sx, sy, qx, qy, ex, ey] = arc.querySelector('path').getAttribute('d')
                        .match(/-?\d+(?:\.\d+)?/g).map(Number);
                    // 原牌 (360,420)，尺寸 110×160；缩放和弧线都以朝向指针的一侧为锚点。
                    assert.equal(ghost.style.transformOrigin, rightEdge ? '100% 50%' : '0% 50%');
                    assert.deepEqual([sx, sy], [(rightEdge ? 470 : 360) + tx, 500 + ty]);
                    assert.deepEqual([ex, ey], [x, y]);
                    assert.ok(rightEdge ? sx < qx && qx <= x : sx > qx && qx >= x);
                    assert.ok((qy - sy) * (y - qy) >= 0);
                    return [sx, sy];
                };
                const start = checkArc(520, 120, true);
                pointer(root, 'pointermove', 240, 180);
                assert.notDeepEqual(checkArc(240, 180, false), start);
            }
            pointer(root, 'pointercancel', 520, 120);
            assert.equal(get('.igs-combat-aim,.is-flying.is-held'), null);
            assert.equal(panel.view().selected, null);
        }
    });

    test(`${label}：获得格挡、能量变化及指令回执均为短脉冲`, t => {
        const { play, get, advance, energy } = fixture(t, { ...mode, ops: [{ op: 'block', amount: 5 }] });
        const before = energy();
        play();
        assert.equal(get('.is-controlled .igs-combat-block'), null);
        advance(Infinity, () => energy() !== before);
        assert.equal(get('.is-controlled .igs-combat-block')?.textContent, '5');
        const enabled = !mode.reduced && !mode.original;
        assert.equal(!!get('.igs-combat-pulse.is-energy'), enabled);
        assert.equal(!!get('.igs-combat-pulse.is-block'), enabled);
        advance(mode.fast ? 150 : 300);
        assert.equal(get('.igs-combat-pulse'), null);
        const { setup: input } = buildSurvivalCombatSetup({ combatId: 'receipt', enemyThreat: 24,
            protagonist: { name: '队长', occupation: '拾荒木工' }, allies: [{ id: 'a', name: '小林', status: 'member',
                abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }] });
        const ally = fixture(t, { ...mode, input });
        const hand = ally.get('.igs-combat-hand');
        if (!mode.original) {
            assert.ok(ally.panel.invoke('ally-order', 'offense').ok);
            assert.equal(ally.get('.igs-combat-hand'), hand);
            assert.equal(!!ally.get('.igs-ally-plan .is-order'), enabled);
            ally.advance(300);
            assert.equal(ally.get('.igs-combat-pulse'), null);
        }
    });
}
