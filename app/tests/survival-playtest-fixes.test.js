import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { createDraftsStore } from '../src/survival/turn-journal/drafts-store.js';
import { replayJournal } from '../src/survival/turn-journal/replay.js';
import { createTurnComposer } from '../src/survival/turn-composer.js';
import { applyBuildDemolish, formatCampBrief } from '../src/survival/camp-engine.js';
import { buildWastelandV2Kit, buildWastelandV3Kit } from '../src/survival/sprite/kits.js';
import { describeSpriteRecipe, inferGenderFromText, mergeSpriteDescription, rollRecipe } from '../src/survival/sprite/recipe.js';
import { applyBodyCompanionTags, attachFixedSpriteDescription } from '../src/survival/survivor-engine.js';
import { createCampNpcInteraction } from '../src/survival/camp-npc-interaction.js';
import { applyRaidCombatReport, registerTimelineRaids, resolveRaidAutoDefense } from '../src/survival/edict-raid-engine.js';
import { buildAmbientChatter, buildDeepInteractionPrompt } from '../src/survival/camp-interaction.js';
import { buildLedExpeditionCommandPrompt, buildLedExpeditionDepartPrompt } from '../src/survival/expedition-planner.js';
import { renderRingMapHtml } from '../src/visual/survival/camp-panel-map.js';

function getConfig() {
    const res = validateSurvivalConfig(buildSampleSurvivalConfig());
    assert.equal(res.ok, true);
    return res.value;
}

