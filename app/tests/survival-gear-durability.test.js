import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
    ARMORY_FORGE_RECIPES, FORGED_GEAR_QUALITIES, applyArmoryDismantleOp, applyArmoryForgeOp,
    applyArmoryRepairOp, applyArmoryWear, buildCombatBridgePayload, computeArmoryRepairPlan,
    computeForgeQualityOdds, listForgedGear, canRepairArmoryGear, listCampRepairBays,
    getActiveGearRepairJob, findAvailableRepairBay, finalizeArmoryRepairJob,
} from '../src/survival/camp-arsenal.js';
import { advanceWorkQueueBySlots } from '../src/survival/threat-intel-engine.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { buildSurvivalHeroInventoryView } from '../src/survival/survival-combat-rewards.js';
import { collectArmoryWear, createSurvivalCombatSession } from '../src/survival/survival-combat-session.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { ALL_SUPPORTED_OPS, SUPPORTED_OPS, validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { createCampPanel } from '../src/visual/survival/camp-panel.js';
import { CAMP_PANEL_STYLE_ID } from '../src/visual/survival/camp-panel-style.js';
import { RECORD_ICONS } from '../src/visual/igs-ui/record-icons.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const scope = { sessionId: 'gear', branchId: 'main', headTurnId: 't1' };
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'gear' };
const turns = ops => [{
    turnId: 't1', parentTurnId: null, ordinal: 1, body: '开局',
    input: formatTurnBlock({ batchId: 'init', ops: [start, ...ops] }).block,
}];
const forge = { v: 1, op: 'armory-forge', gearId: 'wooden_club', rollSeed: 4 };
const report = { v: 1, op: 'combat-report', combatId: 'encounter', reportId: 'r1', outcome: 'flee' };
const wear = (gear, loss) => ({ instanceId: gear.instanceId, gearId: gear.gearId, loss });
const fresh = () => ({ camp: { resources: { wood: 60, scrap: 60 } } });
const tick = { v: 1, op: 'clock', advance: 1 };
const workConfig = structuredClone(config);
workConfig.lots.find(l => l.id === 'lot-1a').initialBuilding = { buildingId: 'workshop', level: 1 };
const hooks = { onGearRepairComplete: (st, job) => finalizeArmoryRepairJob(st.camp, job.targetId) };

test('工匠只计在营主角和派驻成员，工坊、供电、士气和熟练度改变五档概率', () => {
    const state = fresh();
    const odds = () => {
        const result = computeForgeQualityOdds(state);
        assert.equal(Object.values(result.odds).reduce((a, b) => a + b), 100);
        assert.ok(Object.values(result.odds).every(p => p >= 0));
        return result;
    };
    const base = odds();
    assert.ok(base.odds.common + base.odds.uncommon > 75);
    const camp = state.camp;
    camp.morale = 34;
    assert.ok(odds().score < base.score);
    camp.morale = 75;
    let prev = base.score;
    const improved = () => {
        const { score } = odds();
        assert.ok(score > prev);
        prev = score;
    };
    improved();
    camp.resources.power = 1;
    improved();
    const lot = { building: { buildingId: 'workshop', level: 1 }, workers: [] };
    camp.lots = { a: lot };
    improved();
    lot.building.level = 2;
    improved();
    const smith = { status: 'member', specialties: [{ name: '机械维修' }] };
    state.survivors = { byId: { smith } };
    assert.equal(odds().score, prev);
    lot.workers.push('smith');
    improved();
    smith.abilities = { str: 16, dex: 14, int: 18 };
    improved();
    state.survivors.byId.lead = { specialty: '工业' };
    state.expeditions = { byId: { e: { status: 'active', squad: ['lead'] } } };
    assert.equal(odds().score, prev);
    state.expeditions.byId.e.status = 'returned';
    improved();
    camp.forgeCount = 10;
    improved();
    camp.forgeCount = 1000;
    assert.equal(odds().score, prev);
    for (const id of ['rare', 'epic', 'legendary']) assert.ok(odds().odds[id] > base.odds[id]);
});

