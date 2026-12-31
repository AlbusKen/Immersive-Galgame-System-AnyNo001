import test from 'node:test';
import assert from 'node:assert/strict';
import {
    computeEncumbranceTier, generateSpireMap, computeSpireTeamFingerprint, isSpirePrefetchStale, shouldTriggerSpirePrefetch,
    computeExtractionAmbushChance, resolveSpireExtractionRoll, evaluateSpireGameOver,
    computePartyCarryCapacity, computeExpeditionCarryState,
} from '../src/survival/spire-map-engine.js';
import { evaluateAwayCampRaidWarning } from '../src/survival/edict-raid-engine.js';
import { SPIRE_EVENTS, planSpireStories, spireRoomEvent } from '../src/survival/spire-events.js';
import { fixedCardGroup } from '../src/combat/fixed-cards/index.js';
import { cardArchetypeOf } from '../src/combat/card-origin.js';
import { normalizeCard } from '../src/combat/schema.js';
import { planSpireLlmCardNames, spireReward } from '../src/survival/survival-combat-rewards.js';
import { SURVIVAL_OCCUPATION_STARTERS } from '../src/survival/survival-starter-deck.js';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { applySpireOp, applySpireLlmCardNames, packStoryItems, buildLedExpeditionCommandPrompt, buildLedExpeditionDepartPrompt } from '../src/survival/expedition-planner.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'spire-test', protagonist: { name: '李明' } };
const op = (name, fields = {}) => ({ v: 1, op: name, expId: 'run', ...fields });
const depart = op('expedition-depart', { destId: config.destinations[0].id, leader: 'lead', squad: [], spire: true });
const move = nodeId => op('spire-move', { nodeId });
const extract = mode => op('spire-extract', { mode });
const report = (exp, fields = {}) => ({ v: 1, op: 'combat-report', combatId: exp.pendingEncounter.combatId,
    reportId: `report_${exp.pendingEncounter.combatId}`, outcome: 'victory', ...fields });
const run = state => state.expeditions.byId.run;
function turn(ops, body = '', n = 1) {
    const block = formatTurnBlock({ ops, batchId: `b_spire_${n}` });
    assert.ok(block.ok, block.reason);
    return { turnId: `turn-${n}`, parentTurnId: n > 1 ? `turn-${n - 1}` : null, ordinal: n, input: `行动\n${block.block}`, body };
}
function replay(ops, body = '', sessionId = 'spire') {
    return replayJournal([turn([start, ...ops], body)], config, { sessionId });
}

test('六大群系使用专属房间名，固定种子重放保留第 5、10 层地标', () => {
    const cases = {
        urban_ruin: ['地铁检修道', '快递分拣站', '街区警务站', '地铁避难所'],
        clinic_ruin: ['药剂走廊', '药品库房', '诊所配药室', '地下冷库'],
        industrial: ['煤灰料场', '管廊阀门间', '总控值班室', '反应炉密室'],
        highway: ['匝道弯口', '维修车库', '高架收费站', '隧道指挥所'],
        forest: ['落木谷', '木材堆场', '护林木屋', '深林哨塔'],
        cold_bunker: ['霜封通道', '备用泵房', '隔离气闸', '冻土档案库'],
    };
    for (const [biome, titles] of Object.entries(cases)) {
        const args = { seed: 'survey', destId: 'reg', biome };
        const map = generateSpireMap(args);
        assert.deepEqual(map, generateSpireMap(args));
        const { floors } = map;
        assert.equal(floors.length, 10);
        assert.deepEqual([...floors[0], ...floors[4], ...floors[9]].map(n => n.title), titles, biome);
        assert.deepEqual([floors[4][0].kind, floors[9][0].kind], ['story', 'story-finale']);
    }
});

