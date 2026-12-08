// 回合日志重放核心：纯函数 replayJournal(lineageOrTurns, config, handlers)。
// 严格顺序：按血统每回合先处理 input ops，再处理 body 标签；
// 当 config 包含合法 survival_config（resources/buildings/lots）时，自动驱动时钟、营地引擎与跨日 7 阶段结算，
// 并支持 replayWithPendingDrafts 叠加本地待提交草稿供建设页纯程序即时演算部署（2026-11-25 助手裁决）。

import { extractJournalLineage } from './lineage.js';
import { applyBodyTimeTags, applyClockOp, createInitialClock } from '../clock.js';
import {
    applyBodyIncidentTags,
    applyBodyMoraleTags,
    applyBodyResourceTags,
    applyBuildCancel,
    applyBuildDemolish,
    applyBuildStart,
    applyBuildUpgrade,
    applyCampAssign,
    applyCampEstablish,
    applyCampTrade,
    applyCampUnassign,
    applyIncidentResolveOp,
    applyResourceChange,
    createInitialCampState,
    formatCampBrief,
    getCampUnlockStatus,
    recomputeCampDerived,
    settleCampDay,
    tryCompletePendingCampEstablishment,
} from '../camp-engine.js';
import {
    applyBodyCompanionTags,
    applyBodyFavorTags,
    applySurvivorAction,
    applySurvivorAttack,
    applySurvivorExpel,
    applySurvivorMeet,
    applySurvivorRecipeEdit,
    applySurvivorRecruit,
    assignPersonalQuest,
    attachFixedSpriteDescription,
    canAssignSurvivorToCamp,
    createInitialSurvivorsState,
    ensureSurvivorRecord,
    evaluatePersonalQuests,
    resolveCampResourceId,
} from '../survivor-engine.js';
import {
    applyCampCraft,
    consumeCampCombatPrep,
} from '../camp-arsenal.js';
import {
    applyCornerstonePick,
    createInitialOrdersState,
    hasCornerstone,
} from '../camp-orders.js';
import {
    applyBodyExpeditionReturnTags,
    applyCombatReportOp,
    applyExpeditionChoice,
    applyExpeditionDepart,
    applyExpeditionQuickStep,
    applyExpeditionReturnOp,
    settleDueDelegatedExpeditions,
} from '../expedition-planner.js';
import {
    applyEdictOp,
    applyRaidCombatReport,
    applyRaidRespondOp,
    createInitialRaidsState,
} from '../edict-raid-engine.js';
import {
    appendChronicleEntry,
    applyBodyChronicleTags,
    applyChronicleAddOp,
    createInitialChroniclesState,
    formatInteractionChronicle,
} from '../camp-chronicles.js';
import {
    applyBodyEventResolveTags,
    applyEventIgnoreOp,
    applyEventResolveOp,
    applyEventSpawnOp,
    applyEventTriggerOp,
    createInitialEventsState,
    rollDailySpecialEvent,
    settleExpiredSpecialEvents,
    settleLeadAwayAutonomousEvents,
} from '../camp-events.js';
import {
    advanceWorkQueueBySlots,
    applyCampWorkCompleteOp,
    applyCampWorkStartOp,
    applyThreatClueOp,
    applyThreatPlanOp,
    createInitialThreatState,
    ensureActiveThreat,
    ensureLotsDurability,
    tickThreatCountdown,
} from '../threat-intel-engine.js';
import { resolveThreatArrivalOp } from '../tactical-check-engine.js';
import {
    applyZoneExpandOp,
    createInitialZonesState,
    syncZonesWithCampState,
} from '../zone-map-engine.js';
import {
    applyQuestResolveOp,
    applyQuestStartOp,
    applyQuestStepOp,
    createInitialQuestsState,
    settleExpiredQuests,
} from '../quest-chain-engine.js';
import {
    advanceHomesteadBySlots,
    applyHomesteadActionOp,
    createInitialHomesteadState,
    ensureHomesteadState,
} from '../homestead-engine.js';
import {
    applyBuildingUseOp,
    applyBuildingUseWorkStart,
    completeTimedBuildingUseJob,
} from '../building-use-engine.js';
import { adjustSurvivorVitals } from '../survivor-vitals.js';

const SURV_TAG_RE = /(?:\[|【)surv:(time|res|favor|morale|incident|camp-establish|companion|meet|recruit|exp-return|chronicle|event-resolve|clue)(?:\||｜)([^\]】]+)(?:\]|】)/gi;

const DEFAULT_STARTER_COMPANIONS = Object.freeze([
    {
        id: 'm1',
        name: '老陶',
        roleTitle: '泥瓦木工老手',
        appearance: '五十二岁敦实中年男，花白短发，眼角风霜皱纹与淡胡茬，穿着做旧机修皮夹克，额头挂着黄铜风镜',
        recipe: {
            kitId: 'wasteland-v1',
            kitVersion: '4.0.0',
            seed: 'starter-m1-laotao',
            picks: { base: 'masc_older', outfit: 'engineer', hair: 'short', gear: 'goggles' },
            palette: { hair: '#7f8389' },
            body: { height: 'average', build: 'stocky' },
        },
    },
]);

// 默认暂居往来的周边幸存者（status='wild'，不占床位/口粮，但会在 2.5D 营地闲逛，可点击打招呼、多人深入互动或招募入营）
const DEFAULT_STARTER_VISITORS = Object.freeze([
    {
        id: 'w_suhe',
        name: '苏禾',
        roleTitle: '流浪草药师',
        appearance: '二十五岁清瘦女性，深棕高马尾，身穿洗旧野战急救白大褂与围巾，背着帆布药包，神色警觉又温和',
        bio: '沿着旧国道采集草药与消毒酒精的流浪医护，暂借营火歇脚，对稳妥守信的营长有好感。',
        recipe: {
            kitId: 'wasteland-v1',
            kitVersion: '4.0.0',
            seed: 'starter-w-suhe',
            picks: { base: 'fem_young', outfit: 'medic', hair: 'ponytail', gear: 'scarf' },
            palette: { hair: '#4a3224' },
            body: { height: 'average', build: 'slim', bust: 'medium' },
        },
    },
]);