test('同种子不漂移，五档颜色、属性、卡效与耐久逐级提升，配方未被污染', () => {
    const before = structuredClone(ARMORY_FORGE_RECIPES);
    const tiers = new Map();
    for (let rollSeed = 0; rollSeed < 1000 && tiers.size < 5; rollSeed++) {
        const op = { gearId: 'makeshift_vest', rollSeed };
        const { gear } = applyArmoryForgeOp(fresh(), config, op);
        assert.deepEqual(gear, applyArmoryForgeOp(fresh(), config, op).gear);
        tiers.set(gear.quality, gear);
    }
    assert.equal(tiers.size, 5);
    assert.deepEqual(Object.keys(FORGED_GEAR_QUALITIES), ['common', 'uncommon', 'rare', 'epic', 'legendary']);
    const colors = ['#b8c2cc', '#6ec496', '#5ba4e5', '#b482e8', '#e8a84a'];
    let prev = [0, 0, 0, 0];
    for (const id of Object.keys(FORGED_GEAR_QUALITIES)) {
        const gear = tiers.get(id);
        assert.equal(gear.qualityColor, colors.shift());
        assert.equal(gear.card.qualityColor, gear.qualityColor);
        assert.equal(gear.card.quality, id);
        assert.equal(gear.card.rarity, id);
        assert.equal(gear.card.sourceGearInstanceId, gear.instanceId);
        assert.ok(gear.card.description.includes(String(gear.card.effects[0].amount)));
        const values = [gear.statBonus.def, gear.statBonus.shield, gear.card.effects[0].amount, gear.baseMaxDurability];
        assert.ok(values.every((n, i) => n > prev[i]));
        assert.equal(gear.durability, gear.maxDurability);
        assert.equal(gear.maxDurability, gear.baseMaxDurability);
        prev = values;
    }
    assert.deepEqual(ARMORY_FORGE_RECIPES, before);
});

test('五战出牌与格挡受击分开计损，损毁退出战斗桥，旧档补全且不覆盖已有属性', () => {
    const camp = { forgedGear: ['wooden_club', { id: 'makeshift_vest', statBonus: { def: 7 } }] };
    const inventory = buildSurvivalHeroInventoryView({ kind: 'deck-character' }, { camp });
    const [club, vest] = inventory.gear.bag;
    assert.equal(club.instanceId, 'legacy_wooden_club_0');
    assert.deepEqual([club.durability, club.maxDurability, club.baseMaxDurability, club.repairCount], [15, 15, 15, 0]);
    assert.deepEqual([club.quality, club.qualityLabel, club.qualityColor, club.broken], ['common', '粗制', '#b8c2cc', false]);
    assert.equal(vest.statBonus.def, 7);
    assert.equal(camp.forgedGear[0], 'wooden_club');
    for (let i = 0; i < 5; i++) {
        const bridge = buildCombatBridgePayload(camp);
        const [weapon, armor] = bridge.forgedGear;
        const events = [
            ...Array(3).fill({ type: 'card', unitId: 'hero', cardId: 'strike' }),
            { type: 'card', unitId: 'ally', cardId: 'strike' },
            { type: 'card', unitId: 'hero', cardId: 'guard' },
            { type: 'damage', target: 'hero', blocked: 5 },
            { type: 'damage', target: 'hero', hpLoss: 2, blocked: 1 },
            { type: 'damage', target: 'hero', hpLoss: 1 },
            { type: 'damage', target: 'hero', hpLoss: 0 },
            { type: 'damage', target: 'enemy', hpLoss: 2 },
        ];
        const loss = collectArmoryWear(events, { strike: weapon.card, guard: armor.card }, bridge.forgedGear);
        assert.deepEqual(loss, [wear(weapon, 3), wear(armor, 3)]);
        applyArmoryWear(camp, loss);
    }
    const bridge = buildCombatBridgePayload(camp);
    assert.equal(bridge.statBonuses.atk, 0);
    assert.equal(bridge.statBonuses.def, 7);
    assert.equal(bridge.forgedCards.length, 1);
    assert.equal(camp.forgedGear[0].broken, true);
    assert.equal(camp.forgedGear[1].durability, 1);
    const replacement = applyArmoryForgeOp({ camp: { ...camp, resources: { wood: 4 } } }, config, forge);
    assert.ok(replacement.ok);
    assert.notEqual(replacement.gear.instanceId, club.instanceId);
    assert.ok(applyArmoryDismantleOp({ camp }, config, club).ok);
    assert.equal(camp.forgedGear[0].instanceId, vest.instanceId);
});

