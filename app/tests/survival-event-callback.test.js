import { directorReply, emptyWorldInfo } from './survival-director-fixture.js';
import { createShujukuSecondaryLlm } from '../src/host/shujuku-secondary-llm.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleSurvivalConfig, validateSurvivalConfig } from '../src/survival/config/schema.js';
import { formatTurnBlock } from '../src/survival/turn-journal/block.js';
import { eventCheckId, eventVisitorId, validateOp } from '../src/survival/turn-journal/ops-schema.js';
import { replayJournal, replayWithPendingDrafts } from '../src/survival/turn-journal/replay.js';
import { compactPendingDraftOps, projectSurvivalPromptInput } from '../src/survival/turn-composer.js';
import {
    applyEventResolveOp, applyEventSpawnOp, createInitialEventsState, planEventCallback,
    settleExpiredSpecialEvents,
} from '../src/survival/camp-events.js';
import { buildDirectorPromptMessages, buildEventSpawnOp, createCampEventDirector, evaluateDirectorEventPreconditions } from '../src/survival/camp-event-director.js';
import { buildImmersiveEventOpeningPrompt } from '../src/survival/camp-event-runner.js';
import { applyThreatPlanOp, ensureActiveThreat, factionPressure, generateFallbackThreatPlan } from '../src/survival/threat-intel-engine.js';
import { evaluateAwayCampRaidWarning } from '../src/survival/edict-raid-engine.js';
import { createInitialDiplomacyState, settleDiplomacyDaily } from '../src/survival/faction-diplomacy-engine.js';

const config = validateSurvivalConfig(buildSampleSurvivalConfig()).value;
const start = { v: 1, op: 'start', scenario: 'shelter', difficulty: 'standard', seed: 'ashes', protagonist: { name: '林野', occupation: '工兵' } };
const spawn = { v: 1, op: 'event-spawn', eventId: 'gate', day: 1, kind: 'urgent', badgeLabel: '哨声', title: '铁锈帮堵门',
    summary: '老陶抓住探子。', npcId: 'm1', npcName: '老陶', choices: [{ id: 'kill', label: '处决探子', outcomeText: '老陶埋下那枚铜哨。' }] };
const resolve = { v: 1, op: 'event-resolve', eventId: 'gate', choiceId: 'kill' };
const ending = { ...resolve, remember: true };
const turn = (ordinal, ops, body = '') => ({ ordinal, turnId: `t${ordinal}`, input: formatTurnBlock({ batchId: `test_${ordinal}`, ops }).block, body });
const history = [turn(1, [start, spawn]), turn(2, [resolve, { v: 1, op: 'clock', advance: 1 }])];
const silent = /伏笔|回调|权重|震慑值|seed|echo:|event-afterword/i;
const fresh = [history[0], turn(2, [ending])];