const OCCUPATION_BONUSES = Object.freeze({
    退役工兵: { abilities: { str: 13, con: 13 }, resources: { scrap: 4 } },
    战地医护: { abilities: { int: 13, wis: 13 }, resources: { medicine: 2 } },
    荒原斥候: { abilities: { dex: 13, wis: 12 }, resources: { food: 4 } },
    拾荒木工: { abilities: { str: 12, con: 12, wis: 12 }, resources: { wood: 6 } },
});

const NEUTRAL_STARTER_ABILITIES = Object.freeze({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });

function hydrateStarterSurvivors(state, config, op) {
    const prot = op?.protagonist && typeof op.protagonist === 'object' ? op.protagonist : null;
    const hasConfiguredStarters = Array.isArray(config?.starterMembers) && config.starterMembers.length > 0;
    if (!prot && !hasConfiguredStarters) return;

    const heightLabel = { short: '偏矮', average: '中等身高', tall: '高挑' }[prot?.height || prot?.recipe?.body?.height || ''] || '';
    const buildLabel = { slim: '偏瘦', average: '匀称', stocky: '壮硕' }[prot?.build || prot?.recipe?.body?.build || ''] || '';
    const bustLabel = { flat: '纤细平胸', medium: '匀称胸型', full: '丰满曲线' }[prot?.bust || prot?.recipe?.body?.bust || ''] || '';
    const rawProtApp = String(prot?.appearance || '').trim();
    const rawProtBio = String(prot?.bio || '').trim();
    const appAlreadyDetailed = Boolean(
        rawProtApp && (
            (prot?.ageGroup && rawProtApp.includes(prot.ageGroup))
            || (prot?.faceShape && rawProtApp.includes(prot.faceShape))
            || /身穿|佩戴/.test(rawProtApp)
        )
    );
    const appearanceParts = appAlreadyDetailed
        ? [rawProtApp, rawProtBio && !rawProtApp.includes(rawProtBio) ? rawProtBio : ''].filter(Boolean)
        : [prot?.ageGroup, prot?.faceShape, heightLabel, buildLabel, bustLabel, rawProtApp, rawProtBio].filter(Boolean);

    const activeKitId = config?.spriteKit?.id === 'wasteland-v1' ? 'wasteland-v1' : 'wasteland-v2';
    const activeKitVer = activeKitId === 'wasteland-v1' ? '4.0.0' : '2.0.0';
    const lead = ensureSurvivorRecord(state, 'lead', {
        name: prot?.name || '营长',
        status: 'member',
        roleTitle: prot?.occupation || '营长',
        abilities: { ...NEUTRAL_STARTER_ABILITIES },
        recipe: prot?.recipe || {
            kitId: activeKitId,
            kitVersion: activeKitVer,
            seed: String(op?.seed || 'lead-default'),
            picks: { base: 'masc_young', outfit: 'engineer', hair: 'messy', gear: 'scarf' },
            palette: { hair: '#231f20' },
            body: { height: 'average', build: 'average' },
        },
    });
    if (lead) {
        lead.status = 'member';
        lead.name = String(prot?.name || lead.name || '营长').trim();
        lead.roleTitle = String(prot?.occupation || lead.roleTitle || '营长').trim();
        lead.appearance = appearanceParts.join(appAlreadyDetailed ? '；' : '、');
        lead.bio = String(prot?.bio || '').trim();
        lead.trait = String(prot?.trait || '').trim();
        if (prot?.recipe) lead.recipe = structuredClone(prot.recipe);
        attachFixedSpriteDescription(lead, activeKitId);
        const bonus = prot ? OCCUPATION_BONUSES[lead.roleTitle] : null;
        if (bonus) {
            for (const [k, v] of Object.entries(bonus.abilities || {})) {
                lead.abilities[k] = Math.max(lead.abilities[k] || 10, v);
            }
            if (state.camp) {
                for (const [resId, amt] of Object.entries(bonus.resources || {})) {
                    if (Object.prototype.hasOwnProperty.call(state.camp.resources || {}, resId)) {
                        applyResourceChange(state.camp, config, resId, amt);
                    }
                }
            }
        }
    }

    // 序章单人开局（op.prologue === true）：主角孤身一人，绝不预生成任何初始同伴或常驻在野访客！
    // 只有等剧情中找到同伴并完成寻找根据地后，才解锁据点功能开始建设。
    if (op?.prologue === true) {
        if (state.camp) state.camp.memberCount = 1;
        return;
    }

    const companions = hasConfiguredStarters
        ? config.starterMembers
        : ((state.camp?.memberCount || 1) >= 2 ? DEFAULT_STARTER_COMPANIONS : []);
    for (const comp of companions) {
        if (!comp?.id || comp.id === 'lead') continue;
        const rec = ensureSurvivorRecord(state, comp.id, {
            name: comp.name || comp.id,
            status: 'member',
            roleTitle: comp.roleTitle || '营地同伴',
            abilities: { ...NEUTRAL_STARTER_ABILITIES },
            recipe: comp.recipe || null,
            favor: 10,
            trust: 10,
        });
        if (rec) {
            rec.status = 'member';
            rec.appearance = String(comp.appearance || '');
            rec.bio = String(comp.bio || '');
            if (comp.recipe) rec.recipe = structuredClone(comp.recipe);
            attachFixedSpriteDescription(rec, activeKitId);
            assignPersonalQuest(rec, op?.seed || 'default');
        }
    }

    if (prot) {
        const visitors = Array.isArray(config?.starterVisitors) && config.starterVisitors.length
            ? config.starterVisitors
            : DEFAULT_STARTER_VISITORS;
        for (const vis of visitors) {
            if (!vis?.id || state.survivors?.byId?.[vis.id]) continue;
            const rec = ensureSurvivorRecord(state, vis.id, {
                name: vis.name || vis.id,
                status: 'wild',
                roleTitle: vis.roleTitle || '暂居往来幸存者',
                abilities: { str: 9, dex: 11, con: 10, int: 13, wis: 13, cha: 12 },
                recipe: vis.recipe || null,
                favor: 12,
                trust: 8,
            });
            if (rec) {
                rec.status = 'wild';
                rec.appearance = String(vis.appearance || '');
                rec.bio = String(vis.bio || '');
                if (vis.recipe) rec.recipe = structuredClone(vis.recipe);
            attachFixedSpriteDescription(rec, activeKitId);
            }
        }
    }
}