test('P0-1: turnComposer preserves concurrent camp ops enqueued during in-flight LLM generation and migrates them to new headTurnId', async () => {
    const draftsStore = createDraftsStore({ indexedDB: null });
    const turns = [{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: `开局\n${formatTurnBlock({ batchId: 'b-init', ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p01' }] }).block}`,
        body: '营地建立。',
    }];
    const scope1 = { sessionId: 'sess-p01', branchId: 'main', headTurnId: 't-1' };
    await draftsStore.enqueueOp(scope1, { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' });

    let status = 'published';
    let revision = 1;
    const listeners = new Set();

    const logicalSource = {
        async read() {
            const head = turns[turns.length - 1];
            return {
                ok: true,
                state: 'ready',
                sessionId: 'sess-p01',
                branchId: 'main',
                revision,
                headTurnId: head.turnId,
                currentBody: head.body,
                status,
                snapshotToken: `tok-${revision}`,
                turns: turns.map((t) => ({ ...t })),
            };
        },
        subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
    };

    const composer = createTurnComposer({
        logicalSource,
        draftsStore,
        pollIntervalMs: 10,
        defaultTimeoutMs: 2000,
        submitZeroLayerInput: async (input) => {
            status = 'busy';
            revision += 1;
            // 模拟玩家在 AI 生成期间并发在营地面板操作：开工 lot-1b + 推进一天
            await draftsStore.enqueueOp(scope1, { v: 1, op: 'build-start', lotId: 'lot-1b', buildingId: 'tent' });
            await draftsStore.enqueueOp(scope1, { v: 1, op: 'clock', advance: 4, reason: 'concurrent-day' });
            setTimeout(() => {
                turns.push({ turnId: 't-2', parentTurnId: 't-1', ordinal: 2, input, body: '探索完成。' });
                status = 'published';
                revision += 1;
                for (const fn of listeners) fn({ kind: 'changed' });
            }, 25);
            return { ok: true };
        },
    });

    const res = await composer.submitTurn({ playerText: '继续探索' });
    assert.equal(res.ok, true);
    assert.equal(res.headTurnId, 't-2');

    // 旧 head (t-1) 中已提交的 lot-1a 应清空，而并发新增的 lot-1b 与 clock 应完整迁移到新 head (t-2)！
    const oldDraft = await draftsStore.load(scope1);
    assert.equal(oldDraft.draft?.items?.length || 0, 0, 'old head scope should have no leftover drafts');

    const newDraft = await draftsStore.load({ sessionId: 'sess-p01', branchId: 'main', headTurnId: 't-2' });
    assert.equal(newDraft.ok, true);
    assert.equal(newDraft.draft?.items?.length, 2, 'both concurrent ops added during generation must survive');
    assert.equal(newDraft.draft.items[0].op.lotId, 'lot-1b');
    assert.equal(newDraft.draft.items[1].op.op, 'clock');
    assert.equal(newDraft.draft.items[1].op.advance, 4);
});

test('P0-2: build-demolish refunds 50% cost, releases workers, preserves unlocked ring 2, and protects core/active project', () => {
    const cfg = getConfig();
    cfg.scenarios.shelter.startingResources = { wood: 60, scrap: 60, food: 60, water: 60 };
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-p02-1',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p02' },
                { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'wall' },
                { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
                { v: 1, op: 'clock', advance: 4 },
                { v: 1, op: 'clock', advance: 4 },
                { v: 1, op: 'clock', advance: 4 },
                { v: 1, op: 'build-upgrade', lotId: 'lot-1a', buildingId: 'wall', level: 2 },
                { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
                { v: 1, op: 'clock', advance: 4 },
                { v: 1, op: 'clock', advance: 4 },
                { v: 1, op: 'clock', advance: 4 },
                { v: 1, op: 'clock', advance: 4 },
            ],
        }).block,
        body: '围墙竣工。',
    };
    const before = replayJournal([t1], cfg, { sessionId: 'sess-p02' });
    assert.equal(before.camp.lots['lot-1a'].building?.buildingId, 'wall');
    assert.equal(before.camp.unlockedRing, 2, 'wall should unlock ring 2');

    // 核心地块不允许拆除
    const coreLot = Object.values(before.camp.lots).find((l) => l.ring === 0);
    assert.ok(coreLot, 'core lot should exist');
    const coreAttempt = applyBuildDemolish(before.camp, cfg, { v: 1, op: 'build-demolish', lotId: coreLot.id });
    assert.equal(coreAttempt.ok, false);
    assert.equal(coreAttempt.reason, 'core-protected');

    // 派人驻守 wall 后再拆除：返还 50% 成本、释放驻守人力、且不锁回第 2 环
    const woodBefore = before.camp.resources.wood;
    const scrapBefore = before.camp.resources.scrap;
    const [lv1, lv2] = cfg.buildings.find((b) => b.id === 'wall').levels;

    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-p02-2',
            ops: [
                { v: 1, op: 'assign', survivorId: 'lead', post: 'lot-1a' },
                { v: 1, op: 'build-demolish', lotId: 'lot-1a', buildingId: 'wall' },
            ],
        }).block,
        body: '拆除腾出地块。',
    };
    const after = replayJournal([t1, t2], cfg, { sessionId: 'sess-p02' });
    assert.equal(after.camp.lots['lot-1a'].building, null, 'lot should be empty after demolish');
    assert.equal(after.camp.assignments.lead, undefined, 'stationed worker should be released');
    assert.equal(after.camp.unlockedRing, 2, 'demolishing wall must not re-lock ring 2');
    assert.equal(after.camp.resources.wood, woodBefore + Math.floor((lv1.cost.wood + lv2.cost.wood) * 0.5));
    assert.equal(after.camp.resources.scrap, scrapBefore + Math.floor((lv1.cost.scrap + lv2.cost.scrap) * 0.5));
});

