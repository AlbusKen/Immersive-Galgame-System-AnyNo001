// 回合日志 ops v1 判别联合 schema 校验。
// 覆盖设计 7.2 节全部 op；严格校验 v === 1，未知高版本 fail-closed，未知字段一律拒收。

import { validSpireStories } from '../spire-events.js';
import { SKILL_STAT_LABELS, passedCampSkillCheck } from '../camp-skill-check.js';
import { normalizeSpriteGender } from '../sprite/recipe.js';
import { SETTLEMENT_IDS } from '../faction-diplomacy-engine.js';
import { hashSeed32 } from '../seeded-rng.js';
import { isSurvivalPlaceholderName } from '../../data/shujuku/record-model.js';
import { SUPPORTED_CRAFT_IDS } from '../camp-arsenal.js';
import { CASE_RESOLUTIONS, INTRIGUE_ACTIONS, validChatClue } from '../camp-intrigue-engine.js';
import {
    CAMP_TERRAIN_CATALOG,
    REGION_BIOME_BG_MAP,
    RING_BUDGET_CONFIG,
    VALID_CAMP_TERRAIN_IDS,
    VALID_REGION_BIOMES,
    VALID_REGION_TRAIT_IDS,
} from '../region-compiler.js';

export const OP_SCHEMA_VERSION = 1;

const VALID_CAMP_TERRAIN_SET = new Set(VALID_CAMP_TERRAIN_IDS);
const VALID_CAMP_OIL_ART_KEY_SET = new Set(Object.values(CAMP_TERRAIN_CATALOG).map((t) => t.oilArtKey));
const VALID_CAMP_DESK_ART_KEY_SET = new Set(Object.values(CAMP_TERRAIN_CATALOG).map((t) => t.deskArtKey));
const VALID_REGION_BIOME_SET = new Set(VALID_REGION_BIOMES);
const VALID_REGION_BG_KEY_SET = new Set(Object.values(REGION_BIOME_BG_MAP));
const VALID_REGION_TRAIT_SET = new Set(VALID_REGION_TRAIT_IDS);
const ALLOWED_ONBOARDING_RESOURCE_SET = new Set([
    'food', 'water', 'wood', 'scrap', 'medicine', 'fuel', 'ration', 'alloy', 'component', 'power', 'scrip',
]);

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value, maxLen = 256) {
    return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLen;
}

const EVENT_CHECK_DC = Object.freeze({ 简单: 10, 普通: 12, 困难: 15, 极难: 18 });

// 正文只接收五个提议字段，不接受骰面、加值、结算指令或额外字段。
export function parseEventCheckParts(parts) {
    if (parts.length !== 5) return null;
    const [skill, difficulty, intent, success, failure] = parts;
    const stat = Object.keys(SKILL_STAT_LABELS).find(key => key === skill.toLowerCase() || SKILL_STAT_LABELS[key] === skill);
    if (!stat || !Object.hasOwn(EVENT_CHECK_DC, difficulty)) return null;
    if (![intent, success, failure].every(text => isNonEmptyString(text, 100) && !/[\r\n<>\[【]/.test(text))) return null;
    return { stat, difficulty, dc: EVENT_CHECK_DC[difficulty], intent, success, failure };
}

// 只有程序输入的事件纪要能携带骰面；读档只验形状和算式，不重新掷骰。
function validEventCheckResult(result) {
    if (!isPlainObject(result)) return false;
    const { eventId, segmentIndex, stat, dc, roll, modifier, passed } = result;
    return Object.keys(result).length === 7
        && isNonEmptyString(eventId, 96) && isPosInt(segmentIndex)
        && typeof stat === 'string' && Object.hasOwn(SKILL_STAT_LABELS, stat)
        && Object.values(EVENT_CHECK_DC).includes(dc)
        && isPosInt(roll, 1, 20) && Number.isInteger(modifier) && modifier >= -5 && modifier <= 12
        && passed === passedCampSkillCheck(roll, roll + modifier, dc);
}

export function eventCheckId(eventId, segmentIndex) {
    return `check_${segmentIndex}_${eventId}`;
}

// 回执标识已包含事件与段号。长标识复用既有种子函数，保证人员编号符合 64 字限制。
export function eventVisitorId(checkId, slot) {
    const key = checkId.length <= 52 ? checkId : hashSeed32(checkId).toString(36);
    return `visitor_${key}_${slot}`;
}

export function parseEventRecruitParts(parts) {
    if (parts.length !== 3 && parts.length !== 4) return null;
    const [name, rawGender, description, factionId] = parts;
    if (!isNonEmptyString(name, 32) || !isNonEmptyString(description, 160)
        || isSurvivalPlaceholderName(name) || /^(?:lead|我|你|主角|玩家|营长)$/.test(name)
        || parts.some(s => /[\r\n<>\[【]|检定|判定|骰值|掷骰|骰子|\bDC\s*\d*\b/i.test(s))) return null;
    const gender = normalizeSpriteGender(rawGender);
    if (!gender || (parts.length === 4 && !SETTLEMENT_IDS.includes(factionId))) return null;
    return { name, gender, description, factionId };
}

function validVisitorRef(raw) {
    return isNonEmptyString(raw.eventCheck, 128) && [1, 2].some(slot => raw.survivorId === eventVisitorId(raw.eventCheck, slot));
}

function isOptionalString(value, maxLen = 512) {
    return value === undefined || (typeof value === 'string' && value.length <= maxLen);
}

function isPosInt(value, min = 1, max = Number.MAX_SAFE_INTEGER) {
    return Number.isInteger(value) && value >= min && value <= max;
}

function isStringArray(value, { min = 0, max = 64 } = {}) {
    return Array.isArray(value)
        && value.length >= min
        && value.length <= max
        && value.every((item) => isNonEmptyString(item, 128));
}

function isSpriteGender(value) {
    return isOptionalString(value, 24) && Boolean(normalizeSpriteGender(value));
}

function isRecipeShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set(['kitId', 'kitVersion', 'seed', 'gender', 'picks', 'palette', 'body']);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (!isNonEmptyString(value.kitId, 64)) return false;
    if (value.kitVersion !== undefined && !isNonEmptyString(String(value.kitVersion), 32)) return false;
    if (value.seed !== undefined && !isNonEmptyString(String(value.seed), 128)) return false;
    if (value.gender != null && !isSpriteGender(value.gender)) return false;
    if (!isPlainObject(value.picks)) return false;
    if (value.palette !== undefined && !isPlainObject(value.palette)) return false;
    if (value.body !== undefined) {
        if (!isPlainObject(value.body)) return false;
        const bAllowed = new Set(['height', 'build', 'bust']);
        for (const k of Object.keys(value.body)) {
            if (!bAllowed.has(k)) return false;
        }
        if (value.body.height !== undefined && !['short', 'average', 'tall'].includes(value.body.height)) return false;
        if (value.body.build !== undefined && !['slim', 'average', 'stocky'].includes(value.body.build)) return false;
        if (value.body.bust !== undefined && value.body.bust !== '' && !['flat', 'medium', 'full'].includes(value.body.bust)) return false;
    }
    return true;
}

function isProtagonistShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set(['name', 'gender', 'ageGroup', 'faceShape', 'height', 'build', 'bust', 'occupation', 'trait', 'bio', 'appearance', 'recipe']);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (value.name !== undefined && !isNonEmptyString(value.name, 40)) return false;
    if (value.gender !== undefined && !isOptionalString(value.gender, 24)) return false;
    if (value.ageGroup !== undefined && !isOptionalString(value.ageGroup, 32)) return false;
    if (value.faceShape !== undefined && !isOptionalString(value.faceShape, 32)) return false;
    if (value.height !== undefined && !['short', 'average', 'tall'].includes(value.height)) return false;
    if (value.build !== undefined && !['slim', 'average', 'stocky'].includes(value.build)) return false;
    if (value.bust !== undefined && value.bust !== '' && !['flat', 'medium', 'full'].includes(value.bust)) return false;
    if (value.occupation !== undefined && !isOptionalString(value.occupation, 48)) return false;
    if (value.trait !== undefined && !isOptionalString(value.trait, 80)) return false;
    if (value.bio !== undefined && !isOptionalString(value.bio, 240)) return false;
    if (value.appearance !== undefined && !isOptionalString(value.appearance, 240)) return false;
    if (value.recipe !== undefined && !isRecipeShape(value.recipe)) return false;
    return true;
}

export function validEnemyNames(enemies) {
    return enemies.every(e => typeof e?.name === 'string' && e.name.length <= 24 && e.name.trim());
}

export function distinctEnemyNames(enemies) {
    return new Set(enemies.map(e => e.name.trim())).size === enemies.length;
}

function validPregenEnemies(value, spire) {
    const id = spire ? /^f(?:[1-9]|10)_[0-2]$/ : /^n[0-3]$/;
    return isPlainObject(value) && Object.entries(value).every(([key, enemies]) =>
        id.test(key) && Array.isArray(enemies) && enemies.length >= 1 && enemies.length <= 3
        && validEnemyNames(enemies) && distinctEnemyNames(enemies)
        && enemies.every(e => isPlainObject(e)
            && Object.keys(e).every(k => k === 'name' || k === 'templateCode' || k === 'portraitId')
            && (e.templateCode === undefined || isNonEmptyString(e.templateCode, 64))
            && (e.portraitId === undefined || isNonEmptyString(e.portraitId, 64))));
}