export function parseBodySurvivalTags(body) {
    const text = String(body ?? '');
    const tags = [];
    let match;
    SURV_TAG_RE.lastIndex = 0;
    let index = 0;
    while ((match = SURV_TAG_RE.exec(text))) {
        const kind = match[1].toLowerCase();
        const parts = match[2].split('|').map((s) => s.trim());
        tags.push({
            index: index++,
            kind,
            raw: match[0],
            parts,
        });
    }
    return tags;
}

function hasFullSurvivalConfig(config) {
    return Boolean(
        config
        && typeof config === 'object'
        && Array.isArray(config.resources)
        && Array.isArray(config.buildings)
        && Array.isArray(config.lots),
    );
}

function applySingleOpToState(state, op, ctx, { config, fullConfig, sessionId, getAbilityScore, onOp }) {
    const { turnId, ordinal, batchId, opIndex } = ctx;

    // 允许延迟首帧 start：只要尚未启动（!state.started）且尚未进入已建营态，允许首个 start op 正常落盘；仍严格拒收重复 start
    if (op.op === 'start') {
        const alreadyEstablished = state.camp?.established === true;
        if (state.started || alreadyEstablished) {
            return {
                ok: false,
                reason: 'start-already-executed',
                message: 'start op 重复出现或据点已建立，已拒收。',
            };
        }
        state.started = true;
        state.startConfig = {
            scenario: op.scenario,
            difficulty: op.difficulty,
            seed: String(op.seed),
            ...(op.prologue === true ? { prologue: true } : {}),
            ...(op.protagonist ? { protagonist: structuredClone(op.protagonist) } : {}),
        };
        if (fullConfig) {
            const scen = config.scenarios?.[op.scenario];
            state.clock = createInitialClock(scen?.startingDay ?? 1, 0);
            state.camp = createInitialCampState(config, { scenarioId: op.scenario, difficultyId: op.difficulty });
            if (op.prologue === true) {
                state.camp.established = false;
                state.camp.baseFound = false;
                state.camp.name = '未建据点（寻址中）';
                state.camp.establishedDay = null;
                state.camp.memberCount = 1;
            }
            hydrateStarterSurvivors(state, config, op);
            recomputeCampDerived(state.camp, config, { survivors: state.survivors, getAbilityScore });
            if (getCampUnlockStatus(state).unlocked) {
                rollDailySpecialEvent(state, config, { sessionId, day: state.clock.day });
            }
        }
    }

    if (onOp) {
        const handled = onOp(state, op, ctx);
        if (handled && handled.ok === false) return handled;
        return { ok: true };
    }

    // 接入内置时钟与营地引擎（存在完整配置时）
    if (fullConfig) {
        const campCtx = { day: state.clock.day, survivors: state.survivors, orders: state.orders, getAbilityScore };
        if (op.op === 'camp-establish') {
            const res = applyCampEstablish(state, config, op);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            if (res.newlyEstablished) {
                rollDailySpecialEvent(state, config, { sessionId, day: state.clock.day });
            }
            return { ok: true };
        }
        if (op.op === 'build-start') {
            const res = applyBuildStart(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'build-cancel') {
            const res = applyBuildCancel(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'build-upgrade') {
            const res = applyBuildUpgrade(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'build-demolish') {
            const res = applyBuildDemolish(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'assign') {
            const memberCheck = canAssignSurvivorToCamp(state, op.survivorId);
            if (!memberCheck.ok) return memberCheck;
            const res = applyCampAssign(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.survivors.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'unassign') {
            const res = applyCampUnassign(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.survivors.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'survivor-meet') {
            return applySurvivorMeet(state, config, op, ctx);
        }
        if (op.op === 'recruit') {
            const res = applySurvivorRecruit(state, config, op, ctx);
            if (res.ok) {
                const pendingEst = tryCompletePendingCampEstablishment(state, config);
                if (pendingEst.completed) {
                    rollDailySpecialEvent(state, config, { sessionId, day: state.clock.day });
                }
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'expel') {
            const res = applySurvivorExpel(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'attack') {
            const res = applySurvivorAttack(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'recipe-edit') {
            return applySurvivorRecipeEdit(state, op, ctx);
        }
        if (op.op === 'survivor-action') {
            const res = applySurvivorAction(state, config, op, { ...ctx, sessionId, getAbilityScore });
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'trade') {
            const res = applyCampTrade(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'edict') {
            const res = applyEdictOp(state.camp, op);
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'raid-respond') {
            const res = applyRaidRespondOp(state, config, op, { sessionId });
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            state.raids.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'incident-resolve') {
            const res = applyIncidentResolveOp(state, config, op);
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'expedition-depart') {
            const res = applyExpeditionDepart(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'expedition-choice') {
            const res = applyExpeditionChoice(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'expedition-return') {
            const res = applyExpeditionReturnOp(state, config, op, { getAbilityScore });
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'expedition-quick-step') {
            const res = applyExpeditionQuickStep(state, config, op, { ...ctx, sessionId, getAbilityScore });
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'chronicle-add') {
            return applyChronicleAddOp(state, op, ctx);
        }
        if (op.op === 'event-spawn') {
            return applyEventSpawnOp(state, op, ctx);
        }
        if (op.op === 'event-trigger') {
            return applyEventTriggerOp(state, op, ctx);
        }
        if (op.op === 'event-ignore') {
            const res = applyEventIgnoreOp(state, config, op, { ...ctx, sessionId, getAbilityScore });
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'event-resolve') {
            const res = applyEventResolveOp(state, config, op, { ...ctx, sessionId, getAbilityScore });
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'camp-craft') {
            const res = applyCampCraft(state, config, op, ctx);
            if (res.ok) {
                state.camp.ops.push({ ...op, turnId, ordinal });
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'cornerstone-pick') {
            const res = applyCornerstonePick(state, op, { sessionId });
            if (res.ok) {
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'threat-plan') {
            return applyThreatPlanOp(state, op);
        }
        if (op.op === 'threat-clue') {
            return applyThreatClueOp(state, op);
        }
        if (op.op === 'threat-resolve') {
            const res = resolveThreatArrivalOp(state, config, op, { sessionId });
            if (res.ok) {
                if (getCampUnlockStatus(state).unlocked) {
                    ensureActiveThreat(state, { sessionId });
                }
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'camp-work-start') {
            const res = op.kind === 'building-use'
                ? applyBuildingUseWorkStart(state, config, op)
                : applyCampWorkStartOp(state, config, op);
            if (res.ok) {
                state.camp.ops.push({ ...op, turnId, ordinal });
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'camp-work-complete') {
            const res = applyCampWorkCompleteOp(state, op, {
                onBuildingUseComplete: (st, job) => completeTimedBuildingUseJob(st, config, job, { getAbilityScore, sessionId }),
            });
            if (res.ok) {
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'zone-expand') {
            const res = applyZoneExpandOp(state, op);
            if (res.ok) {
                syncZonesWithCampState(state);
                ensureHomesteadState(state);
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'quest-start') {
            return applyQuestStartOp(state, op);
        }
        if (op.op === 'quest-step') {
            return applyQuestStepOp(state, op);
        }
        if (op.op === 'quest-resolve') {
            const res = applyQuestResolveOp(state, config, op);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'homestead-action') {
            const res = applyHomesteadActionOp(state, config, op);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'building-use') {
            const res = applyBuildingUseOp(state, config, op, { getAbilityScore, sessionId });
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'combat-report') {
            state.combatLedger.reports.push({ ...op, turnId, ordinal, batchId });
            // 战后统一消耗战前热餐 Buff、战术包消耗品与战斗中用掉的急救药品
            consumeCampCombatPrep(state.camp, op.used);
            for (const item of Array.isArray(op.used) ? op.used : []) {
                if ((item?.resource === 'medicine' || item?.resource === 'meds') && Number(item?.amount) > 0) {
                    const medKey = resolveCampResourceId(state.camp, config, ['medicine', 'meds'], '药品');
                    if (medKey && Object.prototype.hasOwnProperty.call(state.camp?.resources || {}, medKey)) {
                        applyResourceChange(state.camp, config, medKey, -Math.floor(Number(item.amount)));
                    }
                }
            }
            // 废土基石「以战养营」：每次战斗胜利自动缴获废铁 +4、口粮 +3
            if (op.outcome === 'victory' && hasCornerstone(state, 'cs_spoils_of_war')) {
                applyResourceChange(state.camp, config, 'scrap', 4);
                applyResourceChange(state.camp, config, 'food', 3);
            }
            const raidRes = applyRaidCombatReport(state, config, op);
            if (raidRes.matchedRaid) {
                evaluatePersonalQuests(state);
                recomputeCampDerived(state.camp, config, campCtx);
                return { ok: true };
            }
            const res = applyCombatReportOp(state, config, op, ctx);
            evaluatePersonalQuests(state);
            recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'clock') {
            const step = applyClockOp(state.clock, op);
            if (!step.ok) return step;
            state.clock = step.clock;
            ensureLotsDurability(state.camp);
            // 同步推进实时作业队列、末世农牧生长与左上角未知威胁倒计时（与现实时间流逝完全等价！）
            advanceWorkQueueBySlots(state, step.advanced, {
                onBuildingUseComplete: (st, job) => completeTimedBuildingUseJob(st, config, job, { getAbilityScore, sessionId }),
            });
            advanceHomesteadBySlots(state, step.advanced);
            if (getCampUnlockStatus(state).unlocked) {
                ensureActiveThreat(state, { sessionId });
                tickThreatCountdown(state, step.advanced);
                // 按经过时段同步休息恢复与值守消耗（仅对非跨日时段做平滑调整；跨日由 day-settle 主结算）
                if (step.advanced > 0 && step.crossedDays.length === 0) {
                    const hasBed = (Number(state.camp?.memberCount) || 1) <= (Number(state.camp?.beds) || 0);
                    const hasSupplies = (Number(state.camp?.resources?.food) || 0) > 0 && (Number(state.camp?.resources?.water) || 0) > 0;
                    const isRestClock = /休整|小憩|休息/.test(String(op.reason || ''));
                    for (const surv of Object.values(state.survivors?.byId || {})) {
                        if (!surv || surv.status !== 'member') continue;
                        const working = Boolean(state.camp?.assignments?.[surv.id]);
                        if (!working || isRestClock) {
                            const baseStamina = isRestClock ? (hasBed ? 16 : 10) : (hasBed ? 8 : 4);
                            const baseEnergy = isRestClock ? (hasBed ? 14 : 9) : (hasBed ? 7 : 4);
                            const shortageFactor = hasSupplies ? 1 : (isRestClock ? 0.7 : 0.4);
                            const sGain = baseStamina * step.advanced * shortageFactor;
                            const eGain = baseEnergy * step.advanced * shortageFactor;
                            adjustSurvivorVitals(surv, { staminaDelta: Math.round(sGain), energyDelta: Math.round(eGain) });
                        } else {
                            adjustSurvivorVitals(surv, { staminaDelta: -4 * step.advanced, energyDelta: -3 * step.advanced });
                        }
                    }
                }
            }
            // 若主角正在外带队探险，时间推进时留守据点的特质 NPC 会主动判断并处理活跃突发事件
            settleLeadAwayAutonomousEvents(state, config, { sessionId, getAbilityScore });
            for (const settledDay of step.crossedDays) {
                const nextDay = settledDay + 1;
                const settled = settleCampDay(state, config, {
                    sessionId,
                    settledDay,
                    nextDay,
                    difficultyId: state.startConfig?.difficulty || null,
                    getAbilityScore,
                });
                state.camp = settled.state.camp;
                state.survivors = settled.state.survivors;
                state.raids = settled.state.raids || state.raids;
                state.orders = settled.state.orders || state.orders;
                state.milestones = settled.state.milestones || state.milestones;
                state.chronicles = settled.state.chronicles || state.chronicles;
                if (settled.state._chronicleWriteSeq !== undefined) {
                    state._chronicleWriteSeq = settled.state._chronicleWriteSeq;
                }
                state.timelineTriggered = settled.state.timelineTriggered;
                state.pendingBriefLines = settled.state.pendingBriefLines;
                // 跨日伤亡落定后再结算过期事件（避免已阵亡成员仍被选中自主处置或写入参与人）
                const briefLenBeforeExpired = state.pendingBriefLines.length;
                const dayBriefCount = Array.isArray(settled.report?.briefLines) ? settled.report.briefLines.length : 0;
                const expiredEvents = settleExpiredSpecialEvents(state, config, { currentDay: nextDay, sessionId, getAbilityScore });
                if (dayBriefCount > 0 && state.pendingBriefLines.length > briefLenBeforeExpired) {
                    const expiredLines = state.pendingBriefLines.splice(briefLenBeforeExpired);
                    state.pendingBriefLines.splice(Math.max(0, briefLenBeforeExpired - dayBriefCount), 0, ...expiredLines);
                }
                settleExpiredQuests(state, config, nextDay);
                if (expiredEvents.length) {
                    settled.report.expiredEvents = expiredEvents;
                    const afterAll = { ...(state.camp?.resources || {}) };
                    const beforeAll = settled.report.resourcesBefore || {};
                    const mergedDeltas = {};
                    for (const k of new Set([...Object.keys(beforeAll), ...Object.keys(afterAll)])) {
                        const d = Math.round(((Number(afterAll[k]) || 0) - (Number(beforeAll[k]) || 0)) * 100) / 100;
                        if (d !== 0) mergedDeltas[k] = d;
                    }
                    settled.report.resourcesAfter = afterAll;
                    settled.report.resourceDeltas = mergedDeltas;
                    if (Number.isFinite(Number(state.camp?.morale))) {
                        settled.report.moraleFinal = Number(state.camp.morale);
                    }
                }
                state.dayReports.push(settled.report);
                if (getCampUnlockStatus(state).unlocked) {
                    rollDailySpecialEvent(state, config, { sessionId, day: nextDay });
                }
            }
            settleDueDelegatedExpeditions(state, config, { getAbilityScore });
            evaluatePersonalQuests(state);
            recomputeCampDerived(state.camp, config, campCtx);
            syncZonesWithCampState(state);
            ensureHomesteadState(state);
            return { ok: true };
        }
    }

    // 其余领域骨架归类（第 8、13、15、19 步各自消费）
    if (op.op === 'combat-report') {
        state.combatLedger.reports.push({ ...op, turnId, ordinal, batchId });
    } else if (op.op === 'combat-panel') {
        state.combatLedger.panelEntries.push({ ...op, turnId, ordinal, batchId });
    } else if (op.op.startsWith('build-') || op.op === 'trade' || op.op === 'edict') {
        state.camp.ops.push({ ...op, turnId, ordinal });
    } else if (op.op === 'raid-respond') {
        state.raids.ops.push({ ...op, turnId, ordinal });
    } else if (['assign', 'unassign', 'survivor-meet', 'recruit', 'expel', 'attack', 'recipe-edit'].includes(op.op)) {
        state.survivors.ops.push({ ...op, turnId, ordinal });
    } else if (op.op.startsWith('expedition-')) {
        state.expeditions.ops.push({ ...op, turnId, ordinal });
    }
    return { ok: true, opIndex };
}

export function replayJournal(lineageOrTurns, config = {}, handlers = {}) {
    const lineage = lineageOrTurns && !Array.isArray(lineageOrTurns) && Array.isArray(lineageOrTurns.entries)
        ? lineageOrTurns
        : extractJournalLineage(lineageOrTurns);

    const fullConfig = hasFullSurvivalConfig(config);
    const sessionId = String(handlers.sessionId || config?.sessionId || 'default-session');
    const getAbilityScore = typeof handlers.getAbilityScore === 'function' ? handlers.getAbilityScore : null;

    const initialCamp = fullConfig
        ? createInitialCampState(config)
        : { lots: {}, resources: {}, morale: 60, ops: [] };
    if (fullConfig) {
        initialCamp.established = false;
        initialCamp.baseFound = false;
    }

    const state = {
        version: 1,
        started: false,
        startConfig: null,
        clock: createInitialClock(1, 0),
        camp: initialCamp,
        survivors: createInitialSurvivorsState(),
        raids: createInitialRaidsState(),
        orders: createInitialOrdersState(),
        milestones: { fullMoonCleared: false, fullMoonDay: null, fullMoonSummary: null, endlessWavesSpawned: [] },
        expeditions: { byId: {}, ops: [] },
        events: createInitialEventsState(),
        threat: createInitialThreatState(),
        zones: createInitialZonesState(),
        quests: createInitialQuestsState(),
        homestead: createInitialHomesteadState(),
        chronicles: createInitialChroniclesState(),
        combatLedger: { reports: [], panelEntries: [] },
        statsLedger: { entries: [] },
        timelineTriggered: [],
        dayReports: [],
        pendingBriefLines: [],
        acceptedOps: [],
        rejectedOps: [],
        bodyTags: [],
        diagnostics: [...(lineage.diagnostics || [])],
        haltsWrite: Boolean(lineage.hasUnsupportedVersion),
        headTurnId: lineage.headTurnId || null,
        turnCount: lineage.entries.length,
        brief: '',
    };

    const onOp = typeof handlers.onOp === 'function' ? handlers.onOp : null;
    const onBodyTag = typeof handlers.onBodyTag === 'function' ? handlers.onBodyTag : null;

    for (const entry of lineage.entries) {
        const ctx = {
            turnId: entry.turnId,
            parentTurnId: entry.parentTurnId,
            ordinal: entry.ordinal,
            batchId: entry.batchId,
            config,
        };

        // 1. 先处理本回合 input 中的合法 ops
        for (let opIndex = 0; opIndex < entry.validOps.length; opIndex += 1) {
            const op = entry.validOps[opIndex];
            const res = applySingleOpToState(state, op, { ...ctx, opIndex }, {
                config,
                fullConfig,
                sessionId,
                getAbilityScore,
                onOp,
            });
            if (res && res.ok === false) {
                const reason = res.reason || 'op-rejected';
                state.rejectedOps.push({ turnId: entry.turnId, ordinal: entry.ordinal, batchId: entry.batchId, opIndex, op, reason });
                state.diagnostics.push({
                    code: reason,
                    turnId: entry.turnId,
                    ordinal: entry.ordinal,
                    batchId: entry.batchId,
                    op: op.op,
                    message: res.message || reason,
                });
                continue;
            }

            state.acceptedOps.push({
                turnId: entry.turnId,
                ordinal: entry.ordinal,
                batchId: entry.batchId,
                phase: 'input-op',
                op,
            });
        }

        // 记录解析期被拒收的非法 ops
        for (const bad of entry.rejectedOps || []) {
            state.rejectedOps.push({
                turnId: entry.turnId,
                ordinal: entry.ordinal,
                batchId: entry.batchId,
                opIndex: bad.index,
                op: bad.raw,
                reason: bad.reason,
            });
        }

        // 2. 再处理本回合 body 中的模型标签
        const tags = parseBodySurvivalTags(entry.body);
        const turnTimeTags = [];
        const turnResTags = [];
        const turnFavorTags = [];
        const turnMoraleTags = [];
        const turnIncidentTags = [];
        const turnCompanionTags = [];
        const turnEstablishTags = [];
        const turnExpReturnTags = [];
        const turnChronicleTags = [];
        const turnEventResolveTags = [];
        const turnClueTags = [];

        for (const tag of tags) {
            const record = { ...tag, turnId: entry.turnId, ordinal: entry.ordinal, phase: 'body-tag' };
            if (onBodyTag) {
                const tagRes = onBodyTag(state, record, ctx);
                if (tagRes && tagRes.ok === false) {
                    state.diagnostics.push({
                        code: tagRes.reason || 'body-tag-rejected',
                        turnId: entry.turnId,
                        ordinal: entry.ordinal,
                        tag: tag.raw,
                        message: tagRes.message || tagRes.reason || 'body tag rejected',
                    });
                    continue;
                }
            } else if (fullConfig) {
                if (tag.kind === 'time') turnTimeTags.push(record);
                else if (tag.kind === 'res') turnResTags.push(record);
                else if (tag.kind === 'favor') turnFavorTags.push(record);
                else if (tag.kind === 'morale') turnMoraleTags.push(record);
                else if (tag.kind === 'incident') turnIncidentTags.push(record);
                else if (tag.kind === 'companion' || tag.kind === 'recruit' || tag.kind === 'meet') turnCompanionTags.push(record);
                else if (tag.kind === 'camp-establish') turnEstablishTags.push(record);
                else if (tag.kind === 'exp-return') turnExpReturnTags.push(record);
                else if (tag.kind === 'chronicle') turnChronicleTags.push(record);
                else if (tag.kind === 'event-resolve') turnEventResolveTags.push(record);
                else if (tag.kind === 'clue') turnClueTags.push(record);
            }
            state.bodyTags.push(record);
        }

        if (fullConfig && !onBodyTag) {
            let unlockedThisTurn = false;
            if (turnCompanionTags.length) {
                const compOutcome = applyBodyCompanionTags(state, config, turnCompanionTags, ctx);
                for (const d of compOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
                for (const joinedSurv of compOutcome.joined || []) {
                    appendChronicleEntry(state, {
                        id: `chr_join_${entry.turnId}_${joinedSurv.id}`,
                        kind: 'interaction',
                        day: state.clock?.day || 1,
                        slotName: state.clock?.slotName || '白天',
                        title: `第${state.clock?.day || 1}天·同伴「${joinedSurv.name}」加入`,
                        overview: `${joinedSurv.name}（${joinedSurv.roleTitle || '荒原同伴'}）正式与主角结伴同行。`,
                        details: joinedSurv.appearance
                            ? `在荒原旅途中结识并吸纳了「${joinedSurv.name}」（${joinedSurv.roleTitle || '同伴'}，${joinedSurv.appearance}）。`
                            : `在荒原旅途中结识并吸纳了「${joinedSurv.name}」（${joinedSurv.roleTitle || '同伴'}）加入同行。`,
                        impact: `同行同伴 +1（当前共 ${state.camp?.memberCount || 2} 人）`,
                        summary: `【第${state.clock?.day || 1}天｜同伴加入】「${joinedSurv.name}」（${joinedSurv.roleTitle || '同伴'}）正式加入同行。`,
                        participants: [joinedSurv.name],
                        tags: ['同伴入队', joinedSurv.name],
                        turnId: entry.turnId,
                        ordinal: entry.ordinal,
                        source: 'companion-join',
                    });
                }
                const pendingEst = tryCompletePendingCampEstablishment(state, config);
                if (pendingEst.completed) unlockedThisTurn = true;
            }
            if (turnEstablishTags.length) {
                const lastEst = turnEstablishTags[turnEstablishTags.length - 1];
                const [campName, terrainNote, initialSummary] = lastEst.parts || [];
                const estRes = applyCampEstablish(state, config, {
                    campName: campName || state.camp?.name || '灰烬避难所',
                    terrainNote: terrainNote || '',
                    initialSummary: initialSummary || '',
                });
                if (estRes?.newlyEstablished) unlockedThisTurn = true;
            }
            if (unlockedThisTurn) {
                rollDailySpecialEvent(state, config, { sessionId, day: state.clock.day });
            }
            if (turnResTags.length) {
                const resOutcome = applyBodyResourceTags(state.camp, config, turnResTags);
                for (const d of resOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
            }
            if (turnFavorTags.length) {
                const favorOutcome = applyBodyFavorTags(state, config, turnFavorTags, {
                    favorTier: handlers.favorTier || 'normal',
                });
                for (const d of favorOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
            }
            if (turnMoraleTags.length) {
                const moraleOutcome = applyBodyMoraleTags(state.camp, config, turnMoraleTags);
                for (const d of moraleOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
            }
            if (turnIncidentTags.length) {
                const incidentOutcome = applyBodyIncidentTags(state, config, turnIncidentTags, ctx);
                for (const d of incidentOutcome.diagnostics) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
            }
            if (turnEventResolveTags.length) {
                applyBodyEventResolveTags(state, turnEventResolveTags);
            }
            if (turnClueTags.length) {
                if (getCampUnlockStatus(state).unlocked) ensureActiveThreat(state, { sessionId });
                for (const ct of turnClueTags) {
                    const [rawChannel, rawText, rawSource] = ct.parts || [];
                    const ch = ['npc-chat', 'igs-event', 'expedition', 'recon'].includes(rawChannel) ? rawChannel : 'igs-event';
                    const txt = rawText || rawChannel || '';
                    if (txt) {
                        applyThreatClueOp(state, { channel: ch, text: txt, sourceName: rawSource || '剧情线索' });
                    }
                }
            }
            let expReturnChronicleId = '';
            if (turnExpReturnTags.length) {
                const expRet = applyBodyExpeditionReturnTags(state, config, turnExpReturnTags);
                expReturnChronicleId = expRet?.settled?.[0]?.chronicle?.id || '';
            }
            if (turnChronicleTags.length) {
                applyBodyChronicleTags(state, turnChronicleTags, {
                    ...ctx,
                    mergeExpeditionChronicleId: expReturnChronicleId,
                });
            } else {
                // 若正文未显式输出 [surv:chronicle|...]，为营地深入互动与特殊事件自动兜底归档包含「概要 + 经过 + 变动」的结构化纪要
                const rawInput = String(entry.playerText || entry.input || '');
                const isInteractTurn = rawInput.includes('[营地深入互动');
                const isEventTurn = rawInput.includes('[营地特殊事件') || rawInput.includes('[营地沉浸事件·结局结算');
                if (isInteractTurn || isEventTurn) {
                    const cleanBody = String(entry.body || '')
                        .replace(/<think>[\s\S]*?<\/think>/gi, '')
                        .replace(/\[(?:igs|surv)[^\]]*\]/gi, '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    const excerpt = cleanBody.slice(0, 260);
                    const impactBits = [
                        ...turnFavorTags.map((t) => `${t.parts?.[0] || ''}好感${t.parts?.[1] || ''}`),
                        ...turnResTags.map((t) => `${t.parts?.[0] || ''}${t.parts?.[1] || ''}`),
                        ...turnMoraleTags.map((t) => `士气${t.parts?.[0] || ''}`),
                    ].filter(Boolean);
                    const impactText = impactBits.join('、');
                    if (isInteractTurn) {
                        const targetMatch = rawInput.match(/主要对话对象：\s*-\s*([^\s（(]+)/);
                        const locMatch = rawInput.match(/地点：([^｜\n]+)/);
                        const topicMatch = rawInput.split('\n')[0]?.trim() || '';
                        const rec = formatInteractionChronicle({
                            targetName: targetMatch?.[1] || '营地同伴',
                            locationLabel: locMatch?.[1]?.trim() || state.camp?.name || '营地',
                            day: state.clock?.day || 1,
                            slotName: state.clock?.slotName || '白天',
                            topic: topicMatch.slice(0, 50),
                            outcomeSummary: excerpt || '完成了一次营地深入交谈。',
                            impactText,
                            turnId: entry.turnId,
                            ordinal: entry.ordinal,
                        });
                        appendChronicleEntry(state, rec);
                    } else if (isEventTurn) {
                        const evTitleMatch = rawInput.match(/事件摘要：([^\n]+)/);
                        const evTitle = evTitleMatch?.[1]?.trim() || '营地突发状况';
                        appendChronicleEntry(state, {
                            id: `chr_turn_${entry.turnId}`,
                            kind: 'event',
                            day: state.clock?.day || 1,
                            slotName: state.clock?.slotName || '白天',
                            title: `第${state.clock?.day || 1}天·处置「${evTitle.slice(0, 24)}」`,
                            overview: `主角亲赴现场处理了「${evTitle}」。`,
                            details: excerpt || '已现场处置完毕并稳住局势。',
                            impact: impactText || '事件已妥善收尾',
                            summary: `【第${state.clock?.day || 1}天｜事件纪要】${evTitle}：${excerpt || '已现场处置完毕。'}`,
                            tags: ['亲赴处理', '营地事件'],
                            turnId: entry.turnId,
                            ordinal: entry.ordinal,
                            source: 'special-event',
                        });
                    }
                }
            }
            // 更新仍在进行中的主角带队探险回合进度，并摘录本轮探险关键经过供返营纪要汇总
            const cleanStoryBeat = String(entry.body || '')
                .replace(/<think>[\s\S]*?<\/think>/gi, '')
                .replace(/\[(?:igs|surv)[^\]]*\]/gi, '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 120);
            const isLedExpeditionStoryTurn = /\[主角带队探险/.test(String(entry.playerText || entry.input || ''));
            const activeLedList = Object.values(state.expeditions?.byId || {}).filter(
                (exp) => exp && exp.status === 'active' && exp.mode === 'led',
            );
            if (isLedExpeditionStoryTurn) {
                for (const exp of activeLedList) {
                    exp.lastStoryTurnId = entry.turnId;
                    exp.storyTurns = (exp.storyTurns || 0) + 1;
                    if (cleanStoryBeat) {
                        if (!Array.isArray(exp.storyLogs)) exp.storyLogs = [];
                        if (exp.storyLogs.length < 6) exp.storyLogs.push(cleanStoryBeat);
                    }
                }
            }

            let timeOutcome = null;
            if (turnTimeTags.length) {
                timeOutcome = applyBodyTimeTags(state.clock, turnTimeTags);
            } else if (isLedExpeditionStoryTurn) {
                // 主角带队探险期间：基地不自行推进时间，每轮探险剧情若正文未显式声明耗时则默认按 +1 时段（6小时）推进基地时间
                const autoClock = applyClockOp(state.clock, { op: 'clock', advance: 1, reason: '带队探险耗时' });
                if (autoClock && autoClock.ok !== false) {
                    timeOutcome = {
                        clock: autoClock.clock,
                        advanced: autoClock.advanced || 1,
                        crossedDays: autoClock.crossedDays || [],
                        diagnostics: [],
                    };
                }
            }

            if (timeOutcome) {
                state.clock = timeOutcome.clock;
                if (timeOutcome.advanced > 0) {
                    ensureLotsDurability(state.camp);
                    advanceWorkQueueBySlots(state, timeOutcome.advanced, {
                        onBuildingUseComplete: (st, job) => completeTimedBuildingUseJob(st, config, job, { getAbilityScore, sessionId }),
                    });
                    advanceHomesteadBySlots(state, timeOutcome.advanced);
                    if (getCampUnlockStatus(state).unlocked) {
                        ensureActiveThreat(state, { sessionId });
                        tickThreatCountdown(state, timeOutcome.advanced);
                    }
                    for (const exp of activeLedList) {
                        exp.elapsedSlots = (Number(exp.elapsedSlots) || 0) + timeOutcome.advanced;
                    }
                }
                settleLeadAwayAutonomousEvents(state, config, { sessionId, getAbilityScore });
                for (const d of timeOutcome.diagnostics || []) {
                    state.diagnostics.push({ ...d, turnId: entry.turnId, ordinal: entry.ordinal });
                }
                for (const settledDay of timeOutcome.crossedDays || []) {
                    const nextDay = settledDay + 1;
                    const settled = settleCampDay(state, config, {
                        sessionId,
                        settledDay,
                        nextDay,
                        difficultyId: state.startConfig?.difficulty || null,
                        getAbilityScore,
                    });
                    state.camp = settled.state.camp;
                    state.survivors = settled.state.survivors;
                    state.raids = settled.state.raids || state.raids;
                    state.orders = settled.state.orders || state.orders;
                    state.milestones = settled.state.milestones || state.milestones;
                    state.chronicles = settled.state.chronicles || state.chronicles;
                    if (settled.state._chronicleWriteSeq !== undefined) {
                        state._chronicleWriteSeq = settled.state._chronicleWriteSeq;
                    }
                    state.timelineTriggered = settled.state.timelineTriggered;
                    state.pendingBriefLines = settled.state.pendingBriefLines;
                    const briefLenBeforeExpired = state.pendingBriefLines.length;
                    const dayBriefCount = Array.isArray(settled.report?.briefLines) ? settled.report.briefLines.length : 0;
                    const expiredEvents = settleExpiredSpecialEvents(state, config, { currentDay: nextDay, sessionId, getAbilityScore });
                    if (dayBriefCount > 0 && state.pendingBriefLines.length > briefLenBeforeExpired) {
                        const expiredLines = state.pendingBriefLines.splice(briefLenBeforeExpired);
                        state.pendingBriefLines.splice(Math.max(0, briefLenBeforeExpired - dayBriefCount), 0, ...expiredLines);
                    }
                    settleExpiredQuests(state, config, nextDay);
                    if (expiredEvents.length) {
                        settled.report.expiredEvents = expiredEvents;
                        const afterAll = { ...(state.camp?.resources || {}) };
                        const beforeAll = settled.report.resourcesBefore || {};
                        const mergedDeltas = {};
                        for (const k of new Set([...Object.keys(beforeAll), ...Object.keys(afterAll)])) {
                            const d = Math.round(((Number(afterAll[k]) || 0) - (Number(beforeAll[k]) || 0)) * 100) / 100;
                            if (d !== 0) mergedDeltas[k] = d;
                        }
                        settled.report.resourcesAfter = afterAll;
                        settled.report.resourceDeltas = mergedDeltas;
                        if (Number.isFinite(Number(state.camp?.morale))) {
                            settled.report.moraleFinal = Number(state.camp.morale);
                        }
                    }
                    state.dayReports.push(settled.report);
                    if (getCampUnlockStatus(state).unlocked) {
                        rollDailySpecialEvent(state, config, { sessionId, day: nextDay });
                    }
                }
                settleDueDelegatedExpeditions(state, config, { getAbilityScore });
            }
            evaluatePersonalQuests(state);
            recomputeCampDerived(state.camp, config, { survivors: state.survivors, orders: state.orders, getAbilityScore });
        }
    }

    if (fullConfig) {
        syncZonesWithCampState(state);
        ensureHomesteadState(state);
        evaluatePersonalQuests(state);
        state.brief = formatCampBrief(state, config);
    }

    return state;
}

// 2026-11-25 助手裁决：建设页面纯程序即时演算部署（权威血统 + 本地待提交草稿叠加），
// 不修改 authoritative，返回即时生效的 preview 态及每条草稿的接纳/拒收结果。
export function replayWithPendingDrafts(lineageOrTurns, pendingOps = [], config = {}, handlers = {}) {
    const authoritative = replayJournal(lineageOrTurns, config, handlers);
    const preview = structuredClone(authoritative);
    const fullConfig = hasFullSurvivalConfig(config);
    const sessionId = String(handlers.sessionId || config?.sessionId || 'default-session');
    const getAbilityScore = typeof handlers.getAbilityScore === 'function' ? handlers.getAbilityScore : null;
    const onOp = typeof handlers.onOp === 'function' ? handlers.onOp : null;
    const pendingAccepted = [];
    const pendingRejected = [];
    const nextOrdinal = (authoritative.turnCount || 0) + 1;

    for (let i = 0; i < (Array.isArray(pendingOps) ? pendingOps.length : 0); i += 1) {
        const raw = pendingOps[i];
        const op = raw && raw.op ? raw : (raw?.op?.op ? raw.op : null);
        if (!op) continue;
        const res = applySingleOpToState(
            preview,
            op,
            { turnId: 'pending-draft', ordinal: nextOrdinal, batchId: 'pending', opIndex: i, config },
            { config, fullConfig, sessionId, getAbilityScore, onOp },
        );
        if (res && res.ok === false) {
            pendingRejected.push({ index: i, op, reason: res.reason || 'op-rejected', message: res.message || '' });
        } else {
            pendingAccepted.push({ index: i, op });
        }
    }

    if (fullConfig) {
        syncZonesWithCampState(preview);
        ensureHomesteadState(preview);
        evaluatePersonalQuests(preview);
        recomputeCampDerived(preview.camp, config, { survivors: preview.survivors, orders: preview.orders, getAbilityScore });
        preview.brief = formatCampBrief(preview, config);
    }

    return {
        authoritative,
        preview,
        pendingAccepted,
        pendingRejected,
    };
}