test('维修设施按机床、工坊、工棚和等级择优；排队隔离战斗桥，满载、重复和指定错误地块都不扣料', () => {
    const state = fresh();
    const { camp } = state;
    camp.forgedGear = ['spiked_mace', 'spiked_mace', 'spiked_mace', 'spiked_mace'];
    const items = listForgedGear(camp);
    const [a, b, c, d] = items;
    assert.equal(canRepairArmoryGear(camp, config, a.instanceId).reason, 'armory-gear-full');
    applyArmoryWear(camp, items.map(g => wear(g, 3)));
    camp.lots = {
        shed: { building: { buildingId: 'salvage_shed', level: 3 }, project: {} },
        bench: { building: { buildingId: 'workshop', level: 2 }, durability: 14 },
    };
    assert.equal(applyArmoryRepairOp(state, config, a).reason, 'armory-no-repair-facility');
    camp.lots.machine = { building: { buildingId: 'machine_shop', level: 1 } };
    assert.equal(applyArmoryRepairOp(state, config, { ...a, lotId: 'bench' }).reason, 'armory-no-repair-facility');
    const { job } = applyArmoryRepairOp(state, config, { ...a, jobId: 'R1' });
    assert.equal(job, getActiveGearRepairJob(camp, a.instanceId));
    assert.equal(job, camp.workQueue[0]);
    assert.deepEqual([job.id, job.kind, job.lotId, job.durationSlots, job.nextMax], ['R1', 'gear-repair', 'machine', 1, 12]);
    assert.equal(buildCombatBridgePayload(camp).forgedCards.length, 3);
    assert.equal(applyArmoryDismantleOp(state, config, a).reason, 'armory-gear-repairing');
    assert.equal(applyArmoryRepairOp(state, config, a).reason, 'armory-gear-repairing');
    assert.equal(applyArmoryRepairOp(state, config, b).reason, 'armory-repair-bays-full');
    assert.deepEqual(camp.resources, { wood: 57, scrap: 58 });
    delete camp.lots.shed.project;
    camp.lots.bench.durability = 15;
    camp.lots.low = { building: { buildingId: 'workshop', level: 1 } };
    assert.equal(findAvailableRepairBay(camp, config).lotId, 'bench');
    assert.equal(applyArmoryRepairOp(state, config, { ...b, lotId: 'machine' }).reason, 'armory-repair-bays-full');
    assert.equal(applyArmoryRepairOp(state, config, b).job.lotId, 'bench');
    assert.equal(applyArmoryRepairOp(state, config, c).job.lotId, 'bench');
    assert.equal(applyArmoryRepairOp(state, config, { ...d, lotId: 'shed' }).job.durationSlots, 2);
    const { totalBays, busyBays, freeBays } = listCampRepairBays(camp, config);
    assert.deepEqual([totalBays, busyBays, freeBays], [5, 4, 1]);
    advanceWorkQueueBySlots(state, 1, hooks);
    assert.equal(findAvailableRepairBay(camp, config).lotId, 'machine');
    assert.equal(camp.workQueue.length, 1);
    assert.equal(getActiveGearRepairJob(camp, d.instanceId).progressSlots, 1);
    advanceWorkQueueBySlots(state, 1, hooks);
    assert.equal(listCampRepairBays(camp, config).freeBays, 5);
    assert.equal(buildCombatBridgePayload(camp).forgedCards.length, 4);
});