// 在独立 d5e1c3d3 工作树重放上面的两层，直接保存结果，不在测试时依赖 Git 或外部文件。
const legacy = {
    "threat": {
        "active": {
            "id": "thr_d1_1_188s",
            "archetype": "acid_rain",
            "title": "黄绿强酸腐蚀暴雨",
            "omen": "天际堆积着发绿的铁灰云团，集水井打上来的井水隐约带着发涩的金属焦味……",
            "targetLabel": "菜圃、集水井与露天屋顶",
            "targetLots": [],
            "severity": 26,
            "maxIntel": 5,
            "countdownSlots": 9,
            "totalSlots": 10,
            "intelLevel": 0,
            "cluesFound": [],
            "eliminatedArchetypes": [],
            "clueBank": [
                {
                    "channel": "npc-chat",
                    "specialty": "medic",
                    "text": "试过井边积水，酸得发舌——北边飘来的不是普通暴雨，是能啃穿铁皮与菜苗的腐蚀酸雨！"
                },
                {
                    "channel": "recon",
                    "specialty": "watch",
                    "text": "高处望去，酸云正压向砖窑，露天菜圃、集水井和拆柴棚屋顶都将首当其冲。"
                },
                {
                    "channel": "igs-event",
                    "specialty": "any",
                    "text": "老手提醒：若不提前盖油布、换炭芯、备面罩，这场酸雨能让户外设施耐久暴跌、井水彻底变毒！"
                }
            ],
            "counterIds": [
                "acid_tarps",
                "charcoal_filter",
                "gasmask_serum"
            ],
            "weaknessText": "防酸油布可护住菜圃与屋顶，活性炭滤芯能防止水井中毒并反蓄净水，防毒面具防酸雾灼肺。",
            "isCombatThreat": false,
            "aiGenerated": false,
            "spawnedDay": 1,
            "status": "approaching"
        },
        "history": [],
        "lastPlannedDay": 1,
        "lastResolution": null
    },
    "events": {
        "byId": {
            "gate": {
                "id": "gate",
                "day": 1,
                "expiresDay": 2,
                "kind": "urgent",
                "autoPopup": true,
                "code": "ai_director",
                "onceOnly": false,
                "aiGenerated": true,
                "badgeLabel": "哨声",
                "title": "铁锈帮堵门",
                "summary": "老陶抓住探子。",
                "storyLead": "老陶抓住探子。",
                "memoryHook": "",
                "anchorType": "map",
                "anchorId": null,
                "npcId": "m1",
                "npcName": "老陶",
                "xPct": 50,
                "yPct": 44,
                "status": "resolved",
                "choices": [
                    {
                        "id": "kill",
                        "label": "处决探子",
                        "outcomeText": "老陶埋下那枚铜哨。"
                    }
                ],
                "onIgnore": {
                    "favorDelta": 0,
                    "morale": -3,
                    "resources": null,
                    "note": "暂未处置「铁锈帮堵门」。"
                },
                "resolution": "处决探子",
                "chosenId": "kill",
                "checkOutcome": null,
                "persuasionCheck": null,
                "outcomeText": "老陶埋下那枚铜哨。"
            }
        },
        "spawnedDays": [
            1
        ],
        "triggeredHistory": {
            "title:铁锈帮堵门": 1
        },
        "onceTriggeredIds": [],
        "ops": [
            {
                "v": 1,
                "op": "event-spawn",
                "eventId": "gate",
                "day": 1,
                "turnId": "t1",
                "ordinal": 1
            },
            {
                "v": 1,
                "op": "event-resolve",
                "eventId": "gate",
                "choiceId": "kill",
                "turnId": "t2",
                "ordinal": 2
            }
        ]
    },
    "chronicles": [
        {
            "id": "chr_ev_res_gate_kill",
            "kind": "event",
            "day": 1,
            "slotName": "清晨",
            "slotIndex": 0,
            "writeSeq": 1,
            "title": "第1天·处置「哨声」",
            "overview": "面对「铁锈帮堵门」，营长当机立断选择「处决探子」。",
            "details": "老陶埋下那枚铜哨。 决策变动：稳妥处置。",
            "impact": "稳妥处置",
            "summary": "面对「铁锈帮堵门」，营长当机立断选择「处决探子」。 老陶埋下那枚铜哨。 决策变动：稳妥处置。 变动：稳妥处置",
            "participants": [
                "老陶"
            ],
            "location": "旧火塘重启",
            "outcome": "resolved",
            "tags": [
                "即时决策",
                "突发险情"
            ],
            "turnId": null,
            "ordinal": null,
            "source": "ai-director-event",
            "salience": "normal"
        }
    ],
    "survivors": {
        "byId": {
            "lead": {
                "id": "lead",
                "name": "林野",
                "status": "member",
                "gender": "masc",
                "recipe": {
                    "kitId": "wasteland-v3",
                    "kitVersion": "3.0.0",
                    "seed": "ashes|lead|林野|工兵",
                    "gender": "masc",
                    "picks": {
                        "base": "masc_young",
                        "outfit": "engineer",
                        "hair": "masc_curtain"
                    },
                    "body": {
                        "height": "average",
                        "build": "average"
                    },
                    "palette": {
                        "hair": "#a9b0ba"
                    }
                },
                "abilities": {
                    "str": 14,
                    "dex": 11,
                    "con": 14,
                    "int": 12,
                    "wis": 11,
                    "cha": 10
                },
                "dims": {
                    "好感": 0,
                    "信任": 0,
                    "愧疚": 0
                },
                "daily": {
                    "day": 1,
                    "gained": {},
                    "dropped": 0
                },
                "wounds": [],
                "injury": 0,
                "stamina": 100,
                "energy": 100,
                "exhaustionDays": 0,
                "grudge": false,
                "grudgeReason": "",
                "metTurnId": null,
                "recruitedDay": null,
                "expelledCount": 0,
                "roleTitle": "工兵",
                "appearance": "青年，俊朗棱角脸，身高中等，体型匀称，灰银斯文中分微分碎发，身穿做旧机修工装皮夹克",
                "bio": "",
                "trait": "沉稳老兵",
                "specialties": [
                    {
                        "id": "spec_field_repair",
                        "name": "工程抢修",
                        "category": "engineering",
                        "desc": "熟悉工事搭建与机械检修，显著提升设施建造与应急抢修效率。",
                        "tags": [
                            "build",
                            "repair",
                            "engineering"
                        ],
                        "bonusLabel": "设施建造/抢修 +20%"
                    },
                    {
                        "id": "spec_fortification",
                        "name": "掩体构筑",
                        "category": "defense",
                        "desc": "精通防线加固与路障布置，值守据点防线时更稳固可靠。",
                        "tags": [
                            "defense",
                            "wall",
                            "combat"
                        ],
                        "bonusLabel": "防线构筑 +15%"
                    },
                    {
                        "id": "spec_scrap_salvage",
                        "name": "拆解回收",
                        "category": "scavenge",
                        "desc": "擅长拆解旧世机械与钢架，外出搜刮废铁与金属构件收获更丰。",
                        "tags": [
                            "scavenge",
                            "scrap",
                            "salvage"
                        ],
                        "bonusLabel": "废铁拆解 +20%"
                    }
                ],
                "skills": [
                    "掩体构筑",
                    "机械抢修",
                    "近战突围",
                    "爆破拆解"
                ],
                "traits": [
                    "沉稳老兵",
                    "铁手巧匠"
                ],
                "profileSummary": "前工程兵骨干，筋骨硬朗且精通筑防与机械抢修，是据点基建与突围的中流砥柱。",
                "autoProfiled": true,
                "spriteAppearance": "青年，俊朗棱角脸，身高中等，体型匀称，灰银斯文中分微分碎发，身穿做旧机修工装皮夹克",
                "spriteDesc": "青年，俊朗棱角脸，身高中等，体型匀称，灰银斯文中分微分碎发，身穿做旧机修工装皮夹克",
                "narrativeAppearance": "",
                "rawAppearance": "",
                "overworkWarned": false
            },
            "m1": {
                "id": "m1",
                "name": "老陶",
                "status": "member",
                "gender": "masc",
                "recipe": {
                    "kitId": "wasteland-v1",
                    "kitVersion": "4.0.0",
                    "seed": "starter-m1-laotao",
                    "picks": {
                        "base": "masc_older",
                        "outfit": "engineer",
                        "hair": "short",
                        "gear": "goggles"
                    },
                    "palette": {
                        "hair": "#7f8389"
                    },
                    "body": {
                        "height": "average",
                        "build": "stocky"
                    },
                    "gender": "masc"
                },
                "abilities": {
                    "str": 10,
                    "dex": 10,
                    "con": 10,
                    "int": 10,
                    "wis": 10,
                    "cha": 10
                },
                "dims": {
                    "好感": 10,
                    "信任": 10,
                    "愧疚": 0
                },
                "daily": {
                    "day": 1,
                    "gained": {},
                    "dropped": 0
                },
                "wounds": [],
                "injury": 0,
                "stamina": 100,
                "energy": 100,
                "exhaustionDays": 0,
                "grudge": false,
                "grudgeReason": "",
                "metTurnId": null,
                "recruitedDay": null,
                "expelledCount": 0,
                "roleTitle": "泥瓦木工老手",
                "campAdmission": 0,
                "appearance": "五十二岁敦实中年男，花白短发，眼角风霜皱纹与淡胡茬，穿着做旧机修皮夹克，额头挂着黄铜风镜",
                "bio": "",
                "spriteAppearance": "52岁年长男性，沧桑宽方脸，身高中等，体格壮硕，花白干练层次短发，身穿做旧机修工装皮夹克，佩戴额头黄铜风镜",
                "spriteDesc": "52岁年长男性，沧桑宽方脸，身高中等，体格壮硕，花白干练层次短发，身穿做旧机修工装皮夹克，佩戴额头黄铜风镜",
                "narrativeAppearance": "五十二岁敦实中年男，花白短发，眼角风霜皱纹与淡胡茬，穿着做旧机修皮夹克，额头挂着黄铜风镜",
                "rawAppearance": "五十二岁敦实中年男，花白短发，眼角风霜皱纹与淡胡茬，穿着做旧机修皮夹克，额头挂着黄铜风镜",
                "personalQuest": {
                    "id": "pq_m1_build_facility",
                    "kind": "build_facility",
                    "title": "打牢据点根基",
                    "desc": "营地建成工坊、围墙或诊所",
                    "rewardAbility": "str",
                    "completed": false,
                    "completedDay": null
                },
                "overworkWarned": false
            },
            "w_suhe": {
                "id": "w_suhe",
                "name": "苏禾",
                "status": "wild",
                "gender": "fem",
                "recipe": {
                    "kitId": "wasteland-v1",
                    "kitVersion": "4.0.0",
                    "seed": "starter-w-suhe",
                    "picks": {
                        "base": "fem_young",
                        "outfit": "medic",
                        "hair": "ponytail",
                        "gear": "scarf"
                    },
                    "palette": {
                        "hair": "#4a3224"
                    },
                    "body": {
                        "height": "average",
                        "build": "slim",
                        "bust": "medium"
                    },
                    "gender": "fem"
                },
                "abilities": {
                    "str": 9,
                    "dex": 11,
                    "con": 10,
                    "int": 13,
                    "wis": 13,
                    "cha": 12
                },
                "dims": {
                    "好感": 12,
                    "信任": 8,
                    "愧疚": 0
                },
                "daily": {
                    "day": 1,
                    "gained": {},
                    "dropped": 0
                },
                "wounds": [],
                "injury": 0,
                "stamina": 100,
                "energy": 100,
                "exhaustionDays": 0,
                "grudge": false,
                "grudgeReason": "",
                "metTurnId": null,
                "recruitedDay": null,
                "expelledCount": 0,
                "roleTitle": "流浪草药师",
                "appearance": "二十五岁清瘦女性，深棕高马尾，身穿洗旧野战急救白大褂与围巾，背着帆布药包，神色警觉又温和",
                "bio": "沿着旧国道采集草药与消毒酒精的流浪医护，暂借营火歇脚，对稳妥守信的营长有好感。",
                "spriteAppearance": "25岁青年女性，清秀瓜子脸，身高中等，身形偏瘦，利落高马尾，身穿战地白大褂与急救背带，佩戴防尘战术围巾",
                "spriteDesc": "25岁青年女性，清秀瓜子脸，身高中等，身形偏瘦，利落高马尾，身穿战地白大褂与急救背带，佩戴防尘战术围巾",
                "narrativeAppearance": "二十五岁清瘦女性，深棕高马尾，身穿洗旧野战急救白大褂与围巾，背着帆布药包，神色警觉又温和",
                "rawAppearance": "二十五岁清瘦女性，深棕高马尾，身穿洗旧野战急救白大褂与围巾，背着帆布药包，神色警觉又温和"
            }
        },
        "ops": [],
        "favorEvents": []
    }
};