test('P0-3 & Directive-2: male companion infers masc base and fixed sprite details are written into character appearance & prompts', () => {
    const kit = buildWastelandV2Kit();
    assert.equal(inferGenderFromText('罗川 商队司机兼修理工，满手油污、沉稳寡言'), 'masc');
    assert.equal(inferGenderFromText('苏禾 流浪草药师，二十五岁清瘦女性'), 'fem');

    // 多次不同种子下，男性司机/修理工绝对不会抽到女性素体
    for (let i = 0; i < 20; i += 1) {
        const res = rollRecipe(kit, {
            seed: `luochuan-${i}`,
            appearanceText: '罗川 商队司机兼修理工，沉稳实用主义',
        });
        assert.equal(res.ok, true);
        assert.ok(res.recipe.picks.base.startsWith('masc_') || res.recipe.picks.base === 'youth_slim',
            `expected male base for 罗川, got ${res.recipe.picks.base}`);
        assert.ok(!res.recipe.picks.base.startsWith('fem_'), `罗川 must never roll female base, got ${res.recipe.picks.base}`);
    }

    // 固化立绘描述写入人物 appearance 与 spriteDesc，且注入营地简报/互动/探险提示词
    const cfg = getConfig();
    const state = replayJournal([{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-dir2-1',
            ops: [{
                v: 1,
                op: 'start',
                scenario: 'shelter',
                difficulty: 'standard',
                // 保证罗川通过口才检定；在野访客不会列入成员外貌简报。
                seed: 'dir2-seed-1',
                protagonist: {
                    name: '沈青禾',
                    occupation: '退役工兵',
                    appearance: '冷静干练',
                    recipe: {
                        kitId: 'wasteland-v2',
                        kitVersion: '1.1.1',
                        seed: 'lead-s',
                        picks: { base: 'fem_young', outfit: 'tactical_vest', hair: 'ponytail', gear: 'goggles' },
                        palette: { hair: '#231f20' },
                        body: { height: 'tall', build: 'slim', bust: 'medium' },
                    },
                },
            }],
        }).block,
        body: '[surv:companion|罗川|商队司机兼修理工|满手油污、穿着耐脏工装]',
    }], cfg, { sessionId: 'sess-dir2' });

    const lead = state.survivors.byId.lead;
    assert.ok(lead.spriteDesc && lead.spriteDesc.length > 8, 'protagonist must have spriteDesc');
    assert.equal(lead.spriteAppearance, lead.spriteDesc, 'P0-5: spriteAppearance must equal spriteDesc');
    assert.ok(lead.narrativeAppearance.includes('冷静干练'), 'P0-5: narrativeAppearance preserves protagonist appearance');
    assert.ok(!lead.narrativeAppearance.includes(lead.spriteAppearance), 'P0-5: narrativeAppearance must stay separate from spriteAppearance');
    assert.equal(lead.appearance, lead.narrativeAppearance, 'P0-5: appearance must NOT hard-concatenate spriteDesc');
    // 幂等防重复校验：即使多次刷新或经历旧存档 recipe-edit，也不得污染叙事外貌
    const prevLeadApp = lead.appearance;
    attachFixedSpriteDescription(lead, 'wasteland-v2');
    assert.equal(lead.appearance, prevLeadApp, 'attachFixedSpriteDescription must be idempotent');

    const companions = Object.values(state.survivors.byId).filter((s) => s.name === '罗川');
    assert.equal(companions.length, 1);
    const luo = companions[0];
    assert.equal(luo.status, 'member');
    assert.ok(!luo.recipe.picks.base.startsWith('fem_'), `罗川 companion tag must not roll female base, got ${luo.recipe.picks.base}`);
    assert.ok(luo.spriteDesc && luo.spriteAppearance === luo.spriteDesc, 'companion must retain separated spriteAppearance/spriteDesc');
    assert.equal(luo.narrativeAppearance, '满手油污、穿着耐脏工装');
    const firstDesc = luo.spriteDesc;
    const companionKit = buildWastelandV3Kit();
    assert.equal(luo.recipe.kitId, companionKit.kitId);
    const rig = companionKit.layers.find(l => l.id === 'base').parts.find(p => p.id === luo.recipe.picks.base).meta.rig;
    const altHair = companionKit.layers.find(l => l.id === 'hair').parts
        .find(p => p.meta.rig === rig && p.id !== luo.recipe.picks.hair).id;
    luo.recipe = { ...luo.recipe, picks: { ...luo.recipe.picks, hair: altHair } };
    attachFixedSpriteDescription(luo);
    assert.notEqual(luo.spriteDesc, firstDesc, 'changing hair part must update spriteDesc');
    assert.equal(luo.spriteAppearance, luo.spriteDesc);
    assert.ok(!luo.appearance.includes(firstDesc), 'updating recipe must never pollute narrative appearance');
    assert.ok(luo.appearance.includes('满手油污'), 'raw narrative appearance must be preserved');

    const brief = formatCampBrief(state, cfg, 900);
    assert.ok(brief.includes(lead.spriteDesc.slice(0, 8)), 'camp brief should carry protagonist fixed appearance');
    assert.ok(brief.includes(luo.spriteDesc.slice(0, 8)), 'camp brief should carry companion fixed appearance');

    const deepPrompt = buildDeepInteractionPrompt({
        lead,
        participants: [luo],
        camp: state.camp,
        clock: state.clock,
        config: cfg,
    });
    assert.ok(deepPrompt.includes('满手油污'), 'deep interaction prompt must include companion narrative appearance');

    const departPrompt = buildLedExpeditionDepartPrompt({
        expedition: { expId: 'exp_1', destName: '旧诊所', squad: ['lead', luo.id], durationDays: 1 },
        squadMembers: [lead, luo],
        dest: { name: '旧诊所', desc: '废弃诊所', danger: 'medium' },
        camp: state.camp,
        clock: state.clock,
    });
    assert.ok(departPrompt.includes('满手油污'), 'led expedition prompt must include companion narrative appearance');

    const cmdPrompt = buildLedExpeditionCommandPrompt({
        expedition: { expId: 'exp_1', destName: '旧诊所', squad: ['lead', luo.id] },
        squadMembers: [lead, luo],
        dest: { name: '旧诊所', desc: '废弃诊所', danger: 'medium' },
        commandText: '撬开药柜',
        camp: state.camp,
        clock: state.clock,
    });
    assert.equal(cmdPrompt.playerText, '撬开药柜', 'P1-5: led expedition command playerText only contains player action');
    const cmdGuide = cmdPrompt.turnPrompts.find((p) => p.position === 'system');
    assert.ok(cmdGuide && cmdGuide.content.includes('本轮剧情必须发生在「旧诊所」现场，严禁在未撤离前突然切回'), 'P1-5: system guide must lock the actual destination without overriding the preset scene');
    assert.doesNotMatch(cmdGuide.content, /\[igs-scene:/);
});