test('10 层地图：两次束腰、缓冲层非致死、每条边双向一致且无孤点', () => {
    for (let seed = 0; seed < 100; seed++) {
        const args = { seed, destId: 'clinic', destName: '山城诊所', biome: 'clinic_ruin', ring: 2 };
        const map = generateSpireMap(args);
        assert.deepEqual(map, generateSpireMap(args));
        const { floors } = map;
        assert.equal(floors.length, 10);
        const merchants = floors.flat().filter(n => n.kind === 'merchant');
        const events = floors.flat().filter(n => n.kind === 'event');
        assert.ok(merchants.length >= 1 && merchants.length <= 2);
        assert.ok(events.length >= 2 && events.length <= 4);
        assert.equal(new Set(events.map(n => n.eventId)).size, events.length);
        for (const { stock } of merchants) {
            assert.deepEqual(stock.goods.map(g => g.slot.kind), ['card','card','card','gear','gear','item','item','item']);
            assert.ok(stock.goods.every(g => g.price > 0 && (g.slot.kind === 'card' || g.weight > 0)));
            assert.equal(stock.purgeUsed, false);
        }
        assert.deepEqual(floors[0].map(n => n.kind), ['combat', 'scavenge']);
        assert.equal(floors[4][0].title, '诊所配药室');
        assert.equal(floors[9][0].title, '地下冷库');
        for (const [i, row] of floors.entries()) {
            const story = i === 4 || i === 9;
            const safe = i === 3 || i === 8;
            if (story) assert.equal(row.length, 1);
            else if (safe) assert.equal(row.length, 2);
            else assert.ok([2, 3].includes(row.length));
            for (const [j, n] of row.entries()) {
                assert.equal(n.id, `f${i + 1}_${j}`);
                assert.equal(n.floor, i + 1);
                assert.ok(n.col >= 0 && n.col <= 1 && n.title && n.flavor && n.lootHint);
                assert.doesNotMatch(n.title, /剧情|中继|终点核心/);
                if (safe) assert.ok(['rest', 'scavenge', 'scout'].includes(n.kind));
                if (story) {
                    assert.equal(n.kind, i === 4 ? 'story' : 'story-finale');
                    assert.equal(n.kindLabel, '');
                }
                assert.equal(n.threat > 0, ['combat', 'elite'].includes(n.kind));
                assert.equal(n.prevIds.length > 0, i > 0);
                assert.equal(n.nextIds.length > 0, i < 9);
                for (const id of n.nextIds) assert.ok(floors[i + 1].find(x => x.id === id).prevIds.includes(n.id));
                for (const id of n.prevIds) assert.ok(floors[i - 1].find(x => x.id === id).nextIds.includes(n.id));
            }
        }
    }
});

test('队伍快照只看伤亡与健康区间，力量、物品重量、重伤减负和阵亡实时重算', () => {
    const lead = { id: 'lead', attrs: { str: 10 } };
    const scout = { id: 's', str: 14, specialties: ['斥候'] };
    const medic = { id: 'm', abilities: { str: 8 }, wounds: [{ severity: 'heavy' }] };
    const team = [lead, scout, medic, { id: 'away', status: 'left' }];
    const capacity = computePartyCarryCapacity(team);
    assert.deepEqual(capacity.perMember.map(m => m.capacity), [25, 35, 13]);
    assert.equal(capacity.totalCapacity, 73);
    const state = { survivors: { byId: { lead, s: scout, m: medic } }, camp: {} };
    const exp = { squad: ['lead', 'm', 's'], currentFloor: 3, ring: 1, broughtSupplies: { water: 2, firearm: 1, ammo: 10 },
        tacticalBag: { grenade: 2 }, bagLoot: { wood: 14, meds: 2 }, bagItems: [{ name: '铁牌', weight: 0.5 }, { kind: 'equip' }] };
    const fp = computeSpireTeamFingerprint(state, exp);
    exp.squad.reverse();
    assert.equal(isSpirePrefetchStale(fp, computeSpireTeamFingerprint(state, exp)), false);
    const load = computeExpeditionCarryState(state, exp);
    assert.deepEqual([load.broughtKg, load.lootKg, load.usedKg, load.capacityKg, load.status], [9.7, 30.5, 40.2, 73, 'light']);
    const risk = computeExtractionAmbushChance(state, exp);
    assert.equal(risk.percent, 15 + 12 - 12);
    scout.injury = 75;
    assert.equal(isSpirePrefetchStale(fp, computeSpireTeamFingerprint(state, exp)), false);
    scout.status = 'dead';
    assert.equal(computeExpeditionCarryState(state, exp).capacityKg, 38);
    assert.equal(computeExpeditionCarryState(state, exp).overloaded, true);
    assert.equal(computeExtractionAmbushChance(state, exp).percent, 15 + 12 + 10 + 18);
    exp.bagLoot.wood = 12;
    assert.equal(computeExpeditionCarryState(state, exp).status, 'strained');
    assert.equal(computeExtractionAmbushChance(state, exp).percent, 15 + 12 + 22);
    lead.hp = 0;
    assert.equal(evaluateSpireGameOver(state, exp).reason, 'lead-dead');
    medic.downed = true;
    assert.equal(evaluateSpireGameOver(state, exp).reason, 'squad-wiped');
});