test('历史结案不追溯：威胁、事件、纪要及幸存者与 d5e1c3d3 完全相等', () => {
    const { threat, events, chronicles, survivors, eventCallbacks, rejectedOps } = replayJournal(history, config);
    assert.equal(eventCallbacks, undefined);
    assert.deepEqual(rejectedOps, []);
    assert.deepEqual({ threat, events, chronicles, survivors }, legacy);
});

test('结案派生、重复提交幂等、草稿与楼层同源，不能自报方向', () => {
    const s = replayJournal(fresh, config);
    const [h] = s.eventCallbacks;
    assert.deepEqual([h.eventId, h.participants, h.summary, h.disposition, h.type, h.direction, h.factionId],
        ['gate', ['老陶'], '老陶埋下那枚铜哨。', '杀', '报复', '激怒', 'raider_ambush']);
    assert.ok(h.expiresDay - h.day >= 7 && h.expiresDay - h.day <= 14);
    const pending = replayWithPendingDrafts([history[0]], [ending, ending, { ...ending, direction: '震慑' }], config);
    assert.equal(pending.pendingRejected.length, 1);
    assert.deepEqual(pending.preview.eventCallbacks, s.eventCallbacks);
    assert.deepEqual(replayJournal([...fresh, turn(3, [ending])], config).eventCallbacks, s.eventCallbacks);
    assert.equal(validateOp({ ...ending, remember: 'true' }).ok, false);
    assert.equal(validateOp({ ...ending, direction: '震慑' }).ok, false);
    assert.equal(replayJournal([history[0], turn(2, [{ ...ending, choiceId: 'fake' }])], config).eventCallbacks, undefined);
    assert.doesNotMatch(JSON.stringify(s.chronicles), silent);
});