test('P1-1: renderRingMapHtml excludes active roamers from hanging building workers (zero duplicate avatar)', () => {
    const cfg = getConfig();
    const state = replayJournal([{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-p11-1',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p11' },
                { v: 1, op: 'build-start', lotId: 'lot-1a', buildingId: 'well' },
                { v: 1, op: 'assign', survivorId: 'lead', post: 'build:lot-1a' },
            ],
        }).block,
        body: '开建集水井。',
    }], cfg, { sessionId: 'sess-p11' });

    const html = renderRingMapHtml({
        camp: state.camp,
        config: cfg,
        selectedLotId: 'lot-1a',
        survivors: state.survivors.byId,
        roamers: [{ id: 'lead', name: '营长', x: 50, y: 50, activity: '正在处理事件' }],
    });

    const leadMatches = html.match(/data-camp-select-lot="lot-1a"[\s\S]*?igs-camp-lot-worker/g) || [];
    assert.equal(leadMatches.length, 0, 'lead roaming on map must not also appear as hanging worker on lot-1a');
    assert.ok(html.includes('decoding="sync"'), 'P2-3: terrain map should use decoding="sync"');
});

test('P1-2: private NPC chat strips leaked </surv:favor> and all [surv:...] tags cleanly', async () => {
    const npcChat = createCampNpcInteraction({
        secondaryLlm: {
            async request() {
                return { text: '“你把药柜锁好了吗？”罗川压低声音。[surv:favor|罗川|+2|并肩警戒]</surv:favor><surv:note>x</surv:note>' };
            },
        },
    });
    const res = await npcChat.send({
        survivorId: 'comp_1',
        survivorName: '罗川',
        survivorProfile: { id: 'comp_1', name: '罗川', roleTitle: '司机', appearance: '青年男性，短发', status: 'member', dims: { 好感: 20 } },
        playerText: '今晚我来守前半夜。',
    });
    assert.equal(res.ok, true);
    assert.ok(!res.reply.includes('</surv:favor>'), 'must strip leaked closing XML tag');
    assert.ok(!res.reply.includes('[surv:'), 'must strip bracket surv tags');
    assert.ok(!res.reply.includes('<surv:'), 'must strip any XML surv tags');
    assert.ok(res.reply.includes('你把药柜锁好了吗'), 'clean narrative text must remain intact');
});

