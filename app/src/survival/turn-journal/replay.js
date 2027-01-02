// 回合日志重放核心：纯函数 replayJournal(lineageOrTurns, config, handlers)。
// 严格顺序：按血统每回合先处理 input ops，再处理 body 标签；
// 当 config 包含合法 survival_config（resources/buildings/lots）时，自动驱动时钟、营地引擎与跨日 7 阶段结算，
// 并支持 replayWithPendingDrafts 叠加本地待提交草稿供建设页纯程序即时演算部署（2026-11-25 助手裁决）。

import { extractJournalLineage } from './lineage.js';
import { validateEventSettlements } from '../event-settlement-rules.js';
import { eventVisitorId, parseEventCheckParts, parseEventRecruitParts, validateOp } from './ops-schema.js';
import {
    advanceCampOrderBySlots, applyCampDeputyOp, applyCampIntrigueActionOp, checkAwayDisobedience,
    applyCaseDiscoverOp, applyCaseResolveOp, clearMemberIntrigue, createCampIntrigue, isProtagonistAway, registerCampRecruits, revealsPrivateRole, validChatClue,
} from '../camp-intrigue-engine.js';
import { stripCotBlocks } from '../logical-message-view.js';
import { advanceToNextMilestone, applyBodyTimeTags, applyClockOp, createInitialClock, setClockSpeed } from '../clock.js';
import {
    advancePrologueHungerTurn,
    applyBodyIncidentTags,
    applyBodyMoraleTags,
    applyBodyResourceTags,
    applyBuildCancel,
    applyBuildDemolish,
    applyBuildStart,
    applyBuildUpgrade,
    applyBuildUpgradeBranch,
    applyCampAssign,
    applyCampEstablish,
    applyCampTrade,
    applyCampUnassign,
    applyFacilityModInstall,
    applyFacilityModRemove,
    applyIncidentResolveOp,
    applyLotPowerToggle,
    applyProductionBillSet,
    applyResourceChange,
    createInitialCampState,
    createInitialPrologueState,
    formatCampBrief,
    getCampUnlockStatus,
    getResourceDefsMap,
    recomputeCampDerived,
    settleCampDay,
    tryCompletePendingCampEstablishment,
} from '../camp-engine.js';
import {
    applyBodyCompanionTags,
    recruitCampGate,
    applyBodyFavorTags,
    parseFavorDelta,
    applySurvivorAction,
    applySurvivorAttack,
    applySurvivorMeet,
    applySurvivorRecipeEdit,
    applySurvivorRecruit,
    applySurvivorWounds,
    assignPersonalQuest,
    attachFixedSpriteDescription,
    canAssignSurvivorToCamp,
    createInitialSurvivorsState,
    deriveCompanionRecipeFromText,
    ensureSurvivorRecord,
    evaluatePersonalQuests,
    isPromptExampleGhostSurvivor,
    resolveCampResourceId,
} from '../survivor-engine.js';
import {
    applyArmoryForgeOp,
    applyArmoryRepairOp,
    finalizeArmoryRepairJob,
    applyArmoryDismantleOp,
    applyArmoryWear,
    applyCampCraft,
    consumeCampCombatPrep,
    normalizeTacticalItemId,
    UNIFIED_TACTICAL_ITEM_DEFS,
} from '../camp-arsenal.js';
import {
    applyCornerstonePick,
    createInitialOrdersState,
    hasCornerstone,
} from '../camp-orders.js';
import {
    activeSpire,
    applyBodyExpeditionReturnTags,
    applyCombatReportOp,
    applyExpeditionChoice,
    applyExpeditionDepart,
    applyExpeditionQuickStep,
    applyExpeditionReturnOp,
    applyRegionDiscoverOp,
    applyRegionProgressUpdate,
    applySpireCombatReport,
    applySpireOp,
    packStoryItems,
    createInitialRegionsState,
    ensureRegionsState,
    getUnlockedRegionRings,
    settleDueDelegatedExpeditions,
} from '../expedition-planner.js';
import { applyRadioRespondOp, finishExpeditionRadio, tickCampRadioCalls, tickSpireRadioCalls } from '../radio-engine.js';
import { protagonistTrip } from '../camp-presence.js';
import { COMBAT_GAIN_CATEGORIES, extractGainDirectives, parseStartFields } from '../../scene/combat-directives.js';
import { canonicalizeIgsDirectives } from '../../scene/directive-tags.js';
import { extractSceneDirectives } from '../../scene/scene-directives.js';
import { buildProtagonistProfile } from '../protagonist-profile.js';
import {
    advanceAwayCampRaid,
    applyEdictOp,
    applyRaidCombatReport,
    applyRaidRespondOp,
    createInitialRaidsState,
} from '../edict-raid-engine.js';
import {
    appendChronicleEntry,
    enrichReturnedExpedition,
    applyChronicleAddOp,
    createInitialChroniclesState,
    trimLedgerTimeline,
} from '../camp-chronicles.js';
import { applyLedgerProgress } from '../camp-ledger-compression.js';
import {
    applyBodyEventResolveTags,
    applyEventDemoteOp,
    applyEventIgnoreOp,
    applyEventResolveOp,
    applyEventSpawnOp,
    applyEventTriggerOp,
    createInitialEventsState,
    settleExpiredSpecialEvents,
    settleLeadAwayAutonomousEvents,
} from '../camp-events.js';
import {
    advanceWorkQueueBySlots,
    applyCampWorkCompleteOp,
    applyCampWorkStartOp,
    applyThreatClueOp,
    applyCampDefensePlanOp,
    evaluateSilentThreatPerception,
    applyThreatPlanOp,
    createInitialThreatState,
    ensureActiveThreat,
    ensureLotsDurability,
    tickThreatCountdown,
} from '../threat-intel-engine.js';
import { resolveThreatArrivalOp } from '../tactical-check-engine.js';
import {
    applyLotClear,
    applyZoneExpandOp,
    createInitialZonesState,
    evaluateLotAdjacency,
    evaluateZoneSpecialization,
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
    startMemberTreatment,
    completeTimedBuildingUseJob,
} from '../building-use-engine.js';
import { adjustSurvivorVitals } from '../survivor-vitals.js';
import {
    applyCustomBlueprintRegisterOp,
    applyCustomBlueprintRemoveOp,
    blueprintToBuildingDef,
    createInitialCustomRegistryState as createCompilerCustomRegistryState,
} from '../blueprint-compiler.js';
import { applyStoryBlueprintPick } from '../story-blueprints.js';
import {
    applyRelicReverseEngineerOp,
    applyTechStartOp,
    applyZeitgeistPickOp,
    createInitialTechState,
} from '../tech-zeitgeist-engine.js';
import {
    applyOutpostConvoyConfigOp,
    applyOutpostEstablishOp,
    applyVehicleModInstallOp,
    applyVehicleRepairOp,
    createInitialOutpostVehicleState,
} from '../outpost-vehicle-engine.js';
import {
    applySettlementContractAcceptOp,
    applySettlementContractFulfillOp,
    applySettlementDiplomacyActionOp,
    applySettlementTradeOp,
    createInitialDiplomacyState,
} from '../faction-diplomacy-engine.js';
import {
    applyCouncilVoteOp,
    createInitialCouncilState,
} from '../social-mastery-engine.js';
import {
    applyEndlessModeToggleOp,
    applyMegaprojectContributeOp,
    applyMegaprojectSelectOp,
    createInitialMegaprojectState,
    resolveMegaprojectCrisisOp,
} from '../megaproject-engine.js';

const SURV_TAG_RE = /(?:\[|【)surv:(time|res|injury|favor|trust|intrigue-clue|check|morale|incident|camp-establish|companion|meet|recruit|exp-return|chronicle|event-resolve|event-choices|event-check|clue)(?:\||｜)([^\]】]+)(?:\]|】)/gi;

