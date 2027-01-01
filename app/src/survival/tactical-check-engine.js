// 战备情报 ↔ 真实卡牌战斗 & 五阶优劣势判定深度耦合引擎（M1 核心）
// 职责：
// 1. 评估当前据点对迫近威胁的「情报层级 + 针对性反制准备度」，判定进入【天罗地网优势 (2d20取高)】/【均势 (1d20)】/【措手不及大劣势 (2d20取低)】；
// 2. 为真实 IGS 卡牌战斗（survival-combat-session.js）输出实质性牌桌筹码：
//    - 优势：先手陷阱伤害、易伤/虚弱、0 费专属战术王牌卡（引燃火油桶/强光致盲/血饵反杀/绊雷伏击）、防化护盾、削减来袭波次；
//    - 一无所知大劣势：敌方伏击狂暴先手、主角首回合能量 -1 + 易伤、牌库硬塞【腐蚀浓雾】/【漆黑盲区】干扰废牌！
// 3. 为非战斗天灾/自动防卫/高危搜刮输出透明可拆解的五阶优劣势判定结果，真实影响设施耐久、资源、伤员与反杀战利品！
// 严禁导入 visual / host / core。

import { createSeededRng, hashSeed32 } from './day-settle.js';
import { applyResourceChange } from './camp-engine.js';
import { applyWoundToMember } from './edict-raid-engine.js';
import { campDefenders, campResidents, isProtagonistAway } from './camp-presence.js';
import { getResourceDefsMap } from './camp-resources.js';
import { appendChronicleEntry } from './camp-chronicles.js';
import { readMorale } from './morale.js';
import { resolveCampResourceId } from './survivor-engine.js';
import { computeIntelStage, ensureLotsDurability, getCounterPrepDef, getThreatCommandState } from './threat-intel-engine.js';
import { applyHomesteadDisasterImpact } from './homestead-engine.js';

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