test('P1-4: Day 14 raid victory and auto-defense both append structured 营地纪要 chronicle entries', () => {
    const cfg = getConfig();
    const state = replayJournal([{
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-p14-1',
            ops: [{ v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'p14' }],
        }).block,
        body: '开局。',
    }], cfg, { sessionId: 'sess-p14' });

    const raidNode = cfg.timeline.find((n) => n.kind === 'raid');
    assert.ok(raidNode, 'sample config should have a raid node');
    state.clock.day = raidNode.day;
    registerTimelineRaids(state, cfg, [raidNode], { sessionId: 'sess-p14' });

    // 分支 A：亲战胜利写纪要
    const stateFight = structuredClone(state);
    const raid = stateFight.raids.byId[raidNode.id];
    const fightRes = applyRaidCombatReport(stateFight, cfg, {
        v: 1,
        op: 'combat-report',
        combatId: raid.combatId,
        reportId: 'rep-raid-1',
        outcome: 'victory',
        used: [],
        wounds: [],
        growth: {},
    });
    assert.equal(fightRes.ok, true);
    assert.ok(Array.isArray(stateFight.chronicles) && stateFight.chronicles.some((c) => c.id === `chr_raid_${raid.id}` && c.overview.includes('击退')),
        'raid fight victory must append a raid chronicle entry');

    // 分支 B：防线自动迎击写纪要
    const stateAuto = structuredClone(state);
    const autoRes = resolveRaidAutoDefense(stateAuto, cfg, raidNode.id, { sessionId: 'sess-p14' });
    assert.equal(autoRes.ok, true);
    assert.ok(Array.isArray(stateAuto.chronicles) && stateAuto.chronicles.some((c) => c.id === `chr_raid_${raid.id}`),
        'raid auto defense must append a raid chronicle entry');
});

test('P2-2: Day 1 ambient chatter never mentions 昨晚 / 昨夜', () => {
    const speaker = { id: 'm1', name: '老陶', status: 'member', roleTitle: '木工' };
    const listener = { id: 'lead', name: '沈青禾', status: 'member', roleTitle: '营长' };
    for (let seed = 0; seed < 50; seed += 1) {
        const line = buildAmbientChatter({
            speaker,
            listener,
            camp: { morale: 55, assignments: {}, resources: { food: 10, water: 10, wood: 10 } },
            clock: { day: 1, slotIndex: 0 },
            seed,
        });
        assert.ok(!/昨晚|昨夜/.test(line), `Day 1 chatter must not mention 昨晚/昨夜, got: ${line}`);
    }
});

