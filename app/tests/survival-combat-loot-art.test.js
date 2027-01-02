import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { cardMoodArtUrl } from '../src/visual/igs-ui/combat-card-art.js';
import { renderCombatPanelHtml } from '../src/visual/igs-ui/combat-panel-render.js';

const card = { name: '铁壁', type: 'skill', rarity: 'uncommon', effects: [{ op: 'block', amount: 8 }] };
const slots = [
    { name: '锈蚀铜怀表', kind: 'keepsake' },
    { name: '旧世军用徽章', kind: 'keepsake' },
    { name: '密封燃油打火机', kind: 'keepsake' },
    { name: '老式胶片相机', kind: 'keepsake' },
    { name: '头盔', kind: 'gear', gear: { slot: 'armor' } },
    { name: '短枪', kind: 'gear', gear: { slot: 'weapon' } },
    { name: '绷带', kind: 'item' },
    { name: '刻印', kind: 'inscribe', inscription: 'attune' },
    { name: card.name, kind: 'card', choices: [card] },
];
function render(cards, options = {}) {
    return renderCombatPanelHtml({
        status: 'ended', battle: { enemies: [] }, end: { outcome: 'victory', label: '胜利', allies: [] },
        flip: { status: 'ready', cards, ...options },
    });
}
const survivalSummary = { exp: 60 };

test('生存胜利：牌背不泄露槽内容，未翻、透视与二选一保留原交互', () => {
    const cards = slots.slice(0, 3).map((slot, position) => ({ slot, position }));
    const backs = render(cards, { survivalSummary });
    assert.doesNotMatch(backs, /igs-combat-loot-art|\.webp|怀表|徽章|打火机/);
    const html = render([{ ...cards[0], faceUp: true }, ...cards.slice(1)], { survivalSummary });
    assert.equal(JSDOM.fragment(html).querySelectorAll('[data-combat-act="flip"]').length, 3);
    const choice = cards.map(c => ({ ...c, faceUp: c.position !== 1, flipped: c.position !== 1 }));
    const fragment = JSDOM.fragment(render(choice, { survivalSummary, flips: 2, needChoice: true }));
    assert.deepEqual([...fragment.querySelectorAll('[data-combat-act="choose"]')].map(el => el.dataset.combatId), ['0', '2']);
    assert.equal(fragment.querySelectorAll('.igs-combat-loot-art').length, 2);
});

test('生存胜利：分类插画各异，复用牌组意象和纹样；选定后仅原版保留重抽，其余动作与文案一致', () => {
    const urls = new Set();
    for (const slot of slots) {
        const cards = [{ position: 0, slot, faceUp: true, chosen: true, flipped: true }];
        const options = { done: true, reroll: { available: true, cost: 15 } };
        const vanilla = JSDOM.fragment(render(cards, options));
        const survival = JSDOM.fragment(render(cards, { ...options, survivalSummary }));
        assert.equal(vanilla.querySelector('.igs-combat-loot-art'), null);
        const art = survival.querySelector('.igs-combat-loot-art');
        assert.equal(art.getAttribute('aria-hidden'), 'true');
        const url = art.style.backgroundImage.match(/url\(["']?([^"')]+)/)[1];
        assert.match(url, /\.webp$/);
        assert.equal(readFileSync(new URL(url)).toString('ascii', 8, 12), 'WEBP');
        if (slot.kind === 'card') {
            assert.equal(url, cardMoodArtUrl(card));
            assert.ok(art.querySelector('svg'));
        }
        urls.add(url);
        art.remove();
        survival.querySelector('.igs-combat-survival-summary').remove();
        assert.equal(survival.querySelector('[data-combat-act="reroll"]'), null);
        const reroll = vanilla.querySelector('[data-combat-act="reroll"]');
        assert.ok(reroll);
        if (reroll.parentElement.childElementCount === 1) reroll.parentElement.remove();
        else reroll.remove();
        assert.equal(survival.querySelector('.igs-combat-result').outerHTML, vanilla.querySelector('.igs-combat-result').outerHTML);
    }
    assert.equal(urls.size, slots.length);
});