test('沉浸正文仅在同层回执和实际结案同时存在时派生；旧结案、越权与重试不生效', () => {
    const marker = { v: 1, op: 'event-afterword', eventId: 'gate' };
    const body = '老陶松开手。[surv:event-resolve|gate|放走了探子][surv:chronicle|门口|锈斑|青铜哨落在雪里]';
    for (const ops of [[], [{ ...marker, eventId: 'wrong' }], [{ ...marker, type: '报复' }]]) {
        assert.equal(replayJournal([history[0], turn(2, ops, body)], config).eventCallbacks, undefined);
    }
    const t = turn(2, [marker], body);
    const s = replayJournal([history[0], t, turn(3, [marker], body)], config);
    assert.equal(s.eventCallbacks.length, 1);
    assert.equal(s.eventCallbacks[0].disposition, '放');
    assert.equal(s.eventCallbacks[0].chronicleId, undefined);
    assert.equal(s.eventCallbacks[0].eventId, 'gate');
    assert.equal(s.eventCallbacks[0].summary, '放走了探子');
    assert.deepEqual(s.chronicles, []);
    assert.doesNotMatch(projectSurvivalPromptInput(t.input), silent);
});

function close(seed, label, overrides = {}) {
    const state = { startConfig: { seed }, clock: { day: 1 }, events: createInitialEventsState(),
        camp: { established: true, defense: 8, memberCount: 3, resources: {} }, ...overrides };
    state.events.byId.gate = { ...spawn, id: 'gate', status: 'active', choices: [{ ...spawn.choices[0], label }] };
    assert.ok(applyEventResolveOp(state, config, ending).ok);
    return state;
}