function isSpireBundle(value) {
    return isPlainObject(value) && Object.entries(value).every(([key, count]) =>
        isNonEmptyString(key, 64) && !Object.hasOwn(Object.prototype, key) && isPosInt(count, 1, 9999));
}

function isResourceMap(value) {
    if (!isPlainObject(value)) return false;
    const entries = Object.entries(value);
    if (!entries.length) return false;
    return entries.every(([k, v]) => isNonEmptyString(k, 64) && typeof v === 'number' && Number.isFinite(v) && v > 0);
}

function isOnboardingGiftResourceMap(value) {
    if (!isPlainObject(value)) return false;
    const entries = Object.entries(value);
    if (entries.length < 1 || entries.length > 6) return false;
    return entries.every(([k, v]) => ALLOWED_ONBOARDING_RESOURCE_SET.has(k) && isPosInt(v, 1, 5));
}

function isCampTerrainShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set(['terrainId', 'name', 'oilArtKey', 'deskArtKey', 'traits', 'bonuses', 'summary']);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (!VALID_CAMP_TERRAIN_SET.has(value.terrainId)) return false;
    if (!isNonEmptyString(value.name, 64)) return false;
    if (!VALID_CAMP_OIL_ART_KEY_SET.has(value.oilArtKey)) return false;
    if (!VALID_CAMP_DESK_ART_KEY_SET.has(value.deskArtKey)) return false;
    if (value.traits !== undefined && !isStringArray(value.traits, { min: 0, max: 6 })) return false;
    if (value.bonuses !== undefined) {
        if (!isPlainObject(value.bonuses)) return false;
        const entries = Object.entries(value.bonuses);
        if (entries.length > 12) return false;
        if (!entries.every(([k, v]) => isNonEmptyString(k, 48) && typeof v === 'number' && Number.isFinite(v))) {
            return false;
        }
    }
    if (!isOptionalString(value.summary, 240)) return false;
    return true;
}

function isDynamicRegionShape(value) {
    if (!isPlainObject(value)) return false;
    const allowed = new Set([
        'id', 'name', 'ring', 'biome', 'bgKey', 'danger', 'travelSlots',
        'description', 'rumor', 'landmarks', 'factionPresence', 'traitIds',
        'lootTable', 'survivorChance', 'source', 'discoveredDay',
    ]);
    for (const k of Object.keys(value)) {
        if (!allowed.has(k)) return false;
    }
    if (!isNonEmptyString(value.id, 64) || !/^[a-z0-9_-]+$/i.test(value.id)) return false;
    if (!isNonEmptyString(value.name, 64)) return false;
    if (!isPosInt(value.ring, 1, 3)) return false;
    const ringCfg = RING_BUDGET_CONFIG[value.ring];
    if (!ringCfg) return false;
    if (!VALID_REGION_BIOME_SET.has(value.biome)) return false;
    if (!VALID_REGION_BG_KEY_SET.has(value.bgKey)) return false;
    if (!ringCfg.allowedDangers.includes(value.danger)) return false;
    if (!isPosInt(value.travelSlots, ringCfg.travelSlotsMin, ringCfg.travelSlotsMax)) return false;
    if (!isNonEmptyString(value.description, 320)) return false;
    if (!isOptionalString(value.rumor, 240)) return false;
    if (value.landmarks !== undefined && !isStringArray(value.landmarks, { min: 0, max: 6 })) return false;
    if (!isOptionalString(value.factionPresence, 64)) return false;
    if (value.traitIds !== undefined) {
        if (!Array.isArray(value.traitIds) || value.traitIds.length > 4) return false;
        const seenTraits = new Set();
        for (const tid of value.traitIds) {
            if (typeof tid !== 'string' || !VALID_REGION_TRAIT_SET.has(tid) || seenTraits.has(tid)) return false;
            seenTraits.add(tid);
        }
    }
    if (!isPlainObject(value.lootTable)) return false;
    const lootEntries = Object.entries(value.lootTable);
    if (lootEntries.length < 1 || lootEntries.length > 6) return false;
    const allowedResSet = new Set(ringCfg.allowedResources);
    for (const [resKey, range] of lootEntries) {
        if (!allowedResSet.has(resKey)) return false;
        if (!Array.isArray(range) || range.length !== 2) return false;
        const [lo, hi] = range;
        const capMax = ringCfg.lootRanges[resKey]?.capMax ?? 10;
        if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi < 1 || lo > hi || hi > capMax) {
            return false;
        }
    }
    if (value.survivorChance !== undefined) {
        if (typeof value.survivorChance !== 'number' || !Number.isFinite(value.survivorChance) || value.survivorChance < 0 || value.survivorChance > 1) {
            return false;
        }
    }
    if (value.source !== undefined && !['ai', 'procedural'].includes(value.source)) return false;
    if (value.discoveredDay !== undefined && !isPosInt(value.discoveredDay, 1, 9999)) return false;
    return true;
}

