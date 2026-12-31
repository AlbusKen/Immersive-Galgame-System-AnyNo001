import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bootstrapSurvivalIGS } from '../src/core/bootstrap-survival.js';
import { survivalStatsProfile } from '../src/host/stats-sheet-context.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildNpcPerspectivePacket } from '../src/survival/npc-perspective.js';
import { buildWastelandV3Kit } from '../src/survival/sprite/kits.js';
import { validateRecipeConstraints } from '../src/survival/sprite/recipe.js';
import { projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import { parseTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { createProtagonistCreatorPanel } from '../src/visual/survival/protagonist-creator.js';
import { getCombatTerminologyTheme } from '../src/visual/igs-ui/combat-terminology.js';

const kit = buildWastelandV3Kit();
const parts = id => kit.layers.find(l => l.id === id).parts;

test('性别首屏唯一；切换保留职业，按当前性别、骨架展示全部兼容部件', async t => {
    const dom = new JSDOM('<body></body>');
    let preview;
    const panel = createProtagonistCreatorPanel({ global: dom.window, spriteProvider: {
        getKit: () => kit,
        resolveAsync: async (_, __, { recipe }) => { preview = structuredClone(recipe); },
    } });
    t.after(() => { panel.destroy(); dom.window.close(); });
    await panel.open();
    const doc = dom.window.document;
    const all = selector => [...doc.querySelectorAll(selector)];
    const click = selector => doc.querySelector(selector).click();
    assert.equal(all('[data-pc-action="pick-gender"]').length, 2);
    assert.equal(all('.igs-pc-form-col [aria-label="性别"] [data-gender]').length, 2);
    assert.equal(all('#igs-pc-body [data-gender]').length, 0);
    assert.equal(preview.gender, 'masc');
    const occupations = all('[data-pc-action="pick-occ"]').map(b => b.dataset.occ);
    assert.equal(occupations.length, 8);
    for (const gender of ['fem', 'masc']) {
        click(`[data-gender="${gender}"]`);
        for (const occupation of occupations) {
            click(`[data-occ="${occupation}"]`);
            const deck = doc.querySelector('[data-pc-starter-deck]');
            assert.equal(deck.querySelector('.igs-pc-deck-head span').textContent, '初始卡组 (20)');
            assert.doesNotMatch(doc.querySelector('#igs-survival-protagonist-creator').textContent, /法师|战士|游侠|牧师|守护|刺客|召唤师|吟游|乐师|祈司/);
            assert.doesNotMatch(deck.innerHTML, /雷珠|法珠|圣辉|召唤|随从|心境|乐势|雷蕴|契灵|辉源/);
            if (occupation === '磁暴电工') {
                assert.match(deck.textContent, /被动：电弧蓄能/);
                assert.match(deck.textContent, /充入 1 枚电弧电容/);
            }
            assert.equal(preview.gender, gender);
            assert.deepEqual(validateRecipeConstraints(kit, preview).conflicts, []);
            for (const layer of ['hair', 'outfit']) {
                assert.ok(parts(layer).some(p => p.id === preview.picks[layer] && p.meta.gender === gender));
            }
            assert.equal(all('.igs-pc-deck-card').length, 8);
            assert.equal(all('.igs-pc-radar [data-ability]').length, 6);
            assert.equal(all('[data-specialty-id]').length, 3);
        }
    }
    click('[data-occ="战地医护"]');
    click('#igs-pc-body summary');
    for (const gender of ['fem', 'masc']) {
        click(`[data-gender="${gender}"]`);
        assert.equal(doc.querySelector('[data-gender][aria-pressed="true"]').dataset.gender, gender);
        const bases = parts('base').filter(p => p.meta.gender === gender);
        const ids = all('#igs-pc-body[open] [data-layer="base"]').map(b => b.dataset.part);
        assert.deepEqual(ids, bases.map(p => p.id));
        assert.equal(preview.picks.base, bases[0].id);
        assert.equal(preview.picks.outfit, gender === 'fem' ? 'medic' : 'masc_medic_coat');
        assert.equal(preview.picks.hair, gender === 'fem' ? 'bob' : 'short');
        for (const rig of new Set(bases.map(p => p.meta.rig))) {
            click(`[data-part="${bases.find(p => p.meta.rig === rig).id}"]`);
            assert.deepEqual(preview, panel.getState().form.recipe);
            assert.equal(preview.gender, gender);
            assert.deepEqual(validateRecipeConstraints(kit, preview).conflicts, []);
            for (const layer of ['hair', 'outfit']) {
                const shown = all(`[data-layer="${layer}"][data-part]`).map(b => b.dataset.part);
                assert.ok(shown.includes(preview.picks[layer]));
                assert.deepEqual(shown, parts(layer).filter(p => p.meta.rig === rig && p.meta.gender === gender).map(p => p.id));
            }
        }
    }
});

for (const [gender, label] of [['masc', '男'], ['fem', '女']]) {
    test(`建档${label}：确认 → 重要角色表、零层正文、简报、重放、数值与 NPC 视角`, async t => {
        const dom = new JSDOM('<div id="chat"></div>', { url: 'http://localhost/' });
        const win = dom.window;
        const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
        const rows = [], inputs = [];
        const ctx = { chatId: 'gender', name1: '旧人设', chat: [{ is_user: false, mes: '<start>开场白</start>' }], chatMetadata: {}, characters: [{ name: '末日求生卡', data: { extensions: {} } }], characterId: 0, extensionPrompts: {}, setExtensionPrompt() {} };
        win.SillyTavern = { getContext: () => ctx };
        win.AutoCardUpdaterAPI = {
            exportTableAsJson: () => ({ sheet_people: { uid: 'sheet_people', name: '重要角色表', content: [[null, '编号', '姓名']] } }),
            async insertRow(table, row) { rows.push({ table, row }); return 1; },
            async setZeroLayerEnabled(enabled) { return { enabled }; },
            zeroLayer: {
                async getSnapshot() { return { ok: true, value: { version: 1, chatId: 'gender', sessionId: 'gender', branchId: 'main', revision: 1, status: 'published', headTurnId: null } }; },
                async readHistory() { return { ok: true, value: { items: [], hasMore: false } }; },
                subscribe() { return () => {}; },
            },
            async submitZeroLayerInput(input) { inputs.push(input); return { ok: false, reason: 'not-published' }; },
        };
        const igs = bootstrapSurvivalIGS({ global: win, indexedDB: null, survivalConfig: config, startupDelayMs: 60000, autoEnterSurvivalUi: false });
        t.after(async () => {
            await igs.shutdown();
            win.close();
            assert.equal(getCombatTerminologyTheme(), 'classic');
        });
        assert.equal(getCombatTerminologyTheme(), 'wasteland');
        igs.openLatestAvailable = async () => ({ ok: true });
        await igs.logicalSource.read();
        await igs.openProtagonistCreator();
        win.document.querySelector(`[data-gender="${gender}"]`).click();
        const summary = win.document.querySelector('.igs-pc-preview-meta').textContent.trim();
        const recipe = igs.protagonistCreator.getState().form.recipe;
        win.document.querySelector('[data-pc-action="confirm"]').click();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(rows.length, 1);
        assert.equal(inputs.length, 1);
        const { ops, brief } = parseTurnBlock(inputs[0]);
        const { protagonist } = ops[0];
        assert.equal(protagonist.gender, label);
        assert.deepEqual(protagonist.recipe, recipe);
        assert.equal(summary, `林野 · ${protagonist.appearance}`);
        assert.ok(projectSurvivalPromptInput(inputs[0]).includes(`姓名：林野｜性别：${label}｜出身：`));
        assert.ok(brief.includes(`主角性别：${label}`));
        assert.equal(rows[0].table, '重要角色表');
        assert.equal(rows[0].row.编号, 'lead');
        assert.equal(rows[0].row.外貌特征, protagonist.appearance);
        assert.equal((rows[0].row.一句话介绍 + rows[0].row.外貌特征).split(label + '性').length, 2);
        const state = replayJournal([{ turnId: 't1', parentTurnId: null, ordinal: 1, input: inputs[0], body: '出发。' }], config);
        const lead = state.survivors.byId.lead;
        assert.equal(lead.gender, gender);
        assert.equal(state.protagonist.gender, gender);
        for (const profile of [lead, protagonist]) assert.ok(survivalStatsProfile(profile).includes(`性别：${label}`));
        state.survivors.byId.npc = { id: 'npc', name: '同伴', status: 'member' };
        assert.ok(buildNpcPerspectivePacket(state, 'npc', { config }).publicFacts.includes(`营长性别：${label}`));
    });
}