test('处置、守备、人数、兵力及冲突史参与确定性分叉', () => {
    function rate(label, overrides) {
        let n = 0;
        for (let i = 0; i < 1000; i++) n += close(`r${i}`, label, overrides).eventCallbacks.at(-1).direction === '激怒';
        return n / 1000;
    }
    for (const label of ['杀', '羞辱']) assert.ok(rate(label) > 0.6);
    for (const label of ['放', '收编']) assert.ok(rate(label) < 0.35);
    const mid = rate('缴械');
    assert.ok(rate('缴械', { camp: { defense: 60, memberCount: 15, resources: {} } }) < mid - 0.15);
    assert.ok(rate('缴械', { threat: { active: { archetype: 'raider_ambush', severity: 40 } } }) > mid + 0.1);
    assert.ok(rate('缴械', { threat: { history: Array(4).fill({ archetype: 'raider_ambush' }) } }) > mid + 0.1);
    assert.deepEqual(close('same', '放').eventCallbacks, close('same', '放').eventCallbacks);
});

test('满三天、一天一场、每条最多两场、二十天后淡出，震慑只留哨报', () => {
    const s = replayJournal(fresh, config);
    const quiet = replayJournal([turn(1, [{ ...start, seed: 'wind' }, spawn, ending])], config);
    assert.equal(quiet.eventCallbacks[0].type, '震慑');
    assert.match(quiet.pendingBriefLines.at(-1), /哨兵/);
    assert.doesNotMatch(quiet.pendingBriefLines.at(-1), silent);
    s.eventCallbacks.push({ ...quiet.eventCallbacks[0], id: 'other' });
    const h = s.eventCallbacks[0];
    for (const day of [2, 3, 22, 25]) assert.equal(planEventCallback(s, day), null);
    for (const day of [5, 6]) {
        s.clock.day = day;
        assert.equal(planEventCallback(s).id, h.id);
        const e = applyEventSpawnOp(s, { ...spawn, eventId: 'return_' + day, title: '短波' + day, day, continuation: true, memoryHook: h.id }).event;
        assert.equal(e.memoryHook, h.id);
        assert.equal(planEventCallback(s), null);
        assert.equal(applyEventSpawnOp(s, { ...spawn, day, eventId: 'again_' + day, continuation: true, memoryHook: h.id }).ok, false);
        e.status = 'resolved';
    }
    assert.equal(h.count, 2);
    assert.equal(h.lastDay, 6);
    assert.equal(s.eventCallbacks[1].count, 0);
    assert.equal(planEventCallback(s, 10), null);
    settleExpiredSpecialEvents(s, config, { currentDay: 22 });
    assert.deepEqual(s.eventCallbacks, []);
});