test('白名单与兼容性：不传 spire 仍是旧节点；非法移动和旧 op 不得绕过待决战斗', () => {
    const { spire, ...legacy } = depart;
    assert.ok(run(replay([legacy])).nodes.length >= 2);
    assert.equal(validateOp({ ...depart, carriedSupplies: { ammo: -1 } }).ok, false);
    assert.equal(validateOp(op('spire-discard', { resources: { wood: -2 } })).ok, false);
    assert.equal(validateOp(extract('skip')).ok, false);
    assert.equal(validateOp({ ...move('f1_1'), extra: 1 }).ok, false);
    const state = replay([depart, move('f3_1'), move('f1_0'), move('f2_0'), op('expedition-return'),
        op('expedition-quick-step'), extract('attempt')], '[surv:exp-return|run|走人]');
    assert.equal(state.rejectedOps.length, 5);
    assert.equal(state.clock.totalSlots, 0);
    assert.ok(run(state).pendingEncounter);
    assert.equal(run(state).status, 'active');
});

test('草稿与正式回放：10 层含真实战报、剧情停驻、预生成快照、跨日和一次性返营', () => {
    const turns = [turn([start, depart])];
    const context = { sessionId: 'spire' };
    let state = replayJournal(turns, config, context);
    const step = (next, body = '') => {
        const draft = replayWithPendingDrafts(turns, [next], config, context);
        assert.deepEqual(draft.pendingRejected, []);
        turns.push(turn([next], body, turns.length + 1));
        state = replayJournal(turns, config, context);
        assert.deepEqual(state.rejectedOps, []);
        assert.deepEqual(run(state).pendingEncounter, run(draft.preview).pendingEncounter);
        assert.deepEqual(state.clock, draft.preview.clock);
    };
    for (let i = 1; i <= 10; i++) {
        const exp = run(state);
        const candidates = exp.spireMap.floors[i - 1].filter(n => i === 1 || n.prevIds.includes(exp.currentNodeId));
        const node = candidates.find(n => n.threat) || candidates[0];
        step(move(node.id), i === 4 ? '[surv:injury|李明|重伤|旧伤复发]' : '');
        if (run(state).pendingEncounter) {
            assert.equal(shouldTriggerSpirePrefetch(run(state)), null);
            const before = state.camp.resources.scrap;
            step(report(run(state), { spoils: { scrap: 1 } }));
            assert.equal(state.camp.resources.scrap, before);
        }
        const room = run(state).pendingRoom;
        if (room) {
            const optionId = ({ rest: 'rest', scout: 'mark', event: 'avoid' })[room.kind] || 'leave';
            step({ ...move(node.id), optionId });
            if (run(state).pendingRoom) step({ ...move(node.id), optionId: 'continue' });
        }
        if (i === 3 || i === 8) {
            const target = shouldTriggerSpirePrefetch(run(state));
            assert.equal(target.targetFloor, i + 2);
            assert.equal(target.targetNodeId, `f${i + 2}_0`);
            assert.equal(run(state).prefetch.fingerprint, computeSpireTeamFingerprint(state, run(state)));
        }
        if (i === 5 || i === 10) {
            assert.equal(run(state).pendingStory.nodeId, node.id);
            if (i === 5) assert.equal(run(state).pendingStory.stale, false);
            step(op('spire-story-settle', { nodeId: node.id, resources: { food: 5 }, items: ['门禁卡'],
                outcomeText: '取得门禁卡。', combat: i === 10, completeExpedition: i === 10 }), '[surv:time|+1段|重复]');
            if (i === 10) {
                assert.equal(run(state).status, 'active');
                step(report(run(state)));
            }
        }
    }
    assert.deepEqual(run(state).bagLoot, {});
    assert.ok(run(state).collectedLoot.food >= 10);
    assert.equal(run(state).status, 'returned');
    assert.equal(state.clock.totalSlots, 7);
    assert.equal(run(state).elapsedSlots, 7);
    assert.equal(state.protagonist.bagItems.length, 2);
    assert.equal(state.regions.progressById[depart.destId].exploreCount, 1);
    assert.deepEqual(replayJournal(turns, config, context), state);
});

