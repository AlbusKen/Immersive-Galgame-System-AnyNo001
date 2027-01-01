import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountBlueprintEvent } from './survival-story-blueprints-fixture.js';
import { RECIPES } from '../src/survival/industry-engine.js';

async function mount(t, pending) {
    const { window } = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const fixture = await mountBlueprintEvent(window, pending);
    t.after(() => { fixture.panel.destroy(); window.close(); });
    return fixture;
}
const modal = '[data-camp-event-outcome-modal]';
const drawer = '[data-camp-blueprints-drawer]';
const click = async (root, selector) => {
    const button = root.querySelector(selector);
    assert.ok(button, selector);
    button.click();
    await new Promise(resolve => setImmediate(resolve));
};

test('结案弹窗任选一项，实际注入量及骨干科技进度同步可见', async t => {
    const { root, pendingItems, replayCampWithDrafts } = await mount(t);
    await click(root, `${modal} [data-story-offer] summary`);
    assert.equal(root.querySelectorAll(`${modal} details[open] [data-candidate-id]`).length, 3);
    await click(root, `${modal} [data-candidate-id="tech:eng_manual_salvage"]`);
    assert.deepEqual(pendingItems.map(i => i.op), [{ v: 1, op: 'event-blueprint-pick', eventId: 'salvage', candidateId: 'tech:eng_manual_salvage' }]);
    assert.equal((await replayCampWithDrafts()).preview.tech.progressById.eng_manual_salvage, 12);
    assert.match(root.querySelector(`${modal} [data-story-picked]`).textContent, /手工拆解.*12\/25/s);
    assert.match(root.querySelector('.igs-tech-node-card[data-tech-id="eng_manual_salvage"]').textContent, /12\/25/);
    assert.equal(root.querySelector('[data-candidate-id]'), null);
});

test('关闭结案后残火纪元仍可从蓝图抽屉领取，不生成另一批候选', async t => {
    const { root, pendingItems } = await mount(t);
    const ids = path => [...root.querySelectorAll(`${path} [data-candidate-id]`)].map(el => el.dataset.candidateId);
    const before = ids(modal);
    await click(root, `${modal} [data-camp-action="close-event-outcome"]`);
    await click(root, '[data-camp-action="toggle-drawer"][data-drawer="blueprints"]');
    assert.deepEqual(ids(drawer), before);
    await click(root, `${drawer} summary`);
    await click(root, `${drawer} [data-candidate-id="${before[1]}"]`);
    assert.equal(pendingItems[0].op.candidateId, before[1]);
    assert.equal(root.querySelector('[data-story-offer]'), null);
});

test('未来配方只展示已取得的图纸，尚未取得者仍隐藏', async t => {
    const recipe = RECIPES.find(r => r.era === 2);
    const { root } = await mount(t, [{ id: 'recipe', op: { v: 1, op: 'custom-blueprint-register',
        blueprint: { id: recipe.requiredBlueprintId, kind: 'custom_recipe', name: '旧图纸', atoms: [] } } }]);
    assert.equal(root.querySelector(`[data-camp-blueprint-section] [data-blueprint-id="${recipe.requiredBlueprintId}"]`).textContent, recipe.name);
    for (const other of RECIPES.filter(r => r.era > 1 && r !== recipe)) {
        assert.equal(root.querySelector(`[data-blueprint-id="${other.requiredBlueprintId}"]`), null);
    }
});