const BASE_OP_SPECS = Object.freeze({
    start: {
        allowed: ['v', 'op', 'scenario', 'difficulty', 'seed', 'protagonist', 'prologue'],
        validate(raw) {
            if (!isNonEmptyString(raw.scenario, 64)) return 'scenario';
            if (!isNonEmptyString(raw.difficulty, 64)) return 'difficulty';
            if (!isNonEmptyString(String(raw.seed ?? ''), 128)) return 'seed';
            if (raw.protagonist !== undefined && !isProtagonistShape(raw.protagonist)) return 'protagonist';
            if (raw.prologue !== undefined && typeof raw.prologue !== 'boolean') return 'prologue';
            return null;
        },
    },
    'camp-establish': {
        allowed: ['v', 'op', 'campName', 'terrainNote', 'initialSummary', 'bonusResources', 'unlockedRing', 'terrainId', 'terrain'],
        validate(raw) {
            if (!isNonEmptyString(raw.campName, 64)) return 'campName';
            if (!isOptionalString(raw.terrainNote, 180)) return 'terrainNote';
            if (!isOptionalString(raw.initialSummary, 240)) return 'initialSummary';
            if (raw.bonusResources !== undefined && !isResourceMap(raw.bonusResources)) return 'bonusResources';
            if (raw.unlockedRing !== undefined && !isPosInt(raw.unlockedRing, 1, 2)) return 'unlockedRing';
            if (raw.terrainId !== undefined && !VALID_CAMP_TERRAIN_SET.has(raw.terrainId)) return 'terrainId';
            if (raw.terrain !== undefined && !isCampTerrainShape(raw.terrain)) return 'terrain';
            if (raw.terrainId !== undefined && raw.terrain !== undefined && raw.terrainId !== raw.terrain.terrainId) return 'terrainId';
            return null;
        },
    },
    clock: {
        allowed: ['v', 'op', 'advance', 'reason'],
        validate(raw) {
            if (!isPosInt(raw.advance, 1, 4)) return 'advance';
            if (!isOptionalString(raw.reason, 120)) return 'reason';
            return null;
        },
    },
    'build-start': {
        allowed: ['v', 'op', 'lotId', 'buildingId', 'level'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (raw.level !== undefined && !isPosInt(raw.level, 1, 10)) return 'level';
            return null;
        },
    },
    'build-cancel': {
        allowed: ['v', 'op', 'lotId', 'buildingId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.buildingId !== undefined && !isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            return null;
        },
    },
    'build-upgrade': {
        allowed: ['v', 'op', 'lotId', 'buildingId', 'level'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (!isPosInt(raw.level, 2, 10)) return 'level';
            return null;
        },
    },
    'build-demolish': {
        allowed: ['v', 'op', 'lotId', 'buildingId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.buildingId !== undefined && !isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            return null;
        },
    },
    assign: {
        allowed: ['v', 'op', 'survivorId', 'post'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isNonEmptyString(raw.post, 64)) return 'post';
            return null;
        },
    },
    unassign: {
        allowed: ['v', 'op', 'survivorId', 'post'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (raw.post !== undefined && !isNonEmptyString(raw.post, 64)) return 'post';
            return null;
        },
    },
    'survivor-meet': {
        allowed: ['v', 'op', 'survivorId', 'name', 'gender', 'recipe', 'eventCheck', 'description', 'hostileSource'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isNonEmptyString(raw.name, 64)) return 'name';
            if (raw.gender !== undefined && !isSpriteGender(raw.gender)) return 'gender';
            if (raw.eventCheck !== undefined || raw.description !== undefined || raw.hostileSource !== undefined) {
                if (!validVisitorRef(raw)) return 'eventCheck';
                if (!parseEventRecruitParts([raw.name, raw.gender, raw.description])) return 'description';
                if (raw.hostileSource !== undefined && !['raider_scout_extort', 'raider_ambush', ...SETTLEMENT_IDS].includes(raw.hostileSource)) return 'hostileSource';
                return raw.recipe === undefined ? null : 'recipe';
            }
            if (!isRecipeShape(raw.recipe)) return 'recipe';
            return null;
        },
    },
    recruit: {
        allowed: ['v', 'op', 'survivorId', 'eventCheck', 'isMole', 'eventInvite', 'extraOffer', 'offerBonus'],
        validate(raw) {
            // 只扩展事件访客日后的常规游说；既有楼层的非法字段仍按原规则拒收。
            if (raw.extraOffer !== undefined && (raw.eventInvite !== false || !isResourceMap(raw.extraOffer))) return 'extraOffer';
            if (raw.offerBonus !== undefined && (raw.eventInvite !== false || !isPosInt(raw.offerBonus, 0))) return 'offerBonus';
            if (raw.eventCheck !== undefined || raw.isMole !== undefined || raw.eventInvite !== undefined) {
                if (!validVisitorRef(raw)) return 'eventCheck';
                if (typeof raw.eventInvite !== 'boolean') return 'eventInvite';
                if (raw.isMole !== undefined && typeof raw.isMole !== 'boolean') return 'isMole';
            }
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    expel: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    attack: {
        allowed: ['v', 'op', 'survivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            return null;
        },
    },
    'expedition-depart': {
        allowed: ['v', 'op', 'expId', 'leader', 'squad', 'destId', 'spire', 'spireStories', 'pregenEnemies', 'carriedSupplies', 'deputyId'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.leader, 64)) return 'leader';
            if (raw.deputyId != null && (raw.leader !== 'lead' || !isNonEmptyString(raw.deputyId, 64))) return 'deputyId';
            if (!isStringArray(raw.squad, { min: 0, max: 12 })) return 'squad';
            if (!isNonEmptyString(raw.destId, 64)) return 'destId';
            if (raw.spire !== undefined && typeof raw.spire !== 'boolean') return 'spire';
            if (raw.spireStories !== undefined && (!raw.spire || raw.leader !== 'lead' || !validSpireStories(raw.spireStories))) return 'spireStories';
            if (raw.pregenEnemies !== undefined && (raw.leader !== 'lead' || !validPregenEnemies(raw.pregenEnemies, raw.spire))) return 'pregenEnemies';
            if (raw.carriedSupplies !== undefined && !isSpireBundle(raw.carriedSupplies)) return 'carriedSupplies';
            return null;
        },
    },
    'radio-respond': {
        allowed: ['v', 'op', 'callId', 'choiceId', 'customReply', 'outcomeText', 'settlement', 'resources', 'morale'],
        validate(raw) {
            if (!isNonEmptyString(raw.callId, 64)) return 'callId';
            if (raw.choiceId !== undefined) {
                if (!isNonEmptyString(raw.choiceId, 64)) return 'choiceId';
                return ['customReply', 'outcomeText', 'settlement', 'resources', 'morale'].find(key => raw[key] !== undefined) || null;
            }
            if (!isNonEmptyString(raw.customReply, 400)) return 'customReply';
            if (!isOptionalString(raw.outcomeText, 400)) return 'outcomeText';
            if (raw.settlement !== undefined) {
                const c = raw.settlement;
                if (!isPlainObject(c) || ['cost', 'effects', 'check'].some(key =>
                    c[key] !== undefined && !isPlainObject(c[key]))) return 'settlement';
                return ['resources', 'morale'].find(key => raw[key] !== undefined) || null;
            }
            // 旧日志的自定义回复直接存放净变动。
            if (raw.resources !== undefined && (!isPlainObject(raw.resources)
                || Object.keys(raw.resources).length > 6
                || !Object.entries(raw.resources).every(([key, delta]) =>
                    isNonEmptyString(key, 64) && !Object.hasOwn(Object.prototype, key)
                    && Number.isInteger(delta) && Math.abs(delta) <= 10))) return 'resources';
            if (raw.morale !== undefined && (!Number.isInteger(raw.morale) || Math.abs(raw.morale) > 10)) return 'morale';
            return null;
        },
    },
    'spire-move': {
        allowed: ['v', 'op', 'expId', 'nodeId', 'optionId'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.nodeId, 64)) return 'nodeId';
            if (raw.optionId !== undefined && !isNonEmptyString(raw.optionId, 64)) return 'optionId';
            return null;
        },
    },
    'spire-story-settle': {
        allowed: ['v', 'op', 'expId', 'nodeId', 'outcomeText', 'settlement', 'resources', 'items', 'combat', 'completeExpedition'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.nodeId, 64)) return 'nodeId';
            if (!isOptionalString(raw.outcomeText, 1200)) return 'outcomeText';
            if (raw.settlement !== undefined) {
                const c = raw.settlement;
                if (!isPlainObject(c) || !isPlainObject(c.effects)) return 'settlement';
                const e = c.effects;
                if ([c.cost, e.resources].some(map => map !== undefined && (!isPlainObject(map)
                    || Object.entries(map).some(([key, value]) => Object.hasOwn(Object.prototype, key) || !Number.isInteger(value))))
                    || ['stamina', 'points', 'hp'].some(k => e[k] !== undefined && !Number.isInteger(e[k]))
                    || ['reward', 'rarity'].some(k => e[k] !== undefined && typeof e[k] !== 'string')
                    || (e.bagItems !== undefined && (!Array.isArray(e.bagItems)
                        || !e.bagItems.every(id => typeof id === 'string')))) return 'settlement';
            }
            if (raw.resources !== undefined && !isSpireBundle(raw.resources)) return 'resources';
            if (raw.items !== undefined && (!Array.isArray(raw.items) || raw.items.length > 24 || !raw.items.every(item =>
                isNonEmptyString(item, 80) || (isPlainObject(item) && isNonEmptyString(item.name, 80)
                    && (item.id === undefined || isNonEmptyString(item.id, 128))
                    && (item.weight === undefined || Number.isFinite(item.weight) && item.weight >= 0)
                    && (item.count === undefined || isPosInt(item.count, 1, 9999)))))) return 'items';
            if (raw.combat !== undefined && typeof raw.combat !== 'boolean' && !(isPlainObject(raw.combat)
                && isOptionalString(raw.combat.enemyName, 80) && isOptionalString(raw.combat.enemyTier, 32))) return 'combat';
            if (raw.completeExpedition !== undefined && typeof raw.completeExpedition !== 'boolean') return 'completeExpedition';
            return null;
        },
    },
    'spire-extract': {
        allowed: ['v', 'op', 'expId', 'mode'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!['attempt', 'decoy-drop', 'fight-ambush'].includes(raw.mode)) return 'mode';
            return null;
        },
    },
    'spire-discard': {
        allowed: ['v', 'op', 'expId', 'resources', 'itemIds'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (raw.resources !== undefined && !isSpireBundle(raw.resources)) return 'resources';
            if (raw.itemIds !== undefined && (!isStringArray(raw.itemIds) || new Set(raw.itemIds).size !== raw.itemIds.length)) return 'itemIds';
            if (!Object.keys(raw.resources || {}).length && !raw.itemIds?.length) return 'resources';
            return null;
        },
    },
    'expedition-choice': {
        allowed: ['v', 'op', 'expId', 'index', 'choice'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index > 64) return 'index';
            if (!isNonEmptyString(raw.choice, 64)) return 'choice';
            return null;
        },
    },
    'expedition-return': {
        allowed: ['v', 'op', 'expId', 'outcome', 'summary', 'loot'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (raw.outcome !== undefined && !['returned', 'failed', 'auto', 'retreated'].includes(raw.outcome)) return 'outcome';
            if (!isOptionalString(raw.summary, 280)) return 'summary';
            if (raw.loot !== undefined && !isResourceMap(raw.loot)) return 'loot';
            return null;
        },
    },
    'expedition-quick-step': {
        allowed: ['v', 'op', 'expeditionId', 'expId', 'action'],
        validate(raw) {
            const id = raw.expeditionId !== undefined ? raw.expeditionId : raw.expId;
            if (!isNonEmptyString(id, 64)) return 'expeditionId';
            if (raw.expeditionId !== undefined && !isNonEmptyString(raw.expeditionId, 64)) return 'expeditionId';
            if (raw.expId !== undefined && !isNonEmptyString(raw.expId, 64)) return 'expId';
            if (raw.action !== undefined && !['step', 'advance', 'breakout'].includes(raw.action)) return 'action';
            return null;
        },
    },
    'chronicle-add': {
        allowed: ['v', 'op', 'chronicleId', 'kind', 'title', 'overview', 'details', 'impact', 'summary', 'participants', 'location', 'outcome', 'tags', 'eventCheck'],
        validate(raw) {
            if (raw.eventCheck !== undefined) {
                if (raw.kind !== 'event' || !validEventCheckResult(raw.eventCheck)) return 'eventCheck';
                if (raw.chronicleId !== eventCheckId(raw.eventCheck.eventId, raw.eventCheck.segmentIndex)) return 'chronicleId';
            } else if (!isNonEmptyString(raw.chronicleId, 96)) return 'chronicleId';
            if (raw.kind !== undefined && !['expedition', 'interaction', 'event', 'note'].includes(raw.kind)) return 'kind';
            if (!isNonEmptyString(raw.title, 100)) return 'title';
            if (!isOptionalString(raw.overview, 260)) return 'overview';
            if (!isOptionalString(raw.details, 480)) return 'details';
            if (!isOptionalString(raw.impact, 200)) return 'impact';
            if (!isNonEmptyString(raw.summary, 480)) return 'summary';
            if (raw.participants !== undefined && !isStringArray(raw.participants, { min: 0, max: 12 })) return 'participants';
            if (!isOptionalString(raw.location, 80)) return 'location';
            if (!isOptionalString(raw.outcome, 64)) return 'outcome';
            if (raw.tags !== undefined && !isStringArray(raw.tags, { min: 0, max: 10 })) return 'tags';
            return null;
        },
    },
    'event-trigger': {
        allowed: ['v', 'op', 'eventId', 'resolution'],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            if (!isOptionalString(raw.resolution, 160)) return 'resolution';
            return null;
        },
    },
    'event-ignore': {
        allowed: ['v', 'op', 'eventId'],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            return null;
        },
    },
    'event-resolve': {
        allowed: ['v', 'op', 'eventId', 'choiceId', 'presetChoice', 'outcomeTextOverride', 'remember', 'presetEffectsSpec'],
        validate(raw) {
            if (!isOptionalString(raw.presetEffectsSpec, 120)) return 'presetEffectsSpec';
            if (raw.remember !== undefined && raw.remember !== true) return 'remember';
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            if (!isNonEmptyString(raw.choiceId, 64)) return 'choiceId';
            if (!isOptionalString(raw.outcomeTextOverride, 320)) return 'outcomeTextOverride';
            if (raw.presetChoice !== undefined) {
                const pc = raw.presetChoice;
                if (!isPlainObject(pc) || !isNonEmptyString(pc.label, 64)) return 'presetChoice';
                if (!isOptionalString(pc.desc, 200) || !isOptionalString(pc.outcomeText, 320)) return 'presetChoice';
                if (pc.cost !== undefined && !isPlainObject(pc.cost)) return 'presetChoice';
                if (pc.effects !== undefined && !isPlainObject(pc.effects)) return 'presetChoice';
                if (pc.check !== undefined && !isPlainObject(pc.check)) return 'presetChoice';
            }
            return null;
        },
    },
    'event-spawn': {
        allowed: [
            'v', 'op', 'eventId', 'day', 'expiresDay', 'kind', 'badgeLabel', 'title', 'summary', 'storyLead', 'memoryHook', 'continuation',
            'continuationType', 'visitorName', 'earlyRecruit', 'important',
            'anchorType', 'anchorId', 'npcId', 'npcName', 'xPct', 'yPct', 'aiGenerated', 'choices', 'onIgnore',
        ],
        validate(raw) {
            if (raw.important !== undefined && (!['event-spawn', 'spire-story-spawn'].includes(raw.op)
                || raw.continuation || typeof raw.important !== 'boolean')) return 'important';
            if (raw.continuation !== undefined && raw.continuation !== true) return 'continuation';
            if (raw.continuationType !== undefined && (!raw.continuation || !isNonEmptyString(raw.continuationType, 16))) return 'continuationType';
            if (raw.visitorName !== undefined && (!raw.continuation || !isNonEmptyString(raw.visitorName, 32))) return 'visitorName';
            if (raw.earlyRecruit !== undefined && raw.earlyRecruit !== true) return 'earlyRecruit';
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            if (!Number.isInteger(raw.day) || raw.day < 1 || raw.day > 9999) return 'day';
            if (raw.expiresDay !== undefined && (!Number.isInteger(raw.expiresDay) || raw.expiresDay < raw.day || raw.expiresDay > 9999)) return 'expiresDay';
            if (!['urgent', 'anomaly', 'npc_visit'].includes(raw.kind)) return 'kind';
            if (!isNonEmptyString(raw.badgeLabel, 32)) return 'badgeLabel';
            if (!isNonEmptyString(raw.title, 64)) return 'title';
            if (!isNonEmptyString(raw.summary, 200)) return 'summary';
            if (!isOptionalString(raw.storyLead, 420)) return 'storyLead';
            if (!isOptionalString(raw.memoryHook, 96)) return 'memoryHook';
            if (raw.anchorType !== undefined && !['npc', 'lot', 'map'].includes(raw.anchorType)) return 'anchorType';
            if (raw.anchorId !== undefined && raw.anchorId !== null && !isOptionalString(raw.anchorId, 64)) return 'anchorId';
            if (raw.npcId !== undefined && raw.npcId !== null && !isOptionalString(raw.npcId, 64)) return 'npcId';
            if (!isOptionalString(raw.npcName, 48)) return 'npcName';
            if (raw.xPct !== undefined && (!Number.isFinite(raw.xPct) || raw.xPct < 0 || raw.xPct > 100)) return 'xPct';
            if (raw.yPct !== undefined && (!Number.isFinite(raw.yPct) || raw.yPct < 0 || raw.yPct > 100)) return 'yPct';
            if (raw.aiGenerated !== undefined && typeof raw.aiGenerated !== 'boolean') return 'aiGenerated';
            if (!Array.isArray(raw.choices) || raw.choices.length < 1 || raw.choices.length > 4) return 'choices';
            for (const c of raw.choices) {
                if (!isPlainObject(c) || !isNonEmptyString(c.id, 48) || !isNonEmptyString(c.label, 48)) return 'choices';
                if (!isOptionalString(c.desc, 120) || !isOptionalString(c.outcomeText, 240)) return 'choices';
                if (c.cost !== undefined && !isPlainObject(c.cost)) return 'choices';
                if (c.effects !== undefined && !isPlainObject(c.effects)) return 'choices';
                if (c.check !== undefined && !isPlainObject(c.check)) return 'choices';
            }
            if (raw.onIgnore !== undefined && !isPlainObject(raw.onIgnore)) return 'onIgnore';
            return null;
        },
    },
    'camp-craft': {
        allowed: ['v', 'op', 'recipeId'],
        validate(raw) {
            if (!SUPPORTED_CRAFT_IDS.includes(raw.recipeId)) return 'recipeId';
            return null;
        },
    },
    'cornerstone-pick': {
        allowed: ['v', 'op', 'orderId', 'cornerstoneId'],
        validate(raw) {
            if (!isNonEmptyString(raw.orderId, 64)) return 'orderId';
            if (!isNonEmptyString(raw.cornerstoneId, 64)) return 'cornerstoneId';
            return null;
        },
    },
    'combat-report': {
        allowed: ['v', 'op', 'combatId', 'reportId', 'outcome', 'used', 'wounds', 'partyVitals', 'growth', 'spoils', 'gearWear'],
        validate(raw) {
            if (!isNonEmptyString(raw.combatId, 128)) return 'combatId';
            if (!isNonEmptyString(raw.reportId, 128)) return 'reportId';
            if (!['victory', 'defeat', 'flee', 'draw', 'cancelled'].includes(raw.outcome)) return 'outcome';
            if (raw.used !== undefined && !Array.isArray(raw.used)) return 'used';
            if (raw.wounds !== undefined && !Array.isArray(raw.wounds) && !isPlainObject(raw.wounds)) return 'wounds';
            if (raw.partyVitals !== undefined) {
                if (!Array.isArray(raw.partyVitals)) return 'partyVitals';
                const seen = new Set();
                for (const row of raw.partyVitals) {
                    if (!isPlainObject(row) || Object.keys(row).some(k => !['survivorId', 'hp', 'maxHp'].includes(k))
                        || !isNonEmptyString(row.survivorId, 64) || seen.has(row.survivorId)
                        || !isPosInt(row.maxHp) || !isPosInt(row.hp, 0, row.maxHp)) return 'partyVitals';
                    seen.add(row.survivorId);
                }
            }
            if (raw.growth !== undefined && !Array.isArray(raw.growth) && !isPlainObject(raw.growth)) return 'growth';
            if (raw.spoils !== undefined && !isResourceMap(raw.spoils)) return 'spoils';
            if (raw.gearWear !== undefined) {
                if (!Array.isArray(raw.gearWear)) return 'gearWear';
                const seen = new Set();
                for (const row of raw.gearWear) {
                    if (!isPlainObject(row) || Object.keys(row).some(k => !['instanceId', 'gearId', 'loss'].includes(k))
                        || !isNonEmptyString(row.instanceId, 128) || !isNonEmptyString(row.gearId, 64)
                        || !Number.isSafeInteger(row.loss) || row.loss < 1 || seen.has(row.instanceId)) return 'gearWear';
                    seen.add(row.instanceId);
                }
            }
            return null;
        },
    },
    'combat-panel': {
        allowed: ['v', 'op', 'kind', 'table', 'entry', 'entries', 'note', 'messageId'],
        validate(raw) {
            if (!isNonEmptyString(raw.kind, 64)) return 'kind';
            if (raw.table !== undefined && !isNonEmptyString(raw.table, 64)) return 'table';
            if (raw.entry !== undefined && !isPlainObject(raw.entry)) return 'entry';
            if (raw.entries !== undefined && (!Array.isArray(raw.entries) || !raw.entries.every(isPlainObject))) return 'entries';
            if (raw.note !== undefined && !isNonEmptyString(raw.note, 160)) return 'note';
            if (raw.messageId !== undefined && raw.messageId !== null && !Number.isInteger(raw.messageId) && !isNonEmptyString(String(raw.messageId), 64)) {
                return 'messageId';
            }
            return null;
        },
    },
    'recipe-edit': {
        allowed: ['v', 'op', 'survivorId', 'recipe'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!isRecipeShape(raw.recipe)) return 'recipe';
            return null;
        },
    },
    'survivor-action': {
        allowed: ['v', 'op', 'survivorId', 'action', 'resource', 'amount', 'milestone', 'delta', 'trustDelta'],
        validate(raw) {
            if (!isNonEmptyString(raw.survivorId, 64)) return 'survivorId';
            if (!['treat', 'gift', 'spar', 'inspire', 'rest', 'bond-milestone', 'probe-clue', 'chat-favor'].includes(raw.action)) return 'action';
            if (!isOptionalString(raw.resource, 64)) return 'resource';
            if (raw.amount !== undefined && !isPosInt(raw.amount, 1, 10)) return 'amount';
            if (raw.milestone !== undefined && !isPosInt(raw.milestone, 1, 100)) return 'milestone';
            if (raw.delta !== undefined && (!Number.isInteger(raw.delta) || raw.delta < -20 || raw.delta > 20)) return 'delta';
            if (raw.trustDelta !== undefined && (raw.action !== 'chat-favor' || !Number.isInteger(raw.trustDelta)
                || raw.trustDelta < -20 || raw.trustDelta > 20)) return 'trustDelta';
            return null;
        },
    },
    trade: {
        allowed: ['v', 'op', 'give', 'take', 'partner'],
        validate(raw) {
            if (!isResourceMap(raw.give)) return 'give';
            if (!isResourceMap(raw.take)) return 'take';
            if (!isNonEmptyString(raw.partner, 64)) return 'partner';
            return null;
        },
    },
    edict: {
        allowed: ['v', 'op', 'edictId'],
        validate(raw) {
            if (!['none', 'overtime', 'rest_ration'].includes(raw.edictId)) return 'edictId';
            return null;
        },
    },
    'raid-respond': {
        allowed: ['v', 'op', 'raidId', 'mode', 'combatId'],
        validate(raw) {
            if (!isNonEmptyString(raw.raidId, 64)) return 'raidId';
            if (!['defend-auto', 'fight-in-person'].includes(raw.mode)) return 'mode';
            if (raw.combatId !== undefined && !isNonEmptyString(raw.combatId, 128)) return 'combatId';
            return null;
        },
    },
    'incident-resolve': {
        allowed: ['v', 'op', 'incidentId', 'resolution'],
        validate(raw) {
            if (!isNonEmptyString(raw.incidentId, 64)) return 'incidentId';
            if (raw.resolution !== undefined && !['suppressed', 'combat-victory', 'negotiated'].includes(raw.resolution)) return 'resolution';
            return null;
        },
    },
    'threat-plan': {
        allowed: [
            'v', 'op', 'threatId', 'archetype', 'title', 'omen', 'targetLabel', 'targetLots',
            'severity', 'maxIntel', 'countdownSlots', 'counterIds', 'weaknessText', 'isCombatThreat',
            'clueBank', 'aiGenerated',
        ],
        validate(raw) {
            if (!isNonEmptyString(raw.threatId, 64)) return 'threatId';
            if (!['acid_rain', 'deep_freeze', 'zombie_horde', 'mutant_beasts', 'raider_ambush', 'camp_hazard'].includes(raw.archetype)) return 'archetype';
            if (!isNonEmptyString(raw.title, 64)) return 'title';
            if (!isOptionalString(raw.omen, 200)) return 'omen';
            if (!isOptionalString(raw.targetLabel, 80)) return 'targetLabel';
            if (raw.targetLots !== undefined && !isStringArray(raw.targetLots, { min: 0, max: 6 })) return 'targetLots';
            if (raw.severity !== undefined && !isPosInt(raw.severity, 1, 100)) return 'severity';
            if (raw.maxIntel !== undefined && !isPosInt(raw.maxIntel, 1, 9)) return 'maxIntel';
            if (raw.countdownSlots !== undefined && !isPosInt(raw.countdownSlots, 1, 32)) return 'countdownSlots';
            if (raw.counterIds !== undefined && !isStringArray(raw.counterIds, { min: 0, max: 6 })) return 'counterIds';
            if (!isOptionalString(raw.weaknessText, 240)) return 'weaknessText';
            if (raw.isCombatThreat !== undefined && typeof raw.isCombatThreat !== 'boolean') return 'isCombatThreat';
            if (raw.aiGenerated !== undefined && typeof raw.aiGenerated !== 'boolean') return 'aiGenerated';
            if (raw.clueBank !== undefined) {
                if (!Array.isArray(raw.clueBank) || raw.clueBank.length > 9) return 'clueBank';
                for (const c of raw.clueBank) {
                    if (!isPlainObject(c) || !isNonEmptyString(c.text, 220)) return 'clueBank';
                }
            }
            return null;
        },
    },
    'threat-clue': {
        allowed: ['v', 'op', 'threatId', 'channel', 'text', 'sourceName', 'clueKey'],
        validate(raw) {
            if (raw.threatId !== undefined && !isNonEmptyString(raw.threatId, 64)) return 'threatId';
            if (!['npc-chat', 'igs-event', 'expedition', 'recon', 'field-trace', 'facility-check'].includes(raw.channel)) return 'channel';
            if (!isOptionalString(raw.text, 220)) return 'text';
            if (!isOptionalString(raw.sourceName, 48)) return 'sourceName';
            if (raw.clueKey !== undefined && !isNonEmptyString(raw.clueKey, 64)) return 'clueKey';
            return null;
        },
    },
    'threat-resolve': {
        allowed: ['v', 'op', 'threatId', 'mode'],
        validate(raw) {
            if (raw.threatId !== undefined && !isNonEmptyString(raw.threatId, 64)) return 'threatId';
            if (raw.mode !== undefined && !['check', 'combat-victory', 'combat-defeat'].includes(raw.mode)) return 'mode';
            return null;
        },
    },
    'camp-work-start': {
        allowed: ['v', 'op', 'kind', 'targetId', 'jobId', 'actorName', 'targetSurvivorId', 'zoneKey'],
        validate(raw) {
            if (!['prep', 'repair', 'recon', 'building-use'].includes(raw.kind)) return 'kind';
            if (raw.zoneKey !== undefined && (raw.kind !== 'prep' || !isNonEmptyString(raw.zoneKey, 32))) return 'zoneKey';
            if (!isNonEmptyString(raw.targetId, 96)) return 'targetId';
            if (raw.jobId !== undefined && !isNonEmptyString(raw.jobId, 80)) return 'jobId';
            if (!isOptionalString(raw.actorName, 40)) return 'actorName';
            if (raw.targetSurvivorId !== undefined && !isNonEmptyString(raw.targetSurvivorId, 64)) return 'targetSurvivorId';
            return null;
        },
    },
    'camp-work-complete': {
        allowed: ['v', 'op', 'jobId'],
        validate(raw) {
            if (!isNonEmptyString(raw.jobId, 80)) return 'jobId';
            return null;
        },
    },
    'zone-expand': {
        allowed: ['v', 'op', 'zoneId', 'parentZoneId', 'edge', 'biome', 'name', 'shortName', 'description', 'free'],
        validate(raw) {
            if (!isNonEmptyString(raw.zoneId, 64)) return 'zoneId';
            if (raw.parentZoneId !== undefined && !isNonEmptyString(raw.parentZoneId, 64)) return 'parentZoneId';
            if (raw.edge !== undefined && !['north', 'south', 'east', 'west', 'down', 'up'].includes(raw.edge)) return 'edge';
            if (raw.biome !== undefined && !['yard', 'farm', 'wall', 'gate', 'scrapyard', 'river', 'substation'].includes(raw.biome)) return 'biome';
            if (!isOptionalString(raw.name, 40)) return 'name';
            if (!isOptionalString(raw.shortName, 16)) return 'shortName';
            if (!isOptionalString(raw.description, 160)) return 'description';
            if (raw.free !== undefined && typeof raw.free !== 'boolean') return 'free';
            return null;
        },
    },
    'quest-start': {
        allowed: ['v', 'op', 'questId', 'title', 'shortLabel', 'summary', 'victimName', 'steps', 'expeditionDest',
            'deadlineDays', 'rewardResources', 'penaltyResources', 'recruitsSurvivor', 'threatClueOnResolve'],
        validate(raw) {
            // 远征 destId 为 quest_ 加任务 ID，上限 64 字符。
            if (raw.questId !== undefined && !isNonEmptyString(raw.questId, 64 - 'quest_'.length)) return 'questId';
            for (const field of ['title', 'shortLabel', 'summary', 'threatClueOnResolve']) {
                if (typeof raw[field] !== 'string') return field;
            }
            if (!isOptionalString(raw.victimName)) return 'victimName';
            if (!Number.isInteger(raw.deadlineDays)) return 'deadlineDays';
            if (typeof raw.recruitsSurvivor !== 'boolean') return 'recruitsSurvivor';
            if (!Array.isArray(raw.steps) || !raw.steps.every(s => isPlainObject(s)
                && ['kind', 'zoneId', 'markerLabel', 'hint', 'discoveryText'].every(k => typeof s[k] === 'string')
                && (s.npcId == null || typeof s.npcId === 'string') && isOptionalString(s.npcName)
                && Number.isFinite(s.xPct) && Number.isFinite(s.yPct))) return 'steps';
            const dest = raw.expeditionDest;
            if (!isPlainObject(dest) || !['name', 'description', 'danger'].every(k => typeof dest[k] === 'string')
                || !Number.isInteger(dest.travelSlots) || !isStringArray(dest.enemyPool)
                || !Array.isArray(dest.lootTable) || !dest.lootTable.every(row => isPlainObject(row)
                    && typeof row.resource === 'string' && [row.min, row.max, row.weight].every(Number.isInteger))) return 'expeditionDest';
            for (const field of ['rewardResources', 'penaltyResources']) {
                if (!isPlainObject(raw[field]) || !Object.values(raw[field]).every(Number.isInteger)) return field;
            }
            return null;
        },
    },
    'quest-step': {
        allowed: ['v', 'op', 'questId', 'stepId'],
        validate(raw) {
            if (!isNonEmptyString(raw.questId, 64)) return 'questId';
            if (raw.stepId !== undefined && !isNonEmptyString(raw.stepId, 64)) return 'stepId';
            return null;
        },
    },
    'quest-resolve': {
        allowed: ['v', 'op', 'questId', 'outcome', 'note'],
        validate(raw) {
            if (!isNonEmptyString(raw.questId, 64)) return 'questId';
            if (raw.outcome !== undefined && !['good', 'grim', 'expired'].includes(raw.outcome)) return 'outcome';
            if (!isOptionalString(raw.note, 240)) return 'note';
            return null;
        },
    },
    'homestead-action': {
        allowed: ['v', 'op', 'action', 'targetId', 'itemId'],
        validate(raw) {
            if (![
                'plant', 'water', 'fertilize', 'tarp', 'harvest-crop',
                'stock-pen', 'feed-pen', 'clean-pen', 'guard-pen', 'harvest-pen',
            ].includes(raw.action)) return 'action';
            if (!isNonEmptyString(raw.targetId, 64)) return 'targetId';
            if (raw.itemId !== undefined && !isNonEmptyString(raw.itemId, 64)) return 'itemId';
            return null;
        },
    },
    'building-use': {
        allowed: ['v', 'op', 'lotId', 'actionId', 'targetSurvivorId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.actionId, 48)) return 'actionId';
            if (raw.targetSurvivorId !== undefined && !isNonEmptyString(raw.targetSurvivorId, 64)) return 'targetSurvivorId';
            return null;
        },
    },
    // Phase 1A / 2A：营地 2.0 工业产线、电网热网、7 分区清障、Lv.3 分支、改装插件、流速控制与 AI 自创蓝图注册
    'lot-clear': {
        allowed: ['v', 'op', 'lotId', 'free'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.free !== undefined && typeof raw.free !== 'boolean') return 'free';
            return null;
        },
    },
    'upgrade-branch': {
        allowed: ['v', 'op', 'lotId', 'branch', 'buildingId', 'instant'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.branch !== 'A' && raw.branch !== 'B') return 'branch';
            if (raw.buildingId !== undefined && !isNonEmptyString(raw.buildingId, 64)) return 'buildingId';
            if (raw.instant !== undefined && typeof raw.instant !== 'boolean') return 'instant';
            return null;
        },
    },
    'mod-install': {
        allowed: ['v', 'op', 'lotId', 'modId', 'free'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.modId, 64)) return 'modId';
            if (raw.free !== undefined && typeof raw.free !== 'boolean') return 'free';
            return null;
        },
    },
    'mod-remove': {
        allowed: ['v', 'op', 'lotId', 'modId'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (!isNonEmptyString(raw.modId, 64)) return 'modId';
            return null;
        },
    },
    'bill-set': {
        allowed: ['v', 'op', 'billId', 'id', 'recipeId', 'mode', 'targetAmount', 'remainingCount', 'enabled', 'remove', 'lotId', 'priority'],
        validate(raw) {
            if (raw.billId !== undefined && !isNonEmptyString(raw.billId, 64)) return 'billId';
            if (raw.id !== undefined && !isNonEmptyString(raw.id, 64)) return 'id';
            if (raw.remove !== undefined && typeof raw.remove !== 'boolean') return 'remove';
            if (raw.remove === true) {
                if (!isNonEmptyString(raw.billId || raw.id, 64)) return 'billId';
            } else if (!isNonEmptyString(raw.recipeId, 64)) {
                return 'recipeId';
            }
            if (raw.mode !== undefined && !['keep_stock', 'make_count', 'continuous'].includes(raw.mode)) return 'mode';
            if (raw.targetAmount !== undefined && (!Number.isInteger(raw.targetAmount) || raw.targetAmount < 0 || raw.targetAmount > 999)) return 'targetAmount';
            if (raw.remainingCount !== undefined && (!Number.isInteger(raw.remainingCount) || raw.remainingCount < 0 || raw.remainingCount > 999)) return 'remainingCount';
            if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return 'enabled';
            if (raw.lotId !== undefined && raw.lotId !== null && !isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.priority !== undefined && (!Number.isInteger(raw.priority) || raw.priority < -99 || raw.priority > 99)) return 'priority';
            return null;
        },
    },
    'power-toggle': {
        allowed: ['v', 'op', 'lotId', 'enabled'],
        validate(raw) {
            if (!isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return 'enabled';
            return null;
        },
    },
    'clock-speed': {
        allowed: ['v', 'op', 'speed', 'advanceToMilestone', 'maxSlots'],
        validate(raw) {
            if (raw.speed !== undefined && (!Number.isInteger(raw.speed) || ![0, 1, 2].includes(raw.speed))) return 'speed';
            if (raw.advanceToMilestone !== undefined && typeof raw.advanceToMilestone !== 'boolean') return 'advanceToMilestone';
            if (raw.maxSlots !== undefined && !isPosInt(raw.maxSlots, 1, 64)) return 'maxSlots';
            if (raw.speed === undefined && raw.advanceToMilestone !== true) return 'speed';
            return null;
        },
    },
    'custom-blueprint-register': {
        allowed: ['v', 'op', 'kind', 'blueprint', 'draft', 'era', 'capStrategy', 'bypassSlotLimit'],
        validate(raw) {
            if (raw.kind !== undefined && !isNonEmptyString(raw.kind, 48)) return 'kind';
            const hasBp = isPlainObject(raw.blueprint);
            const hasDraft = isPlainObject(raw.draft);
            if (!hasBp && !hasDraft) return 'blueprint';
            if (hasBp && !isNonEmptyString(raw.blueprint.id || raw.blueprint.name, 64)) return 'blueprint';
            if (raw.era !== undefined && !isPosInt(raw.era, 1, 4)) return 'era';
            if (raw.capStrategy !== undefined && !['lock', 'clamp'].includes(raw.capStrategy)) return 'capStrategy';
            if (raw.bypassSlotLimit !== undefined && typeof raw.bypassSlotLimit !== 'boolean') return 'bypassSlotLimit';
            return null;
        },
    },
    'custom-blueprint-remove': {
        allowed: ['v', 'op', 'blueprintId', 'id'],
        validate(raw) {
            if (!isNonEmptyString(raw.blueprintId || raw.id, 64)) return 'blueprintId';
            return null;
        },
    },
    // Phase 3：混合科技树、思潮、遗物逆向、载具前哨与聚落外交
    'tech-start': {
        allowed: ['v', 'op', 'techId', 'id', 'queueIfBusy'],
        validate(raw) {
            if (!isNonEmptyString(raw.techId || raw.id, 64)) return 'techId';
            if (raw.queueIfBusy !== undefined && typeof raw.queueIfBusy !== 'boolean') return 'queueIfBusy';
            return null;
        },
    },
    'zeitgeist-pick': {
        allowed: ['v', 'op', 'routeId', 'zeitgeist', 'bypassEraCheck'],
        validate(raw) {
            const route = raw.routeId || raw.zeitgeist;
            if (!['iron_curtain', 'oasis_symbiosis', 'nomad_warband'].includes(route)) return 'routeId';
            if (raw.bypassEraCheck !== undefined && typeof raw.bypassEraCheck !== 'boolean') return 'bypassEraCheck';
            return null;
        },
    },
    'relic-reverse': {
        allowed: ['v', 'op', 'relicId', 'relicName', 'mode', 'targetTechId', 'boostPoints', 'day'],
        validate(raw) {
            if (raw.relicId !== undefined && !isNonEmptyString(raw.relicId, 64)) return 'relicId';
            if (raw.relicName !== undefined && !isNonEmptyString(raw.relicName, 64)) return 'relicName';
            if (raw.mode !== undefined && raw.mode !== 'research_boost') return 'mode';
            if (raw.targetTechId !== undefined && !isNonEmptyString(raw.targetTechId, 64)) return 'targetTechId';
            if (raw.boostPoints !== undefined && !isPosInt(raw.boostPoints, 1, 500)) return 'boostPoints';

            if (raw.day !== undefined && !isPosInt(raw.day, 1, 9999)) return 'day';
            return null;
        },
    },
    'vehicle-repair': {
        allowed: ['v', 'op', 'condition', 'name'],
        validate(raw) {
            if (raw.condition !== undefined && !isPosInt(raw.condition, 1, 100)) return 'condition';
            if (raw.name !== undefined && !isNonEmptyString(raw.name, 40)) return 'name';
            return null;
        },
    },
    'vehicle-mod-install': {
        allowed: ['v', 'op', 'modId', 'id'],
        validate(raw) {
            if (!isNonEmptyString(raw.modId || raw.id, 64)) return 'modId';
            return null;
        },
    },
    'outpost-establish': {
        allowed: ['v', 'op', 'nodeId', 'kind', 'outpostId', 'name', 'intervalDays', 'escortLevel', 'convoyEnabled', 'requireCleared', 'day'],
        validate(raw) {
            if (!isNonEmptyString(raw.nodeId, 64)) return 'nodeId';
            if (raw.kind !== undefined && !['mining', 'oil', 'farm', 'radar', 'relay'].includes(raw.kind)) return 'kind';
            if (raw.outpostId !== undefined && !isNonEmptyString(raw.outpostId, 64)) return 'outpostId';
            if (raw.name !== undefined && !isNonEmptyString(raw.name, 48)) return 'name';
            if (raw.intervalDays !== undefined && !isPosInt(raw.intervalDays, 1, 7)) return 'intervalDays';
            if (raw.escortLevel !== undefined && (!Number.isInteger(raw.escortLevel) || raw.escortLevel < 0 || raw.escortLevel > 3)) return 'escortLevel';
            if (raw.convoyEnabled !== undefined && typeof raw.convoyEnabled !== 'boolean') return 'convoyEnabled';
            if (raw.requireCleared !== undefined && typeof raw.requireCleared !== 'boolean') return 'requireCleared';
            if (raw.day !== undefined && !isPosInt(raw.day, 1, 9999)) return 'day';
            return null;
        },
    },
    'outpost-convoy': {
        allowed: ['v', 'op', 'outpostId', 'id', 'enabled', 'intervalDays', 'escortLevel'],
        validate(raw) {
            if (!isNonEmptyString(raw.outpostId || raw.id, 64)) return 'outpostId';
            if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return 'enabled';
            if (raw.intervalDays !== undefined && !isPosInt(raw.intervalDays, 1, 7)) return 'intervalDays';
            if (raw.escortLevel !== undefined && (!Number.isInteger(raw.escortLevel) || raw.escortLevel < 0 || raw.escortLevel > 3)) return 'escortLevel';
            return null;
        },
    },
    'settlement-trade': {
        allowed: ['v', 'op', 'settlementId', 'action', 'resource', 'quantity', 'payResource', 'weather', 'day', 'keepsakeId', 'keepsakeName', 'rarity', 'junk'],
        validate(raw) {
            if (!isNonEmptyString(raw.settlementId, 64)) return 'settlementId';
            if (!['buy', 'sell', 'barter', 'sell_keepsake'].includes(raw.action)) return 'action';
            if (raw.action === 'sell_keepsake') {
                if (!isNonEmptyString(raw.keepsakeId, 120)) return 'keepsakeId';
                if (raw.keepsakeName !== undefined && !isNonEmptyString(raw.keepsakeName, 48)) return 'keepsakeName';
                if (raw.rarity !== undefined && !isNonEmptyString(raw.rarity, 24)) return 'rarity';
                if (raw.junk !== undefined && typeof raw.junk !== 'boolean') return 'junk';
            } else {
                if (!isNonEmptyString(raw.resource, 48)) return 'resource';
                if (!isPosInt(raw.quantity, 1, 999)) return 'quantity';
            }
            if (raw.payResource !== undefined && !isNonEmptyString(raw.payResource, 48)) return 'payResource';
            if (raw.weather !== undefined && !isNonEmptyString(raw.weather, 32)) return 'weather';
            if (raw.day !== undefined && !isPosInt(raw.day, 1, 9999)) return 'day';
            return null;
        },
    },
    'settlement-contract-accept': {
        allowed: ['v', 'op', 'contract', 'id', 'settlementId', 'title', 'resource', 'quantity', 'rewardScrip', 'rewardResources', 'repReward', 'deadlineDay', 'day'],
        validate(raw) {
            if (raw.contract !== undefined) {
                if (!isPlainObject(raw.contract)) return 'contract';
                if (!isNonEmptyString(raw.contract.settlementId, 64)) return 'contract';
                if (!isNonEmptyString(raw.contract.resource, 48)) return 'contract';
            } else {
                if (!isNonEmptyString(raw.settlementId, 64)) return 'settlementId';
                if (!isNonEmptyString(raw.resource, 48)) return 'resource';
            }
            if (raw.id !== undefined && !isNonEmptyString(raw.id, 64)) return 'id';
            if (raw.title !== undefined && !isNonEmptyString(raw.title, 80)) return 'title';
            if (raw.quantity !== undefined && !isPosInt(raw.quantity, 1, 999)) return 'quantity';
            if (raw.rewardScrip !== undefined && (!Number.isInteger(raw.rewardScrip) || raw.rewardScrip < 0 || raw.rewardScrip > 9999)) return 'rewardScrip';
            if (raw.rewardResources !== undefined && !isPlainObject(raw.rewardResources)) return 'rewardResources';
            if (raw.repReward !== undefined && !isPosInt(raw.repReward, 1, 100)) return 'repReward';
            if (raw.deadlineDay !== undefined && !isPosInt(raw.deadlineDay, 1, 9999)) return 'deadlineDay';
            if (raw.day !== undefined && !isPosInt(raw.day, 1, 9999)) return 'day';
            return null;
        },
    },
    'settlement-contract-fulfill': {
        allowed: ['v', 'op', 'contractId', 'id', 'day'],
        validate(raw) {
            if (!isNonEmptyString(raw.contractId || raw.id, 64)) return 'contractId';
            if (raw.day !== undefined && !isPosInt(raw.day, 1, 9999)) return 'day';
            return null;
        },
    },
    'settlement-diplomacy': {
        allowed: ['v', 'op', 'settlementId', 'action', 'giftResource', 'giftAmount', 'durationDays', 'reparationsScrip', 'day'],
        validate(raw) {
            if (!isNonEmptyString(raw.settlementId, 64)) return 'settlementId';
            if (!['intel_exchange', 'gift', 'borrow_troops', 'declare_war', 'make_peace'].includes(raw.action)) return 'action';
            if (raw.giftResource !== undefined && !isNonEmptyString(raw.giftResource, 48)) return 'giftResource';
            if (raw.giftAmount !== undefined && !isPosInt(raw.giftAmount, 1, 99)) return 'giftAmount';
            if (raw.durationDays !== undefined && !isPosInt(raw.durationDays, 1, 14)) return 'durationDays';
            if (raw.reparationsScrip !== undefined && !isPosInt(raw.reparationsScrip, 1, 999)) return 'reparationsScrip';
            if (raw.day !== undefined && !isPosInt(raw.day, 1, 9999)) return 'day';
            return null;
        },
    },
    // Phase 4：营火议事、终局奇迹工程、无尽沙盒与兵工厂锻造
    'council-vote': {
        allowed: ['v', 'op', 'issueId', 'choiceId'],
        validate(raw) {
            if (raw.issueId !== undefined && !isNonEmptyString(raw.issueId, 64)) return 'issueId';
            if (!isNonEmptyString(raw.choiceId, 48)) return 'choiceId';
            return null;
        },
    },
    'megaproject-select': {
        allowed: ['v', 'op', 'megaprojectId', 'id', 'allowSwitch'],
        validate(raw) {
            if (!isNonEmptyString(raw.megaprojectId || raw.id, 64)) return 'megaprojectId';
            if (raw.allowSwitch !== undefined && typeof raw.allowSwitch !== 'boolean') return 'allowSwitch';
            return null;
        },
    },
    'megaproject-contribute': {
        allowed: ['v', 'op', 'megaprojectId', 'stageIndex', 'resources'],
        validate(raw) {
            if (raw.megaprojectId !== undefined && !isNonEmptyString(raw.megaprojectId, 64)) return 'megaprojectId';
            if (raw.stageIndex !== undefined && (!Number.isInteger(raw.stageIndex) || raw.stageIndex < 0 || raw.stageIndex > 3)) return 'stageIndex';
            if (raw.resources !== undefined && !isPlainObject(raw.resources)) return 'resources';
            return null;
        },
    },
    'megaproject-crisis-resolve': {
        allowed: ['v', 'op', 'crisisId', 'outcome'],
        validate(raw) {
            if (raw.crisisId !== undefined && !isNonEmptyString(raw.crisisId, 64)) return 'crisisId';
            if (raw.outcome !== undefined && !['victory', 'survived', 'cleared', 'defeat'].includes(raw.outcome)) return 'outcome';
            return null;
        },
    },
    'endless-toggle': {
        allowed: ['v', 'op', 'enabled', 'force'],
        validate(raw) {
            if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return 'enabled';
            if (raw.force !== undefined && typeof raw.force !== 'boolean') return 'force';
            return null;
        },
    },
    'armory-forge': {
        allowed: ['v', 'op', 'gearId', 'recipeId', 'allowDuplicate', 'rollSeed'],
        validate(raw) {
            if (!isNonEmptyString(raw.gearId || raw.recipeId, 64)) return 'gearId';
            if (raw.allowDuplicate !== undefined && typeof raw.allowDuplicate !== 'boolean') return 'allowDuplicate';
            if (raw.rollSeed !== undefined && !isNonEmptyString(raw.rollSeed, 128) && !Number.isSafeInteger(raw.rollSeed)) return 'rollSeed';
            return null;
        },
    },
    // R3：AI 模块化三环探索区域发现、探索进度推进与新手单次启程行囊
    'region-discover': {
        allowed: ['v', 'op', 'region', 'free', 'source'],
        validate(raw) {
            if (!isDynamicRegionShape(raw.region)) return 'region';
            if (raw.free !== undefined && typeof raw.free !== 'boolean') return 'free';
            if (raw.source !== undefined && !isNonEmptyString(raw.source, 32)) return 'source';
            return null;
        },
    },
    'region-progress': {
        allowed: ['v', 'op', 'destId', 'delta', 'exploreCountDelta', 'clueText'],
        validate(raw) {
            if (!isNonEmptyString(raw.destId, 64)) return 'destId';
            if (raw.delta !== undefined && (!Number.isInteger(raw.delta) || raw.delta < 0 || raw.delta > 100)) return 'delta';
            if (raw.exploreCountDelta !== undefined && (!Number.isInteger(raw.exploreCountDelta) || raw.exploreCountDelta < 0 || raw.exploreCountDelta > 10)) return 'exploreCountDelta';
            if (!isOptionalString(raw.clueText, 240)) return 'clueText';
            return null;
        },
    },
    'onboarding-gift': {
        allowed: ['v', 'op', 'resources'],
        validate(raw) {
            if (!isOnboardingGiftResourceMap(raw.resources)) return 'resources';
            return null;
        },
    },
});