test('自由 RP 正文过滤、恢复标签不治伤、物资与宝物入袋、丢弃原子性', () => {
    const body = '<think>[surv:injury|李明|重伤|误读]</think><content>[surv:injury|李明|轻伤|擦伤][igs-fx:item|获得|铁牌|残缺|宝物|稀有][surv:res|wood|+10|旧棚]</content>';
    const one = turn([start, { ...depart, carriedSupplies: { water: 1 } }], body);
    const state = replayJournal([one], config);
    assert.equal(state.survivors.byId.lead.wounds.length, 1);
    assert.equal(run(state).bagItems[0].slot, 'treasure');
    assert.equal(run(state).bagLoot.wood, 10);
    assert.equal(computeExpeditionCarryState(state, run(state)).overloaded, false);
    const discard = op('spire-discard', { resources: { wood: 9 }, itemIds: [run(state).bagItems[0].id] });
    const rejected = replayJournal([one, turn([{ ...discard, itemIds: ['missing'] }], '', 2)], config);
    assert.equal(run(rejected).bagLoot.wood, 10);
    const after = replayJournal([one, turn([discard], '[surv:injury|李明|恢复|包扎]', 2)], config);
    assert.equal(computeExpeditionCarryState(after, run(after)).status, 'light');
    assert.equal(run(after).bagItems.length, 0);
    assert.equal(after.survivors.byId.lead.wounds.length, 1);
    assert.equal(replay([], body).protagonist.bagItems[0].rarity, 'rare');
    for (const prompt of [buildLedExpeditionDepartPrompt(), buildLedExpeditionCommandPrompt().turnPrompts[0].content]) {
        assert.match(prompt, /\[igs-combat:start\|[^\]]+\|无\|normal\]/);
    }
});

test('真实败北「重伤倒地」不可被急救抹掉；单纯受伤不等于死亡', () => {
    const ops = [{ ...depart, squad: ['m1'] }, move('f1_0')];
    const exp = run(replay(ops));
    const defeat = label => report(exp, { outcome: 'defeat', wounds: [{ survivorId: 'lead', dead: false, label, severity: 'heavy' }] });
    const lost = replay([...ops, defeat('重伤倒地'), depart], '[surv:injury|李明|恢复|撤离]');
    assert.equal(lost.gameOver.gameOver, true);
    assert.equal(lost.gameOver.reason, 'lead-dead');
    assert.equal(lost.survivors.byId.lead.status, 'dead');
    assert.equal(lost.rejectedOps.at(-1).reason, 'game-over');
    assert.ok(!replay([...ops, defeat('重度战伤')]).gameOver);
});

test('撤离检定种子锁定，掩护消耗一次，诱饵和正面突围互斥', () => {
    const exp = { expId: 'run', ring: 2, currentNodeId: 'f1_1', currentFloor: 1, bagLoot: { food: 40, wood: 60 } };
    const dropped = resolveSpireExtractionRoll('x', exp, 1, { useDecoyDrop: true });
    const loss = Object.values(dropped.dropped).reduce((sum, n) => sum + n, 0);
    assert.ok(loss >= 35 && loss <= 50);
    assert.deepEqual(exp.bagLoot, { food: 40, wood: 60 });
    assert.equal(dropped.pendingEncounter, null);
    const ops = [{ ...depart, carriedSupplies: { flashbang: 1, water: 5 } }, move('f1_1'), { ...move('f1_1'), optionId: 'leave' }, extract('attempt')];
    const find = ambushed => {
        for (let i = 1; i <= 100; i++) {
            const session = `ambush-${i}`;
            if (Boolean(run(replay(ops, '', session)).pendingAmbush) === ambushed) return session;
        }
        assert.fail('missing deterministic branch');
    };
    const session = find(true);
    assert.equal(run(replay(ops, '', find(false))).status, 'retreated');
    const pending = run(replay(ops, '', session));
    assert.equal(pending.broughtSupplies.flashbang, 0);
    const retreat = run(replay([...ops, extract('decoy-drop')], '', session));
    assert.equal(retreat.status, 'retreated');
    assert.equal(retreat.broughtSupplies.flashbang, 0);
    const fight = [...ops, extract('fight-ambush')];
    const enemy = run(replay(fight, '', session));
    assert.equal(enemy.pendingEncounter.enemyName, '拦路者');
    const victory = report(enemy);
    const back = replay([...fight, victory, victory], '', session);
    assert.equal(run(back).status, 'retreated');
    assert.equal(back.rejectedOps.at(-1).reason, 'spire-combat-mismatch');
    assert.deepEqual(run(back).collectedLoot, pending.bagLoot);
});