test('五千个有候选的投放日约三成续篇，报复优先', () => {
    const [source] = replayJournal(fresh, config).eventCallbacks;
    let total = 0, revenge = 0;
    for (let day = 10; day < 5010; day++) {
        const h = { ...source, day: day - 3 };
        const s = { camp: { established: true }, clock: { day }, startConfig: start,
            eventCallbacks: [h, { ...h, id: 'other', type: '再遇', direction: '' }] };
        const plan = planEventCallback(s, day);
        if (plan) total++;
        if (plan?.id === h.id) revenge++;
    }
    assert.ok(total >= 1350 && total <= 1650, String(total));
    assert.ok(revenge / total > 0.8 && revenge < total);
});

const future = [...fresh, turn(3, Array(4).fill({ v: 1, op: 'clock', advance: 4 }))];
const story = { title: '铜哨又响了', summary: '路上响起旧哨声。', kind: 'npc_visit', memoryHook: '改写', direction: '震慑', type: '报恩',
    storyLead: '路上传来两声哨响，老陶攥紧手里的枪，望向铁锈帮来人。', choices: directorReply().choices };

test('导演复用召回原文，不接纳模型改向；预取不兑现、不落本地，成功派发才记次', async () => {
    const s = replayJournal(future, config);
    const h = s.eventCallbacks[0];
    assert.equal(s.clock.day, 5);
    const notes = [];
    const director = createCampEventDirector({ getScopeKey: () => 'a', storage: { getItem: () => null, setItem: (_, value) => notes.push(value) },
        resolveWorldInfo: emptyWorldInfo,
        secondaryLlm: createShujukuSecondaryLlm({ AutoCardUpdaterAPI: {
            zeroLayer: { getSnapshot: () => ({ ok: true, value: { status: 'published' } }) },
            recallZeroLayerChronicles({ query }) {
                assert.match(query, /老陶埋下那枚铜哨/);
                return { ok: true, value: { text: '', rows: [] } };
            },
            callAI(messages) {
                const text = messages.map(m => m.content).join('\n');
                assert.match(text, /只写报复（对方已被激怒）/);
                assert.match(text, /老陶埋下那枚铜哨/);
                assert.ok(text.includes(s.chronicles.find(c => c.id === h.chronicleId).overview));
                assert.doesNotMatch(text, silent);
                return JSON.stringify({ events: [story] });
            },
        } }),
    });
    const result = await director.requestEvent({ state: s, config });
    assert.ok(result.ok, result.message);
    assert.equal(h.count, 0);
    assert.doesNotMatch(notes.join(''), /echo:|铜哨/);
    const ready = result.event;
    const opening = buildImmersiveEventOpeningPrompt({ state: s, linkedEvent: ready });
    assert.doesNotMatch(opening, silent);
    assert.match(opening, /老陶埋下那枚铜哨/);
    const op = buildEventSpawnOp(ready, 5);
    assert.equal(op.kind, 'urgent');
    assert.equal(op.memoryHook, h.id);
    assert.ok(validateOp(op).ok);
    assert.equal(applyEventSpawnOp(s, { ...op, memoryHook: 'fake' }).ok, false);
    assert.equal(h.count, 0);
    const ops = compactPendingDraftOps([op, { v: 1, op: 'event-ignore', eventId: op.eventId }]);
    const preview = replayWithPendingDrafts(future, ops, config).preview;
    const live = replayJournal([...future, turn(4, ops)], config);
    assert.deepEqual(live.rejectedOps, []);
    assert.deepEqual(preview.eventCallbacks, live.eventCallbacks);
    assert.equal(live.eventCallbacks[0].count, 1);
    assert.equal(live.events.byId[op.eventId].continuationType, '报复');
    assert.equal(applyEventSpawnOp(live, { ...op, eventId: 'again' }).ok, false);
    assert.equal(live.eventCallbacks[0].count, 1);
    assert.deepEqual(replayJournal([...future, turn(4, ops)], config), live);
});