// 保留原 v1 枚举契约；扩展操作和基础操作共用下方的校验、批处理和重放入口。
export const SUPPORTED_OPS = Object.freeze(Object.keys(BASE_OP_SPECS));
const gearInstanceSpec = {
    allowed: ['v', 'op', 'instanceId'],
    validate: raw => isNonEmptyString(raw.instanceId, 128) ? null : 'instanceId',
};
const OP_SPECS = Object.freeze({
    ...BASE_OP_SPECS,
    'event-demote': BASE_OP_SPECS['event-ignore'],
    'radio-spawn': {
        allowed: [...BASE_OP_SPECS['event-spawn'].allowed, 'context', 'expId', 'speakerId', 'message'],
        validate(raw) {
            if (!['camp', 'spire', 'alert'].includes(raw.context)) return 'context';
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.speakerId, 64)) return 'speakerId';
            if (!isNonEmptyString(raw.message, 400)) return 'message';
            if (!isNonEmptyString(raw.eventId, 64)) return 'eventId';
            if (raw.context === 'alert') {
                const fields = ['v', 'op', 'context', 'expId', 'eventId', 'speakerId', 'message'];
                return Object.keys(raw).find(key => !fields.includes(key)) || null;
            }
            return BASE_OP_SPECS['event-spawn'].validate(raw);
        },
    },
    'spire-story-demote': {
        allowed: ['v', 'op', 'expId', 'nodeId'],
        validate: BASE_OP_SPECS['spire-move'].validate,
    },
    'spire-story-spawn': {
        allowed: [...BASE_OP_SPECS['event-spawn'].allowed, 'expId', 'nodeId'],
        validate(raw) {
            if (!isNonEmptyString(raw.expId, 64)) return 'expId';
            if (!isNonEmptyString(raw.nodeId, 64)) return 'nodeId';
            return BASE_OP_SPECS['event-spawn'].validate(raw);
        },
    },
    'camp-work-cancel': BASE_OP_SPECS['camp-work-complete'],
    // 正文结案只允许关联同层标签，不接收模型给出的类型、方向或数值。
    'event-afterword': {
        allowed: ['v', 'op', 'eventId'],
        validate(raw) {
            return isNonEmptyString(raw.eventId, 96) ? null : 'eventId';
        },
    },
    'armory-repair': {
        allowed: [...gearInstanceSpec.allowed, 'lotId', 'jobId'],
        validate(raw) {
            if (raw.lotId !== undefined && !isNonEmptyString(raw.lotId, 64)) return 'lotId';
            if (raw.jobId !== undefined && !isNonEmptyString(raw.jobId, 80)) return 'jobId';
            return gearInstanceSpec.validate(raw);
        },
    },
    'armory-dismantle': gearInstanceSpec,
    'camp-defense-plan': {
        allowed: ['v', 'op', 'action', 'stance', 'zoneKey', 'survivorId'],
        validate(raw) {
            if (!['set-stance', 'assign-zone', 'unassign-zone'].includes(raw.action)) return 'action';
            if (raw.action === 'set-stance' ? !isNonEmptyString(raw.stance, 32) : raw.stance !== undefined) return 'stance';
            if (raw.action !== 'set-stance' ? !isNonEmptyString(raw.zoneKey, 32) : raw.zoneKey !== undefined) return 'zoneKey';
            if (raw.action === 'assign-zone' ? !isNonEmptyString(raw.survivorId, 64) : raw.survivorId !== undefined) return 'survivorId';
            return null;
        },
    },
    'camp-deputy': {
        allowed: ['v', 'op', 'survivorId'],
        validate: raw => raw.survivorId === null || isNonEmptyString(raw.survivorId, 64) ? null : 'survivorId',
    },
    'camp-intrigue-action': {
        allowed: ['v', 'op', 'action', 'targetId', 'clueId', 'severity', 'summary'],
        validate(raw) {
            if (!INTRIGUE_ACTIONS.includes(raw.action)) return 'action';
            if (raw.action === 'chat-clue') {
                if (!validChatClue(raw.severity, raw.summary)) return 'chat-clue';
            } else if (raw.severity !== undefined || raw.summary !== undefined) return 'action';
            if ((raw.action !== 'audit' || raw.targetId !== undefined) && !isNonEmptyString(raw.targetId, 64)) return 'targetId';
            if (raw.clueId !== undefined && !isNonEmptyString(raw.clueId, 64)) return 'clueId';
            return null;
        },
    },
    'camp-case-discover': {
        allowed: ['v', 'op', 'caseId', 'nodeId', 'channel', 'passed'],
        validate(raw) {
            if (!isNonEmptyString(raw.caseId, 64)) return 'caseId';
            if (!isNonEmptyString(raw.nodeId, 64)) return 'nodeId';
            if (!['proximity', 'dialogue'].includes(raw.channel)) return 'channel';
            if (raw.channel === 'dialogue' ? raw.passed !== true : raw.passed !== undefined) return 'passed';
            return null;
        },
    },
    'camp-case-resolve': {
        allowed: ['v', 'op', 'caseId', 'resolution'],
        validate(raw) {
            if (!isNonEmptyString(raw.caseId, 64)) return 'caseId';
            return CASE_RESOLUTIONS.includes(raw.resolution) ? null : 'resolution';
        },
    },
    'event-blueprint-pick': {
        allowed: ['v', 'op', 'eventId', 'candidateId'],
        validate(raw) {
            if (!isNonEmptyString(raw.eventId, 96)) return 'eventId';
            return isNonEmptyString(raw.candidateId, 96) ? null : 'candidateId';
        },
    },
    'clock-tick': {
        allowed: ['v', 'op', 'minutes'],
        validate: raw => isPosInt(raw.minutes, 1, 1440) ? null : 'minutes',
    },
    'clock-mode': {
        allowed: ['v', 'op', 'mode'],
        validate: raw => raw.mode === 'minute' ? null : 'mode',
    },
});
export const ALL_SUPPORTED_OPS = Object.freeze(Object.keys(OP_SPECS));