test('偷家：两时段预警、手动留守/到期真实损失、不伤在外成员、撤回后可亲自迎战', () => {
    const clock = { v: 1, op: 'clock', advance: 1 };
    const base = replay([depart]);
    const options = { seedKey: 'away', awaySlots: 5 };
    assert.equal(evaluateAwayCampRaidWarning({ ...base, camp: { established: false } }, config, options), null);
    assert.equal(evaluateAwayCampRaidWarning(replay([]), config, options), null);
    let session;
    for (let i = 0; i < 100; i++) {
        const seedKey = `raid-${i}|run`;
        if (evaluateAwayCampRaidWarning(base, config, { seedKey, awaySlots: 1 })) { session = `raid-${i}`; break; }
    }
    assert.ok(session);
    const pending = replay([depart, clock], '', session);
    const { raidId, etaSlots } = pending.awayRaidWarning;
    assert.equal(etaSlots, 2);
    assert.equal(replay([depart, clock, clock], '', session).awayRaidWarning.etaSlots, 1);
    const auto = { v: 1, op: 'raid-respond', mode: 'defend-auto', raidId };
    for (const branch of [[clock, clock], [auto]]) {
        const state = replay([depart, clock, ...branch], '', session);
        const raid = state.raids.byId[raidId];
        assert.equal(raid.outcome, 'breached');
        assert.ok(raid.resourceDeltas.food < 0);
        assert.equal(raid.wounds[0].survivorId, 'm1');
        assert.equal(state.awayRaidWarning, null);
    }
    const back = replay([depart, clock, extract('attempt')], '', session);
    const route = run(back).pendingAmbush ? [extract('decoy-drop')] : [];
    const returned = replay([depart, clock, extract('attempt'), ...route, { ...auto, mode: 'fight-in-person' }], '', session);
    assert.equal(returned.raids.byId[raidId].status, 'in-combat');
});

test('整队负重累加、严格入包与临界停步', () => {
    assert.deepEqual([69,70,85,100,101].map(w => computeEncumbranceTier(w,100)), ['light','heavy','strained','overloaded','overloaded']);
    const state = replay([{ ...depart, squad: ['m1'] }]);
    const exp = run(state);
    const members = exp.squad.map(id => state.survivors.byId[id]);
    const total = members.reduce((n,m) => n + computePartyCarryCapacity([m]).totalCapacity,0);
    assert.equal(members.length, 2);
    assert.equal(computeExpeditionCarryState(state,exp).capacityKg, total);
    exp.broughtSupplies = { food: 1 };
    exp.tacticalBag = { grenade: 1 };
    assert.equal(packStoryItems(state,exp,[{name:'行李',weight: total - 1.1}]).ok,true);
    assert.equal(packStoryItems(state,exp,[],{water:1}).excessKg,1);
    const act = op => applySpireOp(state,config,op,()=>{});
    assert.equal(act(move('f1_1')).reason,'overweight');
    assert.equal(act(op('spire-discard',{index:0})).ok,true);
    assert.equal(act(move('f1_1')).ok,true);
    assert.equal(exp.pendingRoom.kind,'scavenge');
    assert.equal(exp.nodes[0].resolved,false);
});

test('自由 RP 按剩余负重拒收大宗物资，拒收后仍可消耗', () => {
    const state = replay([depart], '[surv:res|food|+4|领粮][surv:res|wood|+100|旧棚][surv:res|food|-1|吃饭]');
    assert.deepEqual(run(state).bagLoot, { food: 3 });
    assert.ok(state.diagnostics.some(d => d.code === 'overweight'));
    assert.equal(computeExpeditionCarryState(state, run(state)).usedKg, 1.5);
});