test('不提前消费回访；同一编号回退改选后丢弃旧正文', async () => {
    const s = replayJournal(fresh, config);
    s.clock.day = 3;
    assert.equal(planEventCallback(s), null);
    assert.equal(s.eventCallbacks[0].count, 0);
    s.clock.day = 5;
    const director = createCampEventDirector({ resolveWorldInfo: emptyWorldInfo,
        secondaryLlm: { request: () => JSON.stringify(story) } });
    const result = await director.requestEvent({ state: s, config });
    assert.ok(result.ok);
    assert.equal(result.event.title, story.title);
    assert.equal(evaluateDirectorEventPreconditions(result.event, s).ok, true);
    s.eventCallbacks[0].summary = '另一段经历';
    assert.equal(evaluateDirectorEventPreconditions(result.event, s).ok, false);
});

test('收录最多六十四条；独立种子恰满三天可兑现，二十天当天仍可选', () => {
    const s = close('gate', '杀');
    assert.equal(planEventCallback(s, 4).dayDue, 4);
    assert.equal(planEventCallback(close('foo', '杀'), 21).dayDue, 21);
    for (let i = 0; i < 70; i++) {
        const eventId = `gate_${i}`;
        s.events.byId[eventId] = { ...spawn, id: eventId, status: 'active' };
        assert.equal(applyEventResolveOp(s, config, { ...ending, eventId }).ok, true);
    }
    assert.equal(s.eventCallbacks.length, 64);
    assert.equal(s.eventCallbacks[0].eventId, 'gate_6');
    assert.equal(new Set(s.eventCallbacks.map(h => h.id)).size, 64);
});

test('无程序占位，回访落盘幂等且同日不能再投另一场回访', () => {
    const s = replayJournal(future, config);
    s.events = createInitialEventsState();
    const source = planEventCallback(s);
    assert.deepEqual(s.events.byId, {});
    assert.equal(source.count, 0);
    const op = { ...spawn, eventId: 'new', day: 5, title: '门边的铜哨', continuation: true, memoryHook: source.id };
    assert.equal(applyEventSpawnOp(s, op).ok, true);
    assert.equal(s.lastCallbackDay, 5);
    assert.equal(applyEventSpawnOp(s, op).alreadySpawned, true);
    assert.equal(applyEventSpawnOp(s, { ...op, eventId: 'again' }).ok, false);
    assert.deepEqual(Object.keys(s.events.byId), ['new']);
    assert.equal(s.eventCallbacks[0].count, 1);
});