export function validateOp(raw) {
    if (!isPlainObject(raw)) {
        return { ok: false, reason: 'invalid-op-object', message: 'op 必须为普通对象。' };
    }
    const version = raw.v;
    if (!Number.isInteger(version) || version < 1) {
        return { ok: false, reason: 'invalid-op-version', message: `op 版本无效：${String(version)}` };
    }
    if (version > OP_SCHEMA_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-op-version',
            version,
            message: `遇到未知高版本 op（v=${version}），仅支持 v=${OP_SCHEMA_VERSION}。`,
        };
    }

    const opName = typeof raw.op === 'string' ? raw.op.trim() : '';
    const spec = Object.prototype.hasOwnProperty.call(OP_SPECS, opName) ? OP_SPECS[opName] : null;
    if (!spec) {
        return { ok: false, reason: 'unknown-op', op: opName, message: `未知的 op 类型：${opName || '(空)'}` };
    }

    const allowedSet = new Set(spec.allowed);
    for (const key of Object.keys(raw)) {
        if (!allowedSet.has(key)) {
            return {
                ok: false,
                reason: 'unknown-field',
                op: opName,
                field: key,
                message: `op(${opName}) 包含未授权未知字段：${key}`,
            };
        }
    }

    const badField = spec.validate(raw);
    if (badField) {
        return {
            ok: false,
            reason: 'invalid-field-value',
            op: opName,
            field: badField,
            message: `op(${opName}) 字段 ${badField} 取值非法。`,
        };
    }

    return {
        ok: true,
        value: structuredClone(raw),
    };
}

export function validateOps(ops) {
    if (!Array.isArray(ops)) {
        return { ok: false, valid: [], rejected: [{ index: -1, reason: 'invalid-ops-list', message: 'ops 必须为数组。' }], hasUnsupportedVersion: false };
    }
    const valid = [];
    const rejected = [];
    let hasUnsupportedVersion = false;
    ops.forEach((raw, index) => {
        const res = validateOp(raw);
        if (res.ok) {
            valid.push(res.value);
        } else {
            if (res.reason === 'unsupported-op-version') hasUnsupportedVersion = true;
            rejected.push({ index, raw, ...res });
        }
    });
    return {
        ok: rejected.length === 0,
        valid,
        rejected,
        hasUnsupportedVersion,
    };
}