test('偏重、沉重影响移动与撤离，满载可减负但不能推进', () => {
    for (const [weight, cost, risk] of [[69, 10, 0], [70, 13, 10], [85, 16, 22]]) {
        const state = replay([depart]);
        const exp = run(state);
        const lead = state.survivors.byId.lead;
        Object.assign(lead, { stamina: 100, maxWeight: 100 });
        const before = computeExtractionAmbushChance(state, exp).percent;
        exp.bagLoot.water = weight;
        assert.equal(computeExtractionAmbushChance(state, exp).percent - before, risk);
        assert.ok(applySpireOp(state, config, move('f1_0'), () => {}).ok);
        assert.equal(lead.stamina, 100 - cost);
    }
});

test('十二种本地奇遇均允许探索、保底和绕行；选择锁定，确认才离开', () => {
    assert.equal(SPIRE_EVENTS.length, 12);
    for (const [eventId] of SPIRE_EVENTS.entries()) {
        for (const option of ['event:0', 'event:1', 'avoid']) {
            const state = replay([depart]);
            const exp = run(state);
            exp.spireMap.floors[0] = [{ id: 'local', floor: 1, kind: 'event', eventId, prevIds: [] }];
            const act = optionId => applySpireOp(state, config, { ...move('local'), optionId }, () => {});
            assert.ok(act().ok);
            assert.equal(exp.pendingRoom.eventId, eventId);
            assert.ok(act(option).ok, `${eventId}:${option}`);
            assert.ok(exp.pendingRoom.result);
            assert.equal(act(option).ok, false);
            assert.ok(act('continue').ok);
            assert.equal(exp.pendingRoom, null);
        }
    }
});

test('侦察标记与暗格互斥，休整恢复后无法再打磨', () => {
    const state = replay([depart]);
    const exp = run(state);
    exp.spireMap.floors = [[{ id: 's', floor: 1, kind: 'scout', prevIds: [] }],
        [{ id: 'r', floor: 2, kind: 'rest', prevIds: ['s'] }]];
    const act = (id, optionId) => applySpireOp(state, config, { ...move(id), optionId }, () => {});
    assert.ok(act('s').ok && act('s', 'mark').ok);
    assert.ok(exp.scouted && exp.scoutAdvantage);
    assert.equal(act('s', 'cache').ok, false);
    assert.ok(act('s', 'continue').ok && act('r').ok);
    const lead = state.survivors.byId.lead;
    Object.assign(lead, { hp: 40, maxHp: 100, injury: 60 });
    assert.ok(act('r', 'rest').ok);
    assert.equal(lead.hp, 70);
    assert.equal(act('r', 'upgrade:0').ok, false);
});

test('八职业亲征：游商三档不重名，密封档案车奇遇与商品只出主角职业卡', () => {
    assert.equal(fixedCardGroup(spireReward('card', 'legacy').card.id), 'warrior');
    assert.equal(fixedCardGroup(spireReward('card', 'unknown', 0, 'rare', 'unknown').card.id), 'general');
    const eventId = SPIRE_EVENTS.findIndex(([name]) => name === '密封档案车');
    for (const { id: occupation, archetype } of Object.values(SURVIVAL_OCCUPATION_STARTERS)) {
        const state = replayJournal([turn([{ ...start, protagonist: { name: '李明', occupation } }, depart])], config, { sessionId: 'spire' });
        const exp = run(state);
        const merchant = exp.spireMap.floors.flat().find(node => node.kind === 'merchant');
        const cards = merchant.stock.goods.filter(g => g.slot.kind === 'card').map(g => g.slot.card);
        assert.deepEqual(cards.map(c => c.rarity), ['common', 'uncommon', 'rare']);
        assert.equal(new Set(cards.map(c => c.name)).size, 3);
        assert.equal(merchant.stock.goods.filter(g => g.slot.templateRandom).length, 1);
        assert.equal(cards.filter(card => fixedCardGroup(card.id) === archetype).length, 2);
        for (const card of cards) assert.equal(cardArchetypeOf(card), archetype);
        const events = Array.from({ length: 128 }, (_, i) => spireReward('card', `test${i}`, 0, 'rare', archetype));
        assert.ok(events.every(slot => cardArchetypeOf(slot.card) === archetype));
        assert.ok(Math.abs(events.filter(slot => slot.templateRandom).length / events.length - 1 / 3) < 0.07);
        exp.spireMap.floors[0] = [{ id: 'archive', floor: 1, kind: 'event', eventId, prevIds: [] }];
        const act = optionId => applySpireOp(state, config, { ...move('archive'), optionId }, () => {});
        assert.ok(act().ok);
        assert.ok(act('event:0').ok);
        const card = exp.spireRewards.at(-1).slot.card;
        assert.equal(cardArchetypeOf(card), archetype);
        assert.equal(card.rarity, 'rare');
    }
});

