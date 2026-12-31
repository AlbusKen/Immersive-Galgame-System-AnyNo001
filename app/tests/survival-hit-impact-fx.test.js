import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import sharp from 'sharp';
import { combatHitMarks } from '../src/visual/igs-ui/combat-panel-model.js';
import { reactUnit, showHeavyBurst, showHitFloats, showRarityFx } from '../src/visual/igs-ui/combat-hit-fx.js';
import { showImpactBurst, showShieldBreak, showStatusFx } from '../src/visual/igs-ui/combat-impact-fx.js';
import { WASTELAND_FX } from '../src/visual/igs-ui/combat-vfx-themes.js';

function scene(t, theme = 'wasteland') {
    const dom = new JSDOM(`<main data-combat-theme="${theme}"><div id="igs-combat-panel">
        <div class="igs-combat-unit" data-unit="a" data-igs-lunge="melee" style="--igs-step-x:-.6;--igs-step-y:.8"></div>
        <div class="igs-combat-unit" data-unit="b" data-side="enemy"><div class="igs-combat-portrait"><img></div>
        <span class="igs-combat-block" aria-label="格挡 14"><svg></svg>14</span><span class="igs-combat-hp-value">60/100</span></div>
    </div></main>`);
    t.after(() => dom.window.close());
    const { document: doc, Element, HTMLElement } = dom.window;
    const unit = doc.querySelector('[data-unit="b"]');
    const animations = [];
    const jobs = [];
    Element.prototype.animate = function (frames, timing) {
        const a = { el: this, frames, ...timing, cancel() { this.cancelled = true; } };
        animations.push(a);
        return a;
    };
    Element.prototype.getBoundingClientRect = () => assert.fail('不得增加布局度量');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { get: () => assert.fail('不得强制回流') });
    const schedule = (fn, ms) => jobs.push({ fn, ms });
    return { doc, unit, animations, jobs, schedule };
}

for (const [amount, rank, hold] of [[4, 0, 60], [12, 1, 80], [24, 2, 100]]) {
    test(`废土实伤 ${amount}：白闪、冻结 ${hold}ms、定向回弹、整波震屏与重击暗角`, t => {
        const { doc, unit, animations, jobs, schedule } = scene(t);
        const marks = [{ kind: 'damage', amount }];
        const rarity = { unitId: 'a', rank: 3, color: '#fff', floatScale: 1.5 };
        showHitFloats(doc, unit, marks, { schedule, rarity });
        assert.equal(reactUnit(unit, marks, { schedule }), '');
        assert.deepEqual(showHeavyBurst(doc, unit, rank, { schedule }), []);
        assert.deepEqual(showRarityFx(doc, unit, rarity, 'hit', { schedule }), []);
        assert.equal(animations[0].duration, 16);
        assert.equal(animations[0].el.tagName, 'IMG');
        assert.equal(animations[1].delay, hold);
        assert.match(animations[1].frames[1].translate, /^-[\d.]+px [\d.]+px$/);
        assert.equal(animations[1].frames.at(-1).translate, '0px 0px');
        assert.equal(animations[2].duration, 220);
        assert.equal(animations[3]?.pseudoElement, rank ? '::after' : undefined);
        assert.equal(doc.querySelectorAll('[data-waste-stop]').length, 2);
        for (const form of ['slash', 'blunt', 'gun', 'blast']) {
            const [burst] = showImpactBurst(doc, unit, { form }, { schedule });
            assert.ok(burst.classList.contains(`is-${form}`));
            assert.equal(burst.style.getPropertyValue('--release'), `${hold}ms`);
            assert.equal(burst.querySelectorAll('.vfx-mote').length, 3 + rank);
        }
        jobs.filter(j => j.ms === hold).forEach(j => j.fn());
        assert.equal(doc.querySelector('[data-waste-stop]'), null);
        jobs.filter(j => j.ms > hold).forEach(j => j.fn());
        assert.equal(doc.querySelector('.waste-fx,.igs-combat-float'), null);
    });
}