test('维修 16→12→8→4，材料不足和金属疲劳无副作用，拆解只回收一次', () => {
    const state = fresh();
    const { camp } = state;
    camp.lots = { shop: { building: { buildingId: 'workshop', level: 1 } } };
    camp.forgedGear = ['spiked_mace'];
    const [gear] = listForgedGear(camp);
    assert.equal(computeArmoryRepairPlan(gear).ok, false);
    for (const next of [12, 8, 4]) {
        applyArmoryWear(camp, [wear(gear, 100)]);
        assert.equal(buildCombatBridgePayload(camp).forgedCards.length, 0);
        const plan = computeArmoryRepairPlan(camp.forgedGear[0]);
        assert.deepEqual(plan.cost, { wood: 3, scrap: 2 });
        assert.equal(plan.nextMax, next);
        const poor = structuredClone(state);
        poor.camp.resources.scrap = 1;
        const before = structuredClone(poor);
        assert.equal(applyArmoryRepairOp(poor, config, gear).reason, 'insufficient-resources');
        assert.deepEqual(poor, before);
        assert.ok(applyArmoryRepairOp(state, config, gear).ok);
        assert.equal(camp.forgedGear[0].broken, true);
        const [{ repairRes: res }] = advanceWorkQueueBySlots(state, 1, hooks);
        assert.equal(res.gear.durability, next);
        assert.equal(res.gear.maxDurability, next);
        assert.equal(res.gear.baseMaxDurability, 16);
        assert.equal(res.gear.repairCount, (16 - next) / 4);
        assert.equal(buildCombatBridgePayload(camp).forgedCards.length, 1);
    }
    applyArmoryWear(camp, [wear(gear, 4)]);
    assert.equal(applyArmoryRepairOp(state, config, gear).reason, 'armory-gear-fatigued');
    assert.deepEqual(camp.resources, { wood: 51, scrap: 54 });
    assert.ok(applyArmoryDismantleOp(state, config, gear).ok);
    assert.equal(applyArmoryDismantleOp(state, config, gear).ok, false);
    assert.deepEqual(camp.resources, { wood: 52, scrap: 55 });
    assert.equal(camp.forgedGear.length, 0);
    assert.equal(camp.forgeCount, 1);
});

test('真实战斗目录保留重复装备来源、卡效与品质，最终事件和提交战报一致', async () => {
    const state = fresh();
    for (const gearId of ['spiked_mace', 'spiked_mace', 'makeshift_vest']) {
        assert.ok(applyArmoryForgeOp(state, config, { gearId, allowDuplicate: true }).ok);
    }
    const combatBridge = buildCombatBridgePayload(state.camp);
    const session = createSurvivalCombatSession({
        kind: 'expedition', combatId: 'durability', enemyThreat: 35, combatBridge,
        protagonist: { name: 'lead', abilities: { str: 13, con: 13 } },
    });
    assert.ok(session.start().ok);
    assert.ok(session.autoPlay().ok);
    const { battle, events, final } = session.state();
    const cards = Object.values(battle.catalog.hero).filter(c => c.sourceGearInstanceId);
    assert.equal(new Set(cards.map(c => c.sourceGearInstanceId)).size, 3);
    const expected = [];
    for (const gear of combatBridge.forgedGear) {
        const card = cards.find(c => c.sourceGearInstanceId === gear.instanceId);
        assert.equal(card.qualityColor, gear.qualityColor);
        assert.equal(card.effects[0].amount, gear.card.effects[0].amount);
        const count = events.filter(e => gear.slot === 'armor'
            ? e.type === 'damage' && e.target === 'hero' && (e.blocked || e.hpLoss)
            : e.type === 'card' && e.unitId === 'hero' && e.cardId === card.id).length;
        if (count) expected.push(wear(gear, count));
    }
    assert.ok(expected.length > 0);
    assert.deepEqual(final.gearWear, expected);
    const { reportOp } = await session.finish({ allowIncompleteFlip: true });
    assert.deepEqual(reportOp.gearWear, expected);
    assert.ok(validateOp(reportOp).ok);
});