test('游商后台批量命名：仅更新随机牌与当前房间，已购、重名、超时及非法回复安全回退', async () => {
    const exp = run(replay([depart]));
    const { spireMap } = exp;
    const merchants = spireMap.floors.flat().filter(node => node.kind === 'merchant');
    const merchant = merchants[0];
    const goods = merchant.stock.goods;
    const i = goods.findIndex(g => g.slot.templateRandom);
    const before = structuredClone(goods);
    const { id, archetype } = goods[i].slot.card;
    exp.pendingRoom = { kind: 'merchant', nodeId: merchant.id, stock: structuredClone(merchant.stock) };
    const options = { archetype, spireMap, biome: spireMap.biome, destName: exp.destName };
    let requests = 0;
    const named = await planSpireLlmCardNames({ ...options, llm: { request: async prompt => {
        requests++;
        const { cards } = JSON.parse(prompt.user);
        assert.equal(cards.length, merchants.length);
        return JSON.stringify({ cards: cards.map(c => ({ key: c.key, name: '车队急援', origin: '断桥车队的交换品', template: 'guard' })) });
    } } });
    assert.equal(requests, 1);
    assert.deepEqual(goods, before);
    assert.equal(applySpireLlmCardNames(exp, { [id]: { name: goods[i === 0 ? 1 : 0].slot.name } }), false);
    assert.ok(applySpireLlmCardNames(exp, named));
    assert.equal(applySpireLlmCardNames(exp, named), false);
    assert.equal(goods[i].slot.name, '车队急援');
    assert.equal(goods[i].slot.origin, '断桥车队的交换品');
    assert.equal(goods[i].slot.card.id, id);
    assert.ok(normalizeCard(goods[i].slot.card).ok);
    assert.deepEqual(exp.pendingRoom.stock.goods, goods);
    for (let j = 0; j < goods.length; j++) if (j !== i) assert.deepEqual(goods[j], before[j]);
    const replayed = replayJournal([turn([start, depart])], { ...config,
        spireCardNames: { seed: exp.seed, destId: exp.destId, cards: named },
    }, { sessionId: 'spire' });
    assert.deepEqual(run(replayed).spireMap, spireMap);
    exp.pendingRoom.stock.goods[i].sold = true;
    assert.equal(applySpireLlmCardNames(exp, { [id]: { name: '迟到改名' } }), false);
    assert.equal(goods[i].slot.name, '车队急援');
    for (const request of [async () => 'not JSON', () => new Promise(() => {})]) {
        assert.equal(await planSpireLlmCardNames({ ...options, llm: { request }, timeoutMs: 10 }), null);
    }
});

test('游商多次选购、实物拒收原子性与单点删牌；休整不重复', () => {
    const state = replay([depart]);
    const exp = run(state);
    const merchant = exp.spireMap.floors.flat().find(node => node.kind === 'merchant');
    const rest = { kind: 'rest', id: 'rest', floor: 2, prevIds: [merchant.id] };
    exp.spireMap.floors = [[{ ...merchant, floor: 1 }], [rest]];
    const act = (nodeId, optionId) => applySpireOp(state, config, { ...move(nodeId), optionId }, () => {});
    const choose = option => act(merchant.id, option);
    assert.ok(choose().ok);
    assert.equal(act('rest').reason, 'spire-pending');
    assert.ok(choose('buy:0').ok);
    assert.equal(choose('buy:0').ok, false);
    exp.bagLoot.water = computeExpeditionCarryState(state, exp).capacityKg;
    const snapshot = structuredClone(exp);
    assert.equal(choose('buy:3').reason, 'overweight');
    assert.deepEqual(exp, snapshot);
    exp.bagLoot = {};
    assert.ok(choose('buy:3').ok);
    assert.ok(choose('buy:5').ok);
    assert.equal(exp.bagItems.length, 2);
    assert.ok(choose('purge:0').ok);
    assert.equal(choose('purge:1').reason, 'spire-purge-used');
    assert.ok(choose('leave').ok);
    assert.ok(act('rest').ok);
    const lead = state.survivors.byId.lead;
    lead.hp = 50;
    assert.ok(act('rest', 'upgrade:1').ok);
    assert.equal(act('rest', 'rest').ok, false);
    assert.equal(lead.hp, 50);
    assert.equal(exp.spireRewards.at(-1).action, 'upgrade');
});