const DEFAULT_STARTER_COMPANIONS = Object.freeze([
    {
        id: 'm1',
        name: '老陶',
        gender: 'masc',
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
        gender: 'fem',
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
    const autoProfile = buildProtagonistProfile(prot || {});
    state.protagonist = structuredClone(autoProfile);

    if (!prot && !hasConfiguredStarters && op?.prologue !== true) return;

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

    const activeKitId = config?.spriteKit?.id || 'wasteland-v3';
    // 已有的捏人/预设配方由 ensureSurvivorRecord 校正冲突，不重抽合法选择。
    const starterSprite = (person, id) => ({
        gender: person?.gender,
        recipe: person?.recipe || deriveCompanionRecipeFromText({
            kitId: activeKitId,
            seed: `${op.seed}|${id}`,
            name: person?.name,
            gender: person?.gender,
            roleTitle: person?.roleTitle || person?.occupation,
            appearance: person?.appearance,
        }),
    });
    const lead = ensureSurvivorRecord(state, 'lead', {
        name: autoProfile.name || '营长',
        status: 'member',
        roleTitle: autoProfile.occupation || '营长',
        abilities: { ...autoProfile.abilities },
        ...starterSprite(prot, 'lead'),
    });
    if (lead) {
        lead.status = 'member';
        lead.name = String(prot?.name || lead.name || autoProfile.name || '营长').trim();
        lead.roleTitle = String(prot?.occupation || lead.roleTitle || autoProfile.occupation || '营长').trim();
        lead.appearance = appearanceParts.join(appAlreadyDetailed ? '；' : '、');
        lead.bio = String(prot?.bio || '').trim();
        lead.trait = String(prot?.trait || autoProfile.trait || '').trim();
        lead.abilities = { ...autoProfile.abilities };
        lead.specialties = structuredClone(autoProfile.specialties);
        lead.skills = [...autoProfile.skills];
        lead.traits = [...autoProfile.traits];
        lead.profileSummary = autoProfile.profileSummary;
        lead.autoProfiled = true;
        attachFixedSpriteDescription(lead);

        const bonus = prot ? (OCCUPATION_BONUSES[lead.roleTitle] || null) : null;
        const starterResources = bonus?.resources || (prot ? autoProfile.starterResources : null);
        if (bonus) {
            for (const [k, v] of Object.entries(bonus.abilities || {})) {
                lead.abilities[k] = Math.max(lead.abilities[k] || 10, v);
            }
        }
        if (starterResources && state.camp) {
            for (const [resId, amt] of Object.entries(starterResources)) {
                const targetResId = Object.prototype.hasOwnProperty.call(state.camp.resources || {}, resId)
                    ? resId
                    : (resId === 'medicine' && Object.prototype.hasOwnProperty.call(state.camp.resources || {}, 'meds') ? 'meds' : '');
                if (targetResId) {
                    applyResourceChange(state.camp, config, targetResId, amt);
                }
            }
        }
        state.protagonist = {
            ...structuredClone(autoProfile),
            id: 'lead',
            name: lead.name,
            gender: lead.gender,
            recipe: structuredClone(lead.recipe),
            occupation: lead.roleTitle,
            roleTitle: lead.roleTitle,
            abilities: { ...lead.abilities },
            specialties: structuredClone(lead.specialties),
            skills: [...lead.skills],
            traits: [...lead.traits],
            trait: lead.trait,
            bio: lead.bio,
            appearance: lead.appearance,
            profileSummary: lead.profileSummary,
            autoProfiled: true,
        };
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
        if (!comp?.id || comp.id === 'lead' || isPromptExampleGhostSurvivor(comp)) continue;
        const rec = ensureSurvivorRecord(state, comp.id, {
            name: comp.name || comp.id,
            status: 'member',
            roleTitle: comp.roleTitle || '营地同伴',
            abilities: { ...NEUTRAL_STARTER_ABILITIES },
            ...starterSprite(comp, comp.id),
            favor: 10,
            trust: 10,
        });
        if (rec) {
            rec.status = 'member';
            rec.campAdmission = 0;
            rec.appearance = String(comp.appearance || '');
            rec.bio = String(comp.bio || '');
            attachFixedSpriteDescription(rec);
            assignPersonalQuest(rec, op?.seed || 'default');
        }
    }

    if (prot) {
        const visitors = Array.isArray(config?.starterVisitors) && config.starterVisitors.length
            ? config.starterVisitors
            : DEFAULT_STARTER_VISITORS;
        for (const vis of visitors) {
            if (!vis?.id || state.survivors?.byId?.[vis.id] || isPromptExampleGhostSurvivor(vis)) continue;
            const rec = ensureSurvivorRecord(state, vis.id, {
                name: vis.name || vis.id,
                status: 'wild',
                roleTitle: vis.roleTitle || '暂居往来幸存者',
                abilities: { str: 9, dex: 11, con: 10, int: 13, wis: 13, cha: 12 },
                ...starterSprite(vis, vis.id),
                favor: 12,
                trust: 8,
            });
            if (rec) {
                rec.status = 'wild';
                rec.appearance = String(vis.appearance || '');
                rec.bio = String(vis.bio || '');
                attachFixedSpriteDescription(rec);
            }
        }
    }
}

function cleanChoiceTagField(raw, maxLen = 160) {
    return stripCotBlocks(raw == null ? '' : raw)
        .replace(/\[(?:igs|surv)[^\]]*\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function parseChoiceTypeToken(rawToken) {
    const norm = String(rawToken || '')
        .trim()
        .toLowerCase()
        .replace(/^type\s*[:=]\s*/, '');
    if (norm === 'advance' || norm === '推进' || norm === 'continue' || norm === 'next') return 'advance';
    if (norm === 'combat' || norm === '迎战') return 'combat';
    if (norm === 'settle' || norm === '结算' || norm === 'resolve' || norm === 'end') return 'settle';
    return null;
}

export function parseEventChoiceSegment(rawSegment, index = 0) {
    const seg = String(rawSegment ?? '').trim();
    if (!seg) return null;
    const segParts = seg.split(/::|：：/).map((s) => s.trim());
    const detectedType = segParts.length >= 2 ? parseChoiceTypeToken(segParts[0]) : null;
    const explicitType = detectedType !== null;
    const type = detectedType || 'settle';
    const fields = explicitType ? segParts.slice(1) : segParts;

    const label = cleanChoiceTagField(fields[0] || '', 48);
    if (!label) return null;
    const desc = cleanChoiceTagField(fields[1] || '', 160);
    if (type === 'combat') {
        // combat::选项名::说明::遭遇名::敌人*数量::阶级；与旧开战标签共用敌阵校验。
        const parsed = parseStartFields([fields[2], fields[3], '', fields[4]]);
        return parsed.ok
            ? { id: `choice_${index + 1}`, type, explicitType, label, desc, encounter: parsed.value }
            : null;
    }
    const actionText = type === 'advance' ? cleanChoiceTagField(fields[2] || '', 220) : '';
    const presetOutcome = type === 'settle' ? cleanChoiceTagField(fields[2] || '', 280) : '';
    const presetEffectsSpec = type === 'settle' ? cleanChoiceTagField(fields[3] || '', 120) : '';

    return {
        id: `choice_${index + 1}`,
        type,
        explicitType,
        label,
        desc,
        actionText,
        presetOutcome,
        presetEffectsSpec,
        intelAdvantage: /情报|优势|反制|先手|识破/.test(`${label} ${desc}`),
    };
}

export function parseEventChoicesParts(parts = []) {
    const list = (Array.isArray(parts) ? parts : [])
        .map((s) => String(s ?? '').trim())
        .filter(Boolean);
    let title = '';
    let badgeLabel = '';
    const choices = [];
    if (!list.length) return { title, badgeLabel, choices };

    const looksLikeChoice = (s) => /::|：：/.test(s);
    let idx = 0;
    if (!looksLikeChoice(list[0])) {
        title = cleanChoiceTagField(list[0], 32);
        idx = 1;
        if (list[1] && !looksLikeChoice(list[1])) {
            badgeLabel = cleanChoiceTagField(list[1], 10);
            idx = 2;
        } else {
            badgeLabel = title.slice(0, 8);
        }
    }

    for (let i = idx; i < list.length && choices.length < 6; i += 1) {
        const parsed = parseEventChoiceSegment(list[i], choices.length);
        if (parsed) choices.push(parsed);
    }

    if (!badgeLabel && title) badgeLabel = title.slice(0, 8);
    return { title, badgeLabel, choices };
}

// 只取迎战前最后一幕，显式在场名单优先；没有名单时只认本幕发言人，不猜测旁白里提到的人。
function eventSceneNames(body) {
    const { directives } = extractSceneDirectives(canonicalizeIgsDirectives(body));
    const scene = directives.findLastIndex(d => d.type === 'scene');
    const present = directives[scene]?.present;
    if (present?.length) return present;
    return [...new Set(directives.slice(scene + 1).filter(d => d.type === 'char').map(d => d.character))];
}

export function parseEventChoicesTag(bodyOrTag) {
    if (bodyOrTag && typeof bodyOrTag === 'object') {
        if (bodyOrTag.kind !== 'event-choices') return null;
        return bodyOrTag.parsed ? structuredClone(bodyOrTag.parsed) : parseEventChoicesParts(bodyOrTag.parts);
    }
    const tags = parseBodySurvivalTags(bodyOrTag).filter((t) => t.kind === 'event-choices');
    if (!tags.length) return null;
    const last = tags[tags.length - 1];
    return last.parsed ? structuredClone(last.parsed) : parseEventChoicesParts(last.parts);
}

export function extractVisibleStoryExcerpt(body, maxLen = 260) {
    let text = stripCotBlocks(body)
        .replace(/<(?:sumUp|pose|choices)\b[^>]*>[\s\S]*?<\/(?:sumUp|pose|choices)\s*>/gi, '');
    const contentMatch = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/i.exec(text);
    if (contentMatch) {
        text = contentMatch[1];
    }
    return text
        .replace(/<\/?(?:content|think(?:ing)?(?:[_-][\w-]+)?|hidden|sumUp|pose|choices)\b[^>]*>/gi, '')
        .replace(/\[(?:igs|surv)[^\]]*\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function survivalBodyText(body) {
    // 先剥离已知思维链/隐藏块（含 <think_nya> 等自定义思考标签）；若正文包在 <content> 内则只扫描正文段，
    // 防止 AI 在思考块里写 [surv:event-choices] 等占位示例污染标签解析。
    let text = stripCotBlocks(body);
    const contentMatch = /<content\b[^>]*>([\s\S]*?)(?:<\/content\s*>|$)/i.exec(text);
    if (contentMatch) {
        text = contentMatch[1];
    }
    // 选项和结果栏不是现场所得。清掉栏内误写的嵌套标签，避免其截断选择列表或被物品解析器拾取。
    return text.replace(/[\[【]surv:event-(?:choices|resolve)[|｜](?:[^\[【\]】]|[\[【][^\[【\]】]*[\]】])*[\]】]/gi,
        field => field[0] + field.slice(1).replace(/[\[【](?:surv:[\w-]+|igs-fx:item)[|｜][^\]】]*[\]】]/gi, ''));
}

// 正文物品协议允许现场命名，目录键是分类/装备槽，不是模型写的物品名称。
const storyItemCatalog = Object.values(COMBAT_GAIN_CATEGORIES).map(item => item.slot || item.kind);

function eventBodyContext(state, entry, tags, ops) {
    if (!tags.length) return null;
    const ending = tags.find(tag => tag.kind === 'event-resolve');
    const choices = tags.find(tag => tag.kind === 'event-choices');
    const trigger = ops.find(op => op.op === 'event-trigger' || op.eventCheck);
    if (!ending && !choices && !trigger && !tags.some(tag => tag.kind === 'event-check')) return null;
    const spire = activeSpire(state);
    const events = state.events?.byId || {};
    const ref = ending?.parts[0] || trigger?.eventCheck?.eventId || trigger?.eventId || choices?.parsed.title;
    const event = ref && (events[ref] || Object.values(events).find(ev => ev.title === ref || ev.badgeLabel === ref));
    const participants = new Set(['lead', ...(spire?.squad || [])]);
    if (event?.npcId) participants.add(event.npcId);
    if (tags.some(tag => tag.kind === 'favor' || tag.kind === 'injury')) {
        const present = eventSceneNames(survivalBodyText(entry.body));
        for (const member of Object.values(state.survivors.byId)) {
            if (present.includes(member.name)) participants.add(member.id);
        }
    }
    return { source: 'story', profile: spire ? 'spire' : 'camp', participants: [...participants], itemCatalog: storyItemCatalog };
}

// 仅转换正文已发生的标签；不读选项里的预写结果。保留原始标签供回放展示。
function readSettlementTag(tag, state, config) {
    const [ref, value, third] = tag.parts;
    let effects;
    if (tag.kind === 'res') {
        const resource = config.resources.find(def => def.id === ref || def.name === ref);
        if (!resource) return null;
        effects = { resources: { [resource.id]: Number(value) } };
        tag = { ...tag, parts: [resource.id, ...tag.parts.slice(1)] };
    } else if (tag.kind === 'morale') {
        // 词语形式沿用营地引擎的词典；用中性值换算，不改真实营地。
        const morale = Number.isFinite(Number(ref)) ? Number(ref)
            : applyBodyMoraleTags({ morale: 50 }, config, [tag]).applied[0]?.delta;
        effects = { morale };
        tag = { ...tag, parts: [String(morale), ...tag.parts.slice(1)] };
    } else if (tag.kind === 'favor' || tag.kind === 'injury') {
        const id = tag.kind === 'injury' && ['主角', '我'].includes(ref) ? 'lead' : ref;
        const member = Object.values(state.survivors.byId).find(s => s.id === id || s.name === ref);
        if (!member) return null;
        if (tag.kind === 'injury') {
            effects = { injury: { target: member.id, level: value } };
            tag = { ...tag, parts: [member.id, value, third] };
        } else {
            const index = ['好感', '信任'].includes(value) ? 2 : 1;
            const delta = parseFavorDelta(tag.parts[index]);
            effects = { favorTarget: member.id, favorDelta: delta };
            tag = { ...tag, parts: [member.id, String(delta), tag.parts[index + 1]] };
        }
    } else return { tag };
    return { tag, effects };
}

function settlementTag(tag, state, config, context) {
    const parsed = readSettlementTag(tag, state, config);
    if (!parsed) return null;
    if (!parsed.effects) return parsed.tag;
    if (!context && parsed.effects.injury) context = { participants: [parsed.effects.injury.target] };
    return validateEventSettlements([{ effects: parsed.effects }], context) ? parsed.tag : null;
}

// 同段同值以正文为准。只消去结局编码里的重叠项，不动选择结果，也不跨楼去重。
export function separateEndingSettlement(code, body, state, config) {
    const { effects, cost } = code;
    for (const tag of parseBodySurvivalTags(body)) {
        const actual = readSettlementTag(tag, state, config)?.effects;
        if (!actual) continue;
        if (actual.resources) {
            const [[key, n]] = Object.entries(actual.resources);
            if (effects.resources?.[key] === n) delete effects.resources[key];
            if (cost[key] === -n) delete cost[key];
        } else if (actual.morale !== undefined && effects.morale === actual.morale) delete effects.morale;
        else if (actual.favorTarget && effects.favorTarget === actual.favorTarget && effects.favorDelta === actual.favorDelta) {
            delete effects.favorTarget;
            delete effects.favorDelta;
        } else if (actual.injury && effects.injury?.target === actual.injury.target && effects.injury.level === actual.injury.level) {
            delete effects.injury;
        }
    }
    return code;
}

function applyInjuryTag(state, [id, level, reason]) {
    const member = state.survivors.byId[id];
    if (!member || member.status !== 'member') return;
    member.injury = Math.max(Number(member.injury) || 0, level === '重伤' ? 68 : 22);
    applySurvivorWounds(state, member.id, [{ label: level, severity: level === '重伤' ? 'heavy' : 'light', reason }]);
}

// 新生成的段落才消费提议。历史解析器不识别此标签，旧楼层的 bodyTags 也不变。
export function takeEventRecruits(body, checkOp, state) {
    const meets = [];
    const check = checkOp?.eventCheck;
    const event = state?.events?.byId?.[check?.eventId];
    const pattern = /[\[【]surv:event-recruit(?:[|｜]([^\]】]*))?[\]】]/gi;
    if (check?.passed === true) {
        for (const match of survivalBodyText(body).matchAll(pattern)) {
            const fields = (match[1] || '').split(/[|｜]/);
            if (fields.some(s => /[\r\n]/.test(s))) continue;
            const parsed = parseEventRecruitParts(fields.map(s => s.trim()));
            if (!parsed || parsed.name === state?.survivors?.byId?.lead?.name || meets.some(op => op.name === parsed.name)) continue;
            const { name, gender, description, factionId } = parsed;
            // 只认本事件确切关联的探子或伏击，不把全局压境误算到无关访客身上。
            const faction = event?.factionId || event?.settlementId || factionId;
            const settlement = state?.diplomacy?.settlements?.[faction];
            const hostileSource = event?.code === 'raider_scout_extort' ? event.code
                : event?.continuationType === '报复' && faction === 'raider_ambush' ? faction
                : event?.threatId && state?.threat?.active?.id === event.threatId && state.threat.active.archetype === 'raider_ambush'
                    ? 'raider_ambush' : settlement?.hostile || settlement?.tier === 'hostile' ? faction : null;
            const survivorId = eventVisitorId(checkOp.chronicleId, meets.length + 1);
            meets.push({ v: 1, op: 'survivor-meet', survivorId, name, gender, description,
                eventCheck: checkOp.chronicleId, ...(hostileSource ? { hostileSource } : {}) });
            if (meets.length === 2) break;
        }
    }
    return { body: body.replace(pattern, ''), meets };
}

// 新正文提交前才查询营地。没有旧招募指令的普通回合无需读取存档。
const COMPANION_REQUEST = /[\[【]surv:(?:recruit|companion)[|｜]/i;
export async function prepareCompanionsForCommit(body, readView) {
    if (!COMPANION_REQUEST.test(body)) return body;
    const view = await readView();
    if (!view?.ok || view.pendingReadError || !view.preview?.camp) {
        throw new Error('营地记录读取失败');
    }
    return prepareGeneratedCompanions(body, view.preview, view.config);
}

// 三种指令由 applyBodyCompanionTags 按相同位置读取姓名、身份、外貌、性别和简介。
export function prepareGeneratedCompanions(body, state, config) {
    if (!state?.camp?.established) return body;
    let members = Number(state.camp.memberCount) || 1;
    return body.replace(/([\[【]surv:)(recruit|companion)([|｜][^\]】]*[\]】])/gi, (raw, prefix, kind, args) => {
        // 同段多名申请者逐一预留名额，超额者留在外围。
        if (!recruitCampGate(state.camp, config, members).ok) return `${prefix}meet${args}`;
        members++;
        return raw;
    });
}

export function parseBodySurvivalTags(body) {
    const text = survivalBodyText(body);
    const tags = [];
    let match;
    SURV_TAG_RE.lastIndex = 0;
    let index = 0;
    while ((match = SURV_TAG_RE.exec(text))) {
        const kind = match[1].toLowerCase();
        const parts = match[2].split(/[|｜]/).map((s) => s.trim());
        const tag = {
            index: index++,
            kind,
            raw: match[0],
            parts,
        };
        if (kind === 'event-check') {
            tag.parsed = parseEventCheckParts(parts);
            if (!tag.parsed) continue;
        } else if (kind === 'event-choices') {
            tag.parsed = parseEventChoicesParts(parts);
            let present;
            for (const choice of tag.parsed.choices) {
                if (choice.type !== 'combat') continue;
                // 选择标签不扩栏。先保留在场顺序，装填排除不合格者后再截取陪同。
                present ??= eventSceneNames(text.slice(0, match.index));
                const enemies = choice.encounter.enemies;
                choice.encounter.allies = present.filter(name => !enemies.some(e => e.name === name));
            }
        }
        tags.push(tag);
    }
    return tags;
}

// 轻量私聊与正文使用同一个标签解释器；只转换为合法草稿，不在解析阶段修改状态。
export function dialogueTagToOp(tag, survivorId, survivorName) {
    const [first, second, reason] = tag.parts;
    if (tag.parts.length !== 3 || !reason || revealsPrivateRole(reason)) return null;
    if (tag.kind === 'intrigue-clue') {
        if (![survivorId, survivorName].includes(second) || !validChatClue(first, reason)) return null;
        return { v: 1, op: 'camp-intrigue-action', action: 'chat-clue', targetId: survivorId, severity: first, summary: reason };
    }
    if (tag.kind === 'trust' && [survivorId, survivorName].includes(first)
        && ['微涨', '上升', '大涨', '微降', '下降', '骤降'].includes(second)) {
        return { v: 1, op: 'survivor-action', action: 'chat-favor', survivorId, trustDelta: parseFavorDelta(second) };
    }
    return null;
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

// ---------------------------------------------------------------------------
// Phase 1A / 2A：本地严格校验新 Op（零修改 ops-schema.js 也能从 <surv-turn> 血统无缝接纳）
// ---------------------------------------------------------------------------
const V2_EXTENDED_OPS = new Set([
    'lot-clear',
    'upgrade-branch',
    'mod-install',
    'mod-remove',
    'bill-set',
    'power-toggle',
    'clock-speed',
]);

function isPlainObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isStrId(v, max = 96) {
    return typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
}

export function validatePhase1V2Op(raw) {
    if (!isPlainObj(raw) || !Number.isInteger(raw.v) || raw.v < 1 || raw.v > 2) {
        return { ok: false, reason: 'invalid-op-version' };
    }
    const op = typeof raw.op === 'string' ? raw.op.trim() : '';
    if (!V2_EXTENDED_OPS.has(op)) return { ok: false, reason: 'unknown-op' };

    if (op === 'lot-clear') {
        if (!isStrId(raw.lotId, 64)) return { ok: false, reason: 'invalid-field-value', field: 'lotId' };
        return { ok: true, value: structuredClone(raw) };
    }
    if (op === 'upgrade-branch') {
        if (!isStrId(raw.lotId, 64)) return { ok: false, reason: 'invalid-field-value', field: 'lotId' };
        if (raw.branch !== 'A' && raw.branch !== 'B') return { ok: false, reason: 'invalid-field-value', field: 'branch' };
        return { ok: true, value: structuredClone(raw) };
    }
    if (op === 'mod-install' || op === 'mod-remove') {
        if (!isStrId(raw.lotId, 64)) return { ok: false, reason: 'invalid-field-value', field: 'lotId' };
        if (!isStrId(raw.modId, 64)) return { ok: false, reason: 'invalid-field-value', field: 'modId' };
        return { ok: true, value: structuredClone(raw) };
    }
    if (op === 'bill-set') {
        if (raw.remove !== true && !isStrId(raw.recipeId, 64)) return { ok: false, reason: 'invalid-field-value', field: 'recipeId' };
        if (raw.mode !== undefined && !['keep_stock', 'make_count', 'continuous'].includes(raw.mode)) {
            return { ok: false, reason: 'invalid-field-value', field: 'mode' };
        }
        return { ok: true, value: structuredClone(raw) };
    }
    if (op === 'power-toggle') {
        if (!isStrId(raw.lotId, 64)) return { ok: false, reason: 'invalid-field-value', field: 'lotId' };
        if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return { ok: false, reason: 'invalid-field-value', field: 'enabled' };
        return { ok: true, value: structuredClone(raw) };
    }
    if (op === 'clock-speed') {
        if (raw.speed !== undefined && ![0, 1, 2].includes(Number(raw.speed))) {
            return { ok: false, reason: 'invalid-field-value', field: 'speed' };
        }
        if (raw.advanceToMilestone !== undefined && typeof raw.advanceToMilestone !== 'boolean') {
            return { ok: false, reason: 'invalid-field-value', field: 'advanceToMilestone' };
        }
        return { ok: true, value: structuredClone(raw) };
    }
    return { ok: false, reason: 'unknown-op' };
}

function createInitialCustomRegistryState() {
    const base = createCompilerCustomRegistryState();
    return {
        ...base,
        buildings: {},
        mods: {},
        recipes: {},
        cards: {},
        ops: [],
    };
}

function sumBlueprintAtomAmount(atoms, atomId) {
    let total = 0;
    for (const a of Array.isArray(atoms) ? atoms : []) {
        if (a && a.id === atomId && Number.isFinite(Number(a.amount))) {
            total += Number(a.amount);
        }
    }
    return total;
}

function buildEnrichedCustomBuildingDef(bp) {
    const base = blueprintToBuildingDef(bp);
    if (!base) return null;
    const atoms = Array.isArray(bp.atoms) ? bp.atoms : [];
    const baseNoise = Math.max(0, sumBlueprintAtomAmount(atoms, 'noise_delta'));
    const basePollution = Math.max(0, sumBlueprintAtomAmount(atoms, 'pollution_delta'));
    const heatOutput = Math.max(0, sumBlueprintAtomAmount(atoms, 'heat_aura'));
    const insulation = Math.max(0, sumBlueprintAtomAmount(atoms, 'insulation'));
    const powerDrawKw = Number(bp.powerDrawKw) || Math.max(0, sumBlueprintAtomAmount(atoms, 'power_draw'));
    const powerGenKw = Number(bp.powerGenKw) || Math.max(0, sumBlueprintAtomAmount(atoms, 'power_gen'));
    return {
        ...base,
        // 纪元 1 自创建筑允许建在 R1 或 R2 任意可用地块，避免不必要的环位受限
        ring: bp.requiredEra >= 2 ? 2 : null,
        maxModSlots: Math.max(1, Number(bp.buildingSpec?.modSlots) || 2),
        powerDrawKw,
        powerGenKw,
        noise: baseNoise,
        pollution: basePollution,
        heatOutput,
        insulation,
        atoms: atoms.map((a) => ({ ...a })),
        levels: (base.levels || []).map((lv) => ({
            ...lv,
            powerDrawKw,
            powerGenKw,
            noise: baseNoise,
            pollution: basePollution,
            heatOutput,
            insulation,
        })),
    };
}

function buildCustomModDefFromBlueprint(bp) {
    const atoms = Array.isArray(bp?.atoms) ? bp.atoms : [];
    const effects = {};
    let noiseFlat = 0;
    let morale = 0;
    let defense = 0;
    let powerDrawKw = 0;
    let powerGenKw = 0;
    let heatOutput = 0;
    let insulation = 0;
    let storageCapBonus = 0;
    let prodMult = 0;
    let effMult = 0;
    let heal = 0;
    let pollutionDelta = 0;

    for (const a of atoms) {
        if (!a || !a.id) continue;
        const amt = Number(a.amount) || 0;
        if (a.id === 'noise_delta') noiseFlat += amt;
        else if (a.id === 'morale_daily') morale += amt;
        else if (a.id === 'camp_defense') defense += amt;
        else if (a.id === 'power_draw') powerDrawKw += amt;
        else if (a.id === 'power_gen') powerGenKw += amt;
        else if (a.id === 'heat_aura') heatOutput += amt;
        else if (a.id === 'insulation') insulation += amt;
        else if (a.id === 'storage_cap') storageCapBonus += amt;
        else if (a.id === 'craft_speed_bonus') effMult += amt / 100;
        else if (a.id === 'trauma_heal') heal += amt * 5;
        else if (a.id === 'pollution_delta') pollutionDelta += amt;
    }

    if (noiseFlat !== 0) effects.noiseFlat = noiseFlat;
    if (morale !== 0) effects.morale = morale;
    if (defense !== 0) effects.defense = defense;
    if (powerDrawKw !== 0) effects.powerDrawKw = powerDrawKw;
    if (powerGenKw !== 0) effects.powerGenKw = powerGenKw;
    if (heatOutput !== 0) effects.heatOutput = heatOutput;
    if (insulation !== 0) effects.insulation = insulation;
    if (storageCapBonus !== 0) effects.storageCapBonus = storageCapBonus;
    if (prodMult !== 0) effects.prodMult = prodMult;
    if (effMult !== 0) effects.effMult = Math.round(effMult * 100) / 100;
    if (heal !== 0) effects.heal = heal;
    if (pollutionDelta < 0) effects.pollutionMult = Math.max(0.25, Math.round((1 + pollutionDelta * 0.08) * 100) / 100);

    const rawTargets = Array.isArray(bp.modSpec?.targetCategories) ? bp.modSpec.targetCategories : ['any'];
    const allowedCategories = rawTargets.some((t) => t === 'any' || t === 'all') ? ['all'] : rawTargets;

    return {
        id: bp.id,
        name: bp.name,
        category: 'custom',
        isCustom: true,
        customBlueprintId: bp.id,
        cost: { ...(bp.buildCost || { scrap: 3 }) },
        allowedCategories,
        description: bp.description || (Array.isArray(bp.atomDescriptions) ? bp.atomDescriptions.join('；') : '自创改装插件'),
        atoms: atoms.map((a) => ({ ...a })),
        effects,
    };
}

function buildCustomRecipeDefFromBlueprint(bp) {
    const spec = bp?.recipeSpec || {};
    const inputs = spec.inputs && typeof spec.inputs === 'object' ? { ...spec.inputs } : { scrap: 2 };
    const outputs = spec.outputs && typeof spec.outputs === 'object' ? { ...spec.outputs } : { ration: 2 };
    const primaryOutput = Object.keys(outputs)[0] || 'ration';
    const station = String(spec.stationCategory || 'workshop').trim() || 'workshop';
    return {
        id: bp.id,
        name: bp.name,
        isCustom: true,
        customBlueprintId: bp.id,
        inputs,
        outputs,
        primaryOutput,
        destination: 'resources',
        minLevel: 1,
        era: bp.requiredEra || 1,
        buildings: Array.from(new Set([station, 'workshop'])),
        requiresPower: (Number(bp.powerDrawKw) || 0) > 0,
    };
}

function ensureCustomRegistryShape(state) {
    if (!state.customRegistry || typeof state.customRegistry !== 'object') {
        state.customRegistry = createInitialCustomRegistryState();
    }
    const reg = state.customRegistry;
    if (!reg.byId || typeof reg.byId !== 'object') reg.byId = {};
    if (!Array.isArray(reg.order)) reg.order = Object.keys(reg.byId);
    if (!Array.isArray(reg.removedIds)) reg.removedIds = [];
    if (!reg.buildings || typeof reg.buildings !== 'object') reg.buildings = {};
    if (!reg.mods || typeof reg.mods !== 'object') reg.mods = {};
    if (!reg.recipes || typeof reg.recipes !== 'object') reg.recipes = {};
    if (!reg.cards || typeof reg.cards !== 'object') reg.cards = {};
    if (!Array.isArray(reg.ops)) reg.ops = [];
    return reg;
}

function syncCustomRegistryBucketsFromById(state) {
    const reg = ensureCustomRegistryShape(state);
    for (const id of Object.keys(reg.byId)) {
        const bp = reg.byId[id];
        if (!bp || typeof bp !== 'object') continue;
        if (!Array.isArray(bp.atoms)) continue;
        const kind = String(bp.kind || 'custom_building');
        if (kind === 'custom_building') {
            const bDef = buildEnrichedCustomBuildingDef(bp);
            if (bDef) reg.buildings[bp.id] = bDef;
        } else if (kind === 'custom_mod') {
            reg.mods[bp.id] = buildCustomModDefFromBlueprint(bp);
        } else if (kind === 'custom_recipe') {
            reg.recipes[bp.id] = buildCustomRecipeDefFromBlueprint(bp);
        } else if (kind === 'custom_tactical_card') {
            reg.cards[bp.id] = bp;
        }
    }
    return reg;
}

function applyCustomBlueprintRegisterDefault(state, op, ctx = {}) {
    const reg = ensureCustomRegistryShape(state);
    const result = applyCustomBlueprintRegisterOp(state, op);
    if (!result.ok) return result;
    syncCustomRegistryBucketsFromById(state);
    reg.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return result;
}

function applyCustomBlueprintRemoveDefault(state, op, ctx = {}) {
    const reg = ensureCustomRegistryShape(state);
    const result = applyCustomBlueprintRemoveOp(state, op);
    if (!result.ok) return result;
    for (const bucket of ['buildings', 'mods', 'recipes', 'cards']) delete reg[bucket][result.removedId];
    reg.ops.push({ ...op, turnId: ctx.turnId, ordinal: ctx.ordinal });
    return result;
}

const DEFAULT_CUSTOM_REGISTRY_HANDLERS = Object.freeze({
    register: applyCustomBlueprintRegisterDefault,
    remove: applyCustomBlueprintRemoveDefault,
});

// ---------------------------------------------------------------------------
// Phase 1A：每 10 天确定性 Turn Journal 快照缓存（防止 100 天重放卡顿）
// ---------------------------------------------------------------------------
function hashString32(str) {
    let h = 2166136261 >>> 0;
    const text = String(str ?? '');
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

export const LED_EXPEDITION_BRIEF_MARKER = '【外部探险独立上下文】';

export function isLedExpeditionStoryEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;
    const brief = String(entry.brief || '');
    if (brief.includes(LED_EXPEDITION_BRIEF_MARKER)) return true;
    // 兼容 P4 之前旧档（playerText/input 仍含 [主角带队探险 前缀）
    const rawInput = String(entry.playerText || entry.input || '');
    return /\[主角带队探险/.test(rawInput);
}

function hashReplayEntry(entry, prevHash = 'root') {
    const opsStr = JSON.stringify(entry?.validOps || []);
    const rejStr = JSON.stringify((entry?.rejectedOps || []).map((r) => [r.index, r.reason, r.raw]));
    const ledFlag = isLedExpeditionStoryEntry(entry) ? 1 : 0;
    return hashString32(`${prevHash}|${entry?.turnId || ''}|${entry?.ordinal || 0}|${entry?.batchId || ''}|${ledFlag}|${opsStr}|${rejStr}|${entry?.body || ''}`);
}

export function createReplayCheckpointCache(maxEntries = 32) {
    const store = new Map();
    let hits = 0;
    let saves = 0;
    return {
        get(key) {
            const val = store.get(key);
            if (!val) return null;
            hits += 1;
            return val;
        },
        set(key, value) {
            if (store.has(key)) store.delete(key);
            store.set(key, value);
            saves += 1;
            while (store.size > maxEntries) {
                const oldestKey = store.keys().next().value;
                store.delete(oldestKey);
            }
        },
        clear() {
            store.clear();
            hits = 0;
            saves = 0;
        },
        stats() {
            return { size: store.size, hits, saves, keys: Array.from(store.keys()) };
        },
    };
}

function refreshCampTopologyAndDerived(state, config, campCtx) {
    // 只用于展示层以 camp 单参读取效率；重放与日结始终从出征记录即时裁定。
    state.camp.protagonistAway = isProtagonistAway(state);
    syncZonesWithCampState(state);
    const zoneSpecialization = evaluateZoneSpecialization(state.camp, state.zones, config, state.customRegistry);
    const adjacency = evaluateLotAdjacency(state.camp, config, state.customRegistry);
    recomputeCampDerived(state.camp, config, {
        ...campCtx,
        customRegistry: state.customRegistry,
        zoneSpecialization,
        adjacency,
    });
}

function settleReturningSquads(state, config, getAbilityScore) {
    for (const { expId } of settleDueDelegatedExpeditions(state, config, { getAbilityScore })) {
        finishExpeditionRadio(state, config, state.expeditions.byId[expId]);
    }
}

function markAwayAlert(state, slots = 0) {
    const threat = state.threat?.active;
    if (threat?.status !== 'approaching' || threat.awayAlertSlot != null
        || threat.countdownSlots - slots > 2) return;
    const trip = protagonistTrip(state);
    if (!trip) return;
    // 时钟已推进，威胁尚未扣时；一次跨多段也保留首次达到阈值的时刻。
    const elapsed = Math.max(0, Math.ceil(threat.countdownSlots - 2));
    threat.awayAlertSlot = state.clock.totalSlots - slots + elapsed;
    // 回营后再次出发不再就同一威胁来电。
    threat.awayAlertExpId = trip.expId;
}

function resolveArrival(state, config, op, sessionId) {
    const result = resolveThreatArrivalOp(state, config, op, { sessionId });
    if (result.ok && getCampUnlockStatus(state).unlocked) ensureActiveThreat(state, { sessionId });
    return result;
}

function advanceThreatClock(state, config, slots, sessionId) {
    ensureActiveThreat(state, { sessionId });
    markAwayAlert(state, slots);
    const { threat } = tickThreatCountdown(state, slots);
    if (slots <= 0) return;
    // 读取当前状态而非本次是否跨零：旧档已抵近的威胁也在下一次推进时处理。
    if (threat?.status === 'arrived' && isProtagonistAway(state)) {
        return resolveArrival(state, config, { threatId: threat.id, mode: 'check' }, sessionId);
    }
    if (threat?.status !== 'approaching') return;
    const watch = evaluateSilentThreatPerception(state, { mode: 'watch', sessionId });
    if (watch.detected) applyThreatClueOp(state, watch.clueOp);
}

// 只投影已结算战报，不再发放物资。程序记录的主提示词只读取 title 和 overview。
function appendCombatChronicle(state, config, op, expedition, packed) {
    const result = { victory: '胜利', defeat: '战败', flee: '撤离', draw: '平局' }[op.outcome];
    if (!result) return;
    const node = expedition?.nodes.find(n => n.combatId === op.combatId);
    const enemy = packed?.enemyName || node?.enemyName;
    const location = expedition?.destName || '';
    const fighters = new Set(op.partyVitals?.map(v => v.survivorId) || expedition?.squad);
    const injuries = [];
    const wounds = Array.isArray(op.wounds) ? op.wounds : Object.entries(op.wounds || {}).map(([survivorId, info]) =>
        ({ survivorId, labels: Array.isArray(info) ? info : info?.labels, label: info?.label, dead: info?.dead }));
    for (const wound of wounds) {
        const id = wound?.survivorId;
        if (!id) continue;
        fighters.add(id);
        const member = state.survivors.byId[id];
        const label = wound.labels?.[0]?.label || wound.labels?.[0] || wound.label || wound.kind || '战伤';
        injuries.push(`${member?.name || id}${member?.status === 'dead' || wound.dead ? '阵亡' : label}`);
    }
    const defs = getResourceDefsMap(config);
    const supplies = { ammo: '弹药', grenade: '手雷', bandage: '绷带', stim: '止痛针', meds: '药品', medicine: '药品' };
    const name = key => Object.hasOwn(supplies, key) ? supplies[key]
        : defs.get(key)?.name || UNIFIED_TACTICAL_ITEM_DEFS[normalizeTacticalItemId(key)]?.name || key;
    const loot = [];
    if (op.outcome === 'victory') {
        const totals = new Map();
        for (const rewards of [packed?.resources ?? op.spoils, node?.rewardLoot]) {
            for (const [key, amount] of Object.entries(rewards || {})) {
                const label = name(key);
                if (amount > 0) totals.set(label, (totals.get(label) || 0) + amount);
            }
        }
        for (const [label, amount] of totals) loot.push(`${label}+${amount}`);
        if (packed?.item?.name) loot.push(packed.item.name);
    }
    const used = (op.used || []).filter(i => i?.amount > 0 && (i.resource || i.itemId))
        .map(i => `${name(i.resource || i.itemId)}×${i.amount}`);
    appendChronicleEntry(state, {
        id: `chr_combat_${op.reportId}`, source: 'combat-report', kind: 'combat', outcome: op.outcome,
        title: `${location}战斗${enemy ? `·${enemy}` : ''}`,
        overview: `${result}；伤亡：${injuries.join('、') || '无'}；战利品：${loot.join('、') || '无'}；消耗：${used.join('、') || '无'}。`,
        location, participants: [...fighters].map(id => state.survivors.byId[id]?.name || id), tags: ['战斗', result],
    });
}

function applySingleOpToState(state, op, ctx, { config, fullConfig, sessionId, getAbilityScore, onOp, customRegistryHandlers = null, nextOp }) {
    const { turnId, ordinal, batchId, opIndex } = ctx;
    if (state.gameOver?.gameOver) return { ok: false, reason: 'game-over' };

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
        state.prologue = createInitialPrologueState({ prologue: op.prologue === true });
        state.regions = createInitialRegionsState();
        if (!state.flags || typeof state.flags !== 'object') state.flags = {};
        state.protagonist = buildProtagonistProfile(op.protagonist || {});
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
        }
    }

    if (onOp) {
        const handled = onOp(state, op, ctx);
        if (handled && handled.ok === false) return handled;
        return { ok: true };
    }

    if (op.op === 'chronicle-add' && op.eventCheck) {
        // 同一事件同一段只接受第一份程序结果，重放不读当前角色属性，也不重新掷骰。
        state.eventChecks ??= {};
        if (state.eventChecks[op.chronicleId]) return { ok: true, duplicate: true };
        state.eventChecks[op.chronicleId] = op.eventCheck;
        // 程序纪要不进入营地纪要卡、可见简报或记忆召回。
        return { ok: true };
    }

    // R3：三环动态区域发现、区域探索度推进与启程行囊（幂等一次性发放）
    if (op.op === 'region-discover') {
        const res = applyRegionDiscoverOp(state, op, ctx);
        if (!res.ok) return res;
        return { ok: true };
    }
    if (op.op === 'region-progress') {
        const res = applyRegionProgressUpdate(state, {
            destId: op.destId,
            delta: op.delta ?? 0,
            exploreCountDelta: op.exploreCountDelta ?? 0,
            clueText: op.clueText || '',
        });
        if (!res.ok) return res;
        return { ok: true };
    }
    if (op.op === 'onboarding-gift') {
        if (!state.flags || typeof state.flags !== 'object') state.flags = {};
        if (state.flags.onboardingGiftClaimed === true) {
            return { ok: true, alreadyClaimed: true };
        }
        if (!state.camp) state.camp = { lots: {}, resources: {}, morale: 60, ops: [] };
        if (!state.camp.resources || typeof state.camp.resources !== 'object') state.camp.resources = {};
        for (const [resId, rawAmt] of Object.entries(op.resources || {})) {
            const amt = Number(rawAmt);
            if (!Number.isFinite(amt) || amt <= 0) continue;
            const mappedKey = Object.prototype.hasOwnProperty.call(state.camp.resources, resId)
                ? resId
                : (resId === 'medicine' && Object.prototype.hasOwnProperty.call(state.camp.resources, 'meds') ? 'meds' : resId);
            if (fullConfig) {
                applyResourceChange(state.camp, config, mappedKey, amt);
            } else {
                state.camp.resources[mappedKey] = (Number(state.camp.resources[mappedKey]) || 0) + amt;
            }
        }
        state.flags.onboardingGiftClaimed = true;
        if (!Array.isArray(state.pendingBriefLines)) state.pendingBriefLines = [];
        state.pendingBriefLines.push('已领取新手启程行囊补给。');
        return { ok: true, claimed: true };
    }

    // 接入内置时钟与营地引擎（存在完整配置时）
    if (fullConfig) {
        const campCtx = {
            state,
            commandSeed: `${state.startConfig?.seed || sessionId}|${ordinal}|${opIndex}|${state.clock.totalSlots}`,
            day: state.clock.day,
            survivors: state.survivors,
            orders: state.orders,
            expeditions: state.expeditions,
            getAbilityScore,
            customRegistry: state.customRegistry,
        };
        if (op.op === 'event-blueprint-pick') return applyStoryBlueprintPick(state, op);
        if (op.op === 'custom-blueprint-register') {
            const res = typeof customRegistryHandlers?.register === 'function'
                ? customRegistryHandlers.register(state, op, ctx)
                : applyCustomBlueprintRegisterDefault(state, op, ctx);
            if (res && res.ok !== false) refreshCampTopologyAndDerived(state, config, campCtx);
            return res || { ok: true };
        }
        if (op.op === 'custom-blueprint-remove') {
            const res = typeof customRegistryHandlers?.remove === 'function'
                ? customRegistryHandlers.remove(state, op, ctx)
                : applyCustomBlueprintRemoveDefault(state, op, ctx);
            if (res && res.ok !== false) refreshCampTopologyAndDerived(state, config, campCtx);
            return res || { ok: true };
        }
        // Phase 3：混合科技树、思潮、遗物逆向、载具前哨与聚落外交
        if (op.op === 'tech-start') {
            const res = applyTechStartOp(state, op);
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'zeitgeist-pick') {
            const res = applyZeitgeistPickOp(state, op);
            if (!res.ok) return res;
            if (state.camp) state.camp.zeitgeist = state.tech?.zeitgeist || null;
            return { ok: true };
        }
        if (op.op === 'relic-reverse') {
            const res = applyRelicReverseEngineerOp(state, { ...op, day: op.day ?? state.clock?.day ?? 1 });
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'vehicle-repair') {
            const res = applyVehicleRepairOp(state, op);
            if (!res.ok) return res;
            ensureRegionsState(state).unlockedRings = getUnlockedRegionRings(state);
            return { ok: true };
        }
        if (op.op === 'vehicle-mod-install') {
            const res = applyVehicleModInstallOp(state, op);
            if (!res.ok) return res;
            ensureRegionsState(state).unlockedRings = getUnlockedRegionRings(state);
            return { ok: true };
        }
        if (op.op === 'outpost-establish') {
            const res = applyOutpostEstablishOp(state, { ...op, day: op.day ?? state.clock?.day ?? 1 });
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'outpost-convoy') {
            const res = applyOutpostConvoyConfigOp(state, op);
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'settlement-trade') {
            const res = applySettlementTradeOp(state, {
                ...op,
                day: op.day ?? state.clock?.day ?? 1,
                weather: op.weather ?? state.camp?.thermal?.weatherId ?? 'normal',
            });
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'settlement-contract-accept') {
            const res = applySettlementContractAcceptOp(state, { ...op, day: op.day ?? state.clock?.day ?? 1 });
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'settlement-contract-fulfill') {
            const res = applySettlementContractFulfillOp(state, { ...op, day: op.day ?? state.clock?.day ?? 1 });
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'settlement-diplomacy') {
            const res = applySettlementDiplomacyActionOp(state, { ...op, day: op.day ?? state.clock?.day ?? 1 });
            if (!res.ok) return res;
            return { ok: true };
        }
        // Phase 4：营火议事、终局奇迹工程、无尽沙盒与兵工厂锻造
        if (op.op === 'council-vote') {
            const res = applyCouncilVoteOp(state, op);
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'megaproject-select') {
            const res = applyMegaprojectSelectOp(state, op, config);
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'megaproject-contribute') {
            const res = applyMegaprojectContributeOp(state, config, op);
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'megaproject-crisis-resolve') {
            const res = resolveMegaprojectCrisisOp(state, op);
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'endless-toggle') {
            const res = applyEndlessModeToggleOp(state, op);
            if (!res.ok) return res;
            return { ok: true };
        }
        if (op.op === 'armory-forge' || op.op === 'armory-repair' || op.op === 'armory-dismantle') {
            const apply = op.op === 'armory-forge' ? applyArmoryForgeOp
                : op.op === 'armory-repair' ? applyArmoryRepairOp : applyArmoryDismantleOp;
            const res = apply(state, config, op, ctx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            recomputeCampDerived(state.camp, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'lot-clear') {
            const res = applyLotClear(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            refreshCampTopologyAndDerived(state, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'upgrade-branch') {
            const res = applyBuildUpgradeBranch(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            refreshCampTopologyAndDerived(state, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'mod-install') {
            const res = applyFacilityModInstall(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            refreshCampTopologyAndDerived(state, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'mod-remove') {
            const res = applyFacilityModRemove(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            refreshCampTopologyAndDerived(state, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'bill-set') {
            const res = applyProductionBillSet(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'power-toggle') {
            const res = applyLotPowerToggle(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            refreshCampTopologyAndDerived(state, config, campCtx);
            return { ok: true };
        }
        if (op.op === 'clock-speed') {
            if (op.speed !== undefined) {
                const spRes = setClockSpeed(state.clock, op.speed);
                if (!spRes.ok) return spRes;
                state.clock = spRes.clock;
            }
            if (op.advanceToMilestone === true) {
                const ms = advanceToNextMilestone(state, { maxSlots: op.maxSlots || 16 });
                if (!ms.ok) return ms;
                // 按 4 段步长拆分执行标准 clock 推进，确保每跨日严格走完 7 阶段结算与自动事件
                let remain = ms.advanceSlots;
                while (remain > 0) {
                    const chunk = Math.min(4, remain);
                    const subRes = applySingleOpToState(
                        state,
                        { v: 1, op: 'clock', advance: chunk, reason: ms.note || '推进至下一关键节点' },
                        ctx,
                        { config, fullConfig, sessionId, getAbilityScore, onOp, customRegistryHandlers },
                    );
                    if (subRes && subRes.ok === false) return subRes;
                    remain -= chunk;
                }
            }
            return { ok: true };
        }
        if (op.op === 'camp-establish') {
            const res = applyCampEstablish(state, config, op);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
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
        if (op.op === 'camp-case-discover' || op.op === 'camp-case-resolve') {
            const apply = op.op === 'camp-case-discover' ? applyCaseDiscoverOp : applyCaseResolveOp;
            const res = apply(state, config, op);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            if (op.op === 'camp-case-resolve') recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'camp-deputy' || op.op === 'camp-intrigue-action' || op.op === 'expel') {
            const res = op.op === 'camp-deputy'
                ? applyCampDeputyOp(state, config, op)
                : applyCampIntrigueActionOp(state, config, op.op === 'expel'
                    ? { action: 'expel', targetId: op.survivorId } : op, ctx);
            if (!res.ok) return res;
            state.camp.ops.push({ ...op, turnId, ordinal });
            recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'assign') {
            const memberCheck = canAssignSurvivorToCamp(state, op.survivorId);
            if (!memberCheck.ok) return memberCheck;
            const res = applyCampAssign(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.survivors.ops.push({ ...op, day: state.clock.day, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'unassign') {
            const res = applyCampUnassign(state.camp, config, op, campCtx);
            if (!res.ok) return res;
            state.survivors.ops.push({ ...op, turnId, ordinal });
            return { ok: true };
        }
        if (op.op === 'companion-join') {
            if (isPromptExampleGhostSurvivor(op)) {
                return { ok: true, skipped: 'prompt-example-ghost' };
            }
            return { ok: true };
        }
        if (op.op === 'survivor-meet') {
            if (isPromptExampleGhostSurvivor(op)) {
                return { ok: true, skipped: 'prompt-example-ghost' };
            }
            return applySurvivorMeet(state, config, op, ctx);
        }
        if (op.op === 'recruit') {
            if (isPromptExampleGhostSurvivor(op)) {
                return { ok: true, skipped: 'prompt-example-ghost' };
            }
            const res = applySurvivorRecruit(state, config, op, ctx);
            if (res.ok) {
                // 登记函数会给尚无身份的新成员随机分配间谍。事件访客已有定论，
                // 先占住身份，让登记函数只做入营序号等簿记，普通访客不留隐藏身份。
                const member = res.survivor;
                const roles = member.eventCheck ? (state.camp.intrigue ??= createCampIntrigue()).hiddenRoles : null;
                if (roles) roles[member.id] = member.isMole ? 'spy' : 'visitor';
                registerCampRecruits(state, [member]);
                if (roles && !member.isMole) delete roles[member.id];
                tryCompletePendingCampEstablishment(state, config);
                recomputeCampDerived(state.camp, config, campCtx);
            }
            return res;
        }
        if (op.op === 'attack') {
            const res = applySurvivorAttack(state, config, op, ctx);
            if (res.ok) clearMemberIntrigue(state, res.survivor);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'recipe-edit') {
            return applySurvivorRecipeEdit(state, op, ctx);
        }
        if (op.op === 'survivor-action') {
            // 成员卡的包扎快捷入口也只能开医疗设施作业。
            const res = op.action === 'treat'
                ? startMemberTreatment(state, config, op.survivorId)
                : applySurvivorAction(state, config, op, { ...ctx, sessionId, getAbilityScore });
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
            if (op.edictId === 'overtime') {
                const refusal = checkAwayDisobedience(state, null, 'edict', campCtx.commandSeed);
                if (refusal.disobeyed) return { ok: false, reason: 'away-disobedience', message: refusal.reason };
            }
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
        if (op.op === 'radio-respond') {
            const res = applyRadioRespondOp(state, config, op);
            if (!res.ok) return res;
            recomputeCampDerived(state.camp, config, campCtx);
            state.camp.ops.push({ ...op, turnId, ordinal });
            return res;
        }
        if (op.op.startsWith('spire-')) {
            // 复用完整的 clock 路径（作业、跨日、留守和委派），不额外写入一条日志 op。
            const advanceSlot = () => applySingleOpToState(state, { v: 1, op: 'clock', advance: 1, reason: '外出探索' },
                ctx, { config, fullConfig, sessionId, getAbilityScore, customRegistryHandlers });
            const res = applySpireOp(state, config, op, advanceSlot);
            if (res.ok) {
                const exp = state.expeditions.byId[op.expId];
                if (exp.status !== 'active') finishExpeditionRadio(state, config, exp);
                else if (op.op === 'spire-move' && !op.optionId) tickSpireRadioCalls(state, config);
                state.expeditions.ops.push({ ...op, turnId, ordinal });
                recomputeCampDerived(state.camp, config, { ...campCtx, day: state.clock.day, survivors: state.survivors });
            }
            return res;
        }
        if (op.op === 'expedition-depart') {
            const res = applyExpeditionDepart(state, config, op, { ...ctx, sessionId });
            if (res.ok) {
                recomputeCampDerived(state.camp, config, campCtx);
                markAwayAlert(state);
            }
            return res;
        }
        if (op.op === 'expedition-choice') {
            const res = applyExpeditionChoice(state, config, op, ctx);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'expedition-return') {
            const res = applyExpeditionReturnOp(state, config, op, { getAbilityScore });
            if (res.ok) finishExpeditionRadio(state, config, state.expeditions.byId[op.expId]);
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
        if (op.op === 'event-demote') return applyEventDemoteOp(state, op);
        if (op.op === 'event-spawn' || op.op === 'radio-spawn') {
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
            const res = applyThreatPlanOp(state, op);
            if (res.ok) markAwayAlert(state);
            return res;
        }
        if (op.op === 'threat-clue') {
            return applyThreatClueOp(state, op);
        }
        if (op.op === 'threat-resolve') {
            const res = resolveArrival(state, config, op, sessionId);
            if (res.ok) recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'camp-defense-plan') return applyCampDefensePlanOp(state, op);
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
        if (op.op === 'camp-work-complete' || op.op === 'camp-work-cancel') {
            const res = applyCampWorkCompleteOp(state, op, {
                onGearRepairComplete: (st, job) => finalizeArmoryRepairJob(st.camp, job.targetId),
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
            const before = new Set(Object.keys(state.survivors.byId));
            const res = applyQuestResolveOp(state, config, op);
            if (res.ok) registerCampRecruits(state, Object.values(state.survivors.byId).filter(s => !before.has(s.id) && s.status === 'member'));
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
            const spire = activeSpire(state);
            const isSpireCombat = spire && (spire.pendingEncounter?.combatId === op.combatId
                || (spire.pendingStory && op.combatId.startsWith('story_')));
            const duplicate = state.combatLedger.reports.some(report => report.reportId === op.reportId);
            if ((op.combatId.startsWith('spire_') && !isSpireCombat)
                || (isSpireCombat && duplicate)) {
                return { ok: false, reason: 'spire-combat-mismatch' };
            }
            if (duplicate) return { ok: true, duplicate: true };
            state.combatLedger.reports.push({ ...op, turnId, ordinal, batchId });
            // 战后统一消耗战前热餐 Buff、战术包消耗品与战斗中用掉的急救药品
            consumeCampCombatPrep(state.camp, op.used);
            applyArmoryWear(state.camp, op.gearWear);
            for (const item of Array.isArray(op.used) ? op.used : []) {
                if (isSpireCombat && spire.broughtSupplies && item?.amount > 0) {
                    const raw = item.resource || item.itemId;
                    const key = UNIFIED_TACTICAL_ITEM_DEFS[normalizeTacticalItemId(raw)]?.recipeId || raw;
                    const carried = spire.broughtSupplies;
                    const id = key === 'medicine' && carried.meds ? 'meds' : key;
                    if (carried[id]) carried[id] = Math.max(0, carried[id] - item.amount);
                }
                if ((item?.resource === 'medicine' || item?.resource === 'meds') && Number(item?.amount) > 0) {
                    const medKey = resolveCampResourceId(state.camp, config, ['medicine', 'meds'], '药品');
                    if (medKey && Object.prototype.hasOwnProperty.call(state.camp?.resources || {}, medKey)) {
                        applyResourceChange(state.camp, config, medKey, -Math.floor(Number(item.amount)));
                    }
                }
            }
            // 1A 战斗胜利必得废土基础物资缴获（已建营入 camp.resources，序章未建营同管随身补给）
            if (!isSpireCombat && op.outcome === 'victory' && op.spoils && typeof op.spoils === 'object') {
                for (const [rawKey, rawAmt] of Object.entries(op.spoils)) {
                    const amt = Math.floor(Number(rawAmt) || 0);
                    if (amt <= 0) continue;
                    const resKey = rawKey === 'medicine' || rawKey === 'meds'
                        ? resolveCampResourceId(state.camp, config, ['medicine', 'meds'], '药品')
                        : rawKey;
                    if (resKey) applyResourceChange(state.camp, config, resKey, amt);
                }
            }
            // 废土基石「以战养营」：每次战斗胜利自动缴获废铁 +4、口粮 +3
            if (op.outcome === 'victory' && hasCornerstone(state, 'cs_spoils_of_war')) {
                applyResourceChange(state.camp, config, 'scrap', 4);
                applyResourceChange(state.camp, config, 'food', 3);
            }
            if (isSpireCombat) {
                // 只记负重允许装入的战利品。撤离或终层会把原行囊转交营地并换成空对象。
                const { pendingEncounter, bagLoot, bagItems } = spire;
                const before = { ...bagLoot };
                const itemIndex = bagItems.length;
                const res = applySpireCombatReport(state, config, spire, op);
                if (res.ok) {
                    const resources = {};
                    for (const key of Object.keys(op.spoils || {})) resources[key] = (bagLoot[key] || 0) - (before[key] || 0);
                    appendCombatChronicle(state, config, op, spire, { enemyName: pendingEncounter?.enemyName, resources, item: bagItems[itemIndex] });
                    finishExpeditionRadio(state, config, spire);
                }
                evaluatePersonalQuests(state);
                recomputeCampDerived(state.camp, config, campCtx);
                return res;
            }
            const raidRes = applyRaidCombatReport(state, config, op);
            if (raidRes.matchedRaid) {
                evaluatePersonalQuests(state);
                recomputeCampDerived(state.camp, config, campCtx);
                return { ok: true };
            }
            const res = applyCombatReportOp(state, config, op, ctx);
            // 普通节点战败已有受挫纪要；威胁胜败由紧随战报的 threat-resolve 写危机纪要。
            const threatResolution = !res.matchedExpedition && nextOp?.op === 'threat-resolve'
                && nextOp.mode === `combat-${op.outcome}`
                && state.threat.active && (!nextOp.threatId || nextOp.threatId === state.threat.active.id);
            if (res.ok && res.matchedExpedition?.status !== 'failed' && !threatResolution) {
                appendCombatChronicle(state, config, op, res.matchedExpedition);
            }
            evaluatePersonalQuests(state);
            recomputeCampDerived(state.camp, config, campCtx);
            return res;
        }
        if (op.op === 'clock') {
            const step = applyClockOp(state.clock, op);
            if (!step.ok) return step;
            state.clock = step.clock;
            advanceCampOrderBySlots(state, step.advanced);
            const spire = activeSpire(state);
            if (spire) advanceAwayCampRaid(state, config, spire, step.advanced, sessionId);
            ensureLotsDurability(state.camp);
            // 同步推进实时作业队列、末世农牧生长与左上角未知威胁倒计时（与现实时间流逝完全等价！）
            advanceWorkQueueBySlots(state, step.advanced, {
                onGearRepairComplete: (st, job) => finalizeArmoryRepairJob(st.camp, job.targetId),
                onBuildingUseComplete: (st, job) => completeTimedBuildingUseJob(st, config, job, { getAbilityScore, sessionId }),
            });
            advanceHomesteadBySlots(state, step.advanced);
            if (getCampUnlockStatus(state).unlocked) {
                advanceThreatClock(state, config, step.advanced, sessionId);
                // 按经过时段同步休息恢复与值守消耗（仅对非跨日时段做平滑调整；跨日由 day-settle 主结算）
                if (step.advanced > 0 && step.crossedDays.length === 0) {
                    const hasBed = (Number(state.camp?.memberCount) || 1) <= (Number(state.camp?.beds) || 0);
                    const hasSupplies = (Number(state.camp?.resources?.food) || 0) > 0 && (Number(state.camp?.resources?.water) || 0) > 0;
                    const isRestClock = /休整|小憩|休息/.test(String(op.reason || ''));
                    for (const surv of Object.values(state.survivors?.byId || {})) {
                        if (!surv || surv.status !== 'member') continue;
                        if (spire?.squad.includes(surv.id)) continue;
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
                if (settled.state.threat) state.threat = settled.state.threat;
                state.raids = settled.state.raids || state.raids;
                state.orders = settled.state.orders || state.orders;
                state.milestones = settled.state.milestones || state.milestones;
                state.chronicles = settled.state.chronicles || state.chronicles;
                if (settled.state.tech) state.tech = settled.state.tech;
                if (settled.state.strategic) state.strategic = settled.state.strategic;
                if (settled.state.diplomacy) state.diplomacy = settled.state.diplomacy;
                if (settled.state.council) state.council = settled.state.council;
                if (settled.state.megaproject) state.megaproject = settled.state.megaproject;
                if (settled.state.era !== undefined) state.era = settled.state.era;
                if (settled.state.gameVictory !== undefined) state.gameVictory = settled.state.gameVictory;
                syncCustomRegistryBucketsFromById(state);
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
            }
            if (!spire) tickCampRadioCalls(state, config, step.advanced);
            settleReturningSquads(state, config, getAbilityScore);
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
    } else if (op.op.startsWith('expedition-') || op.op.startsWith('spire-')) {
        state.expeditions.ops.push({ ...op, turnId, ordinal });
    }
    return { ok: true, opIndex };
}

function replayJournalFacts(lineageOrTurns, config, handlers) {
    const lineage = lineageOrTurns && !Array.isArray(lineageOrTurns) && Array.isArray(lineageOrTurns.entries)
        ? lineageOrTurns
        : extractJournalLineage(lineageOrTurns);

    const fullConfig = hasFullSurvivalConfig(config);
    const sessionId = String(handlers.sessionId || config?.sessionId || 'default-session');
    const getAbilityScore = typeof handlers.getAbilityScore === 'function' ? handlers.getAbilityScore : null;
    const customRegistryHandlers = handlers.customRegistryHandlers || DEFAULT_CUSTOM_REGISTRY_HANDLERS;
    const checkpointCache = handlers.checkpointCache || null;
    const configHash = checkpointCache ? hashString32(JSON.stringify(config || {})) : '';

    // 仅在启用 checkpointCache 时预计算确定性前缀哈希，避免无缓存批跑额外序列化开销
    const prefixHashes = [];
    if (checkpointCache) {
        let runningHash = `${sessionId}|${configHash}`;
        for (let i = 0; i < lineage.entries.length; i += 1) {
            runningHash = hashReplayEntry(lineage.entries[i], runningHash);
            prefixHashes.push(runningHash);
        }
    }

    const initialCamp = fullConfig
        ? createInitialCampState(config)
        : { lots: {}, resources: {}, morale: 60, ops: [] };
    if (fullConfig) {
        initialCamp.established = false;
        initialCamp.baseFound = false;
    }

    let startEntryIndex = 0;
    let lastCheckpointDay = 0;
    let resumedCheckpointDay = null;
    let state = null;

    if (checkpointCache && typeof checkpointCache.get === 'function' && lineage.entries.length > 0 && !handlers.onOp && !handlers.onBodyTag) {
        for (let idx = lineage.entries.length - 1; idx >= 0; idx -= 1) {
            const hit = checkpointCache.get(prefixHashes[idx]);
            if (hit && hit.state) {
                state = structuredClone(hit.state);
                state.radioCalls ??= { byId: {}, order: [], seq: 0 };
                startEntryIndex = idx + 1;
                lastCheckpointDay = Number(hit.day) || 0;
                resumedCheckpointDay = lastCheckpointDay;
                // 同步外层最新血统元数据与快照之后的新解析期诊断
                const laterTurnIds = new Set(lineage.entries.slice(startEntryIndex).map((e) => e.turnId));
                for (const d of lineage.diagnostics || []) {
                    if (d && laterTurnIds.has(d.turnId)) state.diagnostics.push(d);
                }
                state.haltsWrite = Boolean(lineage.hasUnsupportedVersion);
                state.headTurnId = lineage.headTurnId || null;
                state.turnCount = lineage.entries.length;
                break;
            }
        }
    }

    if (!state) {
        state = {
            version: 1,
            schemaVersion: Number(handlers.schemaVersion || Math.max(2, Number(config?.schemaVersion) || 2)),
            started: false,
            startConfig: null,
            protagonist: null,
            prologue: createInitialPrologueState({ prologue: false }),
            regions: createInitialRegionsState(),
            flags: {},
            clock: createInitialClock(1, 0),
            camp: initialCamp,
            survivors: createInitialSurvivorsState(),
            raids: createInitialRaidsState(),
            orders: createInitialOrdersState(),
            milestones: { fullMoonCleared: false, fullMoonDay: null, fullMoonSummary: null, endlessWavesSpawned: [] },
            expeditions: { byId: {}, ops: [] },
            radioCalls: { byId: {}, order: [], seq: 0 },
            events: createInitialEventsState(),
            threat: createInitialThreatState(),
            zones: createInitialZonesState(),
            quests: createInitialQuestsState(),
            homestead: createInitialHomesteadState(),
            chronicles: createInitialChroniclesState(),
            ledgerFloors: [],
            customRegistry: createInitialCustomRegistryState(),
            tech: createInitialTechState(),
            strategic: createInitialOutpostVehicleState(),
            diplomacy: createInitialDiplomacyState(),
            council: createInitialCouncilState(),
            megaproject: createInitialMegaprojectState(),
            era: 1,
            endlessMode: false,
            gameVictory: null,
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
    }

    const onOp = typeof handlers.onOp === 'function' ? handlers.onOp : null;
    const onBodyTag = typeof handlers.onBodyTag === 'function' ? handlers.onBodyTag : null;

    for (let entryIdx = startEntryIndex; entryIdx < lineage.entries.length; entryIdx += 1) {
        const entry = lineage.entries[entryIdx];
        const closeLedgerFloor = () => state.ledgerFloors.push({
            turnId: entry.turnId, batchId: entry.blockError ? null : entry.batchId,
            through: state._chronicleWriteSeq || 0,
        });
        const ctx = {
            turnId: entry.turnId,
            parentTurnId: entry.parentTurnId,
            ordinal: entry.ordinal,
            batchId: entry.batchId,
            config,
        };

        // 0. 按原顺序将本回合中被旧版 ops-schema 标为 unknown-op 的 Phase 1A/2A 扩展 op 经本地严格校验后无损提升执行
        const rejectedByIndex = new Map((entry.rejectedOps || []).map((r) => [r.index, r]));
        const totalOpsCount = entry.validOps.length + (entry.rejectedOps?.length || 0);
        let validCursor = 0;
        const effectiveValidOps = [];
        const remainingRejected = [];
        for (let origIdx = 0; origIdx < totalOpsCount; origIdx += 1) {
            if (rejectedByIndex.has(origIdx)) {
                const bad = rejectedByIndex.get(origIdx);
                if (bad?.reason === 'unknown-op' && bad?.raw && V2_EXTENDED_OPS.has(String(bad.raw.op || '').trim())) {
                    const v2Check = validatePhase1V2Op(bad.raw);
                    if (v2Check.ok) {
                        effectiveValidOps.push(v2Check.value);
                        const dIdx = state.diagnostics.findIndex(
                            (d) => d && d.code === 'unknown-op' && d.turnId === entry.turnId && d.opIndex === bad.index,
                        );
                        if (dIdx >= 0) state.diagnostics.splice(dIdx, 1);
                        continue;
                    }
                    remainingRejected.push({ ...bad, reason: v2Check.reason || bad.reason });
                } else {
                    remainingRejected.push(bad);
                }
            } else if (validCursor < entry.validOps.length) {
                effectiveValidOps.push(entry.validOps[validCursor++]);
            }
        }
        while (validCursor < entry.validOps.length) {
            effectiveValidOps.push(entry.validOps[validCursor++]);
        }

        // 1. 先处理本回合 input 中的合法 ops
        const hadStartOpThisTurn = effectiveValidOps.some((o) => o && o.op === 'start');
        for (let opIndex = 0; opIndex < effectiveValidOps.length; opIndex += 1) {
            const op = effectiveValidOps[opIndex];
            const res = applySingleOpToState(state, op, { ...ctx, opIndex }, {
                nextOp: effectiveValidOps[opIndex + 1],
                config,
                fullConfig,
                sessionId,
                getAbilityScore,
                onOp,
                customRegistryHandlers,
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

            if (res?.duplicate && (op.eventCheck || op.op === 'combat-report')) continue;
            state.acceptedOps.push({
                turnId: entry.turnId,
                ordinal: entry.ordinal,
                batchId: entry.batchId,
                phase: 'input-op',
                op,
            });
        }

        // 记录解析期被拒收的非法 ops
        for (const bad of remainingRejected) {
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
        if (state.gameOver?.gameOver) {
            closeLedgerFloor();
            continue;
        }
        const tags = parseBodySurvivalTags(entry.body);
        const eventContext = fullConfig && !onBodyTag ? eventBodyContext(state, entry, tags, effectiveValidOps) : null;
        const turnTimeTags = [];
        const turnResTags = [];
        const turnFavorTags = [];
        const dialogueTags = [];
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
                const accepted = eventContext || tag.kind === 'injury' ? settlementTag(record, state, config, eventContext) : record;
                if (!accepted) continue;
                if (tag.kind === 'time') turnTimeTags.push(record);
                else if (tag.kind === 'res') turnResTags.push(accepted);
                else if (tag.kind === 'injury') applyInjuryTag(state, accepted.parts);
                else if (tag.kind === 'favor') turnFavorTags.push(accepted);
                else if (tag.kind === 'trust' || tag.kind === 'intrigue-clue') dialogueTags.push(record);
                else if (tag.kind === 'morale') turnMoraleTags.push(accepted);
                else if (tag.kind === 'incident') turnIncidentTags.push(record);
                else if (tag.kind === 'companion' || tag.kind === 'recruit' || tag.kind === 'meet') turnCompanionTags.push(record);
                else if (tag.kind === 'camp-establish') turnEstablishTags.push(record);
                else if (tag.kind === 'exp-return') turnExpReturnTags.push(record);
                else if (tag.kind === 'chronicle' && !revealsPrivateRole(tag.parts.join(' '))) turnChronicleTags.push(record);
                else if (tag.kind === 'event-resolve') {
                    // 自定义结局的同一份结果栏已随本楼操作结算；不再对这条标签重复结案。
                    const ending = effectiveValidOps.some(op => op.op === 'event-resolve' && op.eventId === tag.parts[0]
                        && op.remember && op.presetChoice?.outcomeText === tag.parts[1]);
                    if (!ending) turnEventResolveTags.push(record);
                }
                else if (tag.kind === 'clue') turnClueTags.push(record);
            }
            state.bodyTags.push(record);
        }

        if (fullConfig && !onBodyTag) {
            if (turnCompanionTags.length) {
                const compOutcome = applyBodyCompanionTags(state, config, turnCompanionTags, ctx);
                registerCampRecruits(state, compOutcome.joined);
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
                tryCompletePendingCampEstablishment(state, config);
            }
            if (turnEstablishTags.length) {
                const lastEst = turnEstablishTags[turnEstablishTags.length - 1];
                const [campName, terrainNote, initialSummary] = lastEst.parts || [];
                applyCampEstablish(state, config, {
                    campName: campName || state.camp?.name || '灰烬避难所',
                    terrainNote: terrainNote || '',
                    initialSummary: initialSummary || '',
                });
            }
            const spire = activeSpire(state);
            if (state.protagonist && /\[igs-fx:item\|/i.test(entry.body)) {
                const gains = extractGainDirectives(survivalBodyText(entry.body));
                const items = eventContext ? gains.directives.filter(item => validateEventSettlements(
                    [{ effects: { item: item.slot || item.kind } }], eventContext,
                )) : gains.directives;
                if (items.length) packStoryItems(state, spire, items);
            }
            if (turnResTags.length) {
                // 先在副本中按原规则解析别名和单回合额度，再逐条经过行囊门禁。拒收正增量不妨碍后续消耗。
                const resOutcome = applyBodyResourceTags(spire ? { resources: { ...spire.bagLoot } } : state.camp, config, turnResTags);
                if (spire) {
                    for (const { resId, delta } of resOutcome.applied) {
                        if (delta > 0) {
                            const result = packStoryItems(state, spire, [], { [resId]: delta });
                            if (!result.ok) resOutcome.diagnostics.push({ code: result.reason, resource: resId, message: result.message });
                        } else if (delta < 0) {
                            const left = (spire.bagLoot[resId] || 0) + delta;
                            if (left > 0) spire.bagLoot[resId] = left;
                            else delete spire.bagLoot[resId];
                        }
                    }
                }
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
            const handled = new Set();
            for (const tag of dialogueTags) {
                const ref = tag.parts[tag.kind === 'trust' ? 0 : 1];
                const member = Object.values(state.survivors.byId).find(s => s.id === ref || s.name === ref);
                const op = member && dialogueTagToOp(tag, member.id, member.name);
                const key = `${tag.kind}:${member?.id}`;
                if (!op || handled.has(key)) {
                    state.diagnostics.push({ code: 'invalid-dialogue-tag', turnId: entry.turnId, ordinal: entry.ordinal });
                    continue;
                }
                const result = tag.kind === 'trust' ? applySurvivorAction(state, config, op, ctx)
                    : applyCampIntrigueActionOp(state, config, op, ctx);
                if (!result.ok) {
                    state.diagnostics.push({ code: result.reason, turnId: entry.turnId, ordinal: entry.ordinal, message: result.message });
                    continue;
                }
                handled.add(key);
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
                const afterwords = new Set(effectiveValidOps.filter(o => o.op === 'event-afterword').map(o => o.eventId));
                const evResolveOutcome = applyBodyEventResolveTags(state, turnEventResolveTags, {
                    combatReport: effectiveValidOps.find(o => o.op === 'combat-report'),
                    afterwords,
                });
                state.diagnostics.push(...evResolveOutcome.diagnostics);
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
            if (turnExpReturnTags.length) {
                const expRet = applyBodyExpeditionReturnTags(state, config, turnExpReturnTags);
                enrichReturnedExpedition(state, expRet?.settled?.[0]?.chronicle, turnChronicleTags);
            }
            // 更新仍在进行中的主角带队探险回合进度，并摘录本轮探险关键经过供返营纪要汇总
            const cleanStoryBeat = extractVisibleStoryExcerpt(entry.body, 120);
            const isLedExpeditionStoryTurn = isLedExpeditionStoryEntry(entry);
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
            // 爬塔的时间只由移动与 Gal 结案推进，正文重复声明不再二次计时。
            const spireTurn = spire || effectiveValidOps.some(o => o.op.startsWith('spire-'));
            if (!spireTurn && turnTimeTags.length) {
                timeOutcome = applyBodyTimeTags(state.clock, turnTimeTags);
            } else if (!spireTurn && isLedExpeditionStoryTurn) {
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
                    advanceCampOrderBySlots(state, timeOutcome.advanced);
                    ensureLotsDurability(state.camp);
                    advanceWorkQueueBySlots(state, timeOutcome.advanced, {
                        onGearRepairComplete: (st, job) => finalizeArmoryRepairJob(st.camp, job.targetId),
                        onBuildingUseComplete: (st, job) => completeTimedBuildingUseJob(st, config, job, { getAbilityScore, sessionId }),
                    });
                    advanceHomesteadBySlots(state, timeOutcome.advanced);
                    if (getCampUnlockStatus(state).unlocked) {
                        advanceThreatClock(state, config, timeOutcome.advanced, sessionId);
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
                    if (settled.state.threat) state.threat = settled.state.threat;
                    state.raids = settled.state.raids || state.raids;
                    state.orders = settled.state.orders || state.orders;
                    state.milestones = settled.state.milestones || state.milestones;
                    state.chronicles = settled.state.chronicles || state.chronicles;
                    if (settled.state.tech) state.tech = settled.state.tech;
                    if (settled.state.strategic) state.strategic = settled.state.strategic;
                    if (settled.state.diplomacy) state.diplomacy = settled.state.diplomacy;
                    if (settled.state.council) state.council = settled.state.council;
                    if (settled.state.megaproject) state.megaproject = settled.state.megaproject;
                    if (settled.state.era !== undefined) state.era = settled.state.era;
                    if (settled.state.gameVictory !== undefined) state.gameVictory = settled.state.gameVictory;
                    syncCustomRegistryBucketsFromById(state);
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
                }
                if (!activeLedList.length) tickCampRadioCalls(state, config, timeOutcome.advanced);
                settleReturningSquads(state, config, getAbilityScore);
            }
            evaluatePersonalQuests(state);
            // 序章未建营回合推进：每回合扣减随身口粮并累加饥饿度（含断粮扣体/扣士气与警示）
            const hasTurnActivity = Boolean(
                String(entry.body || '').trim()
                || String(entry.playerText || entry.input || '').trim()
                || effectiveValidOps.some((o) => o && o.op !== 'start'),
            );
            if (!hadStartOpThisTurn && hasTurnActivity && state.started && state.camp && state.camp.established !== true) {
                advancePrologueHungerTurn(state);
            }
            recomputeCampDerived(state.camp, config, { survivors: state.survivors, orders: state.orders, getAbilityScore, customRegistry: state.customRegistry });
        }

        closeLedgerFloor();
        // 每跨过 10 天写入一次确定性快照缓存，保障 100 天超长局重放零卡顿
        if (checkpointCache && typeof checkpointCache.set === 'function' && !onOp && !onBodyTag) {
            const curDay = Number(state.clock?.day) || 1;
            const bucketDay = Math.floor(curDay / 10) * 10;
            if (bucketDay >= 10 && bucketDay > lastCheckpointDay) {
                checkpointCache.set(prefixHashes[entryIdx], {
                    day: bucketDay,
                    turnId: entry.turnId,
                    entryIndex: entryIdx,
                    state: structuredClone(state),
                });
                lastCheckpointDay = bucketDay;
            }
        }
    }

    if (fullConfig) {
        refreshCampTopologyAndDerived(state, config, { survivors: state.survivors, orders: state.orders, getAbilityScore });
        ensureHomesteadState(state);
        evaluatePersonalQuests(state);
        ensureRegionsState(state).unlockedRings = getUnlockedRegionRings(state);
        state.brief = formatCampBrief(state, config);
    }

    if (resumedCheckpointDay !== null) {
        state._replayedFromCheckpointDay = resumedCheckpointDay;
    }

    return state;
}

export function replayJournal(lineageOrTurns, config = {}, handlers = {}) {
    const state = replayJournalFacts(lineageOrTurns, config, handlers);
    // 进度只影响重放结束后的视图，绝不写回确定性检查点。
    applyLedgerProgress(state, handlers.ledger);
    trimLedgerTimeline(state);
    return state;
}

// 2026-11-25 助手裁决：建设页面纯程序即时演算部署（权威血统 + 本地待提交草稿叠加），
// 不修改 authoritative，返回即时生效的 preview 态及每条草稿的接纳/拒收结果。
export function replayWithPendingDrafts(lineageOrTurns, pendingOps = [], config = {}, handlers = {}) {
    const authoritative = replayJournalFacts(lineageOrTurns, config, handlers);
    applyLedgerProgress(authoritative, handlers.ledger);
    const preview = structuredClone(authoritative);
    const fullConfig = hasFullSurvivalConfig(config);
    const sessionId = String(handlers.sessionId || config?.sessionId || 'default-session');
    const getAbilityScore = typeof handlers.getAbilityScore === 'function' ? handlers.getAbilityScore : null;
    const onOp = typeof handlers.onOp === 'function' ? handlers.onOp : null;
    const customRegistryHandlers = handlers.customRegistryHandlers || DEFAULT_CUSTOM_REGISTRY_HANDLERS;
    const pendingAccepted = [];
    const pendingRejected = [];
    const nextOrdinal = (authoritative.turnCount || 0) + 1;

    for (let i = 0; i < (Array.isArray(pendingOps) ? pendingOps.length : 0); i += 1) {
        const raw = pendingOps[i];
        const op = raw && raw.op ? raw : (raw?.op?.op ? raw.op : null);
        if (!op) continue;
        if (op.op === 'camp-deputy' || op.op === 'camp-intrigue-action'
            || op.op === 'event-blueprint-pick' || op.op === 'relic-reverse'
            || op.op === 'event-afterword' || (op.op === 'event-resolve' && op.remember !== undefined)
            || (op.op === 'event-spawn' && op.continuation !== undefined)
            || op.op === 'radio-spawn' || op.op === 'spire-story-spawn' || op.op === 'spire-story-demote'
            || (op.op === 'chronicle-add' && op.eventCheck)
            || ((op.op === 'survivor-meet' || op.op === 'recruit') && op.eventCheck !== undefined)
            || op.op === 'camp-case-discover' || op.op === 'camp-case-resolve' || op.op === 'expedition-depart'
            || (op.op === 'survivor-action' && op.action === 'chat-favor')) {
            const check = validateOp(op);
            if (!check.ok) {
                pendingRejected.push({ index: i, op, reason: check.reason, message: check.message });
                continue;
            }
        }
        const res = applySingleOpToState(
            preview,
            op,
            { turnId: 'pending-draft', ordinal: nextOrdinal, batchId: 'pending', opIndex: i, config },
            { config, fullConfig, sessionId, getAbilityScore, onOp, customRegistryHandlers, nextOp: pendingOps[i + 1] },
        );
        if (res && res.ok === false) {
            pendingRejected.push({ index: i, op, reason: res.reason || 'op-rejected', message: res.message || '' });
        } else {
            pendingAccepted.push({ index: i, op });
        }
    }

    if (fullConfig) {
        refreshCampTopologyAndDerived(preview, config, { survivors: preview.survivors, orders: preview.orders, getAbilityScore });
        ensureHomesteadState(preview);
        ensureRegionsState(preview).unlockedRings = getUnlockedRegionRings(preview);
        evaluatePersonalQuests(preview);
        preview.brief = formatCampBrief(preview, config);
    }

    trimLedgerTimeline(authoritative);
    trimLedgerTimeline(preview);
    return {
        authoritative,
        preview,
        pendingAccepted,
        pendingRejected,
    };
}