test('零层严格校验，战报、维修、拆解和重铸经序列化重放与草稿一致', () => {
    const run = ops => replayJournal(turns(ops), workConfig, scope);
    const [gear] = run([forge]).camp.forgedGear;
    const row = wear(gear, 99);
    const damaged = { ...report, gearWear: [row] };
    const repair = { v: 1, op: 'armory-repair', instanceId: gear.instanceId };
    const dismantle = { ...repair, op: 'armory-dismantle' };
    assert.deepEqual(ALL_SUPPORTED_OPS, [...SUPPORTED_OPS,
        'event-demote', 'radio-spawn', 'spire-story-demote', 'spire-story-spawn', 'camp-work-cancel', 'event-afterword',
        repair.op, dismantle.op, 'camp-defense-plan', 'camp-deputy', 'camp-intrigue-action',
        'camp-case-discover', 'camp-case-resolve', 'event-blueprint-pick', 'clock-tick', 'clock-mode']);
    for (const op of [forge, report, damaged, repair, dismantle]) assert.ok(validateOp(op).ok);
    for (const gearWear of [null, {}, [null], [row, row], [{ ...row, extra: true }],
        ...[0, -1, 1.5, '1', Infinity].map(loss => [{ ...row, loss }])]) {
        assert.equal(validateOp({ ...report, gearWear }).ok, false);
    }
    for (const op of [{ ...repair, instanceId: '' }, { ...dismantle, refund: 1 }, { ...forge, rollSeed: {} }]) {
        assert.equal(validateOp(op).ok, false);
    }
    assert.deepEqual(run([forge, report]).camp.forgedGear, [gear]);
    assert.equal(run([forge, damaged]).camp.forgedGear[0].broken, true);
    const assigned = { ...repair, lotId: 'lot-1a', jobId: 'job-1' };
    assert.ok(validateOp(assigned).ok);
    for (const invalid of [{ lotId: '' }, { jobId: 7 }, { nextMax: 900 }]) assert.equal(validateOp({ ...repair, ...invalid }).ok, false);
    assert.equal(validateOp({ ...dismantle, lotId: 'lot-1a' }).ok, false);
    const jobs = [forge, damaged, assigned];
    const pending = run(jobs).camp;
    assert.equal(pending.forgedGear[0].repairCount, 0);
    assert.equal(listCampRepairBays(pending, workConfig).busyBays, 1);
    const timed = turns(jobs);
    timed[0].body = '[surv:time|+1段|赶路]';
    for (const camp of [run([...jobs, tick]).camp, run([...jobs, { v: 1, op: 'camp-work-complete', jobId: 'job-1' }]).camp,
        replayJournal(timed, workConfig, scope).camp]) {
        const [done] = camp.forgedGear;
        assert.deepEqual([done.durability, done.maxDurability], Array(2).fill(pending.workQueue[0].nextMax));
        assert.equal(done.repairCount, 1);
        assert.equal(done.broken, false);
        assert.equal(listCampRepairBays(camp, workConfig).freeBays, 1);
        assert.deepEqual(camp.workQueue, []);
    }
    const ops = [forge, damaged, repair, tick, dismantle, forge];
    const result = run(ops).camp;
    const draft = replayWithPendingDrafts(turns([]), ops, workConfig, scope);
    assert.deepEqual(draft.pendingRejected, []);
    assert.deepEqual(result.forgedGear, draft.preview.camp.forgedGear);
    assert.deepEqual(result.resources, draft.preview.camp.resources);
    assert.equal(result.forgedGear.length, 1);
    assert.notEqual(result.forgedGear[0].instanceId, gear.instanceId);
});