test('部分吸收：引擎事件给出破盾和实伤；偏折、碎裂先于穿透命中，恰好打空时不伪造掉血', t => {
    const { doc, unit, schedule, animations } = scene(t);
    const marksFor = hpLoss => combatHitMarks([{ type: 'damage', target: 'b', blocked: 6, hpLoss }], { units: { b: { block: 6 } } })[0].marks;
    const marks = marksFor(4);
    assert.deepEqual(marks.map(m => m.kind), ['shield-break', 'damage']);
    const floats = showHitFloats(doc, unit, marks, { schedule });
    const [hit] = showImpactBurst(doc, unit, { form: 'gun' }, { schedule });
    const [shield] = showShieldBreak(doc, unit, { schedule });
    assert.deepEqual(floats.map(el => el.textContent), ['破盾 6', '-4']);
    assert.equal(shield.querySelectorAll('.waste-shard').length, 5);
    assert.equal(shield.querySelectorAll('.sb-glint').length, 5);
    assert.equal(animations[0].delay, 100);
    assert.equal(hit.style.getPropertyValue('--release'), '160ms');
    assert.equal(showHitFloats(doc, unit, marksFor(0), { schedule }).length, 1);
    assert.equal(animations.filter(a => a.duration === 16).length, 1);
    const [parry] = showImpactBurst(doc, unit, { kind: 'guard' }, { schedule });
    assert.equal(parry.querySelectorAll('.sb-glint').length, 5);
});

test('上盾：多次加盾合并；角标滚数不覆盖真实数值与无障碍标签', t => {
    const { doc, unit, schedule, jobs } = scene(t);
    const marks = [4, 8].map(amount => ({ kind: 'block', amount }));
    const badge = unit.querySelector('.igs-combat-block');
    assert.equal(showStatusFx(doc, unit, marks, { schedule }).length, 1);
    assert.equal(badge.dataset.wasteCount, '2');
    jobs.filter(j => j.ms <= 330).forEach(j => j.fn());
    assert.equal(badge.dataset.wasteCount, '8');
    assert.equal(badge.textContent, '14');
    assert.equal(badge.getAttribute('aria-label'), '格挡 14');
    jobs.filter(j => j.ms > 330).forEach(j => j.fn());
    assert.equal(badge.dataset.wasteCount, undefined);
    assert.equal(unit.querySelector('.waste-fx'), null);
});

for (const mode of ['low', 'reduced']) {
    test(`废土 ${mode}：仅留一帧闪白与静态数值`, t => {
        const { doc, unit, schedule, animations } = scene(t);
        const options = { [mode]: true, schedule, rarity: { low: mode === 'low' } };
        const [num] = showHitFloats(doc, unit, [{ kind: 'damage', amount: 30 }], options);
        assert.ok(num.classList.contains('is-reduced'));
        assert.deepEqual(animations.map(a => a.duration), [16]);
        assert.equal(unit.hasAttribute('data-waste-stop'), false);
        assert.deepEqual(showImpactBurst(doc, unit, { kind: 'slash' }, options), []);
        assert.deepEqual(showShieldBreak(doc, unit, options), []);
        assert.deepEqual(showStatusFx(doc, unit, [{ kind: 'block', amount: 6 }], options), []);
    });
}

test('原版仍走 veil，废土独立图包均含实际透明像素', async t => {
    const { doc, unit, schedule, animations } = scene(t, 'initial');
    showHitFloats(doc, unit, [{ kind: 'damage', amount: 25 }], { schedule });
    assert.equal(animations.length, 0);
    const [guard] = showImpactBurst(doc, unit, { kind: 'guard' }, { schedule });
    assert.match(guard.querySelector('img').src, /veil\/shield.webp$/);
    for (const url of Object.values(WASTELAND_FX)) {
        const image = sharp(fileURLToPath(url));
        const info = await image.metadata();
        assert.equal(info.format, 'webp');
        assert.ok(info.hasAlpha);
        const alpha = (await image.stats()).channels[3];
        assert.equal(alpha.min, 0);
        assert.equal(alpha.max, 255);
    }
});