test('A+B Survivor Actions: post-establish companion runs persuasion check, treat queues work, gift grants buff, and spar boosts formal member ability', () => {
    const cfg = getConfig();
    cfg.lots[1].initialBuilding = { buildingId: 'clinic', level: 1 };
    const t1 = {
        turnId: 't-1',
        parentTurnId: null,
        ordinal: 1,
        input: formatTurnBlock({
            batchId: 'b-ab-1',
            ops: [
                { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ab-seed', protagonist: { name: '沈青禾', occupation: '战地医护' } },
            ],
        }).block,
        body: '[surv:companion|罗川|商队司机兼修理工|高瘦男司机]',
    };
    const s1 = replayJournal([t1], cfg, { sessionId: 'sess-ab' });
    const luo = Object.values(s1.survivors.byId).find((s) => s.name === '罗川');
    assert.ok(luo, 'companion 罗川 should exist');
    // 建营后正文 [surv:companion|...] 必须经过魅力/口才交涉检定（而非无条件直招）
    assert.ok(luo.lastPersuasionCheck && typeof luo.lastPersuasionCheck.dc === 'number', 'post-establishment companion tag must run persuasion check');
    assert.ok(['member', 'wild'].includes(luo.status), 'companion becomes member on pass or wild visitor on fail');

    // 使用正式成员（若罗川已过检定入队则用罗川，否则使用既有正式成员 m1）执行包扎/配给/切磋验证
    const targetMember = luo.status === 'member'
        ? luo
        : Object.values(s1.survivors.byId).find((s) => s && s.id !== 'lead' && s.status === 'member');
    assert.ok(targetMember && targetMember.status === 'member', 'must have a formal camp member for treat/gift/spar verification');

    const medBefore = s1.camp.resources.meds;
    const foodBefore = s1.camp.resources.food;
    const favorBefore = Number(targetMember.dims?.好感) || 0;
    const sumAbBefore = ['str', 'con', 'dex', 'wis', 'int'].reduce((acc, k) => acc + (targetMember.abilities[k] || 10), 0);

    // 模拟一次战伤后再执行：包扎疗伤(treat) + 额外配给(gift) + 联合特训(spar)
    const t2 = {
        turnId: 't-2',
        parentTurnId: 't-1',
        ordinal: 2,
        input: formatTurnBlock({
            batchId: 'b-ab-2',
            ops: [
                { v: 1, op: 'combat-report', combatId: 'c-ab', reportId: 'r-ab', outcome: 'victory', used: [], wounds: [{ survivorId: targetMember.id, label: '轻度负伤', severity: 'minor' }], growth: {} },
                { v: 1, op: 'survivor-action', survivorId: targetMember.id, action: 'treat' },
                { v: 1, op: 'survivor-action', survivorId: targetMember.id, action: 'gift', resource: 'food' },
                { v: 1, op: 'survivor-action', survivorId: targetMember.id, action: 'spar' },
            ],
        }).block,
        body: '完成营地整备。',
    };
    const s2 = replayJournal([t1, t2], cfg, { sessionId: 'sess-ab' });
    const memberAfter = s2.survivors.byId[targetMember.id];
    assert.equal(memberAfter.wounds.length, 1, 'treatment must not cure a wound before completion');
    assert.equal(s2.camp.workQueue[0].targetSurvivorId, targetMember.id);
    assert.equal(s2.camp.resources.meds, medBefore - 1, 'treat must spend 1 meds');
    assert.equal(s2.camp.resources.food, foodBefore - 1, 'gift must spend 1 food');
    assert.ok(memberAfter.motivatedUntilDay >= 2, 'gift must grant motivatedUntilDay buff');
    const sumAbAfter = ['str', 'con', 'dex', 'wis', 'int'].reduce((acc, k) => acc + (memberAfter.abilities[k] || 10), 0);
    assert.equal(sumAbAfter, sumAbBefore + 1, 'spar must permanently raise one ability by +1');
    assert.equal(memberAfter.dims.好感, favorBefore + 8, 'only gift(+5) and spar(+3) raise favor');
});