test('仓库五档品质色随选中装备同步至图标格与详情', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const replay = replayWithPendingDrafts(turns([forge]), [], workConfig, scope);
    const sample = replay.preview.camp.forgedGear[0];
    const tiers = Object.entries(FORGED_GEAR_QUALITIES);
    replay.preview.camp.forgedGear = tiers.map(([quality]) => ({ ...sample, quality, instanceId: `gear_${quality}` }));
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => ({
            ok: true, config: workConfig, scope, pendingItems: [], pendingOps: [],
            snapshot: { status: 'published', turns: turns([forge]) }, ...replay,
        }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    assert.ok((await panel.open({ lotId: 'lot-1a' })).ok);
    const doc = dom.window.document;
    doc.querySelector('[data-camp-action="open-depot-gear"]').click();
    for (const [quality, { color, label }] of tiers) {
        const selector = `[data-forged-instance="gear_${quality}"]`;
        doc.querySelector(selector).click();
        const cell = doc.querySelector(`${selector}[aria-current="true"]`);
        const detail = doc.querySelector('#igs-depot-gear .igs-depot-detail');
        for (const element of [cell, detail]) {
            assert.equal(element.style.getPropertyValue('--gear'), color);
            assert.equal(element.querySelector('b').textContent, label);
            assert.ok(element.querySelector('svg[stroke-width="1.3"]'));
            assert.ok(element.querySelector('.igs-armory-track > i > i'));
        }
    }
    const css = doc.getElementById(CAMP_PANEL_STYLE_ID).textContent;
    assert.match(css, /:is\(\.igs-depot-corners,\.igs-gear-summary\) b \{ color: var\(--gear\)/);
    assert.match(css, /\.igs-armory-track i i \{ background: var\(--gear\)/);
});

test('空仓只显示收纳图标，物资按实有库存复用手绘与背包细线图标', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const replay = replayWithPendingDrafts(turns([]), [], config, scope);
    const resources = replay.preview.camp.resources;
    for (const id of Object.keys(resources)) resources[id] = 0;
    const panel = createCampPanel({
        global: dom.window,
        replayCampWithDrafts: async () => ({
            ok: true, config, scope, pendingItems: [], pendingOps: [],
            snapshot: { status: 'published', turns: turns([]) }, ...replay,
        }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    assert.ok((await panel.open({ lotId: 'lot-1a' })).ok);
    const doc = dom.window.document;
    const query = selector => doc.querySelector(`.igs-depot ${selector}`);
    doc.querySelector('[data-camp-action="toggle-t2-resources"]').click();
    assert.equal(query('.igs-depot-bays').textContent, '无维修点');
    assert.equal(query('.igs-depot-empty').textContent, '暂无装备');
    assert.ok(query('.igs-depot-empty svg'));
    assert.equal(query('.igs-depot-cell'), null);
    query('[data-depot-tab="stock"]').click();
    assert.equal(query('.igs-depot-empty').textContent, '暂无物资');
    assert.equal(query('.igs-depot-detail'), null);
    query('[data-depot-tab="gear"]').click();
    Object.assign(resources, { power: 8, fuel: 6, core_cell: 3, scrip: 12 });
    query('[data-depot-tab="stock"]').click();
    assert.equal(query('.igs-depot-grid').children.length, 4);
    assert.match(query('[data-camp-res="power"] img').src, /res-power\.webp/);
    for (const [id, key] of [['fuel', 'flame'], ['core_cell', 'gem'], ['scrip', 'ticket']]) {
        query(`[data-camp-res="${id}"]`).click();
        const template = doc.createElement('template');
        template.innerHTML = RECORD_ICONS[key];
        for (const icon of ['.igs-depot-cell[aria-current="true"] svg', '.igs-depot-stand svg']) {
            assert.ok(query(icon).isEqualNode(template.content.firstChild));
        }
    }
});

test('打造恒显数量和单一动作，仓库弹窗支持双分页、三种关闭方式和原地维修拆解', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
    const ops = [{ ...forge, gearId: 'makeshift_vest' }, forge];
    const preview = () => replayWithPendingDrafts(turns([]), ops, workConfig, scope);
    const [vest, gear] = preview().preview.camp.forgedGear;
    ops.push({ ...report, gearWear: [wear(gear, 99)] });
    const panel = createCampPanel({
        global: dom.window,
        draftsStore: { enqueueOp: async (_, op) => { ops.push(op); return { ok: true }; } },
        replayCampWithDrafts: async () => ({
            ok: true, config: workConfig, scope, pendingItems: [], pendingOps: ops,
            snapshot: { status: 'published', turns: turns([]) }, ...preview(),
        }),
    });
    t.after(() => { panel.destroy(); dom.window.close(); });
    assert.ok((await panel.open({ lotId: 'lot-1a' })).ok);
    const query = selector => dom.window.document.querySelector(selector);
    const click = async selector => {
        const btn = query(selector);
        assert.ok(btn && !btn.disabled);
        btn.click();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(preview().pendingRejected, []);
    };
    for (const [id, { label }] of Object.entries(FORGED_GEAR_QUALITIES)) {
        assert.match(query(`[data-quality="${id}"]`).textContent, new RegExp(`${label} \\d+%`));
    }
    assert.equal(query('[data-camp-armory-forge] [data-forged-instance]'), null);
    assert.equal(query('.igs-armory-items'), null);
    const club = '[data-armory-gear-id="wooden_club"]';
    const assertForge = count => {
        assert.equal(query(`${club} .igs-forge-count`).textContent, `×${count}`);
        assert.equal(query('[data-armory-gear-id="spiked_mace"] .igs-forge-count'), null);
        assert.doesNotMatch(query('[data-camp-armory-forge]').innerHTML, /已装备|已打造|再打造|再次打造/);
        for (const btn of dom.window.document.querySelectorAll('[data-camp-action="armory-forge"]')) {
            assert.equal(btn.textContent, '打造');
        }
    };
    assertForge(1);
    await click('[data-camp-action="open-depot-gear"]');
    assert.ok(query('.igs-depot [role="dialog"][aria-modal="true"]'));
    assert.equal(query('[data-depot-tab="gear"]').getAttribute('aria-selected'), 'true');
    assert.equal(query('#igs-depot-stock').hidden, true);
    const grid = '#igs-depot-gear .igs-depot-grid';
    const detail = () => query('#igs-depot-gear .igs-depot-detail');
    const selected = () => query(`${grid} [aria-current="true"]`);
    const clubCell = `[data-forged-instance="${gear.instanceId}"]`;
    assert.equal(query(grid).children.length, 2);
    assert.equal(query(grid).querySelectorAll('button.igs-depot-cell .igs-depot-icon svg').length, 2);
    assert.ok(query('[data-camp-action="close-depot"] svg'));
    assert.equal(selected().querySelector('.igs-depot-corners span'), null);
    assert.equal(selected().dataset.forgedInstance, vest.instanceId);
    assert.equal(detail().querySelector('h3').textContent, vest.name);
    assert.ok(detail().querySelector('.igs-depot-stand svg'));
    assert.equal(selected().querySelector('.igs-depot-icon').innerHTML, detail().querySelector('.igs-depot-stand').innerHTML);
    assert.doesNotMatch(query(grid).textContent, /维修|拆解|耐久|攻击/);
    assert.ok(query(`${clubCell} .igs-armory-track i i`));
    await click('[data-depot-tab="stock"]');
    assert.equal(query('#igs-depot-gear').hidden, true);
    assert.equal(query('#igs-depot-stock').hidden, false);
    assert.equal(query('#igs-depot-stock [data-camp-res="power"]'), null);
    assert.equal(dom.window.document.querySelectorAll('.igs-depot-metrics [data-camp-metric]').length, 4);
    const stock = '#igs-depot-stock';
    assert.equal(query(`${stock} .igs-depot-grid`).children.length, 5);
    assert.equal(query(`${stock} .igs-depot-grid`).querySelectorAll('button img').length, 5);
    await click(`${stock} [data-camp-res="wood"]`);
    assert.match(query(`${stock} .igs-depot-stand img`).src, /res-wood\.webp/);
    assert.match(query(`${stock} .igs-depot-detail`).textContent, /木材[\s\S]+库存/);
    await click(`${stock} [data-camp-res="scrap"]`);
    assert.match(query(`${stock} .igs-depot-detail`).textContent, /废铁[\s\S]+日净/);
    await click('[data-depot-tab="gear"]');
    await click(`${clubCell}[data-camp-action="select-depot-item"]`);
    assert.equal(selected().dataset.forgedInstance, gear.instanceId);
    assert.match(selected().textContent, /毁/);
    assert.equal(detail().querySelector('h3').textContent, gear.name);
    assert.match(detail().textContent, /攻击\+\d+损毁[\s\S]+造成 \d+ 点伤害/);
    assert.match(detail().textContent, /耐久\s*0\/\d+/);
    assert.doesNotMatch(query('.igs-depot').textContent, /原\s*\d+/);
    assert.match(query('.igs-gear-actions').textContent, /上限-/);
    await click('[data-camp-action="armory-repair"]');
    assert.equal(ops.at(-1).op, 'armory-repair');
    assert.equal(ops.at(-1).instanceId, gear.instanceId);
    assert.equal(selected().dataset.forgedInstance, gear.instanceId);
    assert.equal(selected().querySelector('.igs-depot-corners span').textContent, '修');
    assert.match(detail().textContent, /维修中 · 废土工坊 · 剩1段/);
    assert.ok(query('[data-camp-action="armory-repair"]').disabled);
    assert.ok(query('[data-camp-action="armory-dismantle"]').disabled);
    assert.match(query('.igs-depot:not([hidden])').textContent, /维修中 · 废土工坊 · 剩1段/);
    assert.match(query('.igs-depot-head').textContent, /维修点 ◆ 1\/1/);
    assert.match(query('[data-drawer-pane="industry"] .igs-work-row').textContent, /维修 · /);
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal(query('.igs-depot').hidden, true);
    assert.equal(dom.window.document.activeElement.dataset.campAction, 'toggle-t2-resources');
    await click('[data-camp-action="toggle-t2-resources"]');
    await click('.igs-depot-detail');
    assert.equal(query('.igs-depot').hidden, false);
    await click('.igs-depot');
    assert.equal(query('.igs-depot').hidden, true);
    await click('[data-camp-action="toggle-t2-resources"]');
    await click('[data-camp-action="close-depot"]');
    assert.equal(query('.igs-depot').hidden, true);
    ops.push(tick);
    await click('[data-camp-action="toggle-drawer"][data-drawer="arsenal"]');
    await click('[data-camp-action="armory-forge"][data-gear-id="wooden_club"]');
    assert.equal(ops.at(-1).allowDuplicate, true);
    assertForge(2);
    await click('[data-camp-action="toggle-t2-resources"]');
    assert.match(query('.igs-depot-head').textContent, /维修点 ◇ 0\/1/);
    assert.equal(selected().dataset.forgedInstance, vest.instanceId);
    await click(clubCell);
    assert.doesNotMatch(query('.igs-depot').textContent, /原\s*\d+/);
    const repaired = preview().preview.camp.forgedGear.find(g => g.instanceId === gear.instanceId);
    assert.ok(repaired.maxDurability < repaired.baseMaxDurability);
    assert.ok(detail().textContent.includes(`${repaired.durability}/${repaired.maxDurability}`));
    await click('[data-camp-action="armory-dismantle"]');
    assert.equal(query('.igs-depot').hidden, false);
    assert.equal(ops.at(-1).instanceId, gear.instanceId);
    assert.equal(query(`[data-forged-instance="${gear.instanceId}"]`), null);
    assert.equal(selected().dataset.forgedInstance, vest.instanceId);
    assertForge(1);
    await click('[data-depot-tab="stock"]');
    await click('.igs-depot [data-camp-metric="power-grid"]');
    assert.equal(query('.igs-depot').hidden, true);
    assert.ok(query('[data-drawer-pane="industry"][data-active="1"]'));
    assert.ok(dom.window.document.getElementById(CAMP_PANEL_STYLE_ID));
    panel.destroy();
    assert.equal(dom.window.document.getElementById(CAMP_PANEL_STYLE_ID), null);
});