test('同源来袭的抽取、强度、离营风险和外交警报，按游戏日到期且不串势力', () => {
    const [h] = replayJournal(fresh, config).eventCallbacks;
    const counts = [], strengths = [], raids = [], risks = [], raidStrengths = [];
    for (const direction of ['震慑', '', '激怒']) {
        const s = { clock: { day: 5 }, camp: { established: true }, eventCallbacks: [{ ...h, direction }],
            expeditions: { byId: { x: { expId: 'x', mode: 'led', status: 'active', squad: [] } } } };
        let count = 0, strength = 0, n = 0, risk = 0, sum = 0;
        for (let i = 0; i < 2000; i++) {
            const plan = generateFallbackThreatPlan(s, { sessionId: `c${i}` });
            if (plan.archetype === h.factionId) {
                if (!count) assert.equal(ensureActiveThreat({ ...s }, { sessionId: `c${i}` }).severity, plan.severity);
                count++; strength += plan.severity;
            }
            const warning = evaluateAwayCampRaidWarning(s, config, { seedKey: `a${i}`, awaySlots: 8 });
            if (warning?.enemyName === '铁锈帮游骑') { n++; risk += warning.risk; sum += warning.strength; }
        }
        counts.push(count); strengths.push(strength / count); raids.push(n); risks.push(risk / n); raidStrengths.push(sum / n);
        const apply = archetype => applyThreatPlanOp(s, { archetype, severity: 25 }).threat.severity;
        assert.equal(apply('acid_rain'), 25);
        assert.equal(apply(h.factionId), direction === '激怒' ? 30 : direction ? 20 : 25);
        s.clock.day = h.expiresDay;
        assert.equal(apply(h.factionId), 25);
        assert.equal(factionPressure(s, h.factionId), null);
        assert.deepEqual(generateFallbackThreatPlan(s), generateFallbackThreatPlan({ ...s, eventCallbacks: undefined }));
    }
    for (const a of [counts, strengths, raids, risks, raidStrengths]) assert.ok(a[0] < a[1] && a[1] < a[2], a.join(','));
    function alert(direction, roll, day = 5) {
        const s = { diplomacy: createInitialDiplomacyState(), eventCallbacks: [{ ...h, factionId: 'red_shield', direction }] };
        s.diplomacy.settlements.red_shield.hostile = true;
        return settleDiplomacyDaily(s, { day, rng: () => roll }).hostileAlerts[0]?.threatDelta;
    }
    assert.equal(alert('震慑', 0.2), undefined);
    assert.equal(alert('震慑', 0.1), 6);
    assert.equal(alert('激怒', 0.45), 10);
    assert.equal(alert('激怒', 0.2, h.expiresDay), 8);
});

test('入营访客只在仍有隐藏身份时低概率提供口供素材', () => {
    const cfg = structuredClone(config);
    cfg.buildings[0].levels[0].effects.capacity.beds = 5;
    const key = eventCheckId('gate', 1), survivorId = eventVisitorId(key, 1);
    const ops = [start, spawn, { v: 1, op: 'chronicle-add', kind: 'event', title: '旧友', summary: '旧友', chronicleId: key,
        eventCheck: { eventId: 'gate', segmentIndex: 1, stat: 'cha', dc: 10, roll: 16, modifier: 0, passed: true } },
        { v: 1, op: 'survivor-meet', eventCheck: key, survivorId, name: '阿星', description: '旧衣', gender: 'fem', hostileSource: 'raider_scout_extort' },
        { v: 1, op: 'recruit', eventCheck: key, survivorId, eventInvite: true, isMole: true }, ending];
    const s = replayJournal([turn(1, ops)], cfg);
    assert.deepEqual(s.rejectedOps, []);
    const h = s.eventCallbacks[0];
    assert.equal(h.disposition, '收编');
    assert.deepEqual(h.visitorIds, [survivorId]);
    assert.equal(s.camp.intrigue.hiddenRoles[survivorId], 'spy');
    assert.equal(h.direction, '激怒');
    const sample = { ...s, clock: { day: 5 } };
    let hits = 0;
    for (let i = 0; i < 2500; i++) {
        sample.startConfig = { seed: `n${i}` };
        const plan = planEventCallback(sample);
        if (!plan?.visitorName) continue;
        hits++;
        assert.equal(plan.type, '后果');
        if (hits === 1) {
            const prompt = buildDirectorPromptMessages({ state: sample, config })[1].content;
            assert.match(prompt, /阿星的口供/);
            assert.equal(prompt.split('细节伏笔自然演绎').length, 2);
            assert.doesNotMatch(prompt.replace('细节伏笔自然演绎', ''), silent);
            delete sample.camp.intrigue.hiddenRoles[survivorId];
            assert.equal(planEventCallback(sample)?.visitorName, undefined);
            sample.camp.intrigue.hiddenRoles[survivorId] = 'spy';
        }
    }
    assert.ok(hits > 15 && hits < 130, String(hits));
});