test('亲征奇遇随草稿重放；白名单、超时与救人结算', async () => {
    const item = { title: '堤坝', scene: '水底有灯光。', action: '抛绳', success: '脱险', failure: '绳断', safe: '看水位', clue: '水位下降', stat: 'str', stamina: -20, points: 999, resources: { ammo: 999 } };
    const plan = request => planSpireStories({ request }, config.destinations[0], () => true, 10);
    assert.equal(await plan(() => 'bad'), null);
    let signal;
    assert.equal(await plan((_, opts) => { signal = opts.signal; return new Promise(() => {}); }), null);
    assert.equal(signal.aborted, true);
    let current = true;
    assert.equal(await planSpireStories({ request: () => {
        current = false; return JSON.stringify([item]);
    } }, config.destinations[0], () => current), null);
    const stories = await plan(() => JSON.stringify([item, { ...item, title: '<bad>' }]));
    assert.equal(stories.length, 1);
    assert.equal(stories[0].stamina, 6);
    assert.equal(stories[0].points, 25);
    assert.equal(stories[0].resources, undefined);
    const op = { ...depart, spireStories: stories };
    assert.ok(validateOp(op).ok);
    assert.equal(validateOp({ ...op, leader: 'm2' }).ok, false);
    assert.equal(validateOp({ ...op, spire: false }).ok, false);
    assert.equal(validateOp({ ...op, spireStories: [{ ...stories[0], rescue: true }] }).ok, false);
    assert.equal(validateOp({ ...op, spireStories: [item] }).ok, false);
    for (let i = 0; i < 30; i++) {
        const state = replay([op], '', `seed-${i}`);
        const exp = run(state);
        const event = exp.spireMap.floors.flat().find(n => n.kind === 'event');
        assert.deepEqual(event.story, stories[0]);
        exp.spireMap.floors[0] = [{ ...event, floor: 1, id: `rescue${i}` }];
        const act = optionId => applySpireOp(state, config, { ...move(`rescue${i}`), optionId }, () => {});
        assert.ok(act().ok);
        assert.ok(act('event:0').ok);
        assert.equal(act('event:0').ok, false);
        if (exp._visitorMet) {
            assert.match(exp.pendingRoom.result, /抵达营地外围/);
            assert.doesNotMatch(exp.pendingRoom.result, /成员页|可招募/);
            assert.ok(Object.values(state.survivors.byId).some(s => s.status === 'wild'));
            return;
        }
    }
    assert.fail('未触发救援');
});

test('亲征多种奇遇去重，救援优先，奖励只由本地题材映射决定', async () => {
    const story = { scene: '断桥边亮着灯。', action: '架梯', success: '梯子架稳了。', failure: '断裂', safe: '观察', clue: '水位下降', stat: 'str', stamina: 8, points: 15 };
    const plan = kinds => planSpireStories({ request: () => JSON.stringify(kinds.map((kind, i) => ({
        ...story, title: `桥墩${i}`, kind, rescue: true, reward: 'weapon', resources: { ammo: 100 },
    }))) }, config.destinations[0]);
    const stories = await plan(['repair', 'salvage', 'rescue', 'survey']);
    assert.deepEqual(stories.map(s => s.kind), ['rescue', 'repair', 'salvage', 'survey']);
    assert.deepEqual(stories.map(s => spireRoomEvent({ story: s })[2][1]), [
        { rescue: true }, { resources: { water: 2 } }, { resources: { scrap: 2 } }, { reward: 'card' },
    ].map(effect => ({ stat: 'str', stamina: 8, ...effect })));
    assert.deepEqual((await plan(['repair', 'repair', '__proto__', 'constructor'])).map(s => s.kind), ['repair']);
    assert.equal(await plan(['evil', null, ['rescue']]), null);
    assert.equal(validateOp({ ...depart, spireStories: [{ ...stories[0], kind: 'evil' }] }).ok, false);
    const op = { ...depart, spireStories: stories };
    assert.ok(validateOp(op).ok);
    const rooms = run(replay([op])).spireMap.floors.flat().filter(n => n.kind === 'event');
    assert.deepEqual(rooms.map(n => n.story), stories.slice(0, rooms.length));
});