// 专属 0 费战术王牌卡（备齐对应反制时开局直接塞入手牌 / 牌库顶）
export const TACTICAL_TRUMP_CARDS = Object.freeze({
    flame_barrels: Object.freeze({
        id: 'tact_ignite_barrels',
        name: '引燃火油桶',
        type: 'attack',
        cost: 0,
        rarity: 'rare',
        exhaust: true,
        description: '【备战王牌】引爆墙外预埋废油桶，对全体敌人造成 22 点伤害并施加 2 层易伤。',
        effects: [
            { op: 'damage', amount: 22, target: 'all-enemies' },
            { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' },
        ],
    }),
    spotlight_torches: Object.freeze({
        id: 'tact_spotlight_flash',
        name: '强光探照致盲',
        type: 'skill',
        cost: 0,
        rarity: 'rare',
        exhaust: true,
        description: '【备战王牌】拉亮强光防线致盲夜袭敌人：全体敌人虚弱 3 回合，主角抽 2 张牌并获 10 格挡。',
        effects: [
            { op: 'status', status: 'weak', stacks: 3, target: 'all-enemies' },
            { op: 'block', amount: 10, target: 'self' },
            { op: 'draw', amount: 2 },
        ],
    }),
    beast_traps_bait: Object.freeze({
        id: 'tact_blood_bait_ambush',
        name: '血饵铁夹反杀',
        type: 'attack',
        cost: 0,
        rarity: 'rare',
        exhaust: true,
        description: '【备战王牌】触发预埋弹簧铁夹：对全体敌人造成 18 点伤害、施加 2 层易伤，主角获得 2 层力量。',
        effects: [
            { op: 'damage', amount: 18, target: 'all-enemies' },
            { op: 'status', status: 'vulnerable', stacks: 2, target: 'all-enemies' },
            { op: 'status', status: 'strength', stacks: 2, target: 'self' },
        ],
    }),
    cellar_stash: Object.freeze({
        id: 'tact_tripwire_ambush',
        name: '拉响绊雷伏击',
        type: 'attack',
        cost: 0,
        rarity: 'rare',
        exhaust: true,
        description: '【备战王牌】引爆暗道绊雷重创敌方领队：全体 16 伤 + 虚弱 2 + 主角获 1 点能量。',
        effects: [
            { op: 'damage', amount: 16, target: 'all-enemies' },
            { op: 'status', status: 'weak', stacks: 2, target: 'all-enemies' },
            { op: 'energy', amount: 1 },
        ],
    }),
});

// 一无所知大劣势时硬塞进主角牌库的危机干扰废牌
export const AMBUSH_HAZARD_CARDS = Object.freeze({
    acid_fog: Object.freeze({
        id: 'haz_acid_fog',
        name: '腐蚀浓雾',
        type: 'skill',
        cost: 2,
        rarity: 'basic',
        exhaust: true,
        description: '【未备防毒劣势】呛人酸雾占手牌位：消耗 2 费才能驱散，否则白占抽牌并令自身获得 1 层虚弱。',
        effects: [
            { op: 'status', status: 'weak', stacks: 1, target: 'self' },
        ],
    }),
    pitch_dark: Object.freeze({
        id: 'haz_pitch_dark',
        name: '漆黑盲区',
        type: 'skill',
        cost: 2,
        rarity: 'basic',
        exhaust: true,
        description: '【未备照明劣势】伸手不见五指：耗 2 费摸索脱身，否则卡手且削弱防线格挡。',
        effects: [
            { op: 'status', status: 'vulnerable', stacks: 1, target: 'self' },
        ],
    }),
});

// 1. 综合评估当前对活跃威胁的备战态势（按动态 1~9 线索完成占比 × 反制布置）
const trapIds = ['flame_barrels', 'beast_traps_bait', 'cellar_stash'];

export function evaluateThreatReadiness(threat, camp, state) {
    if (!threat) {
        return {
            intelLevel: 0,
            maxIntel: 3,
            intelStage: 0,
            intelRatio: 0,
            matchedPreps: [],
            missingPreps: [],
            readinessRatio: 0,
            advantageMode: 'normal',
            prepBonus: 0,
            label: '常规态势',
            summary: '无针对性压境威胁。',
        };
    }
    const { stage: intelStage, intelLevel, maxIntel, ratio: intelRatio } = computeIntelStage(threat.intelLevel, threat.maxIntel || 3);
    const deployed = Array.isArray(camp?.deployedPreps) ? camp.deployedPreps : [];
    const recommended = Array.isArray(threat.counterIds) ? threat.counterIds : [];
    const matchedPreps = recommended.filter((id) => deployed.includes(id));
    const missingPreps = recommended.filter((id) => !deployed.includes(id));
    const { responseMode, activeStance, zones } = getThreatCommandState(threat, camp, state);
    const zoneMatches = zones.flatMap(z => z.preps.filter(id => matchedPreps.includes(id)));
    const specialists = zones.filter(z => z.matchedSkills.length);
    const skills = [...new Set(specialists.flatMap(z => z.matchedSkills))];
    const traps = activeStance === 'lure_ambush' ? trapIds.filter(id => deployed.includes(id)) : [];
    const exposed = activeStance === 'lure_ambush' && !traps.length;
    const unprepared = intelLevel === 0;
    const commandBonus = zoneMatches.length + specialists.length * 2 + (activeStance ? 2 : 0);
    const readinessRatio = recommended.length > 0 ? matchedPreps.length / recommended.length : 0;

    let advantageMode = 'normal';
    let prepBonus = Math.round(intelRatio * 6) + matchedPreps.length * 3 + commandBonus;
    let label = '正面迎战';
    let summary = `情报 ${intelLevel}/${maxIntel} · 已布防 ${matchedPreps.length}/${recommended.length}`;

    if (unprepared || exposed) {
        advantageMode = 'disadvantage';
        prepBonus = unprepared ? -4 : -2;
        label = unprepared ? '毫无防备' : '伏击暴露';
        summary = unprepared ? '事发突然，仓促应对。' : '未设陷阱便出营诱敌，反被抢占先机。';
    } else if ((intelStage >= 2 && matchedPreps.length >= 2) || (intelStage >= 3 && matchedPreps.length >= 1)
        || (responseMode === 'combat' && (activeStance || specialists.length)) || commandBonus >= 5) {
        advantageMode = 'advantage';
        prepBonus += (maxIntel >= 5 && intelStage >= 3 ? 3 : 2);
        label = '占尽先机';
        summary = `反制措施 ${matchedPreps.length} 项 · 对口值守 ${specialists.length} 人，应对占优。`;
    }

    return {
        intelLevel,
        maxIntel,
        intelStage,
        intelRatio,
        unprepared, responseMode, activeStance, zoneMatches, skills, traps, exposed,
        matchedPreps,
        missingPreps,
        readinessRatio: Number(readinessRatio.toFixed(2)),
        advantageMode,
        prepBonus,
        label,
        summary,
    };
}

// 2. 透明可拆解的五阶优劣势判定（2d20 取高 / 1d20 / 2d20 取低）
export function rollTacticalCheck({
    seed = 'check',
    advantageMode = 'normal',
    baseStatBonus = 0,
    prepBonus = 0,
    defenseBonus = 0,
    dc = 15,
} = {}) {
    const rng = createSeededRng(hashSeed32(String(seed || 'check')));
    const rollD20 = () => Math.floor(rng.next() * 20) + 1;
    const d1 = rollD20();
    const d2 = advantageMode === 'normal' ? null : rollD20();
    const picked = advantageMode === 'advantage'
        ? Math.max(d1, d2)
        : (advantageMode === 'disadvantage' ? Math.min(d1, d2) : d1);

    const totalBonus = Math.round((Number(baseStatBonus) || 0) + (Number(prepBonus) || 0) + (Number(defenseBonus) || 0));
    const total = picked + totalBonus;
    const margin = total - dc;

    let tier = 'clean_hold';
    let tierLabel = '稳妥化解';
    if (picked === 20 || margin >= 7) {
        tier = 'perfect_counter';
        tierLabel = '完美反制（大成功）';
    } else if (margin >= 1) {
        tier = 'clean_hold';
        tierLabel = '稳妥化解（成功）';
    } else if (margin >= -3) {
        tier = 'costly_hold';
        tierLabel = '惨胜止损（部分成功）';
    } else if (margin >= -8 && picked !== 1) {
        tier = 'breached';
        tierLabel = '防线失守（失败）';
    } else {
        tier = 'catastrophic_collapse';
        tierLabel = '灭顶溃败（大失败）';
    }

    const diceText = d2 !== null
        ? `[${d1}, ${d2}] → 取${advantageMode === 'advantage' ? '高' : '低'} ${picked}`
        : `[${d1}]`;

    return {
        advantageMode,
        dice: d2 !== null ? [d1, d2] : [d1],
        picked,
        baseStatBonus: Math.round(Number(baseStatBonus) || 0),
        prepBonus: Math.round(Number(prepBonus) || 0),
        defenseBonus: Math.round(Number(defenseBonus) || 0),
        totalBonus,
        total,
        dc,
        margin,
        tier,
        tierLabel,
        breakdownText: `掷骰 ${diceText} ${totalBonus >= 0 ? `+ ${totalBonus}` : `- ${Math.abs(totalBonus)}`} = ${total}（难度 DC ${dc}）→ ${tierLabel}`,
    };
}

// 2b. 同源威胁战备参数计算：预览预测（previewThreatAutoDefense）与正式结算（resolveThreatArrivalOp）共用同一公式
export function computeThreatCheckParams(state, threat) {
    const camp = state?.camp || {};
    const readiness = evaluateThreatReadiness(threat, camp, state);
    const members = campDefenders(state);
    const defense = Math.max(0, Number(camp.defense) || 0);
    const defenseBonus = Math.min(6, Math.floor(defense / 8));
    const baseStatBonus = Math.min(4, Math.floor(members.length / 2));
    const severity = Math.max(1, Number(threat?.severity) || 22);
    const dc = Math.max(12, Math.min(24, Math.round(12 + severity / 4)));
    const totalBonus = Math.round(baseStatBonus + readiness.prepBonus + defenseBonus);
    return {
        readiness,
        members,
        memberCount: members.length,
        defense,
        defenseBonus,
        baseStatBonus,
        prepBonus: readiness.prepBonus,
        totalBonus,
        severity,
        dc,
    };
}

function classifyRollTier(picked, totalBonus, dc) {
    const margin = (picked + totalBonus) - dc;
    if (picked === 20 || margin >= 7) return 'perfect_counter';
    if (margin >= 1) return 'clean_hold';
    if (margin >= -3) return 'costly_hold';
    if (margin >= -8 && picked !== 1) return 'breached';
    return 'catastrophic_collapse';
}

// 2c. 压境威胁「凭现有防线硬扛」纯量化预测（R35/T20，不改动 state，与 resolveThreatArrivalOp 100% 同源）：
// - 情报 0 级（intelStage === 0）绝不剧透灾种/真名/弱点/DC，仅返回当前防御、布防数与风险预警；
// - 情报 ≥1 级返回防御 vs 威胁强度、情报与布防加成、精确期望档位（稳住守住 / 苦战险守 / 防线重创）及主要风险项。
export function previewThreatAutoDefense(state, config, threat = null) {
    const active = threat || state?.threat?.active || null;
    const camp = state?.camp || null;
    if (!active || !camp || active.status === 'resolved') {
        return { ok: false, reason: 'no-active-threat' };
    }
    const params = computeThreatCheckParams(state, active);
    const { readiness, defense, defenseBonus, baseStatBonus, prepBonus, totalBonus, severity, dc } = params;
    const deployed = Array.isArray(camp.deployedPreps) ? camp.deployedPreps : [];
    const deployedCount = deployed.length;
    const recommendedCount = Math.max(1, (Array.isArray(active.counterIds) ? active.counterIds.length : 0) || 3);

    if (readiness.intelStage === 0) {
        return {
            ok: true,
            isUnknown: true,
            defense,
            deployedCount,
            matchedCount: readiness.matchedPreps.length,
            recommendedCount,
            prepRatioText: `${deployedCount}/${recommendedCount}`,
            tier: 'unknown',
            predictedLabel: '未侦明 · 风险偏高',
            tone: 'bad',
            warningText: '未侦明 · 硬扛将按现有防线直接结算，风险偏高',
            riskItems: [
                '尚未侦明威胁类型，缺乏针对反制，按劣势（2d20 取低）判定',
                '可能造成外围设施耐久大幅受损、物资扣损与人员负伤',
            ],
        };
    }

    // 精确遍历 1d20 或 2d20（共 20 或 400 种等概率组合），零随机、与 rollTacticalCheck 同源
    const mode = readiness.advantageMode;
    const counts = { perfect_counter: 0, clean_hold: 0, costly_hold: 0, breached: 0, catastrophic_collapse: 0 };
    let rollSum = 0;
    let totalCombos = 0;
    if (mode === 'normal') {
        for (let d1 = 1; d1 <= 20; d1 += 1) {
            rollSum += d1;
            counts[classifyRollTier(d1, totalBonus, dc)] += 1;
            totalCombos += 1;
        }
    } else {
        for (let d1 = 1; d1 <= 20; d1 += 1) {
            for (let d2 = 1; d2 <= 20; d2 += 1) {
                const picked = mode === 'advantage' ? Math.max(d1, d2) : Math.min(d1, d2);
                rollSum += picked;
                counts[classifyRollTier(picked, totalBonus, dc)] += 1;
                totalCombos += 1;
            }
        }
    }
    const expectedRoll = rollSum / totalCombos;
    const expectedTotal = Math.round((expectedRoll + totalBonus) * 10) / 10;
    const expectedMargin = Math.round((expectedTotal - dc) * 10) / 10;
    const holdChancePct = Math.round(((counts.perfect_counter + counts.clean_hold) / totalCombos) * 100);
    const costlyChancePct = Math.round((counts.costly_hold / totalCombos) * 100);
    const breachChancePct = Math.round(((counts.breached + counts.catastrophic_collapse) / totalCombos) * 100);

    let tier = 'heavy';
    let predictedLabel = '防线重创';
    let tone = 'bad';
    if (expectedMargin >= 1 || holdChancePct >= 55) {
        tier = 'steady';
        predictedLabel = '稳住守住';
        tone = 'good';
    } else if (expectedMargin >= -3 || (holdChancePct + costlyChancePct) >= 55) {
        tier = 'contested';
        predictedLabel = '苦战险守';
        tone = 'warn';
    }

    const riskItems = [];
    if (tier === 'heavy') {
        riskItems.push('防线承压过重，高概率触发设施重损、物资失损与人员负伤');
    } else if (tier === 'contested') {
        riskItems.push('预计外围设施耐久受损并消耗修缮建材');
    } else {
        riskItems.push('防线优势明显，大概率无损或仅轻微擦损');
    }
    if (readiness.missingPreps.length > 0) {
        riskItems.push(`尚缺 ${readiness.missingPreps.length} 项克制工事（已布防 ${readiness.matchedPreps.length}/${recommendedCount}）`);
    }
    if (defense < severity) {
        riskItems.push(`营地防御（${defense}）低于威胁强度（${severity}）`);
    }

    return {
        ok: true,
        isUnknown: false,
        tier,
        predictedLabel,
        tone,
        defense,
        severity,
        dc,
        defenseBonus,
        baseStatBonus,
        prepBonus,
        totalBonus,
        intelLevel: readiness.intelLevel,
        maxIntel: readiness.maxIntel,
        intelStage: readiness.intelStage,
        advantageMode: readiness.advantageMode,
        advantageLabel: readiness.label,
        deployedCount,
        matchedCount: readiness.matchedPreps.length,
        recommendedCount,
        prepRatioText: `${readiness.matchedPreps.length}/${recommendedCount}`,
        expectedTotal,
        expectedMargin,
        holdChancePct,
        costlyChancePct,
        breachChancePct,
        riskItems,
    };
}

// 3. 为真实 IGS 卡牌战斗引擎构建战前筹码包（接入 survival-combat-session.js）
function counterLoot(threat, readiness) {
    const loot = threat.archetype === 'acid_rain' ? { water: 8, scrap: 3 }
        : threat.archetype === 'mutant_beasts' ? { food: 10, scrap: 4 } : { scrap: 6, wood: 4, medicine: 1 };
    if (readiness.traps.length) {
        loot.scrap += 3;
        loot.food = (loot.food || 0) + 4;
    }
    return loot;
}

export function buildCombatTacticalPackage(threat, camp, options = {}) {
    if (!threat) return null;
    const readiness = evaluateThreatReadiness(threat, camp, options.state);
    const { activeStance, skills, traps } = readiness;
    const matched = new Set([...readiness.matchedPreps, ...traps]);
    const bonusTrumpCards = [];
    const hazardCurseCards = [];
    const playerStartPassives = [];
    let enemyStartHpPctLoss = 0;
    const enemyStartStatuses = {};
    const playerStartStatuses = {};
    let enemyCountDelta = 0;
    let startEnergyDelta = 0;
    let extraDraw = 0;

    const dayCandidates = [options?.day, camp?.day, camp?.currentDay, threat?.arrivalDay];
    const effectiveDay = dayCandidates
        .map((v) => Number(v))
        .find((n) => Number.isFinite(n) && n > 0) ?? null;
    const difficulty = String(
        options?.difficulty ?? camp?.difficulty ?? camp?.startConfig?.difficulty ?? threat?.difficulty ?? '',
    ).trim().toLowerCase();
    const isEarlyTutorialAmbush = readiness.unprepared && effectiveDay !== null && effectiveDay <= 6 && difficulty !== 'hardcore';

    if (readiness.advantageMode === 'advantage') {
        if (activeStance === 'hold_line' || skills.includes('engineer')) {
            playerStartPassives.push({ id: 'tact_fortify', name: '加固防线', trigger: 'battle-start',
                effects: [{ op: 'block', target: 'all-allies', amount: (activeStance === 'hold_line' ? 12 : 0) + (skills.includes('engineer') ? 6 : 0) }] });
        }
        if (skills.includes('scout')) {
            extraDraw++;
            playerStartPassives.push({ id: 'tact_scout', name: '哨兵抢先', trigger: 'battle-start', effects: [{ op: 'draw', amount: 1 }] });
        }
        if (skills.includes('fighter')) playerStartStatuses.strength = 2;
        if (matched.has('flame_barrels')) {
            enemyStartHpPctLoss += 0.18;
            enemyStartStatuses.vulnerable = (enemyStartStatuses.vulnerable || 0) + 2;
            bonusTrumpCards.push({ ...TACTICAL_TRUMP_CARDS.flame_barrels });
        }
        if (matched.has('beast_traps_bait')) {
            enemyStartHpPctLoss += 0.16;
            enemyStartStatuses.vulnerable = (enemyStartStatuses.vulnerable || 0) + 2;
            playerStartStatuses.thorns = (playerStartStatuses.thorns || 0) + 3;
            bonusTrumpCards.push({ ...TACTICAL_TRUMP_CARDS.beast_traps_bait });
        }
        if (matched.has('spotlight_torches')) {
            enemyStartStatuses.weak = (enemyStartStatuses.weak || 0) + 2;
            bonusTrumpCards.push({ ...TACTICAL_TRUMP_CARDS.spotlight_torches });
        }
        if (matched.has('cellar_stash')) {
            enemyStartHpPctLoss += 0.12;
            bonusTrumpCards.push({ ...TACTICAL_TRUMP_CARDS.cellar_stash });
        }
        if (matched.has('silent_lockdown') && threat.archetype === 'zombie_horde') {
            enemyCountDelta = -1;
        }
        if (activeStance === 'silent_evade') enemyCountDelta--;
        if (traps.length) {
            enemyStartHpPctLoss += 0.1;
            for (const card of bonusTrumpCards) {
                card.effects = card.effects.map(effect => {
                    if (effect.op !== 'damage') return effect;
                    const amount = effect.amount + 8;
                    card.description = card.description.replace(String(effect.amount), String(amount));
                    return { ...effect, amount };
                });
            }
        }
        if (matched.has('gasmask_serum')) {
            playerStartPassives.push({
                id: 'tact_chem_shield',
                name: '防化抗毒护盾',
                trigger: 'battle-start',
                effects: [{ op: 'block', amount: 10, target: 'self' }],
            });
        }
        if (readiness.intelStage >= 3) {
            extraDraw += 1;
            playerStartPassives.push({
                id: 'tact_weakness_exposed',
                name: '情报识破·先手压制',
                trigger: 'battle-start',
                effects: [
                    { op: 'block', amount: 8, target: 'self' },
                    { op: 'draw', amount: 1 },
                ],
            });
        }
    } else if (readiness.advantageMode === 'disadvantage') {
        if (isEarlyTutorialAmbush) {
            // 前 6 天非硬核首波威胁教学预警降压：不扣能量、易伤 1、格挡 6、无 +2 力量、不额外加怪、至多 1 张干扰牌
            startEnergyDelta = 0;
            enemyStartStatuses.block = 6;
            playerStartStatuses.vulnerable = 1;
            enemyCountDelta = 0;
            if (threat.archetype === 'mutant_beasts' || threat.archetype === 'raider_ambush') {
                hazardCurseCards.push({ ...AMBUSH_HAZARD_CARDS.pitch_dark });
            } else {
                hazardCurseCards.push({ ...AMBUSH_HAZARD_CARDS.acid_fog });
            }
        } else {
            // 一无所知大劣势：敌方伏击先手狂暴 + 主角首回合 -1 费 + 易伤 + 硬塞干扰废牌！
            startEnergyDelta = -1;
            enemyStartStatuses.strength = 2;
            enemyStartStatuses.block = 10;
            playerStartStatuses.vulnerable = 2;
            if (threat.archetype === 'zombie_horde') {
                enemyCountDelta = 1;
                hazardCurseCards.push({ ...AMBUSH_HAZARD_CARDS.acid_fog }, { ...AMBUSH_HAZARD_CARDS.acid_fog });
            } else if (threat.archetype === 'mutant_beasts' || threat.archetype === 'raider_ambush') {
                hazardCurseCards.push({ ...AMBUSH_HAZARD_CARDS.pitch_dark }, { ...AMBUSH_HAZARD_CARDS.pitch_dark });
            } else {
                hazardCurseCards.push({ ...AMBUSH_HAZARD_CARDS.acid_fog });
            }
        }
    }

    return {
        threatId: threat.id,
        threatTitle: threat.title,
        archetype: threat.archetype,
        readiness,
        mode: readiness.advantageMode,
        unprepared: readiness.unprepared,
        tutorialGrace: readiness.advantageMode === 'disadvantage' && isEarlyTutorialAmbush,
        bannerTitle: readiness.advantageMode === 'advantage'
            ? `【天罗地网·优势开局】${threat.title}`
            : (readiness.advantageMode === 'disadvantage'
                ? (isEarlyTutorialAmbush
                    ? `【首波遇袭·预警迎敌】${threat.title}`
                    : `【措手不及·伏击大劣势】${threat.title}`)
                : `【正面迎敌】${threat.title}`),
        bannerDetail: readiness.summary,
        enemyCountDelta,
        enemyStartHpPctLoss: Math.min(traps.length ? 0.35 : 0.32, enemyStartHpPctLoss),
        enemyStartStatuses,
        playerStartStatuses,
        playerStartPassives,
        bonusTrumpCards,
        hazardCurseCards,
        startEnergyDelta,
        extraDraw,
        victoryBonusLoot: readiness.advantageMode === 'advantage' ? counterLoot(threat, readiness) : null,
    };
}

// 4. 压境威胁正式结算（天灾 / 自动守城 / 战斗战后统一结算：含真实设施耐久损坏、资源增减与伤员）
export function resolveThreatArrivalOp(state, config, op = {}, { sessionId = 'default' } = {}) {
    const active = state?.threat?.active;
    const camp = state?.camp;
    if (!active || !camp || active.status === 'resolved') {
        return { ok: false, reason: 'no-active-threat' };
    }
    if (op?.threatId && String(op.threatId) !== String(active.id)) {
        return { ok: false, reason: 'threat-id-mismatch' };
    }
    ensureLotsDurability(camp);

    const params = computeThreatCheckParams(state, active);
    const { readiness, members, defenseBonus, baseStatBonus, dc } = params;
    const mode = String(op?.mode || 'check').trim(); // 'check' | 'combat-victory' | 'combat-defeat'
    const day = Number(state.clock?.day) || 1;

    let checkResult;
    if (mode === 'combat-victory') {
        checkResult = {
            advantageMode: readiness.advantageMode,
            tier: readiness.advantageMode === 'advantage' ? 'perfect_counter' : 'clean_hold',
            tierLabel: readiness.advantageMode === 'advantage' ? '设伏全歼（大成功）' : '击退强敌（胜利）',
            breakdownText: `主角亲自带队击退了「${active.title}」（战前态势：${readiness.label}）`,
        };
    } else if (mode === 'combat-defeat') {
        checkResult = {
            advantageMode: readiness.advantageMode,
            tier: 'catastrophic_collapse',
            tierLabel: '战败溃防（大失败）',
            breakdownText: `迎战「${active.title}」失利，防线遭撕裂！`,
        };
    } else {
        checkResult = rollTacticalCheck({
            seed: `${sessionId}|threat_resolve|${active.id}|d${day}`,
            advantageMode: readiness.advantageMode,
            baseStatBonus,
            prepBonus: readiness.prepBonus,
            defenseBonus,
            dc,
        });
    }

    const fallen = checkResult.tier === 'catastrophic_collapse' && members.length <= 1;
    const away = isProtagonistAway(state);
    const damagedLots = [];
    const resourceDeltas = {};
    const wounds = [];
    let moraleDelta = 0;
    const { activeStance: stance, skills, unprepared } = readiness;
    const quarantine = stance === 'strict_quarantine';
    const engineer = skills.includes('engineer');
    const medic = skills.includes('medic');
    const repair = stance === 'repair_in_place';
    const protectYield = stance === 'protect_yield';
    const shelter = stance === 'shelter_people';
    const harvest = stance === 'early_harvest';
    const addResource = (key, amount) => {
        if (!Object.hasOwn(camp.resources || {}, key)) return;
        const { delta } = applyResourceChange(camp, config, key, amount);
        resourceDeltas[key] = (resourceDeltas[key] || 0) + delta;
    };
    const loseResources = losses => {
        const factor = stance === 'silent_evade' ? 0.25 : harvest ? 0.5 : 1;
        for (const [key, value] of Object.entries(losses)) {
            if (protectYield && (key === 'food' || key === 'water')) continue;
            addResource(key, -Math.round(Math.abs(value) * factor));
        }
    };
    const wound = (victim, severity) => {
        if (!victim || (quarantine && wounds.length)) return;
        const factor = (shelter ? 0.25 : 1) * (medic ? (repair ? 0.35 : 0.6) : 1);
        const w = applyWoundToMember(state, victim.id, Math.round(severity * factor), active.title);
        if (w) wounds.push(w);
    };

    const builtOuterLots = Object.values(camp.lots || {}).filter((l) => l && l.building && l.ring > 0);
    const targetLots = (active.targetLots?.length
        ? active.targetLots.map((id) => camp.lots?.[id]).filter((l) => l && l.building)
        : builtOuterLots.slice(0, 2));

    // R2-3：纪元 1 非硬核模式启用威胁耐久扣减缓冲（避免前中期一波威胁把全部民生设施打瘫停机）
    const rawEra = Number(state?.tech?.era ?? state?.era);
    const isEra1 = Number.isFinite(rawEra) && rawEra > 0 ? rawEra <= 1 : day <= 11;
    const difficulty = String(op?.difficulty || state?.startConfig?.difficulty || camp?.difficulty || 'standard').trim().toLowerCase();
    const useEra1DurabilityGrace = isEra1 && difficulty !== 'hardcore';
    const damageLot = (lot, loss, floor) => {
        const curDur = Number.isFinite(Number(lot.durability)) ? Number(lot.durability) : 100;
        const nextDur = Math.min(curDur, Math.max(floor, curDur - Math.round(loss)));
        lot.durability = nextDur;
        if (curDur > nextDur) damagedLots.push({ lotId: lot.id, label: lot.label, loss: curDur - nextDur, durability: nextDur });
    };
    const applyLotDurabilityLoss = (lot, loss, floor) => {
        if (quarantine && damagedLots.length) return;
        const foodLine = ['farm', 'garden', 'well', 'water_tower', 'greenhouse'].includes(lot.building.buildingId);
        if (foodLine && protectYield) return;
        if (foodLine && skills.includes('farmer')) loss *= 0.5;
        if (shelter && lot.ring > 0) loss *= 1.25;
        if (stance === 'hold_line' || harvest) loss *= 0.65;
        if (engineer) loss *= 0.7;
        if (repair) {
            loss *= engineer ? 0.35 : 0.75;
            // 保住基本产能，不把已磨损设施免费修复。
            floor = Math.max(floor, 40);
        }
        damageLot(lot, loss, floor);
    };

    if (checkResult.tier === 'perfect_counter') {
        moraleDelta = 6;
        const bonus = counterLoot(active, readiness);
        for (const [k, v] of Object.entries(bonus)) {
            const resKey = k === 'medicine'
                ? resolveCampResourceId(camp, config, ['medicine', 'meds'], '药品')
                : k;
            if (resKey) addResource(resKey, v);
        }
    } else if (checkResult.tier === 'clean_hold') {
        moraleDelta = 2;
        if (targetLots[0]) {
            const loss = useEra1DurabilityGrace ? 6 : 8;
            const floor = useEra1DurabilityGrace ? 40 : 10;
            applyLotDurabilityLoss(targetLots[0], loss, floor);
        }
    } else if (checkResult.tier === 'costly_hold') {
        moraleDelta = -3;
        const loss = useEra1DurabilityGrace ? 14 : 22;
        const floor = useEra1DurabilityGrace ? 35 : 10;
        for (const lot of targetLots.slice(0, 2)) {
            applyLotDurabilityLoss(lot, loss, floor);
        }
        loseResources({ wood: -4 });
    } else if (checkResult.tier === 'breached') {
        moraleDelta = -8;
        const loss = useEra1DurabilityGrace ? 24 : 38;
        const floor = useEra1DurabilityGrace ? 20 : 0;
        for (const lot of targetLots.slice(0, 2)) {
            applyLotDurabilityLoss(lot, loss, floor);
        }
        const lossMap = active.archetype === 'acid_rain' ? { food: -5, water: -5 } : { food: -4, wood: -5, scrap: -4 };
        loseResources(lossMap);
        wound(members.find(m => m.id !== 'lead') || members[0], 22);
    } else if (fallen) {
        // 姿态和技能已经参与掷骰；沦陷替换整档损失，不再叠加常规减免和抢收。
        const oldLabel = checkResult.tierLabel;
        checkResult.tierLabel = '据点沦陷（大失败）';
        checkResult.breakdownText = checkResult.breakdownText.replace(oldLabel, checkResult.tierLabel);
        moraleDelta = -30;
        for (const [key, stock] of Object.entries(camp.resources)) {
            if (stock > 0) addResource(key, -Math.floor(stock * 7 / 10));
        }
        for (const lot of targetLots) damageLot(lot, 100, useEra1DurabilityGrace ? 15 : 0);
        for (const member of campResidents(state)) {
            const rng = createSeededRng(`${sessionId}|fall|${active.id}|d${day}|${member.id}`);
            const injury = applyWoundToMember(state, member.id, rng.int(40, 70), active.title);
            if (injury) wounds.push(injury);
        }
    } else {
        // catastrophic_collapse：大失败惨烈代价（建筑重损、物资大失、多人重伤）
        moraleDelta = -14;
        const loss = useEra1DurabilityGrace ? 34 : 52;
        const floor = useEra1DurabilityGrace ? 15 : 0;
        const maxDamagedLots = useEra1DurabilityGrace ? 2 : 3;
        for (const lot of builtOuterLots.slice(0, maxDamagedLots)) {
            applyLotDurabilityLoss(lot, loss, floor);
        }
        loseResources({ food: -7, water: -6, wood: -6, scrap: -5 });
        for (const victim of members.slice(0, 2)) wound(victim, 34);
    }

    if (!fallen && active.earlyHarvest) {
        addResource('food', 3);
        addResource('water', 2);
    }
    if (!fallen && unprepared) moraleDelta -= 3;
    if (!fallen && moraleDelta < 0 && (shelter || stance === 'public_reassure')) moraleDelta = Math.round(moraleDelta * 0.2);
    let orderDelta = 0;
    if (active.archetype === 'camp_hazard' && moraleDelta < 0 && stance !== 'public_reassure') {
        const order = readMorale(camp.order, 78);
        camp.order = clamp(order + Math.round(moraleDelta / 2), 0, 100);
        orderDelta = camp.order - order;
    }
    camp.morale = clamp(readMorale(camp.morale) + moraleDelta, 0, 100);
    // 末世农牧天灾毁损联动：酸雨/寒潮/夜袭在未能完美拦截时真实损毁未防护庄稼与畜棚！
    const disasterSev = checkResult.tier === 'perfect_counter'
        ? 0
        : (checkResult.tier === 'clean_hold' ? 0.5 : (checkResult.tier === 'costly_hold' ? 0.9 : (checkResult.tier === 'breached' ? 1.3 : 1.7)));
    const homesteadImpact = disasterSev > 0 && !protectYield && !quarantine
        ? applyHomesteadDisasterImpact(state, {
            disasterKind: active.archetype === 'mutant_beasts' ? 'mutant_beast' : active.archetype,
            severity: disasterSev * (harvest || skills.includes('farmer') ? 0.5 : 1),
            preps: camp.deployedPreps || [],
        })
        : { notes: [] };
    // 仅消耗本轮生效的措施。未消耗及持续性工事仍占原槽，值守与方针不跨危机。
    const used = new Set([...readiness.matchedPreps, ...readiness.traps]);
    const consumedPreps = [...used].filter(id => !getCounterPrepDef(id)?.instant);
    camp.deployedPreps = (camp.deployedPreps || []).filter((id) => !consumedPreps.includes(id));
    camp.defensePlan.stance = null;
    for (const [key, zone] of Object.entries(camp.defensePlan.zones)) {
        const preps = zone.preps.filter(id => camp.deployedPreps.includes(id));
        if (preps.length) camp.defensePlan.zones[key] = { survivorId: null, preps };
        else delete camp.defensePlan.zones[key];
    }

    active.status = 'resolved';
    const record = {
        id: active.id,
        archetype: active.archetype,
        title: active.title,
        mode,
        ...(active.awayAlertSlot != null && { awayAlertSlot: active.awayAlertSlot }),
        resolvedDay: day,
        stance, unprepared, orderDelta,
        intelLevel: readiness.intelLevel,
        advantageMode: readiness.advantageMode,
        checkResult,
        damagedLots,
        homesteadNotes: homesteadImpact.notes,
        resourceDeltas,
        moraleDelta,
        wounds,
        consumedPreps,
    };
    state.threat.history.push(record);
    state.threat.lastResolution = record;
    state.threat.active = null;

    const dmgSummary = damagedLots.length
        ? `设施受损：${damagedLots.map((d) => `${d.label}（完好度 ${d.durability}%）`).join('、')}`
        : '所有设施完好无损';
    const advLabel = readiness.advantageMode === 'advantage'
        ? '布防克制周全'
        : (readiness.advantageMode === 'disadvantage' ? '仓促迎击' : '正面抗衡');
    const ARCHETYPE_TAG_LABEL = {
        raider_ambush: '掠夺突袭',
        zombie_horde: '尸潮压境',
        mutant_beasts: '畸变兽群',
        acid_rain: '酸雨侵蚀',
        deep_freeze: '极寒霜冻',
        camp_hazard: '营地险情',
    };
    const archetypeTag = ARCHETYPE_TAG_LABEL[active.archetype] || active.archetype;
    const resultTitle = `${away ? '留守应战' : '危机落幕'}「${active.title}」· ${checkResult.tierLabel}`;
    const impact = [`士气 ${moraleDelta >= 0 ? '+' : ''}${moraleDelta}`,
        ...wounds.map(w => `${w.name}${w.died ? '阵亡' : `负伤 +${w.added}`}`)].join(' · ');
    let overview = `面对「${active.title}」（${advLabel}），最终${checkResult.tierLabel}。${dmgSummary}。`;
    if (away || fallen) {
        const defs = getResourceDefsMap(config);
        const stocks = Object.entries(resourceDeltas).filter(([, n]) => n)
            .map(([k, n]) => `${defs.get(k)?.name || k} ${n > 0 ? '+' : ''}${n}`).join(' · ');
        overview = [resultTitle, impact, stocks, dmgSummary].filter(Boolean).join('。');
        (state.pendingBriefLines ??= []).push(overview);
        if (away) record.awayBrief = overview;
    }

    appendChronicleEntry(state, {
        id: `chr_threat_${active.id}_d${day}`,
        kind: 'event',
        day,
        slotName: state.clock?.slotName || '夜晚',
        title: `第${day}天·${resultTitle}`,
        overview,
        details: `${dmgSummary}${homesteadImpact.notes?.length ? `；农牧坡：${homesteadImpact.notes.join('；')}` : ''}`,
        impact,
        participants: wounds.map((w) => w.name),
        location: camp.name || '据点',
        outcome: checkResult.tier,
        tags: ['危机结算', archetypeTag],
    });

    return { ok: true, record };
}

// 保留既有调用名；沙盘与结算不另起实现。
export { evaluateThreatReadiness as evaluateTacticalReadiness, buildCombatTacticalPackage as buildThreatCombatTactics,
    resolveThreatArrivalOp as resolveThreatOutcome };
